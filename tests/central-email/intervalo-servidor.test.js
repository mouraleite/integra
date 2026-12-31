const test = require("node:test");
const assert = require("node:assert");
const path = require("path");

// tabela("central_email_envios") simulada: guarda os filtros pedidos e devolve a lista dada.
const dadosPath = require.resolve(path.join(__dirname, "../../lib/dados-servidor"));
const real = require(dadosPath);
let lista = [], pedido = null;
require.cache[dadosPath].exports = Object.assign({}, real, {
  tabela: () => ({ listar: async (o) => { pedido = o; return lista; } })
});
delete require.cache[require.resolve(path.join(__dirname, "../../api/_lib/central-email-enviar.js"))];
const { comunicadoRecente } = require("../../api/_lib/central-email-enviar.js");

const templates = [
  { id: "cob", publico: { situacao: "inadimplentes" } },
  { id: "fixo", publico: { situacao: "inadimplentes" }, destino: "fixo" },
  { id: "adim", publico: { situacao: "adimplentes" } }
];

test("comunicadoRecente: pede só o período do intervalo e acha o comunicado de cobrança", async () => {
  lista = [{ templateId: "cob", status: "enviado", dia: "2027-01-08" }];
  const r = await comunicadoRecente("123", "2027-01-11", 7, templates);
  assert.strictEqual(r.dia, "2027-01-08");
  assert.deepStrictEqual(pedido.filtros.find((f) => f[0] === "dia" && f[1] === "gte"), ["dia", "gte", "2027-01-05"]);
  assert.deepStrictEqual(pedido.filtros.find((f) => f[0] === "customer_id"), ["customer_id", "eq", "123"]);
});

test("comunicadoRecente: teste, interno (fixo) e adimplentes não contam", async () => {
  lista = [
    { templateId: "cob", status: "enviado", dia: "2027-01-10", teste: true },
    { templateId: "fixo", status: "enviado", dia: "2027-01-10" },
    { templateId: "adim", status: "enviado", dia: "2027-01-10" }
  ];
  assert.strictEqual(await comunicadoRecente("123", "2027-01-11", 7, templates), null);
});

test("comunicadoRecente: intervalo 0 não consulta nada", async () => {
  pedido = null;
  assert.strictEqual(await comunicadoRecente("123", "2027-01-11", 0, templates), null);
  assert.strictEqual(pedido, null);
});
