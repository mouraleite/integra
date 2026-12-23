/* 17/12/2026: Honorários externos (R Cordeiro): e-mail de faturamento ao financeiro.
   A tela manda os grupos (empresa → nota → centro de custo), a data de pagamento e o arquivo da R Cordeiro.
   Os destinatários e os textos vêm da configuração (configuracoes honorarios_externos_config/email), nunca do pedido.
   O corpo é montado pela mesma função da prévia (js/financeiro/honorarios-externos.js → emailFaturamento).
   Sai da financeiro@; se a caixa não estiver liberada, sai pela caixa padrão do Integra com a financeiro@ em cópia.
   O envio fica gravado na apuração (emailEnviado). */
const { graphMailConfigured, sendMail, caixasPermitidas } = require("../../lib/graph-mail");
const { dados } = require("../../lib/dados-servidor");
const Puro = require("../../js/financeiro/honorarios-externos.js");

const FINANCEIRO = "financeiro@mouraleite.com.br";
const COL_CFG = "honorarios_externos_config";
const COL_APU = "honorarios_externos_apuracoes";

function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(data));
}
function lerBody(req) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => { const raw = Buffer.concat(chunks).toString("utf8"); try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { reject(new Error("Pedido inválido.")); } });
    req.on("error", reject);
  });
}
const emailsDe = (v) => [...new Set(String(v || "").split(/[,;\s]+/).map((s) => s.trim().toLowerCase()).filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)))];
async function lerDoc(col, id) {
  const snap = await dados().DadosNucleo.lerConfig(id, col, { fresco: true });
  return snap && snap.exists() ? snap.data() : null;
}

/** Só os campos que o e-mail usa, com tipos conferidos. */
function limpar(d) {
  d = d || {};
  const txt = (v, n) => String(v == null ? "" : v).slice(0, n || 160);
  const val = (v) => Math.round((Number(v) || 0) * 100) / 100;
  const g = d.grupos || {};
  const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : "");
  return {
    competencia: txt(d.competencia, 10),
    periodo: d.periodo ? { de: iso(d.periodo.de), ate: iso(d.periodo.ate) } : null,
    vencimento: iso(d.vencimento),
    prazoPadrao: !!d.prazoPadrao,
    arquivo: txt(d.arquivo, 180),
    assinatura: txt(d.assinatura, 80),
    grupos: {
      total: val(g.total),
      empresas: (Array.isArray(g.empresas) ? g.empresas : []).slice(0, 40).map((e) => ({
        nome: txt(e.nome), cnpj: txt(e.cnpj, 20), total: val(e.total),
        notas: (Array.isArray(e.notas) ? e.notas : []).slice(0, 20).map((n) => ({
          rotulo: txt(n.rotulo, 60), total: val(n.total),
          ccs: (Array.isArray(n.ccs) ? n.ccs : []).slice(0, 60).map((c) => ({ cc: txt(c.cc, 12), nome: txt(c.nome), valor: val(c.valor), boletos: Math.max(0, Number(c.boletos) || 0) }))
        }))
      })),
      conferir: (Array.isArray(g.conferir) ? g.conferir : []).slice(0, 60).map((c) => ({ empreendimento: txt(c.empreendimento), boletos: Math.max(0, Number(c.boletos) || 0), valor: val(c.valor) }))
    }
  };
}

module.exports = async function handler(req, res) {
  if (req.method === "OPTIONS") return sendJson(res, 204, {});
  if (req.method !== "POST") return sendJson(res, 405, { error: "Somente POST." });
  const quem = String(req.integraEmail || "").trim().toLowerCase();
  if (!quem) return sendJson(res, 401, { error: "Faça login no Integra para enviar." });
  let body;
  try { body = await lerBody(req); } catch (e) { return sendJson(res, 400, { error: "Pedido inválido." }); }
  // 17/12/2026: lista das caixas liberadas no Integra (só endereços), para o ⚙️ escolher em vez de digitar.
  if (body && body.acao === "caixas") return sendJson(res, 200, { ok: true, caixas: caixasPermitidas() });
  if (!graphMailConfigured()) return sendJson(res, 503, { error: "O envio de e-mail não está configurado no servidor." });
  try {
    const cfg = (await lerDoc(COL_CFG, "email")) || {};
    const para = emailsDe(cfg.para);
    if (!para.length) return sendJson(res, 400, { error: "Configure os destinatários no ⚙️ da tela." });
    const d = limpar(body && body.dados);
    if (!d.grupos.empresas.length && !d.grupos.conferir.length) return sendJson(res, 400, { error: "Não há valores para faturar." });
    const em = Puro.emailFaturamento(d, { abertura: String(cfg.abertura || "").slice(0, 1500), fechamento: String(cfg.fechamento || "").slice(0, 1500) });
    const anexos = [];
    const ax = body && body.anexo;
    if (ax && ax.b64) {
      const b64 = String(ax.b64).replace(/\s/g, "");
      if (b64.length > 6000000) return sendJson(res, 400, { error: "O arquivo da R Cordeiro é grande demais para anexar." });
      const nome = String(ax.nome || "R Cordeiro.xlsx").replace(/[\\/:*?"<>|]/g, " ").trim().slice(0, 160) || "R Cordeiro.xlsx";
      anexos.push({ name: nome, contentType: /\.xls$/i.test(nome) ? "application/vnd.ms-excel" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", contentBytes: b64 });
    }
    let cc = emailsDe(cfg.cc).filter((x) => para.indexOf(x) < 0);
    const msg = { to: para.join(", "), subject: em.assunto, html: em.html, attachments: anexos };
    let remetente = emailsDe(cfg.remetente)[0] || FINANCEIRO;
    try {
      await sendMail(Object.assign({ from: remetente, cc: cc.join(", ") }, msg));
    } catch (e) {
      if (Number(e && e.status) !== 403) throw e;
      cc = [...new Set(cc.concat(emailsDe(remetente)))].filter((x) => para.indexOf(x) < 0);
      remetente = String(process.env.GRAPH_MAILBOX || "caixa padrão do Integra");
      await sendMail(Object.assign({ cc: cc.join(", ") }, msg));
    }
    const emailEnviado = { em: new Date().toISOString(), por: quem, para, cc, remetente, vencimento: d.vencimento, total: d.grupos.total };
    const id = String((body && body.apuracaoId) || "").replace(/[^\w-]/g, "").slice(0, 80);
    if (id) {
      try {
        const apu = await lerDoc(COL_APU, id);
        if (apu) await dados().DadosNucleo.gravarConfig(id, Object.assign({}, apu, { emailEnviado }), null, COL_APU);
      } catch (e) { /* o e-mail já saiu; só não ficou registrado na apuração */ }
    }
    return sendJson(res, 200, { ok: true, para, cc, remetente, emailEnviado });
  } catch (e) {
    return sendJson(res, 502, { error: String((e && (e.detail || e.message)) || "Falha ao enviar o e-mail").slice(0, 280) });
  }
};
