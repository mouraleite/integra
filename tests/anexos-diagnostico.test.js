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

test("contrato enviado à mão nos anexos da unidade", () => {
  const { contratoManual } = require("../api/_lib/anexos-diagnostico")._t;
  assert.strictEqual(contratoManual([{ description: "2026.09.02 - CONTRATO FULANO" }], "2026-09-01"), "2026-09-02");
  assert.strictEqual(contratoManual([{ description: "2026.09.02 - DISTRATO" }], "2026-09-01"), null);
  assert.strictEqual(contratoManual([{ description: "2026.09.02 - CESSÃO DE DIREITOS - CONTRATO" }], "2026-09-01"), null);
  assert.strictEqual(contratoManual([{ description: "2024.03.10 - CONTRATO ANTIGO" }], "2026-09-01"), null);
  assert.strictEqual(contratoManual([{ description: "CONTRATO ASSINADO" }], "2026-09-01"), "sem data");
  assert.strictEqual(contratoManual([{ description: "2026.09.02 - AR DIGITAL" }], "2026-09-01"), null);
});

test("documentos do cliente enviados à mão", () => {
  const { docsCliente } = require("../api/_lib/anexos-diagnostico")._t;
  assert.strictEqual(docsCliente([{ description: "2026.08.31 - CNH CLIENTE" }, { description: "2026.08.31 - COMPROVANTE DE ENDEREÇO" }, { description: "2023.01.05 - RG" }], "2026-09-01"), 2);
  assert.strictEqual(docsCliente([], "2026-09-01"), 0);
});
