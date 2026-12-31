/* Central de e-mail: envio automático das réguas ligadas.
   O navegador (quando a fila do dia fica pronta) manda, por cliente da régua, só os DADOS:
   id do template, cliente, título, valores das variáveis e parcelas vencidas.
   O servidor:
   - lê o template no banco e só envia se estiver aprovado e com a régua ligada;
   - monta o assunto e o texto a partir do template aprovado (o navegador não manda texto pronto);
   - descobre o destinatário: e-mail do cliente no Sienge ou o e-mail fixo do template, e a cópia do template;
   - anexa o extrato em PDF do Sienge quando o template tem {{extrato}};
   - envia pela caixa do Microsoft 365 configurada (GRAPH_MAILBOX, a mesma do Rydoo);
   - registra em central_email_envios: no máximo um e-mail por régua, por cliente e título, por dia. */
const https = require("https");
const DOMMUS_EM_BREVE = false;
const { graphMailConfigured, sendMail } = require("../../lib/graph-mail");
const { dados, tabela } = require("../../lib/dados-servidor");
const { supabaseAdmin } = require("../../lib/supabase-admin");
// Modelo visual (HTML) escolhido no template: o mesmo arquivo monta a prévia no navegador.
const modelos = require("../../js/nucleo/central-email-modelos.js");
// Janela de envio (dias úteis e horário): o mesmo arquivo decide no navegador.
const janela = require("../../js/nucleo/central-email-janela.js");
// WeSend (CTD Digital): template marcado "Enviar pela WeSend" sai por ela, com carimbo do tempo.
const wesend = require("../../lib/wesend");
// Público adimplentes/quitados/ativos: Posição de Estoque (batimento fechado e classe do cliente).
const publicoEstoque = require("./central-email-publico");
// Boleto da cobrança (só inadimplentes): 2ª via válida (28 dias) ou gerado da parcela vencida mais antiga.
const boletoCobranca = require("../../lib/boleto-cobranca");
// Cota mensal da WeSend (e-mail e WhatsApp): medidor, alerta e bloqueio.
const wesendCota = require("../../lib/wesend-cota");
// WeSend WhatsApp: a NEX também por WhatsApp (template aprovado na plataforma), com os 3 selos de tempo.
const wesendWhats = require("../../lib/wesend-whats");
// 31/12/2026 (Israel): intervalo mínimo entre comunicados de cobrança e prioridade entre as réguas.
const prioridade = require("../../js/nucleo/central-email-prioridade.js");

const SIENGE = "https://api.sienge.com.br/mouraleite/public/api/v1";
const MAX_ITENS = 8;
// Mesmo número de FILA_QUEUE_GROUPS.REENVIAR_JURIDICO. Depois deste envio a fila troca a tag.
const TAG_REENVIAR_JURIDICO = 8.5;
// A régua dispara uma vez, no dia em que o atraso bate com os dias do template. Se o mesmo template já foi para o
// mesmo cliente/título ONTEM, não manda de novo hoje: é a carteira do dia anterior (navegador aberto na virada do dia),
// e no dia seguinte o atraso já seria X+1. Se o título voltar a cumprir a regra depois, o e-mail sai normalmente.
const DIAS_SEM_REPETIR = 1;
const EMAIL_OK = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;

function responder(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    const partes = [];
    let total = 0;
    req.on("data", (c) => {
      total += c.length;
      // Com a NEX em PDF (base64) o pedido cresce; a Vercel aceita até 4,5 MB.
      if (total > 4 * 1024 * 1024) { reject(new Error("Pedido grande demais.")); req.destroy(); return; }
      partes.push(c);
    });
    req.on("end", () => {
      try { resolve(JSON.parse(Buffer.concat(partes).toString("utf8") || "{}")); } catch (e) { reject(new Error("JSON inválido.")); }
    });
    req.on("error", reject);
  });
}

function http(url, opts, corpo, saltos) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request({ hostname: u.hostname, path: u.pathname + u.search, method: (opts && opts.method) || "GET", headers: (opts && opts.headers) || {}, timeout: 25000 }, (r) => {
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location && (saltos || 0) < 4) {
        r.resume();
        resolve(http(new URL(r.headers.location, url).toString(), { headers: {} }, null, (saltos || 0) + 1));
        return;
      }
      const partes = [];
      r.on("data", (c) => partes.push(c));
      r.on("end", () => resolve({ status: r.statusCode, headers: r.headers, buffer: Buffer.concat(partes) }));
    });
    req.on("timeout", () => req.destroy(new Error("tempo esgotado")));
    req.on("error", reject);
    if (corpo) req.write(corpo);
    req.end();
  });
}

/* ---------- banco (Supabase, service role) ---------- */
async function lerTemplates() {
  const snap = await dados().DadosNucleo.lerConfig("central_email");
  const cfg = snap.exists() ? snap.data() : null;
  return (cfg && Array.isArray(cfg.templates)) ? cfg.templates : [];
}

function lerEnvio(id) {
  return tabela("central_email_envios").obter(id);
}

function gravarEnvio(id, obj) {
  return tabela("central_email_envios").gravar(id, obj);
}

// Depois do e-mail da régua "Reenviar jurídico", a fila troca a tag do cliente/título (acordo_email_tag).
function gravarAcordoTag(customerId, titulo, em) {
  return tabela("acordo_email_tag").gravar(customerId + "_" + titulo, {
    customerId, titulo, tag: "Acordo Judicial - Alterar p/ Sub judice Sienge", em: em || new Date().toISOString()
  });
}

// Lê um envio pelo caminho "central_email_envios/<id>" (null se não existir).
function lerDoc(caminho) {
  return lerEnvio(String(caminho).split("/").pop());
}

// Atualiza só os campos informados de um envio que já existe (fusão com o que está gravado).
// Unidade do título gravada no aviso interno do distrato (empreendimentoId + unidade). Vazio se não houver.
async function rotuloUnidadeDoTitulo(titulo) {
  const t = String(titulo || "").replace(/\D/g, "");
  if (!t) return "";
  try {
    const { data } = await supabaseAdmin().from("configuracoes").select("valor").eq("chave", "comunicados/distrato_aviso_enviados/" + t).maybeSingle();
    const v = (data && data.valor) || {};
    return v.empreendimentoId && v.unidade ? String(v.empreendimentoId) + " - " + String(v.unidade) : "";
  } catch (e) { return ""; }
}

async function gravarCampos(caminho, obj) {
  const id = String(caminho).split("/").pop();
  const atual = await lerEnvio(id);
  if (!atual) return false;
  await tabela("central_email_envios").gravar(id, obj, { merge: true });
  return true;
}

const DIAS_RETORNO_PADRAO = 5;

// Dias até o retorno: o do template; sem ele, o {{retorno:N}} do texto; sem nenhum, 5.
function diasRetornoDo(t) {
  const n = Number(t && t.diasRetorno);
  if (Number.isFinite(n) && n >= 0) return Math.min(90, Math.round(n));
  const m = /\{\{retorno:(\d+)\}\}/.exec(String((t && t.corpo) || "") + String((t && t.assunto) || ""));
  return m ? Math.min(90, Number(m[1])) : DIAS_RETORNO_PADRAO;
}

function isoMais(diaIso, dias) {
  const d = new Date(diaIso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + (Number(dias) || 0));
  return d.toISOString().slice(0, 10);
}

/* Ocorrência do disparo automático em Ocorrências e Promessas (tabela customer_notes, uma linha por nota).
   A data de retorno vai em promise_date com promise_status "Pendente": até lá a Agenda não põe o título na fila nova
   do operador. Sem iniciativa, não conta como contato do operador. O id fixo por envio não deixa duplicar. */
async function gravarOcorrenciaEnvio(o) {
  o = Object.assign({ em: new Date().toISOString() }, o);
  const linha = {
    id: "central-email-" + o.envioId,
    customer_id: String(o.customerId),
    date: o.em,
    author: "Central de e-mail (automático)",
    text: ((o.teste ? "TESTE DA WESEND (NÃO VALE COMO NOTIFICAÇÃO DO CLIENTE): " : "") + "E-MAIL AUTOMÁTICO DA RÉGUA \"" + o.templateNome + "\" ENVIADO" + (o.wesend ? " PELA WESEND (COM CARIMBO DO TEMPO)" : "")
      + " PARA " + o.para + ". ASSUNTO: " + o.assunto
      + (o.nex ? ". NOTIFICAÇÃO EXTRAJUDICIAL (NEX) ANEXADA EM PDF" : "") + (o.carta ? ". " + o.carta : "")
      + (o.boleto ? (o.boleto.gerado ? ". BOLETO GERADO PELO INTEGRA" : ". BOLETO VÁLIDO ANEXADO") + " COM VENCIMENTO EM " + dataBr(o.boleto.vencimento)
        + (o.boleto.linha ? " (LINHA " + o.boleto.linha + ")" : "") : "")
      + (o.retorno ? ". RETORNO EM " + dataBr(o.retorno) : "") + (o.operador && o.retorno ? " PARA " + String(o.operador).toUpperCase() : "") + ".").slice(0, 1500),
    canal: o.wesend ? (o.nex ? "E-mail WeSend (NEX)" : "E-mail WeSend") : "E-mail automático",
    iniciativa: null,
    reminder: "",
    promise_status: o.retorno ? "Pendente" : null,
    promise_date: o.retorno || null,
    sale_id: String(o.titulo),
    receivable_bill_id: String(o.titulo),
    pinned: false,
    origem: "central-email",
    updated_at: o.em,
    // operadorRetorno: dono da carteira; Ocorrências e Promessas mostra o retorno na agenda dele (o autor segue automático,
    // para não contar como contato do operador).
    extra: Object.assign({ centralEmailEnvioId: o.envioId }, o.operador ? { operadorRetorno: String(o.operador) } : {},
      o.boleto ? { boleto: { linha: o.boleto.linha, vencimento: o.boleto.vencimento, gerado: !!o.boleto.gerado } } : {})
  };
  const r = await supabaseAdmin().from("customer_notes").upsert(linha, { onConflict: "id", ignoreDuplicates: true });
  if (r && r.error) throw new Error("Banco não gravou a ocorrência: " + r.error.message);
  return linha;
}

// Envios de um período (dia de/até, AAAA-MM-DD), para o acompanhamento e para casar as confirmações.
function enviosDoPeriodo(de, ate, limite) {
  return tabela("central_email_envios").listar({
    filtros: [["dia", "gte", de], ["dia", "lte", ate]],
    limite: Math.min(Number(limite) || 3000, 5000)
  });
}

// Frequência do template: "unico" = uma vez por cliente/título, em qualquer data; "recorrente" = intervalo mínimo
// (intervaloDias, padrão 1 = o comportamento antigo de não repetir no dia seguinte).
function frequenciaDe(t) {
  return t && t.frequencia === "unico" ? "unico" : "recorrente";
}

function intervaloDe(t) {
  const n = Math.round(Number(t && t.intervaloDias));
  return Number.isFinite(n) && n >= 1 ? Math.min(365, n) : DIAS_SEM_REPETIR;
}

function publicoDe(t) {
  const p = (t && t.publico && typeof t.publico === "object") ? t.publico : {};
  return ["adimplentes", "quitados", "ativos"].includes(p.situacao) ? p.situacao : "inadimplentes";
}

/* Cartas que saem por um ato no contrato (não pela régua): suspensão (Efetivar suspensão) e, desde 21/12/2026,
   CEC (Gerar CEC). O PDF vem do navegador em item.cartaPdf, sai sempre pela WeSend e o WhatsApp leva o mesmo PDF. */
const CARTAS = {
  suspensao: { nome: "Carta de suspensão ", rotulo: "suspensão", acao: "ao efetivar a suspensão do contrato", ocorrencia: "CARTA DE SUSPENSÃO DO CONTRATO ANEXADA EM PDF", doc: "CARTA DE SUSPENSÃO DO CONTRATO", docCurto: "SUSPENSÃO" },
  cec: { nome: "Comunicacao de efetivacao de cancelamento ", rotulo: "CEC", acao: "ao gerar a CEC (Comunicação de Efetivação de Cancelamento)", ocorrencia: "COMUNICAÇÃO DE EFETIVAÇÃO DE CANCELAMENTO (CEC) ANEXADA EM PDF", doc: "COMUNICAÇÃO DE EFETIVAÇÃO DE CANCELAMENTO (CEC)", docCurto: "CEC" }
};

// 18/12/2026: eventos da jornada (compra: emissão do contrato; quitação: última parcela paga).
const EVENTOS = ["compra", "quitacao"];
function gatilhoDe(t) {
  if (t && EVENTOS.indexOf(t.gatilho) >= 0) return t.gatilho;
  if (publicoDe(t) === "inadimplentes" && t && CARTAS[t.gatilho]) return t.gatilho;
  return publicoDe(t) !== "inadimplentes" || (t && t.gatilho === "manual") ? "manual" : "dias_vencido";
}

/* Janela do evento: dias depois do evento (diasEvento) e até 7 dias para trás, para não perder o evento de um dia
   em que a régua não rodou; nunca antes do dia em que o template foi aprovado (não manda para a base antiga). */
function janelaEvento(t, hoje) {
  const d = Math.max(0, Math.min(365, Math.round(Number(t && t.diasEvento) || 0)));
  const menos = (n) => new Date(Date.parse(hoje + "T12:00:00Z") - n * 86400000).toISOString().slice(0, 10);
  const ate = menos(d);
  let de = menos(d + 7);
  const apr = String((t && (t.ligadoEm || t.aprovadoEm)) || "").slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(apr) && apr > de) de = apr;
  return { de, ate };
}

// Último envio feito deste template para o cliente/título antes de hoje que ainda bloqueia um novo (null se não houver).
async function enviadoAntes(templateId, customerId, titulo, hoje, t) {
  const unico = frequenciaDe(t) === "unico";
  const filtros = [["template_id", "eq", String(templateId)], ["customer_id", "eq", String(customerId)], ["titulo", "eq", String(titulo)],
    ["dia", "lt", hoje], ["status", "eq", "enviado"]];
  if (!unico) {
    const limite = new Date(Date.parse(hoje + "T12:00:00Z") - intervaloDe(t) * 86400000).toISOString().slice(0, 10);
    filtros.push(["dia", "gte", limite]);
  }
  const lista = await tabela("central_email_envios").listar({ filtros, limite: unico ? 1 : 200 });
  const antes = lista.filter((x) => x && x.status === "enviado" && !x.teste).sort((a, b) => String(b.dia).localeCompare(String(a.dia)));
  return antes[0] || null;
}

/* 31/12/2026 (Israel): config da régua (intervalo mínimo e prioridade), em configuracoes "config/central_email_regua". */
async function lerConfigRegua() {
  try {
    const snap = await dados().DadosNucleo.lerConfig("central_email_regua");
    return prioridade.config(snap && snap.exists() ? snap.data() : null);
  } catch (e) {
    return prioridade.config(null);
  }
}

/** Comunicado de cobrança (template para inadimplentes, enviado ao cliente) já enviado a este cliente há menos de
    `intervalo` dias, de qualquer contrato; null se não houver. Teste não conta. */
async function comunicadoRecente(customerId, hoje, intervalo, templates) {
  if (!(Number(intervalo) > 0)) return null;
  const limite = new Date(Date.parse(hoje + "T12:00:00Z") - (Number(intervalo) - 1) * 86400000).toISOString().slice(0, 10);
  const lista = await tabela("central_email_envios").listar({
    filtros: [["customer_id", "eq", String(customerId)], ["dia", "gte", limite], ["dia", "lte", hoje], ["status", "eq", "enviado"]],
    limite: 200
  });
  const porId = {};
  (templates || []).forEach((x) => { if (x && x.id != null) porId[String(x.id)] = x; });
  const cobranca = (v) => {
    const tv = porId[String(v.templateId || v.template_id || "")];
    return !tv || (publicoDe(tv) === "inadimplentes" && tv.destino !== "fixo");
  };
  const ok = (lista || []).filter((v) => v && v.status === "enviado" && !v.teste && cobranca(v))
    .sort((a, b) => String(b.dia).localeCompare(String(a.dia)));
  return ok[0] || null;
}

/* Rastreio de abertura: uma imagem 1x1 aponta para /api/email-aberto com o id do envio e uma assinatura
   (HMAC com o CRON_SECRET), para ninguém marcar abertura de outro envio só trocando o id. */
function tokenAbertura(id) {
  const segredo = process.env.CRON_SECRET || "";
  if (!segredo) return "";
  return require("crypto").createHmac("sha256", segredo).update("abertura:" + id).digest("hex").slice(0, 24);
}

function baseUrl(req) {
  const h = (req && req.headers) || {};
  const host = String(h["x-forwarded-host"] || h.host || "").split(",")[0].trim();
  return /^[a-z0-9.-]+(:\d+)?$/i.test(host) ? "https://" + host : "";
}

/* ---------- Sienge ---------- */
function siengeAuth() {
  return "Basic " + Buffer.from((process.env.SIENGE_API_USER || "") + ":" + (process.env.SIENGE_API_PASSWORD || "")).toString("base64");
}

// 429 = limite de chamadas do Sienge (a Fila e outras telas usam a mesma conta): espera e tenta de novo,
// respeitando o Retry-After quando vier (até 15 s por espera; 3 novas tentativas).
async function siengeJson(caminho) {
  const esperas = [2000, 5000, 10000];
  let r;
  for (let i = 0; ; i++) {
    r = await http(SIENGE + caminho, { headers: { Authorization: siengeAuth(), Accept: "application/json" } });
    if ((r.status !== 429 && r.status !== 503) || i >= esperas.length) break;
    const ra = Number(r.headers && (r.headers["retry-after"] || r.headers["Retry-After"]));
    const ms = Number.isFinite(ra) && ra > 0 ? Math.min(15000, ra * 1000) : esperas[i];
    await new Promise((ok) => setTimeout(ok, ms));
  }
  if (r.status !== 200) {
    throw new Error(r.status === 429
      ? "O Sienge está com limite de chamadas no momento (429). Tente de novo em 1 minuto."
      : "Sienge respondeu " + r.status + " em " + caminho.split("?")[0]);
  }
  return JSON.parse(r.buffer.toString("utf8"));
}

// E-mail sempre lido do cadastro do Sienge na hora do envio (nunca da cópia do banco).
async function emailDoCliente(customerId) {
  const c = await siengeJson("/customers/" + encodeURIComponent(customerId));
  return String((c && c.email) || "").split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter((e) => EMAIL_OK.test(e));
}

async function extratoPdf(customerId, titulo) {
  const j = await siengeJson("/customer-financial-statements/pdf?customerId=" + encodeURIComponent(customerId)
    + "&billReceivableId=" + encodeURIComponent(titulo) + "&includeSubJudice=true&includeRemadeInstallments=N&includeRenegotiation=N");
  const url = j && j.results && j.results[0] && (j.results[0].urlReport || j.results[0].value);
  if (!url || !/^https:\/\/[a-z0-9.-]+\.sienge\.com\.br\//i.test(url)) throw new Error("O Sienge não gerou o extrato.");
  const r = await http(url, {});
  if (r.status !== 200 || r.buffer.slice(0, 5).toString() !== "%PDF-") throw new Error("Não foi possível baixar o extrato.");
  if (r.buffer.length > 8 * 1024 * 1024) throw new Error("O extrato passa de 8 MB.");
  return r.buffer;
}

/* ---------- texto ---------- */
function agoraBrasil() {
  const p = {};
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false })
    .formatToParts(new Date()).forEach((x) => { p[x.type] = x.value; });
  return { dia: p.year + "-" + p.month + "-" + p.day, hora: Number(p.hour) % 24 };
}

function esc(v) {
  return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function dataBr(iso) {
  const p = String(iso || "").slice(0, 10).split("-");
  return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : "";
}

function dataMais(dias) {
  const d = new Date(Date.now() + (Number(dias) || 0) * 86400000);
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
}

// Linha digitável com os pontos e espaços de costume (47 dígitos).
function linhaFormatada(l) {
  const n = String(l || "").replace(/\D/g, "");
  if (n.length !== 47) return n;
  return n.slice(0, 5) + "." + n.slice(5, 10) + " " + n.slice(10, 15) + "." + n.slice(15, 21) + " " + n.slice(21, 26) + "." + n.slice(26, 32) + " " + n.slice(32, 33) + " " + n.slice(33);
}

function money(n) {
  return "R$ " + (Number(n) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const CAMPOS = ["primeiro_nome", "nome", "unidade", "empreendimento", "cidade", "vencimento", "texto_abertas", "ordinal_proxima", "vencimento_proxima", "ultimo_pagamento", "titulo", "contrato", "data_compra", "data_quitacao", "dias_atraso", "data_entrega_nex", "data_fim_prazo", "data_cancelamento", "prazo_dias", "vencimento_sinal"];
const TEXTO_EXTRATO = "Segue em anexo o extrato financeiro atualizado.";

function quadroHtml(parcelas) {
  const lista = (Array.isArray(parcelas) ? parcelas : []).slice(0, 60);
  if (!lista.length) return "";
  const td = "padding:6px 10px;border:1px solid #d1d5db;font-size:13px;";
  const th = td + "background:#105436;color:#ffffff;text-align:left;";
  let tSem = 0;
  let tCor = 0;
  const linhas = lista.map((p) => {
    const sem = Number(p.semJuros) || 0;
    const cor = Number(p.corrigido) || sem;
    tSem += sem;
    tCor += cor;
    // Sem a coluna Parcela (número e tipo): o cliente vê vencimento, atraso e valores.
    return "<tr>"
      + "<td style=\"" + td + "\">" + esc(dataBr(p.vencimento)) + "</td>"
      + "<td style=\"" + td + "text-align:right;\">" + esc(String(Math.max(0, Math.round(Number(p.dias) || 0)))) + "</td>"
      + "<td style=\"" + td + "text-align:right;\">" + esc(money(sem)) + "</td>"
      + "<td style=\"" + td + "text-align:right;\">" + esc(money(cor)) + "</td></tr>";
  }).join("");
  return "<table style=\"border-collapse:collapse;margin:8px 0;\"><thead><tr>"
    + "<th style=\"" + th + "\">Vencimento</th><th style=\"" + th + "\">Dias em atraso</th>"
    + "<th style=\"" + th + "\">Valor sem juros</th><th style=\"" + th + "\">Valor corrigido</th></tr></thead><tbody>" + linhas
    + "<tr><td colspan=\"2\" style=\"" + td + "font-weight:bold;\">Total</td><td style=\"" + td + "text-align:right;font-weight:bold;\">" + esc(money(tSem))
    + "</td><td style=\"" + td + "text-align:right;font-weight:bold;\">" + esc(money(tCor)) + "</td></tr></tbody></table>";
}

function valores(ctx, hora) {
  const v = {};
  CAMPOS.forEach((k) => { v[k] = String((ctx && ctx[k]) == null || (ctx && ctx[k]) === "" ? "—" : ctx[k]).slice(0, 300); });
  v.saudacao = hora < 12 ? "Bom dia" : (hora < 18 ? "Boa tarde" : "Boa noite");
  return v;
}

function montarAssunto(texto, v) {
  let s = String(texto || "").replace(/\{\{retorno:(\d+)\}\}/g, (_, n) => dataMais(n));
  s = modelos.semBlocos(s.split("{{quadro_parcelas}}").join("").split("{{extrato}}").join(""));
  Object.keys(v).forEach((k) => { s = s.split("{{" + k + "}}").join(v[k]); });
  // Título não tem negrito: tira os asteriscos de **trecho**.
  s = s.replace(/\*\*([^*\r\n]+?)\*\*/g, "$1");
  return s.replace(/[\r\n]+/g, " ").trim().slice(0, 250);
}

function montarHtml(texto, v, parcelas) {
  let s = esc(String(texto || "").replace(/\{\{retorno:(\d+)\}\}/g, (_, n) => dataMais(n)));
  Object.keys(v).forEach((k) => { s = s.split("{{" + k + "}}").join(esc(v[k])); });
  s = s.split("{{extrato}}").join(esc(TEXTO_EXTRATO));
  // Trecho que o operador marcou com **asteriscos** sai em negrito (o texto já está escapado).
  s = s.replace(/\*\*([^*\r\n]+?)\*\*/g, "<strong>$1</strong>");
  const quadro = quadroHtml(parcelas);
  s = s.split("{{quadro_parcelas}}").join("\u0000Q\u0000");
  s = s.replace(/\r?\n/g, "<br>");
  s = s.split("\u0000Q\u0000").join(quadro);
  // Botão "Fale com a Moura Leite" e QR Code da Central, colocados pelo operador no meio do texto.
  s = modelos.blocosContato(s);
  return "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1f2937;line-height:1.5;\">" + s + "</div>";
}

function idEnvio(dia, templateId, customerId, titulo) {
  return (dia + "_" + templateId + "_" + customerId + "_" + titulo).replace(/[^\w-]/g, "_").slice(0, 300);
}

// Administrador? (conferido pelo cadastro do login, não pelo navegador)
async function souAdminDe(req) {
  // Perfil ADMINISTRADOR ou "Assumir como administrador" ligado (lib/integra-auth.adminDoPedido).
  try { return await require("../../lib/integra-auth").adminDoPedido(req); } catch (e) { return false; }
}

async function souAdminPrincipalDe(req) {
  try {
    const auth = require("../../lib/integra-auth");
    const cad = (await auth.cadastrosAtivos(String((req && req.integraEmail) || "").trim().toLowerCase())) || [];
    return cad.some((x) => auth.ehPerfilAdminPrincipal(x && (x.perfil || x.profile_name)));
  } catch (e) { return false; }
}

// 14/12/2026: operador de cobrança back office (perfil com BACK OFFICE no cadastro do login). Só manda TESTE de um cliente.
async function souBackOfficeDe(req) {
  try {
    const cad = await require("../../lib/integra-auth").cadastrosAtivos((req && req.integraEmail) || "");
    if (!Array.isArray(cad)) return false;
    return cad.some((x) => { const p = String((x && (x.perfil || x.profile_name)) || "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); return p.includes("BACK OFFICE") || p.includes("BACKOFFICE"); });
  } catch (e) { return false; }
}

/* ---------- WhatsApp da WeSend ---------- */
// 08/12/2026: o celular vem do cadastro do Sienge na hora do envio (a cópia do banco podia estar desatualizada).
// O telefone principal vem primeiro. A cópia do banco é atualizada; só é usada se o Sienge não responder.
async function celularDoCliente(customerId) {
  let phones = null;
  try {
    const c = await siengeJson("/customers/" + encodeURIComponent(customerId));
    if (c && Array.isArray(c.phones)) {
      phones = c.phones;
      try { await supabaseAdmin().from("sienge_customers").update({ phones: c.phones }).eq("id", String(customerId)); } catch (eU) {}
    }
  } catch (e) {
    console.warn("[central-email-enviar] telefone no Sienge " + String((e && e.message) || e).slice(0, 160));
  }
  if (!phones) {
    const r = await supabaseAdmin().from("sienge_customers").select("phones").eq("id", String(customerId)).maybeSingle();
    if (r && r.error) throw new Error("Não consegui ler o telefone do cliente: " + r.error.message);
    phones = r && r.data ? r.data.phones : null;
    if (typeof phones === "string") { try { phones = JSON.parse(phones); } catch (e) { phones = []; } }
  }
  const lista = (Array.isArray(phones) ? phones : []).slice()
    .sort((a, b) => (b && (b.main === true || b.main === "true") ? 1 : 0) - (a && (a.main === true || a.main === "true") ? 1 : 0));
  return wesendWhats.celularDe(lista);
}

function telefoneMascarado(t) {
  const n = String(t || "");
  return n.length >= 13 ? "(" + n.slice(2, 4) + ") " + n.slice(4, 9) + "-" + n.slice(9) : n;
}

// Ocorrência do WhatsApp (enviado ou não) na ficha, separada da do e-mail. Sem promessa: a do e-mail já tem o retorno.
async function gravarOcorrenciaWhats(o) {
  const em = new Date().toISOString();
  const linha = {
    id: "central-email-wa-" + o.envioId,
    customer_id: String(o.customerId),
    date: em,
    author: "Central de e-mail (automático)",
    text: ((o.teste ? "TESTE DA WESEND (NÃO VALE COMO NOTIFICAÇÃO DO CLIENTE): " : "") + (o.ok
      ? (o.doc || "NOTIFICAÇÃO EXTRAJUDICIAL (NEX)") + " ENVIADA POR WHATSAPP PELA WESEND (COM CARIMBO DO TEMPO) PARA " + telefoneMascarado(o.telefone) + ". TEMPLATE: " + o.template
      : "WHATSAPP DA " + (o.docCurto || "NEX") + " NÃO ENVIADO: " + o.motivo)).slice(0, 1500),
    canal: "WhatsApp WeSend (" + (o.docCurto || "NEX") + ")",
    iniciativa: null,
    reminder: "",
    promise_status: null,
    promise_date: null,
    sale_id: String(o.titulo),
    receivable_bill_id: String(o.titulo),
    pinned: false,
    origem: "central-email",
    updated_at: em,
    extra: { centralEmailEnvioId: o.envioId, whatsapp: true }
  };
  const r = await supabaseAdmin().from("customer_notes").upsert(linha, { onConflict: "id", ignoreDuplicates: true });
  if (r && r.error) throw new Error("Banco não gravou a ocorrência do WhatsApp: " + r.error.message);
}

/* Texto da mensagem do WhatsApp (para o Acompanhamento): o layout do template aprovado com as variáveis
   preenchidas. Aceita {{codigo}}, {codigo}, [codigo] e #codigo#. Templates guardados por 10 minutos. */
let _whatsTplCache = null;
async function mensagemWhats(templateId, variaveis) {
  try {
    if (!_whatsTplCache || Date.now() - _whatsTplCache.em > 10 * 60 * 1000) {
      _whatsTplCache = { em: Date.now(), lista: await wesendWhats.templates() };
    }
    const t = (_whatsTplCache.lista || []).find((x) => String(x.templateId) === String(templateId));
    if (!t || !t.layout) return "";
    let txt = String(t.layout);
    Object.keys(variaveis || {}).forEach((cod) => {
      const v = String(variaveis[cod] == null ? "" : variaveis[cod]);
      const e = cod.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      txt = txt.replace(new RegExp("\\{\\{\\s*" + e + "\\s*\\}\\}|\\{" + e + "\\}|\\[" + e + "\\]|#" + e + "#", "g"), () => v);
    });
    return txt.slice(0, 4000);
  } catch (e) {
    return "";
  }
}

/* 29/12/2026: template de WhatsApp da suspensão achado pelo nome ("suspens") e variáveis pelo nome do código. */
const semAcento = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
async function whatsSuspensao() {
  if (!_whatsTplCache || Date.now() - _whatsTplCache.em > 10 * 60 * 1000) {
    _whatsTplCache = { em: Date.now(), lista: await wesendWhats.templates() };
  }
  return (_whatsTplCache.lista || []).find((x) => /suspens/.test(semAcento(x.template))) || null;
}
function mapaPadraoWhats(codigos, suspensao) {
  const m = {};
  (codigos || []).forEach((cod) => {
    const n = semAcento(cod).replace(/[^a-z]/g, "");
    m[cod] = /^emp|loteamento/.test(n) ? "empreendimento"
      : /lote|unidade/.test(n) ? "unidade"
      : /prazo|^dias?$/.test(n) ? "prazo_dias"
      : /contrato/.test(n) ? "contrato"
      : /venc/.test(n) && !/proxim/.test(n) ? (suspensao ? "vencimento_sinal" : "vencimento")
      : /cidade/.test(n) ? "cidade"
      : /titulo/.test(n) ? "titulo"
      : /primeiro/.test(n) ? "primeiro_nome"
      : /nome|cliente/.test(n) ? "nome" : "";
  });
  return m;
}

/* Depois do e-mail da WeSend com a NEX: o mesmo PDF vai por WhatsApp. Nunca derruba o e-mail (que já saiu):
   devolve o objeto "whats" do registro do envio, com status enviado | sem-celular | cota | erro. */
async function enviarWhatsNex(o) {
  const t = o.t;
  const w = { id: o.envioId + "_wa", templateId: String(t.wesendWhatsTemplate || ""), status: "", emitidoEm: "", telefone: "" };
  try {
    if (!wesendWhats.configurada()) throw new Error("WeSend WhatsApp não configurada na Vercel.");
    // 29/12/2026: suspensão sem WhatsApp escolhido: usa o template da WeSend com "suspens" no nome.
    let mapaAuto = null;
    if (!w.templateId && gatilhoDe(t) === "suspensao") {
      const sug = await whatsSuspensao();
      if (sug) { w.templateId = String(sug.templateId); mapaAuto = mapaPadraoWhats(sug.variaveis, true); }
    }
    if (!w.templateId) throw new Error("Escolha o template de WhatsApp no template da Central.");
    w.telefone = await celularDoCliente(o.customerId);
    if (!w.telefone) { w.status = "sem-celular"; w.erro = "Cliente sem celular válido no cadastro."; return w; }
    const vaga = await o.cota.reservar("whatsapp");
    if (!vaga.ok) {
      w.status = "cota";
      w.erro = "Não enviado: cota do WhatsApp esgotada (" + vaga.usados + " de " + vaga.limite + ").";
      wesendCota.avisar("whatsapp", "esgotada", vaga.usados, vaga.limite).catch(() => {});
      return w;
    }
    const mapa = Object.assign({}, mapaAuto || (t.wesendWhatsVars && typeof t.wesendWhatsVars === "object" ? t.wesendWhatsVars : {}));
    // 30/12/2026: variável deixada em "(vazio)" no editor: tenta achar o campo pelo nome do código.
    const vazios = Object.keys(mapa).filter((k) => !mapa[k]);
    if (vazios.length) { const pad = mapaPadraoWhats(vazios, gatilhoDe(t) === "suspensao"); vazios.forEach((k) => { if (pad[k]) mapa[k] = pad[k]; }); }
    // 30/12/2026: na suspensão, "vencimento" é sempre o do sinal.
    if (gatilhoDe(t) === "suspensao") Object.keys(mapa).forEach((k) => { if (mapa[k] === "vencimento") mapa[k] = "vencimento_sinal"; });
    const variaveis = {};
    Object.keys(mapa).forEach((codigo) => { variaveis[codigo] = o.v[mapa[codigo]] != null ? o.v[mapa[codigo]] : ""; });
    try {
      await wesendWhats.emitir({ id: w.id, telefone: w.telefone, templateId: w.templateId, variaveis, pdfBase64: o.nexB64, nomeArquivo: o.nomeNex });
    } catch (e) {
      o.cota.devolver("whatsapp");
      throw e;
    }
    if (vaga.cruzouAlerta) wesendCota.avisar("whatsapp", "alerta", vaga.usados, vaga.limite).catch(() => {});
    w.variaveis = variaveis;
    w.anexo = String(o.nomeNex || "");
    w.mensagem = await mensagemWhats(w.templateId, variaveis);
    w.status = "enviado";
    w.emitidoEm = new Date().toISOString();
  } catch (e) {
    w.status = "erro";
    w.erro = String((e && e.message) || e).slice(0, 200);
  }
  return w;
}

/* ---------- rota ---------- */
module.exports = async function handler(req, res) {
  if (String(req.method || "").toUpperCase() !== "POST") return responder(res, 405, { error: "Use POST." });

  let corpo;
  try { corpo = await lerCorpo(req); } catch (e) { return responder(res, 400, { error: e.message }); }

  // WeSend: teste de conexão (editor do template) e laudo dos carimbos (Ver e-mail). Não dependem do Microsoft 365.
  if (corpo.wesend === "testar") {
    try {
      const t = await wesend.testar();
      // O retorno do login (dados da conta, sem senha nem token) só aparece para o administrador.
      if (!(await souAdminDe(req))) delete t.usuario;
      // Relatório de entrega com os selos: eventos do último e-mail enviado pela WeSend (não consome cota).
      if (t.login) {
        try {
          const ult = await supabaseAdmin().from("central_email_envios").select("id, dia, customer_id, titulo, extra")
            .eq("status", "enviado").eq("extra->>canal", "wesend").order("em", { ascending: false }).limit(1);
          const e = ult && !ult.error && ult.data && ult.data[0];
          if (e) {
            const s = wesend.resumirEventos(await wesend.situacao(e.id, 0));
            t.ultimoEnvio = {
              id: e.id, dia: e.dia, titulo: e.titulo, cliente: String((e.extra && e.extra.clienteNome) || "").slice(0, 120),
              wesendEmailId: s.wesendEmailId, entregaEm: s.entregaEm, primeiraAbertura: s.primeiraAbertura, naoEntregueEm: s.naoEntregueEm,
              eventos: s.eventos.slice(-20), selos: s.eventos.filter((x) => x.carimbo).length
            };
          } else t.ultimoEnvio = null;
        } catch (e2) { t.ultimoEnvioErro = String((e2 && e2.message) || e2).slice(0, 200); }
      }
      try { t.cota = await wesendCota.estado(); } catch (e3) {}
      return responder(res, 200, t);
    } catch (e) { return responder(res, 502, { error: String((e && e.message) || e).slice(0, 240) }); }
  }
  // WeSend WhatsApp: templates aprovados (editor do template) e teste de conexão (administrador).
  if (corpo.wesendWhats === "templates") {
    // 10/12/2026: todos os templates aprovados (antes só os marcados com anexo, e um template novo podia sumir da
    // lista); os com anexo vêm primeiro e a tela avisa quando o escolhido não tem anexo.
    try { return responder(res, 200, { templates: (await wesendWhats.templates()).sort((a, b) => (b.temAnexo ? 1 : 0) - (a.temAnexo ? 1 : 0) || String(a.template).localeCompare(String(b.template))) }); }
    catch (e) { return responder(res, 502, { error: String((e && e.message) || e).slice(0, 240) }); }
  }
  if (corpo.wesendWhats === "testar") {
    if (!(await souAdminDe(req))) return responder(res, 403, { error: "Só o administrador testa a conexão." });
    try {
      const ult = await supabaseAdmin().from("central_email_envios").select("id").not("extra->whats->>emitidoEm", "is", null).order("em", { ascending: false }).limit(1);
      const id = ult && !ult.error && ult.data && ult.data[0] ? ult.data[0].id + "_wa" : "";
      return responder(res, 200, await wesendWhats.testar(id));
    } catch (e) { return responder(res, 502, { error: String((e && e.message) || e).slice(0, 240) }); }
  }
  // Laudo da WeSend já gravado na unidade do Sienge pelo navegador (suspensão): marca o envio para não subir de novo.
  // 08/12/2026: para onde o envio de um cliente vai (e-mail e celular do cadastro do Sienge, lidos agora). Só o administrador.
  if (corpo.contato != null && corpo.contato !== "") {
    // 14/12/2026: o back office também lê, para a confirmação do teste de um cliente.
    if (!(await souAdminDe(req)) && !(await souBackOfficeDe(req))) return responder(res, 403, { error: "Só o administrador." });
    const cid = String(corpo.contato).replace(/\D/g, "");
    if (!cid) return responder(res, 400, { error: "Cliente inválido." });
    let emails = [];
    let celular = "";
    const erros = [];
    try { emails = await emailDoCliente(cid); } catch (e) { erros.push("e-mail: " + String((e && e.message) || e).slice(0, 120)); }
    try { celular = await celularDoCliente(cid); } catch (e) { erros.push("celular: " + String((e && e.message) || e).slice(0, 120)); }
    return responder(res, 200, { emails, celular: celular ? telefoneMascarado(celular) : "", erros });
  }

  // 30/12/2026: unidade do título ("16103 - D-21") para subir laudo/selos sem a Fila carregada no navegador.
  if (typeof corpo.unidadeEnvio === "string" && corpo.unidadeEnvio) {
    const e = await lerEnvio(String(corpo.unidadeEnvio)).catch(() => null);
    return responder(res, 200, { unidade: await rotuloUnidadeDoTitulo(e && e.titulo) });
  }
  if (typeof corpo.laudoSienge === "string" && corpo.laudoSienge) {
    try {
      const e = await lerEnvio(String(corpo.laudoSienge));
      if (!e) return responder(res, 404, { error: "Envio não encontrado." });
      // 30/12/2026: o arquivo dos selos do WhatsApp também sobe para a unidade e é marcado à parte.
      if (corpo.canal === "whats") await gravarCampos(String(corpo.laudoSienge), { whatsSiengeEm: new Date().toISOString(), whatsSiengeArquivo: String(corpo.nome || "").slice(0, 200) });
      else await gravarCampos(String(corpo.laudoSienge), { laudoSiengeEm: new Date().toISOString(), laudoSiengeArquivo: String(corpo.nome || "").slice(0, 200) });
      return responder(res, 200, { ok: true });
    } catch (e) { return responder(res, 502, { error: String((e && e.message) || e).slice(0, 240) }); }
  }
  // NEX anexa de um envio (o mesmo PDF que foi no e-mail da WeSend, guardado no Storage no envio).
  if (typeof corpo.nexEnvio === "string" && corpo.nexEnvio) {
    try {
      const envioId = String(corpo.nexEnvio).replace(/[^\w-]/g, "_").slice(0, 300);
      const d = await supabaseAdmin().storage.from("arquivos").download("wesend-nex/" + envioId + ".pdf");
      if (d.error || !d.data) return responder(res, 404, { error: "O PDF da NEX deste envio não foi guardado." });
      const e = await lerEnvio(String(corpo.nexEnvio)).catch(() => null);
      return responder(res, 200, { nome: (e && e.carta === "cec" ? "Comunicacao de efetivacao de cancelamento " : e && e.carta ? "Carta de suspensão " : "Notificação extrajudicial ") + String((e && e.titulo) || "") + ".pdf", base64: Buffer.from(await d.data.arrayBuffer()).toString("base64") });
    } catch (e) { return responder(res, 502, { error: String((e && e.message) || e).slice(0, 240) }); }
  }
  // Carimbos do WhatsApp de um envio (zip de cada selo, guardados no Storage pelas confirmações).
  if (typeof corpo.carimbosWhats === "string" && corpo.carimbosWhats) {
    try {
      const envioId = String(corpo.carimbosWhats).replace(/[^\w-]/g, "_").slice(0, 300);
      const sb = supabaseAdmin();
      const lst = await sb.storage.from("arquivos").list("wesend-carimbos/" + envioId, { limit: 20 });
      if (lst.error) throw new Error(lst.error.message);
      const arquivos = [];
      for (const f of (lst.data || [])) {
        const d = await sb.storage.from("arquivos").download("wesend-carimbos/" + envioId + "/" + f.name);
        if (d.error) continue;
        arquivos.push({ nome: f.name, base64: Buffer.from(await d.data.arrayBuffer()).toString("base64") });
      }
      if (!arquivos.length) return responder(res, 404, { error: "Ainda não há carimbos do WhatsApp para este envio." });
      const e = await lerEnvio(String(corpo.carimbosWhats)).catch(() => null);
      return responder(res, 200, { arquivos, unidade: await rotuloUnidadeDoTitulo(e && e.titulo) });
    } catch (e) { return responder(res, 502, { error: String((e && e.message) || e).slice(0, 240) }); }
  }
  // Cota mensal da WeSend: ler (qualquer usuário da Central) e gravar (só administrador).
  if (corpo.wesendCota === "ler") {
    try { return responder(res, 200, await wesendCota.estado()); } catch (e) { return responder(res, 502, { error: String((e && e.message) || e).slice(0, 240) }); }
  }
  if (corpo.wesendCota === "gravar") {
    if (!(await souAdminDe(req))) return responder(res, 403, { error: "Só o administrador muda a cota da WeSend." });
    try {
      const atual = await wesendCota.lerConfig();
      const novo = Object.assign({}, atual, {
        email: Object.assign({}, atual.email, corpo.email || {}),
        whatsapp: Object.assign({}, atual.whatsapp, corpo.whatsapp || {}),
        emailsAlerta: Array.isArray(corpo.emailsAlerta) ? corpo.emailsAlerta : atual.emailsAlerta
      });
      await wesendCota.gravarConfig(novo);
      console.log("[central-email-enviar] cota WeSend alterada " + JSON.stringify({ por: req.integraEmail || "", email: novo.email, whatsapp: novo.whatsapp }));
      return responder(res, 200, await wesendCota.estado());
    } catch (e) { return responder(res, 502, { error: String((e && e.message) || e).slice(0, 240) }); }
  }
  if (typeof corpo.laudo === "string" && corpo.laudo) {
    try {
      const envio = await lerEnvio(String(corpo.laudo).slice(0, 300));
      if (!envio || envio.canal !== "wesend") return responder(res, 404, { error: "Envio da WeSend não encontrado." });
      if (!envio.wesendEmailId) return responder(res, 409, { error: "A WeSend ainda não confirmou este e-mail. Tente depois de Atualizar confirmações." });
      const l = await wesend.laudo(envio.wesendEmailId);
      return responder(res, 200, { nome: l.nome, tipo: l.tipo, base64: l.buffer.toString("base64") });
    } catch (e) {
      return responder(res, 502, { error: String((e && e.message) || e).slice(0, 240) });
    }
  }

  if (!process.env.SIENGE_API_USER || !process.env.SIENGE_API_PASSWORD) return responder(res, 503, { error: "Credenciais do Sienge não configuradas." });

  const souAdmin = () => souAdminDe(req);

  // Excluir envio (botão da lixeira no Acompanhamento, ex.: e-mail de teste): só administrador. Apaga o registro do
  // envio e a ocorrência automática ligada a ele (id "central-email-<id do envio>"), que tirava o título da Agenda.
  if (typeof corpo.excluir === "string" && corpo.excluir) {
    // 30/12/2026 (Israel): no Acompanhamento só o ADMINISTRADOR PRINCIPAL exclui.
    if (!(await souAdminPrincipalDe(req))) return responder(res, 403, { error: "Só o administrador principal pode excluir envios." });
    const envioId = String(corpo.excluir).slice(0, 300);
    try {
      const sb = supabaseAdmin();
      const oc = await sb.from("customer_notes").delete().eq("id", "central-email-" + envioId).eq("origem", "central-email").select("id");
      if (oc && oc.error) throw new Error("Banco não apagou a ocorrência: " + oc.error.message);
      const en = await sb.from("central_email_envios").delete().eq("id", envioId).select("id");
      if (en && en.error) throw new Error("Banco não apagou o envio: " + en.error.message);
      console.log("[central-email-enviar] envio excluído " + JSON.stringify({ envioId, por: req.integraEmail || "", ocorrencia: (oc.data || []).length }));
      return responder(res, 200, { ok: true, envio: (en.data || []).length, ocorrencia: (oc.data || []).length });
    } catch (e) {
      return responder(res, 502, { error: String((e && e.message) || e).slice(0, 240) });
    }
  }

  const itens = Array.isArray(corpo.itens) ? corpo.itens.slice(0, MAX_ITENS) : [];
  if (!itens.length) return responder(res, 400, { error: "Nada para enviar." });

  // Envio forçado (botões "Forçar envio" e "Enviar agora para este cliente"): só administrador, conferido aqui
  // pelo cadastro do login. Com ele, template aprovado sai mesmo com a régua desligada.
  let forcado = false;
  // Back office: só o teste de um cliente só (reenviar + teste), nunca em lote, Disparar agora nem sem batimento.
  let testeBackOffice = false;
  if (corpo.forcar === true) {
    if (!(await souAdmin())) {
      const umTeste = corpo.reenviar === true && corpo.teste === true && itens.length === 1 && corpo.semBatimento !== true;
      const bo = await souBackOfficeDe(req);
      if (!umTeste || !bo) {
        console.warn("[central-email-enviar] teste recusado " + JSON.stringify({ motivo: !bo ? "perfil" : "nao-e-teste-de-um-cliente", itens: itens.length, reenviar: corpo.reenviar === true, teste: corpo.teste === true, backOffice: bo }));
        return responder(res, 403, { error: "Só o administrador pode forçar o envio. O back office manda só o teste de um cliente." });
      }
      testeBackOffice = true;
    }
    forcado = true;
  }
  // Reenvio (botão "Enviar agora para este cliente", só administrador): manda de novo mesmo se o cliente já recebeu
  // o template; cada reenvio vira um registro próprio no Acompanhamento. A régua automática continua sem repetir.
  const reenviar = forcado && corpo.reenviar === true;
  // Teste de um cliente só: o administrador escolhe os canais da WeSend (e-mail e/ou WhatsApp).
  const canais = reenviar && corpo.canais && typeof corpo.canais === "object" ? corpo.canais : null;
  // Adimplentes/quitados sem o batimento fechado: só o administrador, confirmando na tela.
  const semBatimento = forcado && corpo.semBatimento === true;
  // Situação do batimento e classe de cada cliente no estoque: lidas uma vez por pedido.
  let _bat = null;
  const batimentoOk = async () => {
    if (_bat == null) {
      try { _bat = !!(await publicoEstoque.situacaoBatimento()).fechado; } catch (e) { _bat = false; }
    }
    return _bat;
  };
  // Lista do evento por template (uma leitura por pedido).
  const _eventos = {};
  const temEvento = async (t, customerId, titulo) => {
    const jan = janelaEvento(t, agoraBrasil().dia);
    const k = t.gatilho + "|" + jan.de + "|" + jan.ate;
    if (!_eventos[k]) _eventos[k] = publicoEstoque.listarEvento({ evento: t.gatilho, de: jan.de, ate: jan.ate }).then((r) => new Set((r.clientes || []).map((c) => c.customerId + "|" + c.titulo)));
    return (await _eventos[k]).has(String(customerId) + "|" + String(titulo));
  };
  const noPublicoDoEstoque = async (situacao, customerId, titulo) => {
    const r = await supabaseAdmin().from("estoque_comercial")
      .select("commercial_stock, contract_id, contract_number, rel_fin, quitado, distrato_data")
      .eq("customer_id", String(customerId)).eq("receivable_bill_id", String(titulo)).limit(5);
    if (r.error) throw new Error("Não consegui conferir o cliente na Posição de Estoque: " + r.error.message);
    return (r.data || []).some((l) => {
      if (l.distrato_data) return false;
      const c = publicoEstoque.classe({ commercialStock: l.commercial_stock, contractId: l.contract_id, contractNumber: l.contract_number, relFin: l.rel_fin, quitado: l.quitado });
      return situacao === "ativos" ? (c === "adimplentes" || c === "inadimplentes") : c === situacao;
    });
  };

  // 08/12/2026: clientes de teste (configuracoes "central_email_clientes_teste" = { clientes: [ids] }). Enquanto a WeSend
  // está em validação, o envio de um cliente só para eles sai como teste: não conta como notificação e pode repetir.
  let clientesTeste = new Set();
  try {
    const rc = await supabaseAdmin().from("configuracoes").select("valor").eq("chave", "central_email_clientes_teste").maybeSingle();
    const v = rc && rc.data && rc.data.valor;
    const lista = v && Array.isArray(v.clientes) ? v.clientes : [];
    clientesTeste = new Set(lista.map((x) => String(x).trim()).filter(Boolean));
  } catch (e) {}

  let templates;
  try { templates = await lerTemplates(); } catch (e) { return responder(res, 502, { error: "Não consegui ler os templates no banco." }); }
  const { dia, hora } = agoraBrasil();
  const resultados = [];
  // Cota da WeSend: lida uma vez por pedido e somada a cada disparo (o lote não passa do limite).
  let cota = null;
  let cfgRegua = null;

  for (const it of itens) {
    const templateId = String((it && it.templateId) || "");
    const customerId = String((it && it.customerId) || "").replace(/\D/g, "");
    const titulo = String((it && it.titulo) || "").replace(/\D/g, "");
    const r = { templateId, customerId, titulo };
    let reservouWesend = false;
    try {
      if (!templateId || !customerId || !titulo) throw new Error("Dados do cliente incompletos.");
      const t = templates.find((x) => x && String(x.id) === templateId);
      // Teste do administrador com um cliente só (reenviar): vale também para template aguardando aprovação.
      const testePendente = !!(t && reenviar && itens.length === 1 && (testeBackOffice || t.status === "pendente" || clientesTeste.has(String(customerId))));
      if (!t || (t.status !== "aprovado" && !testePendente) || (!t.ativo && !forcado)) throw new Error("Template não aprovado ou régua desligada.");
      // Suspensão: só pela suspensão do contrato (qualquer usuário logado que efetiva); fora dela, recusado.
      // "suspensao" guarda o tipo de carta (suspensão ou CEC); vazio nos demais templates.
      const suspensao = CARTAS[gatilhoDe(t)] ? gatilhoDe(t) : "";
      const carta = suspensao ? CARTAS[suspensao] : null;
      if (suspensao && corpo.evento !== suspensao && !testePendente) throw new Error("Template de " + carta.rotulo + ": sai " + carta.acao + ".");
      if (!suspensao && CARTAS[corpo.evento]) throw new Error("Este template não é de " + CARTAS[corpo.evento].rotulo + ".");
      if (suspensao && !t.ativo && !testePendente) throw new Error("O template de " + carta.rotulo + " está desligado.");
      // Disparo manual (e adimplentes/quitados/ativos) só sai pelo "Disparar agora" do administrador.
      if (gatilhoDe(t) === "manual" && !forcado) throw new Error("Template de disparo manual: use o Disparar agora.");
      const situacao = publicoDe(t);
      const evento = EVENTOS.indexOf(gatilhoDe(t)) >= 0 ? gatilhoDe(t) : "";
      if (evento) {
        // Evento: o cliente/título precisa ter o evento (compra ou quitação) na janela do template.
        if (t.wesend || t.anexarNex) throw new Error("Os eventos de compra e quitação saem pelo e-mail comum (sem WeSend).");
        if (!testePendente && !(await temEvento(t, customerId, titulo))) throw new Error("Cliente sem o evento \"" + evento + "\" no período do template.");
      } else if (situacao !== "inadimplentes") {
        // Adimplentes, quitados e ativos: nunca pela WeSend; só com o batimento da Posição de Estoque fechado
        // (ou com a confirmação do administrador) e só se o cliente/título está mesmo nessa situação no estoque.
        if (t.wesend || t.anexarNex) throw new Error("Adimplentes e quitados só recebem pelo e-mail comum (sem WeSend).");
        if (!(await batimentoOk())) {
          if (!semBatimento) throw new Error("O batimento de hoje da Posição de Estoque ainda não fechou.");
        }
        if (!(await noPublicoDoEstoque(situacao, customerId, titulo))) throw new Error("Cliente fora do público \"" + situacao + "\" na Posição de Estoque.");
      }
      // Régua automática só na janela do template (padrão: dias úteis, 8h às 18h). O envio forçado sai a qualquer hora.
      if (!forcado && !suspensao) {
        const jan = janela.podeEnviar(t);
        if (!jan.ok) {
          r.status = "fora-janela";
          r.motivo = jan.motivo;
          resultados.push(r);
          continue;
        }
      }
      if (!t.wesend && !graphMailConfigured()) throw new Error("O envio de e-mail do Microsoft 365 não está configurado na Vercel.");
      if (t.wesend && !wesend.configurada()) throw new Error("WeSend não configurada na Vercel (e-mail e senha).");
      // NEX anexa: o navegador gera o PDF (mesmo da Central de Notificações) e manda em base64.
      const cartaB64 = suspensao ? String((it && it.cartaPdf) || "") : "";
      if (suspensao) {
        if (!t.wesend) throw new Error("O template de " + carta.rotulo + " precisa sair pela WeSend.");
        if (!cartaB64.startsWith("JVBER") && !testePendente) throw new Error("A carta (" + carta.rotulo + ") em PDF não veio no pedido.");
        if (cartaB64.length > 5 * 1024 * 1024) throw new Error("O PDF da carta (" + carta.rotulo + ") passa do tamanho permitido.");
      }
      // A carta de suspensão vai no lugar da NEX: documento principal da WeSend, guardada para baixar ao lado do laudo.
      const nexB64 = cartaB64 || (t.wesend && t.anexarNex ? String((it && it.nexPdf) || "") : "");
      if (t.wesend && t.anexarNex) {
        if (!nexB64.startsWith("JVBER")) throw new Error(String((it && it.nexErro) || "A notificação extrajudicial não foi gerada para este cliente.").slice(0, 200));
        if (nexB64.length > 5 * 1024 * 1024) throw new Error("O PDF da notificação passa do tamanho permitido.");
      }
      const idBase = idEnvio(dia, templateId, customerId, titulo);
      const jaBase = reenviar ? await lerEnvio(idBase) : null;
      // Reenvio: se o registro do dia já é um envio feito, o novo ganha sufixo com a hora (não sobrescreve o anterior).
      const id = reenviar && jaBase && jaBase.status === "enviado" ? (idBase + "_r" + Date.now()).slice(0, 300) : idBase;
      const ja = reenviar ? null : await lerEnvio(id);
      if (ja && ja.status === "enviado") {
        if (Number(t.tag) === TAG_REENVIAR_JURIDICO) {
          await gravarAcordoTag(customerId, titulo, ja.em);
        }
        r.status = "ja-enviado";
        resultados.push(r);
        continue;
      }
      const anterior = reenviar ? null : await enviadoAntes(templateId, customerId, titulo, dia, t);
      if (anterior) {
        r.status = "enviado-antes";
        r.diaAnterior = anterior.dia;
        resultados.push(r);
        continue;
      }
      // 31/12/2026 (Israel): régua de cobrança respeita o intervalo mínimo entre comunicados ao mesmo cliente
      // (qualquer template de cobrança, qualquer contrato). Reenvio e teste do administrador não entram.
      if (!reenviar && !testePendente && gatilhoDe(t) === "dias_vencido" && t.destino !== "fixo") {
        if (!cfgRegua) cfgRegua = await lerConfigRegua();
        const recente = await comunicadoRecente(customerId, dia, cfgRegua.intervaloMinimoDias, templates);
        if (recente) {
          r.status = "intervalo-minimo";
          r.diaAnterior = recente.dia;
          resultados.push(r);
          continue;
        }
      }

      const para = t.destino === "fixo"
        ? String(t.para || "").split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter((e) => EMAIL_OK.test(e))
        : await emailDoCliente(customerId);
      if (!para.length && !(t.wesend && canais && canais.email === false)) throw new Error("Cliente sem e-mail no Sienge.");
      const cc = String(t.cc || "").split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter((e) => EMAIL_OK.test(e));

      // Cota da WeSend antes de qualquer trabalho (boleto, extrato): esgotada, nem prepara o envio.
      let vaga = null;
      const mandaEmail = !(t.wesend && canais && canais.email === false);
      const mandaWhats = !(canais && canais.whats === false);
      if (!mandaEmail && !(t.wesendWhats && mandaWhats)) throw new Error("Escolha pelo menos um canal para o teste.");
      if (t.wesend && mandaEmail) {
        if (!cota) cota = await wesendCota.contador();
        vaga = await cota.reservar("email");
        if (!vaga.ok) {
          // Não grava o envio do dia: amanhã (ou no mês seguinte) entra de novo se o gatilho ainda valer.
          r.status = "cota-wesend-esgotada";
          r.erro = "Não enviado: cota WeSend esgotada (" + vaga.usados + " de " + vaga.limite + " neste mês).";
          wesendCota.avisar("email", "esgotada", vaga.usados, vaga.limite).catch(() => {});
          resultados.push(r);
          continue;
        }
        reservouWesend = true;
      }
      // Boleto: antes de montar o texto ({{boleto}} leva o vencimento e a linha digitável).
      let boleto = null;
      if (situacao === "inadimplentes" && (t.anexarBoletoValido || t.gerarBoleto)) {
        boleto = await boletoCobranca.boletoParaEnvio({
          billId: titulo, costCenterId: String((it && it.costCenterId) || ""), hojeIso: dia,
          anexarValido: !!t.anexarBoletoValido, gerar: !!t.gerarBoleto, diasUteis: Number(t.boletoDiasUteis) || 3
        });
      }
      const v = valores(Object.assign({}, it.ctx || {}, { titulo }), hora);
      v.boleto = boleto
        ? "Segue em anexo o boleto com vencimento em " + dataBr(boleto.vencimento) + (boleto.linha ? ". Linha digitável: " + linhaFormatada(boleto.linha) : "") + "."
        : "";
      const assunto = montarAssunto(t.assunto, v);
      const html = t.htmlLivre ? modelos.htmlLivre(t.htmlLivre, v) : modelos.envolver(t.layout, montarHtml(t.corpo, v, it.parcelas), v, t.layoutTextos, t.layoutCores);
      const anexos = [];
      if (boleto) anexos.push({ name: "Boleto " + titulo + ".pdf", contentType: "application/pdf", contentBytes: boleto.buf.toString("base64") });
      if (/\{\{extrato\}\}/.test(String(t.corpo || "") + String(t.assunto || ""))) {
        const pdf = await extratoPdf(customerId, titulo);
        anexos.push({ name: "Extrato " + titulo + ".pdf", contentType: "application/pdf", contentBytes: pdf.toString("base64") });
      }
      // Remetente do template (vazio = caixa padrão); o graph-mail só aceita caixas liberadas na Vercel.
      const de = String(t.remetente || "").trim().toLowerCase();
      const caixa = de || String(process.env.GRAPH_MAILBOX || "").trim().toLowerCase();
      const nomeNex = (carta ? carta.nome : "Notificação extrajudicial ") + titulo + ".pdf";
      let pixel = "";
      let whats = null;
      if (t.wesend) {
        // WeSend: a NEX vai como documento principal; o extrato como anexo. A WeSend tem o próprio rastreio
        // (entrega e abertura com carimbo do tempo), então não vai o pixel do Integra.
        const anexosW = [];
        if (nexB64) anexosW.push({ nome: nomeNex, base64: nexB64 });
        anexos.forEach((a) => anexosW.push({ nome: a.name, base64: a.contentBytes }));
        if (mandaEmail) {
          await wesend.emitir({
            id, de: caixa, nomeDe: "Moura Leite", replyTo: caixa, para: para.concat(cc), nomePara: String(v.nome || ""),
            assunto, html, anexos: anexosW
          });
        }
        reservouWesend = false;
        // Guarda a NEX que foi anexa, para baixar ao lado do laudo (Acompanhamento e aba WeSend).
        if (nexB64) {
          try {
            const up = await supabaseAdmin().storage.from("arquivos").upload("wesend-nex/" + String(id).replace(/[^\w-]/g, "_") + ".pdf", Buffer.from(nexB64, "base64"), { contentType: "application/pdf", upsert: true });
            if (up.error) throw new Error(up.error.message);
          } catch (eN) { console.warn("[central-email-enviar] guardar NEX " + String((eN && eN.message) || eN).slice(0, 160)); }
        }
        if (vaga && vaga.cruzouAlerta) wesendCota.avisar("email", "alerta", vaga.usados, vaga.limite).catch(() => {});
        if (vaga) r.cotaWesend = { usados: vaga.usados, limite: vaga.limite };
        // NEX também por WhatsApp (template aprovado na WeSend), com a mesma NEX em PDF.
        if (t.wesendWhats && mandaWhats && !nexB64) {
          whats = { status: "erro", erro: "A notificação extrajudicial (NEX) não foi gerada: o WhatsApp sai com a NEX anexa." };
          r.whats = whats.status;
          r.whatsErro = whats.erro;
        }
        if (t.wesendWhats && mandaWhats && nexB64) {
          if (!cota) cota = await wesendCota.contador();
          whats = await enviarWhatsNex({ t, envioId: id, customerId, v, nexB64, nomeNex, cota });
          r.whats = whats.status;
          r.whatsErro = whats.erro || "";
          r.whatsTelefone = whats.telefone || "";
          try {
            await gravarOcorrenciaWhats({ envioId: id, customerId, titulo, ok: whats.status === "enviado", telefone: whats.telefone, template: String(t.wesendWhatsTemplateNome || t.wesendWhatsTemplate || ""), motivo: whats.erro || whats.status, teste: testePendente, doc: carta ? carta.doc : "", docCurto: carta ? carta.docCurto : "" });
          } catch (eO) { console.warn("[central-email-enviar] ocorrência whats " + String((eO && eO.message) || eO).slice(0, 160)); }
        }
      } else {
        // Imagem de rastreio de abertura (não vai no registro: o PDF mostra o e-mail como o cliente leu).
        const tok = tokenAbertura(id);
        const base = baseUrl(req);
        pixel = tok && base
          ? "<img src=\"" + base + "/api/email-aberto?e=" + encodeURIComponent(id) + "&t=" + tok + "\" width=\"1\" height=\"1\" alt=\"\" style=\"display:block;width:1px;height:1px;border:0;\">"
          : "";
        await sendMail({
          from: de, to: para.join(","), cc: cc.join(","), subject: assunto, html: html + pixel, attachments: anexos,
          confirmarEntrega: true, confirmarLeitura: true
        });
      }
      r.status = "enviado";
      r.envioId = id;
      r.canal = t.wesend ? (mandaEmail ? "wesend" : "wesend-whats") : "outlook";
      r.email = mandaEmail;
      r.teste = testePendente;
      r.nex = !!nexB64;
      r.para = para.length;
      // O e-mail já saiu: falha ao gravar a ocorrência não muda o status do envio, só fica registrada.
      // 09/12/2026: suspensão não tem prazo de retorno: a ocorrência fica sem promessa.
      const retorno = suspensao ? "" : isoMais(dia, diasRetornoDo(t));
      const emEnvio = new Date().toISOString();
      let ocorrencia = "";
      try {
        if (!mandaEmail) throw new Error("Teste só pelo WhatsApp: sem ocorrência de e-mail.");
        await gravarOcorrenciaEnvio({ envioId: id, customerId, titulo, templateNome: String(t.nome || ""), para: para.join(", "), assunto, retorno, em: emEnvio, operador: String((it && it.operador) || "").slice(0, 120), wesend: !!t.wesend, nex: !!nexB64 && !carta, carta: carta ? carta.ocorrencia : "", boleto, teste: testePendente });
        ocorrencia = "ok";
      } catch (e) {
        ocorrencia = String((e && e.message) || e).slice(0, 200);
        console.warn("[central-email-enviar] ocorrência " + JSON.stringify({ titulo, erro: ocorrencia }));
      }
      r.retorno = retorno;
      // WhatsApp oficial pelo Conecta Dommus (template aprovado na Meta), para qualquer público. Grava a própria ocorrência.
      let dommusRes = null;
      // Dommus em breve: desligado até a Dommus liberar a API pública (hoje 401). Para religar, tire DOMMUS_EM_BREVE.
      if (!DOMMUS_EM_BREVE && t.dommus && t.dommusTemplate) {
        try {
          const dommusApi = require("./dommus");
          const tags = {};
          Object.entries(t.dommusVars && typeof t.dommusVars === "object" ? t.dommusVars : {}).forEach(([tag, varIntegra]) => {
            if (tag && varIntegra) tags[tag] = String(v[varIntegra] == null ? "" : v[varIntegra]);
          });
          const anexoD = t.dommusAnexo ? (nexB64 ? { base64: nexB64, nome: nomeNex } : (anexos[0] ? { base64: anexos[0].contentBytes, nome: anexos[0].name } : null)) : null;
          const operador = String((it && it.operador) || "");
          dommusRes = await dommusApi.enviarParaCliente({
            customerId, titulo, templateId: t.dommusTemplate, templateNome: String(t.dommusTemplateNome || ""), tags, anexo: anexoD,
            origem: "central", autor: "Conecta Dommus (automático)", atendenteEmail: await dommusApi.emailDoOperador(operador).catch(() => ""),
            operadorRetorno: operador, envioId: id
          });
        } catch (eD) {
          dommusRes = { ok: false, erro: String((eD && eD.message) || eD).slice(0, 240) };
        }
        r.dommus = dommusRes.ok ? "enviado" : "erro";
      }
      await gravarEnvio(id, {
        dia, templateId, customerId, titulo, status: "enviado", em: new Date().toISOString(),
        de: de || "padrao", caixa, para: mandaEmail ? para.join(", ") : "WhatsApp " + (whats && whats.telefone ? telefoneMascarado(whats.telefone) : "sem celular"), cc: mandaEmail ? cc.join(", ") : "", extrato: anexos.length > 0,
        assunto, html: html.slice(0, 200000), clienteNome: String(v.nome || "").slice(0, 200), templateNome: String(t.nome || "").slice(0, 200),
        confirmacoesPedidas: !t.wesend, rastreio: !!pixel, retorno, ocorrencia,
        canal: t.wesend ? (mandaEmail ? "wesend" : "wesend-whats") : "outlook", soWhats: !mandaEmail, teste: testePendente, nex: !!nexB64 && !suspensao, carta: suspensao, evento: suspensao || "", anexos: (nexB64 ? [nomeNex] : []).concat(anexos.map((a) => a.name)),
        publico: situacao, frequencia: frequenciaDe(t), forcado, semBatimento: situacao !== "inadimplentes" && semBatimento && !_bat,
        disparadoPor: forcado ? String(req.integraEmail || "").slice(0, 120) : "",
        whats: whats ? Object.assign({}, whats) : null,
        dommus: dommusRes ? { ok: !!dommusRes.ok, atendimentoId: dommusRes.atendimentoId || null, mensagemId: dommusRes.mensagemId || null, anexo: dommusRes.anexo ? dommusRes.anexo.status : null, erro: dommusRes.erro || "" } : null,
        boleto: boleto ? { linha: boleto.linha, vencimento: boleto.vencimento, gerado: !!boleto.gerado, installmentId: String(boleto.installmentId || "") } : null
      });
      if (Number(t.tag) === TAG_REENVIAR_JURIDICO) {
        await gravarAcordoTag(customerId, titulo);
      }
    } catch (e) {
      // Reservou a cota e o disparo não saiu: devolve.
      if (reservouWesend && cota) cota.devolver("email");
      r.status = "erro";
      r.erro = String((e && e.message) || e).slice(0, 240);
      console.warn("[central-email-enviar] " + JSON.stringify({ templateId, titulo, erro: r.erro }));
      try {
        if (templateId && customerId && titulo) {
          await gravarEnvio(idEnvio(dia, templateId, customerId, titulo), {
            dia, templateId, customerId, titulo, status: "erro", em: new Date().toISOString(), erro: r.erro
          });
        }
      } catch (e2) {}
    }
    resultados.push(r);
  }
  if (testeBackOffice) console.log("[central-email-enviar] teste back office " + JSON.stringify(resultados.map((x) => ({ templateId: x.templateId, status: x.status, erro: String(x.erro || "").slice(0, 160), whats: x.whats || "" }))));
  return responder(res, 200, { dia, resultados });
};

// Para a tela montar a mesma prévia que vai no e-mail.
module.exports.montarHtml = montarHtml;
module.exports.siengeJson = siengeJson;
module.exports.janelaEvento = janelaEvento;
// Para as rotas de acompanhamento (abertura e confirmações).
module.exports.lerDoc = lerDoc;
module.exports.gravarCampos = gravarCampos;
module.exports.lerEnvio = lerEnvio;
module.exports.rotuloUnidadeDoTitulo = rotuloUnidadeDoTitulo;
module.exports.enviosDoPeriodo = enviosDoPeriodo;
module.exports.tokenAbertura = tokenAbertura;
module.exports.montarAssunto = montarAssunto;
module.exports.quadroHtml = quadroHtml;
module.exports.gravarOcorrenciaEnvio = gravarOcorrenciaEnvio;
module.exports.diasRetornoDo = diasRetornoDo;
module.exports.comunicadoRecente = comunicadoRecente;
