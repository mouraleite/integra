/* 30/12/2026 (pedido do Israel): aviso interno de distrato por cláusula suspensiva. Ao efetivar a suspensão, sai uma
   mensagem no grupo "Comunicação Distratos" do Teams e um e-mail para o time comercial, o financeiro e o perfil SDR.
   Aqui só o texto (testável, sem rede). Saudação conforme o horário de Brasília. */
"use strict";

const EMAILS_PADRAO = ["time_comercial@mouraleite.com.br", "financeiro@mouraleite.com.br"];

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
    cliente: limpo(d.cliente, 90).toUpperCase()
  };
}

function valido(d) { return !!(d.titulo && d.unidade && d.cliente && (d.empreendimento || d.empreendimentoId)); }

/** Texto do Teams (o *negrito* vira negrito no cartão). */
function textoTeams(d, agora) {
  const emp = d.empreendimento || ("Empreendimento " + d.empreendimentoId);
  return saudacao(agora) + "!\n"
    + "*Distrato realizado por cláusula suspensiva*\n\n"
    + "🏘️ " + emp + "\n"
    + "📍 " + (d.empreendimentoId ? d.empreendimentoId + " - " : "") + d.unidade + "\n"
    + "👤 " + d.cliente + "\n"
    + "📄 Título " + d.titulo + "\n\n"
    + "O lote volta ao estoque comercial depois das atualizações no sistema.";
}

function assunto(d) {
  return "Distrato realizado por cláusula suspensiva · " + (d.empreendimentoId ? d.empreendimentoId + " - " : "") + d.unidade;
}

function esc(t) { return String(t || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c])); }

/** E-mail interno (layout simples, cores da empresa). */
function htmlEmail(d, agora) {
  const linha = (rot, val) => `<tr><td style="padding:7px 14px;color:#5b6b62;font-size:13px;width:170px;border-bottom:1px solid #e6eeea;">${rot}</td><td style="padding:7px 14px;color:#1c2e24;font-size:14px;font-weight:700;border-bottom:1px solid #e6eeea;">${esc(val)}</td></tr>`;
  return `<div style="font-family:'Segoe UI',Arial,sans-serif;max-width:620px;color:#1f2937;">
<p style="font-size:15px;margin:0 0 14px;">${saudacao(agora)}!</p>
<p style="font-size:15px;line-height:1.55;margin:0 0 16px;">Comunicamos que foi realizado o <b>distrato por cláusula suspensiva</b> da unidade abaixo. Ela retorna ao estoque comercial depois das atualizações no sistema.</p>
<table role="presentation" cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:100%;border:1px solid #bfdccb;border-radius:10px;overflow:hidden;">
<tr><td colspan="2" style="background:#105436;color:#fff;font-weight:700;font-size:14px;padding:10px 14px;">Distrato por cláusula suspensiva</td></tr>
${linha("Empreendimento", (d.empreendimentoId ? d.empreendimentoId + " - " : "") + (d.empreendimento || ""))}
${linha("Unidade", d.unidade)}
${linha("Título financeiro (Sienge)", d.titulo)}
${linha("Cliente principal", d.cliente)}
</table>
<p style="font-size:14px;line-height:1.55;margin:16px 0 0;color:#374151;">A unidade passa a estar disponível para acompanhamento e novas oportunidades comerciais, observadas as validações internas.</p>
<p style="font-size:14px;margin:18px 0 0;">Atenciosamente,<br><b style="color:#105436;">Time Relacionamento com o Cliente</b><br>Moura Leite Loteamentos</p>
</div>`;
}

/** Destinatários: os fixos do cadastro + os usuários ativos com perfil SDR, sem repetir. */
function destinatarios(cfgEmails, usuarios) {
  const fixos = (Array.isArray(cfgEmails) && cfgEmails.length ? cfgEmails : EMAILS_PADRAO).map((e) => String(e || "").trim().toLowerCase()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
  const sdr = (usuarios || []).filter((u) => u && /\bSDR\b/i.test(String(u.perfil || "")) && String(u.status || "ATIVO").toUpperCase() !== "INATIVO")
    .map((u) => String(u.email || u.login_email || "").trim().toLowerCase()).filter((e) => /@/.test(e));
  return [...new Set(fixos.concat(sdr))];
}

module.exports = { EMAILS_PADRAO, saudacao, normalizar, valido, textoTeams, assunto, htmlEmail, destinatarios };
