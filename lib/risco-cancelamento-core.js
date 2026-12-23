/*
 * Risco de distrato (Integra no celular, gerente comercial), 10/12/2026.
 * Mesma regra do relatório de início de contratos (PDF da tela 0% pago, js/nucleo/app.js gerarMapaZeropaidPDF),
 * calculada no servidor a partir do cache de cobrança do dia, sem depender do computador:
 * - 0% pago: título com parcela vencida de sinal (SI) ou PU (como _loadZeroPaidTab_Impl);
 * - entrada Webro: parcela de entrada Webro vencida, sem baixa Webro em andamento (como o webroList do PDF);
 * - previsão (risco() do PDF): cláusula suspensiva → suspende quando o atraso do sinal chega aos dias do cadastro;
 *   NEX entregue → +30 dias; NEX enviada → +15 +30; sem NEX → a carta sai aos 31 dias de atraso, +15 +30.
 *   Sub judice não cancela.
 * Funções puras: quem chama entrega os dados (títulos, cartas, centros de custo, condições, notas) e o dia de hoje.
 */
"use strict";

const fold = (s) => String(s == null ? "" : s).toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
const tituloId = (v) => String(v == null ? "" : v).replace(/^B-/i, "").split("-")[0].trim();

// ---------- datas (AAAA-MM-DD, sem fuso) ----------
function isoDe(d) {
  if (!d) return "";
  const s = String(d).slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return "";
  return dt.toISOString().slice(0, 10);
}
function somaDias(iso, n) {
  const s = isoDe(iso);
  if (!s) return "";
  const p = s.split("-").map(Number);
  const dt = new Date(Date.UTC(p[0], p[1] - 1, p[2] + Number(n || 0)));
  return dt.toISOString().slice(0, 10);
}
function diasEntre(de, ate) {
  const a = isoDe(de), b = isoDe(ate);
  if (!a || !b) return null;
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
}

// ---------- tipo da parcela (cópia de app.js: collectInstallmentTypeParts e vizinhas) ----------
function achatar(v, out) {
  if (v == null || v === "") return;
  if (typeof v === "object") {
    ["id", "code", "name", "description", "type", "typeName"].forEach((k) => achatar(v[k], out));
    return;
  }
  const s = String(v).trim();
  if (s && s.toUpperCase() !== "[OBJECT OBJECT]") out.push(s);
}
const CAMPOS_TIPO = ["conditionType", "conditionTypeName", "paymentConditionType", "paymentConditionTypeName",
  "paymentConditionTypeId", "conditionTypeId", "conditionId", "installmentType", "installmentTypeName",
  "typeName", "receiptType", "condition", "type", "paymentCondition", "tipo", "paymentTerm",
  "paymentTermType", "conditionTypeCode", "tipoParcela", "installmentCondition"];
function partesTipo(inst) {
  if (!inst || typeof inst !== "object") return [];
  const out = [];
  CAMPOS_TIPO.forEach((k) => achatar(inst[k], out));
  return out;
}
function codigoCondicao(inst) {
  const parts = partesTipo(inst);
  const si = parts.find((p) => {
    const n = fold(p);
    const t = n.split(/[\s\-_\/]/)[0];
    return t === "SI" || t === "SINAL" || n.indexOf("SINAL") === 0;
  });
  return String(si || parts[0] || "").toUpperCase();
}
function ehSinal(inst) {
  return partesTipo(inst).some((raw) => {
    const n = fold(raw);
    if (!n || n.indexOf("ACORDO") >= 0) return false;
    const t = n.split(/[\s\-_\/.,;:]+/)[0];
    if (t === "SA" || t === "PU" || /^E\d+$/.test(t) || /^I\d+$/.test(t) || /^A\d+$/.test(t) || t === "M") return false;
    if (t === "SI" || t === "SINAL" || n.indexOf("SINAL") === 0) return true;
    return /(^|[^A-Z0-9])SI([^A-Z0-9]|$)/.test(n);
  });
}
function ehPU(inst) {
  return codigoCondicao(inst).split(/[\s\-_\/]/)[0] === "PU";
}
function chaveCondicao(inst) {
  const codes = [];
  const add = (t) => { if (t && codes.indexOf(t) < 0) codes.push(t); };
  partesTipo(inst).forEach((p) => {
    const n = fold(p);
    if (!n) return;
    (n.match(/\b([A-Z]{1,3}\d+)\b/g) || []).forEach(add);
    n.split(/[\s\-_\/.,;:]+/).forEach((t) => { if (["SI", "SA", "PU", "AT", "CJ"].indexOf(t) >= 0) add(t); });
  });
  if (codes.length) return codes.find((t) => t !== "SI") || codes[0];
  const code = codigoCondicao(inst);
  return fold(code).split(/[\s\-_\/.,;:]+/)[0] || String(code || "").trim();
}
/** flags = { "<id da condição>": { parcelaWebro: bool } } (tabela condicoes_pagamento). Mesma busca do flagOf. */
function condicaoEhWebro(flags, id) {
  const key = String(id == null ? "" : id).trim();
  if (!key || !flags) return false;
  if (flags[key]) return !!flags[key].parcelaWebro;
  const token = fold(key).split(/[\s\-_\/.,;:]+/)[0];
  if (token && flags[token]) return !!flags[token].parcelaWebro;
  const k = Object.keys(flags).find((x) => fold(x) === fold(key) || fold(x) === token || fold(x).split(/[\s\-_\/]+/)[0] === token);
  return k ? !!flags[k].parcelaWebro : false;
}
function ehEntradaWebro(inst, flags) {
  if (!inst || ehSinal(inst)) return false;
  const chave = chaveCondicao(inst);
  if (!condicaoEhWebro(flags, chave)) return false;
  return partesTipo(inst).concat([chave]).some((p) => /\bE\d+\b/.test(fold(p)) || fold(p).indexOf("ENTRADA") >= 0);
}

// ---------- cláusula suspensiva (clausulaSuspensivaConfig) ----------
const ccPrincipal = (v) => String(Array.isArray(v) ? v[0] : String(v == null ? "" : v).split(",")[0]).trim();
/** centros = { "<id>": { clausula_suspensiva_ativa, clausula_suspensiva_dias, updatedAt } } */
function configClausula(centros, costCenterId, unitName) {
  const ids = [];
  const push = (v) => { const s = String(v == null ? "" : v).replace(/\D/g, ""); if (s && ids.indexOf(s) < 0) ids.push(s); };
  (Array.isArray(costCenterId) ? costCenterId : [costCenterId]).forEach(push);
  push(ccPrincipal(costCenterId));
  const m = String(unitName || "").match(/^(\d{4,6})/);
  if (m) push(m[1]);
  const todos = ids.slice();
  ids.forEach((id) => {
    if (id.length < 4) return;
    ["00", "01", "02"].forEach((suf) => { const c = id.slice(0, -2) + suf; if (todos.indexOf(c) < 0) todos.push(c); });
  });
  let melhor = null;
  todos.forEach((id) => {
    const row = centros && (centros[id] || centros[String(Number(id))]);
    if (!row || !row.clausula_suspensiva_ativa) return;
    if (!melhor || (Number(row.updatedAt) || 0) >= (Number(melhor.updatedAt) || 0)) melhor = row;
  });
  return melhor || {};
}
const diasClausula = (cfg) => Number(cfg && cfg.clausula_suspensiva_dias) || 30;

// ---------- títulos do dia → contratos (cliente + título) ----------
function ehSubJudice(v) {
  if (v === true || v === 1) return true;
  return ["S", "SIM", "TRUE", "YES", "Y", "1"].indexOf(fold(v)) >= 0;
}
function valorParcela(inst) {
  const n = (x) => (x == null || x === "" ? null : Number(x));
  const v = n(inst.correctedValueWithAdditions);
  if (v != null && Number.isFinite(v)) return v;
  const s = n(inst.correctedValueWithoutAdditions);
  if (s != null && Number.isFinite(s)) return s + (Number(inst.interest) || 0) + (Number(inst.fine) || 0);
  return (Number(inst.value) || 0) + (Number(inst.interest) || 0) + (Number(inst.fine) || 0);
}
function atrasoParcela(inst, bill, hoje) {
  const due = isoDe(inst && (inst.dueDate || inst.due));
  if (due && due < hoje) return diasEntre(due, hoje);
  const api = Number(inst && (inst.daysOfDelay != null ? inst.daysOfDelay : inst.daysDelay));
  if (Number.isFinite(api) && api > 0) return api;
  return Number(bill && bill.daysDelay) || 0;
}

/**
 * Agrupa por cliente + título (customerId-saleId), como a tela 0% pago.
 * Devolve [{ chave, customerId, cliente, saleId, titulos:Set, companyId, costCenterId, unidade, subjudice,
 *   maxDaysDelay, sinalDaysDelay, valor, temSI, temPU, entradaWebro }]
 */
function montarContratos(bills, flags, hoje) {
  const mapa = new Map();
  (bills || []).forEach((b) => {
    if (!b) return;
    const insts = (b.defaulterInstallments || []).filter(Boolean);
    const chave = String(b.customerId) + "-" + String(b.saleId);
    const c = mapa.get(chave) || {
      chave, customerId: b.customerId, cliente: b.clientName || "", saleId: b.saleId, titulos: new Set(),
      companyId: b.companyId, costCenterId: b.costCenterId || (b.costCentersId && b.costCentersId[0]) || "",
      unidade: b.units || b.unityName || "", subjudice: false, maxDaysDelay: 0, sinalDaysDelay: 0, valor: 0,
      temSI: false, temPU: false, entradaWebro: false
    };
    [b.saleId, b.id, b.receivableBillId].map(tituloId).filter(Boolean).forEach((t) => c.titulos.add(t));
    if (ehSubJudice(b.subjudice)) c.subjudice = true;
    c.maxDaysDelay = Math.max(c.maxDaysDelay, Number(b.daysDelay) || 0);
    if (insts.length) c.valor += insts.reduce((s, i) => s + valorParcela(i), 0);
    else c.valor += (Number(b.value) || 0) + (Number(b.interest) || 0) + (Number(b.fine) || 0);
    insts.forEach((inst) => {
      if (ehSinal(inst)) {
        c.temSI = true;
        c.sinalDaysDelay = Math.max(c.sinalDaysDelay, atrasoParcela(inst, b, hoje));
      } else if (ehPU(inst)) c.temPU = true;
      if (ehEntradaWebro(inst, flags)) c.entradaWebro = true;
    });
    if (!c.cliente && b.clientName) c.cliente = b.clientName;
    mapa.set(chave, c);
  });
  return [...mapa.values()];
}

// ---------- baixa Webro em andamento (getActiveWebroBaixaOccurrence) ----------
function canalBaixaWebro(canal) {
  const n = String(canal || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
  return n === "aguardando baixa webro" || (n.indexOf("baixa") >= 0 && n.indexOf("webro") >= 0);
}
/** notas = [{ customerId, canal, status, promiseStatus, promiseDate, saleId, webroRecebido, receivedAt }];
 *  pagos = Map("<título>" → dias desde o pagamento) (paidMap do cache do dia). */
function temBaixaWebroAtiva(c, notasDoCliente, pagos, hoje) {
  return (notasDoCliente || []).some((o) => {
    if (!canalBaixaWebro(o.canal)) return false;
    if (o.status === "Cancelada") return false;
    if (o.promiseStatus === "Cumprido" || o.promiseStatus === "Quebrado") return false;
    if (o.webroRecebido || o.receivedAt) return false;
    const baixa = isoDe(o.promiseDate);
    if (!baixa) return false;
    if (o.saleId && !c.titulos.has(tituloId(o.saleId)) && String(o.saleId) !== String(c.saleId)) return false;
    // Já recebida: a parcela vencida mais antiga é posterior à baixa, ou houve pagamento depois dela.
    if (c.maxDaysDelay > 0 && somaDias(hoje, -c.maxDaysDelay) > baixa) return false;
    for (const t of c.titulos) {
      if (!pagos || !pagos.has(t)) continue;
      const dias = Number(pagos.get(t));
      if (Number.isFinite(dias) && somaDias(hoje, -dias) >= baixa) return false;
    }
    return true;
  });
}

// ---------- NEX (nexLetterForClient) ----------
/** cartas = [{ customerId, titulo, saleId, unitLabel, date, createdAt, status, deliveredAt, lostPayIso, teste }] */
function cartaDoContrato(c, cartasDoCliente) {
  const norm = (v) => String(v || "").replace(/\s+/g, " ").trim().toUpperCase();
  const cc = ccPrincipal(c.costCenterId);
  const unidade = norm((cc ? cc + " - " : "") + (c.unidade || ""));
  const hits = (cartasDoCliente || []).filter((it) => {
    if (it.teste) return false;
    const gen = isoDe(it.date || it.createdAt);
    const perdeu = isoDe(it.lostPayIso);
    if (gen && perdeu && perdeu > gen) return false;
    const t = tituloId(it.titulo || it.saleId);
    if (t && c.titulos.has(t)) return true;
    const u = norm(it.unitLabel);
    return !!(unidade && u && u !== "—" && u !== "N/D" && u === unidade);
  });
  hits.sort((a, b) => String(b.date || b.createdAt || "").localeCompare(String(a.date || a.createdAt || "")));
  return hits[0] || null;
}

// ---------- prorrogação da suspensão (13/12/2026) ----------
/* O gerente comercial (ou ADM) prorroga por 7 dias úteis a suspensão de um cliente com cláusula suspensiva.
   Fica em customer_notes com canal CANAL_PRORROGACAO e promise_date = até quando. */
const CANAL_PRORROGACAO = "Prorrogação da suspensão";
const MOTIVOS_PRORROGACAO = {
  divergencia: "Divergência no contrato",
  boleto: "Problema com o boleto",
  potencial: "Cliente com potencial de pagamento",
  compensacao: "Pagamento em compensação (PIX/Webro)",
  reneg: "Renegociação em andamento",
  cadastro: "Erro no cadastro do cliente",
  outro: "Outro"
};
const ehCanalProrrogacao = (canal) => fold(canal) === fold(CANAL_PRORROGACAO);
/** notas = [{ canal, status, promiseStatus, promiseDate, saleId, extra }] do cliente. Devolve a prorrogação ativa
 *  (a de data mais longe) com o total de prorrogações já feitas para o título, ou null. */
function prorrogacaoAtiva(c, notasDoCliente, hoje) {
  const doTitulo = (notasDoCliente || []).filter((o) => o && ehCanalProrrogacao(o.canal) && o.status !== "Cancelada"
    && (!o.saleId || c.titulos.has(tituloId(o.saleId)) || String(o.saleId) === String(c.saleId)));
  const ativas = doTitulo.filter((o) => {
    const ate = isoDe(o.promiseDate);
    return ate && ate >= hoje && o.promiseStatus !== "Cumprido" && o.promiseStatus !== "Quebrado";
  }).sort((a, b) => String(isoDe(b.promiseDate)).localeCompare(String(isoDe(a.promiseDate))));
  if (!ativas.length) return null;
  const x = (ativas[0].extra && ativas[0].extra.prorrogacaoSuspensao) || {};
  return { ate: isoDe(ativas[0].promiseDate), motivo: x.motivo || "", motivoTxt: MOTIVOS_PRORROGACAO[x.motivo] || x.motivo || "", detalhe: x.detalhe || "", por: x.por || "", em: x.em || "", n: doTitulo.length };
}

// ---------- previsão (risco() do PDF) ----------
const DIAS_NEX = 31, DIAS_CORREIO = 15, DIAS_MORA = 30;
/* 22/12/2026 (Israel): entrada Webro só conta como risco com 15 dias ou mais de atraso. Antes, quem venceu ontem
   já entrava (123 contratos com 1 dia de atraso jogados para março), mas a entrada é paga na Webro e a baixa no
   Sienge chega depois. */
const MIN_ATRASO_ENTRADA = 15;
function prever(c, tipo, ctx) {
  const hoje = ctx.hoje;
  const r = { tipo, nex: "", nexData: "", cancela: "", estimado: false, susp: false, subj: false };
  if (c.subjudice) { r.subj = true; return r; }
  const cfg = configClausula(ctx.centros, c.costCenterId, c.unidade);
  if (cfg.clausula_suspensiva_ativa && tipo === "z") {
    r.susp = true;
    const falta = diasClausula(cfg) - Math.max(c.maxDaysDelay, c.sinalDaysDelay);
    r.cancela = falta <= 0 ? hoje : somaDias(hoje, falta);
    return r;
  }
  const carta = cartaDoContrato(c, ctx.cartasPorCliente.get(String(c.customerId)));
  if (carta) {
    const envio = isoDe(carta.date || carta.createdAt);
    const entrega = fold(carta.status) === "ENTREGUE" ? isoDe(carta.deliveredAt) : "";
    if (entrega) { r.nex = "entregue"; r.nexData = entrega; r.cancela = somaDias(entrega, DIAS_MORA); }
    else { r.nex = "enviada"; r.nexData = envio; r.cancela = somaDias(envio || hoje, DIAS_CORREIO + DIAS_MORA); r.estimado = true; }
    return r;
  }
  r.cancela = somaDias(hoje, Math.max(0, DIAS_NEX - c.maxDaysDelay) + DIAS_CORREIO + DIAS_MORA);
  r.estimado = true;
  return r;
}

/**
 * 10/12/2026: contrato que pagou até 10% e está com NEX entregue (com AR digital), sem pagamento depois da carta,
 * aguardando os 30 dias para o distrato (regra de nexIsLegallyValid / distratoPrazoClientes do navegador).
 */
function cartaEntregueValida(c, cartasDoCliente, pagos, hoje) {
  const carta = cartaDoContrato(c, (cartasDoCliente || []).filter((it) => fold(it.status) === "ENTREGUE" && isoDe(it.deliveredAt) && it.arDigital));
  if (!carta) return null;
  const gen = isoDe(carta.date || carta.createdAt);
  if (gen && pagos) {
    for (const t of c.titulos) {
      if (!pagos.has(t)) continue;
      const dias = Number(pagos.get(t));
      if (Number.isFinite(dias) && somaDias(hoje, -dias) > gen) return null;
    }
  }
  return carta;
}

/**
 * Cálculo completo. entrada = { hoje, bills, flags, centros, cartas, notas, pagos, nomeCc(id), nomeEmpresa(id),
 *   contratoDoTitulo(titulo) → { contratoId, valor, pago } (estoque comercial) }.
 * Devolve { totais, itens } (itens sem CPF, um por cliente + título).
 */
function calcularRisco(entrada) {
  const hoje = entrada.hoje;
  const porCliente = (lista) => {
    const m = new Map();
    (lista || []).forEach((x) => {
      if (!x) return;
      const k = String(x.customerId);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(x);
    });
    return m;
  };
  const ctx = { hoje, centros: entrada.centros || {}, cartasPorCliente: porCliente(entrada.cartas) };
  const notas = porCliente(entrada.notas);
  const contratos = montarContratos(entrada.bills, entrada.flags || {}, hoje);
  const itens = [];
  contratos.forEach((c) => {
    let tipo = "";
    const baixa = temBaixaWebroAtiva(c, notas.get(String(c.customerId)), entrada.pagos, hoje);
    const ct = entrada.contratoDoTitulo ? entrada.contratoDoTitulo(tituloId(c.saleId)) : null;
    const pctPago = ct && ct.valor > 0 ? Math.round((ct.pago / ct.valor) * 1000) / 10 : null;
    let p = null;
    if (c.temSI || c.temPU) {
      // No PDF, 0% pago com qualquer tag de entrada/baixa Webro fica de fora (o cliente já pagou na Webro).
      if (!baixa) tipo = "z";
    } else if (c.entradaWebro && !c.subjudice && !baixa && c.maxDaysDelay >= MIN_ATRASO_ENTRADA) {
      tipo = "w";
    } else if (entrada.incluirAte10 && !c.subjudice && pctPago != null && pctPago <= 10) {
      // 10/12/2026: categoria "até 10% pago + NEX entregue" desligada a pedido do comercial (incluirAte10 = true religa).
      const carta = cartaEntregueValida(c, ctx.cartasPorCliente.get(String(c.customerId)), entrada.pagos, hoje);
      if (carta) {
        tipo = "n";
        const entrega = isoDe(carta.deliveredAt);
        p = { tipo, nex: "entregue", nexData: entrega, cancela: somaDias(entrega, DIAS_MORA), estimado: false, susp: false, subj: false };
      }
    }
    if (!tipo) return;
    if (!p) p = prever(c, tipo, ctx);
    let prorrog = null;
    if (p.susp) {
      prorrog = prorrogacaoAtiva(c, (entrada.prorrogacoes || []).filter((o) => String(o.customerId) === String(c.customerId)), hoje);
      if (prorrog && (!p.cancela || prorrog.ate > p.cancela)) p.cancela = somaDias(prorrog.ate, 1);
    }
    const cc = ccPrincipal(c.costCenterId);
    itens.push({
      cc,
      emp: entrada.nomeCc ? entrada.nomeCc(cc) : cc,
      empresa: entrada.nomeEmpresa ? entrada.nomeEmpresa(c.companyId) : String(c.companyId || ""),
      unidade: String(c.unidade || ""),
      titulo: tituloId(c.saleId),
      customerId: c.customerId != null ? String(c.customerId) : "",
      cliente: String(c.cliente || ""),
      tipo,
      nex: p.nex, nexData: p.nexData, susp: p.susp, subj: p.subj,
      cancela: p.cancela, estimado: p.estimado,
      dias: p.cancela ? diasEntre(hoje, p.cancela) : null,
      atraso: Math.max(c.maxDaysDelay, c.sinalDaysDelay),
      contratoId: ct && ct.contratoId ? String(ct.contratoId) : "",
      dataVenda: ct && ct.data ? String(ct.data).slice(0, 10) : "",
      pctPago,
      valor: Math.round(c.valor * 100) / 100,
      prorrog
    });
  });
  const vivos = itens.filter((t) => !t.subj);
  const totais = {
    lotes: vivos.length,
    zero: vivos.filter((t) => t.tipo === "z").length,
    entrada: vivos.filter((t) => t.tipo === "w").length,
    nex: vivos.filter((t) => t.nex).length,
    clausula: vivos.filter((t) => t.susp).length,
    prorrogados: vivos.filter((t) => t.prorrog).length,
    vencido: vivos.filter((t) => t.dias != null && t.dias <= 0).length,
    ate30: vivos.filter((t) => t.dias != null && t.dias > 0 && t.dias <= 30).length,
    subjudice: itens.length - vivos.length,
    valor: Math.round(vivos.reduce((s, t) => s + t.valor, 0) * 100) / 100
  };
  return { totais, itens };
}

/** Parcelas do contrato de venda (Sienge paymentConditions): total e texto "SI 1x + PM 120x". */
function parcelasDoContrato(conds) {
  let total = 0;
  const partes = [];
  (conds || []).forEach((p) => {
    const n = Number(p && (p.installmentsNumber || p.installments || p.numberOfInstallments)) || 0;
    if (!n) return;
    total += n;
    const cod = String((p.conditionTypeId || p.conditionType || p.paymentConditionTypeId || "")).trim().toUpperCase();
    partes.push((cod || "?") + " " + n + "x");
  });
  return { total, texto: partes.join(" + ") };
}
/** Corretor principal do contrato (regra de extractSaleBrokerId). */
function corretorDoContrato(contrato) {
  const lista = (contrato && (contrato.brokers || contrato.salesContractBrokers)) || [];
  if (!Array.isArray(lista) || !lista.length) return "";
  const m = lista.find((b) => b && (b.main === true || b.main === "S")) || lista[0];
  const id = m && (m.id != null ? m.id : (m.brokerId != null ? m.brokerId : m.creditorId));
  return id != null && id !== "" ? String(id) : "";
}

/** Títulos de centro com cláusula suspensiva sem SI no cache: o navegador confere o tipo no extrato do Sienge. */
function precisaConferirSinal(bill, centros) {
  const cfg = configClausula(centros, bill && (bill.costCenterId || (bill.costCentersId && bill.costCentersId[0])), bill && bill.units);
  if (!cfg.clausula_suspensiva_ativa) return false;
  const insts = (bill && bill.defaulterInstallments) || [];
  return insts.length > 0 && !insts.some(ehSinal);
}
/** Aplica os tipos do extrato (customer-financial-statements) às parcelas do título, por vencimento ou número. */
function aplicarTiposExtrato(bill, parcelasExtrato) {
  const porVenc = {}, porNum = {};
  (parcelasExtrato || []).forEach((i) => {
    const code = codigoCondicao(i);
    if (!code) return;
    const due = isoDe(i.dueDate || i.due);
    const num = i.installmentNumber != null ? i.installmentNumber : (i.number != null ? i.number : i.installmentId);
    if (due) porVenc[due] = code;
    if (num != null && num !== "") porNum[String(num)] = code;
  });
  (bill.defaulterInstallments || []).forEach((inst) => {
    const due = isoDe(inst.dueDate || inst.due);
    const num = inst.installmentNumber != null ? inst.installmentNumber : (inst.number != null ? inst.number : inst.installmentId);
    const code = (due && porVenc[due]) || (num != null && porNum[String(num)]) || "";
    if (code) inst.conditionType = code;
  });
}

module.exports = {
  MIN_ATRASO_ENTRADA,
  CANAL_PRORROGACAO, MOTIVOS_PRORROGACAO, ehCanalProrrogacao, prorrogacaoAtiva,
  calcularRisco, montarContratos, prever, configClausula, cartaDoContrato, temBaixaWebroAtiva,
  ehSinal, ehPU, ehEntradaWebro, cartaEntregueValida, parcelasDoContrato, corretorDoContrato, chaveCondicao, precisaConferirSinal, aplicarTiposExtrato,
  isoDe, somaDias, diasEntre, tituloId
};
