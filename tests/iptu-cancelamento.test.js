// node --test tests/iptu-cancelamento.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const vm = require("vm");
const fs = require("fs");
const path = require("path");
const fonte = fs.readFileSync(path.join(__dirname, "../js/cobranca/iptu-cancelamento.js"), "utf8");

function montar(o) {
  const chamadas = { post: 0, get: 0, anexos: [], db: {} };
  const ctx = {
    console, Date, Math, JSON, Number, String, Array, Object, Promise, RegExp, encodeURIComponent, parseInt, isNaN, setTimeout,
    FormData: class { append() {} }, Blob: class {},
    fetch: async (url) => { chamadas.anexos.push(url); return { ok: true, text: async () => "" }; }
  };
  ctx.window = ctx;
  ctx.PagarReembolsoApp = {
    siengeJson: async () => { chamadas.post++; return { body: { id: 777 } }; },
    siengeUrl: (p) => "https://sienge" + p, siengeAuth: () => "x", hoje: () => "2026-12-23",
    departamentoTesouraria: async () => 5, garantirCentros: async () => {}, unidade: async () => null,
    get: async () => { chamadas.get++; return { results: o.jaExiste ? [{ id: 555, documentNumber: "IPTU 9001" }] : [] }; },
    rateio: async () => [{ costCenterId: 13200, percentage: 100 }]
  };
  ctx.FollowupCndApp = { itens: o.followup ? [{ saleId: "9001" }] : [], carregar: async () => {}, persistir: async () => {}, ccDe: () => ({ name: "Emp" }), empresaDe: () => ({ id: 13 }) };
  ctx.loadNexHistory = async () => [];
  ctx.sb = { from: () => ({
    upsert: async (row) => { chamadas.db[row.chave] = row.valor; return {}; },
    delete: () => ({ eq: async (c, v) => { delete chamadas.db[v]; return {}; } }),
    select: () => ({ like: async () => ({ data: Object.keys(chamadas.db).map((k) => ({ chave: k, valor: chamadas.db[k] })) }) })
  }) };
  vm.createContext(ctx);
  vm.runInContext(fonte, ctx);
  return { API: ctx.IptuCancelamento, chamadas };
}
const arq = (n) => ({ name: n + ".pdf", size: 10 });
const job = (estado, arquivos) => ({ client: { saleId: "9001", customerId: 1, costCenterId: "13200", unitName: "13200 - 01-01", companyId: 13 },
  iptu: Object.assign({ valor: 100, vencimento: "2027-01-10", credorId: 44, planoId: 9 }, arquivos || {}), resumo: {}, estado });

test("primeira vez: cria o título uma vez e guarda a data da tentativa", async () => {
  const { API, chamadas } = montar({ followup: true });
  const st = await API.executar(job(null, { cpd: arq("c"), boleto: arq("b"), extrato: arq("e") }));
  assert.equal(st.billId, "777");
  assert.equal(st.tentouEm, "2026-12-23");
  assert.equal(chamadas.post, 1);
  assert.equal(st.followup, true);
});

test("retomar com título já criado: não cria de novo e anexa só o que faltou", async () => {
  const { API, chamadas } = montar({ followup: true });
  const st = await API.executar(job({ billId: "777", tentouEm: "2026-12-20", anexos: { cpd: true, boleto: true }, unidade: {}, avisos: [], followup: true }, { extrato: arq("e") }));
  assert.equal(chamadas.post, 0);
  assert.equal(st.billId, "777");
  assert.equal(chamadas.anexos.filter((u) => /EXTRATO/.test(decodeURIComponent(u))).length, 1);
  assert.equal(chamadas.anexos.filter((u) => /CPD IPTU/.test(decodeURIComponent(u))).length, 0);
});

test("tentativa anterior sem resposta: acha o título no Sienge e não duplica", async () => {
  const { API, chamadas } = montar({ jaExiste: true, followup: true });
  const st = await API.executar(job({ billId: "", tentouEm: "2026-12-20", anexos: {}, unidade: {}, avisos: [] }, {}));
  assert.equal(chamadas.post, 0);
  assert.equal(st.billId, "555");
  assert.ok(st.avisos.some((a) => /já estava no Sienge/.test(a)));
});

test("follow-up CND sem o título: aviso de faltou, sem travar", async () => {
  const { API } = montar({ followup: false });
  const st = await API.executar(job(null, { cpd: arq("c"), boleto: arq("b"), extrato: arq("e") }));
  assert.equal(st.followup, "faltou");
  assert.ok(st.avisos.some((a) => /Follow-up CND: faltou/.test(a)));
});

test("pendentes: guarda, lista o que falta e remove", async () => {
  const { API } = montar({});
  const j = job({ billId: "777", tentouEm: "2026-12-20", anexos: { cpd: true, boleto: true }, unidade: { boleto: true }, avisos: [], faltas: ["EXTRATO DIVIDA IPTU (arquivo não encontrado)", "NEX ENVIADA: erro"] });
  assert.equal(await API.guardarPendente(j), true);
  const L = await API.listarPendentes();
  assert.equal(L.length, 1);
  const f = API.faltandoDe(L[0]);
  assert.equal(f.titulo, false);
  assert.deepEqual(f.arquivos.map((a) => a.k), ["extrato"]);
  assert.deepEqual(f.outros, ["NEX ENVIADA: erro"]);
  assert.equal(JSON.stringify(L[0]).indexOf("size"), -1);
  await API.removerPendente("9001");
  assert.equal((await API.listarPendentes()).length, 0);
});
