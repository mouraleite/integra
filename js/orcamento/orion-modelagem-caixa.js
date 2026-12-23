/* Órion › Modelagem Financeira › Caixa projetado com aportes e dividendos (08/12/2026).
 * Simulação mês a mês, por empresa, com as regras das abas Dividendos e Aportes dos arquivos M_ (pasta 0+12):
 *  - até dez/2027 vale o DFC do Integra (orçamento/forecast); de jan/2028 ("Caixa da carteira a partir de") em diante:
 *    carteira (parte da empresa) − impostos + vendas novas (viabilidades) + despesas de 2027 corrigidas;
 *  - SPE com aba Dividendos: mantém o caixa mínimo e a reserva para meses futuros sem receita; o excedente é distribuído;
 *  - SPE com aba Aportes: abaixo do caixa mínimo os sócios aportam a diferença; acima do mínimo e da reserva, devolve os
 *    aportes e distribui dividendos;
 *  - a Moura Leite recebe a parte dela (% da aba) das distribuições e paga a parte dela nos aportes; a Vercellino
 *    distribui para a Ellenco (55,5%), que distribui para a Moura Leite;
 *  - Moura Leite: + dividendos das investidas sem modelo (Loteadora Ypês IV e Mirante dos Ramos) e 25% do repasse do
 *    Taguaí; − dividendos pagos à OCA, à SOMA e à PR&F (= SOMA), como digitados na aba Dividendos do M_MOURA_LEITE.
 * Os parâmetros vêm dos arquivos M_ de 07/12/2026 (caixa mínimo, % da Moura Leite e valores digitados). Não grava nada. */
(function () {
  const A = window.OrionModelagemApp;
  if (!A) return;
  const PAR = {"div": {"ARACARI": {"tipo": "div", "min": 35000, "pml": 0.5}, "ELLENCO": {"tipo": "div", "min": 9000, "pml": 0.5}, "MLES": {"tipo": "aporte", "min": 0, "pml": 0.66, "desde": "2028-01"}, "NOVO_HORIZONTE": {"tipo": "div", "min": 80000, "pml": 1, "minDepois": {"desde": "2028-03", "v": 30000}}, "PARQUE_CIDADE_II": {"tipo": "aporte", "min": 1355000, "pml": 0.25, "desde": "2026-11"}, "PIRAPITINGUI": {"tipo": "aporte", "min": 5000, "pml": 0, "desde": "2028-01"}, "RAMOS": {"tipo": "aporte", "min": 444000, "pml": 0.22575, "desde": "2028-01"}, "TAGUAI": {"tipo": "div", "min": 783000, "pml": 1}, "TERRAS_DE_ITU": {"tipo": "aporte", "min": 1000000, "pml": 0.053125946874053115, "desde": "2028-01"}, "VERCELLINO": {"tipo": "div", "min": 182000, "pml": 0, "para": {"ELLENCO": 0.5549800006742179}}}, "ml": {"oca": {"2028-01": 537492.48, "2028-02": 538342.65, "2028-03": 532952.16, "2028-04": 733269.67, "2028-05": 531029.99, "2028-06": 578554.39, "2028-07": 617962.92, "2028-08": 523730.79, "2028-09": 525085.64, "2028-10": 655413.59, "2028-11": 522815.39, "2028-12": 525878.49, "2029-01": 517128.14, "2029-02": 517198.69, "2029-03": 515009.2, "2029-04": 589396.63, "2029-05": 511469.6, "2029-06": 513329.42, "2029-07": 621068.67, "2029-08": 505605.36, "2029-09": 507175.37, "2029-10": 498669.9, "2029-11": 496914.63, "2029-12": 500771.98, "2030-01": 492674.32, "2030-02": 494269.15, "2030-03": 492239.66, "2030-04": 515730.18, "2030-05": 479886.64, "2030-06": 481949.65, "2030-07": 478165.42, "2030-08": 473887.94, "2030-09": 470207.08, "2030-10": 467636.51, "2030-11": 522729.38, "2030-12": 469044.58, "2031-01": 462050.75, "2031-02": 464707.44, "2031-03": 463881.34, "2031-04": 464461.19, "2031-05": 464558.06, "2031-06": 470197.02, "2031-07": 469197.76, "2031-08": 466688.84, "2031-09": 467718.03, "2031-10": 465694.93, "2031-11": 464565.79, "2031-12": 469844.49, "2032-01": 463207.63, "2032-02": 465444.44, "2032-03": 463323.23, "2032-04": 461961.7, "2032-05": 460611.11, "2032-06": 464884.96, "2032-07": 463988.81, "2032-08": 461802.46, "2032-09": 462881.93, "2032-10": 458020.39, "2032-11": 456547.05, "2032-12": 454358.46, "2033-01": 447992.75, "2033-02": 449184.66, "2033-03": 446173.72, "2033-04": 443775.78, "2033-05": 441545.87, "2033-06": 445945.77, "2033-07": 444097.3, "2033-08": 440622.72, "2033-09": 442152.2, "2033-10": 440682.25, "2033-11": 437807.79, "2033-12": 440337.22, "2034-01": 434567.19, "2034-02": 437223.52, "2034-03": 434171.64, "2034-04": 432398.79, "2034-05": 431133.1, "2034-06": 434015.47, "2034-07": 428286.81, "2034-08": 421312.17, "2034-09": 420508.59, "2034-10": 410362.83, "2034-11": 404189.9, "2034-12": 404992.49, "2035-01": 396309.55, "2035-02": 396219.09, "2035-03": 390761.96, "2035-04": 388041.69, "2035-05": 376836.19, "2035-06": 371905.44, "2035-07": 365065.0, "2035-08": 359802.95, "2035-09": 357161.74, "2035-10": 353066.65, "2035-11": 343064.55, "2035-12": 341734.82, "2036-01": 333298.98, "2036-02": 331837.25, "2036-03": 329653.87, "2036-04": 325598.24, "2036-05": 320911.65, "2036-06": 323420.48, "2036-07": 323041.46, "2036-08": 317633.37, "2036-09": 314954.9, "2036-10": 313520.39, "2036-11": 310072.2, "2036-12": 312658.34, "2037-01": 299273.09, "2037-02": 295925.81, "2037-03": 279799.15, "2037-04": 276829.83, "2037-05": 270655.0, "2037-06": 269108.16, "2037-07": 267255.11, "2037-08": 262962.23, "2037-09": 261213.06, "2037-10": 258228.93, "2037-11": 249417.07, "2037-12": 227245.5, "2038-01": 219638.88, "2038-02": 215819.79, "2038-03": 213036.19, "2038-04": 209665.63, "2038-05": 203487.14, "2038-06": 198087.18, "2038-07": 197530.3, "2038-08": 191339.43, "2038-09": 186818.3, "2038-10": 183930.89, "2038-11": 179241.15, "2038-12": 180970.48, "2039-01": 174939.83, "2039-02": 174668.62, "2039-03": 172121.21, "2039-04": 170952.28, "2039-05": 166620.44, "2039-06": 166869.85, "2039-07": 164518.11, "2039-08": 154813.05, "2039-09": 150354.2, "2039-10": 144946.29, "2039-11": 138957.95, "2039-12": 135850.04, "2040-01": 129000.11, "2040-02": 129308.78, "2040-03": 125758.17, "2040-04": 126926.55, "2040-05": 119295.59, "2040-06": 115934.89, "2040-07": 115261.26, "2040-08": 106453.17, "2040-09": 105219.62, "2040-10": 101103.91, "2040-11": 92978.57, "2040-12": 88761.48, "2041-01": 78785.85, "2041-02": 74042.88, "2041-03": 70708.51, "2041-04": 67374.15, "2041-05": 64197.74, "2041-06": 61131.54, "2041-07": 58065.33, "2041-08": 54999.13, "2041-09": 52110.13, "2041-10": 49221.13, "2041-11": 46332.13, "2041-12": 44383.75, "2042-01": 42620.04, "2042-02": 40565.38, "2042-03": 38510.72, "2042-04": 36456.06, "2042-05": 34401.4, "2042-06": 32346.74, "2042-07": 30292.07, "2042-08": 28237.41, "2042-09": 26182.75, "2042-10": 24128.09, "2042-11": 22073.43, "2042-12": 20042.44, "2043-01": 18420.73, "2043-02": 16799.02, "2043-03": 15177.3, "2043-04": 13555.59, "2043-05": 11933.88, "2043-06": 10312.17, "2043-07": 8690.46, "2043-08": 7068.75, "2043-09": 5447.04, "2043-10": 3825.33, "2043-11": 2203.62}, "soma": {"2028-01": 537492.48, "2028-02": 538342.65, "2028-03": 532952.16, "2028-04": 733269.67, "2028-05": 531029.99, "2028-06": 578554.39, "2028-07": 617962.92, "2028-08": 523730.79, "2028-09": 525085.64, "2028-10": 655413.59, "2028-11": 522815.39, "2028-12": 525878.49, "2029-01": 517128.14, "2029-02": 517198.69, "2029-03": 515009.2, "2029-04": 589396.63, "2029-05": 511469.6, "2029-06": 513329.42, "2029-07": 621068.67, "2029-08": 505605.36, "2029-09": 507175.37, "2029-10": 498669.9, "2029-11": 496914.63, "2029-12": 500771.98, "2030-01": 492674.32, "2030-02": 494269.15, "2030-03": 492239.66, "2030-04": 515730.18, "2030-05": 479886.64, "2030-06": 481949.65, "2030-07": 478165.42, "2030-08": 473887.94, "2030-09": 470207.08, "2030-10": 467636.51, "2030-11": 522729.38, "2030-12": 469044.58, "2031-01": 462050.75, "2031-02": 464707.44, "2031-03": 463881.34, "2031-04": 464461.19, "2031-05": 464558.06, "2031-06": 470197.02, "2031-07": 469197.76, "2031-08": 466688.84, "2031-09": 467718.03, "2031-10": 465694.93, "2031-11": 464565.79, "2031-12": 469844.49, "2032-01": 463207.63, "2032-02": 465444.44, "2032-03": 463323.23, "2032-04": 461961.7, "2032-05": 460611.11, "2032-06": 464884.96, "2032-07": 463988.81, "2032-08": 461802.46, "2032-09": 462881.93, "2032-10": 458020.39, "2032-11": 456547.05, "2032-12": 454358.46, "2033-01": 447992.75, "2033-02": 449184.66, "2033-03": 446173.72, "2033-04": 443775.78, "2033-05": 441545.87, "2033-06": 445945.77, "2033-07": 444097.3, "2033-08": 440622.72, "2033-09": 442152.2, "2033-10": 440682.25, "2033-11": 437807.79, "2033-12": 440337.22, "2034-01": 434567.19, "2034-02": 437223.52, "2034-03": 434171.64, "2034-04": 432398.79, "2034-05": 431133.1, "2034-06": 434015.47, "2034-07": 428286.81, "2034-08": 421312.17, "2034-09": 420508.59, "2034-10": 410362.83, "2034-11": 404189.9, "2034-12": 404992.49, "2035-01": 396309.55, "2035-02": 396219.09, "2035-03": 390761.96, "2035-04": 388041.69, "2035-05": 376836.19, "2035-06": 371905.44, "2035-07": 365065.0, "2035-08": 359802.95, "2035-09": 357161.74, "2035-10": 353066.65, "2035-11": 343064.55, "2035-12": 341734.82, "2036-01": 333298.98, "2036-02": 331837.25, "2036-03": 329653.87, "2036-04": 325598.24, "2036-05": 320911.65, "2036-06": 323420.48, "2036-07": 323041.46, "2036-08": 317633.37, "2036-09": 314954.9, "2036-10": 313520.39, "2036-11": 310072.2, "2036-12": 312658.34, "2037-01": 299273.09, "2037-02": 295925.81, "2037-03": 279799.15, "2037-04": 276829.83, "2037-05": 270655.0, "2037-06": 269108.16, "2037-07": 267255.11, "2037-08": 262962.23, "2037-09": 261213.06, "2037-10": 258228.93, "2037-11": 249417.07, "2037-12": 227245.5, "2038-01": 219638.88, "2038-02": 215819.79, "2038-03": 213036.19, "2038-04": 209665.63, "2038-05": 203487.14, "2038-06": 198087.18, "2038-07": 197530.3, "2038-08": 191339.43, "2038-09": 186818.3, "2038-10": 183930.89, "2038-11": 179241.15, "2038-12": 180970.48, "2039-01": 174939.83, "2039-02": 174668.62, "2039-03": 172121.21, "2039-04": 170952.28, "2039-05": 166620.44, "2039-06": 166869.85, "2039-07": 164518.11, "2039-08": 154813.05, "2039-09": 150354.2, "2039-10": 144946.29, "2039-11": 138957.95, "2039-12": 135850.04, "2040-01": 129000.11, "2040-02": 129308.78, "2040-03": 125758.17, "2040-04": 126926.55, "2040-05": 119295.59, "2040-06": 115934.89, "2040-07": 115261.26, "2040-08": 106453.17, "2040-09": 105219.62, "2040-10": 101103.91, "2040-11": 92978.57, "2040-12": 88761.48, "2041-01": 78785.85, "2041-02": 74042.88, "2041-03": 70708.51, "2041-04": 67374.15, "2041-05": 64197.74, "2041-06": 61131.54, "2041-07": 58065.33, "2041-08": 54999.13, "2041-09": 52110.13, "2041-10": 49221.13, "2041-11": 46332.13, "2041-12": 44383.75, "2042-01": 42620.04, "2042-02": 40565.38, "2042-03": 38510.72, "2042-04": 36456.06, "2042-05": 34401.4, "2042-06": 32346.74, "2042-07": 30292.07, "2042-08": 28237.41, "2042-09": 26182.75, "2042-10": 24128.09, "2042-11": 22073.43, "2042-12": 20042.44, "2043-01": 18420.73, "2043-02": 16799.02, "2043-03": 15177.3, "2043-04": 13555.59, "2043-05": 11933.88, "2043-06": 10312.17, "2043-07": 8690.46, "2043-08": 7068.75, "2043-09": 5447.04, "2043-10": 3825.33, "2043-11": 2203.62}, "ypes": {"2028-01": 200000, "2028-02": 200000, "2028-03": 200000, "2028-04": 200000, "2028-05": 200000, "2028-06": 200000, "2028-07": 200000, "2028-08": 200000, "2028-09": 200000, "2028-10": 200000, "2028-11": 200000, "2028-12": 200000, "2029-01": 200000, "2029-02": 200000, "2029-03": 200000, "2029-04": 200000, "2029-05": 200000, "2029-06": 200000, "2029-07": 200000, "2029-08": 200000, "2029-09": 200000, "2029-10": 200000, "2029-11": 200000, "2029-12": 200000, "2030-01": 100000, "2030-02": 100000, "2030-03": 100000, "2030-04": 100000, "2030-05": 100000, "2030-06": 100000, "2030-07": 100000, "2030-08": 100000, "2030-09": 100000, "2030-10": 100000, "2030-11": 100000, "2030-12": 100000, "2031-01": 20000, "2031-02": 20000, "2031-03": 20000, "2031-04": 20000, "2031-05": 20000, "2031-06": 20000, "2031-07": 20000, "2031-08": 20000, "2031-09": 20000, "2031-10": 20000, "2031-11": 20000, "2031-12": 20000, "2032-01": 20000, "2032-02": 20000, "2032-03": 20000, "2032-04": 20000, "2032-05": 20000, "2032-06": 20000, "2032-07": 20000, "2032-08": 20000, "2032-09": 20000, "2032-10": 20000, "2032-11": 20000, "2032-12": 20000, "2033-01": 20000, "2033-02": 20000, "2033-03": 20000, "2033-04": 20000, "2033-05": 20000, "2033-06": 20000, "2033-07": 20000, "2033-08": 20000, "2033-09": 20000, "2033-10": 20000, "2033-11": 20000, "2033-12": 20000, "2034-01": 20000, "2034-02": 20000, "2034-03": 20000, "2034-04": 20000, "2034-05": 20000, "2034-06": 20000, "2034-07": 20000, "2034-08": 20000, "2034-09": 20000, "2034-10": 20000, "2034-11": 20000, "2034-12": 20000, "2035-01": 20000, "2035-02": 20000, "2035-03": 20000, "2035-04": 20000, "2035-05": 20000, "2035-06": 20000, "2035-07": 20000, "2035-08": 20000, "2035-09": 20000, "2035-10": 20000, "2035-11": 20000, "2035-12": 20000}, "mirante": {"2028-06": 300000, "2028-07": 300000, "2028-08": 300000, "2028-09": 300000, "2028-10": 300000, "2028-11": 300000, "2028-12": 300000, "2029-01": 400000, "2029-02": 400000, "2029-03": 400000, "2029-04": 400000, "2029-05": 400000, "2029-06": 400000, "2029-07": 400000, "2029-08": 400000, "2029-09": 400000, "2029-10": 400000, "2029-11": 400000, "2029-12": 400000}, "taguaiRepasse": 0.25}};
  const ATE = 2055;
  // valores digitados nos arquivos M_ de 07/12/2026; a tela "Premissas do caixa" (orion-modelagem-premissas.js) grava versões novas
  const ml = (serie, k) => (A.mlValor ? A.mlValor(serie, k) : (PAR.ml[serie] || {})[k] || 0);
  A.PAR_ML = PAR.ml;
  const pad = (n) => String(n).padStart(2, '0');
  const proxMes = (k) => { const a = Number(k.slice(0, 4)), m = Number(k.slice(5, 7)); return m === 12 ? (a + 1) + '-01' : a + '-' + pad(m + 1); };
  const rotMes = (k) => ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][Number(k.slice(5, 7)) - 1] + '/' + k.slice(0, 4);
  /** Meses da simulação: do mês seguinte ao saldo inicial até dez/ATE. */
  const mesesDe = (k1) => { const out = []; for (let k = k1; k <= ATE + '-12'; k = proxMes(k)) out.push(k); return out; };

  Object.assign(A, {
    /** Impostos da carteira mês a mês: o do trimestre (regra da aba Impostos) repartido pela receita de cada mês. */
    impostosCarteiraMes(mensal) {
      const tri = {}, porTri = {};
      Object.keys(mensal).sort().forEach((k) => { const q = k.slice(0, 4) + '-' + Math.ceil(Number(k.slice(5, 7)) / 3); tri[q] = (tri[q] || 0) + mensal[k]; (porTri[q] || (porTri[q] = [])).push(k); });
      const anual = this.impostosCarteiraTri ? this.impostosCarteiraTri(mensal) : null;
      const out = {};
      Object.keys(porTri).forEach((q) => { const v = anual ? anual[q] || 0 : 0; porTri[q].forEach((k) => { out[k] = tri[q] > 0 ? v * mensal[k] / tri[q] : 0; }); });
      return out;
    },
    socios: null,
    /** % dos sócios de cada empresa, da Parametrização de parceiro do Integra (config partner_parametrizations):
     *  { emp: { ml: 0,5 | null, ellenco: 0,555 | null, socios: n } }. Sócio sem % e sozinho na empresa = 100%. */
    async carregarSocios() {
      if (this.socios) return;
      this.socios = { lendo: true };
      const out = {};
      try {
        const snap = window.DadosNucleo ? await window.DadosNucleo.lerConfig('partner_parametrizations') : null;
        const raw = snap && snap.exists() ? snap.data().list : null;
        const L = typeof raw === 'string' ? JSON.parse(raw) : Array.isArray(raw) ? raw : [];
        const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
        L.forEach((p) => {
          const emp = String(p.empresaId || p.companyId || ''); if (!emp) return;
          const soc = (p.socios || []).filter((x) => x && (x.nome || x.name) && x.papel !== 'terrenista');
          if (!soc.length) return;
          const pct = (re) => { const x = soc.find((y) => re.test(norm(y.nome || y.name))); if (!x) return null; const n = Number(x.sharePct); return n > 0 ? n / 100 : soc.length === 1 ? 1 : null; };
          out[emp] = { ml: pct(/^MOURA LEITE DESENVOLVIMENTO/), ellenco: pct(/^ELLENCO & MOURA LEITE/), socios: soc.length };
        });
      } catch (e) { out._erro = e.message || String(e); }
      try { if (window.OrionCaixaMinimo) await window.OrionCaixaMinimo.carregar(); } catch (e) { /* sem cadastro: arquivos M_ */ }
      this.socios = out;
      this.render();
    },
    /** Regra da empresa com o % da Moura Leite (ou da Ellenco, na Vercellino) vindo do Integra quando a parceria tem. */
    regraComSocios(P, emp) {
      if (!P) return P;
      const S = this.socios && emp ? this.socios[emp] : null;
      const Q = Object.assign({}, P, { fontePml: 'arquivo M_' });
      if (P.para && S && S.ellenco != null) { Q.para = { ELLENCO: S.ellenco }; Q.fontePml = 'Parametrização de parceiro'; }
      else if (!P.para && S && S.ml != null) { Q.pml = S.ml; Q.fontePml = 'Parametrização de parceiro'; }
      return Q;
    },
    ponte: null,
    /** Ponte entre o realizado e a projeção (21/12/2026, para a Modelagem não depender de planilha nova):
     *  - saldo inicial = saldo bancário do Sienge no fim do mês passado (todas as contas menos a "1-1", como a
     *    Disponibilidade do Balanço Patrimonial). Não usa o último mês fechado do DFC: com meses ainda abertos no
     *    Fechamento, o forecast desses meses ficava longe do saldo real (conferido em 21/12/2026: Terras de Itu
     *    −5,0 mi pelo forecast de ago–nov × +0,3 mi no Sienge em 30/11);
     *  - depois, o DFC gerencial do Integra mês a mês (forecast vigente ou orçamento) até o último ano que tem um deles;
     *  - daí em diante, a projeção (carteira, vendas novas, despesas do último ano do DFC corrigidas). */
    async carregarPonte(v) {
      if (this.ponte && (this.ponte.lendo || this.ponte.pronto)) return;
      const P = this.ponte = { lendo: true, passo: 'DFC gerencial do Integra' };
      const esperaAno = async (a) => {
        this.carregarIntegra(a);
        for (let i = 0; i < 900 && !(this.integra[a] && this.integra[a].pronto); i++) await new Promise((r) => setTimeout(r, 400));
        const I = this.integra[a];
        if (!I || !I.pronto) throw new Error(`o DFC gerencial de ${a} demorou demais`);
        if (I.erro) throw new Error(`DFC gerencial de ${a}: ${I.erro}`);
        return I;
      };
      try {
        const hj = new Date(), anoHoje = hj.getFullYear(), anos = [];
        const k0 = hj.getMonth() === 0 ? (anoHoje - 1) + '-12' : anoHoje + '-' + pad(hj.getMonth()); // fim do mês passado
        P.passo = `DFC gerencial de ${anoHoje}`; this.render();
        const I0 = await esperaAno(anoHoje);
        if (!I0.vazio) anos.push(anoHoje);
        for (let a = anoHoje + 1; !I0.vazio && a <= anoHoje + 5; a++) { P.passo = `DFC gerencial de ${a}`; this.render(); const I = await esperaAno(a); if (I.vazio) break; anos.push(a); }
        let anoBase = anos.length ? anos[anos.length - 1] : anoHoje - 1;
        if (!anos.length) { const Ib = await esperaAno(anoBase); if (Ib.vazio) throw new Error(`o DFC gerencial não tem orçamento nem forecast de ${anoHoje} nem de ${anoBase}`); }
        const ult = new Date(Number(k0.slice(0, 4)), Number(k0.slice(5, 7)), 0), data = ult.getFullYear() + '-' + pad(ult.getMonth() + 1) + '-' + pad(ult.getDate());
        P.passo = `saldo bancário no Sienge em ${data.split('-').reverse().join('/')}`; this.render();
        const S = window.SiengeApiService;
        if (!S || !S.getAccountBalances) throw new Error('a leitura de saldos do Sienge não carregou');
        const emps = [...new Set((v.entidades || []).map((e) => this.dados[e.chave] && this.empresaSienge(v, this.dados[e.chave])).filter(Boolean).map(String))];
        const saldo = {};
        await Promise.all(emps.map(async (e) => {
          try {
            const l = await S.getAccountBalances(data, { showLast: true, rethrow: true, companyId: e });
            saldo[e] = { v: Math.round((l || []).filter((b) => String(b.companyId) === e && String(b.accountNumber) !== '1-1').reduce((s2, b) => s2 + (Number(b.amount) || 0), 0) * 100) / 100 };
          } catch (err) { saldo[e] = { erro: err.message || String(err) }; }
        }));
        const falhou = emps.filter((e) => saldo[e].erro);
        if (falhou.length) throw new Error(`não foi possível ler o saldo bancário no Sienge da(s) empresa(s) ${falhou.join(', ')}: ${saldo[falhou[0]].erro}`);
        const kProj = anos.length ? (anos[anos.length - 1] + 1) + '-01' : proxMes(k0);
        this.ponte = { pronto: true, k0, k1: proxMes(k0), kProj, anos, anoBase, data, saldo };
      } catch (e) { this.ponte = { pronto: true, erro: e.message || String(e) }; }
      this.render();
    },
    /** O que falta ler para a simulação do caixa (dispara as leituras). [] = pronto; { erro } = não dá para simular. */
    faltaCaixa(v) {
      const faltaCart = !this.cart || this.cart.lendo || !this.cart.tx || (v.entidades || []).some((e) => { const dd = this.dados[e.chave], c = dd && this.empresaSienge(v, dd); return c && !this.cart.emp[c]; }); // empresa que ainda não teve a carteira lida (os arquivos carregam aos poucos)
      if (!this.ponte) setTimeout(() => this.carregarPonte(v), 0);
      if (!this.viab) setTimeout(() => this.carregarViab(), 0);
      if (faltaCart && !(this.cart && this.cart.lendo)) setTimeout(() => this.carregarCarteira(v), 0);
      if (!this.socios) setTimeout(() => this.carregarSocios(), 0);
      if (this.carregarPremissas && !this.prem) setTimeout(() => this.carregarPremissas(), 0);
      if (this.ponte && this.ponte.erro) return { erro: this.ponte.erro };
      if (this.prem && this.prem.erro) return { erro: 'premissas do caixa: ' + this.prem.erro };
      return [!this.socios || this.socios.lendo ? 'sócios da Parametrização de parceiro' : '', faltaCart ? (this.cart && this.cart.passo) || 'carteira no Sienge' : '', !this.ponte || !this.ponte.pronto ? (this.ponte && this.ponte.passo) || 'DFC gerencial do Integra' : '', !this.viab || !this.viab.pronto ? 'viabilidades' : '', this.carregarPremissas && (!this.prem || !this.prem.pronto) ? 'premissas do caixa' : ''].filter(Boolean);
    },
    /** Lê de novo o saldo do Sienge e o DFC gerencial (botão "Tentar de novo" / "Atualizar o ponto de partida"). */
    relerPonte() { this.ponte = null; if (this.integra) Object.keys(this.integra).forEach((a) => { if (this.integra[a] && this.integra[a].erro) delete this.integra[a]; }); this.render(); },
    /** Texto do ponto de partida e dos anos, para as telas. */
    textoPonte() {
      const P = this.ponte; if (!P || !P.pronto || P.erro) return '';
      const fimDfc = P.anos.length ? 'dez/' + P.anos[P.anos.length - 1] : '';
      return `Ponto de partida: saldo bancário do Sienge no fim do mês passado, ${P.data.split('-').reverse().join('/')} (todas as contas menos a "1-1"). ${fimDfc ? `De ${rotMes(P.k1)} a ${fimDfc}: variação de caixa do DFC gerencial do Integra (forecast vigente ou orçamento, já com os dividendos e aportes orçados).` : ''} De ${rotMes(P.kProj)} em diante: carteira, vendas novas das viabilidades e despesas de ${P.anoBase} corrigidas.`;
    },
    htmlCaixa(v, d) {
      const falta = this.faltaCaixa(v);
      if (falta.erro) return `<div class="mf-card mf-erro"><b>Não foi possível montar o caixa projetado:</b> ${this.esc(falta.erro)} <button type="button" class="btn btn-outline mf-btn" onclick="OrionModelagemApp.relerPonte()">Tentar de novo</button></div>`;
      if (falta.length) return `<div class="mf-card"><p><b>Montando o caixa projetado: ${falta.join(' · ')}…</b> Leva 1 a 3 minutos na primeira vez.</p></div>`;
      const R = this.simularCaixa(v);
      const anos = []; for (let a = Number(this.ponte.k1.slice(0, 4)); a <= 2045; a++) anos.push(String(a));
      const ents = (v.entidades || []).filter((e) => R[e.chave] && (!d || e.chave === d.chave));
      const soma = (o, a) => Object.keys(o).filter((k) => k.slice(0, 4) === a).reduce((s, k) => s + (o[k] || 0), 0);
      const blocos = ents.map((e) => {
        const X = R[e.chave], dd = this.dados[e.chave];
        const tr = (t, fn, cls, forte) => `<tr class="${forte ? 'mf-forte' : ''}"><td class="l" style="padding-left:16px">${t}</td>${anos.map((a) => { const x = fn(a); return `<td class="${cls ? cls(x, a) : x < 0 ? 'mf-neg' : ''}">${x == null ? '—' : this.fv(x)}</td>`; }).join('')}</tr>`;
        const L = (o) => (a) => soma(o, a);
        const tem = (o) => Object.values(o).some((x) => Math.abs(x) > 0.5);
        const difCls = (x, a) => (x != null && X.mSaldo(a) != null && Math.abs(x) > 10000 && Math.abs(x) > Math.abs(X.mSaldo(a)) * 0.05 ? 'mf-dif' : '');
        const menor = X.menor, neg = X.negativos;
        return `<tr class="mf-forte"><td class="l" colspan="${anos.length + 1}">${this.esc(dd.nome)}${X.emp ? ' <small>(Sienge ' + this.esc(X.emp) + ')</small>' : ''} · <small>${this.esc(X.regra)}</small> · <small>menor caixa ${this.fv(menor.v)} em ${menor.k.slice(5)}/${menor.k.slice(0, 4)} · ${neg} mês(es) negativo(s) até ${ATE}</small></td></tr>`
          + tr(`Saldo inicial (Sienge em ${this.ponte.data.split('-').reverse().join('/')})`, (a) => (a === this.ponte.k1.slice(0, 4) ? X.saldoIni : null))
          + tr('Carteira (parte da empresa) − impostos', L(X.cartLiq)) + tr('Vendas novas (viabilidades, líquido)', L(X.vn)) + tr(`Despesas da empresa (${this.ponte.anoBase} corrigidas)`, L(X.desp))
          + tr(`Geração de caixa antes de dividendos (${this.ponte.anos.length ? 'até dez/' + this.ponte.anos[this.ponte.anos.length - 1] + ': variação de caixa do DFC do Integra, já com os dividendos do orçamento' : 'projeção'})`, L(X.ger), null, true)
          + (tem(X.recebido) ? tr('(+) Dividendos e devoluções recebidos das investidas', L(X.recebido)) : '')
          + (tem(X.aporteML) ? tr('(−) Aportes pagos às investidas', L(X.aporteML)) : '')
          + (tem(X.outros) ? tr('(+) Investidas sem modelo e repasse do Taguaí', L(X.outros)) : '')
          + (tem(X.aporte) ? tr('(+) Aportes dos sócios', L(X.aporte)) : '')
          + (tem(X.distrib) ? tr('(−) Distribuído aos sócios (dividendos e devolução de aportes)', L(X.distrib)) : '')
          + (tem(X.pagos) ? tr('(−) Dividendos pagos à OCA, SOMA e PR&F', L(X.pagos)) : '')
          + tr('Integra: saldo final de caixa', (a) => X.saldo[a + '-12'], null, true) + tr('Modelo: saldo final de caixa', (a) => X.mSaldo(a))
          + tr('Diferença', (a) => (X.mSaldo(a) == null ? null : X.saldo[a + '-12'] - X.mSaldo(a)), difCls);
      }).join('');
      return `<div class="mf-card"><h3>Caixa projetado pelo Integra × modelo (com aportes e dividendos)</h3>
        <p>Mês a mês até ${ATE}, 100% de cada empresa. ${this.esc(this.textoPonte())} <button type="button" class="btn btn-outline mf-btn" onclick="OrionModelagemApp.relerPonte()">Atualizar o ponto de partida</button> Na projeção: carteira de recebíveis do Sienge (parte da empresa, sem o repasse ao parceiro) menos os impostos pela regra do modelo, fluxo das vendas novas (viabilidades do Integra) e despesas corrigidas pela taxa do modelo. A linha "Modelo" é a da planilha M_ carregada (foto), só para comparar. <b>Aportes e dividendos</b> nas regras das abas Dividendos e Aportes do modelo: caixa mínimo e reserva para os meses futuros sem receita; o excedente é distribuído e a Moura Leite recebe a parte dela (Vercellino → Ellenco → Moura Leite); na Moura Leite, os dividendos pagos à OCA, SOMA e PR&F e os das investidas sem modelo são os digitados no modelo. O caixa mínimo e a regra (dividendos ou aportes) vêm do cadastro Financeiro › Parametrização de parceiro › Caixa mínimo e dividendos (versão vigente em cada mês); enquanto não houver versão gravada, valem os arquivos M_ de 07/12/2026. O % da Moura Leite em cada empresa (e o da Ellenco na Vercellino) vem da Parametrização de parceiro do Integra quando a parceria tem a Moura Leite como sócia direta; sem isso, fica o % do arquivo M_ (a origem aparece ao lado de cada empresa). Valores em ${this.unid === 'mi' ? 'R$ milhões' : 'R$ mil'}; em amarelo, diferença acima de 5% e de R$ 10 mil. <b>Centro de custo do parceiro:</b> na consulta do extrato de clientes do Sienge (a que a Modelagem usa para a carteira), o título em aberto aparece com um centro de custo só e com a parcela inteira; o rateio cadastrado no Sienge não vem nela (aparece no recebimento e na consulta de contas a receber, que o Acompanhamento de empreendimentos usa) (ex.: 75% no 17701 e 25% no 17702 no Taguaí). Por isso, nas parcelas em aberto, a Modelagem aplica o mesmo rateio da parceria (Cadastros › Centros de custo: % ML de um centro e % terrenista do outro). Na tela do título no Sienge o rateio pode aparecer cadastrado.</p>
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Linha</th>${anos.map((a) => `<th>${a}</th>`).join('')}</tr></thead><tbody>${blocos}</tbody></table></div></div>`;
    },
    /** Simulação mensal de todas as empresas (Vercellino antes da Ellenco, as SPEs antes da Moura Leite). */
    simularCaixa(v) {
      const PO = this.ponte;
      if (!PO || !PO.pronto || PO.erro) throw new Error('O ponto de partida do caixa (saldo do Sienge e DFC gerencial) ainda não foi lido.');
      const ks = mesesDe(PO.k1), kProj = PO.kProj, anosDfc = {};
      PO.anos.forEach((a) => { anosDfc[a] = this.integra[a]; });
      const ents = (v.entidades || []).filter((e) => this.dados[e.chave]);
      const stem = (e) => String(e.arquivo || '').replace(/^M_|\.xlsx$/gi, '').toUpperCase();
      const porStem = {}; ents.forEach((e) => { porStem[stem(e)] = e; });
      const viabPorEnt = {};
      (this.viab.linhas || []).forEach((l) => { if (!l.ativo) return; const e = porStem[String(l.modelo).toUpperCase()]; const m = e && this.viabMeses(l); if (!m) return; const o = viabPorEnt[e.chave] || (viabPorEnt[e.chave] = {}); Object.entries(m).forEach(([k, x]) => { o[k] = (o[k] || 0) + x.fl; }); });
      const R = {}, recebe = {}, aportaML = {}, taguaiRep = {};
      const ordem = ents.slice().sort((a, b) => { const p = (e) => (stem(e) === 'VERCELLINO' ? 0 : stem(e) === 'ELLENCO' ? 1 : stem(e) === 'MOURA_LEITE' ? 3 : 2); return p(a) - p(b); });
      ordem.forEach((e) => {
        const dd = this.dados[e.chave], s = stem(e), ehML = s === 'MOURA_LEITE';
        const emp = this.empresaSienge(v, dd);
        const P = this.regraComSocios(PAR.div[s] || null, emp);
        const corr = Number((dd.params || {})['Correcao anual das despesas (2028 em diante)']); const tx0 = Number.isFinite(corr) && corr > 0 && corr < 1 ? corr : 0.05;
        const tx = this.corrDespesas ? this.corrDespesas(tx0) : tx0;
        // anos da ponte: variação de caixa do DFC do Integra (linha 12), com os dividendos e aportes do orçamento, como o modelo
        const gAno = {}; PO.anos.forEach((a) => { const o = emp && anosDfc[a].porEmp ? anosDfc[a].porEmp[emp] : null; gAno[a] = o ? this.somaIntegraM(o, '12') : new Array(12).fill(0); });
        const IB = this.integra[PO.anoBase], oB = emp && IB && IB.porEmp ? IB.porEmp[emp] : null;
        const despB = oB ? (this.somaIntegra(oB, '05') - this.somaIntegra(oB, '05.01') - this.somaIntegra(oB, '05.02')) / 100 : 0;
        const E = emp ? this.cart.emp[emp] : null;
        const spe = {}, rep = {};
        if (E && E.p) Object.entries(E.p.mensal).forEach(([k, x]) => { spe[k] = x.spe; rep[k] = (x.face + x.cor) - x.spe; });
        const imp = this.impostosCarteiraMes(spe);
        if (s === 'TAGUAI') Object.keys(rep).forEach((k) => { taguaiRep[k] = rep[k]; });
        const vn = viabPorEnt[e.chave] || {};
        const X = { emp, saldoIni: emp && PO.saldo[emp] ? PO.saldo[emp].v : 0, cartLiq: {}, cart: {}, imp: {}, vn: {}, desp: {}, ger: {}, recebido: {}, aporteML: {}, outros: {}, aporte: {}, distrib: {}, pagos: {}, saldo: {}, menor: { v: Infinity, k: '' }, negativos: 0 };
        // fluxo antes de aportes e distribuições
        const f = {};
        ks.forEach((k) => {
          const a = Number(k.slice(0, 4)), m = Number(k.slice(5, 7));
          if (k < kProj) { X.ger[k] = gAno[a] ? gAno[a][m - 1] : 0; }
          else {
            X.cart[k] = spe[k] || 0; X.imp[k] = -(imp[k] || 0); X.cartLiq[k] = (spe[k] || 0) - (imp[k] || 0); X.vn[k] = vn[k] || 0; X.desp[k] = despB * Math.pow(1 + tx, a - PO.anoBase) / 12;
            X.ger[k] = X.cartLiq[k] + X.vn[k] + X.desp[k];
          }
          X.recebido[k] = recebe[e.chave] ? recebe[e.chave][k] || 0 : 0;
          X.aporteML[k] = ehML ? -(aportaML[k] || 0) : 0;
          X.outros[k] = ehML && k >= kProj ? ml('ypes', k) + ml('mirante', k) + (taguaiRep[k] || 0) * (this.taguaiRepasse ? this.taguaiRepasse(k) : PAR.ml.taguaiRepasse) : 0;
          X.pagos[k] = ehML && k >= kProj ? -(ml('oca', k) + 2 * ml('soma', k)) : 0;
          f[k] = X.ger[k] + X.recebido[k] + X.aporteML[k] + X.outros[k] + X.pagos[k];
        });
        // reserva para meses futuros sem receita (aba Dividendos/Aportes): soma dos déficits seguintes
        const res = {}; let nx = 0;
        for (let i = ks.length - 1; i >= 0; i--) { res[ks[i]] = nx; nx = Math.max(0, nx - f[ks[i]]); }
        const mSaldo = (() => { const q = dd.anual && dd.anual.dfc; const l = q && q.linhas.find((x) => /^Saldo final de caixa/.test(x.n)); return (a) => { const i = q ? q.anos.indexOf(Number(a)) : -1; return l && i >= 0 ? l.v[i] || 0 : null; }; })();
        let c = X.saldoIni, ccSocios = 0;
        const desde = (P && P.desde && P.desde > kProj) ? P.desde : kProj; // nos anos do DFC do Integra valem os dividendos e aportes do orçamento
        ks.forEach((k) => {
          c += f[k];
          let ap = 0, dist = 0;
          // regra do mês: cadastro "Caixa mínimo e dividendos" do Integra (versão vigente no mês); sem cadastro, a dos arquivos M_
          const Rk = P && !ehML && emp && window.OrionCaixaMinimo && window.OrionCaixaMinimo.temVersao() ? window.OrionCaixaMinimo.regraEm(emp, k) : null;
          const Pk = Rk ? Object.assign({}, P, Rk) : P;
          const desdeK = Rk ? (Rk.desde > kProj ? Rk.desde : kProj) : desde;
          if (Pk && !ehML && k >= desdeK) {
            const min = Pk.minDepois && k >= Pk.minDepois.desde ? Pk.minDepois.v : Pk.min;
            if (Pk.tipo === 'aporte' && c < min - 0.005) { ap = min - c; c += ap; ccSocios += ap; }
            const exc = Math.max(0, c - min - res[k]);
            if (exc > 0) { dist = exc; c -= exc; const dev = Math.min(exc, ccSocios); ccSocios -= dev; }
          }
          X.aporte[k] = ap; X.distrib[k] = -dist;
          if (P) {
            const destinos = P.para || { MOURA_LEITE: P.pml };
            Object.entries(destinos).forEach(([ds, pp]) => { const de = porStem[ds]; if (!de || !pp) return; const o = recebe[de.chave] || (recebe[de.chave] = {}); o[k] = (o[k] || 0) + dist * pp; });
            if (ap && P.pml) aportaML[k] = (aportaML[k] || 0) + ap * P.pml;
          }
          X.saldo[k] = c;
          if (c < X.menor.v) X.menor = { v: c, k };
          if (c < -0.5) X.negativos += 1;
        });
        X.mSaldo = mSaldo;
        X.dest = P && !ehML ? P.para || { MOURA_LEITE: P.pml } : {}; // quem recebe o resultado desta empresa (equivalência na DRE)
        X.regra = ehML ? 'recebe das investidas e paga OCA, SOMA e PR&F' : P ? `${P.tipo === 'aporte' ? 'aportes e dividendos' : 'dividendos'} a partir de ${(P.desde > kProj ? P.desde : kProj).slice(5)}/${(P.desde > kProj ? P.desde : kProj).slice(0, 4)}, caixa mínimo R$ ${Math.round(P.min).toLocaleString('pt-BR')}${P.para ? ', distribui para a Ellenco (' + (P.para.ELLENCO * 100).toLocaleString('pt-BR', { maximumFractionDigits: 3 }) + '%)' : ', Moura Leite ' + (P.pml * 100).toLocaleString('pt-BR', { maximumFractionDigits: 3 }) + '%'} (${P.fontePml})` : 'sem regra de dividendos no modelo';
        { const Rh = P && !ehML && emp && window.OrionCaixaMinimo && window.OrionCaixaMinimo.temVersao() ? window.OrionCaixaMinimo.regraEm(emp, kProj) : null; if (Rh) X.regra = `${Rh.tipo === 'aporte' ? 'aportes e dividendos' : 'dividendos'} a partir de ${Rh.desde.slice(5)}/${Rh.desde.slice(0, 4)}, caixa mínimo R$ ${Math.round(Rh.min).toLocaleString('pt-BR')} (cadastro do Integra: ${Rh.versao})${P.para ? ', distribui para a Ellenco (' + (P.para.ELLENCO * 100).toLocaleString('pt-BR', { maximumFractionDigits: 3 }) + '%)' : ', Moura Leite ' + (P.pml * 100).toLocaleString('pt-BR', { maximumFractionDigits: 3 }) + '%'} (${P.fontePml})`; }
        R[e.chave] = X;
      });
      return R;
    }
  });
  /** 08/12/2026: % da Moura Leite em cada empresa (código do Sienge), para outras telas (Book de resultados).
   *  Mesma origem do Caixa projetado: Parametrização de parceiro (sócia direta) e, sem ela, os arquivos M_.
   *  Vercellino: % da Ellenco na Vercellino × % da Moura Leite na Ellenco. Empresa 1 = 100%. Sem regra: null. */
  const EMP_STEM = { '6': 'ARACARI', '12': 'ELLENCO', '5': 'MLES', '32': 'NOVO_HORIZONTE', '17': 'PARQUE_CIDADE_II', '14': 'PIRAPITINGUI', '28': 'RAMOS', '36': 'TAGUAI', '4': 'TERRAS_DE_ITU', '13': 'VERCELLINO' };
  window.OrionModelagemEmp = {
    async carregar() { if (!A.socios || A.socios.lendo) { try { await A.carregarSocios(); } catch (e) { /* arquivos M_ */ } } },
    pml(emp) {
      const e = String(emp == null ? '' : emp);
      if (e === '1') return { p: 1, fonte: 'Moura Leite' };
      const st = EMP_STEM[e], P = st ? A.regraComSocios(PAR.div[st] || null, e) : null;
      if (!P) return null;
      if (P.para && P.para.ELLENCO != null) { const el = this.pml('12'); return el ? { p: P.para.ELLENCO * el.p, fonte: 'Ellenco ' + (P.para.ELLENCO * 100).toLocaleString('pt-BR', { maximumFractionDigits: 3 }) + '% × Moura Leite na Ellenco (' + P.fontePml + ')' } : null; }
      return P.pml != null ? { p: P.pml, fonte: P.fontePml } : null;
    }
  };
})();
