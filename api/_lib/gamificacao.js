/*
 * /api/gamificacao (23/12/2026): o menu Gamificação do app (Sou colaborador) usando o banco do portal de gamificação
 * (repositório games-mouraleite, Supabase próprio). Login: o mesmo token Microsoft do app (X-Integra-Token, só @mouraleite).
 * O servidor fala com o Supabase da gamificação COMO A PRÓPRIA PESSOA (token curto assinado com o segredo JWT daquele
 * projeto), então valem as mesmas funções e regras de acesso do portal: pontos, cooldown, estoque e nível ficam lá.
 * Chaves só na Vercel: GAMES_SUPABASE_URL, GAMES_SUPABASE_SERVICE_ROLE_KEY, GAMES_SUPABASE_JWT_SECRET.
 * Quem nunca entrou no portal ganha o login lá na primeira vez (o gatilho do banco liga ao perfil pelo e-mail).
 * POST { acao }: carregar | cadastro | missao | foto | resgatar | boost.
 */
"use strict";
const crypto = require("crypto");
const { verificarToken } = require("../../lib/integra-auth");
const G = require("../../lib/gamificacao-core");

function cfg(env) {
  const e = env || process.env;
  const url = String(e.GAMES_SUPABASE_URL || "").replace(/\/+$/, "");
  const servico = String(e.GAMES_SUPABASE_SERVICE_ROLE_KEY || "");
  const segredo = String(e.GAMES_SUPABASE_JWT_SECRET || "");
  return url && servico && segredo ? { url, servico, segredo } : null;
}

function lerCorpo(req) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  return new Promise((ok) => {
    const partes = [];
    let tam = 0;
    req.on("data", (c) => { tam += c.length; if (tam < 8e6) partes.push(c); });
    req.on("end", () => { try { ok(JSON.parse(Buffer.concat(partes).toString("utf8") || "{}")); } catch (e) { ok({}); } });
    req.on("error", () => ok({}));
  });
}
function json(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}
const falha = (msg, http) => Object.assign(new Error(msg), { http: http || 400 });

/** Cliente mínimo do Supabase da gamificação (REST, RPC e Storage), com a chave de serviço ou o token da pessoa. */
function cliente(c, f) {
  const chamar = async (caminho, op) => {
    const o = op || {};
    const h = Object.assign({ apikey: c.servico, Authorization: "Bearer " + (o.token || c.servico) }, o.headers || {});
    if (o.corpo !== undefined && !(o.corpo instanceof Buffer)) h["Content-Type"] = "application/json";
    const r = await f(c.url + caminho, { method: o.metodo || "GET", headers: h, body: o.corpo === undefined ? undefined : (o.corpo instanceof Buffer ? o.corpo : JSON.stringify(o.corpo)) });
    const txt = await r.text();
    let dado = null;
    try { dado = txt ? JSON.parse(txt) : null; } catch (e) { dado = txt; }
    if (!r.ok) {
      const m = (dado && (dado.message || dado.msg || dado.error_description || dado.error)) || ("HTTP " + r.status);
      throw Object.assign(new Error(String(m).slice(0, 200)), { http: r.status >= 500 ? 502 : 400, status: r.status });
    }
    return dado;
  };
  return {
    chamar,
    rpc: (fn, args, token) => chamar("/rest/v1/rpc/" + fn, { metodo: "POST", corpo: args || {}, token }),
    tabela: (q, token) => chamar("/rest/v1/" + q, { token })
  };
}

/** Id de login (auth.users) da pessoa no banco da gamificação; cria o login na primeira vez. */
async function loginDaPessoa(S, email, nome) {
  const ler = async () => {
    const r = await S.tabela("profiles?select=auth_user_id,disabled&email=eq." + encodeURIComponent(email));
    return (r || [])[0] || null;
  };
  let p = await ler();
  if (p && p.disabled) throw falha("Seu acesso à gamificação está desativado. Fale com o RH.", 403);
  if (p && p.auth_user_id) return p.auth_user_id;
  try {
    await S.chamar("/auth/v1/admin/users", { metodo: "POST", corpo: { email, email_confirm: true, user_metadata: { full_name: nome || "" } } });
  } catch (e) {
    // Já existe login com esse e-mail sem perfil ligado (ex.: entrou no portal e o perfil foi recriado): segue para reler.
    if (e.status !== 422 && e.status !== 409 && !/already|registered|exists/i.test(e.message)) throw e;
  }
  p = await ler();
  if (!p || !p.auth_user_id) throw falha("Não foi possível criar seu acesso à gamificação. Tente de novo em instantes.", 502);
  return p.auth_user_id;
}

const urlPremio = (c) => (caminho) => c.url + "/storage/v1/object/public/prizes/" + String(caminho).split("/").map(encodeURIComponent).join("/");

async function carregar(S, c, token) {
  try { await S.rpc("register_visit", {}, token); } catch (e) { /* cadastro incompleto ainda não tem visita */ }
  const [snap, ranks, feed] = await Promise.all([
    S.rpc("load_portal", {}, token),
    S.tabela("ranks?select=name,sort_order,min_spent,max_spent,multiplier&order=sort_order", token).catch(() => []),
    S.tabela("social_feed?select=user_name,action,created_at&order=created_at.desc&limit=30", token).catch(() => [])
  ]);
  const dados = G.organizar(snap, { ranks, feed, urlPremio: urlPremio(c) });
  if (dados.semPerfil) throw falha("Perfil da gamificação não encontrado.", 404);
  return dados;
}

/** Resultado das funções do banco: { ok:false, message } vira erro com a mensagem do banco. */
function conferir(r) {
  if (r && r.ok === false) throw falha(r.message || "Não foi possível concluir.");
  return r || { ok: true };
}

async function acao(corpo, email, o) {
  const c = cfg(o.env);
  if (!c) return { naoConfigurada: true };
  const S = cliente(c, o.fetch || fetch);
  const uid = await loginDaPessoa(S, email, corpo.nome);
  const token = G.tokenDaPessoa(uid, c.segredo, o.agora);
  const a = String(corpo.acao || "carregar");
  if (a === "carregar") return carregar(S, c, token);
  if (a === "cadastro") {
    if (!String(corpo.depto || "").trim() || !String(corpo.diretoria || "").trim()) throw falha("Informe departamento e diretoria.");
    conferir(await S.rpc("complete_profile", {
      p_username: String(corpo.nomeExibicao || "").slice(0, 80), p_dept: String(corpo.depto).slice(0, 80), p_diretoria: String(corpo.diretoria).slice(0, 80),
      p_birth: corpo.nascimento || null, p_admission: corpo.admissao || null
    }, token));
    return carregar(S, c, token);
  }
  if (a === "missao") {
    const r = conferir(await S.rpc("complete_mission", {
      p_mission_id: String(corpo.missao || ""), p_evidence_id: null,
      p_link: corpo.link ? String(corpo.link).slice(0, 500) : null, p_praised_id: corpo.colega || null
    }, token));
    return { resultado: { ganhou: r.earned, status: r.status }, dados: await carregar(S, c, token) };
  }
  if (a === "foto") {
    const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(String(corpo.foto || ""));
    if (!m) throw falha("Foto inválida. Tire a foto de novo.");
    const bytes = Buffer.from(m[2], "base64");
    if (bytes.length > 5e6) throw falha("Foto grande demais.");
    // Mesmo hash do portal: SHA-256 do texto da imagem (data URL), para bloquear a mesma foto duas vezes.
    const hash = crypto.createHash("sha256").update(String(corpo.foto)).digest("hex");
    const ext = { "image/png": "png", "image/webp": "webp" }[m[1]] || "jpg";
    const caminho = uid + "/" + Date.now() + "_" + crypto.randomBytes(3).toString("hex") + "." + ext;
    await S.chamar("/storage/v1/object/evidences/" + caminho, { metodo: "POST", corpo: bytes, token, headers: { "Content-Type": m[1], "x-upsert": "false" } });
    const ev = await S.rpc("register_evidence", { p_storage_path: caminho, p_sha256: hash, p_mission_id: String(corpo.missao || "") }, token);
    if (!ev || ev.ok === false) {
      try { await S.chamar("/storage/v1/object/evidences", { metodo: "DELETE", corpo: { prefixes: [caminho] }, token }); } catch (e) {}
      conferir(ev);
    }
    const r = conferir(await S.rpc("complete_mission", { p_mission_id: String(corpo.missao || ""), p_evidence_id: ev.evidence_id || ev.id || null, p_link: null, p_praised_id: null }, token));
    return { resultado: { ganhou: r.earned, status: r.status }, dados: await carregar(S, c, token) };
  }
  if (a === "resgatar") {
    conferir(await S.rpc("redeem_prize", { p_prize_id: String(corpo.premio || "") }, token));
    return { resultado: { resgatado: true }, dados: await carregar(S, c, token) };
  }
  if (a === "boost") {
    conferir(await S.rpc("buy_boost", {}, token));
    return { resultado: { boost: true }, dados: await carregar(S, c, token) };
  }
  throw falha("Ação desconhecida.");
}

/** Rotina (aviso-pdf-rotina): push "Nova missão" para quem tem os avisos do app ligados. Nunca lança. */
async function avisarMissoesNovas(o) {
  const op = o || {};
  const c = cfg(op.env);
  if (!c) return { semChaves: true };
  const S = cliente(c, op.fetch || fetch);
  const D = op.db || require("../../lib/supabase-admin").supabaseAdmin();
  const push = op.push || require("../../lib/push");
  const CH = "gamificacao/ultimo_aviso";
  const r0 = await D.from("configuracoes").select("valor").eq("chave", CH).maybeSingle();
  if (r0.error) throw new Error(r0.error.message);
  const ultimo = r0.data && r0.data.valor && r0.data.valor.em;
  const agora = op.agora || new Date();
  const missoes = await S.tabela("missions?select=id,name,points,surprise,active,expires_at,created_at&active=eq.true");
  const gravar = (em) => D.from("configuracoes").upsert({ chave: CH, valor: { em }, atualizado_em: new Date().toISOString(), atualizado_por: "gamificacao" }, { onConflict: "chave" });
  // Primeira rodada: só marca o ponto de partida (não avisa as missões antigas).
  if (!ultimo) { await gravar(agora.toISOString()); return { inicio: true }; }
  const novas = G.missoesNovas(missoes, ultimo, agora);
  if (!novas.length) return { novas: 0 };
  const perfis = await S.tabela("profiles?select=email&disabled=eq.false");
  const emails = new Set((perfis || []).map((p) => String(p.email || "").toLowerCase()));
  const ri = await D.from(push.TABELA).select("email");
  const alvo = [...new Set(((ri && ri.data) || []).map((x) => String(x.email || "").toLowerCase()))].filter((e) => emails.has(e));
  const m = novas[novas.length - 1];
  const titulo = (m.surprise ? "Missão surpresa: " : "Nova missão: ") + m.name;
  const corpo = (novas.length > 1 ? novas.length + " missões novas na gamificação. " : "") + "Vale " + m.points + " ML Coins.";
  let enviados = 0;
  for (const e of alvo) { const r = await push.enviar(e, { titulo, corpo, url: "/gestao#gamificacao", tag: "gamificacao" }); enviados += r.enviados || 0; }
  await gravar(novas[novas.length - 1].created_at);
  return { novas: novas.length, pessoas: alvo.length, enviados };
}

module.exports = async function handler(req, res, deps) {
  const o = deps || {};
  if (String(req.method || "").toUpperCase() !== "POST") return json(res, 405, { error: "Use POST." });
  try {
    const tok = String((req.headers || {})["x-integra-token"] || "");
    if (!tok) throw falha("Entre com a sua conta Microsoft da Moura Leite.", 401);
    const login = await (o.verificar || verificarToken)(tok).catch(() => ({ ok: false }));
    if (!login.ok) throw falha("Login da Moura Leite não confirmado.", 401);
    const corpo = await lerCorpo(req);
    const r = await acao(corpo, String(login.email || "").toLowerCase(), o);
    return json(res, 200, r);
  } catch (e) {
    if (!e.http || e.http >= 500) console.error("[gamificacao] " + (e && e.message));
    return json(res, e.http || 500, { error: (e && e.message) || "Erro na gamificação." });
  }
};
module.exports._t = { acao, cfg, loginDaPessoa, avisarMissoesNovas, conferir };
