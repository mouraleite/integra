/* Confirmações de entrega e de leitura dos e-mails da Central.
   Os e-mails saem pedindo confirmação (isDeliveryReceiptRequested / isReadReceiptRequested). As respostas chegam
   como e-mails na própria caixa de envio ("Entregue:", "Lida:", "Retransmitido:", "Não lida:", "Não é possível
   entregar:" ou em inglês). Esta rota lê a caixa de entrada de cada caixa liberada (GRAPH_MAILBOX e
   GRAPH_MAILBOXES_EXTRAS), casa cada confirmação com o envio (mesma caixa, mesmo assunto, mesmo destinatário,
   enviado antes) e grava no registro do envio. Só grava a primeira de cada tipo.
   Precisa da permissão "Application Mail.Read" no escopo das caixas (Exchange, RBAC para aplicativos).
   POST { dias } (padrão 30, máximo 60). Rota com login (está em ROTAS_COM_LOGIN do gateway). */
/* 03/12/2026: também captura a RESPOSTA do cliente ("Re: <assunto do envio>", vinda do e-mail para onde mandamos):
   guarda no envio (respostaEm, respostaTexto, respostas) e grava uma ocorrência Receptivo na ficha do cliente,
   com retorno no dia para o operador da carteira. A rotina automática (/api/central-email-respostas, cron da
   Vercel a cada 30 min, protegida pelo CRON_SECRET) faz a mesma leitura sem ninguém abrir a Central. */
const crypto = require("crypto");
const { graphMailConfigured, caixasPermitidas, listarMensagens, lerTextoMensagem } = require("../../lib/graph-mail");
const { gravarCampos, enviosDoPeriodo } = require("./central-email-enviar");
const { supabaseAdmin } = require("../../lib/supabase-admin");

// "Re:", "RES:", "Resposta:", "AW:"... (pode vir repetido: "RES: Re: ...").
const RESPOSTA = /^\s*(re|res|resp|resposta|aw|sv|antw)\s*:\s*/i;

function tirarPrefixos(assunto) {
  let s = String(assunto || "");
  let achou = false;
  while (RESPOSTA.test(s)) { s = s.replace(RESPOSTA, ""); achou = true; }
  return achou ? s : null;
}

// Só o que o cliente escreveu: corta assinatura de celular e o e-mail citado (quando o uniqueBody não veio limpo).
function limparResposta(texto) {
  let s = String(texto || "").replace(/\r/g, "");
  const cortes = [/\n\s*(De|From)\s*:\s*.+\n/i, /\n-{2,}\s*Mensagem original/i, /\n-{2,}\s*Original Message/i, /\nEm .{6,80} escreveu:/i,
    /\nOn .{6,80} wrote:/i, /\n_{8,}/, /Obter o Outlook para (iOS|Android)/i, /Get Outlook for (iOS|Android)/i,
    /Enviado do meu (iPhone|Android|celular|smartphone)/i, /Sent from my (iPhone|Android)/i];
  cortes.forEach((re) => { const m = re.exec(s); if (m) s = s.slice(0, m.index); });
  return s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 1500);
}

function hojeIso() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/** Grava a resposta no envio e a ocorrência Receptivo na ficha (uma por mensagem: id fixo, não duplica). */
async function registrarResposta(envio, m, caixa) {
  const msgId = String(m.id || "");
  const ja = Array.isArray(envio.respostasIds) ? envio.respostasIds : [];
  const chave = crypto.createHash("sha1").update(msgId).digest("hex").slice(0, 16);
  if (ja.indexOf(chave) >= 0) return false;
  let texto = "";
  try { texto = await lerTextoMensagem(caixa, msgId); } catch (e) { texto = String(m.bodyPreview || ""); }
  texto = limparResposta(texto) || limparResposta(m.bodyPreview) || "(resposta sem texto)";
  const recebida = String(m.receivedDateTime || new Date().toISOString());
  const de = String((m.from && m.from.emailAddress && m.from.emailAddress.address) || "").toLowerCase();

  // Operador da carteira: o mesmo que recebeu o retorno da ocorrência do envio.
  let operador = "";
  try {
    const r = await supabaseAdmin().from("customer_notes").select("extra").eq("id", "central-email-" + envio.id).maybeSingle();
    operador = String((r && r.data && r.data.extra && r.data.extra.operadorRetorno) || "");
  } catch (e) {}

  const linha = {
    id: "central-email-resp-" + chave,
    customer_id: String(envio.customerId || ""),
    date: recebida,
    author: "Cliente (resposta por e-mail)",
    text: ("RESPOSTA DO CLIENTE POR E-MAIL (" + de + ") AO E-MAIL \"" + String(envio.assunto || "") + "\": " + texto).slice(0, 1800),
    canal: "E-mail",
    iniciativa: "Receptivo",
    reminder: "",
    promise_status: "Pendente",
    promise_date: hojeIso(),
    sale_id: String(envio.titulo || ""),
    receivable_bill_id: String(envio.titulo || ""),
    pinned: false,
    origem: "central-email-resposta",
    updated_at: recebida,
    extra: Object.assign({ centralEmailEnvioId: envio.id, respostaDe: de }, operador ? { operadorRetorno: operador } : {})
  };
  if (linha.customer_id) {
    const r = await supabaseAdmin().from("customer_notes").upsert(linha, { onConflict: "id", ignoreDuplicates: true });
    if (r && r.error) throw new Error("Banco não gravou a resposta: " + r.error.message);
  }
  const campos = {
    respostasIds: ja.concat([chave]).slice(-30),
    respostas: (Number(envio.respostas) || 0) + 1,
    respostaUltimaEm: recebida,
    respostaTexto: texto.slice(0, 1500),
    respostaDe: de
  };
  if (!envio.respostaEm) campos.respostaEm = recebida;
  return campos;
}

// Rotina automática (cron da Vercel): Authorization: Bearer CRON_SECRET.
function cronAutorizado(req) {
  const segredo = process.env.CRON_SECRET || process.env.WARMUP_SECRET || "";
  if (!segredo) return false;
  return String((req.headers && req.headers.authorization) || "") === "Bearer " + segredo;
}

const TIPOS = [
  { tipo: "leitura", re: /^\s*(lida|lido|read)\s*:\s*/i },
  { tipo: "nao_lida", re: /^\s*(n[ãa]o lida|n[ãa]o lido|not read)\s*:\s*/i },
  { tipo: "entregue", re: /^\s*(entregue|delivered)\s*:\s*/i },
  { tipo: "retransmitido", re: /^\s*(retransmitid[oa]|relayed)\s*:\s*/i },
  { tipo: "nao_entregue", re: /^\s*(n[ãa]o [ée] poss[íi]vel entregar|undeliverable|falha na entrega|mensagem n[ãa]o entregue|n[ãa]o entregue)\s*:\s*/i }
];

function responder(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

function norm(s) {
  return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

function diaIso(d) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

function classificar(assunto) {
  for (const t of TIPOS) {
    if (t.re.test(assunto)) return { tipo: t.tipo, original: String(assunto).replace(t.re, "") };
  }
  return null;
}

// "em" pode vir em ISO (Firestore) ou em milissegundos (Supabase, mapa "ms").
function ms(v) {
  return typeof v === "number" ? v : Date.parse(v) || 0;
}

// Campo que cada tipo de confirmação grava (só a primeira de cada tipo).
const CAMPO = { leitura: "leituraConfirmadaEm", nao_lida: "naoLidaEm", entregue: "entregaEm", retransmitido: "entregaEm", nao_entregue: "naoEntregueEm" };

function emails(texto) {
  return String(texto || "").toLowerCase().split(/[\s,;]+/).filter((e) => e.indexOf("@") > 0);
}

// 24/12/2026: a rotina levava 48 a 52 s (o limite da Vercel é 60 s) por consultar, uma a uma, a WeSend e o WhatsApp
// de cada envio ainda sem abertura/leitura. Agora tudo para aos 45 s e continua na rodada seguinte (a cada 30 min).
// Tudo aqui é refeito sem perda: cada rodada relê a caixa e só grava o que ainda não estava gravado.
const PRAZO_MS = 45000;
/** Começa a lista num ponto que muda a cada meia hora, para quem ficou de fora de uma rodada entrar na próxima. */
function emRodizio(lista) {
  if (lista.length < 2) return lista;
  const ini = (Math.floor(Date.now() / 1800000) * 37) % lista.length;
  return lista.slice(ini).concat(lista.slice(0, ini));
}

module.exports = async function handler(req, res) {
  // 26/12/2026: a rotina passou para o servidor de 5 min (api/rotinas-telas.js?rotina=central-email), que entrega
  // aqui req.prazoCentralEmailMs (4 min): a conferência inteira cabe numa rodada, sem parar aos 45 s.
  const prazoMs = Number(req.prazoCentralEmailMs) > 0 ? Number(req.prazoCentralEmailMs) : PRAZO_MS;
  const fimPrazo = Date.now() + prazoMs;
  const pelaRotina = !!req.prazoCentralEmailMs || /^\/api\/central-email-respostas/.test(String(req.url || ""));
  if (pelaRotina) {
    if (!cronAutorizado(req)) return responder(res, 401, { error: "Rotina não autorizada." });
  } else if (String(req.method || "").toUpperCase() !== "POST") {
    return responder(res, 405, { error: "Use POST." });
  }
  // Sem o Microsoft 365 configurado, a WeSend continua sendo conferida (ela não depende do Graph).
  const comGraph = graphMailConfigured();
  let dias = pelaRotina ? 15 : 30;
  if (!pelaRotina) {
    try {
      const partes = [];
      for await (const c of req) partes.push(c);
      const corpo = JSON.parse(Buffer.concat(partes).toString("utf8") || "{}");
      if (Number(corpo.dias) > 0) dias = Math.min(60, Math.round(Number(corpo.dias)));
    } catch (e) {}
  }

  const agora = new Date();
  const inicio = new Date(agora.getTime() - dias * 86400000);
  let envios;
  try {
    envios = (await enviosDoPeriodo(diaIso(inicio), diaIso(agora), 5000)).filter((x) => x.status === "enviado" && x.assunto);
  } catch (e) {
    return responder(res, 502, { error: String((e && e.message) || e) });
  }

  // 02/12/2026: os boletos da remessa avulsa também pedem confirmação; entram na mesma conferência.
  const ra = require("./remessa-avulsa-email");
  try {
    const dosBoletos = (await ra.listarEnvios())
      .filter((x) => x.status === "enviado" && x.assunto && ms(x.em) >= inicio.getTime())
      .map((x) => Object.assign(x, { _ra: true, caixa: String(x.caixa || x.de || process.env.GRAPH_MAILBOX || "").toLowerCase() }));
    envios = envios.concat(dosBoletos);
  } catch (e) {
    console.warn("[central-email-confirmacoes] remessa avulsa: " + String((e && e.message) || e).slice(0, 160));
  }
  // 08/12/2026: e-mails da troca de compromissário para as prefeituras (financeiro@) também.
  const cp = require("./compromissario-prefeitura-email");
  try {
    const dasPrefeituras = (await cp.listarEnvios())
      .filter((x) => x.status === "enviado" && x.assunto && ms(x.em) >= inicio.getTime())
      .map((x) => Object.assign(x, { _ra: true, _cp: true, caixa: String(x.caixa || x.de || process.env.GRAPH_MAILBOX || "").toLowerCase() }));
    envios = envios.concat(dasPrefeituras);
  } catch (e) {
    console.warn("[central-email-confirmacoes] prefeituras: " + String((e && e.message) || e).slice(0, 160));
  }

  const resumo = { leitura: 0, nao_lida: 0, entregue: 0, retransmitido: 0, nao_entregue: 0, resposta: 0, semPar: 0 };
  const erros = [];
  if (!comGraph) erros.push("O e-mail do Microsoft 365 não está configurado na Vercel: só a WeSend foi conferida.");
  for (const caixa of (comGraph ? caixasPermitidas() : [])) {
    let msgs = [];
    try {
      msgs = await listarMensagens(caixa, inicio.toISOString(), 1500);
    } catch (e) {
      erros.push(String((e && e.message) || e).slice(0, 240));
      continue;
    }
    const daCaixa = envios.filter((x) => String(x.caixa || "").toLowerCase() === caixa);
    // Da mais antiga para a mais nova: com e-mails iguais (mesmo assunto e destinatário), cada confirmação vai para um
    // envio que ainda não tem aquele tipo, em vez de cair sempre no mesmo e ser descartada.
    msgs.sort((a, b) => ms(a && a.receivedDateTime) - ms(b && b.receivedDateTime));
    for (const m of msgs) {
      if (Date.now() > fimPrazo) { resumo.parouNoPrazo = true; break; }
      // Resposta do cliente ("Re: <assunto do envio>") vinda de um dos e-mails para onde mandamos.
      const original = tirarPrefixos(m && m.subject);
      // 23/12/2026: resposta de parceiro ao relatório "[Integra Parceiros #...]" → pop-up do administrador principal.
      const doParceiro = original != null ? require("./parceiro-respostas").rotuloDoAssunto(original) : null;
      if (doParceiro) {
        try {
          const r = await require("./parceiro-respostas").registrar(m, caixa, doParceiro, async () => {
            let t = "";
            try { t = await lerTextoMensagem(caixa, String(m.id || "")); } catch (e) { t = String(m.bodyPreview || ""); }
            return limparResposta(t) || limparResposta(m.bodyPreview) || "(resposta sem texto)";
          });
          if (r.novo) resumo.parceiro = (resumo.parceiro || 0) + 1;
        } catch (e) { erros.push("parceiro: " + String((e && e.message) || e).slice(0, 200)); }
        continue;
      }
      if (original != null) {
        const de = String((m.from && m.from.emailAddress && m.from.emailAddress.address) || "").toLowerCase();
        const recebidaR = String(m.receivedDateTime || "");
        const doCliente = daCaixa.filter((x) => !x._ra && norm(x.assunto) === norm(original) && ms(x.em) <= ms(recebidaR)
          && emails(x.para + "," + (x.cc || "")).indexOf(de) >= 0);
        if (doCliente.length) {
          doCliente.sort((a, b) => ms(b.em) - ms(a.em));
          const alvo = doCliente[0];
          try {
            const campos = await registrarResposta(alvo, m, caixa);
            if (campos) {
              await gravarCampos("central_email_envios/" + alvo.id, campos);
              Object.assign(alvo, campos);
              resumo.resposta++;
            }
          } catch (e) {
            erros.push(String((e && e.message) || e).slice(0, 240));
          }
        }
        continue;
      }
      const c = classificar(m && m.subject);
      if (!c) continue;
      const recebida = String(m.receivedDateTime || "");
      const remetente = String((m.from && m.from.emailAddress && m.from.emailAddress.address) || "").toLowerCase();
      const corpo = String(m.bodyPreview || "").toLowerCase();
      let candidatos = daCaixa.filter((x) => norm(x.assunto) === norm(c.original) && ms(x.em) <= ms(recebida));
      if (c.tipo === "leitura" || c.tipo === "nao_lida") {
        const comLeitor = candidatos.filter((x) => emails(x.para + "," + (x.cc || "")).indexOf(remetente) >= 0);
        if (comLeitor.length) candidatos = comLeitor;
      } else {
        const noCorpo = candidatos.filter((x) => emails(x.para).some((e) => corpo.indexOf(e) >= 0));
        if (noCorpo.length) candidatos = noCorpo;
      }
      if (!candidatos.length) { resumo.semPar++; continue; }
      const livres = candidatos.filter((x) => !x[CAMPO[c.tipo]]);
      if (livres.length) candidatos = livres;
      candidatos.sort((a, b) => ms(b.em) - ms(a.em));
      const alvo = candidatos[0];
      const campos = {};
      if (c.tipo === "leitura" && !alvo.leituraConfirmadaEm) campos.leituraConfirmadaEm = recebida;
      if (c.tipo === "nao_lida" && !alvo.naoLidaEm) campos.naoLidaEm = recebida;
      if ((c.tipo === "entregue" || c.tipo === "retransmitido") && !alvo.entregaEm) {
        campos.entregaEm = recebida;
        campos.entregaTipo = c.tipo;
      }
      if (c.tipo === "nao_entregue" && !alvo.naoEntregueEm) {
        campos.naoEntregueEm = recebida;
        campos.naoEntregueMotivo = String(m.bodyPreview || "").replace(/[\w.+-]+@[\w.-]+/g, "<e-mail>").replace(/\s+/g, " ").slice(0, 300);
      }
      if (!Object.keys(campos).length) continue;
      if (alvo._cp) await cp.gravarCamposEnvio(alvo.id, campos);
      else if (alvo._ra) await ra.gravarCamposEnvio(alvo.id, campos);
      else await gravarCampos("central_email_envios/" + alvo.id, campos);
      Object.assign(alvo, campos);
      resumo[c.tipo]++;
    }
  }

  // WeSend: entrega, abertura e devolução vêm da própria CTD (com carimbo do tempo), pelo id do envio.
  // Só os que ainda não têm situação final (aberto ou não entregue) e no máximo 150 por rodada.
  // 24/12/2026: com o aviso automático da WeSend chegando (api/_lib/wesend-webhook.js, último há menos de 24 h), a
  // consulta dos e-mails WeSend vira rede de segurança: só nas rodadas das 7h e das 19h. Se o aviso parar, volta a
  // consultar a cada 30 min sozinha.
  let consultarWesend = true;
  try {
    const u = await supabaseAdmin().from("configuracoes").select("valor").eq("chave", "wesend/webhook_ultimo").maybeSingle();
    const em = Date.parse((u && u.data && u.data.valor && u.data.valor.em) || "");
    const horaSP = Number(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false })) % 24;
    const minuto = new Date().getUTCMinutes();
    if (em && Date.now() - em < 86400000 && !((horaSP === 7 || horaSP === 19) && minuto < 30)) consultarWesend = false;
  } catch (e) {}
  if (!consultarWesend) resumo.wesendPeloAviso = true;
  const daWesend = !consultarWesend ? [] : emRodizio(envios.filter((x) => !x._ra && x.canal === "wesend" && !x.primeiraAbertura && !x.naoEntregueEm)).slice(0, 150);
  // Deixa 15 s para o WhatsApp quando há WhatsApp a conferir (senão a WeSend usaria o prazo todo).
  const temWhats = envios.some((x) => !x._ra && x.whats && x.whats.emitidoEm && !x.whats.lidoEm && x.whats.status === "enviado");
  const fimWesend = fimPrazo - (temWhats ? Math.round(prazoMs / 3) : 0);
  if (daWesend.length) {
    const wesend = require("../../lib/wesend");
    resumo.wesend = 0;
    for (const x of daWesend) {
      if (Date.now() > fimWesend) { resumo.parouNoPrazo = true; break; }
      try {
        const s = wesend.resumirEventos(await wesend.situacao(x.id, x.ultimoLogId || 0));
        const campos = {};
        if (s.wesendEmailId && !x.wesendEmailId) campos.wesendEmailId = s.wesendEmailId;
        if (s.ultimoLogId && s.ultimoLogId > (Number(x.ultimoLogId) || 0)) campos.ultimoLogId = s.ultimoLogId;
        if (s.entregaEm && !x.entregaEm) { campos.entregaEm = s.entregaEm; campos.entregaTipo = "entregue"; }
        if (s.primeiraAbertura && !x.primeiraAbertura) campos.primeiraAbertura = s.primeiraAbertura;
        if (s.naoEntregueEm && !x.naoEntregueEm) { campos.naoEntregueEm = s.naoEntregueEm; campos.naoEntregueMotivo = s.motivo; }
        if (s.erro && !x.wesendErro) campos.wesendErro = s.erro;
        if (s.eventos.length) campos.carimbos = (Array.isArray(x.carimbos) ? x.carimbos : []).concat(s.eventos).slice(-40);
        if (Object.keys(campos).length) {
          await gravarCampos("central_email_envios/" + x.id, campos);
          resumo.wesend++;
          if (campos.entregaEm) resumo.entregue++;
          if (campos.naoEntregueEm) resumo.nao_entregue++;
        }
      } catch (e) {
        erros.push("WeSend: " + String((e && e.message) || e).slice(0, 200));
        if (/401|login|configurada/i.test(String(e && e.message))) break;
      }
    }
  }
  // WeSend WhatsApp (NEX): enviado, entregue e lido, cada um com o carimbo do tempo (zip guardado no Storage, não no registro).
  // Só os que ainda não foram lidos nem deram erro; no máximo 100 por rodada (a CTD limita as consultas: 429 com Retry-After).
  const daWhats = emRodizio(envios.filter((x) => !x._ra && x.whats && x.whats.emitidoEm && !x.whats.lidoEm && x.whats.status === "enviado")).slice(0, 100);
  if (daWhats.length) {
    const ww = require("../../lib/wesend-whats");
    const { supabaseAdmin } = require("../../lib/supabase-admin");
    resumo.whatsapp = 0;
    for (const x of daWhats) {
      if (Date.now() > fimPrazo) { resumo.parouNoPrazo = true; break; }
      try {
        const w = Object.assign({}, x.whats);
        const s = ww.resumir(await ww.eventos(w.id || (x.id + "_wa"), w.ultimoLogId || 0));
        if (!s.eventos.length) continue;
        for (const c of s.carimbos) {
          const caminho = "wesend-carimbos/" + String(x.id).replace(/[^\w-]/g, "_") + "/" + c.id + "-" + c.tipo + ".zip";
          const up = await supabaseAdmin().storage.from("arquivos").upload(caminho, Buffer.from(c.base64, "base64"), { contentType: "application/zip", upsert: true });
          if (up && up.error) erros.push("Carimbo do WhatsApp: " + up.error.message);
        }
        w.ultimoLogId = Math.max(Number(w.ultimoLogId) || 0, s.ultimoLogId);
        if (s.enviadoEm && !w.enviadoEm) w.enviadoEm = s.enviadoEm;
        if (s.entregueEm && !w.entregueEm) w.entregueEm = s.entregueEm;
        if (s.lidoEm && !w.lidoEm) w.lidoEm = s.lidoEm;
        if (s.erro && !w.erro) { w.erro = s.erro; w.status = "erro"; }
        w.selos = (Number(w.selos) || 0) + s.carimbos.length;
        w.eventos = (Array.isArray(w.eventos) ? w.eventos : []).concat(s.eventos).slice(-20);
        await gravarCampos("central_email_envios/" + x.id, { whats: w });
        resumo.whatsapp++;
      } catch (e) {
        erros.push("WhatsApp WeSend: " + String((e && e.message) || e).slice(0, 200));
        if (/401|login|configurada/i.test(String(e && e.message))) break;
      }
    }
  }
  resumo.ms = Date.now() - (fimPrazo - prazoMs);
  return responder(res, 200, { ok: !erros.length, dias, resumo, erros });
};
