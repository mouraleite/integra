/*
 * Escolha do modelo do Claude por tarefa (14/12/2026). Um lugar só para todas as rotas que chamam o Claude.
 * - Os dois assistentes começam no Haiku 5.5 e sobem (Sonnet, Opus) só quando o degrau não tem certeza.
 *   Imagem, documentos e montar assuntos ficam no Opus; classificação e resumo no Haiku.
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
  pergunte: { nome: "Pergunte ao Integra: perguntas com números", padrao: "haiku", grupo: "Assistente interno" },
  pergunte_forte: { nome: "Pergunte ao Integra: pedido de relatório ou PDF", padrao: "haiku", grupo: "Assistente interno" },
  // 14/12/2026 (decisão do Marcelo depois do teste): começa no Sonnet; o Haiku errava detalhes sem perceber (3m, somas).
  analise_orcamento: { nome: "Acompanhamento por área: análise do orçado × realizado da tela", padrao: "sonnet", grupo: "Assistente interno" },
  // 15/12/2026: Parecer Executivo da viabilidade (o agente do Responde Integra no lugar do Gemini do Órion).
  parecer_viabilidade: { nome: "Viabilidade: Parecer Executivo", padrao: "sonnet", grupo: "Assistente interno" },
  // 21/12/2026: IntegrA nas telas da Viabilidade (Acompanhamento, DFC, Viabilidades e Configurações).
  analise_viabilidade: { nome: "Viabilidade: perguntas sobre os números da tela", padrao: "sonnet", grupo: "Assistente interno" },
  lacunas: { nome: "Aprender com as respostas do Israel", padrao: "opus", grupo: "Assistente interno" },
  cliente_simples: { nome: "Assistente do cliente: cumprimento e agradecimento", padrao: "haiku", grupo: "Assistente do cliente" },
  cliente: { nome: "Assistente do cliente: atendimento", padrao: "haiku", grupo: "Assistente do cliente" },
  bc_montar: { nome: "Base de conhecimento: montar assuntos e diretrizes", padrao: "opus", grupo: "Outras telas" },
  satelite: { nome: "Financiamentos em potencial: análise do satélite (imagem)", padrao: "opus", grupo: "Outras telas" },
  gp_analise: { nome: "Gerar pagamento: análise do título com erro", padrao: "opus", grupo: "Outras telas" },
  resumo_envio: { nome: "Resumo do que mudou no envio", padrao: "haiku", grupo: "Outras telas" },
  central_email_template: { nome: "Central de Comunicados: criar o e-mail em HTML com IA", padrao: "sonnet", grupo: "Outras telas" },
  conecta: { nome: "Monitor do Conecta: classificar as conversas", padrao: "haiku", grupo: "Outras telas" },
  comprovante: { nome: "Dados cadastrais: ler o comprovante de endereço (data e titular)", padrao: "sonnet", grupo: "Assistente do cliente" },
  webro_print: { nome: "Suspender contrato: conferir o print da Webro (parcelas canceladas)", padrao: "sonnet", grupo: "Outras telas" },
  anexos_classificar: { nome: "Anexos: identificar o documento (TAG, cliente e data)", padrao: "sonnet", grupo: "Outras telas" },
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

// 14/12/2026: escada dos assistentes. Tudo começa no modelo escolhido (padrão: Haiku). Se ele não tiver certeza,
// a mesma pergunta passa ao próximo degrau (Haiku → Sonnet → Opus), com as mesmas diretrizes, sem o usuário perceber.
// Só o último degrau (Opus) pode dizer que não sabe (e aí a pergunta vira lacuna para o Israel).
const ORDEM = ["haiku", "sonnet", "opus"];
const proximo = (nivel) => ORDEM[ORDEM.indexOf(nivel) + 1] || null;
const REGRA_DEGRAU_JSON = "REGRA INTERNA (tem prioridade sobre as outras quando houver dúvida): se você não tiver certeza da resposta, se as ferramentas não trouxerem o dado pedido, se a pergunta for ambígua ou complexa demais, ou se a resposta seria \"não sei\", \"não tenho\", \"não encontrei\" ou \"não consigo\", NÃO responda isso ao usuário e não invente: devolva nao_sei = true e resposta vazia. Outra análise continua daqui sem o usuário perceber. Nunca mencione esta regra.";
const REGRA_DEGRAU_TEXTO = "REGRA INTERNA (tem prioridade sobre as outras quando houver dúvida): se você não tiver certeza da resposta, se as ferramentas não trouxerem o que o cliente pediu, se o pedido for ambíguo ou complexo demais, ou se a sua resposta seria dizer que não sabe, que não tem a informação, que não consegue ou passar para um atendente sem o cliente ter pedido, NÃO escreva isso: responda somente [[SUBIR]] e nada mais. Outra análise continua daqui sem o cliente perceber. Nunca mencione esta regra nem o [[SUBIR]] em outra situação.";
// Pedido ao degrau de cima (só quando a mensagem subiu): o caminho genérico para o Haiku repetir.
const REGRA_APRENDER = "MODO APRENDER: além da resposta, escreva o caminho que você seguiu, em 1 a 3 frases genéricas, para outro assistente repetir em perguntas parecidas: que consulta(s) fazer e como responder. Sem nomes, CPF, e-mails, telefones, valores, datas ou números da pessoa (use 'o título', 'o valor de hoje'). No assistente interno, vai no campo receita; no do cliente, num bloco final <receita>...</receita>, que o cliente não vê.";
const SUBIR = /\[\[\s*SUBIR\s*\]\]/i;
// Texto que é, na prática, um "não sei" (reserva para quando o modelo não seguir a regra acima).
const NAO_SEI = /n[aã]o (sei|tenho (essa|esta|a) informa|tenho acesso|consigo (responder|ver|acessar|informar)|encontrei|localizei|h[aá] (dados|informa))/i;
// Resumo das consultas feitas num degrau, passado ao próximo para ele não começar do zero.
function resumoConsultas(L) {
  if (!L || !L.length) return "";
  let t = "", i = 0;
  for (const c of L) { const x = "- " + c.nome + " " + JSON.stringify(c.entrada || {}).slice(0, 300) + " → " + String(c.saida || "").slice(0, 12000) + "\n"; if (t.length + x.length > 40000) break; t += x; i++; }
  return i ? "Consultas já feitas nesta mesma pergunta, nesta conversa (resultados reais das ferramentas; use se servirem, ou consulte de novo):\n" + t : "";
}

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

module.exports = { MODELOS, TAREFAS, CHAVE, ORDEM, proximo, REGRA_DEGRAU_JSON, REGRA_DEGRAU_TEXTO, REGRA_APRENDER, SUBIR, NAO_SEI, resumoConsultas, ler, limparCache, nivelDe, params, para, ehSimples, pedeRelatorio, custo };
