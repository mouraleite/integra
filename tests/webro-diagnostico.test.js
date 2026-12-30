const test = require("node:test");
const assert = require("node:assert");
const core = require("../lib/webro-diagnostico-core");
const srv = require("../api/_lib/webro-diagnostico")._t;

test("repasse atrasado: 3 dias úteis contados do pagamento", () => {
  const l = [
    { status: "disponivel", repassado: false, pagamento: "2026-12-21", comissao: 100 }, // 21/12 + 3 du = 24/12 < 29/12
    { status: "disponivel", repassado: false, pagamento: "2026-12-24", comissao: 100 }, // 24 + 3 du (feriado 25) = 30/12
    { status: "pago", repassado: true, pagamento: "2026-12-01", dataRepasse: "2026-12-02", comissao: 100 },
  ];
  const r = core.repasseAtrasado(l, "2026-12-29", 3);
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].w.pagamento, "2026-12-21");
});

test("repasse atrasado: com inadimplência do Sienge, só o que continua em aberto", () => {
  const l = [
    { status: "disponivel", repassado: false, pagamento: "2026-12-01", vencimento: "2026-11-30", empreendimento: "ITU - ALTAVISTA - 15300", unidade: "BLOCO 01 - A15-360", comissao: 100 },
    { status: "disponivel", repassado: false, pagamento: "2026-12-01", vencimento: "2026-11-30", empreendimento: "ITU - ALTAVISTA - 15300", unidade: "BLOCO 01 - A16-400", comissao: 100 }, // já baixada
  ];
  const inad = [{ costCenterId: "15300", units: "A15-360", saleId: "777", defaulterInstallments: [{ dueDate: "2026-11-30" }] }];
  const r = core.repasseAtrasado(l, "2026-12-29", 3, inad);
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].titulo, "777");
  assert.strictEqual(core.repasseAtrasado(l, "2026-12-29", 3, []).length, 0);
});

test("baixa atrasada: repassado e parcela do mesmo vencimento aberta no Sienge", () => {
  const l = [
    { status: "pago", repassado: true, dataRepasse: "2026-12-20", vencimento: "2026-12-10", empreendimento: "ITU - ALTAVISTA - 15300", unidade: "BLOCO 01 - A15-360", comissao: 50 },
    { status: "pago", repassado: true, dataRepasse: "2026-12-28", vencimento: "2026-12-10", empreendimento: "ITU - ALTAVISTA - 15300", unidade: "BLOCO 01 - A15-360", comissao: 50 }, // prazo ainda vale
    { status: "pago", repassado: true, dataRepasse: "2026-12-20", vencimento: "2026-12-10", empreendimento: "ITU - ALTAVISTA - 15300", unidade: "BLOCO 01 - A16-400", comissao: 50 }, // sem inadimplência
  ];
  const inad = [{ costCenterId: "15300", units: "A15-360", saleId: "999", defaulterInstallments: [{ dueDate: "2026-12-10" }] }];
  const r = core.baixaAtrasada(l, inad, "2026-12-29", { prazo: 1 });
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].titulo, "999");
});

test("retidos: comissão, parcela do cliente e verificar", () => {
  const sit = { contratos: [
    { contrato: "1", situacao: "disponivel", motivo: "", comissaoWebro: [{ status: "disponivel", valor: 100 }], parcelasCliente: [{ status: "disponivel", valor: 900 }, { status: "pago", valor: 5 }] },
    { contrato: "2", situacao: "divergencia", motivo: "", comissaoWebro: [{ status: "disponivel", valor: 30 }], parcelasCliente: [] },
    { contrato: "3", situacao: "disponivel", motivo: "Cliente diferente no CV (contrato aditado?): ligado pela unidade", comissaoWebro: [{ status: "disponivel", valor: 20 }], parcelasCliente: [] },
  ], soWebro: [{ status: "disponivel", valor: 7 }, { status: "pago", valor: 1 }] };
  const r = core.classificarRetidos(sit);
  assert.deepStrictEqual(r.totais.comissao, { n: 1, valor: 100 });
  assert.deepStrictEqual(r.totais.parcela, { n: 1, valor: 900 });
  assert.deepStrictEqual(r.totais.verificar, { n: 3, valor: 57 });
});

test("envia só uma vez por dia e só com relatório de hoje", () => {
  const rel = { quando: "2026-12-29T11:20:52.565Z" };
  assert.strictEqual(core.deveEnviar(rel, null, "2026-12-29"), true);
  assert.strictEqual(core.deveEnviar(rel, { quando: rel.quando }, "2026-12-29"), false);
  assert.strictEqual(core.deveEnviar(rel, { quando: "x", dia: "2026-12-29" }, "2026-12-29"), false);
  assert.strictEqual(core.deveEnviar(rel, null, "2026-12-30"), false);
  assert.strictEqual(core.deveEnviar(rel, { dia: "2026-12-29" }, "2026-12-30", true), true);
});

test("rodar: monta e envia o e-mail com a planilha, sem CV cai em verificar", async () => {
  const cfg = { "comercial/webro_diag_config": { para: ["a@x.com"] }, "config/webro_relatorio_detalhado": { quando: "2026-12-29T11:00:00Z", linhas: [
    { status: "disponivel", repassado: false, pagamento: "2026-12-01", comissao: 10, pagador: "Fulano", empreendimento: "X - 15300", unidade: "A1" }] } };
  const gravados = {};
  const q = (tab) => { const st = { tab, f: {} }; const o = {
    select() { return o; }, eq(k, v) { st.f[k] = v; return o; }, in(k, v) { st.in = v; return o; }, order() { return o; }, limit() { return o; },
    maybeSingle() { return Promise.resolve({ data: cfg[st.f.chave] ? { valor: cfg[st.f.chave] } : null }); },
    upsert(r) { gravados[r.chave] = r.valor; return Promise.resolve({}); },
    then(res) { if (tab === "configuracoes") return res({ data: st.in.filter((k) => cfg[k]).map((k) => ({ chave: k, valor: cfg[k], atualizado_em: "2026-12-29T11:00:00Z" })) });
      if (st.f.date) return res({ data: [{ data: [] }] }); return res({ data: [{ date: "2026-12-29" }] }); } }; return o; };
  let mail = null;
  const r = await srv.rodar({ db: { from: q }, hoje: "2026-12-29", situacao: { contratos: null }, sendMail: async (m) => { mail = m; } });
  assert.strictEqual(r.enviado, true);
  assert.strictEqual(r.repasse, 1);
  assert.strictEqual(r.semCv, true);
  assert.match(mail.subject, /1 repasses atrasados/);
  assert.strictEqual(mail.attachments.length, 1);
  assert.match(mail.attachments[0].name, /\.xlsx$/);
  assert.strictEqual(Buffer.from(mail.attachments[0].contentBytes, "base64").slice(0, 2).toString(), "PK");
  assert.match(mail.html, /O que fazer hoje/);
  assert.strictEqual(gravados["comercial/webro_diag_ultimo"].dia, "2026-12-29");
});
