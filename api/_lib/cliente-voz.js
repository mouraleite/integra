/* Área do cliente (11/12/2026): voz humana para as respostas do assistente, pela Azure (Microsoft) Speech.
   - O app pede acao "voz" { texto } (rota /api/cliente, com a sessão do cliente) e toca o mp3 devolvido.
   - Chave e região só na Vercel: AZURE_SPEECH_KEY e AZURE_SPEECH_REGION (ex.: brazilsouth). Opcional:
     AZURE_SPEECH_VOICE (padrão pt-BR-FranciscaNeural). Sem chave, devolve { indisponivel: true } e o app usa a voz
     do próprio celular. A chave nunca vai ao navegador nem aos logs. */
"use strict";

const VOZ_PADRAO = "pt-BR-FranciscaNeural";
const MAX_TEXTO = 1200;

const configurada = () => !!(process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION);
const escXml = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

// Texto bom de ouvir: sem links, markdown e emojis.
// 13/12/2026 (Z67): valores em reais falados exatos (Área do cliente); resumir = true só no Pergunte ao Integra.
function limpar(texto, resumir) {
  const F = require("../../vistoria-app/fala-numeros.js");
  return (resumir ? F.falaNumeros : F.falaExata)(String(texto || ""))
    .replace(/<sugest(?:o|õ)es>[\s\S]*?(?:<\/sugest(?:o|õ)es>|$)/gi, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1").replace(/[*_`#>]/g, "")
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, "")
    .replace(/\bnº\s*/gi, "número ")
    // 16/12/2026: "Oi, Israel!" e "Entendi, Israel:" emendam na frase seguinte (a voz parava como fim de frase).
    .replace(/^\s*(?:Oi|Olá)\s*,\s*([^\s!.,:;?]+(?:\s[^\s!.,:;?]+)?)\s*[!.:]+\s*(\S?)/i, (m, n, c) => "Oi, " + n + ", " + c.toLowerCase())
    .replace(/^\s*Entendi\s*(,\s*[^\s!.,:;?]+(?:\s[^\s!.,:;?]+)?)?\s*[:!.]+\s*(\S?)/i, (m, n, c) => "Entendi" + (n || "") + ", " + c.toLowerCase())
    .replace(/[•·]/g, ", ").replace(/\s*\n+\s*/g, ". ").replace(/\.\s*\./g, ".").replace(/\s{2,}/g, " ").trim()
    .slice(0, MAX_TEXTO);
}

// SSML pt-BR; datas dd/mm/aaaa lidas como data ("quinze de janeiro de dois mil e vinte e sete").
// velocidade: % sobre o normal (−30 a +30), das Configurações gerais do app; padrão +5%.
function ssml(texto, voz, velocidade, jaLimpo) {
  const partes = (jaLimpo ? String(texto) : limpar(texto)).split(/(\b\d{2}\/\d{2}\/\d{4}\b)/);
  const corpo = partes.map((p, i) => (i % 2 ? `<say-as interpret-as="date" format="dmy">${escXml(p)}</say-as>` : escXml(p))).join("");
  const v = /^[a-z]{2}-[A-Z]{2}-[A-Za-z]+Neural$/.test(String(voz || "")) ? voz : VOZ_PADRAO;
  const n = Number.isFinite(Number(velocidade)) && velocidade !== "" && velocidade != null ? Math.max(-30, Math.min(30, Math.round(Number(velocidade)))) : 5;
  // 16/12/2026: sem silêncio no começo do áudio e pausa curta entre frases (a padrão soava como travada).
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="pt-BR"><voice name="${v}"><mstts:silence type="Leading-exact" value="0ms"/><mstts:silence type="Sentenceboundary-exact" value="250ms"/><prosody rate="${n >= 0 ? "+" : ""}${n}%">${corpo}</prosody></voice></speak>`;
}

async function sintetizar(texto, opts) {
  const o = opts || {};
  const chave = o.chave || process.env.AZURE_SPEECH_KEY, regiao = o.regiao || process.env.AZURE_SPEECH_REGION;
  if (!chave || !regiao) return { indisponivel: true };
  const limpo = limpar(texto, !!o.resumirNumeros);
  if (!limpo) throw Object.assign(new Error("Nada para falar."), { http: 400 });
  const reg = String(regiao).toLowerCase().replace(/[^a-z0-9]/g, "");
  const f = o.fetch || fetch;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  let r;
  try {
    r = await f("https://" + reg + ".tts.speech.microsoft.com/cognitiveservices/v1", {
      method: "POST", signal: ctrl.signal,
      headers: {
        "Ocp-Apim-Subscription-Key": chave,
        "Content-Type": "application/ssml+xml",
        "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
        "User-Agent": "integra-area-cliente"
      },
      body: ssml(limpo, o.voz || process.env.AZURE_SPEECH_VOICE, o.velocidade, true)
    });
  } catch (e) {
    throw Object.assign(new Error(e && e.name === "AbortError" ? "A voz demorou para responder." : "Não foi possível gerar a voz agora."), { http: 502 });
  } finally { clearTimeout(t); }
  if (!r.ok) {
    console.warn("[cliente-voz] Azure respondeu " + r.status);
    throw Object.assign(new Error(r.status === 401 || r.status === 403 ? "A voz não está autorizada na Azure (confira a chave e a região na Vercel)." : "Não foi possível gerar a voz agora (" + r.status + ")."), { http: 502 });
  }
  const buf = Buffer.from(await r.arrayBuffer());
  return { audio: buf.toString("base64"), tipo: "audio/mpeg", caracteres: limpo.length };
}

/* 11/12/2026: fala → texto (Pergunte ao Integra, quando o celular não reconhece a fala sozinho). Áudio WAV PCM 16 kHz
   mono de até 60 s (limite da API de áudio curto da Azure). Devolve só o texto; o áudio não é guardado. */
const MAX_WAV = 16000 * 2 * 62 + 44;
async function transcrever(wav, opts) {
  const o = opts || {};
  const chave = o.chave || process.env.AZURE_SPEECH_KEY, regiao = o.regiao || process.env.AZURE_SPEECH_REGION;
  if (!chave || !regiao) return { indisponivel: true };
  if (!Buffer.isBuffer(wav) || wav.length < 1000 || wav.length > MAX_WAV || wav.toString("ascii", 0, 4) !== "RIFF" || wav.toString("ascii", 8, 12) !== "WAVE") {
    throw Object.assign(new Error("Áudio inválido ou maior que 1 minuto."), { http: 400 });
  }
  const reg = String(regiao).toLowerCase().replace(/[^a-z0-9]/g, "");
  const f = o.fetch || fetch;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 40000);
  let r;
  try {
    r = await f("https://" + reg + ".stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=pt-BR&format=simple&profanity=raw", {
      method: "POST", signal: ctrl.signal,
      headers: { "Ocp-Apim-Subscription-Key": chave, "Content-Type": "audio/wav; codecs=audio/pcm; samplerate=16000", "Accept": "application/json", "User-Agent": "integra-pergunte" },
      body: wav
    });
  } catch (e) {
    throw Object.assign(new Error(e && e.name === "AbortError" ? "A transcrição demorou demais." : "Não foi possível transcrever agora."), { http: 502 });
  } finally { clearTimeout(t); }
  if (!r.ok) {
    console.warn("[voz] transcrição Azure respondeu " + r.status);
    throw Object.assign(new Error(r.status === 401 || r.status === 403 ? "A transcrição não está autorizada na Azure (confira a chave e a região na Vercel)." : "Não foi possível transcrever agora (" + r.status + ")."), { http: 502 });
  }
  const j = await r.json().catch(() => ({}));
  if (j.RecognitionStatus && j.RecognitionStatus !== "Success") return { texto: "", status: j.RecognitionStatus };
  return { texto: String(j.DisplayText || "").trim() };
}

module.exports = { sintetizar, transcrever, configurada, limpar, ssml, MAX_TEXTO };
