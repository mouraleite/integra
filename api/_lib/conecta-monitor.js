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
     é do cliente há mais de 30 min), "aguardando_cliente", "em_dia" e "encerrado" (a última mensagem é a nota da pesquisa);
   - auditoria da conversa separada do humor do cliente: crítico (pergunta ou pedido de atendente ignorado,
     informação financeira inventada, mensagem repetida), atenção (resposta mecânica, sem continuidade) e saudável;
   - prova: um trecho curto copiado da conversa que justifica a nota;
   - sugestão só depois de conferir o que a equipe já fez (para não mandar repetir o que já foi feito);
   - proibido inventar valores, datas ou condições financeiras na sugestão.
   As colunas novas vêm da migration 202612112000; sem ela, grava só as colunas antigas.
   11/12/2026 (2): área da conversa (cobrança × relacionamento) pelo perfil do cadastro do atendente no Integra
   (deParaAtendentes do dommus_config ou nome igual); nota do atendimento pela IA (0 a 10); nota que o cliente deu
   na pesquisa de satisfação (campo do atendimento ou "de 1 a 5"/"de 0 a 10" seguido de um número); rascunho de
   resposta pela IA, que o operador revisa e envia pelo Conecta (nada sai sem o clique). Leitura só pelo servidor:
   o administrador vê tudo, os supervisores a sua área (perfil SUPERVISOR/GERENTE/COORDENADOR da área ou a lista
   configuracoes.conecta_monitor_acesso). Colunas da migration 202612112100. */
"use strict";
const crypto = require("crypto");
const dommus = require("../../lib/dommus");
const { supabaseAdmin } = require("../../lib/supabase-admin");

const Modelos = require("../../lib/claude-modelos");
const MAX_CONVERSAS = 60;
const LOTE = 10;
const MIN_SEM_RESPOSTA = 30;
const COLUNAS_NOVAS = ["sentimento", "atendimento", "auditoria", "auditoria_motivo", "categoria", "prova"];
const COLUNAS_AREA = ["area", "responsavel_email", "nota_atendimento", "nota_cliente", "nota_cliente_escala", "nota_cliente_origem",
  "rascunho_ia", "texto_enviado", "respondido_por", "respondido_em"];
const AREAS = ["cobranca", "relacionamento", "outros", "sem_area"];
const JANELA_WHATS_MS = 24 * 3600 * 1000;

const sb = () => supabaseAdmin();
function responder_(res, status, obj) {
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

const normal = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z ]/g, " ").replace(/\s+/g, " ").trim();
const ehColunaFaltando = (e) => /column|coluna|schema cache/i.test(String((e && e.message) || ""));

// Área pelo perfil do cadastro do Integra (Configurações > Usuários).
function areaDoPerfil(perfil) {
  const p = normal(perfil);
  if (/COBRAN/.test(p)) return "cobranca";
  if (/RELACIONAMENTO/.test(p)) return "relacionamento";
  return p ? "outros" : "sem_area";
}
const ehSupervisor = (perfil) => /SUPERVIS|GERENT|COORDEN/.test(normal(perfil));
// Primeiro e último nome, para casar o atendente do Conecta com o cadastro.
const chaveNome = (t) => { const w = normal(t).split(" ").filter((x) => x.length > 1 && !/^(DA|DE|DO|DAS|DOS|E)$/.test(x)); return w.length ? w[0] + " " + w[w.length - 1] : ""; };

// Cadastro dos usuários + de-para do Conecta + lista de supervisores. Sem nada de dados pessoais além de nome/e-mail/perfil.
async function carregarEquipe(banco) {
  const eq = { usuarios: [], porEmail: new Map(), porNome: new Map(), dePara: new Map(), acesso: { cobranca: [], relacionamento: [] } };
  try {
    const r = await banco.from("usuarios").select("nome, email, login_email, perfil, status").limit(5000);
    ((r && r.data) || []).filter((u) => normal(u.status || "ATIVO") !== "INATIVO" && u.email).forEach((u) => {
      const x = { nome: String(u.nome || ""), email: String(u.email).toLowerCase().trim(), perfil: String(u.perfil || ""), area: areaDoPerfil(u.perfil) };
      eq.usuarios.push(x); eq.porEmail.set(x.email, x);
      if (u.login_email) eq.porEmail.set(String(u.login_email).toLowerCase().trim(), eq.porEmail.get(String(u.login_email).toLowerCase().trim()) || x);
      const k = chaveNome(x.nome); if (k) eq.porNome.set(k, eq.porNome.has(k) ? null : x); // nome repetido: não casa
    });
  } catch (e) {}
  try {
    const c = await banco.from("configuracoes").select("chave, valor").in("chave", ["dommus_config", "conecta_monitor_acesso"]);
    ((c && c.data) || []).forEach((row) => {
      let v = row.valor; if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = {}; } }
      if (row.chave === "dommus_config" && v && v.deParaAtendentes) Object.entries(v.deParaAtendentes).forEach(([em, at]) => { if (at) eq.dePara.set(normal(at), String(em).toLowerCase()); });
      if (row.chave === "conecta_monitor_acesso" && v) ["cobranca", "relacionamento"].forEach((a) => { eq.acesso[a] = (Array.isArray(v[a]) ? v[a] : []).map((x) => String(x).toLowerCase().trim()).filter(Boolean); });
    });
  } catch (e) {}
  return eq;
}
// Atendente do Conecta → usuário do Integra (de-para primeiro, depois primeiro + último nome).
function resolverResponsavel(nome, eq) {
  if (!nome) return { email: null, area: "sem_area" };
  const em = eq.dePara.get(normal(nome));
  const u = (em && eq.porEmail.get(em)) || eq.porNome.get(chaveNome(nome)) || null;
  return u ? { email: u.email, area: u.area } : { email: em || null, area: "sem_area" };
}

/* Nota que o cliente deu no fim do atendimento (pesquisa de satisfação). O formato do Dommus não é documentado:
   1) campo do atendimento (avaliacao, nota, nps, pesquisa, satisfacao…); 2) a empresa/robô pergunta "de 1 a 5" ou
   "de 0 a 10" (ou "avalie", "pesquisa de satisfação") e a mensagem seguinte do cliente é só um número na escala. */
function notaClienteDe(at, L) {
  const vistos = new Set();
  const procurar = (o, prof) => {
    if (!o || typeof o !== "object" || prof > 2 || vistos.has(o)) return null;
    vistos.add(o);
    for (const [k, v] of Object.entries(o)) {
      if (!/avalia|nota|nps|pesquisa|satisfa/i.test(k)) continue;
      if (v && typeof v === "object") { const r = procurar(v, prof + 1); if (r) return r; continue; }
      const n = Number(String(v == null ? "" : v).replace(",", "."));
      if (v !== "" && v != null && Number.isFinite(n) && n >= 0 && n <= 10) return { nota: n, escala: /nps/i.test(k) || n > 5 ? 10 : 5, origem: "campo:" + k.slice(0, 40) };
    }
    for (const v of Object.values(o)) if (v && typeof v === "object" && !Array.isArray(v)) { const r = procurar(v, prof + 1); if (r) return r; }
    return null;
  };
  const doCampo = procurar(at, 0);
  if (doCampo) return doCampo;
  for (let i = (L || []).length - 1; i > 0; i--) {
    const m = L[i];
    if (m.quem !== "cliente") continue;
    const num = String(m.texto || "").trim().match(/^(\d{1,2})(?:[.,]0)?\s*(?:estrelas?|pontos?)?[.!]?$/i);
    if (!num) continue;
    const pergunta = L.slice(Math.max(0, i - 3), i).reverse().find((x) => x.quem === "empresa");
    if (!pergunta) continue;
    const t = String(pergunta.texto || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ");
    const escala = /\b0 A 10\b|\bZERO A DEZ\b/.test(t) ? 10 : /\b1 A 5\b|\bUM A CINCO\b|ESTRELA/.test(t) ? 5 : (/AVALI|PESQUISA|SATISFA|NOTA/.test(t) ? 5 : 0);
    if (!escala) continue;
    const n = Number(num[1]);
    if (n >= (escala === 10 ? 0 : 1) && n <= escala) return { nota: n, escala, origem: "mensagem", ultima: i === L.length - 1 };
  }
  return null;
}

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
    required: ["id", "acoes_ja_feitas", "sentimento", "irritacao", "motivo", "prova", "auditoria", "auditoria_motivo", "nota_atendimento", "nota_cliente", "categoria", "resumo", "sugestao"],
    properties: { id: { type: "string" },
      acoes_ja_feitas: { type: "string", description: "O que a equipe já fez ou prometeu nesta conversa (rascunho para não repetir na sugestão)." },
      sentimento: { type: "string", enum: SENTIMENTOS },
      irritacao: { type: "integer", description: "0 calmo, 1 incomodado, 2 irritado, 3 muito irritado/ameaçando reclamar" },
      motivo: { type: "string" }, prova: { type: "string" },
      auditoria: { type: "string", enum: AUDITORIAS }, auditoria_motivo: { type: "string" },
      nota_atendimento: { type: "integer", description: "0 a 10 para o atendimento da empresa; -1 se a empresa ainda não falou" },
      nota_cliente: { type: "integer", description: "Nota que o próprio cliente deu na pesquisa de satisfação, se aparece na conversa; -1 se não" },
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
  "5. nota_atendimento (0 a 10), régua objetiva: comece em 10 e desconte: pergunta do cliente ou pedido de atendente ignorado (-4); valor, data ou condição financeira que parece inventada ou contraditória (-4); cliente esperando muito sem retorno (-2); resposta mecânica ou genérica que não resolve (-2); prometeu retornar e não voltou (-2); terminou sem próximo passo claro (-1). Mínimo 0. Coerência: auditoria critico = nota até 4; saudavel = nota 7 ou mais. Se a empresa ainda não escreveu nada, -1. " +
  "nota_cliente: só se o cliente respondeu uma pesquisa de satisfação com um número; senão -1.\n" +
  "5b. categoria do assunto: financeiro (parcelas, valores, reajuste), boleto (2ª via, boleto não chegou), quitacao (antecipação ou quitação), contrato, obra (andamento, infraestrutura), escritura, distrato (desistência ou cancelamento), juridico (processo, Procon, advogado), venda (interesse em comprar), outros.\n" +
  "6. sugestao: o próximo passo prático para a equipe, sem repetir o que está em acoes_ja_feitas. Nunca invente valores, datas, descontos ou condições: se precisar de um número, mande conferir no Integra/Sienge. Se o cliente está sem resposta, a sugestão é responder já, dizendo o quê.";

let _modeloCusto = null;
function custo(u, modelo) {
  if (!u) return 0;
  return Modelos.custo(u, modelo || _modeloCusto);
}

async function analisarLote(itens, api) {
  const conteudo = itens.map((x) => "### Conversa " + x.id + (x.contato ? " (" + x.contato.split(" ")[0] + ")" : "") + "\n" + x.transcricao).join("\n\n");
  const mp = (await Modelos.para("conecta")).p;
  const r = await api.beta.messages.create({
    ...mp, max_tokens: 4000,
    output_config: { effort: "low", format: { type: "json_schema", schema: ESQUEMA } },
    system: [{ type: "text", text: SISTEMA, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: "Analise estas " + itens.length + " conversas de hoje e devolva uma entrada por conversa, com o mesmo id.\n\n" + conteudo }]
  });
  _modeloCusto = r.model || mp.model;
  await require("../../lib/claude-uso").registrar("conecta_monitor", r.usage, _modeloCusto);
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
    const na = Math.round(Number(c.nota_atendimento));
    let nota = Number.isFinite(na) && na >= 0 ? Math.min(10, na) : null;
    if (nota != null && porId[String(c.id)].auditoria === "critico") nota = Math.min(nota, 4);
    if (nota != null && porId[String(c.id)].auditoria === "saudavel") nota = Math.max(nota, 7);
    porId[String(c.id)].nota_atendimento = nota;
    const nc = Math.round(Number(c.nota_cliente));
    if (Number.isFinite(nc) && nc >= 0 && nc <= 10) porId[String(c.id)].nota_cliente_ia = nc;
  });
  return { porId, usd: custo(r.usage) };
}

function clienteAnthropic() {
  const Anthropic = require("@anthropic-ai/sdk");
  const A = Anthropic.default || Anthropic;
  return new A({ maxRetries: 1, timeout: 40000 });
}

// Banco sem as migrations 202612112100 / 202612112000: tenta de novo sem as colunas novas (primeiro só as da área).
const tirar = (l, sem) => { const c = Object.assign({}, l); sem.forEach((k) => delete c[k]); return c; };
async function comColunas(fn) {
  let r = await fn([]);
  if (r && r.error && ehColunaFaltando(r.error)) r = await fn(COLUNAS_AREA);
  if (r && r.error && ehColunaFaltando(r.error)) r = await fn(COLUNAS_AREA.concat(COLUNAS_NOVAS));
  return r;
}

async function rodar(opts) {
  const o = opts || {};
  const D = o.dommus || dommus, banco = o.banco || sb(), agora = o.agora || Date.now();
  const hoje = o.hoje || hojeIso();
  const resumo = { conversas: 0, analisadas: 0, semResposta: 0, semAtendimento: 0, irritados: 0, contentes: 0, criticos: 0, erros: 0, custo_usd: 0, porArea: {}, camposAtendimento: [] };
  const equipe = o.equipe || await carregarEquipe(banco);
  const campos = new Set();
  const lista = await D.atendimentos(hoje, hoje, {});
  // 14/12/2026: a API do Dommus não devolve o texto das conversas, mas filtra as que têm mensagem que a equipe
  // ainda não leu. Não lida há mais de 30 min (pela última movimentação) = cliente esperando resposta.
  // Inclui as de ontem que continuam sem leitura.
  const naoLidas = new Set();
  try {
    const ontem = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(Date.parse(hoje + "T12:00:00-03:00") - 864e5));
    const nl = await D.atendimentos(ontem, hoje, { somente_nao_lidas: "true" });
    (nl || []).forEach((a) => { const id = idDe(a); if (!id) return; naoLidas.add(String(id)); if (!lista.some((x) => String(idDe(x)) === String(id))) lista.push(a); });
    resumo.naoLidas = naoLidas.size;
  } catch (e) { resumo.erroNaoLidas = String(e.message || e).slice(0, 120); }
  const ids = lista.map((a) => ({ a, id: idDe(a) })).filter((x) => x.id)
    .sort((x, y) => (naoLidas.has(String(y.id)) - naoLidas.has(String(x.id)))).slice(0, MAX_CONVERSAS);
  resumo.conversas = ids.length;
  if (!ids.length) return resumo;
  const IA_CAMPOS = ["sentimento", "auditoria", "auditoria_motivo", "categoria", "prova", "nota_atendimento"];
  let ant = await banco.from("conecta_monitor").select("atendimento_id, hash, irritacao, motivo, resumo, sugestao, " + IA_CAMPOS.join(", ")).in("atendimento_id", ids.map((x) => String(x.id)));
  if (ant && ant.error) ant = await banco.from("conecta_monitor").select("atendimento_id, hash, irritacao, motivo, resumo, sugestao, " + COLUNAS_NOVAS.join(", ")).in("atendimento_id", ids.map((x) => String(x.id)));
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
  // 11/12/2026: quando o detalhe não traz as mensagens, tenta as rotas de conteúdo (a que funcionar é reaproveitada).
  let rotaMsg = null, semMsg = 0;
  const tentativas = {};
  for (const x of detalhes) {
    if (!x.at || D.mensagensDe(x.at).length || typeof D.conteudoAtendimento !== "function") continue;
    if (!rotaMsg && Object.keys(tentativas).length && semMsg >= 2) break;
    try {
      const c = await D.conteudoAtendimento(x.id, rotaMsg);
      Object.assign(tentativas, c.tentativas || {});
      if (c.mensagens.length) { x.msgs = c.mensagens; rotaMsg = c.rota; } else semMsg++;
    } catch (e) { semMsg++; }
  }
  if (rotaMsg) resumo.rotaMensagens = rotaMsg;
  if (Object.keys(tentativas).length) resumo.tentativasMensagens = tentativas;
  for (const { a, id, at, msgs } of detalhes) {
    if (!at) { resumo.erros++; continue; }
    if (at && typeof at === "object") Object.keys(at).forEach((k) => { if (campos.size < 80) campos.add(k.slice(0, 40)); });
    const st = situacao(msgs || D.mensagensDe(at), agora);
    if (!st.L.length) {
      resumo.semMensagens = (resumo.semMensagens || 0) + 1;
      if (!resumo.formato && typeof D.formatoDe === "function") resumo.formato = D.formatoDe(at);
      // 11/12/2026: a API do Dommus não devolve o texto. A conversa entra na lista com o que o cabeçalho traz
      // (atendente, área, situação, última movimentação), marcada "sem_texto"; a IA não avalia.
      const b = at && typeof at === "object" ? at : a;
      const quando = Date.parse(b.atualizado_em || b.dtatendimento || b.criado_em || "") || agora;
      const sl = {
        atendimento_id: String(id), data: hoje,
        contato: String(b.nome || a.nome || "").slice(0, 120) || null,
        telefone: mascarar(b.contato_atendimento || a.contato_atendimento || b.contato_destino || a.contato_destino) || null,
        canal: String(b.meio_comunicacao || a.meio_comunicacao || "whatsapp").slice(0, 40),
        situacao: String((b.situacao && (b.situacao.nome || b.situacao.descricao)) || b.situacao_nome || b.situacao || "").slice(0, 60) || null,
        responsavel: String((b.atendente && (b.atendente.nome || b.atendente)) || b.nome_atendente || b.usuario_responsavel || "").slice(0, 120) || null,
        ultima_msg_em: new Date(quando).toISOString(), ultima_direcao: "sem_texto",
        // A tabela só aceita os estados conhecidos em "atendimento": sem texto fica nulo e a marca vai em ultima_direcao.
        minutos_sem_resposta: null, sem_resposta: false, atendimento: null, hash: "sem_texto", irritacao: 0
      };
      const espera = Math.max(0, Math.round((agora - quando) / 60000));
      if (naoLidas.has(String(id)) && espera >= MIN_SEM_RESPOSTA && !(b.finalizado_em)) {
        Object.assign(sl, { ultima_direcao: "nao_lida", sem_resposta: true, minutos_sem_resposta: espera, atendimento: "sem_resposta" });
      }
      const r2 = resolverResponsavel(sl.responsavel, equipe);
      sl.responsavel_email = r2.email; sl.area = r2.area;
      linhas.push(sl);
      continue;
    }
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
    const resp = resolverResponsavel(linha.responsavel, equipe);
    linha.responsavel_email = resp.email; linha.area = resp.area;
    const nc = notaClienteDe(at, st.L);
    if (nc) Object.assign(linha, { nota_cliente: nc.nota, nota_cliente_escala: nc.escala, nota_cliente_origem: nc.origem });
    // A última mensagem do cliente é a nota da pesquisa: o atendimento acabou, não está "sem resposta".
    if (nc && nc.origem === "mensagem" && nc.ultima) Object.assign(linha, { sem_resposta: false, minutos_sem_resposta: 0, atendimento: "encerrado" });
    if (velho && velho.hash === h) {
      Object.assign(linha, { irritacao: velho.irritacao || 0, motivo: velho.motivo, resumo: velho.resumo, sugestao: velho.sugestao });
      IA_CAMPOS.forEach((k) => { if (velho[k] !== undefined) linha[k] = velho[k]; });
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
        lote.forEach((x) => {
          const r = porId[x.id]; if (!r) return;
          const { nota_cliente_ia, ...resto } = r;
          Object.assign(x.linha, resto, { analisado_em: new Date(agora).toISOString() });
          if (x.linha.atendimento === "sem_atendimento") x.linha.nota_atendimento = null;
          if (x.linha.nota_cliente == null && nota_cliente_ia != null) Object.assign(x.linha, { nota_cliente: nota_cliente_ia, nota_cliente_escala: nota_cliente_ia > 5 ? 10 : 5, nota_cliente_origem: "ia" });
          resumo.analisadas++;
        });
      } catch (e) { resumo.erros++; console.warn("[conecta-monitor] IA: " + String(e.message || e).slice(0, 200)); }
    }));
  }
  linhas.forEach((l) => {
    if (l.ultima_direcao === "sem_texto" || l.ultima_direcao === "nao_lida") resumo.semTexto = (resumo.semTexto || 0) + 1;
    if (l.ultima_direcao === "nao_lida") resumo.naoLidasEsperando = (resumo.naoLidasEsperando || 0) + 1;
    if (l.sem_resposta) resumo.semResposta++;
    if (l.atendimento === "sem_atendimento") resumo.semAtendimento++;
    if ((l.irritacao || 0) >= 2 || l.sentimento === "irritado") resumo.irritados++;
    if (l.sentimento === "contente") resumo.contentes++;
    if (l.auditoria === "critico") resumo.criticos++;
    const a = resumo.porArea[l.area || "sem_area"] = resumo.porArea[l.area || "sem_area"] || { conversas: 0, semResposta: 0, irritados: 0 };
    a.conversas++; if (l.sem_resposta || l.atendimento === "sem_atendimento") a.semResposta++; if ((l.irritacao || 0) >= 2) a.irritados++;
  });
  resumo.camposAtendimento = Array.from(campos).sort();
  if (resumo.semMensagens) console.warn("[conecta-monitor] sem mensagens em " + resumo.semMensagens + " de " + resumo.conversas + " conversas; rotas: " + JSON.stringify(resumo.tentativasMensagens || {}));
  if (linhas.length) {
    // Sem hash quando a IA não analisou: na próxima rodada tenta de novo.
    linhas.forEach((l) => { if (l.irritacao == null && !l.analisado_em) l.hash = null; });
    const up = await comColunas((sem) => banco.from("conecta_monitor").upsert(linhas.map((l) => tirar(l, sem)), { onConflict: "atendimento_id" }));
    if (up && up.error) throw new Error(up.error.message);
  }
  resumo.custo_usd = Math.round(resumo.custo_usd * 1e5) / 1e5;
  try {
    await banco.from("configuracoes").upsert({ chave: "conecta_monitor_ultima", valor: Object.assign({ em: new Date(agora).toISOString() }, resumo) }, { onConflict: "chave" });
  } catch (e) {}
  return resumo;
}

/* ---------- Quem vê: administrador (tudo) e supervisores (a sua área) ---------- */
async function papelDe(req, banco, equipe, o) {
  const email = String((req && req.integraEmail) || "").toLowerCase().trim();
  let admin = false;
  try { admin = o && o.admin != null ? !!o.admin : await require("../../lib/integra-auth").adminDoPedido(req); } catch (e) { admin = false; }
  if (admin) return { email, admin: true, areas: AREAS.slice() };
  const u = equipe.porEmail.get(email);
  const areas = new Set();
  if (u && ehSupervisor(u.perfil) && (u.area === "cobranca" || u.area === "relacionamento")) areas.add(u.area);
  ["cobranca", "relacionamento"].forEach((a) => { if (equipe.acesso[a].includes(email)) areas.add(a); });
  return { email, admin: false, areas: Array.from(areas) };
}
const podeLinha = (papel, l) => papel.admin || papel.areas.includes(l.area || "sem_area") || (!!papel.email && String(l.responsavel_email || "").toLowerCase() === papel.email);

async function linhaPorId(banco, id) {
  const r = await banco.from("conecta_monitor").select("*").eq("id", String(id || "")).maybeSingle();
  if (r && r.error) throw new Error(r.error.message);
  return (r && r.data) || null;
}
async function atualizarLinha(banco, id, campos) {
  const r = await comColunas((sem) => banco.from("conecta_monitor").update(tirar(campos, sem)).eq("id", String(id)));
  if (r && r.error) throw new Error(r.error.message);
}

/* ---------- Rascunho de resposta pela IA (o operador revisa e envia) ---------- */
const ESQUEMA_RASCUNHO = { type: "object", additionalProperties: false, required: ["texto", "conferir"],
  properties: { texto: { type: "string" }, conferir: { type: "array", items: { type: "string" } } } };
function sistemaRascunho(cfgOri, cfgAss) {
  const ia = require("./cliente-ia");
  const regras = ia.ROTEIRO.filter((x) => ["veracidade", "limites", "privacidade", "dados_sensiveis", "fora_escopo", "sem_juros"].includes(x.id)).map((x) => "- " + x.titulo + ": " + x.texto).join("\n");
  return "Você escreve um RASCUNHO de resposta de WhatsApp para um operador da central da Moura Leite Loteamentos (cobrança ou relacionamento) enviar a um cliente comprador de lote, pelo Dommus Conecta. O operador revisa antes de enviar.\n" +
    "Como escrever: português do Brasil, cordial e objetivo, no máximo 600 caracteres, sem emojis em excesso, sem assinatura (o Conecta já mostra o atendente). Responda o que o cliente perguntou por último e diga o próximo passo.\n" +
    "Regra mais importante: NUNCA informe valor, saldo, data de vencimento, desconto, prazo de obra ou de escritura, protocolo ou qualquer número que não esteja escrito na conversa. Onde a resposta precisar de uma informação que só o operador tem (consultar no Integra/Sienge), escreva no texto um marcador [CONFERIR: o que conferir] e liste o mesmo item em conferir. O operador troca o marcador antes de enviar.\n" +
    "Não repita o que a empresa já disse na conversa. Não peça CPF, senha ou documentos pelo WhatsApp. Se o cliente pediu para falar com um atendente, diga que a pessoa da equipe já está cuidando.\n\n" +
    "Regras do assistente da Moura Leite que também valem aqui:\n" + regras +
    (ia.textoOrientacoes(cfgOri) ? "\n\n" + ia.textoOrientacoes(cfgOri) : "") + (ia.textoAssuntos(cfgAss) ? "\n\n" + ia.textoAssuntos(cfgAss) : "");
}
async function lerConfigJson(banco, chave) {
  try {
    const r = await banco.from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
    let v = r && r.data ? r.data.valor : null;
    if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
    return v && typeof v === "object" ? v : {};
  } catch (e) { return {}; }
}
// Mensagens do atendimento: do detalhe ou, se não vierem, da rota de conteúdo que a última rodada achou.
async function msgsDo(D, banco, id, at) {
  const m = D.mensagensDe(at);
  if (m.length || typeof D.conteudoAtendimento !== "function") return m;
  const u = banco ? await lerConfigJson(banco, "conecta_monitor_ultima") : {};
  try { return (await D.conteudoAtendimento(id, u.rotaMensagens || null)).mensagens; } catch (e) { return []; }
}
async function rascunho(linha, o) {
  const D = o.dommus || dommus, banco = o.banco;
  const at = await D.atendimento(linha.atendimento_id);
  const st = situacao(await msgsDo(D, banco, linha.atendimento_id, at), o.agora || Date.now());
  if (!st.L.length) { const e = new Error("A conversa não tem mensagens."); e.http = 400; throw e; }
  const [ori, ass] = await Promise.all([lerConfigJson(banco, "settings/ia_orientacoes"), lerConfigJson(banco, "settings/ia_assuntos")]);
  const api = o.api || clienteAnthropic();
  const mp = (await Modelos.para("conecta_rascunho")).p;
  const r = await api.beta.messages.create({
    ...mp, max_tokens: 2000,
    output_config: { effort: "low", format: { type: "json_schema", schema: ESQUEMA_RASCUNHO } },
    system: [{ type: "text", text: sistemaRascunho(ori, ass), cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: "Conversa (" + (linha.contato ? "cliente " + String(linha.contato).split(" ")[0] : "cliente") + (linha.area && linha.area !== "sem_area" ? ", área " + linha.area : "") + "):\n" + transcricao(st.L) + "\n\nEscreva o rascunho da próxima mensagem da empresa." }]
  });
  await require("../../lib/claude-uso").registrar("conecta_monitor", r.usage, r.model || mp.model);
  if (r.stop_reason === "refusal") { const e = new Error("A IA não escreveu um rascunho para esta conversa."); e.http = 422; throw e; }
  let j = null;
  try { j = JSON.parse((r.content || []).filter((b) => b.type === "text").map((b) => b.text).join("")); } catch (e) { j = null; }
  const texto = String((j && j.texto) || "").trim().slice(0, 1500);
  if (!texto) { const e = new Error("A IA não devolveu texto."); e.http = 502; throw e; }
  await atualizarLinha(banco, linha.id, { rascunho_ia: texto }).catch(() => {});
  return { texto, conferir: (j && Array.isArray(j.conferir) ? j.conferir : []).map((x) => String(x).slice(0, 200)).slice(0, 10), custo_usd: Math.round(custo(r.usage) * 1e5) / 1e5, ultimaCliente: st.L.filter((m) => m.quem === "cliente").pop() ? new Date(st.L.filter((m) => m.quem === "cliente").pop().em).toISOString() : null };
}
async function responder(linha, texto, papel, o) {
  const D = o.dommus || dommus, banco = o.banco, agora = o.agora || Date.now();
  const t = String(texto || "").trim();
  const erro = (m, http) => { const e = new Error(m); e.http = http || 400; throw e; };
  if (!t) erro("Escreva a mensagem.");
  if (t.length > 2000) erro("Mensagem longa demais (máximo 2000 caracteres).");
  if (/\[CONFERIR/i.test(t)) erro("Troque os marcadores [CONFERIR: …] pela informação conferida antes de enviar.");
  const at = await D.atendimento(linha.atendimento_id);
  const L = situacao(await msgsDo(D, banco, linha.atendimento_id, at), agora).L;
  const ultCli = L.filter((m) => m.quem === "cliente").pop();
  if (!ultCli || agora - ultCli.em > JANELA_WHATS_MS) erro("Passaram mais de 24 horas da última mensagem do cliente: o WhatsApp só aceita template. Use o botão de WhatsApp (templates) da ficha do cliente.", 409);
  await D.enviarTexto(linha.atendimento_id, t);
  const campos = { texto_enviado: t, respondido_por: papel.email || "operador", respondido_em: new Date(agora).toISOString(), tratado: true, tratado_por: papel.email || "operador", tratado_em: new Date(agora).toISOString() };
  await atualizarLinha(banco, linha.id, campos).catch((e) => console.warn("[conecta-monitor] gravar resposta: " + e.message));
  return campos;
}

// Atendentes vistos nas conversas que ainda não casaram com um usuário do Integra (para o admin ligar).
function atendentesSemVinculo(linhas) {
  const m = new Map();
  linhas.forEach((l) => { if (l.responsavel && !l.responsavel_email) m.set(l.responsavel, (m.get(l.responsavel) || 0) + 1); });
  return Array.from(m.entries()).map(([nome, conversas]) => ({ nome, conversas })).sort((a, b) => b.conversas - a.conversas);
}
async function vincular(banco, atendente, email) {
  const nome = String(atendente || "").trim().slice(0, 120), em = String(email || "").trim().toLowerCase();
  if (!nome) { const e = new Error("Informe o atendente do Conecta."); e.http = 400; throw e; }
  const v = await lerConfigJson(banco, "dommus_config");
  const dp = Object.assign({}, v.deParaAtendentes || {});
  Object.keys(dp).forEach((k) => { if (normal(dp[k]) === normal(nome)) delete dp[k]; });
  if (em) { if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { const e = new Error("E-mail inválido."); e.http = 400; throw e; } dp[em] = nome; }
  const r = await banco.from("configuracoes").upsert({ chave: "dommus_config", valor: Object.assign({}, v, { deParaAtendentes: dp }) }, { onConflict: "chave" });
  if (r && r.error) throw new Error(r.error.message);
  // Reaplica a área nas conversas de hoje desse atendente.
  const eq = await carregarEquipe(banco);
  const resp = resolverResponsavel(nome, eq);
  await comColunas((sem) => banco.from("conecta_monitor").update(tirar({ responsavel_email: resp.email, area: resp.area }, sem)).eq("responsavel", nome)).catch(() => {});
  return resp;
}

async function handler(req, res, opts) {
  const o = opts || {};
  if (/conecta-monitor-rotina/.test(String(req.url || ""))) {
    if (!cronAutorizado(req)) return responder_(res, 401, { error: "Rotina não autorizada." });
    if (!dommus.configurada()) return responder_(res, 200, { ok: true, pulado: "Dommus não configurado." });
    try { return responder_(res, 200, { ok: true, resumo: await rodar() }); }
    catch (e) {
      // 14/12/2026: o erro da rotina fica no log e na tela (antes sumia no 502).
      const msg = String(e.message || e).slice(0, 300);
      console.warn("[conecta-monitor] rotina falhou: " + msg);
      try { await sb().from("configuracoes").upsert({ chave: "conecta_monitor_ultima", valor: { em: new Date().toISOString(), erro: msg } }, { onConflict: "chave" }); } catch (x) {}
      return responder_(res, 502, { error: msg });
    }
  }
  if (String(req.method || "").toUpperCase() !== "POST") return responder_(res, 405, { error: "Use POST." });
  let corpo;
  try { corpo = await lerCorpo(req); } catch (e) { return responder_(res, 400, { error: e.message }); }
  const banco = o.banco || sb();
  try {
    const equipe = o.equipe || await carregarEquipe(banco);
    const papel = await papelDe(req, banco, equipe, o);
    const acao = String(corpo.acao || "");
    const precisaAdmin = () => { if (!papel.admin) { const e = new Error("Só o administrador."); e.http = 403; throw e; } };
    if (acao === "listar") {
      if (!papel.admin && !papel.areas.length) return responder_(res, 403, { error: "O Monitor do Conecta é do administrador e dos supervisores de cobrança e relacionamento." });
      const data = /^\d{4}-\d{2}-\d{2}$/.test(String(corpo.data || "")) ? corpo.data : hojeIso();
      const r = await banco.from("conecta_monitor").select("*").eq("data", data).order("ultima_msg_em", { ascending: false }).limit(500);
      if (r && r.error) throw new Error(r.error.message);
      // Linhas gravadas antes da migration 202612112100 (sem área): calcula na hora.
      const todas = ((r && r.data) || []).map((l) => { if (!l.area) { const x = resolverResponsavel(l.responsavel, equipe); l.area = x.area; l.responsavel_email = l.responsavel_email || x.email; } return l; });
      const linhas = todas.filter((l) => podeLinha(papel, l)).map((l) => { const c = Object.assign({}, l); delete c.hash; if (c.ultima_direcao === "sem_texto") c.atendimento = "sem_texto"; return c; });
      const u = await lerConfigJson(banco, "conecta_monitor_ultima");
      const saida = { ok: true, data, linhas, ultima: u && u.em ? u : null, papel: { admin: papel.admin, areas: papel.areas } };
      if (papel.admin) {
        saida.semVinculo = atendentesSemVinculo(linhas);
        saida.usuarios = equipe.usuarios.filter((x) => x.area === "cobranca" || x.area === "relacionamento").map((x) => ({ nome: x.nome, email: x.email, area: x.area })).sort((a, b) => a.nome.localeCompare(b.nome));
        saida.acesso = equipe.acesso;
      }
      return responder_(res, 200, saida);
    }
    if (acao === "tratar" || acao === "rascunho" || acao === "responder") {
      const linha = await linhaPorId(banco, corpo.id);
      if (!linha) return responder_(res, 404, { error: "Conversa não encontrada." });
      if (!linha.area) Object.assign(linha, resolverResponsavel(linha.responsavel, equipe));
      if (!podeLinha(papel, linha)) return responder_(res, 403, { error: "Esta conversa é de outra área." });
      if (acao === "tratar") {
        const campos = { tratado: true, tratado_por: papel.email || "operador", tratado_em: new Date().toISOString() };
        await atualizarLinha(banco, linha.id, campos);
        return responder_(res, 200, { ok: true, campos });
      }
      if (!dommus.configurada() && !o.dommus) return responder_(res, 200, { ok: false, error: "O Dommus não está configurado na Vercel." });
      if (acao === "rascunho") {
        if (!o.api && !process.env.ANTHROPIC_API_KEY) return responder_(res, 200, { ok: false, error: "A chave da IA não está na Vercel." });
        return responder_(res, 200, Object.assign({ ok: true }, await rascunho(linha, Object.assign({}, o, { banco }))));
      }
      return responder_(res, 200, { ok: true, campos: await responder(linha, corpo.texto, papel, Object.assign({}, o, { banco })) });
    }
    if (acao === "vincular") { precisaAdmin(); return responder_(res, 200, Object.assign({ ok: true }, await vincular(banco, corpo.atendente, corpo.email))); }
    if (acao === "acesso") {
      precisaAdmin();
      const limpa = (l) => (Array.isArray(l) ? l : String(l || "").split(/[\s,;]+/)).map((x) => String(x).trim().toLowerCase()).filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)).slice(0, 30);
      const valor = { cobranca: limpa(corpo.cobranca), relacionamento: limpa(corpo.relacionamento) };
      const r = await banco.from("configuracoes").upsert({ chave: "conecta_monitor_acesso", valor }, { onConflict: "chave" });
      if (r && r.error) throw new Error(r.error.message);
      return responder_(res, 200, { ok: true, acesso: valor });
    }
    if (acao === "rodar") {
      precisaAdmin();
      if (!dommus.configurada() && !o.dommus) return responder_(res, 200, { ok: false, error: "O Dommus não está configurado na Vercel." });
      return responder_(res, 200, { ok: true, resumo: await rodar(Object.assign({}, o, { banco, equipe })) });
    }
    return responder_(res, 400, { error: "Ação desconhecida." });
  } catch (e) {
    return responder_(res, e.http || 502, { error: String(e.message || e).slice(0, 300) });
  }
}

module.exports = handler;
module.exports._teste = { situacao, transcricao, hashDe, rodar, quando, limparProva, analisarLote, areaDoPerfil, chaveNome, resolverResponsavel, notaClienteDe, carregarEquipe, papelDe, handler };
