/*
 * Área do cliente (11/12/2026): configurações gerais do app, editadas pelo administrador no Integra
 * (Configurações gerais do app). Ficam em configuracoes.app_cliente_config; o que não foi salvo usa o PADRAO.
 * Tudo passa por normalizar(): números fora da faixa voltam para o limite, textos são cortados.
 */
"use strict";

const { supabaseAdmin } = require("../../lib/supabase-admin");
const Equipe = require("../../lib/equipe-disponivel");

const CHAVE = "app_cliente_config";
const CACHE_MS = 60 * 1000;

const PADRAO = {
  assistente: {
    nome: "Assistente Moura Leite",
    avatar: "",
    // 12/12/2026: como a IA se apresenta (texto, voz e boas-vindas). Evita "Assistente Moura Leite, da Moura Leite".
    apresentacao: "Sou o assistente virtual da Moura Leite.",
    boasVindas: "Olá, {nome}! {apresentacao} Posso ajudar com boletos, parcelas, quitação e o andamento do seu loteamento. Como posso ajudar?",
    sugestoes: true,
    mensagensDia: 20
  },
  voz: { padrao: "pt-BR-FranciscaNeural", velocidade: 5, respostaEmAudio: true, maxAudioSeg: 60 },
  // 12/12/2026: assistente interno (Pergunte ao Integra, no app de gestão), separado do assistente do cliente.
  interno: {
    nome: "Integra",
    saudacao: "Oi, {nome}! Em que posso te ajudar?",
    voz: "pt-BR-AntonioNeural", velocidade: 5, respostaEmAudio: true,
    // 23/12/2026: app de gestão sai sozinho depois desse tempo sem uso (vistoria-app/app.js).
    sessaoInativaMin: 30,
    // 24/12/2026: depois do tempo sem uso, quem cadastrou a digital neste celular destrava com ela (sem novo login).
    digital: true
  },
  tempos: {
    chatInativoMin: 10,
    avisoAntesMin: 2,
    notificarEncerramento: true,
    textoNotificacao: "Encerramos o seu atendimento por falta de interação. Se precisar, é só chamar o assistente de novo."
  },
  seguranca: { sessaoInativaMin: 15, sessaoMaxMin: 120, digital: true, selfie: false, codigoMin: 10, previaMin: 30 },
  limites: { boletosDia: 3, pedidosDia: 5 },
  // 11/12/2026: regras do boleto das vencidas (mínimo a pagar e prazo máximo por quantidade de vencidas),
  // alerta de gravidade e bloqueios da antecipação/quitação.
  calendario: Equipe.PADRAO,
  // 16/12/2026: troca de endereço, telefone e e-mail pelo assistente (api/_lib/cliente-cadastro-bot.js).
  cadastro: {
    validadeMeses: 12, intervaloEnderecoDias: 90, comprovanteMaxDias: 90,
    prazoAssinaturaHoras: 48,
    remetente: "relacionamento@mouraleite.com.br",
    // 23/12/2026: e-mail que recebe tudo do fluxo quando o CPF é de teste (CLIENTE_TESTE_CPFS). Vazio: CPF de teste não troca cadastro.
    emailTeste: ""
  },
  boletos: {
    min1: 1, prazo1: 10, min2: 1, prazo2: 7, min3: 2, prazo3: 4, prazo4: 2,
    gerarAVencer: true, bloqueiaJuridico: true,
    textoRegistro: "O banco leva pelo menos 2 horas para registrar o boleto. Pague depois desse prazo.",
    gravAtrasoDias: 30, gravGraveDias: 60, gravCriticoDias: 90,
    antecipaBloqueia1oDiaUtil: true, antecipaBloqueiaUltimoDiaUtil: true
  }
};

// [mínimo, máximo] dos campos numéricos.
const FAIXAS = {
  "assistente.mensagensDia": [1, 200],
  "voz.velocidade": [-30, 30],
  "interno.velocidade": [-30, 30],
  "interno.sessaoInativaMin": [5, 480],
  "voz.maxAudioSeg": [10, 180],
  "tempos.chatInativoMin": [2, 120],
  "tempos.avisoAntesMin": [0, 30],
  "seguranca.sessaoInativaMin": [2, 240],
  "seguranca.sessaoMaxMin": [10, 720],
  "seguranca.codigoMin": [3, 60],
  "seguranca.previaMin": [5, 240],
  "limites.boletosDia": [1, 20],
  "limites.pedidosDia": [1, 30],
  "boletos.min1": [1, 1], "boletos.min2": [1, 2], "boletos.min3": [1, 3],
  "boletos.prazo1": [1, 20], "boletos.prazo2": [1, 20], "boletos.prazo3": [1, 20], "boletos.prazo4": [1, 20],
  "cadastro.validadeMeses": [1, 60], "cadastro.intervaloEnderecoDias": [0, 365], "cadastro.comprovanteMaxDias": [15, 365],
  "cadastro.prazoAssinaturaHoras": [12, 240],
  "boletos.gravAtrasoDias": [1, 365], "boletos.gravGraveDias": [2, 365], "boletos.gravCriticoDias": [3, 730]
};
const TEXTOS = { "interno.nome": 40, "interno.saudacao": 300, "assistente.nome": 40, "assistente.apresentacao": 160, "assistente.boasVindas": 400, "tempos.textoNotificacao": 200, "boletos.textoRegistro": 200, "cadastro.remetente": 120 };
const MAX_AVATAR = 300 * 1024; // data URL (o Integra reduz para 256 px antes de enviar)

// Vozes neurais pt-BR da Azure oferecidas na tela (o administrador ouve antes de escolher).
const VOZES = [
  ["pt-BR-FranciscaNeural", "Francisca", "feminina"], ["pt-BR-ThalitaMultilingualNeural", "Thalita", "feminina"],
  ["pt-BR-BrendaNeural", "Brenda", "feminina"], ["pt-BR-ElzaNeural", "Elza", "feminina"], ["pt-BR-GiovannaNeural", "Giovanna", "feminina"],
  ["pt-BR-LeilaNeural", "Leila", "feminina"], ["pt-BR-LeticiaNeural", "Letícia", "feminina"], ["pt-BR-ManuelaNeural", "Manuela", "feminina"],
  ["pt-BR-YaraNeural", "Yara", "feminina"], ["pt-BR-AntonioNeural", "Antônio", "masculina"], ["pt-BR-DonatoNeural", "Donato", "masculina"],
  ["pt-BR-FabioNeural", "Fábio", "masculina"], ["pt-BR-HumbertoNeural", "Humberto", "masculina"], ["pt-BR-JulioNeural", "Júlio", "masculina"],
  ["pt-BR-NicolauNeural", "Nicolau", "masculina"], ["pt-BR-ValerioNeural", "Valério", "masculina"]
].map(([id, nome, tipo]) => ({ id, nome, tipo }));

const clonar = (o) => JSON.parse(JSON.stringify(o));
const limpo = (t, n) => String(t == null ? "" : t).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim().slice(0, n);

function normalizar(bruto) {
  const v = clonar(PADRAO);
  const b = bruto && typeof bruto === "object" ? bruto : {};
  // 15/12/2026: calendário do time humano (horário, feriados extras, ausências) — formato próprio.
  v.calendario = Equipe.normalizar(b.calendario);
  Object.keys(PADRAO).forEach((g) => {
    if (g === "calendario") return;
    const src = b[g] && typeof b[g] === "object" ? b[g] : {};
    Object.keys(PADRAO[g]).forEach((k) => {
      if (!(k in src) || src[k] == null) return;
      const id = g + "." + k, pad = PADRAO[g][k];
      if (typeof pad === "number") {
        const n = Math.round(Number(src[k]));
        if (!Number.isFinite(n)) return;
        const [mi, ma] = FAIXAS[id] || [-1e9, 1e9];
        v[g][k] = Math.min(ma, Math.max(mi, n));
      } else if (typeof pad === "boolean") v[g][k] = src[k] === true || src[k] === "true";
      else if (id === "assistente.avatar") {
        const a = String(src[k] || "");
        v[g][k] = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(a) && a.length <= MAX_AVATAR ? a : "";
      } else if (id === "voz.padrao" || id === "interno.voz") {
        v[g][k] = VOZES.some((x) => x.id === src[k]) ? src[k] : pad;
      } else if (id === "cadastro.emailTeste") {
        const t = limpo(src[k], 120).toLowerCase();
        v[g][k] = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(t) ? t : "";
      } else if (id === "cadastro.remetente") {
        const t = limpo(src[k], 120).toLowerCase();
        if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(t)) v[g][k] = t;
      } else {
        const t = limpo(src[k], TEXTOS[id] || 200);
        if (t) v[g][k] = t;
      }
    });
  });
  // O aviso tem de vir antes do encerramento.
  if (v.tempos.avisoAntesMin >= v.tempos.chatInativoMin) v.tempos.avisoAntesMin = Math.max(0, v.tempos.chatInativoMin - 1);
  if (v.seguranca.sessaoInativaMin > v.seguranca.sessaoMaxMin) v.seguranca.sessaoInativaMin = v.seguranca.sessaoMaxMin;
  // Faixas de gravidade em ordem crescente.
  if (v.boletos.gravGraveDias <= v.boletos.gravAtrasoDias) v.boletos.gravGraveDias = v.boletos.gravAtrasoDias + 1;
  if (v.boletos.gravCriticoDias <= v.boletos.gravGraveDias) v.boletos.gravCriticoDias = v.boletos.gravGraveDias + 1;
  return v;
}

let cache = null, cacheEm = 0;
async function lerBruto() {
  const r = await supabaseAdmin().from("configuracoes").select("valor").eq("chave", CHAVE).maybeSingle();
  if (r.error) throw r.error;
  let v = r.data ? r.data.valor : null;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
  return v && typeof v === "object" ? v : {};
}
// Nunca derruba o app: sem leitura, usa o padrão (ou o último valor lido).
async function lerConfig() {
  if (cache && Date.now() - cacheEm < CACHE_MS) return cache;
  try { const b = await lerBruto(); cache = Object.assign(normalizar(b), { _alterado: b._alterado || null }); }
  catch (e) { console.warn("[cliente-config] leitura: " + ((e && e.message) || e)); if (!cache) cache = normalizar({}); }
  cacheEm = Date.now();
  return cache;
}
async function salvar(valor, email) {
  const v = normalizar(valor);
  v._alterado = { por: String(email || ""), em: new Date().toISOString() };
  const r = await supabaseAdmin().from("configuracoes").upsert({ chave: CHAVE, valor: v }, { onConflict: "chave" });
  if (r.error) throw r.error;
  cache = v; cacheEm = Date.now();
  return v;
}
// O que o app do cliente recebe (sem nada interno).
function paraApp(c) {
  return {
    assistente: { nome: c.assistente.nome, avatar: c.assistente.avatar, boasVindas: c.assistente.boasVindas.replace(/\{apresentacao\}/g, c.assistente.apresentacao) },
    voz: { respostaEmAudio: c.voz.respostaEmAudio, maxAudioSeg: c.voz.maxAudioSeg },
    tempos: { chatInativoMin: c.tempos.chatInativoMin, avisoAntesMin: c.tempos.avisoAntesMin, notificarEncerramento: c.tempos.notificarEncerramento, textoNotificacao: c.tempos.textoNotificacao },
    seguranca: { sessaoInativaMin: c.seguranca.sessaoInativaMin, sessaoMaxMin: c.seguranca.sessaoMaxMin, codigoMin: c.seguranca.codigoMin, digital: c.seguranca.digital },
    boletos: { textoRegistro: c.boletos.textoRegistro, gerarAVencer: c.boletos.gerarAVencer, regras: [1, 2, 3, 4, 5].map((n) => regraVencidas(c, n)) }
  };
}
// Regra do boleto das vencidas para quem deve n parcelas: mínimo a pagar e prazo máximo (dias úteis).
// 4 ou mais: metade, arredondando para cima (4→2, 5→3).
function regraVencidas(c, n) {
  const b = (c && c.boletos) || PADRAO.boletos;
  n = Math.max(0, Math.floor(Number(n) || 0));
  if (n <= 0) return { n: 0, min: 0, prazo: 0 };
  if (n === 1) return { n, min: Math.min(1, b.min1), prazo: b.prazo1 };
  if (n === 2) return { n, min: Math.min(2, b.min2), prazo: b.prazo2 };
  if (n === 3) return { n, min: Math.min(3, b.min3), prazo: b.prazo3 };
  return { n, min: Math.ceil(n / 2), prazo: b.prazo4 };
}
// Gravidade do atraso: pela quantidade de vencidas E pelos dias da mais antiga.
function gravidade(c, qtd, dias) {
  const b = (c && c.boletos) || PADRAO.boletos;
  if (!(qtd > 0)) return null;
  if (qtd >= 4 || dias > b.gravCriticoDias) return "critico";
  if (qtd >= 3 || dias > b.gravGraveDias) return "grave";
  if (qtd >= 2 || dias > b.gravAtrasoDias) return "atraso";
  return "atencao";
}
const _limparCache = () => { cache = null; cacheEm = 0; };

module.exports = { CHAVE, PADRAO, FAIXAS, VOZES, normalizar, lerConfig, salvar, paraApp, regraVencidas, gravidade, _limparCache };
