// node --test tests/pergunte-roadmap.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");

const tabela = {};
const fake = { from: () => ({
  select: () => ({ eq: (c, v) => ({ maybeSingle: async () => ({ data: tabela[v] !== undefined ? { valor: JSON.parse(JSON.stringify(tabela[v])) } : null }) }) }),
  upsert: async (row) => { tabela[row.chave] = JSON.parse(JSON.stringify(row.valor)); return {}; }
}) };
require.cache[require.resolve(path.join(__dirname, "../lib/supabase-admin"))] = { exports: { supabaseAdmin: () => fake } };
const L = require("../api/_lib/pergunte-lacunas");
const R = require("../api/_lib/roadmap");

test("pergunta repetida que já está no Roadmap soma no item e não avisa de novo", async () => {
  const pushes = [];
  const push = { enviar: async (e, m) => pushes.push(e) };
  tabela["settings/pergunte_lacunas"] = { itens: [{ id: "L1", chave: "qual o vgv do empreendimento x", pergunta: "Qual o VGV do empreendimento X?", status: "roadmap", vezes: 1, quem: ["a@x"], roadmap: { id: "R1" } }] };
  tabela["settings/roadmap"] = { itens: [{ id: "R1", status: "novo", prioridade: "urgente", previsao: "2027-01-15", origem: { tipo: "pergunte", lacunaId: "L1", vezes: 1, quem: ["a@x"] } }] };
  const r = await L.registrar({ email: "b@x", nome: "B" }, "Qual o VGV do empreendimento X?", { push });
  assert.equal(r.novo, false);
  assert.deepEqual(r.roadmap, { id: "R1", prioridade: "urgente", previsao: "2027-01-15", status: "novo" });
  assert.equal(pushes.length, 0);
  const it = tabela["settings/roadmap"].itens[0];
  assert.equal(it.origem.vezes, 2);
  assert.deepEqual(it.origem.quem, ["a@x", "b@x"]);
  assert.equal(tabela["settings/pergunte_lacunas"].itens.length, 1);
  assert.equal(tabela["settings/pergunte_lacunas"].itens[0].vezes, 2);
  const t = L.textoNoRoadmap(r.roadmap);
  assert.match(t, /prioridade urgente/);
  assert.match(t, /15\/01\/2027/);
});

test("item do Roadmap já feito: a pergunta volta a ser lacuna nova", async () => {
  const pushes = [];
  tabela["settings/roadmap"].itens[0].status = "feito";
  const r = await L.registrar({ email: "c@x", nome: "C" }, "Qual o VGV do empreendimento X?", { push: { enviar: async (e) => pushes.push(e) } });
  assert.equal(r.novo, true);
  assert.equal(r.roadmap, undefined);
  assert.ok(pushes.length >= 1);
});

test("Roadmap: previsão é gravada e validada", async () => {
  const acesso = { email: "adm@x", admin: true, temBase: () => true };
  const ok = await R.salvar(acesso, { id: "R1", previsao: "2027-02-01" }, null, null);
  assert.equal(ok.item.previsao, "2027-02-01");
  await assert.rejects(() => R.salvar(acesso, { id: "R1", previsao: "amanhã" }, null, null), /Previsão inválida/);
  assert.match(L.textoNoRoadmap({ prioridade: "importante", previsao: "" }), /sem previsão/);
});
