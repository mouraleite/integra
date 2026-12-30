/* Motor das telas no servidor (18/12/2026).
   Roda os scripts de tela do Integra (js/<area>/*.js) no Node, sem navegador, com as mesmas regras da tela:
   é o que deixa as rotinas automáticas (api/rotinas-telas.js) calcularem o Fluxo de caixa diário de cada empresa
   sem uma segunda versão do cálculo.

   Como funciona:
   - um contexto vm próprio faz o papel do window. Os scripts rodam com runInContext, um depois do outro, e
     compartilham const/function do topo como no navegador;
   - fetch("/api/sienge-proxy/...") vai direto ao Sienge com o usuário da API (variáveis da Vercel
     SIENGE_API_USER/SIENGE_API_PASSWORD, nunca no código). SÓ GET: qualquer outro método é recusado,
     o servidor nunca grava no Sienge. Outros endereços são recusados;
   - DadosNucleo, DadosFinanceiro etc. vêm de lib/dados-servidor.js (service role);
   - localStorage começa com as listas do config/global (empresas, centros de custo...), como a tela depois do login;
   - document, location, AppState e alert são mínimos: a tela não desenha nada aqui.

   const T = require("../lib/telas-servidor");
   const w = await T.criar({ scripts: T.SCRIPTS_CAIXA });
   const r = await w.FluxoCaixaDiarioApp.projetarEmpresa("1");

   Testes: criar({ dados, siengeFetch, global }) troca as fontes por falsas. */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const RAIZ = path.join(__dirname, "..");
const SIENGE_BASE = "https://api.sienge.com.br/mouraleite/public/api";

// Ordem do index.html. Os arquivos entram na função pelo includeFiles do vercel.json.
const SCRIPTS_CAIXA = [
  "js/nucleo/sienge-api.js",
  "js/financeiro/caixa-indicadores.js",
  "js/compras/compras-previsoes.js",
  "js/compras/compras-controle-financeiro.js",
  "js/financeiro/caixa-diario.js"
];

// Gerar pagamento (pré-conferência das 7h): a mesma ordem do index.html.
const SCRIPTS_PAGAMENTO = [
  "js/nucleo/sienge-api.js",
  "js/compras/compras-previsoes.js",
  "js/compras/compras-controle-financeiro.js",
  "js/nucleo/documentos-sienge.js",
  "js/financeiro/boleto-check.js",
  "js/financeiro/nota-fiscal-check.js",
  "js/financeiro/gerar-pagamento.js"
];
// Consulta pública de CNPJ (a tela usa como segunda opção). Só GET.
const LIBERADOS_FORA = [/^https:\/\/brasilapi\.com\.br\/api\/cnpj\/v1\/\d{14}$/];

function armazenamento(inicial) {
  const m = new Map(Object.entries(inicial || {}).map(([k, v]) => [k, String(v)]));
  return {
    getItem: (k) => (m.has(String(k)) ? m.get(String(k)) : null),
    setItem: (k, v) => { m.set(String(k), String(v)); },
    removeItem: (k) => { m.delete(String(k)); },
    clear: () => m.clear(),
    key: (i) => Array.from(m.keys())[i] || null,
    get length() { return m.size; }
  };
}

function elementoFalso() {
  const el = {
    style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    children: [], childNodes: [], innerHTML: "", textContent: "", value: "",
    appendChild: (x) => x, removeChild: (x) => x, remove() {}, setAttribute() {}, getAttribute: () => null,
    addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
    closest: () => null, focus() {}, blur() {}, click() {}, insertAdjacentHTML() {}
  };
  return el;
}

function documentoFalso() {
  const doc = {
    readyState: "complete", hidden: false, visibilityState: "visible", cookie: "", title: "",
    body: elementoFalso(), head: elementoFalso(), documentElement: elementoFalso(),
    getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
    getElementsByClassName: () => [], getElementsByTagName: () => [],
    createElement: () => elementoFalso(), createTextNode: () => elementoFalso(),
    addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true
  };
  return doc;
}

/** Sienge direto, só GET. caminho = o que vem depois de /api/sienge-proxy. */
function siengeReal() {
  const user = process.env.SIENGE_API_USER || "";
  const pass = process.env.SIENGE_API_PASSWORD || "";
  return async (caminho, init) => {
    if (!user || !pass) throw new Error("Credenciais da API do Sienge ausentes no servidor.");
    const url = SIENGE_BASE + (caminho.startsWith("/bulk-data/") ? caminho : "/v1" + caminho);
    return fetch(url, {
      method: "GET",
      headers: { Authorization: "Basic " + Buffer.from(user + ":" + pass).toString("base64"), Accept: "application/json, */*" },
      signal: init && init.signal
    });
  };
}

function fetchDaTela(siengeFetch, log) {
  return async function (entrada, init) {
    const url = typeof entrada === "string" ? entrada : String((entrada && entrada.url) || "");
    const metodo = String((init && init.method) || (entrada && entrada.method) || "GET").toUpperCase();
    let p = url;
    try { const u = new URL(url, "https://integra.local"); if (u.host === "integra.local") p = u.pathname + u.search; } catch (e) {}
    if (metodo === "GET" && LIBERADOS_FORA.some((re) => re.test(url))) return fetch(url, { method: "GET", signal: init && init.signal });
    if (!p.startsWith("/api/sienge-proxy")) {
      const err = new Error("Endereço não liberado no servidor: " + p.split("?")[0]);
      err.status = 403;
      throw err;
    }
    if (metodo !== "GET") {
      const err = new Error("O servidor não grava no Sienge (" + metodo + " recusado).");
      err.status = 405;
      throw err;
    }
    const caminho = p.slice("/api/sienge-proxy".length) || "/";
    if (log) log.chamadas += 1;
    return siengeFetch(caminho, init);
  };
}

/**
 * Cria o "window" e roda os scripts. opcoes:
 *  scripts: lista de arquivos (relativos à raiz);
 *  dados: camadas (padrão: lib/dados-servidor.js);
 *  siengeFetch(caminho, init) → Response (padrão: Sienge real, só GET);
 *  global: objeto do config/global já lido (padrão: DadosNucleo.lerConfig("global"));
 *  usuario: nome que aparece em "por" (padrão "Rotina automática").
 */
async function criar(opcoes) {
  const o = opcoes || {};
  const D = o.dados || require("./dados-servidor").dados();
  let global = o.global;
  if (!global) {
    try {
      const snap = await D.DadosNucleo.lerConfig("global");
      global = (snap && snap.exists && snap.exists() && snap.data()) || {};
    } catch (e) {
      console.warn("[telas-servidor] config/global: " + e.message);
      global = {};
    }
  }
  const inicial = {};
  Object.keys(global || {}).forEach((k) => {
    const v = global[k];
    if (typeof v === "string") inicial[k] = v;
    else if (v && typeof v === "object" && /^crm_/.test(k)) inicial[k] = JSON.stringify(v);
  });
  const log = { chamadas: 0 };
  const nome = o.usuario || "Rotina automática";
  const eventos = new EventTarget();
  const w = {
    console, Promise, Date, Math, JSON, Intl, URL, URLSearchParams, TextEncoder, TextDecoder, AbortController,
    Blob: typeof Blob !== "undefined" ? Blob : undefined, Headers, Response, Request, structuredClone,
    setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask,
    atob: (s) => Buffer.from(String(s), "base64").toString("binary"),
    btoa: (s) => Buffer.from(String(s), "binary").toString("base64"),
    navigator: { userAgent: "integra-servidor", onLine: true, language: "pt-BR" },
    location: { protocol: "https:", hostname: "integra-mouraleite.vercel.app", host: "integra-mouraleite.vercel.app", port: "", origin: "https://integra-mouraleite.vercel.app", href: "https://integra-mouraleite.vercel.app/", pathname: "/", search: "", hash: "", reload() {} },
    document: documentoFalso(),
    localStorage: armazenamento(inicial),
    sessionStorage: armazenamento({}),
    alert() {}, confirm: () => false, prompt: () => null, open: () => null,
    addEventListener: eventos.addEventListener.bind(eventos),
    removeEventListener: eventos.removeEventListener.bind(eventos),
    dispatchEvent: eventos.dispatchEvent.bind(eventos),
    CustomEvent: typeof CustomEvent !== "undefined" ? CustomEvent : class extends Event { constructor(t, i) { super(t); this.detail = i && i.detail; } },
    requestAnimationFrame: (f) => setTimeout(f, 0),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({}),
    Event: typeof Event !== "undefined" ? Event : class { constructor(t) { this.type = t; } },
    EventTarget,
    MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } },
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    Storage: function Storage() {},
    HTMLElement: function HTMLElement() {},
    Element: function Element() {},
    Node: function Node() {},
    lucide: { createIcons() {} },
    sb: D.sb, sbToken: async () => null, sbUsuario: () => null,
    DadosBase: D.DadosBase, DadosNucleo: D.DadosNucleo, DadosCobranca: D.DadosCobranca,
    DadosEngenharia: D.DadosEngenharia, DadosFinanceiro: D.DadosFinanceiro,
    MapasNucleo: D.MapasNucleo, MapasCobranca: D.MapasCobranca, MapasEngenharia: D.MapasEngenharia, MapasFinanceiro: D.MapasFinanceiro,
    AppState: { currentUser: { name: nome, email: "", profile_name: "ROTINA" }, companies: [], companiesCustom: null },
    _telasServidor: log
  };
  w.window = w;
  w.self = w;
  w.globalThis = w;
  w.fetch = fetchDaTela(o.siengeFetch || siengeReal(), log);
  w._originalSetItem = w.localStorage.setItem;
  // Dias úteis (no navegador vêm do app.js): fim de semana e feriado nacional (js/nucleo/br-calendar.js).
  const Br = require("../js/nucleo/br-calendar.js");
  w.BrCalendar = Br;
  w.isHolidayIso = (iso) => {
    const k = String(iso || "").slice(0, 10);
    const d = new Date(k + "T12:00:00");
    if (isNaN(d.getTime())) return false;
    return !!Br.isHoliday({ year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), weekday: d.getDay() });
  };
  w.isBusinessDayIso = (iso) => {
    const k = String(iso || "").slice(0, 10);
    const d = new Date(k + "T12:00:00");
    if (isNaN(d.getTime())) return false;
    const dow = d.getDay();
    return dow !== 0 && dow !== 6 && !w.isHolidayIso(k);
  };
  try {
    const raw = w.localStorage.getItem("crm_empresas_custom");
    if (raw) w.AppState.companiesCustom = JSON.parse(raw);
  } catch (e) {}

  // Leitor de PDF da tela (pdf.js 2.16, a mesma versão do index.html), para a conferência das notas fiscais.
  if (o.pdf) {
    const pdfjs = require("pdfjs-dist/legacy/build/pdf.js");
    w.pdfjsLib = pdfjs;
    w["pdfjs-dist/build/pdf"] = pdfjs;
  }
  vm.createContext(w);
  // 30/12/2026: tolerante = um script que falha ao carregar (coisa só de navegador) não derruba os outros.
  w._telasErros = {};
  for (const rel of o.scripts || []) {
    const arquivo = path.join(RAIZ, rel);
    if (!o.tolerante) { vm.runInContext(fs.readFileSync(arquivo, "utf8"), w, { filename: arquivo }); continue; }
    try { vm.runInContext(fs.readFileSync(arquivo, "utf8"), w, { filename: arquivo }); }
    catch (e) { w._telasErros[rel] = String((e && e.message) || e).slice(0, 160); }
  }
  return w;
}

/* 30/12/2026: scripts do index.html na ordem da página, menos os que o servidor troca (camadas de dados, login,
   cliente do Supabase) — o Sprint diário usa as funções de vários módulos da cobrança e do núcleo. */
const FORA_DO_SERVIDOR = [/\/(dados|mapas)-(base|nucleo|cobranca|engenharia|financeiro)\.js$/, /supabase-client\.js$/, /storage-supabase\.js$/, /azure-auth\.js$/];
function scriptsDoIndex() {
  const html = fs.readFileSync(path.join(RAIZ, "index.html"), "utf8");
  const lista = [];
  (html.match(/<script[^>]+src="(js\/[^"?]+)/g) || []).forEach((m) => {
    const rel = m.replace(/^.*src="/, "");
    if (!FORA_DO_SERVIDOR.some((re) => re.test(rel)) && !lista.includes(rel)) lista.push(rel);
  });
  return lista;
}

module.exports = { criar, scriptsDoIndex, SCRIPTS_CAIXA, SCRIPTS_PAGAMENTO, SIENGE_BASE, _fetchDaTela: fetchDaTela };
