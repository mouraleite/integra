// 29/12/2026: projeção da Meta 2026 com pagamentos previstos e suspensões.
const test = require("node:test");
const assert = require("node:assert");
const MP = require("../js/cobranca/meta-projecao.js");

const base = (extra) => Object.assign({
  hoje: "2026-12-29", fech: "2027-01-05",
  titulos: [
    { bill: "1", empresa: "1", cc: "100", dd: 60, valor: 1000 },
    { bill: "2", empresa: "1", cc: "100", dd: 45, valor: 500 }
  ],
  ativos: [{ bill: "1", cc: "100", recebido: 5000, janela: 0 }, { bill: "2", cc: "100", recebido: 5000, janela: 0 }, { bill: "3", cc: "100", recebido: 9000, janela: 0 }],
  taxas: MP.TAXAS_PADRAO, meta: { valor: { m100: 1 }, contratos: { m100: 10 } }
}, extra || {});

test("pagamento previsto reduz o 31+ e mais no otimista", () => {
  const sem = MP.projetar(base({ cenario: "base" }));
  const com = MP.projetar(base({ cenario: "base", previstos: [{ bill: "1", data: "2027-01-02", valor: 1000, origem: "promessa" }] }));
  const oti = MP.projetar(base({ cenario: "otimista", previstos: [{ bill: "1", data: "2027-01-02", valor: 1000, origem: "promessa" }] }));
  assert.ok(com.contratos.atraso31 < sem.contratos.atraso31);
  assert.ok(oti.contratos.atraso31 <= com.contratos.atraso31);
  assert.strictEqual(com.previstos.titulos, 1);
});

test("pagamento previsto depois do fechamento não conta", () => {
  const r = MP.projetar(base({ cenario: "base", previstos: [{ bill: "1", data: "2027-01-10", valor: 1000, origem: "acordo" }] }));
  assert.strictEqual(r.previstos.titulos, 0);
});

test("suspensão sai do 31+ e dos ativos; estimada não conta no pessimista", () => {
  const riscos = [{ titulo: "2", cc: "100", cancela: "2027-01-02", susp: true, estimado: true }];
  const b = MP.projetar(base({ cenario: "base", riscos }));
  const p = MP.projetar(base({ cenario: "pessimista", riscos }));
  assert.strictEqual(b.suspensoes31.titulos, 1);
  assert.strictEqual(b.ponteAtivos.suspensoes, 1);
  assert.strictEqual(p.suspensoes31.titulos, 0);
});

test("contrato que termina até o fechamento sai dos ativos ao quitar", () => {
  const e = base({ cenario: "base" });
  e.ativos = e.ativos.map((a) => (a.bill === "1" ? Object.assign({}, a, { ult: "2026-11-10" }) : a));
  e.ativos.push({ bill: "4", cc: "100", recebido: 1000, janela: 300, ult: "2027-01-02" });
  const r = MP.projetar(e);
  assert.ok(r.ponteAtivos.contratosUltima === 2);
  assert.ok(r.ponteAtivos.quitamUltima >= 1);
  assert.strictEqual(r.contratos.ativos, 4 - r.ponteAtivos.quitamUltima - r.ponteAtivos.quitam);
});

test("resumo da prévia guarda os três cenários", () => {
  const out = { fech: "2027-01-05", em: "x", cenarios: {} };
  ["otimista", "base", "pessimista"].forEach((c) => { out.cenarios[c] = MP.projetar(base({ cenario: c })); });
  const r = MP.resumoPrevia(out, "manual");
  assert.strictEqual(r.origem, "manual");
  assert.ok(r.base && r.otimista && r.pessimista);
  assert.strictEqual(r.base.ativos, out.cenarios.base.contratos.ativos);
});
