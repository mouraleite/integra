"use strict";
/* 14/12/2026 (Z128): troca de e-mail, telefone ou endereço pelo app, com prova de quem pediu.
   1) pedir(): o pedido vai para cliente_pedidos (tipo "atendimento", detalhe.fluxo "cadastro", sem migração) e o cliente
      recebe no e-mail cadastrado HOJE um link de confirmação (só o hash do token fica no banco; vale 30 min).
   2) handler (rota pública cliente-confirmar): o clique grava o aceite (data, IP, navegador), gera o termo de solicitação
      de alteração cadastral e manda pela Clicksign para o mesmo e-mail validado.
   3) concluir() (chamado por lib/clicksign-acompanha quando o termo é assinado): anexa o termo assinado no cadastro do
      cliente no Sienge e grava a alteração pela API. Se o Sienge recusar, o pedido volta para a equipe (status novo).
   Os dados antigos ficam no pedido (Integra); o app lê só o cadastro atual do Sienge. */
const crypto = require("crypto");
const { supabaseAdmin } = require("../../lib/supabase-admin");

const BASE = "https://integra-mouraleite.vercel.app";
const VALIDADE_MS = 30 * 60000;
const NOMES = { email: "e-mail", telefones: "telefone", endereco: "endereço" };
const sha = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const D = () => require("./cliente")._cadastro;
const mascDoc = (c) => { const d = String(c || "").replace(/\D/g, ""); return d.length === 11 ? "***." + d.slice(3, 6) + "." + d.slice(6, 9) + "-**" : d ? "***" + d.slice(-4) : ""; };

function soBloco(c, bloco) { return c ? (bloco === "email" ? { email: c.email } : bloco === "telefones" ? { telefones: c.telefones } : { endereco: c.endereco }) : null; }
function emailHtml(titulo, linhas, botao) {
  return `<div style="font-family:Arial,sans-serif;font-size:15px;color:#0f172a;max-width:560px">
    <div style="background:#105436;color:#fff;padding:16px 20px;border-radius:10px 10px 0 0;font-size:18px;font-weight:700">${esc(titulo)}</div>
    <div style="border:1px solid #e2e8f0;border-top:0;padding:18px 20px;border-radius:0 0 10px 10px">${linhas.join("")}
    ${botao ? `<p style="margin:22px 0"><a href="${botao.url}" style="background:#105436;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:700">${esc(botao.txt)}</a></p>` : ""}
    <p style="color:#64748b;font-size:13px">Moura Leite Loteamentos · Área do cliente</p></div></div>`;
}

async function pedir(s, bloco, novo, anexo, ip) {
  const d = D();
  const id = String(s.customer_ids[0] || "");
  const email = await d.emailAtual(await d.clientesDoCpf(s.cpf));
  if (!email || !d.graphMailConfigured()) return null; // sem e-mail cadastrado: segue o atendimento humano
  let antes = null;
  try { antes = soBloco(d.lerCadastro(await d.siengeGet("/customers/" + encodeURIComponent(id))), bloco); } catch (e) { /* sem o antes */ }
  const token = crypto.randomBytes(24).toString("base64url");
  const det = { fluxo: "cadastro", etapa: "confirmar", bloco, antes, depois: novo, emailAtual: email, tokenHash: sha(token), expira: Date.now() + VALIDADE_MS,
    anexo: anexo ? { ok: !!anexo.ok, nome: anexo.nome || "", guardado: anexo.guardado || "" } : null };
  const msg = "Alteração cadastral (" + NOMES[bloco] + ") pedida pelo cliente no app.\nAntes: " + d.textoCadastro(bloco, antes) + "\nDepois: " + d.textoCadastro(bloco, novo)
    + "\nEtapas: confirmação no e-mail atual → termo pela Clicksign → gravação automática no Sienge.";
  const ins = await supabaseAdmin().from("cliente_pedidos").insert({ tipo: "atendimento", status: "em_atendimento", cpf: s.cpf, customer_id: id, cliente: s.nome || "",
    titulo: "", empreendimento: "", unidade: "", detalhe: det, mensagem: msg.slice(0, 1000) }).select("id").single();
  if (ins.error) throw ins.error;
  const link = BASE + "/api/cliente-confirmar?p=" + encodeURIComponent(ins.data.id) + "&t=" + token;
  await d.sendMail({ to: email, subject: "Confirme a alteração do seu " + NOMES[bloco], html: emailHtml("Você pediu para alterar seu " + NOMES[bloco], [
    `<p>Olá, ${esc(String(s.nome || "").split(" ")[0])}! Recebemos no app da Moura Leite um pedido para alterar o <b>${esc(NOMES[bloco])}</b> do seu cadastro.</p>`,
    `<p><b>Novo ${esc(NOMES[bloco])}:</b> ${esc(d.textoCadastro(bloco, novo))}</p>`,
    `<p>Se foi você, toque no botão abaixo. Depois enviamos o termo da alteração para você assinar pelo celular. O link vale por 30 minutos.</p>`,
    `<p style="color:#b91c1c">Não foi você? Não toque no botão e responda para ${esc(d.EMAIL_RELACIONAMENTO)}.</p>`
  ], { url: link, txt: "Sim, fui eu" }) });
  await d.registrar(s.cpf, "cadastro_pedido", null, { bloco, pedido: ins.data.id }, ip, s);
  return { ok: true, confirmarEmail: true, email: d.mascararEmail(email), pedido: ins.data.id };
}

function termo(p, aceite) {
  const det = p.detalhe || {}, d = D();
  const hoje = new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const quando = new Date(aceite.em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  return "Eu, " + String(p.cliente || "").toUpperCase() + ", CPF/CNPJ " + mascDoc(p.cpf) + ", cliente da Moura Leite Loteamentos (código " + p.customer_id + "), solicito a alteração do meu "
    + NOMES[det.bloco] + " de cadastro, conforme abaixo:\n\nDado atual: " + d.textoCadastro(det.bloco, det.antes) + "\nNovo dado: " + d.textoCadastro(det.bloco, det.depois)
    + "\n\nO pedido foi feito por mim na Área do cliente (app) e confirmado pelo link enviado ao meu e-mail cadastrado (" + d.mascararEmail(det.emailAtual) + ") em " + quando + ".\n\n"
    + "Declaro que as informações são verdadeiras e autorizo a Moura Leite a atualizar o meu cadastro e a usar os novos dados para comunicações sobre os meus contratos.\n\n" + hoje + ".";
}

async function aplicarLink(pid, token, ip, ua) {
  const db = supabaseAdmin();
  const r = await db.from("cliente_pedidos").select("*").eq("id", pid).maybeSingle();
  const p = r && r.data;
  const det = (p && p.detalhe) || {};
  if (!p || det.fluxo !== "cadastro" || !det.tokenHash) return { http: 404, msg: "Pedido não encontrado." };
  const h = sha(token);
  if (h.length !== det.tokenHash.length || !crypto.timingSafeEqual(Buffer.from(h), Buffer.from(det.tokenHash))) return { http: 400, msg: "Link inválido." };
  if (det.etapa !== "confirmar") return { http: 200, ja: true, msg: "Este pedido já foi confirmado. O termo foi enviado para o seu e-mail." };
  if (Date.now() > Number(det.expira || 0)) return { http: 400, msg: "O link venceu (vale 30 minutos). Faça o pedido de novo no app." };
  const aceite = { em: new Date().toISOString(), ip: String(ip || "").slice(0, 60), navegador: String(ua || "").slice(0, 200) };
  const novoDet = Object.assign({}, det, { aceite, etapa: "assinatura" });
  let envio = null, erroEnvio = "";
  try {
    const pdf = require("../../lib/pdf-texto").pdfTexto({ titulo: "TERMO DE SOLICITAÇÃO DE ALTERAÇÃO CADASTRAL", corpo: termo(p, aceite) });
    const arquivo = "Alteracao-cadastral-" + p.customer_id + "-" + aceite.em.slice(0, 10) + ".pdf";
    const caminho = "cliente-cadastro/" + p.id + ".pdf";
    await db.storage.from("arquivos").upload(caminho, Buffer.from(pdf), { contentType: "application/pdf", upsert: true });
    envio = await require("./clicksign").enviarEnvelope({ nome: "Alteração cadastral · " + p.cliente, filename: arquivo, base64: Buffer.from(pdf).toString("base64"),
      assinantes: [{ papel: "Cliente", etapa: 1, nome: p.cliente, email: det.emailAtual, cpf: p.cpf, prazoDias: 5 }], prazoDias: 7, lembrete: 2,
      mensagem: "Olá! Este é o termo da alteração do seu cadastro que você pediu no app da Moura Leite. É só assinar pelo celular." });
    const u = await db.storage.from("arquivos").createSignedUrl(caminho, 180 * 86400);
    await db.from("relacionamento_docs_assinatura").insert({ id: "cad-" + p.id, tipo: "cadastro", tipo_label: "Alteração cadastral", status: "aguardando", cliente: p.cliente, titulo: "", unidade: "",
      arquivo, pdf_url: (u && u.data && u.data.signedUrl) || "", user_id: "area-cliente", user_name: "Área do cliente", user_email: "", created_at: aceite.em,
      extra: { origem: "area_cliente", pedidoId: p.id, customerId: String(p.customer_id), clicksign: { envelopeId: envio.envelopeId, documentId: envio.documentId, host: envio.host, teste: envio.teste,
        assinantes: envio.assinantes, prazo: envio.prazo, enviadoEm: aceite.em, por: "", tagSienge: "ALTERACAO CADASTRAL", salvarUnidade: false,
        cadastro: { pedidoId: p.id, customerId: String(p.customer_id), cpf: p.cpf, bloco: det.bloco, depois: det.depois, email: det.emailAtual } } } });
    novoDet.envelopeId = envio.envelopeId;
  } catch (e) {
    erroEnvio = String((e && e.message) || e).slice(0, 200);
    console.warn("[cliente-cadastro] termo/Clicksign: " + erroEnvio);
    novoDet.etapa = "erro_envio"; novoDet.erro = erroEnvio;
  }
  await db.from("cliente_pedidos").update({ detalhe: novoDet, status: erroEnvio ? "novo" : "em_atendimento", atualizado_em: new Date().toISOString() }).eq("id", p.id);
  return { http: 200, msg: erroEnvio ? "Recebemos a sua confirmação. Nossa equipe vai enviar o termo para você assinar." : "Pronto! Enviamos o termo para " + D().mascararEmail(det.emailAtual) + ". Assine pelo celular para concluir a alteração." };
}

function pagina(o) {
  const ok = o.http === 200;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Moura Leite</title></head>
  <body style="margin:0;font-family:Arial,sans-serif;background:#f4f7f5;color:#0f172a"><div style="background:#105436;color:#fff;padding:22px;font-size:20px;font-weight:700">Moura Leite · Área do cliente</div>
  <div style="max-width:520px;margin:28px auto;background:#fff;border-radius:14px;padding:26px;border:1px solid #e2e8f0;text-align:center">
  <div style="font-size:46px">${ok ? "✅" : "⚠️"}</div><p style="font-size:18px;line-height:1.5">${esc(o.msg)}</p>
  <p><a href="${BASE}/vistoria-app/cliente.html" style="color:#105436;font-weight:700">Abrir o app</a></p></div></body></html>`;
}

async function handler(req, res) {
  const u = new URL(req.url, "http://x");
  const pid = String(u.searchParams.get("p") || "").slice(0, 60), t = String(u.searchParams.get("t") || "").slice(0, 80);
  let o;
  try { o = pid && t ? await aplicarLink(pid, t, (req.headers["x-forwarded-for"] || "").split(",")[0].trim(), req.headers["user-agent"]) : { http: 400, msg: "Link inválido." }; }
  catch (e) { console.warn("[cliente-cadastro] link: " + ((e && e.message) || e)); o = { http: 500, msg: "Não foi possível confirmar agora. Tente de novo em instantes." }; }
  res.statusCode = o.http;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(pagina(o));
}

/* Termo assinado: anexa no cliente no Sienge e grava a alteração. Devolve o que gravar em clicksign.cadastro. */
async function concluir(row, cs, o) {
  o = o || {};
  // 16/12/2026: fluxos do assistente (endereço, telefone, e-mail) têm etapas e gravação próprias.
  if (cs.cadastro && cs.cadastro.fluxo) return require("./cliente-cadastro-bot").assinado(row, cs, o);
  const c = cs.cadastro, d = D(), db = supabaseAdmin();
  const res = { aplicadoEm: new Date().toISOString() };
  try {
    const url = await (o.linkAssinado || ((x) => require("./clicksign").linkDocumento(x.envelopeId, x.documentId, "signed")))(cs);
    if (url) {
      const buf = Buffer.from(await (await (o.fetch || fetch)(url)).arrayBuffer());
      const a = await d.anexarNoCliente(c.customerId, { buf, ext: "pdf", mime: "application/pdf" }, "ALTERAÇÃO CADASTRAL", "TERMO ASSINADO PELO CLIENTE (CLICKSIGN)");
      res.anexo = a.ok ? a.nome : "erro: " + a.motivo;
    }
  } catch (e) { res.anexo = "erro: " + String((e && e.message) || e).slice(0, 160); }
  let erro = "";
  try {
    const [metodo, caminho] = d.CADASTRO_SIENGE[c.bloco](c.customerId);
    await d.siengeEscrever(metodo, caminho, d.corpoSienge(c.bloco, c.depois));
    if (c.bloco === "email") await db.from("sienge_customers").update({ email: c.depois.email, atualizado_em: new Date().toISOString() }).eq("id", String(c.customerId));
  } catch (e) { erro = String((e && e.message) || e).slice(0, 200); console.warn("[cliente-cadastro] Sienge: " + erro); }
  res.gravado = !erro; if (erro) res.erro = erro;
  try {
    const r = await db.from("cliente_pedidos").select("detalhe, mensagem").eq("id", c.pedidoId).maybeSingle();
    const det = Object.assign({}, (r.data && r.data.detalhe) || {}, { etapa: erro ? "sienge_erro" : "concluido", assinadoEm: res.aplicadoEm, anexoSienge: res.anexo || "", erroSienge: erro || undefined });
    await db.from("cliente_pedidos").update({ detalhe: det, status: erro ? "novo" : "concluido", atualizado_em: res.aplicadoEm,
      mensagem: String((r.data && r.data.mensagem) || "").slice(0, 700) + (erro ? "\nTermo assinado, mas o Sienge recusou a gravação (" + erro + "): lançar à mão." : "\nTermo assinado e cadastro atualizado no Sienge.") }).eq("id", c.pedidoId);
  } catch (e) { /* o registro do pedido é extra */ }
  if (!erro) {
    try { await d.sendMail({ to: c.email, subject: "Seu cadastro foi atualizado", html: emailHtml("Seu cadastro foi atualizado", [`<p>A alteração do seu ${esc(NOMES[c.bloco])} foi concluída. Obrigado!</p>`]) }); } catch (e) {}
    try { await require("../../lib/push").enviar("cliente:" + c.cpf, { titulo: "Cadastro atualizado", corpo: "A alteração do seu " + NOMES[c.bloco] + " foi concluída.", url: "/vistoria-app/cliente.html" }); } catch (e) {}
  }
  return res;
}

module.exports = handler;
module.exports.pedir = pedir;
module.exports.concluir = concluir;
module.exports._teste = { termo, aplicarLink, pagina, sha };
