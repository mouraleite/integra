/* Pedido de liberação de modalidade de acordo (renegociação): e-mail ao gestor imediato de quem pediu (02/12/2026).
   A tela manda só o id do pedido. O servidor lê o pedido em reneg_liberacao (service role), pega o gestor gravado
   nele (do cadastro de usuário de quem pediu), manda o resumo e marca o envio para não repetir.
   Rota com login (ROTAS_COM_LOGIN). Só envia para e-mail da Moura Leite. */
const { graphMailConfigured, sendMail } = require("../../lib/graph-mail");
const { supabaseAdmin } = require("../../lib/supabase-admin");

const EMAIL_EMPRESA = /^[^\s@]+@mouraleite\.com(\.br)?$/i;
const SITE = "https://integra-mouraleite.vercel.app/";

function responder(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(obj));
}

function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
      if (raw.length > 16 * 1024) reject(new Error("Pedido grande demais."));
    });
    req.on("end", () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { reject(new Error("JSON inválido.")); }
    });
    req.on("error", reject);
  });
}

const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return responder(res, 405, { error: "Use POST." });
  if (!req.integraEmail) return responder(res, 401, { error: "Faça login no Integra." });
  if (!graphMailConfigured()) return responder(res, 503, { error: "Envio de e-mail não configurado." });
  let corpo;
  try { corpo = await lerCorpo(req); } catch (e) { return responder(res, 400, { error: e.message }); }
  const id = String((corpo && corpo.id) || "").trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return responder(res, 400, { error: "Pedido inválido." });
  try {
    const sb = supabaseAdmin();
    const { data: p, error } = await sb.from("reneg_liberacao").select("*").eq("id", id).maybeSingle();
    if (error) throw error;
    if (!p) return responder(res, 404, { error: "Pedido não encontrado." });
    const extra = (p.extra && typeof p.extra === "object") ? p.extra : {};
    if (p.status !== "pendente") return responder(res, 200, { ok: false, pulou: "Pedido já decidido." });
    if (extra.emailGestorEm) return responder(res, 200, { ok: true, jaEnviado: true });
    const para = String(extra.gestorEmail || "").trim().toLowerCase();
    if (!EMAIL_EMPRESA.test(para)) return responder(res, 200, { ok: false, pulou: "Quem pediu não tem gestor com e-mail da Moura Leite no cadastro." });
    const g = (k, k2) => (p[k] != null ? p[k] : extra[k2 || k]);
    const linha = (rot, val) => `<tr><td style="padding:4px 14px 4px 0;color:#64748b;vertical-align:top;">${rot}</td><td style="padding:4px 0;">${val}</td></tr>`;
    const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1c2e24;line-height:1.5;">
      <p>Olá${extra.gestorNome ? ", " + esc(extra.gestorNome) : ""}.</p>
      <p><b>${esc(p.operador || "Um operador")}</b> pediu a liberação de <b>${esc(g("modalidade_nome", "modalidadeNome") || p.modalidade)}</b> para um acordo.</p>
      <table style="border-collapse:collapse;margin:8px 0;">
        ${linha("Cliente", "<b>" + esc(p.cliente) + "</b>")}
        ${linha("Título", esc(p.titulo) + (p.unidade ? " · " + esc(p.unidade) : ""))}
        ${linha("Já pagou", brl(g("pago")) + (g("pct_pago", "pctPago") != null ? " (" + esc(g("pct_pago", "pctPago")) + "% do contrato)" : ""))}
        ${linha("Vencidas", esc(g("vencidas_qtd", "vencidasQtd") || 0) + " · " + brl(g("vencidas_valor", "vencidasValor")))}
        ${linha("PMP", esc(p.pmp || 0) + " dias")}
        ${linha("Acordos já feitos", esc(p.acordos || 0))}
        ${linha("Construção", esc(p.construcao || "—"))}
      </table>
      <p style="background:#f7faf8;border-left:4px solid #105436;padding:8px 12px;margin:8px 0;"><b>Justificativa:</b> ${esc(p.justificativa || "")}</p>
      <p>Para liberar ou recusar, abra o Integra: o pedido aparece no botão <b>liberação de acordo</b>.</p>
      <p><a href="${SITE}" style="color:#105436;font-weight:bold;">Abrir o Integra</a></p>
      <p style="color:#64748b;font-size:12px;margin-top:16px;">Aviso automático do Integra · Moura Leite.</p></div>`;
    await sendMail({ to: para, subject: "Liberação de acordo: " + (p.cliente || "") + " · título " + (p.titulo || ""), html });
    await sb.from("reneg_liberacao").update({ extra: Object.assign({}, extra, { emailGestorEm: new Date().toISOString(), emailGestorPara: para }) }).eq("id", id);
    return responder(res, 200, { ok: true, para });
  } catch (e) {
    console.error("[reneg-liberacao-email]", e);
    return responder(res, 500, { error: String((e && e.message) || e).slice(0, 300) });
  }
};
