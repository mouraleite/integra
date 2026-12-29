"use strict";
const test = require("node:test");
const assert = require("node:assert");
const D = require("../lib/parceiro-demo");
const core = require("../lib/parceiro-core");
const REL = require("../lib/parceiro-relatorios");

const H = "2026-12-28";

test("demo: mesmos números a cada chamada", () => {
  assert.deepStrictEqual(D.lotes(H), D.lotes(H));
  assert.deepStrictEqual(D.vendasDistratos(H), D.vendasDistratos(H));
  assert.deepStrictEqual(D.dfc(H), D.dfc(H));
});

test("demo: nada de CPF/CNPJ nem comprador no estoque do resumo", () => {
  const txt = JSON.stringify([D.lotes(H), D.vendasDistratos(H), D.documentos(H), D.verbaMkt(H), D.despesas(H)]);
  assert.ok(!/\d{3}\.\d{3}\.\d{3}-\d{2}/.test(txt));
  assert.ok(D.lotes(H).every((l) => l.customer_name === undefined));
  assert.ok(D.lotesRel(H).filter((l) => l.customer_name).every((l) => /^Cliente Exemplo \d{4}$/.test(l.customer_name) && !l.customer_doc));
});

test("demo: contas do portal fecham entre si", () => {
  const L = D.lotes(H), vd = D.vendasDistratos(H);
  const est = core.resumoEstoque(L, H, D.contratosVenda(H));
  assert.strictEqual(est.total.total, 400);
  assert.strictEqual(est.total.V, est.total.emDia + est.total.atr + est.total.qt);
  const v = core.vendasDistratos(vd.vendas, vd.distratos, H, core.areaPorContrato(L));
  assert.ok(v.ano.vendas > 0 && v.mes.vendas > 0);
  const rc = core.recebiveis(L, H, D.carteira(H));
  assert.strictEqual(rc.completo, true);
  assert.strictEqual(rc.difer, 0);
  assert.strictEqual(core.inadimplencia(L, H).lotes, est.total.atr);
  const ob = core.resumoObras(D.obraLinhas(H).acomps, D.obraLinhas(H).raos, H);
  assert.strictEqual(ob.length, 1);
  assert.ok(ob[0].fisReal > 0);
  const vb = core.verbasParceria(D.verbaMkt(H), D.verbaCom(H), [D.CC]);
  assert.ok(vb.mkt.verba > 0 && vb.comercial.verba > 0);
  assert.ok(core.montarDfc(D.dfc(H), "", true).recebido > 0);
  const bib = core.bibliotecaParceria(require("../lib/portal-pastas").PASTAS, D.documentos(H), "", true);
  assert.ok(bib.every((p) => p.docs.length > 0));
  const ln = REL.linhasDespesas(D.despesas(H), { ccs: [D.CC], de: "2026-01-01", ate: "2026-11-30", grupos: null, visoes: D.visoesDfc() });
  assert.ok(ln.length > 0 && ln.every((l) => l.grupoId !== "sem_grupo"));
});

test("demo: soDemo só para o centro fictício", () => {
  assert.strictEqual(D.soDemo([D.CC]), true);
  assert.strictEqual(D.soDemo([D.CC, "13900"]), false);
  assert.strictEqual(D.soDemo([]), false);
  assert.ok(D.pdfExemplo("x").length > 500);
});

// 29/12/2026: demonstração Reserva Exemplo (fase 1 e fase 2) e biblioteca completa com PDF por tipo de documento.
test("demo reserva: duas fases, ids sem repetir e contas fechando", () => {
  const R = "demo-reserva", p = D.parceria(R);
  assert.strictEqual(p.cost_centers.length, 2);
  assert.ok(D.ehDemo(R) && D.ehDemo("demo") && !D.ehDemo("13900"));
  const L = D.lotes(H, R);
  const [f1, f2] = p.cost_centers.map((c) => L.filter((l) => l.enterprise_id === c.id));
  assert.ok(f1.length > 0 && f2.length > 0 && f1.length + f2.length === L.length);
  assert.strictEqual(D.lotes(H, [p.cost_centers[1].id]).length, f2.length);
  const todos = D.lotes(H, D.ccsDemo());
  assert.strictEqual(new Set(todos.map((l) => l.id)).size, todos.length);
  const est = core.resumoEstoque(L, H, D.contratosVenda(H, R));
  assert.strictEqual(est.total.V, est.total.emDia + est.total.atr + est.total.qt);
  const rc = core.recebiveis(L, H, D.carteira(H, R));
  assert.strictEqual(rc.difer, 0);
  const o = D.obraLinhas(H, R);
  assert.strictEqual(core.resumoObras(o.acomps, o.raos, H).length, 2);
  assert.strictEqual(D.verbaMkt(H, R).empreendimentos.length, 2);
  assert.ok(D.soDemo(D.ccsDemo()) && !D.soDemo([p.cost_centers[0].id, "13900"]));
});

test("demo: todas as pastas completas e PDF de verdade em cada documento", () => {
  const PASTAS = require("../lib/portal-pastas").PASTAS;
  ["demo", "demo-reserva"].forEach((id) => {
    const docs = D.documentos(H, id);
    const bib = core.bibliotecaParceria(PASTAS, docs, "", true);
    bib.forEach((pa) => assert.ok(pa.esperados.every((x) => pa.docs.some((d) => d.documento === x.nome)), pa.id));
    docs.forEach((d) => {
      const b = D.pdfDocumento(d, H, id);
      assert.ok(b.slice(0, 5).toString() === "%PDF-" && b.length > 2000, d.id);
      assert.ok(!/\d{3}\.\d{3}\.\d{3}-\d{2}/.test(b.toString("latin1")));
    });
  });
});
