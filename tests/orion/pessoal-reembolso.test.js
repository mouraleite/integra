/* Devolução da SPE no orçamento de pessoal (funcionário reembolsável). Pessoas e valores fictícios.
 * Rodar: node --test tests/orion/pessoal-reembolso.test.js */
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const M = require(path.join(__dirname, "..", "..", "js", "orcamento", "orion-novo", "orion-novo-pessoal-calc.js"));

const soma = (a) => a.reduce((x, y) => x + y, 0);
function premissa(centros) {
  const P = M.premissaVazia();
  P.dissidio = { mes: 5, pct: 5 };
  P.regimes.CLT.inssEmpresaPct = 27; P.regimes.CLT.fgtsPct = 8;
  P.inss = [{ ate: 1500, pct: 7.5 }, { ate: 8000, pct: 12 }];
  M.componentes(P).forEach((c) => { P.planos[c.id] = "2030199"; });
  P.planos.salario = "2030103";
  P.reembolso = { plano: "21001", centros: centros || [{ cc: "15302", ccObra: "15300", planoSpe: "2030103" }] };
  return P;
}
const pes = (id, o) => Object.assign({ id, nome: "Fictício " + id, regime: "CLT", cc: "15302", salario: 400000, entrada: 1 }, o);

function confere(r) {
  // mês a mês, por centro: despesa 21001 na MLDU = despesa na SPE = entrada na MLDU
  r.devolucao.forEach((d) => {
    assert.deepStrictEqual(d.m, r.linhas.get(d.cc + "|21001"));
    assert.deepStrictEqual(r.entradas.get(d.cc + "|1040106"), d.m);
  });
  const t = (mapa) => [...mapa.values()].reduce((s, m) => s + soma(m), 0);
  assert.strictEqual(t(r.spe), t(r.entradas));
  return t(r.spe);
}

test("ano todo, entrada e saída no meio do ano", () => {
  const r = M.agregar([pes("a"), pes("b", { entrada: 4 }), pes("c", { saida: 8 })], premissa(), 2028);
  assert.ok(confere(r) > 0);
  assert.deepStrictEqual([...r.spe.keys()], ["15300|2030103"]);
  assert.strictEqual(r.semObra.length, 0);
});

test("transferência no ano: só os meses no centro reembolsável voltam", () => {
  const p = pes("a", { cc: "70100", movs: [{ tipo: "transferencia", mes: 7, cc: "15302" }] });
  const r = M.agregar([p], premissa(), 2028);
  confere(r);
  const m = r.spe.get("15300|2030103");
  assert.strictEqual(soma(m.slice(0, 6)), 0);
  assert.ok(m.slice(6).every((v) => v > 0));
});

test("vaga em estudo e mês travado ficam fora; vaga aprovada multiplica", () => {
  const est = M.agregar([pes("v", { vaga: true, situacaoVaga: "estudo" })], premissa(), 2028);
  assert.strictEqual(est.devolucao.length, 0);
  const um = M.agregar([pes("v", { vaga: true, qtd: 1 })], premissa(), 2028, { travados: new Set([1, 2, 3]) });
  const dois = M.agregar([pes("v", { vaga: true, qtd: 2 })], premissa(), 2028, { travados: new Set([1, 2, 3]) });
  confere(um); confere(dois);
  assert.strictEqual(soma(um.devolucao[0].m.slice(0, 3)), 0);
  assert.ok(Math.abs(soma(dois.devolucao[0].m) - 2 * soma(um.devolucao[0].m)) <= 200);
});

test("centro sem obra: só a despesa da MLDU, com o total no aviso", () => {
  const r = M.agregar([pes("a")], premissa([{ cc: "15302", obra: "texto antigo", spe: "texto antigo" }]), 2028);
  assert.strictEqual(r.devolucao.length + r.spe.size + r.entradas.size, 0);
  assert.strictEqual(r.semObra[0].total, soma(r.linhas.get("15302|21001")));
});

test("centro com conta não liberada fica sem as duas linhas da devolução", () => {
  const r = M.agregar([pes("a")], premissa(), 2028, { semDevolucao: new Set(["15302"]) });
  assert.strictEqual(r.devolucao.length + r.spe.size + r.entradas.size, 0);
  assert.ok(r.linhas.has("15302|21001"));
});

test("dois centros na mesma obra somam na SPE e ficam separados na MLDU; folha própria da obra não se mistura", () => {
  const P = premissa([{ cc: "15302", ccObra: "15300" }, { cc: "14702", ccObra: "15300" }]);
  const r = M.agregar([pes("a"), pes("b", { cc: "14702" }), pes("c", { cc: "15300" })], P, 2028);
  confere(r);
  assert.strictEqual(r.spe.size, 1);
  assert.strictEqual(r.entradas.size, 2);
  const so = M.agregar([pes("c", { cc: "15300" })], P, 2028);
  assert.deepStrictEqual(r.linhas.get("15300|2030103"), so.linhas.get("15300|2030103"));
});

test("a folha (linhas) é a mesma com e sem a devolução; sem centro reembolsável não há devolução", () => {
  const gente = [pes("a"), pes("b", { cc: "70100" })];
  const com = M.agregar(gente, premissa(), 2028), sem = M.agregar(gente, premissa([{ cc: "15302" }]), 2028);
  assert.deepStrictEqual([...com.linhas], [...sem.linhas]);
  const nada = M.agregar(gente, premissa([]), 2028);
  assert.strictEqual(nada.devolucao.length + nada.semObra.length, 0);
});
