const { dados, tabela, checar } = require("../../lib/dados-servidor");
const { todayIsoSP, primeiroDiaUtilDoMesIso, isHoliday } = require("../../lib/br-calendar");
const caucaoHandler = require("../../lib/caucao-batimento");
const { marcarBaixados } = require("../../lib/distrato-followup-core");
const { aplicarFila, normalizarOutcome, chaveTitulo } = require("../../lib/titulos-incompletos-batimento");
const { runReembolsoBatimento } = require("../../lib/reembolso-batimento");
const { runAntecipacoesBatimento } = require("../../lib/antecipacoes-batimento");
const { runRemessaAvulsaBatimento } = require("../../lib/remessa-avulsa-batimento");
const riscoCore = require("../../lib/risco-cancelamento-core");
const MetaInad = require("../../js/cobranca/meta-inad.js");
const MetaProj = require("../../js/cobranca/meta-projecao.js");
// Feriado nacional/SP por data ISO (lib/br-calendar.js recebe as partes da data).
const eFeriadoIso = (iso) => { const [y, m, d] = String(iso).split("-").map(Number); return !!isHoliday({ year: y, month: m, day: d }); };
const mktCore = require("../../lib/marketing-budget-core");

const SIENGE_DOMAIN = "mouraleite";
// Usuário e senha da API do Sienge ficam nas variáveis da Vercel, nunca no código.
const SIENGE_USER = process.env.SIENGE_API_USER || "";
const SIENGE_PASS = process.env.SIENGE_API_PASSWORD || "";
const SIENGE_AUTH = "Basic " + Buffer.from(`${SIENGE_USER}:${SIENGE_PASS}`).toString("base64");
const SIENGE_API_BASE = `https://api.sienge.com.br/${SIENGE_DOMAIN}/public/api/v1`;
const SIENGE_BULK_BASE = `https://api.sienge.com.br/${SIENGE_DOMAIN}/public/api`;

// Banco: Supabase com a service role (lib/dados-servidor.js), com as mesmas camadas das telas.
const HIST = "sienge_defaulters_history";
const cob = () => dados().DadosCobranca;
const fin = () => dados().DadosFinanceiro;
const sbAdmin = () => dados().sb;

async function apagarCacheDia(ids) {
  if (!ids || !ids.length) return;
  checar(await sbAdmin().from(HIST).delete().in("id", ids.map(String)));
}

const STATE_ID = "_warmup_state";
const BATCH_CC = 2;
const BUDGET_MS = 42000;

function authorized(req) {
  const secret = process.env.CRON_SECRET || process.env.WARMUP_SECRET;
  if (!secret) return false; // 24/12/2026: sem a senha configurada, recusa (antes liberava).
  const auth = String(req.headers.authorization || "");
  const q = req.query && (req.query.secret || req.query.token);
  return auth === `Bearer ${secret}` || String(q || "") === secret;
}

function originFromReq(req) {
  if (process.env.WARMUP_BASE_URL) return process.env.WARMUP_BASE_URL.replace(/\/$/, "");
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  const proto = req.headers["x-forwarded-proto"] || "https";
  const host = req.headers["x-forwarded-host"] || req.headers.host || "crm-gestao.vercel.app";
  return `${proto}://${host}`;
}

async function siengePorCaminho(path) {
  const url = String(path || "").indexOf("http") === 0 ? path : SIENGE_API_BASE + path;
  return siengeFetch(url, 3);
}

async function runDistratoFollowup() {
  const docs = tabela("relacionamento_docs_assinatura");
  const anexos = tabela("anexos_mapa");
  const out = await marcarBaixados({
    siengeFetch: siengePorCaminho,
    banco: {
      listarDocs: () => docs.listar({ filtros: [["tipo", "in", "(distrato,cessao,aditamento)"]] }),
      anexosDoCentro: (centro) => anexos.listar({ filtros: [["enterprise_id", "eq", String(centro)]] }),
      marcarLancado: (id, campos) => docs.gravar(id, campos, { merge: true })
    }
  });
  // 12/12/2026: envelopes da Clicksign ainda abertos (reserva caso a notificação não chegue).
  try { out.clicksign = await require("../../lib/clicksign-acompanha").atualizarAbertos({ tabela: docs }); }
  catch (e) { out.clicksign = { erro: String((e && e.message) || e).slice(0, 160) }; }
  // 20/12/2026: distrato permuta: confere no Sienge (só leitura) se as parcelas do outro título já foram baixadas;
  // se sim, conclui (e-mail ao cliente com cópia para quem gerou e ocorrência) e quem gerou recebe o pop-up.
  try { out.permuta = await require("../../lib/distrato-permuta-email").conferirPendentes({ tabela: docs, siengeFetch: siengePorCaminho }); }
  catch (e) { out.permuta = { erro: String((e && e.message) || e).slice(0, 160) }; }
  return out;
}

async function distratoFollowupHandler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    return res.status(204).end();
  }
  if (!authorized(req)) return res.status(401).json({ error: "unauthorized" });
  try {
    const out = await runDistratoFollowup();
    res.setHeader("Access-Control-Allow-Origin", "*");
    return res.status(200).json(out);
  } catch (e) {
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

/**
 * 10/12/2026: risco de distrato para o Integra no celular (gerente comercial). Mesma regra do relatório de início de
 * contratos (0% pago + entrada Webro, NEX e cláusula suspensiva), calculada aqui a partir do cache de cobrança do dia.
 * Grava em configuracoes "comercial/risco_cancelamento"; o app só lê. Roda depois do finalize das 7h e no botão
 * "Atualizar" do app (login do Integra).
 */
async function runRiscoCancelamento() {
  const sb = sbAdmin();
  const hoje = todayIsoSP();
  const inicio = Date.now();
  const dia = await cob().lerBlocosDia(hoje);
  if (!dia || !dia.ficha || !(dia.lista || []).length) return { ok: false, motivo: "cache de cobrança do dia ainda não fechou" };
  const bills = dia.lista || [];
  let pares = dia.ficha.paidMap;
  if (typeof pares === "string") { try { pares = JSON.parse(pares); } catch (e) { pares = []; } }
  const pagos = new Map((Array.isArray(pares) ? pares : []).filter((p) => p && p[0]).map((p) => [String(p[0]).replace(/^B-/i, "").split("-")[0], Number(p[1])]));

  const [cond, ccs, cartas, notas, prorrogs] = await Promise.all([
    sb.from("condicoes_pagamento").select("id, parcela_webro"),
    sb.from("centros_custo").select("id, clausula_suspensiva_ativa, clausula_suspensiva_dias, updated_at").eq("clausula_suspensiva_ativa", true),
    sb.from("nex_letters").select("customer_id, sale_id, titulo, unit_label, date, status, delivered_at, lost_pay_iso, created_at, ar_digital, extra").limit(20000),
    sb.from("customer_notes").select("customer_id, canal, status, promise_status, promise_date, sale_id, extra").ilike("canal", "%webro%").limit(20000),
    sb.from("customer_notes").select("customer_id, canal, status, promise_status, promise_date, sale_id, extra").eq("canal", riscoCore.CANAL_PRORROGACAO).gte("promise_date", hoje).limit(5000)
  ]);
  [cond, ccs, cartas, notas, prorrogs].forEach((r) => { if (r.error) throw new Error(r.error.message); });
  const flags = {};
  (cond.data || []).forEach((r) => { flags[String(r.id)] = { parcelaWebro: r.parcela_webro === true }; });
  const centros = {};
  (ccs.data || []).forEach((r) => {
    centros[String(r.id)] = { clausula_suspensiva_ativa: true, clausula_suspensiva_dias: r.clausula_suspensiva_dias, updatedAt: Date.parse(r.updated_at || "") || 0 };
  });

  // Centro com cláusula suspensiva e sem SI no cache: confere o tipo das parcelas no extrato do Sienge (como o navegador).
  const conferir = bills.filter((b) => riscoCore.precisaConferirSinal(b, centros));
  const porCliente = new Map();
  conferir.forEach((b) => { const k = String(b.customerId || ""); if (!k) return; if (!porCliente.has(k)) porCliente.set(k, []); porCliente.get(k).push(b); });
  let conferidos = 0;
  for (const [cid, lista] of porCliente) {
    if (Date.now() - inicio > 15000) break;
    try {
      const fs = await siengePorCaminho(`/customer-financial-statements?customerId=${encodeURIComponent(cid)}&includeSubJudice=true&includeRemadeInstallments=N&includeRenegotiation=N`);
      const res = (fs && (fs.results || fs.data)) || (Array.isArray(fs) ? fs : []);
      const contratos = res.flatMap((it) => (it && it.billsReceivable) ? it.billsReceivable : []);
      lista.forEach((b) => {
        const ids = [b.id, b.saleId, b.receivableBillId].map(riscoCore.tituloId).filter(Boolean);
        const hit = contratos.find((c) => ids.indexOf(riscoCore.tituloId(c.billReceivableId || c.receivableBillId || c.id)) >= 0);
        if (hit && Array.isArray(hit.installments)) riscoCore.aplicarTiposExtrato(b, hit.installments);
      });
      conferidos++;
    } catch (e) {}
  }

  let nomesCc = {}, nomesEmp = {};
  try {
    (await fetchAllPages("/cost-centers")).forEach((c) => {
      nomesCc[String(c.id)] = String(c.name || "").replace(/^(?:C\.C\.\s*)?(?:\d+\s*-\s*)+/i, "").trim().toUpperCase();
    });
  } catch (e) {}
  try { (await fetchAllPages("/companies")).forEach((c) => { nomesEmp[String(c.id)] = String(c.name || c.tradeName || "").trim(); }); } catch (e) {}

  // Título → contrato de venda, valor e quanto já recebeu (estoque comercial, uma linha por unidade).
  const titulosDia = [...new Set(bills.map((b) => riscoCore.tituloId(b.saleId)).filter(Boolean))];
  const estoque = new Map();
  for (let i = 0; i < titulosDia.length; i += 300) {
    const r = await sb.from("estoque_comercial").select("receivable_bill_id, contract_id, contract_value, received_amount, date").in("receivable_bill_id", titulosDia.slice(i, i + 300));
    if (r.error) throw new Error(r.error.message);
    (r.data || []).forEach((l) => {
      estoque.set(String(l.receivable_bill_id), { contratoId: l.contract_id, valor: Number(l.contract_value) || 0, pago: Number(l.received_amount) || 0, data: l.date ? String(l.date).slice(0, 10) : "" });
    });
  }

  const out = riscoCore.calcularRisco({
    hoje, bills, flags, centros, pagos,
    contratoDoTitulo: (t) => estoque.get(String(t)) || null,
    cartas: (cartas.data || []).map((r) => ({
      customerId: r.customer_id, titulo: r.titulo, saleId: r.sale_id, unitLabel: r.unit_label, date: r.date,
      createdAt: r.created_at, status: r.status, deliveredAt: r.delivered_at, lostPayIso: r.lost_pay_iso,
      teste: !!(r.extra && (r.extra.testeWesend || r.extra.teste_wesend)),
      arDigital: !!(r.ar_digital && (typeof r.ar_digital !== "object" || Object.keys(r.ar_digital).length))
    })),
    notas: (notas.data || []).map((r) => ({
      customerId: r.customer_id, canal: r.canal, status: r.status, promiseStatus: r.promise_status, promiseDate: r.promise_date,
      saleId: r.sale_id, webroRecebido: !!(r.extra && r.extra.webroRecebido), receivedAt: (r.extra && r.extra.receivedAt) || ""
    })),
    prorrogacoes: (prorrogs.data || []).map((r) => ({
      customerId: r.customer_id, canal: r.canal, status: r.status, promiseStatus: r.promise_status, promiseDate: r.promise_date,
      saleId: r.sale_id, extra: r.extra || {}
    })),
    nomeCc: (id) => nomesCc[String(id)] || ("C.C. " + id),
    nomeEmpresa: (id) => nomesEmp[String(id)] || String(id || "")
  });
  // Corretor e parcelas do contrato (Sienge /sales-contracts/{id}). As condições do contrato não mudam: ficam guardadas
  // em "comercial/risco_contratos" e só os contratos novos são lidos (até ~20 s por vez; o resto entra na próxima).
  let guardados = {};
  try {
    const g0 = await sb.from("configuracoes").select("valor").eq("chave", "comercial/risco_contratos").maybeSingle();
    guardados = (g0.data && g0.data.valor && typeof g0.data.valor === "object") ? g0.data.valor : {};
  } catch (e) {}
  // 22/12/2026: a data da venda vem do contrato (contractDate); estoque_comercial.date é a data da sincronização.
  // Contratos guardados antes disso (sem "dataVenda") são lidos de novo, aos poucos.
  const faltam = [...new Set(out.itens.map((t) => t.contratoId).filter((id) => id && (!guardados[id] || guardados[id].dataVenda === undefined)))];
  let lidos = 0;
  for (let i = 0; i < faltam.length && Date.now() - inicio < 45000; i += 6) {
    await Promise.all(faltam.slice(i, i + 6).map(async (id) => {
      try {
        const c = await siengePorCaminho(`/sales-contracts/${encodeURIComponent(id)}`);
        const pc = riscoCore.parcelasDoContrato(c && c.paymentConditions);
        guardados[id] = { corretorId: riscoCore.corretorDoContrato(c), parcelas: pc.total, parcelasTxt: pc.texto,
          dataVenda: String((c && (c.contractDate || c.issueDate)) || "").slice(0, 10) };
        lidos++;
      } catch (e) {}
    }));
  }
  if (lidos) {
    try { await sb.rpc("gravar_configuracoes", { p_valores: { "comercial/risco_contratos": guardados } }); } catch (e) {}
  }
  const idsCorretor = [...new Set(out.itens.map((t) => guardados[t.contratoId] && guardados[t.contratoId].corretorId).filter(Boolean))];
  const nomesCorretor = {};
  for (let i = 0; i < idsCorretor.length; i += 300) {
    const r = await sb.from("sienge_creditors").select("id, name, trade_name").in("id", idsCorretor.slice(i, i + 300));
    (r.data || []).forEach((l) => { nomesCorretor[String(l.id)] = String(l.name || l.trade_name || "").trim(); });
  }
  out.itens.forEach((t) => {
    const g = guardados[t.contratoId];
    if (!g) return;
    t.corretor = (g.corretorId && nomesCorretor[g.corretorId]) || "";
    t.parcelas = g.parcelas || 0;
    t.parcelasTxt = g.parcelasTxt || "";
    t.dataVenda = g.dataVenda || "";
  });
  out.itens.forEach((t) => { if (!guardados[t.contratoId] || guardados[t.contratoId].dataVenda === undefined) t.dataVenda = ""; });

  const doc = { calculadoEm: new Date().toISOString(), origem: "servidor", dia: hoje, totais: out.totais, itens: out.itens };
  const g = await sb.rpc("gravar_configuracoes", { p_valores: { "comercial/risco_cancelamento": doc } });
  if (g.error) throw new Error(g.error.message);
  return { ok: true, dia: hoje, totais: out.totais, titulosDoDia: bills.length, conferidosNoSienge: conferidos, deConferir: porCliente.size, contratosLidos: lidos, contratosFaltando: faltam.length - lidos, ms: Date.now() - inicio };
}

async function riscoCancelamentoHandler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    return res.status(204).end();
  }
  // Rotina das 7h (CRON_SECRET) ou o botão "Atualizar" do app (login conferido no gateway).
  if (!authorized(req) && !req.integraEmail) return res.status(401).json({ error: "Faça login no Integra." });
  // 13/12/2026: prorrogação da suspensão (gerente comercial/ADM) e "posso prorrogar?" do app.
  const acaoUrl = (() => { try { return new URL(req.url, "http://x").searchParams.get("acao") || ""; } catch (e) { return ""; } })();
  if (acaoUrl === "pode" || acaoUrl === "prorrogar") return require("./risco-prorrogar")(req, res, acaoUrl);
  try {
    const out = await runRiscoCancelamento();
    console.log("[risco-cancelamento]", JSON.stringify(Object.assign({ por: req.integraEmail || "rotina" }, out.totais || out)));
    return res.status(200).json(out);
  } catch (e) {
    console.error("[risco-cancelamento]", e);
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

/** Depois do finalize: o risco de distrato usa o cache do dia. Chamada abandonada; a rotina segue sozinha. */
async function dispararRiscoCancelamento(req) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    await fetch(`${originFromReq(req)}/api/risco-cancelamento`, {
      method: "POST",
      headers: { Authorization: req.headers.authorization || "" },
      signal: ctrl.signal
    });
  } catch (e) {
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 10/12/2026: Marketing › Budget para o Integra no celular (lib/marketing-budget-core.js). Mesma conta da tela do
 * computador, no período padrão dela (janeiro a dezembro do ano corrente), para os empreendimentos com % em
 * marketing_budget_config. Grava configuracoes "marketing/budget_celular"; o app só lê. Cada chamada faz os
 * empreendimentos que couberem em ~40 s e chama a próxima até acabar (rotina das 7h e botão Atualizar do app).
 */
const MKT_DOC = "marketing/budget_celular";

async function outcomeMkt(tipo, start, end, ccId, depth) {
  const url = `${SIENGE_BULK_BASE}/bulk-data/v1/outcome?startDate=${encodeURIComponent(start)}&endDate=${encodeURIComponent(end)}`
    + `&selectionType=${tipo}&correctionIndexerId=0&correctionDate=2023-01-01&withAuthorizations=false&withBankMovements=true`
    + `&costCentersId=${encodeURIComponent(ccId)}`;
  try {
    const payload = await siengeFetchOnce(url);
    return (payload && payload.data) || (Array.isArray(payload) ? payload : []);
  } catch (err) {
    const status = Number(err && err.status);
    if (status === 404) return [];
    if (status === 429 && depth < 5) {
      await new Promise((r) => setTimeout(r, 2500 * (depth + 1)));
      return outcomeMkt(tipo, start, end, ccId, depth + 1);
    }
    if (status !== 507 || depth > 6 || start >= end) throw err;
    const mid = new Date(Date.parse(start + "T12:00:00Z") + Math.floor((Date.parse(end + "T12:00:00Z") - Date.parse(start + "T12:00:00Z")) / 2)).toISOString().slice(0, 10);
    const next = addDaysIso(mid, 1);
    if (!(mid >= start && mid < end && next <= end)) throw err;
    return (await outcomeMkt(tipo, start, mid, ccId, depth + 1)).concat(await outcomeMkt(tipo, next, end, ccId, depth + 1));
  }
}

/**
 * PPC e PCT que já viraram nota saem da verba inteira (tirarPpcQueVirouNota do computador): o realizado deles é a nota.
 * PPC: notas da entrega do pedido (deliveries-attended e purchase-invoices). PCT: títulos de nota do mesmo contrato
 * do credor desde a primeira medição. O que já virou nota fica guardado em configuracoes "marketing/pedidos_nota"
 * (não volta atrás); o que ainda não virou é conferido de novo a cada dia.
 */
const MKT_PEDIDOS = "marketing/pedidos_nota";

async function ppcTemNota(pedido) {
  const data = await siengePorCaminho(`/purchase-invoices/deliveries-attended?purchaseOrderId=${encodeURIComponent(pedido)}&limit=200`).catch(() => null);
  if (mktCore.notasFromDeliveries(data, pedido).length) return true;
  const rows = (data && data.results) || (Array.isArray(data) ? data : []);
  const seqs = [...new Set(rows.map((r) => r && r.sequentialNumber).filter((v) => v != null && v !== "").map(String))];
  for (const seq of seqs) {
    const inv = await siengePorCaminho(`/purchase-invoices/${encodeURIComponent(seq)}`).catch(() => null);
    if (inv && (String(inv.number || "").trim() || (inv.billId != null && inv.billId !== ""))) return true;
  }
  return false;
}

async function pctTemNota(titulo, hoje) {
  const bill = await siengePorCaminho(`/bills/${encodeURIComponent(titulo)}`).catch(() => null);
  const contract = String((bill && bill.contractNumber) || "").trim();
  const companyId = bill && (bill.companyId || bill.debtorId);
  const creditorId = bill && bill.creditorId;
  if (!contract || !companyId || !creditorId) return false;
  const med = await siengePorCaminho(`/supply-contracts/measurements/all?documentId=CT&contractNumber=${encodeURIComponent(contract)}&companyId=${encodeURIComponent(companyId)}&limit=200`).catch(() => null);
  const datas = ((med && med.results) || []).map((m) => String((m && m.measurementDate) || "").slice(0, 10)).filter(Boolean).sort();
  const inicio = datas[0] || String(bill.issueDate || "").slice(0, 10);
  if (!inicio) return false;
  let offset = 0;
  for (let pagina = 0; pagina < 8; pagina++) {
    const d = await siengePorCaminho(`/bills?startDate=${encodeURIComponent(inicio)}&endDate=${encodeURIComponent(hoje)}&creditorId=${encodeURIComponent(creditorId)}&limit=200&offset=${offset}`);
    const rows = (d && d.results) || [];
    if (mktCore.notasDoContrato(rows, contract, titulo).length) return true;
    const count = d && d.resultSetMetadata ? Number(d.resultSetMetadata.count) : 0;
    offset += rows.length;
    if (!rows.length || rows.length < 200 || (count && offset >= count)) break;
  }
  return false;
}

/** Devolve as chaves com nota e quantas ficaram sem conferir por falta de tempo. */
async function pedidosComNota(chaves, ctx) {
  const memo = ctx.pedidos;
  const falta = chaves.filter((k) => !(memo[k] && (memo[k].nota || memo[k].dia === ctx.hoje)));
  for (let i = 0; i < falta.length && Date.now() < ctx.limite; i += 4) {
    await Promise.all(falta.slice(i, i + 4).map(async (k) => {
      try {
        const nota = k.indexOf("PPC:") === 0 ? await ppcTemNota(k.slice(4)) : await pctTemNota(k.slice(4), ctx.hoje);
        memo[k] = { nota, dia: ctx.hoje };
      } catch (e) {
        memo[k] = { nota: false, dia: ctx.hoje, erro: true }; // não trava a rotina; confere de novo amanhã
      }
      ctx.pedidosMudou = true;
    }));
  }
  const semConferir = chaves.filter((k) => !(memo[k] && (memo[k].nota || memo[k].dia === ctx.hoje))).length;
  return { cobertos: chaves.filter((k) => memo[k] && memo[k].nota), semConferir };
}

/**
 * 10/12/2026: a verba conta desde a primeira despesa de MKT. Os anos fechados (só pagamentos, selectionType=P)
 * ficam guardados em configuracoes "marketing/budget_historico" e são relidos a cada 7 dias; um ano por vez,
 * dentro do tempo de cada chamada.
 */
const MKT_HIST = "marketing/budget_historico";
const MKT_REGRA = "VGV × % (centro de custo) desde a primeira despesa de MKT";
/* 13/12/2026: o mesmo cálculo serve ao Budget comercial (grupo 05.01 DESPESAS COMERCIAIS). VGV e % vêm do centro de
   custo (centros_custo.valor_vgv e extra.perc_mkt / extra.perc_comercial); sem % no centro, o MKT usa o antigo
   (marketing_budget_config). Os centros que compõem cada empreendimento: marketing_budget_config.ccs (MKT) e
   configuracoes "comercial/budget_config" (Comercial).
   17/12/2026: no Comercial, o empreendimento sem composição própria usa os centros do MKT; grupos 05.01 DESPESAS
   COMERCIAIS e 05.04 PESSOAL; sem % no centro, 1,1%. */
const BUDGET_DOCS = {
  mkt: { doc: MKT_DOC, hist: MKT_HIST, regra: MKT_REGRA },
  comercial: { doc: "comercial/budget_celular", hist: "comercial/budget_historico", regra: "VGV × % comercial (centro de custo; padrão 1,1%) desde a primeira despesa; só as contas dos grupos comerciais e pessoal", cfg: "comercial/budget_config" }
};
const MKT_HIST_ANO0 = 2019;

async function historicoMkt(e, ctx) {
  const ano = Number(ctx.hoje.slice(0, 4));
  let h = ctx.hist[e.id];
  const velho = !h || !h.em || (Date.parse(ctx.hoje) - Date.parse(h.em)) > 7 * 864e5 || String(h.ccs || "") !== e.ccs.join(",");
  if (velho) { h = ctx.hist[e.id] = { em: ctx.hoje, ccs: e.ccs.join(","), anos: {} }; ctx.histMudou = true; }
  for (let y = MKT_HIST_ANO0; y < ano; y++) {
    if (h.anos[y]) continue;
    if (Date.now() > ctx.limiteHist) return null; // continua na próxima chamada
    const ini = `${y}-01-01`, fim = `${y}-12-31`;
    const bills = [];
    for (const cc of e.ccs) bills.push(...(await outcomeMkt("P", ini, fim, cc, 0)));
    const rows = mktCore.montarGastos(mktCore.mesclarTitulos(bills), e.ccs, ini, fim, ctx.hoje);
    h.anos[y] = mktCore.historicoDoAno(rows, ctx.grupo);
    ctx.histMudou = true;
  }
  const out = [];
  Object.keys(h.anos).forEach((y) => { if (Number(y) < ano) out.push(...h.anos[y]); });
  return out;
}

async function calcularEmpreendimentoMkt(e, ctx) {
  const historico = await historicoMkt(e, ctx);
  if (!historico) return { pendente: true };
  const bills = [];
  await Promise.all(e.ccs.map(async (cc) => {
    const [p, d] = await Promise.all([outcomeMkt("P", ctx.inicio, ctx.fim, cc, 0), outcomeMkt("D", ctx.inicio, ctx.fim, cc, 0)]);
    bills.push(...p, ...d);
  }));
  let rows = mktCore.montarGastos(mktCore.mesclarTitulos(bills), e.ccs, ctx.inicio, ctx.fim, ctx.hoje);
  const ped = mktCore.pedidosAbertos(rows);
  const notas = await pedidosComNota(ped.abertos, ctx);
  if (notas.semConferir) return { pendente: true, semConferir: notas.semConferir }; // continua na próxima chamada
  rows = mktCore.tirarPedidosCobertos(rows, ped.cobertos.concat(notas.cobertos));
  const r = mktCore.resumo({ rows, historico, vgv: e.vgv, pct: e.pct, grupo: ctx.grupo, inicio: ctx.inicio, fim: ctx.fim });
  return Object.assign({ cc: e.id, nome: e.nome, ccs: e.ccs, vgv: e.vgv, pct: e.pct, titulos: bills.length, calculadoEm: new Date().toISOString() }, r);
}

async function runMarketingBudget(opts) {
  const tipo = opts && opts.tipo === "comercial" ? "comercial" : "mkt";
  const B = BUDGET_DOCS[tipo];
  const sb = sbAdmin();
  const t0 = Date.now();
  const hoje = todayIsoSP();
  const ano = hoje.slice(0, 4);
  const inicio = `${ano}-01-01`, fim = `${ano}-12-31`;
  const [cfgR, visR, docR, pedR, histR, ccR, mktR] = await Promise.all([
    tipo === "mkt" ? sb.from("marketing_budget_config").select("id, ccs, pct")
      : sb.from("configuracoes").select("valor").eq("chave", B.cfg).maybeSingle(),
    sb.from("configuracoes").select("valor").eq("chave", "crm_plano_visoes_v2").maybeSingle(),
    sb.from("configuracoes").select("valor").eq("chave", B.doc).maybeSingle(),
    sb.from("configuracoes").select("valor").eq("chave", MKT_PEDIDOS).maybeSingle(),
    sb.from("configuracoes").select("valor").eq("chave", B.hist).maybeSingle(),
    sb.from("centros_custo").select("id, valor_vgv, extra").limit(5000),
    tipo === "comercial" ? sb.from("marketing_budget_config").select("id, ccs") : Promise.resolve({ data: [] })
  ]);
  if (cfgR.error) throw new Error(cfgR.error.message);
  if (ccR.error) throw new Error(ccR.error.message);
  const ccv = new Map((ccR.data || []).map((l) => [String(l.id), l]));
  // Configuração dos centros que compõem cada empreendimento (e o % antigo, só no MKT).
  const cfgPor = new Map();
  if (tipo === "mkt") (cfgR.data || []).forEach((c) => { if (c && c.id !== "_categorias") cfgPor.set(String(c.id), { ccs: c.ccs, pct: c.pct }); });
  else {
    const v = (cfgR.data && cfgR.data.valor) || {};
    Object.keys(v).forEach((id) => { if (id !== "_categorias" && v[id] && typeof v[id] === "object") cfgPor.set(String(id), { ccs: v[id].ccs }); });
    // 17/12/2026: empreendimentos e centros do MKT onde o comercial não tem os seus.
    ((mktR && mktR.data) || []).forEach((c) => {
      const id = String(c && c.id || "");
      if (!id || id === "_categorias") return;
      const atual = cfgPor.get(id);
      if (!atual || !(Array.isArray(atual.ccs) && atual.ccs.length)) cfgPor.set(id, { ccs: c.ccs });
    });
  }
  const campo = mktCore.TIPOS_BUDGET[tipo].campoPct;
  const candidatos = new Set([...cfgPor.keys()]);
  (ccR.data || []).forEach((l) => { const ex = l.extra || {}; if (ex[campo] != null && ex[campo] !== "") candidatos.add(String(l.id)); });
  const vgvR = await sb.from("obra_vgv").select("id, nome, vgv").in("id", [...candidatos]);
  const obra = new Map((vgvR.data || []).map((l) => [String(l.id), l]));
  const cfgs = [...candidatos].map((id) => {
    const c = cfgPor.get(id) || {};
    const vp = mktCore.vgvEPct(ccv.get(id), (obra.get(id) || {}).vgv, tipo, c.pct);
    return { id, ccs: c.ccs, vgv: vp.vgv, pct: vp.pct };
  }).filter((c) => c.pct != null && Number.isFinite(Number(c.pct)) && Number(c.pct) > 0);
  let visoes = visR.data && visR.data.valor;
  if (typeof visoes === "string") { try { visoes = JSON.parse(visoes); } catch (e) { visoes = []; } }
  const ctx = { hoje, inicio, fim, grupo: mktCore.grupoDoTipo(visoes, tipo), limite: t0 + 40000, pedidos: (pedR.data && pedR.data.valor) || {}, pedidosMudou: false,
    hist: (histR.data && histR.data.valor) || {}, histMudou: false, limiteHist: t0 + 25000 };

  // Retoma o dia: o que já foi calculado hoje fica; recomeça do zero num dia novo ou com opts.refazer.
  const ant = (docR.data && docR.data.valor) || {};
  const mesmoDia = ant.dia === hoje && ant.inicio === inicio && ant.regra === B.regra && !(opts && opts.refazer);
  const feitos = {};
  // 10/12/2026: empreendimento que ficou com erro do Sienge é calculado de novo na próxima chamada (a rotina de
  // hora em hora refaz quando o Sienge volta); o último resultado bom continua guardado até lá.
  if (mesmoDia) (ant.empreendimentos || []).forEach((x) => { if (x && x.cc && !x.erro) feitos[x.cc] = x; });
  const ents = cfgs.map((c) => {
    const id = String(c.id), o = obra.get(id) || {};
    const ccs = [...new Set((Array.isArray(c.ccs) && c.ccs.length ? c.ccs : [id]).map(String))];
    return { id, nome: o.nome || "", vgv: c.vgv, pct: Number(c.pct), ccs };
  });
  const pend = ents.filter((e) => !feitos[e.id]);
  const erros = (mesmoDia && ant.erros) || {};
  let feitosAgora = 0;
  for (const e of pend) {
    if (Date.now() - t0 > 30000 && feitosAgora) break; // deixa folga para gravar; o resto vai na próxima chamada
    try {
      const r = await calcularEmpreendimentoMkt(e, ctx);
      feitosAgora++;
      if (r.pendente) break; // faltou tempo para conferir as notas dos pedidos; a próxima chamada continua daqui
      feitos[e.id] = r;
      delete erros[e.id];
      continue;
    } catch (err) {
      erros[e.id] = String((err && err.message) || err).slice(0, 200);
      // 10/12/2026: Sienge fora (502) não apaga o que já estava calculado: mantém o último resultado com dados
      // (mesmo que já marcado com erro numa tentativa anterior) e só anota o erro. Antes, a 2ª falha seguida
      // gravava o empreendimento vazio e a tela do celular ficava em branco.
      const ultimo = (ant.empreendimentos || []).find((x) => x && x.cc === e.id && Array.isArray(x.categorias));
      feitos[e.id] = Object.assign({}, ultimo || { cc: e.id, nome: e.nome }, { erro: erros[e.id], erroEm: new Date().toISOString() });
    }
    feitosAgora++;
  }
  const faltam = ents.filter((e) => !feitos[e.id]).map((e) => e.id);
  const doc = {
    calculadoEm: new Date().toISOString(), dia: hoje, inicio, fim, regra: B.regra, tipo,
    completo: !faltam.length, faltam, erros,
    empreendimentos: ents.map((e) => feitos[e.id]).filter(Boolean)
  };
  // 13/12/2026: vendas líquidas desde o início do marketing (custo por venda no app). Uma leitura por dia, com o cálculo completo.
  if (!faltam.length) {
    if (mesmoDia && ant.vendasLiq && ant.vendasLiqDia === hoje) { doc.vendasLiq = ant.vendasLiq; doc.vendasLiqDia = hoje; }
    else {
      try {
        const vr = await sb.from("comercial_batimento").select("id, vendas, distratos").like("id", "____-__");
        if (vr.error) throw new Error(vr.error.message);
        doc.vendasLiq = mktCore.vendasLiquidas(vr.data || [], ents.map((e) => ({ id: e.id, ccs: e.ccs, inicioMkt: (feitos[e.id] || {}).inicioMkt || "" })));
        doc.vendasLiqDia = hoje;
      } catch (err) { if (ant.vendasLiq) doc.vendasLiq = ant.vendasLiq; }
    }
  } else if (ant.vendasLiq) doc.vendasLiq = ant.vendasLiq;
  const valores = { [B.doc]: doc };
  if (ctx.pedidosMudou) valores[MKT_PEDIDOS] = ctx.pedidos;
  if (ctx.histMudou) valores[B.hist] = ctx.hist;
  const g = await sb.rpc("gravar_configuracoes", { p_valores: valores });
  if (g.error) throw new Error(g.error.message);
  return { ok: true, tipo, dia: hoje, feitosAgora, faltam: faltam.length, erros: Object.keys(erros).length, ms: Date.now() - t0 };
}

/**
 * Chama a parte seguinte do cálculo. 10/12/2026: o token do usuário é retirado do pedido pelo login do gateway,
 * então a continuação vai com a autorização da rotina (CRON_SECRET da Vercel), só servidor → servidor.
 * "passo" limita a corrente para não girar sem fim.
 */
async function dispararMarketing(req, tipo) {
  const passo = Number(req.headers["x-mkt-passo"] || 0) + 1;
  if (passo > 40) return;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  const segredo = process.env.CRON_SECRET || "";
  const h = { Authorization: segredo ? `Bearer ${segredo}` : (req.headers.authorization || ""), "X-Mkt-Passo": String(passo) };
  try {
    await fetch(`${originFromReq(req)}/api/marketing-budget-celular${tipo === "comercial" ? "?tipo=comercial" : ""}`, { method: "POST", headers: h, signal: ctrl.signal });
  } catch (e) {
  } finally {
    clearTimeout(timer);
  }
}

/* 10/12/2026: batimento de vendas e distratos (tabela comercial_batimento, uma linha por mês) numa rotina própria.
   Antes ele só rodava no fim da fila das 7h (depois do controle financeiro), que não chegava ao fim, e a tabela
   ficava vazia: a home e o módulo Vendas do celular (e o Dashboard Comercial) buscavam 2 anos de contratos no Sienge
   a cada abertura. Começa às 7h junto com as outras rotinas e pode ser chamada pelo app (login). Do mês atual
   para trás, 2 meses por vez, ~40 s por chamada; continua sozinha até fechar e grava _meta { date, done }. */
const COM_ESTADO = "_cel_state";
async function dispararComercial(req, passo) {
  const n = Number(passo != null ? passo : (req.headers["x-com-passo"] || 0)) + 1;
  if (n > 40) return;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  const segredo = process.env.CRON_SECRET || "";
  const h = { Authorization: segredo ? `Bearer ${segredo}` : (req.headers.authorization || ""), "X-Com-Passo": String(n) };
  try {
    await fetch(`${originFromReq(req)}/api/comercial-batimento`, { method: "POST", headers: h, signal: ctrl.signal });
  } catch (e) {
  } finally {
    clearTimeout(timer);
  }
}

async function comercialBatimentoHandler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    return res.status(204).end();
  }
  if (!authorized(req) && !req.integraEmail) return res.status(401).json({ error: "Faça login no Integra." });
  const P = require("./painel-diario");
  const today = todayIsoSP();
  const started = Date.now();
  const doApp = !authorized(req);
  try {
    const meta = await P.lerControle("_meta").catch(() => null);
    if (meta && meta.date === today && meta.done) return res.status(200).json({ done: true, date: today });
    let st = await P.lerControle(COM_ESTADO).catch(() => null);
    if (!st || st.date !== today) st = { date: today, index: 0, months: P.monthsUntil(today).map((m) => m.id).reverse() };
    // Pedido do app com outra chamada rodando agora: não duplica o trabalho.
    if (doApp && st.em && Date.now() - st.em < 55000) return res.status(202).json({ done: false, rodando: true, index: st.index, total: st.months.length });
    st.em = Date.now();
    await P.gravarControle(COM_ESTADO, st);
    const log = [];
    // 10/12/2026: um mês por vez, Sienge com poucas tentativas e prazo por consulta (a função tem 60 s; com as
    // esperas longas do siengeFetch ela era cortada no 1º mês e recomeçava sempre do zero). Mês que falha não é
    // gravado (nada de mês zerado no banco): fica em st.falhas e é tentado de novo no fim da volta.
    st.falhas = st.falhas || [];
    const rapido = async (path) => {
      const all = [];
      const sep = path.includes("?") ? "&" : "?";
      for (let off = 0, total = null; total == null || off < total; off += 200) {
        let res, ultimo;
        for (let t = 0; t < 3 && !res; t++) {
          try {
            const r = await fetch(`${SIENGE_API_BASE}${path}${sep}limit=200&offset=${off}`, { headers: { Authorization: SIENGE_AUTH, Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
            if (r.status === 429) {
              // Limite de chamadas do Sienge: espera o que ele pedir (Retry-After) ou 5 s.
              ultimo = new Error("Sienge 429 (limite de chamadas)");
              const ra = Number(r.headers.get("retry-after"));
              await new Promise((ok) => setTimeout(ok, Math.min(Number.isFinite(ra) && ra > 0 ? ra * 1000 : 5000, 10000)));
              continue;
            }
            if (r.status >= 500) { ultimo = new Error("Sienge " + r.status); await new Promise((ok) => setTimeout(ok, 1500 * (t + 1))); continue; }
            if (!r.ok) throw new Error("Sienge " + r.status);
            const tx = await r.text();
            res = tx ? JSON.parse(tx) : {};
          } catch (e) { ultimo = e; if (/Sienge 4\d\d/.test(e.message)) throw e; }
        }
        if (!res) throw ultimo || new Error("Sienge sem resposta");
        const l = res.results || [];
        all.push(...l);
        if (total == null) total = res.resultSetMetadata && res.resultSetMetadata.count != null ? res.resultSetMetadata.count : l.length;
        if (l.length < 200) break;
      }
      return all;
    };
    while (st.index < st.months.length && Date.now() - started < 35000) {
      const id = st.months[st.index];
      const [y, m] = id.split("-").map(Number);
      try {
        const row = await P.fetchMonth(rapido, y, m, true);
        await P.saveMonth(row);
        st.falhas = st.falhas.filter((x) => x !== id);
        log.push(id + ": " + row.vendas.length + "/" + row.distratos.length);
      } catch (e) {
        if (st.falhas.indexOf(id) < 0) st.falhas.push(id);
        log.push(id + " falhou: " + e.message);
      }
      st.index += 1;
      st.em = Date.now();
      await P.gravarControle(COM_ESTADO, st);
    }
    // Fim da volta com meses que falharam: tenta só eles mais uma vez (uma volta extra por dia).
    if (st.index >= st.months.length && st.falhas.length && !st.repescagem) {
      st.repescagem = true;
      st.months = st.months.concat(st.falhas);
      st.falhas = [];
    }
    const done = st.index >= st.months.length;
    if (done) {
      st.em = 0;
      await P.gravarControle(COM_ESTADO, st);
      await P.gravarControle("_meta", { date: today, done: true, falhas: st.falhas || [], months: st.months, updatedAt: new Date().toISOString() });
    } else {
      st.em = 0;
      await P.gravarControle(COM_ESTADO, st);
      await dispararComercial(req);
    }
    console.log("[comercial-batimento]", JSON.stringify({ por: req.integraEmail || "rotina", index: st.index, total: st.months.length, falhas: st.falhas, log }));
    return res.status(200).json({ done, index: st.index, total: st.months.length });
  } catch (e) {
    console.error("[comercial-batimento]", e);
    return res.status(500).json({ error: e.message });
  }
}

async function marketingBudgetHandler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    return res.status(204).end();
  }
  if (!authorized(req) && !req.integraEmail) return res.status(401).json({ error: "Faça login no Integra." });
  try {
    const q = new URL(String(req.url || "/"), "http://x").searchParams;
    const refazer = String((req.query && req.query.refazer) || q.get("refazer") || "") === "1";
    const tipo = String((req.query && req.query.tipo) || q.get("tipo") || "") === "comercial" ? "comercial" : "mkt";
    const out = await runMarketingBudget({ refazer, tipo });
    console.log("[marketing-budget]", JSON.stringify(Object.assign({ por: req.integraEmail || "rotina" }, out)));
    // 13/12/2026: terminado o MKT, a corrente segue para o Budget comercial.
    if (out.faltam) await dispararMarketing(req, tipo);
    else if (tipo === "mkt") await dispararMarketing(req, "comercial");
    return res.status(200).json(out);
  } catch (e) {
    console.error("[marketing-budget]", e);
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

/** Credores entram no mesmo batimento das 7h. A chamada é abandonada; a função segue sozinha até fechar o dia. */
async function dispararCredores(req) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    await fetch(`${originFromReq(req)}/api/sync-creditors`, {
      headers: { Authorization: req.headers.authorization || "" },
      signal: ctrl.signal
    });
  } catch (e) {
  } finally {
    clearTimeout(timer);
  }
}

/** Distrato, cessão e aditamento pendentes entram no mesmo batimento das 7h. */
async function dispararDistratoFollowup(req) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    await fetch(`${originFromReq(req)}/api/distrato-followup`, {
      headers: { Authorization: req.headers.authorization || "" },
      signal: ctrl.signal
    });
  } catch (e) {
  } finally {
    clearTimeout(timer);
  }
}

/** A posição de estoque só fecha depois da fila. Espera o batimento responder e o deixa seguir sozinho. */
async function dispararEstoque(req) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    await fetch(`${originFromReq(req)}/api/estoque-batimento`, {
      headers: { Authorization: req.headers.authorization || "" },
      signal: ctrl.signal
    });
    clearTimeout(timer);
  } catch (e) {
    clearTimeout(timer);
  }
}

/**
 * O plano da Vercel tem duas rotinas agendadas e as duas já estão em uso: o batimento da
 * caução sai daqui. A chamada é abandonada depois de enviada; a função da caução segue sozinha.
 */
async function dispararCaucao(req) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    // 24/12/2026: a leitura em massa da caução passa de 60 s; roda no servidor de 5 min (mesmo código e trava).
    await fetch(`${originFromReq(req)}/api/rotinas-telas?rotina=caucao`, {
      headers: { Authorization: req.headers.authorization || "" },
      signal: ctrl.signal
    });
  } catch (e) {
  } finally {
    clearTimeout(timer);
  }
}

// 16/12/2026: prazo da rodada da rotina da manhã. Sem ele, uma consulta lenta do Sienge (com 5 tentativas) prendia a
// função até a Vercel derrubá-la aos 60 s, sem gravar o estado: a fila da cobrança não andava desde 13/12.
// O prazo fica no contexto do pedido (AsyncLocalStorage): outras rotinas que rodam ao mesmo tempo na mesma
// instância não são afetadas.
const PRAZO = new (require("async_hooks").AsyncLocalStorage)();
async function siengeFetch(url, retries = 5) {
  let last;
  const prazoRodada = (PRAZO.getStore() || {}).ate || 0;
  for (let i = 0; i < retries; i++) {
    const resta = prazoRodada ? prazoRodada - Date.now() : 0;
    if (prazoRodada && resta < 3000) throw last || new Error("Sienge: sem tempo nesta rodada");
    const ctrl = prazoRodada ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), resta) : null;
    try {
      const res = await fetch(url, { headers: { Authorization: SIENGE_AUTH, Accept: "application/json" }, signal: ctrl ? ctrl.signal : undefined }).finally(() => timer && clearTimeout(timer));
      if (res.status === 429 || res.status >= 500) {
        last = new Error(`Sienge ${res.status}`);
        if (prazoRodada && Date.now() + Math.min(4000 * 2 ** i, 20000) > prazoRodada - 3000) throw last;
        await new Promise((r) => setTimeout(r, Math.min(4000 * 2 ** i, 20000)));
        continue;
      }
      if (!res.ok) throw new Error(`Sienge ${res.status}: ${await res.text()}`);
      const text = await res.text();
      return text ? JSON.parse(text) : {};
    } catch (e) {
      last = e && e.name === "AbortError" ? new Error("Sienge demorou demais (rodada encerrada)") : e;
      if (prazoRodada && Date.now() > prazoRodada - 3000) throw last;
      if (i < retries - 1) await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    }
  }
  throw last;
}

async function fetchAllPages(path, pageSize = 200) {
  const all = [];
  let offset = 0;
  let total = null;
  const sep = path.includes("?") ? "&" : "?";
  do {
    const res = await siengeFetch(`${SIENGE_API_BASE}${path}${sep}limit=${pageSize}&offset=${offset}`);
    const results = res.results || [];
    if (total == null) total = res.resultSetMetadata && res.resultSetMetadata.count != null
      ? res.resultSetMetadata.count : results.length;
    all.push(...results);
    offset += pageSize;
    if (offset < total) await new Promise((r) => setTimeout(r, 400));
  } while (offset < total);
  return all;
}

function internalCompanyIds(customRaw) {
  const allowed = [1, 2, 3, 6, 13, 28, 32];
  try {
    const custom = typeof customRaw === "string" ? JSON.parse(customRaw || "{}") : (customRaw || {});
    const ids = Object.entries(custom)
      .filter(([, c]) => c && typeof c === "object" && (c.cobranca_interna === 1 || c.cobranca_interna === true || c.cobranca_interna === "1"))
      .map(([, c]) => Number(c.company_id ?? c.id))
      .filter(Number.isFinite);
    if (ids.length) return [...new Set(ids)];
  } catch (e) {}
  return allowed;
}

function installmentDueIso(inst) {
  return String((inst && inst.dueDate) || "").slice(0, 10);
}

function installmentIsSettled(inst) {
  if (!inst) return true;
  const sit = String(inst.installmentSituation || inst.situation || inst.status || "").toLowerCase();
  if (sit === "2" || sit === "paid" || /quitad|paga/.test(sit)) return true;
  if (inst.isValidReceipt === true) return true;
  const cb = inst.currentBalance;
  if (cb !== undefined && cb !== null && Number(cb) <= 0.009) return true;
  const recs = Array.isArray(inst.receipts) ? inst.receipts : [];
  return recs.some((r) => {
    const op = String(r.operationTypeId || r.typeId || r.type || "");
    const val = Number(r.netReceiptValue || r.receiptValue || r.value || 0);
    const dt = r.paymentDate || r.receiptDate || r.date;
    return dt && (String(op) === "2" || val > 0.009);
  });
}

function installmentOverdueAmount(inst) {
  if (inst.correctedValueWithAdditions !== undefined && inst.correctedValueWithAdditions !== null) {
    return Number(inst.correctedValueWithAdditions) || 0;
  }
  if (inst.correctedValueWithoutAdditions !== undefined && inst.correctedValueWithoutAdditions !== null) {
    return (Number(inst.correctedValueWithoutAdditions) || 0) + (Number(inst.interest) || 0) + (Number(inst.fine) || 0);
  }
  return (Number(inst.value) || 0) + (Number(inst.interest) || 0) + (Number(inst.fine) || 0);
}

function summarizeOpenDefaulterBill(bill) {
  const todayIso = todayIsoSP();
  const all = (bill && bill.defaulterInstallments) || [];
  const open = all.filter((inst) => {
    if (installmentIsSettled(inst)) return false;
    const due = installmentDueIso(inst);
    if (due && due > todayIso) return false;
    return true;
  });
  let value = 0, interest = 0, fine = 0, daysDelay = 0;
  open.forEach((inst) => {
    value += installmentOverdueAmount(inst);
    interest += Number(inst.interest) || 0;
    fine += Number(inst.fine) || 0;
    const delay = inst.daysOfDelay !== undefined ? inst.daysOfDelay : (inst.daysDelay || 0);
    if (Number(delay) > daysDelay) daysDelay = Number(delay) || 0;
  });
  return { value, interest, fine, daysDelay, installments: open };
}

function paidDaysFromDate(dateStr, today) {
  const clean = String(dateStr || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return null;
  const rDate = new Date(clean + "T12:00:00");
  const todayDate = new Date(today + "T12:00:00");
  const diffDays = Math.floor((todayDate - rDate) / (1000 * 60 * 60 * 24));
  if (!Number.isFinite(diffDays) || diffDays < 0) return null;
  return diffDays;
}

function collectIncomePaidEntries(rows, today) {
  const map = new Map();
  (rows || []).forEach((item) => {
    const bId = item.billReceivableId || item.receivableBillId || item.billId || item.documentId || item.invoiceId || item.id;
    if (!bId) return;
    const dates = [];
    if (item.receipts && Array.isArray(item.receipts)) {
      item.receipts.forEach((receipt) => {
        if (String(receipt.operationTypeId) === "2" && receipt.paymentDate) dates.push(receipt.paymentDate);
      });
    }
    if (!dates.length && (item.paymentDate || item.receiptDate)) dates.push(item.paymentDate || item.receiptDate);
    dates.forEach((dateStr) => {
      const days = paidDaysFromDate(dateStr, today);
      if (days == null) return;
      const key = String(bId);
      const cur = map.get(key);
      if (cur === undefined || days < cur) map.set(key, days);
    });
  });
  return Array.from(map.entries());
}

function linhasBulk(res) {
  if (!res || typeof res !== "object") return null;
  if (Array.isArray(res)) return res;
  if (Array.isArray(res.data)) return res.data;
  if (Array.isArray(res.results)) return res.results;
  if (res.data && Array.isArray(res.data.results)) return res.data.results;
  return null;
}

function idTitulo(bill) {
  return String((bill && (bill.receivableBillId || bill.id || bill.saleId)) || "");
}

function tituloTrazSubJudice(bill, ids) {
  const id = idTitulo(bill);
  if (id && ids && ids.has(id)) return true;
  return !!(bill && Array.isArray(bill.underJudgmentInstallments) && bill.underJudgmentInstallments.length);
}

function normalizeBill(bill, underJudgmentIds) {
  const installments = []
    .concat(bill.defaulterInstallments || [])
    .concat(bill.underJudgmentInstallments || []);
  const mapped = {
    id: bill.receivableBillId || String(bill.id),
    saleId: bill.receivableBillId ? Number(bill.receivableBillId) : (bill.saleId || 100),
    realSaleId: bill.saleId,
    customerId: bill.clientId ? Number(bill.clientId) : (bill.customerId || 0),
    clientName: bill.clientName || `Cliente #${bill.clientId}`,
    companyId: bill.companyId,
    costCentersId: bill.costCentersId || [],
    costCenterId: bill.costCenterId || (bill.costCentersId && bill.costCentersId[0]) || null,
    units: bill.units || "N/D",
    value: 0, interest: 0, fine: 0, daysDelay: 0,
    slipStatus: "Vencido",
    subjudice: tituloTrazSubJudice(bill, underJudgmentIds) ? "S" : "N",
    defaulterInstallments: installments,
    defaulterJudicialActivities: bill.defaulterJudicialActivities || [],
    totalInstallmentsCount: (bill.defaulterInstallments ? bill.defaulterInstallments.length : 0)
      + (bill.normalInstallments ? bill.normalInstallments.length : 0)
      + (bill.inBillingInstallments ? bill.inBillingInstallments.length : 0)
      + (bill.underJudgmentInstallments ? bill.underJudgmentInstallments.length : 0)
  };
  const open = summarizeOpenDefaulterBill(mapped);
  mapped.value = open.value;
  mapped.interest = open.interest;
  mapped.fine = open.fine;
  mapped.daysDelay = open.daysDelay;
  mapped.defaulterInstallments = open.installments || [];
  return mapped;
}

const DEFAULTERS_CACHE_REV = 5;

function documentoExtratoEhCt(row) {
  const tipo = String((row && (row.documentIdentificationId || row.documentId || row.documentsId)) || "").trim().toUpperCase();
  if (!tipo || /^\d+$/.test(tipo)) return true;
  return tipo === "CT";
}

function idTituloExtrato(row) {
  return String((row && (row.billReceivableId || row.receivableBillId)) || "").replace(/^B-/, "").split("-")[0];
}

function diasAtrasoParcela(due, today) {
  const iso = String(due || "").slice(0, 10);
  if (!iso || iso > today) return 0;
  const a = new Date(iso + "T12:00:00");
  const b = new Date(today + "T12:00:00");
  return Math.max(0, Math.round((b.getTime() - a.getTime()) / 86400000));
}

function rotuloUnidadesExtrato(row) {
  if (!row) return "N/D";
  if (typeof row.units === "string" && row.units.trim()) return row.units;
  if (Array.isArray(row.units)) {
    const names = row.units.map((u) => u && (u.name || u.unitName || u.id)).filter(Boolean);
    if (names.length) return names.join(", ");
  }
  return row.unitName || "N/D";
}

function linhasDoExtrato(res) {
  if (!res) return [];
  if (Array.isArray(res)) return res;
  if (Array.isArray(res.data)) return res.data;
  if (Array.isArray(res.results)) return res.results;
  return [];
}

async function siengeFetchOnce(url, ate) {
  // 24/12/2026: com "ate" (horário limite), a consulta é cancelada antes de a Vercel derrubar a função aos 60 s.
  const resta = ate ? ate - Date.now() : 0;
  if (ate && resta < 3000) { const e = new Error("Sienge: sem tempo nesta rodada"); e.prazo = true; throw e; }
  let res;
  try {
    res = await fetch(url, { headers: { Authorization: SIENGE_AUTH, Accept: "application/json" }, signal: ate ? AbortSignal.timeout(resta) : undefined });
  } catch (e) {
    if (ate && (e.name === "TimeoutError" || e.name === "AbortError")) { const x = new Error("Sienge demorou demais (rodada encerrada)"); x.prazo = true; throw x; }
    throw e;
  }
  if (!res.ok) {
    const err = new Error("Sienge " + res.status);
    err.status = res.status;
    throw err;
  }
  const text = await res.text();
  return text ? JSON.parse(text) : {};
}

async function fetchExtratoVencidoCc(ccId, today) {
  const url = (s, e) => `${SIENGE_BULK_BASE}/bulk-data/v1/customer-extract-history?startDueDate=${s}&endDueDate=${e}&costCenterId=${encodeURIComponent(ccId)}`
    + "&documentsId=CT&includeRemadeInstallments=false&includeCanceledInstallments=false&includeRevokedInstallments=false&includeRenegotiatedDischarge=false";
  const get = async (s, e, depth) => {
    try {
      return linhasDoExtrato(await siengeFetchOnce(url(s, e)));
    } catch (err) {
      const status = Number(err && err.status);
      if (status === 429 && depth < 4) {
        await new Promise((r) => setTimeout(r, 2000));
        return get(s, e, depth + 1);
      }
      if (status === 404) return [];
      const sy = Number(String(s).slice(0, 4));
      const ey = Number(String(e).slice(0, 4));
      if (status !== 507 || depth > 6 || ey - sy < 1) throw err;
      const mid = Math.floor((sy + ey) / 2);
      const left = await get(s, mid + "-12-31", depth + 1);
      const right = await get((mid + 1) + "-01-01", e, depth + 1);
      return left.concat(right);
    }
  };
  return get("1996-01-01", today, 0);
}

function incluirParcelasForaDaCobranca(normalized, rows, today, companyId) {
  const porId = new Set();
  const porVencimento = new Set();
  const porTitulo = new Map();
  (normalized || []).forEach((b) => {
    const billId = String(b.id);
    porTitulo.set(billId, b);
    (b.defaulterInstallments || []).forEach((inst) => {
      const id = String(inst.installmentId || inst.id || "");
      const due = String(inst.dueDate || "").slice(0, 10);
      if (id) porId.add(billId + "|" + id);
      if (due) porVencimento.add(billId + "|" + due);
    });
  });
  const extras = new Map();
  (rows || []).forEach((row) => {
    if (!row || !documentoExtratoEhCt(row)) return;
    const billId = idTituloExtrato(row);
    if (!billId) return;
    (row.installments || []).forEach((p) => {
      if (!p) return;
      const due = String(p.dueDate || "").slice(0, 10);
      if (!due || due >= today) return;
      const saldo = Number(p.currentBalance);
      const comAcr = Number(p.currentBalanceWithAddition);
      const valor = Number.isFinite(comAcr) && comAcr > 0.009 ? comAcr : (Number.isFinite(saldo) ? saldo : 0);
      if (!(valor > 0.009)) return;
      const instId = String(p.id || p.installmentId || "");
      if (instId && porId.has(billId + "|" + instId)) return;
      if (due && porVencimento.has(billId + "|" + due)) return;
      const chave = billId + "|" + (instId || due) + "|" + due;
      let acc = extras.get(chave);
      if (!acc) {
        const cliente = row.customer || {};
        acc = {
          billId,
          instId,
          due,
          saldo: 0,
          valor: 0,
          companyId: row.companyId || companyId,
          customerId: cliente.id != null ? Number(cliente.id) : (row.clientId != null ? Number(row.clientId) : 0),
          clientName: cliente.name || cliente.tradeName || row.clientName || "Cliente",
          costCenterId: row.costCenterId || null,
          units: rotuloUnidadesExtrato(row),
          conditionType: p.conditionType || p.paymentConditionType || p.paymentCondition || ""
        };
        extras.set(chave, acc);
      }
      acc.saldo += Number.isFinite(saldo) ? saldo : valor;
      acc.valor += valor;
    });
  });
  let acrescentadas = 0;
  extras.forEach((acc) => {
    if (!(acc.valor > 0.009)) return;
    const inst = {
      id: acc.instId || undefined,
      installmentId: acc.instId || undefined,
      dueDate: acc.due,
      currentBalance: acc.saldo,
      correctedValueWithAdditions: acc.valor,
      conditionType: acc.conditionType,
      receipts: [],
      daysOfDelay: diasAtrasoParcela(acc.due, today),
      foraDaCobranca: true
    };
    let bill = porTitulo.get(acc.billId);
    if (!bill) {
      bill = {
        id: acc.billId,
        saleId: Number(acc.billId) || acc.billId,
        realSaleId: null,
        customerId: acc.customerId,
        clientName: acc.clientName,
        companyId: acc.companyId,
        costCentersId: acc.costCenterId ? [acc.costCenterId] : [],
        costCenterId: acc.costCenterId,
        units: acc.units,
        value: 0,
        interest: 0,
        fine: 0,
        daysDelay: 0,
        slipStatus: "Vencido",
        subjudice: "N",
        defaulterInstallments: [],
        defaulterJudicialActivities: [],
        totalInstallmentsCount: 0,
        foraDaCobranca: true
      };
      porTitulo.set(acc.billId, bill);
      normalized.push(bill);
    }
    bill.defaulterInstallments = bill.defaulterInstallments || [];
    bill.defaulterInstallments.push(inst);
    bill.totalInstallmentsCount = (Number(bill.totalInstallmentsCount) || 0) + 1;
    const open = summarizeOpenDefaulterBill(bill);
    bill.value = open.value;
    bill.interest = open.interest;
    bill.fine = open.fine;
    bill.daysDelay = open.daysDelay;
    bill.defaulterInstallments = open.installments || bill.defaulterInstallments;
    if (acc.instId) porId.add(acc.billId + "|" + acc.instId);
    porVencimento.add(acc.billId + "|" + acc.due);
    acrescentadas += 1;
  });
  return acrescentadas;
}

function mesclarTitulosInadimplentes(bills) {
  const porId = new Map();
  const semId = [];
  (bills || []).forEach((bill) => {
    if (!bill) return;
    const id = String(bill.receivableBillId || bill.id || "");
    if (!id) { semId.push(bill); return; }
    const prev = porId.get(id);
    if (!prev) { porId.set(id, bill); return; }
    const insts = new Map();
    const add = (inst) => {
      if (!inst) return;
      const key = String(inst.installmentId || inst.id || "") + "|" + String(inst.dueDate || "").slice(0, 10);
      const cur = insts.get(key);
      const v = Number(inst.correctedValueWithAdditions);
      const cv = cur ? Number(cur.correctedValueWithAdditions) : -1;
      if (!cur || (Number.isFinite(v) && v > cv)) insts.set(key, inst);
    };
    (prev.defaulterInstallments || []).forEach(add);
    (bill.defaulterInstallments || []).forEach(add);
    prev.defaulterInstallments = Array.from(insts.values());
    if ((!prev.underJudgmentInstallments || !prev.underJudgmentInstallments.length) && bill.underJudgmentInstallments && bill.underJudgmentInstallments.length) {
      prev.underJudgmentInstallments = bill.underJudgmentInstallments;
    }
  });
  return Array.from(porId.values()).concat(semId);
}

function mesclarNormalizados(bills) {
  const porId = new Map();
  (bills || []).forEach((bill) => {
    if (!bill) return;
    const id = String(bill.id || bill.saleId || "");
    if (!id) return;
    const prev = porId.get(id);
    if (!prev) { porId.set(id, bill); return; }
    const insts = new Map();
    const add = (inst) => {
      if (!inst) return;
      const key = String(inst.installmentId || inst.id || "") + "|" + String(inst.dueDate || "").slice(0, 10);
      const cur = insts.get(key);
      const v = Number(inst.correctedValueWithAdditions != null ? inst.correctedValueWithAdditions : inst.currentBalanceWithAddition);
      const cv = cur ? Number(cur.correctedValueWithAdditions != null ? cur.correctedValueWithAdditions : cur.currentBalanceWithAddition) : -1;
      if (!cur || (Number.isFinite(v) && v >= cv)) insts.set(key, inst);
    };
    (prev.defaulterInstallments || []).forEach(add);
    (bill.defaulterInstallments || []).forEach(add);
    prev.defaulterInstallments = Array.from(insts.values());
    const open = summarizeOpenDefaulterBill(prev);
    prev.value = open.value;
    prev.interest = open.interest;
    prev.fine = open.fine;
    prev.daysDelay = open.daysDelay;
    prev.defaulterInstallments = open.installments || prev.defaulterInstallments;
  });
  return Array.from(porId.values()).filter((b) => (b.daysDelay || 0) > 0 && (b.value || 0) > 0.009);
}

/** Posição do dia do Dashboard de cobrança, no mesmo formato que a tela grava ao abrir a fila. */
/**
 * 10/12/2026: carteira do dia pelo batimento do estoque (estoque_comercial), guardada junto do snapshot de
 * inadimplência para o histórico "contratos ativos × valor em atraso" por fechamento (2º dia útil).
 * Um contrato conta uma vez (título, nº ou id). Ativos = adimplentes + inadimplentes. Atraso 31+ = contratos cuja
 * parcela vencida mais antiga tem 31 dias ou mais (o mesmo corte do resultado operacional). Recebido dos distratos
 * = só os distratados no mês do snapshot (entram no denominador do índice só nesse mês).
 */
async function carteiraDoDia(today, fech) {
  const sb = sbAdmin();
  const linhas = [];
  for (let de = 0; de < 60000; de += 1000) {
    const r = await sb.from("estoque_comercial")
      .select("enterprise_id, rel_fin, received_amount, kpi_vencidas, receivable_bill_id, contract_number, contract_id, open_parcelas, distrato_data, quitacao_date")
      .in("rel_fin", ["adimplente", "inadimplente", "distratado", "quitado"]).order("id").range(de, de + 999);
    checar(r);
    linhas.push(...(r.data || []));
    if (!r.data || r.data.length < 1000) break;
  }
  const mes = today.slice(0, 7);
  const mesAnt = MetaInad.mesAnterior(mes);
  const t = { ativos: 0, inad: 0, inad31: 0, atraso: 0, atraso31: 0, recebido: 0, recebidoDistratoMes: 0, distratosMes: 0, quitMes: 0, quitMesAnt: 0, distratosMesAnt: 0, emp: {} };
  // 21/12/2026 (projeção da meta): contratos ativos um a um, com as parcelas que vencem até o fechamento. Fica fora
  // do que é gravado (propriedade não enumerável).
  const porBill = [];
  const vistos = new Set();
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const hoje = new Date(today + "T12:00:00");
  linhas.forEach((r) => {
    const k = String(r.receivable_bill_id || r.contract_number || r.contract_id || "");
    if (!k || vistos.has(k)) return;
    vistos.add(k);
    const e = t.emp[r.enterprise_id] || (t.emp[r.enterprise_id] = { a: 0, i: 0, i31: 0, v: 0, v31: 0, r: 0, rd: 0, rq: 0, rda: 0, rqa: 0 });
    // 20/12/2026 (Meta 2026): recebido dos quitados e dos distratados no mês e no mês anterior (o fechamento do
    // 2º dia útil apura o mês anterior).
    if (r.rel_fin === "distratado") {
      const md = String(r.distrato_data || "").slice(0, 7);
      if (md === mes) { t.recebidoDistratoMes += n(r.received_amount); t.distratosMes++; e.rd += n(r.received_amount); }
      else if (md === mesAnt) { e.rda += n(r.received_amount); t.distratosMesAnt++; }
      return;
    }
    if (r.rel_fin === "quitado") {
      const mq = String(r.quitacao_date || "").slice(0, 7);
      if (mq === mes) { e.rq += n(r.received_amount); t.quitMes++; }
      else if (mq === mesAnt) { e.rqa += n(r.received_amount); t.quitMesAnt++; }
      return;
    }
    t.ativos++; e.a++;
    t.recebido += n(r.received_amount); e.r += n(r.received_amount);
    if (fech) {
      let janela = 0, ult = "";
      (Array.isArray(r.open_parcelas) ? r.open_parcelas : []).forEach((o) => {
        const due = String((o && (o.due || o.dueDate)) || "").slice(0, 10);
        if (due && due >= today && due <= fech) janela += n(o.val);
        if (due && due > ult) ult = due; // 29/12/2026: última parcela em aberto (quita ao pagar tudo até o fechamento)
      });
      porBill.push({ bill: String(r.receivable_bill_id || k), cc: String(r.enterprise_id || ""), recebido: n(r.received_amount), janela, ult });
    }
    if (r.rel_fin !== "inadimplente") return;
    const v = n(r.kpi_vencidas);
    t.inad++; e.i++; t.atraso += v; e.v += v;
    let mais = "";
    (Array.isArray(r.open_parcelas) ? r.open_parcelas : []).forEach((o) => {
      const due = String((o && o.due) || "").slice(0, 10);
      if (due && due < today && (!mais || due < mais)) mais = due;
    });
    const dias = mais ? Math.round((hoje - new Date(mais + "T12:00:00")) / 864e5) : 0;
    if (dias >= 31) { t.inad31++; e.i31++; t.atraso31 += v; e.v31 += v; }
  });
  Object.keys(t.emp).forEach((k) => { const e = t.emp[k]; ["v", "v31", "r", "rd", "rq", "rda", "rqa"].forEach((c) => { e[c] = Math.round(e[c] * 100) / 100; }); });
  ["atraso", "atraso31", "recebido", "recebidoDistratoMes"].forEach((c) => { t[c] = Math.round(t[c] * 100) / 100; });
  t.em = new Date().toISOString();
  Object.defineProperty(t, "porBill", { value: porBill, enumerable: false });
  return t;
}

/**
 * 20/12/2026: Meta de inadimplência 2026 do dia (js/cobranca/meta-inad.js). Numerador = aging 31+ do próprio snapshot
 * (sem a empresa 3); denominador = carteira do estoque. No fechamento (2º dia útil) a apuração é do mês anterior:
 * entram os quitados e distratados daquele mês. Configuração opcional em configuracoes cobranca/meta_2026.
 */
async function metaInadDoDia(today, payload, carteira) {
  let cfg = null;
  try {
    const r = await sbAdmin().from("configuracoes").select("valor").eq("chave", "cobranca/meta_2026").maybeSingle();
    cfg = r && r.data ? r.data.valor : null;
    if (typeof cfg === "string") cfg = JSON.parse(cfg);
  } catch (e) { cfg = null; }
  const fech = !!payload.is_month_close;
  const mes = fech ? MetaInad.mesAnterior(today.slice(0, 7)) : today.slice(0, 7);
  const emp = Object.keys(carteira.emp || {}).map((id) => {
    const e = carteira.emp[id];
    return { id, ativos: e.a, recebido: e.r, recebidoQuitMes: fech ? e.rqa : e.rq, recebidoDistMes: fech ? e.rda : e.rd };
  });
  const r = MetaInad.calcular({ companies: payload.data_json.companies, emp, cfg });
  return Object.assign({ mes, fechamento: fech, em: new Date().toISOString() }, r);
}

/**
 * 21/12/2026: Projeção da Meta 2026 para o próximo fechamento (2º dia útil), js/cobranca/meta-projecao.js.
 * Entradas: títulos em atraso de hoje (Sienge), contratos ativos com as parcelas até o fechamento (estoque),
 * reservas do CV (comercial/cv_reservas), Risco de cancelamento (comercial/risco_cancelamento) e o histórico de
 * inadimplentes (função calcular_meta_inad_historico: taxas por faixa e PMP de cada título). Sem a função, usa as
 * taxas padrão e fica sem o PMP. Grava só os totais dos três cenários e as 40 maiores alavancas (sem nomes).
 */
function proximoFechamento(today) {
  const mes = today.slice(0, 7);
  const f1 = MetaProj.dataFechamento(MetaInad.mesAnterior(mes), eFeriadoIso);
  return f1 && today <= f1 ? f1 : MetaProj.dataFechamento(mes, eFeriadoIso);
}

async function projecaoMetaDoDia(today, fech, bills, carteira, meta2026) {
  const sb = sbAdmin();
  const lerCfg = async (chave) => {
    try {
      const r = await sb.from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
      let v = r && r.data ? r.data.valor : null;
      if (typeof v === "string") v = JSON.parse(v);
      return v;
    } catch (e) { return null; }
  };
  let hist = null;
  try {
    const r = await sb.rpc("calcular_meta_inad_historico", { p_ate: today });
    if (!r.error && r.data && typeof r.data === "object") hist = r.data;
  } catch (e) { hist = null; }
  const taxas = hist && hist.taxas && Object.keys(hist.taxas).length
    ? Object.assign({}, hist.taxas, { sj: hist.taxasSj || {} }) : MetaProj.TAXAS_PADRAO;
  const res = (await lerCfg("comercial/cv_reservas")) || {};
  const reservas = (Array.isArray(res.l) ? res.l : []).map((x) => ({ id: String(x[0] || ""), etapa: String(x[4] || ""), cc: String(x[6] || "") }));
  const risco = (await lerCfg("comercial/risco_cancelamento")) || {};
  const riscos = (Array.isArray(risco.itens) ? risco.itens : []).map((x) => ({ titulo: String(x.titulo || ""), cc: String(x.cc || ""), cancela: String(x.cancela || ""),
    susp: x.susp === true || x.susp === "S", tipo: String(x.tipo || ""), estimado: !!x.estimado }));
  // 29/12/2026: pagamentos previstos até o fechamento: promessas pendentes (Ocorrências) e sinais de acordo ativos.
  const previstos = [];
  try {
    const r = await sb.from("customer_notes").select("receivable_bill_id, sale_id, promise_date, promise_status, valor_atualizado")
      .gte("promise_date", today).lte("promise_date", fech).limit(2000);
    ((r && r.data) || []).forEach((n) => {
      const st = String(n.promise_status || "").toLowerCase();
      if (st && st !== "pendente") return;
      const bill = String(n.receivable_bill_id || n.sale_id || "").replace(/^B-/i, "").split("-")[0];
      if (bill) previstos.push({ bill, data: String(n.promise_date).slice(0, 10), valor: Number(n.valor_atualizado) || 0, origem: "promessa" });
    });
  } catch (e) { /* sem as promessas a projeção segue */ }
  try {
    const r = await sb.from("reneg_propostas").select("sale_id, sinal_due, sinal_value, sinal_pago, status")
      .eq("status", "ativa").lte("sinal_due", fech).limit(2000);
    ((r && r.data) || []).forEach((p) => {
      if (p.sinal_pago) return;
      const bill = String(p.sale_id || "").replace(/^B-/i, "").split("-")[0];
      if (bill) previstos.push({ bill, data: String(p.sinal_due || "").slice(0, 10), valor: Number(p.sinal_value) || 0, origem: "acordo" });
    });
  } catch (e) { /* sem os acordos a projeção segue */ }
  const titulos = (bills || []).map((b) => ({
    bill: String(b.id != null ? b.id : b.receivableBillId || ""), empresa: String(b.companyId != null ? b.companyId : ""),
    cc: String(b.costCenterId || ""), dd: Number(b.daysDelay != null ? b.daysDelay : b.maxDaysDelay) || 0,
    valor: Number(b.value != null ? b.value : b.overdueValue) || 0, sj: b.subjudice === "S" || b.subjudice === true
  })).filter((t) => t.bill);
  // Quitações e distratos do mês apurado (o mês anterior ao do fechamento).
  const mesApur = MetaInad.mesAnterior(fech.slice(0, 7));
  const noMes = today.slice(0, 7) === mesApur;
  const somaEmp = (c) => Object.keys(carteira.emp || {}).reduce((a, k) => a + (Number(carteira.emp[k][c]) || 0), 0);
  const qn = noMes ? carteira.quitMes : carteira.quitMesAnt;
  const qv = somaEmp(noMes ? "rq" : "rqa");
  const diaMes = Number(today.slice(8, 10)) || 1;
  const quit = { n: qn, v: qv, ritmoDia: noMes ? qn / diaMes : 0, vMedio: qn ? qv / qn : 0 };
  const dist = { n: noMes ? carteira.distratosMes : carteira.distratosMesAnt, v: somaEmp(noMes ? "rd" : "rda") };
  const cfgMeta = meta2026 && meta2026.linhas ? meta2026.linhas : MetaInad.PADRAO.linhas;
  const ent = { hoje: today, fech, titulos, ativos: carteira.porBill || [], saidas: (hist && hist.saidas) || {}, taxas, reservas, riscos, previstos, quit, dist, meta: cfgMeta };
  const out = { hoje: today, fech, mes: mesApur, historico: hist ? { dias: hist.dias || 0, taxas: true } : { dias: 0, taxas: false }, em: new Date().toISOString(), cenarios: {} };
  ["otimista", "base", "pessimista"].forEach((c) => {
    const r = MetaProj.projetar(Object.assign({}, ent, { cenario: c }));
    if (c === "base") {
      out.alavancas = r.lista.filter((x) => !x.sj).slice(0, 40).map((x) => ({ bill: x.bill, cc: x.cc, dd: x.dd, vira31: x.vira31, valor: x.valor, janela: x.janela, P: x.P, pmp: x.pmp }));
      out.reservas = { contam: reservas.filter((x) => MetaProj.etapaConta(x.etapa)).length };
    }
    delete r.lista;
    out.cenarios[c] = r;
  });
  return out;
}

async function salvarSnapshotCobranca(today, bills) {
  const lista = Array.isArray(bills) ? bills : [];
  if (!lista.length) return "sem títulos";
  const d = new Date(today + "T12:00:00-03:00");
  // 21/12/2026: 2º dia útil do mês contando feriados (antes só pulava sábado e domingo: em jan/2027 marcaria 04/01).
  const segundoIso = MetaProj.dataFechamento(MetaInad.mesAnterior(today.slice(0, 7)), eFeriadoIso);
  const wd = d.getUTCDay();
  let totalValue = 0;
  let subjudiceCount = 0;
  let subjudiceValue = 0;
  const companyMap = {};
  const operatorMap = {};
  const clientes = new Set();
  const sjClients = {};
  const sjCenters = {};
  lista.forEach((b) => {
    const billVal = Number(b.value != null ? b.value : b.overdueValue) || 0;
    totalValue += billVal;
    if (b.customerId != null) clientes.add(String(b.customerId));
    const sub = b.subjudice === "S" || b.subjudice === true;
    if (sub) {
      subjudiceCount += 1;
      subjudiceValue += billVal;
    }
    const compId = b.companyId != null ? String(b.companyId) : "N/D";
    if (!companyMap[compId]) {
      companyMap[compId] = {
        company_id: b.companyId,
        count: 0,
        value: 0,
        cost_centers: {},
        aging: {
          d0_30: { count: 0, value: 0 },
          d31_60: { count: 0, value: 0 },
          d61_90: { count: 0, value: 0 },
          d91_120: { count: 0, value: 0 },
          d120p: { count: 0, value: 0 }
        }
      };
    }
    const comp = companyMap[compId];
    comp.count += 1;
    comp.value += billVal;
    const cc = String(b.costCenterId || "N/D");
    if (!comp.cost_centers[cc]) comp.cost_centers[cc] = { id: cc, count: 0, value: 0 };
    comp.cost_centers[cc].count += 1;
    comp.cost_centers[cc].value += billVal;
    const delay = Number(b.daysDelay != null ? b.daysDelay : b.maxDaysDelay) || 0;
    const agingKey = delay <= 30 ? "d0_30" : delay <= 60 ? "d31_60" : delay <= 90 ? "d61_90" : delay <= 120 ? "d91_120" : "d120p";
    comp.aging[agingKey].count += 1;
    comp.aging[agingKey].value += billVal;
    const opName = String(b.assignedOperator || "NÃO ATRIBUÍDO").toUpperCase().trim();
    if (!operatorMap[opName]) operatorMap[opName] = { name: opName, total_count: 0, total_value: 0, above31_count: 0, above31_value: 0 };
    operatorMap[opName].total_count += 1;
    operatorMap[opName].total_value += billVal;
    if (delay >= 31) {
      operatorMap[opName].above31_count += 1;
      operatorMap[opName].above31_value += billVal;
    }
    if (!sub) return;
    const cid = String(b.customerId || "");
    if (!cid) return;
    if (!sjClients[cid]) {
      sjClients[cid] = {
        id: cid,
        name: b.clientName || b.customerName || "",
        value: 0,
        titles: 0,
        cc: cc
      };
    }
    sjClients[cid].value += billVal;
    sjClients[cid].titles += 1;
    if (!sjCenters[cc]) sjCenters[cc] = { id: cc, value: 0, titles: 0, clients: 0 };
    sjCenters[cc].value += billVal;
    sjCenters[cc].titles += 1;
  });
  Object.keys(sjClients).forEach((cid) => {
    const c = sjClients[cid];
    if (sjCenters[c.cc]) sjCenters[c.cc].clients += 1;
  });
  const snaps = tabela("inadimplencia_snapshots");
  let prev = null;
  try {
    prev = await snaps.obter(today);
  } catch (e) {}
  if (prev) {
    const prevVal = Number(prev.total_value) || 0;
    const prevCnt = Number(prev.total_count) || 0;
    if ((prevVal > 0 && totalValue < prevVal * 0.85) || (prevCnt > 0 && lista.length < prevCnt * 0.85)) {
      return "mantido: carga menor que a do dia";
    }
  }
  const payload = {
    date: today,
    is_month_close: !!segundoIso && today === segundoIso,
    is_week_start: wd === 1,
    is_week_end: wd === 5,
    total_count: lista.length,
    total_customers: clientes.size,
    total_value: totalValue,
    avg_ticket: lista.length ? totalValue / lista.length : 0,
    subjudice_count: subjudiceCount,
    subjudice_customers: Object.keys(sjClients).length,
    subjudice_value: subjudiceValue,
    subjudice_detail: {
      clients: Object.keys(sjClients).map((k) => sjClients[k]),
      cost_centers: Object.keys(sjCenters).map((k) => sjCenters[k])
    },
    new_count: 0,
    recovered_count: 0,
    data_json: {
      companies: Object.keys(companyMap).map((k) => {
        const c = companyMap[k];
        return Object.assign({}, c, { cost_centers: Object.keys(c.cost_centers).map((id) => c.cost_centers[id]) });
      }),
      operators: Object.keys(operatorMap).map((k) => operatorMap[k])
    },
    saved_at: new Date().toISOString(),
    source_count: lista.length,
    source: "morning-7h"
  };
  if (prev && prev.sprint_clients != null && prev.sprint_titles != null && prev.sprint_value != null) {
    payload.total_value = Number(prev.sprint_value) || prev.total_value;
    payload.total_customers = Number(prev.sprint_clients) || prev.total_customers;
    payload.total_count = Number(prev.sprint_titles) || prev.total_count;
    payload.sprint_value = prev.sprint_value;
    payload.sprint_clients = prev.sprint_clients;
    payload.sprint_titles = prev.sprint_titles;
    payload.sprint_avg_delay = prev.sprint_avg_delay;
    payload.sprint_saved_at = prev.sprint_saved_at;
  }
  try {
    const fech = proximoFechamento(today);
    const carteira = await carteiraDoDia(today, fech);
    const novo = { carteira };
    try { novo.meta2026 = await metaInadDoDia(today, payload, carteira); } catch (e) { /* sem a meta o snapshot continua valendo */ }
    try {
      novo.projecao = await projecaoMetaDoDia(today, fech, lista, carteira, novo.meta2026);
      // 29/12/2026: a prévia das 7h fica guardada à parte (o botão "Atualizar prévia agora" só troca projecao).
      novo.projecao.resumo = MetaProj.resumoPrevia(novo.projecao, "7h");
      novo.projecao7h = novo.projecao;
    } catch (e) { /* sem a projeção o snapshot continua valendo */ }
    payload.extra = Object.assign({}, (prev && prev.extra && typeof prev.extra === "object") ? prev.extra : {}, novo);
  } catch (e) { /* sem a carteira o snapshot continua valendo */ }
  await snaps.gravar(today, payload, { merge: true });
  return lista.length + " títulos";
}

/**
 * 29/12/2026: refaz só a prévia da Meta 2026 (carteira, meta do dia e projeção) no retrato de hoje, com os títulos
 * já carregados no cache do dia. Não mexe nos números do dashboard nem dispara outras rotinas.
 */
async function atualizarPreviaMeta(today) {
  const snaps = tabela("inadimplencia_snapshots");
  const prev = await snaps.obter(today);
  if (!prev || !prev.data_json || !Array.isArray(prev.data_json.companies)) throw new Error("O retrato de hoje ainda não existe.");
  const blocos = await cob().lerBlocosDia(today);
  const bills = blocos && Array.isArray(blocos.lista) ? blocos.lista : [];
  if (!bills.length) throw new Error("Os títulos de hoje ainda não foram carregados.");
  const fech = proximoFechamento(today);
  const carteira = await carteiraDoDia(today, fech);
  const novo = { carteira };
  novo.meta2026 = await metaInadDoDia(today, { is_month_close: !!prev.is_month_close, data_json: prev.data_json }, carteira);
  novo.projecao = await projecaoMetaDoDia(today, fech, bills, carteira, novo.meta2026);
  novo.projecao.resumo = MetaProj.resumoPrevia(novo.projecao, "manual");
  const extra = Object.assign({}, (prev.extra && typeof prev.extra === "object") ? prev.extra : {}, novo);
  await snaps.gravar(today, { extra }, { merge: true });
  const B = novo.projecao.cenarios.base;
  return { titulos: bills.length, fech, base: { valor: B.valor.pct, contratos: B.contratos.pct } };
}

function buildDefaulterQuery(cId, today, extraParams, billTypeParams) {
  return `${SIENGE_BULK_BASE}/bulk-data/v1/defaulters-receivable-bills?companyId=${cId}`
    + `&dueDateLimit=${today}&documentsId=CT&correctionDate=${today}`
    + billTypeParams
    + `&normalActivities=false&inBillingActivities=false&defaultersActivities=true&underJudgmentActivities=true`
    + `&includeResidueInstallment=true&includePartiallyPaidInstallments=true`
    + `&showOnlyDefaulters=false&includeUnderJudgment=true&showSentToSPCSerasa=true`
    + `&positionDate=${today}${extraParams}`;
}

async function loadConfigCustom() {
  try {
    const snap = await dados().DadosNucleo.lerConfig("global");
    if (!snap.exists()) return "{}";
    return snap.data().crm_empresas_custom || "{}";
  } catch (e) {
    return "{}";
  }
}

async function loadState(today) {
  const s = await cob().lerCacheDia(STATE_ID);
  if (!s) return null;
  if (s.date !== today) return null;
  return s;
}

async function saveState(state) {
  await cob().gravarCacheDia(STATE_ID, state);
}

const CFIN_STATE_ID = "_cfin_state";

function isoDate(d) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function parseIso(iso) {
  return new Date(String(iso).slice(0, 10) + "T12:00:00");
}

function shiftDays(iso, days) {
  const d = parseIso(iso);
  d.setDate(d.getDate() + days);
  return isoDate(d);
}

const CFIN_INICIO = "2026-01-01";
const CFIN_DIAS_API = 60;

function ymSeguinte(ym) {
  const parts = String(ym || "2025-12").split("-").map(Number);
  const d = new Date(parts[0], parts[1], 1);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
}

function empresasGeridas(customRaw) {
  let custom = {};
  try {
    custom = typeof customRaw === "string" ? JSON.parse(customRaw || "{}") : (customRaw || {});
  } catch (e) {
    custom = {};
  }
  const ids = [];
  const seen = {};
  Object.keys(custom || {}).forEach((k) => {
    if (k === "_v2") return;
    const cfg = custom[k];
    if (!cfg || typeof cfg !== "object") return;
    const v = cfg.gerida_pelo_grupo != null ? cfg.gerida_pelo_grupo : cfg.gerida_grupo;
    const ligada = v === 1 || v === true || v === "1" || Number(v) === 1;
    if (!ligada) return;
    const id = String(cfg.company_id != null ? cfg.company_id : k);
    if (!/^\d+$/.test(id) || seen[id]) return;
    seen[id] = true;
    ids.push(id);
  });
  return ids;
}

/** Meses de 01/01/2026 até o dia que ficou fora dos últimos 60 dias. O mês do corte entra incompleto. */
function mesesHistorico(corte, ymFechado) {
  const out = [];
  if (!corte || corte < CFIN_INICIO) return out;
  let d = parseIso(CFIN_INICIO);
  const last = parseIso(corte);
  const fechadoAte = String(ymFechado || "2025-12");
  while (d <= last) {
    const monthStart = isoDate(new Date(d.getFullYear(), d.getMonth(), 1));
    const monthEnd = isoDate(new Date(d.getFullYear(), d.getMonth() + 1, 0));
    const ym = monthStart.slice(0, 7);
    const fechado = monthEnd <= corte;
    if (!(fechado && ym <= fechadoAte)) {
      out.push({
        ym: ym,
        start: monthStart < CFIN_INICIO ? CFIN_INICIO : monthStart,
        end: monthEnd < corte ? monthEnd : corte,
        companyId: "",
        fechado: fechado,
        tentativas: 0
      });
    }
    d = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  }
  return out;
}

function outcomeUrl(start, end, companyId) {
  let url = `${SIENGE_BULK_BASE}/bulk-data/v1/outcome?startDate=${encodeURIComponent(start)}`
    + `&endDate=${encodeURIComponent(end)}`
    + "&selectionType=D&correctionIndexerId=0&correctionDate=2023-01-01&withAuthorizations=false";
  if (companyId) url += "&companyId=" + encodeURIComponent(companyId);
  return url;
}

function isTooBig(err) {
  return /\b507\b/.test(String((err && err.message) || ""));
}

async function continuarWarmup(req) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    // 12/12/2026: cont=1 pula os disparos do começo (já feitos na 1ª chamada) e etapa=cfin mantém a corrente só nas contas pagas.
    const etapa = req.query && req.query.etapa === "cfin" ? "&etapa=cfin" : "";
    await fetch(`${originFromReq(req)}/api/morning-warmup?cont=1${etapa}`, {
      headers: { Authorization: req.headers.authorization || "" },
      signal: ctrl.signal
    });
  } catch (e) {
  } finally {
    clearTimeout(timer);
  }
}

async function loadCfinState(today) {
  const s = await cob().lerCacheDia(CFIN_STATE_ID);
  if (!s) return null;
  if (s.date !== today) return null;
  return s;
}

async function saveCfinState(state) {
  await cob().gravarCacheDia(CFIN_STATE_ID, state);
}

async function gravarMesPago(companyId, ym, bills, extra) {
  const lista = [];
  (bills || []).forEach((row) => {
    try { lista.push(JSON.parse(JSON.stringify(row))); } catch (e) {}
  });
  await fin().gravarMesPago(String(companyId), ym, lista, {
    ate: extra && extra.ate ? extra.ate : "",
    fechado: !!(extra && extra.fechado)
  }, sbAdmin());
}

async function gravarMesEmpresas(companies, ym, bills, extra) {
  const grupos = {};
  (companies || []).forEach((id) => { grupos[String(id)] = []; });
  (bills || []).forEach((bill) => {
    const id = String(bill && bill.companyId != null ? bill.companyId : "");
    if (!/^\d+$/.test(id)) return;
    if (!grupos[id]) grupos[id] = [];
    grupos[id].push(bill);
  });
  const ids = Object.keys(grupos);
  for (let i = 0; i < ids.length; i++) {
    await gravarMesPago(ids[i], ym, grupos[ids[i]], extra);
  }
  return ids.length;
}

async function marcarCorte(ate, ymFechado) {
  await fin().marcarCortePagos(ate || "", ymFechado || "2025-12", sbAdmin());
}

async function fetchOutcomeBills(start, end, companyId) {
  const res = await siengeFetch(outcomeUrl(start, end, companyId), 3);
  return (res && res.data) || [];
}

/**
 * Grava no Supabase as contas de 01/01/2026 até o dia que saiu dos últimos 60 dias.
 * Mês já fechado não volta para o Sienge. O mês do corte é regravado todo dia, e o corte anda um dia.
 * Roda depois da fila, na mesma rotina das 7h.
 */
async function advanceControleFinanceiro(req, res, today, started, log) {
  const corte = shiftDays(today, -CFIN_DIAS_API);
  let state = await loadCfinState(today);
  if (state && state.mode !== "cfin-60") state = null;
  if (state && state.ready) {
    return res.status(200).json({
      done: true,
      filaPronta: true,
      date: today,
      step: "cfin",
      ready: true,
      corte: state.corte || corte,
      message: "Base do controle financeiro já gravada até " + (state.corte || corte) + ".",
      log
    });
  }
  if (!state) {
    let companies = empresasGeridas(await loadConfigCustom());
    if (!companies.length) {
      try {
        const list = await fetchAllPages("/companies");
        companies = [...new Set(list.map((c) => String(c.id || c.companyId || "")).filter((id) => /^\d+$/.test(id)))];
      } catch (e) {
        log.push("empresas: " + e.message);
      }
    }
    let ymFechado = "2025-12";
    try {
      const corteDoc = await fin().lerCortePagos(sbAdmin());
      if (corteDoc) ymFechado = String(corteDoc.ymFechado || ymFechado);
    } catch (e) {}
    const pairs = mesesHistorico(corte, ymFechado);
    state = {
      date: today,
      mode: "cfin-60",
      corte: corte,
      companies: companies,
      pairs: pairs,
      index: 0,
      ymFechado: ymFechado,
      failed: 0,
      ready: pairs.length === 0
    };
    log.push("corte " + corte + " · " + pairs.length + " meses · " + companies.length + " empresas");
    if (!pairs.length) {
      await saveCfinState(state);
      log.push("nada novo até " + corte);
    }
  }
  if (!Array.isArray(state.pairs)) state.pairs = [];
  if (!Array.isArray(state.companies)) state.companies = [];

  while (state.index < state.pairs.length && Date.now() - started < BUDGET_MS - 8000) {
    const pair = state.pairs[state.index];
    if (!pair.companyId && !(state.companies || []).length) {
      pair.tentativas = (Number(pair.tentativas) || 0) + 1;
      log.push("sem empresas para gravar " + pair.ym);
      if (pair.tentativas < 3) break;
      state.furos = state.furos || [];
      if (!state.furos.includes(pair.ym)) state.furos.push(pair.ym);
      state.index += 1;
      continue;
    }
    try {
      const bills = (await fetchOutcomeBills(pair.start, pair.end, pair.companyId)).filter((bill) => {
        const d = String((bill && bill.dueDate) || "").slice(0, 10);
        return !d || (d >= pair.start && d <= pair.end);
      });
      const extra = { ate: pair.end, fechado: !!pair.fechado };
      if (pair.companyId) {
        await gravarMesPago(pair.companyId, pair.ym, bills, extra);
        log.push("empresa " + pair.companyId + " " + pair.ym + " " + pair.start + ".." + pair.end + ": " + bills.length);
      } else {
        const n = await gravarMesEmpresas(state.companies, pair.ym, bills, extra);
        log.push(pair.ym + " " + pair.start + ".." + pair.end + ": " + bills.length + " títulos em " + n + " empresas");
      }
      state.index += 1;
      const ainda = state.pairs.slice(state.index).some((p) => p && p.ym === pair.ym);
      if (!ainda) {
        const esperado = ymSeguinte(state.ymFechado || "2025-12");
        if (pair.fechado && pair.ym === esperado && !(state.furos || []).includes(pair.ym)) {
          state.ymFechado = pair.ym;
        }
        await marcarCorte(pair.end, state.ymFechado || "2025-12");
      }
    } catch (e) {
      if (isTooBig(e) && pair.start < pair.end) {
        const s = parseIso(pair.start);
        const en = parseIso(pair.end);
        const mid = new Date(s.getTime() + Math.floor((en - s) / 2));
        const midIso = isoDate(mid);
        const next = shiftDays(midIso, 1);
        if (midIso >= pair.start && midIso < pair.end && next <= pair.end) {
          state.pairs.splice(state.index, 1,
            Object.assign({}, pair, { start: pair.start, end: midIso, tentativas: 0 }),
            Object.assign({}, pair, { start: next, end: pair.end, tentativas: 0 })
          );
          log.push("divide " + pair.start + ".." + pair.end);
          continue;
        }
      }
      if (isTooBig(e) && !pair.companyId && state.companies && state.companies.length) {
        state.pairs.splice(state.index, 1, ...state.companies.map((cid) => Object.assign({}, pair, {
          companyId: String(cid),
          tentativas: 0
        })));
        log.push("divide empresas " + pair.ym);
        continue;
      }
      pair.tentativas = (Number(pair.tentativas) || 0) + 1;
      log.push("falha " + (pair.companyId || "todas") + " " + pair.ym + ": " + e.message);
      if (pair.tentativas < 3) break;
      state.failed = (Number(state.failed) || 0) + 1;
      state.furos = state.furos || [];
      if (!state.furos.includes(pair.ym)) state.furos.push(pair.ym);
      state.index += 1;
    }
  }

  if (state.index >= state.pairs.length) {
    state.ready = true;
    await saveCfinState(state);
    log.push("base pronta até " + corte);
  } else {
    await saveCfinState(state);
    log.push("segue " + state.index + "/" + state.pairs.length);
  }

  const finished = !!state.ready;
  if (!finished) {
    await continuarWarmup(req);
    return res.status(200).json({
      done: false,
      filaPronta: true,
      date: today,
      step: "cfin",
      ready: !!state.ready,
      index: state.index,
      total: state.pairs.length,
      log
    });
  }
  const advancePainelDiario = require("./painel-diario");
  return advancePainelDiario({
    req: req,
    res: res,
    today: today,
    started: started,
    log: log,
    fetchAllPages: fetchAllPages,
    continuar: function () { return continuarWarmup(req); }
  });
}

/* ---------- Valor a Receber (Fluxo de caixa diário) ----------
   Títulos e previsões a receber em aberto que não são CT nem TC, de todas as empresas geridas.
   Lido no batimento das 7h e gravado em caixa_valor_receber/emp_<empresa>. A tela só lê o resultado.
   O filtro é o mesmo de FluxoCaixaDiarioApp.vrItensDoIncome (caixa-diario.js): mantenha os dois iguais. */
const VR_MESES_VENCIDAS = 12;
const VR_BUDGET_MS = 40000;

function vrJanela(today) {
  const d = parseIso(today);
  const ini = isoDate(new Date(d.getFullYear(), d.getMonth() - VR_MESES_VENCIDAS, 1));
  const fim = isoDate(new Date(d.getFullYear(), d.getMonth() + 4, 0));
  return { ini, fim };
}

function vrFatias(ini, fim) {
  const out = [];
  let d = parseIso(ini);
  const last = parseIso(fim);
  while (d <= last) {
    const s = isoDate(new Date(d.getFullYear(), d.getMonth(), 1));
    const e = isoDate(new Date(d.getFullYear(), d.getMonth() + 1, 0));
    out.push({ s: s < ini ? ini : s, e: e > fim ? fim : e });
    d = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  }
  return out;
}

function vrItensDoIncome(rows, ini, fim) {
  const out = [];
  const visto = {};
  (rows || []).forEach((r) => {
    if (!r) return;
    const doc = String(r.documentIdentificationId || "").trim().toUpperCase();
    if (doc === "CT" || doc === "TC") return;
    const numero = String(r.documentNumber || "");
    const numUp = numero.toUpperCase();
    if (numUp.indexOf("G1") >= 0 || numUp.indexOf("G2") >= 0 || numUp.indexOf("G3") >= 0) return;
    const recs = Array.isArray(r.receipts) ? r.receipts : [];
    if (recs.some((x) => x && x.operationTypeName)) return;
    const due = String(r.dueDate || "").slice(0, 10);
    if (!due || due < ini || due > fim) return;
    const valor = Number(r.correctedBalanceAmount != null ? r.correctedBalanceAmount : (r.balanceAmount != null ? r.balanceAmount : r.originalAmount)) || 0;
    if (!(valor > 0.009)) return;
    const titulo = r.billId != null ? String(r.billId) : "";
    const parcela = r.installmentId != null ? String(r.installmentId) : "";
    const chave = titulo + "|" + parcela + "|" + due;
    if (visto[chave]) return;
    visto[chave] = true;
    const cats = Array.isArray(r.receiptsCategories) ? r.receiptsCategories : (Array.isArray(r.paymentsCategories) ? r.paymentsCategories : []);
    const cat = cats.find((c) => c && (c.costCenterId != null || c.costCenterName)) || {};
    out.push({
      empresa: r.companyName || "",
      companyId: r.companyId != null ? String(r.companyId) : "",
      doc,
      descricao: numero,
      titulo,
      parcela,
      vencimento: due,
      valor: Math.round(valor * 100) / 100,
      cliente: r.clientName || "",
      cc: cat.costCenterId != null ? String(cat.costCenterId) : "",
      ccNome: cat.costCenterName || ""
    });
  });
  return out;
}

async function vrIncome(s, e, companyId, depth, ate) {
  const url = `${SIENGE_BULK_BASE}/bulk-data/v1/income?startDate=${encodeURIComponent(s)}&endDate=${encodeURIComponent(e)}`
    + `&selectionType=D&correctionIndexerId=0&correctionDate=2022-01-01&companyId=${encodeURIComponent(companyId)}`;
  try {
    const res = await siengeFetchOnce(url, ate);
    return (res && res.data) || (Array.isArray(res) ? res : []);
  } catch (err) {
    const status = Number(err && err.status);
    if (status === 404) return [];
    if (err && err.prazo) throw err;
    if (status === 429 && depth < 4) {
      if (ate && Date.now() + 3000 * (depth + 1) > ate - 3000) { const x = new Error("Sienge 429 sem tempo nesta rodada"); x.prazo = true; throw x; }
      await new Promise((r) => setTimeout(r, 3000 * (depth + 1)));
      return vrIncome(s, e, companyId, depth + 1, ate);
    }
    if (status !== 507 || depth > 6 || s >= e) throw err;
    const dias = Math.round((parseIso(e) - parseIso(s)) / 86400000);
    const m = shiftDays(s, Math.floor(dias / 2));
    const left = await vrIncome(s, m, companyId, depth + 1, ate);
    const right = await vrIncome(shiftDays(m, 1), e, companyId, depth + 1, ate);
    return left.concat(right);
  }
}

async function continuarValorReceber(req) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    await fetch(`${originFromReq(req)}/api/valor-receber`, {
      headers: { Authorization: req.headers.authorization || "" },
      signal: ctrl.signal
    });
  } catch (e) {
  } finally {
    clearTimeout(timer);
  }
}

/** Uma passada: lê fatias mensais até o tempo acabar, grava cada empresa ao terminar e chama a passada seguinte. */
async function valorReceberHandler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    return res.status(204).end();
  }
  if (!authorized(req)) return res.status(401).json({ error: "unauthorized" });
  const started = Date.now();
  const today = todayIsoSP();
  const force = !!(req.query && (req.query.force === "1" || req.query.force === "true"));
  const lerEstado = () => fin().lerEstadoValorReceber(sbAdmin());
  const gravarEstado = (obj, opcoes) => fin().gravarEstadoValorReceber(obj, opcoes, sbAdmin());
  try {
    let st = await lerEstado();
    if (st && st.date === today && st.done && !force) return res.status(200).json({ done: true, date: today });
    if (st && st.date === today && !st.done && Number(st.lockAte || 0) > Date.now() && !force) {
      return res.status(200).json({ done: false, emAndamento: true });
    }
    if (!st || st.date !== today || force) {
      const empresas = empresasGeridas(await loadConfigCustom());
      const jan = vrJanela(today);
      st = { date: today, ini: jan.ini, fim: jan.fim, empresas, ei: 0, fi: 0, done: false, itens: "[]", falhas: 0 };
    }
    st.lockAte = Date.now() + 58000;
    await gravarEstado(st);
    const fatias = vrFatias(st.ini, st.fim);
    let itens = [];
    try { itens = JSON.parse(st.itens || "[]"); } catch (e) { itens = []; }
    while (st.ei < st.empresas.length && Date.now() - started < VR_BUDGET_MS) {
      const cid = st.empresas[st.ei];
      const f = fatias[st.fi];
      try {
        // Cada consulta termina até 50 s do início, para sobrar tempo de gravar o estado e chamar a próxima passada.
        const rows = await vrIncome(f.s, f.e, cid, 0, started + 50000);
        itens = itens.concat(vrItensDoIncome(rows, st.ini, st.fim));
      } catch (e) {
        // Sem tempo: a mesma fatia é lida de novo na próxima passada (não conta como falha nem pula a fatia).
        if (e && e.prazo) break;
        st.falhas = (st.falhas || 0) + 1;
        console.warn("[valor-receber]", cid, f.s, e && e.message);
      }
      st.fi += 1;
      if (st.fi >= fatias.length) {
        const vistos = {};
        const unicos = itens.filter((it) => {
          const k = it.titulo + "|" + it.parcela + "|" + it.vencimento;
          if (vistos[k]) return false;
          vistos[k] = true;
          return true;
        }).sort((a, b) => String(a.vencimento).localeCompare(String(b.vencimento)) || String(a.titulo).localeCompare(String(b.titulo)));
        // caixa_valor_receber "emp_<empresa>" + itens, numa chamada (RPC gravar_caixa_valor_receber).
        await fin().gravarValorReceber({
          companyId: String(cid),
          ini: st.ini,
          fim: st.fim,
          atualizadoEm: new Date().toISOString(),
          origem: "batimento",
          falhas: st.falhas || 0
        }, unicos, sbAdmin());
        itens = [];
        st.falhas = 0;
        st.fi = 0;
        st.ei += 1;
      }
    }
    st.itens = JSON.stringify(itens);
    st.done = st.ei >= st.empresas.length;
    st.lockAte = 0;
    await gravarEstado(st);
    if (!st.done) await continuarValorReceber(req);
    res.setHeader("Access-Control-Allow-Origin", "*");
    return res.status(200).json({ done: st.done, empresa: st.ei, de: st.empresas.length });
  } catch (e) {
    try { await gravarEstado({ lockAte: 0 }, { merge: true }); } catch (e2) {}
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

/** Valor a Receber entra no mesmo batimento das 7h. A chamada é abandonada; a rotina segue sozinha. */
async function dispararValorReceber(req) {
  try {
    const st = await fin().lerEstadoValorReceber(sbAdmin());
    if (st && st.date === todayIsoSP() && (st.done || Number(st.lockAte || 0) > Date.now())) return;
  } catch (e) {}
  await continuarValorReceber(req);
}

const TIN_COL = "titulos_incompletos_batimento";
const TIN_ID = "atual";

function addDaysIso(iso, n) {
  const p = String(iso || "").slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

function tinUrl(start, end) {
  return `${SIENGE_BULK_BASE}/bulk-data/v1/outcome?startDate=${encodeURIComponent(start)}`
    + `&endDate=${encodeURIComponent(end)}`
    + "&selectionType=I&correctionIndexerId=0&correctionDate=2023-01-01&withAuthorizations=false";
}

async function buscarOutcomeIncompleto(start, end, depth) {
  try {
    const payload = await siengeFetchOnce(tinUrl(start, end));
    return (payload && payload.data) || [];
  } catch (err) {
    const status = Number(err && err.status);
    if (status === 429 && depth < 4) {
      await new Promise((r) => setTimeout(r, 2000));
      return buscarOutcomeIncompleto(start, end, depth + 1);
    }
    if (status !== 507 || depth > 6 || start >= end) throw err;
    const s = new Date(start + "T12:00:00Z");
    const e = new Date(end + "T12:00:00Z");
    const midDate = new Date(s.getTime() + Math.floor((e - s) / 2));
    const mid = midDate.toISOString().slice(0, 10);
    const next = addDaysIso(mid, 1);
    if (!(mid >= start && mid < end && next <= end)) throw err;
    const left = await buscarOutcomeIncompleto(start, mid, depth + 1);
    const right = await buscarOutcomeIncompleto(next, end, depth + 1);
    return left.concat(right);
  }
}

async function runTitulosIncompletos() {
  const today = todayIsoSP();
  const tin = tabela(TIN_COL);
  const prev = (await tin.obter(TIN_ID)) || {};
  if (prev.date === today && prev.done) return { ok: true, skipped: true, date: today, total: Number(prev.total) || 0 };
  if (prev.date === today && Number(prev.lockAte || 0) > Date.now()) return { ok: true, locked: true, date: today };
  await tin.gravar(TIN_ID, { date: today, done: false, lockAte: Date.now() + 2 * 60 * 1000 }, { merge: true });
  try {
    const bills = await buscarOutcomeIncompleto(addDaysIso(today, -29), today, 0);
    const vistos = new Set();
    const rows = [];
    (bills || []).forEach((bill) => {
      const row = normalizarOutcome(bill);
      if (!row) return;
      const k = chaveTitulo(row);
      if (vistos.has(k)) return;
      vistos.add(k);
      rows.push(row);
    });
    let primeiros = {};
    try { primeiros = JSON.parse(prev.primeiros || "{}"); } catch (e) { primeiros = {}; }
    const fila = aplicarFila(rows, primeiros, today);
    await tin.gravar(TIN_ID, {
      date: today,
      done: true,
      lockAte: 0,
      at: new Date().toISOString(),
      total: fila.rows.length,
      rows: fila.rows,
      primeiros: JSON.stringify(fila.primeiros)
    });
    return { ok: true, date: today, total: fila.rows.length };
  } catch (e) {
    try { await tin.gravar(TIN_ID, { lockAte: 0 }, { merge: true }); } catch (e2) {}
    throw e;
  }
}

async function titulosIncompletosHandler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    return res.status(204).end();
  }
  if (!authorized(req)) return res.status(401).json({ error: "unauthorized" });
  try {
    const out = await runTitulosIncompletos();
    return res.status(200).json(out);
  } catch (e) {
    console.error("[titulos-incompletos]", e);
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

/** Títulos incompletos entram no mesmo batimento das 7h. A chamada é abandonada; a função segue sozinha. */
async function dispararTitulosIncompletos(req) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    await fetch(`${originFromReq(req)}/api/titulos-incompletos-batimento`, {
      headers: { Authorization: req.headers.authorization || "" },
      signal: ctrl.signal
    });
  } catch (e) {
  } finally {
    clearTimeout(timer);
  }
}

async function reembolsoBatimentoHandler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    return res.status(204).end();
  }
  if (!authorized(req)) return res.status(401).json({ error: "unauthorized" });
  try {
    const force = !!(req.query && (req.query.force === "1" || req.query.force === "true"));
    const out = await runReembolsoBatimento(force);
    return res.status(200).json(out);
  } catch (e) {
    console.error("[reembolso-batimento]", e);
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

/** Reembolsos de custas pagos no Sienge entram no batimento das 7h. A chamada é abandonada; a função segue sozinha. */
async function dispararReembolso(req) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    await fetch(`${originFromReq(req)}/api/reembolso-batimento`, {
      headers: { Authorization: req.headers.authorization || "" },
      signal: ctrl.signal
    });
  } catch (e) {
  } finally {
    clearTimeout(timer);
  }
}

async function antecipacoesBatimentoHandler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    return res.status(204).end();
  }
  if (!authorized(req)) return res.status(401).json({ error: "unauthorized" });
  try {
    const force = !!(req.query && (req.query.force === "1" || req.query.force === "true"));
    const out = await runAntecipacoesBatimento(force);
    return res.status(200).json(out);
  } catch (e) {
    console.error("[antecipacoes-batimento]", e);
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

async function remessaAvulsaHandler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    return res.status(204).end();
  }
  if (!authorized(req)) return res.status(401).json({ error: "unauthorized" });
  try {
    const force = !!(req.query && (req.query.force === "1" || req.query.force === "true"));
    // Supabase: os "documentos" remessa_avulsa_batimento/atual e config/global ficam em configuracoes
    // (DadosNucleo.lerConfig/gravarConfig devolvem .exists()/.data() como o getDoc do Firestore).
    const N = dados().DadosNucleo;
    const out = await runRemessaAvulsaBatimento({
      db: null,
      doc: (_db, colecao, id) => ({ colecao, id }),
      getDoc: (ref) => N.lerConfig(ref.id, ref.colecao, { fresco: true }),
      setDoc: (ref, valor, opcoes) => N.gravarConfig(ref.id, valor, opcoes, ref.colecao),
      today: todayIsoSP(),
      force: force,
      bulkBase: SIENGE_BULK_BASE,
      getJson: siengeFetchOnce
    });
    // 09/12/2026: batimento feito hoje (não pulado) → envio automático dos aptos.
    if (out && out.ok && !out.skipped && !out.locked) await dispararUrlAbandonada(req, "/api/remessa-avulsa-auto");
    return res.status(200).json(out);
  } catch (e) {
    console.error("[remessa-avulsa]", e);
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

/* 09/12/2026: envio automático da remessa avulsa, logo depois do batimento das 7h.
   Manda o boleto por e-mail a quem está apto na lista do batimento de hoje: vencimento de hoje em diante e
   sem envio feito. Não roda no primeiro dia útil do mês (dia da remessa mensal) nem com a opção desligada em
   Configurações (config/remessa_avulsa_email.autoEnvio === false). Envia em lotes de 3 até ~40 s e chama a si
   mesma para continuar; o andamento fica em remessa_avulsa_batimento/auto. */
const AUTO_BUDGET_MS = 40000;

function soNumeros(v) { return String(v == null ? "" : v).replace(/\D/g, ""); }

/** Conta corrente por centro de custo (cc_conta_parceria) com a regra da parceria da tela da Remessa avulsa:
 *  obra com CC de parceria (mesma obra, mesma empresa, "parceria/parceiro" no nome e conta cadastrada) usa a conta dele. */
async function contasRemessaAuto() {
  const r = await sbAdmin().from("cc_conta_parceria").select("cc_id,conta_agencia,conta_numero");
  const mapa = {};
  ((r && r.data) || []).forEach((c) => {
    if (!c || !c.conta_numero) return;
    mapa[String(c.cc_id)] = "Agencia: " + String(c.conta_agencia || "").trim() + " C/C: " + String(c.conta_numero).trim();
  });
  let ccs = [];
  try { ccs = await fetchAllPages("/cost-centers"); } catch (e) { ccs = []; }
  const ehParceiro = (c) => /parce(ir|ri)/i.test(String((c && c.name) || ""));
  const empresa = (c) => String((c && (c.idCompany || c.companyId)) || "");
  const parceiros = ccs.filter(ehParceiro);
  const saida = Object.assign({}, mapa);
  ccs.forEach((cc) => {
    const id = String(cc.id);
    if (ehParceiro(cc) || id.length < 3) return;
    const obra = id.slice(0, -2);
    const par = parceiros.find((p) => String(p.id).slice(0, -2) === obra && String(p.id) !== id
      && (!empresa(cc) || !empresa(p) || empresa(cc) === empresa(p)) && mapa[String(p.id)]);
    if (par) saida[id] = mapa[String(par.id)];
  });
  return saida;
}

async function remessaAvulsaAutoHandler(req, res) {
  if (!authorized(req)) return res.status(401).json({ error: "unauthorized" });
  const N = dados().DadosNucleo;
  const hoje = todayIsoSP();
  try {
    const email = require("./remessa-avulsa-email");
    if (primeiroDiaUtilDoMesIso(hoje) === hoje) return res.status(200).json({ ok: true, skipped: "primeiro-dia-util" });
    const cfg = (await email.lerDoc("config/remessa_avulsa_email")) || {};
    if (cfg.autoEnvio === false) return res.status(200).json({ ok: true, skipped: "desligado" });
    const snap = await N.lerConfig("atual", "remessa_avulsa_batimento", { fresco: true });
    const bat = snap && snap.exists() ? (snap.data() || {}) : {};
    if (bat.date !== hoje || !bat.done || bat.pulado) return res.status(200).json({ ok: true, skipped: "sem-batimento-de-hoje" });
    const estSnap = await N.lerConfig("auto", "remessa_avulsa_batimento", { fresco: true });
    let est = estSnap && estSnap.exists() ? (estSnap.data() || {}) : {};
    if (est.date !== hoje) est = { date: hoje, inicio: new Date().toISOString(), tentados: [], enviados: 0, erros: 0, ultimosErros: [] };
    if (Number(est.lockAte || 0) > Date.now()) return res.status(200).json({ ok: true, locked: true });
    est.lockAte = Date.now() + AUTO_BUDGET_MS + 15000;
    await N.gravarConfig("auto", est, null, "remessa_avulsa_batimento");

    const envios = await email.listarEnvios();
    const enviado = new Set(envios.filter((e) => e.status === "enviado").map((e) => String(e.titulo) + "_" + String(e.parcela)));
    const tentados = new Set(est.tentados || []);
    // 10/12/2026: erro passageiro (ex.: 429 "API rate limit exceeded" do Sienge) não encerra a parcela no dia:
    // as rodadas de hora em hora (cron) tentam de novo, até 5 vezes por dia, enquanto ela estiver apta.
    const MAX_RETENTAR = 5;
    est.retentar = est.retentar || {};
    envios.forEach((e) => {
      const k = String(e.titulo) + "_" + String(e.parcela);
      if (e.status === "erro" && e.tipo !== "vencida" && email.erroPassageiro(e.erro) && (est.retentar[k] || 0) < MAX_RETENTAR) tentados.delete(k);
    });
    const marcarPassageiro = (k) => { tentados.delete(k); est.retentar[k] = (est.retentar[k] || 0) + 1; if (est.retentar[k] >= MAX_RETENTAR) tentados.add(k); };
    const aptos = (bat.linhas || []).filter((r) => {
      const k = String(r.titulo) + "_" + String(r.parcela);
      return r && r.titulo && r.parcela && r.clienteId && String(r.vencimento || "") >= hoje && !enviado.has(k) && !tentados.has(k);
    });
    const contas = aptos.length ? await contasRemessaAuto() : {};
    const inicio = Date.now();
    let i = 0;
    while (i < aptos.length && Date.now() - inicio < AUTO_BUDGET_MS) {
      const lote = aptos.slice(i, i + 3).map((r) => Object.assign({}, r, { conta: r.conta || contas[String(r.cc)] || "" }));
      i += lote.length;
      // 10/12/2026: título com parcela vencida em aberto não recebe o boleto do mês: vira pendência do boleto da
      // vencida, que só sai com o OK do administrador (pop-up no Integra). Adimplente segue direto.
      const direto = [];
      for (const r of lote) {
        let venc = [];
        try { venc = await email.vencidasDoTitulo(r.titulo, hoje); } catch (e) {
          // Sem conferir as vencidas, não envia (evita o boleto do mês com parcela vencida em aberto).
          console.warn("[remessa-avulsa-auto] vencidas " + r.titulo + ": " + e.message);
          if (email.erroPassageiro(e.message)) marcarPassageiro(String(r.titulo) + "_" + String(r.parcela));
          else tentados.add(String(r.titulo) + "_" + String(r.parcela));
          est.erros = (est.erros || 0) + 1;
          est.ultimosErros = [{ titulo: r.titulo, parcela: r.parcela, erro: "Não conferiu as parcelas vencidas no Sienge: " + String(e.message).slice(0, 150) }].concat(est.ultimosErros || []).slice(0, 20);
          continue;
        }
        if (!venc.length) { direto.push(r); continue; }
        const st = await email.criarPendenciaVencida(r, venc, hoje);
        tentados.add(String(r.titulo) + "_" + String(r.parcela));
        est.pendentesOk = (est.pendentesOk || 0) + (st === "aguardando_ok" ? 1 : 0);
      }
      const out = direto.length ? await email.enviarItens(direto, { por: "batimento-automatico", base: originFromReq(req) }) : { resultados: [] };
      (out.resultados || []).forEach((x) => {
        if (x.status === "erro" && email.erroPassageiro(x.erro)) marcarPassageiro(String(x.titulo) + "_" + String(x.parcela));
        else tentados.add(String(x.titulo) + "_" + String(x.parcela));
        if (x.status === "enviado") est.enviados = (est.enviados || 0) + 1;
        else if (x.status === "sem_email") est.semEmail = (est.semEmail || 0) + 1;
        else if (x.status !== "ja-enviado") {
          est.erros = (est.erros || 0) + 1;
          est.ultimosErros = [{ titulo: x.titulo, parcela: x.parcela, erro: String(x.erro || x.status || "").slice(0, 200) }].concat(est.ultimosErros || []).slice(0, 20);
        }
      });
    }
    const falta = aptos.length - i;
    est.tentados = Array.from(tentados);
    est.aptos = (est.aptos || 0) || aptos.length;
    est.falta = falta;
    est.em = new Date().toISOString();
    est.lockAte = 0;
    if (!falta) est.fim = est.em;
    // 30/12/2026: resumo da rodada para a tela Boletos gerados (por que saiu ou não saiu boleto).
    const linhasBat = (bat.linhas || []).length;
    const vencidasBat = (bat.linhas || []).filter((r) => r && String(r.vencimento || "") < hoje).length;
    est.resumo = { linhasBatimento: linhasBat, vencidasForaDoAuto: vencidasBat, jaEnviadas: (bat.linhas || []).filter((r) => r && enviado.has(String(r.titulo) + "_" + String(r.parcela))).length, aptosHoje: aptos.length };
    await N.gravarConfig("auto", est, null, "remessa_avulsa_batimento");
    console.log("[remessa-avulsa-auto] " + JSON.stringify({ hoje, aptos: aptos.length, enviados: est.enviados, erros: est.erros, falta }));
    if (falta > 0) dispararUrlAbandonada(req, "/api/remessa-avulsa-auto");
    return res.status(200).json({ ok: true, enviados: est.enviados, erros: est.erros, falta });
  } catch (e) {
    console.error("[remessa-avulsa-auto]", e);
    try {
      const estSnap = await N.lerConfig("auto", "remessa_avulsa_batimento", { fresco: true });
      const est = estSnap && estSnap.exists() ? (estSnap.data() || {}) : {};
      await N.gravarConfig("auto", Object.assign({}, est, { lockAte: 0, falhaGeral: String((e && e.message) || e).slice(0, 200) }), null, "remessa_avulsa_batimento");
    } catch (e2) {}
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

/** Chamada abandonada para outra rota da mesma origem (a função segue sozinha). */
async function dispararUrlAbandonada(req, caminho) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    await fetch(`${originFromReq(req)}${caminho}`, { headers: { Authorization: req.headers.authorization || "" }, signal: ctrl.signal });
  } catch (e) {
  } finally {
    clearTimeout(timer);
  }
}

/** Remessa avulsa entra no mesmo batimento das 7h. A chamada é abandonada; a função segue sozinha. */
async function dispararRemessaAvulsa(req) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    await fetch(`${originFromReq(req)}/api/remessa-avulsa-batimento`, {
      headers: { Authorization: req.headers.authorization || "" },
      signal: ctrl.signal
    });
  } catch (e) {
  } finally {
    clearTimeout(timer);
  }
}

/** Antecipações (últimos 7 dias) entram no batimento das 7h. A chamada é abandonada; a função segue sozinha. */
async function dispararAntecipacoes(req) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    await fetch(`${originFromReq(req)}/api/antecipacoes-batimento`, {
      headers: { Authorization: req.headers.authorization || "" },
      signal: ctrl.signal
    });
  } catch (e) {
  } finally {
    clearTimeout(timer);
  }
}

/* 01/12/2026: envio de relatórios da cobrança (Configurações > Envio de relatórios). No dia da semana escolhido,
   o último arquivo salvo de cada relatório ligado sai pela financeiro@ para os destinatários, com o template
   (assunto e mensagem) configurado. Sem a financeiro@ liberada, sai pela caixa padrão com ela em cópia. */
const RIC_CAIXA = "financeiro@mouraleite.com.br";
// 01/12/2026: por enquanto só o relatório de início de contratos (honorários e títulos incompletos saíram).
const RELATORIOS_ENVIO = [
  { doc: "relatorio_inicio_contratos", nome: "Relatório de início de contratos" }
];

function ricHtml(cfg, rel, hoje) {
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const negrito = (s) => esc(s).replace(/\*([^*\n]+)\*/g, "<b>$1</b>");
  const arq = cfg.arquivo || {};
  const quando = arq.geradoEm ? new Date(arq.geradoEm).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "";
  const modelo = String(cfg.mensagem || "Bom dia,\n\nSegue o {relatorio}, gerado em {gerado_em}.\n\n{resumo}");
  const linhas = [];
  modelo.split("\n").forEach((l) => {
    if (l.indexOf("{resumo}") >= 0) {
      const resumo = String(cfg.texto || "").trim();
      if (resumo) linhas.push('<div style="border-left:4px solid #105436;background:#f7faf8;padding:10px 14px;margin:8px 0;">' + resumo.split("\n").map((x) => x.trim() ? "<div>" + negrito(x) + "</div>" : "<div>&nbsp;</div>").join("") + "</div>");
      return;
    }
    const t = l.replace(/\{relatorio\}/g, rel.nome).replace(/\{data\}/g, hoje.split("-").reverse().join("/")).replace(/\{gerado_em\}/g, quando || "—");
    linhas.push(t.trim() ? "<div>" + negrito(t) + "</div>" : "<div>&nbsp;</div>");
  });
  return '<div style="font-family:Arial,sans-serif;font-size:13px;color:#1c2e24;line-height:1.5;">' + linhas.join("")
    + '<p style="color:#64748b;font-size:11px;margin-top:14px;">Envio automático do Integra · Moura Leite.</p></div>';
}

async function enviarRelatorio(rel, force, hoje, diaSemana, opts) {
  opts = opts || {};
  const teste = String(opts.teste || "").trim().toLowerCase();
  const N = dados().DadosNucleo;
  const snap = await N.lerConfig(rel.doc, "config", { fresco: true });
  const cfg = snap && (typeof snap.exists === "function" ? snap.exists() : snap.exists) ? (snap.data() || {}) : {};
  if (!teste && !cfg.ativo && !force) return { relatorio: rel.nome, pulou: "desligado" };
  const dia = cfg.diaSemana != null ? Number(cfg.diaSemana) : 1;
  if (!teste && !force && dia !== diaSemana) return { relatorio: rel.nome, pulou: "não é o dia do envio" };
  // Teste: vai só para quem pediu e não conta como o envio da semana.
  const para = teste ? [teste] : (Array.isArray(cfg.destinatarios) ? cfg.destinatarios : []).filter(Boolean);
  if (!para.length) return { relatorio: rel.nome, pulou: "sem destinatários" };
  if (!teste && !force && cfg.ultimoEnvio === hoje) return { relatorio: rel.nome, pulou: "já enviado hoje" };
  const arq = cfg.arquivo || null;
  if (!arq || !arq.chave) return { relatorio: rel.nome, pulou: "nenhum arquivo salvo" };
  try {
    const baixado = await sbAdmin().storage.from("arquivos").download(arq.chave);
    if (baixado.error || !baixado.data) throw new Error("Arquivo não encontrado no armazenamento (" + ((baixado.error && baixado.error.message) || "vazio") + ").");
    const bytes = Buffer.from(await baixado.data.arrayBuffer());
    const { sendMail } = require("../../lib/graph-mail");
    const dataBr = hoje.split("-").reverse().join("/");
    const assunto = (teste ? "[TESTE] " : "") + String(cfg.assunto || "{relatorio} · {data}").replace(/\{relatorio\}/g, rel.nome).replace(/\{data\}/g, dataBr);
    const msg = {
      to: para.join(","),
      subject: assunto,
      html: ricHtml(cfg, rel, hoje),
      attachments: [{ name: arq.nome || "relatorio", contentType: arq.contentType || (/\.pdf$/i.test(arq.nome || "") ? "application/pdf" : "application/octet-stream"), contentBytes: bytes.toString("base64") }]
    };
    let remetente = RIC_CAIXA;
    let motivoPadrao = "";
    try {
      await sendMail(Object.assign({ from: RIC_CAIXA }, msg));
    } catch (e) {
      // A financeiro@ só envia se estiver liberada (escopo do Exchange + GRAPH_MAILBOXES_EXTRAS).
      // Sem isso, sai pela caixa padrão do Integra com a financeiro@ em cópia (como o envio do Rydoo).
      if (Number(e && e.status) !== 403) throw e;
      motivoPadrao = String((e && e.message) || e).slice(0, 200);
      remetente = String(process.env.GRAPH_MAILBOX || "caixa padrão do Integra");
      const cc = teste || para.indexOf(RIC_CAIXA) >= 0 ? "" : RIC_CAIXA;
      await sendMail(Object.assign({}, msg, { cc }));
    }
    if (!teste) await N.gravarConfig(rel.doc, { ultimoEnvio: hoje, ultimoEnvioEm: new Date().toISOString(), ultimoEnvioPara: para.join(", "), ultimoErro: "", ultimoRemetente: remetente }, { merge: true }, "config");
    return { relatorio: rel.nome, enviado: para, arquivo: arq.nome, remetente, financeiroLiberada: remetente === RIC_CAIXA, motivoPadrao };
  } catch (e) {
    const m = String((e && e.message) || e).slice(0, 300);
    if (!teste) try { await N.gravarConfig(rel.doc, { ultimoErro: "Falha no envio de " + hoje + ": " + m }, { merge: true }, "config"); } catch (e2) {}
    return { relatorio: rel.nome, erro: m };
  }
}

async function runRelatorioInicioSemanal(force) {
  const hoje = todayIsoSP();
  const diaSemana = new Date(hoje + "T12:00:00Z").getUTCDay();
  const resultados = [];
  for (const rel of RELATORIOS_ENVIO) resultados.push(await enviarRelatorio(rel, force, hoje, diaSemana));
  return { ok: true, hoje, resultados };
}

/** Teste do envio (botão "Enviar teste para mim"): manda o relatório só para quem está logado e diz por qual caixa saiu. */
async function relatorioEnvioTesteHandler(req, res) {
  const email = String(req.integraEmail || "").trim().toLowerCase();
  if (!email) return res.status(401).json({ error: "Faça login no Integra para enviar o teste." });
  try {
    const hoje = todayIsoSP();
    const r = await enviarRelatorio(RELATORIOS_ENVIO[0], true, hoje, -1, { teste: email });
    return res.status(r.erro ? 500 : 200).json(Object.assign({ ok: !r.erro && !r.pulou }, r));
  } catch (e) {
    console.error("[relatorio-envio-teste]", e);
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

async function relatorioInicioSemanalHandler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    return res.status(204).end();
  }
  if (!authorized(req)) return res.status(401).json({ error: "unauthorized" });
  try {
    const force = !!(req.query && (req.query.force === "1" || req.query.force === "true"));
    return res.status(200).json(await runRelatorioInicioSemanal(force));
  } catch (e) {
    console.error("[relatorio-inicio-semanal]", e);
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

/** Entra no batimento das 7h. A chamada é abandonada; a função segue sozinha. */
async function dispararRelatorioInicioSemanal(req) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    await fetch(`${originFromReq(req)}/api/relatorio-inicio-semanal`, {
      headers: { Authorization: req.headers.authorization || "" },
      signal: ctrl.signal
    });
  } catch (e) {
  } finally {
    clearTimeout(timer);
  }
}

/** Cartão de crédito: lembrete semanal de despesas sem título (api/_lib/cartao-lembrete.js). Só envia no dia
    escolhido nas Configurações do cartão; nos outros dias a rota só responde "não é o dia do envio". */
async function dispararCartaoLembrete(req) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    await fetch(`${originFromReq(req)}/api/cartao-lembrete-semanal`, {
      headers: { Authorization: req.headers.authorization || "" },
      signal: ctrl.signal
    });
  } catch (e) {
  } finally {
    clearTimeout(timer);
  }
}

async function handler(req, res) {
  if (String(req.url || "").indexOf("relatorio-envio-teste") >= 0) return relatorioEnvioTesteHandler(req, res);
  if (String(req.url || "").indexOf("relatorio-inicio-semanal") >= 0) return relatorioInicioSemanalHandler(req, res);
  if (String(req.url || "").indexOf("remessa-avulsa-auto") >= 0) return remessaAvulsaAutoHandler(req, res);
  if (String(req.url || "").indexOf("remessa-avulsa-batimento") >= 0) return remessaAvulsaHandler(req, res);
  if (String(req.url || "").indexOf("antecipacoes-batimento") >= 0) return antecipacoesBatimentoHandler(req, res);
  if (String(req.url || "").indexOf("reembolso-batimento") >= 0) return reembolsoBatimentoHandler(req, res);
  if (String(req.url || "").indexOf("caucao-batimento") >= 0) return caucaoHandler(req, res);
  if (String(req.url || "").indexOf("valor-receber") >= 0) return valorReceberHandler(req, res);
  if (String(req.url || "").indexOf("distrato-followup") >= 0) return distratoFollowupHandler(req, res);
  if (String(req.url || "").indexOf("risco-cancelamento") >= 0) return riscoCancelamentoHandler(req, res);
  if (String(req.url || "").indexOf("marketing-budget-celular") >= 0) return marketingBudgetHandler(req, res);
  if (String(req.url || "").indexOf("comercial-batimento") >= 0) return comercialBatimentoHandler(req, res);
  if (String(req.url || "").indexOf("titulos-incompletos") >= 0) return titulosIncompletosHandler(req, res);
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    return res.status(204).end();
  }
  if (!authorized(req)) {
    return res.status(401).json({ error: "unauthorized" });
  }

  // 12/12/2026: contas pagas (Controle financeiro) por conta própria, sem esperar a fila da cobrança terminar.
  if (req.query && req.query.etapa === "cfin") {
    const hojeCfin = todayIsoSP();
    try {
      return await advanceControleFinanceiro(req, res, hojeCfin, Date.now(), []);
    } catch (e) {
      return res.status(500).json({ error: e.message, step: "cfin" });
    }
  }
  const continuacao = !!(req.query && req.query.cont === "1");
  // 16/12/2026: o relógio conta desde o início. Antes, as 11 chamadas abaixo iam uma depois da outra (até 2,5 s cada)
  // e, somadas ao trabalho da fila, estouravam os 60 s da Vercel antes de gravar o estado: desde 11/12 a fila do
  // servidor não fechava e o risco de cancelamento (disparado no finalize) parou. Agora saem todas juntas.
  const started = Date.now();
  if (!continuacao) {
    const seguro = (p) => Promise.resolve().then(p).catch((e) => console.warn("[morning-warmup] disparo: " + ((e && e.message) || e)));
    await Promise.all([
      seguro(() => dispararCaucao(req)),
      seguro(() => dispararComercial(req, 0)),
      seguro(() => dispararDistratoFollowup(req)),
      seguro(() => dispararCredores(req)),
      seguro(() => dispararValorReceber(req)),
      seguro(() => dispararTitulosIncompletos(req)),
      seguro(() => dispararReembolso(req)),
      seguro(() => dispararAntecipacoes(req)),
      seguro(() => dispararRemessaAvulsa(req)),
      seguro(() => dispararRelatorioInicioSemanal(req)),
      // 10/12/2026: Área do cliente: apaga as fotos de verificação de identidade com mais de 90 dias.
      seguro(async () => { const n = await require("./cliente").limparFotosVerificacao(); if (n) console.log("[morning-warmup] fotos de verificação apagadas: " + n); }),
      seguro(() => dispararCartaoLembrete(req))
    ]);
    console.log("[morning-warmup] disparos em " + (Date.now() - started) + " ms");
  }

  const force = !!(req.query && (req.query.force === "1" || req.query.force === "true"));
  const today = todayIsoSP();
  const log = [];

  try {
    const metaToday = await cob().lerCacheDia(today);
    if (!force && metaToday && metaToday.warmupDone) {
      return advanceControleFinanceiro(req, res, today, started, log);
    }

    let state = await loadState(today);
    if (!state) {
      state = { date: today, step: "customers", companyIndex: 0, batchIndex: 0, companies: [], incomeIndex: 0, warmupChunks: [], incomeChunks: [] };
    }

    if (state.step === "customers") {
      const base = originFromReq(req);
      // 24/12/2026: espera a sincronização de clientes no máximo até sobrar tempo para gravar o estado. Desde 18/12 ela
      // passava do minuto e esta rotina morria esperando, sem gravar: a fila do servidor não andava. Se o tempo acabar,
      // a sincronização segue na função dela e esta etapa continua.
      const ctrlSync = new AbortController();
      const tSync = setTimeout(() => ctrlSync.abort(), Math.max(5000, BUDGET_MS - 15000 - (Date.now() - started)));
      try {
        const syncRes = await fetch(`${base}/api/sync-customers`, { headers: { Authorization: req.headers.authorization || "" }, signal: ctrlSync.signal });
        const body = await syncRes.text();
        log.push("sync-customers: " + body.slice(0, 180));
      } catch (e) {
        log.push(ctrlSync.signal.aborted ? "sync-customers segue sozinha (passou do tempo de espera)" : "sync-customers falhou: " + e.message);
      } finally {
        clearTimeout(tSync);
      }
      state.step = "defaulters";
      await saveState(state);
      // 12/12/2026: o sync-customers passa de 42 s; sem continuar aqui a corrente morria todo dia nesta etapa.
      if (Date.now() - started > BUDGET_MS - 15000) {
        await continuarWarmup(req);
        return res.status(200).json({ done: false, date: today, step: state.step, log });
      }
    }

    if (state.step === "defaulters") {
      // Cada consulta ao Sienge desta etapa termina até 50 s do início, para sobrar tempo de gravar o estado e continuar.
      PRAZO.enterWith({ ate: started + 50000 });
      const customRaw = await loadConfigCustom();
      const companies = internalCompanyIds(customRaw);
      state.companies = companies;
      const costCenters = await fetchAllPages("/cost-centers");
      while (state.step === "defaulters" && Date.now() - started < BUDGET_MS - 8000) {
        const cId = companies[state.companyIndex];
        if (cId == null) {
          state.step = "income";
          break;
        }
        const companyCcs = costCenters
          .filter((cc) => Number(cc.companyId) === Number(cId))
          .map((cc) => String(cc.id || cc.costCenterId || "").trim())
          .filter(Boolean)
          .filter((id) => Number(cId) === 1 ? true : (id.startsWith("1") || id.startsWith("2") || id.startsWith("3")));
        const ccBatches = [];
        if (!companyCcs.length) ccBatches.push([]);
        else {
          for (let i = 0; i < companyCcs.length; i += BATCH_CC) ccBatches.push(companyCcs.slice(i, i + BATCH_CC));
        }
        const batch = ccBatches[state.batchIndex] || [];
        const extraParams = batch.length ? `&enterpriseId=${batch.join(",")}` : "";
        const qAll = buildDefaulterQuery(cId, today, extraParams, "&normalReceivableBills=true&inBillingReceivableBills=true&defaultersReceivableBills=true&underJudgmentReceivableBills=true");
        const qJudge = buildDefaulterQuery(cId, today, extraParams, "&normalReceivableBills=false&inBillingReceivableBills=false&defaultersReceivableBills=false&underJudgmentReceivableBills=true");
        let rawAll = [];
        let rawJudge = [];
        let allOk = false;
        let judgeOk = false;
        try {
          const resAll = await siengeFetch(qAll);
          const allRows = linhasBulk(resAll);
          if (allRows) {
            rawAll = allRows;
            allOk = true;
          }
        } catch (e) {
          log.push(`defaulters emp ${cId} lote ${state.batchIndex}: ${e.message}`);
        }
        if (!allOk) {
          state.falhasLote = (Number(state.falhasLote) || 0) + 1;
          log.push(`emp ${cId} lote ${state.batchIndex + 1} sem resposta (${state.falhasLote}/3)`);
          await saveState(state);
          if (state.falhasLote < 3) continue;
          state.incompleto = true;
          state.falhasLote = 0;
          state.batchIndex += 1;
          if (state.batchIndex >= ccBatches.length) {
            state.companyIndex += 1;
            state.batchIndex = 0;
          }
          if (state.companyIndex >= companies.length) state.step = "income";
          await saveState(state);
          continue;
        }
        state.falhasLote = 0;
        if (allOk) {
          try {
            await new Promise((r) => setTimeout(r, 1000));
            const resJudge = await siengeFetch(qJudge);
            const judgeRows = linhasBulk(resJudge);
            if (judgeRows) {
              rawJudge = judgeRows;
              judgeOk = true;
            }
          } catch (e) {
            log.push(`sub judice emp ${cId} lote ${state.batchIndex}: ${e.message}`);
          }
        }
        const under = new Set(rawJudge.map((b) => idTitulo(b)).filter(Boolean));
        if (rawAll.length && !judgeOk) {
          log.push(`emp ${cId} lote ${state.batchIndex + 1}: sub judice não confirmado`);
        }
        const idsNaCarteira = new Set(rawAll.map((b) => String(b.receivableBillId || b.id || "")));
        rawJudge.forEach((b) => {
          const id = String(b.receivableBillId || b.id || "");
          if (!id || idsNaCarteira.has(id)) return;
          idsNaCarteira.add(id);
          rawAll.push(b);
        });
        rawAll = mesclarTitulosInadimplentes(rawAll);
        const normalized = rawAll.map((b) => normalizeBill(b, under)).filter((b) => b.subjudice === "S" || (b.daysDelay > 0 && (b.value || 0) > 0.009));
        let foraDaCobranca = 0;
        for (const cc of batch) {
          try {
            const rows = await fetchExtratoVencidoCc(cc, today);
            foraDaCobranca += incluirParcelasForaDaCobranca(normalized, rows, today, cId);
          } catch (e) {
            log.push(`extrato ${cc}: ${e.message}`);
          }
        }
        const prontos = normalized.filter((b) => b.subjudice === "S" || (b.daysDelay > 0 && (b.value || 0) > 0.009));
        log.push(`emp ${cId} lote ${state.batchIndex + 1}: ${foraDaCobranca} parcela(s) sem cobrança`);
        const chunkId = `${today}_warmup_${cId}_${state.batchIndex}`;
        await cob().gravarCacheDia(chunkId, {
          date: today,
          companyId: cId,
          batchIndex: state.batchIndex,
          data: JSON.stringify(prontos)
        });
        state.warmupChunks = state.warmupChunks || [];
        state.warmupChunks.push(chunkId);
        log.push(`emp ${cId} lote ${state.batchIndex + 1}/${ccBatches.length}: ${prontos.length} títulos`);
        state.batchIndex += 1;
        if (state.batchIndex >= ccBatches.length) {
          state.companyIndex += 1;
          state.batchIndex = 0;
        }
        if (state.companyIndex >= companies.length) state.step = "income";
        await saveState(state);
      }
      await saveState(state);
      if (state.step === "defaulters") {
        await continuarWarmup(req);
        return res.status(200).json({ done: false, filaPronta: false, date: today, step: state.step, companyIndex: state.companyIndex, batchIndex: state.batchIndex, log });
      }
    }

    if (state.step === "income") {
      const companies = state.companies && state.companies.length ? state.companies : internalCompanyIds(await loadConfigCustom());
      const chunks = [];
      const now = new Date(`${today}T12:00:00-03:00`);
      for (let i = 0; i < 30; i += 6) {
        const end = new Date(now);
        end.setDate(end.getDate() - i);
        const start = new Date(now);
        start.setDate(start.getDate() - Math.min(i + 5, 29));
        const iso = (d) => d.toISOString().slice(0, 10);
        chunks.push({ start: iso(start), end: iso(end) });
      }
      const pairs = [];
      companies.forEach((cid) => chunks.forEach((ch) => pairs.push({ cid, ...ch })));
      while (state.step === "income" && Date.now() - started < BUDGET_MS - 8000) {
        const idx = state.incomeIndex || 0;
        if (idx >= pairs.length) {
          state.step = "finalize";
          break;
        }
        const p = pairs[idx];
        let paidEntries = [];
        try {
          const url = `${SIENGE_BULK_BASE}/bulk-data/v1/income?startDate=${p.start}&endDate=${p.end}&selectionType=P&companyId=${p.cid}`;
          const resInc = await siengeFetch(url);
          const rows = (resInc && resInc.data) || [];
          paidEntries = collectIncomePaidEntries(rows, today);
        } catch (e) {
          log.push("income: " + e.message);
        }
        await cob().gravarCacheDia(`${today}_income_${idx}`, {
          date: today, idx, data: JSON.stringify(paidEntries)
        });
        state.incomeChunks = state.incomeChunks || [];
        state.incomeChunks.push(`${today}_income_${idx}`);
        state.incomeIndex = idx + 1;
        if (state.incomeIndex >= pairs.length) state.step = "finalize";
        await saveState(state);
        log.push(`income ${idx + 1}/${pairs.length}`);
      }
      await saveState(state);
      if (state.step === "income") {
        await continuarWarmup(req);
        return res.status(200).json({ done: false, filaPronta: false, date: today, step: state.step, incomeIndex: state.incomeIndex, log });
      }
    }

    if (state.step === "finalize") {
      const billsRaw = [];
      const paidMerged = new Map();
      const toDelete = [...(state.warmupChunks || []), ...(state.incomeChunks || [])];
      for (const id of toDelete) {
        try {
          // comoTexto: data volta como texto JSON (formato antigo, que o código abaixo lê).
          const d = await cob().lerCacheDia(id, { comoTexto: true });
          if (!d) continue;
          if (id.indexOf("_warmup_") >= 0) {
            try { billsRaw.push(...JSON.parse(d.data || "[]")); } catch (e) {}
          } else {
            try {
              JSON.parse(d.data || "[]").forEach((pair) => {
                if (!pair || !pair[0]) return;
                const days = Number(pair[1]);
                if (!Number.isFinite(days)) return;
                const key = String(pair[0]);
                const cur = paidMerged.get(key);
                if (cur === undefined || days < cur) paidMerged.set(key, days);
              });
            } catch (e) {}
          }
        } catch (e) {}
      }
      const bills = mesclarNormalizados(billsRaw);
      const subCount = bills.filter((b) => b && b.subjudice === "S").length;
      const porEmpresa = {};
      bills.forEach((b) => {
        const id = Number(b && b.companyId);
        if (!Number.isFinite(id)) return;
        porEmpresa[id] = (porEmpresa[id] || 0) + 1;
      });
      const empresasPedidas = state.companies || [];
      const empresa1Curta = empresasPedidas.map(Number).indexOf(1) >= 0 && (porEmpresa[1] || 0) < 50;
      const empresaSemTitulo = empresasPedidas.filter((id) => (porEmpresa[Number(id)] || 0) < 1);
      if (state.incompleto || empresa1Curta || empresaSemTitulo.length) {
        log.push(`finalize recusado: emp1=${porEmpresa[1] || 0} sem título=${empresaSemTitulo.join(",") || "—"}`);
        await saveState(state);
        return res.status(200).json({ done: false, filaPronta: false, date: today, step: "finalize", incompleto: true, log });
      }
      if (bills.length >= 200 && subCount === 0) {
        log.push(`finalize adiado: ${bills.length} títulos e nenhum sub judice`);
        await saveState(state);
        return res.status(200).json({ done: false, filaPronta: false, date: today, step: "finalize", log });
      }
      const paidMap = Array.from(paidMerged.entries());
      const CHUNK = 100;
      const numChunks = Math.max(1, Math.ceil(bills.length / CHUNK));
      for (let i = 0; i < numChunks; i++) {
        const slice = bills.slice(i * CHUNK, (i + 1) * CHUNK);
        await cob().gravarCacheDia(`${today}_chunk_${i}`, { date: today, data: slice });
      }
      const timestampStr = new Date().toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo" });
      await cob().gravarCacheDia(today, {
        date: today,
        chunks: numChunks,
        timestampStr,
        paidMap: JSON.stringify(paidMap.filter((x) => x && x[0])),
        companyIds: state.companies || [],
        warmupDone: true,
        cacheRev: DEFAULTERS_CACHE_REV,
        createdAt: new Date().toISOString()
      });
      try { await apagarCacheDia(toDelete); } catch (e) {}
      state.step = "done";
      await saveState({ date: today, step: "done" });
      log.push(`finalize: ${bills.length} títulos, ${numChunks} chunks`);
      await dispararEstoque(req);
      await dispararRiscoCancelamento(req);
      await dispararMarketing(req);
      try {
        const snapMsg = await salvarSnapshotCobranca(today, bills);
        log.push("dashboard cobrança: " + snapMsg);
      } catch (e) {
        log.push("dashboard cobrança falhou: " + e.message);
      }
      return advanceControleFinanceiro(req, res, today, started, log);
    }

    return res.status(200).json({ done: state.step === "done", date: today, step: state.step, log });
  } catch (error) {
    console.error("[morning-warmup]", error);
    return res.status(500).json({ error: error.message, log });
  }
}

handler.runDistratoFollowup = runDistratoFollowup;
module.exports = handler;
module.exports._risco = { runRiscoCancelamento };
module.exports._meta = { projecaoMetaDoDia, proximoFechamento, atualizarPreviaMeta };
