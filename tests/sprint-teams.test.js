"use strict";
const test = require("node:test");
const assert = require("node:assert");
const core = require("../lib/sprint-teams-core");
const rota = require("../api/_lib/sprint-teams");
const { Readable } = require("stream");

const TXT = "📊 *Sprint Diário - 30/12/2026*\n💰 *Valor em Atraso:* R$ 1\n\n👤 *OPERADOR*\n• 1 título";

test("cartão: título, blocos e negrito", () => {
  const c = core.montarCartao(TXT, "https://x/pdf");
  assert.strictEqual(c.body[0].text, "📊 Sprint Diário - 30/12/2026");
  assert.match(c.body[1].text, /\*\*Valor em Atraso:\*\*/);
  assert.strictEqual(c.body.length, 3);
  assert.strictEqual(c.actions[0].url, "https://x/pdf");
  assert.strictEqual(core.corpoWebhook(TXT).attachments[0].contentType, "application/vnd.microsoft.card.adaptive");
});

function req(corpo, email) {
  const r = Readable.from([Buffer.from(JSON.stringify(corpo))]);
  r.method = "POST"; r.integraEmail = email; return r;
}
function res() { const o = { headers: {} }; o.setHeader = (k, v) => { o.headers[k] = v; }; o.end = (b) => { o.body = JSON.parse(b); }; return o; }

test("rota: posta no webhook com o link do PDF", async () => {
  process.env.TEAMS_SPRINT_WEBHOOK = "https://exemplo.invalid/hook";
  let enviado = null;
  const db = { storage: { from: () => ({ upload: async () => ({}), createSignedUrl: async () => ({ data: { signedUrl: "https://assinado" } }) }) } };
  const r = res();
  await rota(req({ texto: TXT, pdf: Buffer.from("%PDF-1.4 x").toString("base64") }, "a@mouraleite.com.br"), r, { db, fetch: async (u, o) => { enviado = JSON.parse(o.body); return { ok: true, status: 202 }; } });
  assert.strictEqual(r.statusCode, 200);
  assert.strictEqual(enviado.attachments[0].content.actions[0].url, "https://assinado");
});

test("rota: recusa sem login e texto que não é o Sprint", async () => {
  process.env.TEAMS_SPRINT_WEBHOOK = "https://exemplo.invalid/hook";
  let r = res(); await rota(req({ texto: TXT }, ""), r, {}); assert.strictEqual(r.statusCode, 401);
  r = res(); await rota(req({ texto: "oi" }, "a@mouraleite.com.br"), r, { fetch: async () => { throw new Error("não devia"); } }); assert.strictEqual(r.statusCode, 400);
  delete process.env.TEAMS_SPRINT_WEBHOOK;
});

test("aviso das 9h: só em dia útil, depois das 9h, sem relatório nem Sprint e uma vez", () => {
  const b = { diaUtil: true, horaSP: 9, diaRelatorio: "2026-12-29", hoje: "2026-12-30", avisadoEm: "", sprintEm: "" };
  assert.strictEqual(core.deveAvisarWebro(b), true);
  assert.strictEqual(core.deveAvisarWebro({ ...b, horaSP: 8 }), false);
  assert.strictEqual(core.deveAvisarWebro({ ...b, diaUtil: false }), false);
  assert.strictEqual(core.deveAvisarWebro({ ...b, diaRelatorio: "2026-12-30" }), false);
  assert.strictEqual(core.deveAvisarWebro({ ...b, avisadoEm: "2026-12-30" }), false);
  assert.strictEqual(core.deveAvisarWebro({ ...b, sprintEm: "2026-12-30" }), false);
});

test("rota: envio automático sai uma vez por dia", async () => {
  process.env.TEAMS_SPRINT_WEBHOOK = "https://exemplo.invalid/hook";
  const cal = require("../lib/br-calendar");
  const hoje = cal.todayIsoSP(new Date());
  const tab = { "cobranca/sprint_teams_ultimo": { dia: hoje } };
  const db = { from: () => ({ select: () => ({ eq: (k, chave) => ({ maybeSingle: async () => ({ data: tab[chave] ? { valor: tab[chave] } : null }) }) }), upsert: async () => ({}) }) };
  const r = res();
  await rota(req({ texto: TXT, auto: true }, "a@mouraleite.com.br"), r, { db, fetch: async () => { throw new Error("não devia postar"); } });
  assert.strictEqual(r.body.jaEnviado, true);
  delete process.env.TEAMS_SPRINT_WEBHOOK;
});
