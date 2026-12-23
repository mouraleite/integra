/* Respostas dos parceiros aos e-mails de relatório (23/12/2026).
   O relatório sai com o assunto "[Integra Parceiros #<rótulo>] ..." e diz "É só responder este e-mail".
   A rotina central-email-respostas (a cada 30 min) já lê a caixa; quando acha "Re: [Integra Parceiros #...]",
   chama registrar(): a resposta fica em configuracoes "parceiro_respostas" (sem migração), não duplica pela id
   da mensagem, e o ADMINISTRADOR PRINCIPAL recebe um push. No Integra, o pop-up "parceiro-respostas"
   (js/nucleo/parceiro-respostas.js) mostra as abertas e permite marcar como tratada.
   Rota /api/parceiro-respostas (com login; só administrador principal):
     GET  → { itens: [abertas] }
     POST { acao: "tratar", id, obs } → marca como tratada. */
"use strict";
const { supabaseAdmin } = require("../../lib/supabase-admin");

const CHAVE = "parceiro_respostas";
const MAX = 300;
const ASSUNTO = /\[Integra Parceiros #([^\]]+)\]\s*(.*)$/i;

function rotuloDoAssunto(assuntoSemRe) {
  const m = String(assuntoSemRe || "").match(ASSUNTO);
  return m ? { rotulo: m[1].trim(), titulo: m[2].trim() } : null;
}

async function ler(db) {
  const r = await db.from("configuracoes").select("valor").eq("chave", CHAVE).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  const v = r.data && r.data.valor;
  return Array.isArray(v && v.lista) ? v.lista : [];
}
async function gravar(db, lista) {
  const w = await db.from("configuracoes").upsert({ chave: CHAVE, valor: { lista: lista.slice(0, MAX) }, atualizado_em: new Date().toISOString(), atualizado_por: "parceiro-respostas" }, { onConflict: "chave" });
  if (w.error) throw new Error(w.error.message);
}

/** Grava a resposta (se nova) e avisa o administrador principal. m: mensagem do Graph; texto: corpo já limpo ou
    função async que devolve o corpo (só é chamada quando a resposta é nova). */
async function registrar(m, caixa, info, texto, o) {
  o = o || {};
  const db = o.db || supabaseAdmin();
  const id = String((m && (m.id || m.internetMessageId)) || "");
  if (!id) return { novo: false };
  const lista = await ler(db);
  if (lista.some((x) => x.id === id)) return { novo: false };
  if (typeof texto === "function") { try { texto = await texto(); } catch (e) { texto = ""; } }
  const de = String((m.from && m.from.emailAddress && m.from.emailAddress.address) || "").toLowerCase();
  const nome = String((m.from && m.from.emailAddress && m.from.emailAddress.name) || "");
  const item = {
    id, de, nome, caixa: String(caixa || ""), em: String(m.receivedDateTime || new Date().toISOString()),
    rotulo: info.rotulo, titulo: info.titulo, assunto: String(m.subject || "").slice(0, 200),
    texto: String(texto || m.bodyPreview || "").slice(0, 4000), tratada: false
  };
  await gravar(db, [item].concat(lista));
  try {
    const VS = o.vistoriaServidor || require("../../lib/vistoria-servidor");
    const emails = require("../../lib/integra-auth").emailsAvisoAdmin(await VS.usuarios());
    const P = o.push || require("../../lib/push");
    for (const e of emails) await P.enviar(e, { titulo: "Resposta de parceiro", corpo: (nome || de) + " respondeu o relatório " + (info.titulo || info.rotulo) + ".", url: "/", tag: "parceiro-resposta-" + id.slice(-12) });
  } catch (e) { console.warn("[parceiro-respostas] push: " + ((e && e.message) || e)); }
  return { novo: true, item };
}

async function ehAdminPrincipal(email) {
  const { cadastrosAtivos, ehPerfilAdminPrincipal } = require("../../lib/integra-auth");
  const cad = await cadastrosAtivos(email);
  return Array.isArray(cad) && cad.some((x) => ehPerfilAdminPrincipal(x.perfil || x.profile_name));
}

function json(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

async function handler(req, res) {
  try {
    const email = String(req.integraEmail || "").toLowerCase().trim();
    if (!email) return json(res, 401, { erro: "Faça login no Integra." });
    if (!(await ehAdminPrincipal(email))) return json(res, 403, { erro: "Só o administrador principal vê as respostas dos parceiros." });
    const db = supabaseAdmin();
    if (String(req.method || "").toUpperCase() === "POST") {
      const partes = [];
      for await (const c of req) partes.push(c);
      let b = {};
      try { b = JSON.parse(Buffer.concat(partes).toString("utf8") || "{}"); } catch (e) { b = {}; }
      if (b.acao !== "tratar" || !b.id) return json(res, 400, { erro: "Pedido inválido." });
      const lista = await ler(db);
      const it = lista.find((x) => x.id === String(b.id));
      if (!it) return json(res, 404, { erro: "Resposta não encontrada." });
      Object.assign(it, { tratada: true, tratadaPor: email, tratadaEm: new Date().toISOString(), obs: String(b.obs || "").slice(0, 500) });
      await gravar(db, lista);
      return json(res, 200, { ok: true });
    }
    const lista = await ler(db);
    return json(res, 200, { itens: lista.filter((x) => !x.tratada) });
  } catch (e) {
    console.error("[parceiro-respostas] " + ((e && e.message) || e));
    return json(res, 500, { erro: "Não consegui ler as respostas dos parceiros." });
  }
}

module.exports = handler;
Object.assign(module.exports, { registrar, rotuloDoAssunto, CHAVE });
