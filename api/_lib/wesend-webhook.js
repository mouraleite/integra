/* 24/12/2026: aviso automático (webhook) da WeSend Mail (CTD). Em vez de o Integra consultar a WeSend envio por envio
   a cada 30 min, a CTD faz um POST aqui a cada evento do e-mail (documentação: WeSendDoc/wesendmail/api/webhook/):
     { IdNoSistemaDeOrigem, DataEvento, TipoEvento, Descricao, DescricaoDetalhada: "{\"eventType\":\"Open\"}", Carimbo: "<zip base64>" }
   Fica FORA do login (quem chama é a CTD). A documentação não prevê assinatura: a URL cadastrada na CTD leva
   ?k=<token>, comparado com WESEND_WEBHOOK_TOKEN (variável da Vercel). Sem a variável, recusa tudo.
   Grava nos mesmos campos da consulta (lib/wesend.js resumirEventos), só a primeira vez de cada tipo.
   WhatsApp da WeSend não tem webhook: continua pela consulta em central-email-confirmacoes. */
const crypto = require("crypto");

const CHAVE_ULTIMO = "wesend/webhook_ultimo";

function tokenOk(req) {
  const esperado = String(process.env.WESEND_WEBHOOK_TOKEN || "");
  if (esperado.length < 16) return false;
  const q = req.query || {};
  const recebido = String(q.k || q.token || "");
  const a = crypto.createHash("sha256").update(esperado).digest();
  const b = crypto.createHash("sha256").update(recebido).digest();
  return recebido.length > 0 && crypto.timingSafeEqual(a, b);
}

function lerCorpo(req) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return Promise.resolve(req.body);
  const deTexto = (t) => { try { return JSON.parse(String(t || "") || "{}"); } catch (e) { return null; } };
  if (Buffer.isBuffer(req.body) || typeof req.body === "string") return Promise.resolve(deTexto(req.body));
  return new Promise((resolve) => {
    const partes = [];
    let tam = 0;
    req.on("data", (c) => { tam += c.length; if (tam <= 8e6) partes.push(c); });
    req.on("end", () => resolve(deTexto(Buffer.concat(partes).toString("utf8"))));
    req.on("error", () => resolve(null));
  });
}

/** SEND, DELIVERY, OPEN, CLICK, BOUNCE, COMPLAINT (ou "" se não reconhecer). Aceita o eventType da DescricaoDetalhada
    e o TipoEvento, que no exemplo da CTD vem em português ("Enviado ao destinatário"). */
function tipoDo(ev) {
  let det = ev && ev.DescricaoDetalhada;
  if (typeof det === "string") { try { det = JSON.parse(det); } catch (e) { det = null; } }
  const bruto = [det && (det.eventType || det.EventType), ev && ev.TipoEvento, ev && ev.Descricao]
    .map((x) => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase());
  for (const t of bruto) {
    if (!t) continue;
    if (/^send$|enviad/.test(t)) return "SEND";
    if (/deliver|entreg/.test(t)) return "DELIVERY";
    if (/open|abert/.test(t)) return "OPEN";
    if (/click|link/.test(t)) return "CLICK";
    if (/bounce|devolu|nao (pode ser )?entreg/.test(t)) return "BOUNCE";
    if (/complaint|reclama/.test(t)) return "COMPLAINT";
  }
  return "";
}

/** A CTD manda a data sem fuso (horário de Brasília), como na consulta. */
function dataDo(bruta) {
  const s = String(bruta || "").trim();
  if (!s) return new Date().toISOString();
  const d = new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : s + "-03:00");
  return isNaN(d) ? new Date().toISOString() : d.toISOString();
}

/** Campos a gravar no envio (só a primeira vez de cada tipo). null = nada a gravar. */
function camposDoEvento(atual, ev, tipo, data, caminhoCarimbo) {
  const a = atual || {};
  const campos = {};
  if (tipo === "DELIVERY" && !a.entregaEm) { campos.entregaEm = data; campos.entregaTipo = "entregue"; }
  if (tipo === "OPEN" && !a.primeiraAbertura) campos.primeiraAbertura = data;
  if ((tipo === "BOUNCE" || tipo === "COMPLAINT") && !a.naoEntregueEm) {
    campos.naoEntregueEm = data;
    campos.naoEntregueMotivo = String((ev && (ev.Descricao || ev.TipoEvento)) || tipo)
      .replace(/[\w.+-]+@[\w.-]+/g, "<e-mail>").replace(/\s+/g, " ").slice(0, 200);
  }
  const carimbos = Array.isArray(a.carimbos) ? a.carimbos : [];
  const igual = carimbos.some((c) => c && c.webhook && c.tipo === tipo && c.data === data);
  if (!igual) {
    campos.carimbos = carimbos.concat([{ webhook: true, tipo, data, descricao: String((ev && ev.Descricao) || "").slice(0, 120), carimbo: caminhoCarimbo || "" }]).slice(-40);
  }
  return Object.keys(campos).length ? campos : null;
}

async function handler(req, res, deps) {
  const D = deps || {};
  const responder = (st, obj) => res.status(st).json(obj);
  if (!tokenOk(req)) return responder(401, { error: "unauthorized" });
  if (String(req.method || "").toUpperCase() !== "POST") return responder(405, { error: "Use POST." });
  const ev = await lerCorpo(req);
  if (!ev || typeof ev !== "object") return responder(400, { error: "JSON inválido." });
  const id = String(ev.IdNoSistemaDeOrigem || "").trim();
  const tipo = tipoDo(ev);
  if (!id || !tipo) return responder(200, { ok: true, ignorado: !id ? "sem id" : "evento desconhecido" });

  const Central = D.central || require("./central-email-enviar");
  const atual = await Central.lerDoc("central_email_envios/" + id);
  if (!atual) return responder(200, { ok: true, ignorado: "envio não encontrado" });

  const data = dataDo(ev.DataEvento);
  let caminho = "";
  if (ev.Carimbo && typeof ev.Carimbo === "string" && ev.Carimbo.length > 20) {
    try {
      caminho = "wesend-carimbos/" + id.replace(/[^\w-]/g, "_") + "/webhook-" + tipo.toLowerCase() + "-" + data.replace(/[^\dT]/g, "").slice(0, 15) + ".zip";
      const sb = D.sb || require("../../lib/supabase-admin").supabaseAdmin();
      const up = await sb.storage.from("arquivos").upload(caminho, Buffer.from(ev.Carimbo, "base64"), { contentType: "application/zip", upsert: true });
      if (up && up.error) { console.warn("[wesend-webhook] carimbo: " + up.error.message); caminho = ""; }
    } catch (e) { caminho = ""; }
  }
  const campos = camposDoEvento(atual, ev, tipo, data, caminho);
  if (campos) await Central.gravarCampos("central_email_envios/" + id, campos);
  try {
    const sb = D.sb || require("../../lib/supabase-admin").supabaseAdmin();
    await sb.from("configuracoes").upsert({ chave: CHAVE_ULTIMO, valor: { em: new Date().toISOString(), tipo } }, { onConflict: "chave" });
  } catch (e) {}
  return responder(200, { ok: true, tipo, gravou: !!campos });
}

module.exports = (req, res) => handler(req, res).catch((e) => {
  console.error("[wesend-webhook]", e);
  // 500 faz a CTD tentar de novo mais tarde (o evento não se perde).
  return res.status(500).json({ error: "falha ao gravar" });
});
module.exports._interno = { handler, tipoDo, dataDo, camposDoEvento, tokenOk, CHAVE_ULTIMO };
