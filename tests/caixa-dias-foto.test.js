const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");

function carregar() {
  const ctx = { window: {}, console, document: { getElementById: () => null, addEventListener() {} }, localStorage: { getItem() { return null; }, setItem() {} }, setTimeout, clearTimeout };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(__dirname + "/../js/financeiro/caixa-diario.js", "utf8"), ctx);
  return ctx.caixaDiasFoto;
}

test("fluxo diário do app: hoje até 60 dias, 15 maiores por dia, Outros e marca de estimativa", () => {
  const f = carregar();
  const it = (n, v) => ({ cliente: "C" + n, valor: v });
  const linhas = [
    { d: { date: "2026-12-23", itens: [it(0, 5)], pagarItens: [] }, entrar: 5, sair: 0, acum: 5 },
    { d: { date: "2026-12-24", itens: [], pagarItens: [] }, entrar: 0, sair: 0, acum: 5 },
    { d: { date: "2026-12-26", itens: [], pagarItens: [] }, entrar: 0, sair: 0, acum: 5 },
    { d: { date: "2026-12-28", itens: Array.from({ length: 18 }, (_, i) => it(i, i + 1)), pagarItens: [{ credor: "Estimativa de repasse · X", estimativa: true, valor: 100 }] }, entrar: 171, sair: 100, acum: 76 },
    { d: { date: "2027-03-01", itens: [it(9, 1)], pagarItens: [] }, entrar: 1, sair: 0, acum: 77 }
  ];
  const r = JSON.parse(JSON.stringify(f(linhas, "2026-12-24", 60)));
  assert.deepStrictEqual(r.map((x) => x.d), ["2026-12-24", "2026-12-28"]);
  const d = r[1];
  assert.strictEqual(d.it.length, 16);
  assert.deepStrictEqual(d.it[0], ["s", "Estimativa de repasse · X", 100, "est"]);
  const outros = d.it[15];
  assert.strictEqual(outros[1], "Outros (4)");
  assert.strictEqual(outros[2], 1 + 2 + 3 + 4);
  assert.strictEqual(d.saldo, 76);
});
