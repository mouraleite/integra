/* Pedido de atualização de dados urbanísticos (Órion > Acompanhamento de empreendimentos), 02/12/2026.
   A tela grava o pedido como chamado da Central de Suporte (suporte_chamados, tipo "urbanistico") e manda só o id.
   O servidor lê o chamado (service role), confere que é desse tipo, de quem está logado e recente, e manda o resumo
   com o link do arquivo aos administradores do Integra (Configurações > Usuários, perfil ADMINISTRADOR, ativos,
   e-mail da Moura Leite). Marca o envio no chamado para não repetir. Rota com login (ROTAS_COM_LOGIN). */
const { graphMailConfigured, sendMail } = require("../../lib/graph-mail");
const { supabaseAdmin } = require("../../lib/supabase-admin");

const EMAIL_EMPRESA = /^[^\s@]+@mouraleite\.com(\.br)?$/i;
const SITE = "https://integra-mouraleite.vercel.app";
const JANELA_MS = 30 * 60 * 1000;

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
      if (raw.length > 4 * 1024) reject(new Error("Pedido grande demais."));
    });
    req.on("end", () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { reject(new Error("JSON inválido.")); }
    });
    req.on("error", reject);
  });
}

const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const normal = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();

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
    const { data: t, error } = await sb.from("suporte_chamados").select("*").eq("id", id).maybeSingle();
    if (error) throw error;
    if (!t || t.tipo !== "urbanistico") return responder(res, 404, { error: "Pedido não encontrado." });
    if (String(t.user_email || "").toLowerCase() !== String(req.integraEmail).toLowerCase()) return responder(res, 403, { error: "Só quem fez o pedido pode avisar os administradores." });
    const criado = Date.parse(t.created_at || t.criado_em || "");
    if (!criado || Date.now() - criado > JANELA_MS) return responder(res, 200, { ok: false, pulou: "Pedido antigo." });
    const extra = (t.extra && typeof t.extra === "object") ? t.extra : {};
    if (extra.emailAdminsEm) return responder(res, 200, { ok: true, jaEnviado: true });

    const { data: us, error: e2 } = await sb.from("usuarios").select("email, status, perfil").limit(5000);
    if (e2) throw e2;
    // 13/12/2026: e-mail de alerta só para o ADMINISTRADOR PRINCIPAL (sem nenhum ativo, todos os administradores).
    const para = require("../../lib/integra-auth").emailsAvisoAdmin((us || []).map((u) => ({ ...u, status: normal(u.status || "ATIVO") === "INATIVO" ? "INATIVO" : "ATIVO" })), "perfil")
      .filter((e) => EMAIL_EMPRESA.test(e));
    if (!para.length) return responder(res, 200, { ok: false, pulou: "Nenhum administrador com e-mail da Moura Leite." });

    const arqs = Array.isArray(t.imagens) ? t.imagens : [];
    const link = (a) => {
      const u = String((a && a.url) || "");
      const abs = /^https?:\/\//i.test(u) ? u : SITE + (u.charAt(0) === "/" ? "" : "/") + u;
      return `<a href="${esc(abs)}" style="color:#105436;font-weight:bold;">${esc((a && a.name) || "arquivo")}</a>`;
    };
    const linha = (rot, val) => `<tr><td style="padding:4px 14px 4px 0;color:#64748b;vertical-align:top;">${rot}</td><td style="padding:4px 0;">${val}</td></tr>`;
    const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1c2e24;line-height:1.5;">
      <p><b>${esc(t.user_name || t.user_email)}</b> pediu a atualização dos dados urbanísticos de uma viabilidade.</p>
      <table style="border-collapse:collapse;margin:8px 0;">
        ${linha("Viabilidade", "<b>" + esc(extra.viabilidadeNome || "") + "</b>")}
        ${linha("Código", esc(extra.viabilidadeCodigo || "—"))}
        ${linha("Cidade", esc(extra.viabilidadeCidade || "—"))}
        ${linha("Arquivo", arqs.length ? arqs.map(link).join("<br>") : "—")}
        ${linha("Observação", esc(extra.observacao || "—"))}
      </table>
      <p>O pedido está na <b>Central de Suporte</b> do Integra (tipo "Atualização de dados urbanísticos"). O arquivo abre com o login do Integra.</p>
      <p><a href="${SITE}/" style="color:#105436;font-weight:bold;">Abrir o Integra</a></p>
      <p style="color:#64748b;font-size:12px;margin-top:16px;">Aviso automático do Integra · Moura Leite.</p></div>`;
    await sendMail({ to: para.join(", "), subject: "Atualização de dados urbanísticos: " + (extra.viabilidadeNome || ""), html });
    await sb.from("suporte_chamados").update({ extra: Object.assign({}, extra, { emailAdminsEm: new Date().toISOString(), emailAdminsQtd: para.length }) }).eq("id", id);
    return responder(res, 200, { ok: true, enviados: para.length });
  } catch (e) {
    console.error("[orion-urbanistico-email]", e);
    return responder(res, 500, { error: String((e && e.message) || e).slice(0, 300) });
  }
};
