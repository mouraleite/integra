/* Marketing · Budget
   Verba = VGV da obra (Sienge) × % de marketing (definido em Configurações).
   Centro de custo com MARKETING no nome: 100% das despesas entram no budget.
   Centro sem MARKETING no nome: baixas, em aberto e previsões nas contas do grupo 2.03.05 MARKETING
   Realizado: data da baixa, valor líquido mais os impostos retidos.
   Só entram baixas tipo 1 (pagamento) e tipo 10 (adiantamento). Abatimento de adiantamento, cancelamento e as outras baixas ficam de fora, como no relatório do Sienge.
   Previsão paga, cancelada ou com saldo zero sai da previsão. O que continua em aberto fica na data de vencimento, sem mudar para o mês corrente.
   (a conta, as filhas e as contas alocadas em 05.02 MARKETING na visão DFC).
   No gráfico, comprometido é só o título em aberto, igual ao detalhamento. A previsão fica numa barra própria.
   A aba Contratos mostra quem está em dia, quem não pagou nada e quem deve a entrada (possíveis cancelamentos).
   A aba Perfil da venda cruza sexo e idade dos clientes com a situação de pagamento e os cancelamentos. */
const MarketingBudgetApp = {
  /* 13/12/2026: a mesma tela serve ao Budget comercial (ComercialBudgetApp, no fim do arquivo). O que muda por tipo
     fica nestas propriedades: nomes dos objetos e das raízes, grupo de contas, nome do centro "integral" e o campo do %
     no centro de custo (Financeiro › Centros de custo). */
  TIPO: "mkt",
  NOME: "MarketingBudgetApp",
  CFG_NOME: "MarketingConfigApp",
  ROOT: "marketing-budget-root",
  ROOT_OUTRO: "comercial-budget-root",
  CFG_TAB: "marketing-config",
  ROT: "marketing",
  TITULO: "Budget de marketing",
  ROT_VERBA: "Verba de marketing",
  CC_NOME: "MARKETING",
  GRUPO_ID: "g_05_02",
  GRUPO_NOME: "MARKETING",
  PREFIXO: "2.03.05",
  CAMPO_PCT: "perc_mkt",
  cfgApp() {
    return window[this.CFG_NOME] || null;
  },
  CONFIG_COLLECTION: "marketing_budget_config",
  CACHE_TITULOS_COL: "marketing_budget_titulos",
  CACHE_VENDAS_COL: "marketing_budget_vendas",
  CACHE_TITULOS_MS: 30 * 60 * 1000,
  CACHE_CURTO_MS: 5 * 60 * 1000,
  _cacheTitulos: {},
  _cacheVendas: {},
  CONFIG_LOCAL: "crm_marketing_budget_config",
  CAT_DOC: "_categorias",
  CAT_PADRAO: /MARKET|PUBLICI|PROPAGAND|M[IÍ]DIA|EVENTO|BRINDE|PATROCIN|STAND|PANFLET|OUTDOOR|ANUNCI|DIVULGA/i,

  state: {
    costCenters: [],
    ccId: "",
    ccOpen: false,
    ccQuery: "",
    verbas: {},
    startDate: "",
    endDate: "",
    loading: false,
    progress: "",
    progressRatio: 0,
    error: "",
    consultado: false,
    consultaChave: "",
    consultaPronta: false,
    obra: null,
    pct: 0,
    catSel: null,
    categorias: {},
    rows: [],
    vendas: [],
    distratos: [],
    eventos: [],
    filtroGasto: "todos",
    credoresSel: [],
    planosSel: [],
    credorOpen: false,
    planoOpen: false,
    credorQuery: "",
    planoQuery: "",
    sortGasto: "data",
    sortGastoDir: "asc",
    lotesCache: null,
    ccsCfg: [],
    aba: "budget",
    ctrEscopo: "periodo",
    sortCtr: "emissao",
    sortCtrDir: "desc",
    catOpen: false,
    catQuery: "",
    catPend: null,
    adimpl: { status: "", porVenda: {} },
    perfis: { status: "", map: {}, feitos: 0, total: 0 },
    gen: 0
  },
  charts: {},
  PERFIL_LOCAL: "crm_mkt_perfil_clientes",
  FAIXAS: ["Até 25", "26 a 35", "36 a 45", "46 a 55", "56 a 65", "Acima de 65", "Sem dados"],
  SEXOS: { F: "Feminino", M: "Masculino", PJ: "Pessoa jurídica", "?": "Não informado" },

  esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  },

  fold(s) {
    return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  },

  /** Centro de marketing: o nome do centro de custo contém MARKETING. */
  ccTemMarketing(ccId, ccNome) {
    const cc = (this.state.costCenters || []).find((c) => String(c.id) === String(ccId));
    const nome = (cc && (cc.name || cc.nome)) || ccNome || "";
    return !!this.CC_NOME && this.fold(nome).includes(this.CC_NOME);
  },

  /**
   * Grupo de marketing do plano: conta 2.03.05 MARKETING e as filhas,
   * mais as contas colocadas no grupo 05.02 MARKETING da visão DFC.
   */
  async carregarGrupoMarketing() {
    let cats = (window.PlanoFinanceiroApp && Array.isArray(PlanoFinanceiroApp.categories) && PlanoFinanceiroApp.categories) || [];
    if (!cats.length && window.SiengeApiService && typeof SiengeApiService.getPaymentCategories === "function") {
      try { cats = await SiengeApiService.getPaymentCategories() || []; } catch (e) { cats = []; }
    }
    const prefixos = new Set([this.PREFIXO]);
    const ids = new Set();
    (cats || []).forEach((c) => {
      const id = String(c && c.id || "").trim();
      const nome = this.fold(c && (c.name || c.description || c.financialCategoryName));
      if (!id) return;
      const partes = id.split(".").filter(Boolean).length;
      if (id === this.PREFIXO || id.replace(/\D/g, "") === this.PREFIXO.replace(/\D/g, "") || (nome === this.GRUPO_NOME && partes >= 3)) prefixos.add(id);
    });
    let visoes = [];
    try { visoes = JSON.parse(localStorage.getItem("crm_plano_visoes_v2") || "[]") || []; } catch (e) { visoes = []; }
    if (window.PlanoFinanceiroApp && Array.isArray(PlanoFinanceiroApp.visoes) && PlanoFinanceiroApp.visoes.length) visoes = PlanoFinanceiroApp.visoes;
    visoes.forEach((v) => {
      (v.groups || []).forEach((g) => {
        const nome = this.fold(g && g.name);
        // 17/12/2026: o comercial soma mais de um grupo (GRUPOS); o MKT continua com um só.
        const grupos = this.GRUPOS || [{ id: this.GRUPO_ID, nome: this.GRUPO_NOME }];
        if (!g || !grupos.some((x) => g.id === x.id || nome.includes(x.nome))) return;
        (g.accounts || []).forEach((id) => ids.add(String(id)));
      });
    });
    this._grupoMkt = { prefixos: [...prefixos], ids };
  },

  /** Conta paga entra no budget quando pertence ao grupo MARKETING (código, filha ou visão). */
  contaNoGrupoMarketing(catId) {
    const id = String(catId || "").trim();
    if (!id) return false;
    const grupo = this._grupoMkt || { prefixos: [this.PREFIXO], ids: new Set() };
    if (grupo.ids && grupo.ids.has(id)) return true;
    const dig = id.replace(/\D/g, "");
    return (grupo.prefixos || []).some((p) => {
      if (id === p || id.startsWith(p + ".")) return true;
      const pd = String(p).replace(/\D/g, "");
      return !!(pd && dig && (dig === pd || dig.startsWith(pd)));
    });
  },

  /** Centro com MARKETING no nome: todas as despesas. Os demais: pago, em aberto e previsão do grupo. */
  gastoEntraNoBudget(r) {
    if (!r) return false;
    if (this.ccTemMarketing(r.ccId, r.ccNome)) return true;
    return this.contaNoGrupoMarketing(r.catId);
  },

  money(v) {
    return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  },

  /** Número no padrão brasileiro, sem o símbolo R$. */
  valorLista(v) {
    return (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  },

  moneyShort(v) {
    const n = Number(v) || 0;
    const a = Math.abs(n);
    if (a >= 1e6) return "R$ " + (n / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + " mi";
    if (a >= 1e3) return "R$ " + (n / 1e3).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mil";
    return this.money(n);
  },

  dataBr(iso) {
    const p = String(iso || "").slice(0, 10).split("-");
    return p.length === 3 && p[0] ? `${p[2]}/${p[1]}/${p[0]}` : "—";
  },

  iso(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  },

  ccLabel(cc) {
    if (!cc) return "";
    const nome = String(cc.name || cc.nome || "").trim().toUpperCase();
    return nome ? `${cc.id} - ${nome}` : String(cc.id);
  },

  ccAtual() {
    return this.state.costCenters.find((c) => String(c.id) === String(this.state.ccId)) || null;
  },

  idsComUnidade() {
    const ids = new Set(this.state.ccsComUnidade || []);
    const E = window.EstoqueComercialApp;
    const marcar = (u) => {
      const id = u && (u.enterpriseId || u.costCenterId);
      if (id) ids.add(String(id));
    };
    ((E && E.state && E.state.units) || []).forEach(marcar);
    try {
      const raw = JSON.parse(localStorage.getItem("crm_estoque_posicao_v1") || "null");
      ((raw && (raw.units || (raw.data && raw.data.units))) || []).forEach(marcar);
    } catch (e) {}
    try {
      const salvos = JSON.parse(localStorage.getItem("crm_cc_ids_com_unidade") || "[]");
      (Array.isArray(salvos) ? salvos : []).forEach((id) => id && ids.add(String(id)));
    } catch (e) {}
    return ids;
  },

  idsComCarteira() {
    const ids = new Set();
    const clientes = (window.AppState && AppState.customers) || {};
    Object.values(clientes).forEach((c) => { if (c && c.costCenterId != null && c.costCenterId !== "") ids.add(String(c.costCenterId)); });
    return ids;
  },

  /** Empreendimentos no padrão Moura Leite (tipo loteamento/incorporação no cadastro de centros de custo, sem CC de departamento) que têm unidades no estoque ou carteira. */
  empreendimentos() {
    const E = window.EstoqueComercialApp;
    let custom = {};
    try { custom = JSON.parse(localStorage.getItem("crm_centros_custo_custom") || "{}") || {}; } catch (e) {}
    const TIPOS = ["Loteamento Aberto", "Loteamento Fechado", "Incorporação"];
    const base = this.state.costCenters.filter((c) => {
      const id = String((c && c.id) || "").trim();
      if (!(E && E.isEmpreendimentoCcId ? E.isEmpreendimentoCcId(id) : /^[12]/.test(id))) return false;
      return !(E && E.isDeptOnlyCc && E.isDeptOnlyCc(c));
    });
    const tipados = base.filter((c) => TIPOS.includes((custom[c.id] || custom[String(c.id)] || {}).tipo_cc || ""));
    const lista = tipados.length ? tipados : base;
    const unidades = this.idsComUnidade();
    const carteira = this.idsComCarteira();
    if (!unidades.size && !carteira.size) return lista;
    return lista.filter((c) => unidades.has(String(c.id)) || carteira.has(String(c.id)));
  },

  temCadastroVerba(cfg) {
    if (!cfg || typeof cfg !== "object") return false;
    if (cfg.pct != null && cfg.pct !== "" && Number.isFinite(Number(cfg.pct))) return true;
    return Array.isArray(cfg.ccs) && cfg.ccs.length > 0;
  },

  idsComVerba() {
    const ids = new Set();
    const add = (map) => {
      Object.keys(map || {}).forEach((k) => {
        if (k === this.CAT_DOC) return;
        if (this.temCadastroVerba(map[k])) ids.add(String(k));
      });
    };
    add(this.state.verbas);
    add(this.configLocal());
    const C = this.cfgApp();
    if (C && C.state) add(C.state.lista);
    // 13/12/2026: % no centro de custo também conta como verba cadastrada.
    const custom = this.customCcs();
    Object.keys(custom).forEach((k) => { if (this.pctDe(k).pct != null) ids.add(String(k)); });
    return ids;
  },

  /* 13/12/2026: campos do cadastro de centros de custo (VGV, % MKT, % comercial). */
  customCcs() {
    let custom = {};
    try {
      const raw = localStorage.getItem("crm_centros_custo_custom") || "{}";
      custom = typeof window.parseCentrosCustoCustomMap === "function" ? window.parseCentrosCustoCustomMap(raw) : (JSON.parse(raw) || {});
    } catch (e) {}
    if (window.CentrosCustoState && CentrosCustoState.customFields) custom = Object.assign({}, custom, CentrosCustoState.customFields);
    return custom || {};
  },
  customCc(id) {
    const c = this.customCcs();
    return c[id] || c[String(id)] || {};
  },
  /** % do budget: o do centro de custo; sem ele, no MKT, o % antigo da configuração. */
  pctDe(id, cfg) {
    const v = this.customCc(id)[this.CAMPO_PCT];
    if (v != null && v !== "" && Number.isFinite(Number(v))) return { pct: Number(v), fonte: "centro" };
    if (this.TIPO === "mkt" && cfg && cfg.pct != null && cfg.pct !== "" && Number.isFinite(Number(cfg.pct))) return { pct: Number(cfg.pct), fonte: "antigo" };
    // 17/12/2026: comercial: empreendimento configurado sem % no centro de custo usa o padrão (1,1%).
    if (this.PCT_PADRAO != null && cfg) return { pct: this.PCT_PADRAO, fonte: "padrao" };
    return { pct: null, fonte: "sem" };
  },

  // marketing_budget_config no Supabase: uma linha por CC ({ ccs, pct }) e a "_categorias" ({ ids }).
  tabelaConfig() {
    return window.DadosFinanceiro ? window.DadosFinanceiro.tabela(this.CONFIG_COLLECTION) : null;
  },

  async carregarVerbas() {
    const lista = {};
    const tab = this.tabelaConfig();
    if (tab) {
      try {
        const linhas = await tab.listar();
        linhas.forEach((d) => {
          const id = String(d.id);
          if (id === this.CAT_DOC) return;
          const data = Object.assign({}, d);
          delete data.id;
          lista[id] = data;
        });
      } catch (e) {
        console.warn("[Budget] verbas", e);
      }
    }
    const local = this.configLocal();
    Object.keys(local).forEach((k) => {
      if (k !== this.CAT_DOC && !lista[k]) lista[k] = local[k];
    });
    this.state.verbas = lista;
  },

  empreendimentoOptions(selId, opts) {
    const sel = String(selId || "");
    let lista = this.empreendimentos();
    if (opts && opts.somenteVerba) {
      const ids = this.idsComVerba();
      lista = lista.filter((c) => ids.has(String(c.id)));
    }
    const atual = sel && !lista.some((c) => String(c.id) === sel) ? this.state.costCenters.find((c) => String(c.id) === sel) : null;
    const vazio = opts && opts.somenteVerba ? "Nenhum empreendimento com verba cadastrada" : "Selecione o empreendimento";
    return `<option value="">${vazio}</option>`
      + (atual ? [atual] : []).concat(lista).map((c) => `<option value="${this.esc(c.id)}" ${String(c.id) === sel ? "selected" : ""}>${this.esc(this.ccLabel(c))}</option>`).join("");
  },

  contarLotes(units) {
    const vendidosCod = ["V", "O", "G", "P", "L"];
    const vendido = (u) => {
      const code = String((u && u.commercialStock) || "").trim().toUpperCase();
      if (vendidosCod.includes(code)) return true;
      if (code) return false;
      const sit = String((u && (u.situation || u.commercialStockName)) || "").toLowerCase();
      if (/distrat|cancel|dispon|devolv/.test(sit)) return false;
      return !!(u && u.contractId);
    };
    const lista = units || [];
    const vendidos = lista.filter(vendido).length;
    return { total: lista.length, vendidos, faltam: Math.max(0, lista.length - vendidos) };
  },

  unitsEstoque(id) {
    const E = window.EstoqueComercialApp;
    const mesmo = (u) => String((u && (u.enterpriseId || u.costCenterId)) || "") === id;
    let units = ((E && E.state && E.state.units) || []).filter(mesmo);
    if (units.length) return units;
    try {
      const raw = JSON.parse(localStorage.getItem("crm_estoque_posicao_v1") || "null");
      units = ((raw && raw.units) || []).filter(mesmo);
    } catch (e) { units = []; }
    return units;
  },

  lotesDoEmpreendimento() {
    const id = String(this.state.ccId || "");
    if (!id) return { total: 0, vendidos: 0, faltam: 0, status: "" };
    const cache = this.state.lotesCache;
    if (cache && cache.id === id) return cache;
    const units = this.unitsEstoque(id);
    if (units.length) {
      this.state.lotesCache = Object.assign({ id, status: "ok" }, this.contarLotes(units));
      return this.state.lotesCache;
    }
    this.carregarLotesEstoque(id);
    return { total: 0, vendidos: 0, faltam: 0, status: "lendo" };
  },

  /** Lotes da Posição de estoque deste empreendimento (memória, cache local ou Firebase). */
  async carregarLotesEstoque(id) {
    if (this._lotesLoading === id) return;
    this._lotesLoading = id;
    try {
      let units = this.unitsEstoque(id);
      if (!units.length) {
        // Estoque no Supabase (estoque_comercial: uma linha por unidade; antes docs cc_<id>_<n>).
        if (window.DadosEngenharia) {
          units = await window.DadosEngenharia.listarUnidadesEstoque({ enterpriseId: id });
        }
      }
      if (String(this.state.ccId) !== id) return;
      this.state.lotesCache = Object.assign({ id, status: units.length ? "ok" : "vazio" }, this.contarLotes(units));
      if (this.state.aba === "contratos" && !this.state.loading) this.render();
    } catch (e) {
      console.warn("[Budget] lotes da posição de estoque", e);
      if (String(this.state.ccId) === id) this.state.lotesCache = { id, total: 0, vendidos: 0, faltam: 0, status: "vazio" };
    } finally {
      if (this._lotesLoading === id) this._lotesLoading = "";
    }
  },

  /** Sem estoque nem carteira carregados nesta sessão, lê do Supabase (estoque_comercial) quais empreendimentos têm unidades. */
  async carregarUnidades() {
    const s = this.state;
    if (s.unidadesLidas || s.ccsComUnidade || this.idsComUnidade().size) return false;
    const D = window.DadosEngenharia;
    if (!D) return false;
    try {
      // Só id e empreendimento de cada unidade (select reduzido).
      const units = await D.listarUnidadesEstoque({ colunas: "id, enterprise_id" });
      const ids = new Set();
      units.forEach((u) => {
        const id = u && (u.enterpriseId || u.costCenterId);
        if (id) ids.add(String(id));
      });
      s.ccsComUnidade = [...ids];
      s.unidadesLidas = true;
      return ids.size > 0;
    } catch (e) {
      console.warn("[Budget] unidades por empreendimento", e);
      s.ccsComUnidade = [];
      s.unidadesLidas = true;
      return false;
    }
  },

  async carregarCcs() {
    const s = this.state;
    if (!s.costCenters.length) {
      try {
        const list = window.SiengeApiService && SiengeApiService.getCostCenters ? await SiengeApiService.getCostCenters() : [];
        s.costCenters = (Array.isArray(list) ? list : []).slice().sort((a, b) => String(a.id).localeCompare(String(b.id), "pt-BR", { numeric: true }));
      } catch (e) {
        s.costCenters = [];
      }
    }
    return s.costCenters;
  },

  async init() {
    const s = this.state;
    if (!s.startDate) {
      const d = new Date();
      s.startDate = d.getFullYear() + "-01-01";
      s.endDate = d.getFullYear() + "-12-31";
    }
    await this.carregarCcs();
    await this.carregarVerbas();
    this.render();
    if (await this.carregarUnidades()) this.render();
  },

  /** Centros de custo que compõem os gastos da obra; sem configuração, só o centro da própria obra. */
  ccsDaConfig(cfg, obraId) {
    const ids = cfg && Array.isArray(cfg.ccs) && cfg.ccs.length ? cfg.ccs.map(String) : [String(obraId)];
    return [...new Set(ids)];
  },

  abrirConfig() {
    const C = this.cfgApp();
    if (C) C.state.ccId = String(this.state.ccId || "");
    if (typeof switchTab === "function") switchTab(this.CFG_TAB, "Configurações");
  },

  /* ---------- configuração (% de marketing e planos financeiros) ---------- */
  configLocal() {
    try { return JSON.parse(localStorage.getItem(this.CONFIG_LOCAL) || "{}") || {}; } catch (e) { return {}; }
  },

  salvarConfigLocal(key, value) {
    const all = this.configLocal();
    all[key] = value;
    try { localStorage.setItem(this.CONFIG_LOCAL, JSON.stringify(all)); } catch (e) {}
  },

  async lerConfig(key) {
    const tab = this.tabelaConfig();
    if (tab) {
      try {
        const data = await tab.obter(key);
        if (data) {
          delete data.id;
          this.salvarConfigLocal(key, data);
          return data;
        }
      } catch (e) {
        console.warn("[Budget] config", key, e);
      }
    }
    return this.configLocal()[key] || null;
  },

  async gravarConfig(key, data) {
    const payload = { ...data, updatedAt: new Date().toISOString(), updatedBy: (window.MarketingApp && MarketingApp.currentUserName()) || "" };
    this.salvarConfigLocal(key, payload);
    const tab = this.tabelaConfig();
    if (!tab) return false;
    try {
      await tab.gravar(key, payload, { merge: true });
      return true;
    } catch (e) {
      console.warn("[Budget] gravar config", key, e);
      return false;
    }
  },

  categoriasSelecionadas() {
    const s = this.state;
    if (Array.isArray(s.catSel)) return s.catSel;
    return Object.values(s.categorias).filter((c) => this.CAT_PADRAO.test(c.nome)).map((c) => c.id);
  },

  /* ---------- consulta ---------- */
  onCcSelect(id) {
    this.state.ccId = String(id || "");
  },

  onField(key, value) {
    if (this.state[key] === value) return;
    this.state[key] = value;
    if (key === "startDate" || key === "endDate") this.aplicarFiltroConsulta();
  },

  consultaChave() {
    const s = this.state;
    return [s.ccId || "", s.startDate || "", s.endDate || ""].join("|");
  },

  aplicarFiltroConsulta() {
    const s = this.state;
    const mesma = !!(s.consultaChave && s.consultaChave === this.consultaChave());
    if (mesma) {
      if (s.consultaPronta && !s.consultado && !s.loading) {
        s.consultado = true;
        s.error = "";
        this.render();
      }
      return;
    }
    if (!s.consultado && !s.loading && !s.error) return;
    s.gen += 1;
    s.consultado = false;
    s.loading = false;
    s.error = "";
    s.progress = "";
    s.progressRatio = 0;
    this.render();
  },

  textoProgresso(text) {
    return String(text || "")
      .replace(/\s*\(\s*\d+\s+de\s+\d+\s*\)/gi, "")
      .replace(/\s*·\s*período\s+\d+\s+de\s+\d+/gi, "")
      .replace(/\s*·\s*centro\s+[\d.\-]+/gi, "")
      .replace(/\s+\d+\s+de\s+\d+/gi, "")
      .replace(/\d+/g, "")
      .replace(/\s*·\s*(·\s*)+/g, " · ")
      .replace(/\s{2,}/g, " ")
      .trim();
  },

  setProgress(text, ratio) {
    const clean = this.textoProgresso(text);
    this.state.progress = clean;
    if (Number.isFinite(Number(ratio))) {
      this.state.progressRatio = Math.max(0, Math.min(1, Number(ratio)));
    }
    const el = document.getElementById("mkb-progress");
    if (el) el.textContent = clean;
    const bar = document.getElementById("mkb-progress-bar");
    if (bar) bar.style.width = Math.round((this.state.progressRatio || 0) * 100) + "%";
  },

  async consultar() {
    const s = this.state;
    const cc = this.ccAtual();
    if (!cc) { alert("Escolha o empreendimento (centro de custo)."); return; }
    if (!s.startDate || !s.endDate || s.startDate > s.endDate) { alert("Informe um período válido."); return; }
    const gen = (s.gen += 1);
    s.consultaChave = this.consultaChave();
    const salva = this.consultaRecenteServe(cc);
    if (salva) {
      this.aplicarConsultaSalva(salva, cc, gen);
      return;
    }
    s.consultaPronta = false;
    s.loading = true;
    s.error = "";
    s.consultado = true;
    s.progress = "Lendo o cadastro da obra (VGV)…";
    s.progressRatio = 0.06;
    s.rows = [];
    s.credoresSel = [];
    s.planosSel = [];
    s.credorOpen = false;
    s.planoOpen = false;
    s.lotesCache = null;
    s.vendas = [];
    s.distratos = [];
    s.adimpl = { status: "", porVenda: {} };
    s.perfis = { status: "", map: {}, feitos: 0, total: 0 };
    this.render();
    try {
      this.setProgress("Lendo o cadastro da obra (VGV)…", 0.06);
      const [obra, cfg, catCfg] = await Promise.all([
        this.lerVgv(cc),
        this.lerConfig(String(cc.id)),
        this.lerConfig(this.CAT_DOC)
      ]);
      if (gen !== s.gen) return;
      s.obra = obra;
      s.pct = this.pctDe(cc.id, cfg).pct || 0;
      s.ccsCfg = this.ccsDaConfig(cfg, cc.id);
      s.catSel = catCfg && Array.isArray(catCfg.ids) ? catCfg.ids.map(String) : null;
      s.eventos = await this.lerEventos(cc.id);
      this.setProgress("Lendo o grupo de " + this.ROT + " do plano financeiro…", 0.16);
      await this.carregarGrupoMarketing();
      if (gen !== s.gen) return;
      const bills = [];
      for (let i = 0; i < s.ccsCfg.length; i++) {
        const alvo = s.costCenters.find((c) => String(c.id) === s.ccsCfg[i]) || { id: s.ccsCfg[i] };
        const parte = await this.buscarTitulos(alvo, gen);
        if (gen !== s.gen) return;
        bills.push.apply(bills, parte);
      }
      this.montarGastos(bills, s.ccsCfg);
      await this.tirarPpcQueVirouNota(gen);
      if (gen !== s.gen) return;
      this.setProgress("Buscando as vendas do empreendimento…", 0.94);
      await this.buscarVendas(cc, gen);
    } catch (e) {
      if (gen !== s.gen) return;
      console.error("[Budget]", e);
      s.error = (e && e.message) ? e.message : "Falha ao consultar o Sienge.";
    }
    if (gen !== s.gen) return;
    s.loading = false;
    s.progress = "";
    s.consultaPronta = !s.error;
    if (!s.error) this.guardarConsultaRecente(cc, gen);
    this.render();
    if (!s.error) this.carregarComplementos(cc, gen);
  },

  /** Período pedido cabe numa consulta do mesmo empreendimento feita há menos de 5 minutos. */
  consultaRecenteServe(cc) {
    const s = this.state;
    const salva = this._consultaRecente;
    if (!salva || !cc) return null;
    if (String(salva.ccId) !== String(cc.id)) return null;
    if (Date.now() - Number(salva.savedAt) > this.CACHE_CURTO_MS) return null;
    if (s.startDate < salva.start || s.endDate > salva.end) return null;
    const ids = salva.ccsCfg && salva.ccsCfg.length ? salva.ccsCfg : [cc.id];
    const cobre = ids.every((id) => {
      const item = this._cacheTitulos[String(id)];
      return this.cacheTitulosValido(item) && s.startDate >= item.start && s.endDate <= item.end;
    });
    return cobre ? salva : null;
  },

  guardarConsultaRecente(cc, gen) {
    const s = this.state;
    this._consultaRecente = {
      savedAt: Date.now(),
      gen: gen,
      ccId: String(cc.id),
      start: s.startDate,
      end: s.endDate,
      ccsCfg: (s.ccsCfg || []).slice(),
      obra: s.obra,
      pct: s.pct,
      catSel: s.catSel ? s.catSel.slice() : null,
      eventos: (s.eventos || []).slice(),
      vendas: (s.vendas || []).slice(),
      distratos: (s.distratos || []).slice(),
      adimpl: s.adimpl,
      perfis: s.perfis,
      ppcCobertos: this._ppcCobertos || null
    };
  },

  aplicarConsultaSalva(salva, cc, gen) {
    const s = this.state;
    s.consultado = true;
    s.credoresSel = [];
    s.planosSel = [];
    s.credorOpen = false;
    s.planoOpen = false;
    s.obra = salva.obra;
    s.pct = salva.pct;
    s.ccsCfg = (salva.ccsCfg || []).slice();
    s.catSel = salva.catSel ? salva.catSel.slice() : null;
    s.eventos = (salva.eventos || []).slice();
    const bills = [];
    (s.ccsCfg.length ? s.ccsCfg : [cc.id]).forEach((id) => {
      const item = this._cacheTitulos[String(id)];
      const lista = item && Array.isArray(item.bills) ? item.bills : [];
      lista.forEach((bill) => {
        if (this.billEntraNoPeriodo(bill, s.startDate, s.endDate)) bills.push(bill);
      });
    });
    this.setProgress("Usando a consulta recente…", 0.9);
    this.montarGastos(this.mesclarTitulos(bills), s.ccsCfg);
    const app = window.ComprasPrevisoesApp || window.ComprasControleApp;
    if (salva.ppcCobertos && app) {
      const rows = (s.rows || []).filter((row) => !salva.ppcCobertos[this.chavePedido(row, app)]);
      rows.forEach((row, i) => { row.idx = i; });
      const cats = {};
      rows.forEach((row) => {
        if (!cats[row.catId]) cats[row.catId] = { id: row.catId, nome: row.catNome, total: 0 };
        cats[row.catId].total += row.valor;
      });
      s.rows = rows;
      s.categorias = cats;
    }
    const dentro = (iso) => {
      const d = String(iso || "").slice(0, 10);
      return !!(d && d >= s.startDate && d <= s.endDate);
    };
    s.vendas = (salva.vendas || []).filter((v) => dentro(v.data));
    s.distratos = (salva.distratos || []).filter((v) => dentro(v.dataCancel || v.data));
    s.adimpl = salva.adimpl && salva.adimpl.status === "ok"
      ? salva.adimpl
      : { status: "", porVenda: {} };
    s.perfis = salva.perfis && salva.perfis.status === "ok"
      ? salva.perfis
      : { status: "", map: {}, feitos: 0, total: 0 };
    s.loading = false;
    s.progress = "";
    s.error = "";
    s.consultaPronta = true;
    this.render();
    if (gen === s.gen && (s.adimpl.status !== "ok" || s.perfis.status !== "ok")) {
      this.carregarComplementos(cc, gen);
    }
  },

  /** Depois do budget na tela: situação de pagamento das vendas e perfil dos clientes. */
  async carregarComplementos(cc, gen) {
    const s = this.state;
    if (!s.vendas.length && !s.distratos.length) {
      s.adimpl.status = "vazio";
      s.perfis.status = "vazio";
      return;
    }
    try {
      await this.carregarAdimplencia(cc, gen);
    } catch (e) {
      console.warn("[Budget] adimplência", e);
      if (gen === s.gen) s.adimpl.status = "erro";
    }
    if (gen !== s.gen) return;
    this.repintarVendas();
    if (s.aba === "perfil" || s.aba === "contratos") this.render();
    try {
      await this.carregarPerfis(gen);
    } catch (e) {
      console.warn("[Budget] perfil", e);
      if (gen === s.gen) s.perfis.status = "erro";
    }
    if (gen === s.gen && s.aba === "perfil") this.render();
    const salva = this._consultaRecente;
    if (salva && salva.gen === gen) {
      salva.adimpl = s.adimpl;
      salva.perfis = s.perfis;
    }
  },

  async lerVgv(cc) {
    let obra = null;
    try {
      obra = window.SiengeApiService && SiengeApiService.getEnterpriseVgv ? await SiengeApiService.getEnterpriseVgv(cc.id) : null;
    } catch (e) {
      console.warn("[Budget] obra", cc.id, e);
    }
    // 13/12/2026: o VGV digitado no centro de custo manda; vazio, vale o da obra no Sienge.
    const manual = parseFloat(this.customCc(cc.id).valor_vgv) || 0;
    if (manual > 0) return { vgv: manual, fonte: "centro", nome: (obra && obra.nome) || "" };
    if (obra && obra.vgv > 0) return { vgv: obra.vgv, fonte: "obra", nome: obra.nome || "" };
    return { vgv: 0, fonte: "sem", nome: (obra && obra.nome) || "" };
  },

  async lerEventos(ccId) {
    let list = (window.MarketingState && MarketingState.budgets) || [];
    if (!list.length && window.DadosFinanceiro) {
      try {
        list = await window.DadosFinanceiro.tabela("marketing_budgets").listar();
      } catch (e) {
        list = [];
      }
    }
    return list.filter((b) => String(b.costCenterId) === String(ccId));
  },

  deslocarDia(iso, delta) {
    const d = new Date(String(iso || "").slice(0, 10) + "T12:00:00");
    if (Number.isNaN(d.getTime())) return "";
    d.setDate(d.getDate() + delta);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  },

  /* Trechos do período pedido que a consulta recente ainda não cobre. */
  periodosFaltantes(cache, inicio, fim) {
    if (!cache || !cache.start || !cache.end || inicio > cache.end || fim < cache.start) {
      return [{ start: inicio, end: fim }];
    }
    const faltam = [];
    if (inicio < cache.start) faltam.push({ start: inicio, end: this.deslocarDia(cache.start, -1) });
    if (fim > cache.end) faltam.push({ start: this.deslocarDia(cache.end, 1), end: fim });
    return faltam.filter((f) => f.start && f.end && f.start <= f.end);
  },

  cacheTitulosValido(item) {
    if (!item || !item.savedAt || !Array.isArray(item.bills)) return false;
    return Date.now() - Number(item.savedAt) <= this.CACHE_TITULOS_MS;
  },

  async lerCacheTitulos(ccId) {
    const id = String(ccId || "");
    const mem = this._cacheTitulos[id];
    if (this.cacheTitulosValido(mem)) return mem;
    if (!window.DadosFinanceiro) return null;
    try {
      // marketing_budget_titulos no Supabase: uma linha por CC com bills inteiro (sem as partes <cc>_<i>).
      const data = await window.DadosFinanceiro.lerCacheTitulosMarketing(id);
      if (!data) return null;
      if (Date.now() - Number(data.savedAt) > this.CACHE_TITULOS_MS) return null;
      const bills = data.bills;
      if (!Array.isArray(bills)) return null;
      const item = { start: String(data.start || ""), end: String(data.end || ""), savedAt: Number(data.savedAt), bills: bills };
      if (!this.cacheTitulosValido(item)) return null;
      this._cacheTitulos[id] = item;
      return item;
    } catch (e) {
      console.warn("[Budget] cache", e);
      return null;
    }
  },

  async gravarCacheTitulos(ccId, start, end, bills) {
    const id = String(ccId || "");
    const savedAt = Date.now();
    const item = { start: start, end: end, savedAt: savedAt, bills: bills || [] };
    this._cacheTitulos[id] = item;
    if (!window.DadosFinanceiro) return;
    try {
      await window.DadosFinanceiro.gravarCacheTitulosMarketing(id, start, end, item.bills, savedAt);
    } catch (e) {
      console.warn("[Budget] não gravei o cache", e);
    }
  },

  billEntraNoPeriodo(bill, inicio, fim) {
    const datas = [];
    const add = (v) => {
      const d = String(v || "").slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) datas.push(d);
    };
    add(bill && bill.dueDate);
    add(bill && bill.issueDate);
    const pays = (bill && bill.payments) || [];
    (Array.isArray(pays) ? pays : [pays]).forEach((p) => {
      if (!p) return;
      add(p.paymentDate);
      add(p.payOffDate);
      add(p.date);
      const movs = p.bankMovements || [];
      (Array.isArray(movs) ? movs : [movs]).forEach((bm) => add(bm && bm.bankMovementDate));
    });
    if (!datas.length) return true;
    return datas.some((d) => d >= inicio && d <= fim);
  },

  async buscarTitulos(cc, gen, rotulo, onStep) {
    const base = window.ComprasControleApp || window.ComprasPrevisoesApp;
    if (!base || typeof base.outcomeRange !== "function") throw new Error("O módulo de contas a pagar não está disponível.");
    const s = this.state;
    const api = Object.create(base);
    const companyId = String(cc.idCompany != null ? cc.idCompany : (cc.companyId != null ? cc.companyId : ""));
    const inicio = s.startDate;
    const fim = s.endDate;
    let cache = null;
    try { cache = await this.lerCacheTitulos(cc.id); } catch (e) { cache = null; }
    if (gen !== s.gen) return [];
    const recente = this.cacheTitulosValido(cache) ? cache : null;
    const faltam = recente ? this.periodosFaltantes(recente, inicio, fim) : [{ start: inicio, end: fim }];
    const reaproveita = !!(recente && !(inicio > recente.end || fim < recente.start));
    const faixas = [];
    faltam.forEach((f) => {
      const pedacos = typeof siengeSplitDateRange === "function" ? siengeSplitDateRange(f.start, f.end) : [f];
      pedacos.forEach((p) => faixas.push(p));
    });
    const tipos = [
      { tipo: "P", fase: faixas.length && reaproveita ? "Buscando as baixas do período que ainda não foi carregado…" : "Buscando as baixas do período…" },
      { tipo: "D", fase: faixas.length && reaproveita ? "Buscando os títulos em aberto que ainda não foram carregados…" : "Buscando os títulos em aberto…" }
    ];
    const bills = reaproveita ? recente.bills.slice() : [];
    if (!faixas.length) this.setProgress("Usando a consulta recente…", 0.7);
    for (let t = 0; t < tipos.length && faixas.length; t++) {
      api.outcomeEndpoint = (start, end, emp) => "/bulk-data/v1/outcome?startDate=" + encodeURIComponent(start)
        + "&endDate=" + encodeURIComponent(end)
        + "&selectionType=" + tipos[t].tipo + "&correctionIndexerId=0&correctionDate=2023-01-01&withAuthorizations=false&withBankMovements=true"
        + "&costCentersId=" + encodeURIComponent(cc.id)
        + (emp ? "&companyId=" + encodeURIComponent(emp) : "");
      api.noteProgress = () => { if (gen === s.gen) this.setProgress(tipos[t].fase); };
      for (let i = 0; i < faixas.length; i++) {
        if (gen !== s.gen) return [];
        if (typeof onStep === "function") onStep(t * faixas.length + i, tipos.length * faixas.length);
        else this.setProgress(tipos[t].fase);
        const parte = await api.outcomeRange(faixas[i].start, faixas[i].end, companyId);
        if (Array.isArray(parte)) bills.push.apply(bills, parte);
      }
    }
    if (gen !== s.gen) return [];
    const todos = this.mesclarTitulos(bills);
    if (faixas.length) {
      const gravarInicio = reaproveita ? (inicio < recente.start ? inicio : recente.start) : inicio;
      const gravarFim = reaproveita ? (fim > recente.end ? fim : recente.end) : fim;
      await this.gravarCacheTitulos(cc.id, gravarInicio, gravarFim, todos);
    }
    if (gen !== s.gen) return [];
    const cacheInteiro = reaproveita && inicio <= recente.start && fim >= recente.end;
    if (!reaproveita || cacheInteiro) return todos;
    return todos.filter((bill) => this.billEntraNoPeriodo(bill, inicio, fim));
  },

  chaveBaixa(pay) {
    if (!pay || typeof pay !== "object") return "";
    if (pay.id != null && pay.id !== "") return "id:" + pay.id;
    if (pay.paymentId != null && pay.paymentId !== "") return "pid:" + pay.paymentId;
    const movs = pay.bankMovements || [];
    const lista = Array.isArray(movs) ? movs : [movs];
    const mov = lista.map((bm) => String(bm && (bm.id || bm.bankMovementId || bm.bankMovementDate) || "")).join(",");
    return ["d", pay.paymentDate || pay.payOffDate || pay.date || "", pay.netAmount, pay.correctedNetAmount, pay.grossAmount, mov].join("|");
  },

  unirBaixas(a, b) {
    const lista = (x) => (Array.isArray(x) ? x : (x ? [x] : []));
    const out = [];
    const vistos = {};
    lista(a).concat(lista(b)).forEach((p) => {
      const k = this.chaveBaixa(p) || ("i:" + out.length);
      if (vistos[k]) return;
      vistos[k] = true;
      out.push(p);
    });
    return out;
  },

  mesclarTitulos(bills) {
    const map = new Map();
    (bills || []).forEach((bill) => {
      if (!bill || bill.billId == null) return;
      const k = String(bill.billId) + "|" + String(bill.installmentId != null ? bill.installmentId : "");
      const prev = map.get(k);
      if (!prev) { map.set(k, bill); return; }
      const pays = this.unirBaixas(prev.payments, bill.payments);
      const base = pays.length >= (Array.isArray(bill.payments) ? bill.payments.length : 0) ? prev : bill;
      map.set(k, Object.assign({}, base, { payments: pays }));
    });
    return [...map.values()];
  },

  numBaixa(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  },

  idTipoBaixa(v) {
    if (v == null || v === "") return "";
    const n = Number(v);
    return Number.isFinite(n) ? String(Math.trunc(n)) : "";
  },

  foldTipoBaixa(s) {
    return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();
  },

  /** Nome da baixa, sem confundir adiantamento com abatimento de adiantamento. */
  nomeEhPagamentoOuAdiantamento(nome) {
    if (!nome) return false;
    if (nome.indexOf("ABATIMENTO") >= 0 || nome.indexOf("CANCEL") >= 0 || nome.indexOf("SUBSTITU") >= 0 || nome.indexOf("ESTORNO") >= 0) return false;
    if (nome.indexOf("POR BENS") >= 0 || nome === "BENS" || nome.indexOf("OUTROS") >= 0) return false;
    if (nome === "PAGAMENTO" || nome.indexOf("PAGAMENTO") === 0) return true;
    if (nome === "ADIANTAMENTO" || nome.indexOf("ADIANTAMENTO") === 0) return true;
    return false;
  },

  /** Verba de marketing: tipo 1 pagamento e tipo 10 adiantamento. */
  baixaContaNaVerba(pay) {
    if (!pay || typeof pay !== "object") return false;
    const id = this.idTipoBaixa(pay.operationTypeId);
    if (id) return id === "1" || id === "10";
    const nome = this.foldTipoBaixa(pay.operationTypeName || pay.operationName || "");
    if (nome) return this.nomeEhPagamentoOuAdiantamento(nome);
    return true;
  },

  dataBaixa(pay, bm) {
    const iso = (v) => String(v || "").slice(0, 10);
    const p = iso(pay && (pay.paymentDate || pay.payOffDate || pay.date));
    if (/^\d{4}-\d{2}-\d{2}$/.test(p)) return p;
    const b = iso(bm && bm.bankMovementDate);
    return /^\d{4}-\d{2}-\d{2}$/.test(b) ? b : "";
  },

  /** Líquido pago ao credor mais o imposto retido dessa baixa. */
  valorLiquidoComRetencao(pay, bill, pays) {
    const abs = (v) => Math.abs(this.numBaixa(v) || 0);
    const liquido = this.numBaixa(pay && pay.netAmount);
    const corrigido = this.numBaixa(pay && pay.correctedNetAmount);
    const base = liquido != null ? Math.abs(liquido) : (corrigido != null ? Math.abs(corrigido) : null);
    const impostoPag = this.numBaixa(pay && pay.taxAmount);
    if (base != null) {
      if (impostoPag != null) return base + Math.abs(impostoPag);
      const lista = pays || [];
      if (lista.some((p) => this.numBaixa(p && p.taxAmount) != null)) return base;
      const impostoTitulo = abs(bill && bill.taxAmount);
      const pesos = lista.map((p) => Math.abs(this.numBaixa(p && p.netAmount) || this.numBaixa(p && p.correctedNetAmount) || 0));
      const soma = pesos.reduce((t, v) => t + v, 0);
      const meu = Math.abs(liquido != null ? liquido : (corrigido || 0));
      const fatia = soma > 0.009 ? impostoTitulo * (meu / soma) : (lista.length === 1 ? impostoTitulo : 0);
      return base + fatia;
    }
    const bruto = this.numBaixa(pay && pay.grossAmount);
    if (bruto != null) {
      return Math.max(0, Math.abs(bruto) - abs(pay.discountAmount) + abs(pay.interestAmount) + abs(pay.fineAmount) + abs(pay.monetaryCorrectionAmount));
    }
    const movs = (pay && pay.bankMovements) || [];
    return movs.reduce((t, bm) => t + abs(bm && bm.bankMovementAmount), 0) + (impostoPag != null ? Math.abs(impostoPag) : 0);
  },

  baixasDoTitulo(bill, pays, app, docId, docNome) {
    const lista = (x) => (Array.isArray(x) ? x : (x ? [x] : []));
    const reais = [];
    lista(pays).forEach((p) => {
      if (!this.baixaContaNaVerba(p)) return;
      const movs = lista(p && p.bankMovements);
      const uteis = (movs.length ? movs : [null]).filter((bm) => {
        if (bm && app.SKIP_OPS[bm.operationName || ""]) return false;
        if (app.isSubstituicao(bill, p, bm, docId, docNome)) return false;
        return true;
      });
      if (!uteis.length) return;
      const data = uteis.map((bm) => this.dataBaixa(p, bm)).filter(Boolean).sort()[0] || "";
      if (!data) return;
      reais.push(p);
    });
    const s = this.state;
    let noPeriodo = 0;
    let total = 0;
    let data = "";
    const fatias = [];
    reais.forEach((p) => {
      const movs = lista(p && p.bankMovements);
      const uteis = (movs.length ? movs : [null]).filter((bm) => {
        if (bm && app.SKIP_OPS[bm.operationName || ""]) return false;
        if (app.isSubstituicao(bill, p, bm, docId, docNome)) return false;
        return true;
      });
      const dia = uteis.map((bm) => this.dataBaixa(p, bm)).filter(Boolean).sort()[0] || "";
      const valor = this.valorLiquidoComRetencao(p, bill, reais);
      if (!(valor > 0.009)) return;
      total += valor;
      if (dia && (!s.startDate || dia >= s.startDate) && (!s.endDate || dia <= s.endDate)) {
        noPeriodo += valor;
        if (dia > data) data = dia;
        fatias.push({ data: dia, valor: valor });
      }
    });
    return { noPeriodo: noPeriodo, total: total, data: data, fatias: fatias };
  },

  /** Parcela que o Sienge já baixou ou cancelou não continua como previsão. */
  parcelaEncerrada(bill, app, saldo, pays, original) {
    if (saldo != null && Math.abs(Number(saldo) || 0) <= 0.009) return true;
    if (saldo == null && bill && bill.correctedBalanceAmount != null && bill.correctedBalanceAmount !== "") {
      const corr = Number(bill.correctedBalanceAmount);
      if (Number.isFinite(corr) && Math.abs(corr) <= 0.009) return true;
    }
    const sit = app.fold([
      bill && bill.situation,
      bill && bill.status,
      bill && bill.billStatus,
      bill && bill.installmentStatus,
      bill && bill.paymentStatus,
      bill && bill.consistencyStatus,
      bill && bill.installmentSituation
    ].filter(function(v) { return v != null && v !== ""; }).join(" "));
    if (sit === "PG" || sit === "CA" || /\b(PG|PAGO|PAGA|LIQUIDADO|QUITADO|CANCEL)\b/.test(sit)) return true;
    const lista = Array.isArray(pays) ? pays : (pays ? [pays] : []);
    if (original > 0.009 && lista.length) {
      const soma = lista.reduce((t, p) => {
        if (!p || typeof p !== "object") return t;
        const n = this.numBaixa(p.netAmount);
        const c = this.numBaixa(p.correctedNetAmount);
        const g = this.numBaixa(p.grossAmount);
        const v = n != null ? Math.abs(n) : (c != null ? Math.abs(c) : (g != null ? Math.abs(g) : 0));
        return t + v;
      }, 0);
      if (soma + 0.009 >= original) return true;
    }
    return false;
  },

  montarGastos(bills, ccIds) {
    const app = window.ComprasControleApp || window.ComprasPrevisoesApp;
    const ccSet = new Set((ccIds || []).map(String));
    const lista = (x) => (Array.isArray(x) ? x : (x ? [x] : []));
    const cats = {};
    const rows = [];
    const vistos = {};
    (bills || []).forEach((bill) => {
      if (!bill || bill.billId == null) return;
      const docId = app.docCode(bill.documentIdentificationId);
      const docNome = bill.documentIdentificationName || "";
      const minhas = lista(bill.paymentsCategories).filter((c) => c && ccSet.has(String(c.costCenterId)));
      if (!minhas.length) return;
      const pays = lista(bill.payments);
      const movsDe = (p) => {
        const bms = lista(p && p.bankMovements);
        return bms.length ? bms : [null];
      };
      const teveSubst = pays.some((p) => movsDe(p).some((bm) => app.isSubstituicao(bill, p, bm, docId, docNome)));
      const previsao = app.ehPrevisao(docId, docNome, bill);
      let dataPg = "";
      const original = Number(bill.originalAmount) || 0;
      const saldo = app.billBalance(bill);
      const encerrada = this.parcelaEncerrada(bill, app, saldo, pays, original);
      const baixas = this.baixasDoTitulo(bill, pays, app, docId, docNome);
      const realizado = baixas.noPeriodo;
      dataPg = baixas.data || dataPg;
      const aberto = encerrada ? 0 : (saldo != null ? Math.max(0, saldo) : Math.max(0, original - baixas.total));
      const titulo = String(bill.billId);
      const parcela = bill.installmentId != null ? String(bill.installmentId) : "";
      const venc = String(bill.dueDate || "").slice(0, 10);
      const hoje = this.hoje();
      const retro = !!(venc && hoje && venc < hoje);
      const tituloInfo = {
        companyId: bill.companyId != null ? String(bill.companyId) : "",
        docId, docNum: String(bill.documentNumber || ""),
        emissao: String(bill.issueDate || "").slice(0, 10),
        tOriginal: original, tRealizado: realizado, tAberto: aberto, dataPg
      };
      minhas.forEach((cat) => {
        const catId = String(cat.financialCategoryId != null ? cat.financialCategoryId : (cat.financialCategoryName || "?"));
        const catNome = cat.financialCategoryName || "Sem plano financeiro";
        const rate = cat.financialCategoryRate != null ? Number(cat.financialCategoryRate) / 100 : 1;
        const fat = Number.isFinite(rate) ? rate : 1;
        const ccId = String(cat.costCenterId);
        const push = (status, valor, data, prorrogado, seq) => {
          if (!(valor > 0.009)) return;
          const key = [titulo, parcela, ccId, catId, status, data, seq || 0].join("|");
          if (vistos[key]) return;
          vistos[key] = true;
          rows.push({
            titulo, parcela, ccId, catId, catNome, status, data, vencimento: venc, valor,
            prorrogado: !!prorrogado,
            ccNome: cat.costCenterName || "",
            credor: String(bill.creditorName || "").trim(),
            documento: [docId, bill.documentNumber].filter(Boolean).join(" "),
            ...tituloInfo
          });
          if (!cats[catId]) cats[catId] = { id: catId, nome: catNome, total: 0 };
          cats[catId].total += valor;
        };
        if (previsao) {
          baixas.fatias.forEach((b, i) => push("realizado", b.valor * fat, b.data, false, i));
          if (aberto > 0.009) push(retro ? "previsao_vencida" : "previsao", aberto * fat, venc, false);
        } else {
          baixas.fatias.forEach((b, i) => push("realizado", b.valor * fat, b.data, false, i));
          if (!teveSubst && aberto > 0.009) push("comprometido", aberto * fat, venc, false);
        }
      });
    });
    rows.sort((a, b) => String(b.data || "").localeCompare(String(a.data || "")));
    rows.forEach((r, i) => { r.idx = i; });
    this.state.rows = rows;
    this.state.categorias = cats;
  },

  /* PPC e PCT que já viraram nota saem da verba inteira. O realizado deles é a nota. */
  chavePedido(row, app) {
    const code = app.docCode(row && row.docId);
    if (code === "PCT") return row && row.titulo ? "PCT:" + row.titulo : "";
    if (code !== "PPC") return "";
    const key = typeof app.pedidoKey === "function" ? app.pedidoKey(row && row.docNum) : "";
    return key ? "PPC:" + key : "";
  },

  async tirarPpcQueVirouNota(gen) {
    const app = window.ComprasPrevisoesApp || window.ComprasControleApp;
    const s = this.state;
    if (!app || typeof app.docCode !== "function" || typeof window.siengeFetchWithRetry !== "function") return;
    const grupos = {};
    (s.rows || []).forEach((row) => {
      const chave = this.chavePedido(row, app);
      if (!chave) return;
      const g = grupos[chave] || (grupos[chave] = { realizado: false, ppc: "", pct: "" });
      if (row.status === "realizado") g.realizado = true;
      if (chave.indexOf("PPC:") === 0) g.ppc = chave.slice(4);
      if (chave.indexOf("PCT:") === 0) g.pct = chave.slice(4);
    });
    const chaves = Object.keys(grupos);
    if (!chaves.length) {
      this._ppcCobertos = {};
      return;
    }
    const cobertos = {};
    chaves.forEach((chave) => { if (grupos[chave].realizado) cobertos[chave] = 1; });
    const ppcAbertos = chaves.filter((chave) => grupos[chave].ppc && !cobertos[chave]);
    const pctAbertos = chaves.filter((chave) => grupos[chave].pct && !cobertos[chave]);
    const lote = 4;
    const conferir = ppcAbertos.concat(pctAbertos);
    for (let i = 0; i < conferir.length; i += lote) {
      if (gen !== s.gen) return;
      const fatia = conferir.slice(i, i + lote);
      const feito = Math.min(conferir.length, i + fatia.length);
      this.setProgress("Conferindo pedidos que já viraram nota…", 0.88 + 0.05 * (feito / conferir.length));
      const achadas = await Promise.all(fatia.map((chave) => grupos[chave].ppc
        ? this.notasDoPedido(grupos[chave].ppc)
        : this.notasDoPct(grupos[chave].pct)));
      fatia.forEach((chave, idx) => { if ((achadas[idx] || []).length) cobertos[chave] = 1; });
    }
    if (gen !== s.gen) return;
    this._ppcCobertos = cobertos;
    if (!Object.keys(cobertos).length) return;
    const rows = (s.rows || []).filter((row) => !cobertos[this.chavePedido(row, app)]);
    rows.forEach((row, i) => { row.idx = i; });
    const cats = {};
    rows.forEach((row) => {
      if (!cats[row.catId]) cats[row.catId] = { id: row.catId, nome: row.catNome, total: 0 };
      cats[row.catId].total += row.valor;
    });
    s.rows = rows;
    s.categorias = cats;
  },

  async notasDoPedido(pedido) {
    const app = window.ComprasPrevisoesApp;
    const cache = app && app.state && app.state.notasByPedido && app.state.notasByPedido[pedido];
    if (cache && cache.done && !cache.error && Array.isArray(cache.notas) && cache.notas.length) {
      return cache.notas.map((n) => ({
        number: String(n.number || "").trim(),
        billId: n.billId != null && n.billId !== "" ? String(n.billId) : ""
      })).filter((n) => n.number || n.billId);
    }
    const data = await window.siengeFetchWithRetry(
      "/purchase-invoices/deliveries-attended?purchaseOrderId=" + encodeURIComponent(pedido) + "&limit=200",
      1
    ).catch(() => null);
    const deliveries = (data && data.results) || (Array.isArray(data) ? data : []);
    const daEntrega = app && typeof app.notasFromDeliveries === "function"
      ? app.notasFromDeliveries(data, pedido).map((n) => ({ number: String(n.number || "").trim(), billId: "" }))
      : [];
    const seqs = [];
    deliveries.forEach((row) => {
      const seq = row && row.sequentialNumber;
      if (seq == null || seq === "") return;
      const key = String(seq);
      if (seqs.indexOf(key) < 0) seqs.push(key);
    });
    const notas = daEntrega.slice();
    const lidas = await Promise.all(seqs.map(async (seq) => {
      const inv = await window.siengeFetchWithRetry("/purchase-invoices/" + encodeURIComponent(seq), 1).catch(() => null);
      const number = String(inv && inv.number || "").trim();
      const billId = inv && inv.billId != null && inv.billId !== "" ? String(inv.billId) : "";
      return number || billId ? { number, billId } : null;
    }));
    lidas.forEach((n) => { if (n) notas.push(n); });
    const seen = {};
    return notas.filter((n) => {
      if (!n) return false;
      const key = n.billId + "|" + n.number;
      if (seen[key]) return false;
      seen[key] = 1;
      return true;
    });
  },

  async notasDoPct(titulo) {
    const app = window.ComprasPrevisoesApp || window.ComprasControleApp;
    const bill = await window.siengeFetchWithRetry("/bills/" + encodeURIComponent(titulo), 1).catch(() => null);
    const contract = String(bill && bill.contractNumber || "").trim();
    const companyId = bill && (bill.companyId || bill.debtorId);
    const creditorId = bill && bill.creditorId;
    if (!contract || !companyId || !creditorId || !app || typeof app.titulosDoContrato !== "function") return [];
    const med = await window.siengeFetchWithRetry(
      "/supply-contracts/measurements/all?documentId=CT&contractNumber=" + encodeURIComponent(contract) + "&companyId=" + encodeURIComponent(companyId) + "&limit=200",
      1
    ).catch(() => null);
    const measurements = (med && med.results) || [];
    const dates = measurements.map((m) => String(m && m.measurementDate || "").slice(0, 10)).filter(Boolean).sort();
    const start = dates[0] || String(bill.issueDate || "").slice(0, 10);
    if (!start) return [];
    const fim = new Date();
    const end = fim.getFullYear() + "-" + String(fim.getMonth() + 1).padStart(2, "0") + "-" + String(fim.getDate()).padStart(2, "0");
    const linked = await app.titulosDoContrato(creditorId, contract, start, end, titulo).catch(() => []);
    return (linked || []).filter((item) => app.isNotaDoc(item.documentIdentificationId, item.documentIdentificationName || item.documentNumber, item)).map((item) => ({
      number: String(item.documentNumber || "").trim(),
      billId: item.id != null ? String(item.id) : ""
    }));
  },

  mesesEntre(inicio, fim) {
    const out = [];
    const a = String(inicio || "").slice(0, 7);
    const b = String(fim || "").slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(a) || !/^\d{4}-\d{2}$/.test(b) || a > b) return out;
    let y = Number(a.slice(0, 4));
    let m = Number(a.slice(5, 7));
    const yF = Number(b.slice(0, 4));
    const mF = Number(b.slice(5, 7));
    for (let g = 0; g < 240; g++) {
      out.push(y + "-" + String(m).padStart(2, "0"));
      if (y === yF && m === mF) break;
      m += 1;
      if (m > 12) { m = 1; y += 1; }
    }
    return out;
  },

  fimDoMes(ym) {
    const y = Number(String(ym).slice(0, 4));
    const m = Number(String(ym).slice(5, 7));
    if (!y || !m) return "";
    const d = new Date(y, m, 0);
    return y + "-" + String(m).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  },

  /** Meses YYYY-MM seguidos viram um único intervalo de datas. */
  juntarMeses(lista) {
    const out = [];
    lista.slice().sort().forEach((ym) => {
      const ini = ym + "-01";
      const fim = this.fimDoMes(ym);
      const ult = out[out.length - 1];
      if (ult && this.deslocarDia(ult.end, 1) === ini) ult.end = fim;
      else out.push({ start: ini, end: fim });
    });
    return out;
  },

  async lerCacheVendas(ccId) {
    const id = String(ccId || "");
    if (this._cacheVendas[id]) return this._cacheVendas[id];
    const vazio = { meses: {} };
    if (!id || !window.DadosFinanceiro) return vazio;
    try {
      // marketing_budget_vendas no Supabase: uma linha por CC e mês (o doc índice "<cc>" com meses[] acabou).
      const lido = await window.DadosFinanceiro.lerCacheVendasMarketing(id);
      const meses = (lido && lido.meses) || {};
      Object.keys(meses).forEach((ym) => { vazio.meses[ym] = meses[ym]; });
      this._cacheVendas[id] = vazio;
      return vazio;
    } catch (e) {
      console.warn("[Budget] cache de vendas", e);
      return vazio;
    }
  },

  async gravarCacheVendas(ccId, porMes) {
    const id = String(ccId || "");
    const chaves = Object.keys(porMes || {}).filter((ym) => /^\d{4}-\d{2}$/.test(ym));
    if (!id || !chaves.length) return;
    const mem = this._cacheVendas[id] || { meses: {} };
    chaves.forEach((ym) => { mem.meses[ym] = porMes[ym]; });
    this._cacheVendas[id] = mem;
    if (!window.DadosFinanceiro) return;
    try {
      const fatia = {};
      chaves.forEach((ym) => { fatia[ym] = porMes[ym]; });
      await window.DadosFinanceiro.gravarCacheVendasMarketing(id, fatia, Date.now());
    } catch (e) {
      console.warn("[Budget] não gravei as vendas", e);
    }
  },

  async buscarVendasFaixa(cc, gen, inicio, fim) {
    const s = this.state;
    const todas = async (base) => {
      let out = [];
      let offset = 0;
      for (let guard = 0; guard < 50; guard++) {
        if (gen !== s.gen) return out;
        const res = await siengeFetchWithRetry(`${base}&limit=200&offset=${offset}`).catch(() => ({ results: [] }));
        const rs = (res && res.results) || [];
        out = out.concat(rs);
        if (rs.length < 200) break;
        offset += 200;
      }
      return out;
    };
    const q = `enterpriseId=${encodeURIComponent(cc.id)}`;
    const [emitidos, cancelados, quitados, distratos] = await Promise.all([
      todas(`/sales-contracts?${q}&situation=2&initialIssueDate=${inicio}&finalIssueDate=${fim}`),
      todas(`/sales-contracts?${q}&situation=3&initialIssueDate=${inicio}&finalIssueDate=${fim}`),
      todas(`/sales-contracts?${q}&situation=4&initialIssueDate=${inicio}&finalIssueDate=${fim}`),
      todas(`/sales-contracts?${q}&situation=3&initialCancelDate=${inicio}&finalCancelDate=${fim}`)
    ]);
    if (gen !== s.gen) return { vendas: [], distratos: [] };
    const doEmp = (c) => !c.enterpriseId || String(c.enterpriseId) === String(cc.id);
    const vistos = new Set();
    const vendas = [];
    emitidos.concat(cancelados, quitados).forEach((c) => {
      const id = String(c && c.id != null ? c.id : "");
      if (!id || vistos.has(id) || !doEmp(c)) return;
      vistos.add(id);
      vendas.push(this.slimVenda(c));
    });
    const dVistos = new Set();
    return {
      vendas: vendas,
      distratos: distratos.filter((c) => {
        const id = String(c && c.id != null ? c.id : "");
        if (!id || dVistos.has(id) || !doEmp(c)) return false;
        dVistos.add(id);
        return true;
      }).map((c) => this.slimVenda(c))
    };
  },

  async buscarVendas(cc, gen) {
    const s = this.state;
    const inicio = s.startDate;
    const fim = s.endDate;
    const corte = this.hoje().slice(0, 7) + "-01";
    const temFechado = inicio < corte;
    const fimFechado = temFechado ? (fim < corte ? fim : this.deslocarDia(corte, -1)) : "";
    const cache = temFechado ? await this.lerCacheVendas(cc.id) : { meses: {} };
    if (gen !== s.gen) return;
    const mesesFechados = fimFechado ? this.mesesEntre(inicio, fimFechado) : [];
    const faltam = mesesFechados.filter((ym) => !cache.meses[ym]);
    const vivoInicio = fim >= corte ? (inicio > corte ? inicio : corte) : "";
    const faixas = this.juntarMeses(faltam);
    if (vivoInicio) faixas.push({ start: vivoInicio, end: fim });
    let vendas = [];
    let distratos = [];
    mesesFechados.forEach((ym) => {
      const item = cache.meses[ym];
      if (!item) return;
      vendas = vendas.concat((item.vendas || []).map((v) => Object.assign({}, v)));
      distratos = distratos.concat((item.distratos || []).map((v) => Object.assign({}, v)));
    });
    const novos = {};
    if (mesesFechados.length && !faltam.length) {
      this.setProgress("Usando as vendas e os distratos já gravados dos meses anteriores…", 0.94);
    }
    for (let i = 0; i < faixas.length; i++) {
      if (gen !== s.gen) return;
      const faixa = faixas[i];
      const fechada = faixa.end < corte;
      this.setProgress(fechada
        ? "Buscando as vendas e os distratos dos meses anteriores…"
        : "Buscando as vendas e os distratos do mês atual em diante…", 0.94);
      const ped = await this.buscarVendasFaixa(cc, gen, faixa.start, faixa.end);
      if (gen !== s.gen) return;
      vendas = vendas.concat(ped.vendas);
      distratos = distratos.concat(ped.distratos);
      if (!fechada) continue;
      this.mesesEntre(faixa.start, faixa.end).forEach((ym) => {
        novos[ym] = { vendas: [], distratos: [] };
      });
      ped.vendas.forEach((v) => {
        const ym = String(v.data || "").slice(0, 7);
        if (novos[ym]) novos[ym].vendas.push(v);
      });
      ped.distratos.forEach((v) => {
        const ym = String(v.dataCancel || v.data || "").slice(0, 7);
        if (novos[ym]) novos[ym].distratos.push(v);
      });
    }
    if (gen !== s.gen) return;
    if (Object.keys(novos).length) await this.gravarCacheVendas(cc.id, novos);
    if (gen !== s.gen) return;
    const unir = (lista) => {
      const map = new Map();
      lista.forEach((v) => { if (v && v.id) map.set(String(v.id), v); });
      return [...map.values()];
    };
    const dLista = unir(distratos);
    const porDistrato = {};
    dLista.forEach((d) => { porDistrato[d.id] = d; });
    const vLista = unir(vendas);
    vLista.forEach((v) => {
      const d = porDistrato[v.id];
      if (!d) return;
      v.situacao = "Cancelado";
      if (!v.dataCancel) v.dataCancel = d.dataCancel || d.data || "";
    });
    s.distratos = dLista;
    s.vendas = vLista.sort((a, b) => String(b.data).localeCompare(String(a.data)));
  },

  slimVenda(c) {
    const units = (c.salesContractUnits || c.units || []);
    const cust = (c.salesContractCustomers || []).find((x) => x.main) || (c.salesContractCustomers || [])[0] || {};
    const sit = String(c.situation == null ? "" : c.situation);
    return {
      id: String(c.id),
      numero: c.number || c.contractNumber || String(c.id),
      data: String(c.issueDate || c.contractDate || "").slice(0, 10),
      dataCancel: String(c.cancellationDate || "").slice(0, 10),
      unidades: units.length || 1,
      unidadeNomes: units.map((u) => u.name).filter(Boolean).join(", "),
      unidadeIds: units.map((u) => String(u.id != null ? u.id : "")).filter(Boolean),
      billId: c.receivableBillId != null ? String(c.receivableBillId) : "",
      clienteId: cust.id != null ? String(cust.id) : "",
      cliente: cust.name || "",
      valor: Number(c.totalSellingValue || c.value || 0) || 0,
      situacao: sit === "3" || /cancel/i.test(sit) ? "Cancelado" : (sit === "4" ? "Quitado" : "Emitido")
    };
  },

  /* ---------- situação de pagamento (extrato do Contas a Receber) ---------- */
  hoje() {
    return window.EstoqueComercialApp && EstoqueComercialApp.todayStr ? EstoqueComercialApp.todayStr() : this.iso(new Date());
  },

  async carregarAdimplencia(cc, gen) {
    const s = this.state;
    const est = window.EstoqueComercialApp;
    if (!est || typeof est.fetchExtratoCc !== "function") {
      s.adimpl.status = "erro";
      return;
    }
    s.adimpl = { status: "carregando", porVenda: {} };
    this.repintarVendas();
    const bills = est.agruparExtratoCc(await est.fetchExtratoCc(cc.id));
    if (gen !== s.gen) return;
    const porId = {};
    const porCliUnid = {};
    bills.forEach((b) => {
      porId[b.id] = b;
      const cli = String((b.cliente && b.cliente.id) || "");
      b.units.forEach((u) => {
        porCliUnid[cli + "|" + u.id] = b;
        if (u.name) porCliUnid[cli + "|n:" + String(u.name).trim().toUpperCase()] = b;
      });
    });
    const hoje = this.hoje();
    const porVenda = {};
    s.vendas.concat(s.distratos).forEach((v) => {
      if (porVenda[v.id]) return;
      if (v.situacao === "Cancelado") { porVenda[v.id] = { status: "cancelado" }; return; }
      let b = v.billId ? porId[v.billId] : null;
      if (!b) b = v.unidadeIds.map((u) => porCliUnid[v.clienteId + "|" + u]).find(Boolean) || null;
      if (!b && v.unidadeNomes) b = v.unidadeNomes.split(",").map((n) => porCliUnid[v.clienteId + "|n:" + n.trim().toUpperCase()]).find(Boolean) || null;
      if (!b) { porVenda[v.id] = { status: "sem-titulo" }; return; }
      porVenda[v.id] = this.analisarTitulo(b, hoje);
    });
    const contratos = bills
      .filter((b) => !b.revoked && b.nParcelas > 0 && (b.aberto > 0.009 || b.recebido > 0.009))
      .map((b) => ({
        id: "t" + b.id,
        numero: "Título " + b.id,
        data: "",
        unidadeNomes: b.units.map((u) => u.name).filter(Boolean).join(", "),
        cliente: (b.cliente && b.cliente.name) || "",
        valor: b.aberto + b.recebido,
        pag: this.analisarTitulo(b, hoje)
      }));
    s.adimpl = { status: "ok", porVenda, contratos };
  },

  /** Parcela de entrada pelo tipo de condição do Sienge (E1, E2…, entrada, sinal, ato). */
  ehEntrada(p) {
    const fold = (x) => String(x == null ? "" : (typeof x === "object" ? (x.id || x.code || x.description || x.name || "") : x))
      .toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
    const key = fold(typeof window.installmentConditionKey === "function" ? window.installmentConditionKey(p) : "");
    if (/^(E\d*|SI|AT)$/.test(key)) return true;
    const txt = [p.conditionType, p.conditionTypeName, p.paymentConditionType, p.paymentConditionTypeName, p.paymentTerm, p.installmentType].map(fold).join(" ");
    return /\bENTRADA\b|\bSINAL\b|\bATO\b|\bE\d+\b/.test(txt);
  },

  /** Situação do título a receber: atraso, quanto já foi pago e se a entrada está paga. */
  analisarTitulo(b, hoje) {
    const pago = Number(b.recebido) || 0;
    const aberto = Number(b.aberto) || 0;
    const total = pago + aberto;
    const entrada = { tem: false, aberta: 0, vencida: 0, desde: "" };
    Object.values(b.parcelas || {}).forEach((p) => {
      if (!p || !this.ehEntrada(p)) return;
      entrada.tem = true;
      const saldo = Number(p.currentBalance) || 0;
      if (!(saldo > 0.009)) return;
      const due = String(p.dueDate || "").slice(0, 10);
      entrada.aberta += saldo;
      if (due && due < hoje) {
        entrada.vencida += saldo;
        if (!entrada.desde || due < entrada.desde) entrada.desde = due;
      }
    });
    const base = { recebido: pago, aberto, pctPago: total > 0.009 ? (pago / total) * 100 : 0, entrada };
    const atrasada = (b.abertas || []).find((p) => p.overdue);
    if (atrasada) {
      const dias = Math.max(1, Math.round((new Date(hoje + "T12:00:00") - new Date(atrasada.due + "T12:00:00")) / 86400000));
      return { ...base, status: "inadimplente", desde: atrasada.due, dias, vencido: b.vencido };
    }
    return { ...base, status: aberto > 0.009 ? "adimplente" : "quitado" };
  },

  atrasoHtml(v) {
    const a = this.state.adimpl;
    if (v.situacao === "Cancelado") return `<span class="mkb-muted">—</span>`;
    if (a.status === "carregando" || a.status === "") return `<span class="mkb-muted">Consultando…</span>`;
    if (a.status === "erro") return `<span class="mkb-muted" title="Não consegui ler o Contas a Receber">—</span>`;
    const p = v.pagDireto || a.porVenda[v.id] || {};
    if (p.status === "inadimplente") {
      return `<span class="mkb-atraso" title="Inadimplente · ${this.money(p.vencido)} vencido">${this.dataBr(p.desde)} <small>(${p.dias} dia${p.dias === 1 ? "" : "s"})</small></span>`;
    }
    if (p.status === "adimplente") return `<span class="mkb-st mkb-st-realizado" title="Adimplente">Em dia</span>`;
    if (p.status === "quitado") return `<span class="mkb-st mkb-st-previsao" title="Todas as parcelas pagas">Quitado</span>`;
    return `<span class="mkb-muted" title="Não achei o título a receber deste contrato">Sem título</span>`;
  },

  repintarVendas() {
    const body = document.getElementById("mkb-ctr-vendas-body");
    if (!body) return;
    body.innerHTML = this.vendasLinhas();
  },

  /* ---------- perfil dos clientes (sexo e idade) ---------- */
  perfilCache() {
    try { return JSON.parse(localStorage.getItem(this.PERFIL_LOCAL) || "{}") || {}; } catch (e) { return {}; }
  },

  perfilDe(c) {
    if (!c || typeof c !== "object") return null;
    const doc = String(c.cnpj || "").replace(/\D/g, "");
    const pj = /jur/i.test(String(c.personType || "")) || doc.length === 14;
    const sx = String(c.sex || c.gender || "").trim().toUpperCase();
    const sexo = pj ? "PJ" : (sx === "F" || sx.startsWith("FEM") ? "F" : (sx === "M" || sx.startsWith("MASC") ? "M" : "?"));
    const nasc = /^\d{4}-\d{2}-\d{2}/.test(String(c.birthDate || "")) ? String(c.birthDate).slice(0, 10) : "";
    return { sexo, nasc: pj ? "" : nasc };
  },

  async lerPerfilCliente(id) {
    let p = null;
    if (window.DadosCobranca) {
      try {
        // sienge_customers está no Supabase (área cobrança).
        const c = await window.DadosCobranca.tabela("sienge_customers").obter(String(id));
        if (c) p = this.perfilDe(c);
      } catch (e) {}
    }
    if ((!p || p.sexo === "?" || (p.sexo !== "PJ" && !p.nasc)) && typeof window.siengeFetchWithRetry === "function") {
      try {
        const q = this.perfilDe(await window.siengeFetchWithRetry(`/customers/${encodeURIComponent(id)}`));
        if (q) p = { sexo: q.sexo !== "?" ? q.sexo : ((p && p.sexo) || "?"), nasc: q.nasc || (p && p.nasc) || "" };
      } catch (e) {}
    }
    return p;
  },

  async carregarPerfis(gen) {
    const s = this.state;
    const ids = [...new Set(s.vendas.concat(s.distratos).map((v) => v.clienteId).filter(Boolean))];
    const cache = this.perfilCache();
    const limite = Date.now() - 30 * 86400000;
    const map = {};
    const faltam = [];
    ids.forEach((id) => {
      const c = cache[id];
      if (c && c.at > limite) map[id] = c;
      else faltam.push(id);
    });
    s.perfis = { status: faltam.length ? "carregando" : "ok", map, feitos: ids.length - faltam.length, total: ids.length };
    if (s.aba === "perfil") this.render();
    let i = 0;
    let ultimaPintura = Date.now();
    const worker = async () => {
      while (i < faltam.length) {
        if (gen !== s.gen) return;
        const id = faltam[i++];
        const p = await this.lerPerfilCliente(id);
        if (p) {
          map[id] = { ...p, at: Date.now() };
          cache[id] = map[id];
        }
        s.perfis.feitos += 1;
        const el = document.getElementById("mkb-perfil-prog");
        if (el) el.textContent = `Lendo o cadastro dos clientes · ${s.perfis.feitos} de ${s.perfis.total}`;
        if (s.aba === "perfil" && Date.now() - ultimaPintura > 4000) {
          ultimaPintura = Date.now();
          this.render();
        }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    if (gen !== s.gen) return;
    try { localStorage.setItem(this.PERFIL_LOCAL, JSON.stringify(cache)); } catch (e) {}
    s.perfis.status = "ok";
  },

  idade(nasc, data) {
    if (!nasc) return null;
    const ref = data || this.hoje();
    let a = Number(ref.slice(0, 4)) - Number(nasc.slice(0, 4));
    if (ref.slice(5, 10) < nasc.slice(5, 10)) a -= 1;
    return a >= 14 && a <= 110 ? a : null;
  },

  faixa(idade) {
    if (idade == null) return "Sem dados";
    if (idade <= 25) return "Até 25";
    if (idade <= 35) return "26 a 35";
    if (idade <= 45) return "36 a 45";
    if (idade <= 55) return "46 a 55";
    if (idade <= 65) return "56 a 65";
    return "Acima de 65";
  },

  /** Cada contrato com sexo, faixa etária, situação de pagamento e (se cancelado) tempo até o cancelamento. */
  linhasPerfil() {
    const s = this.state;
    const vistos = new Set();
    return s.vendas.concat(s.distratos).filter((v) => !vistos.has(v.id) && vistos.add(v.id)).map((v) => {
      const p = s.perfis.map[v.clienteId] || null;
      const sexo = p ? p.sexo : "?";
      const idade = p && sexo !== "PJ" ? this.idade(p.nasc, v.data) : null;
      const pag = s.adimpl.porVenda[v.id] || {};
      const cancelado = v.situacao === "Cancelado";
      let meses = null;
      if (cancelado && v.data && v.dataCancel) {
        meses = Math.max(0, Math.round((new Date(v.dataCancel + "T12:00:00") - new Date(v.data + "T12:00:00")) / (30.44 * 86400000)));
      }
      return {
        v, sexo, idade, cancelado, meses,
        faixa: sexo === "PJ" ? "Pessoa jurídica" : this.faixa(idade),
        pag: pag.status || "",
        vencido: pag.vencido || 0
      };
    });
  },

  /* ---------- números ---------- */
  resumo() {
    const s = this.state;
    const rows = s.rows.filter((r) => this.gastoEntraNoBudget(r));
    const soma = (st) => rows.filter((r) => r.status === st).reduce((t, r) => t + r.valor, 0);
    const verba = (Number(s.obra && s.obra.vgv) || 0) * ((Number(s.pct) || 0) / 100);
    const realizado = soma("realizado");
    const previsto = soma("previsao") + soma("previsao_vencida");
    const comprometido = soma("comprometido") + previsto;
    const brutas = s.vendas.reduce((t, v) => t + v.unidades, 0);
    const distr = s.distratos.reduce((t, v) => t + v.unidades, 0);
    const liquidas = Math.max(0, brutas - distr);
    const inicioCusto = this.primeiraVendaMes();
    const somaCusto = (st) => rows.filter((r) => r.status === st && this.gastoEntraNoCusto(r, inicioCusto)).reduce((t, r) => t + r.valor, 0);
    const realizadoCusto = somaCusto("realizado");
    const previstoCusto = somaCusto("previsao") + somaCusto("previsao_vencida");
    const comprometidoCusto = somaCusto("comprometido") + previstoCusto;
    return {
      rows, verba, realizado, comprometido, previsto,
      saldo: verba - realizado - comprometido,
      consumo: verba > 0 ? ((realizado + comprometido) / verba) * 100 : 0,
      brutas, distr, liquidas, inicioCusto,
      vgvVendido: s.vendas.filter((v) => v.situacao !== "Cancelado").reduce((t, v) => t + v.valor, 0),
      cac: liquidas > 0 ? realizadoCusto / liquidas : null,
      cacTotal: liquidas > 0 ? (realizadoCusto + comprometidoCusto) / liquidas : null
    };
  },

  /** Mês da primeira venda no recorte. O custo por unidade começa nele. */
  primeiraVendaMes() {
    let min = "";
    (this.state.vendas || []).forEach((v) => {
      const m = String(v.data || "").slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(m) && (!min || m < min)) min = m;
    });
    return min;
  },

  /** Gasto anterior à primeira venda fica fora do custo por unidade, mesmo com o filtro mais longo. */
  gastoEntraNoCusto(row, inicio) {
    if (!inicio) return false;
    const m = String(this.dataGasto(row) || "").slice(0, 7);
    return /^\d{4}-\d{2}$/.test(m) && m >= inicio;
  },

  /** Custo acumulado por unidade. Meses anteriores à primeira venda não entram no numerador. */
  serieCustoUnidade(meses, real, vend, dist) {
    const inicio = this.primeiraVendaMes();
    let accR = 0;
    let accU = 0;
    return meses.map((m, i) => {
      if (inicio && m >= inicio) accR += Number(real[i]) || 0;
      accU += (Number(vend[i]) || 0) - (Number(dist[i]) || 0);
      return accU > 0 ? accR / accU : null;
    });
  },

  meses() {
    const s = this.state;
    const out = [];
    let d = new Date(s.startDate.slice(0, 7) + "-01T12:00:00");
    const fim = s.endDate.slice(0, 7);
    for (let i = 0; i < 60; i++) {
      const k = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
      out.push(k);
      if (k >= fim) break;
      d.setMonth(d.getMonth() + 1);
    }
    return out;
  },

  setFiltroGasto(id) {
    this.state.filtroGasto = this.state.filtroGasto === id && id !== "todos" ? "todos" : id;
    this.pintarGastos();
  },

  GASTO_CREDOR: "mkb-credores",
  GASTO_PLANO: "mkb-planos",

  ordenarGasto(col) {
    const s = this.state;
    if (s.sortGasto === col) s.sortGastoDir = s.sortGastoDir === "asc" ? "desc" : "asc";
    else {
      s.sortGasto = col;
      s.sortGastoDir = col === "valor" ? "desc" : "asc";
    }
    this.pintarGastos();
  },

  valorOrdenacaoGasto(x, col) {
    const nomes = { realizado: "Realizado", comprometido: "Comprometido", previsao: "Previsão", previsao_vencida: "Previsão vencida" };
    if (col === "data") return this.dataGasto(x);
    if (col === "situacao") return nomes[x.status] || x.status || "";
    if (col === "titulo") return String(x.titulo || "") + "/" + String(x.parcela || "").padStart(6, "0");
    if (col === "credor") return x.credor || "";
    if (col === "documento") return x.documento || "";
    if (col === "plano") return x.catNome || "";
    if (col === "valor") return Number(x.valor) || 0;
    return "";
  },

  pintarGastos() {
    const box = document.getElementById("mkb-gastos");
    if (!box) return;
    box.innerHTML = this.gastosHtml(this.resumo());
    this.bindGastoFiltros();
    if (window.lucide) lucide.createIcons();
  },

  pintarGastosCorpo() {
    const body = document.getElementById("mkb-gastos-body");
    const kpis = document.getElementById("mkb-gkpis");
    if (!body || !kpis) { this.pintarGastos(); return; }
    const r = this.resumo();
    const view = this.gastosView(r);
    body.innerHTML = this.gastosLinhas(view.lista);
    kpis.innerHTML = this.gastosKpisHtml(r);
  },

  /** Títulos já restritos ao credor e ao plano financeiro escolhidos. */
  gastosRecorte(r) {
    const s = this.state;
    const credSel = new Set((s.credoresSel || []).map(String));
    const planSel = new Set((s.planosSel || []).map(String));
    let rows = (r && r.rows) || [];
    if (credSel.size) rows = rows.filter((x) => credSel.has(String(x.credor || "").trim()));
    if (planSel.size) rows = rows.filter((x) => planSel.has(String(x.catId)));
    return rows;
  },

  gastosKpisHtml(r) {
    const nomes = { todos: "Todos", realizado: "Realizado", comprometido: "Comprometido", previsao: "Previsão" };
    const cores = { todos: "#105436", realizado: "#105436", comprometido: "#f37021", previsao: "#64748b" };
    const acc = {
      todos: { n: 0, v: 0 },
      realizado: { n: 0, v: 0 },
      comprometido: { n: 0, v: 0 },
      previsao: { n: 0, v: 0 }
    };
    this.gastosRecorte(r).forEach((x) => {
      const v = Number(x.valor) || 0;
      acc.todos.n += 1;
      acc.todos.v += v;
      if (acc[x.status]) {
        acc[x.status].n += 1;
        acc[x.status].v += v;
      }
      if (x.status === "previsao_vencida") {
        acc.previsao.n += 1;
        acc.previsao.v += v;
      }
    });
    return ["todos", "realizado", "comprometido", "previsao"].map((id) => {
      const on = this.state.filtroGasto === id;
      return `<button type="button" class="mkb-gkpi${on ? " is-on" : ""}" style="border-top-color:${cores[id]}" onclick="${this.NOME}.setFiltroGasto('${id}')">
        <span>${nomes[id]}</span>
        <strong>${acc[id].n.toLocaleString("pt-BR")}</strong>
        <small>${this.valorLista(acc[id].v)}</small>
      </button>`;
    }).join("");
  },

  gastosView(r) {
    const s = this.state;
    const credores = new Map();
    const planos = new Map();
    (r.rows || []).forEach((x) => {
      const nome = String(x.credor || "").trim();
      if (nome) credores.set(nome, nome.toUpperCase());
      const cat = String(x.catId || "");
      if (cat && !planos.has(cat)) planos.set(cat, (x.catNome || "Sem plano financeiro").toUpperCase());
    });
    const credItems = [...credores.entries()].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
    const planItems = [...planos.entries()].map(([id, nome]) => ({ id, label: `${id} - ${nome}` })).sort((a, b) => a.label.localeCompare(b.label, "pt-BR", { numeric: true }));
    const recorte = this.gastosRecorte(r);
    let lista = s.filtroGasto === "todos" ? recorte : recorte.filter((x) => x.status === s.filtroGasto || (s.filtroGasto === "previsao" && x.status === "previsao_vencida"));
    const dir = s.sortGastoDir === "asc" ? 1 : -1;
    const col = s.sortGasto || "data";
    lista = lista.slice().sort((a, b) => {
      const va = this.valorOrdenacaoGasto(a, col);
      const vb = this.valorOrdenacaoGasto(b, col);
      if (typeof va === "number" || typeof vb === "number") return ((Number(va) || 0) - (Number(vb) || 0)) * dir;
      return String(va).localeCompare(String(vb), "pt-BR", { numeric: true, sensitivity: "base" }) * dir;
    });
    return { lista, base: recorte.length, credores: credItems, planos: planItems };
  },

  gastosSelecaoHtml(view) {
    const lista = view.lista;
    const total = lista.reduce((t, x) => t + (Number(x.valor) || 0), 0);
    const n = lista.length;
    const s = this.state;
    const nc = (s.credoresSel || []).length;
    const np = (s.planosSel || []).length;
    const partes = [];
    if (nc) partes.push(nc === 1 ? "1 credor" : nc + " credores");
    if (np) partes.push(np === 1 ? "1 plano financeiro" : np + " planos financeiros");
    const de = view.base !== n ? ` de ${view.base.toLocaleString("pt-BR")}` : "";
    return `<span>Seleção</span><strong>${this.valorLista(total)}</strong><small>${n.toLocaleString("pt-BR")} título${n === 1 ? "" : "s"}${de}</small><em>${partes.length ? partes.join(" · ") : "Toda a lista"}</em>`;
  },

  gastosLinhas(lista) {
    const s = this.state;
    const nomes = { realizado: "Realizado", comprometido: "Comprometido", previsao: "Previsão", previsao_vencida: "Previsão vencida" };
    if (!lista.length) {
      const vazio = (s.credoresSel || []).length || (s.planosSel || []).length ? "com esse filtro" : (s.filtroGasto === "todos" ? "no período" : "nesta situação");
      return `<tr><td colspan="7" class="mkb-vazio">Nenhum gasto ${vazio}.</td></tr>`;
    }
    return lista.map((x) => `<tr class="mkb-click" onclick="${this.NOME}.abrirDespesa(${x.idx})" title="Clique para ver o resumo do título">
        <td>${this.dataBr(this.dataGasto(x))}</td>
        <td><span class="mkb-st mkb-st-${x.status}">${nomes[x.status]}</span></td>
        <td><strong>${this.esc(x.titulo)}</strong>${x.parcela ? `<span class="mkb-muted"> / ${this.esc(x.parcela)}</span>` : ""}</td>
        <td title="${this.esc(x.credor)}">${this.esc(x.credor)}</td>
        <td>${this.esc(x.documento || "—")}</td>
        <td title="${this.esc(x.catNome)}">${this.esc(x.catNome)}</td>
        <td style="text-align:right;">${this.valorLista(x.valor)}</td>
      </tr>`).join("");
  },

  /* 08/12/2026: todos os anexos dos títulos da tabela (filtros atuais) em um .zip.
     Nome de cada arquivo: tipo do documento, número da nota e credor (ex.: "NFS 129 - MAGISTER CURSOS.pdf"). */
  async baixarAnexosZip(btn) {
    if (typeof window.JSZip === "undefined") { alert("A biblioteca de zip não carregou. Atualize a página."); return; }
    const lista = this.gastosView(this.resumo()).lista || [];
    const porTitulo = new Map();
    lista.forEach((x) => { if (x && x.titulo && !porTitulo.has(String(x.titulo))) porTitulo.set(String(x.titulo), x); });
    const titulos = Array.from(porTitulo.values());
    if (!titulos.length) { alert("Nenhum título na tabela com esses filtros."); return; }
    if (titulos.length > 150 && !confirm(titulos.length + " títulos: o download pode demorar alguns minutos. Continuar?")) return;
    const limpa = (t) => String(t || "").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
    const base = (window.SIENGE_CONFIG && window.SIENGE_CONFIG.baseUrl) || "/api/sienge-proxy";
    const headers = {};
    if (typeof getBasicAuthHeader === "function") headers.Authorization = getBasicAuthHeader();
    const zip = new window.JSZip();
    const usados = new Set();
    const semAnexo = [];
    const falhas = [];
    let feitos = 0;
    const rotuloBtn = btn ? btn.innerHTML : "";
    const progresso = () => { if (btn) btn.textContent = "Baixando… " + feitos + " de " + titulos.length; };
    if (btn) btn.disabled = true;
    progresso();
    const nomeUnico = (nome, ext) => {
      let n = nome + "." + ext;
      let i = 2;
      while (usados.has(n.toLowerCase())) n = nome + " (" + (i++) + ")." + ext;
      usados.add(n.toLowerCase());
      return n;
    };
    /* 08/12/2026: um título por vez, com pausa entre as chamadas e novas tentativas com espera crescente.
       Em paralelo o Sienge limitava (429) e parte dos títulos não vinha no zip. */
    const espera = (ms) => new Promise((r) => setTimeout(r, ms));
    let pausa = 600;
    const temporario = (st) => st === 429 || st === 408 || st >= 500;
    const chamar = async (path) => {
      const esperas = [2000, 5000, 10000, 20000];
      for (let t = 0; ; t++) {
        await espera(pausa);
        let res = null;
        try { res = await fetch(base + path, { headers }); } catch (e) { res = null; }
        const st = res ? res.status : 0;
        const tipo = res ? String(res.headers.get("content-type") || "") : "";
        const htmlNoArquivo = res && res.ok && /\/attachments\/[^/]+$/.test(path) && /json|text\/html/i.test(tipo);
        if (res && res.ok && !htmlNoArquivo) return res;
        if (res && !temporario(st) && !htmlNoArquivo) return res;
        if (st === 429) pausa = Math.min(pausa * 2, 3000);
        if (t >= esperas.length) return res;
        if (btn) btn.textContent = "Aguardando o Sienge… " + feitos + " de " + titulos.length;
        await espera(esperas[t]);
        progresso();
      }
    };
    const baixarTitulo = async (x) => {
      const lr = await chamar("/bills/" + encodeURIComponent(x.titulo) + "/attachments");
      if (lr && lr.status === 404) { semAnexo.push(x); return true; }
      if (!lr || !lr.ok) return false;
      const data = await lr.json().catch(() => null);
      if (!data) return false;
      const anexos = ((data && data.results) || []).map((a) => ({
        id: a.attachmentid != null ? a.attachmentid : a.attachmentId,
        name: String(a.name || "anexo.pdf"),
        description: String(a.description || "").trim()
      })).filter((a) => a.id != null && a.id !== "");
      if (!anexos.length) { semAnexo.push(x); return true; }
      const arquivos = [];
      for (const a of anexos) {
        const res = await chamar("/bills/" + encodeURIComponent(x.titulo) + "/attachments/" + encodeURIComponent(a.id));
        const tipo = res ? String(res.headers.get("content-type") || "") : "";
        if (!res || !res.ok || /json|text\/html/i.test(tipo)) return false;
        arquivos.push({ a: a, blob: await res.blob() });
      }
      arquivos.forEach(({ a, blob }) => {
        const ext = ((a.name.match(/\.([a-z0-9]{2,5})$/i) || [, "pdf"])[1]).toLowerCase();
        const doc = limpa([x.docId, x.docNum].filter(Boolean).join(" ")) || ("Título " + x.titulo);
        const extra = anexos.length > 1 && a.description && !/^pdf$/i.test(a.description) ? " - " + limpa(a.description) : "";
        const nome = limpa(doc + " - " + (x.credor || "sem credor") + extra).slice(0, 150);
        zip.file(nomeUnico(nome, ext), blob);
      });
      return true;
    };
    const pendentes = [];
    try {
      for (const x of titulos) {
        let ok = false;
        try { ok = await baixarTitulo(x); } catch (e) { ok = false; }
        if (!ok) pendentes.push(x);
        feitos++;
        progresso();
      }
      if (pendentes.length) {
        if (btn) btn.textContent = "Repetindo " + pendentes.length + " que falharam…";
        await espera(15000);
        pausa = Math.max(pausa, 1500);
        for (const x of pendentes) {
          let ok = false;
          try { ok = await baixarTitulo(x); } catch (e) { ok = false; }
          if (!ok) falhas.push(String(x.titulo));
        }
      }
      const n = Object.keys(zip.files).length;
      if (!n) { alert("Nenhum anexo encontrado nos " + titulos.length + " títulos da tabela."); return; }
      const out = await zip.generateAsync({ type: "blob" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(out);
      a.download = "anexos_" + this.ROT + "_" + new Date().toISOString().slice(0, 10) + ".zip";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      const avisos = [];
      if (semAnexo.length) avisos.push(semAnexo.length + " título(s) sem anexo no Sienge: " + semAnexo.slice(0, 15).map((x) => x.titulo).join(", ") + (semAnexo.length > 15 ? "…" : ""));
      if (falhas.length) avisos.push("Não consegui baixar: " + falhas.slice(0, 15).join(", ") + (falhas.length > 15 ? "…" : ""));
      if (avisos.length) alert(n + " arquivo(s) no zip.\n\n" + avisos.join("\n\n"));
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = rotuloBtn; if (window.lucide) window.lucide.createIcons(); }
    }
  },

  async exportarGastos() {
    const Inv = window.InvestimentoApp;
    let ExcelJS = window.ExcelJS;
    try {
      if (!ExcelJS && Inv && typeof Inv.ensureExcelJS === "function") ExcelJS = await Inv.ensureExcelJS();
    } catch (e) {
      ExcelJS = null;
    }
    if (!ExcelJS) {
      alert("Não foi possível carregar a biblioteca de Excel. Recarregue a página.");
      return;
    }
    const nomes = { realizado: "Realizado", comprometido: "Comprometido", previsao: "Previsão", previsao_vencida: "Previsão vencida" };
    const view = this.gastosView(this.resumo());
    const lista = view.lista;
    const cc = this.ccAtual();
    const paint = (cell, opts) => (Inv && Inv.excelPaint ? Inv.excelPaint(cell, opts) : null);
    const wb = new ExcelJS.Workbook();
    wb.creator = "CRM Moura Leite";
    wb.created = new Date();
    let imgId = null;
    if (Inv && typeof Inv.logoDataUrl === "function") {
      try {
        const logo = await Inv.logoDataUrl();
        imgId = wb.addImage({ base64: logo.dataUrl, extension: logo.extension || "png" });
      } catch (e) { /* logo opcional */ }
    }
    const ws = wb.addWorksheet("Títulos", { properties: { showGridLines: false } });
    ws.views = [{ state: "frozen", ySplit: 4, topLeftCell: "A5", activeCell: "A5", showGridLines: false }];
    ws.columns = [
      { width: 14 }, { width: 16 }, { width: 14 }, { width: 12 },
      { width: 42 }, { width: 18 }, { width: 36 }, { width: 16 }
    ];
    ws.mergeCells("A1:H2");
    ws.getRow(1).height = 28;
    ws.getRow(2).height = 22;
    const quando = Inv && Inv.generatedAtLabel ? Inv.generatedAtLabel(new Date()) : "";
    const sub = [cc ? this.ccLabel(cc) : "", this.dataBr(this.state.startDate) + " a " + this.dataBr(this.state.endDate), quando].filter(Boolean).join(" · ");
    const title = ws.getCell("A1");
    title.value = {
      richText: [
        { font: { name: "Calibri", size: 14, bold: true, color: { argb: "FF475569" } }, text: "Títulos que compõem a verba\n" },
        { font: { name: "Calibri", size: 9, color: { argb: "FF64748B" } }, text: sub }
      ]
    };
    paint(title, { fill: "FFFFFFFF", align: { vertical: "middle", horizontal: "left", wrapText: true, indent: 8 } });
    if (imgId != null) {
      try { ws.addImage(imgId, { tl: { col: 0.04, row: 0.08 }, ext: { width: 58, height: 58 } }); } catch (e) {}
    }
    ws.getRow(3).height = 8;
    const heads = ["Data", "Situação", "Título", "Parcela", "Credor", "Documento", "Plano financeiro", "Valor"];
    const head = ws.getRow(4);
    head.height = 20;
    heads.forEach((h, i) => {
      const cell = head.getCell(i + 1);
      cell.value = h;
      paint(cell, {
        fill: "FF334155",
        font: { bold: true, size: 9, color: { argb: "FFFFFFFF" } },
        align: { horizontal: i === 7 ? "right" : "left", vertical: "middle" },
        border: true
      });
    });
    lista.forEach((x, i) => {
      const row = ws.getRow(5 + i);
      row.height = 18;
      const vals = [this.dataBr(this.dataGasto(x)), nomes[x.status] || x.status, x.titulo, x.parcela || "", x.credor || "", x.documento || "", x.catNome || ""];
      const bg = i % 2 ? "FFF8FAFC" : "FFFFFFFF";
      vals.forEach((v, c) => {
        const cell = row.getCell(c + 1);
        cell.value = v;
        paint(cell, { fill: bg, font: { size: 9 }, align: { vertical: "middle", horizontal: "left" }, border: true });
      });
      const valor = row.getCell(8);
      valor.value = Number(x.valor) || 0;
      paint(valor, { fill: bg, font: { size: 9 }, align: { vertical: "middle", horizontal: "right" }, border: true, numFmt: "#,##0.00" });
    });
    const tot = ws.getRow(5 + lista.length);
    tot.height = 20;
    tot.getCell(1).value = "Seleção";
    paint(tot.getCell(1), { fill: "FFECFDF5", font: { bold: true, size: 9, color: { argb: "FF105436" } }, align: { vertical: "middle" }, border: true });
    for (let c = 2; c <= 7; c++) paint(tot.getCell(c), { fill: "FFECFDF5", border: true });
    const soma = tot.getCell(8);
    soma.value = lista.reduce((t, x) => t + (Number(x.valor) || 0), 0);
    paint(soma, { fill: "FFECFDF5", font: { bold: true, size: 9, color: { argb: "FF105436" } }, align: { horizontal: "right", vertical: "middle" }, border: true, numFmt: "#,##0.00" });
    const buf = await wb.xlsx.writeBuffer();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    a.download = "budget_titulos_" + new Date().toISOString().slice(0, 10) + ".xlsx";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  },

  /* ---------- render ---------- */
  /** Na lista, a previsão vencida mostra o vencimento. O mês do gráfico é o mesmo vencimento. */
  dataGasto(x) {
    return (x && (x.status === "previsao" || x.status === "previsao_vencida") && x.vencimento) ? x.vencimento : ((x && x.data) || "");
  },

  kpi(label, valor, sub, cor, extra) {
    return `<div class="mkb-kpi" style="border-top-color:${cor};">
      <span>${label}</span><strong>${valor}</strong>${sub ? `<small>${sub}</small>` : ""}${extra || ""}
    </div>`;
  },

  secao(titulo, texto, miolo) {
    return `<section class="mkb-sec">
      <div class="mkb-sec-h"><h3>${titulo}</h3>${texto ? `<small>${texto}</small>` : ""}</div>
      ${miolo}
    </section>`;
  },

  gastosHtml(r) {
    const s = this.state;
    const view = this.gastosView(r);
    const thSort = (col, rotulo, direita) => `<th onclick="${this.NOME}.ordenarGasto('${col}')" style="cursor:pointer;user-select:none;${direita ? "text-align:right;" : ""}">${rotulo} <i data-lucide="chevrons-up-down" style="width:11px;vertical-align:middle;"></i></th>`;
    const filtro = (id, label, items, selected, open, query, nouns) => window.MlEmpresaFilter ? MlEmpresaFilter.html({
      id, label, items, selectedIds: selected, open, query, emptyMeansAll: true, countMode: true, nouns
    }) : "";
    return `<div class="mkb-gkpis" id="mkb-gkpis">${this.gastosKpisHtml(r)}</div>
    <div class="mkb-gastos-filtros">
      <div class="mkb-filtro" id="mkb-credor-slot">${filtro(this.GASTO_CREDOR, "Credor", view.credores, s.credoresSel, s.credorOpen, s.credorQuery, { singular: "credor", plural: "credores", none: "Nenhum credor", noMatch: "Nenhum credor com esse nome." })}</div>
      <div class="mkb-filtro" id="mkb-plano-slot">${filtro(this.GASTO_PLANO, "Plano financeiro", view.planos, s.planosSel, s.planoOpen, s.planoQuery, { singular: "plano financeiro", plural: "planos financeiros", none: "Nenhum plano financeiro", noMatch: "Nenhum plano financeiro com esse nome." })}</div>
      <div class="mkb-gastos-btns">
        <button type="button" class="btn btn-outline" id="mkb-btn-zip" onclick="${this.NOME}.baixarAnexosZip(this)" title="Baixa em um .zip os anexos (PDF) dos títulos da tabela, com o nome: tipo do documento, número da nota e credor">
          <i data-lucide="folder-down" style="width:14px;height:14px;"></i> Baixar anexos (zip)
        </button>
        <button type="button" class="btn btn-excel" onclick="${this.NOME}.exportarGastos()" title="Exportar tabela atual para Excel">
          <i data-lucide="download" style="width:14px;height:14px;"></i> Exportar em Excel
        </button>
      </div>
    </div>
      <div class="mkb-tablewrap"><table class="mkb-table">
        <colgroup><col style="width:10%"><col style="width:12%"><col style="width:12%"><col style="width:22%"><col style="width:12%"><col style="width:20%"><col style="width:12%"></colgroup>
        <thead><tr>${thSort("data", "Data")}${thSort("situacao", "Situação")}${thSort("titulo", "Título")}${thSort("credor", "Credor")}${thSort("documento", "Documento")}${thSort("plano", "Plano financeiro")}${thSort("valor", "Valor", true)}</tr></thead>
        <tbody id="mkb-gastos-body">${this.gastosLinhas(view.lista)}</tbody>
      </table></div>`;
  },

  /** Mesmo resumo do título do Controle financeiro (Compras): dados, anexos e forma de pagamento. */
  abrirDespesa(idx) {
    const x = this.state.rows[Number(idx)];
    if (!x) return;
    const app = window.ComprasControleApp;
    if (!app || typeof app.abrirTituloRow !== "function") {
      alert("O módulo de compras não está disponível para abrir o título.");
      return;
    }
    const pago = x.status === "realizado";
    app.abrirTituloRow({
      semFiscal: true,
      titulo: x.titulo,
      parcela: x.parcela,
      credor: x.credor,
      docId: x.docId,
      documento: x.docNum,
      vencimento: x.vencimento,
      emissao: x.emissao,
      companyId: x.companyId,
      ccId: x.ccId,
      ccNome: x.ccNome,
      planoId: x.catId,
      plano: x.catNome,
      natureza: pago ? "pago" : ((x.status === "previsao" || x.status === "previsao_vencida") ? "previsao" : "programado"),
      dataPagamento: pago ? (x.dataPg || x.data) : "",
      valor: x.tOriginal,
      valorAjustado: pago ? x.tRealizado : x.tOriginal,
      saldo: (x.status === "comprometido" || x.status === "previsao_vencida") ? x.tAberto : 0,
      situacaoTexto: pago ? "Pago" : (x.status === "previsao_vencida" ? "Previsão vencida" : (x.status === "previsao" ? "Previsão" : "Em aberto"))
    });
  },

  contratosDoPeriodo() {
    const s = this.state;
    return s.vendas.concat(s.distratos.filter((d) => !s.vendas.some((v) => v.id === d.id)));
  },

  diasAteCancelar(v) {
    if (!v || v.situacao !== "Cancelado" || !v.data || !v.dataCancel) return null;
    const ms = new Date(v.dataCancel + "T12:00:00") - new Date(v.data + "T12:00:00");
    if (!Number.isFinite(ms)) return null;
    return Math.max(0, Math.round(ms / 86400000));
  },

  textoDuracao(v) {
    const dias = this.diasAteCancelar(v);
    if (dias == null) return "";
    if (dias < 30) return `contrato durou ${dias} ${dias === 1 ? "dia" : "dias"}`;
    const meses = Math.max(1, Math.round(dias / 30));
    return `contrato durou ${meses} ${meses === 1 ? "mês" : "meses"}`;
  },

  /** Textos da coluna Alerta: risco de distrato ou, no cancelado, quanto tempo durou. */
  alertasDe(v) {
    if (!v) return [];
    if (v.situacao === "Cancelado") {
      const t = this.textoDuracao(v);
      return t ? [t] : [];
    }
    const p = (this.state.adimpl.porVenda || {})[v.id];
    if (!p) return [];
    return this.riscoDe({ pag: p }).map((m) => m === "nada"
      ? "risco distrato - motivo: não pagou sinal"
      : "risco distrato - motivo: entrada em atraso");
  },

  valorOrdenacaoContrato(v, col) {
    const p = (this.state.adimpl.porVenda || {})[v.id] || {};
    if (col === "emissao") return v.data || "";
    if (col === "contrato") return v.numero || "";
    if (col === "unidade") return v.unidadeNomes || "";
    if (col === "cliente") return v.cliente || "";
    if (col === "valor") return Number(v.valor) || 0;
    if (col === "situacao") return v.situacao || "";
    if (col === "atraso") return p.status === "inadimplente" ? (p.desde || "") : "";
    if (col === "alerta") return this.alertasDe(v).join(" ");
    return "";
  },

  ordenarContratos(col) {
    const s = this.state;
    if (s.sortCtr === col) s.sortCtrDir = s.sortCtrDir === "asc" ? "desc" : "asc";
    else {
      s.sortCtr = col;
      s.sortCtrDir = "desc";
    }
    this.repintarVendas();
  },

  contratosOrdenados() {
    const s = this.state;
    const dir = s.sortCtrDir === "asc" ? 1 : -1;
    const col = s.sortCtr || "emissao";
    return this.contratosDoPeriodo().slice().sort((a, b) => {
      const va = this.valorOrdenacaoContrato(a, col);
      const vb = this.valorOrdenacaoContrato(b, col);
      if (typeof va === "number" || typeof vb === "number") return ((Number(va) || 0) - (Number(vb) || 0)) * dir;
      return String(va).localeCompare(String(vb), "pt-BR", { numeric: true, sensitivity: "base" }) * dir;
    });
  },

  vendasLinhas() {
    const lista = this.contratosOrdenados();
    if (!lista.length) return `<tr><td colspan="8" class="mkb-vazio">Nenhuma venda deste empreendimento no período.</td></tr>`;
    return lista.map((v) => {
      const alertas = this.alertasDe(v);
      const alertaCls = v.situacao === "Cancelado" ? "mkb-alerta mkb-alerta-dias" : "mkb-alerta";
      return `<tr>
        <td>${this.dataBr(v.data)}</td>
        <td><strong>${this.esc(v.numero)}</strong></td>
        <td title="${this.esc(v.unidadeNomes)}">${this.esc(v.unidadeNomes || v.unidades + " unid.")}</td>
        <td title="${this.esc(v.cliente)}">${this.esc(v.cliente || "—")}</td>
        <td style="text-align:right;">${this.money(v.valor)}</td>
        <td><span class="mkb-st ${v.situacao === "Cancelado" ? "mkb-st-cancel" : "mkb-st-realizado"}">${v.situacao}${v.situacao === "Cancelado" && v.dataCancel ? " em " + this.dataBr(v.dataCancel) : ""}</span></td>
        <td>${this.atrasoHtml(v)}</td>
        <td class="${alertaCls}">${alertas.length ? alertas.map((t) => this.esc(t)).join("<br>") : `<span class="mkb-muted">—</span>`}</td>
      </tr>`;
    }).join("");
  },

  vendasHtml() {
    const th = (col, rotulo, direita) => `<th onclick="${this.NOME}.ordenarContratos('${col}')" style="cursor:pointer;user-select:none;${direita ? "text-align:right;" : ""}">${rotulo} <i data-lucide="chevrons-up-down" style="width:11px;vertical-align:middle;"></i></th>`;
    return `<div class="mkb-tablewrap"><table class="mkb-table">
        <colgroup><col style="width:8%"><col style="width:11%"><col style="width:9%"><col style="width:16%"><col style="width:9%"><col style="width:14%"><col style="width:12%"><col style="width:21%"></colgroup>
        <thead><tr>${th("emissao", "Emissão")}${th("contrato", "Contrato")}${th("unidade", "Unidade")}${th("cliente", "Cliente")}${th("valor", "Valor", true)}${th("situacao", "Situação")}${th("atraso", "Atrasado desde")}${th("alerta", "Alerta")}</tr></thead>
        <tbody id="mkb-ctr-vendas-body">${this.vendasLinhas()}</tbody>
      </table></div>`;
  },

  gastoFiltroOpts(qual) {
    const s = this.state;
    const view = this.gastosView(this.resumo());
    if (qual === "plano") {
      return {
        id: this.GASTO_PLANO,
        label: "Plano financeiro",
        items: view.planos,
        selectedIds: s.planosSel,
        open: !!s.planoOpen,
        query: s.planoQuery || "",
        emptyMeansAll: true,
        countMode: true,
        nouns: { singular: "plano financeiro", plural: "planos financeiros", none: "Nenhum plano financeiro", noMatch: "Nenhum plano financeiro com esse nome." }
      };
    }
    return {
      id: this.GASTO_CREDOR,
      label: "Credor",
      items: view.credores,
      selectedIds: s.credoresSel,
      open: !!s.credorOpen,
      query: s.credorQuery || "",
      emptyMeansAll: true,
      countMode: true,
      nouns: { singular: "credor", plural: "credores", none: "Nenhum credor", noMatch: "Nenhum credor com esse nome." }
    };
  },

  pintarGastoFiltro(id) {
    const slot = document.getElementById(id === this.GASTO_PLANO ? "mkb-plano-slot" : "mkb-credor-slot");
    if (!slot || !window.MlEmpresaFilter) return;
    const opts = this.gastoFiltroOpts(id === this.GASTO_PLANO ? "plano" : "credor");
    const lista = document.getElementById(id + "-list");
    const top = lista ? lista.scrollTop : 0;
    slot.innerHTML = MlEmpresaFilter.html(opts);
    const nova = document.getElementById(id + "-list");
    if (nova && top) nova.scrollTop = top;
    if (window.lucide) lucide.createIcons();
    if (opts.open) {
      const q = document.getElementById(id + "-search");
      if (q) q.focus();
    }
  },

  pintarGastoLista(id) {
    const el = document.getElementById(id + "-list");
    const opts = this.gastoFiltroOpts(id === this.GASTO_PLANO ? "plano" : "credor");
    if (el && window.MlEmpresaFilter) {
      const top = el.scrollTop;
      el.innerHTML = MlEmpresaFilter.listHtml(opts);
      el.scrollTop = top;
    }
    const btn = document.querySelector(`#${id} .ml-emp-filter-btn span`);
    if (btn && window.MlEmpresaFilter) btn.textContent = MlEmpresaFilter.buttonLabel(opts.items, opts.selectedIds, true, true, opts.nouns);
  },

  bindGastoFiltros() {
    if (!window.MlEmpresaFilter) return;
    const self = this;
    const ligar = (id, openKey, queryKey, selKey) => {
      if (!document.getElementById(id)) return;
      MlEmpresaFilter.bind(id, {
        toggleOpen() {
          self.state[openKey] = !self.state[openKey];
          if (self.state[openKey]) self.state[queryKey] = "";
          self.pintarGastoFiltro(id);
        },
        close() {
          if (!self.state[openKey]) return;
          self.state[openKey] = false;
          self.state[queryKey] = "";
          self.pintarGastoFiltro(id);
        },
        setQuery(q) { self.state[queryKey] = q || ""; self.pintarGastoLista(id); },
        toggleId(itemId, on) {
          const set = new Set(self.state[selKey] || []);
          if (on) set.add(String(itemId)); else set.delete(String(itemId));
          self.state[selKey] = [...set];
          self.pintarGastoLista(id);
          self.pintarGastosCorpo();
        },
        selectAll() {
          const q = String(self.state[queryKey] || "").toLowerCase().trim();
          const set = new Set(self.state[selKey] || []);
          self.gastoFiltroOpts(id === self.GASTO_PLANO ? "plano" : "credor").items.forEach((it) => {
            if (!q || `${it.id} ${it.label}`.toLowerCase().includes(q)) set.add(String(it.id));
          });
          self.state[selKey] = [...set];
          self.pintarGastoLista(id);
          self.pintarGastosCorpo();
        },
        selectNone() {
          self.state[selKey] = [];
          self.pintarGastoLista(id);
          self.pintarGastosCorpo();
        }
      });
    };
    ligar(this.GASTO_CREDOR, "credorOpen", "credorQuery", "credoresSel");
    ligar(this.GASTO_PLANO, "planoOpen", "planoQuery", "planosSel");
  },

  /* ---------- planos financeiros de marketing (lista com Marcar Todos / Desmarcar Todos) ---------- */
  CAT_FILTRO: "mkb-cats",

  catItens() {
    return Object.values(this.state.categorias).map((c) => ({ id: c.id, label: `${c.nome} · ${this.moneyShort(c.total)}` }));
  },

  catOpts() {
    const s = this.state;
    return {
      id: this.CAT_FILTRO,
      label: "Planos financeiros considerados " + this.ROT,
      items: this.catItens(),
      selectedIds: s.catOpen && s.catPend ? s.catPend : this.categoriasSelecionadas(),
      open: !!s.catOpen,
      query: s.catQuery || "",
      emptyMeansAll: false,
      countMode: true,
      nouns: { singular: "plano financeiro", plural: "planos financeiros", none: "Nenhum plano financeiro", noMatch: "Nenhum plano financeiro com esse nome." }
    };
  },

  pintarCatFiltro() {
    const slot = document.getElementById("mkb-cats-slot");
    if (!slot) return;
    const lista = document.getElementById(this.CAT_FILTRO + "-list");
    const top = lista ? lista.scrollTop : 0;
    slot.innerHTML = MlEmpresaFilter.html(this.catOpts());
    const nova = document.getElementById(this.CAT_FILTRO + "-list");
    if (nova && top) nova.scrollTop = top;
    if (window.lucide) lucide.createIcons();
  },

  pintarCatLista() {
    const el = document.getElementById(this.CAT_FILTRO + "-list");
    if (!el) return;
    const top = el.scrollTop;
    el.innerHTML = MlEmpresaFilter.listHtml(this.catOpts());
    el.scrollTop = top;
    const o = this.catOpts();
    const btn = document.querySelector(`#${this.CAT_FILTRO} .ml-emp-filter-btn span`);
    if (btn) btn.textContent = MlEmpresaFilter.buttonLabel(o.items, o.selectedIds, false, true, o.nouns);
  },

  /** Aplica a seleção ao fechar a lista: recalcula o budget uma vez e grava para todos os empreendimentos. */
  async fecharCatFiltro() {
    const s = this.state;
    if (!s.catOpen) return;
    const antes = this.categoriasSelecionadas().slice().sort().join("|");
    const pend = (s.catPend || []).slice();
    s.catOpen = false;
    s.catQuery = "";
    s.catPend = null;
    if (pend.slice().sort().join("|") === antes) {
      this.pintarCatFiltro();
      return;
    }
    s.catSel = pend;
    this.render();
    await this.gravarConfig(this.CAT_DOC, { ids: s.catSel });
  },

  bindCatFiltro() {
    if (!window.MlEmpresaFilter || !document.getElementById(this.CAT_FILTRO)) return;
    const self = this;
    const s = this.state;
    MlEmpresaFilter.bind(this.CAT_FILTRO, {
      toggleOpen() {
        if (s.catOpen) { self.fecharCatFiltro(); return; }
        s.catOpen = true;
        s.catPend = self.categoriasSelecionadas().slice();
        self.pintarCatFiltro();
        const q = document.getElementById(self.CAT_FILTRO + "-search");
        if (q) q.focus();
      },
      close() { self.fecharCatFiltro(); },
      setQuery(q) { s.catQuery = q || ""; self.pintarCatLista(); },
      toggleId(id, on) {
        const set = new Set(s.catPend || []);
        if (on) set.add(String(id)); else set.delete(String(id));
        s.catPend = [...set];
        self.pintarCatLista();
      },
      selectAll() {
        const q = String(s.catQuery || "").toLowerCase().trim();
        const set = new Set(s.catPend || []);
        self.catItens().forEach((it) => { if (!q || `${it.id} ${it.label}`.toLowerCase().includes(q)) set.add(String(it.id)); });
        s.catPend = [...set];
        self.pintarCatLista();
      },
      selectNone() { s.catPend = []; self.pintarCatLista(); }
    });
  },

  categoriasHtml() {
    const s = this.state;
    if (!Object.keys(s.categorias).length) return `<p class="mkb-muted" style="margin:0;">Nenhum título a pagar ${s.ccsCfg.length > 1 ? "destes centros de custo" : "deste centro de custo"} no período.</p>`;
    const nenhum = !this.categoriasSelecionadas().length;
    return `<div class="mkb-cats-dir">
        ${nenhum ? `<span class="mkb-cats-aviso">Nenhum plano marcado: os gastos ficam zerados.</span>` : ""}
        <div id="mkb-cats-slot">${window.MlEmpresaFilter ? MlEmpresaFilter.html(this.catOpts()) : ""}</div>
      </div>`;
  },

  resultadoHtml() {
    const s = this.state;
    const r = this.resumo();
    const obra = s.obra || { vgv: 0, fonte: "sem" };
    const consumo = Math.min(r.consumo, 100);
    const corConsumo = r.consumo > 100 ? "#b91c1c" : (r.consumo >= 80 ? "#f37021" : "#105436");
    const verba = `
      <div class="mkb-card mkb-config">
        <div class="mkb-cfg-item">
          <span>VGV do empreendimento</span>
          <strong>${obra.vgv > 0 ? this.money(obra.vgv) : "—"}</strong>
        </div>
        <div class="mkb-cfg-item">
          <span>% do VGV para ${this.ROT}</span>
          <strong>${s.pct > 0 ? String(s.pct).replace(".", ",") + "%" : "—"}</strong>
        </div>
        <div class="mkb-cfg-item mkb-verba">
          <span>${this.ROT_VERBA}</span>
          <strong>${this.money(r.verba)}</strong>
          <small>VGV × ${String(s.pct || 0).replace(".", ",")}%</small>
        </div>
      </div>`;
    const uso = `
      <div class="mkb-kpis">
        ${this.kpi("Realizado", this.money(r.realizado), "Pagamento e adiantamento do período, pelo líquido mais os impostos retidos", "#105436")}
        ${this.kpi("Comprometido", this.money(r.comprometido), "Em aberto e previsão, ainda não pagos", "#f37021")}
        ${this.kpi("Saldo da verba", this.money(r.saldo), r.saldo < 0 ? "A verba já foi ultrapassada" : "O que ainda cabe na verba", r.saldo < 0 ? "#b91c1c" : "#0ea5e9")}
        ${this.kpi("Consumo da verba", r.verba > 0 ? r.consumo.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%" : "—", "Pago + comprometido, em relação à verba", corConsumo,
          `<div class="mkb-bar"><i style="width:${consumo}%;background:${corConsumo};"></i></div>`)}
      </div>
      <div class="mkb-card mkb-chart-full"><div class="mkb-card-h"><h3>Verba e gastos mês a mês</h3><small>Barras = realizado, em aberto e previsão, como no detalhamento · linha = acumulado dos três, comparado com a verba</small></div><div class="mkb-canvas"><canvas id="mkb-ch-mes"></canvas></div></div>
      <div class="mkb-card">
        <div class="mkb-card-h"><h3>Títulos que compõem a verba</h3><small>Entra no realizado só a baixa de pagamento ou de adiantamento, no dia do pagamento, pelo líquido mais os impostos retidos. Abatimento de adiantamento, cancelamento e as outras baixas ficam de fora. Em aberto e previsão ficam na data de vencimento, como no contas a pagar do Sienge. Previsão paga, cancelada ou com saldo zero sai da previsão. PPC e PCT que já viraram nota saem da verba. O valor fica na nota.</small></div>
        <div id="mkb-gastos">${this.gastosHtml(r)}</div>
      </div>`;
    const vendas = `
      <div class="mkb-kpis mkb-kpis-3">
        ${this.kpi("Unidades vendidas", r.liquidas.toLocaleString("pt-BR"), `${r.brutas} contratos emitidos · ${r.distr} distratados no período`, "#f37021")}
        ${this.kpi("Custo por unidade vendida", r.cac != null ? this.money(r.cac) : "—", "Só o que já foi pago de " + this.ROT + " desde a primeira venda, dividido pelas unidades", "#105436")}
        ${this.kpi("Custo por unidade com o em aberto", r.cacTotal != null ? this.money(r.cacTotal) : "—", (this.TIPO === "mkt" ? "Marketing" : "Despesa comercial") + " já pago e o que ainda está comprometido desde a primeira venda, dividido pelas unidades vendidas", "#f37021")}
      </div>
      <div class="mkb-card mkb-chart-full"><div class="mkb-card-h"><h3>Vendas e custo por unidade</h3><small>Quantas unidades venderam em cada mês e quanto de ${this.ROT} cada uma consumiu desde a primeira venda</small></div><div class="mkb-canvas"><canvas id="mkb-ch-vendas"></canvas></div></div>`;
    return this.secao("De onde vem a verba", "", verba)
      + this.secao("Uso da verba", "Quanto desse teto já foi pago e quanto ainda está comprometido.", uso)
      + this.secao("Vendas do período", "As unidades vendidas servem para ver quanto de " + this.ROT + " cada venda consumiu. O custo entra na primeira venda, mesmo que o período filtrado comece antes.", vendas);
  },

  async esperarComplementos() {
    const s = this.state;
    if (!s.vendas.length && !s.distratos.length) return;
    const t0 = Date.now();
    while (Date.now() - t0 < 12000) {
      const ad = s.adimpl.status;
      const pf = s.perfis.status;
      if (ad && ad !== "carregando" && pf && pf !== "carregando") return;
      await new Promise((r) => setTimeout(r, 300));
    }
  },

  async exportarPpt() {
    const s = this.state;
    if (!s.consultado || s.loading || s.error) {
      alert("Consulte o empreendimento antes de exportar a apresentação.");
      return;
    }
    if (typeof window.PptxGenJS !== "function") {
      alert("Não foi possível montar o PowerPoint neste navegador. Atualize a página com Ctrl+F5.");
      return;
    }
    await this.esperarComplementos();
    const cc = this.ccAtual();
    const r = this.resumo();
    const nome = this.ccLabel(cc) || "Empreendimento";
    const periodo = this.dataBr(s.startDate) + " a " + this.dataBr(s.endDate);
    const pctTxt = String(s.pct || 0).replace(".", ",") + "%";
    const vgv = (s.obra && s.obra.vgv) || 0;
    const consumo = r.verba > 0 ? r.consumo.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%" : "—";
    const corConsumo = r.consumo > 100 ? "B91C1C" : (r.consumo >= 80 ? "F37021" : "105436");
    const nTxt = (v) => Number(v || 0).toLocaleString("pt-BR");
    const pptx = new window.PptxGenJS();
    pptx.defineLayout({ name: "TELA", width: 13.333, height: 7.5 });
    pptx.layout = "TELA";
    pptx.author = "CRM Gestão";
    pptx.title = this.TITULO + " — " + nome;
    const self = this;
    const faixa = (slide, titulo) => {
      slide.background = { color: "F4F7F5" };
      slide.addShape("roundRect", { x: 0.28, y: 0.18, w: 12.77, h: 0.72, fill: { color: "105436" }, rectRadius: 0.08 });
      slide.addText(titulo, { x: 0.46, y: 0.24, w: 7.2, h: 0.32, fontFace: "Calibri", fontSize: 18, bold: true, color: "FFFFFF", margin: 0 });
      slide.addText(nome + "   ·   " + periodo, { x: 0.46, y: 0.52, w: 12.3, h: 0.26, fontFace: "Calibri", fontSize: 12, color: "D1FAE5", margin: 0 });
    };
    const kpis = (slide, itens) => {
      const y = 0.98;
      const h = 1.08;
      const gap = 0.12;
      const lista = itens.slice(0, 4);
      const w = (12.77 - gap * (lista.length - 1)) / lista.length;
      lista.forEach((it, i) => {
        const x = 0.28 + i * (w + gap);
        slide.addShape("roundRect", { x: x, y: y, w: w, h: h, fill: { color: "FFFFFF" }, line: { color: "E2E8F0", pt: 1 }, rectRadius: 0.06 });
        slide.addShape("rect", { x: x, y: y, w: w, h: 0.06, fill: { color: it.cor } });
        slide.addText(String(it.rotulo || "").toUpperCase(), { x: x + 0.12, y: y + 0.12, w: w - 0.24, h: 0.22, fontFace: "Calibri", fontSize: 10, bold: true, color: "64748B", margin: 0 });
        slide.addText(String(it.valor || "—"), { x: x + 0.12, y: y + 0.34, w: w - 0.24, h: 0.36, fontFace: "Calibri", fontSize: 18, bold: true, color: "0F172A", margin: 0 });
        slide.addText(String(it.nota || ""), { x: x + 0.12, y: y + 0.72, w: w - 0.24, h: 0.28, fontFace: "Calibri", fontSize: 10, color: "64748B", margin: 0 });
      });
    };
    const tipo = pptx.ChartType || pptx.charts || {};
    const grafico = (slide, desenho, box) => {
      slide.addShape("roundRect", { x: box.x, y: box.y, w: box.w, h: box.h, fill: { color: "FFFFFF" }, line: { color: "E2E8F0", pt: 1 }, rectRadius: 0.06 });
      slide.addText(box.titulo, { x: box.x + 0.16, y: box.y + 0.08, w: box.w - 0.32, h: 0.26, fontFace: "Calibri", fontSize: 13, bold: true, color: "105436", margin: 0 });
      if (!desenho) {
        slide.addText(box.vazio || "Sem dados neste recorte.", { x: box.x + 0.16, y: box.y + 0.5, w: box.w - 0.32, h: 0.4, fontFace: "Calibri", fontSize: 13, color: "64748B", margin: 0 });
        return;
      }
      const opt = Object.assign({
        x: box.x + 0.1, y: box.y + 0.38, w: box.w - 0.2, h: box.h - 0.5,
        showLegend: true, legendPos: "b", legendFontSize: 10, legendFontFace: "Calibri",
        catAxisLabelFontSize: 10, catAxisLabelFontFace: "Calibri",
        valAxisLabelFontSize: 9, valAxisLabelFontFace: "Calibri",
        chartArea: { fill: { color: "FFFFFF" } }, plotArea: { fill: { color: "FFFFFF" } },
        valGridLine: { color: "E2E8F0", size: 0.5 }, catGridLine: { style: "none" }
      }, box.opt || {});
      slide.addChart(desenho.tipo, desenho.data, Object.assign(opt, desenho.opt || {}));
    };
    const meio = { y: 2.22, h: 5.05, esq: 0.28, dir: 6.72, w: 6.28, wDir: 6.33 };
    const nomesMes = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
    const meses = this.meses();
    const porMes = (st) => meses.map((m) => r.rows.filter((x) => x.status === st && String(x.data).slice(0, 7) === m).reduce((t, x) => t + x.valor, 0));
    const realM = porMes("realizado");
    const prevM = porMes("previsao").map((v, i) => v + porMes("previsao_vencida")[i]);
    const compM = porMes("comprometido");
    let accGasto = 0;
    const serie = [];
    meses.forEach((m, i) => {
      accGasto += realM[i] + compM[i] + prevM[i];
      if (accGasto <= 0.004 && realM[i] + compM[i] + prevM[i] <= 0.004) return;
      serie.push({
        rot: (nomesMes[Number(m.slice(5)) - 1] || m) + "/" + m.slice(2, 4),
        real: realM[i], comp: compM[i], prev: prevM[i], acc: accGasto
      });
    });
    const fonte = serie.length > 10 ? 9 : 11;
    const cel = (texto, opt) => ({ text: String(texto), options: Object.assign({ align: "center", valign: "middle", fontFace: "Calibri", fontSize: fonte }, opt || {}) });
    const cab = (t) => cel(t, { fill: { color: "105436" }, color: "FFFFFF", bold: true });
    const borda = [{ pt: 0.4, color: "E8EEE9" }, { pt: 0.4, color: "E8EEE9" }, { pt: 0.4, color: "E8EEE9" }, { pt: 0.4, color: "E8EEE9" }];
    const tabela = (slide, linhas, box) => {
      if (!linhas.length) return;
      const rowH = Math.min(0.32, (box.h - 0.5) / linhas.length);
      slide.addTable(linhas, {
        x: box.x + 0.12, y: box.y + 0.4, w: box.w - 0.24, h: rowH * linhas.length,
        colW: box.cols, rowH: rowH, border: borda, fontFace: "Calibri", valign: "middle"
      });
    };
    const capa = pptx.addSlide();
    capa.background = { color: "105436" };
    capa.addShape("rect", { x: 0, y: 0, w: 0.28, h: 7.5, fill: { color: "F37021" } });
    capa.addText("BUDGET DE MARKETING", { x: 0.85, y: 1.85, w: 11, h: 0.36, fontFace: "Calibri", fontSize: 16, bold: true, color: "D1FAE5", margin: 0 });
    capa.addText(nome, { x: 0.85, y: 2.3, w: 11.5, h: 1.3, fontFace: "Calibri", fontSize: 36, bold: true, color: "FFFFFF", margin: 0 });
    capa.addText(periodo, { x: 0.85, y: 3.75, w: 11, h: 0.4, fontFace: "Calibri", fontSize: 18, color: "D1FAE5", margin: 0 });
    capa.addText("Budget    ·    Contratos    ·    Perfil da venda", { x: 0.85, y: 6.45, w: 11, h: 0.32, fontFace: "Calibri", fontSize: 14, color: "FFFFFF", margin: 0 });
    const s1 = pptx.addSlide();
    faixa(s1, "Budget");
    kpis(s1, [
      { rotulo: self.ROT_VERBA, valor: self.money(r.verba), nota: vgv > 0 ? "VGV " + self.money(vgv) + " × " + pctTxt : "VGV × " + pctTxt, cor: "105436" },
      { rotulo: "Realizado", valor: self.money(r.realizado), nota: "Baixas do período, líquido + impostos retidos", cor: "105436" },
      { rotulo: "Comprometido", valor: self.money(r.comprometido), nota: "Em aberto e previsão, ainda não pagos", cor: "F37021" },
      { rotulo: "Saldo da verba", valor: self.money(r.saldo), nota: "Consumo " + consumo, cor: r.saldo < 0 ? "B91C1C" : "0EA5E9" }
    ]);
    const labels1 = serie.map((p) => p.rot);
    grafico(s1, serie.length ? { tipo: tipo.bar, data: [
      { name: "Realizado", labels: labels1, values: serie.map((p) => Math.round(p.real)) },
      { name: "Comprometido", labels: labels1, values: serie.map((p) => Math.round(p.comp)) },
      { name: "Previsão", labels: labels1, values: serie.map((p) => Math.round(p.prev)) }
    ], opt: { chartColors: ["105436", "F37021", "64748B"], barGrouping: "stacked" } } : null, { x: meio.esq, y: meio.y, w: meio.w, h: meio.h, titulo: "Realizado, comprometido e previsão", vazio: "Nenhum mês com gasto acumulado neste período." });
    const caixaTab = { x: meio.dir, y: meio.y, w: meio.wDir, h: meio.h };
    s1.addShape("roundRect", { x: caixaTab.x, y: caixaTab.y, w: caixaTab.w, h: caixaTab.h, fill: { color: "FFFFFF" }, line: { color: "E2E8F0", pt: 1 }, rectRadius: 0.06 });
    s1.addText("Gasto mês a mês", { x: caixaTab.x + 0.16, y: caixaTab.y + 0.08, w: caixaTab.w - 0.32, h: 0.26, fontFace: "Calibri", fontSize: 13, bold: true, color: "105436", margin: 0 });
    if (serie.length) {
      const linhasMes = [[cab("Mês"), cab("Realizado"), cab("Comprometido"), cab("Previsão"), cab("Acumulado")]];
      serie.forEach((p, i) => {
        const base = { fill: { color: i % 2 ? "F8FAFC" : "FFFFFF" } };
        linhasMes.push([cel(p.rot, base), cel(self.money(p.real), base), cel(self.money(p.comp), base), cel(self.money(p.prev), base), cel(self.money(p.acc), base)]);
      });
      const fim = serie[serie.length - 1];
      linhasMes.push([cab("Total"), cab(self.money(serie.reduce((t, p) => t + p.real, 0))), cab(self.money(serie.reduce((t, p) => t + p.comp, 0))), cab(self.money(serie.reduce((t, p) => t + p.prev, 0))), cab(self.money(fim.acc))]);
      tabela(s1, linhasMes, Object.assign({ cols: [0.82, 1.22, 1.38, 1.22, 1.45] }, caixaTab));
    }
    const s3 = pptx.addSlide();
    faixa(s3, "Contratos");
    const adOk = s.adimpl.status === "ok" || s.adimpl.status === "vazio";
    if (!adOk) {
      kpis(s3, [
        { rotulo: "Vendas líquidas", valor: nTxt(r.liquidas), nota: nTxt(r.brutas) + " vendidos · " + nTxt(r.distr) + " cancelados", cor: "6366F1" },
        { rotulo: "Pagamentos em dia", valor: "—", nota: "Aguardando o Contas a Receber", cor: "105436" },
        { rotulo: "Pagamentos em atraso", valor: "—", nota: "Aguardando o Contas a Receber", cor: "B91C1C" },
        { rotulo: "Lotes disponíveis", valor: "—", nota: "Aguardando o Contas a Receber", cor: "6366F1" }
      ]);
      grafico(s3, null, { x: meio.esq, y: meio.y, w: meio.w, h: meio.h, titulo: "Quanto do contrato já foi pago", vazio: s.adimpl.status === "erro" ? "Não foi possível ler o Contas a Receber." : "Espere a aba Contratos carregar e exporte de novo." });
      s3.addShape("roundRect", { x: meio.dir, y: meio.y, w: meio.wDir, h: meio.h, fill: { color: "FFFFFF" }, line: { color: "E2E8F0", pt: 1 }, rectRadius: 0.06 });
      s3.addText("Tempo em atraso", { x: meio.dir + 0.16, y: meio.y + 0.08, w: meio.wDir - 0.32, h: 0.26, fontFace: "Calibri", fontSize: 13, bold: true, color: "105436", margin: 0 });
    } else {
      const L = this.contratosAtivos();
      const emDia = L.filter((c) => c.pag.status === "adimplente");
      const atraso = L.filter((c) => c.pag.status === "inadimplente");
      const vencido = atraso.reduce((t, c) => t + (Number(c.pag.vencido) || 0), 0);
      const lotes = this.lotesDoEmpreendimento();
      const disponiveis = lotes.total ? lotes.total - r.liquidas : null;
      kpis(s3, [
        { rotulo: "Vendas líquidas", valor: nTxt(r.liquidas), nota: nTxt(r.brutas) + " vendidos · " + nTxt(r.distr) + " cancelados", cor: "6366F1" },
        { rotulo: "Pagamentos em dia", valor: this.pct(emDia.length, L.length), nota: emDia.length + " contrato(s) sem parcela vencida", cor: "105436" },
        { rotulo: "Pagamentos em atraso", valor: this.pct(atraso.length, L.length), nota: atraso.length + " contrato(s) · " + this.money(vencido) + " vencido", cor: atraso.length ? "B91C1C" : "105436" },
        { rotulo: "Lotes disponíveis", valor: disponiveis == null ? "—" : nTxt(disponiveis), nota: lotes.total ? nTxt(lotes.total) + " lotes no empreendimento" : "Sem lotes na posição de estoque", cor: "6366F1" }
      ]);
      const rotPago = ["Nada pago", "Até 10%", "10% a 25%", "25% a 50%", "50% a 75%", "Acima de 75%"];
      const qPago = this.FAIXAS_PAGO.map((f) => L.filter((c) => this.faixaPago(c.pag) === f.nome).length);
      const faixasAtraso = ["Em dia"].concat(this.FAIXAS_ATRASO);
      const qAtraso = faixasAtraso.map((nomeFaixa, i) => i === 0 ? emDia.length : atraso.filter((c) => this.faixaAtraso(c.pag.dias || 0) === nomeFaixa).length);
      grafico(s3, L.length ? { tipo: tipo.bar, data: [{ name: "Contratos", labels: rotPago, values: qPago }], opt: { chartColors: ["105436"], barGrouping: "clustered", showValue: true, showLegend: false, dataLabelFontSize: 11, dataLabelColor: "0F172A", dataLabelPosition: "inEnd" } } : null, { x: meio.esq, y: meio.y, w: meio.w, h: meio.h, titulo: "Quanto do contrato já foi pago", vazio: "Nenhum contrato ativo neste recorte." });
      s3.addShape("roundRect", { x: meio.dir, y: meio.y, w: meio.wDir, h: meio.h, fill: { color: "FFFFFF" }, line: { color: "E2E8F0", pt: 1 }, rectRadius: 0.06 });
      s3.addText("Tempo em atraso", { x: meio.dir + 0.16, y: meio.y + 0.08, w: meio.wDir - 0.32, h: 0.26, fontFace: "Calibri", fontSize: 13, bold: true, color: "105436", margin: 0 });
      if (L.length) {
        const linhasAtraso = [[cab("Faixa"), cab("Contratos")]];
        faixasAtraso.forEach((nomeFaixa, i) => {
          const base = { fill: { color: i % 2 ? "F8FAFC" : "FFFFFF" } };
          linhasAtraso.push([cel(nomeFaixa, base), cel(nTxt(qAtraso[i]), base)]);
        });
        tabela(s3, linhasAtraso, { x: meio.dir, y: meio.y, w: meio.wDir, h: meio.h, cols: [4.2, 1.89] });
      }
    }
    const s4 = pptx.addSlide();
    faixa(s4, "Perfil da venda");
    const linhas = this.linhasPerfil();
    if (!linhas.length) {
      kpis(s4, [
        { rotulo: "Mulheres", valor: "—", nota: "Sem vendas no período", cor: "DB2777" },
        { rotulo: "Homens", valor: "—", nota: "Sem vendas no período", cor: "0EA5E9" },
        { rotulo: "Idade média", valor: "—", nota: "Sem vendas no período", cor: "0F766E" },
        { rotulo: "Cancelamentos", valor: "0", nota: "Nenhum distrato no período", cor: "B91C1C" }
      ]);
      grafico(s4, null, { x: meio.esq, y: meio.y, w: meio.w, h: meio.h, titulo: "Vendas por sexo", vazio: "Nenhuma venda nem distrato neste período." });
      s4.addShape("roundRect", { x: meio.dir, y: meio.y, w: meio.wDir, h: meio.h, fill: { color: "FFFFFF" }, line: { color: "E2E8F0", pt: 1 }, rectRadius: 0.06 });
      s4.addText("Faixa etária", { x: meio.dir + 0.16, y: meio.y + 0.08, w: meio.wDir - 0.32, h: 0.26, fontFace: "Calibri", fontSize: 13, bold: true, color: "105436", margin: 0 });
    } else {
      const ativos = linhas.filter((x) => !x.cancelado);
      const canc = linhas.filter((x) => x.cancelado);
      const pf = ativos.filter((x) => x.sexo === "F" || x.sexo === "M");
      const mulheres = pf.filter((x) => x.sexo === "F").length;
      const homens = pf.length - mulheres;
      const comIdade = ativos.filter((x) => x.idade != null);
      const idadeMedia = comIdade.length ? Math.round(comIdade.reduce((t, x) => t + x.idade, 0) / comIdade.length) : null;
      const cancMeses = canc.filter((x) => x.meses != null);
      const mediaMeses = cancMeses.length ? Math.round(cancMeses.reduce((t, x) => t + x.meses, 0) / cancMeses.length) : null;
      const tempo = mediaMeses == null ? "—" : (mediaMeses < 1 ? "menos de 1 mês" : mediaMeses + (mediaMeses === 1 ? " mês" : " meses"));
      const perfilPronto = s.perfis.status === "ok" || s.perfis.status === "vazio";
      kpis(s4, [
        { rotulo: "Mulheres", valor: perfilPronto ? this.pct(mulheres, pf.length) : "—", nota: mulheres + " contrato(s) de pessoa física", cor: "DB2777" },
        { rotulo: "Homens", valor: perfilPronto ? this.pct(homens, pf.length) : "—", nota: homens + " contrato(s) de pessoa física", cor: "0EA5E9" },
        { rotulo: "Idade média", valor: perfilPronto && idadeMedia != null ? idadeMedia + " anos" : "—", nota: comIdade.length + " cliente(s) com nascimento", cor: "0F766E" },
        { rotulo: "Cancelamentos", valor: nTxt(canc.length), nota: this.pct(canc.length, linhas.length) + " do período · " + tempo + " até cancelar", cor: "B91C1C" }
      ]);
      const sexLabels = [];
      const sexVals = [];
      const sexCores = [];
      [["F", "Feminino", "DB2777"], ["M", "Masculino", "0EA5E9"], ["PJ", "Pessoa jurídica", "6366F1"], ["?", "Não informado", "94A3B8"]].forEach((par) => {
        const q = ativos.filter((x) => x.sexo === par[0]).length;
        if (!q) return;
        sexLabels.push(par[1]);
        sexVals.push(q);
        sexCores.push(par[2]);
      });
      const faixas = this.ordemFaixas().filter((f) => ativos.some((x) => x.faixa === f));
      grafico(s4, sexVals.length ? { tipo: tipo.doughnut, data: [{ name: "Sexo", labels: sexLabels, values: sexVals }], opt: { chartColors: sexCores, showPercent: true, showLegend: true, legendPos: "b" } } : null, { x: meio.esq, y: meio.y, w: meio.w, h: meio.h, titulo: "Vendas por sexo", vazio: "Sem sexo informado nos contratos ativos." });
      s4.addShape("roundRect", { x: meio.dir, y: meio.y, w: meio.wDir, h: meio.h, fill: { color: "FFFFFF" }, line: { color: "E2E8F0", pt: 1 }, rectRadius: 0.06 });
      s4.addText("Faixa etária", { x: meio.dir + 0.16, y: meio.y + 0.08, w: meio.wDir - 0.32, h: 0.26, fontFace: "Calibri", fontSize: 13, bold: true, color: "105436", margin: 0 });
      if (faixas.length) {
        const linhasFaixa = [[cab("Faixa"), cab("Contratos")]];
        faixas.forEach((f, i) => {
          const base = { fill: { color: i % 2 ? "F8FAFC" : "FFFFFF" } };
          linhasFaixa.push([cel(f, base), cel(nTxt(ativos.filter((x) => x.faixa === f).length), base)]);
        });
        tabela(s4, linhasFaixa, { x: meio.dir, y: meio.y, w: meio.wDir, h: meio.h, cols: [4.2, 1.89] });
      }
    }
    try {
      const arquivo = this.TITULO + " - " + nome.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
      await pptx.writeFile({ fileName: arquivo });
    } catch (e) {
      console.warn("[Budget] ppt", e);
      alert("Não foi possível gerar a apresentação.");
    }
  },

  /* ---------- aba Perfil da venda ---------- */
  setAba(aba) {
    if (this.state.aba === aba) return;
    this.state.aba = aba;
    this.render();
  },

  abasHtml() {
    const s = this.state;
    const aba = (id, rotulo, ic) => `<button type="button" role="tab" aria-selected="${s.aba === id}" class="ml-tab${s.aba === id ? " is-active" : ""}" onclick="${this.NOME}.setAba('${id}')"><i data-lucide="${ic}"></i> ${rotulo}</button>`;
    return `<div class="ml-tabs mkb-tabs" role="tablist">${aba("budget", "Budget", "wallet")}${aba("contratos", "Contratos", "file-text")}${aba("perfil", "Perfil da venda", "users")}</div>`;
  },

  /* ---------- aba Contratos: em dia, nada pago e entrada em aberto (possíveis cancelamentos) ---------- */
  setEscopoCtr(escopo) {
    if (this.state.ctrEscopo === escopo) return;
    this.state.ctrEscopo = escopo;
    this.render();
  },

  /** Contratos ativos (não cancelados, com saldo a pagar) do escopo escolhido, com a situação de pagamento. */
  contratosAtivos() {
    const s = this.state;
    const a = s.adimpl;
    if (s.ctrEscopo === "todos") return (a.contratos || []).filter((c) => c.pag.status === "adimplente" || c.pag.status === "inadimplente");
    const vistos = new Set();
    return s.vendas.filter((v) => v.situacao !== "Cancelado" && !vistos.has(v.id) && vistos.add(v.id))
      .map((v) => ({ ...v, pag: a.porVenda[v.id] || {} }))
      .filter((c) => c.pag.status === "adimplente" || c.pag.status === "inadimplente");
  },

  riscoDe(c) {
    const p = c.pag;
    const motivos = [];
    if (p.recebido < 0.01) motivos.push("nada");
    if (p.entrada && p.entrada.vencida > 0.009) motivos.push("entrada");
    return motivos;
  },

  FAIXAS_PAGO: [
    { id: "0", nome: "0% · nada pago", ok: (p) => p.recebido < 0.01 },
    { id: "10", nome: "Até 10%", ok: (p) => p.pctPago <= 10 },
    { id: "25", nome: "10% a 25%", ok: (p) => p.pctPago <= 25 },
    { id: "50", nome: "25% a 50%", ok: (p) => p.pctPago <= 50 },
    { id: "75", nome: "50% a 75%", ok: (p) => p.pctPago <= 75 },
    { id: "100", nome: "Acima de 75%", ok: () => true }
  ],

  faixaPago(p) {
    return this.FAIXAS_PAGO.find((f) => f.ok(p)).nome;
  },

  FAIXAS_ATRASO: ["1 a 30 dias", "31 a 60 dias", "61 a 90 dias", "Mais de 90 dias"],

  faixaAtraso(dias) {
    if (dias <= 30) return this.FAIXAS_ATRASO[0];
    if (dias <= 60) return this.FAIXAS_ATRASO[1];
    if (dias <= 90) return this.FAIXAS_ATRASO[2];
    return this.FAIXAS_ATRASO[3];
  },

  situacaoEntrada(p) {
    const e = p.entrada || {};
    if (!e.tem) return "Sem entrada identificada";
    if (e.vencida > 0.009) return "Entrada vencida";
    if (e.aberta > 0.009) return "Entrada a vencer";
    return "Entrada paga";
  },

  SEM_CONTRATO: "Nenhuma venda nem distrato deste empreendimento no período.",

  contratosHtml() {
    const s = this.state;
    const a = s.adimpl;
    if (!s.vendas.length && !s.distratos.length) {
      return `<div class="mkb-card mkb-vazio">${this.SEM_CONTRATO}</div>`;
    }
    if (a.status === "carregando" || a.status === "") {
      return `<div class="mkb-card mkb-perfil-aviso"><div class="spinner" style="width:18px;height:18px;border-width:3px;margin:0;"></div><span>Lendo o Contas a Receber para saber quem paga em dia…</span></div>`;
    }
    if (a.status === "erro") return `<div class="mkb-card" style="color:#b91c1c;">Não consegui ler o Contas a Receber deste empreendimento.</div>`;
    const todos = s.ctrEscopo === "todos";
    const nPeriodo = s.vendas.filter((v) => v.situacao !== "Cancelado").length;
    const nTodos = (a.contratos || []).length;
    const escopo = `<div class="mkb-chips" style="margin:0;">
        <button type="button" class="mkb-chip${todos ? "" : " is-on"}" onclick="${this.NOME}.setEscopoCtr('periodo')">Vendas do período <b>${nPeriodo}</b></button>
        <button type="button" class="mkb-chip${todos ? " is-on" : ""}" onclick="${this.NOME}.setEscopoCtr('todos')">Todos os contratos do empreendimento <b>${nTodos}</b></button>
      </div>`;
    const L = this.contratosAtivos();
    const listaContratos = this.secao("Contratos vendidos no período", "Emitidos e distratados no período. A coluna Alerta marca risco de distrato e, nos cancelados, quanto tempo o contrato durou.", `<div class="mkb-card">${this.vendasHtml()}</div>`);
    const emDia = L.filter((c) => c.pag.status === "adimplente");
    const atraso = L.filter((c) => c.pag.status === "inadimplente");
    const vencido = atraso.reduce((t, c) => t + (Number(c.pag.vencido) || 0), 0);
    const contas = this.resumo();
    const vendidos = contas.brutas;
    const cancelados = contas.distr;
    const liquidas = vendidos - cancelados;
    const fmtN = (n) => Number(n || 0).toLocaleString("pt-BR");
    const lotes = this.lotesDoEmpreendimento();
    const disponiveis = lotes.total ? lotes.total - liquidas : null;
    const subLotes = lotes.total
      ? `${fmtN(lotes.total)} lotes no empreendimento - ${fmtN(liquidas)} venda${liquidas === 1 ? "" : "s"} líquida${liquidas === 1 ? "" : "s"}`
      : (lotes.status === "lendo" ? "Lendo a posição de estoque…" : "Este empreendimento não tem lotes na posição de estoque");
    const pagamento = `
      <div class="mkb-kpis">
        ${this.kpi("Vendas líquidas", fmtN(liquidas), `${fmtN(vendidos)} vendidos - ${fmtN(cancelados)} já cancelado${cancelados === 1 ? "" : "s"} neste período`, "#f37021")}
        ${this.kpi("Pagamentos em dia", this.pct(emDia.length, L.length), `${emDia.length} contrato(s) sem parcela vencida`, "#105436")}
        ${this.kpi("Pagamentos em atraso", this.pct(atraso.length, L.length), `${atraso.length} contrato(s) · ${this.money(vencido)} já vencido`, atraso.length ? "#b91c1c" : "#105436")}
        ${this.kpi("Lotes disponíveis", disponiveis == null ? "—" : fmtN(disponiveis), subLotes, "#f37021")}
      </div>
      ${L.length ? `<div class="mkb-charts mkb-charts-2">
        <div class="mkb-card"><div class="mkb-card-h"><h3>Quanto do contrato já foi pago</h3><small>0% significa que nenhuma parcela entrou</small></div><div class="mkb-canvas mkb-canvas-curto"><canvas id="mkb-ch-ctr-pago"></canvas></div></div>
        <div class="mkb-card"><div class="mkb-card-h"><h3>Tempo em atraso</h3><small>A partir da parcela vencida mais antiga de cada contrato</small></div>
          <div class="mkb-tablewrap mkb-tablewrap-livre"><table class="mkb-table">
            <thead><tr><th>Faixa</th><th style="text-align:right;">Contratos</th></tr></thead>
            <tbody>${["Em dia"].concat(this.FAIXAS_ATRASO).map((nome) => {
              const q = nome === "Em dia" ? emDia.length : atraso.filter((c) => this.faixaAtraso(c.pag.dias || 0) === nome).length;
              return `<tr><td>${nome}</td><td style="text-align:right;">${fmtN(q)}</td></tr>`;
            }).join("")}</tbody>
          </table></div>
        </div>
      </div>` : `<div class="mkb-card"><p class="mkb-vazio" style="margin:0;">Nenhum contrato ativo com saldo a pagar ${todos ? "neste empreendimento" : "entre as vendas do período"}.</p></div>`}`;
    return `<div class="mkb-card mkb-ctr-top">
        ${escopo}
      </div>
      ${this.secao("Situação de pagamento", "Quem está em dia, quem está atrasado e quanto do contrato já entrou.", pagamento)}
      ${listaContratos}`;
  },

  desenharGraficosContratos() {
    if (typeof Chart === "undefined") return;
    const L = this.contratosAtivos();
    if (!L.length) return;
    const n = L.length;
    const legenda = { display: false };
    const pctTip = { callbacks: { label: (c) => `${c.raw} contrato(s) · ${this.pct(c.raw, n)}` } };
    const barras = (el, labels, data, cores, horizontal) => new Chart(el, {
      type: "bar",
      data: { labels, datasets: [{ data, backgroundColor: cores, borderRadius: 4 }] },
      options: {
        indexAxis: horizontal ? "y" : "x",
        responsive: true, maintainAspectRatio: false,
        layout: { padding: horizontal ? { right: 52 } : { top: 20 } },
        plugins: { legend: legenda, tooltip: pctTip },
        scales: horizontal
          ? { x: { beginAtZero: true, ticks: { precision: 0 } }, y: { ticks: { font: { size: 11 } } } }
          : { y: { beginAtZero: true, ticks: { precision: 0 } }, x: { ticks: { font: { size: 10 } } } }
      },
      plugins: [{
        id: "mkbRotulo",
        afterDatasetsDraw: (chart) => {
          const ctx = chart.ctx;
          ctx.save();
          ctx.font = "600 11px sans-serif";
          ctx.fillStyle = "#0f172a";
          chart.getDatasetMeta(0).data.forEach((bar, i) => {
            const v = data[i];
            if (!v) return;
            const txt = this.pct(v, n);
            if (horizontal) { ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillText(txt, bar.x + 6, bar.y); }
            else { ctx.textAlign = "center"; ctx.textBaseline = "bottom"; ctx.fillText(txt, bar.x, bar.y - 4); }
          });
          ctx.restore();
        }
      }]
    });
    const elP = document.getElementById("mkb-ch-ctr-pago");
    if (elP) {
      const nomes = this.FAIXAS_PAGO.map((f) => f.nome);
      const data = nomes.map((nm) => L.filter((c) => this.faixaPago(c.pag) === nm).length);
      this.charts.ctrPago = barras(elP, nomes, data, nomes.map((_, i) => (i === 0 ? "#b91c1c" : (i === 1 ? "#f37021" : "#105436"))), false);
    }
  },

  pct(n, d) {
    return d > 0 ? ((n / d) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%" : "—";
  },

  grupos(lista, chave, ordem) {
    const g = {};
    lista.forEach((x) => {
      const k = chave(x);
      const o = g[k] || (g[k] = { nome: k, total: 0, emDia: 0, atraso: 0, vencido: 0, cancelados: 0, valor: 0 });
      o.total += 1;
      o.valor += x.v.valor;
      if (x.cancelado) o.cancelados += 1;
      else if (x.pag === "inadimplente") { o.atraso += 1; o.vencido += x.vencido; }
      else if (x.pag === "adimplente" || x.pag === "quitado") o.emDia += 1;
    });
    return ordem.filter((k) => g[k]).map((k) => g[k]);
  },

  ordemFaixas() {
    return this.FAIXAS.concat(["Pessoa jurídica"]);
  },

  ordemSexos() {
    return ["Feminino", "Masculino", "Pessoa jurídica", "Não informado"];
  },

  linhaGrupoHtml(g) {
    const base = g.emDia + g.atraso;
    const p = base > 0 ? (g.atraso / base) * 100 : 0;
    const cor = p >= 20 ? "#b91c1c" : (p >= 10 ? "#f37021" : "#105436");
    return `<tr>
      <td>${this.esc(g.nome)}</td>
      <td style="text-align:right;">${g.total}</td>
      <td style="text-align:right;">${g.emDia}</td>
      <td style="text-align:right;">${g.atraso}</td>
      <td><div class="mkb-pbar"><div class="mkb-bar"><i style="width:${Math.min(100, p)}%;background:${cor};"></i></div><b style="color:${cor};">${base > 0 ? this.pct(g.atraso, base) : "—"}</b></div></td>
      <td style="text-align:right;">${g.vencido > 0 ? this.money(g.vencido) : "—"}</td>
    </tr>`;
  },

  perfilHtml() {
    const s = this.state;
    const L = this.linhasPerfil();
    const ativos = L.filter((x) => !x.cancelado);
    const canc = L.filter((x) => x.cancelado);
    if (!L.length) return `<div class="mkb-card mkb-vazio">${this.SEM_CONTRATO}</div>`;
    const carregando = [];
    if (s.adimpl.status === "carregando" || s.adimpl.status === "") carregando.push("Lendo o Contas a Receber para saber quem paga em dia…");
    if (s.perfis.status === "carregando" || s.perfis.status === "") carregando.push(`Lendo o cadastro dos clientes · ${s.perfis.feitos} de ${s.perfis.total}`);
    const aviso = carregando.length ? `<div class="mkb-card mkb-perfil-aviso"><div class="spinner" style="width:18px;height:18px;border-width:3px;margin:0;"></div><span id="mkb-perfil-prog">${this.esc(carregando[carregando.length - 1])}</span></div>` : "";
    const erros = [];
    if (s.adimpl.status === "erro") erros.push("Não consegui ler o Contas a Receber; a situação de pagamento ficou de fora.");
    if (s.perfis.status === "erro") erros.push("Não consegui ler o cadastro de parte dos clientes.");
    const pf = ativos.filter((x) => x.sexo === "F" || x.sexo === "M");
    const mulheres = pf.filter((x) => x.sexo === "F").length;
    const homens = pf.length - mulheres;
    const comIdade = ativos.filter((x) => x.idade != null);
    const idadeMedia = comIdade.length ? comIdade.reduce((t, x) => t + x.idade, 0) / comIdade.length : null;
    const comPag = ativos.filter((x) => ["adimplente", "inadimplente", "quitado"].includes(x.pag));
    const atraso = comPag.filter((x) => x.pag === "inadimplente");
    const vencido = atraso.reduce((t, x) => t + x.vencido, 0);
    const semTitulo = ativos.filter((x) => x.pag === "sem-titulo").length;
    const cancMeses = canc.filter((x) => x.meses != null);
    const mediaMeses = cancMeses.length ? Math.round(cancMeses.reduce((t, x) => t + x.meses, 0) / cancMeses.length) : null;
    const sexoNome = (x) => this.SEXOS[x.sexo] || "Não informado";
    const gSexo = this.grupos(ativos, sexoNome, this.ordemSexos());
    const gFaixa = this.grupos(ativos, (x) => x.faixa, this.ordemFaixas());
    const cSexo = this.grupos(L, sexoNome, this.ordemSexos());
    const cFaixa = this.grupos(L, (x) => x.faixa, this.ordemFaixas());
    const tabelaPag = `<div class="mkb-tablewrap mkb-tablewrap-livre"><table class="mkb-table mkb-table-perfil">
        <colgroup><col style="width:24%"><col style="width:11%"><col style="width:11%"><col style="width:11%"><col style="width:26%"><col style="width:17%"></colgroup>
        <thead><tr><th>Grupo</th><th style="text-align:right;">Contratos</th><th style="text-align:right;">Em dia</th><th style="text-align:right;">Em atraso</th><th>% em atraso</th><th style="text-align:right;">Vencido</th></tr></thead>
        <tbody>
          <tr class="mkb-grp"><td colspan="6">Por sexo</td></tr>${gSexo.map((g) => this.linhaGrupoHtml(g)).join("")}
          <tr class="mkb-grp"><td colspan="6">Por faixa etária (idade na data da venda)</td></tr>${gFaixa.map((g) => this.linhaGrupoHtml(g)).join("")}
        </tbody>
      </table></div>`;
    const taxa = (lista) => lista.map((g) => `<tr><td>${this.esc(g.nome)}</td><td style="text-align:right;">${g.cancelados}</td><td style="text-align:right;">${g.total}</td><td style="text-align:right;"><b style="color:${g.cancelados ? "#b91c1c" : "#64748b"};">${this.pct(g.cancelados, g.total)}</b></td></tr>`).join("");
    const quem = `
      <div class="mkb-kpis mkb-kpis-3">
        ${this.kpi("Mulheres", this.pct(mulheres, pf.length), `${mulheres} contrato(s) de pessoa física`, "#db2777")}
        ${this.kpi("Homens", this.pct(homens, pf.length), `${homens} contrato(s) de pessoa física`, "#0ea5e9")}
        ${this.kpi("Idade média na venda", idadeMedia != null ? Math.round(idadeMedia) + " anos" : "—", `${comIdade.length} cliente(s) com data de nascimento`, "#0f766e")}
      </div>
      <div class="mkb-card"><div class="mkb-card-h"><h3>Vendas por faixa etária</h3><small>Idade na data da venda · o número em cada cor é a quantidade, e o de cima é o total</small></div><div class="mkb-canvas mkb-canvas-alto"><canvas id="mkb-ch-faixa"></canvas></div></div>`;
    const pagando = `
      <div class="mkb-kpis mkb-kpis-2">
        ${this.kpi("Pagamentos em atraso", this.pct(atraso.length, comPag.length), `${atraso.length} de ${comPag.length} contrato(s) com parcela vencida${semTitulo ? ` · ${semTitulo} sem título no Contas a Receber` : ""}`, atraso.length ? "#b91c1c" : "#105436")}
        ${this.kpi("Valor vencido", this.money(vencido), "Soma das parcelas vencidas e ainda não pagas", "#f37021")}
      </div>
      <div class="mkb-card">
          <div class="mkb-card-h"><small>Em dia inclui quem já quitou · em atraso é quem tem parcela vencida</small></div>
        ${tabelaPag}
      </div>`;
    const cancelou = `
      <div class="mkb-kpis mkb-kpis-2">
        ${this.kpi("Cancelamentos", canc.length.toLocaleString("pt-BR"), this.pct(canc.length, L.length) + " dos contratos do período", "#b91c1c")}
        ${this.kpi("Tempo até cancelar", mediaMeses == null ? "—" : (mediaMeses < 1 ? "menos de 1 mês" : mediaMeses + (mediaMeses === 1 ? " mês" : " meses")), "Média de meses entre a venda e o cancelamento", "#64748b")}
      </div>
      ${canc.length ? `<div class="mkb-par mkb-par-pag mkb-par-canc">
      <div class="mkb-card">
          <div class="mkb-card-h"><h3>Perfil de quem cancelou</h3><small>Taxa = cancelados do grupo ÷ contratos do grupo no período</small></div>
          <div class="mkb-canvas mkb-canvas-alto"><canvas id="mkb-ch-canc"></canvas></div>
        </div>
        <div class="mkb-card">
          <div class="mkb-tablewrap mkb-tablewrap-livre"><table class="mkb-table mkb-table-perfil">
            <colgroup><col style="width:40%"><col style="width:20%"><col style="width:20%"><col style="width:20%"></colgroup>
            <thead><tr><th>Grupo</th><th style="text-align:right;">Cancelados</th><th style="text-align:right;">Contratos</th><th style="text-align:right;">Taxa</th></tr></thead>
            <tbody>
              <tr class="mkb-grp"><td colspan="4">Por sexo</td></tr>${taxa(cSexo)}
              <tr class="mkb-grp"><td colspan="4">Por faixa etária</td></tr>${taxa(cFaixa)}
            </tbody>
          </table></div>
        </div>
      </div>` : `<div class="mkb-card"><p class="mkb-muted" style="margin:0;">Nenhum cancelamento deste empreendimento no período.</p></div>`}`;
    return `${aviso}
      ${erros.length ? `<div class="mkb-card" style="color:#b91c1c;font-size:0.82rem;">${erros.map((e) => this.esc(e)).join("<br>")}</div>` : ""}
      ${this.secao("Quem comprou", "Sexo e idade dos clientes dos contratos que continuam ativos.", quem)}
      ${this.secao("Quem está pagando", "Dos contratos ativos, quem segue em dia e quem já tem parcela vencida.", pagando)}
      ${this.secao("Quem cancelou", "Distratos do período e quanto tempo o contrato durou antes do cancelamento.", cancelou)}`;
  },

  /** Escreve a quantidade em cada pedaço do gráfico, para não depender do mouse. */
  pluginNumeros() {
    return {
      id: "mkbNumeros",
      afterDatasetsDraw: (chart) => {
        const ctx = chart.ctx;
        const tipo = chart.config.type;
        ctx.save();
        ctx.font = "700 11px sans-serif";
        ctx.textAlign = "center";
        if (tipo === "doughnut") {
          const ds = chart.data.datasets[0];
          const meta = chart.getDatasetMeta(0);
          ctx.textBaseline = "middle";
          ctx.fillStyle = "#fff";
          meta.data.forEach((arc, i) => {
            const v = Number(ds.data[i]) || 0;
            if (!v || Math.abs(arc.endAngle - arc.startAngle) < 0.35) return;
            const p = arc.tooltipPosition();
            ctx.fillText(String(v), p.x, p.y);
          });
          ctx.restore();
          return;
        }
        const totais = chart.data.labels.map(() => 0);
        chart.data.datasets.forEach((ds, di) => {
          const meta = chart.getDatasetMeta(di);
          if (meta.hidden) return;
          meta.data.forEach((bar, i) => {
            const v = Number(ds.data[i]) || 0;
            if (!v) return;
            totais[i] += v;
            const altura = Math.abs((bar.base != null ? bar.base : bar.y) - bar.y);
            if (altura < 16) return;
            ctx.fillStyle = "#fff";
            ctx.textBaseline = "middle";
            ctx.fillText(String(v), bar.x, ((bar.base != null ? bar.base : bar.y) + bar.y) / 2);
          });
        });
        if (chart.data.datasets.length > 1) {
          ctx.fillStyle = "#0f172a";
          ctx.textBaseline = "bottom";
          chart.getDatasetMeta(0).data.forEach((bar, i) => {
            if (!totais[i]) return;
            const topo = Math.min(...chart.data.datasets.map((_, di) => {
              const meta = chart.getDatasetMeta(di);
              return meta.hidden || !meta.data[i] ? Infinity : meta.data[i].y;
            }));
            ctx.fillText(String(totais[i]), bar.x, topo - 2);
          });
        }
        ctx.restore();
      }
    };
  },

  desenharGraficosPerfil() {
    if (typeof Chart === "undefined") return;
    const L = this.linhasPerfil();
    const ativos = L.filter((x) => !x.cancelado);
    const canc = L.filter((x) => x.cancelado);
    const corSexo = { F: "#db2777", M: "#0ea5e9", PJ: "#f37021", "?": "#cbd5e1" };
    const legenda = { position: "bottom", labels: { boxWidth: 10, font: { size: 11 }, padding: 12 } };
    const eixoX = { stacked: true, ticks: { font: { size: 11 }, maxRotation: 0, minRotation: 0, autoSkip: false } };
    const eixoY = { stacked: true, beginAtZero: true, ticks: { precision: 0 }, grace: "12%" };
    const numeros = this.pluginNumeros();
    const faixas = this.ordemFaixas().filter((f) => ativos.some((x) => x.faixa === f));
    const elF = document.getElementById("mkb-ch-faixa");
    if (elF) {
      const ks = ["F", "M", "PJ", "?"].filter((k) => ativos.some((x) => x.sexo === k));
      this.charts.faixa = new Chart(elF, {
        type: "bar",
        data: { labels: faixas, datasets: ks.map((k) => ({ label: this.SEXOS[k], data: faixas.map((f) => ativos.filter((x) => x.faixa === f && x.sexo === k).length), backgroundColor: corSexo[k], stack: "s" })) },
        options: { responsive: true, maintainAspectRatio: false, layout: { padding: { top: 16 } }, plugins: { legend: legenda }, scales: { x: eixoX, y: eixoY } },
        plugins: [numeros]
      });
    }
    const elC = document.getElementById("mkb-ch-canc");
    if (elC && canc.length) {
      const tabela = document.querySelector("#" + this.ROOT + " .mkb-par-canc .mkb-tablewrap-livre");
      const box = elC.parentElement;
      if (tabela && box) {
        const h = Math.round(tabela.getBoundingClientRect().height);
        if (h > 160) box.style.height = h + "px";
      }
      const fx = this.ordemFaixas().filter((f) => canc.some((x) => x.faixa === f));
      const ks = ["F", "M", "PJ", "?"].filter((k) => canc.some((x) => x.sexo === k));
      this.charts.canc = new Chart(elC, {
        type: "bar",
        data: { labels: fx, datasets: ks.map((k) => ({ label: this.SEXOS[k], data: fx.map((f) => canc.filter((x) => x.faixa === f && x.sexo === k).length), backgroundColor: corSexo[k], stack: "c" })) },
        options: { responsive: true, maintainAspectRatio: false, layout: { padding: { top: 16 } }, plugins: { legend: legenda }, scales: { x: eixoX, y: eixoY } },
        plugins: [numeros]
      });
    }
  },

  empreendimentoItens() {
    let lista = this.empreendimentos();
    const ids = this.idsComVerba();
    lista = lista.filter((c) => ids.has(String(c.id)));
    const sel = String(this.state.ccId || "");
    if (sel && !lista.some((c) => String(c.id) === sel)) {
      const atual = this.state.costCenters.find((c) => String(c.id) === sel);
      if (atual) lista = [atual].concat(lista);
    }
    return lista.map((c) => ({ id: String(c.id), name: String(c.name || c.nome || "").toUpperCase(), label: this.ccLabel(c) }));
  },

  empFiltroOpts() {
    return {
      id: "mkb-emp",
      label: "Empreendimento",
      items: this.empreendimentoItens(),
      selectedIds: this.state.ccId ? [String(this.state.ccId)] : [],
      open: !!this.state.ccOpen,
      query: this.state.ccQuery || "",
      emptyMeansAll: false,
      single: true,
      nouns: {
        singular: "empreendimento",
        plural: "empreendimentos",
        none: "Nenhum empreendimento",
        noMatch: "Nenhum empreendimento com verba cadastrada."
      }
    };
  },

  pintarEmpreendimento() {
    const slot = document.getElementById("mkb-emp-slot");
    if (!slot || !window.MlEmpresaFilter) return;
    const opts = this.empFiltroOpts();
    const lista = document.getElementById("mkb-emp-list");
    const top = lista ? lista.scrollTop : 0;
    slot.innerHTML = MlEmpresaFilter.html(opts);
    const nova = document.getElementById("mkb-emp-list");
    if (nova && top) nova.scrollTop = top;
    if (!this.state.ccId) {
      const rotulo = slot.querySelector(".ml-emp-filter-btn span");
      if (rotulo) rotulo.textContent = opts.items.length ? "Selecione o empreendimento" : "Nenhum empreendimento com verba cadastrada";
    }
    if (window.lucide) lucide.createIcons();
    if (opts.open) {
      const q = document.getElementById("mkb-emp-search");
      if (q) q.focus();
    }
  },

  bindEmpreendimento() {
    if (!window.MlEmpresaFilter || this._empFiltro) return;
    this._empFiltro = true;
    const self = this;
    MlEmpresaFilter.bind("mkb-emp", {
      toggleOpen() {
        if (self.state.loading) return;
        self.state.ccOpen = !self.state.ccOpen;
        if (self.state.ccOpen) self.state.ccQuery = "";
        self.pintarEmpreendimento();
      },
      close() {
        if (!self.state.ccOpen) return;
        self.state.ccOpen = false;
        self.state.ccQuery = "";
        self.pintarEmpreendimento();
      },
      setQuery(q) {
        self.state.ccQuery = q || "";
        const box = document.getElementById("mkb-emp-list");
        if (box && window.MlEmpresaFilter) box.innerHTML = MlEmpresaFilter.listHtml(self.empFiltroOpts());
      },
      toggleId(itemId, on) {
        const next = on ? String(itemId) : "";
        self.state.ccOpen = false;
        self.state.ccQuery = "";
        if (next === String(self.state.ccId || "")) {
          self.pintarEmpreendimento();
          return;
        }
        self.state.ccId = next;
        self.aplicarFiltroConsulta();
      },
      selectAll() {},
      selectNone() {
        self.state.ccId = "";
        self.state.ccOpen = false;
        self.aplicarFiltroConsulta();
      }
    });
  },

  render() {
    const root = document.getElementById(this.ROOT);
    if (!root) return;
    // 13/12/2026: a outra instância (MKT/Comercial) usa os mesmos ids; esvazia a raiz dela (repinta ao abrir).
    const outra = document.getElementById(this.ROOT_OUTRO);
    if (outra && outra.innerHTML) outra.innerHTML = "";
    const s = this.state;
    const cc = this.ccAtual();
    const corpo = s.loading
      ? `<div class="mkb-card mkb-load"><div class="loading-spinner"></div><p id="mkb-progress">${this.esc(s.progress)}</p><div class="mkb-load-track"><div id="mkb-progress-bar" style="width:${Math.round((s.progressRatio || 0) * 100)}%"></div></div></div>`
      : (s.error ? `<div class="mkb-card" style="color:#b91c1c;">${this.esc(s.error)}</div>`
        : (s.consultado ? this.abasHtml() + (s.aba === "perfil" ? this.perfilHtml() : (s.aba === "contratos" ? this.contratosHtml() : this.resultadoHtml()))
          : `<div class="mkb-card mkb-vazio">Escolha o empreendimento e o período e clique em <strong>Consultar</strong>. A verba é o VGV × o % de ${this.ROT} do centro de custo (Financeiro › Centros de custo). Os centros de custo que compõem os gastos ficam em <a href="#" onclick="event.preventDefault();${this.NOME}.abrirConfig()">Configurações</a>.</div>`));
    this.destruirGraficos();
    root.innerHTML = `
      <style>
        #${this.ROOT} .mkb-wrap { padding:8px 4px 24px; }
        #${this.ROOT} .mkb-head { background:#105436; padding:16px 20px; border-radius:12px 12px 0 0; display:flex; align-items:center; gap:12px; color:#fff; }
        #${this.ROOT} .mkb-head-ic { width:36px; height:36px; background:rgba(255,255,255,0.2); border-radius:8px; display:flex; align-items:center; justify-content:center; }
        #${this.ROOT} .mkb-body { background:#f8fafc; border:1px solid #e2e8f0; border-top:none; padding:16px; border-radius:0 0 12px 12px; display:flex; flex-direction:column; gap:14px; }
        #${this.ROOT} .mkb-card { background:#fff; border:1px solid #e2e8f0; border-radius:10px; padding:14px 16px; }
        #${this.ROOT} .mkb-load { display:flex; flex-direction:column; align-items:center; gap:14px; padding:40px 24px; color:#64748b; text-align:center; }
        #${this.ROOT} .mkb-load p { margin:0; font-size:0.9rem; }
        #${this.ROOT} .mkb-load-track { width:100%; max-width:420px; height:8px; background:#e2e8f0; border-radius:99px; overflow:hidden; }
        #${this.ROOT} .mkb-load-bar, #${this.ROOT} #mkb-progress-bar { height:100%; background:#105436; border-radius:99px; transition:width 0.25s linear; }
        #${this.ROOT} .mkb-card-h { display:flex; align-items:baseline; justify-content:space-between; gap:10px; flex-wrap:wrap; margin-bottom:10px; }
        #${this.ROOT} .mkb-card-h h3 { margin:0; font-size:0.95rem; color:#105436; }
        #${this.ROOT} .mkb-card-h small, #${this.ROOT} .mkb-muted { color:#64748b; font-size:0.75rem; font-weight:400; }
        #${this.ROOT} .mkb-filtros { display:flex; gap:12px; align-items:flex-end; flex-wrap:wrap; }
        #${this.ROOT} .mkb-filtros label { display:block; font-size:0.72rem; font-weight:700; color:#475569; text-transform:uppercase; margin-bottom:4px; }
        #${this.ROOT} .mkb-filtros input:not([type="checkbox"]):not([type="radio"]), #${this.ROOT} .mkb-filtros select { height:38px; padding:0 10px; border:1px solid #cbd5e1; border-radius:8px; font:inherit; font-size:0.85rem; box-sizing:border-box; background:#fff; }
        #${this.ROOT} .mkb-filtros .ml-emp-filter-item { display:flex; align-items:center; gap:10px; }
        #${this.ROOT} .mkb-filtros .ml-emp-filter-item input { width:16px; height:16px; min-height:16px; margin:0; padding:0; flex:0 0 16px; accent-color:#105436; }
        #${this.ROOT} .mkb-filtros .mkb-f-cc { flex:1 1 420px; min-width:min(100%, 320px); }
        #${this.ROOT} .mkb-f-cc .ml-emp-filter { width:100%; max-width:none; min-width:0; flex:1 1 auto; }
        #${this.ROOT} .mkb-config { display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:16px; }
        #${this.ROOT} .mkb-cfg-item span { display:block; font-size:0.72rem; font-weight:700; color:#64748b; text-transform:uppercase; }
        #${this.ROOT} .mkb-cfg-item strong { display:block; font-size:1.35rem; color:#0f172a; margin-top:4px; }
        #${this.ROOT} .mkb-cfg-item small { display:block; color:#64748b; font-size:0.72rem; margin-top:4px; }
        #${this.ROOT} .mkb-verba strong { color:#105436; }
        #${this.ROOT} .mkb-pct { display:flex; align-items:center; gap:6px; margin-top:4px; }
        #${this.ROOT} .mkb-pct input { width:90px; height:38px; padding:0 10px; border:1px solid #cbd5e1; border-radius:8px; font-size:1rem; font-weight:700; text-align:right; }
        #${this.ROOT} .mkb-pct em { font-style:normal; font-weight:700; color:#475569; }
        #${this.ROOT} .mkb-pct .btn { height:38px; }
        #${this.ROOT} .mkb-sec { display:flex; flex-direction:column; gap:12px; }
        #${this.ROOT} .mkb-sec-h h3 { margin:0; color:#105436; font-size:1rem; display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
        #${this.ROOT} .mkb-sec-h small { display:block; color:#64748b; font-size:0.78rem; margin-top:2px; font-weight:400; }
        #${this.ROOT} .mkb-qtd { display:inline-flex; align-items:center; justify-content:center; min-width:1.7rem; height:1.7rem; padding:0 8px; border-radius:999px; background:#b91c1c; color:#fff; font-size:0.95rem; }
        #${this.ROOT} .mkb-kpis { display:grid; grid-template-columns:repeat(4, minmax(0,1fr)); gap:12px; }
        #${this.ROOT} .mkb-kpis.mkb-kpis-2 { width:100%; grid-template-columns:repeat(2, minmax(0,1fr)); }
        #${this.ROOT} .mkb-kpis.mkb-kpis-3 { width:100%; grid-template-columns:repeat(3, minmax(0,1fr)); }
        #${this.ROOT} .mkb-par { display:grid; grid-template-columns:1fr 1fr; gap:14px; align-items:stretch; }
        #${this.ROOT} .mkb-par-pag > .mkb-card { display:flex; flex-direction:column; min-width:0; min-height:0; }
        #${this.ROOT} .mkb-par-pag .mkb-canvas-alto { flex:1 1 auto; height:auto; min-height:0; }
        #${this.ROOT} .mkb-tablewrap.mkb-tablewrap-livre { max-height:none; overflow:visible; }
        #${this.ROOT} .mkb-tablewrap.mkb-tablewrap-livre .mkb-table { min-width:0; width:100%; }
        #${this.ROOT} .mkb-par-sexo { grid-template-columns:minmax(280px, 0.85fr) minmax(0, 1.4fr); }
        #${this.ROOT} .mkb-canvas-alto { height:340px; }
        #${this.ROOT} .mkb-kpi { background:#fff; border:1px solid #e2e8f0; border-top:4px solid #105436; border-radius:10px; padding:12px 14px; min-width:0; }
        #${this.ROOT} .mkb-kpi span { display:block; font-size:0.7rem; font-weight:700; color:#64748b; text-transform:uppercase; letter-spacing:0.3px; }
        #${this.ROOT} .mkb-kpi strong { display:block; font-size:1.2rem; color:#0f172a; margin-top:4px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
        #${this.ROOT} .mkb-kpi small { display:block; font-size:0.72rem; color:#64748b; margin-top:2px; }
        #${this.ROOT} .mkb-bar { height:6px; background:#e2e8f0; border-radius:999px; overflow:hidden; margin-top:8px; }
        #${this.ROOT} .mkb-bar i { display:block; height:100%; }
        #${this.ROOT} .mkb-nota { margin:0; font-size:0.8rem; color:#475569; }
        #${this.ROOT} .mkb-cats-row { display:flex; align-items:center; justify-content:space-between; gap:16px; flex-wrap:wrap; }
        #${this.ROOT} .mkb-cats-tit h3 { margin:0; font-size:0.95rem; color:#105436; }
        #${this.ROOT} .mkb-cats-tit small { color:#64748b; font-size:0.75rem; }
        #${this.ROOT} .mkb-cats-dir { display:flex; align-items:center; gap:12px; flex-wrap:wrap; justify-content:flex-end; }
        #${this.ROOT} .mkb-cats-aviso { color:#b91c1c; font-size:0.78rem; font-weight:700; }
        #${this.ROOT} .mkb-cats-row .ml-emp-filter { width:360px; max-width:100%; }
        #${this.ROOT} .mkb-cats-row .ml-emp-filter-label { display:none; }
        #${this.ROOT} .mkb-cats-row .ml-emp-filter-btn { height:38px; min-height:38px; }
        #${this.ROOT} .mkb-cats-row .ml-emp-filter-list { max-height:300px; }
        #${this.ROOT} tr.mkb-click { cursor:pointer; }
        #${this.ROOT} tr.mkb-click:hover td { background:#e7f6ee; }
        #${this.ROOT} .mkb-charts { display:grid; grid-template-columns:2fr 1fr; gap:14px; }
        #${this.ROOT} .mkb-canvas { position:relative; height:260px; }
        #${this.ROOT} .mkb-canvas-curto { height:190px; }
        #${this.ROOT} .mkb-chart-full { grid-column:1 / -1; }
        #${this.ROOT} .mkb-gkpis { display:grid; grid-template-columns:repeat(4, minmax(0,1fr)); gap:12px; margin-bottom:12px; }
        #${this.ROOT} .mkb-gkpi { text-align:left; background:#fff; border:1px solid #e2e8f0; border-top:4px solid #105436; border-radius:10px; padding:12px 14px; min-height:96px; cursor:pointer; font:inherit; }
        #${this.ROOT} .mkb-gkpi:hover { background:#f8fafc; }
        #${this.ROOT} .mkb-gkpi.is-on { background:#f0fdf4; box-shadow:inset 0 0 0 1px #105436; }
        #${this.ROOT} .mkb-gkpi span { display:block; font-size:0.7rem; font-weight:700; color:#64748b; text-transform:uppercase; letter-spacing:0.3px; }
        #${this.ROOT} .mkb-gkpi strong { display:block; font-size:1.35rem; color:#0f172a; margin-top:2px; line-height:1.15; }
        #${this.ROOT} .mkb-gkpi small { display:block; font-size:0.85rem; font-weight:700; color:#105436; margin-top:4px; }
        #${this.ROOT} .mkb-gastos-filtros { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto; gap:12px; align-items:end; margin-bottom:12px; }
        #${this.ROOT} .mkb-filtro { width:auto; min-width:0; position:relative; z-index:5; }
        #${this.ROOT} .mkb-filtro .ml-emp-filter { width:100%; max-width:none; }
        #${this.ROOT} .mkb-filtro .ml-emp-filter-btn,
        #${this.ROOT} .mkb-gastos-filtros .btn-excel, #${this.ROOT} .mkb-gastos-filtros .btn-outline { height:38px; min-height:38px; box-sizing:border-box; white-space:nowrap; }
        #${this.ROOT} .mkb-gastos-btns { display:flex; gap:8px; align-items:end; }
        #${this.ROOT} .mkb-filtro .ml-emp-filter-list { max-height:280px; }
        #${this.ROOT} .mkb-sel-val { display:flex; flex-direction:column; align-items:flex-end; justify-content:center; gap:1px; min-width:190px; min-height:58px; padding:6px 14px; background:#fff; border:1px solid #e2e8f0; border-top:3px solid #105436; border-radius:10px; box-sizing:border-box; }
        #${this.ROOT} .mkb-sel-val span { font-size:0.68rem; font-weight:700; color:#64748b; text-transform:uppercase; letter-spacing:0.02em; }
        #${this.ROOT} .mkb-sel-val strong { color:#105436; font-size:1.25rem; line-height:1.15; }
        #${this.ROOT} .mkb-sel-val small, #${this.ROOT} .mkb-sel-val em { color:#64748b; font-size:0.72rem; font-style:normal; }
        #${this.ROOT} .mkb-chips { display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px; }
        #${this.ROOT} .mkb-chip { height:32px; padding:0 12px; border-radius:8px; border:1px solid #cbd5e1; background:#fff; color:#334155; font-size:0.8rem; font-weight:600; cursor:pointer; }
        #${this.ROOT} .mkb-chip.is-on { background:#105436; border-color:#105436; color:#fff; }
        #${this.ROOT} .mkb-tablewrap { max-height:52vh; overflow:auto; }
        #${this.ROOT} .mkb-table { width:100%; min-width:900px; border-collapse:collapse; table-layout:fixed; font-size:0.82rem; }
        #${this.ROOT} .mkb-table thead th { position:sticky; top:0; background:#1b8253; color:#fff; padding:10px; text-align:left; font-weight:600; z-index:1; }
        #${this.ROOT} .mkb-table td { padding:9px 10px; border-bottom:1px solid #e2e8f0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        #${this.ROOT} .mkb-table tbody tr:nth-child(even) { background:#f8faf9; }
        #${this.ROOT} .mkb-st { display:inline-block; padding:2px 8px; border-radius:999px; font-size:0.72rem; font-weight:700; }
        #${this.ROOT} .mkb-st-realizado { background:#dcfce7; color:#105436; }
        #${this.ROOT} .mkb-st-comprometido { background:#ffedd5; color:#c2410c; }
        #${this.ROOT} .mkb-st-previsao { background:#e2e8f0; color:#334155; }
        #${this.ROOT} .mkb-st-previsao_vencida { background:#fee2e2; color:#9a3412; }
        #${this.ROOT} .mkb-st-cancel { background:#fee2e2; color:#b91c1c; }
        #${this.ROOT} .mkb-vazio { text-align:center; color:#64748b; padding:24px; }
        #${this.ROOT} .mkb-tabs { margin-bottom:-4px; }
        #${this.ROOT} .mkb-atraso { color:#b91c1c; font-weight:700; }
        #${this.ROOT} .mkb-atraso small { color:#c2410c; font-weight:600; }
        #${this.ROOT} .mkb-perfil-aviso { display:flex; align-items:center; gap:10px; color:#475569; font-size:0.82rem; padding:10px 16px; }
        #${this.ROOT} .mkb-charts-3 { grid-template-columns:repeat(3, minmax(0,1fr)); }
        #${this.ROOT} .mkb-charts-2 { grid-template-columns:repeat(2, minmax(0,1fr)); }
        #${this.ROOT} .mkb-ctr-top { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; padding:10px 16px; }
        #${this.ROOT} .mkb-table td.mkb-tags { white-space:normal; }
        #${this.ROOT} .mkb-table td.mkb-alerta { white-space:normal; line-height:1.35; color:#7f1d1d; }
        #${this.ROOT} .mkb-table td.mkb-alerta-dias { color:#475569; }
        #${this.ROOT} .mkb-table td.mkb-motivo { white-space:nowrap; overflow:visible; text-overflow:clip; }
        #${this.ROOT} .mkb-table td.mkb-motivo .mkb-st { white-space:nowrap; }
        #${this.ROOT} .mkb-table td.mkb-tags .mkb-st { margin:1px 0; }
        #${this.ROOT} .mkb-table-perfil { min-width:640px; }
        #${this.ROOT} .mkb-grp td { background:#e7f6ee !important; color:#105436; font-weight:700; font-size:0.76rem; text-transform:uppercase; }
        #${this.ROOT} .mkb-pbar { display:flex; align-items:center; gap:8px; }
        #${this.ROOT} .mkb-pbar .mkb-bar { flex:1; margin-top:0; }
        #${this.ROOT} .mkb-pbar b { min-width:48px; text-align:right; font-size:0.78rem; }
        #${this.ROOT} .mkb-canc { display:grid; grid-template-columns:1fr 1fr; gap:14px; align-items:stretch; }
        #${this.ROOT} .mkb-canc .mkb-canvas { height:auto; min-height:0; }
        #${this.ROOT} .mkb-canc .mkb-table { min-width:0; }
        @media (max-width: 1100px) {
          #${this.ROOT} .mkb-charts-3, #${this.ROOT} .mkb-charts-2, #${this.ROOT} .mkb-canc, #${this.ROOT} .mkb-par, #${this.ROOT} .mkb-par-sexo { grid-template-columns:1fr; }
          #${this.ROOT} .mkb-kpis, #${this.ROOT} .mkb-kpis.mkb-kpis-3, #${this.ROOT} .mkb-kpis.mkb-kpis-2, #${this.ROOT} .mkb-gkpis { grid-template-columns:1fr; }
          #${this.ROOT} .mkb-gastos-filtros { grid-template-columns:1fr; }
          #${this.ROOT} .mkb-charts, #${this.ROOT} .mkb-config { grid-template-columns:1fr; }
        }
      </style>
      <div class="mkb-wrap">
        <div class="mkb-head">
          <div class="mkb-head-ic"><i data-lucide="wallet" style="width:18px;height:18px;color:#fff;"></i></div>
          <div>
            <div style="font-weight:800;font-size:1.05rem;">${this.TITULO}</div>
            <div style="font-size:0.8rem;opacity:0.85;">Verba pelo VGV da obra · gastos realizados e comprometidos · custo por unidade vendida</div>
          </div>
        </div>
        <div class="mkb-body">
          <div class="mkb-card mkb-filtros">
            <div class="mkb-f-cc" id="mkb-emp-slot"></div>
            <div>
              <label for="mkb-de">De (baixa)</label>
              <input id="mkb-de" type="date" value="${this.esc(s.startDate)}" ${s.loading ? "disabled" : ""} onchange="${this.NOME}.onField('startDate', this.value)">
            </div>
            <div>
              <label for="mkb-ate">Até</label>
              <input id="mkb-ate" type="date" value="${this.esc(s.endDate)}" ${s.loading ? "disabled" : ""} onchange="${this.NOME}.onField('endDate', this.value)">
            </div>
            <button type="button" class="btn btn-primary" ${s.loading ? "disabled" : ""} onclick="${this.NOME}.consultar()"
              style="height:38px;width:140px;justify-content:center;display:inline-flex;align-items:center;gap:6px;">
              <i data-lucide="search" style="width:14px;"></i> Consultar
            </button>
            <button type="button" class="btn btn-ppt" ${s.consultado && !s.loading && !s.error ? "" : "disabled"} onclick="${this.NOME}.exportarPpt()" title="Exportar a apresentação: capa, budget, contratos e perfil da venda" style="height:38px;">
              <i data-lucide="download" style="width:14px;height:14px;"></i> Exportar em PPT
            </button>
          </div>
          ${corpo}
        </div>
      </div>`;
    if (window.lucide) lucide.createIcons();
    this.bindEmpreendimento();
    this.pintarEmpreendimento();
    this.bindCatFiltro();
    this.bindGastoFiltros();
    if (s.consultado && !s.loading && !s.error) {
      if (s.aba === "perfil") this.desenharGraficosPerfil();
      else if (s.aba === "contratos") this.desenharGraficosContratos();
      else this.desenharGraficos();
    }
  },

  destruirGraficos() {
    Object.keys(this.charts).forEach((k) => {
      try { this.charts[k].destroy(); } catch (e) {}
    });
    this.charts = {};
  },

  desenharGraficos() {
    if (typeof Chart === "undefined") return;
    const r = this.resumo();
    const meses = this.meses();
    const rot = meses.map((m) => ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][Number(m.slice(5)) - 1] + "/" + m.slice(2, 4));
    const porMes = (st) => meses.map((m) => r.rows.filter((x) => x.status === st && String(x.data).slice(0, 7) === m).reduce((t, x) => t + x.valor, 0));
    const real = porMes("realizado");
    const prev = porMes("previsao").map((v, i) => v + porMes("previsao_vencida")[i]);
    const comp = porMes("comprometido");
    let acc = 0;
    const acum = meses.map((_, i) => (acc += real[i] + comp[i] + prev[i]));
    const tick = { callback: (v) => this.moneyShort(v) };
    const tip = { callbacks: { label: (c) => `${c.dataset.label}: ${this.money(c.parsed.y != null ? c.parsed.y : c.parsed)}` } };
    const elMes = document.getElementById("mkb-ch-mes");
    if (elMes) {
      const ds = [
        { type: "bar", label: "Realizado", data: real, backgroundColor: "#105436", stack: "g", order: 2 },
        { type: "bar", label: "Comprometido", data: comp, backgroundColor: "#f37021", stack: "g", order: 2 },
        { type: "bar", label: "Previsão", data: prev, backgroundColor: "#64748b", stack: "g", order: 2 },
        { type: "line", label: "Acumulado", data: acum, borderColor: "#0ea5e9", backgroundColor: "#0ea5e9", tension: 0.25, pointRadius: 2, order: 1 }
      ];
      if (r.verba > 0) ds.push({ type: "line", label: "Verba", data: meses.map(() => r.verba), borderColor: "#b91c1c", borderDash: [6, 4], pointRadius: 0, order: 0 });
      this.charts.mes = new Chart(elMes, {
        data: { labels: rot, datasets: ds },
        options: { responsive: true, maintainAspectRatio: false, plugins: { tooltip: tip, legend: { position: "bottom" } }, scales: { x: { stacked: true }, y: { stacked: false, beginAtZero: true, ticks: tick } } }
      });
    }
    const elV = document.getElementById("mkb-ch-vendas");
    if (elV) {
      const s = this.state;
      const vend = meses.map((m) => s.vendas.filter((v) => v.data.slice(0, 7) === m).reduce((t, v) => t + v.unidades, 0));
      const dist = meses.map((m) => s.distratos.filter((v) => (v.dataCancel || v.data).slice(0, 7) === m).reduce((t, v) => t + v.unidades, 0));
      const cac = this.serieCustoUnidade(meses, real, vend, dist);
      this.charts.vendas = new Chart(elV, {
        data: {
          labels: rot,
          datasets: [
            { type: "bar", label: "Unidades vendidas", data: vend, backgroundColor: "#f37021", yAxisID: "u", order: 2 },
            { type: "bar", label: "Distratos", data: dist, backgroundColor: "#fca5a5", yAxisID: "u", order: 2 },
            { type: "line", label: "Custo por unidade (acumulado)", data: cac, borderColor: "#105436", backgroundColor: "#105436", tension: 0.25, pointRadius: 2, spanGaps: true, yAxisID: "cac", order: 1 }
          ]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { position: "bottom" }, tooltip: { callbacks: { label: (c) => c.dataset.yAxisID === "cac" ? `${c.dataset.label}: ${this.money(c.parsed.y)}` : `${c.dataset.label}: ${c.parsed.y}` } } },
          scales: {
            u: { type: "linear", position: "left", min: 0, ticks: { precision: 0 } },
            cac: { type: "linear", position: "right", min: 0, grid: { drawOnChartArea: false }, ticks: tick }
          }
        }
      });
    }
  }
};

window.MarketingBudgetApp = MarketingBudgetApp;

/* Marketing · Configurações
   Por empreendimento: % do VGV para marketing e quais centros de custo compõem os gastos de marketing da obra.
   Grava em marketing_budget_config/{empreendimento} = { pct, ccs }. */
const MarketingConfigApp = {
  FILTRO_ID: "mkc-ccs",
  OBRA_ID: "mkc-obra",

  state: {
    ccId: "",
    pct: "",
    ccs: [],
    open: false,
    query: "",
    obraOpen: false,
    obraQuery: "",
    lista: {},
    carregando: false,
    salvando: false,
    obra: null,
    salvoEm: ""
  },

  NOME: "MarketingConfigApp",
  ROOT: "marketing-config-root",
  ROOT_OUTRO: "comercial-budget-config-root",
  get B() {
    return window.MarketingBudgetApp;
  },

  ccs() {
    return this.B.state.costCenters || [];
  },

  ccDe(id) {
    return this.ccs().find((c) => String(c.id) === String(id)) || null;
  },

  async init() {
    const s = this.state;
    try {
      s.carregando = true;
      this.render();
      await this.B.carregarCcs();
      await Promise.all([this.carregarLista(), this.B.carregarUnidades()]);
      s.carregando = false;
      if (s.ccId) await this.selecionar(s.ccId);
      else this.render();
    } catch (e) {
      s.carregando = false;
      console.error("[Marketing Config]", e);
      this.erro(e);
    }
  },

  erro(e) {
    const root = document.getElementById(this.ROOT);
    if (!root) return;
    const msg = String((e && e.message) || e || "erro desconhecido").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
    root.innerHTML = `<div class="crm-card" style="padding:20px;border-left:4px solid #dc2626;">
      <strong style="color:#b91c1c;">Não foi possível abrir as Configurações do ${this.B.ROT}.</strong>
      <div style="margin-top:6px;color:#475569;font-size:0.85rem;">Atualize a página com Ctrl+F5. Se continuar, envie esta mensagem: <code>${msg}</code></div>
    </div>`;
  },

  async carregarLista() {
    const B = this.B;
    const tab = B.tabelaConfig();
    const lista = {};
    let ok = false;
    if (tab) {
      try {
        const linhas = await tab.listar();
        linhas.forEach((d) => {
          const id = String(d.id);
          if (id === B.CAT_DOC) return;
          const data = Object.assign({}, d);
          delete data.id;
          lista[id] = data;
        });
        ok = true;
      } catch (e) {
        console.warn("[Marketing Config] lista", e);
      }
    }
    if (!ok) {
      const local = B.configLocal();
      Object.keys(local).forEach((k) => { if (k !== B.CAT_DOC) lista[k] = local[k] || {}; });
    }
    this.state.lista = lista;
  },

  obrasComUnidade() {
    const B = this.B;
    const ids = B.idsComUnidade();
    const E = window.EstoqueComercialApp;
    let custom = {};
    try { custom = JSON.parse(localStorage.getItem("crm_centros_custo_custom") || "{}") || {}; } catch (e) {}
    const tipos = ["Loteamento Aberto", "Loteamento Fechado", "Incorporação"];
    const base = this.ccs().filter((c) => {
      const id = String((c && c.id) || "").trim();
      if (!id || !ids.has(id)) return false;
      if (!(E && E.isEmpreendimentoCcId ? E.isEmpreendimentoCcId(id) : /^[12]/.test(id))) return false;
      return !(E && E.isDeptOnlyCc && E.isDeptOnlyCc(c));
    });
    const tipados = base.filter((c) => tipos.includes((custom[c.id] || custom[String(c.id)] || {}).tipo_cc || ""));
    const lista = tipados.length ? tipados : base;
    return lista.map((c) => ({ id: String(c.id), label: B.ccLabel(c) }));
  },

  obraOpts() {
    const s = this.state;
    const pronto = !!(this.B.state.unidadesLidas || this.B.state.ccsComUnidade || this.B.idsComUnidade().size);
    return {
      id: this.OBRA_ID,
      label: "Empreendimento",
      items: this.obrasComUnidade(),
      selectedIds: s.ccId ? [String(s.ccId)] : [],
      open: s.obraOpen,
      query: s.obraQuery,
      single: true,
      emptyMeansAll: false,
      emptyLabel: "Selecione o empreendimento",
      nouns: {
        singular: "empreendimento",
        plural: "empreendimentos",
        none: pronto && !s.carregando ? "Nenhum empreendimento com unidade" : "Lendo empreendimentos…",
        noMatch: "Nenhum empreendimento com esse nome."
      }
    };
  },

  bindObra() {
    if (!window.MlEmpresaFilter) return;
    const self = this;
    MlEmpresaFilter.bind(this.OBRA_ID, {
      toggleOpen() {
        self.state.obraOpen = !self.state.obraOpen;
        if (self.state.obraOpen) self.state.obraQuery = "";
        self.pintarObra();
      },
      close() {
        if (!self.state.obraOpen) return;
        self.state.obraOpen = false;
        self.pintarObra();
      },
      setQuery(q) {
        self.state.obraQuery = q || "";
        self.pintarObraLista();
      },
      toggleId(id, on) {
        if (!on) return;
        self.state.obraOpen = false;
        self.state.obraQuery = "";
        self.selecionar(String(id || ""));
      }
    });
  },

  pintarObra() {
    const slot = document.getElementById("mkc-obra-slot");
    if (!slot || !window.MlEmpresaFilter) return;
    slot.innerHTML = MlEmpresaFilter.html(this.obraOpts());
    if (window.lucide) lucide.createIcons();
    if (this.state.obraOpen) {
      const q = document.getElementById(this.OBRA_ID + "-search");
      if (q) q.focus();
    }
  },

  pintarObraLista() {
    const el = document.getElementById(this.OBRA_ID + "-list");
    if (el && window.MlEmpresaFilter) el.innerHTML = MlEmpresaFilter.listHtml(this.obraOpts());
  },

  async selecionar(id) {
    const s = this.state;
    s.ccId = id ? String(id) : "";
    s.open = false;
    s.query = "";
    s.salvoEm = "";
    s.obra = null;
    if (!s.ccId) {
      s.pct = "";
      s.ccs = [];
      this.render();
      return;
    }
    const cfg = s.lista[s.ccId] || await this.B.lerConfig(s.ccId);
    const pd = this.B.pctDe(s.ccId, cfg);
    s.pct = pd.pct != null ? String(pd.pct).replace(".", ",") : "";
    s.pctFonte = pd.fonte;
    s.ccs = this.B.ccsDaConfig(cfg, s.ccId);
    this.render();
    const cc = this.ccDe(s.ccId) || { id: s.ccId };
    const alvo = s.ccId;
    const obra = await this.B.lerVgv(cc);
    if (this.state.ccId !== alvo) return;
    s.obra = obra;
    this.pintarVerba();
  },

  pctNumero() {
    const n = Number(String(this.state.pct || "").replace(",", "."));
    return Number.isFinite(n) ? n : NaN;
  },

  onPct(v) {
    this.state.pct = v;
    this.pintarVerba();
  },

  pintarVerba() {
    const el = document.getElementById("mkc-verba");
    if (el) el.innerHTML = this.verbaHtml();
  },

  verbaHtml() {
    const B = this.B;
    const s = this.state;
    const vazio = (tit, val, nota, verba) => `<div class="mkc-passo${verba ? " mkc-passo-verba" : " mkc-passo-fixo"}"><span>${tit}</span><strong${verba ? ' class="mkc-verba-v"' : ""}>${val}</strong><small>${nota}</small></div>`;
    if (!s.obra) return `${vazio("VGV da obra", "…", "Lendo o cadastro da obra no Sienge")}<div class="mkc-op" aria-hidden="true">=</div>${vazio(B.ROT_VERBA, "…", "Percentual × VGV", true)}`;
    const pct = this.pctNumero();
    const fonte = s.obra.fonte === "obra" ? "Cadastro da obra no Sienge (centro de custo sem VGV)" : (s.obra.fonte === "centro" ? "Digitado no centro de custo" : "Sem VGV no centro de custo nem no Sienge");
    const verba = s.obra.vgv > 0 && pct >= 0 ? s.obra.vgv * (pct / 100) : 0;
    const pctTxt = Number.isFinite(pct) ? String(pct).replace(".", ",") : "—";
    return `${vazio("VGV da obra", s.obra.vgv > 0 ? B.money(s.obra.vgv) : "—", fonte)}
      <div class="mkc-op" aria-hidden="true">=</div>
      ${vazio(B.ROT_VERBA, verba > 0 ? B.money(verba) : "—", `${pctTxt}% do VGV`, true)}`;
  },

  /* ---------- seleção de centros de custo (padrão Marcar Todos / Desmarcar Todos) ---------- */
  // 12/12/2026: só os centros de custo ligados à obra escolhida: o nome começa com o nome da obra
  // ("AVARÉ - CENTRAL PARQUE II - MARKETING") ou o código tem os mesmos 3 primeiros dígitos (177xx da 17701), sem ser de
  // outra obra da lista. Os que já estavam marcados e não se ligam à obra continuam visíveis, para poder desmarcar.
  ccsDaObra(obraId) {
    const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/^\s*\d+\s*-\s*/, "").replace(/\s+/g, " ").trim();
    const obra = this.ccDe(obraId);
    const id0 = String(obraId || "");
    if (!obra || !id0) return this.ccs();
    const nomeObra = norm(obra.name || obra.nome);
    const outras = (this.B.empreendimentos() || []).filter((o) => String(o.id) !== id0).map((o) => ({ id: String(o.id), nome: norm(o.name || o.nome) }));
    const deOutra = (c, nome) => outras.some((o) => String(c.id) === o.id || (o.nome && o.nome !== nomeObra && o.nome.length > nomeObra.length && (nome === o.nome || nome.startsWith(o.nome + " -"))));
    return this.ccs().filter((c) => {
      const id = String(c.id), nome = norm(c.name || c.nome);
      if (id === id0) return true;
      if (deOutra(c, nome)) return false;
      if (nomeObra && (nome === nomeObra || nome.startsWith(nomeObra + " -"))) return true;
      return id.length === id0.length && id.slice(0, 3) === id0.slice(0, 3) && !outras.some((o) => o.id === id);
    });
  },

  itensFiltro() {
    const s = this.state;
    const lig = s.ccId ? this.ccsDaObra(s.ccId) : this.ccs();
    const ids = new Set(lig.map((c) => String(c.id)));
    const fora = this.ccs().filter((c) => !ids.has(String(c.id)) && (s.ccs || []).includes(String(c.id)));
    return lig.concat(fora).map((c) => ({ id: String(c.id), label: `${c.id} - ${String(c.name || c.nome || "").toUpperCase()}${ids.has(String(c.id)) ? "" : " (não é desta obra: desmarque)"}` }));
  },

  filtroOpts() {
    const s = this.state;
    return {
      id: this.FILTRO_ID,
      label: "Selecionar centros de custo",
      items: this.itensFiltro(),
      selectedIds: s.ccs,
      open: s.open,
      query: s.query,
      emptyMeansAll: false,
      countMode: true,
      nouns: { singular: "centro de custo", plural: "centros de custo", none: "Nenhum centro de custo", noMatch: "Nenhum centro de custo com esse nome." }
    };
  },

  bindFiltro() {
    const self = this;
    MlEmpresaFilter.bind(this.FILTRO_ID, {
      toggleOpen() { self.state.open = !self.state.open; self.pintarFiltro(); },
      close() { if (self.state.open) { self.state.open = false; self.pintarFiltro(); } },
      setQuery(q) { self.state.query = q; self.pintarLista(); },
      toggleId(itemId, on) {
        const set = new Set(self.state.ccs);
        if (on) set.add(String(itemId)); else set.delete(String(itemId));
        self.state.ccs = [...set];
        self.pintarSelecao();
      },
      selectAll() {
        const q = String(self.state.query || "").toLowerCase().trim();
        const set = new Set(self.state.ccs);
        self.itensFiltro().forEach((it) => { if (!q || `${it.id} ${it.label}`.toLowerCase().includes(q)) set.add(it.id); });
        self.state.ccs = [...set];
        self.pintarLista();
        self.pintarSelecao();
      },
      selectNone() {
        self.state.ccs = [];
        self.pintarLista();
        self.pintarSelecao();
      }
    });
  },

  pintarFiltro() {
    const slot = document.getElementById("mkc-ccs-slot");
    if (!slot) return;
    slot.innerHTML = MlEmpresaFilter.html(this.filtroOpts());
    if (window.lucide) lucide.createIcons();
    if (this.state.open) {
      const q = document.getElementById(this.FILTRO_ID + "-search");
      if (q) q.focus();
    }
  },

  pintarLista() {
    const el = document.getElementById(this.FILTRO_ID + "-list");
    if (el) el.innerHTML = MlEmpresaFilter.listHtml(this.filtroOpts());
  },

  pintarSelecao() {
    const o = this.filtroOpts();
    const btn = document.querySelector(`#${this.FILTRO_ID} .ml-emp-filter-btn span`);
    if (btn) btn.textContent = MlEmpresaFilter.buttonLabel(o.items, o.selectedIds, false, true, o.nouns);
    const sel = document.getElementById("mkc-sel");
    if (sel) sel.innerHTML = this.selecaoHtml();
  },

  remover(id) {
    this.state.ccs = this.state.ccs.filter((x) => x !== String(id));
    this.pintarLista();
    this.pintarSelecao();
  },

  selecaoHtml() {
    const B = this.B;
    const s = this.state;
    if (!s.ccs.length) return `<span class="mkc-muted">Nenhum centro de custo marcado.</span>`;
    return s.ccs.slice().sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true })).map((id) => {
      const cc = this.ccDe(id);
      const nome = cc ? B.ccLabel(cc) : id;
      const integral = B.ccTemMarketing(id, nome);
      return `<span class="mkc-chip${id === s.ccId ? " is-obra" : ""}${integral ? " is-mkt" : ""}" title="${B.esc(nome)}">
        ${integral ? `<em>100%</em>` : `<em>Grupo</em>`}
        <b>${B.esc(nome)}</b>
        <button type="button" onclick="${this.NOME}.remover('${B.esc(id)}')" title="Tirar"><i data-lucide="trash-2" style="width:12px;height:12px;"></i></button></span>`;
    }).join("");
  },

  async salvar() {
    const B = this.B;
    const s = this.state;
    if (!s.ccId) { alert("Escolha o empreendimento."); return; }
    // 13/12/2026: o % agora fica no centro de custo; aqui só os centros que compõem os gastos.
    if (!s.ccs.length) { alert("Marque pelo menos um centro de custo."); return; }
    s.salvando = true;
    this.render();
    const ccs = s.ccs.slice().sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
    const ok = await B.gravarConfig(s.ccId, { ccs });
    s.salvando = false;
    s.lista[s.ccId] = { ...(s.lista[s.ccId] || {}), ccs, updatedAt: new Date().toISOString(), updatedBy: (window.MarketingApp && MarketingApp.currentUserName()) || "" };
    s.salvoEm = ok ? new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "";
    if (B.state.ccId === s.ccId && B.state.consultado) {
      const mudouCcs = ccs.join(",") !== B.state.ccsCfg.slice().sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true })).join(",");
      if (mudouCcs) B.state.consultado = false;
    }
    this.render();
    if (!ok) alert("A configuração ficou salva só neste computador: não consegui gravar no banco. Tente salvar de novo.");
  },

  editar(id) {
    this.selecionar(id);
    const el = document.getElementById(this.ROOT);
    if (el && el.scrollIntoView) el.scrollIntoView({ behavior: "smooth", block: "start" });
  },

  listaHtml() {
    const B = this.B;
    const s = this.state;
    const custom = B.customCcs();
    const ids = [...new Set(Object.keys(s.lista).filter((id) => s.lista[id] && (s.lista[id].pct != null || Array.isArray(s.lista[id].ccs)))
      .concat(Object.keys(custom).filter((id) => B.pctDe(id).pct != null)))]
      .sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
    if (!ids.length) return `<p class="mkc-muted" style="margin:0;">Nenhum empreendimento configurado ainda.</p>`;
    return `<div class="mkc-tablewrap"><table class="mkc-table">
      <colgroup><col style="width:30%"><col style="width:10%"><col style="width:36%"><col style="width:16%"><col style="width:8%"></colgroup>
      <thead><tr><th>Empreendimento</th><th style="text-align:right;">% ${B.ROT}</th><th>Centros de custo considerados</th><th>Atualizado</th><th></th></tr></thead>
      <tbody>${ids.map((id) => {
        const c = s.lista[id] || {};
        const cc = this.ccDe(id);
        const pd = B.pctDe(id, c);
        const ccs = B.ccsDaConfig(c, id);
        const quando = c.updatedAt ? new Date(c.updatedAt).toLocaleDateString("pt-BR") : "—";
        return `<tr class="${id === s.ccId ? "is-sel" : ""}">
          <td title="${B.esc(cc ? B.ccLabel(cc) : id)}"><strong>${B.esc(cc ? B.ccLabel(cc) : id)}</strong></td>
          <td style="text-align:right;">${pd.pct != null ? String(pd.pct).replace(".", ",") + "%" : "—"}${pd.fonte === "antigo" ? ' <span class="mkc-muted">(antigo)</span>' : pd.fonte === "padrao" ? ' <span class="mkc-muted">(padrão)</span>' : ""}</td>
          <td title="${B.esc(ccs.map((x) => { const o = this.ccDe(x); return o ? B.ccLabel(o) : x; }).join("\n"))}">${B.esc(ccs.join(", "))}${Array.isArray(c.ccs) && c.ccs.length ? "" : ' <span class="mkc-muted">(só a obra)</span>'}</td>
          <td>${B.esc(quando)}${c.updatedBy ? `<div class="mkc-muted">${B.esc(c.updatedBy)}</div>` : ""}</td>
          <td style="text-align:right;"><button type="button" class="btn btn-outline btn-sm" onclick="${this.NOME}.editar('${B.esc(id)}')">Editar</button></td>
        </tr>`;
      }).join("")}</tbody>
    </table></div>`;
  },

  render() {
    const root = document.getElementById(this.ROOT);
    if (!root) return;
    const outra = document.getElementById(this.ROOT_OUTRO);
    if (outra && outra.innerHTML) outra.innerHTML = "";
    const B = this.B;
    const s = this.state;
    const cc = this.ccDe(s.ccId);
    this.bindFiltro();
    this.bindObra();
    const form = s.ccId ? `
          <div class="mkc-conta">
            <div class="mkc-passo">
              <label>% do VGV</label>
              <strong>${s.pct ? B.esc(s.pct) + "%" : "—"}</strong>
              <small>${s.pctFonte === "antigo" ? "% antigo desta tela. " : ""}Configure em <a href="#" onclick="event.preventDefault();switchTab('centros-custo', 'Centros de Custo')">Financeiro › Centros de custo</a> (editar o centro)</small>
            </div>
            <div class="mkc-op" aria-hidden="true">×</div>
            <div class="mkc-resultados" id="mkc-verba">${this.verbaHtml()}</div>
          </div>
          <div class="mkc-bloco">
            <div class="mkc-bloco-t">
              <strong>Gastos que entram na verba</strong>
              <span>Marque os centros de custo desta obra. ${B.CC_NOME ? `Cada linha mostra se entra o gasto inteiro ou só o grupo de ${B.ROT}.` : `De cada um entram só as contas do grupo de ${B.ROT}.`}</span>
            </div>
            <div class="mkc-campo" id="mkc-ccs-slot">${MlEmpresaFilter.html(this.filtroOpts())}</div>
              <div class="mkc-sel" id="mkc-sel">${this.selecaoHtml()}</div>
            <div class="mkc-legenda">
              ${B.CC_NOME ? `<span><em>100%</em> O nome tem ${B.CC_NOME} e todo o gasto entra.</span>` : ""}
              <span><em>Grupo</em> Só as contas ${B.PREFIXO} e ${B.GRUPOS ? "dos grupos " + B.GRUPOS.map((x) => x.nome).join(" e ") : "do grupo " + B.GRUPO_NOME} da Visão DFC: pago, em aberto e previsão.</span>
            </div>
          </div>
          <div class="mkc-rodape">
            ${s.salvoEm ? `<span class="mkc-ok"><i data-lucide="check-circle-2" style="width:14px;height:14px;"></i> Salvo às ${B.esc(s.salvoEm)}</span>` : `<span></span>`}
            <button type="button" class="btn btn-primary" ${s.salvando ? "disabled" : ""} onclick="${this.NOME}.salvar()">
              ${s.salvando ? '<span class="btn-spin"></span> Salvando…' : '<i data-lucide="save" style="width:14px;height:14px;"></i> Salvar'}
            </button>
          </div>` : `<p class="mkc-muted" style="margin:12px 0 0;">Escolha o empreendimento para definir os centros de custo que compõem os gastos de ${B.ROT}.</p>`;
    root.innerHTML = `
      <style>
        #${this.ROOT} .mkc-wrap { padding:8px 4px 24px; }
        #${this.ROOT} .mkc-head { background:#105436; padding:16px 20px; border-radius:12px 12px 0 0; display:flex; align-items:center; gap:12px; color:#fff; }
        #${this.ROOT} .mkc-head-ic { width:36px; height:36px; background:rgba(255,255,255,0.2); border-radius:8px; display:flex; align-items:center; justify-content:center; }
        #${this.ROOT} .mkc-body { background:#f8fafc; border:1px solid #e2e8f0; border-top:none; padding:16px; border-radius:0 0 12px 12px; display:flex; flex-direction:column; gap:14px; }
        #${this.ROOT} .mkc-card { background:#fff; border:1px solid #e2e8f0; border-radius:10px; padding:14px 16px; }
        #${this.ROOT} .mkc-card h3 { margin:0 0 10px; font-size:0.95rem; color:#105436; }
        #${this.ROOT} .mkc-muted { color:#64748b; font-size:0.75rem; font-weight:400; }
        #${this.ROOT} label, #${this.ROOT} .ml-emp-filter-label { display:block; font-size:0.72rem; font-weight:700; color:#475569; text-transform:uppercase; margin-bottom:4px; }
        #${this.ROOT} .mkc-obra select { cursor:pointer; background:#fff; width:100%; height:38px; padding:0 10px; border:1px solid #cbd5e1; border-radius:8px; font:inherit; font-size:0.85rem; box-sizing:border-box; white-space:nowrap; }
        #${this.ROOT} .mkc-conta { display:grid; grid-template-columns:200px 36px minmax(0,1fr); gap:8px; margin-top:16px; align-items:stretch; }
        #${this.ROOT} .mkc-resultados { display:grid; grid-template-columns:minmax(0,1fr) 36px minmax(0,1fr); gap:8px; align-items:stretch; min-width:0; }
        #${this.ROOT} .mkc-op { display:flex; align-items:center; justify-content:center; font-size:1.25rem; font-weight:800; color:#105436; }
        #${this.ROOT} .mkc-passo { background:#fff; border:1px solid #e2e8f0; border-radius:10px; padding:10px 12px; min-width:0; }
        #${this.ROOT} .mkc-passo-fixo { background:#f8fafc; }
        #${this.ROOT} .mkc-passo-verba { background:#e7f6ee; border-color:#9ed9b8; }
        #${this.ROOT} .mkc-passo > span, #${this.ROOT} .mkc-passo > label { margin-bottom:4px; }
        #${this.ROOT} .mkc-passo strong { display:block; min-height:38px; line-height:38px; font-size:1.2rem; color:#0f172a; white-space:nowrap; }
        #${this.ROOT} .mkc-passo .mkc-verba-v { color:#105436; }
        #${this.ROOT} .mkc-passo small, #${this.ROOT} .mkc-passo > small { display:block; margin-top:4px; color:#64748b; font-size:0.72rem; }
        #${this.ROOT} .mkc-pct { display:flex; align-items:center; gap:6px; }
        #${this.ROOT} .mkc-pct input { width:100%; height:38px; padding:0 10px; border:1px solid #cbd5e1; border-radius:8px; font-size:1rem; font-weight:700; text-align:right; box-sizing:border-box; }
        #${this.ROOT} .mkc-pct em { font-style:normal; font-weight:700; color:#475569; }
        #${this.ROOT} .mkc-bloco { margin-top:16px; padding-top:14px; border-top:1px solid #e2e8f0; display:flex; flex-direction:column; gap:10px; }
        #${this.ROOT} .mkc-bloco-t strong { display:block; color:#105436; font-size:0.95rem; }
        #${this.ROOT} .mkc-bloco-t span { display:block; color:#64748b; font-size:0.78rem; margin-top:2px; }
        #${this.ROOT} .ml-emp-filter { max-width:none; width:100%; }
        #${this.ROOT} .ml-emp-filter-btn { height:38px; min-height:38px; width:100%; }
        #${this.ROOT} .ml-emp-filter-list { max-height:320px; }
        #${this.ROOT} .mkc-sel { display:flex; flex-direction:column; gap:6px; margin:0; }
        #${this.ROOT} .mkc-chip { display:flex; align-items:center; gap:8px; height:36px; padding:0 6px 0 8px; border-radius:8px; background:#f8fafc; border:1px solid #e2e8f0; color:#105436; font-size:0.8rem; font-weight:600; min-width:0; }
        #${this.ROOT} .mkc-chip em { font-style:normal; font-size:0.62rem; font-weight:800; letter-spacing:0.02em; text-transform:uppercase; background:#e7f6ee; color:#105436; border-radius:999px; padding:3px 7px; flex:none; }
        #${this.ROOT} .mkc-chip b { font-weight:600; flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        #${this.ROOT} .mkc-chip.is-obra { background:#105436; border-color:#105436; color:#fff; }
        #${this.ROOT} .mkc-chip.is-obra em { background:rgba(255,255,255,0.18); color:#fff; }
        #${this.ROOT} .mkc-chip button { border:0; background:transparent; color:inherit; cursor:pointer; display:inline-flex; padding:4px; border-radius:50%; flex:none; margin-left:auto; }
        #${this.ROOT} .mkc-chip button:hover { background:rgba(0,0,0,0.08); }
        #${this.ROOT} .mkc-legenda { display:flex; flex-wrap:wrap; gap:8px 18px; }
        #${this.ROOT} .mkc-legenda span { color:#64748b; font-size:0.75rem; }
        #${this.ROOT} .mkc-legenda em { font-style:normal; font-weight:800; color:#105436; }
        #${this.ROOT} .mkc-rodape { display:flex; align-items:center; justify-content:flex-end; gap:12px; margin-top:4px; padding-top:12px; border-top:1px solid #e2e8f0; }
        #${this.ROOT} .mkc-rodape .btn { height:38px; min-width:140px; display:inline-flex; align-items:center; justify-content:center; gap:6px; }
        #${this.ROOT} .mkc-ok { display:inline-flex; align-items:center; gap:4px; margin-right:auto; color:#105436; font-size:0.8rem; font-weight:600; }
        #${this.ROOT} .mkc-tablewrap { max-height:50vh; overflow:auto; }
        #${this.ROOT} .mkc-table { width:100%; min-width:760px; border-collapse:collapse; table-layout:fixed; font-size:0.82rem; }
        #${this.ROOT} .mkc-table thead th { position:sticky; top:0; background:#1b8253; color:#fff; padding:10px; text-align:left; font-weight:600; z-index:1; }
        #${this.ROOT} .mkc-table td { padding:8px 10px; border-bottom:1px solid #e2e8f0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; vertical-align:middle; }
        #${this.ROOT} .mkc-table tbody tr:nth-child(even) { background:#f8faf9; }
        #${this.ROOT} .mkc-table tr.is-sel td { background:#e7f6ee; }
        @media (max-width: 900px) {
          #${this.ROOT} .mkc-conta, #${this.ROOT} .mkc-resultados { grid-template-columns:1fr; }
          #${this.ROOT} .mkc-op { height:28px; }
        }
      </style>
      <div class="mkc-wrap">
        <div class="mkc-head">
          <div class="mkc-head-ic"><i data-lucide="settings" style="width:18px;height:18px;color:#fff;"></i></div>
          <div>
            <div style="font-weight:800;font-size:1.05rem;">Configurações do ${B.TIPO === "mkt" ? "marketing" : "budget comercial"}</div>
            <div style="font-size:0.8rem;opacity:0.85;">Centros de custo que compõem os gastos de cada obra (o % fica no centro de custo)</div>
          </div>
        </div>
        <div class="mkc-body">
          <div class="mkc-card">
            <div class="mkc-obra" id="mkc-obra-slot">${window.MlEmpresaFilter ? MlEmpresaFilter.html(this.obraOpts()) : ""}</div>
            ${s.carregando ? `<p class="mkc-muted" style="margin:12px 0 0;">Carregando…</p>` : form}
          </div>
          <div class="mkc-card">
            <h3>Empreendimentos configurados</h3>
            ${s.carregando ? `<p class="mkc-muted" style="margin:0;">Carregando…</p>` : this.listaHtml()}
          </div>
        </div>
      </div>`;
    if (window.lucide) lucide.createIcons();
  }
};

window.MarketingConfigApp = MarketingConfigApp;

/* 13/12/2026: Budget comercial = mesma tela e mesma conta do MKT, com os grupos 05.01 DESPESAS COMERCIAIS e
   05.04 PESSOAL (só as contas deles, em qualquer centro) e o % comercial do centro de custo. Os centros que compõem cada empreendimento
   ficam em configuracoes "comercial/budget_config" ({ [empreendimento]: { ccs }, _categorias: { ids } }). */
(function () {
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const CHAVE = "comercial/budget_config";
  const DN = () => window.DadosNucleo;
  /* 17/12/2026: empreendimento sem composição própria no comercial usa os centros do MKT (marketing_budget_config),
     sem o % antigo do MKT. Salvar nas Configurações do comercial grava a composição própria por cima. */
  const doMkt = async () => {
    const t = window.DadosFinanceiro ? window.DadosFinanceiro.tabela("marketing_budget_config") : null;
    if (!t) return {};
    try {
      const out = {};
      (await t.listar() || []).forEach((d) => {
        const id = String(d && d.id || "");
        if (id && id !== "_categorias" && Array.isArray(d.ccs) && d.ccs.length) out[id] = { ccs: d.ccs.map(String), doMkt: true };
      });
      return out;
    } catch (e) { return {}; }
  };
  const juntar = async () => {
    const v = (DN() && await DN().lerConfiguracao(CHAVE)) || {};
    const m = await doMkt();
    const out = Object.assign({}, m);
    Object.keys(v).forEach((id) => {
      const proprio = v[id] || {};
      out[id] = Array.isArray(proprio.ccs) && proprio.ccs.length ? proprio : Object.assign({}, m[id] || {}, proprio);
    });
    return out;
  };
  const tabelaComercial = {
    async listar() {
      const v = await juntar();
      return Object.keys(v).map((id) => Object.assign({ id }, v[id] || {}));
    },
    async obter(id) {
      const v = await juntar();
      return v[id] ? Object.assign({ id }, v[id]) : null;
    },
    async gravar(id, dados) {
      if (!DN()) throw new Error("Banco indisponível");
      await DN().trocarConfiguracao(CHAVE, (atual) => {
        const v = Object.assign({}, atual || {});
        v[id] = Object.assign({}, v[id] || {}, dados);
        return v;
      });
    }
  };
  const ComercialBudgetApp = Object.assign({}, MarketingBudgetApp, {
    TIPO: "comercial",
    NOME: "ComercialBudgetApp",
    CFG_NOME: "ComercialConfigApp",
    ROOT: "comercial-budget-root",
    ROOT_OUTRO: "marketing-budget-root",
    CFG_TAB: "comercial-budget-config",
    ROT: "comercial",
    TITULO: "Budget comercial",
    ROT_VERBA: "Verba comercial",
    CC_NOME: "", // 28/12/2026: "COMERCIAL" no nome é o tipo do loteamento (14703), não centro da área; valem só as contas dos grupos
    GRUPO_ID: "g_05_01",
    GRUPO_NOME: "DESPESAS COMERCIAIS",
    PREFIXO: "2.02.03",
    CAMPO_PCT: "perc_comercial",
    GRUPOS: [{ id: "g_05_01", nome: "DESPESAS COMERCIAIS" }, { id: "g_05_04", nome: "PESSOAL" }],
    PCT_PADRAO: 1.1,
    CONFIG_LOCAL: "crm_comercial_budget_config",
    CAT_PADRAO: /COMERC|CORRET|COMISS|IMOBILI|STAND|PLANTAO|PLANTÃO/i,
    state: clone(MarketingBudgetApp.state),
    charts: {},
    _grupoMkt: null,
    _consultaRecente: null,
    tabelaConfig() { return tabelaComercial; },
    async lerEventos() { return []; }
  });
  const ComercialConfigApp = Object.assign({}, MarketingConfigApp, {
    NOME: "ComercialConfigApp",
    ROOT: "comercial-budget-config-root",
    ROOT_OUTRO: "marketing-config-root",
    FILTRO_ID: "cmc-ccs",
    OBRA_ID: "cmc-obra",
    B: ComercialBudgetApp,
    state: clone(MarketingConfigApp.state)
  });
  window.ComercialBudgetApp = ComercialBudgetApp;
  window.ComercialConfigApp = ComercialConfigApp;
})();
