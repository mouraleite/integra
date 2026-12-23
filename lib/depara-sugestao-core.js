/**
 * 23/12/2026: sugestão do de-para plano financeiro → conta contábil por centro de custo do parceiro
 * (Contábil › Configurações › De-para do parceiro), a partir dos lançamentos contábeis que o Sienge já tem.
 * Funções puras, sem rede (o servidor é api/_lib/depara-sugestao.js).
 *
 * O lançamento contábil não traz o plano financeiro: traz a origem ("Contas a pagar" / "Contas a receber"),
 * "Título N" e o rateio por centro de custo. O plano sai do título (bulk outcome/income: categorias por
 * centro de custo). A conta do plano é o lado de resultado: débito no contas a pagar, crédito no a receber.
 * Contas genéricas (fornecedores, clientes, bancos), que aparecem em muitos planos, ficam de fora.
 */
"use strict";

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const soDig = (v) => String(v == null ? "" : v).replace(/\D/g, "");

/** "Título 123" / "Titulo: 123" / "Tít. 123" → "123". */
function tituloDa(texto) {
  const m = /t[ií]t(?:ulo)?\.?\s*(?:n[º°o.]*\s*)?[:#-]?\s*(\d+)/i.exec(String(texto || ""));
  return m ? m[1] : "";
}

/** Origem do lançamento → "pagar" | "receber" | "". */
function tipoDaOrigem(origem) {
  const o = String(origem || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  if (/pagar/.test(o)) return "pagar";
  if (/receber/.test(o)) return "receber";
  return "";
}

/** Lançamento do Sienge → resumo pequeno { d, deb, cre, tipo, tit, ccs }. */
function resumirLancamento(e) {
  if (!e) return null;
  const ccs = []
    .concat(Array.isArray(e.costCenterDebitList) ? e.costCenterDebitList : [])
    .concat(Array.isArray(e.costCenterCreditList) ? e.costCenterCreditList : [])
    .map((c) => soDig(c && c.costCenterId))
    .filter(Boolean);
  return {
    d: String(e.date || e.entryDate || "").slice(0, 10),
    deb: String(e.debitAccountId == null ? "" : e.debitAccountId).trim(),
    cre: String(e.creditAccountId == null ? "" : e.creditAccountId).trim(),
    tipo: tipoDaOrigem(e.origin),
    tit: tituloDa(e.originDescription) || tituloDa(e.description),
    ccs: [...new Set(ccs)]
  };
}

/** Título do bulk (outcome/income) → { tipo, cats:[{ cc, plano, nome }] }. */
function resumirTitulo(t, tipo) {
  const lista = tipo === "receber" ? (t && t.receiptsCategories) : (t && t.paymentsCategories);
  const cats = (Array.isArray(lista) ? lista : []).filter(Boolean).map((c) => ({
    cc: soDig(c.costCenterId),
    plano: String(c.financialCategoryId == null ? "" : c.financialCategoryId).trim(),
    nome: String(c.financialCategoryName || "")
  })).filter((c) => c.plano);
  return { tipo, cats };
}

/**
 * Sugestões por centro de custo e plano.
 * lancs: resumos de lançamento; titulos: { "pagar|123": { tipo, cats } }; centros: lista de cc do parceiro.
 * Devolve { sugestoes: [{ cc, plano, planoNome, conta, vezes, total, pct, meses, alternativa }], semTitulo, genericas }.
 */
function sugerir(lancs, titulos, centros, opcoes) {
  const op = opcoes || {};
  const alvo = new Set((centros || []).map(soDig).filter(Boolean));
  const obs = [];
  let semTitulo = 0;
  (lancs || []).forEach((l) => {
    if (!l || !l.tipo || !l.tit) { semTitulo++; return; }
    const t = titulos[l.tipo + "|" + l.tit];
    if (!t) { semTitulo++; return; }
    const conta = l.tipo === "pagar" ? l.deb : l.cre;
    if (!conta) return;
    const ccsLanc = (l.ccs || []).filter((c) => alvo.has(c));
    const cats = t.cats.filter((c) => alvo.has(c.cc) && (!ccsLanc.length || ccsLanc.indexOf(c.cc) >= 0));
    const vistos = new Set();
    cats.forEach((c) => {
      const k = c.cc + "|" + c.plano;
      if (vistos.has(k)) return;
      vistos.add(k);
      obs.push({ cc: c.cc, plano: c.plano, nome: c.nome, conta, tipo: l.tipo, ym: l.d.slice(0, 7) });
    });
  });
  // Conta genérica: usada em 40% ou mais dos planos daquele tipo (e em pelo menos 4 planos).
  const planosPorTipo = {};
  const planosPorConta = {};
  obs.forEach((o) => {
    (planosPorTipo[o.tipo] = planosPorTipo[o.tipo] || new Set()).add(o.plano);
    const k = o.tipo + "|" + o.conta;
    (planosPorConta[k] = planosPorConta[k] || new Set()).add(o.plano);
  });
  const limite = op.limiteGenerica != null ? op.limiteGenerica : 0.4;
  const genericas = new Set();
  Object.keys(planosPorConta).forEach((k) => {
    const tipo = k.split("|")[0];
    const n = planosPorConta[k].size;
    const tot = planosPorTipo[tipo].size;
    if (n >= 4 && n / tot >= limite) genericas.add(k);
  });
  const grupos = {};
  obs.forEach((o) => {
    if (genericas.has(o.tipo + "|" + o.conta)) return;
    const k = o.cc + "|" + o.plano;
    const g = (grupos[k] = grupos[k] || { cc: o.cc, plano: o.plano, planoNome: o.nome, contas: {}, total: 0 });
    const c = (g.contas[o.conta] = g.contas[o.conta] || { vezes: 0, meses: new Set() });
    c.vezes++;
    c.meses.add(o.ym);
    g.total++;
  });
  const sugestoes = Object.keys(grupos).sort().map((k) => {
    const g = grupos[k];
    const ord = Object.keys(g.contas).sort((a, b) => g.contas[b].vezes - g.contas[a].vezes || (a < b ? -1 : 1));
    const top = g.contas[ord[0]];
    return {
      cc: g.cc,
      plano: g.plano,
      planoNome: g.planoNome,
      conta: ord[0],
      vezes: top.vezes,
      total: g.total,
      pct: Math.round(top.vezes * 1000 / g.total) / 10,
      meses: top.meses.size,
      alternativa: ord[1] ? { conta: ord[1], vezes: g.contas[ord[1]].vezes } : null
    };
  });
  return { sugestoes, semTitulo, genericas: [...genericas].map((k) => k.split("|")[1]) };
}

/** Sugestão boa para vir marcada: 60% ou mais e pelo menos duas vezes. */
function confiavel(s) {
  return !!s && num(s.pct) >= 60 && num(s.vezes) >= 2;
}

module.exports = { tituloDa, tipoDaOrigem, resumirLancamento, resumirTitulo, sugerir, confiavel };
