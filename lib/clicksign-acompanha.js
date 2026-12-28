/* 12/12/2026: acompanhamento dos documentos enviados para a Clicksign pelos Documentos padrões.
   O envelope fica em relacionamento_docs_assinatura.extra.clicksign:
     { envelopeId, documentId, host, teste, tagSienge, enviadoEm, por, porEmail, prazo,
       assinantes: [{ papel, etapa, nome, email, prazoDias }],
       status, assinados: [{ email, quando }], etapaAtual, vezTestemunhas, atrasados: [email], concluidoEm, ... }
   A Clicksign não tem prazo por pessoa nem avisa "chegou a sua vez": o Integra calcula aqui.
   A fonte de verdade é a própria Clicksign (assinaturas() e situação do envelope); a notificação (webhook) só
   dispara a releitura, e a rotina das 7h relê os envelopes abertos. */
const Cal = require("../js/nucleo/br-calendar.js");

const COL = "relacionamento_docs_assinatura";
const FECHADO = { closed: 1, canceled: 1, refused: 1 };
const dia = (v) => String(v || "").slice(0, 10);
const ehTestemunha = (a) => /testemunha/i.test(String((a && a.papel) || ""));
/* 15/12/2026: grupo 1 = quem é parte do contrato (clientes e cônjuges). Fica de fora quem assina pela empresa
   (representante, anuente) e as testemunhas. */
const ehGrupo1 = (a) => !/testemunha|representante|anuente|empresa/i.test(String((a && a.papel) || ""));
function grupo1Assinou(pessoas) {
  const g = (pessoas || []).filter(ehGrupo1);
  return g.length > 0 && g.every((p) => p.situacao === "assinou");
}

function diasUteisEntre(de, ate) {
  if (!de || !ate || ate <= de) return ate && de && ate < de ? -1 : 0;
  let n = 0, cur = de;
  while (cur < ate && n < 400) { cur = Cal.addBusinessDaysIso(cur, 1); n++; }
  return n;
}

/** Situação de cada pessoa, etapa da vez, quando chegou a vez de cada etapa e quem passou do prazo (dias úteis). */
function estado(cs, assinados, status, hoje, visualizados) {
  const h = dia(hoje || Cal.todayIsoSP());
  // 21/12/2026: primeira visualização de cada assinante (evento signature_started da Clicksign).
  const vistos = {};
  (visualizados || []).forEach((x) => { const e = String(x.email || "").toLowerCase(); if (e && x.quando && (!vistos[e] || x.quando < vistos[e])) vistos[e] = x.quando; });
  ((cs && cs.pessoas) || []).forEach((x) => { const e = String(x.email || "").toLowerCase(); if (e && x.visualizouEm && (!vistos[e] || x.visualizouEm < vistos[e])) vistos[e] = x.visualizouEm; });
  const lista = Array.isArray(cs && cs.assinantes) ? cs.assinantes : [];
  const feitos = {};
  (assinados || []).forEach((x) => { const e = String(x.email || "").toLowerCase(); if (e && !feitos[e]) feitos[e] = x.quando || h; });
  const etapas = [...new Set(lista.map((a) => Number(a.etapa) || 1))].sort((a, b) => a - b);
  const vez = {};
  let anterior = dia(cs && cs.enviadoEm) || h;
  let etapaAtual = null;
  for (const et of etapas) {
    const daEtapa = lista.filter((a) => (Number(a.etapa) || 1) === et);
    if (etapaAtual == null) vez[et] = anterior;
    const pendentes = daEtapa.filter((a) => !feitos[String(a.email).toLowerCase()]);
    if (pendentes.length && etapaAtual == null) etapaAtual = et;
    if (!pendentes.length && etapaAtual == null) {
      anterior = dia(daEtapa.map((a) => feitos[String(a.email).toLowerCase()]).sort().pop()) || anterior;
    }
  }
  const aberto = !FECHADO[String(status || "")];
  const pessoas = lista.map((a) => {
    const em = String(a.email || "").toLowerCase();
    const et = Number(a.etapa) || 1;
    const p = { papel: a.papel, etapa: et, nome: a.nome, email: em, prazoDias: Number(a.prazoDias) || null };
    if (vistos[em]) p.visualizouEm = vistos[em];
    if (feitos[em]) return Object.assign(p, { situacao: "assinou", quando: feitos[em] });
    if (!aberto || et !== etapaAtual) return Object.assign(p, { situacao: aberto ? "fila" : "nao_assinou" });
    const desde = vez[et] || h;
    const vence = p.prazoDias ? Cal.addBusinessDaysIso(desde, p.prazoDias) : "";
    const atraso = vence && h > vence ? diasUteisEntre(vence, h) : 0;
    return Object.assign(p, { situacao: "aguardando", desde, vence, atrasoDiasUteis: atraso });
  });
  const testemunhas = pessoas.filter(ehTestemunha);
  const vezTestemunhas = aberto && testemunhas.length > 0 && testemunhas.some((t) => t.situacao === "aguardando");
  return {
    pessoas, etapaAtual: aberto ? etapaAtual : null, vezTestemunhas,
    atrasados: pessoas.filter((p) => p.atrasoDiasUteis > 0).map((p) => p.email),
    // 14/12/2026: todos assinaram já conta como concluído (a Clicksign fecha o envelope logo depois, com auto_close).
    concluido: String(status || "") === "closed" || (pessoas.length > 0 && pessoas.every((p) => p.situacao === "assinou"))
  };
}

function tabelaPadrao() {
  return require("./dados-servidor").tabela(COL);
}

/** Relê o envelope na Clicksign, grava o estado novo e devolve o que mudou (para avisos). */
async function atualizar(row, o) {
  o = o || {};
  const cs = row && row.clicksign;
  if (!cs || !cs.envelopeId) return null;
  const api = o.api || require("../api/_lib/clicksign");
  const T = o.tabela || tabelaPadrao();
  const r = await api.assinaturas(cs.envelopeId, cs.documentId);
  // 21/12/2026: documento cancelado pelo Integra: o envelope pode seguir "running" na Clicksign; vale o cancelamento.
  const status = cs.canceladoEm ? "canceled" : String((r && r.status) || cs.status || "");
  const assinados = (r && r.assinados) || [];
  const hoje = o.hoje || Cal.todayIsoSP();
  const est = estado(cs, assinados, status, hoje, (r && r.visualizados) || []);
  const antes = new Set((cs.assinados || []).map((x) => String(x.email || "").toLowerCase()));
  const eventos = [];
  est.pessoas.filter((p) => p.situacao === "assinou" && !antes.has(p.email)).forEach((p) => eventos.push({ tipo: "assinou", email: p.email, nome: p.nome, papel: p.papel }));
  if (est.vezTestemunhas && !cs.vezTestemunhas) eventos.push({ tipo: "vez_testemunhas", testemunhas: est.pessoas.filter((p) => ehTestemunha(p) && p.situacao === "aguardando") });
  const g1 = grupo1Assinou(est.pessoas);
  if (g1 && !cs.grupo1Em) eventos.push({ tipo: "grupo1" });
  if (est.concluido && !cs.concluidoEm) eventos.push({ tipo: "concluido" });
  if ((status === "refused" || status === "canceled") && cs.status !== status) eventos.push({ tipo: status === "refused" ? "recusado" : "cancelado" });
  const novo = Object.assign({}, cs, {
    status, assinados, etapaAtual: est.etapaAtual, vezTestemunhas: est.vezTestemunhas, atrasados: est.atrasados,
    pessoas: est.pessoas, atualizadoEm: new Date().toISOString()
  });
  if (g1 && !cs.grupo1Em) novo.grupo1Em = new Date().toISOString();
  if (est.concluido && !cs.concluidoEm) novo.concluidoEm = new Date().toISOString();
  // Z126: a etapa do fluxo pode dizer para não salvar o assinado na unidade (cs.salvarUnidade === false).
  if (est.concluido && !novo.siengeSalvoEm && o.salvarSienge !== false && cs.salvarUnidade !== false) {
    try {
      const s = await (o.salvarSienge || salvarAssinadoSienge)(row, novo, o);
      novo.siengeSalvoEm = new Date().toISOString(); novo.siengeArquivo = s && s.nome; delete novo.siengeErro;
    } catch (e) {
      novo.siengeErro = String((e && e.message) || e).slice(0, 200);
    }
  }
  // Z128: termo de alteração cadastral assinado → anexo no cliente e gravação no Sienge (uma vez só).
  if (est.concluido && novo.cadastro && !novo.cadastro.aplicadoEm) {
    try { novo.cadastro = Object.assign({}, novo.cadastro, await (o.concluirCadastro || require("../api/_lib/cliente-cadastro-fluxo").concluir)(row, novo, o)); }
    catch (e) { novo.cadastro = Object.assign({}, novo.cadastro, { erroAplicar: String((e && e.message) || e).slice(0, 200) }); }
  }
  await T.gravar(row.id, { clicksign: novo }, { merge: true });
  if (eventos.length && o.avisar !== false) {
    try { await (o.avisar || avisar)(row, novo, eventos, o); } catch (e) { /* aviso é extra: não derruba a leitura */ }
  }
  // 15/12/2026: assinado por todos → e-mail a quem enviou, com o PDF assinado em anexo (uma vez só).
  // Só no momento da conclusão (ou nova tentativa após erro): documentos antigos não recebem e-mail.
  const acabou = eventos.some((ev) => ev.tipo === "concluido") || !!cs.emailConcluidoErro;
  if (est.concluido && acabou && !novo.emailConcluidoEm && novo.porEmail && o.emailConcluido !== false) {
    try {
      await (o.emailConcluido || emailConcluido)(row, novo, o);
      novo.emailConcluidoEm = new Date().toISOString(); delete novo.emailConcluidoErro;
    } catch (e) {
      novo.emailConcluidoErro = String((e && e.message) || e).slice(0, 200);
    }
    try { await T.gravar(row.id, { clicksign: novo }, { merge: true }); } catch (e) { /* segue */ }
  }
  return { id: row.id, status, eventos, estado: est };
}

/** Push no celular (quando as chaves existem). O pop-up no Integra sai da própria linha (extra.clicksign). */
async function avisar(row, cs, eventos, o) {
  const push = o.push || require("./push");
  const nomeDoc = (row.tipoLabel || ({ reneg: "Confissão de dívida", cessao: "Cessão de direitos", vencimento: "Alteração de vencimento", aditamento: "Aditamento", distrato: "Distrato" })[row.tipo] || row.tipo || "Documento") + (row.cliente ? " · " + row.cliente : "");
  for (const ev of eventos) {
    if (ev.tipo === "assinou" && cs.porEmail) {
      // 14/12/2026 (Z92): cada assinatura nova avisa quem gerou o documento.
      await push.enviar(cs.porEmail, { titulo: "Assinou na Clicksign", corpo: (ev.nome || "Alguém") + " assinou" + (ev.papel ? " como " + ev.papel : "") + " · " + nomeDoc, url: "/", tag: "cs-" + cs.envelopeId + "-" + (ev.email || "") });
    } else if (ev.tipo === "vez_testemunhas") {
      for (const t of ev.testemunhas) {
        await push.enviar(t.email, { titulo: "Assinatura como testemunha", corpo: nomeDoc + ": chegou a sua vez de assinar. O link está no seu e-mail da Clicksign.", url: "/", tag: "cs-" + cs.envelopeId });
      }
    } else if (ev.tipo === "grupo1" && row.tipo === "distrato" && row.permuta && !row.permuta.movimentadoEm) {
      // 15/12/2026: distrato permuta: clientes e cônjuges assinaram → o ADMINISTRADOR PRINCIPAL já pode lançar a transferência.
      const adms = await (o.adminsAviso || adminsAviso)(o);
      for (const adm of adms) await push.enviar(adm, { titulo: "Distrato permuta: clientes assinaram", corpo: "Pode lançar a transferência de valores: " + nomeDoc, url: "/", tag: "cs-g1-" + cs.envelopeId });
    } else if ((ev.tipo === "concluido" || ev.tipo === "recusado") && cs.porEmail) {
      // 14/12/2026: no TCD da renegociação, o aviso já diz o próximo passo (lançar no Sienge, com o OK da pessoa).
      const reneg = ev.tipo === "concluido" && row.tipo === "reneg";
      await push.enviar(cs.porEmail, {
        titulo: reneg ? "TCD assinado por todos" : (ev.tipo === "concluido" ? "Documento assinado" : "Assinatura recusada"),
        corpo: reneg ? "Lance a renegociação no Sienge: " + nomeDoc + " (título " + (row.titulo || "") + ")" : nomeDoc,
        url: "/", tag: "cs-" + cs.envelopeId
      });
    }
  }
}

/** ADMINISTRADOR PRINCIPAL (sem nenhum ativo, todos os administradores). */
async function adminsAviso(o) {
  const VS = (o && o.vistoriaServidor) || require("./vistoria-servidor");
  return require("./integra-auth").emailsAvisoAdmin(await VS.usuarios());
}

function escHtml(v) {
  return String(v == null ? "" : v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

/* E-mail "assinado por todos" para quem enviou o documento, com o PDF assinado em anexo. */
async function emailConcluido(row, cs, o) {
  o = o || {};
  const GM = o.graphMail || require("./graph-mail");
  if (!GM.graphMailConfigured()) throw new Error("E-mail não configurado.");
  const nomeTipo = row.tipoLabel || ({ reneg: "Confissão de dívida", cessao: "Cessão de direitos", vencimento: "Alteração de vencimento", aditamento: "Aditamento", distrato: "Distrato" })[row.tipo] || row.tipo || "Documento";
  let anexo = null;
  let aviso = "";
  try {
    const url = await (o.linkAssinado || linkAssinado)(cs);
    if (!url) throw new Error("sem link");
    const resp = await (o.fetch || fetch)(url);
    if (!resp.ok) throw new Error("HTTP " + resp.status);
    const buf = Buffer.from(await resp.arrayBuffer());
    const base = (nomeTipo + " " + String(row.unidade || row.titulo || "").replace(/^Quadra-Lote:\s*/i, "") + " assinado").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
    anexo = { name: base + ".pdf", contentType: "application/pdf", contentBytes: buf.toString("base64") };
  } catch (e) {
    aviso = "<p style=\"color:#b45309\">A Clicksign ainda não liberou o PDF assinado para anexar. Baixe-o no Integra.</p>";
  }
  const linhas = [
    ["Documento", nomeTipo],
    ["Cliente", row.cliente],
    ["Título", row.titulo],
    ["Unidade", row.unidade],
    ["Concluído em", new Date(cs.concluidoEm || Date.now()).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })]
  ].filter((l) => l[1]);
  const pessoas = (cs.pessoas || []).map((p) => "<li>" + escHtml(p.nome || p.email) + (p.papel ? " (" + escHtml(p.papel) + ")" : "") + "</li>").join("");
  const proximo = row.tipo === "reneg" ? "<p><b>Próximo passo:</b> lance a renegociação no Sienge.</p>" : "";
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#0f172a">
    <p>Olá${cs.por ? ", " + escHtml(String(cs.por).split(" ")[0]) : ""}.</p>
    <p>O documento que você enviou pela Clicksign foi <b>assinado por todos</b>.${anexo ? " O PDF assinado segue em anexo." : ""}</p>
    <table style="border-collapse:collapse">${linhas.map((l) => `<tr><td style="padding:3px 12px 3px 0;color:#64748b">${escHtml(l[0])}</td><td style="padding:3px 0"><b>${escHtml(l[1])}</b></td></tr>`).join("")}</table>
    ${pessoas ? "<p style=\"margin-bottom:4px\">Assinaram:</p><ul style=\"margin-top:0\">" + pessoas + "</ul>" : ""}
    ${proximo}${aviso}
    <p><a href="https://integra-mouraleite.vercel.app">Abrir o Integra</a> › Relacionamento › Documentos em assinatura</p>
  </div>`;
  await GM.sendMail({
    to: cs.porEmail,
    subject: "Assinado por todos: " + nomeTipo + (row.cliente ? " · " + row.cliente : ""),
    html,
    attachments: anexo ? [anexo] : []
  });
}

/* Documento assinado da Clicksign para a unidade no Sienge, com a tag do modelo. */
async function salvarAssinadoSienge(row, cs, o) {
  o = o || {};
  const VS = o.vistoriaServidor || require("./vistoria-servidor");
  if (!row.centroId || !row.unidade) throw new Error("Documento sem empreendimento ou unidade para o Sienge.");
  const url = await (o.linkAssinado || linkAssinado)(cs);
  if (!url) throw new Error("A Clicksign ainda não liberou o arquivo assinado.");
  const f = o.fetch || fetch;
  const resp = await f(url);
  if (!resp.ok) throw new Error("Não foi possível baixar o arquivo assinado (" + resp.status + ").");
  const buf = await resp.arrayBuffer();
  const unitId = await VS.acharUnidade(row.centroId, row.unidade, o.fetchSienge);
  if (!unitId) throw new Error("Unidade \"" + row.unidade + "\" não encontrada no Sienge.");
  const d = new Date();
  const p2 = (n) => String(n).padStart(2, "0");
  const tag = String(cs.tagSienge || row.tipo || "DOCUMENTO").toUpperCase();
  const nome = (String(row.centroId) + " " + String(row.unidade).replace(/^Quadra-Lote:\s*/i, "").replace(/-/g, " ") + " - " + tag + " ASSINADO - " + p2(d.getDate()) + "-" + p2(d.getMonth() + 1) + "-" + d.getFullYear()).toUpperCase() + ".pdf";
  const form = new FormData();
  form.append("file", new Blob([buf], { type: "application/pdf" }), nome);
  const desc = d.getFullYear() + "." + p2(d.getMonth() + 1) + "." + p2(d.getDate()) + " - " + tag + " ASSINADO (CLICKSIGN)";
  await VS._sienge("/units/" + unitId + "/attachments?description=" + encodeURIComponent(desc), { method: "POST", body: form }, o.fetchSienge);
  return { nome, unitId };
}

async function linkAssinado(cs) {
  const api = require("../api/_lib/clicksign");
  return api.linkDocumento ? api.linkDocumento(cs.envelopeId, cs.documentId, "signed") : "";
}

async function atualizarPorEnvelope(envelopeId, o) {
  o = o || {};
  const T = o.tabela || tabelaPadrao();
  const id = String(envelopeId || "").replace(/[^A-Za-z0-9-]/g, "").slice(0, 60);
  if (!id) return [];
  let rows = await T.listar({ filtros: [["extra->clicksign->>envelopeId", "eq", id]] });
  // 15/12/2026: o aviso da Clicksign pode trazer só a chave do documento (document.key), não a do envelope.
  if (!rows.length) rows = await T.listar({ filtros: [["extra->clicksign->>documentId", "eq", id]] });
  const out = [];
  for (const row of rows) out.push(await atualizar(row, Object.assign({}, o, { tabela: T })));
  return out;
}

/** Rotina das 7h: relê os envelopes ainda abertos. */
async function atualizarAbertos(o) {
  o = o || {};
  const T = o.tabela || tabelaPadrao();
  const rows = await T.listar({ filtros: [["extra->clicksign->>envelopeId", "not.is", "null"]] });
  const abertos = rows.filter((r) => r.clicksign && (!FECHADO[String(r.clicksign.status || "")] || (r.clicksign.status === "closed" && !r.clicksign.siengeSalvoEm)));
  let lidos = 0, erros = 0;
  // 14/12/2026: a rotina de 10 em 10 min lê no máximo o.max envelopes, os mais antigos sem leitura primeiro, até o.ateMs.
  abertos.sort((a, b) => String((a.clicksign && a.clicksign.atualizadoEm) || "").localeCompare(String((b.clicksign && b.clicksign.atualizadoEm) || "")));
  if (o.max) abertos.splice(o.max);
  for (const row of abertos) {
    if (o.ateMs && Date.now() > o.ateMs) break;
    try { await atualizar(row, Object.assign({}, o, { tabela: T })); lidos++; } catch (e) { erros++; }
    if (o.pausa !== 0) await new Promise((r) => setTimeout(r, o.pausa || 250));
  }
  return { abertos: abertos.length, lidos, erros };
}

module.exports = { grupo1Assinou, estado, atualizar, atualizarPorEnvelope, atualizarAbertos, salvarAssinadoSienge, emailConcluido, diasUteisEntre, COL };
