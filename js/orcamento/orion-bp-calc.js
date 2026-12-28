/* Órion › Balanço Patrimonial › fechamento do mês pelo Integra, passo a passo (09/12/2026; ordem dos relatórios em 22/12/2026).
 * Os 13 passos seguem a ordem em que a Controladoria tira os relatórios do Sienge para o Power BI (decisão do Marcelo,
 * 22/12/2026) e cada um é calculado, conferido com o arquivo do Sienge (orion-bp-conferir.js) e fechado sozinho. A ordem é um
 * guia: não trava. O mês só entra nas abas quando todos os passos estiverem fechados. Só administrador calcula, fecha e reabre.
 * Regras (as do roteiro "Instruções para atualização"; conferidas contra nov/26 do Power BI e os arquivos daquele fechamento):
 *  - Carteira a performar / Atrasados: contratos do Sienge (documento CT). Atrasado = vencido até o último dia do mês, com multa
 *    de 2% e juros de 1% ao mês até o dia seguinte ao fim do mês (4803 atrasado, coluna Total); o resto é carteira (4803, saldo
 *    atual; 1575, a receber = valor presente). Contrato emitido depois do mês fica fora. O Sienge põe o contrato num só centro;
 *    o Power BI divide entre os centros do empreendimento (13900 e 13901): a divisão usa a participação de cada centro no mês
 *    anterior e, sem ela, o % do cadastro de centros. Empreendimento que não estava no balanço do mês anterior fica fora.
 *  - Contas a pagar em 4 passos (1674), títulos em aberto que vencem depois do mês: Distratos (2.00.01 e 2.00.04; em parceria,
 *    a soma dos dois centros × % da Moura Leite, no centro principal; o 13300 fica inteiro, como no Power BI), Obras (2.01.01.02,
 *    2.02.01 e 2.02.02) e Aquisição de áreas (2.01.01.01 e 2.07.03, sem previsões). Repasse (2.02.04.01, 2.07.01, 2.07.07,
 *    2.07.08 e 2.07.09, sem previsões): títulos com vencimento no mês seguinte. Obras só nos empreendimentos com carteira ou
 *    estoque; os outros também nos que têm áreas; nos centros 7xxxx, só repasse e só os que já estavam no balanço.
 *  - Obras a realizar (11/12/2026, sem o RAO): OrionObrasApp.obraARealizar(), saldo de obra do orçamento no Sienge ainda não
 *    pago nem lançado. Obra sem leitura, orçamento ou cronograma no Sienge é digitada (vem o mês anterior).
 *  - Disponibilidade: saldo das contas no Sienge no último dia do mês, menos a conta "1-1" (1320).
 *  - Empresa fora do Sienge (saldos enviados pela Ellenco: 15, 16 e 21): caixa, carteira e atrasados são digitados; o passo não
 *    fecha enquanto faltar um valor.
 *  - Participações: mês anterior + o que a empresa 14 pagou no mês (1843, líquido). Áreas e Benfeitorias: digitadas.
 *  - Distribuições (só a Moura Leite): pagamentos do mês nos planos 2.07.01, 2.07.02, 2.07.04 e 2.07.05 aos sócios do histórico.
 *    Baixa por substituição não é pagamento e não conta (nem aqui nem nas Participações).
 *  - Estoque: lotes não vendidos × área × R$/m² médio dos meses com venda nos últimos 3; sem venda, 95% da média da "Qt.
 *    indexada" ÷ área das unidades no Sienge (regra do Power BI); sem ela, o R$/m² do mês anterior.
 * Consolidado = Individual × % da Moura Leite de cada empresa (o mesmo da carga).
 * Grava só documentos novos: bp_meses_linhas/<mês>_<passo>_<hora>, bp_meses_conferencias/<mês>_<passo>_<hora> e o índice
 * orion_config/bp_meses ({ meses: { 'AAAA-MM': { linhas: { <passo>: {id, em, por} }, conferencias, historico, completo } } }). */
(function () {
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const rotM = (m) => (m ? MES[Number(m.slice(5, 7)) - 1] + '/' + m.slice(2, 4) : '–');
  const idx = (k) => Number(k.slice(0, 4)) * 12 + Number(k.slice(5, 7)) - 1;
  const deIdx = (i) => Math.floor(i / 12) + '-' + String((i % 12) + 1).padStart(2, '0');
  const fimMes = (m) => { const d = new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0); return m + '-' + String(d.getDate()).padStart(2, '0'); };
  const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const hojeIso = () => iso(new Date());
  const maisDias = (t, n) => { const d = new Date(t + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); };
  const dias = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 864e5);
  const reais = (v) => (Number(v) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 0 });
  const prefixo = (cc) => String(cc).slice(0, 3);
  const soma = (a) => a.reduce((s, x) => s + (Number(x) || 0), 0);
  const PLANOS_DIST = ['20701', '20702', '20704', '20705'];
  // passos de Contas a pagar: tipo (nome da tela do Power BI) e planos do relatório 1674
  const PAGAR = {
    pdis: { tipo: 'Distratos', plano: (id) => id === '20001' || id === '20004' },
    pobr: { tipo: 'Obras', plano: (id) => id.startsWith('2010102') || id.startsWith('20201') || id.startsWith('20202') },
    pare: { tipo: 'Aquisição de Áreas', plano: (id) => id.startsWith('2010101') || id === '20703', semPrevisao: true },
    prep: { tipo: 'Repasse', plano: (id) => id.startsWith('2020401') || ['20701', '20707', '20708', '20709'].indexOf(id) >= 0, semPrevisao: true, mesSeguinte: true }
  };
  // distrato que o Power BI não divide pela parceria
  const DISTRATO_INTEIRO = ['13300'];
  const EMP_PARTICIPACOES = '14'; // Pirapitingui: o que ela paga soma nas Participações da Moura Leite
  const FATOR_QT_INDEXADA = 0.95;
  // posições da linha por empreendimento (depois de mes, tipo, empresa, cc)
  const C = { A_Areas: 4, A_Estoque: 5, CVP_A: 6, CVF_A: 7, A_Atraso: 8, P_Areas: 9, P_Estoque: 10, CVP_P: 11, CVF_P: 12, P_Atraso: 13, P_Pagar: 14, Lotes: 15, Tam: 16, M2: 17, TamA: 18, M2A: 19 };
  const N_CC = 20;
  // passos na ordem dos relatórios: chave, bloco, nome, relatório do Sienge, filtro do roteiro, de onde vem, posições no resumo
  const LINHAS = [
    { k: 'cart', bloco: 'Dia 1º', nome: 'Carteira a performar', rel: '4803 mensal e 1575', filtro: '4803: vencimento do dia do fechamento até 31/12/2222, documento CT, sintético por centro de custo. 1575: posição do dia, um arquivo por empresa. Pode escolher todos de uma vez.', fonte: 'Parcelas dos contratos que vencem depois do mês (valor presente e valor futuro).', a: 6, p: 13, dia: true },
    { k: 'atr', bloco: 'Dia 1º', nome: 'Atrasados a receber', rel: '4803 atrasado', filtro: 'Vencimento de 01/01/1980 até o último dia do mês, documento CT, com juros de 1% ao mês e multa de 2%.', fonte: 'Parcelas dos contratos vencidas até o último dia do mês, com multa e juros.', a: 7, p: 14, dia: true },
    { k: 'pdis', bloco: 'Dia 2', nome: 'Contas a pagar: Distratos', rel: '1674 Distratos', filtro: 'Vencimento do dia do fechamento até 31/12/2222, planos 2.00.01 e 2.00.04.', fonte: 'Títulos em aberto de distratos. Em parceria entra a parte da Moura Leite.', a: 16, dia: true },
    { k: 'pobr', bloco: 'Dia 2', nome: 'Contas a pagar: Obras', rel: '1674 Obras', filtro: 'Vencimento do dia do fechamento até 31/12/2222, planos 2.01.01.02, 2.02.01 e 2.02.02, sintético.', fonte: 'Títulos em aberto de obras e projetos nos empreendimentos com carteira ou estoque.', a: 16, dia: true },
    { k: 'pare', bloco: 'Dia 2', nome: 'Contas a pagar: Aquisição de áreas', rel: '1674 Aquisição de áreas', filtro: 'Vencimento do dia do fechamento até 31/12/2222, planos 2.01.01.01 e 2.07.03, sem previsões, sintético.', fonte: 'Títulos em aberto de aquisição de áreas.', a: 16, dia: true },
    { k: 'obras', bloco: 'Dia 2', nome: 'Obras a realizar', rel: '642', filtro: 'Um arquivo por obra. Pode escolher todos de uma vez.', fonte: 'Saldo de obra do orçamento no Sienge ainda não pago nem lançado (mesma regra do Acompanhamento de empreendimentos). Obra sem orçamento ou cronograma no Sienge é digitada (vem o mês anterior).', a: 15 },
    { k: 'disp', bloco: 'Dia 2', nome: 'Disponibilidade', rel: '1320', filtro: 'Posição no último dia do mês, um arquivo por empresa. Os saldos das empresas da Ellenco são digitados.', fonte: 'Saldo das contas no Sienge no último dia do mês (menos a conta 1-1). Empresa fora do Sienge: conta corrente + aplicação, digitado.', a: 8 },
    { k: 'part', bloco: 'Na semana', nome: 'Participações', rel: '1843', filtro: 'Empresa 14, pagamentos do mês, valor líquido.', fonte: 'Mês anterior + o que a empresa 14 pagou no mês. Dá para trocar o valor.', a: 9, digita: true },
    { k: 'dist', bloco: 'Na semana', nome: 'Distribuições do mês', rel: '1843 Distribuições', filtro: 'Planos 2.07.01, 2.07.02, 2.07.04 e 2.07.05.', fonte: 'Pagamentos do mês aos sócios da Moura Leite.', a: 17 },
    { k: 'est', bloco: 'Na semana', nome: 'Estoque', rel: '811 e 708', filtro: '811: unidades por empreendimento. 708: vendas do mês, com condições de venda.', fonte: 'Lotes não vendidos × área × R$/m² médio vendido nos últimos 3 meses.', a: 5, p: 12, dia: true },
    { k: 'prep', bloco: 'Na semana', nome: 'Contas a pagar: Repasse', rel: '1674 Repasse', filtro: 'Só depois do lançamento dos títulos de repasse. Vencimento no mês seguinte ao do fechamento, planos 2.02.04.01, 2.07.01, 2.07.07, 2.07.08 e 2.07.09, sintético.', fonte: 'Títulos de repasse lançados com vencimento no mês seguinte.', a: 16 },
    { k: 'areas', bloco: 'Digitados', nome: 'Áreas para lotear', rel: '', fonte: 'Valor por empreendimento definido pela diretoria (digitado; vem o mês anterior).', a: 4, p: 11, digita: true },
    { k: 'benf', bloco: 'Digitados', nome: 'Benfeitorias', rel: '', fonte: 'Valor por empresa (digitado; vem o mês anterior).', a: 10, digita: true }
  ];
  const LIN = {}; LINHAS.forEach((l) => { LIN[l.k] = l; });

  const Calc = {
    cfg: null, versaoCfg: 0, mesEscolhido: '', aberta: '', lendo: '', passo: '', msg: '',
    previas: {}, // mes -> linha -> foto calculada e ainda não fechada
    fotos: {},   // mes -> linha -> foto fechada (lida do banco)
    cacheCarteira: null, cacheTitulos: null,

    isAdm() { return window.OrionBPCarga ? window.OrionBPCarga.isAdm() : false; },

    async lerCfg() {
      const r = await window.OrionStore.ler('bp_meses', { meses: {} });
      this.cfg = r.itens && r.itens.meses ? r.itens : { meses: {} };
      this.versaoCfg = r.versao;
      return this.cfg;
    },
    infoMes(mes) { return (this.cfg && this.cfg.meses[mes]) || { linhas: {}, historico: [], completo: false }; },

    /** Fotos fechadas de um mês (linha -> foto). */
    async lerFotos(mes) {
      const B = window.OrionBanco, info = this.infoMes(mes), out = this.fotos[mes] || (this.fotos[mes] = {});
      for (const [k, v] of Object.entries(info.linhas || {})) {
        if (out[k] && out[k].id === v.id) continue;
        const s = await B.getDoc(B.doc(B.db, 'bp_meses_linhas', v.id));
        if (s && s.exists()) out[k] = Object.assign({ id: v.id }, JSON.parse(s.data().txt));
      }
      Object.keys(out).forEach((k) => { if (!(info.linhas || {})[k]) delete out[k]; });
      return out;
    },

    /** Junta à carga os meses com todos os passos fechados, depois do último mês dela (em ordem: cada mês parte do anterior). */
    async mesclar(D) {
      if (!D) return D;
      await this.lerCfg();
      const meses = Object.keys(this.cfg.meses).filter((m) => m > D.ate && this.cfg.meses[m].completo).sort();
      for (const m of meses) {
        try { const f = await this.lerFotos(m); this.juntar(D, this.montarMes(m, f, D)); }
        catch (e) { console.warn('[BP] mês fechado não montado', m, e); break; }
      }
      return D;
    },
    juntar(D, M) {
      this.retirar(D, M.mes);
      ['res', 'cc', 'ob', 'cx', 'cp'].forEach((k) => { D[k] = (D[k] || []).concat(M[k] || []); });
      D.dist = D.dist.concat(M.dist || []);
      if (!D.fechados) D.fechados = {};
      D.fechados[M.mes] = true;
    },
    retirar(D, mes) {
      ['res', 'cc', 'ob', 'cx', 'cp'].forEach((k) => { D[k] = (D[k] || []).filter((r) => r[0] !== mes); });
      D.dist = D.dist.filter((r) => String(r[0]).slice(0, 7) !== mes);
      if (D.fechados) delete D.fechados[mes];
    },

    /* ---------- leituras ---------- */
    async sienge(caminho) { const r = await window.siengeFetchWithRetry(caminho); return (r && r.data) || (Array.isArray(r) ? r : []); },
    async saldoCaixa(emp, data) {
      const l = await window.SiengeApiService.getAccountBalances(data, { showLast: true, rethrow: true, companyId: String(emp) });
      return (l || []).filter((b) => String(b.companyId) === String(emp) && String(b.accountNumber) !== '1-1' && Math.abs(Number(b.amount) || 0) > 0.004)
        .map((b) => ({ conta: String(b.accountNumber), valor: Number(b.amount) || 0 }));
    },
    /** Carteira de uma empresa por centro, como o Sienge guarda (sem dividir a parceria): [vp, vf, atrasado]. */
    async carteira(emp, mes) {
      const lst = await this.sienge(`/bulk-data/v1/customer-debt-balance?startDueDate=2000-01-01&endDueDate=2070-12-31&companyId=${encodeURIComponent(emp)}&calculatePresentValue=true`);
      const hoje = hojeIso(), fim = fimMes(mes), corte = fim < hoje ? fim : maisDias(hoje, -1), pos = maisDias(corte, 1), passou = dias(pos, hoje);
      const acc = {}; let novos = 0;
      lst.forEach((b) => {
        if (b.cancellationDate || !/^CT\b/.test(String(b.document || '').trim())) return;
        const cc = String((b.costCenter && b.costCenter.id) || '');
        if (!cc || Number(cc) >= 70000) return;
        if (String(b.emissionDate || '').slice(0, 10) > fim) { novos++; return; }
        const a = acc[cc] || (acc[cc] = { vp: 0, vf: 0, atr: 0, emp: String(emp) });
        (b.installments || []).forEach((i) => {
          if (i.status !== 'A vencer' && i.status !== 'Vencida') return;
          const v = Number(i.correctedValue) || 0;
          if (String(i.dueDate || '').slice(0, 10) > corte) { a.vf += v; a.vp += i.presentValue != null ? Number(i.presentValue) || 0 : v; return; }
          // multa de 2% e juros de 1% ao mês, contados até o dia seguinte ao corte (não até o dia do cálculo)
          const atraso = Math.max(0, (Number(i.daysLate) || 0) - passou);
          a.atr += v + (atraso > 0 ? v * 0.02 + (v * 0.01 * atraso) / 30 : 0);
        });
      });
      return { acc, novos };
    },
    /** Títulos a pagar dos planos do balanço que vencem depois do mês (uma leitura serve aos 4 passos por 15 minutos). */
    async titulos(x) {
      const c = this.cacheTitulos;
      if (c && c.mes === x.mes && Date.now() - c.t < 9e5) return c.lista;
      const m = idx(x.mes), lista = [], tipos = Object.values(PAGAR);
      const faixa = async (e, i, j) => {
        let l;
        try {
          const r = await window.siengeFetchWithRetry(`/bulk-data/v1/outcome?startDate=${deIdx(i)}-01&endDate=${fimMes(deIdx(j))}&selectionType=D&correctionIndexerId=0&correctionDate=2019-01-01&companyId=${encodeURIComponent(e)}&withAuthorizations=false&withBankMovements=false`, 2);
          l = (r && r.data) || (Array.isArray(r) ? r : []);
        } catch (err) {
          if (i >= j) throw new Error(`empresa ${e}: ${err.message || err}`);
          const meio = Math.floor((i + j) / 2);
          await faixa(e, i, meio); await faixa(e, meio + 1, j); return;
        }
        l.forEach((it) => {
          const aberto = Math.max(Number(it.balanceAmount) || 0, Number(it.correctedBalanceAmount) || 0);
          // o repasse é a posição do fechamento: título pago depois do fim do mês ainda era conta a pagar
          const pagoAntes = soma((it.payments || []).filter((p) => String(p.paymentDate || '').slice(0, 10) <= fimMes(x.mes)).map((p) => (p.grossAmount != null ? p.grossAmount : p.netAmount)));
          const noFim = Math.max(0, (Number(it.originalAmount) || 0) - (Number(it.discountAmount) || 0) - pagoAntes);
          (it.paymentsCategories || []).forEach((pc) => {
            const id = String(pc.financialCategoryId || '');
            const t = tipos.find((y) => y.plano(id)); if (!t) return;
            const v = t.mesSeguinte ? noFim : aberto; if (!(v > 0.005)) return;
            const r = pc.financialCategoryRate != null ? Number(pc.financialCategoryRate) / 100 : 1;
            lista.push({ emp: String(e), cc: String(pc.costCenterId || ''), tipo: t.tipo, v: v * r, prev: it.forecastDocument === 'S', venc: String(it.dueDate || '').slice(0, 7), aberto: aberto > 0.005 });
          });
        });
      };
      for (const e of x.empresas) {
        this.setPasso(`Contas a pagar no Sienge: empresa ${e}…`);
        await Promise.all([faixa(e, m + 1, m + 12), faixa(e, m + 13, m + 180)]);
      }
      this.cacheTitulos = { mes: x.mes, t: Date.now(), lista };
      return lista;
    },
    async distribuicoes(mes, socios) {
      const lst = await this.sienge(`/bulk-data/v1/outcome?startDate=${mes}-01&endDate=${fimMes(mes)}&selectionType=P&correctionIndexerId=0&correctionDate=2019-01-01&companyId=1&withAuthorizations=false&withBankMovements=false`);
      const out = [];
      lst.forEach((it) => {
        const pc = (it.paymentsCategories || []).find((p) => PLANOS_DIST.indexOf(String(p.financialCategoryId)) >= 0);
        if (!pc) return;
        const credor = String(it.creditorName || '').toUpperCase();
        if (!socios[credor]) return;
        (it.payments || []).forEach((p) => {
          const d = String(p.paymentDate || '').slice(0, 10);
          if (d.slice(0, 7) !== mes || !this.ehPagamento(p)) return;
          const v = Number(p.netAmount != null ? p.netAmount : p.grossAmount) || 0;
          if (v) out.push([d, '1', `${pc.financialCategoryId} - ${pc.financialCategoryName}`, credor, String(it.documentNumber || ''), String(it.installmentId || ''), '', v, socios[credor]]);
        });
      });
      return out;
    },
    /** Baixa por substituição troca um título por outro: não saiu dinheiro (os relatórios 1843 não a trazem). */
    ehPagamento(p) { return p.operationTypeId == null || Number(p.operationTypeId) === 1; },
    /** O que a empresa das participações pagou no mês (líquido). */
    async pagoParticipacoes(mes) {
      const lst = await this.sienge(`/bulk-data/v1/outcome?startDate=${mes}-01&endDate=${fimMes(mes)}&selectionType=P&correctionIndexerId=0&correctionDate=2019-01-01&companyId=${EMP_PARTICIPACOES}&withAuthorizations=false&withBankMovements=false`);
      let v = 0;
      lst.forEach((it) => (it.payments || []).forEach((p) => { if (String(p.paymentDate || '').slice(0, 7) === mes && this.ehPagamento(p)) v += Number(p.netAmount != null ? p.netAmount : p.grossAmount) || 0; }));
      return Math.round(v * 100) / 100;
    },
    /** Preço do m² pela "Qt. indexada" do cadastro das unidades em estoque no Sienge (regra do Power BI sem venda em 3 meses). */
    async m2Indexado(cc) {
      let L = [], o = 0, n = 1;
      while (o < n) { const r = await window.siengeFetchWithRetry(`/units?enterpriseId=${encodeURIComponent(cc)}&limit=200&offset=${o}`); n = (r && r.resultSetMetadata && r.resultSetMetadata.count) || 0; L = L.concat((r && r.results) || []); o += 200; }
      const p = L.filter((u) => ['V', 'T'].indexOf(String(u.commercialStock || '').toUpperCase()) < 0 && Number(u.privateArea) > 0).map((u) => (Number(u.indexedQuantity) || 0) / Number(u.privateArea));
      return p.length ? (soma(p) / p.length) * FATOR_QT_INDEXADA : 0;
    },
    async vendasM2(mes) {
      const ini = deIdx(idx(mes) - 3) + '-01', fim = hojeIso();
      const A = window.ComercialApp;
      if (!A || typeof A.paginasSienge !== 'function') throw new Error('A leitura de vendas do Sienge não está disponível nesta página.');
      const lst = await A.paginasSienge(`/sales-contracts?initialIssueDate=${ini}&finalIssueDate=${fim}`);
      return lst;
    },

    /* ---------- base do cálculo: o mês anterior ---------- */
    ctx(mes, D) {
      if (!D) throw new Error('Sem a carga do histórico: o cálculo parte do mês anterior.');
      const ant = deIdx(idx(mes) - 1);
      const ccAnt = {}; D.cc.filter((r) => r[0] === ant && r[1] === 0).forEach((r) => { ccAnt[r[3]] = r; });
      const resAnt = {}; D.res.filter((r) => r[0] === ant && r[1] === 0 && r[2] === 0).forEach((r) => { resAnt[r[3]] = r; });
      if (!Object.keys(resAnt).length) throw new Error(`Não há ${rotM(ant)} na carga nem nos meses fechados: feche antes todos os passos de ${rotM(ant)}.`);
      const perc = {}; D.empresas.forEach((e) => { perc[e[0]] = (Number(e[2]) || 0) / 100; });
      const empDoCc = (cc) => (ccAnt[cc] && ccAnt[cc][2]) || (D.cad[cc] && D.cad[cc][1]) || '';
      return { mes, ant, D, ccAnt, resAnt, empresas: Object.keys(resAnt), perc, empDoCc, obAnt: D.ob.filter((r) => r[0] === ant && r[1] === 0) };
    },
    /** Foto da linha no mês: a prévia (se houver) ou a fechada. */
    fotoDe(mes, k, soFechada) { return (!soFechada && this.previas[mes] && this.previas[mes][k]) || (this.fotos[mes] && this.fotos[mes][k]) || null; },
    aviso(avisos, t) { if (avisos.indexOf(t) < 0) avisos.push(t); },

    percMl(cc) { try { const p = window.OrionCarteiraProj.percCc(cc).p; return p > 0 && p <= 1 ? p : 1; } catch (e) { return 1; } },
    /** Empreendimentos (3 primeiros dígitos) do balanço: com carteira ou estoque e, se pedido, com áreas ou atrasados. */
    basePrefixos(x, comAreas) {
      const b = new Set(Object.values(x.ccAnt).filter((a) => a[C.CVF_A] || a[C.A_Estoque] || (comAreas && (a[C.A_Areas] || a[C.A_Atraso]))).map((a) => prefixo(a[3])));
      ['cart', 'est'].concat(comAreas ? ['areas'] : []).forEach((k) => { const f = this.fotoDe(x.mes, k); if (f) Object.keys(f.dados.cc || {}).forEach((c) => b.add(prefixo(c))); });
      return b;
    },
    /** Avisa o que o Sienge tem em centros que o balanço não usa (como no Power BI). */
    avisoFora(avisos, fora) {
      const l = Object.entries(fora).filter(([, v]) => Math.abs(v) >= 1).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
      if (l.length) this.aviso(avisos, `Fora do balanço, como no Power BI: ${l.map(([c, v]) => `${c} (R$ ${reais(v)})`).join(', ')}.`);
    },
    /** Carteira e atrasados (uma leitura do Sienge serve aos dois passos por 15 minutos). */
    async divisaoCarteira(x) {
      const k = this.cacheCarteira;
      if (k && k.mes === x.mes && Date.now() - k.t < 9e5) return k;
      const cart = {}, rep = [], ext = [], avisos = []; let novos = 0;
      for (const e of x.empresas) {
        const daEmp = Object.keys(x.ccAnt).filter((cc) => x.ccAnt[cc][2] === e && (x.ccAnt[cc][C.CVF_A] || x.ccAnt[cc][C.A_Atraso]));
        this.setPasso(`Carteira a receber no Sienge: empresa ${e} (leva alguns minutos)…`);
        try {
          const r = await this.carteira(e, x.mes); novos += r.novos;
          if (daEmp.length && !Object.keys(r.acc).length) ext.push(...daEmp); else Object.assign(cart, r.acc);
        } catch (err) { this.aviso(avisos, `Empresa ${e}: carteira não lida (${err.message || err}); os centros dela repetem o mês anterior. Calcule de novo antes de fechar.`); rep.push(...daEmp); }
      }
      if (novos) this.aviso(avisos, `${novos} contrato(s) emitido(s) depois do fim de ${rotM(x.mes)} ficaram fora.`);
      const noBalanco = new Set(Object.keys(x.ccAnt).map(prefixo)), grupos = {}, bruto = {};
      Object.keys(cart).forEach((cc) => {
        const c = cart[cc]; if (!(c.vf || c.vp || c.atr)) return;
        bruto[cc] = [c.emp, c.vp, c.vf, c.atr];
        if (!noBalanco.has(prefixo(cc))) return;
        const g = grupos[prefixo(cc)] || (grupos[prefixo(cc)] = { vp: 0, vf: 0, atr: 0, ccs: new Set() }); g.vp += c.vp; g.vf += c.vf; g.atr += c.atr; g.ccs.add(cc);
      });
      Object.keys(x.ccAnt).forEach((cc) => { if (grupos[prefixo(cc)] && (x.ccAnt[cc][C.CVF_A] || x.ccAnt[cc][C.A_Atraso])) grupos[prefixo(cc)].ccs.add(cc); });
      const porCc = {};
      Object.values(grupos).forEach((g) => {
        const ant = (cc, f) => (x.ccAnt[cc] && x.ccAnt[cc][C[f]]) || 0;
        const baseVf = soma([...g.ccs].map((cc) => ant(cc, 'CVF_A'))), baseAt = soma([...g.ccs].map((cc) => ant(cc, 'A_Atraso')));
        // empreendimento sem carteira no mês anterior: divide pelo % do cadastro de centros (o resto no centro seguinte, da parceria)
        const novo = {};
        if (!(baseVf > 0)) [...g.ccs].forEach((cc) => { const c = cart[cc], p = this.percMl(cc), par = String(Number(cc) + 1), f = c && g.vf ? c.vf / g.vf : 0; if (!f) return; novo[cc] = (novo[cc] || 0) + f * p; if (p < 1) { novo[par] = (novo[par] || 0) + f * (1 - p); g.ccs.add(par); } });
        [...g.ccs].forEach((cc) => {
          const fv = baseVf > 0 ? ant(cc, 'CVF_A') / baseVf : novo[cc] || 0;
          const fa = baseAt > 0 ? ant(cc, 'A_Atraso') / baseAt : fv;
          const parc = !!(x.ccAnt[cc] && (x.ccAnt[cc][C.CVF_P] || x.ccAnt[cc][C.P_Atraso]));
          porCc[cc] = { emp: x.empDoCc(cc) || (cart[cc] && cart[cc].emp) || '', vp: g.vp * fv, vf: g.vf * fv, atr: g.atr * fa, parc };
        });
      });
      rep.forEach((cc) => { const a = x.ccAnt[cc]; porCc[cc] = { emp: a[2], vp: a[C.CVP_A], vf: a[C.CVF_A], atr: a[C.A_Atraso], parc: !!(a[C.CVF_P] || a[C.P_Atraso]) }; });
      this.cacheCarteira = { mes: x.mes, t: Date.now(), porCc, bruto, ext, bal: [...noBalanco], avisos };
      return this.cacheCarteira;
    },

    /* ---------- cálculo de cada linha: devolve { dados, avisos } ---------- */
    async calc_disp(x) {
      const caixa = {}, contas = [], avisos = [], ext = {}, hoje = hojeIso(), fim = fimMes(x.mes), data = fim < hoje ? fim : hoje;
      this.setPasso('Saldo das contas no Sienge…');
      if (data !== fim) this.aviso(avisos, `${rotM(x.mes)} ainda não terminou: saldo de ${hoje.split('-').reverse().join('/')}.`);
      await Promise.all(x.empresas.map(async (e) => {
        const l = await this.saldoCaixa(e, data).catch((err) => { throw new Error(`empresa ${e}: ${err.message || err}`); });
        caixa[e] = soma(l.map((c) => c.valor)); l.forEach((c) => contas.push([e, c.conta, c.valor]));
        if (!l.length && Math.abs(x.resAnt[e][8] || 0) > 1) { ext[e] = 1; contas.push([e, `Conta corrente + aplicação (em ${rotM(x.ant)}: ${reais(x.resAnt[e][8])})`, null]); }
      }));
      if (Object.keys(ext).length) this.aviso(avisos, `Empresa(s) ${Object.keys(ext).sort().join(', ')}: sem conta no Sienge. Digite o saldo do último dia do mês (enviado pela Ellenco).`);
      return { dados: { caixa, contas, ext }, avisos };
    },
    async calc_cart(x) {
      const r = await this.divisaoCarteira(x), cc = {}, ext = {}, avisos = r.avisos.slice(), bruto = {}, fora = {};
      Object.entries(r.porCc).forEach(([k, v]) => { if (Math.abs(v.vp) > 0.004 || Math.abs(v.vf) > 0.004) cc[k] = [v.emp, v.vp, v.vf, v.parc ? -v.vp : 0, v.parc ? -v.vf : 0]; });
      r.ext.forEach((k) => { if (x.ccAnt[k][C.CVF_A]) { cc[k] = [x.ccAnt[k][2], null, null, 0, 0]; ext[k] = 1; this.aviso(avisos, `Centro ${k}: carteira fora do Sienge. Digite o valor presente e o valor futuro (em ${rotM(x.ant)}: ${reais(x.ccAnt[k][C.CVP_A])} e ${reais(x.ccAnt[k][C.CVF_A])}).`); } });
      Object.entries(r.bruto).forEach(([k, v]) => { if (v[1] || v[2]) bruto[k] = v.slice(0, 3); if (r.bal.indexOf(prefixo(k)) < 0) fora[k] = v[2]; });
      this.avisoFora(avisos, fora);
      return { dados: { cc, ext, bruto, bal: r.bal }, avisos };
    },
    async calc_atr(x) {
      const r = await this.divisaoCarteira(x), cc = {}, ext = {}, avisos = r.avisos.slice(), bruto = {}, fora = {};
      Object.entries(r.porCc).forEach(([k, v]) => { if (Math.abs(v.atr) > 0.004) cc[k] = [v.emp, v.atr, v.parc ? -v.atr : 0]; });
      r.ext.forEach((k) => { if (x.ccAnt[k][C.A_Atraso]) { cc[k] = [x.ccAnt[k][2], null, 0]; ext[k] = 1; this.aviso(avisos, `Centro ${k}: atrasado fora do Sienge. Digite o valor (em ${rotM(x.ant)}: ${reais(x.ccAnt[k][C.A_Atraso])}).`); } });
      Object.entries(r.bruto).forEach(([k, v]) => { if (v[3]) bruto[k] = [v[0], v[3]]; if (r.bal.indexOf(prefixo(k)) < 0) fora[k] = v[3]; });
      this.avisoFora(avisos, fora);
      return { dados: { cc, ext, bruto, bal: r.bal }, avisos };
    },
    calc_pdis(x) { return this.calcPagar(x, 'pdis'); },
    calc_pobr(x) { return this.calcPagar(x, 'pobr'); },
    calc_pare(x) { return this.calcPagar(x, 'pare'); },
    calc_prep(x) { return this.calcPagar(x, 'prep'); },
    async calcPagar(x, k) {
      const P = PAGAR[k], avisos = [], cc = {}, bruto = {}, fora = {}, seg = deIdx(idx(x.mes) + 1);
      const lista = (await this.titulos(x)).filter((t) => t.tipo === P.tipo && (!P.mesSeguinte || t.venc === seg));
      const bal = this.basePrefixos(x, k !== 'pobr');
      if (k === 'prep') Object.values(x.ccAnt).forEach((a) => { if (Number(a[3]) >= 70000 && a[C.P_Pagar]) bal.add(prefixo(a[3])); });
      const prev = new Set();
      lista.forEach((t) => {
        if (t.prev && P.semPrevisao) { if (t.aberto && bal.has(prefixo(t.cc))) prev.add(t.cc); return; }
        bruto[t.cc] = (bruto[t.cc] || 0) + t.v;
        if (!bal.has(prefixo(t.cc))) { fora[t.cc] = (fora[t.cc] || 0) + t.v; return; }
        // distrato em parceria: os dois centros somados × % da Moura Leite, no centro principal
        let c = t.cc, f = 1;
        if (k === 'pdis') {
          const pai = String(Number(c) - 1), filho = this.percMl(pai) < 1 && !!x.D.cad[pai];
          if (DISTRATO_INTEIRO.indexOf(filho ? pai : c) >= 0) { if (filho) return; } else if (filho) { c = pai; f = this.percMl(pai); } else f = this.percMl(c);
        }
        const o = cc[c] || (cc[c] = [x.empDoCc(c) || t.emp, 0]); o[1] -= t.v * f;
      });
      if (k === 'prep' && prev.size) this.aviso(avisos, `Ainda há previsão de repasse em aberto em ${[...prev].sort().join(', ')}: confira se os títulos já foram lançados.`);
      if (k === 'prep' && !Object.keys(cc).length) this.aviso(avisos, `Nenhum título de repasse lançado com vencimento em ${rotM(seg)}: calcule depois do lançamento.`);
      this.avisoFora(avisos, fora);
      return { dados: { cc, bruto, bal: [...bal] }, avisos };
    },
    async calc_est(x) {
      const avisos = [], cc = {}, vendasMes = {};
      this.setPasso('Estoque comercial e preço do m² das vendas…');
      const unidades = await window.DadosEngenharia.listarUnidadesEstoque();
      const area = {}; unidades.forEach((u) => { area[String(u.id)] = Number(u.area) || 0; });
      const vendas = await this.vendasM2(x.mes);
      const meses3 = [deIdx(idx(x.mes) - 2), deIdx(idx(x.mes) - 1), x.mes], m2Mes = {};
      vendas.forEach((c) => {
        const m = String(c.contractDate || '').slice(0, 7); if (meses3.indexOf(m) < 0) return;
        const a = soma((c.salesContractUnits || []).map((u) => area[String(u.id)] || 0)); if (!a) return;
        const o = m2Mes[String(c.enterpriseId)] || (m2Mes[String(c.enterpriseId)] = {}), y = o[m] || (o[m] = [0, 0]);
        y[0] += Number(c.value) || 0; y[1] += a;
        if (m === x.mes) { const w = vendasMes[String(c.enterpriseId)] || (vendasMes[String(c.enterpriseId)] = [0, 0]); w[0] += Number(c.value) || 0; w[1] += a; }
      });
      const ehArea = (k) => !!(x.ccAnt[k] && (x.ccAnt[k][C.A_Areas] || x.ccAnt[k][C.P_Areas]));
      const est = {}, temUnid = new Set(unidades.map((u) => String(u.enterpriseId || '')));
      unidades.forEach((u) => { const s = String(u.commercialStock || '').toUpperCase(); if (s === 'V' || s === 'T') return; const k = String(u.enterpriseId || ''); if (!k || ehArea(k) || Number(k) >= 70000) return; const o = est[k] || (est[k] = [0, 0]); o[0]++; o[1] += Number(u.area) || 0; });
      Object.keys(x.ccAnt).forEach((k) => { if (x.ccAnt[k][C.Lotes] && !est[k] && !ehArea(k) && !temUnid.has(k)) { this.aviso(avisos, `Centro ${k}: tinha ${x.ccAnt[k][C.Lotes]} lotes em ${rotM(x.ant)} e não está no estoque comercial do Integra; repeti o mês anterior.`); est[k] = 'rep'; } });
      for (const [k, o] of Object.entries(est)) {
        const a = x.ccAnt[k], emp = x.empDoCc(k);
        if (!emp) this.aviso(avisos, `Centro ${k}: sem empresa no cadastro do histórico; ficou fora dos totais.`);
        if (o === 'rep') { cc[k] = [emp, a[C.A_Estoque], a[C.P_Estoque], a[C.Lotes], a[C.Tam], a[C.M2]]; continue; }
        const ms = Object.values(m2Mes[k] || {}).filter((y) => y[1] > 0).map((y) => y[0] / y[1]);
        let m2 = ms.length ? soma(ms) / ms.length : 0;
        if (!ms.length) {
          this.setPasso(`Preço do m² das unidades no Sienge: centro ${k}…`);
          try { m2 = await this.m2Indexado(k); } catch (e) { m2 = 0; }
          if (m2) this.aviso(avisos, `Centro ${k}: sem venda nos últimos 3 meses; R$/m² pela Qt. indexada das unidades no Sienge.`);
          else { m2 = (a && a[C.M2]) || 0; this.aviso(avisos, `Centro ${k}: sem venda nos últimos 3 meses e sem Qt. indexada no Sienge; ${m2 ? `ficou o R$/m² de ${rotM(x.ant)}` : 'o estoque dele ficou zerado'}.`); }
        }
        const val = o[1] * m2, fp = a && a[C.A_Estoque] ? -(a[C.P_Estoque] || 0) / a[C.A_Estoque] : 0;
        cc[k] = [emp, val, -val * fp, o[0], o[1], m2];
      }
      return { dados: { cc, vendas: vendasMes, bal: [...this.basePrefixos(x, false)] }, avisos };
    },
    async calc_areas(x) {
      const cc = {};
      Object.values(x.ccAnt).forEach((a) => { if (a[C.A_Areas] || a[C.P_Areas]) cc[a[3]] = [a[2], a[C.A_Areas], a[C.P_Areas], a[C.TamA], a[C.M2A]]; });
      return { dados: { cc }, avisos: [] };
    },
    async calc_part(x) {
      const emp = {}; x.empresas.forEach((e) => { if (x.resAnt[e][9]) emp[e] = x.resAnt[e][9]; });
      this.setPasso(`Pagamentos do mês da empresa ${EMP_PARTICIPACOES} no Sienge…`);
      const pago = await this.pagoParticipacoes(x.mes);
      emp['1'] = Math.round(((emp['1'] || 0) + pago) * 100) / 100;
      return { dados: { emp, pago }, avisos: [`Valor de ${rotM(x.ant)} + R$ ${pago.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} pagos em ${rotM(x.mes)} pela empresa ${EMP_PARTICIPACOES}.`] };
    },
    async calc_benf(x) { const emp = {}; x.empresas.forEach((e) => { if (x.resAnt[e][10]) emp[e] = x.resAnt[e][10]; }); return { dados: { emp }, avisos: [] }; },
    async calc_obras(x) {
      const avisos = [], ob = [];
      this.setPasso('Obras a realizar (leitura guardada do Acompanhamento de empreendimentos)…');
      // 11/12/2026 (decisão do Marcelo): sem o RAO; a mesma regra do Acompanhamento (OrionObrasApp.obraARealizar)
      const OA = window.OrionObrasApp;
      let lista = [];
      try {
        if (!OA || typeof OA.obraARealizar !== 'function') throw new Error('Acompanhamento de empreendimentos não carregado nesta página');
        lista = (await OA.obraARealizar()) || [];
        if (!lista.length) throw new Error(OA.erro || 'nenhuma obra acompanhada');
      } catch (e) { lista = []; this.aviso(avisos, `Obras a realizar não lidas (${e.message || e}); as obras vêm com o valor de ${rotM(x.ant)} para digitar.`); }
      // código da obra no balanço (ex.: 13900) × obra do Acompanhamento: código do orçamento no Sienge ou um dos centros dela
      const daObra = (obra) => lista.find((o) => String(o.obra) === obra) || lista.find((o) => (o.centros || []).map(String).indexOf(obra) >= 0) || null;
      const dt = (iso) => (iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(2, 4) : '');
      const seg = deIdx(idx(x.mes) + 1), fim = fimMes(x.mes), limite = fimMes(seg);
      // empresa ainda ativa: com carteira, estoque ou áreas, ou com caixa (o do mês, se a Disponibilidade já foi calculada)
      const disp = this.fotoDe(x.mes, 'disp'), caixaDe = (e) => (disp ? disp.dados.caixa[e] || 0 : x.resAnt[e][8] || 0);
      const ativa = new Set(Object.values(x.ccAnt).filter((a) => a[C.CVF_A] || a[C.A_Estoque] || a[C.A_Areas]).map((a) => a[2]).concat(x.empresas.filter((e) => Math.abs(caixaDe(e)) > 1)));
      const usadas = new Set();
      const doAnterior = (a, obra, motivo) => {
        if (ativa.has(a[2])) { ob.push([a[2], obra, a[4] || '', a[5], 'digitado']); this.aviso(avisos, `Obra ${obra}: ${motivo}; veio o valor de ${rotM(x.ant)} para conferir ou digitar.`); }
        else this.aviso(avisos, `Obra ${obra}: ${motivo} e a empresa ${a[2]} não tem mais carteira, estoque nem caixa; saiu do balanço.`);
      };
      // o saldo da função começa no mês seguinte ao do cálculo; no balanço vale tudo o que falta pagar, na leitura mais
      // perto do fim do mês fechado (por isso o aviso quando a leitura é de antes do fim do mês ou de bem depois)
      const lancar = (o, obra, a) => {
        usadas.add(o);
        const produto = (a && a[4]) || (x.D.cad[obra] && x.D.cad[obra][0]) || '';
        const emp = (a && a[2]) || x.empDoCc(obra) || x.empDoCc(o.centro);
        const v = Math.round(soma(Object.values(o.meses || {})) * 100) / 100;
        if (!(v > 0.5)) { if (a && a[5]) this.aviso(avisos, `Obra ${obra}: sem saldo de obra a realizar no Sienge (leitura de ${dt(o.lidoEm)}: orçamento de obra todo pago ou lançado); saiu do balanço.`); return; }
        if (!emp) return this.aviso(avisos, `Obra ${obra}: sem empresa no cadastro; ficou fora dos totais.`);
        ob.push([emp, obra, produto, -v, `Sienge ${dt(o.lidoEm)}`]);
        const lido = String(o.lidoEm || '').slice(0, 10);
        if (lido && lido < fim) this.aviso(avisos, `Obra ${obra}: leitura do Sienge de ${dt(o.lidoEm)}, antes do fim de ${rotM(x.mes)}; o que foi pago ou lançado depois ainda conta como a realizar (Atualizar com o Sienge no Acompanhamento).`);
        else if (lido > limite) this.aviso(avisos, `Obra ${obra}: leitura do Sienge de ${dt(o.lidoEm)}, depois de ${rotM(seg)}; o que foi pago desde o fim de ${rotM(x.mes)} já saiu do saldo.`);
      };
      x.obAnt.forEach((a) => {
        const obra = String(a[3]), o = daObra(obra);
        if (!o) return lista.length ? doAnterior(a, obra, 'não está no Acompanhamento de empreendimentos') : doAnterior(a, obra, 'sem leitura das obras');
        if (o.aviso) { usadas.add(o); return doAnterior(a, obra, `sem saldo de obra do Sienge (${o.aviso})`); }
        lancar(o, obra, a);
      });
      // obra em andamento com saldo no Sienge que não estava no balanço do mês anterior
      lista.forEach((o) => {
        if (usadas.has(o) || o.aviso || o.fase !== 'Em Andamento' || !(o.total > 0.5)) return;
        const obra = String(o.obra || o.centro);
        if (ob.some((r) => String(r[1]) === obra)) return;
        const n = ob.length; lancar(o, obra, null);
        if (ob.length > n) this.aviso(avisos, `Obra ${obra}: entrou no balanço agora (não estava em ${rotM(x.ant)}).`);
      });
      return { dados: { ob }, avisos };
    },
    async calc_dist(x) {
      this.setPasso('Distribuições do mês no Sienge…');
      const soc = {}; x.D.dist.forEach((r) => { if (r[3]) soc[String(r[3]).toUpperCase()] = r[8]; });
      return { dados: { rows: await this.distribuicoes(x.mes, soc) }, avisos: [] };
    },

    /** Total da linha (ativo e parte dos parceiros) a partir dos dados da foto. */
    totalLinha(k, d) {
      const s = (o, i) => soma(Object.values(o || {}).map((v) => v[i]));
      switch (k) {
        case 'disp': return [soma(Object.values(d.caixa || {})), 0];
        case 'cart': return [s(d.cc, 1), s(d.cc, 3)];
        case 'atr': return [s(d.cc, 1), s(d.cc, 2)];
        case 'est': return [s(d.cc, 1), s(d.cc, 2)];
        case 'areas': return [s(d.cc, 1), s(d.cc, 2)];
        case 'part': case 'benf': return [soma(Object.values(d.emp || {})), 0];
        case 'obras': return [soma((d.ob || []).map((r) => r[3])), 0];
        case 'pdis': case 'pobr': case 'pare': case 'prep': return [s(d.cc, 1), 0];
        case 'dist': return [soma((d.rows || []).map((r) => r[7])), 0];
        default: return [0, 0];
      }
    },
    /** Total da linha no histórico (Individual, valor presente, todas as empresas). */
    totalHist(k, mes) {
      const D = window.OrionBPCarga.dados, L = LIN[k], rs = D.res.filter((r) => r[0] === mes && r[1] === 0 && r[2] === 0);
      if (!rs.length) return null;
      if (PAGAR[k]) return [soma((D.cp || []).filter((r) => r[0] === mes && r[1] === 0 && r[4] === PAGAR[k].tipo).map((r) => r[5])), 0];
      return [soma(rs.map((r) => r[L.a])), L.p ? soma(rs.map((r) => r[L.p])) : 0];
    },

    /** Monta o mês (linhas de resumo, por empreendimento, obras, contas e distribuições) com as fotos de todos os passos. */
    montarMes(mes, f, D) {
      const x = this.ctx(mes, D), d = (k) => (f[k] && f[k].dados) || {};
      const novo = {}, linha = (cc, emp) => novo[cc] || (novo[cc] = [mes, 0, emp || x.empDoCc(cc), cc].concat(new Array(N_CC - 4).fill(0)));
      Object.entries(d('cart').cc || {}).forEach(([k, v]) => { const L = linha(k, v[0]); L[C.CVP_A] = v[1]; L[C.CVF_A] = v[2]; L[C.CVP_P] = v[3]; L[C.CVF_P] = v[4]; });
      Object.entries(d('atr').cc || {}).forEach(([k, v]) => { const L = linha(k, v[0]); L[C.A_Atraso] = v[1]; L[C.P_Atraso] = v[2]; });
      Object.entries(d('est').cc || {}).forEach(([k, v]) => { const L = linha(k, v[0]); L[C.A_Estoque] = v[1]; L[C.P_Estoque] = v[2]; L[C.Lotes] = v[3]; L[C.Tam] = v[4]; L[C.M2] = v[5]; });
      Object.entries(d('areas').cc || {}).forEach(([k, v]) => { const L = linha(k, v[0]); L[C.A_Areas] = v[1]; L[C.P_Areas] = v[2]; L[C.TamA] = v[3] || 0; L[C.M2A] = v[4] || 0; });
      Object.keys(PAGAR).forEach((p) => Object.entries(d(p).cc || {}).forEach(([k, v]) => { linha(k, v[0])[C.P_Pagar] += v[1]; }));
      const ccs = Object.values(novo).filter((L) => L[2] && L.slice(4).some((v) => Math.abs(v) > 0.004));
      const caixa = d('disp').caixa || {}, part = d('part').emp || {}, benf = d('benf').emp || {};
      const ob = (d('obras').ob || []).map((r) => [mes, 0, r[0], r[1], r[2], r[3]]);
      const dist = d('dist').rows || [];
      const empresas = [...new Set(x.empresas.concat(ccs.map((L) => L[2])).concat(Object.keys(caixa)))];
      const sc = (e, fld) => soma(ccs.filter((L) => L[2] === e).map((L) => L[C[fld]]));
      const res = [], cc = [], obF = [], cx = [], cp = [];
      const pe = (e) => (x.perc[e] != null ? x.perc[e] : 1);
      empresas.forEach((e) => {
        const obrasE = soma(ob.filter((r) => r[2] === e).map((r) => r[5])), distE = e === '1' ? soma(dist.map((r) => r[7])) : 0;
        const pagarE = sc(e, 'P_Pagar');
        [0, 1].forEach((ct) => {
          const base = [sc(e, 'A_Areas'), sc(e, 'A_Estoque'), sc(e, ct ? 'CVF_A' : 'CVP_A'), sc(e, 'A_Atraso'), caixa[e] || 0, part[e] || 0, benf[e] || 0,
            sc(e, 'P_Areas'), sc(e, 'P_Estoque'), sc(e, ct ? 'CVF_P' : 'CVP_P'), sc(e, 'P_Atraso'), obrasE, pagarE, distE, sc(e, 'Lotes')];
          res.push([mes, 0, ct, e].concat(base));
          res.push([mes, 1, ct, e].concat(base.map((v, i) => (i >= 13 ? v : v * pe(e)))));
        });
      });
      const sem = [C.Lotes, C.Tam, C.M2, C.TamA, C.M2A];
      ccs.forEach((L) => { cc.push(L); cc.push(L.map((v, i) => (i === 1 ? 1 : i < 4 || sem.indexOf(i) >= 0 ? v : v * pe(L[2])))); });
      ob.forEach((r) => { obF.push(r); obF.push([r[0], 1, r[2], r[3], r[4], r[5] * pe(r[2])]); });
      (d('disp').contas || []).forEach((c) => { cx.push([mes, 0, c[0], '', c[1], '', c[2]]); cx.push([mes, 1, c[0], '', c[1], '', c[2] * pe(c[0])]); });
      // contas a pagar por tipo, como na tela do Power BI
      Object.keys(PAGAR).forEach((p) => Object.entries(d(p).cc || {}).forEach(([k, v]) => {
        if (Math.abs(v[1]) < 0.005) return; const e = v[0] || x.empDoCc(k);
        cp.push([mes, 0, e, k, PAGAR[p].tipo, v[1]]); cp.push([mes, 1, e, k, PAGAR[p].tipo, v[1] * pe(e)]);
      }));
      const arred = (a) => a.map((r) => r.map((v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v)));
      return { mes, res: arred(res), cc: arred(cc), ob: arred(obF), cx: arred(cx), cp: arred(cp), dist };
    },

    /* ---------- ações da tela ---------- */
    setPasso(t) { this.passo = t; this.render(); },
    async calcular(k) {
      if (this.lendo) return;
      if (!this.isAdm()) { this.msg = 'Só um administrador calcula e fecha o mês.'; this.render(); return; }
      const mes = this.mesEscolhido, D = window.OrionBPCarga.dados;
      this.lendo = k; this.msg = ''; this.aberta = k; this.render();
      try {
        const x = this.ctx(mes, D);
        // Recalcular lê o Sienge de novo
        if (this.previas[mes] && this.previas[mes][k]) { if (k === 'cart' || k === 'atr') this.cacheCarteira = null; if (PAGAR[k]) this.cacheTitulos = null; }
        const r = await this['calc_' + k](x);
        (this.previas[mes] || (this.previas[mes] = {}))[k] = { linha: k, mes, dados: r.dados, avisos: r.avisos, em: new Date().toISOString(), por: window.OrionStore.usuario(), posicao: hojeIso() };
        if (window.OrionBPConferir) window.OrionBPConferir.refazer(mes, k);
      } catch (e) { this.msg = `${LIN[k].nome}: não calculou (${e.message || e}).`; }
      this.lendo = ''; this.passo = ''; this.render();
    },
    /** Valor digitado numa linha da prévia (áreas, participações, benfeitorias e obras sem orçamento no Sienge). */
    editar(k, chave, i, txt) {
      const p = this.previas[this.mesEscolhido] && this.previas[this.mesEscolhido][k]; if (!p) return;
      const v = Number(String(txt).replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.'));
      if (!Number.isFinite(v)) { this.msg = 'Valor inválido: use números, como 1.234.567,89.'; this.render(); return; }
      if (k === 'part' || k === 'benf') p.dados.emp[chave] = v;
      else if (k === 'areas' || k === 'cart' || k === 'atr') p.dados.cc[chave][i] = v;
      else if (k === 'disp') { p.dados.contas.forEach((c) => { if (c[0] === chave && p.dados.ext[chave]) c[2] = v; }); p.dados.caixa[chave] = v; }
      else if (k === 'obras') p.dados.ob[Number(chave)][3] = v;
      p.editado = true; this.render();
    },
    /** Quantos valores digitados ainda faltam no passo. */
    faltando(k, d) {
      if (k === 'disp') return (d.contas || []).filter((c) => c[2] == null).length;
      return k === 'cart' || k === 'atr' ? soma(Object.values(d.cc || {}).map((v) => v.filter((y) => y == null).length)) : 0;
    },
    async confirmar(titulo, texto, botao) { return window.MlJanela ? window.MlJanela.confirmar({ titulo, texto, botao }) : window.confirm(texto); },
    async fechar(k) {
      const mes = this.mesEscolhido, D = window.OrionBPCarga.dados, p = this.previas[mes] && this.previas[mes][k];
      if (!p || this.lendo) return;
      if (!this.isAdm()) { this.msg = 'Só um administrador fecha o mês.'; this.render(); return; }
      if (mes <= D.ate) { this.msg = `${rotM(mes)} está dentro da carga do Power BI: esse mês serve só para conferir.`; this.render(); return; }
      if (mes >= hojeIso().slice(0, 7)) { this.msg = `${rotM(mes)} ainda não terminou: por enquanto dá para calcular e conferir, não para fechar.`; this.render(); return; }
      const falta = this.faltando(k, p.dados);
      if (falta) { this.aberta = k; this.msg = `${LIN[k].nome}: ${falta === 1 ? 'falta digitar 1 valor' : `faltam ${falta} valores digitados`} no detalhe, embaixo.`; this.render(); return; }
      const CF = window.OrionBPConferir, conf = CF && CF.de(mes, k), titulo = `Fechar ${LIN[k].nome} de ${rotM(mes)}`;
      if (conf && !conf.bate) {
        const obs = await window.MlJanela.pedirTexto({ titulo, texto: `A conferência com o arquivo do Sienge tem diferença de R$ ${reais(conf.dif)}. Se quiser, escreva o motivo.`, rotulo: 'Observação', valor: p.obs || '', botao: 'Fechar com a diferença', obrigatorio: false });
        if (obs == null) return;
        p.obs = obs;
      } else if (!(await this.confirmar(titulo, `${LIN[k].rel && !conf ? 'Este passo ainda não foi conferido com o arquivo do Sienge. ' : ''}A foto fica guardada; reabrir não a apaga.`, 'Fechar o passo'))) return;
      this.lendo = k; this.render();
      try {
        const B = window.OrionBanco, id = `${mes}_${k}_${Date.now()}`, txt = JSON.stringify(p);
        if (txt.length > 900000) throw new Error('A foto da linha ficou grande demais para um documento.');
        await B.setDoc(B.doc(B.db, 'bp_meses_linhas', id), { mes, linha: k, txt, em: p.em, por: p.por });
        await this.lerCfg();
        const cfg = JSON.parse(JSON.stringify(this.cfg)), info = cfg.meses[mes] || (cfg.meses[mes] = { linhas: {}, historico: [], completo: false });
        info.linhas[k] = { id, em: new Date().toISOString(), por: window.OrionStore.usuario(), posicao: p.posicao };
        if (conf) (info.conferencias || (info.conferencias = {}))[k] = await CF.guardar(mes, k);
        info.completo = LINHAS.every((l) => info.linhas[l.k]);
        this.versaoCfg = await window.OrionStore.gravar('bp_meses', cfg, this.versaoCfg);
        this.cfg = cfg;
        (this.fotos[mes] || (this.fotos[mes] = {}))[k] = Object.assign({ id }, p);
        delete this.previas[mes][k];
        if (info.completo) {
          this.juntar(D, this.montarMes(mes, this.fotos[mes], D));
          if (window.OrionBPApp) window.OrionBPApp.aoTrocarCarga();
          this.msg = `${rotM(mes)} completo: todos os passos estão fechados e o mês já aparece em todas as abas.`;
        } else this.msg = `${LIN[k].nome} de ${rotM(mes)}: passo fechado.`;
      } catch (e) { this.msg = 'Não gravou: ' + (e.message || e); }
      this.lendo = ''; this.render();
    },
    async reabrir(k) {
      const mes = this.mesEscolhido, D = window.OrionBPCarga.dados;
      if (!this.isAdm() || this.lendo) return;
      if (!(await this.confirmar(`Reabrir ${LIN[k].nome} de ${rotM(mes)}`, 'A foto atual fica guardada no histórico; o mês sai das abas até o passo ser fechado de novo.', 'Reabrir'))) return;
      this.lendo = k; this.render();
      try {
        await this.lerCfg();
        const cfg = JSON.parse(JSON.stringify(this.cfg)), info = cfg.meses[mes];
        if (!info || !info.linhas[k]) throw new Error('a linha já está aberta.');
        (info.historico || (info.historico = [])).push(Object.assign({ linha: k, reabertoEm: new Date().toISOString(), reabertoPor: window.OrionStore.usuario() }, info.linhas[k]));
        const eraCompleto = info.completo;
        delete info.linhas[k]; info.completo = false;
        this.versaoCfg = await window.OrionStore.gravar('bp_meses', cfg, this.versaoCfg);
        this.cfg = cfg;
        const f = this.fotos[mes] && this.fotos[mes][k];
        if (f) { (this.previas[mes] || (this.previas[mes] = {}))[k] = Object.assign({}, f, { id: undefined }); delete this.fotos[mes][k]; }
        if (eraCompleto) {
          // o mês e os seguintes saem das abas (os seguintes partem deste)
          Object.keys(D.fechados || {}).filter((m) => m >= mes).forEach((m) => this.retirar(D, m));
          if (window.OrionBPApp) window.OrionBPApp.aoTrocarCarga();
        }
        this.msg = `${LIN[k].nome} de ${rotM(mes)}: passo reaberto.`;
      } catch (e) { this.msg = 'Não reabriu: ' + (e.message || e); }
      this.lendo = ''; this.render();
    },
    async escolherMes(mes) {
      this.mesEscolhido = mes; this.aberta = ''; this.msg = ''; this.render();
      try { await this.lerCfg(); await this.lerFotos(mes); if (window.OrionBPConferir) await window.OrionBPConferir.lerGuardadas(mes, this.infoMes(mes)); } catch (e) { this.msg = 'Não li os passos fechados: ' + (e.message || e); }
      this.render();
    },
    abrir(k) { this.aberta = this.aberta === k ? '' : k; this.render(); },
    render() { if (window.OrionBPApp) window.OrionBPApp.render(); },

    /* ---------- tela ---------- */
    /** Detalhe de uma linha: colunas e linhas (células com valor, formato e, nas digitadas, o que editar). */
    detalhe(k, d, D, editavel) {
      const nomeEmp = (e) => { const x = D.empresas.find((y) => y[0] === e); return x ? `${e} · ${x[1]}` : e; };
      const nomeCc = (c) => `${c}${D.cad[c] ? ' · ' + D.cad[c][0] : ''}`;
      const ord = (o) => Object.entries(o || {}).sort((a, b) => Math.abs(b[1][1] || 0) - Math.abs(a[1][1] || 0));
      const inp = (chave, i, v) => (editavel ? { inp: [chave, i], v } : { v }), ext = d.ext || {};
      const falta = (o) => Object.entries(o || {}).sort((a, b) => (ext[b[0]] ? 1 : 0) - (ext[a[0]] ? 1 : 0) || Math.abs(b[1][1] || 0) - Math.abs(a[1][1] || 0));
      switch (k) {
        case 'disp': return { cols: ['Empresa', 'Conta', '#Saldo'], rows: (d.contas || []).slice().sort((a, b) => (ext[b[0]] ? 1 : 0) - (ext[a[0]] ? 1 : 0) || b[2] - a[2]).map((c) => [nomeEmp(c[0]), c[1], ext[c[0]] ? inp(c[0], 2, c[2]) : { v: c[2] }]) };
        case 'cart': return { cols: ['Empreendimento', 'Empresa', '#Valor presente', '#Valor futuro', '#Parceiros (VP)', '#Parceiros (VF)'], rows: falta(d.cc).map(([c, v]) => [nomeCc(c), nomeEmp(v[0]), ext[c] ? inp(c, 1, v[1]) : { v: v[1] }, ext[c] ? inp(c, 2, v[2]) : { v: v[2] }, { v: v[3] }, { v: v[4] }]) };
        case 'atr': return { cols: ['Empreendimento', 'Empresa', '#Atrasado', '#Parceiros'], rows: falta(d.cc).map(([c, v]) => [nomeCc(c), nomeEmp(v[0]), ext[c] ? inp(c, 1, v[1]) : { v: v[1] }, { v: v[2] }]) };
        case 'est': return { cols: ['Empreendimento', 'Empresa', '#Lotes', '#Área (m²)', '#R$/m²', '#Valor', '#Parceiros'], rows: ord(d.cc).map(([c, v]) => [nomeCc(c), nomeEmp(v[0]), { v: v[3], n: 1 }, { v: v[4], n: 1 }, { v: v[5], n: 1 }, { v: v[1] }, { v: v[2] }]) };
        case 'areas': return { cols: ['Empreendimento', 'Empresa', '#Valor', '#Parceiros'], rows: ord(d.cc).map(([c, v]) => [nomeCc(c), nomeEmp(v[0]), inp(c, 1, v[1]), inp(c, 2, v[2])]) };
        case 'part': case 'benf': return { cols: ['Empresa', '#Valor'], rows: Object.entries(d.emp || {}).map(([e, v]) => [nomeEmp(e), inp(e, 0, v)]) };
        case 'obras': return { cols: ['Obra', 'Empresa', 'Origem', '#Valor a realizar'], rows: (d.ob || []).map((r, i) => [nomeCc(r[1]), nomeEmp(r[0]), r[4], r[4] === 'digitado' ? inp(String(i), 3, r[3]) : { v: r[3] }]) };
        case 'pdis': case 'pobr': case 'pare': case 'prep': return { cols: ['Centro de custo', 'Empresa', '#A pagar'], rows: ord(d.cc).map(([c, v]) => [nomeCc(c), nomeEmp(v[0]), { v: v[1] }]) };
        case 'dist': return { cols: ['Data', 'Sócio', 'Plano', '#Valor'], rows: (d.rows || []).map((r) => [r[0].split('-').reverse().join('/'), r[3], r[2], { v: r[7] }]) };
        default: return { cols: [], rows: [] };
      }
    },

    html(esc, fmt) {
      const D = window.OrionBPCarga.dados; if (!D) return '';
      const adm = this.isAdm();
      const meses = [...new Set(D.res.map((r) => r[0]))].sort(), ultimo = meses[meses.length - 1];
      const atual = hojeIso().slice(0, 7), CF = window.OrionBPConferir, N = LINHAS.length;
      const opcoes = []; for (let i = idx(ultimo) + 1; i <= idx(atual); i++) opcoes.push(deIdx(i));
      // meses com linhas fechadas mas ainda incompletos também aparecem
      Object.keys((this.cfg && this.cfg.meses) || {}).forEach((m) => { if (m > D.ate && opcoes.indexOf(m) < 0 && !D.fechados?.[m]) opcoes.push(m); });
      opcoes.sort(); opcoes.push(D.ate);
      if (!this.mesEscolhido) { this.mesEscolhido = opcoes[0]; setTimeout(() => this.escolherMes(this.mesEscolhido), 0); }
      const mes = this.mesEscolhido, conferir = mes <= D.ate, ensaio = mes >= atual, info = this.infoMes(mes);
      const nFech = LINHAS.filter((l) => info.linhas[l.k]).length;
      const histMes = conferir ? mes : deIdx(idx(mes) - 1);
      const dia5 = deIdx(idx(mes) + 1) + '-05';
      const fmtN = (v, n) => (v == null || !Number.isFinite(Number(v)) ? '–' : n ? Math.round(v).toLocaleString('pt-BR') : fmt(v));
      const proximo = (LINHAS.find((l) => !info.linhas[l.k] && !(conferir || ensaio ? this.fotoDe(mes, l.k) : false)) || {}).k;
      const hora = (t) => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      const linhasQuadro = LINHAS.map((l, n) => {
        const fech = info.linhas[l.k], prev = this.previas[mes] && this.previas[mes][l.k], foto = prev || (this.fotos[mes] && this.fotos[mes][l.k]);
        const t = foto ? this.totalLinha(l.k, foto.dados) : null, h = this.totalHist(l.k, histMes), falta = prev ? this.faltando(l.k, prev.dados) : 0;
        const sit = this.lendo === l.k ? '<span class="bp-selo bp-s-lendo">lendo…</span>'
          : falta ? `<span class="bp-selo bp-s-falta">falta digitar ${falta}</span>`
          : prev ? `<span class="bp-selo bp-s-prev">${prev.editado ? 'calculado e editado' : 'calculado'}</span>`
          : fech ? `<span class="bp-selo bp-s-fech">fechado ${new Date(fech.em).toLocaleDateString('pt-BR')}</span>`
          : `<span class="bp-selo bp-s-aberta">${l.k === proximo ? 'próximo' : 'aberto'}</span>`;
        const tarde = l.dia && foto && foto.posicao > dia5 && !conferir;
        const sub = fech && !prev ? `<small title="${esc(fech.por)}">${esc(String(fech.por || '').split('@')[0])}</small>` : foto ? `<small class="${tarde ? 'bp-tarde' : ''}" ${tarde ? 'title="Sai na posição do dia do cálculo"' : ''}>${hora(foto.em)}</small>` : '';
        const conf = CF && CF.de(mes, l.k);
        const cel = !l.rel ? '<small>digitado</small>' : conf ? `<span class="bp-selo ${conf.info ? 'bp-s-lendo' : conf.bate ? 'bp-s-fech' : 'bp-s-falta'}">${conf.info ? 'comparado' : conf.bate ? 'bate' : 'dif. ' + reais(conf.dif)}</span><small>arquivo ${conf.emissao || 'sem hora'}</small>` : '<small>não conferido</small>';
        const par = this.lendo ? 'disabled' : '', stop = 'event.stopPropagation();';
        const bot = adm ? `${!fech || prev ? `<button type="button" class="btn ${l.k === proximo ? 'btn-primary' : 'btn-outline'} bp-mini" ${par} onclick="${stop}OrionBPCalc.calcular('${l.k}')">${prev ? 'Recalcular' : 'Calcular'}</button>` : ''}
            ${CF && l.rel && foto ? `<button type="button" class="btn btn-outline bp-mini" ${par} title="Escolher o Excel do Sienge (${esc(l.rel)})" onclick="${stop}OrionBPConferir.escolher('${l.k}')">Conferir</button>` : ''}
            ${prev && !conferir && !ensaio ? `<button type="button" class="btn btn-primary bp-mini" ${par} onclick="${stop}OrionBPCalc.fechar('${l.k}')">Fechar</button>` : ''}
            ${fech && !prev ? `<button type="button" class="btn btn-outline bp-mini" ${par} onclick="${stop}OrionBPCalc.reabrir('${l.k}')">Reabrir</button>` : ''}` : '';
        const val = (y) => (y ? `${fmt(y[0])}${l.p ? `<small>parceiros ${fmt(y[1])}</small>` : ''}` : '–');
        return `${n === 0 || LINHAS[n - 1].bloco !== l.bloco ? `<tr class="bp-sub"><td colspan="6">${l.bloco}</td></tr>` : ''}<tr class="is-clicavel ${this.aberta === l.k ? 'bp-ativa' : ''}" tabindex="0" onclick="OrionBPCalc.abrir('${l.k}')" onkeydown="if(event.key==='Enter')OrionBPCalc.abrir('${l.k}')">
          <td title="${esc(l.fonte)}${l.filtro ? '&#10;' + esc(l.filtro) : ''}"><b>${n + 1}.</b> ${l.nome}${l.rel ? `<small>Sienge ${l.rel}</small>` : ''}</td><td>${sit}${sub}</td>
          <td class="is-right">${val(t)}</td><td class="is-right">${val(h)}</td><td>${cel}</td>
          <td class="bp-acoes">${bot}</td></tr>`;
      }).join('');
      // detalhe da linha aberta
      let det = '';
      if (this.aberta) {
        const l = LIN[this.aberta], prev = this.previas[mes] && this.previas[mes][l.k], foto = prev || (this.fotos[mes] && this.fotos[mes][l.k]);
        if (foto) {
          const T = this.detalhe(l.k, foto.dados, D, !!prev && adm);
          const cel = (c) => {
            if (c == null || typeof c !== 'object') return `<td title="${esc(c)}">${esc(c)}</td>`;
            if (c.inp) return `<td class="is-right"><input class="bp-inp" value="${c.v == null ? '' : (Math.round(c.v * 100) / 100).toLocaleString('pt-BR')}" placeholder="digite" onchange="OrionBPCalc.editar('${l.k}','${esc(c.inp[0])}',${c.inp[1]},this.value)"></td>`;
            return `<td class="is-right">${fmtN(c.v, c.n)}</td>`;
          };
          det = `<div class="bp-card"><h4>${l.nome} · ${rotM(mes)} ${prev ? '(prévia)' : '(fechado)'}</h4>
            <p class="bp-fonte">${esc(l.fonte)} ${foto.em ? `Calculado em ${hora(foto.em)}.` : ''}${foto.obs ? ` Observação do fechamento: ${esc(foto.obs)}` : ''}</p>
            ${l.filtro ? `<p class="bp-fonte"><b>Relatório ${esc(l.rel)}:</b> ${esc(l.filtro)}</p>` : ''}
            ${foto.avisos && foto.avisos.length ? `<ul class="bp-avisos">${foto.avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
            ${CF ? CF.html(mes, l.k, D, esc, fmt) : ''}
            <div class="cc-scroll" style="max-height:460px;"><table class="cc-table bp-tab"><thead><tr>${T.cols.map((c) => (c[0] === '#' ? `<th class="is-right">${c.slice(1)}</th>` : `<th>${c}</th>`)).join('')}</tr></thead>
            <tbody>${T.rows.length ? T.rows.map((r) => `<tr>${r.map(cel).join('')}</tr>`).join('') : `<tr><td colspan="${T.cols.length}" style="text-align:center;padding:30px;white-space:normal;">Nada neste passo.</td></tr>`}</tbody></table></div></div>`;
        } else det = `<div class="bp-card"><p>${l.nome}: ainda não calculado. ${esc(l.fonte)} ${l.filtro ? `<br><b>Relatório ${esc(l.rel)}:</b> ${esc(l.filtro)}` : ''}</p></div>`;
      }
      // soma das linhas calculadas ou fechadas (para conferir com o histórico)
      const tot = LINHAS.reduce((o, l) => { const f = this.fotoDe(mes, l.k); if (!f || l.k === 'dist') return o; const t = this.totalLinha(l.k, f.dados); o.n++; o.v += t[0] + t[1]; return o; }, { n: 0, v: 0 });
      const totH = LINHAS.reduce((s, l) => { if (l.k === 'dist') return s; const h = this.totalHist(l.k, histMes); return s + (h ? h[0] + h[1] : 0); }, 0);
      return `<div class="bp-card"><h4>Fechamento do mês, na ordem dos relatórios do Sienge</h4>
        <p>Em cada passo: tire o relatório no Sienge, clique em <b>Calcular</b> no mesmo momento, depois em <b>Conferir</b> e escolha o arquivo, e por fim em <b>Fechar</b>. O mês só aparece nas abas quando os ${N} passos estiverem fechados.</p>
        <div class="bp-barra"><label>Mês <select onchange="OrionBPCalc.escolherMes(this.value)">${opcoes.map((m) => `<option value="${m}" ${m === mes ? 'selected' : ''}>${rotM(m)}${m <= D.ate ? ' (conferir com o Power BI)' : m >= atual ? ' (em andamento)' : ''}</option>`).join('')}</select></label>
          <span class="bp-fonte">${conferir ? 'Mês da carga do Power BI: dá para calcular e comparar, não para fechar.' : ensaio ? `${rotM(mes)} ainda não terminou: dá para calcular e conferir como ensaio; nada é gravado.` : nFech === N ? `<b>${rotM(mes)} completo</b>: já aparece em todas as abas.` : `${nFech} de ${N} passos fechados.`}</span></div>
        ${this.lendo && this.passo ? `<p class="bp-fonte">${esc(this.passo)}</p>` : ''}
        ${this.msg ? `<p class="bp-msg">${esc(this.msg)}</p>` : ''}
        <div class="cc-scroll bp-quadro-scroll"><table class="cc-table bp-tab bp-quadro"><colgroup><col><col style="width:130px"><col style="width:155px"><col style="width:155px"><col style="width:135px"><col style="width:235px"></colgroup>
          <thead><tr><th>Passo</th><th>Situação</th><th class="is-right">Valor</th><th class="is-right">${conferir ? 'Power BI' : rotM(histMes)}</th><th>Conferência</th><th></th></tr></thead>
          <tbody>${linhasQuadro}
          <tr class="bp-total"><td>Saldo (PL) dos passos calculados</td><td>${tot.n} de ${N - 1}</td><td class="is-right">${tot.n ? fmt(tot.v) : '–'}</td><td class="is-right">${fmt(totH)}</td><td></td><td></td></tr></tbody></table></div>
        <p class="bp-nota">Individual, carteira a valor presente, todas as empresas; Distribuições do mês não entram no saldo. Clique num passo para ver o detalhe${adm ? ', a conferência e os valores que são digitados' : ''}.</p>
      </div>${det}`;
    }
  };

  Object.assign(Calc, { LINHAS, LIN, PAGAR, rotM, fimMes, idx, deIdx, prefixo, soma, maisDias, EMP_PARTICIPACOES });
  window.OrionBPCalc = Calc;
})();
