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
 * - Boleto de parcelas vencidas: em sequência a partir da mais antiga, num boleto só, vencimento em 1 ou 2 dias
 *   úteis; reaproveita a 2ª via válida de uma parcela só; no máximo 3 boletos gerados por CPF por dia.
 * - Boleto a vencer: só já emitido e a até 28 dias do vencimento.
 * - Antecipação: números da aba Quitação da ficha (vencidas atualizadas + VP do Sienge das a vencer).
 */
"use strict";

const crypto = require("crypto");
const { supabaseAdmin } = require("../../lib/supabase-admin");
const { sendMail, graphMailConfigured } = require("../../lib/graph-mail");
const bol = require("../../lib/boleto-cobranca");
const { addBusinessDaysIso, todayIsoSP, isWeekend, isHoliday } = require("../../lib/br-calendar");
const { verificarToken, cadastrosAtivos } = require("../../lib/integra-auth");

const SIENGE = "https://api.sienge.com.br/mouraleite/public/api/v1";
// 11/12/2026: tempos e limites vêm das Configurações gerais do app (configuracoes.app_cliente_config).
const CFG = require("./cliente-config");
const cfg = () => CFG.lerConfig();
const minMs = (m) => m * 60 * 1000;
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
    req.on("data", (c) => { tam += c.length; if (tam < 6e6) partes.push(c); }); // 10/12/2026: documentos da cessão (até ~3,5 MB em base64)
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
    const base = caminho.startsWith("/bulk-data/") ? SIENGE.replace(/\/v1$/, "") : SIENGE;
    const r = await fetch(base + caminho, { headers: { Authorization: auth, Accept: "application/json" } });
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

// vistoPor (11/12/2026): null = só o que o próprio cliente fez; e-mail = só o que a equipe fez naquela sessão vigiada
// (prévia/simulador), para o teste da equipe não gastar o limite do cliente. Sem o parâmetro, conta tudo.
async function contarLogDesde(cpf, acao, desdeEpoch, vistoPor) {
  let q = supabaseAdmin().from("cliente_log").select("id", { count: "exact", head: true })
    .eq("cpf", cpf).eq("acao", acao).gte("criado_em", new Date(desdeEpoch).toISOString());
  if (vistoPor !== undefined) q = vistoPor ? q.eq("detalhe->>visto_por", vistoPor) : q.is("detalhe->>visto_por", null);
  const r = await q;
  return r.count || 0;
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

// 10/12/2026: modo de teste. CPFs em CLIENTE_TESTE_CPFS (variável da Vercel, separados por vírgula) entram sem o
// código por e-mail; os demais seguem com o código. Nenhum CPF fica no código.
function cpfDeTeste(cpf) {
  return !!cpf && String(process.env.CLIENTE_TESTE_CPFS || "").split(/[\s,;]+/).map(so).filter((x) => x.length === 11).includes(cpf);
}
async function entrarTeste(cpf, ip) {
  const cli = await clientesDoCpf(cpf);
  if (!cli.length) return [404, { erro: "Este CPF de teste não tem cadastro de cliente no Sienge." }];
  const token = crypto.randomBytes(32).toString("base64url");
  const nome = String((cli[0] && cli[0].name) || "").trim();
  const ins = await supabaseAdmin().from("cliente_sessoes").insert({ token_hash: sha(token), cpf, customer_ids: cli.map((c) => String(c.id)), nome, expira_em: new Date(Date.now() + minMs((await cfg()).seguranca.sessaoMaxMin)).toISOString(), ip });
  if (ins.error) throw ins.error;
  await registrar(cpf, "entrou_teste", null, {}, ip);
  return [200, { ok: true, token, nome, teste: true }];
}

async function pedirCodigo(corpo, ip) {
  const cpf = so(corpo.cpf);
  if (!cpfValido(cpf)) return [400, { erro: "CPF inválido." }];
  if (cpfDeTeste(cpf)) return [200, { ok: true, semCodigo: true }];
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
  const codigoMin = (await cfg()).seguranca.codigoMin;
  const ins = await db.from("cliente_otp").insert({ cpf, codigo_hash: sha(sal + ":" + codigo), sal, expira_em: new Date(Date.now() + minMs(codigoMin)).toISOString(), ip });
  if (ins.error) throw ins.error;
  const nome = String((cli[0] && cli[0].name) || "").split(" ")[0];
  await sendMail({
    to: email,
    subject: "Seu código de acesso: " + codigo,
    html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#0f172a">
      <p>Olá${nome ? ", " + nome.charAt(0) + nome.slice(1).toLowerCase() : ""}.</p>
      <p>Seu código para entrar na Área do cliente da Moura Leite é:</p>
      <p style="font-size:30px;font-weight:700;letter-spacing:6px;color:#105436">${codigo}</p>
      <p>Ele vale por ${codigoMin} minutos. Se não foi você que pediu, ignore este e-mail.</p></div>`
  });
  await registrar(cpf, "codigo", null, {}, ip);
  return [200, { ok: true, email: mascararEmail(email) }];
}

async function entrar(corpo, ip) {
  const cpf = so(corpo.cpf), codigo = so(corpo.codigo);
  if (cpfValido(cpf) && cpfDeTeste(cpf)) return entrarTeste(cpf, ip);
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
  return [200, await novaSessao(cpf, ip, "entrou")];
}

async function novaSessao(cpf, ip, comoEntrou) {
  const db = supabaseAdmin();
  const cli = await clientesDoCpf(cpf);
  const token = crypto.randomBytes(32).toString("base64url");
  const nome = String((cli[0] && cli[0].name) || "").trim();
  const ins = await db.from("cliente_sessoes").insert({ token_hash: sha(token), cpf, customer_ids: cli.map((c) => String(c.id)), nome, expira_em: new Date(Date.now() + minMs((await cfg()).seguranca.sessaoMaxMin)).toISOString(), ip });
  if (ins.error) throw ins.error;
  await registrar(cpf, comoEntrou, null, {}, ip);
  // Selfie no primeiro acesso só quando ligada nas configurações do app.
  const v = (await cfg()).seguranca.selfie ? await ident().statusVerificacao(cpf).catch(() => ({ status: "desligado" })) : { status: "desligado" };
  return { ok: true, token, nome, verificar: v.status === "aprovado" || v.status === "desligado" ? "" : v.status, motivo: v.motivo || "" };
}

async function sessaoDe(req) {
  const t = String((req.headers || {})["x-cliente-token"] || "").trim();
  if (!t || t.length < 20) return null;
  const db = supabaseAdmin();
  const r = await db.from("cliente_sessoes").select("cpf, customer_ids, nome, expira_em, visto_por, ultimo_uso, criado_em").eq("token_hash", sha(t)).maybeSingle();
  if (r.error || !r.data || Date.parse(r.data.expira_em) < Date.now()) return null;
  // 11/12/2026: sessão do cliente parada além do tempo configurado termina por segurança (a da equipe segue o próprio prazo).
  const uso = Date.parse(r.data.ultimo_uso || r.data.criado_em || "");
  if (!r.data.visto_por && uso && Date.now() - uso > minMs((await cfg()).seguranca.sessaoInativaMin)) {
    db.from("cliente_sessoes").delete().eq("token_hash", sha(t)).then(() => {}, () => {});
    return null;
  }
  delete r.data.ultimo_uso; delete r.data.criado_em;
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
  if (cad.some((x) => /^ADMINISTRADOR( PRINCIPAL)?$/.test(normal(x.perfil)))) return true;
  const perfis = [...new Set(cad.map((x) => String(x.perfil || "").trim()).filter(Boolean))];
  if (!perfis.length) return false;
  const r = await supabaseAdmin().from("perfis").select("permissoes").in("nome", perfis);
  if (r.error) throw r.error;
  return (r.data || []).some((p) => {
    const perms = (p && p.permissoes) || {};
    return PERMS_PREVIA.some((b) => ["_acessar", "_visualizar", "_editar"].some((a) => perms[b + a] === true));
  });
}
// 11/12/2026: administrador do Integra (simulador do app e Configurações gerais do app).
async function ehAdmin(email) {
  const cad = await cadastrosAtivos(email);
  return Array.isArray(cad) && cad.some((x) => /^ADMINISTRADOR( PRINCIPAL)?$/.test(normal(x.perfil)));
}
async function emailIntegra(req) {
  const tok = String((req.headers || {})["x-integra-token"] || "");
  if (!tok) throw Object.assign(new Error("Entre com a sua conta Microsoft da Moura Leite."), { http: 401 });
  const login = await verificarToken(tok).catch(() => ({ ok: false }));
  if (!login.ok) throw Object.assign(new Error("Login da Moura Leite não confirmado."), { http: 401 });
  return String(login.email || "").toLowerCase();
}
// 16/12/2026: Configurações gerais do app também para o perfil com a permissão "Configurações gerais do app".
async function podeCfgApp(email, editar) {
  if (await ehAdmin(email)) return true;
  const cad = await cadastrosAtivos(email);
  const nomes = (Array.isArray(cad) ? cad : []).map((x) => String(x.perfil || "").trim()).filter(Boolean);
  if (!nomes.length) return false;
  const r = await supabaseAdmin().from("perfis").select("permissoes").in("nome", nomes);
  if (r.error) throw r.error;
  // 16/12/2026: gravar exige "Editar" no perfil; ler e ouvir bastam "Acessar".
  return (r.data || []).some((x) => { const q = (x && x.permissoes) || {};
    return editar ? q.sub_cfg_app_geral_editar === true : (q.mod_cfg_app_cliente === true || q.sub_cfg_app_geral_acessar === true || q.sub_cfg_app_geral_visualizar === true || q.sub_cfg_app_geral_editar === true); });
}
async function adminCfg(req, editar) {
  const email = await emailIntegra(req);
  if (!(await podeCfgApp(email, editar))) throw Object.assign(new Error(editar ? "Seu perfil não tem Editar nas Configurações gerais do app." : "Sem permissão para as Configurações gerais do app."), { http: 403 });
  return email;
}
async function admin(req) {
  const email = await emailIntegra(req);
  if (!(await ehAdmin(email))) throw Object.assign(new Error("Disponível só para administrador."), { http: 403 });
  return email;
}
// simulador: true = Simulador do App (Relacionamento › Buscar Cliente), só administrador; mesma sessão vigiada da prévia.
async function previa(req, corpo, ip) {
  const sim = corpo.simulador === true;
  const email = await emailIntegra(req);
  if (sim ? !(await ehAdmin(email)) : !(await podeVerComoCliente(email))) return [403, { erro: sim ? "Simulador disponível só para administrador." : "Sem permissão de Cobrança para ver como cliente." }];
  const previaMin = (await cfg()).seguranca.previaMin;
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
  const ins = await db.from("cliente_sessoes").insert({ token_hash: sha(token), cpf: cpf || "id:" + cid, customer_ids: ids, nome: String(c.data.name || "").trim(), expira_em: new Date(Date.now() + minMs(previaMin)).toISOString(), ip, visto_por: email });
  if (ins.error) throw ins.error;
  await registrar(cpf || "id:" + cid, sim ? "simulador" : "previa", null, { visto_por: email, customerId: cid }, ip);
  return [200, { ok: true, token, nome: String(c.data.name || "").trim(), previa: true, simulador: sim, minutos: previaMin }];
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

async function parcelasAbertas(billId) { return (await lerParcelas(billId)).abertas; }

// Parcelas do título: abertas (para boletos/antecipação) e o valor já pago (velocímetro do contrato).
async function lerParcelas(billId) {
  // 10/12/2026: paginado (limit 200 + offset). Contrato com mais de 200 parcelas perdia as últimas.
  const todas = [];
  for (let offset = 0; offset < 4000; offset += 200) {
    const j = await siengeGet("/accounts-receivable/receivable-bills/" + so(billId) + "/installments?limit=200&offset=" + offset);
    const rows = (j && (j.results || (Array.isArray(j) ? j : null))) || [];
    if (!rows.length) break;
    todas.push(...rows);
    const total = j && j.resultSetMetadata && Number(j.resultSetMetadata.count);
    if (rows.length < 200 || (Number.isFinite(total) && todas.length >= total)) break;
  }
  let pago = 0, qtdPagas = 0;
  todas.forEach((i) => {
    const recs = Array.isArray(i.receipts) ? i.receipts : [];
    let v = recs.reduce((t, r) => t + (Number(r.receiptValue || r.value || r.netReceiptValue) || 0), 0);
    if (!(v > 0.009)) v = Number(i.receiptValue) || 0;
    if (!(v > 0.009) && Number(i.installmentSituation) === 2) v = Number(i.originalValue || i.value) || 0;
    pago += v;
    if (v > 0.009 && !(saldo(i) > 0.009 && (i.installmentSituation == null || Number(i.installmentSituation) === 1))) qtdPagas++;
  });
  const abertas = abertasDe(todas);
  // 10/12/2026: valor ORIGINAL da última parcela do contrato (maior vencimento), para o convite de recompra do lote quitado.
  // Não usa o valor pago: quem quitou várias parcelas de uma vez pagou um total que distorce a conta.
  const ultima = todas.filter((i) => i.dueDate).sort((x, y) => String(y.dueDate).localeCompare(String(x.dueDate)))[0];
  const ultimaOriginal = ultima ? Math.round((Number(ultima.originalValue || ultima.value) || 0) * 100) / 100 : 0;
  return { abertas, pago: Math.round(pago * 100) / 100, qtdPagas, qtdParcelas: qtdPagas + abertas.length, indexador: indexadorDe(todas), ultimaOriginal, todas, puladas: puladasDe(todas, abertas) };
}

// 10/12/2026: reajuste do contrato, com a mesma regra da aba Repactuações do Integra (js/cobranca/repactuacoes.js,
// readIndexerRef/pickContractIndexer/isRealIndexer): o índice mais comum nas parcelas que não seja REAL/0; o reajuste
// cai todo ano no mês da venda, a partir do ano seguinte.
function ehIndiceReal(id, nome) {
  const sid = id == null || id === "" ? "" : String(id).trim();
  const n = String(nome || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();
  return sid === "0" || n === "0" || n === "REAL" || n.endsWith(" - REAL") || /^0\s*[-–]\s*REAL$/.test(n);
}
function indiceDaParcela(o) {
  if (!o) return null;
  const ni = o.indexer && typeof o.indexer === "object" ? o.indexer : null;
  const cd = o.condition && typeof o.condition === "object" ? o.condition : null;
  let id = [o.indexerId, o.idIndexer, o.indexadorId, o.correctionIndexerId, o.monetaryCorrectionIndexerId, o.mainIndexerId, o.indexerCode, ni && ni.id, ni && ni.indexerId, cd && cd.indexerId, cd && cd.idIndexer, typeof o.indexer !== "object" ? o.indexer : null]
    .find((v) => v != null && v !== "");
  let nome = o.indexerName || o.indexerDescription || o.correctionIndexerName || (ni && (ni.description || ni.name)) || (cd && (cd.indexerName || cd.indexerDescription)) || "";
  if (typeof nome === "object") nome = nome.name || nome.description || "";
  if ((id == null || id === "") && nome) { const m = String(nome).match(/^\s*(\d{1,2})\s*[-–]/); if (m) id = m[1]; }
  if ((id == null || id === "") && !nome) return null;
  return { id: id == null || id === "" ? null : String(id), nome: String(nome || "") };
}
function indexadorDe(parcelas) {
  const cont = new Map();
  (parcelas || []).forEach((p) => {
    const r = indiceDaParcela(p);
    if (!r) return;
    const k = r.id != null ? r.id : r.nome;
    const o = cont.get(k) || { id: r.id, nome: r.nome, n: 0 };
    o.n++; if (!o.nome && r.nome) o.nome = r.nome;
    cont.set(k, o);
  });
  const todos = [...cont.values()];
  if (!todos.length) return null;
  const corrige = todos.filter((x) => !ehIndiceReal(x.id, x.nome)).sort((a, b) => b.n - a.n);
  return corrige.length ? { id: corrige[0].id, nome: corrige[0].nome, real: false } : { id: "0", nome: "REAL", real: true };
}
let indicesSienge = null;
async function lerIndicesSienge() {
  if (!indicesSienge) {
    const j = await siengeGet("/indexers?limit=200");
    indicesSienge = new Map(((j && j.results) || []).map((x) => [String(x.id), { nome: String(x.name || x.description || "").trim(), retro: Number(x.revenueRetroactivity) || 0 }]));
  }
  return indicesSienge;
}
async function nomeDoIndice(id, nome) {
  const n = String(nome || "").replace(/^\s*\d{1,2}\s*[-–]\s*/, "").trim();
  if (n && !/^\d+$/.test(n)) return n;
  try { const x = (await lerIndicesSienge()).get(String(id)); return (x && x.nome) || ""; } catch (e) { return ""; }
}
async function retroDoIndice(id) {
  try { const x = (await lerIndicesSienge()).get(String(id)); return x ? x.retro : 0; } catch (e) { return 0; }
}
// 10/12/2026: quanto o índice do contrato acumulou, com a mesma conta da aba Repactuações do Integra
// (js/cobranca/repactuacoes.js): 12 meses da série do Banco Central (SGS) até o mês de referência do índice
// (mês do reajuste + revenueRetroactivity do indexador no Sienge). Acumulado negativo não reduz a parcela.
const SERIE_BCB = [[/INCC[\s-]*DI/, "192"], [/INCC/, "7456"], [/IGP[\s-]*M/, "189"], [/IPCA/, "433"]];
const serieDoIndice = (nome) => { const n = String(nome || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase(); const a = SERIE_BCB.find(([re]) => re.test(n)); return a ? a[1] : null; };
const seriesBcb = new Map();
async function serieBcb(cod) {
  const c = seriesBcb.get(cod);
  if (c && Date.now() - c.em < 6 * 3600000) return c.taxas;
  const sgs = require("./bcb-sgs");
  const d0 = new Date(Date.now() - 40 * 31 * 86400000);
  const ini = "01/" + String(d0.getUTCMonth() + 1).padStart(2, "0") + "/" + d0.getUTCFullYear();
  let L = null;
  try { L = await sgs.fetchBcb(cod, ini); } catch (e) {}
  if (!L) { try { L = await sgs.fetchIpea(cod, ini); } catch (e) {} }
  if (!L || !L.length) throw new Error("Série do Banco Central indisponível");
  const taxas = {};
  L.forEach((x) => { const p = String(x.data || "").split("/"); const v = parseFloat(x.valor); if (p.length === 3 && Number.isFinite(v)) taxas[p[2] + "-" + p[1]] = v; });
  seriesBcb.set(cod, { em: Date.now(), taxas });
  return taxas;
}
function acumulado12(taxas, mesAjuste, anoAjuste, retro) {
  let m = mesAjuste + retro, a = anoAjuste;
  while (m < 1) { m += 12; a--; }
  while (m > 12) { m -= 12; a++; }
  let mult = 1, n = 0, ultimo = "";
  for (let i = 0; i < 12; i++) {
    let mm = m - i, aa = a;
    while (mm < 1) { mm += 12; aa--; }
    const k = aa + "-" + String(mm).padStart(2, "0");
    if (taxas[k] !== undefined) { mult *= 1 + taxas[k] / 100; n++; if (!ultimo || k > ultimo) ultimo = k; }
  }
  const pct = Math.round((mult - 1) * 10000) / 100;
  return { pct, aplicado: pct < 0 ? 0 : pct, mesesApurados: n, fechado: n === 12, ultimoMesApurado: ultimo };
}
async function reajusteDoIndice(r) {
  if (!r || r.sem || !r.indice || !r.mes || !r.ano) return null;
  const cod = serieDoIndice(r.indice);
  if (!cod) return { indice: r.indice, mes: r.mes, ano: r.ano, semSerie: true };
  const taxas = await serieBcb(cod);
  const retro = Number(r.retro) || 0;
  const proximo = Object.assign({ mes: r.mes, ano: r.ano }, acumulado12(taxas, r.mes, r.ano, retro));
  const anoAnt = r.ano - 1;
  const ultimo = r.anoVenda && anoAnt > r.anoVenda ? Object.assign({ mes: r.mes, ano: anoAnt }, acumulado12(taxas, r.mes, anoAnt, retro)) : null;
  return { indice: r.indice, proximo, ultimo: ultimo && ultimo.fechado ? ultimo : null };
}
function proximoReajuste(dataVenda, hoje) {
  const p = String(dataVenda || "").slice(0, 10).split("-").map(Number);
  if (!(p[0] > 1990) || !(p[1] >= 1 && p[1] <= 12)) return null;
  const h = String(hoje).split("-").map(Number);
  let ano = p[0] + 1;
  while (ano < h[0] || (ano === h[0] && p[1] < h[1])) ano++;
  return { mes: p[1], ano };
}
// Pago do contrato como na ficha do cliente do computador (js/nucleo/app.js, KPIs da ficha), a partir do extrato
// do cliente (/customer-financial-statements): contrato = Σ valor original das parcelas; pago = Σ recebido − Σ desconto,
// sem as baixas de distrato/cancelamento; % = pago ÷ contrato.
function ehBaixa(rec) {
  const t = String((rec && (rec.type || rec.receiptType || rec.receiptTypeId || rec.typeId)) || "").trim().toLowerCase();
  const x = String((rec && (rec.typeName || rec.receiptTypeName || rec.description || rec.historic || rec.history)) || "").toLowerCase();
  const b = (t + " " + x).normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (b.includes("distrato") || b.includes("cancel")) return true;
  return t === "3" || t === "7";
}
async function extratoDoCliente(customerId) {
  const j = await siengeGet("/customer-financial-statements?customerId=" + encodeURIComponent(customerId) + "&includeSubJudice=true&includeRemadeInstallments=N&includeRenegotiation=N");
  const mapa = new Map();
  ((j && j.results) || []).forEach((it) => (((it && it.billsReceivable) || [])).forEach((b) => {
    const k = String(b.billReceivableId || b.receivableBillId || "");
    if (k && !mapa.has(k)) mapa.set(k, b);
  }));
  return mapa;
}
function pagoDoExtrato(b) {
  if (!b || !Array.isArray(b.installments) || !b.installments.length) return null;
  let contrato = 0, recebido = 0, desconto = 0;
  b.installments.forEach((i) => {
    contrato += Number(i.originalValue) || 0;
    (Array.isArray(i.receipts) ? i.receipts : []).forEach((r) => {
      if (ehBaixa(r)) return;
      recebido += Number(r.receiptValue) || 0;
      desconto += Number(r.discountValue) || 0;
    });
  });
  const pago = Math.max(0, recebido - desconto);
  const r2 = (v) => Math.round(v * 100) / 100;
  return { valorContrato: r2(contrato), pago: r2(pago), pct: contrato > 0.009 ? Math.min(100, Math.round(pago / contrato * 1000) / 10) : null };
}

/* 10/12/2026: quantas parcelas já foram pagas, pelo extrato. A leitura de parcelas do título (lerParcelas) só traz as
   em aberto, então a conta de pagas dava 0. Paga = teve recebimento e não está entre as abertas (ou, sem id para
   comparar, o recebido cobre o valor da parcela). */
function pagasDoExtrato(b, abertas) {
  if (!b || !Array.isArray(b.installments) || !b.installments.length) return null;
  const abertasIds = new Set((abertas || []).map((x) => String(x.id)));
  let n = 0;
  b.installments.forEach((i) => {
    let liq = 0;
    (Array.isArray(i.receipts) ? i.receipts : []).forEach((r) => { if (!ehBaixa(r)) liq += (Number(r.receiptValue) || 0) - (Number(r.discountValue) || 0); });
    if (!(liq > 0.009)) return;
    const id = i.installmentId != null ? String(i.installmentId) : "";
    if (id ? !abertasIds.has(id) : liq >= (Number(i.originalValue) || 0) - 0.01) n++;
  });
  return n;
}

/* 10/12/2026: última parcela paga pelo extrato (lerParcelas só traz as em aberto): o valor ORIGINAL da parcela paga de
   maior vencimento (não o valor recebido, que distorce quando o cliente quita várias de uma vez) e a data do último
   recebimento (data da quitação quando o estoque não tem). */
function ultimaPagaDoExtrato(b) {
  if (!b || !Array.isArray(b.installments) || !b.installments.length) return null;
  let ult = null, dataRec = "";
  b.installments.forEach((i) => {
    let liq = 0;
    (Array.isArray(i.receipts) ? i.receipts : []).forEach((r) => {
      if (ehBaixa(r)) return;
      liq += (Number(r.receiptValue) || 0) - (Number(r.discountValue) || 0);
      const d = String(r.receiptDate || r.paymentDate || r.creditDate || r.date || "").slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d > dataRec) dataRec = d;
    });
    if (!(liq > 0.009)) return;
    const venc = String(i.dueDate || "").slice(0, 10);
    if (!ult || venc > ult.venc) ult = { venc, valor: Number(i.originalValue) || 0 };
  });
  return ult ? { valor: Math.round(ult.valor * 100) / 100, data: dataRec } : null;
}

// 11/12/2026: parcela pulada = vencida em aberto com uma parcela de vencimento POSTERIOR já paga.
function puladasDe(todas, abertas) {
  const hoje = todayIsoSP();
  const pagas = todas.filter((i) => i.dueDate && (Number(i.installmentSituation) === 2 || (saldo(i) <= 0.009 && Array.isArray(i.receipts) && i.receipts.length)))
    .map((i) => String(i.dueDate).slice(0, 10)).sort();
  const ultPaga = pagas[pagas.length - 1] || "";
  return abertas.filter((p) => p.venc && p.venc < hoje && ultPaga && p.venc < ultPaga)
    .map((p) => ({ id: p.id, venc: p.venc, valor: p.valor, pagaDepois: pagas.find((d) => d > p.venc) || ultPaga }));
}
// 11/12/2026: dias úteis do mês (sem fim de semana nem feriado nacional): 1º, 2º, penúltimo e último.
function diasUteisDoMes(iso) {
  const y = Number(String(iso).slice(0, 4)), m = Number(String(iso).slice(5, 7));
  const fim = new Date(Date.UTC(y, m, 0)).getUTCDate(), L = [];
  for (let d = 1; d <= fim; d++) {
    const parts = { year: y, month: m, day: d, weekday: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
    if (!isWeekend(parts) && !isHoliday(parts)) L.push(y + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0"));
  }
  return L;
}
// Janela da antecipação/quitação: não no 1º dia útil (contratos sendo atualizados) nem no último (o valor de
// quitação só vale até o penúltimo dia útil).
async function janelaAntecipacao(hoje) {
  const b = (await cfg()).boletos;
  const L = diasUteisDoMes(hoje);
  const prox = (() => { const y = Number(hoje.slice(0, 4)), m = Number(hoje.slice(5, 7)); const n = m === 12 ? (y + 1) + "-01-01" : y + "-" + String(m + 1).padStart(2, "0") + "-01"; return diasUteisDoMes(n); })();
  const validoAte = L[L.length - 2] || L[L.length - 1] || hoje;
  if (b.antecipaBloqueia1oDiaUtil && hoje === L[0]) return { ok: false, motivo: "primeiro", aPartirDe: L[1] || hoje, mensagem: "Os contratos são atualizados no 1º dia útil do mês. Você pode consultar e antecipar a partir de " + brData(L[1] || hoje) + " (2º dia útil)." };
  if (b.antecipaBloqueiaUltimoDiaUtil && hoje === L[L.length - 1]) return { ok: false, motivo: "ultimo", aPartirDe: prox[1] || prox[0], mensagem: "O valor de quitação só vale até o penúltimo dia útil do mês, por isso hoje não dá para gerar a antecipação. Volte a partir de " + brData(prox[1] || prox[0]) + "." };
  return { ok: true, validoAte, mensagem: "Valor válido até " + brData(validoAte) + " (penúltimo dia útil do mês)." };
}
// Jurídico (11/12/2026): cliente sub judice no Sienge (última foto da inadimplência) ou título marcado como sub
// judice no Integra (settings/subjudice_integra, chave "cliente-título"). Cache de 10 min.
let _jur = null, _jurEm = 0;
async function emJuridico(customerId, billId) {
  if (!(await cfg()).boletos.bloqueiaJuridico) return false;
  if (!_jur || Date.now() - _jurEm > 6e5) {
    const sienge = new Set(), integra = new Set();
    try {
      const r = await supabaseAdmin().from("inadimplencia_snapshots").select("subjudice_detail").not("subjudice_detail", "is", null).order("date", { ascending: false }).limit(1).maybeSingle();
      const cl = (r && r.data && r.data.subjudice_detail && r.data.subjudice_detail.clients) || [];
      (Array.isArray(cl) ? cl : []).forEach((c) => { if (c && c.id != null) sienge.add(String(c.id)); });
    } catch (e) { console.warn("[cliente] sub judice Sienge: " + e.message); }
    try {
      const v = await lerSettingJson("settings/subjudice_integra");
      const c = (v && v.clients) || {};
      Object.keys(c).forEach((k) => { if (c[k] && c[k].on !== false) integra.add(k); });
    } catch (e) { console.warn("[cliente] sub judice Integra: " + e.message); }
    _jur = { sienge, integra }; _jurEm = Date.now();
  }
  const cid = String(customerId || ""), bid = so(billId);
  return _jur.sienge.has(cid) || _jur.integra.has(cid + "-" + bid);
}
const MSG_JURIDICO = "Este contrato está com o nosso jurídico, por isso o boleto não pode ser gerado pelo app. Fale com a nossa central: 4020-2109 (telefone e WhatsApp).";

function abertasDe(lista) {
  return lista.filter((i) => {
    const aberta = i.installmentSituation == null || Number(i.installmentSituation) === 1;
    return aberta && i.installmentId != null && saldo(i) > 0.009;
  }).map((i) => ({ id: Number(i.installmentId), venc: String(i.dueDate || "").slice(0, 10), valor: Math.round(saldo(i) * 100) / 100, original: Math.round((Number(i.originalValue) || saldo(i)) * 100) / 100, boleto: i.generatedBillet === true, n: i.installmentNumber || null, tipo: String(i.conditionType || i.paymentTerm || "") }))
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

// Evolução da obra para o cliente (10/12/2026): resumida e sem datas. % concluído = físico real do último RAO
// (arredondado de 5 em 5); fases pela ordem do Acompanhamento de obra: as que já passaram do previsto aparecem como
// concluídas, a seguinte como em andamento e as demais como próximas. Nenhuma data sai para o cliente.
async function obrasMapa() {
  const db = supabaseAdmin();
  const [a, r] = await Promise.all([
    db.from("engenharia_acompanhamento").select("id, infra, lazer, cliente, tvo_cliente, extra"),
    db.from("engenharia_rao").select("obra_cc, ref_mes, dados").order("ref_mes", { ascending: false })
  ]);
  const acomp = {};
  (a.data || []).forEach((x) => { acomp[String(x.id)] = x; });
  const fis = {};
  (r.data || []).forEach((x) => {
    const cc = String(x.obra_cc);
    if (fis[cc] != null) return;
    const d = x.dados || {}, i = (d.meses || []).indexOf(x.ref_mes);
    const v = i >= 0 && d.fisico && Array.isArray(d.fisico.real) ? Number(d.fisico.real[i]) : NaN;
    if (Number.isFinite(v)) fis[cc] = v;
  });
  return { acomp, fis };
}
function obraDe(m, empId, hoje) {
  if (!m || !empId) return null;
  const a = m.acomp[empId];
  const cc = Object.keys(m.fis).find((k) => k === empId) || Object.keys(m.fis).find((k) => k.slice(0, 3) === empId.slice(0, 3));
  const f = cc != null ? m.fis[cc] : null;
  if (!a && f == null) return null;
  const fases = [["infra", "Infraestrutura"], ["lazer", "Área de lazer"], ["cliente", "Liberação dos lotes"]].filter(([k]) => a && a[k]);
  let andamento = false;
  const etapas = fases.map(([k, nome]) => {
    const passou = String(a[k]).slice(0, 10) < hoje;
    if (passou && !andamento) return { nome, st: "ok" };
    if (!andamento) { andamento = true; return { nome, st: "andamento" }; }
    return { nome, st: "proxima" };
  });
  const pct = f == null ? null : Math.max(0, Math.min(100, Math.round(f / 5) * 5));
  // 11/12/2026: a data do TVO do cliente (Previsão TVO Cliente do Acompanhamento de obra) passa a ser mostrada;
  // com o TVO marcado como entregue (TVO entregue, extra.tvoEntregue), vai a data da entrega.
  const ex = (a && a.extra) || {};
  const tvoEnt = ex.tvoEntregue ? String(ex.tvoEntregue === true ? (ex.tvoEntregueEm || "") : ex.tvoEntregue).slice(0, 10) : "";
  const tvo = ex.tvoEntregue ? { entregue: true, data: /^\d{4}-\d{2}-\d{2}$/.test(tvoEnt) ? tvoEnt : "" }
    : a && a.tvo_cliente ? { entregue: false, data: String(a.tvo_cliente).slice(0, 10) } : null;
  if (pct === 100 && etapas.every((e) => e.st === "ok")) return { pct: 100, etapas, concluida: true, tvo };
  return { pct, etapas, tvo };
}

async function contratos(s) {
  const db = supabaseAdmin();
  const ids = s.customer_ids;
  if (!ids.length) return { nome: s.nome, contratos: [] };
  const est = await db.from("estoque_comercial").select("enterprise_name, enterprise_id, name, receivable_bill_id, contract_number, rel_fin, quitacao_date, customer_id, received_amount").in("customer_id", ids.map(Number).filter(Boolean));
  const porTitulo = new Map();
  (est.data || []).forEach((r) => {
    const k = String(r.receivable_bill_id || "");
    if (!k) return;
    const o = porTitulo.get(k) || { titulo: k, empreendimento: String(r.enterprise_name || "").trim(), unidades: [], contrato: String(r.contract_number || ""), situacao: r.rel_fin || "" };
    if (r.name && !o.unidades.includes(r.name)) o.unidades.push(r.name);
    o.recebido = Math.max(Number(o.recebido) || 0, Number(r.received_amount) || 0);
    if (r.enterprise_id && !o.empId) o.empId = String(r.enterprise_id);
    if (r.customer_id && !o.customerId) o.customerId = String(r.customer_id);
    if (r.quitacao_date && !o.quitadoEm) o.quitadoEm = String(r.quitacao_date).slice(0, 10);
    porTitulo.set(k, o);
  });
  // Títulos do Sienge (pega os que ainda não estão no estoque, ex.: outros produtos).
  for (const cid of ids) {
    try {
      const j = await siengeGet("/accounts-receivable/receivable-bills?customerId=" + encodeURIComponent(cid) + "&limit=100");
      ((j && j.results) || []).forEach((b) => {
        const k = String(b.receivableBillId || b.id || "");
        if (!k || porTitulo.has(k)) return;
        porTitulo.set(k, { titulo: k, empreendimento: "", unidades: String(b.units || "").split(/[;,|]/).map((x) => x.trim()).filter(Boolean), contrato: "", situacao: "", customerId: String(cid) });
      });
    } catch (e) { /* segue com o estoque */ }
  }
  // 10/12/2026: título que não está no estoque (ex.: 14262) vinha sem empreendimento e unidade. Completa pelo
  // contrato de venda do Sienge (/sales-contracts?customerId) e pelo nome do empreendimento no estoque.
  // 10/12/2026: o contrato de venda também dá a data da venda, base do mês do reajuste anual.
  const porBill = new Map();
  for (const cid of ids) {
    try {
      const j = await siengeGet("/sales-contracts?customerId=" + encodeURIComponent(cid) + "&limit=100");
      ((j && j.results) || []).forEach((v) => { const k = String(v.receivableBillId || ""); if (k && !porBill.has(k)) porBill.set(k, v); });
    } catch (e) { /* sem contrato de venda */ }
  }
  const semNome = [...porTitulo.values()].filter((c) => !c.empreendimento);
  if (semNome.length) {
    const empIds = [...new Set(semNome.map((c) => porBill.get(c.titulo)).filter((v) => v && v.enterpriseId).map((v) => Number(v.enterpriseId)))];
    const nomes = new Map();
    if (empIds.length) {
      try {
        const r = await db.from("estoque_comercial").select("enterprise_id, enterprise_name").in("enterprise_id", empIds).limit(500);
        ((r && r.data) || []).forEach((x) => { if (x.enterprise_name && !nomes.has(String(x.enterprise_id))) nomes.set(String(x.enterprise_id), String(x.enterprise_name).trim()); });
      } catch (e) { /* sem nome */ }
    }
    semNome.forEach((c) => {
      const v = porBill.get(c.titulo);
      if (!v) return;
      if (v.enterpriseId && !c.empId) c.empId = String(v.enterpriseId);
      c.empreendimento = nomes.get(String(v.enterpriseId)) || String(v.enterpriseName || "").trim();
      const uni = (Array.isArray(v.salesContractUnits) ? v.salesContractUnits : []).map((u) => String(u.name || "").trim()).filter(Boolean);
      uni.forEach((u) => { if (!c.unidades.includes(u)) c.unidades.push(u); });
      if (!c.contrato) c.contrato = String(v.number || v.contractNumber || "");
    });
  }
  const hoje = todayIsoSP();
  const obras = await obrasMapa().catch(() => null);
  const extrato = new Map();
  for (const cid of ids) {
    try { (await extratoDoCliente(cid)).forEach((v, k) => { if (!extrato.has(k)) extrato.set(k, v); }); }
    catch (e) { console.warn("[cliente] customer-financial-statements: " + e.message); }
  }
  const lista = [];
  for (const c of [...porTitulo.values()].filter((c) => c.situacao !== "distratado").slice(0, 8)) {
    let p = [], pago = 0, lp = null;
    try { lp = await lerParcelas(c.titulo); p = lp.abertas; pago = lp.pago; } catch (e) { c.erro = "Não foi possível ler as parcelas agora."; }
    if (lp) { c.qtdParcelas = lp.qtdParcelas; c.qtdPagas = lp.qtdPagas; c.ultimaParcela = lp.ultimaOriginal || 0; }
    c.reajuste = null;
    if (lp && lp.indexador && p.length) {
      if (lp.indexador.real) c.reajuste = { sem: true };
      else {
        const v = porBill.get(String(c.titulo)) || {};
        const dv = v.saleDate || v.contractDate || v.issueDate || v.emissionDate || v.date || "";
        const prox = proximoReajuste(dv, hoje);
        const indice = await nomeDoIndice(lp.indexador.id, lp.indexador.nome);
        if (prox) c.reajuste = Object.assign({ indice, retro: await retroDoIndice(lp.indexador.id), anoVenda: Number(String(dv).slice(0, 4)) || null }, prox);
      }
    }
    const venc = p.filter((x) => x.venc && x.venc < hoje).map((x) => Object.assign(x, encargos(x.valor, x.venc, hoje)));
    const aVencer = p.filter((x) => !x.venc || x.venc >= hoje);
    // 10/12/2026: na lista de boletos só entram parcelas a vencer em até 28 dias com boleto já emitido no banco.
    const limite = maisDias(hoje, DIAS_BOLETO);
    const perto = aVencer.filter((x) => x.venc && x.venc <= limite).slice(0, 4);
    const boletos = [];
    for (const x of perto) {
      try { const sv = await bol.segundaVia(c.titulo, x.id); if (sv && sv.url) boletos.push(x); } catch (e) { /* sem boleto emitido */ }
    }
    const ex = pagoDoExtrato(extrato.get(String(c.titulo)));
    const nPagas = lp ? pagasDoExtrato(extrato.get(String(c.titulo)), p) : null;
    if (nPagas != null && nPagas > (c.qtdPagas || 0)) { c.qtdPagas = nPagas; c.qtdParcelas = nPagas + p.length; }
    const up = ultimaPagaDoExtrato(extrato.get(String(c.titulo)));
    if (up && up.valor > 0.009) c.ultimaParcela = up.valor;
    if (up && up.data && !c.quitadoEm && c.situacao === "quitado" && !p.length) c.quitadoEm = up.data;
    c.semJuros = contratoSemJuros(porBill.get(String(c.titulo)));
    // 11/12/2026: regras do boleto das vencidas, gravidade do atraso, parcela pulada, jurídico e boleto já aberto.
    const conf = await cfg();
    c.juridico = await emJuridico(c.customerId || ids[0], c.titulo).catch(() => false);
    c.puladas = lp ? lp.puladas : [];
    c.maxDiasAtraso = venc.length ? venc[0].dias || Math.round((Date.parse(hoje + "T12:00:00Z") - Date.parse(venc[0].venc + "T12:00:00Z")) / 864e5) : 0;
    if (venc.length) {
      c.regra = CFG.regraVencidas(conf, venc.length);
      c.gravidade = CFG.gravidade(conf, venc.length, c.maxDiasAtraso);
      c.diasUteis = Array.from({ length: c.regra.prazo }, (_, k) => addBusinessDaysIso(hoje, k + 1));
      try { c.boletoAberto = await boletoVencidasAberto(s.cpf, c.titulo, venc); } catch (e) { c.boletoAberto = null; }
    }
    const vInfo = porBill.get(String(c.titulo)) || {};
    if (c.situacao !== "quitado" && p.length) c.construcao = await construcaoDoLote(c, c.customerId || ids[0]).catch(() => null);
    c.dataContrato = String(vInfo.saleDate || vInfo.contractDate || vInfo.issueDate || "").slice(0, 10);
    // 13/12/2026: contrato com parcela vencida não gera boleto de parcela a vencer (a 2ª via já emitida continua).
    c.aVencerBloqueado = venc.length > 0;
    c.semBoleto = conf.boletos.gerarAVencer && !c.juridico && !venc.length ? perto.filter((x) => !boletos.includes(x)).map((x) => ({ id: x.id, venc: x.venc, valor: x.valor })) : [];
    lista.push(Object.assign(c, {
      pago: ex ? ex.pago : (pago || c.recebido || 0), valorContrato: ex ? ex.valorContrato : null, pct: ex ? ex.pct : null, obra: obraDe(obras, c.empId, hoje), boletos, proxBoleto: (aVencer.find((x) => x.venc && x.venc > limite) || {}).venc || "",
      vencidas: venc, aVencer: aVencer.slice(0, 24), qtdAVencer: aVencer.length,
      totalVencido: Math.round(venc.reduce((t, x) => t + x.valor, 0) * 100) / 100,
      totalEncargos: Math.round(venc.reduce((t, x) => t + x.multa + x.juros, 0) * 100) / 100,
      totalAVencer: Math.round(aVencer.reduce((t, x) => t + x.valor, 0) * 100) / 100
    }));
  }
  // 13/12/2026: o botão Mapa só aparece quando o empreendimento tem mapa no armazenamento.
  // 12/12/2026: mesma regra da tela do mapa (mapas()): só conta se houver o mapa geral (geral*) ou o mapas/<id>.pdf
  // antigo. Sem o código do empreendimento ou se a leitura falhar, o botão não aparece.
  const empIds = [...new Set(lista.map((c) => String(c.empId || "")).filter((x) => /^\d+$/.test(x)))];
  const tem = {}; await Promise.all(empIds.map(async (id) => { tem[id] = await temMapaGeral(id).catch(() => false); }));
  lista.forEach((c) => { c.temMapa = !!tem[String(c.empId || "")]; });
  // 12/12/2026 (Z39): lote quitado já registrado, financiado ou com matrícula enviada não pede mais o registro.
  try { await docs().situacaoRegistro(lista, s); } catch (e) { console.warn("[cliente] registro: " + e.message); }
  return { nome: s.nome, contratos: lista.filter((c) => c.erro || c.vencidas.length || c.qtdAVencer || c.situacao === "quitado") };
}
// Empreendimentos com mapa: pasta mapas/<id>/ (com arquivos) ou o mapas/<id>.pdf antigo. Guardado por 10 min.
let mapasCache = null;
const mapaGeralCache = {};
async function temMapaGeral(empId) {
  const k = mapaGeralCache[empId]; if (k && Date.now() - k.em < 10 * 60e3) return k.tem;
  const st = supabaseAdmin().storage.from("arquivos");
  const r = await st.list("mapas/" + empId, { limit: 1000 });
  if (r.error) throw r.error;
  let tem = ((r.data || []).some((o) => o && o.id && /^geral/i.test(o.name)));
  if (!tem) { const leg = await st.list("mapas", { limit: 10, search: empId + ".pdf" }); tem = ((leg && leg.data) || []).some((o) => o && o.name === empId + ".pdf"); }
  mapaGeralCache[empId] = { em: Date.now(), tem };
  return tem;
}
async function empsComMapa() {
  if (mapasCache && Date.now() - mapasCache.em < 10 * 60e3) return mapasCache.ids;
  const r = await supabaseAdmin().storage.from("arquivos").list("mapas", { limit: 1000 });
  if (r.error) throw r.error;
  const ids = new Set();
  ((r && r.data) || []).forEach((o) => { const m = String((o && o.name) || "").match(/^(\d+)(\.pdf)?$/i); if (m) ids.add(m[1]); });
  mapasCache = { em: Date.now(), ids };
  return ids;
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

// 11/12/2026: mapas do empreendimento (Configurações › Projeto Urbanístico, js/nucleo/mapa-empreendimentos.js):
// mapas/<id>/geral.* e mapas/<id>/quadra-<Q>.* no bucket "arquivos" (legado: mapas/<id>.pdf). O cliente vê o mapa
// geral e o da quadra do lote dele, por link assinado de 1 hora.
const normQ = (q) => String(q || "").toUpperCase().replace(/^([A-Z]*)0+(\d)/, "$1$2");
function quadraDoLote(unidade) {
  const u = String(unidade || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim().replace(/^\d{4,5}\s*-\s*/, "");
  const m = u.match(/^([A-Z]{1,2}\d{0,3}|\d{1,3})\s*[-\s/]\s*\d/) || u.match(/^QUADRA\s*([A-Z0-9]{1,4})/);
  return m ? normQ(m[1]) : "";
}
async function mapas(s, corpo) {
  const b = await tituloDoCliente(s, corpo.titulo);
  const titulo = so(corpo.titulo);
  const db = supabaseAdmin();
  let empId = "", unidade = "", empreendimento = "";
  try {
    const r = await db.from("estoque_comercial").select("enterprise_id, enterprise_name, name").eq("receivable_bill_id", Number(titulo)).limit(1);
    const x = r && r.data && r.data[0];
    if (x) { empId = String(x.enterprise_id || ""); unidade = String(x.name || ""); empreendimento = String(x.enterprise_name || "").trim(); }
  } catch (e) { /* segue pelo Sienge */ }
  if (!empId) {
    try {
      const j = await siengeGet("/sales-contracts?customerId=" + encodeURIComponent(b.customerId) + "&limit=100");
      const v = ((j && j.results) || []).find((x) => String(x.receivableBillId || "") === titulo);
      if (v) { empId = String(v.enterpriseId || ""); unidade = ((v.salesContractUnits || [])[0] || {}).name || ""; empreendimento = String(v.enterpriseName || "").trim(); }
    } catch (e) { /* sem contrato de venda */ }
  }
  const out = { empreendimento, unidade, quadraLote: quadraDoLote(unidade), geral: [], quadra: null };
  if (!/^\d+$/.test(empId)) return out;
  const st = db.storage.from("arquivos");
  const assinar = async (caminho) => { const u = await st.createSignedUrl(caminho, 3600); return u && u.data && u.data.signedUrl ? u.data.signedUrl : ""; };
  const lista = await st.list("mapas/" + empId, { limit: 1000 });
  const itens = ((lista && lista.data) || []).filter((o) => o && o.id);
  const gerais = itens.filter((o) => /^geral/i.test(o.name)).sort((a, c) => a.name.localeCompare(c.name, "pt-BR", { numeric: true }));
  for (const g of gerais) { const url = await assinar("mapas/" + empId + "/" + g.name); if (url) out.geral.push({ nome: "Mapa do empreendimento" + (gerais.length > 1 ? " " + (out.geral.length + 1) : ""), url }); }
  if (!out.geral.length) {
    const leg = await st.list("mapas", { limit: 10, search: empId + ".pdf" });
    if (((leg && leg.data) || []).some((o) => o && o.name === empId + ".pdf")) { const url = await assinar("mapas/" + empId + ".pdf"); if (url) out.geral.push({ nome: "Mapa do empreendimento", url }); }
  }
  if (out.quadraLote) {
    const q = itens.find((o) => { const m = o.name.match(/^quadra-([^.]+)\./i); return m && normQ(m[1]) === out.quadraLote; });
    if (q) { const url = await assinar("mapas/" + empId + "/" + q.name); if (url) out.quadra = { nome: "Mapa da quadra " + out.quadraLote, url }; }
  }
  return out;
}

const DIAS_BOLETO = 28;
const ESPERA_BOLETO_MS = Number(process.env.CLIENTE_ESPERA_BOLETO_MS) || 2500;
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
  // Vencidas (10/12/2026, mesma regra da Simulação de vencidas da ficha): parcelas em sequência a partir da mais
  // antiga, num boleto só, com vencimento em 1 ou 2 dias úteis (no máximo 2).
  // 11/12/2026: regras das Configurações gerais do app (Boletos e antecipação): mínimo de parcelas e prazo máximo
  // conforme a quantidade de vencidas; sempre em sequência e num boleto só; nada de jurídico; um boleto de vencidas
  // aberto por vez (sem boletos separados para as mesmas dívidas).
  const vencidas = (await parcelasAbertas(billId)).filter((x) => x.venc && x.venc < hoje);
  const ids = (Array.isArray(corpo.parcelas) && corpo.parcelas.length ? corpo.parcelas : [instId]).map((x) => Number(so(x)));
  const escolhidas = vencidas.slice(0, ids.length);
  if (!escolhidas.length || escolhidas.some((x, k) => !ids.includes(x.id)) || new Set(ids).size !== ids.length)
    throw Object.assign(new Error("Escolha as parcelas vencidas em sequência, começando pela mais antiga, sem pular nenhuma."), { http: 400 });
  const regra = CFG.regraVencidas(await cfg(), vencidas.length);
  if (escolhidas.length < regra.min)
    throw Object.assign(new Error("Com " + vencidas.length + " parcelas vencidas, o boleto precisa ter pelo menos " + regra.min + " (as mais antigas)."), { http: 400 });
  const dias = Math.max(1, Math.min(regra.prazo, Math.round(Number(corpo.dias) || 1)));
  if (await emJuridico(b.customerId, billId)) throw Object.assign(new Error(MSG_JURIDICO), { http: 409 });
  const aberto = await boletoVencidasAberto(s.cpf, billId, vencidas);
  if (aberto) {
    const sva = await bol.segundaVia(billId, aberto.parcelas[0]).catch(() => null);
    if (sva && sva.url) return { url: sva.url, linha: sva.linha, arquivo: "boleto-" + billId + "-" + aberto.parcelas[0] + ".pdf", vencimento: aberto.vencimento, jaExiste: true, parcelas: aberto.parcelas.length,
      aviso: "Você já tem um boleto das parcelas vencidas em aberto (vence em " + brData(aberto.vencimento) + "). Pague este boleto: não é possível gerar outro para as mesmas parcelas." };
  }
  if (ids.length === 1 && sv && sv.url && sv.linha) {
    const v = bol.linhaValida(sv.linha, p.venc, hoje);
    if (v && v >= hoje && v <= addBusinessDaysIso(hoje, regra.prazo)) { await registrar(s.cpf, "segunda_via", billId, { parcela: instId }, ip, s); return { url: sv.url, linha: sv.linha, arquivo: "boleto-" + billId + "-" + instId + ".pdf", vencimento: v }; }
  }
  if (s.visto_por) throw Object.assign(new Error(MSG_PREVIA + " O cliente geraria aqui o boleto das parcelas vencidas escolhidas."), { http: 403 });
  if (await contarLog(s.cpf, "boleto_gerado", 864e5) >= (await cfg()).limites.boletosDia) throw Object.assign(new Error("Você já gerou " + (await cfg()).limites.boletosDia + " boletos hoje. Para outro, fale com a cobrança."), { http: 429 });
  const cc = String(b.costCenterId || (b.costCentersId && b.costCentersId[0]) || "");
  const { companyId, conta } = await bol.contaDoCentroCusto(cc);
  const vencimento = addBusinessDaysIso(hoje, dias);
  await siengePost("/overdue-receivable-bill", {
    receivableBillId: Number(billId), companyId, checkingAccountId: conta, newDueDate: vencimento,
    interestPercentage: 1, finePercentage: 2, insurancepercentage: 0, correctAnnualInstallment: false,
    groupedInstalments: escolhidas.length > 1, installments: escolhidas.map((x) => ({ installmentId: x.id }))
  });
  await registrar(s.cpf, "boleto_gerado", billId, { parcelas: escolhidas.map((x) => x.id), vencimento }, ip);
  // O registro leva alguns segundos: tenta a 2ª via algumas vezes. O boleto já foi gerado; não gera de novo.
  let sv2 = null;
  for (let t = 0; t < 5 && !(sv2 && sv2.url); t++) {
    await new Promise((ok) => setTimeout(ok, ESPERA_BOLETO_MS));
    sv2 = await bol.segundaVia(billId, escolhidas[0].id).catch(() => null);
  }
  if (!sv2 || !sv2.url) throw Object.assign(new Error("Boleto gerado. Ele leva alguns minutos para ficar disponível: abra Boletos de novo daqui a pouco."), { http: 409 });
  const total = Math.round(escolhidas.reduce((t, x) => { const e = encargos(x.valor, x.venc, hoje); return t + x.valor + e.multa + e.juros; }, 0) * 100) / 100;
  return { url: sv2.url, linha: sv2.linha, arquivo: "boleto-" + billId + "-" + escolhidas[0].id + ".pdf", vencimento, gerado: true, parcelas: escolhidas.length, estimado: total };
}

// Último boleto de vencidas gerado pelo app ainda dentro do vencimento e com as parcelas ainda em aberto.
async function boletoVencidasAberto(cpf, billId, vencidas) {
  const hoje = todayIsoSP();
  const r = await supabaseAdmin().from("cliente_log").select("detalhe, criado_em").eq("cpf", cpf).eq("acao", "boleto_gerado").eq("titulo", String(billId))
    .order("criado_em", { ascending: false }).limit(5);
  const abertas = new Set((vencidas || []).map((x) => x.id));
  for (const l of (r && r.data) || []) {
    const d = l.detalhe || {};
    const ps = (Array.isArray(d.parcelas) ? d.parcelas : []).map(Number);
    if (d.vencimento && d.vencimento >= hoje && ps.length && ps.every((x) => abertas.has(x))) return { parcelas: ps, vencimento: d.vencimento };
  }
  return null;
}

// 11/12/2026: boleto da parcela a vencer que ainda não foi emitido: o cliente gera pelo app (fora do jurídico),
// no vencimento original, como o alerta de vencimento já fazia (prepayment-slip-register).
const MSG_ATRASO_AVENCER = "Este contrato tem parcela em atraso. Primeiro pague as vencidas; depois o boleto das próximas parcelas fica disponível.";
async function boletoAVencer(s, corpo, ip) {
  const b = await tituloDoCliente(s, corpo.titulo);
  const billId = so(corpo.titulo), instId = Number(so(corpo.parcela)), hoje = todayIsoSP();
  if (!(await cfg()).boletos.gerarAVencer) throw Object.assign(new Error("O boleto desta parcela ainda não foi emitido. Fale com a nossa central: 4020-2109."), { http: 422 });
  const p = (await parcelasAbertas(billId)).find((x) => x.id === instId);
  if (!p || !p.venc || p.venc < hoje) throw Object.assign(new Error("Parcela não encontrada ou já vencida."), { http: 404 });
  if (p.venc > maisDias(hoje, DIAS_BOLETO)) throw Object.assign(new Error("O boleto fica disponível a partir de " + DIAS_BOLETO + " dias antes do vencimento."), { http: 422 });
  let sv = await bol.segundaVia(billId, instId).catch(() => null);
  if (sv && sv.url) return { url: sv.url, linha: sv.linha, arquivo: "boleto-" + billId + "-" + instId + ".pdf", vencimento: p.venc };
  if (await emJuridico(b.customerId, billId)) throw Object.assign(new Error(MSG_JURIDICO), { http: 409 });
  if ((await parcelasAbertas(billId)).some((x) => x.venc && x.venc < hoje)) throw Object.assign(new Error(MSG_ATRASO_AVENCER), { http: 409 });
  if (s.visto_por) throw Object.assign(new Error(MSG_PREVIA + " O cliente geraria aqui o boleto desta parcela."), { http: 403 });
  if (await contarLog(s.cpf, "boleto_gerado", 864e5) + await contarLog(s.cpf, "boleto_auto", 864e5) >= (await cfg()).limites.boletosDia)
    throw Object.assign(new Error("Você já gerou " + (await cfg()).limites.boletosDia + " boletos hoje. Para outro, fale com a cobrança."), { http: 429 });
  const cc = String(b.costCenterId || (b.costCentersId && b.costCentersId[0]) || "");
  const { companyId, conta } = await bol.contaDoCentroCusto(cc);
  await siengePost("/prepayment-slip-register/", {
    companyId: String(companyId), installments: [{ billId: String(billId), installmentId: instId }], accountNumber: conta,
    newDueDate: p.venc, groupBy: "CUSTOMER", matchDueDate: "ALL", percentPresentValue: 0, calculatePresentValue: false, correctAnnualInstallment: false
  });
  await registrar(s.cpf, "boleto_auto", billId, { parcela: instId, vencimento: p.venc, pedido: true }, ip);
  for (let k = 0; k < 5 && !(sv && sv.url); k++) { await new Promise((ok) => setTimeout(ok, ESPERA_BOLETO_MS)); sv = await bol.segundaVia(billId, instId).catch(() => null); }
  if (!sv || !sv.url) throw Object.assign(new Error("Boleto gerado. Ele leva alguns minutos para ficar disponível: abra Boletos de novo daqui a pouco."), { http: 409 });
  return { url: sv.url, linha: sv.linha, arquivo: "boleto-" + billId + "-" + instId + ".pdf", vencimento: p.venc, gerado: true };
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

// Valor de quitação, como na aba Quitação da ficha do cliente (10/12/2026):
//  - vencidas: saldo + multa 2% + juros 1% a.m. pro rata (mesma base da Simulação de vencidas);
//  - a vencer: valor presente (VP) do Sienge, bulk-data customer-debt-balance com calculatePresentValue=true.
async function quitacaoDoTitulo(b, billId) {
  const abertas = await parcelasAbertas(billId);
  const hoje = todayIsoSP();
  let debt = [];
  try {
    const q = "/bulk-data/v1/customer-debt-balance?startDueDate=2000-01-01&endDueDate=2060-12-31&billReceivableId=" + encodeURIComponent(billId)
      + "&calculatePresentValue=true&includeAdministrativeRateAmount=false&includeInsuranceAmount=false&correctAnnualInstallment=false"
      + "&includeReceiptsByAdvanceRebate=false&includeConditionalDiscountValid=false&calculateAdditionsUserInformation=false&calculateAdditionsValue=true"
      + (b && b.companyId ? "&companyId=" + encodeURIComponent(b.companyId) : "");
    const r = await siengeGet(q);
    ((r && (r.data || r.results)) || []).forEach((it) => {
      if (it && Array.isArray(it.installments)) it.installments.forEach((x) => debt.push(x)); else if (it) debt.push(it);
    });
  } catch (e) { console.warn("[cliente] customer-debt-balance " + billId + ": " + e.message); }
  const porId = new Map(debt.filter((x) => x.installmentId != null).map((x) => [Number(x.installmentId), x]));
  const n = (v) => { const x = Number(v); return Number.isFinite(x) ? x : null; };
  const r2 = (v) => Math.round(v * 100) / 100;
  const vencidas = [], aVencer = [];
  abertas.forEach((p) => {
    if (p.venc && p.venc < hoje) {
      const e = encargos(p.valor, p.venc, hoje);
      vencidas.push({ id: p.id, n: p.n, venc: p.venc, valor: p.valor, dias: e.dias, encargos: r2(e.multa + e.juros), vp: r2(p.valor + e.multa + e.juros), vencida: true });
      return;
    }
    const d = porId.get(p.id) || {};
    const corr = n(d.correctedValue) ?? n(d.currentBalance) ?? n(d.updatedValue) ?? p.valor;
    const pv = n(d.presentValue) ?? n(d.presentValueAmount) ?? n(d.correctedPresentValue);
    const vp = pv != null && pv > 0.009 ? pv : corr;
    aVencer.push({ id: p.id, n: p.n, venc: p.venc, valor: r2(corr || p.valor), vp: r2(vp || p.valor), vpSienge: pv != null && pv > 0.009 });
  });
  const soma = (l, k) => r2(l.reduce((t, x) => t + (x[k] || 0), 0));
  return {
    vencidas, aVencer, vpDoSienge: aVencer.some((x) => x.vpSienge),
    totalVencidas: soma(vencidas, "vp"), totalAVencer: soma(aVencer, "valor"), totalAVencerVp: soma(aVencer, "vp"),
    quitacao: r2(soma(vencidas, "vp") + soma(aVencer, "vp"))
  };
}

/* 10/12/2026: contrato sem juros de parcelamento. Olha TODAS as condições de pagamento do contrato de venda
   (/sales-contracts): cada uma tem que ter juros zero (tipo "N" ou taxa até 0,0001%, que o Sienge às vezes grava
   como 0,0000001). Qualquer condição com juros, ou sem a informação, devolve false/null (aí não se afirma nada). */
const JUROS_ZERO_PCT = 0.0001;
function contratoSemJuros(v) {
  const conds = v && Array.isArray(v.paymentConditions) ? v.paymentConditions.filter(Boolean) : [];
  if (!conds.length) return null;
  for (const c of conds) {
    const tipo = String(c.interestType || c.interestTypeId || "").trim().toUpperCase();
    if (tipo === "N" || tipo === "NAO" || tipo === "NÃO") continue;
    const bruto = c.interestPercentage != null && c.interestPercentage !== "" ? c.interestPercentage : (c.interestRate != null && c.interestRate !== "" ? Number(c.interestRate) * 100 : null);
    const pct = bruto == null ? NaN : Number(String(bruto).replace(",", "."));
    if (!Number.isFinite(pct)) return null;
    if (Math.abs(pct) > JUROS_ZERO_PCT) return false;
  }
  return true;
}

async function quitacao(s, corpo) {
  const b = await tituloDoCliente(s, corpo.titulo);
  const janela = await janelaAntecipacao(todayIsoSP());
  if (!janela.ok && janela.motivo === "primeiro") return { janela, vencidas: [], aVencer: [], bloqueado: true };
  return Object.assign(await quitacaoDoTitulo(b, so(corpo.titulo)), { janela });
}

// Seleção válida da aba Quitação: todas as vencidas e, das a vencer, um bloco do início e/ou um do fim, sem buracos.
function selecaoValida(lista, sel) {
  const f = lista.map((x) => sel.has(x.id));
  const blocos = [];
  for (let i = 0; i < f.length; i++) { if (!f[i]) continue; let k = i; while (k < f.length && f[k]) k++; blocos.push([i, k - 1]); i = k - 1; }
  if (!blocos.length) return false;
  if (blocos.length === 1) return blocos[0][0] === 0 || blocos[0][1] === f.length - 1;
  return blocos.length === 2 && blocos[0][0] === 0 && blocos[1][1] === f.length - 1;
}

async function simularAntecipacao(s, corpo) {
  const b = await tituloDoCliente(s, corpo.titulo);
  const janela = await janelaAntecipacao(todayIsoSP());
  if (!janela.ok && janela.motivo === "primeiro") throw Object.assign(new Error(janela.mensagem), { http: 422 });
  const q = await quitacaoDoTitulo(b, so(corpo.titulo));
  const pedidas = new Set((Array.isArray(corpo.parcelas) ? corpo.parcelas : []).map((x) => Number(so(x))));
  const sel = q.aVencer.filter((p) => pedidas.has(p.id));
  if (!sel.length) throw Object.assign(new Error("Escolha ao menos uma parcela a vencer para antecipar."), { http: 400 });
  if (!selecaoValida(q.aVencer, pedidas)) throw Object.assign(new Error("Escolha parcelas seguidas: as próximas e/ou as últimas, sem pular nenhuma."), { http: 400 });
  const r2 = (v) => Math.round(v * 100) / 100;
  const original = r2(q.totalVencidas + sel.reduce((t, p) => t + p.valor, 0));
  const final = r2(q.totalVencidas + sel.reduce((t, p) => t + p.vp, 0));
  return {
    parcelas: q.vencidas.map((p) => ({ id: p.id, venc: p.venc, valor: p.vp, vencida: true })).concat(sel.map((p) => ({ id: p.id, venc: p.venc, valor: p.valor, vp: p.vp }))),
    vencidas: q.totalVencidas, original, final, desconto: Math.max(0, r2(original - final)), vencimento: todayIsoSP(),
    quitacao: q.quitacao, todas: sel.length === q.aVencer.length, janela,
    // 11/12/2026: com parcela vencida a antecipação não é gerada (limitação do Sienge): primeiro paga as vencidas.
    temVencidas: q.vencidas.length > 0,
    avisoVencidas: q.vencidas.length ? "Por uma limitação do Sienge, primeiro pague as parcelas vencidas; depois volte para antecipar." : ""
  };
}

/* ---------------- renegociação pelas regras do Integra (10/12/2026) ----------------
   Mesmas regras da tela Renegociar do Integra (js/nucleo/app.js: RENEG_MODALIDADE_PADRAO, renegModalidadesConfig,
   renegModalidadePermitida, renegContarAcordos, renegContractMonthlyRate, renegPricePmt), lidas de
   configuracoes.crm_moura_negotiation_rules. O cliente simula e manda o pedido; a cobrança confirma. */
const RENEG_PADRAO = {
  // 15/12/2026: sinalMinValor = piso da entrada em R$ (vale o maior entre o percentual e este valor).
  diluir: { pctPagoMin: 40, pmpMax: 15, sinalMin: 30, sinalMinValor: 500 },
  deslocar: { pctPagoMin: 50, maxAcordos: 1, sinalMin: 30, tetoParcelaPct: 110, sinalMinValor: 500 },
  somar: { pctPagoMax: 30, sinalMin: 30, maxParcelas: 6, sinalMinValor: 500 }
};
const RENEG_TAXA_SEM_JUROS = 0.009489;
async function regrasReneg() {
  const mods = JSON.parse(JSON.stringify(RENEG_PADRAO));
  let bloqueio = 24;
  try {
    const r = await supabaseAdmin().from("configuracoes").select("valor").eq("chave", "crm_moura_negotiation_rules").maybeSingle();
    let v = r && r.data && r.data.valor;
    if (typeof v === "string") v = JSON.parse(v);
    const salvas = (v && v.modalidades) || {};
    Object.keys(mods).forEach((k) => Object.keys(Object.assign({}, mods[k], salvas[k] || {})).forEach((f) => {
      const n = Number((salvas[k] || {})[f]); if (Number.isFinite(n)) mods[k][f] = n;
    }));
    const b = parseInt(v && v.bloqueio_meses, 10); if (Number.isFinite(b) && b >= 0) bloqueio = b;
  } catch (e) { /* usa o padrão do Integra */ }
  return { mods, bloqueio };
}
function taxaMensalNorm(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n <= 0.05) return n;
  if (n <= 5) return n / 100;
  if (n <= 15) return n / 1000;
  return null;
}
function modaTaxa(l) {
  const bag = {}; let best = null, n = 0;
  l.forEach((r) => { const k = r.toFixed(5); bag[k] = (bag[k] || 0) + 1; if (bag[k] > n) { n = bag[k]; best = Number(k); } });
  return best;
}
function taxaReneg(todas) {
  const t = [];
  (todas || []).forEach((i) => [i && i.interestPercentage, i && i.interestRate].forEach((v) => { const r = taxaMensalNorm(v); if (r != null) t.push(r); }));
  const price = t.filter((r) => r >= 0.005 && r <= 0.0095);
  if (price.length) return { taxa: modaTaxa(price), doContrato: true };
  const semMora = t.filter((r) => Math.abs(r - 0.01) > 0.0004);
  if (semMora.length) return { taxa: modaTaxa(semMora), doContrato: true };
  return { taxa: RENEG_TAXA_SEM_JUROS, doContrato: false };
}
function serieAcordo(i) {
  const code = String(i.conditionType || i.paymentConditionType || i.installmentType || i.tipo || "").trim().toUpperCase().replace(/\s+/g, "");
  const nome = String(i.conditionTypeName || i.paymentConditionTypeName || i.typeName || i.installmentTypeName || "").toUpperCase();
  if (/^(SA|A\d*)$/.test(code) || code === "AC" || code === "ACO" || nome.indexOf("ACORDO") >= 0) return /^(SA|A\d*)$/.test(code) ? code : (code || nome || "ACORDO");
  return "";
}
function pmpDoExtrato(b) {
  if (!b || !Array.isArray(b.installments)) return 0;
  let soma = 0, n = 0;
  b.installments.forEach((i) => {
    const venc = String(i.dueDate || "").slice(0, 10);
    let ult = "";
    (Array.isArray(i.receipts) ? i.receipts : []).forEach((r) => {
      if (ehBaixa(r)) return;
      const d = String(r.receiptDate || r.paymentDate || r.creditDate || r.date || "").slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d > ult) ult = d;
    });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(venc) || !ult) return;
    const dias = Math.round((Date.parse(ult + "T12:00:00Z") - Date.parse(venc + "T12:00:00Z")) / 864e5);
    if (dias >= -3000 && dias <= 3000) { soma += dias; n++; }
  });
  return n ? Math.round(soma / n) : 0;
}
function pmtReneg(valor, taxa, n) {
  const q = Math.max(0, Math.round(Number(n) || 0));
  if (!(valor > 0) || q < 1) return 0;
  if (!(taxa > 0) || q === 1) return valor / q;
  const f = Math.pow(1 + taxa, q);
  return valor * (taxa * f) / (f - 1);
}
function mesesDesde(iso, hoje) {
  const a = new Date(iso + "T12:00:00Z"), b = new Date(hoje + "T12:00:00Z");
  let m = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
  if (b.getUTCDate() < a.getUTCDate()) m--;
  return Math.max(0, m);
}
// 11/12/2026: taxas da maquininha do Integra (Configurações › Taxas de cartão, js/nucleo/cartao-taxas.js), mesma
// fórmula de calcCardFee: produto pela quantidade de parcelas, grupo de bandeira e repasse por produto.
const CARTAO_PADRAO = { credito_vista: { masterVisa: 1.51, eloAmex: 2.31 }, credito_2_6: { masterVisa: 1.88, eloAmex: 2.68 }, credito_7_12: { masterVisa: 1.91, eloAmex: 2.71 } };
async function taxasCartao() {
  const v = await lerSettingJson("crm_moura_cartao_taxas").catch(() => ({}));
  const rates = JSON.parse(JSON.stringify(CARTAO_PADRAO)), pass = {};
  Object.keys(rates).forEach((p) => {
    const src = (v.rates && v.rates[p]) || v[p] || {};
    ["masterVisa", "eloAmex"].forEach((g) => { const n = Number(src[g]); if (Number.isFinite(n)) rates[p][g] = n; });
    pass[p] = v.passFeeByProduct && Object.prototype.hasOwnProperty.call(v.passFeeByProduct, p) ? v.passFeeByProduct[p] !== false : v.passFee !== false;
  });
  return { rates, pass };
}
function produtoCartao(n) { return n <= 1 ? "credito_vista" : n <= 6 ? "credito_2_6" : "credito_7_12"; }
function calcCartao(tx, valor, n, bandeira) {
  const prod = produtoCartao(n), g = bandeira === "eloAmex" ? "eloAmex" : "masterVisa";
  const taxa = Number(tx.rates[prod][g]) || 0, repassa = !!tx.pass[prod];
  const cobrado = repassa && taxa > 0 && taxa < 100 ? valor / (1 - taxa / 100) : valor;
  return { produto: prod, bandeira: g, taxa, repassa, cobrado: Math.round(cobrado * 100) / 100, parcela: Math.round(cobrado / n * 100) / 100 };
}
const RENEG_MIN_PAGAS = 12, RENEG_MIN_MESES = 12;
function avaliarReneg({ todas, abertas, extratoB, regras, hoje, qtdPagas, dataContrato, cartao, juridico, modoEquipe }) {
  const r2 = (v) => Math.round(v * 100) / 100;
  const vencidas = abertas.filter((x) => x.venc && x.venc < hoje).map((x) => Object.assign({}, x, encargos(x.valor, x.venc, hoje)));
  if (!vencidas.length) return { semAtraso: true };
  const futuras = abertas.filter((x) => !x.venc || x.venc >= hoje);
  const totalVencido = r2(vencidas.reduce((t, x) => t + x.valor, 0));
  const enc = r2(vencidas.reduce((t, x) => t + x.multa + x.juros, 0));
  const ex = pagoDoExtrato(extratoB);
  const pctPago = ex && ex.pct != null ? ex.pct : 0;
  const pmp = pmpDoExtrato(extratoB);
  const series = new Set(); (todas || []).forEach((i) => { const s = serieAcordo(i); if (s) series.add(s); });
  const acordos = series.size;
  const { taxa, doContrato } = taxaReneg(todas);
  // Acordo quebrado: parcela de acordo vencida e em aberto. Bloqueia por bloqueio_meses contados do início do acordo.
  const idsVenc = new Set(vencidas.map((x) => String(x.id)));
  let inicioQuebrado = "";
  (todas || []).forEach((i) => {
    if (!serieAcordo(i) || !idsVenc.has(String(i.installmentId))) return;
    const s = serieAcordo(i);
    const ini = (todas || []).filter((x) => serieAcordo(x) === s).map((x) => String(x.dueDate || "").slice(0, 10)).filter(Boolean).sort()[0] || "";
    if (ini && ini > inicioQuebrado) inicioQuebrado = ini;
  });
  // 12/12/2026: acordo judicial quebrado (parcela de acordo vencida e cliente que já passou pelo jurídico, a mesma
  // regra do Integra em clientIsAcordoJudicialQuebrado): a renegociação pelo app fica bloqueada, sem prazo.
  const judicialQuebrado = !!inicioQuebrado && !!juridico;
  const bloqueado = judicialQuebrado || (!!inicioQuebrado && mesesDesde(inicioQuebrado, hoje) < regras.bloqueio);
  // 11/12/2026: renegociação direta pelo app só depois de 1 ano de contrato e das 12 parcelas iniciais pagas.
  const meses = /^\d{4}-\d{2}-\d{2}$/.test(String(dataContrato || "")) ? mesesDesde(dataContrato, hoje) : null;
  const novo = (Number(qtdPagas) || 0) < RENEG_MIN_PAGAS || (meses != null && meses < RENEG_MIN_MESES);
  const m = regras.mods;
  const perm = {
    deslocar: pctPago > m.deslocar.pctPagoMin && acordos <= m.deslocar.maxAcordos,
    somar: pctPago < m.somar.pctPagoMax
  };
  perm.diluir = (acordos === 0 && pctPago > m.diluir.pctPagoMin && pmp <= m.diluir.pmpMax) || perm.deslocar;
  const parcelaAtual = futuras.length ? futuras[0].valor : (vencidas[vencidas.length - 1].valor || 0);
  const propostas = [];
  // 15/12/2026: entrada mínima = o maior entre o % da modalidade e o piso em R$ (convertido em %, sem passar de 100).
  const totalDivida = r2(totalVencido + enc);
  const pisoPct = (k) => {
    const pct = Number(m[k].sinalMin) || 0, v = Number(m[k].sinalMinValor) || 0;
    if (!(totalDivida > 0.009) || !(v > 0.009)) return pct;
    return Math.max(pct, Math.min(100, Math.ceil(v / totalDivida * 10000 - 1e-6) / 100));
  };
  ["somar", "diluir", "deslocar"].forEach((k) => { m[k] = Object.assign({}, m[k], { sinalMin: pisoPct(k) }); });
  // 24/12/2026: as modalidades são montadas sempre; o cliente recebe só as liberadas, a equipe (simulador do app de
  // gestão) recebe todas, com o motivo de cada bloqueio.
  const cand = {
    somar: futuras.length ? { mod: "somar", sinalMin: m.somar.sinalMin || 0, sinalMax: m.somar.sinalMax || 100, maxParcelas: Math.max(1, Math.min(m.somar.maxParcelas || 6, futuras.length)) } : null,
    diluir: futuras.length ? { mod: "diluir", sinalMin: m.diluir.sinalMin || 0, sinalMax: m.diluir.sinalMax || 100, parcelas: futuras.length } : null,
    deslocar: { mod: "deslocar", sinalMin: m.deslocar.sinalMin || 0, sinalMax: m.deslocar.sinalMax || 100, tetoPct: m.deslocar.tetoParcelaPct || 110 }
  };
  ["somar", "diluir", "deslocar"].forEach((k) => { if (perm[k] && cand[k]) propostas.push(cand[k]); });
  // Cartão como no Integra: sem entrada e sem juros, até o número de parcelas vencidas (no máximo 12), com a taxa
  // da maquininha repassada quando o produto repassa.
  const maxCartao = Math.max(1, Math.min(12, vencidas.length));
  const tabela = [];
  if (cartao) for (let n = 1; n <= maxCartao; n++) ["masterVisa", "eloAmex"].forEach((g) => tabela.push(Object.assign({ n }, calcCartao(cartao, r2(totalVencido + enc), n, g))));
  propostas.push({ mod: "cartao", maxParcelas: maxCartao, tabela });
  let equipe = null;
  if (modoEquipe) {
    const n1 = (v) => (Math.round((Number(v) || 0) * 10) / 10).toLocaleString("pt-BR");
    const ac = (n) => n + " acordo" + (n === 1 ? "" : "s");
    const motivo = {
      somar: !cand.somar ? "Não há parcelas a vencer para somar." : perm.somar ? "" : `Só para quem pagou menos de ${n1(m.somar.pctPagoMax)}% (este contrato: ${n1(pctPago)}%).`,
      diluir: !cand.diluir ? "Não há parcelas a vencer para diluir." : perm.diluir ? ""
        : `Pede nenhum acordo anterior (tem ${ac(acordos)}), mais de ${n1(m.diluir.pctPagoMin)}% pago (tem ${n1(pctPago)}%) e prazo médio de pagamento até ${m.diluir.pmpMax} dias (tem ${pmp}).`,
      deslocar: perm.deslocar ? "" : `Pede mais de ${n1(m.deslocar.pctPagoMin)}% pago (tem ${n1(pctPago)}%) e no máximo ${ac(m.deslocar.maxAcordos)} (tem ${acordos}).`,
      cartao: ""
    };
    const geral = judicialQuebrado ? "Acordo feito com o jurídico em atraso: a negociação é só com a equipe, sem prazo de liberação."
      : bloqueado ? `Acordo anterior em atraso (começou em ${inicioQuebrado.split("-").reverse().join("/")}): bloqueio de ${regras.bloqueio} meses a partir do início do acordo.`
      : novo ? `Contrato com menos de ${RENEG_MIN_PAGAS} parcelas pagas ou de ${RENEG_MIN_MESES} meses: no app, o cliente só pode pedir uma proposta à equipe.` : "";
    const mods = ["somar", "diluir", "deslocar"].map((k) => cand[k] ? Object.assign({}, cand[k], { motivo: motivo[k] }) : { mod: k, indisponivel: true, motivo: motivo[k] })
      .concat([Object.assign({}, propostas[propostas.length - 1], { motivo: "" })]);
    equipe = { geral, modalidades: mods.map((x) => Object.assign(x, { liberada: !geral && !x.motivo })) };
  }
  return {
    equipe,
    total: r2(totalVencido + enc), totalVencido, encargos: enc, qtdVencidas: vencidas.length,
    pctPago, pmp, acordos, taxa, taxaDoContrato: doContrato, futuras: futuras.length, parcelaAtual: r2(parcelaAtual),
    qtdPagas: Number(qtdPagas) || 0, mesesContrato: meses,
    parcelaFutura: futuras.length ? r2(futuras[0].valor) : 0, qtdFuturas: futuras.length,
    bloqueado: bloqueado || novo,
    judicialQuebrado,
    motivoBloqueio: judicialQuebrado ? "Seu contrato tem um acordo feito com o nosso jurídico em atraso. Nesse caso, a negociação é feita direto com a nossa equipe."
      : bloqueado ? "Seu contrato tem um acordo anterior em atraso. Nesse caso a renegociação é avaliada pela nossa equipe."
      // 13/12/2026: a regra de tempo de contrato não aparece para o cliente (para não esperar a data e atrasar).
      : novo ? "Para este contrato, a renegociação é feita com a nossa equipe. Peça uma proposta e respondemos por aqui." : "",
    propostas: bloqueado || novo ? [] : propostas
  };
}
async function propostasReneg(s, corpo) {
  const b = await tituloDoCliente(s, corpo.titulo);
  return propostasRenegDoTitulo(b, so(corpo.titulo), false);
}
// 24/12/2026: simulador de renegociação do app de gestão (equipe com permissão de Cobrança): qualquer título,
// todas as modalidades com o motivo de cada bloqueio. Só leitura: nada vai para o Sienge nem para o cliente.
async function propostasRenegEquipe(corpo) {
  const id = so(corpo && corpo.titulo);
  if (!id) throw Object.assign(new Error("Título inválido."), { http: 400 });
  const b = await siengeGet("/accounts-receivable/receivable-bills/" + id);
  if (!b || !b.customerId) throw Object.assign(new Error("Título não encontrado no Sienge."), { http: 404 });
  return propostasRenegDoTitulo(b, id, true);
}
async function propostasRenegDoTitulo(b, id, modoEquipe) {
  const [lp, regras, cartao] = await Promise.all([lerParcelas(id), regrasReneg(), taxasCartao()]);
  let extratoB = null;
  try { extratoB = (await extratoDoCliente(b.customerId)).get(id) || null; } catch (e) { /* sem extrato: % pago 0 */ }
  let dataContrato = "";
  try {
    const j = await siengeGet("/sales-contracts?customerId=" + encodeURIComponent(b.customerId) + "&limit=100");
    const v = ((j && j.results) || []).find((x) => String(x.receivableBillId || "") === id) || {};
    dataContrato = String(v.saleDate || v.contractDate || v.issueDate || "").slice(0, 10);
  } catch (e) { /* sem contrato de venda: vale só a contagem de parcelas pagas */ }
  let qtdPagas = lp.qtdPagas;
  try { const n = pagasDoExtrato(extratoB, lp.abertas); if (n != null && n > qtdPagas) qtdPagas = n; } catch (e) { /* segue com o Sienge */ }
  // 12/12/2026: passagem pelo jurídico (sub judice hoje ou no histórico, marcação do Integra ou nota jurídica),
  // pela mesma leitura do score do cliente (js/nucleo/score-cliente.js), mais o bloqueio do jurídico do app.
  let juridico = await emJuridico(b.customerId, id).catch(() => false);
  if (!juridico) {
    try {
      const SC = require("../../js/nucleo/score-cliente.js");
      const j = await SC.juridicoDoCliente(b.customerId, { sb: supabaseAdmin() });
      juridico = !!(j && j.status);
    } catch (e) { console.warn("[cliente] jurídico do cliente: " + e.message); }
  }
  return avaliarReneg({ todas: lp.todas, abertas: lp.abertas, extratoB, regras, hoje: todayIsoSP(), qtdPagas, dataContrato, cartao, juridico, modoEquipe });
}

/* ---------------- transferência de saldo entre contratos (11/12/2026) ----------------
   Para quem tem 2 ou mais contratos ativos e algum em atraso: devolve um lote (distrato) e 90% do valor pago nele,
   menos as despesas em aberto do lote devolvido (IPTU, taxa associativa, água, luz e outras, conferidas pela equipe),
   abatem o saldo do contrato que continua, como no "Distrato com permuta" do Integra (js/nucleo/app.js,
   distPermutaTargetRefund / distPermutaOrdemAbate): primeiro todas as vencidas (com multa e juros), depois as
   parcelas do fim para o começo, pelo valor presente; a última abatida pode ficar em parte. */
const TRANSF_PCT = 90;
function abaterTransferencia(credito, q) {
  const r2 = (v) => Math.round(v * 100) / 100;
  let resto = r2(credito);
  const ordem = (q.vencidas || []).map((p) => Object.assign({ vencida: true }, p)).concat((q.aVencer || []).slice().reverse());
  const abatidas = [];
  for (const p of ordem) {
    if (resto <= 0.009) break;
    const vp = r2(p.vp || p.valor || 0); if (vp <= 0.009) continue;
    const ab = Math.min(vp, resto);
    abatidas.push({ id: p.id, n: p.n || null, venc: p.venc, vp, abatido: r2(ab), parcial: ab < vp - 0.009, vencida: !!p.vencida });
    resto = r2(resto - ab);
  }
  return { abatidas, sobra: Math.max(0, resto) };
}
async function simularTransferencia(s, corpo) {
  const origem = so(corpo.origem), destino = so(corpo.destino);
  if (!origem || !destino || origem === destino) throw Object.assign(new Error("Escolha o lote que você vai devolver e o lote que vai continuar com você."), { http: 400 });
  const [bO, bD] = await Promise.all([tituloDoCliente(s, origem), tituloDoCliente(s, destino)]);
  const [lpO, qD] = await Promise.all([lerParcelas(origem), quitacaoDoTitulo(bD, destino)]);
  const hoje = todayIsoSP();
  if (!qD.vencidas.length && !qD.aVencer.length) throw Object.assign(new Error("O contrato que vai continuar não tem saldo em aberto."), { http: 422 });
  const atrasoO = lpO.abertas.some((x) => x.venc && x.venc < hoje);
  if (!atrasoO && !qD.vencidas.length) throw Object.assign(new Error("A transferência de saldo é para quem tem contrato em atraso. Os dois contratos estão em dia."), { http: 422 });
  let pago = lpO.pago;
  try { const ex = pagoDoExtrato((await extratoDoCliente(bO.customerId)).get(origem)); if (ex && ex.pago > 0) pago = ex.pago; } catch (e) { /* fica o do Sienge */ }
  const r2 = (v) => Math.round(v * 100) / 100;
  const devolucao = r2(pago * TRANSF_PCT / 100);
  const ab = abaterTransferencia(devolucao, qD);
  const quitadas = ab.abatidas.filter((x) => !x.parcial);
  const restantes = qD.aVencer.filter((p) => !ab.abatidas.some((x) => x.id === p.id && !x.parcial));
  const est = await supabaseAdmin().from("estoque_comercial").select("receivable_bill_id, enterprise_name, name").in("receivable_bill_id", [Number(origem), Number(destino)]).limit(10);
  const nome = (t) => { const l = ((est && est.data) || []).filter((x) => String(x.receivable_bill_id) === t); return { empreendimento: String((l[0] && l[0].enterprise_name) || "").trim(), unidade: l.map((x) => x.name).filter(Boolean).join(", ") }; };
  return {
    origem: Object.assign({ titulo: origem, pago: r2(pago), qtdPagas: lpO.qtdPagas, emAtraso: atrasoO }, nome(origem)),
    destino: Object.assign({ titulo: destino, vencidas: qD.vencidas.length, totalVencidas: qD.totalVencidas, aVencer: qD.aVencer.length, saldoVp: qD.quitacao,
      fimAtual: (qD.aVencer[qD.aVencer.length - 1] || {}).venc || "", fimNovo: (restantes[restantes.length - 1] || {}).venc || "",
      parcelaAtual: (qD.aVencer[0] || {}).valor || 0, parcelasRestantes: restantes.length }, nome(destino)),
    pct: TRANSF_PCT, devolucao, abatidas: ab.abatidas, quitadas: quitadas.length, vencidasQuitadas: quitadas.filter((x) => x.vencida).length,
    parcial: ab.abatidas.find((x) => x.parcial) || null, sobra: ab.sobra, saldoDepois: r2(Math.max(0, qD.quitacao - devolucao)),
    despesas: "IPTU, taxa associativa, água, luz e outras despesas em aberto do lote devolvido são descontadas da devolução. A equipe confere esses valores antes de confirmar."
  };
}

async function pedido(s, corpo, ip) {
  const tipo = corpo.tipo === "renegociacao" ? "renegociacao" : corpo.tipo === "antecipacao" ? "antecipacao" : "";
  if (!tipo) throw Object.assign(new Error("Pedido inválido."), { http: 400 });
  if (s.visto_por) throw Object.assign(new Error(MSG_PREVIA), { http: 403 });
  const b = await tituloDoCliente(s, corpo.titulo);
  const detIn = corpo.detalhe && typeof corpo.detalhe === "object" ? corpo.detalhe : {};
  if (tipo === "antecipacao") {
    const janela = await janelaAntecipacao(todayIsoSP());
    if (!janela.ok) throw Object.assign(new Error(janela.mensagem), { http: 422 });
    if ((await parcelasAbertas(so(corpo.titulo))).some((x) => x.venc && x.venc < todayIsoSP()))
      throw Object.assign(new Error("Por uma limitação do Sienge, primeiro pague as parcelas vencidas; depois volte para antecipar."), { http: 409 });
  }
  if (tipo === "renegociacao" && detIn.modalidade === "transferencia") {
    // Transferência de saldo: o servidor refaz a simulação e grava a dele (não a que veio do celular).
    corpo.detalhe = Object.assign({ modalidade: "transferencia", modalidadeNome: "Transferência de saldo entre contratos" }, await simularTransferencia(s, { origem: corpo.titulo, destino: detIn.destino }));
  } else if (tipo === "renegociacao" && detIn.modalidade && detIn.modalidade !== "avaliacao") {
    const R = await propostasReneg(s, corpo);
    if (R.bloqueado || !(R.propostas || []).some((x) => x.mod === detIn.modalidade))
      throw Object.assign(new Error(R.motivoBloqueio || "Esta modalidade não está liberada para o seu contrato. Peça uma proposta à equipe."), { http: 409 });
  }
  if (await contarLog(s.cpf, "pedido", 864e5) >= (await cfg()).limites.pedidosDia) throw Object.assign(new Error("Você já enviou vários pedidos hoje. A cobrança vai responder em breve."), { http: 429 });
  const est = await supabaseAdmin().from("estoque_comercial").select("enterprise_name, name").eq("receivable_bill_id", so(corpo.titulo)).limit(5);
  const linhas = est.data || [];
  let det = corpo.detalhe && typeof corpo.detalhe === "object" ? corpo.detalhe : {};
  if (Array.isArray(det.abatidas) && JSON.stringify(det).length > 8000) det = Object.assign({}, det, { abatidas: det.abatidas.slice(0, 30), abatidasTotal: det.abatidas.length });
  try { det = JSON.stringify(det).length > 8000 ? { resumo: JSON.stringify(det).slice(0, 7900) } : JSON.parse(JSON.stringify(det)); } catch (e) { det = {}; }
  const ins = await supabaseAdmin().from("cliente_pedidos").insert({
    tipo, cpf: s.cpf, customer_id: String(b.customerId), cliente: s.nome || "", titulo: so(corpo.titulo),
    empreendimento: String((linhas[0] && linhas[0].enterprise_name) || "").trim(), unidade: linhas.map((x) => x.name).filter(Boolean).join(", "),
    detalhe: det, mensagem: String(corpo.mensagem || "").slice(0, 1000)
  }).select("id").single();
  if (ins.error) throw ins.error;
  await registrar(s.cpf, "pedido", so(corpo.titulo), { tipo, id: ins.data.id }, ip);
  return { ok: true, id: ins.data.id };
}

// Atendimento aberto pelo cliente para a central de relacionamento (10/12/2026): grava em cliente_pedidos (aparece na
// Cobrança do celular) e avisa relacionamento@ por e-mail, com o e-mail do cliente para resposta.
const ASSUNTOS = ["Dúvida sobre pagamentos", "Contrato e documentos", "Obra do loteamento", "Escritura e registro", "Atualização de cadastro", "Outro assunto", "Atendimento pelo assistente", "Financiamento da casa própria"];
const EMAIL_RELACIONAMENTO = "relacionamento@mouraleite.com.br";

/* 10/12/2026: Meus dados (e-mail, telefones e endereço do cadastro do Sienge).
   Lê de GET /customers/{id}. Salvar grava direto no Sienge só com CLIENTE_CADASTRO_SIENGE=1 (depois que a escrita de
   clientes for liberada para o usuário da API); desligado ou se o Sienge recusar, vira pedido "Atualização de cadastro"
   para a equipe, com o antes e o depois. E-mail novo só depois de confirmar o código enviado a ele.
   Caminhos de escrita a conferir na documentação do Sienge (ajustar aqui se forem outros). */
const CADASTRO_SIENGE = {
  email: (id) => ["PATCH", "/customers/" + encodeURIComponent(id)],
  telefones: (id) => ["PUT", "/customers/" + encodeURIComponent(id) + "/phones"],
  endereco: (id) => ["PUT", "/customers/" + encodeURIComponent(id) + "/addresses"]
};
const TIPOS_FONE = ["Celular", "Residencial", "Comercial"];
const UFS = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");
function lerCadastro(j) {
  const fones = (Array.isArray(j && j.phones) ? j.phones : []).map((p) => {
    let d = so(p.areaCode || p.ddd || ""), n = so(p.number || p.phoneNumber || "");
    if (!d && n.length >= 10) { d = n.slice(0, 2); n = n.slice(2); }
    const t = String(p.type || p.phoneType || p.description || "").trim();
    return { ddd: d.replace(/^0+/, "").slice(-2), numero: n, tipo: TIPOS_FONE.find((x) => x.toLowerCase() === t.toLowerCase()) || (n.length === 9 ? "Celular" : "Residencial"), principal: !!(p.main || p.principal) };
  }).filter((p) => p.numero.length >= 8).slice(0, 5);
  const a = (Array.isArray(j && j.addresses) && j.addresses[0]) || {};
  const tipoRua = String(a.streetTypeDescription || a.streetType || "").trim();
  const rua0 = String(a.street || a.streetName || "").trim();
  const rua = tipoRua && rua0 && !/^(residencial|comercial|outros|correspond)/i.test(tipoRua) && !rua0.toLowerCase().startsWith(tipoRua.toLowerCase()) ? tipoRua + " " + rua0 : rua0;
  return {
    email: String((j && j.email) || "").trim().toLowerCase(),
    telefones: fones,
    endereco: { cep: so(a.postalCode || a.zipCode || ""), rua, numero: String(a.number || "").trim(), complemento: String(a.complement || "").trim(), bairro: String(a.neighborhood || a.district || "").trim(), cidade: String(a.cityName || a.city || "").trim(), uf: String(a.stateAcronym || a.state || a.stateName || "").trim().toUpperCase().slice(0, 2) }
  };
}
async function cadastro(s) {
  const id = s.customer_ids[0];
  if (!id) throw Object.assign(new Error("Cadastro não encontrado."), { http: 404 });
  const j = await siengeGet("/customers/" + encodeURIComponent(id));
  const conf = await ultimaConfirmacao(s.cpf).catch(() => null);
  return Object.assign(lerCadastro(j), { gravaDireto: process.env.CLIENTE_CADASTRO_SIENGE === "1",
    confirmadoEm: conf || "", confirmar: precisaConferir(conf, s, null, (await cfg()).cadastro.validadeMeses) });
}
// 11/12/2026: a conferência conta a partir de hoje: quem nunca atualizou tem 11/12/2026 como base,
// e só é perguntado (no chat) depois de 12 meses sem atualizar os dados.
const INICIO_CONFERENCIA = "2026-12-11T00:00:00-03:00";
// 16/12/2026: o intervalo vem de Configurações gerais do app › Dados cadastrais (padrão 12 meses).
function precisaConferir(conf, s, agora, meses) {
  if (s && s.visto_por) return false;
  const base = Math.max(Date.parse(conf || "") || 0, Date.parse(INICIO_CONFERENCIA));
  const m = Number(meses) > 0 ? Number(meses) : 12;
  return (agora || Date.now()) - base >= Math.round(m * 30.4375) * 864e5;
}
// 11/12/2026: a cada 12 meses o cliente confirma e-mail, telefones e endereço (no chat e em Minha conta).
// Conta como confirmação o "Está tudo certo" (dados_confirmados) e qualquer alteração de cadastro feita pelo cliente.
async function ultimaConfirmacao(cpf) {
  const r = await supabaseAdmin().from("cliente_log").select("criado_em").eq("cpf", cpf).in("acao", ["dados_confirmados", "cadastro"])
    .is("detalhe->>visto_por", null).order("criado_em", { ascending: false }).limit(1);
  return ((r.data || [])[0] || {}).criado_em || null;
}
async function confirmarCadastro(s, ip) {
  if (s.visto_por) return { ok: true, simulado: true, confirmadoEm: new Date().toISOString() };
  if (await contarLog(s.cpf, "dados_confirmados", 864e5) < 3) await registrar(s.cpf, "dados_confirmados", null, {}, ip, s);
  return { ok: true, confirmadoEm: new Date().toISOString() };
}
async function siengeEscrever(metodo, caminho, corpo) {
  const auth = "Basic " + Buffer.from((process.env.SIENGE_API_USER || "") + ":" + (process.env.SIENGE_API_PASSWORD || "")).toString("base64");
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 12000);
  try {
    const r = await fetch(SIENGE + caminho, { method: metodo, headers: { Authorization: auth, Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify(corpo), signal: ctl.signal });
    const tx = await r.text();
    if (r.ok) return true;
    let motivo = "";
    try { const j = JSON.parse(tx); motivo = String(j.clientMessage || j.developerMessage || j.message || "").slice(0, 200); } catch (e) {}
    throw Object.assign(new Error("Sienge " + r.status + (motivo ? ": " + motivo : "")), { status: r.status });
  } finally { clearTimeout(t); }
}
// Código para confirmar o e-mail novo: o servidor assina (HMAC) CPF + e-mail + validade + código; nada fica guardado.
const chaveEmail = () => crypto.createHash("sha256").update("cliente-troca-email:" + (process.env.SUPABASE_SERVICE_ROLE_KEY || "")).digest();
const assinarEmail = (cpf, email, exp, codigo) => crypto.createHmac("sha256", chaveEmail()).update([cpf, email, exp, codigo].join("|")).digest("base64url");
function validarCadastro(bloco, d) {
  const erro = (m) => { throw Object.assign(new Error(m), { http: 400 }); };
  if (bloco === "email") {
    const e = String(d.email || "").trim().toLowerCase();
    if (!emailOk(e) || e.length > 120) erro("Confira o e-mail.");
    return { email: e };
  }
  if (bloco === "telefones") {
    const l = (Array.isArray(d.telefones) ? d.telefones : []).slice(0, 3).map((p) => ({ ddd: so(p.ddd).slice(0, 2), numero: so(p.numero).slice(0, 9), tipo: TIPOS_FONE.includes(p.tipo) ? p.tipo : "Celular", principal: !!p.principal })).filter((p) => p.numero);
    if (!l.length) erro("Informe pelo menos um telefone.");
    l.forEach((p) => { if (p.ddd.length !== 2 || p.numero.length < 8) erro("Confira o DDD e o número do telefone."); });
    if (!l.some((p) => p.principal)) l[0].principal = true;
    return { telefones: l };
  }
  if (bloco === "endereco") {
    const a = d.endereco || {};
    const o = { cep: so(a.cep).slice(0, 8), rua: String(a.rua || "").trim().slice(0, 120), numero: String(a.numero || "").trim().slice(0, 15), complemento: String(a.complemento || "").trim().slice(0, 60), bairro: String(a.bairro || "").trim().slice(0, 80), cidade: String(a.cidade || "").trim().slice(0, 80), uf: String(a.uf || "").trim().toUpperCase().slice(0, 2) };
    if (o.cep.length !== 8) erro("Confira o CEP.");
    if (!o.rua || !o.numero || !o.bairro || !o.cidade) erro("Preencha rua, número, bairro e cidade.");
    if (!UFS.includes(o.uf)) erro("Confira o estado (UF).");
    return { endereco: o };
  }
  erro("Escolha o que quer alterar.");
}
function textoCadastro(bloco, v) {
  if (!v) return "(não lido)";
  if (bloco === "email") return v.email || "(vazio)";
  if (bloco === "telefones") return (v.telefones || []).map((p) => "(" + p.ddd + ") " + p.numero + " " + p.tipo + (p.principal ? " · principal" : "")).join("; ") || "(vazio)";
  const a = v.endereco || {};
  return [a.rua && a.numero ? a.rua + ", " + a.numero : a.rua, a.complemento, a.bairro, a.cidade && a.uf ? a.cidade + "/" + a.uf : a.cidade, a.cep ? "CEP " + a.cep.replace(/(\d{5})(\d{3})/, "$1-$2") : ""].filter(Boolean).join(" · ") || "(vazio)";
}
function corpoSienge(bloco, v) {
  if (bloco === "email") return { email: v.email };
  if (bloco === "telefones") return v.telefones.map((p) => ({ type: p.tipo, areaCode: p.ddd, number: p.numero, main: p.principal }));
  const a = v.endereco;
  return { type: "Residencial", streetName: a.rua, number: a.numero, complement: a.complemento, neighborhood: a.bairro, city: a.cidade, state: a.uf, zipCode: a.cep };
}
// 11/12/2026: comprovante de endereço que o cliente fotografa ao trocar o endereço. Vai para os anexos do cadastro do
// cliente no Sienge (customers/{id}/attachments), no padrão do Assistente de Anexos (js/cobranca/anexos.js):
// arquivo "[id] - COMPROVANTE DE RESIDÊNCIA dd.mm.aaaa.jpg", descrição "aaaa.mm.dd - COMPROVANTE DE RESIDÊNCIA" +
// o complemento "ENVIADO PELO CLIENTE NO APP". Se o Sienge recusar, fica no Storage (cliente-comprovantes/) e o
// link vai no pedido para a equipe.
function lerComprovante(c) {
  const buf = Buffer.from(String((c && c.base64) || "").replace(/^data:[^,]*,/, ""), "base64");
  if (buf.length < 200) throw Object.assign(new Error("Tire uma foto do comprovante de endereço para continuar."), { http: 400 });
  if (buf.length > 3.5 * 1024 * 1024) throw Object.assign(new Error("Arquivo grande demais (máximo 3,5 MB). Tire uma foto do comprovante."), { http: 413 });
  const t = tipoArquivo(buf);
  if (!t) throw Object.assign(new Error("Envie uma foto (JPG ou PNG) ou um PDF do comprovante."), { http: 415 });
  return { buf, ext: t[0], mime: t[1] };
}
async function anexarComprovante(customerId, arq) { return anexarNoCliente(customerId, arq, "COMPROVANTE DE RESIDÊNCIA", "ENVIADO PELO CLIENTE NO APP"); }
// 14/12/2026 (Z128): o mesmo envio serve para o termo assinado da alteração cadastral.
async function anexarNoCliente(customerId, arq, tag, compl) {
  const hoje = todayIsoSP();
  const [a, m, d] = hoje.split("-");
  const nome = ("[" + customerId + "] - " + tag + " " + d + "." + m + "." + a + "." + arq.ext).replace(/[\\/:*?"<>|\r\n]+/g, "-");
  const descricao = a + "." + m + "." + d + " - " + tag + " - " + compl;
  const boundary = "----ClienteApp" + Date.now().toString(16);
  const corpo = Buffer.concat([
    Buffer.from("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"" + nome + "\"\r\nContent-Type: " + arq.mime + "\r\n\r\n", "utf8"),
    arq.buf, Buffer.from("\r\n--" + boundary + "--\r\n", "latin1")
  ]);
  const auth = "Basic " + Buffer.from((process.env.SIENGE_API_USER || "") + ":" + (process.env.SIENGE_API_PASSWORD || "")).toString("base64");
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(SIENGE + "/customers/" + encodeURIComponent(customerId) + "/attachments?description=" + encodeURIComponent(descricao),
      { method: "POST", headers: { Authorization: auth, Accept: "application/json", "Content-Type": "multipart/form-data; boundary=" + boundary }, body: corpo, signal: ctl.signal });
    if (!r.ok) throw new Error("Sienge " + r.status + ": " + String(await r.text()).slice(0, 160));
    return { ok: true, nome };
  } catch (e) {
    const caminho = "cliente-comprovantes/" + so(customerId) + "/" + hoje + "-" + Date.now().toString(36) + "." + arq.ext;
    let guardado = "";
    try { const up = await supabaseAdmin().storage.from("arquivos").upload(caminho, arq.buf, { contentType: arq.mime, upsert: true }); if (!up.error) guardado = caminho; } catch (e2) { /* sem cópia */ }
    console.warn("[cliente] comprovante no Sienge: " + (e.message || e));
    return { ok: false, motivo: String(e.message || e).slice(0, 200), guardado, nome };
  } finally { clearTimeout(t); }
}

async function salvarCadastro(s, corpo, ip) {
  if (s.visto_por) throw Object.assign(new Error(MSG_PREVIA), { http: 403 });
  const bloco = String(corpo.bloco || "");
  const novo = validarCadastro(bloco, corpo.dados || {});
  if (await contarLog(s.cpf, "cadastro", 864e5) >= 5) throw Object.assign(new Error("Você já fez 5 alterações hoje. Tente de novo amanhã."), { http: 429 });
  const id = s.customer_ids[0];
  // 11/12/2026: endereço novo só com a foto do comprovante (vai para o cadastro do cliente no Sienge).
  let anexo = null;
  if (bloco === "endereco") anexo = await anexarComprovante(id, lerComprovante(corpo.comprovante));
  const txtAnexo = anexo ? (anexo.ok ? "\nComprovante de endereço anexado no cadastro do cliente no Sienge (" + anexo.nome + ")."
    : "\nComprovante de endereço: o Sienge não aceitou o anexo (" + anexo.motivo + ")." + (anexo.guardado ? " Arquivo guardado no Integra: /arquivo?p=" + encodeURIComponent(anexo.guardado) : "")) : "";
  // 14/12/2026 (Z128): confirmação pelo e-mail cadastrado hoje + termo pela Clicksign + Sienge automático.
  // Sem e-mail cadastrado, segue o caminho de antes (pedido para a equipe).
  const fluxo = await require("./cliente-cadastro-fluxo").pedir(s, bloco, novo, anexo, ip);
  if (fluxo) return fluxo;
  if (bloco === "email") {
    const codigoMin = (await cfg()).seguranca.codigoMin;
    const exp = Date.now() + minMs(codigoMin);
    if (!corpo.codigo) {
      if (!graphMailConfigured()) throw Object.assign(new Error("Envio de e-mail indisponível no momento."), { http: 503 });
      const codigo = String(crypto.randomInt(0, 1e6)).padStart(6, "0");
      await sendMail({ to: novo.email, subject: "Confirme seu e-mail: " + codigo, html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#0f172a">
        <p>Para trocar o e-mail do seu cadastro na Moura Leite, use o código:</p>
        <p style="font-size:30px;font-weight:700;letter-spacing:6px;color:#105436">${codigo}</p>
        <p>Ele vale por ${codigoMin} minutos. Se não foi você que pediu, ignore este e-mail.</p></div>` });
      await registrar(s.cpf, "cadastro_codigo", null, {}, ip, s);
      return { confirmar: true, email: novo.email, prova: exp + "." + assinarEmail(s.cpf, novo.email, exp, codigo) };
    }
    const [expTx, ass] = String(corpo.prova || "").split(".");
    const esperado = assinarEmail(s.cpf, novo.email, Number(expTx), so(corpo.codigo));
    const certo = Number(expTx) > Date.now() && !!ass && ass.length === esperado.length && crypto.timingSafeEqual(Buffer.from(ass), Buffer.from(esperado));
    if (!certo) throw Object.assign(new Error("Código errado ou vencido. Confira ou peça um novo."), { http: 400 });
  }
  let antes = null;
  try { antes = lerCadastro(await siengeGet("/customers/" + encodeURIComponent(id))); } catch (e) { /* segue sem o antes */ }
  let motivo = "";
  if (process.env.CLIENTE_CADASTRO_SIENGE === "1") {
    try {
      const [metodo, caminho] = CADASTRO_SIENGE[bloco](id);
      await siengeEscrever(metodo, caminho, corpoSienge(bloco, novo));
      if (bloco === "email") supabaseAdmin().from("sienge_customers").update({ email: novo.email, atualizado_em: new Date().toISOString() }).eq("id", String(id)).then(() => {}, () => {});
      await registrar(s.cpf, "cadastro", null, { bloco, gravado: true, anexo: anexo ? anexo.ok : undefined }, ip, s);
      if (anexo && !anexo.ok) await atendimento(s, { assunto: "Atualização de cadastro", mensagem: "Endereço atualizado pelo cliente na Área do cliente." + txtAnexo }, ip).catch(() => {});
      return { ok: true, gravado: true, anexo: anexo ? anexo.ok : undefined };
    } catch (e) { motivo = String(e.message || e).slice(0, 200); console.warn("[cliente] cadastro no Sienge: " + motivo); }
  }
  const nomes = { email: "E-mail", telefones: "Telefones", endereco: "Endereço" };
  const msg = "Pedido de atualização de cadastro (" + nomes[bloco] + "), feito pelo cliente na Área do cliente.\n"
    + "Antes: " + textoCadastro(bloco, antes) + "\nDepois: " + textoCadastro(bloco, novo)
    + (bloco === "email" ? "\nO cliente confirmou o e-mail novo com o código enviado a ele." : "")
    + txtAnexo
    + (motivo ? "\n(O Sienge não aceitou a gravação automática: " + motivo + ")" : "");
  await atendimento(s, { assunto: "Atualização de cadastro", mensagem: msg }, ip);
  await registrar(s.cpf, "cadastro", null, { bloco, gravado: false }, ip, s);
  return { ok: true, pedido: true };
}
async function atendimento(s, corpo, ip) {
  if (s.visto_por) throw Object.assign(new Error(MSG_PREVIA), { http: 403 });
  const assunto = ASSUNTOS.includes(corpo.assunto) ? corpo.assunto : "";
  // 11/12/2026: complemento que o cliente escreve ou dita no cartão do assistente antes de ir para o atendente.
  const compl = String(corpo.complemento || "").replace(/\s+\n/g, "\n").trim().slice(0, 1500);
  const msg = (String(corpo.mensagem || "").trim().slice(0, 1500) + (compl ? "\n\nComplemento do cliente (" + (corpo.complementoVoz ? "ditado por voz" : "escrito") + "): " + compl : "")).slice(0, 3100);
  if (!assunto) throw Object.assign(new Error("Escolha o assunto."), { http: 400 });
  if (msg.length < 10) throw Object.assign(new Error("Conte em poucas palavras o que você precisa."), { http: 400 });
  if (await contarLog(s.cpf, "atendimento", 864e5) >= 3) throw Object.assign(new Error("Você já abriu 3 atendimentos hoje. A equipe vai responder em breve."), { http: 429 });
  let b = null, linhas = [];
  // 11/12/2026: "Realize seu sonho da casa própria": só para o título do próprio cliente e em dia (sem parcela vencida).
  const fin = assunto === "Financiamento da casa própria";
  if (fin && !so(corpo.titulo)) throw Object.assign(new Error("Escolha o lote onde você quer construir."), { http: 400 });
  if (so(corpo.titulo)) {
    b = await tituloDoCliente(s, corpo.titulo);
    linhas = ((await supabaseAdmin().from("estoque_comercial").select("enterprise_name, name").eq("receivable_bill_id", so(corpo.titulo)).limit(5)).data) || [];
    if (fin && (await parcelasAbertas(so(corpo.titulo))).some((x) => x.venc && x.venc < todayIsoSP()))
      throw Object.assign(new Error("Para seguir com o financiamento, primeiro é preciso regularizar as parcelas em atraso. Toque em Renegociar para ver as propostas."), { http: 409 });
    // 11/12/2026: sem o TVO do cliente entregue (obra em andamento) ainda não dá para financiar a construção.
    if (fin) {
      const unis = linhas.map((x) => x.name).filter(Boolean);
      const r1 = await supabaseAdmin().from("estoque_comercial").select("enterprise_id").eq("receivable_bill_id", so(corpo.titulo)).limit(1);
      const cc1 = String((r1 && r1.data && r1.data[0] && r1.data[0].enterprise_id) || "");
      const cons = cc1 ? await construcaoDoLote({ empId: cc1, unidades: unis, titulo: so(corpo.titulo) }, b && b.customerId).catch(() => null) : null;
      if (cons && cons.tem) throw Object.assign(new Error("Este lote já tem construção registrada. Para outro assunto, fale com o nosso time."), { http: 409 });
      const r0 = linhas[0] ? await supabaseAdmin().from("estoque_comercial").select("enterprise_id").eq("receivable_bill_id", so(corpo.titulo)).limit(1) : null;
      const empId = String((r0 && r0.data && r0.data[0] && r0.data[0].enterprise_id) || "");
      const ob = empId ? obraDe(await obrasMapa().catch(() => null), empId, todayIsoSP()) : null;
      if (ob && !ob.concluida && !(ob.tvo && ob.tvo.entregue))
        throw Object.assign(new Error("Você poderá financiar a construção da sua casa assim que o TVO do loteamento for emitido" + (ob.tvo && ob.tvo.data ? " (previsão: " + brData(ob.tvo.data) + ")" : "") + "."), { http: 409 });
    }
  }
  const dadosFin = {};
  if (fin && corpo.financiamento && typeof corpo.financiamento === "object") Object.keys(corpo.financiamento).slice(0, 12).forEach((k) => {
    const v = String(corpo.financiamento[k] == null ? "" : corpo.financiamento[k]).replace(/\s+/g, " ").trim().slice(0, 300);
    if (/^[a-z_]{2,30}$/.test(k) && v) dadosFin[k] = v;
  });
  const cli = ((await supabaseAdmin().from("sienge_customers").select("id, email").in("id", s.customer_ids).limit(5)).data) || [];
  const emailCli = (cli.find((x) => x.email) || {}).email || "";
  const emp = String((linhas[0] && linhas[0].enterprise_name) || "").trim(), uni = linhas.map((x) => x.name).filter(Boolean).join(", ");
  let id = null, gravado = true;
  const ins = await supabaseAdmin().from("cliente_pedidos").insert({
    tipo: "atendimento", cpf: s.cpf, customer_id: String((b && b.customerId) || s.customer_ids[0] || ""), cliente: s.nome || "", titulo: so(corpo.titulo) || null,
    empreendimento: emp, unidade: uni, detalhe: fin ? { assunto, financiamento: dadosFin } : { assunto }, mensagem: msg
  }).select("id").single();
  if (ins.error) { gravado = false; console.warn("[cliente] atendimento sem gravar: " + ins.error.message); } else id = ins.data.id;
  let enviado = false;
  if (graphMailConfigured()) {
    const e = (v) => String(v || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    try {
      await sendMail({
        to: EMAIL_RELACIONAMENTO, replyTo: emailCli || undefined,
        subject: "Área do cliente · " + assunto + " · " + (s.nome || "cliente"),
        html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#0f172a">
          <p><b>Novo atendimento aberto pela Área do cliente.</b></p>
          <p>Cliente: <b>${e(s.nome)}</b> (código Sienge ${e(s.customer_ids.join(", "))})${emailCli ? "<br>E-mail: " + e(emailCli) : ""}
          ${so(corpo.titulo) ? "<br>Contrato: título " + e(so(corpo.titulo)) + (emp ? " · " + e(emp) : "") + (uni ? " · " + e(uni) : "") : ""}</p>
          <p>Assunto: <b>${e(assunto)}</b></p><p style="white-space:pre-wrap;background:#f6f8f7;padding:10px;border-radius:8px">${e(msg)}</p>
          <p style="color:#64748b;font-size:12px">${gravado ? "Responda pelo app (Cobrança › Pedidos da Área do cliente) para o cliente ver em Meus pedidos, ou responda este e-mail." : "Responda este e-mail para falar com o cliente."}</p></div>`
      });
      enviado = true;
    } catch (x) { console.warn("[cliente] e-mail do atendimento: " + x.message); }
  }
  if (!gravado && !enviado) throw Object.assign(new Error("Não foi possível abrir o atendimento agora. Use os canais abaixo."), { http: 503 });
  await registrar(s.cpf, "atendimento", so(corpo.titulo) || null, { assunto, id, gravado, enviado }, ip);
  return { ok: true, id, protocolo: id ? String(id).slice(0, 8).toUpperCase() : "" };
}

// Monitor de vencimento (10/12/2026): ao abrir a área, confere as parcelas que vencem nos próximos ALERTA_DIAS dias.
// Com boleto: avisa e deixa pronto. Sem boleto: gera no Sienge (boleto de antecipação com o vencimento da própria
// parcela e sem desconto) e avisa. No máximo MAX_AUTO_DIA gerações por CPF por dia; na prévia da equipe não gera.
const ALERTA_DIAS = 10, MAX_AUTO_DIA = 4;
async function alertas(s, corpo, ip) {
  const hoje = todayIsoSP(), limite = maisDias(hoje, ALERTA_DIAS);
  const titulos = [...new Set((Array.isArray(corpo.titulos) ? corpo.titulos : []).map(so).filter(Boolean))].slice(0, 8);
  const out = [];
  const gerarAVencer = (await cfg()).boletos.gerarAVencer;
  let gerados = await contarLog(s.cpf, "boleto_auto", 864e5);
  for (const t of titulos) {
    let b;
    try { b = await tituloDoCliente(s, t); } catch (e) { continue; }
    const abertasT = await parcelasAbertas(t);
    const atraso = abertasT.some((p) => p.venc && p.venc < hoje);
    const perto = abertasT.filter((p) => p.venc && p.venc >= hoje && p.venc <= limite).slice(0, 2);
    for (const p of perto) {
      const dias = Math.round((Date.parse(p.venc + "T12:00:00Z") - Date.parse(hoje + "T12:00:00Z")) / 864e5);
      const base = { titulo: t, parcela: p.id, venc: p.venc, valor: p.valor, dias };
      const jur = await emJuridico(b.customerId, t).catch(() => false);
      base.podeGerar = gerarAVencer && !jur && !atraso; base.juridico = jur;
      if (atraso) base.atraso = true;
      let sv = await bol.segundaVia(t, p.id).catch(() => null);
      if (sv && sv.url) { out.push(Object.assign(base, { st: "pronto" })); continue; }
      if (jur || atraso || s.visto_por || gerados >= MAX_AUTO_DIA) { out.push(Object.assign(base, { st: "sem_boleto" })); continue; }
      try {
        const cc = String(b.costCenterId || (b.costCentersId && b.costCentersId[0]) || "");
        const { companyId, conta } = await bol.contaDoCentroCusto(cc);
        await siengePost("/prepayment-slip-register/", {
          companyId: String(companyId), installments: [{ billId: String(t), installmentId: p.id }], accountNumber: conta,
          newDueDate: p.venc, groupBy: "CUSTOMER", matchDueDate: "ALL", percentPresentValue: 0, calculatePresentValue: false, correctAnnualInstallment: false
        });
        gerados++;
        await registrar(s.cpf, "boleto_auto", t, { parcela: p.id, vencimento: p.venc }, ip);
        for (let k = 0; k < 4 && !(sv && sv.url); k++) { await new Promise((ok) => setTimeout(ok, ESPERA_BOLETO_MS)); sv = await bol.segundaVia(t, p.id).catch(() => null); }
        out.push(Object.assign(base, { st: sv && sv.url ? "gerado" : "gerando" }));
      } catch (e) {
        console.warn("[cliente] boleto automático " + t + "/" + p.id + ": " + e.message);
        out.push(Object.assign(base, { st: "sem_boleto" }));
      }
    }
  }
  return { alertas: out };
}

/* ---------------- envios automáticos (13/12/2026, api/_lib/cliente-agenda.js) ----------------
   A rotina diária não tem sessão: monta uma a partir do CPF (os mesmos clientes do login). O boleto segue as regras
   do alertas: contrato com parcela vencida não gera boleto a vencer; no jurídico também não; gera só até 28 dias antes. */
async function sessaoDoCpf(cpf) {
  const cli = await clientesDoCpf(cpf);
  return { cpf, customer_ids: cli.map((c) => String(c.id)), nome: String((cli[0] && cli[0].name) || "").trim(), cli };
}
async function boletoParaEnvio(s, titulo, ip) {
  const hoje = todayIsoSP();
  const b = await tituloDoCliente(s, titulo);
  const abertas = await parcelasAbertas(titulo);
  if (abertas.some((p) => p.venc && p.venc < hoje)) return { st: "atraso" };
  const prox = abertas.filter((p) => p.venc && p.venc >= hoje).sort((x, y) => (x.venc < y.venc ? -1 : 1))[0];
  if (!prox) return { st: "sem_parcela" };
  const base = { venc: prox.venc, valor: prox.valor, parcela: prox.id };
  let sv = await bol.segundaVia(titulo, prox.id).catch(() => null);
  if (sv && sv.url) return Object.assign(base, { st: "pronto", url: sv.url });
  if (prox.venc > maisDias(hoje, DIAS_BOLETO)) return Object.assign(base, { st: "cedo" });
  const jur = await emJuridico(b.customerId, titulo).catch(() => false);
  if (jur || !(await cfg()).boletos.gerarAVencer) return Object.assign(base, { st: "sem_boleto" });
  const cc = String(b.costCenterId || (b.costCentersId && b.costCentersId[0]) || "");
  const { companyId, conta } = await bol.contaDoCentroCusto(cc);
  await siengePost("/prepayment-slip-register/", {
    companyId: String(companyId), installments: [{ billId: String(titulo), installmentId: prox.id }], accountNumber: conta,
    newDueDate: prox.venc, groupBy: "CUSTOMER", matchDueDate: "ALL", percentPresentValue: 0, calculatePresentValue: false, correctAnnualInstallment: false
  });
  await registrar(s.cpf, "boleto_auto", titulo, { parcela: prox.id, vencimento: prox.venc, origem: "agenda" }, ip);
  for (let k = 0; k < 4 && !(sv && sv.url); k++) { await new Promise((ok) => setTimeout(ok, ESPERA_BOLETO_MS)); sv = await bol.segundaVia(titulo, prox.id).catch(() => null); }
  return Object.assign(base, sv && sv.url ? { st: "pronto", url: sv.url } : { st: "gerando" });
}
async function baixarPdfSienge(url) {
  if (!/^https:\/\/[^/]*sienge\.com\.br\//i.test(String(url || ""))) throw new Error("Link inválido.");
  const r = await fetch(url);
  const buf = Buffer.from(await r.arrayBuffer());
  if (!r.ok || buf.slice(0, 5).toString() !== "%PDF-") throw new Error("PDF indisponível.");
  if (buf.length > 8 * 1024 * 1024) throw new Error("PDF maior que 8 MB.");
  return buf;
}
/** Preferências do próprio cliente: toques nos atalhos e ferramentas usadas no chat (só o cliente, sem a equipe). */
async function preferencias(cpf, dias) {
  const A = require("../../lib/cliente-agenda-core");
  const desde = new Date(Date.now() - (dias || A.DIAS_PREF) * 864e5).toISOString();
  const r = await supabaseAdmin().from("cliente_log").select("acao, detalhe, criado_em").eq("cpf", cpf)
    .in("acao", ["chat-atalho", "chat", "recorrencia_recusada"]).gte("criado_em", desde).is("detalhe->>visto_por", null)
    .order("criado_em", { ascending: false }).limit(2000);
  return r.data || [];
}

/* ---------------- troca de vencimento (10/12/2026) ----------------
   Mesmas regras do modal "Alteração de vencimento" do Integra (js/cobranca/relacionamento.js): dias 10, 15 ou 20,
   diferente do dia atual; cliente sem parcela vencida; contrato não quitado/distratado; vale a partir da parcela do mês
   seguinte (o mês atual não muda, sem carência). O documento sai do modelo settings/docpadrao_vencimento e entra na aba
   Assinaturas do Integra (relacionamento_docs_assinatura, tipo vencimento). Assinatura pela ClickSign automática só
   com o modelo ligado em Documentos padrões e a ClickSign de produção (ou CPF de teste, na conta sandbox); senão a
   equipe envia. O lançamento do novo dia no Sienge continua com a equipe. */
const DIAS_VENC = [10, 15, 20];
const MES_NOME = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const brData = (iso) => String(iso).slice(8, 10) + "/" + String(iso).slice(5, 7) + "/" + String(iso).slice(0, 4);
/** Toques nos atalhos do assistente nos últimos 90 dias, por chave ({ boleto: 12, extrato: 5 }). Guardado por 10 min. */
let usoCache = null;
let usoEm = 0;
async function usoAtalhos() {
  if (usoCache && Date.now() - usoEm < 10 * 60 * 1000) return usoCache;
  const uso = {};
  try {
    const desde = new Date(Date.now() - 90 * 86400000).toISOString();
    const r = await supabaseAdmin().from("cliente_log").select("detalhe").eq("acao", "chat-atalho").gte("criado_em", desde)
      .is("detalhe->>visto_por", null).limit(20000);
    (r.data || []).forEach((l) => { const k = l.detalhe && l.detalhe.chave; if (k) uso[k] = (uso[k] || 0) + 1; });
  } catch (e) { /* sem contagem: vale a ordem padrão */ }
  usoCache = uso; usoEm = Date.now();
  return uso;
}
/* 12/12/2026: o lote já tem construção? Mesma regra de Financiamento › Financiamentos em potencial
   (api/_lib/financiamento-potencial.js, grupoFinal): marcação manual > vistoria de campo > satélite no raio do ponto do
   KMZ. Também vale a verificação de construção da cobrança (construction_checks). Com construção confirmada ou
   estimada, a Área do cliente não oferece o financiamento da casa própria naquele lote. */
let potCache = null, potEm = 0;
async function lotesPotencial() {
  if (potCache && Date.now() - potEm < 10 * 60e3) return potCache;
  const v = await lerSettingJson("settings/financiamento_potencial");
  potCache = (v && v.lotes) || {}; potEm = Date.now();
  return potCache;
}
async function construcaoDoLote(c, customerId) {
  const fp = require("./financiamento-potencial")._teste;
  const cc = String(c.empId || ""), unis = (c.unidades || []).filter(Boolean);
  if (!cc || !unis.length) return null;
  const chaves = unis.map((u) => fp.chaveLote(u, cc));
  let vist = [];
  try {
    const r = await supabaseAdmin().from("vistorias").select("unidade, respostas_formulario, enviado_em, criado_em, is_test").eq("cost_center_id", cc).limit(2000);
    vist = ((r && r.data) || []).filter((v) => !v.is_test && v.respostas_formulario && v.respostas_formulario.estagioObra && chaves.includes(fp.chaveLote(v.unidade, cc)))
      .sort((a, b) => String(b.enviado_em || b.criado_em || "").localeCompare(String(a.enviado_em || a.criado_em || "")));
  } catch (e) { /* sem vistoria */ }
  const lotes = await lotesPotencial().catch(() => ({}));
  for (const k of chaves) {
    const v = vist.find((x) => fp.chaveLote(x.unidade, cc) === k);
    const g = fp.grupoFinal(lotes[cc + "|" + k] || null, v ? { estagio: v.respostas_formulario.estagioObra } : null);
    if (g.grupo === "construcao") return { tem: true, fonte: g.fonte };
  }
  try {
    const r = await supabaseAdmin().from("construction_checks").select("stage, unidade, titulo_key").eq("customer_id", String(customerId || "")).limit(200);
    const meu = ((r && r.data) || []).find((x) => {
      const st = String(x.stage || "").trim().toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      if (!st || /^(SEM CONSTRU|TERRAPLANAGEM)/.test(st)) return false;
      return String(x.titulo_key || "").split("-")[0] === String(c.titulo) || (x.unidade && chaves.includes(fp.chaveLote(x.unidade, cc)));
    });
    if (meu) return { tem: true, fonte: "verificacao" };
  } catch (e) { /* sem verificação */ }
  return { tem: false };
}
async function lerSettingJson(chave) {
  const r = await supabaseAdmin().from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
  let v = r && r.data ? r.data.valor : null;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
  return v && typeof v === "object" ? v : {};
}
async function vencimentoEmAndamento(titulo) {
  const r = await supabaseAdmin().from("relacionamento_docs_assinatura").select("id, status, extra, created_at")
    .eq("tipo", "vencimento").eq("titulo", String(titulo)).eq("status", "aguardando").order("created_at", { ascending: false }).limit(5);
  // 13/12/2026: recusado/expirado (lib/vencimento-fluxo-core.js) libera um novo pedido.
  const VF = require("../../lib/vencimento-fluxo-core");
  return ((r && r.data) || []).find((x) => x.extra && x.extra.origem === "area_cliente" && VF.ABERTAS.indexOf(VF.etapaDe(x)) >= 0) || null;
}
function regraVencimento(b, lp, hoje, situacao) {
  if (/distrat|cancel/i.test(String(situacao || ""))) return { motivo: "O contrato está distratado/cancelado." };
  if (/quit/i.test(String(situacao || "")) || (b && b.payOffDate) || !(lp.abertas || []).length) return { motivo: "O contrato já está quitado. 🎉" };
  const venc = lp.abertas.filter((x) => x.venc && x.venc < hoje);
  if (venc.length) return { motivo: "Para trocar o vencimento, o contrato precisa estar em dia: há " + (venc.length === 1 ? "1 parcela vencida" : venc.length + " parcelas vencidas") + ".", atraso: true };
  const h = hoje.split("-").map(Number);
  const prox = h[1] === 12 ? (h[0] + 1) + "-01" : h[0] + "-" + String(h[1] + 1).padStart(2, "0");
  const doMes = lp.abertas.filter((x) => String(x.venc || "").slice(0, 7) === prox).sort((a, c) => String(a.venc).localeCompare(String(c.venc)))[0];
  if (!doMes) return { motivo: "Não há parcela no mês que vem para começar a troca. Fale com a nossa central." };
  const original = String(doMes.venc).slice(0, 10);
  const diaAtual = Number(original.slice(8, 10));
  const ult = new Date(Number(prox.slice(0, 4)), Number(prox.slice(5, 7)), 0).getDate();
  const dias = DIAS_VENC.filter((d) => d !== diaAtual);
  const novoPor = {};
  dias.forEach((d) => { novoPor[d] = prox + "-" + String(Math.min(d, ult)).padStart(2, "0"); });
  return { original, diaAtual, dias, novoPor, mes: MES_NOME[Number(prox.slice(5, 7)) - 1] };
}
async function assinaturaAutomatica(s) {
  const cfg = await lerSettingJson("settings/docpadrao_assinatura");
  const ligado = !!(cfg.vencimento && cfg.vencimento.ativo);
  const producao = !/sandbox/i.test(require("./clicksign").HOST);
  return ligado && (producao || cpfDeTeste(s.cpf));
}
async function dadosVencimento(s, titulo) {
  const b = await tituloDoCliente(s, titulo);
  const lp = await lerParcelas(titulo);
  const est = ((await supabaseAdmin().from("estoque_comercial").select("enterprise_name, name, rel_fin").eq("receivable_bill_id", so(titulo)).limit(5)).data) || [];
  const regra = regraVencimento(b, lp, todayIsoSP(), est.map((x) => x.rel_fin).filter(Boolean).join(" "));
  return { b, est, regra };
}
async function vencimentoOpcoes(s, corpo) {
  const titulo = so(corpo.titulo);
  const { regra } = await dadosVencimento(s, titulo);
  if (regra.motivo) return { pode: false, motivo: regra.motivo, atraso: !!regra.atraso };
  const ja = await vencimentoEmAndamento(titulo);
  const VF = require("../../lib/vencimento-fluxo-core");
  const P = VF.prazos(await lerSettingJson("settings/docpadrao_assinatura"));
  if (ja) { const t = VF.paraCliente(ja, P); return { pode: false, andamento: true, motivo: "Você já pediu a troca de vencimento deste contrato" + (ja.extra.novo ? " (para " + brData(ja.extra.novo) + ")" : "") + ". " + t.resposta }; }
  const auto = await assinaturaAutomatica(s);
  let email = "";
  if (auto) { try { email = mascararEmail(await emailAtual(await clientesDoCpf(s.cpf))); } catch (e) {} }
  return { pode: true, original: regra.original, diaAtual: regra.diaAtual, dias: regra.dias, novoPor: regra.novoPor, mes: regra.mes, assinatura: auto && email ? "clicksign" : "equipe", email,
    prazoAssinatura: P.prazoAssinatura, prazoResolucao: P.prazoResolucao, ateAssinar: addBusinessDaysIso(todayIsoSP(), P.prazoAssinatura) };
}
async function vencimentoPedir(s, corpo, ip) {
  if (s.visto_por) throw Object.assign(new Error(MSG_PREVIA), { http: 403 });
  const titulo = so(corpo.titulo), dia = Number(corpo.dia);
  if (await contarLog(s.cpf, "pedido", 864e5) >= (await cfg()).limites.pedidosDia) throw Object.assign(new Error("Você já enviou vários pedidos hoje. A equipe vai responder em breve."), { http: 429 });
  const { b, est, regra } = await dadosVencimento(s, titulo);
  if (regra.motivo) throw Object.assign(new Error(regra.motivo), { http: 409 });
  if (!regra.dias.includes(dia)) throw Object.assign(new Error("Escolha o dia 10, 15 ou 20 (diferente do dia de hoje)."), { http: 400 });
  if (await vencimentoEmAndamento(titulo)) throw Object.assign(new Error("Já existe um pedido de troca de vencimento deste contrato em andamento."), { http: 409 });
  const novo = regra.novoPor[dia];
  const empTxt = String((est[0] && est[0].enterprise_name) || "").trim();
  const partes = empTxt.split(/\s+[-–]\s+/);
  const cidade = partes.length > 1 ? partes[0] : "";
  const emp = partes.length > 1 ? partes.slice(1).join(" - ") : empTxt;
  const unidade = est.map((x) => x.name).filter(Boolean).join(", ") || "____";
  const cli = await clientesDoCpf(s.cpf);
  const nome = String(s.nome || (cli[0] && cli[0].name) || "").trim().toUpperCase();
  const doc = s.cpf.length === 11 ? s.cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : s.cpf;
  const modelo = await lerSettingJson("settings/docpadrao_vencimento");
  const corpoModelo = String(modelo["doc-vencimento-corpo"] || "");
  if (!corpoModelo.trim()) throw Object.assign(new Error("O documento de troca de vencimento não está disponível agora. Fale com a nossa central."), { http: 503 });
  const hoje = todayIsoSP();
  const vars = {
    TITULO: titulo, UNIDADE: unidade, UNIDADE_NOME: unidade, NOME_CLIENTE: nome, NOME: nome, CPF_CNPJ: doc, CPF_CLIENTE: doc,
    DIA_NOVO_VENCIMENTO: String(dia).padStart(2, "0"), DATA_VENCIMENTO_ORIGINAL: brData(regra.original), DATA_NOVO_VENCIMENTO: brData(novo),
    EMPREENDIMENTO: emp || "____", CIDADE_LOTEAMENTO: cidade || "____", CIDADE_ATUAL: cidade || "____", DATA_HOJE: brData(hoje)
  };
  const texto = corpoModelo.replace(/\{\{\s*([A-Z0-9_]+)\s*\}\}/g, (m, k) => (vars[k] != null ? vars[k] : "____"));
  const tituloDoc = String(modelo["doc-vencimento-title"] || "ALTERAÇÃO DE VENCIMENTO");
  const pdf = require("../../lib/pdf-texto").pdfTexto({ titulo: tituloDoc, corpo: texto });
  const id = "cli-venc-" + titulo + "-" + Date.now().toString(36);
  const arquivo = "Alteração de vencimento | Título " + titulo + " | " + nome + ".pdf";
  const caminho = "assinaturas/" + id + ".pdf";
  let pdfUrl = "";
  try {
    const up = await supabaseAdmin().storage.from("arquivos").upload(caminho, pdf, { contentType: "application/pdf", upsert: true });
    if (!up.error) { const u = await supabaseAdmin().storage.from("arquivos").createSignedUrl(caminho, 180 * 86400); pdfUrl = (u.data && u.data.signedUrl) || ""; }
  } catch (e) { console.warn("[cliente] PDF do vencimento: " + e.message); }
  // 13/12/2026: prazos do modelo (Documentos padrões › Alteração de vencimento): assinar em N dias úteis (padrão 2)
  // e a equipe resolver em N dias úteis depois da assinatura (padrão 3). Etapas em lib/vencimento-fluxo-core.js.
  const VF = require("../../lib/vencimento-fluxo-core");
  const cfgAss = await lerSettingJson("settings/docpadrao_assinatura");
  const P = VF.prazos(cfgAss);
  const ateAssinar = addBusinessDaysIso(hoje, P.prazoAssinatura);
  const corridos = Math.round((Date.parse(ateAssinar + "T12:00:00Z") - Date.parse(hoje + "T12:00:00Z")) / 864e5) + 1;
  const extra = { origem: "area_cliente", customerId: String(b.customerId), dia, original: regra.original, novo, assinatura: "equipe", pdfCaminho: caminho,
    etapa: "assinatura", prazoAssinatura: ateAssinar, tagSienge: String((cfgAss.vencimento && cfgAss.vencimento.cfg && cfgAss.vencimento.cfg.tagSienge) || "ALTERACAO VENCIMENTO"),
    hist: [{ em: new Date().toISOString(), etapa: "assinatura", por: "Cliente (app)" }] };
  let email = "";
  if (await assinaturaAutomatica(s)) {
    try {
      email = await emailAtual(cli);
      if (email) {
        const o = await require("./clicksign").enviarParaAssinatura({ nome: tituloDoc + " · Título " + titulo, filename: arquivo.replace(/[\\/:*?"<>|]/g, " "), base64: pdf.toString("base64"),
          prazoDias: corridos, signatario: { nome, email, cpf: s.cpf }, mensagem: "Olá! Este é o termo da troca de vencimento do seu contrato com a Moura Leite. É só assinar pelo celular até " + brData(ateAssinar) + "." });
        Object.assign(extra, { assinatura: "clicksign", envelopeId: o.envelopeId, documentId: o.documentId, clicksignTeste: o.teste, enviadoEm: new Date().toISOString() });
      }
    } catch (e) { extra.erroClicksign = String(e.message || e).slice(0, 300); console.warn("[cliente] ClickSign vencimento: " + extra.erroClicksign); }
  }
  const agora = new Date().toISOString();
  const ins = await supabaseAdmin().from("relacionamento_docs_assinatura").insert({
    id, tipo: "vencimento", tipo_label: "Alteração de vencimento", status: "aguardando", cliente: nome, titulo, unidade,
    arquivo, pdf_url: pdfUrl, user_id: "area-cliente", user_name: "Área do cliente", user_email: "", created_at: agora, extra
  });
  if (ins.error) throw ins.error;
  await registrar(s.cpf, "pedido", titulo, { tipo: "vencimento", id, dia, assinatura: extra.assinatura }, ip);
  if (graphMailConfigured()) {
    const e = (v) => String(v || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    sendMail({ to: EMAIL_RELACIONAMENTO, subject: "Área do cliente · Troca de vencimento · Título " + titulo,
      html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#0f172a"><p><b>Pedido de troca de vencimento pela Área do cliente.</b></p>
        <p>Cliente: <b>${e(nome)}</b> · título ${e(titulo)}${emp ? " · " + e(emp) : ""} · ${e(unidade)}</p>
        <p>Novo dia: <b>${dia}</b>. A parcela de ${e(brData(regra.original))} passa para <b>${e(brData(novo))}</b>.</p>
        <p>${extra.assinatura === "clicksign" ? "Termo enviado ao cliente pela Clicksign" + (extra.clicksignTeste ? " (conta de teste)" : "") + ", para assinar até " + e(brData(ateAssinar)) + "." : "Envie o termo para o cliente assinar e marque como assinado no painel."} Depois da assinatura, a equipe tem ${P.prazoResolucao} dias úteis para validar, lançar o novo dia no Sienge e finalizar.</p>
        <p><a href="https://integra-mouraleite.vercel.app">Integra › Relacionamento › Solicitações pelo app</a></p></div>` })
      .catch((x) => console.warn("[cliente] e-mail do vencimento: " + x.message));
  }
  return { ok: true, assinatura: extra.assinatura, email: email ? mascararEmail(email) : "", novo, original: regra.original, ateAssinar, prazoResolucao: P.prazoResolucao };
}
/* ---------------- transferência de titularidade / cessão de direitos (10/12/2026) ----------------
   Regras: cliente em dia, inclusive com a parcela do mês corrente; documentos do cessionário para a análise de
   crédito (CNH, ou RG + CPF; comprovante de endereço; certidão de casamento ou de nascimento). Taxa de cessão em
   Contas a receber > Configurações > Taxa de cessão (settings/taxa_cessao, { valores: { "2026": 1500 } }): o valor de
   cada ano é o cadastrado; sem cadastro, o do ano anterior reajustado em dezembro pelo IPCA de 12 meses (dez a nov),
   arredondado ao real, e vale de janeiro a dezembro. O pedido vai para cliente_pedidos (tipo cessao) e relacionamento@. */
const DOCS_CESSAO = { cnh: "CNH", rg: "RG", cpf: "CPF", endereco: "Comprovante de endereço", certidao: "Certidão de casamento ou nascimento" };
function taxaDoAno(valores, taxasIpca, ano) {
  const anos = Object.keys(valores || {}).map(Number).filter((a) => a <= ano && Number(valores[a]) > 0).sort((a, b) => a - b);
  if (!anos.length) return null;
  const a0 = anos[anos.length - 1];
  let valor = Math.round(Number(valores[a0])), ipcaPct = null;
  for (let a = a0 + 1; a <= ano; a++) {
    const r = acumulado12(taxasIpca || {}, 11, a - 1, 0); // 12 meses até novembro do ano anterior
    if (!r.fechado) return { valor, ano: a - 1, vigenteDesde: a - 1, origem: a - 1 === a0 ? "cadastrado" : "calculado", ipcaPct, semIpca: true };
    valor = Math.round(valor * (1 + r.pct / 100)); ipcaPct = r.pct;
  }
  return { valor, ano, origem: a0 === ano ? "cadastrado" : "calculado", ipcaPct };
}
async function taxaCessaoVigente(hoje) {
  const cfg = await lerSettingJson("settings/taxa_cessao");
  const ano = Number(String(hoje).slice(0, 4));
  const valores = cfg.valores || {};
  let taxas = {};
  if (!(Number(valores[ano]) > 0)) { try { taxas = await serieBcb("433"); } catch (e) {} }
  return taxaDoAno(valores, taxas, ano);
}
function regraCessao(b, lp, hoje) {
  const fimMes = hoje.slice(0, 8) + String(new Date(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)), 0).getDate()).padStart(2, "0");
  const venc = (lp.abertas || []).filter((x) => x.venc && x.venc < hoje);
  const doMes = (lp.abertas || []).filter((x) => x.venc && x.venc >= hoje && x.venc <= fimMes);
  if (venc.length) return { motivo: "Para transferir a titularidade, o contrato precisa estar em dia: há " + (venc.length === 1 ? "1 parcela vencida" : venc.length + " parcelas vencidas") + ".", atraso: true };
  if (doMes.length) return { motivo: "Para transferir a titularidade, a parcela deste mês (vence em " + brData(doMes[0].venc) + ") também precisa estar paga. Depois de pagar, é só voltar aqui. 😊", doMes: true };
  return {};
}
const pastaCessao = (s, rascunho) => "cessao-cliente/" + sha(s.cpf).slice(0, 12) + "/" + String(rascunho).replace(/[^a-z0-9]/gi, "").slice(0, 24);
async function cessaoEmAndamento(titulo) {
  const r = await supabaseAdmin().from("cliente_pedidos").select("id").eq("tipo", "cessao").eq("titulo", String(titulo)).in("status", ["novo", "em_atendimento"]).limit(1);
  return !!(r && r.data && r.data.length);
}
async function cessaoOpcoes(s, corpo) {
  const titulo = so(corpo.titulo);
  const b = await tituloDoCliente(s, titulo);
  const lp = await lerParcelas(titulo);
  const regra = regraCessao(b, lp, todayIsoSP());
  let taxa = null;
  try { taxa = await taxaCessaoVigente(todayIsoSP()); } catch (e) {}
  if (regra.motivo) return { pode: false, motivo: regra.motivo, atraso: !!regra.atraso, taxa };
  if (await cessaoEmAndamento(titulo)) return { pode: false, andamento: true, motivo: "Já recebemos um pedido de transferência deste contrato. A equipe está analisando e responde em Meus pedidos.", taxa };
  return { pode: true, taxa, rascunho: crypto.randomBytes(9).toString("hex") };
}
function tipoArquivo(buf) {
  if (buf.slice(0, 4).toString("latin1") === "%PDF") return ["pdf", "application/pdf"];
  if (buf[0] === 0xff && buf[1] === 0xd8) return ["jpg", "image/jpeg"];
  if (buf.slice(1, 4).toString("latin1") === "PNG") return ["png", "image/png"];
  return null;
}
async function cessaoArquivo(s, corpo, ip) {
  if (s.visto_por) throw Object.assign(new Error(MSG_PREVIA), { http: 403 });
  const tipo = String(corpo.tipo || "");
  if (!DOCS_CESSAO[tipo] || !corpo.rascunho) throw Object.assign(new Error("Documento inválido."), { http: 400 });
  if (await contarLog(s.cpf, "cessao_arquivo", 864e5) >= 30) throw Object.assign(new Error("Muitos envios hoje. Tente de novo amanhã ou fale com a central."), { http: 429 });
  const buf = Buffer.from(String(corpo.base64 || "").replace(/^data:[^,]*,/, ""), "base64");
  if (buf.length < 200) throw Object.assign(new Error("Arquivo vazio."), { http: 400 });
  if (buf.length > 3.5 * 1024 * 1024) throw Object.assign(new Error("Arquivo grande demais (máximo 3,5 MB). Tire uma foto ou envie um PDF menor."), { http: 413 });
  const t = tipoArquivo(buf);
  if (!t) throw Object.assign(new Error("Envie uma foto (JPG ou PNG) ou um PDF."), { http: 415 });
  const pasta = pastaCessao(s, corpo.rascunho);
  const db = supabaseAdmin();
  const ant = await db.storage.from("arquivos").list(pasta);
  const velhos = ((ant && ant.data) || []).filter((f) => f.name.startsWith(tipo + ".")).map((f) => pasta + "/" + f.name);
  if (velhos.length) await db.storage.from("arquivos").remove(velhos);
  const up = await db.storage.from("arquivos").upload(pasta + "/" + tipo + "." + t[0], buf, { contentType: t[1], upsert: true });
  if (up.error) throw Object.assign(new Error("Não foi possível guardar o arquivo agora. Tente de novo."), { http: 502 });
  await registrar(s.cpf, "cessao_arquivo", null, { tipo }, ip);
  return { ok: true, tipo };
}
async function cessaoEnviar(s, corpo, ip) {
  if (s.visto_por) throw Object.assign(new Error(MSG_PREVIA), { http: 403 });
  const titulo = so(corpo.titulo);
  if (await contarLog(s.cpf, "pedido", 864e5) >= (await cfg()).limites.pedidosDia) throw Object.assign(new Error("Você já enviou vários pedidos hoje. A equipe vai responder em breve."), { http: 429 });
  const b = await tituloDoCliente(s, titulo);
  const regra = regraCessao(b, await lerParcelas(titulo), todayIsoSP());
  if (regra.motivo) throw Object.assign(new Error(regra.motivo), { http: 409 });
  if (await cessaoEmAndamento(titulo)) throw Object.assign(new Error("Já existe um pedido de transferência deste contrato em análise."), { http: 409 });
  const c = corpo.cessionario || {};
  const cs = {
    nome: String(c.nome || "").trim().replace(/\s+/g, " ").slice(0, 120), cpf: so(c.cpf), email: String(c.email || "").trim().toLowerCase().slice(0, 120),
    celular: so(c.celular).slice(0, 13), estadoCivil: ["solteiro", "casado", "divorciado", "viuvo", "uniao_estavel"].includes(c.estadoCivil) ? c.estadoCivil : ""
  };
  const erro = (m) => { throw Object.assign(new Error(m), { http: 400 }); };
  if (cs.nome.split(" ").length < 2) erro("Informe o nome completo do novo titular.");
  if (!cpfValido(cs.cpf)) erro("O CPF do novo titular não é válido.");
  if (cs.cpf === s.cpf) erro("O novo titular precisa ser outra pessoa.");
  if (!emailOk(cs.email)) erro("Informe um e-mail válido do novo titular.");
  if (cs.celular.length < 10) erro("Informe o celular do novo titular com DDD.");
  if (!cs.estadoCivil) erro("Informe o estado civil do novo titular.");
  const pasta = pastaCessao(s, corpo.rascunho || "");
  const db = supabaseAdmin();
  const lista = ((await db.storage.from("arquivos").list(pasta)).data) || [];
  const tem = (t) => lista.find((f) => f.name.startsWith(t + "."));
  if (!tem("cnh") && !(tem("rg") && tem("cpf"))) erro("Envie a CNH ou o RG e o CPF do novo titular.");
  if (!tem("endereco")) erro("Envie o comprovante de endereço do novo titular.");
  if (!tem("certidao")) erro("Envie a certidão de " + (cs.estadoCivil === "casado" ? "casamento" : "nascimento") + " do novo titular.");
  const documentos = [];
  for (const t of Object.keys(DOCS_CESSAO)) {
    const f = tem(t); if (!f) continue;
    const caminho = pasta + "/" + f.name;
    const u = await db.storage.from("arquivos").createSignedUrl(caminho, 60 * 86400);
    documentos.push({ tipo: t, nome: DOCS_CESSAO[t], caminho, url: (u.data && u.data.signedUrl) || "" });
  }
  let taxa = null;
  try { taxa = await taxaCessaoVigente(todayIsoSP()); } catch (e) {}
  const est = ((await db.from("estoque_comercial").select("enterprise_name, name").eq("receivable_bill_id", titulo).limit(5)).data) || [];
  const emp = String((est[0] && est[0].enterprise_name) || "").trim(), uni = est.map((x) => x.name).filter(Boolean).join(", ");
  const ins = await db.from("cliente_pedidos").insert({
    tipo: "cessao", cpf: s.cpf, customer_id: String(b.customerId), cliente: s.nome || "", titulo, empreendimento: emp, unidade: uni,
    detalhe: { cessionario: cs, taxa, documentos }, mensagem: String(corpo.mensagem || "").slice(0, 1000)
  }).select("id").single();
  if (ins.error) throw ins.error;
  await registrar(s.cpf, "pedido", titulo, { tipo: "cessao", id: ins.data.id, docs: documentos.map((d) => d.tipo) }, ip);
  if (graphMailConfigured()) {
    const e = (v) => String(v || "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
    const EC = { solteiro: "Solteiro(a)", casado: "Casado(a)", divorciado: "Divorciado(a)", viuvo: "Viúvo(a)", uniao_estavel: "União estável" };
    sendMail({ to: EMAIL_RELACIONAMENTO, replyTo: cs.email,
      subject: "Área do cliente · Transferência de titularidade · Título " + titulo,
      html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#0f172a"><p><b>Pedido de transferência de titularidade (cessão de direitos) pela Área do cliente.</b></p>
        <p>Cedente: <b>${e(s.nome)}</b> · título ${e(titulo)}${emp ? " · " + e(emp) : ""}${uni ? " · " + e(uni) : ""}</p>
        <p>Novo titular: <b>${e(cs.nome)}</b> · CPF ${e(cs.cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4"))} · ${e(cs.email)} · ${e(cs.celular)} · ${e(EC[cs.estadoCivil])}</p>
        <p>Documentos para a análise de crédito (links válidos por 60 dias):<br>${documentos.map((d) => `<a href="${e(d.url)}">${e(d.nome)}</a>`).join("<br>")}</p>
        ${taxa ? `<p>Taxa de cessão vigente: <b>R$ ${e(Math.round(taxa.valor).toLocaleString("pt-BR"))},00</b> (${e(taxa.ano)}).</p>` : ""}
        <p style="color:#64748b;font-size:12px">Responda pelo app (Cobrança › Pedidos da Área do cliente) para o cliente ver em Meus pedidos.</p></div>` })
      .catch((x) => console.warn("[cliente] e-mail da cessão: " + x.message));
  }
  return { ok: true, id: ins.data.id, protocolo: String(ins.data.id).slice(0, 8).toUpperCase(), taxa };
}
async function vencimentosDoCliente(s) {
  const r = await supabaseAdmin().from("relacionamento_docs_assinatura").select("id, titulo, status, extra, created_at, lancado_em")
    .eq("tipo", "vencimento").filter("extra->>origem", "eq", "area_cliente").in("extra->>customerId", s.customer_ids.map(String)).order("created_at", { ascending: false }).limit(10);
  const L = (r && r.data) || [];
  // 13/12/2026: etapas e prazos do pedido (lib/vencimento-fluxo-core.js); a assinatura é conferida na Clicksign aqui também.
  const VF = require("../../lib/vencimento-fluxo-core");
  const P = VF.prazos(await lerSettingJson("settings/docpadrao_assinatura"));
  const hoje = todayIsoSP();
  const SA = require("./solicitacoes-app");
  for (const v of L.filter((x) => VF.etapaDe(x) === "assinatura").slice(0, 3)) {
    try { await SA.atualizarAssinatura(supabaseAdmin(), v, P, hoje); } catch (e) {}
  }
  return L.map((v) => {
    const x = v.extra || {};
    const t = VF.paraCliente(v, P);
    return { id: v.id, tipo: "vencimento", titulo: v.titulo, status: t.status, resposta: t.resposta, criado_em: v.created_at,
      detalhe: { dia: x.dia, original: x.original, novo: x.novo, passo: t.passo, prazo: t.prazo } };
  });
}
async function meusPedidos(s) {
  const r = await supabaseAdmin().from("cliente_pedidos").select("id, tipo, titulo, detalhe, status, resposta, criado_em, respondido_em").eq("cpf", s.cpf).order("criado_em", { ascending: false }).limit(20);
  if (r.error) throw r.error;
  let venc = [];
  try { venc = await vencimentosDoCliente(s); } catch (e) { console.warn("[cliente] vencimentos: " + e.message); }
  // 16/12/2026: trocas de endereço, telefone e e-mail pelo assistente: só a situação e as etapas (sem códigos nem links).
  const F = require("../../lib/cadastro-fluxo-core");
  const linhas = (r.data || []).map((p) => {
    if (!p.detalhe || !p.detalhe.fluxo) return p;
    const c = F.paraCliente(p);
    return Object.assign({}, p, { status: c.status, resposta: p.status === "recusado" && p.resposta ? p.resposta : c.resposta, detalhe: { fluxo: p.detalhe.fluxo, etapa: p.detalhe.etapa, passo: c.passo, etapas: c.etapas, hist: c.hist } });
  });
  return { pedidos: venc.concat(linhas).sort((x, y) => String(y.criado_em).localeCompare(String(x.criado_em))).slice(0, 20) };
}

/* ---------------- identidade (selfie + digital) e assistente de IA ---------------- */
let _ident = null, _ia = null;
// 12/12/2026 (Z39): documentos do contrato e registro do lote quitado (api/_lib/cliente-documentos.js).
let _docs = null;
function docs() {
  return _docs || (_docs = require("./cliente-documentos").criar({ supabaseAdmin, siengeGet, tituloDoCliente, registrar, contarLog, sendMail, graphMailConfigured, EMAIL_RELACIONAMENTO, MSG_PREVIA, so, sha, tipoArquivo, lerSettingJson, SIENGE }));
}
// 13/12/2026 (Z64): documentos padrões que o assistente fornece sozinho (Documentos padrões › Pelo assistente do app).
let _dp = null;
function dp() {
  return _dp || (_dp = require("./cliente-docpadrao").criar({ supabaseAdmin, siengeGet, tituloDoCliente, lerParcelas, emJuridico, extratoDoCliente, pagoDoExtrato,
    registrar, contarLog, clientesDoCpf, emailAtual, mascararEmail, lerSettingJson, sendMail, graphMailConfigured, EMAIL_RELACIONAMENTO, MSG_PREVIA, todayIsoSP }));
}
function ident() {
  return _ident || (_ident = require("./cliente-identidade").criar({ supabaseAdmin, sendMail, graphMailConfigured, sha, so, registrar, clientesDoCpf, emailAtual, EMAIL_RELACIONAMENTO }));
}
// Avaliação por estrelas das respostas do assistente (Base de conhecimento no Relacionamento).
async function gravarAvaliacao(linha) {
  const r = await supabaseAdmin().from("cliente_ia_avaliacoes").insert(linha);
  if (r.error) throw new Error("Não foi possível registrar a avaliação.");
}
function ia() {
  return _ia || (_ia = require("./cliente-ia").criar({ contratos, boleto, quitacao, atendimento, registrar, contarLogDesde, todayIsoSP, reajusteDoIndice, taxaCessaoVigente, lerSettingJson, gravarAvaliacao, docpadrao: () => dp() }));
}
// Equipe (login Microsoft + permissão de Cobrança): fila de verificações de primeiro acesso.
async function equipe(req) {
  const tok = String((req.headers || {})["x-integra-token"] || "");
  if (!tok) throw Object.assign(new Error("Entre com a sua conta Microsoft da Moura Leite."), { http: 401 });
  const login = await verificarToken(tok).catch(() => ({ ok: false }));
  if (!login.ok) throw Object.assign(new Error("Login da Moura Leite não confirmado."), { http: 401 });
  const email = String(login.email || "").toLowerCase();
  if (!(await podeVerComoCliente(email))) throw Object.assign(new Error("Sem permissão de Cobrança."), { http: 403 });
  return email;
}
// Com verificação pendente, a sessão só faz estas ações.
const LIVRES_SEM_VERIFICACAO = new Set(["sair", "verificacao-status", "verificacao-enviar"]);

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
    // 10/12/2026: endereço do escritório lido do site oficial (para "como chegar" nos canais de atendimento).
    if (acao === "escritorio") return responder(res, 200, await require("./escritorio-oficial").buscar());
    if (acao === "codigo" || acao === "entrar") {
      if (passouLimite("l:" + ip, 8, 10 * 60 * 1000)) return responder(res, 429, { erro: "Muitas tentativas. Aguarde alguns minutos." });
      const [st, obj] = acao === "codigo" ? await pedirCodigo(corpo, ip) : await entrar(corpo, ip);
      return responder(res, st, obj);
    }
    if (acao === "equipe-reneg") { await equipe(req); return responder(res, 200, await propostasRenegEquipe(corpo)); }
    if (acao === "equipe-verificacoes") { await equipe(req); return responder(res, 200, await ident().listarPendentes()); }
    if (acao === "equipe-verificar") { const em = await equipe(req); return responder(res, 200, await ident().decidir(em, corpo)); }
    // 11/12/2026: Configurações gerais do app. O app lê o essencial (sem sessão); o Integra edita (só administrador).
    if (acao === "app-config") return responder(res, 200, Object.assign(CFG.paraApp(await cfg()), { vozAzure: require("./cliente-voz").configurada() }));
    if (acao === "config-ler") {
      await adminCfg(req);
      const c = await cfg();
      return responder(res, 200, { config: c, padrao: CFG.PADRAO, faixas: CFG.FAIXAS, vozes: CFG.VOZES, vozAzure: require("./cliente-voz").configurada(), alterado: c._alterado || null });
    }
    if (acao === "config-salvar") {
      const em = await adminCfg(req, true);
      if (passouLimite("cfg:" + em, 20, 10 * 60 * 1000)) return responder(res, 429, { erro: "Muitas alterações seguidas. Aguarde alguns minutos." });
      const v = await CFG.salvar(corpo.config, em);
      registrar("equipe", "config_app", null, { por: em }, ip).catch(() => {});
      return responder(res, 200, { ok: true, config: v, alterado: v._alterado });
    }
    if (acao === "config-ouvir-voz") {
      const em = await adminCfg(req);
      if (passouLimite("cfgv:" + em, 30, 60 * 1000)) return responder(res, 429, { erro: "Aguarde um minuto." });
      const V = require("./cliente-voz");
      if (!V.configurada()) return responder(res, 200, { indisponivel: true });
      const voz = CFG.VOZES.find((x) => x.id === corpo.voz);
      if (!voz) return responder(res, 400, { erro: "Voz inválida." });
      // 12/12/2026: usa a frase "Como se apresenta" das configurações (antes: "Eu sou Assistente Moura Leite, da Moura Leite").
      const ap = String(corpo.apresentacao || (await cfg()).assistente.apresentacao || "").replace(/\s+/g, " ").trim().slice(0, 160);
      const o = await V.sintetizar("Olá! " + (ap || "Sou o assistente virtual da Moura Leite.") + " Posso ajudar com o seu boleto, que vence em 15/01/2027, e com o andamento do seu loteamento.", { voz: voz.id, velocidade: corpo.velocidade });
      return responder(res, 200, { audio: o.audio, tipo: o.tipo });
    }
    if ((acao === "passkey-opcoes-entrada" || acao === "passkey-entrar" || acao === "passkey-opcoes-registro" || acao === "passkey-registrar") && !(await cfg()).seguranca.digital) return responder(res, 403, { erro: "Entrada com a digital desligada. Entre com o código por e-mail." });
    if (acao === "passkey-opcoes-entrada") {
      if (passouLimite("pk:" + ip, 20, 10 * 60 * 1000)) return responder(res, 429, { erro: "Muitas tentativas. Aguarde alguns minutos." });
      return responder(res, 200, await ident().opcoesEntrada(req));
    }
    if (acao === "passkey-entrar") {
      if (passouLimite("pk:" + ip, 20, 10 * 60 * 1000)) return responder(res, 429, { erro: "Muitas tentativas. Aguarde alguns minutos." });
      const cpf = await ident().conferirEntrada(req, corpo);
      return responder(res, 200, await novaSessao(cpf, ip, "entrou_digital"));
    }
    const s = await sessaoDe(req);
    if (!s) return responder(res, 401, { erro: "Sua sessão terminou. Entre de novo.", sair: true });
    if (!LIVRES_SEM_VERIFICACAO.has(acao) && (await cfg()).seguranca.selfie) {
      const v = await ident().exigirVerificacao(s);
      if (v) return responder(res, 403, { erro: v.status === "pendente" ? "Estamos conferindo a sua foto. Avisamos por e-mail quando o acesso for liberado." : "Para o primeiro acesso, envie uma foto segurando o documento ao lado do rosto.", verificar: v.status, motivo: v.motivo || "" });
    }
    if (acao === "verificacao-status") return responder(res, 200, s.visto_por ? { status: "aprovado" } : await ident().statusVerificacao(s.cpf));
    if (acao === "verificacao-enviar") return responder(res, 200, await ident().enviarVerificacao(s, corpo, ip));
    if (acao === "passkey-opcoes-registro") return responder(res, 200, await ident().opcoesRegistro(req, s));
    if (acao === "passkey-registrar") return responder(res, 200, await ident().registrarPasskey(req, s, corpo, ip));
    if (acao === "passkeys") return responder(res, 200, await ident().listarPasskeys(s));
    if (acao === "passkey-remover") return responder(res, 200, await ident().removerPasskey(s, corpo, ip));
    if (acao === "chat") {
      if (passouLimite("ia:" + s.cpf, 10, 60 * 1000)) return responder(res, 429, { erro: "Muitas mensagens seguidas. Aguarde um minuto." });
      return responder(res, 200, await ia().chat(s, corpo, ip));
    }
    // 15/12/2026: mensagem falada do cliente gravada no celular e transcrita pela Azure (o áudio não fica guardado).
    if (acao === "transcrever") {
      if (passouLimite("stt:" + s.cpf, 10, 60 * 1000)) return responder(res, 429, { erro: "Aguarde um minuto." });
      const m = /^data:audio\/wav;base64,([A-Za-z0-9+/=]+)$/.exec(String(corpo.audio || ""));
      if (!m) return responder(res, 400, { erro: "Áudio inválido. Grave de novo." });
      const buf = Buffer.from(m[1], "base64"), t0 = Date.now();
      const t = await require("./cliente-voz").transcrever(buf);
      console.log("[cliente] transcrever", JSON.stringify({ kb: Math.round(buf.length / 1024), ms: Date.now() - t0, chars: String(t.texto || "").length, status: t.status || (t.indisponivel ? "indisponivel" : "ok") }));
      if (t.indisponivel) return responder(res, 503, { erro: "A transcrição de áudio não está disponível agora. Escreva a sua mensagem." });
      return responder(res, 200, { texto: t.texto || "" });
    }
    // 11/12/2026: voz humana (Azure) para as respostas do assistente; sem chave, o app usa a voz do celular.
    if (acao === "voz") {
      if (passouLimite("voz:" + s.cpf, 20, 60 * 1000)) return responder(res, 429, { erro: "Aguarde um minuto." });
      const V = require("./cliente-voz");
      if (!V.configurada()) return responder(res, 200, { indisponivel: true });
      const cv = (await cfg()).voz;
      const o = await V.sintetizar(String(corpo.texto || "").slice(0, V.MAX_TEXTO), { voz: cv.padrao, velocidade: cv.velocidade });
      if (o.caracteres) registrar(s.cpf, "voz", null, { caracteres: o.caracteres }, ip, s).catch(() => {});
      return responder(res, 200, { audio: o.audio, tipo: o.tipo });
    }
    if (acao === "chat-assuntos") return responder(res, 200, Object.assign({ assuntos: require("./cliente-ia").botoesAssuntos(await lerSettingJson("settings/ia_assuntos")), uso: await usoAtalhos() },
      await require("./cliente-agenda").resumoChat(s).catch((e) => { console.warn("[cliente] agenda: " + e.message); return {}; })));
    // 13/12/2026: envios automáticos e lembretes que o cliente agenda (api/_lib/cliente-agenda.js).
    if (/^(agendamentos|agendar|agendamento-pausar|agendamento-excluir|recorrencia-recusar|push-chave|push-inscrever)$/.test(acao)) {
      if (passouLimite("ag:" + s.cpf, 20, 60 * 1000)) return responder(res, 429, { erro: "Aguarde um minuto." });
      return responder(res, 200, await require("./cliente-agenda").acao(acao, s, corpo, ip));
    }
    // 11/12/2026: toque num atalho do assistente. Conta para reordenar os mais pedidos (a sessão da equipe não conta).
    if (acao === "chat-atalho") {
      const chave = String(corpo.chave || "").toLowerCase().replace(/[^a-z0-9:_-]/g, "").slice(0, 60);
      if (chave && !passouLimite("at:" + s.cpf, 30, 60 * 1000)) await registrar(s.cpf, "chat-atalho", null, { chave }, ip, s);
      return responder(res, 200, { ok: true });
    }
    if (acao === "chat-avaliar") {
      if (passouLimite("av:" + s.cpf, 10, 60 * 1000)) return responder(res, 429, { erro: "Aguarde um minuto." });
      return responder(res, 200, await ia().avaliar(s, corpo, ip));
    }
    if (acao === "sair") { await supabaseAdmin().from("cliente_sessoes").delete().eq("token_hash", s.token_hash); return responder(res, 200, { ok: true }); }
    if (acao === "cadastro") return responder(res, 200, await cadastro(s));
    if (acao === "cadastro-confirmar") return responder(res, 200, await confirmarCadastro(s, ip));
    if (acao === "cadastro-salvar") return responder(res, 200, await salvarCadastro(s, corpo, ip));
    // 16/12/2026: troca de endereço, telefone e e-mail pelo assistente (api/_lib/cliente-cadastro-bot.js).
    if (require("./cliente-cadastro-bot").ACOES.includes(acao)) {
      if (passouLimite("cad:" + s.cpf, 20, 10 * 60 * 1000)) return responder(res, 429, { erro: "Muitas tentativas. Aguarde alguns minutos." });
      return responder(res, 200, await require("./cliente-cadastro-bot").acao(acao, s, corpo, ip));
    }
    // 10/12/2026: documento (só números) vai junto para o botão "Copiar senha" do boleto (a senha do PDF é o CPF/CNPJ).
    if (acao === "contratos") return responder(res, 200, Object.assign(await contratos(s), { documento: so(s.cpf) }, s.visto_por ? { previa: true, vistoPor: s.visto_por } : {}));
    if (acao === "extrato") { const o = await extrato(s, corpo); await registrar(s.cpf, "extrato", so(corpo.titulo), {}, ip, s); return responder(res, 200, o); }
    if (acao === "boleto") return responder(res, 200, await boleto(s, corpo, ip));
    if (acao === "boleto-a-vencer") return responder(res, 200, await boletoAVencer(s, corpo, ip));
    if (acao === "mapas") { const o = await mapas(s, corpo); await registrar(s.cpf, "mapa", so(corpo.titulo), {}, ip, s); return responder(res, 200, o); }
    if (acao === "informe") return responder(res, 200, await informe(s, corpo, ip));
    if (acao === "antecipacao") return responder(res, 200, await simularAntecipacao(s, corpo));
    if (acao === "quitacao") return responder(res, 200, await quitacao(s, corpo));
    if (acao === "transferencia-simular") return responder(res, 200, await simularTransferencia(s, corpo));
    if (acao === "reneg-propostas") return responder(res, 200, await propostasReneg(s, corpo));
    if (acao === "atendimento") return responder(res, 200, await atendimento(s, corpo, ip));
    if (acao === "alertas") return responder(res, 200, await alertas(s, corpo, ip));
    if (acao === "pedido") return responder(res, 200, await pedido(s, corpo, ip));
    if (acao === "pedidos") return responder(res, 200, await meusPedidos(s));
    if (acao === "documentos") return responder(res, 200, await docs().documentos(s, corpo));
    if (acao === "documento-baixar") {
      if (passouLimite("doc:" + s.cpf, 10, 60 * 1000)) return responder(res, 429, { erro: "Aguarde um minuto." });
      return responder(res, 200, await docs().baixar(s, corpo, ip));
    }
    if (acao === "registro-rascunho") return responder(res, 200, { rascunho: docs().rascunho() });
    if (acao === "registro-arquivo") return responder(res, 200, await docs().registroArquivo(s, corpo, ip));
    if (acao === "registro-enviar") return responder(res, 200, await docs().registroEnviar(s, corpo, ip));
    if (acao === "cessao-opcoes") return responder(res, 200, await cessaoOpcoes(s, corpo));
    if (acao === "cessao-arquivo") return responder(res, 200, await cessaoArquivo(s, corpo, ip));
    if (acao === "cessao-enviar") return responder(res, 200, await cessaoEnviar(s, corpo, ip));
    if (acao === "vencimento-opcoes") return responder(res, 200, await vencimentoOpcoes(s, corpo));
    if (acao === "vencimento-pedir") return responder(res, 200, await vencimentoPedir(s, corpo, ip));
    if (acao === "docpadrao-opcoes") return responder(res, 200, await dp().opcoes(s, corpo));
    if (acao === "docpadrao-gerar") {
      if (passouLimite("dp:" + s.cpf, 4, 60 * 1000)) return responder(res, 429, { erro: "Aguarde um minuto." });
      return responder(res, 200, await dp().gerar(s, corpo, ip));
    }
    if (acao === "docpadrao-baixar") {
      if (passouLimite("dpb:" + s.cpf, 10, 60 * 1000)) return responder(res, 429, { erro: "Aguarde um minuto." });
      return responder(res, 200, await dp().baixar(s, corpo));
    }
    return responder(res, 400, { erro: "Ação inválida." });
  } catch (e) {
    const st = e && e.http ? e.http : 500;
    if (st >= 500) console.error("[cliente] " + acao + ": " + ((e && e.message) || e));
    return responder(res, st, { erro: st >= 500 ? "Não foi possível concluir agora. Tente de novo em instantes." + (e && e.motivo ? " (" + e.motivo + ")" : "") : e.message });
  }
};

module.exports._docpadrao = () => dp(); // Z126: Pedidos do app libera um documento para a Clicksign
module.exports._validarCadastro = validarCadastro;
module.exports._ultimaConfirmacao = ultimaConfirmacao;
module.exports._cadastro = { siengeGet, siengeEscrever, CADASTRO_SIENGE, corpoSienge, textoCadastro, lerCadastro, emailAtual, clientesDoCpf, mascararEmail, registrar,
  sendMail, graphMailConfigured, EMAIL_RELACIONAMENTO, anexarNoCliente, cpfDeTeste };
module.exports._agenda = { sessaoDoCpf, boletoParaEnvio, extrato, baixarPdfSienge, preferencias, registrar, emailAtual, tituloDoCliente, lerParcelas };
module.exports._teste = { construcaoDoLote, cpfValido, mascararEmail, encargos, avaliarReneg, pmtReneg, acumulado12, serieDoIndice, regraVencimento, regraCessao, taxaDoAno, precisaConferir, abaterTransferencia, calcCartao, puladasDe, diasUteisDoMes, janelaAntecipacao };
module.exports.limparFotosVerificacao = () => ident().limparFotosAntigas();
