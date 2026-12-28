"use strict";
const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const G = require("../lib/gamificacao-core");
const rota = require("../api/_lib/gamificacao");

const ENV = { GAMES_SUPABASE_URL: "https://g.exemplo", GAMES_SUPABASE_SERVICE_ROLE_KEY: "svc", GAMES_SUPABASE_JWT_SECRET: "segredo-teste" };

test("token da pessoa: HS256 válido, sub e validade de 5 min", () => {
  const t = G.tokenDaPessoa("uid-1", "segredo-teste", Date.UTC(2026, 11, 23, 12));
  const [a, b, c] = t.split(".");
  const ass = crypto.createHmac("sha256", "segredo-teste").update(a + "." + b).digest("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  assert.strictEqual(c, ass);
  const corpo = JSON.parse(Buffer.from(b, "base64").toString());
  assert.strictEqual(corpo.sub, "uid-1");
  assert.strictEqual(corpo.role, "authenticated");
  assert.strictEqual(corpo.exp - corpo.iat, 300);
});

test("chave do período igual à do banco (fuso de Brasília, semana ISO)", () => {
  const q = new Date("2026-12-23T02:00:00Z"); // 22/12 23h em Brasília
  assert.strictEqual(G.chavePeriodo("daily", q), "2026-12-22");
  assert.strictEqual(G.chavePeriodo("monthly", q), "2026-12");
  assert.strictEqual(G.chavePeriodo("weekly", q), "2026-W52");
  assert.strictEqual(G.chavePeriodo("weekly", new Date("2027-01-01T15:00:00Z")), "2026-W53");
  assert.strictEqual(G.chavePeriodo("once", q), "once");
});

test("organizar: missão feita no período, nível, posição e prêmios ao alcance", () => {
  const agora = new Date("2026-12-23T15:00:00Z");
  const snap = {
    profile: { id: "p1", username: "Eu", points: 120, coins_spent: 600, profile_completed: true, streak: 3 },
    missions: [
      { id: "m1", name: "Diária", frequency: "daily", points: 10, active: true, validation_type: "button" },
      { id: "m2", name: "Foto", frequency: "weekly", points: 30, active: true, validation_type: "photo" },
      { id: "m3", name: "Expirada", frequency: "once", points: 5, active: true, expires_at: "2026-12-01T00:00:00Z" }
    ],
    prizes: [{ id: "z1", name: "Caneca", points: 100, active: true, quantity: -1 }, { id: "z2", name: "Folga", points: 500, active: true, quantity: 0 }],
    ranking: [{ id: "p2", username: "Outro", points: 300 }, { id: "p1", username: "Eu", points: 120 }],
    transactions: [{ user_id: "p1", kind: "mission", mission_id: "m1", period_key: "2026-12-23", status: "Concluído", amount: 10, created_at: "2026-12-23T12:00:00Z" }]
  };
  const ranks = [{ name: "Iniciante", sort_order: 1, min_spent: 0, max_spent: 500 }, { name: "Bronze", sort_order: 2, min_spent: 501, max_spent: 1500, multiplier: 1.1 }, { name: "Prata", sort_order: 3, min_spent: 1501, max_spent: 3000 }];
  const D = G.organizar(snap, { ranks, feed: [] }, agora);
  assert.deepStrictEqual(D.missoes.map((m) => [m.id, m.feita]), [["m2", false], ["m1", true]]);
  assert.ok(D.missoes.find((m) => m.id === "m1").liberaEm);
  assert.strictEqual(D.nivel.nome, "Bronze");
  assert.strictEqual(D.nivel.proximo, "Prata");
  assert.strictEqual(D.nivel.falta, 901);
  assert.strictEqual(D.posicao, 2);
  assert.deepStrictEqual(D.premios.map((p) => [p.id, p.alcanca, p.esgotado]), [["z1", true, false], ["z2", false, true]]);
  assert.deepStrictEqual(D.colegas, [{ id: "p2", nome: "Outro" }]);
});

/** Supabase da gamificação simulado: registra as chamadas e responde por caminho. */
function falso(respostas) {
  const chamadas = [];
  const f = async (url, op) => {
    const caminho = url.replace(ENV.GAMES_SUPABASE_URL, "");
    chamadas.push({ caminho, metodo: op.method, auth: op.headers.Authorization, corpo: op.body });
    const chave = Object.keys(respostas).find((k) => caminho.startsWith(k));
    let r = chave ? respostas[chave] : [];
    if (typeof r === "function") r = r(caminho, op);
    const status = (r && r.__status) || 200;
    return { ok: status < 400, status, text: async () => JSON.stringify(r && r.__status ? r.corpo : r) };
  };
  return { f, chamadas };
}
const SNAP = { profile: { id: "p1", username: "Eu", points: 100, profile_completed: true }, missions: [], prizes: [], ranking: [], transactions: [] };

function chamarRota(corpo, sim, verificar) {
  return new Promise((ok) => {
    const req = { method: "POST", headers: { "x-integra-token": "tok" }, body: corpo };
    const res = { statusCode: 0, setHeader() {}, end(t) { ok({ status: this.statusCode, j: JSON.parse(t) }); } };
    rota(req, res, { env: ENV, fetch: sim.f, verificar: verificar || (async () => ({ ok: true, email: "eu@mouraleite.com.br" })) });
  });
}

test("rota recusa sem login confirmado", async () => {
  const sim = falso({});
  const r = await chamarRota({ acao: "carregar" }, sim, async () => ({ ok: false }));
  assert.strictEqual(r.status, 401);
  assert.strictEqual(sim.chamadas.length, 0);
});

test("sem chaves: responde naoConfigurada", async () => {
  const r = await rota._t.acao({ acao: "carregar" }, "eu@mouraleite.com.br", { env: {}, fetch: async () => { throw new Error("não deveria chamar"); } });
  assert.deepStrictEqual(r, { naoConfigurada: true });
});

test("primeiro acesso cria o login e carrega como a própria pessoa", async () => {
  let ligado = false;
  const sim = falso({
    "/rest/v1/profiles": () => [{ auth_user_id: ligado ? "uid-9" : null, disabled: false }],
    "/auth/v1/admin/users": () => { ligado = true; return { id: "uid-9" }; },
    "/rest/v1/rpc/load_portal": SNAP, "/rest/v1/rpc/register_visit": { ok: true }
  });
  const r = await chamarRota({ acao: "carregar" }, sim);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.j.perfil.pontos, 100);
  const lp = sim.chamadas.find((c) => c.caminho === "/rest/v1/rpc/load_portal");
  const corpo = JSON.parse(Buffer.from(lp.auth.split(" ")[1].split(".")[1], "base64").toString());
  assert.strictEqual(corpo.sub, "uid-9");
  assert.strictEqual(sim.chamadas.find((c) => c.caminho === "/auth/v1/admin/users").auth, "Bearer svc");
});

test("missão com erro do banco (cooldown) volta a mensagem do banco", async () => {
  const sim = falso({
    "/rest/v1/profiles": [{ auth_user_id: "uid-1", disabled: false }],
    "/rest/v1/rpc/complete_mission": { ok: false, code: "already_completed", message: "Você já completou esta missão neste período." }
  });
  const r = await chamarRota({ acao: "missao", missao: "m1" }, sim);
  assert.strictEqual(r.status, 400);
  assert.match(r.j.error, /já completou/);
});

test("foto: sobe no storage da pessoa, registra e só então conclui", async () => {
  const sim = falso({
    "/rest/v1/profiles": [{ auth_user_id: "uid-1", disabled: false }],
    "/storage/v1/object/evidences/": { Key: "x" },
    "/rest/v1/rpc/register_evidence": { ok: true, evidence_id: "ev-1" },
    "/rest/v1/rpc/complete_mission": { ok: true, earned: 30, status: "Concluído" },
    "/rest/v1/rpc/load_portal": SNAP
  });
  const foto = "data:image/jpeg;base64," + Buffer.from("imagem").toString("base64");
  const r = await chamarRota({ acao: "foto", missao: "m2", foto }, sim);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.j.resultado.ganhou, 30);
  const ordem = sim.chamadas.map((c) => c.caminho.replace(/evidences\/.*/, "evidences/*"));
  const iUp = ordem.indexOf("/storage/v1/object/evidences/*"), iReg = ordem.indexOf("/rest/v1/rpc/register_evidence"), iMis = ordem.indexOf("/rest/v1/rpc/complete_mission");
  assert.ok(iUp >= 0 && iUp < iReg && iReg < iMis);
  assert.ok(sim.chamadas[iUp].caminho.startsWith("/storage/v1/object/evidences/uid-1/"));
  const reg = JSON.parse(sim.chamadas[iReg].corpo);
  assert.strictEqual(reg.p_sha256, crypto.createHash("sha256").update(foto).digest("hex"));
  assert.strictEqual(JSON.parse(sim.chamadas[iMis].corpo).p_evidence_id, "ev-1");
});

test("resgate sem saldo devolve a mensagem do banco", async () => {
  const sim = falso({
    "/rest/v1/profiles": [{ auth_user_id: "uid-1", disabled: false }],
    "/rest/v1/rpc/redeem_prize": { ok: false, code: "insufficient_funds", message: "Saldo insuficiente." }
  });
  const r = await chamarRota({ acao: "resgatar", premio: "z1" }, sim);
  assert.strictEqual(r.status, 400);
  assert.strictEqual(r.j.error, "Saldo insuficiente.");
});

test("aviso de missão nova: marca o início, avisa uma vez e não repete", async () => {
  const conf = {};
  const db = {
    from: (t) => ({
      select: () => ({
        eq: (_c, chave) => ({ maybeSingle: async () => ({ data: conf[chave] ? { valor: conf[chave] } : null }) }),
        then: (ok) => ok({ data: [{ email: "eu@mouraleite.com.br" }, { email: "cliente@gmail.com" }] })
      }),
      upsert: async (l) => { conf[l.chave] = l.valor; return {}; }
    })
  };
  const enviados = [];
  const push = { TABELA: "push_inscricoes", enviar: async (e, m) => { enviados.push([e, m.titulo]); return { enviados: 1 }; } };
  const missoes = [{ id: "a", name: "Antiga", points: 5, active: true, created_at: "2026-12-01T00:00:00Z" }];
  const sim = falso({ "/rest/v1/missions": () => missoes, "/rest/v1/profiles": [{ email: "eu@mouraleite.com.br" }] });
  const o = { env: ENV, fetch: sim.f, db, push };
  assert.deepStrictEqual(await rota._t.avisarMissoesNovas(Object.assign({ agora: new Date("2026-12-23T10:00:00Z") }, o)), { inicio: true });
  missoes.push({ id: "b", name: "Café com o time", points: 20, surprise: true, active: true, created_at: "2026-12-23T11:00:00Z" });
  const r = await rota._t.avisarMissoesNovas(Object.assign({ agora: new Date("2026-12-23T11:10:00Z") }, o));
  assert.strictEqual(r.novas, 1);
  assert.deepStrictEqual(enviados, [["eu@mouraleite.com.br", "Missão surpresa: Café com o time"]]);
  const r2 = await rota._t.avisarMissoesNovas(Object.assign({ agora: new Date("2026-12-23T11:20:00Z") }, o));
  assert.strictEqual(r2.novas, 0);
  assert.strictEqual(enviados.length, 1);
});
