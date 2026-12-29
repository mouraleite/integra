"use strict";
const test = require("node:test");
const assert = require("node:assert");

test("ficha nova: Dados do cliente com tags balanceadas", () => {
  global.window = global.window || {};
  global.document = global.document || { addEventListener() {}, getElementById() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; } };
  global.localStorage = { getItem() { return null; }, setItem() {} };
  require("../js/cobranca/ficha-nova.js");
  const F = window.FichaNova;
  F.htmlConta = () => "";
  F.nomeEmpresa = () => "1 - EMPRESA";
  const d = { cc: "100", empreendimento: "EMP", unidade: "A-1", area: "300 m²", registro: "R", matricula: "M", empresa: 1, pmp: 10,
    cad: { telefones: [{ num: "(11) 90000-0000", principal: true }], email: "x@x.com", cpf: "000", cpfDig: "000", idade: "40", profissao: "p", civil: "c",
      endereco: "RUA A, 10, CENTRO, Cidade/SP - CEP: 18890000", avisosEnd: ["aviso"], conjugeCampos: [], representanteCampos: [] } };
  const h = F.htmlDados(d);
  const n = (re) => (h.match(re) || []).length;
  assert.strictEqual(n(/<div\b/g), n(/<\/div>/g));
  assert.strictEqual(n(/<details\b/g), n(/<\/details>/g));
});
