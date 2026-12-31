const test = require("node:test");
const assert = require("node:assert");
const P = require("../../js/nucleo/central-email-prioridade");

const nex = { id: "nex", nome: "NEX - 61 DIAS", diasVencido: 61 };
const aj25 = { id: "aj25", nome: "ACORDO JUDICIAL QUEBRADO - 25 DIAS", diasVencido: 25 };
const aj5 = { id: "aj5", nome: "ACORDO JUDICIAL EM ATRASO - 5 DIAS", diasVencido: 5 };
const ini = { id: "ini", nome: "INICIO DE CONTRATO - 31 DIAS", diasVencido: 31 };
const zero = { id: "zero", nome: "0% PAGO - 10 DIAS", diasVencido: 10 };
const par = (t, cid) => ({ t, c: { customerId: cid, saleId: cid + "0" } });
const HOJE = "2027-01-11";

test("config: sem nada salvo usa 7 dias de intervalo e 10 de alcance", () => {
  const c = P.config(null);
  assert.strictEqual(c.intervaloMinimoDias, 7);
  assert.strictEqual(c.janelaAlcanceDias, 10);
  assert.deepStrictEqual(c.ordem, []);
  assert.strictEqual(P.config({ intervaloMinimoDias: 500 }).intervaloMinimoDias, 60);
});

test("ordenar: sem ordem salva, NEX > jurídico (mais dias primeiro) > resto (mais dias primeiro)", () => {
  assert.deepStrictEqual(P.ordenar([zero, aj5, ini, nex, aj25]).map((t) => t.id), ["nex", "aj25", "aj5", "ini", "zero"]);
});

test("ordenar: a ordem salva manda; template novo vai depois", () => {
  assert.deepStrictEqual(P.ordenar([zero, aj5, ini, nex], ["zero", "ini"]).map((t) => t.id), ["zero", "ini", "nex", "aj5"]);
});

test("escolher: cliente em 3 réguas no mesmo dia recebe só a de maior prioridade", () => {
  const r = P.escolher([par(zero, "1"), par(ini, "1"), par(nex, "1"), par(aj5, "2")], { hoje: HOJE, historico: {} });
  assert.deepStrictEqual(r.enviar.map((p) => p.t.id + p.c.customerId).sort(), ["aj52", "nex1"]);
  assert.strictEqual(r.adiados.length, 2);
  assert.ok(r.adiados.every((a) => a.motivo === "prioridade"));
});

test("escolher: comunicado há menos de 7 dias bloqueia; com 7 dias libera", () => {
  const hist = { "1": [{ templateId: "x", dia: "2027-01-05" }], "2": [{ templateId: "x", dia: "2027-01-04" }] };
  const r = P.escolher([par(nex, "1"), par(nex, "2")], { hoje: HOJE, historico: hist });
  assert.deepStrictEqual(r.enviar.map((p) => p.c.customerId), ["2"]);
  assert.deepStrictEqual(r.adiados.map((a) => a.motivo), ["intervalo"]);
});

test("escolher: envio de hoje de outro template também bloqueia", () => {
  const r = P.escolher([par(zero, "1")], { hoje: HOJE, historico: { "1": [{ templateId: "nex", dia: HOJE }] } });
  assert.strictEqual(r.enviar.length, 0);
});

test("escolher: intervalo 0 desliga o bloqueio por intervalo (prioridade continua)", () => {
  const r = P.escolher([par(zero, "1"), par(nex, "1")], { hoje: HOJE, historico: { "1": [{ templateId: "y", dia: HOJE }] }, config: { intervaloMinimoDias: 0 } });
  assert.deepStrictEqual(r.enviar.map((p) => p.t.id), ["nex"]);
});

test("escolher: a ordem salva decide quem vai primeiro", () => {
  const r = P.escolher([par(nex, "1"), par(zero, "1")], { hoje: HOJE, historico: {}, config: { ordem: ["zero", "nex"] } });
  assert.deepStrictEqual(r.enviar.map((p) => p.t.id), ["zero"]);
});

test("alcancaAdiado: régua adiada alcança quem esteve bloqueado, dentro da janela", () => {
  const hist = [{ templateId: "nex", dia: "2027-01-02" }];
  assert.strictEqual(P.alcancaAdiado(ini, 40, hist, HOJE), true); // 9 dias depois do dia exato
  assert.strictEqual(P.alcancaAdiado(ini, 41, hist, HOJE), true);
  assert.strictEqual(P.alcancaAdiado(ini, 42, hist, HOJE), false); // passou da janela de 10 dias
  assert.strictEqual(P.alcancaAdiado(ini, 31, hist, HOJE), false); // dia exato é a regra normal
});

test("alcancaAdiado: sem bloqueio recente (ou só do mesmo template) não alcança", () => {
  assert.strictEqual(P.alcancaAdiado(ini, 35, [], HOJE), false);
  assert.strictEqual(P.alcancaAdiado(ini, 35, [{ templateId: "ini", dia: "2027-01-08" }], HOJE), false);
  assert.strictEqual(P.alcancaAdiado(ini, 35, [{ templateId: "nex", dia: "2026-12-01" }], HOJE), false);
  // recebeu o próprio template no dia exato: não repete pelo alcance
  assert.strictEqual(P.alcancaAdiado(ini, 35, [{ templateId: "ini", dia: "2027-01-07" }, { templateId: "nex", dia: "2027-01-09" }], HOJE), false);
});

test("clientesComConflito: conta clientes com 2 comunicados a menos de 7 dias", () => {
  const envios = [
    { customerId: "1", dia: "2027-01-01" }, { customerId: "1", dia: "2027-01-03" },
    { customerId: "2", dia: "2027-01-01" }, { customerId: "2", dia: "2027-01-08" },
    { customerId: "3", dia: "2027-01-01" }
  ];
  assert.strictEqual(P.clientesComConflito(envios, 7), 1);
});
