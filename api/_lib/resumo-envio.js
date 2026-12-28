/* Resumo do pedido de envio para a produção (11/12/2026): o administrador vê, por módulo e item do menu,
   o que muda para quem usa, em poucas frases. A tela (js/nucleo/aviso-develop.js) agrupa as alterações pelo menu
   e manda só os grupos (nome do módulo, item e os SHAs curtos de cada alteração). O texto das alterações é lido
   aqui, do próprio pedido no banco (solicitacoes_producao.commits): nada de código, só títulos e descrições.
   Uma vez por pedido: o resultado fica em extra.resumo (com o sha do pedido) e é reaproveitado.
   Rota com login do Integra (ROTAS_COM_LOGIN no gateway); só o administrador ou quem pediu. */
"use strict";
const { supabaseAdmin } = require("../../lib/supabase-admin");
const { adminDoPedido } = require("../../lib/integra-auth");

const Modelos = require("../../lib/claude-modelos");

function responder(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(data));
}
function lerBody(req) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on("data", (c) => { n += c.length; if (n > 60000) { reject(new Error("Pedido grande demais.")); req.destroy(); return; } chunks.push(c); });
    req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); } catch (e) { reject(new Error("Pedido inválido.")); } });
    req.on("error", reject);
  });
}
const curto = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);

const ESQUEMA = {
  type: "object", additionalProperties: false, required: ["grupos"],
  properties: {
    grupos: { type: "array", items: { type: "object", additionalProperties: false, required: ["chave", "frases"],
      properties: { chave: { type: "string" }, frases: { type: "array", items: { type: "string" } } } } }
  }
};
const SISTEMA = "Você resume, para o administrador do Integra (sistema interno de uma loteadora), um pedido de publicação " +
  "feito por um desenvolvedor. As alterações já vêm agrupadas por módulo e item do menu. Para cada grupo, escreva de 2 a 5 frases " +
  "curtas em português do Brasil, em linguagem simples, dizendo o que muda para quem usa a tela (o que aparece, o que passa a " +
  "funcionar, o que sai). Junte ajustes parecidos numa frase só (vários ajustes de largura de coluna viram \"ajustes visuais na tabela\"). " +
  "Não cite código, arquivos, commits nem nomes de pessoas. Não invente nada que não esteja nas alterações. " +
  "Devolva um item por grupo, com a mesma chave recebida.";

module.exports = async function handler(req, res) {
  if (String(req.method || "").toUpperCase() !== "POST") return responder(res, 405, { error: "Somente POST." });
  const email = String(req.integraEmail || "").toLowerCase();
  if (!email) return responder(res, 401, { error: "Faça login no Integra." });
  let body;
  try { body = await lerBody(req); } catch (e) { return responder(res, 400, { error: e.message }); }
  const id = String((body && body.solicitacao) || "").trim();
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(id)) return responder(res, 400, { error: "Solicitação inválida." });
  const banco = supabaseAdmin();
  const r = await banco.from("solicitacoes_producao").select("id, sha, commits, extra, solicitante_email").eq("id", id).maybeSingle();
  const sol = r && r.data;
  if (!sol) return responder(res, 404, { error: "Solicitação não encontrada." });
  const dono = String(sol.solicitante_email || "").toLowerCase() === email;
  if (!dono && !(await adminDoPedido(req, email))) return responder(res, 403, { error: "Só o administrador ou quem pediu." });
  const extra = sol.extra && typeof sol.extra === "object" ? sol.extra : {};
  const sha = String(sol.sha || "");
  if (extra.resumo && extra.resumo.sha === sha && Array.isArray(extra.resumo.grupos) && !body.refazer) return responder(res, 200, { resumo: extra.resumo, cache: true });
  if (!process.env.ANTHROPIC_API_KEY) return responder(res, 503, { error: "IA não configurada." });

  // Grupos da tela -> texto das alterações lido do banco (pelo sha curto).
  const porSha = new Map((Array.isArray(sol.commits) ? sol.commits : []).map((c) => [String(c.sha || "").slice(0, 12), c]));
  const grupos = (Array.isArray(body.grupos) ? body.grupos : []).slice(0, 30).map((g, i) => ({
    chave: "g" + i, modulo: curto(g.modulo, 60), item: curto(g.item, 80),
    alteracoes: (Array.isArray(g.shas) ? g.shas : []).slice(0, 80).map((s) => porSha.get(String(s).slice(0, 12))).filter(Boolean)
  })).filter((g) => g.alteracoes.length);
  if (!grupos.length) return responder(res, 400, { error: "Nada para resumir." });
  const texto = grupos.map((g) => "### " + g.chave + " · " + (g.modulo ? g.modulo + " › " : "") + (g.item || "Outros") + "\n" +
    g.alteracoes.map((c) => "- " + curto(c.titulo, 240) + (c.corpo ? " (" + curto(c.corpo, 400) + ")" : "")).join("\n")).join("\n\n");
  try {
    const Anthropic = require("@anthropic-ai/sdk");
    const A = Anthropic.default || Anthropic;
    const api = new A({ maxRetries: 1, timeout: 45000 });
    const mp = (await Modelos.para("resumo_envio")).p;
    const resp = await api.beta.messages.create({
      ...mp, max_tokens: 4000,
      output_config: { effort: "low", format: { type: "json_schema", schema: ESQUEMA } },
      system: SISTEMA,
      messages: [{ role: "user", content: texto.slice(0, 60000) }]
    });
    await require("../../lib/claude-uso").registrar("resumo_envio", resp.usage, resp.model || mp.model);
    if (resp.stop_reason === "refusal") return responder(res, 422, { error: "A IA não resumiu este pedido." });
    let j = null;
    try { j = JSON.parse((resp.content || []).filter((b) => b.type === "text").map((b) => b.text).join("")); } catch (e) { j = null; }
    const porChave = new Map(((j && j.grupos) || []).map((x) => [x.chave, (x.frases || []).map((f) => curto(f, 300)).filter(Boolean).slice(0, 6)]));
    const resumo = { sha, em: new Date().toISOString(), grupos: grupos.map((g) => ({ modulo: g.modulo, item: g.item, n: g.alteracoes.length, frases: porChave.get(g.chave) || [] })) };
    await banco.from("solicitacoes_producao").update({ extra: Object.assign({}, extra, { resumo }) }).eq("id", id);
    return responder(res, 200, { resumo });
  } catch (e) {
    console.warn("[resumo-envio] " + String(e && e.message || e).slice(0, 200));
    return responder(res, 502, { error: "Não foi possível resumir agora." });
  }
};
