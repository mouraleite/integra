/*
 * Escolha do modelo do Claude por tarefa (14/12/2026). Um lugar só para todas as rotas que chamam o Claude.
 * - Haiku 5.5 (barato) para cumprimento, classificação e resumo; Sonnet 5.5 para o dia a dia; Opus 5.5 para
 *   relatório, imagem, documentos e quando o mais barato não soube responder.
 * - O ADMINISTRADOR PRINCIPAL troca o modelo de cada tarefa em Configurações gerais do app › Uso e custos
 *   (configuracoes settings/claude_modelos = { tarefas: { <id>: "haiku"|"sonnet"|"opus" }, em, por }).
 * - Detalhes da API: o Haiku 5.5 não tem a volta automática (fallbacks) e o esforço padrão dele é "medium";
 *   por isso aqui o esforço vai sempre fixo em "low" e o fallbacks só nos outros dois.
 */
"use strict";

const MODELOS = {
  haiku: { id: "claude-haiku-5-5", nome: "Haiku 5.5", in: 0.1, out: 0.5 },
  sonnet: { id: "claude-sonnet-5-5", nome: "Sonnet 5.5", in: 2, out: 10 },
  opus: { id: "claude-opus-5-5", nome: "Opus 5.5", in: 4, out: 20 }
};

// id → { nome, padrao, grupo, ajuda }
const TAREFAS = {
  pergunte_simples: { nome: "Pergunte ao Integra: cumprimento e conversa sem dados", padrao: "haiku", grupo: "Assistente interno" },
  pergunte: { nome: "Pergunte ao Integra: perguntas com números", padrao: "sonnet", grupo: "Assistente interno" },
  pergunte_forte: { nome: "Pergunte ao Integra: relatório/PDF e 2ª tentativa quando não soube", padrao: "opus", grupo: "Assistente interno" },
  lacunas: { nome: "Aprender com as respostas do Israel", padrao: "opus", grupo: "Assistente interno" },
  cliente_simples: { nome: "Assistente do cliente: cumprimento e agradecimento", padrao: "haiku", grupo: "Assistente do cliente" },
  cliente: { nome: "Assistente do cliente: atendimento", padrao: "sonnet", grupo: "Assistente do cliente" },
  bc_montar: { nome: "Base de conhecimento: montar assuntos e diretrizes", padrao: "opus", grupo: "Outras telas" },
  satelite: { nome: "Financiamentos em potencial: análise do satélite (imagem)", padrao: "opus", grupo: "Outras telas" },
  gp_analise: { nome: "Gerar pagamento: análise do título com erro", padrao: "opus", grupo: "Outras telas" },
  resumo_envio: { nome: "Resumo do que mudou no envio", padrao: "haiku", grupo: "Outras telas" },
  conecta: { nome: "Monitor do Conecta: classificar as conversas", padrao: "haiku", grupo: "Outras telas" },
  conecta_rascunho: { nome: "Monitor do Conecta: rascunho de resposta ao cliente", padrao: "sonnet", grupo: "Outras telas" }
};

const CHAVE = "settings/claude_modelos";
let cache = { em: 0, v: null };

async function ler(o) {
  if (o && o.config) return o.config;
  if (cache.v && Date.now() - cache.em < 5 * 60000) return cache.v;
  let v = {};
  try {
    const { supabaseAdmin } = require("./supabase-admin");
    const r = await supabaseAdmin().from("configuracoes").select("valor").eq("chave", CHAVE).maybeSingle();
    v = (r.data && r.data.valor && typeof r.data.valor === "object") ? r.data.valor : {};
  } catch (e) { console.warn("[claude-modelos] " + (e && e.message)); }
  cache = { em: Date.now(), v };
  return v;
}
const limparCache = () => { cache = { em: 0, v: null }; };

function nivelDe(tarefa, cfg) {
  const t = TAREFAS[tarefa];
  if (!t) return "opus";
  const g = cfg && cfg.tarefas && cfg.tarefas[tarefa];
  return MODELOS[g] ? g : t.padrao;
}

// Parâmetros prontos para api.beta.messages.create: { model, betas?, fallbacks? } + esforço.
function params(tarefa, cfg, nivel) {
  const n = nivel || nivelDe(tarefa, cfg);
  const p = { model: MODELOS[n].id };
  if (n !== "haiku") { p.betas = ["server-side-fallback-2026-07-01"]; p.fallbacks = "default"; }
  return { nivel: n, p };
}
async function para(tarefa, o) { return params(tarefa, await ler(o), o && o.nivel); }

// Cumprimento ou conversa curta, sem número nem pedido de dado (não gasta chamada para decidir).
const CUMPRIMENTO = /^(oi+|ol[aá]|opa|e a[ií]|bom dia|boa tarde|boa noite|tudo (bem|bom|certo)|obrigad[oa]|valeu|ok|blz|beleza|show|perfeito|certo|entendi|t[aá] bom|at[eé] (mais|logo)|tchau)\b/i;
function ehSimples(texto, historico) {
  const t = String(texto || "").trim().replace(/[!?.,;:🙂😊👍🙏]+/g, " ").replace(/\s+/g, " ").trim();
  if (!t || t.length > 60) return false;
  if (/\d/.test(t)) return false;
  if (!CUMPRIMENTO.test(t)) return false;
  const resto = t.replace(CUMPRIMENTO, "").replace(/\b(integra|tudo|bem|e voc[eê]|com voc[eê]|pra voc[eê]|muito|demais|ent[aã]o|a[ií]|gloria|glória)\b/gi, "").trim();
  return resto.length <= 12 && !(Array.isArray(historico) && historico.length > 6);
}
const RELATORIO = /\b(relat[oó]rio|pdf|planilha|tabela|me (manda|envia)|gr[aá]fico|dashboard|comparativ)/i;
const pedeRelatorio = (texto) => RELATORIO.test(String(texto || ""));

// Preço real pelo modelo que respondeu (r.model), em US$.
function custo(u, modelo) {
  if (!u) return 0;
  return require("./claude-uso").custoDe(u, modelo);
}

module.exports = { MODELOS, TAREFAS, CHAVE, ler, limparCache, nivelDe, params, para, ehSimples, pedeRelatorio, custo };
