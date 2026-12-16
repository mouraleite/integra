// node --test tests/cadastro-fluxo-core.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const F = require("../lib/cadastro-fluxo-core");
const cfg = { cadastro: { validadeMeses: 12, intervaloEnderecoDias: 90, comprovanteMaxDias: 90, prazoAssinaturaHoras: 48, prazoEmailDiasUteis: 2 } };
const agora = Date.parse("2026-12-16T15:00:00Z");

test("comprovante: data, idade e titular", () => {
  const partes = ["MARIA APARECIDA DA SILVA", "JOSE CARLOS DA SILVA"];
  assert.equal(F.comprovanteValido({ emissao: "2026-11-30", titular: "Maria A. da Silva" }, partes, cfg, agora).ok, true); // abreviado: primeiro + último nome
  assert.equal(F.comprovanteValido({ emissao: "2026-11-30", titular: "Maria Silva" }, partes, cfg, agora).ok, true);
  assert.equal(F.comprovanteValido({ emissao: "2026-11-30", titular: "JOSÉ CARLOS SILVA" }, partes, cfg, agora).ok, true);
  assert.equal(F.comprovanteValido({ emissao: "2026-08-01", titular: "Maria Silva" }, partes, cfg, agora).motivo, "antigo");
  assert.equal(F.comprovanteValido({ emissao: "", titular: "Maria Silva" }, partes, cfg, agora).motivo, "sem_data");
  assert.equal(F.comprovanteValido({ emissao: "2026-12-01", titular: "Pedro Souza" }, partes, cfg, agora).motivo, "titular");
  assert.equal(F.comprovanteValido({ legivel: false }, partes, cfg, agora).motivo, "ilegivel");
});

test("intervalo do endereço e pedido aberto", () => {
  assert.equal(F.podePedir("endereco", { ultimaTroca: "2026-11-01" }, cfg, agora).pode, false);
  assert.equal(F.podePedir("endereco", { ultimaTroca: "2026-08-01" }, cfg, agora).pode, true);
  assert.equal(F.podePedir("telefone", { ultimaTroca: "2026-12-10" }, cfg, agora).pode, true);
  assert.equal(F.podePedir("email", { aberto: true }, cfg, agora).pode, false);
});

test("prazos para assinar", () => {
  assert.equal(F.prazoAssinar("telefone", agora, cfg), "2026-12-18T15:00:00.000Z");
  assert.equal(F.prazoAssinar("email", agora, cfg), "2026-12-18T23:59:00-03:00");
  assert.equal(F.prazoAssinar("email", Date.parse("2026-12-18T15:00:00Z"), cfg).slice(0, 10), "2026-12-22");
});

test("etapas, histórico e máscaras", () => {
  let d = F.avancar({ fluxo: "telefone" }, "pedido", null, agora);
  d = F.avancar(d, "codigo", "código conferido", agora);
  const c = F.paraCliente({ detalhe: d });
  assert.equal(c.passo, 2); assert.equal(c.hist.length, 2); assert.equal(c.etapas[1], "Código confirmado");
  assert.equal(F.mascararEmail("israel@mouraleite.com.br"), "is***@mouraleite.com.br");
  assert.equal(F.mascararTelefone({ ddd: "14", numero: "998765432" }), "(14) *****-5432");
  assert.equal(F.precisaConfirmar("2025-11-01T00:00:00Z", cfg, agora), true);
  assert.equal(F.precisaConfirmar("2026-06-01T00:00:00Z", cfg, agora), false);
});
