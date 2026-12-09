/* Acompanhamento de empreendimentos: o Integra tem de dar o mesmo resultado que o Órion.
 * acompanhamento-ficticio/casos.json foi gerado rodando o tracking.py do Órion (_calc_actuals_for_cc e
 * _calculate_financial_indicators, sem alteração) sobre dados FICTÍCIOS: vendas, distratos, realizado, a realizar,
 * estoque com projeção e tributos do Lucro Presumido, regras de parceria (empreendedor e parceiro). */
const test = require("node:test");
const assert = require("node:assert");
const A = require("../../js/orcamento/orion-acompanhamento-calc.js");
const casos = require("./acompanhamento-ficticio/casos.json");

const perto = (a, b, onde) => {
  if ((b === null || b === undefined) && a === 0 && /payback/.test(onde)) return;
  if (b === null || b === undefined) return assert.ok(a === null || a === undefined, `${onde}: Integra ${a} x Órion ${b}`);
  if (typeof b === "string") return assert.strictEqual(a, b, onde);
  const tol = Math.max(0.01, Math.abs(b) * 1e-7);
  assert.ok(Math.abs(a - b) <= tol, `${onde}: Integra ${a} x Órion ${b}`);
};

test("acompanhamento: DRE, fluxo por ano, indicadores, velocidade e planos iguais ao Órion", () => {
  assert.ok(casos.length >= 3);
  casos.forEach((c, n) => {
    const g = c.gabarito;
    const r = A.calcularCentro(c.entrada);
    // única diferença de propósito: sem caixa negativo o Órion dava payback 1; o Integra marca "sem exposição" (payback 0)
    if (r.sem_exposicao) { assert.strictEqual(g.exposicao_maxima, 0, `caso ${n} sem exposição`); g.payback = 0; g.indicadores_lista.payback = null; }
    ["vgv_vendido", "distratos", "recebimentos", "saidas_totais", "vgv_estoque", "estoque_area", "estoque_unidades", "preco_medio", "lucro_operacional", "lucro_liq_operacional", "receita_bruta",
      "tir_anual", "tir_mensal", "mtir_anual", "mtir_mensal", "payback", "periodo_exposicao", "vida", "exposicao_maxima", "rent_inv", "total_units", "total_sold", "total_returned", "total_balance"].forEach((k) => perto(r[k], g[k], `caso ${n} ${k}`));
    assert.deepStrictEqual(r.dre.map((x) => x.item), g.dre.map((x) => x.item));
    g.dre.forEach((x, i) => perto(r.dre[i].valor, x.valor, `caso ${n} DRE ${x.item}`));
    assert.deepStrictEqual(r.fluxo_caixa.map((x) => [x.Ano, x.is_forecast]), g.fluxo_caixa.map((x) => [x.Ano, x.is_forecast]));
    g.fluxo_caixa.forEach((x, i) => Object.keys(x).filter((k) => typeof x[k] === "number").forEach((k) => perto(r.fluxo_caixa[i][k], x[k], `caso ${n} fluxo ${x.Ano} ${k}`)));
    assert.deepStrictEqual(Object.keys(r.final_cf_dict).sort(), Object.keys(g.final_cf_dict).sort());
    Object.keys(g.final_cf_dict).forEach((k) => perto(r.final_cf_dict[k], g.final_cf_dict[k], `caso ${n} mês ${k}`));
    assert.deepStrictEqual(r.velocidade_vendas, g.velocidade_vendas, `caso ${n} velocidade`);
    assert.deepStrictEqual(r.planos_vendas.curto_longo.map((x) => [x.name, x.value]), g.planos.curto_longo.map((x) => [x.name, x.value]));
    assert.deepStrictEqual(r.planos_vendas.distribuicao, g.planos.distribuicao);
    const li = A.indicadores(r.final_cf_dict, 0.15, "newton");
    ["tir_anual", "mtir_anual", "payback", "exposicao_maxima", "periodo_exposicao", "vida"].forEach((k) => perto(li[k], g.indicadores_lista[k], `caso ${n} lista ${k}`));
  });
});

test("acompanhamento: nome da obra, mesma obra e faixas de parcelas como no Órion", () => {
  assert.deepStrictEqual(A.nomeProjeto("BOTUCATU - LIVIA - PARCERIA ALEXANDRE"), { cidade: "BOTUCATU", produto: "LIVIA ALEXANDRE" }); // igual ao Órion: tira " - PARCERIA" do meio do nome
  assert.deepStrictEqual(A.nomeProjeto("TATUÍ - RESERVA DOS RAMOS - MLDU"), { cidade: "TATUÍ", produto: "RESERVA DOS RAMOS" });
  assert.ok(A.mesmaObra("LIVIA", "LIVIA - OBRAS"));
  assert.ok(!A.mesmaObra("LIVIA I", "LIVIA II"));
  assert.deepStrictEqual([1, 6, 7, 48, 49, 180, 240].map(A.faixaParcelas), ["Até 6X", "Até 6X", "Até 12x", "Até 48x", "Até 60x", "Até 180x", "Até 180x"]);
});

test("DFC de empreendimentos: grupos da visão, pais, fórmulas do Órion e conferência com o Acompanhamento", () => {
  const grupos = [["g_01", "01 RECEITAS"], ["g_01_01", "01.01 VENDA DE IMOVEIS"], ["g_01_04", "01.04 CANCELAMENTOS DE VENDAS"], ["g_02", "02 IMPOSTOS"], ["g_02_01", "02.01 IMPOSTOS SOBRE VENDAS"],
    ["g_03", "03 CUSTOS E DESPESAS"], ["g_04", "04 CUSTOS"], ["g_04_01", "04.01 REPASSES TERRENISTAS"], ["g_04_03", "04.03 OBRAS"], ["g_05", "05 DESPESAS"], ["g_05_03", "05.03 ADMINISTRATIVAS"],
    ["g_06", "06 GCO - GERACAO DE CAIXA OPERACIONAL"]].map(([id, name]) => ({ id, name }));
  const entrada = { real: [{ tipo: "INCOME", categoria: "Venda", gid: "g_01_01", mes: "2025-01", valor: 1000 }, { tipo: "OUTCOME", categoria: "Obras", gid: "g_04_03", mes: "2025-01", valor: 300 },
    { tipo: "OUTCOME", categoria: "Devolução distrato", gid: "g_01_04", mes: "2025-02", valor: 50 }, { tipo: "OUTCOME", categoria: "Sem grupo", gid: null, grupo: "", mes: "2025-02", valor: 20 },
    { tipo: "INCOME", categoria: "AFAC", gid: "g_01_01", mes: "2025-02", valor: 999 }],
    previsto: [{ tipo: "OUTCOME", categoria: "PIS", gid: "g_02_01", mes: "2027-03", valor: 10 }] };
  const A = require("../../js/orcamento/orion-acompanhamento-calc.js");
  const calc = A.calcularCentro(Object.assign({}, entrada, { hoje: "2026-11", terrenoManual: { valor: 100 }, aliquotas: {} }));
  const r = A.dfcVida({ centros: [{ entrada, calc, opts: {} }], grupos, hoje: "2026-11", lucroAcomp: calc.lucro_liq_operacional });
  const L = (c) => r.linhas.find((l) => l.codigo === c);
  assert.strictEqual(L("01").total, 950); // AFAC fica fora, como no Acompanhamento
  assert.strictEqual(L("04").total, -500); // obras 300 + terreno informado 100 (realizado) + 100 (curva), como o Acompanhamento soma
  assert.strictEqual(L("05.03").total, -20);
  assert.strictEqual(L("03").total, -520);
  assert.strictEqual(L("06").total, 950 - 10 - 520);
  assert.strictEqual(r.conferencia.lucro_dfc, 1000 - 300 - 20 - 10 - 200);
  assert.strictEqual(r.conferencia.lucro_dfc, calc.lucro_liq_operacional);
  assert.ok(r.conferencia.ok);
});

test("DFC de empreendimentos: projeção do estoque e visão de parceria batem com o Acompanhamento", () => {
  const grupos = [["g_01", "01 RECEITAS"], ["g_01_01", "01.01 VENDA DE IMOVEIS"], ["g_02", "02 IMPOSTOS"], ["g_02_01", "02.01 IMPOSTOS SOBRE VENDAS"], ["g_04", "04 CUSTOS"], ["g_04_03", "04.03 OBRAS"], ["g_05", "05 DESPESAS"], ["g_05_03", "05.03 ADMINISTRATIVAS"]].map(([id, name]) => ({ id, name }));
  const entrada = { real: [{ tipo: "INCOME", categoria: "Venda", gid: "g_01_01", mes: "2026-06", valor: 5000 }, { tipo: "OUTCOME", categoria: "Obras", grupo: "OBRAS", gid: "g_04_03", mes: "2026-07", valor: 1200 }],
    previsto: [], vendas: [{ categoria: "VGV Vendido", mes: "2026-06", valor: 5000, area: 100, parcelas: 10 }, { categoria: "VGV Vendido", mes: "2026-08", valor: 6000, area: 100, parcelas: 1 }],
    unidades: { total: 5, estoque: [{ area: 100 }, { area: 120 }, { area: 80 }] } };
  const A = require("../../js/orcamento/orion-acompanhamento-calc.js");
  [{}, { regras: {}, multApportioned: 0.4, multDefault: 0 }].forEach((opts) => {
    const calc = A.calcularCentro(Object.assign({}, entrada, opts, { hoje: "2026-11", aliquotas: { pis: 0.65, cofins: 3 } }));
    const r = A.dfcVida({ centros: [{ entrada, calc, opts }], grupos, hoje: "2026-11", lucroAcomp: calc.lucro_liq_operacional });
    assert.ok(Math.abs(r.conferencia.lucro_dfc - calc.lucro_liq_operacional) < 0.01, JSON.stringify([r.conferencia, calc.lucro_liq_operacional]));
    if (!opts.regras) assert.ok(r.conferencia.projecao > 0);
  });
});

test("acompanhamento: sem aportes e dividendos, tributos da carteira, cronograma de obra e repasse futuro", () => {
  const base = { vendas: [], unidades: { total: 0, estoque: [] }, hoje: "2026-12",
    real: [{ tipo: "OUTCOME", categoria: "Obra", grupo: "OBRAS", gid: "g_04_03", mes: "2026-10", valor: 1000 },
      { tipo: "INCOME", categoria: "Aporte de Capital (Recebido)", grupo: "APORTES", gid: "g_11_03", mes: "2026-10", valor: 5000 }],
    previsto: [{ tipo: "INCOME", categoria: "Receita de Venda de Lotes", grupo: "VENDA DE IMÓVEIS", gid: "g_01_01", mes: "2027-01", valor: 2000 }] };
  const com = A.calcularCentro(Object.assign({}, base));
  const sem = A.calcularCentro(Object.assign({ semAportes: true, tributarCarteira: true, aliquotas: { pis: 0.65, cofins: 3, irpj: 1.2, csll: 1.08 } }, base));
  assert.ok(com.sem_exposicao); // o aporte cobria a obra
  assert.ok(!sem.sem_exposicao && sem.payback > 0);
  assert.ok(Math.abs(sem.projecao.tributos_carteira["2027-02"] - 2000 * 0.0365) < 1e-6);
  assert.ok(Math.abs(sem.projecao.tributos_carteira["2027-04"] - 2000 * 0.0228) < 1e-6);
  // cronograma: orçamento 10.000, já comprometido 4.000 → 6.000 nos meses a partir de 2027-01, na proporção do cronograma
  const al = A.alocarCronograma({ "2026-11": { "04.03": 2000 }, "2027-01": { "04.03": 3000 }, "2027-02": { "05.02": 5000 } }, 4000, "2027-01");
  assert.ok(Math.abs(al["2027-01"]["04.03"] - 2250) < 1e-9 && Math.abs(al["2027-02"]["05.02"] - 3750) < 1e-9);
  assert.deepStrictEqual(A.alocarCronograma({ "2027-01": { "04.03": 100 } }, 500, "2027-01"), {});
  // repasse: negativo acumula; pago no mês seguinte; o já lançado abate os primeiros meses
  const rp = A.repasseFuturo({ "2027-01": -100, "2027-02": 150, "2027-03": 80 }, 30);
  assert.deepStrictEqual(Object.keys(rp), ["2027-03", "2027-04"]);
  assert.ok(Math.abs(rp["2027-03"] - 20) < 1e-9 && Math.abs(rp["2027-04"] - 80) < 1e-9);
  assert.strictEqual(A.grupoDoSheet("Infraestrutura"), "04.03");
  assert.strictEqual(A.grupoDoSheet("Despesas com Marketing"), "05.02");
});

test("acompanhamento: impostos do Lucro Presumido como na tela Estimativas, adicional do IRPJ por empresa", () => {
  // empresa com dois centros: 1,5 mi e 0,5 mi de vendas no 1º trimestre → lucro presumido 120 mil + 40 mil; adicional 10% sobre 100 mil
  const r = A.impostosPresumido({ "1": { a: { pis: { "2027-01": { vendas: 1000000 } }, tri: { "2027-01": { vendas: 1000000 }, "2027-02": { vendas: 500000 } } }, b: { tri: { "2027-03": { vendas: 500000 } } } } }, {});
  assert.ok(Math.abs(r.a.pc["2027-02"] - 36500) < 1e-6); // PIS + COFINS no mês seguinte
  assert.ok(Math.abs(r.a.ic["2027-04"] - (18000 + 7500 + 16200)) < 1e-6); // IRPJ 15% + 3/4 do adicional + CSLL 9% de 180 mil
  assert.ok(Math.abs(r.b.ic["2027-04"] - (6000 + 2500 + 5400)) < 1e-6);
  // 4º trimestre paga em janeiro do ano seguinte; abaixo do limite não há adicional
  const q4 = A.impostosPresumido({ "2": { c: { tri: { "2027-11": { vendas: 100000 } } } } }, {});
  assert.ok(Math.abs(q4.c.ic["2028-01"] - (8000 * 0.15 + 12000 * 0.09)) < 1e-6);
  assert.strictEqual(A.baseFiscal({ tipo: "INCOME", gid: "g_01_01", categoria: "Receita de Venda de Lotes" }), "vendas");
  assert.strictEqual(A.baseFiscal({ tipo: "INCOME", gid: "g_09_01", categoria: "Rendimentos" }), "financeiras");
  assert.strictEqual(A.baseFiscal({ tipo: "INCOME", gid: "g_11_03", grupo: "APORTES", categoria: "Aporte de Capital (Recebido)" }), null);
});
