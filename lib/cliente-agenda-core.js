/* Área do cliente (13/12/2026): regras puras dos envios automáticos e lembretes que o cliente agenda, e das
   preferências dele no assistente. Sem banco nem rede aqui (testável em Node); quem usa: api/_lib/cliente.js
   (rotas) e api/_lib/cliente-agenda.js (rotina diária). */

const TIPOS = ["boleto", "extrato", "lembrete"];
const MAX_ATIVOS = 5;
const GATILHO = { vezes: 3, dias: 60, recusaDias: 90 };
const DIAS_PREF = 180;
const ROTULO = { boleto: "Boleto", extrato: "Extrato", lembrete: "Lembrete" };

// Chaves que contam como "o mesmo pedido": atalhos do chat (chat-atalho) e ações das ferramentas do assistente (chat).
const CHAVE_DE = { boleto: "boleto", boletos_vencidos: "boleto", extrato: "extrato", antecipar: "quitar", quitar: "quitar",
  vencida: "vencida", reajuste: "reajuste", vencimento: "vencimento", cessao: "cessao", reneg: "reneg", sonho: "sonho",
  financiamento_time: "sonho", informe: "informe" };

const isoDe = (d) => d.toISOString().slice(0, 10);
const dataUtc = (iso) => new Date(String(iso).slice(0, 10) + "T12:00:00Z");

const Cal = require("./br-calendar");

/** Boleto (pedido de 14/12): o boleto do mês é gerado no 1º dia útil, então não pode ser enviado nesse dia nem antes.
    Data até o 1º dia útil do mês (inclusive) → o dia útil seguinte ao 1º dia útil. Ex.: dia 1 num sábado → 1º dia útil
    na segunda (dia 3) → envio no dia 4. */
function ajustarBoleto(iso) {
  const d = String(iso || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
  const p1 = Cal.primeiroDiaUtilDoMesIso(d);
  return p1 && d <= p1 ? Cal.addBusinessDaysIso(p1, 1) : d;
}

/** Próxima data de envio a partir de hoje (inclusive). Mensal: dia 1–28 do mês; uma vez: a data, se ainda não passou.
    No boleto, a data vem já ajustada (ajustarBoleto); o dia escolhido continua em regra.dia. */
function proximaData(regra, hoje, depoisDeHoje, tipo) {
  const r = regra || {};
  const aj = tipo === "boleto" ? ajustarBoleto : (x) => x;
  const passou = (d) => (depoisDeHoje ? d <= hoje : d < hoje);
  if (r.data) {
    const d = String(r.data).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
    const e = aj(d);
    return passou(e) ? null : e;
  }
  const dia = Math.min(28, Math.max(1, Math.floor(Number(r.dia) || 0)));
  if (!r.dia) return null;
  const h = dataUtc(hoje);
  for (let m = 0; m < 3; m++) {
    const e = aj(isoDe(new Date(Date.UTC(h.getUTCFullYear(), h.getUTCMonth() + m, dia, 12))));
    if (!passou(e)) return e;
  }
  return null;
}

/** Valida e normaliza um pedido de agendamento vindo do app ou do assistente. Lança Error com .http 400. */
function normalizar(corpo, hoje) {
  const erro = (m) => Object.assign(new Error(m), { http: 400 });
  const tipo = String((corpo && corpo.tipo) || "");
  if (!TIPOS.includes(tipo)) throw erro("Escolha o que você quer receber.");
  const regra = {};
  if (corpo.data) {
    const d = String(corpo.data).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d < hoje) throw erro("Escolha uma data a partir de hoje.");
    const limite = isoDe(new Date(dataUtc(hoje).getTime() + 366 * 864e5));
    if (d > limite) throw erro("Escolha uma data dentro dos próximos 12 meses.");
    regra.data = d;
  } else {
    const dia = Math.floor(Number(corpo.dia) || 0);
    if (dia < 1 || dia > 28) throw erro("Escolha um dia do mês entre 1 e 28.");
    regra.freq = "mensal"; regra.dia = dia;
  }
  if (tipo === "lembrete") {
    const assunto = String(corpo.assunto || "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (assunto.length < 3) throw erro("Escreva sobre o que você quer ser lembrado.");
    regra.assunto = assunto;
  }
  const titulo = String(corpo.titulo || "").replace(/\D/g, "").slice(0, 12);
  if ((tipo === "boleto" || tipo === "extrato") && !titulo) throw erro("Escolha o contrato.");
  const email = corpo.email !== false, push = !!corpo.push;
  if (!email && !push) throw erro("Escolha como quer receber: e-mail, celular ou os dois.");
  return { tipo, titulo: titulo || null, regra, email, push, proximo: proximaData(regra, hoje, false, tipo) };
}

/** Conta os pedidos do próprio cliente (linhas de cliente_log: chat-atalho e chat) por chave. Conta dias diferentes:
    o toque no atalho e a ferramenta que o assistente usa em seguida são o mesmo pedido. */
function contarPreferencias(linhas, desdeIso) {
  const out = {};
  const vistas = new Set();
  (linhas || []).forEach((l) => {
    if (desdeIso && String(l.criado_em || "") < desdeIso) return;
    if (l.acao !== "chat-atalho" && l.acao !== "chat") return;
    const d = l.detalhe || {};
    const dia = String(l.criado_em || "").slice(0, 10);
    const chaves = l.acao === "chat-atalho" ? [d.chave] : (Array.isArray(d.ferramentas) ? d.ferramentas : []);
    chaves.forEach((k) => {
      const c = CHAVE_DE[String(k || "").split(":")[0]];
      if (!c || vistas.has(c + "|" + dia)) return;
      vistas.add(c + "|" + dia); out[c] = (out[c] || 0) + 1;
    });
  });
  return out;
}

/** Oferecer envio automático? Boleto ou extrato pedido GATILHO.vezes em GATILHO.dias, sem agendamento ativo do tipo
    e sem recusa recente. Devolve o tipo a oferecer ou null. */
function oferta(contagemRecente, ativos, recusas) {
  const tem = (t) => (ativos || []).some((a) => a.ativo !== false && a.tipo === t);
  const recusou = (t) => (recusas || []).includes(t);
  const ordem = ["boleto", "extrato"].sort((a, b) => (contagemRecente[b] || 0) - (contagemRecente[a] || 0));
  return ordem.find((t) => (contagemRecente[t] || 0) >= GATILHO.vezes && !tem(t) && !recusou(t)) || null;
}

/** Texto curto do agendamento para listas ("Boleto · todo dia 5 · e-mail e celular"). */
function descrever(a) {
  const r = a.regra || {};
  let quando = r.data ? "em " + r.data.slice(8, 10) + "/" + r.data.slice(5, 7) + "/" + r.data.slice(0, 4) : "todo dia " + r.dia;
  if (a.tipo === "boleto" && ((r.dia && r.dia <= 5) || (r.data && Number(r.data.slice(8, 10)) <= 5))) quando += " (depois do 1º dia útil)";
  const canal = a.email && a.push ? "e-mail e celular" : a.push ? "celular" : "e-mail";
  return (a.tipo === "lembrete" ? "Lembrete: " + (r.assunto || "") : ROTULO[a.tipo] || a.tipo) + " · " + quando + " · " + canal;
}

/** Depois de um envio: próxima data (mensal) ou fim (uma vez). Erro: conta falhas e pausa na 3ª. */
function aposEnvio(a, hoje, ok) {
  if (!ok) {
    const falhas = (Number(a.falhas) || 0) + 1;
    return { falhas, ativo: falhas < 3, proximo: falhas < 3 ? isoDe(new Date(dataUtc(hoje).getTime() + 864e5)) : a.proximo };
  }
  const r = a.regra || {};
  if (r.data) return { falhas: 0, ativo: false, proximo: null };
  return { falhas: 0, ativo: true, proximo: proximaData(r, hoje, true, a.tipo) };
}

module.exports = { ajustarBoleto, TIPOS, MAX_ATIVOS, GATILHO, DIAS_PREF, ROTULO, CHAVE_DE, proximaData, normalizar, contarPreferencias, oferta, descrever, aposEnvio };
