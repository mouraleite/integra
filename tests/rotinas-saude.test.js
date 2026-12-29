// node --test tests/rotinas-saude.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const RS = require("../lib/rotinas-saude");

function dbFake(inicial) {
  const t = Object.assign({}, inicial || {});
  const q = (filtro) => ({
    eq: (c, v) => ({ maybeSingle: async () => ({ data: t[v] !== undefined ? { valor: t[v] } : null }) }),
    like: async () => ({ data: Object.keys(t).filter((k) => k.startsWith("rotinas/")).map((k) => ({ chave: k, valor: t[k] })) })
  });
  return { t, from: () => ({ select: () => q(), upsert: async (row) => { t[row.chave] = row.valor; return {}; } }) };
}
const vs = { usuarios: async () => [] };
const pushes = [];
const push = { enviar: async (e, m) => pushes.push(m) };

test("histórico: guarda as 5 últimas execuções, mais nova primeiro", async () => {
  const D = dbFake();
  for (let i = 0; i < 7; i++) { await RS.registrarInicio("x", { db: D }); await RS.registrarFim("x", { status: i === 6 ? 500 : 200, ms: i }, { db: D }); }
  const h = D.t["rotinas/x"].hist;
  assert.equal(h.length, 5);
  assert.equal(h[0].status, 500);
  assert.equal(h[0].ms, 6);
});

test("silenciar: rotina silenciada hoje não gera push", async () => {
  const D = dbFake();
  await RS.silenciar("dommus-rotina", true, { db: D });
  const lista = [{ chave: "dommus-rotina", nome: "Dommus", estado: "erro" }, { chave: "cv-estoque-rotina", nome: "CV", estado: "atrasada" }];
  const integra = require("../lib/integra-auth");
  const orig = integra.emailsAvisoAdmin; integra.emailsAvisoAdmin = () => ["adm@x"];
  pushes.length = 0;
  const r = await RS.alertar({ db: D, lista, vistoriaServidor: vs, push });
  integra.emailsAvisoAdmin = orig;
  assert.equal(r.novos, 1);
  assert.match(pushes[0].corpo, /CV/);
  assert.doesNotMatch(pushes[0].corpo, /Dommus/);
  await RS.silenciar("dommus-rotina", false, { db: D });
  assert.deepEqual(await RS.silenciadasHoje({ db: D }), {});
});

test("vigia: avisa uma vez por dia quando a rotina de avisos para há mais de 40 min", async () => {
  const agora = Date.now();
  const D = dbFake({ "rotinas/aviso-pdf-rotina": { inicio: new Date(agora - 50 * 60000).toISOString(), fim: new Date(agora - 50 * 60000).toISOString() } });
  const integra = require("../lib/integra-auth");
  const orig = integra.emailsAvisoAdmin; integra.emailsAvisoAdmin = () => ["adm@x"];
  pushes.length = 0;
  const a = await RS.alertarVigia({ db: D, agora, vistoriaServidor: vs, push });
  const b = await RS.alertarVigia({ db: D, agora, vistoriaServidor: vs, push });
  integra.emailsAvisoAdmin = orig;
  assert.equal(a.avisado, true);
  assert.equal(b.avisado, false);
  assert.equal(pushes.length, 1);
  const D2 = dbFake({ "rotinas/aviso-pdf-rotina": { fim: new Date(agora - 5 * 60000).toISOString() } });
  assert.equal((await RS.alertarVigia({ db: D2, agora, vistoriaServidor: vs, push })).parada, false);
});

test("rotina nova sem registro fica aguardando até o 1º horário depois da estreia", () => {
  const S = require("../lib/rotinas-saude");
  const porCron = new Map([["antiga", ["0 10 * * *"]], ["nova", ["0 10 * * *"]]]);
  const reg = { antiga: { inicio: "2026-12-01T10:00:05Z", fim: "2026-12-01T10:00:20Z", status: 200 } };
  const agora = "2026-12-29T22:00:00Z";
  const sem = S.avaliarLista(reg, agora, porCron).find((x) => x.chave === "nova");
  assert.equal(sem.estado, "atrasada");
  const com = S.avaliarLista(reg, agora, porCron, { nova: "2026-12-29T21:00:00Z" }).find((x) => x.chave === "nova");
  assert.equal(com.estado, "aguardando");
  const depois = S.avaliarLista(reg, "2026-12-30T11:00:00Z", porCron, { nova: "2026-12-29T21:00:00Z" }).find((x) => x.chave === "nova");
  assert.equal(depois.estado, "atrasada");
});
