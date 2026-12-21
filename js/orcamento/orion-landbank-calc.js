/* Órion (transição) › Ficha do Land Bank — os mesmos campos e a mesma avaliação da aba FICHA do PAINEL_LANDBANK
 * (Controladoria), calculados a partir da viabilidade gravada no Integra. Nada é estimado:
 *  - operacionais e financeiros vêm dos dados da viabilidade e do motor (orion-viabilidade-calc.js), empreendimento 100%;
 *    "part_ml" é a participação do empreendedor (aba Permutas); a fatia só da ML dentro dele depende da abertura de parceiros;
 *  - a DRE, a TIR, o VPL e o payback "dos sócios" vêm da visão Empreendedor do motor e só aparecem quando o rateio
 *    da viabilidade foi configurado (aba Permutas); sem ele a ficha mostra "rateio não configurado";
 *  - pontos de atenção, avaliação e alertas seguem os critérios cadastrados (Premissas da viabilidade › Critérios
 *    de avaliação), que começam com os valores da aba CRITÉRIOS da planilha.
 * Roda no navegador (window.OrionLandbankCalc) e no node (testes). */
(function (raiz, fabrica) {
  const api = fabrica();
  if (typeof module === "object" && module.exports) module.exports = api;
  else raiz.OrionLandbankCalc = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /** Valores da aba CRITÉRIOS do 26_11_26_PAINEL_LANDBANK_v3 (percentuais em %, payback em meses após o lançamento). */
  const CRITERIOS_PADRAO = {
    tir: { rotulo: "TIR anual (sócios)", sentido: "menor", vermelho: 20, amarelo: 25 },
    lucro_vgv: { rotulo: "Lucro líquido / VGV bruto (sócios)", sentido: "menor", vermelho: 20, amarelo: 30 },
    exposicao_vgv: { rotulo: "Exposição máxima de caixa / VGV bruto", sentido: "maior", vermelho: 25, amarelo: 17 },
    payback: { rotulo: "Payback (meses após o lançamento)", sentido: "maior", vermelho: 60, amarelo: 36 },
    pontos_ruim: 4,
    pontos_atencao: 2
  };

  function jsonDe(v) { if (typeof v !== "string") return v; try { return JSON.parse(v); } catch (e) { return null; } }
  const num = (v) => (v == null || v === "" || isNaN(Number(v)) ? 0 : Number(v));
  function ym(s) { const m = /^(\d{4})-(\d{2})/.exec(String(s || "")); return m ? { a: Number(m[1]), m: Number(m[2]) } : null; }
  function somaMeses(s, n) { const p = ym(s); if (!p) return ""; const t = p.a * 12 + (p.m - 1) + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`; }
  function difMeses(de, ate) { const a = ym(de), b = ym(ate); return a && b ? (b.a - a.a) * 12 + (b.m - a.m) : null; }

  function rateioConfigurado(fase) {
    const r = jsonDe(((fase || {}).exchanges || {}).rateios_config_json);
    return !!(r && typeof r === "object" && !Array.isArray(r) && Object.keys(r).length);
  }

  function criterios(c) {
    const p = JSON.parse(JSON.stringify(CRITERIOS_PADRAO));
    if (!c || typeof c !== "object") return p;
    ["tir", "lucro_vgv", "exposicao_vgv", "payback"].forEach((k) => {
      if (c[k]) ["vermelho", "amarelo"].forEach((x) => { if (c[k][x] != null && c[k][x] !== "" && !isNaN(Number(c[k][x]))) p[k][x] = Number(c[k][x]); });
    });
    ["pontos_ruim", "pontos_atencao"].forEach((k) => { if (c[k] != null && c[k] !== "" && !isNaN(Number(c[k]))) p[k] = Number(c[k]); });
    return p;
  }

  /** Pontos de um indicador como na planilha: 2 no vermelho, 1 no amarelo, 0 fora. Sem valor: 0 (a planilha também zera). */
  function pontosDe(valor, c) {
    if (valor == null || !isFinite(valor)) return 0;
    if (c.sentido === "menor") return valor < c.vermelho ? 2 : valor < c.amarelo ? 1 : 0;
    return valor > c.vermelho ? 2 : valor > c.amarelo ? 1 : 0;
  }

  /** Mesma regra e mesmo texto de ALERTAS da BASE do painel. Valores em % (TIR, lucro/VGV, exposição/VGV) e meses. */
  function avaliar(ind, crit) {
    const c = criterios(crit);
    const pts = { tir: pontosDe(ind.tir, c.tir), lucro_vgv: pontosDe(ind.lucro_vgv, c.lucro_vgv), exposicao_vgv: pontosDe(ind.exposicao_vgv, c.exposicao_vgv), payback: pontosDe(ind.payback, c.payback) };
    const pontos = pts.tir + pts.lucro_vgv + pts.exposicao_vgv + pts.payback;
    const avaliacao = pontos >= c.pontos_ruim ? "Ruim" : pontos >= c.pontos_atencao ? "Atenção" : "Bom";
    const pc = (v) => `${Math.round(v)}%`;
    const al = [];
    if (pts.tir > 0) al.push(`TIR ${pc(ind.tir)}`);
    if (pts.lucro_vgv > 0) al.push(`Lucro/VGV ${pc(ind.lucro_vgv)}`);
    if (pts.exposicao_vgv > 0) al.push(`Exposição ${pc(ind.exposicao_vgv)} do VGV`);
    if (pts.payback > 0) al.push(`Payback ${ind.payback} m`);
    return { pontos, por_indicador: pts, avaliacao, alertas: al.join("; ") };
  }

  /** DRE resumida (mesmas linhas da FICHA) a partir do fluxo mensal do motor. */
  function dreResumo(V, fluxo) {
    const L = {}; V.dre(fluxo).forEach((l) => { L[l.nome] = l.valor; });
    const rl = L["Receita líquida"] || 0, ll = L["Lucro líquido"] || 0;
    return { receita_bruta: L["Receita bruta"] || 0, receita_liquida: rl, custos: L["Custo"] || 0, margem_bruta: L["Margem bruta"] || 0,
      despesas: (L["Despesas operacionais"] || 0) + (L["Funding (juros e estruturação)"] || 0), lucro_operacional: L["Lucro operacional"] || 0,
      irpj_csll: L["IRPJ / CSLL"] || 0, lucro_liquido: ll, margem_liquida: rl ? (ll / rl) * 100 : null };
  }

  /**
   * Ficha de uma viabilidade (primeira fase, ou a soma das fases quando houver mais de uma no motor da tela).
   * doc: documento de orion_viabilidades com `fases` já lidas; r: resultado de V.calcular da fase; V: OrionViabilidadeCalc.
   */
  function ficha(doc, fase, r, V, crit) {
    const pd = (fase && fase.physical_data) || {}, dt = (fase && fase.dates) || {}, rev = (fase && fase.revenue) || {}, ex = (fase && fase.expenses) || {}, xc = (fase && fase.exchanges) || {};
    const ind = (r && r.indicators) || {};
    const lotes = num(pd.qtde_lotes_residenciais) + num(pd.qtde_lotes_comerciais) + num(pd.qtde_lotes_mistos);
    const area = num(pd.area_lotes_residenciais) + num(pd.area_lotes_comerciais) + num(pd.area_lotes_mistos);
    const vgvBruto = num(rev.vgv_total);
    const comissao = vgvBruto * (num(ex.comissao_corretagem_valor) / 100);
    const vgvLiq = vgvBruto - comissao;
    const partMl = xc.perc_parceria_empreendedor == null || xc.perc_parceria_empreendedor === "" ? null : num(xc.perc_parceria_empreendedor);
    const custoObra = num(ind.dre_obras_infraestrutura);
    const mes1 = dt.data_base_fluxo || "";
    const lanc = dt.data_lancamento || "";
    const f = {
      tipologia: pd.tipo_projeto || "", codigo: pd.codigo_projeto || "", lotes, area_vendavel: area,
      valor_m2: area ? vgvBruto / area : null, ticket_medio: lotes ? vgvBruto / lotes : null,
      registro: dt.data_registro || "", inicio_obras: dt.data_inicio_obras || "", lancamento: lanc, ano_lancamento: ym(lanc) ? ym(lanc).a : null,
      vgv_bruto: vgvBruto, vgv_liquido: vgvLiq, part_ml: partMl, vgv_liquido_ml: partMl == null ? null : vgvLiq * (partMl / 100),
      custo_obra: custoObra, obra_vgv: vgvBruto ? (custoObra / vgvBruto) * 100 : null,
      exposicao: ind.exposicao_maxima != null ? ind.exposicao_maxima : null,
      exposicao_vgv: vgvBruto && ind.exposicao_maxima != null ? (Math.abs(ind.exposicao_maxima) / vgvBruto) * 100 : null,
      empreendimento: { lucro_liquido: ind.lucro_liquido, tir: ind.tir_aa, mtir: ind.mtir_aa, vpl: ind.vpl, payback: ind.payback },
      rateio: rateioConfigurado(fase), socios: null, avaliacao: null
    };
    if (f.rateio && r && r.monthly_cashflow_empreendedor) {
      const ie = r.indicators_empreendedor || {};
      const dre = dreResumo(V, r.monthly_cashflow_empreendedor);
      const dataPb = ie.payback && mes1 ? somaMeses(mes1, ie.payback - 1) : "";
      f.socios = Object.assign(dre, { tir: ie.tir_aa, vpl: ie.vpl, data_payback: dataPb, payback_meses: ie.payback || null, payback_apos_lancamento: dataPb && lanc ? difMeses(lanc, dataPb) : null,
        vpl_vgv: vgvBruto && ie.vpl != null ? (ie.vpl / vgvBruto) * 100 : null, lucro_vgv: vgvBruto ? (dre.lucro_liquido / vgvBruto) * 100 : null });
      f.avaliacao = avaliar({ tir: ie.tir_aa, lucro_vgv: f.socios.lucro_vgv, exposicao_vgv: f.exposicao_vgv, payback: f.socios.payback_apos_lancamento }, crit);
    }
    return f;
  }

  return { CRITERIOS_PADRAO, criterios, pontosDe, avaliar, ficha, dreResumo, rateioConfigurado, somaMeses, difMeses };
});
