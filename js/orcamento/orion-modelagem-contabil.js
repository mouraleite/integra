/* Órion › Modelagem Financeira › DRE e Balanço pelo Integra (22/12/2026, decisões do Marcelo: receita pela obra executada,
 * custo do lote como na planilha M_, ponto de partida no balancete contábil e POC = pago de obra ÷ orçamento da obra no Sienge).
 * Fontes: balancete do Sienge (aba Realizado), simulação do Caixa projetado, valor presente das parcelas (saldo devedor do
 * Sienge, separa principal e juros), Acompanhamento de empreendimentos (orçamento e pago da obra), foto do estoque do
 * Dashboard Comercial (lotes) e viabilidades. A conta fica em orion-modelagem-contabil-calc.js. O que veio da planilha M_
 * continua no botão "Ver a foto 0+12". Não grava nada. */
(function () {
  const A = window.OrionModelagemApp, K = window.OrionModelagemContabilCalc;
  if (!A || !K) return;
  const pad = (n) => String(n).padStart(2, '0');
  const prox = (k) => { const a = Number(k.slice(0, 4)), m = Number(k.slice(5, 7)); return m === 12 ? (a + 1) + '-01' : a + '-' + pad(m + 1); };
  const MESN = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const mesBr = (k) => MESN[Number(k.slice(5, 7)) - 1] + '/' + k.slice(0, 4);
  const stemDe = (e) => String(e.arquivo || '').replace(/^M_|\.xlsx$/gi, '').toUpperCase();
  const CACHE = 'mf_vp_v2_';

  // o resumo do balancete passa a guardar também o saldo de cada conta (só na memória da tela)
  const oLer = A.lerBalancete;
  A.lerBalancete = function (L) {
    const r = oLer.call(this, L), cur = {}, nomes = {};
    (L || []).forEach((x) => { const c = String(x.account || ''), b = x.balances && x.balances.current; if (!c || !b || !Number.isFinite(Number(b.value))) return; cur[c] = (String(b.type || '').toUpperCase().indexOf('C') === 0 ? -1 : 1) * Number(b.value); nomes[c] = x.accountName || ''; });
    r.cur = cur; r.nomes = nomes;
    return r;
  };

  Object.assign(A, {
    ctb: null, ctbFoto: false, ctbAno: '',
    setCtbFoto(x) { this.ctbFoto = !!x; this.render(); },
    setCtbAno(a) { this.ctbAno = this.ctbAno === a ? '' : a; this.render(); },
    relerCtb() { this.ctb = null; Object.keys(this.real || {}).forEach((k) => { if (this.real[k] && this.real[k].erro) delete this.real[k]; }); this.render(); },
    /** Valor cheio e amortização das parcelas a vencer (saldo devedor do Sienge), por mês e centro. Juros do mês = saldo do contrato ×
     *  taxa do contrato (a taxa sai do valor presente do Sienge); amortização = parcela − juros, como no T_Carteira. 24 h no navegador. */
    async lerVp(emp) {
      try { const c = JSON.parse(localStorage.getItem(CACHE + emp) || 'null'); if (c && Date.now() - c.em < 864e5) return c; } catch (e) { /* lê de novo */ }
      const r = await window.siengeFetchWithRetry(`/bulk-data/v1/customer-debt-balance?startDueDate=2000-01-01&endDueDate=2070-12-31&companyId=${encodeURIComponent(emp)}&calculatePresentValue=true`);
      const L = (r && r.data) || (Array.isArray(r) ? r : []), o = { em: Date.now(), m: {}, cc: {} };
      L.forEach((b) => {
        if (b.cancellationDate) return;
        const cc = String((b.costCenter && b.costCenter.id) || ''), p = window.OrionCarteiraProj.percCc(cc).p;
        const pg = {}; let saldo = 0, ult = 0, taxa = 0;
        (b.installments || []).forEach((i) => {
          if (i.status !== 'A vencer') return;
          const k = String(i.dueDate || '').slice(0, 7), vf = (Number(i.correctedValue) || 0) * p, vp = (Number(i.presentValue) || 0) * p;
          if (!/^\d{4}-\d{2}$/.test(k) || !(vf > 0)) return;
          const v = Math.min(vf, vp), t = (new Date(String(i.dueDate).slice(0, 10) + 'T12:00:00') - Date.now()) / 2629800000;
          pg[k] = (pg[k] || 0) + vf; saldo += v; o.cc[cc] = (o.cc[cc] || 0) + v;
          if (t > ult && t >= 1 && v > 0) { ult = t; taxa = Math.pow(vf / v, 1 / t) - 1; }
        });
        const ks = Object.keys(pg).sort(), fim = ks[ks.length - 1];
        for (let k = ks.length ? new Date().toISOString().slice(0, 7) : null; k && k <= fim; k = prox(k)) { const vf = pg[k] || 0, a = k === fim ? saldo : vf - saldo * taxa, m = o.m[k] || (o.m[k] = [0, 0]); saldo -= a; m[0] += vf; m[1] += a; }
      });
      try { localStorage.setItem(CACHE + emp, JSON.stringify(o)); } catch (e) { /* sem espaço */ }
      return o;
    },
    empsCtb(v) { return [...new Set((v.entidades || []).map((e) => this.dados[e.chave] && this.empresaSienge(v, this.dados[e.chave])).filter(Boolean).map(String))]; },
    async carregarCtb(v) {
      if (this.ctb) return;
      const st = this.ctb = { lendo: true, passo: 'orçamento e pago das obras', vp: {}, kb: this.mesSugerido() };
      this.render();
      try {
        const O = window.OrionObrasApp;
        if (!O) throw new Error('o Acompanhamento de empreendimentos não carregou');
        if (!O.grupos) await O.carregarBase();
        if (!O.grupos) throw new Error('não foi possível ler as obras do Acompanhamento de empreendimentos');
        const fila = this.empsCtb(v), tot = fila.length; let ok = 0;
        const um = async () => { while (fila.length) { const e = fila.shift(); try { st.vp[e] = await this.lerVp(e); } catch (x) { st.vp[e] = { erro: x.message || String(x) }; } ok += 1; st.passo = `principal e juros da carteira no Sienge (${ok} de ${tot})`; this.render(); } };
        await Promise.all([um(), um(), um()]);
        st.lendo = false; st.pronto = true;
      } catch (e) { st.lendo = false; st.erro = e.message || String(e); }
      this.render();
    },
    /** O que falta ler para a DRE e o Balanço. */
    faltaCtb(v) {
      const f = this.faltaCaixa(v);
      if (f.erro) return f;
      if (f.length) return f;
      if (!this.ctb) { setTimeout(() => this.carregarCtb(v), 0); return ['obras e balancete']; }
      if (this.ctb.erro) return { erro: this.ctb.erro };
      if (this.ctb.lendo) return [this.ctb.passo];
      const kb = this.ctb.kb, R = this.real || {}, faltam = this.empsCtb(v).filter((e) => !R[e + '|' + kb]);
      if (faltam.length) { if (!R._lendo) setTimeout(() => this.carregarReal(v, kb), 0); return [`balancete contábil de ${mesBr(kb)} no Sienge (faltam ${faltam.length} empresas)`]; }
      return [];
    },
    /** Obras em andamento de uma empresa: orçamento e pago (Sienge), lotes vendidos (foto do estoque) e a curva do que falta. */
    obrasCtb(emp, kb, avisos, vp) {
      const O = window.OrionObrasApp, C = O.C(), P = this.ponte, est = (this.viab.estoque && this.viab.estoque.obras) || {};
      const out = [];
      (O.grupos || []).forEach((g) => {
        if (g.categoria !== 'Em Andamento') return;
        const ccs = g.membros.map((x) => String(x.cc));
        if (!ccs.some((c) => String(O.empresaDoCc(c) || '') === emp)) return;
        const cache = O.cache[g.chave], cr = cache && cache.cronograma;
        const obra = (cats) => Object.entries(cats || {}).reduce((s, [c, x]) => s + (C.NATUREZA_CRON[c] === 'obra' ? Number(x) || 0 : 0), 0);
        const orc = cr && cr.meses ? Object.values(cr.meses).reduce((s, m) => s + obra(m), 0) : 0;
        if (!(orc > 0)) { avisos.push(`${g.nome}: sem orçamento de obra lido no Sienge; a receita a apropriar desta obra não anda (atualize a obra no Acompanhamento de empreendimentos).`); return; }
        let inc = 0;
        cache.centros.forEach((c) => { const ent = O.entradaDe(g, c); ((ent && ent.real) || []).forEach((r) => { if (r.tipo !== 'OUTCOME' || C.foraDoFluxo(r) || String(r.mes || '') > kb) return; const x = C.lerLinha(r, {}); if (x && x.tipo === 'SAIDA' && C.naturezaDoCampo(x.campo) === 'obra') inc += x.val; }); });
        const custo = {};
        P.anos.forEach((a) => { const pc = this.integra[a] && this.integra[a].porCc; if (!pc) return; ccs.forEach((c) => ['04.03', '05.11'].forEach((cod) => { const m = pc[c] && pc[c][cod]; if (m) m.forEach((y, i) => { const k = a + '-' + pad(i + 1); if (k > kb && k < P.kProj) custo[k] = (custo[k] || 0) - y / 100; }); })); });
        const e = [cr.building].concat(ccs).map((c) => est[String(c)]).find((x) => x && x.total > 0), cont = (e && e.cont) || {};
        const total = e ? e.total : 0, vend = e ? total - (cont.D || 0) - (cont.C || 0) - (cont.P || 0) : 0;
        if (!total) avisos.push(`${g.nome}: sem a foto do estoque; o custo dos lotes desta obra não foi calculado.`);
        // curva do que falta depois do DFC: a da viabilidade ligada à obra (é a que está no caixa)
        const l = (this.viab.linhas || []).find((x) => x.ativo && (ccs.indexOf(String(x.cc)) >= 0 || String(x.cc) === String(cr.building)));
        const q = l ? this.viabContab(l) : null, resto = q ? {} : null;
        if (q) Object.keys(q.m).forEach((k) => { if (q.m[k].obra > 0) resto[k] = q.m[k].obra; });
        out.push({ nome: g.nome, orc, inc, custo, resto, vend, total, ccs, peso: ccs.reduce((s, c) => s + ((vp.cc && vp.cc[c]) || 0), 0) });
      });
      // obra que tem centro nesta empresa mas nenhuma carteira nela (é da SPE): fica só na SPE
      const L = out.filter((o) => o.peso > 0);
      // saldo a apropriar: empresa de uma obra só usa o total dela; com várias, o de cada obra pelas contas com o código ou o nome dela
      const B = (this.real || {})[emp + '|' + kb], ccsCart = Object.keys(vp.cc || {});
      if (L.length && !(L.length === 1 && ccsCart.every((c) => L[0].ccs.indexOf(c) >= 0)) && B && B.cur) {
        const todas = Object.keys(B.cur), folhas = todas.filter((c) => /^(1\.1\.03|1\.2\.01|2\.[12]\.)/.test(c) && !todas.some((x) => x !== c && x.indexOf(c + '.') === 0));
        L.forEach((o) => {
          const cods = [...new Set(o.ccs.map((c) => String(c).slice(0, 3)))], pal = String(o.nome).trim().split(/[\s-]+/).pop().toUpperCase();
          const liq = folhas.reduce((s, c) => { const n = String(B.nomes[c] || '').toUpperCase(), ad = /^2/.test(c); if (ad && !/(ADIANT|ADTO).*CLIENTE/.test(n)) return s; return cods.some((x) => new RegExp('(^|\\D)' + x + '\\d\\d(\\D|$)').test(n)) || (ad && pal.length >= 3 && !/^[IVX]+$/.test(pal) && n.indexOf(pal) >= 0) ? s + B.cur[c] : s; }, 0);
          o.aprop = o.peso - liq;
        });
      }
      return L;
    },
    /** Viabilidade no calendário, separada por natureza (mesmas contas e mesmo % de viabMeses). */
    viabContab(l) {
      const r = l.viabId ? this.viabRes(l.viabId) : null;
      if (!r || r.erro || !/^\d{4}-\d{2}$/.test(l.lanc || '')) return null;
      const base = Number(l.lanc.slice(0, 4)) * 12 + Number(l.lanc.slice(5, 7)) - 1 - r.i0, p = this.pctDe(l).p, and = this.emAndamento(l, r, base);
      const S = (c) => r.df.reduce((s, x) => s + (x[c] || 0), 0), vTot = S('VGV_Vendido'), oTot = S('Obras'), liq = vTot > 0 ? S('Receitas_Vendas') / vTot : 1;
      const m = {}; let vac = 0, oac = 0, iac = 0;
      r.df.forEach((x, i) => {
        const vgv = and ? and.vN[i] : x.VGV_Vendido || 0; vac += vgv; oac += x.Obras || 0; iac += (x.Obras || 0) + (x.Terreno || 0);
        if (and && i < and.iHoje) return;
        const t = base + i, k = Math.floor(t / 12) + '-' + pad((t % 12) + 1), rec0 = x.Receitas || 0, rec = and ? and.rec[i] : rec0;
        const c100 = and ? '_100' : '', b0 = and ? x.Receitas_100 || 0 : rec0, pj = b0 ? (x['Receitas_Juros' + c100] || 0) / b0 : 0, f = and ? (b0 > 0 ? rec / b0 : 0) : 1, ir = x['Impostos_IRPJ_CSLL' + c100] || 0;
        m[k] = { vgv: vgv * p, vnd: vac * liq * p, poc: oTot > 0 ? Math.min(1, oac / oTot) : 1, inc: iac * p, fr: vTot > 0 ? vac / vTot : 0, recV: rec * (1 - pj) * p, recJ: rec * pj * p,
          obra: (x.Obras || 0) * p, est: ((x.Obras || 0) + (x.Terreno || 0)) * p, desp: (x.Despesas || 0) * p, piscof: ((x['Impostos' + c100] || 0) - ir) * f * p, ircs: ir * f * p,
          funE: (x.Funding_Entrada || 0) * p, funD: (x.Funding_Despesas || 0) * p, funA: (x.Funding_Amortizacao || 0) * p };
      });
      return { nome: l.emp, m };
    },
    /** DRE e Balanço de todas as empresas, na ordem do caixa (Vercellino, Ellenco/SPEs, Moura Leite) para a equivalência. */
    simularContabil(v) {
      const R = this.simularCaixa(v), P = this.ponte, kb = this.ctb.kb, ks = [], out = {}, mep = {};
      for (let k = prox(kb); k <= '2055-12'; k = prox(k)) ks.push(k);
      const ord = (e) => ({ VERCELLINO: 0, ELLENCO: 1, MOURA_LEITE: 3 }[stemDe(e)] != null ? { VERCELLINO: 0, ELLENCO: 1, MOURA_LEITE: 3 }[stemDe(e)] : 2);
      (v.entidades || []).filter((e) => R[e.chave]).sort((a, b) => ord(a) - ord(b)).forEach((e) => {
        const X = R[e.chave], emp = String(X.emp || ''), B = emp ? (this.real || {})[emp + '|' + kb] : null, avisos = [], stem = stemDe(e);
        if (!B || B.erro || !B.n || !B.cur || B.cur['1'] == null) { out[e.chave] = { erro: !emp ? 'sem empresa do Sienge' : B && B.erro ? 'balancete: ' + B.erro : `o balancete de ${mesBr(kb)} veio sem saldos` }; return; }
        const E = this.cart.emp[emp], vp = Object.assign({}, this.ctb.vp[emp] || {});
        // só os centros da carteira do Caixa projetado (o Sienge traz também recebíveis entre empresas, ex.: dividendos)
        // comparados pela obra (3 primeiros dígitos): uma leitura traz o centro principal e a outra o da parceria
        const cartOb = new Set(Object.keys((E && E.p && E.p.porCc) || {}).map((c) => c.slice(0, 3))); vp.cc = Object.fromEntries(Object.entries(vp.cc || {}).filter(([c]) => cartOb.has(c.slice(0, 3))));
        if (vp.erro) avisos.push('Não foi possível separar principal e juros da carteira (' + vp.erro + '); a DRE sai sem os juros da carteira.');
        const dfc = {};
        P.anos.forEach((a) => { const o = this.integra[a].porEmp ? this.integra[a].porEmp[emp] : null; if (!o) return; Object.keys(o).forEach((c) => o[c].m.forEach((y, i) => { const k = a + '-' + pad(i + 1); if (y && k > kb && k < P.kProj) (dfc[k] || (dfc[k] = {}))[c] = y / 100; })); });
        const juros = {}; let face = 0, spe = 0;
        if (E && E.p) Object.entries(E.p.mensal).forEach(([k, x]) => { const c = x.face + x.cor, q = vp.m && vp.m[k]; face += c; spe += x.spe; if (q && q[0] > 0 && c > 0) juros[k] = Math.max(0, x.spe - x.spe * (x.face / c) * (q[1] / q[0])); });
        const viabs = (this.viab.linhas || []).filter((l) => l.ativo && String(l.modelo).toUpperCase() === stem).map((l) => this.viabContab(l)).filter(Boolean);
        const r = K.calcular({ ks, k0: P.k0, kProj: P.kProj, cur: B.cur, nomes: B.nomes, X, ehML: stem === 'MOURA_LEITE', dfc, juros, principal: Object.values(vp.cc || {}).reduce((a, b) => a + b, 0), pctParceiro: face > 0 ? 1 - spe / face : 0,
          obras: this.obrasCtb(emp, kb, avisos, vp), viabs, impMes: (b) => this.impostosCarteiraMes(b), mep: mep[stem] || {} });
        Object.entries(X.dest || {}).forEach(([d, p]) => { if (!p) return; const o = mep[d] || (mep[d] = {}); ks.forEach((k) => { o[k] = (o[k] || 0) + r.dre[k].lucro * p; }); });
        out[e.chave] = Object.assign(r, { X, emp, real: B, avisos, kb });
      });
      return out;
    },
    /* ---------- telas ---------- */
    LIN_DRE: [['Receita de vendas (obra executada)', (d) => d.receita], ['Juros e correção da carteira', (d) => d.juros], ['Receita de serviços', (d) => d.servicos], ['Receita bruta', (d) => d.receita + d.juros + d.servicos, 'bruta', 1], ['(−) Impostos sobre a receita (PIS e COFINS) e deduções', (d) => d.deducoes, 'deducao'],
      ['Receita líquida', (d) => d.receita + d.juros + d.servicos + d.deducoes, 'liquida', 1], ['(−) Custo dos lotes vendidos', (d) => d.custo, 'custo'], ['Lucro bruto', (d) => d.receita + d.juros + d.servicos + d.deducoes + d.custo, 'bruto', 1], ['(−) Despesas operacionais', (d) => d.despesas, 'despesas'],
      ['Resultado financeiro', (d) => d.financeiro, 'financeiro'], ['Equivalência patrimonial e participações', (d) => d.equiv, 'equiv'], ['Outras receitas', (d) => d.outras, 'demais'], ['(−) IRPJ e CSLL (corrente e diferido)', (d) => d.ircs, 'imposto'], ['Lucro líquido', (d) => d.lucro, 'liquido', 1]],
    LIN_BP: [['ATIVO', (s) => A.ativoDe(s), 1], ['Caixa e equivalentes de caixa', (s) => s.caixa], ['Clientes (curto e longo prazo, com o ajuste a valor presente)', (s) => s.clientes], ['Estoque de imóveis', (s) => s.estoque], ['Adiantamentos e outros ativos', (s) => s.outrosAtivos], ['Dividendos a receber', (s) => s.divrec], ['Investimentos', (s) => s.invest], ['Imobilizado e outros', (s) => s.imob], ['Conciliação do caixa no ponto de partida', (s) => s.concil],
      ['PASSIVO', (s) => A.passivoDe(s), 1], ['Fornecedores', (s) => -s.forn], ['Obrigações trabalhistas', (s) => -s.trab], ['Tributos a recolher', (s) => -s.trib], ['Tributos diferidos', (s) => -s.dif], ['Partes relacionadas (sócios e repasses de parceria)', (s) => -s.partes], ['Dividendos a pagar (curto e longo prazo)', (s) => -s.divp], ['Adiantamento de clientes', (s) => -s.adiant], ['Empréstimos e financiamentos', (s) => -s.emprest], ['Outros passivos', (s) => -s.outrosPass],
      ['PATRIMÔNIO LÍQUIDO', (s) => -s.pl - s.res, 1], ['Capital, reservas e lucros acumulados', (s) => -s.pl], ['Resultado do ano', (s) => -s.res]],
    ativoDe(s) { return s.caixa + s.clientes + s.estoque + s.outrosAtivos + s.divrec + s.invest + s.imob + s.concil; },
    passivoDe(s) { return -(s.forn + s.trab + s.trib + s.dif + s.partes + s.divp + s.adiant + s.emprest + s.outrosPass); },
    htmlCtb(v, d, k) {
      const nomeQ = k === 'dre' ? 'DRE' : 'Balanço', falta = this.faltaCtb(v);
      const foto = `<button type="button" class="btn btn-outline mf-btn" onclick="OrionModelagemApp.setCtbFoto(true)">Ver a foto 0+12 da planilha (${this.esc(v.nome || '')})</button>`;
      if (falta.erro) return `<div class="mf-card mf-erro"><b>Não foi possível montar a DRE e o Balanço:</b> ${this.esc(falta.erro)} <button type="button" class="btn btn-outline mf-btn" onclick="OrionModelagemApp.relerPonte();OrionModelagemApp.relerCtb()">Tentar de novo</button> ${foto}</div>`;
      if (falta.length) return `<div class="mf-card"><p><b>Montando a DRE e o Balanço pelo Integra: ${this.esc(falta.join(' · '))}…</b> Leva alguns minutos na primeira vez. ${foto}</p></div>`;
      let R; try { R = this.simularContabil(v); } catch (e) { return `<div class="mf-card mf-erro"><b>Não foi possível montar a DRE e o Balanço:</b> ${this.esc(e.message || String(e))} ${foto}</div>`; }
      const kb = this.ctb.kb, P = this.ponte, a0 = Number(kb.slice(0, 4));
      const anos = []; for (let a = a0; a <= 2055; a++) anos.push(String(a));
      const td = (x) => `<td class="${x < 0 ? 'mf-neg' : ''}">${x == null ? '—' : Math.abs(x) < 0.5 ? '–' : this.fv(x)}</td>`;
      const un = this.unid === 'mi' ? 'R$ milhões' : 'R$ mil';
      const intro = `<p>Ponto de partida: balancete contábil do Sienge de ${mesBr(kb)}. Depois, os mesmos recebimentos e pagamentos do Caixa projetado, com a receita pela obra executada (pago de obra ÷ orçamento da obra no Sienge) e o custo do lote como na planilha M_. 100% da empresa, em ${un}. Clique num ano para ver os meses. ${foto}</p>`;
      const somaDre = (r, f, chave, a) => { let t = 0; Object.keys(r.dre).forEach((m) => { if (m.slice(0, 4) === a) t += f(r.dre[m]); }); if (a === kb.slice(0, 4) && chave) t += (r.real.dre && Number(r.real.dre[chave])) || 0; return t; };
      const err = (r) => r.erros.length || Math.abs(r.notas.iniDif) > 1;
      if (!d) {
        const ents = (v.entidades || []).filter((e) => R[e.chave]);
        const LG = k === 'dre' ? this.LIN_DRE.filter((l) => /^(Receita líquida|Lucro bruto|Lucro líquido)/.test(l[0])).map((l) => [l[0], (r, a) => somaDre(r, l[1], l[2], a)])
          : [['Ativo', (s) => this.ativoDe(s)], ['Caixa', (s) => s.caixa], ['Clientes', (s) => s.clientes], ['Estoque de imóveis', (s) => s.estoque], ['Passivo', (s) => this.passivoDe(s)], ['Patrimônio líquido', (s) => -s.pl - s.res]].map(([t, f]) => [t, (r, a) => f(r.bp[a + '-12'])]);
        const ruins = ents.filter((e) => R[e.chave].erro || err(R[e.chave]));
        const linhas = LG.map(([t, f]) => `<tr class="mf-forte"><td class="l" colspan="${anos.length + 1}">${t}</td></tr>` + ents.map((e) => { const r = R[e.chave]; return `<tr onclick="OrionModelagemApp.setEnt('${this.esc(e.chave)}')" style="cursor:pointer"><td class="l">${this.esc(e.nome)}</td>${r.erro ? `<td class="l" colspan="${anos.length}">${this.esc(r.erro)}</td>` : anos.map((a) => td(f(r, a))).join('')}</tr>`; }).join('')).join('');
        return `<div class="mf-card"><h3>${nomeQ} por empresa (Integra)</h3>${intro}<p>Linhas principais de cada empresa, sem somar empresas. Clique numa empresa para abrir o quadro completo.</p>
          <p class="${ruins.length ? 'mf-neg' : ''}">${ruins.length ? 'Conferência com diferença em: ' + ruins.map((e) => this.esc(e.nome)).join(', ') : 'Conferência: ativo = passivo + patrimônio líquido e caixa = DFC, em todas as empresas e meses.'}</p>
          <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Empresa</th>${anos.map((a) => `<th>${a}</th>`).join('')}</tr></thead><tbody>${linhas}</tbody></table></div></div>`;
      }
      const r = R[d.chave];
      if (!r || r.erro) return `<div class="mf-card"><p>Não há ${nomeQ} do Integra para esta empresa${r ? ': ' + this.esc(r.erro) : ''}. ${foto}</p></div>`;
      const mesAno = this.ctbAno && anos.indexOf(this.ctbAno) >= 0 ? this.ctbAno : '';
      const cols = mesAno ? MESN.map((_, i) => mesAno + '-' + pad(i + 1)) : anos, rot = (c) => (mesAno ? MESN[Number(c.slice(5)) - 1] : c);
      let linhas;
      if (k === 'dre') {
        const val = (l, c) => (mesAno ? (r.dre[c] ? l[1](r.dre[c]) : null) : somaDre(r, l[1], l[2], c));
        const real = !mesAno ? `<tr><td class="l" style="padding-left:16px">Receita bruta de jan a ${mesBr(kb)} (balancete)</td>${cols.map((c) => td(c === kb.slice(0, 4) && r.real.dre ? r.real.dre.bruta : 0)).join('')}</tr>` : '';
        linhas = real + this.LIN_DRE.filter((l) => l[3] || cols.some((c) => Math.abs(val(l, c) || 0) >= 0.5)).map((l) => `<tr class="${l[3] ? 'mf-forte' : ''}"><td class="l" style="padding-left:${l[3] ? 8 : 16}px">${l[0]}</td>${cols.map((c) => td(val(l, c))).join('')}</tr>`).join('');
      } else {
        const sd = (c) => (mesAno ? r.bp[c] || (c === kb ? r.ini : null) : r.bp[c + '-12']);
        linhas = this.LIN_BP.filter((l) => l[2] || cols.some((c) => sd(c) && Math.abs(l[1](sd(c))) >= 0.5)).map((l) => `<tr class="${l[2] ? 'mf-forte' : ''}"><td class="l" style="padding-left:${l[2] ? 8 : 16}px">${l[0]}</td>${cols.map((c) => td(sd(c) ? l[1](sd(c)) : null)).join('')}</tr>`).join('');
      }
      const n = r.notas, m = (x) => this.fMi(x), pc = (x) => (x * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%';
      const av = r.avisos.slice();
      if (Math.abs(n.semApropriar) > 100000) av.push(n.semApropriar > 0 ? `O principal da carteira no Sienge (${m(n.principal)}) é maior que o saldo de clientes do balancete (${m(n.clientes0)}), sem obra em andamento que explique. A diferença de ${m(n.semApropriar)} não virou receita: quando recebida, fica em adiantamento de clientes.` : `O saldo de clientes do balancete (${m(n.clientes0)}) é maior que o principal da carteira no Sienge (${m(n.principal)}). A diferença de ${m(-n.semApropriar)} continua em clientes até o fim.`);
      if (Math.abs(n.concil) > 1000) av.push(`Balancete de ${mesBr(kb)} mais o DFC do Integra até ${mesBr(P.k0)} não dá o saldo bancário do Sienge em ${P.data.split('-').reverse().join('/')}: a diferença de ${m(n.concil)} está na linha "Conciliação do caixa no ponto de partida".`);
      if (n.obraSemCaixa > 1000) av.push(`Faltam ${m(n.obraSemCaixa)} do orçamento da obra depois de dez/${P.anoBase} que não estão no caixa projetado (obra sem viabilidade ligada): entram na obra executada de ${mesBr(P.kProj)} e ficam em Fornecedores.`);
      if (n.custoCortado > 1000) av.push(`O custo dos lotes foi limitado ao saldo do estoque: ${m(n.custoCortado)} de custo não couberam.`);
      const obras = n.obras.length ? `<h4 style="margin:16px 0 6px">Obra executada</h4><div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Obra</th><th>Orçamento da obra (Sienge)</th><th>Pago até ${mesBr(kb)}</th><th>Executada</th>${[0, 1, 2].map((i) => `<th>dez/${a0 + i}</th>`).join('')}<th>Lotes vendidos</th><th>Receita a apropriar</th></tr></thead><tbody>${n.obras.map((o) => `<tr><td class="l">${this.esc(o.nome)}</td><td>${this.fv(o.orc)}</td><td>${this.fv(o.inc)}</td><td>${pc(o.poc0)}</td>${[0, 1, 2].map((i) => `<td>${pc(o.pocs[(a0 + i) + '-12'] || 0)}</td>`).join('')}<td>${o.total ? o.vend + ' de ' + o.total : '—'}</td><td>${this.fv(o.aprop)}</td></tr>`).join('')}</tbody></table></div>` : '';
      const ruim = err(r);
      return `<div class="mf-card"><h3>${nomeQ} pelo Integra${mesAno ? ' · ' + mesAno + ' mês a mês' : k === 'dre' ? ' (soma do ano)' : ' (fim do ano)'}</h3>${intro.replace('<p>', `<p>${this.esc(d.nome)}${r.emp ? ' (Sienge ' + this.esc(r.emp) + ')' : ''} · `)}
        ${mesAno ? `<p><button type="button" class="btn btn-outline mf-btn" onclick="OrionModelagemApp.setCtbAno('${mesAno}')">‹ Voltar aos anos</button></p>` : ''}
        <p class="${ruim ? 'mf-neg' : ''}">${ruim ? 'Conferência com diferença: ' + (Math.abs(n.iniDif) > 1 ? 'o balancete de partida não fecha (' + this.fv(n.iniDif) + '); ' : '') + r.erros.slice(0, 3).map((x) => x.t + ' em ' + mesBr(x.k) + ' (' + this.fv(x.v) + ')').join('; ') : 'Conferência: ativo = passivo + patrimônio líquido e caixa = DFC em todos os meses.'}</p>
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Linha</th>${cols.map((c) => `<th>${mesAno ? rot(c) : `<a href="javascript:void(0)" onclick="OrionModelagemApp.setCtbAno('${c}')" title="Ver os meses de ${c}">${c}</a>`}</th>`).join('')}</tr></thead><tbody>${linhas}</tbody></table></div>
        ${obras}${av.length ? `<h4 style="margin:16px 0 6px">O que observar</h4><ul style="margin:0;padding-left:18px">${av.map((x) => `<li>${this.esc(x)}</li>`).join('')}</ul>` : ''}</div>`;
    }
  });

  const voltar = '<p><button type="button" class="btn btn-primary mf-btn" onclick="OrionModelagemApp.setCtbFoto(false)">‹ Voltar ao quadro do Integra</button> <b>Foto da planilha M_</b>: números dos arquivos carregados, como estão (não se atualizam).</p>';
  const ctb = (k) => k === 'dre' || k === 'bp';
  const oQ = A.htmlQuadro, oG = A.htmlGeralQuadro;
  A.htmlQuadro = function (d, k) { if (!ctb(k)) return oQ.call(this, d, k); return this.ctbFoto ? voltar + oQ.call(this, d, k) : this.htmlCtb(this.versaoAtual(), d, k); };
  A.htmlGeralQuadro = function (v, k) { if (!ctb(k)) return oG.call(this, v, k); return this.ctbFoto ? voltar + oG.call(this, v, k) : this.htmlCtb(v, null, k); };
})();
