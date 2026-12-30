/* Remessa avulsa: envio do boleto por e-mail.
   Depois que o back office gera o boleto avulso no Sienge, a tela manda aqui as parcelas escolhidas. Para cada uma:
   - busca a 2ª via no Sienge (/payment-slip-notification, a mesma do botão Boleto da Fila) e baixa o PDF;
   - pega o e-mail do cliente no cadastro do Sienge;
   - monta título e texto com a configuração da aba Configurações (config/remessa_avulsa_email), com as
     variáveis do Sienge (<nmCliente>, <dtCobranca>, <nmEmpreend>, <nuUnidade>, <nmEmpresa>);
   - envia pela caixa configurada (padrão recebimentos@mouraleite.com.br), com o boleto em anexo;
   - grava o envio em remessa_avulsa_envios/<título>_<parcela>. A mesma parcela não sai duas vezes (02/12/2026: sem reenvio). */

const { graphMailConfigured, sendMail, caixasPermitidas } = require("../../lib/graph-mail");
const { dados } = require("../../lib/dados-servidor");

/* Supabase: a configuração (config/remessa_avulsa_email) e cada envio (remessa_avulsa_envios/<título>_<parcela>)
   ficam em configuracoes, pela mesma camada da tela (DadosNucleo.lerConfig/gravarConfig, service role). */
async function lerDoc(caminho) {
  const [colecao, id] = String(caminho).split("/");
  const snap = await dados().DadosNucleo.lerConfig(id, colecao, { fresco: true });
  return snap && snap.exists() ? snap.data() : null;
}

async function gravarDoc(caminho, obj) {
  const [colecao, id] = String(caminho).split("/");
  await dados().DadosNucleo.gravarConfig(id, obj, null, colecao);
  return true;
}

/* Rastreio de abertura: a mesma assinatura da Central de e-mail (HMAC com o CRON_SECRET), com o id "ra-...". */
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

/** Lista os envios da remessa avulsa (para casar as confirmações de entrega e leitura). */
async function listarEnvios() {
  const snap = await dados().DadosNucleo.listarDocs("remessa_avulsa_envios");
  const lista = [];
  snap.forEach((d) => lista.push(Object.assign({ id: d.id }, d.data() || {})));
  return lista;
}

/** Junta campos ao envio já gravado (o gravarConfig substitui o documento inteiro). */
async function gravarCamposEnvio(id, campos) {
  const atual = await lerDoc("remessa_avulsa_envios/" + id);
  if (!atual) return false;
  await gravarDoc("remessa_avulsa_envios/" + id, Object.assign({}, atual, campos));
  return true;
}

const SIENGE = "https://api.sienge.com.br/mouraleite/public/api/v1";
const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_ITENS = 25;

const PADRAO = {
  remetente: "recebimentos@mouraleite.com.br",
  cc: "",
  assunto: "Boleto Mensal: <dtCobranca> | Moura Leite Loteamentos",
  corpo: [
    "Olá, <nmCliente>.",
    "",
    "Seu boleto referente a parcela de <dtCobranca> já está disponível em anexo.",
    "Cidade e loteamento: <nmEmpreend> | Quadra/Lote: <nuUnidade>",
    "",
    "🔑 Como acessar o boleto:",
    "1. Abra o arquivo do boleto;",
    "2. Insira a senha solicitada (seu CPF ou CNPJ completo, sem pontos e traços);",
    "3. O pagamento pode ser realizado a partir de 1 hora após o recebimento deste e-mail.",
    "⚠️ Antes de concluir o pagamento, confira se os dados do beneficiário correspondem às informações do boleto.",
    "",
    "📲 Canais de atendimento Moura Leite:",
    "Telefone/WhatsApp: 4020-2109",
    "E-mail: relacionamento@mouraleite.com.br",
    "Portal do Cliente: https://www.mouraleite.com.br/portaldocliente/",
    "",
    "✨ Indique e Ganhe:",
    "Agora que você já conquistou seu lote, que tal indicar amigos e familiares? Seus indicados compram com desconto, e você recebe R$ 500 por venda concretizada.",
    "Saiba mais em mouraleite.com.br/indique-e-ganhe",
    "",
    "Atenciosamente,",
    "",
    "Moura Leite Loteamentos"
  ].join("\n")
};

/* 10/12/2026: título apto na remessa, mas com parcela vencida em aberto: em vez da parcela do mês sai o boleto
   da(s) vencida(s), depois do OK do administrador. Texto próprio (configurável em config/remessa_avulsa_email). */
const PADRAO_VENCIDA = {
  assunto: "Boleto da parcela em aberto: vence em <dtCobranca> | Moura Leite Loteamentos",
  corpo: [
    "Olá, <nmCliente>.",
    "",
    "Identificamos o seu pagamento e agradecemos!",
    "Para que o seu contrato fique em dia, geramos o boleto da parcela em aberto (vencimento original <dtVencida>), que segue em anexo, com vencimento em <dtCobranca>.",
    "Cidade e loteamento: <nmEmpreend> | Quadra/Lote: <nuUnidade>"
  ].concat(PADRAO.corpo.split("\n").slice(4)).join("\n")
};

function responder(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
      if (raw.length > 1024 * 1024) reject(new Error("Pedido grande demais."));
    });
    req.on("end", () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { reject(new Error("JSON inválido.")); }
    });
    req.on("error", reject);
  });
}

function siengeAuth() {
  return "Basic " + Buffer.from((process.env.SIENGE_API_USER || "") + ":" + (process.env.SIENGE_API_PASSWORD || "")).toString("base64");
}

async function siengeJson(caminho) {
  // 10/12/2026: limite de chamadas do Sienge (429) ou instabilidade (5xx): espera e tenta de novo (até 3 vezes).
  let r;
  for (let i = 0; i < 4; i++) {
    r = await fetch(SIENGE + caminho, { headers: { Authorization: siengeAuth(), Accept: "application/json" } });
    if (!(r.status === 429 || r.status >= 500) || i === 3) break;
    await new Promise((ok) => setTimeout(ok, Number(process.env.REMAV_ESPERA_429_MS || 2500) * (i + 1)));
  }
  if (r.status === 404) return null;
  if (!r.ok) {
    // Leva o motivo que o Sienge devolve (ex.: 422 = parcela sem boleto gerado).
    let motivo = "";
    try {
      const b = await r.text();
      const j = b ? JSON.parse(b) : null;
      motivo = String((j && (j.clientMessage || j.developerMessage || j.message || (Array.isArray(j.errors) && j.errors.join("; ")))) || b || "").slice(0, 200);
    } catch (e) {}
    const err = new Error("Sienge respondeu " + r.status + " em " + caminho.split("?")[0] + (motivo ? ": " + motivo : ""));
    err.status = r.status;
    err.motivo = motivo;
    throw err;
  }
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

async function emailsDoCliente(customerId) {
  const c = await siengeJson("/customers/" + encodeURIComponent(customerId));
  return String((c && c.email) || "").split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter((e) => EMAIL_OK.test(e));
}

/** Conta corrente da linha ("Agencia: 000223 C/C: 99469-0" → "99469-0"). */
function contaDaLinha(conta) {
  const m = String(conta || "").match(/C\/C:\s*([\dXx-]+)/i);
  return m ? m[1].trim() : "";
}

/**
 * 02/12/2026: gera o boleto da parcela no Sienge (cobrança registrada no banco) pela API de cobrança de parcelas
 * (/prepayment-slip-register, conector Recebimentos Instantâneos), igual ao boleto avulso do back office:
 * um boleto por parcela, no vencimento original, valor cheio (sem valor presente), com a correção anual, pela
 * conta corrente da linha (cadastrada no centro de custo).
 */
async function gerarBoletoSienge(it) {
  const companyId = Number(it.empresaId);
  const accountNumber = contaDaLinha(it.conta);
  const venc = String(it.vencimento || "").slice(0, 10);
  if (!companyId || !accountNumber) throw new Error("Sem empresa ou conta corrente cadastrada no centro de custo; o Integra não consegue gerar o boleto desta parcela (título " + it.titulo + ", parcela " + it.parcela + ").");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(venc)) throw new Error("Vencimento da parcela inválido para gerar o boleto.");
  const corpo = {
    companyId, accountNumber, newDueDate: venc,
    installments: [{ billId: Number(it.titulo), installmentId: Number(it.parcela) }],
    groupBy: "INSTALLMENT", matchDueDate: "ALL",
    calculatePresentValue: false, percentPresentValue: 0, correctAnnualInstallment: true
  };
  const r = await fetch(SIENGE + "/prepayment-slip-register/", {
    method: "POST",
    headers: { Authorization: siengeAuth(), Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(corpo)
  });
  if (!r.ok) {
    let motivo = "";
    try { const b = await r.text(); const j = b ? JSON.parse(b) : null; motivo = String((j && (j.clientMessage || j.developerMessage)) || b || "").slice(0, 200); } catch (e) {}
    throw new Error("O Sienge não gerou o boleto (título " + it.titulo + ", parcela " + it.parcela + ", HTTP " + r.status + ")" + (motivo ? ": " + motivo : "") + ". Nada foi enviado.");
  }
  return true;
}

/** 2ª via do boleto no Sienge. Sem boleto e com os dados da linha, gera o boleto primeiro (02/12/2026). */
async function boletoPdf(titulo, parcela, it, aoGerar) {
  const segundaVia = () => siengeJson("/payment-slip-notification?billReceivableId=" + encodeURIComponent(titulo) + "&installmentId=" + encodeURIComponent(parcela));
  let j;
  try {
    j = await segundaVia();
  } catch (e) {
    if (!(e && e.status === 422)) throw e;
    if (!it) {
      throw new Error("O boleto desta parcela (título " + titulo + ", parcela " + parcela + ") já foi gerado pelo Integra, mas a 2ª via ainda não está disponível no Sienge, ou a parcela já foi paga. Nada foi enviado; tente de novo em alguns minutos."
        + (e.motivo ? " Sienge: " + e.motivo : ""));
    }
    // Sem boleto: gera no Sienge e busca a 2ª via (o registro pode levar alguns segundos).
    await gerarBoletoSienge(it);
    if (typeof aoGerar === "function") { try { await aoGerar(); } catch (e3) {} }
    let ultimo = e;
    for (let tentativa = 0; tentativa < 5 && !j; tentativa++) {
      await new Promise((res) => setTimeout(res, 2500));
      try { j = await segundaVia(); } catch (e2) { ultimo = e2; if (!(e2 && e2.status === 422)) throw e2; }
    }
    if (!j) {
      throw new Error("Boleto gerado no Sienge (título " + titulo + ", parcela " + parcela + "), mas a 2ª via ainda não ficou disponível. Clique em Tentar de novo em alguns minutos: o boleto não será gerado de novo."
        + (ultimo && ultimo.motivo ? " Sienge: " + ultimo.motivo : ""));
    }
  }
  const item = j && Array.isArray(j.results) && j.results[0];
  const url = item && (item.urlReport || item.url);
  if (!url) throw new Error("O boleto desta parcela ainda não foi gerado no Sienge.");
  if (!/^https:\/\//i.test(String(url))) throw new Error("Link do boleto inválido.");
  const r = await fetch(url);
  const buf = Buffer.from(await r.arrayBuffer());
  if (!r.ok || buf.slice(0, 5).toString() !== "%PDF-") throw new Error("Não foi possível baixar o PDF do boleto.");
  if (buf.length > 8 * 1024 * 1024) throw new Error("O boleto passa de 8 MB.");
  return { buf, linha: String(item.digitableLine || item.digitableNumber || "") };
}

function esc(v) {
  return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function dataBr(iso) {
  const p = String(iso || "").slice(0, 10).split("-");
  return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : "";
}

/** Variáveis no formato do Sienge. O valor sai do pedido da tela (a linha do batimento). */
function aplicar(texto, it) {
  const nome = String(it.cliente || "").trim();
  const v = {
    "<nmCliente>": nome
      ? nome.toLowerCase().split(/\s+/).map((p, i) => (i > 0 && /^(de|da|do|das|dos|e)$/.test(p) ? p : p.charAt(0).toUpperCase() + p.slice(1))).join(" ")
      : "cliente",
    "<dtCobranca>": dataBr(it.vencimento) || String(it.vencimento || ""),
    "<nmEmpreend>": String(it.empreendimento || "").trim() || "—",
    "<nuUnidade>": String(it.unidade || "").trim() || "—",
    // 02/12/2026: nome da empresa do título (beneficiário do boleto).
    "<nmEmpresa>": String(it.empresa || "").trim() || "—",
    // 10/12/2026: vencimento original da(s) parcela(s) em aberto (boleto da vencida).
    "<dtVencida>": (it.vencidas || []).map((x) => dataBr(x.vencimento)).filter(Boolean).join(", ") || "—"
  };
  let s = String(texto || "");
  Object.keys(v).forEach((k) => { s = s.split(k).join(v[k]); });
  return s;
}

/* 10/12/2026: variável <extrato>. Com ela no texto, o e-mail leva também o extrato do contrato em PDF (o mesmo da
   Área do cliente, /customer-financial-statements/pdf) e a variável vira uma frase avisando. Se o Sienge não devolver o
   extrato, o boleto sai igual e a frase aponta a Área do cliente. */
const FRASE_EXTRATO = "O extrato do seu contrato segue em anexo.";
async function extratoPdf(clienteId, titulo) {
  const base = "/customer-financial-statements/pdf?customerId=" + encodeURIComponent(clienteId) + "&billReceivableId=" + encodeURIComponent(titulo) + "&includeSubJudice=true";
  for (const x of ["N", "S"]) {
    let j;
    try { j = await siengeJson(base + "&includeRemadeInstallments=" + x + "&includeRenegotiation=" + x); }
    catch (e) { if (e && (e.status === 422 || e.status === 400)) continue; throw e; }
    const r0 = (j && Array.isArray(j.results) && j.results[0]) || j || {};
    const u = String(r0.urlReport || r0.url || r0.value || "");
    if (!/^https:\/\/[^/]*sienge\.com\.br\//i.test(u)) continue;
    const r = await fetch(u);
    const buf = Buffer.from(await r.arrayBuffer());
    if (!r.ok || buf.slice(0, 5).toString() !== "%PDF-" || buf.length > 8 * 1024 * 1024) continue;
    return buf;
  }
  return null;
}
async function comExtrato(texto, it, base) {
  if (String(texto || "").indexOf("<extrato>") < 0) return { texto, anexos: [] };
  let buf = null;
  try { if (it.clienteId && it.titulo) buf = await extratoPdf(it.clienteId, it.titulo); }
  catch (e) { console.warn("[remessa-avulsa-email] extrato " + it.titulo + ": " + String((e && e.message) || e).slice(0, 160)); }
  const frase = buf ? FRASE_EXTRATO
    : "O extrato do seu contrato está disponível na Área do cliente: " + (base || "https://integra-mouraleite.vercel.app") + "/cliente";
  return {
    texto: String(texto).split("<extrato>").join(frase),
    anexos: buf ? [{ name: "Extrato " + it.titulo + ".pdf", contentType: "application/pdf", contentBytes: buf.toString("base64") }] : []
  };
}

function htmlDe(corpo) {
  return "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1f2937;line-height:1.5;\">"
    + esc(corpo).replace(/\*\*([^*\r\n]+?)\*\*/g, "<strong>$1</strong>").replace(/\r?\n/g, "<br>") + "</div>";
}

function agoraDia() {
  const p = {};
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date()).forEach((x) => { p[x.type] = x.value; });
  return p.year + "-" + p.month + "-" + p.day;
}

// Erro passageiro (limite de chamadas, Sienge fora do ar, rede): o envio automático tenta de novo mais tarde.
function erroPassageiro(msg) {
  return /\b(429|50[0-9])\b|rate limit|timeout|timed out|ECONN|ETIMEDOUT|fetch failed|socket hang up|network/i.test(String(msg || ""));
}

module.exports = async function handler(req, res) {
  if (String(req.method || "").toUpperCase() !== "POST") return responder(res, 405, { error: "Use POST." });
  if (!graphMailConfigured()) return responder(res, 503, { error: "O envio de e-mail do Microsoft 365 não está configurado na Vercel." });
  let corpo;
  try { corpo = await lerCorpo(req); } catch (e) { return responder(res, 400, { error: e.message }); }
  /* 09/12/2026: "Testar caixas de envio": um e-mail curto de cada caixa liberada, só para quem está logado. */
  if (corpo && corpo.acao === "testar-caixas") {
    const para = String(req.integraEmail || "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+$/.test(para)) return responder(res, 401, { error: "Faça login de novo." });
    const caixas = caixasPermitidas();
    const resultados = [];
    for (const caixa of caixas) {
      try {
        await sendMail({ from: caixa, to: para, subject: "Teste de envio do Integra - " + caixa,
          html: "<p>Teste de envio do Integra pela caixa <b>" + caixa + "</b> em " + new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) + ".</p><p>Se chegou, esta caixa está enviando.</p>" });
        resultados.push({ caixa, ok: true });
      } catch (e) {
        resultados.push({ caixa, ok: false, erro: String((e && e.message) || e).slice(0, 300) });
      }
    }
    console.log("[remessa-avulsa-email] teste de caixas " + JSON.stringify(resultados.map((r) => r.caixa + ":" + (r.ok ? "ok" : r.erro))));
    return responder(res, 200, { para, resultados });
  }
  if (!process.env.SIENGE_API_USER || !process.env.SIENGE_API_PASSWORD) return responder(res, 503, { error: "Credenciais do Sienge não configuradas." });
  /* 23/12/2026: confere no Sienge (só leitura) quais boletos enviados já foram pagos. */
  if (corpo && corpo.acao === "conferir-pagos") {
    try { return responder(res, 200, await conferirPagos()); }
    catch (e) { return responder(res, 500, { error: String((e && e.message) || e).slice(0, 300) }); }
  }
  /* 10/12/2026: OK do administrador para o boleto da parcela vencida (pendência criada pelo envio automático). */
  if (corpo && corpo.acao === "aprovar-vencida") {
    const quem = String(req.integraEmail || "").trim().toLowerCase();
    if (!(await ehAdmin(quem))) return responder(res, 403, { error: "Só o administrador aprova este envio." });
    const id = String(corpo.id || "").replace(/[^\d_]/g, "");
    try {
      if (corpo.reavaliar === true) return responder(res, 200, await reavaliarVencidas(quem));
      const r = corpo.propor === true ? await proporVencida(id, quem)
        : corpo.enviar === true
        ? await enviarVencida(id, { por: quem, base: baseUrl(req), forcar: corpo.forcar === true })
        : await descartarVencida(id, quem, String(corpo.motivo || "").slice(0, 200));
      return responder(res, 200, r);
    } catch (e) {
      return responder(res, e.http || 500, Object.assign({ error: String((e && e.message) || e).slice(0, 300) }, e.promessa ? { promessa: e.promessa } : {}, e.descartado ? { descartado: true } : {}));
    }
  }
  const itens = Array.isArray(corpo.itens) ? corpo.itens.slice(0, MAX_ITENS) : [];
  if (!itens.length) return responder(res, 400, { error: "Nada para enviar." });
  const out = await enviarItens(itens, { por: String(req.integraEmail || "").toLowerCase(), base: baseUrl(req) });
  return responder(res, 200, out);
};

/* 09/12/2026: o envio de cada parcela fica numa função, usada pela tela (handler acima) e pelo envio automático
   do batimento das 7h (remessa-avulsa-auto). */
async function enviarItens(itens, opts) {
  opts = opts || {};
  // 02/12/2026: boleto já enviado por aqui não sai de novo pela remessa avulsa (o pedido "reenviar" é ignorado).
  const reenviar = false;

  const salvo = (await lerDoc("config/remessa_avulsa_email")) || {};
  const cfg = {
    // Vazio = caixa padrão do Integra (GRAPH_MAILBOX); sem configuração gravada, recebimentos@.
    remetente: String(salvo.remetente != null ? salvo.remetente : PADRAO.remetente).trim().toLowerCase(),
    cc: String(salvo.cc || ""),
    assunto: String(salvo.assunto || PADRAO.assunto),
    corpo: String(salvo.corpo || PADRAO.corpo)
  };
  const cc = cfg.cc.split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter((e) => EMAIL_OK.test(e));
  const dia = agoraDia();
  const por = String(opts.por || "").toLowerCase();
  const resultados = [];

  for (const bruto of itens) {
    const it = {
      titulo: String((bruto && bruto.titulo) || "").replace(/\D/g, ""),
      parcela: String((bruto && bruto.parcela) || "").replace(/\D/g, ""),
      clienteId: String((bruto && bruto.clienteId) || "").replace(/\D/g, ""),
      cliente: String((bruto && bruto.cliente) || "").slice(0, 200),
      empreendimento: String((bruto && bruto.empreendimento) || "").slice(0, 200),
      unidade: String((bruto && bruto.unidade) || "").slice(0, 120),
      vencimento: String((bruto && bruto.vencimento) || "").slice(0, 10),
      empresaId: String((bruto && bruto.empresaId) || "").replace(/\D/g, ""),
      empresa: String((bruto && bruto.empresa) || "").slice(0, 200),
      conta: String((bruto && bruto.conta) || "").slice(0, 80)
    };
    const r = { titulo: it.titulo, parcela: it.parcela };
    // Vencimento já passado: não envia (o operador contata o cliente para gerar o boleto em outra data).
    if (/^\d{4}-\d{2}-\d{2}$/.test(it.vencimento) && it.vencimento < dia) {
      r.status = "vencido";
      r.erro = "Vencimento já passou: contate o cliente para gerar o boleto em outra data.";
      resultados.push(r);
      continue;
    }
    const id = it.titulo + "_" + it.parcela;
    let ja = null;
    let boletoGeradoEm = "";
    try {
      if (!it.titulo || !it.parcela || !it.clienteId) throw new Error("Título, parcela ou cliente faltando.");
      ja = await lerDoc("remessa_avulsa_envios/" + id);
      if (ja && ja.status === "enviado" && !reenviar) {
        r.status = "ja-enviado";
        r.em = ja.em || "";
        resultados.push(r);
        continue;
      }
      const para = await emailsDoCliente(it.clienteId);
      // 30/12/2026 (Israel: "se não tem e-mail, não enviar"): não gera boleto e não conta como erro.
      if (!para.length) {
        r.status = "sem_email";
        r.erro = "Cliente sem e-mail no cadastro do Sienge.";
        if (!(ja && ja.status === "enviado")) {
          await gravarDoc("remessa_avulsa_envios/" + id, { dia, titulo: it.titulo, parcela: it.parcela, status: "sem_email", erro: r.erro,
            em: new Date().toISOString(), por, clienteId: it.clienteId, cliente: it.cliente, vencimento: it.vencimento, boletoGeradoEm: "" });
        }
        resultados.push(r);
        continue;
      }
      // O boleto só é gerado uma vez: se já foi gerado por aqui, só busca a 2ª via.
      boletoGeradoEm = (ja && ja.boletoGeradoEm) || "";
      const boleto = await boletoPdf(it.titulo, it.parcela, boletoGeradoEm ? null : it, async () => {
        boletoGeradoEm = new Date().toISOString();
        await gravarDoc("remessa_avulsa_envios/" + id, {
          dia, titulo: it.titulo, parcela: it.parcela, status: "gerado", boletoGeradoEm, boletoGeradoPor: por, em: boletoGeradoEm, por
        });
      });
      const assunto = aplicar(cfg.assunto, it).replace(/[\r\n]+/g, " ").trim().slice(0, 250);
      const ext = await comExtrato(aplicar(cfg.corpo, it), it, opts.base);
      const texto = ext.texto;
      // 02/12/2026: igual à Central de e-mail, pede confirmação de entrega e de leitura e põe a imagem de rastreio
      // de abertura (id "ra-<título>_<parcela>", lido por /api/email-aberto).
      const tok = tokenAbertura("ra-" + id);
      const base = opts.base || "";
      const pixel = tok && base
        ? "<img src=\"" + base + "/api/email-aberto?e=" + encodeURIComponent("ra-" + id) + "&t=" + tok + "\" width=\"1\" height=\"1\" alt=\"\" style=\"display:block;width:1px;height:1px;border:0;\">"
        : "";
      await sendMail({
        from: cfg.remetente,
        to: para.join(","),
        cc: cc.join(","),
        subject: assunto,
        html: htmlDe(texto) + pixel,
        attachments: [{ name: "Boleto " + it.titulo + "-" + it.parcela + ".pdf", contentType: "application/pdf", contentBytes: boleto.buf.toString("base64") }].concat(ext.anexos),
        confirmarEntrega: true,
        confirmarLeitura: true
      });
      r.status = "enviado";
      r.para = para.join(", ");
      await gravarDoc("remessa_avulsa_envios/" + id, {
        dia, titulo: it.titulo, parcela: it.parcela, clienteId: it.clienteId, cliente: it.cliente,
        vencimento: it.vencimento, status: "enviado", em: new Date().toISOString(), por,
        de: cfg.remetente, caixa: String(cfg.remetente || process.env.GRAPH_MAILBOX || "").trim().toLowerCase(),
        para: para.join(", "), cc: cc.join(", "), assunto, erro: "",
        boletoGeradoEm: boletoGeradoEm || "", confirmacoesPedidas: true, rastreio: !!pixel
      });
    } catch (e) {
      r.status = "erro";
      r.erro = String((e && e.message) || e).slice(0, 240);
      console.warn("[remessa-avulsa-email] " + JSON.stringify({ titulo: it.titulo, parcela: it.parcela, erro: r.erro }));
      try {
        // Falha num reenvio não apaga o registro do envio que já tinha dado certo.
        if (it.titulo && it.parcela && !(ja && ja.status === "enviado")) {
          await gravarDoc("remessa_avulsa_envios/" + id, {
            dia, titulo: it.titulo, parcela: it.parcela, status: "erro", erro: r.erro, em: new Date().toISOString(), por,
            clienteId: it.clienteId, cliente: it.cliente, vencimento: it.vencimento,
            boletoGeradoEm: boletoGeradoEm || ""
          });
        }
      } catch (e2) {}
    }
    resultados.push(r);
  }
  return { dia, resultados };
}

/* ---------- 10/12/2026: parcela vencida antes da do mês ----------
   Regra: o título apto (parcela do mês sem boleto) que tem parcela vencida em aberto não recebe o boleto do mês.
   Com atraso de até 30 dias (contado do 1º dia útil a partir do vencimento), sai um boleto só das vencidas, com
   vencimento em até 7 dias úteis e no máximo no 31º dia depois do vencimento (ex.: venceu 15/11, domingo, conta de
   16/11: no máximo 17/12). Esses envios esperam o OK do administrador (pop-up no Integra). */
const { addBusinessDaysIso } = require("../../lib/br-calendar");
const bol = require("../../lib/boleto-cobranca");
const MAX_UTEIS_VENCIDA = 7, LIMITE_ATRASO = 31;

function somaDias(iso, n) { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function diasEntre(a, b) { return Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5); }
const ehUtil = (iso) => addBusinessDaysIso(somaDias(iso, -1), 1) === iso;
/** Vencimento do boleto da vencida: { vencimento, atraso, limite } ou { fora: motivo }. */
function vencimentoDaVencida(vencMaisAntiga, hoje) {
  const efetivo = addBusinessDaysIso(somaDias(vencMaisAntiga, -1), 1);
  const atraso = Math.max(0, diasEntre(efetivo, hoje));
  const limite = somaDias(efetivo, LIMITE_ATRASO);
  let v = addBusinessDaysIso(hoje, MAX_UTEIS_VENCIDA);
  if (v > limite) v = limite;
  while (!ehUtil(v)) v = somaDias(v, -1);
  if (v <= hoje) return { fora: "Atraso de " + atraso + " dias: passou do limite de " + LIMITE_ATRASO + " dias para o boleto da vencida.", atraso, limite };
  return { vencimento: v, atraso, limite };
}

async function ehAdmin(email) {
  if (!email) return false;
  try {
    const { cadastrosAtivos } = require("../../lib/integra-auth");
    const cad = await cadastrosAtivos(email);
    return Array.isArray(cad) && cad.some((x) => String(x.perfil || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase().replace(/\s+/g, " ").match(/^ADMINISTRADOR( PRINCIPAL)?$/));
  } catch (e) { return false; }
}

const valorParcela = (i) => {
  const v = [i.balanceDue, i.currentBalance, i.balance, i.correctedValueWithoutAdditions, i.originalValue, i.value].map(Number).find((x) => Number.isFinite(x));
  return Math.round((v || 0) * 100) / 100;
};

/* 11/12/2026: parcela vencida cujo boleto (gerado no Sienge) ainda vale, dentro de 28 dias do vencimento do próprio
   boleto (bol.linhaValida, a mesma regra da ficha), não conta: o cliente já tem como pagar. No máximo 4 consultas de
   2ª via por título (só as marcadas com boleto gerado), para não estourar o limite do Sienge.
   Devolve { abertas, validos: [{ parcela, vencimento }] }. */
async function vencidasSemBoletoValido(titulo, hoje) {
  const l = await bol.parcelasVencidas(titulo, hoje);
  const validos = [];
  // 15/12/2026: boleto avulso gerado no Sienge nem sempre marca generatedBillet na parcela: sem marcação nenhuma,
  // consulta a 2ª via das vencidas mesmo assim (como o boletoValido da Central de e-mail).
  // Marcadas primeiro, depois as demais, até 4 consultas.
  const consultar = l.filter((i) => i.generatedBillet === true).concat(l.filter((i) => i.generatedBillet !== true)).slice(0, 4);
  for (const i of consultar) {
    let sv = null;
    try { sv = await bol.segundaVia(titulo, i.installmentId); } catch (e) { if (!(e && (e.status === 422 || e.status === 404))) throw e; }
    if (!sv || !sv.linha) continue;
    const v = bol.linhaValida(sv.linha, String(i.dueDate || "").slice(0, 10), hoje);
    if (v) validos.push({ parcela: String(i.installmentId), vencimento: v });
  }
  const ids = new Set(validos.map((x) => x.parcela));
  return { abertas: l.filter((i) => !ids.has(String(i.installmentId))), validos };
}

/** Envio automático: a linha tem parcela vencida sem boleto válido? Devolve essas vencidas (mais antiga primeiro) ou []. */
async function vencidasDoTitulo(titulo, hoje) {
  const l = (await vencidasSemBoletoValido(titulo, hoje)).abertas;
  return l.map((i) => ({ parcela: String(i.installmentId), numero: i.installmentNumber || null, vencimento: String(i.dueDate || "").slice(0, 10), valor: valorParcela(i) }));
}

/* 11/12/2026: promessa de pagamento registrada pelo operador nas ocorrências (customer_notes). Antes de propor o boleto
   da vencida: promessa ativa (data de hoje em diante) segura a proposta até a data; promessa quebrada ou vencida vai
   junto como contexto. Mesmas regras da ficha (js/nucleo/app.js): ignora Cancelada; nota de outro título não vale. */
const somaDiasIso = (iso, n) => { const d = new Date(String(iso).slice(0, 10) + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
async function promessaDoCliente(clienteId, titulo, hoje) {
  if (!clienteId) return null;
  const { supabaseAdmin } = require("../../lib/supabase-admin");
  const r = await supabaseAdmin().from("customer_notes")
    .select("promise_date, promise_status, status, receivable_bill_id, author, canal, text, date")
    .eq("customer_id", String(clienteId)).gte("promise_date", somaDiasIso(hoje, -30))
    .order("date", { ascending: false }).limit(30);
  if (r.error) throw new Error("ocorrências: " + r.error.message);
  const L = (r.data || []).filter((n) => n.promise_date && String(n.status || "") !== "Cancelada"
    && (!n.receivable_bill_id || String(n.receivable_bill_id) === String(titulo)));
  const forma = (n, ativa) => ({ data: String(n.promise_date).slice(0, 10), status: n.promise_status || "", autor: String(n.author || ""), canal: String(n.canal || ""),
    texto: String(n.text || "").replace(/\s+/g, " ").trim().slice(0, 140), ativa, quebrada: !ativa });
  const fechada = (n) => n.promise_status === "Cumprido" || n.promise_status === "Quebrado";
  const ativa = L.filter((n) => !fechada(n) && String(n.promise_date).slice(0, 10) >= hoje).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
  if (ativa) return forma(ativa, true);
  const quebrada = L.filter((n) => n.promise_status === "Quebrado" || (n.promise_status !== "Cumprido" && String(n.promise_date).slice(0, 10) < hoje))[0];
  return quebrada ? forma(quebrada, false) : null;
}

/** Grava a pendência (sem gerar nada no Sienge) para o OK do administrador. */
async function criarPendenciaVencida(linha, vencidas, hoje) {
  const id = String(linha.titulo) + "_" + String(linha.parcela);
  const ja = await lerDoc("remessa_avulsa_envios/" + id);
  if (ja && (ja.status === "enviado" || ja.status === "aguardando_ok" || ja.status === "descartado")) return ja.status;
  const v = vencimentoDaVencida(vencidas[0].vencimento, hoje);
  let promessa = null;
  try { promessa = await promessaDoCliente(linha.clienteId, linha.titulo, hoje); }
  catch (e) { console.warn("[remessa-avulsa] promessa " + linha.titulo + ": " + e.message); }
  // A promessa que segurava a proposta passou da data: entra como "não cumprida".
  if (!promessa && ja && ja.status === "promessa_ativa" && ja.promessa) promessa = Object.assign({}, ja.promessa, { ativa: false, quebrada: true });
  const status = v.fora ? "fora_regra" : promessa && promessa.ativa ? "promessa_ativa" : "aguardando_ok";
  await gravarDoc("remessa_avulsa_envios/" + id, {
    dia: hoje, titulo: String(linha.titulo), parcela: String(linha.parcela), clienteId: String(linha.clienteId || ""), cliente: linha.cliente || "",
    vencimento: linha.vencimento || "", status, tipo: "vencida", em: new Date().toISOString(), por: "batimento-automatico",
    vencidas, atrasoDias: v.atraso, vencimentoProposto: v.vencimento || "", erro: v.fora || "", promessa: promessa || null,
    linha: { titulo: linha.titulo, parcela: linha.parcela, clienteId: linha.clienteId, cliente: linha.cliente, empreendimento: linha.empreendimento, unidade: linha.unidade,
      vencimento: linha.vencimento, empresaId: linha.empresaId, empresa: linha.empresa, conta: linha.conta, cc: linha.cc }
  });
  return status;
}

/** Reconfere no Sienge as pendências do aviso: a que já tem boleto válido (ou não tem mais vencida) sai da lista. */
async function reavaliarVencidas(por) {
  const hoje = agoraDia();
  const lista = (await listarEnvios()).filter((e) => e.tipo === "vencida" && (e.status === "aguardando_ok" || e.status === "promessa_ativa") && !e.boletoGeradoEm);
  const saida = { conferidos: 0, descartados: [] };
  for (const e of lista.slice(0, 40)) {
    const id = String(e.titulo) + "_" + String(e.parcela);
    const doc = await lerDoc("remessa_avulsa_envios/" + id); if (!doc) continue;
    let sb; try { sb = await vencidasSemBoletoValido(doc.titulo, hoje); } catch (err) { continue; }
    saida.conferidos++;
    if (sb.abertas.length) continue;
    const motivo = sb.validos.length ? "O cliente já tem boleto válido da parcela em aberto (vence " + sb.validos[0].vencimento.split("-").reverse().join("/") + ")." : "O cliente já não tem parcela vencida em aberto.";
    await gravarDoc("remessa_avulsa_envios/" + id, Object.assign({}, doc, { status: "descartado", decididoPor: por || "reconferido-sienge", decididoEm: new Date().toISOString(), erro: motivo }));
    saida.descartados.push({ id, motivo });
  }
  return saida;
}

/** Promessa ativa: o administrador decide propor o boleto mesmo assim (vira aguardando_ok). */
async function proporVencida(id, por) {
  const doc = await lerDoc("remessa_avulsa_envios/" + id);
  if (!doc || doc.status !== "promessa_ativa") throw Object.assign(new Error("Este envio não está segurado por promessa."), { http: 409 });
  await gravarDoc("remessa_avulsa_envios/" + id, Object.assign({}, doc, { status: "aguardando_ok", propostoPor: por, propostoEm: new Date().toISOString() }));
  return { ok: true, status: "aguardando_ok" };
}

async function descartarVencida(id, por, motivo) {
  const doc = await lerDoc("remessa_avulsa_envios/" + id);
  if (!doc || (doc.status !== "aguardando_ok" && doc.status !== "promessa_ativa")) throw Object.assign(new Error("Este envio não está aguardando OK."), { http: 409 });
  await gravarDoc("remessa_avulsa_envios/" + id, Object.assign({}, doc, { status: "descartado", decididoPor: por, decididoEm: new Date().toISOString(), erro: motivo || "Não enviado pelo administrador." }));
  return { ok: true, status: "descartado" };
}

/** OK do administrador: relê as vencidas, gera um boleto só delas (overdue-receivable-bill) e manda o e-mail. */
async function enviarVencida(id, opts) {
  const doc = await lerDoc("remessa_avulsa_envios/" + id);
  if (!doc || doc.status !== "aguardando_ok") throw Object.assign(new Error("Este envio não está aguardando OK (pode já ter sido decidido)."), { http: 409 });
  const it = Object.assign({}, doc.linha || {});
  const hoje = agoraDia();
  // Promessa registrada depois da proposta: pergunta antes (forcar = o administrador confirmou).
  if (!opts.forcar && !doc.boletoGeradoEm) {
    let p = null; try { p = await promessaDoCliente(it.clienteId, it.titulo, hoje); } catch (e) { console.warn("[remessa-avulsa] promessa " + it.titulo + ": " + e.message); }
    if (p && p.ativa) throw Object.assign(new Error("O operador registrou promessa de pagamento para " + p.data.split("-").reverse().join("/") + (p.autor ? " (" + p.autor + ")" : "") + "."), { http: 409, promessa: p });
  }
  const sb = await vencidasSemBoletoValido(it.titulo, hoje);
  const vencidas = sb.abertas.map((i) => ({ parcela: String(i.installmentId), numero: i.installmentNumber || null, vencimento: String(i.dueDate || "").slice(0, 10), valor: valorParcela(i) }));
  if (!vencidas.length && sb.validos.length && !doc.boletoGeradoEm) {
    const motivo = "O cliente já tem boleto válido da parcela em aberto (vence " + sb.validos[0].vencimento.split("-").reverse().join("/") + "). Nada foi gerado.";
    await gravarDoc("remessa_avulsa_envios/" + id, Object.assign({}, doc, { status: "descartado", decididoPor: "reconferido-sienge", decididoEm: new Date().toISOString(), erro: motivo }));
    throw Object.assign(new Error(motivo), { http: 409, descartado: true });
  }
  if (!vencidas.length) throw Object.assign(new Error("O cliente já não tem parcela vencida em aberto: nada a enviar. A parcela do mês volta para o fluxo normal."), { http: 409 });
  const v = vencimentoDaVencida(vencidas[0].vencimento, hoje);
  if (v.fora) throw Object.assign(new Error(v.fora), { http: 409 });
  const para = await emailsDoCliente(it.clienteId);
  if (!para.length) throw Object.assign(new Error("Cliente sem e-mail no cadastro do Sienge."), { http: 409 });
  const salvo = (await lerDoc("config/remessa_avulsa_email")) || {};
  const remetente = String(salvo.remetente != null ? salvo.remetente : PADRAO.remetente).trim().toLowerCase();
  const cc = String(salvo.cc || "").split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter((e) => EMAIL_OK.test(e));
  const companyId = Number(it.empresaId), conta = contaDaLinha(it.conta);
  if (!companyId || !conta) throw Object.assign(new Error("Sem empresa ou conta corrente do centro de custo para gerar o boleto."), { http: 409 });
  // Boleto já gerado numa aprovação anterior (2ª via demorou): não gera de novo, só busca e envia.
  const jaGerado = !!(doc.boletoGeradoEm && String(doc.boletoGeradoEm).slice(0, 10) === hoje.slice(0, 10));
  const r = jaGerado ? { ok: true } : await fetch(SIENGE + "/overdue-receivable-bill", {
    method: "POST", headers: { Authorization: siengeAuth(), Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ receivableBillId: Number(it.titulo), companyId, checkingAccountId: conta, newDueDate: v.vencimento,
      interestPercentage: 1, finePercentage: 2, insurancepercentage: 0, correctAnnualInstallment: false,
      groupedInstalments: vencidas.length > 1, installments: vencidas.map((x) => ({ installmentId: Number(x.parcela) })) })
  });
  if (!r.ok) {
    let motivo = ""; try { const b = await r.text(); const j = b ? JSON.parse(b) : null; motivo = String((j && (j.clientMessage || j.developerMessage)) || b || "").slice(0, 200); } catch (e) {}
    throw Object.assign(new Error("O Sienge não gerou o boleto da vencida (HTTP " + r.status + ")" + (motivo ? ": " + motivo : "") + ". Nada foi enviado."), { http: 502 });
  }
  const geradoEm = jaGerado ? doc.boletoGeradoEm : new Date().toISOString();
  if (!jaGerado) await gravarDoc("remessa_avulsa_envios/" + id, Object.assign({}, doc, { status: "aguardando_ok", boletoGeradoEm: geradoEm, vencimentoProposto: v.vencimento }));
  let boleto = null;
  for (let t = 0; t < 6 && !boleto; t++) {
    await new Promise((ok) => setTimeout(ok, Number(process.env.REMAV_ESPERA_MS) || 2500));
    try { boleto = await boletoPdf(it.titulo, vencidas[0].parcela, null); } catch (e) { if (!/422|ainda não|já foi gerado/i.test(String(e.message))) throw e; }
  }
  if (!boleto) throw Object.assign(new Error("Boleto da vencida gerado no Sienge, mas a 2ª via ainda não ficou disponível. Aprove de novo em alguns minutos: o e-mail sai com o boleto já gerado."), { http: 202 });
  const dados2 = Object.assign({}, it, { vencimento: v.vencimento, vencidas });
  const assunto = aplicar(String(salvo.assuntoVencida || PADRAO_VENCIDA.assunto), dados2).replace(/[\r\n]+/g, " ").trim().slice(0, 250);
  const ext = await comExtrato(aplicar(String(salvo.corpoVencida || PADRAO_VENCIDA.corpo), dados2), it, opts.base);
  const texto = ext.texto;
  const tok = tokenAbertura("ra-" + id);
  const pixel = tok && opts.base ? "<img src=\"" + opts.base + "/api/email-aberto?e=" + encodeURIComponent("ra-" + id) + "&t=" + tok + "\" width=\"1\" height=\"1\" alt=\"\" style=\"display:block;width:1px;height:1px;border:0;\">" : "";
  await sendMail({ from: remetente, to: para.join(","), cc: cc.join(","), subject: assunto, html: htmlDe(texto) + pixel,
    attachments: [{ name: "Boleto " + it.titulo + "-" + vencidas.map((x) => x.parcela).join("-") + ".pdf", contentType: "application/pdf", contentBytes: boleto.buf.toString("base64") }].concat(ext.anexos),
    confirmarEntrega: true, confirmarLeitura: true });
  await gravarDoc("remessa_avulsa_envios/" + id, Object.assign({}, doc, {
    status: "enviado", tipo: "vencida", em: new Date().toISOString(), por: opts.por, decididoPor: opts.por, decididoEm: new Date().toISOString(),
    de: remetente, caixa: remetente, para: para.join(", "), cc: cc.join(", "), assunto, erro: "", vencidas, vencimentoProposto: v.vencimento,
    boletoGeradoEm: doc.boletoGeradoEm || geradoEm, confirmacoesPedidas: true, rastreio: !!pixel
  }));
  return { ok: true, status: "enviado", para: para.join(", "), vencimento: v.vencimento };
}

module.exports.PADRAO_VENCIDA = PADRAO_VENCIDA;
module.exports.extratoPdf = extratoPdf;
module.exports.emailsDoCliente = emailsDoCliente;
module.exports.vencimentoDaVencida = vencimentoDaVencida;
module.exports.vencidasDoTitulo = vencidasDoTitulo;
module.exports.criarPendenciaVencida = criarPendenciaVencida;
module.exports.promessaDoCliente = promessaDoCliente;
module.exports.vencidasSemBoletoValido = vencidasSemBoletoValido;
module.exports.reavaliarVencidas = reavaliarVencidas;
module.exports._valorPago = (i) => valorPago(i);

/* 23/12/2026: marca nos envios dos últimos 45 dias se a parcela do boleto já foi paga no Sienge.
   Uma consulta de parcelas por título; para perto de 50 s (a tela chama de novo depois). Nada é gravado no Sienge. */
function dataPagamento(i) {
  const recs = Array.isArray(i && i.receipts) ? i.receipts : (i && i.receipts ? [i.receipts] : []);
  const datas = recs.map((r) => String((r && (r.paymentDate || r.receiptDate || r.date || r.creditDate)) || "").slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  if (datas.length) return datas[datas.length - 1];
  const d = String((i && (i.paymentDate || i.receiptDate || i.lastReceiptDate)) || "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : "";
}
/** 30/12/2026: valor pago da parcela (soma dos recebimentos; senão o valor da parcela). null quando o Sienge não informa: nunca 0. */
function valorPago(i) {
  const num = (x) => { const n = Number(x); return Number.isFinite(n) && n > 0 ? n : null; };
  const recs = Array.isArray(i && i.receipts) ? i.receipts : (i && i.receipts ? [i.receipts] : []);
  const soma = recs.reduce((t, r) => t + (num(r && (r.netAmount ?? r.netReceiptValue ?? r.receiptValue ?? r.receiptAmount ?? r.receivedAmount ?? r.amount ?? r.value)) || 0), 0);
  if (soma > 0) return Math.round(soma * 100) / 100;
  const v = [i && i.receiptValue, i && i.originalAmount, i && i.originalValue, i && i.installmentValue, i && i.currentAmount, i && i.amount, i && i.correctedValueWithoutAdditions, i && i.value, i && i.baseValue].map(num).find((x) => x != null);
  return v != null ? Math.round(v * 100) / 100 : null;
}
function parcelaPaga(i) {
  if (!i) return false;
  if (i.installmentSituation != null && Number(i.installmentSituation) !== 1) return true;
  const saldo = [i.balanceDue, i.currentBalance, i.balance].map(Number).find((x) => Number.isFinite(x));
  return saldo != null && saldo <= 0.009;
}
async function buscarRecebimentos(ini, fim, prof, ateMs) {
  if (Date.now() > ateMs) throw new Error("sem tempo para os recebimentos");
  const auth = "Basic " + Buffer.from((process.env.SIENGE_API_USER || "") + ":" + (process.env.SIENGE_API_PASSWORD || "")).toString("base64");
  const r = await fetch("https://api.sienge.com.br/mouraleite/public/api/bulk-data/v1/income?startDate=" + encodeURIComponent(ini) + "&endDate=" + encodeURIComponent(fim) + "&selectionType=P",
    { headers: { Authorization: auth, Accept: "application/json" }, signal: AbortSignal.timeout(Math.max(5000, Math.min(40000, ateMs - Date.now()))) });
  if ((r.status === 507 || r.status === 504) && prof < 5 && ini < fim) {
    const a = Date.parse(ini + "T12:00:00Z"), b = Date.parse(fim + "T12:00:00Z");
    const meio = new Date(a + Math.floor((b - a) / 2)).toISOString().slice(0, 10);
    const prox = new Date(Date.parse(meio + "T12:00:00Z") + 86400000).toISOString().slice(0, 10);
    return (await buscarRecebimentos(ini, meio, prof + 1, ateMs)).concat(await buscarRecebimentos(prox, fim, prof + 1, ateMs));
  }
  if (!r.ok) throw new Error("Sienge income " + r.status);
  const t = await r.text();
  const j = t ? JSON.parse(t) : {};
  return Array.isArray(j.data) ? j.data : (Array.isArray(j.results) ? j.results : []);
}
/** Título|parcela -> { data do último pagamento, valor líquido somado } (só recebimento em dinheiro, operação 2). */
function indexarRecebimentos(rows) {
  const m = new Map();
  (rows || []).forEach((x) => {
    if (!x || x.billId == null || x.installmentId == null) return;
    (x.receipts || []).forEach((r) => {
      if (!r || !r.paymentDate || (r.operationTypeId != null && Number(r.operationTypeId) !== 2)) return;
      const v = Number(r.netAmount != null ? r.netAmount : (r.netReceiptValue != null ? r.netReceiptValue : r.receiptValue)) || 0;
      if (!(v > 0)) return;
      const k = String(x.billId) + "|" + String(x.installmentId);
      const cur = m.get(k) || { data: "", valor: 0 };
      const d = String(r.paymentDate).slice(0, 10);
      if (d > cur.data) cur.data = d;
      cur.valor = Math.round((cur.valor + v) * 100) / 100;
      m.set(k, cur);
    });
  });
  return m;
}
async function conferirPagos(opts) {
  const inicio = Date.now();
  const limiteMs = (opts && opts.limiteMs) || 50000;
  const desde = Date.now() - 45 * 86400000;
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  // Também relê os pagos sem valor ou sem data confirmada pelo Sienge, para completar.
  const envios0 = await listarEnvios();
  const pendentes = envios0.filter((e) => e.status === "enviado" && e.titulo && e.parcela && Date.parse(e.em || "") >= desde
    && (!e.pagoEm || !(Number(e.pagoValor) > 0) || !e.pagoDataConfirmada));
  // 30/12/2026: data e valor pagos vêm dos recebimentos do Sienge (bulk income por data de pagamento): a lista de
  // parcelas do título não traz o recibo. Uma consulta por rodada cobre todos os envios.
  let recebimentos = null;
  if (pendentes.length) {
    try {
      const ini = new Date(Math.max(desde, Math.min(...pendentes.map((e) => Date.parse(e.em || "") || Date.now())))).toISOString().slice(0, 10);
      recebimentos = indexarRecebimentos(await buscarRecebimentos(ini, hoje, 0, inicio + limiteMs - 15000));
    } catch (e) { console.warn("[remessa-avulsa] recebimentos", e && e.message); }
  }
  const porTitulo = new Map();
  pendentes.forEach((e) => { const t = String(e.titulo); if (!porTitulo.has(t)) porTitulo.set(t, []); porTitulo.get(t).push(e); });
  let conferidos = 0, pagos = 0, faltam = 0;
  for (const [titulo, envios] of porTitulo) {
    if (Date.now() - inicio > limiteMs) { faltam += envios.length; continue; }
    let lista;
    try {
      const j = await bol.sienge("/accounts-receivable/receivable-bills/" + encodeURIComponent(titulo) + "/installments");
      lista = (j && (j.results || j)) || [];
    } catch (e) { faltam += envios.length; continue; }
    for (const e of envios) {
      conferidos++;
      const inst = (Array.isArray(lista) ? lista : []).find((i) => String(i.installmentId) === String(e.parcela));
      if (!inst || !parcelaPaga(inst)) continue;
      const rec = recebimentos && recebimentos.get(String(titulo) + "|" + String(e.parcela));
      const dataReal = (rec && rec.data) || dataPagamento(inst);
      // Nunca troca uma data já gravada por "hoje": sem data real, mantém a anterior (ou hoje só na primeira vez).
      const pagoEm = dataReal || e.pagoEm || hoje;
      const valor = (rec && rec.valor) || valorPago(inst);
      const enviadoDia = String(e.em || "").slice(0, 10);
      const campos = { pagoEm, pagoConferidoEm: new Date().toISOString(), pagoDataConfirmada: !!dataReal, pagoDepoisDoEnvio: !enviadoDia || pagoEm >= enviadoDia };
      if (valor != null) campos.pagoValor = valor;
      if (e.pagoEm && e.pagoDataConfirmada && Number(e.pagoValor) > 0) continue;
      await gravarCamposEnvio(e.id, campos);
      if (!e.pagoEm) pagos++;
    }
  }
  return { conferidos, pagos, faltam };
}
module.exports.conferirPagos = conferirPagos;
module.exports._paga = { parcelaPaga, dataPagamento, indexarRecebimentos };
module.exports.proporVencida = proporVencida;
module.exports.enviarVencida = enviarVencida;
module.exports.PADRAO = PADRAO;
module.exports.enviarItens = enviarItens;
module.exports.agoraDia = agoraDia;
module.exports.aplicar = aplicar;
module.exports.htmlDe = htmlDe;
module.exports.lerDoc = lerDoc;
module.exports.listarEnvios = listarEnvios;
module.exports.gravarCamposEnvio = gravarCamposEnvio;
module.exports.erroPassageiro = erroPassageiro;
