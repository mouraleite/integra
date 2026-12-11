/* 10/12/2026: score do cliente de 0 a 1000, um só para a ficha (aba Comportamento, cartão do score e banner
   "Perfil Analítico"). Começa em 500 e soma/tira por parcela e por contrato:
   - parcela paga em dia ou antecipada: +2; paga com atraso: 1–7 dias −1, 8–30 −3, 31–90 −6, mais de 90 −10;
   - lote quitado: +60; lote comprado e em dia: +30; contrato em atraso hoje: −40; distrato: −120.
   - jurídico (11/12/2026): sub judice hoje −180; já passou pelo jurídico (e saiu) −150. Vale só um dos dois.
   Faixas: 800+ Excelente, 650–799 Bom, 450–649 Regular, 300–449 Atenção, abaixo de 300 Risco alto.
   Pesos padrão aqui; a equipe pode trocar em Contas a receber > Configurações > Score do cliente (settings/score_cliente).
   Funciona no navegador (window.ScoreCliente) e no node (testes). */
(function (raiz, fabrica) {
  const M = fabrica();
  if (typeof module === "object" && module.exports) module.exports = M;
  if (raiz) raiz.ScoreCliente = M;
})(typeof window !== "undefined" ? window : null, function () {
  const PESOS = {
    base: 500, emDia: 2, atraso7: -1, atraso30: -3, atraso90: -6, atrasoMais: -10,
    quitado: 60, adimplente: 30, inadimplente: -40, distrato: -120,
    // 11/12/2026: distrato de quem estava em dia na data do distrato perde metade (calculado a partir de "distrato").
    subJudice: -180, passouJuridico: -150
  };
  const FAIXAS = [
    { min: 800, nome: "Excelente", cor: "#15803d", grad: "linear-gradient(135deg, #105436, #1a7a50)", risco: "low" },
    { min: 650, nome: "Bom", cor: "#0d9488", grad: "linear-gradient(135deg, #0f766e, #14b8a6)", risco: "low" },
    { min: 450, nome: "Regular", cor: "#2563eb", grad: "linear-gradient(135deg, #0d6efd, #0dcaf0)", risco: "medium" },
    { min: 300, nome: "Atenção", cor: "#d97706", grad: "linear-gradient(135deg, #fd7e14, #ffc107)", risco: "medium" },
    { min: -Infinity, nome: "Risco alto", cor: "#dc2626", grad: "linear-gradient(135deg, #dc3545, #b02a37)", risco: "high" }
  ];
  let pesosSalvos = null;

  function pesos(extra) {
    const p = Object.assign({}, PESOS);
    [pesosSalvos, extra].forEach((o) => {
      if (!o || typeof o !== "object") return;
      Object.keys(PESOS).forEach((k) => { const v = Number(o[k]); if (o[k] !== "" && o[k] != null && Number.isFinite(v)) p[k] = v; });
    });
    p.distratoEmDia = Math.round(p.distrato / 2);
    return p;
  }
  const faixaDe = (score) => FAIXAS.find((f) => score >= f.min);

  // contratos: [{ situacao: "quitado"|"distratado"|"adimplente"|"inadimplente", parcelas: [dias, ...] }]
  // dias = data do recebimento − vencimento (≤ 0 = em dia ou antecipada). Distratos não contam parcelas.
  // info.juridico: "sub_judice" (está no sub judice hoje) | "passou" (já passou pelo jurídico) | vazio.
  function calcular(contratos, extra, info) {
    const p = pesos(extra);
    const n = { emDia: 0, atraso7: 0, atraso30: 0, atraso90: 0, atrasoMais: 0, quitado: 0, adimplente: 0, inadimplente: 0, distrato: 0, distratoEmDia: 0 };
    (contratos || []).forEach((c) => {
      const sit = String((c && c.situacao) || "").toLowerCase();
      if (sit === "distratado" || sit === "distrato") { if (c && c.distratoEmDia === true) n.distratoEmDia++; else n.distrato++; return; }
      if (sit === "acessorio") { /* título acessório: não é lote, só a pontualidade conta */ }
      else if (sit === "quitado") n.quitado++;
      else if (sit === "inadimplente") n.inadimplente++;
      else n.adimplente++;
      ((c && c.parcelas) || []).forEach((d) => {
        const v = Number(d);
        if (!Number.isFinite(v)) return;
        if (v <= 0) n.emDia++;
        else if (v <= 7) n.atraso7++;
        else if (v <= 30) n.atraso30++;
        else if (v <= 90) n.atraso90++;
        else n.atrasoMais++;
      });
    });
    const ROT = {
      emDia: "parcela(s) paga(s) em dia ou antecipada(s)", atraso7: "parcela(s) paga(s) com 1 a 7 dias de atraso",
      atraso30: "parcela(s) paga(s) com 8 a 30 dias de atraso", atraso90: "parcela(s) paga(s) com 31 a 90 dias de atraso",
      atrasoMais: "parcela(s) paga(s) com mais de 90 dias de atraso", quitado: "lote(s) quitado(s)",
      adimplente: "lote(s) em dia", inadimplente: "contrato(s) em atraso hoje", distrato: "distrato(s) com parcela vencida na data do distrato",
      distratoEmDia: "distrato(s) com o cliente em dia na data do distrato (metade dos pontos)",
      subJudice: "Cliente no sub judice hoje", passouJuridico: "Cliente já passou pelo jurídico"
    };
    const jur = String((info && info.juridico) || "");
    if (jur === "sub_judice") n.subJudice = 1; else if (jur === "passou") n.passouJuridico = 1;
    const composicao = Object.keys(ROT).filter((k) => n[k]).map((k) => ({ chave: k, qtd: n[k], peso: p[k], pontos: n[k] * p[k], texto: (k === "subJudice" || k === "passouJuridico" ? "" : n[k] + " ") + ROT[k] }));
    const bruto = p.base + composicao.reduce((t, c) => t + c.pontos, 0);
    const score = Math.max(0, Math.min(1000, Math.round(bruto)));
    const f = faixaDe(score);
    return { score, faixa: f.nome, cor: f.cor, gradiente: f.grad, risco: f.risco, composicao, contagem: n, pesos: p };
  }

  // Lê os pesos da equipe uma vez (settings/score_cliente); sem cadastro, ficam os padrões.
  async function carregarPesos() {
    try {
      if (typeof window === "undefined" || !window.DadosNucleo || typeof window.DadosNucleo.lerSetting !== "function") return pesos();
      const snap = await window.DadosNucleo.lerSetting("score_cliente");
      const d = snap && snap.exists && snap.exists() ? snap.data() : null;
      pesosSalvos = d && d.pesos ? d.pesos : null;
    } catch (e) { pesosSalvos = null; }
    return pesos();
  }
  function definirPesos(p) { pesosSalvos = p || null; }

  // No navegador: carrega os pesos da equipe pouco depois de abrir (o banco fica pronto depois do login).
  if (typeof window !== "undefined" && typeof setTimeout === "function") {
    const tentar = (n) => setTimeout(() => {
      if (window.DadosNucleo && typeof window.DadosNucleo.lerSetting === "function") carregarPesos();
      else if (n < 10) tentar(n + 1);
    }, 3000);
    tentar(0);
  }

  /* Contratos para o score a partir do Sienge (a mesma regra da ficha do cliente): customer-financial-statements
     (billsReceivable com parcelas e recebimentos) e receivable-bills (ativo, quitação, sub judice).
     Distrato: baixa por distrato/cancelamento (ou título inativo) sem saldo e sem quitação. Atraso de parcela paga:
     só recebimento genuíno; ignora baixas até 31/12/2016; até 31/12/2025 desconta 1 dia (compensação bancária). */
  const diaSeguro = (ds) => (!ds ? new Date() : (String(ds).indexOf("T") >= 0 ? new Date(ds) : new Date(ds + "T12:00:00")));
  function contratosDoSienge(debitBalance, receivableBills, agora) {
    const hoje = agora ? new Date(agora) : new Date();
    const W = typeof window !== "undefined" ? window : {};
    const ehBaixa = (rec) => (typeof W.isWriteOffReceipt === "function" ? W.isWriteOffReceipt(rec) : false);
    const saldo = (L) => (typeof W.installmentsOpenBalance === "function" ? W.installmentsOpenBalance(L) : L.reduce((t, i) => t + (Number(i && i.currentBalance) || 0), 0));
    return (debitBalance || []).map((contract) => {
      const cId = contract.billReceivableId || contract.receivableBillId;
      const rb = (receivableBills || []).find((x) => String(x.receivableBillId) === String(cId));
      const inst = contract.installments || [];
      const due = contract.dueInstallments || inst.filter((i) => !i.receipts || i.receipts.length === 0);
      const paid = contract.paidInstallments || inst.filter((i) => i.receipts && i.receipts.length > 0);
      const todas = due.concat(paid);
      let distr = false;
      todas.forEach((i) => (Array.isArray(i.receipts) ? i.receipts : []).forEach((r) => { if (ehBaixa(r)) distr = true; }));
      let situacao = "adimplente", maiorAtrasoHoje = 0, vencidasHoje = 0;
      due.forEach((i) => { if (!i.dueDate) return; const d = Math.round((hoje - new Date(i.dueDate + "T12:00:00")) / 86400000); if (d > 0) { vencidasHoje++; if (d > maiorAtrasoHoje) maiorAtrasoHoje = d; } });
      // 11/12/2026: só o título de contrato (CT) conta como lote. Sinal, taxa, renegociação etc. com baixa não são "lote quitado".
      const principal = !rb || !String(rb.documentId || "").trim() || String(rb.documentId).trim() === "CT";
      if (!principal) situacao = "acessorio";
      else if ((distr || (rb && rb.active === false)) && saldo(todas) <= 0.009 && !(rb && rb.payOffDate)) situacao = "distratado";
      else if (rb && rb.payOffDate) situacao = "quitado";
      else if (vencidasHoje) situacao = "inadimplente";
      // 11/12/2026: no distrato, o cliente estava em dia? Data do distrato = baixa por distrato mais recente. Parcela vencida
      // naquela data = vencimento antes dela sem recebimento genuíno (que não seja a baixa) até a data.
      let distratoData = "", distratoEmDia = null, distratoVencidas = 0;
      if (situacao === "distratado") {
        todas.forEach((i) => (i.receipts || []).forEach((r) => { const d = String(r.receiptDate || r.date || r.paymentDate || "").slice(0, 10); if (ehBaixa(r) && d > distratoData) distratoData = d; }));
        if (distratoData) {
          todas.forEach((i) => {
            const v = String(i.dueDate || "").slice(0, 10);
            if (!v || v >= distratoData) return;
            const pago = (i.receipts || []).some((r) => { const d = String(r.receiptDate || r.date || r.paymentDate || "").slice(0, 10); return !ehBaixa(r) && d && d <= distratoData; });
            if (!pago) distratoVencidas++;
          });
          distratoEmDia = distratoVencidas === 0;
        }
      }
      const parcelas = [];
      if (situacao !== "distratado") paid.forEach((i) => {
        if (!i.dueDate) return;
        let data = i.dueDate, recebimento = false, achou = false;
        const recs = i.receipts || [];
        if (recs.length) {
          recs.forEach((r) => {
            const t = String(r.type || r.receiptType || r.receiptTypeId || r.typeId || r.receiptId || "").toLowerCase();
            if (t === "2" || t.indexOf("recebimento") >= 0) recebimento = true;
            const d = r.receiptDate || r.date || r.paymentDate;
            if (d && (!achou || d > data)) { data = d; achou = true; }
          });
        } else {
          const t = String(i.receiptId || i.receiptType || "").toLowerCase();
          if (t === "2" || t.indexOf("recebimento") >= 0) recebimento = true;
          if (i.payOffDate) data = i.payOffDate; else if (i.receiptDate) data = i.receiptDate;
        }
        if (!recebimento) return;
        const rec = diaSeguro(data);
        let dias = Math.round((rec - diaSeguro(i.dueDate)) / 86400000);
        if (rec <= new Date("2016-12-31T23:59:59")) return;
        if (rec <= new Date("2025-12-31T23:59:59") && dias > 0) dias -= 1;
        if (dias >= -3000 && dias <= 3000) parcelas.push(dias);
      });
      return { titulo: String(cId || ""), situacao, parcelas, subJudice: !!(rb && rb.subjudice), vencidasHoje, maiorAtrasoHoje, unidade: (rb && rb.unityName) || "",
        documento: String((rb && rb.documentId) || "").trim(), distratoData, distratoEmDia, distratoVencidas };
    });
  }

  /* Jurídico do cliente (11/12/2026), lido do banco (window.sb):
     - sub judice hoje: cadastro do cliente (sienge_customers.is_subjudice), última foto da inadimplência (sub judice
       do Sienge), marcação do Integra (settings/subjudice_integra ligada) ou título do Sienge com sub judice;
     - já passou: entrou ou saiu do sub judice no cadastro, apareceu em alguma foto antiga, marcação desligada
       ou nota jurídica (jud_notes).
     Processo do cliente contra a empresa (processos_contra) volta à parte, como alerta (não tira ponto). */
  async function juridicoDoCliente(customerId, opts) {
    const sb = (opts && opts.sb) || (typeof window !== "undefined" ? window.sb : null);
    const id = String(customerId || "");
    const r = { status: "", motivos: [], entrada: null, saida: null, notas: 0, processosContra: 0, erro: "" };
    if (!sb || !id) return r;
    const pega = (p) => Promise.resolve(p).then((x) => x, () => ({ data: null }));
    const [cad, ult, hist, marc, notas, proc] = await Promise.all([
      pega(sb.from("sienge_customers").select("is_subjudice, subjudice_entry_date, subjudice_exit_date").eq("id", id).maybeSingle()),
      pega(sb.from("inadimplencia_snapshots").select("date, subjudice_detail").order("date", { ascending: false }).limit(1)),
      pega(sb.from("inadimplencia_snapshots").select("date").contains("subjudice_detail", { clients: [{ id }] }).order("date", { ascending: true }).limit(1)),
      pega(sb.from("configuracoes").select("valor").eq("chave", "settings/subjudice_integra").maybeSingle()),
      pega(sb.from("jud_notes").select("id, date").eq("customer_id", id).limit(200)),
      pega(sb.from("processos_contra").select("id").eq("customer_id", id).limit(50))
    ]);
    const c = cad && cad.data;
    const fotoHoje = ult && Array.isArray(ult.data) && ult.data[0];
    const naFotoHoje = !!(fotoHoje && fotoHoje.subjudice_detail && Array.isArray(fotoHoje.subjudice_detail.clients) && fotoHoje.subjudice_detail.clients.some((x) => x && String(x.id) === id));
    let m = marc && marc.data ? marc.data.valor : null;
    if (typeof m === "string") { try { m = JSON.parse(m); } catch (e) { m = null; } }
    const marcas = Object.values((m && m.clients) || {}).filter((x) => x && String(x.customerId) === id);
    const tituloSienge = ((opts && opts.contratos) || []).some((x) => x && x.subJudice);
    r.notas = notas && Array.isArray(notas.data) ? notas.data.length : 0;
    r.processosContra = proc && Array.isArray(proc.data) ? proc.data.length : 0;
    r.entrada = (c && c.subjudice_entry_date) || null; r.saida = (c && c.subjudice_exit_date) || null;
    const agora = [];
    if (c && c.is_subjudice) agora.push("marcado como sub judice no cadastro do Sienge");
    if (naFotoHoje) agora.push("está no sub judice da inadimplência de " + String(fotoHoje.date).split("-").reverse().join("/"));
    if (marcas.some((x) => x.on)) agora.push("marcado como sub judice no Integra");
    if (tituloSienge) agora.push("título com sub judice no Sienge");
    if (agora.length) { r.status = "sub_judice"; r.motivos = agora; return r; }
    const antes = [];
    if (r.entrada || r.saida) antes.push("entrou no sub judice" + (r.entrada ? " em " + String(r.entrada).slice(0, 10).split("-").reverse().join("/") : "") + (r.saida ? " e saiu em " + String(r.saida).slice(0, 10).split("-").reverse().join("/") : ""));
    const h = hist && Array.isArray(hist.data) && hist.data[0];
    if (h) antes.push("apareceu no sub judice da inadimplência em " + String(h.date).split("-").reverse().join("/"));
    if (marcas.length) antes.push("já foi marcado como sub judice no Integra");
    if (r.notas) antes.push(r.notas + " nota(s) jurídica(s) na ficha");
    if (antes.length) { r.status = "passou"; r.motivos = antes; }
    return r;
  }

  /* Vale a pena vender? (Black list do Comercial). nivel: "sim" | "cautela" | "nao" | "novo". */
  function vereditoVenda(res, d) {
    d = d || {};
    const n = (res && res.contagem) || {};
    const nao = [], cautela = [], bons = [];
    const distratos = (n.distrato || 0) + (n.distratoEmDia || 0);
    const semHistorico = !n.quitado && !n.adimplente && !n.inadimplente && !distratos;
    const obs = [];
    if (d.blackList) nao.push("está na black list do Comercial" + (d.blackList.motivo ? ": " + d.blackList.motivo : ""));
    if (d.juridico === "sub_judice") nao.push("está no sub judice (cobrança judicial) hoje");
    if (n.inadimplente) nao.push(n.inadimplente + " contrato(s) com parcela em atraso hoje");
    if (res && !semHistorico && res.score < 450 && !n.inadimplente && d.juridico !== "sub_judice") nao.push("score " + res.score + " (" + res.faixa + ")");
    if (d.juridico === "passou") cautela.push("já passou pelo jurídico");
    // 11/12/2026: distrato só pesa no veredito se for a maior parte do histórico; senão vira observação.
    if (distratos) {
      const txt = distratos + " distrato(s)" + (n.distratoEmDia ? " (" + n.distratoEmDia + " com o cliente em dia na data)" : "");
      if (distratos >= (n.quitado || 0) + (n.adimplente || 0)) cautela.push(txt); else obs.push(txt);
    }
    // Título acessório (sinal, taxa, renegociação) com parcela vencida há mais de 90 dias.
    (d.contratos || []).forEach((c) => {
      if (!c || c.situacao !== "acessorio" || !c.vencidasHoje) return;
      const t = "título " + c.titulo + (c.documento ? " (" + c.documento + ", não é lote)" : " (não é lote)") + " com " + c.vencidasHoje + " parcela(s) vencida(s) há até " + c.maiorAtrasoHoje + " dias";
      if (c.maiorAtrasoHoje > 90) cautela.push(t); else obs.push(t);
    });
    if (d.processosContra) cautela.push(d.processosContra + " processo(s) do cliente contra a empresa");
    if (n.atraso90 || n.atrasoMais) cautela.push(((n.atraso90 || 0) + (n.atrasoMais || 0)) + " parcela(s) paga(s) com mais de 30 dias de atraso");
    if (res && !semHistorico && res.score >= 450 && res.score < 650) cautela.push("score " + res.score + " (" + res.faixa + ")");
    if (n.quitado) bons.push(n.quitado + " lote(s) quitado(s)");
    if (n.emDia) bons.push(n.emDia + " parcela(s) paga(s) em dia");
    if (n.adimplente) bons.push(n.adimplente + " lote(s) em dia");
    if (nao.length) return { nivel: "nao", titulo: "Venda não recomendada", texto: "Só vender à vista ou depois de regularizar. Converse com o gestor antes de fechar.", motivos: nao.concat(cautela), bons, obs };
    if (semHistorico && !cautela.length) return { nivel: "novo", titulo: "Cliente sem histórico de compra", texto: "Sem contratos na Moura Leite: siga a análise de crédito padrão.", motivos: [], bons, obs };
    if (cautela.length) return { nivel: "cautela", titulo: "Vender com cautela", texto: "Pode vender com garantias: entrada maior, prazo menor ou análise de crédito reforçada, com aprovação do gestor.", motivos: cautela, bons, obs };
    return { nivel: "sim", titulo: "Pode vender", texto: "Bom pagador na Moura Leite. Venda liberada nas condições normais.", motivos: [], bons, obs };
  }

  return { PESOS, FAIXAS, calcular, pesos, carregarPesos, definirPesos, faixaDe, contratosDoSienge, juridicoDoCliente, vereditoVenda };
});
