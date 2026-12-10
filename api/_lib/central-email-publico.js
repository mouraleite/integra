/* Central de e-mail: público "adimplentes", "quitados" e "ativos" (template de disparo manual).
   A fonte é sempre a Posição de Estoque do módulo Comercial (tabela estoque_comercial, alimentada pelo batimento):
   nada de consultar o Sienge à parte. Só libera a lista quando o batimento de hoje fechou por completo
   (_meta.batimentoFechado em estoque_comercial_controle); senão devolve fechado:false e a tela bloqueia o disparo.
   Pedido (POST): { situacao: "adimplentes"|"quitados"|"ativos", empreendimentos: [ids] } (vazio = todos).
   O navegador converte empresa e cidade em empreendimentos (ele tem o cadastro dos centros de custo). */
const { supabaseAdmin } = require("../../lib/supabase-admin");
const { isFinanceUnit, isSettledUnit } = require("../../lib/estoque-batimento-core");

const EMAIL_OK = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;
const SITUACOES = ["adimplentes", "quitados", "ativos", "inadimplentes"];

function responder(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    const partes = [];
    let total = 0;
    req.on("data", (c) => {
      total += c.length;
      if (total > 256 * 1024) { reject(new Error("Pedido grande demais.")); req.destroy(); return; }
      partes.push(c);
    });
    req.on("end", () => {
      try { resolve(JSON.parse(Buffer.concat(partes).toString("utf8") || "{}")); } catch (e) { reject(new Error("JSON inválido.")); }
    });
    req.on("error", reject);
  });
}

function hojeBrasil() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

// Situação do batimento da Posição de Estoque. Fechado = o batimento de HOJE terminou sem pendências.
async function situacaoBatimento(sb) {
  const r = await (sb || supabaseAdmin()).from("estoque_comercial_controle").select("dados").eq("id", "_meta").maybeSingle();
  if (r && r.error) throw new Error("Não consegui ler o batimento da Posição de Estoque: " + r.error.message);
  const m = (r && r.data && r.data.dados) || {};
  const hoje = hojeBrasil();
  const doDia = String(m.batimentoDate || "") === hoje;
  return {
    fechado: !!(m.batimentoFechado && doDia),
    data: m.batimentoDate || null,
    fechadoEm: m.fechadoEm || null,
    pendentesN: Number(m.pendentesN) || 0,
    hoje
  };
}

// Classificação da unidade vendida pelo rel_fin do batimento.
function classe(u) {
  if (!isFinanceUnit(u)) return "";
  if (isSettledUnit(u)) return "quitados";
  const r = String(u.relFin || "").toLowerCase();
  if (r === "adimplente") return "adimplentes";
  if (r === "inadimplente") return "inadimplentes";
  return ""; // distratado ou sem classificação: sempre fora
}

function entra(situacao, c) {
  if (!c) return false;
  if (situacao === "ativos") return c === "adimplentes" || c === "inadimplentes";
  return c === situacao;
}

async function lerUnidades(sb, empreendimentos) {
  const col = "id, enterprise_id, enterprise_name, name, commercial_stock, contract_id, contract_number, customer_id, customer_name, receivable_bill_id, rel_fin, quitado, distrato_data";
  const linhas = [];
  for (let de = 0; ; de += 1000) {
    let q = sb.from("estoque_comercial").select(col).not("customer_id", "is", null);
    if (empreendimentos.length) q = q.in("enterprise_id", empreendimentos);
    const r = await q.order("enterprise_id", { ascending: true }).order("id", { ascending: true }).range(de, de + 999);
    if (r.error) throw new Error("Não consegui ler a Posição de Estoque: " + r.error.message);
    (r.data || []).forEach((l) => linhas.push(l));
    if (!r.data || r.data.length < 1000) break;
  }
  return linhas.map((l) => ({
    id: l.id, enterpriseId: l.enterprise_id == null ? "" : String(l.enterprise_id), enterpriseName: l.enterprise_name || "",
    name: l.name || "", commercialStock: l.commercial_stock, contractId: l.contract_id, contractNumber: l.contract_number,
    customerId: l.customer_id == null ? "" : String(l.customer_id), customerName: l.customer_name || "",
    receivableBillId: l.receivable_bill_id == null ? "" : String(l.receivable_bill_id),
    relFin: l.rel_fin, quitado: l.quitado, distratoData: l.distrato_data
  }));
}

async function emailsDe(sb, ids) {
  const mapa = {};
  for (let i = 0; i < ids.length; i += 300) {
    const r = await sb.from("sienge_customers").select("id, email").in("id", ids.slice(i, i + 300));
    if (r.error) throw new Error("Não consegui ler os e-mails dos clientes: " + r.error.message);
    (r.data || []).forEach((c) => {
      mapa[String(c.id)] = String(c.email || "").split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter((e) => EMAIL_OK.test(e));
    });
  }
  return mapa;
}

/* Lista do público. Uma linha por cliente e título (receivable_bill_id). Sem título, a unidade fica de fora:
   o envio registra por título e a ocorrência vai para ele. */
async function listarPublico(o) {
  const situacao = SITUACOES.includes(o && o.situacao) ? o.situacao : "adimplentes";
  const empreendimentos = (Array.isArray(o && o.empreendimentos) ? o.empreendimentos : []).map((x) => String(x).replace(/\D/g, "")).filter(Boolean).slice(0, 500);
  const sb = supabaseAdmin();
  const batimento = await situacaoBatimento(sb);
  const unidades = await lerUnidades(sb, empreendimentos);
  const vistos = new Set();
  const clientes = [];
  unidades.forEach((u) => {
    if (u.distratoData) return;
    const c = classe(u);
    if (!entra(situacao, c)) return;
    const titulo = String(u.receivableBillId || "").replace(/\D/g, "");
    const cid = String(u.customerId || "").replace(/\D/g, "");
    if (!cid || !titulo) return;
    const k = cid + "|" + titulo;
    if (vistos.has(k)) return;
    vistos.add(k);
    clientes.push({
      customerId: cid, customerName: u.customerName, titulo, saleId: titulo, unitName: u.name,
      enterpriseId: u.enterpriseId, enterpriseName: u.enterpriseName, situacao: c
    });
  });
  const mails = await emailsDe(sb, [...new Set(clientes.map((c) => c.customerId))]);
  clientes.forEach((c) => { c.emails = mails[c.customerId] || []; });
  return { situacao, batimento, clientes };
}

module.exports = async function handler(req, res) {
  if (String(req.method || "").toUpperCase() !== "POST") return responder(res, 405, { error: "Use POST." });
  let corpo;
  try { corpo = await lerCorpo(req); } catch (e) { return responder(res, 400, { error: e.message }); }
  try {
    if (corpo.apenasBatimento) return responder(res, 200, { batimento: await situacaoBatimento() });
    const r = await listarPublico(corpo);
    return responder(res, 200, r);
  } catch (e) {
    return responder(res, 502, { error: String((e && e.message) || e).slice(0, 240) });
  }
};

module.exports.listarPublico = listarPublico;
module.exports.situacaoBatimento = situacaoBatimento;
module.exports.classe = classe;
