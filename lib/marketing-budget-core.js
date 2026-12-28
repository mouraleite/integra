/**
 * 10/12/2026: conta do Marketing › Budget para o Integra no celular, rodando no servidor (Node).
 * Port de js/marketing/marketing-budget.js e das regras de contas a pagar que ele usa (js/compras/compras-previsoes.js
 * e o ehPrevisao de compras-controle-financeiro.js). Mantenha as duas versões iguais ao mudar uma regra.
 *
 * Verba = VGV × % de marketing (marketing_budget_config).
 * Centro de custo com MARKETING no nome: todas as despesas entram. Nos demais (e sempre no comercial), só o grupo do plano; no marketing:
 * conta 2.03.05 e filhas, mais as contas do grupo 05.02 MARKETING da visão DFC (crm_plano_visoes_v2).
 * Realizado: baixas tipo 1 (pagamento) e 10 (adiantamento) na data da baixa, líquido + impostos retidos.
 * Comprometido: saldo em aberto dos títulos; previsão: saldo dos documentos de previsão (PPC, PCT, PRV…).
 * Custo por venda: realizado desde o mês da primeira venda ÷ unidades vendidas líquidas (vendas − distratos).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.MarketingBudgetCore = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SKIP_OPS = { "Reaprop. Abatimento Adiantamento - entrada": 1, Recebimento: 1 };
  const DOC_PREVISAO = { PRCOMC: 1, PRDIST: 1, PFATDIR: 1, PFINBAN: 1, PRV: 1, PRVC: 1, PRVR: 1, PCT: 1, PPC: 1, PFPCC: 1, PFPC: 1 };
  const DOC_SUBSTITUICAO = { PRV: 1, PRVR: 1, PRVC: 1 };

  const lista = (x) => (Array.isArray(x) ? x : (x ? [x] : []));
  const fold = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();
  const docCode = (s) => String(s == null ? "" : s).trim().toUpperCase();
  const firstWord = (s) => String(s || "").trim().split(/\s+/)[0] || "";
  const numOuNull = (v) => { if (v == null || v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
  const iso10 = (v) => { const s = String(v || "").slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ""; };

  /* ---- contas a pagar (compras-previsoes.js) ---- */
  function billBalance(bill) {
    if (!bill) return null;
    const raw = bill.balanceAmount != null ? bill.balanceAmount
      : (bill.outstandingBalance != null ? bill.outstandingBalance
        : (bill.currentBalance != null ? bill.currentBalance
          : (bill.remainingAmount != null ? bill.remainingAmount : null)));
    return numOuNull(raw);
  }
  function baixaBlob(bill, pay, bm) {
    return fold([
      pay && pay.operationTypeName, pay && pay.operationName, pay && pay.operationType, pay && pay.paymentTypeName,
      pay && (pay.notes || pay.note || pay.observation || pay.observations || pay.historic || pay.history || pay.description || pay.complement),
      bm && (bm.operationName || bm.operationTypeName || bm.notes || bm.observation || bm.historic),
      bill && (bill.operationTypeName || bill.dischargeType || bill.writeOffType || bill.paymentTypeName),
      bill && (bill.notes || bill.observation || bill.historic || bill.history || bill.complement)
    ].filter(Boolean).join(" "));
  }
  function isSubstituicao(bill, pay, bm, docId, docName) {
    if (!/SUBSTITU/.test(baixaBlob(bill, pay, bm))) return false;
    if (!docId && !docName) return true;
    const id = docCode(docId), token = docCode(firstWord(docId || docName));
    return !!(DOC_SUBSTITUICAO[id] || DOC_SUBSTITUICAO[token]);
  }
  function forecastFlag(bill) {
    const raw = bill && (bill.forecastDocument != null ? bill.forecastDocument : bill.documentForecast);
    if (raw == null || raw === "") return null;
    if (raw === true || raw === 1) return true;
    if (raw === false || raw === 0) return false;
    const s = String(raw).trim().toUpperCase();
    if (["S", "SIM", "Y", "YES", "TRUE", "1"].includes(s)) return true;
    if (["N", "NAO", "NÃO", "NO", "FALSE", "0"].includes(s)) return false;
    return null;
  }
  // ComprasControleApp.ehPrevisao
  function ehPrevisao(docId, docName, bill) {
    const flag = forecastFlag(bill);
    if (flag === true) return true;
    if (flag === false) return false;
    const id = docCode(docId), token = docCode(firstWord(docId || docName));
    if (DOC_PREVISAO[id] || DOC_PREVISAO[token]) return true;
    return fold(docName).indexOf("PREVIS") >= 0;
  }
  function isNotaDoc(docId, docName) {
    const id = docCode(docId), token = docCode(firstWord(docId || docName));
    if (/^NF/.test(id) || /^NF/.test(token)) return true;
    return fold(docName).indexOf("NOTA FISCAL") >= 0;
  }
  /** Notas de uma consulta deliveries-attended do pedido (ComprasPrevisoesApp.notasFromDeliveries). */
  function notasFromDeliveries(data, orderId) {
    const rows = (data && data.results) || (Array.isArray(data) ? data : []);
    const order = String(orderId || "");
    const found = [], seen = new Set();
    const push = (num, series, doc) => {
      const n = String(num == null ? "" : num).trim();
      if (!n || n === order || !/^\d+$/.test(n)) return;
      const kind = /^NF/.test(docCode(doc)) ? docCode(doc) : "NFS";
      const key = kind + "|" + n + "|" + String(series || "");
      if (seen.has(key)) return;
      seen.add(key);
      found.push({ number: n, series: String(series || "") });
    };
    const looksInvoice = (obj) => Object.keys(obj || {}).map((k) => k.toLowerCase()).some((k) => k.includes("invoice") || k.includes("series") || k.includes("nota") || k === "issuedate");
    const walk = (node, depth) => {
      if (!node || depth > 6) return;
      if (Array.isArray(node)) { node.forEach((x) => walk(x, depth + 1)); return; }
      if (typeof node !== "object") return;
      ["purchaseInvoice", "invoice", "invoiceData", "notaFiscal", "invoices", "notes"].forEach((k) => { if (node[k]) walk(node[k], depth + 1); });
      const doc = node.documentId || node.documentIdentificationId || node.documentType || "";
      const series = node.series || node.invoiceSeries || "";
      ["invoiceNumber", "purchaseInvoiceNumber", "documentNumber", "notaNumber"].forEach((k) => { if (node[k] != null && typeof node[k] !== "object") push(node[k], series, doc); });
      if (node.number != null && typeof node.number !== "object" && looksInvoice(node)) push(node.number, series, doc);
      Object.keys(node).forEach((k) => { if (node[k] && typeof node[k] === "object") walk(node[k], depth + 1); });
    };
    rows.forEach((r) => walk(r, 0));
    return found;
  }
  function numeroContratoBill(bill) {
    if (!bill) return "";
    const raw = bill.contractNumber != null ? bill.contractNumber : (bill.supplyContractNumber != null ? bill.supplyContractNumber : bill.contractId);
    return String(raw == null ? "" : raw).trim();
  }
  function mesmoContrato(a, b) {
    const sa = String(a || "").trim(), sb = String(b || "").trim();
    if (!sa || !sb) return false;
    if (sa === sb) return true;
    const ka = pedidoKey(sa);
    return !!(ka && ka === pedidoKey(sb));
  }
  /** Títulos de nota do mesmo contrato do PCT (ComprasPrevisoesApp.titulosDoContrato + filtro isNotaDoc de notasDoPct). */
  function notasDoContrato(bills, contract, selfId) {
    return (bills || []).filter((bill) => bill && String(bill.id) !== String(selfId)
      && mesmoContrato(numeroContratoBill(bill), contract)
      && !DOC_PREVISAO[docCode(bill.documentIdentificationId)]
      && isNotaDoc(bill.documentIdentificationId, bill.documentIdentificationName || bill.documentNumber));
  }
  function pedidoKey(doc) {
    const s = String(doc || "").trim();
    return /^\d{3,}$/.test(s) ? String(Number(s)) : "";
  }

  /* ---- marketing-budget.js ---- */
  /* 13/12/2026: o mesmo budget serve para o Marketing e o Comercial; muda só o grupo de contas, o nome do centro
     de custo que leva todas as despesas e o campo do % no centro de custo. */
  const TIPOS_BUDGET = {
    mkt: { id: "mkt", nome: "Marketing", grupoId: "g_05_02", grupoNome: "MARKETING", prefixos: ["2.03.05"], ccNome: "MARKETING", campoPct: "perc_mkt" },
    // 28/12/2026 (Israel): no comercial entram só as contas dos grupos, em qualquer centro. "COMERCIAL" no nome do centro não
    // vale como centro da área: é o tipo do loteamento (ex.: 14703 Mirante dos Ramos - Comercial) e trazia todo o marketing dele.
    // 17/12/2026: o comercial soma o grupo 05.04 PESSOAL (quem trabalha no plantão de vendas) e usa 1,1% sem % no centro.
    comercial: { id: "comercial", nome: "Comercial", grupoId: "g_05_01", grupoNome: "DESPESAS COMERCIAIS", prefixos: ["2.02.03"], ccNome: "", campoPct: "perc_comercial",
      grupos: [{ id: "g_05_01", nome: "DESPESAS COMERCIAIS" }, { id: "g_05_04", nome: "PESSOAL" }], pctPadrao: 1.1 }
  };
  const tipoDe = (t) => TIPOS_BUDGET[t && t.id ? t.id : t] || TIPOS_BUDGET.mkt;
  function grupoDoTipo(visoes, tipo) {
    const T = tipoDe(tipo), ids = new Set();
    const grupos = T.grupos || [{ id: T.grupoId, nome: T.grupoNome }];
    lista(visoes).forEach((v) => (v && v.groups || []).forEach((g) => {
      if (!g || !grupos.some((x) => g.id === x.id || fold(g.name).includes(x.nome))) return;
      (g.accounts || []).forEach((id) => ids.add(String(id)));
    }));
    return { prefixos: T.prefixos.slice(), ids, ccNome: T.ccNome, tipo: T.id };
  }
  function grupoMarketing(visoes) { return grupoDoTipo(visoes, "mkt"); }
  /** VGV e % de um empreendimento: o do centro de custo manda; sem ele, VGV do Sienge e (só no MKT) o % antigo. */
  function vgvEPct(cc, obraVgv, tipo, pctAntigo) {
    const T = tipoDe(tipo);
    const ex = (cc && cc.extra) || {};
    const num = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
    const vgvCc = num(cc && cc.valor_vgv), pctCc = num(ex[T.campoPct] != null ? ex[T.campoPct] : cc && cc[T.campoPct]);
    const vgv = vgvCc > 0 ? vgvCc : (Number(obraVgv) > 0 ? Number(obraVgv) : 0);
    const antigo = T.id === "mkt" ? num(pctAntigo) : null;
    const pct = pctCc != null ? pctCc : (antigo != null ? antigo : (T.pctPadrao != null ? T.pctPadrao : null));
    return { vgv, pct, fonteVgv: vgvCc > 0 ? "centro" : (Number(obraVgv) > 0 ? "obra" : "sem"), fontePct: pctCc != null ? "centro" : (antigo != null ? "antigo" : (pct != null ? "padrao" : "sem")) };
  }
  function contaNoGrupoMarketing(catId, grupo) {
    const id = String(catId || "").trim();
    if (!id) return false;
    if (grupo.ids && grupo.ids.has(id)) return true;
    const dig = id.replace(/\D/g, "");
    return grupo.prefixos.some((p) => {
      if (id === p || id.startsWith(p + ".")) return true;
      const pd = String(p).replace(/\D/g, "");
      return !!(pd && dig && (dig === pd || dig.startsWith(pd)));
    });
  }
  function gastoEntraNoBudget(r, grupo) {
    const nome = grupo && grupo.ccNome != null ? grupo.ccNome : "MARKETING"; // "" = nenhum centro entra inteiro
    return !!(nome && fold(r.ccNome).includes(nome)) || contaNoGrupoMarketing(r.catId, grupo);
  }

  function idTipoBaixa(v) {
    if (v == null || v === "") return "";
    const n = Number(v);
    return Number.isFinite(n) ? String(Math.trunc(n)) : "";
  }
  function nomeEhPagamentoOuAdiantamento(nome) {
    if (!nome) return false;
    if (/ABATIMENTO|CANCEL|SUBSTITU|ESTORNO/.test(nome)) return false;
    if (nome.indexOf("POR BENS") >= 0 || nome === "BENS" || nome.indexOf("OUTROS") >= 0) return false;
    return nome.indexOf("PAGAMENTO") === 0 || nome.indexOf("ADIANTAMENTO") === 0;
  }
  function baixaContaNaVerba(pay) {
    if (!pay || typeof pay !== "object") return false;
    const id = idTipoBaixa(pay.operationTypeId);
    if (id) return id === "1" || id === "10";
    const nome = fold(pay.operationTypeName || pay.operationName || "");
    if (nome) return nomeEhPagamentoOuAdiantamento(nome);
    return true;
  }
  function dataBaixa(pay, bm) {
    return iso10(pay && (pay.paymentDate || pay.payOffDate || pay.date)) || iso10(bm && bm.bankMovementDate);
  }
  function valorLiquidoComRetencao(pay, bill, pays) {
    const abs = (v) => Math.abs(numOuNull(v) || 0);
    const liquido = numOuNull(pay && pay.netAmount);
    const corrigido = numOuNull(pay && pay.correctedNetAmount);
    const base = liquido != null ? Math.abs(liquido) : (corrigido != null ? Math.abs(corrigido) : null);
    const impostoPag = numOuNull(pay && pay.taxAmount);
    if (base != null) {
      if (impostoPag != null) return base + Math.abs(impostoPag);
      const l = pays || [];
      if (l.some((p) => numOuNull(p && p.taxAmount) != null)) return base;
      const impostoTitulo = abs(bill && bill.taxAmount);
      const soma = l.reduce((t, p) => t + Math.abs(numOuNull(p && p.netAmount) || numOuNull(p && p.correctedNetAmount) || 0), 0);
      const meu = Math.abs(liquido != null ? liquido : (corrigido || 0));
      return base + (soma > 0.009 ? impostoTitulo * (meu / soma) : (l.length === 1 ? impostoTitulo : 0));
    }
    const bruto = numOuNull(pay && pay.grossAmount);
    if (bruto != null) {
      return Math.max(0, Math.abs(bruto) - abs(pay.discountAmount) + abs(pay.interestAmount) + abs(pay.fineAmount) + abs(pay.monetaryCorrectionAmount));
    }
    return lista(pay && pay.bankMovements).reduce((t, bm) => t + abs(bm && bm.bankMovementAmount), 0) + (impostoPag != null ? Math.abs(impostoPag) : 0);
  }
  function baixasDoTitulo(bill, pays, docId, docNome, inicio, fim) {
    const uteisDe = (p) => (lista(p && p.bankMovements).length ? lista(p.bankMovements) : [null])
      .filter((bm) => !(bm && SKIP_OPS[bm.operationName || ""]) && !isSubstituicao(bill, p, bm, docId, docNome));
    const reais = lista(pays).filter((p) => {
      if (!baixaContaNaVerba(p)) return false;
      const u = uteisDe(p);
      return u.length && u.map((bm) => dataBaixa(p, bm)).filter(Boolean).length;
    });
    let total = 0, data = "";
    const fatias = [];
    reais.forEach((p) => {
      const dia = uteisDe(p).map((bm) => dataBaixa(p, bm)).filter(Boolean).sort()[0] || "";
      const valor = valorLiquidoComRetencao(p, bill, reais);
      if (!(valor > 0.009)) return;
      total += valor;
      if (dia && (!inicio || dia >= inicio) && (!fim || dia <= fim)) {
        if (dia > data) data = dia;
        // 15/12/2026: juros, multa, correção e desconto da baixa (relatório de despesas do parceiro).
        const ab = (v) => Math.abs(numOuNull(v) || 0);
        fatias.push({ data: dia, valor, juros: ab(p.interestAmount), multa: ab(p.fineAmount), correcao: ab(p.monetaryCorrectionAmount), desconto: ab(p.discountAmount) });
      }
    });
    return { total, data, fatias };
  }
  function parcelaEncerrada(bill, saldo, pays, original) {
    if (saldo != null && Math.abs(Number(saldo) || 0) <= 0.009) return true;
    if (saldo == null && bill && bill.correctedBalanceAmount != null && bill.correctedBalanceAmount !== "") {
      const corr = Number(bill.correctedBalanceAmount);
      if (Number.isFinite(corr) && Math.abs(corr) <= 0.009) return true;
    }
    const sit = fold([bill.situation, bill.status, bill.billStatus, bill.installmentStatus, bill.paymentStatus, bill.consistencyStatus, bill.installmentSituation]
      .filter((v) => v != null && v !== "").join(" "));
    if (sit === "PG" || sit === "CA" || /\b(PG|PAGO|PAGA|LIQUIDADO|QUITADO|CANCEL)\b/.test(sit)) return true;
    const l = lista(pays);
    if (original > 0.009 && l.length) {
      const soma = l.reduce((t, p) => {
        if (!p || typeof p !== "object") return t;
        const n = numOuNull(p.netAmount), c = numOuNull(p.correctedNetAmount), g = numOuNull(p.grossAmount);
        return t + (n != null ? Math.abs(n) : (c != null ? Math.abs(c) : (g != null ? Math.abs(g) : 0)));
      }, 0);
      if (soma + 0.009 >= original) return true;
    }
    return false;
  }

  /** Une o mesmo título/parcela que veio nas buscas P (baixas) e D (vencimento). */
  function mesclarTitulos(bills) {
    const chaveBaixa = (pay) => {
      if (!pay || typeof pay !== "object") return "";
      if (pay.id != null && pay.id !== "") return "id:" + pay.id;
      if (pay.paymentId != null && pay.paymentId !== "") return "pid:" + pay.paymentId;
      const mov = lista(pay.bankMovements).map((bm) => String(bm && (bm.id || bm.bankMovementId || bm.bankMovementDate) || "")).join(",");
      return ["d", pay.paymentDate || pay.payOffDate || pay.date || "", pay.netAmount, pay.correctedNetAmount, pay.grossAmount, mov].join("|");
    };
    const unir = (a, b) => {
      const out = [], vistos = {};
      lista(a).concat(lista(b)).forEach((p) => { const k = chaveBaixa(p) || ("i:" + out.length); if (!vistos[k]) { vistos[k] = 1; out.push(p); } });
      return out;
    };
    const map = new Map();
    (bills || []).forEach((bill) => {
      if (!bill || bill.billId == null) return;
      const k = String(bill.billId) + "|" + String(bill.installmentId != null ? bill.installmentId : "");
      const prev = map.get(k);
      if (!prev) { map.set(k, bill); return; }
      const pays = unir(prev.payments, bill.payments);
      const base = pays.length >= lista(bill.payments).length ? prev : bill;
      map.set(k, Object.assign({}, base, { payments: pays }));
    });
    return [...map.values()];
  }

  /** Linhas de gasto (realizado, comprometido, previsao, previsao_vencida) dos centros de custo da obra. */
  function montarGastos(bills, ccIds, inicio, fim, hoje) {
    const ccSet = new Set((ccIds || []).map(String));
    const rows = [], vistos = {};
    (bills || []).forEach((bill) => {
      if (!bill || bill.billId == null) return;
      const docId = docCode(bill.documentIdentificationId);
      const docNome = bill.documentIdentificationName || "";
      const minhas = lista(bill.paymentsCategories).filter((c) => c && ccSet.has(String(c.costCenterId)));
      if (!minhas.length) return;
      const pays = lista(bill.payments);
      const movsDe = (p) => (lista(p && p.bankMovements).length ? lista(p.bankMovements) : [null]);
      const teveSubst = pays.some((p) => movsDe(p).some((bm) => isSubstituicao(bill, p, bm, docId, docNome)));
      const previsao = ehPrevisao(docId, docNome, bill);
      const original = Number(bill.originalAmount) || 0;
      const saldo = billBalance(bill);
      const encerrada = parcelaEncerrada(bill, saldo, pays, original);
      const baixas = baixasDoTitulo(bill, pays, docId, docNome, inicio, fim);
      const aberto = encerrada ? 0 : (saldo != null ? Math.max(0, saldo) : Math.max(0, original - baixas.total));
      const titulo = String(bill.billId);
      const parcela = bill.installmentId != null ? String(bill.installmentId) : "";
      const venc = iso10(bill.dueDate);
      const retro = !!(venc && hoje && venc < hoje);
      minhas.forEach((cat) => {
        const catId = String(cat.financialCategoryId != null ? cat.financialCategoryId : (cat.financialCategoryName || "?"));
        const rate = cat.financialCategoryRate != null ? Number(cat.financialCategoryRate) / 100 : 1;
        const fat = Number.isFinite(rate) ? rate : 1;
        const ccId = String(cat.costCenterId);
        const push = (status, valor, data, seq) => {
          if (!(valor > 0.009)) return;
          const key = [titulo, parcela, ccId, catId, status, data, seq || 0].join("|");
          if (vistos[key]) return;
          vistos[key] = 1;
          rows.push({ titulo, parcela, ccId, ccNome: cat.costCenterName || "", catId, catNome: cat.financialCategoryName || "", status, data, vencimento: venc, valor,
            docId, docNum: String(bill.documentNumber || ""), credor: String(bill.creditorName || "").trim() });
        };
        baixas.fatias.forEach((b, i) => push("realizado", b.valor * fat, b.data, i));
        if (previsao) { if (aberto > 0.009) push(retro ? "previsao_vencida" : "previsao", aberto * fat, venc); }
        else if (!teveSubst && aberto > 0.009) push("comprometido", aberto * fat, venc);
      });
    });
    return rows;
  }

  /** PPC/PCT com nota já paga saem da verba inteira (o realizado deles é a nota). cobertos: chaves já conferidas fora. */
  function chavePedido(row) {
    const code = docCode(row && row.docId);
    if (code === "PCT") return row.titulo ? "PCT:" + row.titulo : "";
    if (code !== "PPC") return "";
    const k = pedidoKey(row.docNum);
    return k ? "PPC:" + k : "";
  }
  function pedidosAbertos(rows) {
    const g = {};
    rows.forEach((r) => {
      const k = chavePedido(r);
      if (!k) return;
      g[k] = g[k] || { realizado: false };
      if (r.status === "realizado") g[k].realizado = true;
    });
    return { cobertos: Object.keys(g).filter((k) => g[k].realizado), abertos: Object.keys(g).filter((k) => !g[k].realizado) };
  }
  function tirarPedidosCobertos(rows, cobertos) {
    const c = new Set(cobertos || []);
    return c.size ? rows.filter((r) => !c.has(chavePedido(r))) : rows;
  }

  function dataGasto(r) {
    return r.status === "realizado" ? r.data : (r.vencimento || r.data);
  }
  function mesesEntre(a, b) {
    const out = [];
    let y = +a.slice(0, 4), m = +a.slice(5, 7);
    for (let g = 0; g < 240; g++) {
      const k = y + "-" + String(m).padStart(2, "0");
      out.push(k);
      if (k >= b.slice(0, 7)) break;
      m += 1; if (m > 12) { m = 1; y += 1; }
    }
    return out;
  }

  /* 10/12/2026: linhas de anos fechados guardadas em formato curto (configuracoes "marketing/budget_historico"). */
  function linhaCurta(r) {
    return [r.titulo, r.parcela, r.data, r.credor, r.docId, r.docNum, Math.round(r.valor * 100) / 100, r.catId, r.catNome, r.ccId];
  }
  function linhaDeCurta(a) {
    return { titulo: a[0], parcela: a[1], data: a[2], credor: a[3], docId: a[4], docNum: a[5], valor: Number(a[6]) || 0, catId: a[7], catNome: a[8], ccId: a[9], ccNome: "", status: "realizado", vencimento: "" };
  }
  /** Só o realizado de MKT de um ano fechado, já no formato curto. */
  function historicoDoAno(rows, grupo) {
    return rows.filter((r) => r.status === "realizado" && gastoEntraNoBudget(r, grupo)).map(linhaCurta);
  }

  /**
   * Resumo de um empreendimento desde a primeira despesa de MKT (10/12/2026).
   * rows: ano corrente (realizado, comprometido, previsão); historico: linhas curtas dos anos fechados (só realizado).
   * Devolve verba, realizado total, comprometido, a série mês a mês desde a primeira despesa e todas as contas
   * do plano financeiro, cada uma com os pagamentos (formato curto: [título, parcela, data, credor, doc, nº, valor]).
   */
  function resumo(entrada) {
    const { rows: doAno, historico, vgv, pct, grupo, fim } = entrada;
    const rows = doAno.filter((r) => gastoEntraNoBudget(r, grupo)).concat((historico || []).map(linhaDeCurta)
      // Anos já guardados com a regra antiga: sem centro que entra inteiro, vale só a conta (não precisa reler o Sienge).
      .filter((r) => !(grupo && grupo.ccNome === "") || contaNoGrupoMarketing(r.catId, grupo)));
    const soma = (f) => rows.filter(f).reduce((t, r) => t + r.valor, 0);
    const verba = (Number(vgv) || 0) * ((Number(pct) || 0) / 100);
    const realizado = soma((r) => r.status === "realizado");
    const previsto = soma((r) => r.status === "previsao" || r.status === "previsao_vencida");
    const comprometido = soma((r) => r.status === "comprometido") + previsto;
    let inicioMkt = "";
    rows.forEach((r) => { if (r.status !== "realizado") return; const m = String(r.data || "").slice(0, 7); if (/^\d{4}-\d{2}$/.test(m) && (!inicioMkt || m < inicioMkt)) inicioMkt = m; });
    const de = inicioMkt || String(entrada.inicio || fim).slice(0, 7);
    const porMes = {};
    rows.forEach((r) => {
      const m = String(dataGasto(r) || "").slice(0, 7);
      const o = porMes[m] || (porMes[m] = { realizado: 0, comprometido: 0 });
      if (r.status === "realizado") o.realizado += r.valor; else o.comprometido += r.valor;
    });
    const meses = mesesEntre(de + "-01", fim).map((ym) => ({ ym, realizado: Math.round((porMes[ym] || {}).realizado || 0), comprometido: Math.round((porMes[ym] || {}).comprometido || 0) }));
    const porCat = {};
    rows.forEach((r) => {
      const k = r.catNome || r.catId || "Sem conta";
      const c = porCat[k] || (porCat[k] = { nome: k, conta: r.catId || "", realizado: 0, comprometido: 0, pagamentos: [] });
      if (r.status === "realizado") {
        c.realizado += r.valor;
        c.pagamentos.push([r.titulo, r.parcela || "", r.data || "", r.credor || "", r.docId || "", r.docNum || "", Math.round(r.valor * 100) / 100]);
      } else c.comprometido += r.valor;
    });
    const categorias = Object.keys(porCat).map((k) => porCat[k]).map((c) => {
      c.realizado = Math.round(c.realizado); c.comprometido = Math.round(c.comprometido);
      c.pagamentos.sort((a, b) => String(b[2]).localeCompare(String(a[2])));
      return c;
    }).filter((c) => c.realizado || c.comprometido).sort((a, b) => b.realizado - a.realizado || b.comprometido - a.comprometido);
    // 10/12/2026: previsões pendentes de pagamento (para a aba Previsões do celular). PPC e PCT que sobram aqui são
    // os que ainda não viraram título de nota (os que viraram já saíram em tirarPedidosCobertos).
    // Formato curto: [título, parcela, vencimento, credor, doc, nº, valor, plano, vencida 0/1].
    const pendentes = rows.filter((r) => r.status === "previsao" || r.status === "previsao_vencida")
      .map((r) => [r.titulo, r.parcela || "", r.vencimento || r.data || "", r.credor || "", r.docId || "", r.docNum || "", Math.round(r.valor * 100) / 100, r.catNome || r.catId || "Sem conta", r.status === "previsao_vencida" ? 1 : 0])
      .sort((a, b) => String(a[2]).localeCompare(String(b[2])));
    return {
      pendentes,
      verba: Math.round(verba), realizado: Math.round(realizado), comprometido: Math.round(comprometido), previsto: Math.round(previsto),
      saldo: Math.round(verba - realizado - comprometido),
      consumoPct: verba > 0 ? Math.round(((realizado + comprometido) / verba) * 1000) / 10 : null,
      inicioMkt, meses, categorias
    };
  }

  function slimVenda(c) {
    const units = c.salesContractUnits || c.units || [];
    const sit = String(c.situation == null ? "" : c.situation);
    return {
      id: String(c.id), enterpriseId: c.enterpriseId != null ? String(c.enterpriseId) : "",
      data: iso10(c.issueDate || c.contractDate), dataCancel: iso10(c.cancellationDate),
      unidades: units.length || 1, valor: Number(c.totalSellingValue || c.value || 0) || 0,
      situacao: sit === "3" || /cancel/i.test(sit) ? "Cancelado" : (sit === "4" ? "Quitado" : "Emitido")
    };
  }


  /* 13/12/2026: vendas e distratos de cada empreendimento desde o início do marketing (linhas mensais do
     comercial_batimento: {id:"AAAA-MM", vendas[], distratos[]}), para o custo por venda líquida no app. Só conta. */
  const empDoContrato = (c) => {
    const u = (c && (c.salesContractUnits || c.units) || [])[0] || {};
    return String((c && (c.enterpriseId || c.costCenterId)) || u.enterpriseId || u.costCenterId || "");
  };
  function vendasLiquidas(linhas, emps) {
    const out = {}, dono = new Map();
    (emps || []).forEach((e) => {
      out[e.id] = { vendas: 0, distratos: 0, desde: e.inicioMkt || "" };
      [e.id].concat(e.ccs || []).forEach((cc) => { if (!dono.has(String(cc))) dono.set(String(cc), e); });
    });
    const vistos = new Set();
    (linhas || []).forEach((l) => {
      const mes = String((l && l.id) || "").slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(mes)) return;
      [["vendas", l.vendas], ["distratos", l.distratos]].forEach(([k, lista]) => (lista || []).forEach((c) => {
        const e = dono.get(empDoContrato(c));
        if (!e || (e.inicioMkt && mes < String(e.inicioMkt).slice(0, 7))) return;
        const chave = k + ":" + (c.id != null ? c.id : mes + JSON.stringify(c.number));
        if (vistos.has(chave)) return;
        vistos.add(chave);
        out[e.id][k]++;
      }));
    });
    return out;
  }

  return {
    TIPOS_BUDGET, grupoDoTipo, vgvEPct, billBalance, isSubstituicao, ehPrevisao, isNotaDoc, notasFromDeliveries, numeroContratoBill, mesmoContrato, notasDoContrato, grupoMarketing, contaNoGrupoMarketing, gastoEntraNoBudget, baixaContaNaVerba,
    valorLiquidoComRetencao, baixasDoTitulo, mesclarTitulos, montarGastos, pedidosAbertos, tirarPedidosCobertos, chavePedido, resumo, slimVenda, mesesEntre, historicoDoAno, linhaDeCurta, vendasLiquidas
  };
});
