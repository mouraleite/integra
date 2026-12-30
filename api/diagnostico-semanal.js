/* Diagnóstico semanal da cobrança por e-mail (11/12/2026).
   Toda segunda, depois do batimento das 7h (cron "20 10 * * 1" = 07:20 em Brasília), cada operador de cobrança
   interna recebe no e-mail do cadastro:
     - o corpo com o resumo (resultado, placar, pendências e por onde começar), com ícones;
     - o PDF com as 4 páginas do diagnóstico (js/cobranca/diagnostico-operador.js, o mesmo do botão da home),
   com cópia para o supervisor (gestor_email do cadastro).
   Até config.soSupervisorAte (padrão 14/12/2026) vai só para o supervisor, para ele ver como está vindo.

   Função própria da Vercel (fora do api/gateway.js) porque leva o Chromium para gerar o PDF.
   Rotas:
     GET /api/diagnostico-semanal               rotina (CRON_SECRET). force=1 reenvia no mesmo dia.
     POST /api/diagnostico-semanal?modo=teste   login do Integra, só administrador. body/query op=<e-mail do operador>:
                                                manda só para quem pediu (sem cópia) e não conta como o envio da semana.
   Configuração: configuracoes, chave "config/diagnostico_semanal" { ativo, soSupervisorAte, soSupervisor, ccExtra,
   ultimoEnvio, ultimoErro }. Sem o documento, vale ativo = true. */
const { supabaseAdmin } = require("../lib/supabase-admin");
const { conferirAcesso } = require("../lib/integra-auth");

const CHAVE = "config/diagnostico_semanal";
const SO_SUPERVISOR_ATE = "2026-12-14";
const FONTES = [
  "https://raw.githubusercontent.com/notofonts/notofonts.github.io/main/fonts/NotoSans/hinted/ttf/NotoSans-Regular.ttf",
  "https://raw.githubusercontent.com/notofonts/notofonts.github.io/main/fonts/NotoSans/hinted/ttf/NotoSans-Bold.ttf",
];

const hojeSP = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const brData = (iso) => String(iso || "").slice(0, 10).split("-").reverse().join("/");
const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fold = (s) => String(s || "").toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const mailOk = (s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(s || "").trim());

function cronAutorizado(req) {
  const secret = process.env.CRON_SECRET || process.env.WARMUP_SECRET;
  if (!secret) return false;
  const auth = String((req.headers && req.headers.authorization) || "");
  const q = req.query && (req.query.secret || req.query.token);
  return auth === "Bearer " + secret || String(q || "") === secret;
}

async function lerCorpo(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") { try { return JSON.parse(req.body); } catch (e) { return {}; } }
  return {};
}

// ---------------------------------------------------------------------------------------------
// Configuração e destinatários
async function lerConfig(sb) {
  const r = await sb.from("configuracoes").select("valor").eq("chave", CHAVE).maybeSingle();
  return (r && r.data && r.data.valor) || {};
}
async function gravarConfig(sb, patch) {
  const atual = await lerConfig(sb).catch(() => ({}));
  await sb.from("configuracoes").upsert({ chave: CHAVE, valor: Object.assign({}, atual, patch) }, { onConflict: "chave" });
}

/** Operadores de cobrança interna ativos (mesmo critério de HomeDashboard.isInternoCobrancaUser). */
async function operadoresInternos(sb) {
  const r = await sb.from("usuarios").select("nome, email, login_email, perfil, status, sienge_user, gestor_email, extra").limit(2000);
  if (r.error) throw new Error("Usuários: " + r.error.message);
  return (r.data || []).filter((u) => {
    const perfil = fold(u.perfil);
    if (fold(u.status) !== "ATIVO") return false;
    if (perfil.indexOf("OPERADOR") < 0 || /BACK OFFICE|TERCEIRIZ|ADVOGAD/.test(perfil)) return false;
    const tipo = String((u.extra && u.extra.operator_type) || "").toLowerCase();
    return tipo ? tipo === "interno" : perfil.indexOf("COBRAN") >= 0;
  }).map((u) => ({
    name: u.nome,
    email: String(u.email || u.login_email || "").trim().toLowerCase(),
    sienge_user: u.sienge_user || "",
    gestor: String(u.gestor_email || "").trim().toLowerCase(),
  }));
}

// ---------------------------------------------------------------------------------------------
// PDF (Chromium da Vercel; local: DIAG_CHROME_PATH aponta para um Chrome instalado)
let navegador = null;
async function abrirNavegador() {
  if (navegador) return navegador;
  // 30/12/2026: puppeteer-core e @sparticuz/chromium são ESM nas versões atuais: require() dá ERR_REQUIRE_ESM
  // (o mesmo erro do Sprint). Caminhos literais para o empacotador da Vercel incluir os módulos.
  const padrao = (m) => (m && m.default) || m;
  const puppeteer = padrao(await import("puppeteer-core"));
  if (process.env.DIAG_CHROME_PATH) {
    navegador = await puppeteer.launch({ executablePath: process.env.DIAG_CHROME_PATH, headless: true, args: ["--no-sandbox"] });
    return navegador;
  }
  const chromium = padrao(await import("@sparticuz/chromium"));
  for (const f of FONTES) { try { await chromium.font(f); } catch (e) { console.warn("[diagnostico-semanal] fonte", e && e.message); } }
  navegador = await puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: true, defaultViewport: { width: 1240, height: 1754 } });
  return navegador;
}
async function fecharNavegador() {
  if (!navegador) return;
  try { await navegador.close(); } catch (e) {}
  navegador = null;
}
async function htmlParaPdf(html) {
  const b = await abrirNavegador();
  const page = await b.newPage();
  try {
    // Noto Sans primeiro: o Chromium da Vercel não tem Segoe UI nem Arial.
    const comFonte = html.replace("font-family:Segoe UI,Arial,sans-serif", "font-family:Segoe UI,Arial,'Noto Sans',sans-serif");
    await page.setContent(comFonte, { waitUntil: "load" });
    const pdf = await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true });
    return Buffer.from(pdf);
  } finally {
    await page.close().catch(() => {});
  }
}

// ---------------------------------------------------------------------------------------------
// Corpo do e-mail (tabelas e estilo em linha: Outlook não lê CSS de cabeçalho)
const COR_TOM = { bom: ["#e8f5ee", "#106b3d", "🟢"], atencao: ["#fef3c7", "#92400e", "🟡"], ruim: ["#fde8e6", "#b42318", "🔴"] };

function emailHtml(rs, o) {
  o = o || {};
  const nome1 = String(rs.nomeOp || "").split(" ")[0];
  const aviso = o.previa
    ? `<tr><td style="padding:10px 22px;background:#fff7e6;color:#92400e;font-size:12.5px;border-bottom:1px solid #f3dfb5;">👀 <b>Prévia para o supervisor.</b> A partir da próxima semana, ${esc(nome1)} recebe este e-mail com você em cópia.</td></tr>`
    : o.teste ? `<tr><td style="padding:10px 22px;background:#eef2ff;color:#3730a3;font-size:12.5px;">🧪 <b>Teste:</b> enviado só para você.</td></tr>` : "";
  const numeros = rs.numeros.map((n) => `<td width="33%" valign="top" style="padding:12px 10px;background:#f6f7f6;border-radius:10px;">
      <div style="font-size:20px;">${n.ico}</div><div style="font-size:20px;font-weight:800;color:#191919;margin-top:2px;">${esc(n.valor)}</div>
      <div style="font-size:12px;color:#475569;margin-top:2px;line-height:1.35;">${esc(n.texto)}</div></td>`).join('<td width="8"></td>');
  const placar = rs.placar.map((p) => {
    const c = COR_TOM[p.tom] || COR_TOM.atencao;
    return `<tr><td style="padding:9px 12px;border-bottom:1px solid #eef0ef;font-size:13px;">${c[2]}&nbsp; ${p.ico} <b>${esc(p.titulo)}</b><div style="font-size:11.5px;color:#64748b;padding-left:44px;">${esc(p.texto)}</div></td>
      <td align="right" style="padding:9px 12px;border-bottom:1px solid #eef0ef;"><span style="display:inline-block;padding:3px 10px;border-radius:999px;background:${c[0]};color:${c[1]};font-weight:800;font-size:13px;">${esc(p.valor)}</span></td></tr>`;
  }).join("");
  const pend = rs.pendencias.map((p) => `<tr><td style="padding:8px 12px;border-bottom:1px solid #eef0ef;font-size:13px;">${p.ico}&nbsp; ${esc(p.texto)}${p.n && p.graves ? `<div style="font-size:11.5px;color:#b42318;padding-left:28px;">${p.graves} ${esc(p.grave)}</div>` : ""}</td>
      <td align="right" style="padding:8px 12px;border-bottom:1px solid #eef0ef;font-size:18px;font-weight:800;color:${p.n ? (p.graves ? "#b42318" : "#b45309") : "#106b3d"};">${p.n ? p.n : "✓"}</td></tr>`).join("");
  const acoes = rs.acoes.length
    ? rs.acoes.map((a, i) => `<tr><td valign="top" style="padding:5px 0;width:26px;"><span style="display:inline-block;width:20px;height:20px;line-height:20px;text-align:center;border-radius:50%;background:#1b8253;color:#fff;font-size:11px;font-weight:800;">${i + 1}</span></td><td style="padding:5px 0;font-size:13px;color:#1c2e24;">${esc(a)}</td></tr>`).join("")
    : `<tr><td style="font-size:13px;color:#106b3d;">✅ Tudo em dia. Mantenha o ritmo da semana passada.</td></tr>`;
  return `<!DOCTYPE html><html lang="pt-BR"><body style="margin:0;padding:0;background:#eef1ef;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1ef;padding:18px 0;"><tr><td align="center">
<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="width:640px;max-width:100%;background:#ffffff;border-radius:12px;overflow:hidden;font-family:Segoe UI,Arial,sans-serif;color:#191919;">
  <tr><td style="background:#105436;padding:18px 22px;color:#ffffff;">
    <div style="font-size:12px;opacity:.85;letter-spacing:.04em;text-transform:uppercase;">📊 Diagnóstico da semana · Cobrança</div>
    <div style="font-size:22px;font-weight:800;margin-top:4px;">${esc(rs.nomeOp)}</div>
    <div style="font-size:12.5px;opacity:.9;margin-top:2px;">Últimos 30 dias · ${esc(rs.periodo)}</div>
  </td></tr>
  ${aviso}
  <tr><td style="padding:18px 22px 6px;font-size:14px;">Bom dia, ${esc(nome1)}! 👋 Aqui está o resumo da sua carteira. O diagnóstico completo, com os clientes de cada grupo, está no PDF anexo.</td></tr>
  <tr><td style="padding:10px 22px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${numeros}</tr></table></td></tr>
  <tr><td style="padding:12px 22px 4px;font-size:15px;font-weight:800;color:#105436;">🧭 Como você está</td></tr>
  <tr><td style="padding:0 22px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e5e8e6;border-radius:10px;">${placar}</table></td></tr>
  <tr><td style="padding:16px 22px 4px;font-size:15px;font-weight:800;color:#b42318;">📌 O que ficou pendente${rs.totalPendencias ? ` <span style="font-size:12px;font-weight:600;color:#64748b;">(${rs.totalPendencias} ${rs.totalPendencias === 1 ? "item" : "itens"})</span>` : ""}</td></tr>
  <tr><td style="padding:0 22px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e5e8e6;border-radius:10px;">${pend}</table></td></tr>
  <tr><td style="padding:16px 22px 4px;font-size:15px;font-weight:800;color:#105436;">🚀 Por onde começar esta semana</td></tr>
  <tr><td style="padding:0 22px 6px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f5;border-left:4px solid #1b8253;border-radius:8px;padding:8px 12px;">${acoes}</table></td></tr>
  <tr><td style="padding:14px 22px 20px;font-size:11.5px;color:#64748b;border-top:1px solid #eef0ef;">📎 O PDF anexo traz as 4 páginas: seu resultado, o que fazer, o que ficou pendente e os clientes para olhar.<br>Envio automático do Integra toda segunda-feira, depois do batimento das 7h · Moura Leite.</td></tr>
</table></td></tr></table></body></html>`;
}

// ---------------------------------------------------------------------------------------------
async function enviar(msg) {
  const { sendMail } = require("../lib/graph-mail");
  await sendMail(msg);
}

/** Monta e envia o diagnóstico de um operador. modo: "normal" | "previa" | "teste". */
async function processarOperador(env, op, hoje, modo, extra) {
  const Diag = require("../js/cobranca/diagnostico-operador.js");
  const g = await Diag.gerar(op, { env, hoje, paraPdf: true });
  const pdf = await htmlParaPdf(g.html);
  let para;
  let cc = [];
  if (modo === "teste") para = [extra.teste];
  else if (modo === "previa") para = [op.gestor].concat(extra.ccExtra || []).filter(mailOk);
  else {
    para = [op.email].filter(mailOk);
    cc = [op.gestor].concat(extra.ccExtra || []).filter(mailOk).filter((e) => para.indexOf(e) < 0);
  }
  para = Array.from(new Set(para));
  cc = Array.from(new Set(cc));
  if (!para.length) throw new Error("sem e-mail de destino (" + (modo === "previa" ? "gestor" : "operador") + " no cadastro)");
  const prefixo = modo === "previa" ? "[Prévia] " : modo === "teste" ? "[Teste] " : "";
  await enviar({
    to: para.join(","),
    cc: cc.join(","),
    subject: prefixo + "📊 Diagnóstico da semana · " + g.nomeOp + " · " + brData(hoje),
    html: emailHtml(g.resumo, { previa: modo === "previa", teste: modo === "teste" }),
    attachments: [{ name: "Diagnóstico de cobrança - " + g.nomeOp + " - " + brData(hoje).replace(/\//g, ".") + ".pdf", contentType: "application/pdf", contentBytes: pdf.toString("base64") }],
  });
  return { operador: g.nomeOp, para, cc, pendencias: g.pend.total };
}

async function rodar(o) {
  const sb = supabaseAdmin();
  const { dados } = require("../lib/dados-servidor");
  const env = dados();
  const hoje = o.hoje || hojeSP();
  const cfg = await lerConfig(sb).catch(() => ({}));
  if (!o.teste) {
    if (cfg.ativo === false && !o.force) return { pulou: "desligado" };
    if (!o.force && cfg.ultimoEnvio && cfg.ultimoEnvio.data === hoje) return { pulou: "já enviado hoje" };
  }
  let ops = await operadoresInternos(sb);
  if (o.op) ops = ops.filter((u) => u.email === String(o.op).toLowerCase());
  if (!ops.length) return { pulou: "nenhum operador de cobrança interna" + (o.op ? " com esse e-mail" : "") };
  const ate = String(cfg.soSupervisorAte || SO_SUPERVISOR_ATE);
  const modo = o.teste ? "teste" : (cfg.soSupervisor || hoje <= ate) ? "previa" : "normal";
  const extra = { teste: o.teste, ccExtra: Array.isArray(cfg.ccExtra) ? cfg.ccExtra : [] };
  const itens = [];
  try {
    for (const op of ops) {
      try { itens.push(Object.assign({ ok: true }, await processarOperador(env, op, hoje, modo, extra))); }
      catch (e) { itens.push({ ok: false, operador: op.name, erro: String((e && e.message) || e).slice(0, 300) }); }
    }
  } finally {
    await fecharNavegador();
  }
  const erros = itens.filter((i) => !i.ok);
  if (!o.teste) {
    await gravarConfig(sb, {
      ultimoEnvio: { data: hoje, em: new Date().toISOString(), modo, itens: itens.map((i) => ({ operador: i.operador, ok: i.ok, para: i.para || [], cc: i.cc || [] })) },
      ultimoErro: erros.length ? hoje + ": " + erros.map((e) => e.operador + " (" + e.erro + ")").join("; ") : "",
    }).catch((e) => console.error("[diagnostico-semanal] gravar", e));
  }
  return { ok: !erros.length, hoje, modo, itens };
}

async function ehAdministrador(email) {
  const r = await supabaseAdmin().from("usuarios").select("perfil, status").or("email.eq." + email + ",login_email.eq." + email).limit(1);
  const u = r && r.data && r.data[0];
  return !!(u && fold(u.status) === "ATIVO" && /^ADMINISTRADOR( PRINCIPAL)?$/.test(fold(u.perfil)));
}

// 16/12/2026: Saúde das rotinas: o cron registra início e fim (lib/rotinas-saude.js).
module.exports = function (req, res) {
  const RS = require("../lib/rotinas-saude");
  return RS.ehCron(req) ? RS.rodarComRegistro("diagnostico-semanal", handler, req, res) : handler(req, res);
};
async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  const q = req.query || {};
  try {
    if (String(q.modo || "") === "teste") {
      const acesso = await conferirAcesso(req);
      const email = acesso.ok ? String(acesso.email || "").trim().toLowerCase() : "";
      if (!email) return res.status(401).json({ error: "Faça login no Integra para enviar o teste." });
      if (!(await ehAdministrador(email))) return res.status(403).json({ error: "Só o administrador envia o teste do diagnóstico." });
      const corpo = await lerCorpo(req);
      const op = String(corpo.op || q.op || "").trim().toLowerCase();
      if (!op) return res.status(400).json({ error: "Informe o e-mail do operador." });
      const r = await rodar({ teste: email, op });
      return res.status(r.pulou ? 404 : r.ok ? 200 : 500).json(r);
    }
    if (!cronAutorizado(req)) return res.status(401).json({ error: "unauthorized" });
    const force = q.force === "1" || q.force === "true";
    return res.status(200).json(await rodar({ force }));
  } catch (e) {
    console.error("[diagnostico-semanal]", e);
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
};

module.exports.config = { maxDuration: 300 };
module.exports._interno = { emailHtml, operadoresInternos, rodar, htmlParaPdf, fecharNavegador };
