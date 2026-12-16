/* DANFE (retrato) de uma NF-e recebida, para anexar ao lembrete semanal do cartão de crédito (Dani, 16/12/2026).

   Monta o PDF direto (sem biblioteca), no layout do Manual de Orientação do DANFE: canhoto, quadro do emitente,
   quadro DANFE (entrada/saída, número, série, folha), código de barras CODE-128C da chave de acesso, natureza e
   protocolo, destinatário, fatura/duplicatas, cálculo do imposto, transportador/volumes, produtos e dados adicionais.
   Os dados vêm do XML importado na tela Cartão de crédito › Notas fiscais recebidas:
   - resumo: cartao_clara/notas_recebidas (notas[chave]);
   - detalhe: cartao_clara/notas_recebidas_det_<AAAAMM> (notas[chave]) — impostos, transporte, itens etc.
   Nota importada antes do detalhe existir sai com o que o resumo tem. */
const zlib = require("zlib");

const W = 595.28;
const H = 841.89;
const M = 16;
const LW = W - 2 * M;

/* ---------- formatação ---------- */
const nb = (v) => { const n = Number(String(v == null ? "" : v).replace(",", ".")); return Number.isFinite(n) ? n : 0; };
const fmt = (v, min, max) => nb(v).toLocaleString("pt-BR", { minimumFractionDigits: min, maximumFractionDigits: max == null ? min : max });
const din = (v) => fmt(v, 2);
const dataBr = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "");
const hora = (iso) => (/T\d{2}:\d{2}/.test(String(iso || "")) ? String(iso).slice(11, 19) : "");
const docFmt = (d) => {
  const s = String(d || "").replace(/\D/g, "");
  if (s.length === 14) return s.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  if (s.length === 11) return s.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  return String(d || "");
};
const cepFmt = (c) => String(c || "").replace(/\D/g, "").replace(/^(\d{5})(\d{3})$/, "$1-$2");
const foneFmt = (f) => {
  const s = String(f || "").replace(/\D/g, "");
  if (s.length === 11) return s.replace(/^(\d{2})(\d{5})(\d{4})$/, "($1) $2-$3");
  if (s.length === 10) return s.replace(/^(\d{2})(\d{4})(\d{4})$/, "($1) $2-$3");
  return String(f || "");
};
const chaveFmt = (c) => String(c || "").replace(/(\d{4})(?=\d)/g, "$1 ");
const numNF = (n) => String(n || "").replace(/\D/g, "").padStart(9, "0").replace(/^(\d{3})(\d{3})(\d{3})$/, "$1.$2.$3");
const MOD_FRETE = { "0": "0-Por conta do Emit", "1": "1-Por conta do Dest", "2": "2-Por conta de Terceiros", "3": "3-Próprio por conta do Rem",
  "4": "4-Próprio por conta do Dest", "9": "9-Sem Transporte" };
const PAG = { "01": "Dinheiro", "02": "Cheque", "03": "Cartão de crédito", "04": "Cartão de débito", "05": "Crédito loja",
  "10": "Vale alimentação", "11": "Vale refeição", "12": "Vale presente", "13": "Vale combustível", "14": "Duplicata mercantil",
  "15": "Boleto bancário", "16": "Depósito bancário", "17": "PIX", "18": "Transferência", "19": "Fidelidade", "20": "PIX", "90": "Sem pagamento",
  "91": "Pagamento posterior", "99": "Outros" };

/* ---------- texto no PDF ---------- */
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

// Larguras da Helvetica (milésimos do tamanho) para os caracteres comuns; o resto usa 556.
const LARG = (() => {
  const t = {};
  const set = (chars, w) => { for (const c of chars) t[c] = w; };
  set(" !,./:;Iijl|", 278); set("()-[]`ftr", 333); set("*", 389); set("\"", 355);
  set("Jcksvxyz", 500); set("0123456789$#?_abdeghnopqLTZu", 556); set("ABEKPVFSXY&", 667);
  set("CDHNRUw", 722); set("GOQ", 778); set("mMW", 833); set("%", 889); set("@", 1015);
  return t;
})();
function larg(s, tam, negrito) {
  let w = 0;
  for (const ch of String(s == null ? "" : s)) w += LARG[ch.normalize("NFD")[0]] || 556;
  return (w / 1000) * tam * (negrito ? 1.06 : 1);
}
function cortar(s, max, tam, negrito) {
  s = String(s == null ? "" : s);
  if (larg(s, tam, negrito) <= max) return s;
  while (s.length > 1 && larg(s + "…", tam, negrito) > max) s = s.slice(0, -1);
  return s.trimEnd() + "…";
}
function quebrar(s, max, tam, negrito) {
  const linhas = [];
  let atual = "";
  String(s || "").split(/\s+/).filter(Boolean).forEach((p) => {
    // Palavra maior que a linha: corta em pedaços.
    while (larg(p, tam, negrito) > max && p.length > 1) {
      if (atual) { linhas.push(atual); atual = ""; }
      let k = p.length;
      while (k > 1 && larg(p.slice(0, k), tam, negrito) > max) k--;
      linhas.push(p.slice(0, k));
      p = p.slice(k);
    }
    const t = atual ? atual + " " + p : p;
    if (larg(t, tam, negrito) > max && atual) { linhas.push(atual); atual = p; } else atual = t;
  });
  if (atual) linhas.push(atual);
  return linhas;
}

/* ---------- código de barras CODE-128C (chave de acesso, 44 dígitos) ---------- */
const C128 = ("212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112").split(" ");
function code128c(digitos) {
  const d = String(digitos || "").replace(/\D/g, "");
  if (!d || d.length % 2) return null;
  const vals = [105];
  for (let i = 0; i < d.length; i += 2) vals.push(Number(d.slice(i, i + 2)));
  let soma = 105;
  for (let i = 1; i < vals.length; i++) soma += vals[i] * i;
  vals.push(soma % 103, 106);
  return vals.map((v) => C128[v]).join("");
}

/* ---------- página ---------- */
class Pagina {
  constructor() { this.ops = []; }
  y(top) { return (H - top).toFixed(2); }
  texto(x, top, s, tam, negrito, cor) {
    if (s == null || s === "") return;
    this.ops.push(`BT /${negrito ? "F2" : "F1"} ${tam} Tf ${cor || "0 0 0"} rg ${x.toFixed(2)} ${this.y(top)} Td (${pdfTexto(s)}) Tj ET`);
  }
  textoAl(x, w, top, s, tam, negrito, al) {
    if (s == null || s === "") return;
    s = cortar(s, w - 4, tam, negrito);
    const lw = larg(s, tam, negrito);
    const xx = al === "d" ? x + w - 2 - lw : (al === "c" ? x + (w - lw) / 2 : x + 2);
    this.texto(xx, top, s, tam, negrito);
  }
  caixa(x, top, w, h) { this.ops.push(`0.5 w 0 0 0 RG ${x.toFixed(2)} ${(H - top - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S`); }
  cheio(x, top, w, h) { this.ops.push(`0 0 0 rg ${x.toFixed(3)} ${(H - top - h).toFixed(2)} ${w.toFixed(3)} ${h.toFixed(2)} re f`); }
  vline(x, top, h) { this.ops.push(`0.5 w 0 0 0 RG ${x.toFixed(2)} ${this.y(top)} m ${x.toFixed(2)} ${this.y(top + h)} l S`); }
  hline(x, top, w) { this.ops.push(`0.25 w 0.6 0.6 0.6 RG ${x.toFixed(2)} ${this.y(top)} m ${(x + w).toFixed(2)} ${this.y(top)} l S`); }
  tracejada(top) { this.ops.push(`[3 2] 0 d 0.5 w 0 0 0 RG ${M.toFixed(2)} ${this.y(top)} m ${(W - M).toFixed(2)} ${this.y(top)} l S [] 0 d`); }
  /** Campo do DANFE: caixa com rótulo pequeno no alto e o valor embaixo. */
  campo(x, top, w, h, rotulo, valor, op) {
    op = op || {};
    this.caixa(x, top, w, h);
    this.texto(x + 2, top + 6, cortar(String(rotulo).toUpperCase(), w - 4, 5), 5);
    this.textoAl(x, w, top + h - 4, valor, op.tam || 7.5, op.negrito, op.al);
  }
  secao(top, s) { this.texto(M, top + 7, s, 6.5, true); }
  barras(x, top, w, h, chave) {
    const pad = code128c(chave);
    if (!pad) return;
    const modulos = [...pad].reduce((n, c) => n + Number(c), 0);
    const mw = w / modulos;
    let cx = x;
    [...pad].forEach((c, i) => {
      const ww = Number(c) * mw;
      if (i % 2 === 0) this.cheio(cx, top, ww, h);
      cx += ww;
    });
  }
}

/** Junta resumo e detalhe num formato só (nota antiga, sem detalhe, usa o que o resumo tem). */
function normalizar(r, det) {
  r = r || {};
  const d = det || {};
  const ide = d.ide || {};
  const emit = d.emit || { nome: r.emitente, fant: r.razao, doc: r.cnpj, ie: r.ie,
    end: { lgr: r.endereco, bairro: r.bairro, mun: r.municipio, uf: r.uf, cep: r.cep } };
  const dest = d.dest || { nome: r.destinoNome, doc: r.destino, end: {} };
  const tot = d.tot || (r.totais ? { vProd: nb(r.totais.vProd) / 100, vDesc: nb(r.totais.vDesc) / 100, vFrete: nb(r.totais.vFrete) / 100,
    vOutro: nb(r.totais.vOutro) / 100, vNF: nb(r.valor) / 100 } : { vNF: nb(r.valor) / 100, vProd: nb(r.valor) / 100 });
  const itens = (d.itens || (r.itensLista || []).map((i) => ({ desc: i.desc, ncm: i.ncm, cfop: i.cfop, un: i.un, q: i.qtd, vUn: i.vUnit, vTot: nb(i.vTotal) / 100 }))).slice();
  if (!itens.length && r.produto) itens.push({ desc: r.produto + (r.itens > 1 ? " (e mais " + (r.itens - 1) + " item(ns) no XML)" : "") });
  if (r.itens > itens.length && itens.length) itens.push({ desc: "… e mais " + (r.itens - itens.length) + " item(ns) no XML da nota." });
  return {
    chave: r.chave, numero: ide.nNF || r.numero, serie: ide.serie || r.serie, tpNF: ide.tpNF != null ? ide.tpNF : "1",
    emissao: ide.dhEmi || ide.dEmi || r.data, saida: ide.dhSaiEnt || ide.dSaiEnt || "", horaSaida: ide.hSaiEnt || hora(ide.dhSaiEnt),
    natOp: ide.natOp || r.natOp || "", emit, dest, tot, itens,
    transp: d.transp || {}, dup: d.dup || [],
    pag: d.pag || (r.pagamentos || []).map((p) => ({ tipo: p.tipo, v: nb(p.valor) / 100 })),
    infCpl: d.infCpl != null ? d.infCpl : (r.infCpl || ""), infFisco: d.infFisco || "",
    prot: d.prot || { n: r.protocolo, dh: r.autorizadaEm }
  };
}

/* ---------- produtos ---------- */
const COLS = [
  { k: "cod", r: "CÓDIGO", w: 44 }, { k: "desc", r: "DESCRIÇÃO DO PRODUTO / SERVIÇO", w: 152 }, { k: "ncm", r: "NCM/SH", w: 36 },
  { k: "cst", r: "O/CST", w: 22, al: "c" }, { k: "cfop", r: "CFOP", w: 22, al: "c" }, { k: "un", r: "UN", w: 20, al: "c" },
  { k: "q", r: "QUANT", w: 38, al: "d", f: (v) => fmt(v, 0, 4) }, { k: "vUn", r: "VALOR UNIT", w: 42, al: "d", f: (v) => fmt(v, 2, 4) },
  { k: "vTot", r: "VALOR TOTAL", w: 44, al: "d", f: din }, { k: "vBC", r: "B.CÁLC ICMS", w: 40, al: "d", f: din },
  { k: "vICMS", r: "VALOR ICMS", w: 34, al: "d", f: din }, { k: "vIPI", r: "VALOR IPI", w: 30, al: "d", f: din },
  { k: "pICMS", r: "ALÍQ. ICMS", w: LW - 524, al: "d", f: (v) => fmt(v, 0, 2) }, { k: "pIPI", r: "ALÍQ. IPI", w: 0, al: "d", f: (v) => fmt(v, 0, 2) }
];
COLS[12].w = (LW - 524) / 2;
COLS[13].w = (LW - 524) / 2;
const T_ITEM = 6;
const L_ITEM = 7;
const altItem = (it) => 3 + Math.max(1, quebrar(it.desc || "", COLS[1].w - 4, T_ITEM).length) * L_ITEM;

/** Quadro do emitente, DANFE, chave, natureza/protocolo e inscrições; em todas as folhas. Devolve o topo seguinte. */
function cabecalho(p, n, top, folha, folhas) {
  const h = 104;
  const wE = 232;
  const wD = 104;
  const wC = LW - wE - wD;
  p.caixa(M, top, wE, h);
  p.textoAl(M, wE, top + 8, "IDENTIFICAÇÃO DO EMITENTE", 5, false, "c");
  const nome = quebrar(n.emit.nome || "", wE - 10, 9, true).slice(0, 2);
  nome.forEach((l, i) => p.textoAl(M, wE, top + 24 + i * 11, l, 9, true, "c"));
  const e = n.emit.end || {};
  const linhas = [
    [e.lgr, e.nro].filter(Boolean).join(", ") + (e.cpl ? " - " + e.cpl : ""),
    [e.bairro, cepFmt(e.cep) ? "CEP " + cepFmt(e.cep) : ""].filter(Boolean).join(" - "),
    [e.mun, e.uf].filter(Boolean).join(" - ") + (e.fone ? "   Fone: " + foneFmt(e.fone) : "")
  ].filter(Boolean);
  const t0 = top + 28 + nome.length * 11;
  linhas.forEach((l, i) => p.textoAl(M, wE, t0 + i * 9, l, 7, false, "c"));
  const xd = M + wE;
  p.caixa(xd, top, wD, h);
  p.textoAl(xd, wD, top + 16, "DANFE", 13, true, "c");
  p.textoAl(xd, wD, top + 26, "DOCUMENTO AUXILIAR DA", 6, false, "c");
  p.textoAl(xd, wD, top + 33, "NOTA FISCAL ELETRÔNICA", 6, false, "c");
  p.texto(xd + 8, top + 47, "0 - ENTRADA", 6.5);
  p.texto(xd + 8, top + 56, "1 - SAÍDA", 6.5);
  p.caixa(xd + wD - 26, top + 41, 16, 16);
  p.textoAl(xd + wD - 26, 16, top + 53, String(n.tpNF), 10, true, "c");
  p.textoAl(xd, wD, top + 73, "Nº " + numNF(n.numero), 9, true, "c");
  p.textoAl(xd, wD, top + 84, "SÉRIE " + String(n.serie || "").padStart(3, "0"), 8, true, "c");
  p.textoAl(xd, wD, top + 96, "FOLHA " + folha + "/" + folhas, 7.5, false, "c");
  const xc = xd + wD;
  p.caixa(xc, top, wC, 42);
  p.barras(xc + 10, top + 5, wC - 20, 32, n.chave);
  p.campo(xc, top + 42, wC, 22, "Chave de acesso", chaveFmt(n.chave), { tam: 7.6, negrito: true, al: "c" });
  p.caixa(xc, top + 64, wC, h - 64);
  p.textoAl(xc, wC, top + 78, "Consulta de autenticidade no portal nacional da NF-e", 7, false, "c");
  p.textoAl(xc, wC, top + 88, "www.nfe.fazenda.gov.br/portal", 7, true, "c");
  p.textoAl(xc, wC, top + 98, "ou no site da Sefaz Autorizadora", 7, false, "c");
  top += h;
  const prot = [n.prot.n, n.prot.dh ? dataBr(n.prot.dh) + " " + hora(n.prot.dh) : ""].filter(Boolean).join(" - ");
  p.campo(M, top, wE + wD, 20, "Natureza da operação", n.natOp);
  p.campo(M + wE + wD, top, wC, 20, "Protocolo de autorização de uso", prot, { al: "c" });
  top += 20;
  const w3 = LW / 3;
  p.campo(M, top, w3, 20, "Inscrição estadual", n.emit.ie);
  p.campo(M + w3, top, w3, 20, "Inscrição estadual do subst. trib.", n.emit.iest);
  p.campo(M + 2 * w3, top, w3, 20, "CNPJ / CPF", docFmt(n.emit.doc));
  return top + 20;
}

function canhoto(p, n, top) {
  const wNf = 110;
  const wT = LW - wNf;
  p.caixa(M, top, wT, 22);
  const txt = "RECEBEMOS DE " + (n.emit.nome || "").toUpperCase() + " OS PRODUTOS E/OU SERVIÇOS CONSTANTES DA NOTA FISCAL ELETRÔNICA INDICADA AO LADO. EMISSÃO: "
    + dataBr(n.emissao) + " VALOR TOTAL: R$ " + din(n.tot.vNF) + " DESTINATÁRIO: " + (n.dest.nome || "").toUpperCase();
  quebrar(txt, wT - 6, 5.5).slice(0, 3).forEach((l, i) => p.texto(M + 3, top + 7 + i * 6.5, l, 5.5));
  p.campo(M, top + 22, 110, 22, "Data de recebimento", "");
  p.campo(M + 110, top + 22, wT - 110, 22, "Identificação e assinatura do recebedor", "");
  p.caixa(M + wT, top, wNf, 44);
  p.textoAl(M + wT, wNf, top + 13, "NF-e", 11, true, "c");
  p.textoAl(M + wT, wNf, top + 26, "Nº " + numNF(n.numero), 8.5, true, "c");
  p.textoAl(M + wT, wNf, top + 37, "SÉRIE " + String(n.serie || "").padStart(3, "0"), 8, true, "c");
  p.tracejada(top + 49);
  return top + 54;
}

/** Produtos de uma folha: cabeçalho, linhas e as colunas até o fundo da área. */
function blocoItens(p, itens, top, fundo) {
  const ini = top;
  let x = M;
  COLS.forEach((c) => {
    const ls = quebrar(c.r, c.w - 6, 5);
    ls.slice(0, 2).forEach((l, k) => p.textoAl(x, c.w, top + (ls.length > 1 ? 6.5 : 9.5) + k * 5.5, l, 5, false, "c"));
    x += c.w;
  });
  p.caixa(M, top, LW, 15);
  top += 15;
  itens.forEach((it, idx) => {
    let xx = M;
    const desc = quebrar(it.desc || "", COLS[1].w - 4, T_ITEM);
    COLS.forEach((c) => {
      if (c.k === "desc") desc.forEach((l, k) => p.texto(xx + 2, top + 7 + k * L_ITEM, l, T_ITEM));
      else {
        const v = it[c.k];
        const s = v == null || v === "" ? "" : (c.f ? c.f(v) : String(v));
        // Código do produto: diminui a letra para caber inteiro (como nos DANFEs dos emitentes).
        const tam = c.k === "cod" ? Math.max(4.2, Math.min(T_ITEM, T_ITEM * (c.w - 4) / Math.max(1, larg(s, T_ITEM)))) : T_ITEM;
        p.textoAl(xx, c.w, top + 7, s, tam, false, c.al);
      }
      xx += c.w;
    });
    top += altItem(it);
    if (idx < itens.length - 1) p.hline(M, top, LW);
  });
  p.caixa(M, ini + 15, LW, fundo - ini - 15);
  x = M;
  COLS.forEach((c, i) => { if (i) p.vline(x, ini, fundo - ini); x += c.w; });
}

/** Monta o DANFE (Buffer do PDF) a partir do resumo e do detalhe guardados. */
function notaPdf(resumo, det) {
  const n = normalizar(resumo, det);
  const t = n.tot;
  const FUNDO = H - M - 10;
  const ADIC = 78;
  const dupLinhas = Math.ceil(Math.min(n.dup.length, 24) / 6);
  // Topo dos produtos na 1ª folha: canhoto 54 + cabeçalho 144 + destinatário 69 + fatura + imposto 49 + transporte 69 + título 9.
  const topoItens1 = M + 54 + 144 + 69 + 9 + (dupLinhas ? dupLinhas * 24 : 18) + 49 + 69 + 9;
  const fundo1 = FUNDO - ADIC - 9;
  const topoItensN = M + 144 + 9;
  const folhasItens = [[]];
  let usado = topoItens1 + 15;
  let limite = fundo1;
  n.itens.forEach((it) => {
    const a = altItem(it);
    if (usado + a > limite && folhasItens[folhasItens.length - 1].length) {
      folhasItens.push([]);
      usado = topoItensN + 15;
      limite = FUNDO;
    }
    folhasItens[folhasItens.length - 1].push(it);
    usado += a;
  });
  const folhas = folhasItens.length;
  const paginas = [];

  let p = new Pagina();
  paginas.push(p);
  let top = canhoto(p, n, M);
  top = cabecalho(p, n, top, 1, folhas);
  p.secao(top, "DESTINATÁRIO / REMETENTE");
  top += 9;
  const de = n.dest.end || {};
  p.campo(M, top, LW - 200, 20, "Nome / razão social", n.dest.nome, { negrito: true });
  p.campo(M + LW - 200, top, 120, 20, "CNPJ / CPF", docFmt(n.dest.doc), { al: "c" });
  p.campo(M + LW - 80, top, 80, 20, "Data da emissão", dataBr(n.emissao), { al: "c" });
  top += 20;
  p.campo(M, top, LW - 260, 20, "Endereço", [de.lgr, de.nro].filter(Boolean).join(", ") + (de.cpl ? " - " + de.cpl : ""));
  p.campo(M + LW - 260, top, 110, 20, "Bairro / distrito", de.bairro);
  p.campo(M + LW - 150, top, 70, 20, "CEP", cepFmt(de.cep), { al: "c" });
  p.campo(M + LW - 80, top, 80, 20, "Data da saída/entrada", dataBr(n.saida), { al: "c" });
  top += 20;
  p.campo(M, top, LW - 300, 20, "Município", de.mun);
  p.campo(M + LW - 300, top, 100, 20, "Fone / fax", foneFmt(de.fone));
  p.campo(M + LW - 200, top, 30, 20, "UF", de.uf, { al: "c" });
  p.campo(M + LW - 170, top, 90, 20, "Inscrição estadual", n.dest.ie);
  p.campo(M + LW - 80, top, 80, 20, "Hora da saída/entrada", n.horaSaida, { al: "c" });
  top += 20;
  p.secao(top, "FATURA / DUPLICATAS");
  top += 9;
  if (n.dup.length) {
    const wd = LW / 6;
    n.dup.slice(0, 24).forEach((d, i) => {
      const x = M + (i % 6) * wd;
      const tt = top + Math.floor(i / 6) * 24;
      p.caixa(x, tt, wd, 24);
      p.texto(x + 3, tt + 7, "Num.: " + (d.n || ""), 6);
      p.texto(x + 3, tt + 14, "Venc.: " + dataBr(d.venc), 6);
      p.texto(x + 3, tt + 21, "Valor: R$ " + din(d.v), 6, true);
    });
    top += dupLinhas * 24;
  } else {
    const pags = n.pag.map((x) => (PAG[x.tipo] || x.tipo || "") + (nb(x.v) ? " R$ " + din(x.v) : "")).join("   ·   ");
    p.caixa(M, top, LW, 18);
    p.texto(M + 3, top + 11.5, cortar("Pagamento: " + (pags || "não informado"), LW - 6, 7), 7);
    top += 18;
  }
  p.secao(top, "CÁLCULO DO IMPOSTO");
  top += 9;
  const imp1 = [["Base de cálc. do ICMS", t.vBC], ["Valor do ICMS", t.vICMS], ["Base de cálc. ICMS S.T.", t.vBCST], ["Valor do ICMS subst.", t.vST],
    ["V. imp. importação", t.vII], ["V. ICMS UF remet.", t.vICMSUFRemet], ["V. FCP UF dest.", t.vFCPUFDest], ["V. total produtos", t.vProd]];
  const imp2 = [["Valor do frete", t.vFrete], ["Valor do seguro", t.vSeg], ["Desconto", t.vDesc], ["Outras despesas", t.vOutro],
    ["Valor total IPI", t.vIPI], ["V. ICMS UF dest.", t.vICMSUFDest], ["V. tot. trib.", t.vTotTrib], ["V. total da nota", t.vNF]];
  const wi = LW / 8;
  imp1.forEach(([r, v], i) => p.campo(M + i * wi, top, wi, 20, r, din(v), { al: "d" }));
  top += 20;
  imp2.forEach(([r, v], i) => p.campo(M + i * wi, top, wi, 20, r, din(v), { al: "d", negrito: i === 7 }));
  top += 20;
  p.secao(top, "TRANSPORTADOR / VOLUMES TRANSPORTADOS");
  top += 9;
  const tr = n.transp || {};
  const vol = tr.vol || {};
  p.campo(M, top, LW - 330, 20, "Nome / razão social", tr.nome);
  p.campo(M + LW - 330, top, 100, 20, "Frete por conta", MOD_FRETE[tr.mod] || tr.mod || "");
  p.campo(M + LW - 230, top, 55, 20, "Código ANTT", tr.rntc);
  p.campo(M + LW - 175, top, 60, 20, "Placa do veículo", tr.placa);
  p.campo(M + LW - 115, top, 25, 20, "UF", tr.placaUF, { al: "c" });
  p.campo(M + LW - 90, top, 90, 20, "CNPJ / CPF", docFmt(tr.doc));
  top += 20;
  p.campo(M, top, LW - 245, 20, "Endereço", tr.ender);
  p.campo(M + LW - 245, top, 130, 20, "Município", tr.mun);
  p.campo(M + LW - 115, top, 25, 20, "UF", tr.uf, { al: "c" });
  p.campo(M + LW - 90, top, 90, 20, "Inscrição estadual", tr.ie);
  top += 20;
  const wv = LW / 6;
  [["Quantidade", vol.qVol, "d"], ["Espécie", vol.esp], ["Marca", vol.marca], ["Numeração", vol.nVol],
    ["Peso bruto", vol.pesoB != null ? fmt(vol.pesoB, 3) : "", "d"], ["Peso líquido", vol.pesoL != null ? fmt(vol.pesoL, 3) : "", "d"]]
    .forEach(([r, v, al], i) => p.campo(M + i * wv, top, wv, 20, r, v || "", { al }));
  top += 20;
  p.secao(top, "DADOS DOS PRODUTOS / SERVIÇOS");
  top += 9;
  blocoItens(p, folhasItens[0], top, fundo1);
  top = fundo1;
  p.secao(top, "DADOS ADICIONAIS");
  top += 9;
  const wF = 170;
  p.caixa(M, top, LW - wF, ADIC);
  p.texto(M + 2, top + 6, "INFORMAÇÕES COMPLEMENTARES", 5);
  const maxL = Math.floor((ADIC - 10) / 6.5);
  let comp = quebrar(n.infCpl, LW - wF - 6, 5.8);
  if (comp.length > maxL) comp = comp.slice(0, maxL - 1).concat(["(continua no XML da nota)"]);
  comp.forEach((l, i) => p.texto(M + 3, top + 13 + i * 6.5, l, 5.8));
  p.caixa(M + LW - wF, top, wF, ADIC);
  p.texto(M + LW - wF + 2, top + 6, "RESERVADO AO FISCO", 5);
  quebrar(n.infFisco, wF - 6, 5.8).slice(0, maxL).forEach((l, i) => p.texto(M + LW - wF + 3, top + 13 + i * 6.5, l, 5.8));

  for (let f = 1; f < folhas; f++) {
    p = new Pagina();
    paginas.push(p);
    let tt = cabecalho(p, n, M, f + 1, folhas);
    p.secao(tt, "DADOS DOS PRODUTOS / SERVIÇOS (continuação)");
    tt += 9;
    blocoItens(p, folhasItens[f], tt, FUNDO);
  }
  paginas.forEach((pg) => pg.texto(M, H - M + 7, "Impresso pelo Integra a partir do XML autorizado da NF-e.", 5, false, "0.4 0.4 0.4"));
  return montarPdf(paginas.map((pg) => pg.ops.join("\n")));
}

/** Arquivo PDF com as páginas (conteúdo comprimido) e as fontes Helvetica / Helvetica-Bold. */
function montarPdf(conteudos) {
  const objs = [];
  const add = (s) => { objs.push(s); return objs.length; };
  const catalogo = add(null);
  const paginasId = add(null);
  const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const kids = [];
  conteudos.forEach((c) => {
    const cont = add({ stream: zlib.deflateSync(Buffer.from(c, "latin1")) });
    kids.push(add(`<< /Type /Page /Parent ${paginasId} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${cont} 0 R >>`));
  });
  objs[catalogo - 1] = `<< /Type /Catalog /Pages ${paginasId} 0 R >>`;
  objs[paginasId - 1] = `<< /Type /Pages /Kids [${kids.map((k) => k + " 0 R").join(" ")}] /Count ${kids.length} >>`;
  const partes = [Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "latin1")];
  let pos = partes[0].length;
  const offsets = [];
  objs.forEach((o, i) => {
    offsets.push(pos);
    const b = o && o.stream
      ? Buffer.concat([Buffer.from(`${i + 1} 0 obj\n<< /Length ${o.stream.length} /Filter /FlateDecode >>\nstream\n`, "latin1"), o.stream, Buffer.from("\nendstream\nendobj\n", "latin1")])
      : Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`, "latin1");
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
  const emit = String((n && n.emitente) || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return "NF-" + ((n && n.numero) || "") + (emit ? "-" + emit : "") + ".pdf";
}

module.exports = { notaPdf, nomeArquivo, code128c };
