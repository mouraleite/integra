/*
 * Gastos pagos (13/12/2026), para o Pergunte ao Integra: soma as baixas de contas a pagar do Sienge (bulk outcome)
 * por centro de custo, plano financeiro, departamento e credor. Funções puras, sem banco nem rede.
 * O valor de cada baixa é o mesmo do Budget de marketing (lib/marketing-budget-core.js baixasDoTitulo: líquido +
 * retenção, sem substituição e sem "Recebimento"), rateado pelo % do plano/centro e pelo % do departamento.
 * Vale a data do pagamento.
 */
"use strict";

const mkt = require("./marketing-budget-core");

const lista = (x) => (Array.isArray(x) ? x : (x ? [x] : []));
const dobra = (t) => String(t == null ? "" : t).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const soDigitos = (t) => String(t == null ? "" : t).replace(/\D/g, "");
const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const ESCRITA = { energia: "energia eletrica", luz: "energia eletrica" };

/** Palavras da busca (sem acento, sem as curtas). "escritorio botucatu" → ["escritorio", "botucatu"]. */
function palavras(t) {
  return dobra(t).split(/[^a-z0-9.]+/).filter((p) => p.length > 1 && !["de", "do", "da", "dos", "das", "em", "no", "na", "e", "o", "a"].includes(p));
}

/**
 * Procura no catálogo [{id, nome}] por id (só dígitos, igual ou começando com, para planos) ou por todas as palavras no nome.
 * prefixo=true: "2.03.02" casa 2030203, 203020301… (planos financeiros têm o código hierárquico).
 */
function casar(catalogo, texto, prefixo) {
  const t = String(texto == null ? "" : texto).trim();
  if (!t) return [];
  const dig = soDigitos(t);
  if (dig && /^[\d.\s-]+$/.test(t)) {
    return catalogo.filter((c) => { const id = soDigitos(c.id); return id === dig || (prefixo && id.indexOf(dig) === 0); });
  }
  const ps = palavras(ESCRITA[dobra(t)] || t);
  if (!ps.length) return [];
  return catalogo.filter((c) => { const n = dobra(c.id + " " + c.nome); return ps.every((p) => n.indexOf(p) >= 0); });
}

/** Catálogo a partir dos títulos: centros de custo, planos financeiros e departamentos (sem credores). */
function catalogoDe(bills) {
  const cc = new Map(), pl = new Map(), dep = new Map();
  lista(bills).forEach((b) => {
    lista(b && b.paymentsCategories).forEach((c) => {
      const poe = (m, id, nome) => { const n = String(nome || "").replace(/\s+/g, " ").trim(); if (!m.get(id)) m.set(id, n); };
      if (c && c.costCenterId != null) poe(cc, String(c.costCenterId), c.costCenterName);
      if (c && c.financialCategoryId != null) poe(pl, String(c.financialCategoryId), c.financialCategoryName);
    });
    lista(b && b.departamentsCosts).forEach((d) => { if (d && d.name) dep.set(String(d.id != null ? d.id : d.name), String(d.name).trim()); });
  });
  const arr = (m) => [...m.entries()].map(([id, nome]) => ({ id, nome })).sort((a, b) => a.id.localeCompare(b.id, "pt-BR", { numeric: true }));
  return { cc: arr(cc), pl: arr(pl), dep: arr(dep) };
}

/** Código do plano com pontos, no padrão do Sienge (2030203 → 2.03.02.03). */
function codigoPlano(id) {
  const d = soDigitos(id);
  if (d.length < 2) return String(id || "");
  const partes = [d.slice(0, 1)];
  for (let i = 1; i < d.length; i += 2) partes.push(d.slice(i, i + 2));
  return partes.join(".");
}

/**
 * Soma as baixas dentro de [inicio, fim].
 * filtro: { cc: Set|null, plano: [ids]|null (prefixo), dep: Set de nomes dobrados|null, credor: [palavras]|null }
 * agrupar: mes | ano | centro_custo | plano | departamento | credor
 */
function somarGastos(bills, filtro, inicio, fim, agrupar) {
  const f = filtro || {};
  const planoOk = (id) => !f.plano || f.plano.some((p) => soDigitos(id).indexOf(soDigitos(p)) === 0);
  const grupos = {}, gruposAno = {}, porMes = {}, porAno = {}, titulos = new Set();
  let total = 0;
  mkt.mesclarTitulos(bills).forEach((bill) => {
    if (f.credor && f.credor.length) {
      const n = dobra(bill.creditorName);
      if (!f.credor.every((p) => n.indexOf(p) >= 0)) return;
    }
    const cats = lista(bill.paymentsCategories).filter((c) => c && (!f.cc || f.cc.has(String(c.costCenterId))) && planoOk(c.financialCategoryId));
    if (!cats.length) return;
    let deps = lista(bill.departamentsCosts).filter((d) => d && d.name);
    if (!deps.length) deps = [{ name: "Sem departamento", rate: 100 }];
    if (f.dep) deps = deps.filter((d) => f.dep.has(dobra(d.name)));
    if (!deps.length) return;
    const docId = String(bill.documentIdentificationId == null ? "" : bill.documentIdentificationId).trim().toUpperCase();
    const baixas = mkt.baixasDoTitulo(bill, lista(bill.payments), docId, bill.documentIdentificationName || "", inicio, fim);
    if (!baixas.fatias.length) return;
    baixas.fatias.forEach((b) => {
      cats.forEach((c) => {
        const rc = c.financialCategoryRate != null && Number.isFinite(Number(c.financialCategoryRate)) ? Number(c.financialCategoryRate) / 100 : 1;
        deps.forEach((d) => {
          const rd = d.rate != null && Number.isFinite(Number(d.rate)) ? Number(d.rate) / 100 : 1;
          const v = b.valor * rc * rd;
          if (!(Math.abs(v) > 0.004)) return;
          total += v;
          titulos.add(String(bill.billId) + "|" + String(bill.installmentId == null ? "" : bill.installmentId));
          const mes = b.data.slice(0, 7), ano = b.data.slice(0, 4);
          porMes[mes] = (porMes[mes] || 0) + v;
          porAno[ano] = (porAno[ano] || 0) + v;
          let k;
          if (agrupar === "centro_custo") k = c.costCenterId + " " + String(c.costCenterName || "").replace(/\s+/g, " ").trim();
          else if (agrupar === "plano") k = codigoPlano(c.financialCategoryId) + " " + String(c.financialCategoryName || "").trim();
          else if (agrupar === "departamento") k = String(d.name).trim();
          else if (agrupar === "credor") k = String(bill.creditorName || "Sem credor").replace(/\s+/g, " ").trim();
          else if (agrupar === "ano") k = ano;
          else k = mes;
          grupos[k] = (grupos[k] || 0) + v;
          const ga = gruposAno[k] || (gruposAno[k] = {}); ga[ano] = (ga[ano] || 0) + v;
        });
      });
    });
  });
  const ord = agrupar === "mes" || agrupar === "ano" || !agrupar
    ? Object.keys(grupos).sort()
    : Object.keys(grupos).sort((a, b) => grupos[b] - grupos[a]);
  // 12/12/2026: com mais de um ano no período, cada grupo leva o valor de cada ano (comparar e explicar a diferença).
  const variosAnos = Object.keys(porAno).length > 1 && agrupar !== "ano" && agrupar !== "mes";
  const top = ord.slice(0, 25).map((k) => Object.assign({ nome: k, valor: r2(grupos[k]), pct: total ? Math.round(grupos[k] / total * 1000) / 10 : 0 },
    variosAnos ? { por_ano: Object.keys(gruposAno[k]).sort().reduce((o, y) => { o[y] = r2(gruposAno[k][y]); return o; }, {}) } : {}));
  const resto = ord.slice(25).reduce((t, k) => t + grupos[k], 0);
  if (ord.length > 25) top.push({ nome: "Outros (" + (ord.length - 25) + ")", valor: r2(resto), pct: total ? Math.round(resto / total * 1000) / 10 : 0 });
  const obj = (o) => Object.keys(o).sort().map((k) => ({ periodo: k, valor: r2(o[k]) }));
  return { total: r2(total), titulos: titulos.size, grupos: top, por_mes: obj(porMes), por_ano: obj(porAno) };
}

/** Meses AAAA-MM entre duas datas (inclusive). */
function meses(inicio, fim) {
  const out = [];
  let [a, m] = String(inicio).slice(0, 7).split("-").map(Number);
  const [fa, fm] = String(fim).slice(0, 7).split("-").map(Number);
  while (a < fa || (a === fa && m <= fm)) { out.push(a + "-" + String(m).padStart(2, "0")); m++; if (m > 12) { m = 1; a++; } }
  return out;
}

module.exports = { casar, catalogoDe, somarGastos, codigoPlano, meses, palavras, dobra };
