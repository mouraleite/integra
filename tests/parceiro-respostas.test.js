// node --test tests/parceiro-respostas.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const R = require("../api/_lib/parceiro-respostas");

function dbFake() {
  const t = {};
  return { t, from: () => ({
    select: () => ({ eq: (c, v) => ({ maybeSingle: async () => ({ data: t[v] !== undefined ? { valor: t[v] } : null }) }) }),
    upsert: async (row) => { t[row.chave] = row.valor; return {}; }
  }) };
}

test("assunto do relatório: acha o rótulo", () => {
  assert.deepEqual(R.rotuloDoAssunto("[Integra Parceiros #ab12] Recebimentos · Parceria X"), { rotulo: "ab12", titulo: "Recebimentos · Parceria X" });
  assert.equal(R.rotuloDoAssunto("Boleto de dezembro"), null);
});

test("registrar: grava uma vez, avisa uma vez e só lê o texto quando é nova", async () => {
  const db = dbFake();
  const pushes = [];
  let leituras = 0;
  const m = { id: "MSG1", subject: "RE: [Integra Parceiros #ab12] Recebimentos", receivedDateTime: "2026-12-23T10:00:00Z", from: { emailAddress: { address: "Parceiro@Ex.com", name: "Parceiro" } } };
  const o = { db, push: { enviar: async (e, x) => pushes.push(x) }, vistoriaServidor: { usuarios: async () => [] } };
  const integra = require("../lib/integra-auth");
  const orig = integra.emailsAvisoAdmin; integra.emailsAvisoAdmin = () => ["adm@x"];
  const info = R.rotuloDoAssunto("[Integra Parceiros #ab12] Recebimentos");
  const a = await R.registrar(m, "caixa@x", info, async () => { leituras++; return "Podem mandar o detalhe?"; }, o);
  const b = await R.registrar(m, "caixa@x", info, async () => { leituras++; return "x"; }, o);
  integra.emailsAvisoAdmin = orig;
  assert.equal(a.novo, true);
  assert.equal(b.novo, false);
  assert.equal(leituras, 1);
  assert.equal(pushes.length, 1);
  const lista = db.t[R.CHAVE].lista;
  assert.equal(lista.length, 1);
  assert.equal(lista[0].de, "parceiro@ex.com");
  assert.equal(lista[0].texto, "Podem mandar o detalhe?");
});
