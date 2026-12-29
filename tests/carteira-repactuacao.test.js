"use strict";
const test = require("node:test");
const assert = require("node:assert");
const core = require("../lib/carteira-core");
const rep = require("../api/_lib/carteira-repactuacao")._t;

const tit = (id, parcelas, extra) => Object.assign({ billReceivableId: id, document: "CT", installments: parcelas }, extra || {});
const parc = (n, v, st) => ({ installmentId: n, correctedValue: v, status: st || "A vencer", dueDate: "2027-05-10" });

test("parcelasAbertas: só CT, sem cancelado, sem pago", () => {
  const m = core.parcelasAbertas([
    tit(1, [parc(1, 100), parc(2, 100, "Paga")]),
    tit(2, [parc(1, 50)], { cancellationDate: "2026-10-01" }),
    tit(3, [parc(1, 70)], { document: "PM" }),
    tit(1, [parc(1, 999)])
  ]);
  assert.deepStrictEqual(m, { "1|1": 100 });
});

test("compararRepactuacao: só as mesmas parcelas; nova e paga ficam fora", () => {
  const antes = { "1|1": 100, "1|2": 200, "2|1": 50 };
  const depois = { "1|1": 101, "1|2": 202, "3|1": 999 };
  const r = core.compararRepactuacao(antes, depois);
  assert.strictEqual(r.antes, 300);
  assert.strictEqual(r.depois, 303);
  assert.strictEqual(r.crescimento, 3);
  assert.strictEqual(r.pct, 1);
  assert.strictEqual(r.comparadas, 2);
  assert.strictEqual(r.reajustadas, 2);
  assert.strictEqual(r.carteiraAntes, 350);
  assert.strictEqual(r.carteiraDepois, 1302);
});

test("somarRepactuacao: total e percentual", () => {
  const T = core.somarRepactuacao([{ antes: 100, depois: 110, crescimento: 10, comparadas: 1, reajustadas: 1 }, { antes: 300, depois: 330, crescimento: 30, comparadas: 2, reajustadas: 2 }]);
  assert.strictEqual(T.crescimento, 40);
  assert.strictEqual(T.pct, 10);
  assert.strictEqual(T.comparadas, 3);
});

test("1º dia útil e dia útil anterior", () => {
  assert.strictEqual(rep.ehPrimeiroDiaUtil("2027-01-04"), true); // 01/01 feriado, 02-03 fim de semana
  assert.strictEqual(rep.ehPrimeiroDiaUtil("2027-01-01"), false);
  assert.strictEqual(rep.ehPrimeiroDiaUtil("2027-05-03"), true); // 01/05 sábado
  assert.strictEqual(rep.ehPrimeiroDiaUtil("2027-05-04"), false);
  assert.strictEqual(rep.diaUtilAnterior("2027-01-04"), "2026-12-31");
});

test("rodar fora do 1º dia útil não faz nada", async () => {
  const r = await rep.rodar({ hoje: "2027-01-05", db: {} });
  assert.strictEqual(r.foraDoDia, true);
});

function dbFalso(arquivos) {
  return { storage: { from: () => ({
    download: async (k) => (k in arquivos ? { data: { arrayBuffer: async () => Buffer.from(JSON.stringify(arquivos[k])) } } : { error: { message: "nao achou" } })
  }) } };
}
test("compararCc: usa a manhã do dia; sem diferença, cai no dia útil anterior", async () => {
  const D1 = dbFalso({ "carteira-snap/2027-01-04/10.json": { "1|1": 100 } });
  const r1 = await rep.compararCc(D1, "10", "2027-01-04", { "1|1": 105 });
  assert.strictEqual(r1.crescimento, 5);
  assert.strictEqual(r1.base, "2027-01-04");
  const D2 = dbFalso({ "carteira-snap/2027-01-04/10.json": { "1|1": 105 }, "carteira-snap/2026-12-31/10.json": { "1|1": 100 } });
  const r2 = await rep.compararCc(D2, "10", "2027-01-04", { "1|1": 105 });
  assert.strictEqual(r2.crescimento, 5);
  assert.strictEqual(r2.base, "2026-12-31");
  const r3 = await rep.compararCc(dbFalso({}), "10", "2027-01-04", { "1|1": 105 });
  assert.strictEqual(r3, null);
});
