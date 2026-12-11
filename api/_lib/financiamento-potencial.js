/*
 * Financiamento › Financiamentos em potencial (11/12/2026).
 * Clientes ativos (adimplentes e inadimplentes) em lotes SEM construção, de empreendimentos onde já pode construir
 * (sem obra em andamento, ou com o TVO do cliente já entregue) e que têm KMZ (o ponto do lote).
 * - Análise do satélite no raio de 5 m do ponto do lote: imagem Esri World Imagery (export de 24 x 24 m),
 *   métricas de cor no círculo e, quando não é só verde, o Claude classifica (vegetação, solo arenoso,
 *   terraplanagem, terra revolvida, telhado, laje/cobertura, construção em andamento).
 * - Grupos: sem_construcao (potencial), quente (terraplanagem), confirmar (terra revolvida / indefinido),
 *   construcao (sai da lista). Vistoria de campo e a marcação manual mandam sobre o satélite.
 * - Resultado em configuracoes "settings/financiamento_potencial" (sem migração).
 * - Permissão conferida aqui: sub_fin_finan_potencial (acessar vê; editar marca à mão e roda a análise).
 */
"use strict";

const zlib = require("zlib");
const { supabaseAdmin } = require("../../lib/supabase-admin");

const CHAVE = "settings/financiamento_potencial";
const PERM = "sub_fin_finan_potencial";
const MODELO = "claude-opus-5-5";
const RAIO_M = 5;
const LADO_M = 24;            // imagem de 24 x 24 m centrada no lote
const PX = 256;               // 256 x 256 px (~0,094 m/px): o raio de 5 m dá ~53 px
const VALIDADE_DIAS = 90;     // análise vale 90 dias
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
const GRUPO_DA_CLASSE = {
  vegetacao: "sem_construcao", solo_arenoso: "sem_construcao", terraplanagem: "quente", terra_revolvida: "confirmar",
  telhado_ceramica: "construcao", cobertura_laje_metalica: "construcao", construcao_em_andamento: "construcao", indefinido: "confirmar"
};
// Estágio da vistoria de campo (vistoria.html) para o grupo.
function grupoDaVistoria(estagio) {
  const e = String(estagio || "").trim().toLowerCase();
  if (!e) return "";
  if (e === "sem construção" || e === "sem construcao") return "sem_construcao";
  if (e === "terraplanagem") return "quente";
  return "construcao";
}
function grupoFinal(analise, vistoria) {
  if (analise && analise.manual && analise.manual.grupo) return { grupo: analise.manual.grupo, fonte: "manual" };
  const gv = vistoria ? grupoDaVistoria(vistoria.estagio) : "";
  if (gv) return { grupo: gv, fonte: "vistoria" };
  if (analise && analise.classe) return { grupo: GRUPO_DA_CLASSE[analise.classe] || "confirmar", fonte: "satelite" };
  return { grupo: "pendente", fonte: "" };
}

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
Use também as métricas de cor do círculo (porcentagens de pixels), mas confie no que você vê na imagem.`;
const SCHEMA_IMG = { type: "object", additionalProperties: false, required: ["classe", "confianca", "descricao"], properties: {
  classe: { type: "string", enum: CLASSES },
  confianca: { type: "number", description: "0 a 1" },
  descricao: { type: "string", description: "O que você vê no raio de 5 m, em até 15 palavras" }
} };
async function classificarComClaude(api, pngComCirculo, m) {
  const r = await api.beta.messages.create({
    model: MODELO, max_tokens: 1500,
    betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA_IMG } },
    system: [{ type: "text", text: SISTEMA_IMG, cache_control: { type: "ephemeral" } }],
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
function bbox(lat, lng, ladoM) {
  const dLat = (ladoM / 2) / 111320, dLng = (ladoM / 2) / (111320 * Math.cos(lat * Math.PI / 180));
  return [lng - dLng, lat - dLat, lng + dLng, lat + dLat];
}
function urlEsri(lat, lng) {
  const b = bbox(lat, lng, LADO_M).map((v) => v.toFixed(8)).join(",");
  return "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export?bbox=" + b + "&bboxSR=4326&imageSR=3857&size=" + PX + "," + PX + "&format=png24&transparent=false&f=image";
}
async function baixarImagem(lat, lng) {
  const r = await fetch(urlEsri(lat, lng), { headers: { Accept: "image/png" } });
  if (!r.ok) throw new Error("Esri " + r.status);
  return lerPng(Buffer.from(await r.arrayBuffer()));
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
    .select("enterprise_id, enterprise_name, name, customer_id, customer_name, rel_fin, present_debit_balance, kpi_vencidas, receivable_bill_id")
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
    const g = grupoFinal(a, v);
    linhas.push({
      chave: k, cc, empreendimento: e.enterprise_name || cc, lote: e.name, clienteId: e.customer_id ? String(e.customer_id) : "", cliente: e.customer_name || "",
      situacao: e.rel_fin, valorPresente: r2(e.present_debit_balance), vencido: r2(e.kpi_vencidas), titulo: e.receivable_bill_id ? String(e.receivable_bill_id) : "",
      lat: p.lat, lng: p.lng, grupo: g.grupo, fonte: g.fonte,
      analise: a ? { classe: a.classe || "", confianca: a.confianca || 0, descricao: a.descricao || "", em: a.em || "", metricas: a.metricas || null, manual: a.manual || null } : null,
      vistoria: v
    });
  });
  return { hoje, emps, linhas, semPonto, lotes, salvo };
}

function vencida(a, hoje) {
  if (!a || !a.em) return true;
  return (Date.parse(hoje) - Date.parse(a.em.slice(0, 10))) / 864e5 > VALIDADE_DIAS;
}

async function lista() {
  const { hoje, emps, linhas, semPonto, salvo } = await montar();
  const tot = {};
  ["sem_construcao", "quente", "confirmar", "construcao", "pendente"].forEach((g) => { tot[g] = { qtd: 0, valorPresente: 0 }; });
  linhas.forEach((l) => { const t = tot[l.grupo] || (tot[l.grupo] = { qtd: 0, valorPresente: 0 }); t.qtd++; t.valorPresente = r2(t.valorPresente + l.valorPresente); });
  const pendentes = linhas.filter((l) => !l.analise || !l.analise.classe || vencida(l.analise, hoje)).filter((l) => !(l.analise && l.analise.manual)).length;
  return {
    hoje, linhas, totais: tot, semPonto, pendentes,
    empreendimentos: emps.map((e) => ({ cc: e.cc, pode: e.pode, motivo: e.motivo })),
    atualizadoEm: (salvo && salvo.atualizadoEm) || "", custoTotalUsd: (salvo && salvo.custoUsd) || 0, raioM: RAIO_M, ladoM: LADO_M
  };
}

async function analisar(corpo, email, criarApi) {
  const limite = Math.max(1, Math.min(16, Number(corpo.limite) || 12));
  const { hoje, linhas } = await montar();
  const forcar = Array.isArray(corpo.chaves) ? new Set(corpo.chaves.map(String).slice(0, 16)) : null;
  const fila = linhas.filter((l) => forcar ? forcar.has(l.chave) : (!(l.analise && l.analise.manual) && (!l.analise || !l.analise.classe || vencida(l.analise, hoje))))
    .slice(0, limite);
  let api = null, custo = 0;
  const res = {};
  const um = async (l) => {
    try {
      const img = await baixarImagem(l.lat, l.lng);
      const rpx = RAIO_M / (LADO_M / img.w);
      const m = metricas(img, rpx);
      let o = regraRapida(m);
      if (!o) {
        if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY ausente");
        api = api || criarApi();
        o = await classificarComClaude(api, comCirculo(img, rpx), m);
        custo += o.custo || 0;
      }
      res[l.chave] = { classe: o.classe, grupo: GRUPO_DA_CLASSE[o.classe] || "confirmar", confianca: r2(o.confianca), descricao: o.descricao, metricas: m, em: hoje, fonte: "esri" };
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
  Object.keys(res).forEach((k) => {
    if (res[k].erro) { erros++; return; }
    ok++;
    lotes[k] = Object.assign({}, res[k], lotes[k] && lotes[k].manual ? { manual: lotes[k].manual } : {});
  });
  await gravarConfig(CHAVE, { lotes, atualizadoEm: new Date().toISOString(), por: email, custoUsd: r2((Number(atual.custoUsd) || 0) + custo) });
  console.log("[financiamento-potencial] " + JSON.stringify({ email, analisados: ok, erros, custo_usd: Math.round(custo * 1e5) / 1e5 }));
  return { analisados: ok, erros, custoUsd: Math.round(custo * 1e4) / 1e4, falta: Math.max(0, linhas.filter((l) => !(l.analise && l.analise.manual) && (!l.analise || !l.analise.classe || vencida(l.analise, hoje))).length - ok) };
}

async function marcar(corpo, email) {
  const chave = String(corpo.chave || "").slice(0, 60);
  const grupo = corpo.grupo === "sem_construcao" || corpo.grupo === "construcao" ? corpo.grupo : corpo.grupo === "" ? "" : null;
  if (!/^\d{3,6}\|[A-Z0-9-]{1,30}$/.test(chave) || grupo === null) throw Object.assign(new Error("Pedido inválido."), { http: 400 });
  const atual = (await lerConfig(CHAVE)) || {};
  const lotes = atual.lotes || {};
  const a = Object.assign({}, lotes[chave] || {});
  if (grupo) a.manual = { grupo, por: email, em: new Date().toISOString() }; else delete a.manual;
  lotes[chave] = a;
  await gravarConfig(CHAVE, Object.assign({}, atual, { lotes }));
  return { ok: true, manual: a.manual || null };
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

module.exports = async function handler(req, res) {
  if (String(req.method || "").toUpperCase() !== "POST") return responder(res, 405, { erro: "Use POST." });
  const email = String(req.integraEmail || "").toLowerCase();
  if (!email) return responder(res, 401, { erro: "Entre com a sua conta Microsoft da Moura Leite." });
  try {
    const corpo = await lerCorpo(req);
    const acesso = await require("./pergunte")._teste.acessoDe(email);
    if (!acesso.temBase(PERM)) return responder(res, 403, { erro: "Sem permissão para Financiamentos em potencial." });
    const edita = acesso.admin || acesso.temChave(PERM + "_editar");
    if (corpo.acao === "lista") return responder(res, 200, Object.assign(await lista(), { podeEditar: edita }));
    if (!edita) return responder(res, 403, { erro: "Sem permissão para editar (Financiamentos em potencial)." });
    if (corpo.acao === "analisar") return responder(res, 200, await analisar(corpo, email, criarApi));
    if (corpo.acao === "marcar") return responder(res, 200, await marcar(corpo, email));
    return responder(res, 400, { erro: "Ação desconhecida." });
  } catch (e) {
    console.warn("[financiamento-potencial] " + ((e && e.message) || e));
    return responder(res, (e && e.http) || 500, { erro: (e && e.http) ? e.message : "Não consegui carregar agora. Tente de novo." });
  }
};
module.exports._teste = { chaveLote, pontosDoKmz, liberados, lerPng, gravarPng, comCirculo, metricas, regraRapida, grupoFinal, grupoDaVistoria, GRUPO_DA_CLASSE, urlEsri, bbox, lista, analisar, marcar, classificarComClaude, SCHEMA_IMG };
