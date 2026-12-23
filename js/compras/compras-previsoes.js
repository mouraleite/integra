/**
 * Compras · Follow-up de previsões (padrão Fila de Cobrança)
 * + Configurações: mínimo de dias para lançar o documento a pagar.
 */
const COMPRAS_PRAZO_LS = "crm_compras_prazo_lancamento_v1";
const COMPRAS_PRAZO_DEFAULT = { 0: 9, 1: 8, 2: 8, 3: 8, 4: 8, 5: 10, 6: 10, semDe: 1, semAte: 7 };

function parseComprasPrazo(raw) {
  let obj = raw;
  if (typeof raw === "string") {
    try { obj = JSON.parse(raw || "{}") || {}; } catch (e) { obj = {}; }
  }
  if (!obj || typeof obj !== "object") obj = {};
  const days = {};
  for (let i = 0; i <= 6; i++) {
    const n = Number(obj[i] != null ? obj[i] : COMPRAS_PRAZO_DEFAULT[i]);
    days[i] = Number.isFinite(n) && n >= 0 ? Math.round(n) : COMPRAS_PRAZO_DEFAULT[i];
  }
  const clampDia = (v, fb) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fb;
    return Math.max(0, Math.min(31, Math.round(n)));
  };
  days.semDe = clampDia(obj.semDe != null ? obj.semDe : COMPRAS_PRAZO_DEFAULT.semDe, COMPRAS_PRAZO_DEFAULT.semDe);
  days.semAte = clampDia(obj.semAte != null ? obj.semAte : COMPRAS_PRAZO_DEFAULT.semAte, COMPRAS_PRAZO_DEFAULT.semAte);
  days.updatedAt = Number(obj.updatedAt || 0);
  return days;
}

window.mergeComprasPrazoLancamento = function (localStr, cloudStr) {
  const local = parseComprasPrazo(localStr);
  const cloud = parseComprasPrazo(cloudStr);
  const picked = Number(local.updatedAt || 0) >= Number(cloud.updatedAt || 0) ? local : cloud;
  return JSON.stringify(picked);
};

const ComprasPrevisoesApp = {
  SKIP_OPS: {
    "Reaprop. Abatimento Adiantamento - entrada": 1,
    Recebimento: 1
  },
  SKIP_ACCOUNTS: { PAR: 1, "PAR-3": 1 },
  SKIP_TITULO_PARCELA: {
    "76367-3": 1, "76367-4": 1, "76367-5": 1, "76367-6": 1,
    "76366-3": 1, "76366-4": 1, "76366-5": 1, "76366-6": 1,
    "76364-3": 1, "76364-4": 1, "76364-5": 1, "76364-6": 1,
    "76363-3": 1, "76363-4": 1, "76363-5": 1, "76363-6": 1,
    "76074-3": 1, "76074-4": 1, "76074-5": 1, "76074-6": 1
  },
  DOC_PREVISAO: {
    PRCOMC: 1, PRDIST: 1, PFATDIR: 1, PFINBAN: 1,
    PRV: 1, PRVC: 1, PRVR: 1, PCT: 1, PPC: 1, PFPCC: 1, PFPC: 1
  },
  DOC_SUBSTITUICAO: { PRV: 1, PRVR: 1, PRVC: 1 },
  DOC_NAO_PREVISAO: {
    NF: 1, NFE: 1, NFS: 1, NFSE: 1, NFF: 1,
    REP: 1, REPF: 1, REPASSE: 1,
    DIST: 1, DISTR: 1,
    DEV: 1, DEVO: 1
  },
  WEEKDAYS: [
    { id: 0, label: "Domingo", short: "Dom", weekend: true },
    { id: 6, label: "Sábado", short: "Sáb", weekend: true },
    { id: 1, label: "Segunda-feira", short: "Seg" },
    { id: 2, label: "Terça-feira", short: "Ter" },
    { id: 3, label: "Quarta-feira", short: "Qua" },
    { id: 4, label: "Quinta-feira", short: "Qui" },
    { id: 5, label: "Sexta-feira", short: "Sex" }
  ],
  GROUPS: {
    VENCIDOS: "vencidos",
    PRAZO: "prazo",
    AVENCER: "avencer",
    SUBSTITUIDOS: "substituidos",
    PAGOS: "pagos"
  },

  state: {
    inited: false,
    configInited: false,
    loading: false,
    consulted: false,
    error: "",
    startDate: "",
    endDate: "",
    updatedAt: "",
    companies: [],
    companyIds: [],
    creditorIds: [],
    deptIds: [],
    ccIds: [],
    openEmp: false,
    openCred: false,
    openDept: false,
    openCc: false,
    qEmp: "",
    qCred: "",
    qDept: "",
    qCc: "",
    qTitulo: "",
    qCredor: "",
    status: "aberto",
    allRows: [],
    shown: [],
    billsByTitulo: {},
    pedidosByTitulo: {},
    notaByPedido: {},
    notaByContrato: {},
    baixasByTitulo: {},
    anexosByTitulo: {},
    notasByPedido: {},
    parcelasCache: {},
    openTitulo: "",
    parcelas: [],
    parcelasLoading: false,
    parcelasError: "",
    prazoDraft: null
  },

  esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },

  fold(s) {
    return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();
  },

  isoToday() {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  },

  isoDate(v) {
    const s = String(v == null ? "" : v).trim().slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "";
  },

  addDaysIso(iso, days) {
    const s = this.isoDate(iso);
    if (!s) return "";
    const d = new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
    d.setDate(d.getDate() + Number(days || 0));
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  },

  weekdayOf(iso) {
    const s = this.isoDate(iso) || this.isoToday();
    return new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10))).getDay();
  },

  loadPrazo() {
    try { return parseComprasPrazo(localStorage.getItem(COMPRAS_PRAZO_LS) || "{}"); }
    catch (e) { return parseComprasPrazo({}); }
  },

  savePrazo(days) {
    const next = parseComprasPrazo(days);
    next.updatedAt = Date.now();
    try { localStorage.setItem(COMPRAS_PRAZO_LS, JSON.stringify(next)); } catch (e) {}
    if (typeof window.forceUploadLocalConfig === "function") {
      window.forceUploadLocalConfig(true).catch(function () {});
    }
    return next;
  },

  minDaysToday() {
    const prazo = this.loadPrazo();
    return Number(prazo[this.weekdayOf(this.isoToday())] || 0);
  },

  minLaunchDue() {
    return this.ajustarVencimentoLancavel(this.addDaysIso(this.isoToday(), this.minDaysToday()));
  },

  janelaSemLancamento() {
    const prazo = this.loadPrazo();
    const de = Number(prazo.semDe) || 0;
    const ate = Number(prazo.semAte) || 0;
    if (!(de >= 1 && ate >= de && ate <= 31)) return null;
    return { de: de, ate: ate };
  },

  ajustarVencimentoLancavel(iso) {
    const s = this.isoDate(iso);
    const janela = this.janelaSemLancamento();
    if (!s || !janela) return s;
    const day = Number(s.slice(8, 10));
    if (day < janela.de || day > janela.ate) return s;
    const y = Number(s.slice(0, 4));
    const m = Number(s.slice(5, 7));
    const proximo = janela.ate + 1;
    const ultimo = new Date(y, m, 0).getDate();
    if (proximo <= ultimo) {
      return y + "-" + String(m).padStart(2, "0") + "-" + String(proximo).padStart(2, "0");
    }
    const ny = m === 12 ? y + 1 : y;
    const nm = m === 12 ? 1 : m + 1;
    return ny + "-" + String(nm).padStart(2, "0") + "-01";
  },

  prazoHintHtml() {
    const minDays = this.minDaysToday();
    const bruto = this.addDaysIso(this.isoToday(), minDays);
    const minDue = this.ajustarVencimentoLancavel(bruto);
    const janela = this.janelaSemLancamento();
    const data = this.esc(this.fmtDate(minDue));
    const trava = janela
      ? " De <strong>" + String(janela.de).padStart(2, "0") + " a " + String(janela.ate).padStart(2, "0") + "</strong> de cada mês não se gera pagamento."
      : "";
    const pulou = janela && minDue && bruto && minDue !== bruto
      ? " O mínimo de <strong>" + minDays + " dias</strong> cairia em " + this.esc(this.fmtDate(bruto)) + ", dentro dessa trava, então o primeiro vencimento possível é <strong>" + data + "</strong>."
      : " O primeiro vencimento possível é <strong>" + data + "</strong> (mínimo de <strong>" + minDays + " dias</strong>).";
    return "Lançando a nota hoje," + pulou + trava + " Títulos abaixo desse prazo ficam em <strong>Prazo insuficiente para lançar</strong>.";
  },

  paymentDateOf(bill, pay, bm) {
    return this.isoDate(bm && bm.bankMovementDate)
      || this.isoDate(pay && (pay.paymentDate || pay.date || pay.payOffDate || pay.bankMovementDate));
  },

  billBalance(bill) {
    if (!bill) return null;
    const raw = bill.balanceAmount != null ? bill.balanceAmount
      : (bill.outstandingBalance != null ? bill.outstandingBalance
        : (bill.currentBalance != null ? bill.currentBalance
          : (bill.remainingAmount != null ? bill.remainingAmount : null)));
    if (raw == null || raw === "") return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  },

  billSituation(bill, pay) {
    return this.fold(
      (bill && (bill.situation || bill.status || bill.billStatus || bill.installmentStatus || bill.paymentStatus))
      || (pay && (pay.situation || pay.status))
      || ""
    );
  },

  baixaBlob(bill, pay, bm) {
    const parts = [
      pay && pay.operationTypeName,
      pay && pay.operationName,
      pay && pay.operationType,
      pay && pay.paymentTypeName,
      pay && (pay.notes || pay.note || pay.observation || pay.observations || pay.historic || pay.history || pay.description || pay.complement),
      bm && (bm.operationName || bm.operationTypeName || bm.notes || bm.observation || bm.historic),
      bill && (bill.operationTypeName || bill.dischargeType || bill.writeOffType || bill.paymentTypeName),
      bill && (bill.notes || bill.observation || bill.historic || bill.history || bill.complement)
    ];
    return this.fold(parts.filter(Boolean).join(" "));
  },

  isDocSubstituivel(docId, docName) {
    const id = this.docCode(docId);
    const token = this.docCode(this.firstWord(docId || docName));
    return !!(this.DOC_SUBSTITUICAO[id] || this.DOC_SUBSTITUICAO[token]);
  },

  isSubstituicao(bill, pay, bm, docId, docName) {
    if (!/SUBSTITU/.test(this.baixaBlob(bill, pay, bm))) return false;
    if (!docId && !docName) return true;
    return this.isDocSubstituivel(docId, docName);
  },

  tituloSubstituto(bill, pay, bm) {
    const raw = [
      pay && (pay.relatedBillId || pay.substituteBillId || pay.replacedByBillId || pay.destinationBillId),
      pay && (pay.notes || pay.note || pay.observation || pay.observations || pay.historic || pay.history || pay.description || pay.complement),
      bm && (bm.notes || bm.observation || bm.historic),
      bill && (bill.notes || bill.observation || bill.historic || bill.complement)
    ].filter(Boolean).join(" ");
    const m = String(raw).match(/SUBSTITU[^\d]{0,24}(\d{3,})/i);
    if (m) return m[1];
    const n = Number(pay && (pay.relatedBillId || pay.substituteBillId || pay.replacedByBillId || pay.destinationBillId));
    return Number.isFinite(n) && n > 0 ? String(n) : "";
  },

  isSituacaoAberta(bill, pay) {
    const sit = this.billSituation(bill, pay);
    return sit === "NP" || /\b(NP|NAO PAGO|NAO PAGA|EM ABERTO|OPEN|PENDING|UNPAID)\b/.test(sit);
  },

  isPago(bill, pay, bm, docId, docName) {
    if (this.isSubstituicao(bill, pay, bm, docId, docName)) return false;
    if (this.isSituacaoAberta(bill, pay)) return false;
    if (this.paymentDateOf(bill, pay, bm)) return true;
    const sit = this.billSituation(bill, pay);
    if (sit === "PG" || /\b(PG|PAGO|PAGA|LIQUIDADO|QUITADO|PAID|SETTLED)\b/.test(sit)) return true;
    const tipo = this.fold((pay && (pay.operationTypeName || pay.operationName)) || (bm && bm.operationName) || "");
    if (tipo && /BAIXA|LIQUID|QUITAC/.test(tipo) && !/ESTORNO|CANCEL|SUBSTITU/.test(tipo)) return true;
    return false;
  },

  defaultRange() {
    const d = new Date();
    const start = new Date(d.getFullYear(), d.getMonth(), 1);
    const end = new Date(d.getFullYear(), d.getMonth() + 1, 0);
    const iso = (x) => x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0");
    return { startDate: iso(start), endDate: iso(end) };
  },

  fmtDate(raw) {
    const s = String(raw || "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4);
    return s || "—";
  },

  money(n) {
    return (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  },

  companyName(id) {
    const c = (this.state.companies || []).find((x) => String(x.id) === String(id));
    return c ? String(c.name || c.tradeName || "").toUpperCase() : "";
  },

  listOrNull(x) {
    if (x == null) return [null];
    if (Array.isArray(x)) return x.length ? x : [null];
    return [x];
  },

  firstWord(s) {
    return String(s || "").trim().split(/\s+/)[0] || "";
  },

  docCode(s) {
    return String(s == null ? "" : s).trim().toUpperCase();
  },

  forecastFlag(bill) {
    const raw = bill && (bill.forecastDocument != null ? bill.forecastDocument : bill.documentForecast);
    if (raw == null || raw === "") return null;
    if (raw === true || raw === 1) return true;
    if (raw === false || raw === 0) return false;
    const s = String(raw).trim().toUpperCase();
    if (s === "S" || s === "SIM" || s === "Y" || s === "YES" || s === "TRUE" || s === "1") return true;
    if (s === "N" || s === "NAO" || s === "NÃO" || s === "NO" || s === "FALSE" || s === "0") return false;
    return null;
  },

  ccDeptHint(ccNome) {
    const parts = String(ccNome || "").split(/\s+-\s+/).map((x) => x.trim()).filter(Boolean);
    return parts.length >= 2 ? parts[parts.length - 1] : "";
  },

  isDocPrevisao(docId, docName, bill) {
    const flag = this.forecastFlag(bill);
    if (flag === true) return true;
    const id = this.docCode(docId);
    const nome = this.fold(docName);
    const token = this.docCode(this.firstWord(docId || docName));
    if (this.DOC_PREVISAO[id] || this.DOC_PREVISAO[token]) return true;
    if (nome.indexOf("PREVISAO") >= 0 || nome.indexOf("PREVIS") >= 0) return true;
    if (flag === false) return false;
    if (this.DOC_NAO_PREVISAO[id] || this.DOC_NAO_PREVISAO[token]) return false;
    return !!id;
  },

  isNotaDoc(docId, docName, bill) {
    const id = this.docCode(docId);
    const token = this.docCode(this.firstWord(docId || docName));
    if (/^NF/.test(id) || /^NF/.test(token)) return true;
    const nome = this.fold(docName);
    if (nome.indexOf("NOTA FISCAL") >= 0) return true;
    if (bill && this.forecastFlag(bill) === false && this.DOC_NAO_PREVISAO[id] && /^NF/.test(id)) return true;
    return false;
  },

  indexBills(payload) {
    const bills = (payload && payload.data) || (Array.isArray(payload) ? payload : []);
    const map = {};
    (bills || []).forEach((bill) => {
      if (!bill || bill.billId == null) return;
      const id = String(bill.billId);
      if (!map[id]) map[id] = [];
      map[id].push(bill);
    });
    this.state.billsByTitulo = map;
  },

  pedidoKey(doc) {
    const s = String(doc || "").trim();
    if (!/^\d{3,}$/.test(s)) return "";
    return String(Number(s));
  },

  indexPedidos() {
    const byTitle = {};
    const add = (titulo, doc) => {
      const key = this.pedidoKey(doc);
      if (!key) return;
      const id = String(titulo || "");
      if (!id) return;
      if (!byTitle[id]) byTitle[id] = {};
      byTitle[id][key] = 1;
    };
    Object.keys(this.state.billsByTitulo || {}).forEach((titulo) => {
      (this.state.billsByTitulo[titulo] || []).forEach((bill) => add(titulo, bill && bill.documentNumber));
    });
    (this.state.allRows || []).forEach((row) => add(row.titulo, row.documento));
    this.state.pedidosByTitulo = byTitle;
  },

  titleHasNota(titulo) {
    const id = String(titulo);
    const onBill = (this.state.billsByTitulo[id] || []).some((b) =>
      this.isNotaDoc(b.documentIdentificationId, b.documentIdentificationName, b)
    );
    if (onBill) return true;
    if (this.state.notaByContrato && this.state.notaByContrato[id]) return true;
    const pedidos = this.state.pedidosByTitulo[id] || {};
    return Object.keys(pedidos).some((pedido) => this.state.notaByPedido[pedido] === true);
  },

  notasFromDeliveries(data, orderId) {
    const rows = (data && data.results) || (Array.isArray(data) ? data : []);
    const order = String(orderId || "");
    const found = [];
    const seen = new Set();
    const push = (num, series, doc) => {
      const n = String(num == null ? "" : num).trim();
      if (!n || n === order || !/^\d+$/.test(n)) return;
      const kindRaw = this.docCode(doc);
      const kind = /^NF/.test(kindRaw) ? kindRaw : "NFS";
      const key = kind + "|" + n + "|" + String(series || "");
      if (seen.has(key)) return;
      seen.add(key);
      found.push({ number: n, series: String(series || ""), label: kind + " " + n });
    };
    const looksInvoice = (obj) => {
      const keys = Object.keys(obj || {}).map((k) => k.toLowerCase());
      return keys.some((k) => k.includes("invoice") || k.includes("series") || k.includes("nota") || k === "issuedate");
    };
    const walk = (node, depth) => {
      if (!node || depth > 6) return;
      if (Array.isArray(node)) {
        node.forEach((item) => walk(item, depth + 1));
        return;
      }
      if (typeof node !== "object") return;
      ["purchaseInvoice", "invoice", "invoiceData", "notaFiscal", "invoices", "notes"].forEach((key) => {
        if (node[key]) walk(node[key], depth + 1);
      });
      const doc = node.documentId || node.documentIdentificationId || node.documentType || "";
      const series = node.series || node.invoiceSeries || "";
      ["invoiceNumber", "purchaseInvoiceNumber", "documentNumber", "notaNumber"].forEach((key) => {
        if (node[key] != null && typeof node[key] !== "object") push(node[key], series, doc);
      });
      if (node.number != null && typeof node.number !== "object" && looksInvoice(node)) {
        push(node.number, series, doc);
      }
      Object.keys(node).forEach((key) => {
        if (node[key] && typeof node[key] === "object") walk(node[key], depth + 1);
      });
    };
    rows.forEach((row) => walk(row, 0));
    return found;
  },

  samePedido(parcela, pedido) {
    return this.pedidoKey(parcela && parcela.documento) === String(pedido || "");
  },

  parcelaRecebeNota(parcela, pedido) {
    if (!parcela) return false;
    if (this.samePedido(parcela, pedido)) return false;
    if (!parcela.pago || parcela.substituido) return false;
    if (this.pedidoKey(parcela.documento)) return false;
    if (this.isNotaDoc(parcela.docId, parcela.docNome, null)) return false;
    return true;
  },

  async notasFromInvoiceSequentials(rows) {
    const ids = [];
    (rows || []).forEach((row) => {
      const id = row && row.sequentialNumber;
      if (id == null || id === "") return;
      const key = String(id);
      if (ids.indexOf(key) < 0) ids.push(key);
    });
    const notas = [];
    const seen = new Set();
    for (const seq of ids) {
      const delivery = (rows || []).find((row) => String(row.sequentialNumber) === seq);
      const inv = await window.siengeFetchWithRetry("/purchase-invoices/" + encodeURIComponent(seq), 1);
      const number = String(inv && inv.number || "").trim();
      if (!number) continue;
      const doc = this.docCode(inv && inv.documentId) || "NFS";
      const series = String(inv && inv.series || "").trim();
      const key = doc + "|" + number + "|" + series;
      if (seen.has(key)) continue;
      seen.add(key);
      const billId = inv && inv.billId != null && inv.billId !== "" ? String(inv.billId) : "";
      let attachments = [];
      if (billId) {
        try { attachments = await this.anexosDoTitulo(billId); } catch (e) { attachments = []; }
      }
      notas.push({
        number,
        series,
        label: doc + " " + number,
        billId,
        attachments,
        issueDate: inv && inv.issueDate ? String(inv.issueDate).slice(0, 10) : "",
        deliveryDate: delivery && delivery.deliveryDate ? String(delivery.deliveryDate).slice(0, 10) : ""
      });
    }
    return notas;
  },

  async anexosDoTitulo(billId) {
    const data = await window.siengeFetchWithRetry("/bills/" + encodeURIComponent(billId) + "/attachments", 1);
    return ((data && data.results) || []).map((a) => ({
      id: a.attachmentid != null ? a.attachmentid : a.attachmentId,
      name: String(a.name || "anexo.pdf"),
      description: String(a.description || "PDF").trim() || "PDF"
    })).filter((a) => a.id != null && a.id !== "");
  },

  notasDaParcela(parcela, pedido, notas) {
    if (!parcela || this.samePedido(parcela, pedido)) return [];
    const list = notas || [];
    const doc = String(parcela.documento || "").trim();
    if (doc) {
      const byNum = list.filter((n) => String(n.number) === doc);
      if (byNum.length) return byNum;
    }
    if (!this.parcelaRecebeNota(parcela, pedido) || !parcela.vencimento) return [];
    const due = String(parcela.vencimento).slice(0, 10);
    return list.filter((n) => n.deliveryDate && n.deliveryDate === due);
  },

  daySpan(fromIso, toIso) {
    const a = String(fromIso || "").slice(0, 10);
    const b = String(toIso || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(a) || !/^\d{4}-\d{2}-\d{2}$/.test(b)) return null;
    const ms = Date.parse(b + "T00:00:00") - Date.parse(a + "T00:00:00");
    if (!Number.isFinite(ms)) return null;
    return Math.round(ms / 86400000);
  },

  pmpInfo(parcelas) {
    const parts = [];
    (parcelas || []).forEach((p) => {
      if (!p.pago || p.substituido || !p.dataPagamento) return;
      const nota = (p.notas || []).find((n) => n && n.issueDate);
      if (!nota) return;
      const days = this.daySpan(nota.issueDate, p.dataPagamento);
      if (days == null) return;
      parts.push({
        label: nota.label || ("NFS " + nota.number),
        days,
        issue: nota.issueDate,
        paid: p.dataPagamento
      });
    });
    if (!parts.length) return null;
    const avg = Math.round(parts.reduce((sum, part) => sum + part.days, 0) / parts.length);
    return { days: avg, parts };
  },

  pmpHtml(parcelas) {
    const info = this.pmpInfo(parcelas);
    if (!info) return "";
    const label = info.days === 1 ? "1 dia" : info.days + " dias";
    const title = info.parts.map((part) =>
      part.label + ": " + part.days + " dias (emissão " + this.fmtDate(part.issue) + ", pago " + this.fmtDate(part.paid) + ")"
    ).join(". ");
    return `<div class="cprev-pmp" title="${this.esc(title)}"><span>PMP</span><strong>${this.esc(label)}</strong></div>`;
  },

  docCellHtml(p) {
    if (this.pedidoKey(p.documento) && !this.isNotaDoc(p.docId, p.docNome, null)) {
      return this.esc(p.docId || "—");
    }
    const nota = (p.notas || [])[0];
    const virou = this.isNotaDoc(p.docId, p.docNome, null) || !!nota;
    if (!virou) return this.esc(p.docId || "—");
    const code = (nota && nota.docCode) || this.docCode(p.docId) || this.docCode(String((nota && nota.label) || "").split(" ")[0]) || "NFS";
    return `<span class="cprev-tag cprev-tag-nota cprev-doc-nota">${this.esc(code)}</span>`;
  },

  anexoPackHtml(n) {
    const bill = n.billId
      ? `<span class="cprev-anexo-bill">Tít. <strong>${this.esc(n.billId)}</strong></span>`
      : "";
    const files = (n.attachments || []).map((a) => {
      const label = a.description || "PDF";
      return `<button type="button" class="cprev-pdf-btn" title="Baixar ${this.esc(a.name)}" onclick="event.stopPropagation(); ComprasPrevisoesApp.baixarAnexoTitulo('${this.esc(n.billId)}','${this.esc(a.id)}')"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.2v7.1M5.2 7.1 8 9.9l2.8-2.8M3.2 12.2h9.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>${this.esc(label)}</button>`;
    }).join("");
    if (!bill && !files) return `<span class="cprev-anexo-vazio">—</span>`;
    return `<div class="cprev-anexos">${bill}<span class="cprev-anexo-list">${files}</span></div>`;
  },

  anexosCellHtml(p) {
    const packs = [];
    if (p.notas && p.notas.length) packs.push(p.notas.map((n) => this.anexoPackHtml(n)).join(""));
    if (p.anexoSubstituto) packs.push(this.anexoPackHtml(p.anexoSubstituto));
    if (packs.length) return packs.join("");
    if (p.notasLoading || p.anexosSubstitutoLoading) return `<span class="cprev-anexo-vazio">Buscando…</span>`;
    const erro = p.anexosSubstitutoErro || p.notasErro;
    if (erro) return `<span class="cprev-anexo-erro" title="${this.esc(erro)}">Sem anexo</span>`;
    return `<span class="cprev-anexo-vazio">—</span>`;
  },

  async baixarAnexoTitulo(billId, attachmentId, name) {
    let fileName = name ? String(name) : ("titulo-" + billId + ".pdf");
    const remember = (n) => {
      if (!n || String(n.billId) !== String(billId)) return;
      (n.attachments || []).forEach((a) => {
        if (String(a.id) === String(attachmentId) && a.name) fileName = a.name;
      });
    };
    Object.keys(this.state.notasByPedido || {}).forEach((pedido) => {
      const notas = (this.state.notasByPedido[pedido] && this.state.notasByPedido[pedido].notas) || [];
      notas.forEach(remember);
    });
    (this.state.parcelas || []).forEach((p) => remember(p && p.anexoSubstituto));
    Object.keys(this.state.parcelasCache || {}).forEach((key) => {
      (this.state.parcelasCache[key] || []).forEach((p) => remember(p && p.anexoSubstituto));
    });
    const base = (window.SIENGE_CONFIG && window.SIENGE_CONFIG.baseUrl) || "/api/sienge-proxy";
    const path = "/bills/" + encodeURIComponent(billId) + "/attachments/" + encodeURIComponent(attachmentId);
    const headers = {};
    if (typeof getBasicAuthHeader === "function") headers.Authorization = getBasicAuthHeader();
    try {
      const res = await fetch(base + path, { headers });
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      const type = String(res.headers.get("content-type") || blob.type || "");
      if (/json|text\/html/i.test(type)) throw new Error("resposta");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (e) {
      alert("Não foi possível baixar o PDF deste título.");
    }
  },

  applyNotasDoPedido(titulo, pedido) {
    const pack = this.state.notasByPedido[String(pedido)] || { notas: [], error: "" };
    const stamp = (p) => {
      if (this.samePedido(p, pedido)) {
        return Object.assign({}, p, { notasLoading: false, notas: [], notasErro: "" });
      }
      const notas = this.notasDaParcela(p, pedido, pack.notas || []);
      if (!notas.length) {
        return Object.assign({}, p, {
          notasLoading: false,
          notasErro: this.parcelaRecebeNota(p, pedido) ? (pack.error || "") : ""
        });
      }
      return Object.assign({}, p, {
        notasLoading: false,
        notas,
        notasErro: "",
        virouNota: true
      });
    };
    const id = String(titulo || "");
    if (this.state.openTitulo === id) this.state.parcelas = (this.state.parcelas || []).map(stamp);
    if (this.state.parcelasCache[id]) this.state.parcelasCache[id] = this.state.parcelasCache[id].map(stamp);
    this.relerFormasComNota(id);
  },

  docNumButton(r) {
    const doc = r && r.documento ? String(r.documento) : "";
    if (!doc) return this.esc("—");
    if (this.docCode(r.docId) === "PCT") {
      return `<button type="button" class="cprev-ppc-btn" onclick="event.stopPropagation(); ComprasPrevisoesApp.abrirPct('${this.esc(r.titulo)}')">${this.esc(doc)}</button>`;
    }
    const pedido = this.pedidoKey(doc);
    if (!pedido) return this.esc(doc);
    return `<button type="button" class="cprev-ppc-btn" onclick="event.stopPropagation(); ComprasPrevisoesApp.abrirPpc('${this.esc(r.titulo)}','${pedido}')">${this.esc(doc)}</button>`;
  },

  isLinhaPct(p, contract) {
    if (!p) return false;
    if (this.docCode(p.docId) === "PCT") return true;
    return !!(contract && String(p.documento || "").trim() === String(contract).trim() && this.pedidoKey(p.documento));
  },

  applyStoredNotas(titulo) {
    Object.keys(this.state.notasByPedido || {}).forEach((key) => {
      if (String(key).indexOf("ct:") === 0) this.applyNotasDoContrato(titulo, key);
      else this.applyNotasDoPedido(titulo, key);
    });
  },

  applyNotasDoContrato(titulo, cacheKey) {
    const pack = this.state.notasByPedido[cacheKey] || { notas: [], contract: "" };
    const notas = pack.notas || [];
    const used = new Set();
    const stamp = (p) => {
      if (this.isLinhaPct(p, pack.contract) || !p.pago || p.substituido) {
        return Object.assign({}, p, { notasLoading: false, notas: [], notasErro: "" });
      }
      const amount = Number(p.valor);
      let best = -1;
      let bestDist = Infinity;
      notas.forEach((n, idx) => {
        if (used.has(idx) || Math.abs(Number(n.amount) - amount) >= 0.02) return;
        const dist = this.daySpan(p.vencimento, n.dueDate);
        const score = dist == null ? 9999 : Math.abs(dist);
        if (score < bestDist) {
          bestDist = score;
          best = idx;
        }
      });
      if (best < 0) {
        return Object.assign({}, p, {
          notasLoading: false,
          notasErro: pack.error || ""
        });
      }
      used.add(best);
      const nota = notas[best];
      return Object.assign({}, p, {
        notasLoading: false,
        notas: [nota],
        notasErro: "",
        virouNota: this.isNotaDoc(nota.docCode, nota.label, null)
      });
    };
    const id = String(titulo || "");
    if (this.state.openTitulo === id) this.state.parcelas = (this.state.parcelas || []).map(stamp);
    if (this.state.parcelasCache[id]) this.state.parcelasCache[id] = this.state.parcelasCache[id].map(stamp);
    this.relerFormasComNota(id);
  },

  async titulosDoContrato(creditorId, contract, start, end, selfId) {
    const found = [];
    let offset = 0;
    for (let page = 0; page < 8; page++) {
      const data = await window.siengeFetchWithRetry(
        "/bills?startDate=" + encodeURIComponent(start) +
        "&endDate=" + encodeURIComponent(end) +
        "&creditorId=" + encodeURIComponent(creditorId) +
        "&limit=200&offset=" + offset,
        1
      );
      const rows = (data && data.results) || [];
      rows.forEach((bill) => {
        if (!bill || String(bill.id) === String(selfId)) return;
        if (!this.mesmoContrato(this.numeroContratoBill(bill), contract)) return;
        const temMedicao = bill.measurementNumber != null && bill.measurementNumber !== "";
        const nota = this.isNotaDoc(bill.documentIdentificationId, bill.documentIdentificationName, bill);
        if (!temMedicao && !nota) return;
        if (this.DOC_PREVISAO[this.docCode(bill.documentIdentificationId)]) return;
        found.push(bill);
      });
      const count = data && data.resultSetMetadata ? Number(data.resultSetMetadata.count) : 0;
      offset += rows.length;
      if (!rows.length || rows.length < 200 || (count && offset >= count)) break;
    }
    return found;
  },

  mesmoContrato(a, b) {
    const sa = String(a || "").trim();
    const sb = String(b || "").trim();
    if (!sa || !sb) return false;
    if (sa === sb) return true;
    const ka = this.pedidoKey(sa);
    return !!(ka && ka === this.pedidoKey(sb));
  },

  numeroContratoBill(bill) {
    if (!bill) return "";
    const raw = bill.contractNumber != null
      ? bill.contractNumber
      : (bill.supplyContractNumber != null ? bill.supplyContractNumber : bill.contractId);
    return String(raw == null ? "" : raw).trim();
  },

  contratoNumeroPct(bill, titleId) {
    const direto = this.numeroContratoBill(bill);
    if (direto) return direto;
    const parcelas = (this.state.parcelas || []).concat((this.state.parcelasCache || {})[titleId] || []);
    const linha = parcelas.find((p) => this.docCode(p && p.docId) === "PCT" && this.pedidoKey(p.documento));
    if (linha) return String(Number(String(linha.documento).trim()));
    const doc = String(bill && bill.documentNumber || "").trim();
    if (this.pedidoKey(doc)) return String(Number(doc));
    return "";
  },

  async medicoesContrato(companyId, contract) {
    const docs = ["CT", "PCT"];
    let negado = false;
    let viuLista = false;
    for (let i = 0; i < docs.length; i++) {
      try {
        const med = await window.siengeFetchWithRetry(
          "/supply-contracts/measurements/all?documentId=" + encodeURIComponent(docs[i]) +
          "&contractNumber=" + encodeURIComponent(contract) +
          "&companyId=" + encodeURIComponent(companyId) + "&limit=200",
          1
        );
        const results = (med && med.results) || [];
        viuLista = true;
        if (results.length) return results;
      } catch (e) {
        if (/403/.test(String((e && e.message) || e || ""))) negado = true;
      }
    }
    if (negado && !viuLista) {
      const err = new Error("403");
      throw err;
    }
    return [];
  },

  async buscarNotasContrato(titulo) {
    const titleId = String(titulo || this.state.openTitulo || "");
    const cacheKey = "ct:" + titleId;
    if (!titleId || typeof window.siengeFetchWithRetry !== "function") return;
    const cached = this.state.notasByPedido[cacheKey];
    if (cached && cached.done && !cached.error) {
      this.applyNotasDoContrato(titleId, cacheKey);
      this.paintParcelasModal();
      return;
    }
    if (this.state.notaLoadingPedido === cacheKey) return;
    this.state.notaLoadingPedido = cacheKey;
    const loading = (p) => (!this.isLinhaPct(p, "") && p.pago && !p.substituido)
      ? Object.assign({}, p, { notasLoading: true, notasErro: "" })
      : p;
    if (this.state.openTitulo === titleId) this.state.parcelas = (this.state.parcelas || []).map(loading);
    this.paintParcelasModal();
    let notas = [];
    let error = "";
    let contract = "";
    try {
      const bill = await window.siengeFetchWithRetry("/bills/" + encodeURIComponent(titleId), 1);
      contract = this.contratoNumeroPct(bill, titleId);
      const companyId = bill && (bill.companyId || bill.debtorId);
      const creditorId = bill && bill.creditorId;
      if (!contract || !companyId) throw new Error("sem contrato");
      const measurements = await this.medicoesContrato(companyId, contract);
      const byNumber = {};
      measurements.forEach((m) => { if (m && m.measurementNumber != null) byNumber[String(m.measurementNumber)] = m; });
      const dates = measurements.map((m) => String(m.measurementDate || "").slice(0, 10)).filter(Boolean).sort();
      const start = dates[0] || String(bill.issueDate || "").slice(0, 10) || this.isoToday();
      const linked = creditorId
        ? await this.titulosDoContrato(creditorId, contract, start, this.isoToday(), titleId)
        : [];
      for (const item of linked) {
        const docCode = this.docCode(item.documentIdentificationId) || "DOC";
        const number = String(item.documentNumber || "").trim();
        const billId = item.id != null ? String(item.id) : "";
        const measurement = byNumber[String(item.measurementNumber)] || null;
        let attachments = [];
        if (billId) {
          try { attachments = await this.anexosDoTitulo(billId); } catch (e) { attachments = []; }
        }
        notas.push({
          number: number || billId,
          series: "",
          docCode,
          label: (docCode + " " + (number || billId)).trim(),
          billId,
          attachments,
          issueDate: item.issueDate ? String(item.issueDate).slice(0, 10) : "",
          dueDate: measurement && measurement.dueDate ? String(measurement.dueDate).slice(0, 10) : "",
          amount: Number(item.totalInvoiceAmount) || Number(measurement && measurement.netValue) || 0,
          measurementNumber: item.measurementNumber
        });
      }
    } catch (e) {
      const msg = String((e && e.message) || e || "");
      error = /403/.test(msg)
        ? "Sem permissão para consultar as medições deste contrato no Sienge."
        : (/sem contrato/.test(msg)
          ? "Este PCT não tem número de contrato no Sienge."
          : "Não foi possível consultar as medições deste PCT.");
    }
    this.state.notasByPedido[cacheKey] = { done: true, notas, error, contract };
    if (!this.state.notaByContrato) this.state.notaByContrato = {};
    this.state.notaByContrato[titleId] = notas.some((n) => this.isNotaDoc(n.docCode, n.label, null));
    if (this.state.notaLoadingPedido === cacheKey) this.state.notaLoadingPedido = "";
    this.applyNotasDoContrato(titleId, cacheKey);
    if (error && this.state.openTitulo === titleId) {
      this.state.parcelas = (this.state.parcelas || []).map((p) => (
        !this.isLinhaPct(p, contract) && p.pago && !p.substituido
          ? Object.assign({}, p, { notasLoading: false, notasErro: error })
          : p
      ));
    }
    this.paintParcelasModal();
    if (this.state.consulted && !this.state.loading) this.renderList();
  },

  rotuloForma(texto) {
    const t = this.fold(texto);
    if (!t) return "";
    if (/\bPIX\b/.test(t)) return "PIX";
    if (/\bTED\b/.test(t)) return "TED";
    if (/\bDOC\b/.test(t)) return "DOC";
    if (/TRANSFER|CREDITO EM CONTA|DEPOSITO/.test(t)) return "TED";
    if (/BOLETO|BLOQUETO|COBRAN/.test(t)) return "Boleto";
    return "";
  },

  rotuloKindForma(kind) {
    if (kind === "pix") return "PIX";
    if (kind === "bank-transfer") return "TED";
    if (kind && String(kind).indexOf("boleto") === 0) return "Boleto";
    return "";
  },

  formaDaParcela(p) {
    if (!p) return "";
    return p.forma || this.rotuloForma([p.paymentType, p.operacao, p.tipoBaixa].filter(Boolean).join(" "));
  },

  formaChipHtml(p) {
    const forma = this.formaDaParcela(p);
    if (forma) return `<span class="cprev-forma" title="Pago por ${this.esc(forma)}">${this.esc(forma)}</span>`;
    if (p.formaLoading) return `<span class="cprev-forma is-wait">Buscando forma…</span>`;
    if (p.formaConsultada) return `<span class="cprev-forma is-empty" title="O Sienge não informou PIX, TED ou boleto nesta parcela">Não informada</span>`;
    return "";
  },

  situacaoCellHtml(p) {
    if (p.baixasLoading) return `<span class="cprev-anexo-vazio">Buscando baixa…</span>`;
    if (p.substituido) {
      const quando = p.dataPagamento ? " · " + this.fmtDate(p.dataPagamento) : "";
      const tit = p.tituloSubstituto ? " · tít. " + this.esc(p.tituloSubstituto) : "";
      const title = "Baixada por substituição" + (p.tituloSubstituto ? ". Virou o título " + p.tituloSubstituto : "");
      return `<span class="cprev-tag cprev-tag-subst" title="${this.esc(title)}">Substituída${tit}${quando}</span>`;
    }
    if (p.cancelado) {
      const quando = p.dataPagamento ? " · " + this.fmtDate(p.dataPagamento) : "";
      const title = p.baixaMotivo || "Baixada por cancelamento";
      return `<span class="cprev-tag cprev-tag-cancel" title="${this.esc(title)}">Cancelada${quando}</span>`;
    }
    if (p.pago) {
      const quando = p.dataPagamento ? " · " + this.esc(this.fmtDate(p.dataPagamento)) : "";
      return `<span class="cprev-tag cprev-tag-pago">Paga${quando}</span>${this.formaChipHtml(p)}`;
    }
    return `<span class="cprev-tag cprev-tag-aberto">Em aberto</span>`;
  },

  tituloEhPrevisaoRestrita(titulo) {
    const id = String(titulo || "");
    const rows = (this.state.parcelas || []).concat((this.state.allRows || []).filter((r) => String(r.titulo) === id));
    return rows.some((row) => this.isDocSubstituivel(row && row.docId, row && row.docNome));
  },

  monthBounds(iso) {
    const s = String(iso || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    const last = new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)), 0).getDate();
    return { start: s.slice(0, 7) + "-01", end: s.slice(0, 7) + "-" + String(last).padStart(2, "0") };
  },

  async billsNoPeriodo(start, end, bill) {
    const rows = [];
    let offset = 0;
    for (let page = 0; page < 5; page++) {
      let path = "/bills?startDate=" + encodeURIComponent(start)
        + "&endDate=" + encodeURIComponent(end)
        + "&creditorId=" + encodeURIComponent(bill.creditorId)
        + "&limit=200&offset=" + offset;
      if (bill.debtorId != null && bill.debtorId !== "") path += "&debtorId=" + encodeURIComponent(bill.debtorId);
      const data = await window.siengeFetchWithRetry(path, 1);
      const chunk = (data && data.results) || [];
      rows.push.apply(rows, chunk);
      const count = data && data.resultSetMetadata && Number(data.resultSetMetadata.count);
      offset += chunk.length;
      if (!chunk.length || chunk.length < 200 || (Number.isFinite(count) && offset >= count)) break;
    }
    return rows;
  },

  candidatoSubstituto(bill, item) {
    if (!item || String(item.id) === String(bill.id)) return false;
    if (this.isDocSubstituivel(item.documentIdentificationId, item.documentNumber)) return false;
    if (bill.debtorId != null && item.debtorId != null && Number(item.debtorId) !== Number(bill.debtorId)) return false;
    if (bill.creditorId != null && item.creditorId != null && Number(item.creditorId) !== Number(bill.creditorId)) return false;
    return true;
  },

  mesmoDocumentoSubstituto(bill, item) {
    const wanted = this.fold(bill && bill.documentNumber).replace(/[^A-Z0-9]+/g, " ").trim().split(/\s+/).filter((w) => w.length >= 3);
    if (!wanted.length || !item) return false;
    const id = this.fold(item.documentIdentificationId).replace(/[^A-Z0-9]/g, "");
    const num = this.fold(item.documentNumber);
    return wanted.some((w) => id === w || num.indexOf(w) >= 0);
  },

  escolherSubstituto(rows, amount) {
    if (!rows.length) return "";
    const ranked = rows.slice().sort((a, b) =>
      Math.abs(Number(a.totalInvoiceAmount) - Number(amount)) - Math.abs(Number(b.totalInvoiceAmount) - Number(amount))
    );
    return String(ranked[0].id);
  },

  async tituloSubstitutoDaBaixa(bill, amount, paymentDate) {
    const start = String(bill && bill.issueDate || "").slice(0, 10);
    const end = String(paymentDate || "").slice(0, 10);
    if (!start || !end || !bill || !bill.creditorId || typeof window.siengeFetchWithRetry !== "function") return "";
    const rows = (await this.billsNoPeriodo(start, end, bill)).filter((item) => this.candidatoSubstituto(bill, item));
    const exact = rows.filter((item) => Math.abs(Number(item.totalInvoiceAmount) - Number(amount)) < 0.02);
    if (exact.length === 1) return String(exact[0].id);
    const sameDay = rows.filter((item) => String(item.issueDate || "").slice(0, 10) === end);
    const byDoc = sameDay.filter((item) => this.mesmoDocumentoSubstituto(bill, item));
    if (byDoc.length) return this.escolherSubstituto(byDoc, amount);
    if (sameDay.length) return this.escolherSubstituto(sameDay, amount);
    return "";
  },

  aplicarBaixas(titulo, map) {
    const id = String(titulo || "");
    const stamp = (p) => {
      const baixa = map && map[String(p.parcela)];
      if (!baixa) return Object.assign({}, p, { baixasLoading: false });
      const op = this.fold(baixa.op);
      const substituido = /SUBSTITU/.test(op);
      const cancelado = /CANCEL/.test(op);
      const forma = p.forma || this.rotuloForma([baixa.operacao, baixa.op, p.paymentType].filter(Boolean).join(" "));
      return Object.assign({}, p, {
        baixasLoading: false,
        tipoBaixa: baixa.op || "",
        operacao: baixa.operacao || p.operacao || "",
        forma,
        dataPagamento: baixa.date || p.dataPagamento || "",
        baixaMotivo: baixa.auth || "",
        substituido,
        cancelado,
        tituloSubstituto: baixa.titulo || "",
        pago: substituido || cancelado ? false : p.pago,
        docId: p.docId || baixa.docId || "",
        documento: p.documento || baixa.documento || ""
      });
    };
    if (this.state.openTitulo === id) this.state.parcelas = (this.state.parcelas || []).map(stamp);
    if (this.state.parcelasCache[id]) this.state.parcelasCache[id] = this.state.parcelasCache[id].map(stamp);
  },

  async carregarBaixasPrevisao(titulo) {
    const id = String(titulo || "");
    if (!id || this.state.openTitulo !== id || !this.tituloEhPrevisaoRestrita(id)) return;
    if (typeof window.siengeFetchWithRetry !== "function") return;
    const cached = (this.state.baixasByTitulo || {})[id];
    if (cached && cached.done) {
      this.aplicarBaixas(id, cached.map);
      await this.carregarAnexosSubstitutos(id);
      this.paintParcelasModal();
      return;
    }
    const loading = (p) => (p.pago ? Object.assign({}, p, { baixasLoading: true }) : p);
    if (this.state.openTitulo === id) this.state.parcelas = (this.state.parcelas || []).map(loading);
    this.paintParcelasModal();
    const map = {};
    try {
      const bill = await window.siengeFetchWithRetry("/bills/" + encodeURIComponent(id), 1);
      const companyId = bill && (bill.debtorId || bill.companyId);
      const docId = this.docCode(bill && bill.documentIdentificationId);
      const documento = String(bill && bill.documentNumber || "").trim();
      const months = [];
      (this.state.parcelas || []).forEach((p) => {
        if (!p.pago) return;
        const bounds = this.monthBounds(p.vencimento);
        if (!bounds) return;
        const key = bounds.start;
        if (!months.some((m) => m.start === key)) months.push(bounds);
      });
      for (const bounds of months) {
        if (this.state.openTitulo !== id) return;
        let rows = [];
        try { rows = await this.outcomeBills(bounds.start, bounds.end, companyId); } catch (e) { rows = []; }
        (rows || []).forEach((row) => {
          if (!row || String(row.billId) !== id) return;
          const pay = (row.payments || [])[0];
          if (!pay) return;
          const parcela = String(row.installmentId != null ? row.installmentId : "");
          if (!parcela || map[parcela]) return;
          const bm = (pay.bankMovements || [])[0] || null;
          map[parcela] = {
            op: pay.operationTypeName || "",
            operacao: (bm && (bm.operationName || bm.operationTypeName || bm.historic)) || "",
            date: pay.paymentDate ? String(pay.paymentDate).slice(0, 10) : "",
            amount: pay.netAmount != null ? pay.netAmount : pay.grossAmount,
            auth: String(pay.paymentAuthentication || "").trim(),
            docId,
            documento
          };
        });
      }
      for (const parcela of Object.keys(map)) {
        const baixa = map[parcela];
        if (!/SUBSTITU/.test(this.fold(baixa.op))) continue;
        try { baixa.titulo = await this.tituloSubstitutoDaBaixa(bill, baixa.amount, baixa.date); } catch (e) { baixa.titulo = ""; }
      }
    } catch (e) {}
    if (!this.state.baixasByTitulo) this.state.baixasByTitulo = {};
    this.state.baixasByTitulo[id] = { done: true, map };
    this.aplicarBaixas(id, map);
    await this.carregarAnexosSubstitutos(id);
    this.paintParcelasModal();
  },

  aplicarForma(titulo, parcela, forma, consultada) {
    const id = String(titulo || "");
    const stamp = (p) => {
      if (String(p.parcela) !== String(parcela)) return p;
      return Object.assign({}, p, {
        forma: forma || p.forma || "",
        formaLoading: false,
        formaConsultada: !!consultada
      });
    };
    if (this.state.openTitulo === id) this.state.parcelas = (this.state.parcelas || []).map(stamp);
    if (this.state.parcelasCache && this.state.parcelasCache[id]) {
      this.state.parcelasCache[id] = this.state.parcelasCache[id].map(stamp);
    }
  },

  fontesForma(p, titulo) {
    const out = [];
    const push = (bill, parcela) => {
      const b = String(bill || "").trim();
      if (!b || out.some((x) => x.bill === b)) return;
      out.push({ bill: b, parcela: String(parcela || "1") });
    };
    (p && p.notas || []).forEach((n) => { if (n && n.billId) push(n.billId, "1"); });
    if (p && p.anexoSubstituto && p.anexoSubstituto.billId) push(p.anexoSubstituto.billId, "1");
    if (p && p.tituloSubstituto) push(p.tituloSubstituto, "1");
    push(titulo, p && p.parcela);
    return out;
  },

  async formaNoTitulo(billId, parcela) {
    if (!window.BoletoCheck || typeof BoletoCheck.lerForma !== "function" || !billId) return "";
    let num = String(parcela || "1");
    let tipo = null;
    if (typeof window.siengeFetchWithRetry === "function") {
      try {
        const res = await window.siengeFetchWithRetry("/bills/" + encodeURIComponent(billId) + "/installments", 1);
        const lista = (res && (res.results || res.data)) || (Array.isArray(res) ? res : []);
        const escolhida = lista.find((x) => String(x.installmentId) === num || String(x.installmentNumber) === num)
          || lista.find((x) => x && x.paymentType)
          || lista[0];
        if (escolhida) {
          const idParc = escolhida.installmentId != null ? escolhida.installmentId : escolhida.installmentNumber;
          if (idParc != null && idParc !== "") num = String(idParc);
          tipo = String(escolhida.paymentType || "").trim() || null;
        }
      } catch (e) {}
    }
    const payment = await BoletoCheck.lerForma(billId, num, tipo);
    return this.rotuloKindForma(payment && payment.kind) || this.rotuloForma(tipo);
  },

  relerFormasComNota(titulo) {
    const id = String(titulo || "");
    if (!id || this.state.openTitulo !== id) return;
    const cache = (this.state.formasByTitulo || {})[id] || {};
    let mudou = false;
    const stamp = (p) => {
      const temNota = (p.notas || []).some((n) => n && n.billId) || !!(p.anexoSubstituto && p.anexoSubstituto.billId);
      if (!temNota || this.formaDaParcela(p) || !p.pago) return p;
      const key = String(p.parcela || "");
      if (!p.formaConsultada && !Object.prototype.hasOwnProperty.call(cache, key)) return p;
      delete cache[key];
      mudou = true;
      return Object.assign({}, p, { forma: "", formaConsultada: false, formaLoading: false });
    };
    this.state.parcelas = (this.state.parcelas || []).map(stamp);
    if (this.state.parcelasCache && this.state.parcelasCache[id]) {
      this.state.parcelasCache[id] = this.state.parcelasCache[id].map(stamp);
    }
    if (mudou) this.carregarFormasPagas(id);
  },

  async carregarFormasPagas(titulo) {
    const id = String(titulo || "");
    if (!id || this.state.openTitulo !== id) return;
    if (!window.BoletoCheck || typeof BoletoCheck.lerForma !== "function") return;
    const gen = (this._formaGen = (this._formaGen || 0) + 1);
    const pendentes = (this.state.parcelas || []).filter((p) => p && p.pago && !p.substituido && !p.cancelado && !this.formaDaParcela(p) && !p.formaConsultada);
    if (!pendentes.length) return;
    const marcar = (p) => {
      if (!pendentes.some((x) => String(x.parcela) === String(p.parcela))) return p;
      return Object.assign({}, p, { formaLoading: true });
    };
    this.state.parcelas = (this.state.parcelas || []).map(marcar);
    this.paintParcelasModal();
    const cache = this.state.formasByTitulo || (this.state.formasByTitulo = {});
    const salvo = cache[id] || (cache[id] = {});
    let cursor = 0;
    const worker = async () => {
      while (cursor < pendentes.length && this._formaGen === gen && this.state.openTitulo === id) {
        const p = pendentes[cursor++];
        const num = String(p.parcela || "");
        if (!num) continue;
        if (Object.prototype.hasOwnProperty.call(salvo, num)) {
          this.aplicarForma(id, num, salvo[num], true);
          this.paintParcelasModal();
          continue;
        }
        let forma = "";
        let consultou = false;
        let falhou = false;
        const fontes = this.fontesForma(p, id);
        for (let i = 0; i < fontes.length && !forma; i++) {
          try {
            forma = await this.formaNoTitulo(fontes[i].bill, fontes[i].parcela);
            consultou = true;
          } catch (e) {
            falhou = true;
          }
          if (this._formaGen !== gen || this.state.openTitulo !== id) return;
        }
        const consultada = !!forma || (consultou && !falhou);
        if (consultada) salvo[num] = forma;
        if (this._formaGen !== gen || this.state.openTitulo !== id) return;
        this.aplicarForma(id, num, forma, consultada);
        this.paintParcelasModal();
      }
    };
    await Promise.all([worker(), worker()]);
  },

  async carregarAnexosSubstitutos(titulo) {
    const id = String(titulo || "");
    if (!id || this.state.openTitulo !== id) return;
    const ids = [];
    (this.state.parcelas || []).forEach((p) => {
      const billId = p && p.substituido ? String(p.tituloSubstituto || "") : "";
      if (billId && ids.indexOf(billId) < 0) ids.push(billId);
    });
    if (!ids.length || typeof window.siengeFetchWithRetry !== "function") return;
    if (!this.state.anexosByTitulo) this.state.anexosByTitulo = {};
    const stamp = (p) => {
      const billId = p && p.substituido ? String(p.tituloSubstituto || "") : "";
      if (!billId) return p;
      const cached = this.state.anexosByTitulo[billId];
      if (cached && cached.done) {
        return Object.assign({}, p, {
          anexosSubstitutoLoading: false,
          anexoSubstituto: cached.pack,
          anexosSubstitutoErro: cached.error || ""
        });
      }
      return Object.assign({}, p, { anexosSubstitutoLoading: true, anexosSubstitutoErro: "" });
    };
    this.state.parcelas = (this.state.parcelas || []).map(stamp);
    if (this.state.parcelasCache[id]) this.state.parcelasCache[id] = this.state.parcelasCache[id].map(stamp);
    this.paintParcelasModal();
    for (const billId of ids) {
      if (this.state.openTitulo !== id) return;
      const cached = this.state.anexosByTitulo[billId];
      if (cached && cached.done) continue;
      let attachments = [];
      let error = "";
      try {
        attachments = await this.anexosDoTitulo(billId);
      } catch (e) {
        error = "Não foi possível consultar os anexos do título " + billId + ".";
      }
      this.state.anexosByTitulo[billId] = {
        done: true,
        error,
        pack: { billId, attachments }
      };
    }
    if (this.state.openTitulo !== id) return;
    this.state.parcelas = (this.state.parcelas || []).map(stamp);
    if (this.state.parcelasCache[id]) this.state.parcelasCache[id] = this.state.parcelasCache[id].map(stamp);
  },

  async carregarDocumentosDoTitulo(titulo) {
    const id = String(titulo || "");
    if (!id || this.state.openTitulo !== id) return;
    const fontes = (this.state.parcelas || []).concat(
      (this.state.allRows || []).filter((r) => String(r.titulo) === id)
    );
    const pedidos = [];
    let hasPct = false;
    fontes.forEach((row) => {
      if (this.docCode(row && row.docId) === "PCT") {
        hasPct = true;
        return;
      }
      if (this.docCode(row && row.docId) !== "PPC") return;
      const key = this.pedidoKey(row && row.documento);
      if (key && pedidos.indexOf(key) < 0) pedidos.push(key);
    });
    if (hasPct) await this.buscarNotasContrato(id);
    for (const pedido of pedidos) {
      if (this.state.openTitulo !== id) return;
      await this.buscarNotasPedido(pedido, id);
    }
  },

  async abrirPct(titulo) {
    await this.openParcelas(titulo);
    await this.buscarNotasContrato(titulo);
  },

  async buscarNotasPedido(pedido, titulo) {
    const id = this.pedidoKey(pedido) || String(pedido || "");
    const titleId = String(titulo || this.state.openTitulo || "");
    if (!id || typeof window.siengeFetchWithRetry !== "function") return;
    const cached = this.state.notasByPedido[id];
    if (cached && cached.done && !cached.error) {
      this.applyNotasDoPedido(titleId, id);
      this.paintParcelasModal();
      return;
    }
    if (this.state.notaLoadingPedido === id) return;
    this.state.notaLoadingPedido = id;
    const loading = (p) => this.parcelaRecebeNota(p, id)
      ? Object.assign({}, p, { notasLoading: true, notasErro: "" })
      : p;
    if (this.state.openTitulo === titleId) this.state.parcelas = (this.state.parcelas || []).map(loading);
    this.paintParcelasModal();
    let notas = [];
    let error = "";
    let attended = false;
    try {
      const data = await window.siengeFetchWithRetry(
        "/purchase-invoices/deliveries-attended?purchaseOrderId=" + encodeURIComponent(id) + "&limit=200",
        1
      );
      const rows = (data && data.results) || [];
      attended = rows.length > 0;
      notas = await this.notasFromInvoiceSequentials(rows);
      if (attended && !notas.length) error = "O pedido foi atendido, mas a nota não veio em GET /purchase-invoices.";
    } catch (e) {
      const msg = String((e && e.message) || e || "");
      error = /403/.test(msg)
        ? "Sem permissão para consultar notas no Sienge."
        : "Não foi possível consultar as notas deste PPC.";
    }
    this.state.notasByPedido[id] = { done: true, notas, error };
    this.state.notaByPedido[id] = notas.length > 0 || attended;
    if (this.state.notaLoadingPedido === id) this.state.notaLoadingPedido = "";
    this.applyNotasDoPedido(titleId, id);
    this.paintParcelasModal();
    if (this.state.consulted && !this.state.loading) this.renderList();
  },

  async abrirPpc(titulo, pedido) {
    await this.openParcelas(titulo);
    await this.buscarNotasPedido(pedido, titulo);
  },

  refreshNotaView() {
    if (!this.state.consulted || this.state.loading) return;
    this.applyFilters();
    this.renderList();
    const titulo = this.state.openTitulo;
    if (!titulo) return;
    const flag = this.titleHasNota(titulo);
    const mark = (p) => Object.assign({}, p, {
      virouNota: !!(flag || p.virouNota || this.isNotaDoc(p.docId, p.docNome, null))
    });
    this.state.parcelas = (this.state.parcelas || []).map(mark);
    if (this.state.parcelasCache[titulo]) this.state.parcelasCache[titulo] = this.state.parcelasCache[titulo].map(mark);
    this.paintParcelasModal();
  },

  transform(payload) {
    const bills = (payload && payload.data) || (Array.isArray(payload) ? payload : []);
    const rows = [];
    (bills || []).forEach((bill) => {
      if (!bill || bill.billId == null) return;
      this.listOrNull(bill.paymentsCategories).forEach((cat) => {
        this.listOrNull(bill.payments).forEach((pay) => {
          this.listOrNull(pay && pay.bankMovements).forEach((bm) => {
            this.listOrNull(bill.departamentsCosts).forEach((dep) => {
              this.listOrNull(bill.buildingsCosts).forEach((bld) => {
                const operacao = (bm && bm.operationName) || "";
                const conta = (bm && bm.accountNumber) || "";
                if (this.SKIP_OPS[operacao]) return;
                if (this.SKIP_ACCOUNTS[conta]) return;
                const docId = this.docCode(bill.documentIdentificationId);
                const docNome = this.firstWord(bill.documentIdentificationName);
                if (!this.isDocPrevisao(docId, bill.documentIdentificationName, bill)) return;
                const titulo = String(bill.billId);
                const parcela = bill.installmentId != null ? String(bill.installmentId) : "";
                if (this.SKIP_TITULO_PARCELA[titulo + "-" + parcela]) return;
                const rateio = cat && cat.financialCategoryRate != null ? Number(cat.financialCategoryRate) : 100;
                const valor = Number(bill.originalAmount) || 0;
                const substituido = this.isSubstituicao(bill, pay, bm, docId, bill.documentIdentificationName);
                rows.push({
                  companyId: String(bill.companyId || ""),
                  credor: String(bill.creditorName || "").trim(),
                  creditorId: bill.creditorId != null ? String(bill.creditorId) : "",
                  titulo,
                  documento: String(bill.documentNumber || ""),
                  vencimento: String(bill.dueDate || "").slice(0, 10),
                  emissao: String(bill.issueDate || "").slice(0, 10),
                  parcela,
                  docId,
                  docNome,
                  valor,
                  planoId: cat && cat.financialCategoryId != null ? String(cat.financialCategoryId) : "",
                  plano: (cat && cat.financialCategoryName) || "",
                  ccId: cat && cat.costCenterId != null ? String(cat.costCenterId) : "",
                  ccNome: (cat && cat.costCenterName) || "",
                  rateio,
                  tipoBaixa: (pay && pay.operationTypeName) || "",
                  dataPagamento: substituido ? "" : this.paymentDateOf(bill, pay, bm),
                  pago: this.isPago(bill, pay, bm, docId, bill.documentIdentificationName),
                  substituido,
                  tituloSubstituto: substituido ? this.tituloSubstituto(bill, pay, bm) : "",
                  saldo: this.billBalance(bill),
                  situacao: this.billSituation(bill, pay),
                  operacao,
                  conta,
                  departamento: (dep && dep.name) || this.ccDeptHint((cat && cat.costCenterName) || "") || "",
                  departamentoId: dep && (dep.id != null ? dep.id : (dep.departmentId != null ? dep.departmentId : dep.departamentId)) != null
                    ? String(dep.id != null ? dep.id : (dep.departmentId != null ? dep.departmentId : dep.departamentId))
                    : "",
                  idObra: bld && bld.buildingId != null ? String(bld.buildingId) : "",
                  valorAjustado: valor * ((Number.isFinite(rateio) ? rateio : 100) / 100)
                });
              });
            });
          });
        });
      });
    });
    const map = new Map();
    rows.forEach((r) => {
      const k = [r.titulo, r.emissao, r.parcela, r.departamento].join("|");
      const prev = map.get(k);
      if (!prev) {
        map.set(k, r);
        return;
      }
      map.set(k, this.preferParcela(prev, r));
    });
    return [...map.values()];
  },

  preferParcela(a, b) {
    const next = Object.assign({}, a);
    if (b.substituido) {
      next.substituido = true;
      next.pago = false;
      next.dataPagamento = "";
      if (b.tituloSubstituto) next.tituloSubstituto = b.tituloSubstituto;
      if (b.tipoBaixa) next.tipoBaixa = b.tipoBaixa;
      if (b.forma && !next.forma) next.forma = b.forma;
      if (b.paymentType && !next.paymentType) next.paymentType = b.paymentType;
    } else if (!next.substituido && b.pago) {
      next.pago = true;
      if (b.dataPagamento && !next.dataPagamento) next.dataPagamento = b.dataPagamento;
    }
    if (b.situacao && !next.situacao) next.situacao = b.situacao;
    if (!next.forma && b.forma) next.forma = b.forma;
    if (!next.paymentType && b.paymentType) next.paymentType = b.paymentType;
    if (b.formaConsultada) next.formaConsultada = true;
    if (b.virouNota) next.virouNota = true;
    if (b.tituloSubstituto && !next.tituloSubstituto) next.tituloSubstituto = b.tituloSubstituto;
    if (this.isSituacaoAberta({ situation: b.situacao }, null) && !next.substituido) next.pago = false;
    return next;
  },

  uniqueItems(rows, idFn, labelFn) {
    const map = new Map();
    (rows || []).forEach((r) => {
      const id = idFn(r);
      if (!id) return;
      if (!map.has(id)) map.set(id, { id, name: labelFn(r), label: labelFn(r) });
    });
    return [...map.values()].sort((a, b) => String(a.label).localeCompare(String(b.label), "pt-BR"));
  },

  sessionUser() {
    const acesso = typeof window.crmUsuarioAcesso === "function" ? window.crmUsuarioAcesso() : null;
    const cu = acesso || (window.AppState && AppState.currentUser) || null;
    if (!cu) return null;
    if (typeof window.findCrmRegisteredUser === "function") {
      const found = window.findCrmRegisteredUser(cu);
      if (found) return found;
    }
    return cu;
  },

  isPagadoriaProfile(name) {
    return String(name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().includes("PAGADORIA");
  },

  /** null = pagadoria ou administrador, vê tudo. Lista vazia = sem departamento, não vê nada. */
  departmentWindows() {
    const imp = typeof window.crmImpersonacaoAtual === "function" ? window.crmImpersonacaoAtual() : null;
    if (!imp && typeof window.crmAdministradorReal === "function" && window.crmAdministradorReal()) return null;
    const u = this.sessionUser();
    if (!u) return [];
    const profile = u.profile_name || u.profile || u.role || "";
    if (this.isPagadoriaProfile(profile)) return null;
    if (typeof window.isCrmAdministrator === "function" && window.isCrmAdministrator(u)) return null;
    const folded = String(profile).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();
    if (folded === "ADMINISTRADOR" || folded === "ADMINISTRADOR PRINCIPAL") return null;
    const hist = Array.isArray(u.department_history) ? u.department_history : [];
    return hist.map((h) => ({
      id: String(h && h.id != null ? h.id : ""),
      name: this.fold(h && h.name),
      from: this.isoDate(h && h.from),
      to: this.isoDate(h && h.to),
      keep: !!(h && h.keep)
    })).filter((h) => (h.id || h.name) && h.from);
  },

  /** null = vê todos. Lista = departamentos que a pessoa pode consultar hoje. */
  accessibleDepartments() {
    const windows = this.departmentWindows();
    if (!windows) return null;
    const today = this.isoToday();
    const u = this.sessionUser();
    const hist = Array.isArray(u && u.department_history) ? u.department_history : [];
    const seen = new Set();
    const items = [];
    windows.forEach((w) => {
      if (w.from && w.from > today) return;
      const current = !w.to || w.to >= today;
      if (!current && !w.keep) return;
      const raw = hist.find((h) => String(h && h.id != null ? h.id : "") === w.id && this.isoDate(h && h.from) === w.from) || {};
      const id = w.name || w.id;
      if (!id || seen.has(id)) return;
      seen.add(id);
      const label = String((raw && raw.name) || w.name || w.id).toUpperCase();
      items.push({ id: id, name: label, label: label });
    });
    items.sort((a, b) => String(a.label).localeCompare(String(b.label), "pt-BR"));
    return items;
  },

  departmentFilterLocked() {
    if (this.state.loading) return true;
    const access = this.accessibleDepartments();
    if (access) return access.length <= 1;
    return !this.state.consulted;
  },

  syncDepartmentSelection() {
    const access = this.accessibleDepartments();
    if (!access) return;
    const ids = access.map((a) => a.id);
    if (ids.length <= 1) {
      this.state.deptIds = ids.slice();
      this.state.openDept = false;
      return;
    }
    const allowed = new Set(ids);
    const cur = (this.state.deptIds || []).map(String).filter((id) => allowed.has(id));
    this.state.deptIds = cur.length ? cur : ids.slice();
  },

  rowMatchesDepartment(r) {
    const access = this.accessibleDepartments();
    if (access) {
      const sel = (this.state.deptIds || []).map(String);
      const allOn = !sel.length || access.every((a) => sel.indexOf(a.id) >= 0);
      if (allOn) return true;
      const windows = (this.departmentWindows() || []).filter((w) => sel.indexOf(w.name || w.id) >= 0 || sel.indexOf(w.id) >= 0);
      return this.rowInDepartmentWindows(r, windows);
    }
    const dept = new Set((this.state.deptIds || []).map(String));
    if (!dept.size) return true;
    const depFold = this.fold(r.departamento);
    const ccFold = this.fold(r.ccNome);
    return [...dept].some((id) => depFold === id || (id && ccFold.indexOf(id) >= 0));
  },

  /** Quem está no departamento hoje vê o histórico. Depois da saída, só continua se estiver marcado. */
  rowInDepartmentWindows(row, windows) {
    if (!windows) return true;
    const today = this.isoToday();
    const name = this.fold(row && row.departamento);
    const id = String(row && row.departamentoId != null ? row.departamentoId : "");
    return windows.some((w) => {
      const same = (id && w.id && id === w.id) || (name && w.name && name === w.name);
      if (!same) return false;
      if (w.from && w.from > today) return false;
      const current = !w.to || w.to >= today;
      if (current) return true;
      return !!w.keep;
    });
  },

  scopedRows() {
    const windows = this.departmentWindows();
    const rows = this.state.allRows || [];
    if (!windows) return rows;
    return rows.filter((r) => this.rowInDepartmentWindows(r, windows));
  },

  departmentScopeNote() {
    const windows = this.departmentWindows();
    if (!windows) return "";
    if (!windows.length) return "Seu usuário não tem departamento cadastrado, então não vê previsões.";
    const today = this.isoToday();
    const current = [];
    const kept = [];
    windows.forEach((w) => {
      const label = w.name || w.id;
      if (!w.to || w.to >= today) current.push(label);
      else if (w.keep) kept.push(label);
    });
    const bits = [];
    if (current.length) bits.push(current.join(", ") + " (incluindo as anteriores)");
    if (kept.length) bits.push("continua vendo " + kept.join(", ") + " depois da mudança");
    if (!bits.length) return "Seu departamento atual não libera previsões nesta consulta.";
    return "Você vê previsões de " + bits.join("; ") + ".";
  },

  empItems() {
    const fromRows = this.uniqueItems(this.scopedRows(), (r) => r.companyId, (r) => {
      const name = this.companyName(r.companyId) || r.companyId;
      return r.companyId + " - " + name;
    });
    const base = fromRows.length ? fromRows : (this.state.companies || []).map((c) => ({
      id: String(c.id),
      name: String(c.name || "").toUpperCase(),
      label: c.id + " - " + String(c.name || "").toUpperCase()
    }));
    if (!this.state.empPelosCentros) return base;
    const permitidas = new Set(this.empresasDosCentros(this.state.ccIds));
    if (!permitidas.size) return base;
    const filtradas = base.filter((x) => permitidas.has(String(x.id)));
    if (filtradas.length) return filtradas;
    return Array.from(permitidas).map((id) => {
      const name = this.companyName(id) || id;
      return { id: String(id), name: name, label: id + " - " + name };
    });
  },

  credoresProntos() {
    return !!(this.state && this.state.consulted && !this.state.loading);
  },

  nounsCredor() {
    const pronto = this.credoresProntos();
    return {
      singular: "credor",
      plural: "credores",
      none: pronto ? "Nenhum credor" : "Consulte para listar os credores",
      noMatch: "Nenhum credor com esse nome."
    };
  },

  credItems() {
    if (!this.credoresProntos()) return [];
    return this.uniqueItems(this.scopedRows(), (r) => this.fold(r.credor), (r) => String(r.credor || "").toUpperCase());
  },

  nomeCredor(src) {
    if (!src || typeof src !== "object") return "";
    return String(
      src.name || src.nome || src.creditorName || src.fantasyName || src.tradeName
      || src.corporateName || src.companyName || ""
    ).trim();
  },

  empurrarCredor(src, seen, items) {
    if (!src || typeof src !== "object" || Array.isArray(src)) {
      if (Array.isArray(src)) src.forEach((row) => this.empurrarCredor(row, seen, items));
      return;
    }
    let base = src;
    if (typeof src.raw_data === "string") {
      try { base = Object.assign({}, JSON.parse(src.raw_data), src); } catch (e) {}
    } else if (src.raw_data && typeof src.raw_data === "object") {
      base = Object.assign({}, src.raw_data, src);
    }
    let aninhou = false;
    ["items", "results", "creditors", "credores", "records"].forEach((k) => {
      if (!Array.isArray(base[k])) return;
      aninhou = true;
      base[k].forEach((row) => this.empurrarCredor(row, seen, items));
    });
    const name = this.nomeCredor(base);
    if (!name) {
      if (aninhou) return;
      Object.keys(base).forEach((k) => {
        const v = base[k];
        if (v && typeof v === "object" && this.nomeCredor(v)) this.empurrarCredor(v, seen, items);
      });
      return;
    }
    const id = this.fold(name);
    if (!id || seen[id]) return;
    seen[id] = true;
    const label = name.toUpperCase();
    items.push({ id: id, name: label, label: label });
  },

  // Base de credores do Sienge no Supabase (sienge_creditors; só as colunas do nome). A coleção antiga "creditors"
  // não foi migrada. O nome *Firebase ficou por compatibilidade.
  async lerCredoresFirebase() {
    const items = [];
    const seen = {};
    if (!window.DadosFinanceiro) return items;
    try {
      const lista = await window.DadosFinanceiro.tabela("sienge_creditors").listar({ colunas: "id, name, trade_name" });
      lista.forEach((d) => this.empurrarCredor(d || {}, seen, items));
    } catch (e) {}
    return items;
  },

  async lerCredoresSienge(onParcial) {
    if (typeof window.siengeFetchWithRetry !== "function") return [];
    const items = [];
    const seen = {};
    const limit = 200;
    let offset = 0;
    for (let page = 0; page < 40; page++) {
      let res = null;
      try {
        res = await window.siengeFetchWithRetry("/creditors?limit=" + limit + "&offset=" + offset, 1);
      } catch (e) { break; }
      const lote = (res && (res.results || res.resultSet || res.data)) || [];
      if (!lote.length) break;
      this.empurrarCredor(lote, seen, items);
      if (typeof onParcial === "function") onParcial(items.slice());
      if (lote.length < limit) break;
      offset += limit;
    }
    return items;
  },

  async carregarCatalogoCredores() {
    if (ComprasPrevisoesApp._credPromise) {
      this._credCarregando = !(this._credCatalogo && this._credCatalogo.length);
      if (typeof this.paintFilters === "function") this.paintFilters();
      try { await ComprasPrevisoesApp._credPromise; } catch (e) {}
      this._credCarregando = false;
      this._credCatalogo = ComprasPrevisoesApp._credCatalogo || this._credCatalogo || [];
      if (typeof this.paintFilters === "function") this.paintFilters();
      return;
    }
    if (this._credCatalogo && this._credCatalogo.length) return;
    const compartilhado = ComprasPrevisoesApp._credCatalogo;
    if (compartilhado && compartilhado.length) {
      this._credCatalogo = compartilhado;
      if (typeof this.paintFilters === "function") this.paintFilters();
      return;
    }
    const self = this;
    const publicar = (items, carregando) => {
      const lista = (items || []).slice().sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
      ComprasPrevisoesApp._credCatalogo = lista;
      self._credCatalogo = lista;
      self._credCarregando = !!carregando && !lista.length;
      if (typeof self.paintFilters === "function") self.paintFilters();
    };
    this._credCarregando = true;
    publicar([], true);
    const job = (async function () {
      let items = await self.lerCredoresFirebase();
      if (items.length) return items;
      items = await self.lerCredoresSienge((parcial) => publicar(parcial, true));
      return items;
    })();
    ComprasPrevisoesApp._credPromise = job;
    try {
      const items = await job;
      publicar(items, false);
    } catch (e) {
      this._credCarregando = false;
      if (typeof this.paintFilters === "function") this.paintFilters();
    } finally {
      ComprasPrevisoesApp._credPromise = null;
    }
  },

  async garantirEmpreendimentos() {
    const list = (window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || [];
    if (list.length) return;
    if (!window.SiengeApiService || typeof SiengeApiService.getCostCenters !== "function") return;
    try {
      const loaded = await SiengeApiService.getCostCenters();
      if (window.AppState && Array.isArray(loaded) && loaded.length) AppState.cachedCostCenters = loaded;
      if ((this.state.ccIds || []).length) this.aplicarEmpresasDosCentros();
      if (!this.state.openCc && typeof this.paintFilters === "function") this.paintFilters();
    } catch (e) {}
  },

  deptItems() {
    const access = this.accessibleDepartments();
    if (access) return access;
    return this.uniqueItems(this.scopedRows(), (r) => this.fold(r.departamento), (r) => r.departamento.toUpperCase());
  },

  empresaDoCentro(c) {
    if (!c) return "";
    const company = c.company;
    const raw = c.idCompany != null && c.idCompany !== "" ? c.idCompany
      : (c.companyId != null && c.companyId !== "" ? c.companyId
        : (company && typeof company === "object" && company.id != null ? company.id
          : (company != null && company !== "" && typeof company !== "object" ? company : "")));
    return raw === "" || raw == null ? "" : String(raw);
  },

  empresasDosCentros(ccIds) {
    const wanted = new Set((ccIds || []).map(String));
    const found = {};
    if (!wanted.size) return [];
    const list = (window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || [];
    list.forEach((c) => {
      const id = String((c && (c.id || c.code)) || "");
      if (!wanted.has(id)) return;
      const emp = this.empresaDoCentro(c);
      if (emp) found[emp] = true;
    });
    this.scopedRows().forEach((r) => {
      if (wanted.has(String(r.ccId || "")) && r.companyId) found[String(r.companyId)] = true;
    });
    return Object.keys(found);
  },

  aplicarEmpresasDosCentros() {
    const cc = (this.state.ccIds || []).map(String).filter(Boolean);
    const todos = this.centrosDaEmpresa([]);
    const todosIds = new Set(todos.map((x) => String(x.id)));
    const escolheuTodos = cc.length && todos.length && cc.length >= todos.length && cc.every((id) => todosIds.has(id));
    if (!cc.length || escolheuTodos) {
      if (this.state.empPelosCentros) this.state.companyIds = [];
      this.state.empPelosCentros = false;
      return;
    }
    const empresas = this.empresasDosCentros(cc);
    if (!empresas.length) return;
    this.state.companyIds = empresas;
    this.state.empPelosCentros = true;
  },

  aposFiltro(key) {
    if (key === "companyIds") {
      this.state.empPelosCentros = false;
      this.podarCentrosForaDaEmpresa();
    }
    if (key === "ccIds") this.aplicarEmpresasDosCentros();
  },

  centrosDaEmpresa(companyIds) {
    const list = (window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || [];
    const emp = companyIds instanceof Set ? companyIds : new Set((companyIds || []).map(String));
    const comEmpresa = emp.size ? list.filter((c) => ComprasPrevisoesApp.empresaDoCentro(c)) : list;
    const base = !emp.size || !comEmpresa.length
      ? list
      : list.filter((c) => emp.has(ComprasPrevisoesApp.empresaDoCentro(c)));
    return base.map((c) => {
      const id = String(c.id || c.code || "");
      const name = String(c.name || c.nome || "").toUpperCase();
      return { id: id, name: name, label: id ? id + " - " + name : name };
    }).filter((x) => x.id).sort((a, b) => String(a.label).localeCompare(String(b.label), "pt-BR"));
  },

  ccItems() {
    const emp = this.state.empPelosCentros ? new Set() : new Set((this.state.companyIds || []).map(String));
    const rows = this.scopedRows().filter((r) => !emp.size || emp.has(String(r.companyId || "")));
    const fromRows = this.uniqueItems(rows, (r) => r.ccId, (r) => {
      const name = String(r.ccNome || "").toUpperCase();
      return r.ccId ? r.ccId + " - " + name : name;
    });
    if (fromRows.length) return fromRows;
    return ComprasPrevisoesApp.centrosDaEmpresa(emp);
  },

  podarCentrosForaDaEmpresa() {
    const ok = {};
    this.ccItems().forEach((x) => { ok[String(x.id)] = true; });
    this.state.ccIds = (this.state.ccIds || []).filter((id) => ok[String(id)]);
  },

  rowGroup(r) {
    if (r.substituido) return this.GROUPS.SUBSTITUIDOS;
    if (r.pago) return this.GROUPS.PAGOS;
    const today = this.isoToday();
    if (r.vencimento && r.vencimento < today) return this.GROUPS.VENCIDOS;
    const minDue = this.minLaunchDue();
    if (r.vencimento && minDue && r.vencimento < minDue) return this.GROUPS.PRAZO;
    return this.GROUPS.AVENCER;
  },

  groupMeta(group) {
    const map = {
      vencidos: { label: "Vencidos", bg: "#fee2e2", color: "#991b1b", order: 1 },
      prazo: { label: "Prazo insuficiente para lançar", bg: "#ffedd5", color: "#9a3412", order: 2 },
      avencer: { label: "A vencer", bg: "#ecfdf5", color: "#047857", order: 3 },
      substituidos: { label: "Substituídos (PRV / PRVR / PRVC)", bg: "#e0e7ff", color: "#3730a3", order: 4 },
      pagos: { label: "Pagos", bg: "#f1f5f9", color: "#475569", order: 5 }
    };
    return map[group] || map.avencer;
  },

  applyFilters() {
    const emp = new Set((this.state.companyIds || []).map(String));
    const cred = new Set((this.state.creditorIds || []).map(String));
    const cc = new Set((this.state.ccIds || []).map(String));
    const qTitulo = this.fold(this.state.qTitulo).replace(/\s+/g, "");
    const qCredor = this.fold(this.state.qCredor);
    const status = this.state.status;
    const start = this.state.startDate || "";
    const end = this.state.endDate || "";
    this.cruzarNotas();
    this.state.shown = this.scopedRows().filter((r) => {
      if (emp.size && !emp.has(String(r.companyId))) return false;
      if (cc.size && !cc.has(String(r.ccId))) return false;
      if (cred.size && !cred.has(this.fold(r.credor))) return false;
      if (!this.rowMatchesDepartment(r)) return false;
      if (start && r.vencimento && r.vencimento < start) return false;
      if (end && r.vencimento && r.vencimento > end) return false;
      if (status === "aberto" && (r.pago || r.substituido)) return false;
      if (status === "pago" && !r.pago) return false;
      if (status === "substituido" && !r.substituido) return false;
      if (status === "nf" && !r.nfRec) return false;
      if (qTitulo) {
        const blob = this.fold([r.titulo, r.documento, r.parcela].join("")).replace(/\s+/g, "");
        if (blob.indexOf(qTitulo) < 0) return false;
      }
      if (qCredor && this.fold(r.credor).indexOf(qCredor) < 0) return false;
      r.virouNota = this.titleHasNota(r.titulo);
      r.grupo = this.rowGroup(r);
      return true;
    }).sort((a, b) => {
      const ga = this.groupMeta(a.grupo).order;
      const gb = this.groupMeta(b.grupo).order;
      if (ga !== gb) return ga - gb;
      return String(a.vencimento).localeCompare(String(b.vencimento))
        || String(a.credor).localeCompare(String(b.credor), "pt-BR")
        || String(a.titulo).localeCompare(String(b.titulo));
    });
    // Card clicado: os cards somam a lista sem o card; a tabela mostra só as previsões do card.
    this.state.base = this.state.shown;
    const card = this.state.card;
    if (card) this.state.shown = this.state.base.filter((r) => this.rowNoCard(r, card));
  },

  rowNoCard(r, card) {
    if (card === "nf") return !!r.nfRec;
    return r.grupo === card;
  },

  /** Card clicado: filtra a lista pelas previsões dele (clicar de novo, ou em Títulos/Total, tira o filtro). */
  filtrarCard(card) {
    if (!this.state.consulted || this.state.loading) return;
    const s = this.state;
    s.card = !card || s.card === card ? "" : card;
    // Substituídos só existem fora de "Em aberto": troca a situação para Todos.
    if (s.card === this.GROUPS.SUBSTITUIDOS && (s.status === "aberto" || s.status === "pago" || s.status === "nf")) s.status = "todos";
    if (s.card === this.GROUPS.PAGOS && s.status !== "pago" && s.status !== "todos") s.status = "todos";
    this.applyFilters();
    this.renderPage();
  },

  /* ---------- notas fiscais recebidas (XML da NF-e) ----------
   * As notas são as mesmas da tela Cartão de crédito › Notas fiscais recebidas (importar numa vale para a outra).
   * Cada nota é ligada à previsão em aberto do mesmo fornecedor e da mesma empresa com o mesmo valor: o total da nota
   * ou o de uma parcela do boleto (duplicata). Fornecedor igual com outro valor aparece como "outro valor".
   */
  notasApp() {
    return window.CartaoConciliacaoApp && typeof window.CartaoConciliacaoApp.notasEstado === "function" ? window.CartaoConciliacaoApp : null;
  },

  garantirNotas() {
    const a = this.notasApp();
    if (!a || a.notasEstado().lido || this._lendoNotas) return;
    this._lendoNotas = true;
    a.carregarNotas().then(() => {
      this._lendoNotas = false;
      this.carregarCredoresDasNotas();
      if (this.state.consulted && !this.state.loading) { this.applyFilters(); this.renderList(); }
      this.renderNotasInfo();
    });
  },

  /** Códigos de credor do Sienge por CNPJ (guardados neste navegador): { cnpj: ["123", ...] }, [] = não cadastrado. */
  CRED_CNPJ_LS: "crm_cprev_credor_cnpj_v1",
  /** "Outro valor": diferença máxima entre a nota e a previsão (10%). */
  NF_DIF_MAX: 0.10,

  credPorCnpj() {
    if (!this._credCnpj) {
      try { this._credCnpj = JSON.parse(localStorage.getItem(this.CRED_CNPJ_LS) || "{}") || {}; } catch (e) { this._credCnpj = {}; }
    }
    return this._credCnpj;
  },

  /**
   * Base de credores do Sienge guardada no Integra (sienge_creditors): CNPJ de cada código de credor, para ligar a
   * nota pela raiz do CNPJ (pedido na filial, nota da matriz, ou o contrário). Lida uma vez por sessão.
   */
  async carregarBaseCredores() {
    if (this._credBase || this._lendoCredBase || !window.DadosFinanceiro) return;
    this._lendoCredBase = true;
    try {
      const lista = await window.DadosFinanceiro.tabela("sienge_creditors").listar({ colunas: "id, cnpj" });
      const porId = {};
      const cnpjs = new Set();
      lista.forEach((c) => {
        const d = String((c && c.cnpj) || "").replace(/\D/g, "");
        if (c && c.id != null && d.length === 14) { porId[String(c.id)] = d; cnpjs.add(d); }
      });
      this._credBase = { porId, cnpjs };
    } catch (e) {
      console.warn("[Follow-up de previsões] base de credores", e);
      this._credBase = { porId: {}, cnpjs: new Set() };
    }
    this._lendoCredBase = false;
    if (this.state.consulted && !this.state.loading) { this.applyFilters(); this.renderList(); }
  },

  /** Procura no Sienge o credor de cada CNPJ emitente das notas (só os ainda não procurados) e refaz o cruzamento. */
  async carregarCredoresDasNotas() {
    const a = this.notasApp();
    if (!a || this._buscandoCnpj || typeof window.siengeFetchWithRetry !== "function") return;
    const mapa = this.credPorCnpj();
    await this.carregarBaseCredores();
    const naBase = (this._credBase && this._credBase.cnpjs) || new Set();
    const faltam = [...new Set((a.notasEstado().lista || []).map((n) => String(n.cnpj || "").replace(/\D/g, "")).filter((d) => d && !mapa[d] && !naBase.has(d)))];
    if (!faltam.length) return;
    this._buscandoCnpj = true;
    this.renderNotasInfo();
    const buscar = async (doc) => {
      try {
        const r = await window.siengeFetchWithRetry("/creditors?cnpj=" + doc + "&limit=20", 3);
        const lista = (r && (r.results || r.data)) || (Array.isArray(r) ? r : []);
        const dig = (x) => String(x.cnpj || x.cnpjNumber || x.cpf || "").replace(/\D/g, "");
        mapa[doc] = lista.filter((x) => x && x.id != null && dig(x) === doc).map((x) => String(x.id));
      } catch (e) {
        console.warn("[Follow-up de previsões] credor do CNPJ", doc, e);
      }
    };
    for (let i = 0; i < faltam.length; i += 4) await Promise.all(faltam.slice(i, i + 4).map(buscar));
    try { localStorage.setItem(this.CRED_CNPJ_LS, JSON.stringify(mapa)); } catch (e) {}
    this._buscandoCnpj = false;
    if (this.state.consulted && !this.state.loading) { this.applyFilters(); this.renderList(); }
    this.renderNotasInfo();
  },

  async importarNotas(input) {
    const a = this.notasApp();
    const arquivos = input && input.files ? [...input.files] : [];
    if (input) input.value = "";
    if (!a || !arquivos.length) return;
    this.state.nfLendo = true;
    this.state.nfMsg = null;
    this.renderNotasInfo();
    await a.carregarNotas();
    this.state.nfMsg = await a.importarNotas(arquivos);
    this.state.nfLendo = false;
    if (this.state.consulted && !this.state.loading) { this.applyFilters(); this.renderList(); }
    this.renderNotasInfo();
    this.carregarCredoresDasNotas();
  },

  /** Marca nas linhas (r.nfRec) a nota recebida de cada parcela de previsão em aberto. */
  cruzarNotas() {
    const a = this.notasApp();
    const rows = this.state.allRows || [];
    rows.forEach((r) => { r.nfRec = null; });
    const notas = a ? a.notasEstado().lista || [] : [];
    this._cruzNf = { notas: notas.length, ligadas: 0, outroValor: 0, usadas: new Set() };
    if (!notas.length || !rows.length) return;
    // Uma entrada por parcela (a mesma parcela se repete por departamento/centro de custo).
    const parcelas = new Map();
    rows.forEach((r) => {
      if (r.pago || r.substituido) return;
      const k = r.titulo + "|" + r.parcela;
      if (!parcelas.has(k)) parcelas.set(k, { k, r, valor: Math.round((Number(r.valor) || 0) * 100), linhas: [] });
      parcelas.get(k).linhas.push(r);
    });
    const lista = [...parcelas.values()];
    const nomeCache = new Map();
    const nome = (n, credor) => {
      const k = n.chave + "|" + credor;
      if (!nomeCache.has(k)) nomeCache.set(k, a.parecido(n.emitente + " " + (n.razao || ""), credor));
      return nomeCache.get(k);
    };
    // Fornecedor: o credor da previsão tem o CNPJ do emitente da nota (cadastro do Sienge). Sem CNPJ procurado ainda
    // ou emitente sem cadastro de credor: só pelo nome quase igual, e nunca para "outro valor".
    const mapaCnpj = this.credPorCnpj();
    // Raiz do CNPJ (8 primeiros dígitos) igual = mesma empresa, matriz ou filial.
    const base = this._credBase || { porId: {}, cnpjs: new Set() };
    const credor = (n, p) => {
      const dn = String(n.cnpj || "").replace(/\D/g, "");
      const id = String(p.r.creditorId || "");
      const ids = mapaCnpj[dn];
      if (id && ids && ids.indexOf(id) >= 0) return "cnpj";
      const dc = id ? base.porId[id] : "";
      if (dc) {
        if (dc === dn) return "cnpj";
        return dn.length === 14 && dc.slice(0, 8) === dn.slice(0, 8) ? "raiz" : "";
      }
      if ((ids && ids.length) || base.cnpjs.has(dn)) return "";
      return nome(n, p.r.credor) >= 0.8 ? "nome" : "";
    };
    const empCache = new Map();
    const empresaOk = (n, p) => {
      if (!empCache.has(n.destino)) empCache.set(n.destino, a.empresaDoCnpj(n.destino));
      const emp = empCache.get(n.destino);
      return !emp || String(emp) === String(p.r.companyId);
    };
    // 1) Mesmo valor: total da nota ou parcela do boleto.
    const pares = [];
    notas.forEach((n) => {
      const partes = (n.dup && n.dup.length > 1 ? n.dup.map((d) => ({ v: d.v, venc: d.venc, dup: d })) : [])
        .concat([{ v: n.valor, venc: (n.dup && n.dup.length === 1 && n.dup[0].venc) || "", dup: null }]);
      partes.forEach((pt, i) => {
        lista.forEach((p) => {
          if (Math.abs(p.valor - pt.v) > 1 || !empresaOk(n, p)) return;
          const forn = credor(n, p);
          if (!forn) return;
          const sim = forn === "nome" ? nome(n, p.r.credor) : (forn === "cnpj" ? 1 : 0.9);
          // Data: vencimento do boleto perto do vencimento da previsão; sem boleto, nota emitida até 120 dias antes.
          const dias = pt.venc ? a.difDias(pt.venc, p.r.vencimento) : a.difDias(n.data, p.r.vencimento);
          if (pt.venc ? dias > 45 : (n.data > a.somarDias(p.r.vencimento, 30) || dias > 120)) return;
          pares.push({ n, p, pt, parte: n.chave + "#" + i, nota: dias + (1 - sim) * 30 });
        });
      });
    });
    pares.sort((x, y) => x.nota - y.nota);
    const usadas = new Set();
    const notaUsada = new Set();
    pares.forEach((x) => {
      if (x.p.nf || usadas.has(x.parte)) return;
      // Nota casada pelo total não casa de novo por parcela (e vice-versa).
      const pelaParcela = !!x.pt.dup;
      if (notaUsada.has(x.n.chave + (pelaParcela ? "|total" : "|parc"))) return;
      usadas.add(x.parte);
      notaUsada.add(x.n.chave + (pelaParcela ? "|parc" : "|total"));
      const como = credor(x.n, x.p);
      x.p.nf = { n: x.n, dup: x.pt.dup, outroValor: false, peloNome: como === "nome", pelaRaiz: como === "raiz" };
    });
    // 1b) Soma de previsões: uma nota (ou uma parcela do boleto) atende duas ou mais previsões do mesmo fornecedor
    // (mesmo CNPJ ou raiz) que, somadas, dão o valor dela. Fica a combinação com menos previsões e datas mais perto.
    notas.forEach((n) => {
      const partes = (n.dup && n.dup.length > 1 ? n.dup.map((d) => ({ v: d.v, venc: d.venc, dup: d })) : [])
        .concat([{ v: n.valor, venc: (n.dup && n.dup.length === 1 && n.dup[0].venc) || "", dup: null }]);
      partes.forEach((pt, i) => {
        const pelaParcela = !!pt.dup;
        if (usadas.has(n.chave + "#" + i) || notaUsada.has(n.chave + (pelaParcela ? "|total" : "|parc"))) return;
        if (!pelaParcela && notaUsada.has(n.chave + "|total")) return;
        const dist = (p) => (pt.venc ? a.difDias(pt.venc, p.r.vencimento) : a.difDias(n.data, p.r.vencimento));
        const pool = lista.filter((p) => {
          if (p.nf || p.valor <= 0 || p.valor >= pt.v || !empresaOk(n, p)) return false;
          const forn = credor(n, p);
          if (forn !== "cnpj" && forn !== "raiz") return false;
          const d = dist(p);
          return pt.venc ? d <= 45 : !(n.data > a.somarDias(p.r.vencimento, 30) || d > 120);
        }).sort((x, y) => dist(x) - dist(y)).slice(0, 20);
        if (pool.length < 2) return;
        const combos = a.combinacoes(pt.v, pool, 1);
        if (!combos.length) return;
        const peso = (c) => c.length * 1000 + c.reduce((t, p) => t + dist(p), 0);
        const melhor = combos.sort((x, y) => peso(x) - peso(y))[0];
        usadas.add(n.chave + "#" + i);
        notaUsada.add(n.chave + (pelaParcela ? "|parc" : "|total"));
        melhor.forEach((p) => {
          p.nf = { n, dup: pt.dup, outroValor: false, soma: melhor.length, pelaRaiz: credor(n, p) === "raiz" };
        });
      });
    });
    // 2) Mesmo fornecedor, outro valor (previsão estimada): a parcela de vencimento mais perto, se a nota ficou sem par.
    notas.forEach((n) => {
      if (notaUsada.has(n.chave + "|total") || notaUsada.has(n.chave + "|parc")) return;
      let melhor = null;
      lista.forEach((p) => {
        if (p.nf || !empresaOk(n, p)) return;
        const forn = credor(n, p);
        if (forn !== "cnpj" && forn !== "raiz") return;
        // Valor muito diferente não liga: a nota pode ficar até 10% acima ou abaixo da previsão.
        if (!p.valor || Math.abs(n.valor - p.valor) > p.valor * this.NF_DIF_MAX) return;
        if (n.data > a.somarDias(p.r.vencimento, 30)) return;
        const dias = a.difDias(n.data, p.r.vencimento);
        if (dias > 90) return;
        if (!melhor || dias < melhor.dias) melhor = { p, dias };
      });
      if (melhor) melhor.p.nf = { n, dup: null, outroValor: true, pelaRaiz: credor(n, melhor.p) === "raiz" };
    });
    lista.forEach((p) => {
      if (!p.nf) return;
      if (p.nf.outroValor) this._cruzNf.outroValor++; else this._cruzNf.ligadas++;
      this._cruzNf.usadas.add(p.nf.n.chave);
      p.linhas.forEach((r) => { r.nfRec = p.nf; });
    });
  },

  nfTagHtml(r) {
    const x = r.nfRec;
    const a = this.notasApp();
    if (!x || !a) return "";
    const n = x.n;
    const brl = (c) => a.brl(c);
    const dica = "NF " + n.numero + " emitida em " + a.dataBr(n.data) + " · " + n.emitente + " · CNPJ " + n.cnpj
      + (x.soma ? "\nA nota atende " + x.soma + " previsões que, somadas, dão o valor dela" : "")
      + (x.pelaRaiz ? "\nMesma raiz do CNPJ do credor da previsão (matriz/filial)" : "")
      + "\nValor da nota: " + brl(n.valor)
      + (x.dup ? "\nParcela " + x.dup.n + " do boleto: " + brl(x.dup.v) + " · venc. " + a.dataBr(x.dup.venc) : "")
      + (x.outroValor ? "\nValor da previsão: " + brl(Math.round((Number(r.valor) || 0) * 100)) + " (diferente da nota)" : "")
      + "\nA nota já chegou: trocar a previsão pelo título no Sienge.";
    return `<span class="cprev-tag ${x.outroValor ? "" : "cprev-tag-fiscal"}" title="${this.esc(dica)}">NF ${this.esc(n.numero)} recebida${x.outroValor ? " · outro valor" : ""}</span>`;
  },

  /**
   * Compras dos cartões corporativos (Clara, Itaú Moura Leite, Itaú Terras de Itu): fatura atual e faturas fechadas
   * desde a nota mais antiga guardada. Lidas uma vez por sessão, quando a tela "Com NF recebida" abre.
   */
  async carregarComprasCartoes() {
    if (this._comprasCartao || this._lendoCompras || !window.CARTOES_CONCILIACAO) return;
    const a = this.notasApp();
    this._lendoCompras = true;
    const datas = ((a && a.notasEstado().lista) || []).map((n) => n.data).filter(Boolean).sort();
    const desde = datas.length ? datas[0] : "";
    const compras = [];
    for (const k of Object.keys(window.CARTOES_CONCILIACAO)) {
      const c = window.CARTOES_CONCILIACAO[k];
      const app = window[c.app];
      if (!app) continue;
      try {
        if (!app.state.carregado && !app.state.carregando) await app.carregar();
        const faturas = [];
        if (app.state.fatura) faturas.push(app.state.fatura);
        // Fechadas: a que vence depois da nota mais antiga (com folga de 45 dias para o corte).
        const fechs = (app.state.fechamentos || []).filter((f) => f.vencimento && (!desde || f.vencimento >= desde)).slice(0, 8);
        const docs = await Promise.all(fechs.map((f) => app.lerDoc(app.docFechamento(f.vencimento))));
        docs.forEach((d) => { if (d && d.fatura) faturas.push(d.fatura); });
        const vistas = new Set();
        faturas.forEach((f) => {
          (f.linhas || []).forEach((l) => {
            if (!l || l.tipo !== "compra" || l.ausente || !(l.valor > 0)) return;
            const id = k + "|" + (f.vencimento || "") + "|" + l.id;
            if (vistas.has(id)) return;
            vistas.add(id);
            compras.push({ id, cartao: k, rotulo: c.rotulo, app, vencimento: f.vencimento || "", data: l.data || "", valor: l.valor, iof: l.iof || 0,
              estabelecimento: l.estabelecimento || "", portador: l.portador || "", final: l.final || "" });
          });
        });
      } catch (e) {
        console.warn("[Follow-up de previsões] compras do cartão " + c.rotulo, e);
      }
    }
    this._comprasCartao = compras;
    this._lendoCompras = false;
    if (this.state.consulted && !this.state.loading && this.state.card === "nf") this.renderList();
  },

  /**
   * Notas sem previsão × compras do cartão: mesmo valor (ou valor + IOF), até 5 dias de diferença, cartão que atende a
   * empresa da nota. Uma compra para uma nota; vence a de data mais perto e estabelecimento mais parecido.
   */
  notasNoCartao(notas) {
    const a = this.notasApp();
    const compras = this._comprasCartao || [];
    const porNota = {};
    if (!a || !compras.length) return porNota;
    const pares = [];
    notas.forEach((n) => {
      const emp = a.empresaDoCnpj(n.destino);
      compras.forEach((l) => {
        if (Math.abs(l.valor - n.valor) > 1 && Math.abs(l.valor + l.iof - n.valor) > 1) return;
        if (emp && typeof l.app.atendeEmpresa === "function" && !l.app.atendeEmpresa(l.app.cfgDe(l.cartao), emp)) return;
        const dias = a.difDias(l.data, n.data);
        if (dias > 5) return;
        pares.push({ n, l, nota: dias + (1 - a.parecido(l.estabelecimento, n.emitente + " " + (n.razao || ""))) * 2 });
      });
    });
    pares.sort((x, y) => x.nota - y.nota);
    const usadas = new Set();
    pares.forEach((p) => {
      if (porNota[p.n.chave] || usadas.has(p.l.id)) return;
      usadas.add(p.l.id);
      porNota[p.n.chave] = p.l;
    });
    return porNota;
  },

  /**
   * Card "Com NF recebida": cada previsão ao lado da nota que casou com ela (como a aba de notas do Cartão de crédito)
   * e, embaixo, as notas recebidas que não acharam previsão.
   */
  nfTelaHtml(rows) {
    const a = this.notasApp();
    if (!a) return `<div class="tvig-empty">As notas recebidas não carregaram. Recarregue a página.</div>`;
    const pagTxt = (n) => (n.pag || []).map((x) => a.PAG_NFE[x] || x).join(", ") || "—";
    const brl = (c) => a.brl(c);
    // Uma linha por parcela (a mesma parcela se repete por departamento).
    const vistas = new Set();
    const linhas = rows.filter((r) => {
      const k = r.titulo + "|" + r.parcela;
      if (vistas.has(k)) return false;
      vistas.add(k);
      return true;
    });
    const tituloGrupo = {};
    linhas.forEach((r) => {
      const t = tituloGrupo[r.grupo] || (tituloGrupo[r.grupo] = { n: 0, v: 0 });
      t.n++;
      t.v += Number(r.valor) || 0;
    });
    let ultimo = null;
    const corpo = linhas.map((r) => {
      const x = r.nfRec;
      const n = x.n;
      let grupo = "";
      if (r.grupo !== ultimo) {
        ultimo = r.grupo;
        const t = tituloGrupo[r.grupo];
        grupo = `<tr class="docs-obra"><td colspan="9">${this.esc(this.groupMeta(r.grupo).label)} · ${t.n} previsão(ões) · ${this.esc(this.money(t.v))}</td></tr>`;
      }
      const raiz = x.pelaRaiz ? `<br><small title="O CNPJ do credor da previsão e o do emitente da nota têm a mesma raiz (matriz e filial).">matriz/filial</small>` : "";
      const cruz = x.outroValor ? `<span class="cprev-tag" style="margin:0;">Outro valor</span>${raiz}`
        : `<span class="cprev-tag cprev-tag-fiscal" style="margin:0;" title="${x.peloNome ? "Emitente sem cadastro de credor com este CNPJ no Sienge: ligado pelo nome. Confira." : "Credor da previsão com o mesmo CNPJ do emitente da nota."}">${x.soma ? "Soma de " + x.soma + " previsões" + (x.dup ? " · parcela do boleto" : "") : (x.dup ? "Parcela do boleto" : "Mesmo valor")}${x.peloNome ? " · pelo nome" : ""}</span>${raiz}`;
      const ccLabel = (r.ccId ? r.ccId + " - " : "") + (r.ccNome || "");
      const boleto = x.dup ? `parcela ${this.esc(x.dup.n)}${n.dup && n.dup.length ? "/" + String(n.dup.length).padStart(3, "0") : ""}: ${this.esc(brl(x.dup.v))} · venc. ${this.esc(a.dataBr(x.dup.venc))}`
        : (n.dup && n.dup.length === 1 ? "boleto venc. " + this.esc(a.dataBr(n.dup[0].venc)) : "");
      return grupo + `<tr class="is-clicavel" tabindex="0" role="button" onclick="ComprasPrevisoesApp.openParcelas('${this.esc(r.titulo)}')"
          onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();ComprasPrevisoesApp.openParcelas('${this.esc(r.titulo)}');}">
        <td class="is-center">${this.esc(this.fmtDate(r.vencimento))}</td>
        <td class="is-center" title="${this.esc(r.docId + " " + (r.documento || ""))}">${this.esc(r.titulo)}/${this.esc(r.parcela || "—")}</td>
        <td style="white-space:normal;" title="${this.esc(ccLabel)}">${this.esc(r.credor || "—")}<br><small>${this.esc(ccLabel)}</small></td>
        <td class="is-right">${this.esc(this.money(r.valor))}</td>
        <td class="is-center">${this.esc(n.numero)}<br><small>${this.esc(a.dataBr(n.data))}</small></td>
        <td style="white-space:normal;" title="${this.esc((n.razao ? n.razao + " · " : "") + "CNPJ " + n.cnpj + (n.produto ? " · " + n.produto : ""))}">${this.esc(n.emitente)}${n.produto ? `<br><small>${this.esc(n.produto)}${n.itens > 1 ? " e mais " + (n.itens - 1) : ""}</small>` : ""}</td>
        <td class="is-right" style="white-space:normal;">${this.esc(brl(n.valor))}${boleto ? `<br><small>${boleto}</small>` : ""}</td>
        <td style="white-space:normal;">${this.esc(pagTxt(n))}</td>
        <td class="is-center">${cruz}</td>
      </tr>`;
    }).join("");
    const tabela = (cols, cab, corpoHtml, vazio, nCols) => `<div class="cc-scroll" style="max-height:none;">
        <table class="cc-table cprev-nf-table"><colgroup>${cols}</colgroup>
          <thead><tr>${cab}</tr></thead>
          <tbody>${corpoHtml || `<tr><td colspan="${nCols}" style="text-align:center;white-space:normal;">${vazio}</td></tr>`}</tbody>
        </table></div>`;
    const prevHtml = tabela(
      `<col style="width:82px"><col style="width:90px"><col><col style="width:100px"><col style="width:82px"><col><col style="width:150px"><col style="width:120px"><col style="width:120px">`,
      `<th class="is-center">Venc. previsão</th><th class="is-center">Título/Parc.</th><th>Credor da previsão</th><th class="is-right">Valor previsão</th>
       <th class="is-center">NF / emissão</th><th>Emitente da nota</th><th class="is-right">Valor da nota</th><th>Pagamento na nota</th><th class="is-center">Cruzamento</th>`,
      corpo, "Nenhuma previsão em aberto com NF recebida neste filtro.", 9);
    // Notas que não acharam previsão (das empresas do filtro, quando dá para saber pelo CNPJ).
    const emp = new Set((this.state.companyIds || []).map(String));
    const usadas = (this._cruzNf && this._cruzNf.usadas) || new Set();
    const sobra = (a.notasEstado().lista || []).filter((n) => {
      if (usadas.has(n.chave)) return false;
      if (!emp.size) return true;
      const e = a.empresaDoCnpj(n.destino);
      return !e || emp.has(String(e));
    }).sort((x, y) => String(y.data).localeCompare(String(x.data)) || String(x.emitente).localeCompare(String(y.emitente)));
    if (!this._comprasCartao) this.carregarComprasCartoes();
    const noCartao = this.notasNoCartao(sobra);
    const cartaoHtml = (n) => {
      const l = noCartao[n.chave];
      if (!l) return this._comprasCartao ? `<small>Sem compra nos cartões</small>` : `<small>Procurando nas faturas…</small>`;
      const quem = l.portador && !/^não informado$/i.test(l.portador) ? l.portador : "";
      return `<strong>Cartão corporativo ${this.esc(l.rotulo)}</strong>${quem ? `<br>${this.esc(quem)}` : ""}<br><small>${l.final ? "•••• " + this.esc(l.final) + " · " : ""}compra ${this.esc(a.dataBr(l.data))} · ${this.esc(l.estabelecimento)}${l.vencimento ? " · fatura venc. " + this.esc(a.dataBr(l.vencimento)) : ""}</small>`;
    };
    const linhaSobra = (n) => {
      const bol = (n.dup || []).map((d) => d.n + ": " + brl(d.v) + " · venc. " + a.dataBr(d.venc)).join("<br>");
      return `<tr>
        <td class="is-center">${this.esc(a.dataBr(n.data))}</td>
        <td class="is-center">${this.esc(n.numero)}</td>
        <td style="white-space:normal;" title="${this.esc((n.razao ? n.razao + " · " : "") + "CNPJ " + n.cnpj)}">${this.esc(n.emitente)}${n.produto ? `<br><small>${this.esc(n.produto)}${n.itens > 1 ? " e mais " + (n.itens - 1) : ""}</small>` : ""}</td>
        <td class="is-right">${this.esc(brl(n.valor))}</td>
        <td style="white-space:normal;"><small>${bol ? this.esc(bol).replace(/&lt;br&gt;/g, "<br>") : "—"}</small></td>
        <td style="white-space:normal;">${this.esc(pagTxt(n))}</td>
        <td style="white-space:normal;">${cartaoHtml(n)}</td>
      </tr>`;
    };
    // Primeiro as pagas no cartão corporativo, depois as sem compra no cartão.
    const doCartao = sobra.filter((n) => noCartao[n.chave]);
    const semCartao = sobra.filter((n) => !noCartao[n.chave]);
    const soma = (l) => l.reduce((t, n) => t + n.valor, 0);
    const sobraCorpo = (doCartao.length ? `<tr class="docs-obra"><td colspan="7">Pagas no cartão corporativo · ${doCartao.length} nota(s) · ${this.esc(brl(soma(doCartao)))}</td></tr>` + doCartao.map(linhaSobra).join("") : "")
      + (semCartao.length ? `<tr class="docs-obra"><td colspan="7">${this._comprasCartao ? "Sem compra nos cartões" : "Procurando nas faturas dos cartões…"} · ${semCartao.length} nota(s) · ${this.esc(brl(soma(semCartao)))}</td></tr>` + semCartao.map(linhaSobra).join("") : "");
    const sobraHtml = tabela(
      `<col style="width:82px"><col style="width:80px"><col><col style="width:100px"><col style="width:190px"><col style="width:120px"><col style="width:240px">`,
      `<th class="is-center">Emissão</th><th class="is-center">NF</th><th>Emitente</th><th class="is-right">Valor</th><th>Boleto (parcelas)</th><th>Pagamento na nota</th><th>Cartão corporativo</th>`,
      sobraCorpo, "Todas as notas recebidas acharam previsão.", 7);
    const totalSobra = sobra.reduce((t, n) => t + n.valor, 0);
    return `<p class="cprev-hint">Previsões em aberto com a nota recebida do mesmo fornecedor e empresa. <strong>Mesmo valor</strong>: total da nota igual ao da previsão.
        <strong>Parcela do boleto</strong>: o valor de uma parcela da nota igual ao da previsão.
        <strong>Soma de previsões</strong>: uma nota (ou parcela do boleto) atende duas ou mais previsões do mesmo fornecedor que, somadas, dão o valor dela. <strong>Outro valor</strong>: mesmo fornecedor, valor até 10% diferente (previsão estimada): confira antes de lançar.
        O fornecedor é o mesmo quando o credor da previsão tem, no Sienge, o CNPJ do emitente da nota ou a mesma raiz do CNPJ (<strong>matriz/filial</strong>) (<strong>pelo nome</strong>: emitente sem esse cadastro, ligado só pelo nome quase igual).
        Clique na linha para ver as parcelas do título.</p>
      ${prevHtml}
      <h4 style="margin:18px 0 6px;">Notas recebidas sem previsão · ${sobra.length} nota(s) · ${this.esc(brl(totalSobra))}</h4>
      <p class="cprev-hint">Não acharam previsão em aberto neste período. Cruzadas com as compras dos cartões corporativos (fatura atual e fechadas): mesmo valor, até 5 dias de diferença. As demais podem já ter título lançado no Sienge ou ter a previsão fora das datas consultadas.</p>
      ${sobraHtml}`;
  },

  renderNotasInfo() {
    const el = document.getElementById("cprev-nf-info");
    if (!el) return;
    const a = this.notasApp();
    if (!a) { el.innerHTML = ""; return; }
    const g = a.notasEstado();
    const s = this.state;
    const datas = (g.lista || []).map((n) => n.data).filter(Boolean).sort();
    const c = this._cruzNf || { ligadas: 0, outroValor: 0 };
    const resumo = this._buscandoCnpj ? "Procurando no Sienge o credor de cada CNPJ das notas…"
      : !g.lido ? "Lendo as notas recebidas…"
      : (g.lista.length
        ? g.lista.length + " nota(s) recebida(s) guardada(s), emitidas de " + a.dataBr(datas[0]) + " a " + a.dataBr(datas[datas.length - 1]) + "."
          + (s.consulted ? " " + c.ligadas + " previsão(ões) em aberto com NF de mesmo fornecedor e valor" + (c.outroValor ? " e " + c.outroValor + " com NF do fornecedor de outro valor" : "") + " (Situação › Com NF recebida)." : " Consulte para cruzar com as previsões.")
        : "Nenhuma nota recebida guardada. Importe o ZIP ou os XML das NF-e (são as mesmas notas da tela do Cartão de crédito).");
    el.innerHTML = `<div class="ecau-actions-main" style="align-items:center;gap:10px;flex-wrap:wrap;">
        <label class="btn btn-sm btn-secondary" style="cursor:pointer;margin:0;">
          <i data-lucide="${s.nfLendo ? "loader-2" : "file-up"}" style="width:14px;height:14px;"></i> ${s.nfLendo ? "Lendo as notas…" : "Importar notas recebidas (ZIP ou XML)"}
          <input type="file" accept=".zip,.xml" multiple hidden ${s.nfLendo ? "disabled" : ""} onchange="ComprasPrevisoesApp.importarNotas(this)">
        </label>
        <span class="cprev-hint" style="margin:0;">${this.esc(resumo)}</span>
      </div>
      ${s.nfMsg ? `<p class="cprev-hint" style="color:${s.nfMsg.erro ? "#b91c1c" : "inherit"};">${this.esc(s.nfMsg.texto)}</p>` : ""}`;
    if (window.lucide) lucide.createIcons();
  },

  kpis() {
    const rows = this.state.base || this.state.shown || [];
    let total = 0;
    let vencido = 0;
    let prazo = 0;
    let aVencer = 0;
    let substituido = 0;
    let comNf = 0;
    rows.forEach((r) => {
      const v = Number(r.valorAjustado) || 0;
      total += v;
      if (r.nfRec) comNf += v;
      if (r.grupo === this.GROUPS.VENCIDOS) vencido += v;
      else if (r.grupo === this.GROUPS.PRAZO) prazo += v;
      else if (r.grupo === this.GROUPS.AVENCER) aVencer += v;
      else if (r.grupo === this.GROUPS.SUBSTITUIDOS) substituido += v;
    });
    return { qtd: rows.length, total, vencido, prazo, aVencer, substituido, comNf };
  },

  bindFilters() {
    if (!window.MlEmpresaFilter) return;
    const self = this;
    const bind = (id, key, openKey, qKey, itemsFn, nouns) => {
      MlEmpresaFilter.bind(id, {
        toggleOpen() {
          if (self.state.loading) return;
          if (key === "deptIds" && self.departmentFilterLocked()) return;
          const escolheAntes = key === "companyIds" || key === "deptIds" || key === "ccIds";
          if (!self.state.consulted && !escolheAntes) return;
          self.state[openKey] = !self.state[openKey];
          if (openKey === "openEmp") { self.state.openCred = false; self.state.openDept = false; self.state.openCc = false; }
          if (openKey === "openCred") { self.state.openEmp = false; self.state.openDept = false; self.state.openCc = false; }
          if (openKey === "openDept") { self.state.openEmp = false; self.state.openCred = false; self.state.openCc = false; }
          if (openKey === "openCc") { self.state.openEmp = false; self.state.openCred = false; self.state.openDept = false; }
          self.paintFilters();
        },
        setQuery(q) {
          self.state[qKey] = q || "";
          const box = document.getElementById(id + "-list");
          if (box) {
            box.innerHTML = MlEmpresaFilter.listHtml({
              id,
              items: itemsFn(),
              selectedIds: self.state[key],
              query: self.state[qKey],
              nouns
            });
          }
        },
        toggleId(itemId, on) {
          if (self.state.loading) return;
          if (key === "deptIds" && self.departmentFilterLocked()) return;
          const escolheAntes = key === "companyIds" || key === "deptIds" || key === "ccIds";
          if (!self.state.consulted && !escolheAntes) return;
          const sid = String(itemId);
          const cur = self.state[key].slice();
          self.state[key] = on ? (cur.includes(sid) ? cur : cur.concat(sid)) : cur.filter((x) => x !== sid);
          self.aposFiltro(key);
          self.state[openKey] = true;
          self.applyFilters();
          self.renderList();
          self.paintFilters();
        },
        selectAll() {
          if (self.state.loading) return;
          if (key === "deptIds" && self.departmentFilterLocked()) return;
          const escolheAntes = key === "companyIds" || key === "deptIds" || key === "ccIds";
          if (!self.state.consulted && !escolheAntes) return;
          self.state[key] = itemsFn().map((x) => String(x.id));
          self.aposFiltro(key);
          self.state[openKey] = true;
          self.applyFilters();
          self.renderList();
          self.paintFilters();
        },
        selectNone() {
          if (self.state.loading) return;
          if (key === "deptIds" && self.departmentFilterLocked()) return;
          const escolheAntes = key === "companyIds" || key === "deptIds" || key === "ccIds";
          if (!self.state.consulted && !escolheAntes) return;
          if (key === "deptIds" && self.accessibleDepartments()) {
            self.state.deptIds = self.accessibleDepartments().map((a) => a.id);
          } else {
            self.state[key] = [];
          }
          self.aposFiltro(key);
          self.state[openKey] = true;
          self.applyFilters();
          self.renderList();
          self.paintFilters();
        }
      });
    };
    bind("cprev-filter-emp", "companyIds", "openEmp", "qEmp", () => this.empItems(), { singular: "empresa", plural: "empresas" });
    bind("cprev-filter-cc", "ccIds", "openCc", "qCc", () => this.ccItems(), { singular: "empreendimento", plural: "empreendimentos" });
    bind("cprev-filter-cred", "creditorIds", "openCred", "qCred", () => this.credItems(), { singular: "credor", plural: "credores" });
    bind("cprev-filter-dept", "deptIds", "openDept", "qDept", () => this.deptItems(), { singular: "departamento", plural: "departamentos" });
  },

  deptFilterHtml() {
    const access = this.accessibleDepartments();
    if (access && access.length <= 1) {
      const label = access.length === 1 ? access[0].label : "Nenhum departamento";
      return `<div class="ml-emp-filter" id="cprev-filter-dept">
        <div class="ml-emp-filter-label">Departamento</div>
        <button type="button" class="ml-emp-filter-btn" disabled>
          <span>${this.esc(label)}</span>
        </button>
      </div>`;
    }
    const items = this.deptItems();
    if (!access && !items.length) {
      return `<div class="ml-emp-filter" id="cprev-filter-dept">
        <div class="ml-emp-filter-label">Departamento</div>
        <button type="button" class="ml-emp-filter-btn" disabled>
          <span>Todos</span>
        </button>
      </div>`;
    }
    return MlEmpresaFilter.html({
      id: "cprev-filter-dept",
      label: "Departamento",
      items: this.deptItems(),
      selectedIds: this.state.deptIds,
      open: !!this.state.openDept,
      query: this.state.qDept,
      emptyMeansAll: !access,
      nouns: { singular: "departamento", plural: "departamentos" }
    });
  },

  paintFilters() {
    if (!window.MlEmpresaFilter) return;
    this.syncDepartmentSelection();
    if (this.state.loading) {
      this.state.openEmp = false;
      this.state.openCc = false;
      this.state.openCred = false;
      this.state.openDept = false;
    }
    if (this.departmentFilterLocked()) this.state.openDept = false;
    this.bindFilters();
    const set = (slotId, html) => {
      const el = document.getElementById(slotId);
      if (el) el.innerHTML = html;
    };
    set("cprev-emp-slot", MlEmpresaFilter.html({
      id: "cprev-filter-emp",
      label: "Empresas",
      items: this.empItems(),
      selectedIds: this.state.companyIds,
      open: !!this.state.openEmp,
      query: this.state.qEmp,
      emptyMeansAll: true,
      literalAll: !!this.state.empPelosCentros,
      nouns: { singular: "empresa", plural: "empresas" }
    }));
    set("cprev-cc-slot", MlEmpresaFilter.html({
      id: "cprev-filter-cc",
      label: "Empreendimento",
      items: this.ccItems(),
      selectedIds: this.state.ccIds,
      open: !!this.state.openCc,
      query: this.state.qCc,
      emptyMeansAll: true,
      nouns: { singular: "empreendimento", plural: "empreendimentos" }
    }));
    set("cprev-cred-slot", MlEmpresaFilter.html({
      id: "cprev-filter-cred",
      label: "Credor",
      items: this.credItems(),
      selectedIds: this.state.creditorIds,
      open: !!this.state.openCred && this.credoresProntos(),
      query: this.state.qCred,
      emptyMeansAll: true,
      emptyLabel: this.credoresProntos() ? "" : "Consulte para listar",
      nouns: this.nounsCredor()
    }));
    set("cprev-dept-slot", this.deptFilterHtml());
    if (window.lucide) lucide.createIcons();
  },

  async loadCompanies() {
    if (!window.SiengeApiService || typeof SiengeApiService.getCompanies !== "function") return;
    try {
      const list = await SiengeApiService.getCompanies(false);
      this.state.companies = Array.isArray(list) ? list : ((list && list.results) || []);
    } catch (e) {
      this.state.companies = [];
    }
  },

  isoShift(iso, days) {
    const d = new Date(String(iso).slice(0, 10) + "T12:00:00");
    d.setDate(d.getDate() + days);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  },

  outcomeTooBig(err) {
    return Number(err && err.status) === 507 || /\b507\b/.test(String((err && err.message) || ""));
  },

  outcomeEndpoint(start, end, companyId) {
    let endpoint = "/bulk-data/v1/outcome?startDate=" + encodeURIComponent(start)
      + "&endDate=" + encodeURIComponent(end)
      + "&selectionType=D&correctionIndexerId=0&correctionDate=2023-01-01&withAuthorizations=false";
    if (companyId) endpoint += "&companyId=" + encodeURIComponent(companyId);
    return endpoint;
  },

  textoProgresso(text) {
    return String(text || "")
      .replace(/\s*\d+\s+de\s+\d+/gi, "")
      .replace(/\s{2,}/g, " ")
      .replace(/\s+([.…])/g, "$1")
      .trim();
  },

  noteProgress(text, ratio) {
    const box = document.getElementById("cprev-results");
    if (!box) return;
    if (!document.getElementById("cprev-load-style")) {
      const st = document.createElement("style");
      st.id = "cprev-load-style";
      st.textContent = ".cprev-load{background:#fff;border:1px dashed #cbd5e1;border-radius:8px;padding:36px 20px;display:flex;flex-direction:column;align-items:center;gap:14px;color:#64748b;text-align:center;}"
        + ".cprev-load p{margin:0;font-size:.9rem;font-weight:600;color:#105436;}"
        + ".cprev-load-track{width:100%;max-width:420px;height:8px;background:#e2e8f0;border-radius:99px;overflow:hidden;}"
        + ".cprev-load-bar{height:100%;width:0;background:#105436;border-radius:99px;transition:width .25s linear;}";
      document.head.appendChild(st);
    }
    const clean = this.textoProgresso(text) || "Buscando previsões no Sienge…";
    let wrap = box.querySelector(".cprev-load");
    if (!wrap) {
      box.innerHTML = '<div class="cprev-load"><div class="loading-spinner"></div><p class="cprev-load-text"></p><div class="cprev-load-track"><div class="cprev-load-bar"></div></div></div>';
      wrap = box.querySelector(".cprev-load");
    }
    const label = wrap.querySelector(".cprev-load-text");
    if (label) label.textContent = clean;
    const bar = wrap.querySelector(".cprev-load-bar");
    if (bar && Number.isFinite(Number(ratio))) bar.style.width = Math.max(0, Math.min(100, Math.round(Number(ratio) * 100))) + "%";
  },

  async outcomeBills(start, end, companyId) {
    const endpoint = this.outcomeEndpoint(start, end, companyId);
    const once = typeof siengeFetch === "function" ? siengeFetch : window.siengeFetchWithRetry;
    if (typeof once !== "function") throw new Error("API Sienge indisponível.");
    let payload;
    try {
      payload = await once(endpoint);
    } catch (err) {
      if (this.outcomeTooBig(err) || typeof window.siengeFetchWithRetry !== "function") throw err;
      payload = await window.siengeFetchWithRetry(endpoint, 2);
    }
    return (payload && payload.data) || (Array.isArray(payload) ? payload : []);
  },

  async outcomeRange(start, end, companyId) {
    try {
      return await this.outcomeBills(start, end, companyId);
    } catch (err) {
      if (!this.outcomeTooBig(err)) throw err;
      if (start < end) {
        const s = new Date(start + "T12:00:00");
        const e = new Date(end + "T12:00:00");
        const midDate = new Date(s.getTime() + Math.floor((e - s) / 2));
        const mid = midDate.getFullYear() + "-" + String(midDate.getMonth() + 1).padStart(2, "0") + "-" + String(midDate.getDate()).padStart(2, "0");
        const next = this.isoShift(mid, 1);
        if (mid >= start && mid < end && next <= end) {
          const left = await this.outcomeRange(start, mid, companyId);
          const right = await this.outcomeRange(next, end, companyId);
          return left.concat(right);
        }
      }
      if (!companyId) {
        const companies = (this.state.companies || []).map((c) => String(c.id)).filter(Boolean);
        if (companies.length > 1) {
          const parts = [];
          for (let i = 0; i < companies.length; i++) {
            const base = Number(this._progressBase) || 0;
            const span = Number(this._progressSpan) || 1;
            this.noteProgress("Buscando previsões no Sienge…", base + span * ((i + 1) / companies.length));
            const rows = await this.outcomeRange(start, end, companies[i]);
            parts.push.apply(parts, rows);
          }
          return parts;
        }
      }
      throw err;
    }
  },

  async fetchOutcome(start, end) {
    const chunks = typeof siengeSplitDateRange === "function"
      ? siengeSplitDateRange(start, end)
      : [{ start: start, end: end }];
    const ids = (this.state.companyIds || []).map(String).filter(Boolean);
    const targets = ids.length ? ids : [""];
    const data = [];
    let step = 0;
    const total = Math.max(1, chunks.length * targets.length);
    this._progressSpan = 1 / total;
    for (const chunk of chunks) {
      for (const companyId of targets) {
        step += 1;
        this._progressBase = (step - 1) / total;
        this.noteProgress("Buscando previsões no Sienge…", this._progressBase);
        const bills = await this.outcomeRange(chunk.start, chunk.end, companyId);
        data.push.apply(data, bills);
        this.noteProgress("Buscando previsões no Sienge…", step / total);
      }
    }
    return { data: data };
  },

  async consultar() {
    const start = this.state.startDate;
    const end = this.state.endDate;
    if (!start || !end) {
      alert("Informe o intervalo de datas.");
      return;
    }
    if (start > end) {
      alert("A data inicial não pode ser maior que a final.");
      return;
    }
    this.state.loading = true;
    this.state.error = "";
    this.state.consulted = true;
    this.state.card = "";
    this.state.parcelasCache = {};
    this.renderPage();
    try {
      const payload = await this.fetchOutcome(start, end);
      this.indexBills(payload);
      this.state.allRows = this.transform(payload);
      this.indexPedidos();
      this.state.updatedAt = new Date().toISOString();
      this.applyFilters();
    } catch (e) {
      this.state.error = (e && e.message) ? e.message : "Falha ao buscar previsões no Sienge.";
      this.state.allRows = [];
      this.state.shown = [];
      this.state.billsByTitulo = {};
    }
    this.state.loading = false;
    this.renderPage();
    this.carregarCredoresDasNotas();
  },

  limpar() {
    const range = this.defaultRange();
    this.state.startDate = range.startDate;
    this.state.endDate = range.endDate;
    this.state.companyIds = [];
    this.state.empPelosCentros = false;
    this.state.creditorIds = [];
    this.state.deptIds = [];
    this.state.ccIds = [];
    this.state.qTitulo = "";
    this.state.qCredor = "";
    this.state.status = "aberto";
    this.state.card = "";
    this.state.shown = [];
    this.state.base = [];
    this.state.allRows = [];
    this.state.billsByTitulo = {};
    this.state.pedidosByTitulo = {};
    this.state.notaByPedido = {};
    this.state.notaByContrato = {};
    this.state.baixasByTitulo = {};
    this.state.anexosByTitulo = {};
    this.state.notasByPedido = {};
    this.state.notaLoadingPedido = "";
    this.state.parcelasCache = {};
    this._notaGen = (this._notaGen || 0) + 1;
    this.state.consulted = false;
    this.state.error = "";
    this.closeParcelas();
    this.renderPage();
  },

  onField(field, val) {
    if (this.state.loading) return;
    if (!this.state.consulted && (field === "qTitulo" || field === "status" || field === "qCredor")) return;
    this.state[field] = val;
    if (!this.state.consulted && (field === "startDate" || field === "endDate")) return;
    if (field === "qTitulo" || field === "qCredor" || field === "status" || field === "startDate" || field === "endDate") {
      this.applyFilters();
      this.renderList();
    }
  },

  groupHeaderHtml(group, totals) {
    const meta = this.groupMeta(group);
    const count = totals.count || 0;
    const countLabel = count === 1 ? "1 título" : count + " títulos";
    const valueLabel = (Number(totals.value) || 0).toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
    const cell = "background:" + meta.bg + ";color:" + meta.color + ";font-weight:700;font-size:0.75rem;letter-spacing:0.04em;text-transform:uppercase;padding:8px 12px;border:none;";
    return `<tr class="fila-group-header cprev-group-header">
      <td colspan="6" style="${cell}">
        <div class="cprev-group-label">
          <span>${this.esc(meta.label)}</span>
          <span class="cprev-group-chip">${this.esc(countLabel)}</span>
        </div>
      </td>
      <td colspan="3" style="${cell}"></td>
      <td style="${cell}text-align:right;white-space:nowrap;letter-spacing:0;text-transform:none;">
        <span class="cprev-group-chip">R$ ${this.esc(valueLabel)}</span>
      </td>
    </tr>`;
  },

  renderList() {
    const box = document.getElementById("cprev-results");
    const kpi = document.getElementById("cprev-kpis");
    if (!box) return;
    if (this.state.loading) {
      this.noteProgress("Buscando previsões no Sienge…", 0);
      if (kpi) kpi.innerHTML = "";
      return;
    }
    if (this.state.error) {
      box.innerHTML = `<div class="tvig-empty">${this.esc(this.state.error)}</div>`;
      if (kpi) kpi.innerHTML = "";
      return;
    }
    if (!this.state.consulted) {
      box.innerHTML = `<div class="tvig-empty">Use <strong>Consultar</strong> para carregar o follow-up de previsões.</div>`;
      if (kpi) kpi.innerHTML = "";
      return;
    }
    const rows = this.state.shown || [];
    const k = this.kpis();
    if (kpi) {
      const card = (id, rotulo, valor, dica) => {
        return `<div class="ccom-kpi cprev-kpi-clic${id && this.state.card === id ? " is-ativo" : ""}" onclick="ComprasPrevisoesApp.filtrarCard('${id}')"
          title="${this.esc(id ? (this.state.card === id ? "Tirar o filtro" : dica) : "Mostrar todas as previsões")}"><span>${rotulo}</span><strong>${this.esc(valor)}</strong></div>`;
      };
      kpi.innerHTML = card("", "Títulos", String(k.qtd))
        + card("", "Total", this.money(k.total))
        + card(this.GROUPS.VENCIDOS, "Vencidos", this.money(k.vencido), "Mostrar só as previsões vencidas")
        + card(this.GROUPS.PRAZO, "Prazo insuficiente", this.money(k.prazo), "Mostrar só as previsões com prazo insuficiente para lançar")
        + card(this.GROUPS.AVENCER, "A vencer", this.money(k.aVencer), "Mostrar só as previsões a vencer")
        + card(this.GROUPS.SUBSTITUIDOS, "Substituídos", this.money(k.substituido), "Mostrar só as previsões substituídas")
        + card("nf", "Com NF recebida", this.money(k.comNf), "Mostrar só as previsões em aberto com NF recebida do fornecedor (já dá para lançar o título)");
    }
    if (this.state.card === "nf") {
      box.innerHTML = this.nfTelaHtml(rows);
      this.paintParcelasModal();
      return;
    }
    if (!rows.length) {
      const windows = this.departmentWindows();
      const noDept = Array.isArray(windows) && !windows.length;
      const limited = !!windows && (this.state.allRows || []).length && !this.scopedRows().length;
      box.innerHTML = noDept
        ? `<div class="tvig-empty">Seu usuário não tem departamento cadastrado.</div>`
        : (limited
          ? `<div class="tvig-empty">Nenhuma previsão dos seus departamentos neste período.</div>`
          : `<div class="tvig-empty">Nenhum título neste filtro.</div>`);
      return;
    }
    const totals = {};
    rows.forEach((r) => {
      const g = r.grupo || this.rowGroup(r);
      if (!totals[g]) totals[g] = { count: 0, value: 0 };
      totals[g].count += 1;
      totals[g].value += Number(r.valorAjustado) || 0;
    });
    let lastGroup = null;
    const body = rows.map((r, idx) => {
      let header = "";
      if (r.grupo !== lastGroup) {
        lastGroup = r.grupo;
        header = this.groupHeaderHtml(r.grupo, totals[r.grupo] || { count: 0, value: 0 });
      }
      const late = r.grupo === this.GROUPS.VENCIDOS;
      const open = String(this.state.openTitulo) === String(r.titulo);
      const nota = r.virouNota
        ? `<span class="cprev-tag cprev-tag-nota">Virou nota</span>`
        : "";
      const subst = r.substituido
        ? `<span class="cprev-tag cprev-tag-subst">Substituído${r.tituloSubstituto ? " · " + this.esc(r.tituloSubstituto) : ""}</span>`
        : "";
      const pago = r.pago && !r.substituido
        ? `<span class="cprev-tag cprev-tag-pago">Pago</span>`
        : "";
      const ccLabel = (r.ccId ? r.ccId + " - " : "") + (r.ccNome || "—");
      return header + `<tr class="cprev-row${late ? " cprev-late" : ""}${open ? " is-open" : ""}" data-titulo="${this.esc(r.titulo)}" data-idx="${idx}" onclick="ComprasPrevisoesApp.openParcelas('${this.esc(r.titulo)}')">
        <td class="cprev-col-id" title="${this.esc(r.companyId)}">${this.esc(r.companyId)}</td>
        <td class="cprev-col-cc" title="${this.esc(ccLabel)}">${this.esc(ccLabel)}</td>
        <td class="cprev-col-dept" title="${this.esc(r.departamento || "—")}">${this.esc(r.departamento || "—")}</td>
        <td class="cprev-col-cred" title="${this.esc(r.credor || "—")}">${this.esc(r.credor || "—")}</td>
        <td class="cprev-col-tit" title="${this.esc(r.titulo)}">${this.esc(r.titulo)}${nota}${this.nfTagHtml(r)}${subst}${pago}${window.FilaNotasFiscais ? FilaNotasFiscais.acaoPedidoHtml(r.documento, this._filaFiscal) : ""}</td>
        <td class="cprev-col-parc" title="${this.esc(r.parcela || "—")}">${this.esc(r.parcela || "—")}</td>
        <td class="cprev-col-doc" title="${this.esc(r.docId || "—")}">${this.esc(r.docId || "—")}</td>
        <td class="cprev-col-ndoc" title="${this.esc(r.documento || "—")}">${this.docNumButton(r)}</td>
        <td class="cprev-col-venc" title="${this.esc(this.fmtDate(r.vencimento))}">${this.esc(this.fmtDate(r.vencimento))}</td>
        <td class="cprev-col-val" title="${this.esc(this.money(r.valorAjustado))}">${this.esc(this.money(r.valorAjustado))}</td>
      </tr>`;
    }).join("");
    box.innerHTML = `
      <div class="table-container cprev-table-wrap">
        <table class="custom-table cprev-table" id="cprev-table">
          <colgroup>
            <col class="cprev-col-id">
            <col class="cprev-col-cc">
            <col class="cprev-col-dept">
            <col class="cprev-col-cred">
            <col class="cprev-col-tit">
            <col class="cprev-col-parc">
            <col class="cprev-col-doc">
            <col class="cprev-col-ndoc">
            <col class="cprev-col-venc">
            <col class="cprev-col-val">
          </colgroup>
          <thead>
            <tr>
              <th class="cprev-col-id" title="Id Empresa">Emp.</th>
              <th class="cprev-col-cc">Centro de custo</th>
              <th class="cprev-col-dept">Depto</th>
              <th class="cprev-col-cred">Credor</th>
              <th class="cprev-col-tit">Título</th>
              <th class="cprev-col-parc">Parc.</th>
              <th class="cprev-col-doc">Doc.</th>
              <th class="cprev-col-ndoc">Nº doc.</th>
              <th class="cprev-col-venc">Vencimento</th>
              <th class="cprev-col-val">Valor</th>
            </tr>
          </thead>
          <tbody>${body}</tbody>
        </table>
      </div>`;
    this.paintParcelasModal();
  },

  installmentToParcela(titulo, inst) {
    const pay = inst && (inst.payments || inst.payment) || null;
    const pays = Array.isArray(pay) ? pay : (pay ? [pay] : [null]);
    const substPay = pays.find((p) => this.isSubstituicao(inst, p, null, inst.documentIdentificationId, inst.documentIdentificationName)) || null;
    const firstPay = substPay || pays[0] || null;
    const docId = this.docCode(inst.documentIdentificationId || inst.documentId || (inst.document && inst.document.id));
    const docName = inst.documentIdentificationName || inst.documentName || (inst.document && inst.document.name) || "";
    const substituido = this.isSubstituicao(inst, firstPay, null, docId, docName);
    const pago = this.isPago(inst, firstPay, null, docId, docName);
    const bm = firstPay && (Array.isArray(firstPay.bankMovements) ? firstPay.bankMovements[0] : null);
    const paymentType = String(inst.paymentType || inst.paymentTypeName || (firstPay && (firstPay.paymentType || firstPay.paymentTypeName)) || "");
    const operacao = String((bm && (bm.operationName || bm.operationTypeName || bm.historic)) || (firstPay && (firstPay.operationName || firstPay.operationTypeName)) || "");
    return {
      titulo: String(titulo),
      parcela: inst.installmentId != null ? String(inst.installmentId) : (inst.installmentNumber != null ? String(inst.installmentNumber) : ""),
      vencimento: this.isoDate(inst.dueDate || inst.date),
      valor: Number(inst.originalAmount != null ? inst.originalAmount : inst.amount) || 0,
      documento: String(inst.documentNumber || inst.number || ""),
      docId,
      docNome: this.firstWord(docName),
      pago,
      substituido,
      tituloSubstituto: substituido ? this.tituloSubstituto(inst, firstPay, null) : "",
      dataPagamento: substituido ? "" : this.paymentDateOf(inst, firstPay, null),
      saldo: this.billBalance(inst),
      situacao: this.billSituation(inst, firstPay),
      paymentType,
      operacao,
      forma: this.rotuloForma([paymentType, operacao].filter(Boolean).join(" ")),
      virouNota: this.isNotaDoc(docId, docName, inst) || this.titleHasNota(titulo)
    };
  },

  parcelasFromBills(titulo) {
    const bills = this.state.billsByTitulo[String(titulo)] || [];
    const map = new Map();
    bills.forEach((bill) => {
      const p = this.installmentToParcela(titulo, bill);
      const key = p.parcela || p.vencimento || String(map.size);
      const prev = map.get(key);
      if (!prev) map.set(key, p);
      else map.set(key, this.preferParcela(prev, p));
    });
    (this.state.allRows || []).filter((r) => String(r.titulo) === String(titulo)).forEach((r) => {
      const key = r.parcela || r.vencimento;
      const prev = map.get(key);
      const next = {
        titulo: r.titulo,
        parcela: r.parcela,
        vencimento: r.vencimento,
        valor: Number(r.valor) || Number(r.valorAjustado) || 0,
        documento: r.documento,
        docId: r.docId,
        docNome: r.docNome,
        pago: !!r.pago,
        substituido: !!r.substituido,
        tituloSubstituto: r.tituloSubstituto || "",
        dataPagamento: r.dataPagamento || "",
        saldo: r.saldo,
        situacao: r.situacao,
        paymentType: r.paymentType || "",
        operacao: r.operacao || "",
        tipoBaixa: r.tipoBaixa || "",
        forma: this.rotuloForma([r.operacao, r.tipoBaixa, r.paymentType].filter(Boolean).join(" ")),
        virouNota: !!r.virouNota || this.isNotaDoc(r.docId, r.docNome, null)
      };
      if (!prev) map.set(key, next);
      else map.set(key, this.preferParcela(prev, next));
    });
    return [...map.values()].sort((a, b) =>
      String(a.parcela).localeCompare(String(b.parcela), undefined, { numeric: true })
      || String(a.vencimento).localeCompare(String(b.vencimento))
    );
  },

  async openParcelas(titulo) {
    const id = String(titulo || "");
    if (!id) return;
    this.state.openTitulo = id;
    this.state.parcelasLoading = true;
    this.state.parcelasError = "";
    this.state.parcelas = this.parcelasFromBills(id);
    document.querySelectorAll("#cprev-table tr.cprev-row.is-open").forEach((el) => el.classList.remove("is-open"));
    const active = document.querySelector('#cprev-table tr.cprev-row[data-titulo="' + id + '"]');
    if (active) active.classList.add("is-open");
    this.paintParcelasModal();
    const pedidos = Object.keys((this.state.pedidosByTitulo || {})[id] || {});
    (this.state.parcelas || []).forEach((p) => {
      const key = this.pedidoKey(p.documento);
      if (key && pedidos.indexOf(key) < 0) pedidos.push(key);
    });
    if (!this.state.pedidosByTitulo[id]) this.state.pedidosByTitulo[id] = {};
    pedidos.forEach((pedido) => { this.state.pedidosByTitulo[id][pedido] = 1; });
    if (this.state.parcelasCache[id]) {
      this.state.parcelas = this.state.parcelasCache[id];
      this.state.parcelasLoading = false;
      this.applyStoredNotas(id);
      this.paintParcelasModal();
      await this.carregarDocumentosDoTitulo(id);
      await this.carregarBaixasPrevisao(id);
      await this.carregarFormasPagas(id);
      return;
    }
    try {
      if (typeof window.siengeFetchWithRetry === "function") {
        const data = await window.siengeFetchWithRetry("/bills/" + encodeURIComponent(id) + "/installments", 2);
        const raw = (data && (data.results || data.data || data.installments)) || (Array.isArray(data) ? data : []);
        const fetched = (raw || []).map((inst) => this.installmentToParcela(id, inst));
        const local = this.parcelasFromBills(id);
        const map = new Map();
        local.concat(fetched).forEach((p) => {
          const key = p.parcela || p.vencimento;
          const prev = map.get(key);
          if (!prev) map.set(key, p);
          else {
            const merged = this.preferParcela(prev, p);
            if (p.virouNota) merged.virouNota = true;
            if (p.docId && !merged.docId) merged.docId = p.docId;
            if (p.documento && !merged.documento) merged.documento = p.documento;
            if (this.isSituacaoAberta({ situation: p.situacao }, null) && !merged.substituido) {
              merged.pago = false;
            }
            map.set(key, merged);
          }
        });
        const merged = [...map.values()].sort((a, b) =>
          String(a.parcela).localeCompare(String(b.parcela), undefined, { numeric: true })
          || String(a.vencimento).localeCompare(String(b.vencimento))
        );
        this.state.parcelasCache[id] = merged;
        if (this.state.openTitulo === id) this.state.parcelas = merged;
      }
    } catch (e) {
      if (this.state.openTitulo === id) {
        this.state.parcelasError = "Não foi possível carregar todas as parcelas no Sienge. Exibindo o que já está na consulta.";
      }
    }
    if (this.state.openTitulo === id) this.state.parcelasLoading = false;
    this.applyStoredNotas(id);
    this.paintParcelasModal();
    await this.carregarDocumentosDoTitulo(id);
    await this.carregarBaixasPrevisao(id);
    await this.carregarFormasPagas(id);
  },

  closeParcelas() {
    this.state.openTitulo = "";
    this.state.parcelas = [];
    this.state.parcelasLoading = false;
    this.state.parcelasError = "";
    const modal = document.getElementById("cprev-parcelas-modal");
    if (modal) modal.innerHTML = "";
    const rows = document.querySelectorAll("#cprev-table tr.cprev-row.is-open");
    rows.forEach((el) => el.classList.remove("is-open"));
  },

  paintParcelasModal() {
    const host = document.getElementById("cprev-parcelas-modal");
    if (!host) return;
    const titulo = this.state.openTitulo;
    if (!titulo) {
      host.innerHTML = "";
      return;
    }
    const sample = (this.state.shown || []).find((r) => String(r.titulo) === String(titulo))
      || (this.state.allRows || []).find((r) => String(r.titulo) === String(titulo));
    const parcelas = this.state.parcelas || [];
    const rowsHtml = parcelas.length
      ? parcelas.map((p) => {
          const pedido = this.pedidoKey(p.documento);
          const isPct = this.docCode(p.docId) === "PCT";
          const docNum = (p.notas && p.notas.length && !pedido && !isPct)
            ? p.notas.map((n) => n.number).join(", ")
            : (pedido && !isPct ? "" : (p.documento || "—"));
          const docNumHtml = isPct
            ? `<button type="button" class="cprev-ppc-btn" onclick="event.stopPropagation(); ComprasPrevisoesApp.buscarNotasContrato('${this.esc(p.titulo || titulo)}')">${this.esc(p.documento || "PCT")}</button>`
            : (pedido
            ? `<button type="button" class="cprev-ppc-btn" onclick="event.stopPropagation(); ComprasPrevisoesApp.buscarNotasPedido('${pedido}','${this.esc(p.titulo || titulo)}')">${this.esc(p.documento)}</button>`
            : this.esc(docNum));
          return `<tr class="cprev-parcela-row">
          <td>${this.esc(p.parcela || "—")}</td>
          <td>${this.docCellHtml(p)}</td>
          <td>${docNumHtml}</td>
          <td>${this.esc(this.fmtDate(p.vencimento))}</td>
          <td style="text-align:right;white-space:nowrap;">${this.esc(this.money(p.valor))}</td>
          <td>${this.situacaoCellHtml(p)}</td>
          <td>${this.anexosCellHtml(p)}</td>
        </tr>`;
        }).join("")
      : `<tr><td colspan="7" style="text-align:center;padding:20px;color:#64748b;">Nenhuma parcela encontrada para este título.</td></tr>`;
    host.innerHTML = `
      <div class="cprev-modal-overlay" onclick="if(event.target===this) ComprasPrevisoesApp.closeParcelas()">
        <div class="cprev-modal" role="dialog" aria-modal="true">
          <div class="cprev-modal-head">
            <div>
              <h3>Parcelas do título ${this.esc(titulo)}</h3>
              <p>${this.esc((sample && sample.credor) || "—")}${sample && sample.companyId ? " · Empresa " + this.esc(sample.companyId) : ""}</p>
            </div>
            <div class="cprev-modal-actions">
              ${this.pmpHtml(parcelas)}
              <button type="button" class="btn btn-fechar" onclick="ComprasPrevisoesApp.closeParcelas()">Fechar</button>
            </div>
          </div>
          ${this.state.parcelasLoading ? `<div class="tvig-empty" style="padding:16px;">Carregando parcelas…</div>` : ""}
          ${this.state.parcelasError ? `<div class="ccom-aviso">${this.esc(this.state.parcelasError)}</div>` : ""}
          <div class="cprev-modal-body">
            <table class="custom-table cprev-table">
              <thead>
                <tr>
                  <th>Parcela</th>
                  <th>Documento</th>
                  <th>Nº documento</th>
                  <th>Vencimento</th>
                  <th style="text-align:right;">Valor</th>
                  <th>Situação</th>
                  <th>Anexos</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        </div>
      </div>`;
    if (window.lucide) lucide.createIcons();
  },

  exportExcel() {
    if (typeof XLSX === "undefined") {
      alert("Biblioteca de Excel indisponível.");
      return;
    }
    const rows = this.state.shown || [];
    if (!rows.length) {
      alert("Não há títulos para exportar neste filtro.");
      return;
    }
    const rowsData = rows.map((r) => ({
      Grupo: this.groupMeta(r.grupo).label,
      "Id Empresa": r.companyId,
      "Centro de custo": (r.ccId ? r.ccId + " - " : "") + (r.ccNome || ""),
      Departamento: r.departamento || "",
      Credor: r.credor || "",
      Título: r.titulo,
      Parcela: r.parcela || "",
      Documento: r.docId || "",
      "Nº documento": r.documento || "",
      Vencimento: this.fmtDate(r.vencimento),
      "Valor (R$)": Number(r.valorAjustado) || 0,
      Situação: r.substituido ? "Substituído" : (r.pago ? "Pago" : "Em aberto"),
      "Título substituto": r.tituloSubstituto || "",
      "Virou nota": r.virouNota ? "Sim" : "Não",
      "NF recebida": r.nfRec ? "NF " + r.nfRec.n.numero + " de " + this.fmtDate(r.nfRec.n.data) + (r.nfRec.outroValor ? " (outro valor)" : "") : ""
    }));
    const ws = XLSX.utils.json_to_sheet(rowsData);
    const range = XLSX.utils.decode_range(ws["!ref"]);
    ws["!cols"] = [
      { wch: 32 }, { wch: 12 }, { wch: 36 }, { wch: 22 }, { wch: 40 },
      { wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 16 }, { wch: 14 },
      { wch: 16 }, { wch: 14 }, { wch: 16 }, { wch: 12 }, { wch: 24 }
    ];
    for (let R = range.s.r; R <= range.e.r; ++R) {
      for (let C = range.s.c; C <= range.e.c; ++C) {
        const addr = XLSX.utils.encode_cell({ r: R, c: C });
        let cell = ws[addr];
        if (!cell) { cell = { t: "s", v: "" }; ws[addr] = cell; }
        cell.s = {
          border: {
            top: { style: "thin", color: { rgb: "000000" } },
            bottom: { style: "thin", color: { rgb: "000000" } },
            left: { style: "thin", color: { rgb: "000000" } },
            right: { style: "thin", color: { rgb: "000000" } }
          },
          alignment: { vertical: "center", wrapText: true },
          font: { name: "Calibri", sz: 11 }
        };
        if (R === 0) {
          cell.s.fill = { fgColor: { rgb: "E2E8F0" } };
          cell.s.font.bold = true;
          cell.s.alignment.horizontal = "center";
        }
        if (R > 0 && C === 10 && cell.t === "n") cell.z = "#,##0.00";
      }
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Follow-up previsões");
    const dateStr = new Date().toISOString().split("T")[0];
    XLSX.writeFile(wb, "follow-up-previsoes-" + dateStr + ".xlsx");
  },

  renderPage() {
    const root = document.getElementById("compras-previsoes-root");
    if (!root) return;
    const s = this.state;
    const busy = !!s.loading;
    const refineLocked = !s.consulted || busy;
    this.syncDepartmentSelection();
    const deptLocked = this.departmentFilterLocked();
    root.innerHTML = `
      <div class="cprev-page">
        <div class="search-filter-panel cprev-toolbar">
          <div class="ecau-grid cprev-ecau${busy ? " is-consulting" : ""}">
            <div id="cprev-emp-slot" class="ecau-slot ecau-cell-emp${busy ? " is-locked" : ""}"></div>
            <div id="cprev-cc-slot" class="ecau-slot ecau-cell-obra${busy ? " is-locked" : ""}"></div>
            <div id="cprev-cred-slot" class="ecau-slot ecau-cell-cred${refineLocked ? " is-locked" : ""}"></div>
            <div class="form-group ecau-search ecau-cell-titulo${refineLocked ? " is-locked" : ""}">
              <label>Título</label>
              <input type="search" class="form-control" placeholder="Título ou nº do documento"
                value="${this.esc(s.qTitulo)}" ${refineLocked ? "disabled" : ""}
                oninput="ComprasPrevisoesApp.onField('qTitulo', this.value)" autocomplete="off">
            </div>
            <div class="form-group ecau-search ecau-cell-sit${refineLocked ? " is-locked" : ""}">
              <label>Situação</label>
              <select class="form-control" ${refineLocked ? "disabled" : ""} onchange="ComprasPrevisoesApp.onField('status', this.value)">
                <option value="aberto" ${s.status === "aberto" ? "selected" : ""}>Em aberto</option>
                <option value="pago" ${s.status === "pago" ? "selected" : ""}>Pagos</option>
                <option value="substituido" ${s.status === "substituido" ? "selected" : ""}>Substituídos</option>
                <option value="nf" ${s.status === "nf" ? "selected" : ""}>Com NF recebida</option>
                <option value="todos" ${s.status === "todos" ? "selected" : ""}>Todos</option>
              </select>
            </div>
            <div class="ecau-cell-dates${busy ? " is-locked" : ""}">
              <div class="form-group ecau-date">
                <label>Vencimento de</label>
                <input type="date" class="form-control" value="${this.esc(s.startDate)}" ${busy ? "disabled" : ""}
                  onchange="ComprasPrevisoesApp.onField('startDate', this.value)">
              </div>
              <div class="form-group ecau-date">
                <label>Vencimento até</label>
                <input type="date" class="form-control" value="${this.esc(s.endDate)}" ${busy ? "disabled" : ""}
                  onchange="ComprasPrevisoesApp.onField('endDate', this.value)">
              </div>
            </div>
            <div id="cprev-dept-slot" class="ecau-slot cprev-cell-dept${deptLocked ? " is-locked" : ""}"></div>
            <div class="ecau-actions">
              <div class="ecau-actions-main">
                <button type="button" class="btn btn-primary btn-sm" ${busy ? "disabled" : ""} onclick="ComprasPrevisoesApp.consultar()">
                  ${busy
                    ? '<span class="ecau-spin" aria-hidden="true"></span>'
                    : '<i data-lucide="search" style="width:14px;height:14px;"></i>'}
                  Consultar
                </button>
                <button type="button" class="btn btn-cancel btn-sm" ${busy ? "disabled" : ""} onclick="ComprasPrevisoesApp.limpar()">Limpar</button>
                <button type="button" class="btn btn-sm btn-excel" ${busy || !s.consulted ? "disabled" : ""} onclick="ComprasPrevisoesApp.exportExcel()" title="Exportar tabela atual para Excel">
                  <i data-lucide="download" style="width:14px;height:14px;"></i> Excel
                </button>
              </div>
            </div>
          </div>
          <p class="cprev-hint">${this.prazoHintHtml()}</p>
          ${this.departmentScopeNote() ? `<p class="cprev-hint">${this.esc(this.departmentScopeNote())}</p>` : ""}
          <div id="cprev-nf-info" class="cprev-nf-info" style="margin-top:8px;"></div>
        </div>
        <div id="cprev-kpis" class="ccom-kpis cprev-kpis"></div>
        <div id="cprev-results" class="cprev-results"></div>
        <div id="cprev-parcelas-modal"></div>
      </div>`;
    this.paintFilters();
    this.renderList();
    this.renderNotasInfo();
    this.garantirNotas();
    if (window.lucide) lucide.createIcons();
  },

  onPrazoField(day, val) {
    const draft = parseComprasPrazo(this.state.prazoDraft || this.loadPrazo());
    const n = Number(val);
    draft[day] = Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
    this.state.prazoDraft = draft;
  },

  onBloqueioField(key, val) {
    const draft = parseComprasPrazo(this.state.prazoDraft || this.loadPrazo());
    const n = Number(val);
    draft[key] = Number.isFinite(n) ? Math.max(0, Math.min(31, Math.round(n))) : 0;
    this.state.prazoDraft = draft;
  },

  restorePrazoDefault() {
    this.state.prazoDraft = Object.assign({}, COMPRAS_PRAZO_DEFAULT, { updatedAt: Date.now() });
    this.renderConfig();
  },

  cancelPrazoEdit() {
    this.state.prazoDraft = this.loadPrazo();
    this.renderConfig();
  },

  savePrazoConfig() {
    const saved = this.savePrazo(this.state.prazoDraft || this.loadPrazo());
    this.state.prazoDraft = saved;
    if (this.state.shown && this.state.shown.length) {
      this.applyFilters();
    }
    this.renderConfig();
    alert("Calendário de vencimento salvo.");
  },

  renderConfig() {
    const root = document.getElementById("compras-config-root");
    if (!root) return;
    const prazo = parseComprasPrazo(this.state.prazoDraft || this.loadPrazo());
    this.state.prazoDraft = prazo;
    root.innerHTML = `
      <div class="cprev-config-page">
        <div class="crm-card cprev-config-card">
          <div class="cprev-config-help">
            <i data-lucide="info"></i>
            <p>Ao lançar a nota hoje, o documento a pagar precisa respeitar o mínimo de dias do <strong>dia da semana em que o documento entra</strong>. Também não se gera pagamento nos dias do mês configurados abaixo. O follow-up mostra o primeiro vencimento que passa nas duas travas. Previsões anteriores ficam em <strong>Prazo insuficiente para lançar</strong>.</p>
          </div>
          <div class="cprev-bloqueio">
            <span>Não gerar pagamento do dia</span>
            <input type="number" min="0" max="31" step="1" value="${this.esc(prazo.semDe)}"
              aria-label="Primeiro dia do mês sem geração de pagamento"
              onchange="ComprasPrevisoesApp.onBloqueioField('semDe', this.value)">
            <span>ao dia</span>
            <input type="number" min="0" max="31" step="1" value="${this.esc(prazo.semAte)}"
              aria-label="Último dia do mês sem geração de pagamento"
              onchange="ComprasPrevisoesApp.onBloqueioField('semAte', this.value)">
            <span>de cada mês. Dia 0 desliga esta trava.</span>
          </div>
          <div class="cprev-prazo-list">
            <div class="cprev-prazo-head">
              <span>Dia da semana</span>
              <span>Mínimo de dias para vencimento</span>
            </div>
            ${this.WEEKDAYS.map((d) => `<label class="cprev-prazo-row${d.weekend ? " is-weekend" : ""}">
              <span class="cprev-prazo-day">
                <span class="cprev-prazo-chip">${this.esc(d.short)}</span>
                <span class="cprev-prazo-name">${this.esc(d.label)}</span>
              </span>
              <span class="cprev-prazo-field">
                <input type="number" min="0" max="60" step="1" value="${this.esc(prazo[d.id])}"
                  aria-label="Mínimo de dias para ${this.esc(d.label)}"
                  onchange="ComprasPrevisoesApp.onPrazoField(${d.id}, this.value)">
                <span>dias</span>
              </span>
            </label>`).join("")}
          </div>
          <div class="cprev-config-actions">
            <button type="button" class="btn btn-cancel" onclick="ComprasPrevisoesApp.cancelPrazoEdit()">Cancelar</button>
            <button type="button" class="btn btn-outline" onclick="ComprasPrevisoesApp.restorePrazoDefault()">Restaurar padrão</button>
            <button type="button" class="btn btn-primary" onclick="ComprasPrevisoesApp.savePrazoConfig()">Salvar</button>
          </div>
        </div>
        <div id="cpol-root"></div>
      </div>`;
    if (window.ComprasPoliticaConfig) {
      if (ComprasPoliticaConfig._est.pol) ComprasPoliticaConfig.pintar(); else ComprasPoliticaConfig.abrir();
    }
    if (window.lucide) lucide.createIcons();
  },

  async init() {
    const root = document.getElementById("compras-previsoes-root");
    if (!root) return;
    if (!this.state.inited) {
      const range = this.defaultRange();
      this.state.startDate = range.startDate;
      this.state.endDate = range.endDate;
      this.state.inited = true;
      this.renderPage();
      this.ouvirFilaFiscal();
      this.garantirEmpreendimentos();
      await this.loadCompanies();
    }
    if (this.state.consulted) this.applyFilters();
    this.renderPage();
  },

  ouvirFilaFiscal() {
    if (this._filaOuvida || !window.FilaNotasFiscais) return;
    this._filaOuvida = true;
    FilaNotasFiscais.ouvir((lista) => {
      this._filaFiscal = lista || [];
      if (this.state && this.state.consulted && !this.state.loading) this.renderList();
    });
  },

  initConfig() {
    const root = document.getElementById("compras-config-root");
    if (!root) return;
    this.state.prazoDraft = this.loadPrazo();
    this.state.configInited = true;
    this.renderConfig();
  }
};

window.ComprasPrevisoesApp = ComprasPrevisoesApp;

document.addEventListener("tabChanged", function (e) {
  if (e.detail === "compras-previsoes" || e.detail === "construcao-compras") {
    ComprasPrevisoesApp.init();
  }
  if (e.detail === "compras-config") {
    ComprasPrevisoesApp.initConfig();
  }
  if (e.detail === "engenharia-caucao" || e.detail === "construcao-engenharia") {
    if (window.EngenhariaCaucaoApp && typeof EngenhariaCaucaoApp.init === "function") {
      EngenhariaCaucaoApp.init();
    } else if (typeof window.bootEngenhariaCaucao === "function") {
      window.bootEngenhariaCaucao();
    }
  }
});
