/**
 * 29/12/2026: batimento mensal da repactuação da carteira (pedido do Israel). A repactuação dos títulos a receber
 * acontece no Sienge ao longo do 1º dia útil do mês. Às 18h desse dia esta rotina relê cada centro de custo (bulk
 * /customer-debt-balance, só leitura) e compara o valor das MESMAS parcelas em aberto com a leitura das 9h10 do mesmo
 * dia (api/_lib/carteira-snap.js). Se ali não houver diferença (repactuação já aplicada de manhã), compara com o
 * último dia útil anterior. Grava só agregados: "contabil/carteira_repact/<AAAA-MM>" e "contabil/carteira_repact_hist".
 * Em partes de ~40 s, com retomada (cron 18h10, 18h40 e 19h10) e trava. Cron: CRON_SECRET. Refazer: rota com login,
 * só o ADMINISTRADOR PRINCIPAL.
 */
const { supabaseAdmin } = require("../../lib/supabase-admin");
const cal = require("../../lib/br-calendar");
const core = require("../../lib/carteira-core");
const snap = require("./carteira-snap");
const base = require("./carteira-rotina")._t;

const K_EST = "contabil/carteira_repact_estado";
const PREF = "contabil/carteira_repact";
const ORCAMENTO_MS = 40000;

const diaUtil = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  const parts = { year: y, month: m, day: d, weekday: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
  return !cal.isWeekend(parts) && !cal.isHoliday(parts);
};
const menos1 = (iso) => new Date(Date.parse(iso + "T12:00:00Z") - 864e5).toISOString().slice(0, 10);
/** Último dia útil antes de iso (até 10 dias para trás). */
function diaUtilAnterior(iso) {
  let d = menos1(iso);
  for (let i = 0; i < 10 && !diaUtil(d); i++) d = menos1(d);
  return d;
}
/** É o 1º dia útil do mês? */
const ehPrimeiroDiaUtil = (iso) => cal.primeiroDiaUtilDoMesIso(iso) === iso;

/** Compara a leitura de agora com a base do dia (9h10) e, sem diferença, com o dia útil anterior. */
async function compararCc(D, cc, hoje, depois) {
  const manha = await snap.ler(D, hoje, cc);
  let r = manha ? core.compararRepactuacao(manha, depois) : null;
  let baseDia = manha ? hoje : "";
  if (!r || r.reajustadas === 0) {
    const ant = diaUtilAnterior(hoje);
    const antes = await snap.ler(D, ant, cc);
    if (antes) {
      const r2 = core.compararRepactuacao(antes, depois);
      if (!r || r2.reajustadas > 0) { r = r2; baseDia = ant; }
    }
  }
  return r ? Object.assign(r, { base: baseDia }) : null;
}

async function rodar(o) {
  o = o || {};
  const D = o.db || supabaseAdmin();
  const hoje = o.hoje || cal.todayIsoSP();
  if (!o.refazer && !ehPrimeiroDiaUtil(hoje)) return { foraDoDia: true, dia: hoje };
  const inicio = Date.now();
  let est = await base.ler(D, K_EST);
  const novo = async () => ({ dia: hoje, fase: "ler", ccs: await base.centrosDeCusto(D), i: 0, tentativas: 0, pulados: [], semBase: [], iniciou: new Date().toISOString(), erro: "", manual: !!o.refazer });
  if (o.refazer && est && est.dia === hoje && est.fase === "concluido" && !(est.lockAte && est.lockAte > Date.now())) est = await novo();
  if (est && est.dia === hoje && est.fase === "concluido") return Object.assign({ jaConcluido: true }, est);
  if (est && est.lockAte && est.lockAte > Date.now()) return Object.assign({ ocupado: true }, est);
  if (!est || est.dia !== hoje) est = await novo();
  est.lockAte = Date.now() + ORCAMENTO_MS + 25000;
  await base.gravar(D, { [K_EST]: est });
  try {
    while (est.fase === "ler" && est.i < est.ccs.length && Date.now() - inicio < ORCAMENTO_MS) {
      const c = est.ccs[est.i];
      try {
        const titulos = await base.lerTitulos(c.cc, "2000-01-01", "2070-12-31", hoje, o, 0);
        const depois = core.parcelasAbertas(titulos);
        const r = await compararCc(D, c.cc, hoje, depois);
        if (r) {
          const empresa = (titulos.find((t) => t.company && t.company.name) || {}).company || null;
          r.cc = c.cc;
          r.nome = c.nome || ((titulos.find((t) => t.costCenter) || {}).costCenter || {}).name || "";
          r.empresa = empresa ? { id: String(empresa.id), nome: empresa.name } : null;
          if (r.comparadas > 0 || r.carteiraDepois > 0) await base.gravar(D, { [PREF + "_novo/" + c.cc]: r });
        } else if (Object.keys(depois).length) est.semBase.push(c.cc);
        est.i++; est.tentativas = 0; est.erro = "";
      } catch (e) {
        est.tentativas = (est.tentativas || 0) + 1;
        est.erro = String((e && e.message) || e).slice(0, 200);
        if (est.tentativas >= 3) { est.pulados.push({ cc: c.cc, erro: est.erro }); est.i++; est.tentativas = 0; }
        break;
      }
      await base.gravar(D, { [K_EST]: Object.assign({}, est) });
    }
    if (est.fase === "ler" && est.i >= est.ccs.length) est.fase = "gravar";
    if (est.fase === "gravar") {
      const r = await D.from("configuracoes").select("chave, valor").like("chave", PREF + "_novo/%");
      if (r.error) throw new Error(r.error.message);
      const centros = (r.data || []).map((x) => x.valor).filter((v) => v && v.cc).sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt"));
      const porEmp = {};
      centros.forEach((x) => { const id = x.empresa ? x.empresa.id : "0"; (porEmp[id] || (porEmp[id] = { id, nome: (x.empresa && x.empresa.nome) || "Sem empresa", lista: [] })).lista.push(x); });
      const empresas = Object.values(porEmp).map((E) => Object.assign(core.somarRepactuacao(E.lista), { id: E.id, nome: E.nome, ccs: E.lista.map((x) => x.cc) }))
        .sort((a, b) => b.crescimento - a.crescimento);
      const total = core.somarRepactuacao(centros);
      const bases = {};
      centros.forEach((x) => { bases[x.base] = (bases[x.base] || 0) + 1; });
      const mes = hoje.slice(0, 7);
      const doc = { mes, dia: hoje, em: new Date().toISOString(), total, empresas, centros, bases, pulados: est.pulados || [], semBase: est.semBase || [] };
      const hist = ((await base.ler(D, PREF + "_hist")) || { meses: [] });
      const meses = (hist.meses || []).filter((m) => m.mes !== mes);
      meses.push(Object.assign({ mes, dia: hoje, em: doc.em, pulados: doc.pulados.length, semBase: doc.semBase.length }, total));
      meses.sort((a, b) => b.mes.localeCompare(a.mes));
      await base.gravar(D, { [PREF + "/" + mes]: doc, [PREF + "_hist"]: { meses: meses.slice(0, 120) } });
      await D.from("configuracoes").delete().like("chave", PREF + "_novo/%");
      est.fase = "concluido"; est.concluiu = new Date().toISOString(); est.erro = "";
    }
  } finally {
    est.lockAte = 0;
    await base.gravar(D, { [K_EST]: est });
  }
  return est;
}

async function continuar(req) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 2500);
  try { await fetch(base.origem(req) + "/api/carteira-repactuacao?cont=1", { headers: { Authorization: req.headers.authorization || "" }, signal: ctrl.signal }); }
  catch (e) {} finally { clearTimeout(t); }
}

const resumir = (est) => ({ dia: est.dia, fase: est.fase || "", cc: est.i || 0, de: (est.ccs || []).length, pulados: (est.pulados || []).length, erro: est.erro || "", ocupado: !!est.ocupado, foraDoDia: !!est.foraDoDia });

async function handler(req, res) {
  if (!base.cronAutorizado(req)) return res.status(401).json({ error: "Rotina não autorizada." });
  try {
    const est = await rodar({});
    const r = resumir(est);
    if (!est.foraDoDia) console.log("[carteira-repactuacao]", JSON.stringify(r));
    if (!est.foraDoDia && !est.ocupado && !est.jaConcluido && (est.fase === "ler" || est.fase === "gravar")) await continuar(req);
    return res.status(200).json(r);
  } catch (e) {
    console.error("[carteira-repactuacao]", e);
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

/* Refazer batimento (tela): só o ADMINISTRADOR PRINCIPAL. Cada chamada roda um pedaço (~40 s); refazer=1 só na
   primeira. Compara com a leitura das 9h10 do dia (ou do dia útil anterior) guardada no Storage. */
async function refazer(req, res) {
  const quem = String(req.integraEmail || "").trim().toLowerCase();
  if (!quem) return res.status(401).json({ error: "Faça login no Integra." });
  try {
    const auth = require("../../lib/integra-auth");
    const cad = (await auth.cadastrosAtivos(quem)) || [];
    if (!cad.some((x) => auth.ehPerfilAdminPrincipal(x.perfil))) return res.status(403).json({ error: "Só o administrador principal refaz o batimento." });
    const hoje = cal.todayIsoSP();
    if (!ehPrimeiroDiaUtil(hoje)) return res.status(400).json({ error: "O batimento só pode ser refeito no 1º dia útil do mês (" + cal.primeiroDiaUtilDoMesIso(hoje).split("-").reverse().join("/") + ")." });
    const est = await rodar({ hoje, refazer: /[?&]refazer=1/.test(String(req.url || "")) });
    return res.status(200).json(resumir(est));
  } catch (e) {
    return res.status(500).json({ error: String((e && e.message) || e).slice(0, 200) });
  }
}

module.exports = handler;
module.exports.refazer = refazer;
module.exports._t = { rodar, ehPrimeiroDiaUtil, diaUtilAnterior, compararCc };
