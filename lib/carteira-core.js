/**
 * 15/12/2026: Carteira de recebíveis (contratos CT) — regras puras, sem nome nem CPF.
 * Entrada: títulos do bulk /customer-debt-balance (com calculatePresentValue=true) de um centro de custo.
 * Saída: só agregados por mês, curto × longo prazo, principal × juros, vencido por faixa e por carteira
 * (interna × jurídico/sub judice), recebido por mês, contratos ativos e distratos por mês.
 * Curto prazo = vence até 12 meses depois da data da posição (vencidas entram no curto prazo).
 * Juros = juros contratuais da parcela (installmentInterest, senão contractualInterest), proporcional ao saldo.
 */
const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const ym = (iso) => String(iso || "").slice(0, 7);
const somaMeses = (m, n) => { const [a, b] = m.split("-").map(Number); const d = new Date(Date.UTC(a, b - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const FAIXAS = [["1-30", 1, 30], ["31-60", 31, 60], ["61-90", 61, 90], ["91-180", 91, 180], ["181-360", 181, 360], ["360+", 361, Infinity]];
const docCod = (t) => String((t && t.document) || "").split(".")[0].trim().toUpperCase();
/* 19/12/2026: no bulk /customer-debt-balance o currentBalance vem vazio/zerado na maioria das parcelas em aberto
   (a 1ª rodada contou 7 parcelas em 12.800 contratos). Aberta = status "A vencer"/"Vencida" (como o Orion BP) ou,
   sem status, saldo > 0; saldo = currentBalance (pagamento parcial) senão correctedValue senão originalValue. */
const stParc = (p) => String((p && (p.status || p.situation || p.installmentSituation)) || "").trim();
const foldSt = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function saldoAberto(p) {
  const st = foldSt(stParc(p));
  if (/pag|quit|receb|liquid|paid|cancel/.test(st)) return 0;
  const cb = Number(p.currentBalance) || 0;
  const corr = Number(p.correctedValue) || Number(p.originalValue) || 0;
  if (st.includes("a vencer") || st.includes("vencid")) return cb > 0.005 ? cb : corr;
  if (st) return 0;
  return cb > 0.005 ? cb : 0;
}
const diasEntre = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);

function novoAgg() {
  return { meses: {}, cp: { vf: 0, vp: 0, juros: 0 }, lp: { vf: 0, vp: 0, juros: 0 },
    venc: { faixas: {}, interna: { valor: 0, contratos: 0 }, juridico: { valor: 0, contratos: 0 } },
    receb: {}, ativos: {}, distratos: {}, contratos: { total: 0, ativos: 0, inad30: 0, juridico: 0, cancelados: 0 }, parcelasAbertas: 0, status: {} };
}

/** titulos: array do bulk; o: { hoje: "AAAA-MM-DD", subjudice: Set(customerId), docs: ["CT"], desde: "AAAA-MM" } */
function agregar(titulos, o) {
  const hoje = o.hoje;
  const docs = new Set((o.docs || ["CT"]).map((d) => d.toUpperCase()));
  const sj = o.subjudice || new Set();
  const limCP = somaMeses(ym(hoje), 12);
  const desde = o.desde || "2015-01";
  const A = novoAgg();
  const vistos = new Set();
  for (const t of titulos || []) {
    if (!t || !docs.has(docCod(t))) continue;
    const id = String(t.billReceivableId);
    if (vistos.has(id)) continue;
    vistos.add(id);
    const cancel = t.cancellationDate ? String(t.cancellationDate).slice(0, 10) : "";
    const emi = String(t.emissionDate || "").slice(0, 10);
    const jur = sj.has(String(t.customer && t.customer.id));
    const cart = jur ? "juridico" : "interna";
    A.contratos.total++;
    if (cancel) {
      A.contratos.cancelados++;
      if (ym(cancel) >= desde) A.distratos[ym(cancel)] = (A.distratos[ym(cancel)] || 0) + 1;
    }
    // ativos por mês: emissão <= fim do mês < cancelamento
    if (emi) {
      let m = ym(emi) < desde ? desde : ym(emi);
      const fim = cancel ? ym(cancel) : ym(hoje);
      while (m <= ym(hoje) && (cancel ? m < fim : true)) { A.ativos[m] = (A.ativos[m] || 0) + 1; m = somaMeses(m, 1); }
    }
    let maiorAtraso = 0, temAberto = false, vencidoTit = 0;
    for (const p of t.installments || []) {
      if (p.receiptDate && Number(p.netReceivedAmount)) {
        const mr = ym(p.receiptDate);
        if (mr >= desde) { const x = A.receb[mr] || (A.receb[mr] = { interna: 0, juridico: 0 }); x[cart] += Number(p.netReceivedAmount) || 0; }
      }
      const stNome = stParc(p) || "(sem status)";
      A.status[stNome] = (A.status[stNome] || 0) + 1;
      if (cancel) continue;
      const saldo = saldoAberto(p);
      if (saldo <= 0.005) continue;
      temAberto = true;
      A.parcelasAbertas++;
      const venc = String(p.dueDate || "").slice(0, 10);
      const base = Number(p.correctedValue) || Number(p.originalValue) || saldo;
      const jurosParc = Number(p.installmentInterest != null ? p.installmentInterest : p.contractualInterest) || 0;
      const juros = Math.min(saldo, Math.max(0, jurosParc * (base > 0 ? Math.min(1, saldo / base) : 1)));
      const vp = venc && venc < hoje ? saldo : (Number(p.presentValue) > 0 ? Math.min(Number(p.presentValue), saldo) : saldo);
      const m = ym(venc) || ym(hoje);
      const x = A.meses[m] || (A.meses[m] = [0, 0, 0, 0]);
      x[0] += saldo; x[1] += vp; x[2] += juros; x[3]++;
      const pr = m <= limCP ? A.cp : A.lp;
      pr.vf += saldo; pr.vp += vp; pr.juros += juros;
      if ((venc && venc < hoje) || foldSt(stParc(p)).includes("vencid")) {
        const dias = Math.max(1, Number(p.daysLate) || diasEntre(venc, hoje));
        maiorAtraso = Math.max(maiorAtraso, dias);
        vencidoTit += saldo;
        const f = FAIXAS.find((z) => dias >= z[1] && dias <= z[2]);
        const fx = A.venc.faixas[f[0]] || (A.venc.faixas[f[0]] = { valor: 0, contratos: new Set() });
        fx.valor += saldo; fx.contratos.add(id);
      }
    }
    if (!cancel && temAberto) {
      A.contratos.ativos++;
      if (jur) A.contratos.juridico++;
      if (vencidoTit > 0) { A.venc[cart].valor += vencidoTit; A.venc[cart].contratos++; }
      if (maiorAtraso > 30) A.contratos.inad30++;
    }
  }
  return compactar(A);
}

function compactar(A) {
  Object.keys(A.meses).forEach((m) => { A.meses[m] = A.meses[m].map((v, i) => (i === 3 ? v : r2(v))); });
  ["cp", "lp"].forEach((k) => { Object.keys(A[k]).forEach((c) => { A[k][c] = r2(A[k][c]); }); });
  Object.keys(A.venc.faixas).forEach((f) => { const z = A.venc.faixas[f]; A.venc.faixas[f] = { valor: r2(z.valor), contratos: z.contratos instanceof Set ? z.contratos.size : z.contratos }; });
  ["interna", "juridico"].forEach((k) => { A.venc[k].valor = r2(A.venc[k].valor); });
  Object.keys(A.receb).forEach((m) => { A.receb[m] = { interna: r2(A.receb[m].interna), juridico: r2(A.receb[m].juridico) }; });
  return A;
}

/** Soma vários agregados (para o total geral / por empresa). */
function somar(lista) {
  const T = novoAgg();
  for (const A of lista) {
    if (!A) continue;
    Object.entries(A.meses || {}).forEach(([m, v]) => { const x = T.meses[m] || (T.meses[m] = [0, 0, 0, 0]); v.forEach((n, i) => { x[i] += n; }); });
    ["cp", "lp"].forEach((k) => Object.keys(T[k]).forEach((c) => { T[k][c] += (A[k] && A[k][c]) || 0; }));
    Object.entries((A.venc && A.venc.faixas) || {}).forEach(([f, z]) => { const x = T.venc.faixas[f] || (T.venc.faixas[f] = { valor: 0, contratos: 0 }); x.valor += z.valor; x.contratos += z.contratos; });
    ["interna", "juridico"].forEach((k) => { T.venc[k].valor += (A.venc && A.venc[k].valor) || 0; T.venc[k].contratos += (A.venc && A.venc[k].contratos) || 0; });
    Object.entries(A.receb || {}).forEach(([m, v]) => { const x = T.receb[m] || (T.receb[m] = { interna: 0, juridico: 0 }); x.interna += v.interna; x.juridico += v.juridico; });
    ["ativos", "distratos"].forEach((k) => Object.entries(A[k] || {}).forEach(([m, n]) => { T[k][m] = (T[k][m] || 0) + n; }));
    Object.keys(T.contratos).forEach((k) => { T.contratos[k] += (A.contratos && A.contratos[k]) || 0; });
    T.parcelasAbertas += A.parcelasAbertas || 0;
    Object.entries(A.status || {}).forEach(([k, n]) => { T.status[k] = (T.status[k] || 0) + n; });
  }
  return compactar(T);
}

/* 29/12/2026: batimento da repactuação (1º dia útil do mês). Valor de face de cada parcela em aberto (CT, contrato
   não cancelado), sem nome nem CPF: { "títuloId|parcela": valor }. */
const chaveParcela = (t, p) => String(t.billReceivableId) + "|" + String(p.installmentId != null ? p.installmentId
  : p.installmentNumber != null ? p.installmentNumber : String(p.dueDate || "").slice(0, 10));
function parcelasAbertas(titulos, o) {
  const docs = new Set(((o && o.docs) || ["CT"]).map((d) => d.toUpperCase()));
  const out = {};
  const vistos = new Set();
  for (const t of titulos || []) {
    if (!t || !docs.has(docCod(t)) || t.cancellationDate) continue;
    const id = String(t.billReceivableId);
    if (vistos.has(id)) continue;
    vistos.add(id);
    for (const p of t.installments || []) {
      const saldo = saldoAberto(p);
      if (saldo <= 0.005) continue;
      out[chaveParcela(t, p)] = r2(Number(p.correctedValue) || Number(p.originalValue) || saldo);
    }
  }
  return out;
}

/** antes/depois: mapas de parcelasAbertas. Só as parcelas nos dois entram na repactuação. */
function compararRepactuacao(antes, depois) {
  antes = antes || {}; depois = depois || {};
  let vAntes = 0, vDepois = 0, comparadas = 0, reajustadas = 0, totAntes = 0, totDepois = 0;
  for (const k in antes) totAntes += antes[k];
  for (const k in depois) {
    totDepois += depois[k];
    if (!(k in antes)) continue;
    comparadas++;
    vAntes += antes[k]; vDepois += depois[k];
    if (Math.abs(depois[k] - antes[k]) >= 0.01) reajustadas++;
  }
  const cresc = r2(vDepois - vAntes);
  return { antes: r2(vAntes), depois: r2(vDepois), crescimento: cresc, pct: vAntes > 0 ? Math.round((cresc / vAntes) * 1e6) / 1e4 : 0,
    comparadas, reajustadas, carteiraAntes: r2(totAntes), carteiraDepois: r2(totDepois) };
}
/** Soma resultados de compararRepactuacao (por empresa / total). */
function somarRepactuacao(lista) {
  const T = { antes: 0, depois: 0, crescimento: 0, pct: 0, comparadas: 0, reajustadas: 0, carteiraAntes: 0, carteiraDepois: 0 };
  (lista || []).forEach((x) => { if (x) Object.keys(T).forEach((k) => { if (k !== "pct") T[k] += Number(x[k]) || 0; }); });
  ["antes", "depois", "crescimento", "carteiraAntes", "carteiraDepois"].forEach((k) => { T[k] = r2(T[k]); });
  T.pct = T.antes > 0 ? Math.round((T.crescimento / T.antes) * 1e6) / 1e4 : 0;
  return T;
}

module.exports = { agregar, somar, FAIXAS, docCod, somaMeses, parcelasAbertas, compararRepactuacao, somarRepactuacao };
