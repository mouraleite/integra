/*
 * 13/12/2026: PDF mínimo (A4), sem dependência: retângulos coloridos e texto em Helvetica (WinAnsi, com acentos).
 * Coordenadas em pontos a partir do canto superior esquerdo. Uso:
 *   const d = pdf(); d.pagina(); d.ret(x, y, w, h, "#16a34a"); d.texto(x, y, "Lote 1", { tam: 8, negrito: true, cor: "#fff", alinhar: "centro" });
 *   const buf = d.gerar();
 */
"use strict";

const A4 = { w: 595.28, h: 841.89 };

function corRgb(c) {
  const h = String(c || "#000").replace("#", "");
  const x = h.length === 3 ? h.split("").map((k) => k + k).join("") : h.padEnd(6, "0");
  return [0, 2, 4].map((i) => (parseInt(x.slice(i, i + 2), 16) / 255).toFixed(3)).join(" ");
}
// Largura aproximada da Helvetica (fração do tamanho da fonte), suficiente para centralizar e cortar textos.
function largura(txt, tam, negrito) {
  let w = 0;
  for (const ch of String(txt || "")) {
    if ("il.,:;|!'Ijt ".includes(ch)) w += 0.28;
    else if ("fr-()/".includes(ch)) w += 0.33;
    else if ("mwMW".includes(ch)) w += 0.83;
    else if (/[A-ZÁÉÍÓÚÂÊÔÃÕÇ]/.test(ch)) w += 0.68;
    else if (/[0-9]/.test(ch)) w += 0.556;
    else w += 0.53;
  }
  return w * tam * (negrito ? 1.05 : 1);
}
function latin1(s) {
  const out = [];
  for (const ch of String(s == null ? "" : s)) {
    let c = ch.codePointAt(0);
    if (c === 0x2013 || c === 0x2014) c = 0x2d;
    else if (c === 0x2022) c = 0x95;
    else if (c === 0x2019 || c === 0x2018) c = 0x27;
    else if (c === 0x201c || c === 0x201d) c = 0x22;
    else if (c > 255 || c < 32) c = 0x3f;
    if (c === 0x28 || c === 0x29 || c === 0x5c) out.push(0x5c);
    out.push(c);
  }
  return Buffer.from(out).toString("latin1");
}

function pdf() {
  const paginas = [];
  let atual = null;
  const api = {
    W: A4.w, H: A4.h,
    pagina() { atual = []; paginas.push(atual); return api; },
    ret(x, y, w, h, cor, borda) {
      if (!atual) api.pagina();
      if (cor) atual.push(`${corRgb(cor)} rg ${x.toFixed(2)} ${(A4.h - y - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
      if (borda) atual.push(`${corRgb(borda)} RG 0.6 w ${x.toFixed(2)} ${(A4.h - y - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S`);
      return api;
    },
    linha(x1, y1, x2, y2, cor, esp) {
      if (!atual) api.pagina();
      atual.push(`${corRgb(cor || "#cbd5e1")} RG ${esp || 0.6} w ${x1.toFixed(2)} ${(A4.h - y1).toFixed(2)} m ${x2.toFixed(2)} ${(A4.h - y2).toFixed(2)} l S`);
      return api;
    },
    largura,
    /** y = linha de base do texto. o.alinhar: "esq" | "centro" | "dir"; o.max: corta com "…" para caber. */
    texto(x, y, txt, o) {
      if (!atual) api.pagina();
      const op = o || {}, tam = op.tam || 10, neg = !!op.negrito;
      let t = String(txt == null ? "" : txt);
      if (op.max) { while (t.length > 1 && largura(t, tam, neg) > op.max) t = t.slice(0, -2) + "…"; }
      const w = largura(t, tam, neg);
      const x0 = op.alinhar === "centro" ? x - w / 2 : op.alinhar === "dir" ? x - w : x;
      atual.push(`BT ${corRgb(op.cor || "#0f172a")} rg /${neg ? "F2" : "F1"} ${tam} Tf ${x0.toFixed(2)} ${(A4.h - y).toFixed(2)} Td (${latin1(t)}) Tj ET`);
      return api;
    },
    get paginas() { return paginas.length; },
    gerar() {
      if (!paginas.length) api.pagina();
      const objs = [];
      const add = (s) => { objs.push(s); return objs.length; };
      const cat = add(null), pgs = add(null);
      const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
      const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
      const kids = paginas.map((ops) => {
        const s = Buffer.from(ops.join("\n"), "latin1");
        const c = add(`<< /Length ${s.length} >>\nstream\n${s.toString("latin1")}\nendstream`);
        return add(`<< /Type /Page /Parent ${pgs} 0 R /MediaBox [0 0 ${A4.w} ${A4.h}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${c} 0 R >>`);
      });
      objs[cat - 1] = `<< /Type /Catalog /Pages ${pgs} 0 R >>`;
      objs[pgs - 1] = `<< /Type /Pages /Kids [${kids.map((k) => k + " 0 R").join(" ")}] /Count ${kids.length} >>`;
      let out = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
      const offs = [];
      objs.forEach((o, i) => { offs.push(Buffer.byteLength(out, "latin1")); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
      const xref = Buffer.byteLength(out, "latin1");
      out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((n) => String(n).padStart(10, "0") + " 00000 n \n").join("");
      out += `trailer\n<< /Size ${objs.length + 1} /Root ${cat} 0 R >>\nstartxref\n${xref}\n%%EOF`;
      return Buffer.from(out, "latin1");
    }
  };
  return api;
}

module.exports = { pdf, largura, A4 };
