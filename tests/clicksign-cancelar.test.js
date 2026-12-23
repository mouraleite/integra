// 23/12/2026: cancelamento na Clicksign. Ninguém assinou → qualquer um; alguém assinou → ADM principal (operador pede).
// Tudo em stub: nenhuma chamada real à Clicksign nem ao banco.
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { EventEmitter } = require("events");
const https = require("https");

process.env.CLICKSIGN_ACCESS_TOKEN = "token-de-teste";
const raiz = path.join(__dirname, "..");
const linhas = {};
const chamadas = [];
let assinadosAgora = [];
const admins = new Set(["adm@x"]);

require.cache[require.resolve(path.join(raiz, "lib/integra-auth"))] = { loaded: true, exports: {
  cadastrosAtivos: async (e) => [{ perfil: admins.has(e) ? "ADMINISTRADOR PRINCIPAL" : "TIME RELACIONAMENTO" }],
  ehPerfilAdminPrincipal: (p) => p === "ADMINISTRADOR PRINCIPAL"
} };
require.cache[require.resolve(path.join(raiz, "lib/dados-servidor"))] = { loaded: true, exports: {
  tabela: () => ({
    listar: async () => Object.keys(linhas).map((id) => ({ id, clicksign: linhas[id] })),
    gravar: async (id, v) => { linhas[id] = JSON.parse(JSON.stringify(v.clicksign)); }
  })
} };
https.request = (op, cb) => {
  const req = new EventEmitter();
  req.setTimeout = () => {};
  req.end = () => {
    chamadas.push(op.method + " " + op.path);
    let corpo = {};
    if (/events\?filter%5Bname%5D=sign$/.test(op.path)) corpo = { data: assinadosAgora.map((e) => ({ attributes: { data: { signer: { email: e } } } })) };
    else if (/events/.test(op.path)) corpo = { data: [] };
    else if (op.method === "GET") corpo = { data: { attributes: { status: "running" } } };
    const res = new EventEmitter();
    res.statusCode = 200;
    cb(res);
    res.emit("data", Buffer.from(JSON.stringify(corpo)));
    res.emit("end");
  };
  return req;
};
const handler = require("../api/_lib/clicksign");

async function chamar(email, body) {
  let status = 0, json = null;
  const res = { setHeader() {}, writeHead(c) { status = c; }, end(t) { json = JSON.parse(t || "null"); }, set statusCode(v) { status = v; }, get statusCode() { return status; } };
  await handler({ method: "POST", integraEmail: email, body }, res);
  return { status, json };
}
function novoDoc() {
  for (const k of Object.keys(linhas)) delete linhas[k];
  linhas.d1 = { envelopeId: "env1", documentId: "doc1", status: "running", assinados: [] };
  chamadas.length = 0;
}

test("regra pura", () => {
  const r = handler.regraCancelamento;
  assert.deepStrictEqual([r({ assinados: 0 }), r({ assinados: 1 }), r({ assinados: 1, admin: true }), r({ assinados: 1, admin: true, forcar: true })],
    ["cancelar", "pedir", "confirmar", "cancelar"]);
});

test("ninguém assinou: operador cancela", async () => {
  novoDoc(); assinadosAgora = [];
  const r = await chamar("op@x", { acao: "cancelar", envelopeId: "env1", motivo: "e-mail errado" });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(linhas.d1.status, "canceled");
  assert.strictEqual(linhas.d1.canceladoPor, "op@x");
  assert.ok(chamadas.some((c) => /^PATCH .*documents\/doc1$/.test(c)));
});

test("alguém assinou (lido na hora): operador recebe precisaPedir, pede, e o admin cancela fechando o pedido", async () => {
  novoDoc(); assinadosAgora = ["cliente@x"];
  let r = await chamar("op@x", { acao: "cancelar", envelopeId: "env1", motivo: "e-mail errado" });
  assert.strictEqual(r.status, 403);
  assert.strictEqual(r.json.precisaPedir, true);
  assert.ok(!chamadas.some((c) => /^PATCH/.test(c)));
  r = await chamar("op@x", { acao: "pedir-cancelamento", envelopeId: "env1", motivo: "e-mail do cônjuge errado", nome: "Operador" });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(linhas.d1.pedidoCancelamento.por, "op@x");
  r = await chamar("op@x", { acao: "pedir-cancelamento", envelopeId: "env1", motivo: "de novo" });
  assert.strictEqual(r.status, 409);
  r = await chamar("adm@x", { acao: "cancelar", envelopeId: "env1", motivo: "pedido do operador" });
  assert.strictEqual(r.status, 409);
  assert.strictEqual(r.json.precisaConfirmar, true);
  r = await chamar("adm@x", { acao: "cancelar", envelopeId: "env1", motivo: "pedido do operador", forcar: true });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(linhas.d1.status, "canceled");
  assert.strictEqual(linhas.d1.pedidoCancelamento.decidido, "cancelado");
});

test("recusar só para o admin; pedir sem assinatura é recusado", async () => {
  novoDoc(); assinadosAgora = [];
  let r = await chamar("op@x", { acao: "pedir-cancelamento", envelopeId: "env1", motivo: "teste" });
  assert.strictEqual(r.status, 409);
  assinadosAgora = ["cliente@x"];
  await chamar("op@x", { acao: "pedir-cancelamento", envelopeId: "env1", motivo: "e-mail errado" });
  r = await chamar("op@x", { acao: "recusar-cancelamento", envelopeId: "env1" });
  assert.strictEqual(r.status, 403);
  r = await chamar("adm@x", { acao: "recusar-cancelamento", envelopeId: "env1" });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(linhas.d1.pedidoCancelamento.decidido, "recusado");
  assert.strictEqual(linhas.d1.status, "running");
});
