/* 30/12/2026 (pedido do Israel): botão "Enviar por Teams" do Sprint Diário posta direto no chat Cobrança.
   Rota com login (ROTAS_COM_LOGIN). A tela manda o texto padrão do Sprint e o PDF gerado; o servidor guarda o PDF
   no Storage (privado), gera um link assinado de 7 dias e posta o cartão pelo webhook do Power Automate
   (TEAMS_SPRINT_WEBHOOK, só nos segredos da Vercel; nunca vai para a tela). */
const { supabaseAdmin } = require("../../lib/supabase-admin");
const core = require("../../lib/sprint-teams-core");

const LIMITE = 4 * 1024 * 1024;
function responder(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(obj));
}
function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    const partes = []; let n = 0;
    req.on("data", (c) => { n += c.length; if (n > LIMITE) { reject(new Error("PDF grande demais.")); req.destroy(); } else partes.push(c); });
    req.on("end", () => { try { const raw = Buffer.concat(partes).toString("utf8"); resolve(raw ? JSON.parse(raw) : {}); } catch (e) { reject(new Error("JSON inválido.")); } });
    req.on("error", reject);
  });
}

module.exports = async function handler(req, res, o) {
  o = o || {};
  if (req.method !== "POST") return responder(res, 405, { error: "Use POST." });
  if (!req.integraEmail) return responder(res, 401, { error: "Faça login no Integra." });
  const hook = String(process.env.TEAMS_SPRINT_WEBHOOK || "");
  if (!/^https:\/\//.test(hook)) return responder(res, 503, { error: "Envio ao Teams não configurado." });
  let corpo;
  try { corpo = await lerCorpo(req); } catch (e) { return responder(res, 400, { error: e.message }); }
  const texto = String((corpo && corpo.texto) || "").trim();
  if (!/^📊 \*Sprint Diário/.test(texto) || texto.length > 12000) return responder(res, 400, { error: "Texto do Sprint inválido." });
  try {
    let link = "";
    const pdf = String((corpo && corpo.pdf) || "");
    if (pdf) {
      const buf = Buffer.from(pdf, "base64");
      if (buf.slice(0, 4).toString() !== "%PDF") return responder(res, 400, { error: "PDF inválido." });
      const sb = o.db || supabaseAdmin();
      const agora = new Date(Date.now() - 3 * 3600e3).toISOString();
      const caminho = "sprint/" + agora.slice(0, 10) + "/sprint-" + agora.slice(11, 19).replace(/:/g, "") + ".pdf";
      const up = await sb.storage.from("arquivos").upload(caminho, buf, { contentType: "application/pdf", upsert: true });
      if (up.error) throw new Error(up.error.message);
      const s = await sb.storage.from("arquivos").createSignedUrl(caminho, 7 * 24 * 3600);
      if (s.error) throw new Error(s.error.message);
      link = s.data && s.data.signedUrl || "";
    }
    const r = await (o.fetch || fetch)(hook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(core.corpoWebhook(texto, link)), signal: AbortSignal.timeout(20000) });
    if (!r.ok && r.status !== 202) return responder(res, 502, { error: "O Teams recusou a mensagem (" + r.status + ")." });
    console.log("[sprint-teams] enviado por " + req.integraEmail + (link ? " com PDF" : " sem PDF"));
    return responder(res, 200, { ok: true, comPdf: !!link });
  } catch (e) {
    console.error("[sprint-teams] " + (e && e.message));
    return responder(res, 500, { error: "Não consegui enviar ao Teams." });
  }
};
