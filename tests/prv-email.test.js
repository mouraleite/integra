// 23/12/2026: e-mail dos PRV, PRVR e PRVC em aberto (dados fictícios; Sienge, banco e e-mail em stub).
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const re = require.resolve("../api/_lib/repasse-estimativa");
require.cache[re] = { id: re, filename: re, loaded: true, exports: { _t: { bulk: async (o, cam, de, ate) => { if (o.lento && o.lento(de, ate)) { const e = new Error("The operation was aborted due to timeout"); e.name = "TimeoutError"; throw e; } return (o.bills[de.slice(0, 4)] || []).filter((b) => b.dueDate >= de && b.dueDate <= ate); } } } };
const { prepararPrvEmail, montarEmailPrv } = require("../api/_lib/aviso-pdf")._t;

function banco(conf, parcerias) {
  return { from(t) {
    if (t === "parcerias") return { select: async () => ({ data: parcerias }) };
    return {
      select() { return { eq(_, chave) { return { maybeSingle: async () => ({ data: conf[chave] ? { valor: conf[chave] } : null }) }; } }; },
      upsert: async (row) => { conf[row.chave] = JSON.parse(JSON.stringify(row.valor)); return {}; }
    };
  } };
}
const b = (o) => Object.assign({ billId: 1, installmentId: 1, documentIdentificationId: "PRV", balanceAmount: 100, creditorId: 9, creditorName: "Credor A", companyId: 1, companyName: "Empresa A", dueDate: "2026-01-10", paymentsCategories: [{ costCenterId: 100, costCenterName: "CC", financialCategoryName: "Plano" }] }, o);

test("coleta só PRV/PRVR/PRVC com saldo, sem repetir, marca estimativa e manda resumo + CSV", async () => {
  const conf = { "avisos/prv_email_pedido": { email: "x@exemplo", de: "2025-01-01", ate: "2027-12-31" } };
  const bills = {
    "2025": [b({ billId: 1, dueDate: "2025-05-01" }), b({ billId: 2, documentIdentificationId: "NF" }), b({ billId: 3, balanceAmount: 0 })],
    "2026": [b({ billId: 4, documentIdentificationId: "PRVR", creditorId: 7, dueDate: "2026-12-30" }), b({ billId: 4, documentIdentificationId: "PRVR", creditorId: 7, dueDate: "2026-12-30" })],
    "2027": [b({ billId: 5, documentIdentificationId: "prvc", dueDate: "2027-02-01", balanceAmount: 50.5 })]
  };
  let enviado = null;
  const r = await prepararPrvEmail({ db: banco(conf, [{ partner_name: "Parceria X", creditor: { id: 7, name: "P" }, socios: [] }]), bills, sendMail: async (m) => { enviado = m; } });
  assert.strictEqual(r.enviado, true);
  assert.strictEqual(r.itens, 3);
  assert.strictEqual(r.total, 250.5);
  assert.ok(conf["avisos/prv_email_pedido"].feitoEm);
  const csv = Buffer.from(enviado.attachments[0].contentBytes, "base64").toString("utf8");
  assert.strictEqual(csv.split("\r\n").length, 4);
  assert.match(csv, /;PRVR;.*;Sim;Parceria X;parceiro/);
  assert.match(enviado.html, /3 parcelas/);
  // não envia de novo
  assert.strictEqual(await prepararPrvEmail({ db: banco(conf, []), bills, sendMail: async () => { throw new Error("de novo"); } }), null);
});

test("retoma de onde parou quando o tempo acaba", async () => {
  const conf = { "avisos/prv_email_pedido": { email: "x@exemplo", de: "2025-01-01", ate: "2026-12-31" } };
  const bills = { "2025": [b({ billId: 1, dueDate: "2025-03-01" })], "2026": [b({ billId: 2 })] };
  const r1 = await prepararPrvEmail({ db: banco(conf, []), bills, tempoMs: -1, sendMail: async () => { throw new Error("cedo"); } });
  assert.strictEqual(r1.faltam, 2);
  const r2 = await prepararPrvEmail({ db: banco(conf, []), bills, sendMail: async () => {} });
  assert.strictEqual(r2.itens, 2);
});

test("faixa que não responde a tempo é dividida ao meio e segue", async () => {
  const conf = { "avisos/prv_email_pedido": { email: "x@exemplo", de: "2026-01-01", ate: "2026-12-31" } };
  const bills = { "2026": [b({ billId: 1, dueDate: "2026-02-01" }), b({ billId: 2, dueDate: "2026-11-01" })] };
  const lento = (de, ate) => (Date.parse(ate) - Date.parse(de)) > 200 * 864e5; // ano inteiro "estoura"
  const r = await prepararPrvEmail({ db: banco(conf, []), bills, lento, sendMail: async () => {} });
  assert.strictEqual(r.enviado, true);
  assert.strictEqual(r.itens, 2);
});
