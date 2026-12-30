const test = require("node:test");
const assert = require("node:assert");
const m = require("../api/_lib/remessa-avulsa-email.js");

test("valor pago vem dos recebimentos e nunca é 0", () => {
  assert.strictEqual(m._valorPago({ receipts: [{ netAmount: 100.5 }, { netAmount: 10 }] }), 110.5);
  assert.strictEqual(m._valorPago({ originalAmount: 300 }), 300);
  assert.strictEqual(m._valorPago({ receipts: [{ netAmount: 0 }] }), null);
  assert.strictEqual(m._valorPago({}), null);
});
