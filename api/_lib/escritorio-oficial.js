/* 10/12/2026: endereço do escritório da Moura Leite lido do site oficial (mouraleite.com.br), para a Área do cliente
   mostrar "como chegar" (Google Maps / Waze). Nada fica fixo no código: o endereço vem sempre da fonte oficial,
   guardado em memória por 6 horas. Se o site não responder, usa o último endereço lido; sem nenhum, devolve
   endereco vazio e a tela faz uma busca por "Moura Leite Loteamentos" no mapa.
   Fonte: ESCRITORIO_FONTE_URL (opcional, página do site com o endereço) e as páginas de contato comuns. */
const SITE = "https://www.mouraleite.com.br";
const CACHE_MS = 6 * 60 * 60 * 1000;
const ERRO_MS = 20 * 60 * 1000;
let cache = null; // { em, dado }
let ultimoErro = 0;

function fontes() {
  const extra = String(process.env.ESCRITORIO_FONTE_URL || "").trim();
  const lista = [extra, SITE + "/", SITE + "/contato", SITE + "/contato/", SITE + "/fale-conosco", SITE + "/fale-conosco/"].filter(Boolean);
  return [...new Set(lista)].filter((u) => /^https:\/\/([a-z0-9-]+\.)*mouraleite\.com\.br(\/|$)/i.test(u));
}

const ENT = { amp: "&", nbsp: " ", quot: '"', apos: "'", lt: "<", gt: ">", ordm: "º", ordf: "ª", deg: "°", ndash: "–", mdash: "—" };
function decodificar(t) {
  return String(t || "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => (ENT[n.toLowerCase()] != null ? ENT[n.toLowerCase()] : m))
    .replace(/&([aeiouAEIOU])acute;/g, (_, l) => ({ a: "á", e: "é", i: "í", o: "ó", u: "ú", A: "Á", E: "É", I: "Í", O: "Ó", U: "Ú" }[l]))
    .replace(/&([aeoAEO])circ;/g, (_, l) => ({ a: "â", e: "ê", o: "ô", A: "Â", E: "Ê", O: "Ô" }[l]))
    .replace(/&([aoAO])tilde;/g, (_, l) => ({ a: "ã", o: "õ", A: "Ã", O: "Õ" }[l]))
    .replace(/&([cC])cedil;/g, (_, l) => (l === "c" ? "ç" : "Ç"));
}
const limpo = (t) => decodificar(t).replace(/\s+/g, " ").replace(/\s+([,.])/g, "$1").trim();

// 1) Dados estruturados (JSON-LD com PostalAddress).
function doJsonLd(html) {
  const achados = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  const andar = (o) => {
    if (!o || typeof o !== "object") return;
    if (Array.isArray(o)) return o.forEach(andar);
    if (o.streetAddress) {
      const cidade = [o.addressLocality, o.addressRegion].filter(Boolean).join(" - ");
      achados.push(limpo([o.streetAddress, cidade, o.postalCode].filter(Boolean).join(", ")));
    }
    Object.values(o).forEach(andar);
  };
  while ((m = re.exec(html))) { try { andar(JSON.parse(m[1])); } catch (e) { /* JSON inválido */ } }
  return achados;
}

// 2) Texto da página: linha que começa com tipo de logradouro, juntando a linha seguinte quando ela traz cidade/CEP.
const LOGRADOURO = /^(rua|r\.|avenida|av\.?|alameda|al\.|pra[çc]a|rodovia|rod\.|estrada|travessa|largo)\s/i;
const CEP = /\b\d{5}-?\d{3}\b/;
function textoDe(html) {
  return decodificar(String(html || "")
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h\d|span|a|address|td|section|footer)>/gi, "\n")
    .replace(/<[^>]+>/g, " "))
    .split("\n").map((l) => l.replace(/[ \t ]+/g, " ").trim()).filter(Boolean);
}
function doTexto(html) {
  const linhas = textoDe(html);
  const achados = [];
  linhas.forEach((l, i) => {
    let t = l.replace(/^(endere[çc]o|escrit[óo]rio|sede|localiza[çc][ãa]o)\s*[:\-–]\s*/i, "");
    if (!LOGRADOURO.test(t)) return;
    const prox = linhas[i + 1] || "";
    if (!CEP.test(t) && !/\b[A-Z]{2}\b\s*$/.test(t) && (CEP.test(prox) || /\b(SP|S[ãa]o Paulo)\b/i.test(prox)) && prox.length < 90) t += ", " + prox;
    achados.push(limpo(t));
  });
  return achados;
}

// Nota de cada candidato: número da casa, cidade/UF e CEP contam; texto longo demais (parágrafo) não serve.
function nota(t) {
  if (!t || t.length < 10 || t.length > 180 || !/\d/.test(t)) return -1;
  let n = 0;
  if (/,\s*(n[ºo°.]?\s*)?\d+/i.test(t) || /\s\d{1,5}\b/.test(t)) n += 2;
  if (CEP.test(t)) n += 3;
  if (/[-\/]\s*SP\b|\bSP\b|S[ãa]o Paulo/i.test(t)) n += 2;
  if (/botucatu/i.test(t)) n += 1;
  return n;
}

// Link do Google Maps no site (botão "como chegar" ou mapa embutido), quando houver.
function linkMaps(html) {
  const m = String(html || "").match(/https:\/\/(?:www\.google\.[a-z.]+\/maps[^"'\s<>]*|maps\.google\.[a-z.]+\/[^"'\s<>]*|maps\.app\.goo\.gl\/[^"'\s<>]+|goo\.gl\/maps\/[^"'\s<>]+)/i);
  if (!m) return "";
  const u = decodificar(m[0]);
  return /\/maps\/embed/i.test(u) ? "" : u; // mapa embutido não abre o app de mapas
}

async function baixar(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(url, { signal: ctl.signal, redirect: "follow", headers: { "User-Agent": "Mozilla/5.0 (compatible; IntegraMouraLeite/1.0)", Accept: "text/html" } });
    if (!r.ok) return "";
    return (await r.text()).slice(0, 2000000);
  } catch (e) { return ""; } finally { clearTimeout(t); }
}

function extrair(html) {
  const cands = [...doJsonLd(html), ...doTexto(html)].map((t) => ({ t, n: nota(t) })).filter((c) => c.n >= 3);
  cands.sort((a, b) => b.n - a.n);
  return cands.length ? cands[0].t : "";
}

function montar(endereco, fonte, maps) {
  const q = endereco ? "Moura Leite Loteamentos, " + endereco : "Moura Leite Loteamentos";
  return {
    endereco, fonte,
    maps: maps || "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q),
    waze: "https://waze.com/ul?q=" + encodeURIComponent(endereco || "Moura Leite Loteamentos") + "&navigate=yes"
  };
}

async function buscar() {
  if (cache && Date.now() - cache.em < CACHE_MS) return cache.dado;
  if (!cache && Date.now() - ultimoErro < ERRO_MS) return montar("", SITE, "");
  let maps = "";
  for (const url of fontes()) {
    const html = await baixar(url);
    if (!html) continue;
    maps = maps || linkMaps(html);
    const end = extrair(html);
    if (end) {
      cache = { em: Date.now(), dado: montar(end, url, maps) };
      return cache.dado;
    }
  }
  ultimoErro = Date.now();
  if (cache) { cache.em = Date.now() - CACHE_MS + ERRO_MS; return cache.dado; } // site fora: mantém o último lido
  console.warn("[escritorio-oficial] endereço não encontrado no site oficial");
  return montar("", SITE, maps);
}

module.exports = { buscar, extrair, linkMaps, _limpar: () => { cache = null; ultimoErro = 0; } };
