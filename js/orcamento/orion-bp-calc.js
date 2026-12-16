/* Órion › Balanço Patrimonial › fechamento do mês pelo Integra, linha por linha (09/12/2026).
 * Cada linha do balanço depende de algo que fica pronto num dia diferente (conciliação do caixa, posição da carteira no
 * dia 1, leitura das obras no Sienge, lançamento das contas a pagar, valores da diretoria). Por isso cada linha é calculada e fechada
 * sozinha; o mês só entra nas abas quando as 10 linhas estiverem fechadas (decisão do Marcelo). Só administrador calcula,
 * fecha e reabre. Regras de cada linha (conferidas contra nov/26 do Power BI):
 *  - Disponibilidade: saldo de todas as contas da empresa no Sienge no último dia do mês, menos a conta "1-1".
 *  - Carteira a performar / Atrasados a receber: saldo devedor dos contratos no Sienge (valor presente e valor corrigido
 *    das parcelas a vencer; valor corrigido das vencidas), na posição do dia do cálculo. O Sienge põe o contrato num só
 *    centro de custo; o Power BI divide entre os centros do empreendimento (mesmos 3 primeiros dígitos, ex.: 13900 e 13901)
 *    pelo rateio da parceria: a divisão usa a participação de cada centro no mês anterior. Centros 7xxxx ficam fora. Parte dos
 *    parceiros = a carteira dos centros que são do parceiro (os que tinham passivo no mês anterior).
 *  - Estoque: lotes não vendidos (estoque comercial) × área × R$/m² médio das vendas dos últimos 3 meses que tiveram venda
 *    (valor do contrato ÷ área); sem venda nos 3 meses, o R$/m² do mês anterior. Parte dos parceiros na proporção do mês anterior.
 *  - Áreas para lotear, Participações e Benfeitorias: digitadas na tela (vêm sugeridos os valores do mês anterior).
 *  - Obras a realizar (11/12/2026, decisão do Marcelo: sem o RAO): a mesma regra do Acompanhamento de empreendimentos,
 *    OrionObrasApp.obraARealizar(): saldo de obra (04.03 e 05.11) do orçamento da obra no Sienge ainda não pago nem lançado
 *    (os títulos de obra em aberto ficam só em Contas a pagar, 2.02.02), na última leitura guardada de cada obra. Obra sem
 *    leitura, sem orçamento ou sem cronograma no Sienge é digitada (vem o mês anterior).
 *  - Contas a pagar: títulos em aberto no Sienge de distratos (2.00.01), obras (2.02.02) e aquisição de áreas (2.01.01)
 *    nos centros com carteira, estoque ou áreas; nas SPEs com sócios (centros 7xxxx), o caixa da SPE como distribuição a
 *    pagar. Usa o caixa: só fecha com a Disponibilidade fechada.
 *  - Distribuições (só a Moura Leite): pagamentos do mês nos planos 2.07.01, 2.07.02, 2.07.04 e 2.07.05 aos sócios do histórico.
 * Consolidado = Individual × % da Moura Leite de cada empresa (o mesmo da carga).
 * Grava só documentos novos: bp_meses_linhas/<mês>_<linha>_<hora> e o índice orion_config/bp_meses
 * ({ meses: { 'AAAA-MM': { linhas: { <linha>: {id, em, por} }, historico: [...], completo } } }). Reabrir não apaga a foto. */
(function () {
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const rotM = (m) => (m ? MES[Number(m.slice(5, 7)) - 1] + '/' + m.slice(2, 4) : '–');
  const idx = (k) => Number(k.slice(0, 4)) * 12 + Number(k.slice(5, 7)) - 1;
  const deIdx = (i) => Math.floor(i / 12) + '-' + String((i % 12) + 1).padStart(2, '0');
  const fimMes = (m) => { const d = new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0); return m + '-' + String(d.getDate()).padStart(2, '0'); };
  const hojeIso = () => new Date().toISOString().slice(0, 10);
  const prefixo = (cc) => String(cc).slice(0, 3);
  const soma = (a) => a.reduce((s, x) => s + (Number(x) || 0), 0);
  const PLANOS_DIST = ['20701', '20702', '20704', '20705'];
  // tipo da conta a pagar, com os nomes da tela Contas a Pagar do Power BI (dDescricaoContasPagar)
  const TIPO_PAGAR = (id) => (id === '20001' ? 'Distratos' : id.startsWith('20202') ? 'Obras' : id.startsWith('20101') ? 'Aquisição de Áreas' : 'Outros');
  // posições da linha por empreendimento (depois de mes, tipo, empresa, cc)
  const C = { A_Areas: 4, A_Estoque: 5, CVP_A: 6, CVF_A: 7, A_Atraso: 8, P_Areas: 9, P_Estoque: 10, CVP_P: 11, CVF_P: 12, P_Atraso: 13, P_Pagar: 14, Lotes: 15, Tam: 16, M2: 17, TamA: 18, M2A: 19 };
  const N_CC = 20;
  // linhas que fecham separadas: chave, nome, de onde vem, posições no resumo (ativo, parte dos parceiros)
  const LINHAS = [
    { k: 'disp', nome: 'Disponibilidade', fonte: 'Saldo das contas no Sienge no último dia do mês (menos a conta 1-1).', a: 8 },
    { k: 'cart', nome: 'Carteira a performar', fonte: 'Saldo devedor dos contratos no Sienge (valor presente), dividido pelos centros do empreendimento.', a: 6, p: 13, dia: true },
    { k: 'atr', nome: 'Atrasados a receber', fonte: 'Parcelas vencidas dos contratos no Sienge.', a: 7, p: 14, dia: true },
    { k: 'est', nome: 'Estoque', fonte: 'Lotes não vendidos × área × R$/m² médio vendido nos últimos 3 meses.', a: 5, p: 12, dia: true },
    { k: 'areas', nome: 'Áreas para lotear', fonte: 'Valor por empreendimento definido pela diretoria (digitado; vem o mês anterior).', a: 4, p: 11, digita: true },
    { k: 'part', nome: 'Participações', fonte: 'Valor por empresa (digitado; vem o mês anterior).', a: 9, digita: true },
    { k: 'benf', nome: 'Benfeitorias', fonte: 'Valor por empresa (digitado; vem o mês anterior).', a: 10, digita: true },
    { k: 'obras', nome: 'Obras a realizar', fonte: 'Saldo de obra do orçamento no Sienge ainda não pago nem lançado (mesma regra do Acompanhamento de empreendimentos; os títulos em aberto ficam em Contas a pagar). Obra sem orçamento ou cronograma no Sienge é digitada (vem o mês anterior). Calcule depois da Disponibilidade: obra digitada de empresa sem caixa nem carteira sai.', a: 15 },
    { k: 'pagar', nome: 'Contas a pagar', fonte: 'Títulos em aberto de distratos, obras e áreas; caixa das SPEs com sócios. Precisa da Disponibilidade fechada.', a: 16 },
    { k: 'dist', nome: 'Distribuições do mês', fonte: 'Pagamentos do mês aos sócios da Moura Leite.', a: 17 }
  ];
  const LIN = {}; LINHAS.forEach((l) => { LIN[l.k] = l; });

  const Calc = {
    cfg: null, versaoCfg: 0, mesEscolhido: '', aberta: '', lendo: '', passo: '', msg: '',
    previas: {}, // mes -> linha -> foto calculada e ainda não fechada
    fotos: {},   // mes -> linha -> foto fechada (lida do banco)
    cacheCarteira: null,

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

    /** Junta à carga os meses com as 10 linhas fechadas, depois do último mês dela (em ordem: cada mês parte do anterior). */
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
    async carteira(emp) {
      const lst = await this.sienge(`/bulk-data/v1/customer-debt-balance?startDueDate=2000-01-01&endDueDate=2070-12-31&companyId=${encodeURIComponent(emp)}&calculatePresentValue=true`);
      const acc = {};
      lst.forEach((b) => {
        if (b.cancellationDate) return;
        const cc = String((b.costCenter && b.costCenter.id) || '');
        if (!cc || Number(cc) >= 70000) return;
        const a = acc[cc] || (acc[cc] = { vp: 0, vf: 0, atr: 0, emp: String(emp) });
        (b.installments || []).forEach((i) => {
          if (i.status === 'A vencer') { a.vf += Number(i.correctedValue) || 0; a.vp += Number(i.presentValue) || 0; }
          else if (i.status === 'Vencida') a.atr += Number(i.correctedValue) || 0;
        });
      });
      return acc;
    },
    /** Títulos a pagar em aberto (por vencimento, dos 5 anos anteriores até 15 anos à frente). Devolve { cc: R$ } e, à parte,
     *  { cc: { tipo: R$ } } em porCc._tipo (16/12/2026: tipos da tela Contas a Pagar do Power BI). */
    async contasPagar(emp, mes) {
      // faixas: 5 anos para trás (há muitos títulos pagos), os 12 meses seguintes e o resto até 15 anos
      const m0 = idx(mes), faixas = [[m0 - 59, m0 - 48], [m0 - 47, m0 - 36], [m0 - 35, m0 - 24], [m0 - 23, m0 - 18], [m0 - 17, m0 - 12], [m0 - 11, m0 - 6], [m0 - 5, m0], [m0 + 1, m0 + 12], [m0 + 13, m0 + 180]];
      // faixa que estoura o tempo do servidor é dividida ao meio (até 1 mês)
      const faixa = async (i, j) => {
        try {
          const r = await window.siengeFetchWithRetry(`/bulk-data/v1/outcome?startDate=${deIdx(i)}-01&endDate=${fimMes(deIdx(j))}&selectionType=D&correctionIndexerId=0&correctionDate=2019-01-01&companyId=${encodeURIComponent(emp)}&withAuthorizations=false&withBankMovements=false`, 2);
          return (r && r.data) || (Array.isArray(r) ? r : []);
        } catch (e) {
          if (i >= j) throw e;
          const meio = Math.floor((i + j) / 2);
          return (await faixa(i, meio)).concat(await faixa(meio + 1, j));
        }
      };
      const tarefas = faixas.map(([i, j]) => faixa(i, j));
      const porCc = {}, tipo = {};
      (await Promise.all(tarefas)).forEach((lst) => lst.forEach((it) => {
        const bal = Math.max(Number(it.balanceAmount) || 0, Number(it.correctedBalanceAmount) || 0);
        if (!(bal > 0.005)) return;
        (it.paymentsCategories || []).forEach((pc) => {
          const id = String(pc.financialCategoryId || '');
          if (!(id === '20001' || id.startsWith('20202') || id.startsWith('20101'))) return;
          const r = pc.financialCategoryRate != null ? Number(pc.financialCategoryRate) / 100 : 1;
          const cc = String(pc.costCenterId || '');
          porCc[cc] = (porCc[cc] || 0) + bal * r;
          const t = TIPO_PAGAR(id), o = tipo[cc] || (tipo[cc] = {});
          o[t] = (o[t] || 0) + bal * r;
        });
      }));
      Object.defineProperty(porCc, '_tipo', { value: tipo, enumerable: false });
      return porCc;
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
          if (d.slice(0, 7) !== mes) return;
          const v = Number(p.netAmount != null ? p.netAmount : p.grossAmount) || 0;
          if (v) out.push([d, '1', `${pc.financialCategoryId} - ${pc.financialCategoryName}`, credor, String(it.documentNumber || ''), String(it.installmentId || ''), '', v, socios[credor]]);
        });
      });
      return out;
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
      if (!Object.keys(resAnt).length) throw new Error(`Não há ${rotM(ant)} na carga nem nos meses fechados: feche antes as 10 linhas de ${rotM(ant)}.`);
      const perc = {}; D.empresas.forEach((e) => { perc[e[0]] = (Number(e[2]) || 0) / 100; });
      const empDoCc = (cc) => (ccAnt[cc] && ccAnt[cc][2]) || (D.cad[cc] && D.cad[cc][1]) || '';
      return { mes, ant, D, ccAnt, resAnt, empresas: Object.keys(resAnt), perc, empDoCc, obAnt: D.ob.filter((r) => r[0] === ant && r[1] === 0) };
    },
    /** Foto da linha no mês: a prévia (se houver) ou a fechada. */
    fotoDe(mes, k, soFechada) { return (!soFechada && this.previas[mes] && this.previas[mes][k]) || (this.fotos[mes] && this.fotos[mes][k]) || null; },
    aviso(avisos, t) { if (avisos.indexOf(t) < 0) avisos.push(t); },

    /** Carteira e atrasados (uma leitura do Sienge serve às duas linhas; fica em memória no mesmo dia). */
    async divisaoCarteira(x) {
      const chave = x.mes + '|' + hojeIso();
      if (this.cacheCarteira && this.cacheCarteira.chave === chave) return this.cacheCarteira;
      const cart = {}, rep = [], avisos = [];
      for (const e of x.empresas) {
        this.setPasso(`Carteira a receber no Sienge: empresa ${e} (leva alguns minutos)…`);
        try { Object.assign(cart, await this.carteira(e)); }
        catch (err) { this.aviso(avisos, `Empresa ${e}: carteira não lida (${err.message || err}); os centros dela repetem o mês anterior.`); Object.keys(x.ccAnt).filter((cc) => x.ccAnt[cc][2] === e).forEach((cc) => rep.push(cc)); }
      }
      const grupos = {};
      Object.keys(cart).forEach((cc) => { const g = grupos[prefixo(cc)] || (grupos[prefixo(cc)] = { vp: 0, vf: 0, atr: 0, ccs: new Set() }); g.vp += cart[cc].vp; g.vf += cart[cc].vf; g.atr += cart[cc].atr; g.ccs.add(cc); });
      Object.keys(x.ccAnt).forEach((cc) => { if (grupos[prefixo(cc)] && (x.ccAnt[cc][C.CVF_A] || x.ccAnt[cc][C.A_Atraso])) grupos[prefixo(cc)].ccs.add(cc); });
      const porCc = {};
      Object.values(grupos).forEach((g) => {
        const ccs = [...g.ccs], ant = (cc, f) => (x.ccAnt[cc] && x.ccAnt[cc][C[f]]) || 0;
        const baseVf = soma(ccs.map((cc) => ant(cc, 'CVF_A'))), baseAt = soma(ccs.map((cc) => ant(cc, 'A_Atraso')));
        ccs.forEach((cc) => {
          const fv = baseVf > 0 ? ant(cc, 'CVF_A') / baseVf : (cart[cc] && g.vf ? cart[cc].vf / g.vf : 0);
          const fa = baseAt > 0 ? ant(cc, 'A_Atraso') / baseAt : fv;
          const parc = !!(x.ccAnt[cc] && (x.ccAnt[cc][C.CVF_P] || x.ccAnt[cc][C.P_Atraso]));
          porCc[cc] = { emp: x.empDoCc(cc) || (cart[cc] && cart[cc].emp) || '', vp: g.vp * fv, vf: g.vf * fv, atr: g.atr * fa, parc };
        });
      });
      rep.forEach((cc) => { const a = x.ccAnt[cc]; porCc[cc] = { emp: a[2], vp: a[C.CVP_A], vf: a[C.CVF_A], atr: a[C.A_Atraso], parc: !!(a[C.CVF_P] || a[C.P_Atraso]) }; });
      this.cacheCarteira = { chave, porCc, avisos };
      return this.cacheCarteira;
    },

    /* ---------- cálculo de cada linha: devolve { dados, avisos } ---------- */
    async calc_disp(x) {
      const caixa = {}, contas = [], avisos = [];
      this.setPasso('Saldo das contas no Sienge…');
      await Promise.all(x.empresas.map(async (e) => {
        try { const l = await this.saldoCaixa(e, fimMes(x.mes)); caixa[e] = soma(l.map((c) => c.valor)); l.forEach((c) => contas.push([e, c.conta, c.valor])); }
        catch (err) { caixa[e] = x.resAnt[e][8] || 0; this.aviso(avisos, `Empresa ${e}: saldo de caixa não lido (${err.message || err}); repeti o mês anterior.`); }
      }));
      return { dados: { caixa, contas }, avisos };
    },
    async calc_cart(x) {
      const r = await this.divisaoCarteira(x), cc = {};
      Object.entries(r.porCc).forEach(([k, v]) => { if (Math.abs(v.vp) > 0.004 || Math.abs(v.vf) > 0.004) cc[k] = [v.emp, v.vp, v.vf, v.parc ? -v.vp : 0, v.parc ? -v.vf : 0]; });
      return { dados: { cc }, avisos: r.avisos.slice() };
    },
    async calc_atr(x) {
      const r = await this.divisaoCarteira(x), cc = {};
      Object.entries(r.porCc).forEach(([k, v]) => { if (Math.abs(v.atr) > 0.004) cc[k] = [v.emp, v.atr, v.parc ? -v.atr : 0]; });
      return { dados: { cc }, avisos: r.avisos.slice() };
    },
    async calc_est(x) {
      const avisos = [], cc = {};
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
      });
      const ehArea = (k) => !!(x.ccAnt[k] && (x.ccAnt[k][C.A_Areas] || x.ccAnt[k][C.P_Areas]));
      const est = {}, temUnid = new Set(unidades.map((u) => String(u.enterpriseId || '')));
      unidades.forEach((u) => { const s = String(u.commercialStock || '').toUpperCase(); if (s === 'V' || s === 'T') return; const k = String(u.enterpriseId || ''); if (!k || ehArea(k) || Number(k) >= 70000) return; const o = est[k] || (est[k] = [0, 0]); o[0]++; o[1] += Number(u.area) || 0; });
      Object.keys(x.ccAnt).forEach((k) => { if (x.ccAnt[k][C.Lotes] && !est[k] && !ehArea(k) && !temUnid.has(k)) { this.aviso(avisos, `Centro ${k}: tinha ${x.ccAnt[k][C.Lotes]} lotes em ${rotM(x.ant)} e não está no estoque comercial do Integra; repeti o mês anterior.`); est[k] = 'rep'; } });
      Object.entries(est).forEach(([k, o]) => {
        const a = x.ccAnt[k], emp = x.empDoCc(k);
        if (!emp) this.aviso(avisos, `Centro ${k}: sem empresa no cadastro do histórico; ficou fora dos totais.`);
        if (o === 'rep') { cc[k] = [emp, a[C.A_Estoque], a[C.P_Estoque], a[C.Lotes], a[C.Tam], a[C.M2]]; return; }
        const ms = Object.values(m2Mes[k] || {}).filter((y) => y[1] > 0).map((y) => y[0] / y[1]);
        const m2 = ms.length ? soma(ms) / ms.length : (a && a[C.M2]) || 0;
        if (!ms.length && !(a && a[C.M2])) this.aviso(avisos, `Centro ${k}: sem venda nos últimos 3 meses e sem R$/m² anterior; o estoque dele ficou zerado.`);
        const val = o[1] * m2, fp = a && a[C.A_Estoque] ? -(a[C.P_Estoque] || 0) / a[C.A_Estoque] : 0;
        cc[k] = [emp, val, -val * fp, o[0], o[1], m2];
      });
      return { dados: { cc }, avisos };
    },
    async calc_areas(x) {
      const cc = {};
      Object.values(x.ccAnt).forEach((a) => { if (a[C.A_Areas] || a[C.P_Areas]) cc[a[3]] = [a[2], a[C.A_Areas], a[C.P_Areas], a[C.TamA], a[C.M2A]]; });
      return { dados: { cc }, avisos: [] };
    },
    async calc_part(x) { const emp = {}; x.empresas.forEach((e) => { if (x.resAnt[e][9]) emp[e] = x.resAnt[e][9]; }); return { dados: { emp }, avisos: [] }; },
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
    async calc_pagar(x) {
      const disp = this.fotoDe(x.mes, 'disp', x.mes > x.D.ate);
      if (!disp) throw new Error(x.mes > x.D.ate ? 'Feche antes a Disponibilidade: as contas a pagar das SPEs com sócios usam o caixa.' : 'Calcule antes a Disponibilidade: as contas a pagar das SPEs com sócios usam o caixa.');
      const avisos = [], cc = {}, socios = {}, rep = {}, tipo = {};
      const somaTipo = (k, t, v) => { const o = tipo[k] || (tipo[k] = {}); o[t] = (o[t] || 0) + v; };
      // centros com carteira, estoque ou áreas (no mês anterior ou nas linhas já calculadas deste mês)
      const base = new Set(Object.values(x.ccAnt).filter((a) => a[C.CVF_A] || a[C.A_Estoque] || a[C.A_Areas] || a[C.A_Atraso]).map((a) => prefixo(a[3])));
      ['cart', 'est', 'areas'].forEach((k) => { const f = this.fotoDe(x.mes, k); if (f) Object.keys(f.dados.cc || {}).forEach((c) => base.add(prefixo(c))); });
      for (const e of x.empresas) {
        this.setPasso(`Contas a pagar em aberto no Sienge: empresa ${e}…`);
        try {
          const porCc = await this.contasPagar(e, x.mes);
          Object.entries(porCc).forEach(([k, v]) => {
            if (!base.has(prefixo(k)) || Number(k) >= 70000) return;
            const emp = x.empDoCc(k) || e; cc[k] = [emp, ((cc[k] && cc[k][1]) || 0) - v];
            Object.entries((porCc._tipo || {})[k] || {}).forEach(([t, w]) => somaTipo(k, t, -w));
          });
        } catch (err) {
          this.aviso(avisos, `Empresa ${e}: contas a pagar não lidas (${err.message || err}); repeti o mês anterior.`);
          Object.values(x.ccAnt).forEach((a) => {
            if (a[2] !== e || !a[C.P_Pagar]) return;
            cc[a[3]] = [e, a[C.P_Pagar]];
            // o tipo também vem do mês anterior (carga ou fechamento); sem ele, "Sem tipo"
            const ant = (x.D.cp || []).filter((r) => r[0] === x.ant && r[1] === 0 && r[3] === a[3]);
            if (ant.length) ant.forEach((r) => somaTipo(a[3], r[4], r[5])); else somaTipo(a[3], 'Sem tipo', a[C.P_Pagar]);
          });
          rep[e] = x.resAnt[e][16] - soma(Object.values(x.ccAnt).filter((a) => a[2] === e).map((a) => a[C.P_Pagar]));
        }
        // distribuição a pagar aos sócios da SPE (centros 7xxxx no Power BI): o caixa da SPE
        const sociosAnt = soma(Object.values(x.ccAnt).filter((a) => a[2] === e && Number(a[3]) >= 70000).map((a) => a[C.P_Pagar]));
        if (sociosAnt) socios[e] = -Math.max(0, disp.dados.caixa[e] || 0);
      }
      return { dados: { cc, socios, rep, tipo }, avisos };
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
        case 'pagar': return [s(d.cc, 1) + soma(Object.values(d.socios || {})) + soma(Object.values(d.rep || {})), 0];
        case 'dist': return [soma((d.rows || []).map((r) => r[7])), 0];
        default: return [0, 0];
      }
    },
    /** Total da linha no histórico (Individual, valor presente, todas as empresas). */
    totalHist(k, mes) {
      const D = window.OrionBPCarga.dados, L = LIN[k], rs = D.res.filter((r) => r[0] === mes && r[1] === 0 && r[2] === 0);
      if (!rs.length) return null;
      return [soma(rs.map((r) => r[L.a])), L.p ? soma(rs.map((r) => r[L.p])) : 0];
    },

    /** Monta o mês (linhas de resumo, por empreendimento, obras, contas e distribuições) com as 10 fotos. */
    montarMes(mes, f, D) {
      const x = this.ctx(mes, D), d = (k) => (f[k] && f[k].dados) || {};
      const novo = {}, linha = (cc, emp) => novo[cc] || (novo[cc] = [mes, 0, emp || x.empDoCc(cc), cc].concat(new Array(N_CC - 4).fill(0)));
      Object.entries(d('cart').cc || {}).forEach(([k, v]) => { const L = linha(k, v[0]); L[C.CVP_A] = v[1]; L[C.CVF_A] = v[2]; L[C.CVP_P] = v[3]; L[C.CVF_P] = v[4]; });
      Object.entries(d('atr').cc || {}).forEach(([k, v]) => { const L = linha(k, v[0]); L[C.A_Atraso] = v[1]; L[C.P_Atraso] = v[2]; });
      Object.entries(d('est').cc || {}).forEach(([k, v]) => { const L = linha(k, v[0]); L[C.A_Estoque] = v[1]; L[C.P_Estoque] = v[2]; L[C.Lotes] = v[3]; L[C.Tam] = v[4]; L[C.M2] = v[5]; });
      Object.entries(d('areas').cc || {}).forEach(([k, v]) => { const L = linha(k, v[0]); L[C.A_Areas] = v[1]; L[C.P_Areas] = v[2]; L[C.TamA] = v[3] || 0; L[C.M2A] = v[4] || 0; });
      Object.entries(d('pagar').cc || {}).forEach(([k, v]) => { linha(k, v[0])[C.P_Pagar] = v[1]; });
      const ccs = Object.values(novo).filter((L) => L[2] && L.slice(4).some((v) => Math.abs(v) > 0.004));
      const caixa = d('disp').caixa || {}, part = d('part').emp || {}, benf = d('benf').emp || {}, socios = d('pagar').socios || {}, rep = d('pagar').rep || {};
      const ob = (d('obras').ob || []).map((r) => [mes, 0, r[0], r[1], r[2], r[3]]);
      const dist = d('dist').rows || [];
      const empresas = [...new Set(x.empresas.concat(ccs.map((L) => L[2])).concat(Object.keys(caixa)))];
      const sc = (e, fld) => soma(ccs.filter((L) => L[2] === e).map((L) => L[C[fld]]));
      const res = [], cc = [], obF = [], cx = [], cp = [];
      const pe = (e) => (x.perc[e] != null ? x.perc[e] : 1);
      empresas.forEach((e) => {
        const obrasE = soma(ob.filter((r) => r[2] === e).map((r) => r[5])), distE = e === '1' ? soma(dist.map((r) => r[7])) : 0;
        const pagarE = sc(e, 'P_Pagar') + (socios[e] || 0) + (rep[e] || 0);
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
      // contas a pagar por tipo (16/12/2026): fotos antigas, sem o tipo, ficam "Sem tipo"; o caixa das SPEs com sócios é "Repasse",
      // como nos centros 7xxxx do Power BI (aqui por empresa, sem centro)
      const pg = d('pagar'), tp = pg.tipo || null, cpR = (e, c, t, v) => { if (Math.abs(v) < 0.005) return; cp.push([mes, 0, e, c, t, v]); cp.push([mes, 1, e, c, t, v * pe(e)]); };
      Object.entries(pg.cc || {}).forEach(([k, v]) => {
        const e = v[0] || x.empDoCc(k), ts = tp && tp[k];
        if (ts) Object.entries(ts).forEach(([t, w]) => cpR(e, k, t, w)); else cpR(e, k, 'Sem tipo', v[1]);
      });
      Object.entries(socios).forEach(([e, v]) => cpR(e, '', 'Repasse', v));
      Object.entries(rep).forEach(([e, v]) => cpR(e, '', 'Sem tipo', v));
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
        const r = await this['calc_' + k](x);
        (this.previas[mes] || (this.previas[mes] = {}))[k] = { linha: k, mes, dados: r.dados, avisos: r.avisos, em: new Date().toISOString(), por: window.OrionStore.usuario(), posicao: hojeIso() };
      } catch (e) { this.msg = `${LIN[k].nome}: não calculou (${e.message || e}).`; }
      this.lendo = ''; this.passo = ''; this.render();
    },
    /** Valor digitado numa linha da prévia (áreas, participações, benfeitorias e obras sem orçamento no Sienge). */
    editar(k, chave, i, txt) {
      const p = this.previas[this.mesEscolhido] && this.previas[this.mesEscolhido][k]; if (!p) return;
      const v = Number(String(txt).replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.'));
      if (!Number.isFinite(v)) { this.msg = 'Valor inválido: use números, como 1.234.567,89.'; this.render(); return; }
      if (k === 'part' || k === 'benf') p.dados.emp[chave] = v;
      else if (k === 'areas') p.dados.cc[chave][i] = v;
      else if (k === 'obras') p.dados.ob[Number(chave)][3] = v;
      p.editado = true; this.render();
    },
    async fechar(k) {
      const mes = this.mesEscolhido, D = window.OrionBPCarga.dados, p = this.previas[mes] && this.previas[mes][k];
      if (!p || this.lendo) return;
      if (!this.isAdm()) { this.msg = 'Só um administrador fecha o mês.'; this.render(); return; }
      if (mes <= D.ate) { this.msg = `${rotM(mes)} está dentro da carga do Power BI: esse mês serve só para conferir.`; this.render(); return; }
      if (k === 'pagar' && !this.infoMes(mes).linhas.disp) { this.msg = 'Feche antes a Disponibilidade.'; this.render(); return; }
      if (!window.confirm(`Fechar ${LIN[k].nome} de ${rotM(mes)}? A foto fica guardada; reabrir não a apaga.`)) return;
      this.lendo = k; this.render();
      try {
        const B = window.OrionBanco, id = `${mes}_${k}_${Date.now()}`, txt = JSON.stringify(p);
        if (txt.length > 900000) throw new Error('A foto da linha ficou grande demais para um documento.');
        await B.setDoc(B.doc(B.db, 'bp_meses_linhas', id), { mes, linha: k, txt, em: p.em, por: p.por });
        await this.lerCfg();
        const cfg = JSON.parse(JSON.stringify(this.cfg)), info = cfg.meses[mes] || (cfg.meses[mes] = { linhas: {}, historico: [], completo: false });
        info.linhas[k] = { id, em: new Date().toISOString(), por: window.OrionStore.usuario(), posicao: p.posicao };
        info.completo = LINHAS.every((l) => info.linhas[l.k]);
        this.versaoCfg = await window.OrionStore.gravar('bp_meses', cfg, this.versaoCfg);
        this.cfg = cfg;
        (this.fotos[mes] || (this.fotos[mes] = {}))[k] = Object.assign({ id }, p);
        delete this.previas[mes][k];
        if (info.completo) {
          this.juntar(D, this.montarMes(mes, this.fotos[mes], D));
          if (window.OrionBPApp) window.OrionBPApp.aoTrocarCarga();
          this.msg = `${rotM(mes)} completo: as 10 linhas estão fechadas e o mês já aparece em todas as abas.`;
        } else this.msg = `${LIN[k].nome} de ${rotM(mes)} fechada.`;
      } catch (e) { this.msg = 'Não gravou: ' + (e.message || e); }
      this.lendo = ''; this.render();
    },
    async reabrir(k) {
      const mes = this.mesEscolhido, D = window.OrionBPCarga.dados;
      if (!this.isAdm() || this.lendo) return;
      if (!window.confirm(`Reabrir ${LIN[k].nome} de ${rotM(mes)}? A foto atual fica guardada no histórico; o mês sai das abas até a linha ser fechada de novo.`)) return;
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
        this.msg = `${LIN[k].nome} de ${rotM(mes)} reaberta.`;
      } catch (e) { this.msg = 'Não reabriu: ' + (e.message || e); }
      this.lendo = ''; this.render();
    },
    async escolherMes(mes) {
      this.mesEscolhido = mes; this.aberta = ''; this.msg = ''; this.render();
      try { await this.lerCfg(); await this.lerFotos(mes); } catch (e) { this.msg = 'Não li as linhas fechadas: ' + (e.message || e); }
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
      const inp = (chave, i, v) => (editavel ? { inp: [chave, i], v } : { v });
      switch (k) {
        case 'disp': return { cols: ['Empresa', 'Conta', '#Saldo'], rows: (d.contas || []).slice().sort((a, b) => b[2] - a[2]).map((c) => [nomeEmp(c[0]), c[1], { v: c[2] }]) };
        case 'cart': return { cols: ['Empreendimento', 'Empresa', '#Valor presente', '#Valor futuro', '#Parceiros (VP)', '#Parceiros (VF)'], rows: ord(d.cc).map(([c, v]) => [nomeCc(c), nomeEmp(v[0]), { v: v[1] }, { v: v[2] }, { v: v[3] }, { v: v[4] }]) };
        case 'atr': return { cols: ['Empreendimento', 'Empresa', '#Atrasado', '#Parceiros'], rows: ord(d.cc).map(([c, v]) => [nomeCc(c), nomeEmp(v[0]), { v: v[1] }, { v: v[2] }]) };
        case 'est': return { cols: ['Empreendimento', 'Empresa', '#Lotes', '#Área (m²)', '#R$/m²', '#Valor', '#Parceiros'], rows: ord(d.cc).map(([c, v]) => [nomeCc(c), nomeEmp(v[0]), { v: v[3], n: 1 }, { v: v[4], n: 1 }, { v: v[5], n: 1 }, { v: v[1] }, { v: v[2] }]) };
        case 'areas': return { cols: ['Empreendimento', 'Empresa', '#Valor', '#Parceiros'], rows: ord(d.cc).map(([c, v]) => [nomeCc(c), nomeEmp(v[0]), inp(c, 1, v[1]), inp(c, 2, v[2])]) };
        case 'part': case 'benf': return { cols: ['Empresa', '#Valor'], rows: Object.entries(d.emp || {}).map(([e, v]) => [nomeEmp(e), inp(e, 0, v)]) };
        case 'obras': return { cols: ['Obra', 'Empresa', 'Origem', '#Valor a realizar'], rows: (d.ob || []).map((r, i) => [nomeCc(r[1]), nomeEmp(r[0]), r[4], r[4] === 'digitado' ? inp(String(i), 3, r[3]) : { v: r[3] }]) };
        case 'pagar': return { cols: ['Empreendimento', 'Empresa', '#A pagar'], rows: ord(d.cc).map(([c, v]) => [nomeCc(c), nomeEmp(v[0]), { v: v[1] }])
          .concat(Object.entries(d.socios || {}).map(([e, v]) => ['Distribuição a pagar aos sócios (caixa da SPE)', nomeEmp(e), { v }]))
          .concat(Object.entries(d.rep || {}).map(([e, v]) => ['Repetido do mês anterior (Sienge não respondeu)', nomeEmp(e), { v }])) };
        case 'dist': return { cols: ['Data', 'Sócio', 'Plano', '#Valor'], rows: (d.rows || []).map((r) => [r[0].split('-').reverse().join('/'), r[3], r[2], { v: r[7] }]) };
        default: return { cols: [], rows: [] };
      }
    },

    html(esc, fmt) {
      const D = window.OrionBPCarga.dados; if (!D) return '';
      const adm = this.isAdm();
      const meses = [...new Set(D.res.map((r) => r[0]))].sort(), ultimo = meses[meses.length - 1];
      const atual = new Date().toISOString().slice(0, 7);
      const opcoes = []; for (let i = idx(ultimo) + 1; i < idx(atual); i++) opcoes.push(deIdx(i));
      // meses com linhas fechadas mas ainda incompletos também aparecem
      Object.keys((this.cfg && this.cfg.meses) || {}).forEach((m) => { if (m > D.ate && opcoes.indexOf(m) < 0 && !D.fechados?.[m]) opcoes.push(m); });
      opcoes.sort(); opcoes.push(D.ate);
      if (!this.mesEscolhido) { this.mesEscolhido = opcoes[0]; setTimeout(() => this.escolherMes(this.mesEscolhido), 0); }
      const mes = this.mesEscolhido, conferir = mes <= D.ate, info = this.infoMes(mes);
      const nFech = LINHAS.filter((l) => info.linhas[l.k]).length;
      const histMes = conferir ? mes : deIdx(idx(mes) - 1);
      const dia5 = deIdx(idx(mes) + 1) + '-05';
      const fmtN = (v, n) => (v == null || !Number.isFinite(Number(v)) ? '–' : n ? Math.round(v).toLocaleString('pt-BR') : fmt(v));
      const linhasQuadro = LINHAS.map((l) => {
        const fech = info.linhas[l.k], prev = this.previas[mes] && this.previas[mes][l.k], foto = prev || (this.fotos[mes] && this.fotos[mes][l.k]);
        const t = foto ? this.totalLinha(l.k, foto.dados) : null, h = this.totalHist(l.k, histMes);
        const sit = this.lendo === l.k ? '<span class="bp-selo bp-s-lendo">lendo…</span>'
          : prev ? `<span class="bp-selo bp-s-prev">${prev.editado ? 'calculada e editada' : 'calculada'} (prévia)</span>${fech ? ' <small>(fechada antes)</small>' : ''}`
          : fech ? `<span class="bp-selo bp-s-fech">fechada ${new Date(fech.em).toLocaleDateString('pt-BR')}</span> <small title="${esc(fech.por)}">${esc(String(fech.por || '').split('@')[0])}</small>`
          : '<span class="bp-selo bp-s-aberta">aberta</span>';
        const tarde = l.dia && foto && foto.posicao > dia5 && !conferir ? ` <span class="bp-tarde" title="Carteira e estoque saem na posição do dia do cálculo">posição de ${foto.posicao.split('-').reverse().join('/')}</span>` : '';
        const travada = l.k === 'pagar' && !conferir && !info.linhas.disp;
        const bot = adm ? `${!fech || prev ? `<button type="button" class="btn btn-outline bp-mini" ${this.lendo || travada ? 'disabled' : ''} title="${travada ? 'Feche antes a Disponibilidade' : ''}" onclick="event.stopPropagation();OrionBPCalc.calcular('${l.k}')">${prev ? 'Recalcular' : 'Calcular'}</button>` : ''}
            ${prev && !conferir ? `<button type="button" class="btn btn-primary bp-mini" ${this.lendo || travada ? 'disabled' : ''} onclick="event.stopPropagation();OrionBPCalc.fechar('${l.k}')">Fechar</button>` : ''}
            ${fech && !prev ? `<button type="button" class="btn btn-outline bp-mini" ${this.lendo ? 'disabled' : ''} onclick="event.stopPropagation();OrionBPCalc.reabrir('${l.k}')">Reabrir</button>` : ''}` : '';
        return `<tr class="is-clicavel ${this.aberta === l.k ? 'bp-ativa' : ''}" tabindex="0" onclick="OrionBPCalc.abrir('${l.k}')" onkeydown="if(event.key==='Enter')OrionBPCalc.abrir('${l.k}')">
          <td title="${esc(l.fonte)}">${l.nome}</td><td>${sit}${tarde}</td>
          <td class="is-right">${t ? fmt(t[0]) : '–'}</td><td class="is-right">${t && l.p ? fmt(t[1]) : l.p ? '–' : ''}</td>
          <td class="is-right">${h ? fmt(h[0]) : '–'}</td><td class="is-right">${h && l.p ? fmt(h[1]) : ''}</td>
          <td class="bp-acoes">${bot}</td></tr>`;
      }).join('');
      // detalhe da linha aberta
      let det = '';
      if (this.aberta) {
        const l = LIN[this.aberta], prev = this.previas[mes] && this.previas[mes][l.k], foto = prev || (this.fotos[mes] && this.fotos[mes][l.k]);
        if (foto) {
          const T = this.detalhe(l.k, foto.dados, D, !!prev && adm && (l.digita || l.k === 'obras'));
          const cel = (c) => {
            if (c == null || typeof c !== 'object') return `<td title="${esc(c)}">${esc(c)}</td>`;
            if (c.inp) return `<td class="is-right"><input class="bp-inp" value="${(Math.round((c.v || 0) * 100) / 100).toLocaleString('pt-BR')}" onchange="OrionBPCalc.editar('${l.k}','${esc(c.inp[0])}',${c.inp[1]},this.value)"></td>`;
            return `<td class="is-right">${fmtN(c.v, c.n)}</td>`;
          };
          det = `<div class="bp-card"><h4>${l.nome} · ${rotM(mes)} ${prev ? '(prévia)' : '(fechada)'}</h4>
            <p class="bp-fonte">${esc(l.fonte)} ${foto.posicao ? `Lido em ${foto.posicao.split('-').reverse().join('/')}.` : ''}</p>
            ${foto.avisos && foto.avisos.length ? `<ul class="bp-avisos">${foto.avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
            <div class="cc-scroll" style="max-height:460px;"><table class="cc-table bp-tab"><thead><tr>${T.cols.map((c) => (c[0] === '#' ? `<th class="is-right">${c.slice(1)}</th>` : `<th>${c}</th>`)).join('')}</tr></thead>
            <tbody>${T.rows.length ? T.rows.map((r) => `<tr>${r.map(cel).join('')}</tr>`).join('') : `<tr><td colspan="${T.cols.length}" style="text-align:center;padding:30px;white-space:normal;">Nada nesta linha.</td></tr>`}</tbody></table></div></div>`;
        } else det = `<div class="bp-card"><p>${l.nome}: ainda não calculada. ${adm ? 'Clique em Calcular.' : ''}</p></div>`;
      }
      // soma das linhas calculadas ou fechadas (para conferir com o histórico)
      const tot = LINHAS.reduce((o, l) => { const f = this.fotoDe(mes, l.k); if (!f || l.k === 'dist') return o; const t = this.totalLinha(l.k, f.dados); o.n++; o.v += t[0] + t[1]; return o; }, { n: 0, v: 0 });
      const totH = LINHAS.reduce((s, l) => { if (l.k === 'dist') return s; const h = this.totalHist(l.k, histMes); return s + (h ? h[0] + h[1] : 0); }, 0);
      return `<div class="bp-card"><h4>Fechamento do mês pelo Integra · linha por linha</h4>
        <p>Cada linha é calculada e fechada quando a fonte dela estiver pronta. O mês só aparece nas abas quando as 10 linhas estiverem fechadas. Carteira, atrasados e estoque saem na posição do dia do cálculo: calcule logo no início do mês seguinte.</p>
        <div class="bp-barra"><label>Mês <select onchange="OrionBPCalc.escolherMes(this.value)">${opcoes.map((m) => `<option value="${m}" ${m === mes ? 'selected' : ''}>${rotM(m)}${m <= D.ate ? ' (conferir com o Power BI)' : ''}</option>`).join('')}</select></label>
          <span class="bp-fonte">${conferir ? 'Mês da carga do Power BI: dá para calcular e comparar, não para fechar.' : nFech === 10 ? `<b>${rotM(mes)} completo</b>: já aparece em todas as abas.` : `${nFech} de 10 linhas fechadas · faltam ${10 - nFech}.`}</span></div>
        ${this.lendo && this.passo ? `<p class="bp-fonte">${esc(this.passo)}</p>` : ''}
        ${this.msg ? `<p class="bp-msg">${esc(this.msg)}</p>` : ''}
        <div class="cc-scroll"><table class="cc-table bp-tab bp-quadro"><colgroup><col style="width:190px"><col><col style="width:130px"><col style="width:130px"><col style="width:130px"><col style="width:130px"><col style="width:220px"></colgroup>
          <thead><tr><th>Linha</th><th>Situação</th><th class="is-right">Valor</th><th class="is-right">Parceiros</th><th class="is-right">${conferir ? 'Power BI' : rotM(histMes)}</th><th class="is-right">Parceiros</th><th></th></tr></thead>
          <tbody>${linhasQuadro}
          <tr class="bp-total"><td>Saldo (PL) das linhas calculadas</td><td>${tot.n} de 9 linhas do balanço</td><td class="is-right" colspan="2">${tot.n ? fmt(tot.v) : '–'}</td><td class="is-right" colspan="2">${fmt(totH)}</td><td></td></tr></tbody></table></div>
        <p class="bp-nota">Individual, carteira a valor presente, todas as empresas. Clique numa linha para ver o detalhe${adm ? ' e, nas linhas digitadas (áreas, participações, benfeitorias e obras sem orçamento no Sienge), trocar os valores antes de fechar' : ''}.</p>
      </div>${det}`;
    }
  };

  window.OrionBPCalc = Calc;
})();
