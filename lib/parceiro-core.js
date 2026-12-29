/*
 * Integra no celular › Parceiros (10/12/2026): contas do resumo que o parceiro vê.
 * Funções puras (quem chama entrega as linhas do banco e do Sienge e o dia de hoje), para testar sem rede.
 * - Estoque: mesma regra de vistoria-app/estoque.js (codigo): livre no Sienge com contrato ativo = vendido.
 * - Recebíveis (valor nominal): soma das parcelas em aberto (open_parcelas) por mês de vencimento, sem repetir
 *   contrato e sem quitados/distratados (Comercial › Posição de estoque, estoque-comercial.js).
 * - Inadimplência: lotes com rel_fin = inadimplente; atraso = dias desde a parcela vencida mais antiga.
 * Nada de nome, CPF ou contato de cliente sai daqui: só contagens e valores somados.
 */
"use strict";

const isoHoje = (d) => (d instanceof Date ? d : new Date()).toISOString().slice(0, 10);
const num = (v) => Number(v) || 0;
const r2 = (v) => Math.round(num(v) * 100) / 100;

/** Centros de custo da parceria (cost_centers e obras[].costCenters), sem repetir. */
function centrosDaParceria(p) {
  const ids = new Map();
  const add = (c) => { if (c && c.id != null && String(c.id).trim()) ids.set(String(c.id).trim(), String(c.name || c.id).trim()); };
  (Array.isArray(p && p.cost_centers) ? p.cost_centers : []).forEach(add);
  (Array.isArray(p && p.obras) ? p.obras : []).forEach((o) => (Array.isArray(o && o.costCenters) ? o.costCenters : []).forEach(add));
  return [...ids.entries()].map(([id, nome]) => ({ id, nome }));
}

function nomeParceria(p) {
  const obras = String((p && p.obra_code) || "").trim();
  return String((p && (p.partner_name || p.company_name)) || "Parceria").trim() + (obras ? " · obras " + obras : "");
}

function codigoEstoque(l) {
  const raw = String(l.commercial_stock || "").trim().toUpperCase();
  const rel = String(l.rel_fin || "").toLowerCase();
  if (l.quitado === true || rel === "quitado" || rel === "adimplente" || rel === "inadimplente") return "V";
  if (raw === "T" || raw === "O") return "V";
  return raw || "?";
}

// Unidade de área bruta (a gleba inteira como uma unidade): não é lote à venda. Mesmo corte do Estoque do app.
const AREA_BRUTA_M2 = 20000;
const areaBruta = (l) => num(l && l.area) >= AREA_BRUTA_M2;

/** 13/12/2026: plano de pagamento do contrato em texto curto ("À vista", "Entrada + 120x", "36x"). */
function planoTxt(c) {
  const conds = (Array.isArray(c && c.paymentConditions) ? c.paymentConditions : []).filter((x) => num(x && x.installmentsNumber) > 0);
  if (!conds.length) return "";
  const parc = conds.map((x) => num(x.installmentsNumber)).filter((n) => n > 1).sort((a, b) => b - a);
  if (!parc.length) return "À vista";
  const ent = conds.some((x) => num(x.installmentsNumber) === 1);
  return (ent ? "Entrada + " : "") + parc.map((n) => n + "x").join(" + ");
}

/** 13/12/2026: contratos de venda (comercial_batimento) por id e por número: data da venda e plano. */
function mapaContratos(vendas) {
  const m = new Map();
  (vendas || []).forEach((c) => {
    if (!c) return;
    const v = { data: String(c.contractDate || c.issueDate || "").slice(0, 10), plano: planoTxt(c), valor: num(c.value) || num(c.totalSellingValue) };
    if (c.id != null) m.set("i" + c.id, v);
    if (c.number != null) m.set("n" + c.number, v);
  });
  return m;
}
const contratoDe = (mapa, l) => (mapa && ((l.contract_id != null && mapa.get("i" + l.contract_id)) || (l.contract_number != null && mapa.get("n" + l.contract_number)))) || null;

/** 13/12/2026: situação financeira do lote vendido: Q quitado, I inadimplente, A em dia ("" sem informação). */
function relLote(l) {
  const rel = String(l.rel_fin || "").toLowerCase();
  if (l.quitado === true || rel === "quitado") return "Q";
  if (rel === "inadimplente") return "I";
  if (rel === "adimplente") return "A";
  return "";
}

/** 13/12/2026: o que o parceiro vê ao tocar num lote: valores do contrato e das parcelas, sem nada do comprador. */
function detalheLote(l, c, hoje, mapa) {
  const h = hoje || isoHoje();
  const det = { area: r2(l.area) };
  if (c !== "V") return det;
  const ps = (Array.isArray(l.open_parcelas) ? l.open_parcelas : []).map((p) => ({ due: String((p && (p.due || p.dueDate)) || "").slice(0, 10), val: num(p && p.val) })).filter((p) => p.due && p.val);
  const venc = ps.filter((p) => p.due < h).sort((a, b) => a.due.localeCompare(b.due));
  const fut = ps.filter((p) => p.due >= h).sort((a, b) => a.due.localeCompare(b.due));
  const somaV = venc.reduce((t, p) => t + p.val, 0), somaF = fut.reduce((t, p) => t + p.val, 0);
  const ct = contratoDe(mapa, l);
  det.rel = relLote(l);
  det.contrato = r2(num(l.contract_value) || (ct && ct.valor));
  det.recebido = r2(l.received_amount);
  // 13/12/2026: open_parcelas guarda só as próximas 24 parcelas; o saldo real vem dos KPIs do Sienge
  // (vencidas + a vencer). As parcelas guardadas ficam só para atraso e próxima parcela.
  const temKpi = l.kpi_vencidas != null || l.kpi_a_vencer != null;
  det.vencido = r2(temKpi ? num(l.kpi_vencidas) : somaV);
  det.aReceber = r2(temKpi ? num(l.kpi_vencidas) + num(l.kpi_a_vencer) : somaV + somaF);
  det.atraso = venc.length;
  det.diasAtraso = venc.length ? Math.max(1, diasEntre(venc[0].due, h)) : 0;
  det.parcelas = ps.length;
  if (fut.length) det.prox = { data: fut[0].due, valor: r2(fut[0].val) };
  if (det.rel === "Q") { det.aReceber = 0; det.vencido = 0; det.atraso = 0; det.diasAtraso = 0; delete det.prox; }
  // Juros e correção: o que o contrato rende além do valor de venda (Recebido + A receber − Contrato).
  if (det.contrato) det.encargos = r2(num(det.recebido) + num(det.aReceber) - num(det.contrato));
  if (ct) { det.venda = ct.data; det.plano = ct.plano; }
  return det;
}

function resumoEstoque(lotes, hoje, vendas) {
  const porEmp = {};
  const mapa = mapaContratos(vendas);
  const total = { total: 0, V: 0, D: 0, R: 0, C: 0, outros: 0, areaD: 0, emDia: 0, atr: 0, qt: 0 };
  (lotes || []).filter((l) => !areaBruta(l)).forEach((l) => {
    const k = String(l.enterprise_id || "");
    const e = porEmp[k] || (porEmp[k] = { id: k, nome: String(l.enterprise_name || k).trim(), total: 0, V: 0, D: 0, R: 0, C: 0, outros: 0, areaD: 0, emDia: 0, atr: 0, qt: 0, lotes: [] });
    const c = codigoEstoque(l);
    // 12/12/2026: espelho dos lotes; 13/12/2026: mais o detalhe financeiro do lote (nada do comprador).
    const det = detalheLote(l, c, hoje, mapa);
    e.lotes.push([String(l.name || l.id).replace(/\s+/g, ""), c, det]);
    [e, total].forEach((x) => {
      x.total++;
      if (c === "V" || c === "D" || c === "R" || c === "C") x[c]++; else x.outros++;
      if (c === "D") x.areaD += num(l.area);
      if (c === "V") { if (det.rel === "Q") x.qt++; else if (det.rel === "I") x.atr++; else x.emDia++; }
    });
  });
  [total, ...Object.values(porEmp)].forEach((x) => { x.areaD = r2(x.areaD); });
  Object.values(porEmp).forEach((e) => e.lotes.sort((a, b) => a[0].localeCompare(b[0], "pt-BR", { numeric: true })));
  return { total, empreendimentos: Object.values(porEmp).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")) };
}

const chaveContrato = (l) => String(l.receivable_bill_id || l.contract_number || l.contract_id || ("u-" + l.id));
const fora = (l) => l.quitado === true || /^(quitado|distratado)$/i.test(String(l.rel_fin || ""));

/** Parcelas em aberto por mês (AAAA-MM), do mês atual até a última parcela da carteira.
 *  13/12/2026: nada é estimado. O mês a mês vem da conferência do estoque com o Sienge (carteira[cc].meses: todas as
 *  parcelas a vencer dos títulos ligados às unidades). Empreendimento ainda sem conferência mostra só as parcelas
 *  guardadas no estoque (as próximas 24) e entra em `faltam`. Total a vencer = kpi_a_vencer; vencido = kpi_vencidas. */
function addMes(ym, n) {
  let [y, m] = ym.split("-").map(Number);
  m += n; y += Math.floor((m - 1) / 12); m = ((m - 1) % 12 + 12) % 12 + 1;
  return y + "-" + String(m).padStart(2, "0");
}
function recebiveis(lotes, hoje, carteira) {
  const h = hoje || isoHoje();
  const mesAtual = h.slice(0, 7);
  const cart = carteira || {};
  const vistos = new Set();
  const listaCc = {}, nomeCc = {}, ccs = new Set(), titCc = {};
  let vencido = 0, aVencer = 0, contratos = 0;
  (lotes || []).forEach((l) => {
    if (fora(l)) return;
    const ps = Array.isArray(l.open_parcelas) ? l.open_parcelas : [];
    const kv = num(l.kpi_vencidas), ka = num(l.kpi_a_vencer);
    if (!ps.length && !(kv + ka > 0)) return;
    const k = chaveContrato(l);
    if (vistos.has(k)) return;
    vistos.add(k);
    contratos++;
    const cc = String(l.enterprise_id || "");
    ccs.add(cc); nomeCc[cc] = String(l.enterprise_name || cc).trim();
    const lc = listaCc[cc] || (listaCc[cc] = {});
    let vencLista = 0, futLista = 0;
    const tc = titCc[cc] || (titCc[cc] = {}), mesesDoTit = new Set();
    ps.forEach((p) => {
      const due = String((p && (p.due || p.dueDate)) || "").slice(0, 10);
      const v = num(p && p.val);
      if (!due || !v) return;
      if (due < h) { vencLista += v; return; }
      futLista += v;
      lc[due.slice(0, 7)] = (lc[due.slice(0, 7)] || 0) + v;
      mesesDoTit.add(due.slice(0, 7));
    });
    mesesDoTit.forEach((m) => { tc[m] = (tc[m] || 0) + 1; });
    vencido += kv > 0 ? kv : vencLista;
    aVencer += ka > 0 ? ka : futLista;
  });
  const porMes = {}, porMesN = {}, faltam = [];
  let semN = false;
  let completo = true;
  [...ccs].forEach((cc) => {
    const c = cart[cc];
    const fonte = c && c.meses && Object.keys(c.meses).length ? c.meses : null;
    if (!fonte) { completo = false; faltam.push(nomeCc[cc] || cc); }
    const m0 = fonte || listaCc[cc] || {};
    Object.keys(m0).forEach((m) => { if (m >= mesAtual) porMes[m] = (porMes[m] || 0) + num(m0[m]); });
    // Títulos pagando no mês: da conferência (todas as parcelas) ou, sem ela, das parcelas guardadas.
    if (fonte && !(c.titulos && Object.keys(c.titulos).length)) semN = true;
    const n0 = (fonte ? c.titulos : titCc[cc]) || {};
    Object.keys(n0).forEach((m) => { if (m >= mesAtual) porMesN[m] = (porMesN[m] || 0) + num(n0[m]); });
  });
  const temN = !semN && Object.keys(porMesN).length > 0;
  const meses = Object.keys(porMes).sort().map((m) => ({ mes: m, valor: r2(porMes[m]), titulos: temN ? porMesN[m] || 0 : null }));
  const somaMeses = meses.reduce((t, m) => t + m.valor, 0);
  const ultima = meses.length ? meses[meses.length - 1].mes : "";
  const proximos12 = [];
  for (let i = 0; i < 12; i++) {
    const m = addMes(mesAtual, i);
    proximos12.push({ mes: m, valor: r2(porMes[m] || 0) });
  }
  const porAno = {};
  meses.forEach((m) => { const a = m.mes.slice(0, 4); porAno[a] = (porAno[a] || 0) + m.valor; });
  const anos = Object.keys(porAno).sort().map((a) => ({ ano: a, valor: r2(porAno[a]) }));
  const total12 = r2(proximos12.reduce((t, m) => t + m.valor, 0));
  const ems = [...ccs].map((cc) => cart[cc] && cart[cc].em).filter(Boolean).sort();
  return {
    aVencer: r2(aVencer), vencido: r2(vencido), contratos, ultima, meses, proximos12, total12, mediaMes12: r2(total12 / 12), anos,
    completo, faltam: faltam.filter(Boolean), somaMeses: r2(somaMeses), semFluxo: completo ? 0 : r2(Math.max(0, aVencer - somaMeses)), difer: completo && Math.abs(somaMeses - aVencer) > 1 ? r2(aVencer - somaMeses) : 0,
    fluxoEm: ems.length ? String(ems[0]).slice(0, 10) : ""
  };
}

const FAIXAS_ATRASO = [
  { id: "ate30", nome: "Até 30 dias", de: 1, ate: 30 },
  { id: "31a90", nome: "31 a 90 dias", de: 31, ate: 90 },
  { id: "91a180", nome: "91 a 180 dias", de: 91, ate: 180 },
  { id: "mais180", nome: "Mais de 180 dias", de: 181, ate: 1e9 }
];

function diasEntre(a, b) {
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 864e5);
}

function inadimplencia(lotes, hoje) {
  const h = hoje || isoHoje();
  const faixas = FAIXAS_ATRASO.map((f) => ({ id: f.id, nome: f.nome, lotes: 0, valor: 0 }));
  const porEmp = {};
  const vistos = new Set();
  let carteira = 0, ativos = 0, lotesInad = 0, valor = 0;
  const quitados = new Set();
  (lotes || []).forEach((l) => {
    if (l.quitado === true || /^quitado$/i.test(String(l.rel_fin || ""))) quitados.add(chaveContrato(l));
    if (fora(l)) return;
    const rel = String(l.rel_fin || "").toLowerCase();
    if (rel !== "adimplente" && rel !== "inadimplente") return;
    const k = chaveContrato(l);
    if (vistos.has(k)) return;
    vistos.add(k);
    ativos++;
    carteira += num(l.kpi_vencidas) + num(l.kpi_a_vencer);
    if (rel !== "inadimplente") return;
    const venc = (Array.isArray(l.open_parcelas) ? l.open_parcelas : [])
      .filter((p) => p && p.overdue && p.due).map((p) => String(p.due).slice(0, 10)).sort();
    const dias = venc.length ? Math.max(1, diasEntre(venc[0], h)) : 1;
    const v = num(l.kpi_vencidas);
    lotesInad++;
    valor += v;
    const f = faixas[FAIXAS_ATRASO.findIndex((x) => dias >= x.de && dias <= x.ate)] || faixas[0];
    f.lotes++; f.valor += v;
    const e = String(l.enterprise_id || "");
    const pe = porEmp[e] || (porEmp[e] = { id: e, nome: String(l.enterprise_name || e).trim(), lotes: 0, valor: 0 });
    pe.lotes++; pe.valor += v;
  });
  faixas.forEach((f) => { f.valor = r2(f.valor); });
  return {
    lotes: lotesInad, ativos, valor: r2(valor), carteira: r2(carteira),
    // 10/12/2026: quantos pagam em dia, quantos estão em atraso e quantos já quitaram (contratos, sem repetir).
    situacao: { emDia: ativos - lotesInad, inadimplentes: lotesInad, quitados: quitados.size },
    ticketAtraso: lotesInad ? r2(valor / lotesInad) : 0,
    pctLotes: ativos ? Math.round(lotesInad / ativos * 1000) / 10 : 0,
    pctValor: carteira ? Math.round(valor / carteira * 1000) / 10 : 0,
    faixas,
    empreendimentos: Object.values(porEmp).map((x) => Object.assign(x, { valor: r2(x.valor) })).sort((a, b) => b.valor - a.valor)
  };
}

/* 10/12/2026: perfil da venda pelo prazo do contrato (maior número de parcelas entre as condições de pagamento):
   à vista (1), curto prazo (2 a 36 meses) e longo prazo (mais de 36 meses). Juros: valor com juros acima do valor. */
const PERFIS = [
  { id: "avista", nome: "À vista", de: 0, ate: 1 },
  { id: "curto", nome: "Curto prazo", sub: "até 36 meses", de: 2, ate: 36 },
  { id: "longo", nome: "Longo prazo", sub: "mais de 36 meses", de: 37, ate: 1e9 }
];
function prazoDe(c) {
  const conds = Array.isArray(c && c.paymentConditions) ? c.paymentConditions : [];
  return conds.reduce((m, x) => Math.max(m, num(x && x.installmentsNumber)), 0);
}
function comJuros(c) {
  const conds = Array.isArray(c && c.paymentConditions) ? c.paymentConditions : [];
  return conds.some((x) => num(x && x.totalValueInterest) > num(x && x.totalValue) * 1.0001 + 0.01);
}
function perfilVendas(lista) {
  const p = PERFIS.map((f) => ({ id: f.id, nome: f.nome, sub: f.sub || "", vendas: 0, vgv: 0, somaPrazo: 0, juros: 0 }));
  let n = 0, vgv = 0, somaPrazo = 0, comPrazo = 0;
  (lista || []).forEach((c) => {
    const pz = prazoDe(c);
    const f = p[PERFIS.findIndex((x) => Math.max(pz, 1) >= x.de && Math.max(pz, 1) <= x.ate)] || p[0];
    const l = Math.max(1, Array.isArray(c.salesContractUnits) ? c.salesContractUnits.length : 1);
    const v = num(c.value) || num(c.totalSellingValue);
    f.vendas += l; f.vgv += v; f.somaPrazo += Math.max(pz, 1) * l; if (comJuros(c)) f.juros += l;
    n += l; vgv += v; if (pz > 1) { somaPrazo += pz * l; comPrazo += l; }
  });
  return {
    vendas: n, vgv: r2(vgv), ticket: n ? r2(vgv / n) : 0, prazoMedio: comPrazo ? Math.round(somaPrazo / comPrazo) : 0,
    faixas: p.map((f) => ({ id: f.id, nome: f.nome, sub: f.sub, vendas: f.vendas, vgv: r2(f.vgv), pct: n ? Math.round(f.vendas / n * 1000) / 10 : 0,
      ticket: f.vendas ? r2(f.vgv / f.vendas) : 0, prazoMedio: f.vendas ? Math.round(f.somaPrazo / f.vendas) : 0, comJuros: f.juros }))
  };
}

/** Vendas (situação 2, 3 e 4 pela data do contrato) e distratos (pela data do cancelamento) no ano, mês a mês. */
/* 15/12/2026: área (m²) dos lotes de cada contrato ativo, pelo estoque: "i<contract_id>" / "n<contract_number>". */
function areaPorContrato(lotes) {
  const m = new Map();
  (lotes || []).forEach((l) => {
    const a = num(l.area); if (!a || areaBruta(l)) return;
    if (l.contract_id != null && l.contract_id !== "") m.set("i" + l.contract_id, (m.get("i" + l.contract_id) || 0) + a);
    if (l.contract_number != null && l.contract_number !== "") m.set("n" + l.contract_number, (m.get("n" + l.contract_number) || 0) + a);
  });
  return m;
}
function vendasDistratos(vendas, distratos, hoje, areas) {
  const h = hoje || isoHoje();
  const ano = h.slice(0, 4), mes = h.slice(0, 7);
  // 13/12/2026: 12 meses até o mês atual (o gráfico do app); os totais do "ano" somam só os meses deste ano.
  // 15/12/2026: lê 24 meses: os 12 anteriores servem para comparar com o ano passado (mesesAnt).
  const todos = Array.from({ length: 24 }, (_, i) => { const d = new Date(Date.UTC(Number(ano), Number(h.slice(5, 7)) - 24 + i, 15)); return { mes: d.toISOString().slice(0, 7), vendas: 0, vgv: 0, distratos: 0, valorDistratos: 0, area: 0, vgvArea: 0 }; });
  const meses = todos.slice(12), mesesAnt = todos.slice(0, 12);
  const idx = (d) => meses.findIndex((m) => m.mes === String(d || "").slice(0, 7));
  const idxT = (d) => todos.findIndex((m) => m.mes === String(d || "").slice(0, 7));
  const areaDe = (c) => (areas && ((c.id != null && areas.get("i" + c.id)) || (c.number != null && areas.get("n" + c.number)))) || 0;
  const lotes = (c) => Math.max(1, Array.isArray(c.salesContractUnits) ? c.salesContractUnits.length : 1);
  const valor = (c) => num(c.value) || num(c.totalSellingValue);
  const porEmp = {};
  const emp = (c) => {
    const k = String(c.enterpriseId || "");
    return porEmp[k] || (porEmp[k] = { id: k, nome: String(c.enterpriseName || k).trim(), vendasMes: 0, vendasAno: 0, distratosMes: 0, distratosAno: 0 });
  };
  // 28/12/2026: totais de cada empreendimento mês a mês (24 meses), para a tela de Vendas do parceiro escolher o período.
  const porEmpMes = {};
  const somaEmp = (c, t, k, kv) => {
    const id = String(c.enterpriseId || ""), ym = todos[t].mes;
    const e = porEmpMes[id] || (porEmpMes[id] = { id, nome: String(c.enterpriseName || id).trim(), meses: {} });
    const m = e.meses[ym] || (e.meses[ym] = { vendas: 0, vgv: 0, distratos: 0, valorDistratos: 0 });
    m[k] += lotes(c); m[kv] = r2(m[kv] + valor(c));
  };
  const vistos = new Set();
  const doAno = [], doMesL = [];
  (vendas || []).forEach((c) => {
    const id = String(c && c.id != null ? c.id : "");
    if (!id || vistos.has(id)) return;
    vistos.add(id);
    const d = String(c.contractDate || c.issueDate || "").slice(0, 10);
    const t = idxT(d);
    if (t >= 0) somaEmp(c, t, "vendas", "vgv");
    if (t >= 0 && t < 12) { todos[t].vendas += lotes(c); todos[t].vgv += valor(c); }
    const i = idx(d);
    if (i < 0) return;
    meses[i].vendas += lotes(c); meses[i].vgv += valor(c);
    const ar = areaDe(c); if (ar > 0) { meses[i].area += ar; meses[i].vgvArea += valor(c); }
    if (d.slice(0, 4) !== ano) return;
    doAno.push(c); if (d.slice(0, 7) === mes) doMesL.push(c);
    const e = emp(c); e.vendasAno += lotes(c); e.vgvAno = (e.vgvAno || 0) + valor(c); if (d.slice(0, 7) === mes) e.vendasMes += lotes(c);
  });
  const vistosD = new Set();
  (distratos || []).forEach((c) => {
    const id = String(c && c.id != null ? c.id : "");
    if (!id || vistosD.has(id)) return;
    vistosD.add(id);
    const d = String(c.cancellationDate || "").slice(0, 10);
    const t = idxT(d);
    if (t >= 0) somaEmp(c, t, "distratos", "valorDistratos");
    if (t >= 0 && t < 12) { todos[t].distratos += lotes(c); todos[t].valorDistratos += valor(c); }
    const i = idx(d);
    if (i < 0) return;
    meses[i].distratos += lotes(c); meses[i].valorDistratos += valor(c);
    if (d.slice(0, 4) !== ano) return;
    const e = emp(c); e.distratosAno += lotes(c); if (d.slice(0, 7) === mes) e.distratosMes += lotes(c);
  });
  todos.forEach((m) => { m.vgv = r2(m.vgv); m.valorDistratos = r2(m.valorDistratos); m.area = r2(m.area); m.vgvArea = r2(m.vgvArea); });
  // Mesmo período do ano passado: janeiro até o mês de hoje, um ano antes.
  const anoAnt = String(Number(ano) - 1), mmHoje = mes.slice(5, 7);
  const somaAnt = (k) => r2(mesesAnt.filter((m) => m.mes.slice(0, 4) === anoAnt && m.mes.slice(5, 7) <= mmHoje).reduce((x, m) => x + m[k], 0));
  const doMes = meses[meses.length - 1] || { vendas: 0, vgv: 0, distratos: 0, valorDistratos: 0 };
  const soma = (k) => r2(meses.filter((m) => m.mes.slice(0, 4) === ano).reduce((s, m) => s + m[k], 0));
  return {
    mes: { vendas: doMes.vendas, vgv: doMes.vgv, distratos: doMes.distratos, valorDistratos: doMes.valorDistratos },
    ano: { vendas: soma("vendas"), vgv: soma("vgv"), distratos: soma("distratos"), valorDistratos: soma("valorDistratos") },
    meses,
    perfil: perfilVendas(doAno),
    perfilMes: perfilVendas(doMesL),
    taxaDistrato: soma("vendas") ? Math.round(soma("distratos") / soma("vendas") * 1000) / 10 : 0,
    mesesAnt: mesesAnt.map((m) => ({ mes: m.mes, vendas: m.vendas, vgv: m.vgv, distratos: m.distratos, valorDistratos: m.valorDistratos })),
    anoAnterior: { ano: anoAnt, ate: mmHoje, vendas: somaAnt("vendas"), vgv: somaAnt("vgv"), distratos: somaAnt("distratos"), valorDistratos: somaAnt("valorDistratos") },
    empMeses: Object.values(porEmpMes),
    areaAno: soma("area"), vgvAreaAno: soma("vgvArea"),
    empreendimentos: Object.values(porEmp).map((e) => Object.assign(e, { vgvAno: r2(e.vgvAno || 0) })).sort((a, b) => b.vendasAno - a.vendasAno)
  };
}

/* 15/12/2026: indicadores de gestão do painel do parceiro (só contas; nada do comprador).
   vd = vendasDistratos(...), est = resumoEstoque(...).total. Sem base para a conta, o indicador vem null. */
function indicadores(vd, est) {
  const div = (a, b) => (b > 0 ? a / b : null);
  const r1 = (v) => (v == null || !isFinite(v) ? null : Math.round(v * 10) / 10);
  const meses = (vd && vd.meses) || [];
  const liq = (m) => (m.vendas || 0) - (m.distratos || 0);
  const disp = num(est && est.D);
  // VSO do mês = vendas líquidas ÷ (disponíveis hoje + vendas líquidas do mês): quanto da oferta saiu no mês.
  const vsoDe = (m) => { const l = liq(m); return div(l, disp + Math.max(0, l)); };
  const ult = meses[meses.length - 1] || { vendas: 0, distratos: 0 };
  const u12 = meses.slice(-12), u6 = meses.slice(-6);
  const media12 = u12.length ? u12.reduce((a, m) => a + liq(m), 0) / u12.length : 0;
  const media6 = u6.length ? u6.reduce((a, m) => a + liq(m), 0) / u6.length : 0;
  const ano = (vd && vd.ano) || {}, ant = (vd && vd.anoAnterior) || {};
  const varPct = (a, b) => (b > 0 ? r1((a - b) / b * 100) : null);
  return {
    vsoMes: r1((vsoDe(ult) || 0) * 100),
    vsoMedio: r1(div(media12, disp + Math.max(0, media12)) * 100),
    vendasMediaMes: r1(media12),
    ticketMedio: r2(div(num(ano.vgv), num(ano.vendas)) || 0) || null,
    precoM2: (vd && vd.areaAno > 0) ? r2(vd.vgvAreaAno / vd.areaAno) : null,
    mesesEsgotar: media6 > 0 ? r1(disp / media6) : null,
    taxaDistrato: vd ? vd.taxaDistrato : 0,
    varVgvAno: varPct(num(ano.vgv), num(ant.vgv)),
    varVendasAno: varPct(num(ano.vendas) - num(ano.distratos), num(ant.vendas) - num(ant.distratos)),
    disponiveis: disp
  };
}

/* 12/12/2026: obras da parceria para o parceiro (só avanço e prazos; sem custo nem pago).
   acomps: linhas de engenharia_acompanhamento cujo id está nos centros da parceria;
   raos: último engenharia_rao de cada obra_cc dos centros. O RAO liga na linha do acompanhamento pelo id igual,
   pelo número no começo do nome (15312 -> "15300 - ...") ou pelo prefixo de 3 dígitos (mesma regra de obras.js acompDe). */
const MARCOS_OBRA = [["infra", "Infraestrutura"], ["lazer", "Lazer"], ["cliente", "Entrega ao cliente"], ["lo", "Licença de operação"]];
function resumoObras(acomps, raos, hoje) {
  const A = {};
  (acomps || []).forEach((a) => { if (a && a.id != null) A[String(a.id)] = a; });
  const fis = (r) => {
    const d = (r && r.dados) || {}, f = d.fisico || {}, i = (d.meses || []).indexOf(r.ref_mes);
    const v = (arr) => (i >= 0 && Array.isArray(arr) && arr[i] != null && isFinite(Number(arr[i])) ? Math.round(Number(arr[i]) * 10) / 10 : null);
    // 29/12/2026: custo da obra (econômico do RAO; sem ele, o financeiro): orçado atual, realizado e a realizar.
    const t = (d.economico && d.economico.total) || (d.financeiro && d.financeiro.total) || null;
    const n = (x) => (x != null && isFinite(Number(x)) ? Math.round(Number(x)) : null);
    const custo = t && (n(t.sienge) || n(t.lb0)) ? { orcado: n(t.sienge) || n(t.lb0), original: n(t.lb0), realizado: n(t.realizado) || 0, aRealizar: n(t.projetado) || 0 } : null;
    return { real: v(f.real), plan: v(f.sienge), inicio: (d.meses || [])[0] || "", custo };
  };
  const obras = {}, ordem = [];
  const obra = (id, nome) => { if (!obras[id]) { obras[id] = { id, nome, ref: "", fisReal: null, fisPlan: null, inicio: "", acomp: null, custo: null }; ordem.push(id); } return obras[id]; };
  Object.keys(A).sort().forEach((id) => { obra(id, String(A[id].nome || id).trim()).acomp = A[id]; });
  (raos || []).forEach((r) => {
    const cc = String(r.obra_cc), doNome = (/^(\d+)/.exec(String(r.obra_nome || "")) || [])[1];
    const k = A[cc] ? cc : doNome && A[doNome] ? doNome : Object.keys(A).sort().find((id) => id.slice(0, 3) === cc.slice(0, 3));
    const o = k ? obras[k] : obra(cc, String(r.obra_nome || cc).replace(/^\d+\s*-\s*/, "").trim());
    if (o.ref && o.ref >= r.ref_mes) return;
    const f = fis(r);
    Object.assign(o, { ref: r.ref_mes, fisReal: f.real, fisPlan: f.plan, inicio: f.inicio, custo: f.custo });
  });
  const dia = String(hoje || "").slice(0, 10);
  return ordem.map((id) => {
    const o = obras[id], a = o.acomp || {};
    const marcos = MARCOS_OBRA.map(([c, nome]) => ({ nome, data: a[c] ? String(a[c]).slice(0, 10) : "" })).filter((m) => m.data).sort((x, y) => x.data.localeCompare(y.data))
      .map((m) => Object.assign(m, { passou: m.data < dia }));
    const entrega = a.cliente ? String(a.cliente).slice(0, 10) : "";
    const dias = entrega && dia ? Math.round((Date.parse(entrega) - Date.parse(dia)) / 864e5) : null;
    const atraso = o.fisReal != null && o.fisPlan != null ? Math.round((o.fisPlan - o.fisReal) * 10) / 10 : null;
    return { id, nome: o.nome, ref: o.ref, fisReal: o.fisReal, fisPlan: o.fisPlan, atrasoPP: atraso, inicio: o.inicio, marcos, entrega, diasEntrega: dias, custo: o.custo };
  }).filter((o) => o.fisReal != null || o.marcos.length);
}

/* 13/12/2026: etapas da obra para o portal do parceiro: mesma conta da tela Obras do app (vistoria-app/obras.js
   calcularEtapas): contratado acumulado ÷ orçado de cada grupo do orçamento no Sienge (CustoObraDados). Só o %;
   nenhum valor em R$ vai para o parceiro. */
const ETAPAS_OBRA = [
  ["TERRAPLENAGEM", "Terraplenagem"], ["DEMARCA", "Demarcação dos lotes"], ["GALERIA PLUVIAL", "Drenagem (galeria pluvial)"],
  ["REDE DE ESGOTO", "Rede de esgoto"], ["REDE DE ÁGUA", "Rede de água"], ["GUIAS E SARJETAS", "Guias e sarjetas"],
  ["SISTEMA VIÁRIO", "Pavimentação e sistema viário"], ["REDE ELÉTRICA", "Rede elétrica e iluminação"],
  ["AMBIENTAL", "Ambiental e paisagismo"], ["INFRAESTRUTURA COMPLEMENTAR", "Lazer e complementares"]
];
function etapasObra(D) {
  if (!D) return [];
  const itens = [];
  (D.unidades || []).forEach((u) => (u.itens || []).forEach((it) => { if (it.grupo) itens.push(it); }));
  return ETAPAS_OBRA.map((e) => {
    const it = itens.find((x) => String(x.desc || "").toUpperCase().indexOf(e[0]) === 0);
    if (!it || !(num(it.total) > 0)) return null;
    const c = (it.c || []).reduce((t, v) => t + num(v), 0);
    const pct = Math.max(0, Math.min(100, Math.round(c / num(it.total) * 1000) / 10));
    return { nome: e[1], pct, sit: pct >= 99.95 ? "ok" : pct > 0 ? "and" : "nao" };
  }).filter(Boolean);
}

/** 13/12/2026: empreendimentos com carteira e sem obra em andamento já estão concluídos (100%). */
/* 13/12/2026: filtro de empreendimentos do portal. Devolve só os ids pedidos que são da parceria, ou null (sem filtro)
   quando nada válido foi pedido ou quando todos foram marcados. */
function filtrarEmps(todos, pedido) {
  const t = (todos || []).map(String);
  const s = [...new Set((pedido || []).map(String))].filter((id) => t.indexOf(id) >= 0);
  return s.length && s.length < t.length ? s : null;
}

/* 13/12/2026: verbas de marketing e comercial da parceria (configuracoes "marketing/budget_celular" e
   "comercial/budget_celular"), só dos empreendimentos dela. Vai sem fornecedor, nota nem pagamentos: só plano e valores. */
function verbaDoBudget(doc, emps) {
  const set = new Set((emps || []).map(String));
  const lista = ((doc && doc.empreendimentos) || []).filter((e) => e && set.has(String(e.cc)));
  if (!lista.length) return null;
  const r = (n) => Math.round(Number(n) || 0);
  const r2v = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const pctDe = (v, base) => (base > 0 ? Math.round(v / base * 10000) / 100 : null); // % com 2 casas
  const t = { verba: 0, realizado: 0, comprometido: 0, vgv: 0 };
  const planos = {};
  const plano = (k) => planos[k] || (planos[k] = { nome: k, realizado: 0, comprometido: 0, pagamentos: [], pendentes: [] });
  const porEmp = lista.map((e) => {
    const nomeEmp = String(e.nome || e.cc);
    t.verba += r(e.verba); t.realizado += r(e.realizado); t.comprometido += r(e.comprometido); t.vgv += r(e.vgv);
    // 13/12/2026: compras e notas por plano, como no MKT do app: [título, parcela, data, fornecedor, documento, valor, empreendimento].
    (e.categorias || []).forEach((c) => {
      const o = plano(c.nome || c.conta || "Sem conta");
      o.realizado += r(c.realizado); o.comprometido += r(c.comprometido);
      (c.pagamentos || []).forEach((x) => o.pagamentos.push([String(x[0] || ""), String(x[1] || ""), String(x[2] || ""), String(x[3] || ""), [x[4], x[5]].filter(Boolean).join(" "), r2v(x[6]), nomeEmp]));
    });
    (e.pendentes || []).forEach((x) => plano(x[7] || "Sem conta").pendentes.push([String(x[0] || ""), String(x[1] || ""), String(x[2] || ""), String(x[3] || ""), [x[4], x[5]].filter(Boolean).join(" "), r2v(x[6]), nomeEmp, x[8] ? 1 : 0]));
    const usado = r(e.realizado) + r(e.comprometido);
    return { id: String(e.cc), nome: nomeEmp, pct: e.pct != null ? Number(e.pct) : null, vgv: r(e.vgv), verba: r(e.verba), realizado: r(e.realizado), comprometido: r(e.comprometido),
      disponivel: r(e.verba) - usado, consumoPct: r(e.verba) > 0 ? Math.round(usado / r(e.verba) * 1000) / 10 : null, usadoPctVgv: pctDe(usado, r(e.vgv)) };
  });
  const usado = t.realizado + t.comprometido;
  const MAX = 300;
  return Object.assign(t, {
    disponivel: t.verba - usado,
    consumoPct: t.verba > 0 ? Math.round(usado / t.verba * 1000) / 10 : null,
    // % sobre o VGV: verba configurada (ex.: 4%) e quanto dela já foi usado (ex.: 2%), não "50% da verba".
    pctVerba: pctDe(t.verba, t.vgv), usadoPctVgv: pctDe(usado, t.vgv), pagoPctVgv: pctDe(t.realizado, t.vgv),
    empreendimentos: porEmp,
    planos: Object.keys(planos).map((k) => planos[k]).filter((x) => x.realizado || x.comprometido).map((x) => Object.assign(x, {
      qtdPagamentos: x.pagamentos.length,
      pagamentos: x.pagamentos.sort((a, b) => String(b[2]).localeCompare(String(a[2]))).slice(0, MAX),
      pendentes: x.pendentes.sort((a, b) => String(a[2]).localeCompare(String(b[2]))).slice(0, MAX)
    })).sort((a, b) => (b.realizado + b.comprometido) - (a.realizado + a.comprometido)),
    calculadoEm: (doc && doc.calculadoEm) || ""
  });
}
function verbasParceria(docMkt, docCom, emps) {
  return { mkt: verbaDoBudget(docMkt, emps), comercial: verbaDoBudget(docCom, emps) };
}

function obrasComConcluidas(obras, emps) {
  const lista = (obras || []).slice();
  (emps || []).forEach((e) => {
    if (!e || !e.id || lista.some((o) => String(o.id) === String(e.id))) return;
    lista.push({ id: String(e.id), nome: String(e.nome || e.id), concluida: true, fisReal: 100, fisPlan: null, atrasoPP: null, marcos: [], entrega: "", diasEntrega: null, etapas: [] });
  });
  return lista;
}


/* 14/12/2026: biblioteca de documentos da parceria (Portal do parceiro). docs = linhas de portal_documentos;
   socioId = sócio ligado ao e-mail do parceiro ("" = nenhum); interno vê os individuais de todos.
   Devolve as 7 pastas com os documentos esperados e a última versão publicada de cada chave_doc. */
function bibliotecaParceria(pastas, docs, socioId, interno) {
  const ult = new Map();
  (docs || []).forEach((d) => {
    if (!d || !d.chave_doc) return;
    if (d.visibilidade === "individual" && !interno && String(d.socio_id || "") !== String(socioId || "")) return;
    const a = ult.get(d.chave_doc);
    if (!a || Number(d.versao) > Number(a.versao)) ult.set(d.chave_doc, d);
  });
  const pub = [...ult.values()];
  return (pastas || []).map((p) => {
    const daPasta = pub.filter((d) => String(d.pasta) === p.id).sort((a, b) => String(b.competencia || "").localeCompare(String(a.competencia || "")) || String(b.publicado_em || "").localeCompare(String(a.publicado_em || "")));
    return {
      id: p.id, nome: p.nome, quando: p.quando, area: p.areaNome, mensal: !!p.mensal,
      esperados: (p.docs || []).map((nome) => ({ nome, publicados: daPasta.filter((d) => d.documento === nome).length })),
      docs: daPasta.map((d) => ({ id: d.id, documento: d.documento, competencia: d.competencia || "", versao: Number(d.versao) || 1,
        data: String(d.publicado_em || "").slice(0, 10), tamanho: Number(d.tamanho) || 0, nome: d.arquivo_nome || "", individual: d.visibilidade === "individual",
        socio: d.visibilidade === "individual" ? (d.socio_nome || "") : "", obs: d.observacao || "" }))
    };
  });
}
/* 14/12/2026 (Z122): DFC do projeto para o app do parceiro, a partir dos meses publicados pela Prestação de contas
   (configuracoes "parceiros/dfc_<parceria>_<AAAA-MM>"). Só totais por plano financeiro. O repasse mostrado é o do
   sócio ligado ao e-mail (socioId); o interno vê todos. */
function montarDfc(docs, socioId, interno) {
  const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
  const meses = (docs || []).filter((d) => d && /^\d{4}-\d{2}$/.test(String(d.mes || ""))).sort((a, b) => String(a.mes).localeCompare(String(b.mes)));
  const meu = (d) => (d.repasses || []).filter((x) => interno || (socioId && String(x.socioId) === String(socioId)));
  const somaG = (lista) => { const m = {}; lista.forEach((g) => { m[g.grupo] = r2((m[g.grupo] || 0) + (Number(g.valor) || 0)); }); return Object.keys(m).map((k) => ({ grupo: k, valor: m[k] })).sort((a, b) => Math.abs(b.valor) - Math.abs(a.valor)); };
  const lista = meses.map((d) => {
    const rp = meu(d);
    return { mes: d.mes, versao: d.versao || 1, publicadoEm: d.publicadoEm || "", entradas: d.entradas || [], saidas: d.saidas || [],
      entrada: r2(d.entrada), saida: r2(d.saida), resultado: r2(d.resultado), saldoAnterior: d.saldoAnterior, saldoFinal: d.saldoFinal,
      aDistribuir: d.aDistribuir, dataRepasse: d.dataRepasse || "",
      repasses: rp.map((x) => ({ nome: x.nome, pct: x.pct, valor: r2(x.valor), empresa: !!x.empresa })), repasse: r2(rp.reduce((a, x) => a + (Number(x.valor) || 0), 0)) };
  });
  let acum = 0;
  lista.forEach((m) => { acum = r2(acum + m.repasse); m.repasseAcum = acum; });
  const ult = lista.filter((m) => m.repasse > 0.004).slice(-1)[0] || null;
  return {
    meses: lista,
    acumulado: { entradas: somaG([].concat(...lista.map((m) => m.entradas))), saidas: somaG([].concat(...lista.map((m) => m.saidas))),
      entrada: r2(lista.reduce((a, m) => a + m.entrada, 0)), saida: r2(lista.reduce((a, m) => a + m.saida, 0)), resultado: r2(lista.reduce((a, m) => a + m.resultado, 0)) },
    recebido: acum, ultimoRepasse: ult ? { mes: ult.mes, valor: ult.repasse, data: ult.dataRepasse } : null,
    socioLigado: !!(interno || socioId)
  };
}

module.exports = { indicadores, areaPorContrato, montarDfc, bibliotecaParceria, verbasParceria, filtrarEmps, etapasObra, obrasComConcluidas, ETAPAS_OBRA, planoTxt, mapaContratos, relLote, detalheLote, resumoObras, MARCOS_OBRA, PERFIS, perfilVendas, areaBruta, centrosDaParceria, nomeParceria, codigoEstoque, resumoEstoque, recebiveis, inadimplencia, vendasDistratos, FAIXAS_ATRASO };
