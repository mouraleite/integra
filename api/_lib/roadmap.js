/*
 * Roadmap do Integra (13/12/2026): fila de melhorias, no menu Segurança, ao lado da Auditoria do Sistema.
 * - Entra aqui a pergunta do Pergunte ao Integra que quem responde as lacunas (padrão israel@) marcou como
 *   "não tem nada mapeado": guarda a pergunta, quem perguntou (o funcionário de origem), quantas vezes e a nota.
 * - Também dá para criar um item à mão pela tela.
 * - Prioridade: urgente, importante ou irrelevante. Situação: novo, em andamento, feito ou descartado.
 * - Quando o item fica "feito", quem perguntou recebe um aviso no celular.
 * Fica em configuracoes settings/roadmap (sem tabela nova). Grava só pelo servidor (/api/pergunte).
 */
"use strict";

const { supabaseAdmin } = require("../../lib/supabase-admin");

const DOC = "settings/roadmap";
const PRIORIDADES = ["urgente", "importante", "irrelevante"];
const STATUS = ["novo", "em_andamento", "feito", "descartado"];
const MAX_ITENS = 1000;
const db = () => supabaseAdmin();
const s = (v, n) => String(v == null ? "" : v).trim().slice(0, n);
const agora = () => new Date().toISOString();

async function ler() {
  const r = await db().from("configuracoes").select("valor").eq("chave", DOC).maybeSingle();
  if (r && r.error) throw r.error;
  let v = r && r.data ? r.data.valor : null;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
  return v && typeof v === "object" && Array.isArray(v.itens) ? v : { itens: [] };
}
async function gravar(doc) {
  const r = await db().from("configuracoes").upsert({ chave: DOC, valor: { itens: doc.itens.slice(-MAX_ITENS) } }, { onConflict: "chave" });
  if (r && r.error) throw r.error;
}

/** Quem vê e mexe: administrador, perfil com a permissão do Roadmap, ou quem responde as lacunas do Pergunte. */
async function pode(acesso, responsaveis) {
  if (acesso.admin || acesso.temBase("sub_seg_geral_roadmap")) return true;
  const L = typeof responsaveis === "function" ? await responsaveis() : [];
  return L.indexOf(String(acesso.email || "").toLowerCase()) >= 0;
}
const negar = () => Object.assign(new Error("Sem permissão para o Roadmap."), { http: 403 });
const prio = (p) => (PRIORIDADES.indexOf(p) >= 0 ? p : "");

async function listar(acesso, responsaveis) {
  if (!(await pode(acesso, responsaveis))) throw negar();
  const doc = await ler();
  return { itens: doc.itens.slice().reverse(), prioridades: PRIORIDADES, status: STATUS };
}

/** Item vindo de uma pergunta sem resposta do Pergunte. */
async function deLacuna(acesso, lac, prioridade, nota) {
  const p = prio(prioridade);
  if (!p) throw Object.assign(new Error("Escolha a prioridade: urgente, importante ou irrelevante."), { http: 400 });
  const doc = await ler();
  let it = doc.itens.find((x) => x && x.origem && x.origem.lacunaId === lac.id);
  if (!it) {
    it = { id: "R" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), criadoEm: agora(), criadoPor: acesso.email, status: "novo", notas: [] };
    doc.itens.push(it);
  }
  Object.assign(it, {
    titulo: s(lac.pergunta, 200), descricao: s(nota, 2000) || it.descricao || "",
    prioridade: p, atualizadoEm: agora(),
    origem: { tipo: "pergunte", lacunaId: lac.id, pergunta: s(lac.pergunta, 300), por: lac.por, nome: s(lac.nome, 80), quem: (lac.quem || []).slice(0, 30), vezes: lac.vezes || 1, em: lac.em }
  });
  if (nota) it.notas = (it.notas || []).concat({ em: agora(), por: acesso.email, texto: s(nota, 1000) }).slice(-50);
  await gravar(doc);
  return it;
}

/** 23/12/2026: a mesma pergunta voltou ao Pergunte e já está no Roadmap. Soma +1 no item e põe quem perguntou na
 *  lista de avisados, sem novo aviso a quem responde. Devolve { prioridade, previsao, status } ou null (item fechado). */
async function somarPedido(lacunaId, email) {
  const doc = await ler();
  const it = doc.itens.find((x) => x && x.origem && x.origem.lacunaId === lacunaId);
  if (!it || (it.status !== "novo" && it.status !== "em_andamento")) return null;
  const e = String(email || "").toLowerCase();
  it.origem.vezes = (it.origem.vezes || 1) + 1;
  if (e && (it.origem.quem || []).indexOf(e) < 0) it.origem.quem = (it.origem.quem || []).concat(e).slice(-30);
  it.origem.ultima = agora();
  await gravar(doc);
  return { id: it.id, prioridade: it.prioridade, previsao: it.previsao || "", status: it.status };
}

/** Cria (sem id) ou altera um item pela tela: título, descrição, prioridade, situação e nota nova. */
async function salvar(acesso, corpo, responsaveis, push) {
  if (!(await pode(acesso, responsaveis))) throw negar();
  const doc = await ler();
  const id = s(corpo.id, 40);
  let it = id ? doc.itens.find((x) => x && x.id === id) : null;
  if (id && !it) throw Object.assign(new Error("Item não encontrado."), { http: 404 });
  const antes = it ? it.status : "";
  if (!it) {
    const titulo = s(corpo.titulo, 200);
    if (titulo.length < 5) throw Object.assign(new Error("Escreva o título da melhoria."), { http: 400 });
    it = { id: "R" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), criadoEm: agora(), criadoPor: acesso.email, status: "novo", notas: [], origem: { tipo: "manual", por: acesso.email, nome: s(acesso.nome, 80) } };
    doc.itens.push(it);
  }
  if (corpo.titulo != null && s(corpo.titulo, 200).length >= 5) it.titulo = s(corpo.titulo, 200);
  if (corpo.descricao != null) it.descricao = s(corpo.descricao, 2000);
  if (corpo.prioridade != null) { const p = prio(corpo.prioridade); if (!p) throw Object.assign(new Error("Prioridade inválida."), { http: 400 }); it.prioridade = p; }
  if (!it.prioridade) it.prioridade = "importante";
  // 23/12/2026: previsão de entrega (AAAA-MM-DD), dita pelo bot a quem pergunta de novo. Vazio apaga.
  if (corpo.previsao != null) {
    const pv = s(corpo.previsao, 10);
    if (pv && !/^\d{4}-\d{2}-\d{2}$/.test(pv)) throw Object.assign(new Error("Previsão inválida."), { http: 400 });
    it.previsao = pv;
  }
  if (corpo.status != null) { if (STATUS.indexOf(corpo.status) < 0) throw Object.assign(new Error("Situação inválida."), { http: 400 }); it.status = corpo.status; }
  if (s(corpo.nota, 1000)) it.notas = (it.notas || []).concat({ em: agora(), por: acesso.email, texto: s(corpo.nota, 1000) }).slice(-50);
  it.atualizadoEm = agora(); it.atualizadoPor = acesso.email;
  if (it.status === "feito" && antes !== "feito") it.feitoEm = agora();
  await gravar(doc);
  // Pronto: avisa quem perguntou (funcionário de origem).
  if (it.status === "feito" && antes !== "feito" && it.origem && Array.isArray(it.origem.quem) && push) {
    for (const e of it.origem.quem.filter((x) => x && x !== acesso.email)) {
      try { await push.enviar(e, { titulo: "Melhoria pronta no Integra", corpo: "O que você perguntou ao Pergunte ao Integra já tem resposta: " + String(it.titulo).slice(0, 140), url: "/gestao", tag: "roadmap-" + it.id }); } catch (x) {}
    }
  }
  return { ok: true, item: it };
}

module.exports = { listar, salvar, deLacuna, somarPedido, pode, PRIORIDADES, STATUS, DOC };
