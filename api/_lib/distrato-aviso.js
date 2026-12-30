/* 30/12/2026 (pedido do Israel): aviso interno de distrato por cláusula suspensiva. Rota com login.
   - acao "enviar": chamada pela tela logo depois da suspensão efetivada. Posta no grupo "Comunicação Distratos" do
     Teams (webhook do Power Automate em TEAMS_DISTRATOS_WEBHOOK, só nos segredos da Vercel) e manda o e-mail para o
     time comercial, o financeiro e os usuários com perfil SDR. Uma vez por título.
   - acao "estado": situação do aviso para a Central de comunicados (Eventos e avulsos).
   - acao "config": liga/desliga (só administrador).
   Config em configuracoes "comunicados/distrato_aviso_config" { ligado, emails }; envios em
   "comunicados/distrato_aviso_enviados/<título>". */
const core = require("../../lib/aviso-distrato-core");
const teamsCore = require("../../lib/sprint-teams-core");
const { lerCfg, gravarCfg, postar } = require("./sprint-teams");
const { cadastrosAtivos, ehPerfilAdmin } = require("../../lib/integra-auth");

const CFG = "comunicados/distrato_aviso_config";
const ENV = "comunicados/distrato_aviso_enviados/";

function responder(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(obj));
}
function lerCorpo(req) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    const partes = []; let n = 0;
    req.on("data", (c) => { n += c.length; if (n > 64 * 1024) { reject(new Error("Pedido grande demais.")); req.destroy(); } else partes.push(c); });
    req.on("end", () => { try { const raw = Buffer.concat(partes).toString("utf8"); resolve(raw ? JSON.parse(raw) : {}); } catch (e) { reject(new Error("JSON inválido.")); } });
    req.on("error", reject);
  });
}
async function usuariosAtivos(sb) {
  const r = await sb.from("usuarios").select("email, login_email, status, perfil").limit(5000);
  if (r.error) throw new Error(r.error.message);
  return r.data || [];
}

/** Envia o aviso. o = { sb, dados, por, agora, fetch, sendMail }. */
async function enviar(o) {
  const sb = o.sb;
  const d = core.normalizar(o.dados);
  if (!core.valido(d)) return { ok: false, erro: "Dados do distrato incompletos (título, unidade, cliente e empreendimento)." };
  const cfg = (await lerCfg(sb, CFG)) || {};
  if (cfg.ligado === false) return { ok: false, erro: "desligado", desligado: true };
  const chave = ENV + d.titulo;
  const ja = await lerCfg(sb, chave);
  if (ja && ja.emailEm && (ja.teamsEm || ja.semTeams)) return { ok: true, jaEnviado: true };
  const agora = o.agora || new Date();
  const reg = Object.assign({ titulo: d.titulo, unidade: d.unidade, empreendimentoId: d.empreendimentoId, motivo: d.motivo, por: o.por || "", em: new Date().toISOString() }, ja || {});
  // Guarda os dados do aviso para poder reenviar o Teams depois (ex.: webhook recusado).
  reg.cliente = reg.cliente || d.cliente; reg.empreendimento = reg.empreendimento || d.empreendimento;
  // Teams
  const hook = String(process.env.TEAMS_DISTRATOS_WEBHOOK || "");
  if (!reg.teamsEm) {
    if (/^https:\/\//.test(hook)) {
      const st = await postar(hook, teamsCore.corpoWebhook(core.textoTeams(d, agora, cfg), ""), o.fetch);
      if (st) reg.teamsErro = "O Teams recusou (" + st + ")"; else { reg.teamsEm = new Date().toISOString(); delete reg.teamsErro; }
    } else { reg.semTeams = true; reg.teamsErro = "Webhook do grupo Comunicação Distratos ainda não configurado."; }
  }
  // E-mail
  if (!reg.emailEm) {
    const para = core.destinatarios(cfg.emails, await usuariosAtivos(sb));
    try {
      const { sendMail } = require("../../lib/graph-mail");
      await (o.sendMail || sendMail)({ to: para.join(","), subject: core.assunto(d, cfg), html: core.htmlEmail(d, agora, cfg) });
      reg.emailEm = new Date().toISOString(); reg.emailPara = para.length; delete reg.emailErro;
    } catch (e) { reg.emailErro = String((e && e.message) || e).slice(0, 200); }
  }
  // 30/12/2026 (Israel): lote cancelado com cliente na fila de espera do SDR → aviso (pop-up) na hora para quem
  // incluiu o cliente na fila, sem esperar o estoque do Sienge voltar a "Disponível". Mesmo registro do batimento
  // (sdr_fila_alertas, um por cliente da fila e unidade), então não duplica quando o lote voltar ao estoque.
  if (!reg.sdrFilaEm && !o.semSdrFila) {
    try {
      const u = await sb.from("estoque_comercial").select("id, enterprise_id, enterprise_name, name")
        .eq("enterprise_id", String(d.empreendimentoId || "")).eq("name", d.unidade).limit(1).maybeSingle();
      if (u && u.data && u.data.id) {
        const fr = await require("./sdr-fila").cruzar(sb, [{ id: u.data.id, enterpriseId: u.data.enterprise_id, enterpriseName: u.data.enterprise_name, name: u.data.name }]);
        reg.sdrFilaEm = new Date().toISOString(); reg.sdrFilaAvisos = Number(fr && fr.alertas) || 0;
      }
    } catch (e) { console.warn("[distrato-aviso] fila SDR: " + String((e && e.message) || e).slice(0, 160)); }
  }
  await gravarCfg(sb, chave, reg);
  return { ok: !!reg.emailEm, teams: !!reg.teamsEm, teamsErro: reg.teamsErro || "", email: !!reg.emailEm, emailPara: reg.emailPara || 0, emailErro: reg.emailErro || "" };
}

/** 30/12/2026: reenvia só o Teams dos avisos dos últimos 7 dias que o Teams recusou (o e-mail não repete). */
async function reenviarTeams(o) {
  const sb = o.sb;
  const r = await sb.from("configuracoes").select("valor").like("chave", ENV + "%").gte("atualizado_em", new Date(Date.now() - 7 * 864e5).toISOString()).limit(200);
  if (r.error) throw new Error(r.error.message);
  const pend = (r.data || []).map((x) => x.valor || {}).filter((v) => !v.teamsEm && v.cliente && v.titulo);
  const out = { tentados: pend.length, enviados: 0, erros: [] };
  for (const v of pend.slice(0, 20)) {
    const x = await enviar({ sb, dados: v, por: o.por, fetch: o.fetch, sendMail: o.sendMail });
    if (x.teams) out.enviados++; else out.erros.push(v.titulo + ": " + (x.teamsErro || x.erro || "não enviado"));
  }
  return out;
}

async function estado(sb) {
  const cfg = (await lerCfg(sb, CFG)) || {};
  const para = core.destinatarios(cfg.emails, await usuariosAtivos(sb));
  const r = await sb.from("configuracoes").select("valor, atualizado_em").like("chave", ENV + "%").order("atualizado_em", { ascending: false }).limit(200);
  if (r.error) throw new Error(r.error.message);
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const lista = (r.data || []).map((x) => x.valor || {});
  const exemplo = core.normalizar({ empreendimentoId: "14100", empreendimento: "BOTUCATU - PARQUE CIDADE", unidade: "B-45", titulo: "00000", cliente: "JOSÉ DA SILVA" });
  return {
    ligado: cfg.ligado !== false,
    teamsConfigurado: /^https:\/\//.test(String(process.env.TEAMS_DISTRATOS_WEBHOOK || "")),
    fixos: (Array.isArray(cfg.emails) && cfg.emails.length ? cfg.emails : core.EMAILS_PADRAO),
    totalDestinatarios: para.length,
    hoje: lista.filter((v) => String(v.em || "").slice(0, 10) === hoje || String(v.emailEm || "").slice(0, 10) === hoje).length,
    total: lista.length,
    teamsPendentes: lista.filter((v) => !v.teamsEm && v.cliente && Date.now() - new Date(v.em || 0).getTime() < 7 * 864e5).length,
    textos: core.textos(cfg),
    padrao: core.TEXTOS_PADRAO,
    variaveis: core.VARIAVEIS,
    emailsPadrao: core.EMAILS_PADRAO,
    previaTeams: core.textoTeams(exemplo, null, cfg),
    previaAssunto: core.assunto(exemplo, cfg),
    previaHtml: core.htmlEmail(exemplo, null, cfg)
  };
}

module.exports = async function handler(req, res, o) {
  o = o || {};
  if (String(req.method || "").toUpperCase() !== "POST") return responder(res, 405, { error: "Use POST." });
  if (!req.integraEmail) return responder(res, 401, { error: "Faça login no Integra." });
  let corpo;
  try { corpo = await lerCorpo(req); } catch (e) { return responder(res, 400, { error: e.message }); }
  try {
    const { supabaseAdmin } = require("../../lib/supabase-admin");
    const sb = o.db || supabaseAdmin();
    const acao = String((corpo && corpo.acao) || "");
    if (acao === "enviar") return responder(res, 200, await enviar({ sb, dados: corpo.dados, por: req.integraEmail }));
    if (acao === "estado") return responder(res, 200, await estado(sb));
    if (acao === "reenviarTeams") {
      const cad = (await cadastrosAtivos(req.integraEmail)) || [];
      if (!cad.some((x) => ehPerfilAdmin(x.perfil))) return responder(res, 403, { error: "Só o administrador reenvia este aviso." });
      return responder(res, 200, await reenviarTeams({ sb, por: req.integraEmail }));
    }
    if (acao === "config") {
      const cad = (await cadastrosAtivos(req.integraEmail)) || [];
      if (!cad.some((x) => ehPerfilAdmin(x.perfil))) return responder(res, 403, { error: "Só o administrador muda este aviso." });
      const cfg = (await lerCfg(sb, CFG)) || {};
      if (typeof corpo.ligado === "boolean") cfg.ligado = corpo.ligado;
      // 30/12/2026: textos e destinatários fixos editáveis (vazio = volta ao padrão).
      if (corpo.textos && typeof corpo.textos === "object") {
        cfg.textos = {};
        Object.keys(core.TEXTOS_PADRAO).forEach((k) => { const v = String(corpo.textos[k] == null ? "" : corpo.textos[k]).slice(0, 3000).trim(); if (v && v !== core.TEXTOS_PADRAO[k]) cfg.textos[k] = v; });
      }
      if (Array.isArray(corpo.emails)) {
        const l = [...new Set(corpo.emails.map((e) => String(e || "").trim().toLowerCase()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)))].slice(0, 30);
        if (!l.length) return responder(res, 400, { error: "Informe ao menos um e-mail válido." });
        cfg.emails = l;
      }
      cfg.editadoPor = req.integraEmail; cfg.editadoEm = new Date().toISOString();
      await gravarCfg(sb, CFG, cfg);
      return responder(res, 200, { ok: true, ligado: cfg.ligado !== false });
    }
    return responder(res, 400, { error: "Ação desconhecida." });
  } catch (e) {
    console.error("[distrato-aviso]", e);
    return responder(res, 500, { error: String((e && e.message) || e).slice(0, 200) });
  }
};
module.exports.enviar = enviar;
module.exports.reenviarTeams = reenviarTeams;
