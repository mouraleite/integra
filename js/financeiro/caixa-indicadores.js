/*
 * Caixa · regras compartilhadas (18/12/2026). Usado no Integra (Fluxo de caixa diário, Aplicações e Investimentos) e no
 * app de gestão (menu Saldo caixa). Cálculo puro, sem tela:
 *  - tipoConta: conta corrente, investimento ou mútuo (tipo do Sienge e, na falta, o nome da conta);
 *  - classificarPorHistorico / valorMovAplicacao / classificarMovAplicacao: movimento de uma conta de aplicação vira
 *    aporte, resgate, rendimento ou tarifas (IR/IOF/tarifa), com o sinal certo;
 *  - rendimentosConta: fluxo mês a mês de uma conta de aplicação, com o saldo de cada mês refeito para trás a partir
 *    do saldo de hoje, e o % do CDI no período (CDI mensal da série 4391 do BCB);
 *  - CHAVE_FOTO / COLECAO_FOTO: a "foto" que o Fluxo de caixa diário publica para o app (configuracoes,
 *    caixa_app_posicao/<empresa>); CHAVE_COMP: prazo mínimo da compromissada e saldo mínimo da conta corrente.
 */
(function (raiz) {
  "use strict";

  const COLECAO_FOTO = "caixa_app_posicao";
  const COLECAO_COMP = "caixa_diario";
  const DOC_COMP = "parametros_comp";
  const COMP_PADRAO = { prazo: 10, piso: 200000 };

  function fold(s) {
    return String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  }

  function normNum(v) {
    return String(v || "").trim().toUpperCase().replace(/\s+/g, "");
  }

  /** Tipo da conta: o que veio do Sienge (mútuo/investimento) manda; sem ele, o nome da conta. */
  function tipoConta(tiposSienge, numero, nome) {
    const types = tiposSienge || {};
    const sienge = types[normNum(numero)] || types[normNum(nome)] || "";
    if (sienge === "mutuo" || sienge === "investimento") return sienge;
    const txt = fold(numero + " " + nome);
    if (/MUTUO/.test(txt)) return "mutuo";
    if (/CDB|APLIC|INVEST|FUNDO|^FI[-\s]|\bFI\b|RENDA FIXA|\bRF\b|\bLCI\b|\bLCA\b|\bRDB\b|COMPROMISS|POUP/.test(txt)) return "investimento";
    return sienge || "corrente";
  }

  /** Prazo mínimo da compromissada e saldo mínimo da conta corrente, a partir do que foi gravado. */
  function lerComp(raw) {
    const r = raw || {};
    const p = Math.round(Number(r.prazo));
    const s = Number(r.piso);
    return {
      prazo: p >= 1 ? p : COMP_PADRAO.prazo,
      piso: r.piso != null && r.piso !== "" && Number.isFinite(s) && s >= 0 ? s : COMP_PADRAO.piso
    };
  }

  function classificarPorHistorico(mov) {
    const m = mov || {};
    const blob = fold([
      m.historic, m.history, m.bankMovementHistoricName, m.bankMovementOperationName,
      m.origin, m.originDescription, m.originId, m.bankMovementOriginId,
      m.documentType, m.documentIdentification, m.documentIdentificationName, m.observations, m.note,
      ...((m.financialCategories || []).map((c) => `${c.financialCategoryName || ""} ${c.financialCategoryId || ""}`))
    ].join(" "));
    if (/IRRF|\bIOF\b|TARIFA|IMPOSTO DE RENDA|\bIR SOBRE|RETIDO NA FONTE/.test(blob)) return "tarifas";
    if (/RENDIM|RENDTO|\bJUROS\b|RECEITA FINANCEIRA/.test(blob)) return "rendimento";
    if (/RESGATE/.test(blob)) return "resgate";
    if (/APLICA|APORTE/.test(blob)) return "aporte";
    return "";
  }

  /** Valor com sinal: o extrato pode vir sempre positivo, com crédito/débito no tipo da operação. */
  function valorMovAplicacao(mov) {
    const m = mov || {};
    const raw = Number(m.bankMovementAmount);
    if (!Number.isFinite(raw) || raw === 0) return 0;
    const abs = Math.abs(raw);
    const hint = classificarPorHistorico(m);
    if (hint === "resgate" || hint === "tarifas") return -abs;
    if (hint === "aporte" || hint === "rendimento") return abs;
    const type = fold(String(m.bankMovementOperationType || m.operationType || m.bankMovementOperationName || "").trim());
    if (/^(S|D)$/.test(type) || /DEBITO|DEBIT|^SAIDA$/.test(type) || type.includes("SAIDA")) return -abs;
    if (/^(E|C)$/.test(type) || /CREDITO|CREDIT|^ENTRADA$/.test(type) || type.includes("ENTRADA")) return abs;
    return raw;
  }

  function classificarMovAplicacao(mov) {
    const hint = classificarPorHistorico(mov);
    if (hint) return hint;
    const amount = valorMovAplicacao(mov);
    if (!amount) return "aporte";
    return amount >= 0 ? "aporte" : "resgate";
  }

  /** Últimos n meses terminando em fimYm ("AAAA-MM"), do mais antigo para o mais novo. */
  function mesesAte(fimYm, n) {
    const [y, m] = String(fimYm || "").split("-").map(Number);
    const out = [];
    if (!y || !m) return out;
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(y, m - 1 - i, 1);
      out.push(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"));
    }
    return out;
  }

  /** Só os dígitos do número da conta (como o Integra compara contas de aplicação). */
  function idConta(v) {
    const raw = String(v || "").trim();
    const dig = raw.replace(/\D/g, "");
    return dig || raw.toUpperCase();
  }

  function contaDoMov(mov) {
    const m = mov || {};
    return String(m.accountNumber || m.bankAccountNumber || m.checkingAccountNumber || m.account || "").trim();
  }

  /** CDI mensal (série 4391): [{ data: "01/11/2026", valor: "0.79" }] -> { "2026-11": 0.79 }. */
  function cdiPorMes(rows) {
    const out = {};
    (rows || []).forEach((r) => {
      const s = String((r && r.data) || "").trim();
      const br = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      const isoM = s.match(/^(\d{4})-(\d{1,2})/);
      const k = br ? `${br[3]}-${String(br[2]).padStart(2, "0")}` : (isoM ? `${isoM[1]}-${String(isoM[2]).padStart(2, "0")}` : "");
      if (!k) return;
      const n = Number(String(r.valor == null ? "" : r.valor).replace(",", ".").replace("%", ""));
      if (Number.isFinite(n) && n !== 0) out[k] = n;
    });
    return out;
  }

  /**
   * Fluxo mês a mês de uma conta de aplicação.
   * conta: { companyId, number, saldo } (saldo de hoje); movimentos: extrato da empresa (filtra a conta);
   * meses: ["AAAA-MM", ...] do mais antigo ao atual; cdi: { "AAAA-MM": % a.m. }.
   * O saldo de fim de cada mês é refeito para trás a partir do saldo de hoje, então fecha com o Sienge.
   */
  function rendimentosConta(conta, movimentos, meses, cdi) {
    const c = conta || {};
    const alvo = idConta(c.number);
    const lista = meses || [];
    const fluxo = {};
    lista.forEach((mk) => { fluxo[mk] = { mes: mk, aportes: 0, resgates: 0, rendimento: 0, tarifas: 0, saldo: 0, base: 0 }; });
    (movimentos || []).forEach((mov) => {
      if (String(mov.companyId || "") && String(c.companyId || "") && String(mov.companyId) !== String(c.companyId)) return;
      if (idConta(contaDoMov(mov)) !== alvo) return;
      const mk = String(mov.bankMovementDate || "").slice(0, 7);
      const f = fluxo[mk];
      if (!f) return;
      const kind = classificarMovAplicacao(mov);
      const v = valorMovAplicacao(mov);
      if (kind === "aporte") f.aportes += v;
      else if (kind === "resgate") f.resgates += v;
      else if (kind === "rendimento") f.rendimento += v;
      else f.tarifas += v;
    });
    let fim = Number(c.saldo) || 0;
    for (let i = lista.length - 1; i >= 0; i--) {
      const f = fluxo[lista[i]];
      f.saldo = fim;
      const mov = f.aportes + f.resgates + f.rendimento + f.tarifas;
      f.base = fim - mov;
      fim = f.base;
    }
    const linhas = lista.map((mk) => fluxo[mk]);
    const soma = (campo, arr) => (arr || linhas).reduce((s, f) => s + (Number(f[campo]) || 0), 0);
    const atual = linhas[linhas.length - 1] || { rendimento: 0, tarifas: 0 };
    // % do CDI: rendimento de cada mês sobre o saldo do início do mês, comparado ao CDI dos mesmos meses.
    let ganho = 0;
    let bench = 0;
    linhas.forEach((f) => {
      const k = Number((cdi || {})[f.mes]) || 0;
      if (!(f.base > 0.009) || !(k > 0)) return;
      ganho += (f.rendimento / f.base) * 100;
      bench += k;
    });
    const rendimento = soma("rendimento");
    const tarifas = soma("tarifas");
    return {
      meses: linhas,
      rendimentoMes: atual.rendimento,
      tarifasMes: atual.tarifas,
      rendimento,
      tarifas,
      liquido: rendimento + tarifas,
      aportes: soma("aportes"),
      resgates: soma("resgates"),
      pctCdi: bench > 0 ? (ganho / bench) * 100 : null
    };
  }

  const api = {
    COLECAO_FOTO, COLECAO_COMP, DOC_COMP, COMP_PADRAO,
    fold, normNum, tipoConta, lerComp,
    classificarPorHistorico, valorMovAplicacao, classificarMovAplicacao,
    mesesAte, idConta, contaDoMov, cdiPorMes, rendimentosConta
  };
  raiz.CaixaIndicadores = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
