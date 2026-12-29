"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { cruzar, mesmoEmp } = require("../lib/comissao-webro-core");

const cv = [{ contrato: "1", empreendimento: "Taguai - Jardim dos Ipês III", unidade: "D-190", pagador: "Cliente Antigo Silva", mouraValor: 4579.79,
  programacao: [{ valor: 1622.26 }, { valor: 1478.76 }, { valor: 1478.77 }] }];
const linha = (v, p) => ({ empreendimento: "TAGUAÍ - JARDIM DOS IPÊS III - 17701", unidade: "BLOCO 01 - D-190", pagador: "Cliente Novo Souza", comissao: v, disponivel: v, status: "disponivel", parcela: p });

test("contrato aditado: liga pela unidade quando o cliente da Webro é outro", () => {
  const r = cruzar(cv, { linhas: [linha(1622.26, "1"), linha(1478.76, "2")] });
  assert.strictEqual(r.soWebro.length, 0);
  assert.strictEqual(r.contratos[0].situacao, "disponivel");
  assert.strictEqual(r.contratos[0].disponivel, 3101.02);
  assert.match(r.contratos[0].motivo, /ligado pela unidade/);
});

test("valor que não é comissão continua sem ligar", () => {
  const r = cruzar(cv, { linhas: [linha(999.99, "1")] });
  assert.strictEqual(r.soWebro.length, 1);
  assert.strictEqual(r.contratos[0].situacao, "a_receber");
});

test("mesmo empreendimento pelo código ou pelo nome", () => {
  assert.ok(mesmoEmp("TAGUAÍ - JARDIM DOS IPÊS III - 17701", "Taguai - Jardim dos Ipês III"));
  assert.ok(!mesmoEmp("TAGUAI - JARDIM DOS IPÊS II - 12800", "Taguai - Jardim dos Ipês III - 17701"));
});

test("nome sem código: II não casa com III", () => {
  assert.ok(!mesmoEmp("TAGUAI - JARDIM DOS IPÊS II", "Taguai - Jardim dos Ipês III"));
  assert.ok(mesmoEmp("TAGUAI - JARDIM DOS IPÊS III", "Taguai - Jardim dos Ipês III"));
});
