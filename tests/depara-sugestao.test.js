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

test("par débito/crédito por centro: o mais recente vale, o mais usado vira alternativa", () => {
  const titulos = {
    "pagar|1": { tipo: "pagar", cats: [{ cc: "101", plano: "p1", nome: "Plano p1" }, { cc: "202", plano: "p1", nome: "Plano p1" }] },
    "pagar|2": { tipo: "pagar", cats: [{ cc: "101", plano: "p1", nome: "Plano p1" }] },
    "pagar|3": { tipo: "pagar", cats: [{ cc: "202", plano: "p1", nome: "Plano p1" }] },
    "receber|9": { tipo: "receber", cats: [{ cc: "101", plano: "r1", nome: "Receita" }] },
    "pagar|7": { tipo: "pagar", cats: [{ cc: "999", plano: "p1", nome: "Plano p1" }] }
  };
  const lancs = [
    // centro 101: A>F duas vezes antes, B>F uma vez depois (a mais recente)
    { d: "2026-07-10", deb: "A", cre: "F", tipo: "pagar", tit: "1", ccs: ["101"], q: "101" },
    { d: "2026-08-10", deb: "A", cre: "F", tipo: "pagar", tit: "2", ccs: ["101"], q: "101" },
    { d: "2026-10-10", deb: "B", cre: "F", tipo: "pagar", tit: "2", ccs: ["101"], q: "101" },
    // centro 202, mesmo plano: outro par
    { d: "2026-09-01", deb: "C", cre: "G", tipo: "pagar", tit: "1", ccs: ["202"], q: "202" },
    { d: "2026-10-01", deb: "C", cre: "G", tipo: "pagar", tit: "3", ccs: ["202"], q: "202" },
    // receita, fora do parceiro e sem título
    { d: "2026-08-05", deb: "CLI", cre: "R1", tipo: "receber", tit: "9", ccs: ["101"], q: "101" },
    { d: "2026-08-05", deb: "Z", cre: "F", tipo: "pagar", tit: "7", ccs: ["999"], q: "999" },
    { d: "2026-08-05", deb: "Q", cre: "W", tipo: "", tit: "", ccs: ["101"], q: "101" }
  ];
  const r = C.sugerir(lancs, titulos, ["101", "202"]);
  const a = r.sugestoes.find((x) => x.cc === "101" && x.plano === "p1");
  assert.deepStrictEqual([a.debito, a.credito, a.data, a.vezes, a.total, a.maisUsado], ["B", "F", "2026-10-10", 1, 3, false]);
  assert.deepStrictEqual(a.alternativa, { debito: "A", credito: "F", vezes: 2, data: "2026-08-10" });
  assert.ok(!C.confiavel(a));
  const b = r.sugestoes.find((x) => x.cc === "202" && x.plano === "p1");
  assert.deepStrictEqual([b.debito, b.credito, b.vezes, b.maisUsado, b.alternativa], ["C", "G", 2, true, null]);
  assert.ok(C.confiavel(b));
  const rec = r.sugestoes.find((x) => x.plano === "r1");
  assert.deepStrictEqual([rec.debito, rec.credito], ["CLI", "R1"]);
  assert.ok(!r.sugestoes.some((x) => x.cc === "999"));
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
  assert.deepStrictEqual(r.resultado.sugestoes.map((x) => [x.cc, x.plano, x.debito, x.credito, x.vezes]), [["101", "p1", "3101", "2101", 2]]);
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
