/* 13/12/2026: todo Excel exportado pelo Integra sai sem linhas de grade (pedido do usuário).
   O xlsx-js-style 1.2.0 não tem opção para isso (o <sheetView> sai fixo), então este arquivo embrulha
   XLSX.write / writeFile / writeFileXLSX e acrescenta showGridLines="0" em cada aba do zip.
   No ExcelJS, liga showGridLines:false nas views de cada planilha antes de gravar.
   Se algo der errado no ajuste, o arquivo sai como antes (com grade): a exportação nunca quebra. */
(function () {
  "use strict";

  function paraTexto(u8) {
    if (typeof TextDecoder !== "undefined") return new TextDecoder("utf-8").decode(u8);
    return Buffer.from(u8).toString("utf8");
  }
  function paraBytes(s) {
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(s);
    return new Uint8Array(Buffer.from(s, "utf8"));
  }
  function binario(u8) {
    let s = "";
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return s;
  }

  /** Recebe o .xlsx em bytes e devolve os bytes com showGridLines="0" em todas as abas. */
  function semGradeBytes(X, u8) {
    const cfb = X.CFB.read(u8, { type: "array" });
    let mudou = false;
    cfb.FullPaths.forEach(function (p, i) {
      if (!/xl\/worksheets\/sheet\d+\.xml$/i.test(p)) return;
      const f = cfb.FileIndex[i];
      if (!f || !f.content) return;
      const s = paraTexto(f.content instanceof Uint8Array ? f.content : new Uint8Array(f.content));
      const t = s.replace(/<sheetView\b(?![^>]*showGridLines)/g, '<sheetView showGridLines="0"');
      if (t === s) return;
      f.content = paraBytes(t);
      f.size = f.content.length;
      mudou = true;
    });
    if (!mudou) return u8;
    return new Uint8Array(X.CFB.write(cfb, { fileType: "zip", type: "array", compression: true }));
  }

  function tipoDoArquivo(nome, opts) {
    if (opts && opts.bookType) return String(opts.bookType).toLowerCase();
    const m = String(nome || "").toLowerCase().match(/\.([a-z0-9]+)$/);
    return m ? m[1] : "xlsx";
  }
  const ehXlsx = (bt) => bt === "xlsx" || bt === "xlsm";

  function saida(u8, tipo) {
    switch (tipo) {
      case "base64": return typeof btoa !== "undefined" ? btoa(binario(u8)) : Buffer.from(u8).toString("base64");
      case "binary": return binario(u8);
      case "buffer": return typeof Buffer !== "undefined" ? Buffer.from(u8) : u8;
      case "array": return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
      default: return null; // tipo que não sabemos devolver: quem chama usa o original
    }
  }

  function embrulharXlsx(X) {
    if (!X || X.__semGrade || !X.CFB || typeof X.write !== "function") return;
    const writeOrig = X.write;
    X.write = function (wb, opts) {
      const o = opts || {};
      const bt = tipoDoArquivo("", o);
      const tipo = String(o.type || "base64").toLowerCase();
      if (!ehXlsx(bt) || ["base64", "binary", "buffer", "array"].indexOf(tipo) < 0) return writeOrig.apply(this, arguments);
      try {
        const bruto = writeOrig.call(this, wb, Object.assign({}, o, { type: "array", bookType: bt }));
        const u8 = semGradeBytes(X, new Uint8Array(bruto));
        const r = saida(u8, tipo);
        if (r != null) return r;
      } catch (e) { console.warn("[xlsx-sem-grade] mantido com grade: " + ((e && e.message) || e)); }
      return writeOrig.apply(this, arguments);
    };
    const baixar = function (orig) {
      return function (wb, nome, opts) {
        const o = opts || {};
        const bt = tipoDoArquivo(nome, o);
        if (!ehXlsx(bt) || typeof document === "undefined" || typeof Blob === "undefined") return orig.apply(this, arguments);
        try {
          const ab = X.write(wb, Object.assign({}, o, { type: "array", bookType: bt }));
          const blob = new Blob([ab], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url; a.download = String(nome || "planilha.xlsx");
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
          return undefined;
        } catch (e) { console.warn("[xlsx-sem-grade] mantido com grade: " + ((e && e.message) || e)); }
        return orig.apply(this, arguments);
      };
    };
    if (typeof X.writeFile === "function") X.writeFile = baixar(X.writeFile);
    if (typeof X.writeFileXLSX === "function") X.writeFileXLSX = baixar(X.writeFileXLSX);
    X.__semGrade = true;
  }

  function semGradeWorkbook(wb) {
    (wb && wb.worksheets || []).forEach(function (ws) {
      const v = Array.isArray(ws.views) && ws.views.length ? ws.views : [{}];
      ws.views = v.map(function (x) { return Object.assign({}, x, { showGridLines: false }); });
    });
  }
  function embrulharExcelJs(E) {
    if (!E || !E.Workbook || E.__semGrade) return;
    try {
      const proto = Object.getPrototypeOf(new E.Workbook().xlsx);
      ["writeBuffer", "write", "writeFile"].forEach(function (m) {
        const orig = proto[m];
        if (typeof orig !== "function") return;
        proto[m] = function () {
          try { semGradeWorkbook(this.workbook); } catch (e) { console.warn("[xlsx-sem-grade] ExcelJS: " + ((e && e.message) || e)); }
          return orig.apply(this, arguments);
        };
      });
      E.__semGrade = true;
    } catch (e) { console.warn("[xlsx-sem-grade] ExcelJS: " + ((e && e.message) || e)); }
  }

  const g = typeof window !== "undefined" ? window : globalThis;
  function aplicar() { embrulharXlsx(g.XLSX); embrulharExcelJs(g.ExcelJS); }
  aplicar();
  if (typeof document !== "undefined") document.addEventListener("DOMContentLoaded", aplicar);
  g.XlsxSemGrade = { aplicar: aplicar, embrulharXlsx: embrulharXlsx, embrulharExcelJs: embrulharExcelJs, semGradeBytes: semGradeBytes };
})();
