/* Separa em blocos interligados o que uma branch de teste tem fora da produção (lib/blocos-envio.js).
   Usada pelo "Encaminhar para produção" (desenvolvedor, na bolha) e pelas solicitações (administrador).
   Roda só na produção, porque a chave do GitHub fica lá. As bolhas chamam esta rota de outro endereço,
   por isso ela responde ao CORS só para os endereços das bolhas.
   Segurança: precisa do login do Integra (token do Entra ID). Só lê o GitHub; não grava nada. */
const { conferirAcesso, modoBloqueio, usuarioAtivoIntegra } = require("../../lib/integra-auth");
const { analisarBranch } = require("../../lib/blocos-envio");
const publicar = require("./publicar");

const ORIGENS = [/^https:\/\/integra-git-[a-z0-9-]+-mouraleite1\.vercel\.app$/, /^https:\/\/integra-mouraleite\.vercel\.app$/];
const PRAZO_MS = 50000;
const cache = new Map(); // sha -> { em, json }

function cors(req, res) {
  const origem = String((req.headers && req.headers.origin) || "");
  if (origem && ORIGENS.some((re) => re.test(origem))) {
    res.setHeader("Access-Control-Allow-Origin", origem);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "X-Integra-Token, Content-Type");
    res.setHeader("Access-Control-Max-Age", "600");
  }
}

function responder(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(data));
}

module.exports = async function handler(req, res) {
  cors(req, res);
  const metodo = String(req.method || "").toUpperCase();
  if (metodo === "OPTIONS") { res.statusCode = 204; res.end(); return; }
  if (metodo !== "GET") return responder(res, 405, { error: "Use GET." });

  const acesso = await conferirAcesso(req);
  if (!acesso.ok || acesso.motivo !== "ok") return responder(res, 401, { error: "Faça login no Integra." });
  if (modoBloqueio() && (await usuarioAtivoIntegra(acesso.email)) === false) {
    return responder(res, 403, { error: "Seu usuário não está cadastrado ou está inativo no Integra." });
  }
  if (!process.env.GITHUB_PUBLICAR_TOKEN) return responder(res, 503, { error: "Leitura do GitHub não configurada.", naoConfigurado: true });

  let sha = "";
  try { sha = new URL(req.url, "http://x").searchParams.get("sha") || ""; } catch (e) { sha = ""; }
  if (!/^[0-9a-f]{40}$/.test(sha)) return responder(res, 400, { error: "Versão inválida." });

  const salvo = cache.get(sha);
  if (salvo && Date.now() - salvo.em < 3 * 60 * 1000) return responder(res, 200, salvo.json);

  let prazo;
  try {
    const analise = await Promise.race([
      analisarBranch(publicar.github, sha, { testarEncaixe: true }),
      new Promise((_, erro) => { prazo = setTimeout(() => erro(Object.assign(new Error("A separação em blocos demorou demais."), { demorou: true })), PRAZO_MS); })
    ]);
    clearTimeout(prazo);
    const json = JSON.parse(JSON.stringify(analise)); // sem o estado interno
    if (cache.size > 30) cache.clear();
    cache.set(sha, { em: Date.now(), json });
    return responder(res, 200, json);
  } catch (e) {
    clearTimeout(prazo);
    console.warn("[envio-blocos]", sha.slice(0, 7), e && e.message);
    return responder(res, e && e.demorou ? 504 : 502, { error: (e && e.message) || "Não consegui separar em blocos." });
  }
};
