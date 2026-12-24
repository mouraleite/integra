"use strict";
const test = require("node:test");
const assert = require("node:assert");
const W = require("../api/_lib/wesend-webhook")._interno;

function res() {
  const r = { st: 0, body: null, status(c) { r.st = c; return r; }, json(b) { r.body = b; return r; } };
  return r;
}
function central(envios) {
  const gravados = [];
  return {
    gravados,
    lerDoc: async (c) => envios[String(c).split("/").pop()] || null,
    gravarCampos: async (c, campos) => { gravados.push([c, campos]); Object.assign(envios[String(c).split("/").pop()], campos); return true; }
  };
}
const sb = { from: () => ({ upsert: async () => ({}) }), storage: { from: () => ({ upload: async () => ({}) }) } };
const TOKEN = "token-de-teste-bem-comprido-123";

test("recusa sem token, com token errado e sem a variável", async () => {
  process.env.WESEND_WEBHOOK_TOKEN = TOKEN;
  let r = res(); await W.handler({ method: "POST", query: {}, body: {} }, r, { central: central({}), sb }); assert.strictEqual(r.st, 401);
  r = res(); await W.handler({ method: "POST", query: { k: "errado" }, body: {} }, r, { central: central({}), sb }); assert.strictEqual(r.st, 401);
  delete process.env.WESEND_WEBHOOK_TOKEN;
  r = res(); await W.handler({ method: "POST", query: { k: "" }, body: {} }, r, { central: central({}), sb }); assert.strictEqual(r.st, 401);
});

test("tipo do evento em inglês e em português", () => {
  assert.strictEqual(W.tipoDo({ DescricaoDetalhada: "{\"eventType\":\"Open\"}" }), "OPEN");
  assert.strictEqual(W.tipoDo({ DescricaoDetalhada: "{\"eventType\":\"Delivery\"}", TipoEvento: "x" }), "DELIVERY");
  assert.strictEqual(W.tipoDo({ TipoEvento: "Enviado ao destinatário" }), "SEND");
  assert.strictEqual(W.tipoDo({ TipoEvento: "BOUNCE" }), "BOUNCE");
  assert.strictEqual(W.tipoDo({ TipoEvento: "Registro de reclamação" }), "COMPLAINT");
  assert.strictEqual(W.tipoDo({}), "");
});

test("data sem fuso vale como horário de Brasília", () => {
  assert.strictEqual(W.dataDo("2023-11-06T11:34:42.75"), "2023-11-06T14:34:42.750Z");
  assert.strictEqual(W.dataDo("2023-11-06T11:34:42Z"), "2023-11-06T11:34:42.000Z");
});

test("grava só a primeira abertura e ignora envio desconhecido", async () => {
  process.env.WESEND_WEBHOOK_TOKEN = TOKEN;
  const envios = { e1: { id: "e1" } };
  const C = central(envios);
  const ev = (data) => ({ IdNoSistemaDeOrigem: "e1", DataEvento: data, DescricaoDetalhada: "{\"eventType\":\"Open\"}", Carimbo: "" });
  let r = res(); await W.handler({ method: "POST", query: { k: TOKEN }, body: ev("2026-12-24T09:00:00") }, r, { central: C, sb });
  assert.strictEqual(r.st, 200);
  assert.strictEqual(envios.e1.primeiraAbertura, "2026-12-24T12:00:00.000Z");
  r = res(); await W.handler({ method: "POST", query: { k: TOKEN }, body: ev("2026-12-24T10:00:00") }, r, { central: C, sb });
  assert.strictEqual(envios.e1.primeiraAbertura, "2026-12-24T12:00:00.000Z");
  assert.strictEqual(envios.e1.carimbos.length, 2);
  r = res(); await W.handler({ method: "POST", query: { k: TOKEN }, body: Object.assign(ev("2026-12-24T10:00:00"), { IdNoSistemaDeOrigem: "nao-existe" }) }, r, { central: C, sb });
  assert.strictEqual(r.st, 200);
  assert.strictEqual(r.body.ignorado, "envio não encontrado");
  delete process.env.WESEND_WEBHOOK_TOKEN;
});

test("devolução grava motivo sem e-mail", () => {
  const c = W.camposDoEvento({}, { Descricao: "Caixa cheia de fulano@exemplo.com" }, "BOUNCE", "2026-12-24T12:00:00.000Z", "");
  assert.strictEqual(c.naoEntregueEm, "2026-12-24T12:00:00.000Z");
  assert.ok(!/@/.test(c.naoEntregueMotivo));
});
