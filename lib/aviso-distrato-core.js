/* 30/12/2026 (pedido do Israel): aviso interno de distrato por cláusula suspensiva. Ao efetivar a suspensão, sai uma
   mensagem no grupo "Comunicação Distratos" do Teams e um e-mail para o time comercial, o financeiro e o perfil SDR.
   Aqui só o texto (testável, sem rede). Saudação conforme o horário de Brasília. */
"use strict";

const EMAILS_PADRAO = ["time_comercial@mouraleite.com.br", "financeiro@mouraleite.com.br", "timerelacionamento@mouraleite.com.br"];

function saudacao(agora) {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }).format(agora || new Date()));
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}

function limpo(v, max) { return String(v == null ? "" : v).replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max || 120); }

/** Dados do aviso: { empreendimentoId, empreendimento, unidade, titulo, cliente }. */
function normalizar(d) {
  d = d || {};
  return {
    empreendimentoId: limpo(d.empreendimentoId, 12).replace(/[^\d]/g, ""),
    empreendimento: limpo(d.empreendimento, 90).toUpperCase(),
    unidade: limpo(d.unidade, 30).toUpperCase(),
    titulo: limpo(d.titulo, 20).replace(/[^\d]/g, ""),
    cliente: limpo(d.cliente, 90).toUpperCase(),
    // 30/12/2026 (Israel): "suspensao" (cláusula suspensiva) ou "nex" (cancelamento por notificação extrajudicial).
    motivo: String(d.motivo || "").toLowerCase() === "nex" ? "nex" : "suspensao"
  };
}
const MOTIVOS = { suspensao: "cláusula suspensiva", nex: "notificação extrajudicial (NEX cumprida)" };

function valido(d) { return !!(d.titulo && d.unidade && d.cliente && (d.empreendimento || d.empreendimentoId)); }

/* 30/12/2026 (Israel): textos editáveis na Central de comunicados. Variáveis: {{saudacao}}, {{empreendimento}},
   {{centro_custo}}, {{unidade}}, {{titulo}}, {{cliente}}. No Teams, *texto* vira negrito. */
const TEXTOS_PADRAO = {
  assunto: "Distrato realizado por {{motivo}} · {{centro_custo}} - {{unidade}}",
  teams: "{{saudacao}}!\n*Distrato realizado por {{motivo}}*\n\n🏘️ {{empreendimento}}\n📍 {{centro_custo}} - {{unidade}}\n👤 {{cliente}}\n📄 Título {{titulo}}",
  abertura: "Comunicamos que foi realizado o distrato por {{motivo}} da unidade abaixo.",
  fechamento: "", // 30/12/2026 (Israel): sem frase de fechamento por padrão
  assinatura: "Time Cobrança"
};
const VARIAVEIS = ["saudacao", "empreendimento", "centro_custo", "unidade", "titulo", "cliente", "motivo"];

function textos(cfg) {
  const t = (cfg && cfg.textos) || {};
  const r = {};
  Object.keys(TEXTOS_PADRAO).forEach((k) => { const v = typeof t[k] === "string" ? t[k].trim() : ""; r[k] = v || TEXTOS_PADRAO[k]; });
  return r;
}
function valores(d, agora) {
  return { saudacao: saudacao(agora), empreendimento: d.empreendimento || ("Empreendimento " + d.empreendimentoId),
    centro_custo: d.empreendimentoId || "", unidade: d.unidade, titulo: d.titulo, cliente: d.cliente,
    motivo: MOTIVOS[d.motivo] || MOTIVOS.suspensao, _nex: d.motivo === "nex" };
}
function preencher(modelo, v) {
  let m = String(modelo || "");
  // Texto editado na Central sem {{motivo}}: no cancelamento pela NEX, troca "cláusula suspensiva" pelo motivo.
  if (v._nex && !/\{\{\s*motivo\s*\}\}/.test(m)) m = m.replace(/cl[áa]usula suspensiva/gi, v.motivo);
  return m.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (x, k) => (v[k] != null && k[0] !== "_" ? String(v[k]) : ""));
}

/** Texto do Teams (o *negrito* vira negrito no cartão). */
function textoTeams(d, agora, cfg) { return preencher(textos(cfg).teams, valores(d, agora)).trim(); }

function assunto(d, cfg) { return preencher(textos(cfg).assunto, valores(d)).replace(/\s+/g, " ").trim().slice(0, 200); }

function esc(t) { return String(t || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c])); }
const paragrafos = (txt, estilo) => String(txt || "").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
  .map((p) => `<p style="${estilo}">${esc(p).replace(/\n/g, "<br>")}</p>`).join("");

/** E-mail interno (layout simples, cores da empresa). */
function htmlEmail(d, agora, cfg) {
  const t = textos(cfg), v = valores(d, agora);
  const linha = (rot, val) => `<tr><td style="padding:7px 14px;color:#5b6b62;font-size:13px;width:170px;border-bottom:1px solid #e6eeea;">${rot}</td><td style="padding:7px 14px;color:#1c2e24;font-size:14px;font-weight:700;border-bottom:1px solid #e6eeea;">${esc(val)}</td></tr>`;
  return `<div style="font-family:'Segoe UI',Arial,sans-serif;max-width:620px;color:#1f2937;">
<p style="font-size:15px;margin:0 0 14px;">${esc(v.saudacao)}!</p>
${paragrafos(preencher(t.abertura, v), "font-size:15px;line-height:1.55;margin:0 0 16px;")}
<table role="presentation" cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:100%;border:1px solid #bfdccb;border-radius:10px;overflow:hidden;">
<tr><td colspan="2" style="background:#105436;color:#fff;font-weight:700;font-size:14px;padding:10px 14px;">Distrato por ${esc(v.motivo)}</td></tr>
${linha("Empreendimento", (d.empreendimentoId ? d.empreendimentoId + " - " : "") + (d.empreendimento || ""))}
${linha("Unidade", d.unidade)}
${linha("Título financeiro (Sienge)", d.titulo)}
${linha("Cliente principal", d.cliente)}
</table>
${paragrafos(preencher(t.fechamento, v), "font-size:14px;line-height:1.55;margin:16px 0 0;color:#374151;")}
<p style="font-size:14px;margin:18px 0 0;">Atenciosamente,<br><b style="color:#105436;">${esc(preencher(t.assinatura, v)).replace(/\n/g, "<br>")}</b></p>
</div>`;
}

/** Destinatários: os fixos do cadastro + os usuários ativos com perfil SDR, sem repetir. */
function destinatarios(cfgEmails, usuarios) {
  const fixos = (Array.isArray(cfgEmails) && cfgEmails.length ? cfgEmails : EMAILS_PADRAO).map((e) => String(e || "").trim().toLowerCase()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
  const sdr = (usuarios || []).filter((u) => u && /\bSDR\b/i.test(String(u.perfil || "")) && String(u.status || "ATIVO").toUpperCase() !== "INATIVO")
    .map((u) => String(u.email || u.login_email || "").trim().toLowerCase()).filter((e) => /@/.test(e));
  return [...new Set(fixos.concat(sdr))];
}

module.exports = { MOTIVOS, EMAILS_PADRAO, TEXTOS_PADRAO, VARIAVEIS, textos, saudacao, normalizar, valido, textoTeams, assunto, htmlEmail, destinatarios };
