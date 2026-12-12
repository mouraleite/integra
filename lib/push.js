/* Push no celular (Web Push) para o app de gestão (vistoria-app).
   Chaves só nas variáveis da Vercel: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (e VAPID_SUBJECT, opcional).
   Inscrições na tabela public.push_inscricoes (email, endpoint, p256dh, auth, aparelho). Quando o navegador
   responde 404/410 a inscrição morreu: é apagada.

   const push = require("./push");
   push.ativo()                         -> true quando as chaves existem e a tabela responde
   push.chavePublica()                  -> a chave pública (vai para o navegador, não é segredo)
   await push.inscrever(email, sub, aparelho)
   await push.enviar(email, { titulo, corpo, url, tag })  -> { enviados, removidos } */
const { supabaseAdmin } = require("./supabase-admin");

let webpush = null;
function lib() {
  if (webpush) return webpush;
  webpush = require("web-push");
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:ti@mouraleite.com.br",
    process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  return webpush;
}

const TABELA = "push_inscricoes";
const chavePublica = () => String(process.env.VAPID_PUBLIC_KEY || "");
const ativo = () => !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
const normal = (e) => String(e || "").trim().toLowerCase();

function validarInscricao(sub) {
  const s = sub && typeof sub === "object" ? sub : null;
  const endpoint = s && typeof s.endpoint === "string" ? s.endpoint : "";
  const k = (s && s.keys) || {};
  if (!/^https:\/\/[^\s]{10,900}$/.test(endpoint)) return null;
  if (typeof k.p256dh !== "string" || typeof k.auth !== "string" || k.p256dh.length > 200 || k.auth.length > 100) return null;
  return { endpoint, p256dh: k.p256dh, auth: k.auth };
}

async function inscrever(email, sub, aparelho, db) {
  const v = validarInscricao(sub);
  const e = normal(email);
  if (!v || !e) throw Object.assign(new Error("Inscrição inválida."), { status: 400 });
  const cli = db || supabaseAdmin();
  const r = await cli.from(TABELA).upsert({
    endpoint: v.endpoint, email: e, p256dh: v.p256dh, auth: v.auth,
    aparelho: String(aparelho || "").slice(0, 160), atualizado_em: new Date().toISOString()
  }, { onConflict: "endpoint" });
  if (r.error) throw new Error(r.error.message);
  return true;
}

async function cancelar(email, endpoint, db) {
  const cli = db || supabaseAdmin();
  const r = await cli.from(TABELA).delete().eq("email", normal(email)).eq("endpoint", String(endpoint || ""));
  if (r.error) throw new Error(r.error.message);
  return true;
}

async function inscricoesDe(email, db) {
  const cli = db || supabaseAdmin();
  const r = await cli.from(TABELA).select("endpoint, p256dh, auth").eq("email", normal(email));
  if (r.error) throw new Error(r.error.message);
  return r.data || [];
}

/** Envia para todos os aparelhos do e-mail. Nunca lança: devolve a contagem (e o erro, se houver). */
async function enviar(email, msg, opcoes) {
  const o = opcoes || {};
  const out = { enviados: 0, removidos: 0, erros: 0 };
  if (!ativo() && !o.lib) return Object.assign(out, { semChaves: true });
  let subs;
  try { subs = await inscricoesDe(email, o.db); } catch (e) { return Object.assign(out, { erro: e.message }); }
  const wp = o.lib || lib();
  const corpo = JSON.stringify({
    titulo: String(msg.titulo || "Integra").slice(0, 80), corpo: String(msg.corpo || "").slice(0, 240),
    url: String(msg.url || "/vistoria-app/").slice(0, 200), tag: String(msg.tag || "").slice(0, 60)
  });
  for (const s of subs) {
    try {
      await wp.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, corpo, { TTL: 86400, urgency: "high" });
      out.enviados++;
    } catch (e) {
      if (e && (e.statusCode === 404 || e.statusCode === 410)) {
        try { await cancelar(email, s.endpoint, o.db); out.removidos++; } catch (x) { out.erros++; }
      } else out.erros++;
    }
  }
  return out;
}

module.exports = { ativo, chavePublica, inscrever, cancelar, enviar, validarInscricao, TABELA };
