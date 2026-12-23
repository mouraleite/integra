/**
 * 13/12/2026: Relacionamento › Solicitações pelo app (painel de demandas).
 * - Troca de vencimento (relacionamento_docs_assinatura, tipo vencimento, extra.origem area_cliente), com as etapas
 *   de lib/vencimento-fluxo-core.js: assinatura (Clicksign) → validar → lançar no Sienge → finalizar → concluído.
 *   Finalizar guarda o termo assinado nos anexos da unidade no Sienge e avisa o cliente (e-mail com o termo + push).
 * - Demais pedidos da Área do cliente (cliente_pedidos: atendimento, cessão, antecipação, renegociação):
 *   assumir, responder e concluir ou recusar.
 * Rota /api/solicitacoes-app (com login do Integra). Quem pode: ADMINISTRADOR ou perfil com
 * sub_rel_geral_solicitacoes_app_acessar. Rotina /api/solicitacoes-app-rotina (CRON_SECRET): confere assinaturas,
 * marca as expiradas e confere a troca no Sienge.
 * Credenciais (Sienge, Clicksign, Graph) só pelas variáveis da Vercel.
 */
const { supabaseAdmin } = require("../../lib/supabase-admin");
const { cadastrosAtivos } = require("../../lib/integra-auth");
const { addBusinessDaysIso, todayIsoSP } = require("../../lib/br-calendar");
const { sendMail, graphMailConfigured } = require("../../lib/graph-mail");
const F = require("../../lib/vencimento-fluxo-core");

const TAB = "relacionamento_docs_assinatura";
const URL_APP = "https://integra-mouraleite.vercel.app/cliente";
// 14/12/2026: o painel fica em Relacionamento › Pedidos do app (mesma permissão da tela).
const PERM = ["sub_rel_geral_pedidos_app_acessar", "sub_rel_geral_solicitacoes_app_acessar", "sub_rel_geral_solicitacoes_app_visualizar", "sub_rel_geral_solicitacoes_app_editar"];
const normal = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const primeiro = (n) => { const p = String(n || "").trim().split(/\s+/)[0] || ""; return p ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : ""; };
const C = () => require("./cliente");

function responder(res, st, obj) {
  res.statusCode = st;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(obj));
}
function lerCorpo(req) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  return new Promise((ok, falha) => {
    const partes = []; let total = 0;
    req.on("data", (c) => { total += c.length; if (total > 64 * 1024) { falha(new Error("Pedido grande demais.")); req.destroy(); return; } partes.push(c); });
    req.on("end", () => { try { ok(JSON.parse(Buffer.concat(partes).toString("utf8") || "{}")); } catch (e) { falha(new Error("JSON inválido.")); } });
    req.on("error", falha);
  });
}

async function lerSetting(chave, db) {
  const r = await db.from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
  let v = r && r.data ? r.data.valor : null;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
  return v && typeof v === "object" ? v : {};
}
async function prazosModelo(db) { return F.prazos(await lerSetting("settings/docpadrao_assinatura", db).catch(() => ({}))); }

/** { pode, nome } para o e-mail do login. */
async function quemPode(email, db) {
  const cad = await cadastrosAtivos(email);
  if (!Array.isArray(cad) || !cad.length) return { pode: false, nome: "" };
  let nome = email;
  try {
    const u = await db.from("usuarios").select("nome").or(`email.eq.${email},login_email.eq.${email}`).limit(1);
    if (u.data && u.data[0] && u.data[0].nome) nome = String(u.data[0].nome).trim();
  } catch (e) {}
  const perfis = [...new Set(cad.map((x) => String(x.perfil || x.profile_name || "").trim()).filter(Boolean))];
  if (perfis.some((p) => /^ADMINISTRADOR( PRINCIPAL)?$/.test(normal(p)))) return { pode: true, nome };
  if (!perfis.length) return { pode: false, nome };
  const r = await db.from("perfis").select("permissoes").in("nome", perfis);
  if (r.error) throw new Error(r.error.message);
  return { pode: (r.data || []).some((p) => p && p.permissoes && PERM.some((k) => p.permissoes[k] === true)), nome };
}

/* ---------------- Clicksign (só leitura) ---------------- */
function clickHost() { return String(require("./clicksign").HOST || "sandbox.clicksign.com"); }
async function clickGet(caminho) {
  const token = String(process.env.CLICKSIGN_ACCESS_TOKEN || "").trim();
  if (!token) throw new Error("Clicksign sem chave no servidor.");
  const r = await fetch("https://" + clickHost() + caminho, { headers: { Authorization: token, Accept: "application/vnd.api+json" } });
  const t = await r.text();
  let j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {}
  if (!r.ok) throw new Error("A Clicksign respondeu " + r.status + ".");
  return j;
}
/** Link temporário do PDF assinado do envelope (o 1º documento, ou o documentId guardado). */
async function linkAssinado(x) {
  let docId = x.documentId;
  if (!docId) {
    const l = await clickGet("/api/v3/envelopes/" + encodeURIComponent(x.envelopeId) + "/documents");
    docId = l && l.data && l.data[0] && l.data[0].id;
  }
  if (!docId) return "";
  const d = await clickGet("/api/v3/envelopes/" + encodeURIComponent(x.envelopeId) + "/documents/" + encodeURIComponent(docId));
  const dd = d && d.data;
  const files = (dd && dd.links && dd.links.files) || (dd && dd.attributes && dd.attributes.links && dd.attributes.links.files) || {};
  return String(files.signed || "");
}

/* ---------------- etapas ---------------- */
function marcar(x, etapa, por, obs) {
  x.etapa = etapa;
  x.hist = (Array.isArray(x.hist) ? x.hist : []).concat([{ em: new Date().toISOString(), etapa, por: por || "Integra", obs: obs ? String(obs).slice(0, 300) : undefined }]).slice(-30);
  return x;
}
async function gravar(db, row, campos) {
  const r = await db.from(TAB).update(Object.assign({ extra: row.extra }, campos || {})).eq("id", row.id);
  if (r.error) throw new Error(r.error.message);
}

/** Assinatura: Clicksign fechou → validar; recusou/cancelou → recusado; prazo passou → expirado. Devolve true se mudou. */
async function atualizarAssinatura(db, row, P, hoje, deps) {
  const x = row.extra || (row.extra = {});
  if (F.etapaDe(row) !== "assinatura") return false;
  let st = "";
  if (x.assinatura === "clicksign" && x.envelopeId) {
    try { st = await ((deps && deps.situacaoEnvelope) || require("./clicksign").situacaoEnvelope)(x.envelopeId); } catch (e) { st = ""; }
  }
  if (st === "closed") {
    x.assinadoEm = new Date().toISOString();
    x.prazoResolucao = addBusinessDaysIso(hoje, P.prazoResolucao);
    marcar(x, "validar", "Clicksign", "Termo assinado pelo cliente.");
    await gravar(db, row);
    return true;
  }
  if (st === "refused" || st === "canceled") {
    x.motivoRecusa = st === "refused" ? "o termo foi recusado na Clicksign." : "o envelope da Clicksign foi cancelado.";
    marcar(x, "recusado", "Clicksign", x.motivoRecusa);
    await gravar(db, row, { status: "baixado" });
    return true;
  }
  const prazo = F.prazoDe(row, P);
  if (prazo && prazo < hoje) {
    marcar(x, "expirado", "Integra", "Prazo de assinatura terminou em " + F.br(prazo) + ".");
    await gravar(db, row, { status: "baixado" });
    return true;
  }
  return false;
}

/** Lançar no Sienge: a troca já aparece nas parcelas? → finalizar. */
async function atualizarSienge(db, row, deps) {
  const x = row.extra || (row.extra = {});
  if (F.etapaDe(row) !== "sienge") return false;
  const lp = await ((deps && deps.lerParcelas) || C()._agenda.lerParcelas)(row.titulo);
  if (!F.trocaNoSienge((lp && lp.abertas) || [], x)) return false;
  x.siengeVistoEm = new Date().toISOString();
  marcar(x, "finalizar", "Integra", "Novo vencimento encontrado nas parcelas do Sienge.");
  await gravar(db, row);
  return true;
}

/* ---------------- cliente: contato e avisos ---------------- */
async function contatoCliente(db, x) {
  const r = await db.from("sienge_customers").select("id, name, email, cpf").eq("id", String(x.customerId || "")).limit(1);
  const c = (r.data && r.data[0]) || {};
  let email = String(c.email || "").trim().toLowerCase();
  try { if (c.id) email = (await C()._agenda.emailAtual([c])) || email; } catch (e) {}
  return { nome: c.name || "", email, cpf: String(c.cpf || "").replace(/\D/g, "") };
}
function htmlEmail(nome, titulo, linhas) {
  return `<div style="font-family:Arial,sans-serif;color:#0f172a;max-width:560px">
    <div style="background:#2b5d49;color:#fff;padding:16px 20px;border-radius:12px 12px 0 0"><b style="font-size:17px">Moura Leite Loteamentos</b><br><span style="font-size:13px;opacity:.85">Área do cliente</span></div>
    <div style="border:1px solid #d6e4dc;border-top:0;border-radius:0 0 12px 12px;padding:18px 20px;font-size:15px;line-height:1.5">
      <p style="margin:0 0 10px">Olá${nome ? ", " + esc(nome) : ""}!</p>
      <p style="margin:0 0 10px;font-weight:700">${esc(titulo)}</p>
      ${linhas.map((l) => `<p style="margin:0 0 10px">${l}</p>`).join("")}
      <p style="margin:16px 0"><a href="${URL_APP}" style="background:#2b5d49;color:#fff;text-decoration:none;padding:11px 18px;border-radius:10px;font-weight:700;display:inline-block">Abrir a Área do cliente</a></p>
    </div></div>`;
}
async function avisarCliente(db, row, titulo, linhas, pushCorpo, anexos, deps) {
  const x = row.extra || {};
  const k = await ((deps && deps.contatoCliente) || contatoCliente)(db, x);
  const out = { email: false, push: false };
  if (k.email && ((deps && deps.sendMail) || graphMailConfigured())) {
    try {
      await ((deps && deps.sendMail) || sendMail)({ to: k.email, subject: "Moura Leite · " + titulo, html: htmlEmail(primeiro(k.nome), titulo, linhas), attachments: anexos || [] });
      out.email = true;
    } catch (e) { console.warn("[solicitacoes-app] e-mail: " + e.message); }
  }
  if (k.cpf) {
    try { const p = await ((deps && deps.push) || require("../../lib/push")).enviar("cliente:" + k.cpf, { titulo, corpo: pushCorpo, url: "/cliente", tag: "venc-" + row.titulo }); out.push = !!(p && p.enviados); }
    catch (e) { console.warn("[solicitacoes-app] push: " + e.message); }
  }
  return out;
}

/** Finalizar: termo assinado → anexos da unidade no Sienge; concluído; cliente avisado. */
async function finalizar(db, row, quem, deps) {
  const x = row.extra || (row.extra = {});
  if (F.etapaDe(row) !== "finalizar") throw Object.assign(new Error("Este pedido ainda não está pronto para finalizar."), { http: 409 });
  let pdf = null;
  if (x.assinatura === "clicksign" && x.envelopeId) {
    const link = await ((deps && deps.linkAssinado) || linkAssinado)(x);
    if (!link) throw Object.assign(new Error("A Clicksign ainda não liberou o PDF assinado. Tente de novo em alguns minutos."), { http: 409 });
    const r = await ((deps && deps.fetch) || fetch)(link);
    if (!r.ok) throw Object.assign(new Error("Não foi possível baixar o PDF assinado da Clicksign."), { http: 502 });
    pdf = Buffer.from(await r.arrayBuffer());
  }
  const vs = (deps && deps.vistoria) || require("../../lib/vistoria-servidor");
  const est = ((await db.from("estoque_comercial").select("enterprise_id, name").eq("receivable_bill_id", String(row.titulo)).limit(3)).data) || [];
  const hoje = todayIsoSP();
  const dataDesc = hoje.slice(0, 4) + "." + hoje.slice(5, 7) + "." + hoje.slice(8, 10);
  if (pdf) {
    const e0 = est[0];
    const unitId = e0 ? await vs.acharUnidade(e0.enterprise_id, e0.name) : null;
    if (!unitId) throw Object.assign(new Error("Unidade do título " + row.titulo + " não encontrada no Sienge. Anexe o termo manualmente e tente de novo."), { http: 409 });
    const tag = String(x.tagSienge || "ALTERACAO VENCIMENTO");
    const nome = (String(e0.enterprise_id) + " " + String(e0.name || "").replace(/-/g, " ") + " - " + tag + " - " + hoje.split("-").reverse().join("-")).toUpperCase() + ".pdf";
    const form = new FormData();
    form.append("file", new Blob([pdf], { type: "application/pdf" }), nome);
    await vs._sienge("/units/" + unitId + "/attachments?description=" + encodeURIComponent(dataDesc + " - " + tag), { method: "POST", body: form });
    x.siengeAnexo = { unitId, nome, em: new Date().toISOString() };
  }
  x.finalizadoPor = quem;
  marcar(x, "concluido", quem, pdf ? "Termo assinado guardado no Sienge." : "Concluído sem termo da Clicksign (assinado fora do app).");
  await gravar(db, row, { status: "lancado", lancado_em: new Date().toISOString() });
  x.aviso = await avisarCliente(db, row, "Troca de vencimento concluída",
    ["A troca do vencimento do seu contrato nº " + esc(row.titulo) + " foi concluída. ✅",
      "A partir de <b>" + F.br(x.novo) + "</b>, suas parcelas vencem todo dia <b>" + esc(x.dia) + "</b>.",
      pdf ? "O termo assinado está anexo a este e-mail." : ""].filter(Boolean),
    "A partir de " + F.br(x.novo) + ", suas parcelas vencem todo dia " + x.dia + ".",
    pdf ? [{ name: "Termo de alteração de vencimento - título " + row.titulo + ".pdf", contentType: "application/pdf", contentBytes: pdf.toString("base64") }] : [], deps);
  await gravar(db, row);
  return row;
}

/* ---------------- lista ---------------- */
const CAMPOS = "id, tipo, status, cliente, titulo, unidade, arquivo, pdf_url, created_at, lancado_em, extra";
async function lerVencimentos(db, dias) {
  const desde = new Date(Date.now() - (dias || 120) * 864e5).toISOString();
  const r = await db.from(TAB).select(CAMPOS).eq("tipo", "vencimento").filter("extra->>origem", "eq", "area_cliente").gte("created_at", desde).order("created_at", { ascending: false }).limit(300);
  if (r.error) throw new Error(r.error.message);
  return r.data || [];
}
/** Confere assinaturas e Sienge dos pedidos em aberto (no máximo `max` de cada, em paralelo de 5). */
async function atualizarAbertos(db, rows, P, hoje, max, deps) {
  const out = { assinatura: 0, sienge: 0 };
  const lotes = async (L, fn) => { for (let i = 0; i < L.length; i += 5) await Promise.all(L.slice(i, i + 5).map((r) => fn(r).catch((e) => console.warn("[solicitacoes-app] " + r.id + ": " + e.message)))); };
  await lotes(rows.filter((r) => F.etapaDe(r) === "assinatura").slice(0, max), async (r) => { if (await atualizarAssinatura(db, r, P, hoje, deps)) out.assinatura++; });
  await lotes(rows.filter((r) => F.etapaDe(r) === "sienge").slice(0, max), async (r) => { if (await atualizarSienge(db, r, deps)) out.sienge++; });
  return out;
}
function itemVenc(r, P, hoje) {
  const x = r.extra || {};
  const etapa = F.etapaDe(r);
  const prazo = F.prazoDe(r, P);
  return {
    id: r.id, fonte: "venc", tipo: "vencimento", etapa, prazo, sit: F.ABERTAS.indexOf(etapa) >= 0 ? F.situacaoPrazo(prazo, hoje) : "",
    cliente: r.cliente || "", titulo: r.titulo || "", unidade: r.unidade || "", criado: r.created_at, concluido: r.lancado_em || "",
    dia: x.dia, original: x.original, novo: x.novo, assinatura: x.assinatura || "equipe", assinadoEm: x.assinadoEm || "",
    pdf: r.pdf_url || "", envelope: !!x.envelopeId, teste: !!x.clicksignTeste, erroClicksign: x.erroClicksign || "",
    motivo: x.motivoRecusa || "", hist: Array.isArray(x.hist) ? x.hist : [], siengeAnexo: x.siengeAnexo || null
  };
}
function itemPedido(p) {
  const etapa = p.status === "novo" ? "novo" : p.status === "em_atendimento" ? "em_atendimento" : p.status === "recusado" ? "recusado" : "concluido";
  return {
    id: p.id, fonte: "pedido", tipo: p.tipo, etapa, cliente: p.cliente || "", titulo: p.titulo || "", unidade: p.unidade || "",
    empreendimento: p.empreendimento || "", criado: p.criado_em, concluido: p.respondido_em || "", detalhe: p.detalhe || {},
    mensagem: p.mensagem || "", resposta: p.resposta || "", atendido_por: p.atendido_por || ""
  };
}
async function listar(db, deps) {
  const hoje = (deps && deps.hoje) || todayIsoSP();
  const P = await prazosModelo(db);
  const rows = await lerVencimentos(db, 120);
  const atual = await atualizarAbertos(db, rows, P, hoje, 20, deps);
  const desde = new Date(Date.now() - 120 * 864e5).toISOString();
  const pr = await db.from("cliente_pedidos").select("id, tipo, cliente, titulo, empreendimento, unidade, detalhe, mensagem, status, atendido_por, resposta, criado_em, respondido_em")
    .gte("criado_em", desde).order("criado_em", { ascending: false }).limit(300);
  if (pr.error) throw new Error(pr.error.message);
  return { hoje, prazos: P, atualizados: atual, itens: rows.map((r) => itemVenc(r, P, hoje)).concat((pr.data || []).map(itemPedido)) };
}

async function lerUm(db, id) {
  const r = await db.from(TAB).select(CAMPOS).eq("id", String(id || "")).eq("tipo", "vencimento").maybeSingle();
  if (r.error) throw new Error(r.error.message);
  if (!r.data || !r.data.extra || r.data.extra.origem !== "area_cliente") throw Object.assign(new Error("Pedido não encontrado."), { http: 404 });
  return r.data;
}

async function acao(db, corpo, quem, deps) {
  // Z126: documento do assistente validado pela equipe que vai pela Clicksign (etapa do fluxo ou Documentos padrões).
  if (corpo.acao === "doc-assinar") return ((deps && deps.docpadrao) || C()._docpadrao()).enviarDoPedido(corpo.id, quem);
  // 16/12/2026: troca de endereço, telefone ou e-mail pelo assistente: termo assinado → a equipe grava no Sienge.
  if (corpo.acao === "cadastro-gravar") {
    const r = await db.from("cliente_pedidos").select("*").eq("id", corpo.id).maybeSingle();
    const p = r && r.data;
    if (!p || !p.detalhe || !p.detalhe.fluxo) throw Object.assign(new Error("Pedido não encontrado."), { http: 404 });
    if (p.detalhe.etapa !== "assinado") throw Object.assign(new Error("Este pedido não está esperando a gravação no Sienge (etapa: " + p.detalhe.etapa + ")."), { http: 400 });
    p.detalhe = Object.assign({}, p.detalhe, { gravadoPor: quem });
    const o = await require("./cliente-cadastro-bot").gravar(p);
    const n = await db.from("cliente_pedidos").select("*").eq("id", p.id).maybeSingle();
    return Object.assign({ ok: !!o.gravado, erro: o.erro || "" }, { pedido: n && n.data });
  }
  // 23/12/2026: equipe encerra o pedido de cadastro ou reenvia o termo que falhou na Clicksign.
  if (corpo.acao === "cadastro-cancelar") return require("./cliente-cadastro-bot").equipeCancelar(corpo.id, corpo.motivo, quem);
  if (corpo.acao === "cadastro-reenviar") return require("./cliente-cadastro-bot").equipeReenviar(corpo.id, quem);
  const a = String(corpo.acao || "");
  const hoje = (deps && deps.hoje) || todayIsoSP();
  if (a === "pedido") {
    const st = String(corpo.status || "");
    if (["em_atendimento", "concluido", "recusado"].indexOf(st) < 0) throw Object.assign(new Error("Situação inválida."), { http: 400 });
    const resp = String(corpo.resposta || "").trim().slice(0, 1500);
    if (st !== "em_atendimento" && resp.length < 3) throw Object.assign(new Error("Escreva a resposta para o cliente."), { http: 400 });
    const campos = st === "em_atendimento" ? { status: st, atendido_por: quem } : { status: st, resposta: resp, atendido_por: quem, respondido_em: new Date().toISOString() };
    const r = await db.from("cliente_pedidos").update(campos).eq("id", String(corpo.id || ""));
    if (r.error) throw new Error(r.error.message);
    return { ok: true };
  }
  const row = await lerUm(db, corpo.id);
  const x = row.extra || (row.extra = {});
  const etapa = F.etapaDe(row);
  const P = await prazosModelo(db);
  if (a === "assinado") { // termo assinado fora da Clicksign (enviado pela equipe)
    if (etapa !== "assinatura" || x.assinatura === "clicksign") throw Object.assign(new Error("Use esta opção só para termo assinado fora da Clicksign."), { http: 409 });
    x.assinadoEm = new Date().toISOString();
    x.prazoResolucao = addBusinessDaysIso(hoje, P.prazoResolucao);
    marcar(x, "validar", quem, "Termo assinado fora da Clicksign.");
    await gravar(db, row);
  } else if (a === "validar") {
    if (etapa !== "validar") throw Object.assign(new Error("Este pedido não está em validação."), { http: 409 });
    marcar(x, "sienge", quem, corpo.obs);
    await gravar(db, row);
    await atualizarSienge(db, row, deps).catch(() => false);
  } else if (a === "recusar") {
    const motivo = String(corpo.motivo || "").trim().slice(0, 300);
    if (F.ABERTAS.indexOf(etapa) < 0) throw Object.assign(new Error("Este pedido já está encerrado."), { http: 409 });
    if (motivo.length < 5) throw Object.assign(new Error("Escreva o motivo para o cliente (pelo menos 5 letras)."), { http: 400 });
    x.motivoRecusa = motivo;
    marcar(x, "recusado", quem, motivo);
    await gravar(db, row, { status: "baixado" });
    x.aviso = await avisarCliente(db, row, "Troca de vencimento não aprovada", ["O pedido de troca de vencimento do contrato nº " + esc(row.titulo) + " não foi aprovado.", "Motivo: " + esc(motivo), "Se tiver dúvidas, fale com a nossa central pelo app."], "Pedido não aprovado: " + motivo, [], deps);
    await gravar(db, row);
  } else if (a === "conferir") {
    if (etapa === "assinatura") await atualizarAssinatura(db, row, P, hoje, deps);
    else if (etapa === "sienge") {
      if (!(await atualizarSienge(db, row, deps))) return { ok: true, mudou: false, item: itemVenc(row, P, hoje), aviso: "O novo vencimento ainda não aparece nas parcelas do Sienge." };
    }
  } else if (a === "finalizar") {
    await finalizar(db, row, quem, deps);
  } else if (a === "termo-assinado") {
    if (!x.envelopeId || !x.assinadoEm) throw Object.assign(new Error("Termo ainda não assinado."), { http: 409 });
    return { ok: true, url: await linkAssinado(x) };
  } else throw Object.assign(new Error("Ação desconhecida."), { http: 400 });
  return { ok: true, item: itemVenc(row, P, hoje) };
}

/** Rotina (cron): confere todos os pedidos em aberto. */
async function rotina(deps) {
  const db = (deps && deps.db) || supabaseAdmin();
  const hoje = (deps && deps.hoje) || todayIsoSP();
  const P = await prazosModelo(db);
  const rows = (await lerVencimentos(db, 60)).filter((r) => F.ABERTAS.indexOf(F.etapaDe(r)) >= 0);
  return Object.assign({ abertos: rows.length }, await atualizarAbertos(db, rows, P, hoje, 60, deps));
}

function cronAutorizado(req) {
  const segredo = process.env.CRON_SECRET || process.env.WARMUP_SECRET || "";
  return !!segredo && String((req.headers && req.headers.authorization) || "") === "Bearer " + segredo;
}

async function handler(req, res) {
  const db = supabaseAdmin();
  if (/solicitacoes-app-rotina/.test(String(req.url || ""))) {
    if (!cronAutorizado(req)) return responder(res, 401, { error: "Rotina não autorizada." });
    try { return responder(res, 200, { ok: true, resumo: await rotina() }); }
    catch (e) { console.error("[solicitacoes-app] rotina: " + e.message); return responder(res, 502, { error: "Falha na rotina." }); }
  }
  const email = String(req.integraEmail || "").toLowerCase().trim();
  if (!email) return responder(res, 401, { error: "Faça login no Integra." });
  try {
    const q = await quemPode(email, db);
    if (!q.pode) return responder(res, 403, { error: "Seu perfil não tem acesso às Solicitações pelo app." });
    if (String(req.method || "GET").toUpperCase() === "GET") return responder(res, 200, await listar(db));
    const corpo = await lerCorpo(req);
    if (corpo.acao === "listar") return responder(res, 200, await listar(db));
    return responder(res, 200, await acao(db, corpo, q.nome || email));
  } catch (e) {
    const st = e.http || 502;
    if (st >= 500) console.error("[solicitacoes-app] " + (e.message || e));
    return responder(res, st, { error: st >= 500 ? "Não foi possível concluir agora: " + String(e.message || e).slice(0, 200) : e.message });
  }
}

module.exports = handler;
module.exports.rotina = rotina;
module.exports.atualizarAssinatura = atualizarAssinatura;
module.exports.prazosModelo = prazosModelo;
module.exports._teste = { listar, acao, finalizar, atualizarAssinatura, atualizarSienge, itemVenc, quemPode };
