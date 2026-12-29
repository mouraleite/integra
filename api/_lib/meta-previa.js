/* 29/12/2026: Meta 2026 › "Atualizar prévia agora" (Dashboard do Integra).
   POST /api/meta-previa (com login; só administrador principal): refaz a prévia do próximo fechamento no retrato de
   hoje, com os títulos já carregados no dia (morning-warmup.atualizarPreviaMeta). Não chama o Sienge nem outras rotinas. */
"use strict";

function json(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

function hojeSP() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

async function handler(req, res) {
  try {
    if (String(req.method || "").toUpperCase() !== "POST") return json(res, 405, { erro: "Use POST." });
    const email = String(req.integraEmail || "").toLowerCase().trim();
    if (!email) return json(res, 401, { erro: "Faça login no Integra." });
    const { cadastrosAtivos, ehPerfilAdminPrincipal } = require("../../lib/integra-auth");
    const cad = await cadastrosAtivos(email);
    if (!(Array.isArray(cad) && cad.some((x) => ehPerfilAdminPrincipal(x.perfil || x.profile_name)))) {
      return json(res, 403, { erro: "Só o administrador principal atualiza a prévia." });
    }
    const r = await require("./morning-warmup")._meta.atualizarPreviaMeta(hojeSP());
    return json(res, 200, Object.assign({ ok: true }, r));
  } catch (e) {
    return json(res, 500, { erro: (e && e.message) || String(e) });
  }
}

module.exports = handler;
