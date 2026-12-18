/* Órion › Orçamento e Forecast › Receitas e resultado: contas puras (18/12/2026, etapa 1).
 * Carteira do ano por centro de custo, a partir do resumo do Sienge de OrionCarteiraProj.lerEmpresa (mesma regra da
 * Modelagem Financeira: saldo de hoje das parcelas em aberto + correção no aniversário pelo índice do contrato), e receita
 * das vendas novas por empreendimento (OrionReceitaVendas.receitaDoEmpreendimento). Valores em centavos.
 * Sem tela e sem banco: também roda no node para os testes. */
(function (raiz, fabrica) {
  const api = fabrica();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else raiz.OrionNovoResultadoCalc = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const z = () => new Array(12).fill(0);

  /**
   * Carteira de uma empresa no ano, por centro de custo.
   * c: resumo de OrionCarteiraProj.lerEmpresa ({ meses: { 'AAAA-MM': { 'INDICE|aniv|cc': reais } } });
   * F: fatores de OrionCarteiraProj.fatores (por grupo e mês); perc(cc) → { p } (parte da empresa, 0 a 1).
   * Devolve { porCc: { cc: { face[12], cor[12], tot[12], emp[12] } }, depois: { tot, emp } } em centavos.
   */
  function carteiraAno(c, F, ano, perc) {
    const porCc = {}, depois = { tot: 0, emp: 0 }, a = String(ano);
    Object.keys((c && c.meses) || {}).forEach((k) => {
      const ka = k.slice(0, 4);
      if (ka < a) return;
      const i = Number(k.slice(5, 7)) - 1;
      Object.entries(c.meses[k]).forEach(([g, v]) => {
        const fat = (F && F[g] && F[g][k]) || 1, cc = g.split('|')[2] || '', p = perc(cc).p;
        const tot = Math.round(v * fat * 100), emp = Math.round(v * fat * p * 100);
        if (ka > a) { depois.tot += tot; depois.emp += emp; return; }
        const o = porCc[cc] || (porCc[cc] = { face: z(), cor: z(), tot: z(), emp: z() });
        o.face[i] += Math.round(v * 100); o.cor[i] += tot - Math.round(v * 100); o.tot[i] += tot; o.emp[i] += emp;
      });
    });
    return { porCc, depois };
  }

  /** Soma de vetores de 12 meses. */
  function somaV(lista) { const o = z(); (lista || []).forEach((m) => (m || []).forEach((v, i) => { o[i] += Number(v) || 0; })); return o; }

  /**
   * Bases do Lucro Presumido de UMA empresa para impostosPresumido (OrionAcompanhamentoCalc), em reais.
   * o: { ano, cart: { cc: tot[12] } (carteira 100% do ano), cartAnt: { cc: tot[12] } (ano anterior: só out–dez entram,
   *      porque janeiro paga o PIS/COFINS de dezembro e o IRPJ/CSLL do 4º trimestre),
   *      vendas: { cc: total[12] } (vendas novas 100%), entra(cc) → true se o centro entra na base da empresa }.
   * Tudo é venda de imóveis (base "vendas"); centro fora da base é listado em `fora`. Valores de entrada em centavos.
   */
  function basesImposto(o) {
    const bases = {}, fora = new Set(), ano = Number(o.ano);
    const add = (cc, a, i, v, soTri) => {
      if (!v) return;
      if (!o.entra(cc)) { fora.add(cc); return; }
      const b = bases[cc] || (bases[cc] = { pis: {}, tri: {} }), k = a + '-' + String(i + 1).padStart(2, '0');
      (soTri ? [b.tri] : [b.pis, b.tri]).forEach((t) => { const x = t[k] || (t[k] = { vendas: 0, servicos: 0, financeiras: 0 }); x.vendas += v / 100; });
    };
    Object.entries(o.cart || {}).forEach(([cc, arr]) => (arr || []).forEach((v, i) => add(cc, ano, i, v)));
    Object.entries(o.vendas || {}).forEach(([cc, arr]) => (arr || []).forEach((v, i) => add(cc, ano, i, v)));
    // ano anterior: out e nov só para o trimestre (IRPJ/CSLL pagos em janeiro); dezembro também para o PIS/COFINS de janeiro
    Object.entries(o.cartAnt || {}).forEach(([cc, arr]) => (arr || []).forEach((v, i) => { if (i >= 9) add(cc, ano - 1, i, v, i < 11); }));
    return { bases, fora: [...fora] };
  }

  /** Resultado de impostosPresumido → { cc: { pc[12], ic[12] } } em centavos, só os pagamentos dentro do ano. */
  function impostosAno(imp, ano) {
    const out = {}, a0 = String(ano);
    Object.entries(imp || {}).forEach(([cc, x]) => {
      const o = (out[cc] = { pc: z(), ic: z() });
      [['pc', x.pc], ['ic', x.ic]].forEach(([q, m]) => Object.entries(m || {}).forEach(([k, v]) => { if (k.slice(0, 4) === a0) o[q][Number(k.slice(5, 7)) - 1] += Math.round(v * 100); }));
    });
    return out;
  }

  /**
   * Linhas no formato do orçamento do Israel ({ e, cc, conta, cn, m[12] em reais }) para a regra de repasse dele
   * (OrcamentoRepassesApp.montarDfc), de UMA empresa: carteira e vendas novas (100%) na conta de venda de lotes, impostos
   * nas contas de PIS e IRPJ (o grupo da Visão DFC é o que conta) e as despesas das áreas (linhas dos documentos de despesas
   * que valem no ciclo, sem as que este módulo mesmo lançar: origem "resultado").
   * o: { e, cart: { cc: c[12] }, vendas: { cc: c[12] }, imp: { cc: { pc[12], ic[12] } }, despesas: [{ cc, plano, m[12] }] }, em centavos.
   */
  function linhasRepasse(o) {
    const out = [], r = (a) => (a || []).slice(0, 12).map((v) => (Number(v) || 0) / 100), tem = (a) => (a || []).some((v) => v);
    const add = (cc, conta, cn, a) => { if (tem(a)) out.push({ e: String(o.e), cc: String(cc), conta, cn, m: r(a) }); };
    Object.entries(o.cart || {}).forEach(([cc, a]) => add(cc, '1.01.01.01', 'Receita de Venda de Lotes (carteira)', a));
    Object.entries(o.vendas || {}).forEach(([cc, a]) => add(cc, '1.01.01.01', 'Receita de Venda de Lotes (vendas novas)', a));
    Object.entries(o.imp || {}).forEach(([cc, x]) => { add(cc, '2.04.01.01', 'PIS e COFINS', x.pc); add(cc, '2.04.01.03', 'IRPJ e CSLL', x.ic); });
    (o.despesas || []).forEach((l) => { if (l.origem !== 'resultado') add(l.cc, String(l.plano || ''), l.obs || '', l.m); });
    return out;
  }

  /**
   * Divide o recebível entre a empresa e o parceiro, como o Sienge faz no recebimento (e a Modelagem nas parcelas em
   * aberto): o título em aberto vem inteiro num centro só; a parte da empresa (p) vai para o centro principal da obra e o
   * resto para o centro do parceiro. info(cc) → { p (0 a 1), principal, parceiro } (centros irmãos da mesma obra, ou '').
   * Sem o centro irmão, o valor fica onde está. mapa: { cc: c[12] } em centavos; devolve outro mapa.
   */
  function ratearParceria(mapa, info) {
    const out = {}, put = (cc, i, v) => { if (!v) return; (out[cc] = out[cc] || z())[i] += v; };
    Object.entries(mapa || {}).forEach(([cc, arr]) => {
      const x = info(cc) || {}, p = Number(x.p);
      const dividir = p > 0 && p < 1 && x.principal && x.parceiro;
      (arr || []).forEach((v, i) => {
        if (!dividir) return put(cc, i, v);
        const ml = Math.round(v * p);
        put(x.principal, i, ml); put(x.parceiro, i, v - ml);
      });
    });
    return out;
  }

  /**
   * Distribuição de lucro e aportes de uma empresa no ano, pela regra da Modelagem Financeira (Caixa projetado) com o
   * cadastro Caixa mínimo e dividendos: soma o fluxo do mês ao caixa; na regra "aporte", abaixo do mínimo os sócios cobrem
   * a diferença; o que passar do mínimo + a reserva para os déficits dos meses seguintes (dentro do ano) é distribuído.
   * o: { fluxo: c[12] (antes de aportes e distribuições), saldo0 (caixa no início do ano), regra(i) → { tipo: 'div'|'aporte',
   *      min } ou null (sem regra no mês) }, em centavos. Devolve { aporte[12], dist[12], saldo[12], reserva[12] }.
   */
  function distribuicao(o) {
    const f = (o.fluxo || z()).map((v) => Number(v) || 0), res = z(), aporte = z(), dist = z(), saldo = z();
    let nx = 0;
    for (let i = 11; i >= 0; i--) { res[i] = nx; nx = Math.max(0, nx - f[i]); }
    let c = Number(o.saldo0) || 0;
    for (let i = 0; i < 12; i++) {
      c += f[i];
      const r = o.regra ? o.regra(i) : null;
      if (r) {
        const min = Number(r.min) || 0;
        if (r.tipo === 'aporte' && c < min) { aporte[i] = min - c; c = min; }
        const exc = Math.max(0, c - min - res[i]);
        if (exc > 0) { dist[i] = exc; c -= exc; }
      }
      saldo[i] = c;
    }
    return { aporte, dist, saldo, reserva: res };
  }

  return { carteiraAno, somaV, basesImposto, impostosAno, linhasRepasse, ratearParceria, distribuicao };
});
