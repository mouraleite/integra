/*
 * Pergunte ao Integra: perguntas que o assistente não soube responder (13/12/2026).
 * - Quando o Claude marca nao_sei (ou a resposta diz "não tenho/não encontrei"), a pergunta vira uma "lacuna" em
 *   configuracoes settings/pergunte_lacunas. Pergunta igual ainda aberta não duplica: soma vezes e quem perguntou.
 * - Quem responde: settings/pergunte_config.respondeLacunas (padrão israel@mouraleite.com.br). Recebe push e, no
 *   Integra, o pop-up "pergunte-lacuna" (js/nucleo/pergunte-lacunas.js) pede o print de onde a informação está,
 *   o material de apoio e como fazer a consulta.
 * - As lacunas respondidas entram nas instruções do assistente ("Como achar no Integra, ensinado pela equipe") e,
 *   quando a resposta usa uma delas, o app mostra o print e o material (links assinados por 1 hora).
 * 13/12/2026 (2): quem responde também pode explicar por áudio (o texto transcrito vem em "falado"). Ao salvar, o
 *   Claude lê a pergunta, a explicação, o áudio transcrito e os prints e escreve a "receita" que o assistente segue
 *   (passos, ferramenta, outras formas de perguntar) e diz se o assistente já consegue responder com o que tem.
 *   Sem nada mapeado, a pergunta vai para o Roadmap (api/_lib/roadmap.js) como urgente, importante ou irrelevante,
 *   guardando o funcionário que perguntou.
 * Sem dado pessoal de cliente: a pergunta passa por limparTexto (CPF e telefone mascarados) antes de gravar.
 */
"use strict";

const { supabaseAdmin } = require("../../lib/supabase-admin");
const DadosBase = require("../../js/nucleo/dados-base.js");

const DOC = "settings/pergunte_lacunas";
const CFG = "settings/pergunte_config";
const PADRAO_RESPONDE = ["israel@mouraleite.com.br"];
const MAX_ITENS = 500, MAX_ENSINADO = 40, MAX_CHARS = 6000;
const BUCKET = "arquivos", PASTA = "pergunte-lacunas/";
const db = () => supabaseAdmin();

const hojeIso = () => new Date().toISOString();
const dobra = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const s = (v, n) => String(v == null ? "" : v).trim().slice(0, n);

async function ler(chave) {
  const r = await db().from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
  if (r && r.error) throw r.error;
  let v = r && r.data ? r.data.valor : null;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
  return v && typeof v === "object" ? v : {};
}
async function gravar(chave, valor) {
  const r = await db().from("configuracoes").upsert({ chave, valor }, { onConflict: "chave" });
  if (r && r.error) throw r.error;
}

async function responsaveis() {
  try {
    const c = await ler(CFG);
    const L = (Array.isArray(c.respondeLacunas) ? c.respondeLacunas : []).map((e) => String(e || "").toLowerCase().trim()).filter((e) => /@/.test(e));
    return L.length ? L : PADRAO_RESPONDE.slice();
  } catch (e) { return PADRAO_RESPONDE.slice(); }
}
/** Quem vê e responde (Suporte › Suporte agente, 13/12/2026): administrador, perfil com a permissão do Suporte agente
 *  (sub_seg_geral_roadmap) ou quem está em respondeLacunas. Aceita o acesso ou só o e-mail (uso antigo). */
async function podeResponder(acesso) {
  const a = acesso && typeof acesso === "object" ? acesso : { email: acesso };
  if (a.admin) return true;
  if (typeof a.temBase === "function" && a.temBase("sub_seg_geral_roadmap")) return true;
  return (await responsaveis()).indexOf(String(a.email || "").toLowerCase()) >= 0;
}
const negar = () => Object.assign(new Error("Só quem responde as perguntas sem resposta do Pergunte pode ver esta lista."), { http: 403 });

let ensCache = null;
function limparCache() { ensCache = null; }

/** Guarda a pergunta sem resposta. Devolve { item, novo }. Nunca lança. */
async function registrar(acesso, pergunta, opcoes) {
  const o = opcoes || {};
  try {
    const p = s(pergunta, 300);
    const chave = dobra(p).replace(/^(oi|ola|bom dia|boa tarde|boa noite) /, "");
    if (chave.length < 8) return { item: null, novo: false };
    const doc = await ler(DOC);
    const itens = Array.isArray(doc.itens) ? doc.itens : [];
    const email = String(acesso.email || "").toLowerCase();
    // 23/12/2026: a mesma pergunta já foi para o Roadmap (item aberto): soma no item, guarda quem perguntou para o
    // aviso de pronto, e não abre lacuna nova nem avisa quem responde de novo. O bot diz a prioridade e a previsão.
    const noRoadmap = itens.find((x) => x && x.status === "roadmap" && x.chave === chave && x.roadmap && x.roadmap.id);
    if (noRoadmap) {
      const R = o.roadmap || require("./roadmap");
      const rm = await R.somarPedido(noRoadmap.id, email);
      if (rm) {
        noRoadmap.vezes = (noRoadmap.vezes || 1) + 1;
        noRoadmap.ultima = hojeIso();
        if ((noRoadmap.quem || []).indexOf(email) < 0) noRoadmap.quem = (noRoadmap.quem || []).concat(email).slice(-30);
        await gravar(DOC, Object.assign({}, doc, { itens: itens.slice(-MAX_ITENS) }));
        return { item: noRoadmap, novo: false, roadmap: rm };
      }
    }
    let it = itens.find((x) => x && x.status === "aberta" && x.chave === chave);
    const novo = !it;
    if (it) {
      it.vezes = (it.vezes || 1) + 1;
      it.ultima = hojeIso();
      if ((it.quem || []).indexOf(email) < 0) it.quem = (it.quem || []).concat(email).slice(-30);
    } else {
      it = { id: "L" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), em: hojeIso(), ultima: hojeIso(), por: email, nome: s(acesso.nome, 80), pergunta: p, chave, vezes: 1, quem: [email], status: "aberta" };
      itens.push(it);
    }
    // 15/12/2026: guarda a conversa até a pergunta (últimas mensagens) e a resposta do bot, para quem ensina ver o contexto.
    const ctx = (Array.isArray(o.contexto) ? o.contexto : []).slice(-6)
      .map((m) => ({ papel: m && m.papel === "assistant" ? "assistant" : "user", texto: s(m && m.texto, 700) })).filter((m) => m.texto);
    if (ctx.length || o.resposta) it.contexto = { msgs: ctx, resposta: s(o.resposta, 700), em: hojeIso() };
    await gravar(DOC, Object.assign({}, doc, { itens: itens.slice(-MAX_ITENS) }));
    if (novo && o.avisar !== false) {
      const push = o.push || require("../../lib/push");
      for (const r of await responsaveis()) {
        await push.enviar(r, { titulo: "Pergunta sem resposta no Pergunte ao Integra", corpo: (acesso.nome || email) + ": " + p.slice(0, 160), url: "/?tab=roadmap", tag: "pergunte-lacuna" });
      }
    }
    return { item: it, novo };
  } catch (e) {
    console.warn("[pergunte-lacunas] registrar: " + e.message);
    return { item: null, novo: false };
  }
}

const resumo = (x) => ({ id: x.id, em: x.em, ultima: x.ultima || x.em, por: x.por, nome: x.nome || "", pergunta: x.pergunta, vezes: x.vezes || 1, quem: (x.quem || []).length, status: x.status, resposta: x.resposta || null, roadmap: x.roadmap || null, contexto: x.contexto || null, retorno: x.retorno ? { texto: x.retorno.texto, tipo: x.retorno.tipo, lidos: (x.retorno.lidoPor || []).length } : null });

const PRIO_TXT = { urgente: "urgente", importante: "importante", irrelevante: "baixa" };
/** Frase do bot quando a pergunta já está no Roadmap. */
function textoNoRoadmap(rm) {
  const pv = rm && /^\d{4}-\d{2}-\d{2}$/.test(rm.previsao || "") ? rm.previsao.split("-").reverse().join("/") : "";
  return "Isso ainda não está no Integra: já está no Roadmap de melhorias, com prioridade " + (PRIO_TXT[rm && rm.prioridade] || "importante")
    + (rm && rm.status === "em_andamento" ? ", em andamento" : "")
    + (pv ? " e previsão para " + pv : ", ainda sem previsão de entrega")
    + ". Você será avisado no celular quando ficar pronto.";
}

async function listar(acesso) {
  if (!(await podeResponder(acesso))) throw negar();
  const itens = Array.isArray((await ler(DOC)).itens) ? (await ler(DOC)).itens : [];
  const abertas = itens.filter((x) => x && x.status === "aberta").sort((a, b) => String(a.em).localeCompare(String(b.em))).map(resumo);
  const respondidas = itens.filter((x) => x && x.status === "respondida").slice(-10).reverse().map(resumo);
  return { abertas, respondidas, pode: true };
}

// Caminho no bucket só dentro da pasta da própria lacuna (pergunte-lacunas/<id>/...).
function caminhoOk(caminho, id) {
  const c = String(caminho || "").replace(/^\/+/, "");
  return c.indexOf(PASTA + id + "/") === 0 && c.indexOf("..") < 0 && c.length < 300 ? c : "";
}
function linkOk(u) {
  const t = s(u, 500);
  return /^https?:\/\/[^\s]+$/i.test(t) ? t : "";
}

async function responder(acesso, corpo, opcoes) {
  if (!(await podeResponder(acesso))) throw negar();
  const o = opcoes || {};
  const id = s(corpo.id, 40);
  const como = s(corpo.como, 2000), falado = s(corpo.falado, 6000);
  if (como.length < 10 && falado.length < 10) throw Object.assign(new Error("Explique como fazer essa consulta (escrevendo ou por áudio): onde fica no Integra e os passos."), { http: 400 });
  const doc = await ler(DOC);
  const itens = Array.isArray(doc.itens) ? doc.itens : [];
  const it = itens.find((x) => x && x.id === id);
  if (!it) throw Object.assign(new Error("Pergunta não encontrada."), { http: 404 });
  const prints = (Array.isArray(corpo.prints) ? corpo.prints : []).map((c) => caminhoOk(c, id)).filter(Boolean).slice(0, 3);
  const m = corpo.material || {};
  const material = { link: linkOk(m.link), caminho: caminhoOk(m.caminho, id), nome: s(m.nome, 120) };
  it.status = "respondida";
  it.resposta = { como: como || falado.slice(0, 2000), falado: falado || "", tela: s(corpo.tela, 200), prints, material: material.link || material.caminho ? material : null, por: acesso.email, nome: s(acesso.nome, 80), em: hojeIso() };
  // O Claude transforma a explicação (texto, áudio e prints) na receita que o assistente segue.
  let aprendido = null;
  if (o.claude) {
    try { aprendido = await aprender(it, o.claude, o.ferramentas || []); } catch (e) { console.warn("[pergunte-lacunas] aprender: " + e.message); }
    if (aprendido) it.resposta.aprendido = aprendido;
  }
  // 16/12/2026: retorno organizado para quem perguntou (push + balão no Pergunte do app).
  const base = [it.resposta.tela ? "Tela: " + it.resposta.tela : "", it.resposta.como, it.resposta.falado].filter(Boolean).join("\n");
  const ret = await textoRetorno(o.claude, it, "respondida", base);
  it.retorno = { texto: ret.texto, tipo: "respondida", em: hojeIso(), lidoPor: [] };
  await gravar(DOC, Object.assign({}, doc, { itens }));
  limparCache();
  await avisarQuemPerguntou(it, acesso, o, "Sua pergunta foi respondida");
  return { ok: true, item: resumo(it), aprendido, retorno: it.retorno.texto, retorno_custo_usd: ret.custo_usd };
}

const SCHEMA_APRENDER = {
  type: "object", additionalProperties: false,
  required: ["receita", "ferramenta", "outras_formas", "consegue_hoje", "falta"],
  properties: {
    receita: { type: "string", description: "Passos objetivos para responder essa pergunta no futuro: qual tela/ferramenta, filtros, que número olhar e como explicar. Até 900 caracteres." },
    ferramenta: { type: "string", description: "Nome exato da ferramenta do assistente que traz o dado, ou vazio se nenhuma traz" },
    outras_formas: { type: "array", items: { type: "string" }, description: "Até 5 outras formas de fazer a mesma pergunta" },
    consegue_hoje: { type: "boolean", description: "true se o assistente já consegue responder com as ferramentas que tem; false se o dado só existe na tela e precisa de desenvolvimento" },
    falta: { type: "string", description: "Se consegue_hoje = false: o que precisa ser desenvolvido (curto). Senão vazio." }
  }
};

/** Chama o Claude com a pergunta, a explicação, o áudio transcrito e os prints. Devolve a receita (ou null). */
async function aprender(it, claude, ferramentas) {
  const r0 = it.resposta;
  const conteudo = [];
  const st = db().storage.from(BUCKET);
  for (const c of (r0.prints || []).slice(0, 3)) {
    try {
      const d = await st.download(DadosBase.chaveStorage(c));
      if (d && d.data) { const b = Buffer.from(await d.data.arrayBuffer()); if (b.length < 4.5 * 1024 * 1024) conteudo.push({ type: "image", source: { type: "base64", media_type: /\.png$/i.test(c) ? "image/png" : "image/jpeg", data: b.toString("base64") } }); }
    } catch (e) { /* segue sem o print */ }
  }
  conteudo.push({ type: "text", text: [
    "Pergunta que o assistente não soube responder: " + it.pergunta,
    r0.tela ? "Tela no menu: " + r0.tela : "",
    r0.como ? "Explicação escrita de quem conhece o Integra: " + r0.como : "",
    r0.falado ? "Explicação falada (transcrição do áudio): " + r0.falado : "",
    conteudo.length ? "Os prints acima mostram onde a informação fica no Integra." : "",
    "Ferramentas que o assistente tem hoje:\n" + ferramentas.map((f) => "- " + f.name + ": " + String(f.description || "").slice(0, 200)).join("\n")
  ].filter(Boolean).join("\n\n") });
  const mp = (await require("../../lib/claude-modelos").para("lacunas")).p;
  const r = await (claude.beta ? claude.beta.messages : claude.messages).create({
    ...mp, max_tokens: 3000,
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA_APRENDER } },
    system: "Você ajuda o assistente interno do Integra (sistema da Moura Leite Loteamentos) a aprender. Com a pergunta e a explicação de quem conhece o sistema (texto, áudio transcrito e prints), escreva a receita que o assistente vai seguir nas próximas vezes. Seja fiel à explicação: não invente telas, números nem regras. Português do Brasil.",
    messages: [{ role: "user", content: conteudo }]
  });
  if (r.stop_reason === "refusal") return null;
  const txt = (r.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
  const j = JSON.parse(txt);
  const custo = require("../../lib/claude-modelos").custo(r.usage, r.model || mp.model);
  return { receita: s(j.receita, 1200), ferramenta: s(j.ferramenta, 60), outras: (j.outras_formas || []).map((x) => s(x, 160)).filter(Boolean).slice(0, 5), consegue: j.consegue_hoje !== false, falta: s(j.falta, 400), custo_usd: Math.round(custo * 1e5) / 1e5, em: hojeIso() };
}

/* 16/12/2026: retorno para quem perguntou. O Claude reescreve o que o responsável escreveu em poucas frases simples,
   sem termos técnicos; sem o Claude (ou com erro) sai um texto padrão. Fica em it.retorno e aparece no Pergunte do app. */
const SCHEMA_RETORNO = { type: "object", additionalProperties: false, required: ["texto"], properties: { texto: { type: "string", description: "De 2 a 4 frases curtas, em português do Brasil, falando direto com quem perguntou." } } };
const TECNICO = /\b(api|apis|branch|endpoint|banco de dados|supabase|vercel|json|sql|deploy|backend|frontend|token|webhook)\b/gi;
function retornoPadrao(it, tipo, base) {
  const limpo = String(base || "").replace(TECNICO, "").replace(/\s{2,}/g, " ").trim();
  // A nota do Roadmap costuma ser técnica: no texto padrão ela não vai.
  if (tipo === "roadmap") return "Ainda não temos essa informação no Integra. Sua pergunta entrou na lista de melhorias e você será avisado quando estiver pronta.";
  return "Já dá para achar essa informação no Integra." + (limpo ? " " + limpo.slice(0, 400).replace(/([^.!?])$/, "$1.") : "") + " Pode perguntar de novo ao assistente que ele já sabe responder.";
}
async function textoRetorno(claude, it, tipo, base) {
  if (!claude || !String(base || "").trim()) return { texto: retornoPadrao(it, tipo, base), custo_usd: 0 };
  try {
    const mp = (await require("../../lib/claude-modelos").para("lacunas")).p;
    const r = await (claude.beta ? claude.beta.messages : claude.messages).create({
      ...mp, max_tokens: 1200,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA_RETORNO } },
      system: "Você escreve o retorno para um colaborador da Moura Leite Loteamentos que fez uma pergunta ao assistente do Integra (o sistema da empresa) e ficou sem resposta. Use o que o responsável escreveu, de forma organizada e amigável, em 2 a 4 frases curtas. Sem termos técnicos: não fale em API, branch, banco de dados, sistema de terceiros por sigla técnica, código ou desenvolvimento interno; diga em linguagem de negócio o que vai acontecer ou onde achar. Não invente prazos, telas nem números. Não use nomes de pessoas além de quem perguntou.",
      messages: [{ role: "user", content: [
        "Pergunta feita: " + it.pergunta,
        tipo === "roadmap" ? "Situação: a informação ainda não existe no Integra e a pergunta entrou na lista de melhorias." : "Situação: a informação já existe no Integra; o responsável explicou onde achar.",
        "O que o responsável escreveu: " + String(base).slice(0, 3000)
      ].join("\n\n") }]
    });
    if (r.stop_reason === "refusal") throw new Error("recusa");
    const j = JSON.parse((r.content || []).filter((b) => b.type === "text").map((b) => b.text).join(""));
    const texto = s(j.texto, 900);
    if (!texto) throw new Error("vazio");
    return { texto, custo_usd: require("../../lib/claude-modelos").custo(r.usage, r.model || mp.model) };
  } catch (e) {
    console.warn("[pergunte-lacunas] retorno: " + e.message);
    return { texto: retornoPadrao(it, tipo, base), custo_usd: 0 };
  }
}
async function avisarQuemPerguntou(it, acesso, o, titulo) {
  const push = o.push || require("../../lib/push");
  for (const e of (it.quem || []).filter((x) => x && x !== acesso.email)) {
    try { await push.enviar(e, { titulo, corpo: it.retorno.texto.slice(0, 220), url: "/gestao", tag: "pergunte-lacuna-" + it.id }); } catch (x) {}
  }
}

/** Retornos ainda não lidos de quem perguntou (aparecem no Pergunte do app, mesmo sem push). */
async function retornosDe(email) {
  const e = String(email || "").toLowerCase();
  if (!e) return [];
  const doc = await ler(DOC);
  return (Array.isArray(doc.itens) ? doc.itens : [])
    .filter((x) => x && x.retorno && x.retorno.texto && (x.quem || []).map((q) => String(q).toLowerCase()).includes(e) && !(x.retorno.lidoPor || []).includes(e))
    .slice(-5).map((x) => ({ id: x.id, pergunta: x.pergunta, texto: x.retorno.texto, tipo: x.retorno.tipo, em: x.retorno.em }));
}
async function retornoLido(email, id) {
  const e = String(email || "").toLowerCase();
  const doc = await ler(DOC);
  const itens = Array.isArray(doc.itens) ? doc.itens : [];
  const it = itens.find((x) => x && x.id === s(id, 40));
  if (!it || !it.retorno || !(it.quem || []).map((q) => String(q).toLowerCase()).includes(e)) return { ok: true };
  it.retorno.lidoPor = Array.from(new Set([...(it.retorno.lidoPor || []), e])).slice(-50);
  await gravar(DOC, Object.assign({}, doc, { itens }));
  return { ok: true };
}

/** "Não tem nada mapeado": a pergunta vai para o Roadmap com a prioridade escolhida e sai da fila do pop-up. */
async function paraRoadmap(acesso, corpo, opcoes) {
  if (!(await podeResponder(acesso))) throw negar();
  const o = opcoes || {};
  const doc = await ler(DOC);
  const itens = Array.isArray(doc.itens) ? doc.itens : [];
  const it = itens.find((x) => x && x.id === s(corpo.id, 40));
  if (!it) throw Object.assign(new Error("Pergunta não encontrada."), { http: 404 });
  const R = o.roadmap || require("./roadmap");
  const item = await R.deLacuna(acesso, it, s(corpo.prioridade, 20), s(corpo.nota, 2000));
  // Respondida continua ensinando o assistente (ao menos a tela); só a aberta sai da fila como "roadmap".
  if (it.status !== "respondida") it.status = "roadmap";
  it.roadmap = { id: item.id, prioridade: item.prioridade, por: acesso.email, em: hojeIso() };
  // 16/12/2026: retorno organizado (sem termos técnicos) para quem perguntou. Se já foi respondida, o retorno de lá vale.
  let custo = 0;
  if (it.status !== "respondida") {
    const ret = await textoRetorno(o.claude, it, "roadmap", s(corpo.nota, 2000));
    custo = ret.custo_usd;
    it.retorno = { texto: ret.texto, tipo: "roadmap", em: hojeIso(), lidoPor: [] };
  }
  await gravar(DOC, Object.assign({}, doc, { itens }));
  if (it.status !== "respondida") await avisarQuemPerguntou(it, acesso, o, "Sua pergunta virou uma melhoria do Integra");
  return { ok: true, roadmap: item, retorno: it.retorno ? it.retorno.texto : "", retorno_custo_usd: custo };
}

async function descartar(acesso, corpo) {
  if (!(await podeResponder(acesso))) throw negar();
  const doc = await ler(DOC);
  const itens = Array.isArray(doc.itens) ? doc.itens : [];
  const it = itens.find((x) => x && x.id === s(corpo.id, 40));
  if (!it) throw Object.assign(new Error("Pergunta não encontrada."), { http: 404 });
  it.status = "descartada";
  it.descartada = { por: acesso.email, em: hojeIso(), motivo: s(corpo.motivo, 200) };
  await gravar(DOC, Object.assign({}, doc, { itens }));
  return { ok: true };
}

/** Texto para as instruções do assistente: as respondidas mais recentes, até ~6 mil caracteres. Cache de 5 min. */
async function ensinado() {
  if (ensCache && Date.now() - ensCache.t < 5 * 60000) return ensCache.v;
  let v = { texto: "", ids: [] };
  try {
    const itens = Array.isArray((await ler(DOC)).itens) ? (await ler(DOC)).itens : [];
    const resp = itens.filter((x) => x && x.status === "respondida" && x.resposta && x.resposta.como).slice(-MAX_ENSINADO).reverse();
    const linhas = [];
    let total = 0;
    for (const x of resp) {
      const a = x.resposta.aprendido;
      const l = `- [${x.id}] Pergunta: ${x.pergunta}${a && a.outras && a.outras.length ? "\n  Também perguntam: " + a.outras.join(" | ") : ""}\n  Como achar: ${(a && a.receita ? a.receita : x.resposta.como).replace(/\s+/g, " ")}${a && a.ferramenta ? " (ferramenta: " + a.ferramenta + ")" : ""}${x.resposta.tela ? " (tela: " + x.resposta.tela + ")" : ""}${a && a.consegue === false ? " [o assistente ainda não tem esse dado: indique a tela]" : ""}${(x.resposta.prints || []).length || x.resposta.material ? " [tem print/material de apoio]" : ""}`;
      if (total + l.length > MAX_CHARS) break;
      linhas.push(l); total += l.length; v.ids.push(x.id);
    }
    v.texto = linhas.join("\n");
  } catch (e) { console.warn("[pergunte-lacunas] ensinado: " + e.message); }
  ensCache = { t: Date.now(), v };
  return v;
}

/** Print e material de apoio das lacunas usadas na resposta (links assinados por 1 hora). */
async function anexos(ids) {
  const L = [...new Set((Array.isArray(ids) ? ids : []).map((x) => s(x, 40)).filter(Boolean))].slice(0, 3);
  if (!L.length) return [];
  const itens = Array.isArray((await ler(DOC)).itens) ? (await ler(DOC)).itens : [];
  const st = db().storage.from(BUCKET);
  const assinar = async (c) => {
    try { const r = await st.createSignedUrl(DadosBase.chaveStorage(c), 3600); return r && r.data ? r.data.signedUrl : ""; } catch (e) { return ""; }
  };
  const out = [];
  for (const id of L) {
    const x = itens.find((i) => i && i.id === id && i.status === "respondida" && i.resposta);
    if (!x) continue;
    const prints = (await Promise.all((x.resposta.prints || []).map(assinar))).filter(Boolean);
    const m = x.resposta.material;
    const material = !m ? null : m.link ? { nome: m.nome || "Material de apoio", url: m.link } : m.caminho ? { nome: m.nome || "Material de apoio", url: await assinar(m.caminho) } : null;
    if (prints.length || (material && material.url)) out.push({ id, pergunta: x.pergunta, tela: x.resposta.tela || "", prints, material: material && material.url ? material : null });
  }
  return out;
}

module.exports = { registrar, listar, responder, descartar, paraRoadmap, aprender, textoRetorno, retornoPadrao, retornosDe, retornoLido, ensinado, anexos, responsaveis, podeResponder, limparCache, caminhoOk, DOC, CFG, PADRAO_RESPONDE, textoNoRoadmap };
