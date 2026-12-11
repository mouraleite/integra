/*
 * Área do cliente (11/12/2026): configurações gerais do app, editadas pelo administrador no Integra
 * (Configurações gerais do app). Ficam em configuracoes.app_cliente_config; o que não foi salvo usa o PADRAO.
 * Tudo passa por normalizar(): números fora da faixa voltam para o limite, textos são cortados.
 */
"use strict";

const { supabaseAdmin } = require("../../lib/supabase-admin");

const CHAVE = "app_cliente_config";
const CACHE_MS = 60 * 1000;

const PADRAO = {
  assistente: {
    nome: "Assistente Moura Leite",
    avatar: "",
    boasVindas: "Olá, {nome}! Sou o assistente virtual da Moura Leite. Posso ajudar com boletos, parcelas, quitação e o andamento do seu loteamento. Como posso ajudar?",
    sugestoes: true,
    mensagensDia: 20
  },
  voz: { padrao: "pt-BR-FranciscaNeural", velocidade: 5, respostaEmAudio: true, maxAudioSeg: 60 },
  tempos: {
    chatInativoMin: 10,
    avisoAntesMin: 2,
    notificarEncerramento: true,
    textoNotificacao: "Encerramos o seu atendimento por falta de interação. Se precisar, é só chamar o assistente de novo."
  },
  seguranca: { sessaoInativaMin: 15, sessaoMaxMin: 120, digital: true, selfie: false, codigoMin: 10, previaMin: 30 },
  limites: { boletosDia: 3, pedidosDia: 5 }
};

// [mínimo, máximo] dos campos numéricos.
const FAIXAS = {
  "assistente.mensagensDia": [1, 200],
  "voz.velocidade": [-30, 30],
  "voz.maxAudioSeg": [10, 180],
  "tempos.chatInativoMin": [2, 120],
  "tempos.avisoAntesMin": [0, 30],
  "seguranca.sessaoInativaMin": [2, 240],
  "seguranca.sessaoMaxMin": [10, 720],
  "seguranca.codigoMin": [3, 60],
  "seguranca.previaMin": [5, 240],
  "limites.boletosDia": [1, 20],
  "limites.pedidosDia": [1, 30]
};
const TEXTOS = { "assistente.nome": 40, "assistente.boasVindas": 400, "tempos.textoNotificacao": 200 };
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
  Object.keys(PADRAO).forEach((g) => {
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
      } else if (id === "voz.padrao") {
        v[g][k] = VOZES.some((x) => x.id === src[k]) ? src[k] : pad;
      } else {
        const t = limpo(src[k], TEXTOS[id] || 200);
        if (t) v[g][k] = t;
      }
    });
  });
  // O aviso tem de vir antes do encerramento.
  if (v.tempos.avisoAntesMin >= v.tempos.chatInativoMin) v.tempos.avisoAntesMin = Math.max(0, v.tempos.chatInativoMin - 1);
  if (v.seguranca.sessaoInativaMin > v.seguranca.sessaoMaxMin) v.seguranca.sessaoInativaMin = v.seguranca.sessaoMaxMin;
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
    assistente: { nome: c.assistente.nome, avatar: c.assistente.avatar, boasVindas: c.assistente.boasVindas },
    voz: { respostaEmAudio: c.voz.respostaEmAudio, maxAudioSeg: c.voz.maxAudioSeg },
    tempos: { chatInativoMin: c.tempos.chatInativoMin, avisoAntesMin: c.tempos.avisoAntesMin, notificarEncerramento: c.tempos.notificarEncerramento, textoNotificacao: c.tempos.textoNotificacao },
    seguranca: { sessaoInativaMin: c.seguranca.sessaoInativaMin, sessaoMaxMin: c.seguranca.sessaoMaxMin, codigoMin: c.seguranca.codigoMin, digital: c.seguranca.digital }
  };
}
const _limparCache = () => { cache = null; cacheEm = 0; };

module.exports = { CHAVE, PADRAO, FAIXAS, VOZES, normalizar, lerConfig, salvar, paraApp, _limparCache };
