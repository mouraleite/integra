/* SDR › Oportunidades de revenda (15/12/2026): e-mail diário dos follow-ups vencidos.
   Roda junto com a rotina diária /api/cliente-agenda-rotina (sem cron próprio).
   - Configuração: configuracoes "settings/sdr_followup" = { ligado, emails[] } (tela SDR › Oportunidades de revenda).
   - Entra o cliente com oportunidade em aberto (não descartada, situação diferente de sem_interesse/vendido) e
     próximo contato até hoje. Um e-mail por dia, com o resumo do último contato. Sem CPF.
   - Marca o envio em configuracoes "sdr/followup_ultimo" = { dia, em, qtd } (não envia duas vezes no mesmo dia). */
"use strict";
const { sendMail, graphMailConfigured } = require("../../lib/graph-mail");
const { todayIsoSP } = require("../../lib/br-calendar");

const CHAVE_CFG = "settings/sdr_followup";
const CHAVE_ULT = "sdr/followup_ultimo";
const SITE = "https://integra-mouraleite.vercel.app/";
const SIT = { sem_contato: "Sem contato", contatado: "Contatado", sem_sucesso: "Tentativa sem sucesso", interessado: "Interessado", sem_interesse: "Sem interesse", vendido: "Vendido" };
const CANAL = { ligacao: "Ligação", whatsapp: "WhatsApp", email: "E-mail", presencial: "Presencial" };
const esc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const br = (iso) => { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; };
const dias = (de, ate) => Math.round((new Date(ate + "T12:00:00Z") - new Date(de + "T12:00:00Z")) / 864e5);
const valor = (v) => { if (typeof v === "string") { try { return JSON.parse(v); } catch (e) { return {}; } } return v && typeof v === "object" ? v : {}; };

async function lerChave(sb, chave) {
  const r = await sb.from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  return r.data ? valor(r.data.valor) : {};
}

/* Agrupa por cliente: lotes, situação, próximo contato e a última nota. */
function montar(ops, notas, hoje) {
  const m = new Map();
  ops.forEach((o) => {
    const k = o.cliente_id ? "id:" + o.cliente_id : "nome:" + (o.cliente_nome || o.id);
    if (!m.has(k)) m.set(k, { cliente: o.cliente_nome || ("Cliente " + (o.cliente_id || "")), clienteId: o.cliente_id || "", lotes: [], contato: o.contato, prox: o.proximo_contato, responsavel: o.responsavel || "" });
    const g = m.get(k);
    const lote = [o.empreendimento, o.detalhe && o.detalhe.lote].filter(Boolean).join(" · ");
    if (lote && g.lotes.indexOf(lote) < 0) g.lotes.push(lote);
    if (o.proximo_contato && (!g.prox || o.proximo_contato < g.prox)) g.prox = o.proximo_contato;
  });
  const ult = {};
  (notas || []).forEach((n) => { const k = "id:" + n.cliente_id; if (!ult[k] || String(n.criado_em) > String(ult[k].criado_em)) ult[k] = n; });
  return [...m.entries()].map(([k, g]) => Object.assign(g, { ultima: ult[k] || null, atraso: g.prox ? dias(g.prox, hoje) : 0 }))
    .sort((a, b) => b.atraso - a.atraso || a.cliente.localeCompare(b.cliente, "pt-BR"));
}

function htmlEmail(L, hoje) {
  const venc = L.filter((x) => x.atraso > 0).length;
  const linhas = L.map((x) => {
    const n = x.ultima;
    const nota = n ? `${esc(br(String(n.criado_em).slice(0, 10)))} · ${n.houve_contato ? "falou" : "não falou"}${n.canal ? " (" + esc(CANAL[n.canal] || n.canal) + ")" : ""}: ${esc(String(n.texto || "").slice(0, 280))}` : "Nenhum contato registrado.";
    return `<tr>
      <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;"><b>${esc(x.cliente)}</b>${x.clienteId ? `<br><span style="color:#64748b;font-size:12px;">código ${esc(x.clienteId)}</span>` : ""}</td>
      <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;">${x.lotes.map(esc).join("<br>")}</td>
      <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;">${esc(SIT[x.contato] || x.contato || "")}</td>
      <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;white-space:nowrap;">${esc(br(x.prox))}<br><span style="color:${x.atraso > 0 ? "#b91c1c" : "#b45309"};font-size:12px;font-weight:bold;">${x.atraso > 0 ? x.atraso + " dia(s) de atraso" : "hoje"}</span></td>
      <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;font-size:13px;">${nota}</td>
      <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;">${esc(x.responsavel || "—")}</td></tr>`;
  }).join("");
  return `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1c2e24;line-height:1.45;">
    <p><b>SDR · Oportunidades de revenda</b> — follow-ups de ${esc(br(hoje))}: <b>${L.length}</b> cliente(s) para contatar${venc ? `, sendo <b style="color:#b91c1c;">${venc} vencido(s)</b>` : ""}.</p>
    <table style="border-collapse:collapse;width:100%;font-size:13px;">
      <thead><tr style="background:#105436;color:#fff;text-align:left;"><th style="padding:6px 8px;">Cliente</th><th style="padding:6px 8px;">Empreendimento · lote</th><th style="padding:6px 8px;">Situação</th><th style="padding:6px 8px;">Previsto</th><th style="padding:6px 8px;">Último contato</th><th style="padding:6px 8px;">Responsável</th></tr></thead>
      <tbody>${linhas}</tbody></table>
    <p><a href="${SITE}" style="color:#105436;font-weight:bold;">Abrir o Integra › SDR › Oportunidades de revenda</a></p>
    <p style="color:#64748b;font-size:12px;margin-top:16px;">Aviso automático do Integra · Moura Leite.</p></div>`;
}

async function rodar(sb, opcoes) {
  const o = opcoes || {};
  const hoje = o.hoje || todayIsoSP();
  const cfg = await lerChave(sb, CHAVE_CFG);
  const emails = (Array.isArray(cfg.emails) ? cfg.emails : []).map((x) => String(x || "").trim().toLowerCase()).filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
  if (!cfg.ligado) return { enviado: false, motivo: "desligado" };
  if (!emails.length) return { enviado: false, motivo: "sem destinatário" };
  const ult = await lerChave(sb, CHAVE_ULT);
  if (ult.dia === hoje && !o.forcar) return { enviado: false, motivo: "já enviado hoje" };
  const r = await sb.from("sdr_oportunidades").select("id, unidade, cliente_id, cliente_nome, empreendimento, detalhe, contato, proximo_contato, responsavel")
    .eq("evento", "quitacao").neq("status", "descartado").not("contato", "in", "(sem_interesse,vendido)")
    .not("proximo_contato", "is", null).lte("proximo_contato", hoje).limit(2000);
  if (r.error) throw new Error(r.error.message);
  let ops = r.data || [];
  // 29/12/2026 (pedido do Israel): lote de incorporação não entra na revenda; só os lotes próprios marcados no centro de custo.
  try {
    const c = await sb.from("centros_custo").select("id, incorporacao_lotes_proprios, incorporacao_lotes_excecao").ilike("tipo_cc", "incorpora%");
    const mapa = new Map(((c && c.data) || []).map((x) => [String(x.id), x.incorporacao_lotes_proprios ? new Set((x.incorporacao_lotes_excecao || []).flatMap((e) => [String(e.id || ""), String(e.name || "").toUpperCase()]).filter(Boolean)) : new Set()]));
    ops = ops.filter((x) => { const d = x.detalhe || {}, p = mapa.get(String(d.enterpriseId || "")); return !p || p.has(String(x.unidade || "")) || p.has(String(d.lote || "").toUpperCase()); });
  } catch (e) { /* sem a lista de incorporação, segue com todos */ }
  if (!ops.length) return { enviado: false, motivo: "nenhum follow-up vencido", qtd: 0 };
  const ids = [...new Set(ops.map((x) => String(x.cliente_id || "")).filter(Boolean))];
  let notas = [];
  for (let i = 0; i < ids.length; i += 200) {
    const n = await sb.from("sdr_notas").select("cliente_id, houve_contato, canal, texto, criado_em").in("cliente_id", ids.slice(i, i + 200)).order("criado_em", { ascending: false }).limit(2000);
    if (n.error) throw new Error(n.error.message);
    notas = notas.concat(n.data || []);
  }
  const L = montar(ops, notas, hoje);
  if (!graphMailConfigured()) return { enviado: false, motivo: "e-mail não configurado", qtd: L.length };
  const venc = L.filter((x) => x.atraso > 0).length;
  await sendMail({ to: emails, subject: "SDR · " + L.length + " follow-up(s) para hoje" + (venc ? " (" + venc + " vencido(s))" : ""), html: htmlEmail(L, hoje) });
  const w = await sb.from("configuracoes").upsert({ chave: CHAVE_ULT, valor: { dia: hoje, em: new Date().toISOString(), qtd: L.length } }, { onConflict: "chave" });
  if (w.error) console.warn("[sdr-followup] marcar envio: " + w.error.message);
  return { enviado: true, qtd: L.length, para: emails.length };
}

module.exports = { rodar, _teste: { montar, htmlEmail } };
