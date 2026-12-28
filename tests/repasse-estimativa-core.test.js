// node --test tests/repasse-estimativa-core.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const E = require("../lib/repasse-estimativa-core");

const ccs = new Set(["10100"]);
const cat = (cc, conta, nome, pct) => ({ costCenterId: cc, financialCategoryId: conta, financialCategoryName: nome, financialCategoryRate: pct == null ? 100 : pct });

test("taxa de recebimento: recebido ÷ vencido na janela, só dos centros da parceria", () => {
  const rows = [
    { billId: 1, installmentId: 1, dueDate: "2026-10-10", originalAmount: 1000, balanceAmount: 0, receiptsCategories: [cat("10100", "1.01", "Venda")] },
    { billId: 1, installmentId: 2, dueDate: "2026-11-10", originalAmount: 1000, balanceAmount: 1000, receiptsCategories: [cat("10100", "1.01", "Venda")] },
    { billId: 2, installmentId: 1, dueDate: "2026-11-10", originalAmount: 5000, balanceAmount: 5000, receiptsCategories: [cat("99999", "1.01", "Venda")] },
    { billId: 3, installmentId: 1, dueDate: "2026-12-10", originalAmount: 1000, balanceAmount: 1000, receiptsCategories: [cat("10100", "1.01", "Venda")] }
  ];
  const t = E.taxaRecebimento(rows, ccs, "2026-10-01", "2026-12-01");
  assert.equal(t.amostra, true);
  assert.equal(t.vencido, 2000);
  assert.equal(t.recebido, 1000);
  assert.equal(t.taxa, 0.5);
  assert.deepEqual(E.taxaRecebimento([], ccs, "2026-10-01", "2026-12-01").taxa, 1);
});

test("previsto a receber: janela, sem CT/TC e sem duplicar a mesma parcela", () => {
  const r = { billId: 9, installmentId: 3, dueDate: "2026-12-20", correctedBalanceAmount: 800, receiptsCategories: [cat("10100", "1.01", "Venda")] };
  const rows = [r, Object.assign({}, r), { billId: 9, installmentId: 4, dueDate: "2027-01-20", correctedBalanceAmount: 800, receiptsCategories: [cat("10100", "1.01", "Venda")] },
    { billId: 9, installmentId: 5, dueDate: "2026-12-21", documentIdentificationId: "CT", correctedBalanceAmount: 800, receiptsCategories: [cat("10100", "1.01", "Venda")] }];
  const out = E.previstoReceber(rows, ccs, "2026-12-15", "2026-12-31");
  assert.equal(out.length, 1);
  assert.equal(Math.round(out[0].valor), 800);
});

test("previsto a pagar: ignora PRV/PRVR/PRVC e títulos fora do centro", () => {
  const rows = [
    { billId: 1, installmentId: 1, dueDate: "2026-12-20", balanceAmount: 300, paymentsCategories: [cat("10100", "2.01", "Despesa de obra")] },
    { billId: 2, installmentId: 1, dueDate: "2026-12-20", balanceAmount: 900, documentIdentificationId: "PRV", paymentsCategories: [cat("10100", "2.01", "Despesa")] },
    { billId: 3, installmentId: 1, dueDate: "2026-12-20", balanceAmount: 500, paymentsCategories: [cat("55555", "2.01", "Despesa")] }
  ];
  const out = E.previstoPagar(rows, ccs, "2026-12-15", "2026-12-31");
  assert.equal(out.length, 1);
  assert.equal(Math.round(out[0].valor), 300);
});

test("data do repasse: dia fixo em fim de semana vai para o próximo dia útil; sem regra, 3º dia útil", () => {
  assert.equal(E.ultimoDia("2026-02"), "2026-02-28");
  const fixo = E.dataRepasse({ creditor: { paymentDay: 10 } }, "2026-12");
  assert.equal(fixo.slice(0, 7), "2027-01");
  assert.ok(E.ehUtil(fixo));
  assert.ok(fixo >= "2027-01-10");
  const padrao = E.dataRepasse({}, "2026-12");
  assert.ok(E.ehUtil(padrao) && padrao.slice(0, 7) === "2027-01");
});
