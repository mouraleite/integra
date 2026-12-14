/*
 * 13/12/2026: relatórios do portal do parceiro (funções puras; o servidor lê o banco e chama estas).
 * - Unidades (planilha): uma linha por lote, com cliente e CPF/CNPJ MASCARADOS aqui no servidor.
 * - A receber por mês (planilha ou PDF): carteira mês a mês (parcelas reais da conferência com o Sienge),
 *   na visão escolhida: carteira total, terrenista, empreendedor ou um sócio (mesmas regras da Parametrização parceiro).
 * - Mapa dos lotes (PDF): espelho por quadra com as cores do app.
 */
"use strict";

const core = require("./parceiro-core");
const { xlsx } = require("./xlsx-simples");
const { pdf } = require("./pdf-simples");

const num = (v) => Number(v) || 0;
const r2 = (v) => Math.round(num(v) * 100) / 100;
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const mesRot = (ym) => MESES[Number(String(ym).slice(5, 7)) - 1] + "/" + String(ym).slice(0, 4);
const dataBr = (s) => (s && String(s).length >= 10 ? String(s).slice(8, 10) + "/" + String(s).slice(5, 7) + "/" + String(s).slice(0, 4) : "");
const brl = (v) => "R$ " + num(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pctTxt = (v) => num(v).toLocaleString("pt-BR", { maximumFractionDigits: 3 }) + "%";

/** "JOÃO DA SILVA SOUZA" -> "João S. S." (primeiro nome inteiro; dos demais, só a inicial; sem de/da/dos). */
function mascararNome(n) {
  const P = String(n || "").trim().split(/\s+/).filter(Boolean);
  if (!P.length) return "";
  const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  const resto = P.slice(1).filter((w) => !/^(de|da|do|das|dos|e)$/i.test(w)).map((w) => w.charAt(0).toUpperCase() + ".");
  return [cap(P[0])].concat(resto).join(" ");
}
/** CPF -> ***.456.789-**; CNPJ -> **.345.678/****-**; outro -> só os 3 últimos dígitos. */
function mascararDoc(d) {
  const s = String(d || "").replace(/\D/g, "");
  if (s.length === 11) return `***.${s.slice(3, 6)}.${s.slice(6, 9)}-**`;
  if (s.length === 14) return `**.${s.slice(2, 5)}.${s.slice(5, 8)}/****-**`;
  return s ? "*".repeat(Math.max(0, s.length - 3)) + s.slice(-3) : "";
}

const SIT = { V: "Vendido", D: "Disponível", R: "Reserva técnica", C: "Reservado" };
function situacao(c, det) {
  if (c !== "V") return SIT[c] || "Outro";
  if (det.rel === "Q") return "Quitado";
  if (det.rel === "I") return "Inadimplente";
  return "Em dia";
}
const ordemUnid = (a, b) => String(a).localeCompare(String(b), "pt-BR", { numeric: true });

/** Linhas da planilha de unidades (lotes de área bruta ficam de fora, como no app). */
function linhasUnidades(lotes, vendas, hoje) {
  const mapa = core.mapaContratos(vendas);
  return (lotes || []).filter((l) => !core.areaBruta(l)).map((l) => {
    const c = core.codigoEstoque(l);
    const det = core.detalheLote(l, c, hoje, mapa);
    const vend = c === "V";
    return {
      emp: String(l.enterprise_name || l.enterprise_id || "").trim(), unid: String(l.name || l.id).trim(),
      cliente: vend ? mascararNome(l.customer_name) : "", doc: vend ? mascararDoc(l.customer_doc) : "",
      venda: vend ? det.venda || (l.date ? String(l.date).slice(0, 10) : "") : "", plano: vend ? det.plano || "" : "",
      valor: vend ? det.contrato || null : null, recebido: vend ? det.recebido || 0 : null,
      aReceber: vend ? det.aReceber || 0 : null, vencido: vend ? det.vencido || 0 : null,
      encargos: vend && det.contrato ? det.encargos || 0 : null,
      sit: situacao(c, det), area: r2(l.area)
    };
  }).sort((a, b) => a.emp.localeCompare(b.emp, "pt-BR") || ordemUnid(a.unid, b.unid));
}

/* % do terrenista na parceria: centro de custo com perc_terrenista (fora o "00") > 100 − perc_ml do centro base >
   percentual da obra (defaultPartnerShare) > default_partner_share. Mesma ordem da Parametrização parceiro. */
function pctTerrenista(parceria, ccRows) {
  const linhas = (ccRows || []).filter(Boolean);
  const nomes = {};
  core.centrosDaParceria(parceria).forEach((c) => { nomes[c.id] = c.nome; });
  const corp = (r) => String(r.tipo_cc || "") === "Corporativo";
  const comTerr = linhas.filter((r) => num(r.perc_terrenista) > 0 && num(r.perc_terrenista) < 100 && !corp(r));
  const parc = comTerr.find((r) => /parce(ir|ri)/i.test(nomes[String(r.id)] || "")) || comTerr.find((r) => !String(r.id).endsWith("00")) || comTerr[0];
  if (parc) return r2(parc.perc_terrenista);
  const base = linhas.find((r) => num(r.perc_ml) > 0 && num(r.perc_ml) < 100);
  if (base) return r2(100 - num(base.perc_ml));
  const obra = (Array.isArray(parceria && parceria.obras) ? parceria.obras : [])[0];
  const n = num(obra && obra.defaultPartnerShare) || num(parceria && parceria.default_partner_share);
  return n > 0 && n < 100 ? r2(n) : 0;
}

/** Visões da divisão: carteira total, terrenista, empreendedor e cada sócio (com o % efetivo no negócio). */
function visoes(parceria, ccRows) {
  const terr = pctTerrenista(parceria, ccRows);
  const out = [{ id: "carteira", nome: "Carteira total", pct: 100 }];
  if (terr > 0) {
    out.push({ id: "terrenista", nome: "Terrenista", pct: terr });
    out.push({ id: "empreendedor", nome: "Empreendedor", pct: r2(100 - terr) });
  }
  (Array.isArray(parceria && parceria.socios) ? parceria.socios : []).forEach((s) => {
    if (!s || s.id == null || !(num(s.sharePct) > 0)) return;
    const papelT = s.papel === "terrenista";
    const baseP = terr > 0 ? (papelT ? terr : 100 - terr) : 100;
    const pct = Math.round(baseP * num(s.sharePct) / 100 * 1000) / 1000;
    if (pct > 0) out.push({ id: "socio:" + s.id, nome: String(s.name || s.nome || "Sócio " + s.id).trim(), pct, papel: papelT ? "terrenista" : "empreendedor" });
  });
  return out;
}

/** A receber por mês na visão (valor da carteira × % da visão). */
function mensal(rec, visao) {
  const pct = num(visao && visao.pct) / 100;
  const meses = ((rec && rec.meses) || []).map((m) => ({ mes: m.mes, carteira: r2(m.valor), valor: r2(m.valor * pct), titulos: m.titulos == null ? null : m.titulos }));
  const anos = {};
  meses.forEach((m) => { const a = m.mes.slice(0, 4); anos[a] = r2((anos[a] || 0) + m.valor); });
  return {
    visao, meses, anos: Object.keys(anos).sort().map((a) => ({ ano: a, valor: anos[a] })),
    vencido: r2(num(rec && rec.vencido) * pct), aVencer: r2(num(rec && rec.aVencer) * pct),
    total: r2(meses.reduce((t, m) => t + m.valor, 0)), completo: !!(rec && rec.completo), faltam: (rec && rec.faltam) || [],
    semFluxo: r2(num(rec && rec.semFluxo) * pct), fluxoEm: (rec && rec.fluxoEm) || ""
  };
}

/* ---------------- KPIs do topo (12/12/2026: todo relatório abre com pelo menos 4) ---------------- */
const pct1 = (a, b) => (b > 0 ? (a / b * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%" : "0%");
const inteiro = (n) => num(n).toLocaleString("pt-BR");
function kpisUnidades(linhas) {
  const vend = linhas.filter((l) => l.sit === "Em dia" || l.sit === "Inadimplente" || l.sit === "Quitado");
  const soma = (k, l) => r2((l || vend).reduce((t, x) => t + num(x[k]), 0));
  const conta = (s) => linhas.filter((l) => l.sit === s).length;
  const inad = conta("Inadimplente"), qt = conta("Quitado"), disp = conta("Disponível"), res = conta("Reserva técnica") + conta("Reservado");
  return [
    { rot: "Unidades vendidas", valor: vend.length, tipo: "num", sub: `de ${inteiro(linhas.length)} lotes · ${pct1(vend.length, linhas.length)} vendido` },
    { rot: "Recebido", valor: soma("recebido"), tipo: "brl", sub: "já pago pelos clientes" },
    { rot: "A receber", valor: soma("aReceber"), tipo: "brl", sub: "saldo de todas as parcelas em aberto" },
    { rot: "Vencido", valor: soma("vencido"), tipo: "brl", ruim: soma("vencido") > 0, sub: `${inteiro(inad)} inadimplentes · ${pct1(inad, vend.length)} dos vendidos` },
    { rot: "Quitados", valor: qt, tipo: "num", sub: `${pct1(qt, vend.length)} dos vendidos` },
    { rot: "Disponíveis", valor: disp, tipo: "num", sub: res ? `+ ${inteiro(res)} em reserva` : "para venda" }
  ];
}
function kpisMensal(m) {
  const doze = m.meses.slice(0, 12), s12 = r2(doze.reduce((t, x) => t + x.valor, 0)), ult = m.meses[m.meses.length - 1];
  return [
    { rot: "Total a vencer", valor: m.total, tipo: "brl", sub: `${inteiro(m.meses.length)} meses com parcelas` },
    { rot: "Vencido até hoje", valor: m.vencido, tipo: "brl", ruim: m.vencido > 0, sub: "parcelas vencidas em aberto" },
    { rot: "Próximos 12 meses", valor: s12, tipo: "brl", sub: `${pct1(s12, m.total)} do total a vencer` },
    { rot: "Média por mês", valor: doze.length ? r2(s12 / doze.length) : 0, tipo: "brl", sub: "nos próximos 12 meses" },
    { rot: "Último vencimento", valor: ult ? mesRot(ult.mes) : "—", tipo: "txt", sub: ult ? "fim do fluxo da carteira" : "sem parcelas a vencer" }
  ];
}
function kpisAnos(m) {
  const maior = m.anos.reduce((a, x) => (!a || x.valor > a.valor ? x : a), null);
  return [
    { rot: "Total a vencer", valor: m.total, tipo: "brl", sub: "soma de todos os anos" },
    { rot: "Vencido até hoje", valor: m.vencido, tipo: "brl", ruim: m.vencido > 0, sub: "parcelas vencidas em aberto" },
    { rot: "Ano de maior recebimento", valor: maior ? maior.ano : "—", tipo: "txt", sub: maior ? brl(maior.valor) : "" },
    { rot: "Anos de recebimento", valor: m.anos.length, tipo: "num", sub: m.anos.length ? `até ${m.anos[m.anos.length - 1].ano}` : "" }
  ];
}
function kpisMapa(e, cont) {
  const v = num(e.V), tot = e.lotes.length;
  return [
    { rot: "Vendidos", valor: v, tipo: "num", sub: `${pct1(v, tot)} de ${inteiro(tot)} lotes` },
    { rot: "Em dia", valor: cont.emDia, tipo: "num", sub: `${pct1(cont.emDia, v)} dos vendidos` },
    { rot: "Inadimplentes", valor: cont.atr, tipo: "num", ruim: cont.atr > 0, sub: `${pct1(cont.atr, v)} dos vendidos` },
    { rot: "Quitados", valor: cont.qt, tipo: "num", sub: `${pct1(cont.qt, v)} dos vendidos` },
    { rot: "Disponíveis", valor: cont.D, tipo: "num", sub: `${pct1(cont.D, tot)} dos lotes` },
    { rot: "Reservados", valor: cont.R + cont.C, tipo: "num", sub: "reserva técnica e reservados" }
  ];
}
/** Cartões de KPI no PDF: até 4 por linha (5 ou 6 viram 2 linhas). Devolve o y depois deles. */
function kpisPdf(d, y, lista) {
  const n = lista.length, porLin = n <= 4 ? n : Math.ceil(n / 2), GAP = 8, H = 50;
  const w = (d.W - 64 - GAP * (porLin - 1)) / porLin;
  lista.forEach((k, i) => {
    const col = i % porLin, lin = Math.floor(i / porLin), x = 32 + col * (w + GAP), yy = y + lin * (H + GAP);
    const val = k.tipo === "brl" ? brl(k.valor) : k.tipo === "num" ? inteiro(k.valor) : String(k.valor == null ? "—" : k.valor);
    d.ret(x, yy, w, H, "#eef6f1", "#d5e5dc");
    d.ret(x, yy, 3, H, k.ruim ? "#dc2626" : "#105436");
    d.texto(x + 10, yy + 14, k.rot, { tam: 7.5, cor: "#64748b", max: w - 14 });
    d.texto(x + 10, yy + 31, val, { tam: d.largura(val, 13) > w - 16 ? 10.5 : 13, negrito: true, cor: k.ruim ? "#b91c1c" : "#105436", max: w - 14 });
    if (k.sub) d.texto(x + 10, yy + 43, k.sub, { tam: 6.8, cor: "#64748b", max: w - 14 });
  });
  return y + Math.ceil(n / porLin) * (H + GAP) + 6;
}

/* ---------------- arquivos ---------------- */
const nomeArq = (s) => String(s || "relatorio").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w\-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

function xlsxUnidades(linhas, cab) {
  const tot = linhas.reduce((t, l) => { t.valor += num(l.valor); t.rec += num(l.recebido); t.ar += num(l.aReceber); t.v += num(l.vencido); t.enc += num(l.encargos); return t; }, { valor: 0, rec: 0, ar: 0, v: 0, enc: 0 });
  return xlsx([{
    nome: "Unidades", titulo: "A receber por unidade · " + cab.parceria, kpis: kpisUnidades(linhas),
    subtitulo: `Posição de ${dataBr(cab.posicao)} · valores nominais (de face), sem trazer a valor presente · Contrato = valor na venda; Recebido e A receber vêm do Sienge e incluem os juros do parcelamento e a correção pelo índice. A coluna Juros e correção fecha a conta: Contrato + Juros e correção = Recebido + A receber.`,
    colunas: [{ tit: "Empreendimento", larg: 34 }, { tit: "Unidade", larg: 11 }, { tit: "Cliente", larg: 22 }, { tit: "CPF/CNPJ", larg: 19 },
      { tit: "Data da compra", larg: 13, tipo: "data" }, { tit: "Plano", larg: 18 }, { tit: "Contrato (na venda)", larg: 18, tipo: "brl" },
      { tit: "Recebido", larg: 16, tipo: "brl" }, { tit: "A receber", larg: 16, tipo: "brl" }, { tit: "Juros e correção", larg: 16, tipo: "brl" }, { tit: "Vencido", larg: 14, tipo: "brl" },
      { tit: "Situação", larg: 14 }, { tit: "Área (m²)", larg: 10, tipo: "num" }],
    linhas: linhas.map((l) => [l.emp, l.unid, l.cliente, l.doc, l.venda, l.plano, l.valor, l.recebido, l.aReceber, l.encargos, l.vencido, l.sit, l.area || null])
      .concat([{ _total: true, v: ["Total", linhas.length + " unidades", "", "", "", "", r2(tot.valor), r2(tot.rec), r2(tot.ar), r2(tot.enc), r2(tot.v), "", null] }])
  }]);
}

function xlsxMensal(m, cab) {
  const v = m.visao;
  const temN = m.meses.some((x) => x.titulos != null);
  // Na visão da carteira inteira (100%) a coluna da visão repetiria a "Carteira total": fica uma só.
  const so = Math.abs(num(v.pct) - 100) < 0.001;
  const fator = v.pct / 100 || 1;
  const lin = (rot, n, cart, val) => [rot].concat(temN ? [n] : [], so ? [val] : [cart, val]);
  const linhas = m.meses.map((x) => lin(mesRot(x.mes), x.titulos, x.carteira, x.valor));
  const colVal = so ? [{ tit: "A receber", larg: 20, tipo: "brl" }]
    : [{ tit: "Carteira total", larg: 19, tipo: "brl" }, { tit: v.nome + " (" + pctTxt(v.pct) + ")", larg: 24, tipo: "brl" }];
  const sub = `Posição de ${dataBr(cab.posicao)} · parcelas lançadas no Sienge, valor de face${m.completo ? "" : " · ainda sem as datas de parte da carteira (" + m.faltam.join(", ") + ")"}`;
  const totAno = r2(m.anos.reduce((t, a) => t + a.valor, 0));
  return xlsx([{
    nome: "A receber por mês", titulo: `A receber por mês · ${v.nome} (${pctTxt(v.pct)})`, kpis: kpisMensal(m),
    subtitulo: cab.parceria + " · " + sub,
    colunas: [{ tit: "Mês", larg: 16 }].concat(temN ? [{ tit: "Títulos pagando", larg: 12, tipo: "num" }] : [], colVal),
    linhas: [lin("Vencido até hoje", null, r2(m.vencido / fator), m.vencido)].concat(linhas)
      .concat([{ _total: true, v: lin("Total a vencer", null, r2(m.meses.reduce((t, x) => t + x.carteira, 0)), m.total) }])
  }, {
    nome: "Por ano", titulo: `A receber por ano · ${v.nome} (${pctTxt(v.pct)})`, subtitulo: cab.parceria + " · " + sub, kpis: kpisAnos(m),
    colunas: [{ tit: "Ano", larg: 14 }, { tit: so ? "A receber" : v.nome, larg: 24, tipo: "brl" }],
    linhas: m.anos.map((a) => [a.ano, a.valor]).concat([{ _total: true, v: ["Total a vencer", totAno] }])
  }]);
}

/* Cabeçalho verde dos PDFs. */
function cabecalhoPdf(d, titulo, sub, sobre, kpis) {
  d.pagina();
  d.ret(0, 0, d.W, 64, "#2b5d49");
  d.texto(32, 28, "MOURA LEITE · PORTAL DO PARCEIRO", { tam: 8, negrito: true, cor: "#cfe6da" });
  d.texto(32, 48, titulo, { tam: 15, negrito: true, cor: "#ffffff", max: d.W - 64 });
  if (sub) d.texto(32, 82, sub, { tam: 8.5, cor: "#475569", max: d.W - 64 });
  const y0 = kpis && kpis.length ? kpisPdf(d, 94, kpis) : 92;
  if (!sobre) return y0 + 4;
  const linhas = quebrar(d, "O que é este documento: " + sobre, 8, d.W - 120);
  const h = 12 + linhas.length * 11;
  d.ret(32, y0, d.W - 64, h, "#f1f5f3", "#d5e5dc");
  linhas.forEach((t, i) => d.texto(42, y0 + 14 + i * 11, t, { tam: 8, cor: "#334155" }));
  return y0 + h + 14;
}
/* Quebra o texto em linhas que cabem em maxW (pdf-simples só corta com "…"). */
function quebrar(d, txt, tam, maxW) {
  const out = [];
  let lin = "";
  String(txt || "").split(/\s+/).forEach((w) => {
    const t = lin ? lin + " " + w : w;
    if (lin && d.largura(t, tam) > maxW) { out.push(lin); lin = w; } else lin = t;
  });
  if (lin) out.push(lin);
  return out;
}

function pdfMensal(m, cab) {
  const d = pdf(), v = m.visao;
  let y = cabecalhoPdf(d, `A receber por mês · ${v.nome} (${pctTxt(v.pct)})`, `${cab.parceria} · posição de ${dataBr(cab.posicao)} · valor de face, sem correção`, TIPOS.mensal.sobre, kpisMensal(m));
  const temN = m.meses.some((x) => x.titulos != null);
  if (!m.completo && m.faltam.length) { d.texto(32, y, "Ainda sem as datas das parcelas de: " + m.faltam.join(", ") + " (fora do mês a mês até a próxima atualização).", { tam: 8, cor: "#b45309", max: d.W - 64 }); y += 16; }
  const cab2 = () => { d.ret(32, y, d.W - 64, 18, "#e7f6ee"); d.texto(40, y + 12.5, "Mês", { tam: 8.5, negrito: true }); if (temN) d.texto(d.W - 300, y + 12.5, "Títulos pagando", { tam: 8.5, negrito: true, alinhar: "dir" }); d.texto(d.W - 200, y + 12.5, "Carteira total", { tam: 8.5, negrito: true, alinhar: "dir" }); d.texto(d.W - 40, y + 12.5, v.nome, { tam: 8.5, negrito: true, alinhar: "dir", max: 150 }); y += 20; };
  cab2();
  m.meses.forEach((x, i) => {
    if (y > d.H - 50) { d.pagina(); y = 40; cab2(); }
    if (i % 2) d.ret(32, y - 1, d.W - 64, 15, "#f8fafc");
    d.texto(40, y + 10, mesRot(x.mes), { tam: 8.5 });
    if (temN) d.texto(d.W - 300, y + 10, x.titulos == null ? "—" : String(x.titulos), { tam: 8.5, alinhar: "dir", cor: "#334155" });
    d.texto(d.W - 200, y + 10, brl(x.carteira), { tam: 8.5, alinhar: "dir", cor: "#475569" });
    d.texto(d.W - 40, y + 10, brl(x.valor), { tam: 8.5, alinhar: "dir", negrito: true });
    y += 15;
  });
  if (y > d.H - 60) { d.pagina(); y = 40; }
  d.linha(32, y + 2, d.W - 32, y + 2, "#94a3b8");
  d.texto(40, y + 16, "Total a vencer", { tam: 9, negrito: true });
  d.texto(d.W - 40, y + 16, brl(m.total), { tam: 9, negrito: true, alinhar: "dir" });
  return d.gerar();
}

const COR_MAPA = { emDia: "#16a34a", atr: "#dc2626", qt: "#475569", D: "#e2e8f0", R: "#f59e0b", C: "#6366f1", X: "#a855f7" };
function corLote(c, det) {
  if (c === "V") return det && det.rel === "Q" ? COR_MAPA.qt : det && det.rel === "I" ? COR_MAPA.atr : COR_MAPA.emDia;
  return COR_MAPA[c] || COR_MAPA.X;
}
/** Quadra e número do lote pelo nome ("B-96", "Q1 L5", "05-17", "QD 3 LT 12"). */
function quadraLote(nome) {
  const s = String(nome || "").trim();
  const m = /^(.*?)[\s\-_.\/]*(?:L(?:T|OTE)?\s*)?(\d+[A-Z]?)$/i.exec(s);
  if (!m) return { q: "", n: s };
  const q = m[1].replace(/^(Q(?:D|UADRA)?)\s*/i, "").replace(/[\s\-_.\/]+$/, "").trim();
  return { q, n: m[2] };
}

function pdfMapa(estoque, cab) {
  const d = pdf();
  const emps = ((estoque && estoque.empreendimentos) || []).filter((e) => Array.isArray(e.lotes) && e.lotes.length);
  const legenda = (y) => {
    const it = [["Em dia", COR_MAPA.emDia], ["Inadimplente", COR_MAPA.atr], ["Quitado", COR_MAPA.qt], ["Disponível", COR_MAPA.D], ["Reserva técnica", COR_MAPA.R], ["Reservado", COR_MAPA.C]];
    let x = 32;
    it.forEach(([n, c]) => { d.ret(x, y - 7, 9, 9, c, c === COR_MAPA.D ? "#94a3b8" : undefined); d.texto(x + 12, y + 1, n, { tam: 7.5, cor: "#334155" }); x += 24 + d.largura(n, 7.5); });
  };
  if (!emps.length) { cabecalhoPdf(d, "Mapa dos lotes", cab.parceria); d.texto(32, 120, "Nenhum lote encontrado.", { tam: 10 }); return d.gerar(); }
  const CW = 30, CH = 17, GAP = 3, X0 = 32, XF = d.W - 32;
  emps.forEach((e) => {
    const cont = { emDia: 0, atr: 0, qt: 0, D: 0, R: 0, C: 0 };
    e.lotes.forEach(([, c, det]) => { if (c === "V") cont[det && det.rel === "Q" ? "qt" : det && det.rel === "I" ? "atr" : "emDia"]++; else if (cont[c] != null) cont[c]++; });
    let y = cabecalhoPdf(d, "Mapa dos lotes · " + e.nome, `${cab.parceria} · posição de ${dataBr(cab.posicao)} · ${e.lotes.length} lotes · ${pct1(num(e.V), e.lotes.length)} vendido`, TIPOS.mapa.sobre, kpisMapa(e, cont));
    y += 4; legenda(y); y += 16;
    const grupos = new Map();
    e.lotes.forEach((l) => { const { q, n } = quadraLote(l[0]); const k = q || "—"; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(Object.assign({ n }, { l })); });
    const ks = [...grupos.keys()].sort(ordemUnid);
    const porLinha = Math.floor((XF - X0 - 52 + GAP) / (CW + GAP));
    ks.forEach((k) => {
      const lista = grupos.get(k).sort((a, b) => ordemUnid(a.n, b.n));
      const linhas = Math.ceil(lista.length / porLinha);
      if (y + 14 + linhas * (CH + GAP) > d.H - 30) { d.pagina(); y = 40; legenda(y); y += 16; }
      d.texto(X0, y + 11, k === "—" ? "Lotes" : "Quadra " + k, { tam: 8, negrito: true, cor: "#105436", max: 50 });
      lista.forEach((it, i) => {
        const col = i % porLinha, lin = Math.floor(i / porLinha);
        const x = X0 + 52 + col * (CW + GAP), yy = y + lin * (CH + GAP);
        const [, c, det] = it.l, cor = corLote(c, det);
        d.ret(x, yy, CW, CH, cor, c === "D" ? "#94a3b8" : undefined);
        d.texto(x + CW / 2, yy + 11.5, it.n, { tam: 7, negrito: true, cor: c === "D" ? "#334155" : "#ffffff", alinhar: "centro", max: CW - 2 });
      });
      y += linhas * (CH + GAP) + 8;
    });
  });
  return d.gerar();
}

function pdfUnidades(linhas, cab) {
  const d = pdf();
  let y = cabecalhoPdf(d, "A receber por unidade", `${cab.parceria} · posição de ${dataBr(cab.posicao)} · valores nominais (de face), sem trazer a valor presente`, TIPOS.unidades.sobre, kpisUnidades(linhas));
  // Por que Contrato ≠ Recebido + A receber (pedido de 13/12/2026: deixar claro).
  const nota = quebrar(d, "Atenção: Contrato é o valor da venda na data da compra. Recebido (o que o cliente já pagou) e A receber (o saldo de todas as parcelas em aberto) vêm do Sienge e incluem os juros do parcelamento, a correção pelo índice, juros e multa de atraso e descontos de antecipação. A coluna Juros e correção fecha a conta de cada lote: Contrato + Juros e correção = Recebido + A receber. Todos os valores são nominais (de face): não foram trazidos a valor presente.", 7.5, d.W - 84);
  d.ret(32, y - 4, d.W - 64, 10 + nota.length * 10, "#fff7ed", "#fed7aa");
  nota.forEach((t, i) => d.texto(42, y + 8 + i * 10, t, { tam: 7.5, cor: "#9a3412" }));
  y += 14 + nota.length * 10;
  const cols = [["Unidade", 34, "esq"], ["Cliente", 62, "esq"], ["CPF/CNPJ", 60, "esq"], ["Compra", 40, "esq"], ["Plano", 50, "esq"], ["Contrato", 58, "dir"], ["Juros/correção", 60, "dir"], ["Recebido", 56, "dir"], ["A receber", 60, "dir"], ["Situação", 50, "esq"]];
  const desenhaCab = () => { d.ret(32, y, d.W - 64, 16, "#e7f6ee"); let x = 34; cols.forEach(([n, w, al]) => { d.texto(al === "dir" ? x + w - 4 : x + (n === "Situação" ? 8 : 0), y + 11, n, { tam: 7, negrito: true, alinhar: al === "dir" ? "dir" : "esq" }); x += w; }); y += 18; };
  const linhaTotal = (rot, t, forte) => {
    if (y > d.H - 40) { d.pagina(); y = 36; desenhaCab(); }
    d.ret(32, y - 1, d.W - 64, 14, forte ? "#d9efe3" : "#eef6f1");
    const xs = cols.reduce((a, c) => { a.push((a.length ? a[a.length - 1] : 34) + c[1]); return a; }, []);
    d.texto(34, y + 9.5, rot, { tam: 7, negrito: true, max: 230 });
    [[t.valor, 5], [t.enc, 6], [t.rec, 7], [t.ar, 8]].forEach(([v, k]) => d.texto(xs[k] - 4, y + 9.5, brl(v), { tam: 7, negrito: true, alinhar: "dir" }));
    y += forte ? 18 : 16;
  };
  const soma = () => ({ valor: 0, enc: 0, rec: 0, ar: 0, n: 0 });
  const add = (t, l) => { if (l.valor == null) return; t.valor += num(l.valor); t.enc += num(l.encargos); t.rec += num(l.recebido); t.ar += num(l.aReceber); t.n++; };
  const geral = soma();
  let emp = null, te = soma(), nEmp = 0;
  const fecharEmp = () => { if (emp != null && te.n) linhaTotal(`Total ${emp} · ${te.n} vendidas`, te); };
  linhas.forEach((l, i) => {
    if (l.emp !== emp) { fecharEmp(); emp = l.emp; te = soma(); nEmp++; if (y > d.H - 70) { d.pagina(); y = 36; } d.texto(32, y + 12, emp, { tam: 9.5, negrito: true, cor: "#105436", max: d.W - 64 }); y += 18; desenhaCab(); }
    if (y > d.H - 40) { d.pagina(); y = 36; desenhaCab(); }
    if (i % 2) d.ret(32, y - 1, d.W - 64, 13, "#f8fafc");
    const vals = [l.unid, l.cliente, l.doc, dataBr(l.venda), l.plano, l.valor != null ? brl(l.valor) : "", l.encargos != null ? brl(l.encargos) : "", l.recebido != null ? brl(l.recebido) : "", l.aReceber != null ? brl(l.aReceber) : "", l.sit];
    let x = 34;
    cols.forEach(([, w, al], k) => { d.texto(al === "dir" ? x + w - 4 : x + (k === 9 ? 8 : 0), y + 9, vals[k], { tam: 6.6, alinhar: al === "dir" ? "dir" : "esq", max: w - (k === 9 ? 10 : 4), cor: k === 9 && l.sit === "Inadimplente" ? "#b91c1c" : "#0f172a" }); x += w; });
    y += 13;
    add(te, l); add(geral, l);
  });
  fecharEmp();
  if (nEmp > 1 && geral.n) { y += 4; linhaTotal(`Total geral · ${geral.n} unidades vendidas`, geral, true); }
  return d.gerar();
}

const TIPOS = {
  unidades: { nome: "A receber por unidade", formatos: ["xlsx", "pdf"],
    sobre: "lista de todos os lotes da parceria, um por linha, com a situação de cada um (em dia, inadimplente, quitado, disponível, reserva técnica ou reservado). Nos lotes vendidos, mostra o cliente, o valor do contrato, quanto já foi recebido e quanto falta receber, com o total por empreendimento. Nome e CPF/CNPJ saem com parte escondida, para proteger os dados do cliente.",
    comoLer: ["Contrato = valor da venda do lote na data da compra.", "Recebido = o que o cliente já pagou, pelo Sienge.", "A receber = saldo das parcelas em aberto (vencidas + a vencer), pelo Sienge.", "Os dois incluem os juros do parcelamento e a correção pelo índice, além de juros, multa e descontos.", "Juros e correção = Recebido + A receber − Contrato: é o que fecha a conta de cada lote.", "Todos os valores são nominais (de face), sem trazer a valor presente.", "No fim de cada empreendimento há o total do que falta receber."] },
  mensal: { nome: "A receber por mês", formatos: ["xlsx", "pdf"],
    sobre: "quanto a carteira tem a receber em cada mês e quantos títulos (contratos) têm parcela naquele mês, pelas parcelas lançadas no Sienge (valor de face, sem juros e sem correção), já na parte que cabe à visão escolhida (carteira total, terrenista, empreendedor ou sócio). O que já venceu e ainda não foi pago aparece separado, como Vencido.",
    comoLer: ["Carteira total = soma das parcelas de todos os clientes no mês.", "A coluna da visão = parte da carteira que cabe a quem recebe o relatório, pelo % da parceria.", "Não desconta inadimplência, antecipações nem distratos futuros."] },
  mapa: { nome: "Mapa dos lotes", formatos: ["pdf"],
    sobre: "desenho dos lotes de cada empreendimento, quadra a quadra, com uma cor para cada situação. Mostra de forma rápida onde estão os lotes vendidos (em dia, inadimplentes ou quitados), os disponíveis para venda e os reservados.",
    comoLer: ["Verde = vendido e em dia.", "Vermelho = vendido com parcela em atraso.", "Cinza-escuro = vendido e quitado.", "Branco com borda = disponível para venda.", "Laranja = reserva técnica · Roxo = reservado."] }
};
const MIME = { xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pdf: "application/pdf" };

module.exports = { kpisUnidades, kpisMensal, kpisAnos, kpisMapa, mascararNome, mascararDoc, linhasUnidades, pctTerrenista, visoes, mensal, xlsxUnidades, xlsxMensal, pdfMensal, pdfMapa, pdfUnidades, quadraLote, nomeArq, TIPOS, MIME, mesRot, dataBr, brl };
