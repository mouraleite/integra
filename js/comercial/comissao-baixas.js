/* 29/12/2026 (pedido do Israel): validação das baixas da Webro (planilha "Contrato do Sienge · Data · Valor").
   Depois de um aditamento a Webro perde a referência e não sabe se o valor é a comissão da Moura Leite ou uma parcela
   do cliente a baixar no contas a receber. Cada linha é comparada com:
   - a comissão da Moura no CV (total ou uma parcela da programação), com tolerância de R$ 0,05;
   - as parcelas do título no Sienge: em aberto com o mesmo valor (original, corrigido ou saldo) = parcela a baixar;
     paga na data da baixa com o mesmo valor = parcela já baixada.
   Funções puras (navegador: window.ComissaoBaixas; Node: require), usadas pelo Controle de comissão. */
(function (raiz) {
  "use strict";
  const TOL = 0.05;
  const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const perto = (a, b) => Math.abs((Number(a) || 0) - (Number(b) || 0)) <= TOL;
  const fold = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

  /** Mesmo nome: igual sem acento, ou mesmo primeiro e último nome. */
  function mesmoNome(a, b) {
    const fa = fold(a), fb = fold(b);
    if (!fa || !fb) return false;
    if (fa === fb) return true;
    const ta = fa.replace(/[0-9]/g, " ").split(" ").filter(Boolean), tb = fb.replace(/[0-9]/g, " ").split(" ").filter(Boolean);
    return ta.length > 1 && tb.length > 1 && ta[0] === tb[0] && ta[ta.length - 1] === tb[tb.length - 1];
  }
  /** Chaves da unidade: inteira e só o último pedaço ("BLOCO 01 - A14-319" -> A14319), sem zero à esquerda. */
  function chavesUnidade(u) {
    const norm = (s) => fold(s).split(" ").filter(Boolean).map((t) => t.replace(/^0+(?=\d)/, "")).join("");
    const partes = String(u || "").split(/\s+-\s+/).map((p) => p.trim()).filter(Boolean);
    const out = new Set();
    if (u) out.add(norm(u));
    if (partes.length > 1) out.add(norm(partes[partes.length - 1]));
    out.delete("");
    return out;
  }
  function mesmaUnidade(a, b) {
    const ka = chavesUnidade(a);
    for (const k of chavesUnidade(b)) if (ka.has(k)) return true;
    return false;
  }

  /** Data da planilha (Date, "28/12/2026", "2026-12-28" ou número serial do Excel) -> AAAA-MM-DD. */
  function isoData(v) {
    if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10);
    if (typeof v === "number" && v > 20000) return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
    const t = String(v || "").trim();
    let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return m[1] + "-" + m[2] + "-" + m[3];
    m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (m) return m[3] + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0");
    return "";
  }
  function numero(v) {
    if (typeof v === "number") return v;
    const t = String(v || "").replace(/[^\d,.-]/g, "");
    return Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t) || 0;
  }

  /** Parcela do Sienge (/receivable-bills/{id}/installments) -> { numero, vencimento, valores, aberta, pagaEm }. */
  function parcelaSienge(inst) {
    const i = inst || {};
    const recs = Array.isArray(i.receipts) ? i.receipts : [];
    const pagaEm = recs.map((r) => isoData(r && (r.paymentDate || r.receiptDate || r.date))).filter(Boolean);
    if (!recs.length && i.receiptDate) pagaEm.push(isoData(i.receiptDate));
    const saldo = Number(i.balanceDue != null ? i.balanceDue : i.currentBalance);
    const aberta = isFinite(saldo) ? saldo > 0.009 : !pagaEm.length;
    const valores = [i.originalValue, i.value, i.correctedValue, i.currentBalance, i.balanceDue].map(Number).filter((x) => x > 0);
    return { numero: i.installmentNumber || i.installmentId || "", vencimento: isoData(i.dueDate || i.originalDueDate), valores, aberta, pagaEm };
  }

  /** baixa = { valor, data, tipo }; ctx = { achado, parcelas:[parcelaSienge], cv:{ mouraValor, programacao, cancelada } | null } */
  function classificarBaixa(baixa, ctx) {
    const v = r2(baixa && baixa.valor), c = ctx || {};
    const br = (n) => "R$ " + r2(n).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const dBr = (iso) => { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; };
    const cv = c.cv || null;
    const alvo = cv ? [r2(cv.mouraValor)].concat((cv.programacao || []).map((p) => r2(p && p.valor))).filter((x) => x > 0) : [];
    // 29/12/2026 (Israel): comissão parcelada. Cruza com as parcelas da comissão no relatório detalhado da Webro
    // (ctx.webro: [{ parcela, comissao, vencimento, pagamento }]) e confere a soma delas com a comissão do CV.
    const wb = (Array.isArray(c.webro) ? c.webro : []).filter((w) => w && Number(w.comissao) > 0);
    const wParc = wb.find((w) => perto(w.comissao, v));
    const somaW = r2(wb.reduce((t, w) => t + Number(w.comissao || 0), 0));
    const comissao = alvo.some((a) => perto(a, v)) || !!wParc;
    const parcelas = Array.isArray(c.parcelas) ? c.parcelas : [];
    const bate = (p) => (p.valores || []).some((x) => Number(x) > 0 && perto(x, v));
    const aberta = parcelas.find((p) => p.aberta && bate(p));
    const baixada = parcelas.find((p) => !p.aberta && bate(p) && (p.pagaEm || []).includes(String((baixa && baixa.data) || "")));
    const nomeP = (p) => "parcela " + (p.numero || "?") + (p.vencimento ? " (venc. " + dBr(p.vencimento) + ")" : "");
    let validada, conclusao;
    if (!c.achado) { validada = "Verificar"; conclusao = "Contrato não encontrado no Integra (título não localizado)"; }
    else if (comissao && aberta) { validada = "Verificar"; conclusao = "Valor igual à comissão do CV e à " + nomeP(aberta) + " em aberto"; }
    else if (comissao && wParc && !alvo.some((a) => perto(a, v))) {
      // 29/12/2026 (Israel, título 18440): só afirma quando a soma das parcelas da Webro confere com a comissão do CV;
      // senão é inconclusivo: "Provável comissão, conferir".
      const confere = !!cv && Math.abs(somaW - r2(cv.mouraValor)) <= 1;
      validada = confere ? "Sim" : "Verificar";
      conclusao = (confere ? "" : "Provável comissão, conferir: ") + "Comissão parcelada: parcela " + (wParc.parcela || "?") + " da comissão na Webro" + (wParc.vencimento ? " (venc. " + dBr(wParc.vencimento) + (wParc.pagamento ? ", paga em " + dBr(wParc.pagamento) : "") + ")" : "")
        + (cv ? " · " + wb.length + " parcela(s) somam " + br(somaW) + " de " + br(cv.mouraValor) + " no CV" + (confere ? " (confere)" : " (não confere)") : " · sem comissão da Moura Leite no CV para comparar");
    }
    else if (comissao) { validada = "Sim"; conclusao = "Comissão: bate com a comissão da Moura Leite no CV" + (cv && cv.cancelada ? " (contrato cancelado no CV)" : ""); }
    else if (aberta) { validada = "Não"; conclusao = "Parcela do cliente a baixar: " + nomeP(aberta) + " em aberto no contas a receber"; }
    else if (baixada) { validada = "Não"; conclusao = "Parcela do cliente já baixada: " + nomeP(baixada); }
    else if (!cv) { validada = "Verificar"; conclusao = "Sem comissão da Moura Leite no CV para este cliente e unidade, e nenhuma parcela em aberto com este valor"; }
    else { validada = "Verificar"; conclusao = "Não bate com a comissão do CV (" + br(cv.mouraValor) + ") nem com parcela em aberto"; }
    const tipo = String((baixa && baixa.tipo) || "").trim().toUpperCase();
    let aviso = "";
    if (validada === "Não" && tipo === "COM") aviso = "A Webro marcou como comissão (COM), mas é parcela do cliente";
    else if (validada === "Sim" && tipo !== "COM") aviso = "A Webro não marcou como comissão, mas o valor é a comissão";
    else if (validada === "Verificar" && wParc && tipo !== "COM") aviso = "A Webro não marcou como comissão; o valor coincide com uma parcela da comissão, mas não dá para afirmar";
    // 29/12/2026 (Israel, título 18440): parcela vencida no Sienge com outro valor: a baixa não quita parcela do cliente.
    const ref = String((baixa && baixa.data) || "") || new Date().toISOString().slice(0, 10);
    const venc = parcelas.filter((p) => p.aberta && p.vencimento && p.vencimento < ref && !bate(p)).sort((a, b) => a.vencimento.localeCompare(b.vencimento));
    if (venc.length && validada !== "Não") {
      const t = "Cliente tem " + venc.length + " parcela(s) vencida(s) no Sienge (mais antiga em " + dBr(venc[0].vencimento) + "), de valor diferente: esta baixa não quita parcela do cliente";
      aviso = aviso ? aviso + " · " + t : t;
    }
    return { validada, conclusao, aviso, comissaoCv: cv ? r2(cv.mouraValor) : null, parcela: aberta || baixada || null, parcelaComissao: wParc || null };
  }

  const api = { classificarBaixa, parcelaSienge, mesmoNome, mesmaUnidade, isoData, numero, TOL };
  if (typeof module === "object" && module.exports) module.exports = api;
  else raiz.ComissaoBaixas = api;
})(typeof window !== "undefined" ? window : this);
