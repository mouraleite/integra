// 23/12/2026: CPF de teste no cadastro pelo bot: tudo vai para o e-mail de teste e nada chega ao Sienge (dados fictícios).
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const stub = (rel, exp) => { const f = require.resolve(rel); require.cache[f] = { id: f, filename: f, loaded: true, exports: exp }; };

const linhas = {};
let seq = 0;
function q(tab) {
  const st = { f: [] };
  const run = async () => {
    const all = Object.values(linhas).filter((r) => st.f.every(([k, v]) => (Array.isArray(v) ? v.includes(r[k]) : String(r[k]) === String(v))));
    return all;
  };
  const api = {
    select() { return api; }, eq(k, v) { st.f.push([k, v]); return api; }, in(k, v) { st.f.push([k, v]); return api; }, order() { return api; },
    limit() { return run().then((d) => ({ data: d })); },
    maybeSingle: async () => ({ data: (await run())[0] || null }),
    insert(row) { const id = "p" + (++seq); linhas[id] = Object.assign({ id }, row); return { select: () => ({ single: async () => ({ data: { id } }) }) }; },
    update(upd) { return { eq: async (k, v) => { if (tab === "cliente_pedidos") Object.assign(linhas[v], upd); return {}; } }; },
    upsert: async () => ({})
  };
  return api;
}
stub("../lib/supabase-admin", { supabaseAdmin: () => ({ from: q, storage: { from: () => ({ upload: async () => ({}), createSignedUrl: async () => ({ data: { signedUrl: "u" } }), download: async () => ({}) }) } }) });
const mails = [], envelopes = [], sienge = [];
const CPF_TESTE = "11111111111", CPF = "22222222222";
let emailTeste = "teste@exemplo.com";
stub("../api/_lib/cliente-config", { lerConfig: async () => ({ cadastro: { validadeMeses: 12, intervaloEnderecoDias: 90, comprovanteMaxDias: 90, prazoAssinaturaHoras: 48, remetente: "r@exemplo.com", emailTeste }, seguranca: { codigoMin: 10 } }) });
stub("../api/_lib/cliente", {
  _validarCadastro: (b, v) => v,
  _cadastro: {
    cpfDeTeste: (c) => c === CPF_TESTE, emailAtual: async () => "sienge@exemplo.com", clientesDoCpf: async () => [{ id: 1 }],
    siengeGet: async () => ({}), lerCadastro: () => ({ email: "sienge@exemplo.com", telefones: [], endereco: {} }),
    siengeEscrever: async (...a) => { sienge.push(a); }, anexarNoCliente: async (...a) => { sienge.push(a); return { ok: true, nome: "x" }; },
    CADASTRO_SIENGE: { telefones: () => ["PUT", "/x"] }, corpoSienge: () => ({}), mascararEmail: (e) => e, registrar: async () => {},
    sendMail: async (m) => { mails.push(m); }, EMAIL_RELACIONAMENTO: "r@exemplo.com", textoCadastro: () => ""
  }
});
stub("../api/_lib/clicksign", { enviarEnvelope: async (o) => { envelopes.push(o); return { envelopeId: "e", documentId: "d", assinantes: [], prazo: "" }; } });
stub("../lib/pdf-texto", { pdfTexto: () => new Uint8Array([1]) });
stub("../lib/push", { enviar: async () => {} });
const B = require("../api/_lib/cliente-cadastro-bot");
const sess = (cpf) => ({ cpf, nome: "Cliente Teste", customer_ids: ["1"] });
const codigoDo = (m) => (String(m.subject).match(/(\d{6})/) || [])[1];

test("CPF de teste: código e termo vão para o e-mail de teste e o fim não toca no Sienge", async () => {
  const s = sess(CPF_TESTE);
  const i = await B.acao("cad-iniciar", s, { fluxo: "telefone" });
  assert.ok(i.ok);
  assert.strictEqual(linhas[i.pedido].detalhe.cpfDeTeste, true);
  const c = await B.acao("cad-tel-codigo", s, { pedido: i.pedido, telefones: [{ numero: "1", principal: true }] });
  assert.ok(c.ok);
  const m = mails.pop();
  assert.strictEqual(m.to, emailTeste);
  const t = await B.acao("cad-tel-confirmar", s, { pedido: i.pedido, codigo: codigoDo(m) });
  assert.ok(t.ok, JSON.stringify(t));
  assert.strictEqual(envelopes.pop().assinantes[0].email, emailTeste);
  const r = await B.gravar(linhas[i.pedido]);
  assert.strictEqual(r.teste, true);
  assert.strictEqual(sienge.length, 0);
  assert.strictEqual(linhas[i.pedido].status, "concluido");
  assert.strictEqual(mails.pop().to, emailTeste);
});

test("CPF comum continua usando o e-mail do Sienge", async () => {
  const s = sess(CPF);
  const i = await B.acao("cad-iniciar", s, { fluxo: "telefone" });
  await B.acao("cad-tel-codigo", s, { pedido: i.pedido, telefones: [{ numero: "1", principal: true }] });
  assert.strictEqual(mails.pop().to, "sienge@exemplo.com");
});

test("CPF de teste sem e-mail de teste configurado não começa a troca", async () => {
  emailTeste = "";
  const r = await B.acao("cad-iniciar", sess(CPF_TESTE), { fluxo: "email" });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.motivo, "teste_sem_email");
});
