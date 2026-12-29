/* 29/12/2026 (pedido do Israel): "Recarregar" do Estoque de lotes no app relê no Sienge a situação comercial
   (disponível, reserva técnica, vendido...). Antes o botão só relia o banco, e a situação só era relida no Sienge
   uma vez por dia (estoque-batimento, 7h30): lote posto em reserva técnica não aparecia.
   GET /api/estoque-situacao?cc=14100,15300 (sem cc: todos os empreendimentos do banco, até ~40 s).
   Só lê o Sienge (GET /units). No banco troca apenas commercial_stock (e extra.situacaoAt) das unidades que mudaram. */
const { supabaseAdmin } = require("../../lib/supabase-admin");
const { todayIsoSP } = require("../../lib/br-calendar");

const SIENGE = "https://api.sienge.com.br/mouraleite/public/api/v1";
const ORCAMENTO_MS = 40000;
const PARALELO = 6;

async function siengeGet(caminho, f) {
  const auth = "Basic " + Buffer.from((process.env.SIENGE_API_USER || "") + ":" + (process.env.SIENGE_API_PASSWORD || "")).toString("base64");
  let ultimo;
  for (let i = 0; i < 3; i++) {
    const r = await (f || fetch)(SIENGE + caminho, { headers: { Authorization: auth, Accept: "application/json" }, signal: AbortSignal.timeout(20000) });
    if (r.ok) { const t = await r.text(); return t ? JSON.parse(t) : {}; }
    ultimo = new Error("Sienge " + r.status);
    if (!(r.status === 429 || r.status >= 500)) break;
    await new Promise((ok) => setTimeout(ok, 1200 * (i + 1)));
  }
  throw ultimo;
}

async function unidadesSienge(cc, f) {
  const out = [];
  for (let off = 0; off < 20000; off += 200) {
    const r = await siengeGet("/units?enterpriseId=" + encodeURIComponent(cc) + "&limit=200&offset=" + off + "&additionalData=NONE", f);
    const l = (r && r.results) || [];
    out.push(...l);
    if (l.length < 200) break;
  }
  return out;
}

/** Diferenças entre o banco e o Sienge: [{ id, de, para }]. */
function diferencas(banco, sienge) {
  const atual = new Map((banco || []).map((u) => [String(u.id), String(u.commercial_stock || "").trim().toUpperCase()]));
  const out = [];
  (sienge || []).forEach((v) => {
    const id = String((v && v.id) || "");
    const novo = String((v && v.commercialStock) || "").trim().toUpperCase();
    if (!id || !novo || !atual.has(id) || atual.get(id) === novo) return;
    out.push({ id, de: atual.get(id), para: novo });
  });
  return out;
}

async function atualizarCc(D, cc, hoje, f) {
  const r = await D.from("estoque_comercial").select("id, commercial_stock, extra").eq("enterprise_id", cc).limit(20000);
  if (r.error) throw new Error(r.error.message);
  const banco = r.data || [];
  if (!banco.length) return 0;
  const difs = diferencas(banco, await unidadesSienge(cc, f));
  const extraDe = new Map(banco.map((u) => [String(u.id), u.extra || {}]));
  for (const d of difs) {
    const u = await D.from("estoque_comercial").update({ commercial_stock: d.para, extra: Object.assign({}, extraDe.get(d.id), { situacaoAt: hoje }), atualizado_em: new Date().toISOString() }).eq("id", d.id);
    if (u.error) throw new Error(u.error.message);
  }
  return difs.length;
}

async function atualizar(o) {
  o = o || {};
  const D = o.db || supabaseAdmin();
  const hoje = todayIsoSP(new Date());
  let ccs = (o.ccs || []).map(String).filter((c) => /^\d{1,8}$/.test(c));
  if (!ccs.length) {
    const r = await D.from("estoque_comercial").select("enterprise_id").limit(30000);
    if (r.error) throw new Error(r.error.message);
    ccs = [...new Set((r.data || []).map((x) => String(x.enterprise_id || "")).filter(Boolean))];
  }
  ccs = [...new Set(ccs)].sort();
  const t0 = Date.now(), fila = ccs.slice();
  let trocadas = 0, lidos = 0;
  const falhas = [];
  await Promise.all(Array.from({ length: Math.min(PARALELO, fila.length) }, async () => {
    while (fila.length && Date.now() - t0 < (o.orcamentoMs || ORCAMENTO_MS)) {
      const cc = fila.shift();
      try { trocadas += await atualizarCc(D, cc, hoje, o.fetch); lidos++; }
      catch (e) { falhas.push(cc); console.warn("[estoque-situacao] " + cc + ": " + e.message); }
    }
  }));
  return { lidos, trocadas, faltaram: fila.length, falhas: falhas.length };
}

module.exports = async function handler(req, res) {
  if (!String(req.integraEmail || "").trim()) return res.status(401).json({ error: "Faça login no Integra." });
  try {
    const cc = String((req.query && req.query.cc) || "");
    return res.status(200).json(await atualizar({ ccs: cc ? cc.split(",") : [] }));
  } catch (e) {
    console.error("[estoque-situacao] " + require("../../lib/erro-curto").erroCurto(e));
    return res.status(500).json({ error: "Não foi possível atualizar agora." });
  }
};
module.exports._t = { diferencas, atualizar };
