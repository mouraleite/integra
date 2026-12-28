/* Boleto da parcela do mês (a vencer), 23/12/2026.
   Ficha atual (aba Simulação de vencidas) e ficha nova (extrato) usam a mesma função.
   - Parcela alvo: a parcela em aberto do título aberto que vence neste mês, de hoje em diante
     (a que já venceu segue o fluxo das vencidas).
   - Primeiro a 2ª via do Sienge: se existe, abre o PDF e não gera nada.
   - Sem 2ª via: o operador confirma e o Integra gera no Sienge pelo /prepayment-slip-register, no vencimento
     original e com o valor cheio (mesmo corpo do boleto avulso do back office, api/_lib/remessa-avulsa-email.js),
     pela conta corrente do centro de custo. Depois busca a 2ª via até 5 vezes; se não vier, avisa e não gera de novo.
   Só com clique e confirmação; nenhuma rotina automática. Nunca parcela de outro mês (antecipação fica na Quitação). */
(function () {
  "use strict";

  const ESPERA_MS = 2500;
  const TENTATIVAS = 5;
  let ocupado = false;

  const hojeIso = () => {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  };
  const dataBr = (iso) => { const p = String(iso || "").slice(0, 10).split("-"); return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : ""; };
  const brl = (v) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const avisar = (m) => (typeof window.mouraAlert === "function" ? window.mouraAlert(m) : alert(m));
  const confirmar = (m) => (typeof window.mouraConfirm === "function" ? window.mouraConfirm(m) : Promise.resolve(confirm(m)));
  const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const AS = () => window.AppState || {};

  function valorParcela(i) {
    const v = [i.currentBalanceWithAddition, i.currentBalance, i.correctedValueWithoutAdditions, i.correctedValue, i.value]
      .map(Number).find((x) => Number.isFinite(x) && x > 0);
    return v || 0;
  }

  /** Parcela em aberto que vence neste mês, de hoje em diante (ou null). */
  function parcelaDoMes() {
    const hoje = hojeIso();
    const mes = hoje.slice(0, 7);
    const lista = (AS().currentContractInstallments || []).filter((i) => {
      const venc = String(i.dueDate || "").slice(0, 10);
      const paga = Number(i.installmentSituation) === 2 || !!i.receiptDate;
      return !paga && venc.slice(0, 7) === mes && venc >= hoje && i.installmentId != null;
    }).sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));
    return lista[0] || null;
  }

  function tituloAberto() {
    const s = AS();
    const v = s.currentReceivableBillId || s.selectedSaleId || s.selectedContractId;
    return String(v == null ? "" : v).replace(/^B-/i, "").split("-")[0].trim();
  }

  function slipUsavel(slip) {
    if (typeof window.siengePaymentSlipIsUsable === "function") return window.siengePaymentSlipIsUsable(slip);
    return !!(slip && Array.isArray(slip.results) && slip.results[0]);
  }

  async function segundaVia(billId, installmentId) {
    const api = window.SiengeApiService;
    if (!api || typeof api.getPaymentSlipNotification !== "function") return null;
    const slip = await api.getPaymentSlipNotification(billId, installmentId).catch(() => null);
    if (!slipUsavel(slip)) return null;
    const r = slip.results[0];
    return { url: r.urlReport || r.url || "", linha: String(r.digitableLine || r.digitableNumber || "") };
  }

  function abrirPdf(sv) {
    if (sv && /^https:\/\//i.test(sv.url || "")) { window.open(sv.url, "_blank", "noopener"); return true; }
    if (sv && sv.linha) { avisar("Boleto encontrado, mas sem o PDF no Sienge. Linha digitável: " + sv.linha); return true; }
    return false;
  }

  // Conta do centro de custo (a marcada no Sienge), como o boleto avulso; sem conta no CC, a da empresa.
  async function contaDoTitulo() {
    const api = window.SiengeApiService || {};
    const s = AS();
    const cc = typeof window.resolveBoletoCostCenterId === "function" ? window.resolveBoletoCostCenterId(s.currentCostCenterId) : s.currentCostCenterId;
    let contas = [];
    let companyId = s.currentCompanyId || null;
    if (cc && typeof api.getCostCenterAvailableAccounts === "function") {
      try {
        const d = await api.getCostCenterAvailableAccounts(cc);
        if (d && (d.idCompany || d.companyId)) companyId = companyId || d.idCompany || d.companyId;
        contas = (d && (d.availables || d.availableCheckingAccounts || d.checkingAccounts || d.results)) || [];
      } catch (e) { contas = []; }
    }
    if (!contas.length && companyId && typeof api.getCheckingAccounts === "function") {
      try { const ca = await api.getCheckingAccounts(companyId); contas = (ca && ca.results) || []; } catch (e) { contas = []; }
    }
    const usaveis = contas.filter((c) => c && c.selected !== false && c.selected !== "N" && (c.accountNumber || c.number));
    const c = usaveis[0];
    return c ? { companyId: Number(companyId), conta: String(c.accountNumber || c.number).trim(), nome: c.accountName || c.name || "" } : { companyId: Number(companyId), conta: "" };
  }

  function auditar(status, resumo, billId, p) {
    try {
      if (!window.AuditService || typeof AuditService.logEvent !== "function") return;
      const u = AuditService.currentUser ? AuditService.currentUser() : {};
      const s = AS();
      AuditService.logEvent({
        module: "Cobrança", action: "Boleto da parcela do mês", status, summary: resumo,
        user: u.name, userEmail: u.email, customerId: s.selectedCustomerId,
        customerLabel: AuditService.customerLabel ? AuditService.customerLabel(s.selectedCustomerId) : "",
        titleId: billId, enterpriseId: s.currentCostCenterId,
        details: { parcela: p && p.installmentNumber, installmentId: p && p.installmentId, vencimento: p && String(p.dueDate || "").slice(0, 10) }
      });
    } catch (e) { /* auditoria não bloqueia o boleto */ }
  }

  async function gerar() {
    if (ocupado) return { status: "ocupado" };
    const p = parcelaDoMes();
    if (!p) { avisar("Não há parcela em aberto vencendo neste mês (de hoje em diante). Parcela já vencida: use a Simulação de vencidas."); return { status: "sem-parcela" }; }
    if (typeof window.boletoBloqueadoSubJudice === "function" && window.boletoBloqueadoSubJudice()) {
      avisar("Cliente sub judice. O Integra não gera boleto. Mesmo com pagamento integral, a emissão fica com o advogado da Moura Leite.");
      return { status: "subjudice" };
    }
    if (typeof window.assertInstallmentsAllowSiengeBoleto === "function" && !window.assertInstallmentsAllowSiengeBoleto([Number(p.installmentId)])) return { status: "bloqueado" };
    const billId = tituloAberto();
    if (!billId) { avisar("Título não identificado na ficha."); return { status: "sem-titulo" }; }
    ocupado = true;
    try {
      const sv = await segundaVia(billId, p.installmentId);
      if (sv && abrirPdf(sv)) return { status: "segunda-via" };
      const { companyId, conta, nome } = await contaDoTitulo();
      if (!companyId || !conta) { avisar("Sem empresa ou conta corrente no centro de custo deste título. O boleto não pode ser gerado pelo Integra."); return { status: "sem-conta" }; }
      const venc = String(p.dueDate || "").slice(0, 10);
      const ok = await confirmar("A parcela " + (p.installmentNumber || p.installmentId) + " (vence " + dataBr(venc) + ", " + brl(valorParcela(p)) + ") ainda não tem boleto no Sienge.\n\n"
        + "Gerar o boleto desta parcela no Sienge, no vencimento original, pela conta " + conta + (nome ? " (" + nome + ")" : "") + "?");
      if (!ok) return { status: "cancelado" };
      const corpo = {
        companyId, accountNumber: conta, newDueDate: venc,
        installments: [{ billId: Number(billId), installmentId: Number(p.installmentId) }],
        groupBy: "INSTALLMENT", matchDueDate: "ALL",
        calculatePresentValue: false, percentPresentValue: 0, correctAnnualInstallment: true
      };
      try {
        await window.SiengeApiService.registerPrepaymentSlip(corpo);
      } catch (e) {
        auditar("erro", "Sienge não gerou o boleto: " + String((e && e.message) || e).slice(0, 200), billId, p);
        avisar("O Sienge não gerou o boleto: " + String((e && e.message) || e).slice(0, 200));
        return { status: "erro" };
      }
      auditar("sucesso", "Boleto gerado no Sienge (parcela " + (p.installmentNumber || p.installmentId) + ", vencimento " + dataBr(venc) + ")", billId, p);
      let nova = null;
      for (let t = 0; t < TENTATIVAS && !nova; t++) {
        await esperar(BoletoMes._esperaMs != null ? BoletoMes._esperaMs : ESPERA_MS);
        nova = await segundaVia(billId, p.installmentId);
      }
      if (nova && abrirPdf(nova)) return { status: "gerado" };
      avisar("Boleto gerado no Sienge. A 2ª via ainda não ficou disponível: tente de novo em alguns minutos (o Integra não gera outro, só abre o que já existe).");
      return { status: "gerado-sem-pdf" };
    } finally {
      ocupado = false;
    }
  }

  /** Cartão "Parcela do mês (a vencer)" da aba Simulação de vencidas. */
  function cartao() {
    const el = document.getElementById("sim-parcela-mes");
    if (!el) return;
    const p = parcelaDoMes();
    if (!p) { el.style.display = "none"; el.innerHTML = ""; return; }
    el.style.display = "flex";
    el.innerHTML = `<div style="display:flex;flex-direction:column;gap:2px;min-width:0">
        <strong style="color:#14532d;font-size:.86rem">Parcela do mês (a vencer)</strong>
        <span style="font-size:.8rem;color:#475569">Parcela ${esc(p.installmentNumber || p.installmentId)} · vence ${esc(dataBr(p.dueDate))} · ${esc(brl(valorParcela(p)))}</span>
      </div>
      <button type="button" class="btn btn-primary" onclick="BoletoMes.gerar()" style="white-space:nowrap;padding:8px 14px;font-weight:600">Boleto da parcela do mês</button>`;
  }

  const BoletoMes = { parcelaDoMes, gerar, cartao, _esperaMs: null };
  window.BoletoMes = BoletoMes;
  window.boletoParcelaDoMes = gerar;
})();
