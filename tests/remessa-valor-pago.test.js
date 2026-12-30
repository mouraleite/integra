const test = require("node:test");
const assert = require("node:assert");
const m = require("../api/_lib/remessa-avulsa-email.js");

test("valor pago vem dos recebimentos e nunca é 0", () => {
  assert.strictEqual(m._valorPago({ receipts: [{ netAmount: 100.5 }, { netAmount: 10 }] }), 110.5);
  assert.strictEqual(m._valorPago({ originalAmount: 300 }), 300);
  assert.strictEqual(m._valorPago({ receipts: [{ netAmount: 0 }] }), null);
  assert.strictEqual(m._valorPago({}), null);
});

test("recebimentos do Sienge: data do último pagamento e soma líquida, ignora baixa sem dinheiro", () => {
  const { _paga } = require("../api/_lib/remessa-avulsa-email.js");
  const m = _paga.indexarRecebimentos([
    { billId: 1, installmentId: 3, receipts: [
      { operationTypeId: 2, paymentDate: "2026-12-18", netAmount: 100 },
      { operationTypeId: 2, paymentDate: "2026-12-20T00:00:00", netAmount: 50.5 },
      { operationTypeId: 5, paymentDate: "2026-12-29", netAmount: 9 }] },
    { billId: 2, installmentId: 1, receipts: [{ operationTypeId: 2, paymentDate: "2026-12-10", netAmount: 0 }] }]);
  assert.deepStrictEqual(m.get("1|3"), { data: "2026-12-20", valor: 150.5 });
  assert.strictEqual(m.has("2|1"), false);
});
