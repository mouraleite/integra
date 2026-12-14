/*
 * 13/12/2026: planilha .xlsx mínima, sem dependência (zip "store" + crc32 próprio).
 * Uso: xlsx([{ nome, colunas: [{ tit, larg, tipo: "txt"|"num"|"brl"|"data" }], linhas: [[...]], titulo }]) -> Buffer.
 * Padrão do Integra (sem grade, cabeçalho verde, zebra, total), valores em R$ com formato brasileiro, datas AAAA-MM-DD viram data do Excel.
 */
"use strict";

const TAB = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = TAB[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(arquivos) {
  const partes = [], centrais = [];
  let off = 0;
  arquivos.forEach(({ nome, dados }) => {
    const n = Buffer.from(nome, "utf8"), d = Buffer.isBuffer(dados) ? dados : Buffer.from(dados, "utf8"), crc = crc32(d);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(0, 8);
    h.writeUInt16LE(0, 10); h.writeUInt16LE(0x21, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(d.length, 22);
    h.writeUInt16LE(n.length, 26); h.writeUInt16LE(0, 28);
    partes.push(h, n, d);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(0, 10);
    c.writeUInt16LE(0, 12); c.writeUInt16LE(0x21, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24);
    c.writeUInt16LE(n.length, 28); c.writeUInt16LE(0, 30); c.writeUInt16LE(0, 32); c.writeUInt16LE(0, 34); c.writeUInt16LE(0, 36);
    c.writeUInt32LE(0, 38); c.writeUInt32LE(off, 42);
    centrais.push(c, n);
    off += 30 + n.length + d.length;
  });
  const cd = Buffer.concat(centrais);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(arquivos.length, 8); fim.writeUInt16LE(arquivos.length, 10);
  fim.writeUInt32LE(cd.length, 12); fim.writeUInt32LE(off, 16);
  return Buffer.concat(partes.concat([cd, fim]));
}

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "");
function colLetra(i) { let s = ""; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
function serialData(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  if (!m) return null;
  return Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 86400000);
}
// 12/12/2026: padrão das planilhas do Integra (como o relatório de início de contratos): sem linhas de grade, título mesclado
// em verde, subtítulo cinza, cabeçalho verde-escuro com texto branco, linhas zebradas com borda leve e total em verde-claro.
// estilos (s): 0 texto · 1 cabeçalho · 2 R$ · 3 data · 4 título · 5 inteiro · 6 R$ total · 7 texto total · 8 subtítulo
//              15 KPI rótulo · 16 KPI R$ · 17 KPI texto · 18 KPI apoio · 19 KPI inteiro · 20 KPI R$ em vermelho
//              9 texto zebra · 10 R$ zebra · 11 data zebra · 12 inteiro zebra · 13 inteiro total · 14 texto (0 = padrão do arquivo)
const ESTILOS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3"><numFmt numFmtId="164" formatCode="&quot;R$&quot; #,##0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/><numFmt numFmtId="166" formatCode="#,##0"/></numFmts>
<fonts count="8"><font><sz val="10"/><color rgb="FF1E293B"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font><font><b/><sz val="14"/><color rgb="FF14532D"/><name val="Arial"/></font><font><sz val="9"/><color rgb="FF475569"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FF14532D"/><name val="Arial"/></font><font><sz val="8.5"/><color rgb="FF475569"/><name val="Arial"/></font><font><b/><sz val="14"/><color rgb="FF105436"/><name val="Arial"/></font><font><b/><sz val="14"/><color rgb="FFB91C1C"/><name val="Arial"/></font></fonts>
<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF105436"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF4F7F5"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE3F1E9"/></patternFill></fill></fills>
<borders count="4"><border/><border><bottom style="thin"><color rgb="FFD9DEE5"/></bottom></border><border><top style="medium"><color rgb="FF105436"/></top><bottom style="medium"><color rgb="FF105436"/></bottom></border><border><left style="medium"><color rgb="FFFFFFFF"/></left><right style="medium"><color rgb="FFFFFFFF"/></right></border></borders>
<cellStyleXfs count="1"><xf/></cellStyleXfs>
<cellXfs count="21">
<xf fontId="0"/>
<xf fontId="1" fillId="2" borderId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="164" fontId="0" borderId="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="165" fontId="0" borderId="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf fontId="2" applyFont="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="166" fontId="0" borderId="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="164" fontId="4" fillId="4" borderId="2" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf fontId="4" fillId="4" borderId="2" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf fontId="3" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf fontId="0" fillId="3" borderId="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="164" fontId="0" fillId="3" borderId="1" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="165" fontId="0" fillId="3" borderId="1" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="166" fontId="0" fillId="3" borderId="1" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="166" fontId="4" fillId="4" borderId="2" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf fontId="0" borderId="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf fontId="5" fillId="4" borderId="3" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="bottom" indent="1"/></xf>
<xf numFmtId="164" fontId="6" fillId="4" borderId="3" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
<xf fontId="6" fillId="4" borderId="3" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
<xf fontId="5" fillId="4" borderId="3" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" indent="1" shrinkToFit="1"/></xf>
<xf numFmtId="166" fontId="6" fillId="4" borderId="3" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
<xf numFmtId="164" fontId="7" fillId="4" borderId="3" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

function planilha(aba) {
  const cols = aba.colunas || [];
  const nc = Math.max(1, cols.length), ult = colLetra(nc - 1);
  const largTotal = cols.reduce((t, c) => t + (c.larg || 14), 0) || 14;
  const linhasXml = [], merges = [];
  let r = 1;
  const celTxt = (ref, v, s) => `<c r="${ref}" t="inlineStr"${s ? ` s="${s}"` : ""}><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  if (aba.titulo) {
    const linhasTit = Math.max(1, Math.ceil(String(aba.titulo).length * 1.45 / largTotal));
    linhasXml.push(`<row r="${r}" ht="${Math.min(80, 20 * linhasTit + 4)}" customHeight="1">${celTxt("A" + r, aba.titulo, 4)}</row>`);
    if (nc > 1) merges.push(`A${r}:${ult}${r}`);
    r++;
  }
  if (aba.subtitulo) {
    const linhasSub = Math.max(1, Math.ceil(String(aba.subtitulo).length / Math.max(20, largTotal * 1.15)));
    linhasXml.push(`<row r="${r}" ht="${Math.min(90, 13 * linhasSub + 4)}" customHeight="1">${celTxt("A" + r, aba.subtitulo, 8)}</row>`);
    if (nc > 1) merges.push(`A${r}:${ult}${r}`);
    r++;
  }
  if (aba.titulo || aba.subtitulo) { linhasXml.push(`<row r="${r}" ht="8" customHeight="1"/>`); r++; }
  // 12/12/2026: faixa de indicadores (KPIs) no topo: rótulo, valor e apoio, cada KPI num bloco de colunas mescladas.
  const kpis = (aba.kpis || []).filter((k) => k && k.rot);
  if (kpis.length) {
    const nLin = Math.ceil(kpis.length / Math.min(kpis.length, nc)), porLin = Math.ceil(kpis.length / nLin);
    for (let g = 0; g < kpis.length; g += porLin) {
      const grupo = kpis.slice(g, g + porLin), base = Math.floor(nc / grupo.length), sobra = nc % grupo.length;
      const blocos = []; let c0 = 0;
      grupo.forEach((k, i) => { const w = base + (i < sobra ? 1 : 0); blocos.push({ k, c0, c1: c0 + Math.max(1, w) - 1 }); c0 += Math.max(1, w); });
      const linha = (ht, cel) => {
        const cels = [];
        blocos.forEach((b) => {
          for (let c = b.c0; c <= b.c1; c++) cels.push(c === b.c0 ? cel(b.k, colLetra(c) + r) : `<c r="${colLetra(c) + r}" s="${cel.est}"/>`);
          if (b.c1 > b.c0) merges.push(`${colLetra(b.c0)}${r}:${colLetra(b.c1)}${r}`);
        });
        linhasXml.push(`<row r="${r}" ht="${ht}" customHeight="1">${cels.join("")}</row>`); r++;
      };
      const rot = (k, ref) => celTxt(ref, k.rot, 15); rot.est = 15;
      const val = (k, ref) => {
        const n = Number(k.valor), st = k.tipo === "brl" ? (k.ruim ? 20 : 16) : k.tipo === "num" ? 19 : 17;
        return (k.tipo === "brl" || k.tipo === "num") && isFinite(n) ? `<c r="${ref}" s="${st}"><v>${n}</v></c>` : celTxt(ref, k.valor, 17);
      }; val.est = 17;
      const sub = (k, ref) => celTxt(ref, k.sub || "", 18); sub.est = 18;
      linha(16, rot); linha(22, val); linha(15, sub);
      linhasXml.push(`<row r="${r}" ht="6" customHeight="1"/>`); r++;
    }
  }
  const cab = r;
  linhasXml.push(`<row r="${r}" ht="30" customHeight="1">${cols.map((c, i) => celTxt(colLetra(i) + r, c.tit, 1)).join("")}</row>`); r++;
  let zebra = false;
  (aba.linhas || []).forEach((l) => {
    const total = !!(l && l._total);
    const vals = Array.isArray(l) ? l : l.v;
    const z = !total && zebra;
    const est = { txt: total ? 7 : z ? 9 : 14, brl: total ? 6 : z ? 10 : 2, data: total ? 7 : z ? 11 : 3, num: total ? 13 : z ? 12 : 5 };
    const cels = cols.map((col, i) => {
      const v = vals[i], ref = colLetra(i) + r, tipo = col.tipo || "txt";
      if (v == null || v === "") return `<c r="${ref}" s="${est[tipo] != null ? est[tipo] : est.txt}"/>`;
      if (tipo === "brl" || tipo === "num") { const n = Number(v); return isFinite(n) ? `<c r="${ref}" s="${est[tipo]}"><v>${n}</v></c>` : celTxt(ref, v, est.txt); }
      if (tipo === "data") { const s = serialData(v); return s != null ? `<c r="${ref}" s="${est.data}"><v>${s}</v></c>` : celTxt(ref, v, est.txt); }
      return celTxt(ref, v, est.txt);
    }).join("");
    linhasXml.push(`<row r="${r}" ht="${total ? 20 : 17}" customHeight="1">${cels}</row>`); r++;
    zebra = !zebra;
  });
  const larg = `<cols>${cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.larg || 14}" customWidth="1"/>`).join("")}</cols>`;
  const nDados = (aba.linhas || []).filter((l) => !(l && l._total)).length;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="${cab}" topLeftCell="A${cab + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>${larg}<sheetData>${linhasXml.join("")}</sheetData>${nDados ? `<autoFilter ref="A${cab}:${ult}${cab + nDados}"/>` : ""}${merges.length ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>` : ""}<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${largTotal > 110 ? "landscape" : "portrait"}" fitToWidth="1" fitToHeight="0"/></worksheet>`;
}

function xlsx(abas) {
  const lista = (abas || []).length ? abas : [{ nome: "Planilha", colunas: [], linhas: [] }];
  const nomes = lista.map((a, i) => String(a.nome || "Aba " + (i + 1)).replace(/[\\/?*[\]:]/g, " ").slice(0, 31));
  const arquivos = [
    { nome: "[Content_Types].xml", dados: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${lista.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>` },
    { nome: "_rels/.rels", dados: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { nome: "xl/workbook.xml", dados: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${nomes.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets>${lista.map((a, i) => ((a.linhas || []).length ? `` : "")).join("")}</workbook>` },
    { nome: "xl/_rels/workbook.xml.rels", dados: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${lista.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${lista.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { nome: "xl/styles.xml", dados: ESTILOS }
  ];
  lista.forEach((a, i) => arquivos.push({ nome: `xl/worksheets/sheet${i + 1}.xml`, dados: planilha(a) }));
  return zip(arquivos);
}

module.exports = { xlsx, crc32, zip };
