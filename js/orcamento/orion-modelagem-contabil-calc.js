/* Órion › Modelagem Financeira › DRE e Balanço projetados pelo Integra: só a conta (22/12/2026; também roda no node).
 * Regra dos arquivos M_ e do T_POC da Controladoria, em partida dobrada, mês a mês, 100% de uma empresa:
 *  - parte do balancete contábil do Sienge no último mês fechado; o caixa segue a simulação do Caixa projetado;
 *  - receita pela obra executada (POC = custo de obra incorrido ÷ orçamento da obra). Contratos já vendidos: o saldo a
 *    apropriar (principal da carteira − clientes já líquido de adiantamentos no balancete) vira receita no avanço do POC;
 *    vendas novas: venda acumulada × POC. Juros e correção: receita no mês do recebimento;
 *  - custo do lote vendido = custo incorrido × lotes vendidos ÷ total de lotes, limitado ao saldo do estoque;
 *  - impostos sobre o recebido (lucro presumido); diferido constituído na receita POC e realizado no recebimento do principal;
 *  - recebimento além do contas a receber fica em adiantamento de clientes (sem receita).
 * Saldos com sinal contábil: devedor positivo, credor negativo. Valores em reais. */
(function () {
  const PISCOF = 0.0365;
  const CONTAS = ['caixa', 'estoque', 'clientes', 'outrosAtivos', 'divrec', 'invest', 'imob', 'concil', 'forn', 'trab', 'trib', 'dif', 'partes', 'divp', 'adiant', 'outrosPass', 'emprest', 'pl', 'res'];
  const DRE = ['receita', 'juros', 'servicos', 'deducoes', 'custo', 'despesas', 'financeiro', 'equiv', 'outras', 'ircs'];

  /** Saldos de abertura (D+/C−) a partir do balancete { conta: saldo com sinal } e dos nomes das contas. Adiantamento de clientes,
   *  dividendos e impostos diferidos são separados pelo nome, porque cada empresa os guarda em grupos diferentes (inclusive no
   *  longo prazo). O que não tem linha própria fica em "outros". */
  function abertura(cur, nomes) {
    const g = (c) => Number(cur[c]) || 0, N = nomes || {};
    const S = {}; CONTAS.forEach((c) => { S[c] = 0; });
    const todas = Object.keys(cur), folha = (c) => !todas.some((x) => x !== c && x.indexOf(c + '.') === 0);
    const tira = {}; // o que saiu de cada grupo pelo nome
    const leva = (c, conta) => { const v = g(c), gr = c.split('.').slice(0, 3).join('.'); S[conta] += v; tira[gr] = (tira[gr] || 0) + v; };
    todas.forEach((c) => {
      if (!folha(c)) return;
      const n = String(N[c] || '').toUpperCase();
      if (/^1\./.test(c) && /DIVIDENDO|^DIV\. ?A REC/.test(n) && /RECEB|A REC/.test(n)) leva(c, 'divrec');
      else if (/^2\.[123]\./.test(c)) {
        if (/^2\.1\.06/.test(c) || /(ADIANT|ADTO).*CLIENTE|^ADIANTAMENTO LP/.test(n)) leva(c, 'adiant');
        else if (/^2\.1\.08/.test(c) || /^DIV(\.|IDENDO).*PAGAR/.test(n)) leva(c, 'divp');
        else if (/^2\.1\.03\.02\.00[5-8]$/.test(c) || /DIFERID/.test(n)) leva(c, 'dif');
      }
    });
    const q = (gr) => g(gr) - (tira[gr] || 0);
    S.caixa = g('1.1.01'); S.estoque = g('1.1.02'); S.clientes = q('1.1.03') + q('1.2.01'); S.invest = g('1.2.02');
    S.outrosAtivos = g('1.1') - g('1.1.01') - g('1.1.02') - g('1.1.03') - (['1.1.04', '1.1.05', '1.1.06', '1.1.07', '1.1.08'].reduce((s, x) => s + (tira[x] || 0), 0));
    S.imob = g('1') - g('1.1') - g('1.2.01') - g('1.2.02');
    S.forn = q('2.1.01'); S.trab = q('2.1.02'); S.trib = q('2.1.03'); S.partes = q('2.1.05'); S.emprest = q('2.2.01');
    S.pl = g('2.4');
    S.outrosPass = g('2') - S.forn - S.trab - S.trib - S.partes - S.adiant - S.divp - S.dif - S.emprest - S.pl;
    S.res = g('3') + g('4');
    return S;
  }

  /**
   * e = {
   *   ks: meses do 1º depois do balancete até o fim; k0: fim do mês passado (saldo do Sienge); kProj: 1º mês da projeção;
   *   cur: balancete; X: simulação do caixa da empresa; ehML;
   *   dfc: { mês: { "01.01": R$ } } (DFC gerencial, até o mês antes de kProj);
   *   juros: { mês: R$ } juros + correção da carteira (parte da empresa); principal: principal em aberto (parte da empresa);
   *   obras: [{ nome, orc, inc, custo: { mês: R$ }, resto: { mês: peso } | null, vend, total, peso }];
   *   viabs: [{ nome, m: { mês: { vgv, vnd (venda acumulada do projeto), poc, inc (incorrido acumulado), fr (fração vendida acumulada das vendas novas), recV, recJ, est, desp, piscof, ircs, funE, funD, funA } } }];
   *   impMes(base) → { mês: imposto }; mep: { mês: R$ } equivalência }
   */
  function calcular(e) {
    const S = abertura(e.cur, e.nomes), bp = {}, dre = {}, erros = [], notas = {};
    const iniDif = Object.keys(S).reduce((s, c) => s + S[c], 0);
    const X = e.X, soma = (o) => Object.values(o || {}).reduce((a, b) => a + (Number(b) || 0), 0);
    let D = null;
    /** Lançamento: débito em d, crédito em c. Conta de resultado = nome de uma linha da DRE. */
    const lanc = (d, c, v) => {
      if (!v) return;
      if (DRE.indexOf(d) >= 0) { D[d] -= v; S.res += v; } else S[d] += v;
      if (DRE.indexOf(c) >= 0) { D[c] += v; S.res -= v; } else S[c] -= v;
    };
    const entra = (conta, v) => lanc('caixa', conta, v); // v negativo = saída
    /** Clientes e adiantamento de clientes: recebimento baixa clientes e o excesso vira adiantamento; receita consome antes o adiantamento. */
    const arruma = () => {
      if (S.clientes < 0) { const x = -S.clientes; S.clientes = 0; S.adiant -= x; }
      if (S.adiant < 0 && S.clientes > 0 && e._novaRec > 0) { const x = Math.min(-S.adiant, S.clientes, e._novaRec); S.adiant += x; S.clientes -= x; }
      e._novaRec = 0;
    };
    const venda = (linha, v) => { if (!v) return; lanc('clientes', linha, v); if (v > 0) e._novaRec = (e._novaRec || 0) + v; };

    // recebimentos da empresa (sem a parte do parceiro) nos meses do DFC: o repasse orçado do mês seguinte é a parte do parceiro
    const antes = e.ks.filter((k) => k < e.kProj), G = (k, c) => { const o = e.dfc[k] || {}; return Object.keys(o).reduce((s, x) => s + (x === c || x.indexOf(c + '.') === 0 ? o[x] : 0), 0); };
    const parc = {}, recSpe = {};
    antes.forEach((k, i) => {
      const prox = antes[i + 1], rec = G(k, '01.01');
      const p = prox ? Math.max(0, -G(prox, '04.01')) : rec * (e.pctParceiro || 0);
      parc[k] = Math.max(0, Math.min(rec, p)); recSpe[k] = rec - parc[k];
    });
    // principal na data do balancete: o de hoje mais o que foi recebido desde então (DFC)
    const principal0 = (e.principal || 0) + e.ks.filter((k) => k <= e.k0).reduce((s, k) => s + (recSpe[k] || 0), 0);
    const liq0 = S.clientes + S.adiant, dif0 = principal0 - liq0;
    const obras = (e.obras || []).filter((o) => o.orc > 0 && o.inc < o.orc - 0.5).map((o) => Object.assign({}, o, { i: o.inc, poc: Math.min(1, Math.max(0, o.inc / o.orc)) }));
    const pesoT = obras.reduce((s, o) => s + Math.max(0, o.peso || 0) * (1 - o.poc), 0);
    // com o saldo a apropriar já separado por obra (contas do balancete com o código da obra), vale o de cada obra; senão, o da empresa
    const porObra = obras.length > 0 && obras.every((o) => o.aprop != null);
    const aprop0 = porObra ? obras.reduce((s, o) => s + Math.max(0, o.aprop), 0) : obras.length ? Math.max(0, dif0) : 0;
    obras.forEach((o) => { o.a = porObra ? Math.max(0, o.aprop) : pesoT > 0 ? aprop0 * Math.max(0, o.peso || 0) * (1 - o.poc) / pesoT : aprop0 / obras.length; });
    notas.principal = principal0; notas.clientes0 = liq0; notas.aprop0 = aprop0; notas.semApropriar = dif0 - aprop0;
    notas.obraSemCaixa = 0; notas.custoCortado = 0; notas.obras = obras.map((o) => ({ nome: o.nome, orc: o.orc, inc: o.inc, poc0: o.poc, vend: o.vend, total: o.total, aprop: o.a, pocs: {} }));

    // base dos impostos da carteira: o recebido da empresa (sem as vendas novas, que têm o imposto da viabilidade)
    const base = {};
    e.ks.forEach((k) => { base[k] = k < e.kProj ? Math.max(0, recSpe[k] - (e.viabs || []).reduce((s, q) => s + (q.m[k] ? q.m[k].recV + q.m[k].recJ : 0), 0)) : (X.cart[k] || 0); });
    const impAntes = e.impMes(base);
    let cc = 0;
    const V = (e.viabs || []).map((q) => ({ q, rec: 0, custo: 0, pos: 0, difT: 0, aliq: (() => { const ms = Object.values(q.m), r = ms.reduce((s, x) => s + x.recV + x.recJ, 0); return r > 0 ? { p: ms.reduce((s, x) => s + x.piscof, 0) / r, i: ms.reduce((s, x) => s + x.ircs, 0) / r } : { p: 0, i: 0 }; })() }));
    const custoVendido = (v) => { const x = Math.min(Math.max(0, v), Math.max(0, S.estoque)); notas.custoCortado += Math.max(0, v) - x; lanc('custo', 'estoque', x); };

    e.ks.forEach((k, idx) => {
      if (k.slice(5) === '01' || idx === 0) { if (k.slice(5) === '01') { S.pl += S.res; S.res = 0; } }
      D = {}; DRE.forEach((x) => { D[x] = 0; }); e._novaRec = 0;
      const proj = k >= e.kProj;

      /* 1) receita e custo dos contratos já vendidos, pelo avanço da obra */
      let recPoc = 0, custoLotes = 0;
      obras.forEach((o, j) => {
        let c = 0;
        if (!proj) c = o.custo[k] || 0;
        else {
          if (o.falta == null) { o.falta = Math.max(0, o.orc - o.i); o.pesoResto = o.resto ? Object.keys(o.resto).filter((x) => x >= e.kProj).reduce((s, x) => s + o.resto[x], 0) : 0; }
          c = o.pesoResto > 0 ? o.falta * (o.resto[k] || 0) / o.pesoResto : (k === e.kProj ? o.falta : 0);
          // obra sem viabilidade ligada: o que falta do orçamento não está no caixa projetado; fica a pagar, e a tela avisa
          if (!(o.pesoResto > 0) && c > 0) { lanc('estoque', 'forn', c); notas.obraSemCaixa += c; }
        }
        o.i = Math.max(0, o.i + c);
        const novo = Math.max(o.poc, Math.min(1, o.i / o.orc)), av = novo - o.poc;
        if (av > 0) { const r = 1 - o.poc < 1e-9 ? o.a : o.a * av / (1 - o.poc); o.a -= r; recPoc += r; if (o.total > 0) custoLotes += av * o.orc * o.vend / o.total; }
        o.poc = novo; notas.obras[j].pocs[k] = novo;
      });
      venda('receita', recPoc);

      /* 2) caixa */
      let recebidoSpe = 0, viabRecebido = 0;
      if (!proj) {
        const g = e.dfc[k] || {};
        Object.keys(g).forEach((c) => {
          const v = g[c]; if (!v) return;
          if (c.indexOf('01.01') === 0 || c === '01') { const p = v * (G(k, '01.01') ? parc[k] / G(k, '01.01') : 0); entra('partes', p); entra('clientes', v - p); }
          else if (c.indexOf('01.02') === 0) entra('servicos', v);
          else if (c.indexOf('01.04') === 0) entra('outrosAtivos', v);
          else if (c.indexOf('01') === 0) entra('outras', v);
          else if (c.indexOf('02') === 0 || c.indexOf('05.09') === 0) entra('trib', v);
          else if (c.indexOf('04.01') === 0) entra('partes', v);
          else if (c.indexOf('04') === 0) entra('estoque', v);
          else if (c.indexOf('05.08') === 0 || c.indexOf('05.10') === 0) entra('outrosAtivos', v);
          else if (c.indexOf('05.11') === 0) entra('custo', v);
          else if (c.indexOf('05') === 0) entra('despesas', v);
          else if (c.indexOf('07') === 0) entra('imob', v);
          else if (c.indexOf('09.01') === 0 || c.indexOf('09.02') === 0) entra('financeiro', v);
          else if (c.indexOf('09.03') === 0) entra('outrosAtivos', v);
          else if (c.indexOf('09') === 0) entra('emprest', v);
          else if (c.indexOf('11.02') === 0) recDiv(v);
          else if (c.indexOf('11.03') === 0) { if (e.ehML && v < 0) entra('invest', v); else entra('partes', v); }
          else if (c.indexOf('11') === 0) pagaDiv(-v);
          else entra('outrosAtivos', v);
        });
        recebidoSpe = base[k];
        viabRecebido = 0;
      } else {
        entra('clientes', X.cart[k] || 0); recebidoSpe = X.cart[k] || 0;
        entra('despesas', X.desp[k] || 0);
        recDiv(X.recebido[k] || 0); entra('invest', X.aporteML[k] || 0);
        entra('equiv', X.outros[k] || 0); // investidas sem modelo e parceria: receita quando recebida (não há DRE delas no Integra)
        if (X.pagos[k]) pagaDiv(-X.pagos[k]);
        const ap = X.aporte[k] || 0, di = -(X.distrib[k] || 0);
        entra('partes', ap); cc += ap;
        const dev = Math.min(di, cc); cc -= dev; entra('partes', -dev); pagaDiv(di - dev);
      }

      /* 3) juros e correção da carteira */
      const ju = Math.min(e.juros[k] || 0, proj ? Math.max(0, recebidoSpe) : Infinity);
      venda('juros', ju);

      /* 4) impostos da carteira: corrente sobre o recebido; diferido constituído na receita POC e realizado no principal recebido */
      const imp = proj ? -(X.imp[k] || 0) : impAntes[k] || 0;
      if (proj) entra('trib', X.imp[k] || 0);
      const pc = Math.min(imp, recebidoSpe * PISCOF), ir = imp - pc;
      lanc('deducoes', 'trib', pc); lanc('ircs', 'trib', ir);
      const alP = PISCOF, alI = recebidoSpe > 0 ? ir / recebidoSpe : (e._ai || 0); e._ai = alI;
      lanc('deducoes', 'dif', recPoc * alP); lanc('ircs', 'dif', recPoc * alI);
      const amort = Math.max(0, recebidoSpe - ju), real = Math.min(Math.max(0, -S.dif - V.reduce((s, y) => s + Math.max(0, y.difT), 0)), amort * (alP + alI));
      if (real > 0) { const f = alP / (alP + alI); lanc('dif', 'deducoes', real * f); lanc('dif', 'ircs', real * (1 - f)); }

      /* 5) vendas novas (viabilidades) */
      V.forEach((y) => {
        const m = y.q.m[k]; if (!m) return;
        const rAc = m.vnd * m.poc, r = rAc - y.rec; y.rec = rAc; venda('receita', r); venda('juros', m.recJ);
        const cAc = m.inc * m.fr, c = cAc - y.custo; y.custo = cAc; custoLotes += c;
        lanc('deducoes', 'trib', m.piscof); lanc('ircs', 'trib', m.ircs);
        y.pos += r - m.recV; const alvo = y.pos * (y.aliq.p + y.aliq.i), dd = alvo - y.difT; y.difT = alvo;
        const t = y.aliq.p + y.aliq.i; if (t > 0) { lanc('deducoes', 'dif', dd * y.aliq.p / t); lanc('ircs', 'dif', dd * y.aliq.i / t); }
        if (proj) {
          entra('clientes', m.recV + m.recJ); entra('estoque', -m.est); entra('despesas', -m.desp); entra('trib', -(m.piscof + m.ircs));
          entra('emprest', m.funE - m.funA); entra('financeiro', -m.funD); viabRecebido += m.recV + m.recJ - m.est - m.desp - m.piscof - m.ircs + m.funE - m.funA - m.funD;
        }
      });
      if (proj) { const sobra = (X.vn[k] || 0) - viabRecebido; /* repasse do parceiro retido (a pagar) ou pago depois */ if (Math.abs(sobra) > 0.005) { entra('partes', sobra); notas.viabSobra = (notas.viabSobra || 0) + Math.abs(sobra); } }
      custoVendido(custoLotes);

      /* 6) equivalência patrimonial das investidas com modelo */
      const mep = (e.mep && e.mep[k]) || 0; lanc('invest', 'equiv', mep);

      /* 7) ponto de partida do caixa: diferença entre balancete + DFC e o saldo bancário do Sienge, à parte e à vista */
      if (k === e.k0) { const x = X.saldoIni - S.caixa; lanc('caixa', 'concil', x); notas.concil = x; }
      arruma();
      bp[k] = Object.assign({}, S); D.lucro = DRE.reduce((s, x) => s + D[x], 0); dre[k] = D;
      const alvoCx = k > e.k0 ? X.saldo[k] : null;
      if (alvoCx != null && Math.abs(alvoCx - S.caixa) > 1) erros.push({ k, t: 'caixa', v: S.caixa - alvoCx });
      const tot = CONTAS.reduce((s, c) => s + S[c], 0);
      if (Math.abs(tot - iniDif) > 1) erros.push({ k, t: 'balanço', v: tot - iniDif });
    });
    function recDiv(v) { const a = Math.max(0, Math.min(v, Math.max(0, S.divrec))); entra('divrec', a); entra('invest', v - a); }
    function pagaDiv(v) { const a = Math.max(0, Math.min(v, Math.max(0, -S.divp))); entra('divp', -a); entra('pl', -(v - a)); }
    notas.iniDif = iniDif;
    return { ini: abertura(e.cur, e.nomes), bp, dre, erros, notas };
  }

  const M = { calcular, abertura, CONTAS, DRE };
  if (typeof module !== 'undefined' && module.exports) module.exports = M;
  if (typeof window !== 'undefined') window.OrionModelagemContabilCalc = M;
})();
