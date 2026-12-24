/* Caixa recebimentos@ (Central de e-mail, 05/12/2026).
   Lê TODA a caixa (todas as pastas, menos Itens Enviados, Excluídos, Lixo eletrônico, Rascunhos e Caixa de saída),
   identifica o cliente pelo e-mail do cadastro (sienge_customers.email, que pode ter vários endereços) e guarda cada
   mensagem em caixa_recebimentos_mensagens:
   - cliente: o e-mail é de um único cliente -> aparece na home do operador e vira ocorrência "Receptivo" na ficha;
   - a_identificar: o e-mail é de mais de um cliente -> o operador escolhe;
   - outros: bancos, fornecedores, sistemas, a própria empresa -> só o administrador vê.
   Status: pendente -> respondida (resposta pelo Integra, ou pelo Outlook: mensagem em Itens Enviados na mesma conversa,
   enviada depois) ou resolvida (marcada à mão, sem resposta).
   Rotas: caixa-recebimentos (login: listar, responder, resolver, identificar, sincronizar, testar) e
   caixa-recebimentos-rotina (cron com CRON_SECRET: sincronizar).
   A caixa precisa estar em GRAPH_MAILBOX ou GRAPH_MAILBOXES_EXTRAS e liberada para o aplicativo (Mail.Read / Mail.Send). */
const crypto = require("crypto");
const { graphMailConfigured, caixasPermitidas, graphGetCaixa, responderMensagem, lerTextoMensagem } = require("../../lib/graph-mail");
const { supabaseAdmin } = require("../../lib/supabase-admin");

const TABELA = "caixa_recebimentos_mensagens";
const PASTAS_FORA = ["sentitems", "deleteditems", "junkemail", "drafts", "outbox"];
const IGNORAR_PADRAO = ["mouraleite.com.br", "sienge.com.br", "noreply", "no-reply", "nao-responda", "naoresponda", "donotreply", "mailer-daemon", "postmaster"];
// Confirmações automáticas (entrega/leitura) não são mensagens de cliente.
const AUTOMATICA = /^\s*(entregue|lida|não lida|nao lida|não entregue|nao entregue|retransmitido|read|delivered|undeliverable|delivery status|relayed|resposta automática|automatic reply|ausente|out of office)\s*:/i;

function caixa() {
  return String(process.env.CAIXA_RECEBIMENTOS || "recebimentos@mouraleite.com.br").trim().toLowerCase();
}

function responder(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

async function lerCorpo(req) {
  const partes = [];
  let total = 0;
  for await (const c of req) {
    total += c.length;
    if (total > 256 * 1024) throw new Error("Pedido grande demais.");
    partes.push(c);
  }
  return JSON.parse(Buffer.concat(partes).toString("utf8") || "{}");
}

function cronAutorizado(req) {
  const segredo = process.env.CRON_SECRET || process.env.WARMUP_SECRET || "";
  return !!segredo && String((req.headers && req.headers.authorization) || "") === "Bearer " + segredo;
}

function hojeIso() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

const hash = (s) => crypto.createHash("sha1").update(String(s || "")).digest("hex");

function sb() { return supabaseAdmin(); }

async function lerConfig(chave) {
  const r = await sb().from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
  let v = r && r.data ? r.data.valor : null;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
  return v && typeof v === "object" ? v : {};
}

async function gravarConfig(chave, valor) {
  const r = await sb().from("configuracoes").upsert({ chave, valor }, { onConflict: "chave" });
  if (r && r.error) throw new Error(r.error.message);
}

function conferirCaixa() {
  if (!graphMailConfigured()) throw new Error("O e-mail do Microsoft 365 não está configurado na Vercel.");
  const cx = caixa();
  if (caixasPermitidas().indexOf(cx) < 0) {
    throw new Error("A caixa " + cx + " não está liberada no Integra: inclua em GRAPH_MAILBOXES_EXTRAS na Vercel.");
  }
  return cx;
}

/* ---------- e-mail -> cliente ---------- */
let mapaEmails = null; // { em: ms, mapa: Map(email -> [customerId]) }

async function emailsDosClientes() {
  if (mapaEmails && Date.now() - mapaEmails.em < 60 * 60000) return mapaEmails.mapa;
  const mapa = new Map();
  for (let de = 0; ; de += 1000) {
    const r = await sb().from("sienge_customers").select("id, email").not("email", "is", null).order("id").range(de, de + 999);
    if (r.error) throw new Error("Não consegui ler os e-mails dos clientes: " + r.error.message);
    (r.data || []).forEach((c) => {
      String(c.email || "").split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)).forEach((e) => {
        const l = mapa.get(e) || [];
        if (l.indexOf(String(c.id)) < 0) l.push(String(c.id));
        mapa.set(e, l);
      });
    });
    if (!r.data || r.data.length < 1000) break;
  }
  mapaEmails = { em: Date.now(), mapa };
  return mapa;
}

function ignorado(de, lista) {
  const d = String(de || "").toLowerCase();
  return lista.some((x) => x && (d.endsWith("@" + x) || d.indexOf(x) >= 0));
}

// Operador da carteira: o do retorno mais recente gravado na ficha (régua da Central ou ocorrências com operadorRetorno).
async function operadorDe(customerId) {
  const r = await sb().from("customer_notes").select("extra").eq("customer_id", String(customerId))
    .not("extra->>operadorRetorno", "is", null).order("date", { ascending: false }).limit(1);
  return String((r && !r.error && r.data && r.data[0] && r.data[0].extra && r.data[0].extra.operadorRetorno) || "");
}

/* ---------- sincronização ---------- */
async function sincronizar(opcoes) {
  const cx = conferirCaixa();
  const estado = await lerConfig("caixa_recebimentos_estado");
  const cfg = await lerConfig("caixa_recebimentos_config");
  const ignorar = (Array.isArray(cfg.dominiosIgnorados) ? cfg.dominiosIgnorados : IGNORAR_PADRAO).map((x) => String(x).toLowerCase());
  const agora = new Date();
  const dias = Math.min(60, Math.max(1, Number(opcoes && opcoes.dias) || 15));
  const ultima = Date.parse(estado.ultimaEm || "");
  const desde = new Date(Number.isFinite(ultima) && !(opcoes && opcoes.dias) ? ultima - 2 * 3600000 : agora.getTime() - dias * 86400000).toISOString();
  const resumo = { lidas: 0, novas: 0, clientes: 0, aIdentificar: 0, outros: 0, respondidasOutlook: 0 };

  // Pastas de fora (pelos nomes conhecidos do Exchange) e nomes das pastas de primeiro nível.
  const fora = new Set();
  for (const p of PASTAS_FORA) {
    try { const f = await graphGetCaixa(cx, "/mailFolders/" + p + "?$select=id"); if (f && f.id) fora.add(f.id); } catch (e) {}
  }
  const nomes = {};
  try { (await graphGetCaixa(cx, "/mailFolders?$top=100&$select=id,displayName", 200)).forEach((f) => { nomes[f.id] = f.displayName; }); } catch (e) {}

  const filtro = encodeURIComponent("receivedDateTime ge " + desde);
  const msgs = await graphGetCaixa(cx, "/messages?$filter=" + filtro
    + "&$select=id,conversationId,internetMessageId,subject,from,receivedDateTime,bodyPreview,parentFolderId&$orderby=receivedDateTime%20desc&$top=100", 2000);
  const mapa = await emailsDosClientes();
  const linhas = [];
  for (const m of msgs) {
    if (!m || fora.has(m.parentFolderId)) continue;
    const de = String((m.from && m.from.emailAddress && m.from.emailAddress.address) || "").toLowerCase();
    if (!de || de === cx) continue;
    resumo.lidas++;
    const ids = ignorado(de, ignorar) || AUTOMATICA.test(String(m.subject || "")) ? [] : (mapa.get(de) || []);
    const classificacao = ids.length === 1 ? "cliente" : (ids.length > 1 ? "a_identificar" : "outros");
    linhas.push({
      id: hash(m.internetMessageId || m.id).slice(0, 32),
      graph_id: m.id,
      conversation_id: m.conversationId || null,
      internet_message_id: String(m.internetMessageId || "").slice(0, 500),
      caixa: cx,
      pasta: nomes[m.parentFolderId] || "Subpasta",
      de,
      de_nome: String((m.from && m.from.emailAddress && m.from.emailAddress.name) || "").slice(0, 200),
      assunto: String(m.subject || "").slice(0, 500),
      recebido_em: m.receivedDateTime,
      preview: String(m.bodyPreview || "").replace(/\s+/g, " ").slice(0, 500),
      customer_id: ids.length === 1 ? ids[0] : null,
      customer_ids: ids.slice(0, 20),
      classificacao,
      status: classificacao === "outros" ? "ignorada" : "pendente"
    });
  }
  // Só as novas: as que já existem mantêm o status (respondida/resolvida) e o cliente escolhido.
  const existentes = new Set();
  for (let i = 0; i < linhas.length; i += 200) {
    const r = await sb().from(TABELA).select("id").in("id", linhas.slice(i, i + 200).map((l) => l.id));
    if (r.error) throw new Error("Banco: " + r.error.message + (/does not exist|relation/i.test(r.error.message) ? " (aplique a migração 202612051200_caixa_recebimentos.sql)" : ""));
    (r.data || []).forEach((x) => existentes.add(x.id));
  }
  const novas = linhas.filter((l) => !existentes.has(l.id));
  for (const l of novas) {
    if (l.customer_id) { try { l.operador = await operadorDe(l.customer_id); } catch (e) {} }
    if (l.classificacao === "cliente") resumo.clientes++;
    else if (l.classificacao === "a_identificar") resumo.aIdentificar++;
    else resumo.outros++;
  }
  for (let i = 0; i < novas.length; i += 200) {
    const r = await sb().from(TABELA).upsert(novas.slice(i, i + 200), { onConflict: "id", ignoreDuplicates: true });
    if (r.error) throw new Error("Banco não gravou as mensagens: " + r.error.message);
  }
  resumo.novas = novas.length;

  // Ocorrência "Receptivo" na ficha de cada mensagem nova de cliente (mesmo id da resposta a envio da Central: não duplica).
  for (const l of novas.filter((x) => x.classificacao === "cliente")) {
    try {
      const linha = {
        id: "central-email-resp-" + hash(l.graph_id).slice(0, 16),
        customer_id: l.customer_id,
        date: l.recebido_em,
        author: "Cliente (e-mail)",
        text: ("E-MAIL DO CLIENTE (" + l.de + ") NA CAIXA " + cx.toUpperCase() + ". ASSUNTO: " + l.assunto + ". " + l.preview).slice(0, 1800),
        canal: "E-mail",
        iniciativa: "Receptivo",
        reminder: "",
        promise_status: "Pendente",
        promise_date: hojeIso(),
        sale_id: null,
        receivable_bill_id: null,
        pinned: false,
        origem: "caixa-recebimentos",
        updated_at: l.recebido_em,
        extra: Object.assign({ caixaMensagemId: l.id, respostaDe: l.de }, l.operador ? { operadorRetorno: l.operador } : {})
      };
      const r = await sb().from("customer_notes").upsert(linha, { onConflict: "id", ignoreDuplicates: true });
      if (r && r.error) console.warn("[caixa-recebimentos] ocorrência " + r.error.message);
    } catch (e) {}
  }

  // Respondidas pelo Outlook: mensagem em Itens Enviados na mesma conversa, enviada depois da do cliente.
  const filtroEnv = encodeURIComponent("sentDateTime ge " + desde);
  const enviadas = await graphGetCaixa(cx, "/mailFolders/sentitems/messages?$filter=" + filtroEnv + "&$select=conversationId,sentDateTime&$top=100", 2000);
  const ultimaResposta = new Map();
  enviadas.forEach((e) => {
    if (!e || !e.conversationId) return;
    const t = Date.parse(e.sentDateTime) || 0;
    if (t > (ultimaResposta.get(e.conversationId) || 0)) ultimaResposta.set(e.conversationId, t);
  });
  const conversas = [...ultimaResposta.keys()];
  for (let i = 0; i < conversas.length; i += 100) {
    const r = await sb().from(TABELA).select("id, conversation_id, recebido_em").eq("status", "pendente").in("conversation_id", conversas.slice(i, i + 100));
    if (r.error) throw new Error(r.error.message);
    for (const p of r.data || []) {
      const t = ultimaResposta.get(p.conversation_id);
      if (t && t > Date.parse(p.recebido_em)) {
        await sb().from(TABELA).update({ status: "respondida", respondido_em: new Date(t).toISOString(), respondido_por: "Outlook" }).eq("id", p.id).eq("status", "pendente");
        resumo.respondidasOutlook++;
      }
    }
  }
  await gravarConfig("caixa_recebimentos_estado", Object.assign({}, estado, { ultimaEm: agora.toISOString(), ultimoResumo: resumo }));
  return resumo;
}

/* ---------- ações da tela ---------- */
async function listar(o) {
  const dias = Math.min(60, Math.max(1, Number(o && o.dias) || 15));
  const desde = new Date(Date.now() - dias * 86400000).toISOString();
  const classes = o && o.outros ? ["cliente", "a_identificar", "outros"] : ["cliente", "a_identificar"];
  const r = await sb().from(TABELA).select("id, conversation_id, caixa, pasta, de, de_nome, assunto, recebido_em, preview, customer_id, customer_ids, classificacao, status, operador, respondido_em, respondido_por, extra")
    .in("classificacao", classes).or("status.eq.pendente,recebido_em.gte." + desde).order("recebido_em", { ascending: false }).limit(400);
  if (r.error) throw new Error(r.error.message + (/does not exist|relation/i.test(r.error.message) ? " (aplique a migração 202612051200_caixa_recebimentos.sql)" : ""));
  const lista = r.data || [];
  const ids = [...new Set(lista.flatMap((m) => (m.customer_ids || []).concat(m.customer_id ? [m.customer_id] : [])))];
  const nomes = {};
  for (let i = 0; i < ids.length; i += 300) {
    const c = await sb().from("sienge_customers").select("id, name").in("id", ids.slice(i, i + 300));
    (c.data || []).forEach((x) => { nomes[String(x.id)] = x.name; });
  }
  const estado = await lerConfig("caixa_recebimentos_estado");
  return { caixa: caixa(), ultimaEm: estado.ultimaEm || null, nomes, mensagens: lista };
}

async function lerMensagem(id) {
  const r = await sb().from(TABELA).select("*").eq("id", String(id)).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  if (!r.data) throw new Error("Mensagem não encontrada.");
  return r.data;
}

function esc(v) {
  return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

async function responderCliente(o, quem) {
  const texto = String((o && o.texto) || "").trim();
  if (!texto) throw new Error("Escreva a resposta.");
  if (texto.length > 8000) throw new Error("Resposta grande demais.");
  const m = await lerMensagem(o.id);
  if (m.caixa === "whatsapp-dommus") return responderWhatsDommus(m, texto, quem);
  const cx = conferirCaixa();
  await responderMensagem(cx, m.graph_id, "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;\">" + esc(texto).replace(/\r?\n/g, "<br>") + "</div>");
  const em = new Date().toISOString();
  await sb().from(TABELA).update({ status: "respondida", respondido_em: em, respondido_por: quem }).eq("id", m.id);
  if (m.customer_id) {
    await sb().from("customer_notes").upsert({
      id: "caixa-rec-resp-" + m.id + "-" + Date.now().toString(36),
      customer_id: m.customer_id, date: em, author: quem,
      text: ("RESPOSTA ENVIADA PELO INTEGRA AO E-MAIL DO CLIENTE (" + m.de + "), ASSUNTO \"" + m.assunto + "\": " + texto).slice(0, 1800),
      canal: "E-mail", iniciativa: "Ativo", reminder: "", promise_status: null, promise_date: null,
      sale_id: null, receivable_bill_id: null, pinned: false, origem: "caixa-recebimentos", updated_at: em,
      extra: { caixaMensagemId: m.id }
    }, { onConflict: "id", ignoreDuplicates: true });
  }
  return { ok: true };
}

// Resposta no WhatsApp do Conecta (o cliente acabou de escrever: a janela de 24h da Meta está aberta para texto livre).
async function responderWhatsDommus(m, texto, quem) {
  const dommus = require("../../lib/dommus");
  const atId = m.extra && m.extra.dommusAtendimentoId;
  if (!atId) throw new Error("Atendimento do Conecta não encontrado nesta mensagem.");
  const r = await dommus.enviarTexto(atId, texto);
  const em = new Date().toISOString();
  await sb().from(TABELA).update({ status: "respondida", respondido_em: em, respondido_por: quem }).eq("id", m.id);
  if (m.customer_id) {
    await sb().from("customer_notes").upsert({
      id: "dommus-" + String((r && r.id) || ("txt-" + m.id + "-" + Date.now().toString(36))),
      customer_id: m.customer_id, date: em, author: quem,
      text: ("RESPOSTA ENVIADA PELO INTEGRA NO WHATSAPP (CONECTA DOMMUS): " + texto).slice(0, 1800),
      canal: "WhatsApp Dommus", iniciativa: "Ativo", reminder: "", promise_status: null, promise_date: null,
      sale_id: null, receivable_bill_id: null, pinned: false, origem: "dommus-resposta", updated_at: em,
      extra: { dommusAtendimentoId: atId, caixaMensagemId: m.id }
    }, { onConflict: "id", ignoreDuplicates: true });
  }
  return { ok: true };
}

async function resolver(o, quem) {
  const m = await lerMensagem(o.id);
  const r = await sb().from(TABELA).update({ status: "resolvida", respondido_em: new Date().toISOString(), respondido_por: quem, extra: Object.assign({}, m.extra || {}, { resolvidoSemResposta: true }) }).eq("id", m.id);
  if (r.error) throw new Error(r.error.message);
  return { ok: true };
}

async function identificar(o, admin) {
  const m = await lerMensagem(o.id);
  const cid = String((o && o.customerId) || "").replace(/\D/g, "");
  if (!cid) throw new Error("Escolha o cliente.");
  if (!admin && (m.customer_ids || []).indexOf(cid) < 0) throw new Error("Este e-mail não é de um cliente com esse código.");
  let operador = "";
  try { operador = await operadorDe(cid); } catch (e) {}
  const r = await sb().from(TABELA).update({ customer_id: cid, classificacao: "cliente", status: m.status === "ignorada" ? "pendente" : m.status, operador }).eq("id", m.id);
  if (r.error) throw new Error(r.error.message);
  return { ok: true };
}

// Teste (administrador): lê a Entrada, a lista de pastas e os Itens Enviados da caixa e diz o que falta liberar.
async function testar() {
  const saida = { caixa: caixa(), liberadaNoIntegra: false, entrada: "", pastas: "", enviados: "", envio: "" };
  if (!graphMailConfigured()) { saida.entrada = "O e-mail do Microsoft 365 não está configurado na Vercel."; return saida; }
  saida.liberadaNoIntegra = caixasPermitidas().indexOf(saida.caixa) >= 0;
  if (!saida.liberadaNoIntegra) { saida.entrada = "Inclua " + saida.caixa + " em GRAPH_MAILBOXES_EXTRAS na Vercel."; return saida; }
  const tentar = async (campo, caminho, rot) => {
    try { const r = await graphGetCaixa(saida.caixa, caminho, 1); saida[campo] = "OK" + (rot ? rot(r) : ""); } catch (e) { saida[campo] = "Falhou: " + String((e && e.message) || e).slice(0, 200); }
  };
  await tentar("entrada", "/mailFolders/inbox?$select=displayName,totalItemCount", (r) => " (" + (r && r.totalItemCount) + " mensagens)");
  await tentar("pastas", "/mailFolders?$top=100&$select=displayName", (r) => " (" + (Array.isArray(r) ? r.length : 0) + " pastas)");
  await tentar("enviados", "/mailFolders/sentitems/messages?$top=1&$select=sentDateTime", (r) => (Array.isArray(r) && r[0] ? " (último em " + r[0].sentDateTime + ")" : " (vazio)"));
  saida.envio = "A resposta usa a permissão Mail.Send, a mesma dos e-mails da Central (não é testada aqui para não mandar e-mail).";
  return saida;
}

async function quemE(req) {
  return String(req.integraEmail || "").toLowerCase() || "Integra";
}

async function souAdmin(req) {
  // Perfil ADMINISTRADOR ou "Assumir como administrador" ligado (lib/integra-auth.adminDoPedido).
  try { return await require("../../lib/integra-auth").adminDoPedido(req); } catch (e) { return false; }
}

async function handler(req, res) {
  const rotina = /caixa-recebimentos-rotina/.test(String(req.url || ""));
  if (rotina) {
    if (!cronAutorizado(req)) return responder(res, 401, { error: "Rotina não autorizada." });
    // 23/12/2026: vigia da rotina de avisos (se ela parar, os alertas das outras rotinas não chegam).
    try { await require("../../lib/rotinas-saude").alertarVigia(); } catch (e) { console.warn("[caixa-recebimentos] vigia: " + e.message); }
    let resumo; const t0 = Date.now();
    try { resumo = await sincronizar(); } catch (e) { return responder(res, 502, { error: String((e && e.message) || e).slice(0, 300) }); }
    // 24/12/2026: amostra diária dos últimos reparcelamentos do Sienge (só leitura) para conferir as regras do Integra.
    let remade = null;
    const resta = 48000 - (Date.now() - t0);
    if (resta > 12000) try { remade = await require("../../lib/remade-amostra").rodar({ orcamentoMs: resta - 6000 }); } catch (e) { remade = { erro: String(e.message || e).slice(0, 200) }; console.warn("[caixa-recebimentos] remade-amostra: " + e.message); }
    return responder(res, 200, { ok: true, resumo, remade });
  }
  if (String(req.method || "").toUpperCase() !== "POST") return responder(res, 405, { error: "Use POST." });
  let corpo;
  try { corpo = await lerCorpo(req); } catch (e) { return responder(res, 400, { error: e.message }); }
  try {
    const acao = String(corpo.acao || "listar");
    const quem = await quemE(req);
    if (acao === "listar") {
      const admin = await souAdmin(req);
      return responder(res, 200, Object.assign(await listar({ dias: corpo.dias, outros: admin && corpo.outros }), { admin }));
    }
    if (acao === "sincronizar") return responder(res, 200, { ok: true, resumo: await sincronizar({ dias: (await souAdmin(req)) ? corpo.dias : 0 }) });
    if (acao === "responder") return responder(res, 200, await responderCliente(corpo, quem));
    if (acao === "resolver") return responder(res, 200, await resolver(corpo, quem));
    if (acao === "identificar") return responder(res, 200, await identificar(corpo, await souAdmin(req)));
    if (acao === "ler") {
      const m = await lerMensagem(corpo.id);
      let texto = "";
      try { texto = await lerTextoMensagem(m.caixa || caixa(), m.graph_id); } catch (e) { texto = m.preview || ""; }
      return responder(res, 200, { texto: String(texto || "").slice(0, 20000) });
    }
    if (acao === "testar") {
      if (!(await souAdmin(req))) return responder(res, 403, { error: "Só o administrador testa a caixa." });
      return responder(res, 200, await testar());
    }
    return responder(res, 400, { error: "Ação desconhecida." });
  } catch (e) {
    return responder(res, 502, { error: String((e && e.message) || e).slice(0, 300) });
  }
}

module.exports = handler;
module.exports.sincronizar = sincronizar;
module.exports._ignorado = ignorado;
module.exports._AUTOMATICA = AUTOMATICA;
