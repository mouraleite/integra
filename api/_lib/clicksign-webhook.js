/* 12/12/2026: notificações (webhook) da Clicksign. Fica FORA do ROTAS_COM_LOGIN: quem chama é a Clicksign.
   Só aceita o que vem assinado: cabeçalho Content-Hmac "sha256=<hex>" do corpo cru, com o segredo
   CLICKSIGN_WEBHOOK_SECRET (variável da Vercel). Sem o segredo configurado, recusa tudo.
   A notificação só serve de gatilho: o envelope é relido na própria Clicksign (lib/clicksign-acompanha). */
const crypto = require("crypto");

function lerCru(req) {
  if (Buffer.isBuffer(req.body)) return Promise.resolve(req.body);
  if (typeof req.body === "string") return Promise.resolve(Buffer.from(req.body));
  return new Promise((resolve, reject) => {
    const partes = [];
    let tam = 0;
    req.on("data", (c) => { tam += c.length; if (tam > 1e6) { reject(new Error("grande")); req.destroy(); } else partes.push(c); });
    req.on("end", () => resolve(Buffer.concat(partes)));
    req.on("error", reject);
  });
}

function hmacOk(cru, cabecalho, segredo) {
  if (!segredo) return false;
  const recebido = String(cabecalho || "").trim().replace(/^sha256=/i, "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(recebido)) return false;
  const esperado = crypto.createHmac("sha256", segredo).update(cru).digest("hex");
  return crypto.timingSafeEqual(Buffer.from(esperado, "hex"), Buffer.from(recebido, "hex"));
}

/* O formato da notificação muda entre versões da API: procura o id do envelope nos lugares conhecidos. */
function envelopeDe(json) {
  const j = json || {};
  const c = [
    j.envelope && (j.envelope.id || j.envelope.key),
    j.data && j.data.envelope && (j.data.envelope.id || j.data.envelope.key),
    j.data && j.data.relationships && j.data.relationships.envelope && j.data.relationships.envelope.data && j.data.relationships.envelope.data.id,
    j.event && j.event.data && j.event.data.envelope && (j.event.data.envelope.id || j.event.data.envelope.key),
    j.document && (j.document.envelope_id || j.document.envelopeId),
    j.envelope_id, j.envelopeId,
    // 15/12/2026: o formato documentado (evento sign) traz só o documento: a chave dele também serve de busca.
    j.document && typeof j.document === "object" && j.document.key,
    j.data && j.data.document && (j.data.document.key || j.data.document.id)
  ].filter(Boolean).map(String);
  return c[0] || "";
}

function responder(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(obj));
}

module.exports = async function handler(req, res, opcoes) {
  const o = opcoes || {};
  if (String(req.method || "").toUpperCase() !== "POST") return responder(res, 405, { error: "Somente POST." });
  let cru;
  try { cru = await lerCru(req); } catch (e) { return responder(res, 413, { error: "Corpo inválido." }); }
  const segredo = o.segredo != null ? o.segredo : String(process.env.CLICKSIGN_WEBHOOK_SECRET || "").trim();
  if (!hmacOk(cru, req.headers["content-hmac"], segredo)) return responder(res, 401, { error: "Assinatura inválida." });
  let json = null;
  try { json = JSON.parse(cru.toString("utf8")); } catch (e) { return responder(res, 400, { error: "JSON inválido." }); }
  const env = envelopeDe(json);
  const evento = String((json.event && json.event.name) || json.name || "").slice(0, 40);
  if (!env) return responder(res, 200, { ok: true, ignorado: "sem envelope", evento });
  try {
    const acomp = o.acompanha || require("../../lib/clicksign-acompanha");
    const r = await acomp.atualizarPorEnvelope(env);
    return responder(res, 200, { ok: true, evento, documentos: r.length });
  } catch (e) {
    console.warn("[clicksign-webhook]", evento, String((e && e.message) || e).slice(0, 200));
    // 500 faz a Clicksign tentar de novo depois.
    return responder(res, 500, { error: "Falha ao atualizar." });
  }
};
module.exports._ = { hmacOk, envelopeDe };
