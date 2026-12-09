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
  const r = await fetch(SIENGE + caminho, { headers: { Authorization: siengeAuth(), Accept: "application/json" } });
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
    "<nmEmpresa>": String(it.empresa || "").trim() || "—"
  };
  let s = String(texto || "");
  Object.keys(v).forEach((k) => { s = s.split(k).join(v[k]); });
  return s;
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
      if (!para.length) throw new Error("Cliente sem e-mail no cadastro do Sienge.");
      // O boleto só é gerado uma vez: se já foi gerado por aqui, só busca a 2ª via.
      boletoGeradoEm = (ja && ja.boletoGeradoEm) || "";
      const boleto = await boletoPdf(it.titulo, it.parcela, boletoGeradoEm ? null : it, async () => {
        boletoGeradoEm = new Date().toISOString();
        await gravarDoc("remessa_avulsa_envios/" + id, {
          dia, titulo: it.titulo, parcela: it.parcela, status: "gerado", boletoGeradoEm, boletoGeradoPor: por, em: boletoGeradoEm, por
        });
      });
      const assunto = aplicar(cfg.assunto, it).replace(/[\r\n]+/g, " ").trim().slice(0, 250);
      const texto = aplicar(cfg.corpo, it);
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
        attachments: [{ name: "Boleto " + it.titulo + "-" + it.parcela + ".pdf", contentType: "application/pdf", contentBytes: boleto.buf.toString("base64") }],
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

module.exports.PADRAO = PADRAO;
module.exports.enviarItens = enviarItens;
module.exports.agoraDia = agoraDia;
module.exports.aplicar = aplicar;
module.exports.htmlDe = htmlDe;
module.exports.lerDoc = lerDoc;
module.exports.listarEnvios = listarEnvios;
module.exports.gravarCamposEnvio = gravarCamposEnvio;
