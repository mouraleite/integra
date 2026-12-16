/* Área do cliente (13/12/2026): envios automáticos (boleto, extrato) e lembretes que o próprio cliente agenda,
   pelo assistente ou em Minha conta › Envios e lembretes. Regras puras em lib/cliente-agenda-core.js.

   - acao(nome, s, corpo, ip): rotas do /api/cliente (sempre pelo CPF da sessão; a prévia da equipe só vê).
   - resumoChat(s): preferências do cliente (atalhos na ordem dele), oferta de envio automático e a lista ativa.
   - handler: rotina diária /api/cliente-agenda-rotina (cron da Vercel, Bearer CRON_SECRET). E-mail pela caixa
     recebimentos@ (CAIXA_RECEBIMENTOS) e push no celular (lib/push.js, email = "cliente:" + cpf) quando as chaves
     VAPID existem. Sem CPF no corpo do e-mail. */
const A = require("../../lib/cliente-agenda-core");
const { supabaseAdmin } = require("../../lib/supabase-admin");
const { sendMail, graphMailConfigured } = require("../../lib/graph-mail");
const push = require("../../lib/push");
const { todayIsoSP } = require("../../lib/br-calendar");

const C = () => require("./cliente")._agenda;
const TABELA = "cliente_agendamentos";
const CAIXA = () => String(process.env.CAIXA_RECEBIMENTOS || "recebimentos@mouraleite.com.br").trim();
const URL_APP = "https://integra-mouraleite.vercel.app/vistoria-app/cliente.html";
const ORCAMENTO_MS = 50 * 1000;
const erro = (m, http) => Object.assign(new Error(m), { http: http || 400 });
const idPush = (cpf) => "cliente:" + cpf;
const brl = (v) => "R$ " + (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const br = (iso) => String(iso || "").slice(8, 10) + "/" + String(iso || "").slice(5, 7) + "/" + String(iso || "").slice(0, 4);
const esc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const primeiro = (n) => { const p = String(n || "").trim().split(/\s+/)[0] || ""; return p ? p.charAt(0) + p.slice(1).toLowerCase() : ""; };

function publico(r) {
  const a = { id: r.id, tipo: r.tipo, titulo: r.titulo || "", regra: r.regra || {}, email: !!r.email, push: !!r.push,
    ativo: !!r.ativo, proximo: r.proximo ? (r.tipo === "boleto" ? A.ajustarBoleto(String(r.proximo).slice(0, 10)) : r.proximo) : null, ultimoEnvio: r.ultimo_envio || null, ultimoStatus: r.ultimo_status || "" };
  a.descricao = A.descrever(a);
  return a;
}

async function listar(cpf) {
  const r = await supabaseAdmin().from(TABELA).select("*").eq("cpf", cpf).is("cancelado_em", null).order("criado_em", { ascending: true }).limit(50);
  if (r.error) throw r.error;
  return r.data || [];
}

/* ---------- preferências e oferta (chat-assuntos) ---------- */
async function resumoChat(s) {
  const [linhas, ags] = await Promise.all([C().preferencias(s.cpf), listar(s.cpf)]);
  const agora = Date.now();
  const meus = A.contarPreferencias(linhas);
  const recente = A.contarPreferencias(linhas, new Date(agora - A.GATILHO.dias * 864e5).toISOString());
  const desdeRecusa = new Date(agora - A.GATILHO.recusaDias * 864e5).toISOString();
  const recusas = linhas.filter((l) => l.acao === "recorrencia_recusada" && String(l.criado_em) >= desdeRecusa).map((l) => l.detalhe && l.detalhe.tipo);
  const of = s.visto_por ? null : A.oferta(recente, ags, recusas);
  return { meus, oferta: of ? { tipo: of, vezes: recente[of] } : null, agendamentos: ags.map(publico), pushAtivo: push.ativo() };
}

/* ---------- rotas do cliente ---------- */
async function acao(nome, s, corpo, ip) {
  const db = supabaseAdmin();
  const hoje = todayIsoSP();
  const so = (v) => String(v || "").replace(/\D/g, "");
  if (nome === "agendamentos") return { agendamentos: (await listar(s.cpf)).map(publico), pushAtivo: push.ativo() };
  if (nome === "push-chave") return { ativo: push.ativo(), chave: push.chavePublica() };
  if (s.visto_por) throw erro("Na visão da equipe dá só para ver. Os envios são agendados pelo próprio cliente.", 403);

  if (nome === "push-inscrever") {
    if (!push.ativo()) return { ok: false, indisponivel: true };
    await push.inscrever(idPush(s.cpf), corpo.sub, String(corpo.aparelho || "").slice(0, 160));
    await C().registrar(s.cpf, "push_inscrito", null, {}, ip);
    return { ok: true };
  }
  if (nome === "recorrencia-recusar") {
    const tipo = String(corpo.tipo || "");
    if (tipo === "boleto" || tipo === "extrato") await C().registrar(s.cpf, "recorrencia_recusada", null, { tipo }, ip);
    return { ok: true };
  }
  if (nome === "agendar") {
    if (String((corpo && corpo.tipo) || "") === "lembrete") throw erro("Só dá para agendar o boleto ou o extrato.");
    const n = A.normalizar(corpo, hoje);
    if (n.titulo) await C().tituloDoCliente(s, n.titulo); // só contrato do próprio cliente
    const lista = await listar(s.cpf);
    const linha = { tipo: n.tipo, titulo: n.titulo, regra: n.regra, email: n.email ? "cadastro" : null, push: n.push, ativo: true, proximo: n.proximo, falhas: 0 };
    const igual = n.tipo !== "lembrete" && lista.find((a) => a.tipo === n.tipo && String(a.titulo || "") === String(n.titulo || ""));
    let r;
    if (igual) r = await db.from(TABELA).update(linha).eq("id", igual.id).eq("cpf", s.cpf).select("*").single();
    else {
      if (lista.filter((a) => a.ativo).length >= A.MAX_ATIVOS) throw erro("Você já tem " + A.MAX_ATIVOS + " envios ativos. Pause ou exclua um em Minha conta › Envios automáticos.");
      r = await db.from(TABELA).insert(Object.assign({ cpf: s.cpf }, linha)).select("*").single();
    }
    if (r.error) throw r.error;
    await C().registrar(s.cpf, "agendamento", n.titulo, { tipo: n.tipo, regra: n.regra, push: n.push, email: n.email }, ip);
    return { ok: true, atualizado: !!igual, agendamento: publico(r.data), agendamentos: (await listar(s.cpf)).map(publico) };
  }
  if (nome === "agendamento-pausar" || nome === "agendamento-excluir") {
    const id = String(corpo.id || "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw erro("Envio não encontrado.");
    const atual = (await listar(s.cpf)).find((a) => a.id === id);
    if (!atual) throw erro("Envio não encontrado.", 404);
    let upd;
    if (nome === "agendamento-excluir") upd = { ativo: false, cancelado_em: new Date().toISOString() };
    else if (corpo.ativo === true) {
      const proximo = A.proximaData(atual.regra, hoje, false, atual.tipo);
      if (!proximo) throw erro("A data deste lembrete já passou. Crie um novo.");
      upd = { ativo: true, proximo, falhas: 0 };
    } else upd = { ativo: false };
    const r = await db.from(TABELA).update(upd).eq("id", id).eq("cpf", s.cpf);
    if (r.error) throw r.error;
    await C().registrar(s.cpf, nome === "agendamento-excluir" ? "agendamento_excluido" : (upd.ativo ? "agendamento_retomado" : "agendamento_pausado"), atual.titulo, { tipo: atual.tipo }, ip);
    return { ok: true, agendamentos: (await listar(s.cpf)).map(publico) };
  }
  throw erro("Ação inválida.");
}

/* ---------- e-mail ---------- */
function htmlEmail(nome, titulo, linhas, botao) {
  return `<div style="font-family:Arial,sans-serif;color:#0f172a;max-width:560px">
    <div style="background:#2b5d49;color:#fff;padding:16px 20px;border-radius:12px 12px 0 0"><b style="font-size:17px">Moura Leite Loteamentos</b><br><span style="font-size:13px;opacity:.85">Área do cliente</span></div>
    <div style="border:1px solid #d6e4dc;border-top:0;border-radius:0 0 12px 12px;padding:18px 20px;font-size:15px;line-height:1.5">
      <p style="margin:0 0 10px">Olá${nome ? ", " + esc(nome) : ""}!</p>
      <p style="margin:0 0 10px;font-weight:700">${esc(titulo)}</p>
      ${linhas.map((l) => `<p style="margin:0 0 10px">${l}</p>`).join("")}
      ${botao ? `<p style="margin:16px 0"><a href="${URL_APP}" style="background:#2b5d49;color:#fff;text-decoration:none;padding:11px 18px;border-radius:10px;font-weight:700;display:inline-block">${esc(botao)}</a></p>` : ""}
      <p style="margin:14px 0 0;font-size:12px;color:#64748b">Você recebe este e-mail porque agendou este envio na Área do cliente. Para mudar ou parar, abra o app em Minha conta › Envios automáticos.</p>
    </div></div>`;
}

async function mandarEmail(para, assunto, html, anexos) {
  const msg = { to: para, subject: assunto, html, attachments: anexos || [] };
  try { return await sendMail(Object.assign({ from: CAIXA() }, msg)); }
  catch (e) {
    if (e && e.status === 403) return sendMail(msg); // caixa recebimentos@ fora de GRAPH_MAILBOXES_EXTRAS: sai pela padrão
    throw e;
  }
}

/** Monta e envia um agendamento. Devolve { ok, status }. */
async function enviarUm(a, s) {
  const nome = primeiro(s.nome);
  const contrato = a.titulo ? "contrato nº " + a.titulo : "";
  let assunto, titulo, linhas = [], botao = "Abrir a Área do cliente", anexos = [], pushMsg, status;
  if (a.tipo === "boleto") {
    const b = await C().boletoParaEnvio(s, a.titulo);
    status = "boleto_" + b.st;
    if (b.st === "pronto") {
      anexos = [{ name: "boleto-" + a.titulo + ".pdf", contentType: "application/pdf", contentBytes: (await C().baixarPdfSienge(b.url)).toString("base64") }];
      assunto = "Seu boleto · vence em " + br(b.venc);
      titulo = "Segue o boleto da sua parcela (" + contrato + ").";
      linhas = ["Vencimento: <b>" + br(b.venc) + "</b> · valor: <b>" + brl(b.valor) + "</b>.", "Para abrir o PDF, a senha são os números do seu CPF (só os números)."];
      pushMsg = "O boleto que vence em " + br(b.venc) + " foi enviado para o seu e-mail.";
    } else if (b.st === "atraso") {
      assunto = "Seu boleto · parcela em atraso";
      titulo = "Este contrato tem parcela em atraso (" + contrato + ").";
      linhas = ["Primeiro é preciso pagar as parcelas vencidas. No app você gera o boleto atualizado delas em poucos toques."];
      botao = "Gerar o boleto das vencidas"; pushMsg = "Há parcela em atraso. Toque para gerar o boleto atualizado.";
    } else if (b.st === "sem_parcela") {
      assunto = "Seu boleto · nenhuma parcela em aberto";
      titulo = "Não há parcela em aberto neste contrato (" + contrato + ").";
      linhas = ["Se precisar de algo, fale com a gente pelo assistente do app."]; pushMsg = "Nenhuma parcela em aberto neste contrato.";
    } else {
      assunto = "Sua próxima parcela · vence em " + br(b.venc);
      titulo = "Sua próxima parcela vence em " + br(b.venc) + " (" + contrato + ").";
      linhas = ["Valor: <b>" + brl(b.valor) + "</b>.", b.st === "cedo" ? "O boleto fica disponível no app até 28 dias antes do vencimento."
        : b.st === "gerando" ? "O boleto está sendo registrado no banco e fica disponível no app em instantes." : "Abra o app para ver o boleto."];
      pushMsg = "Sua parcela vence em " + br(b.venc) + ". Toque para ver.";
    }
  } else if (a.tipo === "extrato") {
    const o = await C().extrato(s, { titulo: a.titulo });
    anexos = [{ name: o.arquivo || "extrato-" + a.titulo + ".pdf", contentType: "application/pdf", contentBytes: (await C().baixarPdfSienge(o.url)).toString("base64") }];
    assunto = "Seu extrato · " + contrato; titulo = "Segue o extrato atualizado do seu " + contrato + ".";
    linhas = ["O PDF está em anexo."]; status = "extrato"; pushMsg = "Seu extrato foi enviado para o seu e-mail.";
  } else {
    const assuntoL = String((a.regra || {}).assunto || "Lembrete");
    assunto = "Lembrete: " + assuntoL; titulo = "Você pediu para lembrar: " + assuntoL + ".";
    linhas = ["Se precisar, é só abrir o app e falar com o assistente."]; status = "lembrete"; pushMsg = "Lembrete: " + assuntoL;
  }
  let foi = false, semEmail = false;
  if (a.email) {
    const para = await C().emailAtual(s.cli).catch(() => "");
    if (para && graphMailConfigured()) { await mandarEmail(para, assunto, htmlEmail(nome, titulo, linhas, botao), anexos); foi = true; }
    else semEmail = true;
  }
  if (a.push && push.ativo()) {
    const p = await push.enviar(idPush(s.cpf), { titulo: assunto, corpo: pushMsg, url: "/vistoria-app/cliente.html", tag: "agenda-" + a.id });
    if (p.enviados) foi = true;
  }
  return { ok: foi, status: foi ? status : (semEmail ? "sem_email" : "sem_canal") };
}

/* ---------- rotina diária ---------- */
async function rotina(opts) {
  const o = opts || {};
  const db = o.db || supabaseAdmin();
  const hoje = o.hoje || todayIsoSP();
  const ini = Date.now();
  const r = await db.from(TABELA).select("*").eq("ativo", true).is("cancelado_em", null).lte("proximo", hoje).order("proximo", { ascending: true }).limit(200);
  if (r.error) throw r.error;
  const sessoes = {};
  const out = { fila: (r.data || []).length, enviados: 0, falhas: 0, restantes: 0 };
  for (const a of r.data || []) {
    if (Date.now() - ini > (o.orcamentoMs || ORCAMENTO_MS)) { out.restantes++; continue; }
    // Boleto agendado antes da regra do 1º dia útil (14/12): se a data cair até o 1º dia útil do mês, regrava a data
    // ajustada e não envia hoje.
    if (a.tipo === "boleto" && a.proximo) {
      const aj = A.ajustarBoleto(String(a.proximo).slice(0, 10));
      if (aj > hoje) { await db.from(TABELA).update({ proximo: aj }).eq("id", a.id); out.adiados = (out.adiados || 0) + 1; continue; }
    }
    let res;
    try {
      const s = sessoes[a.cpf] || (sessoes[a.cpf] = await C().sessaoDoCpf(a.cpf));
      res = s.customer_ids.length ? await enviarUm(a, s) : { ok: false, status: "sem_cliente" };
    } catch (e) { res = { ok: false, status: "erro: " + String((e && e.message) || e).slice(0, 120) }; }
    const upd = A.aposEnvio(a, hoje, res.ok);
    await db.from(TABELA).update(Object.assign(upd, { ultimo_envio: new Date().toISOString(), ultimo_status: res.status })).eq("id", a.id);
    await C().registrar(a.cpf, "envio_auto", a.titulo, { id: a.id, tipo: a.tipo, ok: res.ok, status: res.status });
    if (res.ok) out.enviados++; else out.falhas++;
  }
  // 15/12/2026: e-mail diário dos follow-ups vencidos do SDR (Oportunidades de revenda), na mesma rotina.
  try { out.sdrFollowup = await require("./sdr-followup").rodar(db); }
  catch (e) { out.sdrFollowup = { enviado: false, erro: String((e && e.message) || e).slice(0, 160) }; }
  return out;
}

function cronAutorizado(req) {
  const segredo = process.env.CRON_SECRET || process.env.WARMUP_SECRET || "";
  return !!segredo && String((req.headers && req.headers.authorization) || "") === "Bearer " + segredo;
}

async function handler(req, res) {
  const responder = (st, obj) => { res.statusCode = st; res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(obj)); };
  if (!cronAutorizado(req)) return responder(401, { error: "Rotina não autorizada." });
  try { return responder(200, { ok: true, resumo: await rotina() }); }
  catch (e) { console.error("[cliente-agenda] " + ((e && e.message) || e)); return responder(502, { error: "Falha na rotina." }); }
}

module.exports = handler;
module.exports.acao = acao;
module.exports.resumoChat = resumoChat;
module.exports.rotina = rotina;
module.exports._teste = { publico, htmlEmail, enviarUm };
