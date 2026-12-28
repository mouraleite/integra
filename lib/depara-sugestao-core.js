/**
 * 23/12/2026: sugestão do de-para plano financeiro → conta contábil por centro de custo do parceiro
 * (Contábil › Configurações › De-para do parceiro), a partir dos lançamentos contábeis que o Sienge já tem.
 * Funções puras, sem rede (o servidor é api/_lib/depara-sugestao.js).
 *
 * O lançamento contábil não traz o plano financeiro: traz a origem ("Contas a pagar" / "Contas a receber"),
 * "Título N" e o rateio por centro de custo. O plano sai do título (bulk outcome/income: categorias por
 * centro de custo).
 * 23/12/2026 (revisão de Israel): a parametrização é o PAR débito/crédito do lançamento contábil, como está,
 * por centro de custo (parceiros com o mesmo plano financeiro lançam em contas diferentes). Vale o
 * lançamento mais recente; o par mais usado, se for outro, vem como alternativa. Nenhuma conta é descartada.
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
 * lancs: resumos de lançamento (q = centro consultado); titulos: { "pagar|123": { tipo, cats } }; centros: cc do parceiro.
 * Devolve { sugestoes: [{ cc, plano, planoNome, debito, credito, data, vezes, total, meses, maisUsado, alternativa }], semTitulo }.
 */
function sugerir(lancs, titulos, centros) {
  const alvo = new Set((centros || []).map(soDig).filter(Boolean));
  const grupos = {};
  let semTitulo = 0;
  (lancs || []).forEach((l) => {
    if (!l || !l.tipo || !l.tit) { semTitulo++; return; }
    const t = titulos[l.tipo + "|" + l.tit];
    if (!t) { semTitulo++; return; }
    if (!l.deb || !l.cre) return;
    // centro do próprio lançamento (o consultado, ou o rateio que ele traz)
    const ccsLanc = [...new Set([].concat(l.q ? [soDig(l.q)] : []).concat(l.ccs || []))].filter((c) => alvo.has(c));
    if (!ccsLanc.length) return;
    const vistos = new Set();
    t.cats.forEach((c) => {
      if (ccsLanc.indexOf(c.cc) < 0) return;
      const k = c.cc + "|" + c.plano;
      if (vistos.has(k)) return;
      vistos.add(k);
      const g = (grupos[k] = grupos[k] || { cc: c.cc, plano: c.plano, planoNome: c.nome, pares: {}, total: 0 });
      const pk = l.deb + ">" + l.cre;
      const p = (g.pares[pk] = g.pares[pk] || { debito: l.deb, credito: l.cre, vezes: 0, meses: new Set(), ultima: "" });
      p.vezes++;
      p.meses.add(String(l.d || "").slice(0, 7));
      if (String(l.d || "") > p.ultima) p.ultima = String(l.d || "");
      g.total++;
    });
  });
  const sugestoes = Object.keys(grupos).sort().map((k) => {
    const g = grupos[k];
    const pares = Object.values(g.pares);
    const recente = pares.slice().sort((a, b) => (b.ultima > a.ultima ? 1 : b.ultima < a.ultima ? -1 : b.vezes - a.vezes))[0];
    const usado = pares.slice().sort((a, b) => b.vezes - a.vezes || (b.ultima > a.ultima ? 1 : -1))[0];
    const outro = usado !== recente ? usado : pares.filter((x) => x !== recente).sort((a, b) => b.vezes - a.vezes)[0];
    return {
      cc: g.cc,
      plano: g.plano,
      planoNome: g.planoNome,
      debito: recente.debito,
      credito: recente.credito,
      data: recente.ultima,
      vezes: recente.vezes,
      total: g.total,
      meses: recente.meses.size,
      maisUsado: usado === recente,
      alternativa: outro ? { debito: outro.debito, credito: outro.credito, vezes: outro.vezes, data: outro.ultima } : null
    };
  });
  return { sugestoes, semTitulo };
}

/** Vem marcada: o par mais recente é também o mais usado e apareceu pelo menos duas vezes. */
function confiavel(s) {
  return !!s && s.maisUsado === true && num(s.vezes) >= 2;
}

module.exports = { tituloDa, tipoDaOrigem, resumirLancamento, resumirTitulo, sugerir, confiavel };
