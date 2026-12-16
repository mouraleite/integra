/*
 * Receitas aprendidas pelos assistentes (14/12/2026).
 * Quando uma mensagem sobe de degrau (Haiku → Sonnet → Opus) e o degrau de cima resolve, ele escreve uma "receita"
 * curta e genérica (o caminho: que consulta fazer e como responder, sem nomes, CPF nem valores). Nas próximas
 * perguntas parecidas, a receita vai junto das diretrizes para o Haiku, que passa a resolver sem subir.
 * A equipe revê em Configurações gerais do app › Base de conhecimento › Aprendido pelos assistentes.
 * Guardado em configuracoes settings/ia_receitas_<cliente|pergunte> = { itens: [...] }. Sem migração.
 */
"use strict";

const TIPOS = { cliente: "settings/ia_receitas_cliente", pergunte: "settings/ia_receitas_pergunte" };
const MAX_ITENS = 300;
const VAZIAS = new Set("a o as os um uma uns umas de da do das dos em no na nos nas para pra por pelo pela com sem que se e ou ao aos à às é ser ter tem quando como qual quais seu sua seus suas meu minha eu ele ela quer quero querer pedir pede sobre isso esse essa este esta mais muito já não sim vai vou ver fazer feito todo toda tudo oi ola bom dia boa tarde noite obrigado obrigada por favor gostaria saber preciso posso pode voce vc".split(" "));

function palavras(t) {
  return new Set(String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !VAZIAS.has(w) && !/^\d+$/.test(w)).map((w) => w.slice(0, 6)));
}
function semelhanca(P, A) {
  if (!P.size || !A.size) return 0;
  let n = 0; P.forEach((w) => { if (A.has(w)) n++; });
  return 0.7 * (n / P.size) + 0.3 * (n / (P.size + A.size - n));
}

// Tira dado pessoal e números: CPF/CNPJ, telefone, e-mail, R$, datas e números grandes.
function anonimizar(t, max) {
  return String(t || "")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[e-mail]")
    .replace(/\d{2,3}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}/g, "[doc]")
    .replace(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/g, "[doc]")
    .replace(/\(?\d{2}\)?\s?9?\d{4}-?\d{4}/g, "[telefone]")
    .replace(/R\$\s*[\d.,]+/gi, "R$ N")
    .replace(/\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/g, "[data]")
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, "[data]")
    .replace(/\b[A-Za-z]{0,2}-?\d+([.,\-\/]\d+)*\b/g, "N")
    .replace(/\s+/g, " ").trim().slice(0, max || 300);
}

function db() { return require("./supabase-admin").supabaseAdmin(); }
const cache = {};
async function ler(tipo, o) {
  if (o && o.doc) return o.doc;
  const c = cache[tipo];
  if (c && Date.now() - c.em < 2 * 60000) return c.v;
  let v = { itens: [] };
  try {
    const r = await db().from("configuracoes").select("valor").eq("chave", TIPOS[tipo]).maybeSingle();
    if (r.data && r.data.valor && Array.isArray(r.data.valor.itens)) v = r.data.valor;
  } catch (e) { console.warn("[ia-receitas] ler " + (e && e.message)); }
  cache[tipo] = { em: Date.now(), v };
  return v;
}
async function gravar(tipo, v, o) {
  cache[tipo] = { em: Date.now(), v };
  if (o && o.gravar) return o.gravar(v);
  const w = await db().from("configuracoes").upsert({ chave: TIPOS[tipo], valor: v }, { onConflict: "chave" });
  if (w.error) throw w.error;
}

// Até 3 receitas ativas mais parecidas com a pergunta (semelhança ≥ 0,45).
async function parecidas(texto, tipo, o) {
  const P = palavras(texto);
  if (!P.size) return [];
  const doc = await ler(tipo, o);
  return (doc.itens || []).filter((x) => x && x.ativo !== false && x.receita)
    .map((x) => ({ x, s: semelhanca(P, new Set(x.palavras || [])) }))
    .filter((y) => y.s >= 0.45).sort((a, b) => b.s - a.s || (b.x.usos || 0) - (a.x.usos || 0)).slice(0, 3).map((y) => y.x);
}

function bloco(L) {
  if (!L || !L.length) return "";
  return "Perguntas parecidas que já foram resolvidas antes nesta empresa. Siga o mesmo caminho (as mesmas consultas e o mesmo jeito de responder). " +
    "Os valores e dados vêm SEMPRE das ferramentas desta conversa, nunca daqui. Se algo aqui conflitar com as diretrizes, valem as diretrizes.\n" +
    L.map((x, i) => (i + 1) + ". Pergunta: \"" + x.pergunta + "\"" + (x.ferramentas && x.ferramentas.length ? " · consultas: " + x.ferramentas.join(", ") : "") + "\n   Caminho: " + x.receita).join("\n");
}

// Grava a receita escrita pelo degrau de cima (ou soma numa parecida que já existe).
async function aprender(tipo, d, o) {
  try {
    const receita = anonimizar(d && d.receita, 500);
    const pergunta = anonimizar(d && d.pergunta, 300);
    if (receita.length < 15 || pergunta.length < 4) return null;
    const P = palavras(pergunta);
    if (!P.size) return null;
    (o && o.doc) ? null : delete cache[tipo];
    const doc = await ler(tipo, o);
    const itens = Array.isArray(doc.itens) ? doc.itens.slice() : [];
    const agora = new Date().toISOString();
    const ferramentas = [...new Set((d.ferramentas || []).map((x) => String(x).slice(0, 40)))].slice(0, 6);
    let it = itens.map((x) => ({ x, s: semelhanca(P, new Set(x.palavras || [])) })).filter((y) => y.s >= 0.6).sort((a, b) => b.s - a.s)[0];
    if (it) {
      it = it.x;
      it.n = (it.n || 1) + 1; it.ultimaEm = agora; it.modelo = d.modelo || it.modelo;
      if (!it.editadaPor) it.receita = receita; // receita corrigida pela equipe não é trocada
      it.ferramentas = [...new Set((it.ferramentas || []).concat(ferramentas))].slice(0, 6);
    } else {
      it = { id: "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), pergunta, palavras: [...P], ferramentas, receita, modelo: d.modelo || "", n: 1, usos: 0, criadaEm: agora, ultimaEm: agora, ativo: true };
      itens.push(it);
    }
    if (itens.length > MAX_ITENS) {
      itens.sort((a, b) => ((b.usos || 0) + (b.n || 0)) - ((a.usos || 0) + (a.n || 0)) || String(b.ultimaEm).localeCompare(String(a.ultimaEm)));
      itens.length = MAX_ITENS;
    }
    await gravar(tipo, { itens, em: agora }, o);
    return it;
  } catch (e) { console.warn("[ia-receitas] aprender " + (e && e.message)); return null; }
}

// O Haiku (ou o Sonnet) resolveu com a ajuda destas receitas: soma o uso.
async function usadas(tipo, ids, o) {
  try {
    if (!ids || !ids.length) return;
    (o && o.doc) ? null : delete cache[tipo];
    const doc = await ler(tipo, o);
    const itens = Array.isArray(doc.itens) ? doc.itens : [];
    let mudou = false;
    itens.forEach((x) => { if (ids.indexOf(x.id) >= 0) { x.usos = (x.usos || 0) + 1; x.usadaEm = new Date().toISOString(); mudou = true; } });
    if (mudou) await gravar(tipo, Object.assign({}, doc, { itens }), o);
  } catch (e) { console.warn("[ia-receitas] usadas " + (e && e.message)); }
}

// Tela da Base de conhecimento.
async function listar() {
  const [c, p] = await Promise.all([ler("cliente"), ler("pergunte")]);
  const tira = (x, tipo) => ({ id: x.id, tipo, pergunta: x.pergunta, receita: x.receita, ferramentas: x.ferramentas || [], n: x.n || 1, usos: x.usos || 0, modelo: x.modelo || "", criadaEm: x.criadaEm, ultimaEm: x.ultimaEm, usadaEm: x.usadaEm || "", ativo: x.ativo !== false, editadaPor: x.editadaPor || "" });
  return { itens: (c.itens || []).map((x) => tira(x, "cliente")).concat((p.itens || []).map((x) => tira(x, "pergunte"))) };
}
async function salvar(corpo, email) {
  const tipo = TIPOS[corpo && corpo.tipo] ? corpo.tipo : null;
  if (!tipo) throw Object.assign(new Error("Assistente inválido."), { http: 400 });
  delete cache[tipo];
  const doc = await ler(tipo);
  const itens = Array.isArray(doc.itens) ? doc.itens : [];
  const i = itens.findIndex((x) => x.id === String(corpo.id || ""));
  if (i < 0) throw Object.assign(new Error("Receita não encontrada."), { http: 404 });
  if (corpo.apagar === true) itens.splice(i, 1);
  else {
    if (typeof corpo.ativo === "boolean") itens[i].ativo = corpo.ativo;
    if (typeof corpo.receita === "string") {
      const r = anonimizar(corpo.receita, 500);
      if (r.length < 15) throw Object.assign(new Error("Escreva o caminho com pelo menos 15 caracteres."), { http: 400 });
      itens[i].receita = r; itens[i].editadaPor = email; itens[i].editadaEm = new Date().toISOString();
    }
  }
  await gravar(tipo, Object.assign({}, doc, { itens }));
  return { ok: true };
}

module.exports = { TIPOS, palavras, semelhanca, anonimizar, parecidas, bloco, aprender, usadas, listar, salvar, _limpar: () => { Object.keys(cache).forEach((k) => delete cache[k]); } };
