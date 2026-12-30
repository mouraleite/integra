// Mútuo — Acerto de despesa entre empresas e Mútuo entre empresas (projeto "Acerto de Mútuo" da Danielle).
// Lê no Sienge o que a Moura Leite pagou pela conta 99391-6 em nome das SPEs, apura por empresa,
// gera a Nota de Débito (Excel do modelo oficial + PDF) e, no Acerto de despesa, cria o título a pagar no Sienge.
window.MutuoApp = {
  CONTA: "99391-6",
  CREDOR_MOURA_LEITE: 7,
  DEPARTAMENTO_TESOURARIA: 31,
  // Última ND emitida na pasta "20 - NOTAS DE DÉBITO\MLDU" fora do Integra (ND 49 - ITATINGA - MUTUO, 27/11/2026,
  // feita à mão porque a geração do título falhou). A próxima ND do Integra parte daqui.
  ND_PISO: 49,
  MODELO_XLSX: "assets/modelos/nota-debito.xlsx",
  LOGO_ND: "assets/marca/logo-nota-debito.png",
  MESES: ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"],

  EMPRESAS: {
    ITU: {
      nome: "Terras de Itu", razao: "TERRAS DE ITU EMPREENDIMENTOS & PARTICIPAÇÕES LTDA",
      endereco: "AV. DR. OTAVIANO PEREIRA MENDES, 747 SL 1 ANDAR 2 - CENTRO", municipio: "ITU - SP",
      cep: "13301-903", cnpj: "61.328.563/0001-06", siengeId: 4, aba: "ND - ALTAVISTA", cor: "#2563eb"
    },
    RAMOS: {
      nome: "Reserva dos Ramos", razao: "RESERVA DOS RAMOS I SPE LTDA",
      endereco: "R CAPITAO LISBOA, 715 - CENTRO", municipio: "TATUÍ - SP",
      cep: "18270-070", cnpj: "57.600.844/0001-90", siengeId: 28, aba: "RAMOS", cor: "#059669"
    },
    ITATINGA: {
      nome: "Novo Horizonte Itatinga", razao: "NOVO HORIZONTE ITATINGA EMPREENDEDORA SPE LTDA",
      endereco: "R CAMPOS SALLES, 2175 - VILA SÔNIA", municipio: "BOTUCATU - SP",
      cep: "18607-750", cnpj: "64.860.139/0001-98", siengeId: 32, aba: "ITATINGA", cor: "#d97706"
    },
    TAGUAI: {
      nome: "SPE Taguaí III", razao: "SPE TAGUAÍ EMPREENDEDORA JARDIM DOS IPÊS III LTDA",
      endereco: "R CAMPOS SALLES, 2175 - VILA SÔNIA", municipio: "BOTUCATU - SP",
      cep: "18607-750", cnpj: "68.346.834/0001-97", siengeId: 36, aba: "TAGUAÍ", cor: "#7c3aed"
    }
  },

  // Acerto de despesa: gera ND e título a pagar (credor Moura Leite) no Sienge.
  CENTROS_ACERTO: [
    { chave: "ITU - RESERVA ALTAVISTA I - MLDU", empresa: "ITU", rotulo: "Itu - Altavista I", tagArquivo: "ITU",
      tipo: "folha", planosDespesa: ["21001", "21101"], ccIds: [15302], nomeCc: "ALTAVISTA I - MLDU",
      titulo: { costCenterId: 15300, paymentCategoriesId: "2030103" } },
    { chave: "TATUÍ - RESERVA DOS RAMOS - MLDU", empresa: "RAMOS", rotulo: "Tatuí - Reserva dos Ramos", tagArquivo: "RAMOS",
      tipo: "folha", planosDespesa: ["21001", "21101"], ccIds: [14702], nomeCc: "RAMOS - MLDU",
      titulo: { costCenterId: 14704, paymentCategoriesId: "2030103" } },
    { chave: "TAGUAI - JARDIM DOS IPÊS III - OBRA", empresa: "TAGUAI", rotulo: "Taguaí - Obra", tagArquivo: "SPE TAGUAÍ - OBRA",
      tipo: "obra", planosDespesa: [], ccIds: [15600, 15610, 15611, 15612],
      titulo: { costCenterId: 17712, paymentCategoriesId: "202020201" } },
    { chave: "TAGUAI - JARDIM DOS IPÊS III - CML", empresa: "TAGUAI", rotulo: "Taguaí - Comercial/MKT", tagArquivo: "SPE TAGUAÍ - CML",
      tipo: "cml", planosDespesa: [], ccIds: [15613, 15614],
      titulo: { costCenterId: 17714, paymentCategoriesId: "202030403" } }
  ],

  // Mútuo entre empresas: 1 ND por empresa, sem título no Sienge. Todos os planos financeiros.
  CENTROS_MUTUO: [
    { chave: "MUTUO - TERRAS DE ITU", empresa: "ITU", rotulo: "Terras de Itu", tagArquivo: "ITU - MUTUO", tipo: "mutuo",
      ccIds: [15300, 15301, 15310, 15311, 15312, 15313, 15314, 15315, 70400] },
    { chave: "MUTUO - RESERVA DOS RAMOS", empresa: "RAMOS", rotulo: "Reserva dos Ramos", tagArquivo: "RAMOS - MUTUO", tipo: "mutuo",
      ccIds: [14703, 14704] },
    { chave: "MUTUO - ITATINGA", empresa: "ITATINGA", rotulo: "Novo Horizonte Itatinga", tagArquivo: "ITATINGA - MUTUO", tipo: "mutuo",
      ccIds: [16103, 16104, 16110, 16111, 16112, 16113, 16114, 16115, 73200] },
    { chave: "MUTUO - SPE TAGUAÍ III", empresa: "TAGUAI", rotulo: "SPE Taguaí III", tagArquivo: "SPE TAGUAÍ - MUTUO", tipo: "mutuo",
      ccIds: [17701, 17702, 17710, 17711, 17712, 17713, 17714, 17715, 73600] }
  ],

  operacao: "ACERTO_DESPESA",
  empresa: "TODAS",
  mesAno: "",
  aba: "despesas",
  busca: "",
  loading: false,
  progresso: "",
  erro: "",
  lancamentos: [],
  totais: {},
  ndPrevistas: {},
  consultado: false,
  executando: false,
  resultado: null,
  historico: [],
  historicoCarregado: false,
  // NDs já emitidas no mês consultado (chave → registro) e o que ficou fora delas.
  histMes: null,
  histMesErro: false,
  compMarcados: {},
  sort: { key: "data", dir: "desc" },
  // Configurações (Acerto de despesa): plano financeiro do título por credor da despesa.
  CFG_CHAVE: "mutuo/planos_por_credor",
  regras: [],
  cfgCarregada: false,
  cfgCarregando: false,
  cfgErro: "",
  cfgSalvando: false,
  planosSienge: null,
  cfgCredor: "",
  cfgPlano: "",
  cfgEmpresas: [],
  cfgEditId: "",
  cfgAberto: "",
  cfgCredorBusca: "",
  cfgPlanoBusca: "",
  cfgAviso: "",
  cfgRegrasAberto: true,
  cfgAba: "credor",
  credoresBase: null,
  _gen: 0,
  _urls: [],

  // ---------- utilidades ----------
  esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  },
  money(v) {
    return (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  },
  brl(v) {
    return "R$ " + this.money(v);
  },
  norm(v) {
    return String(v == null ? "" : v).normalize("NFKD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
  },
  iso(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  },
  hojeIso() {
    return this.iso(new Date());
  },
  fmtData(iso) {
    const p = String(iso || "").slice(0, 10).split("-");
    return p.length === 3 && p[0] ? p[2] + "/" + p[1] + "/" + p[0] : "—";
  },
  r2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  },
  competencia() {
    const v = this.mesAno || this.hojeIso().slice(0, 7);
    const [ano, mes] = v.split("-").map(Number);
    return { ano, mes, aaaamm: String(ano) + String(mes).padStart(2, "0"), label: String(mes).padStart(2, "0") + "/" + ano, mesAno: this.MESES[mes - 1] + "/" + ano };
  },
  ehMutuo() {
    return this.operacao === "MUTUO";
  },
  centros() {
    return this.ehMutuo() ? this.CENTROS_MUTUO : this.CENTROS_ACERTO;
  },
  centrosFiltrados() {
    return this.centros().filter((c) => this.empresa === "TODAS" || c.empresa === this.empresa);
  },
  podeExecutar() {
    return typeof window.hasCrmPerm === "function" && window.hasCrmPerm("sub_fin_cb_mutuo_editar") === true;
  },

  // Dia 29 (ou o último do mês, se menor); se não for dia útil em SP, recua até o dia útil anterior.
  diaDoAcerto(ano, mes) {
    const ultimo = new Date(ano, mes, 0).getDate();
    const d = new Date(ano, mes - 1, Math.min(29, ultimo), 12);
    const util = (x) => (typeof window.isBusinessDayIso === "function"
      ? window.isBusinessDayIso(this.iso(x))
      : [0, 6].indexOf(x.getDay()) < 0);
    for (let i = 0; i < 15 && !util(d); i++) d.setDate(d.getDate() - 1);
    return this.iso(d);
  },

  // ---------- Sienge ----------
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
    const headers = Object.assign({ Authorization: this.siengeAuth(), Accept: "application/json" }, opts.headers || {});
    opts.headers = headers;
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
      if (res.status !== 429 && res.status < 500) break;
      await espera([2000, 5000, 10000][t]);
    }
    throw ultimo;
  },

  async bulkOutcome(inicio, fim, selectionType) {
    const ep = "/bulk-data/v1/outcome?startDate=" + inicio + "&endDate=" + fim
      + "&selectionType=" + selectionType + "&correctionIndexerId=0&correctionDate=" + fim
      + (selectionType === "P" ? "&withBankMovements=true" : "");
    const buscar = typeof window.siengeFetchWithRetry === "function" ? window.siengeFetchWithRetry : null;
    if (!buscar) throw new Error("A consulta ao Sienge não está disponível.");
    try {
      const payload = await buscar(ep, 3);
      return (payload && payload.data) || (Array.isArray(payload) ? payload : []);
    } catch (err) {
      const grande = Number(err && err.status) === 507 || /\b507\b/.test(String((err && err.message) || ""));
      if (!grande || inicio >= fim) throw err;
      const a = new Date(inicio + "T12:00:00");
      const b = new Date(fim + "T12:00:00");
      const meio = new Date(a.getTime() + Math.floor((b - a) / 2));
      const prox = new Date(meio.getTime() + 86400000);
      const esq = await this.bulkOutcome(inicio, this.iso(meio), selectionType);
      const dir = await this.bulkOutcome(this.iso(prox), fim, selectionType);
      return esq.concat(dir);
    }
  },

  planoAcerto(cat) {
    const id = String(cat.financialCategoryId || "").replace(/\./g, "").trim();
    const nome = this.norm(cat.financialCategoryName);
    if (id === "21001" || id === "210" || nome.indexOf("REEMBOLS") >= 0) return "2.10.01 - Despesas Reembolsáveis";
    if (id === "21101" || id === "211" || nome.indexOf("ADIANTAMENTO") >= 0) return "2.11.01 - Adiantamentos a Fornecedores";
    return null;
  },

  // Lista vazia = todos os planos. Com lista, só despesas desses planos entram no centro.
  planoDoCentro(c, cat) {
    const lista = (c.planosDespesa || []).map(String);
    if (!lista.length) return this.planoLivre(cat);
    const pa = this.planoAcerto(cat);
    if (pa && lista.indexOf(pa.slice(0, 7).replace(/\./g, "")) >= 0) return pa;
    const id = String(cat.financialCategoryId || "").replace(/\./g, "").trim();
    return lista.indexOf(id) >= 0 ? this.planoLivre(cat) : null;
  },

  planoLivre(cat) {
    const id = String(cat.financialCategoryId || "");
    const nome = cat.financialCategoryName || "";
    return id && nome ? id + " - " + nome : (nome || id || "Geral");
  },

  // Regras da Danielle (relatorio_api.py) para achar o centro de cada rateio.
  identificar(cat) {
    const ccId = Number(cat.costCenterId);
    if (this.ehMutuo()) {
      if (!Number.isFinite(ccId)) return null;
      const c = this.CENTROS_MUTUO.find((x) => x.ccIds.indexOf(ccId) >= 0);
      return c ? { centro: c, plano: this.planoLivre(cat) } : null;
    }
    const nomeCc = this.norm(cat.costCenterName);
    for (const c of this.CENTROS_ACERTO) {
      let bate;
      if (c.empresa === "TAGUAI") {
        if (Number.isFinite(ccId) && ccId) bate = c.ccIds.indexOf(ccId) >= 0;
        else {
          const ipes3 = nomeCc.indexOf("TAGUAI") >= 0 && nomeCc.indexOf("IPES III") >= 0;
          const cml = nomeCc.indexOf("COMERCIAL") >= 0 || nomeCc.indexOf("MARKETING") >= 0;
          bate = ipes3 && (c.tipo === "cml" ? cml : !cml);
        }
      } else {
        bate = nomeCc.indexOf(this.norm(c.chave)) >= 0 || nomeCc.indexOf(this.norm(c.nomeCc)) >= 0 || c.ccIds.indexOf(ccId) >= 0;
      }
      if (!bate) continue;
      const plano = this.planoDoCentro(c, cat);
      return plano ? { centro: c, plano } : null;
    }
    return null;
  },

  registro(item, cat, ident, valor, tipoBaixa, conta, data, situacao) {
    return {
      centro: ident.centro.chave,
      empresa: ident.centro.empresa,
      rotulo: ident.centro.rotulo,
      plano: ident.plano,
      situacao,
      tipoBaixa,
      conta,
      data: String(data || "").slice(0, 10),
      rateio: Number(cat.financialCategoryRate) || 100,
      valor,
      billId: item.billId,
      // Identifica a mesma despesa antes e depois de paga (o valor fica de fora de propósito).
      ref: [item.billId, item.installmentId != null ? item.installmentId : "", cat.costCenterId || ""].join("|"),
      documento: item.documentNumber || "",
      credorId: item.creditorId != null && item.creditorId !== "" ? String(item.creditorId) : "",
      credor: item.creditorName || "",
      centroCusto: (cat.costCenterId ? cat.costCenterId + " - " : "") + (cat.costCenterName || "")
    };
  },

  extrairPagos(itens) {
    const out = [];
    (itens || []).forEach((item) => {
      (item.payments || []).forEach((pg) => {
        const op = pg.operationTypeName || "";
        const opN = this.norm(op);
        if (opN.indexOf("PAGAMENTO") < 0 && opN.indexOf("ADIANTAMENTO") < 0) return;
        (pg.bankMovements || []).forEach((bm) => {
          const conta = String(bm.accountNumber || "").trim();
          if (conta.indexOf(this.CONTA) < 0) return;
          const valorMov = Number(bm.amount) || 0;
          const data = bm.bankMovementDate || pg.paymentDate;
          const cats = (bm.paymentCategories && bm.paymentCategories.length) ? bm.paymentCategories : (item.paymentsCategories || []);
          cats.forEach((cat) => {
            const ident = this.identificar(cat);
            if (!ident) return;
            const rate = Number(cat.financialCategoryRate) || 100;
            const valor = this.r2(valorMov * rate / 100);
            if (valor <= 0) return;
            out.push(this.registro(item, cat, ident, valor, op, conta, data, "PAGO"));
          });
        });
      });
    });
    return out;
  },

  // Títulos em aberto da Moura Leite (empresa 1) vencendo na competência — só no Acerto de despesa.
  extrairAPagar(itens) {
    const out = [];
    (itens || []).forEach((item) => {
      if (Number(item.companyId) !== 1) return;
      if (String(item.forecastDocument || "").trim().toUpperCase() !== "N") return;
      if (String(item.consistencyStatus || "").trim().toUpperCase() !== "S") return;
      const saldo = Number(item.balanceAmount) || 0;
      if (saldo <= 0) return;
      (item.paymentsCategories || []).forEach((cat) => {
        const ident = this.identificar(cat);
        if (!ident) return;
        const rate = Number(cat.financialCategoryRate) || 100;
        const valor = this.r2(saldo * rate / 100);
        if (valor <= 0) return;
        out.push(this.registro(item, cat, ident, valor, "A pagar", "A pagar", item.dueDate, "A_PAGAR"));
      });
    });
    return out;
  },

  // ---------- numeração das Notas de Débito ----------
  // mutuo_meta e mutuo_execucoes (+ _centros) estão no Supabase (window.DadosFinanceiro).
  fb() {
    return window.DadosFinanceiro || null;
  },

  async ultimaNdSienge() {
    const hoje = new Date();
    const ini = new Date(hoje.getTime() - 90 * 86400000);
    try {
      const r = await this.siengeReq("/bills?startDate=" + this.iso(ini) + "&endDate=" + this.iso(hoje) + "&creditorId=" + this.CREDOR_MOURA_LEITE + "&limit=100");
      const lista = (r.body && (r.body.results || r.body.data)) || (Array.isArray(r.body) ? r.body : []);
      let maior = 0;
      lista.forEach((b) => {
        if (String(b.documentIdentificationId || "").trim().toUpperCase() !== "ND") return;
        const m = String(b.documentNumber || "").match(/\d+/);
        if (m) maior = Math.max(maior, Number(m[0]));
      });
      return maior;
    } catch (e) {
      return 0;
    }
  },

  async ultimaNdIntegra() {
    const fb = this.fb();
    if (!fb) return 0;
    try {
      return await fb.lerUltimaNotaDebito();
    } catch (e) {
      return 0;
    }
  },

  async proximaNd() {
    const [sienge, integra] = await Promise.all([this.ultimaNdSienge(), this.ultimaNdIntegra()]);
    return Math.max(this.ND_PISO, sienge, integra) + 1;
  },

  async gravarUltimaNd(numero) {
    const fb = this.fb();
    if (!fb) throw new Error("O banco do Integra (Supabase) não está disponível para registrar a numeração.");
    const atual = await this.ultimaNdIntegra();
    if (numero <= atual) return;
    // RPC registrar_nota_debito_mutuo: só avança (atômico; atualizado_em vem do servidor).
    await fb.registrarNotaDebito(numero, this.usuarioEmail());
  },

  usuarioEmail() {
    try {
      const u = (typeof window.crmUsuarioAcesso === "function" && window.crmUsuarioAcesso()) || (window.AppState && AppState.currentUser) || {};
      return String(u.email || u.mail || "");
    } catch (e) {
      return "";
    }
  },

  // ---------- consulta ----------
  async consultar() {
    const gen = ++this._gen;
    const comp = this.competencia();
    this.loading = true;
    this.erro = "";
    this.resultado = null;
    this.progresso = "Lendo os pagamentos da conta " + this.CONTA + " no Sienge…";
    this.render();
    try {
      const inicio = comp.ano + "-" + String(comp.mes).padStart(2, "0") + "-01";
      const ultimoDia = this.iso(new Date(comp.ano, comp.mes, 0, 12));
      const hoje = this.hojeIso();
      const fimPagos = ultimoDia > hoje && inicio <= hoje ? hoje : ultimoDia;
      const pagos = this.extrairPagos(await this.bulkOutcome(inicio, fimPagos, "P"));
      if (gen !== this._gen) return;
      let aPagar = [];
      if (!this.ehMutuo()) {
        this.progresso = "Lendo os títulos a pagar da Moura Leite que vencem no mês…";
        this.render();
        aPagar = this.extrairAPagar(await this.bulkOutcome(inicio, ultimoDia, "D"));
        if (gen !== this._gen) return;
      }
      this.lancamentos = pagos.concat(aPagar);
      const totais = {};
      this.centros().forEach((c) => { totais[c.chave] = 0; });
      this.lancamentos.forEach((l) => { totais[l.centro] = this.r2((totais[l.centro] || 0) + l.valor); });
      this.totais = totais;
      this.progresso = "Conferindo a numeração das Notas de Débito…";
      this.render();
      const [prox] = await Promise.all([this.proximaNd(), this.lerHistMes(comp)]);
      if (gen !== this._gen) return;
      this.compMarcados = {};
      this.ndPrevistas = {};
      let n = prox;
      this.centrosFiltrados().forEach((c) => {
        if ((this.totais[c.chave] || 0) > 0) this.ndPrevistas[c.chave] = n++;
      });
      this.consultado = true;
    } catch (e) {
      if (gen !== this._gen) return;
      this.erro = "Não foi possível consultar o Sienge: " + ((e && e.message) || e);
    }
    this.loading = false;
    this.progresso = "";
    this.render();
  },

  recalcularNdPrevistas() {
    const nums = Object.values(this.ndPrevistas);
    if (!nums.length) return;
    let n = Math.min.apply(null, nums);
    this.ndPrevistas = {};
    this.centrosFiltrados().forEach((c) => {
      if ((this.totais[c.chave] || 0) > 0) this.ndPrevistas[c.chave] = n++;
    });
  },

  // ---------- Nota de Débito ----------
  descricao(centro, comp) {
    const emp = this.EMPRESAS[centro.empresa];
    const nome = emp.nome;
    const mesAno = comp.mesAno;
    if (centro.tipo === "mutuo") {
      return "Despesas da empresa " + nome + " (documentos lançados na empresa " + nome
        + " e pagos através da conta corrente " + this.CONTA + " da empresa Moura Leite - Mútuo) referente o mês de " + mesAno;
    }
    if (centro.tipo === "obra") {
      return "Despesas de obras da empresa " + nome + " lançadas e pagas através da conta corrente " + this.CONTA
        + " da empresa Moura Leite referente o mês de " + mesAno;
    }
    if (centro.tipo === "cml") {
      return "Despesas comerciais e de marketing da empresa " + nome + " lançadas e pagas através da conta corrente " + this.CONTA
        + " da empresa Moura Leite referente o mês de " + mesAno;
    }
    return "Despesas de folha de pagamento e adiantamentos da empresa " + nome + " lançados e pagos através da conta corrente "
      + this.CONTA + " da empresa Moura Leite referente o mês de " + mesAno + " - Planos 2.10.01 e 2.11.01";
  },

  nomeArquivo(nd, ext) {
    return "ND " + nd.numero + " - " + nd.centro.tagArquivo + (nd.complementarDe ? " - COMPLEMENTAR" : "") + "." + ext;
  },

  serialExcel(iso) {
    const [y, m, d] = String(iso).split("-").map(Number);
    return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000);
  },

  xmlEsc(v) {
    return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },

  trocarCelula(xml, ref, conteudo, tipo) {
    const re = new RegExp('<c r="' + ref + '"([^>]*?)(/>|>[\\s\\S]*?</c>)');
    const m = xml.match(re);
    const estilo = m && /\ss="(\d+)"/.exec(m[1]);
    const s = estilo ? ' s="' + estilo[1] + '"' : "";
    let nova;
    if (tipo === "texto") nova = '<c r="' + ref + '"' + s + ' t="inlineStr"><is><t xml:space="preserve">' + this.xmlEsc(conteudo) + "</t></is></c>";
    else if (tipo === "formula") nova = '<c r="' + ref + '"' + s + "><f>" + conteudo.f + "</f><v>" + conteudo.v + "</v></c>";
    else nova = '<c r="' + ref + '"' + s + ' t="n"><v>' + conteudo + "</v></c>";
    if (!m) throw new Error("O modelo da Nota de Débito não tem a célula " + ref + ".");
    return xml.replace(re, nova);
  },

  async montarXlsx(nd) {
    if (typeof JSZip === "undefined") throw new Error("A biblioteca de planilhas (JSZip) não carregou. Atualize a página.");
    const resp = await fetch(this.MODELO_XLSX + "?v=2", { cache: "no-store" });
    if (!resp.ok) throw new Error("Não encontrei o modelo da Nota de Débito (" + this.MODELO_XLSX + ").");
    const zip = await JSZip.loadAsync(await resp.arrayBuffer());
    let wb = await zip.file("xl/workbook.xml").async("string");
    const rels = await zip.file("xl/_rels/workbook.xml.rels").async("string");
    const abas = [];
    wb.replace(/<sheet [^>]*?name="([^"]+)"[^>]*?r:id="([^"]+)"[^>]*?\/>/g, (all, nome, rid) => {
      abas.push({ nome: nome.replace(/&amp;/g, "&"), rid, tag: all });
      return all;
    });
    // Aba da empresa no modelo; empresa nova (sem aba própria) usa a primeira: o cabeçalho é todo preenchido abaixo.
    const alvo = this.EMPRESAS[nd.centro.empresa].aba;
    let idx = alvo ? abas.findIndex((a) => a.nome === alvo) : -1;
    if (idx < 0) idx = 0;
    if (!abas.length) throw new Error("O modelo da Nota de Débito não tem nenhuma aba.");
    abas.forEach((a, i) => {
      const novo = a.tag.replace(/\sstate="[^"]*"/, "").replace("<sheet ", '<sheet state="' + (i === idx ? "visible" : "hidden") + '" ');
      wb = wb.replace(a.tag, novo);
    });
    wb = wb.replace(/activeTab="\d+"/, 'activeTab="' + idx + '"').replace(/firstSheet="\d+"/, 'firstSheet="' + idx + '"');
    zip.file("xl/workbook.xml", wb);
    const relRe = new RegExp('<Relationship [^>]*Id="' + abas[idx].rid + '"[^>]*>');
    const relTag = (rels.match(relRe) || [""])[0];
    let alvoArq = (/Target="([^"]+)"/.exec(relTag) || [])[1] || "";
    alvoArq = alvoArq.replace(/^\//, "");
    if (alvoArq.indexOf("xl/") !== 0) alvoArq = "xl/" + alvoArq;
    let sheet = await zip.file(alvoArq).async("string");
    const emp = this.EMPRESAS[nd.centro.empresa];
    sheet = this.trocarCelula(sheet, "AI2", nd.numero, "numero");
    sheet = this.trocarCelula(sheet, "AS6", this.serialExcel(nd.emissao), "numero");
    sheet = this.trocarCelula(sheet, "AS7", this.serialExcel(nd.vencimento), "numero");
    sheet = this.trocarCelula(sheet, "L11", emp.razao, "texto");
    sheet = this.trocarCelula(sheet, "L12", emp.endereco, "texto");
    sheet = this.trocarCelula(sheet, "L13", emp.municipio, "texto");
    sheet = this.trocarCelula(sheet, "L14", emp.cep, "texto");
    sheet = this.trocarCelula(sheet, "L15", emp.cnpj, "texto");
    sheet = this.trocarCelula(sheet, "E20", nd.descricao, "texto");
    sheet = this.trocarCelula(sheet, "AM20", nd.valor.toFixed(2), "numero");
    sheet = this.trocarCelula(sheet, "AM36", { f: "SUM(AM20:BA35)", v: nd.valor.toFixed(2) }, "formula");
    sheet = this.trocarCelula(sheet, "AM38", { f: "AM36+AM37", v: nd.valor.toFixed(2) }, "formula");
    zip.file(alvoArq, sheet);
    return zip.generateAsync({ type: "uint8array", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  },

  // Logo da Moura Leite do cabeçalho do PDF (lido uma vez; sem ele a ND sai sem logo).
  async logoNd() {
    if (this._logoNd !== undefined) return this._logoNd;
    try {
      const r = await fetch(this.LOGO_ND + "?v=1");
      if (!r.ok) throw new Error("HTTP " + r.status);
      const blob = await r.blob();
      this._logoNd = await new Promise((ok, erro) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = erro; fr.readAsDataURL(blob); });
    } catch (e) {
      this._logoNd = null;
    }
    return this._logoNd;
  },

  montarPdf(nd, logo) {
    const JsPdf = window.jspdf && window.jspdf.jsPDF;
    if (!JsPdf) throw new Error("A biblioteca de PDF não carregou. Atualize a página.");
    const emp = this.EMPRESAS[nd.centro.empresa];
    const doc = new JsPdf({ unit: "mm", format: "a4" });
    const X = 15, W = 180, R = X + W;
    const cinza = () => doc.setFillColor(217, 217, 217);
    doc.setDrawColor(0);
    doc.setLineWidth(0.3);
    doc.setTextColor(0);
    // Cabeçalho
    doc.rect(X, 18, W, 38);
    doc.line(135, 18, 135, 56);
    doc.line(135, 43, R, 43);
    if (logo) {
      try { doc.addImage(logo, "PNG", 17, 24.7, 24, 22.8); } catch (e) {}
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11.5);
    doc.text("MOURA LEITE DESENVOLVIMENTO &", 44, 25);
    doc.text("URBANIZAÇÃO LTDA.", 44, 31);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.text("Rua Campos Sales, 2.175 - Vila Sônia, Botucatu - SP CEP", 44, 37);
    doc.text("18.607-750  |  CNPJ: 01.066.134/0001-78", 44, 42);
    doc.text("Telefone: 14-99668-7598", 44, 47);
    doc.text("financeiro@mouraleite.com.br", 44, 52);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.text("NOTA DE DÉBITO Nº", 165, 24, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(20);
    doc.text(String(nd.numero), 165, 36, { align: "center" });
    doc.setFontSize(8.5);
    doc.setFont("helvetica", "bold");
    doc.text("Data Emissão:", 172, 49, { align: "right" });
    doc.text("Data Vencimento:", 172, 54, { align: "right" });
    doc.setFont("helvetica", "normal");
    doc.text(this.fmtData(nd.emissao), 193, 49, { align: "right" });
    doc.text(this.fmtData(nd.vencimento), 193, 54, { align: "right" });
    // Tomador
    cinza();
    doc.rect(X, 58, W, 5, "F");
    doc.setFont("helvetica", "bold");
    doc.text("TOMADOR", X + 1, 61.7);
    const linhas = [["RAZÃO SOCIAL:", emp.razao], ["ENDEREÇO:", emp.endereco], ["MUNICÍPIO/ ESTADO:", emp.municipio], ["CEP:", emp.cep], ["CNPJ:", emp.cnpj]];
    linhas.forEach((l, i) => {
      const y = 68 + i * 5;
      doc.setFont("helvetica", "bold");
      doc.text(l[0], X + 1, y);
      doc.setFont("helvetica", "normal");
      doc.text(String(l[1] || ""), 52, y);
    });
    // Itens
    cinza();
    doc.rect(X, 95, W, 5, "F");
    doc.setFont("helvetica", "bold");
    doc.text("ITEM", X + 1, 98.7);
    doc.text("DESCRIÇÃO", 87, 98.7, { align: "center" });
    doc.text("VALOR", 170, 98.7, { align: "center" });
    const colItem = 27, colValor = 145;
    let y = 101;
    for (let i = 1; i <= 8; i++) {
      const h = i === 1 ? 14 : 9.5;
      doc.rect(X, y, W, h);
      doc.line(colItem, y, colItem, y + h);
      doc.line(colValor, y, colValor, y + h);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.text(String(i), (X + colItem) / 2, y + h / 2 + 1, { align: "center" });
      if (i === 1) {
        const txt = doc.splitTextToSize(nd.descricao, colValor - colItem - 3);
        doc.text(txt.slice(0, 4), colItem + 1.5, y + 3.6);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9);
        doc.text(this.money(nd.valor), 170, y + h / 2 + 1, { align: "center" });
      }
      y += h;
    }
    // Totais
    cinza();
    doc.rect(X, y, W, 15, "FD");
    doc.line(colValor, y, colValor, y + 15);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text("VALOR TOTAL DA NOTA DE DÉBITO", colValor - 1.5, y + 4.2, { align: "right" });
    doc.text("Outras Retenções/ descontos", colValor - 1.5, y + 8.7, { align: "right" });
    doc.text("Valor a Pagar", colValor - 1.5, y + 13.2, { align: "right" });
    doc.text(this.money(nd.valor), 170, y + 4.2, { align: "center" });
    doc.text("0,00", 170, y + 8.7, { align: "center" });
    doc.text(this.money(nd.valor), 170, y + 13.2, { align: "center" });
    y += 17;
    // Observações
    cinza();
    doc.rect(X, y, W, 5, "F");
    doc.setFontSize(8.5);
    doc.text("OBSERVAÇÕES:", X + 1, y + 3.7);
    y += 5;
    doc.rect(X, y, W, 50);
    doc.setFont("helvetica", "normal");
    ["Dados para pagamento:", "MOURA LEITE DESENVOLVIMENTO E URBANIZAÇÃO LTDA.", "CNPJ: 01.066.134/0001-78", "Banco: Itaú",
      "Agência: 0223 Conta Corrente: " + this.CONTA, "Ted"].forEach((t, i) => doc.text(t, X + 1, y + 4.5 + i * 4.6));
    return new Uint8Array(doc.output("arraybuffer"));
  },

  // extra (ND complementar): { valor, complementarDe }.
  async montarNotas(centros, primeiroNumero, extra) {
    const x = extra || {};
    const comp = this.competencia();
    const hoje = this.hojeIso();
    const notas = [];
    let n = primeiroNumero;
    const logo = await this.logoNd();
    for (const c of centros) {
      const valor = this.r2(x.valor != null ? x.valor : (this.totais[c.chave] || 0));
      if (valor <= 0) continue;
      const nd = { centro: c, numero: n++, valor, emissao: hoje, vencimento: hoje, descricao: this.descricao(c, comp), comp };
      if (x.complementarDe) {
        nd.complementarDe = x.complementarDe;
        nd.descricao = "Complementar à ND " + x.complementarDe + ": " + nd.descricao;
      }
      nd.pdf = this.montarPdf(nd, logo);
      nd.xlsx = await this.montarXlsx(nd);
      nd.nomePdf = this.nomeArquivo(nd, "pdf");
      nd.nomeXlsx = this.nomeArquivo(nd, "xlsx");
      notas.push(nd);
    }
    return notas;
  },

  linkLocal(bytes, tipo) {
    const url = URL.createObjectURL(new Blob([bytes], { type: tipo }));
    this._urls.push(url);
    return url;
  },

  liberarLinks() {
    this._urls.forEach((u) => { try { URL.revokeObjectURL(u); } catch (e) {} });
    this._urls = [];
  },

  // "Gerar ND": prévia dos arquivos, sem gravar nada e sem consumir numeração.
  async gerarPrevia() {
    if (!this.consultado) return alert("Consulte as despesas primeiro.");
    const centros = this.centrosFiltrados().filter((c) => (this.totais[c.chave] || 0) > 0);
    if (!centros.length) return alert("Nenhuma empresa com valor nesta competência.");
    this.executando = true;
    this.progresso = "Montando as Notas de Débito (prévia)…";
    this.render();
    try {
      if (!this.ehMutuo()) await this.carregarConfig();
      this.liberarLinks();
      const prim = Math.min.apply(null, centros.map((c) => this.ndPrevistas[c.chave] || Infinity));
      const notas = await this.montarNotas(centros, Number.isFinite(prim) ? prim : await this.proximaNd());
      this.resultado = {
        previa: true,
        itens: notas.map((nd) => ({
          rotulo: nd.centro.rotulo, numero: nd.numero, valor: nd.valor,
          pdf: { nome: nd.nomePdf, url: this.linkLocal(nd.pdf, "application/pdf") },
          xlsx: { nome: nd.nomeXlsx, url: this.linkLocal(nd.xlsx, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") },
          mensagem: "Prévia. Nada foi gravado e o número não foi reservado."
            + (this.ehMutuo() ? "" : (this.resumoRateio(this.rateioTitulo(nd.centro)) ? " " + this.resumoRateio(this.rateioTitulo(nd.centro)) + "." : ""))
        }))
      };
    } catch (e) {
      this.erro = "Não foi possível gerar as Notas de Débito: " + ((e && e.message) || e);
    }
    this.executando = false;
    this.progresso = "";
    this.render();
  },

  // ---------- histórico (Supabase + Storage do Firebase) ----------
  idHistorico(comp) {
    return (this.ehMutuo() ? "MUTUO" : "ACERTO") + "_" + comp.aaaamm;
  },

  async gravarHistorico(id, comp, chave, dados) {
    const fb = this.fb();
    if (!fb) throw new Error("O banco do Integra (Supabase) não está disponível.");
    // Antes: setDoc({ operacao, competencia, atualizadoEm, centros: { [chave]: dados } }, { merge: true }).
    // O centro é fundido com o que já existe; atualizado_em vem do gatilho.
    await fb.gravarExecucaoMutuo(id, {
      operacao: this.ehMutuo() ? "MUTUO" : "ACERTO_DESPESA",
      competencia: comp.aaaamm
    }, chave, dados);
  },

  async subirArquivo(caminho, bytes, tipo) {
    const st = window.firebaseStorage;
    const fx = window.firebaseCollections;
    if (!st || !fx || !fx.ref || !fx.uploadBytes || !fx.getDownloadURL) throw new Error("O armazenamento de arquivos do Integra não está disponível.");
    const r = fx.ref(st, caminho);
    await fx.uploadBytes(r, new Blob([bytes], { type: tipo }), { contentType: tipo });
    return fx.getDownloadURL(r);
  },

  async carregarHistorico() {
    const fb = this.fb();
    this.historicoCarregado = true;
    if (!fb) { this.historico = []; this.render(); return; }
    try {
      const lista = await fb.listarExecucoesMutuo(); // já vem com id e centros
      lista.sort((a, b) => String(b.competencia || "").localeCompare(String(a.competencia || "")) || String(a.operacao).localeCompare(String(b.operacao)));
      this.historico = lista;
    } catch (e) {
      this.historico = [];
    }
    this.render();
  },

  // ---------- configurações: plano financeiro por credor (tabela configuracoes do Supabase) ----------
  async carregarConfig(forcar) {
    if (this.cfgCarregando || (this.cfgCarregada && !forcar)) return;
    this.cfgCarregando = true;
    this.cfgErro = "";
    try {
      const DN = window.DadosNucleo;
      if (!DN || typeof DN.lerConfiguracao !== "function") throw new Error("O banco do Integra não está disponível. Recarregue a página.");
      let v = await DN.lerConfiguracao(this.CFG_CHAVE);
      if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
      this.regras = this.normalizarRegras(v && v.regras);
      this.cfgCarregada = true;
    } catch (e) {
      this.cfgErro = "Não foi possível ler as configurações: " + ((e && e.message) || e);
    }
    this.cfgCarregando = false;
    if (this.planosSienge === null) await this.carregarPlanosSienge();
    this.render();
    this.carregarCredores();
  },

  async carregarPlanosSienge() {
    try {
      const r = await this.siengeReq("/payment-categories");
      const lista = (r.body && (r.body.results || r.body.data)) || (Array.isArray(r.body) ? r.body : []);
      this.planosSienge = lista
        .filter((c) => String(c.tpConta || "").toUpperCase() === "R" && String(c.flAtiva || "S").toUpperCase() === "S")
        .map((c) => ({ id: String(c.id), label: String(c.name || "").trim() }))
        .sort((a, b) => a.id.localeCompare(b.id, "pt-BR", { numeric: true }));
    } catch (e) {
      this.planosSienge = [];
      this.cfgErro = "Não foi possível ler o plano financeiro do Sienge: " + ((e && e.message) || e);
    }
  },

  // Grava a lista inteira sem apagar alteração de outra pessoa feita ao mesmo tempo (fn recebe a lista atual).
  async salvarRegras(fn) {
    const DN = window.DadosNucleo;
    if (!DN || typeof DN.trocarConfiguracao !== "function") throw new Error("O banco do Integra não está disponível. Recarregue a página.");
    const gravado = await DN.trocarConfiguracao(this.CFG_CHAVE, (atual) => {
      let v = atual;
      if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
      return { regras: fn(this.normalizarRegras(v && v.regras)) };
    });
    let v = gravado;
    if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
    this.regras = this.normalizarRegras(v && v.regras);
  },

  // Regras antigas (sem id e sem empresas) continuam valendo para todas as empresas.
  normalizarRegras(lista) {
    return (Array.isArray(lista) ? lista : []).filter((r) => r && r.credorId && r.planoId)
      .map((r) => Object.assign({}, r, { id: r.id || ("c" + r.credorId), credorId: String(r.credorId), planoId: String(r.planoId), empresas: Array.isArray(r.empresas) ? r.empresas.map(String) : [] }));
  },

  // Empresas do Acerto de despesa (as que geram título): é delas que a regra pode valer.
  empresasAcerto() {
    const vistas = {};
    this.CENTROS_ACERTO.forEach((c) => { vistas[c.empresa] = true; });
    return Object.keys(vistas).map((k) => ({ id: String(this.EMPRESAS[k].siengeId), label: this.EMPRESAS[k].siengeId + " - " + this.EMPRESAS[k].razao, chave: k }))
      .sort((a, b) => Number(a.id) - Number(b.id));
  },

  // Base de credores do Sienge guardada no Integra (sienge_creditors) + os das despesas consultadas.
  async carregarCredores() {
    if (this.credoresBase || this._credoresEmCurso) return;
    this._credoresEmCurso = true;
    let lista = [];
    try {
      if (window.DadosFinanceiro && typeof DadosFinanceiro.tabela === "function") {
        lista = (await DadosFinanceiro.tabela("sienge_creditors").listar({ colunas: "id, name, trade_name" }))
          .map((c) => ({ id: String(c.id), label: String(c.name || c.tradeName || c.trade_name || "").trim() }))
          .filter((c) => c.id && c.label);
      }
    } catch (e) {
      console.warn("[Mútuo] base de credores", e);
    }
    this.credoresBase = lista;
    this._credoresEmCurso = false;
    this.render();
  },

  credorNome(id) {
    const s = String(id || "");
    const l = this.lancamentos.find((x) => x.credorId === s);
    if (l && l.credor) return l.credor;
    const b = (this.credoresBase || []).find((x) => x.id === s);
    if (b) return b.label;
    const r = this.regras.find((x) => String(x.credorId) === s);
    return r ? r.credorNome : "";
  },

  // Lista do seletor de credor: sem busca, os do mês e os que já têm regra; com busca, a base toda (até 150).
  itensCredor() {
    const q = this.norm(this.cfgCredorBusca);
    const mapa = {};
    const por = (id, label, grupo) => { if (id && !mapa[id]) mapa[id] = { id, label: id + " - " + label, group: grupo }; };
    if (!q) {
      this.lancamentos.forEach((l) => por(l.credorId, l.credor, "Credores das despesas consultadas"));
      this.regras.forEach((r) => por(String(r.credorId), r.credorNome, "Credores com regra"));
      if (this.cfgCredor) por(this.cfgCredor, this.credorNome(this.cfgCredor), "Selecionado");
      return Object.values(mapa);
    }
    const achados = (this.credoresBase || []).filter((c) => this.norm(c.id + " " + c.label).indexOf(q) >= 0).slice(0, 150);
    achados.forEach((c) => por(c.id, c.label, ""));
    if (this.cfgCredor && !mapa[this.cfgCredor]) por(this.cfgCredor, this.credorNome(this.cfgCredor), "");
    return Object.values(mapa);
  },

  async salvarRegra() {
    if (!this.podeExecutar()) return alert("Seu perfil não tem permissão para alterar (Caixa e Banco → Mútuo → Editar).");
    const credorId = String(this.cfgCredor || "");
    if (!credorId) return alert("Escolha o credor.");
    const plano = (this.planosSienge || []).find((p) => p.id === this.cfgPlano);
    if (!plano) return alert("Escolha o plano financeiro.");
    const empresas = this.cfgEmpresas.map(String).sort((a, b) => Number(a) - Number(b));
    const chaveEmp = empresas.join(",");
    const id = this.cfgEditId || ("r" + Date.now());
    const regra = {
      id, credorId, credorNome: this.credorNome(credorId) || "Credor " + credorId,
      planoId: plano.id, planoNome: plano.label, empresas, por: this.usuarioEmail(), em: new Date().toISOString()
    };
    this.cfgSalvando = true;
    this.cfgErro = "";
    this.cfgAviso = "";
    this.render();
    try {
      // Mesmo credor com as mesmas empresas: a regra nova substitui a antiga.
      await this.salvarRegras((lista) => lista.filter((x) => x.id !== id
        && !(String(x.credorId) === credorId && (x.empresas || []).map(String).sort((a, b) => Number(a) - Number(b)).join(",") === chaveEmp)).concat([regra]));
      this.cfgAviso = "Regra salva: " + regra.credorNome + " → " + plano.id + " - " + plano.label + ".";
      this.limparFormRegra();
    } catch (e) {
      this.cfgErro = "Não foi possível salvar: " + ((e && e.message) || e);
    }
    this.cfgSalvando = false;
    this.render();
  },

  limparFormRegra() {
    this.cfgCredor = "";
    this.cfgPlano = "";
    this.cfgEmpresas = [];
    this.cfgEditId = "";
    this.cfgAberto = "";
    this.cfgCredorBusca = "";
    this.cfgPlanoBusca = "";
  },

  editarRegra(id) {
    const r = this.regras.find((x) => x.id === id);
    if (!r) return;
    this.cfgEditId = r.id;
    this.cfgCredor = String(r.credorId);
    this.cfgPlano = String(r.planoId);
    this.cfgEmpresas = (r.empresas || []).map(String);
    this.cfgAberto = "";
    this.cfgAviso = "";
    this.render();
    const el = document.getElementById("mtd-cfg-form");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  },

  async excluirRegra(id) {
    if (!this.podeExecutar()) return alert("Seu perfil não tem permissão para alterar (Caixa e Banco → Mútuo → Editar).");
    const r = this.regras.find((x) => x.id === id);
    if (!r) return;
    const msg = "Excluir a regra do credor " + r.credorNome + " (plano " + r.planoId + " - " + r.planoNome + ")?";
    const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm(msg) : confirm(msg);
    if (!ok) return;
    this.cfgSalvando = true;
    this.cfgAviso = "";
    this.render();
    try {
      await this.salvarRegras((lista) => lista.filter((x) => x.id !== id));
      if (this.cfgEditId === id) this.limparFormRegra();
      this.cfgAviso = "Regra excluída.";
    } catch (e) {
      this.cfgErro = "Não foi possível excluir: " + ((e && e.message) || e);
    }
    this.cfgSalvando = false;
    this.render();
  },

  // Regra que vale para a despesa: a do credor marcada para a empresa dela; sem empresa marcada = todas.
  regraDoLancamento(l) {
    const emp = String((this.EMPRESAS[l.empresa] || {}).siengeId || "");
    const doCredor = this.regras.filter((x) => (l.credorId ? String(x.credorId) === String(l.credorId) : this.norm(x.credorNome) === this.norm(l.credor)));
    return doCredor.find((x) => (x.empresas || []).map(String).indexOf(emp) >= 0)
      || doCredor.find((x) => !(x.empresas || []).length)
      || null;
  },

  // Rateio do título por plano financeiro: cada despesa vai para o plano da regra do credor;
  // sem regra, fica no plano padrão do centro. Percentuais com 4 casas, o último fecha 100%.
  rateioTitulo(centro, lancs) {
    const padrao = { id: String(centro.titulo.paymentCategoriesId), nome: "plano padrão" };
    const grupos = {};
    const ordem = [];
    (lancs || this.lancamentos.filter((l) => l.centro === centro.chave)).forEach((l) => {
      const r = this.regraDoLancamento(l);
      const id = r ? String(r.planoId) : padrao.id;
      if (!grupos[id]) { grupos[id] = { id, nome: r ? r.planoNome : padrao.nome, valor: 0 }; ordem.push(id); }
      grupos[id].valor = this.r2(grupos[id].valor + l.valor);
    });
    const lista = ordem.map((id) => grupos[id]).filter((g) => g.valor > 0);
    const total = lista.reduce((s, g) => s + g.valor, 0);
    if (!lista.length || total <= 0) return [{ id: padrao.id, nome: padrao.nome, valor: 0, pct: 100 }];
    lista.forEach((g) => { g.pct = Math.round(g.valor / total * 1000000) / 10000; });
    const soma = lista.slice(0, -1).reduce((s, g) => s + g.pct, 0);
    lista[lista.length - 1].pct = Math.round((100 - soma) * 10000) / 10000;
    return lista;
  },

  resumoRateio(rateio) {
    if (!rateio || rateio.length <= 1) return "";
    return "Título rateado em " + rateio.length + " planos: " + rateio.map((g) => g.id + " " + g.nome + " " + this.money(g.valor)).join(" • ");
  },

  // ---------- título no Sienge (Acerto de despesa) ----------
  async tituloExistente(debtorId, comp, docNumber) {
    const ini = comp.ano + "-" + String(comp.mes).padStart(2, "0") + "-01";
    const fim = this.iso(new Date(comp.ano, comp.mes, 0, 12));
    const hoje = this.hojeIso();
    const faixas = [[ini, fim]];
    if (hoje < ini || hoje > fim) faixas.push([hoje, hoje]);
    for (const f of faixas) {
      const r = await this.siengeReq("/bills?startDate=" + f[0] + "&endDate=" + f[1] + "&debtorId=" + debtorId + "&creditorId=" + this.CREDOR_MOURA_LEITE);
      const lista = (r.body && (r.body.results || r.body.data)) || (Array.isArray(r.body) ? r.body : []);
      const achado = lista.find((b) => String(b.documentNumber || "").trim().toUpperCase() === String(docNumber).toUpperCase());
      if (achado) return achado;
    }
    return null;
  },

  // Consulta negada pelo Sienge (403) conta como "não achei"; os demais erros continuam parando a execução.
  async tituloExistenteSePuder(debtorId, comp, docNumber) {
    try {
      return await this.tituloExistente(debtorId, comp, docNumber);
    } catch (e) {
      if (!(e && e.status === 403)) throw e;
      console.warn("[Mútuo] Consulta de títulos negada pelo Sienge:", e);
      return null;
    }
  },

  async formaPagamento(billId) {
    const logs = [];
    const r = await this.siengeReq("/creditors/" + this.CREDOR_MOURA_LEITE + "/bank-informations?limit=100&offset=0");
    const lista = (r.body && (r.body.results || r.body.data)) || (Array.isArray(r.body) ? r.body : []);
    if (!lista.length) return { ok: false, msg: "Credor sem dados bancários no Sienge." };
    const bank = lista.find((b) => String(b.defaultFlag || "").trim().toUpperCase() === "S") || lista[0];
    const espera = (ms) => new Promise((res) => setTimeout(res, ms));
    let parcelas = [];
    for (let t = 1; t <= 6 && !parcelas.length; t++) {
      try {
        const p = await this.siengeReq("/bills/" + encodeURIComponent(billId) + "/installments");
        parcelas = (p.body && (p.body.results || p.body.data)) || (Array.isArray(p.body) ? p.body : []);
      } catch (e) { logs.push(e.message); }
      if (!parcelas.length && t < 6) await espera(1500 * t);
    }
    const parcela = parcelas.length ? (parcelas[0].installmentNumber || parcelas[0].id || 1) : 1;
    const forma = String(bank.paymentForm || "").trim().toUpperCase();
    const headers = { "Content-Type": "application/json" };
    if (forma.indexOf("PIX") >= 0) {
      await this.siengeReq("/bills/" + encodeURIComponent(billId) + "/installments/" + encodeURIComponent(parcela) + "/payment-information/pix", {
        method: "PATCH", headers,
        body: JSON.stringify({ paymentTypeId: 17, isUsingCreditorData: "S", notes: "Pagamento via PIX (Chave padrão do Credor)" })
      });
      return { ok: true, msg: "Forma de pagamento: PIX." };
    }
    const ag = String(bank.agency || "").trim();
    const [agNum, agDig] = ag.indexOf("-") >= 0 ? ag.split("-", 2) : [ag, ""];
    const banco = String(bank.bank || "").trim();
    const conta = String(bank.accountNumber || "").trim();
    const digito = String(bank.checkDigit || "").trim();
    const tipoConta = String(bank.accountType || "C").trim().toUpperCase().slice(0, 1);
    const favorecido = "Moura Leite Desenvolvimento e Urbanização Ltda";
    const tipoPg = banco === "341" || forma.indexOf("ITAU") >= 0 ? 3 : 5;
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
        beneficiaryName: favorecido,
        notes: "Banco: " + banco + "-" + String(bank.nameOfBank || "").trim() + "\nAgência: " + ag + "\nConta: " + conta + "-" + digito + "\nFavorecido: " + favorecido
      })
    });
    return { ok: true, msg: tipoPg === 3 ? "Forma de pagamento: depósito Itaú." : "Forma de pagamento: TED." };
  },

  async anexarPdf(billId, nd) {
    const form = new FormData();
    form.append("file", new Blob([nd.pdf], { type: "application/pdf" }), nd.nomePdf);
    const res = await fetch(this.siengeBase() + "/bills/" + encodeURIComponent(billId) + "/attachments?description=" + encodeURIComponent(nd.nomePdf), {
      method: "POST",
      headers: { Authorization: this.siengeAuth() },
      body: form
    });
    if (!res.ok) {
      let t = "";
      try { t = await res.text(); } catch (e) {}
      throw new Error("PDF não anexado (" + res.status + ") " + t.slice(0, 160));
    }
  },

  erroSienge(e, passo, emp, nd) {
    const msg = String((e && e.message) || e || "");
    const status = Number(e && e.status) || 0;
    const negado = status === 401 || status === 403 || /permission denied|forbidden|n[aã]o autorizad|sem permiss/i.test(msg);
    const cc = nd && nd.centro && nd.centro.titulo ? nd.centro.titulo.costCenterId : "";
    const texto = negado
      ? "O Sienge recusou na " + passo + ": o usuário de API não tem permissão para incluir título a pagar na empresa "
        + emp.nome + " (id " + emp.siengeId + "), documento ND, credor " + this.CREDOR_MOURA_LEITE + ", centro de custo " + cc
        + ", departamento " + this.DEPARTAMENTO_TESOURARIA + ". Liberar no Sienge (usuário de API → permissões dessa empresa) e executar de novo."
        + " Resposta do Sienge" + (status ? " " + status : "") + ": " + msg.slice(0, 120)
      : "Falha na " + passo + " (" + emp.nome + "): " + msg;
    const err = new Error(texto);
    err.status = status;
    return err;
  },

  async criarTitulo(nd) {
    const emp = this.EMPRESAS[nd.centro.empresa];
    const docNumber = String(nd.numero);
    // 08/12/2026: o Sienge responde só "Permission denied"; dizer em que passo, empresa e centro de custo foi.
    const contexto = (passo) => (e) => { throw this.erroSienge(e, passo, emp, nd); };
    // O usuário de API do Sienge pode criar títulos, mas não consultá-los (403): segue para a criação, como na
    // Prestação de contas. O histórico do Integra já evita duplicar (só refaz a ND sem título).
    const existente = await this.tituloExistenteSePuder(emp.siengeId, nd.comp, docNumber);
    if (existente) return { billId: String(existente.id), duplicado: true, msgs: ["Já existia no Sienge o título " + existente.id + " com a ND " + docNumber + "; não criei outro."] };
    const payload = {
      debtorId: emp.siengeId,
      creditorId: this.CREDOR_MOURA_LEITE,
      documentIdentificationId: "ND",
      documentNumber: docNumber,
      issueDate: nd.emissao,
      installmentsNumber: 1,
      indexId: 0,
      baseDate: nd.emissao,
      dueDate: nd.vencimento,
      billDate: nd.emissao,
      totalInvoiceAmount: nd.valor,
      notes: nd.descricao,
      discount: 0,
      budgetCategories: (nd.rateio && nd.rateio.length ? nd.rateio : [{ id: nd.centro.titulo.paymentCategoriesId, pct: 100 }])
        .map((g) => ({ costCenterId: nd.centro.titulo.costCenterId, paymentCategoriesId: String(g.id), percentage: g.pct })),
      departmentsCost: [{ departmentId: this.DEPARTAMENTO_TESOURARIA, percentage: 100 }],
      buildingsCost: [],
      taxes: [],
      units: []
    };
    const criado = await this.siengeReq("/bills", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })
      .catch(contexto("inclusão do título (POST /bills)"));
    let billId = criado.body && (criado.body.id || criado.body.billId);
    if (!billId) {
      const loc = criado.res.headers.get("Location") || criado.res.headers.get("location") || "";
      const ult = loc.split("/").filter(Boolean).pop();
      if (ult && /^\d+$/.test(ult)) billId = ult;
    }
    if (!billId) {
      const achado = await this.tituloExistenteSePuder(emp.siengeId, nd.comp, docNumber);
      if (achado) billId = achado.id;
    }
    if (!billId) throw new Error("O Sienge aceitou o título, mas não devolveu o número. Confira no Sienge a ND " + docNumber + " antes de executar de novo.");
    billId = String(billId);
    const msgs = ["Título " + billId + " criado no Sienge."];
    try { await this.anexarPdf(billId, nd); msgs.push("PDF anexado."); } catch (e) { msgs.push("Atenção: " + e.message); }
    try { const fp = await this.formaPagamento(billId); msgs.push(fp.msg); } catch (e) { msgs.push("Atenção: forma de pagamento não vinculada (" + e.message + ")."); }
    return { billId, duplicado: false, msgs };
  },

  // ---------- despesas que ficaram fora das NDs já emitidas (ND complementar) ----------
  itemDaNd(l) {
    return { ref: l.ref, valor: l.valor, empresa: l.empresa, centro: l.centro, credorId: l.credorId, credor: l.credor, documento: l.documento, plano: l.plano, data: l.data, situacao: l.situacao };
  },

  // Lê as NDs do mês. Aqui a falha não pode virar "não tem ND": marca o erro e a tela avisa.
  async lerHistMes(comp) {
    this.histMes = null;
    this.histMesErro = false;
    try {
      const fb = this.fb();
      if (!fb) throw new Error("sem banco");
      const d = await fb.lerExecucaoMutuo(this.idHistorico(comp));
      this.histMes = (d && d.centros) || {};
    } catch (e) {
      console.warn("[Mútuo] Não li as NDs do mês:", e);
      this.histMesErro = true;
    }
  },

  ndPronta(f) {
    return !!(f && f.numero && (this.ehMutuo() || f.billId));
  },

  // Combinação única de despesas que explica a diferença (ND antiga, sem a lista do que entrou nela).
  acharDiferenca(lista, dif, qtd) {
    const alvo = Math.round(dif * 100);
    const cent = lista.map((x) => Math.round(x.valor * 100));
    if (qtd < 1 || qtd > 4 || qtd > lista.length) return null;
    const achados = [];
    let passos = 0;
    const ir = (i, falta, resta, sel) => {
      if (achados.length > 1 || ++passos > 400000) return;
      if (!falta) { if (resta === 0) achados.push(sel); return; }
      for (let j = i; j <= cent.length - falta; j++) if (cent[j] <= resta) ir(j + 1, falta - 1, resta - cent[j], sel.concat(j));
    };
    ir(0, qtd, alvo, []);
    return achados.length === 1 && passos <= 400000 ? achados[0] : null;
  },

  // Por centro com ND emitida: o que está no Sienge e não está em nenhuma ND.
  // Devolve [{ c, nd, emitido, itens: [{ id, l, valor, marcado }], diferenca, certeza, refazer: [{ chave, f }], sobra }].
  complementos() {
    if (!this.histMes || !this.consultado) return [];
    const out = [];
    this.centrosFiltrados().forEach((c) => {
      const base = this.histMes[c.chave];
      if (!this.ndPronta(base)) return;
      const compl = Object.keys(this.histMes).filter((k) => k.indexOf(c.chave + "#C") === 0 && this.histMes[k] && this.histMes[k].numero)
        .map((k) => ({ chave: k, f: this.histMes[k] }));
      const nds = [base].concat(compl.map((x) => x.f));
      // O que já foi cobrado, despesa por despesa (só nas NDs que guardaram a lista).
      const cobrado = {};
      nds.forEach((f) => (Array.isArray(f.itens) ? f.itens : []).forEach((i) => { cobrado[i.ref] = this.r2((cobrado[i.ref] || 0) + (Number(i.valor) || 0)); }));
      const vistos = {};
      let resto = [];
      this.lancamentos.filter((l) => l.centro === c.chave).forEach((l) => {
        const ja = Math.min(cobrado[l.ref] || 0, l.valor);
        if (ja) cobrado[l.ref] = this.r2(cobrado[l.ref] - ja);
        const valor = this.r2(l.valor - ja);
        vistos[l.ref] = (vistos[l.ref] || 0) + 1;
        // Centavos de arredondamento do rateio não viram ND.
        if (valor >= 0.05) resto.push({ id: c.chave + "|" + l.ref + "|" + vistos[l.ref], l, valor });
      });
      const sobra = this.r2(Object.keys(cobrado).reduce((t, k) => t + (cobrado[k] >= 0.05 ? cobrado[k] : 0), 0));
      const antigas = nds.filter((f) => !Array.isArray(f.itens));
      let certeza = true;
      let diferenca = this.r2(resto.reduce((t, x) => t + x.valor, 0));
      let sugeridos = null;
      if (antigas.length) {
        diferenca = this.r2(diferenca - antigas.reduce((t, f) => t + (Number(f.valor) || 0), 0));
        if (diferenca < 0.05) resto = [];
        else {
          sugeridos = this.acharDiferenca(resto, diferenca, resto.length - antigas.reduce((t, f) => t + (Number(f.lancamentos) || 0), 0));
          certeza = !!sugeridos;
          if (sugeridos) resto = sugeridos.map((i) => resto[i]);
        }
      }
      const refazer = compl.filter((x) => !this.ndPronta(x.f));
      if (!resto.length && !refazer.length) return;
      resto.forEach((x) => { x.marcado = this.compMarcados[x.id] != null ? this.compMarcados[x.id] : certeza; });
      out.push({ c, nd: base, emitido: this.r2(nds.reduce((t, f) => t + (Number(f.valor) || 0), 0)), itens: resto, diferenca: resto.length ? diferenca : 0, certeza, refazer, sobra });
    });
    return out;
  },

  // Notas complementares a emitir com o que está marcado: { c, chave, numero, valor, lancs, complementarDe }.
  complementosMarcados() {
    const out = [];
    this.complementos().forEach((g) => {
      g.refazer.forEach((x) => out.push({
        c: g.c, chave: x.chave, anterior: Number(x.f.numero), valor: this.r2(x.f.valor), complementarDe: x.f.complementarDe || g.nd.numero,
        lancs: Array.isArray(x.f.itens) ? x.f.itens : []
      }));
      const marc = g.itens.filter((x) => x.marcado);
      if (!marc.length) return;
      const valor = this.r2(marc.reduce((t, x) => t + x.valor, 0));
      let n = 1;
      while (this.histMes[g.c.chave + "#C" + n]) n++;
      out.push({
        c: g.c, chave: g.c.chave + "#C" + n, anterior: 0, valor, complementarDe: g.nd.numero, passou: valor > g.diferenca + 0.05, diferenca: g.diferenca,
        lancs: marc.map((x) => Object.assign({}, x.l, { valor: x.valor }))
      });
    });
    return out;
  },

  assinaturaComplementos(lista) {
    return JSON.stringify(lista.map((x) => [x.chave, x.anterior, x.valor, x.lancs.map((l) => l.ref + ":" + l.valor)]));
  },

  async gerarComplementar(previa) {
    if (this.executando || this.loading) return;
    if (!previa && !this.podeExecutar()) return alert("Seu perfil não tem permissão para executar (Caixa e Banco → Mútuo → Editar).");
    let alvos = this.complementosMarcados();
    if (!alvos.length) return alert("Marque pelo menos uma despesa para a ND complementar.");
    const passou = alvos.find((x) => x.passou);
    if (passou) return alert(passou.c.rotulo + ": as despesas marcadas somam " + this.brl(passou.valor) + ", mais do que falta cobrar (" + this.brl(passou.diferenca) + "). Marque só as que ficaram fora da ND " + passou.complementarDe + ".");
    const acessoPasta = !previa && this.pastaHandle ? this.pastaPedirAcesso() : Promise.resolve(false);
    const comp = this.competencia();
    const idHist = this.idHistorico(comp);
    const soltar = () => { this.executando = false; this.progresso = ""; this.render(); };
    this.executando = true;
    this.erro = "";
    this.progresso = "Conferindo as Notas de Débito já emitidas…";
    this.render();
    const itens = [];
    try {
      if (!this.ehMutuo()) {
        await this.carregarConfig();
        if (!this.cfgCarregada && !previa) { soltar(); return alert("Não consegui ler as Configurações (plano financeiro por credor), então não vou criar os títulos agora. " + (this.cfgErro || "")); }
      }
      if (previa) {
        this.liberarLinks();
        let n = await this.proximaNd();
        for (const x of alvos) {
          const [nd] = await this.montarNotas([x.c], x.anterior || n, { valor: x.valor, complementarDe: x.complementarDe });
          if (!x.anterior) n++;
          const resumo = this.ehMutuo() ? "" : this.resumoRateio(this.rateioTitulo(x.c, x.lancs));
          itens.push({
            rotulo: x.c.rotulo + " (complementar à ND " + x.complementarDe + ")", numero: nd.numero, valor: nd.valor,
            pdf: { nome: nd.nomePdf, url: this.linkLocal(nd.pdf, "application/pdf") },
            xlsx: { nome: nd.nomeXlsx, url: this.linkLocal(nd.xlsx, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") },
            mensagem: "Prévia. Nada foi gravado e o número não foi reservado." + (resumo ? " " + resumo + "." : "")
          });
        }
        this.resultado = { previa: true, itens };
        return soltar();
      }
      // Outra pessoa pode ter emitido enquanto a tela estava aberta: lê de novo e só segue se nada mudou.
      const antes = this.assinaturaComplementos(alvos);
      await this.lerHistMes(comp);
      if (this.histMesErro) { soltar(); return alert("Não consegui ler as Notas de Débito já emitidas, então não vou gerar agora, para não cobrar em dobro. Tente de novo."); }
      alvos = this.complementosMarcados();
      if (this.assinaturaComplementos(alvos) !== antes) { soltar(); return alert("As Notas de Débito deste mês mudaram enquanto a tela estava aberta. Confira o quadro de novo antes de gerar."); }
      const lista = alvos.map((x) => {
        const resumo = this.ehMutuo() ? "" : this.resumoRateio(this.rateioTitulo(x.c, x.lancs));
        return "• " + x.c.rotulo + ": " + this.brl(x.valor) + " (" + (x.anterior ? "nova tentativa da ND " + x.anterior + ", " : "") + "complementar à ND " + x.complementarDe + ")"
          + x.lancs.map((l) => "\n   - " + (l.credor || "Sem credor") + ": " + this.brl(l.valor)).join("") + (resumo ? "\n   " + resumo : "");
      }).join("\n");
      const aviso = "Vai emitir a ND complementar de " + comp.label + (this.ehMutuo() ? " (sem título no Sienge):" : " e CRIAR O TÍTULO A PAGAR NO SIENGE (credor Moura Leite):");
      if (!confirm(aviso + "\n\n" + lista + "\n\nAs Notas de Débito já emitidas não mudam. Confirma?")) return soltar();
      this.liberarLinks();
      this.progresso = "Reservando a numeração das Notas de Débito…";
      this.render();
      let proxima = await this.proximaNd();
      for (const x of alvos) {
        const nd = await this.emitirNota(Object.assign({ comp, idHist, acessoPasta, itens, numero: x.anterior || proxima }, x));
        if (!x.anterior) proxima = nd.numero + 1;
      }
      this.resultado = { previa: false, itens };
    } catch (e) {
      this.erro = "A emissão da ND complementar parou: " + ((e && e.message) || e);
      this.resultado = itens.length ? { previa: false, itens } : null;
    }
    this.compMarcados = {};
    this.historicoCarregado = false;
    await this.lerHistMes(comp);
    soltar();
  },

  htmlComplementar() {
    if (this.loading || !this.consultado) return "";
    if (this.histMesErro) return `<div class="mtd-erro">Não consegui ler as Notas de Débito já emitidas neste mês, então não dá para saber se alguma despesa ficou de fora. Clique em Consultar despesas para tentar de novo.</div>`;
    const grupos = this.complementos();
    if (!grupos.length) return "";
    const qtd = grupos.reduce((t, g) => t + (g.certeza ? g.itens.length : 0), 0);
    const incerto = grupos.some((g) => !g.certeza);
    const dif = this.r2(grupos.reduce((t, g) => t + g.diferenca, 0));
    const marcado = this.r2(this.complementosMarcados().reduce((t, x) => t + x.valor, 0));
    const titulo = !dif ? "ND complementar com título pendente"
      : (incerto ? "Há despesas que ficaram fora das Notas de Débito já emitidas" : qtd + (qtd === 1 ? " despesa ficou" : " despesas ficaram") + " fora das Notas de Débito já emitidas") + ": " + this.brl(dif);
    const linhas = grupos.map((g) => {
      const cab = `<tr class="mtd-falta-emp"><td colspan="6"><b>${this.esc(g.c.rotulo)}</b> • ND ${this.esc(g.nd.numero)} emitida em ${this.fmtData(g.nd.emissao)} • já cobrado ${this.brl(g.emitido)}${g.diferenca ? ` • falta cobrar <b>${this.brl(g.diferenca)}</b>` : ""}
        ${g.certeza ? "" : `<div class="mtd-msg ruim">Não consegui identificar sozinho qual despesa ficou de fora desta ND. Marque abaixo as que somam ${this.brl(g.diferenca)}.</div>`}
        ${g.sobra ? `<div class="mtd-msg">Atenção: ${this.brl(g.sobra)} já cobrados em ND não aparecem mais nas despesas deste mês (título alterado, cancelado ou com vencimento mudado). Confira no Sienge.</div>` : ""}</td></tr>`;
      const itens = g.itens.map((x) => `<tr>
          <td class="is-center"><input type="checkbox" data-compl="${this.esc(x.id)}" ${x.marcado ? "checked" : ""} aria-label="Incluir na ND complementar"></td>
          <td title="${this.esc(x.l.credor)}">${this.esc(x.l.credor || "—")}</td>
          <td title="${this.esc(x.l.documento)}">${this.esc(x.l.documento || "—")}</td>
          <td class="is-center"><span class="mtd-badge ${x.l.situacao === "PAGO" ? "pago" : "apagar"}">${x.l.situacao === "PAGO" ? "PAGO" : "A PAGAR"}</span></td>
          <td class="is-center">${this.fmtData(x.l.data)}</td>
          <td class="is-right" style="font-variant-numeric:tabular-nums;">${this.money(x.valor)}</td>
        </tr>`).join("");
      const refazer = g.refazer.map((x) => `<tr><td></td><td colspan="4">ND ${this.esc(x.f.numero)} complementar: título não criado no Sienge${x.f.erroTitulo ? " (" + this.esc(x.f.erroTitulo) + ")" : ""}. Ao gerar, tento de novo com o mesmo número.</td><td class="is-right">${this.money(x.f.valor)}</td></tr>`).join("");
      return cab + itens + refazer;
    }).join("");
    return `<div class="mtd-falta">
      <h3><i data-lucide="alert-triangle"></i> ${this.esc(titulo)}</h3>
      <p>Apareceram no Sienge depois que as notas foram geradas. Confira e gere uma ND complementar só com elas: as notas já emitidas não mudam.</p>
      <div class="cc-scroll"><table class="cc-table mtd-cc">
        <colgroup><col style="width:44px"><col><col style="width:200px"><col style="width:90px"><col style="width:118px"><col style="width:120px"></colgroup>
        <thead><tr><th></th><th>Credor</th><th>Documento</th><th class="is-center">Situação</th><th class="is-center">Pagto / Vencto</th><th class="is-right">Valor</th></tr></thead>
        <tbody>${linhas}</tbody></table></div>
      <div class="mtd-falta-acoes"><span>Marcado: <b>${this.brl(marcado)}</b></span>
        <button type="button" class="btn btn-secondary" id="mtd-compl-previa" ${this.executando || !marcado ? "disabled" : ""}><i data-lucide="file-search"></i> Ver prévia</button>
        ${this.podeExecutar() ? `<button type="button" class="btn btn-primary" id="mtd-compl-gerar" ${this.executando || !marcado ? "disabled" : ""}><i data-lucide="file-plus"></i> Gerar ND complementar</button>` : ""}
      </div>
    </div>`;
  },

  // Emite UMA ND (do acerto ou complementar): número, arquivos, pasta, título e histórico.
  // o: { c, comp, idHist, acessoPasta, itens, anterior, numero, chave, valor, lancs, complementarDe }
  async emitirNota(o) {
    const { c, comp, idHist, acessoPasta, itens, anterior, numero } = o;
    this.progresso = "Emitindo a ND " + numero + " — " + c.rotulo + "…";
    this.render();
    const item = { rotulo: c.rotulo + (o.complementarDe ? " (complementar à ND " + o.complementarDe + ")" : ""), numero, valor: o.valor, msgs: [] };
    if (anterior) item.msgs.push("Nova tentativa com a mesma ND " + anterior + " (o título não tinha sido criado).");
    itens.push(item);
    const [nd] = await this.montarNotas([c], numero, { valor: o.valor, complementarDe: o.complementarDe });
    if (!anterior) await this.gravarUltimaNd(nd.numero);
    item.pdf = { nome: nd.nomePdf, url: this.linkLocal(nd.pdf, "application/pdf") };
    item.xlsx = { nome: nd.nomeXlsx, url: this.linkLocal(nd.xlsx, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") };
    const registro = {
      numero: nd.numero, valor: nd.valor, emissao: nd.emissao, descricao: nd.descricao, rotulo: c.rotulo,
      lancamentos: o.lancs.length,
      // Quais despesas entraram nesta ND: é o que permite achar depois as que ficaram de fora.
      itens: o.lancs.map((l) => this.itemDaNd(l)),
      emitidoPor: this.usuarioEmail(), emitidoEm: new Date().toISOString(),
      erroTitulo: null
    };
    if (o.complementarDe) {
      registro.complementarDe = o.complementarDe;
      registro.centroBase = c.chave;
      // Guarda antes de criar o título: se algo parar no meio, a nova tentativa usa este número e estas despesas.
      await this.gravarHistorico(idHist, comp, o.chave, Object.assign({}, registro, this.ehMutuo() ? {} : { erroTitulo: "a emissão parou antes de criar o título" }));
    }
    try {
      const pasta = "mutuo/notas-debito/" + comp.aaaamm + "/";
      registro.pdfUrl = await this.subirArquivo(pasta + nd.nomePdf, nd.pdf, "application/pdf");
      registro.xlsxUrl = await this.subirArquivo(pasta + nd.nomeXlsx, nd.xlsx, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      registro.pdfNome = nd.nomePdf;
      registro.xlsxNome = nd.nomeXlsx;
    } catch (e) {
      item.msgs.push("Atenção: os arquivos não foram guardados no Integra (" + e.message + "). Baixe-os abaixo.");
    }
    item._aaaamm = comp.aaaamm;
    // Na pasta da rede vai só o PDF; o Excel continua no Integra (resultado e Histórico).
    item._arquivos = [{ nome: nd.nomePdf, bytes: nd.pdf, tipo: "application/pdf" }];
    if (this.pastaHandle) {
      try {
        if (!(await acessoPasta)) throw new Error("o Chrome não deu acesso à pasta");
        item.naPasta = await this.pastaGravar(comp.aaaamm, item._arquivos);
      } catch (e) {
        item.erroPasta = "Não salvou na pasta: " + ((e && e.message) || e) + ".";
      }
    }
    if (!this.ehMutuo()) {
      this.progresso = "Criando o título da ND " + nd.numero + " no Sienge…";
      this.render();
      try {
        nd.rateio = this.rateioTitulo(c, o.lancs);
        const resumo = this.resumoRateio(nd.rateio);
        if (resumo) item.msgs.push(resumo + ".");
        const t = await this.criarTitulo(nd);
        registro.billId = t.billId;
        registro.tituloDuplicado = t.duplicado;
        item.billId = t.billId;
        item.msgs = item.msgs.concat(t.msgs);
      } catch (e) {
        registro.erroTitulo = String((e && e.message) || e);
        item.erro = "Título NÃO criado no Sienge: " + registro.erroTitulo;
      }
    } else {
      item.msgs.push("Mútuo não gera título a pagar no Sienge.");
    }
    await this.gravarHistorico(idHist, comp, o.chave, registro);
    return nd;
  },

  // ---------- execução oficial ----------
  async executar() {
    if (!this.podeExecutar()) return alert("Seu perfil não tem permissão para executar (Caixa e Banco → Mútuo → Editar).");
    if (!this.consultado) return alert("Consulte as despesas primeiro.");
    // Acesso à pasta das NDs: o Chrome só pergunta durante o clique, então pede antes de qualquer espera.
    const acessoPasta = this.pastaHandle ? this.pastaPedirAcesso() : Promise.resolve(false);
    const comp = this.competencia();
    const idHist = this.idHistorico(comp);
    // Sem conseguir ler o que já foi emitido, não executa: poderia cobrar a mesma ND em dobro.
    await this.lerHistMes(comp);
    if (this.histMesErro) return alert("Não consegui ler as Notas de Débito já emitidas neste mês, então não vou executar agora. Tente de novo em instantes.");
    const feitos = this.histMes;
    const candidatos = this.centrosFiltrados().filter((c) => (this.totais[c.chave] || 0) > 0);
    // Pronto = ND emitida (Mútuo) ou ND emitida com título criado (Acerto). Se o título falhou, refaz com o mesmo número.
    const pronto = (c) => {
      const f = feitos[c.chave];
      if (!f || !f.numero) return false;
      return this.ehMutuo() ? true : !!f.billId;
    };
    const jaFeitos = candidatos.filter(pronto);
    const alvos = candidatos.filter((c) => !pronto(c));
    if (!alvos.length) {
      if (this.complementos().length) return alert("As Notas de Débito de " + comp.label + " já foram emitidas. As despesas que ficaram de fora estão no quadro amarelo desta tela: use o botão \"Gerar ND complementar\".");
      return alert(candidatos.length
        ? "Todas as empresas selecionadas já foram executadas em " + comp.label + ". Veja na aba Histórico."
        : "Nenhuma empresa com valor nesta competência.");
    }
    if (!this.ehMutuo()) {
      await this.carregarConfig();
      if (!this.cfgCarregada) return alert("Não consegui ler as Configurações (plano financeiro por credor), então não vou criar os títulos agora. " + (this.cfgErro || ""));
    }
    const lista = alvos.map((c) => {
      const linha = "• " + c.rotulo + ": " + this.brl(this.totais[c.chave]);
      const resumo = this.ehMutuo() ? "" : this.resumoRateio(this.rateioTitulo(c));
      return resumo ? linha + "\n   " + resumo : linha;
    }).join("\n");
    const aviso = this.ehMutuo()
      ? "Vai emitir as Notas de Débito de Mútuo de " + comp.label + " (sem título no Sienge):"
      : "Vai emitir as Notas de Débito de " + comp.label + " e CRIAR OS TÍTULOS A PAGAR NO SIENGE (credor Moura Leite):";
    const pulo = jaFeitos.length ? "\n\nJá executadas antes (serão puladas): " + jaFeitos.map((c) => c.rotulo).join(", ") : "";
    if (!confirm(aviso + "\n\n" + lista + pulo + "\n\nConfirma?")) return;

    this.executando = true;
    this.erro = "";
    this.progresso = "Reservando a numeração das Notas de Débito…";
    this.render();
    const itens = [];
    try {
      this.liberarLinks();
      let proxima = await this.proximaNd();
      for (const c of alvos) {
        const anterior = feitos[c.chave] && feitos[c.chave].numero ? Number(feitos[c.chave].numero) : 0;
        const nd = await this.emitirNota({
          c, comp, idHist, acessoPasta, itens, anterior, numero: anterior || proxima, chave: c.chave,
          valor: this.r2(this.totais[c.chave]), lancs: this.lancamentos.filter((l) => l.centro === c.chave)
        });
        if (!anterior) proxima = nd.numero + 1;
      }
      this.resultado = { previa: false, itens };
    } catch (e) {
      this.erro = "A execução parou: " + ((e && e.message) || e);
      this.resultado = itens.length ? { previa: false, itens } : null;
    }
    this.historicoCarregado = false;
    await this.lerHistMes(comp);
    this.executando = false;
    this.progresso = "";
    this.render();
  },

  // ---------- pasta da rede (o Chrome grava o PDF da ND numa pasta escolhida pela pessoa) ----------
  // O "atalho" da pasta fica guardado neste navegador (IndexedDB). O Chrome pode pedir para confirmar o acesso.
  pastaHandle: undefined,
  pastaNome: "",
  pastaSubMes: false,

  pastaSuportada() {
    return typeof window.showDirectoryPicker === "function";
  },

  pastaDb() {
    return new Promise((ok, erro) => {
      const r = indexedDB.open("integra-mutuo", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => ok(r.result);
      r.onerror = () => erro(r.error);
    });
  },

  async pastaGuardar(handle) {
    const db = await this.pastaDb();
    await new Promise((ok, erro) => {
      const tx = db.transaction("kv", "readwrite");
      if (handle) tx.objectStore("kv").put(handle, "pastaNd"); else tx.objectStore("kv").delete("pastaNd");
      tx.oncomplete = ok; tx.onerror = () => erro(tx.error);
    });
  },

  async pastaCarregar() {
    if (this.pastaHandle !== undefined) return this.pastaHandle;
    this.pastaHandle = null;
    try { this.pastaSubMes = localStorage.getItem("mutuo_pasta_sub_mes") === "1"; } catch (e) {}
    if (!this.pastaSuportada()) return null;
    try {
      const db = await this.pastaDb();
      const h = await new Promise((ok, erro) => {
        const r = db.transaction("kv").objectStore("kv").get("pastaNd");
        r.onsuccess = () => ok(r.result || null); r.onerror = () => erro(r.error);
      });
      this.pastaHandle = h;
      this.pastaNome = h ? h.name : "";
    } catch (e) { /* sem pasta */ }
    return this.pastaHandle;
  },

  async escolherPasta() {
    if (!this.pastaSuportada()) return alert("Este navegador não grava em pastas. Use o Google Chrome ou o Microsoft Edge.");
    let h;
    try {
      h = await window.showDirectoryPicker({ id: "mutuo-nd", mode: "readwrite" });
    } catch (e) {
      return; // cancelou
    }
    try {
      if (typeof h.requestPermission === "function" && (await h.requestPermission({ mode: "readwrite" })) !== "granted") {
        return alert("Sem permissão para gravar nessa pasta.");
      }
      await this.pastaGuardar(h);
      this.pastaHandle = h;
      this.pastaNome = h.name;
      this.render();
    } catch (e) {
      alert("Não foi possível guardar a pasta: " + ((e && e.message) || e));
    }
  },

  async esquecerPasta() {
    try { await this.pastaGuardar(null); } catch (e) {}
    this.pastaHandle = null;
    this.pastaNome = "";
    this.render();
  },

  // Pede o acesso à pasta. Precisa ser chamado logo no clique (o Chrome só mostra a pergunta durante um clique).
  pastaPedirAcesso() {
    const h = this.pastaHandle;
    if (!h || typeof h.queryPermission !== "function") return Promise.resolve(!!h);
    return h.queryPermission({ mode: "readwrite" }).then((st) => st === "granted" ? true
      : h.requestPermission({ mode: "readwrite" }).then((r) => r === "granted"))
      .catch(() => false);
  },

  // Grava os arquivos de uma ND na pasta (com subpasta do mês, se marcada). Devolve o nome da pasta.
  async pastaGravar(aaaamm, arquivos) {
    let dir = this.pastaHandle;
    if (!dir) throw new Error("nenhuma pasta escolhida");
    if (typeof dir.queryPermission === "function" && (await dir.queryPermission({ mode: "readwrite" })) !== "granted") {
      throw new Error("o Chrome não deu acesso à pasta");
    }
    let nome = dir.name;
    if (this.pastaSubMes && aaaamm) {
      const sub = String(aaaamm).slice(0, 4) + "-" + String(aaaamm).slice(4);
      dir = await dir.getDirectoryHandle(sub, { create: true });
      nome += "\\" + sub;
    }
    for (const a of arquivos) {
      const fh = await dir.getFileHandle(a.nome, { create: true });
      const w = await fh.createWritable();
      await w.write(new Blob([a.bytes], { type: a.tipo }));
      await w.close();
    }
    return nome;
  },

  // Botão "Salvar na pasta" do resultado (quando a gravação automática não deu certo).
  async salvarResultadoNaPasta() {
    const r = this.resultado;
    if (!r || !r.itens) return;
    if (!this.pastaHandle) { await this.escolherPasta(); if (!this.pastaHandle) return; }
    const ok = await this.pastaPedirAcesso();
    if (!ok) return alert("O Chrome não deu acesso à pasta. Tente de novo e clique em Permitir.");
    for (const i of r.itens) {
      if (!i._arquivos || i.naPasta) continue;
      try {
        const nome = await this.pastaGravar(i._aaaamm, i._arquivos);
        i.naPasta = nome;
        i.erroPasta = "";
      } catch (e) {
        i.erroPasta = "Não salvou na pasta: " + ((e && e.message) || e);
      }
    }
    this.render();
  },

  htmlPasta() {
    if (!this.podeExecutar()) return "";
    if (this.pastaHandle === undefined) { this.pastaCarregar().then(() => this.render()); return ""; }
    if (!this.pastaSuportada()) {
      return `<div class="mtd-pasta"><i data-lucide="folder-x"></i><span>Para salvar as NDs direto na pasta da rede, use o Google Chrome.</span></div>`;
    }
    return `<div class="mtd-pasta">
      <i data-lucide="folder-down"></i>
      ${this.pastaHandle
        ? `<span>Ao executar, o PDF de cada ND é salvo na pasta <b>${this.esc(this.pastaNome)}</b>${this.pastaSubMes ? " (em subpasta do mês)" : ""}.</span>
           <button type="button" class="mtd-link" id="mtd-pasta-trocar">Trocar pasta</button>
           <button type="button" class="mtd-link" id="mtd-pasta-esquecer">Não salvar em pasta</button>`
        : `<span>As NDs não estão sendo salvas em pasta.</span>
           <button type="button" class="mtd-link" id="mtd-pasta-trocar">Escolher a pasta das NDs</button>`}
      ${this.pastaHandle ? `<label class="mtd-pasta-sub"><input type="checkbox" id="mtd-pasta-sub" ${this.pastaSubMes ? "checked" : ""}> Criar subpasta do mês (ex.: 2026-12)</label>` : ""}
    </div>`;
  },

  ligarPasta(root) {
    const t = root.querySelector("#mtd-pasta-trocar");
    if (t) t.onclick = () => this.escolherPasta();
    const e = root.querySelector("#mtd-pasta-esquecer");
    if (e) e.onclick = () => this.esquecerPasta();
    const s = root.querySelector("#mtd-pasta-sub");
    if (s) s.onchange = () => {
      this.pastaSubMes = s.checked;
      try { localStorage.setItem("mutuo_pasta_sub_mes", s.checked ? "1" : "0"); } catch (err) {}
      this.render();
    };
    const b = root.querySelector("#mtd-pasta-salvar");
    if (b) b.onclick = () => this.salvarResultadoNaPasta();
  },

  // ---------- tela ----------
  injetarEstilo() {
    if (document.getElementById("mtd-style")) return;
    const st = document.createElement("style");
    st.id = "mtd-style";
    st.textContent = [
      ".mtd-page{display:flex;flex-direction:column;gap:14px;}",
      ".mtd-topo{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:12px 14px;}",
      ".mtd-campo{display:flex;flex-direction:column;gap:4px;font-size:.72rem;font-weight:700;color:#475569;text-transform:uppercase;}",
      ".mtd-campo select,.mtd-campo input{height:40px;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:8px;padding:0 10px;font-size:.88rem;color:#0f172a;background:#fff;text-transform:none;font-weight:500;letter-spacing:0;}",
      ".mtd-acoes{display:flex;gap:8px;margin-left:auto;flex-wrap:wrap;align-items:flex-end;}",
      ".mtd-acoes .btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:40px;box-sizing:border-box;padding:0 16px;margin:0;line-height:1;white-space:nowrap;}",
      ".mtd-acoes .btn svg{width:16px;height:16px;flex-shrink:0;}",
      ".mtd-info{display:flex;flex-wrap:wrap;gap:8px;font-size:.78rem;color:#334155;}",
      ".mtd-chip{background:#eef8f2;color:#105436;border-radius:99px;padding:4px 10px;font-weight:600;}",
      ".mtd-chip.hoje{background:#105436;color:#fff;}",
      ".mtd-pasta{display:flex;align-items:center;flex-wrap:wrap;gap:6px 12px;font-size:.85rem;color:#334155;margin:2px 0 4px;}",
      ".mtd-pasta svg{width:16px;height:16px;color:#105436;}",
      ".mtd-link{background:none;border:0;padding:0;color:#105436;font-weight:700;text-decoration:underline;cursor:pointer;font-size:.85rem;}",
      ".mtd-pasta-sub{display:inline-flex;align-items:center;gap:6px;font-size:.82rem;color:#475569;}",
      ".mtd-msg.bom{color:#105436;font-weight:600;}",
      ".mtd-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px;}",
      ".mtd-card{background:#fff;border:1px solid #e2e8f0;border-top:3px solid var(--c,#105436);border-radius:8px;padding:10px 12px;display:flex;flex-direction:column;gap:4px;}",
      ".mtd-card span{font-size:.72rem;color:#64748b;font-weight:600;}",
      ".mtd-card strong{font-size:1.15rem;color:#0f172a;font-variant-numeric:tabular-nums;}",
      ".mtd-card small{font-size:.72rem;color:#475569;display:flex;justify-content:space-between;gap:6px;}",
      ".mtd-card.total{background:#f4f9f6;--c:#105436;}",
      ".mtd-card.total strong{color:#105436;}",
      ".mtd-abas{display:flex;gap:4px;border-bottom:1px solid #e2e8f0;}",
      ".mtd-abas button{border:0;background:none;padding:8px 12px;font-weight:600;color:#64748b;cursor:pointer;border-bottom:2px solid transparent;font-size:.85rem;}",
      ".mtd-abas button.on{color:#105436;border-bottom-color:#105436;}",
      ".mtd-busca{height:32px;border:1px solid #cbd5e1;border-radius:6px;padding:0 8px;font-size:.82rem;width:280px;max-width:100%;}",
      ".mtd-erro{background:#fef2f2;border:1px solid #fecaca;color:#991b1b;border-radius:8px;padding:10px 12px;font-size:.85rem;}",
      ".mtd-falta{background:#fffbeb;border:1px solid #fcd34d;border-radius:8px;padding:12px 14px;display:flex;flex-direction:column;gap:8px;}",
      ".mtd-falta h3{margin:0;font-size:.95rem;color:#92400e;display:flex;align-items:center;gap:6px;}",
      ".mtd-falta h3 svg{width:18px;height:18px;flex-shrink:0;}",
      ".mtd-falta p{margin:0;font-size:.82rem;color:#475569;}",
      ".mtd-falta tr.mtd-falta-emp td{background:#f4f9f6;white-space:normal;}",
      ".mtd-falta-acoes{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:flex-end;font-size:.85rem;}",
      ".mtd-falta-acoes .btn{display:inline-flex;align-items:center;gap:6px;height:40px;box-sizing:border-box;padding:0 16px;margin:0;}",
      ".mtd-falta-acoes .btn svg{width:16px;height:16px;}",
      ".mtd-res{background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:12px 14px;display:flex;flex-direction:column;gap:10px;}",
      ".mtd-res h3{margin:0;font-size:.95rem;color:#105436;}",
      ".mtd-res-item{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;border-top:1px solid #eef2f0;padding-top:8px;font-size:.82rem;}",
      ".mtd-res-item:first-of-type{border-top:0;padding-top:0;}",
      ".mtd-arq{display:inline-flex;align-items:center;gap:4px;padding:4px 8px;border-radius:6px;font-size:.75rem;font-weight:600;text-decoration:none;border:1px solid #e2e8f0;color:#334155;background:#f8fafc;}",
      ".mtd-arq.pdf{color:#991b1b;background:#fef2f2;border-color:#fecaca;}",
      ".mtd-arq.xlsx{color:#105436;background:#eef8f2;border-color:#bfe0cc;}",
      ".mtd-msg{width:100%;color:#475569;font-size:.76rem;}",
      ".mtd-msg.ruim{color:#b91c1c;font-weight:600;}",
      ".mtd-badge{display:inline-block;padding:1px 6px;border-radius:4px;font-size:.66rem;font-weight:700;}",
      ".mtd-badge.pago{background:#ecfdf5;color:#065f46;}",
      ".mtd-badge.apagar{background:#fffbeb;color:#92400e;}",
      ".mtd-hist{display:flex;flex-direction:column;gap:10px;}",
      ".mtd-hist-comp{background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:10px 12px;display:flex;flex-direction:column;gap:6px;}",
      ".mtd-hist-comp h4{margin:0;font-size:.88rem;color:#0f172a;}",
      ".mtd-vazio{color:#64748b;font-size:.85rem;padding:18px;text-align:center;}",
      ".mtd-cc td.mtd-quebra{white-space:normal;}",
      ".mtd-cfg{display:flex;flex-direction:column;gap:12px;}",
      ".mtd-cfg-ajuda{margin:0;font-size:.8rem;color:#475569;}",
      ".mtd-cfg .search-filter-panel{margin:0;}",
      ".mtd-cfg-grade{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:8px 0 4px;}",
      ".mtd-cfg-grade .ml-emp-filter{width:100%;max-width:none;min-width:0;box-sizing:border-box;}",
      ".mtd-cfg-acoes{display:flex;gap:8px;margin-top:10px;}",
      ".mtd-cfg-acoes .btn{display:inline-flex;align-items:center;gap:6px;height:40px;box-sizing:border-box;padding:0 16px;margin:0;}",
      ".mtd-cfg-acoes .btn svg{width:16px;height:16px;}",
      ".mtd-cfg-ok{margin:0;background:#ecfdf5;border:1px solid #bbf7d0;color:#065f46;border-radius:8px;padding:8px 12px;font-size:.82rem;font-weight:600;}",
      ".mtd-cfg-tab tr.mtd-cfg-editando td{background:#e7f6ee;font-weight:600;}",
      ".mtd-cfg-titulo{display:flex;align-items:center;justify-content:space-between;gap:10px;cursor:pointer;user-select:none;}",
      ".mtd-cfg-titulo .tvig-section-title{margin:0;flex:1;}",
      ".mtd-cfg-titulo small{font-weight:500;color:#64748b;font-size:.78rem;margin-left:6px;}",
      ".mtd-cfg-seta{display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:6px;color:#1b8253;flex-shrink:0;}",
      ".mtd-cfg-seta:hover{background:#e8f5ee;}",
      ".mtd-cfg-seta svg{transition:transform .2s ease;}",
      ".mtd-cfg-seta.is-aberto svg{transform:rotate(180deg);}",
      ".mtd-cfg-titulo+.cc-scroll{margin-top:10px;}",
      ".mtd-est-cab{display:flex;align-items:center;justify-content:space-between;gap:10px;}",
      ".mtd-est-cab .tvig-section-title{margin:0;flex:1;}",
      ".mtd-est-cab small{font-weight:500;color:#64748b;font-size:.78rem;margin-left:6px;}",
      ".mtd-est-cab .btn{display:inline-flex;align-items:center;gap:6px;height:36px;padding:0 12px;margin:0;}",
      ".mtd-est-cab .btn svg{width:15px;height:15px;}",
      ".mtd-cfg .search-filter-panel .mtd-cfg-ajuda{margin:6px 0 8px;}",
      ".mtd-cor{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px;vertical-align:middle;}",
      ".mtd-cfg-grade .mtd-campo input,.mtd-cfg-grade .mtd-campo select{width:100%;}",
      "@media (max-width:900px){.mtd-cfg-grade{grid-template-columns:1fr;}}",
      ".mtd-cfg-tab td.tvig-acoes{overflow:visible;}",
      ".mtd-id{background:#eef8f2;color:#105436;padding:1px 6px;border-radius:4px;font-weight:700;margin-right:4px;}"
    ].join("");
    document.head.appendChild(st);
  },

  lancamentosVisiveis() {
    const q = this.norm(this.busca);
    let lista = this.lancamentos.filter((l) => this.empresa === "TODAS" || l.empresa === this.empresa);
    if (q) lista = lista.filter((l) => this.norm([l.credor, l.documento, l.plano, l.rotulo, l.centroCusto].join(" ")).indexOf(q) >= 0);
    const st = this.sort;
    const dir = st.dir === "desc" ? -1 : 1;
    return lista.slice().sort((a, b) => {
      const va = a[st.key];
      const vb = b[st.key];
      if (typeof va === "number" && typeof vb === "number") return (va - vb) * dir;
      return String(va == null ? "" : va).localeCompare(String(vb == null ? "" : vb), "pt-BR", { numeric: true }) * dir;
    });
  },

  ordenar(key) {
    if (this.sort.key === key) this.sort.dir = this.sort.dir === "asc" ? "desc" : "asc";
    else this.sort = { key, dir: key === "valor" || key === "data" ? "desc" : "asc" };
    this.render();
  },

  htmlCards() {
    const centros = this.centrosFiltrados();
    const cards = centros.map((c) => {
      const v = this.totais[c.chave] || 0;
      const n = this.lancamentos.filter((l) => l.centro === c.chave).length;
      const nd = this.ndPrevistas[c.chave];
      return `<div class="mtd-card" style="--c:${this.EMPRESAS[c.empresa].cor}">
        <span>${this.esc(c.rotulo)}</span>
        <strong>${this.brl(v)}</strong>
        <small><span>${n} lançamento(s)</span><span>${this.ndPronta((this.histMes || {})[c.chave]) ? "ND " + this.esc(this.histMes[c.chave].numero) + " emitida" : nd ? "Próx. ND: " + nd : "Sem ND"}</span></small>
      </div>`;
    }).join("");
    const total = centros.reduce((s, c) => s + (this.totais[c.chave] || 0), 0);
    const nTotal = this.lancamentos.filter((l) => this.empresa === "TODAS" || l.empresa === this.empresa).length;
    return `<div class="mtd-cards">${cards}
      <div class="mtd-card total">
        <span>${this.ehMutuo() ? "Total a reembolsar à Moura Leite (transferência)" : "Total a reembolsar à Moura Leite"}</span>
        <strong>${this.brl(total)}</strong>
        <small><span>Conta ${this.CONTA}</span><span>${nTotal} despesa(s)</span></small>
      </div>
    </div>`;
  },

  htmlTabela() {
    const lista = this.lancamentosVisiveis();
    const th = (key, label, cls) => `<th class="${cls || ""}" style="cursor:pointer;" onclick="MutuoApp.ordenar('${key}')">${this.esc(label)}${this.sort.key === key ? (this.sort.dir === "asc" ? " ▲" : " ▼") : ""}</th>`;
    const linhas = lista.length ? lista.map((l) => `<tr>
        <td title="${this.esc(l.centroCusto)}">${this.esc(l.rotulo)}</td>
        <td title="${this.esc(l.credor)}">${this.esc(l.credor || "—")}</td>
        <td>${this.esc(l.documento || "—")}</td>
        <td title="${this.esc(l.plano)}">${this.esc(l.plano)}</td>
        <td class="is-center"><span class="mtd-badge ${l.situacao === "PAGO" ? "pago" : "apagar"}">${l.situacao === "PAGO" ? "PAGO" : "A PAGAR"}</span></td>
        <td class="is-center">${this.fmtData(l.data)}</td>
        <td class="is-right">${(Number(l.rateio) || 0).toFixed(2)}%</td>
        <td class="is-right" style="font-variant-numeric:tabular-nums;">${this.money(l.valor)}</td>
      </tr>`).join("")
      : `<tr><td colspan="8" style="text-align:center;padding:30px;">${this.consultado ? "Nenhuma despesa para exibir." : "Clique em Consultar despesas para buscar no Sienge."}</td></tr>`;
    const soma = lista.reduce((s, l) => s + l.valor, 0);
    const total = lista.length ? `<tr style="background:#105436;color:#fff;font-weight:700;"><td colspan="7" style="color:#fff;">Total (${lista.length})</td><td class="is-right" style="color:#fff;font-variant-numeric:tabular-nums;">${this.money(soma)}</td></tr>` : "";
    const regra = this.ehMutuo() ? "Títulos pagos pela conta " + this.CONTA + " • todos os planos" : "Pagos pela conta " + this.CONTA + " e a pagar da Moura Leite • Itu/Ramos: planos 2.10.01 e 2.11.01";
    return `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin:10px 0;">
        <input class="mtd-busca" id="mtd-busca" placeholder="Buscar credor, documento, plano…" value="${this.esc(this.busca)}">
        <span style="font-size:.75rem;color:#64748b;">${this.esc(regra)}</span>
      </div>
      <div class="cc-scroll">
        <table class="cc-table mtd-cc">
          <colgroup><col style="width:160px"><col><col style="width:90px"><col style="width:220px"><col style="width:80px"><col style="width:118px"><col style="width:70px"><col style="width:110px"></colgroup>
          <thead><tr>${th("rotulo", "Empresa")}${th("credor", "Credor")}${th("documento", "Documento")}${th("plano", "Plano financeiro")}${th("situacao", "Situação", "is-center")}${th("data", "Pagto / Vencto", "is-center")}${th("rateio", "Rateio", "is-right")}${th("valor", "Valor rateado", "is-right")}</tr></thead>
          <tbody>${linhas}${total}</tbody>
        </table>
      </div>`;
  },

  htmlArquivo(a, tipo) {
    if (!a || !a.url) return "";
    return `<a class="mtd-arq ${tipo}" href="${this.esc(a.url)}" download="${this.esc(a.nome)}" target="_blank" rel="noopener"><i data-lucide="${tipo === "pdf" ? "file-text" : "file-spreadsheet"}" style="width:13px;"></i>${this.esc(a.nome)}</a>`;
  },

  htmlResultado() {
    const r = this.resultado;
    if (!r || !r.itens || !r.itens.length) return "";
    const itens = r.itens.map((i) => `<div class="mtd-res-item">
        <strong>ND ${this.esc(i.numero)} — ${this.esc(i.rotulo)}</strong>
        <span>${this.brl(i.valor)}</span>
        ${i.billId ? `<span>Título Sienge: <b>${this.esc(i.billId)}</b></span>` : ""}
        ${this.htmlArquivo(i.pdf, "pdf")}${this.htmlArquivo(i.xlsx, "xlsx")}
        ${i.erro ? `<div class="mtd-msg ruim">${this.esc(i.erro)}</div>` : ""}
        ${i.naPasta ? `<div class="mtd-msg bom">PDF salvo na pasta ${this.esc(i.naPasta)}.</div>` : ""}
        ${i.erroPasta ? `<div class="mtd-msg ruim">${this.esc(i.erroPasta)}</div>` : ""}
        ${(i.msgs || []).length ? `<div class="mtd-msg">${(i.msgs || []).map((m) => this.esc(m)).join(" • ")}</div>` : ""}
        ${i.mensagem ? `<div class="mtd-msg">${this.esc(i.mensagem)}</div>` : ""}
      </div>`).join("");
    const faltaPasta = !r.previa && this.pastaSuportada() && r.itens.some((i) => i._arquivos && !i.naPasta);
    const botao = faltaPasta ? `<button type="button" class="btn btn-secondary" id="mtd-pasta-salvar" style="margin-top:8px;"><i data-lucide="folder-down"></i> Salvar na pasta</button>` : "";
    return `<div class="mtd-res"><h3>${r.previa ? "Prévia das Notas de Débito" : "Execução concluída"}</h3>${itens}${botao}</div>`;
  },

  htmlHistorico() {
    if (!this.historicoCarregado) {
      setTimeout(() => this.carregarHistorico(), 0);
      return `<p class="mtd-vazio">Carregando o histórico…</p>`;
    }
    const op = this.ehMutuo() ? "MUTUO" : "ACERTO_DESPESA";
    // Só as NDs do mês escolhido em Mês/Ano (para ver outro mês, troca-se o filtro).
    const mes = this.competencia();
    const lista = this.historico.filter((h) => h.operacao === op && String(h.competencia || "") === mes.aaaamm);
    const blocos = lista.map((h) => {
      const comp = String(h.competencia || "");
      const centros = Object.keys(h.centros || {}).map((k) => Object.assign({ chave: k }, h.centros[k]))
        .filter((c) => this.empresa === "TODAS" || (this.centros().find((x) => x.chave === (c.centroBase || c.chave)) || {}).empresa === this.empresa)
        .sort((a, b) => (a.numero || 0) - (b.numero || 0));
      if (!centros.length) return "";
      return `<div class="mtd-hist-comp">
        <h4>Competência ${this.esc(comp.slice(4) + "/" + comp.slice(0, 4))}</h4>
        ${centros.map((c) => `<div class="mtd-res-item">
          <strong>ND ${this.esc(c.numero)} — ${this.esc(c.rotulo || c.chave)}${c.complementarDe ? " (complementar à ND " + this.esc(c.complementarDe) + ")" : ""}</strong>
          <span>${this.brl(c.valor)}</span>
          <span>${this.fmtData(c.emissao)}${c.emitidoPor ? " • " + this.esc(c.emitidoPor) : ""}</span>
          ${c.billId ? `<span>Título Sienge: <b>${this.esc(c.billId)}</b></span>` : ""}
          ${this.htmlArquivo(c.pdfUrl ? { url: c.pdfUrl, nome: c.pdfNome } : null, "pdf")}
          ${this.htmlArquivo(c.xlsxUrl ? { url: c.xlsxUrl, nome: c.xlsxNome } : null, "xlsx")}
          ${c.erroTitulo ? `<div class="mtd-msg ruim">Título não criado: ${this.esc(c.erroTitulo)}</div>` : ""}
        </div>`).join("")}
      </div>`;
    }).join("");
    if (!blocos) return `<p class="mtd-vazio">Nenhuma Nota de Débito de ${this.ehMutuo() ? "Mútuo" : "Acerto de despesa"} emitida pelo Integra em ${this.esc(mes.label)}${this.empresa === "TODAS" ? "" : " para a empresa escolhida"}. Para ver outro mês, troque o Mês/Ano acima.</p>`;
    return `<div class="mtd-hist">${blocos}</div>`;
  },

  // ---------- estrutura: empresas e centros (Acerto e Mútuo) configuráveis ----------
  // Fica em configuracoes "mutuo/estrutura". Sem nada gravado, valem as empresas e centros escritos acima
  // (os de sempre). Ao salvar a primeira vez, a estrutura inteira passa a vir do banco.
  EST_CHAVE: "mutuo/estrutura",
  estCarregada: false,
  estOrigem: "padrao",
  estPor: "",
  estEm: "",
  estErro: "",
  estAviso: "",
  estSalvando: false,
  estEdit: null,
  estAberto: "",
  estBusca: "",
  empresasSienge: null,
  ccSienge: null,
  TIPOS_ACERTO: [
    { id: "folha", label: "Folha e adiantamentos" },
    { id: "obra", label: "Obra" },
    { id: "cml", label: "Comercial e marketing" }
  ],
  CORES: ["#2563eb", "#059669", "#d97706", "#7c3aed", "#db2777", "#0891b2", "#65a30d", "#dc2626", "#4f46e5", "#ca8a04"],

  estruturaPadrao() {
    if (!this._padrao) {
      this._padrao = JSON.stringify({ empresas: this.EMPRESAS, acerto: this.CENTROS_ACERTO, mutuo: this.CENTROS_MUTUO });
    }
    return JSON.parse(this._padrao);
  },

  normalizarEstrutura(v) {
    const p = this.estruturaPadrao();
    const ok = v && typeof v === "object" && v.empresas && typeof v.empresas === "object" && Array.isArray(v.acerto) && Array.isArray(v.mutuo);
    const e = ok ? v : p;
    const empresas = {};
    Object.keys(e.empresas).forEach((k) => {
      const x = e.empresas[k] || {};
      if (!Number(x.siengeId)) return;
      empresas[k] = Object.assign({ nome: "", razao: "", endereco: "", municipio: "", cep: "", cnpj: "", aba: "", cor: "#105436" }, x, { siengeId: Number(x.siengeId) });
    });
    const centro = (c, tipoPadrao) => Object.assign({}, c, {
      chave: String(c.chave || ""), empresa: String(c.empresa || ""), rotulo: String(c.rotulo || ""),
      tagArquivo: String(c.tagArquivo || c.rotulo || ""), tipo: c.tipo || tipoPadrao,
      ccIds: (Array.isArray(c.ccIds) ? c.ccIds : []).map(Number).filter((n) => Number.isFinite(n) && n > 0),
      planosDespesa: tipoPadrao === "mutuo" ? undefined
        : (Array.isArray(c.planosDespesa) ? c.planosDespesa.map(String).filter(Boolean) : (c.planos ? ["21001", "21101"] : [])),
      planos: undefined,
      titulo: tipoPadrao === "mutuo" ? undefined : {
        costCenterId: Number((c.titulo || {}).costCenterId) || 0,
        paymentCategoriesId: String((c.titulo || {}).paymentCategoriesId || "")
      }
    });
    return {
      empresas,
      acerto: e.acerto.filter((c) => c && c.chave && empresas[c.empresa]).map((c) => centro(c, "folha")),
      mutuo: e.mutuo.filter((c) => c && c.chave && empresas[c.empresa]).map((c) => Object.assign(centro(c, "mutuo"), { tipo: "mutuo" })),
      por: ok ? String(v.por || "") : "",
      em: ok ? String(v.em || "") : "",
      origem: ok ? "banco" : "padrao"
    };
  },

  aplicarEstrutura(est) {
    this.EMPRESAS = est.empresas;
    this.CENTROS_ACERTO = est.acerto;
    this.CENTROS_MUTUO = est.mutuo;
    this.estOrigem = est.origem;
    this.estPor = est.por;
    this.estEm = est.em;
  },

  async carregarEstrutura(forcar) {
    this.estruturaPadrao();
    if (this.estCarregada && !forcar) return;
    try {
      const DN = window.DadosNucleo;
      if (!DN || typeof DN.lerConfiguracao !== "function") throw new Error("O banco do Integra não está disponível.");
      let v = await DN.lerConfiguracao(this.EST_CHAVE);
      if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
      this.aplicarEstrutura(this.normalizarEstrutura(v));
      this.estErro = "";
    } catch (e) {
      // Sem banco: segue com as empresas e centros de sempre.
      this.aplicarEstrutura(this.normalizarEstrutura(null));
      this.estErro = "Não consegui ler as empresas e centros gravados; usando os de sempre. (" + ((e && e.message) || e) + ")";
    }
    this.estCarregada = true;
  },

  async salvarEstrutura(fn) {
    const DN = window.DadosNucleo;
    if (!DN || typeof DN.trocarConfiguracao !== "function") throw new Error("O banco do Integra não está disponível. Recarregue a página.");
    const gravado = await DN.trocarConfiguracao(this.EST_CHAVE, (atual) => {
      let v = atual;
      if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
      const est = this.normalizarEstrutura(v);
      fn(est);
      return { empresas: est.empresas, acerto: est.acerto, mutuo: est.mutuo, por: this.usuarioEmail(), em: new Date().toISOString() };
    });
    let v = gravado;
    if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
    this.aplicarEstrutura(this.normalizarEstrutura(v));
    // A consulta já feita foi apurada com a estrutura antiga.
    this.limpar();
  },

  async carregarListasEstrutura() {
    if (this._listasEmCurso || (this.empresasSienge && this.ccSienge)) return;
    this._listasEmCurso = true;
    const api = window.SiengeApiService || window.SiengeAPI;
    try {
      const r = api && typeof api.getCompanies === "function" ? await api.getCompanies(false) : [];
      this.empresasSienge = (Array.isArray(r) ? r : (r && r.results) || []).map((e) => ({
        id: String(e.id), name: String(e.name || e.companyName || e.tradeName || "").trim(),
        tradeName: String(e.tradeName || e.fantasyName || "").trim(), cnpj: String(e.cnpj || e.cnpjNumber || "").trim()
      })).filter((e) => e.id).sort((a, b) => Number(a.id) - Number(b.id));
    } catch (e) {
      this.empresasSienge = [];
    }
    try {
      const r = api && typeof api.getCostCenters === "function" ? await api.getCostCenters(false) : [];
      this.ccSienge = (Array.isArray(r) ? r : (r && r.results) || []).map((c) => ({
        id: String(c.id), name: String(c.name || c.description || "").trim(), companyId: String(c.idCompany || c.companyId || (c.company && c.company.id) || "")
      })).filter((c) => c.id).sort((a, b) => Number(a.id) - Number(b.id));
    } catch (e) {
      this.ccSienge = [];
    }
    if (this.planosSienge === null) await this.carregarPlanosSienge();
    this._listasEmCurso = false;
    this.renderConfig();
  },

  nomeCcSienge(id) {
    const c = (this.ccSienge || []).find((x) => x.id === String(id));
    return c ? c.name : "";
  },

  // ----- edição (rascunho em this.estEdit; texto não redesenha a tela a cada letra) -----
  novaEmpresa() {
    this.estEdit = { tipo: "empresa", chaveOriginal: "", d: { siengeId: "", nome: "", razao: "", endereco: "", municipio: "", cep: "", cnpj: "", aba: "", cor: this.CORES[Object.keys(this.EMPRESAS).length % this.CORES.length] } };
    this.estAberto = "";
    this.estAviso = "";
    this.renderConfig();
    this.rolarParaEdicao();
  },

  editarEmpresa(chave) {
    const e = this.EMPRESAS[chave];
    if (!e) return;
    this.estEdit = { tipo: "empresa", chaveOriginal: chave, d: Object.assign({}, e, { siengeId: String(e.siengeId) }) };
    this.estAberto = "";
    this.estAviso = "";
    this.renderConfig();
    this.rolarParaEdicao();
  },

  novoCentro(op) {
    const primeira = Object.keys(this.EMPRESAS)[0] || "";
    const d = { chave: "", empresa: primeira, rotulo: "", tagArquivo: "", ccIds: [] };
    if (op === "acerto") Object.assign(d, { tipo: "folha", planosDespesa: [], titulo: { costCenterId: 0, paymentCategoriesId: "" } });
    this.estEdit = { tipo: op, chaveOriginal: "", d };
    this.estAberto = "";
    this.estAviso = "";
    this.renderConfig();
    this.rolarParaEdicao();
  },

  editarCentro(op, chave) {
    const lista = op === "acerto" ? this.CENTROS_ACERTO : this.CENTROS_MUTUO;
    const c = lista.find((x) => x.chave === chave);
    if (!c) return;
    this.estEdit = { tipo: op, chaveOriginal: chave, d: JSON.parse(JSON.stringify(c)) };
    this.estAberto = "";
    this.estAviso = "";
    this.renderConfig();
    this.rolarParaEdicao();
  },

  rolarParaEdicao() {
    const el = document.getElementById("mtd-est-form");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  },

  setEst(campo, valor) {
    if (!this.estEdit) return;
    const d = this.estEdit.d;
    if (campo === "tipo") d.tipo = String(valor);
    else d[campo] = String(valor == null ? "" : valor);
  },

  cancelarEst() {
    this.estEdit = null;
    this.estAberto = "";
    this.estBusca = "";
    this.renderConfig();
  },

  chaveNova(base, usadas) {
    const b = this.norm(base).replace(/[^A-Z0-9 -]/g, "").replace(/\s+/g, " ").trim() || "CENTRO";
    let k = b;
    for (let i = 2; usadas.indexOf(k) >= 0; i++) k = b + " " + i;
    return k;
  },

  async salvarEst() {
    if (!this.podeExecutar()) return alert("Seu perfil não tem permissão para alterar (Caixa e Banco → Mútuo → Editar).");
    const ed = this.estEdit;
    if (!ed) return;
    const d = ed.d;
    let aplicar;
    let rotuloAviso = "";
    if (ed.tipo === "empresa") {
      const sid = Number(d.siengeId);
      if (!sid) return alert("Escolha a empresa do Sienge.");
      if (!String(d.nome).trim() || !String(d.razao).trim()) return alert("Preencha o nome curto e a razão social (vão na Nota de Débito).");
      if (!String(d.cnpj).trim()) return alert("Preencha o CNPJ (vai na Nota de Débito).");
      const dup = Object.keys(this.EMPRESAS).find((k) => k !== ed.chaveOriginal && Number(this.EMPRESAS[k].siengeId) === sid);
      if (dup) return alert("A empresa " + sid + " já está cadastrada.");
      const chave = ed.chaveOriginal || ("E" + sid);
      const emp = { nome: String(d.nome).trim(), razao: String(d.razao).trim().toUpperCase(), endereco: String(d.endereco).trim(), municipio: String(d.municipio).trim(),
        cep: String(d.cep).trim(), cnpj: String(d.cnpj).trim(), siengeId: sid, aba: String(d.aba || "").trim(), cor: String(d.cor || "#105436") };
      rotuloAviso = "Empresa " + emp.nome + " salva.";
      aplicar = (est) => { est.empresas[chave] = emp; };
    } else {
      const op = ed.tipo;
      if (!this.EMPRESAS[d.empresa]) return alert("Escolha a empresa.");
      if (!String(d.rotulo).trim()) return alert("Preencha o nome do centro (aparece nos cartões e no nome do arquivo).");
      const ccIds = (d.ccIds || []).map(Number).filter((n) => n > 0);
      if (!ccIds.length) return alert("Marque pelo menos um centro de custo das despesas.");
      if (op === "acerto" && (!Number((d.titulo || {}).costCenterId) || !String((d.titulo || {}).paymentCategoriesId || ""))) {
        return alert("Escolha o centro de custo e o plano financeiro do título.");
      }
      const lista = op === "acerto" ? this.CENTROS_ACERTO : this.CENTROS_MUTUO;
      const conflito = lista.filter((c) => c.chave !== ed.chaveOriginal && c.ccIds.some((n) => ccIds.indexOf(n) >= 0));
      if (conflito.length && !confirm("Algum centro de custo marcado já está em " + conflito.map((c) => c.rotulo).join(", ")
        + ". A despesa vai para o primeiro centro da lista. Salvar mesmo assim?")) return;
      const usadas = lista.map((c) => c.chave);
      const chave = ed.chaveOriginal || this.chaveNova((op === "mutuo" ? "MUTUO - " : "") + d.rotulo, usadas);
      const c = Object.assign({}, ed.chaveOriginal ? lista.find((x) => x.chave === ed.chaveOriginal) : {}, {
        chave, empresa: d.empresa, rotulo: String(d.rotulo).trim(), tagArquivo: String(d.tagArquivo || d.rotulo).trim(), ccIds
      });
      if (op === "acerto") {
        c.tipo = d.tipo || "folha";
        c.planosDespesa = (d.planosDespesa || []).map(String);
        delete c.planos;
        c.titulo = { costCenterId: Number(d.titulo.costCenterId), paymentCategoriesId: String(d.titulo.paymentCategoriesId) };
      } else {
        c.tipo = "mutuo";
      }
      rotuloAviso = "Centro " + c.rotulo + " salvo.";
      aplicar = (est) => {
        const l = op === "acerto" ? est.acerto : est.mutuo;
        const i = l.findIndex((x) => x.chave === chave);
        if (i >= 0) l[i] = c; else l.push(c);
      };
    }
    this.estSalvando = true;
    this.estErro = "";
    this.renderConfig();
    try {
      await this.salvarEstrutura(aplicar);
      this.estEdit = null;
      this.estAberto = "";
      this.estAviso = rotuloAviso + " Vale a partir da próxima consulta na tela Mútuo.";
    } catch (e) {
      this.estErro = "Não foi possível salvar: " + ((e && e.message) || e);
    }
    this.estSalvando = false;
    this.render();
  },

  async excluirEst(tipo, chave) {
    if (!this.podeExecutar()) return alert("Seu perfil não tem permissão para alterar (Caixa e Banco → Mútuo → Editar).");
    let msg;
    if (tipo === "empresa") {
      const usada = this.CENTROS_ACERTO.concat(this.CENTROS_MUTUO).filter((c) => c.empresa === chave);
      if (usada.length) return alert("Esta empresa tem centros cadastrados (" + usada.map((c) => c.rotulo).join(", ") + "). Exclua os centros primeiro.");
      msg = "Excluir a empresa " + ((this.EMPRESAS[chave] || {}).nome || chave) + " do Mútuo?";
    } else {
      const c = (tipo === "acerto" ? this.CENTROS_ACERTO : this.CENTROS_MUTUO).find((x) => x.chave === chave);
      if (!c) return;
      msg = "Excluir o centro " + c.rotulo + " do " + (tipo === "acerto" ? "Acerto de despesa" : "Mútuo") + "? As Notas de Débito já emitidas continuam no Histórico.";
    }
    const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm(msg) : confirm(msg);
    if (!ok) return;
    this.estSalvando = true;
    this.renderConfig();
    try {
      await this.salvarEstrutura((est) => {
        if (tipo === "empresa") delete est.empresas[chave];
        else if (tipo === "acerto") est.acerto = est.acerto.filter((x) => x.chave !== chave);
        else est.mutuo = est.mutuo.filter((x) => x.chave !== chave);
      });
      if (this.estEdit && this.estEdit.chaveOriginal === chave) this.estEdit = null;
      this.estAviso = "Excluído.";
    } catch (e) {
      this.estErro = "Não foi possível excluir: " + ((e && e.message) || e);
    }
    this.estSalvando = false;
    this.render();
  },

  // ----- tela -----
  htmlEstrutura() {
    const pode = this.podeExecutar();
    const F = window.MlEmpresaFilter;
    const filtro = (opts) => (F ? F.html(opts) : "");
    const acoes = (lista) => (pode && typeof window.botoesAcaoHtml === "function" ? botoesAcaoHtml(lista) : "");
    const nomePlano = (id) => (((this.planosSienge || []).find((p) => p.id === String(id)) || {}).label || "");
    const ccTxt = (ids) => ids.map((n) => { const nm = this.nomeCcSienge(n); return nm ? n + " - " + nm : String(n); }).join(" • ");
    const emp = (k) => this.EMPRESAS[k] || {};
    const planosTxt = (c) => ((c.planosDespesa || []).length ? c.planosDespesa.map((id) => id + (nomePlano(id) ? " - " + nomePlano(id) : "")).join(" • ") : "Todos os planos");
    const empresasOrd = Object.keys(this.EMPRESAS).sort((a, b) => this.EMPRESAS[a].siengeId - this.EMPRESAS[b].siengeId);
    const vazio = (n, txt) => `<tr><td colspan="${n}" style="text-align:center;padding:24px;white-space:normal;">${txt}</td></tr>`;
    const titulo = (txt, qtd, botao) => `<div class="mtd-est-cab"><h3 class="tvig-section-title">${txt} <small>${qtd}</small></h3>${pode ? botao : ""}</div>`;

    const linhasEmp = empresasOrd.map((k) => {
      const e = emp(k);
      const usos = [this.CENTROS_ACERTO.some((c) => c.empresa === k) ? "Acerto" : "", this.CENTROS_MUTUO.some((c) => c.empresa === k) ? "Mútuo" : ""].filter(Boolean).join(" e ") || "—";
      return `<tr class="${this.estEdit && this.estEdit.tipo === "empresa" && this.estEdit.chaveOriginal === k ? "mtd-cfg-editando" : ""}">
        <td><span class="mtd-cor" style="background:${this.esc(e.cor)}"></span><span class="mtd-id">${e.siengeId}</span> ${this.esc(e.nome)}</td>
        <td title="${this.esc(e.razao)}">${this.esc(e.razao)}</td>
        <td>${this.esc(e.cnpj)}</td>
        <td title="${this.esc(e.endereco + " • " + e.municipio + " • " + e.cep)}">${this.esc(e.municipio)}</td>
        <td class="is-center">${this.esc(usos)}</td>
        <td class="is-right tvig-acoes">${acoes([{ tipo: "editar", onclick: "MutuoApp.editarEmpresa('" + this.esc(k) + "')" }, { tipo: "excluir", onclick: "MutuoApp.excluirEst('empresa','" + this.esc(k) + "')" }])}</td>
      </tr>`;
    }).join("") || vazio(6, "Nenhuma empresa cadastrada.");

    const linhasAcerto = this.CENTROS_ACERTO.map((c, i, l) => {
      const tipo = (this.TIPOS_ACERTO.find((t) => t.id === c.tipo) || {}).label || c.tipo;
      const plano = c.titulo.paymentCategoriesId + (nomePlano(c.titulo.paymentCategoriesId) ? " - " + nomePlano(c.titulo.paymentCategoriesId) : "");
      const ccTit = c.titulo.costCenterId + (this.nomeCcSienge(c.titulo.costCenterId) ? " - " + this.nomeCcSienge(c.titulo.costCenterId) : "");
      return `<tr class="${this.estEdit && this.estEdit.tipo === "acerto" && this.estEdit.chaveOriginal === c.chave ? "mtd-cfg-editando" : ""}">
        <td><span class="mtd-cor" style="background:${this.esc(emp(c.empresa).cor)}"></span>${this.esc(c.rotulo)}</td>
        <td title="${this.esc(emp(c.empresa).razao)}">${this.esc(emp(c.empresa).nome)}</td>
        <td>${this.esc(tipo)}</td>
        <td title="${this.esc(ccTxt(c.ccIds))}">${this.esc(ccTxt(c.ccIds))}</td>
        <td title="${this.esc(planosTxt(c))}">${this.esc(planosTxt(c))}</td>
        <td title="${this.esc(ccTit)}">${this.esc(ccTit)}</td>
        <td title="${this.esc(plano)}">${this.esc(plano)}</td>
        <td class="is-right tvig-acoes">${acoes([{ tipo: "editar", onclick: "MutuoApp.editarCentro('acerto','" + this.esc(c.chave) + "')" }, { tipo: "excluir", onclick: "MutuoApp.excluirEst('acerto','" + this.esc(c.chave) + "')" }])}</td>
      </tr>`;
    }).join("") || vazio(8, "Nenhum centro no Acerto de despesa.");

    const linhasMutuo = this.CENTROS_MUTUO.map((c, i, l) => `<tr class="${this.estEdit && this.estEdit.tipo === "mutuo" && this.estEdit.chaveOriginal === c.chave ? "mtd-cfg-editando" : ""}">
        <td><span class="mtd-cor" style="background:${this.esc(emp(c.empresa).cor)}"></span>${this.esc(c.rotulo)}</td>
        <td title="${this.esc(emp(c.empresa).razao)}">${this.esc(emp(c.empresa).nome)}</td>
        <td title="${this.esc(ccTxt(c.ccIds))}">${this.esc(ccTxt(c.ccIds))}</td>
        <td>${this.esc(c.tagArquivo)}</td>
        <td class="is-right tvig-acoes">${acoes([{ tipo: "editar", onclick: "MutuoApp.editarCentro('mutuo','" + this.esc(c.chave) + "')" }, { tipo: "excluir", onclick: "MutuoApp.excluirEst('mutuo','" + this.esc(c.chave) + "')" }])}</td>
      </tr>`).join("") || vazio(5, "Nenhum centro no Mútuo entre empresas.");

    const origem = this.estOrigem === "banco"
      ? "Configuração gravada" + (this.estPor ? " por " + this.estPor : "") + (this.estEm ? " em " + this.fmtData(this.estEm.slice(0, 10)) : "") + "."
      : "Estas são as empresas e regras que já estavam no Integra. Só mude se precisar.";
    const carregandoListas = !this.empresasSienge || !this.ccSienge;

    return `<div class="mtd-cfg">
      <p class="mtd-cfg-ajuda">Empresas que entram no Acerto de despesa e no Mútuo, e os centros de custo de cada uma. ${this.esc(origem)}
        Uma empresa nova entra aqui: cadastre a empresa e depois os centros dela.</p>
      ${this.estErro ? `<div class="mtd-erro">${this.esc(this.estErro)}</div>` : ""}
      ${this.estAviso ? `<p class="mtd-cfg-ok">${this.esc(this.estAviso)}</p>` : ""}
      ${carregandoListas ? `<p class="mtd-cfg-ajuda">Carregando empresas, centros de custo e plano financeiro do Sienge…</p>` : ""}
      ${this.estEdit ? this.htmlFormEst(filtro) : ""}
      <section class="search-filter-panel tvig-params mtd-cfg-painel">
        ${titulo("Empresas", empresasOrd.length + " empresa(s)", `<button type="button" class="btn btn-secondary" onclick="MutuoApp.novaEmpresa()"><i data-lucide="plus"></i> Nova empresa</button>`)}
        <p class="mtd-cfg-ajuda">Dados que vão no cabeçalho da Nota de Débito.</p>
        <div class="cc-scroll"><table class="cc-table mtd-cfg-tab">
          <colgroup><col style="width:22%"><col style="width:30%"><col style="width:15%"><col style="width:13%"><col style="width:10%"><col style="width:84px"></colgroup>
          <thead><tr><th>Empresa</th><th>Razão social</th><th>CNPJ</th><th>Município</th><th class="is-center">Entra em</th><th class="is-right">Ações</th></tr></thead>
          <tbody>${linhasEmp}</tbody>
        </table></div>
      </section>
      <section class="search-filter-panel tvig-params mtd-cfg-painel">
        ${titulo("Acerto de despesa", this.CENTROS_ACERTO.length + " centro(s)", `<button type="button" class="btn btn-secondary" onclick="MutuoApp.novoCentro('acerto')"><i data-lucide="plus"></i> Novo centro</button>`)}
        <p class="mtd-cfg-ajuda">Cada centro vira uma Nota de Débito e um título a pagar no Sienge (credor Moura Leite). A despesa entra no centro que tem o centro de custo e o plano financeiro dela.</p>
        <div class="cc-scroll"><table class="cc-table mtd-cfg-tab">
          <colgroup><col style="width:15%"><col style="width:11%"><col style="width:10%"><col style="width:17%"><col style="width:9%"><col style="width:14%"><col style="width:14%"><col style="width:84px"></colgroup>
          <thead><tr><th>Centro</th><th>Empresa</th><th>Tipo</th><th>Centros de custo das despesas</th><th>Planos das despesas</th><th>CC do título</th><th>Plano padrão do título</th><th class="is-right">Ações</th></tr></thead>
          <tbody>${linhasAcerto}</tbody>
        </table></div>
      </section>
      <section class="search-filter-panel tvig-params mtd-cfg-painel">
        ${titulo("Mútuo entre empresas", this.CENTROS_MUTUO.length + " centro(s)", `<button type="button" class="btn btn-secondary" onclick="MutuoApp.novoCentro('mutuo')"><i data-lucide="plus"></i> Novo centro</button>`)}
        <p class="mtd-cfg-ajuda">Cada centro vira uma Nota de Débito de Mútuo (sem título no Sienge), com todos os planos financeiros.</p>
        <div class="cc-scroll"><table class="cc-table mtd-cfg-tab">
          <colgroup><col style="width:20%"><col style="width:16%"><col><col style="width:16%"><col style="width:84px"></colgroup>
          <thead><tr><th>Centro</th><th>Empresa</th><th>Centros de custo das despesas</th><th>Nome no arquivo</th><th class="is-right">Ações</th></tr></thead>
          <tbody>${linhasMutuo}</tbody>
        </table></div>
      </section>
    </div>`;
  },

  htmlFormEst(filtro) {
    const ed = this.estEdit;
    const d = ed.d;
    const ab = this.estAberto;
    const campo = (rotulo, k, extra) => `<label class="mtd-campo">${rotulo}<input type="text" data-est="${k}" value="${this.esc(d[k] == null ? "" : d[k])}" ${extra || ""}></label>`;
    const botoes = `<div class="mtd-cfg-acoes">
        <button type="button" class="btn btn-primary" id="mtd-est-salvar" ${this.estSalvando ? "disabled" : ""}><i data-lucide="check"></i> ${this.estSalvando ? "Salvando…" : "Salvar"}</button>
        <button type="button" class="btn btn-secondary" id="mtd-est-cancelar">Cancelar</button>
      </div>`;
    if (ed.tipo === "empresa") {
      const itens = (this.empresasSienge || []).map((e) => ({ id: e.id, label: e.id + " - " + (e.name || "").toUpperCase() }));
      if (d.siengeId && !itens.some((i) => i.id === String(d.siengeId))) itens.unshift({ id: String(d.siengeId), label: d.siengeId + " - " + (d.razao || "") });
      return `<section class="search-filter-panel tvig-params mtd-cfg-painel" id="mtd-est-form">
        <h3 class="tvig-section-title">${ed.chaveOriginal ? "Alterar empresa" : "Nova empresa"}</h3>
        <div class="mtd-cfg-grade">
          <div>${filtro({ id: "mtd-est-emp", label: "Empresa do Sienge", single: true, items: itens, selectedIds: d.siengeId ? [String(d.siengeId)] : [],
            open: ab === "emp", query: ab === "emp" ? this.estBusca : "", emptyLabel: "Selecione a empresa",
            nouns: { singular: "empresa", plural: "empresas", none: "Carregando empresas…" } })}</div>
          ${campo("Nome curto (na descrição da ND)", "nome")}
          ${campo("Razão social", "razao")}
        </div>
        <div class="mtd-cfg-grade">
          ${campo("Endereço", "endereco")}
          ${campo("Município / UF", "municipio", 'placeholder="Ex.: ITU - SP"')}
          ${campo("CEP", "cep")}
        </div>
        <div class="mtd-cfg-grade">
          ${campo("CNPJ", "cnpj")}
          <label class="mtd-campo">Cor nos cartões<input type="color" data-est="cor" value="${this.esc(d.cor || "#105436")}" style="padding:2px 4px;width:80px;"></label>
          ${campo("Aba do modelo Excel (opcional)", "aba", 'placeholder="Vazio = primeira aba do modelo"')}
        </div>
        ${botoes}
      </section>`;
    }
    const op = ed.tipo;
    const empItens = Object.keys(this.EMPRESAS).sort((a, b) => this.EMPRESAS[a].siengeId - this.EMPRESAS[b].siengeId)
      .map((k) => ({ id: k, label: this.EMPRESAS[k].siengeId + " - " + this.EMPRESAS[k].razao }));
    const empSel = this.EMPRESAS[d.empresa] || {};
    const ccTodos = (this.ccSienge || []).map((c) => ({ id: c.id, label: c.id + " - " + c.name, companyId: c.companyId }));
    (d.ccIds || []).forEach((n) => { if (!ccTodos.some((c) => c.id === String(n))) ccTodos.push({ id: String(n), label: String(n) }); });
    // Agrupados pela empresa do Sienge dona do centro de custo: primeiro a empresa escolhida, depois a Moura Leite (1)
    // (no Acerto, as despesas ficam em centros de custo da Moura Leite), depois as demais.
    const nomeEmpSienge = (id) => { const e = (this.empresasSienge || []).find((x) => x.id === String(id)); return id ? id + " - " + (e ? e.name.toUpperCase() : "EMPRESA " + id) : "Sem empresa"; };
    const sidSel = String(empSel.siengeId || "");
    const ordemEmp = (cid) => (cid && cid === sidSel ? 0 : cid === "1" ? 1 : 2);
    const ccItens = ccTodos.map((c) => Object.assign({}, c, { group: "Empresa " + nomeEmpSienge(c.companyId), ord: ordemEmp(c.companyId) }))
      .sort((a, b) => a.ord - b.ord || Number(a.companyId || 0) - Number(b.companyId || 0) || Number(a.id) - Number(b.id));
    const tit = d.titulo || {};
    const planos = (this.planosSienge || []).map((p) => ({ id: p.id, label: p.id + " - " + p.label }));
    return `<section class="search-filter-panel tvig-params mtd-cfg-painel" id="mtd-est-form">
      <h3 class="tvig-section-title">${ed.chaveOriginal ? "Alterar centro" : "Novo centro"} — ${op === "acerto" ? "Acerto de despesa" : "Mútuo entre empresas"}</h3>
      <div class="mtd-cfg-grade">
        <div>${filtro({ id: "mtd-est-cempresa", label: "Empresa", single: true, keepOrder: true, items: empItens, selectedIds: d.empresa ? [d.empresa] : [],
          open: ab === "cempresa", query: "", emptyLabel: "Selecione a empresa" })}</div>
        ${campo("Nome do centro (cartões e Histórico)", "rotulo", 'placeholder="Ex.: Itu - Altavista I"')}
        ${campo("Nome no arquivo da ND", "tagArquivo", 'placeholder="Ex.: ITU"')}
      </div>
      <div class="mtd-cfg-grade">
        <div>${filtro({ id: "mtd-est-cc", label: "Centros de custo das despesas", keepOrder: true, items: ccItens, selectedIds: (d.ccIds || []).map(String),
          open: ab === "cc", query: ab === "cc" ? this.estBusca : "", emptyLabel: "Selecione os centros de custo", countMode: false,
          nouns: { singular: "centro de custo", plural: "centros de custo", none: "Carregando centros de custo…", noMatch: "Nenhum centro de custo com esse nome." } })}</div>
        ${op === "acerto" ? `<label class="mtd-campo">Tipo (texto da ND)<select data-est-sel="tipo">${this.TIPOS_ACERTO.map((t) => `<option value="${t.id}"${d.tipo === t.id ? " selected" : ""}>${this.esc(t.label)}</option>`).join("")}</select></label>
        <div>${filtro({ id: "mtd-est-dplano", label: "Planos das despesas", keepOrder: true, items: planos, selectedIds: (d.planosDespesa || []).map(String),
          open: ab === "dplano", query: ab === "dplano" ? this.estBusca : "", emptyMeansAll: true, emptyLabel: "Todos os planos", literalAll: true,
          nouns: { singular: "plano", plural: "planos", none: "Carregando o plano financeiro…", noMatch: "Nenhum plano com esse nome." } })}</div>` : "<div></div><div></div>"}
      </div>
      ${op === "acerto" ? `<div class="mtd-cfg-grade">
        <div>${filtro({ id: "mtd-est-tcc", label: "Centro de custo do título", single: true, keepOrder: true, items: ccItens, selectedIds: tit.costCenterId ? [String(tit.costCenterId)] : [],
          open: ab === "tcc", query: ab === "tcc" ? this.estBusca : "", emptyLabel: "Selecione o centro de custo",
          nouns: { singular: "centro de custo", plural: "centros de custo", none: "Carregando centros de custo…", noMatch: "Nenhum centro de custo com esse nome." } })}</div>
        <div>${filtro({ id: "mtd-est-tplano", label: "Plano padrão do título", single: true, keepOrder: true, items: planos, selectedIds: tit.paymentCategoriesId ? [String(tit.paymentCategoriesId)] : [],
          open: ab === "tplano", query: ab === "tplano" ? this.estBusca : "", emptyLabel: "Selecione o plano financeiro",
          nouns: { singular: "plano", plural: "planos", none: "Carregando o plano financeiro…", noMatch: "Nenhum plano com esse nome." } })}</div>
        <div></div>
      </div>
      <p class="mtd-cfg-ajuda">Planos das despesas: nenhum marcado = entram as despesas de todos os planos. O plano padrão do título vale para os credores sem regra na aba Plano por credor.</p>` : ""}
      ${botoes}
    </section>`;
  },

  ligarEstrutura(root) {
    const form = root.querySelector("#mtd-est-form");
    root.querySelectorAll("[data-est]").forEach((el) => {
      el.oninput = () => this.setEst(el.getAttribute("data-est"), el.value);
    });
    root.querySelectorAll("[data-est-sel]").forEach((el) => {
      el.onchange = () => this.setEst(el.getAttribute("data-est-sel"), el.value);
    });
    root.querySelectorAll("[data-est-chk]").forEach((el) => {
      el.onchange = () => this.setEst(el.getAttribute("data-est-chk"), el.checked);
    });
    const s = root.querySelector("#mtd-est-salvar");
    if (s) s.onclick = () => this.salvarEst();
    const c = root.querySelector("#mtd-est-cancelar");
    if (c) c.onclick = () => this.cancelarEst();
    const F = window.MlEmpresaFilter;
    if (!F || !form || !this.estEdit) return;
    const d = this.estEdit.d;
    const abrir = (qual) => () => {
      this.estAberto = this.estAberto === qual ? "" : qual;
      this.estBusca = "";
      this.renderConfig();
      const b = document.getElementById("mtd-est-" + qual + "-search");
      if (b && this.estAberto === qual) b.focus();
    };
    const fechar = (qual) => () => { if (this.estAberto !== qual) return; this.estAberto = ""; this.renderConfig(); };
    const busca = (q) => { this.estBusca = String(q || ""); this.renderConfig(); };
    const liga = (qual, extra) => {
      if (!root.querySelector("#mtd-est-" + qual)) return;
      F.bind("mtd-est-" + qual, Object.assign({ toggleOpen: abrir(qual), close: fechar(qual), setQuery: busca }, extra));
    };
    liga("emp", {
      toggleId: (id) => {
        const e = (this.empresasSienge || []).find((x) => x.id === String(id)) || {};
        d.siengeId = String(id);
        if (!d.razao) d.razao = (e.name || "").toUpperCase();
        if (!d.nome) d.nome = e.tradeName || e.name || "";
        if (!d.cnpj && e.cnpj) d.cnpj = e.cnpj;
        this.estAberto = "";
        this.renderConfig();
      }
    });
    liga("cempresa", { toggleId: (id) => { d.empresa = String(id); this.estAberto = ""; this.renderConfig(); }, setQuery: () => {} });
    liga("cc", {
      toggleId: (id, on) => {
        const set = new Set((d.ccIds || []).map(String));
        if (on) set.add(String(id)); else set.delete(String(id));
        d.ccIds = [...set].map(Number);
        this.renderConfig();
      },
      selectAll: () => {
        // "Marcar todos" marca os que aparecem na busca (ex.: digite "ALTAVISTA"); sem busca, os da empresa escolhida.
        const q = this.norm(this.estBusca);
        const sid = String((this.EMPRESAS[d.empresa] || {}).siengeId || "");
        const novos = (this.ccSienge || []).filter((x) => (q ? this.norm(x.id + " " + x.name).indexOf(q) >= 0 : x.companyId === sid)).map((x) => Number(x.id));
        d.ccIds = [...new Set((d.ccIds || []).map(Number).concat(novos))];
        this.renderConfig();
      },
      selectNone: () => {
        // Com busca, desmarca só os que aparecem; sem busca, desmarca todos.
        const q = this.norm(this.estBusca);
        d.ccIds = q ? (d.ccIds || []).filter((n) => this.norm(n + " " + this.nomeCcSienge(n)).indexOf(q) < 0) : [];
        this.renderConfig();
      }
    });
    liga("dplano", {
      toggleId: (id, on) => {
        const set = new Set((d.planosDespesa || []).map(String));
        if (on) set.add(String(id)); else set.delete(String(id));
        d.planosDespesa = [...set].sort();
        this.renderConfig();
      },
      selectAll: () => {
        const q = this.norm(this.estBusca);
        const novos = (this.planosSienge || []).filter((p) => !q || this.norm(p.id + " " + p.label).indexOf(q) >= 0).map((p) => p.id);
        d.planosDespesa = [...new Set((d.planosDespesa || []).concat(novos))].sort();
        this.renderConfig();
      },
      selectNone: () => {
        const q = this.norm(this.estBusca);
        d.planosDespesa = q ? (d.planosDespesa || []).filter((id) => this.norm(id + " " + ((this.planosSienge || []).find((p) => p.id === id) || {}).label).indexOf(q) < 0) : [];
        this.renderConfig();
      }
    });
    liga("tcc", { toggleId: (id) => { d.titulo = Object.assign({}, d.titulo, { costCenterId: Number(id) }); this.estAberto = ""; this.renderConfig(); } });
    liga("tplano", { toggleId: (id) => { d.titulo = Object.assign({}, d.titulo, { paymentCategoriesId: String(id) }); this.estAberto = ""; this.renderConfig(); } });
  },

  // ---------- tela Configurações do Mútuo (menu: abaixo de Mútuo) ----------
  async initConfig() {
    this.injetarEstilo();
    if (!this.mesAno) this.mesAno = this.hojeIso().slice(0, 7);
    this.renderConfig();
    await this.carregarEstrutura(true);
    if (this.cfgAba === "estrutura") this.carregarListasEstrutura();
    this.carregarConfig(true);
  },

  renderConfig() {
    const root = document.getElementById("mutuo-config-root");
    if (!root) return;
    this.injetarEstilo();
    const foco = document.activeElement && document.activeElement.id;
    if (!this.cfgCarregada && !this.cfgErro) {
      root.innerHTML = `<div class="mtd-page"><div class="ml-load"><div class="loading-spinner" aria-hidden="true"></div><div class="loading-status-text">Carregando as configurações…</div></div></div>`;
      return;
    }
    const pode = this.podeExecutar();
    const planos = this.planosSienge || [];
    const nomePlano = (id) => ((planos.find((p) => p.id === String(id)) || {}).label || "");
    const empresas = this.empresasAcerto();
    const nomeEmp = (id) => { const e = empresas.find((x) => x.id === String(id)); return e ? e.label : String(id); };
    const F = window.MlEmpresaFilter;
    const filtro = (opts) => (F ? F.html(opts) : "");
    const ab = this.cfgAberto;
    const form = pode ? `<section class="search-filter-panel tvig-params mtd-cfg-painel" id="mtd-cfg-form" style="margin-top:0;">
        <h3 class="tvig-section-title">${this.cfgEditId ? "Alterar regra" : "Nova regra"}</h3>
        <div class="mtd-cfg-grade">
          <div>${filtro({ id: "mtd-cfg-credor", label: "Credor", single: true, keepOrder: true, items: this.itensCredor(),
            selectedIds: this.cfgCredor ? [this.cfgCredor] : [], open: ab === "credor", query: this.cfgCredorBusca,
            emptyLabel: "Selecione o credor", nouns: { singular: "credor", plural: "credores", none: this.credoresBase ? "Selecione o credor" : "Carregando credores…", noMatch: "Nenhum credor com esse nome. Digite parte do nome ou o código." } })}</div>
          <div>${filtro({ id: "mtd-cfg-plano", label: "Plano financeiro do título", single: true, keepOrder: true,
            items: planos.map((p) => ({ id: p.id, label: p.id + " - " + p.label })), selectedIds: this.cfgPlano ? [this.cfgPlano] : [],
            open: ab === "plano", query: this.cfgPlanoBusca, emptyLabel: "Selecione o plano financeiro",
            nouns: { singular: "plano", plural: "planos", none: "Carregando o plano financeiro…", noMatch: "Nenhum plano com esse nome." } })}</div>
          <div>${filtro({ id: "mtd-cfg-emp", label: "Empresas", items: empresas, selectedIds: this.cfgEmpresas, open: ab === "emp",
            query: "", emptyMeansAll: true, emptyLabel: "Todas as empresas", literalAll: true })}</div>
        </div>
        <p class="mtd-cfg-ajuda">Nenhuma empresa marcada = a regra vale para todas as empresas do Acerto de despesa.</p>
        <div class="mtd-cfg-acoes">
          <button type="button" class="btn btn-primary" id="mtd-cfg-salvar" ${this.cfgSalvando ? "disabled" : ""}><i data-lucide="check"></i> ${this.cfgSalvando ? "Salvando…" : (this.cfgEditId ? "Salvar alteração" : "Salvar regra")}</button>
          ${this.cfgEditId || this.cfgCredor || this.cfgPlano || this.cfgEmpresas.length ? `<button type="button" class="btn btn-secondary" id="mtd-cfg-cancelar">${this.cfgEditId ? "Cancelar alteração" : "Limpar"}</button>` : ""}
        </div>
      </section>` : `<p class="mtd-cfg-ajuda">Só quem tem permissão de editar o Mútuo pode alterar as regras.</p>`;
    const regras = this.regras.slice().sort((a, b) => String(a.credorNome).localeCompare(String(b.credorNome), "pt-BR"));
    const linhas = regras.length ? regras.map((r) => {
      const emps = (r.empresas || []).length ? r.empresas.map(nomeEmp).join(" • ") : "Todas as empresas";
      const plano = r.planoId + " - " + (nomePlano(r.planoId) || r.planoNome);
      return `<tr class="${r.id === this.cfgEditId ? "mtd-cfg-editando" : ""}">
        <td title="${this.esc(r.credorId + " - " + r.credorNome)}"><span class="mtd-id">${this.esc(r.credorId)}</span> ${this.esc(r.credorNome)}</td>
        <td title="${this.esc(plano)}">${this.esc(plano)}</td>
        <td title="${this.esc(emps)}">${this.esc(emps)}</td>
        <td title="${this.esc(r.por || "")}">${this.esc(r.por || "—")}</td>
        <td class="is-center">${this.fmtData(String(r.em || "").slice(0, 10))}</td>
        <td class="is-right tvig-acoes">${pode && typeof window.botoesAcaoHtml === "function" ? botoesAcaoHtml([
          { tipo: "editar", onclick: "MutuoApp.editarRegra('" + this.esc(r.id) + "')" },
          { tipo: "excluir", onclick: "MutuoApp.excluirRegra('" + this.esc(r.id) + "')" }
        ]) : ""}</td>
      </tr>`;
    }).join("") : `<tr><td colspan="6" style="text-align:center;padding:30px;white-space:normal;">Nenhuma regra cadastrada. Sem regra, o título usa o plano padrão de cada empresa.</td></tr>`;
    const centros = this.CENTROS_ACERTO.filter((c) => (this.totais[c.chave] || 0) > 0);
    const simulacao = !this.ehMutuo() && this.consultado && centros.length ? `<section class="search-filter-panel tvig-params mtd-cfg-painel">
        <h3 class="tvig-section-title">Como ficariam os títulos de ${this.esc(this.competencia().label)}</h3>
        ${centros.map((c) => {
          const rt = this.rateioTitulo(c);
          return `<div class="mtd-res-item"><strong>${this.esc(c.rotulo)}</strong><span>${this.brl(this.totais[c.chave])}</span>
            <div class="mtd-msg">${rt.map((g) => this.esc(g.id + " - " + (nomePlano(g.id) || g.nome)) + ": " + this.money(g.valor) + " (" + String(g.pct).replace(".", ",") + "%)").join(" • ")}</div></div>`;
        }).join("")}
      </section>` : `<p class="mtd-cfg-ajuda">Para ver como ficariam os títulos de um mês, consulte as despesas do Acerto na tela Mútuo e volte aqui.</p>`;
    const htmlCredor = `<div class="mtd-cfg">
      <p class="mtd-cfg-ajuda">No Acerto de despesa, o título a pagar no Sienge é dividido por plano financeiro conforme o credor de cada despesa.
        Credor sem regra fica no plano padrão da empresa. O Mútuo entre empresas não gera título, então estas regras não valem para ele.</p>
      ${this.cfgErro ? `<div class="mtd-erro">${this.esc(this.cfgErro)}</div>` : ""}
      ${this.cfgAviso ? `<p class="mtd-cfg-ok">${this.esc(this.cfgAviso)}</p>` : ""}
      ${form}
      <section class="search-filter-panel tvig-params mtd-cfg-painel">
        <div class="mtd-cfg-titulo" id="mtd-cfg-regras-toggle" role="button" tabindex="0" aria-expanded="${this.cfgRegrasAberto ? "true" : "false"}" title="${this.cfgRegrasAberto ? "Recolher" : "Mostrar"} as regras">
          <h3 class="tvig-section-title">Regras cadastradas <small>${regras.length} regra(s)</small></h3>
          <span class="mtd-cfg-seta${this.cfgRegrasAberto ? " is-aberto" : ""}"><i data-lucide="chevron-down"></i></span>
        </div>
        ${this.cfgRegrasAberto ? `<div class="cc-scroll">
          <table class="cc-table mtd-cfg-tab">
            <colgroup><col style="width:25%"><col style="width:22%"><col style="width:23%"><col style="width:14%"><col style="width:8%"><col style="width:84px"></colgroup>
            <thead><tr><th>Credor</th><th>Plano financeiro</th><th>Empresas</th><th>Cadastrado por</th><th class="is-center">Em</th><th class="is-right">Ações</th></tr></thead>
            <tbody>${linhas}</tbody>
          </table>
        </div>` : ""}
      </section>
      ${simulacao}
    </div>`;
    const abaCfg = this.cfgAba === "estrutura" ? "estrutura" : "credor";
    root.innerHTML = `<div class="mtd-page mtd-cfg">
      <div class="mtd-abas">
        <button type="button" class="${abaCfg === "credor" ? "on" : ""}" data-cfg-aba="credor">Plano por credor</button>
        <button type="button" class="${abaCfg === "estrutura" ? "on" : ""}" data-cfg-aba="estrutura">Empresas e centros de custo</button>
      </div>
      ${abaCfg === "estrutura" ? this.htmlEstrutura() : htmlCredor}
    </div>`;
    root.querySelectorAll("[data-cfg-aba]").forEach((b) => {
      b.onclick = () => {
        this.cfgAba = b.getAttribute("data-cfg-aba");
        this.cfgAberto = "";
        if (this.cfgAba === "estrutura") this.carregarListasEstrutura();
        this.renderConfig();
      };
    });
    this.ligarConfig(root);
    this.ligarEstrutura(root);
    if (typeof window.crmCriarIcones === "function") window.crmCriarIcones(root);
    else if (window.lucide) lucide.createIcons();
    if (foco && /^mtd-(cfg|est)-[a-z0-9-]+-search$/.test(foco)) {
      const el = document.getElementById(foco);
      if (el) { const n = el.value.length; el.focus(); try { el.setSelectionRange(n, n); } catch (e) {} }
    }
  },

  ligarConfig(root) {
    const F = window.MlEmpresaFilter;
    if (F) {
      const abrir = (qual) => {
        this.cfgAberto = this.cfgAberto === qual ? "" : qual;
        this.renderConfig();
        const busca = document.getElementById("mtd-cfg-" + qual + "-search");
        if (busca && this.cfgAberto === qual) busca.focus();
      };
      const fechar = (qual) => () => { if (this.cfgAberto !== qual) return; this.cfgAberto = ""; this.renderConfig(); };
      if (root.querySelector("#mtd-cfg-credor")) F.bind("mtd-cfg-credor", {
        toggleOpen: () => abrir("credor"), close: fechar("credor"),
        setQuery: (q) => { this.cfgCredorBusca = String(q || ""); this.renderConfig(); },
        toggleId: (id) => { this.cfgCredor = String(id); this.cfgAberto = ""; this.cfgCredorBusca = ""; this.renderConfig(); }
      });
      if (root.querySelector("#mtd-cfg-plano")) F.bind("mtd-cfg-plano", {
        toggleOpen: () => abrir("plano"), close: fechar("plano"),
        setQuery: (q) => { this.cfgPlanoBusca = String(q || ""); this.renderConfig(); },
        toggleId: (id) => { this.cfgPlano = String(id); this.cfgAberto = ""; this.cfgPlanoBusca = ""; this.renderConfig(); }
      });
      if (root.querySelector("#mtd-cfg-emp")) F.bind("mtd-cfg-emp", {
        toggleOpen: () => abrir("emp"), close: fechar("emp"),
        setQuery: () => {},
        toggleId: (id, on) => { const s = new Set(this.cfgEmpresas.map(String)); if (on) s.add(String(id)); else s.delete(String(id)); this.cfgEmpresas = [...s]; this.renderConfig(); },
        selectAll: () => { this.cfgEmpresas = this.empresasAcerto().map((e) => e.id); this.renderConfig(); },
        selectNone: () => { this.cfgEmpresas = []; this.renderConfig(); }
      });
    }
    const salvar = root.querySelector("#mtd-cfg-salvar");
    if (salvar) salvar.onclick = () => this.salvarRegra();
    const tg = root.querySelector("#mtd-cfg-regras-toggle");
    if (tg) {
      const alternar = () => { this.cfgRegrasAberto = !this.cfgRegrasAberto; this.renderConfig(); };
      tg.onclick = alternar;
      tg.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); alternar(); } };
    }
    const cancelar = root.querySelector("#mtd-cfg-cancelar");
    if (cancelar) cancelar.onclick = () => { this.limparFormRegra(); this.cfgAviso = ""; this.renderConfig(); };
  },

  render() {
    const root = document.getElementById("mutuo-root");
    if (!root) return;
    this.injetarEstilo();
    const comp = this.competencia();
    const dia = this.diaDoAcerto(comp.ano, comp.mes);
    const ehHoje = dia === this.hojeIso();
    const ocupado = this.loading || this.executando;
    const carga = ocupado ? `<div class="ml-load">
        <div class="loading-spinner" aria-hidden="true"></div>
        <div class="loading-status-text">${this.esc(this.progresso || "Carregando…")}</div>
      </div>` : "";
    const comCentro = {};
    this.centros().forEach((c) => { comCentro[c.empresa] = true; });
    const itensEmp = Object.keys(this.EMPRESAS)
      .filter((k) => comCentro[k])
      .map((k) => ({ id: String(this.EMPRESAS[k].siengeId), label: this.EMPRESAS[k].razao, chave: k }))
      .sort((a, b) => Number(a.id) - Number(b.id));
    const empSel = this.empresa === "TODAS" ? "TODAS" : String((this.EMPRESAS[this.empresa] || {}).siengeId || "TODAS");
    this._itensEmp = itensEmp;
    const filtroEmp = window.MlSelectUnico
      ? MlSelectUnico.html({ id: "mtd-emp", label: "Empresa", items: itensEmp, selectedId: empSel, todos: { id: "TODAS", label: "Todas as empresas" }, largura: "420px" })
      : "";
    root.innerHTML = `<div class="mtd-page">
      <div class="mtd-topo">
        <label class="mtd-campo">Operação
          <select id="mtd-op">
            <option value="ACERTO_DESPESA"${!this.ehMutuo() ? " selected" : ""}>Acerto de despesa entre empresas</option>
            <option value="MUTUO"${this.ehMutuo() ? " selected" : ""}>Mútuo entre empresas</option>
          </select>
        </label>
        ${filtroEmp}
        <label class="mtd-campo">Mês/Ano<input type="month" id="mtd-mes" value="${this.esc(this.mesAno || this.hojeIso().slice(0, 7))}"></label>
        <div class="mtd-acoes">
          <button type="button" class="btn btn-primary cc-atualizar" id="mtd-consultar" ${ocupado ? "disabled" : ""}><i data-lucide="refresh-cw"></i> Consultar despesas</button>
          <button type="button" class="btn btn-secondary" id="mtd-previa" ${ocupado || !this.consultado ? "disabled" : ""} title="Monta os arquivos para conferir. Não grava nada."><i data-lucide="file-search"></i> Gerar ND (prévia)</button>
          ${this.podeExecutar() ? `<button type="button" class="btn btn-primary" id="mtd-executar" ${ocupado || !this.consultado ? "disabled" : ""} title="${this.ehMutuo() ? "Emite e guarda as Notas de Débito" : "Emite as Notas de Débito e cria os títulos no Sienge"}"><i data-lucide="check-check"></i> Executar</button>` : ""}
        </div>
      </div>
      <div class="mtd-info">
        <span class="mtd-chip">Competência ${this.esc(comp.label)}</span>
        <span class="mtd-chip${ehHoje ? " hoje" : ""}">${ehHoje ? "Hoje é o dia do acerto" : "Dia do acerto: " + this.fmtData(dia)}</span>
        <span class="mtd-chip">Conta ${this.CONTA} • Itaú ag. 0223</span>
        ${this.ehMutuo() ? `<span class="mtd-chip">Mútuo não gera título no Sienge</span>` : `<span class="mtd-chip">Executar cria título a pagar no Sienge</span>`}
      </div>
      ${this.htmlPasta()}
      ${this.erro ? `<div class="mtd-erro">${this.esc(this.erro)}</div>` : ""}
      ${carga}
      ${this.htmlResultado()}
      ${this.htmlComplementar()}
      ${this.htmlCards()}
      <div>
        <div class="mtd-abas">
          <button type="button" class="${this.aba === "despesas" ? "on" : ""}" data-aba="despesas">Detalhamento das despesas</button>
          <button type="button" class="${this.aba === "historico" ? "on" : ""}" data-aba="historico">Histórico de Notas de Débito</button>
        </div>
        ${this.aba === "historico" ? `<div style="margin-top:10px;">${this.htmlHistorico()}</div>` : this.htmlTabela()}
      </div>
    </div>`;
    this.ligar(root);
    if (typeof window.crmCriarIcones === "function") window.crmCriarIcones(root);
    else if (window.lucide) lucide.createIcons();
    // A tela Configurações (menu abaixo de Mútuo) usa o mesmo estado: atualiza junto.
    this.renderConfig();
  },

  ligar(root) {
    const $ = (id) => root.querySelector("#" + id);
    this.ligarPasta(root);
    const op = $("mtd-op");
    if (op) op.onchange = () => {
      this.operacao = op.value;
      if (this.empresa !== "TODAS" && !this.centros().some((c) => c.empresa === this.empresa)) this.empresa = "TODAS";
      this.limpar();
      this.consultar();
    };
    if (window.MlSelectUnico) {
      MlSelectUnico.bind("mtd-emp", {
        onSelect: (id) => {
          const it = (this._itensEmp || []).find((i) => i.id === id);
          this.empresa = it ? it.chave : "TODAS";
          this.resultado = null;
          this.recalcularNdPrevistas();
          this.render();
        }
      });
    }
    const mes = $("mtd-mes");
    if (mes) mes.onchange = () => { this.mesAno = mes.value; this.limpar(); this.consultar(); };
    const c = $("mtd-consultar");
    if (c) c.onclick = () => this.consultar();
    const p = $("mtd-previa");
    if (p) p.onclick = () => this.gerarPrevia();
    const x = $("mtd-executar");
    if (x) x.onclick = () => this.executar();
    root.querySelectorAll("[data-compl]").forEach((cb) => {
      cb.onchange = () => { this.compMarcados[cb.getAttribute("data-compl")] = cb.checked; this.render(); };
    });
    const cp = $("mtd-compl-previa");
    if (cp) cp.onclick = () => this.gerarComplementar(true);
    const cg = $("mtd-compl-gerar");
    if (cg) cg.onclick = () => this.gerarComplementar(false);
    const busca = $("mtd-busca");
    if (busca) busca.oninput = () => {
      this.busca = busca.value;
      const pos = busca.selectionStart;
      this.render();
      const nova = root.querySelector("#mtd-busca");
      if (nova) { nova.focus(); try { nova.setSelectionRange(pos, pos); } catch (e) {} }
    };
    root.querySelectorAll(".mtd-abas button").forEach((b) => {
      b.onclick = () => { this.aba = b.getAttribute("data-aba"); this.render(); };
    });
  },

  limpar() {
    this.lancamentos = [];
    this.totais = {};
    this.ndPrevistas = {};
    this.consultado = false;
    this.histMes = null;
    this.histMesErro = false;
    this.compMarcados = {};
    this.resultado = null;
    this.erro = "";
  },

  async init() {
    if (!this.mesAno) this.mesAno = this.hojeIso().slice(0, 7);
    if (this.consultado || this.loading) { this.render(); return; }
    // Empresas e centros vêm das Configurações (sem nada gravado, os de sempre).
    if (!this.estCarregada) {
      this.loading = true;
      this.progresso = "Lendo as empresas e centros do Mútuo…";
      this.render();
      await this.carregarEstrutura();
      this.loading = false;
    }
    this.consultar();
  }
};
