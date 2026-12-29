/* Avisos com PDF pelo push do app (15/12/2026).
   O relatório pedido (PDF) fica em configuracoes "avisos_pdf/<token>":
     { email, titulo, corpo, pdf (base64), nome, criadoEm, enviadoEm }
   - "aviso-pdf-rotina" (cron a cada 10 min, CRON_SECRET): manda o push "concluído" para os aparelhos do e-mail e marca
     enviadoEm. Também prepara os dados pedidos em "avisos/transf_avare_pedido" (movimentos do Sienge, que só o servidor lê).
   - "aviso-pdf?t=<token>" (sem login): abre o PDF. O token (32 bytes aleatórios) só vai no push para os aparelhos da
     própria pessoa; o link vale 7 dias. Nada aparece em tela do app: só a notificação. */
const { supabaseAdmin } = require("../../lib/supabase-admin");
const push = require("../../lib/push");

const PREFIXO = "avisos_pdf/";
const VALIDADE_MS = 7 * 864e5;
const PEDIDO_AVARE = "avisos/transf_avare_pedido", DADOS_AVARE = "avisos/transf_avare_dados";

function authorized(req) {
  const secret = process.env.CRON_SECRET || process.env.WARMUP_SECRET;
  if (!secret) return false;
  const auth = String((req.headers && req.headers.authorization) || "");
  return auth === "Bearer " + secret;
}
function json(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}
async function ler(D, chave) {
  const r = await D.from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  return (r.data && r.data.valor) || null;
}
async function gravar(D, chave, valor) {
  const r = await D.from("configuracoes").upsert({ chave, valor, atualizado_em: new Date().toISOString(), atualizado_por: "aviso-pdf" }, { onConflict: "chave" });
  if (r.error) throw new Error(r.error.message);
}

/** Push dos PDFs ainda não avisados. */
async function enviarPendentes(o) {
  o = o || {};
  const D = o.db || supabaseAdmin();
  const r = await D.from("configuracoes").select("chave, email:valor->>email, titulo:valor->>titulo, corpo:valor->>corpo, enviadoEm:valor->>enviadoEm, criadoEm:valor->>criadoEm").like("chave", PREFIXO + "%");
  if (r.error) throw new Error(r.error.message);
  const out = [];
  for (const a of r.data || []) {
    if (a.enviadoEm || !a.email) continue;
    if (Date.now() - Date.parse(a.criadoEm || 0) > VALIDADE_MS) continue;
    const token = a.chave.slice(PREFIXO.length);
    const env = await (o.enviar || push.enviar)(a.email, { titulo: a.titulo || "Relatório pronto", corpo: a.corpo || "Toque para abrir o PDF.", url: "/api/aviso-pdf?t=" + token, tag: "aviso-" + token.slice(0, 12) }, { db: o.dbPush });
    out.push({ token: token.slice(0, 6), enviados: env.enviados, erro: env.erro || (env.semChaves ? "sem chaves" : undefined) });
    if (env.enviados > 0) {
      const v = await ler(D, a.chave);
      await gravar(D, a.chave, Object.assign({}, v, { enviadoEm: new Date().toISOString(), aparelhos: env.enviados }));
    }
  }
  return out;
}

/** Transferência Avaré x MLDU: movimentos da empresa 1 de 01/11 até hoje, conta do js/financeiro/transf-avare.js.
    Grava só títulos, credores (fornecedores), datas e valores. */
async function prepararAvare(o) {
  o = o || {};
  const D = o.db || supabaseAdmin();
  const pedido = await ler(D, PEDIDO_AVARE);
  if (!pedido || pedido.feitoEm) return null;
  const Core = require("../../js/financeiro/transf-avare.js");
  const { bulk, semRepetir } = require("./repasse-estimativa")._t;
  const Cal = require("../../lib/br-calendar");
  const hoje = Cal.todayIsoSP(new Date());
  let conf = null;
  try { conf = await ler(D, "caixa_transf_avare"); } catch (e) { conf = null; }
  const c = Core.conf(conf);
  const de = pedido.de || "2026-11-01";
  const movs = semRepetir(await bulk(o, "bank-movement", de, hoje, "&selectionType=M&companyId=" + encodeURIComponent(c.empresa)));
  const ehUtil = typeof Cal.isBusinessDayIso === "function" ? Cal.isBusinessDayIso : undefined;
  const res = Core.montar(movs, { conf: c, hoje, ehUtil });
  const limpo = {
    em: new Date().toISOString(), hoje, de, movimentos: movs.length, conf: res.conf,
    fases: res.fases.map((f) => ({
      id: f.id, nome: f.nome, conta: f.conta, rotuloConta: f.rotuloConta, ccs: f.ccs, parceiro: f.parceiro,
      itens: f.itens.map((i) => ({ data: i.data, titulo: i.titulo, doc: i.doc, credor: i.credor, planos: i.planos, porCc: i.porCc, valorMov: i.valorMov, valor: i.valor, situacao: i.situacao, transf: i.transf || null })),
      semParceiro: f.semParceiro.map((i) => ({ data: i.data, titulo: i.titulo, credor: i.credor, valor: i.valor })),
      transf: f.transf, outras: f.outras, dias: f.dias.map((d) => ({ data: d.data, valor: d.valor, devolvido: d.devolvido, aberto: d.aberto, situacao: d.situacao, n: d.itens.length }))
    }))
  };
  await gravar(D, DADOS_AVARE, limpo);
  await gravar(D, PEDIDO_AVARE, Object.assign({}, pedido, { feitoEm: limpo.em }));
  return { movimentos: movs.length };
}

/** 0% pago e entrada Webro: recalcula o risco de distrato do dia (comercial/risco_cancelamento). */
async function prepararRisco(o) {
  o = o || {};
  const D = o.db || supabaseAdmin();
  const pedido = await ler(D, "avisos/risco_pedido");
  if (!pedido || pedido.feitoEm) {
    // 16/12/2026: rede de segurança. Se o cálculo do dia ainda não saiu (a rotina das 7h falhou), roda aqui.
    // Sem a ficha de cobrança do dia fechada, runRiscoCancelamento só devolve o motivo e tenta de novo em 10 min.
    const atual = await ler(D, "comercial/risco_cancelamento");
    if (atual && atual.dia === require("../../lib/br-calendar").todayIsoSP(new Date())) return null;
    const r2 = await require("./morning-warmup")._risco.runRiscoCancelamento();
    return r2 && r2.ok === false ? null : { ok: true, reserva: true };
  }
  const r = await require("./morning-warmup")._risco.runRiscoCancelamento();
  await gravar(D, "avisos/risco_pedido", Object.assign({}, pedido, r && r.ok === false ? { tentativa: new Date().toISOString(), motivo: r.motivo } : { feitoEm: new Date().toISOString() }));
  return r && r.ok === false ? { motivo: r.motivo } : { ok: true };
}

/** PRVs (PRV, PRVR, PRVC...) com vencimento de 2027 em diante cujo credor é parceiro ou sócio cadastrado em parcerias.
    Uma empresa por vez (retoma na rodada seguinte), dentro de ~40 s. */
async function prepararPrv(o) {
  o = o || {};
  const D = o.db || supabaseAdmin();
  const pedido = await ler(D, "avisos/prv_pedido");
  if (!pedido || pedido.feitoEm) return null;
  const { bulk } = require("./repasse-estimativa")._t;
  const r = await D.from("parcerias").select("id, company_id, company_name, partner_name, creditor, socios");
  if (r.error) throw new Error(r.error.message);
  const credores = {};
  const empresas = [];
  (r.data || []).forEach((p) => {
    const emp = String(p.company_id || "");
    if (emp && empresas.indexOf(emp) < 0) empresas.push(emp);
    const add = (c, papel) => { if (c && c.id != null && String(c.id).trim()) credores[String(c.id).trim()] = { nome: String(c.name || ""), papel, parceria: String(p.partner_name || p.company_name || ""), empresa: emp }; };
    add(p.creditor, "parceiro");
    (Array.isArray(p.socios) ? p.socios : []).forEach((s) => add(s, String(s.papel || "sócio")));
  });
  const est = Object.assign({ feitas: [], itens: [], outrosPrv: 0 }, pedido.estado || {});
  const de = pedido.de || "2027-01-01", ate = pedido.ate || "2035-12-31";
  const fim = Date.now() + Math.min(40000, o.tempoMs != null ? o.tempoMs : 40000);
  for (const emp of empresas) {
    if (est.feitas.indexOf(emp) >= 0) continue;
    if (Date.now() > fim) break;
    const bills = await bulk(o, "outcome", de, ate, "&selectionType=D&correctionIndexerId=0&correctionDate=2023-01-01&withAuthorizations=false&companyId=" + encodeURIComponent(emp));
    for (const b of bills) {
      const cod = String(b.documentIdentificationId || "").trim().toUpperCase();
      if (!/^PRV/.test(cod)) continue;
      const saldo = b.balanceAmount != null ? Number(b.balanceAmount) : Number(b.originalAmount) || 0;
      if (!(saldo > 0.009)) continue;
      const cred = credores[String(b.creditorId || "").trim()];
      if (!cred) { est.outrosPrv++; continue; }
      const pc = (b.paymentsCategories || [])[0] || {};
      est.itens.push({ empresa: emp, titulo: String(b.billId || ""), parcela: String(b.installmentId || b.installmentNumber || ""), doc: cod, numero: String(b.documentNumber || ""),
        credorId: String(b.creditorId), credor: String(b.creditorName || cred.nome), papel: cred.papel, parceria: cred.parceria,
        venc: String(b.dueDate || "").slice(0, 10), valor: Math.round(saldo * 100) / 100, cc: String(pc.costCenterId || ""), ccNome: String(pc.costCenterName || ""), plano: String(pc.financialCategoryName || "") });
    }
    est.feitas.push(emp);
  }
  const pronto = empresas.every((e) => est.feitas.indexOf(e) >= 0);
  if (pronto) await gravar(D, "avisos/prv_dados", { em: new Date().toISOString(), de, ate, empresas, credores: Object.keys(credores).length, outrosPrv: est.outrosPrv, itens: est.itens });
  await gravar(D, "avisos/prv_pedido", Object.assign({}, pedido, { estado: pronto ? undefined : est }, pronto ? { feitoEm: new Date().toISOString() } : {}));
  return { empresas: est.feitas.length + "/" + empresas.length, itens: est.itens.length };
}

/* 23/12/2026: e-mail com todos os PRV, PRVR e PRVC em aberto no Sienge, para avaliar baixa ou cancelamento.
   Pedido em configuracoes "avisos/prv_email_pedido" { email, de, ate }. Lê um ano por vez (retoma na rodada seguinte),
   marca os que têm estimativa de repasse (credor parceiro ou sócio de parceria) e manda resumo + CSV. Só lê o Sienge. */
function csvCampo(v) { const t = String(v == null ? "" : v); return /[;"\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; }
function brl(n) { return "R$ " + (Number(n) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function dataBr(iso) { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; }
function esc(t) { return String(t == null ? "" : t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

function montarEmailPrv(itens, hoje) {
  const tot = (l) => l.reduce((a, i) => a + i.valor, 0);
  const grupos = {};
  itens.forEach((i) => {
    const sit = i.venc < hoje ? "Vencido" : "A vencer";
    const k = i.doc + "|" + (i.parceria ? "Com estimativa de repasse" : "Sem estimativa") + "|" + sit;
    (grupos[k] = grupos[k] || []).push(i);
  });
  const linhas = Object.keys(grupos).sort().map((k) => { const [doc, est, sit] = k.split("|"); const l = grupos[k];
    return "<tr><td>" + doc + "</td><td>" + est + "</td><td>" + sit + "</td><td style='text-align:right'>" + l.length + "</td><td style='text-align:right'>" + brl(tot(l)) + "</td></tr>"; }).join("");
  const porEmp = {};
  itens.forEach((i) => { const k = i.empresa + " " + (i.empresaNome || ""); (porEmp[k] = porEmp[k] || []).push(i); });
  const linhasEmp = Object.keys(porEmp).sort((a, b) => parseInt(a) - parseInt(b)).map((k) =>
    "<tr><td>" + esc(k) + "</td><td style='text-align:right'>" + porEmp[k].length + "</td><td style='text-align:right'>" + brl(tot(porEmp[k])) + "</td></tr>").join("");
  const th = "style='background:#105436;color:#fff;padding:5px 8px;text-align:left'";
  const tab = "style='border-collapse:collapse;font-size:13px' border='1' cellpadding='5'";
  const html = "<div style='font-family:Arial,sans-serif;color:#1f2937'>"
    + "<p>Títulos de previsão (PRV, PRVR e PRVC) em aberto no Sienge em " + dataBr(hoje) + ": <b>" + itens.length + " parcelas, " + brl(tot(itens)) + "</b>.</p>"
    + "<p>\"Com estimativa de repasse\" = o credor é parceiro ou sócio de parceria: a estimativa do Integra já projeta esse valor no Fluxo de caixa, "
    + "então esses são os candidatos a cancelamento. Os vencidos sem estimativa são candidatos a baixa ou a revisão.</p>"
    + "<table " + tab + "><tr><th " + th + ">Documento</th><th " + th + ">Estimativa</th><th " + th + ">Situação</th><th " + th + ">Parcelas</th><th " + th + ">Saldo</th></tr>" + linhas + "</table>"
    + "<p style='margin-top:14px'><b>Por empresa</b></p><table " + tab + "><tr><th " + th + ">Empresa</th><th " + th + ">Parcelas</th><th " + th + ">Saldo</th></tr>" + linhasEmp + "</table>"
    + "<p style='margin-top:14px'>A lista completa, com título, parcela, credor, centro de custo e plano, está no anexo (abre no Excel). Nada foi alterado no Sienge.</p>"
    + "<p style='color:#64748b;font-size:12px'>Integra · uso interno</p></div>";
  const cab = ["Empresa", "Nome da empresa", "Título", "Parcela", "Documento", "Número", "Credor (código)", "Credor", "Vencimento", "Situação", "Saldo", "Centro de custo", "Nome do centro", "Plano financeiro", "Estimativa de repasse", "Parceria", "Papel"];
  const ord = itens.slice().sort((a, b) => (parseInt(a.empresa) - parseInt(b.empresa)) || a.venc.localeCompare(b.venc) || a.titulo.localeCompare(b.titulo));
  const csv = "\ufeff" + [cab.join(";")].concat(ord.map((i) => [i.empresa, i.empresaNome, i.titulo, i.parcela, i.doc, i.numero, i.credorId, i.credor, dataBr(i.venc),
    i.venc < hoje ? "Vencido" : "A vencer", String(i.valor.toFixed(2)).replace(".", ","), i.cc, i.ccNome, i.plano, i.parceria ? "Sim" : "Não", i.parceria || "", i.papel || ""].map(csvCampo).join(";"))).join("\r\n");
  return { html, csv };
}

async function prepararPrvEmail(o) {
  o = o || {};
  const D = o.db || supabaseAdmin();
  const CHAVE = "avisos/prv_email_pedido";
  const pedido = await ler(D, CHAVE);
  if (!pedido || pedido.feitoEm || !pedido.email) return null;
  const { bulk } = require("./repasse-estimativa")._t;
  const hoje = require("../../lib/br-calendar").todayIsoSP(new Date());
  const r = await D.from("parcerias").select("partner_name, company_name, creditor, socios");
  if (r.error) throw new Error(r.error.message);
  const credores = {};
  (r.data || []).forEach((p) => {
    const add = (c, papel) => { if (c && c.id != null && String(c.id).trim()) credores[String(c.id).trim()] = { papel, parceria: String(p.partner_name || p.company_name || "") }; };
    add(p.creditor, "parceiro");
    (Array.isArray(p.socios) ? p.socios : []).forEach((x) => add(x, String(x.papel || "sócio")));
  });
  const de = pedido.de || "2015-01-01", ate = pedido.ate || "2040-12-31";
  // Fila de faixas de vencimento. Cada faixa tem um tempo máximo; se o Sienge não responder a tempo, a faixa é dividida
  // ao meio e volta para a fila. O progresso é salvo depois de cada faixa (a rotina inteira tem 60 s).
  const est = Object.assign({ itens: [], vistos: [] }, pedido.estado || {});
  if (!Array.isArray(est.faixas)) {
    const feitos = est.anos || [];
    est.faixas = [];
    for (let a = Number(de.slice(0, 4)); a <= Number(ate.slice(0, 4)); a++) {
      if (feitos.indexOf(a) >= 0) continue;
      est.faixas.push([a === Number(de.slice(0, 4)) ? de : a + "-01-01", a === Number(ate.slice(0, 4)) ? ate : a + "-12-31"]);
    }
  }
  const vistos = new Set(est.vistos);
  const inicio = Date.now(), limite = o.tempoMs != null ? o.tempoMs : 30000;
  const salvar = () => gravar(D, CHAVE, Object.assign({}, pedido, { estado: Object.assign({}, est, { vistos: [...vistos] }) }));
  while (est.faixas.length) {
    const resta = limite - (Date.now() - inicio);
    if (resta < 5000) break;
    const [ini, fi] = est.faixas[0];
    let bills;
    try {
      const f = (o && o.fetch) || fetch;
      const comPrazo = (url, op) => f(url, Object.assign({}, op, { signal: AbortSignal.timeout(Math.min(resta - 2000, 25000)) }));
      bills = await bulk(Object.assign({}, o, { fetch: comPrazo }), "outcome", ini, fi, "&selectionType=D&correctionIndexerId=0&correctionDate=2023-01-01&withAuthorizations=false");
    } catch (e) {
      const nome = String((e && e.name) || "");
      if (!/Timeout|Abort/i.test(nome) && !/aborted|timeout/i.test(String(e && e.message))) throw e;
      est.faixas.shift();
      const dias = Math.round((Date.parse(fi) - Date.parse(ini)) / 864e5);
      if (dias < 1) throw new Error("O Sienge não respondeu nem para um dia (" + ini + ").");
      const meio = new Date(Date.parse(ini) + Math.floor(dias / 2) * 864e5).toISOString().slice(0, 10);
      const depois = new Date(Date.parse(meio) + 864e5).toISOString().slice(0, 10);
      est.faixas.unshift([ini, meio], [depois, fi]);
      await salvar();
      continue;
    }
    for (const b of bills) {
      const cod = String(b.documentIdentificationId || "").trim().toUpperCase();
      if (cod !== "PRV" && cod !== "PRVR" && cod !== "PRVC") continue;
      const saldo = b.balanceAmount != null ? Number(b.balanceAmount) : Number(b.originalAmount) || 0;
      if (!(saldo > 0.009)) continue;
      const k = String(b.billId) + "|" + String(b.installmentId || b.installmentNumber || "");
      if (vistos.has(k)) continue;
      vistos.add(k);
      const cred = credores[String(b.creditorId || "").trim()];
      const pc = (b.paymentsCategories || [])[0] || {};
      est.itens.push({ empresa: String(b.companyId || ""), empresaNome: String(b.companyName || ""), titulo: String(b.billId || ""), parcela: String(b.installmentId || b.installmentNumber || ""),
        doc: cod, numero: String(b.documentNumber || ""), credorId: String(b.creditorId || ""), credor: String(b.creditorName || ""),
        venc: String(b.dueDate || "").slice(0, 10), valor: Math.round(saldo * 100) / 100, cc: String(pc.costCenterId || ""), ccNome: String(pc.costCenterName || ""),
        plano: String(pc.financialCategoryName || pc.financialCategoryId || ""), parceria: cred ? cred.parceria : "", papel: cred ? cred.papel : "" });
    }
    est.faixas.shift();
    await salvar();
  }
  if (est.faixas.length) return { faltam: est.faixas.length, itens: est.itens.length };
  const { html, csv } = montarEmailPrv(est.itens, hoje);
  const { sendMail } = require("../../lib/graph-mail");
  await (o.sendMail || sendMail)({ to: pedido.email, subject: "PRV, PRVR e PRVC em aberto no Sienge (" + est.itens.length + " parcelas)", html,
    attachments: [{ name: "prv-em-aberto-" + hoje + ".csv", contentType: "text/csv", contentBytes: Buffer.from(csv, "utf8").toString("base64") }] });
  const resumo = { itens: est.itens.length, total: Math.round(est.itens.reduce((a, i) => a + i.valor, 0) * 100) / 100 };
  await gravar(D, CHAVE, Object.assign({}, pedido, { estado: undefined, feitoEm: new Date().toISOString(), resumo }));
  return Object.assign({ enviado: true }, resumo);
}

async function abrir(req, res, o) {
  const t = String((req.query && req.query.t) || (String(req.url || "").match(/[?&]t=([A-Za-z0-9_-]{20,80})/) || [])[1] || "");
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(t)) return json(res, 404, { error: "Link inválido." });
  const D = (o && o.db) || supabaseAdmin();
  const v = await ler(D, PREFIXO + t);
  if (!v || !v.pdf) return json(res, 404, { error: "Relatório não encontrado." });
  if (Date.now() - Date.parse(v.criadoEm || 0) > VALIDADE_MS) return json(res, 410, { error: "Este link expirou." });
  const buf = Buffer.from(String(v.pdf), "base64");
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", "inline; filename=\"" + String(v.nome || "relatorio.pdf").replace(/[^\w.\-]/g, "_") + "\"");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Robots-Tag", "noindex");
  res.end(buf);
}

module.exports = async function handler(req, res) {
  const nome = String(req.url || "").split("?")[0].split("/").filter(Boolean).pop() || "";
  try {
    if (/rotina$/.test(nome) || (req.query && req.query.path === "aviso-pdf-rotina")) {
      if (!authorized(req)) return json(res, 401, { error: "unauthorized" });
      const out = {};
      // 24/12/2026: prazo da rodada inteira (60 s na Vercel). PRV (até 40 s) e PRV por e-mail (até 30 s) somados
      // passavam do limite e a função caía; agora cada um usa só o que sobra e continua na rodada seguinte (10 min).
      const fimRodada = Date.now() + 48000;
      const sobra = () => Math.max(0, fimRodada - Date.now());
      try { out.avare = await prepararAvare(); } catch (e) { out.avareErro = require("../../lib/erro-curto").erroCurto(e, 200); console.error("[aviso-pdf] avare: " + out.avareErro); }
      try { out.risco = await prepararRisco(); } catch (e) { out.riscoErro = require("../../lib/erro-curto").erroCurto(e, 200); console.error("[aviso-pdf] risco: " + out.riscoErro); }
      try { out.prv = sobra() > 8000 ? await prepararPrv({ tempoMs: sobra() - 6000 }) : null; } catch (e) { out.prvErro = require("../../lib/erro-curto").erroCurto(e, 200); console.error("[aviso-pdf] prv: " + out.prvErro); }
      try { out.prvEmail = sobra() > 8000 ? await prepararPrvEmail({ tempoMs: sobra() - 6000 }) : null; } catch (e) { out.prvEmailErro = require("../../lib/erro-curto").erroCurto(e, 200); console.error("[aviso-pdf] prv e-mail: " + out.prvEmailErro); }
      // 29/12/2026: diagnóstico dos anexos no Sienge por e-mail (pedido único em configuracoes).
      try { out.anexosDiag = sobra() > 8000 ? await require("./anexos-diagnostico").preparar({ tempoMs: sobra() - 6000 }) : null; } catch (e) { out.anexosDiagErro = require("../../lib/erro-curto").erroCurto(e, 200); console.error("[aviso-pdf] anexos diag: " + out.anexosDiagErro); }
      // 23/12/2026: push "Nova missão" da gamificação para quem tem os avisos do app ligados.
      try { out.gamificacao = await require("./gamificacao")._t.avisarMissoesNovas(); } catch (e) { out.gamificacaoErro = require("../../lib/erro-curto").erroCurto(e, 200); console.error("[aviso-pdf] gamificacao: " + out.gamificacaoErro); }
      out.push = await enviarPendentes();
      // 16/12/2026: Saúde das rotinas: push ao ADMINISTRADOR PRINCIPAL quando alguma rotina estoura, dá erro ou não roda.
      try { const a = await require("../../lib/rotinas-saude").alertar(); if (a.novos) out.rotinas = a; } catch (e) { console.error("[aviso-pdf] rotinas: " + e.message); }
      if (out.push.length || out.rotinas || out.avare || out.risco || out.prv || out.prvEmail || out.prvEmailErro || out.anexosDiag || out.anexosDiagErro || out.avareErro || out.riscoErro || out.prvErro) console.log("[aviso-pdf] " + JSON.stringify(out));
      return json(res, 200, out);
    }
    return await abrir(req, res);
  } catch (e) {
    console.error("[aviso-pdf] " + require("../../lib/erro-curto").erroCurto(e));
    return json(res, 500, { error: "Não foi possível agora." });
  }
};
module.exports._t = { enviarPendentes, prepararAvare, prepararRisco, prepararPrv, prepararPrvEmail, montarEmailPrv, abrir, authorized };
