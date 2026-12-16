// Prestação de Contas — DFC Padrão (cadastro de visões) × caixa/banco Sienge × parametrização de parceiro

const PrestacaoContasApp = {
  year: new Date().getFullYear(),
  month: new Date().getMonth() === 0 ? 12 : new Date().getMonth(),
  companyId: "",
  companyIds: [],
  empOpen: false,
  empQuery: "",
  costCenterIds: [],
  partnershipId: "",
  ccSearch: "",
  ccOpen: false,
  ccQuery: "",
  loading: false,
  loadMsg: "Carregando títulos…",
  loadPct: 8,
  error: "",
  movements: [],
  lines: [],
  totals: { receitas: 0, custos: 0, despesas: 0, custosDespesas: 0, gco: 0 },
  expanded: new Set(),
  _expandInited: false,
  selectedAccount: null,
  accountMovements: [],
  accountIndex: {},
  unmatchedInfo: { total: 0, samples: [] },
  categories: [],
  aba: "obra",
  conferencias: null,
  confFiltro: "",
  confAberta: "",
  gruposAbertos: new Set(),
  guias: {},
  rastreio: null,
  GUIAS_CACHE: "crm_pcx_guias_v2",
  dash: null,
  dashGen: 0,
  dashSort: { key: "", dir: 1 },
  retencaoMista: null,
  saldoCc: null,

  competenciaPadrao() {
    const now = new Date();
    if (now.getMonth() === 0) return { year: now.getFullYear() - 1, month: 12 };
    return { year: now.getFullYear(), month: now.getMonth() };
  },

  init() {
    const comp = this.competenciaPadrao();
    this.year = comp.year;
    this.month = comp.month;
    this.companyId = "";
    this.companyIds = [];
    this.costCenterIds = [];
    this.partnershipId = "";
    this.ccSearch = "";
    this.empOpen = false;
    this.empQuery = "";
    this.ccOpen = false;
    this.ccQuery = "";
    this.ensureDfcReady();
    this.ensureCategories();
    if (typeof ParametrizacaoParceiroApp !== "undefined" && (!ParametrizacaoParceiroApp.items || !ParametrizacaoParceiroApp.items.length)) {
      ParametrizacaoParceiroApp.loadItems().then(() => {
        this.restringirEmpresas();
        if (this.movements.length) this.conferencias = this.montarConferencia();
        this.render();
      }).catch(() => {});
    } else {
      this.restringirEmpresas();
    }
    this.render();
  },

  ensureDfcReady() {
    if (typeof PlanoFinanceiroApp === "undefined") return;
    if (!Array.isArray(PlanoFinanceiroApp.visoes) || !PlanoFinanceiroApp.visoes.length) {
      try {
        PlanoFinanceiroApp.visoes = JSON.parse(localStorage.getItem(PlanoFinanceiroApp.STORAGE_KEY || "crm_plano_visoes_v2") || "[]") || [];
      } catch (e) {
        PlanoFinanceiroApp.visoes = [];
      }
    }
    if (typeof PlanoFinanceiroApp.ensureDfcDefault === "function") PlanoFinanceiroApp.ensureDfcDefault();
  },

  async ensureCategories() {
    if (this.categories.length) return;
    try {
      if (typeof PlanoFinanceiroApp !== "undefined" && PlanoFinanceiroApp.categories && PlanoFinanceiroApp.categories.length) {
        this.categories = PlanoFinanceiroApp.categories;
        return;
      }
      if (window.SiengeApiService) {
        const cats = await SiengeApiService.getPaymentCategories();
        this.categories = (cats || []).map(c => ({ ...c, name: c.name || c.description || "" }));
      }
    } catch (e) {
      console.warn("[Prestação de Contas] Plano financeiro:", e);
    }
  },

  /** Mesma visão DFC Padrão do Fluxo de Caixa / cadastro de visões. */
  visao() {
    if (typeof FluxoCaixaApp !== "undefined" && typeof FluxoCaixaApp.visao === "function") {
      return FluxoCaixaApp.visao();
    }
    this.ensureDfcReady();
    if (typeof PlanoFinanceiroApp !== "undefined") {
      const dfc = (PlanoFinanceiroApp.visoes || []).find(v => v.id === "dfc_default");
      if (dfc) return dfc;
    }
    let visoes = [];
    try { visoes = JSON.parse(localStorage.getItem("crm_plano_visoes_v2") || "[]") || []; } catch (e) { visoes = []; }
    return visoes.find(v => v.id === "dfc_default") || visoes[0] || { groups: [] };
  },

  fc() {
    return typeof FluxoCaixaApp !== "undefined" ? FluxoCaixaApp : null;
  },

  normAccountKey(id) {
    const fc = this.fc();
    if (fc && fc.normAccountKey) return fc.normAccountKey(id);
    return String(id || "").replace(/\D/g, "");
  },

  formatAccountCode(id) {
    const fc = this.fc();
    if (fc && fc.formatAccountCode) {
      const prev = fc.categories;
      fc.categories = this.categories;
      const out = fc.formatAccountCode(id);
      fc.categories = prev;
      return out;
    }
    const raw = String(id || "").trim();
    if (raw.includes(".")) return raw;
    return raw;
  },

  catName(id) {
    const c = this.categories.find(x => String(x.id) === String(id));
    return (c && (c.name || c.description)) || "";
  },

  activePartnership() {
    if (!this.partnershipId || typeof ParametrizacaoParceiroApp === "undefined") return null;
    const p = (ParametrizacaoParceiroApp.items || []).find(x => x.id === this.partnershipId);
    return p ? ParametrizacaoParceiroApp.normalizeItem(p) : null;
  },

  applyPartnership(id) {
    this.partnershipId = id || "";
    if (!id || typeof ParametrizacaoParceiroApp === "undefined") {
      this.render();
      return;
    }
    const p = (ParametrizacaoParceiroApp.items || []).find(x => x.id === id);
    if (!p) { this.render(); return; }
    const part = ParametrizacaoParceiroApp.normalizeItem(p);
    const emp = this.empresaDaParceria(part);
    this.companyId = emp || String(part.companyId || "");
    this.companyIds = this.companyId ? [this.companyId] : [];
    this.empOpen = false;
    this.retencaoMista = null;
    const obras = Array.isArray(part.obras) && part.obras.length ? part.obras : [];
    const ids = [];
    obras.forEach((o) => {
      (o.costCenters || []).forEach((c) => {
        if (!c || !c.inAccount || !c.id) return;
        const id = String(c.id).replace(/\D/g, "");
        if (!id) return;
        ids.push(id);
        if (/01$/.test(id)) ids.push(id.slice(0, -2) + "00");
      });
    });
    this.costCenterIds = [...new Set(ids)].sort((a, b) => Number(a) - Number(b));
    this.render();
  },

  empresaDaParceria(part) {
    if (!part || typeof ParametrizacaoParceiroApp === "undefined") return "";
    const p = ParametrizacaoParceiroApp.normalizeItem ? ParametrizacaoParceiroApp.normalizeItem(part) : part;
    const empresas = new Set();
    (p.obras || []).forEach((o) => {
      (o.costCenters || []).forEach((c) => {
        const cat = ParametrizacaoParceiroApp.catalogoCentros && ParametrizacaoParceiroApp.catalogoCentros();
        const cc = cat && cat.get(String(c.id).replace(/\D/g, ""));
        const emp = ParametrizacaoParceiroApp.empresaDoCentro ? ParametrizacaoParceiroApp.empresaDoCentro(cc) : "";
        if (emp) empresas.add(emp);
      });
    });
    if (empresas.size === 1) return [...empresas][0];
    if (p.companyId) return String(p.companyId);
    return [...empresas][0] || "";
  },

  empresasCatalogo() {
    return (window.AppState && AppState.companies) || [];
  },

  temParceiroOuSocio(p) {
    if (!p) return false;
    if (String(p.partnerName || "").trim()) return true;
    if (p.creditor && (p.creditor.id || String(p.creditor.name || "").trim())) return true;
    return (p.socios || []).some((s) => s && (s.id || String(s.name || "").trim()));
  },

  empresasComCadastro() {
    const app = window.ParametrizacaoParceiroApp;
    const items = (app && app.items) || [];
    const ids = new Set();
    const nomes = {};
    items.forEach((raw) => {
      const p = app && app.normalizeItem ? app.normalizeItem(raw) : raw;
      if (!this.temParceiroOuSocio(p)) return;
      [String(p.companyId || ""), String(this.empresaDaParceria(p) || "")].forEach((emp) => {
        if (!emp) return;
        ids.add(emp);
        if (p.companyName && !nomes[emp]) nomes[emp] = p.companyName;
      });
    });
    return { ids, nomes };
  },

  restringirEmpresas() {
    const ok = this.empresasComCadastro().ids;
    const ids = (this.companyIds || []).map(String).filter((id) => ok.has(id));
    this.companyIds = ids;
    this.companyId = ids.length === 1 ? ids[0] : "";
    const part = this.activePartnership();
    if (part && !ok.has(String(this.empresaDaParceria(part) || part.companyId || ""))) {
      this.partnershipId = "";
      this.costCenterIds = [];
    }
  },

  empresasPermitidas() {
    const todas = this.empresasCatalogo();
    const cad = this.empresasComCadastro();
    const base = [];
    const visto = new Set();
    todas.forEach((c) => {
      const id = String(c.id);
      if (!cad.ids.has(id) || visto.has(id)) return;
      visto.add(id);
      base.push(c);
    });
    cad.ids.forEach((id) => {
      if (visto.has(id)) return;
      visto.add(id);
      base.push({ id, name: cad.nomes[id] || ("Empresa " + id) });
    });
    base.sort((a, b) => Number(a.id) - Number(b.id) || String(a.name || "").localeCompare(String(b.name || ""), "pt-BR"));
    const part = this.activePartnership();
    if (!part) return base;
    const emp = String(this.empresaDaParceria(part) || part.companyId || "");
    const daObra = base.filter((c) => String(c.id) === emp);
    if (daObra.length) return daObra;
    if (!emp) return [];
    return [{ id: emp, name: part.companyName || cad.nomes[emp] || ("Empresa " + emp) }];
  },

  parceriasVisiveis() {
    const todas = (typeof ParametrizacaoParceiroApp !== "undefined" && ParametrizacaoParceiroApp.items) || [];
    const ids = new Set((this.companyIds || []).map(String).filter(Boolean));
    if (!ids.size) return [];
    return todas.filter((p) => ids.has(this.empresaDaParceria(p)));
  },

  sincronizarEmpresa() {
    const ids = (this.companyIds || []).map(String).filter(Boolean);
    this.companyId = ids.length === 1 ? ids[0] : "";
    const part = this.activePartnership();
    if (part && this.empresaDaParceria(part) !== this.companyId) {
      this.partnershipId = "";
      this.costCenterIds = [];
    }
  },

  toggleEmpresa(id, on) {
    const permitidas = new Set(this.empresasPermitidas().map((c) => String(c.id)));
    const item = String(id);
    if (!permitidas.has(item)) return;
    if (this.activePartnership()) {
      const emp = this.empresaDaParceria(this.activePartnership());
      this.companyIds = emp ? [emp] : [];
      this.sincronizarEmpresa();
      this.render();
      return;
    }
    const set = new Set((this.companyIds || []).map(String));
    if (on) set.add(item);
    else set.delete(item);
    this.companyIds = this.empresasPermitidas().map((c) => String(c.id)).filter((x) => set.has(x));
    this.sincronizarEmpresa();
    this.render();
  },

  marcarEmpresas() {
    const part = this.activePartnership();
    if (part) {
      const emp = this.empresaDaParceria(part);
      this.companyIds = emp ? [emp] : [];
    } else {
      this.companyIds = this.empresasPermitidas().map((c) => String(c.id));
    }
    this.sincronizarEmpresa();
    this.render();
  },

  desmarcarEmpresas() {
    const part = this.activePartnership();
    if (part) {
      const emp = this.empresaDaParceria(part);
      this.companyIds = emp ? [emp] : [];
      this.sincronizarEmpresa();
      this.render();
      return;
    }
    this.companyIds = [];
    this.companyId = "";
    this.partnershipId = "";
    this.costCenterIds = [];
    this.render();
  },

  pintarEmpresas() {
    const list = document.getElementById("pc-emp-list");
    if (!list || !window.MlEmpresaFilter) return;
    list.innerHTML = MlEmpresaFilter.listHtml({
      id: "pc-emp",
      items: this.empresasFiltroItens(),
      selectedIds: this.companyIds || [],
      query: this.empQuery || ""
    });
  },

  empresasFiltroItens() {
    return this.empresasPermitidas().map((c) => ({
      id: String(c.id),
      label: String(c.id) + " - " + String(c.name || c.tradeName || "").toUpperCase()
    }));
  },

  empresaFiltroHtml() {
    if (!window.MlEmpresaFilter) {
      const companies = this.empresasPermitidas();
      return `<label class="pcx-field pcx-field-emp">
        <span class="ml-emp-filter-label">Empresa</span>
        <select class="pcx-input" onchange="PrestacaoContasApp.toggleEmpresa(this.value, true)">
          ${companies.map((c) => `<option value="${this.esc(c.id)}" ${String(c.id) === String(this.companyId) ? "selected" : ""}>${this.esc(c.id)} - ${this.esc(c.name)}</option>`).join("")}
        </select>
      </label>`;
    }
    return `<div class="pcx-field pcx-field-emp">${MlEmpresaFilter.html({
      id: "pc-emp",
      label: "Empresa",
      items: this.empresasFiltroItens(),
      selectedIds: this.companyIds || [],
      open: !!this.empOpen,
      query: this.empQuery || "",
      emptyMeansAll: false
    })}</div>`;
  },

  ligarEmpresaFiltro() {
    if (!window.MlEmpresaFilter) return;
    const self = this;
    MlEmpresaFilter.bind("pc-emp", {
      toggleOpen() {
        self.empOpen = !self.empOpen;
        self.render();
      },
      close() {
        self.empOpen = false;
        self.render();
      },
      setQuery(q) {
        self.empQuery = q;
        self.pintarEmpresas();
      },
      toggleId(id, on) { self.toggleEmpresa(id, on); },
      selectAll() { self.marcarEmpresas(); },
      selectNone() { self.desmarcarEmpresas(); }
    });
  },

  periodBounds() {
    const y = Number(this.year);
    const m = Number(this.month);
    const last = new Date(y, m, 0).getDate();
    const pad = n => String(n).padStart(2, "0");
    return {
      start: `${y}-${pad(m)}-01`,
      end: `${y}-${pad(m)}-${pad(last)}`,
      label: new Date(y, m - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" })
    };
  },

  fmt(val) {
    return (Number(val) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  },

  costCenters() {
    const all = (window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) ||
      (window.MOCK_DATA && window.MOCK_DATA.COST_CENTERS) || [];
    const escolhidas = new Set((this.companyIds || []).map(String).filter(Boolean));
    return all.filter(cc => {
      const emp = String(cc.companyId == null ? "" : cc.companyId);
      if (!escolhidas.size) return false;
      return escolhidas.has(emp) || cc.companyId == null;
    });
  },

  ccSuggestionsHtml() {
    const q = (this.ccSearch || "").toLowerCase().trim();
    if (!q) return "";
    const suggestions = this.costCenters()
      .filter(cc => String(cc.id).includes(q) || String(cc.name || "").toLowerCase().includes(q))
      .slice(0, 12);
    if (!suggestions.length) return "";
    return `<div style="margin-top:6px;border:1px solid #e2e8f0;border-radius:8px;background:#fff;max-width:480px;overflow:hidden;">
      ${suggestions.map(cc => `<button onclick="PrestacaoContasApp.addCostCenter('${cc.id}')"
        style="display:block;width:100%;text-align:left;padding:8px 10px;border:none;background:#fff;cursor:pointer;font-size:0.8rem;border-bottom:1px solid #f1f5f9;">
        <strong>${cc.id}</strong> — ${cc.name || ""}
      </button>`).join("")}
    </div>`;
  },

  onCcSearch(val) {
    this.ccSearch = val;
    const box = document.getElementById("pc-cc-sugg");
    if (box) box.innerHTML = this.ccSuggestionsHtml();
  },

  addCostCenter(id) {
    const cid = String(id || "").trim();
    if (!cid || this.costCenterIds.includes(cid)) return;
    this.costCenterIds.push(cid);
    this.ccSearch = "";
    this.render();
  },

  removeCostCenter(id) {
    this.costCenterIds = this.costCenterIds.filter(x => String(x) !== String(id));
    this.render();
  },

  // Centros de custo no filtro padrão (MlEmpresaFilter). Grava o mesmo array costCenterIds.
  // Inclui os centros já escolhidos que não estão na lista da empresa (vindos da parceria).
  ccFiltroItens() {
    const lista = this.costCenters().map((cc) => ({
      id: String(cc.id),
      label: String(cc.id) + " - " + String(cc.name || "").toUpperCase()
    }));
    const ja = new Set(lista.map((i) => i.id));
    (this.costCenterIds || []).map(String).forEach((id) => {
      if (!ja.has(id)) { lista.push({ id, label: id }); ja.add(id); }
    });
    return lista;
  },

  ccFiltroOpts() {
    return {
      id: "pc-cc",
      label: "Centros de custo",
      items: this.ccFiltroItens(),
      selectedIds: (this.costCenterIds || []).map(String),
      open: !!this.ccOpen,
      query: this.ccQuery || "",
      emptyMeansAll: false,
      emptyLabel: "Nenhum centro selecionado",
      nouns: { singular: "centro de custo", plural: "centros de custo", none: "Nenhum centro de custo", noMatch: "Nenhum centro de custo encontrado." }
    };
  },

  ccFiltroHtml() {
    if (!window.MlEmpresaFilter) return "";
    return MlEmpresaFilter.html(this.ccFiltroOpts());
  },

  pintarCcs() {
    const list = document.getElementById("pc-cc-list");
    if (!list || !window.MlEmpresaFilter) return;
    list.innerHTML = MlEmpresaFilter.listHtml(this.ccFiltroOpts());
  },

  ordenarCcs(ids) {
    return [...new Set((ids || []).map(String).filter(Boolean))].sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
  },

  ligarCcFiltro() {
    if (!window.MlEmpresaFilter || !document.getElementById("pc-cc")) return;
    const self = this;
    MlEmpresaFilter.bind("pc-cc", {
      toggleOpen() {
        self.ccOpen = !self.ccOpen;
        self.render();
        if (self.ccOpen) {
          const q = document.getElementById("pc-cc-search");
          if (q && q.focus) q.focus();
        }
      },
      close() {
        if (!self.ccOpen) return;
        self.ccOpen = false;
        self.render();
      },
      setQuery(q) {
        self.ccQuery = q;
        self.pintarCcs();
      },
      toggleId(id, on) {
        const cid = String(id);
        const atual = (self.costCenterIds || []).map(String).filter((x) => x !== cid);
        self.costCenterIds = self.ordenarCcs(on ? atual.concat(cid) : atual);
        self.render();
      },
      selectAll() {
        self.costCenterIds = self.ordenarCcs(self.ccFiltroItens().map((i) => i.id));
        self.render();
      },
      selectNone() {
        self.costCenterIds = [];
        self.render();
      }
    });
  },

  setAba(id) {
    const ok = { obra: 1, repasse: 1, saldo: 1, vendas: 1, estoque: 1, carteira: 1, inad: 1, retencao: 1 };
    this.aba = ok[id] ? id : "obra";
    this.confFiltro = "";
    this.confAberta = "";
    this.gruposAbertos = new Set();
    this.dashSort = { key: "", dir: 1 };
    this.render();
    if (this.loading) return;
    if (this.aba === "vendas" || this.aba === "estoque" || this.aba === "carteira" || this.aba === "inad") {
      this.carregarPainel(this.aba);
    }
  },

  ordenarDash(key) {
    if (this.dashSort.key === key) this.dashSort.dir *= -1;
    else this.dashSort = { key, dir: key === "valor" || key.endsWith(".valor") || key.endsWith(".n") ? -1 : 1 };
    this.render();
  },

  setConfFiltro(status) {
    this.confFiltro = this.confFiltro === status ? "" : status;
    this.confAberta = "";
    this.gruposAbertos = new Set();
    this.render();
  },

  toggleGrupo(id) {
    const k = String(id || "");
    if (this.gruposAbertos.has(k)) this.gruposAbertos.delete(k);
    else this.gruposAbertos.add(k);
    this.render();
  },

  toggleConf(key) {
    this.confAberta = this.confAberta === key ? "" : key;
    this.render();
  },

  setCompetencia(v) {
    const m = /^(\d{4})-(\d{2})$/.exec(String(v || ""));
    if (!m) return;
    this.year = Number(m[1]);
    this.month = Number(m[2]);
    const campo = document.getElementById("pc-repasse");
    if (campo) campo.value = this.dataRepasse();
  },

  /* Data do repasse / distribuição informada na barra de filtros. Fica guardada por parceria e mês
     (neste navegador) e aparece no PDF em "Data do repasse". */
  dataRepasseKey() {
    const pad = (n) => String(n).padStart(2, "0");
    return "crm_pc_data_repasse_" + String(this.partnershipId || "") + "_" + this.year + "-" + pad(this.month);
  },

  dataRepasse() {
    try { return localStorage.getItem(this.dataRepasseKey()) || ""; } catch (e) { return ""; }
  },

  setDataRepasse(v) {
    const val = /^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : "";
    try {
      if (val) localStorage.setItem(this.dataRepasseKey(), val);
      else localStorage.removeItem(this.dataRepasseKey());
    } catch (e) {}
    // Guarda também no banco do Integra, para quem gerar a prestação em outro computador.
    if (this.partnershipId) {
      this.gravarRegistroTitulos({ dataRepasse: val }).catch((e) => console.warn("[Prestação de Contas] Data do repasse:", e));
    }
  },

  /** Ao carregar: traz a data do repasse gravada no banco (quando houver). */
  async lerDataRepasseBanco() {
    if (!this.partnershipId) return;
    const reg = await this.lerRegistroTitulos();
    if (reg && reg.dataRepasse) {
      try { localStorage.setItem(this.dataRepasseKey(), reg.dataRepasse); } catch (e) {}
      const campo = document.getElementById("pc-repasse");
      if (campo) campo.value = reg.dataRepasse;
    }
  },

  esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  },

  SOLTOS: { "14703": 1, "14704": 1, "14304": 1, "14305": 1 },

  obraDe(id) {
    const d = String(id || "").replace(/\D/g, "");
    return d.length >= 5 ? d.slice(0, -2) : d;
  },

  /** Centros irmãos (12900 e 12901) ficam na mesma obra. 14304, 14305, 14703 e 14704 seguem separados. */
  chaveObra(id) {
    const s = String(id || "").replace(/\D/g, "");
    if (this.SOLTOS[s]) return s;
    if (s.length >= 5) return s.slice(0, 3) + "00";
    return s;
  },

  rotuloObra(id) {
    const bruto = String(this.ccNome(id) || "").trim().replace(/\s*-\s*PARCERIA\b.*$/i, "").trim();
    if (!bruto) return String(id);
    const semId = bruto.replace(new RegExp("^" + id + "\\s*[-–]\\s*"), "").trim();
    return id + " - " + (semId || bruto);
  },

  // Nome do grupo da visão DFC (ex.: Marketing) a que pertence a conta do plano financeiro.
  nomeGrupoDfc(conta) {
    if (!conta) return "";
    const gid = this.noDfc(conta.codigo, conta.nome);
    if (!gid) return "";
    const g = ((this.visao().groups) || []).find((x) => x && x.id === gid);
    return g && g.name ? String(g.name).trim() : "";
  },

  noDfc(codigo, nome) {
    const plano = typeof PlanoFinanceiroApp !== "undefined" ? PlanoFinanceiroApp : null;
    if (!plano) return "";
    const cod = this.formatAccountCode(codigo) || String(codigo || "");
    let gid = "";
    try {
      if (typeof plano.lookupDfcByCode === "function") gid = plano.lookupDfcByCode(cod) || "";
    } catch (e) { gid = ""; }
    if (!gid && typeof plano.suggestGroup === "function") {
      try { gid = plano.suggestGroup({ id: cod, name: nome || "" }) || ""; } catch (e) { gid = ""; }
    }
    return String(gid || "");
  },

  classeConta(conta, nome, sinal) {
    const cod = String(this.formatAccountCode(conta) || conta || "").replace(/\s/g, "");
    const gid = this.noDfc(cod, nome);
    const sob = (raiz) => gid === raiz || gid.indexOf(raiz + "_") === 0;
    if (sob("g_04_01") || /REPASSE|DISTRIBUICAO DE LUCRO|DISTRIBUIÇÃO DE LUCRO/i.test(nome || "")) return "repasse";
    // Distrato (plano 2.x) é despesa na prestação, como no modelo das parcerias, e não redutora da receita.
    if (/distrat/i.test((nome || "") + " " + cod) && cod.replace(/\D/g, "").charAt(0) === "2") return "despesa";
    if (sob("g_01") || cod === "2.05.01.03" || /DESCONTO DE JUROS CONTRAT/i.test(nome || "")) return "receita";
    return this.naturezaConta(conta, sinal);
  },

  ccNome(id) {
    const all = (window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || [];
    const cc = all.find(c => String(c.id) === String(id));
    return (cc && cc.name) || "";
  },

  fmtPct(n) {
    return (Number(n) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%";
  },

  /** Distrato e distrato/permuta: o nome do documento ou do plano financeiro traz "distrato". */
  ehDistratoMov(mov) {
    const cats = (mov && mov.financialCategories) || [];
    const txt = [mov && mov.documentIdentificationId, mov && mov.documentIdentificationName, mov && mov.documentNumber]
      .concat(cats.map((c) => (c && (c.financialCategoryName || c.financialCategoryId)) || ""))
      .join(" ");
    return /distrat/i.test(txt);
  },

  emissaoDireta(mov) {
    const s = String((mov && (mov.issueDate || mov.billDate || mov.documentIssueDate)) || "").slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "";
  },

  emissaoDoMov(mov) {
    return this.emissaoDireta(mov) || (this.emissaoDistrato && this.emissaoDistrato[String((mov && mov.billId) || "")]) || "";
  },

  /** Emissão dos títulos de distrato que o extrato não traz. O corte é 01/01/2026 pela emissão, não pelo pagamento. */
  async carregarEmissoesDistrato() {
    this.emissaoDistrato = this.emissaoDistrato || {};
    if (typeof window.siengeFetchWithRetry !== "function") return;
    const ids = [...new Set((this.movements || []).filter((m) => this.ehDistratoMov(m) && m.billId && !this.emissaoDireta(m)).map((m) => String(m.billId)))]
      .filter((id) => !Object.prototype.hasOwnProperty.call(this.emissaoDistrato, id));
    await this.mapLimit(ids, 2, async (id) => {
      try {
        const b = await window.siengeFetchWithRetry("/bills/" + encodeURIComponent(id), 2);
        this.emissaoDistrato[id] = String((b && b.issueDate) || "").slice(0, 10);
      } catch (e) {
        this.emissaoDistrato[id] = "";
      }
    });
  },

  /**
   * Distrato emitido a partir de 01/01/2026 sai 100% no CC da obra.
   * A prestação mostra o rateio padrão (parte do parceiro) para descontar dos recebimentos.
   * Devolve as linhas virtuais ou null quando a regra não se aplica.
   */
  rateioDistratoNovo(g) {
    const emissao = g.emissao || "";
    if (!emissao || emissao < "2026-01-01") return null;
    const padrao = this.padraoObra(g.obra);
    if (!padrao) return null;
    const baseId = String(g.obra) + "00";
    const ids = Object.keys(g.porCc || {});
    if (ids.length !== 1 || ids[0] !== baseId || padrao[baseId] == null) return null;
    const parceiros = Object.keys(padrao).filter((id) => id !== baseId);
    if (!parceiros.length) return null;
    const total = g.porCc[baseId];
    const linhas = Object.keys(padrao).map((id) => ({
      id,
      nome: this.ccNome(id),
      valor: id === baseId ? total : 0,
      atual: id === baseId ? 100 : 0,
      esperado: padrao[id]
    })).sort((a, b) => Number(a.id) - Number(b.id));
    return {
      linhas,
      nota: `Distrato emitido em ${this.dataBr(emissao)}: lançado 100% no ${baseId}. A prestação de contas aplica o rateio padrão e desconta ${parceiros.map((id) => this.fmtPct(padrao[id]) + " no " + id).join(", ")} dos valores do parceiro.`
    };
  },

  /** Percentual cadastrado nos centros da obra: Moura Leite no CC da obra e terrenista no do parceiro. */
  padraoObra(obra) {
    const PP = typeof ParametrizacaoParceiroApp !== "undefined" ? ParametrizacaoParceiroApp : null;
    if (!PP || typeof PP.centrosDaObra !== "function" || typeof PP.customCc !== "function") return null;
    const lista = PP.centrosDaObra(obra);
    if (!lista.length) return null;
    const ehParc = (cc) => {
      const terr = Number(PP.customCc(cc.id).perc_terrenista) || 0;
      return (typeof PP.ehCcParceiro === "function" && PP.ehCcParceiro(cc)) || (terr > 0 && !String(cc.id).endsWith("00"));
    };
    const parceiros = lista.filter(ehParc);
    const base = lista.find(cc => String(cc.id).replace(/\D/g, "") === String(obra) + "00" && !ehParc(cc))
      || lista.find(cc => !parceiros.some(p => String(p.id) === String(cc.id)));
    const map = {};
    let terrSum = 0;
    parceiros.forEach(cc => {
      const t = Number(PP.customCc(cc.id).perc_terrenista) || 0;
      if (t > 0 && t <= 100) {
        map[String(cc.id)] = t;
        terrSum += t;
      }
    });
    let ml = base ? Number(PP.customCc(base.id).perc_ml) || 0 : 0;
    if (!(ml > 0) && terrSum > 0 && terrSum < 100) ml = Number((100 - terrSum).toFixed(2));
    if (base && ml > 0 && ml <= 100) map[String(base.id)] = ml;
    return Object.keys(map).length ? map : null;
  },

  /** O extrato do Sienge pode trazer o valor sempre positivo, com crédito/débito no tipo da operação. */
  sinalMov(m) {
    const raw = Number(m.bankMovementAmount) || 0;
    if (raw < 0) return -1;
    const norm = (v) => (v == null || typeof v === "object") ? "" : String(v).trim().toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const tipo = norm(m.bankMovementOperationType || m.operationType);
    if (/^(S|D)$/.test(tipo) || /DEBIT|SAIDA/.test(tipo)) return -1;
    if (/^(E|C)$/.test(tipo) || /CREDIT|ENTRADA/.test(tipo)) return 1;
    const op = norm(m.bankMovementOperationName);
    if (/PAGAMENTO|PAGTO|DEBITO|TARIFA|SAIDA/.test(op)) return -1;
    if (/RECEBIMENTO|CREDITO|ENTRADA/.test(op)) return 1;
    if (norm(m.creditorName) && !norm(m.clientName)) return -1;
    return 1;
  },

  /** Contas 1.xxx são recebimento e 2.xxx pagamento, como no Rateio DFC das Configurações. */
  naturezaConta(conta, sinal) {
    const d = String(conta || "").replace(/\D/g, "").charAt(0);
    if (d === "1") return "receita";
    if (d === "2") return "despesa";
    return sinal < 0 ? "despesa" : "receita";
  },

  /** Parceria das Configurações que tem este centro de custo (a selecionada vale primeiro). */
  parceriaDoCc(cc, cache) {
    const PP = typeof ParametrizacaoParceiroApp !== "undefined" ? ParametrizacaoParceiroApp : null;
    if (!PP || typeof PP.obraForCostCenter !== "function") return null;
    const id = String(cc);
    if (cache && Object.prototype.hasOwnProperty.call(cache, id)) return cache[id];
    let hit = null;
    const ativa = this.activePartnership();
    if (ativa) {
      const obra = PP.obraForCostCenter(ativa, id);
      if (obra) hit = { part: ativa, obra };
    }
    if (!hit) {
      for (const raw of (PP.items || [])) {
        const part = PP.normalizeItem(raw);
        const obra = part && PP.obraForCostCenter(part, id);
        if (obra) { hit = { part, obra }; break; }
      }
    }
    if (cache) cache[id] = hit;
    return hit;
  },

  /** A conta do plano financeiro está amarrada nas Configurações? Sem amarração não há rateio a conferir. */
  contaAmarrada(conta, cc, ctx) {
    const PP = typeof ParametrizacaoParceiroApp !== "undefined" ? ParametrizacaoParceiroApp : null;
    if (!PP) return { ok: true, motivo: "" };
    if (ctx.temVisao && !PP.accountParentIdLoose(conta)) {
      return { ok: false, motivo: "Conta fora da visão DFC" };
    }
    const hit = this.parceriaDoCc(cc, ctx.cache);
    if (hit && !PP.accountEntersPartnership(hit.part, hit.obra, conta)) {
      return { ok: false, motivo: `Conta fora da parceria ${hit.part.partnerName || ""}`.trim() };
    }
    return { ok: true, motivo: "" };
  },

  /** Pagamento de guia de impostos retidos de terceiros (ISS, IR, PCC, INSS). */
  ehMovGuia(mov) {
    if (!mov || !mov.billId) return false;
    const doc = String(mov.documentIdentificationId || "").trim().toUpperCase();
    if (["GUIA", "GPS", "DARF", "DAM"].includes(doc)) return true;
    return (mov.financialCategories || []).some(c =>
      String(c.financialCategoryId || "").replace(/\D/g, "").startsWith("20903")
      || /RECOLHIMENTO DE .*TERCEIROS/i.test(String(c.financialCategoryName || "")));
  },

  /** Notas de origem do imposto pago na guia, no centro de custo informado. */
  origemGuia(mov, cc) {
    if (!this.ehMovGuia(mov)) return null;
    const g = this.guias && this.guias[String(mov.billId)];
    if (!g || !g.itens) return null;
    const itens = g.itens.filter(i => String(i.cc) === String(cc));
    const soma = itens.reduce((s, i) => s + i.valor, 0);
    return soma > 0.004 ? { guia: g, itens, soma } : null;
  },

  lerCacheGuias() {
    try { return JSON.parse(localStorage.getItem(this.GUIAS_CACHE) || "{}") || {}; } catch (e) { return {}; }
  },

  gravarCacheGuias(mapa) {
    const ids = Object.keys(mapa).sort((a, b) => (mapa[b].em || 0) - (mapa[a].em || 0)).slice(0, 300);
    const out = {};
    ids.forEach(k => { out[k] = mapa[k]; });
    try { localStorage.setItem(this.GUIAS_CACHE, JSON.stringify(out)); } catch (e) {}
  },

  async mapLimit(itens, limite, fn) {
    if (typeof window.siengeMapLimit === "function") return window.siengeMapLimit(itens, limite, fn);
    const out = new Array(itens.length);
    let i = 0;
    await Promise.all(Array.from({ length: Math.max(1, Math.min(limite, itens.length)) }, async () => {
      while (i < itens.length) { const k = i++; out[k] = await fn(itens[k], k); }
    }));
    return out;
  },

  /** Valor do pagamento por centro de custo, como o movimento foi rateado no Sienge. */
  valorPorCc(mov) {
    const fcApp = this.fc();
    const cats = Array.isArray(mov.financialCategories) ? mov.financialCategories : [];
    const entries = (fcApp && typeof fcApp.categoryShareEntries === "function")
      ? fcApp.categoryShareEntries(cats)
      : cats.map(fc => ({ fc, share: 1 / cats.length }));
    const out = {};
    entries.forEach(({ fc, share }) => {
      if (!fc || fc.costCenterId == null) return;
      const cc = String(fc.costCenterId);
      out[cc] = (out[cc] || 0) + Math.abs(Number(mov.bankMovementAmount) || 0) * (Number(share) || 0);
    });
    return out;
  },

  /**
   * Cada imposto retido numa nota aponta a guia em que foi recolhido (taxGuideBill em /bills/{id}/taxes).
   * Quando a nota foi rateada entre centros com uma guia por centro, o Sienge repete o imposto cheio em cada guia:
   * nesse caso vale só a parte do centro da guia.
   */
  async rastrearGuias() {
    if (!window.siengeFetchWithRetry) return;
    const wanted = new Set((this.costCenterIds || []).map(String));
    const movs = (this.movements || []).filter(m => this.ehMovGuia(m)
      && (m.financialCategories || []).some(c => wanted.has(String(c.costCenterId))));
    if (!movs.length) return;
    const cache = this.lerCacheGuias();
    const guias = {};
    const pendentes = [];
    [...new Set(movs.map(m => String(m.billId)))].forEach(id => {
      const c = cache[id];
      const mov = movs.find(m => String(m.billId) === id);
      const precisa = Object.keys(this.valorPorCc(mov)).filter(cc => wanted.has(cc));
      if (c && c.itens && precisa.every(cc => (c.ccsAlvo || []).includes(cc))) guias[id] = c;
      else pendentes.push(id);
    });
    this.guias = Object.assign({}, this.guias, guias);
    if (!pendentes.length) return;

    this.rastreio = { msg: `Rastreando a origem de ${pendentes.length} guia(s) de impostos…` };
    this.render();
    const lista = pendentes;
    const cabecalhos = await this.mapLimit(lista, 3, async (id) => {
      try { return await window.siengeFetchWithRetry(`/bills/${encodeURIComponent(id)}`, 3); } catch (e) { return null; }
    });
    const novas = {};
    cabecalhos.forEach((b, i) => {
      if (!b || String(b.originId || "").toUpperCase() !== "GI") return;
      const mov = movs.find(m => String(m.billId) === lista[i]);
      novas[lista[i]] = {
        id: lista[i],
        doc: [String(b.documentIdentificationId || "").trim(), String(b.documentNumber || "").trim()].filter(Boolean).join(" "),
        emissao: String(b.issueDate || "").slice(0, 10),
        total: Number(b.totalInvoiceAmount) || 0,
        porCcPago: mov ? this.valorPorCc(mov) : {},
        itens: []
      };
    });
    const ids = Object.keys(novas);
    if (!ids.length) { this.rastreio = null; return; }

    ids.forEach(id => { novas[id].ccsAlvo = Object.keys(novas[id].porCcPago).filter(cc => wanted.has(cc)); });
    const ccs = [...new Set(ids.flatMap(id => novas[id].ccsAlvo))];
    if (!ccs.length) { this.rastreio = null; return; }
    const emissoes = ids.map(id => novas[id].emissao).filter(Boolean).sort();
    const fim = emissoes[emissoes.length - 1] || this.periodBounds().end;
    const ini = new Date(Number(emissoes[0].slice(0, 4)), Number(emissoes[0].slice(5, 7)) - 5, 1);
    const pad = n => String(n).padStart(2, "0");
    const inicio = `${ini.getFullYear()}-${pad(ini.getMonth() + 1)}-01`;
    const url = `/bulk-data/v1/outcome?startDate=${inicio}&endDate=${fim}&selectionType=I&correctionIndexerId=0&correctionDate=2023-01-01`
      + `&companyId=${encodeURIComponent(this.companyId)}&costCentersId=${ccs.join(",")}`;
    const res = await window.siengeFetchWithRetry(url, 4);
    const linhas = (res && (res.data || res)) || [];
    const notas = new Map();
    (Array.isArray(linhas) ? linhas : []).forEach(b => {
      if (!b || b.billId == null || notas.has(String(b.billId))) return;
      if (!(Number(b.taxAmount) > 0.004)) return;
      if (String(b.originId || "").toUpperCase() === "GI") return;
      notas.set(String(b.billId), {
        doc: [String(b.documentIdentificationId || "").trim(), String(b.documentNumber || "").trim()].filter(Boolean).join("/"),
        credor: String(b.creditorName || "").trim(),
        emissao: String(b.issueDate || "").slice(0, 10),
        cats: (b.paymentsCategories || []).map(c => ({
          cc: String(c.costCenterId),
          conta: String(c.financialCategoryId || "").trim(),
          nome: c.financialCategoryName || this.catName(c.financialCategoryId) || "",
          rate: Number(c.financialCategoryRate) || 0
        }))
      });
    });
    const candidatas = [...notas.keys()];
    let feitas = 0;
    let falhou = false;
    this.rastreio = { msg: `Rastreando a origem das guias: lendo os impostos de ${candidatas.length} nota(s)…` };
    this.render();
    const impostos = await this.mapLimit(candidatas, 4, async (billId) => {
      let r = null;
      try {
        r = await window.siengeFetchWithRetry(`/bills/${encodeURIComponent(billId)}/taxes?limit=100`, 5);
      } catch (e) {
        if (!(Number(e && e.status) === 404 || /\b404\b/.test(String(e && e.message || "")))) falhou = true;
        r = null;
      }
      feitas++;
      if (feitas % 10 === 0) {
        this.rastreio = { msg: "Rastreando a origem das guias…" };
        const el = document.getElementById("pc-rastreio");
        if (el) el.textContent = this.rastreio.msg;
      }
      return ((r && (r.results || r.data)) || []).filter(t => t && t.taxGuideBill != null);
    });
    candidatas.forEach((billId, i) => {
      const nota = notas.get(billId);
      const taxas = impostos[i] || [];
      taxas.forEach(t => {
        const g = novas[String(t.taxGuideBill)];
        if (!g) return;
        const valor = Number(t.amount) || 0;
        if (!(valor > 0.004)) return;
        const repetido = taxas.filter(x => x.taxId === t.taxId && Math.abs((Number(x.amount) || 0) - valor) < 0.005
          && String(x.taxGuideBill) !== String(t.taxGuideBill)).length > 0;
        const ccsGuia = new Set(g.ccsAlvo);
        nota.cats.filter(c => ccsGuia.has(c.cc)).forEach(c => {
          const parte = valor * c.rate / 100;
          if (!(parte > 0.004)) return;
          g.itens.push({
            billId, doc: nota.doc, credor: nota.credor, emissao: nota.emissao, imposto: String(t.taxId || "").toUpperCase(),
            cc: c.cc, conta: c.conta, nome: c.nome, valor: parte, repetido
          });
        });
      });
    });
    const agora = Date.now();
    ids.forEach(id => {
      const g = novas[id];
      g.em = agora;
      g.somaOrigens = g.itens.reduce((s, it) => s + it.valor, 0);
      g.pagoAlvo = g.ccsAlvo.reduce((s, cc) => s + (g.porCcPago[cc] || 0), 0);
      g.fechou = Math.abs(g.somaOrigens - g.pagoAlvo) <= 0.05;
      if (g.itens.length && !falhou) cache[id] = g;
    });
    this.gravarCacheGuias(cache);
    this.guias = Object.assign({}, this.guias, novas);
    this.rastreio = null;
  },

  ehReapropriacao(mov) {
    const conta = String((mov && mov.accountNumber) || "").trim().toUpperCase();
    const hist = String((mov && mov.bankMovementHistoricName) || "").toUpperCase();
    return conta === "REAPROPFIN" || /REAPROP|ABATIMENTO\s+(DE\s+)?ADIANT/.test(hist);
  },

  montarConferencia() {
    const vazio = { receitas: [], despesas: [], repasses: [] };
    const wanted = new Set((this.costCenterIds || []).map(String));
    if (!wanted.size) return vazio;
    const fcApp = this.fc();
    const PP = typeof ParametrizacaoParceiroApp !== "undefined" ? ParametrizacaoParceiroApp : null;
    const temVisao = !!(PP && typeof PP.accountParentIdLoose === "function" && typeof PP.dfcGroups === "function"
      && (PP.dfcGroups() || []).some(g => (g.accounts || []).length));
    const ctx = { temVisao, cache: {} };
    const txt = (v) => (v == null || typeof v === "object") ? "" : String(v).trim();
    const receitas = [];
    const despesas = [];
    const repasses = [];
    (this.movements || []).forEach((mov, idx) => {
      const amount = Number(mov.bankMovementAmount) || 0;
      if (!amount) return;
      // Reapropriação no abatimento de adiantamento (conta REAPROPFIN) não é caixa: o dinheiro saiu
      // no adiantamento. Sem este filtro a mesma despesa entra duas vezes (adiantamento + plano da nota).
      if (this.ehReapropriacao(mov)) return;
      const cats = Array.isArray(mov.financialCategories) ? mov.financialCategories : [];
      if (!cats.length) return;
      const entries = (fcApp && typeof fcApp.categoryShareEntries === "function")
        ? fcApp.categoryShareEntries(cats)
        : cats.map(fc => ({ fc, share: 1 / cats.length }));
      const sinal = this.sinalMov(mov);
      const grupos = {};
      entries.forEach(({ fc, share }) => {
        if (!fc || fc.costCenterId == null || String(fc.costCenterId) === "") return;
        const cc = String(fc.costCenterId);
        const obra = this.obraDe(cc);
        const grupo = this.chaveObra(cc);
        if (!obra || !grupo) return;
        const conta = String(fc.financialCategoryId || "").trim();
        const nomeConta = fc.financialCategoryName || this.catName(conta) || "";
        const classe = this.classeConta(conta, nomeConta, sinal);
        const k = grupo + "|" + classe;
        const g = grupos[k] || (grupos[k] = { obra, grupo, classe, porCc: {}, contas: [], foraTotal: 0, guia: null });
        const valor = Math.abs(amount) * (Number(share) || 0);
        const og = this.origemGuia(mov, cc);
        if (og) {
          g.guia = og.guia;
          og.itens.forEach(it => {
            const parte = valor * it.valor / og.soma;
            const am = this.contaAmarrada(it.conta, cc, ctx);
            g.contas.push({
              contaId: String(it.conta || ""),
              codigo: it.conta ? this.formatAccountCode(it.conta) : "—",
              nome: it.nome || this.catName(it.conta) || "Sem nome",
              cc,
              ccNome: fc.costCenterName || this.ccNome(cc),
              valor: parte,
              amarrada: am.ok,
              motivo: am.motivo,
              origem: { doc: it.doc, credor: it.credor, imposto: it.imposto, billId: it.billId, emissao: it.emissao }
            });
            if (am.ok) g.porCc[cc] = (g.porCc[cc] || 0) + parte;
            else g.foraTotal += parte;
          });
          return;
        }
        const amarra = this.contaAmarrada(conta, cc, ctx);
        g.contas.push({
          contaId: conta,
          codigo: conta ? this.formatAccountCode(conta) : "—",
          nome: fc.financialCategoryName || this.catName(conta) || "Sem nome",
          cc,
          ccNome: fc.costCenterName || this.ccNome(cc),
          valor,
          amarrada: amarra.ok,
          motivo: amarra.motivo
        });
        if (amarra.ok) g.porCc[cc] = (g.porCc[cc] || 0) + valor;
        else g.foraTotal += valor;
      });
      Object.values(grupos).forEach(g => {
        if (!g.contas.some(c => wanted.has(c.cc))) return;
        const idsMov = Object.keys(g.porCc);
        const total = idsMov.reduce((s, id) => s + g.porCc[id], 0);
        const totalGeral = total + g.foraTotal;
        if (!(totalGeral > 0.004)) return;
        let linhas = [];
        let status = "na";
        let distratoNota = "";
        if (this.ehDistratoMov(mov)) g.emissao = this.emissaoDoMov(mov);
        if (total > 0.004 && !this.SOLTOS[g.grupo]) {
          const padrao = this.padraoObra(g.obra);
          const todos = [...new Set(idsMov.concat(padrao ? Object.keys(padrao) : []))];
          linhas = todos.map(id => {
            const valor = g.porCc[id] || 0;
            return {
              id,
              nome: this.ccNome(id),
              valor,
              atual: total > 0 ? valor * 100 / total : 0,
              esperado: padrao && padrao[id] != null ? padrao[id] : null
            };
          }).sort((a, b) => Number(a.id) - Number(b.id));
          status = "sem";
          if (padrao) {
            const ok = linhas.every(l => {
              const esp = l.esperado == null ? 0 : l.esperado;
              return Math.abs(l.atual - esp) < 0.06 || Math.abs(l.valor - total * esp / 100) < 0.02;
            });
            status = ok ? "ok" : "fora";
          }
          const virtual = this.rateioDistratoNovo(g);
          if (virtual) {
            linhas = virtual.linhas;
            status = "ok";
            distratoNota = virtual.nota;
          }
        }
        const parceria = this.activePartnership();
        const soBanco = parceria && PP && PP.isMista(parceria) && g.contas.length
          && g.contas.every((c) => PP.ehDespesaBancaria(c.codigo, c.nome));
        if (soBanco) {
          status = "na";
          distratoNota = "Despesa bancária fica 100% com o empreendedor, mesmo quando a liquidação da tarifa do boleto rateia pelo centro de custo.";
        }
        const motivos = [...new Set(g.contas.filter(c => !c.amarrada).map(c => c.motivo))];
        const row = {
          key: idx + "|" + g.grupo + "|" + g.classe,
          data: String(mov.bankMovementDate || mov.paymentDate || "").slice(0, 10),
          historico: txt(mov.bankMovementHistoricName) || txt(mov.documentIdentificationName) || "—",
          pessoa: txt(mov.clientName) || txt(mov.creditorName),
          titulo: txt(mov.billId || mov.billPayableId || mov.billReceivableId || mov.payableBillId || mov.receivableBillId || mov.titleId),
          parcela: txt(mov.installmentId || mov.installmentNumber || mov.installment),
          documento: [txt(mov.documentIdentificationId || mov.documentId), txt(mov.documentIdentificationNumber || mov.documentNumber)].filter(Boolean).join(" "),
          contaBanco: txt(mov.accountNumber || mov.account || ""),
          contaNome: txt(mov.accountName || mov.checkingAccountName || ""),
          obra: g.obra,
          grupo: g.grupo,
          classe: g.classe,
          redutora: g.classe === "receita" && g.contas.every((c) => String(c.codigo || "").replace(/\D/g, "").charAt(0) === "2"),
          entrada: sinal > 0,
          total: totalGeral,
          totalRateio: total,
          foraTotal: g.foraTotal,
          linhas,
          contas: g.contas,
          guia: g.guia,
          motivo: distratoNota || motivos.join(" · "),
          distratoNota,
          status
        };
        // Despesa que entra no banco (ex.: "(-) Retenção de IR/PIS" da nota, estorno) diminui a despesa:
        // a nota já está no plano dela pelo valor bruto. Fica negativa em todos os totais.
        if (g.classe === "despesa" && sinal > 0) {
          row.total = -row.total;
          row.totalRateio = -row.totalRateio;
          row.foraTotal = -row.foraTotal;
          row.contas = row.contas.map((c) => Object.assign({}, c, { valor: -c.valor }));
        }
        (g.classe === "repasse" ? repasses : g.classe === "despesa" ? despesas : receitas).push(row);
      });
    });
    const ord = (a, b) => {
      const rank = { fora: 0, sem: 1, ok: 2, na: 3 };
      const d = (rank[a.status] == null ? 9 : rank[a.status]) - (rank[b.status] == null ? 9 : rank[b.status]);
      if (d) return d;
      return String(b.data).localeCompare(String(a.data));
    };
    receitas.sort(ord);
    despesas.sort(ord);
    repasses.sort(ord);
    return { receitas, despesas, repasses };
  },

  ignoredAccountKeys() {
    const set = new Set();
    const v = this.visao();
    (v.ignoredAccounts || []).forEach(id => {
      const sid = String(id || "").trim();
      if (!sid) return;
      set.add(sid);
      const nk = this.normAccountKey(sid);
      if (nk) set.add(nk);
    });
    return set;
  },

  signedAmount(node, categoryId, categoryName, amount, reducerFlag, categoryType, mov) {
    const fc = this.fc();
    if (fc && typeof fc.signedAmount === "function") {
      return fc.signedAmount(node, categoryId, categoryName, amount, reducerFlag, categoryType, mov);
    }
    const abs = Math.abs(Number(amount) || 0);
    const digits = String(categoryId || "").replace(/\D/g, "");
    return digits.charAt(0) === "2" ? -abs : abs;
  },

  isReducingAccount(categoryId, categoryName, node) {
    const fc = this.fc();
    if (fc && typeof fc.isReducingAccount === "function") {
      return fc.isReducingAccount(categoryId, categoryName, node);
    }
    return !!(node && node.redutora);
  },

  allocate(mov) {
    const fcApp = this.fc();
    const amount = Number(mov.bankMovementAmount) || 0;
    const wanted = this.costCenterIds.map(String);
    let cats = Array.isArray(mov.financialCategories) ? mov.financialCategories : [];
    // Sem plano financeiro = transferência / aplicação — fora do DFC
    if (!cats.length) return [];
    if (wanted.length) {
      cats = cats.filter(fc => wanted.includes(String(fc.costCenterId)));
    }
    if (!cats.length) return [];

    const ignored = this.ignoredAccountKeys();
    const part = this.activePartnership();
    const PP = typeof ParametrizacaoParceiroApp !== "undefined" ? ParametrizacaoParceiroApp : null;
    const shareEntries = (fcApp && typeof fcApp.categoryShareEntries === "function")
      ? fcApp.categoryShareEntries(cats)
      : cats.map((fc) => ({ fc, share: 1 / cats.length }));

    return shareEntries.map(({ fc, share }) => {
      const categoryId = String(fc.financialCategoryId || "").trim();
      if (!categoryId) return null;
      const nk = this.normAccountKey(categoryId);
      if (ignored.has(categoryId) || (nk && ignored.has(nk))) return null;

      let factor = 1;
      if (part && PP) {
        const obra = PP.obraForCostCenter(part, fc.costCenterId)
          || (part.obras && part.obras[0])
          || null;
        const og = obra ? this.origemGuia(mov, fc.costCenterId) : null;
        if (og) {
          factor = og.itens.reduce((s, it) => s + it.valor * PP.partnershipAmountFactor(part, obra, it.conta, it.nome), 0) / og.soma;
          if (!(factor > 0)) return null;
        } else if (obra) {
          const nomeConta = fc.financialCategoryName || this.catName(categoryId) || "";
          if (PP.isMista(part) && PP.ehDespesaBancaria(categoryId, nomeConta)) return null;
          if (!PP.accountEntersPartnership(part, obra, categoryId)) return null;
          factor = PP.partnershipAmountFactor(part, obra, categoryId, nomeConta);
          if (!factor) return null;
        }
      }

      return {
        amount: amount * share * factor,
        categoryId,
        categoryName: fc.financialCategoryName || this.catName(fc.financialCategoryId) || "Sem nome",
        costCenterId: fc.costCenterId,
        costCenterName: fc.costCenterName,
        reducer: fc.financialCategoryReducer,
        categoryType: fc.financialCategoryType,
        mov
      };
    }).filter(Boolean);
  },

  buildTree(allocs) {
    this.ensureDfcReady();
    const visao = this.visao();
    const groups = (visao.groups || []).map(g => ({
      ...g,
      amount: 0,
      accountRows: []
    }));
    const byId = Object.fromEntries(groups.map(g => [g.id, g]));
    const part = this.activePartnership();
    const PP = typeof ParametrizacaoParceiroApp !== "undefined" ? ParametrizacaoParceiroApp : null;

    const accToNode = {};
    groups.forEach(g => {
      (g.accounts || []).forEach(id => {
        const sid = String(id).trim();
        if (!sid) return;
        accToNode[sid] = g.id;
        const nk = this.normAccountKey(sid);
        if (nk) accToNode[nk] = g.id;
        const dotted = this.formatAccountCode(sid);
        if (dotted) {
          accToNode[dotted] = g.id;
          const nk2 = this.normAccountKey(dotted);
          if (nk2) accToNode[nk2] = g.id;
        }
      });
    });

    const unmatched = { total: 0, samples: [] };
    const accIndex = {};

    allocs.forEach(a => {
      const rawId = String(a.categoryId || "").trim();
      if (!rawId) return;
      const nk = this.normAccountKey(rawId);
      const dotted = this.formatAccountCode(rawId);
      const nid = accToNode[rawId] || (nk && accToNode[nk]) || (dotted && accToNode[dotted]) || null;
      if (!nid || !byId[nid]) {
        unmatched.total += Number(a.amount) || 0;
        if (unmatched.samples.length < 12) {
          unmatched.samples.push({ id: rawId, name: a.categoryName, amount: a.amount });
        }
        return;
      }
      const node = byId[nid];
      const amount = this.signedAmount(node, a.categoryId, a.categoryName, a.amount, a.reducer, a.categoryType, a.mov);
      node.amount += amount;

      const idxKey = nk || rawId;
      if (!accIndex[idxKey]) {
        accIndex[idxKey] = {
          id: rawId,
          displayId: this.formatAccountCode(rawId),
          name: a.categoryName,
          amount: 0,
          items: [],
          parentId: node.id,
          redutora: !!(node.redutora || this.isReducingAccount(a.categoryId, a.categoryName, node)
            || /^(S|SIM|TRUE|1|Y|R)$/i.test(String(a.reducer || "").trim()))
        };
      }
      accIndex[idxKey].amount += amount;
      accIndex[idxKey].name = a.categoryName || accIndex[idxKey].name;
      accIndex[idxKey].items.push({ ...a, amount });
    });
    this.unmatchedInfo = unmatched;
    this.accountIndex = accIndex;

    Object.values(accIndex).forEach(acc => {
      const node = byId[acc.parentId];
      if (node) node.accountRows.push(acc);
    });

    groups.forEach(g => {
      g.accountRows.sort((a, b) => String(a.displayId || a.id).localeCompare(String(b.displayId || b.id), "pt-BR", { numeric: true }));
    });

    // Rollup bottom-up
    const depthOf = (g) => {
      let d = 0, cur = g;
      while (cur && cur.parentId && byId[cur.parentId]) { d++; cur = byId[cur.parentId]; }
      return d;
    };
    [...groups].filter(g => g.type !== "formula").sort((a, b) => depthOf(b) - depthOf(a)).forEach(g => {
      const children = groups.filter(c => c.parentId === g.id && c.type !== "formula");
      children.forEach(ch => { g.amount += ch.amount; });
    });

    const sumNodes = (ids) => ids.reduce((s, id) => s + ((byId[id] && byId[id].amount) || 0), 0);
    const applySum = (id, parts) => {
      if (!byId[id]) return;
      byId[id].amount = sumNodes(parts);
    };
    applySum("g_03", ["g_04", "g_05"]);
    applySum("g_06", ["g_01", "g_02", "g_03"]);
    applySum("g_08", ["g_06", "g_07"]);
    applySum("g_10", ["g_08", "g_09"]);
    applySum("g_12", ["g_10", "g_11"]);

    const hideNode = (node) => {
      if (!part || !PP || !node) return false;
      return PP.isDfcHiddenForParceria(part, node);
    };

    if (!this._expandInited) {
      groups.filter(g => !g.parentId && g.type !== "formula").forEach(g => this.expanded.add(g.id));
      this._expandInited = true;
    }

    const rows = [];
    const pushNode = (node, level) => {
      if (hideNode(node)) return;
      const children = groups.filter(g => g.parentId === node.id && !hideNode(g));
      const hasKids = children.length > 0 || (node.accountRows && node.accountRows.length > 0);
      rows.push({
        id: node.id,
        code: node.code || "",
        name: node.name || "",
        amount: node.amount,
        level,
        hasKids,
        isAccount: false,
        isFormula: node.type === "formula",
        type: node.type
      });
      if (!this.expanded.has(node.id)) return;
      children.forEach(ch => pushNode(ch, level + 1));
      (node.accountRows || []).forEach(acc => {
        const code = acc.displayId || this.formatAccountCode(acc.id);
        const redFlag = acc.redutora ? " (−)" : "";
        rows.push({
          id: acc.id,
          code,
          name: `${acc.name || ""}${redFlag}`.trim(),
          amount: acc.amount,
          level: level + 1,
          isAccount: true,
          hasKids: false,
          parentId: node.id
        });
      });
    };
    groups.filter(g => !g.parentId).forEach(g => pushNode(g, 0));

    const receitas = (byId.g_01 && byId.g_01.amount) || 0;
    const custos = (byId.g_04 && byId.g_04.amount) || 0;
    const despesas = (byId.g_05 && byId.g_05.amount) || 0;
    const gco = (byId.g_06 && byId.g_06.amount) || (receitas + custos + despesas);
    const custosDespesas = custos + despesas;
    this.totals = { receitas, custos, despesas, custosDespesas, gco };
    this.lines = rows;
  },

  rebuildFromMovements() {
    const allocs = [];
    (this.movements || []).forEach(mov => this.allocate(mov).forEach(a => allocs.push(a)));
    const fcApp = this.fc();
    if (fcApp && typeof fcApp.settleAdvancesInAllocs === "function") {
      fcApp.settleAdvancesInAllocs(allocs, this.movements);
    }
    this.buildTree(allocs);
    this.conferencias = this.montarConferencia();
  },

  async load() {
    if (!this.costCenterIds.length) {
      this.error = "Selecione ao menos um centro de custo / obra (ex.: 13600 e 13601).";
      this.render();
      return;
    }
    if ((this.companyIds || []).length !== 1 || !this.companyId) {
      this.error = "Selecione uma empresa. A prestação consulta uma empresa por vez, a da obra do parceiro.";
      this.render();
      return;
    }
    this.loading = true;
    this.loadMsg = "Carregando títulos…";
    this.loadPct = 12;
    this.error = "";
    this.rastreio = null;
    this.selectedAccount = null;
    this.saldoCc = null;
    this.retencaoSaldo = null;
    const gen = ++this.dashGen;
    this.render();
    const { start, end } = this.periodBounds();
    const saldoP = this.carregarSaldoParceria(gen);
    try {
      await this.ensureCategories();
      this.ensureDfcReady();
      if (!window.SiengeApiService || typeof SiengeApiService.getBankMovements !== "function") {
        throw new Error("API de caixa e banco indisponível.");
      }
      const movimentos = await SiengeApiService.getBankMovements(start, end, {
        selectionType: "M",
        companyId: this.companyId,
        costCentersId: this.costCenterIds
      });
      if (gen !== this.dashGen) return;
      this.movements = movimentos;
      await this.carregarEmissoesDistrato();
      if (gen !== this.dashGen) return;
      this.rebuildFromMovements();
      if (!this.movements.length) {
        this.error = "Nenhum movimento de caixa/banco no período para os filtros selecionados.";
      } else if (this.unmatchedInfo && Math.abs(this.unmatchedInfo.total) > 0.005) {
        this.error = "";
      }
      try {
        await this.rastrearGuias();
      } catch (e) {
        console.warn("[Prestação de Contas] Origem das guias:", e);
        this.rastreio = { msg: "Não foi possível rastrear a origem das guias de impostos. Elas seguem pela conta da própria guia.", erro: true };
      }
      if (gen !== this.dashGen) return;
      this.rebuildFromMovements();
      try {
        await this.carregarRetencaoMista();
      } catch (e) {
        console.warn("[Prestação de Contas] Retenção da conta de distribuição:", e);
      }
      try {
        this.loadMsg = "Calculando a retenção de saldo…";
        await this.carregarRetencaoSaldo(gen);
      } catch (e) {
        console.warn("[Prestação de Contas] Retenção de saldo:", e);
      }
      try {
        await this.lerDataRepasseBanco();
      } catch (e) {
        console.warn("[Prestação de Contas] Data do repasse no banco:", e);
      }
      await saldoP;
    } catch (err) {
      if (gen !== this.dashGen) return;
      console.error("[Prestação de Contas]", err);
      this.error = err && err.message ? err.message : "Falha ao consultar a API de movimento bancário.";
      this.movements = [];
      this.lines = [];
      try { await saldoP; } catch (e) {}
    }
    if (gen !== this.dashGen) return;
    try {
      await this.carregarPaineis();
    } catch (err) {
      console.error("[Prestação de Contas] Painéis:", err);
      if (this.dash) this.dash.erro = (err && err.message) || "Falha ao consultar o Sienge.";
    } finally {
      if (gen !== this.dashGen) return;
      this.loading = false;
      this.render();
    }
  },

  reiniciar() {
    const comp = this.competenciaPadrao();
    this.dashGen++;
    this.loading = false;
    this.retencaoSaldo = null;
    this.year = comp.year;
    this.month = comp.month;
    this.companyId = "";
    this.companyIds = [];
    this.partnershipId = "";
    this.costCenterIds = [];
    this.ccSearch = "";
    this.empOpen = false;
    this.empQuery = "";
    this.aba = "obra";
    this.confFiltro = "";
    this.confAberta = "";
    this.movements = [];
    this.lines = [];
    this.conferencias = { receitas: [], despesas: [], repasses: [] };
    this.totals = { receitas: 0, custos: 0, despesas: 0, custosDespesas: 0, gco: 0 };
    this.error = "";
    this.rastreio = null;
    this.retencaoMista = null;
    this.saldoCc = null;
    this.selectedAccount = null;
    this.dash = null;
    this.gruposAbertos = new Set();
    if (this._chartTempo) {
      this._chartTempo.destroy();
      this._chartTempo = null;
    }
    this.render();
  },

  limpar() {
    if (this.loading) return;
    this.reiniciar();
  },

  setLoad(txt, pct) {
    this.loadMsg = txt;
    this.loadPct = pct;
    const t = document.getElementById("pc-load-txt");
    const b = document.getElementById("pc-load-bar");
    if (t) t.textContent = txt;
    if (b) b.style.width = pct + "%";
  },

  loadHtml() {
    const pct = Math.max(4, Math.min(100, Number(this.loadPct) || 8));
    return `<div class="ml-load pcx-load">
      <div class="loading-spinner" aria-hidden="true"></div>
      <div class="loading-status-text" id="pc-load-txt">${this.esc(this.loadMsg || "Carregando títulos…")}</div>
      <div class="ml-load-track"><div class="loading-progress-bar" id="pc-load-bar" style="width:${pct}%"></div></div>
    </div>`;
  },

  render() {
    const root = document.getElementById("prestacao-contas-root");
    if (!root) return;
    const prevScroll = document.getElementById("pc-conf-scroll");
    const prevTop = prevScroll ? prevScroll.scrollTop : 0;
    const partnerships = this.parceriasVisiveis();
    const conf = this.conferencias || { receitas: [], despesas: [], repasses: [] };
    const nFora = (rows) => (rows || []).filter(r => r.status === "fora").length;
    const pad = n => String(n).padStart(2, "0");
    const abas = { obra: 1, repasse: 1, saldo: 1, vendas: 1, estoque: 1, carteira: 1, inad: 1 };
    const temRetencao = !!this.retencaoCfg();
    if (temRetencao) abas.retencao = 1;
    const aba = abas[this.aba] ? this.aba : "obra";
    const nForaConf = nFora(conf.receitas) + nFora(conf.despesas) + nFora(conf.repasses);
    const semDados = !this.loading && !(this.movements || []).length && !this.dash;
    const tab = (id, icon, txt, count) => `<button type="button" role="tab" aria-selected="${aba === id}" class="ml-tab${aba === id ? " is-active" : ""}" onclick="PrestacaoContasApp.setAba('${id}')"><i data-lucide="${icon}"></i> ${txt}${count ? ` <span class="ml-tab-count">${count}</span>` : ""}</button>`;

    root.innerHTML = `
      <div class="pcx-page">
        <div class="pcx-head">
        <div class="pcx-bloco-rot">Escolha</div>
        <div class="cc-toolbar pcx-toolbar">
          ${this.empresaFiltroHtml()}
          ${partnerships.length || this.companyIds.length ? `<label class="pcx-field pcx-field-parc">
            <span class="ml-emp-filter-label">Parceria</span>
            <select class="pcx-input" onchange="PrestacaoContasApp.applyPartnership(this.value)">
              <option value="">Todas (opcional)</option>
              ${partnerships.map(p => {
                const obras = (p.obras && p.obras.map(o => o.code).filter(Boolean).join(", ")) || p.obraCode || "";
                return `<option value="${this.esc(p.id)}" ${this.partnershipId === p.id ? "selected" : ""}>${this.esc(p.partnerName)}${obras ? " · obras " + this.esc(obras) : ""}</option>`;
              }).join("")}
            </select>
          </label>` : `<label class="pcx-field pcx-field-parc">
            <span class="ml-emp-filter-label">Parceria</span>
            <select class="pcx-input" disabled><option>Selecione a empresa</option></select>
          </label>`}
          <div class="tvig-filter-slot tvig-comp-slot">
            <label class="tvig-comp-label" for="pc-comp">Mês de referência</label>
            <input type="month" id="pc-comp" class="tvig-comp-input" title="Consulta pela data de pagamento" value="${this.year}-${pad(this.month)}" onchange="PrestacaoContasApp.setCompetencia(this.value)">
          </div>
          <div class="tvig-filter-slot tvig-comp-slot pcx-repasse-slot">
            <label class="tvig-comp-label" for="pc-repasse">Data do repasse</label>
            <input type="date" id="pc-repasse" class="tvig-comp-input" title="Data do repasse / distribuição dos valores. Aparece no PDF." value="${this.esc(this.dataRepasse())}" onchange="PrestacaoContasApp.setDataRepasse(this.value)">
          </div>
          <div class="cc-toolbar-actions pcx-escolha-acoes">
            <button type="button" class="btn btn-primary cc-atualizar" onclick="PrestacaoContasApp.load()" ${this.loading ? "disabled" : ""}>
              <i data-lucide="refresh-cw"></i> Carregar
            </button>
            <button type="button" class="pcx-limpar-link" onclick="PrestacaoContasApp.limpar()" ${this.loading ? "disabled" : ""}>Limpar</button>
          </div>
        </div>

        <div class="pcx-ccs" style="max-width:520px;">
          ${this.ccFiltroHtml()}
        </div>
        </div>
        ${semDados ? "" : `<div class="pcx-fim">
          <div class="pcx-bloco pcx-situacao">
            <span class="pcx-bloco-rot">Situação</span>
            ${this.loading ? `<span class="pcx-sit-txt">Carregando…</span>` : (nForaConf
              ? `<span class="pcx-sit-txt is-fora">Conferência: <b>${nForaConf}</b> ${nForaConf === 1 ? "lançamento fora da regra" : "lançamentos fora da regra"}</span>
                 <button type="button" class="pcx-sit-link" onclick="PrestacaoContasApp.setAba('${nFora(conf.receitas) + nFora(conf.despesas) ? "obra" : "repasse"}')">Ver na ${nFora(conf.receitas) + nFora(conf.despesas) ? "Validação" : "aba Repasse anterior"} ›</button>`
              : `<span class="pcx-sit-txt is-ok">✓ Tudo conferido</span>`)}
          </div>
          <div class="pcx-bloco pcx-concluir-bloco">
            <span class="pcx-bloco-rot">Concluir</span>
            <details class="pcx-concluir">
              <summary class="btn btn-primary">Concluir ▾</summary>
              <div class="pcx-concluir-menu" role="menu">
                <button type="button" role="menuitem" id="pcx-pdf-btn" onclick="PrestacaoContasApp.exportar()" ${this.loading ? "disabled" : ""} title="Gerar relatório executivo da prestação em PDF">
                  <i data-lucide="download"></i> <span><b>Baixar PDF</b><small>Relatório executivo da prestação</small></span>
                </button>
                ${this.podePublicarPortal() ? `<button type="button" role="menuitem" id="pcx-portal-btn" onclick="PrestacaoContasApp.publicarNoPortal()" ${this.loading ? "disabled" : ""} title="Gera o PDF e publica na pasta 05 (Prestação de contas) do Portal do parceiro, com nova versão">
                  <i data-lucide="library"></i> <span><b>Publicar no portal</b><small>Pasta 05 do Portal do parceiro</small></span>
                </button>` : ""}
                ${this.podeGerarTitulos() && this.partnershipId ? `<button type="button" role="menuitem" onclick="PrestacaoContasApp.abrirTitulos()" ${this.loading ? "disabled" : ""} title="Criar no Sienge os títulos a pagar do valor a distribuir de cada sócio">
                  <i data-lucide="file-plus-2"></i> <span><b>Gerar títulos no Sienge</b><small>Valor a distribuir de cada sócio</small></span>
                </button>` : ""}
              </div>
            </details>
          </div>
        </div>`}

        ${this.error ? `<div class="pcx-alert is-error">${this.esc(this.error)}</div>` : ""}
        ${this.rastreio && this.rastreio.erro ? `<div class="pcx-alert is-warn"><span>${this.esc(this.rastreio.msg)}</span></div>` : ""}

        ${semDados ? `<div class="pcx-guia">
          <div class="pcx-guia-tit">Como fazer a prestação de contas</div>
          <ol>
            <li><b>Escolha</b><span>a empresa, a parceria e o mês acima, e clique em Carregar.</span></li>
            <li><b>Confira</b><span>os lançamentos fora da regra na Validação e no Repasse anterior.</span></li>
            <li><b>Conclua</b><span>baixe o PDF, publique no portal ou gere os títulos no Sienge.</span></li>
          </ol>
        </div>` : `<div class="ml-tabs pcx-tabs pcx-tabs-grupos" role="tablist">
          <span class="pcx-tab-grupo">Conferir</span>
          ${tab("obra", "clipboard-check", "Validação", nFora(conf.receitas) + nFora(conf.despesas))}
          ${tab("repasse", "split", "Repasse anterior", nFora(conf.repasses))}
          <span class="pcx-tab-sep" aria-hidden="true"></span>
          <span class="pcx-tab-grupo">Relatório</span>
          ${tab("vendas", "handshake", "Vendas e distratos")}
          ${tab("estoque", "warehouse", "Estoque")}
          ${tab("carteira", "wallet", "Carteira")}
          ${tab("inad", "alert-circle", "Inadimplência")}
          ${tab("saldo", "landmark", "Saldo")}
          ${temRetencao ? tab("retencao", "piggy-bank", "Retenção de saldo") : ""}
        </div>`}

        ${semDados ? "" : (this.loading ? this.loadHtml() : (aba === "retencao" ? this.retencaoSaldoAbaHtml() : aba === "saldo" ? this.saldoParceriaHtml() : (aba === "obra" || aba === "repasse" ? this.conferirHtml(aba) : this.painelHtml(aba))))}
      </div>
    `;
    if (window.lucide) lucide.createIcons();
    this.ligarEmpresaFiltro();
    this.ligarCcFiltro();
    if (!this.loading && aba === "carteira") this.desenharTempo();
    const novoScroll = document.getElementById("pc-conf-scroll");
    if (novoScroll && prevTop) novoScroll.scrollTop = prevTop;
  },

  seloRateio(status, motivo, prestacao) {
    const ok = status === "ok" || prestacao;
    const txt = prestacao ? "Rateio da prestação" : ({ ok: "Conferido", fora: "Fora do padrão", sem: "Sem % no centro", na: "Não se aplica rateio" }[status] || "—");
    const tip = prestacao ? motivo : (status === "na" ? (motivo || "Conta do plano financeiro que não entra no rateio da parceria") : "");
    const cls = prestacao ? "ok" : status;
    const ico = ok ? `<i data-lucide="check"></i>` : "";
    return `<span class="pcx-selo is-${cls}"${tip ? ` title="${this.esc(tip)}"` : ""}>${ico}${txt}</span>`;
  },

  seloGrupo(fora, n) {
    if (fora) return `<span class="pcx-selo is-fora">${fora} fora</span>`;
    if (!n) return "";
    return `<span class="pcx-selo is-ok"><i data-lucide="check"></i> Conferido</span>`;
  },

  textoCentros(linhas, campo) {
    const lista = (linhas || []).filter(l => campo === "atual" ? l.valor > 0.004 : l.esperado != null);
    if (!lista.length) return campo === "esperado" ? "Não cadastrado" : "—";
    return lista.map(l => `${this.esc(l.id)} ${this.fmtPct(l[campo])}`).join(" · ");
  },

  dataBr(iso) {
    const p = String(iso || "").slice(0, 10).split("-");
    return p.length === 3 && p[0].length === 4 ? `${p[2]}/${p[1]}/${p[0]}` : "—";
  },

  isoMaisDias(iso, dias) {
    const p = String(iso || "").slice(0, 10).split("-");
    if (p.length !== 3) return "";
    const d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    if (Number.isNaN(d.getTime())) return "";
    d.setDate(d.getDate() + (Number(dias) || 0));
    const pad = (n) => String(n).padStart(2, "0");
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  },

  chaveConta(s) {
    return String(s || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
  },

  /* Resultado do terrenista nesta competência. Despesa bancária sai inteira do empreendedor e não entra aqui. */
  baseMista() {
    const PP = window.ParametrizacaoParceiroApp;
    const part = this.activePartnership();
    if (!part || !PP || typeof PP.isMista !== "function" || !PP.isMista(part)) return null;
    const wanted = (this.costCenterIds || []).map(String);
    const fcApp = this.fc();
    let valor = 0;
    let bancarias = 0;
    let rec = 0;   // receita na parte do terrenista (com as redutoras)
    let desp = 0;  // despesa na parte do terrenista (distrato, cobrança... menos a retenção da nota)
    (this.movements || []).forEach((mov) => {
      const amount = Number(mov.bankMovementAmount) || 0;
      if (!amount) return;
      let cats = Array.isArray(mov.financialCategories) ? mov.financialCategories : [];
      if (!cats.length) return;
      if (wanted.length) cats = cats.filter((fc) => wanted.includes(String(fc.costCenterId)));
      if (!cats.length) return;
      const entries = (fcApp && typeof fcApp.categoryShareEntries === "function")
        ? fcApp.categoryShareEntries(cats)
        : cats.map((fc) => ({ fc, share: 1 / Math.max(cats.length, 1) }));
      const sinal = this.sinalMov(mov);
      entries.forEach(({ fc, share }) => {
        const categoryId = String((fc && fc.financialCategoryId) || "").trim();
        if (!categoryId) return;
        const nome = (fc && fc.financialCategoryName) || this.catName(categoryId) || "";
        if (this.classeConta(categoryId, nome, sinal) === "repasse") return;
        const parte = Math.abs(amount) * (Number(share) || 0);
        if (PP.ehDespesaBancaria(categoryId, nome)) {
          bancarias += parte;
          return;
        }
        const obra = PP.obraForCostCenter(part, fc.costCenterId) || (part.obras && part.obras[0]) || null;
        if (!obra || !PP.accountEntersPartnership(part, obra, categoryId)) return;
        const factor = PP.partnershipAmountFactor(part, obra, categoryId, nome);
        if (!(factor > 0)) return;
        // Redutora da receita (plano 2.x tratado como receita, ex.: Desconto de Juros Contratuais) sempre diminui.
        const redutoraReceita = this.classeConta(categoryId, nome, sinal) === "receita"
          && String(categoryId).replace(/\D/g, "").charAt(0) === "2";
        if (redutoraReceita) { valor -= parte * factor; rec -= parte * factor; return; }
        const v = this.signedAmount(null, categoryId, nome, parte * factor, fc.financialCategoryReducer, fc.financialCategoryType, mov);
        valor += v;
        if (String(categoryId).replace(/\D/g, "").charAt(0) === "1") rec += v;
        else desp -= v;
      });
    });
    return { valor, bancarias, rec, desp };
  },

  tipoRetencao(id, nome) {
    const PP = window.ParametrizacaoParceiroApp;
    const n = String(nome || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
    if (/DISTRIBUICAO DE LUCRO|\bREPASSE\b/.test(n)) return "";
    if (PP && PP.ehDespesaBancaria(id, nome)) return "";
    const gid = this.noDfc(id, nome);
    if (gid.indexOf("g_02") === 0 || /\bPIS\b|\bCOFINS\b|\bIRPJ\b|\bCSLL\b|\bIRRF\b|IMPOSTO DE RENDA/.test(n)) return "imposto";
    if (gid === "g_05_03" || gid.indexOf("g_05_03_") === 0 || /ADMINISTRATIV|DESPESAS OPERACIONAIS|DESPESA OPERACIONAL/.test(n)) return "despesa";
    return "";
  },

  contaDoTitulo(bill) {
    const nums = [];
    const push = (v) => {
      const s = String(v || "").trim();
      if (s) nums.push(s);
    };
    push(bill && (bill.accountNumber || bill.checkingAccountNumber || bill.bankAccountNumber));
    (bill && bill.payments || []).forEach((pay) => {
      push(pay && (pay.accountNumber || pay.checkingAccountNumber));
      (pay && pay.bankMovements || []).forEach((bm) => push(bm && bm.accountNumber));
    });
    return nums;
  },

  async outcomeFaixa(start, end, companyId, depth) {
    const fetchFn = window.siengeFetchWithRetry || window.siengeFetch;
    if (typeof fetchFn !== "function") throw new Error("A consulta ao Sienge não está disponível.");
    let endpoint = "/bulk-data/v1/outcome?startDate=" + encodeURIComponent(start)
      + "&endDate=" + encodeURIComponent(end)
      + "&selectionType=D&correctionIndexerId=0&correctionDate=2023-01-01&withAuthorizations=false";
    if (companyId) endpoint += "&companyId=" + encodeURIComponent(companyId);
    try {
      const payload = await fetchFn(endpoint, 2);
      return (payload && payload.data) || (Array.isArray(payload) ? payload : []);
    } catch (err) {
      const grande = Number(err && err.status) === 507 || /\b507\b/.test(String((err && err.message) || ""));
      if (!grande || (depth || 0) > 5 || start >= end) throw err;
      const s = new Date(start + "T12:00:00");
      const e = new Date(end + "T12:00:00");
      const midDate = new Date(s.getTime() + Math.floor((e - s) / 2));
      const pad = (n) => String(n).padStart(2, "0");
      const mid = midDate.getFullYear() + "-" + pad(midDate.getMonth() + 1) + "-" + pad(midDate.getDate());
      const next = this.isoMaisDias(mid, 1);
      if (!(mid >= start && mid < end && next <= end)) throw err;
      const left = await this.outcomeFaixa(start, mid, companyId, (depth || 0) + 1);
      const right = await this.outcomeFaixa(next, end, companyId, (depth || 0) + 1);
      return left.concat(right);
    }
  },

  reterDaConta(part, bills) {
    const PP = window.ParametrizacaoParceiroApp;
    const alvo = this.chaveConta(part && part.contaDistribuicao);
    const ccs = new Set((PP ? PP.sociosPorPapel(part, "empreendedor") : []).map((s) => String(s.ccTitulo || "").replace(/\D/g, "")).filter(Boolean));
    const tot = { impostos: 0, despesas: 0 };
    (bills || []).forEach((bill) => {
      if (!bill) return;
      if (part && part.companyId && String(bill.companyId || "") && String(bill.companyId) !== String(part.companyId)) return;
      const doc = String(bill.documentIdentificationId || "").toUpperCase();
      if (doc === "DIST") return;
      const saldo = bill.balanceAmount != null ? Number(bill.balanceAmount) : (Number(bill.originalAmount) || 0);
      if (!(saldo > 0.009)) return;
      const contas = this.contaDoTitulo(bill).map((c) => this.chaveConta(c)).filter(Boolean);
      if (alvo && contas.length && !contas.some((c) => c === alvo || c.indexOf(alvo) >= 0 || alvo.indexOf(c) >= 0)) return;
      const cats = Array.isArray(bill.paymentsCategories) ? bill.paymentsCategories : [];
      if (!cats.length) return;
      if (alvo && !contas.length) {
        const noCc = cats.some((c) => ccs.has(String(c.costCenterId || "").replace(/\D/g, "")));
        if (ccs.size && !noCc) return;
      }
      const rates = cats.map((c) => Number(c && c.financialCategoryRate));
      const soma = rates.reduce((s, n) => s + (Number.isFinite(n) ? n : 0), 0);
      cats.forEach((c, i) => {
        const tipo = this.tipoRetencao(c && c.financialCategoryId, c && c.financialCategoryName);
        if (!tipo) return;
        const rate = soma > 0 ? ((Number.isFinite(rates[i]) ? rates[i] : 0) / soma) : (1 / cats.length);
        tot[tipo] += saldo * rate;
      });
    });
    return tot;
  },

  async carregarRetencaoMista() {
    const PP = window.ParametrizacaoParceiroApp;
    const part = this.activePartnership();
    if (!part || !PP || !PP.isMista(part)) {
      this.retencaoMista = null;
      return;
    }
    const base = this.baseMista() || { valor: 0, bancarias: 0 };
    const data = PP.dataPagamentoMista(part, this.year, this.month);
    const pack = { base, data, impostos: 0, despesas: 0, erro: "", carregou: false };
    this.retencaoMista = pack;
    if (!data) return;
    const fim = this.isoMaisDias(data, 30);
    if (!fim) return;
    try {
      const bills = await this.outcomeFaixa(data, fim, this.companyId || part.companyId, 0);
      const tot = this.reterDaConta(part, bills);
      pack.impostos = tot.impostos;
      pack.despesas = tot.despesas;
      pack.carregou = true;
    } catch (e) {
      pack.erro = "Não foi possível ler os títulos a pagar dos próximos 30 dias.";
    }
    this.retencaoMista = pack;
  },

  /** Sociedade configurada para distribuir só o resultado do mês (receita - despesas, sem saldo anterior). */
  distribuiResultadoMes() {
    const PP = window.ParametrizacaoParceiroApp;
    const part = this.activePartnership();
    return !!(part && PP && typeof PP.baseDistribuicao === "function" && PP.isSociedade(part) && PP.baseDistribuicao(part) === "resultado");
  },

  /** Impostos e despesas que saem dos empreendedores na mista: da "retenção de saldo" (itens marcados) quando ela
      está ligada na parceria; senão, dos títulos a pagar dos 30 dias após o pagamento do terrenista. */
  valoresRetencaoMista() {
    const pack = this.retencaoMista;
    if (this.retencaoCfg() && this.retencaoSaldo) {
      const itens = this.itensRetencao().filter((i) => i.marcado);
      const soma = (g) => itens.filter((i) => i.grupo === g).reduce((s, i) => s + (Number(i.valor) || 0), 0);
      return { impostos: soma("Impostos"), despesas: soma("Despesas"), fonte: "retencao" };
    }
    return { impostos: pack ? Number(pack.impostos) || 0 : 0, despesas: pack ? Number(pack.despesas) || 0 : 0, fonte: "titulos" };
  },

  distribuicaoMistaHtml() {
    const PP = window.ParametrizacaoParceiroApp;
    const part = this.activePartnership();
    if (!part || !PP || !PP.isMista(part)) return "";
    const meses = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
    const mesNome = meses[(Number(this.month) || 1) - 1] || "";
    const pack = this.retencaoMista;
    const base = (pack && pack.base) || this.baseMista() || { valor: 0, bancarias: 0 };
    const vr = this.valoresRetencaoMista();
    const dist = PP.distribuicaoEmpreendedores(part, base.valor, vr.impostos, vr.despesas, base.bancarias);
    const origem = part.contaTerrenista || "conta do terrenista";
    const destino = part.contaDistribuicao || "conta de distribuição";
    const data = (pack && pack.data) || PP.dataPagamentoMista(part, this.year, this.month);
    const quando = data ? this.dataBr(data) : "no dia do pagamento do terrenista";
    const docNum = "DISTRIBUIÇÃO " + String(this.month).padStart(2, "0") + " " + this.year;
    const linhas = dist.linhas || [];
    const alerta = !linhas.length
      ? `<div class="pcx-alert is-warn">Cadastre os credores empreendedores e a parte de cada um na fatia de ${this.esc(PP.fmtPctCurto(dist.fatiaEmp))}%.</div>`
      : (!this.movements.length
        ? ""
        : (!(base.valor > 0.009)
          ? `<div class="pcx-alert is-warn">Nesta competência o terrenista não tem valor a receber, então não há transferência para a conta ${this.esc(destino)}.</div>`
          : `<div class="pcx-alert pcx-dist-alerta"><div><strong>Transferência no dia do terrenista.</strong> Em ${this.esc(quando)}, ao pagar o terrenista na conta ${this.esc(origem)}, transferir para a conta ${this.esc(destino)}, um lançamento para cada empreendedor:${linhas.map((row) => `<div>${this.esc(row.socio.name)} · R$ ${this.esc(PP.dinheiro(row.bruto))}</div>`).join("")}</div></div>`));
    const corpo = linhas.map((row) => {
      const s = row.socio;
      const texto = PP.textoObservacaoDistribuicao(mesNome, this.year, row.bruto, row.impostos, (row.despesas || 0) + (row.bancarias || 0), row.liquido);
      const plano = [s.planoId, s.planoNome].filter(Boolean).join(" — ");
      return `<tr>
        <td>${this.esc(s.name)}<div class="pcx-dist-sub">ID ${this.esc(s.id)} · ${this.esc(PP.fmtPctCurto(row.share))}% da fatia · efetivo ${this.esc(PP.fmtPctCurto(row.efetivo))}%</div></td>
        <td>${this.esc(s.ccTitulo || "—")}${s.ccTituloNome ? `<div class="pcx-dist-sub">${this.esc(s.ccTituloNome)}</div>` : ""}</td>
        <td>${this.esc(plano || "—")}<div class="pcx-dist-sub">${this.esc(s.docTipo || "DIST")} ${this.esc(docNum)}</div></td>
        <td class="is-right">${this.fmt(row.bruto)}</td>
        <td class="is-right">${this.fmt(row.bancarias || 0)}</td>
        <td class="is-right">${this.fmt(row.impostos)}</td>
        <td class="is-right">${this.fmt(row.despesas)}</td>
        <td class="is-right pcx-valor">${this.fmt(row.liquido)}</td>
        <td class="pcx-dist-obs">${this.esc(texto)}</td>
      </tr>`;
    }).join("");
    const avisoRet = vr.fonte === "retencao"
      ? "Impostos e despesas operacionais da Retenção de saldo (itens marcados)."
      : !data
      ? "Defina o dia do pagamento do terrenista para calcular os 30 dias de caixa."
      : (pack && pack.erro
        ? pack.erro
        : (pack && pack.carregou
          ? "Impostos e despesas administrativas com vencimento de " + this.dataBr(data) + " a " + this.dataBr(this.isoMaisDias(data, 30)) + " na conta " + destino + "."
          : "Carregue a competência para buscar as retenções dos próximos 30 dias."));
    return `<section class="pcx-dist">
      <h3>Distribuição dos empreendedores</h3>
      <p>O terrenista tem ${this.esc(PP.fmtPctCurto(dist.terrPct))}% e, nesta competência, ${this.fmt(base.valor)} a receber. Cada empreendedor sai dessa base: 50% de uma fatia de ${this.esc(PP.fmtPctCurto(dist.fatiaEmp))}% são ${this.esc(PP.fmtPctCurto(dist.fatiaEmp / 2))}% do negócio. Despesas bancárias do período: ${this.fmt(base.bancarias)}, por conta do empreendedor, fora desse rateio.</p>
      ${alerta}
      <p class="pcx-dist-sub">${this.esc(avisoRet)} O líquido é o que a empresa paga a cada sócio, já com a parte dele do imposto e da despesa.</p>
      ${corpo ? `<div class="cc-scroll"><table class="cc-table pcx-table pcx-dist-table">
        <thead><tr><th>Empreendedor</th><th>Centro de custo</th><th>Plano / documento</th><th class="is-right">Apurado</th><th class="is-right">Desp. bancárias</th><th class="is-right">PIS/COFINS/IR</th><th class="is-right">Despesas</th><th class="is-right">A pagar</th><th>Observação do título</th></tr></thead>
        <tbody>${corpo}</tbody>
      </table></div>` : ""}
    </section>`;
  },

  /* ---------- Retenção de saldo para o fluxo de caixa do mês seguinte (01/12/2026) ----------
     Ligada na parametrização da parceria (aba Geral). Impostos são a retenção padrão: PIS/COFINS estimados sobre a
     receita do mês e, em mar/jun/set/dez, IRPJ/CSLL do trimestre pelo lucro presumido (alíquotas do cadastro fiscal).
     Além deles, despesas administrativas a pagar no mês seguinte (sem PIS/COFINS/CSLL/IRPJ) ou um valor fixo. */
  retencaoCfg() {
    const PP = window.ParametrizacaoParceiroApp;
    const part = this.activePartnership();
    if (!part || !PP || typeof PP.retencaoSaldoCfg !== "function") return null;
    const cfg = PP.retencaoSaldoCfg(part);
    return cfg.ativo ? cfg : null;
  },

  aliquotasFiscais() {
    const f = window.FiscalApp;
    if (f && typeof f.aliquotas === "function") {
      try { return f.aliquotas(); } catch (e) {}
    }
    return { pis: 0.65, cofins: 3, irpj: 15, adicional: 10, limiteMensal: 20000, csll: 9, vendasIrpj: 8, vendasCsll: 12, financIrpj: 100, financCsll: 100, financNoPis: false };
  },

  /** Receita do mês pelas linhas de receita da prestação: vendas (já com as redutoras) e aplicações financeiras. */
  baseReceita(conf) {
    const out = { vendas: 0, financeiras: 0, distratos: 0 };
    ((conf && conf.receitas) || []).forEach((r) => {
      (r.contas || []).forEach((c) => {
        const v = Number(c.valor) || 0;
        if (!v) return;
        const redutora = String(c.codigo || "").replace(/\D/g, "").charAt(0) === "2";
        const nome = String(c.nome || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
        const fin = /APLICAC|RENDIMENT|RECEITA FINANCEIRA|RECEITAS FINANCEIRAS|JUROS SOBRE APLIC/.test(nome);
        if (fin) out.financeiras += redutora ? -v : v;
        else out.vendas += redutora ? -v : v;
      });
    });
    // Distratos ficam nas despesas da prestação, mas continuam reduzindo a receita de vendas (base dos impostos).
    ((conf && conf.despesas) || []).forEach((r) => {
      (r.contas || []).forEach((c) => {
        if (!/distrat/i.test(String(c.nome || "") + " " + String(c.codigo || ""))) return;
        out.vendas -= Number(c.valor) || 0;
        out.distratos += Number(c.valor) || 0;
      });
    });
    return out;
  },

  /** Conferência montada com outros movimentos (meses anteriores do trimestre), sem mexer na tela atual. */
  conferenciaDe(movs) {
    const guardado = this.movements;
    try {
      this.movements = movs || [];
      return this.montarConferencia();
    } finally {
      this.movements = guardado;
    }
  },

  retencaoMarcadasKey() {
    return "crm_pc_retencao_marcadas_" + String(this.partnershipId || "");
  },

  retencaoMarcadas() {
    if (this._retMarc && this._retMarc.k === this.retencaoMarcadasKey()) return this._retMarc.v;
    let v = {};
    try { v = JSON.parse(localStorage.getItem(this.retencaoMarcadasKey()) || "{}") || {}; } catch (e) { v = {}; }
    this._retMarc = { k: this.retencaoMarcadasKey(), v };
    return v;
  },

  retencaoMarcada(id) {
    const v = this.retencaoMarcadas();
    return v[id] !== false;
  },

  marcarRetencao(id, on) {
    const v = Object.assign({}, this.retencaoMarcadas(), { [id]: !!on });
    this._retMarc = { k: this.retencaoMarcadasKey(), v };
    try { localStorage.setItem(this.retencaoMarcadasKey(), JSON.stringify(v)); } catch (e) {}
    this.render();
  },

  async carregarRetencaoSaldo(gen) {
    const cfg = this.retencaoCfg();
    if (!cfg) { this.retencaoSaldo = null; return; }
    const ali = this.aliquotasFiscais();
    const pad = (n) => String(n).padStart(2, "0");
    const y = Number(this.year);
    const m = Number(this.month);
    const pack = { cfg, ali, mes: this.baseReceita(this.conferencias), tri: null, triErro: "", despesas: null, despErro: "" };
    // PIS/COFINS do mês (aplicações só entram se o cadastro fiscal mandar).
    // Mista: o imposto é da SPE (parte dos empreendedores, 100% - terrenista), sobre a receita antes dos distratos,
    // como no modelo antigo (Araçari: 3,65% de 56% da receita).
    const PPm = window.ParametrizacaoParceiroApp;
    const partM = this.activePartnership();
    const ehMistaRet = !!(PPm && partM && PPm.isMista(partM));
    const fatiaSpe = ehMistaRet ? Math.max(0, 100 - (Number(PPm.pctTerrenista(partM)) || 0)) / 100 : 1;
    if (ehMistaRet) {
      pack.mes = Object.assign({}, pack.mes, {
        vendas: (pack.mes.vendas + pack.mes.distratos) * fatiaSpe,
        financeiras: pack.mes.financeiras * fatiaSpe
      });
    }
    const basePis = pack.mes.vendas + (ali.financNoPis ? pack.mes.financeiras : 0);
    pack.basePis = basePis;
    pack.pis = basePis > 0 ? basePis * (Number(ali.pis) || 0) / 100 : 0;
    pack.cofins = basePis > 0 ? basePis * (Number(ali.cofins) || 0) / 100 : 0;
    // IRPJ/CSLL no mês que fecha o trimestre.
    if (m % 3 === 0) {
      const ini = y + "-" + pad(m - 2) + "-01";
      const fimAnt = this.isoMaisDias(y + "-" + pad(m) + "-01", -1);
      try {
        let ant = [];
        if (window.SiengeApiService && typeof SiengeApiService.getBankMovements === "function") {
          ant = await SiengeApiService.getBankMovements(ini, fimAnt, { selectionType: "M", companyId: this.companyId, costCentersId: this.costCenterIds });
        }
        if (gen != null && gen !== this.dashGen) return;
        const b = this.baseReceita(this.conferenciaDe(ant));
        const v = (ehMistaRet ? (b.vendas + b.distratos) * fatiaSpe : b.vendas) + pack.mes.vendas;
        const f = (ehMistaRet ? b.financeiras * fatiaSpe : b.financeiras) + pack.mes.financeiras;
        const lucroI = v * (Number(ali.vendasIrpj) || 0) / 100 + f * (Number(ali.financIrpj) || 0) / 100;
        const lucroC = v * (Number(ali.vendasCsll) || 0) / 100 + f * (Number(ali.financCsll) || 0) / 100;
        const limite = (Number(ali.limiteMensal) || 0) * 3;
        const ir = lucroI > 0 ? lucroI * (Number(ali.irpj) || 0) / 100 : 0;
        const ad = lucroI > limite ? (lucroI - limite) * (Number(ali.adicional) || 0) / 100 : 0;
        const csll = lucroC > 0 ? lucroC * (Number(ali.csll) || 0) / 100 : 0;
        pack.tri = { vendas: v, financeiras: f, lucroI, lucroC, irpj: ir + ad, adicional: ad, csll, rotulo: pad(m - 2) + " a " + pad(m) + "/" + y };
      } catch (e) {
        pack.triErro = "Não foi possível ler a receita dos meses anteriores do trimestre.";
      }
    }
    // Despesas administrativas do mês seguinte (títulos a pagar), ou valor fixo.
    if (cfg.despesaModo === "titulos") {
      const prox = new Date(y, m, 1);
      const ini = prox.getFullYear() + "-" + pad(prox.getMonth() + 1) + "-01";
      const fim = this.isoMaisDias(new Date(prox.getFullYear(), prox.getMonth() + 1, 1).getFullYear() + "-" + pad(new Date(prox.getFullYear(), prox.getMonth() + 1, 1).getMonth() + 1) + "-01", -1);
      try {
        const bills = await this.outcomeFaixa(ini, fim, this.companyId, 0);
        if (gen != null && gen !== this.dashGen) return;
        const itens = [];
        let total = 0;
        (bills || []).forEach((bill) => {
          if (!bill) return;
          if (this.companyId && String(bill.companyId || "") && String(bill.companyId) !== String(this.companyId)) return;
          if (String(bill.documentIdentificationId || "").toUpperCase() === "DIST") return;
          const saldo = bill.balanceAmount != null ? Number(bill.balanceAmount) : (Number(bill.originalAmount) || 0);
          if (!(saldo > 0.009)) return;
          const cats = Array.isArray(bill.paymentsCategories) ? bill.paymentsCategories : [];
          if (!cats.length) return;
          const rates = cats.map((c) => Number(c && c.financialCategoryRate));
          const soma = rates.reduce((s, n) => s + (Number.isFinite(n) ? n : 0), 0);
          let parte = 0;
          cats.forEach((c, i) => {
            // tipoRetencao devolve "imposto" para PIS/COFINS/CSLL/IRPJ: ficam de fora para não duplicar.
            if (this.tipoRetencao(c && c.financialCategoryId, c && c.financialCategoryName) !== "despesa") return;
            const rate = soma > 0 ? ((Number.isFinite(rates[i]) ? rates[i] : 0) / soma) : (1 / cats.length);
            parte += saldo * rate;
          });
          if (!(parte > 0.009)) return;
          total += parte;
          itens.push({
            credor: String(bill.creditorName || (bill.creditor && bill.creditor.name) || "—"),
            doc: [bill.documentIdentificationId, bill.documentNumber].filter(Boolean).join(" "),
            venc: String(bill.dueDate || (bill.installments && bill.installments[0] && bill.installments[0].dueDate) || "").slice(0, 10),
            valor: parte
          });
        });
        itens.sort((a, b) => b.valor - a.valor);
        pack.despesas = { total, itens, ini, fim };
      } catch (e) {
        pack.despErro = "Não foi possível ler os títulos a pagar do mês seguinte.";
      }
    }
    this.retencaoSaldo = pack;
  },

  /** Itens da retenção com valor e se o operador marcou para apresentar. */
  itensRetencao() {
    const pack = this.retencaoSaldo;
    if (!pack) return [];
    const cfg = pack.cfg;
    const meses = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
    const mesNome = meses[(Number(this.month) || 1) - 1];
    const aliTxt = (n) => String(Number(n) || 0).replace(".", ",") + "%";
    const itens = [{
      id: "impostos", titulo: "PIS e COFINS", grupo: "Impostos",
      valor: (pack.pis || 0) + (pack.cofins || 0),
      memoria: "Receita de " + mesNome + " " + this.fmt(pack.basePis) + " × PIS " + aliTxt(pack.ali.pis) + " (" + this.fmt(pack.pis) + ") + COFINS " + aliTxt(pack.ali.cofins) + " (" + this.fmt(pack.cofins) + ")"
    }];
    if (Number(this.month) % 3 === 0) {
      itens.push(pack.tri ? {
        id: "trimestral", titulo: "IRPJ e CSLL do trimestre", grupo: "Impostos",
        valor: pack.tri.irpj + pack.tri.csll,
        memoria: "Receita de " + pack.tri.rotulo + " " + this.fmt(pack.tri.vendas + pack.tri.financeiras) + " · lucro presumido IRPJ " + this.fmt(pack.tri.lucroI) + " → IRPJ " + this.fmt(pack.tri.irpj) + (pack.tri.adicional > 0.004 ? " (com adicional " + this.fmt(pack.tri.adicional) + ")" : "") + " · CSLL " + this.fmt(pack.tri.csll)
      } : { id: "trimestral", titulo: "IRPJ e CSLL do trimestre", grupo: "Impostos", valor: 0, erro: pack.triErro || "Sem receita no trimestre.", memoria: "" });
    }
    if (cfg.despesaModo === "fixo") {
      itens.push({ id: "fixo", titulo: cfg.descricaoFixo || "Valor fixo", grupo: "Despesas", valor: cfg.valorFixo, memoria: "Reserva de Caixa" });
    } else {
      const d = pack.despesas;
      itens.push({
        id: "despesas", titulo: "Despesas administrativas do mês seguinte", grupo: "Despesas",
        valor: d ? d.total : 0,
        erro: pack.despErro,
        memoria: d ? (d.itens.length + " título(s) a pagar de " + this.dataBr(d.ini) + " a " + this.dataBr(d.fim) + ", sem PIS, COFINS, CSLL e IRPJ") : "",
        titulos: d ? d.itens : []
      });
    }
    return itens.map((it) => Object.assign(it, { marcado: this.retencaoMarcada(it.id) }));
  },

  saldoAtualParceria() {
    const s = this.saldoCc;
    if (!s || !s.contas || !s.contas.length) return null;
    const vals = s.contas.map((c) => c.atual).filter((v) => v != null);
    return vals.length ? vals.reduce((a, b) => a + b, 0) : null;
  },

  retencaoSaldoAbaHtml() {
    const cfg = this.retencaoCfg();
    if (!cfg) return `<p class="pcx-ajuda">A retenção de saldo está desligada para esta parceria. Ligue em Configurações da prestação de contas, aba Geral.</p>`;
    if (!this.retencaoSaldo) return `<p class="pcx-ajuda">Clique em Carregar para calcular a retenção de saldo desta competência.</p>`;
    const itens = this.itensRetencao();
    const total = itens.filter((i) => i.marcado).reduce((s, i) => s + (Number(i.valor) || 0), 0);
    const saldo = this.saldoAtualParceria();
    const linha = (it) => `<tr>
        <td class="is-center"><input type="checkbox" ${it.marcado ? "checked" : ""} onchange="PrestacaoContasApp.marcarRetencao('${it.id}', this.checked)" aria-label="Apresentar ${this.esc(it.titulo)}"></td>
        <td><strong>${this.esc(it.titulo)}</strong><div class="pcx-dist-sub">${this.esc(it.grupo)}${it.erro ? " · " + this.esc(it.erro) : ""}</div></td>
        <td class="pcx-dist-obs" style="white-space:normal;">${this.esc(it.memoria || "—")}</td>
        <td class="is-right pcx-valor" style="${it.marcado ? "" : "color:#94a3b8;text-decoration:line-through;"}">${this.fmt(it.valor)}</td>
      </tr>`;
    const desp = itens.find((i) => i.id === "despesas");
    const titulos = desp && desp.titulos && desp.titulos.length ? `<details style="margin-top:10px;"><summary style="cursor:pointer;font-weight:700;color:#105436;font-size:0.82rem;">Títulos das despesas administrativas (${desp.titulos.length})</summary>
        <div class="cc-scroll" style="margin-top:6px;"><table class="cc-table pcx-table">
          <thead><tr><th>Credor</th><th>Documento</th><th>Vencimento</th><th class="is-right">Valor retido</th></tr></thead>
          <tbody>${desp.titulos.map((t) => `<tr><td title="${this.esc(t.credor)}">${this.esc(t.credor)}</td><td>${this.esc(t.doc || "—")}</td><td>${this.esc(t.venc ? this.dataBr(t.venc) : "—")}</td><td class="is-right">${this.fmt(t.valor)}</td></tr>`).join("")}</tbody>
        </table></div></details>` : "";
    return `<section class="pcx-dist">
      <h3>Retenção de saldo para o fluxo de caixa do mês seguinte</h3>
      <p>Marque as retenções que vão aparecer na prestação. Impostos são a retenção padrão; ${cfg.despesaModo === "fixo" ? "o valor fixo vem da parametrização da parceria" : "as despesas administrativas vêm dos títulos a pagar do mês seguinte, sem os impostos para não duplicar"}.</p>
      <div class="cc-scroll"><table class="cc-table pcx-table">
        <colgroup><col style="width:48px"><col style="width:26%"><col><col style="width:150px"></colgroup>
        <thead><tr><th class="is-center">Apresentar</th><th>Retenção</th><th>Como foi calculada</th><th class="is-right">Valor</th></tr></thead>
        <tbody>${itens.map(linha).join("")}
          <tr style="background:#105436;color:#fff;font-weight:700;"><td></td><td style="color:#fff;">Total retido</td><td></td><td class="is-right" style="color:#fff;">${this.fmt(total)}</td></tr>
        </tbody>
      </table></div>
      ${saldo != null ? `<div class="pcx-alert pcx-dist-alerta" style="margin-top:10px;"><div><strong>Saldo da conta da parceria ${this.fmt(saldo)}</strong> − retenção ${this.fmt(total)} = <strong>${this.fmt(saldo - total)}</strong> disponível para distribuição.</div></div>` : `<p class="pcx-dist-sub" style="margin-top:8px;">O saldo da conta da parceria aparece aqui quando a conta está cadastrada no centro de custo (aba Saldo).</p>`}
      ${titulos}
    </section>`;
  },

  pdfPaginaRetencao() {
    const itens = this.itensRetencao().filter((i) => i.marcado);
    if (!itens.length) return "";
    const total = itens.reduce((s, i) => s + (Number(i.valor) || 0), 0);
    const saldo = this.saldoAtualParceria();
    const linhas = itens.map((i) => [{ v: i.titulo }, { v: i.memoria || "—" }, { v: this.pdfMoeda(i.valor) }]);
    linhas.push([{ v: "Total retido", bold: true }, { v: "" }, { v: this.pdfMoeda(total), bold: true }]);
    const kpis = [{ rot: "Retenção", val: this.pdfMoeda(total), cor: "#9a3412", nota: "Para o fluxo de caixa do mês seguinte" }];
    if (saldo != null) {
      kpis.unshift({ rot: "Saldo da conta", val: this.pdfMoeda(saldo), cor: "#105436", nota: "Conta da parceria" });
      kpis.push({ rot: "Disponível", val: this.pdfMoeda(saldo - total), cor: "#0f766e", nota: "Saldo menos a retenção" });
    }
    return this.pdfTitulo("Retenção de saldo") + this.pdfKpis(kpis) + this.pdfTabela(["Retenção", "Como foi calculada", "Valor"], linhas);
  },

  numeroConta(v) {
    return String(v || "").replace(/\D/g, "");
  },

  lerNumero(v) {
    if (v == null || v === "") return null;
    const raw = Number(v);
    if (Number.isFinite(raw)) return raw;
    const n = Number(String(v).replace(/\./g, "").replace(",", "."));
    return Number.isFinite(n) ? n : null;
  },

  valorPosicao(row) {
    if (!row) return null;
    const list = [row.amount, row.balance, row.balanceAmount, row.currentBalance, row.lastBalance, row.lastBalanceAmount, row.availableAmount, row.availableBalance, row.value];
    for (let i = 0; i < list.length; i++) {
      const n = this.lerNumero(list[i]);
      if (n != null) return n;
    }
    return null;
  },

  valorCorrente(row) {
    if (!row) return null;
    const list = [row.balance, row.accountBalance, row.currentBalance, row.balanceAmount, row.lastBalance];
    for (let i = 0; i < list.length; i++) {
      const n = this.lerNumero(list[i]);
      if (n != null) return n;
    }
    return null;
  },

  valorExtrato(row) {
    const n = this.lerNumero(row && (row.value != null ? row.value : (row.amount != null ? row.amount : row.bankMovementAmount)));
    const abs = Math.abs(n || 0);
    const tipo = String((row && (row.type || row.operationType || row.bankMovementOperationType || row.nature)) || "").trim().toUpperCase();
    if (/^(S|D|DEBIT|DEBITO|DÉBITO|SAIDA|SAÍDA|OUT|OUTPUT|PAYMENT)$/.test(tipo)) return -abs;
    if (/^(E|C|CREDIT|CREDITO|CRÉDITO|ENTRADA|IN|INPUT|RECEIPT)$/.test(tipo)) return abs;
    return n || 0;
  },

  fmtData(iso) {
    const m = String(iso || "").slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
  },

  datasSaldo() {
    const y = Number(this.year);
    const m = Number(this.month);
    const pad = (n) => String(n).padStart(2, "0");
    // Fechamento escolhido em setembro: o saldo anterior é o último dia de agosto.
    const prev = new Date(y, m - 1, 0);
    const dataAnterior = `${prev.getFullYear()}-${pad(prev.getMonth() + 1)}-${pad(prev.getDate())}`;
    const per = this.periodBounds();
    const agora = new Date();
    const hoje = `${agora.getFullYear()}-${pad(agora.getMonth() + 1)}-${pad(agora.getDate())}`;
    let dataAtual = per.end;
    if (hoje < per.end) dataAtual = hoje < per.start ? dataAnterior : hoje;
    return { dataAnterior, dataAtual, inicioMov: per.start > dataAtual ? "" : per.start, atualEhHoje: dataAtual === hoje };
  },

  contasParceria() {
    const CC = window.CentrosCustoApp;
    if (!CC || typeof CC.customOf !== "function") return [];
    const ids = new Set((this.costCenterIds || []).map(String));
    const todos = (window.CentrosCustoState && CentrosCustoState.costCenters) || [];
    ids.forEach((id) => {
      const cc = todos.find((c) => String(c.id) === id);
      const par = cc && typeof CC.parDoRateio === "function" ? CC.parDoRateio(cc) : null;
      if (par && par.outro) ids.add(String(par.outro.id));
    });
    const porChave = new Map();
    ids.forEach((id) => {
      const conta = (CC.customOf(id) || {}).conta_parceria;
      const numero = String((conta && conta.numero) || "").trim();
      if (!numero) return;
      const cc = todos.find((c) => String(c.id) === String(id));
      const companyId = String((cc && (cc.companyId || cc.idCompany)) || this.companyId || "").trim();
      const chave = (companyId ? companyId + "|" : "") + (this.numeroConta(numero) || numero.toUpperCase());
      const item = porChave.get(chave) || {
        numero,
        nome: String(conta.nome || "").trim(),
        banco: String(conta.banco || "").trim(),
        agencia: String(conta.agencia || "").trim(),
        companyId,
        centros: []
      };
      if (item.centros.indexOf(id) < 0) item.centros.push(id);
      porChave.set(chave, item);
    });
    return [...porChave.values()].sort((a, b) => a.numero.localeCompare(b.numero, "pt-BR", { numeric: true }));
  },

  acharPosicao(rows, numero, limite, companyId) {
    const alvo = this.numeroConta(numero);
    const cru = String(numero || "").trim().toUpperCase();
    const emp = String(companyId || "").trim();
    let melhor = null;
    (rows || []).forEach((row) => {
      const num = String(row.accountNumber || row.number || "").trim();
      if (!num) return;
      if (this.numeroConta(num) !== alvo && num.toUpperCase() !== cru) return;
      const dono = String(row.companyId || row.company || "").trim();
      if (emp && dono && dono !== emp) return;
      const amount = this.valorPosicao(row);
      if (amount == null) return;
      const dt = String(row.balanceDate || row.date || "").slice(0, 10);
      if (dt && limite && dt > limite) return;
      if (!melhor || (dt || "") >= (melhor.dt || "")) melhor = { amount, dt };
    });
    return melhor;
  },

  linhasExtrato(lista, numero, inicio, fim) {
    const alvo = this.numeroConta(numero);
    const out = [];
    const visitar = (row, herdado) => {
      if (!row || typeof row !== "object") return;
      const aninhado = row.movements || row.statements || row.entries || row.bankMovements;
      if (Array.isArray(aninhado) && aninhado.length) {
        const base = row.accountNumber || row.number || herdado || "";
        aninhado.forEach((m) => visitar(Object.assign({}, m, { accountNumber: m.accountNumber || m.number || base }), base));
        return;
      }
      const num = String(row.accountNumber || row.number || herdado || "");
      if (alvo && this.numeroConta(num) && this.numeroConta(num) !== alvo) return;
      const data = String(row.date || row.movementDate || row.bankMovementDate || "").slice(0, 10);
      if (!data || (inicio && data < inicio) || (fim && data > fim)) return;
      out.push({
        data,
        historico: String(row.description || row.historic || row.history || row.bankMovementHistoricName || row.documentIdentificationName || "—").trim() || "—",
        valor: this.valorExtrato(row),
        saldo: this.valorCorrente(row)
      });
    };
    (lista || []).forEach((row) => visitar(row, numero));
    out.sort((a, b) => a.data.localeCompare(b.data) || a.historico.localeCompare(b.historico, "pt-BR"));
    return out;
  },

  async carregarSaldoParceria(gen) {
    const datas = this.datasSaldo();
    const contas = this.contasParceria();
    if (!contas.length || !this.companyId) {
      if (gen === this.dashGen) this.saldoCc = { ...datas, contas: [], erro: "" };
      return;
    }
    if (!window.SiengeApiService || typeof SiengeApiService.getAccountBalances !== "function") {
      if (gen === this.dashGen) this.saldoCc = { ...datas, contas: [], erro: "A consulta de saldo do Sienge não está disponível." };
      return;
    }
    try {
      const empresas = [...new Set(contas.map((c) => String(c.companyId || this.companyId || "")).filter(Boolean))];
      const lerSaldos = (data) => Promise.all(empresas.map((id) => SiengeApiService.getAccountBalances(data, { companyId: id, showLast: true })))
        .then((listas) => listas.reduce((acc, lista) => acc.concat(Array.isArray(lista) ? lista : []), []));
      const [antes, agora] = await Promise.all([
        lerSaldos(datas.dataAnterior),
        lerSaldos(datas.dataAtual)
      ]);
      if (gen !== this.dashGen) return;
      const extratos = await Promise.all(contas.map(async (conta) => {
        if (!datas.inicioMov || typeof SiengeApiService.getAccountStatements !== "function") return [];
        try {
          return await SiengeApiService.getAccountStatements(datas.inicioMov, datas.dataAtual, {
            companyId: conta.companyId || this.companyId,
            accountNumber: conta.numero,
            rethrow: true
          });
        } catch (e) {
          return { erro: (e && e.message) || "Falha ao ler o extrato." };
        }
      }));
      if (gen !== this.dashGen) return;
      const montadas = await Promise.all(contas.map(async (conta, i) => {
        const pack = extratos[i];
        const falhou = pack && !Array.isArray(pack);
        const movimentos = falhou ? [] : this.linhasExtrato(pack, conta.numero, datas.inicioMov, datas.dataAtual);
        const posAnt = this.acharPosicao(antes, conta.numero, datas.dataAnterior, conta.companyId);
        const posAtu = this.acharPosicao(agora, conta.numero, datas.dataAtual, conta.companyId);
        let anterior = posAnt ? posAnt.amount : null;
        if (anterior == null && typeof SiengeApiService.getAccountStatements === "function") {
          try {
            const ate = await SiengeApiService.getAccountStatements(datas.dataAnterior.slice(0, 8) + "01", datas.dataAnterior, {
              companyId: conta.companyId || this.companyId,
              accountNumber: conta.numero,
              rethrow: true
            });
            const ateLinhas = this.linhasExtrato(ate, conta.numero, "", datas.dataAnterior);
            const ultimoAnt = [...ateLinhas].reverse().find((m) => m.saldo != null);
            if (ultimoAnt) anterior = ultimoAnt.saldo;
          } catch (e) {}
        }
        let atual = posAtu ? posAtu.amount : null;
        if (atual == null) {
          const ultimo = [...movimentos].reverse().find((m) => m.saldo != null);
          if (ultimo) atual = ultimo.saldo;
        }
        return {
          numero: conta.numero,
          rotulo: (window.CentrosCustoApp && CentrosCustoApp.contaLabel)
            ? CentrosCustoApp.contaLabel(conta)
            : [conta.banco ? "Banco " + conta.banco : "", conta.agencia ? "Ag. " + conta.agencia : "", "C/C " + conta.numero, conta.nome].filter(Boolean).join(" · "),
          centros: conta.centros.slice().sort((a, b) => Number(a) - Number(b)),
          anterior,
          atual,
          movimentos,
          erroExtrato: falhou ? pack.erro : ""
        };
      }));
      if (gen !== this.dashGen) return;
      this.saldoCc = { ...datas, erro: "", contas: montadas };
    } catch (e) {
      if (gen !== this.dashGen) return;
      console.warn("[Prestação de Contas] Saldo da conta da parceria:", e);
      this.saldoCc = { ...datas, contas: [], erro: (e && e.message) || "Falha ao consultar o saldo da conta da parceria." };
    }
  },

  saldoParceriaHtml() {
    const s = this.saldoCc;
    if (!s) return "";
    if (s.erro) return `<div class="pcx-alert is-warn">${this.esc(s.erro)}</div>`;
    if (!s.contas.length) {
      return `<p class="pcx-ajuda">Nenhum centro selecionado tem conta corrente de parceria. O saldo aparece aqui quando a conta está cadastrada no centro.</p>`;
    }
    const cor = (v) => (v == null ? "" : (v < -0.004 ? "is-neg" : "is-pos"));
    const money = (v) => (v == null ? "—" : this.fmt(v));
    const rotuloAtual = s.atualEhHoje ? "Saldo atual" : "Saldo no fim do mês";
    const dataFechamento = this.fmtData(s.dataAnterior);
    return `<section class="pcx-cc">${s.contas.map((c) => `<article class="pcx-cc-card">
        <header>
          <strong>${this.esc(c.rotulo)}</strong>
          <span>Centros ${this.esc(c.centros.join(", "))}</span>
        </header>
        <div class="pcx-cc-saldos">
          <div><small>Último fechamento · ${this.esc(dataFechamento)}</small><strong class="${cor(c.anterior)}">${money(c.anterior)}</strong></div>
          <div><small>${rotuloAtual} · ${this.esc(this.fmtData(s.dataAtual))}</small><strong class="${cor(c.atual)}">${money(c.atual)}</strong></div>
        </div>
      </article>`).join("")}</section>`;
  },

  conferirHtml(aba) {
    const conf = this.conferencias || { receitas: [], despesas: [], repasses: [] };
    const repasse = aba === "repasse";
    const todas = repasse ? (conf.repasses || []) : (conf.receitas || []).concat(conf.despesas || []);
    const filtro = this.confFiltro;
    const rows = filtro ? todas.filter(r => r.status === filtro) : todas;
    const resultado = rows.reduce((s, r) => {
      const v = Number(r.total) || 0;
      if (r.classe === "despesa") return s - v;
      return s + (r.redutora ? -v : v);
    }, 0);
    const pill = (st, txt) => {
      const n = todas.filter(r => r.status === st).length;
      return `<button type="button" class="pcx-pill is-${st}${filtro === st ? " is-on" : ""}" onclick="PrestacaoContasApp.setConfFiltro('${st}')" ${n || filtro === st ? "" : "disabled"}>${n} ${txt}</button>`;
    };
    const vazio = this.loading ? "Carregando movimentos de caixa..."
      : (!this.movements.length ? "Clique em Carregar para consultar o Sienge."
        : (filtro ? "Nenhum lançamento nesta situação."
          : (repasse ? "Nenhum repasse pago nesta competência." : "Nenhum lançamento nos centros selecionados.")));
    const corpo = rows.length ? this.obrasHtml(rows, repasse) : `<tr><td colspan="8" class="pcx-vazio">${vazio}</td></tr>`;
    const corTotal = resultado < -0.004 ? "#b91c1c" : "#15803d";
    const dist = repasse ? "" : this.distribuicaoMistaHtml();
    return `
      ${dist}
      <div class="pcx-resumo">
        <div class="pcx-pills">
          ${pill("fora", "fora do padrão")}
          ${pill("sem", "sem % no centro")}
          ${pill("ok", "conferidos")}
        </div>
        <div class="pcx-total">${rows.length} lançamento(s) · <strong style="color:${corTotal};">${this.fmt(resultado)}</strong></div>
      </div>
      ${repasse ? `<p class="pcx-ajuda">Pago neste mês, mas é a distribuição do mês anterior. Não entra nas despesas da obra.</p>` : ""}
      <div class="cc-scroll pcx-scroll" id="pc-conf-scroll">
        <table class="cc-table pcx-table">
          <colgroup>
            <col style="width:84px"><col style="width:118px"><col><col style="width:150px">
            <col style="width:16%"><col style="width:16%"><col style="width:112px"><col style="width:150px">
          </colgroup>
          <thead>
            <tr>
              <th>Data</th>
              <th>Título / parcela</th>
              <th>Histórico</th>
              <th>Conta corrente</th>
              <th>Lançado nos centros</th>
              <th>Padrão do centro</th>
              <th class="is-right">Valor</th>
              <th>Situação</th>
            </tr>
          </thead>
          <tbody>${corpo}</tbody>
        </table>
      </div>`;
  },

  somaLado(rows, despesa) {
    return (rows || []).reduce((s, r) => {
      const v = Number(r.total) || 0;
      if (despesa) return s + v;
      return s + (r.redutora ? -v : v);
    }, 0);
  },

  obrasHtml(rows, repasse) {
    const map = {};
    (rows || []).forEach((r) => {
      const id = r.grupo || r.obra || "—";
      const g = map[id] || (map[id] = { id, receitas: [], despesas: [], repasses: [] });
      if (r.classe === "despesa") g.despesas.push(r);
      else if (r.classe === "repasse") g.repasses.push(r);
      else g.receitas.push(r);
    });
    return Object.keys(map).sort((a, b) => Number(a) - Number(b)).map((id) => {
      const g = map[id];
      const lista = repasse ? g.repasses : g.receitas.concat(g.despesas);
      const fora = lista.filter((r) => r.status === "fora").length;
      const rec = this.somaLado(g.receitas, false);
      const desp = this.somaLado(g.despesas, true);
      const resultado = repasse ? this.somaLado(g.repasses, true) : rec - desp;
      const cor = resultado < -0.004 ? "#b91c1c" : "#15803d";
      const oid = "obra|" + id;
      const aberto = this.gruposAbertos.has(oid);
      let html = `<tr class="pcx-grupo" onclick="PrestacaoContasApp.toggleGrupo('${this.esc(oid)}')">
        <td colspan="6">
          <span class="pcx-grupo-nome">
            <i data-lucide="${aberto ? "chevron-down" : "chevron-right"}" class="pcx-chev"></i>
            <strong>${this.esc(this.rotuloObra(id))}</strong>
            <span class="pcx-mute">${lista.length} lançamento(s)</span>
          </span>
        </td>
        <td class="is-right pcx-valor" style="color:${cor};">${this.fmt(resultado)}</td>
        <td>${this.seloGrupo(fora, lista.length)}</td>
      </tr>`;
      if (!aberto) return html;
      if (repasse) {
        html += this.arvoreHtml(g.repasses, "#b91c1c", oid);
        return html;
      }
      html += this.faixaObra(oid + "|rec", "Receitas", rec, g.receitas, "#15803d", false);
      html += this.faixaObra(oid + "|desp", "Despesas", desp, g.despesas, "#b91c1c", true);
      html += `<tr class="pcx-grupo is-conta">
        <td colspan="6"><span class="pcx-grupo-nome" style="padding-left:16px"><strong>Resultado financeiro</strong></span></td>
        <td class="is-right pcx-valor" style="color:${cor};">${this.fmt(resultado)}</td>
        <td>${this.seloGrupo(fora, lista.length)}</td>
      </tr>`;
      return html;
    }).join("");
  },

  faixaObra(id, nome, valor, rows, cor, despesa) {
    const aberto = this.gruposAbertos.has(id);
    const fora = (rows || []).filter((r) => r.status === "fora").length;
    let html = `<tr class="pcx-grupo is-conta" onclick="PrestacaoContasApp.toggleGrupo('${this.esc(id)}')">
      <td colspan="6">
        <span class="pcx-grupo-nome" style="padding-left:16px">
          <i data-lucide="${aberto ? "chevron-down" : "chevron-right"}" class="pcx-chev"></i>
          <strong>${nome}</strong>
          <span class="pcx-mute">${(rows || []).length} lançamento(s)</span>
        </span>
      </td>
      <td class="is-right pcx-valor" style="color:${cor};">${this.fmt(despesa ? valor : valor)}</td>
      <td>${this.seloGrupo(fora, (rows || []).length)}</td>
    </tr>`;
    if (aberto && (rows || []).length) html += this.arvoreHtml(rows, cor, id);
    return html;
  },

  arvoreHtml(rows, cor, prefix) {
    const arvore = this.arvorePlano(rows);
    const contas = [];
    const visita = (node) => {
      Object.values(node.contas || {}).forEach((b) => contas.push(b));
      (arvore.nos || []).filter((c) => c.parentId === node.id).forEach(visita);
    };
    (arvore.raizes || []).forEach(visita);
    contas.sort((a, b) => String(a.codigo).localeCompare(String(b.codigo), "pt-BR", { numeric: true }));
    return contas.map((b) => {
      const cid = (prefix ? prefix + ">" : "") + "conta|" + b.codigo;
      const aberto = this.gruposAbertos.has(cid);
      let html = `<tr class="pcx-grupo is-conta" onclick="PrestacaoContasApp.toggleGrupo('${this.esc(cid)}')">
        <td colspan="6">
          <span class="pcx-grupo-nome" style="padding-left:32px">
            <i data-lucide="${aberto ? "chevron-down" : "chevron-right"}" class="pcx-chev"></i>
            <span class="pcx-cod">${this.esc(b.codigo)}</span>
            <strong>${this.esc(b.nome || "Conta")}</strong>
            <span class="pcx-mute">${b.rows.length}</span>
          </span>
        </td>
        <td class="is-right pcx-valor" style="color:${cor};">${this.fmt(b.amount)}</td>
        <td>${this.seloGrupo(b.fora, b.rows.length)}</td>
      </tr>`;
      if (aberto) b.rows.forEach((r) => { html += this.confLinhaHtml(r, cor); });
      return html;
    }).join("");
  },

  chaveConta(codigo) {
    const dotted = this.formatAccountCode(codigo);
    const partes = String(dotted || "").split(".").map(p => String(p).replace(/\D/g, "")).filter(Boolean);
    if (!partes.length) return "";
    return partes.map(p => String(Number(p))).join(".");
  },

  codigoDoNo(g) {
    const m = String((g && (g.code || g.name)) || "").match(/^(\d+(?:\.\d+)*)/);
    return m ? m[1] : "";
  },

  mapaContaNo() {
    const accToNode = {};
    const prefixos = [];
    ((this.visao().groups) || []).forEach(g => {
      if (!g || g.type === "formula") return;
      const cod = this.codigoDoNo(g);
      const chave = this.chaveConta(cod);
      if (chave) prefixos.push({ chave, id: g.id });
      (g.accounts || []).forEach(id => {
        const sid = String(id || "").trim();
        if (!sid) return;
        accToNode[sid] = g.id;
        const nk = this.normAccountKey(sid);
        if (nk) accToNode[nk] = g.id;
        const dotted = this.formatAccountCode(sid);
        if (dotted) accToNode[dotted] = g.id;
      });
    });
    prefixos.sort((a, b) => b.chave.length - a.chave.length);
    return { accToNode, prefixos };
  },

  arvorePlano(rows) {
    const groups = ((this.visao().groups) || []).filter(g => g && g.type !== "formula").map(g => ({
      id: g.id,
      parentId: g.parentId || "",
      code: this.codigoDoNo(g),
      name: g.name || "",
      contas: {}
    }));
    const byId = Object.fromEntries(groups.map(g => [g.id, g]));
    const mapa = this.mapaContaNo();
    const achar = (codigo, nome) => {
      const gid = this.noDfc(codigo, nome);
      if (gid && byId[gid]) return gid;
      const raw = String(codigo || "").trim();
      if (!raw || raw === "—") return "";
      const nk = this.normAccountKey(raw);
      const direto = mapa.accToNode[raw] || (nk && mapa.accToNode[nk]) || "";
      if (direto && byId[direto]) return direto;
      const chave = this.chaveConta(raw);
      if (!chave) return "";
      const hit = mapa.prefixos.find(p => chave === p.chave || chave.startsWith(p.chave + "."));
      return hit && byId[hit.id] ? hit.id : "";
    };
    const soltas = { id: "_soltas", parentId: "", code: "", name: "Sem conta no plano", contas: {} };
    (rows || []).forEach(r => {
      const principal = (r.contas || []).filter(c => c && c.codigo && c.codigo !== "—")
        .slice().sort((a, b) => (Number(b.valor) || 0) - (Number(a.valor) || 0))[0];
      const nid = principal ? achar(principal.codigo, principal.nome) : "";
      const node = (nid && byId[nid]) || soltas;
      const cod = principal ? String(principal.codigo) : "—";
      const bucket = node.contas[cod] || (node.contas[cod] = {
        codigo: cod, nome: principal ? (principal.nome || "") : "", rows: [], amount: 0, fora: 0
      });
      if (principal && principal.nome) bucket.nome = principal.nome;
      bucket.rows.push(r);
      const sinal = r.redutora ? -1 : 1;
      bucket.amount += (Number(r.total) || 0) * sinal;
      if (r.status === "fora") bucket.fora += 1;
    });
    const keep = new Set();
    groups.forEach(g => {
      if (!Object.keys(g.contas).length) return;
      keep.add(g.id);
      let cur = g;
      while (cur && cur.parentId && byId[cur.parentId]) {
        keep.add(cur.parentId);
        cur = byId[cur.parentId];
      }
    });
    const nos = groups.filter(g => keep.has(g.id));
    if (Object.keys(soltas.contas).length) nos.push(soltas);
    const roll = (node) => {
      const kids = nos.filter(c => c.parentId === node.id);
      let amount = 0, n = 0, fora = 0;
      Object.values(node.contas).forEach(b => {
        amount += b.amount;
        n += b.rows.length;
        fora += b.fora;
      });
      kids.forEach(ch => {
        const t = roll(ch);
        amount += t.amount;
        n += t.n;
        fora += t.fora;
      });
      node.amount = amount;
      node.n = n;
      node.fora = fora;
      return { amount, n, fora };
    };
    const ordem = (a, b) => String(a.code || a.codigo || "").localeCompare(String(b.code || b.codigo || ""), "pt-BR", { numeric: true });
    const raizes = nos.filter(g => !g.parentId || !nos.some(x => x.id === g.parentId)).sort(ordem);
    raizes.forEach(roll);
    return { nos, raizes };
  },

  grupoHtml(node, nos, level, cor, prefix) {
    const gid = (prefix ? prefix + ">" : "") + node.id;
    const aberto = this.gruposAbertos.has(gid);
    const kids = nos.filter(c => c.parentId === node.id)
      .sort((a, b) => String(a.code).localeCompare(String(b.code), "pt-BR", { numeric: true }));
    const contas = Object.values(node.contas)
      .sort((a, b) => String(a.codigo).localeCompare(String(b.codigo), "pt-BR", { numeric: true }));
    const pad = 16 + level * 16;
    let html = `<tr class="pcx-grupo" onclick="PrestacaoContasApp.toggleGrupo('${this.esc(gid)}')">
      <td colspan="6">
        <span class="pcx-grupo-nome" style="padding-left:${pad}px">
          <i data-lucide="${aberto ? "chevron-down" : "chevron-right"}" class="pcx-chev"></i>
          <strong>${this.esc(node.name)}</strong>
          <span class="pcx-mute">${node.n} lançamento(s)</span>
        </span>
      </td>
      <td class="is-right pcx-valor" style="color:${cor};">${this.fmt(node.amount)}</td>
      <td>${this.seloGrupo(node.fora, node.n)}</td>
    </tr>`;
    if (!aberto) return html;
    kids.forEach(ch => { html += this.grupoHtml(ch, nos, level + 1, cor, prefix); });
    contas.forEach(b => {
      const cid = gid + "|" + b.codigo;
      const a2 = this.gruposAbertos.has(cid);
      html += `<tr class="pcx-grupo is-conta" onclick="PrestacaoContasApp.toggleGrupo('${this.esc(cid)}')">
        <td colspan="6">
          <span class="pcx-grupo-nome" style="padding-left:${pad + 16}px">
            <i data-lucide="${a2 ? "chevron-down" : "chevron-right"}" class="pcx-chev"></i>
            <span class="pcx-cod">${this.esc(b.codigo)}</span>
            <strong>${this.esc(b.nome || "Conta")}</strong>
            <span class="pcx-mute">${b.rows.length}</span>
          </span>
        </td>
        <td class="is-right pcx-valor" style="color:${cor};">${this.fmt(b.amount)}</td>
        <td>${this.seloGrupo(b.fora, b.rows.length)}</td>
      </tr>`;
      if (a2) b.rows.forEach(r => { html += this.confLinhaHtml(r, cor); });
    });
    return html;
  },

  confLinhaHtml(r, cor) {
    const aberta = this.confAberta === r.key;
    const tit = r.titulo ? `${r.titulo}${r.parcela ? " / " + r.parcela : ""}` : "—";
    const semRateio = r.status === "na";
    const lancado = semRateio ? "—" : this.textoCentros(r.linhas, "atual");
    const padrao = semRateio ? "—" : this.textoCentros(r.linhas, "esperado");
    const contaTxt = [r.contaBanco, r.contaNome].filter(Boolean).join(" · ") || "—";
    const valor = (Number(r.total) || 0) * (r.redutora ? -1 : 1);
    let html = `<tr class="pcx-row is-${r.status}${aberta ? " is-open" : ""}" onclick="PrestacaoContasApp.toggleConf('${this.esc(r.key)}')">
      <td>${this.dataBr(r.data)}</td>
      <td class="pcx-tit"><i data-lucide="${aberta ? "chevron-down" : "chevron-right"}" class="pcx-chev"></i>${this.esc(tit)}</td>
      <td class="cc-nome">${this.esc(r.historico)}${r.pessoa ? `<div class="pcx-pessoa">${this.esc(r.pessoa)}</div>` : ""}</td>
      <td>${this.esc(contaTxt)}</td>
      <td title="${this.esc(lancado)}">${lancado}</td>
      <td title="${this.esc(padrao)}">${padrao}</td>
      <td class="is-right pcx-valor" style="color:${cor};">${this.fmt(valor)}</td>
      <td>${this.seloRateio(r.status, r.motivo, !!r.distratoNota)}</td>
    </tr>`;
    if (aberta) html += `<tr class="pcx-det-row"><td colspan="8">${this.confDetalheHtml(r)}</td></tr>`;
    return html;
  },

  confDetalheHtml(r) {
    const info = [
      ["Data", this.dataBr(r.data)],
      ["Título", r.titulo || "—"],
      ["Parcela", r.parcela || "—"],
      ["Documento", r.documento || "—"],
      ["Cliente / credor", r.pessoa || "—"],
      ["Conta bancária", r.contaBanco || "—"]
    ];
    const aviso = r.distratoNota
      ? r.distratoNota
      : (r.status === "na"
      ? (r.guia
        ? "Nenhuma nota de origem desta guia tem plano financeiro que entra no rateio da parceria, por isso o imposto não vai para o parceiro."
        : "Este lançamento não entra no rateio da parceria: nenhuma conta dele está amarrada nas Configurações. Não há nada a conferir.")
      : (r.foraTotal > 0.004
        ? (r.guia
          ? `${this.fmt(r.foraTotal)} do imposto vêm de notas cujo plano financeiro não entra no rateio e ficaram fora.`
          : `${this.fmt(r.foraTotal)} em contas que não entram no rateio ficaram fora da conferência.`)
        : ""));
    const g = r.guia;
    const configHtml = (c) => c.amarrada
      ? '<span class="pcx-selo is-ok">Entra no rateio</span>'
      : `<span class="pcx-selo is-na">${this.esc(c.motivo || "Fora da configuração")}</span>`;
    let guiaHtml = "";
    if (g) {
      const pago = Number(g.pagoAlvo) || 0;
      const soma = Number(g.somaOrigens) || 0;
      const dif = soma - pago;
      const temDif = Math.abs(dif) > 0.05;
      const lista = (r.contas || []).filter(c => c.origem)
        .sort((a, b) => String(a.origem.billId).localeCompare(String(b.origem.billId), "pt-BR", { numeric: true }));
      const nTitulos = new Set(lista.map(c => String(c.origem.billId))).size;
      const totalGuia = lista.reduce((s, c) => s + c.valor, 0);
      const origens = lista.map(c => `<tr>
        <td class="pcx-orig-tit">${this.esc(c.origem.billId || "—")}</td>
        <td class="pcx-orig-doc">${this.esc(c.origem.doc || "—")}</td>
        <td class="pcx-nowrap">${c.origem.emissao ? this.dataBr(c.origem.emissao) : "—"}</td>
        <td>${this.esc(c.origem.credor)}</td>
        <td class="is-center">${this.esc(c.origem.imposto)}</td>
        <td><span class="pcx-cod">${this.esc(c.codigo)}</span> ${this.esc(c.nome)}</td>
        <td class="is-center">${this.esc(c.cc)}</td>
        <td class="is-right">${this.fmt(c.valor)}</td>
        <td>${configHtml(c)}</td>
      </tr>`).join("");
      guiaHtml = `
        <div class="pcx-det-sec">
          <div class="pcx-det-head">
            <div class="pcx-det-tit">Origem do imposto</div>
            <span class="pcx-det-sub">Guia unificada <strong>${this.esc(g.doc)}</strong>. O imposto foi distribuído pelas notas fiscais de origem e vai para o parceiro só o das notas cujo plano financeiro entra no rateio.</span>
          </div>
          <div class="pcx-guia-resumo">
            <div><span>Títulos de origem</span><strong>${nTitulos}</strong></div>
            <div><span>Imposto das notas nestes centros</span><strong>${this.fmt(soma)}</strong></div>
            <div><span>Pago pela guia nestes centros</span><strong>${this.fmt(pago)}</strong></div>
            <div class="${temDif ? "is-warn" : "is-ok"}"><span>Diferença</span><strong>${temDif ? this.fmt(Math.abs(dif)) : "Fechou"}</strong></div>
          </div>
          ${temDif ? `<div class="pcx-det-aviso is-warn">A diferença de ${this.fmt(Math.abs(dif))} foi distribuída na mesma proporção das notas. A guia pode ter sido ajustada à mão no Sienge.</div>` : ""}
          <table class="pcx-mini">
            <thead><tr><th>Título</th><th>Nota</th><th>Emissão</th><th>Credor</th><th class="is-center">Imposto</th><th>Plano financeiro da nota</th><th class="is-center">C.C.</th><th class="is-right">Valor nesta guia</th><th>Configuração</th></tr></thead>
            <tbody>${origens || '<tr><td colspan="9" class="pcx-mute">Nenhuma nota de origem encontrada</td></tr>'}</tbody>
            ${lista.length > 1 ? `<tfoot><tr><td colspan="7">Total</td><td class="is-right">${this.fmt(totalGuia)}</td><td></td></tr></tfoot>` : ""}
          </table>
        </div>`;
    }
    const contasLista = (r.contas || []).filter(c => !c.origem);
    const contas = contasLista.map(c => `<tr>
      <td class="pcx-cod">${this.esc(c.codigo)}</td>
      <td>${this.esc(c.nome)}</td>
      <td>${this.esc(c.cc)}${c.ccNome ? ` · ${this.esc(c.ccNome)}` : ""}</td>
      <td class="is-right">${this.fmt(c.valor)}</td>
      <td>${configHtml(c)}</td>
    </tr>`).join("");
    const linhas = r.linhas || [];
    const centros = linhas.map(l => {
      const dif = l.esperado == null ? null : l.atual - l.esperado;
      const ruim = dif != null && Math.abs(dif) >= 0.06;
      return `<tr>
        <td>${this.esc(l.id)}${l.nome ? ` · ${this.esc(l.nome)}` : ""}</td>
        <td class="is-right">${this.fmt(l.valor)}</td>
        <td class="is-right">${this.fmtPct(l.atual)}</td>
        <td class="is-right">${l.esperado == null ? "—" : this.fmtPct(l.esperado)}</td>
        <td class="is-right${ruim ? " pcx-dif" : " pcx-dif-ok"}">${dif == null ? "—" : (dif > 0 ? "+" : "") + this.fmtPct(dif)}</td>
      </tr>`;
    }).join("");
    const somaCentros = linhas.reduce((s, l) => s + (Number(l.valor) || 0), 0);
    const temPadrao = linhas.some(l => l.esperado != null);
    const blocoContas = g && !contas ? "" : `<div>
          <div class="pcx-det-tit">Plano financeiro</div>
          <table class="pcx-mini">
            <thead><tr><th>Código</th><th>Conta</th><th>Centro de custo</th><th class="is-right">Valor</th><th>Configuração</th></tr></thead>
            <tbody>${contas || '<tr><td colspan="5" class="pcx-mute">Sem contas</td></tr>'}</tbody>
          </table>
        </div>`;
    const blocoCentros = centros ? `<div>
          <div class="pcx-det-tit">Rateio nos centros</div>
          <table class="pcx-mini">
            <thead><tr><th>Centro</th><th class="is-right">Valor</th><th class="is-right">Lançado</th><th class="is-right">Padrão</th><th class="is-right">Diferença</th></tr></thead>
            <tbody>${centros}</tbody>
            ${linhas.length > 1 ? `<tfoot><tr><td>Total</td><td class="is-right">${this.fmt(somaCentros)}</td><td class="is-right">${this.fmtPct(100)}</td><td class="is-right">${temPadrao ? this.fmtPct(linhas.reduce((s, l) => s + (Number(l.esperado) || 0), 0)) : "—"}</td><td></td></tr></tfoot>` : ""}
          </table>
        </div>` : "";
    return `<div class="pcx-det">
      <div class="pcx-det-info">
        ${info.map(([k, v]) => `<div><span>${k}</span><strong>${this.esc(v)}</strong></div>`).join("")}
      </div>
      ${aviso ? `<div class="pcx-det-aviso${r.status === "na" ? " is-na" : ""}">${aviso}</div>` : ""}
      ${guiaHtml}
      ${blocoContas || blocoCentros ? `<div class="pcx-det-grid pcx-det-sec${blocoContas && blocoCentros ? "" : " is-uma"}">${blocoContas}${blocoCentros}</div>` : ""}
    </div>`;
  },

  chaveDash() {
    const pad = (n) => String(n).padStart(2, "0");
    return [this.companyIds.join(","), this.costCenterIds.join(","), this.year + "-" + pad(this.month)].join("|");
  },

  periodoMes() {
    const y = this.year;
    const m = this.month;
    const pad = (n) => String(n).padStart(2, "0");
    const last = new Date(y, m, 0).getDate();
    return { start: y + "-" + pad(m) + "-01", end: y + "-" + pad(m) + "-" + pad(last) };
  },

  thDash(rot, key, right) {
    return `<th class="${right ? "is-right" : ""}" onclick="PrestacaoContasApp.ordenarDash('${key}')" style="cursor:pointer;user-select:none;">${rot} <i data-lucide="chevrons-up-down" style="width:11px;vertical-align:middle;"></i></th>`;
  },

  ordenarLista(lista, prefix, pick) {
    const key = this.dashSort.key;
    if (!key || key.indexOf(prefix + ".") !== 0 || !pick[key]) return lista;
    const dir = this.dashSort.dir || 1;
    const fn = pick[key];
    return lista.slice().sort((a, b) => {
      const va = fn(a);
      const vb = fn(b);
      if (typeof va === "number" && typeof vb === "number") return (va - vb) * dir;
      return String(va == null ? "" : va).localeCompare(String(vb == null ? "" : vb), "pt-BR", { numeric: true }) * dir;
    });
  },

  kpisHtml(itens) {
    return `<div class="pcx-kpis">${itens.map((k) => `<div class="pcx-kpi${k.cls ? " " + k.cls : ""}"><span>${k.rot}</span><strong class="${k.cls || ""}">${k.val}</strong><small>${k.nota || ""}</small></div>`).join("")}</div>`;
  },

  blocoHtml(titulo, nota, corpo) {
    return `<section class="pcx-bloco"><div class="pcx-bloco-tit">${titulo}${nota ? `<span>${nota}</span>` : ""}</div>${corpo}</section>`;
  },

  painelHtml(aba) {
    if (!this.costCenterIds.length) {
      return `<div class="pcx-alert is-warn">Selecione ao menos um centro de custo.</div>`;
    }
    const d = this.dash;
    const chave = this.chaveDash();
    const campo = aba === "inad" ? "carteira" : aba;
    const pronto = d && d.chave === chave && d[campo] && d.loading !== aba;
    if (!pronto) {
      if (d && d.chave === chave && d.erro && !d.loading) {
        return `<div class="pcx-alert is-error">${this.esc(d.erro)}</div>`;
      }
      const msg = (d && d.chave === chave && d.msg) || "Consultando o Sienge…";
      return `<div class="pcx-alert is-info"><span class="pcx-spin"></span><span id="pc-dash-msg">${this.esc(msg)}</span></div>`;
    }
    if (aba === "vendas") return this.vendasHtml(d.vendas);
    if (aba === "estoque") return this.estoqueHtml(d.estoque);
    if (aba === "carteira") return this.carteiraHtml(d.carteira);
    return this.inadHtml(d.carteira);
  },

  async paginarSienge(base) {
    const fn = window.siengeFetchWithRetry;
    if (typeof fn !== "function") throw new Error("Consulta ao Sienge indisponível.");
    let out = [];
    let offset = 0;
    for (let g = 0; g < 40; g++) {
      const sep = base.indexOf("?") >= 0 ? "&" : "?";
      const res = await fn(base + sep + "limit=200&offset=" + offset);
      const rs = (res && res.results) || [];
      out = out.concat(rs);
      if (rs.length < 200) break;
      offset += 200;
    }
    return out;
  },

  avisoDash(txt) {
    this.dash.msg = txt;
    const el = document.getElementById("pc-dash-msg");
    if (el) el.textContent = txt;
  },

  async carregarPainel(qual) {
    if (!this.costCenterIds.length) return;
    const chave = this.chaveDash();
    const pronto = this.dash && this.dash.chave === chave && !this.dash.loading;
    if (pronto && qual === "vendas" && this.dash.vendas) return;
    if (pronto && qual === "estoque" && this.dash.estoque) return;
    if (pronto && (qual === "carteira" || qual === "inad") && this.dash.carteira) return;
    const gen = ++this.dashGen;
    const anterior = this.dash && this.dash.chave === chave ? this.dash : { chave };
    this.dash = Object.assign({}, anterior, { chave, loading: qual, erro: "", msg: "Consultando o Sienge…" });
    this.render();
    try {
      if (qual === "vendas") await this.buscarVendasPainel(gen);
      else if (qual === "estoque") await this.buscarEstoquePainel(gen);
      else await this.buscarCarteiraPainel(gen);
    } catch (e) {
      if (gen !== this.dashGen) return;
      this.dash.loading = "";
      this.dash.erro = (e && e.message) || "Falha ao consultar o Sienge.";
      this.render();
    }
  },

  async buscarVendasPainel(gen) {
    const p = this.periodoMes();
    const slim = (c) => {
      const units = c.salesContractUnits || c.units || [];
      const cust = (c.salesContractCustomers || [])[0] || {};
      const base = (window.MarketingBudgetApp && typeof MarketingBudgetApp.slimVenda === "function")
        ? MarketingBudgetApp.slimVenda(c)
        : {
          id: String(c.id),
          numero: c.number || c.contractNumber || String(c.id),
          data: String(c.issueDate || "").slice(0, 10),
          dataCancel: String(c.cancellationDate || "").slice(0, 10),
          unidadeNomes: units.map((u) => u.name).filter(Boolean).join(", "),
          cliente: cust.name || "",
          valor: Number(c.totalSellingValue || c.value || 0) || 0,
          situacao: String(c.situation) === "3" ? "Cancelado" : (String(c.situation) === "4" ? "Quitado" : "Emitido")
        };
      base.parcelas = this.planoParcelas(c);
      base.motivo = this.motivoCancel(c);
      return base;
    };
    const vendas = [];
    const distratos = [];
    const vistos = new Set();
    const dVistos = new Set();
    for (const cc of this.costCenterIds) {
      if (gen !== this.dashGen) return;
      this.avisoDash("Lendo vendas de " + cc + "…");
      const q = "enterpriseId=" + encodeURIComponent(cc);
      const [emitidos, cancelados, quitados, dist] = await Promise.all([
        this.paginarSienge("/sales-contracts?" + q + "&situation=2&initialIssueDate=" + p.start + "&finalIssueDate=" + p.end),
        this.paginarSienge("/sales-contracts?" + q + "&situation=3&initialIssueDate=" + p.start + "&finalIssueDate=" + p.end),
        this.paginarSienge("/sales-contracts?" + q + "&situation=4&initialIssueDate=" + p.start + "&finalIssueDate=" + p.end),
        this.paginarSienge("/sales-contracts?" + q + "&situation=3&initialCancelDate=" + p.start + "&finalCancelDate=" + p.end)
      ]);
      emitidos.concat(cancelados, quitados).forEach((c) => {
        const id = String(c && c.id != null ? c.id : "");
        if (!id || vistos.has(id)) return;
        if (c.enterpriseId && String(c.enterpriseId) !== String(cc)) return;
        vistos.add(id);
        vendas.push(Object.assign(slim(c), { cc }));
      });
      dist.forEach((c) => {
        const id = String(c && c.id != null ? c.id : "");
        if (!id || dVistos.has(id)) return;
        if (c.enterpriseId && String(c.enterpriseId) !== String(cc)) return;
        dVistos.add(id);
        distratos.push(Object.assign(slim(c), { cc }));
      });
    }
    if (gen !== this.dashGen) return;
    this.dash.vendas = { vendas, distratos, periodo: p };
    this.dash.loading = "";
    if (!this.loading) this.render();
  },

  vendasHtml(pack) {
    const vendas = (pack && pack.vendas) || [];
    const distratos = (pack && pack.distratos) || [];
    const vgv = vendas.reduce((s, v) => s + (Number(v.valor) || 0), 0);
    const vgvD = distratos.reduce((s, v) => s + (Number(v.valor) || 0), 0);
    const liq = vgv - vgvD;
    const ticket = vendas.length ? vgv / vendas.length : 0;
    const planos = vendas.map((v) => Number(v.parcelas) || 0).filter((n) => n > 0);
    const planoMedio = planos.length ? planos.reduce((s, n) => s + n, 0) / planos.length : 0;
    const motivos = this.motivosDistrato(distratos);
    const p = (pack && pack.periodo) || this.periodoMes();
    const pick = {
      "venda.numero": (x) => x.numero,
      "venda.data": (x) => x.data || "",
      "venda.cliente": (x) => x.cliente || "",
      "venda.unidade": (x) => x.unidadeNomes || "",
      "venda.cc": (x) => x.cc || "",
      "venda.valor": (x) => Number(x.valor) || 0,
      "venda.sit": (x) => x.situacao || ""
    };
    const lista = this.ordenarLista(vendas, "venda", pick);
    const dist = this.ordenarLista(distratos, "dist", {
      "dist.numero": (x) => x.numero,
      "dist.data": (x) => x.dataCancel || x.data || "",
      "dist.cliente": (x) => x.cliente || "",
      "dist.unidade": (x) => x.unidadeNomes || "",
      "dist.cc": (x) => x.cc || "",
      "dist.valor": (x) => Number(x.valor) || 0
    });
    const linha = (v, cancel) => `<tr>
      <td>${this.esc(v.numero)}</td>
      <td>${this.dataBr(cancel ? (v.dataCancel || v.data) : v.data)}</td>
      <td>${this.esc(v.cliente || "—")}</td>
      <td>${this.esc(v.unidadeNomes || "—")}</td>
      <td>${this.esc(v.cc || "—")}</td>
      <td class="is-right pcx-valor">${this.fmt(v.valor)}</td>
      ${cancel ? `<td>${this.esc(v.motivo || "Não informado")}</td>` : `<td>${this.esc(v.situacao || "—")}</td><td class="is-right">${v.parcelas ? String(v.parcelas) : "—"}</td>`}
    </tr>`;
    const head = (pref, cancel) => this.thDash("Contrato", pref + ".numero") + this.thDash(cancel ? "Cancelamento" : "Emissão", pref + ".data") + this.thDash("Cliente", pref + ".cliente") + this.thDash("Unidade", pref + ".unidade") + this.thDash("Centro", pref + ".cc") + this.thDash("Valor", pref + ".valor", true) + (cancel ? "<th>Motivo</th>" : this.thDash("Situação", pref + ".sit") + "<th class=\"is-right\">Parcelas</th>");
    const motivoTabela = `<div class="cc-scroll pcx-dash-scroll"><table class="cc-table pcx-table"><thead><tr><th>Motivo</th><th class="is-right">Contratos</th><th class="is-right">VGV</th></tr></thead><tbody>${motivos.map((m) => `<tr><td>${this.esc(m.motivo)}</td><td class="is-right">${m.qtd}</td><td class="is-right pcx-valor">${this.fmt(m.vgv)}</td></tr>`).join("") || `<tr><td colspan="3" class="pcx-vazio">Nenhum distrato neste mês.</td></tr>`}</tbody></table></div>`;
    return `
      ${this.kpisHtml([
        { rot: "Vendas", val: String(vendas.length), nota: "Emitidas no mês", cls: "is-in" },
        { rot: "Distratos", val: String(distratos.length), nota: "Cancelados no mês", cls: "is-out" },
        { rot: "Ticket médio", val: this.fmt(ticket), nota: "VGV das vendas dividido pela quantidade" },
        { rot: "Plano médio", val: planoMedio ? planoMedio.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " parcelas" : "—", nota: "Média das parcelas mensais do contrato" },
        { rot: "VGV líquido", val: this.fmt(liq), nota: "Vendas menos distratos", cls: liq < -0.004 ? "is-out" : "is-in" }
      ])}
      <p class="pcx-ajuda">Contratos dos centros selecionados com emissão ou cancelamento entre ${this.dataBr(p.start)} e ${this.dataBr(p.end)}.</p>
      ${this.blocoHtml("Vendas", vendas.length + " contrato(s)", `<div class="cc-scroll pcx-dash-scroll"><table class="cc-table pcx-table"><thead><tr>${head("venda", false)}</tr></thead><tbody>${lista.map((v) => linha(v, false)).join("") || `<tr><td colspan="8" class="pcx-vazio">Nenhuma venda neste mês.</td></tr>`}</tbody></table></div>`)}
      ${this.blocoHtml("Motivos de cancelamento", motivos.length + " motivo(s)", motivoTabela)}
      ${this.blocoHtml("Distratos", distratos.length + " contrato(s)", `<div class="cc-scroll pcx-dash-scroll"><table class="cc-table pcx-table"><thead><tr>${head("dist", true)}</tr></thead><tbody>${dist.map((v) => linha(v, true)).join("") || `<tr><td colspan="7" class="pcx-vazio">Nenhum distrato neste mês.</td></tr>`}</tbody></table></div>`)}
    `;
  },

  async buscarEstoquePainel(gen) {
    const est = window.EstoqueComercialApp;
    const units = [];
    for (const cc of this.costCenterIds) {
      if (gen !== this.dashGen) return;
      this.avisoDash("Lendo estoque de " + cc + "…");
      const nome = this.ccNome(cc);
      const pagina = await this.paginarSienge("/units?enterpriseId=" + encodeURIComponent(cc) + "&additionalData=NONE");
      pagina.forEach((u) => {
        if (u && u.enterpriseId && String(u.enterpriseId) !== String(cc)) return;
        const slim = est && typeof est.slimUnit === "function" ? est.slimUnit(u, nome) : {
          id: u.id,
          name: u.name || "",
          enterpriseId: String(cc),
          commercialStock: String(u.commercialStock || "").toUpperCase(),
          contractNumber: u.contractNumber || u.currentSalesContractNumber || "",
          outstandingBalance: Number(u.outstandingBalance) || 0
        };
        units.push(slim);
      });
    }
    if (gen !== this.dashGen) return;
    this.dash.estoque = units;
    this.dash.loading = "";
    if (!this.loading) this.render();
  },

  estoqueHtml(units) {
    const lista0 = units || [];
    const est = window.EstoqueComercialApp;
    const rotulo = (code) => (est && typeof est.mapStock === "function" ? est.mapStock(code) : (code || "Sem status"));
    const contagem = {};
    lista0.forEach((u) => {
      const r = rotulo(u.commercialStock);
      contagem[r] = (contagem[r] || 0) + 1;
    });
    const n = (nome) => contagem[nome] || 0;
    const pick = {
      "un.id": (x) => x.id,
      "un.nome": (x) => x.name || "",
      "un.cc": (x) => x.enterpriseId || "",
      "un.sit": (x) => rotulo(x.commercialStock),
      "un.contrato": (x) => x.contractNumber || "",
      "un.saldo": (x) => Number(x.outstandingBalance) || 0
    };
    const lista = this.ordenarLista(lista0, "un", pick);
    const saldo = lista0.reduce((s, u) => s + (Number(u.outstandingBalance) || 0), 0);
    return `
      ${this.kpisHtml([
        { rot: "Unidades", val: String(lista0.length), nota: "Cadastro atual" },
        { rot: "Disponíveis", val: String(n("Disponível")), nota: "Prontas para venda", cls: "is-in" },
        { rot: "Vendidas", val: String(n("Vendida") + n("Vendida em pré-contrato")), nota: "Inclui pré-contrato" },
        { rot: "Reservadas", val: String(n("Reservada") + n("Reserva técnica") + n("Proposta")), nota: "Reserva, técnica e proposta" },
        { rot: "Saldo em aberto", val: this.fmt(saldo), nota: "Outstanding das unidades", cls: saldo > 0.004 ? "is-out" : "" }
      ])}
      <p class="pcx-ajuda">Posição atual do estoque comercial. ${Object.keys(contagem).map((k) => k + ": " + contagem[k]).join(" · ") || "Nenhuma unidade."}</p>
      ${this.blocoHtml("Unidades", lista0.length + " linha(s)", `<div class="cc-scroll pcx-dash-scroll"><table class="cc-table pcx-table"><thead><tr>${this.thDash("Id", "un.id")}${this.thDash("Unidade", "un.nome")}${this.thDash("Centro", "un.cc")}${this.thDash("Situação", "un.sit")}${this.thDash("Contrato", "un.contrato")}${this.thDash("Saldo", "un.saldo", true)}</tr></thead><tbody>${lista.map((u) => `<tr><td>${this.esc(u.id)}</td><td>${this.esc(u.name || "—")}</td><td>${this.esc(u.enterpriseId || "—")}</td><td>${this.esc(rotulo(u.commercialStock))}</td><td>${this.esc(u.contractNumber || "—")}</td><td class="is-right pcx-valor">${u.outstandingBalance ? this.fmt(u.outstandingBalance) : "—"}</td></tr>`).join("") || `<tr><td colspan="6" class="pcx-vazio">Nenhuma unidade nestes centros.</td></tr>`}</tbody></table></div>`)}
    `;
  },

  async buscarCarteiraPainel(gen) {
    const est = window.EstoqueComercialApp;
    if (!est || typeof est.fetchExtratoCc !== "function" || typeof est.agruparExtratoCc !== "function") {
      throw new Error("O extrato de contas a receber não está disponível nesta sessão.");
    }
    const rows = [];
    for (const cc of this.costCenterIds) {
      if (gen !== this.dashGen) return;
      this.avisoDash("Lendo carteira de " + cc + "…");
      const parte = await est.fetchExtratoCc(cc);
      (parte || []).forEach((r) => rows.push(Object.assign({}, r, { _cc: String(cc) })));
    }
    if (gen !== this.dashGen) return;
    this.dash.carteira = est.agruparExtratoCc(rows);
    this.dash.loading = "";
    if (!this.loading) this.render();
  },

  async carregarPaineis() {
    if (!this.costCenterIds.length) return;
    const gen = this.dashGen;
    const chave = this.chaveDash();
    this.dash = { chave, loading: "todos", erro: "", msg: "" };
    const etapas = [
      ["Carregando títulos…", 36, () => this.buscarVendasPainel(gen)],
      ["Consultando estoque…", 62, () => this.buscarEstoquePainel(gen)],
      ["Analisando carteira…", 84, () => this.buscarCarteiraPainel(gen)]
    ];
    for (const [txt, pct, fn] of etapas) {
      if (gen !== this.dashGen) return;
      this.setLoad(txt, pct);
      try {
        await fn();
      } catch (e) {
        if (gen !== this.dashGen) return;
        console.error("[Prestação de Contas]", txt, e);
        if (this.dash) {
          this.dash.loading = "";
          this.dash.erro = (e && e.message) || "Falha ao consultar o Sienge.";
        }
      }
    }
    if (gen !== this.dashGen || !this.dash) return;
    this.dash.loading = "";
    this.setLoad("Analisando carteira…", 100);
  },

  ccsDoParceiro() {
    const ids = (this.costCenterIds || []).map(String);
    const cat = this.costCenters();
    const app = window.CentrosCustoApp;
    const marcados = ids.filter((id) => {
      const cc = cat.find((c) => String(c.id) === id);
      if (!cc) return false;
      if (app && typeof app.isParceiro === "function") return app.isParceiro(cc);
      return /parce(ir|ri)/i.test(String(cc.name || ""));
    });
    if (marcados.length) return marcados;
    const irmaos = ids.filter((id) => !/00$/.test(id));
    return irmaos.length ? irmaos : ids;
  },

  nomeCurtoObra(obra) {
    const nome = this.nomeObra(obra);
    const pedacos = String(nome).split(/\s[-–]\s/);
    return pedacos[pedacos.length - 1] || nome || "Obra";
  },

  serieTempo() {
    const pack = this.dash && this.dash.carteira;
    if (!pack) return null;
    const parceiro = new Set(this.ccsDoParceiro());
    const porAno = new Map();
    const obras = new Map();
    (pack.bills || []).forEach((b) => {
      Object.values(b.parcelas || {}).forEach((partes) => {
        const base = Object.values(partes || {})[0] || {};
        const ano = String(base.dueDate || "").slice(0, 4);
        if (!/^\d{4}$/.test(ano)) return;
        Object.entries(partes || {}).forEach(([cc, inst]) => {
          if (!parceiro.has(String(cc))) return;
          const saldo = Number(inst && inst.currentBalance != null ? inst.currentBalance : 0) || 0;
          if (saldo <= 0.009) return;
          const obra = this.chaveObra(cc);
          if (!obras.has(obra)) obras.set(obra, this.nomeCurtoObra(obra));
          if (!porAno.has(ano)) porAno.set(ano, new Map());
          const m = porAno.get(ano);
          m.set(obra, (m.get(obra) || 0) + saldo);
        });
      });
    });
    const anosNum = [...porAno.keys()].map(Number).sort((a, b) => a - b);
    if (!anosNum.length) return { anos: [], obras: [] };
    const anos = [];
    for (let y = anosNum[0]; y <= anosNum[anosNum.length - 1]; y++) anos.push(String(y));
    const lista = [...obras.entries()].sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
    return {
      anos,
      obras: lista.map(([id, nome]) => ({
        id,
        nome,
        valores: anos.map((ano) => (porAno.get(ano) && porAno.get(ano).get(id)) || 0)
      }))
    };
  },

  desenharTempo() {
    const canvas = document.getElementById("pc-chart-tempo");
    if (!canvas || typeof Chart === "undefined") return;
    if (this._chartTempo) {
      this._chartTempo.destroy();
      this._chartTempo = null;
    }
    const serie = this.serieTempo();
    if (!serie || !serie.anos.length) return;
    const cores = ["#105436", "#dc2626", "#f37021", "#14532d", "#0f766e", "#b45309"];
    const fmtMi = (v) => (Number(v) / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + " Mi";
    this._chartTempo = new Chart(canvas, {
      type: "bar",
      data: {
        labels: serie.anos,
        datasets: serie.obras.map((o, i) => ({
          label: o.nome,
          data: o.valores,
          backgroundColor: cores[i % cores.length],
          borderRadius: 4,
          stack: "receber",
          maxBarThickness: 42
        }))
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        layout: { padding: { top: 22 } },
        plugins: {
          legend: { position: "bottom", labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, pointStyle: "circle", color: "#475569", font: { size: 12, weight: "600" }, padding: 14 } },
          tooltip: { callbacks: { label: (c) => " " + c.dataset.label + ": " + fmtMi(c.parsed.y || 0) } }
        },
        scales: {
          x: { stacked: true, grid: { display: false }, ticks: { color: "#64748b", font: { size: 11 } } },
          y: {
            stacked: true,
            grid: { color: "#eef2f6" },
            border: { display: false },
            ticks: { color: "#64748b", font: { size: 11 }, callback: (v) => (Number(v) / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " Mi" }
          }
        }
      },
      plugins: [{
        id: "pcxTopo",
        afterDatasetsDraw(chart) {
          const { ctx } = chart;
          ctx.save();
          ctx.fillStyle = "#334155";
          ctx.font = "600 11px sans-serif";
          ctx.textAlign = "center";
          serie.anos.forEach((_, i) => {
            let soma = 0;
            let y = null;
            let x = null;
            serie.obras.forEach((_, di) => {
              soma += Number(chart.data.datasets[di].data[i]) || 0;
              const bar = chart.getDatasetMeta(di).data[i];
              if (!bar) return;
              if (y == null || bar.y < y) y = bar.y;
              x = bar.x;
            });
            if (soma > 0.5 && y != null && x != null) ctx.fillText(fmtMi(soma), x, y - 6);
          });
          ctx.restore();
        }
      }]
    });
  },

  nomeObra(id) {
    const rot = this.rotuloObra(id || "");
    return String(rot).replace(/^\d+\s*[-–]\s*/, "") || rot || "Sem obra";
  },

  medirTitulo(b) {
    const p = this.periodoMes();
    let recebidoMes = 0;
    const ccs = [];
    Object.values(b.parcelas || {}).forEach((partes) => {
      Object.keys(partes || {}).forEach((cc) => {
        if (cc && ccs.indexOf(cc) < 0) ccs.push(cc);
        const parc = partes[cc];
        ((parc && parc.receipts) || []).forEach((rc) => {
          if (/distrat|cancel|reparcel|repactu/i.test(String(rc && rc.type || ""))) return;
          const d = String((rc && (rc.date || rc.receiptDate || rc.paymentDate)) || "").slice(0, 10);
          if (d >= p.start && d <= p.end) recebidoMes += Number(rc.netReceipt != null ? rc.netReceipt : rc.value) || 0;
        });
      });
    });
    const cc = ccs[0] || "";
    const obra = cc ? this.chaveObra(cc) : "";
    const aberto = Number(b.aberto) || 0;
    const vencido = Number(b.vencido) || 0;
    const unidade = (b.units || []).map((u) => u.name).filter(Boolean).sort((a, c) => a.localeCompare(c, "pt-BR", { numeric: true })).join(", ");
    return {
      cc,
      obra,
      obraNome: obra ? this.nomeObra(obra) : "Sem obra",
      unidade,
      status: aberto > 0.009 ? "Ativo" : "Quitado",
      recebidoMes,
      aVencer: Math.max(0, aberto - vencido),
      vencido
    };
  },

  loteTransferido(u) {
    const code = String((u && u.commercialStock) || "").trim().toUpperCase();
    if (code === "T") return true;
    const est = window.EstoqueComercialApp;
    const rot = est && typeof est.mapStock === "function" ? est.mapStock(code) : "";
    return /transfer/i.test(String(rot || ""));
  },

  anelLotes(bills) {
    const ativosIds = new Set();
    const titulosAtivos = new Set();
    (bills || []).forEach((b) => {
      if ((Number(b.aberto) || 0) <= 0.009) return;
      titulosAtivos.add(String(b.id));
      (b.units || []).forEach((u) => {
        if (u && u.id != null) ativosIds.add(String(u.id));
      });
    });
    const grupos = {};
    ((this.dash && this.dash.estoque) || []).forEach((u) => {
      if (!u || this.loteTransferido(u)) return;
      const obra = this.chaveObra(u.enterpriseId);
      const g = grupos[obra] || (grupos[obra] = { obraNome: this.nomeObra(obra), total: 0, ativos: 0 });
      g.total += 1;
      const saldo = Number(u.outstandingBalance) > 0.009;
      const noTitulo = ativosIds.has(String(u.id)) || (u.receivableBillId && titulosAtivos.has(String(u.receivableBillId)));
      if (saldo || noTitulo) g.ativos += 1;
    });
    return Object.values(grupos).sort((a, b) => a.obraNome.localeCompare(b.obraNome, "pt-BR", { numeric: true }));
  },

  graficoCarteiraHtml(bills) {
    const corAtiva = "#105436";
    const corQuieto = "#d7dee6";
    const cards = this.anelLotes(bills).map((g) => {
      const ativos = g.ativos;
      const demais = Math.max(0, g.total - ativos);
      const total = g.total;
      const pAt = total ? (ativos / total) * 100 : 0;
      const pQ = total ? Math.round((demais / total) * 100) : 0;
      const pA = total ? Math.round(pAt) : 0;
      const gap = total && ativos && demais ? 1.4 : 0;
      const fimAtivo = Math.max(0, pAt - gap / 2);
      const iniQuieto = Math.min(100, pAt + gap / 2);
      const ring = pAt <= 0
        ? corQuieto
        : (pAt >= 100
          ? corAtiva
          : "conic-gradient(" + corAtiva + " 0 " + fimAtivo.toFixed(2) + "%, transparent " + fimAtivo.toFixed(2) + "% " + iniQuieto.toFixed(2) + "%, " + corQuieto + " " + iniQuieto.toFixed(2) + "% 100%)");
      return `<article class="pcx-don">
        <h3>${this.esc(g.obraNome)}</h3>
        <div class="pcx-don-anel">
          <div class="pcx-don-ring" style="background:${ring}"></div>
          <div class="pcx-don-hole"><strong>${total}</strong><span>lotes</span></div>
        </div>
        <div class="pcx-don-barra" title="Carteira ativa ${pA}%"><span style="width:${pA}%"></span></div>
        <div class="pcx-don-nums">
          <div><b>${ativos}</b><span>ativa</span><small>${pA}%</small></div>
          <div><b>${demais}</b><span>sem parcela</span><small>${pQ}%</small></div>
        </div>
      </article>`;
    }).join("");
    if (!cards) return "";
    return `<section class="pcx-dons-wrap">
      <div class="pcx-dons-topo">
        <h3>Lotes vendáveis</h3>
        <div class="pcx-don-leg">
          <span><i style="background:${corAtiva}"></i>Carteira ativa</span>
          <span><i style="background:${corQuieto}"></i>Sem parcela a pagar</span>
        </div>
      </div>
      <div class="pcx-dons">${cards}</div>
    </section>`;
  },

  graficoTempoHtml() {
    const serie = this.serieTempo();
    if (!serie || !serie.anos.length) {
      return `<p class="pcx-tempo-vazio">Não há saldo a receber nos centros do parceiro para mostrar no tempo.</p>`;
    }
    return `<section class="pcx-tempo">
      <h3>Distribuição da carteira no tempo</h3>
      <p class="pcx-ajuda">Quanto o centro de custo do parceiro tem a receber em cada ano, até a última parcela.</p>
      <div class="pcx-tempo-canvas"><canvas id="pc-chart-tempo"></canvas></div>
    </section>`;
  },

  carteiraHtml(bills) {
    const lista0 = (bills || []).map((b) => Object.assign({}, b, this.medirTitulo(b)));
    const ativos = lista0.filter((b) => b.status === "Ativo").length;
    const quitados = lista0.length - ativos;
    const recebido = lista0.reduce((s, b) => s + (Number(b.recebido) || 0), 0);
    const recebidoMes = lista0.reduce((s, b) => s + (Number(b.recebidoMes) || 0), 0);
    const aVencer = lista0.reduce((s, b) => s + (Number(b.aVencer) || 0), 0);
    const vencido = lista0.reduce((s, b) => s + (Number(b.vencido) || 0), 0);
    const pick = {
      "cart.un": (x) => x.unidade || "",
      "cart.cliente": (x) => (x.cliente && x.cliente.name) || "",
      "cart.id": (x) => x.id,
      "cart.sit": (x) => x.status || "",
      "cart.recebido": (x) => Number(x.recebido) || 0,
      "cart.mes": (x) => Number(x.recebidoMes) || 0,
      "cart.avencer": (x) => Number(x.aVencer) || 0,
      "cart.vencido": (x) => Number(x.vencido) || 0
    };
    const gruposMap = {};
    lista0.forEach((b) => {
      const id = b.obra || "—";
      const g = gruposMap[id] || (gruposMap[id] = { id, obraNome: b.obraNome, rows: [] });
      g.rows.push(b);
    });
    const grupos = Object.values(gruposMap).sort((a, b) => a.obraNome.localeCompare(b.obraNome, "pt-BR", { numeric: true }));
    const ordenado = this.dashSort.key && this.dashSort.key.indexOf("cart.") === 0;
    grupos.forEach((g) => {
      g.rows = ordenado
        ? this.ordenarLista(g.rows, "cart", pick)
        : g.rows.slice().sort((a, b) => String(a.unidade || "").localeCompare(String(b.unidade || ""), "pt-BR", { numeric: true }));
    });
    const head = this.thDash("Unidade", "cart.un") + this.thDash("Cliente", "cart.cliente") + this.thDash("Título", "cart.id") + this.thDash("Status", "cart.sit") + this.thDash("Recebido acumulado", "cart.recebido", true) + this.thDash("Recebido no mês", "cart.mes", true) + this.thDash("Em aberto", "cart.avencer", true) + this.thDash("Vencido", "cart.vencido", true);
    const linha = (b) => {
      const cli = (b.cliente && (b.cliente.name || b.cliente.id)) || "—";
      const sit = b.status === "Ativo" ? "is-ativo" : "is-quit";
      return `<tr><td>${this.esc(b.unidade || "—")}</td><td>${this.esc(cli)}</td><td>${this.esc(b.id)}</td><td><span class="pcx-sit ${sit}">${this.esc(b.status)}</span></td><td class="is-right pcx-valor is-in">${this.fmt(b.recebido)}</td><td class="is-right pcx-valor is-in">${this.fmt(b.recebidoMes)}</td><td class="is-right pcx-valor">${this.fmt(b.aVencer)}</td><td class="is-right pcx-valor is-out">${this.fmt(b.vencido)}</td></tr>`;
    };
    const tabelas = grupos.map((g) => this.blocoHtml(g.obraNome, g.rows.length + " contrato(s)", `<div class="cc-scroll pcx-dash-scroll"><table class="cc-table pcx-table"><thead><tr>${head}</tr></thead><tbody>${g.rows.map(linha).join("")}</tbody></table></div>`)).join("");
    const p = this.periodoMes();
    return `
      ${this.kpisHtml([
        { rot: "Contratos", val: String(lista0.length), nota: ativos + " ativos · " + quitados + " quitados" },
        { rot: "Recebido acumulado", val: this.fmt(recebido), nota: "Baixas do contrato", cls: "is-in" },
        { rot: "Recebido no mês", val: this.fmt(recebidoMes), nota: this.dataBr(p.start) + " a " + this.dataBr(p.end), cls: "is-in" },
        { rot: "Em aberto", val: this.fmt(aVencer), nota: "Saldo que ainda não venceu" },
        { rot: "Vencido", val: this.fmt(vencido), nota: "Saldo com vencimento passado", cls: "is-out" }
      ])}
      <p class="pcx-ajuda">Posição de hoje. O anel conta os lotes vendáveis de cada obra, sem os transferidos. Verde é o lote que ainda tem parcela a pagar. Recebido no mês é a baixa dentro do mês. Em aberto ainda não venceu; vencido já passou da data.</p>
      ${this.graficoTempoHtml()}
      ${this.graficoCarteiraHtml(lista0)}
      ${tabelas || `<div class="pcx-alert is-info">Nenhum título de venda nestes centros.</div>`}
    `;
  },

  inadHtml(bills) {
    const hoje = (window.EstoqueComercialApp && EstoqueComercialApp.todayStr) ? EstoqueComercialApp.todayStr() : "";
    const lista0 = (bills || []).filter((b) => (Number(b.vencido) || 0) > 0.009);
    const vencido = lista0.reduce((s, b) => s + (Number(b.vencido) || 0), 0);
    const acres = lista0.reduce((s, b) => s + (Number(b.vencidoComAcrescimo) || 0), 0);
    const maisAntiga = lista0.reduce((m, b) => {
      const d = ((b.abertas || []).find((p) => p.overdue) || {}).due || "";
      return d && (!m || d < m) ? d : m;
    }, "");
    const pick = {
      "inad.cliente": (x) => (x.cliente && x.cliente.name) || "",
      "inad.id": (x) => x.id,
      "inad.vencido": (x) => Number(x.vencido) || 0,
      "inad.acres": (x) => Number(x.vencidoComAcrescimo) || 0,
      "inad.aberto": (x) => Number(x.aberto) || 0,
      "inad.antiga": (x) => ((x.abertas || []).find((p) => p.overdue) || {}).due || "",
      "inad.un": (x) => (x.units || []).map((u) => u.name).join(", ")
    };
    const lista = this.ordenarLista(lista0, "inad", pick);
    return `
      ${this.kpisHtml([
        { rot: "Contratos em atraso", val: String(lista0.length), nota: "Com parcela vencida", cls: "is-out" },
        { rot: "Valor vencido", val: this.fmt(vencido), nota: "Saldo das parcelas atrasadas", cls: "is-out" },
        { rot: "Com acréscimo", val: this.fmt(acres), nota: "Saldo corrigido", cls: "is-out" },
        { rot: "Vencimento mais antigo", val: maisAntiga ? this.dataBr(maisAntiga) : "—", nota: hoje ? "Posição " + this.dataBr(hoje) : "Posição de hoje" }
      ])}
      <p class="pcx-ajuda">Inadimplência dos contratos de venda dos centros selecionados. O valor vencido é o saldo da parcela; o acréscimo é o saldo corrigido do Sienge.</p>
      ${this.blocoHtml("Em atraso", lista0.length + " título(s)", `<div class="cc-scroll pcx-dash-scroll"><table class="cc-table pcx-table"><thead><tr>${this.thDash("Título", "inad.id")}${this.thDash("Cliente", "inad.cliente")}${this.thDash("Unidades", "inad.un")}${this.thDash("Mais antiga", "inad.antiga")}${this.thDash("Vencido", "inad.vencido", true)}${this.thDash("Com acréscimo", "inad.acres", true)}${this.thDash("Em aberto", "inad.aberto", true)}</tr></thead><tbody>${lista.map((b) => {
        const cli = (b.cliente && (b.cliente.name || b.cliente.id)) || "—";
        const uns = (b.units || []).map((u) => u.name).filter(Boolean).join(", ") || "—";
        const antiga = ((b.abertas || []).find((p) => p.overdue) || {}).due || "";
        return `<tr><td>${this.esc(b.id)}</td><td>${this.esc(cli)}</td><td>${this.esc(uns)}</td><td>${this.dataBr(antiga)}</td><td class="is-right pcx-valor is-out">${this.fmt(b.vencido)}</td><td class="is-right pcx-valor is-out">${this.fmt(b.vencidoComAcrescimo)}</td><td class="is-right pcx-valor">${this.fmt(b.aberto)}</td></tr>`;
      }).join("") || `<tr><td colspan="7" class="pcx-vazio">Nenhum contrato em atraso nestes centros.</td></tr>`}</tbody></table></div>`)}
    `;
  },

  planoParcelas(c) {
    if (window.ComercialApp && typeof ComercialApp.parcelasContrato === "function") {
      const n = ComercialApp.parcelasContrato(c);
      return n > 0 ? n : 0;
    }
    const conds = Array.isArray(c && c.paymentConditions) ? c.paymentConditions : [];
    let n = 0;
    conds.forEach((cond) => {
      n += Number(cond && (cond.installmentsNumber || cond.numberOfInstallments || cond.quantity)) || 0;
    });
    return n > 0 ? n : (Number(c && (c.numberOfInstallments || c.installmentsNumber)) || 0);
  },

  motivoCancel(c) {
    const bruto = c && (c.cancellationReason || c.cancelReason || c.cancellationMotive || c.motivoCancelamento || c.reason || "");
    const texto = bruto && typeof bruto === "object"
      ? (bruto.description || bruto.name || bruto.reason || "")
      : bruto;
    const txt = String(texto || "").replace(/\s+/g, " ").trim();
    return txt || "Não informado";
  },

  motivosDistrato(distratos) {
    const map = {};
    (distratos || []).forEach((v) => {
      const motivo = v.motivo || "Não informado";
      const g = map[motivo] || (map[motivo] = { motivo, qtd: 0, vgv: 0 });
      g.qtd += 1;
      g.vgv += Number(v.valor) || 0;
    });
    return Object.values(map).sort((a, b) => b.qtd - a.qtd || b.vgv - a.vgv);
  },

  resumoObras() {
    const conf = this.conferencias || { receitas: [], despesas: [] };
    const map = {};
    const por = (rows, campo) => {
      (rows || []).forEach((r) => {
        const id = r.grupo || r.obra || "—";
        const g = map[id] || (map[id] = { id, nome: this.rotuloObra(id), recebidos: 0, pagos: 0 });
        const v = Number(r.total) || 0;
        if (campo === "pagos") g.pagos += v;
        else g.recebidos += r.redutora ? -v : v;
      });
    };
    por(conf.receitas, "recebidos");
    por(conf.despesas, "pagos");
    return Object.values(map).sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR", { numeric: true }));
  },

  estoquePorObra(units) {
    const est = window.EstoqueComercialApp;
    const code = (u) => String((u && u.commercialStock) || "").trim().toUpperCase();
    const map = {};
    (units || []).forEach((u) => {
      if (code(u) === "T") return;
      const id = this.chaveObra(u.enterpriseId);
      const g = map[id] || (map[id] = { id, nome: this.rotuloObra(id), total: 0, vendidos: 0, disponiveis: 0, reserva: 0 });
      g.total += 1;
      const c = code(u);
      if (c === "V" || c === "O") g.vendidos += 1;
      else if (c === "D") g.disponiveis += 1;
      else if (c === "R") g.reserva += 1;
      else if (est && typeof est.mapStock === "function") {
        const rot = est.mapStock(c);
        if (rot === "Vendida" || rot === "Vendida em pré-contrato") g.vendidos += 1;
        else if (rot === "Disponível") g.disponiveis += 1;
        else if (rot === "Reserva técnica") g.reserva += 1;
      }
    });
    return Object.values(map).sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR", { numeric: true }));
  },

  carteiraPorObra() {
    const bills = this.listaCarteira();
    const lista = bills.map((b) => Object.assign({}, b, this.medirTitulo(b)));
    const map = {};
    lista.forEach((b) => {
      const id = b.obra || "—";
      const g = map[id] || (map[id] = { id, nome: b.obraNome || this.rotuloObra(id), contratos: 0, ativos: 0, recebidoMes: 0, aberto: 0, vencido: 0, adimplentes: 0, inadimplentes: 0, quitados: 0 });
      g.contratos += 1;
      if (b.status !== "Ativo") g.quitados += 1;
      else if ((Number(b.vencido) || 0) > 0.009) g.inadimplentes += 1;
      else g.adimplentes += 1;
      if (b.status === "Ativo") g.ativos += 1;
      g.recebidoMes += Number(b.recebidoMes) || 0;
      g.aberto += (Number(b.aVencer) || 0) + (Number(b.vencido) || 0);
      g.vencido += Number(b.vencido) || 0;
    });
    const obras = Object.values(map).sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR", { numeric: true }));
    const atrasados = lista.filter((b) => (Number(b.vencido) || 0) > 0.009);
    return { obras, atrasados, lista };
  },

  parceriaRelatorio() {
    const p = this.activePartnership();
    if (p) return p;
    const ids = new Set((this.costCenterIds || []).map(String));
    const lista = typeof this.parceriasVisiveis === "function" ? (this.parceriasVisiveis() || []) : [];
    return lista.find((item) => (item.obras || []).some((o) => (o.costCenters || []).some((c) => ids.has(String(c.id))))) || null;
  },

  nomeParceiroRelatorio() {
    const p = this.parceriaRelatorio();
    if (p && String(p.partnerName || "").trim()) return String(p.partnerName).trim();
    return this.nomeEmpresaSemNumero();
  },

  temParceriaRelatorio() {
    if (this.activePartnership()) return true;
    const parc = this.ccsDoParceiro();
    return parc.length > 0 && parc.length < (this.costCenterIds || []).length;
  },

  listaCarteira() {
    const raw = this.dash && this.dash.carteira;
    if (Array.isArray(raw)) return raw;
    return (raw && raw.bills) || [];
  },

  dataRefCarteira() {
    const fim = this.periodBounds().end;
    const hoje = new Date().toISOString().slice(0, 10);
    return fim < hoje ? fim : hoje;
  },

  visitarSaldos(fn) {
    const wanted = new Set((this.costCenterIds || []).map(String));
    this.listaCarteira().forEach((b) => {
      Object.values(b.parcelas || {}).forEach((partes) => {
        const base = Object.values(partes || {})[0] || {};
        const due = String(base.dueDate || "").slice(0, 10);
        Object.entries(partes || {}).forEach(([cc, inst]) => {
          if (wanted.size && !wanted.has(String(cc))) return;
          const saldo = Number(inst && inst.currentBalance != null ? inst.currentBalance : 0) || 0;
          if (saldo <= 0.009) return;
          fn({ b, cc: String(cc), due, saldo, inst });
        });
      });
    });
  },

  tituloNoJuridico(b) {
    const flag = (v) => v === true || v === 1 || String(v || "").trim().toUpperCase() === "S";
    const marcado = (obj) => {
      if (!obj || typeof obj !== "object") return false;
      if (flag(obj.subjudice) || flag(obj.subJudice) || flag(obj.underJudgment) || flag(obj.judgment)) return true;
      const sit = String(obj.defaulterSituation || obj.situation || obj.defaulterStatus || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
      return sit.indexOf("SUB") >= 0 && sit.indexOf("JUD") >= 0;
    };
    if (marcado(b) || marcado(b.cliente)) return true;
    let achou = false;
    Object.values(b.parcelas || {}).forEach((partes) => {
      Object.values(partes || {}).forEach((p) => { if (marcado(p)) achou = true; });
    });
    if (achou) return true;
    const sid = String(b.id || "").replace(/^B-/i, "").split("-")[0];
    const bag = (window.subjudiceIntegraData && window.subjudiceIntegraData.clients) || {};
    const cid = String((b.cliente && (b.cliente.id || b.cliente.customerId)) || "");
    if (cid && bag[cid + "-" + sid] && bag[cid + "-" + sid].on !== false) return true;
    return Object.keys(bag).some((k) => {
      const item = bag[k];
      if (!item || item.on === false) return false;
      const id = String(item.saleId || "").replace(/^B-/i, "").split("-")[0];
      return !!id && id === sid;
    });
  },

  classificarIniciativa(motivo) {
    const t = String(motivo || "").trim();
    const m = t.match(/^([12])\d{2}(?!\d)/);
    if (m) return m[1];
    if (/iniciativa da empresa/i.test(t)) return "2";
    if (/iniciativa do cliente/i.test(t)) return "1";
    return "";
  },

  planosPorClasse(rows, contarRedutora) {
    const map = {};
    (rows || []).forEach((r) => {
      const sinal = contarRedutora && r.redutora ? -1 : 1;
      const contas = r.contas || [];
      if (!contas.length) {
        const g = map["—"] || (map["—"] = { codigo: "—", nome: "Sem plano financeiro", qtd: 0, valor: 0 });
        g.qtd += 1;
        g.valor += (Number(r.total) || 0) * sinal;
        return;
      }
      const vistosNoMov = new Set();
      contas.forEach((c) => {
        const codigo = c.codigo || "—";
        const nome = c.nome || "Sem nome";
        const k = codigo + "|" + nome;
        const g = map[k] || (map[k] = { codigo, nome, qtd: 0, valor: 0 });
        if (!vistosNoMov.has(k)) { g.qtd += 1; vistosNoMov.add(k); }
        g.valor += (Number(c.valor) || 0) * sinal;
      });
    });
    return Object.values(map).filter((g) => Math.abs(g.valor) > 0.004).sort((a, b) => Math.abs(b.valor) - Math.abs(a.valor));
  },

  // DFC do mês para o PDF (02/12/2026): estrutura da visão DFC Padrão (Plano Financeiro e Visões), uma coluna por
  // centro de custo (mesma ordem do item de movimentação) e o total. Entradas positivas (redutora entra negativa),
  // saídas negativas. Só entram os grupos com movimento. Conta sem grupo na visão vai para "Fora da visão DFC".
  dfcPorCentro(obras) {
    const conf = this.conferencias || { receitas: [], despesas: [] };
    const cols = (obras || []).map((o) => String(o.id));
    const idx = new Map(cols.map((id, i) => [id, i]));
    const zero = () => cols.map(() => 0);
    const grupos = ((this.visao() || {}).groups || []).filter((g) => g && g.type !== "formula");
    const porId = new Map(grupos.map((g) => [g.id, g]));
    const contas = new Map(); // gid -> Map(chave -> { codigo, nome, vals })
    const somar = (rows, sinalBase) => (rows || []).forEach((r) => {
      const i = idx.get(String(r.grupo || r.obra || "—"));
      if (i == null) return;
      const sinal = sinalBase * (sinalBase > 0 && r.redutora ? -1 : 1);
      const lista = (r.contas && r.contas.length) ? r.contas : [{ codigo: "—", nome: "Sem plano financeiro", valor: Number(r.total) || 0 }];
      lista.forEach((c) => {
        const v = (Number(c.valor) || 0) * sinal;
        if (!v) return;
        const gidVisao = c.codigo && c.codigo !== "—" ? this.noDfc(c.codigo, c.nome) : "";
        const gid = gidVisao && porId.has(gidVisao) ? gidVisao : "__fora";
        if (!contas.has(gid)) contas.set(gid, new Map());
        const k = (c.codigo || "—") + "|" + (c.nome || "");
        const m = contas.get(gid);
        if (!m.has(k)) m.set(k, { codigo: c.codigo && c.codigo !== "—" ? c.codigo : "", nome: c.nome || "Sem nome", vals: zero() });
        m.get(k).vals[i] += v;
      });
    });
    somar(conf.receitas, 1);
    somar(conf.despesas, -1);
    const soma = (lista) => lista.reduce((a, v) => a.map((x, j) => x + v[j]), zero());
    const temValor = (vals) => vals.some((x) => Math.abs(x) > 0.004);
    const contasDe = (gid) => Array.from((contas.get(gid) || new Map()).values())
      .filter((c) => temValor(c.vals))
      .sort((a, b) => String(a.codigo).localeCompare(String(b.codigo), "pt-BR", { numeric: true }));
    const linhas = [];
    const raizes = grupos.filter((g) => !g.parentId || !porId.has(g.parentId));
    raizes.forEach((n1) => {
      const filhos = grupos.filter((g) => g.parentId === n1.id);
      const blocos = (filhos.length ? filhos : [n1]).map((g) => ({ g, contas: contasDe(g.id) })).filter((b) => b.contas.length);
      if (!blocos.length) return;
      const valsN1 = soma(blocos.map((b) => soma(b.contas.map((c) => c.vals))));
      linhas.push({ tipo: "bloco", rot: n1.name, vals: valsN1 });
      blocos.forEach((b) => {
        if (filhos.length) linhas.push({ tipo: "grupo", rot: b.g.name, vals: soma(b.contas.map((c) => c.vals)) });
        b.contas.forEach((c) => linhas.push({ tipo: "conta", rot: (c.codigo ? c.codigo + "   " : "") + c.nome, vals: c.vals }));
      });
    });
    const fora = contasDe("__fora");
    if (fora.length) {
      linhas.push({ tipo: "bloco", rot: "FORA DA VISÃO DFC", vals: soma(fora.map((c) => c.vals)) });
      fora.forEach((c) => linhas.push({ tipo: "conta", rot: (c.codigo ? c.codigo + "   " : "") + c.nome, vals: c.vals }));
    }
    const saldo = soma(linhas.filter((l) => l.tipo === "bloco").map((l) => l.vals));
    return { linhas, saldo };
  },

  entradasPorPlano() {
    const conf = this.conferencias || { receitas: [] };
    return this.planosPorClasse(conf.receitas || [], true);
  },

  saidasPorPlano() {
    const conf = this.conferencias || { despesas: [] };
    return this.planosPorClasse(conf.despesas || [], false);
  },

  movimentosDetalhados(rows, isReceita) {
    const lista = (rows || []).map((r) => {
      const planosSet = [];
      (r.contas || []).forEach((c) => {
        const rot = c && c.nome ? c.nome : (c && c.codigo) || "";
        if (rot && !planosSet.includes(rot)) planosSet.push(rot);
      });
      const sinal = isReceita && r.redutora ? -1 : 1;
      return {
        data: String(r.data || "").slice(0, 10),
        pessoa: r.pessoa || "",
        titulo: r.titulo ? (r.titulo + (r.parcela ? " / " + r.parcela : "")) : (r.documento || "-"),
        documento: r.documento || r.titulo || "-",
        historico: r.historico || "-",
        plano: planosSet.slice(0, 2).join(" · ") || "-",
        obraNome: r.grupo ? this.nomeObra(r.grupo) : "-",
        grupoDfc: this.nomeGrupoDfc((r.contas || [])[0]),
        valor: (Number(r.total) || 0) * sinal
      };
    });
    return lista.sort((a, b) => String(a.data).localeCompare(String(b.data)) || Math.abs(b.valor) - Math.abs(a.valor));
  },

  situacaoCarteiraResumo(lista, totalEmpresa) {
    const grupos = [
      { key: "adimplente", rotulo: "Adimplente", contratos: 0, saldo: 0 },
      { key: "inadimplente", rotulo: "Inadimplente", contratos: 0, saldo: 0 },
      { key: "quitado", rotulo: "Quitado", contratos: 0, saldo: 0 }
    ];
    const porKey = { adimplente: grupos[0], inadimplente: grupos[1], quitado: grupos[2] };
    (lista || []).forEach((b) => {
      const k = b.status !== "Ativo" ? "quitado" : ((Number(b.vencido) || 0) > 0.009 ? "inadimplente" : "adimplente");
      porKey[k].contratos += 1;
      porKey[k].saldo += Number(b.aberto) || 0;
    });
    const base = totalEmpresa > 0.009 ? totalEmpresa : grupos.reduce((s, g) => s + g.saldo, 0);
    return grupos.map((g) => Object.assign({}, g, { pct: base > 0 ? (g.saldo / base) * 100 : 0 }));
  },

  inadimplentesDetalhados(atrasados, ref) {
    const refStr = String(ref || this.dataRefCarteira()).slice(0, 10);
    const rotFaixa = (dias) => {
      if (dias <= 30) return "Até 30 dias";
      if (dias <= 60) return "31 a 60 dias";
      if (dias <= 90) return "61 a 90 dias";
      if (dias <= 120) return "91 a 120 dias";
      return "Acima de 120 dias";
    };
    return (atrasados || []).map((b) => {
      const antiga = ((b.abertas || []).find((p) => p.overdue) || {}).due || "";
      const dias = antiga && refStr
        ? Math.max(0, Math.round((new Date(refStr + "T12:00:00") - new Date(antiga + "T12:00:00")) / 86400000))
        : 0;
      const cli = (b.cliente && (b.cliente.name || b.cliente.id)) || "-";
      return {
        cliente: cli,
        unidade: b.unidade || "-",
        obraNome: b.obraNome || "-",
        antiga,
        dias,
        faixa: antiga ? rotFaixa(dias) : "-",
        aberto: Number(b.aberto) || 0,
        vencido: Number(b.vencido) || 0,
        juridico: this.tituloNoJuridico(b)
      };
    }).sort((a, b) => b.dias - a.dias || b.vencido - a.vencido);
  },

  mesesSeguintes(qtd) {
    const nomes = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
    const curtos = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
    const out = [];
    let y = Number(this.year);
    let m = Number(this.month);
    for (let i = 0; i < qtd; i++) {
      const chave = y + "-" + String(m).padStart(2, "0");
      out.push({ chave, rotulo: curtos[m - 1] + "/" + y, nome: nomes[m - 1] + " de " + y });
      m += 1;
      if (m > 12) { m = 1; y += 1; }
    }
    return out;
  },

  montarCarteiraPdf() {
    const ref = this.dataRefCarteira();
    const parcSet = new Set(this.ccsDoParceiro().map(String));
    const parceria = this.temParceriaRelatorio();
    const porObra = {};
    const meses = {};
    this.mesesSeguintes(12).forEach((m) => { meses[m.chave] = { chave: m.chave, rotulo: m.rotulo, nome: m.nome, empresa: 0, parceiro: 0 }; });
    const aging = [
      { rot: "Até 30 dias", ate: 30, valor: 0, _cts: new Set(), porObra: {} },
      { rot: "31 a 60 dias", ate: 60, valor: 0, _cts: new Set(), porObra: {} },
      { rot: "61 a 90 dias", ate: 90, valor: 0, _cts: new Set(), porObra: {} },
      { rot: "91 a 120 dias", ate: 120, valor: 0, _cts: new Set(), porObra: {} },
      { rot: "Acima de 120 dias", ate: 99999, valor: 0, _cts: new Set(), porObra: {} }
    ];
    let atraso = 0;
    const anos = {};
    const garantir = (cc) => {
      const id = this.chaveObra(cc);
      return porObra[id] || (porObra[id] = { id, nome: this.rotuloObra(id), empresa: 0, parceiro: 0, ultima: "", ateUltima: 0, aVencer: 0, vencido: 0 });
    };
    this.visitarSaldos((item) => {
      const g = garantir(item.cc);
      const doParc = parceria && parcSet.has(item.cc);
      g.empresa += item.saldo;
      const ano = (item.due && item.due >= ref ? item.due : ref).slice(0, 4);
      const ga = anos[ano] || (anos[ano] = { ano, total: 0, porObra: {} });
      ga.total += item.saldo;
      ga.porObra[g.id] = (ga.porObra[g.id] || 0) + item.saldo;
      if (doParc) {
        g.parceiro += item.saldo;
        if (item.due && item.due > g.ultima) g.ultima = item.due;
      }
      if (item.due && meses[item.due.slice(0, 7)]) {
        meses[item.due.slice(0, 7)].empresa += item.saldo;
        if (doParc) meses[item.due.slice(0, 7)].parceiro += item.saldo;
      }
      if (item.due && item.due < ref) g.vencido += item.saldo;
      else g.aVencer += item.saldo;
      if (item.due && item.due < ref) {
        atraso += item.saldo;
        const dias = Math.round((new Date(ref + "T12:00:00") - new Date(item.due + "T12:00:00")) / 86400000);
        const faixa = aging.find((f) => dias <= f.ate) || aging[aging.length - 1];
        faixa.valor += item.saldo;
        faixa.porObra[g.id] = (faixa.porObra[g.id] || 0) + item.saldo;
        if (item.b && item.b.id != null) faixa._cts.add(String(item.b.id));
      }
    });
    const agingOut = aging.map((f) => ({ rot: f.rot, ate: f.ate, valor: f.valor, contratos: f._cts.size, porObra: f.porObra }));
    Object.values(porObra).forEach((g) => {
      if (!g.ultima) { g.ateUltima = g.empresa; return; }
      g.ateUltima = 0;
    });
    this.visitarSaldos((item) => {
      const g = porObra[this.chaveObra(item.cc)];
      if (!g || !g.ultima) return;
      if (item.due && item.due <= g.ultima) g.ateUltima += item.saldo;
    });
    const obras = Object.values(porObra).sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR", { numeric: true }));
    let juridico = 0;
    let juridicoN = 0;
    this.listaCarteira().forEach((b) => {
      if (!this.tituloNoJuridico(b)) return;
      const med = this.medirTitulo(b);
      const aberto = (Number(med.aVencer) || 0) + (Number(med.vencido) || 0);
      if (aberto <= 0.009) return;
      juridico += aberto;
      juridicoN += 1;
    });
    const empresa = obras.reduce((s, o) => s + o.empresa, 0);
    const parceiro = obras.reduce((s, o) => s + o.parceiro, 0);
    const porAno = Object.values(anos).filter((a) => a.total > 0.009).sort((a, b) => a.ano.localeCompare(b.ano));
    return { ref, parceria, obras, meses: Object.values(meses), porAno, aging: agingOut, atraso, juridico, juridicoN, empresa, parceiro };
  },

  contratosPorObra() {
    const map = {};
    this.listaCarteira().forEach((b) => {
      const m = this.medirTitulo(b);
      const id = m.obra || "—";
      const g = map[id] || (map[id] = { id, nome: this.rotuloObra(id), ativos: 0, quitados: 0 });
      if (m.status === "Ativo") g.ativos += 1;
      else g.quitados += 1;
    });
    return Object.values(map).sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR", { numeric: true }));
  },

  pdfMoeda(v) {
    const n = Number(v) || 0;
    const neg = n < -0.004;
    return (neg ? "-" : "") + "R$ " + this.fmt(Math.abs(n));
  },

  pdfTema() {
    return {
      W: 297,
      H: 210,
      M: 12,
      VERDE: [16, 84, 54],         // #105436 Verde Moura Escuro
      VERDE2: [27, 130, 83],       // #1b8253 Verde Moura Claro
      VERDE_SUAVE: [236, 245, 240],
      LARANJA: [243, 112, 33],     // #f37021 Laranja Moura Sol
      CREME: [255, 247, 237],
      VERMELHO: [185, 28, 28],
      CINZA: [95, 114, 103],
      ARDOSIA: [148, 163, 184],
      BORDA: [218, 228, 222],
      FUNDO: [244, 247, 245],      // #f4f7f5 Fundo Suave
      ZEBRA: [247, 250, 248],
      TXT: [28, 46, 36]            // #1c2e24 Texto Legível
    };
  },

  pdfTextoSeguro(texto) {
    return String(texto == null ? "" : texto)
      .replace(/\u2192/g, "->")
      .replace(/\u2212/g, "-")
      .replace(/[\u2013\u2014]/g, "-")
      .replace(/\u2022/g, "·");
  },

  pdfTextoAjustado(doc, texto, maxW) {
    const t = this.pdfTextoSeguro(texto);
    if (doc.getTextWidth(t) <= maxW) return t;
    let s = t;
    while (s.length > 1 && doc.getTextWidth(s + "…") > maxW) s = s.slice(0, -1);
    return s + "…";
  },

  pdfDesenharCabecalho(doc, T, ctx, titulo) {
    const pg = doc.internal.getCurrentPageInfo().pageNumber;
    if (ctx.paginasComCab.has(pg)) return;
    ctx.paginasComCab.add(pg);
    doc.setFillColor(...T.VERDE);
    doc.rect(0, 0, T.W, 17, "F");
    doc.setFillColor(...T.LARANJA);
    doc.rect(0, 17, T.W, 1.1, "F");

    let leftX = T.M;
    if (ctx.logo && ctx.logo.dataUrl && typeof doc.addImage === "function") {
      try {
        const ext = String(ctx.logo.extension || "png").toUpperCase();
        doc.addImage(ctx.logo.dataUrl, ext === "JPG" ? "JPEG" : ext, T.M, 2.5, 12, 12);
        leftX = T.M + 15.5;
      } catch (e) {}
    }

    const rightW = 74;
    const maxTitW = Math.max(80, T.W - leftX - T.M - rightW);
    const titSafe = this.pdfTextoSeguro(titulo);
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    let titSize = 12.5;
    doc.setFontSize(titSize);
    while (titSize > 9.5 && doc.getTextWidth(titSafe) > maxTitW) {
      titSize -= 0.5;
      doc.setFontSize(titSize);
    }
    doc.text(this.pdfTextoAjustado(doc, titSafe, maxTitW), leftX, ctx.subtituloCab ? 8.2 : 10.6);
    if (ctx.subtituloCab) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.6);
      doc.setTextColor(214, 234, 223);
      doc.text(this.pdfTextoAjustado(doc, ctx.subtituloCab, maxTitW), leftX, 13.4);
    }

    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.6);
    doc.text(this.pdfTextoAjustado(doc, ctx.empresaTopo || "Moura Leite", rightW - 2), T.W - T.M, 6.8, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(226, 240, 232);
    if (ctx.empresaCnpj) {
      doc.text("CNPJ " + ctx.empresaCnpj, T.W - T.M, 10.9, { align: "right" });
      doc.setFontSize(6.8);
      doc.text("Moura Leite · gerado em " + ctx.hojeBr, T.W - T.M, 14.6, { align: "right" });
    } else {
      doc.text("Moura Leite · gerado em " + ctx.hojeBr, T.W - T.M, 12.2, { align: "right" });
    }

    doc.setTextColor(...T.CINZA);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.3);
    if (ctx.filtroLinha) {
      const filtro = doc.splitTextToSize(this.pdfTextoSeguro(ctx.filtroLinha), T.W - 2 * T.M);
      doc.text(filtro.slice(0, 2), T.M, 22.4);
    }
  },

  // Logo branco (para fundo verde) com a proporção real da imagem; null se não carregar.
  async pdfLogoBranco() {
    try {
      const res = await fetch("assets/marca/logo%20branca.png");
      if (!res.ok) return null;
      const blob = await res.blob();
      const dataUrl = await new Promise((ok, erro) => {
        const r = new FileReader();
        r.onload = () => ok(r.result);
        r.onerror = erro;
        r.readAsDataURL(blob);
      });
      // O arquivo original tem 2560 px; reduzido a 640 px de largura para não inchar o PDF.
      return await new Promise((ok) => {
        const img = new Image();
        img.onload = () => {
          const w = Math.min(640, img.naturalWidth);
          const h = Math.round(img.naturalHeight * (w / img.naturalWidth));
          const c = document.createElement("canvas");
          c.width = w;
          c.height = h;
          c.getContext("2d").drawImage(img, 0, 0, w, h);
          ok(w && h ? { dataUrl: c.toDataURL("image/png"), w, h } : null);
        };
        img.onerror = () => ok(null);
        img.src = dataUrl;
      });
    } catch (e) {
      return null;
    }
  },

  // Anel de percentual (fundo claro, arco verde no sentido horário a partir do topo, miolo branco e o número).
  pdfAnelPercentual(doc, T, cx, cy, r, pct, rotulo) {
    doc.setFillColor(231, 246, 238);
    doc.circle(cx, cy, r, "F");
    const frac = Math.max(0, Math.min(1, (Number(pct) || 0) / 100));
    if (frac >= 0.999) {
      doc.setFillColor(...T.VERDE);
      doc.circle(cx, cy, r, "F");
    } else if (frac > 0.001) {
      const passos = Math.max(6, Math.ceil(frac * 72));
      const pts = [[cx, cy]];
      for (let i = 0; i <= passos; i++) {
        const a = -Math.PI / 2 + (2 * Math.PI * frac * i) / passos;
        pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
      }
      const rel = [];
      for (let i = 1; i < pts.length; i++) rel.push([pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]]);
      doc.setFillColor(...T.VERDE);
      doc.lines(rel, cx, cy, [1, 1], "F", true);
    }
    doc.setFillColor(255, 255, 255);
    doc.circle(cx, cy, r * 0.74, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(rotulo.length > 4 ? 6.2 : 7.4);
    doc.setTextColor(...T.VERDE);
    doc.text(rotulo, cx, cy + 0.9, { align: "center" });
  },

  // Capa do arquivo (01 Identificação): página em retrato com coluna verde à esquerda (competência,
  // período e data do repasse) e, à direita, empresa, empreendimentos, total de lotes e quadro societário.
  // É desenhada por último e movida para a página 1.
  async pdfDesenharCapa(doc, T, d, fmtPctCurto) {
    const W = 210;
    const H = 297;
    const ESCURO = [12, 61, 40];
    const seguro = (t) => this.pdfTextoSeguro(t);
    // Nomes do Sienge vêm em maiúsculas: na capa ficam com iniciais maiúsculas (siglas como LTDA viram Ltda).
    const MINUSC = new Set(["de", "da", "do", "das", "dos", "e", "em", "a", "o"]);
    // Numerais romanos (III) e siglas curtas (PRF, OCA, S/A) continuam em maiúsculas.
    const titulo1 = (t) => String(t || "").toLowerCase().split(/(\s+)/).map((p, i) => {
      if (/^\s*$/.test(p)) return p;
      if (i > 0 && MINUSC.has(p)) return p;
      if (/^[ivx]+$/.test(p) || (p.replace(/[^\p{L}]/gu, "").length <= 3 && /\p{L}/u.test(p))) return p.toUpperCase();
      return p.replace(/^(\p{L})/u, (m) => m.toUpperCase());
    }).join("");
    doc.addPage("a4", "portrait");
    const pagCapa = doc.getNumberOfPages();

    // Coluna lateral
    const LW = 66;
    doc.setFillColor(...ESCURO);
    doc.rect(0, 0, LW, H, "F");
    doc.setFillColor(...T.LARANJA);
    doc.rect(LW, 0, 1.4, H, "F");

    const logo = await this.pdfLogoBranco();
    if (logo) {
      // Cabe numa caixa de 40 x 16 mm, mantendo a proporção.
      const esc = Math.min(40 / logo.w, 16 / logo.h);
      try { doc.addImage(logo.dataUrl, "PNG", 9, 14, logo.w * esc, logo.h * esc, "logo-branco-capa", "FAST"); } catch (e) {}
    } else {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(13);
      doc.setTextColor(255, 255, 255);
      doc.text("MOURA LEITE", 9, 22);
    }

    const LX = 9;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.8);
    doc.setTextColor(134, 239, 172);
    doc.text("COMPETÊNCIA", LX, 58, { charSpace: 0.6 });
    const ini = String(d.per.start || "");
    const fim = String(d.per.end || "");
    const MESES = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];
    let yLado;
    if (/^\d{4}-\d{2}/.test(ini) && ini.slice(0, 7) === fim.slice(0, 7)) {
      doc.setFontSize(36);
      doc.setTextColor(255, 255, 255);
      doc.text(MESES[Number(ini.slice(5, 7)) - 1] || "", LX, 72.5);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(15);
      doc.setTextColor(187, 247, 208);
      doc.text(ini.slice(0, 4), LX, 81, { charSpace: 2.2 });
      yLado = 91;
    } else {
      doc.setFontSize(15);
      doc.setTextColor(255, 255, 255);
      const ls = doc.splitTextToSize(seguro(d.per.label), LW - 2 * LX);
      doc.text(ls, LX, 67);
      yLado = 67 + ls.length * 6.5 + 4;
    }
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(209, 250, 229);
    doc.text("Período apurado", LX, yLado);
    doc.setFont("helvetica", "bold");
    doc.text(`${this.dataBr(d.per.start)} a ${this.dataBr(d.per.end)}`, LX, yLado + 4.4);

    if (d.dataRepasse) {
      const bx = LX;
      const bw = LW - 2 * LX;
      const bh = 22;
      const by = H - 22 - bh;
      doc.setFillColor(...T.LARANJA);
      doc.roundedRect(bx, by, bw, bh, 2.5, 2.5, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.6);
      doc.setTextColor(255, 247, 237);
      doc.text("DATA DO REPASSE", bx + 4, by + 7.5, { charSpace: 0.5 });
      doc.setFontSize(18);
      doc.setTextColor(255, 255, 255);
      doc.text(this.dataBr(d.dataRepasse), bx + 4, by + 16.8);
    }

    // Lado direito
    const X = LW + 14;
    const RW = W - X - 14;
    let y = 26;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(...T.LARANJA);
    doc.text(d.temPart ? "FECHAMENTO DA PARCERIA" : "PRESTAÇÃO DE CONTAS", X, y, { charSpace: 1 });
    y += 11;
    doc.setFontSize(20);
    doc.setTextColor(...ESCURO);
    const nome = doc.splitTextToSize(seguro(titulo1(d.empresaSemNum || d.empresa || d.parceiro || "-")), RW).slice(0, 3);
    doc.text(nome, X, y, { lineHeightFactor: 1.2 });
    y += (nome.length - 1) * 8.5 + 6.5;
    if (d.empresaCnpj) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(100, 116, 139);
      doc.text("CNPJ " + d.empresaCnpj, X, y);
    }
    y += 4;

    const titulo = (txt) => {
      y += 12;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.4);
      doc.setTextColor(...T.VERDE);
      doc.text(txt, X, y, { charSpace: 1 });
      const fimTxt = X + doc.getTextWidth(txt) + txt.length * 1 + 3;
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.3);
      doc.line(fimTxt, y - 1.1, X + RW, y - 1.1);
      y += 6;
    };

    // Empreendimentos (cidade em cima, nome embaixo), em duas colunas
    const obras = (d.obrasNomes || []).slice(0, 12);
    if (obras.length) {
      titulo("EMPREENDIMENTOS");
      const colW = (RW - 6) / 2;
      obras.forEach((o, i) => {
        const partes = String(o).split(/\s+-\s+/);
        const cidade = partes.length > 1 ? partes[0] : "";
        const nomeObra = partes.length > 1 ? partes.slice(1).join(" - ") : String(o);
        const cx = X + (i % 2) * (colW + 6);
        const cy = y + Math.floor(i / 2) * 11;
        doc.setFillColor(...T.VERDE);
        doc.rect(cx, cy, 0.8, 8.4, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(6.3);
        doc.setTextColor(148, 163, 184);
        if (cidade) doc.text(this.pdfTextoAjustado(doc, cidade, colW - 4), cx + 3, cy + 3, { charSpace: 0.4 });
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.6);
        doc.setTextColor(...T.TXT);
        doc.text(this.pdfTextoAjustado(doc, titulo1(nomeObra), colW - 4), cx + 3, cy + (cidade ? 7.2 : 5.2));
      });
      y += Math.ceil(obras.length / 2) * 11 - 3;
    }

    // Total de lotes (e a divisão da parceria, quando houver)
    const lotes = d.est && d.est.tot ? Number(d.est.tot.total) || 0 : 0;
    if (lotes) {
      titulo("TOTAL DE LOTES");
      y += 7;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(30);
      doc.setTextColor(...T.VERDE);
      const n = lotes.toLocaleString("pt-BR");
      doc.text(n, X, y);
      const nw = doc.getTextWidth(n);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(100, 116, 139);
      doc.text("unidades na parceria", X + nw + 3, y);
      y += 1;
    }
    if (d.temPart && d.terrPct > 0) {
      y += 6;
      doc.setFontSize(8.4);
      doc.setTextColor(100, 116, 139);
      doc.text(`Participação: parceiro ${fmtPctCurto(d.terrPct)}% · empreendedor ${fmtPctCurto(100 - d.terrPct)}%`, X, y);
    }
    if (d.creditorInfo) {
      titulo("TERRENISTA / CREDOR");
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(...T.TXT);
      doc.text(this.pdfTextoAjustado(doc, titulo1(d.creditorInfo.nome) + (d.creditorInfo.doc ? " · " + d.creditorInfo.doc : ""), RW), X, y);
      y += 1;
    }

    // Quadro societário com anel de percentual por sócio
    const socios = d.sociosInfo || [];
    if (socios.length) {
      titulo("QUADRO SOCIETÁRIO");
      const limite = H - 30;
      const passo = Math.max(8, Math.min(13, (limite - y) / socios.length));
      const r = Math.min(5.6, passo * 0.43);
      socios.forEach((s, i) => {
        const cy = y + i * passo + passo / 2 - 1;
        if (cy + r > limite + 4) return;
        this.pdfAnelPercentual(doc, T, X + r, cy, r, s.pct, fmtPctCurto(s.pct) + "%");
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.8);
        doc.setTextColor(...T.TXT);
        doc.text(this.pdfTextoAjustado(doc, titulo1(s.nome), RW - 2 * r - 6), X + 2 * r + 5, cy + 1.2);
        if (i < socios.length - 1) {
          doc.setDrawColor(241, 245, 249);
          doc.setLineWidth(0.3);
          doc.line(X, cy + passo / 2, X + RW, cy + passo / 2);
        }
      });
    }

    // Rodapé da capa
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.4);
    doc.setTextColor(148, 163, 184);
    doc.text("Moura Leite · Relatório de fechamento mensal", X, H - 14);
    doc.text("Emitido em " + d.hojeBr, X + RW, H - 14, { align: "right" });

    doc.movePage(pagCapa, 1);
  },

  pdfSecao(doc, T, num, titulo, y) {
    const nStr = num ? String(num).padStart(2, "0") + " " : "";
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.2);
    let x = T.M;
    if (nStr) {
      doc.setTextColor(...T.LARANJA);
      doc.text(nStr, x, y);
      x += doc.getTextWidth(nStr);
    }
    doc.setTextColor(...T.VERDE);
    doc.text(this.pdfTextoAjustado(doc, titulo, T.W - x - T.M), x, y);
    doc.setDrawColor(...T.BORDA);
    doc.line(T.M, y + 1.6, T.W - T.M, y + 1.6);
  },

  // Quadro "Resumo do Período": linhas de indicadores (título, valor grande e uma linha de apoio).
  // Cada linha ocupa a largura toda; com `ops`, desenha os sinais da conta (ex.: - e =) entre os quadros.
  // Devolve a altura total desenhada.
  // Resumo do Período numa linha só: rótulos de grupo em cima, cartões altos com valor grande e os sinais
  // da conta (+ - =) entre eles. Cartão com `det` lista as parcelas (ex.: retenção). Devolve a altura usada.
  pdfDesenharResumoLinha(doc, T, y, itens, ops, grupos) {
    const larg = T.W - 2 * T.M;
    const gap = 8;
    const n = itens.length;
    const w = (larg - gap * (n - 1)) / n;
    const h = 30;
    const xDe = (i) => T.M + i * (w + gap);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.6);
    doc.setTextColor(...T.ARDOSIA);
    (grupos || []).forEach((g) => {
      const x0 = xDe(g.de);
      const x1 = xDe(g.ate) + w;
      const txt = String(g.rot || "").toUpperCase();
      doc.text(this.pdfTextoAjustado(doc, txt, x1 - x0), g.de === 0 ? x0 : (x0 + x1) / 2, y + 2, { align: g.de === 0 ? "left" : "center", charSpace: 0.3 });
    });
    const yy = y + 4;
    itens.forEach((it, i) => {
      const x = xDe(i);
      doc.setDrawColor(...T.BORDA);
      doc.setLineWidth(0.25);
      doc.setFillColor(...(it.destaque ? T.VERDE_SUAVE : [255, 255, 255]));
      doc.roundedRect(x, yy, w, h, 1.4, 1.4, "FD");
      doc.setFillColor(...(it.destaque ? T.VERDE : (it.borda || T.LARANJA)));
      doc.rect(x, yy + 0.6, 1.2, h - 1.2, "F");
      const tx = x + 5;
      const tw = w - 8;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.4);
      doc.setTextColor(...T.CINZA);
      doc.text(this.pdfTextoAjustado(doc, String(it.tit || "").toUpperCase(), tw), tx, yy + 7);
      let fs = 15;
      doc.setFontSize(fs);
      while (fs > 10 && doc.getTextWidth(it.val) > tw) {
        fs -= 0.5;
        doc.setFontSize(fs);
      }
      doc.setTextColor(...(it.cor || T.TXT));
      doc.text(it.val, tx, yy + 15);
      if (it.det && it.det.length) {
        doc.setDrawColor(254, 215, 170);
        doc.setLineDashPattern([0.8, 0.6], 0);
        doc.line(tx, yy + 18, x + w - 3, yy + 18);
        doc.setLineDashPattern([], 0);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.6);
        doc.setTextColor(...T.TXT);
        it.det.forEach((dt, k) => {
          const yl = yy + 21.6 + k * 3.2;
          doc.setFont("helvetica", "bold");
          const wVal = doc.getTextWidth(dt.val);
          doc.setFont("helvetica", "normal");
          doc.text(this.pdfTextoAjustado(doc, this.pdfTextoSeguro(dt.rot), x + w - 3 - wVal - 2 - tx), tx, yl);
          doc.setFont("helvetica", "bold");
          doc.text(dt.val, x + w - 3, yl, { align: "right" });
          doc.setFont("helvetica", "normal");
        });
      } else if (it.sub) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7);
        doc.setTextColor(...T.CINZA);
        const ls = doc.splitTextToSize(this.pdfTextoSeguro(it.sub), tw).slice(0, 2);
        doc.text(ls, tx, yy + 20.5);
      }
      if (ops && ops[i] && i < n - 1) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(17);
        doc.setTextColor(...T.CINZA);
        doc.text(ops[i], x + w + gap / 2, yy + h / 2 + 2, { align: "center" });
      }
    });
    doc.setLineWidth(0.2);
    return 4 + h;
  },

  // Sócios: rosca à esquerda (fatias pela participação no valor, total no meio) e legenda à direita com
  // cor, nome, percentual e valor de cada um, fechando numa faixa verde de total.
  pdfDesenharSociosRosca(doc, T, y, socios, totVal, totPct, fmtPctCurto) {
    const CORES = [T.VERDE, [47, 138, 95], T.LARANJA, [253, 186, 116], [15, 118, 110], [180, 83, 9], [20, 83, 45], [154, 52, 18], [100, 116, 139], [134, 239, 172]];
    const disponivel = T.H - 14 - y;
    const r = Math.max(18, Math.min(31, (disponivel - 6) / 2));
    const cx = T.M + 4 + r;
    const cy = y + 4 + r;
    let ang = -Math.PI / 2;
    socios.forEach((s, i) => {
      const frac = (Number(s.valor) || 0) / totVal;
      if (frac <= 0) return;
      const passos = Math.max(4, Math.ceil(frac * 120));
      const pts = [[cx, cy]];
      for (let k = 0; k <= passos; k++) {
        const a = ang + (2 * Math.PI * frac * k) / passos;
        pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
      }
      const rel = [];
      for (let k = 1; k < pts.length; k++) rel.push([pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]]);
      const cor = CORES[i % CORES.length];
      doc.setFillColor(...cor);
      doc.setDrawColor(...cor);
      doc.lines(rel, cx, cy, [1, 1], "FD", true);
      ang += 2 * Math.PI * frac;
    });
    doc.setFillColor(255, 255, 255);
    doc.circle(cx, cy, r * 0.63, "F");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...T.ARDOSIA);
    doc.text("A DISTRIBUIR", cx, cy - 2, { align: "center", charSpace: 0.3 });
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(...T.VERDE);
    doc.text(this.pdfMoeda(totVal), cx, cy + 4, { align: "center" });

    const lx = cx + r + 22;
    const lw = T.W - T.M - lx;
    const linhas = socios.length + 1;
    const passo = Math.max(7, Math.min(12, (2 * r + 4) / linhas));
    let yl = cy - (linhas * passo) / 2 + passo / 2;
    socios.forEach((s, i) => {
      const cor = CORES[i % CORES.length];
      doc.setFillColor(...cor);
      doc.roundedRect(lx, yl - 3.2, 4, 4, 0.8, 0.8, "F");
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(...T.TXT);
      doc.text(this.pdfTextoAjustado(doc, this.pdfTextoSeguro(s.nome), lw - 70), lx + 7, yl);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.4);
      doc.setTextColor(...T.CINZA);
      doc.text(fmtPctCurto(s.pct) + "%", lx + lw - 44, yl, { align: "right" });
      doc.setFontSize(12.5);
      doc.setTextColor(...T.VERDE);
      doc.text(this.pdfMoeda(s.valor), lx + lw - 2, yl + 0.4, { align: "right" });
      doc.setDrawColor(238, 242, 239);
      doc.setLineWidth(0.3);
      doc.line(lx, yl + passo / 2, lx + lw, yl + passo / 2);
      yl += passo;
    });
    const hT = Math.min(9, passo);
    doc.setFillColor(...T.VERDE2);
    doc.roundedRect(lx, yl - hT / 2 - 1, lw, hT, 1.4, 1.4, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(255, 255, 255);
    doc.text("Total", lx + 5, yl + 0.6);
    doc.setFontSize(8.4);
    doc.text(fmtPctCurto(totPct) + "%", lx + lw - 44, yl + 0.6, { align: "right" });
    doc.setFontSize(12.5);
    doc.text(this.pdfMoeda(totVal), lx + lw - 2, yl + 1, { align: "right" });
    doc.setLineWidth(0.2);
    return 2 * r + 8;
  },

  pdfDesenharResumoPeriodo(doc, T, y, linhas) {
    const h = 18.5;
    const gapV = 3;
    const larg = T.W - 2 * T.M;
    linhas.forEach((linha, li) => {
      const itens = linha.itens || [];
      const ops = linha.ops || [];
      const gap = ops.length ? 9 : 3;
      const w = (larg - gap * (itens.length - 1)) / itens.length;
      const yy = y + li * (h + gapV);
      itens.forEach((it, i) => {
        const x = T.M + i * (w + gap);
        doc.setDrawColor(...T.BORDA);
        doc.setLineWidth(0.25);
        doc.setFillColor(...(it.destaque ? T.VERDE_SUAVE : [255, 255, 255]));
        doc.roundedRect(x, yy, w, h, 1.2, 1.2, "FD");
        doc.setFillColor(...(it.destaque ? T.VERDE : T.LARANJA));
        doc.rect(x, yy + 0.6, 1.1, h - 1.2, "F");
        const tx = x + 5;
        const tw = w - 8;
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(...T.CINZA);
        doc.text(this.pdfTextoAjustado(doc, String(it.tit || "").toUpperCase(), tw), tx, yy + 5);
        doc.setFontSize(13);
        doc.setTextColor(...(it.cor || T.TXT));
        doc.text(this.pdfTextoAjustado(doc, it.val, tw), tx, yy + 11.4);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.2);
        doc.setTextColor(...T.CINZA);
        doc.text(this.pdfTextoAjustado(doc, it.sub || "", tw), tx, yy + 15.8);
        if (ops[i] && i < itens.length - 1) {
          doc.setFont("helvetica", "bold");
          doc.setFontSize(15);
          doc.setTextColor(...T.CINZA);
          doc.text(ops[i], x + w + gap / 2, yy + h / 2 + 1.8, { align: "center" });
        }
      });
    });
    doc.setLineWidth(0.2);
    return linhas.length * h + (linhas.length - 1) * gapV;
  },

  pdfDesenharCartao(doc, T, x, y, cw, ch, c) {
    doc.setDrawColor(...T.BORDA);
    doc.setFillColor(...(c.highlight ? T.CREME : [255, 255, 255]));
    doc.roundedRect(x, y, cw, ch, 2, 2, "FD");
    doc.setFillColor(...(c.highlight ? T.LARANJA : T.VERDE));
    doc.rect(x, y, cw, 1.4, "F");

    doc.setTextColor(...(c.highlight ? T.LARANJA : T.VERDE));
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.2);
    doc.text(this.pdfTextoAjustado(doc, c.tit, cw - 10), x + 5, y + 7.2);

    doc.setTextColor(...T.CINZA);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.8);
    doc.text(this.pdfTextoAjustado(doc, c.sub, cw - 10), x + 5, y + 11.4);

    let heroSize = 16.5;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(heroSize);
    while (heroSize > 11 && doc.getTextWidth(c.hero) > cw - 10) {
      heroSize -= 1;
      doc.setFontSize(heroSize);
    }
    doc.setTextColor(...(c.heroCor || T.TXT));
    doc.text(c.hero, x + 5, y + 20.4);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(...T.CINZA);
    doc.text(this.pdfTextoAjustado(doc, c.heroSub, cw - 10), x + 5, y + 24.8);

    let yy = y + 31.8;
    (c.linhas || []).forEach(([rot, val, forte, corVal]) => {
      doc.setFont("helvetica", forte ? "bold" : "normal");
      doc.setFontSize(7.6);
      const valStr = String(val);
      const valW = doc.getTextWidth(valStr);
      doc.setTextColor(...T.TXT);
      doc.text(this.pdfTextoAjustado(doc, rot, cw - 13 - valW), x + 5, yy);
      doc.setTextColor(...(corVal || T.TXT));
      doc.text(valStr, x + cw - 5, yy, { align: "right" });
      if (forte) {
        doc.setDrawColor(...T.BORDA);
        doc.line(x + 5, yy - 3.3, x + cw - 5, yy - 3.3);
      }
      yy += 4.7;
    });

    yy += 1.0;
    const segs = (c.barra || []).filter((s) => (Number(s.val) || 0) >= 0);
    const tot = segs.reduce((s, item) => s + (Number(item.val) || 0), 0);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.6);
    doc.setTextColor(...T.TXT);
    doc.text(c.barraTit || "", x + 5, yy);
    yy += 2.2;

    const bw = cw - 10;
    let bx = x + 5;
    if (tot > 0) {
      segs.forEach((s) => {
        const w = (s.val / tot) * bw;
        if (w > 0.2) {
          doc.setFillColor(...s.cor);
          doc.rect(bx, yy, w, 3.6, "F");
          bx += w;
        }
      });
    } else {
      doc.setFillColor(241, 245, 249);
      doc.rect(x + 5, yy, bw, 3.6, "F");
    }
    yy += 7.4;

    const pc = (v) => (tot ? ((v / tot) * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%" : "0,0%");
    segs.slice(0, 2).forEach((s) => {
      doc.setFillColor(...s.cor);
      doc.rect(x + 5, yy - 2.3, 2.3, 2.3, "F");
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.3);
      doc.setTextColor(...T.TXT);
      doc.text(s.label + "  " + pc(s.val), x + 9, yy);
      doc.text(s.txtVal || this.fmt(s.val), x + cw - 5, yy, { align: "right" });
      yy += 4.2;
    });

    doc.setTextColor(...T.CINZA);
    doc.setFontSize(6.7);
    doc.text(this.pdfTextoAjustado(doc, c.rodape || "", cw - 10), x + 5, y + ch - 3.2);
  },

  pdfDesenharGraficoMensal(doc, T, dados, gyOpt) {
    const gx = T.M;
    const gy = gyOpt != null ? gyOpt : 138;
    const gw = T.W - 2 * T.M;
    const gh = Math.max(26, T.H - gy - 15);
    const base = gy + gh;
    const meses = (dados.cart.meses || []);
    const temCarteira = meses.some((m) => (Number(m.empresa) || 0) > 0.009);
    const parceria = dados.cart.parceria;

    if (temCarteira) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(...T.VERDE);
      doc.text("Recebimentos previstos · próximos 12 meses", gx, gy);

      const maxV = Math.max(1, ...meses.map((m) => Number(m.empresa) || 0));
      const emMi = maxV >= 1e6;
      const div = emMi ? 1e6 : 1e3;
      const casas = emMi ? 2 : 1;
      const slot = gw / Math.max(1, meses.length);

      meses.forEach((m, i) => {
        const total = Number(m.empresa) || 0;
        const parc = parceria ? Math.min(total, Number(m.parceiro) || 0) : 0;
        const emp = Math.max(0, total - parc);
        const bx = gx + i * slot + slot * 0.18;
        const bw = slot * 0.64;
        let topo = base;
        const segmentos = parceria ? [[parc, T.LARANJA], [emp, T.VERDE2]] : [[total, T.VERDE2]];
        segmentos.forEach(([v, cor]) => {
          const h = (v / maxV) * (gh - 9);
          if (h > 0.1) {
            doc.setFillColor(...cor);
            doc.rect(bx, topo - h, bw, h, "F");
            topo -= h;
          }
        });
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.2);
        doc.setTextColor(...T.TXT);
        if (total > 0.009) {
          const lbl = (total / div).toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
          doc.text(lbl, bx + bw / 2, topo - 1.2, { align: "center" });
        }
        doc.setTextColor(...T.CINZA);
        doc.text(m.rotulo || "", bx + bw / 2, base + 3.6, { align: "center" });
      });

      doc.setDrawColor(203, 213, 225);
      doc.line(gx, base, gx + gw, base);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(...T.TXT);
      let xr = gx + gw;
      const itemLeg = (rot, cor) => {
        xr -= doc.getTextWidth(rot);
        doc.text(rot, xr, gy);
        xr -= 3.4;
        doc.setFillColor(...cor);
        doc.rect(xr, gy - 2.4, 2.5, 2.5, "F");
        xr -= 5;
      };
      if (parceria) {
        itemLeg("Demais (empreendimento)", T.VERDE2);
        itemLeg("Parcela do parceiro", T.LARANJA);
      } else {
        itemLeg("A receber previsto", T.VERDE2);
      }
      doc.setFontSize(6.5);
      doc.setTextColor(...T.CINZA);
      doc.text(emMi ? "valores em R$ milhões" : "valores em R$ mil", xr, gy, { align: "right" });
      return;
    }

    // Fallback quando não há parcelas futuras na carteira: Entradas × Saídas por empreendimento
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(...T.VERDE);
    doc.text("Movimentação no mês por empreendimento", gx, gy);

    const obras = (dados.caixa.obras || []).slice(0, 10);
    if (!obras.length) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(...T.CINZA);
      doc.text("Sem movimentações ou parcelas futuras para exibir no gráfico.", gx, gy + 12);
      return;
    }
    const maxO = Math.max(1, ...obras.flatMap((o) => [Math.max(0, o.recebidos), Math.max(0, o.pagos)]));
    const emMi = maxO >= 1e6;
    const div = emMi ? 1e6 : 1e3;
    const slot = gw / Math.max(1, obras.length);
    obras.forEach((o, i) => {
      const cx = gx + i * slot + slot * 0.16;
      const bw = Math.min(18, slot * 0.3);
      const hIn = (Math.max(0, o.recebidos) / maxO) * (gh - 9);
      const hOut = (Math.max(0, o.pagos) / maxO) * (gh - 9);
      if (hIn > 0.1) { doc.setFillColor(...T.VERDE2); doc.rect(cx, base - hIn, bw, hIn, "F"); }
      if (hOut > 0.1) { doc.setFillColor(...T.LARANJA); doc.rect(cx + bw + 1.5, base - hOut, bw, hOut, "F"); }
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6);
      doc.setTextColor(...T.TXT);
      if (o.recebidos > 0.5) doc.text((o.recebidos / div).toLocaleString("pt-BR", { maximumFractionDigits: 1 }), cx + bw / 2, base - hIn - 1, { align: "center" });
      if (o.pagos > 0.5) doc.text((o.pagos / div).toLocaleString("pt-BR", { maximumFractionDigits: 1 }), cx + bw * 1.5 + 1.5, base - hOut - 1, { align: "center" });
      doc.setTextColor(...T.CINZA);
      doc.text(this.pdfTextoAjustado(doc, o.nome, slot - 2), cx + bw, base + 3.6, { align: "center" });
    });
    doc.setDrawColor(203, 213, 225);
    doc.line(gx, base, gx + gw, base);
  },

  pdfDesenharAging(doc, T, x, y, w, aging, ref) {
    const total = aging.reduce((s, f) => s + (Number(f.valor) || 0), 0);
    const max = Math.max(1, ...aging.map((f) => Number(f.valor) || 0));
    const h = 11 + aging.length * 6.5 + 3;
    doc.setDrawColor(...T.BORDA);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(x, y, w, h, 2, 2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.setTextColor(...T.VERDE);
    doc.text("Aging do atraso (posição " + this.dataBr(ref) + ")", x + 4, y + 6);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...T.CINZA);
    doc.text("Total vencido: " + this.pdfMoeda(total), x + w - 4, y + 6, { align: "right" });

    let yy = y + 12.5;
    const lblW = 28;
    const valW = 36;
    const barMax = Math.max(20, w - 8 - lblW - valW - 4);
    aging.forEach((f) => {
      const v = Number(f.valor) || 0;
      const pct = total > 0 ? ((v / total) * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%" : "0,0%";
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.2);
      doc.setTextColor(...T.TXT);
      doc.text(f.rot, x + 4, yy);
      doc.setFillColor(241, 245, 249);
      doc.roundedRect(x + 4 + lblW, yy - 2.7, barMax, 3.2, 0.8, 0.8, "F");
      const bw = v > 0 ? Math.max(1.2, (v / max) * barMax) : 0;
      if (bw > 0) {
        doc.setFillColor(...T.VERMELHO);
        doc.roundedRect(x + 4 + lblW, yy - 2.7, bw, 3.2, 0.8, 0.8, "F");
      }
      doc.setFont("helvetica", "bold");
      doc.text(this.fmt(v) + " (" + pct + ")", x + w - 4, yy, { align: "right" });
      yy += 6.5;
    });
    return y + h;
  },

  /** Uma cor fixa por empreendimento (mesma em todos os gráficos da carteira). */
  pdfCoresObras(T, obras) {
    const paleta = [T.VERDE2, T.LARANJA, T.VERDE, [250, 176, 110], T.ARDOSIA, [110, 178, 140], [200, 80, 20], [70, 90, 80]];
    const mapa = {};
    (obras || []).forEach((o, i) => {
      const cor = paleta[i % paleta.length];
      mapa["id:" + this.chaveObra(o.id)] = cor;
      mapa["nome:" + this.pdfNomeCurtoObra(o.nome)] = cor;
    });
    return (o) => mapa["id:" + this.chaveObra(o && o.id)] || mapa["nome:" + this.pdfNomeCurtoObra(o && o.nome)] || T.ARDOSIA;
  },

  pdfNomeCurtoObra(nome) {
    const partes = String(nome || "").split(" - ").map((t) => t.trim()).filter(Boolean);
    return partes.length ? partes[partes.length - 1] : String(nome || "-");
  },

  /** Valor curto para gráficos: 1,444 Mi / 36,2 mil. */
  pdfValorCurto(v) {
    const n = Number(v) || 0;
    if (Math.abs(n) >= 1e6) return (n / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + " Mi";
    return (n / 1e3).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " mil";
  },

  /** Cartão com título, rosca por empreendimento (total no miolo) e legenda com valor e %. */
  pdfCartaoRosca(doc, T, x, y, w, h, titulo, itens, centro, sub, fmtV) {
    doc.setDrawColor(...T.BORDA);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(x, y, w, h, 2, 2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.setTextColor(...T.VERDE);
    doc.text(titulo, x + 4, y + 6);
    const R = Math.min(16, (h - 14) / 2);
    const r = R * 0.64;
    const ccx = x + 6 + R;
    const ccy = y + 9 + (h - 9) / 2;
    this.pdfRosca(doc, ccx, ccy, R, r, itens.map((it) => ({ v: it.v, cor: it.cor })));
    doc.setFont("helvetica", "bold");
    doc.setFontSize(centro.length > 9 ? 7.6 : 9.5);
    doc.setTextColor(...T.TXT);
    doc.text(centro, ccx, ccy + 0.8, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(5.8);
    doc.setTextColor(...T.CINZA);
    doc.text(sub, ccx, ccy + 3.8, { align: "center" });
    const tot = itens.reduce((a, it) => a + (Number(it.v) || 0), 0);
    const lx = ccx + R + 6;
    const rx = x + w - 4;
    const passo = 5.4;
    let ly = ccy - ((itens.length - 1) * passo) / 2 + 1;
    itens.forEach((it) => {
      const pct = tot > 0 ? Math.round(((Number(it.v) || 0) * 100) / tot) + "%" : "0%";
      const val = fmtV(it.v) + " (" + pct + ")";
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7);
      const wVal = doc.getTextWidth(val);
      doc.setFillColor(...it.cor);
      doc.rect(lx, ly - 2.3, 2.5, 2.5, "F");
      doc.setFont("helvetica", "normal");
      doc.setTextColor(...T.TXT);
      doc.text(this.pdfTextoAjustado(doc, it.rot, Math.max(10, rx - wVal - 3 - (lx + 3.8))), lx + 3.8, ly);
      doc.setFont("helvetica", "bold");
      doc.text(val, rx, ly, { align: "right" });
      ly += passo;
    });
    return y + h;
  },

  /** Cartão de barras horizontais empilhadas por empreendimento (uma barra por faixa). */
  pdfCartaoBarrasFaixa(doc, T, x, y, w, h, titulo, faixas, obras, corDe) {
    doc.setDrawColor(...T.BORDA);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(x, y, w, h, 2, 2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.setTextColor(...T.VERDE);
    doc.text(titulo, x + 4, y + 6);
    const lista = faixas.filter((f) => (Number(f.valor) || 0) > 0.009);
    const max = Math.max(1, ...lista.map((f) => Number(f.valor) || 0));
    const lblW = 28;
    const valW = 34;
    const barMax = Math.max(20, w - 8 - lblW - valW - 3);
    // legenda no rodapé
    const usadas = obras.filter((o) => lista.some((f) => (f.porObra[o.id] || 0) > 0.009));
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.6);
    let xl = x + 4;
    const yl = y + h - 3.5;
    usadas.forEach((o) => {
      const rot = this.pdfTextoSeguro(this.pdfNomeCurtoObra(o.nome));
      doc.setFillColor(...corDe(o));
      doc.rect(xl, yl - 2.2, 2.4, 2.4, "F");
      doc.setTextColor(...T.TXT);
      doc.text(rot, xl + 3.4, yl);
      xl += 3.4 + doc.getTextWidth(rot) + 5;
    });
    if (!lista.length) {
      doc.setFontSize(7.2);
      doc.setTextColor(...T.CINZA);
      doc.text("Sem parcelas em atraso.", x + 4, y + 14);
      return y + h;
    }
    const area = h - 9 - 8;
    const passo = Math.min(8, area / lista.length);
    const bh = Math.min(5, passo * 0.68);
    let yy = y + 10 + (area - passo * lista.length) / 2;
    lista.forEach((f) => {
      const cy = yy + passo / 2;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7);
      doc.setTextColor(...T.TXT);
      doc.text(f.rot, x + 4 + lblW - 2, cy + 1, { align: "right" });
      let bx = x + 4 + lblW;
      usadas.forEach((o) => {
        const v = f.porObra[o.id] || 0;
        if (v <= 0.009) return;
        const bw = (v / max) * barMax;
        doc.setFillColor(...corDe(o));
        doc.rect(bx, cy - bh / 2, bw, bh, "F");
        bx += bw;
      });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.8);
      doc.setTextColor(...T.CINZA);
      doc.text(this.pdfValorCurto(f.valor) + " · " + (f.contratos || 0) + " ct.", bx + 1.8, cy + 1);
      yy += passo;
    });
    return y + h;
  },

  /** Barras empilhadas: saldo a receber por ano de vencimento, uma cor por empreendimento. */
  pdfDesenharCarteiraTempo(doc, T, x, y, w, h, porAno, obras) {
    if (!porAno || !porAno.length) return y;
    const corDe = this.pdfCoresObras(T, obras);
    const lista = (obras || []).filter((o) => porAno.some((a) => (a.porObra[o.id] || 0) > 0.009));
    const curto = (nome) => {
      const partes = String(nome || "").split(" - ").map((t) => t.trim()).filter(Boolean);
      return partes.length ? partes[partes.length - 1] : String(nome || "-");
    };
    const max = Math.max(...porAno.map((a) => a.total), 1);
    const emMi = max >= 1e6;
    const rotVal = (v) => emMi
      ? (v / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + " Mi"
      : (v / 1e3).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " mil";

    doc.setDrawColor(...T.BORDA);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(x, y, w, h, 2, 2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.setTextColor(...T.VERDE);
    doc.text("Distribuição da carteira no tempo (saldo a receber por ano)", x + 4, y + 6);

    // legenda (pode quebrar em mais de uma linha)
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.6);
    const itens = lista.map((o) => ({ rot: this.pdfTextoSeguro(curto(o.nome)), cor: corDe(o) }));
    const linhasLeg = [[]];
    let larg = 0;
    itens.forEach((it) => {
      const wi = 3.4 + doc.getTextWidth(it.rot) + 5;
      if (larg + wi > w - 8 && linhasLeg[linhasLeg.length - 1].length) { linhasLeg.push([]); larg = 0; }
      linhasLeg[linhasLeg.length - 1].push(it);
      larg += wi;
    });
    const hLeg = linhasLeg.length * 4;
    let yl = y + h - 3 - hLeg + 3;
    linhasLeg.forEach((ln) => {
      const tot = ln.reduce((a, it) => a + 3.4 + doc.getTextWidth(it.rot) + 5, 0) - 5;
      let xl = x + (w - tot) / 2;
      ln.forEach((it) => {
        doc.setFillColor(...it.cor);
        doc.rect(xl, yl - 2.2, 2.4, 2.4, "F");
        doc.setTextColor(...T.TXT);
        doc.text(it.rot, xl + 3.4, yl);
        xl += 3.4 + doc.getTextWidth(it.rot) + 5;
      });
      yl += 4;
    });

    // barras
    const topo = y + 13;
    const base = y + h - 3 - hLeg - 5;
    const alt = Math.max(10, base - topo);
    const n = porAno.length;
    const passo = (w - 8) / n;
    const bw = Math.min(14, passo * 0.68);
    porAno.forEach((a, i) => {
      const bx = x + 4 + passo * i + (passo - bw) / 2;
      let yTopo = base;
      lista.forEach((o) => {
        const v = a.porObra[o.id] || 0;
        if (v <= 0.009) return;
        const hh = (v / max) * alt;
        doc.setFillColor(...corDe(o));
        doc.rect(bx, yTopo - hh, bw, hh, "F");
        yTopo -= hh;
      });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(n > 10 ? 5.4 : 6.2);
      doc.setTextColor(...T.CINZA);
      doc.text(rotVal(a.total), bx + bw / 2, yTopo - 1.2, { align: "center" });
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.6);
      doc.setTextColor(...T.TXT);
      doc.text(a.ano, bx + bw / 2, base + 3.6, { align: "center" });
    });
    doc.setDrawColor(...T.BORDA);
    doc.line(x + 4, base, x + w - 4, base);
    return y + h;
  },

  /** Rosca: fatias [{v, cor}] a partir do topo, sentido horário; miolo branco de raio r. */
  pdfRosca(doc, ccx, ccy, R, r, fatias) {
    const tot = fatias.reduce((a, f) => a + Math.max(0, Number(f.v) || 0), 0);
    if (tot <= 0) {
      doc.setFillColor(226, 232, 240);
      doc.circle(ccx, ccy, R, "F");
    }
    let ang = -Math.PI / 2;
    fatias.forEach((f) => {
      const q = Math.max(0, Number(f.v) || 0);
      if (q <= 0 || tot <= 0) return;
      const fim = ang + (q / tot) * Math.PI * 2;
      doc.setFillColor(...f.cor);
      // fatia como um polígono só (centro + arco), sem emendas visíveis
      const passos = Math.max(2, Math.ceil((fim - ang) / (Math.PI / 90)));
      const seg = [];
      let px = ccx;
      let py = ccy;
      for (let j = 0; j <= passos; j++) {
        const a1 = ang + ((fim - ang) * j) / passos;
        const qx = ccx + R * Math.cos(a1);
        const qy = ccy + R * Math.sin(a1);
        seg.push([qx - px, qy - py]);
        px = qx;
        py = qy;
      }
      doc.lines(seg, ccx, ccy, [1, 1], "F", true);
      ang = fim;
    });
    doc.setFillColor(255, 255, 255);
    doc.circle(ccx, ccy, r, "F");
  },

  /** Situação dos contratos da carteira toda: rosca dos contratos e rosca do saldo a receber, com legenda. */
  pdfDesenharSituacaoCarteira(doc, T, x, y, w, grupos) {
    const cores = { adimplente: T.VERDE2, inadimplente: T.VERMELHO, quitado: T.ARDOSIA };
    const totCt = grupos.reduce((a, g) => a + (Number(g.contratos) || 0), 0);
    const totSal = grupos.reduce((a, g) => a + (Number(g.saldo) || 0), 0);
    const h = 46;
    const R = 15;
    const r = 9.5;
    doc.setDrawColor(...T.BORDA);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(x, y, w, h, 2, 2, "FD");
    const pctTxt = (v, t) => (t > 0 ? ((v * 100) / t).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : "0,0") + "%";
    const blocos = [
      { tit: "Contratos", campo: "contratos", total: totCt, centro: String(totCt), sub: "contratos", grupos, fmtV: (v) => String(v) },
      { tit: "Saldo a receber", campo: "saldo", total: totSal, centro: this.fmt(totSal).replace(/,\d\d$/, ""), sub: "R$ a receber", grupos: grupos.filter((g) => g.key !== "quitado"), fmtV: (v) => "R$ " + this.fmt(v) }
    ];
    const metade = w / 2;
    blocos.forEach((b, i) => {
      const bx = x + i * metade;
      if (i) {
        doc.setDrawColor(...T.BORDA);
        doc.line(bx, y + 5, bx, y + h - 5);
      }
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(...T.VERDE);
      doc.text(b.tit, bx + 5, y + 6.5);
      const ccx = bx + 6 + R;
      const ccy = y + 8 + (h - 8) / 2;
      this.pdfRosca(doc, ccx, ccy, R, r, b.grupos.map((g) => ({ v: Number(g[b.campo]) || 0, cor: cores[g.key] || T.ARDOSIA })));
      doc.setFont("helvetica", "bold");
      doc.setFontSize(b.centro.length > 9 ? 7.4 : 9.5);
      doc.setTextColor(...T.TXT);
      doc.text(b.centro, ccx, ccy + 0.8, { align: "center" });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(5.8);
      doc.setTextColor(...T.CINZA);
      doc.text(b.sub, ccx, ccy + 3.8, { align: "center" });
      const lx = ccx + R + 7;
      const rx = bx + metade - 6;
      let ly = ccy - ((b.grupos.length - 1) * 6) / 2 + 1;
      b.grupos.forEach((g) => {
        const v = Number(g[b.campo]) || 0;
        doc.setFillColor(...(cores[g.key] || T.ARDOSIA));
        doc.rect(lx, ly - 2.4, 2.6, 2.6, "F");
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.4);
        doc.setTextColor(...T.TXT);
        doc.text(g.rotulo, lx + 4.2, ly);
        doc.setFont("helvetica", "bold");
        doc.text(b.fmtV(v) + "  (" + pctTxt(v, b.total) + ")", rx, ly, { align: "right" });
        ly += 6;
      });
    });
    return y + h;
  },

  /** Roscas da situação dos contratos (adimplente / inadimplente / quitado), uma por empreendimento. */
  pdfDesenharRoscasCarteira(doc, T, x, y, w, obras) {
    const lista = (obras || []).filter((o) => (Number(o.contratos) || 0) > 0);
    if (!lista.length) return y;
    const fatias = [
      ["Adimplentes", "adimplentes", T.VERDE2],
      ["Inadimplentes", "inadimplentes", T.VERMELHO],
      ["Quitados", "quitados", T.ARDOSIA]
    ];
    const porLinha = Math.min(3, lista.length);
    const gap = 5;
    const cardW = (w - gap * (porLinha - 1)) / porLinha;
    const cardH = 40;
    const R = 13;
    const r = 8;
    lista.forEach((o, i) => {
      const cx0 = x + (i % porLinha) * (cardW + gap);
      const cy0 = y + Math.floor(i / porLinha) * (cardH + gap);
      doc.setDrawColor(...T.BORDA);
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(cx0, cy0, cardW, cardH, 2, 2, "FD");
      const ccx = cx0 + 4 + R;
      const ccy = cy0 + cardH / 2;
      const tot = Number(o.contratos) || 0;
      this.pdfRosca(doc, ccx, ccy, R, r, fatias.map(([, k, cor]) => ({ v: Number(o[k]) || 0, cor })));
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.setTextColor(...T.TXT);
      doc.text(String(tot), ccx, ccy + 0.6, { align: "center" });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(5.6);
      doc.setTextColor(...T.CINZA);
      doc.text("contratos", ccx, ccy + 3.4, { align: "center" });

      const tx = ccx + R + 5;
      const tw = cx0 + cardW - 4 - tx;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.4);
      doc.setTextColor(...T.VERDE);
      const nomeLin = doc.splitTextToSize(this.pdfTextoSeguro(o.nome), tw).slice(0, 2);
      doc.text(nomeLin, tx, cy0 + 7);
      let ly = cy0 + 7 + nomeLin.length * 3.4 + 2.5;
      fatias.forEach(([rot, k, cor]) => {
        const q = Number(o[k]) || 0;
        const pct = tot ? ((q * 100) / tot).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%" : "0,0%";
        doc.setFillColor(...cor);
        doc.rect(tx, ly - 2.2, 2.4, 2.4, "F");
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7);
        doc.setTextColor(...T.TXT);
        doc.text(rot, tx + 3.8, ly);
        doc.setFont("helvetica", "bold");
        doc.text(q + " (" + pct + ")", cx0 + cardW - 4, ly, { align: "right" });
        ly += 4.6;
      });
    });
    const linhas = Math.ceil(lista.length / porLinha);
    return y + linhas * cardH + (linhas - 1) * gap;
  },

  pdfDesenharGraficoEstoque(doc, T, x, y, w, obras, contratos) {
    if (!obras.length) return y;
    const mapaC = {};
    (contratos || []).forEach((c) => { mapaC[String(c.id || c.nome)] = c; mapaC[String(c.nome)] = c; });
    const h = 14 + obras.length * 7.5 + 3;
    doc.setDrawColor(...T.BORDA);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(x, y, w, h, 2, 2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...T.VERDE);
    doc.text("Composição dos lotes e contratos por empreendimento", x + 4, y + 6.5);

    let xr = x + w - 4;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.8);
    doc.setTextColor(...T.TXT);
    [["Reserva téc.", T.LARANJA], ["Disponíveis", T.ARDOSIA], ["Vendidos", T.VERDE2]].forEach(([rot, cor]) => {
      xr -= doc.getTextWidth(rot);
      doc.text(rot, xr, y + 6.5);
      xr -= 3.2;
      doc.setFillColor(...cor);
      doc.rect(xr, y + 4.3, 2.3, 2.3, "F");
      xr -= 4.5;
    });

    const lblW = 74;
    const rightW = 54;
    const barW = Math.max(40, w - 8 - lblW - rightW - 6);
    let yy = y + 13.5;
    obras.forEach((o) => {
      const tot = Math.max(1, Number(o.total) || 0);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.2);
      doc.setTextColor(...T.TXT);
      doc.text(this.pdfTextoAjustado(doc, o.nome, lblW - 2), x + 4, yy);

      let bx = x + 4 + lblW;
      doc.setFillColor(241, 245, 249);
      doc.rect(bx, yy - 3, barW, 3.8, "F");
      [[o.vendidos, T.VERDE2], [o.disponiveis, T.ARDOSIA], [o.reserva, T.LARANJA]].forEach(([q, cor]) => {
        const sw = ((Number(q) || 0) / tot) * barW;
        if (sw > 0.2) {
          doc.setFillColor(...cor);
          doc.rect(bx, yy - 3, sw, 3.8, "F");
          bx += sw;
        }
      });

      const ct = mapaC[String(o.id)] || mapaC[String(o.nome)] || { ativos: 0, quitados: 0 };
      const pctV = o.total ? Math.round((o.vendidos * 100) / o.total) : 0;
      const resumo = `${pctV}% vend. · ${ct.ativos} ativ. / ${ct.quitados} quit.`;
      doc.setFontSize(7);
      doc.setTextColor(...T.CINZA);
      doc.text(resumo, x + w - 4, yy, { align: "right" });
      yy += 7.5;
    });
    return y + h;
  },

  pdfColetarDados() {
    if (!this.conferencias && this.movements.length) this.rebuildFromMovements();
    const conf = this.conferencias || { receitas: [], despesas: [], repasses: [] };
    const per = this.periodBounds();
    const PP = window.ParametrizacaoParceiroApp;
    const part = this.parceriaRelatorio();
    const parceiro = this.nomeParceiroRelatorio();
    const empresa = this.rotuloEmpresa();
    const empresaSemNum = this.nomeEmpresaSemNumero();
    const empresaCnpj = this.empresaCnpj();
    const hoje = new Date().toISOString().slice(0, 10);
    const hojeBr = this.dataBr(hoje);

    // Caixa
    const obrasCaixa = this.resumoObras();
    const entrada = obrasCaixa.reduce((s, o) => s + o.recebidos, 0);
    const saida = obrasCaixa.reduce((s, o) => s + o.pagos, 0);
    const saldo = entrada - saida;
    const repasses = this.somaLado(conf.repasses || [], true);
    const entradasPlanos = this.entradasPorPlano();
    const planos = this.saidasPorPlano();
    const receitasDet = this.movimentosDetalhados(conf.receitas || [], true);
    const despesasDet = this.movimentosDetalhados(conf.despesas || [], false);
    const saldoCc = this.saldoCc && Array.isArray(this.saldoCc.contas) ? this.saldoCc : null;
    const saldoCcAtual = saldoCc && saldoCc.contas.length
      ? saldoCc.contas.reduce((s, c) => s + (Number(c.atual) || 0), 0)
      : null;
    // Saldo inicial: soma das contas da parceria no último dia do mês anterior (null se alguma não tiver posição).
    const saldoCcAnterior = saldoCc && saldoCc.contas.length && saldoCc.contas.every((c) => c.anterior != null)
      ? saldoCc.contas.reduce((s, c) => s + (Number(c.anterior) || 0), 0)
      : null;

    // Distribuição Mista
    let mista = null;
    if (part && PP && typeof PP.isMista === "function" && PP.isMista(part)) {
      const pack = this.retencaoMista;
      const base = (pack && pack.base) || this.baseMista() || { valor: 0, bancarias: 0 };
      const vr = this.valoresRetencaoMista();
      const dist = PP.distribuicaoEmpreendedores(part, base.valor, vr.impostos, vr.despesas, base.bancarias);
      const dataPg = (pack && pack.data) || PP.dataPagamentoMista(part, this.year, this.month);
      if (dist && Array.isArray(dist.linhas) && dist.linhas.length) {
        // Receita e despesa na parte do terrenista (ex.: GAP 44%); a base guardada antes pode não trazer os dois.
        const bm = base.rec != null ? base : (this.baseMista() || {});
        const terrenista = (PP.sociosPorPapel(part, "terrenista") || [])[0] || null;
        mista = {
          terrPct: dist.terrPct,
          base: base.valor,
          recTerr: Number(bm.rec) || 0,
          despTerr: Number(bm.desp) || 0,
          terrenista,
          impostos: vr.impostos,
          despesas: vr.despesas,
          bancarias: Number(base.bancarias) || 0,
          origem: part.contaTerrenista || "conta do terrenista",
          destino: part.contaDistribuicao || "conta de distribuição",
          data: dataPg,
          linhas: dist.linhas
        };
      }
    }

    // Vendas e distratos
    const packV = (this.dash && this.dash.vendas) || { vendas: [], distratos: [] };
    const vendas = packV.vendas || [];
    const distratos = packV.distratos || [];
    const vgv = vendas.reduce((s, v) => s + (Number(v.valor) || 0), 0);
    const vgvD = distratos.reduce((s, v) => s + (Number(v.valor) || 0), 0);
    const ticket = vendas.length ? vgv / vendas.length : 0;
    const dias = distratos.map((v) => {
      const a = String(v.data || "").slice(0, 10);
      const b = String(v.dataCancel || "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(a) || !/^\d{4}-\d{2}-\d{2}$/.test(b)) return null;
      const n = (new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 86400000;
      return n >= 0 ? n : null;
    }).filter((n) => n != null);
    const mediaDias = dias.length ? dias.reduce((s, n) => s + n, 0) / dias.length : 0;
    const tempo = dias.length ? (mediaDias / 30.4375).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " meses" : "-";
    const gruposInic = { "1": { qtd: 0, vgv: 0 }, "2": { qtd: 0, vgv: 0 }, "": { qtd: 0, vgv: 0 } };
    distratos.forEach((v) => {
      const k = this.classificarIniciativa(v.motivo);
      const g = gruposInic[k] || gruposInic[""];
      g.qtd += 1;
      g.vgv += Number(v.valor) || 0;
    });
    const porObraVMap = {};
    const getVo = (cc) => {
      const id = this.chaveObra(cc) || "-";
      return porObraVMap[id] || (porObraVMap[id] = { id, nome: this.rotuloObra(id), vendas: 0, vgv: 0, distratos: 0, vgvD: 0 });
    };
    vendas.forEach((v) => { const o = getVo(v.cc); o.vendas += 1; o.vgv += Number(v.valor) || 0; });
    distratos.forEach((v) => { const o = getVo(v.cc); o.distratos += 1; o.vgvD += Number(v.valor) || 0; });
    const vendasObras = Object.values(porObraVMap).sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR", { numeric: true }));

    // Estoque
    const estObras = this.estoquePorObra((this.dash && this.dash.estoque) || []);
    const estTot = estObras.reduce((s, o) => ({
      total: s.total + o.total,
      vendidos: s.vendidos + o.vendidos,
      disponiveis: s.disponiveis + o.disponiveis,
      reserva: s.reserva + o.reserva
    }), { total: 0, vendidos: 0, disponiveis: 0, reserva: 0 });
    const contratosObra = this.contratosPorObra();

    // Carteira
    const cart = this.montarCarteiraPdf();
    const cartObras = this.carteiraPorObra();
    const ativos = (cartObras.obras || []).reduce((s, o) => s + (Number(o.ativos) || 0), 0);
    const totalCt = (cartObras.obras || []).reduce((s, o) => s + (Number(o.contratos) || 0), 0);
    cart.ativos = ativos;
    cart.quitados = Math.max(0, totalCt - ativos);

    let retencao = null;
    if (typeof this.retencaoCfg === "function" && this.retencaoCfg()) {
      const itensRet = (typeof this.itensRetencao === "function" ? this.itensRetencao() : []).filter((i) => i.marcado);
      if (itensRet.length) {
        retencao = {
          itens: itensRet,
          total: itensRet.reduce((s, i) => s + (Number(i.valor) || 0), 0),
          saldoConta: typeof this.saldoAtualParceria === "function" ? this.saldoAtualParceria() : null
        };
      }
    }

    const ccsTxt = (this.costCenterIds || []).length ? this.costCenterIds.join(", ") : "Todos";
    const parceiroCurto = String(parceiro || "").replace(/\s+(SPE\s+)?LTDA\.?\s*$/i, "").trim();
    const temPart = !!(part && String(part.partnerName || "").trim());
    const tipoPart = temPart && PP && typeof PP.kindLabel === "function" ? PP.kindLabel(part) : "";
    const terrPct = part && PP && typeof PP.pctTerrenista === "function" ? PP.pctTerrenista(part) : 0;
    const sociosInfo = (part && Array.isArray(part.socios) ? part.socios : [])
      .filter((s) => s && (s.name || s.id))
      .map((s) => ({
        nome: String(s.name || ("Credor " + s.id)).trim(),
        doc: this.formatarCnpj(s.cpfCnpj || ""),
        papel: s.papel === "terrenista" ? "Terrenista" : "Empreendedor",
        pct: Number(s.sharePct) || 0
      }));
    const cred = part && part.creditor && (part.creditor.name || part.creditor.id)
      ? {
        nome: String(part.creditor.name || ("Credor " + part.creditor.id)).trim(),
        doc: this.formatarCnpj(part.creditor.cpfCnpj || ""),
        paymentDay: part.creditor.paymentDay || "",
        paymentDayMode: part.creditor.paymentDayMode || "monthDay",
        paymentBusinessDays: part.creditor.paymentBusinessDays || ""
      }
      : null;
    const obrasNomes = (this.costCenterIds || [])
      .map((id) => this.chaveObra(id))
      .filter((v, i, arr) => v && arr.indexOf(v) === i)
      .map((id) => this.nomeObra(id))
      .filter(Boolean);
    const vendasLiq = vendas.length - distratos.length;
    const estNaoVendido = Math.max(0, estTot.total - estTot.vendidos);
    const vsoDenom = estNaoVendido + Math.max(0, vendasLiq);
    const vsoPct = vsoDenom > 0 ? (vendasLiq / vsoDenom) * 100 : null;
    const situacaoCart = this.situacaoCarteiraResumo(cartObras.lista || [], cart.empresa);
    const inadDet = this.inadimplentesDetalhados(cartObras.atrasados || [], cart.ref);
    const estoqueUnidades = ((this.dash && this.dash.estoque) || [])
      .filter((u) => u && !this.loteTransferido(u))
      .map((u) => {
        const st = String(u.commercialStock || "").trim().toUpperCase();
        const estApp = window.EstoqueComercialApp;
        const sit = estApp && typeof estApp.mapStock === "function"
          ? estApp.mapStock(st)
          : (st === "D" ? "Disponível" : (st === "R" ? "Reserva téc." : (st === "V" || st === "O" ? "Vendida" : (st || "-"))));
        return {
          nome: u.name || String(u.id || "-"),
          obraNome: this.nomeObra(this.chaveObra(u.enterpriseId)),
          area: Number(u.area) || 0,
          sit,
          vendida: st === "V" || st === "O" || /^vendid/i.test(sit)
        };
      })
      .filter((u) => !u.vendida)
      .sort((a, b) => String(a.obraNome).localeCompare(String(b.obraNome), "pt-BR", { numeric: true }) || String(a.nome).localeCompare(String(b.nome), "pt-BR", { numeric: true }));

    const subtituloCab = "";
    return {
      per,
      parceiro,
      parceiroCurto,
      temPart,
      tipoPart,
      terrPct,
      sociosInfo,
      creditorInfo: cred,
      obrasNomes,
      empresa,
      empresaSemNum,
      empresaCnpj,
      hoje,
      hojeBr,
      ccsTxt,
      subtituloCab,
      filtroLinha: "",
      dataRepasse: this.dataRepasse() || (mista && mista.data) || "",
      caixa: {
        obras: obrasCaixa,
        entrada,
        saida,
        saldo,
        repasses,
        nRec: (conf.receitas || []).length,
        nDesp: (conf.despesas || []).length,
        entradasPlanos,
        planos,
        receitasDet,
        despesasDet,
        saldoCc,
        saldoCcAtual,
        saldoCcAnterior,
        dataSaldoAnterior: saldoCc ? saldoCc.dataAnterior : "",
        dataSaldoAtual: saldoCc ? saldoCc.dataAtual : ""
      },
      mista,
      parceria: mista && mista.linhas && mista.linhas.length ? null : this.calcularParceria(),
      retencao,
      com: { vendas, distratos, vgv, vgvD, ticket, tempo, vendasLiq, vsoPct, gruposInic, motivos: this.motivosDistrato(distratos), porObra: vendasObras },
      est: { obras: estObras, contratos: contratosObra, tot: estTot, unidades: estoqueUnidades },
      cart,
      cartObras,
      situacaoCart,
      inadDet
    };
  },

  async baixarPdf(opcoes) {
    const J = window.jspdf && window.jspdf.jsPDF;
    if (!J) throw new Error("Gerador de PDF indisponível nesta página. Atualize (Ctrl+F5).");
    if (typeof window.loadSubjudiceIntegra === "function") {
      try { await window.loadSubjudiceIntegra(); } catch (e) {}
    }
    const T = this.pdfTema();
    const d = this.pdfColetarDados();
    const doc = new J({ orientation: "landscape", unit: "mm", format: "a4" });
    if (typeof doc.autoTable !== "function") {
      throw new Error("Biblioteca de tabelas de PDF não carregou. Atualize (Ctrl+F5).");
    }

    let logo = null;
    const Inv = window.InvestimentoApp;
    if (Inv && typeof Inv.logoDataUrl === "function") {
      try {
        logo = await Promise.race([
          Inv.logoDataUrl(),
          new Promise((res) => setTimeout(() => res(null), 1500))
        ]);
      } catch (e) { logo = null; }
    }
    if (!logo && Inv && typeof Inv.drawLogoDataUrl === "function") {
      try { logo = { dataUrl: Inv.drawLogoDataUrl(), extension: "png" }; } catch (e) { logo = null; }
    }

    const ctx = {
      hojeBr: d.hojeBr,
      filtroLinha: d.filtroLinha,
      subtituloCab: d.subtituloCab,
      empresaTopo: d.empresaSemNum,
      empresaCnpj: d.empresaCnpj,
      logo,
      paginasComCab: new Set()
    };
    const cab = (tit) => this.pdfDesenharCabecalho(doc, T, ctx, tit);
    const secao = (num, tit, y) => this.pdfSecao(doc, T, num, tit, y);
    const subtituloSecao = (txt, y) => {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.8);
      doc.setTextColor(...T.VERDE);
      doc.text(this.pdfTextoSeguro(txt), T.M, y);
    };
    const brl = (v) => {
      const n = Number(v) || 0;
      return (n < -0.004 ? "-" : "") + this.fmt(Math.abs(n));
    };
    const brlNeg = (v) => {
      const n = Number(v) || 0;
      if (n < -0.004) return "(R$ " + this.fmt(Math.abs(n)) + ")";
      return "R$ " + this.fmt(Math.abs(n));
    };
    const pc = (a, b) => (b ? ((a / b) * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%" : "-");
    const PP = window.ParametrizacaoParceiroApp;
    const fmtPctCurto = (v) => (PP && typeof PP.fmtPctCurto === "function"
      ? PP.fmtPctCurto(v)
      : (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
    const espaco = (yAtual, minAltura, tituloPag) => {
      if (yAtual + minAltura > T.H - 14) {
        doc.addPage();
        cab(tituloPag);
        return 25;
      }
      return yAtual + 6.5;
    };
    const tabelaOpts = (tituloPag, extra) => tabelaComAlinhamento(Object.assign({
      margin: { top: 24.5, left: T.M, right: T.M, bottom: 13 },
      styles: { font: "helvetica", fontSize: 7.4, cellPadding: 1.4, textColor: T.TXT, halign: "right", valign: "middle" },
      columnStyles: { 0: { halign: "left" } },
      headStyles: { fillColor: T.VERDE, textColor: 255, fontStyle: "bold", halign: "right" },
      footStyles: { fillColor: T.VERDE2, textColor: 255, fontStyle: "bold", halign: "right" },
      alternateRowStyles: { fillColor: T.ZEBRA },
      showFoot: "lastPage",
      didDrawPage: () => cab(tituloPag)
    }, extra || {}));
    // Cabeçalho e rodapé seguem o alinhamento da coluna (ex.: título de coluna de texto à esquerda, como o conteúdo).
    const tabelaComAlinhamento = (o) => {
      const cols = o.columnStyles || {};
      const doUsuario = o.didParseCell;
      o.didParseCell = (data) => {
        if (data.section !== "body") {
          const cs = cols[data.column.index] || cols[data.column.dataKey];
          const raw = data.cell.raw;
          const proprio = raw && typeof raw === "object" && raw.styles && raw.styles.halign;
          if (cs && cs.halign && !proprio) data.cell.styles.halign = cs.halign;
        }
        if (typeof doUsuario === "function") doUsuario(data);
      };
      return o;
    };
    // Linhas de uma tabela de lançamentos agrupada por plano financeiro: primeiro a linha do plano
    // (nome, quantidade e total), depois os lançamentos dele por data. Planos do maior para o menor valor.
    const linhasPorPlano = (lista, nCols, linhaDe) => {
      const grupos = new Map();
      lista.forEach((r) => {
        const chave = String(r.plano || "Sem plano financeiro").trim() || "Sem plano financeiro";
        if (!grupos.has(chave)) grupos.set(chave, { nome: chave, total: 0, itens: [] });
        const g = grupos.get(chave);
        g.total += Number(r.valor) || 0;
        g.itens.push(r);
      });
      const estiloPlano = { fontStyle: "bold", fillColor: T.VERDE_SUAVE, textColor: T.VERDE };
      const out = [];
      Array.from(grupos.values())
        .sort((a, b) => Math.abs(b.total) - Math.abs(a.total) || a.nome.localeCompare(b.nome, "pt-BR"))
        .forEach((g) => {
          const qtdTxt = g.itens.length === 1 ? "1 lançamento" : g.itens.length + " lançamentos";
          out.push([
            { content: this.pdfTextoSeguro(g.nome) + "  ·  " + qtdTxt, colSpan: nCols - 1, styles: Object.assign({ halign: "left" }, estiloPlano) },
            { content: brl(g.total), styles: Object.assign({ halign: "right" }, estiloPlano) }
          ]);
          g.itens
            .slice()
            .sort((a, b) => String(a.data || "").localeCompare(String(b.data || "")) || Math.abs(b.valor) - Math.abs(a.valor))
            .forEach((r) => out.push(linhaDe(r)));
        });
      return out;
    };

    // Agrupa em dois níveis: primeiro o grupo (centro de custo nas receitas, grupo da DFC nas despesas),
    // com total e quantidade; dentro dele os planos financeiros e, em cada plano, os lançamentos. Do maior para o menor.
    const linhasPorGrupoEPlano = (lista, nCols, linhaDe, chaveDe, rotulo, semGrupo) => {
      const centros = new Map();
      lista.forEach((r) => {
        const v = chaveDe(r);
        const chave = String(v && v !== "-" ? v : semGrupo).trim() || semGrupo;
        if (!centros.has(chave)) centros.set(chave, { nome: chave, total: 0, itens: [] });
        const c = centros.get(chave);
        c.total += Number(r.valor) || 0;
        c.itens.push(r);
      });
      const estiloCentro = { fontStyle: "bold", fillColor: [214, 234, 223], textColor: T.VERDE, fontSize: 7.4 };
      const out = [];
      Array.from(centros.values())
        .sort((a, b) => Math.abs(b.total) - Math.abs(a.total) || a.nome.localeCompare(b.nome, "pt-BR"))
        .forEach((c) => {
          const qtdTxt = c.itens.length === 1 ? "1 lançamento" : c.itens.length + " lançamentos";
          out.push([
            { content: rotulo + this.pdfTextoSeguro(c.nome) + "  ·  " + qtdTxt, colSpan: nCols - 1, styles: Object.assign({ halign: "left" }, estiloCentro) },
            { content: brl(c.total), styles: Object.assign({ halign: "right" }, estiloCentro) }
          ]);
          linhasPorPlano(c.itens, nCols, linhaDe).forEach((ln) => {
            if (Array.isArray(ln) && ln[0] && typeof ln[0] === "object" && ln[0].colSpan) {
              ln[0] = Object.assign({}, ln[0], { content: "   " + ln[0].content });
            }
            out.push(ln);
          });
        });
      return out;
    };
    const cx = d.caixa;
    const cm = d.com;
    const et = d.est.tot;
    const ct = d.cart;

    // ---- Página 1 (depois da capa): 02 Resumo do Período ----
    const TIT_P1 = "Prestação de Contas · " + (d.empresaSemNum || d.parceiroCurto || d.empresa);
    cab(TIT_P1);
    let y1 = 28;
    // 01 Identificação: vai para a capa (pdfDesenharCapa), primeira página do arquivo.

    secao(2, "Resumo do Período", y1);
    const yCards = y1 + 4.5;
    const qtd = (n, um, varios) => `${(Number(n) || 0).toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;
    const ret = d.retencao ? d.retencao.total : 0;
    // Saldo em conta (conta da parceria; sem ela, a posição dos bancos do centro de custo), saldo a distribuir e
    // o valor de cada sócio: a mesma conta usada para gerar os títulos no Sienge.
    const dist = this.distribuicaoApurada(d);
    const saldoConta = dist.saldoConta;
    const ehMista = dist.ehMista;
    const saldoDist = dist.saldoDist;
    const saldoDistSub = dist.saldoDistSub;
    // Uma linha de indicadores que fecha a conta: saldo inicial + receita - despesas = saldo em conta
    // - retenção = saldo a distribuir. Sem saldo da conta (ou parceria mista) mostra só o que existe.
    const dataCurta = (iso) => (iso ? this.dataBr(iso) : "");
    const itensRet = d.retencao && d.retencao.itens ? d.retencao.itens : [];
    const kRet = {
      tit: "Retenção de saldo",
      val: d.retencao ? this.pdfMoeda(ret) : "-",
      cor: d.retencao ? T.LARANJA : T.TXT,
      sub: d.retencao ? "" : "Sem retenção neste mês",
      det: itensRet.slice(0, 3).map((i) => ({ rot: i.titulo, val: brl(i.valor) }))
    };
    const kDist = { tit: "Saldo a distribuir", val: this.pdfMoeda(saldoDist), cor: saldoDist < -0.004 ? T.VERMELHO : T.VERDE, sub: saldoDistSub, destaque: true };
    const kRec = { tit: "Receita do mês", val: this.pdfMoeda(cx.entrada), cor: T.VERDE2, sub: qtd(cx.nRec, "recebimento", "recebimentos") };
    const kDesp = { tit: "Despesas do mês", val: this.pdfMoeda(cx.saida), cor: cx.saida > 0.004 ? T.VERMELHO : T.TXT, sub: qtd(cx.nDesp, "pagamento", "pagamentos") };
    const saldoIni = cx.saldoCcAnterior;
    let indicadores;
    let ops;
    let grupos;
    const parc = dist.parceria;
    if (parc && dist.parteEmpresa) {
      // Parceria em SPE própria: 100% do resultado do mês; a parte da empresa vai por transferência.
      indicadores = [kRec, kDesp, kRet, kDist];
      ops = ["-", "-", "="];
      grupos = [{ rot: "Movimento do mês", de: 0, ate: 1 }, { rot: "Apuração do saldo a distribuir", de: 2, ate: 3 }];
    } else if (parc) {
      const kRecP = { tit: "Receita do parceiro", val: this.pdfMoeda(parc.recP), cor: T.VERDE2, sub: "de " + this.pdfMoeda(parc.rec) + " recebidos no mês" };
      const kDespP = { tit: "Despesas do parceiro", val: this.pdfMoeda(parc.despP), cor: parc.despP > 0.004 ? T.VERMELHO : T.TXT, sub: "de " + this.pdfMoeda(parc.desp) + " pagos no mês" };
      indicadores = [kRecP, kDespP, kRet, kDist];
      ops = ["-", "-", "="];
      grupos = [{ rot: "Parte do parceiro no mês (% de cada empreendimento)", de: 0, ate: 1 }, { rot: "Apuração do saldo a distribuir", de: 2, ate: 3 }];
    } else if (ehMista) {
      // Mista: 100% da receita e da despesa do mês; as despesas bancárias e a retenção (impostos e despesas
      // operacionais) saem dos empreendedores. Fecha no saldo distribuído (terrenista + empreendedores).
      const m = d.mista;
      const banc = Number(m.bancarias) || 0;
      const retM = (Number(m.impostos) || 0) + (Number(m.despesas) || 0);
      const despSemBanc = cx.saida - banc;
      const kDespM = { tit: "Despesas do mês", val: this.pdfMoeda(despSemBanc), cor: despSemBanc > 0.004 ? T.VERMELHO : T.TXT, sub: "sem as despesas bancárias" };
      const kBanc = { tit: "Despesas bancárias", val: this.pdfMoeda(banc), cor: banc > 0.004 ? T.VERMELHO : T.TXT, sub: "por conta dos empreendedores" };
      const kRetM = { tit: "Retenção", val: retM > 0.004 ? this.pdfMoeda(retM) : "-", cor: retM > 0.004 ? T.LARANJA : T.TXT, sub: "", det: [{ rot: "Impostos", val: brl(m.impostos || 0) }, { rot: "Desp. operacionais", val: brl(m.despesas || 0) }] };
      if (!(retM > 0.004)) { kRetM.sub = "Sem retenção neste mês"; kRetM.det = []; }
      indicadores = [kRec, kDespM, kBanc, kRetM, kDist];
      ops = ["-", "-", "-", "="];
      grupos = [{ rot: "Movimento do mês (100%)", de: 0, ate: 1 }, { rot: "Apuração do saldo a distribuir", de: 2, ate: 4 }];
    } else if (dist.resultadoMes) {
      // Receita - despesas do mês, sem saldo anterior nem saldo em conta.
      indicadores = [kRec, kDesp, kRet, kDist];
      ops = ["-", "-", "="];
      grupos = [{ rot: "Movimento do mês", de: 0, ate: 1 }, { rot: "Apuração do saldo a distribuir", de: 2, ate: 3 }];
    } else if (saldoConta != null) {
      const kSaldo = { tit: "Saldo em conta", val: this.pdfMoeda(saldoConta), cor: saldoConta < -0.004 ? T.VERMELHO : T.TXT, sub: "Conta da parceria em " + (dataCurta(cx.dataSaldoAtual) || "fim do período"), borda: T.VERDE };
      if (saldoIni != null) {
        const kIni = { tit: "Saldo inicial", val: this.pdfMoeda(saldoIni), cor: saldoIni < -0.004 ? T.VERMELHO : T.TXT, sub: "Conta da parceria em " + dataCurta(cx.dataSaldoAnterior) };
        indicadores = [kIni, kRec, kDesp, kSaldo, kRet, kDist];
        ops = ["+", "-", "=", "-", "="];
        grupos = [{ rot: "Movimento da conta no mês", de: 0, ate: 3 }, { rot: "Apuração do saldo a distribuir", de: 4, ate: 5 }];
      } else {
        indicadores = [kRec, kDesp, kSaldo, kRet, kDist];
        ops = ["", "", "-", "="];
        grupos = [{ rot: "Movimento do mês", de: 0, ate: 1 }, { rot: "Apuração do saldo a distribuir", de: 2, ate: 4 }];
      }
    } else {
      indicadores = [kRec, kDesp, kRet, kDist];
      ops = ["", "", "="];
      grupos = [{ rot: "Movimento do mês", de: 0, ate: 1 }, { rot: "Apuração do saldo a distribuir", de: 2, ate: 3 }];
    }
    const ch = this.pdfDesenharResumoLinha(doc, T, yCards, indicadores, ops, grupos);
    let yAposResumo = yCards + ch + 4;

    // Nota: como cada retenção foi calculada e, quando a conta não fecha, a diferença.
    const notas = itensRet
      .filter((i) => i.memoria && String(i.memoria).trim() && String(i.memoria).trim().toLowerCase() !== String(i.titulo || "").trim().toLowerCase())
      .map((i) => `${i.titulo}: ${i.memoria}`);
    if (!parc && !ehMista && !dist.resultadoMes && saldoConta != null && saldoIni != null) {
      const dif = Math.round((saldoIni + cx.entrada - cx.saida - saldoConta) * 100) / 100;
      if (Math.abs(dif) >= 0.01) {
        notas.push(`Diferença de ${this.pdfMoeda(Math.abs(dif))} entre o movimento do mês e o saldo da conta (transferências ou lançamentos fora dos centros de custo da parceria).`);
      }
    }
    if (notas.length) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.4);
      const linhasNota = notas.reduce((acc, n) => acc.concat(doc.splitTextToSize(this.pdfTextoSeguro(n), T.W - 2 * T.M - 8)), []).slice(0, 4);
      const hN = 4 + linhasNota.length * 3.4;
      doc.setFillColor(...T.CREME);
      doc.setDrawColor(254, 215, 170);
      doc.setLineWidth(0.25);
      doc.roundedRect(T.M, yAposResumo, T.W - 2 * T.M, hN, 1.2, 1.2, "FD");
      doc.setTextColor(...T.CINZA);
      doc.text(linhasNota, T.M + 4, yAposResumo + 4.6);
      yAposResumo += hN;
      doc.setLineWidth(0.2);
    }

    // Parceria: rateio por empreendimento (receitas e despesas do mês e a parte do parceiro em cada um).
    if (parc && parc.obras.length) {
      const yRat = espaco(yAposResumo + 6.5, 9 + (parc.obras.length + 2) * 5.6, TIT_P1);
      subtituloSecao("Rateio por empreendimento", yRat);
      doc.autoTable(tabelaOpts(TIT_P1, {
        startY: yRat + 2.5,
        head: [["Empreendimento", "% parceiro", "Receitas", "Receita do parceiro", "Despesas", "Despesa do parceiro", "Saldo do parceiro"]],
        body: parc.obras.map((o) => [this.pdfTextoSeguro(this.pdfNomeCurtoObra(o.nome)), fmtPctCurto(o.pct) + "%", brl(o.rec), brl(o.recP), brl(o.desp), brl(o.despP), brlNeg(o.saldoP)]),
        foot: [[{ content: "Total", colSpan: 2, styles: { halign: "left" } }, brl(parc.rec), brl(parc.recP), brl(parc.desp), brl(parc.despP), brlNeg(parc.total)]],
        pageBreak: "avoid",
        styles: { font: "helvetica", fontSize: 7.4, cellPadding: 1.2, textColor: T.TXT, halign: "right", valign: "middle" },
        columnStyles: { 0: { halign: "left" }, 1: { cellWidth: 24 }, 3: { fontStyle: "bold" }, 5: { fontStyle: "bold" }, 6: { cellWidth: 38, fontStyle: "bold" } }
      }));
      yAposResumo = (doc.lastAutoTable && doc.lastAutoTable.finalY) || yRat + 30;
    }

    // Valor a distribuir por sócio / parceiro: rosca com o total no meio e a legenda (sócio, %, valor) ao lado.
    // Valor negativo ou sem total positivo não cabe numa rosca: volta para a tabela.
    const distSocios = dist.socios.map((r) => (r.tipo === "empresa" && r.modo !== "titulo" ? Object.assign({}, r, { nome: r.nome + " (transferência)" }) : r));
    if (ehMista && d.mista && distSocios.length) {
      // Demonstrativo de repasse da mista (como no modelo antigo): uma coluna por sócio e o total.
      const m = d.mista;
      const curto = (nome) => {
        const n = this.pdfTextoSeguro(String(nome || "-").trim());
        if (/^MOURA LEITE DESENVOLVIMENTO/i.test(n)) return "MLDU";
        return n.split(/\s+/)[0] || "-";
      };
      const cols = [{ nome: curto(m.terrenista && m.terrenista.name), pct: m.terrPct, res: m.base, banc: 0, imp: 0, desp: 0, liq: m.base }]
        .concat(m.linhas.map((r) => ({ nome: curto(r.socio && r.socio.name), pct: r.efetivo, res: r.bruto, banc: r.bancarias || 0, imp: r.impostos || 0, desp: r.despesas || 0, liq: r.liquido })));
      const tot = (k) => cols.reduce((s, c) => s + (Number(c[k]) || 0), 0);
      const linha = (rot, k, neg) => [rot].concat(cols.map((c) => (neg && c[k] ? brlNeg(-c[k]) : brlNeg(c[k])))).concat([neg && tot(k) ? brlNeg(-tot(k)) : brlNeg(tot(k))]);
      const yDem = espaco(yAposResumo + 6.5, 9 + 9 * 5.6, TIT_P1);
      subtituloSecao("Demonstrativo de repasse", yDem);
      doc.autoTable(tabelaOpts(TIT_P1, {
        startY: yDem + 2.5,
        head: [[""].concat(cols.map((c) => ({ content: c.nome + "\n" + fmtPctCurto(c.pct) + "%", styles: { halign: "center" } }))).concat([{ content: "Total", styles: { halign: "center" } }])],
        body: [
          linha("Resultado", "res"),
          linha("Desp. bancárias", "banc", true),
          linha("PIS/COFINS/IR/CSLL", "imp", true),
          linha("Desp. operacionais", "desp", true)
        ],
        foot: [linha("Saldo distribuído", "liq")],
        pageBreak: "avoid",
        styles: { font: "helvetica", fontSize: 7.4, cellPadding: 1.2, textColor: T.TXT, halign: "right", valign: "middle" },
        columnStyles: { 0: { halign: "left", cellWidth: 42 } },
        headStyles: { fillColor: T.VERDE, textColor: 255, fontStyle: "bold", halign: "center" },
        didParseCell: (data) => {
          if (data.column.index === 0) data.cell.styles.halign = "left";
          if (data.section === "body" && data.column.index > 0 && String(data.cell.raw || "").startsWith("(")) data.cell.styles.textColor = T.VERMELHO;
        }
      }));
      yAposResumo = (doc.lastAutoTable && doc.lastAutoTable.finalY) || yDem + 40;
    } else if (distSocios.length) {
      const totPct = distSocios.reduce((a2, r) => a2 + r.pct, 0);
      const totVal = distSocios.reduce((a2, r) => a2 + r.valor, 0);
      const cabeRosca = totVal > 0.004 && distSocios.every((r) => r.valor >= 0) && distSocios.length <= 10;
      if (cabeRosca) {
        const yS = yAposResumo + 9;
        subtituloSecao("Valor a distribuir por sócio / parceiro", yS);
        this.pdfDesenharSociosRosca(doc, T, yS + 4, distSocios, totVal, totPct, fmtPctCurto);
      } else {
        const yDist = espaco(yAposResumo, 9 + (distSocios.length + 2) * 5.6, TIT_P1);
        subtituloSecao("Valor a distribuir por sócio / parceiro", yDist);
        doc.autoTable(tabelaOpts(TIT_P1, {
          startY: yDist + 2.5,
          head: [["Sócio / parceiro", "Participação", "Valor a distribuir"]],
          body: distSocios.map((r) => [r.nome, fmtPctCurto(r.pct) + "%", brlNeg(r.valor)]),
          foot: [["Total", fmtPctCurto(totPct) + "%", brlNeg(totVal)]],
          pageBreak: "avoid",
          styles: { font: "helvetica", fontSize: 7.4, cellPadding: 1.2, textColor: T.TXT, halign: "right", valign: "middle" },
          columnStyles: { 0: { halign: "left" }, 1: { cellWidth: 40 }, 2: { cellWidth: 60, fontStyle: "bold" } },
          headStyles: { fillColor: T.VERDE, textColor: 255, fontStyle: "bold", halign: "right" },
          didParseCell: (data) => {
            if (data.column.index === 0 && data.section !== "body") data.cell.styles.halign = "left";
            if (data.section === "body" && data.column.index === 2 && String(data.cell.raw || "").startsWith("(")) data.cell.styles.textColor = T.VERMELHO;
          }
        }));
      }
    }

    // ---- Página 2: 03 Movimentação por centro de custo (e a distribuição da parceria mista, quando houver) ----
    const TIT_P2 = "Demonstrativo de Resultados";
    doc.addPage();
    cab(TIT_P2);
    let y2 = 28;
    // 02/12/2026: 03 vira o DFC do mês na estrutura da visão DFC Padrão (grupos e contas), uma coluna por centro de
    // custo e o total; fecha na faixa laranja "12 VARIACAO DE CAIXA" (= entradas - saídas). Substitui a tabela de
    // movimentação por centro de custo e a composição das receitas por plano (antigo item 04).
    secao(3, "Fluxo de caixa do mês (DFC)", y2);
    const dfc = this.dfcPorCentro(cx.obras);
    const nCc = cx.obras.length;
    const valDfc = (v) => (Math.abs(v) < 0.005 ? "-" : brl(v));
    const nomeCc = (o) => {
      const partes = String(o.nome || o.id || "").split(/\s+-\s+/);
      const cod = /^\d+$/.test(partes[0] || "") ? partes[0] : String(o.id || "");
      const resto = partes.length > 1 ? partes[partes.length - 1] : String(o.nome || "");
      return cod + "\n" + this.pdfTextoSeguro(resto);
    };
    const corpoDfc = dfc.linhas.map((l) => [this.pdfTextoSeguro(l.rot)].concat(l.vals.map(valDfc), [valDfc(l.vals.reduce((a, b) => a + b, 0))]));
    const larCc = nCc ? Math.min(31, Math.max(20, (T.W - 2 * T.M - 95 - 31) / nCc)) : 31;
    const colsDfc = { 0: { halign: "left" } };
    for (let i = 1; i <= nCc; i++) colsDfc[i] = { cellWidth: larCc };
    colsDfc[nCc + 1] = { cellWidth: 31, fontStyle: "bold" };
    const fs = nCc > 6 ? 6.4 : 7.3;
    doc.autoTable(tabelaOpts(TIT_P2, {
      startY: y2 + 4.5,
      head: [["Fluxo de caixa do mês · visão DFC Padrão"].concat(cx.obras.map(nomeCc), ["Total (R$)"])],
      body: corpoDfc.length ? corpoDfc : [["Nenhum lançamento neste recorte."].concat(cx.obras.map(() => "-"), ["-"])],
      foot: [["12 VARIACAO DE CAIXA"].concat(dfc.saldo.map(valDfc), [valDfc(dfc.saldo.reduce((a, b) => a + b, 0))])],
      styles: { font: "helvetica", fontSize: fs, cellPadding: { top: 1.05, bottom: 1.05, left: 2, right: 2 }, textColor: T.TXT, halign: "right", valign: "middle" },
      headStyles: { fillColor: T.VERDE, textColor: 255, fontStyle: "bold", halign: "right", valign: "bottom", fontSize: fs },
      footStyles: { fillColor: T.LARANJA, textColor: 255, fontStyle: "bold", halign: "right", fontSize: fs + 0.6 },
      alternateRowStyles: { fillColor: [255, 255, 255] },
      columnStyles: colsDfc,
      didParseCell: (data) => {
        const ultima = data.column.index === nCc + 1;
        if (data.column.index === 0) data.cell.styles.halign = "left";
        if (data.section === "head" && data.column.index > 0) data.cell.styles.halign = "right";
        if (data.section !== "body") return;
        const l = dfc.linhas[data.row.index];
        if (!l) return;
        const txt = String(data.cell.raw || "");
        const neg = txt.startsWith("-") && txt !== "-";
        if (l.tipo === "bloco") {
          data.cell.styles.fillColor = T.VERDE;
          data.cell.styles.textColor = neg ? [254, 202, 202] : 255;
          data.cell.styles.fontStyle = "bold";
          data.cell.styles.cellPadding = { top: 1.6, bottom: 1.6, left: 2, right: 2 };
        } else if (l.tipo === "grupo") {
          data.cell.styles.fillColor = ultima ? [196, 225, 208] : [214, 234, 223];
          data.cell.styles.textColor = neg ? T.VERMELHO : T.VERDE;
          data.cell.styles.fontStyle = "bold";
          if (data.column.index === 0) data.cell.styles.cellPadding = { top: 1.05, bottom: 1.05, left: 4, right: 2 };
        } else {
          if (ultima) data.cell.styles.fillColor = [236, 245, 240];
          if (neg) data.cell.styles.textColor = T.VERMELHO;
          if (data.column.index === 0) {
            data.cell.styles.cellPadding = { top: 1.05, bottom: 1.05, left: 8, right: 2 };
            data.cell.styles.textColor = T.TXT;
          }
        }
      }
    }));
    y2 = (doc.lastAutoTable && doc.lastAutoTable.finalY) || y2 + 20;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.6);
    doc.setTextColor(...T.CINZA);
    if (y2 + 5 < T.H - 14) doc.text("Estrutura da visão DFC Padrão (Plano Financeiro e Visões): só aparecem os grupos com movimento no mês. Entradas positivas, saídas negativas.", T.M, y2 + 4);
    y2 += 4;

    if (d.mista && d.mista.linhas.length) {
      y2 = espaco(y2, 34, TIT_P2);
      subtituloSecao("Distribuição entre os parceiros e empreendedores (Parceria Mista)", y2);
      const bodyMista = d.mista.linhas.map((row) => {
        const s = row.socio;
        const plano = [s.planoId, s.planoNome].filter(Boolean).join(" - ") || "-";
        return [
          s.name || "-",
          `${fmtPctCurto(row.share)}% (efet. ${fmtPctCurto(row.efetivo)}%)`,
          [s.ccTitulo || "-", plano].join(" · "),
          brl(row.bruto),
          brl(row.impostos),
          brl(row.despesas),
          brl(row.liquido)
        ];
      });
      const totM = d.mista.linhas.reduce((a, r) => ({
        b: a.b + (r.bruto || 0),
        i: a.i + (r.impostos || 0),
        d: a.d + (r.despesas || 0),
        l: a.l + (r.liquido || 0)
      }), { b: 0, i: 0, d: 0, l: 0 });
      doc.autoTable(tabelaOpts(TIT_P2, {
        startY: y2 + 2,
        head: [["Empreendedor", "Participação", "Centro / Plano", "Cota apurada (R$)", "Impostos (R$)", "Despesas (R$)", "Saldo a distribuir (R$)"]],
        body: bodyMista,
        foot: [["Total", "-", "-", brl(totM.b), brl(totM.i), brl(totM.d), brl(totM.l)]],
        columnStyles: { 0: { halign: "left", cellWidth: 62 }, 1: { halign: "left", cellWidth: 32 }, 2: { halign: "left", cellWidth: 59 }, 6: { fontStyle: "bold" } }
      }));
      y2 = (doc.lastAutoTable && doc.lastAutoTable.finalY) || y2 + 20;

      // Faixa verde de destaque no padrão do modelo para o repasse / transferência
      y2 = espaco(y2, 12, TIT_P2) - 2;
      doc.setDrawColor(...T.VERDE2);
      doc.setFillColor(...T.VERDE_SUAVE);
      doc.roundedRect(T.M, y2, T.W - 2 * T.M, 10, 1.5, 1.5, "FD");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(...T.VERDE);
      doc.text("Base da distribuição: " + this.pdfMoeda(d.mista.base), T.M + 4, y2 + 6.3);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(...T.TXT);
      const infoRep = `Data do repasse: ${d.dataRepasse ? this.dataBr(d.dataRepasse) : "-"}  ·  Transferência: ${d.mista.origem} -> ${d.mista.destino}`;
      doc.text(this.pdfTextoAjustado(doc, infoRep, T.W - 2 * T.M - 76), T.W - T.M - 4, y2 + 6.3, { align: "right" });
      y2 += 12;
    }

    // ---- Quadro 04 & Quadro 05: Receitas Recebidas e Despesas do Período ----
    const TIT_P3 = "Receitas Recebidas e Despesas do Período";
    // Continua na página do Demonstrativo de Resultados; só abre página nova se não couber.
    let y3 = y2 + 11;
    if (y3 + 30 > T.H - 14) {
      doc.addPage();
      cab(TIT_P3);
      y3 = 28;
    }
    // A composição das receitas por plano agora está no DFC (item 03); aqui fica só o detalhamento.
    secao(4, "Receitas no período", y3);
    y3 += 1;

    if (cx.receitasDet.length) {
      const LIM_REC = 120;
      const listaRec = cx.receitasDet.length > LIM_REC
        ? cx.receitasDet.slice().sort((a, b) => Math.abs(b.valor) - Math.abs(a.valor)).slice(0, LIM_REC)
        : cx.receitasDet;
      y3 = espaco(y3, 28, TIT_P3);
      subtituloSecao(
        cx.receitasDet.length > LIM_REC
          ? `Detalhamento de receita no período (${LIM_REC} maiores de ${cx.receitasDet.length})`
          : "Detalhamento de receita no período",
        y3
      );
      doc.autoTable(tabelaOpts(TIT_P3, {
        startY: y3 + 2,
        styles: { font: "helvetica", fontSize: 6.9, cellPadding: 1.15, textColor: T.TXT, halign: "right", valign: "middle" },
        head: [["Data", "Cliente / Pagador", "Título", "Histórico / Documento", "Valor (R$)"]],
        body: linhasPorGrupoEPlano(listaRec, 5, (r) => [
          r.data ? this.dataBr(r.data) : "-",
          this.pdfTextoSeguro(r.pessoa || "-"),
          this.pdfTextoSeguro(r.titulo),
          this.pdfTextoSeguro(r.historico),
          brl(r.valor)
        ], (r) => r.obraNome, "Centro de custo: ", "Sem centro de custo"),
        foot: [[{ content: "Total do período", colSpan: 4, styles: { halign: "left" } }, brl(cx.entrada)]],
        columnStyles: {
          0: { halign: "center", cellWidth: 20 },
          1: { halign: "left", cellWidth: 95 },
          2: { halign: "left", cellWidth: 40 },
          3: { halign: "left", cellWidth: 88 },
          4: { cellWidth: 30 }
        }
      }));
      y3 = (doc.lastAutoTable && doc.lastAutoTable.finalY) || y3 + 20;
    }

    y3 = espaco(y3, 30, TIT_P3);
    secao(5, "Despesas do período", y3);
    y3 += 8;
    subtituloSecao("Composição das despesas por plano financeiro", y3);
    const linhasPlano = cx.planos.slice().sort((a, b) => Math.abs(b.valor) - Math.abs(a.valor)).map((p) => [
      (p.codigo && p.codigo !== "—" ? p.codigo + "  " : "") + p.nome,
      String(p.qtd),
      brl(p.valor),
      pc(p.valor, cx.saida)
    ]);
    doc.autoTable(tabelaOpts(TIT_P3, {
      startY: y3 + 2,
      head: [["Plano financeiro", "Lançamentos", "Saída (R$)", "% das saídas"]],
      body: linhasPlano.length ? linhasPlano : [["Nenhuma saída lançada neste recorte.", "0", "0,00", "-"]],
      foot: [["Total das saídas", String(cx.nDesp), brl(cx.saida), cx.saida > 0 ? "100,0%" : "-"]],
      columnStyles: { 0: { halign: "left", cellWidth: 155 }, 1: { cellWidth: 32 }, 2: { cellWidth: 50 }, 3: { cellWidth: 36 } }
    }));
    y3 = (doc.lastAutoTable && doc.lastAutoTable.finalY) || y3 + 20;

    const LIM_DESP = 150;
    const listaDesp = cx.despesasDet.length > LIM_DESP
      ? cx.despesasDet.slice().sort((a, b) => Math.abs(b.valor) - Math.abs(a.valor)).slice(0, LIM_DESP)
      : cx.despesasDet;
    y3 = espaco(y3, 28, TIT_P3);
    subtituloSecao(
      cx.despesasDet.length > LIM_DESP
        ? `Detalhamento de despesa no período (${LIM_DESP} maiores de ${cx.despesasDet.length})`
        : "Detalhamento de despesa no período",
      y3
    );
    doc.autoTable(tabelaOpts(TIT_P3, {
      startY: y3 + 2,
      styles: { font: "helvetica", fontSize: 6.9, cellPadding: 1.15, textColor: T.TXT, halign: "right", valign: "middle" },
      head: [["Data", "Credor", "Documento", "Empreendimento", "Valor (R$)"]],
      body: listaDesp.length
        ? linhasPorGrupoEPlano(listaDesp, 5, (r) => [
          r.data ? this.dataBr(r.data) : "-",
          this.pdfTextoSeguro(r.pessoa || r.historico || "-"),
          this.pdfTextoSeguro(r.documento),
          this.pdfTextoSeguro(r.obraNome),
          brl(r.valor)
        ], (r) => r.grupoDfc, "", "Outras despesas")
        : [["-", "Nenhuma saída lançada neste recorte.", "-", "-", "0,00"]],
      foot: [[{ content: "Total das despesas", colSpan: 3, styles: { halign: "left" } }, cx.despesasDet.length > LIM_DESP ? `${LIM_DESP} maiores de ${cx.despesasDet.length}` : "", brl(cx.saida)]],
      columnStyles: {
        0: { halign: "center", cellWidth: 20 },
        1: { halign: "left", cellWidth: 95 },
        2: { halign: "left", cellWidth: 40 },
        3: { halign: "left", cellWidth: 88 },
        4: { cellWidth: 30 }
      }
    }));
    y3 = (doc.lastAutoTable && doc.lastAutoTable.finalY) || y3 + 20;

    // ---- Quadros 06, 07 e 08: Vendas, Distratos e Posição de Estoque ----
    const TIT_P5 = "Vendas, Distratos e Posição de Estoque";
    doc.addPage();
    cab(TIT_P5);
    let y5 = 25;
    secao(6, "Vendas do período", y5);
    const bodyVendas = cm.porObra.map((o) => [
      o.nome,
      String(o.vendas),
      brl(o.vgv),
      o.vendas ? brl(o.vgv / o.vendas) : "-",
      String(o.distratos),
      brl(o.vgvD),
      brl(o.vgv - o.vgvD)
    ]);
    doc.autoTable(tabelaOpts(TIT_P5, {
      startY: y5 + 3,
      head: [["Empreendimento", "Vendas", "VGV vendas (R$)", "Ticket médio", "Distratos", "VGV distratos (R$)", "VGV líquido (R$)"]],
      body: bodyVendas.length ? bodyVendas : [["Nenhuma venda ou distrato no período.", "0", "0,00", "-", "0", "0,00", "0,00"]],
      foot: [["Total", String(cm.vendas.length), brl(cm.vgv), cm.vendas.length ? brl(cm.ticket) : "-", String(cm.distratos.length), brl(cm.vgvD), brl(cm.vgv - cm.vgvD)]],
      columnStyles: { 0: { halign: "left", cellWidth: 85 }, 6: { fontStyle: "bold" } }
    }));
    y5 = (doc.lastAutoTable && doc.lastAutoTable.finalY) || y5 + 20;

    if (cm.vendas.length) {
      const listaV = cm.vendas.slice().sort((a, b) => String(a.data || "").localeCompare(String(b.data || "")));
      y5 = espaco(y5, 28, TIT_P5);
      subtituloSecao(`Contratos vendidos no período (${listaV.length})`, y5);
      doc.autoTable(tabelaOpts(TIT_P5, {
        startY: y5 + 2,
        // 11/12/2026 (manual do Portal do Parceiro, diretor Paulo): o PDF vai ao parceiro sem nome, CPF ou contato de compradores.
        head: [["Data", "Unidade", "Parcelas", "Situação", "Valor de venda (R$)"]],
        body: listaV.map((v) => [
          v.data ? this.dataBr(v.data) : "-",
          this.pdfTextoSeguro(v.unidadeNomes || "-"),
          v.parcelas ? String(v.parcelas) : "-",
          this.pdfTextoSeguro(v.situacao || "-"),
          brl(v.valor)
        ]),
        foot: [[`Total (${listaV.length} contrato(s))`, "", "", "", brl(cm.vgv)]],
        columnStyles: {
          0: { halign: "center", cellWidth: 22 },
          1: { halign: "left", cellWidth: 110 },
          2: { cellWidth: 30 },
          3: { halign: "left", cellWidth: 61 },
          5: { cellWidth: 50, fontStyle: "bold" }
        }
      }));
      y5 = (doc.lastAutoTable && doc.lastAutoTable.finalY) || y5 + 20;
    }

    if (cm.distratos.length) {
      y5 = espaco(y5, 34, TIT_P5);
      secao(7, "Distratos do período", y5);
      y5 += 3;
      const gi = cm.gruposInic;
      const bwInic = (T.W - 2 * T.M - 6) / 2;
      [
        { tit: "Iniciativa do cliente · prefixo 1", qtd: gi["1"].qtd, vgv: gi["1"].vgv, cor: T.VERDE },
        { tit: "Iniciativa da empresa · prefixo 2", qtd: gi["2"].qtd, vgv: gi["2"].vgv, cor: T.LARANJA }
      ].forEach((b, idx) => {
        const bx = T.M + idx * (bwInic + 6);
        doc.setDrawColor(...T.BORDA);
        doc.setFillColor(255, 255, 255);
        doc.roundedRect(bx, y5, bwInic, 12, 1.5, 1.5, "FD");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7.5);
        doc.setTextColor(...b.cor);
        doc.text(b.tit, bx + 4, y5 + 4.8);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        doc.setTextColor(...T.TXT);
        doc.text(`${b.qtd} distrato(s) · ${this.pdfMoeda(b.vgv)}`, bx + bwInic - 4, y5 + 9.2, { align: "right" });
      });
      y5 += 15;
      const bodyMot = cm.motivos.map((m) => [this.pdfTextoSeguro(m.motivo), String(m.qtd), brl(m.vgv), pc(m.vgv, cm.vgvD)]);
      doc.autoTable(tabelaOpts(TIT_P5, {
        startY: y5,
        head: [["Motivo de cancelamento", "Contratos", "VGV (R$)", "% VGV"]],
        body: bodyMot,
        columnStyles: { 0: { halign: "left", cellWidth: 165 } }
      }));
      y5 = (doc.lastAutoTable && doc.lastAutoTable.finalY) || y5 + 18;

      y5 = espaco(y5, 26, TIT_P5);
      subtituloSecao(`Contratos distratados no período (${cm.distratos.length})`, y5);
      doc.autoTable(tabelaOpts(TIT_P5, {
        startY: y5 + 2,
        head: [["Cancelamento", "Unidade", "Valor contrato (R$)", "Motivo"]],
        body: cm.distratos.map((v) => [
          v.dataCancel ? this.dataBr(v.dataCancel) : (v.data ? this.dataBr(v.data) : "-"),
          this.pdfTextoSeguro(v.unidadeNomes || "-"),
          brl(v.valor),
          this.pdfTextoSeguro(v.motivo || "Não informado")
        ]),
        foot: [[`Total (${cm.distratos.length})`, "", brl(cm.vgvD), ""]],
        columnStyles: { 0: { halign: "center", cellWidth: 24 }, 1: { halign: "left", cellWidth: 90 }, 2: { cellWidth: 40, fontStyle: "bold" }, 3: { halign: "left", cellWidth: 119 } }
      }));
      y5 = (doc.lastAutoTable && doc.lastAutoTable.finalY) || y5 + 20;
    }

    y5 = espaco(y5, 32, TIT_P5);
    secao(8, "Posição de estoque e lotes", y5);
    const mapaCt = {};
    d.est.contratos.forEach((c) => { mapaCt[String(c.id || c.nome)] = c; mapaCt[String(c.nome)] = c; });
    const bodyEst = d.est.obras.map((o) => {
      const c = mapaCt[String(o.id)] || mapaCt[String(o.nome)] || { ativos: 0, quitados: 0 };
      return [
        o.nome,
        String(o.total),
        String(o.vendidos),
        String(o.disponiveis),
        String(o.reserva),
        pc(o.vendidos, o.total),
        String(c.ativos),
        String(c.quitados)
      ];
    });
    const totAtivos = d.est.contratos.reduce((s, c) => s + (Number(c.ativos) || 0), 0);
    const totQuit = d.est.contratos.reduce((s, c) => s + (Number(c.quitados) || 0), 0);
    doc.autoTable(tabelaOpts(TIT_P5, {
      startY: y5 + 3,
      head: [["Empreendimento", "Lotes", "Vendidos", "Disponíveis", "Reserva téc.", "% Vendido", "Ativos", "Quitados"]],
      body: bodyEst.length ? bodyEst : [["Nenhuma unidade encontrada.", "0", "0", "0", "0", "-", "0", "0"]],
      foot: [["Total", String(et.total), String(et.vendidos), String(et.disponiveis), String(et.reserva), pc(et.vendidos, et.total), String(totAtivos), String(totQuit)]],
      columnStyles: { 0: { halign: "left", cellWidth: 95 } }
    }));
    y5 = (doc.lastAutoTable && doc.lastAutoTable.finalY) || y5 + 22;

    if (d.est.unidades.length && d.est.unidades.length <= 120) {
      y5 = espaco(y5, 28, TIT_P5);
      subtituloSecao("Lotes não vendidos em estoque", y5);
      doc.autoTable(tabelaOpts(TIT_P5, {
        startY: y5 + 2,
        styles: { font: "helvetica", fontSize: 6.9, cellPadding: 1.1, textColor: T.TXT, halign: "right", valign: "middle" },
        head: [["Unidade", "Empreendimento", "Área (m2)", "Situação"]],
        body: d.est.unidades.map((u) => [
          this.pdfTextoSeguro(u.nome),
          this.pdfTextoSeguro(u.obraNome),
          u.area > 0 ? u.area.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "-",
          this.pdfTextoSeguro(u.sit)
        ]),
        columnStyles: { 0: { halign: "left", cellWidth: 55 }, 1: { halign: "left", cellWidth: 115 }, 2: { cellWidth: 43 }, 3: { halign: "left", cellWidth: 60 } }
      }));
      y5 = (doc.lastAutoTable && doc.lastAutoTable.finalY) || y5 + 20;
    }

    // ---- Quadro 09 & Quadro 10: Carteira de Recebíveis e Inadimplência ----
    const TIT_P4 = "Carteira de Recebíveis e Inadimplência";
    doc.addPage();
    cab(TIT_P4);
    let y4 = 25;
    secao(9, "Carteira de recebíveis", y4);
    let yRes = y4 + 9;
    const co = d.cartObras.obras || [];
    subtituloSecao("Resumo da carteira por empreendimento", yRes);
    const sumCo = co.reduce((a, o) => ({
      ct: a.ct + o.contratos,
      at: a.at + o.ativos,
      rec: a.rec + o.recebidoMes,
      ab: a.ab + o.aberto,
      ve: a.ve + o.vencido
    }), { ct: 0, at: 0, rec: 0, ab: 0, ve: 0 });
    const bodyCo = co.map((o) => [
      o.nome,
      String(o.contratos),
      String(o.ativos),
      brl(o.recebidoMes),
      brl(o.aberto),
      brl(o.vencido),
      o.aberto > 0.5 ? pc(o.vencido, o.aberto) : "0,0%"
    ]);
    doc.autoTable(tabelaOpts(TIT_P4, {
      startY: yRes + 2,
      head: [["Empreendimento", "Contratos", "Ativos", "Recebido mês (R$)", "Em aberto (R$)", "Vencido (R$)", "Inadimplência"]],
      body: bodyCo.length ? bodyCo : [["Nenhum título na carteira.", "0", "0", "0,00", "0,00", "0,00", "-"]],
      foot: [["Total", String(sumCo.ct), String(sumCo.at), brl(sumCo.rec), brl(sumCo.ab), brl(sumCo.ve), sumCo.ab > 0.5 ? pc(sumCo.ve, sumCo.ab) : "0,0%"]],
      columnStyles: { 0: { halign: "left", cellWidth: 92 } }
    }));
    yRes = (doc.lastAutoTable && doc.lastAutoTable.finalY) || yRes + 20;

    // Cor fixa de cada empreendimento nos gráficos da carteira e da inadimplência
    const corObra = this.pdfCoresObras(T, ct.obras);
    // 12 meses + cabeçalho + total, inteiros na mesma página (senão começava numa página e seguia na outra)
    const altMeses = 19 + (ct.meses.length + 2) * 6.2;
    const y4Top = espaco(yRes, Math.max(altMeses, 85), TIT_P4) + 3;
    const colEsqW = 112;
    const colDirX = T.M + colEsqW + 6;
    const colDirW = T.W - T.M - colDirX;

    subtituloSecao("Recebimentos previstos", y4Top);
    // títulos menores de cada tabela, um espaço abaixo do título "Recebimentos previstos"
    const yTabs = y4Top + 7.5;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...T.VERDE);
    doc.text("Próximos 12 meses", T.M, yTabs);
    // Mês, total a receber (da parceria, quando houver) e o valor de cada sócio pelo seu % de participação.
    const valorMes = (m) => Number(ct.parceria ? m.parceiro : m.empresa) || 0;
    const sociosMes = (d.sociosInfo || []).filter((sc) => (Number(sc.pct) || 0) > 0);
    // Cabeçalho do sócio: só o primeiro nome (SOMA, TADEU, OCA…) e o % de participação.
    const cabSocio = (sc) => {
      const primeiro = this.pdfTextoSeguro(String(sc.nome || "-").trim()).split(/\s+/)[0] || "-";
      // padrão: nome em cima e % embaixo, centralizado
      return { content: primeiro + "\n" + (Number(sc.pct) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + "%", styles: { halign: "center" } };
    };
    const colMesW = 30;
    const colValW = sociosMes.length ? (colEsqW - colMesW) / (sociosMes.length + 1) : colEsqW - colMesW;
    const headMes = [["Mês", "Total (R$)"].concat(sociosMes.map((sc) => cabSocio(sc, colValW)))];
    const bodyMes = ct.meses.map((m) => [m.nome, brl(valorMes(m))].concat(sociosMes.map((sc) => brl((valorMes(m) * (Number(sc.pct) || 0)) / 100))));
    const sumMes12 = ct.meses.reduce((acc, m) => acc + valorMes(m), 0);
    const footMes = [["Total 12 meses", brl(sumMes12)].concat(sociosMes.map((sc) => brl(ct.meses.reduce((acc, m) => acc + (valorMes(m) * (Number(sc.pct) || 0)) / 100, 0))))];
    const colsMes = { 0: { halign: "left", cellWidth: colMesW } };
    for (let i = 1; i <= sociosMes.length + 1; i++) colsMes[i] = { cellWidth: colValW };
    colsMes[1].fontStyle = "bold";
    doc.autoTable(tabelaOpts(TIT_P4, {
      startY: yTabs + 2,
      tableWidth: colEsqW,
      margin: { top: 24.5, left: T.M, right: T.W - T.M - colEsqW, bottom: 13 },
      styles: { font: "helvetica", fontSize: 7.2, cellPadding: 1.25, textColor: T.TXT, halign: "right", valign: "middle" },
      head: headMes,
      body: bodyMes,
      foot: footMes,
      columnStyles: colsMes
    }));
    const yEsq = (doc.lastAutoTable && doc.lastAutoTable.finalY) || y4Top + 40;

    let yDir = yTabs;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...T.VERDE);
    doc.text("Até a última parcela", colDirX, yDir);
    const colObraW = 46;
    const colUltW = 19;
    const colUltValW = (colDirW - colObraW - colUltW) / (sociosMes.length + 1);
    const pctSoc = (v, sc) => ((Number(v) || 0) * (Number(sc.pct) || 0)) / 100;
    const bodyUlt = ct.obras.map((o) => [this.pdfNomeCurtoObra(o.nome), o.ultima ? this.dataBr(o.ultima) : "-", brl(o.ateUltima)]
      .concat(sociosMes.map((sc) => brl(pctSoc(o.ateUltima, sc)))));
    const totUlt = ct.obras.reduce((s, o) => s + (Number(o.ateUltima) || 0), 0);
    const colsUlt = { 0: { halign: "left", cellWidth: colObraW }, 1: { halign: "center", cellWidth: colUltW } };
    for (let i = 2; i <= sociosMes.length + 2; i++) colsUlt[i] = { cellWidth: colUltValW };
    colsUlt[2].fontStyle = "bold";
    doc.autoTable(tabelaOpts(TIT_P4, {
      startY: yDir + 2,
      tableWidth: colDirW,
      margin: { top: 24.5, left: colDirX, right: T.M, bottom: 13 },
      styles: { font: "helvetica", fontSize: 7.2, cellPadding: 1.25, textColor: T.TXT, halign: "right", valign: "middle" },
      head: [["Empreendimento", "Última", "Total (R$)"].concat(sociosMes.map((sc) => cabSocio(sc, colUltValW)))],
      body: bodyUlt.length ? bodyUlt : [["Sem parcelas futuras.", "-", "0,00"].concat(sociosMes.map(() => "0,00"))],
      foot: [["Total", "-", brl(totUlt)].concat(sociosMes.map((sc) => brl(pctSoc(totUlt, sc))))],
      columnStyles: colsUlt
    }));
    yDir = (doc.lastAutoTable && doc.lastAutoTable.finalY) || yDir + 24;
    if (ct.porAno && ct.porAno.length) {
      const yG = yDir + 5;
      // o gráfico termina junto com a tabela dos 12 meses (sem sobrar espaço em branco embaixo dela)
      const hG = Math.min(T.H - 14 - yG, Math.max(40, yEsq - yG));
      if (hG >= 40) yDir = this.pdfDesenharCarteiraTempo(doc, T, colDirX, yG, colDirW, hG, ct.porAno, ct.obras);
    }

    let yCart = Math.max(yEsq, yDir);

    const listaCtCart = d.cartObras.lista || [];
    if (listaCtCart.length && listaCtCart.length <= 80) {
      yCart = espaco(yCart, 28, TIT_P4);
      subtituloSecao(`Relação de contratos da carteira (${listaCtCart.length})`, yCart);
      const ordCt = listaCtCart.slice().sort((a, b) => String(a.unidade || "").localeCompare(String(b.unidade || ""), "pt-BR", { numeric: true }));
      doc.autoTable(tabelaOpts(TIT_P4, {
        startY: yCart + 2,
        styles: { font: "helvetica", fontSize: 6.9, cellPadding: 1.1, textColor: T.TXT, halign: "right", valign: "middle" },
        head: [["Unidade", "Título", "Recebido mês (R$)", "Em aberto (R$)", "Vencido (R$)", "Situação"]],
        body: ordCt.map((b) => {
          const sit = b.status !== "Ativo" ? "Quitado" : ((Number(b.vencido) || 0) > 0.009 ? "Inadimplente" : "Adimplente");
          return [
            this.pdfTextoSeguro(b.unidade || "-"),
            this.pdfTextoSeguro(String(b.id || "-")),
            brl(b.recebidoMes),
            brl((Number(b.aVencer) || 0) + (Number(b.vencido) || 0)),
            brl(b.vencido),
            sit
          ];
        }),
        columnStyles: {
          0: { halign: "left", cellWidth: 70 },
          1: { halign: "left", cellWidth: 30 },
          5: { halign: "left", cellWidth: 30 }
        }
      }));
      yCart = (doc.lastAutoTable && doc.lastAutoTable.finalY) || yCart + 20;
    }

    const hInad = 50;
    yCart = espaco(yCart, hInad + 8, TIT_P4);
    secao(10, "Inadimplência", yCart);
    const yInad = yCart + 5;
    const wVenc = 104;
    const itensVenc = ct.obras.filter((o) => o.vencido > 0.009)
      .map((o) => ({ rot: this.pdfTextoSeguro(this.pdfNomeCurtoObra(o.nome)), v: o.vencido, cor: corObra(o) }));
    this.pdfCartaoRosca(doc, T, T.M, yInad, wVenc, hInad, "Total em atraso · vencido", itensVenc,
      this.pdfValorCurto(ct.atraso), ct.empresa > 0.5 ? pc(ct.atraso, ct.empresa) + " da carteira" : "vencido", (v) => this.pdfValorCurto(v));
    this.pdfCartaoBarrasFaixa(doc, T, T.M + wVenc + 6, yInad, T.W - 2 * T.M - wVenc - 6, hInad, "Classificação do atraso", ct.aging, ct.obras, corObra);
    yCart = yInad + hInad;


    // Rodapé institucional em todas as páginas
    const totalPaginas = doc.getNumberOfPages();
    for (let p = 1; p <= totalPaginas; p++) {
      doc.setPage(p);
      doc.setDrawColor(...T.BORDA);
      doc.line(T.M, T.H - 9, T.W - T.M, T.H - 9);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(...T.CINZA);
      doc.text("Documento confidencial · uso exclusivo dos parceiros do empreendimento · Fonte: Integra (Sienge).", T.M, T.H - 5);
      doc.text(`Emitido em ${d.hojeBr}  |  Página ${p} de ${totalPaginas}`, T.W - T.M, T.H - 5, { align: "right" });
    }

    // Capa (01 Identificação) em retrato, desenhada por último e movida para a primeira página:
    // assim o rodapé e a numeração acima ficam só nas páginas do relatório.
    await this.pdfDesenharCapa(doc, T, d, fmtPctCurto);

    const slug = String(d.empresaSemNum || d.parceiroCurto || this.companyId || "parceria")
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
    const nomePdf = `prestacao-contas-${slug || "empresa"}-${d.per.start.slice(0, 7)}.pdf`;
    if (opcoes && opcoes.retornar) return { bytes: doc.output("arraybuffer"), nome: nomePdf };
    doc.save(nomePdf);
  },

  /* ---------- Títulos de distribuição no Sienge ----------
     Um título a pagar por sócio/parceiro com o valor a distribuir (o mesmo do PDF), vencimento na data do
     repasse e os dados da Parametrização da Parceria (credor, CC do título, plano financeiro, tipo de documento
     e conta bancária). O que já foi criado fica registrado no banco do Integra (configuracoes,
     "prestacao_titulos/<parceria>/<AAAA-MM>") para não criar de novo, e também é conferido no Sienge. */
  TITULO_DEPARTAMENTO: 31, // Tesouraria (o mesmo do Mútuo)
  PERM_TITULOS: "sub_fin_cp_prestacao_titulos_editar",

  podeGerarTitulos() {
    return typeof window.hasCrmPerm === "function" && window.hasCrmPerm(this.PERM_TITULOS) === true;
  },

  /** Parceria (tipo "parceria" na Configuração): parte do parceiro em cada empreendimento.
      Cada lançamento entra conta a conta com o % do parceiro da obra (ou o % próprio da conta, quando cadastrado);
      contas fora da parceria ficam de fora. Repasses pagos no mês (distribuição anterior) não entram. */
  calcularParceria() {
    const PP = window.ParametrizacaoParceiroApp;
    const part = this.activePartnership();
    if (!PP || !part || typeof PP.kindOf !== "function" || PP.kindOf(part) !== "parceria") return null;
    const conf = this.conferencias || { receitas: [], despesas: [] };
    const porObra = {};
    // Obra do centro de custo; se o centro não estiver na lista da obra (ex.: distrato lançado só no CC da obra),
    // acha pela obra do código (13600 -> 136).
    const obraDe = (cc) => (typeof PP.obraForCostCenter === "function" ? PP.obraForCostCenter(part, cc) : null)
      || (part.obras || []).find((o) => String(o.code || "") === String(this.obraDe(cc)))
      || null;
    // Plano financeiro de distrato: sempre despesa, no % da parceria da obra, mesmo sem o rateio aplicado no Sienge.
    const ehDistrato = (c) => /distrat/i.test(String(c.nome || "") + " " + String(c.codigo || ""));
    const garantir = (o) => {
      const k = String(o.code || "");
      if (!porObra[k]) {
        const cc0 = (o.costCenters || [])[0];
        const nome = this.rotuloObra(this.chaveObra(cc0 ? cc0.id : k + "00"));
        porObra[k] = { code: k, nome, pct: Number(PP.pctObra(o)) || 0, rec: 0, desp: 0, recP: 0, despP: 0, distrato: 0 };
      }
      return porObra[k];
    };
    const fator = (o, c) => {
      if (c.amarrada === false) return 0;
      const id = String(c.contaId || "");
      const sh = o.accountShares || {};
      if (id && Object.prototype.hasOwnProperty.call(sh, id)) {
        const n = Number(sh[id]);
        if (Number.isFinite(n)) return n / 100;
      }
      return (Number(PP.pctObra(o)) || 0) / 100;
    };
    const somar = (rows, despesa) => (rows || []).forEach((r) => {
      // (despesa que entra no banco, como a retenção da nota, já vem negativa da conferência)
      const sinal = despesa ? 1 : (r.redutora ? -1 : 1);
      (r.contas || []).forEach((c) => {
        const o = obraDe(c.cc);
        if (!o) return;
        const g = garantir(o);
        if (ehDistrato(c)) {
          const vd = Math.abs(Number(c.valor) || 0);
          g.desp += vd;
          g.despP += vd * (Number(PP.pctObra(o)) || 0) / 100;
          g.distrato += vd;
          return;
        }
        const v = (Number(c.valor) || 0) * sinal;
        const vp = v * fator(o, c);
        if (despesa) { g.desp += v; g.despP += vp; } else { g.rec += v; g.recP += vp; }
      });
    });
    somar(conf.receitas, false);
    somar(conf.despesas, true);
    // Distratos que caíram em "repasses" (nome do plano) também entram como despesa da obra.
    (conf.repasses || []).forEach((r) => {
      if ((r.contas || []).some(ehDistrato)) somar([{ contas: (r.contas || []).filter(ehDistrato) }], true);
    });
    const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
    const obras = Object.values(porObra)
      .map((g) => Object.assign(g, { rec: r2(g.rec), desp: r2(g.desp), recP: r2(g.recP), despP: r2(g.despP), distrato: r2(g.distrato), saldoP: r2(g.recP - g.despP) }))
      .sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR", { numeric: true }));
    const soma = (k) => r2(obras.reduce((a, g) => a + g[k], 0));
    // Parceiros: com dois ou mais, cada um tem a sua fatia (% do cadastro); com um só, fica com 100% da parte.
    const credores = (part.socios || []).filter((x) => x && (x.id || x.name));
    const fatias = typeof PP.pedeFatiaCredor === "function" && PP.pedeFatiaCredor(part);
    const parceiros = credores.map((x) => ({ socio: x, nome: String(x.name || ("Credor " + x.id)).trim(), fatia: fatias ? (Number(x.sharePct) || 0) : (credores.length === 1 ? 100 : 0) }));
    // % do parceiro no empreendimento: o da obra quando todas têm o mesmo; senão, a proporção apurada no mês.
    const pcts = [...new Set((part.obras || []).filter((o) => o && o.code).map((o) => Number(PP.pctObra(o)) || 0))];
    const recT = soma("rec") - soma("desp");
    const pctParte = pcts.length === 1 ? pcts[0] : (Math.abs(recT) > 0.004 ? Math.round(soma("saldoP") * 100 / recT * 10000) / 10000 : 0);
    return { obras, rec: soma("rec"), desp: soma("desp"), recP: soma("recP"), despP: soma("despP"), total: soma("saldoP"), parceiros, pctParte };
  },

  /** Saldo a distribuir e o valor de cada sócio/parceiro (mesma conta do PDF). */
  distribuicaoApurada(d) {
    const cx = d.caixa;
    const ret = d.retencao ? d.retencao.total : 0;
    const saldoConta = d.retencao && d.retencao.saldoConta != null ? d.retencao.saldoConta : cx.saldoCcAtual;
    const ehMista = !!(d.mista && d.mista.linhas.length);
    const parceria = !ehMista ? (d.parceria || null) : null;
    let saldoDist;
    let saldoDistSub;
    const resultadoMes = !ehMista && !parceria && this.distribuiResultadoMes();
    const PPd = window.ParametrizacaoParceiroApp;
    const parteEmpresa = !!(parceria && PPd && typeof PPd.parteEmpresaTransferencia === "function"
      && PPd.parteEmpresaTransferencia(this.activePartnership()));
    if (ehMista) {
      // Terrenista (receita - despesa na parte dele) + empreendedores
      saldoDist = (Number(d.mista.base) || 0) + d.mista.linhas.reduce((a, r) => a + (Number(r.liquido) || 0), 0);
      saldoDistSub = "Terrenista e empreendedores" + (d.dataRepasse ? " · repasse " + this.dataBr(d.dataRepasse) : "");
    } else if (parceria && parteEmpresa) {
      // Parceria em SPE própria (Taguaí): 100% do resultado; a parte da empresa sai por transferência.
      saldoDist = parceria.rec - parceria.desp - ret;
      saldoDistSub = d.retencao ? "Receita - despesas - retenção" : "Receita - despesas do mês";
    } else if (parceria) {
      // Parceria: receita - despesas do mês na parte do parceiro (sem saldo anterior nem saldo em conta)
      saldoDist = parceria.total - ret;
      saldoDistSub = d.retencao ? "Parte do parceiro - retenção" : "Receitas - despesas na parte do parceiro";
    } else if (resultadoMes) {
      // Sociedade com "Resultado do mês" na configuração: receita - despesas, sem saldo anterior.
      saldoDist = cx.saldo - ret;
      saldoDistSub = d.retencao ? "Receita - despesas - retenção" : "Receita - despesas do mês";
    } else if (saldoConta != null) {
      saldoDist = saldoConta - ret;
      saldoDistSub = d.retencao ? "Saldo em conta - retenção" : "Saldo em conta";
    } else {
      saldoDist = cx.saldo - ret;
      saldoDistSub = d.retencao ? "Resultado do mês - retenção" : "Resultado do mês";
    }
    const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
    let socios = [];
    if (parceria) {
      const parteParc = parceria.total - ret;
      const temHold = parceria.parceiros.some((x) => ((x.socio && x.socio.holdings) || []).some((h) => Number(h.sharePct) > 0));
      // Com a parte da empresa ou holdings, o % é sobre 100% do empreendimento (como no modelo antigo);
      // sem eles, continua a fatia de cada parceiro dentro da parte da parceria.
      const absoluto = parteEmpresa || temHold;
      const pctParte = Number(parceria.pctParte) || 0;
      if (parteEmpresa) {
        const emp = d.empresaSemNum || (this.activePartnership() || {}).companyName || "Empresa";
        const cfgE = typeof PPd.parteEmpresaCfg === "function" ? PPd.parteEmpresaCfg(this.activePartnership()) : { modo: "transferencia" };
        const porTitulo = cfgE.modo === "titulo";
        socios.push({
          tipo: "empresa",
          modo: porTitulo ? "titulo" : "transferencia",
          cfg: cfgE,
          socio: {},
          // Por título: aparece o credor que recebe (ex.: Moura Leite); por transferência, a própria empresa.
          nome: porTitulo ? (cfgE.credorNome || "Credor da parte da empresa") : emp,
          pct: Math.round((100 - pctParte) * 10000) / 10000,
          valor: r2(saldoDist - parteParc)
        });
      }
      parceria.parceiros.forEach((x) => {
        const valorP = r2((parteParc * x.fatia) / 100);
        const pctP = pctParte * x.fatia / 100;
        const comps = (PPd && typeof PPd.companies === "function") ? PPd.companies() : [];
        const hold = ((x.socio && x.socio.holdings) || []).filter((h) => Number(h.sharePct) > 0 && pctP > 0).map((h) => {
          const c = comps.find((e) => String(e.id) === String(h.companyId));
          return {
            tipo: "holding",
            holdingDe: x.socio,
            companyId: String(h.companyId),
            cnpj: c ? String(c.cnpj || "") : "",
            ccTitulo: String(h.ccTitulo || ""),
            ccTituloNome: String(h.ccTituloNome || ""),
            planoId: String(h.planoId || ""),
            planoNome: String(h.planoNome || ""),
            docTipo: String(h.docTipo || ""),
            socio: {},
            nome: c ? String(c.name || "") : String(h.name || h.companyId),
            pct: Number(h.sharePct),
            valor: r2(valorP * Number(h.sharePct) / pctP)
          };
        });
        const somaH = r2(hold.reduce((a, h) => a + h.valor, 0));
        socios.push({
          socio: x.socio,
          nome: x.nome,
          pct: absoluto ? Math.round((pctP - hold.reduce((a, h) => a + h.pct, 0)) * 10000) / 10000 : x.fatia,
          valor: r2(valorP - somaH),
          // O título do parceiro leva a parte inteira dele; as holdings recebem da empresa do parceiro.
          valorTitulo: valorP,
          pctTitulo: absoluto ? Math.round(pctP * 10000) / 10000 : x.fatia,
          holdingsValor: somaH
        });
        hold.forEach((h) => socios.push(h));
      });
    } else if (ehMista) {
      // Terrenista primeiro (também gera título), depois os empreendedores no % efetivo.
      const t = d.mista.terrenista;
      socios = (t ? [{ socio: t, nome: t.name || "Terrenista", pct: Number(d.mista.terrPct) || 0, valor: r2(d.mista.base) }] : [])
        .concat(d.mista.linhas.map((r) => ({
          socio: r.socio || {},
          nome: (r.socio && r.socio.name) || "-",
          pct: Number(r.efetivo) || Number(r.share) || 0,
          valor: r2(r.liquido)
        })));
    } else {
      const part = this.activePartnership();
      const brutos = (part && Array.isArray(part.socios) ? part.socios : []).filter((s) => s && (s.name || s.id));
      socios = d.sociosInfo.map((sc, i) => ({
        socio: brutos[i] || {},
        nome: sc.nome,
        pct: sc.pct,
        valor: r2((saldoDist * (Number(sc.pct) || 0)) / 100)
      }));
    }
    return { saldoConta, ehMista, parceria, parteEmpresa, resultadoMes, saldoDist, saldoDistSub, socios };
  },

  chaveRegistroTitulos() {
    const pad = (n) => String(n).padStart(2, "0");
    return "prestacao_titulos/" + String(this.partnershipId || "") + "/" + this.year + "-" + pad(this.month);
  },

  async lerRegistroTitulos() {
    const DN = window.DadosNucleo;
    if (!DN || typeof DN.lerConfiguracao !== "function" || !this.partnershipId) return {};
    let v = await DN.lerConfiguracao(this.chaveRegistroTitulos());
    if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
    return v && typeof v === "object" ? v : {};
  },

  /** Funde "parte" no registro do mês desta parceria, sem perder o que outra pessoa gravou. */
  async gravarRegistroTitulos(parte) {
    const DN = window.DadosNucleo;
    if (!DN || typeof DN.trocarConfiguracao !== "function") throw new Error("O banco do Integra não está disponível.");
    return DN.trocarConfiguracao(this.chaveRegistroTitulos(), (atual) => {
      let o = atual;
      if (typeof o === "string") { try { o = JSON.parse(o); } catch (e) { o = null; } }
      o = o && typeof o === "object" ? o : {};
      const titulos = Object.assign({}, o.titulos || {}, (parte && parte.titulos) || {});
      return Object.assign({}, o, parte || {}, { titulos });
    });
  },

  // ---------- Sienge (mesmo caminho da tela Mútuo) ----------
  siengeBase() {
    const base = (window.SIENGE_CONFIG && window.SIENGE_CONFIG.baseUrl) || "/api/sienge-proxy";
    return String(base).replace(/\/$/, "");
  },
  siengeAuth() {
    const c = window.SIENGE_CONFIG;
    if (!c || !c.user) return "";
    return "Basic " + btoa(c.user + ":" + c.pass);
  },
  async siengeReq(path, options) {
    const opts = Object.assign({}, options || {});
    opts.headers = Object.assign({ Authorization: this.siengeAuth(), Accept: "application/json" }, opts.headers || {});
    const espera = (ms) => new Promise((r) => setTimeout(r, ms));
    let ultimo = null;
    for (let t = 0; t < 3; t++) {
      const res = await fetch(this.siengeBase() + path, opts);
      const text = await res.text();
      let body = null;
      try { body = text ? JSON.parse(text) : null; } catch (e) { body = text; }
      if (res.ok) return { res, body, status: res.status };
      if (res.status === 404) return { res, body: null, status: 404 };
      const msg = (body && (body.clientMessage || body.message || body.developerMessage)) || (typeof body === "string" && body) || ("Sienge " + res.status);
      ultimo = new Error(msg);
      ultimo.status = res.status;
      // POST só repete quando o Sienge nem recebeu (limite de uso); nos demais erros, para para não duplicar.
      if (res.status !== 429 && (String(opts.method || "GET").toUpperCase() !== "GET" || res.status < 500)) break;
      await espera([2000, 5000, 10000][t]);
    }
    throw ultimo;
  },
  listaSienge(body) {
    return (body && (body.results || body.data)) || (Array.isArray(body) ? body : []);
  },

  /** Número do documento do título: mês/ano da competência (ex.: 11/2026). */
  numeroDocTitulo() {
    return String(this.month).padStart(2, "0") + "/" + this.year;
  },

  async tituloDistribuicaoNoSienge(credorId, docNumber, debtorId) {
    const per = this.periodBounds();
    const hoje = typeof window.localDateStr === "function" ? window.localDateStr(new Date()) : new Date().toISOString().slice(0, 10);
    const faixas = [[hoje, hoje], [per.start, per.end]];
    for (const f of faixas) {
      const r = await this.siengeReq("/bills?startDate=" + f[0] + "&endDate=" + f[1] + "&debtorId=" + encodeURIComponent(debtorId || this.companyId)
        + "&creditorId=" + encodeURIComponent(credorId) + "&limit=200");
      const achado = this.listaSienge(r.body).find((b) => String(b.documentNumber || "").trim().toUpperCase() === String(docNumber).toUpperCase());
      if (achado) return achado;
    }
    return null;
  },

  /** Linhas da conferência: o que vai virar título e o que falta em cada sócio. */
  async montarTitulos() {
    const d = this.pdfColetarDados();
    const dist = this.distribuicaoApurada(d);
    const reg = await this.lerRegistroTitulos();
    const feitos = reg.titulos || {};
    const PP = window.ParametrizacaoParceiroApp;
    const hoje = typeof window.localDateStr === "function" ? window.localDateStr(new Date()) : new Date().toISOString().slice(0, 10);
    const venc = d.dataRepasse || "";
    // Holdings internas: credor achado no Sienge pelo CNPJ da empresa da holding.
    const credHold = {};
    for (const x of dist.socios.filter((y) => y.tipo === "holding")) {
      const doc = String(x.cnpj || "").replace(/\D/g, "");
      if (!doc || Object.prototype.hasOwnProperty.call(credHold, doc)) continue;
      try {
        const r = await this.siengeReq("/creditors?cnpj=" + doc + "&limit=5");
        const c = this.listaSienge(r.body)[0];
        credHold[doc] = c ? { id: String(c.id), nome: String(c.name || "") } : null;
      } catch (e) {
        credHold[doc] = null;
      }
    }
    const itens = dist.socios.map((x) => {
      if (x.tipo === "empresa" && x.modo === "titulo") {
        // Parte da empresa por título para um credor (ex.: Moura Leite no Novo Horizonte), pago pela empresa da parceria.
        const c = x.cfg || {};
        const chaveE = "empresa:" + String(c.credorId || "");
        const faltaE = [];
        if (!c.credorId) faltaE.push("credor da parte da empresa");
        if (!(x.valor > 0.004)) faltaE.push("valor a distribuir maior que zero");
        if (!c.ccTitulo) faltaE.push("CC do título");
        if (!c.planoId) faltaE.push("plano financeiro");
        if (!c.docTipo) faltaE.push("tipo de documento");
        if (!venc) faltaE.push("data do repasse");
        else if (venc < hoje) faltaE.push("data do repasse a partir de hoje");
        const feitoE = feitos[chaveE] && feitos[chaveE].billId ? feitos[chaveE] : null;
        return {
          chave: chaveE,
          nome: x.nome,
          pct: x.pct,
          valor: x.valor,
          credorId: String(c.credorId || ""),
          cc: String(c.ccTitulo || ""),
          ccNome: c.ccTitulo ? c.ccTitulo + " " + (c.ccTituloNome || "") : "",
          ccRateio: c.ccTitulo ? [{ id: String(c.ccTitulo), nome: String(c.ccTituloNome || ""), pct: 100 }] : [],
          rateio: c.planoId ? [{ id: String(c.planoId), nome: String(c.planoNome || ""), pct: 100 }] : [],
          docTipo: String(c.docTipo || ""),
          banco: null,
          feito: feitoE,
          falta: faltaE,
          pronto: !feitoE && !faltaE.length
        };
      }
      if (x.tipo === "empresa") {
        // Parte da empresa: vai por transferência bancária, não vira título.
        return { chave: "empresa", nome: x.nome, pct: x.pct, valor: x.valor, transferencia: true, credorId: "", cc: "", ccNome: "", ccRateio: [], rateio: [], docTipo: "", banco: null, feito: null, falta: [], pronto: false };
      }
      if (x.tipo === "holding") {
        const s = x.holdingDe || {};
        const emp = PP && typeof PP.empresaDoParceiro === "function" ? PP.empresaDoParceiro(s) : null;
        const cred = credHold[String(x.cnpj || "").replace(/\D/g, "")] || null;
        const planosH = (PP && typeof PP.normalizarPlanos === "function" ? PP.normalizarPlanos(s) : (s.planos || [])).filter((pl) => pl && pl.id);
        // Plano e documento da própria holding; em branco, os do parceiro.
        const rateioH = x.planoId
          ? [{ id: x.planoId, nome: x.planoNome, pct: 100 }]
          : planosH.length === 1
          ? [{ id: planosH[0].id, nome: planosH[0].nome, pct: 100 }]
          : planosH.map((pl) => ({ id: pl.id, nome: pl.nome, pct: Number(pl.pct) || 0 }));
        const ccH = x.ccTitulo ? [{ id: String(x.ccTitulo), nome: String(x.ccTituloNome || ""), pct: 100 }] : [];
        const chaveH = "holding:" + x.companyId + ":" + String(s.id || "");
        const faltaH = [];
        if (!emp) faltaH.push("empresa do parceiro (pagadora)");
        if (!cred) faltaH.push("credor da holding no Sienge (CNPJ " + (x.cnpj || "?") + ")");
        if (!(x.valor > 0.004)) faltaH.push("valor a distribuir maior que zero");
        if (!ccH.length) faltaH.push("CC do título desta holding");
        const docH = String(x.docTipo || s.docTipo || "").trim();
        if (!rateioH.length) faltaH.push("plano financeiro");
        else if (rateioH.length > 1 && Math.abs(rateioH.reduce((a, r) => a + r.pct, 0) - 100) > 0.01) faltaH.push("percentuais dos planos somando 100%");
        if (!docH) faltaH.push("tipo de documento");
        if (!venc) faltaH.push("data do repasse");
        else if (venc < hoje) faltaH.push("data do repasse a partir de hoje");
        const feitoH = feitos[chaveH] && feitos[chaveH].billId ? feitos[chaveH] : null;
        return {
          chave: chaveH,
          nome: x.nome,
          pct: x.pct,
          valor: x.valor,
          credorId: cred ? cred.id : "",
          debtorId: emp ? String(emp.id) : "",
          pagadora: emp ? emp.id + " — " + (emp.name || "") : "",
          cc: ccH.map((c) => c.id).join(", "),
          ccNome: ccH.map((c) => c.id + " " + c.nome).join(" · "),
          ccRateio: ccH,
          rateio: rateioH,
          docTipo: docH,
          banco: null,
          feito: feitoH,
          falta: faltaH,
          pronto: !feitoH && !faltaH.length
        };
      }
      const s = x.socio || {};
      const chave = String(s.id || x.nome || "");
      const planos = (PP && typeof PP.normalizarPlanos === "function" ? PP.normalizarPlanos(s) : (s.planos || [])).filter((pl) => pl && pl.id);
      const somaPct = planos.reduce((a, pl) => a + (Number(pl.pct) || 0), 0);
      const rateio = planos.length === 1
        ? [{ id: planos[0].id, nome: planos[0].nome, pct: 100 }]
        : planos.map((pl) => ({ id: pl.id, nome: pl.nome, pct: Number(pl.pct) || 0 }));
      // Centros do título: na parceria podem ser vários; o valor se divide pelo saldo do parceiro de cada
      // empreendimento (a variação do 13301 é paga no 13300, a do 13401 no 13400...).
      const ccsTit = PP && typeof PP.ccsTitulo === "function" ? PP.ccsTitulo(s) : (s.ccTitulo ? [{ id: String(s.ccTitulo), nome: String(s.ccTituloNome || "") }] : []);
      let ccRateio = ccsTit.length === 1 ? [{ id: String(ccsTit[0].id), nome: ccsTit[0].nome, pct: 100 }] : [];
      let ccErro = "";
      if (ccsTit.length > 1) {
        const parc = dist.parceria;
        const obrasP = parc ? parc.obras : [];
        const doCc = (cc) => obrasP.find((o) => String(o.code) === String(this.obraDe(cc)));
        const bases = ccsTit.map((c) => ({ c, o: doCc(c.id) }));
        const semObra = bases.filter((b) => !b.o).map((b) => b.c.id);
        const negativos = bases.filter((b) => b.o && !(b.o.saldoP > 0.004)).map((b) => b.c.id);
        if (!parc) ccErro = "um centro só no título (vários centros valem para parceria)";
        else if (semObra.length) ccErro = "centro " + semObra.join(", ") + " sem empreendimento na parceria";
        else if (negativos.length) ccErro = "saldo do parceiro zerado ou negativo no centro " + negativos.join(", ");
        else {
          const soma = bases.reduce((a, b) => a + b.o.saldoP, 0);
          let acum = 0;
          ccRateio = bases.map((b, i) => {
            const pct = i === bases.length - 1 ? Math.round((100 - acum) * 10000) / 10000 : Math.round((b.o.saldoP * 100 / soma) * 10000) / 10000;
            acum += pct;
            return { id: String(b.c.id), nome: b.c.nome, pct };
          });
        }
      }
      const valorTit = x.valorTitulo != null ? x.valorTitulo : x.valor;
      const falta = [];
      if (!s.id) falta.push("credor no Sienge");
      if (!(valorTit > 0.004)) falta.push("valor a distribuir maior que zero");
      if (!ccsTit.length) falta.push("CC do título");
      else if (ccErro) falta.push(ccErro);
      if (!planos.length) falta.push("plano financeiro");
      else if (planos.length > 1 && Math.abs(somaPct - 100) > 0.01) falta.push("percentuais dos planos somando 100%");
      if (!String(s.docTipo || "").trim()) falta.push("tipo de documento");
      if (!venc) falta.push("data do repasse");
      else if (venc < hoje) falta.push("data do repasse a partir de hoje");
      const feito = feitos[chave] && feitos[chave].billId ? feitos[chave] : null;
      return {
        chave,
        nome: x.nome,
        pct: x.pctTitulo != null ? x.pctTitulo : x.pct,
        valor: valorTit,
        holdingsValor: x.holdingsValor || 0,
        credorId: String(s.id || ""),
        cc: ccRateio.map((c) => c.id).join(", ") || String(s.ccTitulo || ""),
        ccNome: ccRateio.map((c) => c.id + " " + c.nome + (ccRateio.length > 1 ? " (" + c.pct + "%)" : "")).join(" · ") || String(s.ccTituloNome || ""),
        ccRateio,
        rateio,
        docTipo: String(s.docTipo || ""),
        banco: s.bankInfo || null,
        feito,
        falta,
        pronto: !feito && !falta.length
      };
    });
    // Título registrado que foi excluído no Sienge: libera para gerar de novo.
    for (const it of itens) {
      if (!it.feito) continue;
      try {
        const r = await this.siengeReq("/bills/" + encodeURIComponent(it.feito.billId));
        if (r.status === 404) {
          it.excluidoNoSienge = it.feito.billId;
          it.feito = null;
          it.pronto = !it.falta.length;
        }
      } catch (e) {
        // Sem permissão ou Sienge fora: fica como "Já criado"; dá para liberar à mão no botão da linha.
        console.warn("[Prestação de Contas] Conferência do título " + it.feito.billId + " no Sienge:", e);
      }
    }
    return { d, dist, itens, venc, docNumber: this.numeroDocTitulo(), registro: reg };
  },

  /** Tira do registro do Integra o título de um sócio (quando ele foi excluído no Sienge), para gerar de novo. */
  async liberarTitulo(i) {
    const st = this.titulosEstado;
    const it = st && st.itens && st.itens[i];
    if (!it || !it.feito || st.executando || !this.podeGerarTitulos()) return;
    if (!confirm("O título " + it.feito.billId + " de " + it.nome + " está registrado como criado.\n\n"
      + "Só libere se ele foi EXCLUÍDO no Sienge; senão o sócio fica com dois títulos.\n\nLiberar para gerar de novo?")) return;
    const DN = window.DadosNucleo;
    try {
      await DN.trocarConfiguracao(this.chaveRegistroTitulos(), (atual) => {
        let o = atual;
        if (typeof o === "string") { try { o = JSON.parse(o); } catch (e) { o = null; } }
        o = o && typeof o === "object" ? o : {};
        const titulos = Object.assign({}, o.titulos || {});
        const antigo = titulos[it.chave];
        delete titulos[it.chave];
        const liberados = (Array.isArray(o.liberados) ? o.liberados : []).concat(antigo ? [Object.assign({}, antigo, {
          chave: it.chave,
          liberadoEm: new Date().toISOString(),
          liberadoPor: window.currentUserEmail || (window.crmUsuarioAtual && window.crmUsuarioAtual.email) || ""
        })] : []);
        return Object.assign({}, o, { titulos, liberados });
      });
    } catch (e) {
      if (window.showToast) window.showToast("Não consegui liberar: " + ((e && e.message) || e), "error");
      return;
    }
    it.excluidoNoSienge = it.feito.billId;
    it.feito = null;
    it.pronto = !it.falta.length;
    this.desenharTitulos();
  },

  async abrirTitulos() {
    if (!this.podeGerarTitulos()) {
      if (window.showToast) window.showToast("Seu perfil não tem permissão para gerar títulos (Prestação de contas → Gerar títulos de distribuição).", "warning");
      return;
    }
    if (this.loading) return;
    if (!this.partnershipId) {
      if (window.showToast) window.showToast("Selecione a parceria.", "warning");
      return;
    }
    if (!this.conferencias || !(this.movements || []).length) {
      if (window.showToast) window.showToast("Clique em Carregar antes de gerar os títulos.", "warning");
      return;
    }
    this.titulosEstado = { carregando: true, itens: [], erro: "", executando: false, log: [] };
    this.desenharTitulos();
    try {
      const m = await this.montarTitulos();
      this.titulosEstado = Object.assign(this.titulosEstado, m, { carregando: false });
    } catch (e) {
      this.titulosEstado.carregando = false;
      this.titulosEstado.erro = (e && e.message) || String(e);
    }
    this.desenharTitulos();
  },

  fecharTitulos() {
    if (this.titulosEstado && this.titulosEstado.executando) return;
    const el = document.getElementById("pcx-titulos-modal");
    if (el) el.remove();
    this.titulosEstado = null;
  },

  desenharTitulos() {
    const st = this.titulosEstado;
    if (!st) return;
    let el = document.getElementById("pcx-titulos-modal");
    if (!el) {
      el = document.createElement("div");
      el.id = "pcx-titulos-modal";
      el.className = "modal-overlay active";
      document.body.appendChild(el);
    }
    const contaTxt = (b) => {
      if (!b) return "Padrão do credor no Sienge";
      const forma = String(b.paymentForm || "").toUpperCase();
      if (forma.indexOf("PIX") >= 0) return "PIX do credor";
      return [b.bank ? "Banco " + b.bank : "", b.agency ? "Ag. " + b.agency : "", b.accountNumber ? "C/C " + b.accountNumber + (b.checkDigit ? "-" + b.checkDigit : "") : ""].filter(Boolean).join(" · ") || "Padrão do credor no Sienge";
    };
    const pct = (v) => (Number(v) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 3 }) + "%";
    const situacao = (it, i) => {
      if (it.transferencia) return `<span class="pcx-tit-erro">Transferência bancária: não gera título</span>`;
      if (it.resultado) return it.resultado.ok
        ? `<span class="pcx-tit-ok">Criado: título ${this.esc(it.resultado.billId)}</span>${it.resultado.avisos && it.resultado.avisos.length ? `<br><small>${this.esc(it.resultado.avisos.join(" "))}</small>` : ""}`
        : `<span class="pcx-tit-erro">Erro: ${this.esc(it.resultado.erro)}</span>`;
      if (it.feito) return `<span class="pcx-tit-ok">Já criado: título ${this.esc(it.feito.billId)}</span>
        ${st.executando ? "" : `<br><button type="button" class="pcx-tit-liberar" onclick="PrestacaoContasApp.liberarTitulo(${i})" title="Use só se o título foi excluído no Sienge">Excluído no Sienge? Liberar</button>`}`;
      const exc = it.excluidoNoSienge ? `<br><small>O título ${this.esc(it.excluidoNoSienge)} foi excluído no Sienge.</small>` : "";
      if (it.falta.length) return `<span class="pcx-tit-erro">Falta: ${this.esc(it.falta.join(", "))}</span>${exc}`;
      return `<span class="pcx-tit-pronto">Pronto para criar</span>${exc}`;
    };
    const prontos = (st.itens || []).filter((it) => it.pronto && !it.resultado);
    const total = prontos.reduce((a, it) => a + it.valor, 0);
    let corpo;
    if (st.carregando) corpo = `<p class="pcx-ajuda">Conferindo os dados dos sócios…</p>`;
    else if (st.erro) corpo = `<div class="pcx-alert"><div>${this.esc(st.erro)}</div></div>`;
    else if (!(st.itens || []).length) corpo = `<p class="pcx-ajuda">Esta parceria não tem sócios/parceiros com percentual cadastrado na Parametrização.</p>`;
    else {
      const transf = st.itens.filter((it) => it.transferencia);
      corpo = `
        ${transf.map((it) => `<div class="pcx-alert"><div><strong>Atenção:</strong> a parte de ${this.esc(it.nome)} (${pct(it.pct)} · ${this.fmt(it.valor)}) é paga por <strong>transferência bancária</strong>, não por título. Faça a transferência à parte.</div></div>`).join("")}
        <p class="pcx-ajuda">Um título a pagar por sócio, com o valor a distribuir do PDF. Empresa pagadora: <strong>${this.esc(st.d.empresaSemNum || "")}</strong> ·
          Documento nº <strong>${this.esc(st.docNumber)}</strong> · Vencimento <strong>${st.venc ? this.dataBr(st.venc) : "—"}</strong> ·
          Saldo a distribuir <strong>${this.fmt(st.dist.saldoDist)}</strong>.</p>
        <div class="cc-scroll pcx-tit-scroll"><table class="cc-table pcx-table">
          <colgroup><col><col style="width:70px"><col style="width:120px"><col style="width:150px"><col style="width:170px"><col style="width:60px"><col style="width:170px"><col style="width:200px"></colgroup>
          <thead><tr><th>Sócio / parceiro</th><th class="is-right">%</th><th class="is-right">Valor</th><th>CC do título</th><th>Plano financeiro</th><th>Doc.</th><th>Conta</th><th>Situação</th></tr></thead>
          <tbody>${st.itens.map((it, i) => `<tr>
            <td title="${this.esc(it.nome)}">${this.esc(it.nome)}${it.pagadora ? `<br><small>Pago pela empresa ${this.esc(it.pagadora)}</small>` : ""}${it.holdingsValor > 0.004 ? `<br><small>Inclui ${this.fmt(it.holdingsValor)} das holdings, pagos depois pela empresa do parceiro</small>` : ""}</td>
            <td class="is-right">${pct(it.pct)}</td>
            <td class="is-right pcx-valor">${this.fmt(it.valor)}</td>
            <td title="${this.esc(it.ccNome)}">${this.esc(it.cc || "—")}</td>
            <td title="${this.esc(it.rateio.map((r) => r.id + " " + r.nome + " (" + r.pct + "%)").join(" · "))}">${this.esc(it.rateio.map((r) => r.id + (it.rateio.length > 1 ? " (" + r.pct + "%)" : "")).join(" · ") || "—")}</td>
            <td>${this.esc(it.docTipo || "—")}</td>
            <td title="${this.esc(contaTxt(it.banco))}">${this.esc(contaTxt(it.banco))}</td>
            <td class="pcx-tit-sit">${situacao(it, i)}</td>
          </tr>`).join("")}</tbody>
        </table></div>
        ${st.itens.some((it) => it.falta.length) ? `<p class="pcx-ajuda">O que falta se completa em <strong>Prestação de contas → Configurações</strong> (Parametrização da Parceria) ou no campo Data do repasse.</p>` : ""}
        ${st.log.length ? `<div class="pcx-tit-log">${st.log.map((l) => `<div>${this.esc(l)}</div>`).join("")}</div>` : ""}`;
    }
    el.innerHTML = `
      <div class="modal-box pcx-tit-box" role="dialog" aria-modal="true" aria-labelledby="pcx-tit-titulo">
        <div class="modal-header">
          <h3 id="pcx-tit-titulo">Títulos de distribuição no Sienge · ${this.esc((st.d && st.d.per && st.d.per.label) || "")}</h3>
          <button type="button" class="btn btn-fechar" onclick="PrestacaoContasApp.fecharTitulos()" ${st.executando ? "disabled" : ""}>Fechar</button>
        </div>
        ${corpo}
        <div class="pcx-tit-acoes">
          
          <button type="button" class="btn btn-primary" onclick="PrestacaoContasApp.executarTitulos()" ${st.executando || st.carregando || !prontos.length ? "disabled" : ""}>
            ${st.executando ? "Criando títulos…" : `Criar ${prontos.length} título(s) no Sienge${prontos.length ? " · " + this.fmt(total) : ""}`}
          </button>
        </div>
      </div>`;
    if (window.lucide && typeof window.lucide.createIcons === "function") window.lucide.createIcons();
  },

  async executarTitulos() {
    const st = this.titulosEstado;
    if (!st || st.executando || !this.podeGerarTitulos()) return;
    const alvos = st.itens.filter((it) => it.pronto && !it.resultado);
    if (!alvos.length) return;
    const lista = alvos.map((it) => "• " + it.nome + ": " + this.fmt(it.valor)).join("\n");
    if (!confirm("Vai CRIAR " + alvos.length + " título(s) a pagar no Sienge (dados reais), com vencimento em "
      + this.dataBr(st.venc) + " e documento nº " + st.docNumber + ":\n\n" + lista + "\n\nConfirma?")) return;
    st.executando = true;
    st.log = ["Gerando o PDF da prestação para anexar…"];
    this.desenharTitulos();
    let pdf = null;
    try {
      pdf = await this.baixarPdf({ retornar: true });
    } catch (e) {
      st.log.push("PDF não gerado (" + ((e && e.message) || e) + "); os títulos seguem sem anexo.");
    }
    try {
      await this.gravarRegistroTitulos({ dataRepasse: st.venc, docNumber: st.docNumber });
    } catch (e) {
      st.log.push("Atenção: não consegui gravar a data do repasse no banco do Integra (" + ((e && e.message) || e) + ").");
    }
    for (const it of alvos) {
      st.log.push("Criando o título de " + it.nome + "…");
      this.desenharTitulos();
      try {
        it.resultado = await this.criarTituloDistribuicao(it, st, pdf);
      } catch (e) {
        it.resultado = { ok: false, erro: (e && e.message) || String(e) };
      }
      if (it.resultado.ok) {
        try {
          const quem = (window.currentUserEmail || (window.crmUsuarioAtual && window.crmUsuarioAtual.email) || "");
          await this.gravarRegistroTitulos({ titulos: { [it.chave]: { billId: String(it.resultado.billId), valor: it.valor, credorId: it.credorId, nome: it.nome, docNumber: st.docNumber, vencimento: st.venc, criadoEm: new Date().toISOString(), criadoPor: quem } } });
        } catch (e) {
          it.resultado.avisos = (it.resultado.avisos || []).concat("Não registrei no Integra (" + ((e && e.message) || e) + "); o Sienge ainda impede duplicar pelo número do documento.");
        }
      }
      this.desenharTitulos();
    }
    st.executando = false;
    const ok = alvos.filter((it) => it.resultado && it.resultado.ok).length;
    st.log.push(ok + " de " + alvos.length + " título(s) criado(s).");
    this.desenharTitulos();
    if (window.showToast) window.showToast(ok + " de " + alvos.length + " título(s) criado(s) no Sienge.", ok === alvos.length ? "success" : "warning");
  },

  async criarTituloDistribuicao(it, st, pdf) {
    // Cada etapa diz o que o Sienge recusou (busca ou criação), com o código do erro.
    const etapa = (nome, e) => {
      const err = new Error(nome + " (Sienge " + ((e && e.status) || "?") + "): " + ((e && e.message) || e));
      err.status = e && e.status;
      return err;
    };
    let existente = null;
    try {
      existente = await this.tituloDistribuicaoNoSienge(it.credorId, st.docNumber, it.debtorId);
    } catch (e) {
      // Sem permissão para consultar: segue para a criação (o registro do Integra já evita duplicar).
      if (!(e && e.status === 403)) throw etapa("Consulta de títulos existentes", e);
      console.warn("[Prestação de Contas] Consulta de títulos negada pelo Sienge:", e);
    }
    if (existente) return { ok: true, billId: String(existente.id), avisos: ["Já existia no Sienge com o documento " + st.docNumber + "; não criei outro."] };
    const hoje = typeof window.localDateStr === "function" ? window.localDateStr(new Date()) : new Date().toISOString().slice(0, 10);
    const notas = "Distribuição · " + (st.d.parceiro || st.d.empresaSemNum || "") + " · competência " + st.d.per.label
      + " · " + (Number(it.pct) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 3 }) + "% de " + this.fmt(st.dist.saldoDist)
      + " · gerado pela Prestação de Contas do Integra";
    const payload = {
      // Holdings: quem paga é a empresa do parceiro (ex.: ML, empresa 1), não a da parceria.
      debtorId: Number(it.debtorId || this.companyId),
      creditorId: Number(it.credorId),
      documentIdentificationId: it.docTipo,
      documentNumber: st.docNumber,
      issueDate: hoje,
      installmentsNumber: 1,
      indexId: 0,
      baseDate: hoje,
      dueDate: st.venc,
      billDate: hoje,
      totalInvoiceAmount: it.valor,
      notes: notas.slice(0, 500),
      discount: 0,
      // centro x plano: cada combinação leva % do centro x % do plano (somando 100%)
      budgetCategories: this.rateioCentroPlano(it.ccRateio, it.rateio),
      departmentsCost: [{ departmentId: this.TITULO_DEPARTAMENTO, percentage: 100 }],
      buildingsCost: [],
      taxes: [],
      units: []
    };
    let criado;
    try {
      criado = await this.siengeReq("/bills", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    } catch (e) {
      throw etapa("Criação do título", e);
    }
    let billId = criado.body && (criado.body.id || criado.body.billId);
    if (!billId) {
      const loc = criado.res.headers.get("Location") || criado.res.headers.get("location") || "";
      const ult = loc.split("/").filter(Boolean).pop();
      if (ult && /^\d+$/.test(ult)) billId = ult;
    }
    if (!billId) {
      const achado = await this.tituloDistribuicaoNoSienge(it.credorId, st.docNumber, it.debtorId);
      if (achado) billId = achado.id;
    }
    if (!billId) throw new Error("O Sienge aceitou, mas não devolveu o número do título. Confira no Sienge antes de tentar de novo.");
    billId = String(billId);
    const avisos = [];
    if (pdf && pdf.bytes) {
      try { await this.anexarPdfTitulo(billId, pdf); avisos.push("PDF anexado."); } catch (e) { avisos.push("PDF não anexado (" + e.message + ")."); }
    }
    try { avisos.push(await this.formaPagamentoTitulo(billId, it)); } catch (e) { avisos.push("Forma de pagamento não vinculada (" + e.message + ")."); }
    return { ok: true, billId, avisos };
  },

  /** Combina o rateio dos centros com o dos planos; o último item fecha 100% (arredondamento). */
  rateioCentroPlano(ccs, planos) {
    const out = [];
    (ccs || []).forEach((c) => (planos || []).forEach((pl) => {
      out.push({ costCenterId: Number(c.id), paymentCategoriesId: pl.id, percentage: Math.round(c.pct * pl.pct / 100 * 10000) / 10000 });
    }));
    if (out.length) {
      const soma = out.slice(0, -1).reduce((a, r) => a + r.percentage, 0);
      out[out.length - 1].percentage = Math.round((100 - soma) * 10000) / 10000;
    }
    return out;
  },

  async anexarPdfTitulo(billId, pdf) {
    const form = new FormData();
    form.append("file", new Blob([pdf.bytes], { type: "application/pdf" }), pdf.nome);
    const res = await fetch(this.siengeBase() + "/bills/" + encodeURIComponent(billId) + "/attachments?description=" + encodeURIComponent(pdf.nome), {
      method: "POST",
      headers: { Authorization: this.siengeAuth() },
      body: form
    });
    if (!res.ok) {
      let t = "";
      try { t = await res.text(); } catch (e) {}
      throw new Error(res.status + " " + t.slice(0, 160));
    }
  },

  /** Forma de pagamento da parcela: a conta escolhida na parametrização (ou a padrão do credor no Sienge). */
  async formaPagamentoTitulo(billId, it) {
    let bank = it.banco;
    if (!bank) {
      const r = await this.siengeReq("/creditors/" + encodeURIComponent(it.credorId) + "/bank-informations?limit=100&offset=0");
      const lista = this.listaSienge(r.body);
      if (!lista.length) return "Credor sem dados bancários no Sienge: forma de pagamento não vinculada.";
      bank = lista.find((b) => String(b.defaultFlag || "").trim().toUpperCase() === "S") || lista[0];
    }
    const espera = (ms) => new Promise((res) => setTimeout(res, ms));
    let parcelas = [];
    for (let t = 1; t <= 6 && !parcelas.length; t++) {
      try {
        const p = await this.siengeReq("/bills/" + encodeURIComponent(billId) + "/installments");
        parcelas = this.listaSienge(p.body);
      } catch (e) {}
      if (!parcelas.length && t < 6) await espera(1500 * t);
    }
    const parcela = parcelas.length ? (parcelas[0].installmentNumber || parcelas[0].id || 1) : 1;
    const headers = { "Content-Type": "application/json" };
    const forma = String(bank.paymentForm || "").trim().toUpperCase();
    if (forma.indexOf("PIX") >= 0) {
      await this.siengeReq("/bills/" + encodeURIComponent(billId) + "/installments/" + encodeURIComponent(parcela) + "/payment-information/pix", {
        method: "PATCH", headers,
        body: JSON.stringify({ paymentTypeId: 17, isUsingCreditorData: "S", notes: "Pagamento via PIX (chave do credor)" })
      });
      return "Forma de pagamento: PIX.";
    }
    const ag = String(bank.agency || "").trim();
    const [agNum, agDig] = ag.indexOf("-") >= 0 ? ag.split("-", 2) : [ag, ""];
    const banco = String(bank.bank || "").trim();
    const conta = String(bank.accountNumber || "").trim();
    const digito = String(bank.checkDigit || "").trim();
    const tipoConta = String(bank.accountType || "C").trim().toUpperCase().slice(0, 1);
    const tipoPg = banco === "341" ? 3 : 5;
    await this.siengeReq("/bills/" + encodeURIComponent(billId) + "/installments/" + encodeURIComponent(parcela) + "/payment-information/bank-transfer", {
      method: "PATCH", headers,
      body: JSON.stringify({
        paymentTypeId: tipoPg,
        beneficiaryAccountType: tipoConta === "P" ? "P" : "C",
        beneficiaryBankCode: banco,
        beneficiaryBankBranchNumber: agNum,
        beneficiaryBankBranchDigit: agDig || "",
        beneficiaryAccountNumber: conta,
        beneficiaryAccountDigit: digito,
        beneficiaryName: it.nome,
        notes: "Banco: " + banco + "\nAgência: " + ag + "\nConta: " + conta + (digito ? "-" + digito : "") + "\nFavorecido: " + it.nome
      })
    });
    return tipoPg === 3 ? "Forma de pagamento: depósito Itaú." : "Forma de pagamento: TED.";
  },

  /* 11/12/2026 (manual do Portal do Parceiro, diretor Paulo): o PDF da prestação vai para a pasta 05 do portal,
     com o nome AAAA-MM_<Parceria>_ResumoMensalDaPrestacaoDeContas_vNN.pdf e nova versão a cada publicação
     (nada é apagado nem substituído). O PDF já sai sem nome, CPF ou contato de compradores. */
  podePublicarPortal() {
    const P = window.PortalParceiroApp;
    return !!(P && typeof P.gravarArquivo === "function" && P.podePublicar("financeiro"));
  },
  async publicarNoPortal() {
    if (this.loading || this._gerandoPdf) return;
    const P = window.PortalParceiroApp;
    if (!this.podePublicarPortal()) return alert("Você não tem permissão para publicar na pasta 05 do Portal do parceiro.");
    if ((this.companyIds || []).length !== 1 || !this.companyId) return alert("Selecione uma empresa (a da parceria).");
    if (!this.costCenterIds.length) return alert("Selecione ao menos um centro de custo.");
    let parcerias;
    try { parcerias = await P.parceriaDaEmpresa(this.companyId); } catch (e) { return alert("Não consegui ler as parcerias: " + ((e && e.message) || e)); }
    let p = parcerias[0];
    if (!p) return alert("A empresa " + this.companyId + " não está cadastrada em Parceiros e sócios (parcerias).");
    if (parcerias.length > 1) {
      const esc = prompt("Esta empresa tem " + parcerias.length + " parcerias. Digite o número:\n" + parcerias.map((x, i) => (i + 1) + ") " + x.nome).join("\n"), "1");
      p = parcerias[Number(esc) - 1];
      if (!p) return;
    }
    const comp = this.year + "-" + String(this.month).padStart(2, "0");
    if (!confirm("Publicar a prestação de " + comp.split("-").reverse().join("/") + " de " + p.nome + " na pasta 05 do Portal do parceiro?\nSai como nova versão; as anteriores ficam no histórico.\nO DFC do mês também passa a aparecer no app do parceiro.")) return;
    const btn = document.getElementById("pcx-portal-btn");
    this._gerandoPdf = true;
    if (btn) { btn.disabled = true; btn.textContent = "Gerando e publicando…"; }
    try {
      const d = this.dash;
      const pronto = d && d.chave === this.chaveDash() && d.vendas && d.estoque && d.carteira && !d.loading && (this.movements.length || this.conferencias);
      if (!pronto) await this.load();
      if (this.loading) return;
      const pdf = await this.baixarPdf({ retornar: true });
      const blob = new Blob([pdf.bytes], { type: "application/pdf" });
      const gravado = await P.gravarArquivo(p, { pasta: "05", documento: "Resumo mensal da prestação de contas", competencia: comp, visibilidade: "comum",
        observacao: "Publicado pela Prestação de contas do Integra.", extra: { origem: "prestacao-contas", companyId: String(this.companyId), centros: this.costCenterIds.slice(0, 30) } }, blob);
      let dfcOk = "";
      try { dfcOk = await this.publicarDfcApp(p, comp); } catch (e) { console.warn("[Prestação de Contas] DFC no app:", e); dfcOk = "erro"; }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = gravado.arquivo_nome;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
      if (dfcOk === "erro") alert("O PDF foi publicado, mas o DFC do app do parceiro não foi gravado. Tente publicar de novo.");
      if (window.showToast) window.showToast("Publicado no portal: " + gravado.arquivo_nome, "success");
      else alert("Publicado no portal: " + gravado.arquivo_nome);
    } catch (e) {
      console.error("[Prestação de Contas] portal:", e);
      const msg = (e && e.message) || String(e);
      alert(/row-level security|permission/i.test(msg) ? "O banco recusou: seu perfil não pode publicar na pasta 05." : "Não consegui publicar: " + msg);
    } finally {
      this._gerandoPdf = false;
      const b2 = document.getElementById("pcx-portal-btn");
      if (b2) { b2.disabled = !!this.loading; b2.innerHTML = '<i data-lucide="library" style="width:14px;height:14px;"></i> Publicar no portal'; }
      if (window.lucide && typeof window.lucide.createIcons === "function") window.lucide.createIcons();
    }
  },

  /* 14/12/2026 (Z122): junto com o PDF, grava o DFC do mês para o app do parceiro (configuracoes
     "parceiros/dfc_<parceria>_<AAAA-MM>"): só totais por plano financeiro, resultado, saldos e a distribuição por
     sócio. Sem fornecedor, cliente nem documento. Republicar substitui o mês (versao + 1). */
  async publicarDfcApp(p, comp) {
    const d = this.pdfColetarDados();
    const cx = d.caixa || {};
    const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
    const linhas = (l) => (l || []).filter((g) => Math.abs(Number(g.valor) || 0) > 0.004)
      .map((g) => ({ grupo: String(g.nome || g.codigo || "—").slice(0, 80), valor: r2(g.valor) }));
    let dist = null;
    try { dist = this.distribuicaoApurada(d); } catch (e) { dist = null; }
    const repasses = (dist && dist.socios ? dist.socios : []).filter((s) => s.tipo !== "holding")
      .map((s) => ({ socioId: String((s.socio && s.socio.id) || ""), nome: String(s.nome || "").slice(0, 80), pct: Number(s.pct) || 0, valor: r2(s.valor), empresa: s.tipo === "empresa" }));
    const id = "dfc_" + p.id + "_" + comp;
    let versao = 1;
    try { const ant = await window.DadosNucleo.lerConfig(id, "parceiros"); if (ant && ant.exists()) versao = (Number(ant.data().versao) || 0) + 1; } catch (e) { /* primeira vez */ }
    const doc = {
      mes: comp, versao, publicadoEm: new Date().toISOString(), por: String((window.currentUser && window.currentUser.email) || ""),
      entradas: linhas(cx.entradasPlanos), saidas: linhas(cx.planos),
      entrada: r2(cx.entrada), saida: r2(cx.saida), resultado: r2(cx.saldo), repasseAnterior: r2(cx.repasses),
      saldoAnterior: cx.saldoCcAnterior == null ? null : r2(cx.saldoCcAnterior), saldoFinal: cx.saldoCcAtual == null ? null : r2(cx.saldoCcAtual),
      aDistribuir: dist && dist.saldoDist != null ? r2(dist.saldoDist) : null, dataRepasse: String(d.dataRepasse || ""), repasses
    };
    await window.DadosNucleo.gravarConfig(id, doc, {}, "parceiros");
    return "ok";
  },

  async exportar() {
    if (this.loading || this._gerandoPdf) return;
    if (!this.costCenterIds.length) {
      if (window.showToast) window.showToast("Selecione ao menos um centro de custo.", "warning");
      return;
    }
    if ((this.companyIds || []).length !== 1 || !this.companyId) {
      if (window.showToast) window.showToast("Selecione uma empresa.", "warning");
      return;
    }
    const btn = document.getElementById("pcx-pdf-btn");
    const rotBtn = btn ? btn.innerHTML : "";
    this._gerandoPdf = true;
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Gerando PDF…";
    }
    try {
      const d = this.dash;
      const chave = this.chaveDash();
      const pronto = d && d.chave === chave && d.vendas && d.estoque && d.carteira && !d.loading && (this.movements.length || this.conferencias);
      if (!pronto) await this.load();
      if (this.loading) return;
      await this.baixarPdf();
      if (window.showToast) window.showToast("Relatório executivo gerado em PDF.", "success");
    } catch (e) {
      console.error("[Prestação de Contas] PDF:", e);
      if (window.showToast) window.showToast((e && e.message) || "Não consegui gerar o relatório em PDF.", "error");
    } finally {
      this._gerandoPdf = false;
      const btnNow = document.getElementById("pcx-pdf-btn");
      if (btnNow) {
        btnNow.disabled = !!this.loading;
        btnNow.innerHTML = rotBtn || '<i data-lucide="download" style="width:14px;height:14px;"></i> PDF';
      }
      if (window.lucide && typeof window.lucide.createIcons === "function") window.lucide.createIcons();
    }
  },

  async baixarPrestacao() {
    const xl = window.InvestimentoApp;
    if (!xl || typeof xl.ensureExcelJS !== "function") throw new Error("O Excel não está disponível nesta tela.");
    const ExcelJS = await xl.ensureExcelJS();
    const logo = await xl.logoDataUrl();
    const wb = new ExcelJS.Workbook();
    wb.creator = "CRM Moura Leite";
    wb.created = new Date();
    const imgId = wb.addImage({ base64: logo.dataUrl, extension: logo.extension || "png" });
    const per = this.periodBounds();
    const empresa = this.rotuloEmpresa();
    const sub = empresa + " · " + per.label;
    this.folhaResumo(wb, xl, imgId, sub);
    this.folhaVendas(wb, xl, imgId, sub);
    this.folhaEstoque(wb, xl, imgId, sub);
    this.folhaCarteira(wb, xl, imgId, sub);
    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "prestacao-contas-" + String(this.companyId || "empresa") + "-" + per.start.slice(0, 7) + ".xlsx";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  },

  empresaObjeto() {
    const id = String(this.companyId || "");
    if (!id) return null;
    const app = window.AppState;
    const fontes = [
      (app && app.companies) || [],
      (app && app.cachedCompanies) || [],
      typeof this.empresasPermitidas === "function" ? this.empresasPermitidas() : []
    ];
    let melhor = null;
    for (const lista of fontes) {
      const c = (lista || []).find((x) => String(x && x.id) === id);
      if (!c) continue;
      const raw = String(c.name || c.tradeName || "").trim();
      const temCnpj = !!(c.cnpj || c.cpfCnpj || c.document);
      if (!melhor) melhor = c;
      if (raw && raw !== "Empresa " + id && (temCnpj || !(melhor.cnpj || melhor.cpfCnpj))) {
        melhor = c;
        if (temCnpj) return melhor;
      }
    }
    return melhor;
  },

  formatarCnpj(doc) {
    const raw = String(doc || "").trim();
    if (!raw) return "";
    if (typeof window.formatCpfCnpj === "function") return window.formatCpfCnpj(raw);
    const d = raw.replace(/\D/g, "");
    if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
    if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
    return raw;
  },

  empresaCnpj() {
    const c = this.empresaObjeto();
    return c ? this.formatarCnpj(c.cnpj || c.cpfCnpj || c.document || "") : "";
  },

  nomeEmpresaCatalogo() {
    const id = String(this.companyId || "");
    if (!id) return "";
    const c = this.empresaObjeto();
    const raw = c ? String(c.name || c.tradeName || "").trim() : "";
    if (raw && raw !== "Empresa " + id) return raw;
    const part = typeof this.parceriaRelatorio === "function" ? this.parceriaRelatorio() : null;
    if (part && (!part.companyId || String(part.companyId) === id || this.empresaDaParceria(part) === id)) {
      const pNome = String(part.companyName || "").trim();
      if (pNome) return pNome;
    }
    return "";
  },

  nomeEmpresaSemNumero() {
    const raw = this.nomeEmpresaCatalogo();
    const semNum = raw.replace(/^\d+\s*[-–]\s*/, "").trim();
    if (semNum) return semNum;
    const part = typeof this.parceriaRelatorio === "function" ? this.parceriaRelatorio() : null;
    return (part && String(part.partnerName || "").trim()) || "Empresa";
  },

  rotuloEmpresa() {
    const id = String(this.companyId || "");
    const raw = this.nomeEmpresaCatalogo();
    const semNum = raw.replace(/^\d+\s*[-–]\s*/, "").trim();
    return semNum ? (id ? id + " - " + semNum : semNum) : (id || "Empresa");
  },

  abrirFolha(wb, nome, colunas) {
    const ws = wb.addWorksheet(nome, { views: [{ state: "frozen", xSplit: 1, ySplit: 4, topLeftCell: "B5", activeCell: "B5", showGridLines: false }] });
    ws.properties.showGridLines = false;
    ws.columns = colunas.map((w) => ({ width: w }));
    return ws;
  },

  pintarCabeca(ws, xl, imgId, titulo, subtitulo, kpis) {
    const logoPx = Math.round(1.54 * 96 / 2.54);
    ws.mergeCells("A1:A2");
    ws.getRow(1).height = 28;
    ws.getRow(2).height = 22;
    ws.getRow(3).height = 8;
    const title = ws.getCell("A1");
    title.value = {
      richText: [
        { font: { name: "Calibri", size: 14, bold: true, color: { argb: "FF475569" } }, text: titulo + "\n" },
        { font: { name: "Calibri", size: 9, color: { argb: "FF64748B" } }, text: subtitulo }
      ]
    };
    xl.excelPaint(title, { fill: "FFFFFFFF", align: { vertical: "middle", horizontal: "left", wrapText: true, indent: 8 } });
    try {
      ws.addImage(imgId, { tl: { col: 0.04, row: 0.08 }, ext: { width: logoPx, height: logoPx } });
    } catch (e) {}
    (kpis || []).forEach((k, i) => {
      const col = 4 + i;
      const colObj = ws.getColumn(col);
      if (!colObj.width || colObj.width < 16) colObj.width = 18;
      const rot = ws.getRow(1).getCell(col);
      const val = ws.getRow(2).getCell(col);
      rot.value = k.label;
      val.value = k.value;
      xl.excelPaint(rot, { font: { size: 8, bold: true, color: { argb: "FF94A3B8" } }, align: { horizontal: "right", vertical: "middle" } });
      xl.excelPaint(val, { font: { size: 12, bold: true, color: { argb: k.color || "FF0F172A" } }, align: { horizontal: "right", vertical: "middle" }, numFmt: k.numFmt || "" });
    });
  },

  pintarGrade(ws, xl, headers, linhas, total) {
    const head = ws.getRow(4);
    head.height = 20;
    headers.forEach((h, i) => {
      const cell = head.getCell(i + 1);
      cell.value = h;
      xl.excelPaint(cell, {
        font: { size: 9, bold: true, color: { argb: "FFFFFFFF" } },
        fill: "FF334155",
        align: { horizontal: i === 0 ? "left" : "right", vertical: "middle" },
        border: true
      });
    });
    let row = 5;
    linhas.forEach((linha) => {
      const r = ws.getRow(row);
      linha.forEach((c, i) => {
        const cell = r.getCell(i + 1);
        cell.value = c.v;
        const neg = typeof c.v === "number" && c.v < -0.004;
        xl.excelPaint(cell, {
          font: { size: 9, bold: !!c.bold, color: { argb: neg ? "FFB91C1C" : (c.color || "FF0F172A") } },
          fill: c.fill || "FFFFFFFF",
          align: { horizontal: i === 0 || c.text ? "left" : "right", vertical: "middle" },
          border: true,
          numFmt: c.fmt || ""
        });
      });
      row += 1;
    });
    if (total) {
      const r = ws.getRow(row);
      total.forEach((c, i) => {
        const cell = r.getCell(i + 1);
        cell.value = c.v;
        const neg = typeof c.v === "number" && c.v < -0.004;
        xl.excelPaint(cell, {
          font: { size: 9, bold: true, color: { argb: neg ? "FFFFE4E6" : "FFFFFFFF" } },
          fill: "FF475569",
          align: { horizontal: i === 0 ? "left" : "right", vertical: "middle" },
          border: true,
          numFmt: c.fmt || ""
        });
      });
      row += 1;
    }
    return row;
  },

  rodapeFolha(ws, xl, row) {
    const foot = ws.getRow(row + 1).getCell(1);
    foot.value = xl.generatedAtLabel(new Date());
    xl.excelPaint(foot, { font: { size: 8, italic: true, color: { argb: "FF64748B" } }, align: { horizontal: "left" } });
  },

  num(v) { return Math.round((Number(v) || 0) * 100) / 100; },

  folhaResumo(wb, xl, imgId, sub) {
    const obras = this.resumoObras();
    const rec = obras.reduce((s, o) => s + o.recebidos, 0);
    const pag = obras.reduce((s, o) => s + o.pagos, 0);
    const saldo = rec - pag;
    const ws = this.abrirFolha(wb, "Resumo", [42, 18, 18, 18]);
    this.pintarCabeca(ws, xl, imgId, "Prestação de contas — Resumo", sub, [
      { label: "Recebidos", value: this.num(rec), color: "FF105436", numFmt: "#,##0.00" },
      { label: "Pagos", value: this.num(pag), color: "FFB91C1C", numFmt: "#,##0.00" },
      { label: "Saldo", value: this.num(saldo), color: saldo < 0 ? "FFB91C1C" : "FF105436", numFmt: "#,##0.00" }
    ]);
    const linhas = obras.map((o) => [
      { v: o.nome, text: true },
      { v: this.num(o.recebidos), fmt: "#,##0.00" },
      { v: this.num(o.pagos), fmt: "#,##0.00" },
      { v: this.num(o.recebidos - o.pagos), fmt: "#,##0.00" }
    ]);
    const fim = this.pintarGrade(ws, xl, ["Empreendimento", "Recebidos", "Pagos", "Saldo"], linhas, [
      { v: "Total" },
      { v: this.num(rec), fmt: "#,##0.00" },
      { v: this.num(pag), fmt: "#,##0.00" },
      { v: this.num(saldo), fmt: "#,##0.00" }
    ]);
    this.rodapeFolha(ws, xl, fim);
  },

  folhaVendas(wb, xl, imgId, sub) {
    const pack = (this.dash && this.dash.vendas) || { vendas: [], distratos: [] };
    const vendas = pack.vendas || [];
    const distratos = pack.distratos || [];
    const vgv = vendas.reduce((s, v) => s + (Number(v.valor) || 0), 0);
    const planos = vendas.map((v) => Number(v.parcelas) || 0).filter((n) => n > 0);
    const plano = planos.length ? planos.reduce((s, n) => s + n, 0) / planos.length : 0;
    const ticket = vendas.length ? vgv / vendas.length : 0;
    const ws = this.abrirFolha(wb, "Vendas e distratos", [28, 16, 36, 22, 28, 16, 18]);
    this.pintarCabeca(ws, xl, imgId, "Prestação de contas — Vendas e distratos", sub, [
      { label: "Vendas", value: vendas.length, color: "FF105436", numFmt: "0" },
      { label: "Distratos", value: distratos.length, color: "FFB91C1C", numFmt: "0" },
      { label: "Ticket médio", value: this.num(ticket), color: "FF0F172A", numFmt: "#,##0.00" },
      { label: "Plano médio", value: plano ? Math.round(plano * 10) / 10 : 0, color: "FF0F172A", numFmt: "0.0" }
    ]);
    const porObra = {};
    const garantir = (cc) => {
      const id = this.chaveObra(cc);
      return porObra[id] || (porObra[id] = { nome: this.rotuloObra(id), vendas: 0, vgv: 0, parcelas: 0, comPlano: 0, distratos: 0, vgvD: 0 });
    };
    vendas.forEach((v) => {
      const g = garantir(v.cc);
      g.vendas += 1;
      g.vgv += Number(v.valor) || 0;
      if (Number(v.parcelas) > 0) { g.parcelas += Number(v.parcelas); g.comPlano += 1; }
    });
    distratos.forEach((v) => {
      const g = garantir(v.cc);
      g.distratos += 1;
      g.vgvD += Number(v.valor) || 0;
    });
    const linhas = Object.values(porObra).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { numeric: true })).map((g) => [
      { v: g.nome, text: true },
      { v: g.vendas, fmt: "0" },
      { v: this.num(g.vgv), fmt: "#,##0.00" },
      { v: g.vendas ? this.num(g.vgv / g.vendas) : 0, fmt: "#,##0.00" },
      { v: g.comPlano ? Math.round((g.parcelas / g.comPlano) * 10) / 10 : 0, fmt: "0.0" },
      { v: g.distratos, fmt: "0" },
      { v: this.num(g.vgvD), fmt: "#,##0.00" }
    ]);
    let row = this.pintarGrade(ws, xl, ["Empreendimento", "Vendas", "VGV", "Ticket médio", "Plano médio", "Distratos", "VGV distrato"], linhas, [
      { v: "Total" },
      { v: vendas.length, fmt: "0" },
      { v: this.num(vgv), fmt: "#,##0.00" },
      { v: this.num(ticket), fmt: "#,##0.00" },
      { v: plano ? Math.round(plano * 10) / 10 : 0, fmt: "0.0" },
      { v: distratos.length, fmt: "0" },
      { v: this.num(distratos.reduce((s, v) => s + (Number(v.valor) || 0), 0)), fmt: "#,##0.00" }
    ]);
    row = this.faixaFolha(ws, xl, row + 1, "Motivos de cancelamento", 7);
    row = this.tabelaFolha(ws, xl, row, ["Motivo", "Contratos", "VGV"], this.motivosDistrato(distratos).map((m) => [
      { v: m.motivo, text: true }, { v: m.qtd, fmt: "0" }, { v: this.num(m.vgv), fmt: "#,##0.00" }
    ]));
    row = this.faixaFolha(ws, xl, row + 1, "Vendas do mês", 7);
    row = this.tabelaFolha(ws, xl, row, ["Contrato", "Emissão", "Cliente", "Unidade", "Empreendimento", "Valor", "Parcelas"], vendas.map((v) => [
      { v: v.numero, text: true },
      { v: this.dataBr(v.data), text: true },
      { v: v.cliente || "—", text: true },
      { v: v.unidadeNomes || "—", text: true },
      { v: this.rotuloObra(this.chaveObra(v.cc)), text: true },
      { v: this.num(v.valor), fmt: "#,##0.00" },
      { v: Number(v.parcelas) || 0, fmt: "0" }
    ]));
    row = this.faixaFolha(ws, xl, row + 1, "Distratos do mês", 7);
    row = this.tabelaFolha(ws, xl, row, ["Contrato", "Cancelamento", "Cliente", "Unidade", "Empreendimento", "Valor", "Motivo"], distratos.map((v) => [
      { v: v.numero, text: true },
      { v: this.dataBr(v.dataCancel || v.data), text: true },
      { v: v.cliente || "—", text: true },
      { v: v.unidadeNomes || "—", text: true },
      { v: this.rotuloObra(this.chaveObra(v.cc)), text: true },
      { v: this.num(v.valor), fmt: "#,##0.00" },
      { v: v.motivo || "Não informado", text: true }
    ]));
    this.rodapeFolha(ws, xl, row);
  },

  faixaFolha(ws, xl, row, texto, cols) {
    const r = ws.getRow(row);
    r.getCell(1).value = texto;
    xl.excelPaint(r.getCell(1), {
      font: { size: 9, bold: true, color: { argb: "FFFFFFFF" } },
      fill: "FF0C3D28",
      align: { horizontal: "left", vertical: "middle" }
    });
    if (cols > 1) ws.mergeCells(row, 1, row, cols);
    return row + 1;
  },

  tabelaFolha(ws, xl, row, headers, linhas) {
    const head = ws.getRow(row);
    head.height = 20;
    headers.forEach((h, i) => {
      const cell = head.getCell(i + 1);
      cell.value = h;
      xl.excelPaint(cell, {
        font: { size: 9, bold: true, color: { argb: "FFFFFFFF" } },
        fill: "FF334155",
        align: { horizontal: i === 0 ? "left" : "right", vertical: "middle" },
        border: true
      });
    });
    row += 1;
    if (!linhas.length) {
      const cell = ws.getRow(row).getCell(1);
      cell.value = "Nenhum lançamento neste período.";
      xl.excelPaint(cell, { font: { size: 9, italic: true, color: { argb: "FF64748B" } }, align: { horizontal: "left" } });
      return row + 1;
    }
    linhas.forEach((linha) => {
      const r = ws.getRow(row);
      linha.forEach((c, i) => {
        const cell = r.getCell(i + 1);
        cell.value = c.v;
        const neg = typeof c.v === "number" && c.v < -0.004;
        xl.excelPaint(cell, {
          font: { size: 9, color: { argb: neg ? "FFB91C1C" : "FF0F172A" } },
          fill: "FFFFFFFF",
          align: { horizontal: i === 0 || c.text ? "left" : "right", vertical: "middle" },
          border: true,
          numFmt: c.fmt || ""
        });
      });
      row += 1;
    });
    return row;
  },

  folhaEstoque(wb, xl, imgId, sub) {
    const obras = this.estoquePorObra((this.dash && this.dash.estoque) || []);
    const tot = obras.reduce((s, o) => {
      s.total += o.total; s.vendidos += o.vendidos; s.disponiveis += o.disponiveis; s.reserva += o.reserva;
      return s;
    }, { total: 0, vendidos: 0, disponiveis: 0, reserva: 0 });
    const pct = tot.total ? tot.disponiveis / tot.total : 0;
    const ws = this.abrirFolha(wb, "Estoque", [42, 14, 14, 16, 18, 16]);
    this.pintarCabeca(ws, xl, imgId, "Prestação de contas — Estoque", sub + " · posição atual, sem unidades transferidas. Vendidos inclui pré-contrato.", [
      { label: "Total", value: tot.total, numFmt: "0" },
      { label: "Vendidos", value: tot.vendidos, numFmt: "0" },
      { label: "Disponíveis", value: tot.disponiveis, color: "FF105436", numFmt: "0" },
      { label: "% disponível", value: pct, color: "FF105436", numFmt: "0.0%" }
    ]);
    this.pintarGrade(ws, xl, ["Empreendimento", "Total", "Vendidos", "Disponíveis", "Reserva técnica", "% disponível"], obras.map((o) => [
      { v: o.nome, text: true },
      { v: o.total, fmt: "0" },
      { v: o.vendidos, fmt: "0" },
      { v: o.disponiveis, fmt: "0" },
      { v: o.reserva, fmt: "0" },
      { v: o.total ? o.disponiveis / o.total : 0, fmt: "0.0%" }
    ]), [
      { v: "Total" },
      { v: tot.total, fmt: "0" },
      { v: tot.vendidos, fmt: "0" },
      { v: tot.disponiveis, fmt: "0" },
      { v: tot.reserva, fmt: "0" },
      { v: pct, fmt: "0.0%" }
    ]);
    this.rodapeFolha(ws, xl, ws.lastRow ? ws.lastRow.number : 6);
  },

  folhaCarteira(wb, xl, imgId, sub) {
    const pack = this.carteiraPorObra();
    const aberto = pack.obras.reduce((s, o) => s + o.aberto, 0);
    const vencido = pack.obras.reduce((s, o) => s + o.vencido, 0);
    const inad = aberto > 0.5 ? vencido / aberto : 0;
    const ws = this.abrirFolha(wb, "Carteira", [36, 14, 14, 18, 18, 18, 16]);
    this.pintarCabeca(ws, xl, imgId, "Prestação de contas — Carteira e inadimplência", sub + " · posição de hoje", [
      { label: "Em aberto", value: this.num(aberto), numFmt: "#,##0.00" },
      { label: "Vencido", value: this.num(vencido), color: "FFB91C1C", numFmt: "#,##0.00" },
      { label: "Inadimplência", value: inad, color: "FFB91C1C", numFmt: "0.0%" }
    ]);
    let row = this.pintarGrade(ws, xl, ["Empreendimento", "Contratos", "Ativos", "Recebido no mês", "Em aberto", "Vencido", "Inadimplência"], pack.obras.map((o) => [
      { v: o.nome, text: true },
      { v: o.contratos, fmt: "0" },
      { v: o.ativos, fmt: "0" },
      { v: this.num(o.recebidoMes), fmt: "#,##0.00" },
      { v: this.num(o.aberto), fmt: "#,##0.00" },
      { v: this.num(o.vencido), fmt: "#,##0.00" },
      { v: o.aberto > 0.5 ? o.vencido / o.aberto : 0, fmt: "0.0%" }
    ]), [
      { v: "Total" },
      { v: pack.obras.reduce((s, o) => s + o.contratos, 0), fmt: "0" },
      { v: pack.obras.reduce((s, o) => s + o.ativos, 0), fmt: "0" },
      { v: this.num(pack.obras.reduce((s, o) => s + o.recebidoMes, 0)), fmt: "#,##0.00" },
      { v: this.num(aberto), fmt: "#,##0.00" },
      { v: this.num(vencido), fmt: "#,##0.00" },
      { v: inad, fmt: "0.0%" }
    ]);
    row = this.faixaFolha(ws, xl, row + 1, "Inadimplência", 7);
    row = this.tabelaFolha(ws, xl, row, ["Título", "Cliente", "Unidade", "Empreendimento", "Vencimento mais antigo", "Vencido", "Em aberto"], pack.atrasados.map((b) => {
      const antiga = ((b.abertas || []).find((p) => p.overdue) || {}).due || "";
      return [
        { v: String(b.id || ""), text: true },
        { v: (b.cliente && (b.cliente.name || b.cliente.id)) || (typeof b.cliente === "string" ? b.cliente : "—"), text: true },
        { v: b.unidade || "—", text: true },
        { v: b.obraNome || "—", text: true },
        { v: this.dataBr(antiga), text: true },
        { v: this.num(b.vencido), fmt: "#,##0.00" },
        { v: this.num((Number(b.aVencer) || 0) + (Number(b.vencido) || 0)), fmt: "#,##0.00" }
      ];
    }));
    this.rodapeFolha(ws, xl, row);
  }
};

window.PrestacaoContasApp = PrestacaoContasApp;

/* Prévia do aviso "Prazo de distrato no Sienge" (montado em js/nucleo/app.js) para a tela de alertas.
   Usa uma cópia do modal real, para não mexer no aviso de verdade: não grava ciência, não carrega
   nem reconcilia o follow-up de documentos e não depende do perfil de quem abre. */
window.PopupPrevias = window.PopupPrevias || {};
window.PopupPrevias["distrato-mes"] = function () {
  if (typeof window.ensureDistratoPrazoModal !== "function" || typeof window.distratoPrazoCorpoHtml !== "function") return;
  if (document.getElementById("modal-distrato-prazo-previa")) return;
  let info = typeof window.distratoPrazoDoMes === "function" ? window.distratoPrazoDoMes() : { hoje: "", ultimo: "", penultimo: "", fase: "" };
  if (!info.fase) info = Object.assign({}, info, { hoje: info.penultimo || info.hoje, fase: "penultimo" });

  const jaExistia = !!document.getElementById("modal-distrato-prazo");
  const real = window.ensureDistratoPrazoModal();
  const caixa = real.cloneNode(true);
  if (!jaExistia) real.remove();
  caixa.id = "modal-distrato-prazo-previa";
  const corpo = caixa.querySelector("#distrato-prazo-corpo");
  const follow = caixa.querySelector("#distrato-prazo-follow");
  if (corpo) corpo.removeAttribute("id");
  if (follow) follow.removeAttribute("id");

  // Corpo: com a fila em memória, a função real lista os clientes; sem ela, entra um exemplo no mesmo formato.
  if (corpo) {
    if (Array.isArray(window.rawClientList)) {
      corpo.innerHTML = window.distratoPrazoCorpoHtml(info, true);
    } else {
      const lista = typeof window.distratoPrazoListaHtml === "function" ? window.distratoPrazoListaHtml : function () { return ""; };
      corpo.innerHTML = window.distratoPrazoCorpoHtml(info, false)
        + "<div style=\"display:flex;flex-direction:column;gap:8px;margin-top:14px;\">"
        + lista("NEX cumprida com distrato aplicável", [{ customerName: "Cliente exemplo", saleId: "9044" }], "")
        + lista("Cláusula suspensiva com prazo vencido", [], "Nenhum cliente com cláusula suspensiva pendente de suspensão.")
        + "</div>";
    }
  }

  // Follow-up: itens já carregados do Doc. Assinatura (sem recarregar nem reconciliar) ou um exemplo.
  if (follow && typeof window.distratoPrazoListaHtml === "function") {
    const app = window.DocAssinaturaApp;
    let itens = [];
    if (app && Array.isArray(app.itens) && app.itens.length) {
      itens = app.itens.filter(function (r) {
        return r && r.tipo === "distrato" && r.status !== "lancado" && (typeof app.mesmoUsuario !== "function" || app.mesmoUsuario(r));
      });
    } else {
      itens = [{ cliente: "Cliente exemplo", titulo: "9044" }];
    }
    const n = itens.length;
    const frase = n
      ? "Você tem " + n + " distrato" + (n === 1 ? "" : "s") + " no follow-up que ainda não " + (n === 1 ? "foi finalizado" : "foram finalizados") + ". O que já está como distrato no Sienge ou no Integra saiu desta lista."
      : "Você não tem distrato aguardando finalização no follow-up. O que já está como distrato no Sienge ou no Integra não entra nesta lista.";
    const gente = itens.map(function (r) {
      return { customerName: r.cliente, saleId: r.titulo && r.titulo !== "—" ? r.titulo : "" };
    });
    follow.innerHTML = "<p style=\"margin:12px 0 8px;color:" + (n ? "#9a3412" : "#64748b") + ";font-size:0.88rem;line-height:1.45;\">" + frase + "</p>"
      + (n ? window.distratoPrazoListaHtml("Ainda no follow-up", gente, "") : "");
  }

  // Ciência só fecha a prévia.
  caixa.querySelectorAll("button[onclick]").forEach(function (btn) {
    btn.removeAttribute("onclick");
    btn.addEventListener("click", function () { caixa.remove(); });
  });
  caixa.style.display = "flex";
  document.body.appendChild(caixa);
  if (window.lucide && typeof window.crmCriarIcones === "function") window.crmCriarIcones(caixa);
  else if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
};
