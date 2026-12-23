/*
 * Gamificação no app (23/12/2026): funções puras usadas pela rota /api/gamificacao (api/_lib/gamificacao.js)
 * e pelos testes. As regras de pontos, cooldown, estoque e nível ficam no banco da gamificação
 * (repositório games-mouraleite); aqui só se monta o token da pessoa e se organiza o que a tela mostra.
 */
"use strict";
const crypto = require("crypto");

const b64u = (b) => Buffer.from(b).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

/** Token curto (HS256) para o Supabase da gamificação agir como a própria pessoa (auth.uid() = sub). */
function tokenDaPessoa(sub, segredo, agoraMs, validadeSeg) {
  if (!sub || !segredo) throw new Error("token sem pessoa ou sem segredo");
  const iat = Math.floor((agoraMs || Date.now()) / 1000);
  const cab = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const corpo = b64u(JSON.stringify({ sub: String(sub), role: "authenticated", aud: "authenticated", iat, exp: iat + (validadeSeg || 300), iss: "integra-app" }));
  const ass = b64u(crypto.createHmac("sha256", segredo).update(cab + "." + corpo).digest());
  return cab + "." + corpo + "." + ass;
}

/** Partes da data no fuso de Brasília. */
function partesBr(d) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
  const [y, m, dd] = f.format(d).split("-").map(Number);
  return { y, m, d: dd };
}
/** Mesma chave de período do banco (private.period_key): daily, weekly (ISO), monthly, once. */
function chavePeriodo(freq, quando) {
  const { y, m, d } = partesBr(quando || new Date());
  const p2 = (n) => String(n).padStart(2, "0");
  if (freq === "daily") return y + "-" + p2(m) + "-" + p2(d);
  if (freq === "monthly") return y + "-" + p2(m);
  if (freq === "weekly") {
    const t = new Date(Date.UTC(y, m - 1, d));
    const dia = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - dia);
    const ano = t.getUTCFullYear();
    const sem = Math.ceil(((t - Date.UTC(ano, 0, 1)) / 86400000 + 1) / 7);
    return ano + "-W" + p2(sem);
  }
  return "once";
}

/** Quando a missão libera de novo (início do próximo período, em Brasília). null = não repete. */
function proximaLiberacao(freq, quando) {
  const { y, m, d } = partesBr(quando || new Date());
  const meiaNoiteBr = (Y, M, D) => new Date(Date.UTC(Y, M - 1, D, 3)); // 00:00 em Brasília (UTC-3)
  if (freq === "daily") return meiaNoiteBr(y, m, d + 1);
  if (freq === "monthly") return meiaNoiteBr(y, m + 1, 1);
  if (freq === "weekly") {
    const dia = new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7;
    return meiaNoiteBr(y, m, d + 8 - dia);
  }
  return null;
}

const FREQ = { once: "Única", daily: "Diária", weekly: "Semanal", monthly: "Mensal" };
const VALIDACAO = { button: "Concluir", photo: "Enviar foto", link: "Enviar link", praise: "Elogiar colega" };

/** Nível atual, próximo e quanto falta (pelo total gasto, como no portal). */
function nivel(gasto, ranks) {
  const lista = (ranks || []).slice().sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
  const g = Number(gasto) || 0;
  let i = lista.findIndex((r) => r.max_spent == null || g <= r.max_spent);
  if (i < 0) i = lista.length - 1;
  const atual = lista[i] || { name: "Iniciante", min_spent: 0, multiplier: 1 };
  const prox = lista[i + 1] || null;
  const ini = Number(atual.min_spent) || 0;
  const fim = prox ? Number(prox.min_spent) : null;
  const pct = fim ? Math.max(0, Math.min(100, Math.round(((g - ini) / (fim - ini)) * 100))) : 100;
  return { nome: atual.name, multiplicador: Number(atual.multiplier) || 1, proximo: prox ? prox.name : null, falta: fim ? Math.max(0, fim - g) : 0, pct };
}

/** Organiza o retrato do load_portal para as telas do app. */
function organizar(snap, extras, agora) {
  const s = snap || {};
  const ag = agora || new Date();
  const perfil = s.profile || null;
  if (!perfil) return { semPerfil: true };
  const tx = (s.transactions || []).filter((t) => t.user_id === perfil.id);
  const feitas = new Set(tx.filter((t) => (t.kind === "mission" || t.kind === "praise_sent") && !t.cooldown_reset && t.status !== "Recusado")
    .map((t) => t.mission_id + "|" + t.period_key));
  const missoes = (s.missions || []).filter((m) => m.active && !(m.expires_at && new Date(m.expires_at) <= ag)).map((m) => {
    const feita = feitas.has(m.id + "|" + chavePeriodo(m.frequency, ag));
    return {
      id: m.id, nome: m.name, descricao: m.description || "", pontos: m.points, icone: m.icon || "", cor: m.color || "",
      frequencia: m.frequency, frequenciaNome: FREQ[m.frequency] || m.frequency, validacao: m.validation_type,
      acao: VALIDACAO[m.validation_type] || "Concluir", surpresa: !!m.surprise, expiraEm: m.expires_at || null,
      feita, liberaEm: feita ? (proximaLiberacao(m.frequency, ag) || null) : null
    };
  }).sort((a, b) => (a.feita - b.feita) || (b.surpresa - a.surpresa) || (b.pontos - a.pontos));
  const ranking = (s.ranking || s.profiles || []).filter((p) => !p.disabled)
    .map((p) => ({ id: p.id, nome: p.username, depto: p.dept || "", pontos: Number(p.points) || 0, nivel: p.rank_name || "" }))
    .sort((a, b) => b.pontos - a.pontos || String(a.nome).localeCompare(String(b.nome)));
  const pos = ranking.findIndex((r) => r.id === perfil.id);
  const premios = (s.prizes || []).filter((z) => z.active).map((z) => ({
    id: z.id, nome: z.name, pontos: z.points, descricao: z.description || "", icone: z.icon || "",
    imagem: z.image_path ? (extras && extras.urlPremio ? extras.urlPremio(z.image_path) : "") : "",
    estoque: z.quantity, esgotado: z.quantity === 0, selo: z.discount_type || "", carenciaDias: z.cooldown_days || 0,
    alcanca: (Number(perfil.points) || 0) >= z.points
  }));
  const boostAte = perfil.boost_active_until && new Date(perfil.boost_active_until) > ag ? perfil.boost_active_until : null;
  const boostMes = tx.some((t) => t.kind === "boost" && t.period_key === chavePeriodo("monthly", ag) && t.status !== "Recusado");
  return {
    perfil: {
      id: perfil.id, nome: perfil.username, depto: perfil.dept || "", pontos: Number(perfil.points) || 0, gasto: Number(perfil.coins_spent) || 0,
      sequencia: perfil.streak || 0, visitas: perfil.visit_count || 0, completo: !!perfil.profile_completed, desativado: !!perfil.disabled
    },
    nivel: nivel(perfil.coins_spent, extras && extras.ranks),
    posicao: pos >= 0 ? pos + 1 : null, totalRanking: ranking.length,
    missoes, disponiveis: missoes.filter((m) => !m.feita).length,
    premios, boost: { ativoAte: boostAte, usadoNoMes: boostMes, preco: 50 },
    ranking: ranking.slice(0, 50),
    colegas: ranking.filter((r) => r.id !== perfil.id).map((r) => ({ id: r.id, nome: r.nome })),
    extrato: tx.slice(0, 60).map((t) => ({ quando: t.created_at, descricao: t.description || "", valor: Number(t.amount) || 0, status: t.status || "" })),
    mural: ((extras && extras.feed) || []).slice(0, 30).map((f) => ({ nome: f.user_name, acao: f.action, quando: f.created_at }))
  };
}

/** Missões ativas criadas depois do último aviso (ordem de criação). */
function missoesNovas(missions, ultimoAviso, agora) {
  const ag = agora || new Date();
  const corte = ultimoAviso ? new Date(ultimoAviso) : null;
  return (missions || []).filter((m) => m.active && !(m.expires_at && new Date(m.expires_at) <= ag) && corte && new Date(m.created_at) > corte)
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
}

module.exports = { tokenDaPessoa, chavePeriodo, proximaLiberacao, nivel, organizar, missoesNovas, FREQ };
