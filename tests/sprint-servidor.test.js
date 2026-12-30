const test = require("node:test");
const assert = require("node:assert");
const core = require("../lib/sprint-servidor-core");
const D = require("../lib/dados-servidor");

const base = { modo: "ensaio", diaUtil: true, horaSP: 9, hoje: "2026-12-30", diaWebro: "2026-12-30", ultDia: "", ensaioDia: "" };

test("modo padrão é ensaio", () => {
  assert.strictEqual(core.modoDe(null), "ensaio");
  assert.strictEqual(core.modoDe({ servidor: "ligado" }), "ligado");
  assert.strictEqual(core.modoDe({ servidor: "xyz" }), "ensaio");
});

test("gera com o relatório da Webro de hoje e não repete no dia", () => {
  assert.strictEqual(core.decidir(base).acao, "gerar");
  assert.strictEqual(core.decidir({ ...base, ensaioDia: "2026-12-30" }).acao, "pular");
  assert.strictEqual(core.decidir({ ...base, modo: "ligado", ultDia: "2026-12-30" }).acao, "pular");
  assert.strictEqual(core.decidir({ ...base, modo: "ligado", ensaioDia: "2026-12-30" }).acao, "gerar");
});

test("espera a Webro até 12h, fim de semana e desligado não geram", () => {
  assert.strictEqual(core.decidir({ ...base, diaWebro: "2026-12-29" }).acao, "esperar");
  assert.strictEqual(core.decidir({ ...base, diaWebro: "", horaSP: 12 }).acao, "gerar");
  assert.strictEqual(core.decidir({ ...base, diaUtil: false }).acao, "pular");
  assert.strictEqual(core.decidir({ ...base, modo: "desligado" }).acao, "pular");
});

test("aviso de falha só no modo ligado, depois das 11h, uma vez", () => {
  assert.ok(core.deveAvisarFalha({ modo: "ligado", horaSP: 11, hoje: "d", falhaDia: "" }));
  assert.ok(!core.deveAvisarFalha({ modo: "ligado", horaSP: 10, hoje: "d", falhaDia: "" }));
  assert.ok(!core.deveAvisarFalha({ modo: "ensaio", horaSP: 12, hoje: "d", falhaDia: "" }));
  assert.ok(!core.deveAvisarFalha({ modo: "ligado", horaSP: 12, hoje: "d", falhaDia: "d" }));
  assert.match(core.textoFalha("30/12/2026", "fila-incompleta"), /incompleta/);
});

test("HTML de impressão: base, sem botões e sem o @page A4", () => {
  const h = core.htmlParaImpressao("<html><head><style>@page{size:A4 portrait;margin:5mm}</style></head><body>x</body></html>", "https://exemplo/");
  assert.match(h, /<base href="https:\/\/exemplo\/">/);
  assert.match(h, /\.no-print/);
  assert.doesNotMatch(h, /A4 portrait/);
});

test("cliente somente leitura recusa gravação, rpc e upload; libera a tabela permitida", async () => {
  const fake = {
    from: () => ({ select() { return this; }, insert: () => Promise.resolve({ data: "ok", error: null }) }),
    rpc: () => Promise.resolve({ data: "rpc" }),
    storage: { from: () => ({ upload: () => "subiu", createSignedUrl: () => "link" }) }
  };
  const bloqueios = [];
  const sb = D.somenteLeitura(fake, { tabelas: ["inadimplencia_snapshots"], bloqueios });
  const r1 = await sb.from("configuracoes").insert({}).select().single();
  assert.ok(r1.error);
  assert.strictEqual((await sb.from("inadimplencia_snapshots").insert({})).data, "ok");
  assert.ok((await sb.rpc("gravar_configuracoes")).error);
  assert.ok((await sb.storage.from("arquivos").upload("x")).error);
  assert.strictEqual(sb.storage.from("arquivos").createSignedUrl(), "link");
  assert.deepStrictEqual(bloqueios, ["insert configuracoes", "rpc gravar_configuracoes", "storage upload"]);
});
