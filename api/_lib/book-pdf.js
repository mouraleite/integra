/* Book de resultados: converte a apresentação gerada (PowerPoint) em PDF pelo Microsoft 365 da empresa (08/12/2026).
   Usa o mesmo aplicativo do Microsoft Graph do e-mail do Integra, com a permissão de arquivos só no site do SharePoint
   indicado em BOOK_PDF_SITE_ID (Sites.Selected). Passos: sobe o .pptx numa pasta temporária do site, pede o conteúdo em
   PDF (conversão do próprio Microsoft 365, mesmo desenho do PowerPoint) e apaga o arquivo. Nada fica guardado.
   Segurança: precisa do login do Integra (token do Entra ID). Nenhuma chave no código: tudo vem das variáveis do Vercel. */
const https = require("https");
const crypto = require("crypto");
const { conferirAcesso } = require("../../lib/integra-auth");
const { graphToken } = require("../../lib/graph-mail");

const LIMITE = 4 * 1024 * 1024; // upload simples do Graph (até 4 MB)
const PASTA = "Integra-Book-conversao";

function responder(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(data));
}

function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    const partes = []; let tam = 0;
    req.on("data", (c) => { tam += c.length; if (tam > LIMITE * 1.5) { reject(Object.assign(new Error("Arquivo grande demais."), { status: 413 })); req.destroy(); return; } partes.push(c); });
    req.on("end", () => resolve(Buffer.concat(partes)));
    req.on("error", reject);
  });
}

/** Pedido HTTPS que devolve o corpo em bytes e segue redirecionamentos (o PDF vem por um link temporário). */
function pedir(method, url, headers, body, saltos) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request({ hostname: u.hostname, path: u.pathname + u.search, method, headers: headers || {} }, (r) => {
      if ([301, 302, 303, 307, 308].includes(r.statusCode) && r.headers.location && (saltos || 0) < 4) {
        r.resume();
        resolve(pedir("GET", new URL(r.headers.location, url).toString(), {}, null, (saltos || 0) + 1));
        return;
      }
      const chunks = [];
      r.on("data", (c) => chunks.push(c));
      r.on("end", () => resolve({ status: r.statusCode, headers: r.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.setTimeout(45000, () => req.destroy(new Error("O Microsoft 365 demorou para responder.")));
    if (body) req.write(body);
    req.end();
  });
}

module.exports = async function handler(req, res) {
  if (String(req.method || "").toUpperCase() !== "POST") return responder(res, 405, { error: "Use POST." });
  const acesso = await conferirAcesso(req);
  if (!acesso.ok || acesso.motivo !== "ok") return responder(res, 401, { error: "Faça login no Integra." });
  const site = String(process.env.BOOK_PDF_SITE_ID || "").trim();
  if (!site || !process.env.GRAPH_CLIENT_ID) return responder(res, 503, { error: "A conversão em PDF ainda não foi ligada (falta a permissão do Microsoft 365 para o Integra).", codigo: "nao-configurado" });
  let pptx;
  try {
    const corpo = await lerCorpo(req);
    const j = JSON.parse(corpo.toString("utf8") || "{}");
    pptx = Buffer.from(String(j.b64 || ""), "base64");
  } catch (e) { return responder(res, e.status || 400, { error: e.status ? e.message : "Arquivo inválido." }); }
  if (!pptx.length || pptx.length > LIMITE) return responder(res, 413, { error: "A apresentação precisa ter até 4 MB." });
  if (pptx.slice(0, 2).toString("latin1") !== "PK") return responder(res, 400, { error: "O arquivo não é um PowerPoint." });

  let token;
  try { token = await graphToken(); } catch (e) { return responder(res, 502, { error: "Não consegui entrar no Microsoft 365.", detalhe: e.detail || e.message }); }
  const base = "https://graph.microsoft.com/v1.0/sites/" + encodeURIComponent(site) + "/drive";
  const auth = { Authorization: "Bearer " + token };
  const nome = crypto.randomBytes(8).toString("hex") + ".pptx";
  let id = "";
  try {
    const up = await pedir("PUT", base + "/root:/" + PASTA + "/" + nome + ":/content", Object.assign({ "Content-Type": "application/vnd.openxmlformats-officedocument.presentationml.presentation", "Content-Length": pptx.length }, auth), pptx);
    if (up.status >= 300) return responder(res, 502, { error: "O Microsoft 365 não aceitou o arquivo (" + up.status + ").", detalhe: up.body.toString("utf8").slice(0, 300) });
    id = (JSON.parse(up.body.toString("utf8")) || {}).id || "";
    const pdf = await pedir("GET", base + "/items/" + encodeURIComponent(id) + "/content?format=pdf", auth);
    if (pdf.status >= 300 || pdf.body.slice(0, 4).toString("latin1") !== "%PDF") return responder(res, 502, { error: "O Microsoft 365 não converteu em PDF (" + pdf.status + ")." });
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Cache-Control", "no-store");
    res.end(pdf.body);
  } catch (e) {
    return responder(res, 502, { error: e.message || "Falha na conversão." });
  } finally {
    if (id) { try { await pedir("DELETE", base + "/items/" + encodeURIComponent(id), auth); } catch (e) { /* o arquivo temporário fica na pasta */ } }
  }
};
