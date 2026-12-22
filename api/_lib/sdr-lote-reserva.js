/* 22/12/2026: SDR › reserva do lote no Integra (nada vai para o CV). Tabela sdr_lote_reservas.
   - separado: lote disponível guardado para um interessado (cliente do Sienge ou lead do CV) por um prazo;
     um só ativo por lote (índice único). Antes de gravar, confere no CV ao vivo se o lote ainda está disponível.
   - interesse: lote que pode cair (Painel do SDR › Lotes que podem cair). Quando ele volta a ficar disponível
     (CV lido a cada 30 min pela rotina do estoque; também o batimento do Sienge), vira "avisado": pop-up para quem
     reservou (depois de 2 dias sem decisão, para todo o SDR) e um e-mail para ele, uma vez só.
   POST /api/sdr-lote-reserva { acao: "criar" | "cancelar" | "seguir" | "descartar", ... }  (login + permissão da Fila)
   A leitura das reservas é feita pela tela direto na tabela (RLS: permissão sub_sdr_geral_fila_acessar). */
"use strict";
const { supabaseAdmin } = require("../../lib/supabase-admin");
const { cadastrosAtivos, adminDoPedido } = require("../../lib/integra-auth");
const Core = require("../../lib/cv-sienge-core");
const Cal = require("../../lib/br-calendar");

const PERM = "sub_sdr_geral_fila_acessar";
const DIAS_SEPARADO = 3, DIAS_DEPOIS_DE_CAIR = 15, DIAS_MAX = 90;
const txt = (v, n) => String(v == null ? "" : v).trim().slice(0, n || 200);
const somaDias = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** Prazo padrão: separado = hoje + 3 dias; interesse = data em que pode cair + 15 dias (sem data: hoje + 30). */
function prazoPadrao(tipo, hoje, dataCair) {
  if (tipo === "separado") return somaDias(hoje, DIAS_SEPARADO);
  const base = /^\d{4}-\d{2}-\d{2}$/.test(String(dataCair || "")) && dataCair >= hoje ? dataCair : somaDias(hoje, 15);
  return somaDias(base, DIAS_DEPOIS_DE_CAIR);
}
/** Puro: quais reservas de interesse ativas casam com os lotes disponíveis. disp = { [empId]: { d: [[chave, nome]] } }. */
function casarDisponiveis(reservas, disp) {
  return (reservas || []).filter((r) => {
    if (!r || r.tipo !== "interesse" || r.status !== "ativo") return false;
    const e = disp && disp[String(r.enterprise_id)];
    return !!(e && (e.d || []).some((x) => x[0] === r.unidade_chave));
  });
}

async function pode(req, email, sb) {
  if (await adminDoPedido(req, email).catch(() => false)) return true;
  const cad = await cadastrosAtivos(email).catch(() => []);
  const perfis = [...new Set((cad || []).map((x) => String(x.perfil || x.profile_name || "").trim()).filter(Boolean))];
  if (!perfis.length) return false;
  const r = await sb.from("perfis").select("permissoes").in("nome", perfis);
  if (r.error) throw new Error(r.error.message);
  return (r.data || []).some((p) => p && p.permissoes && p.permissoes[PERM] === true);
}
function lerBody(req) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  return new Promise((ok) => { let s = ""; req.on("data", (c) => { s += c; if (s.length > 2e5) req.destroy(); }); req.on("end", () => { try { ok(JSON.parse(s || "{}")); } catch (e) { ok({}); } }); req.on("error", () => ok({})); });
}
const nomeOperador = (cad, email) => { const c = (cad || [])[0] || {}; return txt(c.nome || c.name || c.display_name || email.split("@")[0], 120); };

async function criar(sb, b, email, nome) {
  const tipo = b.tipo === "separado" ? "separado" : b.tipo === "interesse" ? "interesse" : "";
  const emp = txt(b.enterprise_id, 20), unidade = txt(b.unidade, 60);
  const it = b.interessado_tipo === "cv" ? "cv" : b.interessado_tipo === "sienge" ? "sienge" : "";
  const iid = txt(b.interessado_id, 40).replace(/^CV-/, "");
  if (!tipo || !emp || !unidade || !it || !iid) { const e = new Error("Faltam dados: lote, tipo e interessado."); e.status = 400; throw e; }
  const chave = Core.chaveUnidade(unidade);
  const hoje = Cal.todayIsoSP(new Date());
  let ate = /^\d{4}-\d{2}-\d{2}$/.test(String(b.ate || "")) ? b.ate : prazoPadrao(tipo, hoje, b.data_cair);
  if (ate < hoje) ate = hoje;
  if (ate > somaDias(hoje, DIAS_MAX)) ate = somaDias(hoje, DIAS_MAX);
  if (tipo === "separado") {
    // Confere no CV ao vivo (empreendimento fora do CV: vale o Sienge, que a tela já mostrou como disponível).
    try {
      const disp = await require("./cv-estoque").disponiveisDe([emp]);
      if (disp[emp] && !(disp[emp].d || []).some((x) => x[0] === chave)) { const e = new Error("Este lote não está mais disponível no CV."); e.status = 409; throw e; }
    } catch (e) { if (e.status) throw e; }
  }
  const dup = await sb.from("sdr_lote_reservas").select("id").eq("enterprise_id", emp).eq("unidade_chave", chave).eq("interessado_id", iid).in("status", ["ativo", "avisado"]).limit(1);
  if (dup.data && dup.data.length) { const e = new Error("Este interessado já tem reserva neste lote."); e.status = 409; throw e; }
  const r = await sb.from("sdr_lote_reservas").insert({ tipo, enterprise_id: emp, empreendimento: txt(b.empreendimento, 160) || null, unidade, unidade_chave: chave,
    interessado_tipo: it, interessado_id: iid, interessado_nome: txt(b.interessado_nome, 160) || null, operador_email: email, operador_nome: nome, obs: txt(b.obs, 500) || null, ate }).select("*").single();
  if (r.error) {
    if (/sdr_lote_reservas_um_separado|duplicate key/i.test(r.error.message)) { const e = new Error("Este lote já está separado por outro operador."); e.status = 409; throw e; }
    throw new Error(r.error.message);
  }
  return r.data;
}

async function mudar(sb, b, email, req) {
  const id = txt(b.id, 40);
  const r0 = await sb.from("sdr_lote_reservas").select("*").eq("id", id).maybeSingle();
  if (r0.error || !r0.data) { const e = new Error("Reserva não encontrada."); e.status = 404; throw e; }
  const R = r0.data, agora = new Date().toISOString(), hoje = Cal.todayIsoSP(new Date());
  const dono = String(R.operador_email || "").toLowerCase() === email;
  const admin = await adminDoPedido(req, email).catch(() => false);
  if (b.acao === "cancelar") {
    if (!dono && !admin) { const e = new Error("Só quem reservou (ou o administrador) cancela."); e.status = 403; throw e; }
    if (!["ativo", "avisado"].includes(R.status)) return R;
    const u = await sb.from("sdr_lote_reservas").update({ status: "cancelado", decidido_por: email, decidido_em: agora, atualizado_em: agora }).eq("id", id).select("*").single();
    if (u.error) throw new Error(u.error.message); return u.data;
  }
  if (R.status !== "avisado") { const e = new Error("Este aviso já foi resolvido."); e.status = 409; throw e; }
  if (b.acao === "descartar") {
    const u = await sb.from("sdr_lote_reservas").update({ status: "cancelado", decidido_por: email, decidido_em: agora, atualizado_em: agora }).eq("id", id).select("*").single();
    if (u.error) throw new Error(u.error.message); return u.data;
  }
  // seguir: o lote voltou e o operador vai atender o interessado → separado por 3 dias.
  const u = await sb.from("sdr_lote_reservas").update({ tipo: "separado", status: "ativo", ate: somaDias(hoje, DIAS_SEPARADO), decidido_por: email, decidido_em: agora, atualizado_em: agora }).eq("id", id).select("*").single();
  if (u.error) {
    if (/sdr_lote_reservas_um_separado|duplicate key/i.test(u.error.message)) { const e = new Error("Outro operador já separou este lote."); e.status = 409; throw e; }
    throw new Error(u.error.message);
  }
  return u.data;
}

/* ---------- aviso (rotina) ---------- */
const escH = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function emailHtml(r, url) {
  const idTag = r.interessado_tipo === "cv" ? "ID CV " + r.interessado_id : "ID Sienge " + r.interessado_id;
  const dataBr = (iso) => String(iso || "").slice(0, 10).split("-").reverse().join("/");
  return `<!doctype html><html><body style="margin:0;background:#f4f7f5;font-family:Segoe UI,Arial,sans-serif;color:#1c2e24">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f7f5;padding:24px 0"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e2e8f0">
<tr><td style="background:#105436;padding:20px 26px;color:#ffffff"><div style="font-size:12px;letter-spacing:.06em;opacity:.85">INTEGRA · SDR</div>
<div style="font-size:21px;font-weight:700;margin-top:4px">🔔 O lote que você reservou voltou ao estoque</div></td></tr>
<tr><td style="padding:22px 26px 8px">
<p style="margin:0 0 14px;font-size:14px">Olá, ${escH(String(r.operador_nome || "").split(" ")[0] || "")}. O lote abaixo está <b style="color:#166534">disponível</b> de novo. É a hora de falar com o interessado.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #d1fae5;background:#ecfdf5;border-radius:10px">
<tr><td style="padding:14px 16px"><div style="font-size:12px;color:#64748b">Empreendimento</div><div style="font-size:15px;font-weight:700;color:#105436">${escH(r.empreendimento || r.enterprise_id)}</div>
<div style="font-size:12px;color:#64748b;margin-top:10px">Lote</div><div style="font-size:24px;font-weight:800;color:#105436">${escH(r.unidade)}</div></td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;border:1px solid #e2e8f0;border-radius:10px">
<tr><td style="padding:14px 16px"><div style="font-size:12px;color:#64748b">Interessado</div>
<div style="font-size:15px;font-weight:700">${escH(r.interessado_nome || "")} <span style="display:inline-block;font-size:11px;font-weight:700;padding:2px 8px;border-radius:10px;background:${r.interessado_tipo === "cv" ? "#ede9fe;color:#5b21b6" : "#e0f2fe;color:#075985"}">${escH(idTag)}</span></div>
${r.obs ? `<div style="font-size:13px;color:#475569;margin-top:6px">Obs.: ${escH(r.obs)}</div>` : ""}
<div style="font-size:12px;color:#64748b;margin-top:8px">Reservado por você em ${escH(dataBr(r.criado_em))}</div></td></tr></table>
<div style="text-align:center;margin:22px 0 8px"><a href="${escH(url)}" style="display:inline-block;background:#f37021;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 26px;border-radius:9px">Abrir no Painel do SDR</a></div>
<p style="font-size:12px;color:#64748b;margin:14px 0 0">No Integra, escolha "Vou seguir com o interessado" para deixar o lote separado por ${DIAS_SEPARADO} dias. Sem decisão em 2 dias, o aviso vai para todo o SDR.</p>
</td></tr><tr><td style="padding:14px 26px;background:#f8fafc;font-size:11px;color:#94a3b8">Aviso automático do Integra · Moura Leite. A reserva é interna do Integra; nada foi gravado no CV.</td></tr>
</table></td></tr></table></body></html>`;
}

/** Rotina: vence prazos, procura no CV os lotes com interesse e avisa. disp opcional (testes / batimento). */
async function checar(o) {
  o = o || {};
  const sb = o.sb || supabaseAdmin();
  const hoje = Cal.todayIsoSP(o.agora || new Date()), agora = (o.agora || new Date()).toISOString();
  await sb.from("sdr_lote_reservas").update({ status: "vencido", atualizado_em: agora }).eq("status", "ativo").lt("ate", hoje);
  const r = await sb.from("sdr_lote_reservas").select("*").eq("tipo", "interesse").eq("status", "ativo").limit(500);
  if (r.error) throw new Error(r.error.message);
  const ativas = r.data || [];
  let avisos = [];
  if (ativas.length) {
    const disp = o.disp || (await require("./cv-estoque").disponiveisDe([...new Set(ativas.map((x) => x.enterprise_id))], o));
    avisos = casarDisponiveis(ativas, disp);
    for (const a of avisos) await sb.from("sdr_lote_reservas").update({ status: "avisado", avisado_em: agora, atualizado_em: agora }).eq("id", a.id).eq("status", "ativo");
  }
  // e-mail uma vez por aviso
  const pe = await sb.from("sdr_lote_reservas").select("*").eq("status", "avisado").is("email_em", null).limit(50);
  let emails = 0;
  for (const a of (pe.data || [])) {
    try {
      const G = o.mail || require("../../lib/graph-mail");
      if (!o.mail && !G.graphMailConfigured()) break;
      const url = (process.env.INTEGRA_URL || "https://integra-mouraleite.vercel.app") + "/#sdr-painel";
      await G.sendMail({ to: a.operador_email, subject: "Lote " + a.unidade + " voltou ao estoque · " + (a.interessado_nome || "interessado"), html: emailHtml(a, url) });
      await sb.from("sdr_lote_reservas").update({ email_em: new Date().toISOString() }).eq("id", a.id);
      emails++;
    } catch (e) { console.warn("[sdr-lote-reserva] e-mail: " + String(e.message || e).slice(0, 160)); }
  }
  return { ativas: ativas.length, avisos: avisos.length, emails };
}
/** Batimento do Sienge: unidades que voltaram a Disponível ([{ enterpriseId, name }]). */
async function avisarVoltaram(unidades, o) {
  const disp = {};
  (unidades || []).forEach((u) => { const e = String(u.enterpriseId == null ? "" : u.enterpriseId); if (!e) return; (disp[e] = disp[e] || { d: [] }).d.push([Core.chaveUnidade(u.name), String(u.name || "")]); });
  if (!Object.keys(disp).length) return { avisos: 0 };
  return checar(Object.assign({}, o, { disp }));
}

module.exports = async function handler(req, res) {
  try {
    const email = String(req.integraEmail || "").trim().toLowerCase();
    if (!email) return res.status(401).json({ error: "Faça login no Integra." });
    if (String(req.method || "").toUpperCase() !== "POST") return res.status(405).json({ error: "Use POST." });
    const sb = supabaseAdmin();
    if (!(await pode(req, email, sb))) return res.status(403).json({ error: "Sem acesso à reserva de lotes do SDR." });
    const b = await lerBody(req);
    if (b.acao === "criar") { const cad = await cadastrosAtivos(email).catch(() => []); return res.status(200).json({ ok: true, reserva: await criar(sb, b, email, nomeOperador(cad, email)) }); }
    if (["cancelar", "seguir", "descartar"].includes(b.acao)) return res.status(200).json({ ok: true, reserva: await mudar(sb, b, email, req) });
    return res.status(400).json({ error: "Ação desconhecida." });
  } catch (e) {
    if (!e.status) console.error("[sdr-lote-reserva] " + ((e && e.message) || e));
    return res.status(e.status || 500).json({ error: e.status ? e.message : "Não foi possível gravar a reserva agora." });
  }
};
module.exports.checar = checar;
module.exports.avisarVoltaram = avisarVoltaram;
module.exports.casarDisponiveis = casarDisponiveis;
module.exports.prazoPadrao = prazoPadrao;
module.exports.emailHtml = emailHtml;
