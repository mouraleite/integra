/* Ficha do Land Bank: avaliação igual à fórmula da BASE do PAINEL_LANDBANK e campos da ficha a partir do motor.
 * Só dados FICTÍCIOS (o repositório é público). */
const test = require("node:test");
const assert = require("node:assert");
const V = require("../../js/orcamento/orion-viabilidade-calc.js");
const LB = require("../../js/orcamento/orion-landbank-calc.js");

test("pontos e avaliação como na planilha (vermelho 2, amarelo 1)", () => {
  const c = LB.CRITERIOS_PADRAO;
  assert.strictEqual(LB.pontosDe(19.9, c.tir), 2);
  assert.strictEqual(LB.pontosDe(20, c.tir), 1);
  assert.strictEqual(LB.pontosDe(25, c.tir), 0);
  assert.strictEqual(LB.pontosDe(61, c.payback), 2);
  assert.strictEqual(LB.pontosDe(60, c.payback), 1);
  assert.strictEqual(LB.pontosDe(36, c.payback), 0);
  assert.strictEqual(LB.pontosDe(null, c.payback), 0);
  const a = LB.avaliar({ tir: 16, lucro_vgv: 35, exposicao_vgv: 30, payback: 48 });
  assert.strictEqual(a.pontos, 5);
  assert.strictEqual(a.avaliacao, "Ruim");
  assert.strictEqual(a.alertas, "TIR 16%; Exposição 30% do VGV; Payback 48 m");
  const b = LB.avaliar({ tir: 41, lucro_vgv: 52, exposicao_vgv: 14, payback: 32 });
  assert.strictEqual(b.avaliacao, "Bom");
  assert.strictEqual(b.alertas, "");
  const d = LB.avaliar({ tir: 26, lucro_vgv: 24, exposicao_vgv: 11, payback: 30 });
  assert.strictEqual(d.avaliacao, "Bom");
  assert.strictEqual(LB.avaliar({ tir: 26, lucro_vgv: 24, exposicao_vgv: 11, payback: 30 }, { pontos_atencao: 1 }).avaliacao, "Atenção");
});

test("critérios cadastrados substituem só o que foi informado", () => {
  const c = LB.criterios({ tir: { vermelho: 15 }, pontos_ruim: 5 });
  assert.strictEqual(c.tir.vermelho, 15);
  assert.strictEqual(c.tir.amarelo, 25);
  assert.strictEqual(c.pontos_ruim, 5);
  assert.strictEqual(c.pontos_atencao, 2);
});

test("meses e datas", () => {
  assert.strictEqual(LB.somaMeses("2025-08-01", 54), "2030-02");
  assert.strictEqual(LB.difMeses("2027-08-01", "2030-02"), 30);
});

function faseFicticia(rateio) {
  return {
    physical_data: { tipo_projeto: "Fechado", codigo_projeto: "99999", qtde_lotes_residenciais: 100, qtde_lotes_comerciais: 0, area_lotes_residenciais: 20000, area_lotes_comerciais: 0 },
    dates: { data_base_fluxo: "2026-01-01", data_lancamento: "2026-04-01", data_inicio_obras: "2026-03-01", data_registro: "2026-02-10" },
    exchanges: Object.assign({ modalidade: "", perc_parceria_terrenista: 40, perc_parceria_investidor: 0, perc_parceria_empreendedor: 60 }, rateio ? { rateios_config_json: rateio } : {}),
    revenue: { vgv_total: 10000000, sistema_amortizacao: "Sem Juros", condicoes_pagamento_json: [{ nome: "Plano", condicoes: [{ nome: "A VISTA", perc: 100, aplica_juros: false, aplica_correcao: false, curve_json: { meses: [50, 50], mes_inicio: 1 } }] }], velocidade_vendas_json: { meses: [50, 50], mes_inicio: 4 } },
    construction: { custo_obras: 3000000, custo_obras_tipo: "R$", custo_projetos: 0, aquisicao_area: 0, adm_obras: 0, curva_obras_json: { meses: [25, 25, 25, 25], mes_inicio: 3 } },
    expenses: { marketing_valor: 200000, marketing_tipo: "R$", comercial_valor: 0, comercial_tipo: "R$", adm_valor: 0, adm_tipo: "R$", comissao_corretagem_valor: 5, comissao_modo: "retida", curva_marketing_json: { meses: [100], mes_inicio: 2 } },
    taxes: { regime_tributario: "Personalizado", aliquota_total: 7.04, aliquota_pis: 0.65, aliquota_cofins: 3, aliquota_irpj: 3.39, aliquota_csll: 0, aliquota_outros: 0, composicao_propria: true, incidencia_sobre: "Recebimento total" },
    funding: { tipo_funding: "Nenhum" }
  };
}

test("ficha: campos do 100% e visão dos sócios só com rateio", () => {
  const sem = faseFicticia(null);
  const r1 = V.calcular(Object.assign({ viability: { taxa_desconto_vpl: 12 } }, sem), null, {});
  const f1 = LB.ficha({}, sem, r1, V, null);
  assert.strictEqual(f1.lotes, 100);
  assert.strictEqual(f1.valor_m2, 500);
  assert.strictEqual(f1.ticket_medio, 100000);
  assert.strictEqual(f1.vgv_liquido, 9500000);
  assert.strictEqual(f1.vgv_liquido_ml, 5700000);
  assert.strictEqual(f1.custo_obra, 3000000);
  assert.strictEqual(f1.obra_vgv, 30);
  assert.strictEqual(f1.rateio, false);
  assert.strictEqual(f1.socios, null);
  assert.strictEqual(f1.avaliacao, null);

  const com = faseFicticia({ marketing: true });
  const r2 = V.calcular(Object.assign({ viability: { taxa_desconto_vpl: 12 } }, com), null, {});
  const f2 = LB.ficha({}, com, r2, V, null);
  assert.ok(f2.socios);
  // receitas (já sem a comissão retida) e impostos na parte do empreendedor (60%); marketing rateado; obra 100% do empreendedor
  const rec = r2.monthly_cashflow.reduce((s, m) => s + m.Receitas, 0);
  assert.ok(Math.abs(f2.socios.receita_bruta - rec * 0.6) < 0.01);
  assert.ok(Math.abs(f2.socios.receita_liquida - rec * 0.6 * (1 - 0.0365)) < 0.01);
  assert.ok(Math.abs(f2.socios.irpj_csll + rec * 0.6 * 0.0339) < 0.01);
  assert.ok(Math.abs(f2.socios.custos + 3000000) < 0.01);
  assert.ok(Math.abs(f2.socios.despesas + 200000 * 0.6) < 0.01);
  assert.ok(f2.avaliacao && ["Bom", "Atenção", "Ruim"].indexOf(f2.avaliacao.avaliacao) >= 0);
});

test("composição própria da alíquota só abre a DRE: o total de impostos não muda", () => {
  const a = faseFicticia(null);
  const b = faseFicticia(null); b.taxes = { regime_tributario: "RET", aliquota_total: 7.04, incidencia_sobre: "Recebimento total" };
  const ra = V.calcular(Object.assign({ viability: {} }, a), null, {}), rb = V.calcular(Object.assign({ viability: {} }, b), null, {});
  assert.ok(Math.abs(ra.indicators.lucro_liquido - rb.indicators.lucro_liquido) < 0.01);
  const pis = ra.monthly_cashflow.reduce((s, m) => s + m.Impostos_PIS, 0), tot = ra.monthly_cashflow.reduce((s, m) => s + m.Impostos, 0);
  assert.ok(Math.abs(pis / tot - 0.65 / 7.04) < 1e-9);
});

test("repasse ao proprietário só com caixa positivo: lucro igual, parte paga igual, nunca acima do saldo do empreendimento", () => {
  const base = faseFicticia({ marketing: true });
  const com = faseFicticia({ marketing: true, repasse_apos_payback: true });
  const ra = V.calcular(Object.assign({ viability: {} }, base), null, {}), rb = V.calcular(Object.assign({ viability: {} }, com), null, {});
  assert.ok(Math.abs(ra.indicators_empreendedor.lucro_liquido - rb.indicators_empreendedor.lucro_liquido) < 0.01);
  const parteA = ra.monthly_cashflow.reduce((s, m, i) => s + m.Fluxo_de_Caixa - ra.monthly_cashflow_empreendedor[i].Fluxo_de_Caixa, 0);
  const pagoB = rb.monthly_cashflow_empreendedor.reduce((s, m) => s + m.Repasse_Parceiro, 0);
  assert.ok(Math.abs(parteA - pagoB) < 0.01);
  let proj = 0, pago = 0;
  rb.monthly_cashflow.forEach((m, i) => { proj += m.Fluxo_de_Caixa; pago += rb.monthly_cashflow_empreendedor[i].Repasse_Parceiro; assert.ok(pago <= Math.max(0, proj) + 0.01); });
  assert.ok(Math.abs(rb.indicators_empreendedor.exposicao_maxima - rb.indicators.exposicao_maxima) < 0.01);
});

test("VPL como no Excel: desconta também o 1º mês (opção da viabilidade)", () => {
  const f = faseFicticia(null);
  const a = V.calcular(Object.assign({ viability: { taxa_desconto_vpl: 12 } }, f), null, {});
  const b = V.calcular(Object.assign({ viability: { taxa_desconto_vpl: 12, vpl_desconta_mes1: true } }, f), null, {});
  const tm = Math.pow(1.12, 1 / 12) - 1;
  assert.ok(Math.abs(b.indicators.vpl - a.indicators.vpl / (1 + tm)) < 0.01);
  assert.strictEqual(b.indicators.tir_aa, a.indicators.tir_aa);
});
