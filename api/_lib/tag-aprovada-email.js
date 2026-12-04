/* Aviso por e-mail ao solicitante quando a solicitação de nova TAG é aprovada (02/12/2026).
   A tela manda só o id da solicitação. O servidor lê a solicitação no banco (service role), confere que está
   Aprovada, manda o e-mail para quem pediu (só e-mail da Moura Leite) e marca o envio, para não repetir.
   Rota com login (ROTAS_COM_LOGIN): ninguém de fora escolhe destinatário nem texto. */
const { graphMailConfigured, sendMail } = require("../../lib/graph-mail");
const { supabaseAdmin } = require("../../lib/supabase-admin");

const EMAIL_EMPRESA = /^[^\s@]+@mouraleite\.com(\.br)?$/i;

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

function esc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return responder(res, 405, { error: "Use POST." });
  if (!req.integraEmail) return responder(res, 401, { error: "Faça login no Integra." });
  if (!graphMailConfigured()) return responder(res, 503, { error: "Envio de e-mail não configurado." });
  let corpo;
  try { corpo = await lerCorpo(req); } catch (e) { return responder(res, 400, { error: e.message }); }
  const id = String((corpo && corpo.id) || "").trim();
  if (!id || id.length > 128) return responder(res, 400, { error: "Solicitação inválida." });
  try {
    const sb = supabaseAdmin();
    const { data: s, error } = await sb.from("tag_solicitacoes").select("*").eq("id", id).maybeSingle();
    if (error) throw error;
    if (!s) return responder(res, 404, { error: "Solicitação não encontrada." });
    if (s.status !== "Aprovada") return responder(res, 409, { error: "A solicitação ainda não está aprovada." });
    const extra = (s.extra && typeof s.extra === "object") ? s.extra : {};
    if (extra.email_aprovacao_em) return responder(res, 200, { ok: true, jaEnviado: true });
    const para = String(s.solicitado_por_email || "").trim().toLowerCase();
    if (!EMAIL_EMPRESA.test(para)) return responder(res, 200, { ok: false, pulou: "Solicitante sem e-mail da Moura Leite." });
    const tag = s.tag_criada || s.tag_name || "";
    const destino = s.destino_final || s.type || "";
    const nome = String(s.solicitado_por_nome || "").trim();
    const primeiro = nome ? nome.split(/\s+/)[0] : "";
    const quem = s.decidido_por_nome || req.integraEmail;
    const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1c2e24;line-height:1.5;">
      <p>Olá${primeiro ? ", " + esc(primeiro.charAt(0) + primeiro.slice(1).toLowerCase()) : ""}.</p>
      <p>A TAG que você pediu foi <b>aprovada</b> e já está disponível no Integra.</p>
      <table style="border-collapse:collapse;margin:8px 0;">
        <tr><td style="padding:4px 12px 4px 0;color:#64748b;">TAG</td><td style="padding:4px 0;"><b>${esc(tag)}</b></td></tr>
        <tr><td style="padding:4px 12px 4px 0;color:#64748b;">Destino</td><td style="padding:4px 0;">${esc(destino)}</td></tr>
        <tr><td style="padding:4px 12px 4px 0;color:#64748b;">Aprovada por</td><td style="padding:4px 0;">${esc(quem)}</td></tr>
      </table>
      <p>Ela já aparece na lista de TAGs ao anexar documentos.</p>
      <p style="color:#64748b;font-size:12px;margin-top:16px;">Aviso automático do Integra · Moura Leite.</p></div>`;
    await sendMail({ to: para, subject: "TAG aprovada no Integra: " + tag, html });
    await sb.from("tag_solicitacoes").update({ extra: Object.assign({}, extra, { email_aprovacao_em: new Date().toISOString(), email_aprovacao_para: para }) }).eq("id", id);
    return responder(res, 200, { ok: true, para });
  } catch (e) {
    console.error("[tag-aprovada-email]", e);
    return responder(res, 500, { error: String((e && e.message) || e).slice(0, 300) });
  }
};
