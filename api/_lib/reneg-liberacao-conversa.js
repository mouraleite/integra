/* 15/12/2026: Pedido de liberação de acordo › conversa entre o gestor e o operador.
   POST { id, acao, texto } com login (ROTAS_COM_LOGIN).
   - "argumentar": o gestor (ou administrador) escreve ao operador; o pedido continua pendente, aguardando o operador.
   - "responder":  o operador que pediu responde; o pedido volta para o gestor decidir.
   - "recusar":    o gestor (ou administrador) recusa de vez, com o motivo.
   A conversa fica em reneg_liberacao.extra.conversa [{ papel, nome, email, texto, em, tipo }] e extra.aguardando.
   Quem recebe a mensagem ganha um e-mail (só e-mail da Moura Leite). */
const { graphMailConfigured, sendMail } = require("../../lib/graph-mail");
const { supabaseAdmin } = require("../../lib/supabase-admin");
const { cadastrosAtivos, ehPerfilAdmin } = require("../../lib/integra-auth");

const EMAIL_EMPRESA = /^[^\s@]+@mouraleite\.com(\.br)?$/i;
const SITE = "https://integra-mouraleite.vercel.app/";
const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function responder(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(obj));
}
function lerCorpo(req) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (c) => { raw += c; if (raw.length > 32 * 1024) reject(new Error("Pedido grande demais.")); });
    req.on("end", () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { reject(new Error("JSON inválido.")); } });
    req.on("error", reject);
  });
}

async function avisar(para, assunto, html) {
  const p = String(para || "").trim().toLowerCase();
  if (!EMAIL_EMPRESA.test(p) || !graphMailConfigured()) return "";
  try { await sendMail({ to: p, subject: assunto, html }); return p; } catch (e) { console.warn("[reneg-liberacao-conversa] e-mail", e && e.message); return ""; }
}

/* Resposta dentro da ocorrência "Pedido de liberação de acordo" (customer_notes, id reneg-lib-<pedido>-pedido).
   Fica em extra.replies, o mesmo campo das respostas das notas internas. Falha aqui não derruba a conversa. */
async function anexarNaOcorrencia(sb, p, msg) {
  try {
    if (!p.customer_id) return null;
    const notaId = "reneg-lib-" + p.id + "-pedido";
    const { data: nota, error } = await sb.from("customer_notes").select("id, extra").eq("id", notaId).eq("customer_id", String(p.customer_id)).maybeSingle();
    if (error || !nota) return null;
    const rotulo = msg.tipo === "recusar" ? "RECUSADO" + (msg.texto ? ": " : "") : (msg.tipo === "argumentar" ? "Gestor: " : "Operador: ");
    const agora = new Date(msg.em).toISOString();
    const reply = { text: rotulo + (msg.texto || ""), author: msg.nome, date: agora, tipo: msg.tipo === "responder" ? "resposta" : msg.tipo, liberacao: true };
    const extra = (nota.extra && typeof nota.extra === "object") ? nota.extra : {};
    const replies = (Array.isArray(extra.replies) ? extra.replies : []).concat([reply]);
    const { error: e2 } = await sb.from("customer_notes").update({ extra: Object.assign({}, extra, { replies }), updated_at: agora }).eq("id", notaId);
    if (e2) throw e2;
    return { notaId, customerId: String(p.customer_id), reply, updatedAt: agora };
  } catch (e) {
    console.warn("[reneg-liberacao-conversa] ocorrência", e && e.message);
    return null;
  }
}

async function handler(req, res) {
  if (req.method !== "POST") return responder(res, 405, { error: "Use POST." });
  const email = String(req.integraEmail || "").toLowerCase().trim();
  if (!email) return responder(res, 401, { error: "Faça login no Integra." });
  let corpo;
  try { corpo = await lerCorpo(req); } catch (e) { return responder(res, 400, { error: e.message }); }
  const id = String((corpo && corpo.id) || "").trim();
  const acao = String((corpo && corpo.acao) || "");
  const texto = String((corpo && corpo.texto) || "").trim().slice(0, 4000);
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return responder(res, 400, { error: "Pedido inválido." });
  if (["argumentar", "responder", "recusar"].indexOf(acao) < 0) return responder(res, 400, { error: "Ação inválida." });
  if (acao !== "recusar" && texto.length < 5) return responder(res, 400, { error: "Escreva a mensagem." });
  try {
    const sb = supabaseAdmin();
    const { data: p, error } = await sb.from("reneg_liberacao").select("*").eq("id", id).maybeSingle();
    if (error) throw error;
    if (!p) return responder(res, 404, { error: "Pedido não encontrado." });
    if (p.status !== "pendente") return responder(res, 409, { error: "Este pedido já foi decidido." });
    const extra = (p.extra && typeof p.extra === "object") ? p.extra : {};
    const cad = (await cadastrosAtivos(email)) || [];
    const admin = cad.some((x) => ehPerfilAdmin(x.perfil || x.profile_name));
    const nome = (cad[0] && (cad[0].nome || cad[0].name || cad[0].display_name)) || email;
    const gestorEmail = String(extra.gestorEmail || "").toLowerCase();
    const operadorEmail = String(extra.operadorEmail || "").toLowerCase();
    const ehGestor = admin || (gestorEmail && gestorEmail === email);
    const ehOperador = operadorEmail && operadorEmail === email;
    if (acao === "responder" ? !(ehOperador || admin) : !ehGestor) {
      return responder(res, 403, { error: acao === "responder" ? "Só quem fez o pedido responde." : "Só o gestor do pedido ou o administrador decide." });
    }
    const conversa = Array.isArray(extra.conversa) ? extra.conversa.slice(-49) : [];
    const msg = { papel: acao === "responder" ? "operador" : "gestor", nome, email, texto, em: Date.now(), tipo: acao };
    conversa.push(msg);
    const novoExtra = Object.assign({}, extra, { conversa, aguardando: acao === "argumentar" ? "operador" : (acao === "responder" ? "gestor" : "") });
    const upd = { extra: novoExtra };
    if (acao === "recusar") { upd.status = "recusada"; upd.decidido_em = new Date().toISOString(); upd.decidido_por = nome; }
    const { error: e2 } = await sb.from("reneg_liberacao").update(upd).eq("id", id).eq("status", "pendente");
    if (e2) throw e2;

    // 15/12/2026: a mensagem também entra como resposta na própria ocorrência do pedido (como nas notas internas).
    const resposta = await anexarNaOcorrencia(sb, p, msg);

    const resumo = `<b>${esc(p.cliente || "Cliente")}</b> · título ${esc(p.titulo || "—")} · ${esc(p.modalidade_nome || p.modalidade || "")}`;
    const caixa = `<p style="background:#f7faf8;border-left:4px solid #105436;padding:8px 12px;margin:8px 0;white-space:pre-wrap;">${esc(texto || "(sem motivo escrito)")}</p>`;
    const pe = `<p><a href="${SITE}" style="color:#105436;font-weight:bold;">Abrir o Integra</a></p><p style="color:#64748b;font-size:12px;margin-top:16px;">Aviso automático do Integra · Moura Leite.</p>`;
    let para = "";
    if (acao === "argumentar") {
      para = await avisar(operadorEmail, "Liberação de acordo: o gestor quer conversar · " + (p.cliente || ""),
        `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1c2e24;line-height:1.5;"><p><b>${esc(nome)}</b> escreveu sobre o seu pedido de liberação (${resumo}):</p>${caixa}<p>O pedido continua aberto. Responda no Integra, no botão <b>Resposta do gestor</b>.</p>${pe}</div>`);
    } else if (acao === "responder") {
      para = await avisar(gestorEmail, "Liberação de acordo: o operador respondeu · " + (p.cliente || ""),
        `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1c2e24;line-height:1.5;"><p><b>${esc(nome)}</b> respondeu sobre o pedido de liberação (${resumo}):</p>${caixa}<p>Para liberar ou recusar, abra o pedido no botão <b>liberação de acordo</b>.</p>${pe}</div>`);
    } else {
      para = await avisar(operadorEmail, "Liberação de acordo recusada · " + (p.cliente || ""),
        `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1c2e24;line-height:1.5;"><p><b>${esc(nome)}</b> recusou o pedido de liberação (${resumo}).</p>${caixa}${pe}</div>`);
    }
    return responder(res, 200, { ok: true, mensagem: msg, aguardando: novoExtra.aguardando, status: upd.status || "pendente", emailPara: para ? true : false, resposta });
  } catch (e) {
    console.error("[reneg-liberacao-conversa]", e);
    return responder(res, 500, { error: String((e && e.message) || e).slice(0, 300) });
  }
}
module.exports = handler;
