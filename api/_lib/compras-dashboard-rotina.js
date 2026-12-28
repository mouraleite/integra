/**
 * 14/12/2026 (Z90): Compras › Dashboard — batimento diário das notas no servidor (cron às 7h).
 * Faz o que a tela fazia a cada abertura (js/compras/compras-dashboard.js › load): busca no Sienge (bulk outcome,
 * selectionType=I) os meses ainda não cobertos e os últimos 90 dias, e grava o histórico em configuracoes
 * "compras_dashboard_cache_v2/<AAAA-MM>" no mesmo formato compacto (a tela e o app de gestão leem igual).
 * Em partes de ~35 s, com retomada: estado em "compras_dashboard_rotina/estado" e as linhas novas numa área
 * temporária ("compras_dashboard_rotina/novo_<AAAA-MM>") que só substitui os meses no fim, para uma rotina pela
 * metade nunca deixar mês faltando linha. Cada chamada chama a próxima; os crons de 7h20 a 8h30 são a rede de
 * segurança (retomam do ponto em que parou; com o dia concluído, saem na hora). Fatia que falha 3 vezes para a
 * rotina e avisa o ADMINISTRADOR PRINCIPAL. Credenciais do Sienge só nas variáveis da Vercel.
 * 18/12/2026: depois disso, grava os meses por DATA DE PAGAMENTO (selectionType=P) em "compras_pagas_cache_v1/<AAAA-MM>"
 * (PMP = parcelas pagas no mês, da emissão até o pagamento): o mês atual e o anterior todo dia; os outros dos
 * últimos 7 meses só quando faltam.
 */
const { supabaseAdmin } = require("../../lib/supabase-admin");
const { todayIsoSP } = require("../../lib/br-calendar");
const I = require("../../js/compras/compras-indicadores.js");

const CACHE = "compras_dashboard_cache_v2";
const CACHE_PAGAS = "compras_pagas_cache_v1";
const PREF = "compras_dashboard_rotina/";
const K_ESTADO = PREF + "estado";
const LOOKBACK = 400;
const FATIA = 90;
const ORCAMENTO_MS = 35000;
const TEMPO_FETCH_MS = 25000;
const MAX_TENTATIVAS = 3;
const BULK = "https://api.sienge.com.br/mouraleite/public/api/bulk-data/v1/outcome";

const addDays = (iso, n) => { const d = new Date(String(iso).slice(0, 10) + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const shiftMonth = (iso, delta) => { const d = new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1 + delta, 1)); return d.toISOString().slice(0, 10); };
const isoDate = (v) => { const s = String(v == null ? "" : v).trim().slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ""; };

/* Mesmas regras de compras-dashboard.js (corte, compactar, expandir). */
function corte(today) {
  const apiFrom = addDays(today, -89);
  return { today, apiFrom, histEnd: addDays(apiFrom, -1), anoIni: (Number(today.slice(0, 4)) - 1) + "-01-01" };
}
function compactar(row) {
  return [row.id, row.parcela || "", row.doc || "", row.docNome || "", row.issue || "", row.registered || "", row.due || "", Number(row.amount) || 0,
    (row.depts || []).map((d) => (d.id || "") + "\t" + (d.name || "")).join("\n"), row.credor || "", row.pago1 || "", row.saldo == null ? null : row.saldo, row.numero || ""];
}
function expandir(a) {
  if (!Array.isArray(a) || a[0] == null) return null;
  const depts = String(a[8] || "").split("\n").filter(Boolean).map((s) => { const t = s.split("\t"); return { id: t[0] || "", name: t[1] || "" }; });
  return { id: String(a[0]), parcela: String(a[1] || ""), doc: String(a[2] || ""), docNome: String(a[3] || ""), issue: isoDate(a[4]), registered: isoDate(a[5]),
    due: isoDate(a[6]), amount: Number(a[7]) || 0, depts, credor: String(a[9] || ""), pago1: isoDate(a[10]), saldo: a[11] == null ? null : Number(a[11]), numero: String(a[12] || "") };
}
const lerLinhas = (doc) => { let cru = []; try { cru = JSON.parse((doc && doc.payload) || "[]"); } catch (e) { cru = []; } return (Array.isArray(cru) ? cru : []).map(expandir).filter((r) => r && r.registered); };
const docMes = (mes, rows) => ({ mes, em: new Date().toISOString(), n: rows.length, partes: 0, payload: JSON.stringify(rows.map(compactar)) });

/* Fatias de 90 dias (pela emissão) de [ini, fim]. */
function fatiasDe(ini, fim) {
  const out = [];
  for (let c = ini; c <= fim; c = addDays(c, FATIA)) { const ate = addDays(c, FATIA - 1); out.push([c, ate > fim ? fim : ate]); }
  return out;
}
/* Meses (AAAA-MM) de a até b. */
function mesesEntre(a, b) {
  const out = [];
  for (let m = a.slice(0, 7); m <= b.slice(0, 7); m = shiftMonth(m + "-01", 1).slice(0, 7)) out.push(m);
  return out;
}

/** Plano do dia a partir do que já está coberto (mesma conta do load() da tela, numa busca só).
 *  14/12/2026 (Z93): o período começa em 1º de janeiro do ano anterior. Se o 1º mês salvo (inicio) é depois
 *  disso, busca tudo desde o início do período (preenche os meses que faltam para trás). */
function planoDoDia(today, cobertoAte, inicio) {
  const c = corte(today);
  const coberto = isoDate(cobertoAte);
  const falta = !inicio || String(inicio).slice(0, 7) > c.anoIni.slice(0, 7);
  const desde = falta ? c.anoIni : !coberto || coberto < c.histEnd ? (coberto && coberto >= c.anoIni ? addDays(coberto, 1) : c.anoIni) : c.apiFrom;
  return { desde, ate: today, fatias: fatiasDe(addDays(desde, -LOOKBACK), today) };
}

/* ---------- configuracoes ---------- */
function db(o) { return (o && o.db) || supabaseAdmin(); }
async function ler(D, chave) {
  const r = await D.from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  let v = r.data ? r.data.valor : null;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
  return v && typeof v === "object" ? v : null;
}
async function gravar(D, valores) {
  const r = await D.rpc("gravar_configuracoes", { p_valores: valores });
  if (r.error) throw new Error(r.error.message);
}

/* Menor AAAA-MM salvo (dados antigos, sem _meta.inicio). */
async function primeiroMes(D) {
  const r = await D.from("configuracoes").select("chave").like("chave", CACHE + "/2%").order("chave", { ascending: true }).limit(1);
  if (r.error) throw new Error(r.error.message);
  const k = r.data && r.data[0] ? String(r.data[0].chave).slice(CACHE.length + 1, CACHE.length + 8) : "";
  return /^\d{4}-\d{2}$/.test(k) ? k : "";
}

/* ---------- Sienge ---------- */
async function fetchOutcome(ini, fim, o, nivel, tipo) {
  nivel = nivel || 0;
  tipo = tipo === "P" ? "P" : "I";
  const f = (o && o.fetch) || fetch;
  const url = BULK + "?startDate=" + ini + "&endDate=" + fim + "&selectionType=" + tipo + "&correctionIndexerId=0&correctionDate=2023-01-01&withAuthorizations=false";
  const auth = "Basic " + Buffer.from((process.env.SIENGE_API_USER || "") + ":" + (process.env.SIENGE_API_PASSWORD || "")).toString("base64");
  let status = 0, payload = null;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), (o && o.tempoFetch) || TEMPO_FETCH_MS);
  try {
    const r = await f(url, { headers: { Authorization: auth, Accept: "application/json" }, signal: ctrl.signal });
    status = r.status;
    if (r.ok) { const txt = await r.text(); payload = txt ? JSON.parse(txt) : {}; }
  } catch (e) { status = 504; } finally { clearTimeout(t); }
  if (payload) return (payload && payload.data) || (Array.isArray(payload) ? payload : []);
  if (status === 404) return [];
  if (status === 429 && nivel < 5) { await new Promise((ok) => setTimeout(ok, (o && o.espera429) != null ? o.espera429 : 2500 * (nivel + 1))); return fetchOutcome(ini, fim, o, nivel + 1, tipo); }
  const pesado = [500, 502, 503, 504, 507].indexOf(status) >= 0;
  const dias = Math.round((Date.parse(fim) - Date.parse(ini)) / 864e5);
  if (!pesado || nivel > 10 || dias < 7) { const e = new Error("Sienge respondeu " + status + " em " + ini + " a " + fim); e.status = status; throw e; }
  const meio = addDays(ini, Math.floor(dias / 2));
  return (await fetchOutcome(ini, meio, o, nivel + 1, tipo)).concat(await fetchOutcome(addDays(meio, 1), fim, o, nivel + 1, tipo));
}

/* 18/12/2026: meses por data de pagamento que a rotina grava hoje (atual e anterior sempre; os outros dos últimos
   7 meses só se ainda não existem). */
async function mesesPagosDoDia(D, hoje) {
  const atual = hoje.slice(0, 7);
  const lista = [];
  for (let i = 7; i >= 0; i--) lista.push(shiftMonth(atual + "-01", -i).slice(0, 7));
  const r = await D.from("configuracoes").select("chave").like("chave", CACHE_PAGAS + "/%");
  const tem = new Set(((r && r.data) || []).map((x) => String(x.chave).slice(CACHE_PAGAS.length + 1)));
  const anterior = shiftMonth(atual + "-01", -1).slice(0, 7);
  return lista.filter((m) => m === atual || m === anterior || !tem.has(m));
}

/* Busca no Sienge as parcelas pagas no mês e grava o mês inteiro (substitui). */
async function gravarMesPago(D, mes, hoje, o) {
  const ini = mes + "-01";
  const fimMes = addDays(shiftMonth(ini, 1), -1);
  const fim = fimMes > hoje ? hoje : fimMes;
  const bills = await fetchOutcome(ini, fim, o, 0, "P");
  const linhas = I.juntarParcelas(bills.map(I.linhaDoTitulo)).filter((r) => r && r.pago1 && r.pago1.slice(0, 7) === mes);
  const doc = { mes, em: new Date().toISOString(), n: linhas.length, partes: 0, payload: JSON.stringify(linhas.map(compactar)) };
  await gravar(D, { [CACHE_PAGAS + "/" + mes]: doc });
  return linhas.length;
}

/* Junta as linhas da fatia na área temporária, por mês de lançamento. */
async function guardarFatia(D, est, bills) {
  const porMes = {};
  bills.forEach((b) => {
    const r = I.linhaDoTitulo(b);
    if (!r || !r.registered || r.registered < est.desde || r.registered > est.ate) return;
    (porMes[r.registered.slice(0, 7)] = porMes[r.registered.slice(0, 7)] || []).push(r);
  });
  const valores = {};
  for (const mes of Object.keys(porMes)) {
    const atual = await ler(D, PREF + "novo_" + mes);
    valores[PREF + "novo_" + mes] = docMes(mes, I.juntarParcelas(lerLinhas(atual).concat(porMes[mes])));
  }
  if (Object.keys(valores).length) await gravar(D, valores);
  return Object.keys(porMes).length;
}

/* Fim: cada mês do intervalo troca só as linhas de [desde, ate] pelas novas; _meta com a posição. */
async function gravarMeses(D, est) {
  for (const mes of mesesEntre(est.desde, est.ate)) {
    const antigo = lerLinhas(await ler(D, CACHE + "/" + mes));
    const novo = lerLinhas(await ler(D, PREF + "novo_" + mes));
    const fica = antigo.filter((r) => r.registered < est.desde || r.registered > est.ate);
    if (!antigo.length && !novo.length) continue;
    await gravar(D, { [CACHE + "/" + mes]: docMes(mes, I.juntarParcelas(fica.concat(novo))) });
  }
  const meta = (await ler(D, CACHE + "/_meta")) || {};
  const agora = new Date().toISOString();
  const ini = [est.inicio, est.desde.slice(0, 7)].filter(Boolean).sort()[0];
  await gravar(D, { [CACHE + "/_meta"]: Object.assign(meta, { cobertoAte: est.ate, inicio: ini, em: agora, posicao: agora, fonte: "rotina" }) });
  const del = await D.from("configuracoes").delete().like("chave", PREF + "novo_%");
  if (del && del.error) console.warn("[compras-dashboard-rotina] limpar área temporária: " + del.error.message);
}

async function avisarAdmin(est, o) {
  try {
    const VS = (o && o.vistoria) || require("../../lib/vistoria-servidor");
    const push = (o && o.push) || require("../../lib/push");
    const emails = require("../../lib/integra-auth").emailsAvisoAdmin(await VS.usuarios());
    for (const e of emails) {
      await push.enviar(e, { titulo: "Compras › Dashboard: atualização das 7h parada", corpo: "Parou na fatia " + (est.i + 1) + " de " + est.fatias.length + ": " + est.erro, url: "/", tag: "compras-dashboard-rotina" });
    }
  } catch (e) { console.warn("[compras-dashboard-rotina] aviso: " + e.message); }
}

/**
 * Uma chamada da rotina. o.cont = continuação (não zera as tentativas). Devolve o estado.
 */
async function rodar(o) {
  o = o || {};
  const D = db(o);
  const hoje = (o.hoje && o.hoje()) || todayIsoSP();
  const inicio = Date.now();
  const orc = o.orcamento || ORCAMENTO_MS;
  let est = await ler(D, K_ESTADO);
  if (est && est.dia === hoje && est.fase === "concluido") return Object.assign({ jaConcluido: true }, est);
  if (est && est.lockAte && est.lockAte > Date.now() && !o.ignorarTrava) return Object.assign({ ocupado: true }, est);
  if (!est || est.dia !== hoje) {
    const meta = (await ler(D, CACHE + "/_meta")) || {};
    const inicio = meta.inicio || (await primeiroMes(D));
    const p = planoDoDia(hoje, meta.cobertoAte, inicio);
    await D.from("configuracoes").delete().like("chave", PREF + "novo_%");
    est = { dia: hoje, fase: "buscar", inicio: inicio || "", desde: p.desde, ate: p.ate, fatias: p.fatias, i: 0, tentativas: 0, iniciou: new Date().toISOString(), erro: "" };
  }
  if (est.fase === "parado" && !o.cont) { est.fase = "buscar"; est.tentativas = 0; est.erro = ""; }
  if (est.fase === "parado") return est;
  est.lockAte = Date.now() + orc + 20000;
  await gravar(D, { [K_ESTADO]: est });
  try {
    while (est.fase === "buscar" && est.i < est.fatias.length && Date.now() - inicio < orc) {
      const [a, b] = est.fatias[est.i];
      try {
        const bills = await fetchOutcome(a, b, o);
        await guardarFatia(D, est, bills);
        est.i++; est.tentativas = 0; est.erro = "";
      } catch (e) {
        est.tentativas = (est.tentativas || 0) + 1;
        est.erro = String((e && e.message) || e).slice(0, 200);
        if (est.tentativas >= MAX_TENTATIVAS) { est.fase = "parado"; est.paradoEm = new Date().toISOString(); await avisarAdmin(est, o); }
        break;
      }
      await gravar(D, { [K_ESTADO]: Object.assign({}, est) });
    }
    if (est.fase === "buscar" && est.i >= est.fatias.length) est.fase = "gravar";
    if (est.fase === "gravar" && Date.now() - inicio < orc + 10000) {
      await gravarMeses(D, est);
      est.fase = "pagos"; est.pagos = await mesesPagosDoDia(D, hoje); est.ip = 0; est.tentativas = 0; est.erro = "";
    }
    while (est.fase === "pagos" && est.ip < (est.pagos || []).length && Date.now() - inicio < orc) {
      try {
        await gravarMesPago(D, est.pagos[est.ip], hoje, o);
        est.ip++; est.tentativas = 0; est.erro = "";
      } catch (e) {
        est.tentativas = (est.tentativas || 0) + 1;
        est.erro = "Pagas em " + est.pagos[est.ip] + ": " + String((e && e.message) || e).slice(0, 180);
        // Mês pago que falha 3 vezes: pula (a tela busca no Sienge quando faltar) e segue.
        if (est.tentativas >= MAX_TENTATIVAS) { est.ip++; est.tentativas = 0; }
        break;
      }
    }
    if (est.fase === "pagos" && est.ip >= (est.pagos || []).length) {
      est.fase = "concluido"; est.concluiu = new Date().toISOString(); est.erro = "";
    }
  } finally {
    est.lockAte = 0;
    await gravar(D, { [K_ESTADO]: est });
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
/* A próxima parte roda noutra chamada (fetch curto: não espera a resposta). */
async function continuar(req) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 2500);
  try { await fetch(origem(req) + "/api/compras-dashboard-rotina?cont=1", { headers: { Authorization: req.headers.authorization || "" }, signal: ctrl.signal }); }
  catch (e) {} finally { clearTimeout(t); }
}

async function handler(req, res) {
  if (!cronAutorizado(req)) return res.status(401).json({ error: "Rotina não autorizada." });
  try {
    const cont = !!(req.query && req.query.cont);
    const est = await rodar({ cont });
    const resumo = { dia: est.dia, fase: est.fase, fatia: est.i, de: (est.fatias || []).length, erro: est.erro || "", ocupado: !!est.ocupado };
    console.log("[compras-dashboard-rotina]", JSON.stringify(resumo));
    if (!est.ocupado && !est.jaConcluido && (est.fase === "buscar" || est.fase === "gravar" || est.fase === "pagos")) await continuar(req);
    return res.status(200).json(resumo);
  } catch (e) {
    console.error("[compras-dashboard-rotina]", e);
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

module.exports = handler;
module.exports._t = { rodar, planoDoDia, fatiasDe, mesesEntre, compactar, expandir, corte, K_ESTADO, CACHE, CACHE_PAGAS, PREF, gravarMesPago };
