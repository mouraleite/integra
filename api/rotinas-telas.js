/* Rotinas que rodam telas do Integra no servidor (18/12/2026).
   rotina=caixa: Fluxo de caixa diário de cada empresa gerida pelo grupo, às 7h, 11h e 15h (Brasília), com o MESMO
   cálculo da tela (js/financeiro/caixa-diario.js rodando em lib/telas-servidor.js). Para cada empresa grava a foto
   caixa_app_posicao/<empresa> ("por: Rotina automática"), que o app de gestão (Saldo caixa) e o aviso de caixa
   da tela usam. Sienge só com GET: o servidor nunca grava no Sienge.

   Rotas:
     GET /api/rotinas-telas?rotina=caixa            agendador da Vercel (CRON_SECRET).
     GET /api/rotinas-telas?rotina=caixa&force=1    refaz mesmo as empresas já feitas neste horário.
     POST /api/rotinas-telas?rotina=caixa           administrador logado no Integra (rodar agora).
   Andamento em configuracoes "rotinas_telas/caixa": { turno, feitas, erros, inicio, fim }. Se o tempo acabar antes
   da última empresa, a rotina chama a si mesma para continuar de onde parou (no máximo 3 vezes por turno). */
"use strict";
process.env.TZ = "America/Sao_Paulo";

const { supabaseAdmin } = require("../lib/supabase-admin");
const { conferirAcesso } = require("../lib/integra-auth");

const CHAVE = "rotinas_telas/caixa";
const ORCAMENTO_MS = 230000;
const MAX_CONTINUACOES = 3;

const fold = (s) => String(s || "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const hojeSP = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const horaSP = () => Number(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false })) % 24;
/** Turno do dia: 07, 11 ou 15 (o último que já começou). */
function turnoAgora() {
  const h = horaSP();
  const t = h >= 15 ? "15" : h >= 11 ? "11" : "07";
  return hojeSP() + "T" + t;
}

function cronAutorizado(req) {
  const secret = process.env.CRON_SECRET || process.env.WARMUP_SECRET;
  if (!secret) return false;
  const auth = String((req.headers && req.headers.authorization) || "");
  const q = req.query && (req.query.secret || req.query.token);
  return auth === "Bearer " + secret || String(q || "") === secret;
}

async function ehAdministrador(email) {
  const r = await supabaseAdmin().from("usuarios").select("perfil, status").or("email.eq." + email + ",login_email.eq." + email).limit(1);
  const u = r && r.data && r.data[0];
  return !!(u && fold(u.status) === "ATIVO" && /^ADMINISTRADOR( PRINCIPAL)?$/.test(fold(u.perfil)));
}

async function lerAndamento(sb) {
  const r = await sb.from("configuracoes").select("valor").eq("chave", CHAVE).maybeSingle();
  return (r && r.data && r.data.valor) || {};
}
async function gravarAndamento(sb, v) {
  const r = await sb.from("configuracoes").upsert({ chave: CHAVE, valor: v }, { onConflict: "chave" });
  if (r && r.error) console.warn("[rotinas-telas] andamento: " + r.error.message);
}

/** Chama a própria rota para continuar (sem esperar a resposta). */
function continuar(req, n) {
  const secret = process.env.CRON_SECRET || process.env.WARMUP_SECRET;
  const host = (req.headers && (req.headers["x-forwarded-host"] || req.headers.host)) || "";
  if (!secret || !host) return Promise.resolve();
  const url = "https://" + host + "/api/rotinas-telas?rotina=caixa&continuacao=" + n;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 4000);
  return fetch(url, { headers: { Authorization: "Bearer " + secret }, signal: ctl.signal })
    .catch(() => {})
    .finally(() => clearTimeout(t));
}

async function rodarCaixa(o) {
  const t0 = Date.now();
  const sb = supabaseAdmin();
  const turno = turnoAgora();
  const and = await lerAndamento(sb).catch(() => ({}));
  const mesmoTurno = and.turno === turno && !o.force;
  const feitas = new Set(mesmoTurno ? and.feitas || [] : []);
  const erros = Object.assign({}, mesmoTurno ? and.erros || {} : {});
  const continuacao = Number(o.continuacao) || 0;

  const T = require("../lib/telas-servidor");
  const w = await T.criar({ scripts: T.SCRIPTS_CAIXA });
  const App = w.FluxoCaixaDiarioApp;
  // A rotina publica as fotos ela mesma: a projeção não dispara o aviso nem o radar da tela.
  App._avisoDisparado = true;
  await App.ensureCompanies();
  const empresas = App.empresasGeridas().map((c) => ({ id: String(c.id), nome: c.name || c.nome || "" }));
  const pendentes = empresas.filter((e) => !feitas.has(e.id));
  const estado = { turno, feitas: Array.from(feitas), erros, total: empresas.length, inicio: mesmoTurno && and.inicio ? and.inicio : new Date().toISOString(), fim: null, por: o.por || "Rotina automática" };
  await gravarAndamento(sb, estado);

  let cursor = 0;
  let parou = false;
  const worker = async () => {
    while (cursor < pendentes.length) {
      if (Date.now() - t0 > ORCAMENTO_MS) { parou = true; return; }
      const e = pendentes[cursor++];
      try {
        const r = await App.projetarEmpresa(e.id);
        if (!r || r.erro) throw new Error((r && r.erro) || "sem resultado");
        const ok = await App.publicarFoto(r, true);
        if (!ok) throw new Error("não gravou a foto");
        feitas.add(e.id);
        delete erros[e.id];
      } catch (err) {
        erros[e.id] = String((err && err.message) || err).slice(0, 200);
      }
    }
  };
  await Promise.all([worker(), worker()]);

  estado.feitas = Array.from(feitas);
  estado.erros = erros;
  estado.chamadasSienge = (w._telasServidor && w._telasServidor.chamadas) || 0;
  const faltam = empresas.filter((e) => !feitas.has(e.id) && !erros[e.id]).length;
  if (!faltam) estado.fim = new Date().toISOString();
  await gravarAndamento(sb, estado);
  return { ok: true, turno, total: empresas.length, feitas: estado.feitas.length, erros, faltam, parou, continuacao, ms: Date.now() - t0 };
}

async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  const q = req.query || {};
  try {
    if (String(q.rotina || "caixa") !== "caixa") return res.status(400).json({ error: "Rotina desconhecida." });
    let por = "Rotina automática";
    if (!cronAutorizado(req)) {
      if (req.method !== "POST") return res.status(401).json({ error: "unauthorized" });
      const acesso = await conferirAcesso(req);
      const email = acesso.ok ? String(acesso.email || "").trim().toLowerCase() : "";
      if (!email) return res.status(401).json({ error: "Faça login no Integra." });
      if (!(await ehAdministrador(email))) return res.status(403).json({ error: "Só o administrador roda esta rotina." });
    }
    const force = q.force === "1" || q.force === "true";
    const continuacao = Number(q.continuacao) || 0;
    const r = await rodarCaixa({ force, continuacao, por });
    if (r.parou && r.faltam && continuacao < MAX_CONTINUACOES) await continuar(req, continuacao + 1);
    return res.status(200).json(r);
  } catch (e) {
    console.error("[rotinas-telas]", e);
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

module.exports = function (req, res) {
  const RS = require("../lib/rotinas-saude");
  return RS.ehCron(req) ? RS.rodarComRegistro("rotinas-telas?rotina=caixa", handler, req, res) : handler(req, res);
};
module.exports.config = { maxDuration: 300 };
module.exports._interno = { rodarCaixa, turnoAgora };
