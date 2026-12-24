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
