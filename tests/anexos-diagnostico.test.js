"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { calcular, montarEmail } = require("../api/_lib/anexos-diagnostico")._t;

test("diagnóstico dos anexos: demora até subir e tempo parado", () => {
  const contratos = [
    { cc: "1", ccNome: "EMP", id: "10", numero: "C10", unidade: "A-1", data: "2026-10-01" },
    { cc: "1", ccNome: "EMP", id: "11", numero: "C11", unidade: "A-2", data: "2026-12-20" },
    { cc: "1", ccNome: "EMP", id: "12", numero: "C12", unidade: "A-3", data: "2025-01-01" },
  ];
  const r = calcular(contratos, [{ contract_id: "10", sent_at: "2026-10-11T10:00:00Z" }, { contract_id: "10", sent_at: "2026-11-01T10:00:00Z" }], "2026-12-29");
  assert.strictEqual(r.enviados, 1);
  assert.strictEqual(r.demoraRecentes.mediana, 10);
  assert.strictEqual(r.pendRecentes, 1);
  assert.deepStrictEqual(r.faixasRecentes.find((f) => f[0] === "8 a 30 dias"), ["8 a 30 dias", 1]);
  assert.strictEqual(r.pendentes, 2);
  const { html, csv } = montarEmail(r, "2026-12-29");
  assert.match(html, /Diagnóstico dos anexos/);
  assert.match(csv, /C12/);
});
