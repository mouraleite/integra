/**
 * 14/12/2026: corpo do POST /remade-installments no formato que a equipe usa à mão no Sienge (regras do Israel).
 *  - correção até o dia do reparcelamento (remadeDate = calculationDate = hoje);
 *  - o sinal (Pix) fica fora; entradas de valores diferentes viram A1, A2…; a última faixa (parcelas normais) vira PM;
 *    diluir = só PM. O Sienge não aceita a mesma condição com valores diferentes;
 *  - Price com a taxa do contrato (não muda o juros): o que muda é o valor presente de cada condição, calculado para
 *    o Sienge chegar exatamente na parcela da proposta (builtInterestRule "S");
 *  - data base = mês da compra + retroatividade do indexador, no ano do último reajuste (compra fev/2025, IGPM -1 →
 *    01/01/2025; depois do reajuste de fev/2026 → 01/01/2026);
 *  - data base dos juros = dia 1 do mês anterior ao 1º vencimento (vence 15/02/2027 → 01/01/2027).
 * Funções puras: testáveis sem Sienge.
 */
const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

function mesDelta(iso, delta) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})/);
  if (!m) return "";
  let y = Number(m[1]), mo = Number(m[2]) - 1 + Number(delta || 0);
  while (mo < 0) { mo += 12; y -= 1; }
  while (mo > 11) { mo -= 12; y += 1; }
  return y + "-" + String(mo + 1).padStart(2, "0") + "-01";
}

/** Valor presente de n parcelas de valor P pela Price com taxa mensal i (%). */
function valorPresente(P, n, taxaPct) {
  const i = (Number(taxaPct) || 0) / 100;
  if (!(n > 0)) return 0;
  if (!(i > 0)) return r2(P * n);
  return r2(P * (1 - Math.pow(1 + i, -n)) / i);
}

/** Parcela da Price a partir do valor presente (para conferir). */
function parcelaPrice(vp, n, taxaPct) {
  const i = (Number(taxaPct) || 0) / 100;
  if (!(n > 0)) return 0;
  if (!(i > 0)) return r2(vp / n);
  return r2(vp * i / (1 - Math.pow(1 + i, -n)));
}

/** Data base da correção: mês do contrato + retroatividade, no ano do último aniversário até hoje. */
function dataBase(contratoIso, retro, hoje) {
  const c = String(contratoIso || "").slice(0, 10);
  if (!/^\d{4}-\d{2}/.test(c)) return "";
  // 24/12/2026 (Israel): a correção vale a partir do MÊS de aniversário do contrato (não do dia).
  const mesC = c.slice(5, 7);
  const anoH = Number(String(hoje).slice(0, 4));
  let ano = String(hoje).slice(5, 7) >= mesC ? anoH : anoH - 1;
  if (ano < Number(c.slice(0, 4))) ano = Number(c.slice(0, 4));
  return mesDelta(ano + "-" + c.slice(5, 7) + "-01", Number(retro) || 0);
}

/**
 * corpo: reparcelamento guardado no acordo autenticado (conditions SA = sinal, A1… = faixas com totalValue = soma
 * nominal). contrato: { contractDate, indexerId, interestType, interestPercentage }; retro: retroatividade do indexador.
 * extra: { hoje, numeroAcordo, valorAtraso, qtdParcelas, codigo }.
 */
function montarRemade(corpo, contrato, retro, extra) {
  extra = extra || {};
  const hoje = extra.hoje;
  const ids = String(corpo.installments || "").split(/[,/;\s]+/).map((x) => String(x).replace(/\D/g, "")).filter(Boolean);
  const faixas = (corpo.paymentConditions || []).filter((c) => c && c.conditionTypeId !== "SA" && Number(c.installmentsNumber) > 0 && Number(c.totalValue) > 0);
  const k = contrato || {};
  const taxa = Number(k.interestPercentage) || 0;
  const base = dataBase(k.contractDate, retro, hoje);
  // 24/12/2026 (Israel): diluir → tudo PM; somar → as que somam atraso + original são A1 e as que sobram só com o
  // original são PM; deslocar → as deslocadas são A1 e as originais PM. Sem modalidade: A1, A2… e a última PM.
  const mod = String(extra.modalidade || "").toLowerCase();
  const tipoDe = (idx) => {
    if (mod === "diluir") return "PM";
    if (idx === faixas.length - 1 && faixas.length > 1) return "PM";
    if (mod === "somar" || mod === "deslocar") return faixas.length === 1 ? "A1" : "A" + (idx + 1);
    return idx === faixas.length - 1 ? "PM" : "A" + (idx + 1);
  };
  const conds = faixas.map((f, idx) => {
    const n = Number(f.installmentsNumber);
    const P = r2(Number(f.totalValue) / n);
    const c = {
      conditionTypeId: tipoDe(idx),
      totalValue: valorPresente(P, n, taxa),
      installmentsNumber: n,
      firstPayment: String(f.firstPayment).slice(0, 10),
      bearerId: 1, // portador sempre 1 (Israel)
      matchMaturities: "N", // 24/12/2026: sem vencimento na mesma data de outra parcela (intermediárias depois)
      baseDateInterest: mesDelta(f.firstPayment, -1)
    };
    if (k.indexerId != null && k.indexerId !== "") c.indexerId = Number(k.indexerId);
    if (base) c.baseDate = base;
    if (k.interestType) c.interestType = String(k.interestType);
    c.interestPercentage = taxa;
    c._parcela = P;
    return c;
  });
  const vp = r2(conds.reduce((s, c) => s + c.totalValue, 0));
  const desc = (extra.numeroAcordo ? extra.numeroAcordo + "º acordo do cliente" : "Acordo do cliente") + " (Integra)"
    + (extra.valorAtraso ? " · devia " + Number(extra.valorAtraso).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) + " em atraso" : "")
    + (extra.qtdParcelas ? " em " + extra.qtdParcelas + " parcelas" : "")
    + (extra.codigo ? " · código " + extra.codigo : "");
  return {
    billReceivableId: Number(corpo.billReceivableId),
    remadeDate: hoje,
    calculationDate: hoje,
    installments: ids.join("/"),
    builtInterestRule: "S",
    interestPresentValue: vp,
    differenceType: "J", // 17/12/2026: o Sienge só aceita A, J ou C ("R" não existe); diferença vira juros (Israel)
    operationType: "R",
    remadeType: "R",
    remadeDescription: desc.slice(0, 250),
    confirmLastReadjustmentDateChange: "N",
    paymentConditions: conds
  };
}

/** Sem os campos internos (_parcela), para enviar ao Sienge. */
function paraEnvio(corpo) {
  return Object.assign({}, corpo, { paymentConditions: corpo.paymentConditions.map((c) => { const o = Object.assign({}, c); delete o._parcela; return o; }) });
}

/** Condição PM (ou a primeira) do contrato de venda do Sienge. */
function condicaoDoContrato(contrato) {
  const pcs = (contrato && contrato.paymentConditions) || [];
  const pm = pcs.find((p) => String(p.conditionTypeId || "").toUpperCase() === "PM") || pcs.find((p) => Number(p.interestPercentage) > 0) || pcs[0] || {};
  return {
    contractDate: String((contrato && (contrato.contractDate || contrato.issueDate)) || "").slice(0, 10),
    indexerId: pm.indexerId != null ? pm.indexerId : null,
    interestType: pm.interestType || "",
    interestPercentage: Number(pm.interestPercentage) || 0
  };
}

/* 24/12/2026: datas de vencimento de cada condição (mês a mês a partir do 1º vencimento) que coincidem com parcelas em
   aberto do título que não estão sendo reparceladas. abertas: [{ id, vencimento: "AAAA-MM-DD" }]; reparceladas: ids. */
function vencimentosColidem(condicoes, abertas, reparceladas) {
  const fora = new Set((reparceladas || []).map((x) => String(x)));
  const ocupadas = new Set((abertas || []).filter((a) => a && a.vencimento && !fora.has(String(a.id))).map((a) => String(a.vencimento).slice(0, 10)));
  const out = [];
  (condicoes || []).forEach((c) => {
    const f = String(c.firstPayment || "").slice(0, 10);
    const m = f.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return;
    for (let k = 0; k < (Number(c.installmentsNumber) || 0); k++) {
      const base = mesDelta(f, k);
      const ult = new Date(Number(base.slice(0, 4)), Number(base.slice(5, 7)), 0).getDate();
      const d = base.slice(0, 8) + String(Math.min(Number(m[3]), ult)).padStart(2, "0");
      if (ocupadas.has(d) && out.indexOf(d) < 0) out.push(d);
    }
  });
  return out.sort();
}

module.exports = { vencimentosColidem, montarRemade, paraEnvio, valorPresente, parcelaPrice, dataBase, mesDelta, condicaoDoContrato };
