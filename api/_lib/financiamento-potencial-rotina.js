/*
 * 13/12/2026 (pedido): rotina diária do satélite de Financiamentos em potencial.
 *   /api/financiamento-potencial-rotina  (cron 6h20, 7h20 e 8h20; CRON_SECRET)
 * 1. Confere se a Esri publicou versão nova do World Imagery (Wayback). Se publicou, consulta a data da foto de cada
 *    lote já analisado (em partes, com cursor) e separa os que têm foto mais nova que a da análise.
 * 2. Reanalisa esses lotes (até 60 por dia). A conferência humana fica; se a leitura nova muda o grupo, o lote ganha
 *    "revisar" e volta para "a validar".
 * 3. Todo dia grava o resumo (fotos novas, reanalisados, o que mudou, quantos esperam validação humana) e avisa o
 *    ADMINISTRADOR PRINCIPAL por push; o Integra mostra o pop-up na entrada (js/cobranca/alerta-satelite.js).
 * Só chave do lote, empreendimento e grupo: nada de nome ou CPF do cliente.
 */
"use strict";

const FP = require("./financiamento-potencial")._rotina;

const ORCAMENTO_MS = 45000;
const POR_DIA = 60;
const LOTE_DATAS = 8;
const POTENCIAL = ["sem_construcao", "quente"];
const ROT = { sem_construcao: "Sem construção", quente: "Terraplanagem", confirmar: "Confirmar", construcao: "Com construção", pendente: "Sem análise" };

function authorized(req) {
  const secret = process.env.CRON_SECRET || process.env.WARMUP_SECRET;
  if (!secret) return false; // 24/12/2026: sem a senha configurada, recusa (antes liberava).
  const auth = String((req.headers && req.headers.authorization) || "");
  const q = req.query && (req.query.secret || req.query.token);
  return auth === "Bearer " + secret || String(q || "") === secret;
}

const precisaValidar = (l) => !!(l.analise && l.analise.revisar) || !(l.analise && (l.analise.manual || l.analise.validado));
const plural = (n, um, varios) => n + " " + (n === 1 ? um : varios);

async function destinatarios() {
  const VS = require("../../lib/vistoria-servidor");
  return require("../../lib/integra-auth").emailsAvisoAdmin(await VS.usuarios());
}

/** o: { agora, fp (dependências falsas nos testes), push, admins, ultimaDoDia } */
async function rodar(opcoes) {
  const o = opcoes || {};
  const F = o.fp || FP;
  const inicio = Date.now(), fim = inicio + (o.orcamentoMs || ORCAMENTO_MS);
  const hoje = F.hojeSP();
  const est = (await F.lerConfig(F.CHAVE_ROTINA)) || {};
  if (est.dia !== hoje) { est.dia = hoje; est.reanalisadosHoje = 0; est.mudaramHoje = []; est.fotosNovasHoje = 0; }
  const log = { hoje };

  // 1. Versão nova da Esri?
  let versao = "";
  try { versao = await F.versaoWayback(true); } catch (e) { log.erroWayback = String((e && e.message) || e).slice(0, 120); }
  log.wayback = versao;
  if (versao && versao !== est.waybackData && !(est.varrendo && est.varrendo.data === versao)) {
    est.varrendo = { data: versao, cursor: 0, novas: [] };
  }

  let { linhas } = await F.montar();
  if (est.varrendo) {
    const comAnalise = linhas.filter((l) => l.analise && l.analise.classe).sort((a, b) => a.chave.localeCompare(b.chave));
    const V = est.varrendo;
    while (V.cursor < comAnalise.length && Date.now() < fim - 15000) {
      const parte = comAnalise.slice(V.cursor, V.cursor + LOTE_DATAS);
      const datas = await Promise.all(parte.map((l) => F.dataDaFoto(l.lat, l.lng, l.analise.zoom || F.ZOOM).catch(() => "")));
      parte.forEach((l, i) => { const f = datas[i]; if (f && (!l.analise.fotoEm || f > l.analise.fotoEm)) V.novas.push(l.chave); });
      V.cursor += parte.length;
    }
    log.varredura = V.cursor + " de " + comAnalise.length;
    if (V.cursor >= comAnalise.length) {
      est.waybackData = V.data;
      est.fila = [...new Set([...(est.fila || []), ...V.novas])];
      est.fotosNovasHoje = (est.fotosNovasHoje || 0) + V.novas.length;
      est.ultimaVarredura = { data: V.data, em: new Date().toISOString(), novas: V.novas.length };
      delete est.varrendo;
    }
  } else if (versao && !est.waybackData) est.waybackData = versao;

  // 2. Reanálise das fotos novas (até POR_DIA por dia).
  const chavesValidas = new Set(linhas.map((l) => l.chave));
  est.fila = (est.fila || []).filter((k) => chavesValidas.has(k));
  let mexeu = false;
  while (est.fila.length && (est.reanalisadosHoje || 0) < POR_DIA && Date.now() < fim - 12000) {
    const n = Math.min(12, POR_DIA - (est.reanalisadosHoje || 0));
    const chaves = est.fila.slice(0, n);
    const r = await F.analisar({ chaves, rotina: true }, "rotina-satelite", F.criarApi);
    est.fila = est.fila.slice(chaves.length);
    est.reanalisadosHoje = (est.reanalisadosHoje || 0) + (r.analisados || 0);
    (r.mudancas || []).forEach((m) => est.mudaramHoje.push(m));
    mexeu = true;
  }
  log.reanalisados = est.reanalisadosHoje; log.naFila = est.fila.length;
  if (mexeu) ({ linhas } = await F.montar());

  // 3. Resumo do dia e aviso ao administrador principal.
  const porChave = new Map(linhas.map((l) => [l.chave, l]));
  const aValidar = linhas.filter(precisaValidar);
  const aValidarPot = aValidar.filter((l) => POTENCIAL.indexOf(l.grupo) >= 0);
  const revisar = linhas.filter((l) => l.analise && l.analise.revisar);
  const ontem = Number(est.aValidarOntem);
  const mudaram = (est.mudaramHoje || []).slice(0, 30).map((m) => {
    const l = porChave.get(m.chave) || {};
    return { chave: m.chave, empreendimento: l.empreendimento || m.chave.split("|")[0], lote: l.lote || m.chave.split("|")[1], de: ROT[m.de] || m.de, para: ROT[m.para] || m.para, fotoEm: m.fotoEm || "" };
  });
  const aviso = {
    dia: hoje, em: new Date().toISOString(), waybackData: est.waybackData || versao || "",
    fotosNovas: est.fotosNovasHoje || 0, reanalisados: est.reanalisadosHoje || 0, naFila: est.fila.length, varrendo: !!est.varrendo,
    mudaram, nMudaram: (est.mudaramHoje || []).length, revisar: revisar.length,
    aValidar: aValidar.length, aValidarPotencial: aValidarPot.length,
    novosAValidar: Number.isFinite(ontem) ? Math.max(0, aValidar.length - ontem) : 0
  };
  await F.gravarConfig(F.CHAVE_AVISO, aviso);
  est.conferidoEm = aviso.em;

  // Push uma vez por dia, quando o trabalho do dia acabou (ou na última execução da manhã).
  const terminou = !est.varrendo && (!est.fila.length || (est.reanalisadosHoje || 0) >= POR_DIA);
  const ultima = o.ultimaDoDia !== undefined ? o.ultimaDoDia : new Date().getUTCHours() >= 11;
  if (est.avisadoEm !== hoje && (terminou || ultima)) {
    const partes = [];
    if (aviso.fotosNovas) partes.push("foto nova da Esri em " + plural(aviso.fotosNovas, "lote", "lotes"));
    else partes.push("sem foto nova da Esri");
    if (aviso.nMudaram) partes.push(plural(aviso.nMudaram, "mudou", "mudaram") + " de classificação");
    partes.push(plural(aviso.aValidar, "lote espera", "lotes esperam") + " validação humana");
    const msg = { titulo: "Satélite: " + plural(aviso.aValidar, "lote a validar", "lotes a validar"), corpo: partes.join(" · ") + ".", url: "/", tag: "satelite-validar" };
    // 14/12/2026: só avisa quando há lote para validar; com 0, nada de push (o resumo continua gravado).
    if (aviso.aValidar > 0) {
      const lista = o.admins || (await destinatarios());
      const push = o.push || require("../../lib/push");
      let enviados = 0;
      for (const email of lista) { const r = await push.enviar(email, msg); enviados += (r && r.enviados) || 0; }
      log.aviso = { para: lista.length, enviados };
    } else log.aviso = { semLotes: true };
    est.avisadoEm = hoje;
    est.aValidarOntem = aviso.aValidar;
  }
  await F.gravarConfig(F.CHAVE_ROTINA, est);
  log.aValidar = aviso.aValidar; log.nMudaram = aviso.nMudaram; log.ms = Date.now() - inicio;
  console.log("[financiamento-potencial-rotina] " + JSON.stringify(log));
  return log;
}

module.exports = async function handler(req, res) {
  if (!authorized(req)) return res.status(401).json({ error: "unauthorized" });
  try { return res.status(200).json(await rodar()); }
  catch (e) {
    console.error("[financiamento-potencial-rotina] " + require("../../lib/erro-curto").erroCurto(e));
    return res.status(500).json({ error: "Falhou a rotina do satélite." });
  }
};
module.exports.rodar = rodar;
module.exports._teste = { precisaValidar };
