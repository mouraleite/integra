/**
 * 23/12/2026: rotas de lucro entre empresas do grupo (Contábil › Operações intercompany).
 * Quem é sócio de quem sai do organograma (configuracoes "config/estrutura_societaria"): cada ligação entre duas
 * caixas com empresa do Sienge vira um par sócia → investida com o %. Só entram pares em que as duas empresas
 * têm parceria/sociedade cadastrada (estimativa de repasse); a SPE 15 (não administrada) fica de fora.
 * "Aprender" lê 6 meses de movimento bancário de cada empresa e casa a saída de distribuição da investida
 * (planos 207xx) com a entrada de Lucros Recebidos (1040108) na sócia: mesmo valor, até 3 dias de diferença.
 * Daí saem conta de saída e de entrada, plano, dia típico e o % real pago. Grava em "intercompany_rotas"
 * { rotas, aprovado:false }: a estimativa só usa as rotas depois que o administrador aprova na tela.
 * Só Lucros Recebidos: AFAC e aportes ficam fora (Israel, 23/12: não são recorrentes). Nada vai para o Sienge.
 * GET (login, admin) devolve as rotas e o progresso; POST { acao: "aprender" | "aprovar" | "desaprovar" | "editar" }.
 */
const { supabaseAdmin } = require("../../lib/supabase-admin");
const { todayIsoSP } = require("../../lib/br-calendar");
const { adminDoPedido } = require("../../lib/integra-auth");
const core = require("../../lib/repasse-estimativa-core");

const CHAVE = "intercompany_rotas";
const CHAVE_LEITURA = "intercompany_rotas_leitura";
const ORCAMENTO_MS = 40000;
const PLANO_ENTRADA = "1040108";
const MESES = 6;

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

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const r2 = (v) => Math.round(num(v) * 100) / 100;

/** Pares sócia → investida do organograma, só entre empresas com estimativa. */
function paresDoOrganograma(org, empresasComEstimativa) {
  const g = (org && (org.graph || org)) || {};
  const ents = Array.isArray(g.entities) ? g.entities : [];
  const links = Array.isArray(g.links) ? g.links : [];
  const porId = {};
  ents.forEach((e) => { if (e && e.id) porId[e.id] = e; });
  const tem = new Set((empresasComEstimativa || []).map(String));
  const out = [];
  const visto = new Set();
  links.forEach((l) => {
    const a = porId[l && l.from];
    const b = porId[l && l.to];
    const pct = num(l && (l.pct != null ? l.pct : (l.percent != null ? l.percent : l.share)));
    if (!a || !b || !a.companyId || !b.companyId || !(pct > 0)) return;
    const destino = String(a.companyId);
    const origem = String(b.companyId);
    if (destino === origem || !tem.has(destino) || !tem.has(origem)) return;
    const id = origem + ">" + destino;
    if (visto.has(id)) return;
    visto.add(id);
    out.push({ id, origem, origemNome: String(b.name || ""), destino, destinoNome: String(a.name || ""), pctOrganograma: pct });
  });
  return out.sort((x, y) => Number(x.origem) - Number(y.origem) || Number(x.destino) - Number(y.destino));
}

/** Movimento bancário → lançamentos dos planos de distribuição (saída) e de Lucros Recebidos (entrada). */
function resumirMovs(movs) {
  const out = [];
  (movs || []).forEach((m) => {
    const amount = Math.abs(num(m && m.bankMovementAmount));
    const data = String((m && m.bankMovementDate) || "").slice(0, 10);
    if (!amount || !data) return;
    const entrada = String(m.bankMovementOperationType || "").toUpperCase() === "E";
    const cats = (Array.isArray(m.financialCategories) ? m.financialCategories : []).filter(Boolean);
    const rates = cats.map((c) => num(c.financialCategoryRate));
    const soma = rates.reduce((a, b) => a + b, 0);
    cats.forEach((c, i) => {
      const plano = String(c.financialCategoryId || "").trim();
      const ok = entrada ? plano === PLANO_ENTRADA : /^207/.test(plano);
      if (!ok) return;
      const share = soma > 0 ? rates[i] / soma : 1 / cats.length;
      out.push({ d: data, v: r2(amount * share), e: entrada ? 1 : 0, p: plano, n: String(c.financialCategoryName || ""), c: String(m.accountNumber || "") });
    });
  });
  return out;
}

const moda = (lista) => {
  const cont = {};
  let melhor = "";
  lista.filter(Boolean).forEach((x) => { cont[x] = (cont[x] || 0) + 1; if (!melhor || cont[x] > cont[melhor]) melhor = x; });
  return melhor;
};
const mediana = (lista) => {
  const a = lista.slice().sort((x, y) => x - y);
  if (!a.length) return 0;
  return a[Math.floor((a.length - 1) / 2)];
};
const diasEntre = (a, b) => Math.abs(Date.parse(a + "T12:00:00Z") - Date.parse(b + "T12:00:00Z")) / 86400000;

/**
 * Casa as saídas de distribuição da investida com as entradas de Lucros Recebidos da sócia
 * (mesmo valor, até R$ 1,00 e 3 dias de diferença; cada entrada só casa uma vez).
 */
function casarRota(par, lancOrigem, lancDestino) {
  const saidas = (lancOrigem || []).filter((l) => !l.e).map((l) => Object.assign({}, l));
  const entradas = (lancDestino || []).filter((l) => l.e).map((l) => Object.assign({ usada: false }, l));
  const casados = [];
  const sobra = [];
  saidas.slice().sort((a, b) => (a.d < b.d ? -1 : 1)).forEach((s) => {
    const c = entradas.find((en) => !en.usada && Math.abs(en.v - s.v) <= 1 && diasEntre(en.d, s.d) <= 3);
    if (!c) { sobra.push(s); return; }
    c.usada = true;
    casados.push({ s, en: c });
  });
  // Uma transferência lançada em dois planos (ex.: 20701 + 20707) chega como uma só entrada: soma por dia e conta.
  const grupos = {};
  sobra.forEach((s) => { const k = s.d + "|" + s.c; (grupos[k] = grupos[k] || []).push(s); });
  Object.keys(grupos).sort().forEach((k) => {
    const g = grupos[k].slice(0, 8);
    if (g.length < 2) return;
    // combinações de 2 ou mais lançamentos do mesmo dia (no máximo 8, até 255 combinações)
    for (let mask = 3; mask < (1 << g.length); mask++) {
      const sel = g.filter((_, i) => mask & (1 << i));
      if (sel.length < 2 || sel.some((x) => x.casado)) continue;
      const tot = r2(sel.reduce((a, s) => a + s.v, 0));
      const c = entradas.find((en) => !en.usada && Math.abs(en.v - tot) <= 1 && diasEntre(en.d, g[0].d) <= 3);
      if (!c) continue;
      c.usada = true;
      sel.forEach((s) => { s.casado = true; casados.push({ s, en: c }); });
    }
  });
  const basePorMes = {};
  saidas.forEach((s) => { const ym = s.d.slice(0, 7); basePorMes[ym] = r2((basePorMes[ym] || 0) + s.v); });
  const casadoPorMes = {};
  casados.forEach((x) => { const ym = x.s.d.slice(0, 7); casadoPorMes[ym] = r2((casadoPorMes[ym] || 0) + x.s.v); });
  const mesesCasados = Object.keys(casadoPorMes).sort();
  const base = mesesCasados.reduce((a, ym) => a + num(basePorMes[ym]), 0);
  const pago = mesesCasados.reduce((a, ym) => a + num(casadoPorMes[ym]), 0);
  const planoSaida = moda(casados.map((x) => x.s.p));
  const nomePlano = (casados.find((x) => x.s.p === planoSaida) || { s: {} }).s.n || "";
  return Object.assign({}, par, {
    pct: par.pct != null ? par.pct : par.pctOrganograma,
    pctReal: base > 0 ? Math.round(pago * 10000 / base) / 100 : null,
    planoSaida,
    planoSaidaNome: nomePlano,
    planoEntrada: PLANO_ENTRADA,
    planoEntradaNome: "Lucros Recebidos",
    contaSaida: moda(casados.map((x) => x.s.c)),
    contaEntrada: moda(casados.map((x) => x.en.c)),
    dia: casados.length ? mediana(casados.map((x) => Number(x.s.d.slice(8, 10)))) : 0,
    meses: mesesCasados.length,
    transferencias: casados.length,
    totalPago: r2(pago),
    porMes: mesesCasados.map((ym) => ({ ym, pago: casadoPorMes[ym], base: basePorMes[ym] || 0 })),
    ativa: true
  });
}

/** Aviso quando o % real pago foge mais de 2 pontos do organograma, ou não houve transferência casada. */
function avisoDaRota(r) {
  if (!r.transferencias) return "Sem transferência casada nos últimos " + MESES + " meses: confira a conta e o plano.";
  if (r.pctReal != null && Math.abs(num(r.pctReal) - num(r.pctOrganograma)) > 2) {
    return "Pago " + String(r.pctReal).replace(".", ",") + "% da distribuição; o organograma diz " + String(r.pctOrganograma).replace(".", ",") + "%.";
  }
  return "";
}

async function empresasComEstimativa(D) {
  const r = await D.from("parcerias").select("company_id");
  if (r.error) throw new Error(r.error.message);
  return [...new Set((r.data || []).map((x) => String(x.company_id || "")).filter(Boolean))];
}

/** Um passo do aprender (até ~40 s): lê o movimento de cada empresa dos pares e, no fim, monta as rotas. */
async function aprender(o) {
  o = o || {};
  const D = o.db || supabaseAdmin();
  const bulk = o.bulk || require("./repasse-estimativa").bulk;
  const semRepetir = require("./repasse-estimativa").semRepetir;
  const hoje = o.hoje || todayIsoSP();
  const inicio = Date.now();
  let st = await ler(D, CHAVE_LEITURA).catch(() => null);
  if (!st || st.fase === "concluido" || o.reiniciar) {
    const org = await ler(D, "config/estrutura_societaria");
    const pares = paresDoOrganograma(org, await empresasComEstimativa(D));
    const empresas = [...new Set(pares.flatMap((p) => [p.origem, p.destino]))].sort((a, b) => Number(a) - Number(b));
    const ini = core.somaDias(hoje.slice(0, 7) + "-01", -1).slice(0, 7);
    const de = (() => { const d = new Date(ini + "-15T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() - (MESES - 1)); return d.toISOString().slice(0, 7) + "-01"; })();
    st = { fase: "ler", pares, empresas, i: 0, de, ate: hoje, lanc: {}, por: o.por || "", iniciou: new Date().toISOString(), erro: "" };
  }
  while (st.fase === "ler" && st.i < st.empresas.length && Date.now() - inicio < ORCAMENTO_MS) {
    const cid = st.empresas[st.i];
    try {
      const movs = semRepetir(await bulk(o, "bank-movement", st.de, st.ate, "&selectionType=M&companyId=" + encodeURIComponent(cid)));
      st.lanc[cid] = resumirMovs(movs);
      st.i++;
      st.erro = "";
    } catch (e) {
      st.erro = String((e && e.message) || e).slice(0, 200);
      break;
    }
  }
  if (st.fase === "ler" && st.i >= st.empresas.length) {
    const rotas = st.pares.map((p) => {
      const r = casarRota(p, st.lanc[p.origem], st.lanc[p.destino]);
      r.aviso = avisoDaRota(r);
      return r;
    });
    await gravar(D, { [CHAVE]: { rotas, aprovado: false, em: new Date().toISOString(), por: st.por, de: st.de, ate: st.ate } });
    st = { fase: "concluido", concluiu: new Date().toISOString(), de: st.de, ate: st.ate, rotas: rotas.length, empresas: st.empresas, i: st.empresas.length };
  }
  await gravar(D, { [CHAVE_LEITURA]: st });
  return { fase: st.fase, i: st.i, de: (st.empresas || []).length, erro: st.erro || "" };
}

function editarRota(v, e) {
  const rotas = (v && v.rotas) || [];
  const r = rotas.find((x) => x && x.id === String((e && e.id) || ""));
  if (!r) throw new Error("Rota não encontrada.");
  if (e.pct != null) {
    const p = num(String(e.pct).replace(",", "."));
    if (!(p > 0 && p <= 100)) throw new Error("Percentual inválido.");
    r.pct = p;
  }
  if (e.dia != null) {
    const d = parseInt(e.dia, 10);
    if (!(d >= 1 && d <= 31)) throw new Error("Dia inválido.");
    r.dia = d;
  }
  if (e.contaEntrada != null) r.contaEntrada = String(e.contaEntrada).trim().slice(0, 40);
  if (e.contaSaida != null) r.contaSaida = String(e.contaSaida).trim().slice(0, 40);
  if (e.ativa != null) r.ativa = !!e.ativa;
  r.editadaEm = new Date().toISOString();
  return v;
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
    if (!admin) return res.status(403).json({ error: "Só o administrador vê as operações intercompany." });
    const D = supabaseAdmin();
    if (String(req.method || "").toUpperCase() === "GET") {
      const [v, st] = await Promise.all([ler(D, CHAVE).catch(() => null), ler(D, CHAVE_LEITURA).catch(() => null)]);
      return res.status(200).json({ admin: true, rotas: v, leitura: st ? { fase: st.fase, i: st.i, de: (st.empresas || []).length, erro: st.erro || "" } : null });
    }
    const b = await lerBody(req);
    if (b.acao === "aprender") {
      const r = await aprender({ por: email, reiniciar: !!b.reiniciar });
      return res.status(200).json(r);
    }
    const v = await ler(D, CHAVE);
    if (!v || !Array.isArray(v.rotas)) return res.status(400).json({ error: "Leia os movimentos antes." });
    if (b.acao === "aprovar" || b.acao === "desaprovar") {
      v.aprovado = b.acao === "aprovar";
      v.aprovadoPor = email;
      v.aprovadoEm = new Date().toISOString();
      await gravar(D, { [CHAVE]: v });
      return res.status(200).json({ ok: true, rotas: v });
    }
    if (b.acao === "editar") {
      editarRota(v, b.rota || {});
      v.editadoPor = email;
      await gravar(D, { [CHAVE]: v });
      return res.status(200).json({ ok: true, rotas: v });
    }
    return res.status(400).json({ error: "Ação desconhecida." });
  } catch (e) {
    console.error("[intercompany-rotas]", e);
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

module.exports = handler;
module.exports._t = { paresDoOrganograma, resumirMovs, casarRota, avisoDaRota, editarRota, aprender };
