/* Regra do app de vistoria (js/engenharia/vistoria-regra.js), lado servidor.

   /api/vistoria-ciclo  (cron dos dias úteis, CRON_SECRET; ?forcar=1 roda fora de dia útil)
     Só faz algo com a regra LIGADA (configuracoes, engenharia/vistoria_app_regra). Ordem:
       1) dispensa a vistoria automática aberta de cliente que ficou em dia; na pedida por alguém só marca clienteEmDia;
       2) tenta de novo o envio ao Sienge das concluídas com siengePendente;
       3) lotes no gatilho (+ os que chegam em breve com PMP alto) -> disparo agrupado para o vistoriador da cidade;
       4) lembretes quando faltam 3 e 2 dias úteis (um push por vistoriador).
     O batimento do dia (vistoria_batimento) precisa existir: sem ele não dispensa nem gera nada.

   /api/vistoria-app  (login do Integra, conferido no gateway)
     GET                         -> { ativo, chave, ligada }  (chave pública do push; não é segredo)
     POST { acao: "inscrever", inscricao, aparelho }   grava o aparelho de quem está logado
     POST { acao: "cancelar", endpoint }
     POST { acao: "avisar", ids: [...] }  push "N novas vistorias" ao responsável de cada vistoria (depois de uma
                                          atribuição feita pelo Integra); só vistorias abertas e atribuídas. */
const Regra = require("../../js/engenharia/vistoria-regra.js");
const Cal = require("../../lib/br-calendar.js");
const push = require("../../lib/push");
const VS = require("../../lib/vistoria-servidor");
const { dados, tabela } = require("../../lib/dados-servidor");

const ESTADO = "vistoria_app_estado";
const ABERTAS = new Set(["solicitada", "aguardando_fotos", "aguardando_validacao"]);
const URL_APP = "/gestao#vistoria";

function authorized(req) {
  const secret = process.env.CRON_SECRET || process.env.WARMUP_SECRET;
  if (!secret) return false; // 24/12/2026: sem a senha configurada, recusa (antes liberava).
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

const plural = (n, um, varios) => n + " " + (n === 1 ? um : varios);

/** Mapa contrato -> PMP 3 meses (estoque_comercial). */
async function lerPmp(contratos) {
  const out = {};
  const ids = [...new Set(contratos.map(String).filter(Boolean))];
  const sb = dados().sb;
  for (let i = 0; i < ids.length; i += 300) {
    const r = await sb.from("estoque_comercial").select("contract_id, pmp3m").in("contract_id", ids.slice(i, i + 300));
    if (r.error) throw new Error(r.error.message);
    (r.data || []).forEach((l) => { if (l.pmp3m != null) out[String(l.contract_id)] = Number(l.pmp3m); });
  }
  return out;
}

async function lerEstado() {
  const snap = await dados().DadosNucleo.lerConfig(ESTADO, Regra.COLECAO);
  return snap && snap.exists && snap.exists() ? snap.data() || {} : {};
}
const gravarEstado = (e) => dados().DadosNucleo.gravarConfig(ESTADO, e, {}, Regra.COLECAO);

/** Nova vistoria a partir do cliente do batimento. */
function novaVistoria(item, atribuicao, agoraIso) {
  const c = item.cliente;
  const contrato = String(c.saleId || c.contractId || c.id || "");
  const titulo = String(c.saleCode || c.contractNumber || (c.billIds && c.billIds[0]) || contrato);
  const v = {
    customerId: c.customerId, contractId: contrato, contractKeys: item.chaves, titulo, tituloKey: titulo,
    clienteName: c.customerName || "", cidade: item.cidade, empreendimento: item.empreendimento,
    costCenterId: item.cc, unidade: String(c.unitName || c.unit || ""), companyId: c.companyId || "",
    origem: "auto", requestedBy: "Regra do app de vistoria", requestedAt: agoraIso, createdAt: agoraIso,
    motivoAuto: item.motivo, atrasoNoDisparo: item.atraso, pmpNoDisparo: item.pmp
  };
  if (atribuicao) { v.status = "aguardando_fotos"; v.app = atribuicao; }
  else { v.status = "solicitada"; v.semVistoriador = true; }
  return v;
}

async function ciclo(opcoes) {
  const o = opcoes || {};
  const hoje = o.hoje || Cal.todayIsoSP();
  const agora = o.agora || new Date();
  const agoraIso = agora.toISOString();
  const log = { hoje };
  const regra = o.regra || (await VS.lerRegra());
  if (!regra.ligada) return Object.assign(log, { ligada: false, nada: "Regra do app de vistoria desligada." });
  if (!o.forcar && !Cal.isBusinessDaySP(new Date(hoje + "T12:00:00-03:00")).ok) return Object.assign(log, { ligada: true, nada: "Não é dia útil." });

  const clientes = o.clientes || (await dados().DadosEngenharia.lerVistoriaBatimento(hoje));
  if (!Array.isArray(clientes) || !clientes.length) return Object.assign(log, { ligada: true, nada: "Batimento do dia ainda não saiu." });

  const T = o.tabela || tabela;
  const TV = T("vistorias");
  // 13/12/2026: a vistoria de rotina do estoque (Check list de lotes) tem rotina própria (checklist-estoque.js).
  const vistorias = ((await TV.listar()) || []).filter((v) => v && !v.isTest && v.origem !== "checklist_estoque");
  const checks = (await T("construction_checks").listar()) || [];

  // Cliente do batimento por chave (quem está no batimento tem título vencido).
  const porChave = new Map();
  clientes.forEach((c) => Regra.chavesCliente(c).forEach((k) => { if (!porChave.has(k)) porChave.set(k, c); }));
  const clienteDa = (v) => Regra.chavesDoc(v).map((k) => porChave.get(k)).find(Boolean) || null;

  // 1) Dispensa / etiqueta.
  log.dispensadas = 0; log.etiquetadas = 0;
  for (const v of vistorias) {
    if (!["solicitada", "aguardando_fotos"].includes(v.status)) continue;
    const emDia = Regra.emDia(clienteDa(v));
    const auto = v.origem === "auto" || (v.app && v.app.origemAuto);
    if (auto && emDia) {
      await TV.gravar(v.id, { status: "concluida", closedBy: "cliente_adimplente", closedAt: agoraIso, dispensada: { em: agoraIso, motivo: "O cliente pagou todas as parcelas vencidas." } }, { merge: true });
      v.status = "concluida"; log.dispensadas++;
    } else if (!auto && !!v.clienteEmDia !== emDia) {
      await TV.gravar(v.id, { clienteEmDia: emDia }, { merge: true });
      if (emDia) log.etiquetadas++;
    }
  }

  // 2) Respondidas que não concluíram na hora e Sienge pendente.
  log.siengeReenviadas = 0;
  for (const v of vistorias.filter((x) => (x.status === "concluida" && x.siengePendente) || x.status === "aguardando_validacao").slice(0, 10)) {
    const r = await VS.concluirVistoria(v.id, o);
    if (r.sienge === "enviado") log.siengeReenviadas++;
  }

  // 3) Gatilho + breve -> disparo agrupado.
  const idx = Regra.indices(checks, vistorias);
  const contratos = clientes.map((c) => c.saleId || c.contractId || c.id);
  const pmp = o.pmp || (await lerPmp(contratos));
  // 13/12/2026: lote marcado com construção (manual ou satélite, Financiamentos em potencial) também sai.
  let classif = o.classif;
  if (!classif) { try { classif = (await require("./financiamento-potencial")._teste.grupos()).grupos || {}; } catch (e) { classif = {}; } }
  const CR = require("../../js/engenharia/construcao-regra.js");
  const comConstrucaoLote = (c) => { const g = classif[CR.chave(Regra.ccDoCliente(c), c.unitName || c.unit || c.unidade)]; return !!(g && g[0] === "construcao"); };
  const { gatilho, breve } = Regra.avaliar({ clientes, idx, regra, hoje, pmp, comConstrucaoLote });
  log.foraPorClassificacao = clientes.filter(comConstrucaoLote).length;
  const estado = o.estado || (await lerEstado());
  const disparo = Regra.decidirDisparo({ gatilho, breve, fila: estado.fila || {}, regra, hoje });
  log.gatilho = gatilho.length; log.breve = breve.length; log.esperaDiasUteis = disparo.espera;
  log.criadas = 0; log.semVistoriador = [];
  const novasPorVistoriador = {};
  if (disparo.disparar) {
    const usuarios = o.usuarios || (await VS.usuarios());
    const carga = {};
    vistorias.forEach((v) => { const e = v.app && v.app.responsavelEmail; if (e && ABERTAS.has(v.status)) carga[e] = (carga[e] || 0) + 1; });
    for (const item of disparo.itens) {
      const vist = Regra.escolherVistoriador(item.cidade, usuarios, carga);
      const atrib = vist ? VS.dadosAtribuicao(vist, regra, true, "automatico", agora) : null;
      await TV.criar(novaVistoria(item, atrib, agoraIso));
      log.criadas++;
      if (vist) { carga[vist.email] = (carga[vist.email] || 0) + 1; novasPorVistoriador[vist.email] = (novasPorVistoriador[vist.email] || 0) + 1; }
      else if (!log.semVistoriador.includes(item.cidade || "?")) log.semVistoriador.push(item.cidade || "?");
    }
  }
  await (o.gravarEstado || gravarEstado)({ fila: disparo.fila, ultimoCiclo: agoraIso, ultimoLog: Object.assign({}, log) });

  // Push das novas.
  log.push = 0;
  for (const [email, n] of Object.entries(novasPorVistoriador)) {
    const r = await push.enviar(email, { titulo: plural(n, "nova vistoria", "novas vistorias") + " para você", corpo: "Prazo de " + regra.prazoDiasUteis + " dias úteis. Toque para ver.", url: URL_APP, tag: "vistoria-novas" }, o.push);
    log.push += r.enviados;
  }

  // 4) Lembretes aos N dias úteis.
  const lembretes = {};
  for (const v of vistorias) {
    const a = v.app || {};
    if (v.status !== "aguardando_fotos" || !a.responsavelEmail || !a.prazo) continue;
    const resta = Regra.diasUteisRestantes(hoje, a.prazo);
    if (!regra.avisosDiasUteis.includes(resta)) continue;
    const ja = Array.isArray(a.avisos) ? a.avisos : [];
    if (ja.includes(resta)) continue;
    await TV.gravar(v.id, { app: Object.assign({}, a, { avisos: ja.concat(resta) }) }, { merge: true });
    const k = a.responsavelEmail + "|" + resta;
    lembretes[k] = (lembretes[k] || 0) + 1;
  }
  log.lembretes = 0;
  for (const [k, n] of Object.entries(lembretes)) {
    const [email, resta] = k.split("|");
    await push.enviar(email, {
      titulo: "Faltam " + resta + " dias úteis: " + plural(n, "vistoria", "vistorias"),
      corpo: "Precisamos da vistoria para dar prosseguimento às tratativas administrativas.", url: URL_APP, tag: "vistoria-prazo-" + resta
    }, o.push);
    log.lembretes += n;
  }
  return Object.assign(log, { ligada: true });
}

async function rotaApp(req, res) {
  const email = String(req.integraEmail || "").trim().toLowerCase();
  if (!email) return res.status(401).json({ error: "Faça login no Integra." });
  const metodo = String(req.method || "").toUpperCase();
  if (metodo === "GET") {
    let ligada = false;
    try { ligada = (await VS.lerRegra()).ligada; } catch (e) {}
    return res.status(200).json({ ativo: push.ativo(), chave: push.chavePublica(), ligada });
  }
  if (metodo !== "POST") return res.status(405).json({ error: "Método não permitido." });
  const b = await lerBody(req);
  if (b.acao === "inscrever") {
    if (!push.ativo()) return res.status(503).json({ error: "Os avisos no celular ainda não foram configurados." });
    await push.inscrever(email, b.inscricao, b.aparelho);
    return res.status(200).json({ ok: true });
  }
  if (b.acao === "cancelar") {
    await push.cancelar(email, b.endpoint);
    return res.status(200).json({ ok: true });
  }
  if (b.acao === "avisar") {
    const ids = (Array.isArray(b.ids) ? b.ids : []).map(String).filter((x) => /^[A-Za-z0-9_-]{1,128}$/.test(x)).slice(0, 200);
    const TV = tabela("vistorias");
    const por = {};
    for (const id of ids) {
      const v = await TV.obter(id);
      const r = v && v.app && v.app.responsavelEmail;
      if (r && v.status === "aguardando_fotos") por[r] = (por[r] || 0) + 1;
    }
    let enviados = 0;
    for (const [dest, n] of Object.entries(por)) {
      enviados += (await push.enviar(dest, { titulo: plural(n, "nova vistoria", "novas vistorias") + " para você", corpo: "Toque para ver no app.", url: URL_APP, tag: "vistoria-novas" })).enviados;
    }
    return res.status(200).json({ ok: true, enviados });
  }
  return res.status(400).json({ error: "Ação desconhecida." });
}

module.exports = async function handler(req, res) {
  const nome = String(req.url || "").split("?")[0].split("/")[2] || "";
  try {
    if (nome === "vistoria-app") return await rotaApp(req, res);
    if (!authorized(req)) return res.status(401).json({ error: "unauthorized" });
    const forcar = req.query && String(req.query.forcar || "") === "1";
    return res.status(200).json(await ciclo({ forcar }));
  } catch (e) {
    console.error("[vistoria-ciclo] " + ((e && e.message) || e));
    return res.status(e.status || 500).json({ error: e.status ? e.message : "Não foi possível rodar a rotina da vistoria." });
  }
};
module.exports.ciclo = ciclo;
