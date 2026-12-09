/* Receita das vendas orçadas (regra do Orçamento de empreendimento do Integra). Dados FICTÍCIOS. */
const test = require("node:test");
const assert = require("node:assert");
const RV = require("../../js/orcamento/orion-receita-vendas.js");

test("entrada no mês da venda, Price a partir do mês seguinte, distrato tira parcela média", () => {
  const meses = () => Array.from({ length: 12 }, () => ({ vendas: 0, ticket: 0 }));
  const v = { plano_venda: "120x", distrato: false, meses: meses() };
  v.meses[0] = { vendas: 2, ticket: 100000 };
  const d = { plano_venda: "", distrato: true, meses: meses() };
  d.meses[5] = { vendas: -1, ticket: 100000 };
  const r = RV.receitaDoEmpreendimento([v, d], () => ({ entradaPct: 10, juros: 0, fonte: "teste", detalhe: "" }));
  assert.strictEqual(r.ent[0], 20000);
  assert.strictEqual(r.parc[0], 0);
  assert.ok(Math.abs(r.parc[1] - 1500) < 1e-9 && Math.abs(r.parc[11] - 1500) < 1e-9);
  assert.ok(Math.abs(r.depois - 1500 * 109) < 1e-6);
  assert.strictEqual(r.abate[5], 0); // o distrato de junho tira a parcela de julho em diante
  assert.ok(Math.abs(r.abate[6] - 750) < 1e-9);
  // à vista recebe tudo no mês; Price com juros
  const av = { plano_venda: "À vista", meses: meses() }; av.meses[3] = { vendas: 1, ticket: 50000 };
  assert.strictEqual(RV.receitaDoEmpreendimento([av], () => null).ent[3], 50000);
  assert.ok(Math.abs(RV.pmt(100000, 12, 1) - 8884.88) < 0.01);
  assert.strictEqual(RV.parcelasDoPlano("180x"), 180);
  assert.strictEqual(RV.parcelasDoPlano("À vista"), 0);
});

test("cascata: tabela vigente no mesmo prazo e contratos do prazo mais próximo", () => {
  const rows = [{ plano: "36", entradaMin: "15%", taxaJuros: "0,4074%", parcelamentoEntrada: "3x", reajuste: "IPCA" }, { plano: "Boleto único", entradaMin: "", taxaJuros: "" }];
  const t = RV.daTabela(rows, 36);
  assert.strictEqual(t.entradaPct, 15); assert.ok(Math.abs(t.juros - 0.4074) < 1e-9); assert.strictEqual(t.fonte, "tabela vigente");
  assert.ok(RV.daTabela(rows, 0));
  assert.strictEqual(RV.daTabela(rows, 120), null);
  const c = RV.resumoContrato({ totalSellingValue: 100000, contractDate: "2026-10-05", paymentConditions: [{ conditionTypeId: "SI", installmentsNumber: 1, totalValue: 10000 }, { conditionTypeId: "PM", installmentsNumber: 119, totalValue: 90000, interestPercentage: 0.8 }] });
  assert.strictEqual(c.n, 119); assert.strictEqual(c.entradaPct, 10); assert.strictEqual(c.juros, 0.8);
  const k = RV.dosContratos([c], 120);
  assert.strictEqual(k.fonte, "contratos do Sienge"); assert.strictEqual(k.entradaPct, 10);
  assert.strictEqual(RV.dosContratos([c], 36), null);
});
