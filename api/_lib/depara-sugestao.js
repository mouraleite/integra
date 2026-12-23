/**
 * 23/12/2026: sugestão do de-para do parceiro (Contábil › Configurações) pelos lançamentos contábeis do Sienge.
 * Só leitura no Sienge (GET accountancy/entries e bulk outcome/income); nada é gravado lá.
 * POST { acao: "sugerir", empresa, parceiroId, centros:[cc], reiniciar } roda um passo de até ~40 s
 * (com retomada em configuracoes "depara_sugestao/<empresa>|<parceiro>") e devolve o progresso; quando conclui,
 * devolve as sugestões (lib/depara-sugestao-core.js). A tela revisa e só grava no de-para depois do clique.
 * O primeiro passo também é o teste de acesso: 401/403 da contabilidade volta como "sem permissão".
 * Só administrador.
 */
const { supabaseAdmin } = require("../../lib/supabase-admin");
const { todayIsoSP } = require("../../lib/br-calendar");
const { adminDoPedido } = require("../../lib/integra-auth");
const core = require("../../lib/depara-sugestao-core");
const rcore = require("../../lib/repasse-estimativa-core");

const PUBLICA = "https://api.sienge.com.br/mouraleite/public/api/v1/";
const PREF = "depara_sugestao/";
const ORCAMENTO_MS = 40000;
const MESES = 6;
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

/** GET na API pública; 429 espera e repete. Erro guarda o status para a tela dizer se é permissão. */
async function getPublica(o, caminho) {
  const f = (o && o.fetch) || fetch;
  let r;
  for (let i = 0; i < 4; i++) {
    r = await f(PUBLICA + caminho, { headers: { Authorization: authHeader(), Accept: "application/json" } });
    if (r.status !== 429) break;
    await esperar([3000, 8000, 15000][i] || 15000);
  }
  if (r.status === 404) return { results: [] };
  if (!r.ok) {
    const e = new Error("Sienge respondeu " + r.status + " na contabilidade");
    e.status = r.status;
    throw e;
  }
  return r.json().catch(() => ({}));
}

/** Lançamentos de um centro de custo num mês, todas as páginas. */
async function lancamentosDoMes(o, empresa, cc, ini, fim) {
  const out = [];
  let offset = 0;
  for (let i = 0; i < 50; i++) {
    const q = "accountancy/entries?companyId=" + encodeURIComponent(empresa) + "&costCenter=" + encodeURIComponent(cc)
      + "&startDate=" + ini + "&endDate=" + fim + "&limit=200&offset=" + offset;
    const j = await getPublica(o, q);
    const lista = (j && (j.results || j.data)) || [];
    lista.forEach((e) => { const l = core.resumirLancamento(e); if (l) out.push(l); });
    const total = j && j.resultSetMetadata && j.resultSetMetadata.count;
    offset += 200;
    if (lista.length < 200 || (total != null && offset >= total)) break;
  }
  return out;
}

function janela(hoje) {
  const meses = [];
  let ym = rcore.somaDias(hoje.slice(0, 7) + "-01", -1).slice(0, 7);
  for (let i = 0; i < MESES; i++) {
    meses.unshift({ ini: ym + "-01", fim: rcore.ultimoDia(ym) });
    ym = rcore.somaDias(ym + "-01", -1).slice(0, 7);
  }
  return meses;
}

async function sugerirPasso(o) {
  const D = o.db || supabaseAdmin();
  const bulk = o.bulk || require("./repasse-estimativa").bulk;
  const hoje = o.hoje || todayIsoSP();
  const empresa = String(o.empresa || "").replace(/\D/g, "");
  const centros = [...new Set((o.centros || []).map((c) => String(c).replace(/\D/g, "")).filter(Boolean))];
  if (!empresa || !centros.length) throw new Error("Escolha a empresa e o parceiro com centro de custo.");
  const chave = PREF + empresa + "|" + String(o.parceiroId || "").slice(0, 60);
  const inicio = Date.now();
  let st = await ler(D, chave).catch(() => null);
  const mesmo = st && st.centros && st.centros.join(",") === centros.join(",");
  if (!st || o.reiniciar || !mesmo || (st.fase === "concluido" && st.dia !== hoje)) {
    const meses = janela(hoje);
    const tarefas = [];
    centros.forEach((cc) => meses.forEach((m) => tarefas.push({ cc, ini: m.ini, fim: m.fim })));
    st = { fase: "titulos", dia: hoje, empresa, centros, de: meses[0].ini, ate: meses[meses.length - 1].fim, tarefas, i: 0, lancs: [], titulos: {}, erro: "", acesso: "" };
  }
  try {
    if (st.fase === "titulos") {
      // Títulos emitidos de 2 meses antes da janela até hoje: o plano por centro de custo de cada um.
      const de = rcore.somaDias(st.de, -62);
      const alvo = new Set(st.centros);
      const cid = "&companyId=" + encodeURIComponent(empresa);
      const pagar = await bulk(o, "outcome", de, hoje, "&selectionType=I&correctionIndexerId=0&correctionDate=2023-01-01&withAuthorizations=false" + cid);
      const receber = await bulk(o, "income", de, hoje, "&selectionType=I&correctionIndexerId=0&correctionDate=2022-01-01" + cid);
      const guarda = (lista, tipo) => (lista || []).forEach((t) => {
        if (!t || t.billId == null) return;
        const r = core.resumirTitulo(t, tipo);
        r.cats = r.cats.filter((c) => alvo.has(c.cc));
        if (r.cats.length) st.titulos[tipo + "|" + String(t.billId)] = r;
      });
      guarda(pagar, "pagar");
      guarda(receber, "receber");
      st.fase = "lancamentos";
    }
    while (st.fase === "lancamentos" && st.i < st.tarefas.length && Date.now() - inicio < ORCAMENTO_MS) {
      const t = st.tarefas[st.i];
      const l = await lancamentosDoMes(o, empresa, t.cc, t.ini, t.fim);
      l.forEach((x) => { x.q = String(t.cc); });
      st.lancs = st.lancs.concat(l);
      st.acesso = "ok";
      st.i++;
    }
    if (st.fase === "lancamentos" && st.i >= st.tarefas.length) {
      const r = core.sugerir(st.lancs, st.titulos, st.centros);
      st = { fase: "concluido", dia: st.dia, empresa, centros: st.centros, de: st.de, ate: st.ate, acesso: st.acesso || "ok",
        lancamentos: st.lancs.length, titulos: Object.keys(st.titulos).length, semTitulo: r.semTitulo,
        sugestoes: r.sugestoes, em: new Date().toISOString() };
    }
    st.erro = "";
  } catch (e) {
    st.erro = String((e && e.message) || e).slice(0, 200);
    if (e && (e.status === 401 || e.status === 403)) st.acesso = "sem permissão (" + e.status + ")";
  }
  await gravar(D, { [chave]: st });
  const tot = (st.tarefas || []).length;
  return {
    fase: st.fase, i: st.i || tot, de: tot, erro: st.erro, acesso: st.acesso,
    resultado: st.fase === "concluido"
      ? { sugestoes: st.sugestoes, lancamentos: st.lancamentos, titulos: st.titulos, semTitulo: st.semTitulo, de: st.de, ate: st.ate }
      : null
  };
}

async function lerBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") { try { return JSON.parse(req.body); } catch (e) { return {}; } }
  const partes = [];
  try { for await (const c of req) partes.push(c); } catch (e) { return {}; }
  try { return JSON.parse(Buffer.concat(partes).toString("utf8") || "{}"); } catch (e) { return {}; }
}

async function handler(req, res) {
  try {
    const email = String(req.integraEmail || "").trim().toLowerCase();
    if (!email) return res.status(401).json({ error: "Faça login no Integra." });
    const admin = await adminDoPedido(req, email).catch(() => false);
    if (!admin) return res.status(403).json({ error: "Só o administrador gera sugestões do de-para." });
    if (String(req.method || "").toUpperCase() !== "POST") return res.status(405).json({ error: "Use POST." });
    const b = await lerBody(req);
    if (b.acao !== "sugerir") return res.status(400).json({ error: "Ação desconhecida." });
    const r = await sugerirPasso({ empresa: b.empresa, parceiroId: b.parceiroId, centros: b.centros, reiniciar: !!b.reiniciar });
    return res.status(200).json(r);
  } catch (e) {
    console.error("[depara-sugestao]", e);
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

module.exports = handler;
module.exports._t = { sugerirPasso, lancamentosDoMes, janela };
