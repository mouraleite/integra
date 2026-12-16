/* 14/12/2026: página de autenticação interna da Moura Leite (Integra), usada no acordo/TCD e na cessão.
   window.IntegraAutenticacaoPagina(pdf, PDFLib, { codigo, tipo, titulo, unidade, cliente, qrPng })
   Desenha uma página A4 com o logo do Integra, o selo "Autenticação interna · Moura Leite Loteamentos",
   os dados do documento e o QR Code. Os logos são opcionais: sem eles, a página sai só com o texto. */
(function () {
  const cache = {};
  async function bytesDe(url) {
    if (cache[url]) return cache[url];
    try {
      const r = await fetch(url, { cache: "force-cache" });
      if (!r.ok) return null;
      cache[url] = new Uint8Array(await r.arrayBuffer());
      return cache[url];
    } catch (e) { return null; }
  }
  // Helvetica padrão (WinAnsi) aceita os acentos do português; tira só o que não cabe nela.
  function texto(s) {
    return String(s == null ? "" : s).replace(/[\r\n\t]+/g, " ").replace(/[^\x20-\x7E -ÿ]/g, "").trim();
  }
  function dataHora(d) {
    const p = (n) => String(n).padStart(2, "0");
    return p(d.getDate()) + "/" + p(d.getMonth() + 1) + "/" + d.getFullYear() + " às " + p(d.getHours()) + ":" + p(d.getMinutes());
  }

  window.IntegraAutenticacaoPagina = async function (pdf, PDFLib, o) {
    const { StandardFonts, rgb } = PDFLib;
    const W = 595.28, H = 841.89, M = 48;
    const page = pdf.addPage([W, H]);
    const f = await pdf.embedFont(StandardFonts.Helvetica);
    const fb = await pdf.embedFont(StandardFonts.HelveticaBold);
    const verde = rgb(0.169, 0.365, 0.286), verdeEsc = rgb(0.06, 0.2, 0.13), cinza = rgb(0.39, 0.45, 0.52);
    const tinta = rgb(0.12, 0.16, 0.2), borda = rgb(0.85, 0.89, 0.87), claro = rgb(0.95, 0.97, 0.96), laranja = rgb(0.95, 0.44, 0.13);

    // Faixa verde no topo
    page.drawRectangle({ x: 0, y: H - 18, width: W, height: 18, color: verde });
    page.drawRectangle({ x: 0, y: H - 21, width: W, height: 3, color: laranja });

    // Logos
    const logoIntegra = await bytesDe("/assets/integra/logo-autenticacao.png");
    const logoML = await bytesDe("/assets/marca/logo-ml-autenticacao.png");
    let yTopo = H - 60;
    if (logoIntegra) {
      try {
        const img = await pdf.embedPng(logoIntegra);
        const h = 92, w = h * img.width / img.height;
        page.drawImage(img, { x: M, y: yTopo - h, width: w, height: h });
      } catch (e) { /* sem logo */ }
    }
    if (logoML) {
      try {
        const img = await pdf.embedPng(logoML);
        const h = 62, w = h * img.width / img.height;
        page.drawImage(img, { x: W - M - w, y: yTopo - h + 4, width: w, height: h });
      } catch (e) { /* sem logo */ }
    }

    // Título
    let y = yTopo - 128;
    page.drawText("AUTENTICAÇÃO INTERNA", { x: M, y, size: 20, font: fb, color: verdeEsc });
    y -= 20;
    page.drawText("MOURA LEITE LOTEAMENTOS · sistema Integra", { x: M, y, size: 11, font: f, color: cinza });
    y -= 14;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1, color: borda });

    // Cartão com os dados + QR
    const cartaoH = 230, cartaoY = y - 22 - cartaoH;
    page.drawRectangle({ x: M, y: cartaoY, width: W - 2 * M, height: cartaoH, color: claro, borderColor: borda, borderWidth: 1 });
    const qrTam = 180;
    if (o.qrPng) {
      const png = await pdf.embedPng(o.qrPng);
      page.drawRectangle({ x: W - M - qrTam - 24, y: cartaoY + (cartaoH - qrTam) / 2 - 6, width: qrTam + 12, height: qrTam + 12, color: rgb(1, 1, 1), borderColor: borda, borderWidth: 1 });
      page.drawImage(png, { x: W - M - qrTam - 18, y: cartaoY + (cartaoH - qrTam) / 2, width: qrTam, height: qrTam });
    }
    const larg = W - 2 * M - qrTam - 60;
    let ly = cartaoY + cartaoH - 34;
    const campo = (rot, val, grande) => {
      page.drawText(texto(rot).toUpperCase(), { x: M + 20, y: ly, size: 8.5, font: fb, color: cinza });
      ly -= grande ? 19 : 16;
      let v = texto(val || "-");
      const tam = grande ? 15 : 12, fonte = grande ? fb : f;
      while (v.length > 3 && fonte.widthOfTextAtSize(v, tam) > larg) v = v.slice(0, -2);
      page.drawText(v, { x: M + 20, y: ly, size: tam, font: fonte, color: grande ? verdeEsc : tinta });
      ly -= 20;
    };
    campo("Código de autenticação", o.codigo, true);
    campo("Documento", o.tipo);
    campo("Título", o.titulo);
    campo("Unidade", o.unidade);
    campo("Cliente", o.cliente);

    // Texto explicativo
    y = cartaoY - 30;
    const linhas = [
      "Este documento foi gerado e autenticado internamente pela Moura Leite Loteamentos,",
      "pelo sistema Integra, em " + dataHora(new Date()) + ".",
      "O QR Code e o código acima identificam esta versão do arquivo. Qualquer alteração no PDF",
      "deixa de corresponder ao registro guardado no Integra."
    ];
    linhas.forEach((l) => { page.drawText(texto(l), { x: M, y, size: 10.5, font: f, color: tinta }); y -= 15; });
    y -= 8;
    page.drawText("Para conferir: Integra › Assistente de Anexos, que lê o QR Code desta página.", { x: M, y, size: 10, font: f, color: cinza });

    // Rodapé
    page.drawLine({ start: { x: M, y: 60 }, end: { x: W - M, y: 60 }, thickness: 0.8, color: borda });
    page.drawText("Moura Leite Loteamentos · Autenticação interna · Integra", { x: M, y: 44, size: 9, font: fb, color: verde });
    const cod = texto(o.codigo || "");
    page.drawText(cod, { x: W - M - f.widthOfTextAtSize(cod, 9), y: 44, size: 9, font: f, color: cinza });
    return page;
  };
})();
