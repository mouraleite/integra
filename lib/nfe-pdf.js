/* PDF simples de uma NF-e recebida (Dani, 16/12/2026), para anexar ao lembrete semanal do cartão de crédito.

   Monta o arquivo PDF direto (sem biblioteca): uma ou mais páginas A4 com emitente, número, chave de acesso,
   destinatário, pagamento, itens, totais e informações complementares. Os dados vêm da nota guardada pela tela
   Cartão de crédito › Notas fiscais recebidas (cartao_clara/notas_recebidas), lida do XML da NF-e.
   É uma representação simplificada: não substitui o DANFE oficial (sem código de barras). */

const W = 595.28;
const H = 841.89;
const M = 28; // margem

const dataBr = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "");
const brl = (cent) => (Number(cent || 0) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (v, casas, max) => Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: max == null ? casas : max });
const docFmt = (d) => {
  const s = String(d || "").replace(/\D/g, "");
  if (s.length === 14) return s.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  if (s.length === 11) return s.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  return String(d || "");
};
const chaveFmt = (c) => String(c || "").replace(/(\d{4})(?=\d)/g, "$1 ");

const PAG = { "01": "Dinheiro", "02": "Cheque", "03": "Cartão de crédito", "04": "Cartão de débito", "05": "Crédito loja",
  "10": "Vale alimentação", "11": "Vale refeição", "12": "Vale presente", "13": "Vale combustível", "14": "Duplicata",
  "15": "Boleto", "16": "Depósito", "17": "PIX", "18": "Transferência", "19": "Fidelidade", "20": "PIX", "90": "Sem pagamento",
  "91": "Pagamento posterior", "99": "Outros" };

/** Texto para o PDF (WinAnsi): troca o que não existe na fonte padrão e escapa parênteses e barra. */
function pdfTexto(s) {
  let out = "";
  for (const ch of String(s == null ? "" : s).replace(/[\r\n\t]+/g, " ")) {
    let c = ch.charCodeAt(0);
    if (ch === "•") c = 0x95;
    else if (ch === "…") c = 0x85;
    else if (ch === "–" || ch === "—") c = 0x96;
    else if (ch === "“" || ch === "”") c = 0x22;
    else if (ch === "‘" || ch === "’") c = 0x27;
    else if (c > 255) c = 0x3f;
    if (c === 0x28 || c === 0x29 || c === 0x5c) out += "\\" + String.fromCharCode(c);
    else if (c < 32 || c > 126) out += "\\" + c.toString(8).padStart(3, "0");
    else out += String.fromCharCode(c);
  }
  return out;
}

// Largura aproximada da Helvetica (média por caractere), para cortar e quebrar texto.
const larg = (s, tam, negrito) => String(s || "").length * tam * (negrito ? 0.6 : 0.56);

function cortar(s, max, tam, negrito) {
  s = String(s == null ? "" : s);
  if (larg(s, tam, negrito) <= max) return s;
  while (s.length > 1 && larg(s + "…", tam, negrito) > max) s = s.slice(0, -1);
  return s.trimEnd() + "…";
}

function quebrar(s, max, tam) {
  const linhas = [];
  let atual = "";
  String(s || "").split(/\s+/).filter(Boolean).forEach((p) => {
    const t = atual ? atual + " " + p : p;
    if (larg(t, tam) > max && atual) { linhas.push(atual); atual = p; } else atual = t;
  });
  if (atual) linhas.push(atual);
  return linhas.map((l) => cortar(l, max, tam));
}

class Pagina {
  constructor() { this.ops = []; }
  y(top) { return (H - top).toFixed(2); }
  texto(x, top, s, tam, negrito, cor) {
    this.ops.push(`BT /${negrito ? "F2" : "F1"} ${tam} Tf ${cor || "0.11 0.18 0.14"} rg ${x.toFixed(2)} ${this.y(top)} Td (${pdfTexto(s)}) Tj ET`);
  }
  textoDir(xDir, top, s, tam, negrito) { this.texto(xDir - larg(s, tam, negrito), top, s, tam, negrito); }
  caixa(x, top, w, h, fundo) {
    if (fundo) this.ops.push(`${fundo} rg ${x.toFixed(2)} ${(H - top - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
    this.ops.push(`0.6 w 0.55 0.6 0.58 RG ${x.toFixed(2)} ${(H - top - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S`);
  }
  linha(x1, top, x2) { this.ops.push(`0.4 w 0.8 0.84 0.82 RG ${x1.toFixed(2)} ${this.y(top)} m ${x2.toFixed(2)} ${this.y(top)} l S`); }
  /** Campo com rótulo pequeno em cima e valor embaixo, dentro de uma caixa. */
  campo(x, top, w, h, rotulo, valor, tamValor, negrito) {
    this.caixa(x, top, w, h);
    this.texto(x + 4, top + 8, String(rotulo).toUpperCase(), 5.6, true, "0.35 0.42 0.4");
    this.texto(x + 4, top + 8 + (tamValor || 8.5) + 2, cortar(valor, w - 8, tamValor || 8.5, negrito), tamValor || 8.5, negrito);
  }
}

/** Monta o PDF (Buffer) da nota guardada. */
function notaPdf(n) {
  const paginas = [];
  let p = new Pagina();
  paginas.push(p);
  const LW = W - 2 * M;
  let top = M;

  // Aviso de representação simplificada.
  p.caixa(M, top, LW, 16, "0.91 0.95 0.93");
  p.texto(M + 6, top + 11, "Representação simplificada da NF-e, gerada pelo Integra a partir do XML. Não substitui o DANFE oficial.", 7, false, "0.06 0.33 0.21");
  top += 22;

  // Emitente e número.
  const wNf = 170;
  p.caixa(M, top, LW - wNf, 64);
  p.texto(M + 6, top + 14, cortar(n.emitente || "", LW - wNf - 12, 10.5, true), 10.5, true);
  if (n.razao && n.razao !== n.emitente) p.texto(M + 6, top + 25, cortar(n.razao, LW - wNf - 12, 7.5), 7.5);
  const end = [n.endereco, n.bairro, [n.municipio, n.uf].filter(Boolean).join(" - "), n.cep ? "CEP " + n.cep : ""].filter(Boolean).join(", ");
  quebrar(end, LW - wNf - 12, 7.5).slice(0, 2).forEach((l, i) => p.texto(M + 6, top + 36 + i * 9, l, 7.5));
  p.texto(M + 6, top + 58, "CNPJ " + docFmt(n.cnpj) + (n.ie ? "   ·   IE " + n.ie : ""), 7.5);
  const xn = M + LW - wNf;
  p.caixa(xn, top, wNf, 64);
  p.texto(xn + 8, top + 14, "NF-e", 11, true, "0.06 0.33 0.21");
  p.texto(xn + 8, top + 30, "Nº " + (n.numero || "") + "   Série " + (n.serie || ""), 9.5, true);
  p.texto(xn + 8, top + 43, "Emissão " + dataBr(n.data), 8);
  p.texto(xn + 8, top + 55, "Valor R$ " + brl(n.valor), 8.5, true);
  top += 64;

  p.campo(M, top, LW, 24, "Chave de acesso", chaveFmt(n.chave), 9, true);
  top += 24;
  p.campo(M, top, LW * 0.6, 24, "Natureza da operação", n.natOp || "", 8);
  p.campo(M + LW * 0.6, top, LW * 0.4, 24, "Protocolo de autorização", [n.protocolo, n.autorizadaEm ? dataBr(n.autorizadaEm) + " " + String(n.autorizadaEm).slice(11, 16) : ""].filter(Boolean).join(" · "), 8);
  top += 30;

  // Destinatário.
  p.texto(M, top + 6, "DESTINATÁRIO", 7, true, "0.06 0.33 0.21");
  top += 9;
  p.campo(M, top, LW * 0.7, 24, "Nome / razão social", n.destinoNome || "", 8.5, true);
  p.campo(M + LW * 0.7, top, LW * 0.3, 24, "CNPJ / CPF", docFmt(n.destino), 8.5);
  top += 30;

  // Pagamento.
  const pags = (Array.isArray(n.pagamentos) && n.pagamentos.length ? n.pagamentos : (n.pag || []).map((c) => ({ tipo: c })))
    .map((x) => (PAG[x.tipo] || x.tipo || "") + (x.valor ? " R$ " + brl(x.valor) : "")).join("   ·   ");
  p.campo(M, top, LW, 24, "Forma de pagamento informada na nota", pags || "—", 8.5);
  top += 30;

  // Itens.
  const cols = [
    { r: "Descrição do produto / serviço", w: LW - 300 },
    { r: "NCM", w: 50 }, { r: "CFOP", w: 36 }, { r: "Qtd.", w: 50, d: true }, { r: "Un.", w: 30 },
    { r: "V. unit.", w: 64, d: true }, { r: "V. total", w: 70, d: true }
  ];
  const cabecalho = () => {
    p.texto(M, top + 6, "PRODUTOS / SERVIÇOS", 7, true, "0.06 0.33 0.21");
    top += 9;
    p.caixa(M, top, LW, 14, "0.06 0.33 0.21");
    let x = M;
    cols.forEach((c) => {
      const t = c.r;
      p.ops.push(`BT /F2 6.5 Tf 1 1 1 rg ${(c.d ? x + c.w - 4 - larg(t, 6.5, true) : x + 4).toFixed(2)} ${p.y(top + 9.5)} Td (${pdfTexto(t)}) Tj ET`);
      x += c.w;
    });
    top += 14;
  };
  cabecalho();
  const itens = Array.isArray(n.itensLista) ? n.itensLista : [];
  itens.forEach((it, i) => {
    const desc = quebrar(it.desc || "", cols[0].w - 8, 7).slice(0, 3);
    const alt = 4 + desc.length * 9;
    if (top + alt > H - M - 120) {
      p = new Pagina();
      paginas.push(p);
      top = M;
      p.texto(M, top + 8, "NF-e Nº " + (n.numero || "") + " · " + cortar(n.emitente || "", 300, 8, true) + " (continuação)", 8, true);
      top += 14;
      cabecalho();
    }
    if (i % 2) p.caixa(M, top, LW, alt, "0.96 0.97 0.97");
    let x = M;
    desc.forEach((l, k) => p.texto(x + 4, top + 9 + k * 9, l, 7));
    x += cols[0].w;
    const vals = [it.ncm || "", it.cfop || "", num(it.qtd, 0, 4), it.un || "", num(Number(it.vUnit || 0), 2, 4), brl(it.vTotal)];
    vals.forEach((v, k) => {
      const c = cols[k + 1];
      if (c.d) p.textoDir(x + c.w - 4, top + 9, v, 7); else p.texto(x + 4, top + 9, cortar(v, c.w - 6, 7), 7);
      x += c.w;
    });
    top += alt;
    p.linha(M, top, M + LW);
  });
  if (n.itens > itens.length) {
    p.texto(M + 4, top + 10, "… e mais " + (n.itens - itens.length) + " item(ns) no XML da nota.", 7);
    top += 14;
  }
  if (!itens.length) {
    p.texto(M + 4, top + 10, (n.produto || "Itens não guardados") + (n.itens > 1 ? " e mais " + (n.itens - 1) + " item(ns)" : ""), 7.5);
    top += 14;
  }
  top += 8;

  // Totais.
  const t = n.totais || {};
  const tot = [["Valor dos produtos", t.vProd], ["Desconto", t.vDesc], ["Frete", t.vFrete], ["Outras despesas", t.vOutro], ["Valor total da nota", n.valor]];
  const wt = LW / tot.length;
  tot.forEach(([r, v], i) => p.campo(M + i * wt, top, wt, 26, r, "R$ " + brl(v), i === tot.length - 1 ? 10 : 8.5, i === tot.length - 1));
  top += 32;

  // Informações complementares.
  if (n.infCpl) {
    p.texto(M, top + 6, "INFORMAÇÕES COMPLEMENTARES", 7, true, "0.06 0.33 0.21");
    top += 9;
    const ls = quebrar(n.infCpl, LW - 10, 7).slice(0, 8);
    p.caixa(M, top, LW, 8 + ls.length * 9);
    ls.forEach((l, i) => p.texto(M + 5, top + 10 + i * 9, l, 7));
  }

  paginas.forEach((pg, i) => pg.texto(M, H - 14, "Página " + (i + 1) + " de " + paginas.length + " · NF-e " + (n.numero || "") + " · chave " + (n.chave || ""), 6.5, false, "0.45 0.5 0.48"));
  return montarPdf(paginas.map((pg) => pg.ops.join("\n")));
}

/** Arquivo PDF com as páginas (conteúdo já em operadores PDF) e as fontes Helvetica / Helvetica-Bold. */
function montarPdf(conteudos) {
  const objs = [];
  const add = (s) => { objs.push(s); return objs.length; };
  const catalogo = add(null);
  const paginasId = add(null);
  const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const kids = [];
  conteudos.forEach((c) => {
    const bytes = Buffer.from(c, "latin1");
    const cont = add({ stream: bytes });
    kids.push(add(`<< /Type /Page /Parent ${paginasId} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${cont} 0 R >>`));
  });
  objs[catalogo - 1] = `<< /Type /Catalog /Pages ${paginasId} 0 R >>`;
  objs[paginasId - 1] = `<< /Type /Pages /Kids [${kids.map((k) => k + " 0 R").join(" ")}] /Count ${kids.length} >>`;
  const partes = [Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "latin1")];
  let pos = partes[0].length;
  const offsets = [];
  objs.forEach((o, i) => {
    offsets.push(pos);
    let b;
    if (o && o.stream) {
      b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n<< /Length ${o.stream.length} >>\nstream\n`, "latin1"), o.stream, Buffer.from("\nendstream\nendobj\n", "latin1")]);
    } else {
      b = Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`, "latin1");
    }
    partes.push(b);
    pos += b.length;
  });
  const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("")
    + `trailer\n<< /Size ${objs.length + 1} /Root ${catalogo} 0 R >>\nstartxref\n${pos}\n%%EOF\n`;
  partes.push(Buffer.from(xref, "latin1"));
  return Buffer.concat(partes);
}

/** Nome do arquivo: NF-123-EMITENTE.pdf */
function nomeArquivo(n) {
  const emit = String(n.emitente || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return "NF-" + (n.numero || "") + (emit ? "-" + emit : "") + ".pdf";
}

module.exports = { notaPdf, nomeArquivo };
