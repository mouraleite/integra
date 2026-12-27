const { dados, tabela, checar } = require("../../lib/dados-servidor");
const { todayIsoSP } = require("../../lib/br-calendar");

const SIENGE_DOMAIN = "mouraleite";
// Usuário e senha da API do Sienge ficam nas variáveis da Vercel, nunca no código.
const SIENGE_USER = process.env.SIENGE_API_USER || "";
const SIENGE_PASS = process.env.SIENGE_API_PASSWORD || "";
const SIENGE_AUTH = "Basic " + Buffer.from(`${SIENGE_USER}:${SIENGE_PASS}`).toString("base64");
const SIENGE_API_BASE = `https://api.sienge.com.br/${SIENGE_DOMAIN}/public/api/v1`;

const COL = "sienge_creditors";
const STATE_COL = "sienge_sync_state";
const STATE_ID = "creditors";
const PAGE = 200;
const BUDGET_MS = 45000;
const LOCK_MS = 90000;

function flag(req, key) {
  const from = req.query && req.query[key];
  if (from != null && String(from) !== "") return String(Array.isArray(from) ? from[0] : from);
  const raw = String((req && req.url) || "");
  const m = raw.match(new RegExp("[?&]" + key + "=([^&]*)"));
  return m ? decodeURIComponent(m[1]) : "";
}

function authorized(req) {
  const secret = process.env.CRON_SECRET || process.env.WARMUP_SECRET;
  if (!secret) return false; // 24/12/2026: sem a senha configurada, recusa (antes liberava).
  const auth = String((req.headers && req.headers.authorization) || "");
  const q = flag(req, "secret") || flag(req, "token");
  return auth === `Bearer ${secret}` || q === secret;
}

function originFromReq(req) {
  if (process.env.WARMUP_BASE_URL) return process.env.WARMUP_BASE_URL.replace(/\/$/, "");
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  const proto = (req.headers && (req.headers["x-forwarded-proto"] || "https")) || "https";
  const host = (req.headers && (req.headers["x-forwarded-host"] || req.headers.host)) || "crm-gestao.vercel.app";
  return `${proto}://${host}`;
}

function novoLock() {
  return String(Date.now()) + "-" + Math.random().toString(36).slice(2, 8);
}

function json(res, status, body) {
  res.status(status).json(body);
}

// 27/12/2026: às 7h (pico das rotinas) uma página lenta do Sienge, somada às novas tentativas, passava dos 60 s da
// Vercel e a sincronização do dia morria no meio. Agora cada consulta respeita um prazo ("ate"): sem tempo, desiste
// com erro marcado (prazo) e a rodada para onde está; a continuação (?cont=1) segue do mesmo offset.
function erroPrazo() { const e = new Error("Sem tempo nesta rodada"); e.prazo = true; return e; }
async function siengeGet(path, ate) {
  let last;
  for (let i = 0; i < 4; i++) {
    const resta = ate ? ate - Date.now() : 30000;
    if (resta < 3000) throw erroPrazo();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), Math.min(25000, resta - 1000));
    try {
      const res = await fetch(SIENGE_API_BASE + path, {
        headers: { Authorization: SIENGE_AUTH, Accept: "application/json" },
        signal: ctrl.signal
      });
      if (res.status === 429 || res.status >= 500) {
        last = new Error(`Sienge ${res.status}`);
        const espera = Math.min(3000 * 2 ** i, 12000);
        if (ate && Date.now() + espera > ate - 3000) throw erroPrazo();
        await new Promise((r) => setTimeout(r, espera));
        continue;
      }
      if (!res.ok) throw new Error(`Sienge ${res.status}: ${await res.text()}`);
      return await res.json();
    } catch (e) {
      if (e && e.prazo) throw e;
      last = e;
      if (ate && Date.now() + 1000 * (i + 1) > ate - 3000) throw erroPrazo();
      if (i < 3) await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
    } finally {
      clearTimeout(timer);
    }
  }
  throw last;
}

// Estado da sincronização: linha "creditors" de sienge_sync_state (só servidor).
async function loadState() {
  const o = await tabela(STATE_COL).obter(STATE_ID);
  if (!o) return null;
  delete o.id;
  return o;
}

async function saveState(state) {
  await tabela(STATE_COL).gravar(STATE_ID, state);
}

async function gravarPagina(rows, today) {
  const t = tabela(COL);
  const linhas = [];
  rows.forEach((row) => {
    if (!row || row.id == null || row.id === "") return;
    linhas.push(t.paraLinha(Object.assign({}, row, { _batimentoDate: today }), String(row.id)));
  });
  if (linhas.length) checar(await dados().sb.from(COL).upsert(linhas, { onConflict: "id" }));
  return linhas.length;
}

// Remove os credores que não vieram do Sienge hoje (batimento_date diferente de hoje ou vazio).
async function limparForaDoDia(today) {
  const r = await dados().sb.from(COL).delete({ count: "exact" })
    .or("batimento_date.is.null,batimento_date.neq." + today);
  checar(r);
  return r.count || 0;
}

async function avancar(state, today, started) {
  if (state.phase !== "limpar") {
    while (Date.now() - started < BUDGET_MS) {
      let data;
      try {
        data = await siengeGet(`/creditors?limit=${PAGE}&offset=${state.offset || 0}`, started + BUDGET_MS + 7000);
      } catch (e) {
        if (e && e.prazo) break; // a continuação segue do mesmo offset
        throw e;
      }
      const rows = data.results || [];
      const total = data.resultSetMetadata && data.resultSetMetadata.count != null
        ? Number(data.resultSetMetadata.count)
        : (state.offset || 0) + rows.length;
      state.total = total;
      if (!rows.length) {
        state.phase = "limpar";
        state.done = true;
        state.running = false;
        state.finishedAt = new Date().toISOString();
        state.updatedAt = state.finishedAt;
        await saveState(state);
        break;
      }
      const gravados = await gravarPagina(rows, today);
      state.gravados = (Number(state.gravados) || 0) + gravados;
      state.offset = (Number(state.offset) || 0) + rows.length;
      state.updatedAt = new Date().toISOString();
      if (state.offset >= total) {
        state.phase = "limpar";
        state.done = true;
        state.running = false;
        state.finishedAt = new Date().toISOString();
        state.updatedAt = state.finishedAt;
      }
      await saveState(state);
      if (state.done) break;
    }
  }
  if (state.done && state.phase === "limpar" && state.removidos == null && Date.now() - started < BUDGET_MS - 8000) {
    try {
      state.removidos = await limparForaDoDia(today);
      state.updatedAt = new Date().toISOString();
      await saveState(state);
    } catch (e) {
      state.erro = String((e && e.message) || e);
      await saveState(state);
    }
  }
  return state;
}

async function continuar(req, lock) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    await fetch(`${originFromReq(req)}/api/sync-creditors?cont=1&lock=${encodeURIComponent(lock)}`, {
      headers: { Authorization: (req.headers && req.headers.authorization) || "" },
      signal: ctrl.signal
    });
  } catch (e) {
  } finally {
    clearTimeout(timer);
  }
}

async function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    return res.status(204).end();
  }
  if (!authorized(req)) return json(res, 401, { error: "unauthorized" });

  const today = todayIsoSP();
  const cont = flag(req, "cont") === "1";
  const lockPedido = flag(req, "lock");
  let state = await loadState();

  if (state && state.date === today && state.done) {
    return json(res, 200, {
      done: true,
      date: today,
      total: state.total || 0,
      gravados: state.gravados || 0,
      message: "Batimento de credores do dia já concluído."
    });
  }

  const updated = Date.parse((state && state.updatedAt) || "");
  const fresh = !!(state && state.running && state.date === today && Number.isFinite(updated) && Date.now() - updated < LOCK_MS);
  if (cont) {
    if (!state || state.date !== today || state.lock !== lockPedido) {
      return json(res, 200, { done: false, skipped: true, message: "Continuação antiga do batimento de credores." });
    }
  } else if (fresh) {
    return json(res, 200, { done: false, skipped: true, message: "Batimento de credores já está em andamento." });
  }

  if (!state || state.date !== today) {
    state = {
      date: today,
      offset: 0,
      total: 0,
      gravados: 0,
      removidos: 0,
      phase: "copiar",
      done: false
    };
  }
  state.lock = cont ? state.lock : novoLock();
  state.running = true;
  state.erro = "";
  state.updatedAt = new Date().toISOString();
  await saveState(state);

  try {
    state = await avancar(state, today, Date.now());
  } catch (e) {
    state.running = false;
    state.erro = String((e && e.message) || e);
    state.updatedAt = new Date().toISOString();
    await saveState(state);
    return json(res, 500, { error: state.erro, offset: state.offset || 0, total: state.total || 0 });
  }

  if (!state.done) await continuar(req, state.lock);
  return json(res, 200, {
    done: !!state.done,
    date: today,
    offset: state.offset || 0,
    total: state.total || 0,
    gravados: state.gravados || 0,
    removidos: state.removidos || 0,
    phase: state.phase || "",
    lock: state.done ? "" : (state.lock || "")
  });
}

module.exports = handler;
