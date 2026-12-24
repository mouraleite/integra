const { dados } = require("../../lib/dados-servidor");
const { todayIsoSP } = require("../../lib/br-calendar");
const { slimCaixaRow, isFinanceLike } = require("../../lib/caixa-snapshot");
const {
  isFinanceUnit,
  isSettledUnit,
  extractRows,
  flattenStatements,
  classifyCustomerUnits,
  planBatimentoWork,
  stampInadimplenteFromFila,
  filaOverdueForUnit,
  needsCensus,
  needsSaldo,
  aplicarExtratoObra
} = require("../../lib/estoque-batimento-core");
const { criarConferencia } = require("../../lib/estoque-conferencia-runner");

const SIENGE_DOMAIN = "mouraleite";
// Usuário e senha da API do Sienge ficam nas variáveis da Vercel, nunca no código.
const SIENGE_USER = process.env.SIENGE_API_USER || "";
const SIENGE_PASS = process.env.SIENGE_API_PASSWORD || "";
const SIENGE_AUTH = "Basic " + Buffer.from(`${SIENGE_USER}:${SIENGE_PASS}`).toString("base64");
const SIENGE_API_BASE = `https://api.sienge.com.br/${SIENGE_DOMAIN}/public/api/v1`;
const SIENGE_BULK_BASE = `https://api.sienge.com.br/${SIENGE_DOMAIN}/public/api`;

// Banco: Supabase (service role). Unidades em estoque_comercial (uma linha por unidade, gravadas por empreendimento
// pela RPC substituir_estoque_comercial_cc); _meta, _batimento_state e _conferencia_geral em estoque_comercial_controle.
const eng = () => dados().DadosEngenharia;
const cob = () => dados().DadosCobranca;
const lerControle = (id) => eng().lerControleEstoque(id);
const gravarControle = (id, obj, mesclar) => eng().mesclarControleEstoque(id, semVazio(obj), { substituir: !mesclar });

const FB_COL = "estoque_comercial";
const STATE_ID = "_batimento_state";
/** maxDuration é 60s. O restante fica para gravar e chamar a passagem seguinte. */
const BUDGET_MS = 40000;
/** Na conferência completa só começa um empreendimento novo até aqui (o maior levou 22s no teste: 18 + 22 + gravação < 60). */
const CONF_START_MS = 18000;
const CONF_ID = "_conferencia_geral";
const CONCURRENCY = 3;

/** Só pausa se BATIMENTO_PAUSED=1. O censo/diário já evita varredura cega. */
const BATIMENTO_PAUSED = process.env.BATIMENTO_PAUSED === "1";
const DELTA_DAYS = 5;
/** Antes desta hora (Brasília) o batimento automático não começa. */
const HORA_INICIO_BATIMENTO = 7;

function flag(req, key) {
  const from = req.query && req.query[key];
  if (from != null && String(from) !== "") return String(Array.isArray(from) ? from[0] : from);
  const raw = String((req && req.url) || "");
  const m = raw.match(new RegExp("[?&]" + key + "=([^&]*)"));
  return m ? decodeURIComponent(m[1]) : "";
}

// Eventos para o SDR (só pop-up do administrador por enquanto). Erro aqui nunca derruba o batimento.
async function gravarEventosSdr(foto, nextUnits, hoje) {
  if (!foto) return 0;
  // 15/12/2026: lote que voltou a ficar Disponível → aviso para a fila de espera do SDR. Erro aqui só vai para o log.
  try {
    const voltaram = require("../../lib/sdr-eventos").voltaramDisponivel(foto, nextUnits);
    const { supabaseAdmin } = require("../../lib/supabase-admin");
    const fr = await require("./sdr-fila").cruzar(supabaseAdmin(), voltaram, hoje);
    if (fr.alertas) console.log("[estoque-batimento] fila de espera do SDR: " + fr.alertas + " aviso(s)");
  } catch (e) { console.warn("[estoque-batimento] fila SDR: " + String((e && e.message) || e).slice(0, 200)); }
  // 22/12/2026: reserva de lote do SDR (interesse no lote específico) → aviso e e-mail para quem reservou.
  try {
    const voltaram = require("../../lib/sdr-eventos").voltaramDisponivel(foto, nextUnits);
    if (voltaram.length) await require("./sdr-lote-reserva").avisarVoltaram(voltaram);
  } catch (e) { console.warn("[estoque-batimento] reserva de lote SDR: " + String((e && e.message) || e).slice(0, 200)); }
  try {
    const ev = require("../../lib/sdr-eventos").eventosSdr(foto, nextUnits, hoje);
    if (!ev.length) return 0;
    const { supabaseAdmin } = require("../../lib/supabase-admin");
    for (let i = 0; i < ev.length; i += 200) {
      const r = await supabaseAdmin().from("sdr_oportunidades").upsert(ev.slice(i, i + 200), { onConflict: "data,unidade,evento", ignoreDuplicates: true });
      if (r && r.error) throw new Error(r.error.message);
    }
    return ev.length;
  } catch (e) { console.warn("[estoque-batimento] eventos SDR: " + String((e && e.message) || e).slice(0, 200)); return 0; }
}

function authorized(req) {
  const secret = process.env.CRON_SECRET || process.env.WARMUP_SECRET;
  if (!secret) return false; // 24/12/2026: sem a senha configurada, recusa (antes liberava).
  const auth = String((req.headers && req.headers.authorization) || "");
  const q = flag(req, "secret") || flag(req, "token");
  return auth === `Bearer ${secret}` || q === secret;
}

/** A tela pede o batimento sem o segredo do cron. O botão de forçar fica valendo por 4 horas. */
async function pedidoRecente(semFila) {
  const data = await cob().lerCacheDia(todayIsoSP(), { comoTexto: true });
  if (!data) return false;
  const pronta = Number(data.chunks) > 0 && !!(data.paidMap || data.warmupDone || data.atFull || data.timestampStr);
  if (!semFila && !pronta) return false;
  const at = Date.parse(data.batimentoPedidoEm || "");
  return Number.isFinite(at) && Date.now() - at < 4 * 60 * 60 * 1000;
}

async function filaPronta(today) {
  const filaData = await cob().lerCacheDia(today, { comoTexto: true });
  const cache = !!(filaData && Number(filaData.chunks) > 0 && (filaData.atFull || filaData.paidMap || filaData.timestampStr));
  return !!(filaData && (filaData.warmupDone || cache));
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Manda o primeiro byte na hora. Quem chamou sabe que a passagem começou e pode soltar; esta função segue até o fim. */
function soltar(res) {
  if (!res || res.headersSent || res._solto) return;
  res._solto = true;
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  try { if (typeof res.flushHeaders === "function") res.flushHeaders(); } catch (e) {}
  try { res.write(" "); } catch (e) {}
}

function terminar(res, code, body) {
  const texto = JSON.stringify(body == null ? {} : body);
  if (res && (res._solto || res.headersSent)) {
    try { res.end(texto); } catch (e) {}
    return;
  }
  res.statusCode = code || 200;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  try { res.end(texto); } catch (e) {}
}

async function siengeFetch(url, retries = 4) {
  let last;
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, { headers: { Authorization: SIENGE_AUTH, Accept: "application/json" } });
      if (res.status === 429 || res.status >= 500) {
        last = new Error(`Sienge ${res.status}`);
        await new Promise((r) => setTimeout(r, Math.min(3000 * 2 ** i, 15000)));
        continue;
      }
      if (res.status === 404) return {};
      if (!res.ok) throw new Error(`Sienge ${res.status}: ${await res.text()}`);
      const text = await res.text();
      return text ? JSON.parse(text) : {};
    } catch (e) {
      last = e;
      if (i < retries - 1) await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
  throw last;
}

/** Mesma chamada do navegador (siengeFetchWithRetry): caminho relativo e erro com err.status, que a conferência usa (404, 507). */
async function siengeFetchPath(pathArg, retries) {
  const p = String(pathArg || "");
  const url = (p.startsWith("/bulk-data/") ? SIENGE_BULK_BASE : SIENGE_API_BASE) + p;
  const tries = Math.max(1, Number(retries) || 3);
  let last;
  for (let i = 0; i < tries; i++) {
    let res;
    try {
      res = await fetch(url, { headers: { Authorization: SIENGE_AUTH, Accept: "application/json" } });
    } catch (e) {
      last = e;
      if (i < tries - 1) await sleep(1500 * (i + 1));
      continue;
    }
    if (res.ok) {
      const text = await res.text();
      return text ? JSON.parse(text) : {};
    }
    const err = new Error(`Sienge ${res.status}`);
    err.status = res.status;
    last = err;
    if ((res.status === 429 || (res.status >= 500 && res.status !== 507)) && i < tries - 1) {
      await sleep(Math.min(3000 * 2 ** i, 15000));
      continue;
    }
    throw err;
  }
  throw last;
}

let ccCache = { date: "", list: [] };
/** Centros de custo do Sienge (nome de cada um, para achar o rateio). Uma consulta por dia em cada instância. */
async function loadCostCenters(today) {
  if (ccCache.date === today && ccCache.list.length) return ccCache.list;
  const list = [];
  // O Sienge pode devolver menos que o limit por página: segue pelo total (resultSetMetadata.count), como a tela.
  // Antes parava na primeira página "curta" e os centros dali para frente (ex.: 17701) ficavam sem nome,
  // e sem nome a conferência não achava o centro da parceria (17702) para somar no título.
  let total = null;
  for (let offset = 0; offset < 10000;) {
    const res = await siengeFetchPath(`/cost-centers?limit=200&offset=${offset}`, 3);
    const rows = (res && res.results) || [];
    list.push(...rows);
    const meta = res && res.resultSetMetadata;
    if (meta && meta.count != null) total = Number(meta.count);
    if (!rows.length) break;
    offset += rows.length;
    if (total != null ? offset >= total : rows.length < 200) break;
  }
  ccCache = { date: today, list };
  return list;
}

/** Relatório da conferência geral (Sienge × Integra por empreendimento). A tela lê este documento. */
async function loadConferenciaGeral(today) {
  const vazio = { date: today, at: new Date().toISOString(), ccs: [], falhas: [], interrompido: false, rodando: true, origem: "batimento" };
  try {
    const data = await lerControle(CONF_ID);
    if (!data || data.date !== today || !Array.isArray(data.ccs)) return vazio;
    return { ...vazio, ...data, falhas: Array.isArray(data.falhas) ? data.falhas.map(String) : [] };
  } catch (e) {
    return vazio;
  }
}

async function saveConferenciaGeral(geral) {
  let out = semVazio(geral);
  // Mantém o limite antigo (o relatório vai inteiro numa linha jsonb): se o detalhe passar disso, ficam só os totais.
  if (JSON.stringify(out).length > 800000) {
    out = { ...out, ccs: out.ccs.map((c) => ({ ...c, titulosSemUnidade: [], unidadesSemTitulo: [] })), detalheCortado: true };
  }
  await gravarControle(CONF_ID, out);
}

async function loadUnits() {
  return eng().listarUnidadesEstoque();
}

async function loadFilaAndPaidMap(today) {
  const r = await cob().lerBlocosDia(today);
  if (!r) return { bills: [], paidMap: new Map() };
  let paidMap = new Map();
  const pm = r.ficha && r.ficha.paidMap;
  if (pm) {
    try { paidMap = new Map(typeof pm === "string" ? JSON.parse(pm) : pm); } catch (e) { paidMap = new Map(); }
  }
  return { bills: r.lista || [], paidMap };
}


const SOLD_CODES = new Set(["V", "O", "G", "P", "L"]);

function displayContract(u) {
  if (!u) return "";
  if (u.contractNumber != null && String(u.contractNumber).trim() !== "") return String(u.contractNumber);
  if (u.receivableBillId && String(u.receivableBillId) !== String(u.contractId || "")) return String(u.receivableBillId);
  return "";
}

function unitBalance(u) {
  if (!u) return null;
  if (u.presentDebitBalance != null && !Number.isNaN(Number(u.presentDebitBalance))) return Number(u.presentDebitBalance);
  if (u.outstandingBalance != null && !Number.isNaN(Number(u.outstandingBalance))) return Number(u.outstandingBalance);
  return null;
}

function needsContract(u) {
  if (!u || isSettledUnit(u)) return false;
  const code = String(u.commercialStock || "").toUpperCase();
  if (!SOLD_CODES.has(code) && !u.contractId) return false;
  if (!displayContract(u)) return true;
  return unitBalance(u) == null;
}

function normName(name) {
  return String(name || "").replace(/\s+/g, "").toUpperCase();
}

function normNameLoose(name) {
  return normName(name).replace(/-0+/g, "-").replace(/^0+/, "") || normName(name);
}

function cleanUnitKey(name, entId) {
  if (!name) return "";
  let clean = String(name).trim();
  if (entId) {
    const eStr = String(entId);
    if (clean === eStr) return "";
    if (clean.startsWith(eStr + " - ")) clean = clean.substring(eStr.length + 3);
    else if (clean.startsWith(eStr + "-")) clean = clean.substring(eStr.length + 1);
    else if (clean.startsWith(eStr + " ")) clean = clean.substring(eStr.length + 1);
  }
  return clean.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
}

function isoDate(s) {
  if (!s) return null;
  const d = String(s).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
}

function salePayable(c) {
  const v = c.outstandingBalance ?? c.currentBalance ?? c.balance ?? c.receivableBalance
    ?? c.totalOutstandingBalance ?? c.presentValue ?? c.debtBalance;
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isNaN(n) ? null : n;
}

function contractInfoFromSale(c) {
  const mainCust = (c.salesContractCustomers || []).find((x) => x.main === true) || (c.salesContractCustomers || [])[0] || {};
  const num = c.number || c.contractNumber || c.documentNumber || c.salesContractNumber || "";
  const doc = mainCust.cpf || mainCust.cnpj || mainCust.cpfCnpj || c.customerCpf || c.customerCnpj || "";
  return {
    saleId: c.id,
    contractNumber: num ? String(num) : "",
    outstandingBalance: salePayable(c),
    contractValue: c.totalSellingValue || c.value || null,
    receivableBillId: c.receivableBillId || null,
    customerId: mainCust.id || c.customerId || null,
    customerDoc: String(doc || "").replace(/\D/g, ""),
    customerName: mainCust.name || c.customerName || "",
    situation: c.situation || c.status || ""
  };
}

function rememberContractNames(byName, raw, info) {
  if (!raw) return;
  const n = normName(raw);
  const l = normNameLoose(raw);
  if (n) byName[n] = info;
  if (l) byName[l] = info;
  const c = cleanUnitKey(raw);
  if (c) byName[c] = info;
}

async function fetchContractsForCc(ccId) {
  const byId = {};
  const byName = {};
  const bySaleId = {};
  const byNumber = {};
  let offset = 0;
  let hasMore = true;
  while (hasMore) {
    const data = await siengeFetch(`${SIENGE_API_BASE}/sales-contracts?limit=200&offset=${offset}&enterpriseId=${encodeURIComponent(ccId)}`);
    const results = (data && data.results) || [];
    results.forEach((c) => {
      const info = contractInfoFromSale(c);
      if (c.id != null) bySaleId[String(c.id)] = info;
      if (info.contractNumber) byNumber[String(info.contractNumber)] = info;
      if (info.receivableBillId) byNumber[String(info.receivableBillId)] = info;
      const linked = c.salesContractUnits || c.units || c.salesContractBuildings || [];
      linked.forEach((su) => {
        const uid = su.unitId || su.buildingUnitId || su.id;
        if (uid) byId[String(uid)] = info;
        rememberContractNames(byName, su.name || su.unitName || su.unityName || su.unit, info);
      });
      if (c.unitId) byId[String(c.unitId)] = info;
      rememberContractNames(byName, c.unitName || c.unityName || c.unit, info);
    });
    if (results.length < 200) hasMore = false;
    else offset += results.length;
  }
  return { byId, byName, bySaleId, byNumber };
}

function pickSale(u, maps) {
  if (!u || !maps) return null;
  const clean = cleanUnitKey(u.name, u.enterpriseId);
  return maps.byId[String(u.id)]
    || (u.contractId != null ? maps.bySaleId[String(u.contractId)] : null)
    || (displayContract(u) ? maps.byNumber[displayContract(u)] : null)
    || (u.contractNumber ? maps.byNumber[String(u.contractNumber)] : null)
    || (u.receivableBillId ? maps.byNumber[String(u.receivableBillId)] : null)
    || maps.byName[normName(u.name)]
    || maps.byName[normNameLoose(u.name)]
    || (clean ? maps.byName[clean] : null)
    || null;
}

function applyContractInfo(u, info) {
  if (!info) return u;
  const bal = info.outstandingBalance;
  const num = info.contractNumber ? String(info.contractNumber) : "";
  const nextBal = bal == null ? u.outstandingBalance : Number(bal);
  return {
    ...u,
    contractId: info.saleId || u.contractId,
    contractNumber: num || u.contractNumber || null,
    receivableBillId: info.receivableBillId || u.receivableBillId,
    customerId: info.customerId || u.customerId,
    customerDoc: info.customerDoc || u.customerDoc,
    customerName: info.customerName || u.customerName,
    outstandingBalance: nextBal,
    presentDebitBalance: bal == null ? u.presentDebitBalance : Number(bal),
    contractValue: info.contractValue != null ? Number(info.contractValue) : u.contractValue,
    situation: info.situation || u.situation,
    finAt: new Date().toISOString()
  };
}

async function fetchExtratoCc(ccId, start, end, depth) {
  const url = `${SIENGE_BULK_BASE}/bulk-data/v1/customer-extract-history?startDueDate=${start}&endDueDate=${end}&costCenterId=${encodeURIComponent(ccId)}`
    + "&documentsId=CT&includeRemadeInstallments=false&includeCanceledInstallments=false&includeRevokedInstallments=false&includeRenegotiatedDischarge=false";
  try {
    return extractRows(await siengeFetch(url, 3));
  } catch (e) {
    const msg = String((e && e.message) || e);
    const sy = Number(String(start).slice(0, 4));
    const ey = Number(String(end).slice(0, 4));
    if (!/507/.test(msg) || depth > 6 || !(ey - sy >= 1)) throw e;
    const mid = Math.floor((sy + ey) / 2);
    const left = await fetchExtratoCc(ccId, start, mid + "-12-31", depth + 1);
    const right = await fetchExtratoCc(ccId, (mid + 1) + "-01-01", end, depth + 1);
    return left.concat(right);
  }
}

async function extratoDaObra(ccId) {
  const ano = Number(todayIsoSP().slice(0, 4));
  const fim = (ano + 15) + "-12-31";
  return fetchExtratoCc(ccId, "1996-01-01", fim, 0);
}

function originFromReq(req) {
  if (process.env.WARMUP_BASE_URL) return String(process.env.WARMUP_BASE_URL).replace(/\/$/, "");
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  const proto = (req.headers && (req.headers["x-forwarded-proto"] || "https")) || "https";
  const host = (req.headers && (req.headers["x-forwarded-host"] || req.headers.host)) || "crm-gestao.vercel.app";
  return `${proto}://${host}`;
}

async function continuarBatimento(req, extra) {
  const secret = process.env.CRON_SECRET || process.env.WARMUP_SECRET || "";
  const q = new URLSearchParams({ cont: "1" });
  if (extra && extra.espera) q.set("espera", String(extra.espera));
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    // Resolve quando o próximo envia o cabeçalho. Não aborta depois disso: a passagem segue sozinha.
    await fetch(`${originFromReq(req)}/api/estoque-batimento?${q}`, {
      headers: secret ? { Authorization: `Bearer ${secret}` } : {},
      signal: ctrl.signal
    });
    clearTimeout(timer);
  } catch (e) {
    clearTimeout(timer);
  }
}

function segueSozinho(req) {
  return flag(req, "local") !== "1";
}

function semVazio(value) {
  return JSON.parse(JSON.stringify(value == null ? null : value));
}

/* Pendências do batimento. Nada é descartado em silêncio: o que falhar (cliente no censo, empreendimento na
   conferência, saldo, contratos) entra aqui e o dia só fecha quando a lista zera. Cada item volta a ser tentado
   com espera crescente (2, 4, 8… até 30 min). A corrente segue sozinha; se parar, o cron de retomada continua. */
const PEND_MAX_LISTA = 200;

function pendChave(tipo, id) {
  return String(tipo) + ":" + String(id);
}

function pendMarcar(state, tipo, id, erro) {
  if (!state.pendentes || typeof state.pendentes !== "object") state.pendentes = {};
  const k = pendChave(tipo, id);
  const atual = state.pendentes[k] || { tipo, id: String(id), tentativas: 0, desde: new Date().toISOString() };
  atual.tentativas = (Number(atual.tentativas) || 0) + 1;
  atual.ultimaEm = new Date().toISOString();
  atual.ultimoErro = String((erro && erro.message) || erro || "").slice(0, 200);
  state.pendentes[k] = atual;
}

function pendResolver(state, tipo, id) {
  if (state.pendentes) delete state.pendentes[pendChave(tipo, id)];
}

/** Espera antes de tentar de novo: 2^tentativas minutos, no máximo 30. */
function pendVencida(p, agora) {
  const ultima = Date.parse(p.ultimaEm || "");
  if (!Number.isFinite(ultima)) return true;
  const espera = Math.min(30, 2 ** Math.min(5, Number(p.tentativas) || 1)) * 60000;
  return agora - ultima >= espera;
}

function pendLista(state) {
  return Object.values(state.pendentes || {});
}

/** Todos os títulos do cliente (o Sienge devolve 100 por página; quem tem mais não pode ficar cortado). */
async function fetchAllBills(customerId) {
  const all = [];
  for (let offset = 0; offset < 5000; offset += 100) {
    const res = await siengeFetch(`${SIENGE_API_BASE}/accounts-receivable/receivable-bills?customerId=${encodeURIComponent(customerId)}&limit=100&offset=${offset}`, 3);
    const rows = extractRows(res);
    all.push(...rows);
    if (rows.length < 100) break;
  }
  return { results: all };
}

/** Unidades de um empreendimento no Sienge (só para a situação comercial), 200 por página. */
async function fetchUnitsSituacao(ccId) {
  const all = [];
  for (let offset = 0; offset < 20000; offset += 200) {
    const res = await siengeFetch(`${SIENGE_API_BASE}/units?enterpriseId=${encodeURIComponent(ccId)}&limit=200&offset=${offset}&additionalData=NONE`, 3);
    const rows = extractRows(res);
    all.push(...rows);
    if (rows.length < 200) break;
  }
  return all;
}

async function saveCc(ccId, allUnits) {
  const cc = String(ccId);
  const list = allUnits.filter((u) => String(u.enterpriseId) === cc);
  // Troca as unidades do empreendimento numa chamada (as que sumiram da lista são apagadas no banco).
  await eng().salvarEstoqueCc(cc, semVazio(list));
}

async function saveCaixaPosicao(units, today) {
  const pos = (units || []).filter(isFinanceLike).map((u) => slimCaixaRow(u, today));
  // Foto do dia numa chamada (RPC gravar_caixa_posicao); as datas gravadas saem de listar_datas_caixa_posicao.
  await dados().DadosFinanceiro.gravarCaixaPosicao(today, pos, dados().sb);
  return pos.length;
}

async function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    return res.status(204).end();
  }
  const force = flag(req, "force") === "1" || flag(req, "force") === "true";
  if (!authorized(req)) {
    const querPedido = flag(req, "pedido") === "1";
    // 24/12/2026: o pedido da tela exige o login do Integra (conferido no gateway), além da janela de 4 horas.
    if (!querPedido || !req.integraEmail || !(await pedidoRecente(force))) {
      return res.status(401).json({ error: "unauthorized" });
    }
  }

  if (!force && BATIMENTO_PAUSED) {
    return res.status(200).json({
      skipped: true,
      paused: true,
      reason: "batimento_pausado_cota_api",
      date: todayIsoSP(),
      message: "Batimento automático pausado (BATIMENTO_PAUSED=1)."
    });
  }
  // O batimento do dia só começa às 7h (Brasília): antes disso o Sienge ainda não recebeu as baixas do retorno
  // bancário. Em 26/11/2026 um navegador aberto na virada do dia gravou a fila à 01:01, pediu o batimento e ele fechou
  // às 03:01; o agendamento das 7h encontrou o dia concluído e não refez. Só o "forçar" passa antes da hora.
  const horaSP = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }).format(new Date())) % 24;
  if (!force && horaSP < HORA_INICIO_BATIMENTO) {
    return res.status(200).json({
      skipped: true,
      waiting: "horario",
      date: todayIsoSP(),
      message: `O batimento do dia começa às ${HORA_INICIO_BATIMENTO}h, depois das baixas do retorno bancário.`
    });
  }
  const today = todayIsoSP();
  let started = Date.now();
  const log = [];

  if (!force) {
    let pronta = await filaPronta(today);
    if (!pronta) {
      soltar(res);
      const limite = Date.now() + 20000;
      while (!pronta && Date.now() < limite) {
        await sleep(4000);
        pronta = await filaPronta(today);
      }
      if (!pronta) {
        const espera = Number(flag(req, "espera")) || 0;
        if (espera < 40 && segueSozinho(req)) await continuarBatimento(req, { espera: espera + 1 });
        return terminar(res, 200, {
          done: false,
          waiting: "fila",
          date: today,
          espera,
          message: "A fila de cobrança ainda está fechando. O batimento tenta de novo sozinho até ela fechar."
        });
      }
    }
  }
  started = Date.now();

  try {
    let state = await lerControle(STATE_ID);
    if (!state || state.date !== today) {
      state = { date: today, seen: [], processed: 0, failed: 0, passes: 0, skippedSettled: 0, done: false };
    }
    if (!Array.isArray(state.seen)) state.seen = [];
    if (state.done && !force) {
      return res.status(200).json({
        done: true,
        date: today,
        processed: state.processed,
        skippedSettled: state.skippedSettled,
        message: "Batimento do dia já concluído."
      });
    }
    if (state.done && force) {
      state.done = false;
      state.saldoSeen = [];
      state.saldoFalhas = {};
      state.censoFalhas = {};
      // Forçar refaz a conferência de todos os empreendimentos com o Contas a Receber de agora (antes pulava os já vistos).
      state.obrasVistas = [];
      state.obraFalhas = {};
      state.situacaoSeen = [];
    }
    // Forçar também libera as pendências para nova tentativa na hora, sem esperar o intervalo.
    if (force && state.pendentes) Object.values(state.pendentes).forEach((p) => { p.ultimaEm = null; });
    const continuacao = flag(req, "cont") === "1";
    if (!force && !continuacao && Number(state.passes) > 0) {
      const touched = Date.parse(state.touchedAt || "");
      if (Number.isFinite(touched) && Date.now() - touched < 90000) {
        return res.status(200).json({
          done: false,
          running: true,
          date: today,
          pass: state.passes,
          message: "O batimento deste dia já está em andamento."
        });
      }
    }
    soltar(res);
    state.touchedAt = new Date().toISOString();
    state.passes = (Number(state.passes) || 0) + 1;
    if (!state.obraFalhas || typeof state.obraFalhas !== "object") state.obraFalhas = {};
    if (!state.censoFalhas || typeof state.censoFalhas !== "object") state.censoFalhas = {};
    await gravarControle(STATE_ID, { ...state, done: false });

    let units = await loadUnits();
    // 10/12/2026: foto do antes, para os eventos do SDR (quitação, nova compra, saiu/entrou em atraso).
    let fotoSdr = null;
    try { fotoSdr = require("../../lib/sdr-eventos").fotografar(units); } catch (e) { fotoSdr = null; }
    if (!units.length) {
      return terminar(res, 200, { done: false, date: today, message: "Sem estoque no banco. A posição não foi fechada para o dia poder tentar de novo." });
    }

    // 08/12/2026: situação comercial dos lotes (disponível, vendido, reserva técnica…). Antes o batimento só cuidava da
    // parte financeira e a situação só mudava numa releitura completa da Posição de estoque; lote vendido no Sienge
    // continuava "Disponível" no Integra. Uma vez por dia, por empreendimento, relê as unidades no Sienge e troca só o
    // commercialStock das unidades que já estão no banco (não cria nem apaga unidade; o financeiro fica como está).
    if (!Array.isArray(state.situacaoSeen)) state.situacaoSeen = [];
    const seenSit = new Set(state.situacaoSeen.map(String));
    const ccsSit = [...new Set(units.map((u) => String(u.enterpriseId || "")).filter(Boolean))]
      .filter((id) => !seenSit.has(id))
      .sort((a, b) => Number(a) - Number(b));
    if (ccsSit.length) {
      const byU = new Map(units.map((u) => [String(u.id), u]));
      let trocadas = 0;
      for (const ccId of ccsSit) {
        if (Date.now() - started >= BUDGET_MS) break;
        try {
          const vivos = await fetchUnitsSituacao(ccId);
          let dirty = false;
          vivos.forEach((v) => {
            const u = byU.get(String(v.id));
            const novo = String((v && v.commercialStock) || "").trim().toUpperCase();
            if (!u || !novo || String(u.commercialStock || "").trim().toUpperCase() === novo) return;
            byU.set(String(u.id), { ...u, commercialStock: novo, situacaoAt: today });
            dirty = true;
            trocadas += 1;
          });
          if (dirty) { units = [...byU.values()]; await saveCc(ccId, units); }
          pendResolver(state, "situacao", ccId);
        } catch (e) {
          pendMarcar(state, "situacao", ccId, e);
          log.push(`situação ${ccId}: ${(e && e.message) || e} (volta a ser tentado amanhã ou no forçar)`);
        }
        seenSit.add(String(ccId));
      }
      state.situacaoSeen = [...seenSit];
      state.situacaoTrocadas = (Number(state.situacaoTrocadas) || 0) + trocadas;
      const sitLeft = ccsSit.filter((id) => !seenSit.has(id)).length;
      await gravarControle(STATE_ID, { ...state, done: false });
      if (sitLeft > 0 && state.passes < 800) {
        if (segueSozinho(req)) await continuarBatimento(req);
        return terminar(res, 200, {
          done: false,
          phase: "situacao",
          date: today,
          pass: state.passes,
          situacaoLeft: sitLeft,
          trocadas,
          message: `Atualizando a situação dos lotes no batimento diário. Faltam ${sitLeft} empreendimento(s).`,
          log: log.slice(0, 30)
        });
      }
    }

    if (!Array.isArray(state.contractsSeen)) state.contractsSeen = [];
    const seenCc = new Set(state.contractsSeen.map(String));
    const pendingCc = [...new Set(units.filter(needsContract).map((u) => String(u.enterpriseId || "")).filter(Boolean))]
      .filter((id) => !seenCc.has(id))
      .sort((a, b) => Number(a) - Number(b));
    if (pendingCc.length) {
      const byUnit = new Map(units.map((u) => [String(u.id), u]));
      let crossed = 0;
      for (const ccId of pendingCc) {
        if (Date.now() - started >= BUDGET_MS) break;
        try {
          const maps = await fetchContractsForCc(ccId);
          let dirty = false;
          units.forEach((u) => {
            if (String(u.enterpriseId) !== String(ccId) || isSettledUnit(u)) return;
            const info = pickSale(u, maps);
            if (!info) return;
            byUnit.set(String(u.id), applyContractInfo(u, info));
            dirty = true;
          });
          units = [...byUnit.values()];
          if (dirty) await saveCc(ccId, units);
          pendResolver(state, "contratos", ccId);
        } catch (e) {
          pendMarcar(state, "contratos", ccId, e);
          log.push(`contratos ${ccId}: ${(e && e.message) || e} (fica pendente e volta a ser tentado)`);
        }
        seenCc.add(String(ccId));
        crossed += 1;
      }
      state.contractsSeen = [...seenCc];
      const contractsLeft = pendingCc.filter((id) => !seenCc.has(id)).length;
      state.contractsLeft = contractsLeft;
      await gravarControle(STATE_ID, { ...state, done: false });
      if (contractsLeft > 0 && state.passes < 800) {
        if (segueSozinho(req)) await continuarBatimento(req);
        return terminar(res, 200, {
          done: false,
          phase: "contratos",
          date: today,
          pass: state.passes,
          crossed,
          contractsLeft,
          message: `Cruzamento de contratos no batimento diário. Faltam ${contractsLeft} empreendimento(s).`,
          log: log.slice(0, 30)
        });
      }
    }

    const { bills: filaBills, paidMap } = await loadFilaAndPaidMap(today);
    const plan = planBatimentoWork(units, paidMap, filaBills, { deltaDays: DELTA_DAYS });
    const seen = new Set(state.seen.map(String));
    const sortIds = (ids) => ids.map(String).filter((id) => !seen.has(id))
      .sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
    const censusQueue = sortIds(plan.censusIds);
    const mode = censusQueue.length ? "census" : "daily";
    state.mode = mode;

    const byId = new Map(units.map((u) => [String(u.id), u]));
    const dirtyCc = new Set();
    let stamped = 0;
    if (mode === "census") plan.stampUnitIds.forEach((id) => {
      const u = byId.get(String(id));
      if (!u) return;
      const ov = filaOverdueForUnit(u, plan.filaIdx);
      if (u.relFin === "inadimplente" && Math.abs((Number(u.kpiVencidas) || 0) - ov) < 0.01) return;
      const next = stampInadimplenteFromFila(u, ov);
      byId.set(String(u.id), next);
      stamped += 1;
      if (u.enterpriseId) dirtyCc.add(String(u.enterpriseId));
    });

    const settledN = units.filter((u) => isFinanceUnit(u) && isSettledUnit(u)).length;
    state.skippedSettled = settledN;
    state.stamped = stamped;

    const persistSnapshot = async (nextUnits, done) => {
      await Promise.all([...dirtyCc].map((cc) => saveCc(cc, nextUnits)));
      await gravarControle(STATE_ID, { ...state, done: !!done });
      await gravarControle("_meta", {
        batimentoAt: new Date().toISOString(),
        batimentoDate: today,
        batimentoDone: !!done,
        batimentoMode: mode,
        censusLeft: state.censusLeft || 0,
        obrasLeft: state.obrasLeft || 0,
        unitsSavedDate: done ? today : (state.unitsSavedDate || null),
        snapshotAt: new Date().toISOString(),
        // Sinal único de "fechado": a Central de e-mail (adimplentes/quitados) e a tela de estoque leem este campo.
        batimentoFechado: !!done,
        fechadoEm: done ? new Date().toISOString() : null,
        pendentesN: pendLista(state).length,
        pendentes: pendLista(state).slice(0, PEND_MAX_LISTA).map((p) => ({
          tipo: p.tipo, id: p.id, tentativas: p.tentativas, ultimoErro: p.ultimoErro, ultimaEm: p.ultimaEm
        }))
      }, true);
      if (!done && state.passes % 20 !== 0) return null;
      return saveCaixaPosicao(nextUnits, today);
    };

    const pendingByCust = new Map();
    units.forEach((u) => {
      if (!isFinanceUnit(u) || !u.customerId || isSettledUnit(u)) return;
      const cid = String(u.customerId);
      if (!pendingByCust.has(cid)) pendingByCust.set(cid, []);
      pendingByCust.get(cid).push(u);
    });

    const fetchCustomer = async (customerId) => {
      const mine = pendingByCust.get(String(customerId)) || [];
      if (!mine.length) return;
      const [billsRes, stmtRes] = await Promise.all([
        fetchAllBills(customerId),
        siengeFetch(`${SIENGE_API_BASE}/customer-financial-statements?customerId=${encodeURIComponent(customerId)}&includeSubJudice=true&includeRemadeInstallments=N&includeRenegotiation=N`, 3)
      ]);
      const classified = classifyCustomerUnits(mine, extractRows(billsRes), flattenStatements(stmtRes), { includeSettled: true, censusAt: today });
      classified.forEach((u) => {
        byId.set(String(u.id), u);
        if (u.enterpriseId) dirtyCc.add(String(u.enterpriseId));
      });
    };

    const fetchSaldo = async (customerId) => {
      const mine = [...byId.values()].filter((u) => String(u.customerId) === String(customerId) && needsSaldo(u));
      if (!mine.length) return;
      const [billsRes, stmtRes] = await Promise.all([
        fetchAllBills(customerId),
        siengeFetch(`${SIENGE_API_BASE}/customer-financial-statements?customerId=${encodeURIComponent(customerId)}&includeSubJudice=true&includeRemadeInstallments=N&includeRenegotiation=N`, 3)
      ]);
      const classified = classifyCustomerUnits(mine, extractRows(billsRes), flattenStatements(stmtRes), { includeSettled: true, censusAt: today });
      classified.forEach((u) => {
        byId.set(String(u.id), u);
        if (u.enterpriseId) dirtyCc.add(String(u.enterpriseId));
      });
    };

    let i = 0;
    let processed = Number(state.processed) || 0;
    let failed = Number(state.failed) || 0;
    let obrasFeitas = 0;
    // Conferência completa (a mesma do botão da tela). Se não carregar, segue com a conferência simples de antes.
    let conferencia = null;
    try {
      // A lista de empreendimentos é a da tela: inclui centros sem unidade (títulos sem unidade aparecem no relatório).
      let centros = [];
      try {
        centros = await loadCostCenters(today);
      } catch (e) {
        log.push(`centros de custo indisponíveis: ${(e && e.message) || e}`);
      }
      // A Fila do dia leva os juros e a multa no cálculo do relatório Contas a Receber do Sienge.
      conferencia = criarConferencia({ units, enterprises: centros, siengeFetch: siengeFetchPath, filaBills });
    } catch (e) {
      log.push(`conferência completa indisponível, usando a simples: ${(e && e.message) || e}`);
    }
    const obrasAtivas = conferencia
      ? conferencia.ids().map(String)
      : [...new Set(units
        .filter((u) => isFinanceUnit(u) && !isSettledUnit(u))
        .map((u) => String(u.enterpriseId || ""))
        .filter(Boolean))].sort((a, b) => Number(a) - Number(b));
    if (!Array.isArray(state.obrasVistas)) state.obrasVistas = [];
    const obrasVistas = new Set(state.obrasVistas.map(String));
    let geral = null;
    // Quitados: em todo dia de semana são pulados (não mudam); no domingo a conferência passa por eles também.
    const pularQuitados = new Date(today + "T12:00:00Z").getUTCDay() !== 0;

    /** Confere um empreendimento. Erro sobe para quem chamou (vira pendência). Resultado vazio também é erro. */
    const conferirObra = async (ccId) => {
      if (conferencia) {
        if (!geral) {
          geral = await loadConferenciaGeral(today);
          conferencia.setUnits([...byId.values()]);
        }
        const linha = await conferencia.conferir(ccId, { pularQuitados });
        if (!linha) throw new Error("a conferência não devolveu resultado");
        let n = 0;
        conferencia.units().forEach((u) => {
          if (!u || u.id == null || String(u.enterpriseId) !== String(ccId)) return;
          byId.set(String(u.id), u);
          n += 1;
        });
        geral.ccs = geral.ccs.filter((c) => String(c.ccId) !== String(ccId)).concat([linha]);
        geral.falhas = geral.falhas.filter((id) => String(id) !== String(ccId));
        log.push(`obra ${ccId}: conferida (${n} unidades, ${linha.semTitulo} sem título, ${linha.semUnidade.n} título(s) sem unidade, ${linha.reabertos} reaberta(s))`);
        processed += n;
      } else {
        const rows = await extratoDaObra(ccId);
        const aplicado = aplicarExtratoObra([...byId.values()], rows, ccId);
        aplicado.units.forEach((u) => {
          if (u && u.id != null) byId.set(String(u.id), u);
        });
        processed += aplicado.atualizadas;
        log.push(`obra ${ccId}: ${aplicado.atualizadas} contratos, ${aplicado.semExtrato} sem título no extrato`);
      }
      dirtyCc.add(String(ccId));
      obrasFeitas += 1;
      pendResolver(state, "obra", ccId);
    };

    if (censusQueue.length) {
      while (i < censusQueue.length && Date.now() - started < BUDGET_MS) {
        const batch = censusQueue.slice(i, i + CONCURRENCY);
        i += batch.length;
        const results = await Promise.allSettled(batch.map((cid) => fetchCustomer(cid)));
        results.forEach((r, k) => {
          const cid = String(batch[k]);
          if (r.status === "fulfilled") {
            seen.add(cid);
            delete state.censoFalhas[cid];
            pendResolver(state, "censo", cid);
            processed += 1;
          } else {
            // Cliente que falhou (ex.: 429 do Sienge) volta na próxima passada. Depois de 3 falhas sai da fila do censo
            // para o restante andar, mas fica nas pendências: o dia não fecha sem ele.
            failed += 1;
            const nFail = (Number(state.censoFalhas[cid]) || 0) + 1;
            state.censoFalhas[cid] = nFail;
            if (nFail >= 3) {
              seen.add(cid);
              pendMarcar(state, "censo", cid, r.reason);
            }
            log.push(`cliente ${cid}: ${(r.reason && r.reason.message) || r.reason}`);
          }
        });
      }
    } else {
      const pendentes = obrasAtivas.filter((id) => !obrasVistas.has(id));
      if (conferencia && pendentes.length) {
        geral = await loadConferenciaGeral(today);
        conferencia.setUnits([...byId.values()]);
      }
      for (const ccId of pendentes) {
        // Um empreendimento grande leva até ~20s. Só começa outro se ainda couber antes dos 60s da Vercel.
        if (Date.now() - started >= (conferencia ? CONF_START_MS : BUDGET_MS)) break;
        try {
          await conferirObra(ccId);
          obrasVistas.add(String(ccId));
          delete state.obraFalhas[String(ccId)];
        } catch (e) {
          failed += 1;
          const nFail = (Number(state.obraFalhas[String(ccId)]) || 0) + 1;
          state.obraFalhas[String(ccId)] = nFail;
          log.push(`obra ${ccId}: ${(e && e.message) || e}`);
          if (nFail >= 2) {
            obrasVistas.add(String(ccId));
            if (geral && !geral.falhas.includes(String(ccId))) geral.falhas.push(String(ccId));
            pendMarcar(state, "obra", ccId, e);
            log.push(`obra ${ccId}: depois de ${nFail} falhas fica nas pendências (o restante segue; o dia só fecha quando ela passar)`);
          }
        }
      }
    }

    state.seen = [...seen];
    state.obrasVistas = [...obrasVistas];
    state.processed = processed;
    state.failed = failed;
    const restCensus = plan.censusIds.map(String).filter((id) => !seen.has(id)).length;
    const restObras = obrasAtivas.filter((id) => !obrasVistas.has(id)).length;
    state.censusLeft = restCensus;
    state.fichaLeft = restObras;
    state.obrasLeft = restObras;
    if (geral) {
      geral.at = new Date().toISOString();
      geral.rodando = restObras > 0;
      geral.interrompido = false;
      try {
        await saveConferenciaGeral(geral);
      } catch (e) {
        log.push(`relatório da conferência não gravou: ${(e && e.message) || e}`);
      }
    }

    if (!Array.isArray(state.saldoSeen)) state.saldoSeen = [];
    if (!state.saldoFalhas || typeof state.saldoFalhas !== "object") state.saldoFalhas = {};
    const saldoSeen = new Set(state.saldoSeen.map(String));
    let saldoLeft = 0;
    if (restCensus === 0 && restObras === 0) {
      const filaSaldo = [];
      const ja = new Set();
      byId.forEach((u) => {
        if (!needsSaldo(u)) return;
        const cid = String(u.customerId);
        if (saldoSeen.has(cid) || ja.has(cid)) return;
        ja.add(cid);
        filaSaldo.push(cid);
      });
      let s = 0;
      while (s < filaSaldo.length && Date.now() - started < BUDGET_MS) {
        const batch = filaSaldo.slice(s, s + CONCURRENCY);
        s += batch.length;
        const results = await Promise.allSettled(batch.map((cid) => fetchSaldo(cid)));
        results.forEach((r, k) => {
          const cid = String(batch[k]);
          if (r.status === "fulfilled") {
            saldoSeen.add(cid);
            delete state.saldoFalhas[cid];
            pendResolver(state, "saldo", cid);
            processed += 1;
          } else {
            failed += 1;
            const nFail = (Number(state.saldoFalhas[cid]) || 0) + 1;
            state.saldoFalhas[cid] = nFail;
            if (nFail >= 2) {
              saldoSeen.add(cid);
              pendMarcar(state, "saldo", cid, r.reason);
            }
            log.push(`saldo ${cid}: ${(r.reason && r.reason.message) || r.reason}`);
          }
        });
      }
      state.saldoSeen = [...saldoSeen];
      saldoLeft = filaSaldo.filter((id) => !saldoSeen.has(String(id))).length;
    }
    state.saldoLeft = saldoLeft;

    // Nova tentativa das pendências (só depois das filas normais, e só as que já passaram da espera).
    let pendAguardando = 0;
    if (restCensus === 0 && restObras === 0 && saldoLeft === 0) {
      const agora = Date.now();
      for (const p of pendLista(state)) {
        if (Date.now() - started >= CONF_START_MS) break;
        if (!pendVencida(p, agora)) { pendAguardando += 1; continue; }
        try {
          if (p.tipo === "obra") {
            await conferirObra(p.id);
          } else if (p.tipo === "contratos") {
            const maps = await fetchContractsForCc(p.id);
            byId.forEach((u, key) => {
              if (String(u.enterpriseId) !== String(p.id) || isSettledUnit(u)) return;
              const info = pickSale(u, maps);
              if (info) byId.set(key, applyContractInfo(u, info));
            });
            dirtyCc.add(String(p.id));
            pendResolver(state, "contratos", p.id);
          } else if (p.tipo === "situacao") {
            const vivos = await fetchUnitsSituacao(p.id);
            vivos.forEach((v) => {
              const u = byId.get(String(v.id));
              const novo = String((v && v.commercialStock) || "").trim().toUpperCase();
              if (u && novo && String(u.commercialStock || "").trim().toUpperCase() !== novo) byId.set(String(u.id), { ...u, commercialStock: novo, situacaoAt: today });
            });
            dirtyCc.add(String(p.id));
            pendResolver(state, "situacao", p.id);
          } else if (p.tipo === "censo") {
            await fetchCustomer(p.id);
            pendResolver(state, "censo", p.id);
          } else if (p.tipo === "saldo") {
            await fetchSaldo(p.id);
            pendResolver(state, "saldo", p.id);
          } else {
            pendResolver(state, p.tipo, p.id);
          }
          log.push(`pendência ${p.tipo} ${p.id}: resolvida na tentativa ${Number(p.tentativas) + 1}`);
        } catch (e) {
          failed += 1;
          pendMarcar(state, p.tipo, p.id, e);
          log.push(`pendência ${p.tipo} ${p.id}: falhou de novo (${(e && e.message) || e})`);
        }
      }
      if (geral) {
        try { await saveConferenciaGeral(geral); } catch (e) { /* o relatório volta a ser gravado na próxima passada */ }
      }
    }
    const pendRestantes = pendLista(state);
    state.pendentesN = pendRestantes.length;
    // O dia só fecha sem nada para trás: filas vazias, nenhuma pendência e nenhuma obra com falha na conferência.
    state.done = restCensus === 0 && restObras === 0 && saldoLeft === 0 && pendRestantes.length === 0
      && !(geral && geral.falhas && geral.falhas.length);
    state.obrasPuladas = pendRestantes.filter((p) => p.tipo === "obra").map((p) => String(p.id));
    const nextUnits = [...byId.values()];
    const n = await persistSnapshot(nextUnits, state.done);
    await gravarEventosSdr(fotoSdr, nextUnits, today);

    // Só com pendências esperando a vez (nada vencido), não encadeia na hora: o cron de retomada volta em até 30 min.
    const soEsperando = restCensus === 0 && restObras === 0 && saldoLeft === 0 && pendRestantes.length > 0
      && pendRestantes.every((p) => !pendVencida(p, Date.now()));
    if (!state.done && !soEsperando && state.passes < 800 && segueSozinho(req)) await continuarBatimento(req);
    return terminar(res, 200, {
      done: !!state.done,
      date: today,
      mode,
      pass: state.passes,
      processedThisPass: censusQueue.length ? i : obrasFeitas,
      processed,
      failed,
      skippedSettled: settledN,
      stamped,
      censusLeft: restCensus,
      fichaLeft: restObras,
      obrasLeft: restObras,
      saldoLeft,
      pendentes: pendRestantes.length,
      pendentesAguardando: pendAguardando,
      dirtyCc: dirtyCc.size,
      caixaPosicao: n,
      message: state.done
        ? "Batimento do dia concluído. Contratos ativos conferidos pelo extrato do empreendimento."
        : (restCensus
          ? `Faltam ${restCensus} cliente(s) no censo.`
          : (restObras
            ? `Faltam ${restObras} empreendimento(s) na conferência de vencido e a vencer.`
            : (saldoLeft
              ? `Faltam ${saldoLeft} cliente(s) ainda sem saldo.`
              : `${pendRestantes.length} pendência(s) aguardando nova tentativa. O dia só fecha quando todas passarem.`))),
      log: log.slice(0, 30)
    });
  } catch (error) {
    console.error("[estoque-batimento]", error);
    const espera = Number(flag(req, "espera")) || 0;
    if (espera < 8 && segueSozinho(req)) await continuarBatimento(req, { espera: espera + 1 });
    return terminar(res, 500, { error: error.message, log });
  }
}

function chamarLocal(query) {
  return new Promise((resolve) => {
    const qs = Object.keys(query).map((k) => k + "=" + encodeURIComponent(query[k])).join("&");
    const req = { method: "GET", headers: {}, query, url: "/api/estoque-batimento?" + qs };
    const res = {
      status() { return this; },
      setHeader() {},
      json(body) { resolve(body); },
      end() { resolve({ ended: true }); }
    };
    Promise.resolve(handler(req, res)).catch((e) => resolve({ error: String((e && e.message) || e) }));
  });
}

/** Roda o batimento neste processo, uma passada atrás da outra, até fechar o dia. */
async function runDaily(maxPasses) {
  const limit = maxPasses || 80;
  const logs = [];
  for (let n = 0; n < limit; n++) {
    const body = await chamarLocal({
      local: "1",
      cont: n ? "1" : "0",
      force: n === 0 && process.env.ESTOQUE_FORCE === "1" ? "1" : "0"
    });
    logs.push(body);
    console.log("[estoque-batimento]", JSON.stringify({
      pass: n + 1,
      done: body && body.done,
      phase: body && body.phase,
      mode: body && body.mode,
      message: body && body.message,
      censusLeft: body && body.censusLeft,
      fichaLeft: body && body.fichaLeft,
      waiting: body && body.waiting,
      error: body && body.error
    }));
    if (!body || body.done || body.waiting || body.skipped || body.running || body.error) break;
  }
  return logs;
}

handler.runDaily = runDaily;
/** Só leitura, para conferir a conferência completa fora da Vercel. */
handler.interno = { siengeFetchPath, loadCostCenters, loadUnits };
module.exports = handler;
