const test = require("node:test");
const assert = require("node:assert");
const C = require("../lib/cv-sienge-core");

test("tabela em uso por empreendimento vem das reservas, a mais recente primeiro, sem dados do cliente", () => {
  let a = C.juntarTabelas([
    { idtabela: "10", tipo_tabela: "Tab A", referencia_data: "2026-11-01 10:00", codigointerno_empreendimento: "900", cpf: "x" },
    { idtabela: "11", tipo_tabela: "Tab B", referencia_data: "2026-12-20", codigointerno_empreendimento: "900" }
  ], {});
  a = C.juntarTabelas([{ idtabela: "10", referencia_data: "2026-10-01", codigointerno_empreendimento: "900" }, { idtabela: "0", codigointerno_empreendimento: "901" }], a);
  const f = C.fecharTabelas(a);
  assert.strictEqual(f["900"][0].id, "11");
  assert.strictEqual(f["900"][1].qtd, 2);
  assert.strictEqual(f["900"][1].data, "2026-11-01");
  assert.ok(!f["901"]);
  assert.ok(!JSON.stringify(f).includes("cpf"));
});

test("descoberta das séries: só GET, grava status e nomes de campos, nunca valores", async () => {
  const E = require("../api/_lib/cv-estoque");
  const chamadas = []; let gravado = null;
  const cv = async (c, q) => { chamadas.push(c); return c.includes("seriestabeladepreco") ? { status: 200, json: { dados: [{ idserie: 1, nome: "Mensal", valor: 999 }] } } : { status: 404, json: null }; };
  await E.diagnosticoSeries({ "900": [{ id: "11", data: "2026-12-20" }], "901": [{ id: "7", data: "2026-12-01" }] }, Date.now() + 60000, { cv, gravar: async (d, v) => { gravado = { d, v }; } });
  assert.strictEqual(gravado.d, "cv_series_diag");
  assert.strictEqual(gravado.v.idtabela, "11");
  const ok = gravado.v.res.find((r) => r.status === 200);
  assert.ok(ok.campos.includes("dados[].nome"));
  assert.ok(!JSON.stringify(gravado.v).includes("999") && !JSON.stringify(gravado.v).includes("Mensal"));
  assert.ok(chamadas.every((c) => c.startsWith("/v1/")));
});
