#!/usr/bin/env node
/* Confere o Mapa de processos (js/nucleo/mapa-processos-base.js). Só lê arquivos; não grava nada.
   Uso: node ferramentas/scripts/mapa-processos-validar.js
   Regra (CLAUDE.md, "Mapa de processos"): todo fluxo novo ou alterado é registrado na base, ligado aos processos que
   tocam o mesmo assunto (ou marcado como solto / aguardando decisão), e este script precisa terminar sem erro. */
"use strict";
const path = require("path");
const raiz = path.join(__dirname, "..", "..");
global.window = {};
require(path.join(raiz, "js/nucleo/mapa-processos-base.js"));
const B = global.window.MAPA_PROCESSOS_BASE;
const vercel = require(path.join(raiz, "vercel.json"));

const TIPOS = ["operador", "sistema", "automacao", "decisao", "documento", "envio", "integracao", "cliente", "externo", "fim"];
const LIG = ["dispara", "depende", "compartilha", "substitui"];
const GATILHOS = ["manual", "rotina", "evento"];
const erros = [], avisos = [];
const ids = {}, mods = {};

(B.modulos || []).forEach((m) => {
  if (mods[m.id]) erros.push(`Módulo repetido: ${m.id}`);
  mods[m.id] = 1;
  (m.processos || []).forEach((p) => {
    if (ids[p.id]) erros.push(`Processo repetido: ${p.id}`);
    ids[p.id] = p;
  });
});

const saidas = {}, chegadas = {};
Object.values(ids).forEach((p) => {
  const L = p.etapas || [];
  const eids = {};
  L.forEach((e, i) => { eids[e.id || "e" + (i + 1)] = 1; });
  if (!p.nome) erros.push(`${p.id}: sem nome`);
  if (p.gatilho && GATILHOS.indexOf(p.gatilho) < 0) erros.push(`${p.id}: gatilho inválido (${p.gatilho})`);
  if (!L.length) erros.push(`${p.id}: sem etapas`);
  else if (L[L.length - 1].tipo !== "fim") erros.push(`${p.id}: a última etapa precisa ser do tipo fim`);
  L.forEach((e, i) => {
    const n = `${p.id} etapa ${i + 1}`;
    if (TIPOS.indexOf(e.tipo) < 0) erros.push(`${n}: tipo inválido (${e.tipo})`);
    if (!e.texto) erros.push(`${n}: sem texto`);
    ["prox", "simPara", "naoPara"].forEach((k) => {
      if (e[k] && e[k] !== "__fim" && !eids[e[k]]) erros.push(`${n}: ${k} aponta para etapa que não existe (${e[k]})`);
    });
    if (e.processo) {
      if (!ids[e.processo]) erros.push(`${n}: "processo" aponta para processo que não existe (${e.processo})`);
      else { (saidas[p.id] = saidas[p.id] || []).push(e.processo); (chegadas[e.processo] = chegadas[e.processo] || []).push(p.id); }
    }
  });
  (p.ligacoes || []).forEach((l) => {
    if (!ids[l.para]) erros.push(`${p.id}: ligação para processo que não existe (${l.para})`);
    else if (l.para === p.id) erros.push(`${p.id}: ligação com ele mesmo`);
    else { (saidas[p.id] = saidas[p.id] || []).push(l.para); (chegadas[l.para] = chegadas[l.para] || []).push(p.id); }
    if (LIG.indexOf(l.tipo) < 0) erros.push(`${p.id}: tipo de ligação inválido (${l.tipo})`);
    if (!l.texto) avisos.push(`${p.id} → ${l.para}: ligação sem o motivo`);
  });
});

// Rotinas do vercel.json no mapa.
const noMapa = {};
(B.rotinas || []).forEach((r) => { noMapa[r.caminho] = 1; });
(vercel.crons || []).forEach((c) => { if (!noMapa[c.path]) erros.push(`Rotina do vercel.json fora do mapa: ${c.path}`); });

// Resumo
const todos = Object.values(ids);
const sit = (p) => (p.pendencia ? "aguardando" : (saidas[p.id] || []).length || (chegadas[p.id] || []).length ? "ligado" : "solto");
const cont = { ligado: 0, solto: 0, aguardando: 0 };
todos.forEach((p) => { cont[sit(p)]++; });
const nLig = Object.values(saidas).reduce((n, l) => n + l.length, 0);
const nCli = todos.reduce((n, p) => n + (p.etapas || []).filter((e) => e.tipo === "cliente").length, 0);

console.log(`Mapa de processos: ${Object.keys(mods).length} módulos, ${todos.length} processos, ${todos.reduce((n, p) => n + (p.etapas || []).length, 0)} etapas, ${(B.rotinas || []).length} rotinas.`);
console.log(`Ligações: ${nLig} · ligados: ${cont.ligado} · soltos: ${cont.solto} · aguardando decisão: ${cont.aguardando} · etapas do cliente: ${nCli}`);
if (process.argv.indexOf("--soltos") >= 0) todos.filter((p) => sit(p) === "solto").forEach((p) => console.log("  solto: " + p.id));
avisos.slice(0, 20).forEach((a) => console.log("Aviso: " + a));
if (erros.length) {
  erros.forEach((e) => console.error("ERRO: " + e));
  console.error(`${erros.length} erro(s). Corrija antes de commitar.`);
  process.exit(1);
}
console.log("Sem erros.");
