const test = require("node:test");
const assert = require("node:assert");
const core = require("../lib/distrato-cnd-core");
const rot = require("../api/_lib/distrato-cnd")._t;

test("CND: reconhece IPTU e ignora administradora", () => {
  assert.ok(core.ehCnd("CND IPTU"));
  assert.ok(core.ehCnd("2026.12.10 - CPD IPTU"));
  assert.ok(!core.ehCnd("CND ADMINISTRADORA"));
  assert.ok(!core.ehCnd("DISTRATO"));
});

test("prazo de 2 dias úteis e cascata do responsável", () => {
  assert.ok(core.prazoVencido("2026-12-23", "2026-12-29", 2));
  assert.ok(!core.prazoVencido("2026-12-28", "2026-12-29", 2));
  assert.equal(core.escolherResponsavel({ cancelamento: "a@x", anexoDistrato: "b@x", operador: "c@x" }).email, "a@x");
  assert.equal(core.escolherResponsavel({ anexoDistrato: "b@x", operador: "c@x" }).email, "b@x");
  assert.equal(core.escolherResponsavel({ operador: "c@x" }).email, "c@x");
  assert.equal(core.escolherResponsavel({}).email, "");
  assert.ok(core.deveAvisar(null, "2026-12-29"));
  assert.ok(!core.deveAvisar("2026-12-28", "2026-12-29", 2));
});

function dbFake(t) {
  const gravado = {};
  const q = (nome) => {
    const st = { nome };
    const api = {
      select() { return api; }, eq() { return api; }, gte() { return api; }, or() { return api; }, not() { return api; }, order() { return api; },
      limit() { return Promise.resolve({ data: t[nome] || [] }); },
      range() { return Promise.resolve({ data: t[nome] || [] }); },
      maybeSingle() { return Promise.resolve({ data: null }); },
      upsert(v) { gravado[v.chave] = v.valor; return Promise.resolve({}); }
    };
    return api;
  };
  return { from: q, gravado };
}

test("rotina: pendente avisa quem subiu o distrato; com CND não avisa", async () => {
  const db = dbFake({
    estoque_comercial: [
      { id: "1", enterprise_id: "100", enterprise_name: "E", name: "A 1", contract_id: "9", customer_id: "5", distrato_titulo: "77", distrato_data: "2026-12-14" },
      { id: "2", enterprise_id: "100", enterprise_name: "E", name: "A 2", contract_id: "8", customer_id: "6", distrato_titulo: "78", distrato_data: "2026-12-14" }
    ],
    anexos_mapa: [{ unit_id: "2", contract_id: "8", tag: "CND IPTU" }],
    auditoria_logs: [{ timestamp: "2026-12-15", user_email: "Op@x.com", action: "ANEXO_ENVIADO", unit_id: "1", details: { tag: "DISTRATO" } }],
    usuarios: []
  });
  const enviados = [];
  const r = await rot.rodar({ db, hoje: "2026-12-29", semSienge: true, push: { enviar: async (e) => { enviados.push(e); return { enviados: 1 }; } } });
  assert.equal(r.pendentes, 1);
  assert.equal(r.comCnd, 1);
  assert.deepEqual(enviados, ["op@x.com"]);
  assert.equal(db.gravado["juridico/distrato_cnd_estado"].itens["1"].avisos, 1);
});

test("rotina: Sienge recusa a consulta -> não conferida, sem aviso", async () => {
  const db = dbFake({
    estoque_comercial: [{ id: "1", enterprise_id: "100", enterprise_name: "E", name: "A 1", contract_id: "9", customer_id: "5", distrato_titulo: "77", distrato_data: "2026-12-14" }],
    anexos_mapa: [], usuarios: [],
    auditoria_logs: [{ timestamp: "2026-12-15", user_email: "op@x.com", action: "ANEXO_ENVIADO", unit_id: "1", details: { tag: "DISTRATO" } }]
  });
  const urls = [];
  const enviados = [];
  const r = await rot.rodar({ db, hoje: "2026-12-29", fetch: async (u) => { urls.push(u); return { ok: false, status: 405, text: async () => "" }; },
    push: { enviar: async (e) => { enviados.push(e); return {}; } } });
  assert.equal(r.naoConferidas, 1);
  assert.equal(r.pendentes, 0);
  assert.deepEqual(r.falhasSienge, { 405: 1 });
  assert.deepEqual(enviados, []);
  assert.ok(!/limit=/.test(urls[0]));
});
