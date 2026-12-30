const test = require("node:test");
const assert = require("node:assert");
const core = require("../lib/aviso-distrato-core");

test("saudação conforme o horário de Brasília", () => {
  assert.strictEqual(core.saudacao(new Date("2026-12-30T12:00:00Z")), "Bom dia");
  assert.strictEqual(core.saudacao(new Date("2026-12-30T17:00:00Z")), "Boa tarde");
  assert.strictEqual(core.saudacao(new Date("2026-12-30T23:00:00Z")), "Boa noite");
});

test("texto do Teams traz empreendimento, unidade, cliente e título", () => {
  const d = core.normalizar({ empreendimentoId: "9999", empreendimento: "Cidade - Exemplo", unidade: "a-1", titulo: "123", cliente: "Fulano" });
  const t = core.textoTeams(d, new Date("2026-12-30T12:00:00Z"));
  assert.match(t, /^Bom dia!/);
  assert.match(t, /Distrato realizado por cláusula suspensiva/);
  assert.match(t, /CIDADE - EXEMPLO/);
  assert.match(t, /9999 - A-1/);
  assert.match(t, /FULANO/);
  assert.doesNotMatch(t, /estoque comercial/);
  assert.match(core.htmlEmail(d), /Time Cobrança/);
  assert.doesNotMatch(core.htmlEmail(d), /Moura Leite Loteamentos/);
  assert.ok(core.valido(d));
  assert.ok(!core.valido(core.normalizar({ titulo: "1" })));
});

test("destinatários: fixos + perfil SDR ativo, sem repetir", () => {
  const p = core.destinatarios(null, [
    { email: "x@a.com", perfil: "SDR" }, { email: "X@a.com", perfil: "SDR" },
    { email: "y@a.com", perfil: "SDR", status: "INATIVO" }, { email: "z@a.com", perfil: "OPERADOR COMERCIAL" }
  ]);
  assert.deepStrictEqual(p, ["time_comercial@mouraleite.com.br", "financeiro@mouraleite.com.br", "timerelacionamento@mouraleite.com.br", "x@a.com"]);
});

test("rota: sem webhook manda só o e-mail e não repete no mesmo título", async () => {
  delete process.env.TEAMS_DISTRATOS_WEBHOOK;
  const cfg = {};
  const sb = {
    from(t) {
      const q = { _t: t, _k: null,
        select() { return q; }, limit() { return Promise.resolve({ data: t === "usuarios" ? [{ email: "s@a.com", perfil: "SDR" }] : [] }); },
        eq(_c, v) { q._k = v; return q; }, maybeSingle() { return Promise.resolve({ data: cfg[q._k] ? { valor: cfg[q._k] } : null }); },
        upsert(o) { cfg[o.chave] = o.valor; return Promise.resolve({}); } };
      return q;
    }
  };
  const mails = [];
  const enviar = require("../api/_lib/distrato-aviso").enviar;
  const dados = { empreendimentoId: "9999", empreendimento: "X", unidade: "A-1", titulo: "123", cliente: "F" };
  const r = await enviar({ sb, dados, sendMail: async (m) => mails.push(m) });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.teams, false);
  assert.strictEqual(r.emailPara, 4);
  const r2 = await enviar({ sb, dados, sendMail: async (m) => mails.push(m) });
  assert.strictEqual(r2.jaEnviado, true);
  assert.strictEqual(mails.length, 1);
});

test("textos editáveis: variáveis preenchidas e vazio volta ao padrão", () => {
  const d = core.normalizar({ empreendimentoId: "9999", empreendimento: "X", unidade: "A-1", titulo: "123", cliente: "F" });
  const cfg = { textos: { teams: "{{saudacao}} · {{cliente}} · {{titulo}}", assinatura: "Equipe Z", assunto: "" } };
  assert.match(core.textoTeams(d, new Date("2026-12-30T12:00:00Z"), cfg), /^Bom dia · F · 123$/);
  assert.match(core.htmlEmail(d, null, cfg), /Equipe Z/);
  assert.strictEqual(core.assunto(d, cfg), "Distrato realizado por cláusula suspensiva · 9999 - A-1");
});

test("reenvio do Teams: só o Teams sai de novo, o e-mail não repete", async () => {
  const rota = require("../api/_lib/distrato-aviso");
  const docs = { "comunicados/distrato_aviso_enviados/123": { titulo: "123", unidade: "B-45", cliente: "FULANO", empreendimentoId: "14100", em: new Date().toISOString(), emailEm: new Date().toISOString(), emailPara: 4, teamsErro: "O Teams recusou (401)" } };
  const sb = {
    from() {
      const q = { _k: "", select() { return q; }, like() { return q; }, gte() { return q; }, limit() { return Promise.resolve({ data: Object.keys(docs).map((k) => ({ valor: docs[k] })) }); },
        eq(c, v) { q._k = v; return q; }, maybeSingle() { return Promise.resolve({ data: docs[q._k] ? { valor: docs[q._k] } : null }); },
        upsert(l) { docs[l.chave] = l.valor; return Promise.resolve({}); } };
      return q;
    }
  };
  const antes = process.env.TEAMS_DISTRATOS_WEBHOOK;
  process.env.TEAMS_DISTRATOS_WEBHOOK = "https://exemplo.invalid/hook";
  let posts = 0, mails = 0;
  try {
    const r = await rota.reenviarTeams({ sb, fetch: async () => { posts++; return { ok: true, status: 200 }; }, sendMail: async () => { mails++; } });
    assert.equal(r.tentados, 1);
    assert.equal(mails, 0);
  } finally { if (antes == null) delete process.env.TEAMS_DISTRATOS_WEBHOOK; else process.env.TEAMS_DISTRATOS_WEBHOOK = antes; }
});

// 30/12/2026: cancelamento pela NEX usa o motivo "notificação extrajudicial"; a suspensão segue igual.
test("motivo nex: assunto, Teams e e-mail falam de notificação extrajudicial", () => {
  const core = require("../lib/aviso-distrato-core");
  const d = core.normalizar({ empreendimentoId: "14100", empreendimento: "X", unidade: "B-1", titulo: "1", cliente: "C", motivo: "nex" });
  assert.match(core.assunto(d, {}), /notificação extrajudicial/);
  assert.match(core.textoTeams(d, new Date(), {}), /notificação extrajudicial/);
  assert.match(core.htmlEmail(d, new Date(), {}), /notificação extrajudicial/);
  assert.doesNotMatch(core.textoTeams(d, new Date(), {}), /cláusula suspensiva/);
  // texto editado sem {{motivo}} também troca
  const cfg = { textos: { teams: "Distrato realizado por cláusula suspensiva da {{unidade}}" } };
  assert.match(core.textoTeams(d, new Date(), cfg), /notificação extrajudicial/);
});
test("sem motivo: continua cláusula suspensiva", () => {
  const core = require("../lib/aviso-distrato-core");
  const d = core.normalizar({ empreendimentoId: "14100", empreendimento: "X", unidade: "B-1", titulo: "1", cliente: "C" });
  assert.equal(d.motivo, "suspensao");
  assert.match(core.assunto(d, {}), /cláusula suspensiva/);
  assert.match(core.htmlEmail(d, new Date(), {}), /Distrato por cláusula suspensiva/);
});
