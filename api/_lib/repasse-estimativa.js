/**
 * 15/12/2026: rotina diária da estimativa de repasse/distribuição (lib/repasse-estimativa-core.js).
 * Para cada empresa com parceria/sociedade cadastrada (tabela parcerias), lê no Sienge:
 *   - movimentos de caixa e banco do mês (e do trimestre, para IRPJ/CSLL), realizado até hoje;
 *   - contas a receber com vencimento até o fim do mês (e os 2 meses anteriores, para a taxa de recebimento);
 *   - contas a pagar de hoje até o fim do mês seguinte (previsto e retenção de despesas).
 * Grava em configuracoes "repasse_estimativa/AAAA-MM" { em, hoje, itens: [estimativa por parceria] }.
 * A competência anterior também entra enquanto a data do repasse dela não passou e o título não foi gerado
 * na Prestação de contas (prestacao_titulos/<id>/<AAAA-MM>.docNumber).
 * Em partes de ~40 s com retomada e trava (como a carteira-rotina). Cron: /api/repasse-estimativa-rotina (CRON_SECRET).
 * Tela: GET /api/repasse-estimativa (login) devolve o estado; POST { acao: "rodar" } só administrador.
 */
const { supabaseAdmin } = require("../../lib/supabase-admin");
const { todayIsoSP } = require("../../lib/br-calendar");
const { adminDoPedido } = require("../../lib/integra-auth");
const core = require("../../lib/repasse-estimativa-core");

const BASE = "https://api.sienge.com.br/mouraleite/public/api/bulk-data/v1/";
const K_EST = "repasse_estimativa_estado";
const PREF = "repasse_estimativa";
const ORCAMENTO_MS = 40000;
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

async function ler(D, chave) {
  const r = await D.from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  let v = (r.data && r.data.valor) || null;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { /* texto */ } }
  return v;
}
async function gravar(D, valores) {
  const r = await D.rpc("gravar_configuracoes", { p_valores: valores });
  if (r.error) throw new Error(r.error.message);
}

function authHeader() {
  const u = process.env.SIENGE_API_USER || "", p = process.env.SIENGE_API_PASSWORD || "";
  return "Basic " + Buffer.from(u + ":" + p).toString("base64");
}

/** GET no bulk-data; 429 espera e repete; 507/5xx divide a faixa de datas ao meio (até 6 níveis). */
async function bulk(o, caminho, de, ate, extra, nivel) {
  const url = BASE + caminho + "?startDate=" + de + "&endDate=" + ate + extra;
  const f = (o && o.fetch) || fetch;
  let r;
  for (let i = 0; i < 4; i++) {
    r = await f(url, { headers: { Authorization: authHeader(), Accept: "application/json" } });
    if (r.status !== 429) break;
    await esperar([3000, 8000, 15000][i] || 15000);
  }
  if (r.status === 404) return [];
  if ((r.status === 507 || r.status >= 500) && (nivel || 0) < 6 && de < ate) {
    const dias = Math.round((Date.parse(ate) - Date.parse(de)) / 86400000);
    const m = core.somaDias(de, Math.floor(dias / 2));
    const a = await bulk(o, caminho, de, m, extra, (nivel || 0) + 1);
    const b = await bulk(o, caminho, core.somaDias(m, 1), ate, extra, (nivel || 0) + 1);
    return a.concat(b);
  }
  if (!r.ok) throw new Error("Sienge respondeu " + r.status + " em " + caminho);
  const j = await r.json().catch(() => ({}));
  return (j && j.data) || (Array.isArray(j) ? j : []);
}

/** Movimento bancário sem repetir o mesmo lançamento (as faixas divididas podem se sobrepor). */
function semRepetir(movs) {
  const visto = new Set();
  return (movs || []).filter((m) => {
    const k = [m.bankMovementId, m.bankMovementOriginId, m.bankMovementDate, m.bankMovementAmount, m.accountNumber].join("|");
    if (visto.has(k)) return false;
    visto.add(k);
    return true;
  });
}

async function cadastro(D) {
  const r = await D.from("parcerias").select("*").order("ordem");
  if (r.error) throw new Error(r.error.message);
  const { dados } = require("../../lib/dados-servidor");
  const N = dados();
  return (r.data || []).map((l) => N.DadosBase.paraObjeto(N.MapasNucleo.parcerias, l));
}
/** Campos próprios dos centros de custo (perc_terrenista, perc_ml, conta_parceria), como a tela lê. */
async function customCc() {
  const { dados } = require("../../lib/dados-servidor");
  const snap = await dados().DadosNucleo.lerConfig("centros_custo");
  const d = snap && typeof snap.data === "function" ? snap.data() : snap;
  return (d && d.byId) || {};
}
async function gruposDfc(D) {
  const v = await ler(D, "crm_plano_visoes_v2").catch(() => null);
  const lista = Array.isArray(v) ? v : [];
  const dfc = lista.find((x) => x && x.id === "dfc_default") || lista.find((x) => /dfc/i.test(String((x && x.name) || ""))) || null;
  return (dfc && dfc.groups) || [];
}

const ymDe = (iso) => String(iso).slice(0, 7);
const ymAnterior = (ym) => core.somaDias(ym + "-01", -1).slice(0, 7);

/** Competências a estimar para uma parceria: a anterior (se o repasse ainda não aconteceu) e a corrente. */
async function competencias(D, part, hoje) {
  const atual = ymDe(hoje);
  const ant = ymAnterior(atual);
  const out = [];
  if (core.dataRepasse(part, ant) >= hoje) {
    const reg = await ler(D, "prestacao_titulos/" + part.id + "/" + ant).catch(() => null);
    out.push({ ym: ant, fechado: true, tituloGerado: !!(reg && reg.docNumber), dataRegistro: (reg && reg.dataRepasse) || "" });
  }
  const reg = await ler(D, "prestacao_titulos/" + part.id + "/" + atual).catch(() => null);
  out.push({ ym: atual, fechado: false, tituloGerado: !!(reg && reg.docNumber), dataRegistro: (reg && reg.dataRepasse) || "" });
  return out;
}

/** Conta da parceria (onde sai o repasse): campo conta_parceria do CC, ou a conta de distribuição do cadastro. */
function contaSaida(part, cus) {
  const ccs = [...core.centrosDaParceria(part)];
  for (const cc of ccs) {
    const c = cus[cc] || {};
    const v = c.conta_parceria || (c.extra && c.extra.conta_parceria);
    if (v) return String(v);
  }
  return String(part.contaDistribuicao || part.contaTerrenista || "");
}

/**
 * Pago por plano no mês (saídas de distribuição 207xx e repasse 2020401), para a cadeia não estimar de novo
 * uma remessa que a empresa já fez. { "AAAA-MM": { plano: valor } }
 */
function pagosPorPlano(movs) {
  const out = {};
  (movs || []).forEach((m) => {
    if (String((m && m.bankMovementOperationType) || "").toUpperCase() === "E") return;
    const amount = Math.abs(Number(m.bankMovementAmount) || 0);
    const ym = String(m.bankMovementDate || "").slice(0, 7);
    if (!amount || !ym) return;
    const cats = (Array.isArray(m.financialCategories) ? m.financialCategories : []).filter(Boolean);
    const rates = cats.map((c) => Number(c.financialCategoryRate) || 0);
    const soma = rates.reduce((a, b) => a + b, 0);
    cats.forEach((c, i) => {
      const plano = String(c.financialCategoryId || "").trim();
      if (!/^207/.test(plano) && plano !== "2020401") return;
      const share = soma > 0 ? rates[i] / soma : 1 / cats.length;
      const mes = (out[ym] = out[ym] || {});
      mes[plano] = Math.round(((mes[plano] || 0) + amount * share) * 100) / 100;
    });
  });
  return out;
}

/** Rotas aprovadas em Contábil › Operações intercompany (intercompany_rotas); sem aprovação, nenhuma. */
async function rotasAprovadas(D) {
  const v = await ler(D, "intercompany_rotas").catch(() => null);
  if (!v || v.aprovado !== true) return [];
  return (v.rotas || []).filter((r) => r && r.ativa !== false);
}

/** Lê o Sienge de uma empresa e estima cada parceria dela. */
async function estimarEmpresa(companyId, parts, ctx, o) {
  const hoje = ctx.hoje;
  const atual = ymDe(hoje);
  const mesNum = Number(atual.slice(5, 7));
  const triIni = atual.slice(0, 5) + String(mesNum - ((mesNum - 1) % 3)).padStart(2, "0") + "-01";
  const iniMov = [triIni, ymAnterior(atual) + "-01"].sort()[0];
  const cid = "&companyId=" + encodeURIComponent(companyId);
  const movs = semRepetir(await bulk(o, "bank-movement", iniMov, hoje, "&selectionType=M" + cid));
  const receber = await bulk(o, "income", core.somaDias(atual + "-01", -62), core.ultimoDia(atual), "&selectionType=D&correctionIndexerId=0&correctionDate=2022-01-01" + cid);
  const proxFim = core.ultimoDia(core.somaDias(core.ultimoDia(atual), 1).slice(0, 7));
  const pagar = await bulk(o, "outcome", hoje, proxFim, "&selectionType=D&correctionIndexerId=0&correctionDate=2023-01-01&withAuthorizations=false" + cid);
  const itens = [];
  for (const part of parts) {
    for (const comp of await competencias(ctx.D, part, hoje)) {
      const ym = comp.ym;
      const ini = ym + "-01";
      const fim = core.ultimoDia(ym);
      const m = Number(ym.slice(5, 7));
      const triDe = ym.slice(0, 5) + String(m - ((m - 1) % 3)).padStart(2, "0") + "-01";
      const est = core.estimar(part, {
        ym, hoje, fechado: comp.fechado,
        movs: movs.filter((x) => { const d = String(x.bankMovementDate || "").slice(0, 10); return d >= ini && d <= fim; }),
        movsTri: m % 3 === 0 ? movs.filter((x) => { const d = String(x.bankMovementDate || "").slice(0, 10); return d >= triDe && d < ini; }) : [],
        receber, pagar,
        pagarProx: pagar,
        customCc: ctx.cus, dfcGroups: ctx.dfc, companies: ctx.companies
      });
      est.tituloGerado = comp.tituloGerado;
      // Data gravada na Prestação de contas vale mais que a calculada.
      if (comp.dataRegistro) est.dataRepasse = comp.dataRegistro;
      est.conta = contaSaida(part, ctx.cus);
      itens.push(est);
    }
  }
  if (o && o.comPagos) return { itens, pagos: pagosPorPlano(movs) };
  return itens;
}

async function rodar(o) {
  o = o || {};
  const D = o.db || supabaseAdmin();
  const hoje = o.hoje || todayIsoSP();
  const inicio = Date.now();
  let est = await ler(D, K_EST);
  if (!o.forcar && est && est.dia === hoje && est.fase === "concluido") return Object.assign({ jaConcluido: true }, est);
  if (est && est.lockAte && est.lockAte > Date.now()) return Object.assign({ ocupado: true }, est);
  if (!est || est.dia !== hoje || (o.forcar && est.fase === "concluido")) {
    const parts = await cadastro(D);
    const empresas = [...new Set(parts.map((p) => String(p.companyId || "")).filter(Boolean))].sort((a, b) => Number(a) - Number(b));
    est = { dia: hoje, fase: "ler", empresas, i: 0, tentativas: 0, pulados: [], iniciou: new Date().toISOString(), erro: "", por: o.por || "rotina" };
    await D.from("configuracoes").delete().like("chave", PREF + "_novo/%");
  }
  est.lockAte = Date.now() + ORCAMENTO_MS + 25000;
  await gravar(D, { [K_EST]: est });
  try {
    if (est.fase === "ler" && est.i < est.empresas.length) {
      const parts = await cadastro(D);
      const ctx = { D, hoje, cus: await customCc(), dfc: await gruposDfc(D),
        companies: [...new Map(parts.map((p) => [String(p.companyId), { id: String(p.companyId), name: String(p.companyName || "") }])).values()] };
      while (est.fase === "ler" && est.i < est.empresas.length && Date.now() - inicio < ORCAMENTO_MS) {
        const cid = est.empresas[est.i];
        try {
          const r = await estimarEmpresa(cid, parts.filter((p) => String(p.companyId) === cid), ctx, Object.assign({}, o, { comPagos: true }));
          await gravar(D, { [PREF + "_novo/" + cid]: { companyId: cid, itens: r.itens, pagos: r.pagos, em: new Date().toISOString() } });
          est.i++; est.tentativas = 0; est.erro = "";
        } catch (e) {
          est.tentativas = (est.tentativas || 0) + 1;
          est.erro = String((e && e.message) || e).slice(0, 200);
          if (est.tentativas >= 3) { est.pulados.push({ empresa: cid, erro: est.erro }); est.i++; est.tentativas = 0; }
          break;
        }
        await gravar(D, { [K_EST]: Object.assign({}, est) });
      }
    }
    if (est.fase === "ler" && est.i >= est.empresas.length) est.fase = "gravar";
    if (est.fase === "gravar") {
      const r = await D.from("configuracoes").select("chave, valor").like("chave", PREF + "_novo/%");
      if (r.error) throw new Error(r.error.message);
      const porYm = {};
      const todos = [];
      const pagos = {};
      (r.data || []).forEach((x) => {
        let v = x.valor;
        if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
        ((v && v.itens) || []).forEach((it) => { todos.push(it); (porYm[it.ym] = porYm[it.ym] || []).push(it); });
        const cid = String((v && v.companyId) || "");
        Object.keys((v && v.pagos) || {}).forEach((ym) => { pagos[cid + "|" + ym] = v.pagos[ym]; });
      });
      // 23/12/2026: cadeia de lucros entre empresas (13 → 12 → 1, 6 → 1, 36 → 1), só com rotas aprovadas.
      const rotas = await rotasAprovadas(D);
      const nomes = {};
      todos.forEach((it) => { if (it.companyId && it.companyName) nomes[String(it.companyId)] = String(it.companyName); });
      rotas.forEach((rt) => {
        if (rt.origemNome && !nomes[rt.origem]) nomes[rt.origem] = rt.origemNome;
        if (rt.destinoNome && !nomes[rt.destino]) nomes[rt.destino] = rt.destinoNome;
      });
      const cadeia = rotas.length ? core.cadeiaIntercompany(todos, rotas, { hoje, pagos, nomes }) : { entradas: [], avisos: [] };
      const entradasYm = {};
      cadeia.entradas.forEach((e) => { (entradasYm[e.ymOrigem] = entradasYm[e.ymOrigem] || []).push(e); });
      const valores = {};
      Object.keys(porYm).forEach((ym) => {
        valores[PREF + "/" + ym] = { em: new Date().toISOString(), hoje, itens: porYm[ym], entradas: entradasYm[ym] || [], avisosCadeia: cadeia.avisos, pulados: est.pulados || [] };
      });
      if (Object.keys(valores).length) await gravar(D, valores);
      await D.from("configuracoes").delete().like("chave", PREF + "_novo/%");
      est.fase = "concluido"; est.concluiu = new Date().toISOString(); est.erro = "";
      est.totais = Object.keys(porYm).map((ym) => ({ ym, parcerias: porYm[ym].length, valor: Math.round(porYm[ym].reduce((s, it) => s + (Number(it.saldoDist) || 0), 0) * 100) / 100 }));
      est.cadeia = { rotas: rotas.length, entradas: cadeia.entradas.length };
    }
  } finally {
    est.lockAte = 0;
    await gravar(D, { [K_EST]: est });
  }
  return est;
}

function cronAutorizado(req) {
  const segredo = process.env.CRON_SECRET || process.env.WARMUP_SECRET || "";
  return !!segredo && String((req.headers && req.headers.authorization) || "") === "Bearer " + segredo;
}
function origem(req) {
  if (process.env.WARMUP_BASE_URL) return process.env.WARMUP_BASE_URL.replace(/\/$/, "");
  if (process.env.VERCEL_URL) return "https://" + process.env.VERCEL_URL;
  return (req.headers["x-forwarded-proto"] || "https") + "://" + (req.headers["x-forwarded-host"] || req.headers.host);
}
async function continuar(req) {
  const segredo = process.env.CRON_SECRET || process.env.WARMUP_SECRET || "";
  if (!segredo) return;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 2500);
  try { await fetch(origem(req) + "/api/repasse-estimativa-rotina?cont=1", { headers: { Authorization: "Bearer " + segredo }, signal: ctrl.signal }); }
  catch (e) {} finally { clearTimeout(t); }
}
const resumo = (est) => ({ dia: est.dia, fase: est.fase, empresa: est.i, de: (est.empresas || []).length, pulados: (est.pulados || []).length, erro: est.erro || "", ocupado: !!est.ocupado, totais: est.totais || null, concluiu: est.concluiu || "" });

async function lerBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") { try { return JSON.parse(req.body); } catch (e) { return {}; } }
  return {};
}

async function handler(req, res) {
  const nome = String(req.url || "").split("?")[0].split("/")[2] || "";
  try {
    if (nome === "repasse-estimativa") {
      const email = String(req.integraEmail || "").trim().toLowerCase();
      if (!email) return res.status(401).json({ error: "Faça login no Integra." });
      const admin = await adminDoPedido(req, email).catch(() => false);
      if (String(req.method || "").toUpperCase() === "GET") {
        const est = await ler(supabaseAdmin(), K_EST);
        return res.status(200).json({ admin, estado: est ? resumo(est) : null });
      }
      if (!admin) return res.status(403).json({ error: "Só o administrador roda a estimativa." });
      const b = await lerBody(req);
      if (b.acao !== "rodar") return res.status(400).json({ error: "Ação desconhecida." });
      const est = await rodar({ forcar: true, por: email });
      if (!est.ocupado && (est.fase === "ler" || est.fase === "gravar")) await continuar(req);
      return res.status(200).json(resumo(est));
    }
    if (!cronAutorizado(req)) return res.status(401).json({ error: "Rotina não autorizada." });
    const est = await rodar({});
    console.log("[repasse-estimativa]", JSON.stringify(resumo(est)));
    if (!est.ocupado && !est.jaConcluido && (est.fase === "ler" || est.fase === "gravar")) await continuar(req);
    return res.status(200).json(resumo(est));
  } catch (e) {
    console.error("[repasse-estimativa]", e);
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

module.exports = handler;
module.exports._t = { rodar, estimarEmpresa, competencias, bulk, semRepetir, pagosPorPlano };
module.exports.bulk = bulk;
module.exports.semRepetir = semRepetir;
