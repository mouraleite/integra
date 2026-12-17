/*
 * Assistente no Acompanhamento por área (14/12/2026, pedido do Marcelo): a pessoa pergunta sobre o que está na tela
 * (orçado × realizado por empresa, produto, centro de custo e plano financeiro) e o Claude analisa só esses números.
 * - O contexto vem da própria tela (OrionAnaliseIA.contexto, js/orcamento/orion-analise-ia.js): só agregados em R$ mil,
 *   com os filtros e o acesso por departamento já aplicados. Nada é lido de novo aqui; sem títulos, credores ou pessoas.
 * - Escada de modelos (lib/claude-modelos.js, tarefa "analise_orcamento"): começa no Haiku e sobe para Sonnet e Opus
 *   quando o degrau não tem certeza ou não entrega o relatório pedido.
 * - Administrador pode forçar o degrau (teste Haiku × Sonnet × Opus) e vê qual respondeu e o custo.
 * - Mesmo limite diário e mesma contagem de uso do Pergunte (chamado pela rota /api/pergunte, acao "analise-orcamento").
 */
"use strict";

const Modelos = require("../../lib/claude-modelos");
const PERMISSAO = "sub_orc_geral_acompanhamento_area_acessar";
const MAX_CONTEXTO = 90000; // caracteres do pacote da tela

const hojeSP = () => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date());

function sistema(nomeBot, pessoa) {
  return `Você é ${nomeBot ? `${nomeBot}, ` : ""}o assistente do Integra na tela Orçamento › Acompanhamento por área da Moura Leite Loteamentos. Age como um analista sênior de FP&A (controladoria) explicando para gestores das áreas, que não são de finanças. Hoje é ${hojeSP()}.${pessoa ? ` Quem pergunta: ${pessoa}.` : ""}

Você recebe o CONTEXTO DA TELA (JSON) com exatamente o que a pessoa está vendo: filtros, cartões, evolução mensal e os maiores desvios por empresa, produto, centro de custo e plano financeiro, mais os planos dentro dos centros com maior desvio. Valores em R$ mil (despesa positiva). "var" = realizado (ou forecast) − referência: em despesa, var positiva = gastou ACIMA do orçado (ruim), negativa = ABAIXO (economia ou atraso). "acima_3m" = acima da referência nos 3 últimos meses fechados seguidos. "novo" = sem orçado.

Regras:
- Só use números que estão no contexto. Nunca invente, estime ou some o que não está lá; se uma soma for útil, faça com os números do contexto e diga que é a soma. Se o contexto não traz o que perguntaram, diga em 1 frase o que falta e sugira o filtro da tela que mostraria (ex.: escolher o departamento, ligar "Comparar com ${new Date().getFullYear() - 1}", trocar para Forecast).
- Respeite o modo da tela: no modo Orçado, só os meses fechados têm realizado e variação; o resto do ano é só orçado. No modo Forecast, os meses depois do corte são previsão, não gasto.
- Os meses até o último mês fechado (filtros.ultimo_mes_fechado) JÁ têm realizado: nunca diga que o orçado de um mês fechado está "à frente" ou "ainda não realizado". Timing (gasto que ainda vai acontecer) só pode vir de meses depois do corte.
- Nas tabelas do relatório, quando o item tiver orcado_meses_fechados, a coluna de orçado é esse valor (a base da variação), não o orçado do período inteiro; chame a coluna de "Orç meses fechados".
- Use os totais prontos dos cartões (orcado_dos_meses_ainda_abertos, real_ano_anterior_nos_meses_fechados, somas das faixas) em vez de somar meses ou itens de cabeça.
- Confira as contas antes de responder: ao escrever "os N maiores somam X", N tem de ser o número de itens que você somou; percentuais sobre o desvio = item ÷ variação total.
- Boa análise: (1) o resultado geral em 1 frase (acima/abaixo, quanto e %); (2) onde está o desvio: os 3 a 5 maiores itens e quanto do desvio total eles explicam; (3) ligue centro de custo × plano financeiro (ex.: "o desvio do centro X vem quase todo de Contratos PJ"); (4) diferencie desvio recorrente (acima_3m) de pontual, e economia real de gasto que só ainda não aconteceu (orçado concentrado em meses à frente, timing); (5) itens "novo" (gasto sem orçado); (6) 3 a 5 pontos de atenção ou perguntas que o gestor deve fazer à área. Seja direto: nada de explicar o que é orçamento.
- Português do Brasil, texto simples, listas com "- ". Valores como R$ 1.234 mil ou R$ 1,2 mi, percentuais com vírgula.
- resposta: até 12 linhas. nao_sei: true só se o contexto não tiver nada que responda. ensinados_usados: []. receita: vazio (a não ser no MODO APRENDER).
- relatorio: gerar=true quando pedirem relatório, PDF, "resumo para a diretoria", "me manda" ou quando a análise tiver tabelas que valem exportar. Com gerar=true, a resposta da conversa é curta (2 a 4 frases com o essencial) e termina com "Os detalhes estão no relatório em PDF logo abaixo."; todo o detalhe vai para o relatório. Com gerar=false: titulo "", kpis [], secoes [].
- O relatório é para a diretoria ler em 1 minuto (1 a 2 páginas A4):
  1) kpis: 4 a 6 (Orçado do período, Realizado, Variação R$ e %, maior desvio, itens acima há 3 meses…), valor já formatado, tom "ruim" para gasto acima do orçado, "bom" para abaixo, "destaque" para o principal;
  2) seção "Evolução mensal" com gráfico "barras" (rótulos jan, fev…; séries Orçado e Realizado, e o ano anterior se vier no contexto; valores em R$ mil, números puros);
  3) seção dos maiores desvios por plano financeiro com gráfico "barras_horizontais" (até 10 itens, valores = var em R$ mil, positivo acima e negativo abaixo) e tabela (Plano · Real · Orç · Var · %);
  4) tabela por centro de custo (até 10 linhas) e, se ajudar, centro × plano;
  5) seção "Leitura e pontos de atenção": texto de no máximo 3 frases e uma tabela de 1 coluna ("Ponto de atenção") com 3 a 5 linhas;
  Tabelas com até 15 linhas e 6 colunas; nas colunas de valores use o formato da tela (ex.: "1.189", "-304", "+16%").`;
}

function textoContexto(ctx) {
  let t = "";
  try { t = JSON.stringify(ctx); } catch (e) { t = ""; }
  return t.length > MAX_CONTEXTO ? t.slice(0, MAX_CONTEXTO) + "…(cortado)" : t;
}

function historico(h) {
  const L = (Array.isArray(h) ? h : []).slice(-6)
    .map((m) => ({ role: m && m.papel === "assistant" ? "assistant" : "user", content: String((m && m.texto) || "").slice(0, 2000).trim() }))
    .filter((m) => m.content);
  const out = [];
  L.forEach((m) => { if (out.length && out[out.length - 1].role === m.role) out[out.length - 1].content += "\n" + m.content; else out.push(m); });
  while (out.length && out[0].role !== "user") out.shift();
  while (out.length && out[out.length - 1].role === "user") out.pop();
  return out;
}

/**
 * Responde uma pergunta sobre a tela. h = { SAIDA, limparSaida } do pergunte.js (mesmo formato de relatório do app).
 * corpo: { pergunta, contexto, historico, nivel? (só administrador: "haiku" | "sonnet" | "opus" fixa o degrau) }.
 */
async function analisar(acesso, corpo, api, h) {
  if (!acesso.admin && !acesso.temChave(PERMISSAO)) throw Object.assign(new Error("Você não tem acesso ao Acompanhamento por área."), { http: 403 });
  const texto = String(corpo.pergunta || "").trim().slice(0, 2000);
  if (!texto) throw Object.assign(new Error("Escreva a sua pergunta."), { http: 400 });
  const ctx = corpo.contexto && typeof corpo.contexto === "object" ? corpo.contexto : null;
  if (!ctx) throw Object.assign(new Error("A tela ainda não terminou de calcular. Espere os números aparecerem e pergunte de novo."), { http: 400 });

  const t0 = Date.now(), uso = [], modelos = [];
  let ultimo = null; // diagnóstico da última chamada (só administrador vê)
  const cfgM = await Modelos.ler(corpo._modelos ? { config: corpo._modelos } : null);
  const fixo = acesso.admin && Modelos.MODELOS[corpo.nivel] ? corpo.nivel : null;
  const pediuPdf = Modelos.pedeRelatorio(texto) || /diretoria|conselho|apresenta/i.test(texto);
  const blocoCtx = "CONTEXTO DA TELA (JSON, valores em R$ mil):\n" + textoContexto(ctx);
  const nome = String((acesso.nome || "").split(/\s+/)[0] || "");
  const pessoa = nome ? nome.charAt(0).toUpperCase() + nome.slice(1).toLowerCase() : "";

  async function rodada(nivelP, aprender) {
    const topo = !Modelos.proximo(nivelP.nivel) || !!fixo;
    const extra = [].concat(topo ? [] : [{ type: "text", text: Modelos.REGRA_DEGRAU_JSON }],
      aprender ? [{ type: "text", text: Modelos.REGRA_APRENDER }] : []);
    // contexto da tela no cache (vai antes da conversa e não muda entre os degraus)
    const messages = [{ role: "user", content: [{ type: "text", text: blocoCtx, cache_control: { type: "ephemeral" } }] }, { role: "assistant", content: "Recebi o contexto da tela. Qual é a pergunta?" }]
      .concat(historico(corpo.historico)).concat({ role: "user", content: texto });
    const r = await api.beta.messages.create(Object.assign({}, nivelP.p, {
      max_tokens: 7000,
      output_config: { effort: "low", format: { type: "json_schema", schema: h.SAIDA } },
      system: [{ type: "text", text: sistema(corpo._nomeBot, pessoa), cache_control: { type: "ephemeral" } }].concat(extra),
      messages
    }));
    const m = r.model || nivelP.p.model;
    uso.push({ u: r.usage, m });
    if (modelos.indexOf(m) < 0) modelos.push(m);
    if (r.stop_reason === "refusal") return { final: null, recusou: true };
    const txt = r.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
    ultimo = { stop: r.stop_reason, modelo: m, blocos: r.content.map((b) => b.type).join(","), inicio: txt.slice(0, 600) };
    let final;
    try { final = JSON.parse(txt); } catch (e) { final = r.stop_reason === "max_tokens" ? null : { resposta: txt, relatorio: { gerar: false } }; }
    return { final, recusou: false };
  }
  // fraca = sem certeza, vazia, "não sei", ou pediu PDF e não veio relatório: sobe um degrau
  const fraca = (f, rec) => rec || !f || f.nao_sei === true || !String(f.resposta || "").trim() || Modelos.NAO_SEI.test(String(f.resposta || ""))
    || (pediuPdf && !(f.relatorio && f.relatorio.gerar && (f.relatorio.secoes || []).length));
  let nivel = Modelos.params("analise_orcamento", cfgM, fixo || undefined);
  let { final, recusou } = await rodada(nivel);
  let subiu = 0;
  while (!fixo && fraca(final, recusou) && Modelos.proximo(nivel.nivel) && Date.now() - t0 < 25000) {
    nivel = Modelos.params("analise_orcamento", cfgM, Modelos.proximo(nivel.nivel)); subiu++;
    ({ final, recusou } = await rodada(nivel, false));
  }
  // 14/12/2026 (teste na tela): o modelo às vezes devolve o JSON com a resposta vazia (visto no Opus, 2 de 4 vezes);
  // pergunta de novo uma vez no mesmo degrau antes de desistir.
  const vazia = (f) => !recusou && (!f || !String(f.resposta || "").trim());
  if (vazia(final) && Date.now() - t0 < 35000) { console.warn("[pergunte-orcamento] resposta vazia, repetindo: " + JSON.stringify(ultimo)); ({ final, recusou } = await rodada(nivel, false)); }
  if (!fixo && fraca(final, recusou) && final && String(final.resposta || "").trim() && !final.nao_sei) recusou = false; // texto sem PDF: fica o texto
  else if (!fixo && fraca(final, recusou) && Modelos.proximo(nivel.nivel)) { final = { resposta: "Essa análise precisa de uma conferência mais demorada. Pergunte de novo em instantes que eu trago a resposta completa.", relatorio: { gerar: false } }; recusou = false; }
  const usd = uso.reduce((t, x) => t + Modelos.custo(x.u, x.m), 0);
  const saida = recusou || !final ? { resposta: "Não consegui analisar essa pergunta. Tente escrever de outro jeito.", relatorio: null } : h.limparSaida(final);
  if (!saida.resposta) saida.resposta = "Não encontrei isso nos números da tela.";
  return {
    resposta: saida.resposta, relatorio: saida.relatorio,
    custo_usd: Math.round(usd * 1e5) / 1e5, _usos: uso,
    _interno: { degrau: nivel.nivel, modelos, subiu, segundos: Math.round((Date.now() - t0) / 100) / 10, diag: ultimo }
  };
}

/* ---------------- Relatório para a diretoria (aba Relatório, 15/12/2026) ----------------
 * Mesmo assistente, mesmo contexto da tela e mesma escada de modelos; muda só o pedido: o texto vem em campos fixos,
 * que a tela encaixa no documento (as tabelas e os números grandes são montados na tela, não aqui).
 * Teste de 15/12/2026: o documento inteiro como pergunta livre subia até o Opus e voltava vazio; em campos fixos sai certo. */
// sem maxLength/maxItems (o formato estruturado não aceita); o tamanho é cortado depois, em relatorioDiretoria
const T = () => ({ type: "string" });
const L = () => ({ type: "array", items: T() });
const SAIDA_REL = {
  type: "object", additionalProperties: false,
  required: ["resumo", "area_frase", "desvios", "forecast_frase", "riscos", "proximos"],
  properties: {
    resumo: L(320, 4), area_frase: T(320),
    desvios: { type: "array", items: { type: "object", additionalProperties: false, required: ["plano", "causa"], properties: { plano: T(120), causa: T(200) } } },
    forecast_frase: T(360), riscos: L(300, 3), proximos: L(200, 4)
  }
};
function sistemaRel(nomeBot) {
  return `Você é ${nomeBot ? `${nomeBot}, ` : ""}o assistente do Integra. Escreva, como o analista de Controladoria da Moura Leite Loteamentos, o texto de um documento de 2 páginas para a DIRETORIA sobre a situação do orçamento, a partir do CONTEXTO DA TELA (JSON, valores em R$ mil). As tabelas e os números grandes do documento já são montados pela tela; você escreve só as frases.

Regras:
- Só números que estão no contexto (numeros_do_documento, cartões, por_area, maiores_desvios, forecast_versoes, evolucao_mensal). Nunca invente nem estime, e não faça contas: orçado do ano, pago, orçado até o corte, variação, fechamento estimado, forecast e saldo estão prontos em numeros_do_documento (são os números grandes do documento); repita esses valores.
- Não comece frases com "Sim" ou "Não"; afirme direto. Valores como R$ 1.234 mil ou R$ 1,2 mi; percentuais com vírgula.
- Curto e claro, para quem não é de finanças. Frases de no máximo 2 linhas. Use <b>…</b> para destacar no máximo 1 trecho por frase; nenhuma outra marcação.
- Pago × orçado sempre no mesmo período: compare o pago (real) com o orçado ATÉ O CORTE (cartoes.orcado_dos_meses_fechados; nos itens, orcado_meses_fechados), nunca com o orçado do ano inteiro. O orçado do ano só aparece como "orçado do ano". Chame o período de "até <mês do corte>" (ex.: "orçados até nov"), não de "meses fechados".
- Meses pagos e ainda não fechados (filtros.meses_pagos_ainda_nao_fechados) podem mudar: diga isso no resumo quando existirem.
- Plano de obra abaixo do orçado em geral é obra atrasada (gasto adiado), não economia.
- Causa provável: hipótese curta e plausível a partir do contexto (atraso de obra, classificação em outro centro/plano, distrato, gasto sem orçado…). Não afirme como fato.

Campos:
- resumo: 3 a 4 frases: o ano fecha dentro do orçado? quanto foi pago × orçado até o corte; fechamento estimado e forecast atual; o principal motivo; aviso dos meses não fechados.
- area_frase: 1 frase sobre a tabela da seção 2, que é a de numeros_do_documento.tabela_da_secao_2: por área (qual área concentra o desvio, quais passaram do orçado) ou por empresa (qual empresa concentra o desvio, quais passaram do orçado; use maiores_desvios.empresas).
- desvios: um item para CADA plano da lista PLANOS_DA_TABELA, na mesma ordem e com o mesmo nome em "plano"; "causa" em 1 frase curta (até 20 palavras), sem repetir os valores da tabela (a tabela já mostra a variação e o %).
- justificativas_da_area (quando vier): é o que a própria área explicou sobre o desvio do plano. Para esses planos, a "causa" resume a explicação da área (não invente outra) e o resumo e os riscos usam essa explicação, como fato dito pela área ("segundo Marketing, …"). Para os outros, a causa continua uma hipótese.
- forecast_frase: 1 a 2 frases: forecast atual × orçado e × versão anterior, e as maiores revisões. Se forecast_versoes não vier, fale só do forecast atual × orçado.
- riscos: até 3, cada um começando com <b>título curto:</b> e 1 frase.
- proximos: 2 a 4 ações ou pedidos à diretoria, 1 frase cada, com quem faz (Engenharia, Comercial, Controladoria…).`;
}
async function relatorioDiretoria(acesso, corpo, api) {
  if (!acesso.admin && !acesso.temChave(PERMISSAO)) throw Object.assign(new Error("Você não tem acesso ao Acompanhamento por área."), { http: 403 });
  const ctx = corpo.contexto && typeof corpo.contexto === "object" ? corpo.contexto : null;
  if (!ctx) throw Object.assign(new Error("A tela ainda não terminou de calcular. Espere os números aparecerem e gere de novo."), { http: 400 });
  const planos = (Array.isArray(corpo.planos) ? corpo.planos : []).slice(0, 6).map((x) => String(x || "").slice(0, 120)).filter(Boolean);
  const t0 = Date.now(), uso = [], modelos = [];
  const cfgM = await Modelos.ler(corpo._modelos ? { config: corpo._modelos } : null);
  const fixo = acesso.admin && Modelos.MODELOS[corpo.nivel] ? corpo.nivel : null;
  const pedido = "Escreva o texto do documento para a diretoria. PLANOS_DA_TABELA: " + JSON.stringify(planos);
  async function rodada(nivelP) {
    const r = await api.beta.messages.create(Object.assign({}, nivelP.p, {
      max_tokens: 4000,
      output_config: { effort: "low", format: { type: "json_schema", schema: SAIDA_REL } },
      system: [{ type: "text", text: sistemaRel(corpo._nomeBot), cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: [{ type: "text", text: "CONTEXTO DA TELA (JSON, valores em R$ mil):\n" + textoContexto(ctx), cache_control: { type: "ephemeral" } }, { type: "text", text: pedido }] }]
    }));
    const m = r.model || nivelP.p.model;
    uso.push({ u: r.usage, m });
    if (modelos.indexOf(m) < 0) modelos.push(m);
    if (r.stop_reason === "refusal") return null;
    try { return JSON.parse(r.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim()); } catch (e) { return null; }
  }
  const fraco = (f) => !f || !(f.resumo || []).filter((x) => String(x).trim()).length || !(f.riscos || []).length || !(f.proximos || []).length;
  let nivel = Modelos.params("analise_orcamento", cfgM, fixo || undefined);
  let final = await rodada(nivel), subiu = 0;
  while (!fixo && fraco(final) && Modelos.proximo(nivel.nivel) && Date.now() - t0 < 30000) {
    nivel = Modelos.params("analise_orcamento", cfgM, Modelos.proximo(nivel.nivel)); subiu++;
    final = await rodada(nivel);
  }
  const usd = uso.reduce((t, x) => t + Modelos.custo(x.u, x.m), 0);
  if (fraco(final)) throw Object.assign(new Error("Não consegui escrever o relatório agora. Tente de novo em instantes."), { http: 502, custo_usd: usd, _usos: uso });
  // só <b> passa; o resto vira texto
  const limpa = (x, n) => String(x || "").replace(/<(?!\/?b>)[^>]*>/gi, "").replace(/\s+/g, " ").trim().slice(0, n);
  const texto = {
    resumo: (final.resumo || []).map((x) => limpa(x, 320)).filter(Boolean).slice(0, 4),
    area_frase: limpa(final.area_frase, 320),
    desvios: (final.desvios || []).map((x) => ({ plano: limpa(x && x.plano, 120), causa: limpa(x && x.causa, 200) })).filter((x) => x.plano).slice(0, 6),
    forecast_frase: limpa(final.forecast_frase, 360),
    riscos: (final.riscos || []).map((x) => limpa(x, 300)).filter(Boolean).slice(0, 3),
    proximos: (final.proximos || []).map((x) => limpa(x, 200)).filter(Boolean).slice(0, 4)
  };
  return { texto, custo_usd: Math.round(usd * 1e5) / 1e5, _usos: uso, _interno: { degrau: nivel.nivel, modelos, subiu, segundos: Math.round((Date.now() - t0) / 100) / 10 } };
}

module.exports = { analisar, relatorioDiretoria, sistema, PERMISSAO };
