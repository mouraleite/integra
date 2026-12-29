// 29/12/2026: campo mapeado para a coluna "extra" não pode ser trocado pelo resto vazio.
const test = require("node:test");
const assert = require("node:assert");
const B = require("../js/nucleo/dados-base.js");

const mapa = { tabela: "t", campos: { date: ["date", "data"], extra: ["extra", "json"] } };

test("extra mapeado é gravado", () => {
  const l = B.paraLinha(mapa, { date: "2026-12-29", extra: { projecao: { a: 1 } } }, "2026-12-29");
  assert.deepStrictEqual(l.extra, { projecao: { a: 1 } });
});

test("extra mapeado junta com campo desconhecido", () => {
  const l = B.paraLinha(mapa, { extra: { projecao: 1 }, outro: 2 }, "x");
  assert.deepStrictEqual(l.extra, { outro: 2, projecao: 1 });
});

test("ida e volta com merge mantém o valor novo do extra", () => {
  const atual = B.paraObjeto(mapa, { id: "x", date: "2026-12-29", extra: { projecao: "velho", carteira: 1 } });
  delete atual.id;
  const novo = Object.assign({}, atual, { extra: Object.assign({}, atual.extra, { projecao: "novo" }) });
  const l = B.paraLinha(mapa, novo, "x");
  assert.strictEqual(l.extra.projecao, "novo");
  assert.strictEqual(l.extra.carteira, 1);
});

test("sem campo extra no mapa continua igual", () => {
  const l = B.paraLinha({ tabela: "t", campos: { a: "a" } }, { a: 1, b: 2 }, "x");
  assert.deepStrictEqual(l.extra, { b: 2 });
});
