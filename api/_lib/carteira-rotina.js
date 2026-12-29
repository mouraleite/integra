/**
 * 15/12/2026: rotina diária da Carteira de recebíveis (separada do batimento das 7h; não mexe nas etapas dele).
 * Para cada centro de custo com lotes no estoque, lê o bulk /customer-debt-balance (valor presente ligado) e grava só
 * agregados (lib/carteira-core.js): configuracoes "contabil/carteira_novo/<cc>" durante a rodada e, no fim, troca para
 * "contabil/carteira/<cc>" + "contabil/carteira_resumo". Uma rodada pela metade nunca apaga a posição anterior.
 * Em partes de ~40 s, com retomada (cron 9h10, 9h40 e 10h10) e trava; falha 3x no mesmo cc → pula e registra.
 * Protegida pelo CRON_SECRET (fora do ROTAS_COM_LOGIN).
 */
const { supabaseAdmin } = require("../../lib/supabase-admin");
const { todayIsoSP } = require("../../lib/br-calendar");
const core = require("../../lib/carteira-core");
const snap = require("./carteira-snap");

const BULK = "https://api.sienge.com.br/mouraleite/public/api/bulk-data/v1/customer-debt-balance";
const K_EST = "contabil/carteira_estado";
const PREF = "contabil/carteira";
const ORCAMENTO_MS = 40000;
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

async function ler(D, chave) {
  const r = await D.from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  return (r.data && r.data.valor) || null;
}
async function gravar(D, valores) {
  const r = await D.rpc("gravar_configuracoes", { p_valores: valores });
  if (r.error) throw new Error(r.error.message);
}

async function centrosDeCusto(D) {
  const m = {};
  for (let de = 0; de < 60000; de += 1000) {
    const r = await D.from("estoque_comercial").select("enterprise_id, enterprise_name").range(de, de + 999);
    if (r.error) throw new Error(r.error.message);
    (r.data || []).forEach((x) => { if (x.enterprise_id != null && !m[x.enterprise_id]) m[x.enterprise_id] = String(x.enterprise_name || "").trim(); });
    if (!r.data || r.data.length < 1000) break;
  }
  return Object.keys(m).sort().map((cc) => ({ cc, nome: m[cc] }));
}
async function subjudice(D) {
  const s = new Set();
  for (let de = 0; de < 100000; de += 1000) {
    const r = await D.from("sienge_customers").select("id").eq("is_subjudice", true).range(de, de + 999);
    if (r.error) throw new Error(r.error.message);
    (r.data || []).forEach((x) => s.add(String(x.id)));
    if (!r.data || r.data.length < 1000) break;
  }
  return s;
}

function authHeader() {
  const u = process.env.SIENGE_API_USER || "", p = process.env.SIENGE_API_PASSWORD || "";
  return "Basic " + Buffer.from(u + ":" + p).toString("base64");
}
const meio = (a, b) => { const t = Date.parse(a + "T12:00:00Z") + Math.floor((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 2); return new Date(t).toISOString().slice(0, 10); };
const mais1 = (iso) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };

/** Títulos do cc com vencimento em [a, b]; divide a faixa ao meio quando o Sienge responde 5xx (até 7 níveis). */
async function lerTitulos(cc, a, b, hoje, o, nivel) {
  const url = `${BULK}?startDueDate=${a}&endDueDate=${b}&costCenterId=${encodeURIComponent(cc)}&positionDate=${hoje}&correctionDate=${hoje}`
    + "&calculatePresentValue=true&includeAdministrativeRateAmount=false&includeInsuranceAmount=false&correctAnnualInstallment=false"
    + "&includeReceiptsByAdvanceRebate=false&includeConditionalDiscountValid=false&calculateAdditionsUserInformation=false&calculateAdditionsValue=false";
  const f = (o && o.fetch) || fetch;
  let r;
  for (let i = 0; i < 4; i++) {
    r = await f(url, { headers: { Authorization: authHeader(), Accept: "application/json" } });
    if (r.status !== 429) break;
    await esperar([3000, 8000, 15000][i] || 15000);
  }
  if (r.status >= 500 && (nivel || 0) < 7 && a < b) {
    const m = meio(a, b);
    const e = await lerTitulos(cc, a, m, hoje, o, (nivel || 0) + 1);
    const d = await lerTitulos(cc, mais1(m), b, hoje, o, (nivel || 0) + 1);
    // um título pode ter parcelas nas duas metades: junta as parcelas pelo nº do título
    const por = {};
    for (const t of e.concat(d)) {
      const k = String(t.billReceivableId);
      if (!por[k]) por[k] = Object.assign({}, t, { installments: [].concat(t.installments || []) });
      else por[k].installments.push(...(t.installments || []));
    }
    return Object.values(por);
  }
  if (!r.ok) throw new Error("Sienge respondeu " + r.status + " no centro de custo " + cc);
  const j = await r.json().catch(() => ({}));
  return (j && j.data) || (Array.isArray(j) ? j : []);
}

async function rodar(o) {
  o = o || {};
  const D = o.db || supabaseAdmin();
  const hoje = o.hoje || todayIsoSP();
  const inicio = Date.now();
  let est = await ler(D, K_EST);
  // 19/12/2026: "Recalcular agora" (ADMINISTRADOR PRINCIPAL) reabre a rodada do dia já concluída.
  if (o.refazer && est && est.dia === hoje && est.fase === "concluido" && !(est.lockAte && est.lockAte > Date.now())) {
    est = { dia: hoje, fase: "ler", ccs: await centrosDeCusto(D), i: 0, tentativas: 0, pulados: [], iniciou: new Date().toISOString(), erro: "", manual: true };
  }
  if (est && est.dia === hoje && est.fase === "concluido") return Object.assign({ jaConcluido: true }, est);
  if (est && est.lockAte && est.lockAte > Date.now()) return Object.assign({ ocupado: true }, est);
  if (!est || est.dia !== hoje) {
    est = { dia: hoje, fase: "ler", ccs: await centrosDeCusto(D), i: 0, tentativas: 0, pulados: [], iniciou: new Date().toISOString(), erro: "" };
  }
  est.lockAte = Date.now() + ORCAMENTO_MS + 25000;
  await gravar(D, { [K_EST]: est });
  try {
    const sj = est.fase === "ler" ? await subjudice(D) : null;
    while (est.fase === "ler" && est.i < est.ccs.length && Date.now() - inicio < ORCAMENTO_MS) {
      const c = est.ccs[est.i];
      try {
        const titulos = await lerTitulos(c.cc, "2000-01-01", "2070-12-31", hoje, o, 0);
        const A = core.agregar(titulos, { hoje, subjudice: sj, docs: ["CT"] });
        const empresa = (titulos.find((t) => t.company && t.company.name) || {}).company || null;
        A.cc = c.cc; A.nome = c.nome || ((titulos.find((t) => t.costCenter) || {}).costCenter || {}).name || ""; A.empresa = empresa ? { id: empresa.id, nome: empresa.name } : null; A.em = new Date().toISOString();
        await gravar(D, { [PREF + "_novo/" + c.cc]: A });
        // 29/12/2026: valor de cada parcela em aberto (base do batimento da repactuação). Falha não derruba a rotina.
        try { await snap.gravar(D, hoje, c.cc, core.parcelasAbertas(titulos)); }
        catch (eS) { console.warn("[carteira-rotina] snap " + c.cc + ": " + String((eS && eS.message) || eS).slice(0, 160)); }
        est.i++; est.tentativas = 0; est.erro = "";
      } catch (e) {
        est.tentativas = (est.tentativas || 0) + 1;
        est.erro = String((e && e.message) || e).slice(0, 200);
        if (est.tentativas >= 3) { est.pulados.push({ cc: c.cc, erro: est.erro }); est.i++; est.tentativas = 0; }
        break;
      }
      await gravar(D, { [K_EST]: Object.assign({}, est) });
    }
    if (est.fase === "ler" && est.i >= est.ccs.length) est.fase = "gravar";
    if (est.fase === "gravar") {
      const r = await D.from("configuracoes").select("chave, valor").like("chave", PREF + "_novo/%");
      if (r.error) throw new Error(r.error.message);
      const novos = (r.data || []).map((x) => x.valor).filter((v) => v && v.cc && (v.contratos.total > 0 || v.parcelasAbertas > 0));
      const valores = {};
      novos.forEach((A) => { valores[PREF + "/" + A.cc] = A; });
      const vencDe = (A) => Math.round(((A.venc.interna.valor || 0) + (A.venc.juridico.valor || 0)) * 100) / 100;
      const linhas = novos.map((A) => ({ cc: A.cc, nome: A.nome, empresa: A.empresa, cp: A.cp, lp: A.lp,
        vencido: vencDe(A), contratos: A.contratos, parcelas: A.parcelasAbertas || 0 }));
      // 19/12/2026: visão por empresa — soma dos centros de custo de cada empresa (contabil/carteira_emp/<id>).
      const porEmp = {};
      novos.forEach((A) => { const id = A.empresa && A.empresa.id != null ? String(A.empresa.id) : "0"; (porEmp[id] || (porEmp[id] = { nome: (A.empresa && A.empresa.nome) || "Sem empresa", lista: [] })).lista.push(A); });
      const empresas = Object.keys(porEmp).map((id) => {
        const E = core.somar(porEmp[id].lista);
        E.empresa = { id, nome: porEmp[id].nome };
        valores[PREF + "_emp/" + id] = E;
        return { id, nome: porEmp[id].nome, ccs: porEmp[id].lista.map((A) => A.cc), cp: E.cp, lp: E.lp, vencido: vencDe(E), contratos: E.contratos, parcelas: E.parcelasAbertas || 0 };
      });
      const T = core.somar(novos);
      valores[PREF + "_resumo"] = { posicao: hoje, em: new Date().toISOString(), centros: linhas, empresas, total: T, pulados: est.pulados || [] };
      await gravar(D, valores);
      await D.from("configuracoes").delete().like("chave", PREF + "_novo/%");
      est.fase = "concluido"; est.concluiu = new Date().toISOString(); est.erro = "";
      try { await snap.limpar(D, hoje); } catch (eL) { console.warn("[carteira-rotina] limpar snap: " + String((eL && eL.message) || eL).slice(0, 160)); }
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
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 2500);
  try { await fetch(origem(req) + "/api/carteira-rotina?cont=1", { headers: { Authorization: req.headers.authorization || "" }, signal: ctrl.signal }); }
  catch (e) {} finally { clearTimeout(t); }
}

async function handler(req, res) {
  if (!cronAutorizado(req)) return res.status(401).json({ error: "Rotina não autorizada." });
  try {
    const est = await rodar({});
    const resumo = { dia: est.dia, fase: est.fase, cc: est.i, de: (est.ccs || []).length, pulados: (est.pulados || []).length, erro: est.erro || "", ocupado: !!est.ocupado };
    console.log("[carteira-rotina]", JSON.stringify(resumo));
    if (!est.ocupado && !est.jaConcluido && (est.fase === "ler" || est.fase === "gravar")) await continuar(req);
    return res.status(200).json(resumo);
  } catch (e) {
    console.error("[carteira-rotina]", e);
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

/* 19/12/2026: rota com login (carteira-recalcular): só o ADMINISTRADOR PRINCIPAL. A tela chama em sequência;
   cada chamada roda um pedaço (~40 s). refazer=1 só na primeira chamada. Sienge só leitura; grava só os agregados. */
async function recalcular(req, res) {
  const quem = String(req.integraEmail || "").trim().toLowerCase();
  if (!quem) return res.status(401).json({ error: "Faça login no Integra." });
  try {
    const auth = require("../../lib/integra-auth");
    const cad = (await auth.cadastrosAtivos(quem)) || [];
    if (!cad.some((x) => auth.ehPerfilAdminPrincipal(x.perfil))) return res.status(403).json({ error: "Só o administrador principal recalcula a carteira." });
    const refazer = /[?&]refazer=1/.test(String(req.url || ""));
    const est = await rodar({ refazer });
    return res.status(200).json({ dia: est.dia, fase: est.fase, cc: est.i || 0, de: (est.ccs || []).length, pulados: (est.pulados || []).length, erro: est.erro || "", ocupado: !!est.ocupado });
  } catch (e) {
    return res.status(500).json({ error: String((e && e.message) || e).slice(0, 200) });
  }
}

module.exports = handler;
module.exports.recalcular = recalcular;
module.exports._t = { rodar, lerTitulos, centrosDeCusto, ler, gravar, cronAutorizado, origem };
