/* Aditamento contratual (Gestão → Aditamento): mostra o contrato hoje, recebe as novas condições e gera o termo. */
(function () {
  const App = window.RelacionamentoApp;
  if (!App) return;

  const PERIODOS = {
    mensal: { label: "Mensal", meses: 1, plural: "mensais", demais: "nos meses subsequentes" },
    bimestral: { label: "Bimestral", meses: 2, plural: "bimestrais", demais: "a cada 2 (dois) meses" },
    trimestral: { label: "Trimestral", meses: 3, plural: "trimestrais", demais: "a cada 3 (três) meses" },
    semestral: { label: "Semestral", meses: 6, plural: "semestrais", demais: "a cada 6 (seis) meses" },
    anual: { label: "Anual", meses: 12, plural: "anuais", demais: "nos anos subsequentes" },
    unica: { label: "Parcela única", meses: 0, plural: "", demais: "" }
  };

  const INDICES = ["REAL", "IGP-M", "IPCA", "INCC", "INPC", "IPC-DI"];
  const DIAS_MENSAL = ["10", "15", "20"];
  // 17/12/2026: DadosNucleo.lerConfiguracao devolve o valor como texto JSON (fora das CHAVES_OBJETO); sem este parse
  // os pedidos nunca eram encontrados (nem o pop-up do administrador, nem o "aguardando" do operador após recarregar).
  function lerPedidos(v) {
    if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  }

  function hojeIso() {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const num2 = (v) => (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pct4 = (v) => (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 4, maximumFractionDigits: 4 }) + "%";
  const dmy = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(String(iso || "")) ? String(iso).slice(0, 10).split("-").reverse().join("/") : "—");
  const my = (iso) => (/^\d{4}-\d{2}/.test(String(iso || "")) ? String(iso).slice(5, 7) + "/" + String(iso).slice(0, 4) : "—");
  const extenso = (v) => (typeof window.valorPorExtensoBRL === "function" ? window.valorPorExtensoBRL(v) : "");

  /** Percentual ao mês. 0,008 e 0,80 viram 0,80. 1% é mora e não entra. */
  function taxaMensalPct(v) {
    if (v == null || v === "") return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return null;
    if (n > 0 && n <= 0.05) return Math.round(n * 100 * 10000) / 10000;
    return Math.round(n * 10000) / 10000;
  }

  function jurosDeObjeto(o) {
    if (!o || typeof o !== "object") return null;
    const tipo = String(o.interestType || o.interestTypeId || "").trim().toUpperCase();
    if (tipo === "N" || tipo === "NAO" || tipo === "NÃO") return 0;
    const bruto = o.interestPercentage != null && o.interestPercentage !== ""
      ? o.interestPercentage
      : (o.interestRate != null && Number(o.interestRate) > 0 && Number(o.interestRate) <= 0.05 ? o.interestRate : null);
    const pct = taxaMensalPct(bruto);
    if (pct == null) return null;
    if (Math.abs(pct - 1) < 0.051) return null;
    return pct;
  }

  function modaTaxa(lista) {
    const bag = new Map();
    lista.forEach((n) => {
      const k = Number(n).toFixed(4);
      bag.set(k, (bag.get(k) || 0) + 1);
    });
    let best = Number(lista[0]) || 0;
    let qtd = 0;
    bag.forEach((n, k) => {
      if (n > qtd) { qtd = n; best = Number(k); }
    });
    return best;
  }

  function lerTaxas(itens) {
    const taxas = [];
    let declarado = false;
    (itens || []).forEach((o) => {
      const n = jurosDeObjeto(o);
      if (n == null) return;
      declarado = true;
      if (n > 0.00001) taxas.push(n);
    });
    const reais = taxas.filter((n) => n >= 0.01);
    return { taxas: reais.length ? reais : taxas, declarado };
  }

  /**
   * Juros de parcelamento do título. Sinal e entrada trazem taxa simbólica
   * (0,0001%). A parcela mensal é a que diz se o contrato tem juros.
   * A taxa do cabeçalho e a da tabela vigente não entram quando o extrato não tem essa taxa.
   */
  function jurosParcelamento(ctx, lista) {
    const sale = (ctx && ctx.sale) || {};
    const bill = (ctx && ctx.bill) || {};
    const conds = []
      .concat(Array.isArray(bill.paymentConditions) ? bill.paymentConditions : [])
      .concat(Array.isArray(sale.paymentConditions) ? sale.paymentConditions : []);
    const todos = (lista || []).concat(conds).filter(Boolean);
    const mensal = (o) => typeof window.parcelaEhMensal === "function" && window.parcelaEhMensal(o);
    const simbolica = (o) => typeof window.parcelaTaxaSimbolica === "function" && window.parcelaTaxaSimbolica(o);
    const mensais = todos.filter(mensal);
    const leituraMensal = lerTaxas(mensais);
    if (leituraMensal.taxas.length) return modaTaxa(leituraMensal.taxas);
    if (mensais.length && leituraMensal.declarado) return 0;
    const demais = todos.filter((o) => !simbolica(o) && !mensal(o));
    const leituraDemais = lerTaxas(demais);
    if (leituraDemais.taxas.length) return modaTaxa(leituraDemais.taxas);
    if (demais.length && leituraDemais.declarado) return 0;
    const hoje = hojeIso();
    const futuras = (lista || []).filter((p) => {
      if (!p) return false;
      const due = String(p.dueDate || p.originalDueDate || "").slice(0, 10);
      const vp = Number(p.presentValue != null ? p.presentValue : p.presentValueAmount);
      const face = Number(p.currentBalance != null ? p.currentBalance : (p.originalValue != null ? p.originalValue : p.value));
      return /^\d{4}-\d{2}-\d{2}$/.test(due) && due >= hoje && Number.isFinite(vp) && vp > 0.009 && face > 0.009;
    });
    if (futuras.length) {
      const semDesconto = futuras.every((p) => {
        const vp = Number(p.presentValue != null ? p.presentValue : p.presentValueAmount);
        const face = Number(p.currentBalance != null ? p.currentBalance : (p.originalValue != null ? p.originalValue : p.value));
        return Math.abs(vp - face) <= 0.05;
      });
      if (semDesconto) return 0;
      const cab = jurosDeObjeto(sale);
      return cab != null && cab >= 0.01 ? cab : 0;
    }
    if ((lista || []).length) return 0;
    const cab = jurosDeObjeto(sale);
    return cab != null && cab >= 0.01 ? cab : 0;
  }

  /** Saldo presente da parcela: valor atualizado, com os acréscimos do extrato. */
  function saldoPresenteParcela(p, valorFace) {
    const comAcr = Number(
      p.currentBalanceWithAddition != null ? p.currentBalanceWithAddition
        : (p.correctedValueWithAdditions != null ? p.correctedValueWithAdditions : NaN)
    );
    if (Number.isFinite(comAcr) && comAcr > 0.009) return comAcr;
    const base = Number(p.currentBalance != null ? p.currentBalance : valorFace) || 0;
    const extra = Number(p.additionalValue != null ? p.additionalValue : (p.additionsValue != null ? p.additionsValue : 0)) || 0;
    return base + (extra > 0.009 ? extra : 0);
  }

  function parseValor(raw) {
    let s = String(raw == null ? "" : raw).replace(/[R$\s]/g, "");
    if (!s) return 0;
    if (s.indexOf(",") >= 0) s = s.replace(/\./g, "").replace(",", ".");
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  }

  function somarMeses(iso, meses) {
    const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return "";
    const dia = Number(m[3]);
    const base = new Date(Number(m[1]), Number(m[2]) - 1 + meses, 1);
    const ultimo = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
    return base.getFullYear() + "-" + String(base.getMonth() + 1).padStart(2, "0") + "-" + String(Math.min(dia, ultimo)).padStart(2, "0");
  }

  function juntarE(lista) {
    if (lista.length <= 1) return lista.join("");
    return lista.slice(0, -1).join(", ") + " e " + lista[lista.length - 1];
  }

  function periodoDoCodigo(codigo, qtd) {
    const c = String(codigo || "").toUpperCase();
    if (/^(PA|AN|A\d)/.test(c)) return "anual";
    if (/^PS/.test(c)) return "semestral";
    if (/^PT/.test(c)) return "trimestral";
    if (/^PB/.test(c)) return "bimestral";
    if (/^(PU|SI|SA|EN|AT|E\d)/.test(c) || qtd === 1) return qtd > 1 ? "mensal" : "unica";
    return "mensal";
  }

  function indiceReal(nome, id) {
    const n = String(nome || "").trim();
    if (String(id) === "0") return true;
    return !n || /^(real|0|sem\s*index|sem\s*reajuste)/i.test(n);
  }

  Object.assign(App, {
    _adiEl(id) {
      return document.getElementById(id);
    },

    _adiAoAbrir() {
      this.adiFecharParcelas();
      const c = this._adiEl("adi-conteudo");
      if (c) c.innerHTML = "";
      this._adiAtualizarBotao();
    },

    _adiLimpar() {
      this.adiFecharParcelas();
      const c = this._adiEl("adi-conteudo");
      if (c) c.innerHTML = "";
      const aviso = this._adiEl("adi-aviso");
      if (aviso) aviso.textContent = "";
      this._adiAtualizarBotao();
    },

    /** Gestão primeiro; depois o que o Sienge diz do contrato e das parcelas. */
    _adiMotivoBloqueio(ctx) {
      const g = String(RelacionamentoState.aditamentoStatusGestao || "").toLowerCase();
      if (/distrat|cancel/.test(g)) return "contrato distratado/cancelado";
      if (/quitad/.test(g)) return "contrato quitado";
      const sale = (ctx && ctx.sale) || {};
      const s = String(sale.status || "").toLowerCase();
      if (/distrat|cancel/.test(s) || sale.cancellationDate || String(sale.situation) === "3") return "contrato distratado/cancelado";
      if (/quit/.test(s) || (ctx && ctx.bill && ctx.bill.payOffDate)) return "contrato quitado";
      const atual = ctx && ctx.adiAtual;
      if (atual && atual.total > 0 && atual.abertas === 0) return "contrato quitado (todas as parcelas baixadas no Sienge)";
      return "";
    },

    _adiResumoAtual(ctx) {
      const lista = Array.isArray(ctx.installments) ? ctx.installments : [];
      const grupos = new Map();
      let valorPago = 0;
      let saldoAberto = 0;
      let pagas = 0;
      lista.forEach((p) => {
        const parts = typeof window.collectInstallmentTypeParts === "function" ? window.collectInstallmentTypeParts(p) : [];
        const chave = (typeof window.installmentConditionKey === "function" ? window.installmentConditionKey(p) : "") || parts[0] || "Parcelas";
        const label = parts[0] || chave;
        const due = this._dueKey(p.dueDate || p.originalDueDate || p.installmentDueDate || p.dataVencto);
        const valor = Number(p.originalValue != null ? p.originalValue : (p.value != null ? p.value : p.installmentValue)) || 0;
        const paga = this._installmentSettled(p);
        const saldo = paga ? 0 : saldoPresenteParcela(p, valor);
        if (paga) { pagas += 1; valorPago += valor; } else saldoAberto += saldo;
        if (!grupos.has(chave)) grupos.set(chave, { chave, label, itens: [] });
        grupos.get(chave).itens.push({ due, valor, paga, saldo });
      });
      const moda = (vals) => {
        const bag = new Map();
        vals.forEach((v) => { const k = Math.round(v * 100); bag.set(k, (bag.get(k) || 0) + 1); });
        let best = null;
        bag.forEach((n, k) => { if (!best || n > best.n) best = { k, n }; });
        return best ? best.k / 100 : 0;
      };
      const linhas = Array.from(grupos.values()).map((g) => {
        const itens = g.itens.slice().sort((a, b) => String(a.due).localeCompare(String(b.due)));
        const abertos = itens.filter((i) => !i.paga);
        const valores = itens.map((i) => i.valor);
        const min = Math.min.apply(null, valores);
        const max = Math.max.apply(null, valores);
        const mesDe = (iso) => { const m = String(iso || "").match(/^(\d{4})-(\d{2})/); return m ? Number(m[1]) * 12 + Number(m[2]) : null; };
        const saltos = itens.slice(1).map((it, k) => {
          const a = mesDe(itens[k].due);
          const b = mesDe(it.due);
          return a != null && b != null ? b - a : null;
        }).filter((n) => n > 0);
        return {
          chave: g.chave,
          label: g.label,
          meses: saltos.length ? moda(saltos) : null,
          qtd: itens.length,
          pagas: itens.length - abertos.length,
          abertas: abertos.length,
          valorParcela: moda(valores),
          variavel: max - min > 0.009,
          valorAberto: abertos.length ? moda(abertos.map((i) => i.valor)) : 0,
          total: valores.reduce((s, v) => s + v, 0),
          primeiro: itens[0] && itens[0].due,
          ultimo: itens.length && itens[itens.length - 1].due,
          proximo: abertos[0] && abertos[0].due
        };
      }).sort((a, b) => String(a.primeiro || "").localeCompare(String(b.primeiro || "")));

      const sale = ctx.sale || {};
      const conds = Array.isArray(sale.paymentConditions) ? sale.paymentConditions : [];
      const juros = jurosParcelamento(ctx, lista);
      let indice = "";
      let indiceAchado = false;
      conds.concat(lista).some((o) => {
        if (!o) return false;
        const nome = o.indexerName || o.indexerDescription || (typeof o.indexer === "string" ? o.indexer : (o.indexer && (o.indexer.name || o.indexer.description))) || "";
        const id = o.indexerId != null ? o.indexerId : (o.indexer && typeof o.indexer === "object" ? o.indexer.id : null);
        if (!nome && id == null) return false;
        indiceAchado = true;
        indice = indiceReal(nome, id) ? "REAL" : String(nome || ("Índice " + id)).trim();
        return indice !== "REAL";
      });

      return {
        linhas,
        total: lista.length,
        pagas,
        abertas: lista.length - pagas,
        valorPago,
        saldoAberto,
        valorContrato: Number(sale.contractValue || sale.updatedContractValue || 0) || linhas.reduce((s, l) => s + l.total, 0),
        juros,
        indice: indiceAchado ? indice : "",
        comReajuste: indiceAchado && indice !== "REAL"
      };
    },

    _adiFormPadrao(atual) {
      const linhas = atual.linhas.filter((l) => l.abertas > 0).map((l) => ({
        tipo: String(l.chave || l.label || ""),
        periodo: this._adiPeriodoDe(l.chave || l.label, l.abertas, atual),
        qtd: l.abertas,
        valor: l.valorAberto,
        venc: l.proximo || ""
      }));
      return {
        juros: atual.juros != null ? atual.juros : 0,
        reajuste: atual.comReajuste ? "com" : "sem",
        indice: atual.comReajuste ? atual.indice : "REAL",
        linhas: linhas.length ? linhas : [{ tipo: "", periodo: "mensal", qtd: 1, valor: 0, venc: "" }]
      };
    },

    _adiPreparar(ctx) {
      ctx.adiAtual = this._adiResumoAtual(ctx);
      ctx.adiForm = this._adiFormPadrao(ctx.adiAtual);
      ctx.adiBloqueio = this._adiMotivoBloqueio(ctx);
      this._adiRender(ctx);
      this._adiCarregarTipos();
    },

    /** Tipos de condição do Sienge com "Gera boleto (Sienge)" ligado em Comercial → Condições de Pagamento. */
    _adiTiposHabilitados() {
      const permite = typeof window.paymentConditionAllowsBoleto === "function" ? window.paymentConditionAllowsBoleto : () => true;
      return (this._adiTipos || []).filter((t) => permite(t.id));
    },

    async _adiCarregarTipos() {
      if (this._adiTipos) return this._adiTipos;
      const cp = window.CondicoesPagamentoApp;
      if (cp && Array.isArray(cp.items) && cp.items.length) {
        this._adiTipos = cp.items.map((t) => ({ id: String(t.id), name: String(t.name || t.id) }));
      } else if (window.SiengeApiService && typeof SiengeApiService.getPaymentConditionTypes === "function") {
        try {
          this._adiTiposP = this._adiTiposP || SiengeApiService.getPaymentConditionTypes();
          const lista = await this._adiTiposP;
          this._adiTipos = (lista || []).map((t) => (cp && cp.normalizeItem ? cp.normalizeItem(t) : t)).filter(Boolean)
            .map((t) => ({ id: String(t.id), name: String(t.name || t.description || t.id) }))
            .sort((a, b) => a.id.localeCompare(b.id, "pt-BR", { numeric: true }));
        } catch (e) {
          console.warn("[Aditamento] tipos de condição", e);
          this._adiTiposP = null;
          return [];
        }
      }
      const ctx = this._adiCtx();
      if (ctx && this._adiEl("adi-pop")) this._adiRedesenharLinhas(ctx);
      return this._adiTipos || [];
    },

    /**
     * Periodicidade da condição: intervalo real das parcelas desse código no contrato; senão o nome
     * do tipo no Sienge ("Parcelas Semestrais"…); senão o código. Uma parcela só é parcela única.
     */
    _adiPeriodoDe(tipo, qtd, atual) {
      const codigo = String(tipo || "").trim();
      if (qtd === 1) return "unica";
      const porMeses = { 1: "mensal", 2: "bimestral", 3: "trimestral", 6: "semestral", 12: "anual" };
      const noContrato = ((atual || (this._adiCtx() || {}).adiAtual || {}).linhas || []).find((l) => String(l.chave || l.label) === codigo);
      if (noContrato && porMeses[noContrato.meses]) return porMeses[noContrato.meses];
      const nome = ((this._adiTipos || []).find((t) => t.id === codigo) || {}).name || "";
      if (/mensa/i.test(nome)) return "mensal";
      if (/bimestr/i.test(nome)) return "bimestral";
      if (/trimestr/i.test(nome)) return "trimestral";
      if (/semestr/i.test(nome)) return "semestral";
      if (/anua/i.test(nome)) return "anual";
      const p = periodoDoCodigo(codigo, qtd);
      return p === "unica" ? "mensal" : p;
    },

    /** Motivo de a condição estar incompleta ou fora da regra; vazio quando está certa. */
    _adiProblemaLinha(l) {
      if (!l) return "condição vazia";
      if (!l.tipo) return "escolha a condição";
      if (!(Number.isInteger(l.qtd) && l.qtd >= 1)) return "informe a quantidade";
      if (!(Number.isFinite(l.valor) && l.valor > 0)) return "informe o valor da parcela";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(l.venc || ""))) return "escolha o 1º vencimento";
      if (l.venc < hojeIso()) return "o 1º vencimento não pode ser retroativo";
      if (l.qtd > 1 && !DIAS_MENSAL.includes(l.venc.slice(8, 10))) return "parcelas recorrentes só vencem nos dias 10, 15 ou 20";
      return "";
    },

    _adiResumoHtml(ctx) {
      const a = ctx.adiAtual;
      const adimpl = ctx.adimplencia || { adimplente: true, label: "Adimplente" };
      const esc = (s) => this._escDoc(s);
      const reajuste = !a.indice ? "não informado" : (a.indice === "REAL" ? "Sem reajuste" : a.indice);
      return `
        <div class="adi-resumo">
          <div><span>Valor do contrato</span><strong>${brl(a.valorContrato)}</strong></div>
          <div><span>Parcelas pagas</span><strong>${a.pagas} de ${a.total}</strong><small>${brl(a.valorPago)}</small></div>
          <div><span>Saldo presente</span><strong>${brl(a.saldoAberto)}</strong><small>${a.abertas} parcela(s)</small></div>
          <div><span>Juros hoje</span><strong>${a.juros != null ? pct4(a.juros) : "—"}</strong><small>ao mês</small></div>
          <div><span>Reajuste hoje</span><strong>${esc(reajuste)}</strong></div>
          <div><span>Situação</span><strong class="${adimpl.adimplente ? "adi-ok" : "adi-ruim"}">${esc(adimpl.label || "—")}</strong></div>
        </div>`;
    },

    _adiHojeHtml(ctx) {
      const a = ctx.adiAtual;
      const esc = (s) => this._escDoc(s);
      const quitadas = a.linhas.filter((l) => l.abertas === 0);
      const abertas = a.linhas.filter((l) => l.abertas > 0);
      const linhaAberta = (l) => `<tr>
            <td><strong>${esc(l.label)}</strong></td>
            <td class="adi-num">${l.pagas} pagas · <strong>${l.abertas} em aberto</strong></td>
            <td class="adi-num">${brl(l.valorAberto || l.valorParcela)}${l.variavel ? ' <small title="As parcelas desta condição não têm todas o mesmo valor; aparece o valor mais comum.">(varia)</small>' : ""}</td>
            <td>${my(l.proximo || l.primeiro)} a ${my(l.ultimo)}</td>
          </tr>`;
      const linhaQuitadas = quitadas.length ? `<tr class="adi-quitadas">
            <td colspan="4"><i data-lucide="check-circle-2"></i> Já quitadas: ${esc(quitadas.map((l) => l.label).join(", "))}
              <small>(${quitadas.reduce((s, l) => s + l.qtd, 0)} parcela(s) · ${brl(quitadas.reduce((s, l) => s + l.total, 0))})</small></td>
          </tr>` : "";
      const corpo = a.linhas.length
        ? abertas.map(linhaAberta).join("") + linhaQuitadas
        : `<tr><td colspan="4" class="adi-vazio">Não consegui ler as parcelas deste título no Sienge.</td></tr>`;
      return `
        <section class="adi-col">
          <h4 class="adi-col-tit"><i data-lucide="file-text"></i> Como está hoje</h4>
          <table class="adi-tab">
            <thead><tr><th>Condição</th><th class="adi-num">Parcelas</th><th class="adi-num">Valor da parcela</th><th>Em aberto</th></tr></thead>
            <tbody>${corpo}</tbody>
          </table>
        </section>`;
    },

    _adiNovoHtml(ctx) {
      return `
        <section class="adi-col adi-col-novo">
          <div class="adi-lbl-row">
            <h4 class="adi-col-tit"><i data-lucide="pencil-line"></i> Como vai ficar</h4>
            <span class="adi-acoes">
              <button type="button" class="btn btn-outline btn-sm" onclick="RelacionamentoApp.adiRestaurar()" title="Voltar para as parcelas em aberto de hoje"><i data-lucide="rotate-ccw"></i> Restaurar padrão</button>
              <button type="button" class="btn btn-primary btn-sm" onclick="RelacionamentoApp.adiAdicionarLinha()"><i data-lucide="plus"></i> Adicionar condição</button>
            </span>
          </div>
          <div class="adi-linhas-scroll">
            <table class="adi-tab adi-tab-edit">
              <thead><tr><th></th><th>Condição</th><th class="adi-num">Qtde.</th><th class="adi-num">Valor da parcela</th><th class="adi-num">Total</th><th>1º vencimento</th><th></th></tr></thead>
              <tbody id="adi-linhas">${this._adiLinhasHtml(ctx)}</tbody>
            </table>
          </div>
          <div id="adi-totais" class="adi-totais"></div>
        </section>`;
    },

    /** Resumo de tamanho fixo na tela do aditamento; a edição das parcelas fica no pop-up. */
    _adiParcelasCardHtml(ctx) {
      return `
        <section class="adi-parc">
          <div id="adi-parc-resumo" class="adi-parc-resumo">${this._adiParcelasResumoHtml(ctx)}</div>
          <button type="button" class="btn btn-primary" onclick="RelacionamentoApp.adiAbrirParcelas()"><i data-lucide="table-2"></i> Ver e editar parcelas</button>
        </section>`;
    },

    _adiParcelasResumoHtml(ctx) {
      const a = ctx.adiAtual;
      const f = ctx.adiForm;
      const esc = (s) => this._escDoc(s);
      const MAX = 4;
      const lista = (itens) => (itens.length > MAX
        ? itens.slice(0, MAX - 1).concat([`<li class="adi-parc-mais">+ ${itens.length - (MAX - 1)} condição(ões)</li>`])
        : itens).join("");
      const abertas = a.linhas.filter((l) => l.abertas > 0);
      const quitadas = a.linhas.filter((l) => l.abertas === 0);
      const hoje = abertas.map((l) => `<li><strong>${esc(l.label)}</strong> ${l.abertas} × ${brl(l.valorAberto || l.valorParcela)}<span>${my(l.proximo || l.primeiro)} a ${my(l.ultimo)}</span></li>`);
      if (quitadas.length) hoje.push(`<li class="adi-parc-mais">Já quitadas: ${esc(quitadas.map((l) => l.label).join(", "))}</li>`);
      let total = 0;
      const novas = f.linhas.map((l, i) => {
        const problema = this._adiProblemaLinha(l);
        if (problema) return `<li class="adi-atencao">Condição ${i + 1}: ${esc(problema)}</li>`;
        total += l.qtd * l.valor;
        const p = PERIODOS[l.periodo] || PERIODOS.mensal;
        const ult = this._adiUltimoVenc(l);
        return `<li><strong>${esc(l.tipo || p.label)}</strong> ${l.qtd} × ${brl(l.valor)} <small>${esc(p.label.toLowerCase())}</small><span>${dmy(l.venc)}${ult && ult !== l.venc ? " a " + dmy(ult) : ""}</span></li>`;
      });
      const diff = total - a.saldoAberto;
      return `
        <div class="adi-parc-col">
          <div class="adi-lbl">Como está hoje</div>
          <ul>${hoje.length ? lista(hoje) : '<li class="adi-vazio">Sem parcelas lidas do Sienge.</li>'}</ul>
          <div class="adi-parc-rod">Saldo presente <strong>${brl(a.saldoAberto)}</strong> · ${a.abertas} parcela(s)</div>
        </div>
        <div class="adi-parc-seta" aria-hidden="true">→</div>
        <div class="adi-parc-col adi-parc-novo">
          <div class="adi-lbl">Como vai ficar</div>
          <ul>${lista(novas)}</ul>
          <div class="adi-parc-rod">Total <strong>${brl(total)}</strong> · Diferença <strong class="${Math.abs(diff) < 1 ? "adi-ok" : "adi-atencao"}">${diff > 0 ? "+" : ""}${brl(diff)}</strong></div>
        </div>`;
    },

    adiAbrirParcelas() {
      const ctx = this._adiCtx();
      if (!ctx) return;
      let pop = this._adiEl("adi-pop");
      if (!pop) {
        pop = document.createElement("div");
        pop.id = "adi-pop";
        pop.className = "doc-modal adi-pop";
        pop.setAttribute("role", "dialog");
        pop.setAttribute("aria-modal", "true");
        document.body.appendChild(pop);
      }
      this._adiPopRender(ctx);
    },

    _adiPopRender(ctx) {
      const pop = this._adiEl("adi-pop");
      if (!pop) return;
      const sub = this._adiEl("adi-modal-sub");
      pop.innerHTML = `
        <div class="doc-modal-panel adi-pop-panel">
          <div class="crm-card" style="margin:0;display:flex;flex-direction:column;max-height:inherit;">
            <div class="crm-card-header adi-pop-head">
              <div>
                <h3 style="margin:0;font-size:1.1rem;color:var(--color-primary);">Parcelas: como está hoje e como vai ficar</h3>
                ${sub && sub.textContent ? `<div class="doc-modal-sub">${this._escDoc(sub.textContent)}</div>` : ""}
              </div>
              <button type="button" class="btn btn-fechar" onclick="RelacionamentoApp.adiFecharParcelas()">Fechar</button>
            </div>
            <div class="adi-pop-body">
              <div class="adi-grid">${this._adiHojeHtml(ctx)}${this._adiNovoHtml(ctx)}</div>
            </div>
            <div class="adi-pop-rodape">
              <button type="button" class="btn btn-primary" style="height:40px;min-width:150px;justify-content:center;" onclick="RelacionamentoApp.adiFecharParcelas()"><i data-lucide="check"></i> Concluir</button>
            </div>
          </div>
        </div>`;
      if (window.lucide) lucide.createIcons();
      this._adiAtualizar();
    },

    adiFecharParcelas() {
      this.adiCalFechar();
      const pop = this._adiEl("adi-pop");
      if (this._adiPopKey) document.removeEventListener("keydown", this._adiPopKey);
      if (!pop) return;
      pop.remove();
      if (this._adiCtx()) this._adiAtualizar();
    },

    _adiAjustesHtml(ctx) {
      const a = ctx.adiAtual;
      const f = ctx.adiForm;
      const esc = (s) => this._escDoc(s);
      return `
        <div class="adi-ajustes">
          <div>
            <div class="adi-lbl">Juros de parcelamento</div>
            <div class="adi-depara">
              <span>de <strong>${a.juros != null ? pct4(a.juros) : "—"}</strong> para</span>
              <input type="text" class="form-control adi-in adi-in-juros" id="adi-juros" inputmode="decimal" value="${esc(String(f.juros).replace(".", ","))}" oninput="RelacionamentoApp.adiCampo('juros', this.value)">
              <span>% ao mês</span>
            </div>
          </div>
          <div>
            <div class="adi-lbl">Reajuste anual</div>
            <div class="adi-reaj">
              <label class="adi-radio"><input type="radio" name="adi-reajuste" value="sem" ${f.reajuste === "sem" ? "checked" : ""} onchange="RelacionamentoApp.adiCampo('reajuste', 'sem')"> Sem reajuste</label>
              <label class="adi-radio"><input type="radio" name="adi-reajuste" value="com" ${f.reajuste === "com" ? "checked" : ""} onchange="RelacionamentoApp.adiCampo('reajuste', 'com')"> Com</label>
              <select class="form-control adi-in adi-in-indice" id="adi-indice" onchange="RelacionamentoApp.adiCampo('indice', this.value)">
                <option value="">Índice…</option>
                ${INDICES.concat([f.indice, a.comReajuste ? a.indice : ""].filter((i) => i && !INDICES.includes(i)))
                  .filter((i, n, l) => l.indexOf(i) === n)
                  .map((i) => `<option value="${esc(i)}" ${f.indice === i ? "selected" : ""}>${esc(i)}</option>`).join("")}
              </select>
            </div>
          </div>
        </div>`;
    },

    /** Cada item que pode mudar no termo, comparando o contrato de hoje com o que está sendo editado. */
    _adiMudancas(ctx) {
      const a = ctx.adiAtual;
      const f = ctx.adiForm;
      const dif = this._adiDiferencas(ctx);
      const padrao = this._adiFormPadrao(a).linhas;
      const novas = f.linhas;
      const nomeTipos = (ls) => ls.map((l) => l.tipo || (PERIODOS[l.periodo] || PERIODOS.mensal).label).join(", ") || "—";
      const soma = (ls) => ls.reduce((s, l) => s + (l.qtd || 0), 0);
      const vencs = novas.map((l) => l.venc).filter(Boolean).sort();
      const idxValor = novas.map((l, i) => i).filter((i) => !padrao[i] || Math.abs((padrao[i].valor || 0) - (novas[i].valor || 0)) > 0.009);
      const valorDetalhe = () => {
        if (idxValor.length !== 1) return `${idxValor.length} condições com valor novo`;
        const i = idxValor[0];
        const nome = novas[i].tipo || (PERIODOS[novas[i].periodo] || PERIODOS.mensal).label;
        return padrao[i] ? `${nome}: ${brl(padrao[i].valor)} → ${brl(novas[i].valor)}` : `${nome}: ${brl(novas[i].valor)} (nova)`;
      };
      const jurosHoje = a.juros != null ? Number(a.juros) : null;
      const jurosNovo = Number.isFinite(f.juros) ? f.juros : 0;
      const reajHoje = a.comReajuste ? String(a.indice || "").toUpperCase() : "";
      const reajNovo = f.reajuste === "com" ? String(f.indice || "").toUpperCase() : "";
      const reajLbl = (v) => v || "sem reajuste";
      return [
        { id: "condicao", label: "Condição de pagamento", texto: "condição de pagamento", muda: !!dif.condicao,
          detalhe: dif.condicao ? `${nomeTipos(padrao)} → ${nomeTipos(novas)}` : nomeTipos(padrao) },
        { id: "qtd", label: "Quantidade de parcelas", texto: "quantidade de parcelas", muda: !!dif.qtd,
          detalhe: dif.qtd ? `${soma(padrao)} → ${soma(novas)}` : `${soma(padrao)} em aberto` },
        { id: "valor", label: "Valor das parcelas", texto: "valor das parcelas", muda: !!dif.valor,
          detalhe: dif.valor ? valorDetalhe() : "mesmos valores" },
        { id: "venc", label: "Vencimentos", texto: "vencimentos", muda: !!dif.venc,
          detalhe: dif.venc ? (vencs[0] ? `1º em ${dmy(vencs[0])}` : "a definir") : "mesmas datas" },
        { id: "juros", label: "Juros de parcelamento", texto: "juros de parcelamento", muda: jurosHoje != null && Math.abs(jurosNovo - jurosHoje) > 0.00001,
          detalhe: jurosHoje != null && Math.abs(jurosNovo - jurosHoje) > 0.00001 ? `${pct4(jurosHoje)} → ${pct4(jurosNovo)}` : (jurosHoje != null ? pct4(jurosHoje) + " ao mês" : "não informado") },
        { id: "reajuste", label: "Reajuste", texto: "reajuste do contrato", muda: reajHoje !== reajNovo,
          detalhe: reajHoje !== reajNovo ? `${reajLbl(reajHoje)} → ${reajLbl(reajNovo)}` : reajLbl(reajHoje) }
      ];
    },

    _adiMudancasHtml(ctx) {
      const esc = (s) => this._escDoc(s);
      const itens = this._adiMudancas(ctx);
      const n = itens.filter((m) => m.muda).length;
      return `
        <div class="adi-mud-cont ${n ? "" : "adi-mud-nada"}">${n ? `${n} ${n === 1 ? "item muda" : "itens mudam"}` : "Nada mudou ainda: edite as parcelas, os juros ou o reajuste"}</div>
        ${this._adiRegraVencHtml(ctx)}
        <ul class="adi-mud-lista">${itens.map((m) => `
          <li class="${m.muda ? "adi-mud-sim" : ""}">
            <i data-lucide="${m.muda ? "circle-check" : "circle-minus"}"></i>
            <span><strong>${esc(m.label)}</strong><small>${m.muda ? "" : "mantém · "}${esc(m.detalhe)}</small></span>
          </li>`).join("")}
        </ul>`;
    },

    _adiTestemunhasHtml(ctx) {
      const users = typeof window.getDistratoWitnessUsers === "function" ? window.getDistratoWitnessUsers() : [];
      const t = ctx.adiTestemunhas || (ctx.adiTestemunhas = { 1: "", 2: "" });
      const esc = (s) => this._escDoc(s);
      const select = (n) => {
        const outro = String(t[n === 1 ? 2 : 1] || "");
        const opts = users.filter((u) => String(u.id) !== outro).map((u) => {
          const rg = u.doc_rg || u.rg || "";
          return `<option value="${esc(u.id)}" ${String(u.id) === String(t[n]) ? "selected" : ""}>${esc(u.name || u.nome || "")}${rg ? " — RG " + esc(rg) : ""}</option>`;
        }).join("");
        return `<label class="adi-test-campo"><span>Testemunha ${n}</span>
          <select class="form-control adi-in" id="adi-test-${n}" onchange="RelacionamentoApp.adiTestemunha(${n}, this.value)"><option value="">Selecione…</option>${opts}</select></label>`;
      };
      return `
        <div class="adi-testemunhas" id="adi-testemunhas">
          ${users.length
            ? `<div class="adi-test-grid">${select(1)}${select(2)}</div>`
            : `<div class="adi-atencao">Nenhum usuário marcado como testemunha. Ligue “Assina documentos como testemunha” no cadastro de usuários.</div>`}
        </div>`;
    },

    adiTestemunha(n, valor) {
      const ctx = this._adiCtx();
      if (!ctx) return;
      ctx.adiTestemunhas = ctx.adiTestemunhas || { 1: "", 2: "" };
      ctx.adiTestemunhas[n] = String(valor || "");
      const box = this._adiEl("adi-testemunhas");
      if (box) box.outerHTML = this._adiTestemunhasHtml(ctx);
      this._adiAtualizarBotao();
    },

    _adiTestemunhaEscolhida(ctx, n) {
      const id = ctx && ctx.adiTestemunhas ? String(ctx.adiTestemunhas[n] || "") : "";
      if (!id) return null;
      const users = typeof window.getDistratoWitnessUsers === "function" ? window.getDistratoWitnessUsers() : [];
      return users.find((u) => String(u.id) === id) || null;
    },

    /** Uma condição só pode aparecer em uma linha: as usadas nas outras linhas ficam desabilitadas. */
    _adiTipoOptions(l, i, ctx) {
      const esc = (s) => this._escDoc(s);
      const tipos = this._adiTiposHabilitados();
      const atual = String(l.tipo || "");
      const usados = new Set(((ctx && ctx.adiForm.linhas) || []).filter((x, k) => k !== i && x.tipo).map((x) => String(x.tipo)));
      const extra = atual && !tipos.some((t) => t.id === atual) ? [{ id: atual, name: this._adiTipos ? "não gera boleto no Sienge" : "" }] : [];
      const carregando = !this._adiTipos ? `<option value="" disabled>Carregando condições…</option>` : "";
      return `<option value="" ${atual ? "" : "selected"}>Condição…</option>${carregando}` +
        extra.concat(tipos).map((t) => {
          const usado = usados.has(t.id) && t.id !== atual;
          return `<option value="${esc(t.id)}" ${t.id === atual ? "selected" : ""} ${usado ? "disabled" : ""}>${esc(t.id)}${t.name && t.name !== t.id ? " · " + esc(t.name) : ""}${usado ? " (já usada)" : ""}</option>`;
        }).join("");
    },

    _adiVencHtml(l, i) {
      return `<button type="button" class="form-control adi-in adi-cal-btn${l.venc ? "" : " is-vazio"}" onclick="RelacionamentoApp.adiCalAbrir(${i}, this)">
          <span>${l.venc ? dmy(l.venc) : "Escolher data"}</span><i data-lucide="calendar"></i>
        </button>`;
    },

    /** Dia permitido no 1º vencimento: nunca retroativo; com mais de uma parcela, só 10, 15 ou 20. */
    _adiDiaPermitido(l, iso) {
      if (iso < hojeIso()) return false;
      return !(l && l.qtd > 1) || DIAS_MENSAL.includes(iso.slice(8, 10));
    },

    adiCalAbrir(i, btn) {
      const ctx = this._adiCtx();
      if (!ctx || !ctx.adiForm.linhas[i]) return;
      const l = ctx.adiForm.linhas[i];
      const base = /^\d{4}-\d{2}/.test(String(l.venc || "")) && l.venc >= hojeIso() ? l.venc : hojeIso();
      this._adiCal = { i, ano: Number(base.slice(0, 4)), mes: Number(base.slice(5, 7)) - 1, btn };
      this._adiCalRender();
      if (!this._adiCalFora) {
        this._adiCalFora = (e) => {
          const pop = this._adiEl("adi-cal-pop");
          if (pop && !pop.contains(e.target) && !(this._adiCal && this._adiCal.btn && this._adiCal.btn.contains(e.target))) this.adiCalFechar();
        };
        this._adiCalEsc = (e) => { if (e.key === "Escape") { e.stopPropagation(); this.adiCalFechar(); } };
      }
      document.addEventListener("mousedown", this._adiCalFora, true);
      document.addEventListener("keydown", this._adiCalEsc, true);
    },

    adiCalFechar() {
      const pop = this._adiEl("adi-cal-pop");
      if (pop) pop.remove();
      this._adiCal = null;
      if (this._adiCalFora) document.removeEventListener("mousedown", this._adiCalFora, true);
      if (this._adiCalEsc) document.removeEventListener("keydown", this._adiCalEsc, true);
    },

    adiCalMes(delta) {
      const c = this._adiCal;
      if (!c) return;
      const d = new Date(c.ano, c.mes + delta, 1);
      const hoje = hojeIso();
      if (d.getFullYear() * 12 + d.getMonth() < Number(hoje.slice(0, 4)) * 12 + Number(hoje.slice(5, 7)) - 1) return;
      c.ano = d.getFullYear();
      c.mes = d.getMonth();
      this._adiCalRender();
    },

    adiCalEscolher(iso) {
      const c = this._adiCal;
      const ctx = this._adiCtx();
      if (!c || !ctx || !ctx.adiForm.linhas[c.i]) return;
      if (!this._adiDiaPermitido(ctx.adiForm.linhas[c.i], iso)) return;
      const i = c.i;
      this.adiCalFechar();
      this.adiLinha(i, "venc", iso);
      this._adiRedesenharLinhas(ctx);
    },

    _adiCalRender() {
      const c = this._adiCal;
      const ctx = this._adiCtx();
      if (!c || !ctx) return;
      const l = ctx.adiForm.linhas[c.i];
      const hoje = hojeIso();
      const nomes = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
      const noMesAtual = c.ano * 12 + c.mes <= Number(hoje.slice(0, 4)) * 12 + Number(hoje.slice(5, 7)) - 1;
      const primeiro = new Date(c.ano, c.mes, 1).getDay();
      const dias = new Date(c.ano, c.mes + 1, 0).getDate();
      const cel = [];
      for (let k = 0; k < primeiro; k++) cel.push(`<span></span>`);
      for (let d = 1; d <= dias; d++) {
        const iso = `${c.ano}-${String(c.mes + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        const ok = this._adiDiaPermitido(l, iso);
        const cls = [iso === l.venc ? "is-sel" : "", iso === hoje ? "is-hoje" : ""].filter(Boolean).join(" ");
        cel.push(ok
          ? `<button type="button" class="${cls}" onclick="RelacionamentoApp.adiCalEscolher('${iso}')">${d}</button>`
          : `<button type="button" class="${cls}" disabled>${d}</button>`);
      }
      let pop = this._adiEl("adi-cal-pop");
      if (!pop) {
        pop = document.createElement("div");
        pop.id = "adi-cal-pop";
        pop.className = "adi-cal-pop";
        document.body.appendChild(pop);
      }
      pop.innerHTML = `
        <div class="adi-cal-cab">
          <button type="button" ${noMesAtual ? "disabled" : ""} onclick="RelacionamentoApp.adiCalMes(-1)" aria-label="Mês anterior">‹</button>
          <strong>${nomes[c.mes].charAt(0).toUpperCase() + nomes[c.mes].slice(1)} de ${c.ano}</strong>
          <button type="button" onclick="RelacionamentoApp.adiCalMes(1)" aria-label="Próximo mês">›</button>
        </div>
        <div class="adi-cal-sem">${["D", "S", "T", "Q", "Q", "S", "S"].map((s) => `<span>${s}</span>`).join("")}</div>
        <div class="adi-cal-dias">${cel.join("")}</div>
        <div class="adi-cal-nota">${l.qtd > 1 ? "Parcelas recorrentes: só dias 10, 15 ou 20." : "Parcela única: qualquer dia a partir de hoje."}</div>`;
      const r = c.btn && document.body.contains(c.btn) ? c.btn.getBoundingClientRect() : null;
      if (r) {
        const w = pop.offsetWidth;
        const h = pop.offsetHeight;
        pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + "px";
        pop.style.top = (r.bottom + 4 + h > window.innerHeight - 8 ? Math.max(8, r.top - h - 4) : r.bottom + 4) + "px";
      }
    },

    _adiLinhasHtml(ctx) {
      const f = ctx.adiForm;
      return f.linhas.map((l, i) => `
        <tr>
          <td class="adi-cond-n">${i + 1}</td>
          <td><select class="form-control adi-in adi-in-tipo" onchange="RelacionamentoApp.adiLinha(${i}, 'tipo', this.value)">${this._adiTipoOptions(l, i, ctx)}</select>
            <small class="adi-ate" id="adi-per-${i}"></small></td>
          <td class="adi-num"><input type="number" min="1" step="1" class="form-control adi-in adi-in-qtd" value="${l.qtd || ""}" oninput="RelacionamentoApp.adiLinha(${i}, 'qtd', this.value)"></td>
          <td class="adi-num"><input type="text" inputmode="decimal" class="form-control adi-in adi-in-valor" value="${l.valor ? num2(l.valor) : ""}" placeholder="0,00" oninput="RelacionamentoApp.adiLinha(${i}, 'valor', this.value)" onblur="RelacionamentoApp.adiFormatarValor(this, ${i})"></td>
          <td class="adi-num" id="adi-total-${i}">—</td>
          <td>${this._adiVencHtml(l, i)}<small class="adi-ate" id="adi-ate-${i}"></small></td>
          <td>${f.linhas.length > 1 ? `<button type="button" class="adi-del" title="Remover condição" onclick="RelacionamentoApp.adiRemoverLinha(${i})"><i data-lucide="trash-2"></i></button>` : ""}</td>
        </tr>`).join("");
    },

    _adiRender(ctx) {
      const box = this._adiEl("adi-conteudo");
      if (!box) return;
      if (ctx.adiBloqueio) {
        box.innerHTML = `<div class="adi-bloqueio"><i data-lucide="ban"></i> O aditamento só pode ser feito em contrato ativo: ${this._escDoc(ctx.adiBloqueio)}.</div>
          ${this._adiResumoHtml(ctx)}
          <div class="adi-grid adi-grid-um">${this._adiHojeHtml(ctx)}</div>`;
      } else {
        const sec = (n, icone, titulo, sub, corpo, cls) => `
          <section class="adi-sec ${cls || ""}">
            <header class="adi-sec-h">${n ? `<span class="adi-sec-n">${n}</span>` : `<i data-lucide="${icone}"></i>`}<strong>${titulo}</strong>${sub ? `<small>${sub}</small>` : ""}</header>
            <div class="adi-sec-b">${corpo}</div>
          </section>`;
        box.innerHTML = `<div class="adi-blocos">
          ${sec(0, "file-text", "Contrato hoje", "", this._adiResumoHtml(ctx), "adi-sec-info")}
          ${sec(1, "", "Parcelas", "como está hoje e como vai ficar", this._adiParcelasCardHtml(ctx))}
          <div class="adi-sec-par">
            ${sec(2, "", "Juros e reajuste", "", this._adiAjustesHtml(ctx))}
            ${sec(3, "", "O que muda no termo", "automático, conforme você edita", `<div class="adi-mudancas" id="adi-mudancas">${this._adiMudancasHtml(ctx)}</div>`)}
          </div>
          ${sec(4, "", "Testemunhas", "quem assina este aditamento", this._adiTestemunhasHtml(ctx))}
        </div>`;
      }
      if (window.lucide) lucide.createIcons();
      this._adiAtualizar();
    },

    _adiCtx() {
      const ctx = RelacionamentoState.aditamento;
      return ctx && ctx.adiForm ? ctx : null;
    },

    adiCampo(campo, valor) {
      const ctx = this._adiCtx();
      if (!ctx) return;
      const f = ctx.adiForm;
      const marcar = (v) => {
        const r = document.querySelector(`input[name="adi-reajuste"][value="${v}"]`);
        if (r) r.checked = true;
      };
      const indiceSel = (v) => {
        const s = this._adiEl("adi-indice");
        if (s) s.value = v;
      };
      if (campo === "juros") f.juros = parseValor(valor);
      else if (campo === "indice") {
        f.indice = String(valor || "").trim();
        // REAL é o indexador sem correção: equivale a "Sem reajuste".
        if (f.indice === "REAL") {
          f.reajuste = "sem";
          marcar("sem");
        } else if (f.indice && f.reajuste !== "com") {
          f.reajuste = "com";
          marcar("com");
        }
      } else if (campo === "reajuste") {
        f.reajuste = valor;
        marcar(valor);
        if (valor === "sem") {
          f.indice = "REAL";
          indiceSel("REAL");
        } else if (f.indice === "REAL") {
          f.indice = "";
          indiceSel("");
        }
      } else f[campo] = valor;
      this._adiAtualizar();
    },

    adiLinha(i, campo, valor) {
      const ctx = this._adiCtx();
      if (!ctx || !ctx.adiForm.linhas[i]) return;
      const l = ctx.adiForm.linhas[i];
      if (campo === "qtd") l.qtd = Math.floor(Number(valor) || 0);
      else if (campo === "valor") l.valor = parseValor(valor);
      else l[campo] = valor;
      if (campo === "tipo" || campo === "qtd") l.periodo = this._adiPeriodoDe(l.tipo, l.qtd);
      if (campo === "tipo") {
        this._adiRedesenharLinhas(ctx);
        return;
      }
      this._adiAtualizar();
    },

    adiFormatarValor(el, i) {
      const ctx = this._adiCtx();
      if (!ctx || !ctx.adiForm.linhas[i]) return;
      const v = ctx.adiForm.linhas[i].valor;
      if (Number.isFinite(v) && v > 0) el.value = num2(v);
    },

    adiAdicionarLinha() {
      const ctx = this._adiCtx();
      if (!ctx) return;
      const ult = ctx.adiForm.linhas[ctx.adiForm.linhas.length - 1];
      ctx.adiForm.linhas.push({
        tipo: "",
        periodo: "unica",
        qtd: 1,
        valor: 0,
        venc: ult && ult.venc ? somarMeses(this._adiUltimoVenc(ult), Math.max(1, (PERIODOS[ult.periodo] || PERIODOS.mensal).meses)) : ""
      });
      this._adiRedesenharLinhas(ctx);
      const rolagem = document.querySelector("#adi-pop .adi-linhas-scroll");
      if (rolagem) rolagem.scrollTop = rolagem.scrollHeight;
    },

    adiRemoverLinha(i) {
      const ctx = this._adiCtx();
      if (!ctx || ctx.adiForm.linhas.length <= 1) return;
      this.adiCalFechar();
      ctx.adiForm.linhas.splice(i, 1);
      this._adiRedesenharLinhas(ctx);
    },

    adiRestaurar() {
      const ctx = this._adiCtx();
      if (!ctx) return;
      ctx.adiForm = this._adiFormPadrao(ctx.adiAtual);
      this._adiRender(ctx);
      if (this._adiEl("adi-pop")) this._adiPopRender(ctx);
    },

    _adiRedesenharLinhas(ctx) {
      const tb = this._adiEl("adi-linhas");
      if (tb) tb.innerHTML = this._adiLinhasHtml(ctx);
      if (window.lucide) lucide.createIcons();
      this._adiAtualizar();
    },

    _adiUltimoVenc(l) {
      const p = PERIODOS[l.periodo] || PERIODOS.mensal;
      if (!l.venc || !(l.qtd > 1) || !p.meses) return l.venc || "";
      return somarMeses(l.venc, p.meses * (l.qtd - 1));
    },

    _adiLinhaValida(l) {
      return !!l && !this._adiProblemaLinha(l);
    },

    /** O que mudou em relação ao contrato hoje; serve para marcar as alterações sozinho. */
    _adiDiferencas(ctx) {
      const a = ctx.adiAtual;
      const padrao = this._adiFormPadrao(a).linhas;
      const novas = ctx.adiForm.linhas;
      const out = {};
      const qtdHoje = padrao.reduce((s, l) => s + (l.qtd || 0), 0);
      const qtdNova = novas.reduce((s, l) => s + (l.qtd || 0), 0);
      if (qtdHoje !== qtdNova) out.qtd = true;
      if (novas.length !== padrao.length || novas.some((l, i) => !padrao[i] || padrao[i].periodo !== l.periodo || padrao[i].tipo !== l.tipo)) out.condicao = true;
      if (novas.some((l, i) => !padrao[i] || Math.abs((padrao[i].valor || 0) - (l.valor || 0)) > 0.009)) out.valor = true;
      if (novas.some((l, i) => !padrao[i] || padrao[i].venc !== l.venc)) out.venc = true;
      return out;
    },

    _adiTextoCondicoes(ctx) {
      const validas = ctx.adiForm.linhas.filter((l) => this._adiLinhaValida(l));
      const frases = validas.map((l) => {
        const p = PERIODOS[l.periodo] || PERIODOS.mensal;
        const valor = brl(l.valor) + " (" + extenso(l.valor) + ")";
        if (l.qtd === 1 || !p.meses) {
          return (l.qtd === 1 ? "1 parcela única" : l.qtd + " parcelas") + " no valor de " + valor + (l.qtd === 1 ? "" : " cada") + ", com vencimento no dia " + dmy(l.venc) + ".";
        }
        return l.qtd + " parcelas " + p.plural + " no valor de " + valor + " cada, com primeiro vencimento no dia " + dmy(l.venc) + " e demais " + p.demais + ".";
      });
      if (frases.length <= 1) return frases.join("");
      return frases.map((f, i) => String.fromCharCode(97 + i) + ") " + f).join("\n");
    },

    _adiTextoReajusteJuros(ctx) {
      const f = ctx.adiForm;
      const qtd = f.linhas.filter((l) => this._adiLinhaValida(l)).reduce((s, l) => s + l.qtd, 0);
      const um = qtd === 1;
      const juros = Number.isFinite(f.juros) && f.juros > 0 ? f.juros : 0;
      const com = f.reajuste === "com" && f.indice;
      const sujeito = um ? "A referida parcela" : "As referidas parcelas";
      const reaj = com
        ? (um ? "será reajustada" : "serão reajustadas") + " anualmente pelo índice " + f.indice
        : (um ? "está" : "estão") + " sem reajuste anual";
      const jur = juros
        ? (com ? (um ? " e terá" : " e terão") : " e com") + " juros de parcelamento de " + pct4(juros) + " ao mês"
        : (com ? (um ? " e está" : " e estão") : " e") + " sem juros de parcelamento";
      return sujeito + " " + reaj + jur + ".";
    },

    _adiTextoMotivo(ctx) {
      const itens = this._adiMudancas(ctx).filter((m) => m.muda).map((m) => m.texto);
      return itens.length ? "alterar " + juntarE(itens) : "";
    },

    /* ---------- 17/12/2026: aditamento só de vencimento ----------
       Quando o único item que muda é "Vencimentos", o cliente tem de estar adimplente e o ADMINISTRADOR PRINCIPAL
       dá o OK antes de gerar (evita carência demais). Pedidos em configuracoes "cobranca/aditamento_pedidos"
       ({ <id>: pedido }, gravados com mesclar_configuracao). O administrador principal gera direto. */
    _adiSoVencimento(ctx) {
      if (!ctx || !ctx.adiForm || !ctx.adiAtual) return false;
      const ids = this._adiMudancas(ctx).filter((m) => m.muda).map((m) => m.id);
      return ids.length === 1 && ids[0] === "venc";
    },
    _adiTituloId(ctx) {
      return String((ctx && ctx.sale && ctx.sale.receivableBillId) || (ctx && ctx.bill && ctx.bill.id) || "");
    },
    _adiAssinaturaVenc(ctx) {
      return this._adiTituloId(ctx) + "|" + ctx.adiForm.linhas.map((l) => [l.tipo, l.qtd, l.venc].join(":")).join(";");
    },
    _adiVencAtualENovo(ctx) {
      const padrao = this._adiFormPadrao(ctx.adiAtual).linhas.map((l) => l.venc).filter(Boolean).sort();
      const novos = ctx.adiForm.linhas.map((l) => l.venc).filter(Boolean).sort();
      return { atual: padrao[0] || "", novo: novos[0] || "" };
    },
    _adiCarenciaDias(ctx) {
      const v = this._adiVencAtualENovo(ctx);
      if (!v.atual || !v.novo) return 0;
      return Math.round((new Date(v.novo + "T12:00:00") - new Date(v.atual + "T12:00:00")) / 86400000);
    },
    _adiCarregarPedidos(ctx) {
      if (!ctx || ctx._adiPedidosLendo || ctx._adiPedidos !== undefined) return;
      if (!window.DadosNucleo || typeof window.DadosNucleo.lerConfiguracao !== "function") { ctx._adiPedidos = {}; return; }
      ctx._adiPedidosLendo = true;
      window.DadosNucleo.lerConfiguracao("cobranca/aditamento_pedidos")
        .then((v) => { ctx._adiPedidos = lerPedidos(v); }, () => { ctx._adiPedidos = {}; })
        .then(() => { ctx._adiPedidosLendo = false; if (RelacionamentoState.aditamento === ctx) this._adiAtualizar(); });
    },
    /** Pedido mais recente deste título (menos os já usados). */
    _adiPedidoAtual(ctx) {
      const tid = this._adiTituloId(ctx);
      const lista = Object.values(ctx._adiPedidos || {}).filter((p) => p && String(p.titulo) === tid && p.status !== "usado");
      return lista.sort((a, b) => String(b.criadoEm).localeCompare(String(a.criadoEm)))[0] || null;
    },
    /** { aplica, bloqueio, admin, liberado, pedido, mesmaData, carencia } */
    _adiRegraVenc(ctx) {
      const out = { aplica: false, bloqueio: "", admin: false, liberado: true, pedido: null, mesmaData: false, carencia: 0 };
      if (!ctx || !ctx.adiForm || ctx.adiBloqueio || !this._adiSoVencimento(ctx)) return out;
      out.aplica = true;
      out.carencia = this._adiCarenciaDias(ctx);
      const ad = ctx.adimplencia || { adimplente: true };
      if (ad.adimplente === false) { out.bloqueio = "Alteração só de vencimento exige cliente adimplente (situação: " + (ad.label || "inadimplente") + ")."; out.liberado = false; return out; }
      out.admin = typeof window.crmAdminPrincipal === "function" && !!window.crmAdminPrincipal();
      if (out.admin) return out;
      this._adiCarregarPedidos(ctx);
      out.pedido = this._adiPedidoAtual(ctx);
      out.mesmaData = !!(out.pedido && out.pedido.assinatura === this._adiAssinaturaVenc(ctx));
      out.liberado = !!(out.pedido && out.mesmaData && out.pedido.status === "aprovado");
      return out;
    },
    _adiRegraVencHtml(ctx) {
      const r = this._adiRegraVenc(ctx);
      if (!r.aplica) return "";
      const esc = (s) => this._escDoc(s);
      const dd = (iso) => (iso ? new Date(iso).toLocaleDateString("pt-BR") : "");
      const car = r.carencia > 0 ? ` · carência de <b>${r.carencia} dia(s)</b>` : "";
      let txt, cor = "#92400e", fundo = "#fffbeb", borda = "#fde68a";
      if (r.bloqueio) { txt = esc(r.bloqueio); cor = "#b91c1c"; fundo = "#fef2f2"; borda = "#fecaca"; }
      else if (r.admin) { txt = `Só o vencimento muda${car}. Você é o administrador principal: pode gerar direto.`; cor = "#166534"; fundo = "#f0fdf4"; borda = "#bbf7d0"; }
      else if (ctx._adiPedidos === undefined) txt = "Só o vencimento muda: conferindo o OK do administrador…";
      else if (r.liberado) { txt = `OK do administrador principal${r.pedido.decididoPor ? " (" + esc(r.pedido.decididoPor) + ")" : ""} em ${dd(r.pedido.decididoEm)}${car}. Pode gerar.`; cor = "#166534"; fundo = "#f0fdf4"; borda = "#bbf7d0"; }
      else if (r.pedido && r.mesmaData && r.pedido.status === "enviado") { txt = `Aprovado pelo administrador principal${r.pedido.decididoPor ? " (" + esc(r.pedido.decididoPor) + ")" : ""} em ${dd(r.pedido.decididoEm)} e enviado para a Clicksign. Acompanhe em Documentos para assinar.`; cor = "#166534"; fundo = "#f0fdf4"; borda = "#bbf7d0"; }
      else if (r.pedido && r.mesmaData && r.pedido.status === "aguardando") txt = `Aguardando o OK do administrador principal (pedido em ${dd(r.pedido.criadoEm)})${car}.`;
      else if (r.pedido && r.mesmaData && r.pedido.status === "recusado") { txt = `O administrador principal recusou${r.pedido.motivo ? ": " + esc(r.pedido.motivo) : ""}. Ajuste as datas ou peça de novo.`; cor = "#b91c1c"; fundo = "#fef2f2"; borda = "#fecaca"; }
      else txt = `Só o vencimento muda${car}: precisa do OK do administrador principal antes de gerar${r.pedido && !r.mesmaData ? " (as datas mudaram depois do último pedido)" : ""}.`;
      return `<div class="adi-regra-venc" style="margin-top:10px;padding:9px 12px;border-radius:8px;font-size:0.82rem;line-height:1.4;color:${cor};background:${fundo};border:1px solid ${borda}">${txt}</div>`;
    },

    /** 17/12/2026: parcelas em aberto hoje × novas datas (mesmo tipo, na ordem), para o administrador decidir. */
    _adiParcelasDesloc(ctx) {
      const grupos = new Map();
      (Array.isArray(ctx.installments) ? ctx.installments : []).forEach((p) => {
        if (this._installmentSettled(p)) return;
        const parts = typeof window.collectInstallmentTypeParts === "function" ? window.collectInstallmentTypeParts(p) : [];
        const chave = (typeof window.installmentConditionKey === "function" ? window.installmentConditionKey(p) : "") || parts[0] || "Parcelas";
        const due = this._dueKey(p.dueDate || p.originalDueDate || p.installmentDueDate || p.dataVencto);
        const valor = Number(p.originalValue != null ? p.originalValue : (p.value != null ? p.value : p.installmentValue)) || 0;
        if (!grupos.has(chave)) grupos.set(chave, []);
        grupos.get(chave).push({ due, valor });
      });
      grupos.forEach((l) => l.sort((x, y) => String(x.due).localeCompare(String(y.due))));
      const out = [];
      (ctx.adiForm.linhas || []).forEach((l) => {
        const hoje = grupos.get(l.tipo) || [];
        const per = PERIODOS[l.periodo] || PERIODOS.mensal;
        for (let i = 0; i < (Number(l.qtd) || 0) && out.length < 400; i++) {
          const novo = per.meses ? somarMeses(l.venc, per.meses * i) : l.venc;
          const h = hoje[i] ? hoje[i].due : "";
          const dias = h && novo ? Math.round((new Date(String(novo).slice(0, 10) + "T12:00:00") - new Date(String(h).slice(0, 10) + "T12:00:00")) / 86400000) : null;
          out.push({ tipo: l.tipo, valor: Number(l.valor) || (hoje[i] && hoje[i].valor) || 0, vencHoje: h ? String(h).slice(0, 10) : "", vencNovo: String(novo || "").slice(0, 10), dias });
        }
      });
      return out;
    },
    _adiFichaResumo(ctx) {
      const a = ctx.adiAtual || {};
      const ad = ctx.adimplencia || { adimplente: true, label: "Adimplente" };
      const vc = Number(a.valorContrato) || 0;
      return { situacao: ad.adimplente === false ? (ad.label || "Inadimplente") : "Adimplente", adimplente: ad.adimplente !== false,
        valorContrato: vc, valorPago: Number(a.valorPago) || 0, pctPago: vc > 0 ? Math.min(100, (Number(a.valorPago) || 0) / vc * 100) : null,
        saldo: Number(a.saldoAberto) || 0, pagas: a.pagas || 0, abertas: a.abertas || 0, total: a.total || 0,
        juros: a.juros != null ? a.juros : null, indice: a.comReajuste ? a.indice : "sem reajuste" };
    },

    /** 17/12/2026: com a assinatura digital do aditamento ligada, o termo é gerado já no pedido (no nome do operador) e
     *  vai junto: o administrador principal aprova e envia direto para a Clicksign. */
    async adiPedirOk() {
      const ctx = this._adiCtx();
      const r = this._adiRegraVenc(ctx);
      if (!r.aplica || r.bloqueio || r.admin || r.liberado) return;
      if (r.pedido && r.mesmaData && r.pedido.status === "aguardando") { alert("O pedido já está com o administrador principal."); return; }
      if (r.pedido && r.mesmaData && r.pedido.status === "enviado") { alert("Este aditamento já foi aprovado e enviado para a Clicksign."); return; }
      const pend = this._adiPendencias(ctx);
      if (pend.length) { alert(pend.join("\n")); return; }
      if (!window.DadosNucleo || typeof window.DadosNucleo.mesclarConfiguracao !== "function") { alert("Não consegui gravar o pedido agora. Tente de novo."); return; }
      const u = (window.AppState && AppState.currentUser) || {};
      const v = this._adiVencAtualENovo(ctx);
      const tid = this._adiTituloId(ctx);
      const sale = ctx.sale || {};
      const id = "adi_" + tid.replace(/[^\w-]/g, "") + "_" + Date.now();
      const pedido = {
        id, titulo: tid, status: "aguardando",
        cliente: (ctx.customer && ctx.customer.name) || sale.customerName || "",
        unidade: [sale.enterpriseId || sale.costCenterId || "", sale.unitName || (ctx.unit && ctx.unit.name) || ""].filter(Boolean).join(" - "),
        vencAtual: v.atual, vencNovo: v.novo, carencia: r.carencia,
        condicoes: ctx.adiForm.linhas.map((l) => ({ tipo: l.tipo, qtd: l.qtd, valor: l.valor, venc: l.venc })),
        assinatura: this._adiAssinaturaVenc(ctx),
        parcelas: this._adiParcelasDesloc(ctx),
        ficha: this._adiFichaResumo(ctx),
        solicitante: u.name || u.nome || u.email || "", solicitanteEmail: String(u.email || "").toLowerCase(),
        criadoEm: new Date().toISOString()
      };
      const gravar = async (extra) => {
        Object.assign(pedido, extra || {}, { criadoEm: new Date().toISOString() });
        // Pedido novo do mesmo título substitui o que ainda estava aguardando (o adm vê só o último).
        const parcial = { [id]: pedido };
        Object.values(ctx._adiPedidos || {}).forEach((x) => {
          if (x && x.id && x.id !== id && String(x.titulo) === tid && x.status === "aguardando") parcial[x.id] = Object.assign({}, x, { status: "substituido", substituidoPor: id });
        });
        await window.DadosNucleo.mesclarConfiguracao("cobranca/aditamento_pedidos", parcial);
        ctx._adiPedidos = Object.assign({}, ctx._adiPedidos || {}, parcial);
        this._adiAtualizar();
      };
      const btn = this._adiEl("adi-btn-gerar");
      const comEnvio = !!(window.DocAssinaturaEnvio && typeof DocAssinaturaEnvio.disponivel === "function" && DocAssinaturaEnvio.disponivel("aditamento")
        && window.DocAssinaturaApp && typeof DocAssinaturaApp.registrar === "function");
      this._docPdfBusy = this._docPdfBusy || {};
      if (this._docPdfBusy.aditamento) return;
      this._docPdfBusy.aditamento = true;
      if (btn) { btn.disabled = true; btn.innerHTML = `<span class="btn-spin"></span> ${comEnvio ? "Gerando o termo..." : "Enviando..."}`; }
      try {
        if (!comEnvio) { await gravar({}); return; }
        const mont = await this._adiMontarPdf(ctx);
        if (!mont.bytes) throw new Error("Não consegui montar o PDF do termo.");
        const plano = typeof DocAssinaturaApp.planoDeParcelas === "function" ? DocAssinaturaApp.planoDeParcelas(ctx.installments) : "";
        const registro = DocAssinaturaApp.registrar({ tipo: "aditamento", cliente: mont.nome, titulo: mont.titulo, unidade: mont.unidade,
          arquivo: mont.fileName, centroId: mont.codEmp, plano, bytes: mont.bytes });
        const tst = (w) => (w && (w.name || w.nome) ? { id: w.id, nome: w.name || w.nome, email: w.email || "" } : null);
        DocAssinaturaEnvio.abrir({
          tipo: "aditamento", bytes: mont.bytes, nomeArquivo: mont.fileName, nome: mont.docTitle || "Aditamento de contrato",
          cliente: mont.nome, titulo: mont.titulo, unidade: mont.unidade, centroId: mont.codEmp, centroNome: "",
          titularId: String((ctx.customer && ctx.customer.id) || ""),
          pessoas: typeof window.legalDocAssinantes === "function" ? window.legalDocAssinantes((mont.ctxDoc && mont.ctxDoc.customer) || ctx.customer) : [],
          testemunhas: [tst(mont.w1), tst(mont.w2)],
          registro,
          pedirOk: async (envio) => {
            const row = await registro;
            if (!row || !row.id || String(row.id).startsWith("local-")) throw new Error("Não consegui guardar o termo no Integra. Tente de novo.");
            if (!row.pdfUrl) throw new Error("O PDF do termo não ficou guardado. Tente de novo.");
            await gravar({ docId: row.id, pdfUrl: row.pdfUrl, nomeDoc: mont.docTitle || "Aditamento de contrato", fileName: mont.fileName, envio,
              docCliente: mont.nome || "", docUnidade: mont.unidade || "", docCentro: mont.codEmp || "" });
          }
        });
      } catch (e) {
        alert(e && e.aviso ? e.message : "Não consegui fazer o pedido: " + ((e && e.message) || e));
      } finally {
        this._docPdfBusy.aditamento = false;
        if (btn) btn.dataset.modo = "";
        this._adiAtualizar();
      }
    },

    _adiPendencias(ctx) {
      if (!ctx || !ctx.adiForm) return ["Aguarde o contrato carregar."];
      if (ctx.adiBloqueio) return ["O aditamento só pode ser feito em contrato ativo (" + ctx.adiBloqueio + ")."];
      const f = ctx.adiForm;
      const out = [];
      if (!this._adiMudancas(ctx).some((m) => m.muda)) out.push("Nada mudou em relação ao contrato: edite as parcelas, os juros ou o reajuste.");
      f.linhas.forEach((l, i) => {
        const p = this._adiProblemaLinha(l);
        if (p) out.push(`Condição ${i + 1}: ${p}.`);
        if (l.tipo && f.linhas.findIndex((x) => x.tipo === l.tipo) !== i) out.push(`Condição ${i + 1}: ${l.tipo} já está em outra linha.`);
      });
      if (!Number.isFinite(f.juros) || f.juros < 0) out.push("Informe os juros de parcelamento (0 se não houver).");
      if (f.reajuste === "com" && (!f.indice || f.indice === "REAL")) out.push("Informe o índice de reajuste.");
      if (!this._adiTestemunhaEscolhida(ctx, 1) || !this._adiTestemunhaEscolhida(ctx, 2)) out.push("Escolha as duas testemunhas.");
      const rv = this._adiRegraVenc(ctx);
      if (rv.bloqueio) out.unshift(rv.bloqueio);
      return out;
    },

    _adiAtualizar() {
      const ctx = this._adiCtx();
      if (ctx && !ctx.adiBloqueio) {
        const f = ctx.adiForm;
        const mud = this._adiEl("adi-mudancas");
        if (mud) {
          mud.innerHTML = this._adiMudancasHtml(ctx);
          if (window.lucide) lucide.createIcons();
        }
        let total = 0;
        f.linhas.forEach((l, i) => {
          const t = (l.qtd > 0 && l.valor > 0) ? l.qtd * l.valor : 0;
          total += t;
          const tc = this._adiEl("adi-total-" + i);
          if (tc) tc.textContent = t ? brl(t) : "—";
          const per = this._adiEl("adi-per-" + i);
          if (per) per.textContent = l.tipo ? (PERIODOS[l.periodo] || PERIODOS.mensal).label : "";
          const ate = this._adiEl("adi-ate-" + i);
          if (ate) ate.textContent = (l.qtd > 1 && l.venc && (PERIODOS[l.periodo] || {}).meses) ? "último em " + dmy(this._adiUltimoVenc(l)) : "";
        });
        const saldo = ctx.adiAtual.saldoAberto;
        const diff = total - saldo;
        const tot = this._adiEl("adi-totais");
        if (tot) {
          const cls = Math.abs(diff) < 1 ? "adi-ok" : "adi-atencao";
          tot.innerHTML = `<span>Total das novas condições <strong>${brl(total)}</strong></span>
            <span>Saldo presente <strong>${brl(saldo)}</strong></span>
            <span>Diferença <strong class="${cls}">${diff > 0 ? "+" : ""}${brl(diff)}</strong></span>`;
        }
        const resumo = this._adiEl("adi-parc-resumo");
        if (resumo) resumo.innerHTML = this._adiParcelasResumoHtml(ctx);
      }
      this._adiAtualizarBotao();
    },

    _adiAtualizarBotao() {
      const btn = this._adiEl("adi-btn-gerar");
      const aviso = this._adiEl("adi-aviso");
      const ctx = RelacionamentoState.aditamento;
      const pend = this._adiPendencias(ctx);
      const ok = !pend.length && !(this._docPdfBusy && this._docPdfBusy.aditamento);
      // 17/12/2026: só vencimento, sem OK do administrador principal: o botão pede o OK em vez de gerar.
      const rv = ctx && ctx.adiForm ? this._adiRegraVenc(ctx) : { aplica: false };
      const pedir = rv.aplica && !rv.bloqueio && !rv.liberado;
      const enviado = pedir && rv.pedido && rv.mesmaData && rv.pedido.status === "enviado";
      const aguardando = (pedir && rv.pedido && rv.mesmaData && rv.pedido.status === "aguardando") || enviado;
      const carregando = pedir && ctx._adiPedidos === undefined;
      const okFinal = ok && !aguardando && !carregando;
      if (btn) {
        if (!(this._docPdfBusy && this._docPdfBusy.aditamento)) {
          const modo = pedir ? (enviado ? "enviado" : aguardando ? "aguardando" : "pedir") : "gerar";
          if (btn.dataset.modo !== modo) {
            btn.dataset.modo = modo;
            btn.innerHTML = modo === "gerar" ? `<i data-lucide="file-check" style="width:16px;"></i> Gerar aditamento`
              : modo === "pedir" ? `<i data-lucide="send" style="width:16px;"></i> Pedir OK do adm.`
              : enviado ? `<i data-lucide="check" style="width:16px;"></i> Enviado para assinatura` : `<i data-lucide="clock" style="width:16px;"></i> Aguardando OK`;
            if (window.lucide) lucide.createIcons();
          }
        }
        btn.disabled = !okFinal;
        btn.style.opacity = okFinal ? "" : "0.55";
        btn.style.cursor = okFinal ? "" : "not-allowed";
        btn.title = pend[0] || (aguardando ? "O pedido está com o administrador principal" : pedir ? "Envia o pedido de OK ao administrador principal" : "");
      }
      if (aviso) aviso.textContent = ctx && ctx.adiForm && !ctx.adiBloqueio ? (pend[0] || "") : "";
    },

    /** 17/12/2026: monta o PDF do aditamento sem baixar (usado ao gerar e ao pedir o OK do administrador). */
    async _adiMontarPdf(ctx) {
      const aviso = (t) => Object.assign(new Error(t), { aviso: true });
      const cfg = this._docCfg("aditamento");
      await this._sincronizarModeloDoc(cfg);
      let t = {};
      try { t = JSON.parse(localStorage.getItem(cfg.storage) || "{}"); } catch (e) {}
      const titleEl = document.getElementById(cfg.titleId);
      const titleSalvo = t[cfg.titleId];
      const docTitle = (titleEl && titleEl.value && (titleEl.value !== titleEl.defaultValue || !titleSalvo) ? titleEl.value : titleSalvo) || cfg.defaultTitle;
      let corpo = this._resolveDocCorpo(cfg, document.getElementById(cfg.corpoId));
      if (!corpo) throw aviso("O modelo do aditamento não está preenchido. Salve-o em Configurações gerais → Documentos padrões.");
      corpo = corpo.replace(/^\s*(?:<[^>]+>\s*|[*_]+\s*)*t[ií]tulo\s*:[^\n]*\n*/i, "");
      await this._carregarUnidadeCompleta(ctx);
      const w1 = this._adiTestemunhaEscolhida(ctx, 1) || {};
      const w2 = this._adiTestemunhaEscolhida(ctx, 2) || {};
      // Título com mais de um cliente: todos qualificados e assinando. Cópia do ctx para não afetar a quitação.
      let ctxDoc = ctx;
      if (typeof window.legalDocAnexarCompradores === "function" && ctx.customer) {
        try {
          ctxDoc = Object.assign({}, ctx, { customer: await window.legalDocAnexarCompradores(ctx.customer, ctx.sale) });
        } catch (e) { ctxDoc = ctx; }
      }
      const { legalBase, quadraLote, titulo, preambleText } = this._escDocBase(ctxDoc, {
        MOTIVO_ADITAMENTO: this._adiTextoMotivo(ctx),
        NOVAS_CONDICOES: this._adiTextoCondicoes(ctx),
        REAJUSTE_JUROS_ADITAMENTO: this._adiTextoReajusteJuros(ctx),
        JUROS_ADITAMENTO: pct4(ctx.adiForm.juros || 0),
        INDICE_REAJUSTE: ctx.adiForm.reajuste === "com" ? ctx.adiForm.indice : "sem reajuste",
        CIDADE_ATUAL: "Botucatu",
        TESTEMUNHA_1_NOME: w1.name || w1.nome || "________________",
        TESTEMUNHA_1_RG: w1.doc_rg || w1.rg || "________________",
        TESTEMUNHA_2_NOME: w2.name || w2.nome || "________________",
        TESTEMUNHA_2_RG: w2.doc_rg || w2.rg || "________________"
      });
      if (!preambleText || /NÃO CADASTRADO/i.test(String(preambleText))) throw aviso("Preâmbulo não cadastrado para o centro de custo deste contrato. Cadastre-o antes de gerar o aditamento.");
      legalBase.PREAMBULO = String(preambleText).trim().replace(/[.;,\s]+$/, "");
      const docCliente = this._docFmtCpfCnpj(legalBase.CPF_CNPJ || (ctx.customer && (ctx.customer.cpfCnpj || ctx.customer.cpf || ctx.customer.cnpj)));
      if (docCliente) legalBase.CPF_CNPJ = legalBase.CPF_CLIENTE = docCliente;
      if (typeof window.applyDistratoConditionals === "function") {
        corpo = window.applyDistratoConditionals(corpo, { hasConjuge: !!legalBase._HAS_CONJUGE });
      }
      const markup = typeof window.formatDocPadraoMarkup === "function" ? window.formatDocPadraoMarkup(corpo) : corpo;
      let filled = this._fillDocVars(markup, legalBase);
      if (typeof window.centerDistratoSignatures === "function") filled = window.centerDistratoSignatures(filled);

      const visivel = (s) => String(s || "").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").trim();
      const corteAss = filled.indexOf('<div class="pdf-sign-keep"');
      const texto = corteAss >= 0 ? filled.slice(0, corteAss) : filled;
      const assinaturas = corteAss >= 0 ? filled.slice(corteAss) : "";
      const blocos = String(texto).replace(/[ \t]+\n/g, "\n").split(/\n[ \t]*\n/)
        .map((b) => b.replace(/^\n+|\s+$/g, "")).filter((b) => visivel(b));
      if (assinaturas) blocos.push(assinaturas.trim());
      const codEmp = legalBase.CODIGO_EMPREENDIMENTO && legalBase.CODIGO_EMPREENDIMENTO !== "____" ? legalBase.CODIGO_EMPREENDIMENTO : "";
      const unidade = [codEmp, quadraLote].filter(Boolean).join(" - ");
      const topo = `<div style="font-family:'Times New Roman',serif;font-size:11pt;color:#111;margin:0 0 24px;">Título: ${this._escDoc(titulo)} | Unidade: ${this._escDoc(unidade || "____")}</div>
        <h2 style="text-align:center;color:#111;font-size:13pt;font-weight:bold;letter-spacing:0.04em;margin:0 0 26px;font-family:'Times New Roman',serif;">${docTitle}</h2>`;
      const corpoCss = "font-family:'Times New Roman',serif;font-size:11pt;line-height:1.5;text-align:justify;white-space:pre-wrap;color:#111;";
      // 15/12/2026: o bloco de assinaturas não quebra; quando ele não cabia no fim da página 2, pulava inteiro
      // para a 3ª e deixava meia página em branco. Tenta versões mais compactas (entrelinha, espaço das
      // assinaturas e, por último, fonte 10,5) e fica com a primeira que economiza uma página.
      const compacto = (lh, ass, fs) => this._paginarDoc(topo,
        blocos.map((b) => String(b).replace(/margin-top: 72px/g, "margin-top: " + ass + "px")),
        corpoCss.replace("line-height:1.5", "line-height:" + lh).replace("font-size:11pt", "font-size:" + fs));
      let paginas = this._paginarDoc(topo, blocos, corpoCss);
      for (const nivel of [[1.42, 56, "11pt"], [1.35, 44, "11pt"], [1.3, 40, "10.5pt"]]) {
        const tentativa = compacto(nivel[0], nivel[1], nivel[2]);
        if (tentativa.length < paginas.length) { paginas = tentativa; break; }
      }
      const nome = (ctx.customer && ctx.customer.name) || ctx.sale.customerName || "";
      const fileName = typeof window.buildFichaPdfFilename === "function"
        ? window.buildFichaPdfFilename(cfg.title, { contrato: unidade, costCenterId: codEmp, titulo, nome })
        : cfg.title + " | Título " + titulo + ".pdf";
      const pdf = await this._baixarPaginasPdf(paginas, fileName, { retornar: true });
      let bytes = null;
      try { bytes = pdf && pdf.output ? pdf.output("arraybuffer") : null; } catch (e) { bytes = null; }
      return { pdf, bytes, fileName, docTitle, nome, titulo, unidade, codEmp, ctxDoc, w1, w2 };
    },

    async gerarAditamentoPdf() {
      const ctx = this._adiCtx();
      const pend = this._adiPendencias(ctx);
      if (pend.length) {
        alert(pend.join("\n"));
        return;
      }
      const rv = this._adiRegraVenc(ctx);
      if (rv.aplica && !rv.liberado) {
        if (rv.bloqueio) { alert(rv.bloqueio); return; }
        if (ctx._adiPedidos === undefined) return;
        return this.adiPedirOk();
      }
      this._docPdfBusy = this._docPdfBusy || {};
      if (this._docPdfBusy.aditamento) return;
      this._docPdfBusy.aditamento = true;
      const btn = this._adiEl("adi-btn-gerar");
      const btnHtml = btn ? btn.innerHTML : "";
      if (btn) {
        btn.disabled = true;
        btn.innerHTML = `<span class="btn-spin"></span> Gerando...`;
      }
      try {
        const mont = await this._adiMontarPdf(ctx);
        const { pdf, fileName, docTitle, nome, titulo, unidade, codEmp, ctxDoc, w1, w2 } = mont;
        if (pdf && typeof pdf.save === "function") pdf.save(fileName);
        if (rv.aplica && rv.pedido && rv.liberado && window.DadosNucleo && typeof window.DadosNucleo.mesclarConfiguracao === "function") {
          const usado = Object.assign({}, rv.pedido, { status: "usado", usadoEm: new Date().toISOString() });
          window.DadosNucleo.mesclarConfiguracao("cobranca/aditamento_pedidos", { [usado.id]: usado }).catch(() => {});
          if (ctx._adiPedidos) ctx._adiPedidos[usado.id] = usado;
        }
        const bytes = mont.bytes;
        if (window.DocAssinaturaApp && typeof DocAssinaturaApp.registrar === "function") {
          const plano = typeof DocAssinaturaApp.planoDeParcelas === "function" ? DocAssinaturaApp.planoDeParcelas(ctx.installments) : "";
          const registro = DocAssinaturaApp.registrar({
            tipo: "aditamento",
            cliente: nome,
            titulo,
            unidade,
            arquivo: fileName,
            centroId: codEmp,
            plano,
            bytes
          });
          // 15/12/2026: com a assinatura digital ligada em Documentos padrões, o aditamento segue para a Clicksign
          // (compradores e cônjuges da ficha, representante do modelo e as 2 testemunhas escolhidas aqui).
          if (bytes && window.DocAssinaturaEnvio && window.DocAssinaturaEnvio.disponivel("aditamento")) {
            const tst = (w) => (w && (w.name || w.nome) ? { id: w.id, nome: w.name || w.nome, email: w.email || "" } : null);
            window.DocAssinaturaEnvio.abrir({
              tipo: "aditamento", bytes, nomeArquivo: fileName, nome: docTitle || "Aditamento de contrato",
              cliente: nome, titulo, unidade, centroId: codEmp, centroNome: "",
              titularId: String((ctx.customer && ctx.customer.id) || ""),
              pessoas: typeof window.legalDocAssinantes === "function" ? window.legalDocAssinantes(ctxDoc.customer || ctx.customer) : [],
              testemunhas: [tst(w1), tst(w2)],
              registro
            });
          }
        }
      } catch (err) {
        if (err && err.aviso) { alert(err.message); return; }
        console.error("Erro ao gerar aditamento", err);
        alert("Não foi possível gerar o aditamento. Verifique o modelo em Documentos padrões e tente de novo.");
      } finally {
        this._docPdfBusy.aditamento = false;
        if (btn) btn.innerHTML = btnHtml;
        this._adiAtualizarBotao();
        if (window.lucide) lucide.createIcons();
      }
    }
  });

  /* 17/12/2026: pop-up do ADMINISTRADOR PRINCIPAL com os pedidos de aditamento só de vencimento.
     Mostra o resumo da ficha, as parcelas hoje × depois e o deslocamento. Aprovar envia o termo (gerado pelo operador
     no pedido) direto para a Clicksign, no nome do operador. O operador recebe o aviso na tela dele. */
  const AditamentoAprovacao = {
    CHAVE: "cobranca/aditamento_pedidos",
    esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); },
    async avisar(previa) {
      if (!previa) {
        // Na entrada o cadastro do usuário ainda pode estar carregando: a vigia confere logo e depois a cada 45 s.
        this.vigiar();
        return;
      }
      const parcelas = [];
      for (let i = 0; i < 11; i++) {
        parcelas.push({ tipo: "PM", valor: 4456.23, vencHoje: somarMeses("2026-12-20", i), vencNovo: somarMeses("2027-01-20", i), dias: 31 - (i === 1 ? 3 : 0) });
      }
      parcelas.forEach((p) => { p.dias = Math.round((new Date(p.vencNovo + "T12:00:00") - new Date(p.vencHoje + "T12:00:00")) / 86400000); });
      this.abrir([{ id: "exemplo", titulo: "12873", cliente: "CLIENTE DE EXEMPLO", unidade: "14305 - B-9-30", vencAtual: "2026-12-20", vencNovo: "2027-01-20", carencia: 31,
        condicoes: [{ tipo: "PM", qtd: 11, valor: 4456.23, venc: "2027-01-20" }], solicitante: "Operador de exemplo", criadoEm: new Date().toISOString(), status: "aguardando",
        parcelas, ficha: { situacao: "Adimplente", adimplente: true, valorContrato: 98000, valorPago: 49000, pctPago: 50, saldo: 47500, pagas: 11, abertas: 11, total: 22, juros: 0, indice: "IPCA" },
        docId: "exemplo", envio: { assinantes: [{ nome: "CLIENTE DE EXEMPLO", papel: "Cliente" }, { nome: "Testemunha", papel: "Testemunha" }] } }], true);
    },
    _vistos: new Set(),
    /** Pedidos aguardando, só o mais recente de cada título (os anteriores ficam substituídos). */
    pendentes(v) {
      const ult = {};
      Object.values(lerPedidos(v)).forEach((p) => {
        if (!p || p.status !== "aguardando") return;
        const t = String(p.titulo || p.id);
        if (!ult[t] || String(p.criadoEm) > String(ult[t].criadoEm)) ult[t] = p;
      });
      return Object.values(ult).sort((a, b) => String(a.criadoEm).localeCompare(String(b.criadoEm)));
    },
    _timer: null,
    vigiar() {
      if (this._timer) return;
      this._timer = setInterval(() => { this.conferirNovos().catch(() => {}); }, 45000);
      [3000, 10000, 25000].forEach((ms) => setTimeout(() => { this.conferirNovos().catch(() => {}); }, ms));
    },
    eu() {
      const u = (window.AppState && AppState.currentUser) || {};
      return String(u.email || (window.AppState && AppState.userEmail) || localStorage.getItem("crm_user_email") || "").trim().toLowerCase();
    },
    async conferirNovos(forcar) {
      if (!window.DadosNucleo || typeof window.DadosNucleo.lerConfiguracao !== "function") return;
      const adm = typeof window.crmAdminPrincipal === "function" && window.crmAdminPrincipal();
      if (!this._logou) { this._logou = true; try { console.info("[aditamento] vigia do OK: administrador principal =", !!adm); } catch (e) {} }
      const v = lerPedidos(await window.DadosNucleo.lerConfiguracao(this.CHAVE));
      // Quem pediu recebe a resposta do administrador (aprovado e enviado, ou recusado).
      if (!forcar) this.conferirRespostas(v);
      if (!adm) { this.botao(0); return; }
      const lista = this.pendentes(v);
      this._pend = lista;
      this.botao(lista.length);
      if (forcar) { if (lista.length) this.abrir(lista, false); return; }
      if (typeof window.PopupAtivo === "function" && !window.PopupAtivo("aditamento-vencimento")) return;
      if (document.getElementById("adi-aprov-overlay") || document.getElementById("adi-resp-overlay")) return;
      // "Decidir mais tarde" (nesta aba do navegador): os pedidos já vistos não reabrem; só pedido novo.
      let depois = [];
      try { depois = JSON.parse(sessionStorage.getItem("crm_adi_venc_depois_ids") || "[]"); } catch (e) { depois = []; }
      depois.forEach((id) => this._vistos.add(String(id)));
      const novos = lista.filter((p) => !this._vistos.has(String(p.id)));
      if (!novos.length) return;
      lista.forEach((p) => this._vistos.add(String(p.id)));
      this.abrir(lista, false);
    },
    /** 17/12/2026: aviso na barra superior (ao lado de "Liberação de acordo"), enquanto houver pedido aguardando. */
    botao(n) {
      let b = document.getElementById("adi-aprov-botao");
      if (!n) { if (b) b.remove(); return; }
      if (!b) {
        b = document.createElement("button");
        b.type = "button"; b.id = "adi-aprov-botao";
        b.className = "reneg-pedido-fab is-pisca";
        b.onclick = () => this.conferirNovos(true).catch((e) => alert("Não consegui abrir os pedidos: " + ((e && e.message) || e)));
        const barra = document.querySelector(".topbar .topbar-actions");
        const ref = document.getElementById("reneg-pedido-fab");
        if (barra && ref && ref.parentNode === barra) barra.insertBefore(b, ref);
        else if (barra) barra.insertBefore(b, barra.firstChild);
        else {
          b.style.cssText = "position:fixed;left:84px;bottom:16px;z-index:10040;box-shadow:0 6px 18px rgba(0,0,0,.2)";
          document.body.appendChild(b);
        }
      }
      b.textContent = "⏳ " + (n === 1 ? "Aditamento aguardando seu OK" : n + " aditamentos aguardando seu OK");
      b.title = "Pedido de aditamento só de vencimento: clique para decidir";
    },
    depois() {
      try {
        const ids = Array.from(document.querySelectorAll("#adi-aprov-overlay .adi-aprov-item")).map((c) => c.getAttribute("data-id")).filter(Boolean);
        const ant = JSON.parse(sessionStorage.getItem("crm_adi_venc_depois_ids") || "[]");
        sessionStorage.setItem("crm_adi_venc_depois_ids", JSON.stringify(Array.from(new Set(ant.concat(ids)))));
      } catch (e) {}
      document.getElementById("adi-aprov-overlay")?.remove();
    },
    css() {
      if (document.getElementById("adi-ap-css")) return;
      const st = document.createElement("style");
      st.id = "adi-ap-css";
      st.textContent = `
        .adi-ap-jan{background:#fff;border-radius:14px;max-width:880px;width:100%;max-height:90vh;display:flex;flex-direction:column;box-shadow:0 20px 50px rgba(0,0,0,.25)}
        .adi-ap-topo{padding:18px 22px 10px;border-bottom:1px solid #e2e8f0}
        .adi-ap-topo h3{margin:0 0 4px;color:#105436;font-size:1.1rem}
        .adi-ap-topo p{margin:0;font-size:.82rem;color:#64748b}
        .adi-ap-corpo{padding:14px 22px;overflow:auto}
        .adi-ap-rod{padding:12px 22px;border-top:1px solid #e2e8f0;display:flex;justify-content:flex-end;gap:8px}
        .adi-aprov-item{border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px;margin-bottom:12px}
        .adi-ap-cab{display:flex;justify-content:space-between;gap:12px;align-items:flex-start}
        .adi-ap-cab b{font-size:1rem;color:#0f172a}
        .adi-ap-cab small{display:block;font-size:.78rem;color:#64748b;margin-top:2px}
        .adi-ap-chip{white-space:nowrap;font-weight:800;font-size:.8rem;padding:4px 11px;border-radius:999px}
        .adi-ap-sec{margin-top:12px;font-size:.72rem;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:#64748b}
        .adi-ap-kpis{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px;margin-top:6px}
        .adi-ap-kpi{background:#f8fafc;border:1px solid #e2e8f0;border-radius:9px;padding:7px 10px;min-width:0}
        .adi-ap-kpi small{display:block;font-size:.7rem;color:#64748b}
        .adi-ap-kpi b{display:block;font-size:.9rem;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .adi-ap-desl{margin-top:6px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
        .adi-ap-desl div{border-radius:9px;padding:8px 10px;background:#f0fdf4;border:1px solid #bbf7d0;font-size:.8rem;color:#334155}
        .adi-ap-desl div.alerta{background:#fffbeb;border-color:#fde68a}
        .adi-ap-desl b{display:block;font-size:.95rem;color:#105436}
        .adi-ap-desl div.alerta b{color:#92400e}
        .adi-ap-tab{margin-top:6px;max-height:240px;overflow:auto;border:1px solid #e2e8f0;border-radius:9px}
        .adi-ap-tab table{width:100%;margin:0}
        .adi-ap-tab th{position:sticky;top:0;z-index:1}
        .adi-ap-tab .r{text-align:right}
        .adi-ap-tab td.novo{color:#105436;font-weight:700}
        .adi-ap-acoes{display:flex;gap:8px;justify-content:flex-end;margin-top:12px;align-items:center;flex-wrap:wrap}
        .adi-ap-acoes .adi-aprov-msg{font-size:.8rem;color:#64748b;margin-right:auto}
        /* 17/12/2026: botões do cartão e do rodapé no mesmo tamanho e com a borda direita alinhada (cartão: 22px + 16px) */
        .adi-ap-acoes .btn,.adi-ap-rod .btn{height:40px;min-width:170px;margin:0;padding:0 18px;display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;white-space:nowrap}
        .adi-ap-rod{padding-right:39px !important}
        .adi-ap-recusa{margin-top:12px;padding:12px;border:1px solid #fecaca;background:#fef2f2;border-radius:10px}
        .adi-ap-recusa label{display:block;font-size:.8rem;font-weight:700;color:#991b1b;margin-bottom:6px}
        .adi-ap-recusa label span{font-weight:500;color:#64748b}
        .adi-ap-recusa textarea{width:100%;box-sizing:border-box;border:1px solid #fca5a5;border-radius:8px;padding:8px 10px;font:inherit;font-size:.85rem;resize:vertical;background:#fff}
        .adi-ap-recusa .adi-ap-acoes{margin-top:10px}
        .adi-ap-recusa-msg{color:#b91c1c !important}
        .adi-ap-btn-recusar{background:#b91c1c;color:#fff;border:1px solid #b91c1c}
        .adi-ap-btn-recusar:hover{background:#991b1b}
        .adi-ap-acoes[hidden],.adi-ap-recusa[hidden]{display:none !important}
        .adi-ap-nota{margin-top:10px;font-size:.78rem;color:#92400e;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:7px 10px}
        @media (max-width:720px){.adi-ap-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.adi-ap-desl{grid-template-columns:1fr}}`;
      document.head.appendChild(st);
    },
    _cartao(p, previa) {
      const e = (s) => this.esc(s);
      const dmy2 = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(String(iso || "")) ? String(iso).slice(0, 10).split("-").reverse().join("/") : "—");
      const dias = (n) => (n == null || !Number.isFinite(Number(n)) ? "—" : (n > 0 ? "+" : "") + n + (Math.abs(n) === 1 ? " dia" : " dias"));
      // Mesmo dia do mês: o deslocamento é em meses (os dias variam com o tamanho do mês).
      const meses = (x) => {
        const a = String(x.vencHoje || ""), b = String(x.vencNovo || "");
        if (!/^\d{4}-\d{2}-\d{2}/.test(a) || !/^\d{4}-\d{2}-\d{2}/.test(b) || a.slice(8, 10) !== b.slice(8, 10)) return null;
        return (Number(b.slice(0, 4)) * 12 + Number(b.slice(5, 7))) - (Number(a.slice(0, 4)) * 12 + Number(a.slice(5, 7)));
      };
      const mesTxt = (m) => (m > 0 ? "+" : "") + m + (Math.abs(m) === 1 ? " mês" : " meses");
      const desl = (x) => { const m = meses(x); return m != null && m !== 0 ? mesTxt(m) + ` <small style="color:#64748b">(${dias(x.dias)})</small>` : dias(x.dias); };
      const car = Number(p.carencia) || 0;
      const chip = car > 60 ? "background:#fee2e2;color:#991b1b" : "background:#fef3c7;color:#92400e";
      const quando = p.criadoEm ? new Date(p.criadoEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
      const f = p.ficha;
      const kpi = (rot, val, cor) => `<div class="adi-ap-kpi"><small>${rot}</small><b${cor ? ` style="color:${cor}"` : ""} title="${e(val)}">${e(val)}</b></div>`;
      const fichaHtml = f ? `<div class="adi-ap-sec">Resumo da ficha</div><div class="adi-ap-kpis">
          ${kpi("Situação", f.situacao || (f.adimplente === false ? "Inadimplente" : "Adimplente"), f.adimplente === false ? "#b91c1c" : "#166534")}
          ${kpi("Pago", (f.pctPago != null ? Math.round(f.pctPago) + "% · " : "") + brl(f.valorPago))}
          ${kpi("Saldo presente", brl(f.saldo))}
          ${kpi("Pagas / abertas", (f.pagas || 0) + " / " + (f.abertas || 0))}
          ${kpi("Contrato", brl(f.valorContrato) + (f.indice ? " · " + f.indice : ""))}
        </div>` : "";
      const ps = Array.isArray(p.parcelas) ? p.parcelas : [];
      let deslHtml = "", tabHtml = "";
      if (ps.length) {
        const ds = ps.map((x) => x.dias).filter((n) => n != null && Number.isFinite(Number(n)));
        const min = ds.length ? Math.min(...ds) : null, max = ds.length ? Math.max(...ds) : null;
        const prim = ps[0], ult = ps[ps.length - 1];
        const ms = ps.map(meses);
        const mIgual = ms.every((m) => m != null && m === ms[0]) && ms[0] !== 0;
        const igual = ds.length === ps.length && min === max;
        const resumo = mIgual ? mesTxt(ms[0]) : igual ? dias(min) : dias(min) + " a " + dias(max);
        deslHtml = `<div class="adi-ap-sec">Deslocamento</div><div class="adi-ap-desl">
            <div class="${(max || 0) > 60 ? "alerta" : ""}"><b>${resumo}</b>${mIgual || igual ? "todas as " + ps.length + " parcelas andam igual" : "varia entre as " + ps.length + " parcelas"}</div>
            <div><b>${dmy2(prim.vencHoje)} → ${dmy2(prim.vencNovo)}</b>1ª parcela em aberto</div>
            <div><b>${dmy2(ult.vencHoje)} → ${dmy2(ult.vencNovo)}</b>última parcela (fim do contrato)</div>
          </div>`;
        tabHtml = `<div class="adi-ap-sec">Parcelas: como está hoje × como vai ficar</div><div class="adi-ap-tab"><table class="cc-table">
            <thead><tr><th>Nº</th><th>Tipo</th><th class="r">Valor</th><th>Venc. hoje</th><th>Novo venc.</th><th class="r">Deslocamento</th></tr></thead>
            <tbody>${ps.map((x, i) => `<tr><td>${i + 1}</td><td>${e(x.tipo)}</td><td class="r">${brl(x.valor)}</td><td>${dmy2(x.vencHoje)}</td><td class="novo">${dmy2(x.vencNovo)}</td><td class="r">${desl(x)}</td></tr>`).join("")}</tbody>
          </table></div>`;
      } else {
        deslHtml = `<div class="adi-ap-sec">Deslocamento</div><div class="adi-ap-desl"><div class="${car > 60 ? "alerta" : ""}"><b>${dmy2(p.vencAtual)} → ${dmy2(p.vencNovo)}</b>1º vencimento</div>
          <div style="grid-column:span 2"><b>${(p.condicoes || []).map((c) => `${e(c.tipo)} ${c.qtd} × ${brl(c.valor)}`).join(" · ") || "—"}</b>a partir de ${dmy2(((p.condicoes || [])[0] || {}).venc)}</div></div>`;
      }
      const comEnvio = !!(p.docId && p.envio && Array.isArray(p.envio.assinantes) && p.envio.assinantes.length);
      const nota = comEnvio
        ? `<div class="adi-ap-nota" style="background:#f0fdf4;border-color:#bbf7d0;color:#166534">Ao aprovar, o termo vai direto para a Clicksign (${p.envio.assinantes.length} assinante(s)), no nome de ${e(p.solicitante || "quem pediu")}.</div>`
        : `<div class="adi-ap-nota">Pedido sem o termo anexado (feito antes desta versão): ao aprovar, o operador gera e envia o termo.</div>`;
      const pdf = p.pdfUrl && /^(https:\/\/|\/arquivo\?)/.test(String(p.pdfUrl)) ? `<a href="${e(p.pdfUrl)}" target="_blank" rel="noopener" style="font-size:.82rem;font-weight:700;color:#105436">Ver PDF do termo</a>` : "";
      return `<div class="adi-aprov-item" data-id="${e(p.id)}">
          <div class="adi-ap-cab">
            <div><b>${e(p.cliente || "Cliente")}</b><small>Título ${e(p.titulo)}${p.unidade ? " · " + e(p.unidade) : ""}</small><small>Pedido por ${e(p.solicitante || "—")} em ${quando}</small></div>
            <span class="adi-ap-chip" style="${chip}">${car} dias de carência</span>
          </div>
          ${fichaHtml}${deslHtml}${tabHtml}${nota}
          <div class="adi-ap-recusa" hidden>
            <label>Motivo da recusa <span>(o operador vê este texto)</span></label>
            <textarea rows="3" placeholder="Ex.: o cliente já tem acordo em andamento; fale comigo antes."></textarea>
            <div class="adi-ap-acoes"><span class="adi-aprov-msg adi-ap-recusa-msg"></span>
              <button type="button" class="btn btn-outline" onclick="AditamentoAprovacao.recusaCampo('${e(p.id)}', false)">Voltar</button>
              <button type="button" class="btn adi-ap-btn-recusar" onclick="AditamentoAprovacao.decidir('${e(p.id)}', false, ${previa})">Confirmar recusa</button></div>
          </div>
          <div class="adi-ap-acoes adi-ap-acoes-main"><span class="adi-aprov-msg"></span>${pdf}
            <button type="button" class="btn btn-outline" onclick="AditamentoAprovacao.recusaCampo('${e(p.id)}', true)">Recusar</button>
            <button type="button" class="btn btn-primary" onclick="AditamentoAprovacao.decidir('${e(p.id)}', true, ${previa})">${comEnvio ? "Aprovar e enviar para assinatura" : "Aprovar"}</button></div>
        </div>`;
    },
    abrir(lista, previa) {
      document.getElementById("adi-aprov-overlay")?.remove();
      this.css();
      const el = document.createElement("div");
      el.id = "adi-aprov-overlay";
      el.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:10050;display:flex;align-items:flex-start;justify-content:center;padding:24px 16px 16px"; // 17/12/2026: no topo da tela
      el.innerHTML = `<div class="adi-ap-jan" role="dialog" aria-modal="true">
          <div class="adi-ap-topo"><h3>Aditamento só de vencimento: aguardando seu OK</h3>
            <p>O operador quer mudar só as datas de vencimento (carência para o cliente). Confira a ficha e o deslocamento das parcelas.${previa ? " <b>Prévia: nada é gravado nem enviado.</b>" : ""}</p></div>
          <div class="adi-ap-corpo">${lista.map((p) => this._cartao(p, !!previa)).join("")}</div>
          <div class="adi-ap-rod">
            <button type="button" class="btn btn-outline" onclick="AditamentoAprovacao.depois()">Decidir mais tarde</button>
            <button type="button" class="btn" style="background:#f97316;color:#fff" onclick="document.getElementById('adi-aprov-overlay').remove()">Fechar</button>
          </div></div>`;
      document.body.appendChild(el);
    },
    /** 17/12/2026: Recusar abre o campo do motivo no próprio pop-up (antes era a caixa do navegador). */
    recusaCampo(id, abrir) {
      const card = document.querySelector(`#adi-aprov-overlay .adi-aprov-item[data-id="${CSS.escape(id)}"]`);
      if (!card) return;
      const box = card.querySelector(".adi-ap-recusa"), main = card.querySelector(".adi-ap-acoes-main");
      if (box) box.hidden = !abrir;
      if (main) main.hidden = !!abrir;
      if (abrir && box) { const t = box.querySelector("textarea"); if (t) t.focus(); }
    },
    async decidir(id, aprovar, previa) {
      const card = document.querySelector(`#adi-aprov-overlay .adi-aprov-item[data-id="${CSS.escape(id)}"]`);
      let msg = card && card.querySelector(".adi-ap-acoes-main .adi-aprov-msg");
      const botoes = card ? Array.from(card.querySelectorAll("button")) : [];
      let motivo = "";
      if (!aprovar) {
        const t = card && card.querySelector(".adi-ap-recusa textarea");
        motivo = String((t && t.value) || "").trim();
        msg = card && card.querySelector(".adi-ap-recusa-msg");
        if (!motivo) { if (msg) msg.textContent = "Escreva o motivo para o operador."; if (t) t.focus(); return; }
      }
      if (previa) { if (msg) msg.textContent = aprovar ? "Aprovado e enviado (prévia)." : "Recusado (prévia)."; return; }
      botoes.forEach((b) => { b.disabled = true; });
      try {
        const v = lerPedidos(await window.DadosNucleo.lerConfiguracao(this.CHAVE));
        const p = v[id];
        if (!p) throw new Error("Pedido não encontrado.");
        if (p.status !== "aguardando") { if (msg) msg.textContent = "Já decidido: " + p.status + "."; return; }
        const u = (window.AppState && AppState.currentUser) || {};
        const novo = Object.assign({}, p, { status: aprovar ? "aprovado" : "recusado", motivo, decididoPor: u.name || u.nome || u.email || "", decididoEm: new Date().toISOString() });
        // Aprovado com o termo anexado: envia já para a Clicksign, no nome de quem gerou (o operador).
        if (aprovar && p.docId && p.envio && window.DocAssinaturaEnvio && typeof DocAssinaturaEnvio.enviarGuardado === "function") {
          if (msg) msg.textContent = "Enviando para a Clicksign…";
          const cs = await DocAssinaturaEnvio.enviarGuardado({ docId: p.docId, nome: p.nomeDoc, filename: p.fileName, envio: p.envio, por: p.solicitante, porEmail: p.solicitanteEmail,
            tipo: "aditamento", titulo: p.titulo || "", cliente: p.docCliente || "", unidade: p.docUnidade || "", centroId: p.docCentro || "" });
          Object.assign(novo, { status: "enviado", envelopeId: cs.envelopeId, enviadoEm: cs.enviadoEm, erroRegistro: cs.erroRegistro || "" });
        }
        const parcial = { [id]: novo };
        Object.values(v || {}).forEach((x) => {
          if (x && x.id && x.id !== id && String(x.titulo) === String(p.titulo) && x.status === "aguardando") parcial[x.id] = Object.assign({}, x, { status: "substituido", substituidoPor: id });
        });
        await window.DadosNucleo.mesclarConfiguracao(this.CHAVE, parcial);
        // 17/12/2026 (Israel): recusado, o termo gerado no pedido sai de "Documentos para assinar" (não fica pendente).
        if (!aprovar && p.docId && window.DadosCobranca) {
          try {
            await window.DadosCobranca.tabela("relacionamento_docs_assinatura").gravar(p.docId, { status: "baixado",
              baixa: { status: "aprovada", justificativa: "Aditamento recusado pelo administrador principal: " + motivo, decididoPor: novo.decididoPor, decididoEm: novo.decididoEm } }, { merge: true });
          } catch (e) { console.warn("[aditamento] baixa do termo recusado", e); }
        }
        if (card) card.style.opacity = "0.6";
        if (msg) msg.textContent = novo.status === "enviado" ? "Aprovado e enviado para a Clicksign. O operador foi avisado." + (novo.erroRegistro ? " " + novo.erroRegistro : "")
          : aprovar ? "Aprovado. O operador já pode gerar o aditamento." : "Recusado. O operador foi avisado.";
        const rest = Array.from(document.querySelectorAll("#adi-aprov-overlay .adi-aprov-item")).filter((c) => c.style.opacity !== "0.6");
        if (!rest.length) setTimeout(() => document.getElementById("adi-aprov-overlay")?.remove(), 2200);
        this.conferirNovos().catch(() => {});
      } catch (e) {
        botoes.forEach((b) => { b.disabled = false; });
        if (msg) msg.textContent = "Não foi: " + ((e && e.message) || e);
      }
    },
    /** Operador: resposta do administrador aos pedidos dele (uma vez por pedido). */
    conferirRespostas(v) {
      const eu = this.eu();
      if (!eu || document.getElementById("adi-resp-overlay") || document.getElementById("adi-aprov-overlay")) return;
      const limite = Date.now() - 15 * 86400000;
      const lista = Object.values(v || {}).filter((p) => p && String(p.solicitanteEmail || "").toLowerCase() === eu
        && ["enviado", "aprovado", "recusado"].includes(p.status) && !p.avisadoEm && new Date(p.decididoEm || 0).getTime() > limite);
      if (!lista.length) return;
      this.avisarOperador(lista);
    },
    avisarOperador(lista, previa) {
      this.css();
      const e = (s) => this.esc(s);
      const itens = lista.map((p) => {
        const txt = p.status === "enviado"
          ? `<b style="color:#166534">Aprovado e enviado para a Clicksign.</b> Os assinantes já recebem o pedido por e-mail. Acompanhe em Documentos para assinar.`
          : p.status === "aprovado" ? `<b style="color:#166534">Aprovado.</b> Você já pode gerar o termo do aditamento na ficha do cliente.`
          : `<b style="color:#b91c1c">Recusado.</b>${p.motivo ? " Motivo: " + e(p.motivo) : ""}`;
        return `<div class="adi-aprov-item"><div class="adi-ap-cab"><div><b>${e(p.cliente || "Cliente")}</b><small>Título ${e(p.titulo)}${p.unidade ? " · " + e(p.unidade) : ""} · ${e(p.decididoPor || "administrador principal")} em ${p.decididoEm ? new Date(p.decididoEm).toLocaleDateString("pt-BR") : "—"}</small></div></div>
          <div style="margin-top:8px;font-size:.86rem;line-height:1.45">${txt}</div></div>`;
      }).join("");
      const temEnvio = lista.some((p) => p.status === "enviado");
      const el = document.createElement("div");
      el.id = "adi-resp-overlay";
      el.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:10050;display:flex;align-items:flex-start;justify-content:center;padding:24px 16px 16px"; // 17/12/2026: no topo da tela
      el.innerHTML = `<div class="adi-ap-jan" style="max-width:560px" role="dialog" aria-modal="true">
          <div class="adi-ap-topo"><h3>Resposta do administrador: aditamento</h3><p>Pedido de mudança só de vencimento.</p></div>
          <div class="adi-ap-corpo">${itens}</div>
          <div class="adi-ap-rod">
            ${temEnvio ? `<button type="button" class="btn btn-primary" data-f="acomp">Acompanhar documento</button>` : ""}
            <button type="button" class="btn" style="background:#f97316;color:#fff" data-f="fechar">Fechar</button>
          </div></div>`;
      document.body.appendChild(el);
      const fechar = () => {
        el.remove();
        if (previa || !window.DadosNucleo || typeof window.DadosNucleo.mesclarConfiguracao !== "function") return;
        const agora = new Date().toISOString();
        const parcial = {};
        lista.forEach((p) => { parcial[p.id] = Object.assign({}, p, { avisadoEm: agora }); });
        window.DadosNucleo.mesclarConfiguracao(this.CHAVE, parcial).catch(() => {});
      };
      el.querySelector('[data-f="fechar"]').onclick = fechar;
      const ac = el.querySelector('[data-f="acomp"]');
      if (ac) ac.onclick = () => { fechar(); if (typeof window.switchTab === "function") window.switchTab("relacionamento_assinaturas"); };
    }
  };
  window.AditamentoAprovacao = AditamentoAprovacao;
  window.PopupPrevias = window.PopupPrevias || {};
  window.PopupPrevias["aditamento-vencimento"] = function () { AditamentoAprovacao.avisar(true); };
  // Liga a vigia mesmo se o aviso de entrada não for chamado: pedidos (administrador principal) e respostas (operador).
  setTimeout(() => AditamentoAprovacao.vigiar(), 5000);
})();
