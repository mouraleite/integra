// 23/12/2026: sugestão do de-para do parceiro pelos lançamentos contábeis (dados fictícios).
const test = require("node:test");
const assert = require("node:assert");
const C = require("../lib/depara-sugestao-core");
const S = require("../api/_lib/depara-sugestao")._t;

test("título e origem do lançamento", () => {
  assert.strictEqual(C.tituloDa("Título 123"), "123");
  assert.strictEqual(C.tituloDa("Titulo: 45 parcela 2"), "45");
  assert.strictEqual(C.tituloDa("Tít. 9"), "9");
  assert.strictEqual(C.tituloDa("Nota 12"), "");
  assert.strictEqual(C.tipoDaOrigem("Contas a pagar"), "pagar");
  assert.strictEqual(C.tipoDaOrigem("Contas a Receber"), "receber");
  assert.strictEqual(C.tipoDaOrigem("Movimento bancário"), "");
});

function cenario() {
  const titulos = {};
  const lancs = [];
  // 5 planos de despesa no centro 101; todos pagos ao fornecedor (conta genérica F) pelo banco (B).
  ["p1", "p2", "p3", "p4", "p5"].forEach((plano, i) => {
    for (let k = 0; k < 3; k++) {
      const tit = String(i * 10 + k);
      titulos["pagar|" + tit] = { tipo: "pagar", cats: [{ cc: "101", plano, nome: "Plano " + plano }] };
      lancs.push({ d: "2026-0" + (k + 7) + "-10", deb: "D" + plano, cre: "F", tipo: "pagar", tit, ccs: ["101"] });
      lancs.push({ d: "2026-0" + (k + 7) + "-20", deb: "F", cre: "B", tipo: "pagar", tit, ccs: [] });
    }
  });
  // p1 também teve uma vez outra conta.
  titulos["pagar|900"] = { tipo: "pagar", cats: [{ cc: "101", plano: "p1", nome: "Plano p1" }] };
  lancs.push({ d: "2026-09-01", deb: "Dx", cre: "F", tipo: "pagar", tit: "900", ccs: ["101"] });
  // receita: conta de resultado no crédito.
  titulos["receber|500"] = { tipo: "receber", cats: [{ cc: "101", plano: "r1", nome: "Receita" }] };
  lancs.push({ d: "2026-08-05", deb: "CLI", cre: "R1", tipo: "receber", tit: "500", ccs: ["101"] });
  // fora do centro do parceiro e sem título
  titulos["pagar|777"] = { tipo: "pagar", cats: [{ cc: "999", plano: "p1", nome: "Plano p1" }] };
  lancs.push({ d: "2026-08-05", deb: "Dz", cre: "F", tipo: "pagar", tit: "777", ccs: ["999"] });
  lancs.push({ d: "2026-08-05", deb: "Q", cre: "W", tipo: "", tit: "", ccs: ["101"] });
  return { titulos, lancs };
}

test("lado de resultado, contas genéricas fora, moda e confiança", () => {
  const { titulos, lancs } = cenario();
  const r = C.sugerir(lancs, titulos, ["101"]);
  const p1 = r.sugestoes.find((x) => x.plano === "p1");
  assert.strictEqual(p1.conta, "Dp1");
  assert.strictEqual(p1.vezes, 3);
  assert.strictEqual(p1.total, 4);
  assert.strictEqual(p1.pct, 75);
  assert.strictEqual(p1.meses, 3);
  assert.deepStrictEqual(p1.alternativa, { conta: "Dx", vezes: 1 });
  assert.ok(C.confiavel(p1));
  const r1 = r.sugestoes.find((x) => x.plano === "r1");
  assert.strictEqual(r1.conta, "R1");
  assert.ok(!C.confiavel(r1));
  assert.ok(r.genericas.indexOf("F") >= 0);
  assert.ok(!r.sugestoes.some((x) => x.conta === "F" || x.cc === "999"));
  assert.strictEqual(r.semTitulo, 1);
});

test("resumo do lançamento e do título do Sienge", () => {
  const l = C.resumirLancamento({ date: "2026-10-01T00:00:00", debitAccountId: 3101, creditAccountId: "2101", origin: "Contas a pagar", originDescription: "Título 55",
    costCenterDebitList: [{ costCenterId: 17702, amount: 10 }], costCenterCreditList: [] });
  assert.deepStrictEqual(l, { d: "2026-10-01", deb: "3101", cre: "2101", tipo: "pagar", tit: "55", ccs: ["17702"] });
  const t = C.resumirTitulo({ billId: 55, paymentsCategories: [{ costCenterId: 17702, financialCategoryId: "2010101", financialCategoryName: "X" }] }, "pagar");
  assert.deepStrictEqual(t.cats, [{ cc: "17702", plano: "2010101", nome: "X" }]);
});

test("passo do servidor com stubs: títulos, lançamentos paginados e sugestões", async () => {
  const conf = {};
  const db = {
    from: () => ({ select: () => ({ eq: (_c, chave) => ({ maybeSingle: () => Promise.resolve({ data: conf[chave] !== undefined ? { valor: conf[chave] } : null, error: null }) }) }) }),
    rpc: (_n, a) => { Object.assign(conf, JSON.parse(JSON.stringify(a.p_valores))); return Promise.resolve({ error: null }); }
  };
  const bulk = async (_o, caminho) => (caminho === "outcome"
    ? [{ billId: 1, paymentsCategories: [{ costCenterId: 101, financialCategoryId: "p1" }] }, { billId: 2, paymentsCategories: [{ costCenterId: 555, financialCategoryId: "p9" }] }]
    : []);
  const urls = [];
  const f = async (url) => {
    urls.push(url);
    const ok = (j) => ({ status: 200, ok: true, json: async () => j });
    if (/startDate=2026-11-01/.test(url)) return ok({ resultSetMetadata: { count: 2 }, results: [
      { date: "2026-11-03", debitAccountId: "3101", creditAccountId: "2101", origin: "Contas a pagar", originDescription: "Título 1", costCenterDebitList: [{ costCenterId: 101 }] },
      { date: "2026-11-04", debitAccountId: "3101", creditAccountId: "2101", origin: "Contas a pagar", originDescription: "Título 1", costCenterDebitList: [{ costCenterId: 101 }] }
    ] });
    return ok({ resultSetMetadata: { count: 0 }, results: [] });
  };
  const r = await S.sugerirPasso({ db, bulk, fetch: f, hoje: "2026-12-23", empresa: "36", parceiroId: "par_x", centros: ["101"] });
  assert.strictEqual(r.fase, "concluido");
  assert.strictEqual(r.acesso, "ok");
  assert.strictEqual(urls.length, 6);
  assert.ok(urls.every((u) => /accountancy\/entries\?companyId=36&costCenter=101/.test(u)));
  assert.deepStrictEqual(r.resultado.sugestoes.map((x) => [x.plano, x.conta, x.vezes]), [["p1", "3101", 2]]);
  assert.strictEqual(r.resultado.de, "2026-06-01");
});

test("sem permissão na contabilidade volta como acesso negado", async () => {
  const conf = {};
  const db = {
    from: () => ({ select: () => ({ eq: (_c, chave) => ({ maybeSingle: () => Promise.resolve({ data: conf[chave] !== undefined ? { valor: conf[chave] } : null, error: null }) }) }) }),
    rpc: (_n, a) => { Object.assign(conf, JSON.parse(JSON.stringify(a.p_valores))); return Promise.resolve({ error: null }); }
  };
  const r = await S.sugerirPasso({ db, bulk: async () => [], fetch: async () => ({ status: 403, ok: false }), hoje: "2026-12-23", empresa: "1", parceiroId: "p", centros: ["101"] });
  assert.strictEqual(r.fase, "lancamentos");
  assert.strictEqual(r.acesso, "sem permissão (403)");
  assert.ok(/403/.test(r.erro));
});
