/* Órion › Balanço Patrimonial › cálculo do mês pelo Integra (09/12/2026).
 * Monta o balanço de um mês com as fontes do próprio Integra, nas mesmas linhas e regras do Power BI, e grava a foto
 * do mês fechado. Regras (conferidas contra nov/26 do Power BI):
 *  - Disponibilidade: saldo de todas as contas da empresa no Sienge no último dia do mês, menos a conta "1-1".
 *  - Carteira a performar e atrasados: saldo devedor dos contratos no Sienge (valor presente e valor corrigido das parcelas
 *    a vencer; valor corrigido das vencidas), na posição do dia do cálculo. O Sienge põe o contrato num só centro de custo;
 *    o Power BI divide entre os centros do empreendimento (mesmos 3 primeiros dígitos, ex.: 13900 e 13901) pelo rateio da
 *    parceria: a divisão usa a participação de cada centro no mês anterior. Centros 7xxxx ficam fora. Passivo = a carteira
 *    dos centros que são do parceiro (os que tinham passivo no mês anterior).
 *  - Estoque: lotes não vendidos (estoque comercial) × área × R$/m² médio das vendas dos últimos 3 meses que tiveram venda
 *    (valor do contrato ÷ área); sem venda nos 3 meses, o R$/m² do mês anterior. Passivo = a parte do parceiro, na mesma
 *    proporção do mês anterior.
 *  - Obras a realizar: projetado do RAO da Engenharia depois do mês do RAO. Obra sem RAO: repete o mês anterior.
 *  - Contas a pagar: títulos em aberto no Sienge de distratos (2.00.01), obras (2.02.02) e aquisição de áreas (2.01.01)
 *    nos centros com carteira, estoque ou áreas; nas SPEs com sócios (centros 7xxxx), o caixa da SPE como distribuição a pagar.
 *  - Áreas para lotear, participações e benfeitorias: repetem o mês anterior (valores definidos pela diretoria).
 *  - Distribuições (só a Moura Leite): pagamentos do mês nos planos 2.07.01, 2.07.02, 2.07.04 e 2.07.05 aos sócios do histórico.
 * Consolidado = Individual × % da Moura Leite de cada empresa (o mesmo da carga).
 * Grava só documentos novos: bp_meses/<mês>_<hora> e o índice orion_config/bp_meses (mês → foto em uso). */
(function () {
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const rotM = (m) => (m ? MES[Number(m.slice(5, 7)) - 1] + '/' + m.slice(2, 4) : '–');
  const idx = (k) => Number(k.slice(0, 4)) * 12 + Number(k.slice(5, 7)) - 1;
  const deIdx = (i) => Math.floor(i / 12) + '-' + String((i % 12) + 1).padStart(2, '0');
  const fimMes = (m) => { const d = new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0); return m + '-' + String(d.getDate()).padStart(2, '0'); };
  const hojeIso = () => new Date().toISOString().slice(0, 10);
  const prefixo = (cc) => String(cc).slice(0, 3);
  const PLANOS_DIST = ['20701', '20702', '20704', '20705'];
  // posições da linha por empreendimento (depois de mes, tipo, empresa, cc)
  const C = { A_Areas: 4, A_Estoque: 5, CVP_A: 6, CVF_A: 7, A_Atraso: 8, P_Areas: 9, P_Estoque: 10, CVP_P: 11, CVF_P: 12, P_Atraso: 13, P_Pagar: 14, Lotes: 15, Tam: 16, M2: 17, TamA: 18, M2A: 19 };
  const N_CC = 20;

  const Calc = {
    cfg: null, versaoCfg: 0, previa: null, msg: '', ocupado: false, passo: '', mesEscolhido: '',

    isAdm() { return window.OrionBPCarga ? window.OrionBPCarga.isAdm() : false; },

    async lerCfg() {
      const r = await window.OrionStore.ler('bp_meses', { meses: {} });
      this.cfg = r.itens && r.itens.meses ? r.itens : { meses: {} };
      this.versaoCfg = r.versao;
      return this.cfg;
    },

    /** Junta à carga os meses fechados pelo Integra depois do último mês dela. */
    async mesclar(D) {
      if (!D) return D;
      await this.lerCfg();
      const B = window.OrionBanco;
      const meses = Object.keys(this.cfg.meses).filter((m) => m > D.ate).sort();
      for (const m of meses) {
        try {
          const s = await B.getDoc(B.doc(B.db, 'bp_meses', this.cfg.meses[m].id));
          if (!s || !s.exists()) continue;
          this.juntar(D, JSON.parse(s.data().txt));
        } catch (e) { console.warn('[BP] mês fechado não lido', m, e); }
      }
      return D;
    },
    juntar(D, M) {
      ['res', 'cc', 'ob', 'cx'].forEach((k) => { D[k] = D[k].filter((r) => r[0] !== M.mes).concat(M[k] || []); });
      D.dist = D.dist.filter((r) => String(r[0]).slice(0, 7) !== M.mes).concat(M.dist || []);
      if (!D.fechados) D.fechados = {};
      D.fechados[M.mes] = { em: M.em, por: M.por, avisos: M.avisos || [] };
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
    /** Títulos a pagar em aberto (por vencimento, dos 5 anos anteriores até 15 anos à frente). */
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
      const porCc = {};
      (await Promise.all(tarefas)).forEach((lst) => lst.forEach((it) => {
        const bal = Math.max(Number(it.balanceAmount) || 0, Number(it.correctedBalanceAmount) || 0);
        if (!(bal > 0.005)) return;
        (it.paymentsCategories || []).forEach((pc) => {
          const id = String(pc.financialCategoryId || '');
          if (!(id === '20001' || id.startsWith('20202') || id.startsWith('20101'))) return;
          const r = pc.financialCategoryRate != null ? Number(pc.financialCategoryRate) / 100 : 1;
          const cc = String(pc.costCenterId || '');
          porCc[cc] = (porCc[cc] || 0) + bal * r;
        });
      }));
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

    /* ---------- cálculo ---------- */
    async calcular(mes, D) {
      if (!D) throw new Error('Sem a carga do histórico: o cálculo parte do mês anterior.');
      const ant = deIdx(idx(mes) - 1);
      const avisos = [];
      const ccAnt = {}; D.cc.filter((r) => r[0] === ant && r[1] === 0).forEach((r) => { ccAnt[r[3]] = r; });
      const resAnt = {}; D.res.filter((r) => r[0] === ant && r[1] === 0 && r[2] === 0).forEach((r) => { resAnt[r[3]] = r; });
      const resAntC = {}; D.res.filter((r) => r[0] === ant && r[1] === 1 && r[2] === 0).forEach((r) => { resAntC[r[3]] = r; });
      if (!Object.keys(resAnt).length) throw new Error(`Não há ${rotM(ant)} (mês anterior) na carga nem nos meses fechados.`);
      const perc = {}; D.empresas.forEach((e) => { perc[e[0]] = (Number(e[2]) || 0) / 100; });
      const empresas = Object.keys(resAnt);
      const empDoCc = (cc) => (ccAnt[cc] && ccAnt[cc][2]) || (D.cad[cc] && D.cad[cc][1]) || '';
      const novo = {}; // cc -> linha (Individual)
      const linha = (cc, emp) => novo[cc] || (novo[cc] = [mes, 0, emp || empDoCc(cc), cc].concat(new Array(N_CC - 4).fill(0)));
      const passo = (t) => { this.passo = t; if (window.OrionBPApp) window.OrionBPApp.render(); };

      // 1) Disponibilidade
      passo('Saldo das contas no Sienge…');
      const caixa = {}, cx = [];
      await Promise.all(empresas.map(async (e) => {
        try { const l = await this.saldoCaixa(e, fimMes(mes)); caixa[e] = l.reduce((s, x) => s + x.valor, 0); l.forEach((x) => cx.push([mes, 0, e, '', x.conta, '', x.valor])); }
        catch (err) { caixa[e] = resAnt[e][8]; avisos.push(`Empresa ${e}: saldo de caixa não lido (${err.message || err}); repeti o mês anterior.`); }
      }));

      // 2) Carteira e atrasados
      passo('Carteira a receber no Sienge (leva alguns minutos)…');
      const cart = {};
      for (const e of empresas) {
        try { Object.assign(cart, await this.carteira(e)); }
        catch (err) { avisos.push(`Empresa ${e}: carteira não lida (${err.message || err}); os centros dela repetem o mês anterior.`); Object.keys(ccAnt).filter((cc) => ccAnt[cc][2] === e).forEach((cc) => { cart['rep' + cc] = true; }); }
      }
      const grupos = {};
      Object.keys(cart).filter((k) => !k.startsWith('rep')).forEach((cc) => { const g = grupos[prefixo(cc)] || (grupos[prefixo(cc)] = { vp: 0, vf: 0, atr: 0, ccs: new Set() }); g.vp += cart[cc].vp; g.vf += cart[cc].vf; g.atr += cart[cc].atr; g.ccs.add(cc); });
      Object.keys(ccAnt).forEach((cc) => { if (grupos[prefixo(cc)] && (ccAnt[cc][C.CVF_A] || ccAnt[cc][C.A_Atraso])) grupos[prefixo(cc)].ccs.add(cc); });
      Object.entries(grupos).forEach(([p, g]) => {
        const ccs = [...g.ccs];
        const baseVf = ccs.reduce((s, cc) => s + ((ccAnt[cc] && ccAnt[cc][C.CVF_A]) || 0), 0);
        const baseAt = ccs.reduce((s, cc) => s + ((ccAnt[cc] && ccAnt[cc][C.A_Atraso]) || 0), 0);
        ccs.forEach((cc) => {
          const fv = baseVf > 0 ? ((ccAnt[cc] && ccAnt[cc][C.CVF_A]) || 0) / baseVf : (cart[cc] ? (g.vf ? cart[cc].vf / g.vf : 0) : 0);
          const fa = baseAt > 0 ? ((ccAnt[cc] && ccAnt[cc][C.A_Atraso]) || 0) / baseAt : fv;
          const emp = empDoCc(cc) || (cart[cc] && cart[cc].emp) || '';
          const L = linha(cc, emp);
          L[C.CVP_A] = g.vp * fv; L[C.CVF_A] = g.vf * fv; L[C.A_Atraso] = g.atr * fa;
          if (ccAnt[cc] && (ccAnt[cc][C.CVF_P] || ccAnt[cc][C.P_Atraso])) { L[C.CVP_P] = -L[C.CVP_A]; L[C.CVF_P] = -L[C.CVF_A]; L[C.P_Atraso] = -L[C.A_Atraso]; }
        });
      });
      Object.keys(cart).filter((k) => k.startsWith('rep')).forEach((k) => { const cc = k.slice(3), a = ccAnt[cc], L = linha(cc, a[2]); ['CVP_A', 'CVF_A', 'A_Atraso', 'CVP_P', 'CVF_P', 'P_Atraso'].forEach((f) => { L[C[f]] = a[C[f]]; }); });

      // 3) Estoque
      passo('Estoque e preço do m² das vendas…');
      try {
        const unidades = await window.DadosEngenharia.listarUnidadesEstoque();
        const area = {}; unidades.forEach((u) => { area[String(u.id)] = Number(u.area) || 0; });
        const vendas = await this.vendasM2(mes);
        const m2Mes = {}; // cc -> mes -> [valor, área]
        const meses3 = [deIdx(idx(mes) - 2), deIdx(idx(mes) - 1), mes];
        vendas.forEach((c) => {
          const m = String(c.contractDate || '').slice(0, 7); if (meses3.indexOf(m) < 0) return;
          const a = (c.salesContractUnits || []).reduce((s, x) => s + (area[String(x.id)] || 0), 0); if (!a) return;
          const cc = String(c.enterpriseId), o = (m2Mes[cc] || (m2Mes[cc] = {}));
          const x = o[m] || (o[m] = [0, 0]); x[0] += Number(c.value) || 0; x[1] += a;
        });
        const ehArea = (cc) => !!(ccAnt[cc] && (ccAnt[cc][C.A_Areas] || ccAnt[cc][C.P_Areas]));
        const est = {}, temUnid = new Set(unidades.map((u) => String(u.enterpriseId || '')));
        unidades.forEach((u) => { const s = String(u.commercialStock || '').toUpperCase(); if (s === 'V' || s === 'T') return; const cc = String(u.enterpriseId || ''); if (!cc || ehArea(cc) || Number(cc) >= 70000) return; const o = est[cc] || (est[cc] = [0, 0]); o[0]++; o[1] += Number(u.area) || 0; });
        Object.keys(ccAnt).forEach((cc) => { if (ccAnt[cc][C.Lotes] && !est[cc] && !ehArea(cc) && !temUnid.has(cc)) { avisos.push(`Centro ${cc}: tinha ${ccAnt[cc][C.Lotes]} lotes em ${rotM(ant)} e não está no estoque comercial do Integra; repeti o mês anterior.`); est[cc] = 'rep'; } });
        Object.entries(est).forEach(([cc, o]) => {
          const a = ccAnt[cc], L = linha(cc);
          if (o === 'rep') { ['A_Estoque', 'P_Estoque', 'Lotes', 'Tam', 'M2'].forEach((f) => { L[C[f]] = a[C[f]]; }); return; }
          const ms = Object.values(m2Mes[cc] || {}).filter((x) => x[1] > 0).map((x) => x[0] / x[1]);
          let m2 = ms.length ? ms.reduce((s, x) => s + x, 0) / ms.length : (a && a[C.M2]) || 0;
          if (!ms.length && !(a && a[C.M2])) avisos.push(`Centro ${cc}: sem venda nos últimos 3 meses e sem R$/m² anterior; o estoque dele ficou zerado.`);
          L[C.Lotes] = o[0]; L[C.Tam] = o[1]; L[C.M2] = m2; L[C.A_Estoque] = o[1] * m2;
          const fp = a && a[C.A_Estoque] ? -(a[C.P_Estoque] || 0) / a[C.A_Estoque] : 0;
          L[C.P_Estoque] = -L[C.A_Estoque] * fp;
        });
      } catch (err) {
        avisos.push(`Estoque não calculado (${err.message || err}); repeti o mês anterior.`);
        Object.values(ccAnt).forEach((a) => { if (a[C.A_Estoque] || a[C.P_Estoque]) { const L = linha(a[3], a[2]); ['A_Estoque', 'P_Estoque', 'Lotes', 'Tam', 'M2'].forEach((f) => { L[C[f]] = a[C[f]]; }); } });
      }

      // 4) Áreas para lotear: repetem o mês anterior
      Object.values(ccAnt).forEach((a) => { if (a[C.A_Areas] || a[C.P_Areas] || a[C.TamA]) { const L = linha(a[3], a[2]); ['A_Areas', 'P_Areas', 'TamA', 'M2A'].forEach((f) => { L[C[f]] = a[C[f]]; }); } });

      // 5) Contas a pagar
      passo('Contas a pagar em aberto no Sienge…');
      const comBase = new Set(Object.keys(novo).filter((cc) => { const L = novo[cc]; return L[C.CVF_A] || L[C.A_Estoque] || L[C.A_Areas] || L[C.A_Atraso]; }).map(prefixo));
      const pagEmp = {};
      for (const e of empresas) {
        try {
          const porCc = await this.contasPagar(e, mes);
          Object.entries(porCc).forEach(([cc, v]) => { if (!comBase.has(prefixo(cc)) || Number(cc) >= 70000) return; const L = linha(cc, empDoCc(cc) || e); L[C.P_Pagar] -= v; });
        } catch (err) {
          avisos.push(`Empresa ${e}: contas a pagar não lidas (${err.message || err}); repeti o mês anterior.`);
          Object.values(ccAnt).forEach((a) => { if (a[2] === e && a[C.P_Pagar]) linha(a[3], e)[C.P_Pagar] = a[C.P_Pagar]; });
          pagEmp[e] = 'rep';
        }
      }

      // 6) Obras a realizar (RAO)
      passo('Obras a realizar (RAO da Engenharia)…');
      const obAnt = D.ob.filter((r) => r[0] === ant && r[1] === 0);
      const ob = [];
      let raos = [];
      try { const r = await window.sb.from('engenharia_rao').select('obra_cc, obra_nome, ref_mes, dados'); raos = (r && r.data) || []; } catch (e) { avisos.push('RAO não lido; obras repetem o mês anterior.'); }
      const raoObra = {};
      raos.forEach((x) => { if (String(x.ref_mes) > mes) return; const obra = (String(x.obra_nome || '').match(/^(\d{5})/) || [])[1] || String(x.obra_cc); if (!raoObra[obra] || x.ref_mes > raoObra[obra].ref_mes) raoObra[obra] = x; });
      const obras = new Set(obAnt.map((r) => r[3]).concat(Object.keys(raoObra)));
      const ativa = new Set(Object.values(novo).filter((L) => L[C.CVF_A] || L[C.A_Estoque] || L[C.A_Areas]).map((L) => L[2]).concat(empresas.filter((e) => Math.abs(caixa[e] || 0) > 1)));
      obras.forEach((obra) => {
        const a = obAnt.find((r) => r[3] === obra), x = raoObra[obra];
        if (x) {
          const d = x.dados || {}, f = d.financeiro || {}, ms = d.meses || [];
          const v = ms.reduce((s, k, i) => s + (k > x.ref_mes ? Number((f.projetado || [])[i]) || 0 : 0), 0);
          const emp = (a && a[2]) || empDoCc(obra);
          if (v > 0.5 && emp) ob.push([mes, 0, emp, obra, (a && a[4]) || (D.cad[obra] && D.cad[obra][0]) || '', -v]);
        } else if (a && ativa.has(a[2])) { ob.push([mes, 0, a[2], obra, a[4], a[5]]); avisos.push(`Obra ${obra}: sem RAO da Engenharia; repeti o valor de ${rotM(ant)}.`); }
        else if (a) avisos.push(`Obra ${obra}: sem RAO e a empresa ${a[2]} não tem mais carteira, estoque nem caixa; saiu do balanço.`);
      });

      // 7) Distribuições
      passo('Distribuições do mês…');
      const socios = {}; D.dist.forEach((r) => { if (r[3]) socios[String(r[3]).toUpperCase()] = r[8]; });
      let dist = [];
      try { dist = await this.distribuicoes(mes, socios); } catch (e) { avisos.push(`Distribuições não lidas (${e.message || e}).`); }

      // 8) Resumo por empresa
      const ccs = Object.values(novo).filter((L) => L.slice(4).some((v) => Math.abs(v) > 0.004));
      ccs.filter((L) => !L[2]).forEach((L) => avisos.push(`Centro ${L[3]}: sem empresa no cadastro do histórico; ficou fora dos totais.`));
      const res = [], cc = [], obF = [], cxF = [];
      const soma = (e, f) => ccs.filter((L) => L[2] === e).reduce((s, L) => s + (L[C[f]] || 0), 0);
      empresas.forEach((e) => {
        const pa = resAnt[e], somaPagCcAnt = Object.values(ccAnt).filter((a) => a[2] === e).reduce((s, a) => s + (a[C.P_Pagar] || 0), 0);
        // distribuição a pagar aos sócios da SPE (centros 7xxxx no Power BI, ex.: Reserva dos Ramos e Vercellino): o caixa da SPE
        const sociosAnt = Object.values(ccAnt).filter((a) => a[2] === e && Number(a[3]) >= 70000).reduce((s, a) => s + (a[C.P_Pagar] || 0), 0);
        const pagar = soma(e, 'P_Pagar') + (sociosAnt ? -Math.max(0, caixa[e] || 0) : 0) + (pagEmp[e] === 'rep' ? pa[16] - somaPagCcAnt : 0);
        const obrasE = ob.filter((r) => r[2] === e).reduce((s, r) => s + r[5], 0);
        const distE = e === '1' ? dist.reduce((s, r) => s + r[7], 0) : 0;
        [0, 1].forEach((cart) => {
          const base = [soma(e, 'A_Areas'), soma(e, 'A_Estoque'), soma(e, cart ? 'CVF_A' : 'CVP_A'), soma(e, 'A_Atraso'), caixa[e] || 0, pa[9] || 0, pa[10] || 0,
            soma(e, 'P_Areas'), soma(e, 'P_Estoque'), soma(e, cart ? 'CVF_P' : 'CVP_P'), soma(e, 'P_Atraso'), obrasE, pagar, distE, soma(e, 'Lotes')];
          res.push([mes, 0, cart, e].concat(base));
          const p = perc[e] != null ? perc[e] : 1, pc = resAntC[e];
          // participações e benfeitorias consolidadas: as do mês anterior
          res.push([mes, 1, cart, e].concat(base.map((v, i) => (i === 13 || i === 14 ? v : [0, 5, 6, 7].indexOf(i) >= 0 && pc ? pc[4 + i] : v * p))));
        });
      });
      ccs.forEach((L) => { cc.push(L); const p = perc[L[2]] != null ? perc[L[2]] : 1; cc.push(L.map((v, i) => (i === 1 ? 1 : i < 4 || i === C.Lotes || i === C.Tam || i === C.M2 || i === C.TamA || i === C.M2A ? v : v * p))); });
      ob.forEach((r) => { obF.push(r); const p = perc[r[2]] != null ? perc[r[2]] : 1; obF.push([r[0], 1, r[2], r[3], r[4], r[5] * p]); });
      cx.forEach((r) => { cxF.push(r); const p = perc[r[2]] != null ? perc[r[2]] : 1; cxF.push([r[0], 1, r[2], r[3], r[4], r[5], r[6] * p]); });
      this.passo = '';
      const arred = (a) => a.map((r) => r.map((v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v)));
      return { mes, res: arred(res), cc: arred(cc), ob: arred(obF), cx: arred(cxF), dist, avisos, em: new Date().toISOString(), por: window.OrionStore.usuario(), posicao: hojeIso() };
    },

    /** Totais Individual / valor presente por linha, de um conjunto de linhas de resumo. */
    totais(res, mes) {
      const o = new Array(15).fill(0);
      res.filter((r) => r[0] === mes && r[1] === 0 && r[2] === 0).forEach((r) => { for (let i = 0; i < 15; i++) o[i] += r[4 + i] || 0; });
      return o;
    },

    async preparar(mes) {
      if (this.ocupado) return;
      const D = window.OrionBPCarga.dados;
      this.ocupado = true; this.msg = ''; this.previa = null; this.mesEscolhido = mes; this.render();
      try {
        const M = await this.calcular(mes, D);
        const temNaBase = D.res.some((r) => r[0] === mes);
        this.previa = { M, compara: temNaBase ? this.totais(D.res, mes) : null, origem: temNaBase ? (D.fechados && D.fechados[mes] ? 'fechamento anterior' : 'Power BI') : '' };
      } catch (e) { this.msg = 'Não calculou: ' + (e.message || e); }
      this.ocupado = false; this.passo = ''; this.render();
    },

    async fechar() {
      const pv = this.previa; if (!pv || this.ocupado) return;
      if (!this.isAdm()) { this.msg = 'Só um administrador fecha o mês.'; this.render(); return; }
      const D = window.OrionBPCarga.dados;
      if (pv.M.mes <= D.ate) { this.msg = `${rotM(pv.M.mes)} está dentro da carga do Power BI: esse mês serve só para conferir.`; this.render(); return; }
      if (!window.confirm(`Fechar ${rotM(pv.M.mes)} com estes números? A foto fica guardada; fechar de novo cria outra foto e a anterior não é apagada.`)) return;
      this.ocupado = true; this.render();
      try {
        const B = window.OrionBanco, id = pv.M.mes + '_' + Date.now();
        const txt = JSON.stringify(pv.M);
        if (txt.length > 900000) throw new Error('A foto do mês ficou grande demais para um documento.');
        await B.setDoc(B.doc(B.db, 'bp_meses', id), { mes: pv.M.mes, txt, em: pv.M.em, por: pv.M.por });
        await this.lerCfg();
        const cfg = JSON.parse(JSON.stringify(this.cfg));
        cfg.meses[pv.M.mes] = { id, em: pv.M.em, por: pv.M.por, anteriores: (cfg.meses[pv.M.mes] ? [cfg.meses[pv.M.mes].id].concat(cfg.meses[pv.M.mes].anteriores || []) : []) };
        this.versaoCfg = await window.OrionStore.gravar('bp_meses', cfg, this.versaoCfg);
        this.juntar(D, pv.M);
        if (window.OrionBPApp) window.OrionBPApp.aoTrocarCarga();
        this.msg = `${rotM(pv.M.mes)} fechado e guardado.`; this.previa = null;
      } catch (e) { this.msg = 'Não gravou: ' + (e.message || e); }
      this.ocupado = false; this.render();
    },
    cancelar() { this.previa = null; this.msg = ''; this.render(); },
    render() { if (window.OrionBPApp) window.OrionBPApp.render(); },

    /** Bloco "Fechamento do mês pelo Integra" na aba Fechamentos e carga. */
    html(esc, fmt) {
      const D = window.OrionBPCarga.dados; if (!D) return '';
      const adm = this.isAdm();
      const ultimo = [...new Set(D.res.map((r) => r[0]))].sort().pop();
      const atual = new Date().toISOString().slice(0, 7);
      const opcoes = []; for (let i = idx(ultimo) + 1; i < idx(atual); i++) opcoes.push(deIdx(i));
      const confere = [ultimo];
      const sel = this.mesEscolhido || opcoes[0] || ultimo;
      const fech = Object.entries((this.cfg && this.cfg.meses) || {}).sort((a, b) => (a[0] < b[0] ? 1 : -1));
      let previa = '';
      const pv = this.previa;
      if (pv) {
        const N = ['Áreas para lotear', 'Estoque', 'Carteira a performar', 'Atrasados a receber', 'Disponibilidade', 'Participações', 'Benfeitorias', 'Áreas (parceiros)', 'Estoque (parceiros)', 'Carteira (parceiros)', 'Atrasados (parceiros)', 'Obras a realizar', 'Contas a pagar', 'Distribuições do mês', 'Lotes em estoque'];
        const t = this.totais(pv.M.res, pv.M.mes), c = pv.compara;
        const tot = (o, a, b) => o.slice(a, b).reduce((s, x) => s + x, 0);
        const lin = N.map((n, i) => `<tr><td>${n}</td><td class="is-right">${i === 14 ? Math.round(t[i]).toLocaleString('pt-BR') : fmt(t[i])}</td>${c ? `<td class="is-right">${i === 14 ? Math.round(c[i]).toLocaleString('pt-BR') : fmt(c[i])}</td><td class="is-right">${i === 14 ? Math.round(t[i] - c[i]).toLocaleString('pt-BR') : fmt(t[i] - c[i])}</td>` : ''}</tr>`).join('');
        const totL = [['Ativo', 0, 7], ['Passivo', 7, 13]].map(([n, a, b]) => `<tr class="bp-sub"><td>${n}</td><td class="is-right">${fmt(tot(t, a, b))}</td>${c ? `<td class="is-right">${fmt(tot(c, a, b))}</td><td class="is-right">${fmt(tot(t, a, b) - tot(c, a, b))}</td>` : ''}</tr>`).join('')
          + `<tr class="bp-total"><td>Saldo (PL)</td><td class="is-right">${fmt(tot(t, 0, 13))}</td>${c ? `<td class="is-right">${fmt(tot(c, 0, 13))}</td><td class="is-right">${fmt(tot(t, 0, 13) - tot(c, 0, 13))}</td>` : ''}</tr>`;
        previa = `<div class="bp-card bp-previa"><h4>${rotM(pv.M.mes)} calculado pelo Integra · Individual, valor presente, todas as empresas</h4>
          <p>Carteira e estoque na posição de ${pv.M.posicao.split('-').reverse().join('/')} (o Sienge só dá a posição do dia). ${c ? `Comparação com o ${esc(pv.origem)} de ${rotM(pv.M.mes)}.` : ''}</p>
          <div class="cc-scroll" style="max-height:520px;"><table class="cc-table bp-tab"><colgroup><col></colgroup>
          <thead><tr><th>Linha</th><th class="is-right">Integra</th>${c ? `<th class="is-right">${esc(pv.origem)}</th><th class="is-right">Diferença</th>` : ''}</tr></thead>
          <tbody>${lin}${totL}</tbody></table></div>
          ${pv.M.avisos.length ? `<p class="bp-msg"><b>Avisos:</b></p><ul class="bp-avisos">${pv.M.avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
          <div class="bp-barra">${adm && pv.M.mes > D.ate ? `<button type="button" class="btn btn-primary" ${this.ocupado ? 'disabled' : ''} onclick="OrionBPCalc.fechar()"><i data-lucide="lock"></i> Fechar ${rotM(pv.M.mes)}</button>` : ''}
          <button type="button" class="btn btn-outline" onclick="OrionBPCalc.cancelar()">Fechar a prévia</button></div></div>`;
      }
      return `<div class="bp-card"><h4>Fechamento do mês pelo Integra</h4>
        <p>A partir de ${rotM(deIdx(idx(D.ate) + 1))}, o balanço é calculado pelo Integra com o Sienge, o estoque comercial e o RAO da Engenharia, com as regras do Power BI (aba Racional). Calcule para ver os números; um administrador fecha o mês e a foto fica guardada.</p>
        <div class="bp-barra"><label>Mês <select onchange="OrionBPCalc.mesEscolhido=this.value">${opcoes.concat(confere).map((m) => `<option value="${m}" ${m === sel ? 'selected' : ''}>${rotM(m)}${m <= D.ate ? ' (conferir com o Power BI)' : ''}</option>`).join('')}</select></label>
          <button type="button" class="btn btn-primary" ${this.ocupado ? 'disabled' : ''} onclick="OrionBPCalc.preparar(OrionBPCalc.mesEscolhido||'${sel}')"><i data-lucide="calculator"></i> Calcular</button></div>
        ${this.ocupado && this.passo ? `<p class="bp-fonte">${esc(this.passo)}</p>` : ''}
        ${this.msg ? `<p class="bp-msg">${esc(this.msg)}</p>` : ''}
        ${fech.length ? `<p class="bp-fonte">Meses fechados: ${fech.map(([m, v]) => `${rotM(m)} (${new Date(v.em).toLocaleDateString('pt-BR')})`).join(' · ')}</p>` : ''}
      </div>${previa}`;
    }
  };

  window.OrionBPCalc = Calc;
})();
