/* 30/12/2026 (pedido do Israel: "leve a montagem do sprint para o servidor").
   O Sprint diário é montado aqui, sem navegador aberto, com o mesmo código do botão
   (js/cobranca/dashboard-inadimplencia.js, gerarRelatorioDiarioPdf({ servidor: true })), rodando no motor de telas
   (lib/telas-servidor.js). O PDF sai do Chromium da Vercel e o cartão vai ao chat Cobrança pelo mesmo envio do botão
   (api/_lib/sprint-teams.js → publicar).

     GET /api/sprint-servidor              rotina (CRON_SECRET), a cada 10 min das 8h às 12h50 em dia útil.
     GET /api/sprint-servidor?forcar=1     monta agora mesmo que o de hoje já tenha saído (ensaio ou ligado).

   Segurança: os scripts rodam com um cliente Supabase que só lê (lib/dados-servidor.js somenteLeitura); no modo ligado
   só a tabela inadimplencia_snapshots grava (a base do dia, igual ao botão). Sienge só GET. O webhook do Teams fica
   só na variável TEAMS_SPRINT_WEBHOOK. */
"use strict";
const core = require("../lib/sprint-servidor-core");
const cal = require("../lib/br-calendar");

const ORIGEM = "https://integra-mouraleite.vercel.app/";
const ENSAIO = "cobranca/sprint_servidor_ensaio";
const FALHA = "cobranca/sprint_servidor_falha";
const FONTES = [
  "https://raw.githubusercontent.com/notofonts/notofonts.github.io/main/fonts/NotoSans/hinted/ttf/NotoSans-Regular.ttf",
  "https://raw.githubusercontent.com/notofonts/notofonts.github.io/main/fonts/NotoSans/hinted/ttf/NotoSans-Bold.ttf"
];

function cronAutorizado(req) {
  const secret = process.env.CRON_SECRET || process.env.WARMUP_SECRET;
  if (!secret) return false;
  const auth = String((req.headers && req.headers.authorization) || "");
  const q = req.query && (req.query.secret || req.query.token);
  return auth === "Bearer " + secret || String(q || "") === secret;
}

async function pdfDoHtml(html) {
  // 30/12/2026: puppeteer-core e @sparticuz/chromium são ESM nas versões atuais: require() dava ERR_REQUIRE_ESM.
  // Caminhos literais para o empacotador da Vercel incluir os módulos na função.
  const padrao = (m) => (m && m.default) || m;
  const puppeteer = padrao(await import("puppeteer-core"));
  let b;
  if (process.env.DIAG_CHROME_PATH) {
    b = await puppeteer.launch({ executablePath: process.env.DIAG_CHROME_PATH, headless: true, args: ["--no-sandbox"] });
  } else {
    const chromium = padrao(await import("@sparticuz/chromium"));
    for (const f of FONTES) { try { await chromium.font(f); } catch (e) {} }
    b = await puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: true });
  }
  try {
    const page = await b.newPage();
    await page.setViewport({ width: 1100, height: 1400 });
    await page.setContent(core.htmlParaImpressao(html, ORIGEM), { waitUntil: "networkidle0", timeout: 30000 }).catch(() => {});
    await page.setViewport({ width: 1100, height: 200 });
    const altura = await page.evaluate(() => Math.ceil(Math.max(document.body.scrollHeight, document.body.offsetHeight)));
    const pdf = await page.pdf({ width: "1100px", height: Math.max(500, altura + 20) + "px", printBackground: true, pageRanges: "1" });
    return Buffer.from(pdf);
  } finally {
    await b.close().catch(() => {});
  }
}

/** PDF de várias páginas A4 deitado (relatório de Início de contratos). */
async function pdfDasPaginas(paginas) {
  const padrao = (m) => (m && m.default) || m;
  const puppeteer = padrao(await import("puppeteer-core"));
  let b;
  if (process.env.DIAG_CHROME_PATH) {
    b = await puppeteer.launch({ executablePath: process.env.DIAG_CHROME_PATH, headless: true, args: ["--no-sandbox"] });
  } else {
    const chromium = padrao(await import("@sparticuz/chromium"));
    for (const f of FONTES) { try { await chromium.font(f); } catch (e) {} }
    b = await puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: true });
  }
  try {
    const page = await b.newPage();
    await page.setViewport({ width: 1122, height: 793 });
    await page.setContent(core.htmlDasPaginas(paginas, ORIGEM), { waitUntil: "networkidle0", timeout: 30000 }).catch(() => {});
    const pdf = await page.pdf({ width: "1122px", height: "793px", printBackground: true, preferCSSPageSize: true });
    return Buffer.from(pdf);
  } finally {
    await b.close().catch(() => {});
  }
}

const INICIO_CFG = "cobranca/inicio_teams_config";
const INICIO_ULT = "cobranca/inicio_teams_ultimo";
const INICIO_ENSAIO = "cobranca/inicio_servidor_ensaio";

/** Início de contratos: monta no motor de telas (a mesma função do botão) e devolve páginas + texto. */
async function montarInicio(o) {
  process.env.TZ = "America/Sao_Paulo";
  const D = require("../lib/dados-servidor");
  const T = require("../lib/telas-servidor");
  const { supabaseAdmin } = require("../lib/supabase-admin");
  const bloqueios = [];
  const sbLeitura = D.somenteLeitura(o.sb || supabaseAdmin(), { tabelas: [], bloqueios });
  const t0 = Date.now();
  const w = await T.criar({ scripts: T.scriptsDoIndex(), dados: D.montar(sbLeitura), tolerante: true, usuario: "Início de contratos automático" });
  if (typeof w.gerarMapaZeropaidPDF !== "function") return { erro: "o relatório de início de contratos não carregou no servidor", scriptsComErro: Object.keys(w._telasErros || {}) };
  const r = (await w.gerarMapaZeropaidPDF({ servidor: true })) || {};
  return Object.assign({}, r, { ms: Date.now() - t0, bloqueios: bloqueios.slice(0, 30), scriptsComErro: Object.keys(w._telasErros || {}) });
}

async function rodarInicio(o) {
  o = o || {};
  const { supabaseAdmin } = require("../lib/supabase-admin");
  const ST = require("./_lib/sprint-teams");
  const sb = o.sb || supabaseAdmin();
  const agora = new Date();
  const hoje = cal.todayIsoSP(agora);
  const horaSP = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }).format(agora));
  const cfg = (await ST.lerCfg(sb, INICIO_CFG)) || {};
  const modo = core.modoDe(cfg);
  const ult = await ST.lerCfg(sb, INICIO_ULT);
  const ens = await ST.lerCfg(sb, INICIO_ENSAIO);
  const seg = core.segundaDaSemana(hoje);
  let jaUtil = false;
  for (let d = seg; d < hoje; d = new Date(Date.parse(d + "T12:00:00Z") + 86400000).toISOString().slice(0, 10)) {
    if (cal.isBusinessDaySP(new Date(d + "T15:00:00Z"))) { jaUtil = true; break; }
  }
  const dec = o.forcar ? { acao: "gerar", semana: seg } : core.decidirInicio({
    modo, diaUtil: cal.isBusinessDaySP(agora), horaSP, hoje, jaUtilNaSemana: jaUtil,
    ultSemana: ult && ult.semana, ensaioSemana: ens && ens.semana
  });
  if (dec.acao !== "gerar") return { rel: "inicio", modo, acao: dec.acao, motivo: dec.motivo };
  const r = await montarInicio({ sb });
  if (r.erro || !Array.isArray(r.paginas) || !r.paginas.length) {
    return { rel: "inicio", modo, acao: "falhou", erro: r.erro || "sem páginas", detalhe: r.detalhe || "", scriptsComErro: r.scriptsComErro };
  }
  const pdf = await pdfDasPaginas(r.paginas);
  const texto = String(r.textoResumo || "📊 *Início de contratos · " + hoje.split("-").reverse().join("/") + "*");
  if (modo !== "ligado") {
    const caminho = "sprint/ensaio/inicio-" + hoje + ".pdf";
    const up = await sb.storage.from("arquivos").upload(caminho, pdf, { contentType: "application/pdf", upsert: true });
    if (up.error) throw new Error(up.error.message);
    await ST.gravarCfg(sb, INICIO_ENSAIO, { semana: seg, dia: hoje, quando: new Date().toISOString(), arquivo: caminho, texto, ms: r.ms,
      paginas: r.paginas.length, bytes: pdf.length, bloqueios: r.bloqueios, scriptsComErro: r.scriptsComErro });
    return { rel: "inicio", modo, acao: "ensaio", arquivo: caminho, paginas: r.paginas.length, ms: r.ms };
  }
  const hook = String(process.env.TEAMS_SPRINT_WEBHOOK || "");
  if (!/^https:\/\//.test(hook)) return { rel: "inicio", modo, acao: "falhou", erro: "webhook do Teams não configurado" };
  const pub = await ST.publicar({ sb, hook, texto, pdf, prefixo: "inicio-contratos", rotulo: "Abrir o relatório (PDF)", marcar: false, por: "servidor", auto: true, servidor: true });
  if (pub.recusado) throw new Error("O Teams recusou a mensagem (" + pub.recusado + ")");
  await ST.gravarCfg(sb, INICIO_ULT, { semana: seg, dia: hoje, quando: new Date().toISOString(), por: "servidor" });
  return { rel: "inicio", modo, acao: "enviado", paginas: r.paginas.length, ms: r.ms };
}

/** Monta o Sprint no motor de telas. gravar=true libera só a base do dia (inadimplencia_snapshots). */
async function montar(o) {
  process.env.TZ = "America/Sao_Paulo";
  const D = require("../lib/dados-servidor");
  const T = require("../lib/telas-servidor");
  const { supabaseAdmin } = require("../lib/supabase-admin");
  const bloqueios = [];
  const sbLeitura = o.dados ? null : D.somenteLeitura(o.sb || supabaseAdmin(), { tabelas: o.gravar ? ["inadimplencia_snapshots"] : [], bloqueios });
  const dados = o.dados || D.montar(sbLeitura);
  const t0 = Date.now();
  const w = await T.criar({ scripts: T.scriptsDoIndex(), dados, tolerante: true, usuario: "Sprint automático" });
  if (!w.DashboardInadimplencia || typeof w.DashboardInadimplencia.gerarRelatorioDiarioPdf !== "function") {
    return { erro: "o módulo do Sprint não carregou no servidor", scriptsComErro: w._telasErros };
  }
  const r = (await w.DashboardInadimplencia.gerarRelatorioDiarioPdf({ servidor: true, semGravar: !o.gravar })) || {};
  return Object.assign(r, { ms: Date.now() - t0, bloqueios: bloqueios.slice(0, 30), scriptsComErro: Object.keys(w._telasErros || {}) });
}

async function rodar(o) {
  o = o || {};
  const { supabaseAdmin } = require("../lib/supabase-admin");
  const ST = require("./_lib/sprint-teams");
  const sb = o.sb || supabaseAdmin();
  const agora = new Date();
  const hoje = cal.todayIsoSP(agora);
  const dataBr = hoje.split("-").reverse().join("/");
  const horaSP = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }).format(agora));
  const cfg = (await ST.lerCfg(sb, ST.CFG)) || {};
  const modo = core.modoDe(cfg);
  const rel = await ST.lerCfg(sb, "config/webro_relatorio_detalhado");
  const ult = await ST.lerCfg(sb, ST.ULT);
  const ens = await ST.lerCfg(sb, ENSAIO);
  const dec = o.forcar ? { acao: "gerar" } : core.decidir({
    modo, diaUtil: cal.isBusinessDaySP(agora), horaSP, hoje,
    diaWebro: rel && rel.quando ? cal.todayIsoSP(new Date(rel.quando)) : "",
    ultDia: ult && ult.dia, ensaioDia: ens && ens.dia
  });
  if (dec.acao !== "gerar") return { modo, acao: dec.acao, motivo: dec.motivo };

  const ligado = modo === "ligado";
  const r = await montar({ sb, gravar: ligado });
  if (r.erro || !r.html) {
    const res = { modo, acao: "falhou", erro: r.erro || "sem html", detalhe: r.detalhe || "", scriptsComErro: r.scriptsComErro };
    const falha = await ST.lerCfg(sb, FALHA);
    const hook = String(process.env.TEAMS_SPRINT_WEBHOOK || "");
    if (core.deveAvisarFalha({ modo, horaSP, hoje, falhaDia: falha && falha.dia }) && /^https:\/\//.test(hook)) {
      const st = await ST.postar(hook, require("../lib/sprint-teams-core").corpoWebhook(core.textoFalha(dataBr, r.erro, r.detalhe), ""));
      if (!st) { await ST.gravarCfg(sb, FALHA, { dia: hoje, quando: new Date().toISOString(), erro: r.erro }); res.avisado = true; }
    }
    return res;
  }
  const pdf = await pdfDoHtml(r.html);
  if (!ligado) {
    const caminho = "sprint/ensaio/sprint-" + hoje + ".pdf";
    const up = await sb.storage.from("arquivos").upload(caminho, pdf, { contentType: "application/pdf", upsert: true });
    if (up.error) throw new Error(up.error.message);
    await ST.gravarCfg(sb, ENSAIO, { dia: hoje, quando: new Date().toISOString(), arquivo: caminho, texto: r.teamsText, ms: r.ms,
      bytes: pdf.length, bloqueios: r.bloqueios, scriptsComErro: r.scriptsComErro });
    return { modo, acao: "ensaio", arquivo: caminho, ms: r.ms, bloqueios: r.bloqueios.length, scriptsComErro: r.scriptsComErro.length };
  }
  const hook = String(process.env.TEAMS_SPRINT_WEBHOOK || "");
  if (!/^https:\/\//.test(hook)) return { modo, acao: "falhou", erro: "webhook do Teams não configurado" };
  const pub = await ST.publicar({ sb, hook, texto: r.teamsText, pdf, por: "servidor", auto: true, servidor: true });
  if (pub.recusado) throw new Error("O Teams recusou a mensagem (" + pub.recusado + ")");
  return { modo, acao: "enviado", ms: r.ms, bloqueios: r.bloqueios.length };
}

async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  try {
    if (!cronAutorizado(req)) return res.status(401).json({ error: "unauthorized" });
    const q = req.query || {};
    const forcar = q.forcar === "1" || q.forcar === "true";
    const r = q.rel === "inicio" ? await rodarInicio({ forcar }) : await rodar({ forcar });
    console.log("[sprint-servidor] " + JSON.stringify(r).slice(0, 600));
    return res.status(200).json(r);
  } catch (e) {
    console.error("[sprint-servidor]", e);
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

module.exports = function (req, res) {
  const RS = require("../lib/rotinas-saude");
  return RS.ehCron(req) ? RS.rodarComRegistro("sprint-servidor", handler, req, res) : handler(req, res);
};
module.exports.config = { maxDuration: 300 };
module.exports._interno = { rodar, montar, pdfDoHtml };
