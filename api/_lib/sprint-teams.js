/* 30/12/2026 (pedido do Israel): botão "Enviar por Teams" do Sprint Diário posta direto no chat Cobrança.
   Rota com login (ROTAS_COM_LOGIN). A tela manda o texto padrão do Sprint e o PDF gerado; o servidor guarda o PDF
   no Storage (privado), gera um link assinado de 7 dias e posta o cartão pelo webhook do Power Automate
   (TEAMS_SPRINT_WEBHOOK, só nos segredos da Vercel; nunca vai para a tela). */
const { supabaseAdmin } = require("../../lib/supabase-admin");
const core = require("../../lib/sprint-teams-core");

const LIMITE = 4 * 1024 * 1024;
const ULT = "cobranca/sprint_teams_ultimo";
const CFG = "cobranca/sprint_teams_config";
const cal = require("../../lib/br-calendar");
async function lerCfg(sb, chave) {
  const r = await sb.from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  return (r.data && r.data.valor) || null;
}
async function gravarCfg(sb, chave, valor) {
  const r = await sb.from("configuracoes").upsert({ chave, valor, atualizado_em: new Date().toISOString(), atualizado_por: "sprint-teams" }, { onConflict: "chave" });
  if (r.error) throw new Error(r.error.message);
}
async function postar(hook, corpo, f) {
  const r = await (f || fetch)(hook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(20000) });
  return r.ok || r.status === 202 ? null : r.status;
}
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

/* Guarda o PDF (link de 7 dias), posta o cartão e marca o envio do dia. Usado pelo botão e pelo servidor (sprint-servidor). */
async function publicar(o) {
  const sb = o.sb;
  const hoje = cal.todayIsoSP(new Date());
  let link = "";
  if (o.pdf) {
    const agora = new Date(Date.now() - 3 * 3600e3).toISOString();
    const caminho = "sprint/" + agora.slice(0, 10) + "/" + (o.prefixo || "sprint") + "-" + agora.slice(11, 19).replace(/:/g, "") + ".pdf";
    const up = await sb.storage.from("arquivos").upload(caminho, o.pdf, { contentType: "application/pdf", upsert: true });
    if (up.error) throw new Error(up.error.message);
    const s = await sb.storage.from("arquivos").createSignedUrl(caminho, 7 * 24 * 3600);
    if (s.error) throw new Error(s.error.message);
    link = (s.data && s.data.signedUrl) || "";
  }
  const st = await postar(o.hook, core.corpoWebhook(o.texto, link, o.rotulo), o.fetch);
  if (st) return { recusado: st };
  if (o.marcar !== false) {
    try { await gravarCfg(sb, ULT, { dia: hoje, quando: new Date().toISOString(), por: o.por, auto: !!o.auto, comPdf: !!link, servidor: !!o.servidor }); } catch (e) { console.warn("[sprint-teams] estado", e && e.message); }
  }
  console.log("[sprint-teams] enviado por " + o.por + (o.auto ? " (automático)" : "") + (link ? " com PDF" : " sem PDF"));
  return { ok: true, comPdf: !!link, link };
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
  const auto = !!(corpo && corpo.auto);
  try {
    const sb = o.db || supabaseAdmin();
    const hoje = cal.todayIsoSP(new Date());
    if (auto) {
      // Envio automático (depois do relatório da Webro): pode ser desligado e sai uma vez por dia.
      const cfg = await lerCfg(sb, CFG);
      if (cfg && cfg.auto === false) return responder(res, 200, { ok: false, erro: "envio-desligado" });
      const ult = await lerCfg(sb, ULT);
      if (ult && ult.dia === hoje) return responder(res, 200, { ok: false, jaEnviado: true });
    }
    const pdf = String((corpo && corpo.pdf) || "");
    const buf = pdf ? Buffer.from(pdf, "base64") : null;
    if (buf && buf.slice(0, 4).toString() !== "%PDF") return responder(res, 400, { error: "PDF inválido." });
    const r = await publicar({ sb, hook, texto, pdf: buf, por: req.integraEmail, auto, fetch: o.fetch });
    if (r.recusado) return responder(res, 502, { error: "O Teams recusou a mensagem (" + r.recusado + ")." });
    return responder(res, 200, { ok: true, comPdf: r.comPdf });
  } catch (e) {
    console.error("[sprint-teams] " + (e && e.message));
    return responder(res, 500, { error: "Não consegui enviar ao Teams." });
  }
};

/** Aviso das 9h no chat Cobrança quando o relatório da Webro de hoje ainda não subiu (chamado pela rotina da Webro). */
module.exports.avisoSemWebro = async function avisoSemWebro(o) {
  o = o || {};
  const hook = String(process.env.TEAMS_SPRINT_WEBHOOK || "");
  if (!/^https:\/\//.test(hook)) return { pulado: "webhook não configurado" };
  const sb = o.db || supabaseAdmin();
  const agora = o.agora || new Date();
  const hoje = cal.todayIsoSP(agora);
  const horaSP = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }).format(agora));
  const cfg = await lerCfg(sb, CFG);
  if (cfg && cfg.aviso9h === false) return { pulado: "aviso desligado" };
  const rel = await lerCfg(sb, "config/webro_relatorio_detalhado");
  const ult = await lerCfg(sb, ULT);
  const av = await lerCfg(sb, "cobranca/sprint_teams_aviso");
  const ok = core.deveAvisarWebro({ diaUtil: cal.isBusinessDaySP(agora), horaSP, diaRelatorio: rel && rel.quando ? cal.todayIsoSP(new Date(rel.quando)) : "", hoje,
    avisadoEm: av && av.dia, sprintEm: ult && ult.dia });
  if (!ok) return { pulado: "sem aviso agora" };
  const st = await postar(hook, core.corpoWebhook(core.textoAvisoWebro(hoje.split("-").reverse().join("/")), ""), o.fetch);
  if (st) throw new Error("Teams recusou o aviso (" + st + ")");
  await gravarCfg(sb, "cobranca/sprint_teams_aviso", { dia: hoje, quando: new Date().toISOString() });
  return { avisado: true };
};

module.exports.publicar = publicar;
module.exports.lerCfg = lerCfg;
module.exports.gravarCfg = gravarCfg;
module.exports.postar = postar;
module.exports.ULT = ULT;
module.exports.CFG = CFG;
