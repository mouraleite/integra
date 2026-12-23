/* Libera custas judiciais pendentes e gera o título a pagar REEM no Sienge. */
const PagarReembolsoApp = {
  itens: [],
  documentosUsados: [],
  marcados: {},
  retornos: [],
  busca: "",
  aba: "liberar",
  mlIni: "",
  mlFim: "",
  colIni: "",
  colFim: "",
  carregando: false,
  liberando: false,
  CREDOR: 2244,
  CONTA: "2030211",

  esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },

  money(n) {
    return (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  },

  dataBr(iso) {
    const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? (m[3] + "/" + m[2] + "/" + m[1]) : "";
  },

  hoje() {
    try {
      return new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit"
      }).format(new Date());
    } catch (e) {
      return new Date().toISOString().slice(0, 10);
    }
  },

  maisDias(iso, n) {
    const p = String(iso || "").split("-").map(Number);
    const dt = new Date(Date.UTC(p[0], (p[1] || 1) - 1, p[2] || 1));
    dt.setUTCDate(dt.getUTCDate() + n);
    return dt.toISOString().slice(0, 10);
  },

  testeExcluido(item) {
    const sale = String(item && item.saleId || "");
    const bill = String(item && item.billId || "");
    const nome = this.fold(item && item.customerName);
    if (sale === "393" && (bill === "111129" || nome.indexOf("maria de lourdes") >= 0)) return true;
    if (sale === "1645" && (bill === "111127" || nome.indexOf("sidnei") >= 0)) return true;
    return false;
  },

  pendente(item) {
    return item && !String(item.billId || "").trim();
  },

  fold(v) {
    return String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  },

  noPeriodo(iso, ini, fim) {
    if (!ini && !fim) return true;
    const d = String(iso || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
    if (ini && d < ini) return false;
    if (fim && d > fim) return false;
    return true;
  },

  /* Data do reembolso da Moura Leite: dia em que pagou o título a pagar (Pago) ou o vencimento (Programado). */
  dataReembolso(item) {
    if (this.pendente(item)) return "";
    const pago = item.reemPago ? String(item.pagoEm || "").slice(0, 10) : "";
    return pago || String(item.dueDate || "").slice(0, 10);
  },

  /* Em qual aba o reembolso fica: A liberar (sem título a pagar), Programados ou Pagos. */
  abaDe(item) {
    if (this.pendente(item)) return "liberar";
    return item.reemPago ? "pagos" : "programados";
  },

  /* Busca e datas, sem olhar a aba (serve para os contadores das abas). */
  filtrados() {
    const q = this.fold(this.busca);
    return this.itens.filter((item) => {
      // Reembolso pago pela Moura Leite: data do título a pagar (a coluna "Reembolso").
      if (!this.noPeriodo(this.dataReembolso(item), this.mlIni, this.mlFim)) return false;
      // Custas pagas pela Colenci: "Data de pagamento das custas", digitada no lançamento.
      if (!this.noPeriodo(item.data, this.colIni, this.colFim)) return false;
      if (!q) return true;
      const blob = this.fold([item.saleId, item.billId, item.customerName, item.processoConsulta, item.processo].filter(Boolean).join(" "));
      if (blob.indexOf(q) >= 0) return true;
      const dq = q.replace(/\D/g, "");
      return dq.length >= 6 && String(item.processoConsulta || item.processo || "").replace(/\D/g, "").indexOf(dq) >= 0;
    });
  },

  visiveis() {
    return this.filtrados().filter((item) => this.abaDe(item) === this.aba);
  },

  abasHtml() {
    const cont = { liberar: 0, programados: 0, pagos: 0 };
    this.filtrados().forEach((item) => { cont[this.abaDe(item)]++; });
    const defs = [
      ["liberar", "A liberar", "file-clock"],
      ["programados", "Programados", "calendar-clock"],
      ["pagos", "Pagos", "circle-check-big"]
    ];
    return `<div class="ml-tabs pr-abas" role="tablist">${defs.map(([id, rotulo, icone]) =>
      `<button type="button" role="tab" aria-selected="${this.aba === id}" class="ml-tab ${this.aba === id ? "is-active" : ""}" data-pr-aba="${id}"><i data-lucide="${icone}"></i> ${rotulo} <span class="ml-tab-count">${cont[id]}</span></button>`
    ).join("")}</div>`;
  },

  situacao(item) {
    if (this.pendente(item)) return { rotulo: "—", classe: "" };
    if (item.reemPago) return { rotulo: "Pago", classe: "is-pago" };
    return { rotulo: "Programado", classe: "is-prog" };
  },

  pronto(item) {
    return this.pendente(item) && Number(item.valor) > 0 && String(item.companyId || "").replace(/\D/g, "")
      && String(item.costCenterId || "").replace(/\D/g, "");
  },

  podeEditar() {
    return typeof window.hasCrmPerm === "function" && window.hasCrmPerm("sub_fin_cr_pagar_reembolso_editar") === true;
  },

  /* 11/12/2026: inclui custas o perfil advogado (Colenci) e quem edita o Pagar reembolso. Liberar segue só com editar. */
  podeIncluir() {
    if (this.podeEditar()) return true;
    const u = (window.AppState && AppState.currentUser) || {};
    const tipo = String(u.operatorType || u.opType || u.tipoOperador || "").toLowerCase();
    return tipo === "advogado";
  },

  // Tabela custas_judiciais no Supabase (área cobrança/jurídico): listar / gravar(id, obj, {merge}) / excluir.
  fb() {
    return window.DadosCobranca ? window.DadosCobranca.tabela("custas_judiciais") : null;
  },

  init() {
    // Quem só consulta não libera nada: abre direto nos programados.
    if (!this.podeEditar() && !this.podeIncluir() && this.aba === "liberar") this.aba = "programados";
    this.renderCasca();
    this.carregar();
  },

  renderCasca() {
    const root = document.getElementById("pagar-reembolso-root");
    if (!root) return;
    const edita = this.podeEditar();
    root.innerHTML = `<div class="pr-topo">
        <p class="cj-nota">${edita ? "Marque os reembolsos pendentes e libere. Cada título a receber gera um título a pagar no Sienge, com vencimento em 10 dias." : "Consulta dos reembolsos. Dá para ver o que está pago e o que está programado. A liberação fica com quem tem permissão de editar."}</p>
        <div class="pr-barra">
          <div class="search-box-wrapper pr-busca-fila">
            <input type="text" id="pr-busca" class="search-input" placeholder="Pesquise pelo título ou nome do cliente..." style="font-style: italic;" autocomplete="off" value="${this.esc(this.busca)}">
            <i data-lucide="search" class="search-icon"></i>
          </div>
          ${this.podeIncluir() ? `<button type="button" class="btn btn-outline pr-incluir" id="pr-incluir"><i data-lucide="plus" style="width:15px;height:15px;"></i> Incluir custas</button>` : ""}
          ${edita ? `<button type="button" class="btn btn-primary" id="pr-liberar">Liberar</button>` : ""}
        </div>
        <div class="pr-filtros">
          <div class="pr-periodo" title="Data do reembolso: dia em que a Moura Leite pagou o título a pagar (ou o vencimento, se ainda programado)">
            <span>Reembolso pago pela Moura Leite</span>
            <div class="pr-datas">
              <label>De <input type="date" id="pr-ml-ini" value="${this.esc(this.mlIni)}"></label>
              <label>Até <input type="date" id="pr-ml-fim" value="${this.esc(this.mlFim)}"></label>
            </div>
          </div>
          <div class="pr-periodo" title="Data de pagamento das custas informada no lançamento das custas judiciais">
            <span>Custas pagas pela Colenci</span>
            <div class="pr-datas">
              <label>De <input type="date" id="pr-col-ini" value="${this.esc(this.colIni)}"></label>
              <label>Até <input type="date" id="pr-col-fim" value="${this.esc(this.colFim)}"></label>
            </div>
          </div>
          <div class="pr-acoes">
            <button type="button" class="btn btn-primary" id="pr-limpar" title="Limpar busca e datas">
              <i data-lucide="eraser" style="width:14px;height:14px;"></i> Limpar
            </button>
            <button type="button" class="btn btn-excel pr-excel" id="pr-excel" title="Exportar tabela atual para Excel">
              <i data-lucide="download" style="width:14px;height:14px;"></i> Exportar em Excel
            </button>
          </div>
        </div>
      </div>
      <div id="pr-abas-box"></div>
      <div id="pr-lista"></div>`;
    const busca = document.getElementById("pr-busca");
    const liberar = document.getElementById("pr-liberar");
    if (busca) busca.addEventListener("input", () => {
      this.busca = busca.value || "";
      this.pintar();
    });
    if (liberar) liberar.addEventListener("click", () => this.liberar());
    const incluir = document.getElementById("pr-incluir");
    if (incluir) incluir.addEventListener("click", () => this.abrirIncluir());
    [["pr-ml-ini", "mlIni"], ["pr-ml-fim", "mlFim"], ["pr-col-ini", "colIni"], ["pr-col-fim", "colFim"]].forEach(([id, chave]) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener("change", () => {
        this[chave] = el.value || "";
        this.pintar();
      });
    });
    const excel = document.getElementById("pr-excel");
    if (excel) excel.addEventListener("click", () => this.exportExcel());
    const limpar = document.getElementById("pr-limpar");
    if (limpar) limpar.addEventListener("click", () => this.limparFiltros());
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  },

  /* Limpa busca e datas (não mexe na aba nem nas marcações). */
  limparFiltros() {
    this.busca = "";
    this.mlIni = ""; this.mlFim = "";
    this.colIni = ""; this.colFim = "";
    const busca = document.getElementById("pr-busca");
    if (busca) busca.value = "";
    [["pr-ml-ini"], ["pr-ml-fim"], ["pr-col-ini"], ["pr-col-fim"]].forEach(([id]) => {
      const el = document.getElementById(id);
      if (el) el.value = "";
    });
    this.pintar();
  },

  carga(texto, pct) {
    const lista = document.getElementById("pr-lista");
    if (!lista) return;
    lista.innerHTML = `<div class="ml-load"><div class="loading-spinner" aria-hidden="true"></div><div class="loading-status-text">${this.esc(texto)}</div><div class="ml-load-track"><div class="loading-progress-bar" style="width:${pct}%"></div></div></div>`;
  },

  async carregar() {
    if (this.carregando) return;
    this.carregando = true;
    this.carga("Carregando os reembolsos…", 35);
    const fc = this.fb();
    if (!fc) {
      this.itens = [];
      this.carregando = false;
      this.pintar();
      return;
    }
    try {
      const snap = await fc.listar();
      const itens = [];
      const usados = [];
      const testes = [];
      snap.forEach((data) => {
        if (this.testeExcluido(data)) {
          testes.push(data.id);
          return;
        }
        if (data.documentNumber) usados.push(String(data.documentNumber));
        itens.push(data);
      });
      if (testes.length) {
        await Promise.all(testes.map((id) => fc.excluir(id).catch(() => {})));
      }
      this.documentosUsados = usados;
      await this.completarProcessos(itens);
      await this.completarUnidades(itens);
      itens.sort((a, b) => {
        const pa = this.pendente(a) ? 0 : 1;
        const pb = this.pendente(b) ? 0 : 1;
        if (pa !== pb) return pa - pb;
        return String(a.saleId || "").localeCompare(String(b.saleId || ""), "pt-BR", { numeric: true })
          || String(b.liberatedAt || "").localeCompare(String(a.liberatedAt || ""));
      });
      this.itens = itens;
    } catch (e) {
      this.itens = [];
      const lista = document.getElementById("pr-lista");
      if (lista) lista.innerHTML = `<p class="cj-nota">Não consegui ler os reembolsos: ${this.esc((e && e.message) || e)}</p>`;
      this.carregando = false;
      return;
    }
    this.carregando = false;
    this.pintar();
    await this.completarSituacao(this.itens);
    this.pintar();
  },

  async completarProcessos(itens) {
    itens.forEach((item) => { if (!String(item.customerId || "")) item.processoConsulta = String(item.processo || "").trim(); });
    const ids = [];
    itens.forEach((item) => {
      const cid = String(item.customerId || "");
      if (cid && ids.indexOf(cid) < 0) ids.push(cid);
    });
    await Promise.all(ids.map(async (cid) => {
      let texto = "";
      if (typeof window.carregarProcessoJudicial === "function") {
        try { texto = await window.carregarProcessoJudicial(cid); } catch (e) { texto = ""; }
      }
      if (!texto && typeof window.processoJudicialDoCliente === "function") texto = window.processoJudicialDoCliente(cid);
      itens.forEach((item) => {
        if (String(item.customerId || "") !== cid) return;
        const gravado = typeof window.processoJudicialTexto === "function"
          ? window.processoJudicialTexto(item.processo)
          : String(item.processo || "").trim();
        item.processoConsulta = texto || gravado || "";
      });
    }));
  },

  textoUnidade(v) {
    if (Array.isArray(v)) {
      const u = v[0] || {};
      return u.name || u.unitName || u.description || "";
    }
    if (v && typeof v === "object") return v.name || v.unitName || "";
    return v;
  },

  extrairUnidade(sale, cc) {
    if (!sale) return null;
    const CJ = window.CustasJudiciaisApp;
    const limpar = (v) => CJ && typeof CJ.limparUnidade === "function" ? CJ.limparUnidade(v, cc) : String(v || "").trim();
    const lista = sale.salesContractUnits || (Array.isArray(sale.units) ? sale.units : []);
    const su = (lista || []).find((u) => u && (u.main === true || u.main === "S")) || (lista || [])[0] || {};
    let nome = limpar(su.name || su.unitName || sale.unitName || this.textoUnidade(sale.units));
    if (!nome && sale.unitId) {
      const partes = String(sale.unitId).split("-");
      if (partes.length >= 3) nome = limpar(partes.slice(2).join("-"));
    }
    if (!nome) return null;
    return { name: nome, id: "" };
  },

  async nomeCliente(item) {
    const atual = String(item.customerName || "").trim();
    if (atual && !/^carregando\b/i.test(atual)) return atual;
    let cid = String(item.customerId || "").replace(/\D/g, "");
    const sid = String(item.saleId || "").replace(/\D/g, "");
    if (sid) {
      try {
        const bill = await this.get("/accounts-receivable/receivable-bills/" + encodeURIComponent(sid));
        if (!cid && bill) cid = String(bill.customerId || bill.clientId || "").replace(/\D/g, "");
        const direto = bill && (bill.customerName || bill.clientName || (bill.customer && bill.customer.name));
        if (direto) return String(direto).trim();
      } catch (e) {}
    }
    if (!cid) return "";
    try {
      const cust = window.SiengeAPI && typeof SiengeAPI.getCustomer === "function"
        ? await SiengeAPI.getCustomer(cid)
        : await this.get("/customers/" + encodeURIComponent(cid));
      return String((cust && (cust.name || cust.clientName)) || "").trim();
    } catch (e) {
      return "";
    }
  },

  async unidadeRemota(item) {
    const sid = String(item.saleId || "").replace(/\D/g, "");
    const cc = String(item.costCenterId || "").replace(/\D/g, "");
    let cid = String(item.customerId || "").replace(/\D/g, "");
    let bill = null;
    if (sid) {
      try { bill = await this.get("/accounts-receivable/receivable-bills/" + encodeURIComponent(sid)); } catch (e) { bill = null; }
    }
    if (!cid && bill) cid = String(bill.customerId || bill.clientId || "").replace(/\D/g, "");
    if (bill) {
      if (!item.customerName) item.customerName = bill.customerName || bill.clientName || "";
      if (!item.companyName && bill.companyName) item.companyName = bill.companyName;
      if (!item.costCenterId) {
        const centro = bill.enterpriseId || (Array.isArray(bill.costCentersId) ? bill.costCentersId[0] : "");
        if (centro) item.costCenterId = String(centro).replace(/\D/g, "");
      }
    }
    const contratos = [];
    if (cid && window.SiengeAPI && typeof SiengeAPI.getSales === "function") {
      try {
        const sales = await SiengeAPI.getSales(cid);
        (sales || []).forEach((s) => contratos.push(s));
      } catch (e) {}
    }
    if (!contratos.length && cid) {
      try {
        const res = await this.get("/sales-contracts?customerId=" + encodeURIComponent(cid) + "&limit=200");
        ((res && res.results) || []).forEach((c) => contratos.push(c));
      } catch (e) {}
    }
    const tituloDe = (c) => String(c.receivableBillId || c.billReceivableId || "").replace(/\D/g, "");
    const centroDe = (c) => String(c.enterpriseId || c.costCenterId || "").replace(/\D/g, "");
    const centro = cc || String(item.costCenterId || "").replace(/\D/g, "");
    let sale = contratos.find((c) => sid && tituloDe(c) === sid) || null;
    if (!sale) {
      const doCentro = contratos.filter((c) => centro && centroDe(c) === centro);
      if (doCentro.length === 1) sale = doCentro[0];
    }
    if (!sale && contratos.length === 1) sale = contratos[0];
    if (sale && !item.customerName) item.customerName = sale.customerName || "";
    // 03/12/2026: título sem centro de custo no Sienge (custas gravadas com centro "0"): usa o do contrato de venda.
    if (sale && !String(item.costCenterId || "").replace(/\D/g, "").replace(/^0+$/, "")) {
      const doContrato = centroDe(sale);
      if (doContrato && !/^0+$/.test(doContrato)) item.costCenterId = doContrato;
    }
    const achada = this.extrairUnidade(sale, centro);
    if (achada && (achada.name || achada.id)) return achada;
    const CJ = window.CustasJudiciaisApp;
    const limpar = (v) => CJ && typeof CJ.limparUnidade === "function" ? CJ.limparUnidade(v, centro) : String(v || "").trim();
    const daConta = limpar(this.textoUnidade(bill && (bill.units || bill.unityName || bill.unitName)));
    if (daConta) return { name: daConta, id: "" };
    return null;
  },

  async completarUnidades(itens) {
    const CJ = window.CustasJudiciaisApp;
    const fc = this.fb();
    await Promise.all(itens.map((item) => this.completarUnidade(item, CJ, fc).catch((e) => {
      console.warn("[Pagar reembolso] item " + item.id + " sem unidade/cliente completos:", e && e.message);
    })));
  },

  /** 02/12/2026: custas gravadas sem empresa ou com centro de custo "0" travavam a seleção; completa pelo título no Sienge. */
  async completarEmpresaCentro(item, fc) {
    const vazio = (v) => !String(v == null ? "" : v).replace(/\D/g, "").replace(/^0+$/, "");
    if (!vazio(item.companyId) && !vazio(item.costCenterId)) return;
    const sid = String(item.saleId || "").replace(/\D/g, "");
    if (!sid) return;
    let bill = null;
    try { bill = await this.get("/accounts-receivable/receivable-bills/" + encodeURIComponent(sid)); } catch (e) { bill = null; }
    if (!bill) return;
    const patch = {};
    if (vazio(item.companyId)) {
      const emp = String(bill.companyId || (bill.company && bill.company.id) || "").replace(/\D/g, "");
      if (emp) patch.companyId = emp;
    }
    if (vazio(item.costCenterId)) {
      const centro = String(bill.enterpriseId || (Array.isArray(bill.costCentersId) ? bill.costCentersId[0] : "") || bill.costCenterId || "").replace(/\D/g, "");
      if (centro && !/^0+$/.test(centro)) patch.costCenterId = centro;
    }
    if (!item.customerId && (bill.customerId || bill.clientId)) patch.customerId = String(bill.customerId || bill.clientId);
    if (!Object.keys(patch).length) return;
    Object.assign(item, patch);
    if (fc && item.id) {
      try { await fc.gravar(item.id, patch, { merge: true }); } catch (e) {}
    }
  },

  async completarUnidade(item, CJ, fc) {
    await this.completarEmpresaCentro(item, fc);
    {
      if (/^0+$/.test(String(item.costCenterId || "").trim())) item.costCenterId = "";
      const cc = item.costCenterId;
      const gravada = CJ && typeof CJ.limparUnidade === "function" ? CJ.limparUnidade(item.unitName, cc) : String(item.unitName || "").replace(/^carregando\b/i, "").trim();
      let nome = gravada;
      const semCentro = !String(item.costCenterId || "").replace(/\D/g, "");
      if (!nome && CJ && typeof CJ.unidadeConhecida === "function") nome = CJ.unidadeConhecida(item.customerId, item.saleId, cc);
      if (!nome || semCentro) {
        const remota = await this.unidadeRemota(item);
        if (!nome && remota && remota.name) nome = remota.name;
      }
      // Centro achado pelo contrato: grava, para o reembolso poder ser liberado.
      if (semCentro && item.costCenterId && fc && item.id) {
        try { await fc.gravar(item.id, { costCenterId: item.costCenterId }, { merge: true }); } catch (e) {}
      }
      const cliente = await this.nomeCliente(item);
      if (cliente) item.customerName = cliente;
      if (nome) {
        const catalogo = await this.unidade(String(cc || item.costCenterId || "").replace(/\D/g, ""), nome);
        if (catalogo && catalogo.name) nome = catalogo.name;
        item.unitName = nome;
      }
      if (!fc || !item.id) return;
      const patch = {};
      if (nome && nome !== String(item.unitName || "")) patch.unitName = nome;
      if (nome) patch.unitName = nome;
      if (cliente) patch.customerName = cliente;
      if (!Object.keys(patch).length) return;
      try {
        await fc.gravar(item.id, patch, { merge: true });
      } catch (e) {}
    }
  },

  pintar() {
    const lista = document.getElementById("pr-lista");
    if (!lista) return;
    const abasBox = document.getElementById("pr-abas-box");
    if (abasBox) {
      abasBox.innerHTML = this.abasHtml();
      abasBox.querySelectorAll("[data-pr-aba]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.aba = btn.getAttribute("data-pr-aba");
          this.pintar();
        });
      });
    }
    const botaoLiberar = document.getElementById("pr-liberar");
    if (botaoLiberar) botaoLiberar.style.display = this.aba === "liberar" ? "" : "none";
    const avisos = (this.retornos || []).map((r) => `<p class="pr-retorno${r.ok ? "" : " is-erro"}">${this.esc(r.texto)}</p>`).join("");
    const visiveis = this.visiveis();
    const prontos = visiveis.filter((item) => this.pronto(item));
    const todosOn = prontos.length > 0 && prontos.every((item) => this.marcados[item.id]);
    if (!visiveis.length) {
      const vazios = { liberar: "Nenhuma custa aguardando liberação.", programados: "Nenhum reembolso programado.", pagos: "Nenhum reembolso pago." };
      const vazio = !this.itens.length ? "Não há reembolso." : (this.filtrados().length ? vazios[this.aba] : "Nenhum reembolso encontrado com os filtros aplicados.");
      lista.innerHTML = avisos + `<div class="cc-scroll cj-scroll"><table class="cc-table cj-cc"><tbody><tr><td class="cj-vazio">${vazio}</td></tr></tbody></table></div>`;
      return;
    }
    const edita = this.podeEditar();
    const linhas = visiveis.map((item) => {
      const liberado = !this.pendente(item);
      const ok = this.pronto(item);
      const CJ = window.CustasJudiciaisApp;
      const nomeUnidade = CJ && typeof CJ.limparUnidade === "function" ? CJ.limparUnidade(item.unitName, item.costCenterId) : String(item.unitName || "").trim();
      const proc = item.processoConsulta || "Sem número no cadastro";
      const empresaId = String(item.companyId || "").replace(/\D/g, "") || "—";
      const nAnexos = ((item.guias || []).length + (item.comprovantes || []).length + (item.anexos || []).length);
      const pagar = item.billId ? this.esc(item.billId) : "—";
      const sit = this.situacao(item);
      const reembolso = liberado ? (this.dataBr(this.dataReembolso(item)) || "—") : "—";
      const marca = edita
        ? `<input type="checkbox" data-pr="${this.esc(item.id)}" ${this.marcados[item.id] ? "checked" : ""} ${ok ? "" : "disabled"}>`
        : "";
      return `<tr class="pr-linha${liberado ? " pr-liberado" : ""}" data-pr-detalhe="${this.esc(item.id)}">
        <td class="pr-marca is-center">${marca || "—"}</td>
        <td>${this.esc(empresaId)}</td>
        <td>${item.saleId ? this.esc(item.saleId) : `<span class="pr-tag-proc" title="Custa de processo, sem título do cliente">Processo</span>`}</td>
        <td class="cc-nome" title="${this.esc(item.customerName || "")}">${this.esc(item.customerName || "—")}</td>
        <td>${this.esc(item.costCenterId || "—")}</td>
        <td title="${this.esc(nomeUnidade || "")}">${this.esc(nomeUnidade || "—")}</td>
        <td class="pr-pagar"><span class="pr-bill">${pagar}</span></td>
        <td>${this.esc(reembolso)}</td>
        <td><span class="pr-status ${sit.classe}">${this.esc(sit.rotulo)}</span></td>
        <td class="cc-nome" title="${this.esc(proc)}">${this.esc(proc)}</td>
        <td class="is-right">${item.valor != null && item.valor !== "" ? this.money(item.valor) : "—"}</td>
        <td class="is-center">
          <button type="button" class="tvig-ico" title="Anexos" data-pr-anexos="${this.esc(item.id)}">
            <i data-lucide="paperclip" style="width:15px;height:15px;"></i>${nAnexos ? `<span class="cj-anexo-n">${nAnexos}</span>` : ""}
          </button>
        </td>
      </tr>`;
    }).join("");
    const marcaTodos = edita
      ? `<label class="pr-th-flag" title="Marcar todos os reembolsos prontos"><input type="checkbox" id="pr-flag-todos" ${todosOn ? "checked" : ""} aria-label="Marcar todos"></label>`
      : "";
    lista.innerHTML = avisos + `<div class="cc-scroll cj-scroll"><table class="cc-table cj-cc pr-cc">
      <colgroup>
        <col class="pr-c-marca"><col class="pr-c-id"><col class="pr-c-tit"><col><col class="pr-c-cc"><col><col class="pr-c-pagar"><col class="cj-c-data"><col class="pr-c-status"><col><col class="cj-c-valor"><col class="cj-c-ico">
      </colgroup>
      <thead><tr>
        <th class="is-center" title="Marcar para liberar">${marcaTodos}</th>
        <th title="ID da empresa"><span class="pr-id-head">ID <i data-lucide="info"></i></span></th>
        <th>Título</th><th>Cliente</th><th>CC</th><th>Unidade</th>
        <th>Título a pagar</th><th>Reembolso</th><th>Status</th><th>Processo</th><th class="is-right">Valor</th><th class="is-center" title="Anexos">Anexos</th>
      </tr></thead>
      <tbody>${linhas}</tbody>
    </table></div>`;
    lista.querySelectorAll("[data-pr]").forEach((el) => {
      el.addEventListener("change", () => {
        this.marcados[el.getAttribute("data-pr")] = el.checked;
        this.pintar();
      });
    });
    const flag = document.getElementById("pr-flag-todos");
    if (flag) flag.addEventListener("change", () => {
      prontos.forEach((item) => { this.marcados[item.id] = flag.checked; });
      this.pintar();
    });
    lista.querySelectorAll("[data-pr-anexos]").forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const item = this.itens.find((x) => x.id === btn.getAttribute("data-pr-anexos"));
        if (!item || !window.CustasJudiciaisApp) return;
        CustasJudiciaisApp.abrirPainelAnexos(item.guias, item.comprovantes, item.anexos);
      });
    });
    lista.querySelectorAll("[data-pr-detalhe]").forEach((tr) => {
      tr.addEventListener("click", (ev) => {
        if (ev.target.closest("button, input, label, a")) return;
        this.abrirDetalhe(tr.getAttribute("data-pr-detalhe"));
      });
    });
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  },

  abrirDetalhe(id) {
    const item = this.itens.find((x) => x.id === id);
    if (!item) return;
    const antigo = document.getElementById("pr-detalhe");
    if (antigo) antigo.remove();
    const pago = item.reemPago ? (this.dataBr(item.pagoEm) || "Pago, sem a data no Sienge") : "Ainda não pago";
    const liberacao = this.quando(item.liberatedAt) || "Ainda não liberado";
    const pedido = [item.createdBy || "—", this.quando(item.createdAt)].filter(Boolean).join(" · ");
    const linha = (rotulo, valor) => `<div class="pr-det-linha"><span>${rotulo}</span><strong>${this.esc(valor || "—")}</strong></div>`;
    const pop = document.createElement("div");
    pop.id = "pr-detalhe";
    pop.className = "cj-pop";
    pop.innerHTML = `<div class="cj-pop-box pr-det-box">
      <div class="cj-pop-head"><h3>${item.saleId ? "Reembolso do título " + this.esc(item.saleId) : "Reembolso do processo " + this.esc(item.processo || "—")}</h3><button type="button" class="btn btn-fechar" id="pr-det-fechar">Fechar</button></div>
      ${linha("Do que se trata", item.descricao || "—")}
      ${linha("Custas pagas pela Colenci", this.dataBr(item.data) || "—")}
      ${linha("Reembolso pago pela Moura Leite", pago)}
      ${linha("Liberação pela Moura Leite", liberacao)}
      ${linha("Quem entrou com o pedido", pedido)}
      ${linha("Quem liberou", item.liberatedBy || "—")}
      ${this.pendente(item) && this.podeIncluir() ? `<div class="cj-pop-acoes"><button type="button" class="btn btn-cancel" id="pr-det-excluir">Excluir custa</button><button type="button" class="btn btn-primary" id="pr-det-editar">Editar custa</button></div>` : ""}
    </div>`;
    document.body.appendChild(pop);
    const fechar = document.getElementById("pr-det-fechar");
    if (fechar) fechar.addEventListener("click", () => pop.remove());
    const ctxDo = () => ({
      cid: item.customerId || "", sid: item.saleId || "", processoContraId: item.processoContraId || "",
      companyId: item.companyId || "", companyName: item.companyName || "", costCenterId: item.costCenterId || "",
      unitName: item.unitName || "", customerName: item.customerName || "", processo: item.processo || item.processoConsulta || "",
      aoSalvar: () => this.recarregar()
    });
    const ed = document.getElementById("pr-det-editar");
    if (ed) ed.addEventListener("click", () => { pop.remove(); if (window.CustasJudiciaisApp) CustasJudiciaisApp.incluirCom(ctxDo(), item); });
    const ex = document.getElementById("pr-det-excluir");
    if (ex) ex.addEventListener("click", () => {
      pop.remove();
      const CJ = window.CustasJudiciaisApp;
      if (!CJ) return;
      CJ.ctxExt = ctxDo();
      CJ.itens = [item];
      CJ.excluir(item.id);
    });
    pop.addEventListener("click", (ev) => { if (ev.target === pop) pop.remove(); });
  },

  quando(iso) {
    const dt = new Date(iso || "");
    if (!iso || isNaN(dt.getTime())) return "";
    try {
      return new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo",
        day: "2-digit", month: "2-digit", year: "numeric",
        hour: "2-digit", minute: "2-digit"
      }).format(dt);
    } catch (e) {
      return this.dataBr(iso);
    }
  },

  marcarTodos() {
    const lista = this.visiveis();
    const algum = lista.some((item) => this.pronto(item) && !this.marcados[item.id]);
    lista.forEach((item) => {
      if (this.pronto(item)) this.marcados[item.id] = algum;
    });
    this.pintar();
  },

  selecionados() {
    return this.itens.filter((item) => this.marcados[item.id] && this.pronto(item));
  },

  grupos(lista) {
    const map = new Map();
    lista.forEach((item) => {
      const k = String(item.saleId || "")
        ? String(item.customerId || "") + "|" + String(item.saleId || "")
        : "proc|" + String(item.processoContraId || item.processo || item.id);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(item);
    });
    return Array.from(map.values());
  },

  rotuloGrupo(g) {
    return g[0].saleId ? "título " + g[0].saleId : "processo " + (g[0].processo || g[0].processoConsulta || "sem número");
  },

  async recarregar() {
    this.carregando = false;
    await this.carregar();
  },

  /* ---------- 11/12/2026: Incluir custas (busca por processo, nome ou CPF/CNPJ) ---------- */
  docMasc(d) {
    const x = String(d || "").replace(/\D/g, "");
    if (x.length === 11) return x.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
    if (x.length === 14) return x.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
    return x;
  },

  async basesIncluir() {
    if (this._bases && Date.now() - this._bases.em < 60000) return this._bases;
    const C = window.DadosCobranca;
    const lerTodos = async (nome) => {
      const out = [];
      if (!C) return out;
      try { const snap = await C.tabela(nome).listar(); snap.forEach((d) => out.push(d)); } catch (e) {}
      return out;
    };
    const [pj, pc] = await Promise.all([lerTodos("processos_judiciais"), lerTodos("processos_contra")]);
    this._bases = { pj, pc, em: Date.now() };
    return this._bases;
  },

  async buscarAlvos(q) {
    const texto = String(q || "").trim();
    const dig = texto.replace(/\D/g, "");
    const fold = this.fold(texto);
    const { pj, pc } = await this.basesIncluir();
    const clientes = new Map();
    const addCli = (id, dados) => {
      const k = String(id || "");
      if (!k) return null;
      const atual = clientes.get(k) || { tipo: "cliente", cid: k, nome: "", doc: "", processo: "", pcs: [] };
      Object.keys(dados || {}).forEach((c) => { if (dados[c] && !atual[c]) atual[c] = dados[c]; });
      clientes.set(k, atual);
      return atual;
    };
    const procNum = (v) => String(v || "").replace(/\D/g, "");
    const pcSemCliente = [];
    const pareceProcesso = dig.length >= 12 && dig.length !== 14;
    if (dig.length >= 6) {
      pj.forEach((r) => { if (procNum(r.numero).indexOf(dig) >= 0) addCli(r.customerId || r.id, { processo: r.numero }); });
      pc.forEach((r) => {
        if (procNum(r.processo).indexOf(dig) < 0) return;
        if (r.customerId) { const c = addCli(r.customerId, { nome: r.parteNome || "", processo: r.processo }); c.pcs.push(r); }
        else pcSemCliente.push(r);
      });
    }
    let docs = [];
    if (window.sb && (dig.length === 11 || dig.length === 14)) {
      const col = dig.length === 14 ? "cnpj" : "cpf";
      const r = await window.sb.from("sienge_customers").select("id, name, cpf, cnpj").eq(col, dig).limit(10);
      docs = (r && r.data) || [];
    } else if (window.sb && !dig && fold.length >= 3) {
      const r = await window.sb.from("sienge_customers").select("id, name, cpf, cnpj").ilike("name", "%" + texto.replace(/[%_]/g, " ") + "%").limit(15);
      docs = (r && r.data) || [];
      pc.forEach((r2) => {
        const blob = this.fold([r2.parteNome, r2.parteRotulo, r2.autorNome, r2.reuNome].join(" "));
        if (blob.indexOf(fold) < 0) return;
        if (r2.customerId) { const c = addCli(r2.customerId, { nome: r2.parteNome || "" }); c.pcs.push(r2); }
        else pcSemCliente.push(r2);
      });
    }
    docs.forEach((d) => addCli(d.id, { nome: d.name, doc: d.cpf || d.cnpj || "" }));
    // Completa nome/CPF e o processo da ficha de cada cliente achado.
    const faltam = [...clientes.values()].filter((c) => !c.doc).map((c) => c.cid);
    if (faltam.length && window.sb) {
      try {
        const r = await window.sb.from("sienge_customers").select("id, name, cpf, cnpj").in("id", faltam.slice(0, 50));
        ((r && r.data) || []).forEach((d) => addCli(d.id, { nome: d.name, doc: d.cpf || d.cnpj || "" }));
      } catch (e) {}
    }
    clientes.forEach((c) => {
      if (!c.processo) { const r = pj.find((x) => String(x.customerId || x.id) === c.cid); if (r && r.numero) c.processo = r.numero; }
      pc.forEach((r) => { if (String(r.customerId || "") === c.cid && c.pcs.indexOf(r) < 0) c.pcs.push(r); });
    });
    const procs = pcSemCliente.filter((r, i, a) => a.indexOf(r) === i).map((r) => ({ tipo: "pc", pc: r, nome: r.parteRotulo || r.parteNome || r.autorNome || "", processo: r.processo || "" }));
    return { lista: [...clientes.values()].concat(procs), pareceProcesso, digitado: pareceProcesso ? texto : "" };
  },

  incPop() {
    let pop = document.getElementById("pr-inc");
    if (pop) pop.remove();
    pop = document.createElement("div");
    pop.id = "pr-inc";
    pop.className = "cj-pop";
    document.body.appendChild(pop);
    pop.addEventListener("click", (ev) => { if (ev.target === pop) pop.remove(); });
    return pop;
  },

  abrirIncluir() {
    if (!this.podeIncluir()) return;
    this._procDigitado = "";
    const pop = this.incPop();
    pop.innerHTML = `<div class="cj-pop-box pr-inc-box" role="dialog" aria-modal="true">
      <div class="cj-pop-head"><h3>Incluir custas</h3><button type="button" class="btn btn-fechar" data-inc-fechar>Fechar</button></div>
      <p class="cj-nota">Procure pelo nº do processo, pelo nome ou pelo CPF/CNPJ do cliente.</p>
      <input type="search" id="pr-inc-q" class="pr-inc-q" placeholder="Processo, nome ou CPF/CNPJ" autocomplete="off">
      <div id="pr-inc-res" class="pr-inc-res"></div>
    </div>`;
    pop.querySelector("[data-inc-fechar]").onclick = () => pop.remove();
    const inp = pop.querySelector("#pr-inc-q");
    let t = null;
    inp.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => this.pintarAlvos(inp.value), 350); });
    inp.focus();
  },

  async pintarAlvos(q) {
    const box = document.getElementById("pr-inc-res");
    if (!box) return;
    const texto = String(q || "").trim();
    if (texto.replace(/\D/g, "").length < 6 && this.fold(texto).length < 3) { box.innerHTML = ""; return; }
    const token = (this._incToken = (this._incToken || 0) + 1);
    box.innerHTML = `<p class="cj-nota">Procurando…</p>`;
    let r;
    try { r = await this.buscarAlvos(texto); } catch (e) { box.innerHTML = `<p class="cj-nota">Não consegui procurar: ${this.esc((e && e.message) || e)}</p>`; return; }
    if (token !== this._incToken) return;
    if (r.pareceProcesso) this._procDigitado = r.digitado;
    this._alvos = r.lista;
    if (!r.lista.length) {
      box.innerHTML = r.pareceProcesso
        ? `<p class="pr-inc-aviso">Este processo não está cadastrado na ficha de nenhum cliente nem em Processos. Procure agora o cliente pelo <b>nome ou CPF/CNPJ</b>: o processo <b>${this.esc(texto)}</b> será gravado na ficha dele.</p>`
        : `<p class="cj-nota">Nada encontrado.</p>`;
      if (r.pareceProcesso) { const inp = document.getElementById("pr-inc-q"); if (inp) { inp.value = ""; inp.focus(); } }
      return;
    }
    box.innerHTML = (this._procDigitado && !r.pareceProcesso ? `<p class="pr-inc-aviso">Processo a vincular: <b>${this.esc(this._procDigitado)}</b></p>` : "") +
      r.lista.map((a, i) => `<button type="button" class="pr-inc-alvo" data-alvo="${i}">
        <span class="pr-inc-tipo ${a.tipo === "pc" ? "is-pc" : ""}">${a.tipo === "pc" ? "Processo contra" : "Cliente"}</span>
        <b>${this.esc(a.nome || (a.tipo === "cliente" ? "Cliente " + a.cid : "—"))}</b>
        <small>${a.doc ? this.esc(this.docMasc(a.doc)) + " · " : ""}${a.processo ? "Processo " + this.esc(a.processo) : "Sem processo cadastrado"}</small>
      </button>`).join("");
    box.querySelectorAll("[data-alvo]").forEach((b) => b.addEventListener("click", () => this.escolherAlvo(this._alvos[Number(b.getAttribute("data-alvo"))])));
  },

  async escolherAlvo(a) {
    if (!a) return;
    const pop = this.incPop();
    const processoIni = this._procDigitado || a.processo || "";
    const cabeca = `<div class="cj-pop-head"><h3>Incluir custas · ${this.esc(a.nome || "")}</h3><button type="button" class="btn btn-fechar" data-inc-fechar>Fechar</button></div>`;
    if (a.tipo === "pc") {
      const pc = a.pc;
      const emp = String(pc.companyId || "").replace(/\D/g, "");
      const centros = (window._mapaPlantaCentros || []).filter((c) => !emp || !c.companyId || String(c.companyId) === emp);
      pop.innerHTML = `<div class="cj-pop-box pr-inc-box" role="dialog" aria-modal="true">${cabeca}
        <div class="pr-det-linha"><span>Empresa</span><strong>${this.esc((pc.companyName || "") + (emp ? " (" + emp + ")" : "") || "—")}</strong></div>
        <label class="pr-inc-lbl">Nº do processo<input type="text" id="pr-inc-proc" value="${this.esc(processoIni)}"></label>
        <label class="pr-inc-lbl">Centro de custo do reembolso
          <select id="pr-inc-cc"><option value="">Escolha…</option>${centros.map((c) => `<option value="${this.esc(c.id)}">${this.esc(c.id + " - " + (c.name || c.nome || ""))}</option>`).join("")}</select>
          <input type="text" id="pr-inc-cc-outro" placeholder="ou digite o nº do centro de custo">
        </label>
        <div class="cj-pop-acoes"><button type="button" class="btn btn-primary" id="pr-inc-seguir">Continuar para a custa</button></div>
      </div>`;
      pop.querySelector("[data-inc-fechar]").onclick = () => pop.remove();
      pop.querySelector("#pr-inc-seguir").onclick = async () => {
        const proc = String(pop.querySelector("#pr-inc-proc").value || "").trim();
        const cc = String(pop.querySelector("#pr-inc-cc-outro").value || pop.querySelector("#pr-inc-cc").value || "").replace(/\D/g, "");
        if (!proc) { alert("Informe o nº do processo."); return; }
        if (!emp) { alert("O processo não tem empresa cadastrada. Ajuste em Processos."); return; }
        if (!cc) { alert("Escolha o centro de custo."); return; }
        if (!String(pc.processo || "").trim()) await this.gravarProcessoContra(pc, proc);
        pop.remove();
        this.abrirCusta({ cid: "", sid: "", processoContraId: pc.id, companyId: emp, companyName: pc.companyName || "", costCenterId: cc, unitName: "", customerName: a.nome || "", processo: proc });
      };
      return;
    }
    pop.innerHTML = `<div class="cj-pop-box pr-inc-box" role="dialog" aria-modal="true">${cabeca}
      <p class="cj-nota">${this.esc(this.docMasc(a.doc) || "")}${a.processo ? " · processo na ficha: " + this.esc(a.processo) : " · sem processo na ficha"}</p>
      <label class="pr-inc-lbl">Nº do processo<input type="text" id="pr-inc-proc" value="${this.esc(processoIni)}" placeholder="Nº do processo judicial"></label>
      <div class="pr-inc-lbl">Título do cliente<div id="pr-inc-tits" class="pr-inc-tits"><p class="cj-nota">Carregando os títulos…</p></div></div>
      <div class="cj-pop-acoes"><button type="button" class="btn btn-primary" id="pr-inc-seguir" disabled>Continuar para a custa</button></div>
    </div>`;
    pop.querySelector("[data-inc-fechar]").onclick = () => pop.remove();
    let titulos = [];
    try { titulos = await this.titulosCliente(a.cid); } catch (e) { titulos = []; }
    const box = pop.querySelector("#pr-inc-tits");
    if (!box) return;
    const seguir = pop.querySelector("#pr-inc-seguir");
    if (!titulos.length) { box.innerHTML = `<p class="cj-nota">Não encontrei títulos deste cliente no Sienge.</p>`; return; }
    box.innerHTML = titulos.map((t, i) => `<label class="pr-inc-tit"><input type="radio" name="pr-inc-tit" value="${i}" ${titulos.length === 1 ? "checked" : ""}>
      <b>Título ${this.esc(t.sid)}</b><span>${this.esc(t.unidade || "")}${t.subJudice ? " · sub judice" : ""}${t.doc ? " · " + this.esc(t.doc) : ""}</span></label>`).join("");
    const atualizar = () => { seguir.disabled = !pop.querySelector("input[name=pr-inc-tit]:checked"); };
    box.querySelectorAll("input").forEach((r) => r.addEventListener("change", atualizar));
    atualizar();
    seguir.onclick = async () => {
      const sel = pop.querySelector("input[name=pr-inc-tit]:checked");
      if (!sel) return;
      const t = titulos[Number(sel.value)];
      const proc = String(pop.querySelector("#pr-inc-proc").value || "").trim();
      const avisos = [];
      const texto = typeof window.processoJudicialTexto === "function" ? window.processoJudicialTexto(proc) : proc;
      if (texto && texto !== String(a.processo || "").trim()) {
        if (!a.processo || confirm("A ficha deste cliente tem o processo " + a.processo + ". Trocar pelo " + texto + "?")) {
          try { if (typeof window.gravarProcessoJudicial === "function") { await window.gravarProcessoJudicial(a.cid, texto); avisos.push("Processo gravado na ficha do cliente."); } } catch (e) { avisos.push("Não gravei o processo na ficha: " + ((e && e.message) || e)); }
        }
      }
      if (texto) {
        for (const r of (a.pcs || [])) {
          if (!String(r.processo || "").trim()) { await this.gravarProcessoContra(r, texto); avisos.push("Processo gravado em Processos."); }
        }
      }
      pop.remove();
      if (avisos.length && typeof window.showToast === "function") window.showToast(avisos.join(" "), "success");
      this.abrirCusta({ cid: a.cid, sid: t.sid, processoContraId: "", companyId: t.companyId || "", companyName: "", costCenterId: t.costCenterId || "", unitName: t.unidade || "", customerName: a.nome || "", processo: texto || a.processo || "" });
    };
  },

  async gravarProcessoContra(pc, numero) {
    if (!pc || !pc.id || !window.DadosCobranca) return;
    try {
      await window.DadosCobranca.tabela("processos_contra").gravar(pc.id, { processo: numero }, { merge: true });
      pc.processo = numero;
    } catch (e) { console.warn("[Incluir custas] processo contra:", e); }
  },

  async titulosCliente(cid) {
    const api = window.SiengeApiService;
    if (!api || typeof api.getReceivableBills !== "function") return [];
    const r = await api.getReceivableBills(cid);
    const rbs = (r && r.results) || [];
    return rbs.map((rb) => ({
      sid: String(rb.receivableBillId || rb.id || ""),
      unidade: rb.unityName || rb.unitName || "",
      doc: String(rb.documentId || "").trim(),
      subJudice: !!rb.subjudice,
      companyId: String(rb.companyId || "").replace(/\D/g, ""),
      costCenterId: String(rb.enterpriseId || rb.costCenterId || "").replace(/\D/g, "")
    })).filter((t) => t.sid)
      .sort((x, y) => (y.subJudice - x.subJudice) || ((x.doc === "CT" ? 0 : 1) - (y.doc === "CT" ? 0 : 1)));
  },

  abrirCusta(ctx) {
    const CJ = window.CustasJudiciaisApp;
    if (!CJ || typeof CJ.incluirCom !== "function") { alert("O formulário de custas não carregou."); return; }
    ctx.aoSalvar = async () => {
      if (typeof window.showToast === "function") window.showToast("Custa incluída. Ela aparece em \"A liberar\".", "success");
      this.aba = "liberar";
      await this.recarregar();
    };
    CJ.incluirCom(ctx);
  },

  async liberar() {
    if (!this.podeEditar()) return;
    if (this.liberando) return;
    const lista = this.selecionados();
    if (!lista.length) {
      alert("Marque ao menos um reembolso com valor, empresa e centro de custo.");
      return;
    }
    const grupos = this.grupos(lista);
    const linhas = grupos.map((g) => {
      const total = g.reduce((s, item) => s + (Number(item.valor) || 0), 0);
      const proc = g[0].processoConsulta || "sem número no cadastro";
      if (!g[0].saleId) return "Processo " + (g[0].processo || proc) + (g[0].customerName ? " (" + g[0].customerName + ")" : "") + " · " + this.money(total);
      return "Título " + g[0].saleId + " · " + this.money(total) + " · processo " + proc;
    });
    const texto = "Liberar " + grupos.length + " título(s) a pagar no Sienge?\n\n" + linhas.join("\n") + "\n\nCredor 2244 · documento REEM · vencimento em 10 dias · depósito Itaú.";
    const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm(texto) : confirm(texto);
    if (!ok) return;
    this.liberando = true;
    const feitos = [];
    const falhas = [];
    for (let i = 0; i < grupos.length; i++) {
      this.carga("Gerando o título a pagar no Sienge…", Math.round(((i + 0.2) / grupos.length) * 100));
      try {
        const gerado = await this.gerarGrupo(grupos[i]);
        const extra = gerado.avisos && gerado.avisos.length ? " " + gerado.avisos.join(" ") : "";
        feitos.push("Título a pagar " + gerado.billId + " gerado para o " + this.rotuloGrupo(grupos[i]) + "." + extra);
        grupos[i].forEach((item) => { delete this.marcados[item.id]; });
      } catch (e) {
        falhas.push("Não gerei o título a pagar do " + this.rotuloGrupo(grupos[i]) + ": " + ((e && e.message) || e));
      }
    }
    this.liberando = false;
    this.retornos = feitos.map((texto) => ({ ok: true, texto: texto })).concat(falhas.map((texto) => ({ ok: false, texto: texto })));
    await this.carregar();
    alert(this.retornos.map((r) => r.texto).join("\n") || "Nenhum título foi gerado.");
  },

  siengeAuth() {
    const c = window.SIENGE_CONFIG;
    if (!c || !c.user) return "";
    return "Basic " + btoa(c.user + ":" + c.pass);
  },

  siengeUrl(path) {
    const base = (window.SIENGE_CONFIG && window.SIENGE_CONFIG.baseUrl) || "/api/sienge-proxy";
    return String(base).replace(/\/$/, "") + path;
  },

  async siengeJson(path, options) {
    const res = await fetch(this.siengeUrl(path), Object.assign({
      headers: { Authorization: this.siengeAuth(), Accept: "application/json" }
    }, options || {}));
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch (e) { body = text; }
    if (!res.ok) {
      const msg = body && (body.clientMessage || body.developerMessage || body.message);
      throw new Error(msg || (typeof body === "string" && body.slice(0, 400)) || ("Sienge " + res.status));
    }
    return { res: res, body: body };
  },

  async get(path) {
    if (typeof window.siengeFetchWithRetry === "function") return window.siengeFetchWithRetry(path, 2);
    const r = await this.siengeJson(path);
    return r.body;
  },

  auditar(status, summary, details) {
    if (!window.AuditService || typeof AuditService.logEvent !== "function") return;
    const u = (window.AppState && AppState.currentUser) || {};
    try {
      AuditService.logEvent({
        module: "Custas judiciais",
        action: details && details.action ? details.action : "Gerar título",
        status: status,
        summary: summary,
        user: u.name || u.nome || "",
        userEmail: u.email || "",
        customerLabel: details && details.cliente || "",
        titleId: details && details.billId ? String(details.billId) : "",
        enterpriseId: details && details.companyId ? String(details.companyId) : "",
        endpoint: details && details.endpoint || "/bills",
        method: details && details.method || "POST",
        details: details || {}
      });
    } catch (e) {}
  },

  async departamentoTesouraria() {
    if (this._dep) return this._dep;
    let list = [];
    if (window.SiengeAPI && typeof SiengeAPI.getDepartments === "function") list = await SiengeAPI.getDepartments();
    else {
      const res = await this.get("/departments?limit=200&offset=0");
      list = (res && res.results) || [];
    }
    const fold = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const found = (list || []).find((d) => fold(d.name || d.departmentName) === "tesouraria")
      || (list || []).find((d) => fold(d.name || d.departmentName).indexOf("tesouraria") >= 0);
    const n = parseInt(found && (found.id != null ? found.id : found.departmentId), 10);
    if (!n) throw new Error("Não encontrei o departamento Tesouraria no Sienge.");
    this._dep = n;
    return n;
  },

  async garantirCentros() {
    const st = window.AppState;
    if (st && ((st.cachedCostCenters && st.cachedCostCenters.length) || (st.costCenters && st.costCenters.length))) return;
    if (!window.SiengeAPI || typeof SiengeAPI.getCostCenters !== "function") return;
    const list = await SiengeAPI.getCostCenters();
    if (st) st.cachedCostCenters = list || [];
  },

  /* Parcerias da Parametrização de parceiros. Se a tela ainda não foi aberta, lê do banco sem gravar nada. */
  async parcerias() {
    const PP = window.ParametrizacaoParceiroApp;
    if (!PP) return [];
    if (Array.isArray(PP.items) && PP.items.length) return PP.items;
    let lista = [];
    try { lista = JSON.parse(localStorage.getItem(PP.STORAGE_KEY || "crm_parcerias_v1") || "[]") || []; } catch (e) { lista = []; }
    if (window.DadosNucleo) {
      try {
        // config/partner_parametrizations: montado da tabela parcerias ({ list: texto JSON }).
        const snap = await window.DadosNucleo.lerConfig("partner_parametrizations");
        if (snap.exists()) {
          const raw = snap.data().list;
          const nuvem = typeof raw === "string" ? JSON.parse(raw) : raw;
          if (Array.isArray(nuvem) && nuvem.length) lista = nuvem;
        }
      } catch (e) {
        console.warn("[PagarReembolso] parcerias do banco indisponíveis, usando cache local.", e);
      }
    }
    return (Array.isArray(lista) ? lista : []).map((p) => (typeof PP.normalizeItem === "function" ? PP.normalizeItem(JSON.parse(JSON.stringify(p))) : p));
  },

  /* Rateio da Parametrização de parceiros (aba Obras e centros + Rateio DFC), como na prestação de contas:
     só os centros da obra marcados em "Entra na conta"; o % da conta 2.03.02.11 vai para o centro do parceiro
     e o restante para o centro da obra. Centro de outra empresa fica de fora (o Sienge recusa).
     Sem parceria cadastrada para a obra, a conta fora da parceria ou sociedade: 100% no centro do título. */
  async rateio(ccId, companyId) {
    const digits = String(ccId || "").replace(/\D/g, "");
    const base = parseInt(digits, 10);
    const sozinho = [{ costCenterId: base, percentage: 100 }];
    const PP = window.ParametrizacaoParceiroApp;
    if (!PP || !digits) return sozinho;
    const so = (id) => String(id == null ? "" : id).replace(/\D/g, "");
    const obraCod = typeof PP.obraFromCc === "function" ? PP.obraFromCc(digits) : digits.slice(0, -2);
    const lista = await this.parcerias();
    let part = null;
    let obra = null;
    lista.some((p) => (p.obras || []).some((o) => {
      const tem = (o.costCenters || []).some((c) => so(c.id) === digits);
      if (tem || String(o.code) === obraCod) { part = p; obra = o; }
      return tem;
    }));
    if (!part || !obra || (typeof PP.isSociedade === "function" && PP.isSociedade(part))) return sozinho;
    if (typeof PP.accountEntersPartnership === "function" && !PP.accountEntersPartnership(part, obra, this.CONTA)) return sozinho;
    let pct = typeof PP.partnerPctForObra === "function" ? Number(PP.partnerPctForObra(part, obra, this.CONTA)) : NaN;
    if (!Number.isFinite(pct)) pct = Number(obra.defaultPartnerShare) || 0;
    if (!(pct > 0)) return sozinho;
    pct = Math.min(100, pct);
    const catalogo = typeof PP.catalogoCentros === "function" ? PP.catalogoCentros() : new Map();
    const empresa = String(companyId || "");
    const centros = (obra.costCenters || []).filter((c) => {
      const id = so(c.id);
      if (!id || c.inAccount === false) return false;
      if (id === digits) return true;
      const cat = catalogo.get(id);
      const dono = cat && typeof PP.empresaDoCentro === "function" ? PP.empresaDoCentro(cat) : "";
      return !empresa || !dono || dono === empresa;
    });
    if (!centros.some((c) => so(c.id) === digits)) return sozinho;
    const papel = (c) => (typeof PP.papelDoCentro === "function" ? PP.papelDoCentro(c) : "obra");
    const parceiros = centros.filter((c) => papel(c) === "terrenista");
    const daObra = centros.filter((c) => papel(c) !== "terrenista");
    if (!parceiros.length) return sozinho;
    const map = {};
    parceiros.forEach((c) => { map[so(c.id)] = pct / parceiros.length; });
    if (pct < 100) {
      if (!daObra.length) return sozinho;
      daObra.forEach((c) => { map[so(c.id)] = (100 - pct) / daObra.length; });
    }
    const ids = Object.keys(map).filter((id) => map[id] > 0);
    if (!ids.length) return sozinho;
    const peso = ids.reduce((s, id) => s + Number(map[id]), 0);
    // Em centésimos de ponto: a soma dá 10000 certinho e a sobra do arredondamento vai para o maior.
    const partes = ids.map((id) => ({ id: id, c: Math.floor((Number(map[id]) / peso) * 10000) }));
    const sobra = 10000 - partes.reduce((s, p) => s + p.c, 0);
    partes.sort((a, b) => b.c - a.c);
    partes[0].c += sobra;
    return partes.filter((p) => p.c > 0).map((p) => ({ costCenterId: parseInt(p.id, 10), percentage: p.c / 100 }));
  },

  foldUnit(s) {
    return String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  },

  async unidade(ccId, nome) {
    const alvo = this.foldUnit(String(nome || "").replace(new RegExp("^" + ccId + "[\\s\\-–]*"), ""));
    if (!ccId || !alvo) return null;
    try {
      const direto = await this.get("/units?limit=20&offset=0&enterpriseId=" + encodeURIComponent(ccId) + "&name=" + encodeURIComponent(String(nome || "").trim()) + "&additionalData=NONE");
      const achou = ((direto && direto.results) || []).find((u) => this.foldUnit(u.name) === alvo || this.foldUnit(u.commercialName) === alvo);
      if (achou) return achou;
    } catch (e) {}
    /* 30/11/2026: um 400 do Sienge aqui (centro de custo sem unidades na API) derrubava a tela inteira com
       "Não consegui ler os reembolsos". Agora só esse item fica com o nome de unidade que já tinha. */
    let offset = 0;
    try {
      for (let g = 0; g < 15; g++) {
        const data = await this.get("/units?limit=200&offset=" + offset + "&enterpriseId=" + encodeURIComponent(ccId) + "&additionalData=NONE");
        const list = (data && data.results) || [];
        const hit = list.find((u) => this.foldUnit(u.name) === alvo || this.foldUnit(u.commercialName) === alvo);
        if (hit) return hit;
        if (list.length < 200) break;
        offset += list.length;
      }
    } catch (e) {
      console.warn("[Pagar reembolso] unidade do centro " + ccId + " não lida:", e && e.message);
    }
    return null;
  },

  numeroDocumento(grupo) {
    const sid = String(grupo[0].saleId || "");
    if (!sid) {
      // Custas de processo (sem título do cliente): "custas proc <final do nº do processo>", até 20 caracteres.
      const usadosP = new Set(this.documentosUsados || []);
      const dig = String(grupo[0].processo || grupo[0].processoContraId || "").replace(/\D/g, "").slice(-7) || "0";
      const caberP = (prefixo, resto) => (prefixo.slice(0, Math.max(0, 20 - String(resto).length)) + resto).slice(-20);
      let docP = caberP("custas proc ", dig);
      let nP = 2;
      while (usadosP.has(docP)) { docP = caberP("custas proc ", dig + " " + nP); nP += 1; }
      return docP;
    }
    const usados = new Set(this.documentosUsados || []);
    // 02/12/2026: o nº do documento no Sienge aceita no máximo 20 caracteres ("custas titulo 12871 2" tem 21 e dava
    // "value too long for type character varying(20)"). O 1º continua "custas titulo <título>"; os seguintes viram
    // "custas tit <título> <n>", sempre cortando o prefixo e nunca o título nem o número.
    const caber = (prefixo, resto) => {
      const r = String(resto);
      return (prefixo.slice(0, Math.max(0, 20 - r.length)) + r).slice(-20);
    };
    let doc = caber("custas titulo ", sid);
    let n = 2;
    while (usados.has(doc)) {
      doc = caber("custas tit ", sid + " " + n);
      n += 1;
    }
    return doc;
  },

  observacao(grupo) {
    const sid = String(grupo[0].saleId || "");
    const proc = grupo[0].processoConsulta || grupo[0].processo || "";
    if (!sid) return "Reembolsos de custas judiciais do processo " + (proc || "sem número") + (grupo[0].customerName ? " (" + grupo[0].customerName + ")" : "") + ".";
    if (proc) return "Reembolsos de custas judiciais do título " + sid + ", referentes ao processo " + proc + ".";
    return "Reembolsos de custas judiciais do título " + sid + ". O cadastro judicial não tem número de processo.";
  },

  async gerarGrupo(grupo) {
    const primeiro = grupo[0];
    const companyId = parseInt(String(primeiro.companyId).replace(/\D/g, ""), 10);
    const ccId = String(primeiro.costCenterId).replace(/\D/g, "");
    const total = Math.round(grupo.reduce((s, item) => s + (Number(item.valor) || 0), 0) * 100) / 100;
    const hoje = this.hoje();
    const due = this.maisDias(hoje, 10);
    const doc = this.numeroDocumento(grupo);
    const notes = this.observacao(grupo);
    const dep = await this.departamentoTesouraria();
    await this.garantirCentros();
    const rateio = await this.rateio(ccId, companyId);
    await this.completarUnidades([primeiro]);
    const CJ = window.CustasJudiciaisApp;
    const nomeUnidade = (CJ && typeof CJ.limparUnidade === "function" ? CJ.limparUnidade(primeiro.unitName, ccId) : String(primeiro.unitName || "").trim());
    const porProcesso = !String(primeiro.saleId || "");
    if (!nomeUnidade && !porProcesso) throw new Error("Não encontrei a unidade do título " + primeiro.saleId + " no centro de custo " + ccId + ".");
    const catalogo = nomeUnidade ? await this.unidade(ccId, nomeUnidade) : null;
    const idCatalogo = catalogo && catalogo.id != null ? String(catalogo.id) : "";
    const candidatos = [nomeUnidade];
    if (idCatalogo && idCatalogo !== nomeUnidade) candidatos.push(idCatalogo);
    const payload = {
      debtorId: companyId,
      creditorId: this.CREDOR,
      documentIdentificationId: "REEM",
      documentNumber: doc,
      issueDate: hoje,
      installmentsNumber: 1,
      indexId: 0,
      baseDate: hoje,
      dueDate: due,
      billDate: hoje,
      totalInvoiceAmount: total,
      notes: notes,
      discount: 0,
      budgetCategories: rateio.map((r) => ({
        costCenterId: r.costCenterId,
        paymentCategoriesId: this.CONTA,
        percentage: r.percentage
      })),
      departmentsCost: [{ departmentId: dep, percentage: 100 }],
      buildingsCost: [],
      taxes: [],
      units: nomeUnidade ? [{ unitId: nomeUnidade, costCenterId: parseInt(ccId, 10), percentage: 100, principal: "S" }] : []
    };
    let billId = "";
    let created = null;
    const avisos = [];
    const textoRateio = (lista) => lista.map((r) => r.costCenterId + " " + String(r.percentage).replace(".", ",") + "%").join(" · ");
    try {
      const criar = async () => {
        let ultimoErro = null;
        if (!nomeUnidade) {
          created = await this.siengeJson("/bills", {
            method: "POST",
            headers: { Authorization: this.siengeAuth(), Accept: "application/json", "Content-Type": "application/json" },
            body: JSON.stringify(payload)
          });
          return;
        }
        for (let c = 0; c < candidatos.length; c++) {
          payload.units = [{ unitId: String(candidatos[c]), costCenterId: parseInt(ccId, 10), percentage: 100, principal: "S" }];
          try {
            created = await this.siengeJson("/bills", {
              method: "POST",
              headers: {
                Authorization: this.siengeAuth(),
                Accept: "application/json",
                "Content-Type": "application/json"
              },
              body: JSON.stringify(payload)
            });
            return;
          } catch (erroUnidade) {
            ultimoErro = erroUnidade;
            const msg = (erroUnidade && erroUnidade.message) || "";
            if (!/n[aã]o est[aá] cadastrad/i.test(msg) || c === candidatos.length - 1) throw erroUnidade;
          }
        }
        if (ultimoErro) throw ultimoErro;
      };
      try {
        await criar();
      } catch (erroRateio) {
        // Rateio recusado (plano financeiro não liberado num dos centros, centro de outra empresa ou soma ≠ 100%):
        // tenta de novo com 100% no centro de custo do título e avisa qual rateio foi recusado.
        const msg = (erroRateio && erroRateio.message) || "";
        const doRateio = /par[aâ]metro 665|n[aã]o est[aá] autorizado|vinculados a empresa|percentage|percentual/i.test(msg);
        const tentado = textoRateio(payload.budgetCategories.map((b) => ({ costCenterId: b.costCenterId, percentage: b.percentage })));
        const unico = parseInt(ccId, 10);
        if (!doRateio || (payload.budgetCategories.length === 1 && payload.budgetCategories[0].costCenterId === unico)) {
          throw new Error(msg + " (rateio enviado: " + tentado + ")");
        }
        payload.budgetCategories = [{ costCenterId: unico, paymentCategoriesId: this.CONTA, percentage: 100 }];
        try {
          await criar();
        } catch (e2) {
          throw new Error(((e2 && e2.message) || e2) + " (rateio enviado: " + unico + " 100%; antes: " + tentado + ")");
        }
        avisos.push("Lançado 100% no centro de custo " + unico + ": o Sienge recusou o rateio " + tentado + " (" + msg + ").");
      }
      billId = created.body && (created.body.id || created.body.billId);
      if (!billId) {
        const loc = created.res.headers.get("Location") || created.res.headers.get("location") || "";
        const last = loc.split("/").filter(Boolean).pop();
        if (last && !isNaN(parseInt(last, 10))) billId = last;
      }
      if (!billId) billId = await this.acharTitulo(companyId, doc, hoje);
      if (!billId) throw new Error("O Sienge criou o título, mas não devolveu o número.");
      billId = String(billId);
    } catch (e) {
      this.auditar("erro", "Falha na liberação de reembolso do título " + primeiro.saleId + ": " + ((e && e.message) || e), {
        action: "Liberar reembolso",
        companyId: companyId, cliente: primeiro.customerName || "", saleId: primeiro.saleId, erro: (e && e.message) || String(e)
      });
      throw e;
    }
    try {
      await this.enviarDepositoItau(billId);
    } catch (e) {
      avisos.push("Depósito Itaú não gravado: " + ((e && e.message) || e));
      this.auditar("erro", "Título " + billId + " gerado, mas a forma de pagamento (depósito Itaú) não foi gravada. Título a receber " + primeiro.saleId + ".", {
        action: "Atualizar título", method: "PATCH",
        endpoint: "/bills/" + billId + "/installments/payment-information/bank-transfer",
        billId: billId, companyId: companyId, cliente: primeiro.customerName || "", erro: (e && e.message) || String(e)
      });
    }
    const arquivos = [];
    grupo.forEach((item) => {
      (item.guias || []).forEach((a) => arquivos.push(a));
      (item.comprovantes || []).forEach((a) => arquivos.push(a));
      (item.anexos || []).forEach((a) => arquivos.push(a));
    });
    for (let i = 0; i < arquivos.length; i++) {
      try {
        await this.anexar(billId, arquivos[i]);
      } catch (e) {
        avisos.push("Anexo " + (arquivos[i].name || "") + " não subiu: " + ((e && e.message) || e));
      }
    }
    await this.marcarLiberadas(grupo, billId, doc, notes, due);
    this.auditar(avisos.length ? "erro" : "ok",
      "Liberação de reembolso: título a pagar " + billId + " para o título " + primeiro.saleId + " · " + (primeiro.customerName || "") + " · credor 2244 · empresa " + companyId + (avisos.length ? " · " + avisos[0] : ""),
      { action: "Liberar reembolso", billId: billId, companyId: companyId, cliente: primeiro.customerName || "", saleId: primeiro.saleId, documentNumber: doc, total: total, avisos: avisos });
    return { billId: billId, avisos: avisos };
  },

  async acharTitulo(companyId, doc, hoje) {
    try {
      const busca = await this.get("/bills?startDate=" + encodeURIComponent(hoje) + "&endDate=" + encodeURIComponent(hoje) + "&debtorId=" + encodeURIComponent(companyId) + "&creditorId=" + this.CREDOR);
      const found = ((busca && busca.results) || []).find((b) => String(b.documentNumber || "") === String(doc || ""));
      return found && (found.id || found.billId) || "";
    } catch (e) {
      return "";
    }
  },

  /* Depósito na conta Itaú do credor 2244 (forma 3 no Sienge). Os títulos com a mesma conta saem
     num único pagamento no banco, em vez de um PIX por título. */
  async enviarDepositoItau(billId) {
    const r = await this.siengeJson("/creditors/" + this.CREDOR + "/bank-informations?limit=100&offset=0");
    const corpo = r.body || {};
    const contas = corpo.results || corpo.data || (Array.isArray(corpo) ? corpo : []);
    const itau = contas.filter((b) => String(b.bank || b.bankCode || "").replace(/\D/g, "").padStart(3, "0") === "341");
    const bank = itau.find((b) => String(b.defaultFlag || "").trim().toUpperCase() === "S") || itau[0];
    if (!bank) throw new Error("O credor " + this.CREDOR + " não tem conta no Itaú cadastrada no Sienge.");
    const espera = (ms) => new Promise((res) => setTimeout(res, ms));
    let list = [];
    for (let t = 1; t <= 6 && !list.length; t++) {
      try {
        const inst = await this.siengeJson("/bills/" + encodeURIComponent(billId) + "/installments");
        const body = inst.body || {};
        list = body.results || body.data || (Array.isArray(body) ? body : []);
      } catch (e) {}
      if (!list.length && t < 6) await espera(1200 * t);
    }
    if (!list.length) throw new Error("A parcela do título " + billId + " ainda não apareceu.");
    const installmentId = list[0].installmentNumber || list[0].id || 1;
    const ag = String(bank.agency || bank.branchNumber || "").trim();
    const [agNum, agDig] = ag.indexOf("-") >= 0 ? ag.split("-", 2) : [ag, ""];
    const conta = String(bank.accountNumber || bank.account || "").trim();
    const digito = String(bank.checkDigit || bank.accountDigit || "").trim();
    const tipoConta = String(bank.accountType || "C").trim().toUpperCase().slice(0, 1);
    const favorecido = String(bank.nameOfRecipient || bank.beneficiaryName || "COLENCI ADVOGADOS").trim();
    await this.siengeJson("/bills/" + encodeURIComponent(billId) + "/installments/" + encodeURIComponent(installmentId) + "/payment-information/bank-transfer", {
      method: "PATCH",
      headers: {
        Authorization: this.siengeAuth(),
        Accept: "application/json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        paymentTypeId: 3,
        beneficiaryAccountType: tipoConta === "P" ? "P" : "C",
        beneficiaryBankCode: "341",
        beneficiaryBankBranchNumber: agNum,
        beneficiaryBankBranchDigit: agDig || "",
        beneficiaryAccountNumber: conta,
        beneficiaryAccountDigit: digito,
        beneficiaryName: favorecido,
        notes: "Banco: 341-Banco Itaú Unibanco\nAgência: " + ag + "\nConta: " + conta + (digito ? "-" + digito : "") + "\nFavorecido: " + favorecido
      })
    });
  },

  async enviarPix(billId) {
    const espera = (ms) => new Promise((r) => setTimeout(r, ms));
    let list = [];
    for (let t = 1; t <= 6 && !list.length; t++) {
      try {
        const inst = await this.siengeJson("/bills/" + encodeURIComponent(billId) + "/installments");
        const body = inst.body || {};
        list = body.results || body.data || (Array.isArray(body) ? body : []);
      } catch (e) {}
      if (!list.length && t < 6) await espera(1200 * t);
    }
    if (!list.length) throw new Error("A parcela do título " + billId + " ainda não apareceu.");
    const installmentId = list[0].installmentNumber || list[0].id || 1;
    await this.siengeJson("/bills/" + encodeURIComponent(billId) + "/installments/" + encodeURIComponent(installmentId) + "/payment-information/pix", {
      method: "PATCH",
      headers: {
        Authorization: this.siengeAuth(),
        Accept: "application/json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        paymentTypeId: 17,
        isUsingCreditorData: "S",
        notes: "Pagamento via PIX do credor 2244"
      })
    });
  },

  async anexar(billId, arquivo) {
    if (!arquivo || !arquivo.url) return;
    const res = await fetch(arquivo.url);
    if (!res.ok) throw new Error("não baixei o arquivo");
    const blob = await res.blob();
    const nome = String(arquivo.name || "anexo").slice(0, 80);
    const form = new FormData();
    form.append("file", blob, nome);
    const up = await fetch(this.siengeUrl("/bills/" + encodeURIComponent(billId) + "/attachments?description=" + encodeURIComponent(nome)), {
      method: "POST",
      headers: { Authorization: this.siengeAuth() },
      body: form
    });
    if (!up.ok) {
      let msg = "";
      try { msg = await up.text(); } catch (e) {}
      throw new Error(msg.slice(0, 180) || ("Sienge " + up.status));
    }
    this.auditar("ok", "Anexo " + nome + " enviado no título " + billId + ".", {
      action: "ANEXO_ENVIADO", method: "POST",
      endpoint: "/bills/" + billId + "/attachments",
      billId: billId
    });
  },

  async marcarLiberadas(grupo, billId, doc, notes, due) {
    const fc = this.fb();
    if (!fc) return;
    const quando = new Date().toISOString();
    const u = (window.AppState && AppState.currentUser) || {};
    await Promise.all(grupo.map((item) => fc.gravar(item.id, {
      billId: String(billId),
      documentNumber: doc,
      notes: notes,
      dueDate: due,
      liberatedAt: quando,
      liberatedBy: u.name || u.nome || u.email || ""
    }, { merge: true })));
  },

  tituloPago(bill) {
    if (!bill || typeof bill !== "object") return false;
    const blob = this.fold([bill.status, bill.situation, bill.consistencyStatus, bill.installmentStatus, bill.paid].filter((v) => v != null && v !== "").join(" "));
    // O Sienge devolve a parcela como "Totalmente paga" (feminino). "Parcialmente paga" e "Não paga" não contam.
    if (!/parcial|nao pag|em aberto/.test(blob) && /\bpag[oa]\b|paid|quit|liquid|settl|baixad/.test(blob)) return true;
    const saldo = bill.balanceAmount != null ? Number(bill.balanceAmount) : (bill.openBalance != null ? Number(bill.openBalance) : null);
    return saldo != null && Number.isFinite(saldo) && saldo <= 0.004;
  },

  async lerTitulo(billId) {
    const bill = await this.get("/bills/" + encodeURIComponent(billId));
    let pago = this.tituloPago(bill);
    let pagoEm = pago && bill ? String(bill.payOffDate || bill.paymentDate || bill.dischargeDate || "").slice(0, 10) : "";
    if (!pago || !pagoEm) {
      try {
        const inst = await this.get("/bills/" + encodeURIComponent(billId) + "/installments");
        const list = Array.isArray(inst) ? inst : ((inst && (inst.results || inst.installments)) || []);
        if (list.length && list.every((row) => this.tituloPago(row))) pago = true;
        if (pago) {
          list.forEach((row) => {
            const d = String(row.paymentDate || row.payOffDate || row.dischargeDate || row.receiptDate || "").slice(0, 10);
            if (/^\d{4}-\d{2}-\d{2}$/.test(d) && (!pagoEm || d > pagoEm)) pagoEm = d;
          });
        }
      } catch (e) {}
    }
    if (!pago) pagoEm = "";
    return { pago: pago, pagoEm: pagoEm, dueDate: bill && String(bill.dueDate || "").slice(0, 10) };
  },

  async completarSituacao(itens) {
    // reemPago === true já vem gravado pelo batimento das 7h; os demais são conferidos no Sienge.
    const alvos = (itens || []).filter((item) => item && item.billId && item.reemPago !== true);
    const fc = this.fb();
    let pos = 0;
    // Poucas consultas por vez: com tudo em paralelo o Sienge devolvia 429 e o título ficava "Programado".
    const trabalhar = async () => {
      while (pos < alvos.length) {
        const item = alvos[pos++];
        try {
          const info = await this.lerTitulo(item.billId);
          item.reemPago = !!info.pago;
          item.pagoEm = info.pagoEm || (info.pago ? (item.pagoEm || "") : "");
          if (!item.dueDate && info.dueDate) item.dueDate = info.dueDate;
          if (info.pago && fc && item.id) {
            const dados = { reemPago: true, reemConferidoEm: new Date().toISOString() };
            if (info.pagoEm) dados.pagoEm = info.pagoEm;
            fc.gravar(item.id, dados, { merge: true }).catch(() => {});
          }
        } catch (e) {
          item.reemPago = false;
          item.pagoEm = "";
        }
      }
    };
    await Promise.all([1, 2, 3, 4].map(trabalhar));
  },

  async exportExcel() {
    const XL = window.InvestimentoApp;
    if (!XL || typeof XL.ensureExcelJS !== "function") {
      alert("Não foi possível carregar o formato de Aplicações e Investimentos. Atualize a página.");
      return;
    }
    const linhas = this.visiveis();
    if (!linhas.length) {
      alert("Nenhum reembolso no período.");
      return;
    }
    let ExcelJS;
    try { ExcelJS = await XL.ensureExcelJS(); }
    catch (e) {
      alert("Não foi possível carregar a biblioteca de Excel. Recarregue a página.");
      return;
    }
    const grupos = new Map();
    linhas.forEach((item) => {
      const id = String(item.companyId || "").replace(/\D/g, "") || "0";
      if (!grupos.has(id)) grupos.set(id, []);
      grupos.get(id).push(item);
    });
    const wb = new ExcelJS.Workbook();
    wb.creator = "CRM Moura Leite";
    wb.created = new Date();
    let imgId = null;
    try {
      const logo = await XL.logoDataUrl();
      imgId = wb.addImage({ base64: logo.dataUrl, extension: logo.extension || "png" });
    } catch (e) {}
    const used = new Set();
    const gerado = XL.generatedAtLabel(new Date());
    grupos.forEach((itens, id) => {
      let nome = "";
      if (id !== "0" && typeof XL.excelSheetName === "function") {
        try { nome = XL.excelSheetName(id, used); } catch (e) { nome = ""; }
      }
      if (!nome) nome = this.nomeAba((itens[0] && itens[0].companyName) || ("Empresa " + id), used);
      const ws = wb.addWorksheet(nome, { properties: { showGridLines: false } });
      this.pintarPlanilha(ws, XL, { itens: itens, imgId: imgId, gerado: gerado, empresa: (itens[0] && itens[0].companyName) || "" });
    });
    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "reembolsos_custas_" + this.hoje() + ".xlsx";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  },

  nomeAba(base, used) {
    let nome = String(base || "Sem empresa").replace(/[:\\/?*\[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 31) || "Sem empresa";
    let n = 2;
    while (used.has(nome.toLowerCase())) {
      const suf = "-" + (n++);
      nome = (String(base).slice(0, Math.max(1, 31 - suf.length)) + suf).slice(0, 31);
    }
    used.add(nome.toLowerCase());
    return nome;
  },

  pintarPlanilha(ws, XL, opts) {
    const itens = opts.itens || [];
    const heads = ["ID da empresa", "Título sub judice", "Cliente", "Centro de custo", "Unidade", "Título a pagar", "Data reembolso", "Status", "Processo", "Valor", "Do que se trata", "Pago pela Colenci", "Liberação Moura Leite", "Pedido por", "Liberado por"];
    const valorCol = 9;
    const moneyFmt = "#,##0.00";
    const logoPx = Math.round(1.54 * 96 / 2.54);
    ws.properties.showGridLines = false;
    ws.views = [{ state: "frozen", xSplit: 1, ySplit: 4, topLeftCell: "B5", activeCell: "B5", showGridLines: false }];
    ws.columns = heads.map((h, i) => ({ width: i === 2 || i === 8 || i === 10 ? 32 : (i === valorCol ? 16 : 22) }));
    ws.mergeCells("A1:A2");
    ws.getRow(1).height = 28;
    ws.getRow(2).height = 22;
    let sub = opts.empresa || "Reembolsos de custas";
    if (this.mlIni || this.mlFim) sub += " · Moura Leite " + (this.dataBr(this.mlIni) || "…") + " a " + (this.dataBr(this.mlFim) || "…");
    if (this.colIni || this.colFim) sub += " · Colenci " + (this.dataBr(this.colIni) || "…") + " a " + (this.dataBr(this.colFim) || "…");
    const titulo = ws.getCell("A1");
    titulo.value = {
      richText: [
        { font: { name: "Calibri", size: 14, bold: true, color: { argb: "FF475569" } }, text: "Reembolsos de custas\n" },
        { font: { name: "Calibri", size: 9, color: { argb: "FF64748B" } }, text: sub }
      ]
    };
    XL.excelPaint(titulo, { fill: "FFFFFFFF", align: { vertical: "middle", horizontal: "left", wrapText: true, indent: 8 } });
    if (opts.imgId != null) {
      try { ws.addImage(opts.imgId, { tl: { col: 0.04, row: 0.08 }, ext: { width: logoPx, height: logoPx } }); } catch (e) {}
    }
    const total = itens.reduce((s, item) => s + (Number(item.valor) || 0), 0);
    const pagos = itens.filter((item) => item.reemPago).length;
    const programados = itens.filter((item) => !this.pendente(item) && !item.reemPago).length;
    [
      { label: "Quantidade", value: itens.length, fmt: "0" },
      { label: "Valor", value: total, fmt: moneyFmt },
      { label: "Pagos", value: pagos, fmt: "0" },
      { label: "Programados", value: programados, fmt: "0" }
    ].forEach((k, i) => {
      const col = 4 + i;
      const rotulo = ws.getRow(1).getCell(col);
      const valor = ws.getRow(2).getCell(col);
      rotulo.value = k.label;
      valor.value = k.value;
      XL.excelPaint(rotulo, { fill: "FFFFFFFF", font: { bold: true, size: 8, color: { argb: "FF94A3B8" } }, align: { horizontal: "right", vertical: "bottom" } });
      XL.excelPaint(valor, { fill: "FFFFFFFF", font: { bold: true, size: 12, color: { argb: "FF0F172A" } }, align: { horizontal: "right", vertical: "middle" }, numFmt: k.fmt });
    });
    ws.getRow(3).height = 8;
    const head = ws.getRow(4);
    head.height = 20;
    heads.forEach((h, i) => {
      const cell = head.getCell(i + 1);
      cell.value = h;
      XL.excelPaint(cell, {
        fill: "FF334155",
        font: { bold: true, size: 9, color: { argb: "FFFFFFFF" } },
        align: { horizontal: i === valorCol ? "right" : "left", vertical: "middle" },
        border: true
      });
    });
    const CJ = window.CustasJudiciaisApp;
    itens.forEach((item, idx) => {
      const row = ws.getRow(5 + idx);
      const unidade = CJ && typeof CJ.limparUnidade === "function" ? CJ.limparUnidade(item.unitName, item.costCenterId) : String(item.unitName || "");
      const sit = this.situacao(item);
      const vals = [
        String(item.companyId || "").replace(/\D/g, ""),
        item.saleId || "",
        item.customerName || "",
        item.costCenterId || "",
        unidade || "",
        item.billId || "",
        this.pendente(item) ? "" : this.dataBr(item.dueDate),
        sit.rotulo === "—" ? "" : sit.rotulo,
        item.processoConsulta || item.processo || "",
        Number(item.valor) || 0,
        item.descricao || "",
        item.reemPago ? this.dataBr(item.pagoEm) : "",
        this.quando(item.liberatedAt),
        item.createdBy || "",
        item.liberatedBy || ""
      ];
      vals.forEach((v, i) => {
        const cell = row.getCell(i + 1);
        cell.value = v;
        const zero = i === valorCol && !v;
        XL.excelPaint(cell, {
          fill: "FFFFFFFF",
          font: { size: 9, color: { argb: zero ? "FF94A3B8" : "FF0F172A" } },
          align: { horizontal: i === valorCol ? "right" : "left", vertical: "middle" },
          border: true,
          numFmt: i === valorCol ? moneyFmt : undefined
        });
      });
    });
    const tot = ws.getRow(5 + itens.length);
    heads.forEach((_, i) => {
      const cell = tot.getCell(i + 1);
      if (i === 0) cell.value = "Total";
      if (i === valorCol) cell.value = total;
      XL.excelPaint(cell, {
        fill: "FF475569",
        font: { bold: true, size: 9, color: { argb: "FFFFFFFF" } },
        align: { horizontal: i === valorCol ? "right" : "left", vertical: "middle" },
        border: true,
        numFmt: i === valorCol ? moneyFmt : undefined
      });
    });
    const foot = ws.getRow(7 + itens.length);
    foot.getCell(1).value = opts.gerado;
    XL.excelPaint(foot.getCell(1), { font: { italic: true, size: 8, color: { argb: "FF64748B" } }, align: { horizontal: "left" } });
  }
};

window.PagarReembolsoApp = PagarReembolsoApp;
document.addEventListener("tabChanged", function (e) {
  if (e && e.detail === "pagar-reembolso" && window.PagarReembolsoApp) PagarReembolsoApp.init();
});
