/* Check list de lotes do estoque (13/12/2026): contas puras, sem banco.
   Lotes disponíveis (D) e de reserva técnica (R) de empreendimentos sem obra em andamento recebem uma vistoria de
   rotina a cada N dias (padrão 90), para ver mato, lixo, marcos e divisas, erosão e invasão. Obra que acaba: a
   primeira vistoria vem N dias depois da entrega ao cliente. */
const Cal = require("./br-calendar");

const ORIGEM = "checklist_estoque";
const COLECAO = "engenharia";
const DOC = "checklist_estoque";
const PADRAO = { ligado: false, recorrenciaDias: 90, prazoDiasUteis: 10, maxPorDia: 60, responsavel: "ADM", porEmp: {}, fora: [] };
const ABERTAS = ["solicitada", "aguardando_fotos", "aguardando_validacao"];
const AREA_BRUTA_M2 = 20000;
// Perguntas da vistoria de rotina: valor que indica problema.
const PERGUNTAS = [
  { id: "matoAlto", txt: "Mato alto?", problema: "sim", rot: "mato alto" },
  { id: "lixoEntulho", txt: "Lixo ou entulho no lote?", problema: "sim", rot: "lixo ou entulho" },
  { id: "marcosOk", txt: "Marcos e divisas no lugar?", problema: "nao", rot: "marcos ou divisas fora do lugar" },
  { id: "erosao", txt: "Erosão ou alagamento?", problema: "sim", rot: "erosão ou alagamento" },
  { id: "invasao", txt: "Invasão ou ocupação?", problema: "sim", rot: "invasão ou ocupação" }
];

function lerConfig(d) {
  const c = Object.assign({}, PADRAO, d || {});
  c.ligado = c.ligado === true;
  c.recorrenciaDias = Math.min(365, Math.max(15, Math.round(Number(c.recorrenciaDias) || PADRAO.recorrenciaDias)));
  c.prazoDiasUteis = Math.min(60, Math.max(1, Math.round(Number(c.prazoDiasUteis) || PADRAO.prazoDiasUteis)));
  c.maxPorDia = Math.min(300, Math.max(1, Math.round(Number(c.maxPorDia) || PADRAO.maxPorDia)));
  c.responsavel = String(c.responsavel || "ADM").trim().toLowerCase() === "adm" ? "ADM" : String(c.responsavel).trim().toLowerCase();
  c.porEmp = c.porEmp && typeof c.porEmp === "object" ? c.porEmp : {};
  c.fora = Array.isArray(c.fora) ? c.fora.map(String) : [];
  return c;
}

/** Mesma regra de vistoria-app/estoque.js: livre com contrato ativo = vendido; T e O = vendido. */
function codigo(l) {
  const raw = String(l.commercial_stock || "").trim().toUpperCase();
  const rel = String(l.rel_fin || "").toLowerCase();
  // 28/12/2026: contrato cancelado (distrato) deixa a marca de quitado/adimplente antiga; o lote voltou ao estoque.
  const cancelado = /^cancelad/i.test(String(l.situation || "").trim());
  if (!cancelado && (l.quitado === true || rel === "quitado" || rel === "adimplente" || rel === "inadimplente")) return "V";
  if (raw === "T" || raw === "O") return "V";
  return raw || "?";
}
const naRotina = (l) => { const c = codigo(l); return (c === "D" || c === "R") && !((Number(l.area) || 0) >= AREA_BRUTA_M2); };
const chaveUnidade = (u) => String(u || "").replace(/^Quadra-Lote:\s*/i, "").replace(/[\s-]+/g, "").toUpperCase();
const chaveLote = (cc, unidade) => String(cc) + "|" + chaveUnidade(unidade);
const dia = (x) => (x ? String(x).slice(0, 10) : "");
function somaDias(iso, n) { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function diasEntre(a, b) { return Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5); }

/**
 * Situação das obras por empreendimento.
 * obras: [{ cc, nomeObra, fisReal, entrega }] (último RAO + engenharia_acompanhamento).
 * Devolve { emObra: bool, inicio: "AAAA-MM-DD" | "" } para o empreendimento: em obra quando há obra com físico abaixo
 * de 100% e entrega ao cliente ainda não passou (ou sem data); senão a rotina começa na maior entrega + recorrência.
 */
function situacaoObra(cc, obras, hoje, recorrencia) {
  const id = String(cc);
  const minhas = (obras || []).filter((o) => { const c = String(o.cc || ""); return c === id || (c.length >= 3 && c.slice(0, 3) === id.slice(0, 3)); });
  if (!minhas.length) return { emObra: false, inicio: "" };
  let emObra = false, fim = "";
  minhas.forEach((o) => {
    const ent = dia(o.entrega);
    const acabou = (o.fisReal != null && Number(o.fisReal) >= 99.95) || (ent && ent < hoje);
    if (!acabou) emObra = true;
    if (ent && ent > fim) fim = ent;
  });
  return { emObra, inicio: fim ? somaDias(fim, recorrencia) : "" };
}

/** Responsável do empreendimento: e-mail configurado ou "ADM" (todos os administradores). */
const responsavelDe = (cfg, cc) => String((cfg.porEmp || {})[String(cc)] || cfg.responsavel || "ADM");

/**
 * O que a rotina diária faz.
 * lotes: linhas de estoque_comercial; vistorias: só as de origem checklist_estoque.
 * Devolve { criar: [lote], fechar: [vistoria], devidos, emObra: [cc], foraDaRotina }.
 */
function planejar({ lotes, obras, vistorias, cfg, hoje }) {
  const c = lerConfig(cfg);
  const fora = new Set(c.fora);
  const porLote = new Map();
  (vistorias || []).forEach((v) => { const k = chaveLote(v.costCenterId, v.unidade); if (!porLote.has(k)) porLote.set(k, []); porLote.get(k).push(v); });
  const lotesPorChave = new Map();
  (lotes || []).forEach((l) => lotesPorChave.set(chaveLote(l.enterprise_id, l.name), l));

  // Vistoria aberta de lote que saiu do estoque (vendido): fecha.
  const fechar = (vistorias || []).filter((v) => ABERTAS.indexOf(v.status) >= 0 && v.status !== "aguardando_validacao").filter((v) => {
    const l = lotesPorChave.get(chaveLote(v.costCenterId, v.unidade));
    return !l || !naRotina(l);
  });

  const obraCache = {}, emObra = new Set();
  const devidos = [];
  (lotes || []).filter(naRotina).forEach((l) => {
    const cc = String(l.enterprise_id || "");
    if (!cc || fora.has(cc)) return;
    const so = obraCache[cc] || (obraCache[cc] = situacaoObra(cc, obras, hoje, c.recorrenciaDias));
    if (so.emObra) { emObra.add(cc); return; }
    if (so.inicio && hoje < so.inicio) return;
    const vs = porLote.get(chaveLote(cc, l.name)) || [];
    if (vs.some((v) => ABERTAS.indexOf(v.status) >= 0)) return;
    const ultima = vs.filter((v) => v.status === "concluida" && v.closedBy === "rotina").map((v) => dia(v.closedAt || v.enviadoEm)).sort().pop() || "";
    if (ultima && diasEntre(ultima, hoje) < c.recorrenciaDias) return;
    devidos.push({ lote: l, ultima });
  });
  // Primeiro quem nunca foi vistoriado, depois o mais antigo; dentro disso por empreendimento e unidade.
  devidos.sort((a, b) => (a.ultima || "").localeCompare(b.ultima || "") || String(a.lote.enterprise_id).localeCompare(String(b.lote.enterprise_id))
    || String(a.lote.name).localeCompare(String(b.lote.name), "pt", { numeric: true }));
  return { criar: devidos.slice(0, c.maxPorDia).map((d) => Object.assign({ ultima: d.ultima }, d.lote)), devidos: devidos.length, fechar, emObra: [...emObra] };
}

function novaVistoria(l, cfg, hoje, agoraIso) {
  const c = lerConfig(cfg);
  const emp = String(l.enterprise_name || l.enterprise_id || "").trim();
  return {
    origem: ORIGEM, status: "aguardando_fotos",
    costCenterId: String(l.enterprise_id || ""), empreendimento: emp, cidade: emp.split(" - ")[0].trim(),
    unidade: String(l.name || "").trim(), titulo: "", tituloKey: "ROTINA-" + String(l.id || ""),
    requestedBy: "Check list de lotes", requestedAt: agoraIso, createdAt: agoraIso,
    rotina: { estoqueId: String(l.id || ""), responsavel: responsavelDe(c, l.enterprise_id), prazo: Cal.addBusinessDaysIso(hoje, c.prazoDiasUteis), ultima: l.ultima || "", tipo: codigo(l) }
  };
}

/** Respostas da vistoria de rotina: { matoAlto, lixoEntulho, marcosOk, erosao, invasao: "sim"|"nao", observacoes }. */
function validarRespostas(r) {
  if (!r || typeof r !== "object" || Array.isArray(r)) return null;
  const out = {};
  for (const p of PERGUNTAS) { const v = String(r[p.id] || "").trim(); if (v !== "sim" && v !== "nao") return null; out[p.id] = v; }
  out.observacoes = String(r.observacoes || "").trim().slice(0, 2000);
  return out;
}
const problemas = (r) => PERGUNTAS.filter((p) => r && r[p.id] === p.problema).map((p) => p.rot);
function textoRespostas(r) {
  return "Vistoria de rotina do estoque:\n" + PERGUNTAS.map((p) => "- " + p.txt + " " + (r && r[p.id] === "sim" ? "Sim" : "Não")).join("\n") + (r && r.observacoes ? "\n- Observações: " + r.observacoes : "");
}

/** Resumo para o app: situação de cada vistoria e contagens. */
function resumoApp(vistorias, hoje, cfg) {
  const c = lerConfig(cfg);
  const desde = somaDias(hoje, -c.recorrenciaDias);
  const itens = (vistorias || []).filter((v) => ABERTAS.indexOf(v.status) >= 0 || (v.status === "concluida" && v.closedBy === "rotina" && dia(v.closedAt) >= desde)).map((v) => {
    const ro = v.rotina || {};
    const aberta = ABERTAS.indexOf(v.status) >= 0;
    const prob = aberta ? [] : (ro.problemas || problemas(v.respostasFormulario));
    let sit, resta = null;
    if (v.status === "aguardando_validacao") sit = "enviada";
    else if (aberta) { resta = ro.prazo ? (ro.prazo >= hoje ? diasEntre(hoje, ro.prazo) : -diasEntre(ro.prazo, hoje)) : null; sit = resta != null && resta < 0 ? "atrasada" : "vistoriar"; }
    else sit = prob.length ? "problema" : "ok";
    return { id: v.id, cc: String(v.costCenterId || ""), emp: v.empreendimento || "", unidade: v.unidade || "", sit, prazo: ro.prazo || "", resta, ultima: ro.ultima || "", feitaEm: aberta ? "" : dia(v.closedAt), problemas: prob, obs: aberta ? "" : ((v.respostasFormulario || {}).observacoes || ""), tipo: ro.tipo || "" };
  });
  const n = (s) => itens.filter((i) => i.sit === s).length;
  return { itens, kpis: { vistoriar: n("vistoriar") + n("enviada"), atrasadas: n("atrasada"), ok: n("ok"), problema: n("problema") } };
}

module.exports = { ORIGEM, COLECAO, DOC, PADRAO, PERGUNTAS, ABERTAS, lerConfig, codigo, naRotina, chaveLote, situacaoObra, responsavelDe, planejar, novaVistoria, validarRespostas, problemas, textoRespostas, resumoApp };
