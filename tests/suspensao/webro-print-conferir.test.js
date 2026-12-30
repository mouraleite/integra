const test = require("node:test");
const assert = require("node:assert");
const { conferir } = require("../../api/_lib/webro-print-conferir");

const esp = { empreendimentoId: "1001", unidade: "C-31", cliente: "CLIENTE EXEMPLO UM", cpf: "111.222.333-44" };
const base = () => ({ eh_tela_parcelas_webro: true, empreendimento_codigo: "1001", unidade: "C-31", cliente_nome: "CLIENTE EXEMPLO UM", cliente_cpf: "111.222.333-44",
  parcelas: [{ numero: "1", status: "Cancelado" }, { numero: "2", status: "Cancelado" }] });

test("aceita print com todas as parcelas canceladas e dados do título", () => {
  assert.deepStrictEqual(conferir(base(), esp).valido, true);
});
test("unidade com centro de custo na frente vale", () => {
  assert.strictEqual(conferir(base(), Object.assign({}, esp, { unidade: "1001 - C-31" })).valido, true);
});
test("recusa parcela não cancelada", () => {
  const l = base(); l.parcelas[1].status = "Em aberto";
  const r = conferir(l, esp);
  assert.strictEqual(r.valido, false);
  assert.match(r.motivos.join(" "), /sem status Cancelado/);
});
test("recusa unidade, empreendimento e cliente diferentes", () => {
  const l = Object.assign(base(), { unidade: "C-32", empreendimento_codigo: "1002", cliente_nome: "OUTRA PESSOA", cliente_cpf: "999.888.777-66" });
  const r = conferir(l, esp);
  assert.strictEqual(r.valido, false);
  assert.strictEqual(r.motivos.length, 3);
});
test("recusa quando não é a tela da Webro ou sem parcelas", () => {
  const r = conferir(Object.assign(base(), { eh_tela_parcelas_webro: false, parcelas: [] }), esp);
  assert.strictEqual(r.valido, false);
});
