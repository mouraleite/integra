/* Monitor do Conecta (10/12/2026): lê as conversas do dia no Dommus Conecta e aponta, para o administrador,
   quem ficou sem resposta e quem ficou irritado.
   - "Sem resposta" é calculado sem IA: a última mensagem é do cliente e está esperando há mais de 30 minutos.
   - Irritação (0 a 3), motivo, resumo e sugestão: Claude (Opus 5.5) lê as conversas em lotes; só as que mudaram
     desde a última análise (hash das mensagens).
   - Resultado na tabela conecta_monitor (só o administrador lê, Relacionamento > Base de conhecimento > Monitor).
   Rotas: conecta-monitor-rotina (cron a cada 2h no horário comercial, CRON_SECRET) e conecta-monitor
   (POST { acao: "rodar" }, só administrador). Chaves (Dommus, Anthropic) só na Vercel. */
"use strict";
const crypto = require("crypto");
const dommus = require("../../lib/dommus");
const { supabaseAdmin } = require("../../lib/supabase-admin");

const MODELO = "claude-opus-5-5";
const MAX_CONVERSAS = 60;
const LOTE = 10;
const MIN_SEM_RESPOSTA = 30;
const PRECO = { in: 4, out: 20, cacheLe: 0.2, cacheGrava: 5 };

const sb = () => supabaseAdmin();
function responder(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}
async function lerCorpo(req) {
  const partes = []; let total = 0;
  for await (const c of req) { total += c.length; if (total > 64 * 1024) throw new Error("Pedido grande demais."); partes.push(c); }
  return JSON.parse(Buffer.concat(partes).toString("utf8") || "{}");
}
function cronAutorizado(req) {
  const segredo = process.env.CRON_SECRET || process.env.WARMUP_SECRET || "";
  return !!segredo && String((req.headers && req.headers.authorization) || "") === "Bearer " + segredo;
}
function hojeIso() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
const idDe = (o) => (o && (o.id || o.id_atendimento || o.atendimento_id || (o.atendimento && o.atendimento.id))) || null;
const digitos = (s) => String(s || "").replace(/\D/g, "");
const mascarar = (t) => { const n = digitos(t); return n.length >= 10 ? "(" + n.slice(-11, -9) + ") " + n.slice(-9, -4) + "-" + n.slice(-4) : n; };

// Datas do Dommus vêm como "AAAA-MM-DD HH:MM:SS" no horário de Brasília (ou ISO).
function quando(v) {
  const s = String(v || "").trim();
  if (!s) return NaN;
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(s)) return Date.parse(s.replace(" ", "T") + (s.length === 16 ? ":00" : "") + "-03:00");
  return Date.parse(s);
}
const direcaoDe = (m) => /^(recebid|entrada|inbound$|in$)/i.test(String(m.direcao || m.sentido || "").trim()) ? "cliente" : "empresa";
function textoDe(m) {
  const t = m.conteudo != null ? m.conteudo : (m.texto != null ? m.texto : m.mensagem);
  if (typeof t === "string" && t.trim()) return t.trim();
  return "(arquivo ou mídia)";
}

// Situação da conversa sem IA: última mensagem, quem mandou e há quantos minutos o cliente espera.
function situacao(msgs, agora) {
  const L = msgs.map((m) => ({ quem: direcaoDe(m), em: quando(m.criado_em || m.data || m.data_hora), texto: textoDe(m) }))
    .filter((m) => Number.isFinite(m.em)).sort((a, b) => a.em - b.em);
  const ult = L[L.length - 1];
  if (!ult) return { L, ultima: null, direcao: "", minutos: 0, semResposta: false };
  const minutos = ult.quem === "cliente" ? Math.max(0, Math.round((agora - ult.em) / 60000)) : 0;
  return { L, ultima: ult.em, direcao: ult.quem, minutos, semResposta: ult.quem === "cliente" && minutos >= MIN_SEM_RESPOSTA };
}
function transcricao(L) {
  const hora = (t) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(new Date(t));
  let linhas = L.slice(-30).map((m) => hora(m.em) + " " + (m.quem === "cliente" ? "CLIENTE" : "EMPRESA") + ": " + m.texto.replace(/\s+/g, " ").slice(0, 400));
  while (linhas.join("\n").length > 4000 && linhas.length > 4) linhas = linhas.slice(1);
  return linhas.join("\n");
}
const hashDe = (L) => crypto.createHash("sha1").update(L.map((m) => m.quem + m.em + m.texto).join("|")).digest("hex").slice(0, 20);

const ESQUEMA = {
  type: "object", additionalProperties: false, required: ["conversas"],
  properties: { conversas: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "irritacao", "motivo", "resumo", "sugestao"],
    properties: { id: { type: "string" }, irritacao: { type: "integer", description: "0 calmo, 1 incomodado, 2 irritado, 3 muito irritado/ameaçando reclamar" },
      motivo: { type: "string" }, resumo: { type: "string" }, sugestao: { type: "string" } } } } }
};
const SISTEMA = "Você analisa conversas de WhatsApp entre clientes compradores de lotes e a central de relacionamento da Moura Leite Loteamentos. " +
  "Para cada conversa, devolva: irritacao (0 = calmo; 1 = incomodado ou impaciente; 2 = irritado, reclama, cobra resposta; 3 = muito irritado, ofende, ameaça Procon/Reclame Aqui/processo ou distrato), " +
  "motivo (o que deixou o cliente assim, em até 15 palavras; vazio se irritacao = 0), resumo (o assunto em uma frase curta) e sugestao (o próximo passo para a equipe, em uma frase curta e prática). " +
  "Considere só o que está escrito; não invente fatos. Escreva em português do Brasil. Nunca copie CPF, e-mail ou números de documento no texto.";

function custo(u) {
  if (!u) return 0;
  return ((u.input_tokens || 0) * PRECO.in + (u.output_tokens || 0) * PRECO.out + (u.cache_read_input_tokens || 0) * PRECO.cacheLe + (u.cache_creation_input_tokens || 0) * PRECO.cacheGrava) / 1e6;
}

async function analisarLote(itens, api) {
  const conteudo = itens.map((x) => "### Conversa " + x.id + (x.contato ? " (" + x.contato.split(" ")[0] + ")" : "") + "\n" + x.transcricao).join("\n\n");
  const r = await api.beta.messages.create({
    model: MODELO, max_tokens: 4000,
    betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
    output_config: { effort: "low", format: { type: "json_schema", schema: ESQUEMA } },
    system: [{ type: "text", text: SISTEMA, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: "Analise estas " + itens.length + " conversas de hoje e devolva uma entrada por conversa, com o mesmo id.\n\n" + conteudo }]
  });
  if (r.stop_reason === "refusal") return { porId: {}, usd: custo(r.usage) };
  const txt = (r.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
  let j = null;
  try { j = JSON.parse(txt); } catch (e) { j = null; }
  const porId = {};
  ((j && Array.isArray(j.conversas)) ? j.conversas : []).forEach((c) => {
    if (!c || !itens.some((x) => x.id === String(c.id))) return;
    const n = Math.round(Number(c.irritacao));
    porId[String(c.id)] = {
      irritacao: n >= 0 && n <= 3 ? n : 0,
      motivo: String(c.motivo || "").slice(0, 200), resumo: String(c.resumo || "").slice(0, 300), sugestao: String(c.sugestao || "").slice(0, 300)
    };
  });
  return { porId, usd: custo(r.usage) };
}

function clienteAnthropic() {
  const Anthropic = require("@anthropic-ai/sdk");
  const A = Anthropic.default || Anthropic;
  return new A({ maxRetries: 1, timeout: 40000 });
}

async function rodar(opts) {
  const o = opts || {};
  const D = o.dommus || dommus, banco = o.banco || sb(), agora = o.agora || Date.now();
  const hoje = o.hoje || hojeIso();
  const resumo = { conversas: 0, analisadas: 0, semResposta: 0, irritados: 0, erros: 0, custo_usd: 0 };
  const lista = await D.atendimentos(hoje, hoje, {});
  const ids = lista.map((a) => ({ a, id: idDe(a) })).filter((x) => x.id).slice(0, MAX_CONVERSAS);
  resumo.conversas = ids.length;
  if (!ids.length) return resumo;
  const ant = await banco.from("conecta_monitor").select("atendimento_id, hash, irritacao, motivo, resumo, sugestao").in("atendimento_id", ids.map((x) => String(x.id)));
  const porAnt = new Map(((ant && ant.data) || []).map((x) => [String(x.atendimento_id), x]));
  const linhas = [], paraIa = [];
  // A função tem 60 s: busca as conversas de 10 em 10 e chama a IA em paralelo.
  const detalhes = [];
  for (let i = 0; i < ids.length; i += 10) {
    const parte = ids.slice(i, i + 10);
    const r = await Promise.all(parte.map((x) => D.atendimento(x.id).then((at) => at, () => null)));
    parte.forEach((x, k) => detalhes.push({ a: x.a, id: x.id, at: r[k] }));
  }
  for (const { a, id, at } of detalhes) {
    if (!at) { resumo.erros++; continue; }
    const st = situacao(D.mensagensDe(at), agora);
    if (!st.L.length) continue;
    const h = hashDe(st.L), velho = porAnt.get(String(id));
    const base = at && typeof at === "object" ? at : a;
    const linha = {
      atendimento_id: String(id), data: hoje,
      contato: String(base.nome || a.nome || "").slice(0, 120) || null,
      telefone: mascarar(base.contato_atendimento || a.contato_atendimento || base.contato_destino || a.contato_destino) || null,
      canal: String(base.meio_comunicacao || a.meio_comunicacao || "whatsapp").slice(0, 40),
      situacao: String((base.situacao && (base.situacao.nome || base.situacao.descricao)) || base.situacao_nome || base.situacao || "").slice(0, 60) || null,
      responsavel: String((base.atendente && (base.atendente.nome || base.atendente)) || base.nome_atendente || base.usuario_responsavel || "").slice(0, 120) || null,
      ultima_msg_em: new Date(st.ultima).toISOString(), ultima_direcao: st.direcao,
      minutos_sem_resposta: st.minutos, sem_resposta: st.semResposta, hash: h
    };
    if (velho && velho.hash === h) Object.assign(linha, { irritacao: velho.irritacao || 0, motivo: velho.motivo, resumo: velho.resumo, sugestao: velho.sugestao });
    else paraIa.push({ id: String(id), contato: linha.contato || "", transcricao: transcricao(st.L), linha });
    linhas.push(linha);
  }
  if (paraIa.length && (o.api || process.env.ANTHROPIC_API_KEY)) {
    const api = o.api || clienteAnthropic();
    const lotes = [];
    for (let i = 0; i < paraIa.length; i += LOTE) lotes.push(paraIa.slice(i, i + LOTE));
    await Promise.all(lotes.map(async (lote) => {
      try {
        const { porId, usd } = await analisarLote(lote, api);
        resumo.custo_usd += usd;
        lote.forEach((x) => { const r = porId[x.id]; if (r) { Object.assign(x.linha, r, { analisado_em: new Date(agora).toISOString() }); resumo.analisadas++; } });
      } catch (e) { resumo.erros++; console.warn("[conecta-monitor] IA: " + String(e.message || e).slice(0, 200)); }
    }));
  }
  linhas.forEach((l) => { if (l.sem_resposta) resumo.semResposta++; if ((l.irritacao || 0) >= 2) resumo.irritados++; });
  if (linhas.length) {
    // Sem hash quando a IA não analisou: na próxima rodada tenta de novo.
    linhas.forEach((l) => { if (l.irritacao == null && !l.analisado_em) l.hash = null; });
    const up = await banco.from("conecta_monitor").upsert(linhas, { onConflict: "atendimento_id" });
    if (up && up.error) throw new Error(up.error.message);
  }
  resumo.custo_usd = Math.round(resumo.custo_usd * 1e5) / 1e5;
  try {
    await banco.from("configuracoes").upsert({ chave: "conecta_monitor_ultima", valor: Object.assign({ em: new Date(agora).toISOString() }, resumo) }, { onConflict: "chave" });
  } catch (e) {}
  return resumo;
}

async function handler(req, res) {
  if (/conecta-monitor-rotina/.test(String(req.url || ""))) {
    if (!cronAutorizado(req)) return responder(res, 401, { error: "Rotina não autorizada." });
    if (!dommus.configurada()) return responder(res, 200, { ok: true, pulado: "Dommus não configurado." });
    try { return responder(res, 200, { ok: true, resumo: await rodar() }); } catch (e) { return responder(res, 502, { error: String(e.message || e).slice(0, 300) }); }
  }
  if (String(req.method || "").toUpperCase() !== "POST") return responder(res, 405, { error: "Use POST." });
  let corpo;
  try { corpo = await lerCorpo(req); } catch (e) { return responder(res, 400, { error: e.message }); }
  let admin = false;
  try { admin = await require("../../lib/integra-auth").adminDoPedido(req); } catch (e) { admin = false; }
  if (!admin) return responder(res, 403, { error: "Só o administrador." });
  if (String(corpo.acao || "") !== "rodar") return responder(res, 400, { error: "Ação desconhecida." });
  if (!dommus.configurada()) return responder(res, 200, { ok: false, error: "O Dommus não está configurado na Vercel." });
  try { return responder(res, 200, { ok: true, resumo: await rodar() }); } catch (e) { return responder(res, 502, { error: String(e.message || e).slice(0, 300) }); }
}

module.exports = handler;
module.exports._teste = { situacao, transcricao, hashDe, rodar, quando };
