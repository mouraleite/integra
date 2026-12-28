/*
 * Gerar pagamento: o Claude analisa um título com erro (12/12/2026).
 * A tela manda o título (credor, empresa, documento, valor, centros de custo, planos e os erros da conferência); o
 * servidor lê o histórico de títulos pagos (cfin_pagos_bills: bulk outcome do Sienge) do mesmo credor, do mesmo centro de
 * custo e do mesmo plano financeiro, e o Claude compara e diz o que pode ser o erro e o que conferir no Sienge.
 * - Login Microsoft pelo gateway (ROTAS_COM_LOGIN). Pode: ADMINISTRADOR ou perfil com sub_fin_cp_gerar_pagamento_acessar.
 * - Só nomes de empresa, centro, plano, credor (fornecedor) e valores; nada de cliente. Não muda nada no Sienge.
 * - Chave ANTHROPIC_API_KEY só na Vercel.
 */
"use strict";

const { supabaseAdmin } = require("../../lib/supabase-admin");

const Modelos = require("../../lib/claude-modelos");
const MAX_DIA = 80;
const db = () => supabaseAdmin();
const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const curto = (t, n) => String(t == null ? "" : t).replace(/\s+/g, " ").trim().slice(0, n);
const hojeSP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const somaMes = (ym, n) => { const [y, m] = ym.split("-").map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };

const SAIDA = {
  type: "object", additionalProperties: false,
  required: ["diagnostico", "causa_provavel", "confianca", "normal_para_o_credor", "evidencias", "o_que_conferir", "sugestao"],
  properties: {
    diagnostico: { type: "string", description: "Em 1 ou 2 frases: o que provavelmente está errado neste título." },
    causa_provavel: { type: "string", description: "A causa mais provável em até 12 palavras (vai como dica curta na lista)." },
    confianca: { type: "string", enum: ["alta", "media", "baixa"] },
    normal_para_o_credor: { type: "string", enum: ["sim", "nao", "sem_historico"], description: "O lançamento (centro + plano + valor + forma) segue o padrão dos títulos anteriores do credor?" },
    evidencias: { type: "array", items: { type: "string" }, description: "2 a 5 frases com números do histórico (ex.: 16 dos 18 títulos do credor foram no plano X)." },
    o_que_conferir: { type: "array", items: { type: "string" }, description: "1 a 4 passos práticos para conferir ou corrigir no Sienge." },
    sugestao: { type: "string", description: "A correção sugerida em uma frase, ou vazio se o histórico não permitir sugerir." }
  }
};

const SISTEMA = [
  "Você ajuda o financeiro da Moura Leite Loteamentos (contas a pagar) a achar o erro de um título antes de gerar o lote de pagamento no Sienge.",
  "Você recebe o título (credor, empresa, documento, valor, centros de custo com %, planos financeiros), os erros que a conferência do Integra apontou e o histórico de títulos pagos: do mesmo credor, dos mesmos centros de custo e dos mesmos planos.",
  "",
  "Como responder:",
  "1. Compare SEMPRE com o histórico e cite os números (quantos títulos, em que centro e plano, faixa de valor, datas). Ex.: \"16 dos 18 títulos deste credor desde 2025 foram no plano 2.03.05.01, não no 2.02.03.04\".",
  "2. Olhe o credor, mas também o centro de custo (que planos costumam ser lançados nele) e o plano (em que centros e com que credores aparece).",
  "3. Regras da parceria do Integra: numa obra com parceria, o centro da obra (Moura Leite) e o centro do parceiro (terrenista) usam o MESMO plano e o rateio segue o % padrão cadastrado; plano que entra na parceria exige o rateio entre os dois centros.",
  "4. Erro de forma de pagamento (valor do boleto, beneficiário, PIX): veja se o valor e a forma batem com os títulos anteriores do credor (parcelas fixas, valor parecido, mesma empresa).",
  "5. Não invente regra nem número. Se o histórico for pequeno ou não existir, diga isso e baixe a confiança.",
  "6. Não mande corrigir sozinho: diga o que conferir no Sienge (título, rateio, plano, forma de pagamento) e, se houver, a correção mais provável.",
  "7. Português claro, frases curtas, para uma pessoa do financeiro."
].join("\n");

async function acesso(email) {
  const a = await require("./pergunte")._teste.acessoDe(email);
  if (!a.admin && !a.temChave("sub_fin_cp_gerar_pagamento_acessar")) throw Object.assign(new Error("Sem permissão para o Gerar pagamento."), { http: 403 });
  return a;
}

// Linha do histórico: só o que interessa, com centro e plano já em texto.
function linhaHist(x) {
  const d = x.dados || {};
  const cats = (Array.isArray(d.paymentsCategories) ? d.paymentsCategories : []).map((c) => ({
    cc: String(c.costCenterId || ""), ccNome: curto(c.costCenterName, 50), plano: String(c.financialCategoryId || ""), planoNome: curto(c.financialCategoryName, 50), pct: r2(c.financialCategoryRate)
  }));
  return {
    titulo: String(x.bill_id || d.billId || ""), credor: curto(x.creditor_name || d.creditorName, 60), credorId: String(x.creditor_id || d.creditorId || ""),
    empresa: curto(d.companyName, 40), doc: curto(x.document_identification_id || d.documentIdentificationId, 10), venc: String(x.due_date || d.dueDate || "").slice(0, 10),
    valor: r2(x.original_amount != null ? x.original_amount : d.originalAmount), cats,
    deptos: (Array.isArray(d.departamentsCosts) ? d.departamentsCosts : []).map((p) => curto(p.departamentName || p.name, 40)).filter(Boolean).slice(0, 3)
  };
}

function contar(L, chave) {
  const m = new Map();
  L.forEach((x) => { const k = chave(x); if (!k) return; m.set(k, (m.get(k) || 0) + 1); });
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, n]) => ({ k, n }));
}
const combo = (c) => c.cc + " " + c.ccNome + " | " + c.plano + " " + c.planoNome;

async function historico(t) {
  const hoje = hojeSP().slice(0, 7);
  const de24 = somaMes(hoje, -24), de12 = somaMes(hoje, -12);
  const campos = "bill_id, creditor_id, creditor_name, document_identification_id, due_date, original_amount, dados";
  const out = { credor: null, centros: [], planos: [] };
  // 1) credor: os últimos 40 títulos (24 meses)
  if (t.credorId) {
    const r = await db().from("cfin_pagos_bills").select(campos).eq("creditor_id", String(t.credorId)).gte("ym", de24).order("due_date", { ascending: false }).limit(60);
    if (r.error) throw r.error;
    const vistos = new Set();
    const L = (r.data || []).map(linhaHist).filter((x) => { if (vistos.has(x.titulo) || x.titulo === String(t.titulo)) return false; vistos.add(x.titulo); return true; }).slice(0, 40);
    const vals = L.map((x) => x.valor).filter((v) => v > 0).sort((a, b) => a - b);
    out.credor = {
      n: L.length,
      combos: contar(L.flatMap((x) => x.cats), combo),
      empresas: contar(L, (x) => x.empresa),
      documentos: contar(L, (x) => x.doc),
      valor: vals.length ? { min: vals[0], mediana: vals[Math.floor(vals.length / 2)], max: vals[vals.length - 1] } : null,
      ultimos: L.slice(0, 12)
    };
  }
  // 2) centros de custo do título: planos mais usados neles (12 meses). 3) planos: centros e credores mais comuns.
  const ccs = [...new Set((t.ccs || []).map((c) => String(c.id || "")).filter(Boolean))].slice(0, 3);
  const planos = [...new Set((t.ccs || []).flatMap((c) => (c.planos || []).map((p) => String(p.id || "").replace(/\D/g, "")).filter(Boolean)))].slice(0, 3);
  await Promise.all(ccs.map(async (cc) => {
    const r = await db().from("cfin_pagos_bills").select(campos).gte("ym", de12).contains("dados", { paymentsCategories: [{ costCenterId: Number(cc) || cc }] }).limit(400);
    if (r.error) return;
    const L = (r.data || []).map(linhaHist);
    const cats = L.flatMap((x) => x.cats.filter((c) => c.cc === cc));
    const comPar = contar(L.filter((x) => x.cats.some((c) => c.cc === cc)), (x) => x.cats.filter((c) => c.cc !== cc).map((c) => c.cc + " " + c.ccNome).sort().join(" + ") || "só este centro");
    out.centros.push({ cc, titulos: L.length, planos: contar(cats, (c) => c.plano + " " + c.planoNome), rateioCom: comPar.slice(0, 5) });
  }));
  await Promise.all(planos.map(async (pl) => {
    const r = await db().from("cfin_pagos_bills").select(campos).gte("ym", de12).contains("dados", { paymentsCategories: [{ financialCategoryId: pl }] }).limit(400);
    if (r.error) return;
    const L = (r.data || []).map(linhaHist);
    const cats = L.flatMap((x) => x.cats.filter((c) => c.plano === pl));
    out.planos.push({ plano: pl, titulos: L.length, centros: contar(cats, (c) => c.cc + " " + c.ccNome), credores: contar(L, (x) => x.credor).slice(0, 6) });
  }));
  return out;
}

function tituloLimpo(t) {
  t = t || {};
  return {
    titulo: curto(t.titulo, 20), parcela: curto(t.parcela, 6), credorId: curto(t.credorId, 20), credor: curto(t.credor, 80), empresa: curto(t.empresa, 60),
    documento: curto(t.documento, 40), valor: r2(t.valor), aPagar: r2(t.aPagar), vencimento: curto(t.vencimento, 10), formaSienge: curto(t.formaSienge, 40),
    ccs: (Array.isArray(t.ccs) ? t.ccs : []).slice(0, 8).map((c) => ({ id: curto(c.id, 12), nome: curto(c.nome, 60), rateio: r2(c.rateio), parceria: !!c.parceria, planos: (Array.isArray(c.planos) ? c.planos : []).slice(0, 4).map((p) => ({ id: curto(p.id, 20), nome: curto(p.nome, 60) })) })),
    erros: (Array.isArray(t.erros) ? t.erros : []).slice(0, 8).map((e) => curto(e, 400)),
    obras: (Array.isArray(t.obras) ? t.obras : []).slice(0, 4).map((o) => ({ obra: curto(o.obra, 40), base: curto(o.base, 12), parceiro: curto(o.parceiro, 12), padrao: o.padrao ? { ml: r2(o.padrao.ml), terr: r2(o.padrao.terr) } : null })),
    irmaos: (Array.isArray(t.irmaos) ? t.irmaos : []).slice(0, 10).map((x) => ({ titulo: curto(x.titulo, 20), valor: r2(x.valor), venc: curto(x.venc, 10), ccs: curto(x.ccs, 120), planos: curto(x.planos, 160), erro: !!x.erro }))
  };
}

async function analisar(corpo, api) {
  const t = tituloLimpo(corpo.titulo);
  if (!t.titulo) throw Object.assign(new Error("Título não informado."), { http: 400 });
  const hist = await historico(t);
  const msg = "Título com erro (JSON):\n" + JSON.stringify(t) + "\n\nHistórico de títulos pagos (JSON):\n" + JSON.stringify(Object.assign({}, hist, { credor: hist.credor && Object.assign({}, hist.credor, { ultimos: hist.credor.ultimos.slice(0, 12) }) }));
  const pedido = {
    ...(await Modelos.para("gp_analise")).p, max_tokens: 6000,
    output_config: { effort: "low", format: { type: "json_schema", schema: SAIDA } },
    system: SISTEMA,
    messages: [{ role: "user", content: msg }]
  };
  let r;
  try { r = await api.beta.messages.create(Object.assign(/opus/.test(pedido.model) ? { speed: "fast" } : {}, pedido)); }
  catch (e) { if (!(e && (e.status === 400 || e.status === 429))) throw e; r = await api.beta.messages.create(pedido); }
  await require("../../lib/claude-uso").registrar("gerar_pagamento", r.usage, r.model || pedido.model);
  const ultimos = hist.credor ? hist.credor.ultimos.slice(0, 8).map((x) => ({ titulo: x.titulo, venc: x.venc, doc: x.doc, valor: x.valor, empresa: x.empresa, cc: x.cats.map((c) => c.cc + (x.cats.length > 1 ? " (" + c.pct + "%)" : "")).join(" / "), plano: [...new Set(x.cats.map((c) => c.plano + " " + c.planoNome))].join(" / ") })) : [];
  const base = { historico: { credor: hist.credor ? { n: hist.credor.n, combos: hist.credor.combos.slice(0, 5), valor: hist.credor.valor, ultimos } : null, centros: hist.centros, planos: hist.planos } };
  if (r.stop_reason === "refusal") return Object.assign(base, { analise: null, erro: "O Claude não analisou este título. Tente de novo." });
  const txt = r.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
  let o; try { o = JSON.parse(txt); } catch (e) { return Object.assign(base, { analise: null, erro: "Resposta incompleta do Claude. Tente de novo." }); }
  const arr = (a, n, m) => (Array.isArray(a) ? a : []).map((x) => curto(x, m)).filter(Boolean).slice(0, n);
  return Object.assign(base, { analise: {
    diagnostico: curto(o.diagnostico, 600), causa: curto(o.causa_provavel, 120), confianca: ["alta", "media", "baixa"].includes(o.confianca) ? o.confianca : "baixa",
    normal: ["sim", "nao", "sem_historico"].includes(o.normal_para_o_credor) ? o.normal_para_o_credor : "sem_historico",
    evidencias: arr(o.evidencias, 5, 300), conferir: arr(o.o_que_conferir, 4, 250), sugestao: curto(o.sugestao, 300)
  } });
}

function responder(res, st, obj) {
  res.statusCode = st;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}
async function lerCorpo(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") { try { return JSON.parse(req.body); } catch (e) { return {}; } }
  const partes = []; let total = 0;
  for await (const c of req) { total += c.length; if (total > 512 * 1024) throw Object.assign(new Error("Pedido grande demais."), { http: 413 }); partes.push(c); }
  try { return JSON.parse(Buffer.concat(partes).toString("utf8") || "{}"); } catch (e) { return {}; }
}

const usoDia = new Map();
// 14/12/2026: desligado a pedido (custo); para religar, true (e IA_GP_LIGADA em js/financeiro/gerar-pagamento.js).
const LIGADA = false;
module.exports = async function handler(req, res) {
  if (!LIGADA) return responder(res, 503, { erro: "Análise do Claude desligada no Gerar pagamento." });
  if (String(req.method || "").toUpperCase() !== "POST") return responder(res, 405, { erro: "Use POST." });
  const email = String(req.integraEmail || "").toLowerCase();
  if (!email) return responder(res, 401, { erro: "Entre com a sua conta Microsoft da Moura Leite." });
  try {
    await acesso(email);
    const chave = email + "|" + hojeSP(), n = usoDia.get(chave) || 0;
    if (n >= MAX_DIA) return responder(res, 429, { erro: "Limite de " + MAX_DIA + " análises por dia atingido." });
    usoDia.set(chave, n + 1);
    if (!process.env.ANTHROPIC_API_KEY) return responder(res, 503, { erro: "A chave do Claude não está configurada na Vercel." });
    const corpo = await lerCorpo(req);
    const Anthropic = require("@anthropic-ai/sdk");
    const A = Anthropic.default || Anthropic;
    const api = new A({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 50000, maxRetries: 0 });
    return responder(res, 200, await analisar(corpo, api));
  } catch (e) {
    const st = (e && e.http) || (e && e.status >= 400 && e.status < 600 ? 502 : 500);
    console.error("[gp-analise]", e && e.message);
    return responder(res, st, { erro: st === 502 ? "O Claude não respondeu agora. Tente de novo." : String((e && e.message) || "Erro.").slice(0, 200) });
  }
};
module.exports._teste = { analisar, historico, linhaHist, tituloLimpo, SAIDA };
