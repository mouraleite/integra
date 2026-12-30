"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "..", "js", "nucleo", "app.js"), "utf8");
const window = {};
["quitacaoTaxaDasParcelasTitulo", "quitacaoTaxaDoVp"].forEach((nome) => {
  const m = src.match(new RegExp("window\\." + nome + " = function[\\s\\S]*?\\n};"));
  new Function("window", m[0])(window);
});

test("taxa das parcelas do título: Price do título vale; mora de 1%, sinal e sem juros ficam fora", () => {
  const f = window.quitacaoTaxaDasParcelasTitulo;
  assert.strictEqual(f([{ conditionTypeId: "PM", interestType: "P", interestPercentage: 0.7974 }, { conditionTypeId: "PM", interestPercentage: 0.7974 }]), 0.007974);
  assert.strictEqual(f([{ conditionTypeId: "PM", interestPercentage: 1 }]), 0);
  assert.strictEqual(f([{ conditionTypeId: "SI", interestPercentage: 0.5 }]), 0);
  assert.strictEqual(f([{ conditionTypeId: "PM", interestType: "N", interestPercentage: 0.8 }]), 0);
  assert.strictEqual(f([{ conditionTypeId: "PM", interestPercentage: 0 }]), 0);
  assert.strictEqual(f([]), 0);
});

test("taxa implícita no VP do Sienge (parcelas mensais seguidas)", () => {
  const f = window.quitacaoTaxaDoVp;
  const rows = [
    { due: "2027-01-10", original: 1031.18, corrected: 1031.18, vp: 1023.02, vpFromApi: true },
    { due: "2027-02-10", original: 1031.18, corrected: 1031.18, vp: 1014.93, vpFromApi: true },
    { due: "2027-03-10", original: 1031.18, corrected: 1031.18, vp: 1006.90, vpFromApi: true },
    { due: "2027-04-10", original: 1031.18, corrected: 1031.18, vp: 998.93, vpFromApi: true }
  ];
  const t = f(rows);
  assert.ok(Math.abs(t - 0.007974) < 0.0001, String(t));
  // sem desconto no VP (título sem juros): 0
  assert.strictEqual(f(rows.map((r) => Object.assign({}, r, { vp: r.original }))), 0);
  assert.strictEqual(f([]), 0);
});

test("taxa do VP sem presentValue (VP em updatedValue, vpFromApi falso) — título 1137", () => {
  const f = window.quitacaoTaxaDoVp;
  const vps = [["2027-02-10", 1091.93], ["2027-03-10", 1083.29], ["2027-04-10", 1074.72], ["2027-05-10", 1066.22]];
  const rows = vps.map(([due, vp]) => ({ due, original: 1100.64, corrected: 1100.64, vp, vpFromApi: false }));
  const t = f(rows);
  assert.ok(Math.abs(t - 0.0080) < 0.0002, String(t));
});
