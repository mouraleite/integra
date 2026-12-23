/* Troca de compromissário: e-mail para a prefeitura (08/12/2026).
   Antes o Integra abria um rascunho (mailto) no Outlook de quem clicava: saía da caixa da pessoa, sem anexos e sem
   registro. Agora a tela sobe os anexos no armazenamento (bucket arquivos, compromissario/prefeitura/<id>/...) e chama
   esta rota, que:
   - envia pela recebimentos@mouraleite.com.br (se ela não estiver liberada em GRAPH_MAILBOXES_EXTRAS / Exchange,
     sai pela caixa padrão do Integra com a recebimentos@ em cópia e devolve o motivo);
   - pede confirmação de entrega e de leitura e põe a imagem de rastreio de abertura (id "cp-...", lido por
     /api/email-aberto). As confirmações entram na mesma conferência da Central (central-email-confirmacoes);
   - grava o envio em compromissario_prefeitura_envios/<id> (configuracoes), com os caminhos dos anexos para consulta.
   POST { acao: "enviar", id, destino ("prefeitura" | "associacao"), cidade, para, assunto, texto, anexos: [{ nome, caminho, tipo }], itens: [{ id, unidade, tipo }] }
   POST { acao: "registrar", id, destino, cidade, competencia, dia, itens } -> notificação feita fora do Integra (sem e-mail)
   POST { acao: "listar", destino, competencia?, cidade? } -> { envios } (só os do destino pedido)
   POST { acao: "status", ids: [...] } -> { envios: { id: { ...registro sem o corpo } } }
   POST { acao: "ver", id } -> { envio } (com o corpo do e-mail) */
"use strict";

const { graphMailConfigured, sendMail, caixasPermitidas } = require("../../lib/graph-mail");
const { dados } = require("../../lib/dados-servidor");
const { supabaseAdmin } = require("../../lib/supabase-admin");
const DadosBase = require("../../js/nucleo/dados-base.js");

const COLECAO = "compromissario_prefeitura_envios";
// 08/12/2026: remetente das prefeituras é a recebimentos@ (não a financeiro@).
const REMETENTE = "recebimentos@mouraleite.com.br";
const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ID_OK = /^cp-[A-Za-z0-9_-]{6,80}$/;
// 08/12/2026: limite de 15 MB. Acima disso a tela pede para enviar em partes. Até 15 MB o Graph
// sobe os anexos por sessão de upload (lib/graph-mail.js), sem o teto antigo de ~3–4 MB do sendMail.
const MAX_ANEXOS_BYTES = 15 * 1024 * 1024;

function responder(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
      if (raw.length > 512 * 1024) reject(new Error("Pedido grande demais."));
    });
    req.on("end", () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { reject(new Error("JSON inválido.")); }
    });
    req.on("error", reject);
  });
}

async function lerDoc(id) {
  const snap = await dados().DadosNucleo.lerConfig(id, COLECAO, { fresco: true });
  return snap && snap.exists() ? snap.data() : null;
}

async function gravarDoc(id, obj) {
  await dados().DadosNucleo.gravarConfig(id, obj, null, COLECAO);
  return true;
}

/** Junta campos ao envio já gravado (abertura e confirmações). */
async function gravarCamposEnvio(id, campos) {
  const atual = await lerDoc(id);
  if (!atual) return false;
  await gravarDoc(id, Object.assign({}, atual, campos));
  return true;
}

/** Envios (para casar as confirmações de entrega e leitura na conferência da Central). */
async function listarEnvios() {
  const snap = await dados().DadosNucleo.listarDocs(COLECAO);
  const lista = [];
  snap.forEach((d) => lista.push(Object.assign({ id: d.id }, d.data() || {})));
  return lista;
}

function tokenAbertura(id) {
  const segredo = process.env.CRON_SECRET || "";
  if (!segredo) return "";
  return require("crypto").createHmac("sha256", segredo).update("abertura:" + id).digest("hex").slice(0, 24);
}

function baseUrl(req) {
  const h = (req && req.headers) || {};
  const host = String(h["x-forwarded-host"] || h.host || "").split(",")[0].trim();
  return /^[a-z0-9.-]+(:\d+)?$/i.test(host) ? "https://" + host : "";
}

function esc(v) {
  return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function htmlDe(texto) {
  const corpo = String(texto || "").split(/\n{2,}/).map((p) => "<p style=\"margin:0 0 12px;\">" + esc(p).replace(/\n/g, "<br>") + "</p>").join("");
  return "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1f2937;line-height:1.5;\">" + corpo + "</div>";
}

function emailsDe(texto) {
  return [...new Set(String(texto || "").toLowerCase().split(/[\s,;]+/).filter((e) => EMAIL_OK.test(e)))];
}

async function baixarAnexo(caminho) {
  const chave = DadosBase.chaveStorage(String(caminho || "").replace(/^\/+/, ""));
  const r = await supabaseAdmin().storage.from("arquivos").download(chave);
  if (r.error || !r.data) throw new Error("Não encontrei o anexo " + caminho + " no armazenamento.");
  return Buffer.from(await r.data.arrayBuffer());
}

// Prefeitura ou associação de loteamento fechado; envio antigo sem o campo é da prefeitura.
function destinoDe(v) {
  return String(v || "").trim().toLowerCase() === "associacao" ? "associacao" : "prefeitura";
}

// O que a tela recebe no acompanhamento (sem o corpo do e-mail, que vem só no "ver").
function resumo(d) {
  if (!d) return null;
  const o = Object.assign({}, d);
  delete o.html;
  delete o.texto;
  return o;
}

async function enviar(req, res, corpo) {
  const id = String(corpo.id || "");
  if (!ID_OK.test(id)) return responder(res, 400, { error: "Identificador do envio inválido." });
  const para = emailsDe(corpo.para);
  if (!para.length) return responder(res, 400, { error: "A prefeitura não tem e-mail válido configurado." });
  const assunto = String(corpo.assunto || "").replace(/[\r\n]+/g, " ").trim().slice(0, 250);
  if (!assunto) return responder(res, 400, { error: "Assunto vazio." });
  const texto = String(corpo.texto || "").slice(0, 20000);
  const anexosPedidos = (Array.isArray(corpo.anexos) ? corpo.anexos : []).slice(0, 40)
    .filter((a) => a && /^compromissario\/prefeitura\/cp-[A-Za-z0-9_-]+\//.test(String(a.caminho || "")));
  if (!graphMailConfigured()) return responder(res, 503, { error: "O envio de e-mail não está configurado no servidor." });
  const ja = await lerDoc(id);
  if (ja && ja.status === "enviado") return responder(res, 200, { ok: true, jaEnviado: true, envio: resumo(ja) });

  const anexos = [];
  let total = 0;
  for (const a of anexosPedidos) {
    const buf = await baixarAnexo(a.caminho);
    total += buf.length;
    if (total > MAX_ANEXOS_BYTES) {
      return responder(res, 413, { error: "Os anexos passam de 15 MB, o limite do e-mail. Envie em partes (menos contratos por e-mail)." });
    }
    anexos.push({
      name: String(a.nome || a.caminho.split("/").pop()).replace(/[\\/:*?"<>|]/g, " ").slice(0, 150),
      contentType: String(a.tipo || "application/octet-stream").slice(0, 100),
      contentBytes: buf.toString("base64")
    });
  }

  const tok = tokenAbertura(id);
  const base = baseUrl(req);
  const pixel = tok && base
    ? "<img src=\"" + base + "/api/email-aberto?e=" + encodeURIComponent(id) + "&t=" + tok + "\" width=\"1\" height=\"1\" alt=\"\" style=\"display:block;width:1px;height:1px;border:0;\">"
    : "";
  const html = htmlDe(texto);
  const copia = emailsDe(corpo.cc).filter((e) => para.indexOf(e) < 0);
  const cco = emailsDe(corpo.cco).filter((e) => para.indexOf(e) < 0 && copia.indexOf(e) < 0);
  const msg = { to: para.join(","), cc: copia.join(","), bcc: cco.join(","), subject: assunto, html: html + pixel, attachments: anexos, confirmarEntrega: true, confirmarLeitura: true };
  const caixaPadrao = String(process.env.GRAPH_MAILBOX || "").trim().toLowerCase();
  const podeRecebimentos = caixasPermitidas().indexOf(REMETENTE) >= 0;
  let remetente = REMETENTE;
  let motivoPadrao = "";
  let cc = copia;
  const por = String(req.integraEmail || "").toLowerCase().slice(0, 120);
  const ccRecebimentos = () => (para.indexOf(REMETENTE) >= 0 || copia.indexOf(REMETENTE) >= 0 ? copia : copia.concat(REMETENTE));
  try {
    // Prefere recebimentos@; se não estiver liberada no Integra/Exchange, cai na caixa padrão com a recebimentos@ em cópia.
    if (podeRecebimentos) {
      try {
        await sendMail(Object.assign({ from: REMETENTE }, msg));
      } catch (e) {
        if (Number(e && e.status) !== 403) throw e;
        if (!caixaPadrao || caixaPadrao === REMETENTE) throw e;
        motivoPadrao = String((e && e.message) || e).slice(0, 200);
        remetente = caixaPadrao;
        cc = ccRecebimentos();
        await sendMail(Object.assign({}, msg, { from: remetente, cc: cc.join(",") }));
      }
    } else {
      if (!caixaPadrao) throw Object.assign(new Error("Nenhuma caixa de e-mail liberada no Integra (GRAPH_MAILBOX)."), { status: 503 });
      motivoPadrao = "recebimentos@ não está em GRAPH_MAILBOXES_EXTRAS; envio pela caixa padrão.";
      remetente = caixaPadrao;
      cc = ccRecebimentos();
      await sendMail(Object.assign({}, msg, { from: remetente, cc: cc.join(",") }));
    }
  } catch (e) {
    const detalhe = String((e && (e.message || e.detail)) || "Falha ao enviar o e-mail").slice(0, 220);
    const acessoNegado = /403|AccessDenied|Access is denied|não está liberada/i.test(detalhe);
    const erro = acessoNegado
      ? ("Acesso negado à caixa de e-mail no Microsoft 365. Peça ao administrador para liberar recebimentos@mouraleite.com.br (Mail.Send / Application Access Policy) e incluir em GRAPH_MAILBOXES_EXTRAS na Vercel. Detalhe: " + detalhe).slice(0, 400)
      : detalhe;
    try {
      await gravarDoc(id, { status: "erro", erro, em: new Date().toISOString(), por, destino: destinoDe(corpo.destino), cidade: String(corpo.cidade || "").slice(0, 120), para: para.join(", "), assunto });
    } catch (e2) {}
    return responder(res, 502, { error: erro, precisaLiberarCaixa: acessoNegado, caixa: REMETENTE });
  }
  const agora = new Date().toISOString();
  const registro = {
    status: "enviado", em: agora, dia: agora.slice(0, 10), por, destino: destinoDe(corpo.destino),
    cidade: String(corpo.cidade || "").slice(0, 120), competencia: String(corpo.competencia || "").slice(0, 7),
    de: remetente, caixa: remetente, cc: cc.join(", "), cco: cco.join(", "), para: para.join(", "), assunto,
    texto, html: html.slice(0, 100000),
    anexos: anexosPedidos.map((a, i) => ({ nome: anexos[i] ? anexos[i].name : String(a.nome || ""), caminho: String(a.caminho), tipo: String(a.tipo || "") })),
    itens: (Array.isArray(corpo.itens) ? corpo.itens : []).slice(0, 200).map((x) => ({
      id: String((x && x.id) || "").slice(0, 60), unidade: String((x && x.unidade) || "").slice(0, 80), tipo: String((x && x.tipo) || "").slice(0, 40)
    })),
    remetenteLiberado: remetente === REMETENTE, motivoPadrao, confirmacoesPedidas: true, rastreio: !!pixel, erro: ""
  };
  await gravarDoc(id, registro);
  return responder(res, 200, { ok: true, envio: resumo(registro), remetente, remetenteLiberado: remetente === REMETENTE, motivoPadrao });
}

// Notificação feita fora do Integra (competências retroativas): só registra a data, sem e-mail.
async function registrarManual(req, res, corpo) {
  const id = String(corpo.id || "");
  if (!ID_OK.test(id)) return responder(res, 400, { error: "Identificador do registro inválido." });
  const dia = String(corpo.dia || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || dia > new Date().toISOString().slice(0, 10)) {
    return responder(res, 400, { error: "Data da notificação inválida." });
  }
  const itens = (Array.isArray(corpo.itens) ? corpo.itens : []).slice(0, 200).map((x) => ({
    id: String((x && x.id) || "").slice(0, 60), unidade: String((x && x.unidade) || "").slice(0, 80), tipo: String((x && x.tipo) || "").slice(0, 40)
  }));
  if (!itens.length) return responder(res, 400, { error: "Nenhum movimento informado." });
  const ja = await lerDoc(id);
  if (ja) return responder(res, 200, { ok: true, envio: resumo(ja) });
  const registro = {
    status: "enviado", manual: true, em: dia + "T12:00:00.000Z", dia, registradoEm: new Date().toISOString(),
    por: String(req.integraEmail || "").toLowerCase().slice(0, 120), destino: destinoDe(corpo.destino),
    cidade: String(corpo.cidade || "").slice(0, 120), competencia: String(corpo.competencia || "").slice(0, 7),
    de: "", caixa: "", cc: "", para: "", assunto: "", anexos: [], itens, erro: ""
  };
  await gravarDoc(id, registro);
  return responder(res, 200, { ok: true, envio: resumo(registro) });
}

module.exports = async function handler(req, res) {
  if (String(req.method || "").toUpperCase() !== "POST") return responder(res, 405, { error: "Use POST." });
  let corpo;
  try { corpo = await lerCorpo(req); } catch (e) { return responder(res, 400, { error: e.message }); }
  const acao = String((corpo && corpo.acao) || "");
  try {
    if (acao === "enviar") return await enviar(req, res, corpo);
    if (acao === "registrar") return await registrarManual(req, res, corpo);
    if (acao === "status") {
      const ids = (Array.isArray(corpo.ids) ? corpo.ids : []).map(String).filter((x) => ID_OK.test(x)).slice(0, 300);
      const envios = {};
      for (const id of [...new Set(ids)]) {
        const d = await lerDoc(id);
        if (d) envios[id] = resumo(d);
      }
      return responder(res, 200, { envios });
    }
    // Lista envios da produção (por competência/cidade) para o Notificar e o Follow-up não dependerem só do localStorage.
    if (acao === "listar") {
      const competencia = String(corpo.competencia || "").slice(0, 7);
      const cidadeFold = String(corpo.cidade || "").trim().toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      const destino = destinoDe(corpo.destino);
      const todos = await listarEnvios();
      const lista = [];
      for (const d of todos) {
        if (!d || d.status !== "enviado") continue;
        if (destinoDe(d.destino) !== destino) continue;
        const comp = String(d.competencia || "").slice(0, 7);
        const emMes = String(d.em || d.dia || "").slice(0, 7);
        // Competência do movimento OU mês do envio (notificações feitas noutro mês ainda aparecem).
        if (competencia) {
          const okComp = comp === competencia || emMes === competencia;
          if (!okComp) continue;
        }
        const city = String(d.cidade || "").trim().toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        if (cidadeFold && city !== cidadeFold) continue;
        lista.push(Object.assign({ id: d.id }, resumo(d)));
        if (lista.length >= 500) break;
      }
      lista.sort((a, b) => String(b.em || "").localeCompare(String(a.em || "")));
      return responder(res, 200, { envios: lista });
    }
    if (acao === "ver") {
      const id = String(corpo.id || "");
      if (!ID_OK.test(id)) return responder(res, 400, { error: "Identificador do envio inválido." });
      const d = await lerDoc(id);
      if (!d) return responder(res, 404, { error: "Envio não encontrado." });
      return responder(res, 200, { envio: Object.assign({ id }, d) });
    }
    return responder(res, 400, { error: "Ação desconhecida." });
  } catch (e) {
    return responder(res, 500, { error: String((e && e.message) || e).slice(0, 240) });
  }
};

module.exports.lerDoc = lerDoc;
module.exports.listarEnvios = listarEnvios;
module.exports.gravarCamposEnvio = gravarCamposEnvio;
module.exports.tokenAbertura = tokenAbertura;
