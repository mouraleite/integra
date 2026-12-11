/* Monitor do Conecta (10/12/2026): lê as conversas do dia no Dommus Conecta e aponta, para o administrador,
   quem ficou sem resposta e quem ficou irritado.
   - "Sem resposta" é calculado sem IA: a última mensagem é do cliente e está esperando há mais de 30 minutos.
   - Irritação (0 a 3), motivo, resumo e sugestão: Claude (Opus 5.5) lê as conversas em lotes; só as que mudaram
     desde a última análise (hash das mensagens).
   - Resultado na tabela conecta_monitor (só o administrador lê, Relacionamento > Base de conhecimento > Monitor).
   Rotas: conecta-monitor-rotina (cron a cada 2h no horário comercial, CRON_SECRET) e conecta-monitor
   (POST { acao: "rodar" }, só administrador). Chaves (Dommus, Anthropic) só na Vercel.
   11/12/2026, referências do projeto Sentinela (analyzer.py), adaptadas para o pós-venda:
   - sentimento (contente, neutro, insatisfeito, irritado) além da irritação 0 a 3;
   - atendimento sem IA: "sem_atendimento" (a empresa ainda não respondeu nada), "sem_resposta" (a última mensagem
     é do cliente há mais de 30 min), "aguardando_cliente" e "em_dia";
   - auditoria da conversa separada do humor do cliente: crítico (pergunta ou pedido de atendente ignorado,
     informação financeira inventada, mensagem repetida), atenção (resposta mecânica, sem continuidade) e saudável;
   - prova: um trecho curto copiado da conversa que justifica a nota;
   - sugestão só depois de conferir o que a equipe já fez (para não mandar repetir o que já foi feito);
   - proibido inventar valores, datas ou condições financeiras na sugestão.
   As colunas novas vêm da migration 202612112000; sem ela, grava só as colunas antigas. */
"use strict";
const crypto = require("crypto");
const dommus = require("../../lib/dommus");
const { supabaseAdmin } = require("../../lib/supabase-admin");

const MODELO = "claude-opus-5-5";
const MAX_CONVERSAS = 60;
const LOTE = 10;
const MIN_SEM_RESPOSTA = 30;
const COLUNAS_NOVAS = ["sentimento", "atendimento", "auditoria", "auditoria_motivo", "categoria", "prova"];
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
  if (!ult) return { L, ultima: null, direcao: "", minutos: 0, semResposta: false, atendimento: "" };
  const minutos = ult.quem === "cliente" ? Math.max(0, Math.round((agora - ult.em) / 60000)) : 0;
  const semResposta = ult.quem === "cliente" && minutos >= MIN_SEM_RESPOSTA;
  const empresaFalou = L.some((m) => m.quem === "empresa");
  const atendimento = !empresaFalou ? "sem_atendimento" : semResposta ? "sem_resposta" : ult.quem === "empresa" ? "aguardando_cliente" : "em_dia";
  return { L, ultima: ult.em, direcao: ult.quem, minutos, semResposta, atendimento };
}
function transcricao(L) {
  const hora = (t) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(new Date(t));
  let linhas = L.slice(-30).map((m) => hora(m.em) + " " + (m.quem === "cliente" ? "CLIENTE" : "EMPRESA") + ": " + m.texto.replace(/\s+/g, " ").slice(0, 400));
  while (linhas.join("\n").length > 4000 && linhas.length > 4) linhas = linhas.slice(1);
  return linhas.join("\n");
}
// Trecho de prova sem CPF/CNPJ, e-mail ou telefone.
function limparProva(t) {
  return String(t || "").replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[e-mail]").replace(/\(?\d[\d.\-\/() ]{7,}\d/g, "[número]").slice(0, 200);
}
const hashDe = (L) => crypto.createHash("sha1").update(L.map((m) => m.quem + m.em + m.texto).join("|")).digest("hex").slice(0, 20);

const SENTIMENTOS = ["contente", "neutro", "insatisfeito", "irritado"];
const AUDITORIAS = ["saudavel", "atencao", "critico"];
const CATEGORIAS = ["financeiro", "boleto", "quitacao", "contrato", "obra", "escritura", "distrato", "juridico", "venda", "outros"];
const ESQUEMA = {
  type: "object", additionalProperties: false, required: ["conversas"],
  properties: { conversas: { type: "array", items: { type: "object", additionalProperties: false,
    required: ["id", "acoes_ja_feitas", "sentimento", "irritacao", "motivo", "prova", "auditoria", "auditoria_motivo", "categoria", "resumo", "sugestao"],
    properties: { id: { type: "string" },
      acoes_ja_feitas: { type: "string", description: "O que a equipe já fez ou prometeu nesta conversa (rascunho para não repetir na sugestão)." },
      sentimento: { type: "string", enum: SENTIMENTOS },
      irritacao: { type: "integer", description: "0 calmo, 1 incomodado, 2 irritado, 3 muito irritado/ameaçando reclamar" },
      motivo: { type: "string" }, prova: { type: "string" },
      auditoria: { type: "string", enum: AUDITORIAS }, auditoria_motivo: { type: "string" },
      categoria: { type: "string", enum: CATEGORIAS },
      resumo: { type: "string" }, sugestao: { type: "string" } } } } }
};
const SISTEMA = "Você analisa conversas de WhatsApp entre clientes compradores de lotes e a central de relacionamento da Moura Leite Loteamentos. " +
  "Para cada conversa, devolva: irritacao (0 = calmo; 1 = incomodado ou impaciente; 2 = irritado, reclama, cobra resposta; 3 = muito irritado, ofende, ameaça Procon/Reclame Aqui/processo ou distrato), " +
  "motivo (o que deixou o cliente assim, em até 15 palavras; vazio se irritacao = 0), resumo (o assunto em uma frase curta) e sugestao (o próximo passo para a equipe, em uma frase curta e prática). " +
  "Considere só o que está escrito; não invente fatos. Escreva em português do Brasil. Nunca copie CPF, e-mail ou números de documento no texto.\n\n" +
  "Campos e regras (siga nesta ordem):\n" +
  "1. acoes_ja_feitas: antes de sugerir, liste o que a EMPRESA já fez ou prometeu na conversa (mandou boleto, explicou valor, pediu documento, prometeu retorno, transferiu para setor). Rascunho curto.\n" +
  "2. sentimento do CLIENTE, pelo tom das mensagens dele: contente (agradece, elogia, resolvido), neutro (só pergunta ou informa), insatisfeito (reclama, cobra, demonstra frustração sem agressividade), irritado (agressivo, ofende, ameaça). Coerência: irritado combina com irritacao 2 ou 3; contente e neutro com irritacao 0.\n" +
  "3. prova: um trecho curto (até 20 palavras) copiado literalmente de uma mensagem do cliente que justifica o sentimento; vazio se neutro. Tire números de documento, e-mail e telefone do trecho.\n" +
  "4. auditoria do ATENDIMENTO da empresa, independente do humor do cliente: " +
  "critico = o cliente perguntou algo ou pediu atendente/humano e a empresa ignorou ou respondeu outra coisa; a empresa informou valor, data, desconto ou condição financeira que parece inventada ou contraditória; mensagens automáticas repetidas sem resolver. " +
  "atencao = a empresa respondeu de forma mecânica ou genérica, prometeu retorno e não voltou, ou a conversa parou sem encaminhamento. " +
  "saudavel = respondeu o que foi perguntado, com próximo passo claro. Se a empresa ainda não falou, use atencao. auditoria_motivo: em até 15 palavras.\n" +
  "5. categoria do assunto: financeiro (parcelas, valores, reajuste), boleto (2ª via, boleto não chegou), quitacao (antecipação ou quitação), contrato, obra (andamento, infraestrutura), escritura, distrato (desistência ou cancelamento), juridico (processo, Procon, advogado), venda (interesse em comprar), outros.\n" +
  "6. sugestao: o próximo passo prático para a equipe, sem repetir o que está em acoes_ja_feitas. Nunca invente valores, datas, descontos ou condições: se precisar de um número, mande conferir no Integra/Sienge. Se o cliente está sem resposta, a sugestão é responder já, dizendo o quê.";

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
    const um = (v, lista, padrao) => lista.includes(String(v || "")) ? String(v) : padrao;
    porId[String(c.id)] = {
      irritacao: n >= 0 && n <= 3 ? n : 0,
      motivo: String(c.motivo || "").slice(0, 200), resumo: String(c.resumo || "").slice(0, 300), sugestao: String(c.sugestao || "").slice(0, 300),
      sentimento: um(c.sentimento, SENTIMENTOS, "neutro"), auditoria: um(c.auditoria, AUDITORIAS, "atencao"),
      auditoria_motivo: String(c.auditoria_motivo || "").slice(0, 200), categoria: um(c.categoria, CATEGORIAS, "outros"),
      prova: limparProva(c.prova)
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
  const resumo = { conversas: 0, analisadas: 0, semResposta: 0, semAtendimento: 0, irritados: 0, contentes: 0, criticos: 0, erros: 0, custo_usd: 0 };
  const lista = await D.atendimentos(hoje, hoje, {});
  const ids = lista.map((a) => ({ a, id: idDe(a) })).filter((x) => x.id).slice(0, MAX_CONVERSAS);
  resumo.conversas = ids.length;
  if (!ids.length) return resumo;
  let ant = await banco.from("conecta_monitor").select("atendimento_id, hash, irritacao, motivo, resumo, sugestao, " + COLUNAS_NOVAS.join(", ")).in("atendimento_id", ids.map((x) => String(x.id)));
  if (ant && ant.error) ant = await banco.from("conecta_monitor").select("atendimento_id, hash, irritacao, motivo, resumo, sugestao").in("atendimento_id", ids.map((x) => String(x.id)));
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
      minutos_sem_resposta: st.minutos, sem_resposta: st.semResposta, atendimento: st.atendimento, hash: h
    };
    if (velho && velho.hash === h) {
      Object.assign(linha, { irritacao: velho.irritacao || 0, motivo: velho.motivo, resumo: velho.resumo, sugestao: velho.sugestao });
      ["sentimento", "auditoria", "auditoria_motivo", "categoria", "prova"].forEach((k) => { if (velho[k] !== undefined) linha[k] = velho[k]; });
    }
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
  linhas.forEach((l) => {
    if (l.sem_resposta) resumo.semResposta++;
    if (l.atendimento === "sem_atendimento") resumo.semAtendimento++;
    if ((l.irritacao || 0) >= 2 || l.sentimento === "irritado") resumo.irritados++;
    if (l.sentimento === "contente") resumo.contentes++;
    if (l.auditoria === "critico") resumo.criticos++;
  });
  if (linhas.length) {
    // Sem hash quando a IA não analisou: na próxima rodada tenta de novo.
    linhas.forEach((l) => { if (l.irritacao == null && !l.analisado_em) l.hash = null; });
    let up = await banco.from("conecta_monitor").upsert(linhas, { onConflict: "atendimento_id" });
    // Banco ainda sem a migration 202612112000: grava só as colunas antigas.
    if (up && up.error && /column|coluna|schema cache/i.test(up.error.message || "")) {
      const velhas = linhas.map((l) => { const c = Object.assign({}, l); COLUNAS_NOVAS.forEach((k) => delete c[k]); return c; });
      up = await banco.from("conecta_monitor").upsert(velhas, { onConflict: "atendimento_id" });
    }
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
module.exports._teste = { situacao, transcricao, hashDe, rodar, quando, limparProva, analisarLote };
