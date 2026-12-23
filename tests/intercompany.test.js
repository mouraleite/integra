// 23/12/2026: cadeia de lucros entre empresas (lib/repasse-estimativa-core.js) e rotas aprendidas
// (api/_lib/intercompany-rotas.js). Dados fictícios.
const test = require("node:test");
const assert = require("node:assert");
const core = require("../lib/repasse-estimativa-core");
const IR = require("../api/_lib/intercompany-rotas")._t;

const soc = (pct, valor, tipo) => ({ tipo: tipo || "socio", nome: "S" + pct, pct, valor });
function itens() {
  return [
    { id: "p13", companyId: "13", companyName: "Treze", kind: "sociedade", ym: "2027-01", dataRepasse: "2027-01-12", saldoDist: 1000,
      socios: [soc(55.5, 555), soc(44.5, 445)] },
    { id: "p12", companyId: "12", companyName: "Doze", kind: "sociedade", ym: "2027-01", dataRepasse: "2027-02-09", saldoDist: 200,
      socios: [soc(50, 100), soc(40, 80), soc(5, 10), soc(5, 10)] },
    { id: "p6", companyId: "6", companyName: "Seis", kind: "mista", ym: "2027-01", dataRepasse: "2027-01-12", saldoDist: 900,
      socios: [{ tipo: "terrenista", pct: 30, valor: 300 }, soc(50, 300), soc(25, 150), soc(25, 150)] },
    { id: "p28", companyId: "28", companyName: "Vinte e oito", kind: "sociedade", ym: "2027-01", dataRepasse: "2027-01-12", saldoDist: 500,
      socios: [soc(64.5, 322.5), soc(35.5, 177.5)] },
    { id: "p36", companyId: "36", companyName: "Trinta e seis", kind: "parceria", ym: "2027-01", dataRepasse: "2027-01-12", saldoDist: 400,
      socios: [{ tipo: "empresa", pct: 60, valor: 240 }, { tipo: "parceiro", pct: 40, valor: 160 }] }
  ];
}
const rotas = [
  { id: "12>1", origem: "12", destino: "1", pct: 50, planoSaida: "20707" },
  { id: "13>12", origem: "13", destino: "12", pct: 55.5, planoSaida: "20707" },
  { id: "6>1", origem: "6", destino: "1", pct: 50, planoSaida: "20707" },
  { id: "36>1", origem: "36", destino: "1", pct: 100 }
];

test("ordem de baixo para cima: 13 antes da 12", () => {
  const o = core.ordemCadeia(rotas);
  assert.ok(o.indexOf("13") < o.indexOf("12"));
  assert.deepStrictEqual(o.slice().sort(), ["12", "13", "36", "6"]);
});

test("fatias: 55,5% da 13, 50% dos empreendedores da 6, parte da empresa na 36, a 28 sem entrada", () => {
  const it = itens();
  const r = core.cadeiaIntercompany(it, rotas, { hoje: "2027-01-05" });
  const de = (o, d) => r.entradas.filter((e) => e.deEmpresa === o && e.companyId === d);
  assert.strictEqual(de("13", "12")[0].valor, 555);
  assert.strictEqual(de("13", "12")[0].data, "2027-01-12");
  assert.strictEqual(de("6", "1")[0].valor, 300);
  assert.strictEqual(de("36", "1")[0].valor, 240);
  assert.strictEqual(r.entradas.filter((e) => e.deEmpresa === "28").length, 0);
  assert.strictEqual(it.find((x) => x.id === "p13").socios[0].companyId, "12");
});

test("a entrada da 13 soma no resultado da 12 antes da 12 → 1", () => {
  const it = itens();
  const r = core.cadeiaIntercompany(it, rotas, { hoje: "2027-01-05" });
  const p12 = it.find((x) => x.id === "p12");
  assert.strictEqual(p12.saldoDist, 755);
  assert.strictEqual(p12.socios[0].valor, 377.5);
  const e = r.entradas.find((x) => x.deEmpresa === "12");
  assert.strictEqual(e.valor, 377.5);
  assert.strictEqual(e.data, "2027-02-09");
});

test("sem soma dupla quando a investida já pagou o plano da rota no mês", () => {
  const it = itens();
  const r = core.cadeiaIntercompany(it, rotas, { hoje: "2027-01-05", pagos: { "13|2027-01": { "20707": 555 } } });
  assert.strictEqual(r.entradas.filter((e) => e.deEmpresa === "13").length, 0);
  assert.strictEqual(it.find((x) => x.id === "p12").saldoDist, 200);
  assert.strictEqual(r.avisos.length, 1);
});

test("data já passada e rota desligada não geram entrada", () => {
  const it = itens();
  const r = core.cadeiaIntercompany(it, rotas.map((x) => (x.id === "6>1" ? Object.assign({}, x, { ativa: false }) : x)), { hoje: "2027-01-20" });
  assert.strictEqual(r.entradas.filter((e) => e.deEmpresa === "6").length, 0);
  assert.strictEqual(r.entradas.filter((e) => e.deEmpresa === "13").length, 0);
  assert.strictEqual(r.entradas.filter((e) => e.deEmpresa === "12").length, 1);
});

test("pares do organograma só entre empresas com estimativa", () => {
  const org = { entities: [
    { id: "a", companyId: "1", name: "Um" }, { id: "b", companyId: "12", name: "Doze" }, { id: "c", companyId: "13", name: "Treze" },
    { id: "d", companyId: "15", name: "Quinze" }, { id: "e", companyId: "28", name: "Vinte e oito" }, { id: "f", companyId: "", name: "Pessoa" }
  ], links: [
    { from: "a", to: "b", pct: "50" }, { from: "b", to: "c", pct: "55.5" }, { from: "a", to: "d", pct: "35" },
    { from: "d", to: "e", pct: "64.5" }, { from: "f", to: "a", pct: "2.89" }
  ] };
  const p = IR.paresDoOrganograma(org, ["1", "12", "13", "28"]);
  assert.deepStrictEqual(p.map((x) => x.id), ["12>1", "13>12"]);
  assert.strictEqual(p[1].pctOrganograma, 55.5);
});

test("aprender: casa saída e entrada, soma dois planos do mesmo dia, dia típico e % real", () => {
  const mov = (d, v, e, plano, conta) => ({ bankMovementDate: d, bankMovementAmount: v, bankMovementOperationType: e ? "E" : "S", accountNumber: conta,
    financialCategories: [{ financialCategoryId: plano, financialCategoryName: plano === "1040108" ? "Lucros Recebidos" : "Distribuição", financialCategoryRate: 100 }] });
  const origem = IR.resumirMovs([
    mov("2026-10-09", 100, false, "20707", "C13"), mov("2026-10-09", 100, false, "20701", "C13"), mov("2026-10-09", 160, false, "20708", "C13"),
    mov("2026-11-10", 300, false, "20707", "C13"), mov("2026-11-10", 240, false, "20708", "C13"),
    mov("2026-11-12", 50, false, "2050104", "C13")
  ]);
  const destino = IR.resumirMovs([mov("2026-10-10", 200, true, "1040108", "C12"), mov("2026-11-10", 300, true, "1040108", "C12")]);
  const r = IR.casarRota({ id: "13>12", origem: "13", destino: "12", pctOrganograma: 55.5 }, origem, destino);
  assert.strictEqual(r.meses, 2);
  assert.strictEqual(r.totalPago, 500);
  assert.strictEqual(r.pctReal, 55.56);
  assert.strictEqual(r.contaSaida, "C13");
  assert.strictEqual(r.contaEntrada, "C12");
  assert.strictEqual(r.dia, 9);
  assert.strictEqual(r.pct, 55.5);
  assert.strictEqual(IR.avisoDaRota(r), "");
  const semCasar = IR.casarRota({ id: "36>1", origem: "36", destino: "1", pctOrganograma: 100 }, origem, []);
  assert.ok(/Sem transferência/.test(IR.avisoDaRota(semCasar)));
});

test("aprender em passos com stub do Sienge grava as rotas sem aprovar", async () => {
  const conf = {};
  const db = {
    from: () => ({ select: (cols) => {
      if (cols === "company_id") return Promise.resolve({ data: [{ company_id: "1" }, { company_id: "12" }], error: null });
      return { eq: (_c, chave) => ({ maybeSingle: () => Promise.resolve({ data: conf[chave] !== undefined ? { valor: conf[chave] } : null, error: null }) }) };
    } }),
    rpc: (_n, a) => { Object.assign(conf, JSON.parse(JSON.stringify(a.p_valores))); return Promise.resolve({ error: null }); }
  };
  conf["config/estrutura_societaria"] = { entities: [{ id: "a", companyId: "1", name: "Um" }, { id: "b", companyId: "12", name: "Doze" }], links: [{ from: "a", to: "b", pct: 50 }] };
  const chamadas = [];
  const bulk = async (_o, _c, de, ate, extra) => {
    chamadas.push(extra);
    const cid = /companyId=(\d+)/.exec(extra)[1];
    const e = cid === "1";
    return [{ bankMovementId: 1, bankMovementDate: "2026-11-09", bankMovementAmount: 220, bankMovementOperationType: e ? "E" : "S", accountNumber: "X" + cid,
      financialCategories: [{ financialCategoryId: e ? "1040108" : "20707", financialCategoryRate: 100 }] },
    { bankMovementId: 2, bankMovementDate: "2026-11-09", bankMovementAmount: 220, bankMovementOperationType: "S", accountNumber: "X" + cid,
      financialCategories: [{ financialCategoryId: e ? "2050104" : "20701", financialCategoryRate: 100 }] }];
  };
  const r = await IR.aprender({ db, bulk, hoje: "2026-12-23", por: "teste" });
  assert.strictEqual(r.fase, "concluido");
  assert.strictEqual(chamadas.length, 2);
  const v = conf.intercompany_rotas;
  assert.strictEqual(v.aprovado, false);
  assert.strictEqual(v.de, "2026-06-01");
  assert.strictEqual(v.rotas[0].id, "12>1");
  assert.strictEqual(v.rotas[0].pctReal, 50);
});

test("editar rota valida % e dia", () => {
  const v = { rotas: [{ id: "12>1", pct: 50, dia: 9 }] };
  IR.editarRota(v, { id: "12>1", pct: "49,5", dia: 10, ativa: false });
  assert.strictEqual(v.rotas[0].pct, 49.5);
  assert.strictEqual(v.rotas[0].dia, 10);
  assert.strictEqual(v.rotas[0].ativa, false);
  assert.throws(() => IR.editarRota(v, { id: "12>1", pct: 0 }));
  assert.throws(() => IR.editarRota(v, { id: "x" }));
});
