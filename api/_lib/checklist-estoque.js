/* Check list de lotes do estoque (13/12/2026). Contas em lib/checklist-estoque-core.js.

   /api/checklist-estoque-rotina  (cron dos dias úteis, CRON_SECRET; ?forcar=1 roda fora de dia útil)
     Só faz algo com o check list LIGADO (configuracoes engenharia/checklist_estoque). Ordem:
       1) fecha a vistoria aberta de lote que saiu do estoque (vendido);
       2) tenta de novo o envio ao Sienge das concluídas com siengePendente;
       3) cria as vistorias dos lotes devidos (no máximo maxPorDia) e avisa o responsável no celular.

   /api/checklist-estoque  (login do Integra, conferido no gateway)
     GET                              -> { cfg, admin, itens, kpis }
     POST { acao: "config", cfg }     só administrador: grava a configuração
     POST { acao: "rodar" }           só administrador: roda a rotina agora

   A vistoria de rotina usa a tabela "vistorias" (origem checklist_estoque, sem cliente) e a mesma página de fotos
   (vistoria.html). Ao enviar (api/_lib/vistoria-publica.js), concluir(id) manda as fotos aos anexos da unidade no
   Sienge como "VISTORIA DE ROTINA ESTOQUE" e não grava construction_checks. */
const Core = require("../../lib/checklist-estoque-core");
const Cal = require("../../lib/br-calendar");
const VS = require("../../lib/vistoria-servidor");
const push = require("../../lib/push");
const { supabaseAdmin } = require("../../lib/supabase-admin");
const { dados, tabela } = require("../../lib/dados-servidor");
const { adminDoPedido } = require("../../lib/integra-auth");

const URL_APP = "/vistoria-app/#estoque";
const normal = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();
const plural = (n, um, varios) => n + " " + (n === 1 ? um : varios);

function authorized(req) {
  const secret = process.env.CRON_SECRET || process.env.WARMUP_SECRET;
  if (!secret) return true;
  const auth = String(req.headers.authorization || "");
  const q = req.query && (req.query.secret || req.query.token);
  return auth === "Bearer " + secret || String(q || "") === secret;
}
function lerBody(req) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  return new Promise((ok, falha) => {
    let s = "";
    req.on("data", (c) => { s += c; if (s.length > 32 * 1024) { falha(Object.assign(new Error("Pedido grande demais."), { status: 413 })); req.destroy(); } });
    req.on("end", () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { falha(Object.assign(new Error("JSON inválido."), { status: 400 })); } });
    req.on("error", falha);
  });
}

async function lerConfig() {
  const snap = await dados().DadosNucleo.lerConfig(Core.DOC, Core.COLECAO);
  return Core.lerConfig(snap && snap.exists && snap.exists() ? snap.data() : null);
}
const gravarConfig = (c) => dados().DadosNucleo.gravarConfig(Core.DOC, c, {}, Core.COLECAO);

async function lerLotes(sb) {
  const out = [];
  for (let de = 0; de < 60000; de += 1000) {
    const r = await sb.from("estoque_comercial").select("id, enterprise_id, enterprise_name, name, commercial_stock, area, rel_fin, quitado").order("id").range(de, de + 999);
    if (r.error) throw new Error(r.error.message);
    out.push(...(r.data || []));
    if (!r.data || r.data.length < 1000) break;
  }
  return out;
}

/** Último RAO de cada obra (físico real) + datas de entrega ao cliente (engenharia_acompanhamento). */
async function lerObras(sb) {
  const [rao, ac] = await Promise.all([
    sb.from("engenharia_rao").select("obra_cc, obra_nome, ref_mes, dados").order("obra_cc").order("ref_mes", { ascending: false }),
    sb.from("engenharia_acompanhamento").select("id, nome, cliente, tvo_cliente")
  ]);
  if (rao.error) throw new Error(rao.error.message);
  if (ac.error) throw new Error(ac.error.message);
  const A = {};
  (ac.data || []).forEach((a) => { A[String(a.id)] = a; });
  const usados = new Set();
  const acompDe = (cc, nome) => {
    if (A[cc]) return cc;
    const doNome = (/^(\d+)/.exec(String(nome || "")) || [])[1];
    if (doNome && A[doNome]) return doNome;
    return Object.keys(A).find((id) => id.slice(0, 3) === cc.slice(0, 3)) || null;
  };
  const vistos = new Set(), obras = [];
  (rao.data || []).forEach((r) => {
    const cc = String(r.obra_cc || "");
    if (!cc || vistos.has(cc)) return;
    vistos.add(cc);
    const d = r.dados || {}, f = d.fisico || {};
    const i = (d.meses || []).indexOf(r.ref_mes);
    const fisReal = i >= 0 && f.real ? Number(f.real[i]) : null;
    const k = acompDe(cc, r.obra_nome);
    if (k) usados.add(k);
    const a = k ? A[k] : null;
    obras.push({ cc, fisReal: Number.isFinite(fisReal) ? fisReal : null, entrega: a ? (a.cliente || a.tvo_cliente || "") : "" });
  });
  // Acompanhamento sem RAO: vale só a data de entrega.
  Object.keys(A).filter((k) => !usados.has(k)).forEach((k) => obras.push({ cc: k, fisReal: null, entrega: A[k].cliente || A[k].tvo_cliente || "" }));
  return obras;
}

const lerVistorias = async (T) => ((await (T || tabela)("vistorias").listar({ filtros: [["origem", "eq", Core.ORIGEM]] })) || []).filter((v) => v && !v.isTest);

async function admins(T) {
  const lista = await VS.usuarios(T);
  return [...new Set(lista.filter((u) => normal(u.profile_name || u.perfil) === "ADMINISTRADOR" && normal(u.status || "ATIVO") === "ATIVO")
    .map((u) => String(u.email || u.login_email || "").trim().toLowerCase()).filter(Boolean))];
}
async function destinatarios(resp, T) { return resp && resp !== "ADM" && resp.indexOf("@") > 0 ? [resp] : admins(T); }

/** Conclui a vistoria de rotina enviada pela página de fotos. Idempotente. */
async function concluir(id, opcoes) {
  const o = opcoes || {};
  const T = (n) => (o.tabela || tabela)(n);
  const v = await T("vistorias").obter(String(id));
  if (!v || v.origem !== Core.ORIGEM) return { ok: false, erro: "Não é vistoria de rotina do estoque." };
  const jaConcluida = v.status === "concluida";
  if (jaConcluida && !v.siengePendente) return { ok: true, jaConcluida: true };
  if (!jaConcluida && v.status !== "aguardando_validacao") return { ok: false, erro: "Vistoria ainda não respondida." };
  let sienge = "enviado", erro = "", unitId = null;
  try { unitId = (await VS.enviarFotosSienge(v, Object.assign({}, o, { rotuloArquivo: "VISTORIA ROTINA", rotuloDescricao: "VISTORIA DE ROTINA ESTOQUE" }))).unitId; }
  catch (e) { sienge = "pendente"; erro = String(e.message || e).slice(0, 300); }
  const agora = (o.agora || new Date()).toISOString();
  const prob = Core.problemas(v.respostasFormulario);
  await T("vistorias").gravar(v.id, Object.assign(
    { status: "concluida", siengePendente: sienge === "pendente", siengeErro: erro || null, siengeUnitId: unitId, rotina: Object.assign({}, v.rotina || {}, { problemas: prob }) },
    jaConcluida ? {} : { closedBy: "rotina", closedAt: agora }
  ), { merge: true });
  let avisados = 0;
  if (!jaConcluida && prob.length) {
    const resp = (v.rotina && v.rotina.responsavel) || "ADM";
    const dest = new Set([...(await destinatarios(resp, o.tabela)), ...(await admins(o.tabela))]);
    for (const email of dest) {
      await push.enviar(email, { titulo: "Problema no lote " + String(v.unidade || ""), corpo: (v.empreendimento ? v.empreendimento + ": " : "") + prob.join(", ") + ".", url: URL_APP, tag: "checklist-problema" }, o.push);
      avisados++;
    }
  }
  return { ok: true, sienge, problemas: prob, avisados, erro: erro || undefined };
}

async function rotina(opcoes) {
  const o = opcoes || {};
  const agora = o.agora || new Date();
  const hoje = o.hoje || Cal.todayIsoSP(agora);
  const agoraIso = agora.toISOString();
  const cfg = o.cfg || (await lerConfig());
  const log = { hoje };
  if (!cfg.ligado) return Object.assign(log, { ligado: false, nada: "Check list de lotes desligado." });
  if (!o.forcar && !Cal.isBusinessDaySP(new Date(hoje + "T12:00:00-03:00")).ok) return Object.assign(log, { ligado: true, nada: "Não é dia útil." });
  const sb = o.sb || supabaseAdmin();
  const T = o.tabela || tabela;
  const TV = T("vistorias");
  const [lotes, obras, vistorias] = await Promise.all([o.lotes || lerLotes(sb), o.obras || lerObras(sb), o.vistorias || lerVistorias(T)]);
  const plano = Core.planejar({ lotes, obras, vistorias, cfg, hoje });

  log.fechadas = 0;
  for (const v of plano.fechar) {
    await TV.gravar(v.id, { status: "concluida", closedBy: "vendido", closedAt: agoraIso }, { merge: true });
    log.fechadas++;
  }
  log.reenvios = 0;
  for (const v of vistorias.filter((x) => (x.status === "concluida" && x.siengePendente && x.closedBy === "rotina") || x.status === "aguardando_validacao").slice(0, 10)) {
    const r = await concluir(v.id, o);
    if (r.ok) log.reenvios++;
  }
  log.criadas = 0; log.devidos = plano.devidos; log.emObra = plano.emObra.length;
  const porResp = {};
  for (const l of plano.criar) {
    const nv = Core.novaVistoria(l, cfg, hoje, agoraIso);
    await TV.criar(nv);
    log.criadas++;
    porResp[nv.rotina.responsavel] = (porResp[nv.rotina.responsavel] || 0) + 1;
  }
  log.avisos = 0;
  for (const [resp, n] of Object.entries(porResp)) {
    for (const email of await destinatarios(resp, o.tabela)) {
      await push.enviar(email, { titulo: plural(n, "lote novo", "lotes novos") + " para vistoriar", corpo: "Check list de lotes do estoque: fotos de mato, lixo e divisas.", url: URL_APP, tag: "checklist-novos" }, o.push);
      log.avisos++;
    }
  }
  return Object.assign(log, { ligado: true });
}

async function rotaApp(req, res) {
  const email = String(req.integraEmail || "").trim().toLowerCase();
  if (!email) return res.status(401).json({ error: "Faça login no Integra." });
  const metodo = String(req.method || "").toUpperCase();
  const admin = await adminDoPedido(req, email).catch(() => false);
  if (metodo === "GET") {
    const [cfg, vistorias] = await Promise.all([lerConfig(), lerVistorias()]);
    const r = Core.resumoApp(vistorias, Cal.todayIsoSP(), cfg);
    return res.status(200).json(Object.assign({ cfg, admin, perguntas: Core.PERGUNTAS.map((p) => ({ id: p.id, txt: p.txt })) }, r));
  }
  if (metodo !== "POST") return res.status(405).json({ error: "Método não permitido." });
  if (!admin) return res.status(403).json({ error: "Só o administrador altera o check list." });
  const b = await lerBody(req);
  if (b.acao === "config") {
    const atual = await lerConfig();
    const c = Core.lerConfig(Object.assign({}, atual, b.cfg || {}));
    if (c.responsavel !== "ADM" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.responsavel)) return res.status(400).json({ error: "Responsável: e-mail inválido." });
    await gravarConfig(Object.assign(c, { alteradoPor: email, alteradoEm: new Date().toISOString() }));
    return res.status(200).json({ ok: true, cfg: c });
  }
  if (b.acao === "rodar") return res.status(200).json(await rotina({ forcar: true }));
  return res.status(400).json({ error: "Ação desconhecida." });
}

module.exports = async function handler(req, res) {
  const nome = String(req.url || "").split("?")[0].split("/")[2] || "";
  try {
    if (nome === "checklist-estoque") return await rotaApp(req, res);
    if (!authorized(req)) return res.status(401).json({ error: "unauthorized" });
    const forcar = req.query && String(req.query.forcar || "") === "1";
    return res.status(200).json(await rotina({ forcar }));
  } catch (e) {
    console.error("[checklist-estoque] " + ((e && e.message) || e));
    return res.status(e.status || 500).json({ error: e.status ? e.message : "Não foi possível rodar o check list de lotes." });
  }
};
module.exports.rotina = rotina;
module.exports.concluir = concluir;
