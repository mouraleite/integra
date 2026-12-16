/* 10/12/2026: PDF de texto simples (A4, Times), sem dependências, para documentos que o servidor monta a partir dos
   modelos de Documentos padrões (ex.: alteração de vencimento pedida na Área do cliente).
   Entende **negrito**, linhas em branco e centraliza a linha de assinatura (______) e a linha logo abaixo dela.
   Larguras aproximadas das letras (com folga) para quebrar as linhas sem passar da margem. */
const A4 = [595.28, 841.89];

const WIN = { "–": 0x96, "—": 0x97, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "…": 0x85, "€": 0x80 };
function latin1(s) {
  const out = [];
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    if (WIN[ch]) out.push(WIN[ch]);
    else if (c < 256) out.push(c);
    else out.push(0x3f);
  }
  return Buffer.from(out);
}
function esc(buf) {
  const o = [];
  for (const b of buf) {
    if (b === 0x28 || b === 0x29 || b === 0x5c) o.push(0x5c);
    o.push(b);
  }
  return Buffer.from(o).toString("latin1");
}
// Largura em "em" (aproximada, com folga) de um caractere em Times.
function largura(ch, negrito) {
  let w;
  if (ch === " ") w = 0.25;
  else if (/[il.,;:'|!]/.test(ch)) w = 0.28;
  else if (/[ftjr()\-]/.test(ch)) w = 0.36;
  else if (/[mwMW]/.test(ch)) w = 0.92;
  else if (/[A-ZÀ-ÖØ-Þ]/.test(ch)) w = 0.72;
  else if (/[0-9]/.test(ch)) w = 0.5;
  else if (ch === "_") w = 0.5;
  else w = 0.5;
  return w * (negrito ? 1.06 : 1);
}
const larguraTexto = (t, tam, neg) => [...String(t)].reduce((a, c) => a + largura(c, neg), 0) * tam;

// Parágrafo → palavras com negrito.
function pedacos(linha) {
  const out = [];
  String(linha).split("**").forEach((parte, i) => {
    const neg = i % 2 === 1;
    parte.split(/(\s+)/).forEach((p) => { if (p) out.push({ t: p, neg, espaco: /^\s+$/.test(p) }); });
  });
  return out;
}

/** Largura, altura e componentes de um JPEG (marcador SOF). null se não for JPEG. */
function tamanhoJpeg(b) {
  b = Buffer.from(b || []);
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7), comp: b[i + 9] };
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

function pdfTexto(opts) {
  const tam = opts.tamanho || 11.5, ent = tam * 1.7, mx = 64, topo = 70, base = 70;
  const util = A4[0] - mx * 2;
  const paginas = [[]];
  let y = A4[1] - topo;
  const novaPag = () => { paginas.push([]); y = A4[1] - topo; };
  const escrever = (segs, x0) => { paginas[paginas.length - 1].push({ y, x: x0, segs }); };

  if (opts.titulo) {
    const t = String(opts.titulo).toUpperCase(), tt = tam + 2;
    paginas[0].push({ y, x: (A4[0] - larguraTexto(t, tt, true)) / 2, segs: [{ t, neg: true, tam: tt }] });
    y -= ent * 2;
  }
  const linhas = String(opts.corpo || "").replace(/\r/g, "").split("\n");
  let centrarProx = false;
  linhas.forEach((ln) => {
    const limpa = ln.replace(/\*\*/g, "").trim();
    if (!limpa) { y -= ent * 0.6; centrarProx = false; return; }
    const centro = /^_{5,}$/.test(limpa) || centrarProx;
    centrarProx = /^_{5,}$/.test(limpa);
    if (centro) {
      if (y < base) novaPag();
      const segs = pedacos(ln).filter((p) => !p.espaco || true);
      const w = segs.reduce((a, p) => a + larguraTexto(p.t, tam, p.neg), 0);
      escrever(segs, (A4[0] - w) / 2);
      y -= ent;
      return;
    }
    let atual = [], w = 0;
    const fechar = () => {
      while (atual.length && atual[atual.length - 1].espaco) atual.pop();
      if (y < base) novaPag();
      escrever(atual, mx);
      y -= ent; atual = []; w = 0;
    };
    pedacos(ln).forEach((p) => {
      const pw = larguraTexto(p.t, tam, p.neg);
      if (p.espaco && !atual.length) return;
      if (!p.espaco && w + pw > util && atual.length) fechar();
      atual.push(p); w += pw;
    });
    if (atual.length) fechar();
  });

  // Monta o PDF.
  const objs = [];
  const add = (s) => { objs.push(s); return objs.length; };
  const fReg = add("<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>");
  const fNeg = add("<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>");
  const idPages = objs.length + 1; objs.push(null);
  const kids = [];
  paginas.forEach((pg) => {
    let c = "BT\n";
    pg.forEach((l) => {
      c += "1 0 0 1 " + l.x.toFixed(2) + " " + l.y.toFixed(2) + " Tm\n";
      l.segs.forEach((s) => { c += "/" + (s.neg ? "F2" : "F1") + " " + (s.tam || tam) + " Tf (" + esc(latin1(s.t)) + ") Tj\n"; });
    });
    c += "ET";
    const cont = latin1(c).toString("latin1");
    const idC = add("<< /Length " + Buffer.byteLength(cont, "latin1") + " >>\nstream\n" + cont + "\nendstream");
    kids.push(add("<< /Type /Page /Parent " + idPages + " 0 R /MediaBox [0 0 " + A4[0] + " " + A4[1] + "] /Resources << /Font << /F1 " + fReg + " 0 R /F2 " + fNeg + " 0 R >> >> /Contents " + idC + " 0 R >>"));
  });
  // 16/12/2026: páginas de imagem (JPEG) depois do texto, ex.: o comprovante de endereço junto do termo.
  (opts.imagens || []).forEach((im) => {
    const dim = tamanhoJpeg(im.jpeg);
    if (!dim) return;
    const bin = Buffer.from(im.jpeg).toString("latin1");
    const idImg = add("<< /Type /XObject /Subtype /Image /Width " + dim.w + " /Height " + dim.h + " /ColorSpace /" + (dim.comp === 1 ? "DeviceGray" : dim.comp === 4 ? "DeviceCMYK" : "DeviceRGB")
      + " /BitsPerComponent 8 /Filter /DCTDecode" + (dim.comp === 4 ? " /Decode [1 0 1 0 1 0 1 0]" : "") + " /Length " + im.jpeg.length + " >>\nstream\n" + bin + "\nendstream");
    const topoTxt = im.titulo ? 40 : 0;
    const maxW = A4[0] - mx * 2, maxH = A4[1] - topo - base - topoTxt;
    const k = Math.min(maxW / dim.w, maxH / dim.h);
    const w = dim.w * k, h = dim.h * k, x = (A4[0] - w) / 2, yImg = A4[1] - topo - topoTxt - h;
    let c = "q " + w.toFixed(2) + " 0 0 " + h.toFixed(2) + " " + x.toFixed(2) + " " + yImg.toFixed(2) + " cm /Im1 Do Q\n";
    if (im.titulo) { const t = String(im.titulo).toUpperCase(); c += "BT /F2 " + tam + " Tf 1 0 0 1 " + ((A4[0] - larguraTexto(t, tam, true)) / 2).toFixed(2) + " " + (A4[1] - topo).toFixed(2) + " Tm (" + esc(latin1(t)) + ") Tj ET"; }
    const cont = latin1(c).toString("latin1");
    const idC = add("<< /Length " + Buffer.byteLength(cont, "latin1") + " >>\nstream\n" + cont + "\nendstream");
    kids.push(add("<< /Type /Page /Parent " + idPages + " 0 R /MediaBox [0 0 " + A4[0] + " " + A4[1] + "] /Resources << /Font << /F1 " + fReg + " 0 R /F2 " + fNeg + " 0 R >> /XObject << /Im1 " + idImg + " 0 R >> >> /Contents " + idC + " 0 R >>"));
  });
  objs[idPages - 1] = "<< /Type /Pages /Kids [" + kids.map((k) => k + " 0 R").join(" ") + "] /Count " + kids.length + " >>";
  const idCat = add("<< /Type /Catalog /Pages " + idPages + " 0 R >>");
  const idInfo = add("<< /Title (" + esc(latin1(opts.titulo || "Documento")) + ") /Producer (Integra) >>");
  let out = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const offs = [];
  objs.forEach((o, i) => { offs.push(Buffer.byteLength(out, "latin1")); out += (i + 1) + " 0 obj\n" + o + "\nendobj\n"; });
  const xref = Buffer.byteLength(out, "latin1");
  out += "xref\n0 " + (objs.length + 1) + "\n0000000000 65535 f \n" + offs.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("");
  out += "trailer\n<< /Size " + (objs.length + 1) + " /Root " + idCat + " 0 R /Info " + idInfo + " 0 R >>\nstartxref\n" + xref + "\n%%EOF\n";
  return Buffer.from(out, "latin1");
}

module.exports = { pdfTexto, tamanhoJpeg };
