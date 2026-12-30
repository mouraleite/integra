const test = require("node:test");
const assert = require("node:assert");
const C = require("../../js/nucleo/central-email-cadencia");
const g5 = { id: "a", tag: "5", diasVencido: 5, status: "aprovado", destino: "contrato" };
const g15 = { id: "b", tag: "5", diasVencido: 15, status: "aprovado", destino: "contrato" };
const g25 = { id: "c", tag: "5", diasVencido: 25, status: "aprovado", destino: "contrato" };
const outro = { id: "d", tag: "8.5", diasVencido: 5, status: "aprovado", destino: "fixo" };
const gat = () => "dias_vencido", sit = () => "inadimplentes";
const G = C.grupo(g15, [g25, outro, g5, g15], gat, sit);

test("grupo: mesma tag, ordenado por dias, sem template fixo", () => {
  assert.deepStrictEqual(G.map((x) => x.id), ["a", "b", "c"]);
  assert.deepStrictEqual(C.grupo(outro, [outro, g5], gat, sit), []);
});
test("forçar: cliente com 30 dias recebe só o de 25", () => {
  assert.strictEqual(C.forcarPode(g5, G, 30, [], "2027-01-04"), false);
  assert.strictEqual(C.forcarPode(g15, G, 30, [], "2027-01-04"), false);
  assert.strictEqual(C.forcarPode(g25, G, 30, [], "2027-01-04"), true);
  assert.strictEqual(C.forcarPode(g5, G, 12, [], "2027-01-04"), true);
  assert.strictEqual(C.forcarPode(g5, G, 3, [], "2027-01-04"), false);
});
test("forçar: quem recebeu passo do grupo há menos de 10 dias fica de fora", () => {
  const h = [{ templateId: "a", dia: "2027-01-01" }];
  assert.strictEqual(C.forcarPode(g15, G, 16, h, "2027-01-05"), false);
  assert.strictEqual(C.forcarPode(g15, G, 16, h, "2027-01-11"), true);
});
test("régua: forçado o de 5 com 12 dias, o de 15 espera 10 dias e depois alcança", () => {
  const h = [{ templateId: "a", dia: "2027-01-04" }];
  // dia 15 do atraso (3 dias depois): segura, mesmo sendo o dia exato
  assert.strictEqual(C.reguaPode(g15, G, 15, h, "2027-01-07", true), false);
  // 10 dias depois do envio forçado: atraso 22, passou do dia exato, recebe
  assert.strictEqual(C.reguaPode(g15, G, 22, h, "2027-01-14", false), true);
  // o de 25 não pula o de 15
  assert.strictEqual(C.reguaPode(g25, G, 25, h, "2027-01-17", true), false);
});
test("régua: depois do 15 (dia 22), o 25 sai 10 dias depois", () => {
  const h = [{ templateId: "a", dia: "2027-01-04" }, { templateId: "b", dia: "2027-01-14" }];
  assert.strictEqual(C.reguaPode(g25, G, 25, h, "2027-01-17", true), false);
  assert.strictEqual(C.reguaPode(g25, G, 32, h, "2027-01-24", false), true);
  assert.strictEqual(C.reguaPode(g15, G, 32, h, "2027-01-24", false), false);
});
test("régua normal: sem envio recente do grupo vale o dia exato", () => {
  assert.strictEqual(C.reguaPode(g5, G, 5, [], "2027-01-04", true), true);
  assert.strictEqual(C.reguaPode(g5, G, 6, [], "2027-01-04", false), false);
  const velho = [{ templateId: "c", dia: "2026-09-01" }];
  assert.strictEqual(C.reguaPode(g5, G, 5, velho, "2027-01-04", true), true);
});
test("régua: fluxo normal 5 → 15 → 25 continua saindo no dia exato", () => {
  assert.strictEqual(C.reguaPode(g15, G, 15, [{ templateId: "a", dia: "2027-01-01" }], "2027-01-11", true), true);
  assert.strictEqual(C.reguaPode(g25, G, 25, [{ templateId: "a", dia: "2027-01-01" }, { templateId: "b", dia: "2027-01-11" }], "2027-01-21", true), true);
});
test("régua: cliente pagou depois do 25 e voltou a atrasar: recomeça no 5", () => {
  const h = [{ templateId: "c", dia: "2027-01-01" }];
  assert.strictEqual(C.reguaPode(g5, G, 5, h, "2027-01-20", true), true);
  assert.strictEqual(C.reguaPode(g15, G, 15, h, "2027-01-20", true), true);
});
