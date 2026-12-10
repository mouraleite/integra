const fs = require("fs");
const path = require("path");
const { graphMailConfigured, sendMail } = require("../../lib/graph-mail");

const FINANCEIRO = "financeiro@mouraleite.com.br";
const ASSINATURAS = {
  naiara: { arquivo: "naiara.png", cid: "assinatura-naiara", alt: "Naiara Iambasso" },
  danielle: { arquivo: "danielle.png", cid: "assinatura-danielle", alt: "Danielle Martins" }
};

function sendJson(res, status, data) {
  if (typeof res.setHeader === "function") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }
  if (typeof res.status === "function") return res.status(status).json(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*"
  });
  res.end(JSON.stringify(data));
}

function lerBody(req) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  if (typeof req.body === "string" && req.body) {
    try { return Promise.resolve(JSON.parse(req.body)); } catch (e) { return Promise.resolve(null); }
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(new Error("Pedido inválido.")); }
    });
    req.on("error", reject);
  });
}

function emailsDe(value) {
  return [...new Set(String(value || "").split(/[,;]/).map((s) => s.trim().toLowerCase()).filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)))];
}

function esc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function fold(s) {
  return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

// 08/12/2026: a assinatura é a do operador logado. Naiara e Danielle têm a assinatura em imagem
// (mesmo modelo, só muda o nome); outro operador assina com o nome dele em texto, no mesmo estilo.
function assinaturaDo(body) {
  const op = (body && body.operador) || {};
  const nome = String(op.nome || "").replace(/\s+/g, " ").trim().slice(0, 80);
  const chave = fold(nome + " " + (op.email || ""));
  if (chave.indexOf("naiara") >= 0) return { imagem: ASSINATURAS.naiara };
  if (!nome || chave.indexOf("danielle") >= 0) return { imagem: ASSINATURAS.danielle };
  return { nome: nome };
}

function assinaturaHtml(a) {
  if (a.imagem) return `<img src="cid:${a.imagem.cid}" alt="${esc(a.imagem.alt)}" style="display:block;max-width:640px;height:auto;margin:8px 0 0;">`;
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 0;background:#fdf8ee;border-radius:4px;"><tr><td style="padding:16px 22px;font-family:Calibri,Arial,sans-serif;">
    <div style="font-size:22px;color:#1c2e24;">${esc(a.nome)}</div>
    <div style="font-size:15px;color:#b8913a;margin-top:6px;">Tesouraria</div>
    <div style="font-size:13px;color:#1c2e24;margin-top:8px;">(14) 3880-5352</div>
    <div style="font-size:12px;color:#1f6b3a;font-weight:700;margin-top:8px;letter-spacing:.04em;">MOURA LEITE LOTEAMENTOS</div>
  </td></tr></table>`;
}

function htmlDo(body, assinatura) {
  const pagamento = esc(body.pagamento);
  const imgs = assinaturaHtml(assinatura);
  return `<div style="font-family:Calibri,Arial,sans-serif;font-size:15px;line-height:1.45;color:#1c2e24;">
    <p style="margin:0 0 14px;">Boa tarde!<br>Tudo bem?</p>
    <p style="margin:0 0 14px;">Encaminho em anexo o relatório do Rydoo para sua conferência.<br>Data do pagamento: ${pagamento}</p>
    <p style="margin:0 0 14px;">Em caso de dúvidas, estou à disposição</p>
    <p style="margin:0 0 8px;">Atenciosamente,</p>
    ${imgs}
  </div>`;
}

function anexoAssinatura(item) {
  const arquivo = path.join(__dirname, "..", "..", "assets", "assinaturas-rydoo", item.arquivo);
  const bytes = fs.readFileSync(arquivo);
  return {
    name: item.arquivo,
    contentType: "image/png",
    contentBytes: bytes.toString("base64"),
    contentId: item.cid,
    isInline: true
  };
}

module.exports = async function handler(req, res) {
  if (req.method === "OPTIONS") return sendJson(res, 204, {});
  if (req.method !== "POST") return sendJson(res, 405, { error: "Somente POST." });
  let body;
  try { body = await lerBody(req); } catch (e) { return sendJson(res, 400, { error: "Pedido inválido." }); }
  const para = emailsDe(body && body.para);
  const pagamento = String((body && body.pagamento) || "").trim();
  const assunto = String((body && body.assunto) || "").trim().slice(0, 180);
  const nomePdf = String((body && body.nomePdf) || "reembolso.pdf").replace(/[\\/:*?"<>|]/g, " ").trim().slice(0, 160) || "reembolso.pdf";
  const pdf = String((body && body.pdf) || "").replace(/\s/g, "");
  if (!para.length) return sendJson(res, 400, { error: "O credor não tem e-mail." });
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(pagamento)) return sendJson(res, 400, { error: "Data do pagamento inválida." });
  if (!assunto || assunto.indexOf("Reembolso Rydoo") !== 0) return sendJson(res, 400, { error: "Assunto do reembolso inválido." });
  if (!pdf || pdf.length < 80 || pdf.length > 4 * 1024 * 1024) return sendJson(res, 400, { error: "O PDF do fechamento não veio no pedido." });
  if (!graphMailConfigured()) return sendJson(res, 503, { error: "O envio de e-mail não está configurado no servidor." });
  const assinatura = assinaturaDo(body);
  const msg = {
    to: para.join(", "),
    subject: assunto,
    html: htmlDo(body, assinatura),
    attachments: (assinatura.imagem ? [anexoAssinatura(assinatura.imagem)] : []).concat([{
      name: nomePdf,
      contentType: "application/pdf",
      contentBytes: pdf,
      isInline: false
    }])
  };
  // 07/12/2026: o fechamento sai da financeiro@. Se ela não estiver liberada (GRAPH_MAILBOXES_EXTRAS e
  // permissão do aplicativo no Exchange), sai pela caixa padrão do Integra com a financeiro@ em cópia.
  let remetente = FINANCEIRO;
  let motivoPadrao = "";
  let cc = [];
  try {
    try {
      await sendMail(Object.assign({ from: FINANCEIRO }, msg));
    } catch (e) {
      if (Number(e && e.status) !== 403) throw e;
      motivoPadrao = String((e && e.message) || e).slice(0, 200);
      remetente = String(process.env.GRAPH_MAILBOX || "caixa padrão do Integra");
      cc = emailsDe(FINANCEIRO).filter((x) => para.indexOf(x) < 0);
      await sendMail(Object.assign({}, msg, { cc: cc.join(", ") }));
    }
  } catch (e) {
    const detalhe = String((e && (e.detail || e.message)) || "Falha ao enviar e-mail").slice(0, 280);
    return sendJson(res, 502, { error: detalhe });
  }
  return sendJson(res, 200, { sent: true, para: para, cc: cc, remetente: remetente, financeiroLiberada: remetente === FINANCEIRO, motivoPadrao: motivoPadrao });
};
