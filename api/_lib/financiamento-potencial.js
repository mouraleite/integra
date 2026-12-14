/*
 * Financiamento › Financiamentos em potencial (11/12/2026).
 * Clientes ativos (adimplentes e inadimplentes) em lotes SEM construção, de empreendimentos onde já pode construir
 * (sem obra em andamento, ou com o TVO do cliente já entregue) e que têm KMZ (o ponto do lote).
 * - Análise do satélite no raio de 5 m do ponto do lote: imagem Esri World Imagery (export de 24 x 24 m),
 *   métricas de cor no círculo e, quando não é só verde, o Claude classifica (vegetação, solo arenoso,
 *   terraplanagem, terra revolvida, telhado, laje/cobertura, construção em andamento).
 * - Grupos: sem_construcao (potencial), quente (terraplanagem), confirmar (terra revolvida / indefinido),
 *   construcao (sai da lista). Ordem: vistoria de campo > marcação manual > satélite.
 * - Resultado em configuracoes "settings/financiamento_potencial" (sem migração).
 * - Permissão conferida aqui: sub_fin_finan_potencial (acessar vê; editar marca à mão e roda a análise).
 */
"use strict";

const zlib = require("zlib");
const { supabaseAdmin } = require("../../lib/supabase-admin");

const CHAVE = "settings/financiamento_potencial";
const CHAVE_ROTINA = "settings/financiamento_potencial_rotina"; // 13/12/2026: estado da rotina diária do satélite
const CHAVE_AVISO = "settings/financiamento_potencial_aviso";   // resumo do dia para o pop-up do administrador principal
const PERM = "sub_fin_finan_potencial";
const MODELO = "claude-opus-5-5";
const RAIO_M = 5;
const LADO_M = 24;            // imagem de 24 x 24 m centrada no lote
const PX = 256;               // 256 x 256 px (~0,094 m/px): o raio de 5 m dá ~53 px
const VALIDADE_DIAS = 180;    // 11/12/2026: o lote quase não muda; a análise vale 180 dias
const VP_DIAS = 30;           // valor presente da quitação (Sienge) vale 30 dias
const MAX_FALHAS = 3;         // depois de 3 falhas o lote fica "Sem imagem" até alguém pedir de novo
const ZOOM = 19;              // ladrilhos da Esri: z19 ~0,27 m/px no interior de SP (tenta z20 antes, onde houver)
const MESES_FOTO = 12;        // 12/12/2026: "Sem construção" pelo satélite só com foto de até 12 meses
const PRECO = { in: 4, out: 20, cacheLe: 0.2, cacheGrava: 5 };
const db = () => supabaseAdmin();
const hojeSP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

/* ---------------- Lote: chave e ponto do KMZ ---------------- */
// "12400-A-01" (KMZ) e "A-001" (estoque) viram "A-1": sem o código do empreendimento e sem zeros à esquerda.
function chaveLote(nome, cc) {
  let s = String(nome || "").trim().toUpperCase();
  if (cc) s = s.replace(new RegExp("^" + String(cc).replace(/\D/g, "") + "[^A-Z0-9]*"), "");
  s = s.replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return s.replace(/(^|-)0+(\d)/g, "$1$2");
}
function pontosDoKmz(placemarks, cc) {
  const m = new Map();
  (Array.isArray(placemarks) ? placemarks : []).forEach((p) => {
    if (!p || typeof p.coords !== "string") return;
    const partes = p.coords.trim().split(/\s+/)[0].split(",");
    const lng = parseFloat(partes[0]), lat = parseFloat(partes[1]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) m.set(chaveLote(p.name, cc), { lat, lng });
  });
  return m;
}

/* ---------------- Empreendimentos onde já pode construir ---------------- */
function lerJson(v) { if (typeof v === "string") { try { return JSON.parse(v); } catch (e) { return null; } } return v; }
function liberados(obrasAndamento, acompanhamento, hoje) {
  const obras = lerJson(obrasAndamento) || {};
  const tvo = new Map((Array.isArray(lerJson(acompanhamento)) ? lerJson(acompanhamento) : []).map((x) => [String(x && x.id), String((x && (x.tvoCliente || x.cliente)) || "")]));
  return (cc) => {
    const o = obras[String(cc)];
    const emObra = typeof o === "boolean" ? o : !!(o && o.isOn);
    const t = tvo.get(String(cc)) || "";
    if (t && t <= hoje) return { pode: true, motivo: "TVO entregue em " + t.split("-").reverse().join("/") };
    if (emObra) return { pode: false, motivo: "obra em andamento" + (t ? " (TVO " + t.split("-").reverse().join("/") + ")" : "") };
    if (t && t > hoje) return { pode: false, motivo: "aguardando TVO de " + t.split("-").reverse().join("/") };
    return { pode: true, motivo: "sem obra em andamento" };
  };
}

/* ---------------- PNG (zlib do Node, sem dependência) ---------------- */
function lerPng(buf) {
  if (!buf || buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) throw new Error("Imagem não é PNG.");
  let pos = 8, w = 0, h = 0, prof = 0, tipo = 0, pal = null, trns = null;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), t = buf.toString("ascii", pos + 4, pos + 8), d = buf.subarray(pos + 8, pos + 8 + len);
    if (t === "IHDR") { w = d.readUInt32BE(0); h = d.readUInt32BE(4); prof = d[8]; tipo = d[9]; if (d[12]) throw new Error("PNG entrelaçado não suportado."); }
    else if (t === "PLTE") pal = d;
    else if (t === "tRNS") trns = d;
    else if (t === "IDAT") idat.push(d);
    else if (t === "IEND") break;
    pos += 12 + len;
  }
  if (prof !== 8) throw new Error("PNG com profundidade " + prof + " não suportado.");
  const canais = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[tipo];
  if (!canais) throw new Error("PNG tipo " + tipo + " não suportado.");
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const lin = w * canais, out = Buffer.alloc(w * h * canais);
  let ant = Buffer.alloc(lin);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (lin + 1)], src = raw.subarray(y * (lin + 1) + 1, (y + 1) * (lin + 1)), cur = out.subarray(y * lin, (y + 1) * lin);
    for (let x = 0; x < lin; x++) {
      const a = x >= canais ? cur[x - canais] : 0, b = ant[x], c = x >= canais ? ant[x - canais] : 0;
      let v = src[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[x] = v & 255;
    }
    ant = cur;
  }
  const rgb = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    if (tipo === 2 || tipo === 6) { rgb[i * 3] = out[i * canais]; rgb[i * 3 + 1] = out[i * canais + 1]; rgb[i * 3 + 2] = out[i * canais + 2]; }
    else if (tipo === 3) { const k = out[i] * 3; rgb[i * 3] = pal[k]; rgb[i * 3 + 1] = pal[k + 1]; rgb[i * 3 + 2] = pal[k + 2]; }
    else { rgb[i * 3] = rgb[i * 3 + 1] = rgb[i * 3 + 2] = out[i * canais]; }
  }
  void trns;
  return { w, h, rgb };
}
const CRC = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
function crc32(b) { let c = -1; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function bloco(tipo, dados) {
  const l = Buffer.alloc(4); l.writeUInt32BE(dados.length);
  const td = Buffer.concat([Buffer.from(tipo, "ascii"), dados]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td));
  return Buffer.concat([l, td, c]);
}
function gravarPng(w, h, rgb) {
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  const raw = Buffer.alloc(h * (w * 3 + 1));
  for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), bloco("IHDR", ih), bloco("IDAT", zlib.deflateSync(raw)), bloco("IEND", Buffer.alloc(0))]);
}
// Desenha o círculo do raio de 5 m (amarelo) para o Claude ver o que está sendo analisado.
function comCirculo(img, rpx) {
  const rgb = Buffer.from(img.rgb), cx = img.w / 2, cy = img.h / 2;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
    if (Math.abs(d - rpx) < 1.2) { const i = (y * img.w + x) * 3; rgb[i] = 255; rgb[i + 1] = 230; rgb[i + 2] = 0; }
  }
  return gravarPng(img.w, img.h, rgb);
}

/* ---------------- Métricas de cor no círculo de 5 m ---------------- */
function hsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) { if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
  return { h, s: mx ? d / mx : 0, v: mx / 255 };
}
function metricas(img, rpx) {
  const { w, h, rgb } = img, cx = w / 2, cy = h / 2;
  let n = 0, verde = 0, arenoso = 0, telha = 0, cinza = 0, escuro = 0, terra = 0, somaL = 0, somaL2 = 0, grad = 0, gradH = 0, gradV = 0;
  const lum = (x, y) => { const i = (y * w + x) * 3; return 0.299 * rgb[i] + 0.587 * rgb[i + 1] + 0.114 * rgb[i + 2]; };
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) > rpx) continue;
    const i = (y * w + x) * 3, R = rgb[i], G = rgb[i + 1], B = rgb[i + 2];
    const { h: hu, s, v } = hsv(R, G, B), L = lum(x, y);
    n++; somaL += L; somaL2 += L * L;
    const exg = 2 * G - R - B;
    if (exg > 20 && G >= R && G >= B) verde++;
    else if (v < 0.22) escuro++;
    else if (s < 0.13 && v > 0.45) cinza++;                                   // laje, fibrocimento, metálica, concreto
    else if ((hu < 25 || hu > 345) && s > 0.42 && v > 0.35) telha++;          // telha cerâmica: vermelho-laranja saturado
    else if (hu >= 20 && hu <= 55 && s < 0.42 && v > 0.55) arenoso++;         // solo arenoso claro (bege)
    else if (hu < 40 || hu > 340) terra++;                                     // terra avermelhada / revolvida
    const gx = lum(x + 1, y) - lum(x - 1, y), gy = lum(x, y + 1) - lum(x, y - 1);
    const g = Math.hypot(gx, gy);
    if (g > 40) { grad++; if (Math.abs(gx) > 3 * Math.abs(gy)) gradV++; else if (Math.abs(gy) > 3 * Math.abs(gx)) gradH++; }
  }
  const pct = (k) => n ? Math.round(1000 * k / n) / 10 : 0;
  const media = n ? somaL / n : 0;
  return {
    verde: pct(verde), arenoso: pct(arenoso), telha: pct(telha), cinza: pct(cinza), terra: pct(terra), escuro: pct(escuro),
    textura: n ? Math.round(Math.sqrt(Math.max(0, somaL2 / n - media * media))) : 0,
    bordas: pct(grad), retas: grad ? Math.round(100 * (gradH + gradV) / grad) : 0, pixels: n
  };
}
// Regra rápida: quase tudo verde e nada de telha/cobertura = vegetação, sem chamar o Claude.
function regraRapida(m) {
  if (m.verde >= 70 && m.telha < 3 && m.cinza < 5) return { classe: "vegetacao", confianca: 0.9, descricao: "Lote coberto de vegetação no raio de 5 m." };
  return null;
}

/* ---------------- Classes e grupos ---------------- */
const CLASSES = ["vegetacao", "solo_arenoso", "terraplanagem", "terra_revolvida", "telhado_ceramica", "cobertura_laje_metalica", "construcao_em_andamento", "indefinido"];
// 13/12/2026: regra única em js/engenharia/construcao-regra.js (servidor e navegador).
const ConstrucaoRegra = require("../../js/engenharia/construcao-regra.js");
const { GRUPO_DA_CLASSE, grupoDaVistoria } = ConstrucaoRegra;
// 12/12/2026: a foto da Esri costuma ter 1 a 3 anos no interior. fotoAntiga só marca o aviso na tela;
// a classificação segue o que a análise enxerga (pedido do usuário).
function mesesEntre(ym, iso) {
  const a = String(ym || "").match(/^(\d{4})-(\d{2})/), b = String(iso || "").match(/^(\d{4})-(\d{2})/);
  return a && b ? (Number(b[1]) - Number(a[1])) * 12 + (Number(b[2]) - Number(a[2])) : null;
}
function fotoAntiga(analise, hoje) {
  if (!analise || !analise.fotoEm) return false;
  const m = mesesEntre(analise.fotoEm, hoje || analise.em);
  return m != null && m > MESES_FOTO;
}
function grupoFinal(analise, vistoria) { return ConstrucaoRegra.grupoFinal(analise, vistoria, MAX_FALHAS); }

/* ---------------- Claude: classifica a imagem ---------------- */
const SISTEMA_IMG = `Você analisa imagens de satélite (vista de cima) de lotes de loteamentos no interior de São Paulo para saber se o lote já tem construção.
A imagem tem 24 x 24 metros e o centro é o ponto do lote. O círculo amarelo marca o raio de 5 metros: classifique o que está DENTRO do círculo.
Classes:
- vegetacao: grama, mato, árvores (verde).
- solo_arenoso: solo exposto claro, bege ou arenoso, sem sinais de obra.
- terraplanagem: terreno nivelado e raspado pela máquina, superfície lisa e uniforme, cor de terra limpa, às vezes com marcas retas de esteira/lâmina e bordas de corte (preparo para construir).
- terra_revolvida: terra mexida, irregular e granulada, montes de terra ou entulho, valas de alicerce (sem cobertura).
- telhado_ceramica: telhado de telha cerâmica (vermelho/laranja), com formas retangulares, cumeeira e sombra projetada.
- cobertura_laje_metalica: laje de concreto, telha de fibrocimento ou metálica (cinza/branco), forma retangular com bordas retas e sombra.
- construcao_em_andamento: paredes, blocos, colunas ou estrutura sem cobertura completa.
- indefinido: imagem sem nitidez, nuvem, sombra forte ou não dá para afirmar.
Diferencie telha de terra revolvida: telha tem cor uniforme, bordas retas, formas geométricas e sombra; terra revolvida é irregular, granulada, sem formas retas e sem sombra de volume.
Diferencie terraplanagem de solo arenoso: terraplanagem tem superfície lisa e nivelada, com marcas de máquina e bordas de corte; solo arenoso natural é claro e não mostra sinais de máquina.
Padrões ensinados pela equipe (exemplos conferidos no local):
- SEM construção: terra mexida, irregular e granulada, sem forma reta e sem sombra; ou grama/mato baixo dentro do círculo. Casa no lote vizinho, FORA do círculo, não conta.
- TERRAPLANAGEM: terra limpa e nivelada, com marca de máquina, valeta ou corte reto atravessando o lote, sem parede nem cobertura.
- COM construção: cobertura de cor uniforme (telha laranja, laje ou telha cinza/branca) com bordas retas e sombra, ou paredes formando cômodos, ocupando parte do círculo. Se um telhado ou laje entra no círculo, é construção, mesmo que o resto do círculo seja grama ou quintal.
Use também as métricas de cor do círculo (porcentagens de pixels), mas confie no que você vê na imagem.`;
const SCHEMA_IMG = { type: "object", additionalProperties: false, required: ["classe", "confianca", "descricao"], properties: {
  classe: { type: "string", enum: CLASSES },
  confianca: { type: "number", description: "0 a 1" },
  descricao: { type: "string", description: "O que você vê no raio de 5 m, em até 15 palavras" }
} };
// 12/12/2026: a equipe ensina. Cada lote marcado à mão (Tem / Sem construção) que contraria o que a análise viu vira
// uma lição para as próximas análises. Marcação "Tem construção" sobre foto antiga não entra: a foto não mostra a casa,
// então ela ensinaria errado (o erro ali é a data da foto, não a leitura da imagem).
const NOME_CLASSE = { vegetacao: "vegetação", solo_arenoso: "solo arenoso", terraplanagem: "terraplanagem", terra_revolvida: "terra revolvida", telhado_ceramica: "telhado cerâmico", cobertura_laje_metalica: "laje/cobertura metálica", construcao_em_andamento: "construção em andamento", indefinido: "indefinido" };
const MOTIVOS_MANUAL = {
  verde: { rot: "predominantemente verde (mato/grama) dentro do círculo", dica: "Se o verde predomina dentro do círculo, é Sem construção, mesmo com terra exposta nas bordas." },
  so_terraplanagem: { rot: "somente terraplanagem / terra mexida, sem obra", dica: "Terra mexida ou terraplanagem sem parede nem cobertura não é construção." },
  vizinho: { rot: "o raio de 5 m pegou a construção do lote vizinho", dica: "Olhe só o centro do círculo: telhado que só encosta na borda é do vizinho e não conta." },
  foto_antiga: { rot: "foto do satélite antiga (a casa é mais nova)", dica: "" },
  telhado: { rot: "telhado/laje visível dentro do círculo", dica: "Telhado ou laje dentro do círculo é construção, mesmo pequeno." },
  maquina: { rot: "marca de máquina / corte de terra no lote", dica: "Marca de máquina e corte reto no lote indicam terraplanagem." },
  outro: { rot: "outro motivo", dica: "" }
};
function licoesDaEquipe(lotes, hoje) {
  const L = [], dicas = {};
  Object.values(lotes || {}).forEach((a) => {
    if (!a || !a.manual || !a.classe || !a.descricao || a.manual.inconclusivo || a.manual.grupo === "confirmar") return;
    const g = a.manual.grupo, gAna = GRUPO_DA_CLASSE[a.classe] || "confirmar";
    if (g === gAna) return;
    if ((g === "construcao" || g === "quente") && fotoAntiga(a, hoje)) return;
    if (a.manual.motivo === "foto_antiga") return;
    const M = MOTIVOS_MANUAL[a.manual.motivo];
    const porque = M ? " Motivo: " + (a.manual.motivo === "outro" ? "" : M.rot) + (a.manual.detalhe ? (a.manual.motivo === "outro" ? "" : " · ") + "\"" + String(a.manual.detalhe).slice(0, 160) + "\"" : "") + "." : "";
    if (M && M.dica) dicas[a.manual.motivo] = M.dica;
    L.push({ em: a.manual.em || "", t: "- Imagem descrita como \"" + String(a.descricao).slice(0, 140) + "\" (você classificou " + (NOME_CLASSE[a.classe] || a.classe) + ", métricas verde " + ((a.metricas || {}).verde ?? "?") + "%, arenoso " + ((a.metricas || {}).arenoso ?? "?") + "%, terra " + ((a.metricas || {}).terra ?? "?") + "%): a equipe conferiu e o lote " + (g === "construcao" ? "TEM construção" : g === "quente" ? "NÃO tem construção, mas está com TERRAPLANAGEM (preparo para construir)" : "NÃO tem construção") + "." + porque });
  });
  L.sort((x, y) => String(y.em).localeCompare(String(x.em)));
  if (!L.length) return "";
  return "Correções feitas pela equipe em lotes já analisados (aprenda com elas e use em casos parecidos):\n" + L.slice(0, 20).map((x) => x.t).join("\n") +
    "\nQuando o caso for parecido com uma correção \"NÃO tem construção\", use vegetacao ou solo_arenoso; parecido com \"TERRAPLANAGEM\", use terraplanagem; parecido com \"TEM construção\", use a classe de cobertura ou construção." +
    (Object.keys(dicas).length ? "\nRegras tiradas dos motivos da equipe:\n" + Object.values(dicas).map((d) => "- " + d).join("\n") : "");
}

async function classificarComClaude(api, pngComCirculo, m, licoes) {
  const r = await api.beta.messages.create({
    model: MODELO, max_tokens: 1500,
    betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA_IMG } },
    system: [{ type: "text", text: SISTEMA_IMG, cache_control: { type: "ephemeral" } }].concat(licoes ? [{ type: "text", text: licoes }] : []),
    messages: [{ role: "user", content: [
      { type: "image", source: { type: "base64", media_type: "image/png", data: pngComCirculo.toString("base64") } },
      { type: "text", text: "Métricas do círculo de 5 m (% dos pixels): verde " + m.verde + ", solo claro/arenoso " + m.arenoso + ", vermelho-laranja saturado (telha?) " + m.telha + ", cinza/branco (laje/fibrocimento?) " + m.cinza + ", terra avermelhada " + m.terra + ", escuro/sombra " + m.escuro + "; textura " + m.textura + ", bordas " + m.bordas + "% (das quais " + m.retas + "% retas). Classifique." }
    ] }]
  });
  const u = r.usage || {};
  const custo = ((u.input_tokens || 0) * PRECO.in + (u.output_tokens || 0) * PRECO.out + (u.cache_read_input_tokens || 0) * PRECO.cacheLe + (u.cache_creation_input_tokens || 0) * PRECO.cacheGrava) / 1e6;
  if (r.stop_reason === "refusal") return { classe: "indefinido", confianca: 0, descricao: "Análise recusada; confira no mapa.", custo };
  let o = {};
  try { o = JSON.parse((r.content || []).filter((b) => b.type === "text").map((b) => b.text).join("")); } catch (e) { o = {}; }
  const classe = CLASSES.includes(o.classe) ? o.classe : "indefinido";
  return { classe, confianca: Math.max(0, Math.min(1, Number(o.confianca) || 0)), descricao: String(o.descricao || "").slice(0, 160), custo };
}

/* ---------------- Imagem da Esri ---------------- */
// 11/12/2026: o "export" do World_Imagery passou a responder 500. Os ladrilhos (tile) em cache seguem no ar:
// baixa os ladrilhos em volta do ponto, junta, recorta 24 x 24 m centrados no lote e reamostra para 256 x 256.
const jpeg = require("jpeg-js");
const urlLadrilho = (z, x, y) => "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/" + z + "/" + y + "/" + x;
function pixelGlobal(lat, lng, z) {
  const n = 256 * Math.pow(2, z), sen = Math.sin(lat * Math.PI / 180);
  return { x: (lng + 180) / 360 * n, y: (0.5 - Math.log((1 + sen) / (1 - sen)) / (4 * Math.PI)) * n };
}
async function baixarLadrilho(z, x, y) {
  const r = await fetch(urlLadrilho(z, x, y), { headers: { Accept: "image/jpeg,image/png" } });
  if (!r.ok) { let t = ""; try { t = (await r.text()).replace(/\s+/g, " ").slice(0, 150); } catch (e) {} throw new Error("Esri " + r.status + (t ? ": " + t : "")); }
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.readUInt32BE(0) === 0x89504e47) { const p = lerPng(buf); return { w: p.w, h: p.h, rgb: p.rgb }; }
  const j = jpeg.decode(buf, { useTArray: true, formatAsRGBA: false, maxMemoryUsageInMB: 64 });
  return { w: j.width, h: j.height, rgb: Buffer.from(j.data.buffer, j.data.byteOffset, j.data.length) };
}
// Ladrilho "sem dados" da Esri: cinza claro quase sem cor ("Map data not yet available"). Imagem real tem cor.
function semDados(img) {
  let s = 0, s2 = 0, sat = 0, k = 0; const n = img.w * img.h;
  for (let i = 0; i < n; i += 7, k++) {
    const r = img.rgb[i * 3], g = img.rgb[i * 3 + 1], b = img.rgb[i * 3 + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const L = 0.299 * r + 0.587 * g + 0.114 * b; s += L; s2 += L * L; sat += mx ? (mx - mn) / mx : 0;
  }
  const m = s / k;
  return sat / k < 0.04 && Math.sqrt(Math.max(0, s2 / k - m * m)) < 14;
}
async function imagemEm(lat, lng, z) {
  const mpp = 156543.03392 * Math.cos(lat * Math.PI / 180) / Math.pow(2, z);
  const meio = (LADO_M / 2) / mpp, c = pixelGlobal(lat, lng, z);
  const x0 = c.x - meio, y0 = c.y - meio, x1 = c.x + meio, y1 = c.y + meio;
  const tx0 = Math.floor(x0 / 256), ty0 = Math.floor(y0 / 256), tx1 = Math.floor(x1 / 256), ty1 = Math.floor(y1 / 256);
  const tiles = new Map(), pedidos = [];
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) pedidos.push(baixarLadrilho(z, tx, ty).then((t) => tiles.set(tx + "," + ty, t)));
  await Promise.all(pedidos);
  if ([...tiles.values()].every(semDados)) return null;
  const amostra = (gx, gy) => {
    const tx = Math.floor(gx / 256), ty = Math.floor(gy / 256), t = tiles.get(tx + "," + ty);
    if (!t) return [0, 0, 0];
    const px = Math.min(t.w - 1, Math.max(0, Math.floor(gx - tx * 256))), py = Math.min(t.h - 1, Math.max(0, Math.floor(gy - ty * 256))), i = (py * t.w + px) * 3;
    return [t.rgb[i], t.rgb[i + 1], t.rgb[i + 2]];
  };
  // Reamostragem bilinear para PX x PX.
  const rgb = Buffer.alloc(PX * PX * 3), passo = (x1 - x0) / PX;
  for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) {
    const gx = x0 + (x + 0.5) * passo - 0.5, gy = y0 + (y + 0.5) * passo - 0.5;
    const fx = Math.floor(gx), fy = Math.floor(gy), ax = gx - fx, ay = gy - fy;
    const a = amostra(fx, fy), b = amostra(fx + 1, fy), cc = amostra(fx, fy + 1), d = amostra(fx + 1, fy + 1), o = (y * PX + x) * 3;
    for (let k = 0; k < 3; k++) rgb[o + k] = Math.round(a[k] * (1 - ax) * (1 - ay) + b[k] * ax * (1 - ay) + cc[k] * (1 - ax) * ay + d[k] * ax * ay);
  }
  return { w: PX, h: PX, rgb, zoom: z };
}
async function baixarImagem(lat, lng) {
  const tenta = async (z) => { try { return await imagemEm(lat, lng, z); } catch (e) { if (z > ZOOM) return null; throw e; } };
  const img = (await tenta(ZOOM + 1)) || (await tenta(ZOOM)) || (await tenta(ZOOM - 1));
  if (!img) throw new Error("Sem imagem de satélite da Esri neste ponto.");
  return img;
}

// 12/12/2026: data da foto da Esri no ponto (metadados do World Imagery, pela versão mais recente do Wayback).
// Sem resposta, devolve "" e a análise segue como antes.
const WAYBACK_CFG = "https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json";
let metaUrl = null, metaEm = 0, metaData = "";
async function urlMetadados() {
  if (metaUrl && Date.now() - metaEm < 24 * 3600e3) return metaUrl;
  const r = await fetch(WAYBACK_CFG, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error("Wayback " + r.status);
  const cfg = await r.json();
  // O número da versão não segue a data: a mais recente sai da data no título ("World Imagery (Wayback 2026-11-18)").
  const dataDe = (x) => ((String(cfg[x].itemTitle || "").match(/(\d{4}-\d{2}-\d{2})/) || [])[1] || "");
  const k = Object.keys(cfg).filter((x) => cfg[x] && cfg[x].metadataLayerUrl).sort((a, b) => dataDe(b).localeCompare(dataDe(a)))[0];
  if (!k) throw new Error("Wayback sem metadados");
  metaUrl = cfg[k].metadataLayerUrl; metaEm = Date.now(); metaData = dataDe(k);
  return metaUrl;
}
// 13/12/2026: data da versão mais nova do World Imagery (Wayback). Muda quando a Esri publica fotos novas.
async function versaoWayback(forcar) {
  if (forcar) metaEm = 0;
  await urlMetadados();
  return metaData;
}
async function dataDaFoto(lat, lng, zoom) {
  try {
    const base = await urlMetadados();
    const camada = Math.max(0, Math.min(13, 23 - (Number(zoom) || ZOOM)));
    const q = new URLSearchParams({ f: "json", where: "1=1", outFields: "SRC_DATE2,SRC_DATE,SRC_RES", returnGeometry: "false",
      geometry: JSON.stringify({ x: lng, y: lat, spatialReference: { wkid: 4326 } }), geometryType: "esriGeometryPoint", spatialRel: "esriSpatialRelIntersects", inSR: "4326" });
    const r = await fetch(base + "/" + camada + "/query?" + q.toString(), { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return "";
    const j = await r.json();
    const at = j && Array.isArray(j.features) && j.features[0] && j.features[0].attributes;
    if (!at) return "";
    if (at.SRC_DATE2 != null && Number.isFinite(Number(at.SRC_DATE2))) return new Date(Number(at.SRC_DATE2)).toISOString().slice(0, 7);
    const d = String(at.SRC_DATE || "").replace(/\D/g, "");
    return d.length >= 6 ? d.slice(0, 4) + "-" + d.slice(4, 6) : "";
  } catch (e) { console.warn("[financiamento-potencial] data da foto: " + ((e && e.message) || e)); return ""; }
}

/* ---------------- Valor presente da quitação (Sienge) ---------------- */
// Mesmo número do KPI "Quitação (VP)" da ficha do cliente: /total-current-debit-balance (totalCurrentDebitBalanceValue).
// Usuário e senha da API do Sienge ficam nas variáveis da Vercel, nunca no código.
const SIENGE_BASE = "https://api.sienge.com.br/mouraleite/public/api/v1";
function siengeAuth() { return "Basic " + Buffer.from((process.env.SIENGE_API_USER || "") + ":" + (process.env.SIENGE_API_PASSWORD || "")).toString("base64"); }
async function vpDoSienge(doc, titulo) {
  const d = String(doc || "").replace(/\D/g, "");
  if (d.length !== 11 && d.length !== 14) throw new Error("Cliente sem CPF/CNPJ no cadastro do Sienge.");
  const url = SIENGE_BASE + "/total-current-debit-balance?" + (d.length === 14 ? "cnpj=" : "cpf=") + d + (titulo ? "&receivableBillsIds=" + encodeURIComponent(titulo) : "");
  let ult;
  for (let i = 0; i < 3; i++) {
    const r = await fetch(url, { headers: { Authorization: siengeAuth(), Accept: "application/json" } });
    if (r.status === 429 || r.status >= 500) { ult = new Error("Sienge " + r.status); await new Promise((ok) => setTimeout(ok, 1500 * (i + 1))); continue; }
    if (!r.ok) throw new Error("Sienge " + r.status);
    const j = await r.json().catch(() => ({}));
    const v = j && Array.isArray(j.results) && j.results.length ? j.results[0].totalCurrentDebitBalanceValue : j && j.totalCurrentDebitBalanceValue;
    if (v == null || !Number.isFinite(Number(v))) throw new Error("Sienge sem saldo para o título.");
    return r2(v);
  }
  throw ult || new Error("Sienge indisponível.");
}

/* ---------------- Dados ---------------- */
async function lerConfig(chave) {
  const r = await db().from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
  const v = lerJson(r && r.data ? r.data.valor : null);
  return v && typeof v === "object" ? v : null;
}
async function gravarConfig(chave, valor) {
  const r = await db().from("configuracoes").upsert({ chave, valor }, { onConflict: "chave" });
  if (r && r.error) throw new Error(r.error.message);
}
async function todas(q) {
  const out = [];
  for (let de = 0; de < 50000; de += 1000) {
    const r = await q().range(de, de + 999);
    if (r.error) throw r.error;
    out.push(...(r.data || []));
    if (!r.data || r.data.length < 1000) break;
  }
  return out;
}

// Lotes candidatos: ativos, em empreendimento liberado e com ponto no KMZ.
async function montar() {
  const hoje = hojeSP();
  const [kmz, obras, acomp, salvo, vist] = await Promise.all([
    todas(() => db().from("kmz_coordinates").select("id, placemarks").order("id")),
    lerConfig("crm_obras_andamento"), lerConfig("crm_engenharia_acompanhamento_obra"), lerConfig(CHAVE),
    todas(() => db().from("vistorias").select("cost_center_id, unidade, respostas_formulario, enviado_em, criado_em, is_test").order("id"))
  ]);
  const pode = liberados(obras, acomp, hoje);
  const pontos = new Map(kmz.map((k) => [String(k.id), pontosDoKmz(k.placemarks, k.id)]));
  const emps = kmz.map((k) => String(k.id)).map((cc) => Object.assign({ cc }, pode(cc)));
  const ccs = emps.filter((e) => e.pode).map((e) => e.cc);
  const est = ccs.length ? await todas(() => db().from("estoque_comercial")
    .select("enterprise_id, enterprise_name, name, customer_id, customer_name, rel_fin, present_debit_balance, kpi_vencidas, receivable_bill_id, customer_doc")
    .in("enterprise_id", ccs).in("rel_fin", ["adimplente", "inadimplente"]).order("enterprise_id").order("name")) : [];
  // Última vistoria de campo com estágio, por lote.
  const ultVist = new Map();
  vist.filter((v) => !v.is_test && v.respostas_formulario && v.respostas_formulario.estagioObra).forEach((v) => {
    const k = String(v.cost_center_id) + "|" + chaveLote(v.unidade, v.cost_center_id);
    const em = String(v.enviado_em || v.criado_em || "");
    const a = ultVist.get(k);
    if (!a || em > a.em) ultVist.set(k, { estagio: v.respostas_formulario.estagioObra, em: em.slice(0, 10) });
  });
  const lotes = (salvo && salvo.lotes) || {};
  let semPonto = 0;
  const linhas = [];
  est.forEach((e) => {
    const cc = String(e.enterprise_id), lote = chaveLote(e.name, cc), p = (pontos.get(cc) || new Map()).get(lote);
    if (!p) { semPonto++; return; }
    const k = cc + "|" + lote, a = lotes[k] || null, v = ultVist.get(k) || null;
    const g = grupoFinal(a, v, hoje);
    const vp = a && a.vp && Number.isFinite(Number(a.vp.valor)) ? a.vp : null;
    linhas.push({
      chave: k, cc, empreendimento: e.enterprise_name || cc, lote: e.name, clienteId: e.customer_id ? String(e.customer_id) : "", cliente: e.customer_name || "",
      situacao: e.rel_fin, valorPresente: vp ? r2(vp.valor) : r2(e.present_debit_balance), vpQuitacao: !!vp, vpEm: vp ? vp.em : "", saldoNominal: r2(e.present_debit_balance), doc: e.customer_doc || "", vencido: r2(e.kpi_vencidas), titulo: e.receivable_bill_id ? String(e.receivable_bill_id) : "",
      lat: p.lat, lng: p.lng, grupo: g.grupo, fonte: g.fonte,
      analise: a ? { classe: a.classe || "", confianca: a.confianca || 0, descricao: a.descricao || "", em: a.em || "", metricas: a.metricas || null, manual: a.manual || null, validado: a.validado || null, revisar: a.revisar || null, grupoSat: a.classe ? GRUPO_DA_CLASSE[a.classe] || "confirmar" : "", fotoEm: a.fotoEm || "", semData: !!(a.classe && !("fotoEm" in a)), zoom: a.zoom || 0 } : null,
      vpFalhouHoje: !!(a && a.vpFalha && a.vpFalha.em === hoje && !/no estoque/.test(a.vpFalha.motivo || "")),
      falha: a && a.falha ? { em: a.falha.em || "", n: a.falha.n || 0, motivo: a.falha.motivo || "" } : null,
      vistoria: v
    });
  });
  return { hoje, emps, linhas, semPonto, lotes, salvo };
}

// Entra na fila: sem análise válida, sem marcação manual, não falhou hoje e não esgotou as tentativas.
function naFila(l, hoje) {
  if (l.analise && l.analise.manual) return false;
  // Análise de antes da data da foto (12/12/2026), dada como sem construção: só busca a data da foto (sem IA).
  if (l.analise && l.analise.semData && l.fonte === "satelite" && l.grupo === "sem_construcao" && !(l.falha && l.falha.em === hoje)) return true;
  if (l.analise && l.analise.classe && !vencida(l.analise, hoje)) return false;
  if (l.falha && (l.falha.n >= MAX_FALHAS || l.falha.em === hoje)) return false;
  return true;
}
const vpVencido = (l, hoje) => !l.vpQuitacao || !l.vpEm || (Date.parse(hoje) - Date.parse(String(l.vpEm).slice(0, 10))) / 864e5 > VP_DIAS;
function vencida(a, hoje) {
  if (!a || !a.em) return true;
  return (Date.parse(hoje) - Date.parse(a.em.slice(0, 10))) / 864e5 > VALIDADE_DIAS;
}

async function lista() {
  const [{ hoje, emps, linhas, semPonto, salvo }, rot] = await Promise.all([montar(), lerConfig(CHAVE_ROTINA).catch(() => null)]);
  const tot = {};
  ["sem_construcao", "quente", "confirmar", "construcao", "pendente"].forEach((g) => { tot[g] = { qtd: 0, valorPresente: 0 }; });
  linhas.forEach((l) => { const t = tot[l.grupo] || (tot[l.grupo] = { qtd: 0, valorPresente: 0 }); t.qtd++; t.valorPresente = r2(t.valorPresente + l.valorPresente); });
  const pendentes = linhas.filter((l) => naFila(l, hoje)).length;
  const semImagem = linhas.filter((l) => l.fonte === "sem_imagem").length;
  const analisados = linhas.filter((l) => l.analise && l.analise.classe).length;
  const vpPendentes = linhas.filter((l) => vpVencido(l, hoje)).length;
  linhas.forEach((l) => { delete l.doc; });
  return {
    hoje, linhas, totais: tot, semPonto, pendentes, semImagem, analisados, vpPendentes, vpCalculados: linhas.filter((l) => l.vpQuitacao).length,
    empreendimentos: emps.map((e) => ({ cc: e.cc, pode: e.pode, motivo: e.motivo })),
    atualizadoEm: (salvo && salvo.atualizadoEm) || "", custoTotalUsd: (salvo && salvo.custoUsd) || 0, raioM: RAIO_M, ladoM: LADO_M,
    rotina: rot ? { waybackData: rot.waybackData || "", conferidoEm: rot.conferidoEm || "", varrendo: !!rot.varrendo } : null
  };
}

async function analisar(corpo, email, criarApi) {
  const limite = Math.max(1, Math.min(16, Number(corpo.limite) || 12));
  const { hoje, linhas } = await montar();
  const forcar = Array.isArray(corpo.chaves) ? new Set(corpo.chaves.map(String).slice(0, 16)) : null;
  const fila = linhas.filter((l) => forcar ? forcar.has(l.chave) : naFila(l, hoje)).slice(0, limite);
  let api = null, custo = 0;
  const res = {};
  let licoes = "";
  try { licoes = licoesDaEquipe(((await lerConfig(CHAVE)) || {}).lotes, hoje); } catch (e) { licoes = ""; }
  const um = async (l) => {
    try {
      if (!forcar && l.analise && l.analise.semData) {
        const fotoEm = await dataDaFoto(l.lat, l.lng, l.analise.zoom || ZOOM);
        res[l.chave] = { soData: true, fotoEm, em: hoje };
        return;
      }
      const img = await baixarImagem(l.lat, l.lng);
      const fotoP = dataDaFoto(l.lat, l.lng, img.zoom);
      const rpx = RAIO_M / (LADO_M / img.w);
      const m = metricas(img, rpx);
      let o = regraRapida(m);
      if (!o) {
        if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY ausente");
        api = api || criarApi();
        o = await classificarComClaude(api, comCirculo(img, rpx), m, licoes);
        custo += o.custo || 0;
      }
      res[l.chave] = { classe: o.classe, grupo: GRUPO_DA_CLASSE[o.classe] || "confirmar", confianca: r2(o.confianca), descricao: o.descricao, metricas: m, em: hoje, fonte: "esri", zoom: img.zoom, fotoEm: await fotoP };
    } catch (e) {
      console.warn("[financiamento-potencial] " + l.chave + ": " + ((e && e.message) || e));
      res[l.chave] = { erro: String((e && e.message) || e).slice(0, 120) };
    }
  };
  for (let i = 0; i < fila.length; i += 4) await Promise.all(fila.slice(i, i + 4).map(um));
  // Relê antes de gravar (outra pessoa pode ter marcado algo enquanto analisava).
  const atual = (await lerConfig(CHAVE)) || {};
  const lotes = atual.lotes || {};
  let ok = 0, erros = 0;
  const mudancas = [];
  Object.keys(res).forEach((k) => {
    const ant = lotes[k] || {};
    if (res[k].erro) {
      erros++;
      // Guarda a falha: a fila pula o lote hoje e, com 3 falhas, ele vira "Sem imagem" (não trava os outros).
      const n = (ant.falha ? Number(ant.falha.n) || 0 : 0) + 1;
      lotes[k] = Object.assign({}, ant, { falha: { em: hoje, n, motivo: res[k].erro } });
      return;
    }
    ok++;
    if (res[k].soData) { lotes[k] = Object.assign({}, ant, { fotoEm: res[k].fotoEm }); return; }
    const novo = Object.assign({}, res[k]);
    if (ant.manual) novo.manual = ant.manual;
    if (ant.vp) novo.vp = ant.vp;
    if (corpo.rotina) {
      // 13/12/2026: foto nova da Esri (rotina diária). A conferência humana fica; se a leitura nova muda o grupo
      // que valia, o lote volta para "a validar" com o selo "Foto nova".
      if (ant.validado) novo.validado = ant.validado;
      const antes = ant.manual && ant.manual.grupo ? ant.manual.grupo : ant.classe ? GRUPO_DA_CLASSE[ant.classe] || "confirmar" : "";
      const depois = novo.grupo || "confirmar";
      if (antes && antes !== depois) {
        novo.revisar = { em: new Date().toISOString(), de: antes, para: depois, fotoEm: novo.fotoEm || "", fotoAntes: ant.fotoEm || "" };
        mudancas.push({ chave: k, de: antes, para: depois, fotoEm: novo.fotoEm || "" });
      } else if (ant.revisar) novo.revisar = ant.revisar;
    }
    lotes[k] = novo;
  });
  if (custo) await require("../../lib/claude-uso").registrar("satelite", { usd: custo });
  await gravarConfig(CHAVE, { lotes, atualizadoEm: new Date().toISOString(), por: email, custoUsd: r2((Number(atual.custoUsd) || 0) + custo) });
  console.log("[financiamento-potencial] " + JSON.stringify({ email, analisados: ok, erros, custo_usd: Math.round(custo * 1e5) / 1e5 }));
  const primeiroErro = Object.values(res).map((x) => x.erro).find(Boolean) || "";
  return { analisados: ok, erros, mudancas, custoUsd: Math.round(custo * 1e4) / 1e4, erro: primeiroErro, falta: Math.max(0, linhas.filter((l) => naFila(l, hoje)).length - ok - erros) };
}

// 11/12/2026: valor presente da quitação no Sienge, em lotes de até 25 (3 por vez); vale 30 dias.
async function calcularVp(corpo, email) {
  const limite = Math.max(1, Math.min(25, Number(corpo.limite) || 25));
  const { hoje, linhas } = await montar();
  const forcar = Array.isArray(corpo.chaves) ? new Set(corpo.chaves.map(String).slice(0, 25)) : null;
  const fila = linhas.filter((l) => forcar ? forcar.has(l.chave) : vpVencido(l, hoje) && !(l.vpFalhouHoje)).slice(0, limite);
  // 11/12/2026: estoque_comercial.customer_doc vem vazio; o CPF/CNPJ sai do cadastro do Sienge (só no servidor).
  const docs = new Map(), ids = [...new Set(fila.map((l) => l.clienteId).filter(Boolean))];
  for (let i = 0; i < ids.length; i += 200) {
    const r = await db().from("sienge_customers").select("id, cpf, cnpj").in("id", ids.slice(i, i + 200));
    ((r && r.data) || []).forEach((c) => { const d = String(c.cpf || "").replace(/\D/g, "") || String(c.cnpj || "").replace(/\D/g, ""); if (d) docs.set(String(c.id), d); });
  }
  const res = {};
  const um = async (l) => {
    try { res[l.chave] = { valor: await vpDoSienge(docs.get(l.clienteId) || l.doc, l.titulo), em: hoje }; }
    catch (e) { res[l.chave] = { erro: String((e && e.message) || e).slice(0, 120), em: hoje }; }
  };
  for (let i = 0; i < fila.length; i += 3) await Promise.all(fila.slice(i, i + 3).map(um));
  const atual = (await lerConfig(CHAVE)) || {};
  const lotes = atual.lotes || {};
  let ok = 0, erros = 0;
  Object.keys(res).forEach((k) => {
    const ant = lotes[k] || {};
    if (res[k].erro) { erros++; lotes[k] = Object.assign({}, ant, { vpFalha: { em: hoje, motivo: res[k].erro } }); return; }
    ok++;
    const novo = Object.assign({}, ant, { vp: res[k] }); delete novo.vpFalha;
    lotes[k] = novo;
  });
  await gravarConfig(CHAVE, Object.assign({}, atual, { lotes }));
  console.log("[financiamento-potencial] vp " + JSON.stringify({ email, ok, erros }));
  const restantes = linhas.filter((l) => vpVencido(l, hoje) && !(l.vpFalhouHoje) && !res[l.chave]).length;
  return { calculados: ok, erros, erro: (Object.values(res).find((x) => x.erro) || {}).erro || "", falta: restantes };
}

// Imagem recortada (com o círculo de 5 m) para o 👁: a mesma que foi analisada.
/* 13/12/2026: contorno dos lotes (malha do KMZ, campo "quadras") num raio de até 80 m do ponto do lote, para a
   janela do lote mostrar a demarcação dos vizinhos por cima do satélite. Cache de 10 min por empreendimento. */
const malhaCache = new Map();
function pontosDaMalha(coords) {
  return String(coords || "").trim().split(/\s+/).map((t) => { const [lng, lat] = t.split(",").map(Number); return [lat, lng]; })
    .filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
}
async function malhaDe(cc) {
  const c = malhaCache.get(cc);
  if (c && Date.now() - c.t < 6e5) return c.itens;
  const r = await db().from("kmz_coordinates").select("quadras").eq("id", cc).maybeSingle();
  if (r.error) throw r.error;
  const itens = (Array.isArray(r.data && r.data.quadras) ? r.data.quadras : []).map((q) => pontosDaMalha(q && (q.coords || q.coordinates))).filter((p) => p.length >= 2);
  malhaCache.set(cc, { t: Date.now(), itens });
  return itens;
}
// Distância em metros do ponto (lat0, lng0) até o segmento a-b (plano local, suficiente para dezenas de metros).
function distSeg(lat0, lng0, a, b) {
  const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
  const ax = (a[1] - lng0) * kx, ay = (a[0] - lat0) * ky, bx = (b[1] - lng0) * kx, by = (b[0] - lat0) * ky;
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
}
async function poligonos(corpo) {
  const cc = String(corpo.chave || "").split("|")[0].replace(/\D/g, "");
  const lat = Number(corpo.lat), lng = Number(corpo.lng);
  const raio = Math.min(80, Math.max(10, Number(corpo.raio) || 50));
  if (!cc || !Number.isFinite(lat) || !Number.isFinite(lng)) return { itens: [] };
  const itens = [];
  // 13/12/2026: "todos" = a malha inteira do empreendimento (a vista continua abrindo nos 50 m do lote).
  if (corpo.todos) return { raio, todos: true, itens: (await malhaDe(cc)).slice(0, 3000).map((p) => p.map((x) => [Math.round(x[0] * 1e7) / 1e7, Math.round(x[1] * 1e7) / 1e7])) };
  for (const p of await malhaDe(cc)) {
    let d = Infinity;
    for (let i = 0; i < p.length - 1 && d > raio; i++) d = Math.min(d, distSeg(lat, lng, p[i], p[i + 1]));
    if (d <= raio) itens.push(p.map((x) => [Math.round(x[0] * 1e7) / 1e7, Math.round(x[1] * 1e7) / 1e7]));
    if (itens.length >= 400) break;
  }
  return { raio, itens };
}

async function imagem(corpo) {
  const chave = String(corpo.chave || "").slice(0, 60);
  const { linhas } = await montar();
  const l = linhas.find((x) => x.chave === chave);
  if (!l) throw Object.assign(new Error("Lote não encontrado."), { http: 404 });
  const img = await baixarImagem(l.lat, l.lng);
  const fotoEm = await dataDaFoto(l.lat, l.lng, img.zoom);
  return { png: "data:image/png;base64," + comCirculo(img, RAIO_M / (LADO_M / img.w)).toString("base64"), zoom: img.zoom, fotoEm, mesesValida: MESES_FOTO };
}

async function marcar(corpo, email) {
  const chave = String(corpo.chave || "").slice(0, 60);
  // 13/12/2026: "inconclusivo" = nem o humano nem o satélite conseguem dizer; fica em Confirmar, mas conta como conferido.
  const inconc = corpo.grupo === "inconclusivo";
  const grupo = inconc ? "confirmar" : corpo.grupo === "sem_construcao" || corpo.grupo === "construcao" || corpo.grupo === "quente" ? corpo.grupo : corpo.grupo === "" ? "" : null;
  if (!/^\d{3,6}\|[A-Z0-9-]{1,30}$/.test(chave) || grupo === null) throw Object.assign(new Error("Pedido inválido."), { http: 400 });
  const atual = (await lerConfig(CHAVE)) || {};
  const lotes = atual.lotes || {};
  const a = Object.assign({}, lotes[chave] || {});
  if (grupo) {
    // 13/12/2026: quem contraria a avaliação diz por quê; o motivo treina as próximas análises.
    const motivo = MOTIVOS_MANUAL[corpo.motivo] ? corpo.motivo : "";
    const detalhe = String(corpo.detalhe || "").replace(/\s+/g, " ").trim().slice(0, 200);
    // Contraria = o satélite tem uma leitura clara (não "confirmar") e a marcação é outra.
    const gSist = a.classe ? GRUPO_DA_CLASSE[a.classe] || "confirmar" : "";
    const contraria = !inconc && !!gSist && gSist !== "confirmar" && gSist !== grupo;
    if (contraria && !motivo) throw Object.assign(new Error("Diga por que mudou a classificação."), { http: 400 });
    if (motivo === "outro" && detalhe.length < 5) throw Object.assign(new Error("Escreva o motivo (Outro)."), { http: 400 });
    a.manual = { grupo, por: email, em: new Date().toISOString() };
    if (motivo) a.manual.motivo = motivo;
    if (detalhe) a.manual.detalhe = detalhe;
    if (contraria) a.manual.de = gSist;
    if (inconc) a.manual.inconclusivo = true;
  } else delete a.manual;
  delete a.revisar;
  lotes[chave] = a;
  await gravarConfig(CHAVE, Object.assign({}, atual, { lotes }));
  gruposCache = null;
  return { ok: true, manual: a.manual || null };
}

// 13/12/2026 (pedido): "Validado" é só um check list de quem conferiu. Não muda a classificação
// (satélite, vistoria ou marcação continuam mandando) e não vira lição para o satélite.
async function validar(corpo, email) {
  const chave = String(corpo.chave || "").slice(0, 60);
  if (!/^\d{3,6}\|[A-Z0-9-]{1,30}$/.test(chave)) throw Object.assign(new Error("Pedido inválido."), { http: 400 });
  const atual = (await lerConfig(CHAVE)) || {};
  const lotes = atual.lotes || {};
  const a = Object.assign({}, lotes[chave] || {});
  if (corpo.desfazer) delete a.validado;
  else { a.validado = { por: email, em: new Date().toISOString(), grupo: String(corpo.grupo || "").slice(0, 30) }; delete a.revisar; }
  lotes[chave] = a;
  await gravarConfig(CHAVE, Object.assign({}, atual, { lotes }));
  return { ok: true, validado: a.validado || null };
}

// 13/12/2026: OK humano em Buscar Cliente. Qualquer usuário do Integra atesta que conferiu no satélite um lote que o
// satélite classificou como construção; grava o mesmo "validado" (só conferência: não muda a avaliação nem ensina).
async function atestar(corpo, email) {
  const chave = String(corpo.chave || "").slice(0, 60);
  if (!/^\d{3,6}\|[A-Z0-9-]{1,30}$/.test(chave)) throw Object.assign(new Error("Pedido inválido."), { http: 400 });
  const atual = (await lerConfig(CHAVE)) || {};
  const lotes = atual.lotes || {};
  const a = Object.assign({}, lotes[chave] || {});
  if (a.validado) return { ok: true, validado: a.validado, ja: true };
  if (a.manual || (GRUPO_DA_CLASSE[a.classe] || "") !== "construcao") throw Object.assign(new Error("Este lote não está como construção pelo satélite."), { http: 409 });
  a.validado = { por: email, em: new Date().toISOString(), grupo: "construcao", origem: "buscar_cliente" };
  lotes[chave] = a;
  await gravarConfig(CHAVE, Object.assign({}, atual, { lotes }));
  gruposCache = null;
  return { ok: true, validado: a.validado };
}

/* ---------------- Rota ---------------- */
function responder(res, st, obj) {
  res.statusCode = st;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}
async function lerCorpo(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") { try { return JSON.parse(req.body); } catch (e) { return {}; } }
  const partes = []; let total = 0;
  for await (const c of req) { total += c.length; if (total > 32 * 1024) throw Object.assign(new Error("Pedido grande demais."), { http: 413 }); partes.push(c); }
  try { return JSON.parse(Buffer.concat(partes).toString("utf8") || "{}"); } catch (e) { return {}; }
}
function criarApi() {
  const Anthropic = require("@anthropic-ai/sdk");
  const A = Anthropic.default || Anthropic;
  return new A({ maxRetries: 1, timeout: 30000 });
}

// 13/12/2026: mapa compacto { "cc|LOTE": [grupo, fonte, por, em] } para a fila de cobrança, Buscar cliente, ficha
// e filas de vistoria. Só chave do lote e grupo, sem dados do cliente. Cache de 10 min.
let gruposCache = null;
async function grupos() {
  if (gruposCache && Date.now() - gruposCache.em < 10 * 60e3) return gruposCache.r;
  const lotes = ((await lerConfig(CHAVE)) || {}).lotes || {};
  const out = {};
  Object.keys(lotes).forEach((k) => {
    const a = lotes[k] || {};
    const ok = a.validado && a.validado.em ? a.validado.em : "";
    if (a.manual && a.manual.grupo) out[k] = [a.manual.grupo, "manual", a.manual.por || "", a.manual.em || "", ok];
    else if (a.classe) out[k] = [GRUPO_DA_CLASSE[a.classe] || "confirmar", "satelite", "", a.em || "", ok];
  });
  const r = { grupos: out, em: new Date().toISOString() };
  gruposCache = { em: Date.now(), r };
  return r;
}

module.exports = async function handler(req, res) {
  if (String(req.method || "").toUpperCase() !== "POST") return responder(res, 405, { erro: "Use POST." });
  const email = String(req.integraEmail || "").toLowerCase();
  if (!email) return responder(res, 401, { erro: "Entre com a sua conta Microsoft da Moura Leite." });
  try {
    const corpo = await lerCorpo(req);
    if (corpo.acao === "grupos") return responder(res, 200, await grupos());
    if (corpo.acao === "atestar") return responder(res, 200, await atestar(corpo, email));
    const acesso = await require("./pergunte")._teste.acessoDe(email);
    if (!acesso.temBase(PERM)) return responder(res, 403, { erro: "Sem permissão para Financiamentos em potencial." });
    const edita = acesso.admin || acesso.temChave(PERM + "_editar");
    if (corpo.acao === "lista") return responder(res, 200, Object.assign(await lista(), { podeEditar: edita }));
    if (corpo.acao === "imagem") return responder(res, 200, await imagem(corpo));
    if (corpo.acao === "poligonos") return responder(res, 200, await poligonos(corpo));
    if (!edita) return responder(res, 403, { erro: "Sem permissão para editar (Financiamentos em potencial)." });
    if (corpo.acao === "analisar") return responder(res, 200, await analisar(corpo, email, criarApi));
    if (corpo.acao === "marcar") return responder(res, 200, await marcar(corpo, email));
    if (corpo.acao === "validar") return responder(res, 200, await validar(corpo, email));
    if (corpo.acao === "vp") return responder(res, 200, await calcularVp(corpo, email));
    return responder(res, 400, { erro: "Ação desconhecida." });
  } catch (e) {
    console.warn("[financiamento-potencial] " + ((e && e.message) || e));
    return responder(res, (e && e.http) || 500, { erro: (e && e.http) ? e.message : "Não consegui carregar agora. Tente de novo." });
  }
};
module.exports._rotina = { montar, analisar, criarApi, dataDaFoto, versaoWayback, lerConfig, gravarConfig, hojeSP, CHAVE, CHAVE_ROTINA, CHAVE_AVISO, ZOOM };
module.exports._teste = { poligonos, distSeg, pontosDaMalha, fotoAntiga, mesesEntre, dataDaFoto, chaveLote, pontosDoKmz, liberados, lerPng, gravarPng, comCirculo, metricas, regraRapida, grupoFinal, grupoDaVistoria, GRUPO_DA_CLASSE, pixelGlobal, imagemEm, baixarImagem, semDados, naFila, vpDoSienge, calcularVp, imagem, lista, analisar, marcar, validar, classificarComClaude, SCHEMA_IMG, licoesDaEquipe, grupos, MOTIVOS_MANUAL, atestar };
