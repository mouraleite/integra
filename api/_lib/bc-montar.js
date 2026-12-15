/*
 * Montar assunto com o Claude (12/12/2026): Configurações gerais do app › Base de conhecimento › Assuntos e processos.
 * A pessoa sobe arquivos de apoio (procedimentos, manuais: PDF, imagem, TXT) e explica o processo por texto ou áudio;
 * o Claude devolve uma resposta curta, até 3 perguntas e a proposta de contexto + etapas do fluxo. A tela aplica a
 * proposta no rascunho do editor; só vai para o assistente do cliente quando a pessoa clica em Salvar.
 * - Login Microsoft pelo gateway (ROTAS_COM_LOGIN). Pode: ADMINISTRADOR ou perfil com mod_cfg_app_cliente.
 * - Os arquivos ficam no bucket "arquivos" em base-conhecimento/<assunto>/; o servidor só lê caminhos dessa pasta.
 * - acao "transcrever": áudio WAV de até 1 minuto (a tela manda em pedaços) pela Azure (cliente-voz.js).
 * - acao "parecido" (13/12/2026): confere se o assunto novo repete um existente (igual / parecido / novo).
 * - acao "diretriz" (13/12/2026): organiza a diretriz/orientação nova e confere conflitos e a regra máxima.
 * - Chave ANTHROPIC_API_KEY só na Vercel.
 */
"use strict";

const { supabaseAdmin } = require("../../lib/supabase-admin");

const Modelos = require("../../lib/claude-modelos");
const PASTA = "base-conhecimento/";
const MAX_ARQ = 10, MAX_BYTES = 20 * 1024 * 1024, MAX_TOTAL = 30 * 1024 * 1024;
const MAX_ETAPAS = 30;
const TIPOS = {
  inicio: "Início (o que o cliente quer)",
  campo: "Perguntar ao cliente (um dado que o assistente pede)",
  decisao: "Decisão (pergunta de sim ou não; usa sim e nao)",
  doc_entrada: "Documento que o cliente envia",
  doc_gerado: "Documento gerado pela empresa (escolha doc da lista)",
  passo: "Passo (o que o assistente explica ou faz)",
  fim: "Fim (como a conversa termina)"
};
const DOCS_GESTAO = ["Aditamento", "Alteração de vencimento", "Autorização de Escritura", "Autorização de terceiros", "Cessão de direitos", "Permuta de lote", "Termo de quitação", "Averbação de quitação em matrícula"];
const UN = ["min", "h", "du", "d"];
const DOCS_BOT = ["Termo de quitação", "Autorização de terceiros"]; // os que o assistente gera sozinho (cliente-docpadrao.js)

const SAIDA = {
  type: "object", additionalProperties: false,
  required: ["resposta", "perguntas", "mudou", "titulo", "icone", "contexto", "etapas"],
  properties: {
    resposta: { type: "string", description: "O que você entendeu e o que mudou no assunto, em até 3 frases curtas." },
    perguntas: { type: "array", items: { type: "string" }, description: "Até 3 perguntas para completar o processo. Vazio se não faltar nada." },
    mudou: { type: "boolean", description: "true se contexto ou etapas mudaram nesta resposta." },
    titulo: { type: "string", description: "Nome curto do assunto (o botão no chat), até 40 caracteres." },
    icone: { type: "string", description: "Um emoji para o assunto." },
    contexto: { type: "string", description: "Contexto do assunto, escrito como se treinasse uma pessoa nova: o que é, quando o cliente pede, regras, prazos, o que pode e o que não pode prometer. Até 2500 caracteres." },
    etapas: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        required: ["id", "tipo", "texto", "sim", "nao", "prox", "doc", "prazo_n", "prazo_un", "clicksign", "salvar_unidade", "conferir"],
        properties: {
          id: { type: "string", description: "Id curto e único da etapa (ex.: e1, e2). Mantenha o id das etapas que já existiam." },
          tipo: { type: "string", enum: Object.keys(TIPOS) },
          texto: { type: "string", description: "Texto curto da etapa (até 200 caracteres). Em doc_gerado, a observação (ex.: enviado por e-mail)." },
          sim: { type: "string", description: "Só em decisao: id da etapa se SIM; vazio = a próxima da lista." },
          nao: { type: "string", description: "Só em decisao: id da etapa se NÃO." },
          prox: { type: "string", description: "Id da próxima etapa quando não for a seguinte da lista; vazio = a seguinte." },
          doc: { type: "string", description: "Só em doc_gerado: um nome da lista de documentos; vazio nos outros tipos." },
          prazo_n: { type: "number", description: "Tempo para processar esta etapa (0 = sem prazo)." },
          prazo_un: { type: "string", enum: UN.concat("") },
          clicksign: { type: "boolean", description: "Só em doc_gerado: true se o documento vai para assinatura eletrônica (Clicksign) no e-mail do cliente." },
          salvar_unidade: { type: "boolean", description: "Só em doc_gerado com clicksign: true se o documento assinado é salvo no anexo da unidade no Sienge." },
          conferir: { type: "boolean", description: "Só em doc_gerado: true se uma pessoa da equipe valida o documento antes de seguir." }
        }
      }
    }
  }
};

const SISTEMA = [
  "Você ajuda a equipe da Moura Leite Loteamentos a montar um ASSUNTO do chat da Área do cliente (app do cliente).",
  "Um assunto vira um botão no chat. O assistente do cliente lê o CONTEXTO (como se fosse uma pessoa nova sendo treinada) e segue o FLUXO, uma etapa por vez.",
  "Você recebe o assunto como está agora, os arquivos de apoio da equipe (procedimentos internos, manuais) e a explicação da pessoa (texto ou áudio transcrito).",
  "",
  "Tipos de etapa: " + Object.entries(TIPOS).map(([k, v]) => k + " = " + v).join("; ") + ".",
  "Documentos que a empresa gera (doc_gerado.doc deve ser um destes, exatamente): " + DOCS_GESTAO.join(", ") + ".",
  "Unidades de prazo: min, h, du (dias úteis), d (dias).",
  "",
  "Regras:",
  "1. O fluxo começa com uma etapa inicio e termina com pelo menos uma etapa fim. No máximo " + MAX_ETAPAS + " etapas; prefira fluxos simples (5 a 12).",
  "2. Nunca invente prazo, valor, taxa, regra ou documento que não esteja nos arquivos ou na fala da pessoa. Se faltar, deixe sem e PERGUNTE.",
  "3. Mantenha o que a pessoa já escreveu e ajuste só o que a nova informação muda. Mantenha os ids das etapas que continuam.",
  "4. Contexto em português claro, sem jargão interno do Sienge quando houver palavra simples; inclua o que o assistente NÃO pode prometer.",
  "5. Pergunte no máximo 3 coisas por vez, as mais importantes para o processo funcionar. Se nada faltar, perguntas vazio.",
  "6. A resposta é curta e direta, em português, falando com a pessoa da equipe.",
  "7. Se a mensagem não tiver informação nova sobre o processo (ex.: só um oi), devolva o assunto como está, mudou = false.",
  "8. Nada de dados pessoais de clientes no contexto ou nas etapas.",
  "9. Em doc_gerado, marque clicksign só quando a pessoa falar em assinatura eletrônica/digital; salvar_unidade só quando falar em guardar o assinado na unidade; conferir quando alguém da equipe precisar validar antes. Só " + DOCS_BOT.join(" e ") + " o assistente gera sozinho; nos outros, deixe os três false. Mantenha os valores que já existiam."
].join("\n");

function responder(res, st, obj) {
  res.statusCode = st;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}
async function lerCorpo(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") { try { return JSON.parse(req.body); } catch (e) { return {}; } }
  const partes = []; let total = 0;
  for await (const c of req) { total += c.length; if (total > 3 * 1024 * 1024) throw Object.assign(new Error("Pedido grande demais."), { http: 413 }); partes.push(c); }
  try { return JSON.parse(Buffer.concat(partes).toString("utf8") || "{}"); } catch (e) { return {}; }
}

const curto = (t, n) => String(t == null ? "" : t).replace(/\s+/g, " ").trim().slice(0, n);

// Assunto que vem da tela, só com o que interessa ao Claude (e sem confiar em nada além disso).
function assuntoLimpo(a) {
  a = a || {};
  const etapas = (Array.isArray(a.etapas) ? a.etapas : []).slice(0, MAX_ETAPAS).map((e) => ({
    id: curto(e.id, 40), tipo: TIPOS[e.tipo] ? e.tipo : "passo", texto: curto(e.texto, 300),
    sim: curto(e.sim, 40), nao: curto(e.nao, 40), prox: curto(e.prox, 40), doc: curto(e.doc, 60), obs: curto(e.obs, 200), entrega: e.tipo === "doc_gerado" && e.entrega ? { clicksign: !!e.entrega.clicksign, salvar_unidade: !!e.entrega.salvarUnidade, conferir: !!e.entrega.conferir } : undefined,
    prazo: e.prazo && Number(e.prazo.n) > 0 && UN.includes(e.prazo.un) ? { n: Number(e.prazo.n), un: e.prazo.un } : undefined
  }));
  return { titulo: curto(a.titulo, 60), icone: curto(a.icone, 4), contexto: String(a.contexto || "").slice(0, 3000), etapas };
}

// Confere a proposta do Claude. Devolve as etapas no formato do editor, ou null se não servir.
function validarEtapas(L) {
  if (!Array.isArray(L) || L.length < 2 || L.length > MAX_ETAPAS) return null;
  const ids = new Set();
  const out = [];
  for (const e of L) {
    if (!e || !TIPOS[e.tipo]) return null;
    let id = curto(e.id, 40).replace(/[^\w-]/g, "");
    if (!id || ids.has(id)) id = "e" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    ids.add(id);
    const x = { id, tipo: e.tipo, texto: curto(e.texto, 300) };
    if (e.tipo === "decisao") { if (e.sim) x.sim = curto(e.sim, 40); if (e.nao) x.nao = curto(e.nao, 40); }
    else if (e.tipo !== "fim" && e.prox) x.prox = curto(e.prox, 40);
    if (e.tipo === "doc_gerado") {
      const d = DOCS_GESTAO.find((n) => n.toLowerCase() === String(e.doc || "").trim().toLowerCase());
      if (!d) return null;
      x.doc = d; x.obs = x.texto; x.texto = d;
      const cs = !!e.clicksign, en = { clicksign: cs, salvarUnidade: cs && !!e.salvar_unidade, conferir: !!e.conferir };
      if (DOCS_BOT.includes(d) && (en.clicksign || en.conferir)) x.entrega = en;
    }
    if (e.tipo !== "inicio" && e.tipo !== "fim" && Number(e.prazo_n) > 0 && UN.includes(e.prazo_un)) x.prazo = { n: Math.min(999, Math.round(Number(e.prazo_n) * 10) / 10), un: e.prazo_un };
    if (e.tipo !== "inicio" && e.tipo !== "fim" && !x.texto) return null;
    out.push(x);
  }
  if (out[0].tipo !== "inicio" || !out.some((e) => e.tipo === "fim")) return null;
  // Ligações para etapas que não existem: some a ligação (vai para a seguinte).
  out.forEach((e) => ["sim", "nao", "prox"].forEach((k) => { if (e[k] && (!ids.has(e[k]) || e[k] === e.id)) delete e[k]; }));
  return out;
}

function historico(msgs) {
  const L = (Array.isArray(msgs) ? msgs : []).slice(-20)
    .map((m) => ({ role: m && m.de === "claude" ? "assistant" : "user", content: curto(m && m.texto, 4000) }))
    .filter((m) => m.content);
  // A API exige começar pelo usuário e alternar.
  const out = [];
  L.forEach((m) => { if (!out.length && m.role !== "user") return; if (out.length && out[out.length - 1].role === m.role) out[out.length - 1].content += "\n" + m.content; else out.push(m); });
  return out;
}

async function lerArquivos(lista, assId) {
  const st = supabaseAdmin().storage.from("arquivos");
  const pref = PASTA + assId + "/";
  const blocos = [], avisos = [];
  let total = 0;
  for (const f of (Array.isArray(lista) ? lista : []).slice(0, MAX_ARQ)) {
    const chave = String((f && f.chave) || "");
    const nome = curto(f && f.nome, 120) || chave.split("/").pop();
    if (!chave.startsWith(pref) || chave.includes("..")) { avisos.push(nome + ": fora da pasta do assunto"); continue; }
    const r = await st.download(chave);
    if (r.error || !r.data) { avisos.push(nome + ": não consegui abrir"); continue; }
    const buf = Buffer.from(await r.data.arrayBuffer());
    if (buf.length > MAX_BYTES || total + buf.length > MAX_TOTAL) { avisos.push(nome + ": grande demais"); continue; }
    total += buf.length;
    const ext = (nome.split(".").pop() || "").toLowerCase();
    const tipo = String((f && f.tipo) || "").toLowerCase();
    if (ext === "pdf" || tipo === "application/pdf") blocos.push({ type: "document", title: nome, source: { type: "base64", media_type: "application/pdf", data: buf.toString("base64") } });
    else if (/^(png|jpe?g|webp|gif)$/.test(ext)) blocos.push({ type: "image", source: { type: "base64", media_type: ext === "jpg" ? "image/jpeg" : "image/" + ext, data: buf.toString("base64") } });
    else if (/^(txt|md|csv)$/.test(ext)) blocos.push({ type: "document", title: nome, source: { type: "text", media_type: "text/plain", data: buf.toString("utf8").slice(0, 200000) } });
    else avisos.push(nome + ": formato não lido (salve como PDF)");
  }
  return { blocos, avisos };
}

async function montar(corpo, api) {
  const assId = curto(corpo.assuntoId, 60).replace(/[^\w-]/g, "");
  const texto = String(corpo.texto || "").trim().slice(0, 12000);
  if (!texto) throw Object.assign(new Error("Escreva ou grave a explicação."), { http: 400 });
  const atual = assuntoLimpo(corpo.assunto);
  const { blocos, avisos } = assId ? await lerArquivos(corpo.arquivos, assId) : { blocos: [], avisos: [] };
  if (blocos.length) blocos[blocos.length - 1].cache_control = { type: "ephemeral" };
  const msgs = historico(corpo.msgs);
  const primeiro = [{ type: "text", text: "Arquivos de apoio da equipe" + (blocos.length ? " (abaixo):" : ": nenhum.") }].concat(blocos);
  const ultima = "Assunto como está agora no editor (JSON):\n" + JSON.stringify(atual) + "\n\nMensagem da pessoa:\n" + texto;
  // Os arquivos vão na 1ª mensagem (com cache), a conversa no meio e o assunto atual + a mensagem nova no fim.
  const messages = [];
  if (msgs.length) {
    messages.push({ role: "user", content: primeiro.concat({ type: "text", text: msgs[0].content }) });
    msgs.slice(1).forEach((m) => messages.push(m));
    if (messages[messages.length - 1].role === "user") messages.push({ role: "assistant", content: "Certo." });
    messages.push({ role: "user", content: ultima });
  } else messages.push({ role: "user", content: primeiro.concat({ type: "text", text: ultima }) });
  // A rota tem 60 s: modo rápido (saída até 2,5x mais rápida) e esforço baixo; se o modo rápido não estiver
  // disponível (limite ou conta), repete no modo normal.
  const pedido = {
    ...(await Modelos.para("bc_montar")).p, max_tokens: 12000,
    thinking: { type: "adaptive" },
    output_config: { effort: "low", format: { type: "json_schema", schema: SAIDA } },
    system: SISTEMA,
    messages
  };
  let r;
  try { r = await api.beta.messages.create(Object.assign(/opus/.test(pedido.model) ? { speed: "fast" } : {}, pedido)); }
  catch (e) { if (!(e && (e.status === 400 || e.status === 429))) throw e; r = await api.beta.messages.create(pedido); }
  await require("../../lib/claude-uso").registrar("base_conhecimento", r.usage, r.model || pedido.model);
  if (r.stop_reason === "refusal") return { resposta: "Não consegui ajudar com esse pedido. Explique de outro jeito.", perguntas: [], mudou: false, avisos };
  if (r.stop_reason === "max_tokens") return { resposta: "A resposta ficou longa demais. Tente explicar uma parte do processo por vez.", perguntas: [], mudou: false, avisos };
  const txt = r.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
  let o; try { o = JSON.parse(txt); } catch (e) { return { resposta: "Não entendi a resposta do Claude. Tente de novo.", perguntas: [], mudou: false, avisos }; }
  const perguntas = (Array.isArray(o.perguntas) ? o.perguntas : []).map((p) => curto(p, 300)).filter(Boolean).slice(0, 3);
  const saida = { resposta: curto(o.resposta, 1200) || "Pronto.", perguntas, mudou: false, avisos };
  if (o.mudou) {
    const etapas = validarEtapas(o.etapas);
    if (etapas) Object.assign(saida, { mudou: true, etapas, contexto: String(o.contexto || "").trim().slice(0, 3000), titulo: curto(o.titulo, 60), icone: curto(o.icone, 4) });
    else saida.resposta += " (Não apliquei o fluxo proposto porque ele veio incompleto; peça de novo.)";
  }
  return saida;
}

/* ---------- 13/12/2026 (Z75): assunto repetido ----------
   Antes de criar (e ao salvar) um assunto, compara o pedido com os assuntos que já existem (settings/ia_assuntos).
   1º passo sem custo: palavras em comum (sem acento e sem palavras vazias) escolhem os mais próximos;
   2º passo: o Claude decide igual / parecido / novo. */
async function lerSettingJson(chave) {
  const r = await supabaseAdmin().from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
  let v = r && r.data ? r.data.valor : null;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
  return v && typeof v === "object" ? v : {};
}
const VAZIAS = new Set("a o as os um uma uns umas de da do das dos em no na nos nas para pra por pelo pela com sem que se e ou ao aos à às é ser ter tem quando como qual quais seu sua seus suas meu minha eu ele ela cliente clientes quer quero querer pedir pede pedido sobre isso esse essa este esta mais muito já não sim vai vou ver fazer feito todo toda tudo".split(" "));
function palavras(t) {
  return new Set(String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !VAZIAS.has(w)).map((w) => w.slice(0, 6)));
}
function textoDoAssunto(a) {
  const et = (Array.isArray(a.etapas) ? a.etapas : []).map((e) => [e.texto, e.doc, e.obs].filter(Boolean).join(" ")).join(" ");
  return [a.titulo, a.titulo, a.contexto, et].filter(Boolean).join(" ");
}
// Parte das palavras do pedido que aparece no assunto (o pedido costuma ser curto) + Jaccard para desempatar.
function semelhanca(q, a) {
  const P = palavras(q), A = palavras(textoDoAssunto(a));
  if (!P.size || !A.size) return 0;
  let n = 0; P.forEach((w) => { if (A.has(w)) n++; });
  return 0.8 * (n / P.size) + 0.2 * (n / (P.size + A.size - n));
}
function candidatos(texto, itens, ignorar, max) {
  const L = (Array.isArray(itens) ? itens : []).filter((a) => a && a.id && a.id !== ignorar && String(a.titulo || "").trim());
  return L.map((a) => ({ a, s: semelhanca(texto, a) })).sort((x, y) => y.s - x.s).slice(0, max || 8);
}
const SAIDA_PARECIDO = {
  type: "object", additionalProperties: false, required: ["veredito", "assuntoId", "motivo", "diferenca"],
  properties: {
    veredito: { type: "string", enum: ["igual", "parecido", "novo"], description: "igual = o pedido é o mesmo processo de um assunto existente; parecido = sobrepõe bastante, mas pode haver diferença real; novo = não há assunto que trate disso." },
    assuntoId: { type: "string", description: "Id do assunto existente mais próximo (vazio quando novo)." },
    motivo: { type: "string", description: "Em 1 frase curta, por que é igual/parecido (ou por que é novo)." },
    diferenca: { type: "string", description: "Em parecido: o que o pedido traz de diferente do existente, em 1 frase. Vazio nos outros." }
  }
};
const SISTEMA_PARECIDO = [
  "Você confere se a equipe da Moura Leite Loteamentos está criando um ASSUNTO repetido no chat da Área do cliente.",
  "Cada assunto é um processo que o cliente pede pelo chat (ex.: Termo de quitação, Troca de vencimento, Cessão de direitos).",
  "Compare o PEDIDO NOVO com os ASSUNTOS EXISTENTES e decida:",
  "- igual: o pedido resolve a mesma necessidade do cliente que um existente, mesmo com outras palavras (ex.: 'documento que prove que paguei tudo' = Termo de quitação). Assunto desativado também conta.",
  "- parecido: a necessidade é próxima e o fluxo seria em grande parte o mesmo, mas há uma diferença que pode justificar outro assunto (outro público, outra etapa, outro documento).",
  "- novo: nenhum existente trata disso.",
  "Na dúvida entre igual e parecido, escolha parecido. Na dúvida entre parecido e novo, escolha parecido. Responda em português, curto."
].join("\n");
async function chamarClaude(api, pedido) {
  let r;
  pedido = Object.assign({}, (await Modelos.para("bc_montar")).p, pedido);
  try { r = await api.beta.messages.create(Object.assign(/opus/.test(pedido.model) ? { speed: "fast" } : {}, pedido)); }
  catch (e) { if (!(e && (e.status === 400 || e.status === 429))) throw e; r = await api.beta.messages.create(pedido); }
  await require("../../lib/claude-uso").registrar("base_conhecimento", r.usage, r.model || pedido.model);
  if (r.stop_reason === "refusal" || r.stop_reason === "max_tokens") return null;
  try { return JSON.parse(r.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim()); } catch (e) { return null; }
}
const resumoAss = (a) => ({ id: a.id, titulo: curto((a.icone ? a.icone + " " : "") + a.titulo, 70), ativo: a.ativo !== false });
async function parecido(corpo, api, lerAss) {
  const texto = [corpo.titulo, corpo.texto, corpo.contexto].map((t) => String(t || "").trim()).filter(Boolean).join("\n").slice(0, 6000);
  if (texto.length < 8) throw Object.assign(new Error("Explique o que o cliente vai pedir neste assunto."), { http: 400 });
  const itens = ((await (lerAss || (() => lerSettingJson("settings/ia_assuntos")))()) || {}).itens || [];
  const ignorar = curto(corpo.ignorarId, 60);
  const L = candidatos(texto, itens, ignorar, 8);
  if (!L.length) return { veredito: "novo", motivo: "Ainda não há outros assuntos.", candidatos: [] };
  const lista = L.map(({ a }) => ({ id: a.id, titulo: curto(a.titulo, 60), ativo: a.ativo !== false, contexto: curto(a.contexto, 700),
    etapas: (Array.isArray(a.etapas) ? a.etapas : []).slice(0, 15).map((e) => curto([e.texto, e.doc].filter(Boolean).join(" · "), 120)).filter(Boolean) }));
  const etapasNovo = (Array.isArray(corpo.etapas) ? corpo.etapas : []).slice(0, 15).map((e) => curto(e && e.texto, 120)).filter(Boolean);
  const o = await chamarClaude(api, {
    max_tokens: 2000,
    thinking: { type: "adaptive" }, output_config: { effort: "low", format: { type: "json_schema", schema: SAIDA_PARECIDO } },
    system: SISTEMA_PARECIDO,
    messages: [{ role: "user", content: "ASSUNTOS EXISTENTES (JSON):\n" + JSON.stringify(lista) + "\n\nPEDIDO NOVO:\n" + texto + (etapasNovo.length ? "\nEtapas do rascunho: " + etapasNovo.join(" | ") : "") }]
  });
  const cand = L.slice(0, 3).map(({ a }) => resumoAss(a));
  if (!o) return { veredito: "novo", motivo: "", candidatos: cand, semConferencia: true };
  const ex = itens.find((a) => a && a.id === o.assuntoId && a.id !== ignorar);
  const veredito = ["igual", "parecido"].indexOf(o.veredito) >= 0 && ex ? o.veredito : "novo";
  return { veredito, assunto: veredito !== "novo" ? resumoAss(ex) : null, motivo: curto(o.motivo, 300), diferenca: veredito === "parecido" ? curto(o.diferenca, 300) : "", candidatos: cand };
}

/* ---------- 13/12/2026 (Z76): diretriz nova por áudio ou texto ----------
   O Claude organiza o que a pessoa disse ou escreveu, confere conflito com as diretrizes e orientações que já existem
   e a REGRA MÁXIMA (api/_lib/cliente-ia.js). Nada é gravado aqui: a tela mostra e a pessoa aprova. */
const SAIDA_DIRETRIZ = {
  type: "object", additionalProperties: false,
  required: ["titulo", "texto", "secao", "conflitos", "regraMaxima", "saudavel", "ajustes"],
  properties: {
    titulo: { type: "string", description: "Título curto da situação (até 60 caracteres). Em dica/orientação/correção, um resumo de 3 a 6 palavras." },
    texto: { type: "string", description: "A instrução organizada, em frases curtas e claras, no tom de instrução ao assistente (ex.: 'Quando o cliente..., explique...'). Sem os erros da fala, sem repetir. Já corrigida para respeitar a regra máxima. Até 1500 caracteres." },
    secao: { type: "string", description: "Id da diretriz (do sistema ou da equipe) onde isso se encaixa melhor, da lista; 'geral' se nenhuma." },
    conflitos: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "titulo", "trecho", "explicacao"],
      properties: { id: { type: "string" }, titulo: { type: "string" }, trecho: { type: "string", description: "O trecho da diretriz existente que conflita (até 200 caracteres)." }, explicacao: { type: "string", description: "Por que conflita, em 1 frase." } } } },
    regraMaxima: { type: "object", additionalProperties: false, required: ["original_ok", "texto_ok", "problemas"],
      properties: { original_ok: { type: "boolean", description: "O que a pessoa pediu respeita a regra máxima?" }, texto_ok: { type: "boolean", description: "O texto organizado (campo texto) respeita a regra máxima?" }, problemas: { type: "array", items: { type: "string" }, description: "O que violava a regra máxima e como foi tratado, 1 frase cada." } } },
    saudavel: { type: "object", additionalProperties: false, required: ["ok", "motivo"], properties: { ok: { type: "boolean", description: "O texto organizado é uma orientação saudável para o atendimento (respeitosa, honesta, sem pressão)?" }, motivo: { type: "string" } } },
    ajustes: { type: "array", items: { type: "string" }, description: "O que você mudou em relação ao original (até 5 itens, 1 frase cada)." }
  }
};
const TIPOS_DIR = { diretriz: "diretriz (como o assistente deve se portar numa situação)", dica: "dica", orientacao: "orientação", correcao: "correção (algo que o assistente fez errado)" };
function sistemaDiretriz(REGRA_MAXIMA) {
  return [
    "Você ajuda a equipe da Moura Leite Loteamentos a escrever instruções para o assistente virtual da Área do cliente (chat do app).",
    "A pessoa da equipe explicou por texto ou por áudio transcrito (pode ter erros de fala, repetições e ideias soltas). Sua tarefa:",
    "1. Organizar a ideia em texto claro, curto e escrito como instrução ao assistente, mantendo a intenção da pessoa. Não invente regra, valor, prazo ou procedimento que ela não disse.",
    "2. Conferir se conflita com as DIRETRIZES e ORIENTAÇÕES EXISTENTES (listadas com id). Só aponte conflito real (instruções que não dá para seguir ao mesmo tempo), não sobreposição.",
    "3. Conferir a REGRA MÁXIMA abaixo. Se o pedido violar, reescreva o texto numa versão saudável que preserve o que for legítimo (ex.: avisar com clareza de um prazo real em vez de pressionar) e explique em problemas. Se não houver versão saudável possível, texto_ok = false.",
    "4. Sugerir a seção (id da lista) onde a instrução se encaixa.",
    "",
    REGRA_MAXIMA,
    "",
    "Responda em português do Brasil."
  ].join("\n");
}
async function diretriz(corpo, api, ler) {
  const texto = String(corpo.texto || "").trim().slice(0, 6000);
  if (texto.length < 10) throw Object.assign(new Error("Explique a situação e como o assistente deve agir (pelo menos 10 letras)."), { http: 400 });
  const tipo = TIPOS_DIR[corpo.tipo] ? corpo.tipo : "diretriz";
  const IA = require("./cliente-ia");
  const ori = (await (ler || (() => lerSettingJson("settings/ia_orientacoes")))()) || {};
  const ed = curto(corpo.editandoId, 60);
  const dirs = (Array.isArray(ori.diretrizes) ? ori.diretrizes : []).filter((d) => d && d.id !== ed && d.ativo !== false);
  const itens = (Array.isArray(ori.itens) ? ori.itens : []).filter((x) => x && x.id !== ed && x.ativo !== false).slice(0, 80);
  const existentes = IA.ROTEIRO.map((x) => ({ id: x.id, titulo: x.titulo, texto: curto(x.texto, 900), de: "sistema" }))
    .concat(dirs.map((d) => ({ id: d.id, titulo: curto(d.titulo, 80), texto: curto(d.texto, 900), de: "equipe" })))
    .concat(itens.map((x) => ({ id: x.id, titulo: (TIPOS_DIR[x.tipo] ? x.tipo : "orientacao") + " em " + (x.secao || "geral"), texto: curto(x.texto, 400), de: "orientacao" })));
  const secoes = IA.ROTEIRO.map((x) => x.id).concat(dirs.map((d) => d.id), "geral");
  const o = await chamarClaude(api, {
    max_tokens: 6000,
    thinking: { type: "adaptive" }, output_config: { effort: "low", format: { type: "json_schema", schema: SAIDA_DIRETRIZ } },
    system: sistemaDiretriz(IA.REGRA_MAXIMA),
    messages: [{ role: "user", content: "DIRETRIZES E ORIENTAÇÕES EXISTENTES (JSON):\n" + JSON.stringify(existentes) +
      "\n\nTIPO DO QUE ESTÁ SENDO CRIADO: " + TIPOS_DIR[tipo] + (corpo.secao ? "\nSeção escolhida pela pessoa: " + curto(corpo.secao, 60) : "") +
      (corpo.titulo ? "\nTítulo escrito pela pessoa: " + curto(corpo.titulo, 80) : "") + "\n\nO QUE A PESSOA DISSE/ESCREVEU:\n" + texto }]
  });
  if (!o) throw Object.assign(new Error("O Claude não conseguiu organizar este texto. Explique de outro jeito."), { http: 422 });
  const porId = {}; existentes.forEach((x) => { porId[x.id] = x; });
  const conflitos = (Array.isArray(o.conflitos) ? o.conflitos : []).filter((c) => c && porId[c.id]).slice(0, 5)
    .map((c) => ({ id: c.id, titulo: porId[c.id].titulo, de: porId[c.id].de, trecho: curto(c.trecho, 220), explicacao: curto(c.explicacao, 300) }));
  const rm = o.regraMaxima || {}, sd = o.saudavel || {};
  const out = {
    titulo: curto(o.titulo, 80), texto: String(o.texto || "").trim().slice(0, 1500),
    secao: secoes.indexOf(o.secao) >= 0 ? o.secao : (secoes.indexOf(corpo.secao) >= 0 ? corpo.secao : "geral"),
    conflitos,
    regraMaxima: { original_ok: rm.original_ok !== false, texto_ok: rm.texto_ok !== false, problemas: (Array.isArray(rm.problemas) ? rm.problemas : []).map((p) => curto(p, 300)).filter(Boolean).slice(0, 5) },
    saudavel: { ok: sd.ok !== false, motivo: curto(sd.motivo, 300) },
    ajustes: (Array.isArray(o.ajustes) ? o.ajustes : []).map((p) => curto(p, 240)).filter(Boolean).slice(0, 5),
    conferidoEm: new Date().toISOString()
  };
  if (!out.texto) throw Object.assign(new Error("O Claude não devolveu o texto organizado. Tente de novo."), { http: 422 });
  out.bloqueado = !out.regraMaxima.texto_ok || !out.saudavel.ok;
  return out;
}

const ultimas = new Map();
module.exports = async function handler(req, res) {
  if (String(req.method || "").toUpperCase() !== "POST") return responder(res, 405, { erro: "Use POST." });
  const email = String(req.integraEmail || "").toLowerCase();
  if (!email) return responder(res, 401, { erro: "Entre com a sua conta Microsoft da Moura Leite." });
  try {
    const acesso = await require("./pergunte")._teste.acessoDe(email);
    // 16/12/2026: montar texto da Base é edição: exige "Editar" nas Configurações gerais do app.
    if (!acesso.admin && !acesso.temExata("sub_cfg_app_geral_editar")) return responder(res, 403, { erro: "Seu perfil não tem Editar nas Configurações gerais do app." });
    const corpo = await lerCorpo(req);
    const agora = Date.now(), L = (ultimas.get(email) || []).filter((t) => agora - t < 60000);
    if (L.length >= 30) return responder(res, 429, { erro: "Aguarde um minuto." });
    ultimas.set(email, L.concat(agora));
    if (corpo.acao === "transcrever") {
      const m = /^data:audio\/wav;base64,([A-Za-z0-9+/=]+)$/.exec(String(corpo.audio || ""));
      if (!m) return responder(res, 400, { erro: "Áudio inválido. Grave de novo." });
      const t = await require("./cliente-voz").transcrever(Buffer.from(m[1], "base64"));
      if (t.indisponivel) return responder(res, 503, { erro: "A transcrição de áudio não está configurada. Escreva a explicação." });
      return responder(res, 200, { texto: t.texto || "" });
    }
    if (["montar", "parecido", "diretriz"].indexOf(corpo.acao) >= 0) {
      if (!process.env.ANTHROPIC_API_KEY) return responder(res, 503, { erro: "A chave do Claude não está configurada na Vercel." });
      const Anthropic = require("@anthropic-ai/sdk");
      const A = Anthropic.default || Anthropic;
      const api = new A({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 55000, maxRetries: 0 });
      if (corpo.acao === "parecido") return responder(res, 200, await parecido(corpo, api));
      if (corpo.acao === "diretriz") return responder(res, 200, await diretriz(corpo, api));
      return responder(res, 200, await montar(corpo, api));
    }
    return responder(res, 400, { erro: "Ação desconhecida." });
  } catch (e) {
    const st = (e && e.http) || (e && e.status >= 400 && e.status < 600 ? 502 : 500);
    console.error("[bc-montar]", e && e.message);
    return responder(res, st, { erro: st === 502 ? "O Claude não respondeu agora. Tente de novo." : String((e && e.message) || "Erro.").slice(0, 200) });
  }
};
module.exports._teste = { montar, validarEtapas, assuntoLimpo, historico, SAIDA, parecido, diretriz, candidatos, semelhanca, palavras, SAIDA_PARECIDO, SAIDA_DIRETRIZ };
