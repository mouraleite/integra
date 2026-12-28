/* Boleto na cobrança automática (Central de e-mail), só para inadimplentes.
   - boletoValido: procura, entre as parcelas vencidas que já têm boleto, uma 2ª via ainda dentro dos 28 dias
     depois do vencimento do boleto (mesma regra da ficha: passou de 28 dias, o banco baixa o boleto);
   - gerarBoletoParcelaMaisAntiga: gera no Sienge (POST /overdue-receivable-bill, o mesmo do "Reprocessar" da
     ficha) o boleto da parcela vencida mais antiga, com vencimento em N dias úteis (1 a 7), e baixa o PDF.
   Credenciais do Sienge só pelas variáveis da Vercel (SIENGE_API_USER / SIENGE_API_PASSWORD). */
const { addBusinessDaysIso, todayIsoSP } = require("./br-calendar");

const SIENGE = "https://api.sienge.com.br/mouraleite/public/api/v1";
const MAX_DIAS_UTEIS = 7;
const DIAS_VALIDADE = 28;

function auth() {
  return "Basic " + Buffer.from((process.env.SIENGE_API_USER || "") + ":" + (process.env.SIENGE_API_PASSWORD || "")).toString("base64");
}

const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

// 429/503: espera (Retry-After até 15 s) e tenta de novo, 3 vezes. Erro leva status e motivo do Sienge.
async function sienge(caminho, opcoes) {
  const o = opcoes || {};
  const esperas = [2000, 5000, 10000];
  let r;
  for (let i = 0; ; i++) {
    r = await fetch(SIENGE + caminho, {
      method: o.method || "GET",
      headers: Object.assign({ Authorization: auth(), Accept: "application/json" }, o.body ? { "Content-Type": "application/json" } : {}),
      body: o.body ? JSON.stringify(o.body) : undefined
    });
    if ((r.status !== 429 && r.status !== 503) || i >= esperas.length) break;
    const ra = Number(r.headers.get("retry-after"));
    await esperar(Number.isFinite(ra) && ra > 0 ? Math.min(15000, ra * 1000) : esperas[i]);
  }
  const txt = await r.text();
  if (!r.ok) {
    let motivo = "";
    try { const j = txt ? JSON.parse(txt) : null; motivo = String((j && (j.clientMessage || j.developerMessage || j.message)) || txt || "").slice(0, 200); } catch (e) { motivo = String(txt || "").slice(0, 200); }
    const err = new Error("Sienge respondeu " + r.status + " em " + caminho.split("?")[0] + (motivo ? ": " + motivo : ""));
    err.status = r.status;
    err.motivo = motivo;
    throw err;
  }
  try { return txt ? JSON.parse(txt) : null; } catch (e) { return txt; }
}

/* Vencimento do boleto pela linha digitável (fator Febraban, posições 34-37). O fator recomeçou em 1000 em
   22/02/2025: das datas possíveis, vale a mais perto da dica (vencimento da parcela) ou de hoje. */
function vencimentoDaLinha(linha, dicaIso) {
  const n = String(linha || "").replace(/\D/g, "");
  if (n.length < 47) return null;
  const fator = parseInt(n.substring(33, 37), 10);
  if (!Number.isFinite(fator) || fator < 1000) return null;
  const base = Date.parse("1997-10-07T12:00:00Z");
  const dica = Date.parse(String(dicaIso || todayIsoSP()).slice(0, 10) + "T12:00:00Z");
  const cands = [0, 9000, 18000].map((x) => base + (fator + x) * 86400000);
  let melhor = cands[0];
  cands.forEach((c) => { if (Math.abs(c - dica) < Math.abs(melhor - dica)) melhor = c; });
  return new Date(melhor).toISOString().slice(0, 10);
}

function diasEntre(deIso, ateIso) {
  return Math.round((Date.parse(ateIso + "T12:00:00Z") - Date.parse(deIso + "T12:00:00Z")) / 86400000);
}

// Válido = o boleto ainda não passou de 28 dias do vencimento dele e a linha é compatível (até 180 dias da dica).
function linhaValida(linha, dicaIso, hojeIso) {
  const venc = vencimentoDaLinha(linha, dicaIso);
  if (!venc) return null;
  const hoje = hojeIso || todayIsoSP();
  if (Math.abs(diasEntre(dicaIso || hoje, venc)) > 180 && Math.abs(diasEntre(hoje, venc)) > 180) return null;
  return diasEntre(venc, hoje) <= DIAS_VALIDADE ? venc : null;
}

function saldoParcela(i) {
  const v = [i.balanceDue, i.currentBalance, i.balance, i.correctedValueWithoutAdditions, i.originalValue, i.value]
    .map(Number).find((x) => Number.isFinite(x));
  return v || 0;
}

// Parcelas em aberto e vencidas do título, da mais antiga para a mais nova.
async function parcelasVencidas(billId, hojeIso) {
  const j = await sienge("/accounts-receivable/receivable-bills/" + encodeURIComponent(billId) + "/installments");
  const lista = (j && (j.results || j)) || [];
  const hoje = hojeIso || todayIsoSP();
  return (Array.isArray(lista) ? lista : []).filter((i) => {
    const venc = String(i.dueDate || "").slice(0, 10);
    const aberta = i.installmentSituation == null || Number(i.installmentSituation) === 1;
    return aberta && venc && venc < hoje && saldoParcela(i) > 0.009 && i.installmentId != null;
  }).sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));
}

// 2ª via (link do PDF e linha). Sem boleto, o Sienge responde 422 (erro com status).
async function segundaVia(billId, installmentId) {
  const j = await sienge("/payment-slip-notification?billReceivableId=" + encodeURIComponent(billId) + "&installmentId=" + encodeURIComponent(installmentId));
  const item = j && Array.isArray(j.results) && j.results[0];
  if (!item) return null;
  return { url: item.urlReport || item.url || "", linha: String(item.digitableLine || item.digitableNumber || "").replace(/\D/g, "") };
}

async function baixarPdf(url) {
  if (!/^https:\/\//i.test(String(url || ""))) throw new Error("Link do boleto inválido.");
  const r = await fetch(url);
  const buf = Buffer.from(await r.arrayBuffer());
  if (!r.ok || buf.slice(0, 5).toString() !== "%PDF-") throw new Error("Não foi possível baixar o PDF do boleto.");
  if (buf.length > 8 * 1024 * 1024) throw new Error("O boleto passa de 8 MB.");
  return buf;
}

/** PDF da 2ª via de uma parcela: { buf, linha }. */
async function boletoPdf(billId, installmentId) {
  const sv = await segundaVia(billId, installmentId);
  if (!sv || !sv.url) throw new Error("O boleto desta parcela ainda não foi gerado no Sienge.");
  return { buf: await baixarPdf(sv.url), linha: sv.linha };
}

/* Boleto ainda válido entre as parcelas vencidas (no máximo 4 consultas, para não estourar o limite do Sienge).
   Devolve { buf, linha, vencimento, installmentId, gerado:false } ou null. */
async function boletoValido(billId, parcelas, hojeIso) {
  const hoje = hojeIso || todayIsoSP();
  const lista = parcelas || await parcelasVencidas(billId, hoje);
  // Primeiro as que o Sienge marca com boleto gerado; as outras só se não houver marcação nenhuma.
  const comBoleto = lista.filter((i) => i.generatedBillet === true);
  const alvo = (comBoleto.length ? comBoleto : lista).slice(0, 4);
  for (const i of alvo) {
    let sv = null;
    try { sv = await segundaVia(billId, i.installmentId); } catch (e) { if (!(e && (e.status === 422 || e.status === 404))) throw e; }
    if (!sv || !sv.url || !sv.linha) continue;
    const venc = linhaValida(sv.linha, String(i.dueDate || "").slice(0, 10), hoje);
    if (!venc) continue;
    return { buf: await baixarPdf(sv.url), linha: sv.linha, vencimento: venc, installmentId: i.installmentId, gerado: false };
  }
  return null;
}

// Empresa e conta corrente do centro de custo (disponível do CC no Sienge), como na ficha.
async function contaDoCentroCusto(costCenterId) {
  const j = await sienge("/cost-centers/" + encodeURIComponent(costCenterId) + "/available");
  const companyId = j && (j.idCompany || j.companyId);
  const bags = [];
  const push = (a) => { if (Array.isArray(a)) a.forEach((x) => bags.push(x)); };
  push(j && j.availables); push(j && j.availableCheckingAccounts); push(j && j.checkingAccounts); push(j && j.accounts);
  if (j && Array.isArray(j.results)) push(j.results);
  const contas = [];
  bags.forEach((acc) => {
    if (acc == null) return;
    const linhas = typeof acc === "object" && Array.isArray(acc.checkingAccounts || acc.availables) ? (acc.checkingAccounts || acc.availables) : [acc];
    linhas.forEach((row) => {
      if (row == null) return;
      if (typeof row !== "object") { contas.push(String(row).trim()); return; }
      const sel = row.selected;
      if (sel === false || sel === "N" || sel === "n" || sel === 0 || sel === "false") return;
      const num = String(row.accountNumber || row.number || row.account || "").trim();
      if (num) contas.push(num);
    });
  });
  const conta = contas.find(Boolean);
  if (!companyId || !conta) throw new Error("Sem empresa ou conta corrente no centro de custo " + costCenterId + " para gerar o boleto.");
  return { companyId: Number(companyId), conta };
}

/* Gera o boleto da parcela vencida mais antiga com vencimento em diasUteis dias úteis (1 a 7) e baixa o PDF.
   Multa 2% e juros 1% a.m. (padrão da ficha; o Sienge aplica os do contrato). */
async function gerarBoletoParcelaMaisAntiga(o) {
  const billId = String(o.billId || "").replace(/\D/g, "");
  const cc = String(o.costCenterId || "").replace(/\D/g, "");
  const dias = Math.round(Number(o.diasUteis));
  if (!billId) throw new Error("Título inválido para gerar o boleto.");
  if (!cc) throw new Error("Sem centro de custo para gerar o boleto.");
  if (!(dias >= 1 && dias <= MAX_DIAS_UTEIS)) throw new Error("O vencimento do boleto precisa ser de 1 a " + MAX_DIAS_UTEIS + " dias úteis.");
  const hoje = o.hojeIso || todayIsoSP();
  const parcelas = o.parcelas || await parcelasVencidas(billId, hoje);
  const p = parcelas[0];
  if (!p) throw new Error("O título não tem parcela vencida em aberto para gerar o boleto.");
  const { companyId, conta } = await contaDoCentroCusto(cc);
  const vencimento = addBusinessDaysIso(hoje, dias);
  await sienge("/overdue-receivable-bill", {
    method: "POST",
    body: {
      receivableBillId: Number(billId), companyId, checkingAccountId: conta, newDueDate: vencimento,
      interestPercentage: 1, finePercentage: 2, insurancepercentage: 0, correctAnnualInstallment: false,
      groupedInstalments: false, installments: [{ installmentId: Number(p.installmentId) }]
    }
  });
  // O registro leva alguns segundos: tenta a 2ª via até 5 vezes. O boleto já foi gerado; não gera de novo.
  let sv = null;
  let ultimo = null;
  for (let t = 0; t < 5 && !(sv && sv.url); t++) {
    await esperar(2500);
    try { sv = await segundaVia(billId, p.installmentId); } catch (e) { ultimo = e; if (!(e && (e.status === 422 || e.status === 404))) throw e; }
  }
  if (!sv || !sv.url) {
    const err = new Error("Boleto gerado no Sienge (título " + billId + "), mas a 2ª via ainda não ficou disponível." + (ultimo && ultimo.motivo ? " Sienge: " + ultimo.motivo : ""));
    err.boletoGerado = true;
    throw err;
  }
  return {
    buf: await baixarPdf(sv.url), linha: sv.linha, vencimento, installmentId: p.installmentId,
    parcelaVencimento: String(p.dueDate || "").slice(0, 10), gerado: true
  };
}

/* 22/12/2026: sinal da renegociação pago por boleto. Gera UM boleto (agrupado) das parcelas vencidas escolhidas,
   inteiras, com vencimento na data do sinal (de hoje até 30 dias). Se a 1ª parcela já tem boleto válido com esse
   mesmo vencimento (proposta gerada de novo), reaproveita em vez de gerar outro. Devolve { buf, linha, vencimento, gerado }. */
async function gerarBoletoParcelas(o) {
  const billId = String(o.billId || "").replace(/\D/g, "");
  const cc = String(o.costCenterId || "").replace(/\D/g, "");
  const ids = (Array.isArray(o.installmentIds) ? o.installmentIds : []).map((x) => String(x).replace(/\D/g, "")).filter(Boolean);
  const hoje = o.hojeIso || todayIsoSP();
  const vencimento = String(o.vencimento || "").slice(0, 10);
  if (!billId) throw new Error("Título inválido para gerar o boleto.");
  if (!cc) throw new Error("Sem centro de custo para gerar o boleto.");
  if (!ids.length || ids.length > 24) throw new Error("Escolha de 1 a 24 parcelas para o boleto do sinal.");
  if (new Set(ids).size !== ids.length) throw new Error("Parcela repetida no boleto do sinal.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(vencimento) || vencimento < hoje) throw new Error("O vencimento do boleto do sinal precisa ser de hoje em diante.");
  if (diasEntre(hoje, vencimento) > 30) throw new Error("O vencimento do boleto do sinal passa de 30 dias.");
  // As parcelas precisam estar vencidas e em aberto no Sienge (não gera boleto de parcela paga ou a vencer).
  const abertas = o.parcelas || await parcelasVencidas(billId, hoje);
  const mapa = new Map(abertas.map((i) => [String(i.installmentId), i]));
  const faltam = ids.filter((id) => !mapa.has(id));
  if (faltam.length) throw new Error("Parcela sem saldo vencido no Sienge: " + faltam.join(", ") + ". Atualize a tela da renegociação.");
  try {
    const sv0 = await segundaVia(billId, ids[0]);
    if (sv0 && sv0.url && sv0.linha && vencimentoDaLinha(sv0.linha, vencimento) === vencimento) {
      return { buf: await baixarPdf(sv0.url), linha: sv0.linha, vencimento, gerado: false };
    }
  } catch (e) { if (!(e && (e.status === 422 || e.status === 404))) throw e; }
  const { companyId, conta } = await contaDoCentroCusto(cc);
  await sienge("/overdue-receivable-bill", {
    method: "POST",
    body: {
      receivableBillId: Number(billId), companyId, checkingAccountId: conta, newDueDate: vencimento,
      interestPercentage: 1, finePercentage: 2, insurancepercentage: 0, correctAnnualInstallment: false,
      groupedInstalments: ids.length > 1, installments: ids.map((id) => ({ installmentId: Number(id) }))
    }
  });
  let sv = null;
  let ultimo = null;
  for (let t = 0; t < 5 && !(sv && sv.url); t++) {
    await esperar(o.esperaMs != null ? o.esperaMs : 2500);
    try { sv = await segundaVia(billId, ids[0]); } catch (e) { ultimo = e; if (!(e && (e.status === 422 || e.status === 404))) throw e; }
  }
  if (!sv || !sv.url) {
    const err = new Error("Boleto do sinal gerado no Sienge (título " + billId + "), mas a 2ª via ainda não ficou disponível. Tente de novo em alguns minutos: o Integra reaproveita o boleto." + (ultimo && ultimo.motivo ? " Sienge: " + ultimo.motivo : ""));
    err.boletoGerado = true;
    throw err;
  }
  return { buf: await baixarPdf(sv.url), linha: sv.linha, vencimento, gerado: true };
}

/* Regra do template: com anexarValido, tenta a 2ª via válida; sem ela e com gerar, gera a da parcela mais antiga.
   Devolve o boleto ou null (sem boleto válido e sem gerar). */
async function boletoParaEnvio(o) {
  const hoje = o.hojeIso || todayIsoSP();
  const parcelas = await parcelasVencidas(o.billId, hoje);
  // Também com "gerar": quem já tem boleto válido recebe esse (não gera outro; e se a 2ª via de um boleto recém-gerado
  // demorou e o envio falhou, a nova tentativa acha o boleto em vez de gerar de novo).
  if (o.anexarValido || o.gerar) {
    const v = await boletoValido(o.billId, parcelas, hoje);
    if (v) return v;
  }
  if (o.gerar) return gerarBoletoParcelaMaisAntiga(Object.assign({}, o, { parcelas, hojeIso: hoje }));
  return null;
}

module.exports = {
  MAX_DIAS_UTEIS, DIAS_VALIDADE,
  vencimentoDaLinha, linhaValida, parcelasVencidas, segundaVia, boletoPdf, boletoValido,
  contaDoCentroCusto, gerarBoletoParcelaMaisAntiga, gerarBoletoParcelas, boletoParaEnvio, sienge
};
