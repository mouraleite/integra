/* Saúde das rotinas (16/12/2026).
   Cada cron da Vercel (vercel.json) que passa pelo gateway grava em configuracoes "rotinas/<caminho>":
     { inicio, fim, ms, status, erro, ultimaOk }
   - inicio é gravado antes de a rotina rodar; fim, ao responder. Início sem fim depois de 70 s = estourou o tempo
     (a Vercel derruba a função aos 60 s e nada mais é gravado).
   - avaliar() cruza com os horários do vercel.json: rotina sem execução desde o último horário previsto (+15 min) = atrasada.
   - alertar() (chamado pela aviso-pdf-rotina, a cada 10 min) manda um push ao ADMINISTRADOR PRINCIPAL com o que
     passou a dar problema, uma vez por rotina e situação por dia. */
"use strict";

const PREFIXO = "rotinas/";
const CHAVE_ALERTAS = "rotinas_alertas";
const CHAVE_SILENCIO = "rotinas_silencio";
const CHAVE_VIGIA = "rotinas_vigia";
const CHAVE_ESTREIA = "rotinas_estreia";
const HIST_MAX = 5;
// 23/12/2026: a aviso-pdf-rotina manda os alertas; se ela parar, outra rotina (caixa-recebimentos, a cada 10 min) avisa.
const VIGIA_MS = 40 * 60000;
const LIMITE_MS = 70000;
// Rotinas com tempo máximo maior que 60 s (maxDuration da função própria).
const LIMITE_ROTINA = { "diagnostico-semanal": 310000, "sprint-servidor": 310000, "rotinas-telas?rotina=caixa": 310000, "rotinas-telas?rotina=pagamento": 310000, "rotinas-telas?rotina=central-email": 310000 };
const TOLERANCIA_MS = 15 * 60000;

const NOMES = {
  "financiamento-potencial-rotina": "Financiamento: potencial",
  "morning-warmup": "Rotina da manhã (cobrança do dia e risco de cancelamento)",
  "morning-warmup?etapa=cfin": "Rotina da manhã: controle financeiro",
  "estoque-batimento": "Batimento do estoque",
  "estoque-batimento?retomar=1": "Batimento do estoque (retomada)",
  "comercial-batimento": "Batimento comercial",
  "marketing-budget-celular": "Marketing: budget do celular",
  "central-email-respostas": "Central de comunicados: respostas",
  "cliente-agenda-rotina": "Área do cliente: lembretes",
  "caixa-recebimentos-rotina": "Caixa recebimentos@",
  "dommus-rotina": "Dommus",
  "conecta-monitor-rotina": "Dommus Conecta: monitor",
  "remessa-avulsa-auto": "Remessa avulsa automática",
  "vistoria-ciclo": "Vistoria: ciclo",
  "checklist-estoque-rotina": "Checklist do estoque",
  "cv-estoque-rotina": "CV: estoque e reservas",
  "parceiro?acao=rel-rotina": "Parceiros: relatórios",
  "diagnostico-semanal": "Diagnóstico semanal da cobrança",
  "sprint-servidor": "Sprint diário montado no servidor",
  "clicksign-rotina": "Clicksign: acompanhamento",
  "painel-pagamentos-rotina": "Painel semanal de pagamentos",
  "repasse-estimativa-rotina": "Estimativa de repasse",
  "carteira-rotina": "Carteira de recebíveis",
  "carteira-rotina?seg=1": "Carteira de recebíveis (parte 2)",
  "compras-dashboard-rotina": "Compras: painel",
  "compras-dashboard-rotina?seg=1": "Compras: painel (parte 2)",
  "compras-dashboard-rotina?seg=2": "Compras: painel (parte 3)",
  "solicitacoes-app-rotina": "Solicitações do app",
  "aviso-pdf-rotina": "Avisos com PDF e esta checagem",
  "rotinas-telas?rotina=caixa": "Fluxo de caixa diário (fotos das empresas, 7h/11h/15h)",
  "rotinas-telas?rotina=pagamento": "Gerar pagamento: pré-conferência das 7h",
  "rotinas-telas?rotina=central-email": "Central de comunicados: respostas"
};

/* 24/12/2026: rotinas que não estão no vercel.json: a rotina da manhã (morning-warmup, 7h) as dispara todo dia com a
   senha interna. Sem isto, um estouro delas (a caução e a sincronização de clientes passavam de 60 s) não aparecia aqui. */
const INTERNAS = {
  "sync-customers": { nome: "Sincronização de clientes do Sienge", horario: "0 10 * * *" },
  "sync-creditors": { nome: "Sincronização de credores do Sienge", horario: "0 10 * * *" },
  "caucao-batimento": { nome: "Batimento da caução", horario: "0 10 * * 1-5" },
  "distrato-followup": { nome: "Acompanhamento de distratos", horario: "0 10 * * *" },
  "valor-receber": { nome: "Valor a receber", horario: "0 10 * * *" },
  "titulos-incompletos-batimento": { nome: "Títulos incompletos", horario: "0 10 * * *" },
  "reembolso-batimento": { nome: "Batimento de reembolsos", horario: "0 10 * * *" },
  "antecipacoes-batimento": { nome: "Batimento de antecipações", horario: "0 10 * * *" },
  "remessa-avulsa-batimento": { nome: "Batimento da remessa avulsa", horario: "0 10 * * *" },
  "relatorio-inicio-semanal": { nome: "Relatório de início da semana", horario: "0 10 * * *" },
  "cartao-lembrete-semanal": { nome: "Cartão: lembrete semanal", horario: "0 10 * * *" }
};
Object.keys(INTERNAS).forEach((k) => { if (!NOMES[k]) NOMES[k] = INTERNAS[k].nome + " (disparada pela rotina da manhã)"; });

/** "/api/x?a=1" ou nome + busca → "x?a=1" (sem o path= do rewrite). */
function chaveDe(nome, busca) {
  const q = String(busca || "").replace(/^\?/, "").split("&").filter((p) => p && !/^path=/.test(p)).join("&");
  return String(nome || "") + (q ? "?" + q : "");
}

/** Pedido feito pelo agendador da Vercel, com o CRON_SECRET certo. */
function ehCron(req) {
  const h = (req && req.headers) || {};
  const ua = String(h["user-agent"] || "");
  const seg = process.env.CRON_SECRET;
  return /vercel-cron/i.test(ua) && !!seg && String(h.authorization || "") === "Bearer " + seg;
}

/** Roda a rotina gravando início e fim. O fim é gravado antes de a resposta sair: depois do res.end a Vercel pode congelar a função. */
async function rodarComRegistro(chave, fn, req, res, opcoes) {
  // 24/12/2026: acima do limite da função a Vercel já cortou a resposta; o fim que chega depois não é sucesso.
  const limiteMs = Number(opcoes && opcoes.limiteMs) || 0;
  const t0 = Date.now();
  try { await registrarInicio(chave); } catch (e) { console.warn("[rotinas] início " + chave + ": " + e.message); }
  const fimOriginal = res.end;
  let registrado = false;
  const registrar = (erro) => {
    if (registrado) return Promise.resolve();
    registrado = true;
    const ms = Date.now() - t0;
    const cortada = limiteMs && ms >= limiteMs;
    return registrarFim(chave, {
      status: cortada ? 504 : (res.statusCode || 200), ms,
      erro: cortada ? "Passou do limite de " + Math.round(limiteMs / 1000) + " s da Vercel (rodada cortada)" : erro
    }).catch((e) => console.warn("[rotinas] fim " + chave + ": " + e.message));
  };
  res.end = function (...a) { registrar(res.statusCode >= 400 ? "HTTP " + res.statusCode : null).then(() => fimOriginal.apply(res, a)); return res; };
  try { return await fn(req, res); }
  catch (e) { res.statusCode = 500; await registrar(String((e && e.message) || e)); throw e; }
}

function db(o) { return (o && o.db) || require("./supabase-admin").supabaseAdmin(); }
async function ler(D, chave) {
  const r = await D.from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  return (r.data && r.data.valor) || null;
}
async function gravar(D, chave, valor) {
  const r = await D.from("configuracoes").upsert({ chave, valor, atualizado_em: new Date().toISOString(), atualizado_por: "rotinas" }, { onConflict: "chave" });
  if (r.error) throw new Error(r.error.message);
}

async function registrarInicio(chave, o) {
  const D = db(o);
  const ant = (await ler(D, PREFIXO + chave)) || {};
  await gravar(D, PREFIXO + chave, Object.assign({}, ant, { inicio: new Date().toISOString() }));
}
async function registrarFim(chave, r, o) {
  const D = db(o);
  const ant = (await ler(D, PREFIXO + chave)) || {};
  const agora = new Date().toISOString(), status = Number(r && r.status) || 0;
  const ok = status > 0 && status < 400;
  await gravar(D, PREFIXO + chave, Object.assign({}, ant, {
    fim: agora, ms: r && r.ms != null ? r.ms : null, status, erro: ok ? null : String((r && r.erro) || "").slice(0, 200) || null,
    ultimaOk: ok ? agora : ant.ultimaOk || null,
    // 23/12/2026: últimas execuções (mais nova primeiro) para a tela.
    hist: [{ inicio: ant.inicio || null, fim: agora, ms: r && r.ms != null ? r.ms : null, status }].concat(Array.isArray(ant.hist) ? ant.hist : []).slice(0, HIST_MAX)
  }));
}

/* ---- Horários do cron (5 campos, UTC) ---- */
function casaCampo(campo, v, min, max) {
  return String(campo).split(",").some((parte) => {
    const [faixa, passoTxt] = parte.split("/");
    const passo = passoTxt ? Number(passoTxt) : 1;
    let a = min, b = max;
    if (faixa !== "*") { const [x, y] = faixa.split("-").map(Number); a = x; b = y != null && !Number.isNaN(y) ? y : (passoTxt ? max : x); }
    return v >= a && v <= b && (v - a) % passo === 0;
  });
}
function casa(expr, d) {
  const [mi, h, dm, me, ds] = String(expr).trim().split(/\s+/);
  return casaCampo(mi, d.getUTCMinutes(), 0, 59) && casaCampo(h, d.getUTCHours(), 0, 23) && casaCampo(dm, d.getUTCDate(), 1, 31)
    && casaCampo(me, d.getUTCMonth() + 1, 1, 12) && casaCampo(ds, d.getUTCDay(), 0, 6);
}
/** Último horário previsto até "agora" (busca até 8 dias para trás). */
function anterior(expr, agora) {
  const t = new Date(agora); t.setUTCSeconds(0, 0);
  for (let i = 0; i < 8 * 1440; i++) { if (casa(expr, t)) return new Date(t); t.setUTCMinutes(t.getUTCMinutes() - 1); }
  return null;
}
function proximo(expr, agora) {
  const t = new Date(agora); t.setUTCSeconds(0, 0); t.setUTCMinutes(t.getUTCMinutes() + 1);
  for (let i = 0; i < 8 * 1440; i++) { if (casa(expr, t)) return new Date(t); t.setUTCMinutes(t.getUTCMinutes() + 1); }
  return null;
}

function crons() {
  let c = [];
  try { c = require("../vercel.json").crons || []; } catch (e) { c = []; }
  const por = new Map();
  c.forEach((x) => {
    const p = String(x.path || "").replace(/^\/api\//, "");
    const [nome, q] = p.split("?");
    const k = chaveDe(nome, q ? "?" + q : "");
    if (!por.has(k)) por.set(k, []);
    por.get(k).push(x.schedule);
  });
  Object.keys(INTERNAS).forEach((k) => { if (!por.has(k)) por.set(k, [INTERNAS[k].horario]); });
  return por;
}

/** Situação de cada rotina: ok, rodando, estourou, erro, atrasada, aguardando. */
function avaliarLista(registros, agora, porCron, estreia) {
  const now = new Date(agora || Date.now());
  const tempos = Object.values(registros).map((r) => Date.parse(r && r.inicio || "")).filter(Number.isFinite);
  const desde = tempos.length ? Math.min(...tempos) : now.getTime();
  const lista = [];
  for (const [chave, horarios] of (porCron || crons())) {
    const r = registros[chave] || null;
    const prev = horarios.map((h) => anterior(h, now)).filter(Boolean).sort((a, b) => b - a)[0] || null;
    const prox = horarios.map((h) => proximo(h, now)).filter(Boolean).sort((a, b) => a - b)[0] || null;
    // Horário de referência: o último previsto que já passou da tolerância (a rotina já devia ter começado).
    const ref = horarios.map((h) => anterior(h, new Date(now.getTime() - TOLERANCIA_MS))).filter(Boolean).sort((a, b) => b - a)[0] || null;
    const ini = Date.parse(r && r.inicio || ""), fim = Date.parse(r && r.fim || "");
    let estado = "ok", motivo = "";
    if (!r || !Number.isFinite(ini)) {
      // As disparadas pela rotina da manhã só passam a contar depois do 1º registro (sem alarme falso na estreia).
      // 29/12/2026: rotina nova no vercel.json só conta a partir de quando apareceu (estreia), não do 1º registro geral.
      const visto = Date.parse((estreia && estreia[chave]) || "");
      const base = Number.isFinite(visto) ? Math.max(desde, visto) : desde;
      if (ref && ref.getTime() > base && !INTERNAS[chave]) { estado = "atrasada"; motivo = "Não rodou no horário previsto."; }
      else { estado = "aguardando"; motivo = "Ainda sem execução registrada."; }
    } else if (!Number.isFinite(fim) || fim < ini) {
      const lim = LIMITE_ROTINA[chave] || LIMITE_MS;
      if (now.getTime() - ini > lim) { estado = "estourou"; motivo = "Passou do tempo máximo (" + Math.round((lim - 10000) / 1000) + " s) e foi interrompida."; }
      else { estado = "rodando"; motivo = "Rodando agora."; }
    } else if (Number(r.status) >= 400) { estado = "erro"; motivo = "Terminou com erro " + r.status + (r.erro ? ": " + r.erro : "") + "."; }
    if ((estado === "ok" || estado === "erro") && ref && ini < ref.getTime() - 60000) {
      estado = "atrasada"; motivo = "Não rodou no último horário previsto.";
    }
    lista.push({ chave, nome: NOMES[chave] || chave, horarios, inicio: r && r.inicio || null, fim: r && r.fim || null, ms: r && r.ms != null ? r.ms : null,
      status: r && r.status || null, ultimaOk: r && r.ultimaOk || null, hist: (r && Array.isArray(r.hist)) ? r.hist : [], previsto: prev ? prev.toISOString() : null, proximo: prox ? prox.toISOString() : null, estado, motivo });
  }
  const ordem = { estourou: 0, erro: 1, atrasada: 2, rodando: 3, aguardando: 4, ok: 5 };
  return lista.sort((a, b) => ordem[a.estado] - ordem[b.estado] || a.nome.localeCompare(b.nome, "pt-BR"));
}

async function avaliar(o) {
  const D = db(o);
  const r = await D.from("configuracoes").select("chave, valor").like("chave", PREFIXO + "%");
  if (r.error) throw new Error(r.error.message);
  const reg = {};
  (r.data || []).forEach((x) => { reg[String(x.chave).slice(PREFIXO.length)] = x.valor || {}; });
  const agora = (o && o.agora) || Date.now();
  // Data em que cada rotina do vercel.json foi vista pela primeira vez (as sem registro ficam "aguardando" até o 1º horário depois disso).
  let estreia = {};
  try {
    const e = await D.from("configuracoes").select("valor").eq("chave", CHAVE_ESTREIA).maybeSingle();
    estreia = (e && e.data && e.data.valor) || {};
    const novas = Array.from(crons().keys()).filter((c) => !estreia[c] && !reg[c]);
    if (novas.length) {
      const iso = new Date(agora).toISOString();
      novas.forEach((c) => { estreia[c] = iso; });
      await D.from("configuracoes").upsert({ chave: CHAVE_ESTREIA, valor: estreia, atualizado_em: iso, atualizado_por: "rotinas-saude" }, { onConflict: "chave" });
    }
  } catch (e) { console.warn("[rotinas] estreia: " + e.message); }
  return avaliarLista(reg, agora, undefined, estreia);
}

const PROBLEMA = { estourou: "estourou o tempo", erro: "terminou com erro", atrasada: "não rodou no horário" };

/** Push ao ADMINISTRADOR PRINCIPAL com as rotinas que passaram a dar problema hoje. */
async function alertar(o) {
  o = o || {};
  const D = db(o);
  const lista = o.lista || await avaliar({ db: D });
  const hoje = require("./br-calendar").todayIsoSP(new Date());
  const ja = (await ler(D, CHAVE_ALERTAS)) || {};
  const marcados = ja.dia === hoje ? (ja.itens || {}) : {};
  const sil = (await ler(D, CHAVE_SILENCIO)) || {};
  const silenciadas = sil.dia === hoje ? (sil.itens || {}) : {};
  const novos = lista.filter((x) => PROBLEMA[x.estado] && x.chave !== "aviso-pdf-rotina" && !silenciadas[x.chave] && !marcados[x.chave + "|" + x.estado]);
  if (!novos.length) return { novos: 0 };
  const VS = o.vistoriaServidor || require("./vistoria-servidor");
  const emails = require("./integra-auth").emailsAvisoAdmin(await VS.usuarios());
  const corpo = novos.slice(0, 4).map((x) => x.nome.split(" (")[0] + ": " + PROBLEMA[x.estado]).join("; ") + (novos.length > 4 ? "; e mais " + (novos.length - 4) : "") + ".";
  const P = o.push || require("./push");
  for (const e of emails) await P.enviar(e, { titulo: novos.length === 1 ? "Rotina com problema" : novos.length + " rotinas com problema", corpo, url: "/", tag: "rotinas-" + hoje });
  novos.forEach((x) => { marcados[x.chave + "|" + x.estado] = new Date().toISOString(); });
  await gravar(D, CHAVE_ALERTAS, { dia: hoje, itens: marcados });
  return { novos: novos.length, para: emails.length };
}

/** "Silenciar hoje": a rotina não gera push até o fim do dia (horário de Brasília). Só o administrador (a rota confere). */
async function silenciar(chave, ligado, o) {
  const D = db(o || {});
  const hoje = require("./br-calendar").todayIsoSP(new Date());
  const sil = (await ler(D, CHAVE_SILENCIO)) || {};
  const itens = sil.dia === hoje ? Object.assign({}, sil.itens || {}) : {};
  if (ligado) itens[chave] = new Date().toISOString(); else delete itens[chave];
  await gravar(D, CHAVE_SILENCIO, { dia: hoje, itens });
  return { dia: hoje, itens };
}
async function silenciadasHoje(o) {
  const D = db(o || {});
  const hoje = require("./br-calendar").todayIsoSP(new Date());
  const sil = (await ler(D, CHAVE_SILENCIO)) || {};
  return sil.dia === hoje ? (sil.itens || {}) : {};
}

/** Vigia da aviso-pdf-rotina (que manda os alertas): sem terminar há mais de 40 min, push ao administrador, uma vez por dia. */
async function alertarVigia(o) {
  o = o || {};
  const D = db(o);
  const agora = Number(o.agora || Date.now());
  const r = (await ler(D, PREFIXO + "aviso-pdf-rotina")) || {};
  const ultimo = Math.max(Date.parse(r.fim || "") || 0, Date.parse(r.inicio || "") || 0);
  if (!ultimo || agora - ultimo <= VIGIA_MS) return { parada: false };
  const hoje = require("./br-calendar").todayIsoSP(new Date(agora));
  const ja = (await ler(D, CHAVE_VIGIA)) || {};
  if (ja.dia === hoje) return { parada: true, avisado: false };
  const VS = o.vistoriaServidor || require("./vistoria-servidor");
  const emails = require("./integra-auth").emailsAvisoAdmin(await VS.usuarios());
  const P = o.push || require("./push");
  const min = Math.round((agora - ultimo) / 60000);
  for (const e of emails) await P.enviar(e, { titulo: "Rotina de avisos parada", corpo: "A rotina que manda os avisos não roda há " + min + " min. Os alertas das outras rotinas ficam sem chegar. Veja Segurança › Saúde das rotinas.", url: "/", tag: "rotinas-vigia-" + hoje });
  await gravar(D, CHAVE_VIGIA, { dia: hoje, em: new Date(agora).toISOString(), min });
  return { parada: true, avisado: true, para: emails.length };
}

module.exports = { INTERNAS, silenciar, silenciadasHoje, alertarVigia,  chaveDe, ehCron, rodarComRegistro, registrarInicio, registrarFim, avaliar, avaliarLista, alertar, casa, anterior, proximo, crons, NOMES, PREFIXO };
