"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { classificarBaixa } = require("../js/comercial/comissao-baixas");

const cv = { mouraValor: 2716.11, programacao: [{ valor: 905.37 }, { valor: 905.37 }, { valor: 905.37 }] };
const parcelas = [
  { numero: 3, vencimento: "2026-12-30", valores: [355.39, 357.1], aberta: true, pagaEm: [] },
  { numero: 2, vencimento: "2026-11-30", valores: [400], aberta: false, pagaEm: ["2026-12-28"] }
];

test("valor da comissão do CV é comissão validada", () => {
  const r = classificarBaixa({ valor: 2716.12, data: "2026-12-28", tipo: "COM" }, { achado: true, parcelas, cv });
  assert.strictEqual(r.validada, "Sim");
  assert.strictEqual(r.aviso, "");
});

test("parcela da programação da comissão também vale", () => {
  assert.strictEqual(classificarBaixa({ valor: 905.37, tipo: "" }, { achado: true, parcelas, cv }).validada, "Sim");
});

test("valor igual a parcela em aberto é parcela a baixar, com aviso quando veio como COM", () => {
  const r = classificarBaixa({ valor: 355.39, data: "2026-12-28", tipo: "COM" }, { achado: true, parcelas, cv });
  assert.strictEqual(r.validada, "Não");
  assert.match(r.conclusao, /a baixar/);
  assert.match(r.aviso, /parcela do cliente/);
});

test("parcela paga na data da baixa é parcela já baixada", () => {
  assert.match(classificarBaixa({ valor: 400, data: "2026-12-28" }, { achado: true, parcelas, cv }).conclusao, /já baixada/);
});

test("contrato não achado ou valor sem par fica para verificar", () => {
  assert.strictEqual(classificarBaixa({ valor: 10 }, { achado: false }).validada, "Verificar");
  assert.strictEqual(classificarBaixa({ valor: 10 }, { achado: true, parcelas, cv }).validada, "Verificar");
  assert.strictEqual(classificarBaixa({ valor: 10 }, { achado: true, parcelas, cv: null }).validada, "Verificar");
});

test("comissão e parcela com o mesmo valor fica para verificar", () => {
  const r = classificarBaixa({ valor: 355.39 }, { achado: true, parcelas, cv: { mouraValor: 355.39, programacao: [] } });
  assert.strictEqual(r.validada, "Verificar");
});

test("parcela do Sienge: saldo zero é paga, saldo positivo é aberta", () => {
  const { parcelaSienge, isoData, numero, mesmaUnidade } = require("../js/comercial/comissao-baixas");
  assert.strictEqual(parcelaSienge({ installmentNumber: 1, dueDate: "2026-11-30", originalValue: 400, balanceDue: 0, receipts: [{ paymentDate: "2026-12-28" }] }).aberta, false);
  assert.strictEqual(parcelaSienge({ installmentNumber: 2, originalValue: 400, balanceDue: 400 }).aberta, true);
  assert.strictEqual(isoData("28/12/2026"), "2026-12-28");
  assert.strictEqual(numero("2.716,11"), 2716.11);
  assert.ok(mesmaUnidade("BLOCO 01 - A14-319", "A14-319"));
});

test("comissão parcelada: cruza com as parcelas da comissão na Webro", () => {
  const webro = [{ parcela: "1", comissao: "158.96" }, { parcela: "2", comissao: "158.76" }, { parcela: "3", comissao: "158.76" },
    { parcela: "4", comissao: "158.76" }, { parcela: "4", comissao: "357.21", vencimento: "2026-12-10", pagamento: "2026-12-01" }];
  const r = classificarBaixa({ valor: 357.21, data: "2026-12-28", tipo: "COM" }, { achado: true, parcelas: [], cv: { mouraValor: 992.25, programacao: [] }, webro });
  assert.strictEqual(r.validada, "Sim");
  assert.match(r.conclusao, /Comissão parcelada: parcela 4/);
  assert.match(r.conclusao, /confere/);
});

test("avisa parcela vencida no Sienge de outro valor sem mudar a validação", () => {
  const r = classificarBaixa({ valor: 1478.76, data: "2026-12-28", tipo: "COM" }, { achado: true,
    parcelas: [{ numero: 1, vencimento: "2026-11-20", valores: [1184.82], aberta: true, pagaEm: [] }, { numero: 2, vencimento: "2026-12-20", valores: [1184.82], aberta: true, pagaEm: [] }],
    cv: { mouraValor: 4579.79, programacao: [{ valor: 1622.26 }, { valor: 1478.76 }] } });
  assert.strictEqual(r.validada, "Sim");
  assert.match(r.aviso, /2 parcela\(s\) vencida\(s\) no Sienge \(mais antiga em 20\/11\/2026\)/);
});

test("comissão parcelada inconclusiva: soma da Webro não confere com o CV vira Verificar", () => {
  const r = classificarBaixa({ valor: 200, data: "2026-12-22", tipo: "" }, {
    achado: true, cv: { mouraValor: 150, programacao: [] }, parcelas: [],
    webro: [{ parcela: 1, comissao: 220 }, { parcela: 2, comissao: 200 }],
  });
  assert.strictEqual(r.validada, "Verificar");
  assert.match(r.conclusao, /^Provável comissão, conferir/);
  assert.match(r.conclusao, /não confere/);
});
