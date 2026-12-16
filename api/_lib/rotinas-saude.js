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
    const lista = await RS.avaliar();
    return json(res, 200, { agora: new Date().toISOString(), lista });
  } catch (e) {
    console.error("[rotinas-saude] " + e.message);
    return json(res, 500, { erro: "Não consegui ler as rotinas." });
  }
};
