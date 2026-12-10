/*
 * /api/cliente: Área do cliente no celular (10/12/2026).
 * O comprador entra com CPF + código de 6 dígitos enviado ao e-mail cadastrado no Sienge (public.sienge_customers).
 * - Fica FORA do ROTAS_COM_LOGIN do gateway de propósito (lá só entra @mouraleite): a conferência é feita aqui.
 * - Código: só o hash fica no banco (cliente_otp), vale 10 min e 5 tentativas; no máximo 3 códigos por CPF a cada
 *   15 min e 8 por dia; limite por IP em memória.
 * - Sessão: token aleatório; só o hash fica no banco (cliente_sessoes), vale 2 horas.
 * - Toda ação com título confere no Sienge que o título é de um dos clientes do CPF da sessão.
 * - Sienge lido aqui no servidor com as credenciais da Vercel; o cliente nunca recebe acesso a ele. Os PDFs
 *   (extrato, boleto, informe) saem como link do próprio Sienge, aberto pelo /api/proxy-download.
 * - Antecipação e renegociação: só simulação + pedido para a cobrança (cliente_pedidos). Nada é registrado no Sienge.
 * - Boleto de parcela vencida: reaproveita a 2ª via válida; senão gera o atualizado (mesma rotina da Central de
 *   e-mail, lib/boleto-cobranca), no máximo 3 por CPF por dia.
 */
"use strict";

const crypto = require("crypto");
const { supabaseAdmin } = require("../../lib/supabase-admin");
const { sendMail, graphMailConfigured } = require("../../lib/graph-mail");
const bol = require("../../lib/boleto-cobranca");
const { addBusinessDaysIso, todayIsoSP } = require("../../lib/br-calendar");
const { verificarToken, cadastrosAtivos } = require("../../lib/integra-auth");

const SIENGE = "https://api.sienge.com.br/mouraleite/public/api/v1";
const SESSAO_MS = 2 * 60 * 60 * 1000;
const OTP_MS = 10 * 60 * 1000;
const MAX_BOLETOS_DIA = 3;
const MAX_PEDIDOS_DIA = 5;
const PREVIA_MS = 30 * 60 * 1000;
const MSG_PREVIA = "Visualização da equipe: aqui não se gera boleto novo nem se envia pedido.";

function responder(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

function lerCorpo(req) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  return new Promise((ok) => {
    const partes = [];
    let tam = 0;
    req.on("data", (c) => { tam += c.length; if (tam < 20000) partes.push(c); });
    req.on("end", () => { try { ok(JSON.parse(Buffer.concat(partes).toString("utf8") || "{}")); } catch (e) { ok({}); } });
    req.on("error", () => ok({}));
  });
}

function ipDe(req) {
  const h = req.headers || {};
  return String(h["x-forwarded-for"] || "").split(",")[0].trim() || String(h["x-real-ip"] || "") || "";
}

// Limite por IP (memória da função): 30 pedidos por minuto; 6 códigos/entradas por 10 minutos.
const janelas = new Map();
function passouLimite(chave, max, janelaMs) {
  const agora = Date.now();
  const l = (janelas.get(chave) || []).filter((t) => agora - t < janelaMs);
  l.push(agora);
  janelas.set(chave, l);
  if (janelas.size > 5000) janelas.clear();
  return l.length > max;
}

const so = (v) => String(v == null ? "" : v).replace(/\D/g, "");
const sha = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

function cpfValido(c) {
  if (!/^\d{11}$/.test(c) || /^(\d)\1{10}$/.test(c)) return false;
  const dv = (n) => { let s = 0; for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
  return dv(9) === Number(c[9]) && dv(10) === Number(c[10]);
}

function mascararEmail(e) {
  const [u, d] = String(e || "").split("@");
  if (!u || !d) return "";
  const dp = d.split(".");
  return u.slice(0, 2) + "***@" + dp[0].slice(0, 1) + "***." + dp.slice(1).join(".");
}

async function siengeGet(caminho) {
  const auth = "Basic " + Buffer.from((process.env.SIENGE_API_USER || "") + ":" + (process.env.SIENGE_API_PASSWORD || "")).toString("base64");
  let ultimo;
  for (let i = 0; i < 4; i++) {
    const r = await fetch(SIENGE + caminho, { headers: { Authorization: auth, Accept: "application/json" } });
    const t = await r.text();
    if (r.ok) return t ? JSON.parse(t) : {};
    let motivo = "";
    try { const j = JSON.parse(t); motivo = String(j.clientMessage || j.developerMessage || j.message || "").slice(0, 200); } catch (e) {}
    ultimo = Object.assign(new Error("Sienge " + r.status + (motivo ? ": " + motivo : "")), { status: r.status, motivo });
    if (!(r.status === 429 || r.status >= 500)) break;
    await new Promise((ok) => setTimeout(ok, 1500 * (i + 1)));
  }
  throw ultimo;
}

async function siengePost(caminho, corpo) {
  const auth = "Basic " + Buffer.from((process.env.SIENGE_API_USER || "") + ":" + (process.env.SIENGE_API_PASSWORD || "")).toString("base64");
  const r = await fetch(SIENGE + caminho, { method: "POST", headers: { Authorization: auth, Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
  const t = await r.text();
  if (!r.ok) {
    let motivo = "";
    try { const j = JSON.parse(t); motivo = String(j.clientMessage || j.developerMessage || j.message || "").slice(0, 200); } catch (e) {}
    throw Object.assign(new Error("Sienge " + r.status + (motivo ? ": " + motivo : "")), { status: r.status, motivo });
  }
  return t ? JSON.parse(t) : {};
}

async function registrar(cpf, acao, titulo, detalhe, ip, s) {
  if (s && s.visto_por) detalhe = Object.assign({}, detalhe || {}, { visto_por: s.visto_por });
  try { await supabaseAdmin().from("cliente_log").insert({ cpf, acao, titulo: titulo || null, detalhe: detalhe || {}, ip: ip || null }); } catch (e) {}
}

async function contarLog(cpf, acao, desdeMs) {
  const r = await supabaseAdmin().from("cliente_log").select("id", { count: "exact", head: true })
    .eq("cpf", cpf).eq("acao", acao).gte("criado_em", new Date(Date.now() - desdeMs).toISOString());
  return r.count || 0;
}

/* ---------------- login ---------------- */

async function clientesDoCpf(cpf) {
  const r = await supabaseAdmin().from("sienge_customers").select("id, name, email").eq("cpf", cpf);
  if (r.error) throw r.error;
  return r.data || [];
}

/* 10/12/2026: o e-mail do código vem do cadastro do Sienge na hora (o espelho sienge_customers só é atualizado
   às 7h: quem trocou o e-mail no Sienge durante o dia recebia no endereço antigo). Sem resposta do Sienge, usa o espelho. */
const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || "").trim());
async function emailDoSienge(id) {
  const auth = "Basic " + Buffer.from((process.env.SIENGE_API_USER || "") + ":" + (process.env.SIENGE_API_PASSWORD || "")).toString("base64");
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(SIENGE + "/customers/" + encodeURIComponent(id), { headers: { Authorization: auth, Accept: "application/json" }, signal: ctl.signal });
    if (!r.ok) return null;
    const t2 = await r.text();
    const j = t2 ? JSON.parse(t2) : {};
    return { email: String((j && j.email) || "").trim().toLowerCase() };
  } catch (e) { return null; } finally { clearTimeout(t); }
}
async function emailAtual(cli) {
  for (const c of cli.slice(0, 3)) {
    const vivo = await emailDoSienge(c.id);
    if (!vivo) continue; // Sienge não respondeu: tenta o próximo / espelho
    if (String(c.email || "").trim().toLowerCase() !== vivo.email) {
      supabaseAdmin().from("sienge_customers").update({ email: vivo.email || null, atualizado_em: new Date().toISOString() }).eq("id", String(c.id)).then(() => {}, () => {});
      c.email = vivo.email;
    }
    if (emailOk(vivo.email)) return vivo.email;
  }
  return (cli.map((c) => String(c.email || "").trim()).find(emailOk) || "").toLowerCase();
}

async function pedirCodigo(corpo, ip) {
  const cpf = so(corpo.cpf);
  if (!cpfValido(cpf)) return [400, { erro: "CPF inválido." }];
  const db = supabaseAdmin();
  const desde15 = new Date(Date.now() - 15 * 60 * 1000).toISOString(), desdeDia = new Date(Date.now() - 864e5).toISOString();
  const [c15, cDia] = await Promise.all([
    db.from("cliente_otp").select("id", { count: "exact", head: true }).eq("cpf", cpf).gte("criado_em", desde15),
    db.from("cliente_otp").select("id", { count: "exact", head: true }).eq("cpf", cpf).gte("criado_em", desdeDia)
  ]);
  if ((c15.count || 0) >= 3 || (cDia.count || 0) >= 8) return [429, { erro: "Muitos códigos pedidos para este CPF. Tente de novo mais tarde." }];
  const cli = await clientesDoCpf(cpf);
  const email = await emailAtual(cli);
  if (!cli.length || !email) {
    await registrar(cpf, "codigo_sem_email", null, { achou: cli.length > 0 }, ip);
    return [200, { ok: false, semEmail: true, msg: "Não encontramos um e-mail cadastrado para este CPF. Fale com a nossa equipe de cobrança para atualizar o cadastro." }];
  }
  if (!graphMailConfigured()) return [503, { erro: "Envio de e-mail indisponível no momento." }];
  const codigo = String(crypto.randomInt(0, 1e6)).padStart(6, "0");
  const sal = crypto.randomBytes(12).toString("hex");
  const ins = await db.from("cliente_otp").insert({ cpf, codigo_hash: sha(sal + ":" + codigo), sal, expira_em: new Date(Date.now() + OTP_MS).toISOString(), ip });
  if (ins.error) throw ins.error;
  const nome = String((cli[0] && cli[0].name) || "").split(" ")[0];
  await sendMail({
    to: email,
    subject: "Seu código de acesso: " + codigo,
    html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#0f172a">
      <p>Olá${nome ? ", " + nome.charAt(0) + nome.slice(1).toLowerCase() : ""}.</p>
      <p>Seu código para entrar na Área do cliente da Moura Leite é:</p>
      <p style="font-size:30px;font-weight:700;letter-spacing:6px;color:#105436">${codigo}</p>
      <p>Ele vale por 10 minutos. Se não foi você que pediu, ignore este e-mail.</p></div>`
  });
  await registrar(cpf, "codigo", null, {}, ip);
  return [200, { ok: true, email: mascararEmail(email) }];
}

async function entrar(corpo, ip) {
  const cpf = so(corpo.cpf), codigo = so(corpo.codigo);
  if (!cpfValido(cpf) || codigo.length !== 6) return [400, { erro: "CPF ou código inválido." }];
  const db = supabaseAdmin();
  const r = await db.from("cliente_otp").select("id, codigo_hash, sal, expira_em, tentativas, usado").eq("cpf", cpf).order("criado_em", { ascending: false }).limit(1);
  if (r.error) throw r.error;
  const o = r.data && r.data[0];
  if (!o || o.usado || Date.parse(o.expira_em) < Date.now() || o.tentativas >= 5) return [401, { erro: "Código vencido. Peça um novo código." }];
  const certo = crypto.timingSafeEqual(Buffer.from(sha(o.sal + ":" + codigo)), Buffer.from(o.codigo_hash));
  if (!certo) {
    await db.from("cliente_otp").update({ tentativas: o.tentativas + 1 }).eq("id", o.id);
    await registrar(cpf, "codigo_errado", null, {}, ip);
    return [401, { erro: o.tentativas + 1 >= 5 ? "Código errado muitas vezes. Peça um novo código." : "Código errado. Confira e tente de novo." }];
  }
  await db.from("cliente_otp").update({ usado: true }).eq("id", o.id);
  const cli = await clientesDoCpf(cpf);
  const token = crypto.randomBytes(32).toString("base64url");
  const nome = String((cli[0] && cli[0].name) || "").trim();
  const ins = await db.from("cliente_sessoes").insert({ token_hash: sha(token), cpf, customer_ids: cli.map((c) => String(c.id)), nome, expira_em: new Date(Date.now() + SESSAO_MS).toISOString(), ip });
  if (ins.error) throw ins.error;
  await registrar(cpf, "entrou", null, {}, ip);
  return [200, { ok: true, token, nome }];
}

async function sessaoDe(req) {
  const t = String((req.headers || {})["x-cliente-token"] || "").trim();
  if (!t || t.length < 20) return null;
  const db = supabaseAdmin();
  const r = await db.from("cliente_sessoes").select("cpf, customer_ids, nome, expira_em, visto_por").eq("token_hash", sha(t)).maybeSingle();
  if (r.error || !r.data || Date.parse(r.data.expira_em) < Date.now()) return null;
  db.from("cliente_sessoes").update({ ultimo_uso: new Date().toISOString() }).eq("token_hash", sha(t)).then(() => {}, () => {});
  return Object.assign({ token_hash: sha(t) }, r.data);
}

/* "Ver como cliente" (10/12/2026): a equipe da cobrança abre a Área do cliente de um cliente, a partir da ficha.
   Login Microsoft @mouraleite conferido aqui (verificarToken), cadastro ativo e permissão de Cobrança (ou
   ADMINISTRADOR). A sessão leva visto_por: não gera boleto nem envia pedido, e tudo fica no registro. */
const PERMS_PREVIA = ["sub_fin_cr_dashboard", "sub_fin_cr_fila_cobranca"];
const normal = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();
async function podeVerComoCliente(email) {
  const cad = await cadastrosAtivos(email);
  if (!Array.isArray(cad) || !cad.length) return false;
  if (cad.some((x) => normal(x.perfil) === "ADMINISTRADOR")) return true;
  const perfis = [...new Set(cad.map((x) => String(x.perfil || "").trim()).filter(Boolean))];
  if (!perfis.length) return false;
  const r = await supabaseAdmin().from("perfis").select("permissoes").in("nome", perfis);
  if (r.error) throw r.error;
  return (r.data || []).some((p) => {
    const perms = (p && p.permissoes) || {};
    return PERMS_PREVIA.some((b) => ["_acessar", "_visualizar", "_editar"].some((a) => perms[b + a] === true));
  });
}
async function previa(req, corpo, ip) {
  const tok = String((req.headers || {})["x-integra-token"] || "");
  if (!tok) return [401, { erro: "Entre com a sua conta Microsoft da Moura Leite." }];
  const login = await verificarToken(tok).catch(() => ({ ok: false }));
  if (!login.ok) return [401, { erro: "Login da Moura Leite não confirmado." }];
  const email = String(login.email || "").toLowerCase();
  if (!(await podeVerComoCliente(email))) return [403, { erro: "Sem permissão de Cobrança para ver como cliente." }];
  const cid = so(corpo.customerId);
  if (!cid) return [400, { erro: "Cliente inválido." }];
  const db = supabaseAdmin();
  const c = await db.from("sienge_customers").select("id, name, cpf").eq("id", cid).maybeSingle();
  if (c.error) throw c.error;
  if (!c.data) return [404, { erro: "Cliente não encontrado no cadastro." }];
  const cpf = so(c.data.cpf);
  const ids = cpf ? (await clientesDoCpf(cpf)).map((x) => String(x.id)) : [String(c.data.id)];
  if (!ids.includes(String(c.data.id))) ids.push(String(c.data.id));
  const token = crypto.randomBytes(32).toString("base64url");
  const ins = await db.from("cliente_sessoes").insert({ token_hash: sha(token), cpf: cpf || "id:" + cid, customer_ids: ids, nome: String(c.data.name || "").trim(), expira_em: new Date(Date.now() + PREVIA_MS).toISOString(), ip, visto_por: email });
  if (ins.error) throw ins.error;
  await registrar(cpf || "id:" + cid, "previa", null, { visto_por: email, customerId: cid }, ip);
  return [200, { ok: true, token, nome: String(c.data.name || "").trim(), previa: true, minutos: PREVIA_MS / 60000 }];
}

/* ---------------- títulos do cliente ---------------- */

// Título do Sienge, só se for de um dos clientes da sessão.
async function tituloDoCliente(s, billId) {
  const id = so(billId);
  if (!id) throw Object.assign(new Error("Título inválido."), { http: 400 });
  const b = await siengeGet("/accounts-receivable/receivable-bills/" + id);
  if (!b || !s.customer_ids.includes(String(b.customerId))) throw Object.assign(new Error("Título não encontrado."), { http: 404 });
  return b;
}

async function parcelasAbertas(billId) {
  const j = await siengeGet("/accounts-receivable/receivable-bills/" + so(billId) + "/installments?limit=200");
  const lista = (j && (j.results || j)) || [];
  return (Array.isArray(lista) ? lista : []).filter((i) => {
    const aberta = i.installmentSituation == null || Number(i.installmentSituation) === 1;
    return aberta && i.installmentId != null && saldo(i) > 0.009;
  }).map((i) => ({ id: Number(i.installmentId), venc: String(i.dueDate || "").slice(0, 10), valor: Math.round(saldo(i) * 100) / 100, boleto: i.generatedBillet === true, n: i.installmentNumber || null, tipo: String(i.conditionType || i.paymentTerm || "") }))
    .sort((a, b) => a.venc.localeCompare(b.venc));
}
function saldo(i) {
  const v = [i.balanceDue, i.currentBalance, i.balance, i.correctedValueWithoutAdditions, i.originalValue, i.value].map(Number).find((x) => Number.isFinite(x));
  return v || 0;
}

// Multa 2% + juros 1% a.m. pro rata (mesma conta do simulador de renegociação do Integra). Estimativa.
function encargos(valor, venc, hoje) {
  const dias = Math.max(0, Math.round((Date.parse(hoje + "T12:00:00Z") - Date.parse(venc + "T12:00:00Z")) / 864e5));
  if (!dias) return { dias: 0, multa: 0, juros: 0 };
  return { dias, multa: Math.round(valor * 0.02 * 100) / 100, juros: Math.round(valor * 0.01 * dias / 30 * 100) / 100 };
}

async function contratos(s) {
  const db = supabaseAdmin();
  const ids = s.customer_ids;
  if (!ids.length) return { nome: s.nome, contratos: [] };
  const est = await db.from("estoque_comercial").select("enterprise_name, name, receivable_bill_id, contract_number, rel_fin, customer_id").in("customer_id", ids.map(Number).filter(Boolean));
  const porTitulo = new Map();
  (est.data || []).forEach((r) => {
    const k = String(r.receivable_bill_id || "");
    if (!k) return;
    const o = porTitulo.get(k) || { titulo: k, empreendimento: String(r.enterprise_name || "").trim(), unidades: [], contrato: String(r.contract_number || ""), situacao: r.rel_fin || "" };
    if (r.name && !o.unidades.includes(r.name)) o.unidades.push(r.name);
    porTitulo.set(k, o);
  });
  // Títulos do Sienge (pega os que ainda não estão no estoque, ex.: outros produtos).
  for (const cid of ids) {
    try {
      const j = await siengeGet("/accounts-receivable/receivable-bills?customerId=" + encodeURIComponent(cid) + "&limit=100");
      ((j && j.results) || []).forEach((b) => {
        const k = String(b.receivableBillId || b.id || "");
        if (!k || porTitulo.has(k)) return;
        porTitulo.set(k, { titulo: k, empreendimento: "", unidades: String(b.units || "").split(/[;,|]/).map((x) => x.trim()).filter(Boolean), contrato: "", situacao: "" });
      });
    } catch (e) { /* segue com o estoque */ }
  }
  const hoje = todayIsoSP();
  const lista = [];
  for (const c of [...porTitulo.values()].filter((c) => c.situacao !== "distratado").slice(0, 8)) {
    let p = [];
    try { p = await parcelasAbertas(c.titulo); } catch (e) { c.erro = "Não foi possível ler as parcelas agora."; }
    const venc = p.filter((x) => x.venc && x.venc < hoje).map((x) => Object.assign(x, encargos(x.valor, x.venc, hoje)));
    const aVencer = p.filter((x) => !x.venc || x.venc >= hoje);
    // 10/12/2026: na lista de boletos só entram parcelas a vencer em até 28 dias com boleto já emitido no banco.
    const limite = maisDias(hoje, DIAS_BOLETO);
    const perto = aVencer.filter((x) => x.venc && x.venc <= limite).slice(0, 4);
    const boletos = [];
    for (const x of perto) {
      try { const sv = await bol.segundaVia(c.titulo, x.id); if (sv && sv.url) boletos.push(x); } catch (e) { /* sem boleto emitido */ }
    }
    lista.push(Object.assign(c, {
      boletos, proxBoleto: (aVencer.find((x) => x.venc && x.venc > limite) || {}).venc || "",
      vencidas: venc, aVencer: aVencer.slice(0, 24), qtdAVencer: aVencer.length,
      totalVencido: Math.round(venc.reduce((t, x) => t + x.valor, 0) * 100) / 100,
      totalEncargos: Math.round(venc.reduce((t, x) => t + x.multa + x.juros, 0) * 100) / 100,
      totalAVencer: Math.round(aVencer.reduce((t, x) => t + x.valor, 0) * 100) / 100
    }));
  }
  return { nome: s.nome, contratos: lista.filter((c) => c.erro || c.vencidas.length || c.qtdAVencer || c.situacao === "quitado") };
}

function urlDe(j) {
  const r = (j && Array.isArray(j.results) && j.results[0]) || j || {};
  const u = String(r.urlReport || r.url || r.value || "");
  return /^https:\/\/[^/]*sienge\.com\.br\//i.test(u) ? u : "";
}

async function extrato(s, corpo) {
  const b = await tituloDoCliente(s, corpo.titulo);
  const base = "/customer-financial-statements/pdf?customerId=" + encodeURIComponent(b.customerId) + "&billReceivableId=" + so(corpo.titulo) + "&includeSubJudice=true";
  let ultimo;
  for (const x of ["N", "S"]) {
    try {
      const u = urlDe(await siengeGet(base + "&includeRemadeInstallments=" + x + "&includeRenegotiation=" + x));
      if (u) return { url: u, arquivo: "extrato-" + so(corpo.titulo) + ".pdf" };
    } catch (e) { ultimo = e; if (!(e.status === 422 || e.status === 400)) throw e; }
  }
  throw Object.assign(new Error("O extrato deste contrato não está disponível agora." + (ultimo && ultimo.motivo ? " (" + ultimo.motivo + ")" : "")), { http: 422 });
}

const DIAS_BOLETO = 28;
function maisDias(iso, n) { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

async function boleto(s, corpo, ip) {
  const b = await tituloDoCliente(s, corpo.titulo);
  const billId = so(corpo.titulo), instId = Number(so(corpo.parcela));
  const p = (await parcelasAbertas(billId)).find((x) => x.id === instId);
  if (!p) throw Object.assign(new Error("Parcela não encontrada ou já paga."), { http: 404 });
  const hoje = todayIsoSP();
  let sv = null;
  try { sv = await bol.segundaVia(billId, instId); } catch (e) { if (!(e.status === 422 || e.status === 404)) throw e; }
  if (p.venc >= hoje) {
    if (p.venc > maisDias(hoje, DIAS_BOLETO)) throw Object.assign(new Error("O boleto fica disponível a partir de " + DIAS_BOLETO + " dias antes do vencimento."), { http: 422 });
    if (sv && sv.url) { await registrar(s.cpf, "segunda_via", billId, { parcela: instId }, ip, s); return { url: sv.url, linha: sv.linha, arquivo: "boleto-" + billId + "-" + instId + ".pdf", vencimento: p.venc }; }
    throw Object.assign(new Error("O boleto desta parcela ainda não foi emitido. Ele fica disponível perto do vencimento."), { http: 422 });
  }
  // Vencida: 2ª via ainda válida no banco? Senão, gera o boleto atualizado.
  if (sv && sv.url && sv.linha) {
    const v = bol.linhaValida(sv.linha, p.venc, hoje);
    if (v && v >= hoje) { await registrar(s.cpf, "segunda_via", billId, { parcela: instId }, ip, s); return { url: sv.url, linha: sv.linha, arquivo: "boleto-" + billId + "-" + instId + ".pdf", vencimento: v }; }
  }
  if (s.visto_por) throw Object.assign(new Error(MSG_PREVIA + " Esta parcela vencida não tem boleto válido; o cliente geraria um atualizado aqui."), { http: 403 });
  if (await contarLog(s.cpf, "boleto_gerado", 864e5) >= MAX_BOLETOS_DIA) throw Object.assign(new Error("Você já gerou " + MAX_BOLETOS_DIA + " boletos hoje. Para outro, fale com a cobrança."), { http: 429 });
  const cc = String(b.costCenterId || (b.costCentersId && b.costCentersId[0]) || "");
  const sienge = { installmentId: instId, dueDate: p.venc };
  const g = await bol.gerarBoletoParcelaMaisAntiga({ billId, costCenterId: cc, diasUteis: 1, parcelas: [sienge], hojeIso: hoje });
  await registrar(s.cpf, "boleto_gerado", billId, { parcela: instId, vencimento: g.vencimento }, ip);
  const sv2 = await bol.segundaVia(billId, instId).catch(() => null);
  return { url: (sv2 && sv2.url) || "", pdf: sv2 && sv2.url ? undefined : g.buf.toString("base64"), linha: g.linha, arquivo: "boleto-" + billId + "-" + instId + ".pdf", vencimento: g.vencimento, gerado: true };
}

async function informe(s, corpo, ip) {
  const ano = Number(corpo.ano) || new Date().getFullYear() - 1;
  if (ano < 2015 || ano >= new Date().getFullYear()) throw Object.assign(new Error("Ano inválido."), { http: 400 });
  const emp = new Set();
  for (const cid of s.customer_ids) {
    try {
      const j = await siengeGet("/accounts-receivable/receivable-bills?customerId=" + encodeURIComponent(cid) + "&limit=100");
      ((j && j.results) || []).forEach((b) => { const c = b.companyId || b.idCompany; if (c) emp.add(cid + "|" + c); });
    } catch (e) {}
    if (![...emp].some((k) => k.startsWith(cid + "|"))) emp.add(cid + "|2");
  }
  const out = [];
  for (const k of emp) {
    const [cid, comp] = k.split("|");
    try {
      const u = urlDe(await siengeGet("/customer-income-tax/report/pdf?customerId=" + encodeURIComponent(cid) + "&companyId=" + encodeURIComponent(comp) + "&year=" + ano + "&documentsIn=CT&receiptTypeNotIn="));
      if (u) out.push({ url: u, arquivo: "informe-" + ano + (emp.size > 1 ? "-" + comp : "") + ".pdf" });
    } catch (e) { if (!(e.status === 422 || e.status === 400 || e.status === 404)) throw e; }
  }
  await registrar(s.cpf, "informe", null, { ano, n: out.length }, ip, s);
  if (!out.length) throw Object.assign(new Error("Não há informe de rendimentos de " + ano + " para o seu CPF."), { http: 404 });
  return { arquivos: out, ano };
}

async function simularAntecipacao(s, corpo) {
  const b = await tituloDoCliente(s, corpo.titulo);
  const billId = so(corpo.titulo);
  const abertas = await parcelasAbertas(billId);
  const hoje = todayIsoSP();
  const pedidas = new Set((Array.isArray(corpo.parcelas) ? corpo.parcelas : []).map((x) => Number(so(x))));
  // Regra do Integra: antes de antecipar parcelas a vencer, entram todas as vencidas.
  const sel = abertas.filter((p) => pedidas.has(p.id) || (p.venc && p.venc < hoje));
  if (!sel.some((p) => p.venc >= hoje)) throw Object.assign(new Error("Escolha ao menos uma parcela a vencer para antecipar."), { http: 400 });
  const cc = String(b.costCenterId || (b.costCentersId && b.costCentersId[0]) || "");
  const { companyId, conta } = await bol.contaDoCentroCusto(cc);
  const venc = addBusinessDaysIso(hoje, 3);
  const r = await siengePost("/prepayment-slip-register/simulate", {
    companyId: String(companyId), installments: sel.map((p) => ({ billId: billId, installmentId: p.id })), accountNumber: conta,
    newDueDate: venc, groupBy: "CUSTOMER", matchDueDate: "ALL", percentPresentValue: 0, calculatePresentValue: true, correctAnnualInstallment: true
  });
  const pega = (...ks) => { for (const k of ks) if (r && r[k] != null && Number.isFinite(Number(r[k]))) return Number(r[k]); return null; };
  const orig = pega("originalValue", "totalOriginalValue", "grossValue", "totalValue");
  const fin = pega("finalValue", "presentValue", "netValue", "totalPresentValue");
  return {
    parcelas: sel.map((p) => ({ id: p.id, venc: p.venc, valor: p.valor })), vencimento: venc,
    original: orig != null ? orig : sel.reduce((t, p) => t + p.valor, 0), final: fin, desconto: orig != null && fin != null ? Math.max(0, orig - fin) : null
  };
}

async function pedido(s, corpo, ip) {
  const tipo = corpo.tipo === "renegociacao" ? "renegociacao" : corpo.tipo === "antecipacao" ? "antecipacao" : "";
  if (!tipo) throw Object.assign(new Error("Pedido inválido."), { http: 400 });
  if (s.visto_por) throw Object.assign(new Error(MSG_PREVIA), { http: 403 });
  const b = await tituloDoCliente(s, corpo.titulo);
  if (await contarLog(s.cpf, "pedido", 864e5) >= MAX_PEDIDOS_DIA) throw Object.assign(new Error("Você já enviou vários pedidos hoje. A cobrança vai responder em breve."), { http: 429 });
  const est = await supabaseAdmin().from("estoque_comercial").select("enterprise_name, name").eq("receivable_bill_id", so(corpo.titulo)).limit(5);
  const linhas = est.data || [];
  const det = corpo.detalhe && typeof corpo.detalhe === "object" ? JSON.parse(JSON.stringify(corpo.detalhe).slice(0, 8000)) : {};
  const ins = await supabaseAdmin().from("cliente_pedidos").insert({
    tipo, cpf: s.cpf, customer_id: String(b.customerId), cliente: s.nome || "", titulo: so(corpo.titulo),
    empreendimento: String((linhas[0] && linhas[0].enterprise_name) || "").trim(), unidade: linhas.map((x) => x.name).filter(Boolean).join(", "),
    detalhe: det, mensagem: String(corpo.mensagem || "").slice(0, 1000)
  }).select("id").single();
  if (ins.error) throw ins.error;
  await registrar(s.cpf, "pedido", so(corpo.titulo), { tipo, id: ins.data.id }, ip);
  return { ok: true, id: ins.data.id };
}

async function meusPedidos(s) {
  const r = await supabaseAdmin().from("cliente_pedidos").select("id, tipo, titulo, status, resposta, criado_em, respondido_em").eq("cpf", s.cpf).order("criado_em", { ascending: false }).limit(20);
  if (r.error) throw r.error;
  return { pedidos: r.data || [] };
}

module.exports = async function handler(req, res) {
  if (String(req.method || "").toUpperCase() === "OPTIONS") return responder(res, 204, {});
  if (String(req.method || "").toUpperCase() !== "POST") return responder(res, 405, { erro: "Use POST." });
  const ip = ipDe(req);
  if (passouLimite("g:" + ip, 40, 60 * 1000)) return responder(res, 429, { erro: "Muitas tentativas. Aguarde um minuto." });
  const corpo = await lerCorpo(req);
  const acao = String(corpo.acao || "");
  try {
    if (acao === "previa") {
      if (passouLimite("p:" + ip, 20, 10 * 60 * 1000)) return responder(res, 429, { erro: "Muitas tentativas. Aguarde alguns minutos." });
      const [st, obj] = await previa(req, corpo, ip);
      return responder(res, st, obj);
    }
    if (acao === "codigo" || acao === "entrar") {
      if (passouLimite("l:" + ip, 8, 10 * 60 * 1000)) return responder(res, 429, { erro: "Muitas tentativas. Aguarde alguns minutos." });
      const [st, obj] = acao === "codigo" ? await pedirCodigo(corpo, ip) : await entrar(corpo, ip);
      return responder(res, st, obj);
    }
    const s = await sessaoDe(req);
    if (!s) return responder(res, 401, { erro: "Sua sessão terminou. Entre de novo.", sair: true });
    if (acao === "sair") { await supabaseAdmin().from("cliente_sessoes").delete().eq("token_hash", s.token_hash); return responder(res, 200, { ok: true }); }
    if (acao === "contratos") return responder(res, 200, Object.assign(await contratos(s), s.visto_por ? { previa: true, vistoPor: s.visto_por } : {}));
    if (acao === "extrato") { const o = await extrato(s, corpo); await registrar(s.cpf, "extrato", so(corpo.titulo), {}, ip, s); return responder(res, 200, o); }
    if (acao === "boleto") return responder(res, 200, await boleto(s, corpo, ip));
    if (acao === "informe") return responder(res, 200, await informe(s, corpo, ip));
    if (acao === "antecipacao") return responder(res, 200, await simularAntecipacao(s, corpo));
    if (acao === "pedido") return responder(res, 200, await pedido(s, corpo, ip));
    if (acao === "pedidos") return responder(res, 200, await meusPedidos(s));
    return responder(res, 400, { erro: "Ação inválida." });
  } catch (e) {
    const st = e && e.http ? e.http : 500;
    if (st >= 500) console.error("[cliente] " + acao + ": " + ((e && e.message) || e));
    return responder(res, st, { erro: st >= 500 ? "Não foi possível concluir agora. Tente de novo em instantes." + (e && e.motivo ? " (" + e.motivo + ")" : "") : e.message });
  }
};

module.exports._teste = { cpfValido, mascararEmail, encargos };
