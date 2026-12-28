/*
 * Uso do Claude fora dos dois assistentes (14/12/2026): satélite, Gerar pagamento, montar assuntos,
 * resumo de envio, monitor do Conecta. Cada chamada soma em configuracoes settings/claude_uso_AAAA-MM-DD
 * ({ origens: { <origem>: { n, usd, in, out } } }), lido por api/_lib/ia-uso.js (Uso e custos).
 * Preço pelo modelo e pela velocidade (modo rápido = 2x), igual ao que o Console da Anthropic cobra.
 */
"use strict";

const { supabaseAdmin } = require("./supabase-admin");

// US$ por milhão de tokens (entrada, saída, leitura de cache).
const PRECOS = {
  "claude-opus-5-5": { in: 4, out: 20, le: 0.2 },
  "claude-opus-5": { in: 5, out: 25, le: 0.5 },
  "claude-opus-4-8": { in: 5, out: 25, le: 0.5 },
  "claude-sonnet-5-5": { in: 2, out: 10, le: 0.1 },
  "claude-haiku-5-5": { in: 0.1, out: 0.5, le: 0.01 }
};

function custoDe(u, modelo) {
  if (!u) return 0;
  const p = PRECOS[String(modelo || (u && u.model) || "").replace(/-\d{8}$/, "")] || PRECOS["claude-opus-5-5"];
  const x = String(u.speed || "") === "fast" ? 2 : 1;
  const grava = u.cache_creation && u.cache_creation.ephemeral_1h_input_tokens ? (u.cache_creation.ephemeral_1h_input_tokens * 2 + (u.cache_creation.ephemeral_5m_input_tokens || 0) * 1.25) : (u.cache_creation_input_tokens || 0) * 1.25;
  return x * ((u.input_tokens || 0) * p.in + (u.output_tokens || 0) * p.out + (u.cache_read_input_tokens || 0) * p.le + grava * p.in) / 1e6;
}

const hojeSP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

// usos: um usage, uma lista de usages, ou { usd } já calculado. Nunca lança erro.
async function registrar(origem, usos, modelo) {
  try {
    const L = Array.isArray(usos) ? usos : [usos];
    let usd = 0, tin = 0, tout = 0;
    L.forEach((u) => { if (!u) return; if (u.usd != null && u.input_tokens == null) { usd += Number(u.usd) || 0; return; } usd += custoDe(u, modelo); tin += (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0); tout += u.output_tokens || 0; });
    if (!usd) return;
    const chave = "settings/claude_uso_" + hojeSP();
    const db = supabaseAdmin();
    for (let t = 0; t < 2; t++) {
      const r = await db.from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
      const v = (r.data && r.data.valor && typeof r.data.valor === "object") ? r.data.valor : {};
      v.origens = v.origens || {};
      const o = v.origens[origem] || (v.origens[origem] = { n: 0, usd: 0, in: 0, out: 0 });
      o.n += L.filter(Boolean).length; o.usd = Math.round((o.usd + usd) * 1e5) / 1e5; o.in += tin; o.out += tout;
      if (modelo) somarModelo(v, nomeModelo(modelo), L.filter(Boolean).length, usd);
      const w = await db.from("configuracoes").upsert({ chave, valor: v }, { onConflict: "chave" });
      if (!w.error) return;
    }
  } catch (e) { console.warn("[claude-uso] " + (e && e.message)); }
}

const nomeModelo = (m) => String(m || "").replace(/-\d{8}$/, "") || "claude-opus-5-5";
function somarModelo(v, m, n, usd) {
  v.modelos = v.modelos || {};
  const x = v.modelos[m] || (v.modelos[m] = { n: 0, usd: 0 });
  x.n += n; x.usd = Math.round((x.usd + usd) * 1e5) / 1e5;
}

// 14/12/2026: gasto por modelo dos dois assistentes (o total deles já fica em pergunte_uso / cliente_log).
// usos = [{ u: usage, m: modelo que respondeu }]. Só soma em "modelos", não em "origens" (sem contar duas vezes).
async function porModelo(usos) {
  try {
    const L = (Array.isArray(usos) ? usos : []).filter((x) => x && x.u);
    if (!L.length) return;
    const por = {};
    L.forEach((x) => { const m = nomeModelo(x.m); const p = por[m] || (por[m] = { n: 0, usd: 0 }); p.n++; p.usd += custoDe(x.u, m); });
    const chave = "settings/claude_uso_" + hojeSP();
    const db = supabaseAdmin();
    for (let t = 0; t < 2; t++) {
      const r = await db.from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
      const v = (r.data && r.data.valor && typeof r.data.valor === "object") ? r.data.valor : {};
      Object.keys(por).forEach((m) => somarModelo(v, m, por[m].n, por[m].usd));
      const w = await db.from("configuracoes").upsert({ chave, valor: v }, { onConflict: "chave" });
      if (!w.error) return;
    }
  } catch (e) { console.warn("[claude-uso] modelo " + (e && e.message)); }
}

module.exports = { registrar, porModelo, custoDe, PRECOS };
