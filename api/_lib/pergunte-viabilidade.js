/*
 * Parecer Executivo da viabilidade (15/12/2026, pedido do Marcelo): o mesmo assistente do Responde Integra
 * (Claude, escada de modelos de lib/claude-modelos.js, tarefa "parecer_viabilidade") escreve o parecer que o
 * agente do ML Órion escrevia com o Gemini (api/_lib/orion-parecer.js, que fica guardado e sem uso pela tela).
 * - Mesma estrutura do parecer do Órion: 1) resumo executivo; 2) tabela de leitura (visão global); 3) racional e
 *   riscos; 4) visões do empreendedor e dos parceiros (só se houver); 5) sugestões e recomendação final.
 * - Os números vêm da própria tela (OrionViabilidadesApp.dadosParaParecer): indicadores, DRE e premissas de cada
 *   cenário da família, já calculados pelo motor da viabilidade. Nada é lido de novo aqui.
 * - Mesmo limite diário e mesma contagem de uso/custo do Pergunte (rota /api/pergunte, acao "parecer-viabilidade").
 * - Não grava nada: quem grava o texto na viabilidade é a tela.
 */
"use strict";

const Modelos = require("../../lib/claude-modelos");
const BASE_PERM = "sub_orion_geral_viabilidades";
const MAX_DADOS = 120000; // caracteres dos dados da tela

const hojeSP = () => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date());

function sistema(nomeBot) {
  return `Você é ${nomeBot ? `${nomeBot}, ` : ""}o assistente do Integra da Moura Leite Loteamentos. Aqui você age como um diretor financeiro especialista em loteamentos urbanos e escreve o PARECER TÉCNICO / RESUMO EXECUTIVO que abre o Relatório de Viabilidade do projeto. Hoje é ${hojeSP()}.

Você recebe os DADOS DA VIABILIDADE (JSON), calculados pelo Integra: para cada cenário da família, os indicadores da visão global (VGV, lucro, margem, TIR, MTIR, VPL, exposição máxima, payback…), a DRE e as premissas (dados físicos, datas, impostos, permuta/parceria, funding); quando houver, os indicadores da visão do empreendedor e de cada parceiro. "atual": true marca o cenário aberto na tela.

Escreva o texto exatamente nesta ordem, com títulos h3 (###) numerados:
1. Resumo executivo (Análise dos Números): análise comparativa e detalhada dos grandes números (VGV, custo de obras, despesas e margem), da exposição de caixa e do payback. Indique as principais diferenças entre os cenários.
2. Tabela de leitura sugerida (Visão Global): tabela Markdown comparando os totais e indicadores de cada cenário (uma coluna por cenário).
3. Racional de cada cenário e riscos qualitativos.
4. Análise das visões (Empreendedor e Parceiros): só se houver dados do empreendedor/parceiros/terrenistas; tabela nos mesmos moldes da tabela global, só com os indicadores da ótica de cada participante, e uma breve análise do equilíbrio da parceria. Sem esses dados, não escreva esta seção (e renumere a seguinte).
5. Sugestões de melhoria e recomendação final: com base na análise, a melhor estratégia de execução e comercialização, ponderando rentabilidade, necessidade de capital e mitigação de riscos operacionais, e sugestões práticas para melhorar o cenário escolhido.

Regras:
- Só use números que estão nos dados. Nunca invente nem estime; diferenças entre cenários você pode calcular com os números dos dados. Se um dado não vier, escreva "–" na tabela e não comente.
- Valores em reais como R$ 1.234.567 (ou R$ 1,23 mi), percentuais com vírgula (23,98%), prazos em meses.
- Profissional e direto, em português do Brasil. Formatação Markdown (### para os títulos, tabelas, listas, **negrito** para destaque).
- Não escreva saudação, encerramento, assinatura nem explique o que é viabilidade: apenas o texto do parecer.`;
}

/* 15/12/2026 (pedido do Marcelo): o mesmo assistente na aba Comparativo. Mais curto que o parecer: qual cenário é
 * melhor e por quê, o que muda entre eles e o que fazer em cada um. Recebe também o score do comparador da tela. */
function sistemaComparativo(nomeBot) {
  return `Você é ${nomeBot ? `${nomeBot}, ` : ""}o assistente do Integra da Moura Leite Loteamentos. Aqui você age como um diretor financeiro especialista em loteamentos urbanos e escreve a ANÁLISE DO COMPARATIVO DE CENÁRIOS da viabilidade, para a diretoria decidir qual cenário seguir. Hoje é ${hojeSP()}.

Você recebe os DADOS DA VIABILIDADE (JSON), calculados pelo Integra, para cada cenário: indicadores da visão global (VGV, lucro, margem, TIR, MTIR, VPL, exposição máxima, payback…), DRE, premissas (dados físicos, datas, impostos, permuta/parceria, funding) e "score" (0 a 100) do comparador da tela, que pondera margem (40), TIR (30) e exposição de caixa sobre o VGV (30). "original": true é o projeto original; "atual": true é o cenário aberto.

Escreva, com títulos h3 (###):
### Recomendação
2 a 3 frases: qual cenário seguir e por quê (cite os números que decidem). Se o score e a sua leitura divergirem, diga por quê.
### O que muda entre os cenários
Tabela Markdown só com as linhas que mudam de um cenário para outro (indicadores e premissas), uma coluna por cenário; depois, 2 a 4 itens explicando a causa das diferenças (ex.: cronograma de obras, datas, preço, permuta, funding).
### Pontos de atenção
2 a 4 itens com riscos ou fragilidades (exposição de caixa, payback longo, dependência de premissa).
### Sugestões
Uma linha por cenário com 1 a 2 ações práticas para melhorar o resultado.

Regras:
- Só use números que estão nos dados. Nunca invente nem estime; diferenças entre cenários você pode calcular. Se os cenários forem iguais num ponto, não repita esse ponto.
- Valores como R$ 1.234.567 (ou R$ 1,23 mi), percentuais com vírgula, prazos em meses. Até 350 palavras.
- Português do Brasil, direto, sem saudação nem encerramento.`;
}

function textoDados(d) {
  const proj = String((d && d.projeto) || "").slice(0, 200);
  const cens = Array.isArray(d && d.cenarios) ? d.cenarios.slice(0, 12) : [];
  let t = "";
  try { t = JSON.stringify({ projeto: proj, cenarios: cens }); } catch (e) { t = ""; }
  return t.length > MAX_DADOS ? t.slice(0, MAX_DADOS) + "…(cortado)" : t;
}

/** corpo: { dados: { projeto, cenarios }, tipo? ("comparativo" = aba Comparativo; senão o parecer), nivel? (só administrador: "haiku" | "sonnet" | "opus") }. */
async function parecer(acesso, corpo, api) {
  if (!acesso.admin && !acesso.temBase(BASE_PERM)) throw Object.assign(new Error("Você não tem acesso às viabilidades."), { http: 403 });
  const dados = corpo.dados && typeof corpo.dados === "object" ? corpo.dados : null;
  if (!dados || !Array.isArray(dados.cenarios) || !dados.cenarios.length) throw Object.assign(new Error("A viabilidade ainda não terminou de calcular. Espere os números aparecerem e gere de novo."), { http: 400 });
  const t0 = Date.now(), uso = [], modelos = [];
  const cfgM = await Modelos.ler(corpo._modelos ? { config: corpo._modelos } : null);
  const fixo = acesso.admin && Modelos.MODELOS[corpo.nivel] ? corpo.nivel : null;
  const comp = corpo.tipo === "comparativo";
  if (comp && dados.cenarios.length < 2) throw Object.assign(new Error("O comparativo precisa de pelo menos dois cenários."), { http: 400 });
  const pedido = comp ? `Analise o comparativo de cenários do projeto ${String(dados.projeto || "").slice(0, 200)}.` : `Escreva o parecer executivo do projeto ${String(dados.projeto || "").slice(0, 200)}.`;
  async function rodada(nivelP) {
    const r = await api.beta.messages.create(Object.assign({}, nivelP.p, {
      max_tokens: comp ? 3000 : 6000,
      output_config: { effort: "low" },
      system: [{ type: "text", text: comp ? sistemaComparativo(corpo._nomeBot) : sistema(corpo._nomeBot), cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: [{ type: "text", text: "DADOS DA VIABILIDADE (JSON):\n" + textoDados(dados), cache_control: { type: "ephemeral" } }, { type: "text", text: pedido }] }]
    }));
    const m = r.model || nivelP.p.model;
    uso.push({ u: r.usage, m });
    if (modelos.indexOf(m) < 0) modelos.push(m);
    if (r.stop_reason === "refusal") return "";
    return r.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
  }
  // fraco = vazio ou curto demais para ser o parecer (sem as seções): sobe um degrau, se ainda houver tempo
  const fraco = (t) => !t || t.length < (comp ? 200 : 400) || !/###/.test(t);
  let nivel = Modelos.params("parecer_viabilidade", cfgM, fixo || undefined);
  let texto = await rodada(nivel), subiu = 0;
  while (!fixo && fraco(texto) && Modelos.proximo(nivel.nivel) && Date.now() - t0 < 20000) {
    nivel = Modelos.params("parecer_viabilidade", cfgM, Modelos.proximo(nivel.nivel)); subiu++;
    texto = await rodada(nivel);
  }
  const usd = uso.reduce((s, x) => s + Modelos.custo(x.u, x.m), 0);
  if (!texto) throw Object.assign(new Error("Não consegui escrever o parecer agora. Tente de novo em instantes."), { http: 502, custo_usd: usd, _usos: uso });
  return { texto, custo_usd: Math.round(usd * 1e5) / 1e5, _usos: uso, _interno: { degrau: nivel.nivel, modelos, subiu, segundos: Math.round((Date.now() - t0) / 100) / 10 } };
}

/* ---------------- IntegrA nas telas da Viabilidade (21/12/2026, pedido do Marcelo) ----------------
 * Mesmo painel do Acompanhamento por área: a pessoa pergunta e o assistente responde só com o que está na tela
 * (Acompanhamento de empreendimentos, DFC de empreendimentos, Viabilidades e Configurações da viabilidade).
 * O contexto vem pronto da tela (js/orcamento/viab-integra.js); nada é lido de novo aqui. Não grava nada. */
const TELAS_IA = {
  obras: { nome: "Viabilidade › Acompanhamento de empreendimentos", base: "sub_orion_geral_acompanhamento" },
  dfc: { nome: "Viabilidade › DFC de empreendimentos", base: "sub_orion_geral_acompanhamento" },
  viab: { nome: "Viabilidade › Viabilidades", base: "sub_orion_geral_viabilidades" },
  config: { nome: "Viabilidade › Configurações (premissas)", base: "sub_viab_geral_config" }
};
const MAX_CONTEXTO = 90000;

function sistemaTela(nomeBot, tela, pessoa) {
  return `Você é ${nomeBot ? `${nomeBot}, ` : ""}o assistente do Integra na tela ${tela.nome} da Moura Leite Loteamentos (loteamentos urbanos). Age como um analista financeiro sênior de incorporação explicando para a diretoria e para gestores que não são de finanças. Hoje é ${hojeSP()}.${pessoa ? ` Quem pergunta: ${pessoa}.` : ""}

Você recebe o CONTEXTO DA TELA (JSON) com exatamente o que a pessoa está vendo, já calculado pelo Integra (filtros, visão de parceria, indicadores, tabelas). O campo "como_ler" do contexto explica as unidades e as regras daquela tela: siga-o.

Regras do Integra:
- Só use números que estão no contexto. Nunca invente nem estime; se uma soma ou diferença ajudar, faça com os números do contexto e diga que é a soma. Se o contexto não traz o que perguntaram, diga em 1 frase o que falta e qual filtro, aba ou empreendimento da tela mostraria.
- Visão de parceria: Empreendedor = lado empreendedor do projeto; Parceiro = parte do sócio; MLDU = parte da Moura Leite dentro do empreendedor. O VGV bruto é sempre 100% do empreendimento. Os repasses ao parceiro dono do terreno (REPASSES TERRENISTAS) não são custo de terreno nessas visões: a parte dele já sai pelo % da parceria.
- Obras do Acompanhamento: números do Sienge (realizado + projeção) ou, quando a obra tem viabilidade ligada, os da viabilidade (campo fonte). Obra sem terreno no caixa (área própria ou permuta) tem payback curto e TIR alta: avise quando isso explicar o indicador.
- Payback, exposição, TIR, MTIR e VPL seguem a regra da viabilidade do Integra. Payback "—" = o caixa acumulado não volta a ficar positivo no período.
- Português do Brasil, texto simples, listas com "- ". Valores como R$ 1.234 mil ou R$ 1,2 mi, percentuais com vírgula, prazos em meses.
- resposta: até 12 linhas. nao_sei: true só se o contexto não tiver nada que responda. ensinados_usados: []. receita: vazio.
- relatorio: gerar=true quando pedirem relatório, PDF, "resumo para a diretoria" ou quando a análise tiver tabelas que valem exportar. Com gerar=true, a resposta é curta (2 a 4 frases) e termina com "Os detalhes estão no relatório em PDF logo abaixo."; com gerar=false: titulo "", kpis [], secoes [].
- O relatório (1 a 2 páginas A4): kpis 4 a 6 com valor formatado (tom "bom", "ruim", "destaque" ou "neutro"); seções com texto curto, gráfico quando ajudar ("barras" com rótulos e séries, "linha", ou "barras_horizontais"; valores numéricos puros) e tabelas de até 15 linhas e 6 colunas com os valores no formato da tela; termine com "Leitura e pontos de atenção" (até 3 frases e 3 a 5 pontos).`;
}

/** corpo: { tela: "obras"|"dfc"|"viab"|"config", pergunta, contexto, historico, nivel? }. h = { SAIDA, limparSaida }. */
async function analisar(acesso, corpo, api, h) {
  const tela = TELAS_IA[corpo.tela];
  if (!tela) throw Object.assign(new Error("Tela desconhecida."), { http: 400 });
  if (!acesso.admin && !acesso.temBase(tela.base)) throw Object.assign(new Error("Você não tem acesso a esta tela."), { http: 403 });
  const texto = String(corpo.pergunta || "").trim().slice(0, 2000);
  if (!texto) throw Object.assign(new Error("Escreva a sua pergunta."), { http: 400 });
  const ctx = corpo.contexto && typeof corpo.contexto === "object" ? corpo.contexto : null;
  if (!ctx) throw Object.assign(new Error("A tela ainda não terminou de calcular. Espere os números aparecerem e pergunte de novo."), { http: 400 });
  let ctxTxt = "";
  try { ctxTxt = JSON.stringify(ctx); } catch (e) { ctxTxt = ""; }
  if (ctxTxt.length > MAX_CONTEXTO) ctxTxt = ctxTxt.slice(0, MAX_CONTEXTO) + "…(cortado)";
  const hist = (() => {
    const L = (Array.isArray(corpo.historico) ? corpo.historico : []).slice(-6)
      .map((m) => ({ role: m && m.papel === "assistant" ? "assistant" : "user", content: String((m && m.texto) || "").slice(0, 2000).trim() })).filter((m) => m.content);
    const out = [];
    L.forEach((m) => { if (out.length && out[out.length - 1].role === m.role) out[out.length - 1].content += "\n" + m.content; else out.push(m); });
    while (out.length && out[0].role !== "user") out.shift();
    while (out.length && out[out.length - 1].role === "user") out.pop();
    return out;
  })();
  const t0 = Date.now(), uso = [], modelos = [];
  let ultimo = null;
  const cfgM = await Modelos.ler(corpo._modelos ? { config: corpo._modelos } : null);
  const fixo = acesso.admin && Modelos.MODELOS[corpo.nivel] ? corpo.nivel : null;
  const pediuPdf = Modelos.pedeRelatorio(texto) || /diretoria|conselho|apresenta/i.test(texto);
  const nome = String((acesso.nome || "").split(/\s+/)[0] || "");
  const pessoa = nome ? nome.charAt(0).toUpperCase() + nome.slice(1).toLowerCase() : "";
  async function rodada(nivelP) {
    const topo = !Modelos.proximo(nivelP.nivel) || !!fixo;
    const messages = [{ role: "user", content: [{ type: "text", text: "CONTEXTO DA TELA (JSON):\n" + ctxTxt, cache_control: { type: "ephemeral" } }] }, { role: "assistant", content: "Recebi o contexto da tela. Qual é a pergunta?" }]
      .concat(hist).concat({ role: "user", content: texto });
    const r = await api.beta.messages.create(Object.assign({}, nivelP.p, {
      max_tokens: 7000,
      output_config: { effort: "low", format: { type: "json_schema", schema: h.SAIDA } },
      system: [{ type: "text", text: sistemaTela(corpo._nomeBot, tela, pessoa), cache_control: { type: "ephemeral" } }].concat(topo ? [] : [{ type: "text", text: Modelos.REGRA_DEGRAU_JSON }]),
      messages
    }));
    const m = r.model || nivelP.p.model;
    uso.push({ u: r.usage, m });
    if (modelos.indexOf(m) < 0) modelos.push(m);
    if (r.stop_reason === "refusal") return { final: null, recusou: true };
    const txt = r.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
    ultimo = { stop: r.stop_reason, modelo: m, inicio: txt.slice(0, 400) };
    let final;
    try { final = JSON.parse(txt); } catch (e) { final = r.stop_reason === "max_tokens" ? null : { resposta: txt, relatorio: { gerar: false } }; }
    return { final, recusou: false };
  }
  const fraca = (f, rec) => rec || !f || f.nao_sei === true || !String(f.resposta || "").trim() || Modelos.NAO_SEI.test(String(f.resposta || ""))
    || (pediuPdf && !(f.relatorio && f.relatorio.gerar && (f.relatorio.secoes || []).length));
  let nivel = Modelos.params("analise_viabilidade", cfgM, fixo || undefined);
  let { final, recusou } = await rodada(nivel);
  let subiu = 0;
  while (!fixo && fraca(final, recusou) && Modelos.proximo(nivel.nivel) && Date.now() - t0 < 25000) {
    nivel = Modelos.params("analise_viabilidade", cfgM, Modelos.proximo(nivel.nivel)); subiu++;
    ({ final, recusou } = await rodada(nivel));
  }
  if (!recusou && (!final || !String(final.resposta || "").trim()) && Date.now() - t0 < 35000) ({ final, recusou } = await rodada(nivel));
  const usd = uso.reduce((t, x) => t + Modelos.custo(x.u, x.m), 0);
  const saida = recusou || !final ? { resposta: "Não consegui analisar essa pergunta. Tente escrever de outro jeito.", relatorio: null } : h.limparSaida(final);
  if (!saida.resposta) saida.resposta = "Não encontrei isso nos números da tela.";
  return { resposta: saida.resposta, relatorio: saida.relatorio, custo_usd: Math.round(usd * 1e5) / 1e5, _usos: uso,
    _interno: { tela: corpo.tela, degrau: nivel.nivel, modelos, subiu, segundos: Math.round((Date.now() - t0) / 100) / 10, diag: ultimo } };
}

module.exports = { parecer, analisar, sistema, sistemaComparativo, sistemaTela, BASE_PERM, TELAS_IA };
