const RelacionamentoState = {
  activeTab: null,
  cliente: null,
  contrato: null
};

const RelacionamentoApp = {
  init() {
    this.renderAditamento();
    this.renderPermuta();
    this.renderTermos();
    this.renderHistorico();
    this.fillCartorioSelect();
  },

  DEFAULT_CARTORIOS: [
    "TABELIÃO DE NOTAS E DE PROTESTO DE LETRAS E TÍTULOS DE BOITUVA/SP",
    "OFICIAL DE REGISTRO CIVIL DAS PESSOAS NATURAIS E TABELIAO DE NOTAS DO MUNICIPIO DE ARAÇARIGUAMA/SP",
    "TABELIÃO DE NOTAS E DE PROTESTO DE LETRAS E TÍTULOS DE PIRAJU/SP",
    "1º TABELIÃO DE NOTAS E DE PROTESTO DE LETRAS E TÍTULOS DE BOTUCATU/SP",
    "2º TABELIAO DE NOTAS E DE PROTESTO DE LETRAS E TÍTULOS DE BOTUCATU/SP",
    "CARTÓRIO DE REGISTRO CIVIL DAS PESSOAS NATURAIS E TABELIONATO DO DISTRITO DE RUBIÃO JÚNIOR",
    "CARTÓRIO DE REGISTRO CIVIL E TABELIONATO DE TAGUAI/SP",
    "CARTÓRIO DE REGISTRO CIVIL E TABELIONATO DE FARTURA/SP",
    "OFICIAL DE REGISTRO CIVIL DAS PESSOAS NATURAIS E TABELIAO DE NOTAS DE BERNARDINO DE CAMPOS/SP",
    "CARTÓRIO DE NOTAS DA COMARCA DE CERQUEIRA CÉSAR/SP",
    "CARTÓRIO DE NOTAS DE MANDURI/SP",
    "1º TABELIAO DE NOTAS E PROTESTO DE AVARE/SP",
    "2º TABELIAO DE NOTAS E PROTESTOS DE AVARE/SP",
    "OFICIAL DE REGISTRO CIVIL DAS PESSOAS NATURAIS E TABELIÃO DE NOTAS DO MUNICÍPIO DE ARANDU",
    "CARTÓRIO DE NOTAS E PROTESTOS DE LARANJAL PAULISTA/SP"
  ],

  _normCartorioNome(s) {
    return String(s || "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
  },

  getCartoriosList() {
    let saved = [];
    try { saved = JSON.parse(localStorage.getItem("crm_moura_cartorios_list") || "[]") || []; } catch (e) { saved = []; }
    const seed = this.DEFAULT_CARTORIOS.map((nome) => ({ nome: nome, deleted: false, updatedAt: 0 }));
    const merged = typeof window.mergeCartoriosList === "function"
      ? JSON.parse(window.mergeCartoriosList(JSON.stringify(saved), JSON.stringify(seed)) || "[]")
      : seed.concat(saved);
    const seen = new Set();
    const list = [];
    (Array.isArray(merged) ? merged : []).forEach((item) => {
      const nome = String((item && item.nome) || item || "").trim();
      const key = this._normCartorioNome(nome);
      if (!nome || !key || seen.has(key) || (item && item.deleted)) return;
      seen.add(key);
      list.push({ nome: nome, updatedAt: Number((item && item.updatedAt) || 0) });
    });
    list.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    return list;
  },

  persistCartoriosList(list) {
    localStorage.setItem("crm_moura_cartorios_list", JSON.stringify(list || []));
    if (window.forceUploadLocalConfig) window.forceUploadLocalConfig(true).catch(() => {});
  },

  /** Traz da nuvem os cartórios cadastrados em outros computadores sem precisar recarregar a página. */
  async atualizarCartoriosDaNuvem() {
    if (!window.DadosNucleo || typeof window.mergeCartoriosList !== "function") return;
    try {
      // crm_moura_cartorios_list vem da tabela cartorios, montada no config/global pela camada de dados.
      const snap = await window.DadosNucleo.lerConfig("global", "config", { fresco: true });
      const ok = snap && (typeof snap.exists === "function" ? snap.exists() : snap.exists);
      const cloud = ok ? ((snap.data() || {}).crm_moura_cartorios_list || "[]") : "[]";
      const k = "crm_moura_cartorios_list";
      const local = localStorage.getItem(k) || "[]";
      const merged = window.mergeCartoriosList(local, cloud);
      if (merged !== local) {
        const set = window._originalSetItem || localStorage.setItem;
        set.call(localStorage, k, merged);
        const sel = document.getElementById("esc-cartorio");
        this.fillCartorioSelect(sel ? sel.value : "");
      }
      if (merged !== cloud && window.forceUploadLocalConfig) window.forceUploadLocalConfig(true).catch(() => {});
    } catch (e) {}
  },

  fillCartorioSelect(selectedNome) {
    const hidden = document.getElementById("esc-cartorio");
    const box = document.getElementById("esc-cartorio-box");
    if (!hidden && !box) return;
    const list = this.getCartoriosList();
    const current = selectedNome != null ? selectedNome : (this._cartorioNome || (hidden && hidden.value) || "");
    const hit = list.find((c) => this._normCartorioNome(c.nome) === this._normCartorioNome(current));
    this._cartorioNome = hit ? hit.nome : (current || "");
    if (hidden) hidden.value = this._cartorioNome;
    if (box && window.MlEmpresaFilter) {
      const items = list.map((c) => ({ id: c.nome, label: String(c.nome || "").toLocaleUpperCase("pt-BR") }));
      const selected = this._cartorioNome ? [this._cartorioNome] : [];
      box.innerHTML = MlEmpresaFilter.html({
        id: "esc-cartorio-filtro",
        label: "Cartório",
        items: items,
        selectedIds: selected,
        open: !!this._cartorioAberto,
        query: this._cartorioBusca || "",
        emptyMeansAll: false,
        emptyLabel: "Selecione o cartório",
        single: true
      });
      const pintarLista = () => {
        const el = document.getElementById("esc-cartorio-filtro-list");
        if (!el) return;
        el.innerHTML = MlEmpresaFilter.listHtml({
          id: "esc-cartorio-filtro",
          items: items,
          selectedIds: this._cartorioNome ? [this._cartorioNome] : [],
          query: this._cartorioBusca || "",
          single: true,
          keepOrder: true
        });
      };
      MlEmpresaFilter.bind("esc-cartorio-filtro", {
        toggleOpen: () => {
          this._cartorioAberto = !this._cartorioAberto;
          this.fillCartorioSelect();
        },
        setQuery: (q) => {
          this._cartorioBusca = q || "";
          pintarLista();
        },
        toggleId: (id, on) => {
          this._cartorioNome = on ? String(id) : "";
          this._cartorioAberto = false;
          this._cartorioBusca = "";
          this.fillCartorioSelect();
        },
        selectNone: () => {
          this._cartorioNome = "";
          this.fillCartorioSelect();
        }
      });
    }
    this._escAtualizarBtnGerar();
    if (window.lucide) lucide.createIcons();
  },

  pickCartorioForCidade(cidade) {
    const n = this._normCartorioNome(cidade).replace(/\/SP$/, "").trim();
    if (!n) return "";
    const list = this.getCartoriosList();
    const hit = list.find((c) => this._normCartorioNome(c.nome).includes(n));
    return hit ? hit.nome : "";
  },

  adicionarCartorio() {
    const row = document.getElementById("esc-cartorio-row");
    const box = document.getElementById("esc-cartorio-novo-box");
    const input = document.getElementById("esc-cartorio-novo-nome");
    if (row) row.style.display = "none";
    if (box) box.style.display = "flex";
    if (input) {
      input.value = "";
      input.focus();
    }
  },

  cancelarNovoCartorio() {
    const row = document.getElementById("esc-cartorio-row");
    const box = document.getElementById("esc-cartorio-novo-box");
    const input = document.getElementById("esc-cartorio-novo-nome");
    if (box) box.style.display = "none";
    if (row) row.style.display = "";
    if (input) input.value = "";
  },

  onNovoCartorioKey(ev) {
    if (ev.key === "Enter") {
      ev.preventDefault();
      this.salvarNovoCartorio();
    } else if (ev.key === "Escape") {
      ev.preventDefault();
      ev.stopPropagation();
      this.cancelarNovoCartorio();
    }
  },

  salvarNovoCartorio() {
    const input = document.getElementById("esc-cartorio-novo-nome");
    const nome = (input && input.value || "").trim();
    if (!nome) {
      alert("Informe o nome completo do cartório.");
      return;
    }
    const key = this._normCartorioNome(nome);
    const exists = this.getCartoriosList().find((c) => this._normCartorioNome(c.nome) === key);
    if (!exists) {
      let saved = [];
      try { saved = JSON.parse(localStorage.getItem("crm_moura_cartorios_list") || "[]") || []; } catch (e) { saved = []; }
      if (!Array.isArray(saved)) saved = [];
      saved = saved.filter((c) => this._normCartorioNome((c && c.nome) || c) !== key);
      saved.push({ nome: nome, deleted: false, updatedAt: Date.now() });
      this.persistCartoriosList(saved);
    }
    this.fillCartorioSelect(nome);
    this.cancelarNovoCartorio();
  },

  async excluirCartorio() {
    const sel = document.getElementById("esc-cartorio");
    const nome = (sel && sel.value || "").trim();
    if (!nome) return;
    const msg = "Excluir o cartório \"" + nome + "\" da lista? Ele deixa de aparecer para todos os usuários.";
    const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm(msg) : confirm(msg);
    if (!ok) return;
    let saved = [];
    try { saved = JSON.parse(localStorage.getItem("crm_moura_cartorios_list") || "[]") || []; } catch (e) { saved = []; }
    if (!Array.isArray(saved)) saved = [];
    const key = this._normCartorioNome(nome);
    // Fica a marca de excluído (e não a remoção) para a sincronização não trazer o cartório de volta.
    saved = saved.filter((c) => this._normCartorioNome((c && c.nome) || c) !== key);
    saved.push({ nome: nome, deleted: true, updatedAt: Date.now() });
    this.persistCartoriosList(saved);
    this.fillCartorioSelect("");
  },

  _installmentSettled(inst) {
    if (typeof installmentIsSettled === "function") return installmentIsSettled(inst);
    if (!inst) return true;
    const sit = String(inst.installmentSituation || inst.situation || inst.status || "").toLowerCase();
    if (sit === "2" || sit === "paid" || /quitad|paga/.test(sit)) return true;
    if (inst.isValidReceipt === true) return true;
    const cb = inst.currentBalance;
    if (cb !== undefined && cb !== null && Number(cb) <= 0.009) return true;
    return false;
  },

  _todayKey() {
    if (typeof window.localDateStr === "function") return window.localDateStr(new Date());
    const n = new Date();
    return n.getFullYear() + "-" + String(n.getMonth() + 1).padStart(2, "0") + "-" + String(n.getDate()).padStart(2, "0");
  },

  _dueKey(raw) {
    if (!raw) return "";
    if (typeof window.installmentDueIsoDate === "function") {
      const iso = window.installmentDueIsoDate(raw);
      if (iso) return iso;
    }
    if (typeof window.promiseDateKey === "function") {
      const k = window.promiseDateKey(raw);
      if (k) return k;
    }
    return String(raw).slice(0, 10);
  },

  _countParcelasVencidas(list) {
    const today = this._todayKey();
    return (Array.isArray(list) ? list : []).filter((p) => {
      if (this._installmentSettled(p)) return false;
      const bal = p.currentBalance;
      if (bal !== undefined && bal !== null && Number(bal) <= 0.009) return false;
      const delay = Number(p.daysOfDelay != null ? p.daysOfDelay : p.daysDelay);
      if (Number.isFinite(delay) && delay !== 0) return delay > 0;
      const dueRaw = p.originalDueDate || p.installmentDueDate || p.dataVencto || p.dueDate;
      const due = this._dueKey(dueRaw);
      return due && due < today;
    }).length;
  },

  _unitNumericId(ctx) {
    if (!ctx) return "";
    const details = ctx.unitDetails || {};
    const unit = ctx.unit || {};
    const bill = ctx.bill || {};
    const raw = details.id || details.unitId || bill.unitId || bill.unityId
      || (unit.id && !String(unit.id).startsWith("U-") ? unit.id : "");
    const digits = String(raw || "").replace(/\D/g, "");
    return digits || "";
  },

  _quadraLoteLabel(ctx) {
    if (!ctx) return "";
    const block = String(ctx.block || "").trim();
    const lot = String(ctx.lot || "").trim();
    if (block && lot) return block + "-" + lot;
    const unitName = String((ctx.sale && ctx.sale.unitId) || "").split("-").slice(2).join("-");
    return String(unitName || "").replace(/\s+/g, "") || "";
  },

  _codigoEmpreendimentoDoc(ctx) {
    if (!ctx) return "";
    const sale = ctx.sale || {};
    const bill = ctx.bill || {};
    const unit = ctx.unit || {};
    const details = ctx.unitDetails || {};
    return String(
      sale.enterpriseId || sale.costCenterId
      || bill.enterpriseId || bill.costCenterId || bill.enterpriseCode
      || unit.enterpriseId || unit.costCenterId
      || details.enterpriseId || details.costCenterId
      || ""
    ).trim();
  },

  _docHasTopoVars(text) {
    const first = String(text || "").split(/\r?\n/).find((ln) => String(ln).replace(/<[^>]+>/g, "").trim()) || "";
    const plain = first.replace(/<[^>]+>/g, "").trim();
    return /^t[ií]tulo\s*:/i.test(plain) || /\{\{\s*TITULO\s*\}\}/i.test(plain);
  },

  _ensureDocHeaderTopo(text, map) {
    let s = String(text || "").replace(/^\uFEFF/, "");
    const titulo = (map && map.TITULO) || "____";
    const unidade = (map && map.UNIDADE) || "____";
    s = s.replace(/\{\{\s*TITULO\s*\}\}/g, titulo).replace(/\{\{\s*UNIDADE\s*\}\}/g, unidade);
    if (this._docHasTopoVars(s)) return s;
    return "Título: " + titulo + " | Unidade: " + unidade + "\n\n" + s;
  },

  _resolveDocCorpo(cfg, corpoEl) {
    let saved = "";
    try {
      const t = JSON.parse(localStorage.getItem(cfg.storage) || "{}");
      saved = (t && t[cfg.corpoId]) || "";
    } catch (e) {}
    if (saved && cfg.corpoId === "doc-quitacao-corpo" && typeof window.upgradeQuitacaoCorpo === "function") {
      saved = window.upgradeQuitacaoCorpo(saved);
    }
    const live = (corpoEl && corpoEl.value) || "";
    const fallback = (corpoEl && corpoEl.defaultValue) || "";
    // O editor só recebe o modelo salvo quando a aba Documentos padrões é aberta.
    if (saved && (!live || live === fallback)) return saved;
    if (saved && this._docHasTopoVars(saved) && !this._docHasTopoVars(live)) return saved;
    return live || saved || fallback;
  },

  async _sincronizarModeloDoc(cfg) {
    const corpoEl = document.getElementById(cfg.corpoId);
    if (corpoEl && corpoEl.value && corpoEl.value !== corpoEl.defaultValue) return;
    if (!window.DadosNucleo) return;
    try {
      const tipo = String(cfg.storage).replace(/^crm_docpadrao_/, "");
      // settings/docpadrao_<tipo>: linha "settings/docpadrao_<tipo>" em configuracoes.
      const snap = await window.DadosNucleo.lerSetting("docpadrao_" + tipo);
      if (snap.exists()) localStorage.setItem(cfg.storage, JSON.stringify(snap.data()));
    } catch (e) {
      console.warn("Modelo " + cfg.storage + " não carregado do banco", e);
    }
  },

  _formatUnidadeDoc(ctx) {
    if (!ctx) return "—";
    const sale = ctx.sale || {};
    const bill = ctx.bill || {};
    const empId = String(sale.enterpriseId || sale.costCenterId || bill.enterpriseId || bill.costCenterId || "").trim();
    const ql = this._quadraLoteLabel(ctx);
    if (empId && ql) return empId + " - " + ql;
    return empId || ql || "—";
  },

  async _avaliarAdimplencia(sale, bill) {
    const billId = (sale && sale.receivableBillId) || (bill && (bill.id || bill.receivableBillId));
    const customerId = (sale && sale.customerId) || (bill && bill.customerId);
    const labelVencidas = (n) => (n === 1 ? "1 parcela vencida" : n + " parcelas vencidas");

    if (customerId && window.SiengeApiService && typeof SiengeApiService.getCustomerFinancialStatements === "function") {
      try {
        const balRes = await SiengeApiService.getCustomerFinancialStatements(customerId);
        const bills = (balRes && balRes.results)
          ? balRes.results.flatMap((item) => item.billsReceivable || item.bills || [])
          : [];
        const dbContract = bills.find((db) =>
          String(db.billReceivableId) === String(billId)
          || String(db.receivableBillId) === String(billId)
          || String(db.id) === String(billId)
        ) || (bills.length === 1 ? bills[0] : null);
        const instList = dbContract && Array.isArray(dbContract.installments) ? dbContract.installments : [];
        if (instList.length) {
          const n = this._countParcelasVencidas(instList);
          if (n) return { adimplente: false, vencidas: n, label: labelVencidas(n), installments: instList };
          return { adimplente: true, vencidas: 0, label: "Adimplente", installments: instList };
        }
      } catch (e) {
        console.warn("[Relacionamento] falha ao avaliar adimplência pelo extrato", e);
      }
    }

    if (billId && window.SiengeApiService && typeof SiengeApiService.getBillInstallments === "function") {
      try {
        const inst = await SiengeApiService.getBillInstallments(billId);
        const list = Array.isArray(inst) ? inst : [];
        if (list.length) {
          const n = this._countParcelasVencidas(list);
          if (n) return { adimplente: false, vencidas: n, label: labelVencidas(n), installments: list };
          return { adimplente: true, vencidas: 0, label: "Adimplente", installments: list };
        }
      } catch (e) {
        console.warn("[Relacionamento] falha ao avaliar adimplência pelas parcelas", e);
      }
    }

    const status = String((sale && sale.status) || "").toLowerCase();
    if (status === "quitado" || (bill && bill.payOffDate)) {
      return { adimplente: true, vencidas: 0, label: "Adimplente", installments: [] };
    }
    return { adimplente: true, vencidas: 0, label: "Adimplente", installments: [] };
  },

  _formatContratoDoc(sale, bill) {
    let s = "";
    const docId = String((bill && bill.documentId) || "").trim();
    const docNum = String((bill && (bill.documentNumber || bill.number)) || "").trim();
    if (docId && docNum) s = docId + docNum;
    else if (docNum) s = docNum;
    else s = String((sale && (sale.contractNumber || sale.number || sale.documentNumber)) || "").trim();
    s = s.replace(/^CT[\.\s-]*/i, "").trim();
    if (!s || /^\d+$/.test(s)) {
      const alt = String((sale && sale.contractNumber) || "").replace(/^CT[\.\s-]*/i, "").trim();
      if (alt && !/^\d+$/.test(alt)) s = alt;
    }
    return s || "—";
  },

  _escDoc(s) {
    if (typeof window.escapeHtmlText === "function") return window.escapeHtmlText(String(s == null ? "" : s));
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },

  _docLoadingHtml(msg) {
    return `<div style="padding:32px 16px;text-align:center;color:var(--color-text-muted);">
      <div style="display:flex;flex-direction:column;align-items:center;gap:12px;margin:0 auto;">
        <div class="loading-spinner" aria-hidden="true"></div>
        <span style="font-weight:500;">${this._escDoc(msg || "Carregando...")}</span>
      </div>
    </div>`;
  },

  _docCopyBtn(value) {
    const raw = String(value || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    if (!raw) return "";
    return `<button type="button" onclick="copyToClipboard('${raw}', this)" style="background:none;border:none;padding:4px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;opacity:0.7;" title="Copiar"><i data-lucide="copy" style="width:14px;height:14px;color:var(--color-primary);"></i></button>`;
  },

  _docFmtCpfCnpj(val) {
    const clean = String(val || "").replace(/\D/g, "");
    if (clean.length === 11) return clean.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
    if (clean.length === 14) return clean.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
    if (typeof formatCpfCnpj === "function") {
      const alt = formatCpfCnpj(val);
      if (alt && alt !== "N/D") return alt;
    }
    return clean || "";
  },

  _docNormPhoneDigits(raw) {
    let d = String(raw || "").replace(/\D/g, "");
    if (!d) return "";
    if (d.startsWith("55") && d.length >= 12) d = d.slice(2);
    d = d.replace(/^0+/, "");
    if (d.length > 11 && d.charAt(2) === "9") d = d.slice(0, 11);
    if (d.length > 11) d = d.slice(-11);
    return d;
  },

  _docFmtPhoneDigits(digits) {
    const d = this._docNormPhoneDigits(digits);
    if (d.length === 11) return "(" + d.slice(0, 2) + ") " + d.slice(2, 7) + "-" + d.slice(7);
    if (d.length === 10) return "(" + d.slice(0, 2) + ") " + d.slice(2, 6) + "-" + d.slice(6);
    if (d.length === 9) return d.slice(0, 5) + "-" + d.slice(5);
    if (d.length === 8) return d.slice(0, 4) + "-" + d.slice(4);
    return d || "";
  },

  _docPhonesHtml(customer) {
    const list = [];
    const seen = new Set();
    const push = (formatted, raw, isMain) => {
      if (!formatted || seen.has(formatted)) return;
      seen.add(formatted);
      list.push({ formatted, raw: raw || formatted.replace(/\D/g, ""), isMain: !!isMain });
    };
    (customer && customer.phones ? customer.phones : []).forEach((p) => {
      const ddd = String(p.areaCode || "").replace(/\D/g, "").replace(/^0+/, "");
      let num = String(p.number || p.phoneNumber || "").replace(/\D/g, "");
      if (!ddd && num.startsWith("0") && num.length >= 11) num = num.replace(/^0+/, "");
      const full = ddd + num;
      const formatted = this._docFmtPhoneDigits(full)
        || (ddd ? "(" + ddd + ") " + (p.number || p.phoneNumber || "") : (p.number || p.phoneNumber || ""));
      const main = p.main === true || String(p.type || "").toUpperCase() === "MAIN" || String(p.type || "").toUpperCase() === "CELULAR";
      push(formatted, this._docNormPhoneDigits(full) || full || num, main);
    });
    if (!list.length && customer && customer.phone && customer.phone !== "N/D" && customer.phone !== "undefined") {
      const raw = String(customer.phone).replace(/\D/g, "");
      push(this._docFmtPhoneDigits(raw) || customer.phone, this._docNormPhoneDigits(raw) || raw, true);
    }
    if (list.length && !list.some((p) => p.isMain)) list[0].isMain = true;
    let foundMain = false;
    list.forEach((p) => {
      if (p.isMain && !foundMain) foundMain = true;
      else p.isMain = false;
    });
    if (!list.length) {
      return `<span class="cessao-val" style="display:flex;align-items:center;gap:8px;"><i data-lucide="phone" style="width:15px;height:15px;color:var(--color-primary);flex-shrink:0;"></i> <span>Não informado</span></span>`;
    }
    return `<div style="display:flex;flex-direction:column;gap:4px;">` + list.map((p) => `
      <div style="display:flex;align-items:center;gap:8px;">
        <i data-lucide="phone" style="width:15px;height:15px;color:var(--color-primary);"></i>
        <span class="cessao-val" style="margin:0;">${this._escDoc(p.formatted)}</span>
        ${p.isMain ? '<span class="badge badge-success" style="font-size:0.6rem;padding:2px 6px;text-transform:none;">Principal</span>' : ""}
        ${this._docCopyBtn(p.raw)}
      </div>`).join("") + `</div>`;
  },

  _docAgeLabel(customer) {
    const c = customer || {};
    const doc = String(c.cpfCnpj || c.cpf || c.cnpj || "").replace(/\D/g, "");
    if (doc.length > 11) return "Não se aplica";
    if (!c.birthDate || c.birthDate === "1980-01-01") return "Não informado";
    const birth = new Date(String(c.birthDate).indexOf("T") >= 0 ? c.birthDate : c.birthDate + "T12:00:00");
    if (isNaN(birth.getTime())) return "Não informado";
    const today = new Date();
    let diff = today.getFullYear() - birth.getFullYear();
    const m = today.getMonth() - birth.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) diff--;
    return diff + " anos";
  },

  _docProfIcon(prof) {
    const lower = String(prof || "").toLowerCase();
    if (lower.includes("engenh") || lower.includes("arquit")) return "hammer";
    if (lower.includes("médic") || lower.includes("medic") || lower.includes("enferm") || lower.includes("dentis")) return "stethoscope";
    if (lower.includes("advogad") || lower.includes("juiz") || lower.includes("promotor")) return "scale";
    if (lower.includes("estudant")) return "graduation-cap";
    if (lower.includes("aposent")) return "sunset";
    return "briefcase";
  },

  _docAddressInfo(customer) {
    const c = customer || {};
    if (c.addresses && c.addresses.length) {
      const a = c.addresses[0];
      const isCommercial = a.type === 2 || String(a.typeDescription || a.type || "").toUpperCase().includes("COM");
      const street = a.street || a.streetName || "";
      const num = a.number ? ", " + a.number : "";
      const compl = a.complement ? " - " + a.complement : "";
      const neigh = a.neighborhood ? ", " + a.neighborhood : "";
      const city = a.cityName || a.city || "";
      const state = a.stateName || a.state || "";
      const zip = (a.postalCode || a.zipCode) ? " - CEP: " + (a.postalCode || a.zipCode) : "";
      return {
        label: isCommercial ? "Endereço Comercial" : "Endereço Residencial",
        icon: isCommercial ? "building" : "home",
        str: (street + num + compl + neigh + (city || state ? ", " + city + "/" + state : "") + zip).trim() || "Não informado"
      };
    }
    if (c.address && c.address !== "N/D") {
      return { label: "Endereço", icon: "home", str: String(c.address) };
    }
    return { label: "Endereço", icon: "home", str: "Não informado" };
  },

  _docDataVenda(sale, bill) {
    const raw = (sale && (sale.contractDate || sale.saleDate || sale.date)) || (bill && bill.issueDate);
    if (!raw) return "—";
    const d = new Date(raw);
    if (isNaN(d.getTime())) return "—";
    return new Date(d.getTime() + d.getTimezoneOffset() * 60000).toLocaleDateString("pt-BR");
  },

  _docPessoasExtraFields(customer, sale) {
    const esc = (v) => this._escDoc(v);
    const civil = (customer && (customer.civilStatus || customer.maritalStatus)) || "—";
    const regime = customer && customer.matrimonialRegime ? " — " + customer.matrimonialRegime : "";
    const sp = (customer && customer.spouse) || {};
    let spName = sp.name || (customer && customer.spouseName) || "";
    let spCpf = sp.cpf || sp.cpfCnpj || (customer && customer.spouseCpf) || "";
    const people = (typeof window.salesContractPeople === "function") ? window.salesContractPeople(sale) : [];
    const cid = String((customer && customer.id) || (sale && sale.customerId) || "");
    const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
    if (!spName) {
      const fromPeople = people.find((p) => p.spouse);
      if (fromPeople) {
        spName = fromPeople.name || "";
        spCpf = spCpf || fromPeople.cpfCnpj || "";
      }
    }
    if (spCpf) spCpf = this._docFmtCpfCnpj(spCpf) || spCpf;
    const secondary = people.filter((p) => {
      if (p.main) return false;
      if (String(p.id) === cid) return false;
      if (p.spouse) return false;
      if (spName && norm(p.name) === norm(spName)) return false;
      return true;
    });
    let html = `<div class="cessao-customer-field"><span class="cessao-lbl">Estado civil</span><span class="cessao-val">${esc(civil)}${esc(regime)}</span></div>`;
    if (spName) {
      html += `<div class="cessao-customer-field"><span class="cessao-lbl">Cônjuge</span><span class="cessao-val">${esc(spName)}${spCpf ? `<div style="font-size:0.75rem;color:#64748b;margin-top:2px;font-weight:500;">CPF ${esc(spCpf)}</div>` : ""}</span></div>`;
    }
    if (secondary.length) {
      const lines = secondary.map((p) => {
        const pct = p.participationPercentage != null ? " (" + p.participationPercentage + "%)" : "";
        return esc(p.name) + pct;
      }).join("<br>");
      html += `<div class="cessao-customer-field cessao-customer-field--wide"><span class="cessao-lbl">Clientes secundários</span><span class="cessao-val">${lines}</span></div>`;
    }
    return html;
  },

  _docDadosClienteHtml(customer, sale) {
    const c = customer || {};
    const docRaw = String(c.cpfCnpj || c.cpf || c.cnpj || "").replace(/\D/g, "");
    const docLabel = docRaw.length > 11 ? "CNPJ" : "CPF";
    const docFmt = this._docFmtCpfCnpj(docRaw || c.cpfCnpj || "") || "—";
    const age = this._docAgeLabel(c);
    const prof = c.profession || c.occupation || "N/D";
    const profIcon = this._docProfIcon(prof);
    const hasEmail = c.email && c.email !== "N/D" && c.email !== "undefined";
    const addr = this._docAddressInfo(c);
    const people = (typeof window.salesContractPeople === "function") ? window.salesContractPeople(sale) : [];
    const cid = String(c.id || (sale && sale.customerId) || "");
    const mainP = people.find((p) => p.main) || people[0];
    const me = people.find((p) => String(p.id) === cid);
    const secondaryBanner = (me && mainP && !me.main && String(me.id) !== String(mainP.id) && mainP.name)
      ? `<div style="margin:0 18px 10px;padding:10px 12px;border-radius:8px;background:#fff7ed;border:1px solid #fed7aa;color:#9a3412;font-size:0.85rem;font-weight:700;">Este cliente é <strong>comprador secundário</strong> no contrato. Cliente principal: ${this._escDoc(mainP.name)}.</div>`
      : "";
    return `
      ${secondaryBanner}
      <div class="cessao-customer-grid" style="padding:16px 18px;">
        <div class="cessao-customer-field cessao-customer-field--wide">
          <span class="cessao-lbl">Nome</span>
          <span class="cessao-val">${this._escDoc(c.name || "—")}</span>
        </div>
        <div class="cessao-customer-field">
          <span class="cessao-lbl">${docLabel}</span>
          <span class="cessao-val" style="display:flex;align-items:center;gap:8px;">
            ${this._escDoc(docFmt || "—")}
            ${docRaw ? this._docCopyBtn(docRaw) : ""}
          </span>
        </div>
        <div class="cessao-customer-field">
          <span class="cessao-lbl">Idade</span>
          <span class="cessao-val" style="display:flex;align-items:center;gap:8px;">
            <i data-lucide="calendar" style="width:15px;height:15px;color:var(--color-primary);flex-shrink:0;"></i>
            <span>${this._escDoc(age)}</span>
          </span>
        </div>
        <div class="cessao-customer-field">
          <span class="cessao-lbl">Profissão</span>
          <span class="cessao-val" style="display:flex;align-items:center;gap:8px;">
            <i data-lucide="${profIcon}" style="width:15px;height:15px;color:var(--color-primary);flex-shrink:0;"></i>
            <span>${this._escDoc(prof)}</span>
          </span>
        </div>
        <div class="cessao-customer-field">
          <span class="cessao-lbl">Telefones</span>
          ${this._docPhonesHtml(c)}
        </div>
        <div class="cessao-customer-field cessao-customer-field--wide">
          <span class="cessao-lbl">E-mail</span>
          <span class="cessao-val" style="display:flex;align-items:center;gap:8px;">
            <i data-lucide="mail" style="width:15px;height:15px;color:var(--color-primary);flex-shrink:0;"></i>
            <span style="word-break:break-all;">${this._escDoc(hasEmail ? c.email : "Não informado")}</span>
            ${hasEmail ? this._docCopyBtn(c.email) : ""}
          </span>
        </div>
        <div class="cessao-customer-field cessao-customer-field--full">
          <span class="cessao-lbl">${this._escDoc(addr.label)}</span>
          <span class="cessao-val" style="display:flex;align-items:flex-start;gap:8px;">
            <i data-lucide="${addr.icon}" style="width:15px;height:15px;color:var(--color-primary);flex-shrink:0;margin-top:2px;"></i>
            <span>${this._escDoc(addr.str)}</span>
          </span>
        </div>
      </div>`;
  },

  _docContratoHtml(ctx) {
    const sale = (ctx && ctx.sale) || {};
    const bill = (ctx && ctx.bill) || {};
    const customer = (ctx && ctx.customer) || {};
    const adimplencia = (ctx && ctx.adimplencia) || { adimplente: true, label: "Adimplente" };
    const sitColor = adimplencia.adimplente ? "#15803d" : "#b91c1c";
    const sitBg = adimplencia.adimplente ? "#ecfdf5" : "#fef2f2";
    const sitBd = adimplencia.adimplente ? "#86efac" : "#fecaca";
    const titulo = sale.receivableBillId || bill.id || "—";
    const contratoLabel = ctx.contratoLabel || this._formatContratoDoc(sale, bill);
    const unidadeLabel = this._formatUnidadeDoc(ctx);
    const empName = ctx.empName || "—";
    const dataVenda = this._docDataVenda(sale, bill);
    return `
      <div class="cessao-customer-grid" style="padding:0 0 4px;">
        <div class="cessao-customer-field">
          <span class="cessao-lbl">Contrato</span>
          <span class="cessao-val">${this._escDoc(contratoLabel)}</span>
        </div>
        <div class="cessao-customer-field">
          <span class="cessao-lbl">Título</span>
          <span class="cessao-val">${this._escDoc(titulo)}</span>
        </div>
        <div class="cessao-customer-field cessao-customer-field--wide">
          <span class="cessao-lbl">Empreendimento</span>
          <span class="cessao-val">${this._escDoc(empName)}</span>
        </div>
        <div class="cessao-customer-field">
          <span class="cessao-lbl">Unidade</span>
          <span class="cessao-val">${this._escDoc(unidadeLabel)}</span>
        </div>
        <div class="cessao-customer-field">
          <span class="cessao-lbl">Data venda</span>
          <span class="cessao-val">${this._escDoc(dataVenda)}</span>
        </div>
        <div class="cessao-customer-field">
          <span class="cessao-lbl">Status</span>
          <span class="cessao-val"><span style="background:${sitBg};border:1px solid ${sitBd};color:${sitColor};padding:4px 10px;border-radius:12px;font-size:0.75rem;font-weight:700;">${this._escDoc(adimplencia.label)}</span></span>
        </div>
        ${this._docPessoasExtraFields(customer, sale)}
      </div>`;
  },

  _setVencimentoBloqueado(blocked, motivo) {
    const dia = document.getElementById("ven-dia");
    const orig = document.getElementById("ven-data-original");
    const gen = document.getElementById("ven-btn-gerar");
    if (dia) {
      dia.disabled = !!blocked;
      if (blocked) dia.value = "";
    }
    if (orig) {
      orig.disabled = !!blocked;
      if (blocked) {
        orig.value = "";
        orig.removeAttribute("min");
        orig.removeAttribute("max");
      }
    }
    if (gen) this._atualizarBtnGerarVencimento();
    const preview = document.getElementById("ven-preview");
    if (preview) {
      if (blocked) {
        preview.innerHTML = `<span style="color:#b91c1c;font-weight:700;">Não é possível alterar o vencimento: ${this._escDoc(motivo || "o cliente possui parcelas vencidas")}.</span>`;
      } else if (!dia || !dia.value) {
        preview.textContent = "";
      }
    }
  },

  _janelaMesAlteracaoVencimento() {
    const n = new Date();
    const next = new Date(n.getFullYear(), n.getMonth() + 1, 1);
    const y = next.getFullYear();
    const m = next.getMonth() + 1;
    const lastDay = new Date(y, m, 0).getDate();
    const mm = String(m).padStart(2, "0");
    return {
      year: y,
      month: m,
      lastDay,
      prefix: y + "-" + mm,
      min: y + "-" + mm + "-01",
      max: y + "-" + mm + "-" + String(lastDay).padStart(2, "0")
    };
  },

  _isoInJanelaVencimento(iso) {
    const w = this._janelaMesAlteracaoVencimento();
    const key = String(iso || "").slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(key) && key >= w.min && key <= w.max;
  },

  _dataOriginalPadraoVencimento(installments) {
    const w = this._janelaMesAlteracaoVencimento();
    const list = Array.isArray(installments) ? installments : [];
    const inMonth = [];
    let typicalDay = 0;
    const today = new Date();
    const curPrefix = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0");
    list.forEach((p) => {
      const due = this._dueKey(p.originalDueDate || p.installmentDueDate || p.dataVencto || p.dueDate);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return;
      const day = Number(due.slice(8, 10));
      if (due.slice(0, 7) === w.prefix) {
        inMonth.push({ due, settled: this._installmentSettled(p) });
      }
      if (due.slice(0, 7) === curPrefix && day >= 1 && day <= 31) typicalDay = day;
      else if (!typicalDay && day >= 1 && day <= 31) typicalDay = day;
    });
    const open = inMonth.find((x) => !x.settled);
    if (open) return open.due;
    if (inMonth.length) return inMonth[0].due;
    const day = Math.min(typicalDay || 1, w.lastDay);
    return w.prefix + "-" + String(day).padStart(2, "0");
  },

  _aplicarJanelaCalendarioVencimento(installments) {
    const orig = document.getElementById("ven-data-original");
    if (!orig || orig.disabled) return this._janelaMesAlteracaoVencimento();
    const w = this._janelaMesAlteracaoVencimento();
    orig.min = w.min;
    orig.max = w.max;
    const padrao = this._dataOriginalPadraoVencimento(installments);
    if (!this._isoInJanelaVencimento(orig.value)) orig.value = padrao;
    this._popularOpcoesDiaVencimento();
    return w;
  },

  _diasVencimentoPermitidos() {
    return [10, 15, 20];
  },

  _diaOriginalVencimento() {
    const orig = document.getElementById("ven-data-original")?.value || "";
    const key = typeof window.promiseDateKey === "function" ? window.promiseDateKey(orig) : String(orig).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return 0;
    return Number(key.slice(8, 10)) || 0;
  },

  _popularOpcoesDiaVencimento() {
    const sel = document.getElementById("ven-dia");
    if (!sel) return;
    const blocked = this._diaOriginalVencimento();
    const prev = String(sel.value || "");
    const days = this._diasVencimentoPermitidos().filter((d) => d !== blocked);
    sel.innerHTML = '<option value="">Selecione</option>' +
      days.map((d) => '<option value="' + d + '">' + d + "</option>").join("");
    sel.value = (prev && days.some((d) => String(d) === prev)) ? prev : "";
  },

  onDataOriginalVencimentoChange() {
    this._garantirDataOriginalNaJanela();
    this._popularOpcoesDiaVencimento();
    this.atualizarPreviewVencimento();
  },

  _garantirDataOriginalNaJanela() {
    const orig = document.getElementById("ven-data-original");
    if (!orig || orig.disabled) return true;
    const ctx = RelacionamentoState.vencimento || {};
    const inst = ctx.installments || (ctx.adimplencia && ctx.adimplencia.installments) || [];
    this._aplicarJanelaCalendarioVencimento(inst);
    if (orig.value && !this._isoInJanelaVencimento(orig.value)) {
      orig.value = this._dataOriginalPadraoVencimento(inst);
    }
    return this._isoInJanelaVencimento(orig.value);
  },

  onDocSearchKey(event, kind) {
    if (!event || (event.key !== "Enter" && event.key !== "Tab")) return;
    const titulo = (this._docEl(kind, "-filter-titulo")?.value || "").replace(/\D/g, "");
    const contrato = (this._docEl(kind, "-filter-contrato")?.value || "").trim();
    const nome = (this._docEl(kind, "-filter-nome")?.value || "").trim();
    if (!titulo && !contrato && !nome && !window.SelectedDynamicCustomerId) return;
    if (event.key === "Enter") event.preventDefault();
    if (this._docSearchTimer) clearTimeout(this._docSearchTimer);
    this._docSearchTimer = setTimeout(() => this.buscarDocSimples(kind), event.key === "Tab" ? 40 : 0);
  },

  maskDocCpf(el) {
    if (!el) return;
    if (typeof maskCpfCnpjTyping === "function") {
      el.value = maskCpfCnpjTyping(el.value);
      this._atualizarBtnGerarTerceiro();
      return;
    }
    const formatted = this._docFmtCpfCnpj(el.value);
    if (formatted) el.value = formatted;
    else {
      let v = String(el.value || "").replace(/\D/g, "").slice(0, 14);
      if (v.length > 12) v = v.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{1,2})/, "$1.$2.$3/$4-$5");
      else if (v.length > 9) v = v.replace(/(\d{3})(\d{3})(\d{3})(\d{1,2})/, "$1.$2.$3-$4");
      else if (v.length > 6) v = v.replace(/(\d{3})(\d{3})(\d{1,3})/, "$1.$2.$3");
      else if (v.length > 3) v = v.replace(/(\d{3})(\d{1,3})/, "$1.$2");
      el.value = v;
    }
    this._atualizarBtnGerarTerceiro();
  },

  maskDocFone(el) {
    if (!el) return;
    const v = this._docNormPhoneDigits(el.value);
    if (!v) el.value = "";
    else if (v.length <= 2) el.value = "(" + v;
    else if (v.length <= 6) el.value = "(" + v.slice(0, 2) + ") " + v.slice(2);
    else if (v.length <= 10) el.value = "(" + v.slice(0, 2) + ") " + v.slice(2, 6) + "-" + v.slice(6);
    else el.value = "(" + v.slice(0, 2) + ") " + v.slice(2, 7) + "-" + v.slice(7);
    this._atualizarBtnGerarTerceiro();
  },

  _foneFromCustomer(c) {
    if (!c) return "";
    const phones = Array.isArray(c.phones) ? c.phones : [];
    const main = phones.find((p) => p && (p.main === true || String(p.type || "").toUpperCase() === "MAIN")) || phones[0];
    let digits = "";
    if (main) {
      const ddd = String(main.areaCode || "").replace(/\D/g, "").replace(/^0+/, "");
      const num = String(main.number || main.phoneNumber || "").replace(/\D/g, "");
      digits = ddd + num;
    }
    if (!digits) digits = String(c.phone || c.mobilePhone || "").replace(/\D/g, "");
    return this._docFmtPhoneDigits(digits);
  },

  _valorTerceiro(id) {
    return String(document.getElementById(id)?.value || "").trim();
  },

  _camposTerceiroFaltando() {
    const nome = this._valorTerceiro("ter-nome");
    const rg = this._valorTerceiro("ter-rg");
    const cpfDigits = this._valorTerceiro("ter-cpf").replace(/\D/g, "");
    const foneDigits = this._docNormPhoneDigits(this._valorTerceiro("ter-fone"));
    const missing = [];
    if (!nome) missing.push("nome");
    if (!rg) missing.push("RG");
    if (cpfDigits.length !== 11 && cpfDigits.length !== 14) missing.push("CPF/CNPJ");
    if (foneDigits.length < 10) missing.push("telefone");
    return missing;
  },

  _atualizarBtnGerarTerceiro() {
    const btn = document.getElementById("ter-btn-gerar");
    if (!btn) return;
    const loaded = !!(RelacionamentoState.terceiros && RelacionamentoState.terceiros.sale);
    const ok = loaded && this._camposTerceiroFaltando().length === 0;
    btn.disabled = !ok;
    btn.style.opacity = ok ? "" : "0.55";
    btn.style.cursor = ok ? "" : "not-allowed";
    btn.title = ok ? "" : (loaded ? "Preencha nome, RG, CPF/CNPJ e telefone do terceiro." : "Aguarde o contrato carregar.");
  },

  _atualizarBtnGerarVencimento() {
    const btn = document.getElementById("ven-btn-gerar");
    if (!btn) return;
    const dia = document.getElementById("ven-dia");
    const liberado = !!dia && !dia.disabled;
    const ok = liberado && !!this._calcularNovoVencimento();
    btn.disabled = !ok;
    btn.style.opacity = ok ? "" : "0.55";
    btn.style.cursor = ok ? "" : "not-allowed";
    btn.title = ok ? "" : (liberado ? "Selecione o novo dia de vencimento." : "");
  },

  abrirDocModal(kind, dados) {
    dados = dados || {};
    const p = this._docCfg(kind).p;
    const modal = document.getElementById(p + "-modal");
    if (!modal) return;
    if (modal.parentElement !== document.body) document.body.appendChild(modal);
    this.limparDocSimples(kind);
    RelacionamentoState[kind + "StatusGestao"] = dados.status || "";
    const titulo = dados.titulo && String(dados.titulo) !== "—" ? String(dados.titulo).replace(/\D/g, "") || String(dados.titulo) : "";
    const partes = [
      dados.nome ? String(dados.nome).trim() : "",
      titulo ? "Título " + titulo : "",
      dados.contrato ? "Contrato " + String(dados.contrato).trim() : "",
      dados.unidade ? String(dados.unidade).trim() : ""
    ].filter(Boolean);
    const sub = document.getElementById(p + "-modal-sub");
    if (sub) sub.textContent = partes.join(" · ");
    modal.style.display = "flex";
    if (kind === "terceiros") {
      this._atualizarBtnGerarTerceiro();
      setTimeout(() => document.getElementById("ter-nome")?.focus(), 50);
    } else if (kind === "aditamento" && typeof this._adiAoAbrir === "function") {
      this._adiAoAbrir();
    } else if (kind === "vencimento") {
      ["ven-dia", "ven-data-original", "ven-btn-gerar"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.disabled = true;
      });
      const gen = document.getElementById("ven-btn-gerar");
      if (gen) { gen.style.opacity = "0.55"; gen.style.cursor = "not-allowed"; }
    }
    if (window.lucide) lucide.createIcons();
    this.preencherEBuscarDocSimples(kind, dados);
  },

  fecharDocModal(kind) {
    const modal = document.getElementById(this._docCfg(kind).p + "-modal");
    if (modal) modal.style.display = "none";
    this.limparDocSimples(kind);
  },

  /** Quitado ou distratado não altera vencimento; o status da Gestão vale primeiro, depois o do Sienge. */
  _motivoBloqueioVencimento(ctx) {
    const g = String(RelacionamentoState.vencimentoStatusGestao || "").toLowerCase();
    if (/distrat|cancel/.test(g)) return "contrato distratado/cancelado";
    if (/quitad/.test(g)) return "contrato quitado";
    const s = String((ctx && ctx.sale && ctx.sale.status) || "").toLowerCase();
    if (/distrat|cancel/.test(s)) return "contrato distratado/cancelado";
    if (/quit/.test(s) || (ctx && ctx.bill && ctx.bill.payOffDate)) return "contrato quitado";
    return "";
  },

  _lockTerceiroDocs(lock) {
    ["ter-rg", "ter-cpf", "ter-fone"].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.readOnly = !!lock;
      el.style.background = lock ? "#f1f5f9" : "";
      el.style.cursor = lock ? "not-allowed" : "";
    });
  },

  _limparCamposTerceiro() {
    RelacionamentoState.terceiroClienteId = null;
    RelacionamentoState.terceiroClienteName = null;
    ["ter-rg", "ter-cpf", "ter-fone"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = "";
    });
    this._lockTerceiroDocs(false);
    this._atualizarBtnGerarTerceiro();
  },

  _aplicarDadosTerceiro(c) {
    if (!c) return;
    const rgEl = document.getElementById("ter-rg");
    const cpfEl = document.getElementById("ter-cpf");
    const foneEl = document.getElementById("ter-fone");
    const rg = (typeof window.pickCustomerRg === "function")
      ? window.pickCustomerRg(c)
      : (c.rg || c.numberIdentityCard || c.identityCard || "");
    if (rgEl) rgEl.value = rg || "";
    const doc = c.cpfCnpj || c.cpf || c.cnpj || "";
    if (cpfEl) {
      cpfEl.value = doc;
      this.maskDocCpf(cpfEl);
    }
    if (foneEl) foneEl.value = this._foneFromCustomer(c);
    this._atualizarBtnGerarTerceiro();
  },

  onTerceiroNomeInput(el) {
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    el.value = String(el.value || "").toUpperCase();
    try { el.setSelectionRange(start, end); } catch (e) {}
    const selectedId = RelacionamentoState.terceiroClienteId;
    const selectedName = RelacionamentoState.terceiroClienteName || "";
    const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
    if (!String(el.value || "").trim()) {
      this._limparCamposTerceiro();
      this.sugerirTerceiroNome("");
      this._atualizarBtnGerarTerceiro();
      return;
    }
    if (selectedId && norm(el.value) !== norm(selectedName)) {
      RelacionamentoState.terceiroClienteId = null;
      RelacionamentoState.terceiroClienteName = null;
      this._lockTerceiroDocs(false);
    }
    this.sugerirTerceiroNome(el.value);
    this._atualizarBtnGerarTerceiro();
  },

  sugerirTerceiroNome(query) {
    const dd = document.getElementById("ter-terceiro-dropdown");
    if (!dd) return;
    const normalizeStr = (str) => str ? String(str).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "") : "";
    const qNorm = normalizeStr(query);
    if (!qNorm || !window.GlobalCustomerCache || !window.GlobalCustomerCache.data) {
      dd.style.display = "none";
      dd.innerHTML = "";
      return;
    }
    const terms = qNorm.split(" ").filter((t) => t);
    const matches = window.GlobalCustomerCache.data.filter((c) => {
      const cName = normalizeStr(c.name);
      return terms.every((term) => cName.includes(term));
    }).slice(0, 12);
    if (!matches.length) {
      dd.style.display = "none";
      return;
    }
    dd.innerHTML = "";
    matches.forEach((c) => {
      const item = document.createElement("div");
      item.style.cssText = "padding:8px 12px;cursor:pointer;font-size:0.85rem;border-bottom:1px solid #f3f4f6;";
      const doc = this._docFmtCpfCnpj(c.cpf || c.cnpj || c.cpfCnpj || "") || "";
      item.textContent = (c.id ? c.id + " - " : "") + (c.name || "") + (doc ? " - " + doc : "");
      item.onmouseover = () => { item.style.background = "#f0fdf4"; };
      item.onmouseout = () => { item.style.background = "#fff"; };
      item.onmousedown = (ev) => {
        ev.preventDefault();
        dd.style.display = "none";
        this.selecionarTerceiroCliente(c);
      };
      dd.appendChild(item);
    });
    dd.style.display = "block";
    dd.style.top = "calc(100% + 4px)";
    dd.style.left = "0";
    dd.style.zIndex = "80";
  },

  async selecionarTerceiroCliente(c) {
    if (!c) return;
    RelacionamentoState.terceiroClienteId = c.id;
    RelacionamentoState.terceiroClienteName = c.name || "";
    const nomeEl = document.getElementById("ter-nome");
    if (nomeEl) nomeEl.value = String(c.name || "").toUpperCase();
    this._aplicarDadosTerceiro(c);
    this._lockTerceiroDocs(true);
    this._atualizarBtnGerarTerceiro();
    if (c.id && window.SiengeApiService && typeof SiengeApiService.getCustomer === "function") {
      try {
        let full = await SiengeApiService.getCustomer(c.id);
        if (typeof window.enrichCustomerForLegalDocs === "function") {
          full = await window.enrichCustomerForLegalDocs(full);
        }
        if (String(RelacionamentoState.terceiroClienteId) === String(c.id)) {
          this._aplicarDadosTerceiro(full || c);
          this._lockTerceiroDocs(true);
          this._atualizarBtnGerarTerceiro();
        }
      } catch (e) {
        console.warn("[Relacionamento] não foi possível carregar o cadastro do terceiro", e);
      }
    }
  },

  abrirExtratoDoc(kind) {
    const ctx = RelacionamentoState[kind];
    if (!ctx || !ctx.sale) {
      alert("Busque o contrato antes de abrir o extrato.");
      return;
    }
    const btn = this._docEl(kind, "-btn-extrato");
    if (!btn || typeof window.visualizarExtratoDireto !== "function") {
      alert("Não foi possível abrir o extrato.");
      return;
    }
    btn.dataset.customerId = ctx.sale.customerId || (ctx.customer && ctx.customer.id) || "";
    btn.dataset.title = ctx.sale.receivableBillId || (ctx.bill && ctx.bill.id) || "";
    btn.dataset.name = (ctx.customer && ctx.customer.name) || "";
    btn.dataset.unit = this._formatUnidadeDoc(ctx);
    btn.dataset.cc = ctx.sale.enterpriseId || "";
    window.visualizarExtratoDireto(btn);
  },

  async _avaliarContratoQuitado(sale, bill) {
    const status = String((sale && sale.status) || "").toLowerCase();
    if (/distrat|cancel/.test(status)) return { quitado: false, motivo: "Contrato distratado/cancelado" };
    if (status === "quitado") return { quitado: true, motivo: "Status do contrato: Quitado" };
    if (bill && bill.payOffDate) return { quitado: true, motivo: "Título com data de quitação" };
    const bals = [
      sale && sale.outstandingBalance,
      bill && bill.outstandingBalance,
      bill && bill.balance,
      bill && bill.currentBalance
    ].filter((v) => v !== undefined && v !== null && v !== "");
    if (bals.length && bals.every((v) => Number(v) <= 0.009)) {
      return { quitado: true, motivo: "Saldo do contrato zerado" };
    }
    const perc = Number(sale && sale.percPaid);
    if (Number.isFinite(perc) && perc >= 0.999) return { quitado: true, motivo: "Contrato 100% pago" };
    const billId = (sale && sale.receivableBillId) || (bill && (bill.id || bill.receivableBillId));
    // Mesma fonte da Gestão: a lista de títulos do cliente traz a data de quitação (payOffDate),
    // que o detalhe do título nem sempre traz.
    const customerId = (sale && sale.customerId) || (bill && bill.customerId);
    if (billId && customerId && window.SiengeApiService && SiengeApiService.getReceivableBills) {
      try {
        const res = await SiengeApiService.getReceivableBills(customerId);
        const list = (res && (res.results || res)) || [];
        const arr = Array.isArray(list) ? list : [];
        const docNum = (b) => String(b.documentNumber || "").toUpperCase().replace(/^(CTCV|CT|CV)\s*/, "").trim();
        const contrato = String((sale && (sale.contractNumber || sale.number || sale.id)) || "").trim();
        const hit = arr.find((b) => String(b.receivableBillId || b.id) === String(billId))
          || (contrato ? arr.find((b) => docNum(b) === contrato) : null);
        if (hit && hit.payOffDate) return { quitado: true, motivo: "Título com data de quitação no Sienge" };
      } catch (e) {}
    }
    if (billId && window.SiengeApiService && SiengeApiService.getBillInstallments) {
      try {
        const inst = await SiengeApiService.getBillInstallments(billId);
        const list = Array.isArray(inst) ? inst : [];
        if (list.length) {
          const open = list.filter((p) => !this._installmentSettled(p));
          if (!open.length) return { quitado: true, motivo: "Todas as parcelas baixadas" };
          return { quitado: false, motivo: open.length + " parcela(s) em aberto" };
        }
      } catch (e) {}
    }
    return { quitado: false, motivo: "Não foi possível confirmar a quitação no Sienge" };
  },

  renderBuscaCliente(contextId) {
    return `
      <div class="card" style="margin-bottom: 20px;">
        <div class="card-header">
          <h3 style="margin: 0; color: var(--color-primary);"><i data-lucide="search"></i> Buscar Cliente ou Contrato</h3>
        </div>
        <div class="card-body">
          <div style="display: flex; gap: 15px;">
            <div style="flex: 1;">
              <label style="font-weight: 500; font-size: 0.9rem; color: var(--color-text-muted);">CPF/CNPJ, Nome ou Contrato</label>
              <input type="text" id="relacionamento-busca-${contextId}" class="form-control" placeholder="Digite para buscar..." onkeydown="if(event.key === 'Enter') RelacionamentoApp.buscarCliente('${contextId}')">
            </div>
            <div style="align-self: flex-end;">
              <button class="btn btn-primary" onclick="RelacionamentoApp.buscarCliente('${contextId}')"><i data-lucide="search" style="width:16px;"></i> Buscar</button>
            </div>
          </div>
          <div id="relacionamento-resultado-${contextId}" style="margin-top: 20px;"></div>
        </div>
      </div>
    `;
  },

  async buscarCliente(contextId) {
    const term = document.getElementById(`relacionamento-busca-${contextId}`).value;
    if (!term) return;
    
    const resEl = document.getElementById(`relacionamento-resultado-${contextId}`);
    resEl.innerHTML = `<div style="padding: 20px; text-align: center; color: var(--color-text-muted);"><i data-lucide="loader" class="lucide-spin" style="width:24px; height:24px; margin-bottom: 10px;"></i><br>Buscando <strong>${term}</strong> no Sienge...</div>`;
    lucide.createIcons();

    // Simulação de busca
    setTimeout(() => {
      resEl.innerHTML = `
        <div style="padding: 15px; border: 1px solid var(--color-border); border-radius: 6px; background: #fafafa;">
          <h4 style="margin: 0 0 10px 0; color: var(--color-text-dark);">JOÃO DA SILVA SA</h4>
          <div style="display: flex; gap: 20px; margin-bottom: 15px; font-size: 0.9rem;">
            <div><i data-lucide="file-text" style="width:14px;"></i> Contrato: <strong>159458</strong></div>
            <div><i data-lucide="check-circle" style="width:14px; color: var(--color-success);"></i> Status: <strong style="color: var(--color-success);">ATIVO</strong></div>
            <div><i data-lucide="alert-circle" style="width:14px; color: var(--color-danger);"></i> Inadimplência: <strong>Não</strong></div>
          </div>
          <button class="btn btn-outline" style="border-color: var(--color-primary); color: var(--color-primary);" onclick="RelacionamentoApp.selecionarContrato('${contextId}', '159458')">Selecionar Contrato</button>
        </div>
      `;
      lucide.createIcons();
    }, 1000);
  },

  selecionarContrato(contextId, contratoId) {
    const rootForm = document.getElementById(`relacionamento-form-${contextId}`);
    if (rootForm) {
      rootForm.style.display = 'block';
      rootForm.scrollIntoView({ behavior: 'smooth' });
    }
  },

  renderCessao() {
    const root = document.getElementById('relacionamento-cessao-root');
    if (!root) return;
    root.innerHTML = `
      <div class="search-filter-panel" style="margin-bottom: 20px;">
        <h2><i data-lucide="file-text" style="color: var(--color-primary);"></i> Cessão de Direitos</h2>
        <p style="color: var(--color-text-muted); font-size: 0.95rem;">Transfira a titularidade do contrato para um novo cliente (Cessionário).</p>
      </div>
      ${this.renderBuscaCliente('cessao')}
      
      <div id="relacionamento-form-cessao" class="card" style="display: none; border-top: 4px solid var(--color-primary);">
        <div class="card-header">
          <h3 style="margin: 0;"><i data-lucide="user-plus"></i> Dados do Cessionário (Novo Titular)</h3>
        </div>
        <div class="card-body">
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px;">
            <div>
              <label style="font-weight:500;">Nome Completo</label>
              <input type="text" class="form-control" placeholder="Nome do novo titular">
            </div>
            <div>
              <label style="font-weight:500;">CPF/CNPJ</label>
              <input type="text" class="form-control" placeholder="000.000.000-00">
            </div>
            <div style="grid-column: span 2;">
              <label style="font-weight:500;">Motivo da Cessão</label>
              <textarea class="form-control" rows="3" placeholder="Descreva o motivo..."></textarea>
            </div>
          </div>
        </div>
        <div class="card-footer" style="display: flex; justify-content: flex-end; padding: 20px;">
          <button class="btn btn-primary" onclick="alert('Cessão validada e registrada com sucesso!')"><i data-lucide="check"></i> Validar e Registrar Cessão</button>
        </div>
      </div>
    `;
    lucide.createIcons();
  },

  renderAditamento() {
    const root = document.getElementById('relacionamento-aditamento-root');
    if (!root) return;
    root.innerHTML = `
      <div class="search-filter-panel" style="margin-bottom: 20px;">
        <h2><i data-lucide="file-plus" style="color: var(--color-primary);"></i> Aditamento Contratual</h2>
        <p style="color: var(--color-text-muted); font-size: 0.95rem;">Altere cláusulas, prazos ou valores do contrato atual.</p>
      </div>
      ${this.renderBuscaCliente('aditamento')}
      
      <div id="relacionamento-form-aditamento" class="card" style="display: none; border-top: 4px solid var(--color-primary);">
        <div class="card-body" style="text-align: center; padding: 40px;">
          <i data-lucide="file-edit" style="width:48px; height:48px; color: var(--color-primary); margin-bottom: 15px;"></i>
          <h3>Formulário de Aditamento</h3>
          <p class="text-muted">O contrato selecionado está habilitado para aditamento.</p>
        </div>
      </div>
    `;
    lucide.createIcons();
  },

  renderPermuta() {
    const root = document.getElementById('relacionamento-permuta-root');
    if (!root) return;
    root.innerHTML = `
      <div class="search-filter-panel" style="margin-bottom: 20px;">
        <h2><i data-lucide="refresh-ccw" style="color: var(--color-primary);"></i> Permuta</h2>
        <p style="color: var(--color-text-muted); font-size: 0.95rem;">Troca de unidade do cliente.</p>
      </div>
      ${this.renderBuscaCliente('permuta')}
      
      <div id="relacionamento-form-permuta" class="card" style="display: none; border-top: 4px solid var(--color-primary);">
        <div class="card-body" style="text-align: center; padding: 40px;">
          <i data-lucide="home" style="width:48px; height:48px; color: var(--color-primary); margin-bottom: 15px;"></i>
          <h3>Selecionar Nova Unidade</h3>
          <p class="text-muted">Aguardando seleção da unidade de destino.</p>
        </div>
      </div>
    `;
    lucide.createIcons();
  },

  renderTermos() {
    const root = document.getElementById('relacionamento-termos-root');
    if (!root) return;
    root.innerHTML = `
      <div class="search-filter-panel" style="margin-bottom: 20px;">
        <h2><i data-lucide="file-signature" style="color: var(--color-primary);"></i> Emissão de Termos</h2>
        <p style="color: var(--color-text-muted); font-size: 0.95rem;">Gere os termos em PDF e envie ao Sienge.</p>
      </div>
      ${this.renderBuscaCliente('termos')}
    `;
    lucide.createIcons();
  },

  renderHistorico() {
    const root = document.getElementById('relacionamento-historico-root');
    if (!root) return;
    root.innerHTML = `
      <div class="search-filter-panel" style="margin-bottom: 20px;">
        <h2><i data-lucide="history" style="color: var(--color-primary);"></i> Histórico de Interações</h2>
        <p style="color: var(--color-text-muted); font-size: 0.95rem;">Veja todo o relacionamento com o cliente.</p>
      </div>
      ${this.renderBuscaCliente('historico')}
    `;
    lucide.createIcons();
  },

  _siengeProxyBase() {
    return "/api/sienge-proxy";
  },

  _siengeBusy(err) {
    if (!err) return false;
    const st = Number(err.status);
    if (st === 429 || st === 421) return true;
    return /429|421|Too Many Requests|temporariamente ocupada/i.test(String(err.message || ""));
  },

  _docSaleFromBill(bill, titulo, customerId) {
    if (!bill) return null;
    const t = String(titulo || bill.id || bill.receivableBillId || "").replace(/\D/g, "") || String(bill.id || "");
    const emp = bill.enterpriseCode || bill.enterpriseId || bill.costCenterId || "0";
    const unitName = String(bill.unityName || bill.unitName || bill.units || "ND").replace(/\s+/g, "");
    return {
      id: bill.salesContractId || bill.contractId || bill.documentNumber || bill.id,
      customerId: customerId || bill.customerId,
      customerName: bill.clientName || bill.customerName,
      receivableBillId: bill.id || bill.receivableBillId || t,
      enterpriseId: emp,
      unitId: bill.unitId || ("U-" + emp + "-" + unitName),
      unitName: bill.unityName || bill.unitName || bill.units,
      saleDate: bill.issueDate || bill.emissionDate || bill.contractDate,
      contractDate: bill.contractDate || bill.issueDate || bill.emissionDate,
      contractNumber: bill.documentNumber || bill.contractNumber,
      documentNumber: bill.documentNumber,
      contractValue: bill.receivableBillValue || bill.value || bill.contractValue,
      status: bill.status || "Ativo",
      customers: bill.customers || []
    };
  },

  _docFindLocalSale(titulo) {
    const t = String(titulo || "").replace(/\D/g, "");
    if (!t) return null;
    const sales = (typeof AppState !== "undefined" && AppState.sales) || [];
    const sale = sales.find((s) => String(s.receivableBillId) === t || String(s.id) === t);
    if (sale && sale.customerId) return sale;
    if (typeof window.relFindTituloLocal === "function") {
      const bill = window.relFindTituloLocal(t);
      if (bill && bill.customerId) return this._docSaleFromBill(bill, t, bill.customerId);
    }
    const bills = (typeof AppState !== "undefined" && AppState.defaultersBills) || [];
    const bill = bills.find((b) => String(b.id) === t || String(b.saleId) === t);
    if (bill && bill.customerId) return this._docSaleFromBill(bill, t, bill.customerId);
    return null;
  },

  async _siengeGet(path) {
    const p = path.startsWith("/") ? path : "/" + path;
    const fetchFn = (typeof window.siengeFetchWithRetry === "function")
      ? window.siengeFetchWithRetry
      : ((typeof siengeFetchWithRetry === "function") ? siengeFetchWithRetry : null);
    if (fetchFn) return fetchFn(p);
    let lastStatus = 0;
    for (let attempt = 0; attempt < 5; attempt++) {
      const res = await fetch(this._siengeProxyBase() + p, {
        headers: {
          Authorization: window.getBasicAuthHeader ? getBasicAuthHeader() : "",
          Accept: "application/json"
        }
      });
      if (res.ok) return res.json();
      lastStatus = res.status;
      if (res.status === 429 || res.status === 421 || res.status >= 500) {
        await new Promise((r) => setTimeout(r, Math.min(4000 * Math.pow(2, attempt), 20000)));
        continue;
      }
      const err = new Error("Falha na consulta Sienge (HTTP " + res.status + ").");
      err.status = res.status;
      throw err;
    }
    const busy = new Error("A Sienge está temporariamente ocupada (HTTP " + lastStatus + "). Aguarde alguns segundos e tente de novo.");
    busy.status = lastStatus;
    throw busy;
  },

  _escSetResultsHtml(html, carregando) {
    const el = document.getElementById("esc-search-results");
    if (el) el.innerHTML = carregando ? this._docLoadingHtml(carregando) : html;
    const st = document.getElementById("esc-modal-status");
    if (st) st.innerHTML = carregando ? this._escScanHtml(carregando) : html;
    if (window.lucide) lucide.createIcons();
  },

  _escScanHtml(msg) {
    return `<div class="esc-scan"><span>${this._escDoc(msg || "Carregando...")}</span><div class="esc-scan-bar"><div></div></div></div>`;
  },

  abrirEscrituraModal(dados) {
    dados = dados || {};
    const modal = document.getElementById("esc-modal");
    if (!modal) return;
    if (modal.parentElement !== document.body) document.body.appendChild(modal);
    this.limparEscritura();
    const titulo = dados.titulo && String(dados.titulo) !== "—" ? String(dados.titulo).replace(/\D/g, "") || String(dados.titulo) : "";
    const contrato = dados.contrato ? String(dados.contrato).trim() : "";
    const nome = dados.nome ? String(dados.nome).trim() : "";
    const sub = document.getElementById("esc-modal-sub");
    if (sub) {
      sub.textContent = [nome, titulo ? "Título " + titulo : "", contrato ? "Contrato " + contrato : "", dados.unidade ? String(dados.unidade).trim() : ""]
        .filter(Boolean).join(" · ");
    }
    this.fillCartorioSelect("");
    this.atualizarCartoriosDaNuvem();
    modal.style.display = "flex";
    this._travarFiltrosDocOrigem("escritura", { titulo, contrato, nome });
    if (dados.customerId) {
      window.SelectedDynamicCustomerId = dados.customerId;
      window.SelectedDynamicCustomerName = nome || window.SelectedDynamicCustomerName;
    }
    if (window.lucide) lucide.createIcons();
    if (titulo || contrato || nome || dados.customerId) this.buscarEscritura();
  },

  fecharEscrituraModal() {
    const modal = document.getElementById("esc-modal");
    if (modal) modal.style.display = "none";
    this.limparEscritura();
  },

  _escAtualizarBtnGerar() {
    const btn = document.getElementById("esc-btn-gerar");
    if (!btn) return;
    const ctx = RelacionamentoState.escritura;
    const cartorio = (document.getElementById("esc-cartorio")?.value || "").trim();
    const ok = !!(ctx && ctx.quitado && !ctx.contasPendente && cartorio && !this._escrituraBusy);
    const del = document.getElementById("esc-btn-del-cartorio");
    if (del) del.disabled = !cartorio || !!this._escrituraBusy;
    btn.disabled = !ok;
    btn.style.opacity = ok || this._escrituraBusy ? "" : "0.55";
    btn.style.cursor = ok ? "" : (this._escrituraBusy ? "progress" : "not-allowed");
  },

  _escRenderModal() {
    const st = document.getElementById("esc-modal-status");
    const ctx = RelacionamentoState.escritura;
    if (!st || !ctx) return;
    const esc = (s) => this._escDoc(s);
    const caixa = (cor, fundo, borda, html) => `<div style="padding:10px 12px;border-radius:8px;border:1px solid ${borda};background:${fundo};color:${cor};font-size:0.88rem;line-height:1.45;">${html}</div>`;
    let html = "";
    if (!ctx.quitado) {
      html = caixa("#991b1b", "#fef2f2", "#fecaca", `<strong>Contrato não quitado.</strong> ${esc(ctx.quitadoMotivo || "")}. A autorização de escritura só pode ser emitida com o contrato quitado.`);
    } else if (ctx.contasPendente) {
      html = this._escScanHtml(ctx.contasEtapa || "Buscando as contas bancárias em que as parcelas foram baixadas...");
    } else if (ctx.contas && ctx.contas.grupos.length) {
      const brl = (v) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
      const itens = ctx.contas.grupos.map((g) => `
        <div class="esc-conta${g.bancoLabel ? "" : " esc-conta-pendente"}">
          <div class="esc-conta-ico"><i data-lucide="landmark" style="width:18px;height:18px;"></i></div>
          <div class="esc-conta-info">
            <div class="esc-conta-banco">${esc(g.bancoLabel || "Banco não identificado")}</div>
            <div class="esc-conta-det">${g.agencia ? "Agência " + esc(g.agencia) + " · " : ""}Conta corrente ${esc(g.conta)}</div>
          </div>
          <div class="esc-conta-ate">Recebimentos até<strong>${esc(this._dmy(g.ate))}</strong>${brl(g.valor)}</div>
        </div>`).join("");
      const avisos = (ctx.contas.avisos || []).map((a) => `<div class="esc-aviso">${esc(a)}</div>`).join("");
      html = `<div class="form-group" style="margin:0;"><label>Dados bancários dos recebimentos</label><div class="esc-contas">${itens}</div>${avisos}</div>`;
    } else {
      const motivo = ctx.contasErro || "Não encontrei no Sienge as contas em que as parcelas deste título foram baixadas.";
      html = caixa("#92400e", "#fffbeb", "#fde68a", `${esc(motivo)} A autorização sairá sem os dados bancários.`);
    }
    if (ctx.quitado) {
      const faltas = [];
      if (ctx.semMatricula) faltas.push("<strong>Matrícula não cadastrada no Sienge.</strong> Cadastre em Comercial → Gestão de Unidades → Unidades → Cadastro de Unidades → Editar → Matrícula para gerar a autorização.");
      if (ctx.semConfrontacoes) faltas.push("<strong>Localização do lote não cadastrada no Sienge.</strong> Preencha a Observação da unidade em Comercial → Gestão de Unidades → Unidades → Cadastro de Unidades → Editar. Sem ela, a localização sairá com quadra, lote, loteamento e área.");
      if (faltas.length) html += `<div style="margin-top:12px;">${caixa("#92400e", "#fffbeb", "#fde68a", faltas.join("<br>"))}</div>`;
    }
    st.innerHTML = html;
    this._escAtualizarBtnGerar();
    if (window.lucide) lucide.createIcons();
  },

  _dmy(iso) {
    const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? m[3] + "/" + m[2] + "/" + m[1] : String(iso || "");
  },

  /** Baixas em massa da implantação (até 31/12/2016) foram para contas AJUSTE; esta é a conta real. */
  _ajusteContaRecebimento(conta, ccId) {
    const raw = String(conta || "").trim();
    const c = raw.toUpperCase().replace(/\s+/g, "");
    const cc = Number(ccId) || 0;
    if (c === "AJUSTE02") return "1300015686";
    if (c === "AJUSTE01") {
      if (cc >= 13300) return "13001669-4";
      if (cc >= 12900) return "13001668-7";
      if (cc >= 10400) return "13001592-3";
    }
    return raw;
  },

  _contaDoRecebimento(rec) {
    const txt = (v) => (v == null || typeof v === "object") ? "" : String(v).trim();
    const de = (o) => {
      if (!o || typeof o !== "object") return "";
      const acc = o.account && typeof o.account === "object" ? o.account : null;
      const ck = o.checkingAccount && typeof o.checkingAccount === "object" ? o.checkingAccount : null;
      return txt(o.accountNumber) || txt(o.checkingAccountNumber) || txt(o.bankAccountNumber)
        || txt(o.checkingAccount) || txt(o.bankAccount) || txt(o.account)
        || (acc ? txt(acc.accountNumber) || txt(acc.number) : "")
        || (ck ? txt(ck.accountNumber) || txt(ck.number) : "");
    };
    if (!rec || typeof rec !== "object") return "";
    const direto = de(rec);
    if (direto) return direto;
    const movs = [].concat(rec.bankMovements || rec.bankMovement || []);
    for (const m of movs) {
      const v = de(m);
      if (v) return v;
    }
    return "";
  },

  _dataDoRecebimento(rec) {
    const v = String((rec && (rec.paymentDate || rec.receiptDate || rec.date || rec.calculationDate)) || "");
    const iso = v.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
    const m = v.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    return m ? m[3] + "-" + m[2] + "-" + m[1] : "";
  },

  _valorDoRecebimento(rec) {
    const n = (v) => (v == null || v === "" || isNaN(Number(v))) ? null : Number(v);
    const liq = n(rec.netAmount) != null ? n(rec.netAmount) : n(rec.netReceiptValue);
    if (liq != null && liq !== 0) return liq;
    const bruto = n(rec.grossAmount) != null ? n(rec.grossAmount) : (n(rec.receiptValue) != null ? n(rec.receiptValue) : n(rec.value));
    if (bruto == null) return 0;
    return bruto + (n(rec.additionalValue) || 0) - (n(rec.discountValue) || 0);
  },

  _recebimentoIgnorado(rec) {
    if (!rec) return true;
    if (typeof window.isWriteOffReceipt === "function" && window.isWriteOffReceipt(rec)) return true;
    const tipo = String(rec.operationTypeName || rec.operationName || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
    return /DISTRAT|CANCEL|SUBSTITUI|ESTORN/.test(tipo);
  },

  async _empresaDoCentroCusto(ccId) {
    let list = (typeof AppState !== "undefined" && Array.isArray(AppState.cachedCostCenters)) ? AppState.cachedCostCenters : [];
    if (!list.length && window.SiengeApiService && typeof SiengeApiService.getCostCenters === "function") {
      try { list = await SiengeApiService.getCostCenters(); } catch (e) { list = []; }
    }
    const cc = (Array.isArray(list) ? list : []).find((c) => String(c.id) === String(ccId));
    return cc ? String(cc.idCompany || cc.companyId || "") : "";
  },

  async _bulkIncomeRange(buildPath, start, end) {
    try {
      const payload = await window.siengeFetchWithRetry(buildPath(start, end), 2);
      return (payload && payload.data) || (Array.isArray(payload) ? payload : []);
    } catch (err) {
      if (Number(err && err.status) !== 507 || start >= end) throw err;
      const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
      const s = new Date(start + "T12:00:00");
      const e = new Date(end + "T12:00:00");
      const mid = iso(new Date(s.getTime() + Math.floor((e - s) / 2)));
      const nextDate = new Date(mid + "T12:00:00");
      nextDate.setDate(nextDate.getDate() + 1);
      const next = iso(nextDate);
      if (mid < start || mid >= end || next > end) throw err;
      const left = await this._bulkIncomeRange(buildPath, start, mid);
      const right = await this._bulkIncomeRange(buildPath, next, end);
      return left.concat(right);
    }
  },

  async _contasCorrentesEmpresa(companyId) {
    const cid = String(companyId || "");
    this._contasCorrentesCache = this._contasCorrentesCache || {};
    if (!cid) return [];
    if (this._contasCorrentesCache[cid]) return this._contasCorrentesCache[cid];
    let list = [];
    try {
      const res = await SiengeApiService.getCheckingAccounts(cid, { allStatuses: true });
      list = (res && res.results) || [];
    } catch (e) {
      list = [];
    }
    this._contasCorrentesCache[cid] = list;
    return list;
  },

  _bancoDaConta(a) {
    const txt = (v) => (v == null || typeof v === "object") ? "" : String(v).trim();
    const bank = a && a.bank && typeof a.bank === "object" ? a.bank : {};
    const agency = a && a.agency && typeof a.agency === "object" ? a.agency : {};
    let codigo = txt(a.bankCode) || txt(a.bankNumber) || txt(a.bankId) || txt(bank.code) || txt(bank.number) || txt(bank.id) || txt(a.bank);
    let nome = txt(a.bankName) || txt(bank.name) || txt(bank.description);
    let agencia = txt(a.agencyNumber) || txt(a.agencyCode) || txt(a.bankAgency) || txt(a.bankBranch) || txt(a.branchNumber) || txt(a.agency) || txt(agency.number) || txt(agency.code);
    const NOMES = { "001": "Banco do Brasil", "033": "Banco Santander", "104": "Caixa Econômica Federal", "237": "Banco Bradesco", "341": "Banco Itaú Unibanco", "356": "Banco Real", "399": "HSBC", "422": "Banco Safra", "748": "Sicredi", "756": "Sicoob", "077": "Banco Inter" };
    if (!codigo) {
      const n = (txt(a.accountName) + " " + txt(a.name) + " " + nome).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
      if (/SANTANDER/.test(n)) codigo = "033";
      else if (/ITAU/.test(n)) codigo = "341";
      else if (/BRADESCO/.test(n)) codigo = "237";
      else if (/CAIXA|\bCEF\b/.test(n)) codigo = "104";
      else if (/SICREDI/.test(n)) codigo = "748";
      else if (/SICOOB/.test(n)) codigo = "756";
      else if (/BANCO DO BRASIL|\bBB\b/.test(n)) codigo = "001";
    }
    if (/^\d+$/.test(codigo)) codigo = codigo.padStart(3, "0");
    if (!nome && NOMES[codigo]) nome = NOMES[codigo];
    if (/^\d+$/.test(agencia)) agencia = String(Number(agencia)).padStart(4, "0");
    const bancoLabel = codigo && nome ? codigo + " - " + nome : (nome || (codigo ? "banco " + codigo : ""));
    return { bancoLabel, agencia };
  },

  /** Cadastro de contas da Moura Leite, inclusive as antigas que o Sienge já não devolve: [conta, empresa, banco, agência]. */
  CONTAS_BANCARIAS: [
    ["0000000001", "1", "104", "4206"], ["13001592-3", "1", "033", "0473"], ["24076-7", "1", "422", "0097"],
    ["13001668-7", "1", "033", "0473"], ["0130016601", "3", "033", "0473"], ["0000022196", "3", "104", "4137"],
    ["13008727-6", "1", "033", "0039"], ["0019797-1", "4", "237", "3316"], ["FI-RF-SIMP", "1", "104", "0292"],
    ["0000000013", "13", "341", "0223"], ["1-6", "1", "341", "0223"], ["13009617-1", "13", "033", "0039"],
    ["13008728-3", "1", "033", "0039"], ["0000000002", "2", "104", "4206"], ["13009603-0", "12", "033", "0039"],
    ["13009458-8", "6", "033", "0039"], ["13003816-7", "6", "033", "3422"], ["13009288-5", "3", "033", "0039"],
    ["13008729-0", "1", "033", "0039"], ["13001669-4", "1", "033", "0473"], ["13009287-8", "2", "033", "0039"],
    ["1300015686", "2", "033", "0473"], ["99397-3", "6", "341", "0223"], ["99469-0", "1", "341", "0223"],
    ["99466-6", "1", "341", "0223"], ["99534-1", "3", "341", "0223"], ["99363-5", "2", "341", "0223"],
    ["099248-8", "4", "341", "0223"], ["99248-8", "1", "341", "0223"], ["99391-6", "1", "341", "0223"],
    ["99382-5", "6", "341", "0223"], ["99370-0", "13", "341", "0223"], ["99464-1", "1", "341", "0223"],
    ["99367-6", "12", "341", "0223"], ["98746-2", "1", "341", "0223"]
  ],

  _contaCadastrada(conta, empresa) {
    const chave = (s) => String(s || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
    const alvo = chave(conta);
    if (!alvo) return null;
    const emp = String(Number(empresa) || "");
    const lista = this.CONTAS_BANCARIAS.filter((c) => chave(c[0]) === alvo);
    const semZeros = lista.length ? lista : this.CONTAS_BANCARIAS.filter((c) => chave(c[0]).replace(/^0+/, "") === alvo.replace(/^0+/, ""));
    const hit = semZeros.find((c) => c[1] === emp) || semZeros[0];
    if (!hit) return null;
    const info = this._bancoDaConta({ bankCode: hit[2], agencyNumber: hit[3] });
    return { conta: hit[0], bancoLabel: info.bancoLabel, agencia: info.agencia };
  },

  /** Agrupa as baixas do título por conta corrente (já corrigindo as contas AJUSTE) e monta o texto de DADOS_BANCARIOS. */
  async _contasRecebimento(ctx, onStep) {
    const sale = ctx.sale || {};
    const bill = ctx.bill || {};
    const billId = String(sale.receivableBillId || bill.id || bill.receivableBillId || "");
    if (!billId) throw new Error("Título não identificado.");
    const ccId = String(sale.enterpriseId || sale.costCenterId || bill.costCenterId || bill.enterpriseCode || String(sale.unitId || "").split("-")[1] || "").trim();
    let companyId = String(bill.companyId || sale.companyId || "").trim();
    if (!companyId && ccId) companyId = await this._empresaDoCentroCusto(ccId);

    const coletar = (lista, recs, instId) => {
      (recs || []).forEach((rec) => {
        if (this._recebimentoIgnorado(rec)) return;
        const data = this._dataDoRecebimento(rec);
        if (!data) return;
        lista.push({
          data,
          conta: this._contaDoRecebimento(rec),
          valor: this._valorDoRecebimento(rec),
          empresa: String(rec.accountCompanyId || "") || companyId,
          inst: String(instId || rec.installmentId || rec.installmentNumber || "")
        });
      });
    };

    const doExtrato = [];
    const customerId = sale.customerId || bill.customerId;
    if (customerId && window.SiengeApiService && typeof SiengeApiService.getCustomerFinancialStatements === "function") {
      if (onStep) onStep("Lendo as parcelas pagas do título...");
      try {
        const res = await SiengeApiService.getCustomerFinancialStatements(customerId);
        const bills = (res && res.results) ? res.results.flatMap((it) => it.billsReceivable || it.bills || []) : [];
        const db = bills.find((b) => String(b.billReceivableId) === billId || String(b.receivableBillId) === billId || String(b.id) === billId);
        ((db && db.installments) || []).forEach((inst) => coletar(doExtrato, inst.receipts, inst.installmentId || inst.installmentNumber));
      } catch (e) {
        console.warn("[Escritura] extrato do cliente indisponível", e);
      }
    }

    let usados = doExtrato.length && doExtrato.every((r) => r.conta) ? doExtrato : null;
    if (!usados) {
      if (!companyId) throw new Error("Não foi possível identificar a empresa do título para buscar as baixas.");
      const hoje = new Date();
      const hojeIso = hoje.getFullYear() + "-" + String(hoje.getMonth() + 1).padStart(2, "0") + "-" + String(hoje.getDate()).padStart(2, "0");
      const datas = doExtrato.map((r) => r.data).sort();
      const inicioVenda = this._dataDoRecebimento({ date: sale.saleDate || sale.contractDate || bill.issueDate });
      const inicio = datas[0] || inicioVenda || "2008-01-01";
      const fim = datas.length ? datas[datas.length - 1] : hojeIso;
      const anoIni = Number(inicio.slice(0, 4));
      const anoFim = Number(fim.slice(0, 4));
      const doBulk = [];
      const vistos = new Set();
      let variante = 0;
      const caminho = (ini, fimR) => {
        let p = `/bulk-data/v1/income?startDate=${ini}&endDate=${fimR}&selectionType=P&companyId=${encodeURIComponent(companyId)}`;
        if (variante === 0 && ccId) p += `&costCentersId=${encodeURIComponent(ccId)}`;
        if (variante <= 1) p += "&withBankMovements=true";
        return p;
      };
      for (let ano = anoIni; ano <= anoFim; ano++) {
        const ini = ano === anoIni ? inicio : ano + "-01-01";
        const fimR = ano === anoFim ? fim : ano + "-12-31";
        if (onStep) onStep(`Buscando no Sienge as contas das baixas de ${ano}...`);
        let rows = null;
        while (rows === null) {
          try {
            rows = await this._bulkIncomeRange(caminho, ini, fimR);
          } catch (err) {
            const st = Number(err && err.status);
            if ((st === 400 || st === 422) && variante < 2) { variante++; continue; }
            throw err;
          }
        }
        rows.forEach((item) => {
          const bId = String(item.billId || item.billReceivableId || item.receivableBillId || "");
          if (bId !== billId) return;
          const recs = [].concat(item.receipts || []);
          (item.receiptsCategories || []).forEach((cat) => (cat.receipts || []).forEach((r) => recs.push(r)));
          const tmp = [];
          coletar(tmp, recs, item.installmentId || item.installmentNumber);
          tmp.forEach((r) => {
            const key = [r.inst, r.data, r.valor.toFixed(2), r.conta].join("|");
            if (vistos.has(key)) return;
            vistos.add(key);
            doBulk.push(r);
          });
        });
      }
      const comConta = doBulk.filter((r) => r.conta);
      if (comConta.length) usados = comConta;
      else if (doExtrato.some((r) => r.conta)) usados = doExtrato.filter((r) => r.conta);
    }
    if (!usados || !usados.length) {
      throw new Error("O Sienge não informou as contas correntes das baixas deste título.");
    }

    const porConta = {};
    usados.forEach((r) => {
      const conta = this._ajusteContaRecebimento(r.conta, ccId);
      const k = conta.replace(/[^0-9A-Z]/gi, "").toUpperCase();
      const g = porConta[k] || (porConta[k] = { conta, ate: "", valor: 0, qtd: 0, empresa: r.empresa || companyId, bancoLabel: "", agencia: "" });
      if (r.data > g.ate) g.ate = r.data;
      g.valor += Number(r.valor) || 0;
      g.qtd += 1;
    });
    const grupos = Object.values(porConta).sort((a, b) => a.ate.localeCompare(b.ate));
    if (onStep) onStep("Identificando banco e agência das contas...");
    const digitos = (s) => String(s || "").replace(/\D/g, "");
    for (const g of grupos) {
      const cad = this._contaCadastrada(g.conta, g.empresa || companyId);
      if (cad) {
        Object.assign(g, cad);
        continue;
      }
      const alvo = digitos(g.conta);
      if (!alvo) continue;
      const empresas = [g.empresa, companyId].filter((v, i, arr) => v && arr.indexOf(v) === i);
      for (const emp of empresas) {
        const lista = await this._contasCorrentesEmpresa(emp);
        const hit = lista.find((a) => digitos(a.accountNumber || a.number || a.checkingAccountNumber) === alvo);
        if (hit) {
          const info = this._bancoDaConta(hit);
          g.bancoLabel = info.bancoLabel;
          g.agencia = info.agencia;
          g.conta = String(hit.accountNumber || hit.number || g.conta).trim();
          break;
        }
      }
    }
    const avisos = [];
    const validos = grupos.filter((g) => {
      if (/^AJUSTE/i.test(g.conta)) {
        avisos.push(`Há ${g.qtd} baixa(s) na conta ${g.conta} sem conta real correspondente para o centro de custo ${ccId}; ficaram fora do texto.`);
        return false;
      }
      if (!g.bancoLabel) avisos.push(`Conta ${g.conta}: banco e agência não encontrados no Sienge.`);
      return true;
    });
    const texto = validos.map((g) => {
      const via = g.bancoLabel ? `através do ${g.bancoLabel}, ${g.agencia ? "agência " + g.agencia + ", " : ""}` : "na ";
      return `Os recebimentos até ${this._dmy(g.ate)} foram realizados ${via}conta corrente ${g.conta}.`;
    }).join(" ");
    return { grupos: validos, avisos, texto };
  },

  _embrulharPalavras(el) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach((node) => {
      const texto = node.nodeValue || "";
      if (!texto.trim()) return;
      const pai = node.parentElement;
      if (!pai || pai.closest("table") || pai.closest("span[data-doc-palavra]") || pai.closest("[data-doc-sem-justify]")) return;
      const align = String(pai.style.textAlign || "").toLowerCase();
      if (align === "center" || align === "right" || align === "left") return;
      // Pontuação colada no negrito anterior ("<strong>LTDA</strong>, inscrita"): sem o espaço da última palavra.
      if (/^[,.;:)\]]/.test(texto) && node.previousSibling && node.previousSibling.nodeType === 1) {
        const ant = node.previousSibling;
        const ult = ant.matches && ant.matches("span[data-doc-palavra]") ? ant : Array.from(ant.querySelectorAll ? ant.querySelectorAll("span[data-doc-palavra]") : []).pop();
        if (ult) ult.style.marginRight = "1px";
      }
      const frag = document.createDocumentFragment();
      texto.split(/(\n+)/).forEach((parte) => {
        if (!parte) return;
        if (/^\n+$/.test(parte)) {
          for (let i = 0; i < parte.length; i++) frag.appendChild(document.createElement("br"));
          return;
        }
        parte.split(/\s+/).filter(Boolean).forEach((w) => {
          const span = document.createElement("span");
          span.setAttribute("data-doc-palavra", "1");
          span.style.display = "inline-block";
          span.style.marginRight = "4px";
          // 07/12/2026: o text-indent do parágrafo é herdado por cada palavra (inline-block) e a deixava mais larga;
          // o PDF esticava as letras para caber ("M O U R A"). Palavra não tem recuo.
          span.style.textIndent = "0";
          span.textContent = w;
          frag.appendChild(span);
        });
      });
      pai.replaceChild(frag, node);
    });
  },

  _justificarBloco(corpo) {
    if (!corpo) return;
    this._embrulharPalavras(corpo);
    const spans = Array.from(corpo.querySelectorAll("span[data-doc-palavra]")).filter((s) => !s.closest("table"));
    if (spans.length < 2) return;
    const linhas = [];
    let atual = [];
    let topo = null;
    spans.forEach((s) => {
      const t = s.offsetTop;
      if (topo == null || Math.abs(t - topo) <= 2) {
        atual.push(s);
        if (topo == null) topo = t;
      } else {
        linhas.push({ itens: atual, topo: topo });
        atual = [s];
        topo = t;
      }
    });
    if (atual.length) linhas.push({ itens: atual, topo: topo });
    const altura = spans[0].offsetHeight || 18;
    const stl = getComputedStyle(corpo);
    const direita = corpo.getBoundingClientRect().right - (parseFloat(stl.paddingRight) || 0);
    const ajustes = [];
    linhas.forEach((ln, i) => {
      const prox = linhas[i + 1];
      const mesmoPai = prox && ln.itens[0].parentElement === prox.itens[0].parentElement;
      const continua = !prox && !!corpo.querySelector("[data-doc-continua]");
      const fim = !continua && (!prox || !mesmoPai || (prox.topo - ln.topo) > altura * 1.75);
      if (fim || ln.itens.length < 2) return;
      const borda = ln.itens[ln.itens.length - 1].getBoundingClientRect().right;
      const sobra = direita - borda;
      if (sobra < 1) return;
      ajustes.push({
        itens: ln.itens,
        extra: sobra / (ln.itens.length - 1),
        bases: ln.itens.map((el) => parseFloat(getComputedStyle(el).marginRight) || 0)
      });
    });
    ajustes.forEach((aj) => {
      aj.itens.forEach((el, idx) => {
        el.style.marginRight = idx === aj.itens.length - 1 ? "0px" : (aj.bases[idx] + aj.extra) + "px";
      });
    });
  },

  _justificarPagina(page) {
    if (!page) return;
    const corpos = page.querySelectorAll(".qui-corpo");
    if (corpos.length) {
      corpos.forEach((el) => this._justificarBloco(el));
      return;
    }
    const lista = Array.from(page.querySelectorAll("div, p")).filter((el) => String(el.style.textAlign || "").toLowerCase() === "justify");
    lista.filter((el) => !lista.some((outro) => outro !== el && outro.contains(el)))
      .forEach((el) => this._justificarBloco(el));
  },

  /* 23/12/2026: paginação dos documentos (cessão, termos do Relacionamento, aditamento, permuta, financiamento).
     - O texto quebra entre páginas como num editor: o parágrafo que não cabe é dividido entre palavras
       (no mínimo 10 palavras de cada lado), para a página não terminar com um buraco em branco.
     - Bloco de assinaturas (tabela, linha "_____" ou marcado com <!--ass-->/<!--ass1-->) não quebra por dentro.
       O 1º bloco de assinaturas (<!--ass1--> ou detectado) nunca começa página sozinho: leva junto o fim da
       cláusula anterior. A última página nunca fica só com assinaturas.
     - Se ainda sobrar página quase vazia, tenta versões mais compactas (entrelinha até 1,3; espaços das
       assinaturas a 70%, mínimo 10px; fonte 10,5pt) e fica com a que usa menos páginas ou tira o buraco. */
  _paginarDoc(topo, blocos, corpoCss, opts) {
    const montar = (primeira, itens) => `${primeira ? topo : ""}<div class="qui-corpo" style="${corpoCss}">${itens.join("\n\n")}</div>`;
    if (opts && opts.umaPagina) return [montar(true, blocos)];
    const base = this._paginarFluxo(topo, blocos, corpoCss);
    const ruim = (r) => r.buraco || r.soAssinatura;
    if (!ruim(base)) return base.paginas;
    const lh = parseFloat((String(corpoCss).match(/line-height:\s*([\d.]+)/) || [])[1]) || 1.45;
    const comLh = (css, v) => /line-height:/.test(css) ? css.replace(/line-height:\s*[\d.]+/, "line-height:" + v) : css + "line-height:" + v + ";";
    const encolherAss = (b) => this._ehAssinatura(b)
      ? String(b).replace(/((?:padding|margin)(?:-top|-bottom)?:\s*)(\d+)px(\s+\d+px)?/g, (m, pre, a, resto) => pre + (Number(a) >= 12 ? Math.max(10, Math.round(Number(a) * 0.7)) : a) + "px" + (resto || ""))
        .replace(/height:(\d+)px/g, (m, a) => "height:" + (Number(a) >= 14 ? Math.max(10, Math.round(Number(a) * 0.7)) : a) + "px")
      : b;
    const niveis = [
      { css: comLh(corpoCss, Math.max(1.3, Math.min(lh, lh - 0.08))), ass: false },
      { css: comLh(corpoCss, Math.max(1.3, Math.min(lh, lh - 0.15))), ass: true },
      { css: comLh(corpoCss, 1.3).replace(/font-size:\s*11pt/, "font-size:10.5pt"), ass: true }
    ];
    let melhor = base;
    for (const n of niveis) {
      const r = this._paginarFluxo(topo, n.ass ? blocos.map(encolherAss) : blocos, n.css);
      if (r.paginas.length < base.paginas.length || (!ruim(r) && r.paginas.length <= base.paginas.length)) return r.paginas;
      if (!r.soAssinatura && melhor.soAssinatura) melhor = r;
    }
    return melhor.paginas;
  },

  _ehAssinatura(b) {
    return /<!--ass|<table|_{5,}/i.test(String(b || ""));
  },

  /** Divide um bloco entre palavras: blocos do htmlTexto (um <span> por palavra) ou texto simples. Senão, null. */
  _pedacosBloco(b) {
    const s = String(b || "");
    if (this._ehAssinatura(s)) return null;
    const spans = s.match(/<span data-doc-palavra[^>]*>[\s\S]*?<\/span>/g);
    if (spans && spans.join("") === s.replace(/<span data-doc-continua><\/span>/g, "")) return { itens: spans, juntar: (a) => a.join("") };
    if (/[<>]/.test(s)) return null;
    const tokens = s.split(/(\s+)/);
    const palavras = [];
    for (let i = 0; i < tokens.length; i += 2) palavras.push(tokens[i] + (tokens[i + 1] || ""));
    return palavras.filter((w) => w.trim()).length >= 2 ? { itens: palavras, juntar: (a) => a.join("") } : null;
  },

  _paginarFluxo(topo, blocos, corpoCss) {
    // Faixas de assinatura encadeadas (<!--ass-->) entram coladas na anterior, sem a linha em branco entre blocos.
    const juntar = (itens) => itens.reduce((acc, b, i) => acc + (i && !/^<div[^>]*><!--ass-->/.test(String(b)) ? "\n\n" : "") + b, "");
    const montar = (primeira, itens) => `${primeira ? topo : ""}<div class="qui-corpo" style="${corpoCss}">${juntar(itens)}</div>`;
    const W = 794, H = 1123, PAD_X = 57, PAD_TOP = 38, PAD_BOTTOM = 64, LOGO = 68, MIN = 10;
    const CONT = "<span data-doc-continua></span>";
    const box = document.createElement("div");
    box.style.cssText = `position:fixed;left:-13000px;top:0;width:${W - PAD_X * 2}px;display:flow-root;color:#111;`;
    document.body.appendChild(box);
    const altura = (primeira, itens) => { box.innerHTML = montar(primeira, itens); return box.getBoundingClientRect().height; };
    const limiteDe = (primeira) => H - PAD_TOP - PAD_BOTTOM - (primeira ? LOGO : 0);
    const ehAss1 = (b) => /<!--ass1-->/.test(String(b)) || (this._ehAssinatura(b) && !/<!--ass-->/.test(String(b)));
    // Divide b para caber em "atual"; devolve [cabeça, resto] ou null.
    const dividir = (primeira, atual, b, limite) => {
      const p = this._pedacosBloco(b);
      if (!p || p.itens.length < MIN * 2) return null;
      let lo = MIN, hi = p.itens.length - MIN, ok = 0;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (altura(primeira, atual.concat(p.juntar(p.itens.slice(0, mid)) + CONT)) <= limite) { ok = mid; lo = mid + 1; } else hi = mid - 1;
      }
      return ok ? [p.juntar(p.itens.slice(0, ok)) + CONT, p.juntar(p.itens.slice(ok))] : null;
    };
    const rodar = (forcar) => {
      const paginas = [];
      let atual = [];
      const fila = blocos.slice();
      let assinou = false;
      while (fila.length) {
        const b = fila.shift();
        const primeira = paginas.length === 0;
        const limite = limiteDe(primeira);
        const ass1 = !assinou && ehAss1(b);
        if (ass1) assinou = true;
        const cabe = altura(primeira, atual.concat(b)) <= limite;
        if (cabe && !(ass1 && forcar)) { atual.push(b); continue; }
        if (!atual.length) { atual.push(b); continue; }
        if (!this._ehAssinatura(b)) {
          const d = dividir(primeira, atual, b, limite);
          if (d) { atual.push(d[0]); paginas.push(atual); atual = []; fila.unshift(d[1]); continue; }
          paginas.push(atual); atual = []; fila.unshift(b); continue;
        }
        // Assinatura que vai para a página seguinte: o 1º bloco leva junto o fim da cláusula anterior.
        let leva = [];
        if (ass1) {
          let k = atual.length - 1;
          while (k >= 0 && this._ehAssinatura(atual[k])) k--;
          if (k >= 0) {
            const ult = String(atual[k]).replace(CONT, "");
            const p = this._pedacosBloco(ult);
            if (p && p.itens.length >= MIN * 2) {
              const corte = Math.max(MIN, p.itens.length - MIN * 2); // ~2 linhas descem com as assinaturas
              atual[k] = p.juntar(p.itens.slice(0, corte)) + CONT;
              leva = [p.juntar(p.itens.slice(corte))];
            } else if (k > 0) {
              leva = atual.splice(k, 1).map((x) => String(x).replace(CONT, ""));
            }
            leva = leva.concat(atual.splice(k + 1));
          }
        }
        if (atual.length) paginas.push(atual);
        atual = leva.concat(b);
      }
      if (atual.length || !paginas.length) paginas.push(atual);
      // Mede: buraco = página (fora a última) com mais de 25% livre; soAssinatura = última página sem texto.
      let buraco = false;
      paginas.forEach((pg, i) => {
        if (i === paginas.length - 1) return;
        if (altura(i === 0, pg) < limiteDe(i === 0) * 0.75) buraco = true;
      });
      const ultima = paginas[paginas.length - 1] || [];
      const soAssinatura = ultima.length > 0 && ultima.every((b) => this._ehAssinatura(b));
      return { paginas: paginas.map((pg, i) => montar(i === 0, pg)), buraco, soAssinatura };
    };
    try {
      let r = rodar(false);
      if (r.soAssinatura && blocos.some(ehAss1)) {
        const r2 = rodar(true);
        if (!r2.soAssinatura) r = r2;
      }
      return r;
    } finally {
      box.remove();
    }
  },


  limparEscritura() {
    RelacionamentoState.escrituraSeq = (RelacionamentoState.escrituraSeq || 0) + 1;
    RelacionamentoState.escritura = null;
    RelacionamentoState.escrituraMatches = [];
    const card = document.getElementById("esc-doc-card");
    if (card) card.style.display = "none";
    this._escSetResultsHtml("");
    this._liberarFiltrosDoc("escritura");
    ["esc-filter-titulo", "esc-filter-contrato", "esc-filter-nome", "esc-cartorio", "esc-cidade-cartorio", "esc-localizacao", "esc-bancos"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = "";
    });
    this.cancelarNovoCartorio();
    const dd = document.getElementById("esc-nome-dropdown");
    if (dd) dd.style.display = "none";
    this._escAtualizarBtnGerar();
  },

  sugerirNomeEscritura(query) {
    if (RelacionamentoState.escrituraFromGestao || RelacionamentoState.escrituraFiltroLock === "gestao") return;
    window.SelectedDynamicCustomerId = null;
    window.SelectedDynamicCustomerName = null;
    const dd = document.getElementById("esc-nome-dropdown");
    if (!dd) return;
    const normalizeStr = (str) => str ? String(str).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "") : "";
    const qNorm = normalizeStr(query);
    if (!qNorm || !window.GlobalCustomerCache || !window.GlobalCustomerCache.data) {
      dd.style.display = "none";
      dd.innerHTML = "";
      return;
    }
    const terms = qNorm.split(" ").filter((t) => t);
    const matches = window.GlobalCustomerCache.data.filter((c) => {
      const cName = normalizeStr(c.name);
      return terms.every((term) => cName.includes(term));
    });
    const scoped = (typeof window.filterCustomersToAssignedPortfolio === "function"
      ? window.filterCustomersToAssignedPortfolio(matches)
      : matches).slice(0, 12);
    if (!scoped.length) {
      dd.style.display = "none";
      return;
    }
    dd.innerHTML = "";
    scoped.forEach((c) => {
      const item = document.createElement("div");
      item.style.cssText = "padding:8px 12px;cursor:pointer;font-size:0.85rem;border-bottom:1px solid #f3f4f6;";
      item.textContent = (c.id ? c.id + " - " : "") + (c.name || "");
      item.onmouseover = () => { item.style.background = "#f0fdf4"; };
      item.onmouseout = () => { item.style.background = "#fff"; };
      item.onmousedown = (ev) => {
        ev.preventDefault();
        const input = document.getElementById("esc-filter-nome");
        if (input) input.value = c.name || "";
        window.SelectedDynamicCustomerId = c.id;
        window.SelectedDynamicCustomerName = c.name;
        dd.style.display = "none";
        this._travarFiltrosDoc("escritura", "nome");
      };
      dd.appendChild(item);
    });
    dd.style.display = "block";
  },

  async buscarEscritura() {
    const titulo = (document.getElementById("esc-filter-titulo")?.value || "").replace(/\D/g, "");
    const contrato = (document.getElementById("esc-filter-contrato")?.value || "").trim();
    const nome = (document.getElementById("esc-filter-nome")?.value || "").trim();
    if (!RelacionamentoState.escrituraFiltroLock) {
      if (titulo) this._travarFiltrosDoc("escritura", "titulo");
      else if (contrato) this._travarFiltrosDoc("escritura", "contrato");
      else if (nome) this._travarFiltrosDoc("escritura", "nome");
    }
    if (!titulo && !contrato && !nome && !window.SelectedDynamicCustomerId) {
      alert("Informe o título, o contrato ou o nome do cliente.");
      return;
    }
    this._escSetResultsHtml("", "Consultando o contrato no Sienge...");
    document.getElementById("esc-doc-card").style.display = "none";
    RelacionamentoState.escritura = null;
    this._escAtualizarBtnGerar();
    const seq = RelacionamentoState.escrituraSeq;

    try {
      let customerId = null;
      let hintBill = null;
      let hintContract = null;

      if (titulo) {
        hintBill = await this._siengeGet("/accounts-receivable/receivable-bills/" + encodeURIComponent(titulo));
        const bType = String(hintBill.documentId || "").trim().toUpperCase();
        if (bType && bType !== "CT" && bType !== "CTCV") {
          throw new Error("O título " + titulo + " não é do tipo CT.");
        }
        customerId = hintBill.customerId;
      } else if (contrato) {
        hintContract = await window.findSalesContractExact(contrato, (p) => this._siengeGet(p));
        if (!hintContract) throw new Error("Contrato não encontrado: " + contrato);
        customerId = hintContract.customerId
          || hintContract.customer?.id
          || hintContract.salesContractCustomers?.[0]?.id
          || hintContract.salesContractCustomers?.[0]?.customerId;
        if (!customerId && hintContract.receivableBillId) {
          hintBill = await this._siengeGet("/accounts-receivable/receivable-bills/" + hintContract.receivableBillId);
          customerId = hintBill.customerId;
        }
        if (!customerId) throw new Error("Não foi possível identificar o cliente deste contrato.");
      } else {
        customerId = window.SelectedDynamicCustomerId;
        if (!customerId && window.GlobalCustomerCache && window.GlobalCustomerCache.data) {
          const normalizeStr = (str) => str ? String(str).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "") : "";
          const terms = normalizeStr(nome).split(" ").filter((t) => t);
          const match = window.GlobalCustomerCache.data.find((c) => {
            const cName = normalizeStr(c.name);
            return terms.every((term) => cName.includes(term));
          });
          if (match) customerId = match.id;
        }
        if (!customerId) throw new Error("Cliente não encontrado. Selecione um nome da lista ou use título/contrato.");
      }

      const sales = (window.SiengeApiService && typeof SiengeApiService.getSales === "function")
        ? await SiengeApiService.getSales(customerId)
        : [];
      let matches = Array.isArray(sales) ? sales.slice() : [];
      if (titulo) {
        const filtered = matches.filter((s) => String(s.receivableBillId) === String(titulo) || String(s.id) === String(titulo));
        if (filtered.length) matches = filtered;
      }
      if (contrato) {
        const filtered = matches.filter((s) => String(s.id) === String(contrato) || String(s.contractNumber) === String(contrato) || String(s.number) === String(contrato));
        if (filtered.length) matches = filtered;
      }
      if (!matches.length && hintBill) {
        matches = [{
          id: hintBill.documentNumber || hintBill.id,
          customerId,
          receivableBillId: hintBill.id || titulo,
          enterpriseId: hintBill.enterpriseCode || hintBill.enterpriseId,
          unitId: "U-" + (hintBill.enterpriseCode || hintBill.enterpriseId || "0") + "-" + String(hintBill.unityName || hintBill.unitName || "ND").replace(/\s+/g, ""),
          saleDate: hintBill.issueDate || hintBill.emissionDate,
          contractValue: hintBill.receivableBillValue || hintBill.value,
          status: "Ativo",
          customers: []
        }];
      }
      if (seq !== RelacionamentoState.escrituraSeq) return;
      if (!matches.length) throw new Error("Nenhum contrato encontrado para este cliente.");

      RelacionamentoState.escrituraMatches = matches;
      if (matches.length === 1) {
        await this.selecionarEscritura(0);
        return;
      }
      const rows = matches.map((s, idx) => {
        const quadraLote = String(s.unitId || "").split("-").slice(2).join("-") || "—";
        const valor = Number(s.contractValue || s.updatedContractValue || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
        return `<tr>
          <td>${s.receivableBillId || "—"}</td>
          <td>${s.id || "—"}</td>
          <td>${quadraLote}</td>
          <td>${s.status || "—"}</td>
          <td>${valor}</td>
          <td><button type="button" class="btn btn-outline" onclick="RelacionamentoApp.selecionarEscritura(${idx})">Selecionar</button></td>
        </tr>`;
      }).join("");
      this._escSetResultsHtml(`
        <p style="font-size:0.9rem;color:#475569;margin:0 0 8px;">Vários contratos encontrados. Escolha um:</p>
        <div class="table-responsive"><table class="data-table">
          <thead><tr><th>Título</th><th>Contrato</th><th>Unidade</th><th>Status</th><th>Valor</th><th></th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>`);
    } catch (err) {
      console.error(err);
      if (seq !== RelacionamentoState.escrituraSeq) return;
      this._escSetResultsHtml(`<div style="padding:12px;color:#b91c1c;">${err.message || "Erro ao buscar."}</div>`);
    }
  },

  async selecionarEscritura(idx) {
    const sale = (RelacionamentoState.escrituraMatches || [])[idx];
    if (!sale) return;
    this._escSetResultsHtml("", "Carregando os dados do lote e do contrato...");
    const seq = RelacionamentoState.escrituraSeq;
    try {
      const customerId = sale.customerId;
      let customer = {};
      if (window.SiengeApiService && SiengeApiService.getCustomer) {
        customer = await SiengeApiService.getCustomer(customerId);
      }
      if (typeof window.enrichCustomerForLegalDocs === "function") {
        customer = await window.enrichCustomerForLegalDocs(customer);
      }
      const unitParts = String(sale.unitId || "").split("-");
      const unitName = unitParts.slice(2).join("-");
      const enterpriseId = sale.enterpriseId || sale.costCenterId || unitParts[1];
      let unit = (typeof AppState !== "undefined" && AppState.units && AppState.units[sale.unitId]) || null;
      if (!unit && window.SiengeApiService && SiengeApiService.getUnit) {
        unit = await SiengeApiService.getUnit(sale.unitId).catch(() => null);
      }
      unit = unit || { id: sale.unitId, block: "N/D", lot: "N/D", area: 0 };
      let unitDetails = await this._localizarUnidadeSienge(sale, enterpriseId, unitName);
      unitDetails = (await this._carregarUnidadeCompleta({ unit, unitDetails })) || unitDetails;
      let bill = null;
      if (sale.receivableBillId) {
        try {
          bill = await this._siengeGet("/accounts-receivable/receivable-bills/" + encodeURIComponent(sale.receivableBillId));
        } catch (e) { bill = null; }
      }
      const block = unit.block && unit.block !== "N/D" ? unit.block : (unitName.split("-")[0] || "");
      const lot = unit.lot && unit.lot !== "N/D" ? unit.lot : (unitName.split("-").slice(1).join("-") || unitName);
      const empName = window.resolveLoteamentoName ? window.resolveLoteamentoName(unit, sale) : "";
      const cidadeLote = window.resolveCidadeLoteamento ? window.resolveCidadeLoteamento(unit, sale) : "";
      const loc = this._localizacaoLote(unitDetails, { lot, block, empName, cidadeLote, area: unit.area });
      const localizacao = loc.texto;
      const quitadoInfo = await this._avaliarContratoQuitado(sale, bill);
      if (seq !== RelacionamentoState.escrituraSeq) return;
      const escCtx = {
        customer, sale, unit, unitDetails, bill, empName, cidadeLote, localizacao,
        semConfrontacoes: !loc.confrontacoes,
        semMatricula: !this._matriculaDe(unitDetails),
        quitado: quitadoInfo.quitado,
        quitadoMotivo: quitadoInfo.motivo
      };
      await this._garantirCompradoresContrato(escCtx);
      const compradores = this._compradoresEscritura(escCtx);
      const pago = await this._valorPagoTitulo(escCtx);
      RelacionamentoState.escritura = escCtx;
      if (escCtx.quitado) {
        escCtx.contasPendente = true;
        escCtx.contasPromise = this._contasRecebimento(escCtx, (etapa) => {
          escCtx.contasEtapa = etapa;
          if (RelacionamentoState.escritura === escCtx) this._escRenderModal();
        }).then((r) => {
          escCtx.contas = r;
          return r;
        }).catch((err) => {
          console.warn("[Escritura] contas das baixas", err);
          escCtx.contasErro = (err && err.message) || "";
          return null;
        }).finally(() => {
          escCtx.contasPendente = false;
          if (RelacionamentoState.escritura === escCtx) this._escRenderModal();
        });
      }
      const cartorioHint = this.pickCartorioForCidade(cidadeLote);
      this.fillCartorioSelect(cartorioHint);
      const locEl = document.getElementById("esc-localizacao");
      if (locEl) locEl.value = localizacao;
      const bancEl = document.getElementById("esc-bancos");
      if (bancEl) bancEl.value = "";
      const titulo = sale.receivableBillId || bill?.id || "—";
      const valor = pago > 0 ? pago : Number(sale.contractValue || sale.updatedContractValue || bill?.receivableBillValue || 0);
      const valorFmt = valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
      const statusHtml = quitadoInfo.quitado
        ? `<span style="color:#15803d;font-weight:700;">Quitado</span><div style="font-size:0.75rem;color:#64748b;">${quitadoInfo.motivo}</div>`
        : `<span style="color:#b91c1c;font-weight:700;">Não quitado</span><div style="font-size:0.75rem;color:#b91c1c;">${quitadoInfo.motivo}. Este termo só pode ser emitido com o contrato quitado.</div>`;
      document.getElementById("esc-contrato-resumo").innerHTML = `
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;font-size:0.9rem;">
          <div><span style="color:#64748b;">Cliente</span><br><strong>${this._escDoc(compradores.texto || customer.name || "—")}</strong></div>
          <div><span style="color:#64748b;">Título</span><br><strong>${titulo}</strong></div>
          <div><span style="color:#64748b;">Contrato</span><br><strong>${sale.id || "—"}</strong></div>
          <div><span style="color:#64748b;">Unidade</span><br><strong>${block && lot ? (block + " - " + lot) : (unitName || "—")}</strong></div>
          <div><span style="color:#64748b;">Valor</span><br><strong>${valorFmt}</strong></div>
          <div><span style="color:#64748b;">Situação</span><br>${statusHtml}</div>
        </div>`;
      document.getElementById("esc-doc-card").style.display = "block";
      this._escSetResultsHtml("");
      this._escRenderModal();
    } catch (err) {
      console.error(err);
      if (seq !== RelacionamentoState.escrituraSeq) return;
      this._escSetResultsHtml(`<div style="padding:12px;color:#b91c1c;">${err.message || "Não foi possível carregar o contrato."}</div>`);
    }
  },

  async gerarEscrituraPdf() {
    const ctx = RelacionamentoState.escritura;
    if (!ctx || !ctx.sale) {
      alert("Busque e selecione um contrato antes de gerar o documento.");
      return;
    }
    if (!ctx.quitado) {
      alert("Este termo só pode ser emitido se o contrato estiver quitado. " + (ctx.quitadoMotivo || ""));
      return;
    }
    const nomeCartorio = (document.getElementById("esc-cartorio")?.value || "").trim();
    if (!nomeCartorio) {
      alert("Selecione o cartório.");
      return;
    }
    if (this._escrituraBusy) return;
    this._escrituraBusy = true;
    const btn = document.getElementById("esc-btn-gerar");
    const btnHtml = btn ? btn.innerHTML : "";
    if (btn) btn.innerHTML = `<span class="btn-spin"></span> Gerando...`;
    this._escAtualizarBtnGerar();
    try {
      let t = {};
      try { t = JSON.parse(localStorage.getItem("crm_docpadrao_escritura") || "{}"); } catch (e) {}
      const titleEl = document.getElementById("doc-escritura-title");
      const corpoEl = document.getElementById("doc-escritura-corpo");
      const docTitle = (titleEl && titleEl.value) || t["doc-escritura-title"] || "AUTORIZAÇÃO PARA LAVRATURA DE ESCRITURA";
      let corpo = (corpoEl && corpoEl.value) || t["doc-escritura-corpo"] || "";
      if (!corpo || /^Autorizamos o\(a\) Senhor\(a\) Tabelião/i.test(corpo)) {
        const ta = document.getElementById("doc-escritura-corpo");
        corpo = (ta && ta.defaultValue) || corpo;
      }
      if (typeof window.ajustarFraseAreaEscritura === "function") corpo = window.ajustarFraseAreaEscritura(corpo);
      if (typeof window.ajustarRegistroEscritura === "function") corpo = window.ajustarRegistroEscritura(corpo);
      if (!corpo) {
        alert("O modelo de autorização não está preenchido. Salve-o em Configurações gerais → Documentos padrões.");
        return;
      }
      if (!(await this._garantirMatricula(ctx))) {
        this._avisoMatriculaSienge(ctx, "a autorização de escritura");
        return;
      }
      const contas = ctx.contasPromise ? await ctx.contasPromise : null;
      const bancos = (contas && contas.texto) || "";
      if (!bancos && !confirm("Não encontrei no Sienge as contas em que as parcelas foram baixadas. Gerar a autorização sem os dados bancários?")) return;
      await this._garantirCompradoresContrato(ctx);
      const compradores = this._compradoresEscritura(ctx);
      const pago = await this._valorPagoTitulo(ctx);
      if (!(pago > 0)) {
        alert("Não foi possível obter no Sienge o valor pago deste título. O termo usa esse valor, não o valor de tabela do contrato.");
        return;
      }
      const { legalBase, quadraLote, titulo } = this._escDocBase(ctx, {
        NOME_CARTORIO: nomeCartorio,
        CIDADE_CARTORIO: nomeCartorio,
        LOCALIZACAO: ctx.localizacao || "____",
        DADOS_BANCARIOS: bancos
      });
      legalBase.NOME_CLIENTE = compradores.texto;
      legalBase.PERCENTUAL_CLIENTE = compradores.pctLabel;
      legalBase.VALOR_CONTRATO = pago.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
      legalBase.VALOR_CONTRATO_EXTENSO = typeof valorPorExtensoBRL === "function" ? valorPorExtensoBRL(pago) : "";
      const markup = typeof window.formatDocPadraoMarkup === "function" ? window.formatDocPadraoMarkup(corpo) : corpo;
      const filled = this._fillDocVars(markup, legalBase).replace(/[ \t]+\n/g, "\n");
      const visivel = (s) => String(s || "").replace(/<[^>]+>/g, "").trim();
      const blocos = [];
      filled.split(/\n[ \t]*\n/).map((b) => b.replace(/^\n+|\s+$/g, "")).filter((b) => visivel(b)).forEach((b) => {
        const txt = visivel(b);
        // Assinatura fica com a linha de data; os campos do tabelião, com o aviso deles.
        if (blocos.length && (/^_{5,}/.test(txt) || /^Livro\s*n/i.test(txt))) blocos[blocos.length - 1] += "\n\n" + b;
        else blocos.push(b);
      });
      if (!/Livro\s*n/i.test(filled)) {
        blocos.push('<div style="border:1.5px solid #105436;padding:10px 12px;font-size:10pt;white-space:normal;"><p style="margin:0 0 8px;font-weight:bold;">ATENÇÃO: Senhor tabelião, favor preencher os dados abaixo e devolver esta autorização à Moura Leite Desenvolvimento &amp; Urbanização, no ato da assinatura desta.</p><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px 18px;"><div>Livro nº ____________________</div><div>Folha nº ____________________</div><div>Matrícula nº ________________</div><div>Data ____ / ____ / ________</div></div></div>');
      }
      const iAss = blocos.findIndex((b) => /_{5,}/.test(visivel(b)) && !/Livro\s*n/i.test(b));
      if (iAss >= 0 && typeof window.centerSimpleDocSignature === "function") blocos[iAss] = window.centerSimpleDocSignature(blocos[iAss]);
      const codEmp = legalBase.CODIGO_EMPREENDIMENTO && legalBase.CODIGO_EMPREENDIMENTO !== "____" ? legalBase.CODIGO_EMPREENDIMENTO : "";
      const unidade = [codEmp, quadraLote].filter(Boolean).join(" - ");
      const topo = `<div style="font-family:'Times New Roman',serif;font-size:11pt;color:#111;margin:0 0 32px;">Título: ${this._escDoc(titulo)} | Unidade: ${this._escDoc(unidade || "____")}</div>
        <h2 style="font-family:Arial,Helvetica,sans-serif;text-align:center;color:#111;font-size:13pt;font-weight:bold;margin:0 0 30px;">${docTitle}</h2>`;
      const corpoCss = "font-family:'Times New Roman',serif;font-size:11pt;line-height:1.5;text-align:justify;white-space:pre-wrap;color:#111;";
      const customerId = (ctx.customer && ctx.customer.id) || ctx.sale.customerId;
      const billId = String(ctx.sale.receivableBillId || titulo || "").replace(/\D/g, "");
      const extratoProm = this._extratoTituloPdfBytes(customerId, billId).then((b) => ({ b }), (e) => ({ e }));
      const paginas = this._paginarDoc(topo, blocos, corpoCss, { umaPagina: true });
      const nome = (ctx.customer && ctx.customer.name) || ctx.sale.customerName || "";
      const fileName = typeof window.buildFichaPdfFilename === "function"
        ? window.buildFichaPdfFilename("Autorização de escritura", { contrato: unidade, costCenterId: codEmp, titulo, nome })
        : "Autorização de escritura | Título " + titulo + ".pdf";
      const pdf = await this._baixarPaginasPdf(paginas, fileName, { umaPagina: true, retornar: true });
      const extrato = await extratoProm;
      let falhaExtrato = extrato.e ? (extrato.e.message || "erro") : "";
      let bytesEnvio = null;
      if (!falhaExtrato) {
        try {
          bytesEnvio = await this._juntarComExtrato(pdf, extrato.b, fileName);
        } catch (e) {
          console.error("Juntar extrato à escritura", e);
          falhaExtrato = e.message || "erro";
        }
      }
      if (falhaExtrato) {
        pdf.save(fileName);
        alert("A autorização foi gerada, mas não consegui anexar o extrato do título (" + falhaExtrato + "). Baixe o extrato pelo botão Extrato.");
      }
      // 19/12/2026: com a assinatura digital ligada no modelo (Documentos padrões), abre o envio para a Clicksign
      // com o mesmo PDF baixado (cliente, cônjuge e demais compradores; representante na ordem do modelo).
      try {
        if (window.DocAssinaturaEnvio && typeof DocAssinaturaEnvio.disponivel === "function" && DocAssinaturaEnvio.disponivel("escritura")) {
          if (!bytesEnvio) { try { bytesEnvio = pdf.output("arraybuffer"); } catch (eB) { bytesEnvio = null; } }
          if (bytesEnvio) {
            DocAssinaturaEnvio.abrir({
              tipo: "escritura", bytes: bytesEnvio, nomeArquivo: fileName, nome: "Autorização de escritura",
              cliente: nome, titulo: String(titulo || ""), unidade: unidade || "", centroId: codEmp,
              titularId: String(customerId || ""),
              pessoas: typeof window.legalDocAssinantes === "function" ? window.legalDocAssinantes(ctx.customer || {}) : []
            });
          }
        }
      } catch (eCs) { console.warn("[escritura] envio Clicksign", eCs); }
      this.fecharEscrituraModal();
    } catch (err) {
      console.error("Erro ao gerar autorização de escritura", err);
      alert("Não foi possível gerar a autorização. Verifique o modelo em Documentos padrões e tente de novo.");
    } finally {
      this._escrituraBusy = false;
      if (btn) btn.innerHTML = btnHtml;
      this._escAtualizarBtnGerar();
      if (window.lucide) lucide.createIcons();
    }
  },

  _fillDocVars(text, map) {
    if (typeof window.applyDistratoTemplateVars === "function") return window.applyDistratoTemplateVars(text, map);
    let s = String(text || "");
    Object.keys(map || {}).forEach((key) => {
      s = s.replace(new RegExp("\\{\\{" + key.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\$&") + "\\}\\}", "g"), map[key] == null ? "" : String(map[key]));
    });
    return s;
  },

  _escDocBase(ctx, extraMap) {
      const { customer, sale, unit, unitDetails, bill, empName, cidadeLote } = ctx;
      const okVal = (v) => v && String(v).trim() && !/^n\/?d$/i.test(String(v).trim()) ? String(v).trim() : "";
      const block = okVal(unit.block) || okVal(ctx.block);
      const lot = okVal(unit.lot) || okVal(ctx.lot);
      const unitName = String(sale.unitId || "").split("-").slice(2).join("-");
      const quadraLote = (block && lot) ? (block + " - " + lot) : (unitName || "____");
      const unitNumericId = unitDetails?.id || (unit.id && !String(unit.id).startsWith("U-") ? unit.id : "");
      const titulo = sale.receivableBillId || bill?.id || "____";
      const matriculaRaw = unitDetails?.legalRegistrationNumber || unitDetails?.legalregistrationnumber || "";
      const matriculaNum = String(matriculaRaw || "").replace(/\D/g, "");
      // Só reformata quando é número puro (ex.: 27403 -> 27.403); "R.2 - 7.403" sai igual ao Sienge.
      const matricula = matriculaNum && /^[d.s]+$/.test(String(matriculaRaw).trim())
        ? Number(matriculaNum).toLocaleString("pt-BR")
        : (String(matriculaRaw || "").trim() || "____");
      const areaNum = unitDetails?.privateArea || unitDetails?.Privatearea || unit.area || "";
      const areaLabel = areaNum === "" || areaNum == null ? "____" : (String(areaNum).match(/m/) ? String(areaNum) : (Number(areaNum).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " m²"));
      const areaExt = areaNum && !isNaN(Number(areaNum))
        ? ((typeof numeroPorExtenso === "function" ? numeroPorExtenso(areaNum) : String(areaNum)) + " metros quadrados")
        : "____";
      const valor = Number(sale.contractValue || sale.updatedContractValue || bill?.receivableBillValue || 0);
      const valorFmt = valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
      const valorExt = typeof valorPorExtensoBRL === "function" ? valorPorExtensoBRL(valor) : "";
      const custs = sale.customers || sale.salesContractCustomers || [];
      const mine = custs.find((c) => String(c.id || c.customerId) === String(customer.id)) || custs.find((c) => c.main) || null;
      const pct = mine && (mine.percentage != null || mine.participationPercentage != null)
        ? Number(mine.percentage != null ? mine.percentage : mine.participationPercentage)
        : (custs.length <= 1 ? 100 : null);
      const pctLabel = pct != null && !isNaN(pct) ? " (" + pct + "%)" : "";
      const dateExt = new Date().toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });
      const saleDateRaw = sale.saleDate || sale.contractDate || bill?.issueDate;
      let saleDateStr = "____";
      if (saleDateRaw) {
        const iso = String(saleDateRaw).slice(0, 10);
        saleDateStr = /^\d{4}-\d{2}-\d{2}/.test(iso)
          ? iso.split("-").reverse().join("/")
          : new Date(String(saleDateRaw).slice(0, 10) + "T12:00:00").toLocaleDateString("pt-BR");
      }
      let preambleText = "";
      if (typeof window.getPreambleForContract === "function") {
        preambleText = window.getPreambleForContract(unit, sale) || "";
      }
      const legalBase = window.buildLegalDocVarMap(customer, sale, unit, {
        preambleText,
        empName,
        cidadeLote,
        saleDateStr,
        dateExt,
        map: Object.assign(block ? { QUADRA: block } : {}, lot ? { LOTE: lot } : {}, {
          QUADRA_LOTE: quadraLote,
          MATRICULA: matricula,
          AREA_LOTE: areaLabel,
          AREA_LOTE_EXTENSO: areaExt,
          VALOR_CONTRATO: valorFmt,
          VALOR_CONTRATO_EXTENSO: valorExt,
          PERCENTUAL_CLIENTE: pctLabel,
          NUM_CONTRATO: sale.id || "____",
          NUMERO_CONTRATO: sale.id || "____",
          TITULO: titulo,
          UNIDADE: unitNumericId || quadraLote
        }, extraMap || {})
      });
      // O modelo já coloca "/SP" depois do município: tira o estado que venha junto do nome para não repetir.
      if (legalBase.CIDADE_LOTEAMENTO) {
        legalBase.CIDADE_LOTEAMENTO = String(legalBase.CIDADE_LOTEAMENTO).replace(/\s*(?:\/|-|–)\s*SP\s*$|\s*\(SP\)\s*$/i, "").trim();
      }
      return { legalBase, quadraLote, unitNumericId, titulo, preambleText };
  },

  async _prepararQuitacao(ctx) {
    const g = String(RelacionamentoState.quitacaoStatusGestao || "").trim();
    const info = g && !/^quitado$/i.test(g)
      ? { quitado: false, motivo: "Status do título: " + g }
      : await this._avaliarContratoQuitado(ctx.sale, ctx.bill);
    ctx.quitado = info.quitado;
    ctx.quitadoMotivo = info.motivo;
    const st = document.getElementById("qui-quitado-status");
    if (st) {
      st.innerHTML = info.quitado
        ? `<span style="color:#15803d;font-weight:700;">Quitado</span> <span style="color:#64748b;font-size:0.8rem;">${info.motivo || ""}</span>`
        : `<span style="color:#b91c1c;font-weight:700;">Não quitado</span> <span style="color:#b91c1c;font-size:0.8rem;">${info.motivo || ""}. O termo só pode ser emitido com o contrato quitado.</span>`;
    }
    const btn = document.getElementById("qui-btn-gerar");
    if (btn) btn.disabled = !info.quitado;
    // Averbação de quitação em matrícula: só para título quitado.
    const averb = document.getElementById("qui-btn-averbacao");
    if (averb) averb.style.display = info.quitado ? "" : "none";
    const assinar = document.getElementById("qui-btn-assinar");
    if (assinar) {
      assinar.disabled = true;
      assinar.setAttribute("aria-disabled", "true");
    }
    if (RelacionamentoState.quitacaoAutoGerar) {
      RelacionamentoState.quitacaoAutoGerar = false;
      if (info.quitado) this.gerarQuitacaoPdf("quitacao");
    }
  },

  _rubricaModal() {
    let ov = document.getElementById("qui-rubrica-modal");
    if (ov) return ov;
    ov = document.createElement("div");
    ov.id = "qui-rubrica-modal";
    ov.className = "qui-rub-overlay";
    ov.innerHTML = `
      <div class="qui-rub-panel" role="dialog" aria-modal="true" aria-labelledby="qui-rub-title">
        <div class="qui-rub-head">
          <div class="qui-rub-title" id="qui-rub-title">Termo de quitação</div>
          <button type="button" class="btn btn-fechar" data-r="">Fechar</button>
        </div>
        <div class="qui-rub-pergunta">Com rubrica digital?</div>
        <ul class="qui-rub-opcoes">
          <li><strong>Sim:</strong> sai com a rubrica e os canais de atendimento.</li>
          <li><strong>Não:</strong> sai para o sócio assinar.</li>
        </ul>
        <div class="qui-rub-escolha" aria-live="polite"></div>
        <div class="qui-rub-footer">
          <button type="button" class="btn btn-outline" data-r="">Cancelar</button>
          <button type="button" class="btn btn-outline" data-r="nao">Não</button>
          <button type="button" class="btn btn-primary" data-r="sim">Sim</button>
          <button type="button" class="btn btn-primary qui-rub-gerando" disabled><span class="btn-spin"></span> Gerando...</button>
        </div>
      </div>`;
    document.body.appendChild(ov);
    ov.addEventListener("click", (e) => {
      if (ov.classList.contains("is-gerando")) return;
      const b = e.target.closest("[data-r]");
      if (!b) return;
      const r = b.getAttribute("data-r");
      if (r === "sim" || r === "nao") {
        ov.querySelector(".qui-rub-escolha").textContent = r === "sim"
          ? "Ok, gerando com rubrica e canais de atendimento"
          : "Ok, gerando para sócio assinar";
        ov.classList.add("is-gerando");
      } else ov.style.display = "none";
      const fn = ov._resolve;
      ov._resolve = null;
      if (fn) fn(r);
    });
    return ov;
  },

  /** Sim/Não deixa o pop-up aberto em "Gerando..." até _quitacaoBusy(false). */
  _perguntarRubrica() {
    return new Promise((resolve) => {
      const ov = this._rubricaModal();
      ov.classList.remove("is-gerando");
      ov._resolve = resolve;
      ov.style.display = "flex";
    });
  },

  /** Gestão → Termo de quitação: só o pop-up da rubrica; o contrato carrega enquanto o operador responde. */
  async gerarQuitacaoDireto(dados) {
    dados = dados || {};
    this.limparDocSimples("quitacao");
    RelacionamentoState.quitacaoStatusGestao = dados.status || "";
    const load = Promise.resolve(this.preencherEBuscarDocSimples("quitacao", dados)).catch(() => null);
    const resp = await this._perguntarRubrica();
    if (resp !== "sim" && resp !== "nao") {
      this.limparDocSimples("quitacao");
      return;
    }
    this._quitacaoBusy(true);
    try {
      await load;
      const ctx = RelacionamentoState.quitacao;
      if (!ctx || !ctx.sale) {
        const msg = String(document.getElementById("qui-search-results")?.textContent || "").trim();
        alert(msg || "Não foi possível carregar o contrato no Sienge. Tente de novo.");
        return;
      }
      if (!ctx.quitado) {
        alert("O termo de quitação só pode ser emitido com o título quitado. " + (ctx.quitadoMotivo || ""));
        return;
      }
      await this._emitirQuitacao(ctx, resp === "sim" ? "aviso" : "formal");
    } finally {
      this._quitacaoBusy(false);
      this.limparDocSimples("quitacao");
    }
  },

  _quitacaoBusy(on) {
    const ov = this._rubricaModal();
    ov.classList.toggle("is-gerando", !!on);
    ov.style.display = on ? "flex" : "none";
  },

  async gerarQuitacaoPdf(kind) {
    const ctx = RelacionamentoState[kind || "quitacao"];
    if (!ctx || !ctx.sale) {
      alert("Busque e selecione um contrato antes de gerar o documento.");
      return;
    }
    if (!ctx.quitado) {
      alert("O termo de quitação só pode ser emitido se o contrato estiver quitado. " + (ctx.quitadoMotivo || ""));
      return;
    }
    const resp = await this._perguntarRubrica();
    if (resp !== "sim" && resp !== "nao") return;
    this._quitacaoBusy(true);
    try {
      await this._emitirQuitacao(ctx, resp === "sim" ? "aviso" : "formal");
    } finally {
      this._quitacaoBusy(false);
    }
  },

  /* ---------- Averbação de quitação em matrícula (07/12/2026) ----------
     Requerimento ao Registro de Imóveis (art. 167, II, 32, da Lei 6.015/1973) para averbar o Termo de Quitação na
     matrícula. Só para título quitado. Antes de gerar, uma janela confere o cartório, a cessão (se houver), o local e o
     representante legal (guardado neste navegador para as próximas vezes). */
  AVERB_CFG: "crm_averbacao_quitacao_cfg",

  _averbCfg() {
    try { return JSON.parse(localStorage.getItem(this.AVERB_CFG) || "{}") || {}; } catch (e) { return {}; }
  },

  /** Menu "O que deseja gerenciar?": abre o pop-up na hora (cartório e cessão já funcionam) e carrega o
      contrato por baixo, com o botão "Gerar averbação" girando até os dados chegarem. */
  async abrirAverbacaoDireto(dados) {
    dados = dados || {};
    this.limparDocSimples("quitacao");
    RelacionamentoState.quitacaoStatusGestao = dados.status || "";
    document.getElementById("averb-carregando")?.remove();
    const sub = [dados.nome, dados.titulo ? "Título " + dados.titulo : "", dados.unidade].filter(Boolean).join(" · ");
    this._averbMontarModal(sub);
    // Cada abertura tem a sua vez: se a pessoa fecha e abre de novo, a carga anterior (que termina depois)
    // não mexe no pop-up novo.
    const vez = (this._averbVez = (this._averbVez || 0) + 1);
    const atual = () => this._averbVez === vez && !!document.getElementById("averb-modal");
    this._averbSetCarregando(true);
    let ctx = null;
    try {
      await Promise.resolve(this.preencherEBuscarDocSimples("quitacao", dados)).catch(() => null);
      ctx = RelacionamentoState.quitacao;
    } finally {
      if (this._averbVez === vez) this._averbSetCarregando(false);
    }
    if (!atual()) return;
    const erro = (m) => {
      const el = document.getElementById("averb-erro"); if (el) el.textContent = m;
      const b = document.getElementById("averb-gerar"); if (b) b.disabled = true;
    };
    if (!ctx || !ctx.sale) {
      let msg = String(document.getElementById("qui-search-results")?.textContent || "").trim();
      if (/carregando/i.test(msg)) msg = "";
      erro(msg || "Não foi possível carregar o contrato no Sienge. Feche e tente de novo.");
      return;
    }
    if (!ctx.quitado) {
      erro("A averbação de quitação só pode ser gerada com o título quitado. " + (ctx.quitadoMotivo || ""));
      return;
    }
    this._averbAplicarContexto(ctx);
  },

  /** Botão "Gerar averbação" girando ("Atualizando dados…") enquanto o contrato carrega. */
  _averbSetCarregando(on) {
    this._averbCarregando = !!on;
    const b = document.getElementById("averb-gerar");
    if (!b) return;
    b.disabled = !!on;
    b.innerHTML = on
      ? '<span class="btn-spin"></span> Atualizando dados…'
      : '<i data-lucide="file-text" style="width:16px;"></i> Gerar averbação';
    if (!on && window.lucide) lucide.createIcons();
  },

  /** Representante legal do preâmbulo da empresa: "... procurador|sócio|administrador NOME, ... C.P.F ... nº 000.000.000-00". */
  _representantePreambulo(texto) {
    const t = String(texto || "").replace(/\*+/g, "").replace(/\s+/g, " ");
    const m = t.match(/(procurador|s[óo]cio|administrador|representante legal)\s+([A-ZÀ-Ý][A-ZÀ-Ý.'\s]+?)\s*,/);
    if (!m) return { nome: "", cpf: "", qualidade: "" };
    const resto = t.slice(m.index);
    const c = resto.match(/C\.?\s*P\.?\s*F\.?[^\d]{0,25}(\d{3}\.?\d{3}\.?\d{3}\s*-?\s*\d{2})/i);
    const dig = c ? c[1].replace(/\D/g, "") : "";
    return {
      nome: m[2].trim(),
      cpf: dig.length === 11 ? dig.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : "",
      qualidade: /procurador/i.test(m[1]) ? "procurador" : "representante legal"
    };
  },

  /** Seletor de cartório da averbação: a mesma lista da autorização de escritura. */
  _averbPintarCartorio() {
    const box = document.getElementById("averb-cartorio-box");
    const hidden = document.getElementById("averb-cartorio");
    if (!box || !hidden) return;
    const items = this.getCartoriosList().map((c) => ({ id: c.nome, label: String(c.nome || "").toLocaleUpperCase("pt-BR") }));
    const st = this._averbCart || (this._averbCart = { aberto: false, busca: "" });
    if (!window.MlEmpresaFilter) {
      box.innerHTML = `<select class="form-control" style="width:100%;" onchange="document.getElementById('averb-cartorio').value=this.value"><option value="">Selecione o cartório</option>${items.map((it) => `<option value="${this._escDoc(it.id)}"${it.id === hidden.value ? " selected" : ""}>${this._escDoc(it.label)}</option>`).join("")}</select>`;
      return;
    }
    box.innerHTML = MlEmpresaFilter.html({
      id: "averb-cartorio-filtro", label: "Cartório", items, selectedIds: hidden.value ? [hidden.value] : [],
      open: !!st.aberto, query: st.busca || "", emptyMeansAll: false, emptyLabel: "Selecione o cartório", single: true
    });
    const pintarLista = () => {
      const el = document.getElementById("averb-cartorio-filtro-list");
      if (el) el.innerHTML = MlEmpresaFilter.listHtml({ id: "averb-cartorio-filtro", items, selectedIds: hidden.value ? [hidden.value] : [], query: st.busca || "", single: true, keepOrder: true });
    };
    MlEmpresaFilter.bind("averb-cartorio-filtro", {
      toggleOpen: () => { st.aberto = !st.aberto; this._averbPintarCartorio(); },
      setQuery: (q) => { st.busca = q || ""; pintarLista(); },
      toggleId: (id, on) => { hidden.value = on ? String(id) : ""; st.aberto = false; st.busca = ""; this._averbPintarCartorio(); },
      selectNone: () => { hidden.value = ""; this._averbPintarCartorio(); }
    });
    if (window.lucide) lucide.createIcons();
  },

  async abrirAverbacao() {
    const ctx = RelacionamentoState.quitacao;
    if (!ctx || !ctx.sale) { alert("Busque e selecione um contrato antes de gerar o documento."); return; }
    if (!ctx.quitado) { alert("A averbação de quitação só pode ser gerada com o título quitado. " + (ctx.quitadoMotivo || "")); return; }
    this._averbMontarModal("");
    this._averbAplicarContexto(ctx);
  },

  /** Pop-up da averbação: cartório (a mesma lista da autorização de escritura) e cessão. */
  _averbMontarModal(sub) {
    const esc = (v) => this._escDoc(v == null ? "" : v);
    this._averbCart = { aberto: false, busca: "" };
    this._averbRep = null;
    this._averbLocal = "";
    document.getElementById("averb-modal")?.remove();
    const ov = document.createElement("div");
    ov.id = "averb-modal";
    ov.style.cssText = "position:fixed;inset:0;z-index:2147483002;display:flex;align-items:center;justify-content:center;background:rgba(12,41,29,0.55);padding:16px;";
    ov.innerHTML = `<div class="averb-card">
      <div class="averb-head"><div><b>Averbação de quitação em matrícula</b><small id="averb-sub"${sub ? "" : ' style="display:none;"'}>${esc(sub)}</small></div>
        <button type="button" class="btn btn-fechar" onclick="document.getElementById('averb-modal').remove()">Fechar</button></div>
      <div class="averb-body">
        <input type="hidden" id="averb-cartorio" value=""><div id="averb-cartorio-box"></div>
        <label class="averb-check"><input type="checkbox" id="averb-cessao" onchange="document.getElementById('averb-cessao-txt').style.display=this.checked?'':'none'"> Houve cessão de direitos e obrigações</label>
        <input id="averb-cessao-txt" class="form-control" style="display:none;" placeholder="Opcional: data ou dados da cessão">
        <div id="averb-rep-box"></div>
        <div id="averb-erro" class="averb-erro"></div>
      </div>
      <div class="averb-foot">
        <button type="button" class="btn btn-outline" onclick="document.getElementById('averb-modal').remove()">Cancelar</button>
        <button type="button" class="btn btn-primary" id="averb-gerar" onclick="RelacionamentoApp.gerarAverbacaoPdf()"><i data-lucide="file-text" style="width:16px;"></i> Gerar averbação</button>
      </div></div>`;
    document.body.appendChild(ov);
    ov.addEventListener("click", (e) => { if (e.target === ov) ov.remove(); });
    this._averbPintarCartorio();
    if (window.lucide) lucide.createIcons();
  },

  /** Com o contrato carregado: representante do preâmbulo, local, cartório da cidade (se ainda não escolhido). */
  _averbAplicarContexto(ctx) {
    if (!document.getElementById("averb-modal")) return;
    const { legalBase, preambleText } = this._escDocBase(ctx, {});
    const cidade = String(legalBase.CIDADE_LOTEAMENTO || "").trim();
    const cfg = this._averbCfg();
    const esc = (v) => this._escDoc(v == null ? "" : v);
    // Representante legal: o do preâmbulo da empresa. Sem nome no preâmbulo, digita (guardado por empresa).
    const empKey = String(preambleText || "").split(",")[0].trim().toUpperCase();
    const rep = this._representantePreambulo(preambleText);
    const doPreambulo = !!(rep.nome && rep.cpf);
    const repSalvo = (cfg.repPor && cfg.repPor[empKey]) || {};
    this._averbRep = doPreambulo ? rep : null;
    this._averbLocal = cidade;
    // Cartório: o último escolhido para a cidade, ou o da cidade; não troca o que a pessoa já escolheu.
    const hidden = document.getElementById("averb-cartorio");
    if (hidden && !hidden.value) {
      const lista = this.getCartoriosList();
      const salvo = cfg.cartorioPor && cfg.cartorioPor[cidade];
      hidden.value = (salvo && lista.some((c) => c.nome === salvo)) ? salvo : (this.pickCartorioForCidade(cidade) || "");
      this._averbPintarCartorio();
    }
    const cliente = (ctx.customer && ctx.customer.name) || ctx.sale.customerName || "";
    const sub = [cliente, ctx.sale.receivableBillId ? "Título " + ctx.sale.receivableBillId : "", ctx.sale.unitName || ctx.unitName || ""].filter(Boolean).join(" · ");
    const subEl = document.getElementById("averb-sub");
    if (subEl && sub) { subEl.textContent = sub; subEl.style.display = ""; }
    // Só quando o preâmbulo não traz o representante (ex.: Reserva dos Ramos) os dois campos aparecem.
    const campo = (id, r, val, ph) => `<div class="averb-campo"><label>${r}</label><input id="${id}" class="form-control" value="${esc(val)}" placeholder="${esc(ph || "")}"></div>`;
    const box = document.getElementById("averb-rep-box");
    if (box) box.innerHTML = doPreambulo ? "" : `<div class="averb-aviso">O preâmbulo desta empresa não traz o representante legal. Informe quem assina:</div>
        <div class="averb-dupla">${campo("averb-rep-nome", "Representante legal", repSalvo.nome || "", "Nome completo")}${campo("averb-rep-cpf", "CPF", repSalvo.cpf || "", "000.000.000-00")}</div>`;
  },

  async gerarAverbacaoPdf() {
    const ctx = RelacionamentoState.quitacao;
    const val = (id) => String((document.getElementById(id) || {}).value || "").trim();
    const erro = (m) => { const el = document.getElementById("averb-erro"); if (el) el.textContent = m; };
    if (this._averbCarregando) return;
    if (!ctx || !ctx.sale || !ctx.quitado) { erro("O título não está quitado."); return; }
    const cartorio = val("averb-cartorio");
    const oficial = /^\s*oficial\b/i.test(cartorio) ? cartorio : (cartorio ? "Oficial do " + cartorio : "");
    const rep = this._averbRep;
    const repNome = rep ? rep.nome : val("averb-rep-nome");
    const repCpfTxt = rep ? rep.cpf : val("averb-rep-cpf");
    const repCpfDig = String(repCpfTxt || "").replace(/\D/g, "");
    const local = String(this._averbLocal || "").replace(/\s*\/\s*SP\s*$/i, "").trim() || "____";
    if (!oficial || !repNome || repCpfDig.length !== 11 || !local) {
      erro(!oficial ? "Escolha o cartório." : "Informe o nome e o CPF (11 dígitos) do representante legal.");
      return;
    }
    const btn = document.getElementById("averb-gerar");
    const btnHtml = btn ? btn.innerHTML : "";
    if (btn) { btn.disabled = true; btn.textContent = "Gerando…"; }
    try {
      if (!(await this._garantirMatricula(ctx))) {
        document.getElementById("averb-modal")?.remove();
        this._avisoMatriculaSienge(ctx, "a averbação de quitação");
        return;
      }
      await this._carregarUnidadeCompleta(ctx);
      await this._garantirCompradoresContrato(ctx);
      const { legalBase, quadraLote, titulo, preambleText } = this._escDocBase(ctx, {});
      if (!preambleText || /NÃO CADASTRADO/i.test(String(preambleText))) {
        erro("Preâmbulo não cadastrado para o centro de custo deste contrato. Cadastre-o antes de gerar a averbação.");
        return;
      }
      const cidade = String(legalBase.CIDADE_LOTEAMENTO || "").trim();
      const cfg = this._averbCfg();
      cfg.cartorioPor = Object.assign({}, cfg.cartorioPor || {}, cidade ? { [cidade]: cartorio } : {});
      if (!this._averbRep) {
        const empKey = String(preambleText || "").split(",")[0].trim().toUpperCase();
        cfg.repPor = Object.assign({}, cfg.repPor || {}, { [empKey]: { nome: repNome, cpf: repCpfTxt } });
      }
      try { localStorage.setItem(this.AVERB_CFG, JSON.stringify(cfg)); } catch (e) {}

      const e = (v) => this._escDoc(v == null ? "" : String(v));
      const preambulo = String(preambleText).trim().replace(/[.;,\s]+$/, "");
      const empresa = (preambulo.split(",")[0] || "MOURA LEITE DESENVOLVIMENTO E URBANIZAÇÃO LTDA").replace(/\*+/g, "").trim().toUpperCase();
      // CNPJ da empresa: o do preâmbulo do centro de custo.
      const cnpjEmp = (preambulo.match(/\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}/) || [""])[0];
      const matricula = legalBase.MATRICULA || "____";
      const emp = String(legalBase.EMPREENDIMENTO || "____").replace(/^\s*\d+\s*-\s*/, "");
      // Compradores do contrato (nome e CPF/CNPJ) e o endereço do titular.
      const pessoas = (typeof window.salesContractPeople === "function" ? window.salesContractPeople(ctx.sale) : [])
        .slice().sort((a, b) => (a.main === b.main ? 0 : (a.main ? -1 : 1)));
      if (!pessoas.length) pessoas.push({ name: (ctx.customer && ctx.customer.name) || ctx.sale.customerName || "____", cpfCnpj: legalBase.CPF_CNPJ || "" });
      const ident = pessoas.map((p) => {
        const nome = String(p.name || "").trim().toUpperCase();
        let doc = this._docFmtCpfCnpj(p.cpfCnpj || "") || "";
        if (!doc && String(p.id) === String(ctx.customer && ctx.customer.id)) doc = legalBase.CPF_CNPJ || "";
        const dig = String(doc).replace(/\D/g, "");
        return `<strong>${e(nome)}</strong>` + (dig ? `, ${dig.length > 11 ? "CNPJ" : "CPF"} nº ${e(doc)}` : "");
      });
      const compradores = ident.length === 1 ? ident[0] : ident.slice(0, -1).join("; ") + " e " + ident[ident.length - 1];
      const endereco = String(legalBase.ENDERECO_CLIENTE || "").trim();
      const residente = endereco && endereco !== "____"
        ? `, ${pessoas.length > 1 ? "residentes e domiciliados" : "residente e domiciliado(a)"} em ${e(endereco)}` : "";
      const cessao = document.getElementById("averb-cessao") && document.getElementById("averb-cessao").checked
        ? " e, posteriormente, de cessão de direitos e obrigações" + (val("averb-cessao-txt") ? " (" + e(val("averb-cessao-txt")) + ")" : "") : "";
      const loc = this._localizacaoLote(ctx.unitDetails || {}, { lot: ctx.lot || (ctx.unit && ctx.unit.lot), block: ctx.block || (ctx.unit && ctx.unit.block), empName: emp, cidadeLote: cidade, area: ctx.unit && ctx.unit.area });
      const descricao = String(loc.texto || "").trim() || ("Lote " + quadraLote + " do loteamento " + emp);
      const cpfRep = repCpfDig.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
      const dataExt = new Date().toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });
      const P = (html) => `<p style="margin:0 0 12px;text-indent:2.5em;">${html}</p>`;
      const codEmp = legalBase.CODIGO_EMPREENDIMENTO && legalBase.CODIGO_EMPREENDIMENTO !== "____" ? legalBase.CODIGO_EMPREENDIMENTO : "";
      const unidade = [codEmp, quadraLote].filter(Boolean).join(" - ");
      // Mesmo padrão do termo de quitação: "Título | Unidade" no topo e o título centralizado.
      const pag1 = `<div style="font-family:'Times New Roman',serif;font-size:11pt;color:#111;margin:0 0 32px;">Título: ${e(titulo)} | Unidade: ${e(unidade || "____")}</div>
        <h2 style="font-family:'Times New Roman',serif;text-align:center;color:#111;font-size:13pt;font-weight:bold;margin:0 0 28px;">AVERBAÇÃO DE QUITAÇÃO EM MATRÍCULA</h2>
        <div class="qui-corpo" style="font-family:'Times New Roman',serif;font-size:11pt;line-height:1.5;text-align:justify;color:#111;">
        <p style="margin:0 0 22px;font-weight:bold;">${e(("Ilustríssimo Senhor " + oficial).toLocaleUpperCase("pt-BR"))}</p>
        ${P(`<strong>${e(empresa)}</strong>${cnpjEmp ? `, inscrita no CNPJ/MF sob nº ${e(cnpjEmp)}` : ""}, vem, respeitosamente, requerer a <strong>AVERBAÇÃO DO TERMO DE QUITAÇÃO</strong> referente ao imóvel objeto da matrícula nº <strong>${e(matricula)}</strong>, dessa serventia.`)}
        ${P(`O imóvel integrou o empreendimento denominado <strong>${e(emp)}</strong>, constituído sob a modalidade de loteamento, tendo sido objeto de instrumento particular de compromisso de compra e venda${cessao}, celebrado com ${compradores}${residente}.`)}
        ${P(`O preço ajustado no instrumento contratual encontra-se integralmente quitado, conforme demonstra o Termo de Quitação ora apresentado, firmado pela requerente.`)}
        ${P(`O imóvel está devidamente identificado na matrícula nº <strong>${e(matricula)}</strong>, com a seguinte descrição:`)}
        <div style="margin:0 0 12px 2.5em;">${e(String(descricao).replace(/\s+/g, " ").trim())}</div>
        ${P(`Diante disso, com fundamento no art. 167, inciso II, item 32, da Lei nº 6.015/1973, requer seja realizada a averbação do Termo de Quitação na matrícula nº <strong>${e(matricula)}</strong>, para os fins previstos no referido dispositivo legal, especialmente quanto à formalização registral da quitação e à exoneração da responsabilidade da empreendedora sobre os tributos municipais incidentes sobre o imóvel, conforme previsto na legislação aplicável.`)}
        </div>`;
      const pag2 = `<div class="qui-corpo" style="font-family:'Times New Roman',serif;font-size:11pt;line-height:1.5;text-align:justify;color:#111;">
        ${P(`Requer, ainda, que conste expressamente do ato registral que a averbação:`)}
        <div style="margin:0 0 12px 2.5em;">
          <div style="display:flex;gap:0;margin-bottom:6px;"><div style="flex:0 0 2em;">1.</div><div style="flex:1;">se limita aos efeitos previstos no art. 167, inciso II, item 32, da Lei nº 6.015/1973;</div></div>
          <div style="display:flex;gap:0;margin-bottom:6px;"><div style="flex:0 0 2em;">2.</div><div style="flex:1;">não implica transferência do domínio ao compromissário comprador;</div></div>
          <div style="display:flex;gap:0;margin-bottom:6px;"><div style="flex:0 0 2em;">3.</div><div style="flex:1;">não substitui o registro do título translativo da propriedade; e</div></div>
          <div style="display:flex;gap:0;margin-bottom:6px;"><div style="flex:0 0 2em;">4.</div><div style="flex:1;">não prejudica a análise da sujeição passiva tributária pelo Município, na forma da legislação aplicável.</div></div>
        </div>
        ${P(`A requerente declara, para os devidos fins, que o presente pedido se baseia na quitação integral do preço do imóvel e na documentação contratual apresentada, permanecendo o compromissário comprador responsável pela adoção das providências necessárias à lavratura e ao registro do título translativo de propriedade, bem como pelas obrigações tributárias e demais encargos que lhe sejam atribuídos no instrumento contratual.`)}
        ${P(`Diante do exposto, requer o recebimento e o processamento do presente pedido, com a consequente averbação do Termo de Quitação na matrícula nº <strong>${e(matricula)}</strong>, caso atendidos os requisitos legais e registrais aplicáveis.`)}
        <p style="margin:18px 0 0;text-indent:2.5em;">Termos em que, pede deferimento.</p>
        <div class="pdf-sign-keep" style="page-break-inside:avoid;break-inside:avoid;text-align:center;margin-top:2.6em;">
          <div>${e(local)}/SP, ${e(dataExt)}.</div>
          <div style="margin:2.6em auto 0;max-width:460px;">
            <div style="border-top:1px solid #111;padding-top:10px;font-weight:700;">${e(empresa)}</div>
            <div>Por seu ${this._averbRep && this._averbRep.qualidade === "procurador" ? "procurador" : "representante legal"}: ${e(repNome.toUpperCase())}</div>
            <div>CPF nº ${e(cpfRep)}</div>
          </div>
        </div></div>`;
      const nome = (ctx.customer && ctx.customer.name) || ctx.sale.customerName || "";
      const fileName = typeof window.buildFichaPdfFilename === "function"
        ? window.buildFichaPdfFilename("Averbação de quitação em matrícula", { contrato: unidade, costCenterId: codEmp, titulo, nome })
        : "Averbação de quitação em matrícula | Título " + titulo + ".pdf";
      await this._baixarPaginasPdf([pag1, pag2], fileName);
      document.getElementById("averb-modal")?.remove();
    } catch (err) {
      console.error("Erro ao gerar a averbação de quitação", err);
      erro("Não foi possível gerar o documento: " + ((err && err.message) || err));
    } finally {
      if (btn && document.body.contains(btn)) { btn.disabled = false; btn.innerHTML = btnHtml; }
    }
  },

  async _emitirQuitacao(ctx, modo) {
    try {
      let t = {};
      try { t = JSON.parse(localStorage.getItem("crm_docpadrao_quitacao") || "{}"); } catch (e) {}
      const titleEl = document.getElementById("doc-quitacao-title");
      const corpoEl = document.getElementById("doc-quitacao-corpo");
      const docTitle = (titleEl && titleEl.value) || t["doc-quitacao-title"] || "INSTRUMENTO PARTICULAR DE QUITAÇÃO E NOTIFICAÇÃO";
      let corpo = (corpoEl && corpoEl.value) || t["doc-quitacao-corpo"] || (corpoEl && corpoEl.defaultValue) || "";
      if (typeof window.upgradeQuitacaoCorpo === "function") corpo = window.upgradeQuitacaoCorpo(corpo);
      // O cabeçalho "Título | Unidade" já sai acima do título; a linha do modelo duplicaria.
      corpo = corpo.replace(/^\s*(?:<[^>]+>\s*|[*_]+\s*)*t[ií]tulo\s*:[^\n]*\n*/i, "");
      if (!corpo) {
        alert("O modelo do termo de quitação não está preenchido. Salve-o em Configurações gerais → Documentos padrões.");
        return;
      }
      if (!(await this._garantirMatricula(ctx))) {
        this._avisoMatriculaSienge(ctx);
        return;
      }
      const pago = await this._valorPagoTitulo(ctx);
      if (!(pago > 0)) {
        alert("Não foi possível obter no Sienge o valor pago deste título. Tente de novo em instantes.");
        return;
      }
      const { legalBase, quadraLote, titulo, preambleText } = this._escDocBase(ctx, {});
      if (!preambleText || /NÃO CADASTRADO/i.test(String(preambleText))) {
        alert("Preâmbulo não cadastrado para o centro de custo deste contrato. Cadastre-o antes de gerar o termo.");
        return;
      }
      legalBase.PREAMBULO = String(preambleText).trim().replace(/[.;,\s]+$/, "");
      const pagoFmt = pago.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
      const pagoExt = typeof valorPorExtensoBRL === "function" ? valorPorExtensoBRL(pago) : "";
      // No termo, o "montante total" é o que o cliente efetivamente pagou, não o valor de tabela do contrato.
      legalBase.VALOR_QUITACAO = legalBase.VALOR_CONTRATO = pagoFmt;
      legalBase.VALOR_QUITACAO_EXTENSO = legalBase.VALOR_CONTRATO_EXTENSO = pagoExt;
      legalBase.CANAIS_ATENDIMENTO = modo === "aviso" && typeof window.quitacaoCanaisHtml === "function" ? window.quitacaoCanaisHtml() : "";
      const markup = typeof window.formatDocPadraoMarkup === "function" ? window.formatDocPadraoMarkup(corpo) : corpo;
      let filled = this._fillDocVars(markup, legalBase);
      if (typeof window.centerSimpleDocSignature === "function") filled = window.centerSimpleDocSignature(filled);
      if (modo === "aviso" && typeof window.applyQuitacaoRubrica === "function") filled = window.applyQuitacaoRubrica(filled);
      const codEmp = legalBase.CODIGO_EMPREENDIMENTO && legalBase.CODIGO_EMPREENDIMENTO !== "____" ? legalBase.CODIGO_EMPREENDIMENTO : "";
      const unidade = [codEmp, quadraLote].filter(Boolean).join(" - ");
      const topo = `<div style="font-family:'Times New Roman',serif;font-size:11pt;color:#111;margin:0 0 32px;">Título: ${this._escDoc(titulo)} | Unidade: ${this._escDoc(unidade || "____")}</div>
        <h2 style="font-family:Arial,Helvetica,sans-serif;text-align:center;color:#111;font-size:13pt;font-weight:bold;margin:0 0 30px;">${docTitle}</h2>`;
      // Cláusulas 1 a 3 na primeira página; a 4 e a assinatura na segunda.
      const corte = filled.search(/(^|\n)\s*(<(strong|b)[^>]*>\s*)?4\.\s/);
      const parte1 = corte > 0 ? filled.slice(0, corte) : filled;
      const parte2 = corte > 0 ? filled.slice(corte).replace(/^\s*\n+/, "") : "";
      const corpoCss = "font-family:'Times New Roman',serif;font-size:11pt;line-height:1.5;text-align:justify;white-space:pre-wrap;color:#111;";
      const paginas = [`${topo}<div class="qui-corpo" style="${corpoCss}">${parte1.replace(/\s+$/, "")}</div>`];
      if (parte2) paginas.push(`<div class="qui-corpo" style="${corpoCss}">${parte2}</div>`);
      const nome = (ctx.customer && ctx.customer.name) || ctx.sale.customerName || "";
      const fileName = typeof window.buildFichaPdfFilename === "function"
        ? window.buildFichaPdfFilename("Termo de quitação", { contrato: unidade, costCenterId: codEmp, titulo, nome })
        : "Termo de quitação | Título " + titulo + ".pdf";
      await this._baixarPaginasPdf(paginas, fileName);
    } catch (err) {
      console.error("Erro ao gerar termo de quitação", err);
      alert("Não foi possível gerar o termo de quitação. Verifique o modelo em Documentos padrões e tente de novo.");
    }
  },

  _matriculaDe(d) {
    return String((d && (d.legalRegistrationNumber || d.legalregistrationnumber)) || "").trim();
  },

  /**
   * O unitId da venda guarda o nome sem espaços ("04-25"), mas no Sienge a unidade pode se chamar "04- 25",
   * e a busca por nome não acha. Por isso vale primeiro o id da unidade do contrato.
   */
  async _localizarUnidadeSienge(sale, enterpriseId, unitName) {
    let id = sale && sale.siengeUnitId;
    let nomeReal = String((sale && sale.unitName) || "").trim();
    if (!id && sale && sale.id) {
      try {
        const sc = await this._siengeGet("/sales-contracts/" + encodeURIComponent(sale.id));
        const su = ((sc && sc.salesContractUnits) || []).find((u) => u.main === true) || ((sc && sc.salesContractUnits) || [])[0];
        if (su) {
          id = su.id;
          nomeReal = nomeReal || String(su.name || "").trim();
        }
      } catch (e) {}
    }
    if (id) return { id, name: nomeReal || unitName };
    if (!(window.SiengeApiService && SiengeApiService.getUnitDetails && enterpriseId)) return null;
    const chave = (s) => String(s || "").replace(/\s+/g, "").toUpperCase();
    const nomes = [nomeReal, unitName, String(unitName || "").replace(/-/g, "- ")].filter((n, i, a) => n && a.indexOf(n) === i);
    for (const nome of nomes) {
      const det = await SiengeApiService.getUnitDetails(enterpriseId, nome).catch(() => null);
      const lista = (det && det.results) || [];
      const hit = lista.find((u) => chave(u.name) === chave(unitName || nome));
      if (hit) return hit;
    }
    return null;
  },

  /** A busca de unidades por nome não traz matrícula nem dados do terreno; o GET /units/{id} traz. */
  async _carregarUnidadeCompleta(ctx) {
    if (ctx._unidadeCompleta) return ctx.unitDetails;
    const id = (ctx.unitDetails && ctx.unitDetails.id) || (ctx.unit && ctx.unit.id && !isNaN(ctx.unit.id) ? ctx.unit.id : "");
    if (id && !isNaN(id)) {
      try {
        const full = await this._siengeGet("/units/" + encodeURIComponent(id));
        if (full) {
          ctx.unitDetails = Object.assign({}, ctx.unitDetails || {}, full);
          ctx._unidadeCompleta = true;
        }
      } catch (e) {}
    }
    return ctx.unitDetails;
  },

  async _garantirMatricula(ctx) {
    if (this._matriculaDe(ctx.unitDetails)) return true;
    await this._carregarUnidadeCompleta(ctx);
    return !!this._matriculaDe(ctx.unitDetails);
  },

  /** Medidas e confrontações do cadastro da unidade no Sienge (frente, laterais, fundos e chanfro). */
  _confrontacoesLote(ud) {
    const src = (ud && (ud.landDetails || ud.landDetail)) || ud || {};
    const num = (v) => {
      const n = Number(String(v == null ? "" : v).replace(",", "."));
      return Number.isFinite(n) && n > 0 ? n : 0;
    };
    const metros = (n) => {
      const [i, d] = n.toFixed(2).split(".");
      return i.padStart(2, "0") + "," + d + " METROS";
    };
    const FEM = /^(RUA|AVENIDA|AV\.?|ALAMEDA|ESTRADA|RODOVIA|AREA|ÁREA|VIELA|PRACA|PRAÇA|TRAVESSA|VIA|RESERVA|FAIXA|GLEBA|QUADRA|PROPRIEDADE|CHACARA|CHÁCARA|FAZENDA|MATA|LINHA)\b/;
    const MASC = /^(LOTE|SISTEMA|LOTEAMENTO|IM[OÓ]VEL|TERRENO|C[OÓ]RREGO|RIO|PROLONGAMENTO|REMANESCENTE|CANTEIRO|ACESSO|CAMINHO|BOSQUE|LAGO|LIMITE|SÍTIO|SITIO|CONDOM[IÍ]NIO)\b/;
    const alvo = (ligacao, limite) => {
      const l = String(limite || "").trim().toUpperCase();
      if (!l) return "";
      if (/^(CONFRONTANDO|COM|PARA|PELA|PELO|DIVISA)\b/.test(l)) return " " + l;
      const art = /^LOTES\b/.test(l) ? "OS " : FEM.test(l) ? "A " : MASC.test(l) ? "O " : "";
      return " " + ligacao + " " + art + l;
    };
    const lados = [
      [src.front, src.frontLimit, "DE FRENTE", "PARA"],
      [src.leftSide, src.leftSideLimit, "PELO LADO ESQUERDO", "CONFRONTANDO COM"],
      [src.rightSide, src.rightSideLimit, "PELO LADO DIREITO", "CONFRONTANDO COM"],
      [src.back, src.backLimit, "PELOS FUNDOS", "CONFRONTANDO COM"],
      [src.chamfer, src.chamferLimit, "DE CHANFRO", "CONFRONTANDO COM"]
    ];
    return lados
      .filter(([m]) => num(m))
      .map(([m, lim, lado, ligacao]) => metros(num(m)) + " " + lado + alvo(ligacao, lim))
      .join("\n");
  },

  /** Prioridade: Observação da unidade no Sienge (a mesma da aba Vizinhos), depois os dados do terreno. */
  _localizacaoLote(ud, info) {
    const nota = String((ud && ud.note) || "").replace(/\r\n?/g, "\n").trim();
    if (nota) return { texto: nota, confrontacoes: true };
    const linhas = this._confrontacoesLote(ud);
    const areaNum = Number((ud && (ud.terrainArea || ud.privateArea || ud.Privatearea)) || info.area || 0);
    if (linhas) {
      let area = "";
      if (areaNum > 0) {
        const fmt = areaNum.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const ext = typeof numeroPorExtenso === "function" && Number.isInteger(areaNum) ? numeroPorExtenso(areaNum) : "";
        area = "\nPERFAZENDO A ÁREA DE " + fmt + " m²" + (ext ? " (" + String(ext).toUpperCase() + " METROS QUADRADOS)" : "") + ".";
      }
      return { texto: linhas + area, confrontacoes: true };
    }
    const areaStr = areaNum > 0 ? areaNum.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " m²" : "";
    const texto = [
      "Lote nº " + (info.lot || "____") + " da quadra " + (info.block || "____") + " do loteamento " + (info.empName || "____") + ",",
      "situado no município de " + (info.cidadeLote || "____") + ",",
      areaStr ? ("com área de " + areaStr + ".") : ""
    ].filter(Boolean).join(" ");
    return { texto, confrontacoes: false };
  },

  _avisoMatriculaSienge(ctx, documento) {
    let ov = document.getElementById("qui-matricula-modal");
    if (!ov) {
      ov = document.createElement("div");
      ov.id = "qui-matricula-modal";
      ov.style.cssText = "display:none;position:fixed;inset:0;z-index:2147483002;align-items:center;justify-content:center;background:rgba(12,41,29,0.55);padding:16px;";
      ov.innerHTML = `
        <div style="background:#fff;border-radius:12px;width:100%;max-width:880px;max-height:calc(100vh - 32px);overflow:auto;box-shadow:0 18px 40px rgba(0,0,0,0.22);padding:22px;">
          <div style="font-size:1rem;font-weight:800;color:#105436;margin-bottom:8px;">Matrícula não cadastrada no Sienge</div>
          <div id="qui-matricula-texto" style="font-size:0.92rem;color:#1e293b;line-height:1.5;"></div>
          <img src="assets/marca/sienge-matricula.png?v=3" alt="Sienge: Cadastro de Unidades, campo Matrícula" style="display:block;width:100%;margin-top:14px;border:1px solid #e2e8f0;border-radius:8px;">
          <div style="display:flex;justify-content:flex-end;margin-top:16px;">
            <button type="button" class="btn btn-primary" data-close="1">Entendi</button>
          </div>
        </div>`;
      document.body.appendChild(ov);
      ov.addEventListener("click", (e) => {
        if (e.target === ov || e.target.closest("[data-close]")) ov.style.display = "none";
      });
    }
    const unidade = this._formatUnidadeDoc(ctx);
    const texto = ov.querySelector("#qui-matricula-texto");
    if (texto) {
      texto.innerHTML = `A unidade <strong>${this._escDoc(unidade)}</strong> está sem matrícula no Sienge. Para gerar ${documento || "o termo de quitação"}, atualize o cadastro em <strong>Comercial → Gestão de Unidades → Unidades → Cadastro de Unidades → Editar → Matrícula</strong> (campo destacado em amarelo) e gere o documento de novo.`;
    }
    ov.style.display = "flex";
  },

  /** Traz os compradores do contrato de venda quando a lista da busca veio só com o titular. */
  async _garantirCompradoresContrato(ctx) {
    const sale = (ctx && ctx.sale) || {};
    const ja = (typeof window.salesContractPeople === "function") ? window.salesContractPeople(sale) : [];
    if (ja.length >= 2 || !sale.id) return;
    if (!(window.SiengeApiService && typeof SiengeApiService.getContractRaw === "function")) return;
    try {
      const raw = await SiengeApiService.getContractRaw(sale.id);
      const lista = raw && (raw.salesContractCustomers || raw.customers);
      if (!Array.isArray(lista) || !lista.length) return;
      sale.customers = lista;
      sale.salesContractCustomers = lista;
    } catch (e) {}
  },

  /**
   * Nomes do termo: todos os compradores do contrato e o cônjuge, se ainda não estiver na lista.
   * O percentual é o do conjunto (100% quando o casal compra junto), como na planilha.
   */
  _compradoresEscritura(ctx) {
    const sale = (ctx && ctx.sale) || {};
    const customer = (ctx && ctx.customer) || {};
    const people = (typeof window.salesContractPeople === "function") ? window.salesContractPeople(sale) : [];
    const nomes = [];
    const visto = new Set();
    const add = (nome) => {
      const n = String(nome || "").replace(/\s+/g, " ").trim();
      if (!n || /^n\/?d$/i.test(n) || n === "-" || n === "- X -") return;
      if (/^cliente\s+\d+$/i.test(n)) return;
      const k = n.toUpperCase();
      if (visto.has(k)) return;
      visto.add(k);
      nomes.push(k);
    };
    people.slice().sort((a, b) => (a.main === b.main ? 0 : (a.main ? -1 : 1))).forEach((p) => add(p.name));
    if (!nomes.length) add(customer.name || sale.customerName);
    const spouse = (typeof window.legalSpouseRecord === "function") ? window.legalSpouseRecord(customer) : null;
    if (spouse) add(spouse.name);
    const pcts = people.map((p) => Number(p.participationPercentage)).filter((n) => Number.isFinite(n) && n > 0);
    const soma = pcts.reduce((s, n) => s + n, 0);
    const pct = (soma > 0 && soma <= 100.01) ? (Math.round(soma * 100) / 100) : 100;
    const texto = !nomes.length
      ? "____"
      : (nomes.length === 1 ? nomes[0] : (nomes.slice(0, -1).join(", ") + " e " + nomes[nomes.length - 1]));
    const pctTxt = pct.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
    return { texto, pctLabel: " (" + pctTxt + "%)" };
  },

  /** Soma do que foi recebido no título (líquido de acréscimos e descontos), sem baixas de distrato. */
  async _valorPagoTitulo(ctx) {
    const sale = ctx.sale || {};
    const billId = String(sale.receivableBillId || (ctx.bill && (ctx.bill.id || ctx.bill.receivableBillId)) || "");
    const somar = (insts) => {
      let liq = 0, bruto = 0, achou = false;
      (insts || []).forEach((inst) => {
        (inst.receipts || []).forEach((rec) => {
          if (typeof window.isWriteOffReceipt === "function" && window.isWriteOffReceipt(rec)) return;
          achou = true;
          liq += Number(rec.netReceiptValue) || 0;
          bruto += (Number(rec.receiptValue) || 0) + (Number(rec.additionalValue) || 0) - (Number(rec.discountValue) || 0);
        });
      });
      if (!achou) return 0;
      return Math.round((liq > 0 ? liq : bruto) * 100) / 100;
    };
    let total = somar(ctx.adimplencia && ctx.adimplencia.installments);
    if (total > 0) return total;
    const customerId = sale.customerId || (ctx.bill && ctx.bill.customerId);
    if (customerId && window.SiengeApiService && typeof SiengeApiService.getCustomerFinancialStatements === "function") {
      try {
        const res = await SiengeApiService.getCustomerFinancialStatements(customerId);
        const bills = (res && res.results) ? res.results.flatMap((it) => it.billsReceivable || it.bills || []) : [];
        const db = bills.find((b) => String(b.billReceivableId) === billId || String(b.receivableBillId) === billId || String(b.id) === billId);
        total = somar(db && db.installments);
      } catch (e) {
        console.warn("[Relacionamento] valor pago indisponível", e);
      }
    }
    return total;
  },

  /** A4 retrato. O miolo entra como texto; a logo continua imagem. "N de M" no rodapé. */
  async _baixarPaginasPdf(paginas, fileName, opts) {
    opts = opts || {};
    if (!window.jspdf || typeof window.pintarElementoComoTextoPdf !== "function") throw new Error("Gerador de PDF indisponível.");
    const W = 794, H = 1123, PAD_X = 57, PAD_TOP = 38, PAD_BOTTOM = 64;
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF("p", "mm", "a4");
    if (typeof window.prepararFontesPdf === "function") await window.prepararFontesPdf(pdf);
    for (let i = 0; i < paginas.length; i++) {
      const page = document.createElement("div");
      page.style.cssText = `position:fixed;left:-13000px;top:0;width:${W}px;height:${H}px;background:#fff;box-sizing:border-box;padding:${PAD_TOP}px ${PAD_X}px ${PAD_BOTTOM}px;overflow:hidden;color:#111;`;
      page.innerHTML = `
        ${i === 0 ? `<div style="display:flex;justify-content:flex-end;margin-bottom:8px;"><img src="assets/marca/logo moura leite loteamentos.png" style="height:60px;object-fit:contain;"></div>` : ""}
        <div class="qui-pg">${paginas[i]}</div>
        <div style="position:absolute;right:${PAD_X}px;bottom:28px;font-family:'Times New Roman',serif;font-size:9pt;color:#111;">${i + 1} de ${paginas.length}</div>`;
      document.body.appendChild(page);
      try {
        await Promise.all(Array.from(page.querySelectorAll("img")).map((img) => img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; })));
        const area = page.querySelector(".qui-pg");
        const limite = H - PAD_BOTTOM - area.offsetTop;
        let pt = 11;
        const minPt = opts.umaPagina ? 9.5 : 9;
        while (area.scrollHeight > limite && pt > minPt) {
          pt -= 0.25;
          area.querySelectorAll(".qui-corpo").forEach((el) => { el.style.fontSize = pt + "pt"; });
        }
        this._justificarPagina(page);
        // Documento de página única: o que ainda sobrar é reduzido por inteiro (inclusive o quadro do tabelião).
        if (opts.umaPagina && area.scrollHeight > limite) {
          const s = Math.max(0.6, limite / area.scrollHeight);
          area.style.transformOrigin = "top left";
          area.style.transform = `scale(${s})`;
          area.style.width = (100 / s) + "%";
        }
        if (i > 0) pdf.addPage();
        window.pintarElementoComoTextoPdf(pdf, page, { pagina: true });
      } finally {
        page.remove();
      }
    }
    if (opts.retornar) return pdf;
    pdf.save(fileName || "documento.pdf");
  },

  _carregarPdfLib() {
    if (window.PDFLib) return Promise.resolve(window.PDFLib);
    if (this._pdfLibPromise) return this._pdfLibPromise;
    this._pdfLibPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js";
      s.onload = () => (window.PDFLib ? resolve(window.PDFLib) : reject(new Error("pdf-lib indisponível")));
      s.onerror = () => {
        this._pdfLibPromise = null;
        reject(new Error("Não consegui carregar o juntador de PDF."));
      };
      document.head.appendChild(s);
    });
    return this._pdfLibPromise;
  },

  /** Baixa do Sienge o PDF do extrato do título (pelo proxy, mesmo domínio). */
  async _extratoTituloPdfBytes(customerId, titulo) {
    if (!window.SiengeApiService || typeof SiengeApiService.getCustomerFinancialStatementsPdf !== "function") throw new Error("Extrato indisponível.");
    const res = await SiengeApiService.getCustomerFinancialStatementsPdf(customerId, titulo);
    const r0 = res && res.results && res.results[0];
    const url = r0 && (r0.urlReport || r0.value);
    if (!url) throw new Error("O Sienge não devolveu o extrato do título." + (res && res.erro ? " Sienge: " + String(res.erro).slice(0, 300) : ""));
    const resp = await fetch(`/api/proxy-download?url=${encodeURIComponent(url)}&filename=extrato.pdf`);
    if (!resp.ok) throw new Error("Falha ao baixar o extrato (" + resp.status + ").");
    return resp.arrayBuffer();
  },

  /** Um arquivo só: as páginas do documento gerado e, em seguida, as do extrato do Sienge. */
  async _juntarComExtrato(pdf, extratoBytes, fileName) {
    const { PDFDocument } = await this._carregarPdfLib();
    const out = await PDFDocument.load(pdf.output("arraybuffer"));
    const ext = await PDFDocument.load(extratoBytes, { ignoreEncryption: true });
    const pages = await out.copyPages(ext, ext.getPageIndices());
    pages.forEach((p) => out.addPage(p));
    const bytes = await out.save();
    const blob = new Blob([bytes], { type: "application/pdf" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = fileName || "documento.pdf";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    return bytes;
  },

  _docCfg(kind) {
    const map = {
      terceiros: { p: "ter", title: "Autorização de terceiros", storage: "crm_docpadrao_terceiros", titleId: "doc-terceiros-title", corpoId: "doc-terceiros-corpo", defaultTitle: "AUTORIZAÇÃO DE TERCEIROS" },
      vencimento: { p: "ven", title: "Alteração de vencimento", storage: "crm_docpadrao_vencimento", titleId: "doc-vencimento-title", corpoId: "doc-vencimento-corpo", defaultTitle: "ALTERAÇÃO DE VENCIMENTO" },
      quitacao: { p: "qui", title: "Termo de quitação", storage: "crm_docpadrao_quitacao", titleId: "doc-quitacao-title", corpoId: "doc-quitacao-corpo", defaultTitle: "INSTRUMENTO PARTICULAR DE QUITAÇÃO E NOTIFICAÇÃO" },
      aditamento: { p: "adi", title: "Aditamento contratual", storage: "crm_docpadrao_aditamento", titleId: "doc-aditamento-title", corpoId: "doc-aditamento-corpo", defaultTitle: "TERMO DE ADITAMENTO CONTRATUAL" }
    };
    return map[kind] || map.terceiros;
  },

  _docEl(kind, suffix) {
    return document.getElementById(this._docCfg(kind).p + suffix);
  },

  _setDocExtraCard(kind, show) {
    const extra = this._docEl(kind, "-terceiro-card");
    if (extra) extra.style.display = show ? "block" : "";
  },

  _docFilterEl(kind, campo) {
    if (kind === "escritura") return document.getElementById("esc-filter-" + campo);
    return this._docEl(kind, "-filter-" + campo);
  },

  _travarFiltrosDoc(kind, campo) {
    if (RelacionamentoState[kind + "FromGestao"] || RelacionamentoState[kind + "FiltroLock"] === "gestao") {
      this._travarFiltrosDocOrigem(kind);
      return;
    }
    RelacionamentoState[kind + "FiltroLock"] = campo;
    ["titulo", "contrato", "nome"].forEach((k) => {
      const el = this._docFilterEl(kind, k);
      if (!el) return;
      if (k === campo) {
        el.disabled = false;
        el.readOnly = false;
      } else {
        el.disabled = true;
        el.readOnly = true;
        el.value = "";
      }
    });
    if (campo !== "nome") {
      const dd = kind === "escritura"
        ? document.getElementById("esc-nome-dropdown")
        : this._docEl(kind, "-nome-dropdown");
      if (dd) {
        dd.style.display = "none";
        dd.innerHTML = "";
      }
    }
  },

  _travarFiltrosDocOrigem(kind, valores) {
    valores = valores || {};
    RelacionamentoState[kind + "FiltroLock"] = "gestao";
    RelacionamentoState[kind + "FromGestao"] = true;
    const map = {
      titulo: valores.titulo != null ? String(valores.titulo) : null,
      contrato: valores.contrato != null ? String(valores.contrato) : null,
      nome: valores.nome != null ? String(valores.nome) : null
    };
    ["titulo", "contrato", "nome"].forEach((k) => {
      const el = this._docFilterEl(kind, k);
      if (!el) return;
      if (map[k] != null && map[k] !== "") el.value = map[k];
      el.disabled = true;
      el.readOnly = true;
    });
    const dd = kind === "escritura"
      ? document.getElementById("esc-nome-dropdown")
      : this._docEl(kind, "-nome-dropdown");
    if (dd) {
      dd.style.display = "none";
      dd.innerHTML = "";
    }
  },

  _liberarFiltrosDoc(kind) {
    RelacionamentoState[kind + "FiltroLock"] = null;
    RelacionamentoState[kind + "FromGestao"] = null;
    ["titulo", "contrato", "nome"].forEach((k) => {
      const el = this._docFilterEl(kind, k);
      if (!el) return;
      el.disabled = false;
      el.readOnly = false;
    });
  },

  onDocFilterInput(kind, campo) {
    const el = this._docFilterEl(kind, campo);
    if (!el) return;
    if (RelacionamentoState[kind + "FromGestao"] || RelacionamentoState[kind + "FiltroLock"] === "gestao") {
      this._travarFiltrosDocOrigem(kind);
      return;
    }
    if (campo === "titulo") el.value = String(el.value || "").replace(/[^0-9]/g, "");
    const lock = RelacionamentoState[kind + "FiltroLock"];
    if (lock && lock !== campo) {
      el.value = "";
      return;
    }
    if (String(el.value || "").trim()) this._travarFiltrosDoc(kind, campo);
    if (campo === "nome") {
      if (kind === "escritura") this.sugerirNomeEscritura(el.value);
      else this.sugerirNomeDoc(kind, el.value);
    }
  },

  _docSetResults(kind, html, carregando) {
    const el = this._docEl(kind, "-search-results");
    if (el) el.innerHTML = html;
    const st = document.getElementById(this._docCfg(kind).p + "-modal-status");
    if (st) st.innerHTML = carregando && (kind === "terceiros" || kind === "vencimento") ? "" : html;
    if (window.lucide) lucide.createIcons();
  },

  sugerirNomeDoc(kind, query) {
    if (RelacionamentoState[kind + "FromGestao"] || RelacionamentoState[kind + "FiltroLock"] === "gestao") return;
    window.SelectedDynamicCustomerId = null;
    window.SelectedDynamicCustomerName = null;
    const dd = this._docEl(kind, "-nome-dropdown");
    if (!dd) return;
    const normalizeStr = (str) => str ? String(str).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "") : "";
    const qNorm = normalizeStr(query);
    if (!qNorm || !window.GlobalCustomerCache || !window.GlobalCustomerCache.data) {
      dd.style.display = "none";
      dd.innerHTML = "";
      return;
    }
    const terms = qNorm.split(" ").filter((t) => t);
    const matches = window.GlobalCustomerCache.data.filter((c) => {
      const cName = normalizeStr(c.name);
      return terms.every((term) => cName.includes(term));
    });
    const scoped = (typeof window.filterCustomersToAssignedPortfolio === "function"
      ? window.filterCustomersToAssignedPortfolio(matches)
      : matches).slice(0, 12);
    if (!scoped.length) {
      dd.style.display = "none";
      return;
    }
    dd.innerHTML = "";
    scoped.forEach((c) => {
      const item = document.createElement("div");
      item.style.cssText = "padding:8px 12px;cursor:pointer;font-size:0.85rem;border-bottom:1px solid #f3f4f6;";
      item.textContent = (c.id ? c.id + " - " : "") + (c.name || "");
      item.onmouseover = () => { item.style.background = "#f0fdf4"; };
      item.onmouseout = () => { item.style.background = "#fff"; };
      item.onmousedown = (ev) => {
        ev.preventDefault();
        const input = this._docEl(kind, "-filter-nome");
        if (input) input.value = c.name || "";
        window.SelectedDynamicCustomerId = c.id;
        window.SelectedDynamicCustomerName = c.name;
        dd.style.display = "none";
        this._travarFiltrosDoc(kind, "nome");
        this.buscarDocSimples(kind);
      };
      dd.appendChild(item);
    });
    dd.style.display = "block";
  },

  limparDocSimples(kind) {
    this._docSeq = this._docSeq || {};
    this._docSeq[kind] = (this._docSeq[kind] || 0) + 1;
    RelacionamentoState[kind] = null;
    RelacionamentoState[kind + "Matches"] = [];
    if (kind === "terceiros") {
      RelacionamentoState.terceiroClienteId = null;
      RelacionamentoState.terceiroClienteName = null;
      this._lockTerceiroDocs(false);
    }
    this._docSearchBusy = null;
    this._docSearchAgain = null;
    window.SelectedDynamicCustomerId = null;
    window.SelectedDynamicCustomerName = null;
    window.SelectedDynamicCustomerDoc = null;
    const card = this._docEl(kind, "-doc-card");
    if (card) card.style.display = "none";
    this._setDocExtraCard(kind, false);
    const custCard = this._docEl(kind, "-customer-card");
    if (custCard) custCard.style.display = "none";
    const custInfo = this._docEl(kind, "-customer-info");
    if (custInfo) custInfo.innerHTML = "";
    this._docSetResults(kind, "");
    this._liberarFiltrosDoc(kind);
    ["-filter-titulo", "-filter-contrato", "-filter-nome", "-nome", "-rg", "-cpf", "-fone", "-dia", "-data-original"].forEach((suf) => {
      const el = this._docEl(kind, suf);
      if (el) el.value = "";
    });
    const preview = this._docEl(kind, "-preview");
    if (preview) preview.textContent = "";
    const dd = this._docEl(kind, "-nome-dropdown");
    if (dd) dd.style.display = "none";
    if (kind === "quitacao") {
      RelacionamentoState.quitacaoAutoGerar = false;
      const st = document.getElementById("qui-quitado-status");
      if (st) st.innerHTML = "";
    }
    if (kind === "vencimento") {
      this._setVencimentoBloqueado(false);
      const orig = document.getElementById("ven-data-original");
      if (orig) {
        orig.removeAttribute("min");
        orig.removeAttribute("max");
      }
      this._popularOpcoesDiaVencimento();
    }
    if (kind === "aditamento" && typeof this._adiLimpar === "function") this._adiLimpar();
    const terDd = document.getElementById("ter-terceiro-dropdown");
    if (kind === "terceiros" && terDd) {
      terDd.style.display = "none";
      terDd.innerHTML = "";
    }
  },

  atualizarPreviewVencimento() {
    const adimpl = RelacionamentoState.vencimento && RelacionamentoState.vencimento.adimplencia;
    if (adimpl && adimpl.adimplente === false) return;
    this._garantirDataOriginalNaJanela();
    const computed = this._calcularNovoVencimento();
    this._atualizarBtnGerarVencimento();
    const el = document.getElementById("ven-preview");
    if (!el) return;
    if (!computed) {
      el.textContent = "";
      return;
    }
    el.textContent = "O vencimento passará de " + computed.originalBr + " para " + computed.novoBr + " (" + computed.novoExt + "). A parcela do mês atual não é alterada.";
  },

  _calcularNovoVencimento() {
    const dia = parseInt(document.getElementById("ven-dia")?.value, 10);
    const orig = document.getElementById("ven-data-original")?.value || "";
    if (!this._diasVencimentoPermitidos().includes(dia) || !orig) return null;
    if (dia === this._diaOriginalVencimento()) return null;
    const key = typeof window.promiseDateKey === "function" ? window.promiseDateKey(orig) : orig.slice(0, 10);
    if (!this._isoInJanelaVencimento(key)) return null;
    const parts = key.split("-");
    if (parts.length !== 3) return null;
    const y = Number(parts[0]);
    const m = Number(parts[1]);
    const last = new Date(y, m, 0).getDate();
    const day = Math.min(dia, last);
    const iso = y + "-" + String(m).padStart(2, "0") + "-" + String(day).padStart(2, "0");
    const originalBr = parts[2] + "/" + parts[1] + "/" + parts[0];
    const novoBr = String(day).padStart(2, "0") + "/" + String(m).padStart(2, "0") + "/" + y;
    const novoExt = typeof window.dataPorExtenso === "function" ? window.dataPorExtenso(iso) : novoBr;
    const diaExt = typeof numeroPorExtenso === "function" ? numeroPorExtenso(dia) : String(dia);
    return { originalBr, novoBr, novoExt, dia, diaExt: String(diaExt || "").toUpperCase() };
  },

  async buscarDocSimples(kind, opts) {
    opts = opts || {};
    if (this._docSearchBusy === kind) {
      this._docSearchAgain = kind;
      return;
    }
    const titulo = (this._docEl(kind, "-filter-titulo")?.value || "").replace(/\D/g, "");
    const contrato = (this._docEl(kind, "-filter-contrato")?.value || "").trim();
    const nome = (this._docEl(kind, "-filter-nome")?.value || "").trim();
    if (!titulo && !contrato && !nome && !window.SelectedDynamicCustomerId) {
      if (!opts.quiet) alert("Informe o título, o contrato ou o nome do cliente.");
      return;
    }
    if (!RelacionamentoState[kind + "FiltroLock"]) {
      if (titulo) this._travarFiltrosDoc(kind, "titulo");
      else if (contrato) this._travarFiltrosDoc(kind, "contrato");
      else if (nome) this._travarFiltrosDoc(kind, "nome");
    }
    this._docSearchBusy = kind;
    this._docSetResults(kind, this._docLoadingHtml("Consultando contrato na Sienge..."), true);
    const card = this._docEl(kind, "-doc-card");
    if (card) card.style.display = "none";
    this._setDocExtraCard(kind, false);
    RelacionamentoState[kind] = null;

    try {
      let customerId = null;
      let hintBill = null;
      let hintContract = null;

      if (titulo) {
        const local = this._docFindLocalSale(titulo);
        if (local && local.customerId) {
          RelacionamentoState[kind + "Matches"] = [local];
          await this.selecionarDocSimples(kind, 0);
          return;
        }
        try {
          hintBill = await this._siengeGet("/accounts-receivable/receivable-bills/" + encodeURIComponent(titulo));
        } catch (e) {
          const fallback = this._docFindLocalSale(titulo);
          if (fallback && fallback.customerId) {
            RelacionamentoState[kind + "Matches"] = [fallback];
            await this.selecionarDocSimples(kind, 0);
            return;
          }
          throw e;
        }
        const bType = String(hintBill.documentId || "").trim().toUpperCase();
        if (bType && bType !== "CT" && bType !== "CTCV") {
          throw new Error("O título " + titulo + " não é do tipo CT.");
        }
        customerId = hintBill.customerId;
      } else if (contrato) {
        hintContract = await window.findSalesContractExact(contrato, (p) => this._siengeGet(p));
        if (!hintContract) throw new Error("Contrato não encontrado: " + contrato);
        customerId = hintContract.customerId
          || hintContract.customer?.id
          || hintContract.salesContractCustomers?.[0]?.id
          || hintContract.salesContractCustomers?.[0]?.customerId;
        if (!customerId && hintContract.receivableBillId) {
          hintBill = await this._siengeGet("/accounts-receivable/receivable-bills/" + hintContract.receivableBillId);
          customerId = hintBill.customerId;
        }
        if (!customerId) throw new Error("Não foi possível identificar o cliente deste contrato.");
      } else {
        customerId = window.SelectedDynamicCustomerId;
        if (!customerId && window.GlobalCustomerCache && window.GlobalCustomerCache.data) {
          const normalizeStr = (str) => str ? String(str).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "") : "";
          const terms = normalizeStr(nome).split(" ").filter((t) => t);
          const match = window.GlobalCustomerCache.data.find((c) => {
            const cName = normalizeStr(c.name);
            return terms.every((term) => cName.includes(term));
          });
          if (match) customerId = match.id;
        }
        if (!customerId) throw new Error("Cliente não encontrado. Selecione um nome da lista ou use título/contrato.");
      }

      let matches = [];
      if (hintBill && customerId) {
        matches = [this._docSaleFromBill(hintBill, titulo, customerId)].filter(Boolean);
      }
      if (!matches.length) {
        try {
          const sales = (window.SiengeApiService && typeof SiengeApiService.getSales === "function")
            ? await SiengeApiService.getSales(customerId)
            : [];
          matches = Array.isArray(sales) ? sales.slice() : [];
        } catch (e) {
          if (!matches.length) throw e;
        }
      }
      if (titulo && matches.length > 1) {
        const filtered = matches.filter((s) => String(s.receivableBillId) === String(titulo) || String(s.id) === String(titulo));
        if (filtered.length) matches = filtered;
      }
      if (contrato) {
        const filtered = matches.filter((s) => String(s.id) === String(contrato) || String(s.contractNumber) === String(contrato) || String(s.number) === String(contrato));
        if (filtered.length) matches = filtered;
      }
      if (!matches.length && hintBill) {
        matches = [this._docSaleFromBill(hintBill, titulo, customerId)].filter(Boolean);
      }
      if (!matches.length) throw new Error("Nenhum contrato encontrado para este cliente.");

      RelacionamentoState[kind + "Matches"] = matches;
      if (matches.length === 1) {
        await this.selecionarDocSimples(kind, 0);
        return;
      }
      const rows = matches.map((s, idx) => {
        const quadraLote = String(s.unitId || "").split("-").slice(2).join("-") || "—";
        const valor = Number(s.contractValue || s.updatedContractValue || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
        return `<tr>
          <td>${s.receivableBillId || "—"}</td>
          <td>${s.id || "—"}</td>
          <td>${quadraLote}</td>
          <td>${s.status || "—"}</td>
          <td>${valor}</td>
          <td><button type="button" class="btn btn-outline" onclick="RelacionamentoApp.selecionarDocSimples('${kind}', ${idx})">Selecionar</button></td>
        </tr>`;
      }).join("");
      this._docSetResults(kind, `
        <p style="font-size:0.9rem;color:#475569;margin:0 0 8px;">Vários contratos encontrados. Escolha um:</p>
        <div class="table-responsive"><table class="data-table">
          <thead><tr><th>Título</th><th>Contrato</th><th>Unidade</th><th>Status</th><th>Valor</th><th></th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>`);
    } catch (err) {
      console.error(err);
      const busy = this._siengeBusy(err);
      if (busy && titulo && !opts.retried) {
        this._docSetResults(kind, `<div style="padding:12px;color:#92400e;">A Sienge está ocupada no momento. Nova tentativa em alguns segundos...</div>`, true);
        await new Promise((r) => setTimeout(r, 4000));
        return this.buscarDocSimples(kind, { quiet: true, retried: true });
      }
      const friendly = busy
        ? "A Sienge está ocupada no momento (muitas consultas). Aguarde uns segundos e busque de novo."
        : (err.message || "Erro ao buscar.");
      this._docSetResults(kind, `<div style="padding:12px;color:#b91c1c;">${friendly}</div>`);
    } finally {
      this._docSearchBusy = null;
      if (this._docSearchAgain === kind) {
        this._docSearchAgain = null;
        setTimeout(() => this.buscarDocSimples(kind, { quiet: true }), 50);
      }
    }
  },

  buscarSeCamposPreenchidos(kind) {
    const titulo = (this._docEl(kind, "-filter-titulo")?.value || "").replace(/\D/g, "");
    const contrato = (this._docEl(kind, "-filter-contrato")?.value || "").trim();
    const nome = (this._docEl(kind, "-filter-nome")?.value || "").trim();
    if (!titulo && !contrato && !nome && !window.SelectedDynamicCustomerId) return;
    this.buscarDocSimples(kind, { quiet: true });
  },

  preencherEBuscarDocSimples(kind, dados) {
    dados = dados || {};
    const titulo = dados.titulo && String(dados.titulo) !== "—" ? String(dados.titulo).replace(/\D/g, "") || String(dados.titulo) : "";
    const contrato = dados.contrato ? String(dados.contrato).trim() : "";
    const nome = dados.nome ? String(dados.nome).trim() : "";
    this._travarFiltrosDocOrigem(kind, { titulo, contrato, nome });
    if (dados.customerId) {
      window.SelectedDynamicCustomerId = dados.customerId;
      window.SelectedDynamicCustomerName = nome || window.SelectedDynamicCustomerName;
    }
    this._docSearchBusy = null;
    this._docSearchAgain = null;
    if (dados.customerId && (titulo || contrato || dados.contractId)) {
      const seeded = this._docSaleFromGestao(dados, titulo, contrato, nome);
      RelacionamentoState[kind + "Matches"] = [seeded];
      return this.selecionarDocSimples(kind, 0);
    }
    return this.buscarDocSimples(kind, { quiet: true });
  },

  _docSaleFromGestao(dados, titulo, contrato, nome) {
    const t = String(titulo || "").replace(/\D/g, "");
    const local = t ? this._docFindLocalSale(t) : null;
    if (local && String(local.customerId) === String(dados.customerId)) {
      return Object.assign({}, local, {
        contractNumber: local.contractNumber || contrato,
        customerName: local.customerName || nome
      });
    }
    const unitLabel = String(dados.unidade || "").trim();
    let empId = "";
    let ql = "";
    const m = unitLabel.match(/^(\d+)\s*[-–]?\s*(.+)$/);
    if (m) {
      empId = m[1];
      ql = String(m[2] || "").replace(/\s+/g, "");
    } else if (unitLabel) {
      ql = unitLabel.replace(/\s+/g, "");
    }
    return {
      id: dados.contractId || contrato || t,
      customerId: dados.customerId,
      customerName: nome,
      receivableBillId: t || dados.titulo,
      enterpriseId: empId || undefined,
      unitId: ql ? ("U-" + (empId || "0") + "-" + ql.replace(/\s+/g, "")) : undefined,
      unitName: ql || unitLabel,
      empName: dados.empreendimento || "",
      contractNumber: contrato,
      number: contrato,
      status: "Ativo",
      customers: []
    };
  },

  async selecionarDocSimples(kind, idx) {
    let sale = (RelacionamentoState[kind + "Matches"] || [])[idx];
    if (!sale) return;
    this._docSeq = this._docSeq || {};
    const seq = this._docSeq[kind] || 0;
    const stale = () => (this._docSeq[kind] || 0) !== seq;
    this._docSetResults(kind, this._docLoadingHtml("Carregando dados do lote e do contrato..."), true);
    try {
      const customerId = sale.customerId;
      const t0 = Date.now();
      const unitParts = String(sale.unitId || "").split("-");
      const unitName = unitParts.slice(2).join("-");
      const enterpriseId = sale.enterpriseId || sale.costCenterId || unitParts[1];
      // As consultas ao Sienge que não dependem umas das outras rodam juntas (antes iam uma a uma, e o
      // contrato era buscado duas vezes): cliente (+ qualificação), unidade, título e contrato.
      const custP = (async () => {
        let customer = { id: customerId, name: sale.customerName || sale.name || "" };
        try {
          if (window.SiengeApiService && SiengeApiService.getCustomer) {
            const full = await SiengeApiService.getCustomer(customerId);
            if (full) customer = full;
          }
        } catch (e) {
          console.warn("[Relacionamento] cliente indisponível, seguindo com dados locais", e);
        }
        try {
          if (typeof window.enrichCustomerForLegalDocs === "function") {
            customer = await window.enrichCustomerForLegalDocs(customer);
          }
          // Título com mais de um cliente: todos qualificados e assinando a autorização.
          if (typeof window.legalDocAnexarCompradores === "function") {
            customer = await window.legalDocAnexarCompradores(customer, sale);
          }
        } catch (e) {}
        return customer;
      })();
      const unitP = (async () => {
        let u = (typeof AppState !== "undefined" && AppState.units && AppState.units[sale.unitId]) || null;
        if (!u && window.SiengeApiService && SiengeApiService.getUnit) {
          u = await SiengeApiService.getUnit(sale.unitId).catch(() => null);
        }
        return u;
      })();
      const billP = sale.receivableBillId
        ? this._siengeGet("/accounts-receivable/receivable-bills/" + encodeURIComponent(sale.receivableBillId)).catch(() => null)
        : Promise.resolve(null);
      const scP = sale.id ? this._siengeGet("/sales-contracts/" + encodeURIComponent(sale.id)).catch(() => null) : Promise.resolve(null);
      const [customer, unit0, bill, sc] = await Promise.all([custP, unitP, billP, scP]);
      const unit = unit0 || { id: sale.unitId, block: "N/D", lot: "N/D", area: 0 };
      let unitDetails = null;
      if (sc) {
        sale = Object.assign({}, sale, {
          contractNumber: sale.contractNumber || sc.contractNumber || sc.number,
          number: sale.number || sc.number || sc.contractNumber,
          salesContractCustomers: sale.salesContractCustomers || sc.salesContractCustomers,
          customers: sale.customers || sc.salesContractCustomers || sale.customers,
          receivableBillId: sale.receivableBillId || sc.receivableBillId,
          saleDate: sale.saleDate || sc.contractDate,
          contractValue: sale.contractValue || sc.totalSellingValue || sc.value,
          interestPercentage: sale.interestPercentage != null ? sale.interestPercentage : sc.interestPercentage,
          paymentConditions: sale.paymentConditions || sc.paymentConditions,
          situation: sale.situation || sc.situation,
          cancellationDate: sale.cancellationDate || sc.cancellationDate
        });
        const su = (sc.salesContractUnits || []).find((u) => u.main === true) || (sc.salesContractUnits || [])[0] || {};
        if (su.id) unitDetails = { id: su.id, name: String(sale.unitName || su.name || "").trim() || unitName };
      }
      if (!unitDetails) {
        // Sem a unidade no contrato: procura por nome no empreendimento (sem buscar o contrato de novo).
        unitDetails = await this._localizarUnidadeSienge(Object.assign({}, sale, { id: sc ? null : sale.id }), enterpriseId, unitName);
      }
      console.info("[Relacionamento] contrato carregado em " + ((Date.now() - t0) / 1000).toFixed(1) + "s");
      const block = unit.block && unit.block !== "N/D" ? unit.block : (unitName.split("-")[0] || "");
      const lot = unit.lot && unit.lot !== "N/D" ? unit.lot : (unitName.split("-").slice(1).join("-") || unitName);
      const cidadeLote = window.resolveCidadeLoteamento ? window.resolveCidadeLoteamento(unit, sale) : "";
      let empName = (window.resolveLoteamentoName ? window.resolveLoteamentoName(unit, sale) : "") || sale.empName || "";
      if (typeof window.stripCidadeEmpreendimento === "function") {
        empName = window.stripCidadeEmpreendimento(String(empName).replace(/^(?:\d+\s*-\s*)+/, ""), enterpriseId, cidadeLote);
      }
      if (typeof window.rememberContractBuyers === "function") window.rememberContractBuyers(sale);
      if (stale()) return;
      RelacionamentoState[kind] = { customer, sale, unit, unitDetails, bill, empName, cidadeLote, block, lot };
      const adimplencia = await this._avaliarAdimplencia(sale, bill);
      if (stale()) return;
      RelacionamentoState[kind].adimplencia = adimplencia;
      const contratoLabel = this._formatContratoDoc(sale, bill);
      RelacionamentoState[kind].contratoLabel = contratoLabel;
      const custInfo = this._docEl(kind, "-customer-info");
      if (custInfo) custInfo.innerHTML = this._docDadosClienteHtml(customer, sale);
      const custCard = this._docEl(kind, "-customer-card");
      if (custCard) custCard.style.display = "block";
      const resumo = this._docEl(kind, "-contrato-resumo");
      if (resumo) resumo.innerHTML = this._docContratoHtml(RelacionamentoState[kind]);
      const card = this._docEl(kind, "-doc-card");
      if (card) card.style.display = "block";
      this._setDocExtraCard(kind, true);
      if (kind === "terceiros") this._atualizarBtnGerarTerceiro();
      if (window.lucide) lucide.createIcons();
      this._docSetResults(kind, "");
      if (kind === "vencimento") {
        RelacionamentoState[kind].installments = adimplencia.installments || [];
        const bloqueio = this._motivoBloqueioVencimento(RelacionamentoState[kind]);
        if (bloqueio) {
          RelacionamentoState[kind].bloqueio = bloqueio;
          this._setVencimentoBloqueado(true, bloqueio);
        } else {
          this._setVencimentoBloqueado(!adimplencia.adimplente, adimplencia.label);
        }
        if (!bloqueio && adimplencia.adimplente) {
          const diaEl = document.getElementById("ven-dia");
          if (diaEl) diaEl.value = "";
          this._aplicarJanelaCalendarioVencimento(RelacionamentoState[kind].installments);
          this.atualizarPreviewVencimento();
        }
      }
      if (kind === "quitacao") await this._prepararQuitacao(RelacionamentoState[kind]);
      if (kind === "aditamento" && typeof this._adiPreparar === "function") {
        RelacionamentoState[kind].installments = adimplencia.installments || [];
        this._adiPreparar(RelacionamentoState[kind]);
      }
      if (RelacionamentoState[kind + "FromGestao"]) this._travarFiltrosDocOrigem(kind);
    } catch (err) {
      console.error(err);
      if (stale()) return;
      this._docSetResults(kind, `<div style="padding:12px;color:#b91c1c;">${err.message || "Não foi possível carregar o contrato."}</div>`);
      if (RelacionamentoState[kind + "FromGestao"]) this._travarFiltrosDocOrigem(kind);
    }
  },

  async gerarDocSimplesPdf(kind) {
    const cfg = this._docCfg(kind);
    const ctx = RelacionamentoState[kind];
    if (!ctx || !ctx.sale) {
      alert("Busque e selecione um contrato antes de gerar o documento.");
      return;
    }
    if (kind === "terceiros") {
      const missing = this._camposTerceiroFaltando();
      if (missing.length) {
        alert("Preencha todos os campos do terceiro autorizado: " + missing.join(", ") + ".");
        const firstId = !this._valorTerceiro("ter-nome") ? "ter-nome"
          : !this._valorTerceiro("ter-rg") ? "ter-rg"
          : (this._valorTerceiro("ter-cpf").replace(/\D/g, "").length !== 11 && this._valorTerceiro("ter-cpf").replace(/\D/g, "").length !== 14) ? "ter-cpf"
          : "ter-fone";
        document.getElementById(firstId)?.focus();
        this._atualizarBtnGerarTerceiro();
        return;
      }
    }
    if (kind === "vencimento") {
      const bloqueio = this._motivoBloqueioVencimento(ctx);
      if (bloqueio) {
        alert("Não é possível alterar o vencimento: " + bloqueio + ".");
        return;
      }
      const adimpl = RelacionamentoState.vencimento && RelacionamentoState.vencimento.adimplencia;
      if (adimpl && adimpl.adimplente === false) {
        alert("Não é possível alterar o vencimento: " + (adimpl.label || "o cliente possui parcelas vencidas") + ".");
        return;
      }
      if (!this._garantirDataOriginalNaJanela()) {
        alert("A alteração só vale a partir da parcela do mês seguinte. Não é permitida data no mês atual nem carência em meses posteriores.");
        return;
      }
      const computed = this._calcularNovoVencimento();
      if (!computed) {
        alert("Informe um novo dia de vencimento diferente do dia original (10, 15 ou 20).");
        return;
      }
    }
    try {
      let t = {};
      try { t = JSON.parse(localStorage.getItem(cfg.storage) || "{}"); } catch (e) {}
      const titleEl = document.getElementById(cfg.titleId);
      const corpoEl = document.getElementById(cfg.corpoId);
      await this._sincronizarModeloDoc(cfg);
      try { t = JSON.parse(localStorage.getItem(cfg.storage) || "{}"); } catch (e) {}
      const titleSalvo = t[cfg.titleId];
      const docTitle = (titleEl && titleEl.value && (titleEl.value !== titleEl.defaultValue || !titleSalvo) ? titleEl.value : titleSalvo) || cfg.defaultTitle;
      let corpo = this._resolveDocCorpo(cfg, corpoEl);
      if (!corpo) {
        alert("O modelo não está preenchido. Salve-o em Configurações gerais → Documentos padrões.");
        return;
      }
      const { customer, sale, unit, bill, empName, cidadeLote, block, lot } = ctx;
      const unitName = String(sale.unitId || "").split("-").slice(2).join("-");
      const quadra = block || unit.block || unitName.split("-")[0] || "____";
      const lote = lot || unit.lot || unitName.split("-").slice(1).join("-") || unitName || "____";
      const titulo = sale.receivableBillId || bill?.id || sale.id || "____";
      const contratoLabel = (ctx.contratoLabel || this._formatContratoDoc(sale, bill));
      const saleDateRaw = sale.saleDate || sale.contractDate || bill?.issueDate;
      let saleDateStr = "____";
      if (saleDateRaw) {
        const iso = String(saleDateRaw).slice(0, 10);
        saleDateStr = /^\d{4}-\d{2}-\d{2}/.test(iso)
          ? iso.split("-").reverse().join("/")
          : new Date(String(saleDateRaw).slice(0, 10) + "T12:00:00").toLocaleDateString("pt-BR");
      }
      const dateExt = new Date().toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });
      const maskCpf = (val) => this._docFmtCpfCnpj(val) || "";
      const extraMap = {
        QUADRA: quadra,
        LOTE: lote,
        TITULO: titulo,
        UNIDADE: this._formatUnidadeDoc(ctx),
        UNIDADE_NOME: this._quadraLoteLabel(ctx) || unitName || "____",
        CODIGO_EMPREENDIMENTO: this._codigoEmpreendimentoDoc(ctx) || "____",
        NUM_CONTRATO: (contratoLabel && contratoLabel !== "—") ? contratoLabel : (sale.contractNumber || sale.number || "____"),
        NUMERO_CONTRATO: (contratoLabel && contratoLabel !== "—") ? contratoLabel : (sale.contractNumber || sale.number || "____"),
        CIDADE_ATUAL: cidadeLote || "Botucatu",
        DATA_HOJE: new Date().toLocaleDateString("pt-BR"),
        NOME_TERCEIRO: String(document.getElementById("ter-nome")?.value || "").trim().toUpperCase() || "________________",
        RG_TERCEIRO: (document.getElementById("ter-rg")?.value || "").trim() || "________________",
        CPF_TERCEIRO: maskCpf((document.getElementById("ter-cpf")?.value || "").trim()) || "________________",
        TELEFONE_TERCEIRO: this._docFmtPhoneDigits((document.getElementById("ter-fone")?.value || "").trim()) || "________________"
      };
      if (kind === "vencimento") {
        const computed = this._calcularNovoVencimento();
        extraMap.DIA_NOVO_VENCIMENTO = String(computed.dia).padStart(2, "0");
        extraMap.DIA_NOVO_VENCIMENTO_EXTENSO = computed.diaExt;
        extraMap.DATA_VENCIMENTO_ORIGINAL = computed.originalBr;
        extraMap.DATA_NOVO_VENCIMENTO = computed.novoBr;
        extraMap.DATA_NOVO_VENCIMENTO_EXTENSO = String(computed.novoExt || "").toUpperCase();
      }
      let preambleText = "";
      if (typeof window.getPreambleForContract === "function") {
        preambleText = window.getPreambleForContract(unit, sale) || "";
      }
      const legalBase = window.buildLegalDocVarMap(customer, sale, unit, {
        preambleText,
        empName,
        cidadeLote,
        saleDateStr,
        dateExt,
        map: extraMap
      });
      const docCliente = this._docFmtCpfCnpj(legalBase.CPF_CNPJ || customer.cpfCnpj || customer.cpf || customer.cnpj);
      if (docCliente) {
        legalBase.CPF_CNPJ = docCliente;
        legalBase.CPF_CLIENTE = docCliente;
      }
      const markup = typeof window.formatDocPadraoMarkup === "function" ? window.formatDocPadraoMarkup(corpo) : corpo;
      const fillVars = typeof window.applyDistratoTemplateVars === "function"
        ? window.applyDistratoTemplateVars
        : function (text, map) {
            let s = String(text || "");
            Object.keys(map || {}).forEach((key) => {
              s = s.replace(new RegExp("\\{\\{" + key.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\$&") + "\\}\\}", "g"), map[key] == null ? "" : String(map[key]));
            });
            return s;
          };
      let filled = fillVars(markup, legalBase);
      if (kind === "terceiros" || kind === "vencimento") {
        await this._baixarDocSimplesPdf(kind, ctx, cfg, docTitle, this._ensureDocHeaderTopo(filled, legalBase), legalBase);
        return;
      }
      if (typeof window.centerSimpleDocSignature === "function") {
        filled = window.centerSimpleDocSignature(filled);
      }
      filled = this._ensureDocHeaderTopo(filled, legalBase);
      const lineHeight = kind === "vencimento" ? "1.85" : "1.75";
      const docHtml = `
        <h2 style="font-family:Arial,Helvetica,sans-serif;text-align:center;color:#111;font-size:13pt;font-weight:bold;margin:0 0 1.4rem;">${docTitle}</h2>
        <div style="font-family:'Times New Roman',serif;font-size:11pt;line-height:${lineHeight};text-align:justify;white-space:pre-wrap;">${filled}</div>`;
      document.getElementById("pdf-modal-title").textContent = cfg.title;
      document.getElementById("pdf-document-content").innerHTML = docHtml;
      document.getElementById("pdf-view-overlay").classList.add("active");
      if (window.lucide) lucide.createIcons();
    } catch (err) {
      console.error("Erro ao gerar " + cfg.title, err);
      alert("Não foi possível gerar o documento. Verifique o modelo em Documentos padrões e tente de novo.");
    }
  },

  async _baixarDocSimplesPdf(kind, ctx, cfg, docTitle, filled, legalBase) {
    this._docPdfBusy = this._docPdfBusy || {};
    if (this._docPdfBusy[kind]) return;
    this._docPdfBusy[kind] = true;
    const btn = document.getElementById(cfg.p + "-btn-gerar");
    const btnHtml = btn ? btn.innerHTML : "";
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<span class="btn-spin"></span> Gerando...`;
    }
    try {
      const visivel = (s) => String(s || "").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").trim();
      const soTraco = (s) => /^_{5,}$/.test(visivel(s).split(/\n/).filter(Boolean).pop() || "");
      const blocos = [];
      String(filled).replace(/[ \t]+\n/g, "\n").split(/\n[ \t]*\n/).map((b) => b.replace(/^\n+|\s+$/g, "")).filter((b) => visivel(b)).forEach((b) => {
        // Data, linha de assinatura e nome ficam juntos na mesma página.
        if (blocos.length && (/^_{5,}/.test(visivel(b)) || soTraco(blocos[blocos.length - 1]))) blocos[blocos.length - 1] += "\n\n" + b;
        else blocos.push(b);
      });
      const iAss = blocos.findIndex((b) => /_{5,}/.test(visivel(b)));
      if (iAss >= 0 && typeof window.centerSimpleDocSignature === "function") blocos[iAss] = window.centerSimpleDocSignature(blocos[iAss]);
      const topo = `<h2 style="text-align:center;color:#111;font-size:13pt;font-weight:bold;margin:0 0 30px;font-family:'Times New Roman',serif;">${docTitle}</h2>`;
      const corpoCss = "font-family:'Times New Roman',serif;font-size:11pt;line-height:" + (kind === "vencimento" ? "1.85" : "1.75") + ";text-align:justify;white-space:pre-wrap;color:#111;";
      const paginas = this._paginarDoc(topo, blocos, corpoCss);
      const codEmp = legalBase.CODIGO_EMPREENDIMENTO && legalBase.CODIGO_EMPREENDIMENTO !== "____" ? legalBase.CODIGO_EMPREENDIMENTO : "";
      const titulo = legalBase.TITULO || (ctx.sale && ctx.sale.receivableBillId) || "";
      const nome = (ctx.customer && ctx.customer.name) || (ctx.sale && ctx.sale.customerName) || "";
      const fileName = typeof window.buildFichaPdfFilename === "function"
        ? window.buildFichaPdfFilename(cfg.title, { contrato: legalBase.UNIDADE, costCenterId: codEmp, titulo, nome })
        : cfg.title + " | Título " + titulo + ".pdf";
      const pdf = await this._baixarPaginasPdf(paginas, fileName, { retornar: true });
      if (pdf && typeof pdf.save === "function") pdf.save(fileName);
      let bytes = null;
      try { bytes = pdf && pdf.output ? pdf.output("arraybuffer") : null; } catch (e) { bytes = null; }
      let registro = null;
      if ((kind === "vencimento" || kind === "terceiros") && window.DocAssinaturaApp && typeof DocAssinaturaApp.registrar === "function") {
        registro = DocAssinaturaApp.registrar({
          tipo: kind,
          cliente: nome,
          titulo,
          unidade: legalBase.UNIDADE || "",
          arquivo: fileName,
          centroId: codEmp,
          bytes
        });
      }
      // 19/12/2026: com a assinatura digital ligada no modelo (Documentos padrões), abre o envio para a Clicksign:
      // cliente, cônjuge e demais compradores, na ordem e no prazo do modelo. Usa o registro acima (sem duplicar).
      try {
        if (bytes && window.DocAssinaturaEnvio && typeof DocAssinaturaEnvio.disponivel === "function" && DocAssinaturaEnvio.disponivel(kind)) {
          DocAssinaturaEnvio.abrir({
            tipo: kind, bytes, nomeArquivo: fileName, nome: cfg.title || docTitle,
            cliente: nome, titulo: String(titulo || ""), unidade: legalBase.UNIDADE || "", centroId: codEmp,
            titularId: String((ctx.customer && ctx.customer.id) || ""),
            pessoas: typeof window.legalDocAssinantes === "function" ? window.legalDocAssinantes(ctx.customer || {}) : [],
            registro: registro || undefined
          });
        }
      } catch (eCs) { console.warn("[" + kind + "] envio Clicksign", eCs); }
      this.fecharDocModal(kind);
    } finally {
      this._docPdfBusy[kind] = false;
      if (btn) {
        btn.innerHTML = btnHtml;
        if (kind === "terceiros") this._atualizarBtnGerarTerceiro();
        else if (kind === "vencimento") this._atualizarBtnGerarVencimento();
        else btn.disabled = false;
      }
      if (window.lucide) lucide.createIcons();
    }
  }
};

window.RelacionamentoApp = RelacionamentoApp;
window.RelacionamentoState = RelacionamentoState;

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  setTimeout(() => {
    RelacionamentoApp.init();
  }, 500);
});
