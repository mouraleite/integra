/**
 * 15/12/2026: Painel semanal de pagamentos por área (e-mail de terça aos gerentes e diretores).
 * - Notas, PMP e "pago antes do mínimo": histórico do Dashboard de compras (compras_dashboard_cache_v2/<AAAA-MM>,
 *   gravado às 7h pela compras-dashboard-rotina), com as mesmas contas (js/compras/compras-indicadores.js).
 * - Anexo: follow-up das previsões PPC/PCT em aberto (bulk outcome por vencimento), com quem lançou e a marca
 *   de cobrança da semana (lib/painel-pagamentos-core.js). O Integra só avisa; não cancela nada no Sienge.
 * Configuração em configuracoes "compras/painel_semanal":
 *   { ativo: false, piloto: { dia, para, enviadoEm }, destinatarios: { email: { nome, deptos: [nome] } } }
 * Rotas: "painel-pagamentos-rotina" (cron, CRON_SECRET): terça envia o oficial (só com ativo) e, no dia do piloto,
 *        manda todas as áreas para o e-mail do piloto. "painel-pagamentos" (login): config (ADM) e teste para si.
 */
const { supabaseAdmin } = require("../../lib/supabase-admin");
const { todayIsoSP } = require("../../lib/br-calendar");
const { dados } = require("../../lib/dados-servidor");
const { cadastrosAtivos, ehPerfilAdmin } = require("../../lib/integra-auth");
const { sendMail } = require("../../lib/graph-mail");
const { xlsx } = require("../../lib/xlsx-simples");
const I = require("../../js/compras/compras-indicadores.js");
const C = require("../../lib/painel-pagamentos-core");
const { expandir } = require("./compras-dashboard-rotina")._t;

const CFG = "compras/painel_semanal";
const FOTOS = "compras/painel_semanal_fotos/";
const CACHE = "compras_dashboard_cache_v2";
const BULK = "https://api.sienge.com.br/mouraleite/public/api/bulk-data/v1/outcome";
const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dias = (v) => (v == null || !Number.isFinite(v) ? "—" : v.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " d");
const dt = (iso) => { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ""; };
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const nomeMes = (ym) => MESES[Number(ym.slice(5, 7)) - 1] + "/" + ym.slice(2, 4);
const somaDias = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

async function lerCfg(D, chave) {
  const r = await D.from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  return (r.data && r.data.valor) || null;
}
async function gravarCfg(D, chave, valor) {
  const r = await D.from("configuracoes").upsert({ chave, valor }, { onConflict: "chave" });
  if (r.error) throw new Error(r.error.message);
}

/* ---------- notas (histórico do Dashboard de compras) ---------- */
async function politica() {
  const N = dados().DadosNucleo;
  let pol = {}, prazo = "{}";
  try { const s = await N.lerConfig(I.DOC, I.COLECAO, { fresco: true }); if (s && (typeof s.exists === "function" ? s.exists() : s.exists)) pol = s.data() || {}; } catch (e) {}
  try { const g = await N.lerConfig("global", undefined, { fresco: true }); if (g && (typeof g.exists === "function" ? g.exists() : g.exists)) prazo = (g.data() || {}).crm_compras_prazo_lancamento_v1 || "{}"; } catch (e) {}
  return { pol: I.lerPolitica(pol), prazo: I.lerPrazo(prazo) };
}
async function documentos(D, hoje, o) {
  const meses = []; for (let k = 12; k >= 0; k--) meses.push(C.somaMeses(hoje.slice(0, 7), -k));
  const r = await D.from("configuracoes").select("chave, valor").in("chave", meses.map((m) => CACHE + "/" + m));
  if (r.error) throw new Error(r.error.message);
  const linhas = [];
  (r.data || []).forEach((x) => {
    let v = x.valor; if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
    let cru = []; try { cru = JSON.parse((v && v.payload) || "[]"); } catch (e) { cru = []; }
    (Array.isArray(cru) ? cru : []).forEach((a) => { const l = expandir(a); if (l && l.registered) linhas.push(l); });
  });
  const P = (o && o.politica) || await politica();
  return I.documentos(linhas, P.pol, P.prazo);
}

/* ---------- previsões PPC/PCT (bulk outcome por vencimento) ---------- */
function authHeader() {
  const u = process.env.SIENGE_API_USER || "", p = process.env.SIENGE_API_PASSWORD || "";
  return "Basic " + Buffer.from(u + ":" + p).toString("base64");
}
async function outcome(a, b, o, nivel) {
  const f = (o && o.fetch) || fetch;
  const url = `${BULK}?startDate=${a}&endDate=${b}&selectionType=D&correctionIndexerId=0&correctionDate=2023-01-01&withAuthorizations=false`;
  let r;
  for (let i = 0; i < 3; i++) { r = await f(url, { headers: { Authorization: authHeader(), Accept: "application/json" } }); if (r.status !== 429) break; await new Promise((x) => setTimeout(x, 4000 * (i + 1))); }
  if (r.status >= 500 && (nivel || 0) < 5 && a < b) {
    const meio = somaDias(a, Math.floor((Date.parse(b) - Date.parse(a)) / 86400000 / 2));
    return (await outcome(a, meio, o, (nivel || 0) + 1)).concat(await outcome(somaDias(meio, 1), b, o, (nivel || 0) + 1));
  }
  if (!r.ok) throw new Error("Sienge respondeu " + r.status + " nas previsões");
  const j = await r.json().catch(() => ({}));
  return (j && j.data) || (Array.isArray(j) ? j : []);
}
async function lerPrevisoes(hoje, o) {
  const fim = somaDias(hoje, 30);
  let ini = somaDias(hoje, -365);
  const bills = [];
  while (ini <= fim) { const ate = somaDias(ini, 119) > fim ? fim : somaDias(ini, 119); bills.push(...await outcome(ini, ate, o, 0)); ini = somaDias(ate, 1); }
  return C.previsoes(bills, hoje, 30);
}

/* ---------- e-mail ---------- */
const COR = "#105436";
function blocoArea(nome, R, prevArea) {
  const m = R.mes, s = R.semanaAtual;
  const tdN = "padding:6px 8px;border-bottom:1px solid #e5e7eb;text-align:right;";
  const tdT = "padding:6px 8px;border-bottom:1px solid #e5e7eb;";
  const kpi = (rot, val, sub, cor) => `<td style="padding:10px 12px;background:#f7faf8;border:1px solid #e3ece6;border-radius:8px;width:25%;vertical-align:top;"><div style="font-size:11px;color:#64748b;">${rot}</div><div style="font-size:18px;font-weight:700;color:${cor || "#0f172a"};">${val}</div><div style="font-size:11px;color:#64748b;">${sub || ""}</div></td>`;
  return `<div style="margin:18px 0 8px;font-size:15px;font-weight:700;color:${COR};border-bottom:2px solid ${COR};padding-bottom:4px;">${esc(nome)}</div>
  <table style="width:100%;border-collapse:separate;border-spacing:6px;"><tr>
    ${kpi("Notas no mês", m.n, brl(m.valor) + ` · ${s.n} nesta semana`)}
    ${kpi("Prazo médio de pagamento", dias(m.pag), "média ponderada pelo valor")}
    ${kpi("Dentro da política", m.dentroPct == null ? "—" : Math.round(m.dentroPct) + "%", `${m.fora} fora do prazo`)}
    ${kpi("Pagas antes do mínimo", m.antes, "no mês", m.antes ? "#b91c1c" : "#15803d")}
  </tr></table>
  ${R.semanas.length > 1 ? `<div style="font-size:12px;margin:6px 0 2px;color:#334155;font-weight:700;">Mês semana a semana (acumulado)</div>
  <table style="width:100%;border-collapse:collapse;font-size:12px;"><tr style="background:#f1f5f9;"><th style="${tdT}text-align:left;">Semana</th><th style="${tdN}">Notas na semana</th><th style="${tdN}">Acumulado</th><th style="${tdN}">PMP acumulado</th><th style="${tdN}">Antes do mínimo (acum.)</th></tr>
  ${R.semanas.map((w) => `<tr><td style="${tdT}">${dt(w.de).slice(0, 5)} a ${dt(w.ate).slice(0, 5)}</td><td style="${tdN}">${w.semana.n}</td><td style="${tdN}">${w.acumulado.n} · ${brl(w.acumulado.valor)}</td><td style="${tdN}">${dias(w.acumulado.pag)}</td><td style="${tdN}${w.acumulado.antes ? "color:#b91c1c;font-weight:700;" : ""}">${w.acumulado.antes}</td></tr>`).join("")}</table>` : ""}
  ${prevArea && prevArea.length ? `<div style="font-size:12px;margin:8px 0 2px;color:#9a3412;"><b>${prevArea.length} pedido(s)/contrato(s) sem nota</b> · ${brl(prevArea.reduce((t, p) => t + p.valor, 0))}${prevArea.filter((p) => p.sit === "cancelar").length ? ` · <b style="color:#b91c1c;">${prevArea.filter((p) => p.sit === "cancelar").length} serão cancelados</b>` : ""} (detalhe no anexo)</div>` : ""}
  ${R.antesDoMes.length ? `<div style="font-size:12px;margin:6px 0 2px;color:#b91c1c;font-weight:700;">Pagas antes do prazo mínimo de processamento</div>
  <table style="width:100%;border-collapse:collapse;font-size:12px;"><tr style="background:#fef2f2;"><th style="${tdT}text-align:left;">Documento</th><th style="${tdT}text-align:left;">Fornecedor</th><th style="${tdN}">Valor</th><th style="${tdN}">Lançada</th><th style="${tdN}">Paga</th><th style="${tdN}">Mínimo</th></tr>
  ${R.antesDoMes.map((d) => `<tr><td style="${tdT}">${esc(d.doc)} ${esc(d.numero)}</td><td style="${tdT}">${esc(d.credor)}</td><td style="${tdN}">${brl(d.valor)}</td><td style="${tdN}">${dt(d.lanc)}</td><td style="${tdN}">${dt(d.pago)}</td><td style="${tdN}">${dt(d.minimo)}</td></tr>`).join("")}</table>` : ""}
  <div style="font-size:12px;margin:10px 0 2px;color:#334155;font-weight:700;">Últimos 12 meses</div>
  <table style="width:100%;border-collapse:collapse;font-size:12px;"><tr style="background:${COR};color:#fff;"><th style="padding:6px 8px;text-align:left;">Mês</th><th style="padding:6px 8px;text-align:right;">Notas</th><th style="padding:6px 8px;text-align:right;">Valor</th><th style="padding:6px 8px;text-align:right;">Lançamento</th><th style="padding:6px 8px;text-align:right;">PMP</th><th style="padding:6px 8px;text-align:right;">Na política</th><th style="padding:6px 8px;text-align:right;">Antes do mínimo</th></tr>
  ${R.meses.slice().reverse().map((x, i) => `<tr style="background:${i % 2 ? "#f8fafc" : "#fff"};"><td style="${tdT}">${nomeMes(x.mes)}</td><td style="${tdN}">${x.n}</td><td style="${tdN}">${brl(x.valor)}</td><td style="${tdN}">${dias(x.lanc)}</td><td style="${tdN}">${dias(x.pag)}</td><td style="${tdN}">${x.dentroPct == null ? "—" : Math.round(x.dentroPct) + "%"}</td><td style="${tdN}${x.antes ? "color:#b91c1c;font-weight:700;" : ""}">${x.antes}</td></tr>`).join("")}</table>`;
}
function resumoPrev(L) {
  const venc = L.filter((p) => p.dias > 0), cancelar = L.filter((p) => p.sit === "cancelar");
  return `<div style="background:#fff7ed;border-left:4px solid #f97316;padding:10px 14px;margin:14px 0;font-size:13px;">
    <b>Pedidos e contratos sem nota (previsões): ${L.length}</b> · ${brl(L.reduce((s, p) => s + p.valor, 0))}<br>
    ${venc.length} já venceram${cancelar.length ? ` · <b style="color:#b91c1c;">${cancelar.length} serão cancelados por falta de atualização</b>` : ""}.<br>
    Lista completa no anexo: remarque a data no Sienge ou cancele a previsão.</div>`;
}
function htmlEmail(titulo, intro, blocos, prevHtml, hoje) {
  return `<div style="font-family:Arial,sans-serif;color:#1c2e24;font-size:13px;line-height:1.45;max-width:860px;">
    <div style="background:${COR};color:#fff;padding:14px 18px;border-radius:10px 10px 0 0;"><div style="font-size:18px;font-weight:700;">${esc(titulo)}</div><div style="font-size:12px;opacity:.85;">Posição de ${dt(hoje)} · mês acumulado e últimos 12 meses</div></div>
    <div style="padding:6px 4px;">${intro}${prevHtml}${blocos}
    <p style="color:#64748b;font-size:11px;margin-top:16px;">PMP = prazo médio de pagamento (emissão → pagamento das parcelas). "Antes do mínimo" = 1º pagamento antes do prazo mínimo de processamento (calendário de Compras › Configurações). Mês = data de lançamento no Sienge. Envio automático do Integra · Moura Leite.</p></div></div>`;
}
function anexo(L, hoje) {
  const buf = xlsx([{ nome: "Follow-up", titulo: "Pedidos e contratos sem nota · posição " + dt(hoje), colunas: [
    { tit: "Situação", larg: 34 }, { tit: "Tipo", larg: 16 }, { tit: "Nº", larg: 10 }, { tit: "Fornecedor", larg: 34 }, { tit: "Obra / centro de custo", larg: 30 },
    { tit: "Departamento", larg: 24 }, { tit: "Lançado por", larg: 22 }, { tit: "Lançado em", larg: 12, tipo: "data" }, { tit: "Vencimento", larg: 12, tipo: "data" },
    { tit: "Dias vencido", larg: 10, tipo: "num" }, { tit: "Valor em aberto", larg: 16, tipo: "brl" }],
    linhas: L.map((p) => [C.SIT_TXT[p.sit] || "", p.tipoNome, p.numero, p.credor, p.obra, p.depts.join(", "), p.criadoPor, p.lancado, p.venc, p.dias > 0 ? p.dias : 0, p.valor]) }]);
  return { name: "Follow-up previsoes " + hoje + ".xlsx", contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", contentBytes: Buffer.from(buf).toString("base64") };
}

/** Monta e envia. modo: "oficial" | "piloto" | "teste". */
async function montarEEnviar(o) {
  const D = o.db || supabaseAdmin();
  const hoje = o.hoje || todayIsoSP();
  const cfg = (await lerCfg(D, CFG)) || {};
  const docs = await documentos(D, hoje, o);
  let prev = await lerPrevisoes(hoje, o);
  const semana = C.chaveSemana(hoje);
  const ant = await D.from("configuracoes").select("chave, valor").like("chave", FOTOS + "%").order("chave", { ascending: false }).limit(3);
  const fotoAnt = ((ant.data || []).find((x) => x.chave < FOTOS + semana) || {}).valor || {};
  prev = C.marcar(prev, fotoAnt);
  const enviar = o.enviar || sendMail;
  const enviados = [];
  const todasAreas = [...new Set(docs.flatMap((d) => (d.depts || []).map((x) => x.name)).concat(prev.flatMap((p) => p.depts)))].filter(Boolean).sort((a, b) => a.localeCompare(b, "pt-BR"));
  const montar = (areas, para, titulo, intro) => {
    const set = new Set(areas.map(C.fold));
    const blocos = areas.map((a) => {
      const R = C.resumoArea(docs, new Set([C.fold(a)]), hoje);
      const pa = prev.filter((p) => p.depts.some((d) => C.fold(d) === C.fold(a)));
      return R.meses.some((m) => m.n) || pa.length ? blocoArea(a, R, pa) : "";
    }).join("");
    const L = prev.filter((p) => p.depts.some((d) => set.has(C.fold(d))) || (!p.depts.length && o.modo !== "oficial"));
    return { to: para, subject: titulo, html: htmlEmail(titulo, intro, blocos, resumoPrev(L), hoje), attachments: [anexo(L, hoje)], _n: L.length };
  };
  if (o.modo === "oficial") {
    for (const [email, d] of Object.entries(cfg.destinatarios || {})) {
      if (!d || !(d.deptos || []).length) continue;
      const m = montar(d.deptos, [email], "Pagamentos da sua área · semana de " + dt(C.inicioSemana(hoje)), `<p>Olá${d.nome ? ", " + esc(String(d.nome).split(" ")[0]) : ""}. Este é o resumo semanal dos pagamentos das áreas: <b>${esc(d.deptos.join(", "))}</b>.</p>`);
      await enviar(m); enviados.push({ para: email, previsoes: m._n });
    }
  } else {
    const para = o.modo === "piloto" ? ((cfg.piloto && cfg.piloto.para) || "israel@mouraleite.com.br") : o.para;
    const m = montar(todasAreas, [para], (o.modo === "piloto" ? "[Piloto] " : "[Teste] ") + "Painel semanal de pagamentos · todas as áreas",
      `<p>Envio de análise com <b>todas as áreas</b> (${todasAreas.length}). O envio oficial às terças sai para cada gerente só com as áreas dele, depois do seu OK.</p>`);
    await enviar(m); enviados.push({ para, previsoes: m._n, areas: todasAreas.length });
  }
  if (o.modo !== "teste") await gravarCfg(D, FOTOS + semana, C.foto(prev));
  return { modo: o.modo, hoje, enviados, previsoes: prev.length, notas: docs.length };
}

async function rotina(o) {
  const D = o.db || supabaseAdmin();
  const hoje = o.hoje || todayIsoSP();
  const cfg = (await lerCfg(D, CFG)) || {};
  const out = [];
  const pil = cfg.piloto || {};
  if (pil.dia === hoje && !pil.enviadoEm) {
    out.push(await montarEEnviar(Object.assign({}, o, { db: D, hoje, modo: "piloto" })));
    cfg.piloto = Object.assign({}, pil, { enviadoEm: new Date().toISOString() });
    await gravarCfg(D, CFG, cfg);
  }
  const terca = new Date(hoje + "T12:00:00Z").getUTCDay() === 2;
  if (terca && cfg.ativo && cfg.ultimoOficial !== hoje) {
    out.push(await montarEEnviar(Object.assign({}, o, { db: D, hoje, modo: "oficial" })));
    cfg.ultimoOficial = hoje;
    await gravarCfg(D, CFG, cfg);
  }
  return out;
}

function cronAutorizado(req) {
  const s = process.env.CRON_SECRET || process.env.WARMUP_SECRET || "";
  return !!s && String((req.headers && req.headers.authorization) || "") === "Bearer " + s;
}
function lerCorpo(req) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  return new Promise((resolve, reject) => { const p = []; req.on("data", (c) => p.push(c)); req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(p).toString("utf8") || "{}")); } catch (e) { reject(new Error("JSON inválido.")); } }); req.on("error", reject); });
}
async function ehAdmin(email) {
  const cad = await cadastrosAtivos(email);
  return Array.isArray(cad) && cad.some((x) => ehPerfilAdmin(x.perfil || x.profile_name));
}

async function handler(req, res) {
  const rotinaUrl = String(req.url || "").includes("painel-pagamentos-rotina");
  try {
    if (rotinaUrl) {
      if (!cronAutorizado(req)) return res.status(401).json({ error: "Rotina não autorizada." });
      const r = await rotina({});
      console.log("[painel-pagamentos]", JSON.stringify(r.map((x) => ({ modo: x.modo, enviados: x.enviados.length, previsoes: x.previsoes }))));
      return res.status(200).json({ ok: true, rodadas: r });
    }
    const email = String(req.integraEmail || "").toLowerCase().trim();
    if (!email) return res.status(401).json({ error: "Faça login no Integra." });
    if (!(await ehAdmin(email))) return res.status(403).json({ error: "Só o administrador configura o painel semanal." });
    const D = supabaseAdmin();
    if (req.method === "GET") {
      const cfg = (await lerCfg(D, CFG)) || { ativo: false, destinatarios: {} };
      const docs = await documentos(D, todayIsoSP());
      const deptos = [...new Set(docs.flatMap((d) => (d.depts || []).map((x) => x.name)))].filter(Boolean).sort((a, b) => a.localeCompare(b, "pt-BR"));
      return res.status(200).json({ cfg, deptos });
    }
    const b = await lerCorpo(req);
    if (b.acao === "salvar") {
      const atual = (await lerCfg(D, CFG)) || {};
      const dest = {};
      Object.entries(b.destinatarios || {}).forEach(([e, d]) => { const k = String(e).toLowerCase().trim(); if (/^[^@\s]+@[^@\s]+$/.test(k) && d) dest[k] = { nome: String(d.nome || "").slice(0, 80), deptos: (d.deptos || []).map(String).slice(0, 60) }; });
      await gravarCfg(D, CFG, Object.assign({}, atual, { ativo: !!b.ativo, destinatarios: dest }));
      return res.status(200).json({ ok: true });
    }
    if (b.acao === "teste") return res.status(200).json(await montarEEnviar({ modo: "teste", para: email }));
    return res.status(400).json({ error: "Ação desconhecida." });
  } catch (e) {
    console.error("[painel-pagamentos] " + require("../../lib/erro-curto").erroCurto(e));
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

module.exports = handler;
module.exports._t = { montarEEnviar, rotina, blocoArea, htmlEmail };
