/*
 * Pergunte ao Integra: perguntas que o assistente não soube responder (13/12/2026).
 * - Quando o Claude marca nao_sei (ou a resposta diz "não tenho/não encontrei"), a pergunta vira uma "lacuna" em
 *   configuracoes settings/pergunte_lacunas. Pergunta igual ainda aberta não duplica: soma vezes e quem perguntou.
 * - Quem responde: settings/pergunte_config.respondeLacunas (padrão israel@mouraleite.com.br). Recebe push e, no
 *   Integra, o pop-up "pergunte-lacuna" (js/nucleo/pergunte-lacunas.js) pede o print de onde a informação está,
 *   o material de apoio e como fazer a consulta.
 * - As lacunas respondidas entram nas instruções do assistente ("Como achar no Integra, ensinado pela equipe") e,
 *   quando a resposta usa uma delas, o app mostra o print e o material (links assinados por 1 hora).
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
async function podeResponder(email) {
  return (await responsaveis()).indexOf(String(email || "").toLowerCase()) >= 0;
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
    await gravar(DOC, Object.assign({}, doc, { itens: itens.slice(-MAX_ITENS) }));
    if (novo && o.avisar !== false) {
      const push = o.push || require("../../lib/push");
      for (const r of await responsaveis()) {
        await push.enviar(r, { titulo: "Pergunta sem resposta no Pergunte ao Integra", corpo: (acesso.nome || email) + ": " + p.slice(0, 160), url: "/", tag: "pergunte-lacuna" });
      }
    }
    return { item: it, novo };
  } catch (e) {
    console.warn("[pergunte-lacunas] registrar: " + e.message);
    return { item: null, novo: false };
  }
}

const resumo = (x) => ({ id: x.id, em: x.em, ultima: x.ultima || x.em, por: x.por, nome: x.nome || "", pergunta: x.pergunta, vezes: x.vezes || 1, quem: (x.quem || []).length, status: x.status, resposta: x.resposta || null });

async function listar(acesso) {
  if (!(await podeResponder(acesso.email))) throw negar();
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
  if (!(await podeResponder(acesso.email))) throw negar();
  const o = opcoes || {};
  const id = s(corpo.id, 40);
  const como = s(corpo.como, 2000);
  if (como.length < 10) throw Object.assign(new Error("Explique como fazer essa consulta (onde fica no Integra e os passos)."), { http: 400 });
  const doc = await ler(DOC);
  const itens = Array.isArray(doc.itens) ? doc.itens : [];
  const it = itens.find((x) => x && x.id === id);
  if (!it) throw Object.assign(new Error("Pergunta não encontrada."), { http: 404 });
  const prints = (Array.isArray(corpo.prints) ? corpo.prints : []).map((c) => caminhoOk(c, id)).filter(Boolean).slice(0, 3);
  const m = corpo.material || {};
  const material = { link: linkOk(m.link), caminho: caminhoOk(m.caminho, id), nome: s(m.nome, 120) };
  it.status = "respondida";
  it.resposta = { como, tela: s(corpo.tela, 200), prints, material: material.link || material.caminho ? material : null, por: acesso.email, nome: s(acesso.nome, 80), em: hojeIso() };
  await gravar(DOC, Object.assign({}, doc, { itens }));
  limparCache();
  // Avisa quem perguntou.
  const push = o.push || require("../../lib/push");
  for (const e of (it.quem || []).filter((x) => x && x !== acesso.email)) {
    await push.enviar(e, { titulo: "Sua pergunta foi respondida", corpo: (acesso.nome ? acesso.nome.split(/\s+/)[0] : "A equipe") + " explicou onde achar: " + it.pergunta.slice(0, 140), url: "/vistoria-app/", tag: "pergunte-lacuna-" + it.id });
  }
  return { ok: true, item: resumo(it) };
}

async function descartar(acesso, corpo) {
  if (!(await podeResponder(acesso.email))) throw negar();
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
      const l = `- [${x.id}] Pergunta: ${x.pergunta}\n  Como achar: ${x.resposta.como.replace(/\s+/g, " ")}${x.resposta.tela ? " (tela: " + x.resposta.tela + ")" : ""}${(x.resposta.prints || []).length || x.resposta.material ? " [tem print/material de apoio]" : ""}`;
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

module.exports = { registrar, listar, responder, descartar, ensinado, anexos, responsaveis, podeResponder, limparCache, caminhoOk, DOC, CFG, PADRAO_RESPONDE };
