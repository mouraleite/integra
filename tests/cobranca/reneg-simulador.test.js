const test = require("node:test");
const assert = require("node:assert");
const S = require("../../js/cobranca/reneg-simulador.js");
const T = require("../../api/_lib/cliente.js")._teste;

const R = { total: 2000, taxa: 0.01, parcelaAtual: 800 };

test("entrada fica entre o mínimo e o máximo da modalidade", () => {
  const p = { mod: "somar", sinalMin: 30, sinalMax: 100, maxParcelas: 6 };
  assert.strictEqual(S.calcular(R, p, { valor: 10 }).sinal, 600);
  assert.strictEqual(S.calcular(R, p, { valor: 5000 }).sinal, 2000);
  assert.strictEqual(S.calcular(R, p, {}).pct, 30);
});

test("somar: saldo repartido no número de parcelas escolhido, sem passar do máximo", () => {
  const p = { mod: "somar", sinalMin: 30, sinalMax: 100, maxParcelas: 6 };
  const r = S.calcular(R, p, { n: 9 });
  assert.strictEqual(r.n, 6);
  assert.strictEqual(r.parcela, Math.round(S.pmt(1400, 0.01, 6) * 100) / 100);
});

test("acordo separado: parcela do acordo não passa do teto da parcela atual", () => {
  const p = { mod: "deslocar", sinalMin: 30, sinalMax: 100, tetoPct: 110 };
  const r = S.calcular(R, p, {});
  assert.ok(r.parcela <= 880 + 0.01);
  assert.ok(r.nMin >= 2);
});

test("cartão usa a tabela da maquininha pela bandeira", () => {
  const p = { mod: "cartao", maxParcelas: 3, tabela: [{ n: 3, bandeira: "eloAmex", cobrado: 2100, parcela: 700, taxa: 4.8, repassa: true }] };
  const r = S.calcular(R, p, { n: 3, bandeira: "eloAmex" });
  assert.strictEqual(r.parcela, 700);
  assert.strictEqual(r.cartao.cobrado, 2100);
});

test("servidor: o cliente recebe só as liberadas; a equipe recebe todas com o motivo", () => {
  const regras = { bloqueio: 24, mods: { diluir: { pctPagoMin: 40, pmpMax: 15, sinalMin: 30, sinalMinValor: 500 }, deslocar: { pctPagoMin: 50, maxAcordos: 1, sinalMin: 30, tetoParcelaPct: 110, sinalMinValor: 500 }, somar: { pctPagoMax: 30, sinalMin: 30, maxParcelas: 6, sinalMinValor: 500 } } };
  const abertas = [{ id: 1, venc: "2026-10-10", valor: 800 }, { id: 2, venc: "2027-01-10", valor: 800 }];
  const base = { todas: [], abertas, extratoB: null, regras: JSON.parse(JSON.stringify(regras)), hoje: "2026-12-24", qtdPagas: 20, dataContrato: "2024-01-10", cartao: null, juridico: false };
  const cli = T.avaliarReneg(base);
  assert.deepStrictEqual(cli.propostas.map((p) => p.mod), ["somar", "cartao"]);
  assert.strictEqual(cli.equipe, null);
  const eq = T.avaliarReneg(Object.assign({}, base, { regras: JSON.parse(JSON.stringify(regras)), modoEquipe: true }));
  assert.deepStrictEqual(eq.equipe.modalidades.map((m) => m.mod), ["somar", "diluir", "deslocar", "cartao"]);
  assert.deepStrictEqual(eq.equipe.modalidades.map((m) => m.liberada), [true, false, false, true]);
  assert.ok(eq.equipe.modalidades[2].motivo.indexOf("50%") >= 0);
  const novo = T.avaliarReneg(Object.assign({}, base, { regras: JSON.parse(JSON.stringify(regras)), qtdPagas: 3, modoEquipe: true }));
  assert.strictEqual(novo.propostas.length, 0);
  assert.ok(novo.equipe.geral);
  assert.ok(novo.equipe.modalidades.every((m) => !m.liberada));
});
