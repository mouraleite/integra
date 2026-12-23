/**
 * Estimativa de repasse/distribuição aos parceiros, sócios e terrenistas (funções puras, sem rede).
 * Porta a regra da Prestação de contas (js/financeiro/prestacao-contas.js: calcularParceria, distribuicaoApurada,
 * carregarRetencaoSaldo) e da Parametrização do parceiro (pctObra, contas fora da parceria, data de pagamento),
 * para a rotina diária do servidor (api/_lib/repasse-estimativa.js) e para testes em Node.
 *
 * Estimativa do mês = realizado (movimentos de caixa e banco do dia 1 até hoje)
 *                   + previsto até o último dia (a receber × taxa de recebimento - a pagar)
 *                   - retenção (impostos e despesas do mês seguinte ou valor fixo, se ligada na parceria).
 * Aproximações (avisadas no resultado): a guia de impostos não é reaberta por título; o IRPJ/CSLL do trimestre usa
 * o realizado dos meses anteriores do trimestre; a mista divide terrenista e empreendedores pelo resultado do mês.
 */
(function (root, factory) {
  if (typeof module !== "undefined" && module.exports) module.exports = factory(require("./br-calendar"));
  else root.RepasseEstimativaCore = factory(root.BrCalendar);
})(typeof self !== "undefined" ? self : this, function (Cal) {
  "use strict";

  const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const sem = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  const digitos = (s) => String(s || "").replace(/\D/g, "");
  const pad = (n) => String(n).padStart(2, "0");

  /** Documentos de previsão do Sienge: não somam a pagar/receber (a estimativa substitui). */
  const DOC_PREVISAO = { PRV: 1, PRVC: 1, PRVR: 1 };
  const ALIQ_PADRAO = { pis: 0.65, cofins: 3, irpj: 15, adicional: 10, limiteMensal: 20000, csll: 9, vendasIrpj: 8, vendasCsll: 12, financIrpj: 100, financCsll: 100, financNoPis: false };

  // ---------- cadastro da parceria ----------
  function kindOf(p) {
    const k = String((p && p.kind) || "parceria");
    return k === "sociedade" || k === "mista" ? k : "parceria";
  }
  const obraFromCc = (id) => { const d = digitos(id); return d.length >= 3 ? d.slice(0, -2) : d; };

  function centrosDaParceria(p) {
    const s = new Set();
    const add = (c) => { const id = c && typeof c === "object" ? c.id : c; if (id != null && String(id) !== "") s.add(String(id)); };
    ((p && p.costCenters) || []).forEach(add);
    ((p && p.obras) || []).forEach((o) => ((o && o.costCenters) || []).forEach(add));
    return s;
  }

  function obraDoCc(p, cc) {
    const id = String(cc || "");
    const obras = (p && p.obras) || [];
    return obras.find((o) => (o.costCenters || []).some((c) => String(c && c.id) === id))
      || obras.find((o) => String(o.code || "") === obraFromCc(id)) || null;
  }

  /** % do parceiro travado no centro de custo (perc_terrenista do CC do parceiro, ou 100 - perc_ml da base). */
  function pctTravado(obra, customCc) {
    if (!obra) return null;
    const cus = (id) => (customCc && (customCc[id] || customCc[String(id)])) || {};
    const lista = (obra.costCenters || []).map((c) => ({ id: String(c && c.id), name: String((c && c.name) || "") })).filter((c) => c.id);
    if (!lista.length) return null;
    const ehParc = (c) => String(cus(c.id).tipo_cc || "") !== "Corporativo" && (/parce(ir|ri)/i.test(c.name) || (num(cus(c.id).perc_terrenista) > 0 && !c.id.endsWith("00")));
    const parc = lista.find(ehParc);
    let pct = parc ? num(cus(parc.id).perc_terrenista) : 0;
    if (!(pct > 0)) {
      const base = lista.find((c) => !ehParc(c));
      const ml = base ? num(cus(base.id).perc_ml) : 0;
      if (ml > 0 && ml < 100) pct = Number((100 - ml).toFixed(2));
    }
    return pct > 0 ? pct : null;
  }
  function pctObra(obra, customCc) {
    if (!obra) return 0;
    const t = pctTravado(obra, customCc);
    return t != null ? t : num(obra.defaultPartnerShare);
  }

  function marcada(mapa, sid) {
    if (!mapa) return false;
    if (Object.prototype.hasOwnProperty.call(mapa, sid)) return !!mapa[sid];
    const nk = digitos(sid);
    return !!nk && Object.keys(mapa).some((k) => digitos(k) === nk && mapa[k]);
  }
  /** Conta fora da parceria nesta obra (marcada, ou grupo da visão DFC marcado sem a conta religada). */
  function contaForaDaObra(obra, conta, dfcGroups) {
    if (!obra) return false;
    const sid = String(conta || "");
    const nk = digitos(sid);
    const groups = dfcGroups || [];
    const g = groups.find((x) => (x.accounts || []).some((a) => String(a) === sid || (nk && digitos(a) === nk)));
    const ancs = [];
    let cur = g;
    while (cur) { ancs.push(cur.id); cur = cur.parentId ? groups.find((x) => x.id === cur.parentId) : null; }
    if (ancs.some((a) => obra.naNodes && obra.naNodes[a])) return !marcada(obra.inAccounts, sid);
    return marcada(obra.naAccounts, sid);
  }

  /** Fator da parte do parceiro numa conta (0 a 1). */
  function fatorConta(part, obra, conta, ctx) {
    if (!obra) return 0;
    if (contaForaDaObra(obra, conta, ctx && ctx.dfcGroups)) return 0;
    const sh = obra.accountShares || {};
    const id = String(conta || "");
    if (id && Object.prototype.hasOwnProperty.call(sh, id) && Number.isFinite(Number(sh[id]))) return Number(sh[id]) / 100;
    return pctObra(obra, ctx && ctx.customCc) / 100;
  }

  // ---------- classificação das contas ----------
  const ehDistrato = (nome, conta) => /distrat/i.test(String(nome || "") + " " + String(conta || ""));
  const ehDespesaBancaria = (conta, nome) => digitos(conta).indexOf("2050105") === 0 || /DESPESAS BANCARIAS|TARIFA DE BOLETO|TARIFA BANCARIA/.test(sem(nome));
  const ehImposto = (nome) => /\b(PIS|COFINS|CSLL|IRPJ)\b/.test(sem(nome));
  const ehFinanceira = (nome) => /APLICAC|RENDIMENT|RECEITAS? FINANCEIRAS?|JUROS SOBRE APLIC/.test(sem(nome));

  /** receita | despesa | repasse (repasse/distribuição de lucro não entra no resultado). */
  function classeConta(conta, nome, sinal) {
    const n = sem(nome);
    const d = digitos(conta);
    if (/REPASSE|DISTRIBUICAO DE LUCRO/.test(n)) return "repasse";
    if (ehDistrato(nome, conta) && d.charAt(0) === "2") return "despesa";
    if (d.indexOf("2050103") === 0 || /DESCONTO DE JUROS CONTRAT/.test(n)) return "receita";
    if (d.charAt(0) === "1") return "receita";
    if (d.charAt(0) === "2") return "despesa";
    return sinal > 0 ? "receita" : "despesa";
  }

  /** Parte de cada categoria (rateio do Sienge em %; sem rateio, divide igual). */
  function partesCategorias(cats) {
    const lista = (cats || []).filter(Boolean);
    const rates = lista.map((c) => Number(c.financialCategoryRate));
    const soma = rates.reduce((s, n) => s + (Number.isFinite(n) ? n : 0), 0);
    return lista.map((c, i) => ({ c, share: soma > 0 ? (Number.isFinite(rates[i]) ? rates[i] : 0) / soma : 1 / lista.length }));
  }

  const ehReapropriacao = (m) => /REAPROP/i.test(String((m && (m.accountNumber || m.bankMovementOriginId || "")) || "") + " " + String((m && m.bankMovementHistoricName) || ""));

  /**
   * Movimentos de caixa e banco → lançamentos { data, cc, conta, nome, classe, valor } nos centros da parceria.
   * Receita que sai (estorno) e despesa que entra (retenção da nota) ficam negativas.
   */
  function lancamentosDoBanco(movs, ccs, ate) {
    const out = [];
    (movs || []).forEach((m) => {
      const amount = Math.abs(num(m && m.bankMovementAmount));
      if (!amount || ehReapropriacao(m)) return;
      const data = String(m.bankMovementDate || m.paymentDate || "").slice(0, 10);
      if (ate && data && data > ate) return;
      const sinal = String(m.bankMovementOperationType || "").toUpperCase() === "E" ? 1 : -1;
      partesCategorias(m.financialCategories).forEach(({ c, share }) => {
        const cc = c.costCenterId != null ? String(c.costCenterId) : "";
        if (!cc || !ccs.has(cc)) return;
        const conta = String(c.financialCategoryId || "").trim();
        const nome = String(c.financialCategoryName || "");
        const classe = classeConta(conta, nome, sinal);
        let valor = amount * share;
        if (classe === "despesa" && sinal > 0) valor = -valor;
        if (classe === "receita" && (sinal < 0 || digitos(conta).charAt(0) === "2")) valor = -valor;
        out.push({ data, cc, conta, nome, classe, valor });
      });
    });
    return out;
  }

  /** Previsto a receber: parcelas com saldo vencendo de hoje até o fim do mês, nos centros da parceria. */
  function previstoReceber(rows, ccs, de, ate) {
    const out = [];
    const visto = {};
    (rows || []).forEach((r) => {
      if (!r) return;
      const doc = String(r.documentIdentificationId || "").trim().toUpperCase();
      if (doc === "CT" || doc === "TC" || DOC_PREVISAO[doc]) return;
      const due = String(r.dueDate || "").slice(0, 10);
      if (!due || due < de || due > ate) return;
      const saldo = num(r.correctedBalanceAmount != null ? r.correctedBalanceAmount : (r.balanceAmount != null ? r.balanceAmount : r.originalAmount));
      if (!(saldo > 0.009)) return;
      const k = String(r.billId) + "|" + String(r.installmentId) + "|" + due;
      if (visto[k]) return;
      visto[k] = true;
      const cats = Array.isArray(r.receiptsCategories) ? r.receiptsCategories : (Array.isArray(r.paymentsCategories) ? r.paymentsCategories : []);
      partesCategorias(cats).forEach(({ c, share }) => {
        const cc = c.costCenterId != null ? String(c.costCenterId) : "";
        if (!cc || !ccs.has(cc)) return;
        const conta = String(c.financialCategoryId || "");
        const nome = String(c.financialCategoryName || "");
        if (classeConta(conta, nome, 1) === "repasse") return;
        out.push({ data: due, cc, conta: conta || "1", nome: nome || "Recebimento previsto", classe: "receita", valor: saldo * share });
      });
    });
    return out;
  }

  /** Taxa de recebimento: (original - saldo) ÷ original das parcelas já vencidas na janela (0 a 1). */
  function taxaRecebimento(rows, ccs, de, ateExclusive) {
    let venc = 0;
    let rec = 0;
    const visto = {};
    (rows || []).forEach((r) => {
      if (!r) return;
      const doc = String(r.documentIdentificationId || "").trim().toUpperCase();
      if (doc === "CT" || doc === "TC" || DOC_PREVISAO[doc]) return;
      const due = String(r.dueDate || "").slice(0, 10);
      if (!due || due < de || due >= ateExclusive) return;
      const k = String(r.billId) + "|" + String(r.installmentId) + "|" + due;
      if (visto[k]) return;
      visto[k] = true;
      const cats = Array.isArray(r.receiptsCategories) ? r.receiptsCategories : (Array.isArray(r.paymentsCategories) ? r.paymentsCategories : []);
      if (!cats.some((c) => c && ccs.has(String(c.costCenterId)))) return;
      const orig = num(r.originalAmount);
      if (!(orig > 0)) return;
      const saldo = Math.max(0, num(r.balanceAmount != null ? r.balanceAmount : 0));
      venc += orig;
      rec += Math.max(0, Math.min(orig, orig - saldo));
    });
    if (!(venc > 0)) return { taxa: 1, vencido: 0, recebido: 0, amostra: false };
    return { taxa: Math.max(0, Math.min(1, rec / venc)), vencido: r2(venc), recebido: r2(rec), amostra: true };
  }

  /** Previsto a pagar: títulos com saldo de "de" até "ate" nos centros da parceria (sem PRV/PRVR/PRVC nem repasse). */
  function previstoPagar(rows, ccs, de, ate, opts) {
    const o = opts || {};
    const out = [];
    const visto = {};
    (rows || []).forEach((b) => {
      if (!b) return;
      const doc = String(b.documentIdentificationId || "").trim().toUpperCase();
      if (DOC_PREVISAO[doc] || doc === "DIST") return;
      const due = String(b.dueDate || "").slice(0, 10);
      if (!due || due < de || due > ate) return;
      const saldo = num(b.balanceAmount != null ? b.balanceAmount : b.originalAmount);
      if (!(saldo > 0.009)) return;
      const k = String(b.billId) + "|" + String(b.installmentId) + "|" + due;
      if (visto[k]) return;
      visto[k] = true;
      partesCategorias(b.paymentsCategories).forEach(({ c, share }) => {
        const cc = c.costCenterId != null ? String(c.costCenterId) : "";
        if (!o.todosCentros && (!cc || !ccs.has(cc))) return;
        const conta = String(c.financialCategoryId || "");
        const nome = String(c.financialCategoryName || "");
        const classe = classeConta(conta, nome, -1);
        if (classe === "repasse") return;
        out.push({ data: due, cc, conta, nome, classe: classe === "receita" ? "receita" : "despesa", valor: classe === "receita" ? -saldo * share : saldo * share });
      });
    });
    return out;
  }

  // ---------- apuração ----------
  /** Resultado por obra: receita, despesa, e a parte do parceiro de cada uma (como calcularParceria). */
  function apurar(part, lancs, ctx) {
    const kind = kindOf(part);
    const t = { rec: 0, desp: 0, recP: 0, despP: 0, vendas: 0, financeiras: 0, distratos: 0, bancarias: 0 };
    (lancs || []).forEach((l) => {
      if (l.classe === "repasse") return;
      const obra = obraDoCc(part, l.cc);
      const v = num(l.valor);
      if (ehDistrato(l.nome, l.conta)) {
        const vd = Math.abs(v);
        t.desp += vd;
        t.despP += vd * pctObra(obra, ctx && ctx.customCc) / 100;
        t.distratos += vd;
        return;
      }
      const f = kind === "parceria" ? fatorConta(part, obra, l.conta, ctx) : 1;
      if (l.classe === "receita") {
        t.rec += v; t.recP += v * f;
        if (ehFinanceira(l.nome)) t.financeiras += v; else t.vendas += v;
      } else {
        t.desp += v; t.despP += v * f;
        if (ehDespesaBancaria(l.conta, l.nome)) t.bancarias += v;
      }
    });
    Object.keys(t).forEach((k) => { t[k] = r2(t[k]); });
    t.vendas = r2(t.vendas - t.distratos);
    t.total = r2(t.recP - t.despP);
    return t;
  }

  /** Retenção de saldo (impostos + despesas do mês seguinte ou fixo), só se ligada na parceria. */
  function retencao(part, base, opts) {
    const r = (part && part.retencaoSaldo && typeof part.retencaoSaldo === "object") ? part.retencaoSaldo : {};
    if (!r.ativo) return null;
    const o = opts || {};
    const ali = Object.assign({}, ALIQ_PADRAO, o.aliquotas || {});
    const fatiaSpe = kindOf(part) === "mista" ? Math.max(0, 100 - (o.pctTerrenista || 0)) / 100 : 1;
    const vendas = (kindOf(part) === "mista" ? base.vendas + base.distratos : base.vendas) * fatiaSpe;
    const fin = base.financeiras * fatiaSpe;
    const basePis = vendas + (ali.financNoPis ? fin : 0);
    const pis = basePis > 0 ? basePis * ali.pis / 100 : 0;
    const cofins = basePis > 0 ? basePis * ali.cofins / 100 : 0;
    let irpj = 0;
    let csll = 0;
    const m = Number(String(o.ym || "").slice(5, 7));
    if (m && m % 3 === 0) {
      const tri = o.trimestreAnterior || { vendas: 0, financeiras: 0, distratos: 0 };
      const v = (kindOf(part) === "mista" ? tri.vendas + tri.distratos : tri.vendas) * fatiaSpe + vendas;
      const f = tri.financeiras * fatiaSpe + fin;
      const lucroI = v * ali.vendasIrpj / 100 + f * ali.financIrpj / 100;
      const lucroC = v * ali.vendasCsll / 100 + f * ali.financCsll / 100;
      const limite = ali.limiteMensal * 3;
      irpj = (lucroI > 0 ? lucroI * ali.irpj / 100 : 0) + (lucroI > limite ? (lucroI - limite) * ali.adicional / 100 : 0);
      csll = lucroC > 0 ? lucroC * ali.csll / 100 : 0;
    }
    let despesas = 0;
    if (r.despesaModo === "fixo") despesas = num(r.valorFixo);
    else despesas = (o.pagarMesSeguinte || []).filter((l) => l.classe === "despesa" && !ehImposto(l.nome)).reduce((s, l) => s + num(l.valor), 0);
    const total = r2(pis + cofins + irpj + csll + despesas);
    return { pis: r2(pis), cofins: r2(cofins), irpj: r2(irpj), csll: r2(csll), despesas: r2(despesas), modo: r.despesaModo === "fixo" ? "fixo" : "titulos", total };
  }

  function parteEmpresaModo(p) {
    const c = (p && p.parteEmpresa && typeof p.parteEmpresa === "object") ? p.parteEmpresa : {};
    if (c.modo === "titulo" || c.modo === "transferencia" || c.modo === "nenhum") return c.modo;
    return p && p.parteEmpresaTransferencia ? "transferencia" : "nenhum";
  }

  /** Divide o saldo a distribuir por pessoa (como distribuicaoApurada). */
  function distribuir(part, ap, ret, ctx) {
    const kind = kindOf(part);
    const c = ctx || {};
    const companies = c.companies || [];
    const socios = [];
    let saldoDist;
    let base;
    const retT = ret ? ret.total : 0;
    if (kind === "parceria") {
      const parteEmp = parteEmpresaModo(part) !== "nenhum";
      const parteParc = ap.total - retT;
      saldoDist = parteEmp ? ap.rec - ap.desp - retT : parteParc;
      base = parteEmp ? "Receita - despesas - retenção (100%)" : "Parte do parceiro - retenção";
      const credores = (part.socios || []).filter((x) => x && (x.id || x.name));
      const fatias = credores.filter((x) => x.id).length >= 2;
      const obras = (part.obras || []).filter((o) => o && o.code);
      const pcts = [...new Set(obras.map((o) => pctObra(o, c.customCc)))];
      const recT = ap.rec - ap.desp;
      const pctParte = pcts.length === 1 ? pcts[0] : (Math.abs(recT) > 0.004 ? ap.total * 100 / recT : 0);
      if (parteEmp) {
        const pe = (part.parteEmpresa && typeof part.parteEmpresa === "object") ? part.parteEmpresa : {};
        socios.push({ tipo: "empresa", modo: parteEmpresaModo(part), nome: parteEmpresaModo(part) === "titulo" ? String(pe.credorNome || "Parte da empresa") : String(part.companyName || "Empresa"),
          credorId: String(pe.credorId || ""), pct: r2(100 - pctParte), valor: r2(saldoDist - parteParc) });
      }
      credores.forEach((x) => {
        const fatia = fatias ? num(x.sharePct) : (credores.length === 1 ? 100 : 0);
        const valorP = r2(parteParc * fatia / 100);
        const pctP = pctParte * fatia / 100;
        const hold = ((x.holdings) || []).filter((h) => num(h.sharePct) > 0 && pctP > 0).map((h) => {
          const e = companies.find((k) => String(k.id) === String(h.companyId));
          return { tipo: "holding", companyId: String(h.companyId), holdingDe: String(x.name || x.id || ""), nome: e ? String(e.name || "") : String(h.name || h.companyId), pct: num(h.sharePct), valor: r2(valorP * num(h.sharePct) / pctP) };
        });
        const somaH = r2(hold.reduce((a, h) => a + h.valor, 0));
        socios.push({ tipo: "parceiro", credorId: String(x.id || ""), nome: String(x.name || ("Credor " + x.id)).trim(), pct: r2(fatia), valor: r2(valorP - somaH) });
        hold.forEach((h) => socios.push(h));
      });
    } else if (kind === "mista") {
      const terr = c.pctTerrenista != null ? c.pctTerrenista : pctObra((part.obras || [])[0], c.customCc);
      // Terrenista: a fatia dele no resultado sem as tarifas bancárias (ficam com os empreendedores).
      const baseTerr = r2((ap.rec - (ap.desp - ap.bancarias)) * terr / 100);
      const resto = r2(ap.rec - ap.desp - baseTerr - retT);
      saldoDist = r2(baseTerr + resto);
      base = "Terrenista e empreendedores (aproximado)";
      const lista = (part.socios || []).filter((s) => s && (s.name || s.id));
      const ehTerr = (s) => /terren/i.test(String(s.papel || s.role || ""));
      const t = lista.find(ehTerr);
      socios.push({ tipo: "terrenista", credorId: String((t && t.id) || (part.creditor && part.creditor.id) || ""), nome: String((t && t.name) || (part.creditor && part.creditor.name) || part.partnerName || "Terrenista"), pct: r2(terr), valor: baseTerr });
      const emp = lista.filter((s) => !ehTerr(s));
      const somaF = emp.reduce((a, s) => a + num(s.sharePct), 0) || 100;
      emp.forEach((s) => socios.push({ tipo: "socio", credorId: String(s.id || ""), nome: String(s.name || ""), pct: num(s.sharePct), valor: r2(resto * num(s.sharePct) / somaF) }));
    } else {
      saldoDist = r2(ap.rec - ap.desp - retT);
      base = "Resultado do mês - retenção";
      (part.socios || []).filter((s) => s && (s.name || s.id)).forEach((s) => {
        const e = s.companyId ? companies.find((k) => String(k.id) === String(s.companyId)) : null;
        socios.push({ tipo: e ? "empresa" : "socio", companyId: e ? String(e.id) : "", credorId: String(s.id || ""), nome: String(s.name || (e && e.name) || ""), pct: num(s.sharePct), valor: r2(saldoDist * num(s.sharePct) / 100) });
      });
    }
    return { saldoDist: r2(saldoDist), base, socios };
  }

  // ---------- data do repasse ----------
  function ultimoDia(ym) {
    const y = Number(ym.slice(0, 4));
    const m = Number(ym.slice(5, 7));
    return ym + "-" + pad(new Date(Date.UTC(y, m, 0)).getUTCDate());
  }
  function ehUtil(iso) {
    const y = Number(iso.slice(0, 4)); const m = Number(iso.slice(5, 7)); const d = Number(iso.slice(8, 10));
    const parts = { year: y, month: m, day: d, weekday: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
    return !Cal.isWeekend(parts) && !Cal.isHoliday(parts);
  }
  function proximoUtil(iso) {
    let d = iso;
    for (let i = 0; i < 15 && !ehUtil(d); i++) d = somaDias(d, 1);
    return d;
  }
  function somaDias(iso, n) {
    const t = new Date(iso + "T12:00:00Z");
    t.setUTCDate(t.getUTCDate() + n);
    return t.toISOString().slice(0, 10);
  }
  /**
   * Data do repasse da competência ym: "x dias úteis após o fechamento" ou dia fixo do mês seguinte.
   * Dia fixo em sábado, domingo ou feriado passa para o próximo dia útil.
   */
  function dataRepasse(part, ym) {
    const cred = (part && part.creditor) || {};
    const fim = ultimoDia(ym);
    if (cred.paymentDayMode === "businessDays") {
      const n = parseInt(cred.paymentBusinessDays, 10);
      if (n >= 1) return Cal.addBusinessDaysIso(fim, n);
    }
    const dia = parseInt(cred.paymentDay, 10);
    const prox = somaDias(fim, 1).slice(0, 7);
    if (dia >= 1) {
      const ult = Number(ultimoDia(prox).slice(8, 10));
      return proximoUtil(prox + "-" + pad(Math.min(dia, ult)));
    }
    // Sem configuração: 3º dia útil do mês seguinte (fechamento).
    return Cal.addBusinessDaysIso(fim, 3);
  }

  /**
   * Estimativa completa de uma parceria numa competência.
   * dados: { movs, receber, pagar, pagarProx, movsTri, hoje, ym, fechado, customCc, dfcGroups, companies, aliquotas }
   */
  function estimar(part, dados) {
    const d = dados || {};
    const ym = d.ym;
    const hoje = d.hoje;
    const fim = ultimoDia(ym);
    const ccs = centrosDaParceria(part);
    const ctx = { customCc: d.customCc || {}, dfcGroups: d.dfcGroups || [], companies: d.companies || [] };
    const realL = lancamentosDoBanco(d.movs, ccs, d.fechado ? fim : hoje);
    const real = apurar(part, realL, ctx);
    let prevRec = [];
    let prevPag = [];
    let taxa = { taxa: 1, amostra: false };
    if (!d.fechado && hoje <= fim) {
      taxa = taxaRecebimento(d.receber, ccs, somaDias(ym + "-01", -62), hoje);
      prevRec = previstoReceber(d.receber, ccs, hoje, fim).map((l) => Object.assign(l, { valor: l.valor * taxa.taxa }));
      prevPag = previstoPagar(d.pagar, ccs, hoje, fim);
    }
    const prev = apurar(part, prevRec.concat(prevPag), ctx);
    const tudo = apurar(part, realL.concat(prevRec, prevPag), ctx);
    const triL = lancamentosDoBanco(d.movsTri, ccs);
    const tri = apurar(part, triL, ctx);
    const pctTerr = kindOf(part) === "mista" ? pctObra((part.obras || [])[0], ctx.customCc) : 0;
    const proxIni = somaDias(fim, 1);
    const ret = retencao(part, tudo, {
      ym, aliquotas: d.aliquotas, pctTerrenista: pctTerr, trimestreAnterior: tri,
      pagarMesSeguinte: previstoPagar(d.pagarProx, ccs, proxIni, ultimoDia(proxIni.slice(0, 7)), { todosCentros: true })
    });
    const dist = distribuir(part, tudo, ret, Object.assign({}, ctx, { pctTerrenista: kindOf(part) === "mista" ? pctTerr : null }));
    const avisos = [];
    if (ret && Number(String(ym).slice(5, 7)) % 3 === 0) avisos.push("IRPJ/CSLL do trimestre pelo realizado dos meses anteriores.");
    if (kindOf(part) === "mista") avisos.push("Mista: divisão aproximada pelo resultado do mês.");
    if (taxa.amostra) avisos.push("A receber ajustado pela taxa de recebimento de " + Math.round(taxa.taxa * 1000) / 10 + "%.");
    return {
      id: String(part.id || ""),
      nome: String(part.partnerName || part.companyName || ""),
      kind: kindOf(part),
      companyId: String(part.companyId || ""),
      companyName: String(part.companyName || ""),
      ym,
      dataRepasse: dataRepasse(part, ym),
      fechado: !!d.fechado,
      realizado: { entradas: real.rec, saidas: real.desp, parteEntradas: real.recP, parteSaidas: real.despP },
      previsto: { receber: prev.rec, pagar: prev.desp, parteReceber: prev.recP, partePagar: prev.despP, taxaRecebimento: r2(taxa.taxa * 100) },
      retencao: ret,
      saldoDist: dist.saldoDist,
      base: dist.base,
      socios: dist.socios,
      avisos
    };
  }

  // ---------- cadeia de lucros entre empresas do grupo (23/12/2026) ----------
  // Rota aprovada em Contábil › Operações intercompany: { origem, destino, pct, planoSaida, contaEntrada, ... }.
  // A fatia da empresa sócia na distribuição da investida vira entrada estimada (Lucros Recebidos) na sócia,
  // no mesmo dia da saída. Só Lucros Recebidos: AFAC e aportes não entram (não são recorrentes).

  /** Empresas de origem em ordem de baixo para cima (13 antes da 12, a 12 antes da 1). */
  function ordemCadeia(rotas) {
    const lista = (rotas || []).filter((r) => r && r.origem && r.destino);
    const origens = [...new Set(lista.map((r) => String(r.origem)))];
    const feitas = new Set();
    const ordem = [];
    const visitar = (cid, pilha) => {
      if (feitas.has(cid) || pilha.has(cid)) return;
      pilha.add(cid);
      // quem manda para esta empresa vem antes dela
      lista.filter((r) => String(r.destino) === cid).forEach((r) => visitar(String(r.origem), pilha));
      pilha.delete(cid);
      feitas.add(cid);
      if (origens.indexOf(cid) >= 0) ordem.push(cid);
    };
    origens.slice().sort((a, b) => Number(a) - Number(b)).forEach((cid) => visitar(cid, new Set()));
    return ordem;
  }

  /**
   * Fatia da sócia na distribuição estimada da investida.
   * Sociedade e mista: o sócio cadastrado com o mesmo % (até 0,6 ponto de diferença); sem ele, o % da rota.
   * Parceria: a parte da empresa (a investida inteira pertence às sócias pelo % da rota).
   */
  function fatiaDaRota(item, rota) {
    const pct = num(rota && rota.pct);
    if (!(pct > 0) || !(num(item && item.saldoDist) > 0.009)) return { valor: 0, socio: null };
    const socios = (item.socios || []).filter(Boolean);
    if (kindOf(item) === "parceria") {
      const emp = socios.filter((s) => s.tipo === "empresa");
      return { valor: r2(emp.reduce((a, s) => a + num(s.valor), 0) * pct / 100), socio: emp[0] || null };
    }
    const cand = socios.filter((s) => s.tipo === "socio" || s.tipo === "empresa");
    const porId = cand.find((s) => s.companyId && String(s.companyId) === String(rota.destino));
    if (porId) return { valor: r2(num(porId.valor)), socio: porId };
    let melhor = null;
    cand.forEach((s) => {
      const d = Math.abs(num(s.pct) - pct);
      if (d <= 0.6 && (!melhor || d < melhor.d)) melhor = { s, d };
    });
    if (melhor) return { valor: r2(num(melhor.s.valor)), socio: melhor.s };
    const base = kindOf(item) === "mista" ? cand.reduce((a, s) => a + num(s.valor), 0) : num(item.saldoDist);
    return { valor: r2(base * pct / 100), socio: null };
  }

  /** Entrada vinda de baixo soma no resultado da sócia que também distribui (sociedade) e redivide pelos sócios. */
  function somarNaSocia(alvo, valor, de) {
    alvo.saldoDist = r2(num(alvo.saldoDist) + valor);
    (alvo.socios || []).forEach((s) => { s.valor = r2(num(s.valor) + valor * num(s.pct) / 100); });
    (alvo.entradasCadeia = alvo.entradasCadeia || []).push(de);
  }

  /**
   * Monta as entradas estimadas da cadeia e soma na sócia de baixo para cima.
   * itens: estimativas de todas as empresas (mutadas: socio.companyId, item.cadeia, sócia.saldoDist).
   * o: { hoje, pagos: { "empresa|AAAA-MM": { plano: valor pago no mês } }, nomes: { empresa: nome } }
   * A entrada cai na competência da sócia do mês em que o dinheiro chega (o realizado dela conta assim).
   * Se a investida já pagou o plano da rota naquele mês (metade da fatia ou mais), não estima de novo.
   */
  function cadeiaIntercompany(itens, rotas, o) {
    const op = o || {};
    const ativas = (rotas || []).filter((r) => r && r.origem && r.destino && String(r.origem) !== String(r.destino) && r.ativa !== false);
    const nomes = op.nomes || {};
    const entradas = [];
    const avisos = [];
    ordemCadeia(ativas).forEach((cid) => {
      ativas.filter((r) => String(r.origem) === cid).forEach((rota) => {
        const destino = String(rota.destino);
        (itens || []).filter((it) => it && String(it.companyId) === cid).forEach((it) => {
          const data = String(it.dataRepasse || "").slice(0, 10);
          if (!data || (op.hoje && data < op.hoje)) return;
          const f = fatiaDaRota(it, rota);
          if (!(f.valor > 0.009)) return;
          const ymE = data.slice(0, 7);
          const pagos = (op.pagos && op.pagos[cid + "|" + ymE]) || {};
          const pago = rota.planoSaida ? num(pagos[String(rota.planoSaida)]) : 0;
          if (pago >= f.valor * 0.5) {
            avisos.push("Empresa " + cid + " já pagou " + (rota.planoSaidaNome || rota.planoSaida) + " em " + ymE + ": a entrada na empresa " + destino + " não foi estimada de novo.");
            return;
          }
          if (f.socio) f.socio.companyId = destino;
          const ent = {
            key: "ent|" + cid + ">" + destino + "|" + it.id + "|" + it.ym,
            companyId: destino,
            companyName: nomes[destino] || "",
            deEmpresa: cid,
            deNome: nomes[cid] || String(it.companyName || ""),
            deItem: String(it.id || ""),
            ymOrigem: it.ym,
            data,
            valor: f.valor,
            pct: num(rota.pct),
            conta: String(rota.contaEntrada || ""),
            contaSaida: String(rota.contaSaida || ""),
            plano: String(rota.planoEntrada || "1040108"),
            planoNome: "Lucros Recebidos",
            tituloGerado: !!it.tituloGerado
          };
          entradas.push(ent);
          (it.cadeia = it.cadeia || []).push({ para: destino, paraNome: ent.companyName, pct: ent.pct, valor: f.valor, data });
          const alvo = (itens || []).find((x) => x && String(x.companyId) === destino && x.ym === ymE && kindOf(x) === "sociedade" && !x.fechado);
          if (alvo) somarNaSocia(alvo, f.valor, { de: cid, deNome: ent.deNome, valor: f.valor, data });
        });
      });
    });
    return { entradas, avisos };
  }

  return {
    DOC_PREVISAO, kindOf, centrosDaParceria, obraDoCc, pctObra, pctTravado, contaForaDaObra, fatorConta, classeConta,
    lancamentosDoBanco, previstoReceber, previstoPagar, taxaRecebimento, apurar, retencao, distribuir,
    dataRepasse, ultimoDia, ehUtil, proximoUtil, somaDias, estimar, parteEmpresaModo,
    ordemCadeia, fatiaDaRota, cadeiaIntercompany
  };
});
