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

  return { carteiraAno, somaV };
});
