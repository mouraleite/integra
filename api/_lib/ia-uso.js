/*
 * Uso e custos do Claude (13/12/2026): Configurações gerais do app › Uso e custos (só administrador).
 * Junta o que os dois assistentes já gravam a cada conversa, sem tabela nova:
 *   - interno (Pergunte ao Integra): configuracoes settings/pergunte_uso_AAAA-MM-DD (perguntas e custo por pessoa) e
 *     settings/pergunte_historico_AAAA-MM (pergunta, ferramentas usadas, se ficou sem resposta);
 *     o aprendizado das lacunas (Claude lendo a explicação do Israel) entra como "_aprender:<e-mail>";
 *   - clientes (assistente da Área do cliente): cliente_log "chat" (custo_usd, ferramentas) e "chat-atalho" (assunto
 *     tocado). Sessões vigiadas pela equipe (prévia/simulador, detalhe.visto_por) contam como "testes da equipe".
 * Custo estimado pela tabela de preço do modelo (US$ por milhão de tokens), em dólar e em real (dólar do dia do BC).
 */
"use strict";

const { supabaseAdmin } = require("../../lib/supabase-admin");
const { cadastrosAtivos } = require("../../lib/integra-auth");
const db = () => supabaseAdmin();

const hojeSP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const r5 = (v) => Math.round((Number(v) || 0) * 1e5) / 1e5;
const dataOk = (v, pad) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : pad);
const dobra = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

// Assuntos do assistente do cliente (ações do chat e atalhos).
const NOMES_CLIENTE = {
  boleto: "Boleto / 2ª via", boletos: "Boleto / 2ª via", extrato: "Extrato", informe: "Informe de rendimentos", quitacao: "Quitação",
  antecipacao: "Antecipação", antecipar: "Antecipação", reneg: "Renegociação", renegociacao: "Renegociação", atendimento: "Falar com atendente",
  vencimento: "Troca de vencimento", cessao: "Transferência (cessão)", obra: "Obra / TVO", mapa: "Mapa do loteamento", documentos: "Documentos do contrato",
  financiamento: "Financiamento da casa própria", casa: "Casa própria", agendar: "Envios e lembretes", contratos: "Contratos", dados: "Meus dados"
};
const nomeAssuntoCli = (k) => NOMES_CLIENTE[String(k || "").toLowerCase()] || String(k || "").replace(/[_-]+/g, " ").replace(/^./, (c) => c.toUpperCase());

let cot = null;
async function dolar() {
  if (cot && Date.now() - cot.t < 6 * 3600 * 1000) return cot.v;
  let v = null;
  try {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 4000);
    const r = await fetch("https://api.bcb.gov.br/dados/serie/bcdata.sgs.1/dados/ultimos/1?formato=json", { signal: ctl.signal });
    clearTimeout(tm);
    const j = await r.json();
    const x = Array.isArray(j) && j[0] ? Number(String(j[0].valor).replace(",", ".")) : NaN;
    if (x > 1 && x < 20) v = { valor: x, data: j[0].data };
  } catch (e) { /* sem cotação: mostra só em dólar */ }
  cot = { t: Date.now(), v };
  return v;
}

async function todas(montar) {
  const out = [];
  for (let de = 0; de < 50000; de += 1000) {
    const r = await montar().range(de, de + 999);
    if (r.error) throw r.error;
    out.push(...(r.data || []));
    if (!r.data || r.data.length < 1000) break;
  }
  return out;
}

async function interno(de, ate, ferramentas) {
  const docs = await todas(() => db().from("configuracoes").select("chave, valor").gte("chave", "settings/pergunte_uso_" + de).lte("chave", "settings/pergunte_uso_" + ate).order("chave"));
  const pessoas = {}, dias = {};
  const apr = { n: 0, usd: 0 };
  docs.forEach((d) => {
    const dia = d.chave.slice(-10);
    const v = (d.valor && typeof d.valor === "object") ? d.valor : {};
    Object.entries(v.pessoas || {}).forEach(([em, p]) => {
      const n = Number(p && p.n) || 0, usd = Number(p && p.usd) || 0;
      if (em.indexOf("_aprender:") === 0) { apr.n += n; apr.usd += usd; return; }
      const x = pessoas[em] || (pessoas[em] = { email: em, n: 0, usd: 0 });
      x.n += n; x.usd += usd;
      const dd = dias[dia] || (dias[dia] = { n: 0, usd: 0 }); dd.n += n; dd.usd += usd;
    });
  });
  // Nomes dos colaboradores (cadastro do Integra).
  const lista = Object.values(pessoas).sort((a, b) => b.n - a.n || b.usd - a.usd);
  for (const p of lista.slice(0, 40)) {
    try { const c = await cadastrosAtivos(p.email); p.nome = (c && c[0] && String(c[0].nome || "").trim()) || ""; } catch (e) { p.nome = ""; }
  }
  // Assuntos: área de cada ferramenta usada + perguntas mais repetidas + sem resposta.
  const area = {}; (ferramentas || []).forEach((f) => { area[f.def.name] = f.area; });
  const meses = [];
  for (let m = de.slice(0, 7); m <= ate.slice(0, 7);) { meses.push(m); const [a, mm] = m.split("-").map(Number); m = mm === 12 ? (a + 1) + "-01" : a + "-" + String(mm + 1).padStart(2, "0"); }
  const assuntos = {}, perguntas = {};
  let semResposta = 0, total = 0;
  const degraus = { h: 0, s: 0, o: 0, rc: 0 };
  for (const m of meses) {
    const r = await db().from("configuracoes").select("valor").eq("chave", "settings/pergunte_historico_" + m).maybeSingle();
    const itens = (r.data && r.data.valor && r.data.valor.itens) || [];
    itens.filter((x) => x && x.d >= de && x.d <= ate).forEach((x) => {
      total++;
      if (x.l) semResposta++;
      if (x.m && degraus[x.m] != null) degraus[x.m]++;
      if (x.rc) degraus.rc++;
      const fs = (x.f || []).map((f) => area[f] || f).filter((a) => a && !/telas|base de conhecimento/i.test(a));
      (fs.length ? [...new Set(fs)] : ["Sem consulta a dados (conversa, telas)"]).forEach((a) => { assuntos[a] = (assuntos[a] || 0) + 1; });
      const k = dobra(x.p).replace(/^(oi|ola|bom dia|boa tarde|boa noite) /, "");
      if (k.length >= 8) { const q = perguntas[k] || (perguntas[k] = { pergunta: x.p, n: 0, semResposta: 0 }); q.n++; if (x.l) q.semResposta++; }
    });
  }
  const usd = lista.reduce((t, p) => t + p.usd, 0);
  return {
    perguntas: lista.reduce((t, p) => t + p.n, 0), usd: r5(usd), pessoas: lista.length,
    aprender: { n: apr.n, usd: r5(apr.usd) },
    topPessoas: lista.slice(0, 15).map((p) => ({ email: p.email, nome: p.nome || "", n: p.n, usd: r5(p.usd) })),
    assuntos: Object.entries(assuntos).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([nome, n]) => ({ nome, n })),
    topPerguntas: Object.values(perguntas).sort((a, b) => b.n - a.n).slice(0, 10),
    semResposta, historico: total, degraus,
    dias: Object.keys(dias).sort().map((d) => ({ dia: d, n: dias[d].n, usd: r5(dias[d].usd) }))
  };
}

async function clientes(de, ate) {
  const ini = new Date(de + "T00:00:00-03:00").toISOString(), fim = new Date(ate + "T23:59:59-03:00").toISOString();
  const rows = await todas(() => db().from("cliente_log").select("cpf, acao, criado_em, detalhe").in("acao", ["chat", "chat-atalho"]).gte("criado_em", ini).lte("criado_em", fim).order("criado_em"));
  const porCpf = {}, dias = {}, assuntos = {};
  const testes = { n: 0, usd: 0 };
  let n = 0, usd = 0, voz = 0;
  const degraus = { h: 0, s: 0, o: 0, rc: 0 };
  rows.forEach((r) => {
    const d = r.detalhe || {};
    const dia = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(r.criado_em));
    if (r.acao === "chat-atalho") { if (!d.visto_por && d.chave) { const k = nomeAssuntoCli(d.chave); assuntos[k] = (assuntos[k] || 0) + 1; } return; }
    const c = Number(d.custo_usd) || 0;
    if (d.visto_por) { testes.n++; testes.usd += c; return; }
    n++; usd += c; if (d.voz) voz++;
    if (d.degrau) { const k = String(d.degrau).slice(0, 1); if (degraus[k] != null) degraus[k]++; }
    if (d.receita) degraus.rc++;
    const x = porCpf[r.cpf] || (porCpf[r.cpf] = { cpf: r.cpf, n: 0, usd: 0, ultima: "" });
    x.n++; x.usd += c; x.ultima = r.criado_em;
    const dd = dias[dia] || (dias[dia] = { n: 0, usd: 0 }); dd.n++; dd.usd += c;
    [...new Set((d.ferramentas || []).filter(Boolean))].forEach((f) => { const k = nomeAssuntoCli(f); assuntos[k] = (assuntos[k] || 0) + 1; });
    if (!(d.ferramentas || []).length) assuntos["Conversa (sem ação)"] = (assuntos["Conversa (sem ação)"] || 0) + 1;
  });
  const lista = Object.values(porCpf).sort((a, b) => b.n - a.n || b.usd - a.usd);
  const top = lista.slice(0, 15);
  // Nome do cliente (Integra, tela só de administrador). CPF/CNPJ saem com parte escondida.
  const cpfs = top.map((x) => x.cpf).filter((c) => /^\d{11}$/.test(c)), cnpjs = top.map((x) => x.cpf).filter((c) => /^\d{14}$/.test(c));
  const nomes = {};
  if (cpfs.length) { const r = await db().from("sienge_customers").select("cpf, name").in("cpf", cpfs); (r.data || []).forEach((c) => { nomes[c.cpf] = c.name; }); }
  if (cnpjs.length) { const r = await db().from("sienge_customers").select("cnpj, name").in("cnpj", cnpjs); (r.data || []).forEach((c) => { nomes[c.cnpj] = c.name; }); }
  const mascara = (c) => (/^\d{11}$/.test(c) ? `***.${c.slice(3, 6)}.${c.slice(6, 9)}-**` : /^\d{14}$/.test(c) ? `**.${c.slice(2, 5)}.${c.slice(5, 8)}/****-**` : "teste");
  return {
    conversas: n, usd: r5(usd), clientes: lista.length, porVoz: voz, degraus, testes: { n: testes.n, usd: r5(testes.usd) },
    topClientes: top.map((x) => ({ nome: nomes[x.cpf] || "", doc: mascara(x.cpf), n: x.n, usd: r5(x.usd), ultima: x.ultima })),
    assuntos: Object.entries(assuntos).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([nome, q]) => ({ nome, n: q })),
    dias: Object.keys(dias).sort().map((d) => ({ dia: d, n: dias[d].n, usd: r5(dias[d].usd) }))
  };
}

// 14/12/2026: Claude usado fora dos dois assistentes (lib/claude-uso.js), por origem.
const NOMES_OUTROS = { satelite: "Satélite (Financiamentos em potencial)", gerar_pagamento: "Gerar pagamento (análise do erro)", base_conhecimento: "Base de conhecimento (montar e conferir)", resumo_envio: "Resumo de envio para produção", conecta_monitor: "Monitor do Conecta" };
async function outros(de, ate) {
  const docs = await todas(() => db().from("configuracoes").select("chave, valor").gte("chave", "settings/claude_uso_" + de).lte("chave", "settings/claude_uso_" + ate).order("chave"));
  const por = {}, dias = {}, mods = {};
  docs.forEach((d) => {
    const dia = d.chave.slice(-10);
    // 14/12/2026: gasto por modelo (Haiku / Sonnet / Opus), dos dois assistentes e das outras telas.
    Object.entries((d.valor && d.valor.modelos) || {}).forEach(([m, v]) => {
      const x = mods[m] || (mods[m] = { modelo: m, n: 0, usd: 0 }); x.n += Number(v && v.n) || 0; x.usd += Number(v && v.usd) || 0;
    });
    Object.entries((d.valor && d.valor.origens) || {}).forEach(([k, v]) => {
      const x = por[k] || (por[k] = { origem: k, nome: NOMES_OUTROS[k] || k, n: 0, usd: 0 });
      x.n += Number(v && v.n) || 0; x.usd += Number(v && v.usd) || 0;
      const dd = dias[dia] || (dias[dia] = { n: 0, usd: 0 }); dd.n += Number(v && v.n) || 0; dd.usd += Number(v && v.usd) || 0;
    });
  });
  const lista = Object.values(por).map((x) => Object.assign(x, { usd: r5(x.usd) })).sort((a, b) => b.usd - a.usd);
  return { usd: r5(lista.reduce((t, x) => t + x.usd, 0)), chamadas: lista.reduce((t, x) => t + x.n, 0), origens: lista,
    dias: Object.keys(dias).sort().map((d) => ({ dia: d, n: dias[d].n, usd: r5(dias[d].usd) })),
    modelos: Object.values(mods).map((x) => Object.assign(x, { usd: r5(x.usd) })).sort((a, b) => b.usd - a.usd) };
}

async function resumo(o) {
  const hoje = hojeSP();
  const ate = dataOk(o && o.ate, hoje);
  const de = dataOk(o && o.de, hoje.slice(0, 8) + "01");
  if (de > ate) throw Object.assign(new Error("A data inicial é depois da final."), { http: 400 });
  const [I, C, O, dol] = await Promise.all([interno(de, ate, (o && o.ferramentas) || []), clientes(de, ate), outros(de, ate), dolar()]);
  const totalUsd = r5(I.usd + I.aprender.usd + C.usd + C.testes.usd + O.usd);
  return { de, ate, dolar: dol, totalUsd, totalBrl: dol ? Math.round(totalUsd * dol.valor * 100) / 100 : null, interno: I, clientes: C, outros: O,
    modelos: O.modelos || [],
    precos: "Preço por milhão de tokens (entrada / saída): Haiku 5.5 US$ 0,10 / 0,50 · Sonnet 5.5 US$ 2 / 10 · Opus 5.5 US$ 4 / 20. Valores estimados pelos tokens de cada chamada, pelo modelo que respondeu (modo rápido conta em dobro). O Console da Anthropic soma tudo da organização, inclusive o que roda fora do Integra." };
}

module.exports = { resumo, nomeAssuntoCli };
