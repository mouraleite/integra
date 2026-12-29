"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { diferencas } = require("../api/_lib/estoque-situacao")._t;

test("situação do Sienge: só troca unidades que já estão no banco e mudaram", () => {
  const banco = [{ id: "1", commercial_stock: "D" }, { id: "2", commercial_stock: "V" }, { id: "3", commercial_stock: "R" }];
  const sienge = [{ id: 1, commercialStock: "R" }, { id: 2, commercialStock: "V" }, { id: 3, commercialStock: "" }, { id: 9, commercialStock: "D" }];
  assert.deepStrictEqual(diferencas(banco, sienge), [{ id: "1", de: "D", para: "R" }]);
});
