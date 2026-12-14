/* 14/12/2026 (Z92): leitura automática da Clicksign, de 10 em 10 minutos (vercel.json), para quem assinou aparecer
   no Integra e gerar aviso sem depender do botão "Atualizar situação" nem do webhook. Só envelopes abertos. */
function cronAutorizado(req) {
  const segredo = process.env.CRON_SECRET || process.env.WARMUP_SECRET || "";
  return !!segredo && String((req.headers && req.headers.authorization) || "") === "Bearer " + segredo;
}

async function handler(req, res, opcoes) {
  const o = opcoes || {};
  if (!o.semAuth && !cronAutorizado(req)) { res.statusCode = 401; res.setHeader("Content-Type", "application/json"); return res.end(JSON.stringify({ error: "Rotina não autorizada." })); }
  try {
    const acomp = o.acompanha || require("../../lib/clicksign-acompanha");
    const r = await acomp.atualizarAbertos(Object.assign({ max: 40, ateMs: Date.now() + 50000, pausa: 150 }, o.extra || {}));
    console.log("[clicksign-rotina]", JSON.stringify(r));
    res.statusCode = 200; res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify(r));
  } catch (e) {
    console.error("[clicksign-rotina]", e);
    res.statusCode = 500; res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify({ error: String((e && e.message) || e) }));
  }
}
module.exports = handler;
