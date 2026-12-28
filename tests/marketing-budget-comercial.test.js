"use strict";
const test = require("node:test");
const assert = require("node:assert");
const M = require("../lib/marketing-budget-core");

const visoes = [{ groups: [
  { id: "g_05_01", name: "05.01 DESPESAS COMERCIAIS", accounts: ["2020306"] },
  { id: "g_05_02", name: "05.02 MARKETING", accounts: ["203050501", "2030507"] },
  { id: "g_05_04", name: "05.04 PESSOAL", accounts: ["2030103"] }
] }];
const linha = (catId, valor, ccNome) => ({ titulo: catId, parcela: "1", ccId: "14703", ccNome, catId, catNome: catId, status: "realizado", data: "2026-05-10", vencimento: "", valor });
const LOTEAMENTO = "TATUÍ - MIRANTE DOS RAMOS - COMERCIAL";

test("verba comercial: loteamento com COMERCIAL no nome não traz as contas de marketing", () => {
  const grupo = M.grupoDoTipo(visoes, "comercial");
  const rows = [linha("2020306", 100, LOTEAMENTO), linha("202030201", 50, LOTEAMENTO), linha("2030103", 30, LOTEAMENTO), linha("203050501", 900, LOTEAMENTO), linha("21101", 70, LOTEAMENTO)];
  // Histórico guardado com a regra antiga (já trazia o marketing).
  const historico = [["1", "1", "2025-03-01", "", "", "", 20, "2020306", "Eventos", "14703"], ["2", "1", "2025-03-01", "", "", "", 500, "2030507", "Outras Despesas Marketing", "14703"]];
  const r = M.resumo({ rows, historico, vgv: 100000, pct: 1.1, grupo, inicio: "2026-01-01", fim: "2026-12-31" });
  assert.strictEqual(r.realizado, 200);
  assert.ok(!r.categorias.some((c) => /^20305|^21101/.test(c.conta)));
});

test("verba de marketing não muda: centro com MARKETING no nome entra inteiro", () => {
  const grupo = M.grupoDoTipo(visoes, "mkt");
  assert.ok(M.gastoEntraNoBudget(linha("21101", 1, "MARKETING - ALTAVISTA"), grupo));
  assert.ok(M.gastoEntraNoBudget(linha("203050501", 1, LOTEAMENTO), grupo));
  assert.ok(!M.gastoEntraNoBudget(linha("2020306", 1, LOTEAMENTO), grupo));
  const r = M.resumo({ rows: [], historico: [["1", "1", "2025-03-01", "", "", "", 20, "21101", "Adiantamento", "15301"]], vgv: 1, pct: 1, grupo, inicio: "2026-01-01", fim: "2026-12-31" });
  assert.strictEqual(r.realizado, 20);
});
