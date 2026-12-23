"use strict";
/* 16/12/2026: troca de endereço, telefone e e-mail conduzida pelo assistente do app.
   O assistente (cliente-ia.js, ferramenta cadastro_trocar) mostra o cartão do fluxo; o cartão chama as ações abaixo
   pela rota /api/cliente (sessão do cliente). Regras puras em lib/cadastro-fluxo-core.js; prazos em
   Configurações gerais do app › Dados cadastrais (cliente-config.js, grupo "cadastro").

   Endereço: comprovante (o Claude lê a data de emissão e o titular; até N dias; titular = cliente ou cônjuge, principal
     ou secundário; sem comprovante em nome dele, registra o parentesco) → aviso dos Correios e confirmação de e-mail e
     telefone → termo + comprovante pela Clicksign (48 h) → assinado → anexos e gravação no Sienge → aviso.
   Telefone: código no e-mail cadastrado (o SMS entra quando houver serviço contratado) → termo (48 h) → assinado →
     anexos (termo + conversa) e gravação → aviso.
   E-mail: e-mail de teste com código no endereço novo → link de autorização no e-mail atual → termo no novo
     (48 h no total) → assinado → anexos (termo + conversa + atestado do teste) e gravação → aviso.

   Gravação no Sienge: só com CLIENTE_CADASTRO_SIENGE=1. Desligado, o pedido fica "assinado" e a equipe grava com um
   clique em Pedidos do app (acao cadastro-gravar, rota solicitacoes-app). */
const crypto = require("crypto");
const { supabaseAdmin } = require("../../lib/supabase-admin");
const F = require("../../lib/cadastro-fluxo-core");

const BASE = "https://integra-mouraleite.vercel.app";
const TAB = "cliente_pedidos";
const sha = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const D = () => require("./cliente")._cadastro;
const cfg = () => require("./cliente-config").lerConfig();
const erro = (m, http) => Object.assign(new Error(m), { http: http || 400 });
const ABERTAS = ["pedido", "comprovante", "canais", "codigo", "teste", "ciencia", "assinatura", "assinado", "sienge"];
const gravaDireto = () => process.env.CLIENTE_CADASTRO_SIENGE === "1";
const mascDoc = (c) => { const d = String(c || "").replace(/\D/g, ""); return d.length === 11 ? "***." + d.slice(3, 6) + "." + d.slice(6, 9) + "-**" : d ? "***" + d.slice(-4) : ""; };

/* ---------- e-mail ---------- */
function emailHtml(titulo, linhas, botao) {
  return `<div style="font-family:Arial,sans-serif;font-size:15px;color:#0f172a;max-width:560px">
    <div style="background:#105436;color:#fff;padding:16px 20px;border-radius:10px 10px 0 0;font-size:18px;font-weight:700">${esc(titulo)}</div>
    <div style="border:1px solid #e2e8f0;border-top:0;padding:18px 20px;border-radius:0 0 10px 10px">${linhas.join("")}
    ${botao ? `<p style="margin:22px 0"><a href="${botao.url}" style="background:#105436;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:700">${esc(botao.txt)}</a></p>` : ""}
    <p style="color:#64748b;font-size:13px">Moura Leite Loteamentos · Central de relacionamento</p></div></div>`;
}
/** Envia pelo relacionamento@ (Configurações); se a caixa ainda não estiver liberada na Vercel, usa a padrão. */
async function enviar(para, assunto, html, extra) {
  const C = await cfg(), d = D();
  const msg = Object.assign({ to: para, subject: assunto, html }, extra || {});
  try { return await d.sendMail(Object.assign({ from: C.cadastro.remetente }, msg)); }
  catch (e) { if (e && e.status === 403) return d.sendMail(msg); throw e; }
}
async function push(cpf, titulo, corpo) {
  try { await require("../../lib/push").enviar("cliente:" + cpf, { titulo, corpo, url: "/cliente", tag: "cadastro" }); } catch (e) { /* aviso é extra */ }
}

/* ---------- CPF de teste (23/12/2026) ----------
   CPFs em CLIENTE_TESTE_CPFS: tudo que iria para o e-mail do cliente vai para o "E-mail de teste" das Configurações do app,
   e nada é gravado nem anexado no Sienge. Sem e-mail de teste configurado, o CPF de teste não troca cadastro. */
const ehTeste = (cpf) => { const f = D().cpfDeTeste; return typeof f === "function" && f(String(cpf || "")); };
async function emailTesteDe(cpf) { if (!ehTeste(cpf)) return null; const C = await cfg(); return String((C.cadastro && C.cadastro.emailTeste) || ""); }
/** E-mail do cliente para o fluxo: o de teste para CPF de teste; senão o cadastrado no Sienge. */
async function emailDoCliente(cpf) {
  const t = await emailTesteDe(cpf);
  if (t !== null) return t;
  return D().emailAtual(await D().clientesDoCpf(cpf));
}

/* ---------- pedido ---------- */
async function lerPedido(s, id) {
  const r = await supabaseAdmin().from(TAB).select("*").eq("id", String(id || "")).eq("cpf", s.cpf).maybeSingle();
  const p = r && r.data;
  if (!p || !F.FLUXOS.includes((p.detalhe || {}).fluxo)) throw erro("Pedido não encontrado.", 404);
  return p;
}
async function gravarPedido(p, det, status, extra) {
  const upd = Object.assign({ detalhe: det, atualizado_em: new Date().toISOString() }, status ? { status } : {}, extra || {});
  const r = await supabaseAdmin().from(TAB).update(upd).eq("id", p.id);
  if (r.error) throw r.error;
  return Object.assign({}, p, upd);
}
/** Últimas mensagens da conversa (o app manda junto), para anexar no Sienge. */
function conversa(L) {
  return (Array.isArray(L) ? L : []).slice(-40).map((m) => ({ p: m && m.papel === "user" ? "Cliente" : "Assistente", t: String((m && m.texto) || "").replace(/\s+/g, " ").slice(0, 600) })).filter((m) => m.t);
}
async function abertoDoFluxo(cpf, fluxo) {
  const r = await supabaseAdmin().from(TAB).select("id, detalhe, criado_em").eq("cpf", cpf).eq("tipo", "atendimento").in("status", ["novo", "em_atendimento"]).order("criado_em", { ascending: false }).limit(30);
  return ((r && r.data) || []).find((x) => (x.detalhe || {}).fluxo === fluxo && ABERTAS.includes((x.detalhe || {}).etapa)) || null;
}
async function ultimaTroca(cpf, fluxo) {
  const r = await supabaseAdmin().from(TAB).select("detalhe, atualizado_em").eq("cpf", cpf).eq("tipo", "atendimento").eq("status", "concluido").order("atualizado_em", { ascending: false }).limit(30);
  const x = ((r && r.data) || []).find((y) => (y.detalhe || {}).fluxo === fluxo);
  return x ? x.atualizado_em : null;
}

/** Nomes de quem está nos contratos (titulares principais e secundários) e dos cônjuges; e as unidades. */
async function partesDoCliente(s) {
  const d = D(), nomes = new Set([String(s.nome || "").trim()]), unidades = new Map(), ids = new Set();
  for (const cid of (s.customer_ids || []).slice(0, 3)) {
    try {
      const j = await d.siengeGet("/sales-contracts?customerId=" + encodeURIComponent(cid) + "&limit=100");
      ((j && j.results) || []).forEach((v) => {
        (v.salesContractCustomers || []).forEach((c) => { if (c.name) nomes.add(String(c.name).trim()); if (c.id) ids.add(String(c.id)); });
        (v.salesContractUnits || []).forEach((u) => { if (u.id) unidades.set(String(u.id), { id: u.id, nome: u.name || "", cc: v.enterpriseId }); });
      });
    } catch (e) { /* sem contrato de venda */ }
    ids.add(String(cid));
  }
  for (const id of [...ids].slice(0, 6)) {
    try {
      const c = await d.siengeGet("/customers/" + encodeURIComponent(id));
      if (c && c.name) nomes.add(String(c.name).trim());
      const conj = c && (c.spouse || (Array.isArray(c.spouses) && c.spouses[0]));
      if (conj && conj.name) nomes.add(String(conj.name).trim());
    } catch (e) { /* segue */ }
  }
  return { nomes: [...nomes].filter(Boolean), unidades: [...unidades.values()] };
}

/* ---------- início ---------- */
async function iniciar(s, corpo, ip) {
  const fluxo = String(corpo.fluxo || "");
  if (!F.FLUXOS.includes(fluxo)) throw erro("Escolha o que quer trocar.");
  if ((await emailTesteDe(s.cpf)) === "") return { ok: false, motivo: "teste_sem_email", texto: "CPF de teste: configure o E-mail de teste em Configurações do app › Dados cadastrais antes de testar a troca." };
  const C = await cfg(), d = D();
  const aberto = await abertoDoFluxo(s.cpf, fluxo);
  if (aberto) return { ok: true, pedido: aberto.id, etapa: aberto.detalhe.etapa, continuar: true };
  const pode = F.podePedir(fluxo, { ultimaTroca: await ultimaTroca(s.cpf, fluxo) }, C);
  if (!pode.pode) return { ok: false, motivo: pode.motivo };
  const id = String(s.customer_ids[0] || "");
  let antes = null;
  try { const c = d.lerCadastro(await d.siengeGet("/customers/" + encodeURIComponent(id))); antes = fluxo === "email" ? { email: c.email } : fluxo === "telefone" ? { telefones: c.telefones } : { endereco: c.endereco }; } catch (e) { /* sem o antes */ }
  const det = F.avancar(Object.assign({ fluxo, bloco: F.BLOCO[fluxo], antes, conversa: conversa(corpo.conversa) }, ehTeste(s.cpf) ? { cpfDeTeste: true } : {}), "pedido", "Pedido feito no assistente do app.");
  const ins = await supabaseAdmin().from(TAB).insert({ tipo: "atendimento", status: "em_atendimento", cpf: s.cpf, customer_id: id, cliente: s.nome || "", titulo: "", empreendimento: "", unidade: "",
    detalhe: det, mensagem: F.NOME_FLUXO[fluxo] + " pedida pelo cliente no assistente do app. Acompanhe as etapas no histórico." }).select("id").single();
  if (ins.error) throw ins.error;
  await d.registrar(s.cpf, "cadastro_" + fluxo, null, { pedido: ins.data.id }, ip, s);
  const atual = fluxo === "email" ? F.mascararEmail(antes && antes.email) : fluxo === "telefone" ? ((antes && antes.telefones) || []).map(F.mascararTelefone).join(", ") : F.mascararEndereco(antes && antes.endereco);
  return { ok: true, pedido: ins.data.id, etapa: "pedido", atual, comprovanteMaxDias: C.cadastro.comprovanteMaxDias };
}

/* ---------- endereço ---------- */
const SCHEMA_COMP = { type: "object", additionalProperties: false, required: ["legivel", "eh_comprovante", "emissao", "titular", "endereco"], properties: {
  legivel: { type: "boolean" }, eh_comprovante: { type: "boolean", description: "É conta de consumo, fatura, extrato ou documento oficial com endereço?" },
  emissao: { type: "string", description: "Data de emissão AAAA-MM-DD (se só houver vencimento ou mês de referência, use a data de emissão ou leitura; vazio se não houver)" },
  titular: { type: "string", description: "Nome completo do titular, como está no documento" },
  endereco: { type: "string", description: "Endereço que aparece no documento, em uma linha" } } };
async function lerComprovanteIA(arq) {
  const Anthropic = require("@anthropic-ai/sdk");
  const A = Anthropic.default || Anthropic;
  const api = new A({ maxRetries: 1, timeout: 40000 });
  const mp = (await require("../../lib/claude-modelos").para("comprovante")).p;
  const bloco = arq.mime === "application/pdf"
    ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: arq.buf.toString("base64") } }
    : { type: "image", source: { type: "base64", media_type: arq.mime, data: arq.buf.toString("base64") } };
  const r = await api.beta.messages.create(Object.assign({}, mp, { max_tokens: 800, output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA_COMP } },
    system: "Você lê comprovantes de endereço enviados por clientes de uma loteadora. Extraia só o que está escrito no documento; não invente. Datas no formato AAAA-MM-DD.",
    messages: [{ role: "user", content: [bloco, { type: "text", text: "Leia este comprovante de endereço." }] }] }));
  if (r.stop_reason === "refusal") return { legivel: false };
  try { return JSON.parse((r.content || []).filter((b) => b.type === "text").map((b) => b.text).join("")); } catch (e) { return { legivel: false }; }
}
function arquivo(c) {
  const m = /^data:([^;,]+)[;,]/.exec(String((c && c.base64) || ""));
  const mime = String((c && c.tipo) || (m && m[1]) || "").toLowerCase();
  const buf = Buffer.from(String((c && c.base64) || "").replace(/^data:[^,]*,/, ""), "base64");
  if (!buf.length) throw erro("Envie a foto ou o PDF do comprovante.");
  if (buf.length > 4.5 * 1024 * 1024) throw erro("O arquivo passou de 4,5 MB. Tire uma foto menor ou envie o PDF.");
  if (mime === "application/pdf" || (buf[0] === 0x25 && buf[1] === 0x50)) return { buf, mime: "application/pdf", ext: "pdf" };
  if (buf[0] === 0xff && buf[1] === 0xd8) return { buf, mime: "image/jpeg", ext: "jpg" };
  throw erro("Envie o comprovante em foto (JPG) ou PDF.");
}
async function enderecoComprovante(s, corpo) {
  const p = await lerPedido(s, corpo.pedido);
  let det = p.detalhe;
  if (det.fluxo !== "endereco" || !["pedido", "comprovante"].includes(det.etapa)) throw erro("Este pedido não está esperando o comprovante.");
  const novo = require("./cliente")._validarCadastro("endereco", { endereco: corpo.endereco });
  const arq = arquivo(corpo.arquivo);
  // O PDF vai junto do termo: se não abrir (protegido por senha ou danificado), pede a foto.
  if (arq.mime === "application/pdf") {
    try { await require("pdf-lib").PDFDocument.load(arq.buf); }
    catch (e) { return { ok: false, motivo: "pdf", texto: "Não consegui abrir esse PDF (ele pode estar protegido por senha). Tire uma foto do comprovante ou envie outro PDF." }; }
  }
  const C = await cfg();
  const parentesco = String(corpo.parentesco || "").trim().slice(0, 80);
  const leitura = await lerComprovanteIA(arq).catch((e) => { console.warn("[cadastro-bot] leitura do comprovante: " + e.message); return null; });
  if (!leitura) return { ok: false, motivo: "leitura", texto: "Não consegui ler o comprovante agora. Tente de novo em instantes." };
  if (leitura.eh_comprovante === false) return { ok: false, motivo: "nao_comprovante", texto: "Esse arquivo não parece um comprovante de endereço (conta de luz, água, telefone, internet ou fatura). Envie um comprovante." };
  const partes = await partesDoCliente(s);
  const v = F.comprovanteValido(leitura, partes.nomes, C);
  if (!v.ok && !(v.motivo === "titular" && parentesco)) return Object.assign({ ok: false }, v);
  const db = supabaseAdmin();
  const caminho = "cliente-cadastro/" + p.id + "-comprovante." + arq.ext;
  await db.storage.from("arquivos").upload(caminho, arq.buf, { contentType: arq.mime, upsert: true });
  det = Object.assign({}, det, { depois: novo, conversa: conversa(corpo.conversa).length ? conversa(corpo.conversa) : det.conversa,
    comprovante: { caminho, mime: arq.mime, emissao: leitura.emissao, titular: leitura.titular, endereco: String(leitura.endereco || "").slice(0, 200), idade: v.idade, parentesco: v.ok ? "" : parentesco } });
  det = F.avancar(det, "comprovante", v.ok ? "Comprovante de " + F.br(leitura.emissao) + " em nome de " + leitura.titular + "." : "Comprovante em nome de " + leitura.titular + " (" + parentesco + " do cliente).");
  await gravarPedido(p, det);
  return { ok: true, etapa: "comprovante", texto: "Comprovante conferido ✓. Correspondências enviadas para esse endereço são de recebimento exclusivo: na sua ausência, os Correios podem não entregar. Por isso, confirme o seu e-mail e o seu telefone para receber as notificações também pelos meios eletrônicos." };
}
async function enderecoCanais(s, corpo) {
  const p = await lerPedido(s, corpo.pedido);
  let det = p.detalhe;
  if (det.fluxo !== "endereco" || det.etapa !== "comprovante") throw erro("Este pedido não está nesta etapa.");
  if (corpo.emailOk !== true || corpo.telefonesOk !== true) return { ok: false, corrigir: [corpo.emailOk !== true ? "email" : "", corpo.telefonesOk !== true ? "telefone" : ""].filter(Boolean),
    texto: "Tudo bem. Vamos atualizar " + (corpo.emailOk !== true && corpo.telefonesOk !== true ? "o e-mail e o telefone" : corpo.emailOk !== true ? "o e-mail" : "o telefone") + " primeiro. A troca de endereço fica guardada em Meus pedidos e você continua depois." };
  const c = D().lerCadastro(await D().siengeGet("/customers/" + encodeURIComponent(p.customer_id)));
  det = Object.assign({}, det, { canais: { email: c.email, telefones: c.telefones, em: new Date().toISOString() } });
  det = F.avancar(det, "canais", "Cliente confirmou e-mail " + F.mascararEmail(c.email) + " e telefone(s) " + (c.telefones || []).map(F.mascararTelefone).join(", ") + " para notificações.");
  return enviarTermo(s, await gravarPedido(p, det), (await emailTesteDe(s.cpf)) || c.email);
}

/* ---------- códigos (telefone e e-mail) ---------- */
function novoCodigo() { return String(crypto.randomInt(0, 1000000)).padStart(6, "0"); }
async function telefoneCodigo(s, corpo) {
  const p = await lerPedido(s, corpo.pedido);
  let det = p.detalhe;
  if (det.fluxo !== "telefone" || det.etapa !== "pedido") throw erro("Este pedido não está nesta etapa.");
  const novo = require("./cliente")._validarCadastro("telefones", { telefones: corpo.telefones });
  const d = D(), C = await cfg();
  const email = await emailDoCliente(s.cpf);
  if (!email) return { ok: false, motivo: "sem_email", texto: "Você ainda não tem e-mail no cadastro para receber o código. Vamos cadastrar o e-mail primeiro." };
  const cod = novoCodigo();
  det = Object.assign({}, det, { depois: novo, codigo: { hash: sha(p.id + ":" + cod), expira: Date.now() + C.seguranca.codigoMin * 60000, tentativas: 0, para: email, canal: "email" }, conversa: conversa(corpo.conversa).length ? conversa(corpo.conversa) : det.conversa });
  await gravarPedido(p, det);
  await enviar(email, "Código para confirmar a troca de telefone: " + cod, emailHtml("Confirme a troca de telefone", [
    `<p>Olá, ${esc(String(s.nome || "").split(" ")[0])}! Recebemos no app da Moura Leite um pedido para alterar os telefones do seu cadastro.</p>`,
    `<p style="font-size:28px;font-weight:700;letter-spacing:6px;text-align:center">${cod}</p>`,
    `<p>Digite este código na conversa com o assistente. Ele vale ${C.seguranca.codigoMin} minutos.</p>`,
    `<p style="color:#b91c1c">Não foi você? Ignore este e-mail e avise ${esc(d.EMAIL_RELACIONAMENTO)}.</p>`]));
  return { ok: true, enviadoPara: d.mascararEmail(email), canal: "email", validadeMin: C.seguranca.codigoMin };
}
function conferirCodigo(det, pid, cod) {
  const c = det.codigo || {};
  if (!c.hash) return "Peça um novo código.";
  if (Date.now() > Number(c.expira || 0)) return "O código venceu. Peça um novo.";
  if ((c.tentativas || 0) >= 5) return "Muitas tentativas. Peça um novo código.";
  const h = sha(pid + ":" + String(cod || "").replace(/\D/g, ""));
  return h.length === c.hash.length && crypto.timingSafeEqual(Buffer.from(h), Buffer.from(c.hash)) ? "" : "Código incorreto.";
}
async function telefoneConfirmar(s, corpo) {
  const p = await lerPedido(s, corpo.pedido);
  let det = p.detalhe;
  if (det.fluxo !== "telefone" || det.etapa !== "pedido") throw erro("Este pedido não está nesta etapa.");
  const falha = conferirCodigo(det, p.id, corpo.codigo);
  if (falha) { det.codigo = Object.assign({}, det.codigo, { tentativas: ((det.codigo || {}).tentativas || 0) + 1 }); await gravarPedido(p, det); return { ok: false, codigoErrado: true, texto: falha }; }
  const para = det.codigo.para;
  det = Object.assign({}, det, { codigo: { confirmadoEm: new Date().toISOString(), canal: det.codigo.canal, para: D().mascararEmail(para) } });
  det = F.avancar(det, "codigo", "Código confirmado pelo e-mail " + D().mascararEmail(para) + ".");
  return enviarTermo(s, await gravarPedido(p, det), para);
}
async function emailTeste(s, corpo) {
  const p = await lerPedido(s, corpo.pedido);
  let det = p.detalhe;
  if (det.fluxo !== "email" || det.etapa !== "pedido") throw erro("Este pedido não está nesta etapa.");
  const novo = require("./cliente")._validarCadastro("email", { email: corpo.email });
  const C = await cfg(), cod = novoCodigo(), agora = new Date().toISOString();
  det = Object.assign({}, det, { depois: novo, telefonesOk: corpo.telefonesOk === true, codigo: { hash: sha(p.id + ":" + cod), expira: Date.now() + C.seguranca.codigoMin * 60000, tentativas: 0, para: novo.email, canal: "email" },
    teste: { para: novo.email, enviadoEm: agora }, conversa: conversa(corpo.conversa).length ? conversa(corpo.conversa) : det.conversa });
  await gravarPedido(p, det);
  await enviar(novo.email, "Teste de validação do seu e-mail · código " + cod, emailHtml("Teste de validação do e-mail", [
    `<p>Olá, ${esc(String(s.nome || "").split(" ")[0])}! Este é um <b>envio de teste de validação</b> do endereço eletrônico que você informou no app da Moura Leite.</p>`,
    `<p style="font-size:28px;font-weight:700;letter-spacing:6px;text-align:center">${cod}</p>`,
    `<p>Digite este código na conversa com o assistente para confirmar que o e-mail chegou. Ele vale ${C.seguranca.codigoMin} minutos.</p>`,
    `<p style="color:#64748b">Depois da troca, este endereço poderá ser usado para notificações eletrônicas e comunicados importantes sobre os seus contratos.</p>`]));
  return { ok: true, enviadoPara: novo.email, validadeMin: C.seguranca.codigoMin };
}
async function emailConfirmar(s, corpo) {
  const p = await lerPedido(s, corpo.pedido);
  let det = p.detalhe;
  if (det.fluxo !== "email" || det.etapa !== "pedido") throw erro("Este pedido não está nesta etapa.");
  const falha = conferirCodigo(det, p.id, corpo.codigo);
  if (falha) { det.codigo = Object.assign({}, det.codigo, { tentativas: ((det.codigo || {}).tentativas || 0) + 1 }); await gravarPedido(p, det); return { ok: false, codigoErrado: true, texto: falha }; }
  const C = await cfg(), d = D();
  det = Object.assign({}, det, { codigo: undefined, teste: Object.assign({}, det.teste, { confirmadoEm: new Date().toISOString() }) });
  det = F.avancar(det, "teste", "E-mail de teste recebido e código confirmado em " + det.depois.email + ".");
  const atual = await emailDoCliente(s.cpf);
  det.prazoAssinar = F.prazoAssinar("email", Date.now(), C);
  if (!atual || atual.toLowerCase() === det.depois.email) {
    det = F.avancar(det, "ciencia", atual ? "O e-mail novo é o mesmo do cadastro." : "Sem e-mail anterior no cadastro: autorização dispensada.");
    return enviarTermo(s, await gravarPedido(p, det), det.depois.email);
  }
  const token = crypto.randomBytes(24).toString("base64url");
  det = Object.assign({}, det, { emailAtual: atual, cienciaHash: sha(token) });
  await gravarPedido(p, det);
  const link = BASE + "/api/cliente-autorizar?p=" + encodeURIComponent(p.id) + "&t=" + token;
  await enviar(atual, "Autorize a troca do seu e-mail", emailHtml("Você pediu para trocar o seu e-mail", [
    `<p>Olá, ${esc(String(s.nome || "").split(" ")[0])}! Recebemos no app da Moura Leite um pedido para trocar o e-mail do seu cadastro para <b>${esc(det.depois.email)}</b>.</p>`,
    `<p>Se foi você, toque no botão para autorizar. Depois enviamos o termo para você assinar no e-mail novo. Prazo: até ${esc(F.brHora(det.prazoAssinar))}.</p>`,
    `<p style="color:#b91c1c">Não foi você? Não toque no botão e responda para ${esc(d.EMAIL_RELACIONAMENTO)}.</p>`], { url: link, txt: "Autorizo a troca" }));
  return { ok: true, etapa: "teste", ciencia: d.mascararEmail(atual), prazo: det.prazoAssinar, texto: "E-mail confirmado ✓. Enviei um aviso para o seu e-mail atual (" + d.mascararEmail(atual) + "): toque em \"Autorizo a troca\" lá para seguirmos." };
}
/** Rota pública cliente-autorizar: o clique no e-mail atual autoriza a troca e manda o termo para o novo. */
async function autorizar(pid, token, ip, ua) {
  const db = supabaseAdmin();
  const r = await db.from(TAB).select("*").eq("id", pid).maybeSingle();
  const p = r && r.data, det = (p && p.detalhe) || {};
  if (!p || det.fluxo !== "email" || !det.cienciaHash) return { http: 404, msg: "Pedido não encontrado." };
  const h = sha(token);
  if (h.length !== det.cienciaHash.length || !crypto.timingSafeEqual(Buffer.from(h), Buffer.from(det.cienciaHash))) return { http: 400, msg: "Link inválido." };
  if (det.etapa !== "teste") return { http: 200, msg: det.etapa === "expirado" ? "O prazo deste pedido terminou. Peça a troca de novo no app." : "Esta troca já foi autorizada. O termo foi enviado para o e-mail novo." };
  if (det.prazoAssinar && Date.now() > Date.parse(det.prazoAssinar)) return { http: 400, msg: "O prazo para autorizar terminou. Peça a troca de novo no app." };
  let novo = Object.assign({}, det, { ciencia: { em: new Date().toISOString(), ip: String(ip || "").slice(0, 60), navegador: String(ua || "").slice(0, 200), email: det.emailAtual } });
  novo = F.avancar(novo, "ciencia", "Troca autorizada pelo link no e-mail atual (" + D().mascararEmail(det.emailAtual) + ").");
  const atualizado = await gravarPedido(p, novo);
  const o = await enviarTermo({ cpf: p.cpf, nome: p.cliente, customer_ids: [p.customer_id] }, atualizado, det.depois.email);
  return { http: 200, msg: o.ok ? "Pronto! Enviamos o termo para " + det.depois.email + ". Assine pelo celular para concluir a troca." : "Recebemos a sua autorização. Nossa equipe vai enviar o termo para você assinar." };
}

/* ---------- termo e Clicksign ---------- */
function textoTermo(p) {
  const det = p.detalhe, d = D();
  const hoje = new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const quem = "Eu, **" + String(p.cliente || "").toUpperCase() + "**, CPF/CNPJ " + mascDoc(p.cpf) + ", cliente da Moura Leite Loteamentos (código " + p.customer_id + "), ";
  const ciencia = "Declaro que as informações são verdadeiras e dou ciência de que o e-mail e os telefones do meu cadastro são canais válidos para receber notificações, avisos e comunicados importantes sobre os meus contratos, com o mesmo efeito das correspondências enviadas pelos Correios. Comprometo-me a manter esses dados atualizados.";
  let meio;
  if (det.fluxo === "endereco") {
    const c = det.comprovante || {};
    meio = "atesto a alteração do meu endereço residencial de cadastro:\n\nEndereço anterior: " + d.textoCadastro("endereco", det.antes) + "\n**Novo endereço: " + d.textoCadastro("endereco", det.depois) + "**\n\n"
      + "Comprovante de endereço emitido em " + F.br(c.emissao) + ", em nome de " + String(c.titular || "").toUpperCase() + (c.parentesco ? " (" + c.parentesco + " do titular)" : "") + ", anexo a este termo.\n\n"
      + "Estou ciente de que as correspondências enviadas a este endereço são de recebimento exclusivo e que, na minha ausência, podem não ser entregues pelos Correios. Por isso, confirmo os meus canais eletrônicos: e-mail " + d.mascararEmail((det.canais || {}).email) + " e telefone(s) " + ((det.canais || {}).telefones || []).map(F.mascararTelefone).join(", ") + ".";
  } else if (det.fluxo === "telefone") {
    meio = "atesto a alteração dos telefones do meu cadastro:\n\nTelefones anteriores: " + d.textoCadastro("telefones", det.antes) + "\n**Novos telefones: " + d.textoCadastro("telefones", det.depois) + "**\n\n"
      + "O pedido foi feito por mim na Área do cliente (app) e confirmado com o código enviado ao meu e-mail cadastrado. Autorizo o uso dos novos números para notificações e comunicados eletrônicos.";
  } else {
    meio = "atesto a alteração do meu e-mail de cadastro:\n\nE-mail anterior: " + (det.emailAtual || "(sem e-mail)") + "\n**Novo e-mail: " + det.depois.email + "**\n\n"
      + "O novo endereço recebeu o e-mail de teste de validação em " + F.brHora((det.teste || {}).confirmadoEm || (det.teste || {}).enviadoEm) + (det.ciencia ? ", e autorizei a troca pelo link enviado ao e-mail anterior em " + F.brHora(det.ciencia.em) : "") + "."
      + (det.telefonesOk ? " Confirmo que os meus telefones de cadastro continuam os mesmos." : "");
  }
  return quem + meio + "\n\n" + ciencia + "\n\n" + hoje + ".";
}
/** Junta as páginas do comprovante em PDF no fim do termo, com a marca "Comprovante de endereço (anexo)". */
async function juntarComprovantePdf(termo, comprovante) {
  const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");
  const doc = await PDFDocument.load(termo);
  const comp = await PDFDocument.load(comprovante, { ignoreEncryption: true });
  const fonte = await doc.embedFont(StandardFonts.HelveticaBold);
  const paginas = await doc.copyPages(comp, comp.getPageIndices());
  paginas.forEach((pg, i) => {
    doc.addPage(pg);
    const { height } = pg.getSize();
    pg.drawText("Comprovante de endereço (anexo ao termo) · página " + (i + 1) + " de " + paginas.length, { x: 24, y: height - 14, size: 8, font: fonte, color: rgb(0.3, 0.3, 0.3) });
  });
  return Buffer.from(await doc.save());
}
async function enviarTermo(s, p, email) {
  const db = supabaseAdmin(), C = await cfg();
  let det = p.detalhe;
  const titulo = { endereco: "TERMO DE ALTERAÇÃO DE ENDEREÇO", telefone: "TERMO DE ALTERAÇÃO DE TELEFONE", email: "TERMO DE ALTERAÇÃO DE E-MAIL" }[det.fluxo];
  try {
    const imagens = [];
    if (det.fluxo === "endereco" && det.comprovante && det.comprovante.mime === "image/jpeg") {
      const f = await db.storage.from("arquivos").download(det.comprovante.caminho);
      if (f && f.data) imagens.push({ jpeg: Buffer.from(await f.data.arrayBuffer()), titulo: "Comprovante de endereço" });
    }
    let pdf = require("../../lib/pdf-texto").pdfTexto({ titulo, corpo: textoTermo(p), imagens });
    // Comprovante em PDF: as páginas vão no fim do termo (a foto já entra como página pelo pdfTexto).
    if (det.fluxo === "endereco" && det.comprovante && det.comprovante.mime === "application/pdf") {
      const f = await db.storage.from("arquivos").download(det.comprovante.caminho);
      if (!f || !f.data) throw new Error("comprovante em PDF não encontrado no armazenamento");
      pdf = await juntarComprovantePdf(pdf, Buffer.from(await f.data.arrayBuffer()));
    }
    const arquivo = titulo.replace(/^TERMO DE /, "").replace(/\s+/g, "-") + "-" + p.customer_id + "-" + new Date().toISOString().slice(0, 10) + ".pdf";
    const caminho = "cliente-cadastro/" + p.id + ".pdf";
    await db.storage.from("arquivos").upload(caminho, Buffer.from(pdf), { contentType: "application/pdf", upsert: true });
    const prazo = det.prazoAssinar || F.prazoAssinar(det.fluxo, Date.now(), C);
    const dias = Math.max(1, Math.ceil((Date.parse(prazo) - Date.now()) / 864e5));
    const envio = await require("./clicksign").enviarEnvelope({ nome: F.NOME_FLUXO[det.fluxo] + " · " + p.cliente, filename: arquivo, base64: Buffer.from(pdf).toString("base64"),
      assinantes: [{ papel: "Cliente", etapa: 1, nome: p.cliente, email, cpf: p.cpf, prazoDias: dias }], prazoDias: dias, lembrete: 1,
      mensagem: "Olá! Este é o termo da " + F.NOME_FLUXO[det.fluxo].toLowerCase() + " que você pediu no app da Moura Leite. Assine pelo celular até " + F.brHora(prazo) + "." });
    const u = await db.storage.from("arquivos").createSignedUrl(caminho, 180 * 86400);
    await db.from("relacionamento_docs_assinatura").upsert({ id: "cad-" + p.id, tipo: "cadastro", tipo_label: F.NOME_FLUXO[det.fluxo], status: "aguardando", cliente: p.cliente, titulo: "", unidade: "",
      arquivo, pdf_url: (u && u.data && u.data.signedUrl) || "", user_id: "area-cliente", user_name: "Área do cliente", user_email: "", created_at: new Date().toISOString(),
      extra: { origem: "area_cliente", pedidoId: p.id, customerId: String(p.customer_id), clicksign: { envelopeId: envio.envelopeId, documentId: envio.documentId, host: envio.host, teste: envio.teste,
        assinantes: envio.assinantes, prazo: envio.prazo, enviadoEm: new Date().toISOString(), por: "", tagSienge: "ALTERACAO CADASTRAL", salvarUnidade: false,
        cadastro: { pedidoId: p.id, fluxo: det.fluxo, customerId: String(p.customer_id), cpf: p.cpf, bloco: det.bloco, depois: det.depois, email } } } }, { onConflict: "id" });
    det = Object.assign({}, det, { envelopeId: envio.envelopeId, termo: caminho, prazoAssinar: prazo, assinanteEmail: email });
    det = F.avancar(det, "assinatura", "Termo enviado pela Clicksign para " + D().mascararEmail(email) + ".");
    await gravarPedido(p, det);
    return { ok: true, etapa: "assinatura", prazo, texto: "Enviei o termo para " + D().mascararEmail(email) + ". Assine pelo celular até " + F.brHora(prazo) + ". Você acompanha tudo em Meus pedidos." };
  } catch (e) {
    const m = String((e && e.message) || e).slice(0, 200);
    console.warn("[cadastro-bot] termo/Clicksign: " + m);
    det = Object.assign({}, det, { erroEnvio: m, emailTermo: email });
    await gravarPedido(p, det, "novo", { mensagem: F.NOME_FLUXO[det.fluxo] + ": o termo não foi enviado pela Clicksign (" + m + "). Enviar à mão." });
    return { ok: false, texto: "Recebi tudo. Nossa equipe vai enviar o termo para você assinar." };
  }
}

/* ---------- assinado (chamado por clicksign-acompanha via cliente-cadastro-fluxo.concluir) ---------- */
async function assinado(row, cs, o) {
  o = o || {};
  const c = cs.cadastro, db = supabaseAdmin();
  const r = await db.from(TAB).select("*").eq("id", c.pedidoId).maybeSingle();
  const p = r && r.data;
  if (!p) return { aplicadoEm: new Date().toISOString(), erro: "pedido não encontrado" };
  let det = F.avancar(p.detalhe, "assinado", "Termo assinado pela Clicksign.");
  det.assinadoEm = new Date().toISOString();
  try {
    const url = await (o.linkAssinado || ((x) => require("./clicksign").linkDocumento(x.envelopeId, x.documentId, "signed")))(cs);
    if (url) {
      const buf = Buffer.from(await (await (o.fetch || fetch)(url)).arrayBuffer());
      const caminho = "cliente-cadastro/" + p.id + "-assinado.pdf";
      await db.storage.from("arquivos").upload(caminho, buf, { contentType: "application/pdf", upsert: true });
      det.termoAssinado = caminho;
    }
  } catch (e) { det.erroDownload = String((e && e.message) || e).slice(0, 160); }
  const direto = gravaDireto() || ehTeste(p.cpf); // CPF de teste: conclui sozinho, sem Sienge
  const atual = await gravarPedido(p, det, direto ? undefined : "novo",
    direto ? undefined : { mensagem: F.NOME_FLUXO[det.fluxo] + ": termo assinado. Conferir e gravar no Sienge (botão Gravar no Sienge em Pedidos do app)." });
  if (direto) return Object.assign({ aplicadoEm: det.assinadoEm }, await gravar(atual));
  await push(p.cpf, "Termo assinado", "Recebemos o termo assinado da " + F.NOME_FLUXO[det.fluxo].toLowerCase() + ". Estamos atualizando o seu cadastro.");
  return { aplicadoEm: det.assinadoEm, aguardandoEquipe: true };
}

/** Histórico do pedido em PDF (conversa, etapas e atestado do e-mail de teste), anexado no cliente do Sienge. */
function pdfHistorico(p) {
  const det = p.detalhe;
  const linhas = ["**Pedido:** " + F.NOME_FLUXO[det.fluxo] + " · protocolo " + p.id, "**Cliente:** " + p.cliente + " (código " + p.customer_id + ")", "", "**Etapas**"]
    .concat((det.hist || []).map((h) => "- " + F.brHora(h.em) + " · " + F.nomeEtapa(det.fluxo, h.etapa) + (h.obs ? ": " + h.obs : "")));
  if (det.teste) linhas.push("", "**Atestado do e-mail de teste:** envio de teste de validação para " + det.teste.para + " em " + F.brHora(det.teste.enviadoEm) + "; o cliente digitou o código recebido em " + F.brHora(det.teste.confirmadoEm || det.teste.enviadoEm) + ".");
  if (det.ciencia) linhas.push("", "**Autorização no e-mail anterior:** " + det.ciencia.email + " em " + F.brHora(det.ciencia.em) + " (IP " + det.ciencia.ip + ").");
  if ((det.conversa || []).length) linhas.push("", "**Conversa com o assistente**");
  (det.conversa || []).forEach((m) => linhas.push(m.p + ": " + m.t));
  return require("../../lib/pdf-texto").pdfTexto({ titulo: "HISTÓRICO DO PEDIDO · " + F.NOME_FLUXO[det.fluxo].toUpperCase(), corpo: linhas.join("\n"), tamanho: 10 });
}

/** Grava no Sienge: anexos (termo assinado, comprovante, histórico) e a troca. Avisa o cliente. */
async function gravar(p) {
  const db = supabaseAdmin(), d = D();
  let det = p.detalhe;
  if (ehTeste(p.cpf)) {
    det = F.avancar(Object.assign({}, det, { cpfDeTeste: true }), "concluido", "Teste: nada foi gravado nem anexado no Sienge.");
    await gravarPedido(p, det, "concluido", { respondido_em: new Date().toISOString(), resposta: F.NOME_FLUXO[det.fluxo] + " concluída (teste, sem Sienge)." });
    const para = (await emailTesteDe(p.cpf)) || det.assinanteEmail;
    try { if (para) await enviar(para, "Teste: " + F.NOME_FLUXO[det.fluxo].toLowerCase() + " concluída", emailHtml("Teste concluído", [`<p>O fluxo de ${esc(F.NOME_FLUXO[det.fluxo].toLowerCase())} chegou ao fim com o termo assinado. Por ser um CPF de teste, nada foi gravado nem anexado no Sienge.</p>`])); } catch (e) {}
    await push(p.cpf, "Cadastro (teste)", F.NOME_FLUXO[det.fluxo] + " concluída, sem gravar no Sienge.");
    return { gravado: true, teste: true, anexos: [] };
  }
  // Na segunda tentativa (o Sienge recusou a gravação antes), os anexos já foram feitos: não repete.
  const jaAnexou = (det.anexosSienge || []).some((x) => !/^erro/.test(String(x)));
  const anexos = jaAnexou ? det.anexosSienge.slice() : [];
  const anexar = async (buf, ext, mime, tag, compl) => { try { const a = await d.anexarNoCliente(p.customer_id, { buf, ext, mime }, tag, compl); anexos.push(a.ok ? a.nome : "erro: " + a.motivo); } catch (e) { anexos.push("erro: " + e.message); } };
  const baixar = async (c) => { const f = await db.storage.from("arquivos").download(c); return f && f.data ? Buffer.from(await f.data.arrayBuffer()) : null; };
  if (!jaAnexou) {
  if (det.termoAssinado) { const b = await baixar(det.termoAssinado); if (b) await anexar(b, "pdf", "application/pdf", "ALTERAÇÃO CADASTRAL", "TERMO ASSINADO PELO CLIENTE (CLICKSIGN)"); }
  if (det.comprovante && det.comprovante.caminho) { const b = await baixar(det.comprovante.caminho); if (b) await anexar(b, det.comprovante.mime === "application/pdf" ? "pdf" : "jpg", det.comprovante.mime, "COMPROVANTE DE RESIDÊNCIA", "ENVIADO PELO CLIENTE NO APP"); }
  await anexar(Buffer.from(pdfHistorico(p)), "pdf", "application/pdf", "ALTERAÇÃO CADASTRAL", "HISTÓRICO DO PEDIDO E DA CONVERSA");
  // Endereço: o termo assinado também vai para as unidades do cliente.
  if (det.fluxo === "endereco" && det.termoAssinado) {
    try {
      const b = await baixar(det.termoAssinado);
      const { unidades } = await partesDoCliente({ cpf: p.cpf, nome: p.cliente, customer_ids: [p.customer_id] });
      const VS = require("../../lib/vistoria-servidor");
      for (const u of unidades.slice(0, 5)) {
        const form = new FormData();
        form.append("file", new Blob([b], { type: "application/pdf" }), (u.nome + " - ALTERACAO DE ENDERECO ASSINADO.pdf").replace(/[\\/:*?"<>|]+/g, "-"));
        try { await VS._sienge("/units/" + u.id + "/attachments?description=" + encodeURIComponent(new Date().toISOString().slice(0, 10).replace(/-/g, ".") + " - ALTERACAO DE ENDERECO ASSINADO (CLICKSIGN)"), { method: "POST", body: form }); anexos.push("unidade " + u.nome); }
        catch (e) { anexos.push("erro unidade " + u.nome + ": " + String(e.message).slice(0, 80)); }
      }
    } catch (e) { anexos.push("erro unidades: " + String(e.message).slice(0, 80)); }
  }
  }
  let falha = "";
  try {
    const [metodo, caminho] = d.CADASTRO_SIENGE[det.bloco](p.customer_id);
    await d.siengeEscrever(metodo, caminho, d.corpoSienge(det.bloco, det.depois));
    if (det.bloco === "email") await db.from("sienge_customers").update({ email: det.depois.email, atualizado_em: new Date().toISOString() }).eq("id", String(p.customer_id));
  } catch (e) { falha = String((e && e.message) || e).slice(0, 200); console.warn("[cadastro-bot] Sienge: " + falha); }
  det = Object.assign({}, det, { anexosSienge: anexos });
  if (falha) {
    det.erroSienge = falha;
    await gravarPedido(p, det, "novo", { mensagem: F.NOME_FLUXO[det.fluxo] + ": termo assinado, mas o Sienge recusou a gravação (" + falha + "). Lançar à mão e tocar em Gravar no Sienge de novo." });
    return { gravado: false, erro: falha, anexos };
  }
  det = F.avancar(det, "sienge", "Cadastro atualizado no Sienge.");
  det = F.avancar(det, "concluido", "Cliente avisado por e-mail e push.");
  delete det.erroSienge;
  await gravarPedido(p, det, "concluido", { respondido_em: new Date().toISOString(), resposta: F.NOME_FLUXO[det.fluxo] + " concluída." });
  try { await d.registrar(p.cpf, "cadastro", null, { fluxo: det.fluxo, pedido: p.id }, null, null); } catch (e) {}
  const para = det.fluxo === "email" ? det.depois.email : det.assinanteEmail;
  try { await enviar(para, "Seu cadastro foi atualizado", emailHtml("Seu cadastro foi atualizado", [`<p>A ${esc(F.NOME_FLUXO[det.fluxo].toLowerCase())} foi concluída. Obrigado por manter seus dados em dia!</p>`, `<p>Novo dado: <b>${esc(d.textoCadastro(det.bloco, det.depois))}</b></p>`])); } catch (e) {}
  await push(p.cpf, "Cadastro atualizado", F.NOME_FLUXO[det.fluxo] + " concluída.");
  try { if (det.fluxo === "telefone") await require("../../lib/sms").enviar(det.depois.telefones.find((t) => t.principal) || det.depois.telefones[0], "Moura Leite: seu telefone foi atualizado no cadastro."); } catch (e) { /* SMS ainda sem serviço */ }
  return { gravado: true, anexos };
}

/** Prazo vencido sem assinatura ou sem autorização: encerra e avisa (rotina clicksign, a cada 10 min). */
async function expirar(o) {
  const db = supabaseAdmin();
  const r = await db.from(TAB).select("*").eq("tipo", "atendimento").in("status", ["novo", "em_atendimento"]).order("criado_em", { ascending: false }).limit(300);
  let n = 0;
  for (const p of (r && r.data) || []) {
    const det = p.detalhe || {};
    if (!F.FLUXOS.includes(det.fluxo) || !["assinatura", "teste"].includes(det.etapa) || !det.prazoAssinar || Date.now() <= Date.parse(det.prazoAssinar)) continue;
    if (det.etapa === "teste" && !det.cienciaHash) continue;
    await gravarPedido(p, F.avancar(det, "expirado", "Prazo para " + (det.etapa === "teste" ? "autorizar" : "assinar") + " terminou."), "recusado", { respondido_em: new Date().toISOString(), resposta: "O prazo terminou. Peça de novo ao assistente se ainda quiser a troca." });
    await push(p.cpf, "Prazo encerrado", "O prazo da " + F.NOME_FLUXO[det.fluxo].toLowerCase() + " terminou. Se ainda quiser, peça de novo ao assistente.");
    n++;
  }
  // 23/12/2026: pedido parado numa etapa do cliente (código, canais, ciência...) há mais de 3 dias também encerra,
  // senão ele bloqueia um novo pedido do mesmo tipo.
  const LIMITE_PARADO = 3 * 864e5;
  const DO_CLIENTE = ["pedido", "comprovante", "canais", "codigo", "ciencia"];
  for (const p of (r && r.data) || []) {
    const det = p.detalhe || {};
    if (!F.FLUXOS.includes(det.fluxo) || !DO_CLIENTE.includes(det.etapa)) continue;
    if (det.erroEnvio) continue; // termo que falhou na Clicksign fica com a equipe
    const ultimo = Date.parse(p.atualizado_em || p.criado_em || "");
    if (!Number.isFinite(ultimo) || ((o && o.agora) || Date.now()) - ultimo <= LIMITE_PARADO) continue;
    await gravarPedido(p, F.avancar(Object.assign({}, det, { motivo: "sem resposta do cliente" }), "expirado", "Sem resposta do cliente há mais de 3 dias."), "recusado",
      { respondido_em: new Date().toISOString(), resposta: "Encerramos o pedido porque ficou parado mais de 3 dias. Se ainda quiser, peça de novo ao assistente." });
    await push(p.cpf, "Pedido encerrado", "A " + F.NOME_FLUXO[det.fluxo].toLowerCase() + " ficou parada mais de 3 dias e foi encerrada. Se ainda quiser, peça de novo ao assistente.");
    n++;
  }
  return { expirados: n };
}

/* ---------- ações da equipe (Pedidos do app, rota solicitacoes-app) ---------- */
async function lerPedidoEquipe(id) {
  const r = await supabaseAdmin().from(TAB).select("*").eq("id", String(id || "")).maybeSingle();
  const p = r && r.data;
  if (!p || !p.detalhe || !F.FLUXOS.includes(p.detalhe.fluxo)) throw erro("Pedido não encontrado.", 404);
  return p;
}
/** Equipe encerra o pedido com motivo (qualquer etapa antes da gravação no Sienge). */
async function equipeCancelar(id, motivo, quem) {
  const p = await lerPedidoEquipe(id);
  const det = p.detalhe;
  const m = String(motivo || "").trim().slice(0, 300);
  if (m.length < 5) throw erro("Escreva o motivo para o cliente.");
  if (!ABERTAS.includes(det.etapa) || det.etapa === "sienge") throw erro("Este pedido não pode mais ser cancelado (etapa: " + F.nomeEtapa(det.fluxo, det.etapa) + ").");
  const atual = await gravarPedido(p, F.avancar(Object.assign({}, det, { motivo: m, canceladoPor: quem }), "cancelado", "Cancelado pela equipe: " + m), "recusado",
    { respondido_em: new Date().toISOString(), resposta: "Pedido encerrado: " + m, atendido_por: quem });
  await push(p.cpf, "Pedido encerrado", "A " + F.NOME_FLUXO[det.fluxo].toLowerCase() + " foi encerrada pela equipe: " + m);
  return { ok: true, pedido: atual };
}
/** Equipe reenvia o termo quando a Clicksign falhou (pedido voltou para a equipe com "Enviar à mão"). */
async function equipeReenviar(id, quem) {
  const p = await lerPedidoEquipe(id);
  const det = p.detalhe;
  if (!det.erroEnvio || ["assinatura", "assinado", "sienge"].includes(det.etapa) || !ABERTAS.includes(det.etapa)) throw erro("Este pedido não está esperando o reenvio do termo.");
  const email = det.emailTermo;
  if (!email) throw erro("O e-mail do termo não ficou registrado neste pedido. Envie o termo à mão pela Clicksign.");
  const limpo = Object.assign({}, p, { detalhe: Object.assign({}, det, { erroEnvio: null, reenviadoPor: quem }) });
  const o = await enviarTermo({ cpf: p.cpf, nome: p.cliente, customer_ids: [p.customer_id] }, limpo, email);
  const n = await supabaseAdmin().from(TAB).select("*").eq("id", p.id).maybeSingle();
  if (o && o.ok) await supabaseAdmin().from(TAB).update({ status: "em_atendimento", atendido_por: quem }).eq("id", p.id);
  return { ok: !!(o && o.ok), erro: o && o.ok ? "" : ((n && n.data && n.data.detalhe && n.data.detalhe.erroEnvio) || "a Clicksign recusou de novo"), pedido: n && n.data };
}

/** Ações da rota /api/cliente (sessão do cliente). */
async function acao(nome, s, corpo, ip) {
  if (s.visto_por && nome !== "cad-iniciar") throw erro("Na prévia da equipe a troca não é feita.", 403);
  if (nome === "cad-iniciar") return iniciar(s, corpo, ip);
  if (nome === "cad-end-comprovante") return enderecoComprovante(s, corpo);
  if (nome === "cad-end-canais") return enderecoCanais(s, corpo);
  if (nome === "cad-tel-codigo") return telefoneCodigo(s, corpo);
  if (nome === "cad-tel-confirmar") return telefoneConfirmar(s, corpo);
  if (nome === "cad-email-teste") return emailTeste(s, corpo);
  if (nome === "cad-email-confirmar") return emailConfirmar(s, corpo);
  if (nome === "cad-cancelar") {
    const p = await lerPedido(s, corpo.pedido);
    if (!ABERTAS.includes(p.detalhe.etapa) || ["assinado", "sienge"].includes(p.detalhe.etapa)) throw erro("Este pedido não pode mais ser cancelado.");
    await gravarPedido(p, F.avancar(Object.assign({}, p.detalhe, { motivo: "cancelado pelo cliente" }), "cancelado", "Cancelado pelo cliente."), "recusado", { respondido_em: new Date().toISOString() });
    return { ok: true };
  }
  return null;
}
const ACOES = ["cad-iniciar", "cad-end-comprovante", "cad-end-canais", "cad-tel-codigo", "cad-tel-confirmar", "cad-email-teste", "cad-email-confirmar", "cad-cancelar"];

/** Rota pública /api/cliente-autorizar (link no e-mail atual). */
async function handler(req, res) {
  const u = new URL(req.url, "http://x");
  const pid = String(u.searchParams.get("p") || "").slice(0, 60), t = String(u.searchParams.get("t") || "").slice(0, 80);
  let o;
  try { o = pid && t ? await autorizar(pid, t, (req.headers["x-forwarded-for"] || "").split(",")[0].trim(), req.headers["user-agent"]) : { http: 400, msg: "Link inválido." }; }
  catch (e) { console.warn("[cadastro-bot] autorizar: " + ((e && e.message) || e)); o = { http: 500, msg: "Não foi possível autorizar agora. Tente de novo em instantes." }; }
  res.statusCode = o.http;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(require("./cliente-cadastro-fluxo")._teste.pagina(o));
}

module.exports = handler;
Object.assign(module.exports, { acao, ACOES, assinado, gravar, expirar, equipeCancelar, equipeReenviar, partesDoCliente, _teste: { textoTermo, pdfHistorico, conferirCodigo, arquivo, juntarComprovantePdf } });
