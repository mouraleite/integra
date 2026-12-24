const test = require("node:test");
const assert = require("node:assert");
const R = require("../lib/reneg-remade-core");

const corpo = (faixas) => ({ billReceivableId: 10, installments: "1,2,3", paymentConditions: [{ conditionTypeId: "SA", installmentsNumber: 1, totalValue: 100, firstPayment: "2027-01-10" }].concat(faixas) });
const f = (n, v, d) => ({ conditionTypeId: "A", installmentsNumber: n, totalValue: v * n, firstPayment: d });
const k = { contractDate: "2015-03-20", indexerId: 5, interestType: "PRICE", interestPercentage: 1 };

test("modalidade define A1/PM (regras do Israel)", () => {
  const tipos = (mod, fx) => R.montarRemade(corpo(fx), k, -2, { hoje: "2026-12-24", modalidade: mod }).paymentConditions.map((c) => c.conditionTypeId);
  assert.deepStrictEqual(tipos("diluir", [f(12, 500, "2027-02-15")]), ["PM"]);
  assert.deepStrictEqual(tipos("diluir", [f(3, 700, "2027-02-15"), f(9, 500, "2027-05-15")]), ["PM", "PM"]);
  assert.deepStrictEqual(tipos("somar", [f(3, 900, "2027-02-15"), f(9, 500, "2027-05-15")]), ["A1", "PM"]);
  assert.deepStrictEqual(tipos("deslocar", [f(4, 500, "2027-02-15"), f(20, 500, "2027-06-15")]), ["A1", "PM"]);
  assert.deepStrictEqual(tipos("somar", [f(6, 900, "2027-02-15")]), ["A1"]);
});

test("campos fixos: J, portador 1, sem coincidir vencimento, juros um mês antes do 1º vencimento", () => {
  const r = R.montarRemade(corpo([f(12, 500, "2027-02-15")]), k, -2, { hoje: "2026-12-24", modalidade: "diluir" });
  const c = r.paymentConditions[0];
  assert.strictEqual(r.differenceType, "J");
  assert.strictEqual(c.bearerId, 1);
  assert.strictEqual(c.matchMaturities, "N");
  assert.strictEqual(c.baseDateInterest, "2027-01-01");
  assert.strictEqual(c.baseDate, "2026-01-01");
});

test("data base: mês da venda + retroatividade, no ano da última correção (pelo mês de aniversário)", () => {
  assert.strictEqual(R.dataBase("2015-03-20", -2, "2026-12-24"), "2026-01-01");
  assert.strictEqual(R.dataBase("2015-03-20", -2, "2026-03-01"), "2026-01-01");
  assert.strictEqual(R.dataBase("2015-03-20", -2, "2026-02-28"), "2025-01-01");
});

test("vencimentos que coincidem com outras parcelas em aberto", () => {
  const abertas = [{ id: 1, vencimento: "2027-02-15" }, { id: 7, vencimento: "2027-04-15" }, { id: 8, vencimento: "2027-07-10" }];
  const conds = [{ firstPayment: "2027-02-15", installmentsNumber: 3 }];
  assert.deepStrictEqual(R.vencimentosColidem(conds, abertas, ["1"]), ["2027-04-15"]);
  assert.deepStrictEqual(R.vencimentosColidem([{ firstPayment: "2027-02-16", installmentsNumber: 6 }], abertas, []), []);
});

test("amostra dos reparcelamentos do Sienge: só leitura e sem dados pessoais", async () => {
  const A = require("../lib/remade-amostra");
  let gravado = null; const metodos = [];
  const q = (dados) => { const o = { select: () => o, eq: () => o, like: () => Promise.resolve({ data: dados }), maybeSingle: () => Promise.resolve({ data: null }), upsert: (v) => { gravado = v; return Promise.resolve({}); } }; return o; };
  const sb = { from: () => q([{ chave: "caixa_app_posicao/1" }]) };
  const sienge = async (c, op) => {
    metodos.push((op && op.method) || "GET");
    if (c.startsWith("/remade-installments")) return { results: [{ id: 5, receivableBillId: 77, remadeDate: "2026-12-01", generatedInstallmentsDescription: "10,11", customerName: "Fulano", differenceType: "J" }] };
    if (c.includes("/installments")) return { results: [{ installmentId: 10, conditionType: "A1", dueDate: "2027-01-15", originalValue: 500 }, { installmentId: 3, conditionType: "PM" }] };
    return { results: [{ receivableBillId: 77, contractDate: "2015-03-20", customerCpf: "000", paymentConditions: [{ conditionTypeId: "PM", indexerId: 4 }] }] };
  };
  const r = await A.rodar({ sb, sienge, hoje: "2026-12-24" });
  assert.strictEqual(r.gravados, 1);
  assert.ok(metodos.every((m) => m === "GET"));
  const txt = JSON.stringify(gravado);
  assert.ok(!txt.includes("Fulano") && !txt.includes("customerCpf"));
  assert.strictEqual(gravado.valor.itens[0].geradas[0].conditionType, "A1");
});
