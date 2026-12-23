/* Contábil · Configurações · de-para do plano financeiro para o plano contábil, por empresa e parceiro. */
const ContabilDepara = {
  state: {
    empresas: [],
    parceiros: [],
    empresaId: "",
    parceiroId: "",
    ccId: "",
    planos: [],
    contas: [],
    contasEmp: "",
    mapa: {},
    mapaLido: false,
    busca: "",
    ordem: "plano",
    dir: 1,
    lendo: false,
    msg: "",
    erro: "",
    progresso: 0
  },
  _timer: {},
  _salvarTimer: null,
  _listaPlano: "",

  esc(v) {
    return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },

  norm(v) {
    return String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  },

  digitos(v) {
    return String(v || "").replace(/\D/g, "");
  },

  podeEditar() {
    if (window.isCrmSuperAdmin && window.isCrmSuperAdmin()) return true;
    if (typeof window.hasCrmPerm !== "function") return true;
    return window.hasCrmPerm("sub_contabil_geral_config_editar") === true;
  },

  siglaEmpresa(id, nome, trade) {
    let curto = "";
    try {
      const raw = JSON.parse(localStorage.getItem("crm_empresas_custom") || "{}") || {};
      const item = raw[id] || Object.values(raw).find((x) => x && String(x.company_id != null ? x.company_id : x.id) === String(id));
      if (item && item.nome_usual) curto = String(item.nome_usual).trim();
    } catch (e) {}
    if (!curto && trade) curto = String(trade).trim();
    if (!curto) {
      const apelidos = { "1": "MLDU", "2": "CHÁCARA", "3": "TERRA DO ARAÇARI", "4": "TERRAS DE ITU", "5": "MLES", "6": "ARAÇARI", "12": "ELLENCO", "13": "VERCELLINO", "14": "PIRAPITINGUI", "17": "PARQUE CIDADE", "28": "RAMOS", "32": "NOVO HORIZONTE", "36": "TAGUAÍ" };
      curto = apelidos[String(id)] || "";
    }
    if (!curto) curto = String(nome || "").replace(/\s+(LTDA\.?|S\.?\s*A\.?|EIRELI|ME).*$/i, "").trim();
    return String(id) + " - " + (curto || ("Empresa " + id));
  },

  async garantir() {
    if (this._garantindo) return;
    const pronto = this.state.mapaLido && this.state.planos.length && this.state.empresas.length
      && this.state.contasEmp === String(this.state.empresaId) && this.state.contas.length;
    if (pronto) {
      this.pintar();
      return;
    }
    this._garantindo = true;
    this.state.erro = "";
    this.state.lendo = true;
    this.state.progresso = 8;
    this.pintar();
    this.animarBarra();
    try {
      await this.carregarMapa();
      await this.carregarParceiros();
      await this.carregarPlano();
      this.escolherPadrao();
      await this.carregarContas(this.state.empresaId);
    } catch (e) {
      this.state.erro = (e && e.message) || "Não consegui abrir a parametrização.";
    }
    this.pararBarra();
    this.state.lendo = false;
    this._garantindo = false;
    this.pintar();
  },

  async carregarMapa() {
    if (this.state.mapaLido) return;
    let local = {};
    try { local = JSON.parse(localStorage.getItem("crm_depara_parceiro") || "{}") || {}; } catch (e) { local = {}; }
    let remoto = null;
    // config/depara_parceiro no Supabase (configuracoes, chave "config/depara_parceiro").
    if (window.DadosNucleo) {
      try {
        const snap = await window.DadosNucleo.lerConfig("depara_parceiro");
        const existe = snap && (typeof snap.exists === "function" ? snap.exists() : snap.exists);
        if (existe) remoto = (snap.data() || {}).mapa || null;
      } catch (e) {}
    }
    this.state.mapa = remoto && typeof remoto === "object" ? remoto : (local.mapa || local || {});
    this.state.mapaLido = true;
  },

  async carregarParceiros() {
    const app = window.ParametrizacaoParceiroApp;
    if (app && typeof app.loadItems === "function" && !(app.items || []).length) {
      try { await app.loadItems(); } catch (e) {}
    }
    const itens = (app && app.items) || [];
    const empresas = new Map();
    const lista = [];
    itens.forEach((p) => {
      if (!p || !p.companyId || !p.id) return;
      const tipo = app && typeof app.kindOf === "function" ? app.kindOf(p) : String(p.kind || "parceria");
      if (tipo !== "parceria" && tipo !== "mista") return;
      const id = String(p.companyId);
      if (!empresas.has(id)) {
        const cat = ((window.AppState && AppState.companies) || []).find((c) => String(c.id) === id);
        empresas.set(id, {
          id: id,
          rotulo: this.siglaEmpresa(id, (cat && (cat.name || cat.companyName)) || p.companyName, cat && cat.tradeName)
        });
      }
      lista.push(p);
    });
    this.state.empresas = [...empresas.values()].sort((a, b) => Number(a.id) - Number(b.id));
    this.state.parceiros = lista;
  },

  async carregarPlano() {
    if (this.state.planos.length) return;
    const pf = window.PlanoFinanceiroApp;
    let brutos = pf && Array.isArray(pf.categories) && pf.categories.length ? pf.categories : [];
    if (!brutos.length && window.SiengeApiService && typeof SiengeApiService.getPaymentCategories === "function") {
      brutos = await SiengeApiService.getPaymentCategories() || [];
    }
    this.state.planos = (brutos || []).map((c) => ({
      id: String(c.id || c._id || ""),
      nome: String(c.name || c._name || c.description || c.financialCategoryName || ""),
      tipo: String(c.tpConta || c._type || c.type || c.financialCategoryType || ""),
      companyId: c.companyId != null ? String(c.companyId) : ""
    })).filter((c) => c.id);
  },

  ehResultado(c) {
    const t = String(c.tipo || "").toLowerCase();
    if (t === "t" || t.indexOf("total") >= 0 || t.indexOf("sintet") >= 0) return false;
    if (t === "r" || t.indexOf("result") >= 0 || t.indexOf("analit") >= 0) return true;
    const id = this.digitos(c.id);
    return !this.state.planos.some((o) => o !== c && this.digitos(o.id) !== id && this.digitos(o.id).indexOf(id) === 0 && id);
  },

  planosDaEmpresa(empresaId) {
    const todos = this.state.planos.filter((c) => this.ehResultado(c));
    const daEmp = todos.filter((c) => c.companyId && String(c.companyId) === String(empresaId));
    return daEmp.length ? daEmp : todos.filter((c) => !c.companyId);
  },

  formatarPlano(id) {
    const pf = window.PlanoFinanceiroApp;
    if (pf && typeof pf.formatAccountCode === "function" && (pf.categories || []).length) {
      const cat = pf.categories.find((c) => String(c.id) === String(id));
      if (cat) return pf.formatAccountCode(cat);
    }
    const raw = String(id || "").trim();
    if (raw.indexOf(".") >= 0) return raw.replace(/^\.+|\.+$/g, "");
    if (/^\d+$/.test(raw) && raw.length >= 3) {
      const first = raw.charAt(0);
      let rest = raw.slice(1);
      if (rest.length % 2 === 1) rest = "0" + rest;
      return [first].concat(rest.match(/.{1,2}/g) || []).join(".");
    }
    return raw;
  },

  escolherPadrao() {
    const empresas = this.state.empresas;
    if (!empresas.length) {
      this.state.empresaId = "";
      this.state.parceiroId = "";
      return;
    }
    if (!empresas.some((e) => e.id === this.state.empresaId)) this.state.empresaId = empresas[0].id;
    const pars = this.parceirosDa(this.state.empresaId);
    if (!pars.some((p) => p.id === this.state.parceiroId)) this.state.parceiroId = pars.length ? pars[0].id : "";
    this.escolherCentro();
  },

  parceiroAtual() {
    return this.state.parceiros.find((p) => p.id === this.state.parceiroId) || null;
  },

  centroCatalogo(id) {
    const alvo = String(id || "").replace(/\D/g, "");
    if (!alvo) return null;
    const listas = [];
    if (window.CentrosCustoState && CentrosCustoState.costCenters) listas.push(CentrosCustoState.costCenters);
    const app = window.ParametrizacaoParceiroApp;
    if (app && typeof app.allCostCenters === "function") listas.push(app.allCostCenters() || []);
    for (let i = 0; i < listas.length; i++) {
      const achou = (listas[i] || []).find((c) => c && String(c.id).replace(/\D/g, "") === alvo);
      if (achou) return achou;
    }
    return null;
  },

  idCentro(cc) {
    return String(cc && (cc.id != null ? cc.id : cc) || "").replace(/\D/g, "");
  },

  nomeCentro(cc) {
    const id = this.idCentro(cc);
    const catalogo = this.centroCatalogo(id) || {};
    const conhecido = window.KNOWN_COST_CENTER_NAMES && window.KNOWN_COST_CENTER_NAMES[id];
    const oficial = String(catalogo.name || catalogo.nome || conhecido || "").trim();
    if (oficial) return oficial;
    return String((cc && (cc.name || cc.nome)) || "").trim();
  },

  /* Ligado = o interruptor Entra na conta. Ausente conta como ligado (cadastro antigo). */
  estaLigado(cc) {
    return !cc || cc.inAccount !== false;
  },

  /* O centro da parceria é o que está escrito como parceria. O da obra termina em 00. */
  marcadoParceria(cc) {
    const id = this.idCentro(cc);
    if (!id || /00$/.test(id)) return false;
    const nome = this.nomeCentro(cc);
    const app = window.ParametrizacaoParceiroApp;
    if (app && typeof app.ehCcParceiro === "function" && app.ehCcParceiro({ id: id, name: nome })) return true;
    return /parce(ir|ri)/i.test(nome);
  },

  /** Centro escrito como parceria e com Entra na conta ligado. Sem o centro da obra. */
  centrosDo(p) {
    if (!p) return [];
    const vistos = new Set();
    const brutos = [];
    const juntar = (cc) => {
      const id = this.idCentro(cc);
      if (!id || /00$/.test(id) || vistos.has(id) || !this.estaLigado(cc)) return;
      vistos.add(id);
      brutos.push(cc);
    };
    (p.obras || []).forEach((o) => {
      (o.costCenters || []).forEach(juntar);
    });
    if (!brutos.length) (p.costCenters || []).forEach(juntar);
    const marcados = brutos.filter((cc) => this.marcadoParceria(cc));
    const fonte = marcados.length
      ? marcados
      : brutos.filter((cc) => /01$/.test(this.idCentro(cc)));
    const lista = fonte.map((cc) => {
      const id = this.idCentro(cc);
      return { id: id, nome: this.nomeCentro(cc).trim() };
    });
    lista.sort((a, b) => Number(a.id) - Number(b.id));
    return lista;
  },

  escolherCentro() {
    const lista = this.centrosDo(this.parceiroAtual());
    if (!lista.some((c) => c.id === this.state.ccId)) this.state.ccId = lista.length ? lista[0].id : "";
  },

  parceirosDa(empresaId) {
    return this.state.parceiros.filter((p) => String(p.companyId) === String(empresaId));
  },

  rotuloParceiro(p) {
    const nome = String(p.partnerName || "Parceiro").toUpperCase();
    const iguais = this.parceirosDa(p.companyId).filter((x) => String(x.partnerName || "").toUpperCase() === nome);
    if (iguais.length < 2) return nome;
    const obras = (p.obras || []).map((o) => o.code).filter(Boolean).join(", ");
    return obras ? (nome + " · " + obras) : nome;
  },

  animarBarra() {
    clearInterval(this._barra);
    this._barra = setInterval(() => {
      if (!this.state.lendo || this.state.progresso >= 88) return;
      this.state.progresso += 4;
      const bar = document.querySelector("#ctb-depara-root .loading-progress-bar");
      if (bar) bar.style.width = this.state.progresso + "%";
    }, 280);
  },

  pararBarra() {
    clearInterval(this._barra);
    this._barra = null;
  },

  async carregarContas(empresaId) {
    if (!empresaId) {
      this.state.contas = [];
      this.state.contasEmp = "";
      this.state.lendo = false;
      return;
    }
    if (this.state.contasEmp === String(empresaId) && this.state.contas.length) {
      this.state.lendo = false;
      return;
    }
    const api = window.SiengeApiService;
    if (!api || typeof api.getAccountancyAccounts !== "function") {
      this.state.erro = "A lista de contas contábeis não está disponível. Atualize a página com Ctrl+F5.";
      this.state.contas = [];
      this.state.contasEmp = String(empresaId);
      this.state.lendo = false;
      return;
    }
    this.state.lendo = true;
    this.state.progresso = Math.max(this.state.progresso || 0, 12);
    this.pintar();
    this.animarBarra();
    try {
      const brutos = await api.getAccountancyAccounts(empresaId);
      const ler = window.ContabilEquiv && ContabilEquiv.lerConta ? (c) => ContabilEquiv.lerConta(c) : (c) => ({
        id: c.id != null ? String(c.id) : "",
        codigo: String(c.uniqueNumber || c.accountNumber || ""),
        nome: String(c.name || "")
      });
      this.state.contas = (brutos || []).map((raw) => {
        const base = ler(raw);
        const tipo = String(raw.accountType || raw.type || "");
        const analitica = /ANALYTICAL|^A$|ANALIT/i.test(tipo) || !tipo;
        return { id: base.id, codigo: base.codigo, nome: base.nome, analitica: analitica };
      }).filter((c) => c.codigo || c.id);
      this.state.contasEmp = String(empresaId);
      this.state.progresso = 100;
      if (this.state.contas.length) {
        if (this.state.erro === "O Sienge não devolveu o plano contábil desta empresa.") this.state.erro = "";
      } else this.state.erro = "O Sienge não devolveu o plano contábil desta empresa.";
    } finally {
      this.pararBarra();
      this.state.lendo = false;
    }
  },

  mapaDo(parceiroId) {
    const id = String(parceiroId || "");
    if (!this.state.mapa[id] || typeof this.state.mapa[id] !== "object") this.state.mapa[id] = {};
    const mapa = this.state.mapa[id];
    if (!mapa._porCc || typeof mapa._porCc !== "object") mapa._porCc = {};
    return mapa;
  },

  ehLinha(obj) {
    return !!(obj && typeof obj === "object" && ("codigo" in obj || "reduzida" in obj || "nome" in obj || "debito" in obj || "credito" in obj));
  },

  /* 23/12/2026: a linha tem dois lados, débito e crédito, como no lançamento contábil.
     Formato: { debito: {codigo, reduzida, nome}, credito: {...} }. A linha antiga {codigo, reduzida, nome} é o débito. */
  ladoDe(bruto, lado) {
    if (!bruto || typeof bruto !== "object") return null;
    if (lado === "cre") return bruto.credito && typeof bruto.credito === "object" ? bruto.credito : null;
    if (bruto.debito && typeof bruto.debito === "object") return bruto.debito;
    return ("codigo" in bruto || "reduzida" in bruto || "nome" in bruto) ? bruto : null;
  },

  contaCheia(x) {
    const codigo = String((x && x.codigo) || "").trim();
    const reduzida = String((x && x.reduzida) || "").trim();
    const nome = String((x && x.nome) || "").trim();
    return codigo && reduzida && nome ? { codigo, reduzida, nome } : { codigo: "", reduzida: "", nome: "" };
  },

  linhaBruta(parceiroId, cc, planoId) {
    const mapa = this.mapaDo(parceiroId);
    const doCc = cc && mapa._porCc[String(cc)] && mapa._porCc[String(cc)][String(planoId)];
    const legado = mapa[String(planoId)];
    return this.ehLinha(doCc) ? doCc : (this.ehLinha(legado) ? legado : null);
  },

  linha(planoId) {
    const bruto = this.linhaBruta(this.state.parceiroId, String(this.state.ccId || ""), planoId);
    return { deb: this.contaCheia(this.ladoDe(bruto, "deb")), cre: this.contaCheia(this.ladoDe(bruto, "cre")) };
  },

  gravarLinha(planoId, lado, dados) {
    const mapa = this.mapaDo(this.state.parceiroId);
    const cc = String(this.state.ccId || "");
    if (!cc) return;
    if (!mapa._porCc[cc] || typeof mapa._porCc[cc] !== "object") mapa._porCc[cc] = {};
    const atual = this.linha(planoId);
    const novo = {
      debito: lado === "deb" ? this.contaCheia(dados) : atual.deb,
      credito: lado === "cre" ? this.contaCheia(dados) : atual.cre
    };
    mapa._porCc[cc][String(planoId)] = novo;
    this.agendarSalvar();
  },

  agendarSalvar() {
    clearTimeout(this._salvarTimer);
    this._salvarTimer = setTimeout(() => this.salvar(), 400);
  },

  async salvar() {
    const dados = { mapa: this.state.mapa };
    try { localStorage.setItem("crm_depara_parceiro", JSON.stringify(dados)); } catch (e) {}
    if (!window.DadosNucleo) return;
    try {
      await window.DadosNucleo.gravarConfig("depara_parceiro", dados, { merge: true });
    } catch (e) {
      console.warn("[De-para] gravação", e);
    }
  },

  acharPorCodigo(texto) {
    const dig = this.digitos(texto);
    if (dig.length < 4) return null;
    const hits = this.state.contas.filter((c) => this.digitos(c.codigo) === dig);
    return hits.length === 1 ? hits[0] : null;
  },

  acharPorReduzida(texto) {
    const id = String(texto || "").trim();
    if (!id) return null;
    const hits = this.state.contas.filter((c) => String(c.id) === id);
    return hits.length === 1 ? hits[0] : null;
  },

  tokens(q) {
    return this.norm(q).split(/[^A-Z0-9]+/).filter((t) => t.length >= 2);
  },

  buscarRapido(q) {
    const bruto = String(q || "").trim();
    if (!bruto) return [];
    const dig = this.digitos(bruto);
    const toks = this.tokens(bruto);
    const hits = this.state.contas.filter((c) => {
      const id = String(c.id || "");
      const cod = this.digitos(c.codigo);
      const nome = this.norm(c.nome);
      if (dig && (id.indexOf(dig) === 0 || cod.indexOf(dig) === 0)) return true;
      if (dig.length >= 3 && (id.indexOf(dig) >= 0 || cod.indexOf(dig) >= 0)) return true;
      if (toks.length && toks.every((t) => nome.indexOf(t) >= 0 || id.indexOf(t) === 0)) return true;
      return false;
    });
    hits.sort((a, b) => {
      const nota = (c) => {
        const id = String(c.id || "");
        const cod = this.digitos(c.codigo);
        let n = c.analitica ? 0 : 4;
        if (dig && id.indexOf(dig) === 0) n -= 2;
        if (dig && cod.indexOf(dig) === 0) n -= 1;
        return n;
      };
      const d = nota(a) - nota(b);
      if (d) return d;
      return String(a.codigo).localeCompare(String(b.codigo), "pt-BR", { numeric: true });
    });
    return hits.slice(0, 12);
  },

  campo(planoId, lado, tipo) {
    const tr = document.querySelector('#ctb-depara-tab tr[data-plano="' + CSS.escape(String(planoId)) + '"]');
    return tr ? tr.querySelector(".ctb-dp-" + tipo + '[data-lado="' + lado + '"]') : null;
  },

  limparLinha(planoId, lado) {
    this.fecharLista();
    this.gravarLinha(planoId, lado, { codigo: "", reduzida: "", nome: "" });
    ["conta", "red", "nome"].forEach((t) => {
      const el = this.campo(planoId, lado, t);
      if (el) el.value = "";
    });
  },

  exatoDoCampo(valor, tipo) {
    const texto = String(valor || "").trim();
    if (!texto) return null;
    if (tipo === "red") {
      const hits = this.state.contas.filter((c) => String(c.id || "").indexOf(texto) === 0);
      if (hits.length === 1 && String(hits[0].id) === texto) return hits[0];
      return null;
    }
    if (tipo === "conta") return this.acharPorCodigo(texto);
    return null;
  },

  aoDigitar(planoId, lado, valor, tipo) {
    if (!String(valor || "").trim()) {
      this.limparLinha(planoId, lado);
      return;
    }
    const exato = this.exatoDoCampo(valor, tipo);
    if (exato) {
      this.preencher(planoId, lado, exato);
      this.fecharLista();
      return;
    }
    this._listaPlano = String(planoId);
    this.mostrarLista(planoId, lado, this.buscarRapido(valor), tipo);
  },

  aoSair(planoId, lado) {
    clearTimeout(this._sairTimer);
    this._sairTimer = setTimeout(() => {
      if (document.getElementById("ctb-depara-lista")) return;
      const conta = this.campo(planoId, lado, "conta");
      const red = this.campo(planoId, lado, "red");
      const nome = this.campo(planoId, lado, "nome");
      if (!conta && !red && !nome) return;
      const a = String((conta && conta.value) || "").trim();
      const b = String((red && red.value) || "").trim();
      const c = String((nome && nome.value) || "").trim();
      if (!a || !b || !c) {
        this.limparLinha(planoId, lado);
        return;
      }
      const salva = this.linha(planoId)[lado];
      if (a !== salva.codigo || b !== salva.reduzida || c !== salva.nome) {
        if (conta) conta.value = salva.codigo;
        if (red) red.value = salva.reduzida;
        if (nome) nome.value = salva.nome;
      }
    }, 180);
  },

  preencher(planoId, lado, conta) {
    if (!conta) return;
    this.gravarLinha(planoId, lado, { codigo: conta.codigo, reduzida: conta.id, nome: conta.nome });
    const contaEl = this.campo(planoId, lado, "conta");
    const redEl = this.campo(planoId, lado, "red");
    const nomeEl = this.campo(planoId, lado, "nome");
    if (contaEl) contaEl.value = conta.codigo || "";
    if (redEl) redEl.value = conta.id || "";
    if (nomeEl) nomeEl.value = conta.nome || "";
  },

  onCampo(planoId, lado, tipo, valor) {
    this.aoDigitar(planoId, lado, valor, tipo);
  },

  mostrarLista(planoId, lado, itens, tipo) {
    this._listaAtual = itens || [];
    this._listaLado = lado;
    this.fecharLista();
    if (!itens.length) return;
    const input = this.campo(planoId, lado, tipo || "nome");
    if (!input) return;
    const box = document.createElement("div");
    box.id = "ctb-depara-lista";
    box.className = "ctb-depara-lista";
    box.innerHTML = itens.map((c) =>
      `<button type="button"><strong>${this.esc(c.codigo)}</strong> <small>${this.esc(c.id)}</small><br>${this.esc(c.nome)}</button>`
    ).join("");
    box.querySelectorAll("button").forEach((btn, i) => {
      btn.addEventListener("mousedown", (ev) => {
        ev.preventDefault();
        this.escolher(planoId, lado, i);
      });
    });
    document.body.appendChild(box);
    this._listaAtual = itens;
    const r = input.getBoundingClientRect();
    box.style.left = Math.max(8, r.left) + "px";
    box.style.top = (r.bottom + 4) + "px";
    box.style.width = Math.max(320, r.width) + "px";
  },

  escolher(planoId, lado, indice) {
    const conta = (this._listaAtual || [])[indice];
    this.fecharLista();
    if (conta) this.preencher(planoId, lado, conta);
  },

  fecharLista() {
    const box = document.getElementById("ctb-depara-lista");
    if (box) box.remove();
  },

  filtrar(q) {
    this.state.busca = q || "";
    const alvo = this.norm(q);
    document.querySelectorAll("#ctb-depara-tab tbody tr[data-busca]").forEach((tr) => {
      const blob = tr.getAttribute("data-busca") || "";
      tr.style.display = !alvo || blob.indexOf(alvo) >= 0 ? "" : "none";
    });
  },

  ordenar(campo) {
    if (this.state.ordem === campo) this.state.dir = this.state.dir === 1 ? -1 : 1;
    else {
      this.state.ordem = campo;
      this.state.dir = 1;
    }
    this.pintar();
  },

  async setEmpresa(id) {
    this.fecharLista();
    this.state.empresaId = String(id);
    this.state.busca = "";
    const pars = this.parceirosDa(id);
    this.state.parceiroId = pars.length ? pars[0].id : "";
    this.escolherCentro();
    const pronta = this.state.contasEmp === String(id) && this.state.contas.length;
    if (!pronta) {
      this.state.lendo = true;
      this.state.progresso = 8;
    }
    this.pintar();
    await this.carregarContas(this.state.empresaId);
    this.pararBarra();
    this.state.lendo = false;
    this.pintar();
  },

  setParceiro(id) {
    this.fecharLista();
    this.state.parceiroId = String(id);
    this.state.busca = "";
    this.escolherCentro();
    this.pintar();
  },

  setCentro(id) {
    this.fecharLista();
    this.state.ccId = String(id || "");
    this.state.busca = "";
    this.pintar();
  },

  linhasOrdenadas() {
    const lista = this.planosDaEmpresa(this.state.empresaId).slice();
    const campo = this.state.ordem;
    const dir = this.state.dir === -1 ? -1 : 1;
    const app = window.ContabilApp;
    lista.sort((a, b) => {
      const la = this.linha(a.id);
      const lb = this.linha(b.id);
      let va = "";
      let vb = "";
      if (campo === "plano") { va = this.formatarPlano(a.id); vb = this.formatarPlano(b.id); }
      else if (campo === "planoNome") { va = a.nome; vb = b.nome; }
      else if (campo === "deb") { va = la.deb.codigo; vb = lb.deb.codigo; }
      else { va = la.cre.codigo; vb = lb.cre.codigo; }
      let c = 0;
      if ((campo === "plano" || campo === "deb" || campo === "cre") && app && app.compararCodigo) c = app.compararCodigo(va, vb);
      else c = String(va).localeCompare(String(vb), "pt-BR", { numeric: true, sensitivity: "base" });
      return c * dir;
    });
    return lista;
  },

  /* 23/12/2026: sugestões pelos lançamentos contábeis do Sienge (api/_lib/depara-sugestao.js). Só administrador.
     Revisão antes de gravar; só preenche linha vazia; a conta precisa existir no plano contábil da empresa. */
  ehAdmin() {
    return typeof window.crmAdministradorReal === "function" && window.crmAdministradorReal();
  },

  contaDoPlano(texto) {
    const t = String(texto || "").trim();
    const dig = this.digitos(t);
    return (this.state.contas || []).find((c) => c.analitica !== false && (String(c.id) === t || String(c.codigo) === t || (dig && this.digitos(c.codigo) === dig)))
      || (this.state.contas || []).find((c) => String(c.id) === t || String(c.codigo) === t) || null;
  },

  /* Linha já gravada (algum lado preenchido) não é sobrescrita pela sugestão. */
  linhaGravada(parceiroId, cc, plano) {
    const bruto = this.linhaBruta(parceiroId, String(cc), plano);
    const deb = this.contaCheia(this.ladoDe(bruto, "deb"));
    const cre = this.contaCheia(this.ladoDe(bruto, "cre"));
    return deb.codigo || cre.codigo ? { deb, cre } : null;
  },

  rotuloConta(c) {
    return c ? c.codigo + " · " + c.id + " · " + c.nome : "";
  },

  async sugerir() {
    const s = this.state;
    const p = this.parceiroAtual();
    const centros = this.centrosDo(p).map((c) => c.id);
    if (!p || !centros.length) return;
    s.sug = { rodando: true, aberto: true, msg: "Lendo títulos e lançamentos contábeis dos últimos 6 meses no Sienge…", erro: "", linhas: [], parceiroId: p.id };
    this.pintar();
    const chamar = async (reiniciar) => {
      const r = await fetch("/api/depara-sugestao", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ acao: "sugerir", empresa: s.empresaId, parceiroId: p.id, centros, reiniciar }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || ("Erro " + r.status));
      return j;
    };
    try {
      await this.carregarContas(s.empresaId);
      let j = await chamar(true);
      for (let i = 0; i < 40 && j.fase !== "concluido"; i++) {
        if (j.erro) throw new Error(j.erro + (j.acesso && j.acesso !== "ok" ? " · acesso à contabilidade: " + j.acesso : ""));
        s.sug.msg = "Lendo lançamentos contábeis: " + j.i + " de " + j.de + " meses × centros…";
        this.pintar();
        j = await chamar(false);
      }
      if (j.fase !== "concluido") throw new Error("A leitura continua no servidor. Clique de novo em alguns minutos.");
      const res = j.resultado || {};
      const nomes = {};
      (s.planos || []).forEach((c) => { nomes[c.id] = c.nome; });
      s.sug.linhas = (res.sugestoes || []).map((x, i) => {
        const deb = this.contaDoPlano(x.debito);
        const cre = this.contaDoPlano(x.credito);
        const gravada = this.linhaGravada(p.id, x.cc, x.plano);
        const ok = !!deb && !!cre && !gravada;
        return Object.assign({}, x, {
          idx: i,
          planoNome: nomes[x.plano] || x.planoNome || "",
          debObj: deb,
          creObj: cre,
          gravada,
          pode: ok,
          marcada: ok && x.maisUsado === true && x.vezes >= 2
        });
      });
      s.sug.msg = "Acesso à contabilidade: ok · " + (res.lancamentos || 0) + " lançamentos e " + (res.titulos || 0) + " títulos lidos ("
        + String(res.de || "").split("-").reverse().join("/") + " a " + String(res.ate || "").split("-").reverse().join("/") + ")"
        + (res.semTitulo ? " · " + res.semTitulo + " lançamentos sem título ligado (não entram)" : "") + ".";
    } catch (e) {
      s.sug.erro = e.message;
      s.sug.msg = "";
    } finally {
      s.sug.rodando = false;
      this.pintar();
    }
  },

  marcarSug(idx, v) {
    const l = this.state.sug && this.state.sug.linhas[idx];
    if (l && l.pode) l.marcada = !!v;
  },

  fecharSug() {
    this.state.sug = null;
    this.pintar();
  },

  async aplicarSug() {
    const sg = this.state.sug;
    if (!sg) return;
    const escolhidas = sg.linhas.filter((l) => l.marcada && l.pode && l.debObj && l.creObj);
    if (!escolhidas.length) return;
    const texto = "Gravar " + escolhidas.length + " conta(s) no de-para deste parceiro? Só linhas vazias são preenchidas; nada é enviado ao Sienge.";
    const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm(texto) : window.confirm(texto);
    if (!ok) return;
    const mapa = this.mapaDo(sg.parceiroId);
    escolhidas.forEach((l) => {
      if (this.linhaGravada(sg.parceiroId, l.cc, l.plano)) return;
      if (!mapa._porCc[l.cc] || typeof mapa._porCc[l.cc] !== "object") mapa._porCc[l.cc] = {};
      const conta = (c) => ({ codigo: String(c.codigo || ""), reduzida: String(c.id || ""), nome: String(c.nome || "") });
      mapa._porCc[l.cc][String(l.plano)] = { debito: conta(l.debObj), credito: conta(l.creObj) };
    });
    await this.salvar();
    this.state.sug = null;
    this.pintar();
  },

  sugHtml() {
    const sg = this.state.sug;
    if (!sg || !sg.aberto) return "";
    const br = (d) => String(d || "").slice(0, 10).split("-").reverse().join("/");
    const contaTd = (obj, id) => obj ? this.esc(this.rotuloConta(obj)) : `<span style="color:#b91c1c">${this.esc(id)} não está no plano contábil</span>`;
    const linhas = (sg.linhas || []).map((l) => `<tr${l.pode ? "" : ' style="opacity:.6"'}>
        <td><input type="checkbox" ${l.marcada ? "checked" : ""} ${l.pode ? "" : "disabled"} onchange="ContabilDepara.marcarSug(${l.idx}, this.checked)"></td>
        <td>${this.esc(l.cc)}</td>
        <td>${this.esc(this.formatarPlano(l.plano))} ${this.esc(l.planoNome)}</td>
        <td>${contaTd(l.debObj, l.debito)}</td>
        <td>${contaTd(l.creObj, l.credito)}</td>
        <td>${br(l.data)}</td>
        <td class="num">${l.vezes} de ${l.total} · ${l.meses} mês(es)</td>
        <td>${l.gravada ? this.esc("D " + (l.gravada.deb.codigo || "—") + " / C " + (l.gravada.cre.codigo || "—")) : "—"}</td>
        <td>${l.alternativa ? this.esc("D " + l.alternativa.debito + " / C " + l.alternativa.credito + " (" + l.alternativa.vezes + "×, último " + br(l.alternativa.data) + ")") : ""}</td>
      </tr>`).join("");
    const marcadas = (sg.linhas || []).filter((l) => l.marcada).length;
    return `<div style="position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:80;display:flex;align-items:center;justify-content:center;padding:16px;" onclick="if(event.target===this)ContabilDepara.fecharSug()">
      <div style="background:#fff;border-radius:12px;width:min(1100px,96vw);max-height:86vh;overflow:auto;padding:18px 20px;" role="dialog" aria-label="Sugestões do Sienge">
        <div style="display:flex;justify-content:space-between;gap:12px;align-items:center;">
          <h3 style="margin:0;color:#0f766e;">Sugestões pelos lançamentos contábeis do Sienge</h3>
          <span style="display:flex;gap:8px;">
            ${sg.linhas && sg.linhas.length && !sg.rodando ? `<button type="button" class="btn btn-primary btn-sm" id="ctb-dp-aplicar" onclick="ContabilDepara.aplicarSug()">Aplicar marcadas</button>` : ""}
            <button type="button" class="btn btn-fechar" onclick="ContabilDepara.fecharSug()">Fechar</button>
          </span>
        </div>
        <p style="margin:8px 0;color:#64748b;font-size:.84rem;">Débito e crédito do último lançamento contábil de cada plano, em cada centro de custo (o plano vem do título do lançamento). Se outro par foi mais usado, ele aparece em "Outro par". Vem marcada quando o último par também é o mais usado e apareceu pelo menos duas vezes. Linha já preenchida não muda.</p>
        ${sg.msg ? `<p style="margin:4px 0;color:#0f766e;font-size:.85rem;">${this.esc(sg.msg)}</p>` : ""}
        ${sg.erro ? `<p style="margin:4px 0;color:#b91c1c;font-size:.85rem;">${this.esc(sg.erro)}</p>` : ""}
        ${sg.rodando ? `<div class="loading-spinner" aria-hidden="true"></div>` : ""}
        ${linhas ? `<table class="cc-table">
          <thead><tr><th></th><th>Centro</th><th>Plano financeiro</th><th>Débito</th><th>Crédito</th><th>Último lançamento</th><th class="num">Vezes</th><th>Já gravado</th><th>Outro par</th></tr></thead>
          <tbody>${linhas}</tbody>
        </table><p style="margin:6px 0 0;font-size:.8rem;color:#64748b;">${marcadas} marcada(s).</p>` : (!sg.rodando && !sg.erro ? "<p>Nenhum lançamento ligado a título nos centros deste parceiro.</p>" : "")}
      </div>
    </div>`;
  },

  pintar() {
    const root = document.getElementById("ctb-depara-root");
    if (!root) return;
    const s = this.state;
    const pode = this.podeEditar();
    const dis = pode ? "" : " disabled";
    const th = (campo, rotulo) =>
      `<th onclick="ContabilDepara.ordenar('${campo}')">${rotulo} <i data-lucide="chevrons-up-down" style="width:11px;vertical-align:middle;"></i></th>`;
    const empresas = s.empresas.map((e) =>
      `<button type="button" role="tab" aria-selected="${e.id === s.empresaId}" class="ml-tab${e.id === s.empresaId ? " is-active" : ""}" onclick="ContabilDepara.setEmpresa('${this.esc(e.id)}')"><i data-lucide="building-2"></i> ${this.esc(e.rotulo)}</button>`
    ).join("");
    const pars = this.parceirosDa(s.empresaId);
    const sub = pars.map((p) =>
      `<button type="button" role="tab" aria-selected="${p.id === s.parceiroId}" class="ctb-dp-pill${p.id === s.parceiroId ? " is-active" : ""}" onclick="ContabilDepara.setParceiro('${this.esc(p.id)}')">${this.esc(this.rotuloParceiro(p))}</button>`
    ).join("");
    const centros = this.centrosDo(this.parceiroAtual());
    const ccs = centros.map((c) => {
      const dica = c.nome ? (c.id + " " + c.nome) : c.id;
      return `<button type="button" role="tab" aria-selected="${c.id === s.ccId}" class="ctb-dp-pill${c.id === s.ccId ? " is-active" : ""}" title="${this.esc(dica)}" onclick="ContabilDepara.setCentro('${this.esc(c.id)}')"><b>${this.esc(c.id)}</b>${c.nome ? `<span>${this.esc(c.nome)}</span>` : ""}</button>`;
    }).join("");
    const busca = this.norm(s.busca);
    let ligadas = 0, total = 0;
    const linhas = this.linhasOrdenadas().map((c) => {
      const m = this.linha(c.id);
      total++; if (m.deb.codigo && m.cre.codigo) ligadas++;
      const cod = this.formatarPlano(c.id);
      const blob = this.norm(cod + " " + c.nome + " " + [m.deb, m.cre].map((x) => x.codigo + " " + x.reduzida + " " + x.nome).join(" "));
      const esconde = busca && blob.indexOf(busca) < 0 ? " style=\"display:none;\"" : "";
      const pid = this.esc(c.id);
      const inp = (lado, tipo, valor, ph, larg) => `<input class="ctb-depara-inp ctb-dp-${tipo}" data-lado="${lado}" value="${this.esc(valor)}" placeholder="${ph}" style="width:${larg}"${dis} oninput="ContabilDepara.onCampo('${pid}','${lado}','${tipo}', this.value)" onkeydown="if(event.key==='Enter'){event.preventDefault();ContabilDepara.escolher('${pid}','${lado}',0)}" onblur="ContabilDepara.aoSair('${pid}','${lado}')">`;
      const lado = (l, x) => `<td class="ctb-dp-lado"><div style="display:grid;grid-template-columns:7.5em 5em 1fr;gap:4px;min-width:330px;">${inp(l, "conta", x.codigo, "Conta", "100%")}${inp(l, "red", x.reduzida, "Reduzida", "100%")}${inp(l, "nome", x.nome, "Nome da conta", "100%")}</div></td>`;
      return `<tr data-plano="${pid}" data-busca="${this.esc(blob)}"${esconde}>
        <td class="ctb-dp-cod">${this.esc(cod)}</td>
        <td>${this.esc(c.nome)}</td>
        ${lado("deb", m.deb)}
        ${lado("cre", m.cre)}
      </tr>`;
    }).join("");
    const vazio = !s.empresas.length
      ? "Nenhuma parceria cadastrada. Ao criar uma em Prestação de contas → Configurações, a aba da empresa e a do parceiro aparecem aqui."
      : (!centros.length && s.parceiroId
        ? "Este parceiro ainda não tem centro de custo na parceria."
        : (!s.planos.length ? "O plano financeiro desta empresa ainda não carregou." : "Nenhuma conta de resultado neste filtro."));
    const tabela = s.empresas.length && centros.length && !s.lendo;
    const carga = s.lendo ? `<div class="ml-load">
        <div class="loading-spinner" aria-hidden="true"></div>
        <div class="loading-status-text">Carregando as contas contábeis…</div>
        <div class="ml-load-track"><div class="loading-progress-bar" style="width:${Math.max(8, Math.min(100, s.progresso || 8))}%"></div></div>
      </div>` : "";
    root.innerHTML = `<div class="cc-page ctb-depara">
      ${s.empresas.length ? `<div class="ml-tabs ctb-depara-tabs" role="tablist">${empresas}</div>` : ""}
      ${sub || ccs ? `<div class="ctb-dp-barra">
        ${sub ? `<div class="ctb-dp-grupo"><span class="ctb-dp-rot"><i data-lucide="handshake"></i> Parceiro</span><div class="ctb-dp-pills" role="tablist">${sub}</div></div>` : ""}
        ${ccs ? `<div class="ctb-dp-grupo"><span class="ctb-dp-rot"><i data-lucide="landmark"></i> Centro de custo</span><div class="ctb-dp-pills" role="tablist">${ccs}</div></div>` : ""}
        ${tabela ? `<div class="ctb-dp-grupo ctb-dp-busca"><span class="ctb-dp-rot"><i data-lucide="search"></i> Buscar</span>
          <input type="search" class="ctb-depara-inp" value="${this.esc(s.busca)}" placeholder="Plano financeiro, conta ou nome" oninput="ContabilDepara.filtrar(this.value)">
          <small>${ligadas} de ${total} planos com débito e crédito</small>
          ${pode && this.ehAdmin() ? `<button type="button" class="btn btn-outline btn-sm" id="ctb-dp-sugerir" ${s.sug && s.sug.rodando ? "disabled" : ""} onclick="ContabilDepara.sugerir()" title="Lê os lançamentos contábeis dos últimos 6 meses e sugere o débito e o crédito de cada plano, por centro de custo">Sugerir pelo Sienge</button>` : ""}</div>` : ""}
      </div>` : ""}
      ${carga}
      ${s.erro && !s.lendo ? `<p class="ctb-eq-status" style="color:#b91c1c;margin:0 0 8px;">${this.esc(s.erro)}</p>` : ""}
      ${tabela ? `<div class="cc-scroll">
        <table class="cc-table ctb-eq" id="ctb-depara-tab">
          <thead><tr>
            ${th("plano", "Plano financeiro")}
            ${th("planoNome", "Nome")}
            ${th("deb", "Débito (conta · reduzida · nome)")}
            ${th("cre", "Crédito (conta · reduzida · nome)")}
          </tr></thead>
          <tbody>${linhas || `<tr><td colspan="4" style="text-align:center;padding:30px;">${this.esc(vazio)}</td></tr>`}</tbody>
        </table>
      </div>` : (s.lendo ? "" : `<p class="ctb-eq-help">${this.esc(vazio)}</p>`)}
      ${this.sugHtml()}
    </div>`;
    if (window.lucide && typeof window.lucide.createIcons === "function") window.lucide.createIcons();
  }
};

document.addEventListener("click", (ev) => {
  const lista = document.getElementById("ctb-depara-lista");
  if (!lista) return;
  if (ev.target.closest && (ev.target.closest("#ctb-depara-lista") || ev.target.closest(".ctb-dp-conta") || ev.target.closest(".ctb-dp-red") || ev.target.closest(".ctb-dp-nome"))) return;
  ContabilDepara.fecharLista();
});

window.ContabilDepara = ContabilDepara;
