"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "js", "nucleo", "app.js"), "utf8");
const m = src.match(/window\.contratoQuitadoPelasParcelas = function[\s\S]*?\n};/);
const window = {};
new Function("window", m[0])(window);
const f = window.contratoQuitadoPelasParcelas;

test("contrato quitado pelas parcelas do saldo devedor", () => {
  assert.strictEqual(f([{ currentBalance: 0, receipts: [{ value: 10 }] }], false), true);
  assert.strictEqual(f([{ currentBalance: 0, receipts: [{ value: 10 }] }, { currentBalance: 5, receipts: [] }], false), false);
  assert.strictEqual(f([{ currentBalance: 0, receipts: [{ value: 10 }] }], true), false);
  assert.strictEqual(f([{ currentBalance: 0, receipts: [] }], false), false);
  assert.strictEqual(f([], false), false);
});
