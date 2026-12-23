/* Saúde das rotinas (16/12/2026): GET devolve a situação de cada cron (lib/rotinas-saude.js). Só administrador. */
"use strict";
const RS = require("../../lib/rotinas-saude");
const { cadastrosAtivos, ehPerfilAdmin } = require("../../lib/integra-auth");

function json(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

module.exports = async function handler(req, res) {
  try {
    const email = String(req.integraEmail || "").toLowerCase().trim();
    if (!email) return json(res, 401, { erro: "Faça login no Integra." });
    const cad = await cadastrosAtivos(email);
    if (!(Array.isArray(cad) && cad.some((x) => ehPerfilAdmin(x.perfil || x.profile_name)))) return json(res, 403, { erro: "Só o administrador vê a saúde das rotinas." });
    if (String(req.method || "").toUpperCase() === "POST") {
      // O gateway não faz o parse do corpo (bodyParser: false): lê o fluxo.
      let b = req.body;
      if (b == null) {
        const partes = [];
        for await (const c of req) partes.push(c);
        b = Buffer.concat(partes).toString("utf8");
      }
      if (typeof b === "string") { try { b = JSON.parse(b || "{}"); } catch (e) { b = {}; } }
      b = b || {};
      const chave = String(b.chave || "").slice(0, 120);
      if (b.acao !== "silenciar" || !chave || !RS.crons().has(chave)) return json(res, 400, { erro: "Pedido inválido." });
      const r = await RS.silenciar(chave, b.ligado !== false);
      return json(res, 200, { ok: true, silenciadas: r.itens });
    }
    const lista = await RS.avaliar();
    const silenciadas = await RS.silenciadasHoje().catch(() => ({}));
    return json(res, 200, { agora: new Date().toISOString(), lista, silenciadas });
  } catch (e) {
    console.error("[rotinas-saude] " + e.message);
    return json(res, 500, { erro: "Não consegui ler as rotinas." });
  }
};
