const test = require("node:test");
const assert = require("node:assert");
const core = require("../lib/sprint-servidor-core.js");

test("segunda da semana", () => {
  assert.strictEqual(core.segundaDaSemana("2026-12-30"), "2026-12-28");
  assert.strictEqual(core.segundaDaSemana("2027-01-03"), "2026-12-28");
  assert.strictEqual(core.segundaDaSemana("2027-01-04"), "2027-01-04");
});

test("início de contratos: ensaio uma vez por semana a partir das 9h", () => {
  const base = { modo: "ensaio", diaUtil: true, hoje: "2026-12-30", jaUtilNaSemana: true };
  assert.strictEqual(core.decidirInicio({ ...base, horaSP: 8 }).acao, "esperar");
  assert.strictEqual(core.decidirInicio({ ...base, horaSP: 9 }).acao, "gerar");
  assert.strictEqual(core.decidirInicio({ ...base, horaSP: 10, ensaioSemana: "2026-12-28" }).acao, "pular");
});

test("início de contratos: ligado só no primeiro dia útil da semana e uma vez", () => {
  const seg = { modo: "ligado", diaUtil: true, hoje: "2027-01-04", jaUtilNaSemana: false, horaSP: 9 };
  assert.strictEqual(core.decidirInicio(seg).acao, "gerar");
  assert.strictEqual(core.decidirInicio({ ...seg, ultSemana: "2027-01-04" }).acao, "pular");
  assert.strictEqual(core.decidirInicio({ ...seg, hoje: "2027-01-05", jaUtilNaSemana: true }).acao, "pular");
  assert.strictEqual(core.decidirInicio({ ...seg, modo: "desligado" }).acao, "pular");
  assert.strictEqual(core.decidirInicio({ ...seg, diaUtil: false }).acao, "pular");
});

test("páginas viram um HTML com uma folha por página", () => {
  const h = core.htmlDasPaginas([{ css: "width:1122px", html: "<b>1</b>" }, { css: "", html: "<b>2</b>" }], "https://x/");
  assert.strictEqual((h.match(/class="pg"/g) || []).length, 2);
  assert.ok(h.includes("@page{size:1122px 793px"));
});
