/*
 * Pergunte ao Integra › gastos pagos (13/12/2026). Contas a pagar já pagas (caixa e banco) por centro de custo,
 * plano financeiro, departamento e credor. A conta é de lib/gastos-pagos-core.js.
 * - Até o último mês gravado (hoje 12/2025): títulos do bulk outcome do Sienge guardados em cfin_pagos_bills (a base
 *   do Controle financeiro). Os meses de 3 meses antes do início entram também, porque a base é por vencimento e
 *   vale a data do pagamento.
 * - Depois disso: direto do Sienge (bulk outcome, selectionType=P), por centro de custo, ou mês a mês da empresa
 *   toda quando não há centro de custo. O Sienge é lento: com o tempo acabando, devolve parcial com aviso.
 * Usuário e senha do Sienge só nas variáveis da Vercel.
 */
"use strict";

const { supabaseAdmin } = require("../../lib/supabase-admin");
const core = require("../../lib/gastos-pagos-core");

const SIENGE_BULK = "https://api.sienge.com.br/mouraleite/public/api/bulk-data/v1/outcome";
const SIENGE_V1 = "https://api.sienge.com.br/mouraleite/public/api/v1";
const auth = () => "Basic " + Buffer.from(`${process.env.SIENGE_API_USER || ""}:${process.env.SIENGE_API_PASSWORD || ""}`).toString("base64");
const CAT_CHAVE = "settings/pergunte_catalogo_gastos";
const LIMITE_MS = 32000;
const db = () => supabaseAdmin();
const hojeSP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const somaMes = (ym, n) => { let [a, m] = ym.split("-").map(Number); m += n; while (m < 1) { m += 12; a--; } while (m > 12) { m -= 12; a++; } return a + "-" + String(m).padStart(2, "0"); };
const fimDoMes = (ym) => { const [a, m] = ym.split("-").map(Number); return ym + "-" + String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, "0"); };

async function lerTudo(montar, por) {
  const out = [];
  for (let de = 0; ; de += por) {
    const r = await montar().range(de, de + por - 1);
    if (r.error) throw new Error(r.error.message);
    const d = r.data || [];
    out.push(...d);
    if (d.length < por) return out;
  }
}

async function emParalelo(tarefas, n) {
  const out = new Array(tarefas.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, tarefas.length) }, async () => { while (i < tarefas.length) { const k = i++; out[k] = await tarefas[k](); } }));
  return out;
}

/* ---------------- Catálogo (centros de custo, planos, departamentos) ---------------- */
let catMem = null;
async function ultimoMesGravado() {
  const r = await db().from("cfin_pagos_bills").select("ym").order("ym", { ascending: false }).limit(1);
  return (r.data && r.data[0] && r.data[0].ym) || "2025-12";
}
async function catalogo() {
  if (catMem && Date.now() - catMem.em < 6 * 3600e3) return catMem;
  const r = await db().from("configuracoes").select("valor").eq("chave", CAT_CHAVE).maybeSingle();
  let v = r && r.data ? r.data.valor : null;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
  if (v && v.cc && Date.now() - Date.parse(v.em || 0) < 7 * 864e5) { catMem = Object.assign({}, v, { em: Date.now() }); return catMem; }
  const ate = await ultimoMesGravado();
  const linhas = (await emParalelo(core.meses(somaMes(ate, -11), ate).map((ym) => () => lerTudo(() => db().from("cfin_pagos_bills")
    .select("paymentsCategories:dados->paymentsCategories, departamentsCosts:dados->departamentsCosts").eq("ym", ym).order("id"), 1000)), 6)).flat();
  const cat = core.catalogoDe(linhas);
  // Centros de custo criados depois do último mês gravado vêm do cadastro do Sienge.
  try {
    for (let off = 0; off < 2000; off += 200) {
      const res = await fetch(`${SIENGE_V1}/cost-centers?limit=200&offset=${off}`, { headers: { Authorization: auth(), Accept: "application/json" } });
      if (!res.ok) break;
      const j = await res.json();
      const rs = (j && j.results) || [];
      rs.forEach((c) => { if (c && c.id != null && !cat.cc.some((x) => x.id === String(c.id))) cat.cc.push({ id: String(c.id), nome: String(c.name || "").replace(/\s+/g, " ").trim() }); });
      if (rs.length < 200) break;
    }
  } catch (e) { console.warn("[pergunte-gastos] centros do Sienge: " + e.message); }
  const doc = { cc: cat.cc, pl: cat.pl, dep: cat.dep, ate, em: new Date().toISOString() };
  try { await db().from("configuracoes").upsert({ chave: CAT_CHAVE, valor: doc }, { onConflict: "chave" }); } catch (e) {}
  catMem = Object.assign({}, doc, { em: Date.now() });
  return catMem;
}

/* ---------------- Leitura ---------------- */
async function lerBase(ini, fim, ccs, planos, deps) {
  // Um filtro "contém" por item (o Postgres não usa índice aqui, mas o intervalo de ym limita a leitura).
  const filtros = ccs ? ccs.map((id) => ["paymentsCategories", { costCenterId: Number(id) }])
    : planos && planos.length <= 6 ? planos.map((id) => ["paymentsCategories", { financialCategoryId: String(id) }])
      : deps && deps.length <= 4 ? deps.map((d) => ["departamentsCosts", { name: d }]) : [null];
  // Um mês por consulta, 6 de cada vez, para cada consulta caber no tempo do banco.
  const partes = [];
  filtros.forEach((f) => core.meses(ini, fim).forEach((ym) => partes.push(() => lerTudo(() => {
    let q = db().from("cfin_pagos_bills").select("dados").eq("ym", ym);
    if (f) q = q.filter("dados->" + f[0], "cs", JSON.stringify([f[1]]));
    return q.order("id");
  }, 1000))));
  return (await emParalelo(partes, 6)).flat().map((l) => l.dados);
}

async function sienge(url, prazo, nivel) {
  const res = await fetch(url, { headers: { Authorization: auth(), Accept: "application/json" } });
  if (res.status === 404) return [];
  if (res.status === 429 && nivel < 3 && Date.now() + 3000 < prazo) { await new Promise((r) => setTimeout(r, 2500)); return sienge(url, prazo, nivel + 1); }
  if (!res.ok) { const e = new Error("Sienge " + res.status); e.status = res.status; throw e; }
  const t = await res.text();
  const j = t ? JSON.parse(t) : {};
  return (j && j.data) || (Array.isArray(j) ? j : []);
}
// 12/12/2026: o Sienge é lento; a mesma consulta (período + centro) fica guardada 30 min na memória do servidor,
// para a pergunta seguinte da conversa ("e por quê?", "compare com 2025") não esperar tudo de novo.
const memSienge = new Map();
async function outcomeP(ini, fim, cc, prazo, nivel) {
  const k = ini + "|" + fim + "|" + (cc || "");
  const m = memSienge.get(k);
  if (m && Date.now() - m.em < 30 * 60e3) return m.d;
  const d = await outcomePSienge(ini, fim, cc, prazo, nivel);
  if (memSienge.size > 400) memSienge.clear();
  memSienge.set(k, { em: Date.now(), d });
  return d;
}
async function outcomePSienge(ini, fim, cc, prazo, nivel) {
  const url = `${SIENGE_BULK}?startDate=${ini}&endDate=${fim}&selectionType=P&correctionIndexerId=0&correctionDate=2023-01-01&withAuthorizations=false&withBankMovements=true` + (cc ? `&costCentersId=${encodeURIComponent(cc)}` : "");
  try { return await sienge(url, prazo, 0); } catch (e) {
    if (e.status !== 507 || nivel > 5 || ini >= fim || Date.now() + 4000 > prazo) throw e;
    const a = Date.parse(ini + "T12:00:00Z"), b = Date.parse(fim + "T12:00:00Z");
    const meio = new Date(a + Math.floor((b - a) / 2)).toISOString().slice(0, 10);
    const prox = new Date(Date.parse(meio + "T12:00:00Z") + 864e5).toISOString().slice(0, 10);
    const [x, y] = await Promise.all([outcomeP(ini, meio, cc, prazo, nivel + 1), outcomeP(prox, fim, cc, prazo, nivel + 1)]);
    return x.concat(y);
  }
}
/** Período depois da base, direto do Sienge. Devolve { bills, faltou: [períodos que não deu tempo] }. */
async function lerSienge(ini, fim, ccs, prazo) {
  const tarefas = ccs ? ccs.map((cc) => [ini, fim, cc]) : core.meses(ini, fim).map((ym) => [ym === ini.slice(0, 7) ? ini : ym + "-01", ym === fim.slice(0, 7) ? fim : fimDoMes(ym), ""]);
  const bills = [], faltou = [];
  let i = 0;
  const trabalhador = async () => {
    while (i < tarefas.length) {
      const t = tarefas[i++];
      if (Date.now() + 3000 > prazo) { faltou.push(t[0].slice(0, 7) + (t[2] ? " (centro " + t[2] + ")" : "")); continue; }
      try { bills.push(...(await outcomeP(t[0], t[1], t[2], prazo, 0))); } catch (e) { faltou.push(t[0].slice(0, 7) + (t[2] ? " (centro " + t[2] + ")" : "") + ": " + e.message); }
    }
  };
  await Promise.all([trabalhador(), trabalhador(), trabalhador()]);
  return { bills, faltou };
}

/* ---------------- Ferramenta ---------------- */
async function gastosPagos(input, o) {
  // 12/12/2026: respeita o prazo da pergunta toda (o modelo ainda precisa responder depois).
  const inicioMs = Date.now(), prazo = Math.min(inicioMs + LIMITE_MS, o && o.prazo ? o.prazo - 14000 : Infinity);
  const hoje = hojeSP();
  const ano = hoje.slice(0, 4);
  const ini = /^\d{4}-\d{2}-\d{2}$/.test(input.data_inicio || "") ? input.data_inicio : ano + "-01-01";
  let fim = /^\d{4}-\d{2}-\d{2}$/.test(input.data_fim || "") ? input.data_fim : hoje;
  if (fim > hoje) fim = hoje;
  if (ini > fim) return { erro: "Data de início depois da data de fim." };
  const cat = await catalogo();
  const casou = {};
  let ccs = null, planos = null, deps = null;
  if (String(input.centro_custo || "").trim()) {
    const c = core.casar(cat.cc, input.centro_custo, false);
    if (!c.length) return { erro: "Nenhum centro de custo com \"" + input.centro_custo + "\".", dica: "Tente outras palavras (cidade, empreendimento, 'escritório') ou o número do centro de custo." };
    if (c.length > 8) return { varios_centros_de_custo: c.slice(0, 30).map((x) => x.id + " " + x.nome), pergunte_qual: true };
    ccs = c.map((x) => x.id); casou.centros_de_custo = c.map((x) => x.id + " " + x.nome);
  }
  if (String(input.plano_financeiro || "").trim()) {
    const p = core.casar(cat.pl, input.plano_financeiro, true);
    if (!p.length) return { erro: "Nenhum plano financeiro com \"" + input.plano_financeiro + "\".", dica: "Tente outra palavra ou o código (ex.: 2.03.02.03)." };
    if (p.length > 40) return { varios_planos: p.slice(0, 40).map((x) => core.codigoPlano(x.id) + " " + x.nome), pergunte_qual: true };
    planos = p.map((x) => x.id); casou.planos_financeiros = p.map((x) => core.codigoPlano(x.id) + " " + x.nome);
  }
  if (String(input.departamento || "").trim()) {
    const d = core.casar(cat.dep, input.departamento, false);
    if (!d.length) return { erro: "Nenhum departamento com \"" + input.departamento + "\".", departamentos: cat.dep.map((x) => x.nome) };
    deps = d.map((x) => x.nome); casou.departamentos = deps;
  }
  const credor = core.palavras(input.credor || "");
  const sem = !ccs && !planos && !deps;
  const limiteMeses = sem ? 12 : 60;
  if (core.meses(ini, fim).length > limiteMeses) return { erro: sem ? "Sem centro de custo, plano ou departamento, o período máximo é de 12 meses." : "Período máximo de 5 anos.", dica: "Diminua o período ou filtre." };

  const base = cat.ate || "2025-12";
  const avisos = [];
  const tarefas = [];
  if (ini.slice(0, 7) <= base) {
    const fimBase = fim.slice(0, 7) < base ? fim.slice(0, 7) : base;
    tarefas.push(lerBase(somaMes(ini.slice(0, 7), -3), fimBase, ccs, planos, deps));
  }
  let sg = { bills: [], faltou: [] };
  const iniApi = ini.slice(0, 7) > base ? ini : fimDoMes(base) < fim ? new Date(Date.parse(fimDoMes(base) + "T12:00:00Z") + 864e5).toISOString().slice(0, 10) : null;
  if (iniApi && iniApi <= fim) {
    if (!process.env.SIENGE_API_USER) avisos.push("Sienge indisponível: depois de " + base + " não foi consultado.");
    else tarefas.push(lerSienge(iniApi, fim, ccs, prazo).then((r) => { sg = r; return r.bills; }));
  }
  const bills = (await Promise.all(tarefas)).flat();
  const filtro = { cc: ccs ? new Set(ccs) : null, plano: planos, dep: deps ? new Set(deps.map(core.dobra)) : null, credor: credor.length ? credor : null };
  const agrupar = ["mes", "ano", "centro_custo", "plano", "departamento", "credor"].includes(input.agrupar_por) ? input.agrupar_por : "mes";
  const out = core.somarGastos(bills, filtro, ini, fim, agrupar);
  if (sg.faltou.length) avisos.push("Parcial: o Sienge não respondeu a tempo para " + sg.faltou.join(", ") + ". Os valores desses períodos estão de fora.");
  return Object.assign({
    periodo: { de: ini, ate: fim }, filtros_casados: casou, agrupado_por: agrupar
  }, out, {
    fonte: "Contas a pagar pagas no Sienge (caixa e banco), pela data do pagamento, valor líquido + retenções, rateado pelo % do plano/centro de custo e do departamento. Até " + base + " pela base do Integra; depois, direto do Sienge.",
    avisos, segundos: Math.round((Date.now() - inicioMs) / 100) / 10
  });
}

module.exports = { gastosPagos, catalogo, _lerBase: lerBase, lerSienge };
