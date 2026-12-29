"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const src = fs.readFileSync(path.join(__dirname, "..", "js", "nucleo", "app.js"), "utf8");
const m = src.match(/window\.nexCecReadyItem = function\(items\) \{[\s\S]*?\n\};/);

function montar(titulo) {
  const window = {
    CEC_LIBERADA_TITULOS: ["18421"],
    nexIsLegallyValid: () => ({ ok: false }),
    nexCanonicalTitulo: () => titulo,
    nexItemEhCec: (it) => it.letterType === "CEC",
    nexIsEntregue: (s) => s === "ENTREGUE",
    nexParseIso: (d) => (d ? String(d).slice(0, 10) : ""),
  };
  new Function("window", m[0])(window);
  return window.nexCecReadyItem;
}

test("CEC liberada: título da lista usa a última NEX real (sem teste e sem CEC)", () => {
  const f = montar("18421");
  const itens = [
    { id: "t", titulo: "18421", testeWesend: true, status: "ENTREGUE", deliveredAt: "2026-12-08" },
    { id: "r", titulo: "18421", status: "ENTREGUE", deliveredAt: "2026-12-14" },
    { id: "c", titulo: "18421", letterType: "CEC", status: "ENTREGUE", deliveredAt: "2026-12-20" },
  ];
  assert.strictEqual(f(itens).id, "r");
});

test("CEC liberada: outro título continua bloqueado", () => {
  const f = montar("99999");
  assert.strictEqual(f([{ id: "r", titulo: "99999", status: "ENTREGUE", deliveredAt: "2026-12-14" }]), null);
});
