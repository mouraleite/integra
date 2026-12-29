/* Processo novo: a empresa do grupo pode ser autora ou ré. */
const ProcessoContraApp = {
  fTitulo: "",
  fContrato: "",
  fDoc: "",
  fNome: "",
  fTel: "",
  fEmail: "",
  fEmp: "",
  fUnidade: "",
  unidades: [],
  ccs: [],
  clienteId: "",
  clienteNome: "",
  clienteDoc: "",
  fichaHtml: "",
  buscando: false,
  erroBusca: "",
  filtro: "",
  parte: null,
  itens: [],
  empresaId: "",
  autorEmpresaId: "",
  papelAutor: "empresa",
  valorCausa: "",
  tituloEmpresa: "",
  processo: "",
  motivo: "",
  motivoId: "",
  motivoAberto: false,
  motivoBusca: "",
  motivoEditId: "",
  motivos: [],
  popup: false,
  tipoParte: "cliente",
  anexos: [],
  salvando: false,
  credorBusca: "",
  credorLista: [],
  prefNome: "",
  prefBusca: "",
  terceiroNome: "",
  terceiroDoc: "",
  MOTIVOS_PADRAO: [
    { id: "atraso-obra", nome: "Atraso na entrega da obra" },
    { id: "vicio-construcao", nome: "Vício de construção" },
    { id: "cobranca-indevida", nome: "Cobrança indevida" },
    { id: "rescisao", nome: "Rescisão contratual" },
    { id: "danos-morais", nome: "Danos morais" },
    { id: "revisao", nome: "Revisão de contrato" },
    { id: "posse", nome: "Posse e reintegração" },
    { id: "vizinhanca", nome: "Direito de vizinhança" },
    { id: "publicidade", nome: "Publicidade enganosa" },
    { id: "outro", nome: "Outro" }
  ],

  esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },

  fold(v) {
    return String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  },

  podeEditar() {
    return typeof window.hasCrmPerm === "function" && window.hasCrmPerm("sub_jur_geral_processo_contra_editar") === true;
  },

  // Credores gravados pelo cron (sienge_creditors no Supabase, área financeiro).
  tabelaCredores() {
    return window.DadosFinanceiro ? window.DadosFinanceiro.tabela("sienge_creditors") : null;
  },

  // Processos e motivos no Supabase (tabelas processos_contra e processos_contra_motivos).
  dados() {
    return window.DadosCobranca || null;
  },

  empresaGerida(id) {
    const sid = String(id == null ? "" : id).trim();
    if (!sid) return false;
    const num = String(Number(sid));
    const fontes = [];
    if (window.EmpresasState && EmpresasState.customFields) fontes.push(EmpresasState.customFields);
    try { fontes.push(JSON.parse(localStorage.getItem("crm_empresas_custom") || "{}") || {}); } catch (e) {}
    if (window.AppState && AppState.companiesCustom) fontes.push(AppState.companiesCustom);
    for (let i = 0; i < fontes.length; i++) {
      const map = fontes[i] || {};
      const cfg = map[sid] || map[num] || map[Number(sid)];
      if (!cfg || typeof cfg !== "object") continue;
      const v = cfg.gerida_pelo_grupo != null ? cfg.gerida_pelo_grupo : cfg.gerida_grupo;
      if (v == null) continue;
      return v === 1 || v === true || v === "1" || Number(v) === 1;
    }
    return false;
  },

  empresas() {
    const lista = (window.AppState && AppState.companies) || [];
    return lista.filter((c) => this.empresaGerida(c.id)).slice().sort((a, b) => Number(a.id) - Number(b.id));
  },

  nomeEmpresa(id) {
    if (typeof window.getCompanyName === "function") return window.getCompanyName(id) || "";
    const c = this.empresas().find((x) => String(x.id) === String(id));
    return (c && (c.name || c.tradeName)) || "";
  },

  init() {
    this.motivos = this.motivosDoCadastro();
    // 11/12/2026: o menu Processos abre sempre na lista (o formulário só pelo "+ Novo processo").
    if (!this.salvando) { this.aba = "andamento"; this.popup = false; }
    this.render();
    this.carregar();
    this.carregarMotivosFluxos();
    this.carregarEmpreendimentos();
    if (typeof window.startCustomerBackgroundSync === "function") window.startCustomerBackgroundSync(false, true);
  },

  /* 01/12/2026: abas "Novo processo" e "Processos em andamento" (esteira, como no financiamento). Clicar num
     processo abre a ficha com as etapas do fluxo (motivo) e o avanço de etapa. */
  aba: "",
  abertoId: "",

  abaAtual() {
    if (this.abertoId) return "andamento";
    if (!this.podeEditar()) return "andamento";
    return this.aba === "novo" ? "novo" : "andamento";
  },

  setAba(id) {
    this.aba = id === "novo" ? "novo" : "andamento";
    this.abertoId = "";
    this.popup = this.aba === "novo";
    this.render();
    const box = document.querySelector(".pc-page");
    if (box && box.scrollIntoView) box.scrollIntoView({ block: "start" });
  },

  /* 11/12/2026: o menu virou "Processos": abre na lista; "+ Novo processo" abre o formulário com "← Processos"
     (sem as duas abas para alternar). */
  abasTopoHtml() {
    if (this.abaAtual() !== "novo") return "";
    return `<div class="pc-volta-topo"><button type="button" class="btn btn-outline" data-pc-aba="andamento"><i data-lucide="arrow-left"></i> Processos</button><h3>Novo processo</h3></div>`;
  },

  render() {
    const root = document.getElementById("processo-contra-root");
    if (!root) return;
    if (this.empresaId && String(this.empresaId) !== String(this.tituloEmpresa) && !this.empresas().some((c) => String(c.id) === String(this.empresaId))) this.empresaId = "";
    if (this.autorEmpresaId && !this.empresas().some((c) => String(c.id) === String(this.autorEmpresaId))) this.autorEmpresaId = "";
    const edita = this.podeEditar();
    const aba = this.abaAtual();
    this.popup = aba === "novo" && edita;
    root.innerHTML = this.popup
      ? `<div class="pc-page">${this.abasTopoHtml()}${this.htmlPopup()}</div>`
      : (this.abertoId
        ? `<div class="pc-page">${this.abasTopoHtml()}<div id="pc-detalhe">${this.detalheHtml()}</div></div>`
        : `<div class="pc-page">
        ${this.abasTopoHtml()}
        <div class="pc-lista-topo">
          <div class="search-box-wrapper pc-busca pc-filtro">
            <input type="text" id="pc-filtro" class="search-input" placeholder="Número do processo, parte ou motivo..." style="font-style: italic;" autocomplete="off" value="${this.esc(this.filtro)}">
            <i data-lucide="search" class="search-icon"></i>
          </div>
          ${edita ? `<button type="button" class="btn btn-primary" id="pc-novo" style="height:38px;display:inline-flex;align-items:center;gap:6px;"><i data-lucide="plus" style="width:15px;height:15px;"></i> Novo processo</button><button type="button" class="btn btn-outline" id="pc-importar" style="height:38px;display:inline-flex;align-items:center;gap:6px;" title="Colar linhas de uma planilha (título, autor, motivo, número do processo, valor da causa)"><i data-lucide="file-spreadsheet" style="width:15px;height:15px;"></i> Importar</button>` : ""}
        </div>
        <div id="pc-lista"></div>
      </div>`);
    root.querySelectorAll("[data-pc-aba]").forEach((b) => b.addEventListener("click", () => this.setAba(b.getAttribute("data-pc-aba"))));
    this.ligarDetalhe();
    this.ligarPesquisa();
    const filtro = document.getElementById("pc-filtro");
    if (filtro) filtro.addEventListener("input", () => {
      this.filtro = filtro.value || "";
      this.pintarLista();
    });
    const num = document.getElementById("pc-numero");
    if (num) num.addEventListener("input", () => this.mascaraProcesso(num));
    const novo = document.getElementById("pc-novo");
    if (novo) novo.addEventListener("click", () => this.setAba("novo"));
    const imp = document.getElementById("pc-importar");
    if (imp) imp.addEventListener("click", () => this.importarAbrir());
    this.ligarMotivo();
    this.ligarPopup();
    const cancelar = document.getElementById("pc-cancelar");
    const abrir = document.getElementById("pc-abrir");
    if (cancelar) cancelar.addEventListener("click", () => this.limpar());
    if (abrir) abrir.addEventListener("click", () => this.abrir());
    this.empEmpresa.render();
    this.empAutor.render();
    this.pintarLista();
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  },

  limpar() {
    this.empresaId = "";
    this.autorEmpresaId = "";
    this.papelAutor = "empresa";
    this.valorCausa = "";
    this.tituloEmpresa = "";
    this.processo = "";
    this.motivo = "";
    this.motivoId = "";
    this.motivoAberto = false;
    this.motivoBusca = "";
    this.motivoEditId = "";
    this.popup = false;
    this.tipoParte = "cliente";
    this.anexos = [];
    this.salvando = false;
    this.parte = null;
    this.fichaHtml = "";
    this.erroBusca = "";
    this.buscando = false;
    this.credorBusca = "";
    this.credorLista = [];
    this.prefNome = "";
    this.prefBusca = "";
    this.terceiroNome = "";
    this.terceiroDoc = "";
    this.fTitulo = "";
    this.fContrato = "";
    this.fDoc = "";
    this.fNome = "";
    this.fTel = "";
    this.fEmail = "";
    this.fEmp = "";
    this.fUnidade = "";
    this.clienteId = "";
    this.empEmpresa.open = false;
    this.empEmpresa.query = "";
    this.empAutor.open = false;
    this.empAutor.query = "";
    this.aba = "andamento";
    this.render();
  },

  tiposParte() {
    return [
      { id: "cliente", label: "Cliente", icon: "user" },
      { id: "credor", label: "Credor", icon: "briefcase" },
      { id: "prefeitura", label: "Prefeitura", icon: "landmark" },
      { id: "terceiro", label: "Outros terceiros", icon: "users" }
    ];
  },

  setPapel(id) {
    const papel = id === "cliente" ? "cliente" : "empresa";
    if (this.papelAutor === papel) return;
    this.papelAutor = papel;
    this.parte = null;
    this.fichaHtml = "";
    this.erroBusca = "";
    this.buscando = false;
    this.tituloEmpresa = "";
    this.empresaId = "";
    this.autorEmpresaId = "";
    this.tipoParte = "cliente";
    this.credorLista = [];
    this.credorBusca = "";
    this.prefNome = "";
    this.prefBusca = "";
    this.terceiroNome = "";
    this.terceiroDoc = "";
    this.fTitulo = "";
    this.fContrato = "";
    this.fDoc = "";
    this.fNome = "";
    this.fTel = "";
    this.fEmail = "";
    this.fEmp = "";
    this.fUnidade = "";
    this.clienteId = "";
    this.render();
  },

  setTipo(id) {
    if (this.tipoParte === id) return;
    this.tipoParte = id;
    this.parte = null;
    this.fichaHtml = "";
    this.erroBusca = "";
    this.buscando = false;
    this.tituloEmpresa = "";
    this.empresaId = "";
    this.credorLista = [];
    this.credorBusca = "";
    this.credorMsg = "";
    clearTimeout(this._credorTimer);
    this.prefNome = "";
    this.prefBusca = "";
    this.render();
  },

  prontoParaDados() {
    if (this.tipoParte === "terceiro") return true;
    if (this.tipoParte === "prefeitura" && !this.prefeituras().length) return true;
    return !!this.parte;
  },

  htmlFichaBloco() {
    if (this.buscando) {
      return `<div class="crm-card pc-pesq"><div class="crm-card-content" style="padding:24px;"><div class="ml-load"><div class="loading-spinner"></div><div class="loading-status-text">Buscando o cliente</div><div class="ml-load-track"><div class="loading-progress-bar"></div></div></div></div></div>`;
    }
    if (this.erroBusca) return `<p class="cj-nota">${this.esc(this.erroBusca)}</p>`;
    if (!this.fichaHtml) return "";
    return `<div class="crm-card" id="pc-cliente-card">
      <div class="crm-card-header pc-pesq-head"><h3>Dados do cliente</h3></div>
      <div class="crm-card-content">${this.fichaHtml}</div>
    </div>`;
  },

  htmlAbasAutor() {
    const tab = (id, icon, label) => {
      const on = this.papelAutor === id;
      return `<button type="button" role="tab" class="ml-tab${on ? " is-active" : ""}" aria-selected="${on ? "true" : "false"}" data-pc-autor="${id}"><i data-lucide="${icon}"></i> ${label}</button>`;
    };
    return `<div class="ml-tabs pc-tipos" role="tablist">${tab("empresa", "building-2", "Empresa")}${tab("cliente", "user", "Cliente")}</div>`;
  },

  htmlAbasReu() {
    const abas = this.tiposParte().map((t) => {
      const on = this.tipoParte === t.id;
      return `<button type="button" role="tab" class="ml-tab${on ? " is-active" : ""}" aria-selected="${on ? "true" : "false"}" data-pc-tipo="${t.id}"><i data-lucide="${t.icon}"></i> ${t.label}</button>`;
    }).join("");
    return `<div class="ml-tabs pc-tipos" role="tablist">${abas}</div>`;
  },

  htmlReu() {
    if (this.papelAutor === "cliente") {
      const porTitulo = !!String(this.fTitulo || "").replace(/\D/g, "") && !!this.tituloEmpresa;
      if (porTitulo) {
        const nome = this.nomeEmpresa(this.tituloEmpresa);
        return `<p class="pc-reu-fixo">${this.esc(this.tituloEmpresa + (nome ? " - " + nome : ""))}</p>
          <p class="cj-nota">O réu é a empresa deste título.</p>`;
      }
      return `<p class="cj-nota">Escolha a empresa do grupo que é a ré. Se o autor vier de um título, a empresa do título entra sozinha.</p>
        <div id="pc-emp-slot"></div>`;
    }
    const busca = this.tipoParte === "cliente" ? this.htmlFichaBloco() : "";
    return `${this.htmlAbasReu()}${this.htmlBuscaTipo()}${busca}`;
  },

  htmlPopup() {
    // Três blocos numerados, na ordem em que se preenche: quem processa, contra quem e os dados do processo.
    const autorCliente = this.papelAutor === "cliente";
    const sec = (n, titulo, dica) => `<div class="pc-sec"><h4><span>${n}</span> ${titulo}</h4>${dica ? `<small>${dica}</small>` : ""}</div>`;
    return `<div class="pc-tela pc-folha" id="pc-popup">
      <div class="pc-popup-corpo">
        <div class="pc-partes is-stack">
          <section class="pc-parte">
            ${sec(1, "Autor", "Quem abre o processo")}
            <div class="pc-autor-linha${autorCliente ? " is-cliente" : ""}">
              ${this.htmlAbasAutor()}
              ${autorCliente ? "" : `<div id="pc-autor-slot" class="pc-autor-slot"></div>`}
            </div>
            ${autorCliente ? `${this.htmlPesquisa()}${this.htmlFichaBloco()}` : ""}
          </section>
          <section class="pc-parte">
            ${sec(2, "Réu", "Contra quem o processo é aberto")}
            ${this.htmlReu()}
          </section>
          <section class="pc-parte">
            ${sec(3, "Dados do processo", "Número, valor, motivo e o PDF")}
            ${this.htmlDadosProcesso()}
          </section>
        </div>
      </div>
    </div>`;
  },

  htmlBuscaTipo() {
    if (this.tipoParte === "cliente") return this.htmlPesquisa();
    if (this.tipoParte === "credor") return this.htmlBuscaCredor();
    if (this.tipoParte === "prefeitura") return this.htmlBuscaPrefeitura();
    return this.htmlTerceiro();
  },

  htmlHitCredor(c) {
    const doc = c.cpf || c.cnpj || "";
    const on = this.parte && this.parte.tipo === "credor" && String(this.parte.id) === String(c.id);
    return `<button type="button" class="pc-hit${on ? " is-on" : ""}" data-pc-credor="${this.esc(c.id)}">${this.esc(String(c.id || "") + " - " + (c.name || "") + (doc ? " - " + doc : ""))}</button>`;
  },

  htmlHitsCredor() {
    if (this.credorLista && this.credorLista.length) return this.credorLista.map((c) => this.htmlHitCredor(c)).join("");
    if (this.credorMsg) return `<p class="cj-nota">${this.esc(this.credorMsg)}</p>`;
    return "";
  },

  htmlBuscaCredor() {
    return `<div class="crm-card pc-pesq">
      <div class="crm-card-header pc-pesq-head"><h3>Pesquisar</h3></div>
      <div class="crm-card-content pc-credor-wrap">
        <label class="pc-credor-rotulo" for="pc-credor-q">Credor</label>
        <input type="text" class="form-control" id="pc-credor-q" placeholder="Digite o nome, CPF ou CNPJ" value="${this.esc(this.credorBusca)}" autocomplete="off">
        <div id="pc-credor-hits" class="pc-hits">${this.htmlHitsCredor()}</div>
      </div>
    </div>`;
  },

  prefeituras() {
    const cities = new Set();
    const rules = (window.AppState && AppState.rules) || {};
    Object.keys(rules).forEach((k) => {
      const rule = rules[k];
      if (!rule || !String(rule.id || k).startsWith("CID_")) return;
      const nome = String(rule.desc || "").trim();
      if (nome) cities.add(nome);
    });
    return Array.from(cities).sort((a, b) => a.localeCompare(b, "pt-BR"));
  },

  htmlBuscaPrefeitura() {
    const todas = this.prefeituras();
    const q = this.fold(this.prefBusca).trim();
    const lista = todas.filter((n) => !q || this.fold(n).indexOf(q) >= 0);
    const itens = lista.slice(0, 80).map((n) => {
      const on = this.prefNome && this.fold(this.prefNome) === this.fold(n);
      return `<button type="button" class="pc-hit${on ? " is-on" : ""}" data-pc-pref="${this.esc(n)}">${this.esc(n)}</button>`;
    }).join("");
    return `<div class="crm-card pc-pesq" id="pc-pref-box">
      <div class="crm-card-header pc-pesq-head"><h3>Pesquisar</h3></div>
      <div class="crm-card-content">
        <div class="pc-pesq-grid">
          <div class="form-group" style="grid-column:1 / -1;"><label>Prefeitura</label>
            ${todas.length
              ? `<input type="text" class="form-control" id="pc-pref-q" placeholder="Buscar pelo nome..." value="${this.esc(this.prefBusca)}" autocomplete="off">`
              : `<input type="text" class="form-control" id="pc-pref-livre" placeholder="Digite o nome" value="${this.esc(this.prefNome)}" autocomplete="off">`}
          </div>
        </div>
        ${todas.length ? `<div class="pc-hits" id="pc-pref-hits">${itens || `<p class="cj-nota">Nenhuma prefeitura com esse nome.</p>`}</div>` : ""}
      </div>
    </div>`;
  },

  htmlTerceiro() {
    return `<div class="crm-card pc-pesq">
      <div class="crm-card-header pc-pesq-head"><h3>Pesquisar</h3></div>
      <div class="crm-card-content">
        <div class="pc-pesq-grid">
          <div class="form-group" style="grid-column:1 / 3;"><label>Nome</label>
            <input type="text" class="form-control" id="pc-terc-nome" placeholder="Nome" value="${this.esc(this.terceiroNome)}" autocomplete="off"></div>
          <div class="form-group"><label>CPF/CNPJ</label>
            <input type="text" class="form-control" id="pc-terc-doc" placeholder="000.000.000-00" value="${this.esc(this.terceiroDoc)}" autocomplete="off"></div>
        </div>
      </div>
    </div>`;
  },

  tamanhoArquivo(n) {
    const v = Number(n) || 0;
    if (v < 1024) return v + " B";
    if (v < 1048576) return Math.round(v / 1024) + " KB";
    return (v / 1048576).toFixed(1).replace(".", ",") + " MB";
  },

  ehPdf(f) {
    if (!f) return false;
    return f.type === "application/pdf" || /\.pdf$/i.test(String(f.name || ""));
  },

  temPdf() {
    return (this.anexos || []).some((f) => this.ehPdf(f));
  },

  htmlDadosProcesso() {
    const arquivos = (this.anexos || []).map((f, i) => {
      const pdf = this.ehPdf(f);
      return `<li><span class="pc-anexo-nome"><i data-lucide="${pdf ? "file-text" : "paperclip"}"></i><span>${this.esc(f.name)}</span><small>${this.esc(this.tamanhoArquivo(f.size))}</small></span><button type="button" class="tvig-ico is-danger" title="Excluir" data-pc-arq="${i}"><i data-lucide="trash-2" style="width:15px;height:15px;"></i></button></li>`;
    }).join("");
    const motivoVazio = this.motivo ? "" : " is-vazio";
    return `<div class="pc-form" id="pc-form">
        <label>Número do processo
          <span class="pc-numero-linha">
            <input type="text" id="pc-numero" inputmode="numeric" placeholder="0000000-00.0000.0.00.0000" maxlength="25" value="${this.esc(this.formatarProcesso(this.processo))}" autocomplete="off">
            <button type="button" class="btn btn-primary" id="pc-consultar-proc"><i data-lucide="search" style="width:14px;"></i> Consultar</button>
          </span>
        </label>
        <label>Valor da causa
          <input type="text" id="pc-valor" inputmode="decimal" placeholder="R$ 0,00" value="${this.esc(this.textoMoeda(this.valorCausa))}" autocomplete="off">
        </label>
        <div class="pc-motivo-wrap${motivoVazio}">${this.htmlMotivo()}</div>
        <div class="pc-anexo-campo">
          <span class="pc-anexo-rotulo">PDF do processo</span>
          <div class="pc-anexo-drop" id="pc-anexo-drop">
            <i data-lucide="file-up"></i>
            <div>
              <strong>Anexar o PDF do processo aberto</strong>
              <span>Arraste o arquivo ou escolha no computador. O PDF é obrigatório.</span>
            </div>
            <button type="button" class="btn btn-primary" id="pc-anexo-btn">Anexar PDF</button>
          </div>
          <input type="file" id="pc-anexos" accept=".pdf,application/pdf,.png,.jpg,.jpeg,.doc,.docx" multiple hidden>
          ${arquivos ? `<ul class="pc-anexo-lista">${arquivos}</ul>` : ""}
        </div>
        <div class="pc-acoes">
          <button type="button" class="btn btn-cancel" id="pc-cancelar">Cancelar</button>
          <button type="button" class="btn btn-primary" id="pc-abrir"${this.salvando ? " disabled" : ""}>${this.salvando ? "Abrindo…" : "Abrir processo"}</button>
        </div>
      </div>`;
  },

  consultarNumero() {
    const input = document.getElementById("pc-numero");
    const val = this.formatarProcesso(input ? input.value : this.processo);
    if (input && input.value !== val) input.value = val;
    this.processo = val;
    if (!val || val.replace(/\D/g, "").length !== 20) {
      alert("Preencha o número do processo no padrão 0000000-00.0000.0.00.0000.");
      return;
    }
    const urlParams = "&numero_processo=" + encodeURIComponent(val) + "&numero=" + encodeURIComponent(val) + "&txtNumProcesso=" + encodeURIComponent(val) + "&processo=" + encodeURIComponent(val);
    const eprocUrl = "https://eproc-consulta.tjsp.jus.br/consulta_1g/externo_controlador.php?acao=tjsp@consulta_unificada_publica/consultar" + urlParams;
    const abrir = () => window.open(eprocUrl, "_blank");
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(val).then(() => {
        alert("Número " + val + " copiado para a área de transferência!\nCole-o (Ctrl+V) na página de Consulta do Tribunal, caso não preencha sozinho.");
        abrir();
      }).catch(() => abrir());
    } else {
      alert("Número " + val + ".\nCole-o (Ctrl+V) na página de Consulta do Tribunal, caso não preencha sozinho.");
      abrir();
    }
  },

  receberArquivos(files) {
    Array.from(files || []).forEach((f) => {
      if (!f) return;
      if (!this.anexos.some((x) => x.name === f.name && x.size === f.size)) this.anexos.push(f);
    });
    this.render();
  },

  ligarPopup() {
    document.querySelectorAll("[data-pc-autor]").forEach((btn) => {
      btn.addEventListener("click", () => this.setPapel(btn.getAttribute("data-pc-autor")));
    });
    const valor = document.getElementById("pc-valor");
    if (valor) valor.addEventListener("input", () => this.mascaraMoeda(valor));
    document.querySelectorAll("[data-pc-tipo]").forEach((btn) => {
      btn.addEventListener("click", () => this.setTipo(btn.getAttribute("data-pc-tipo")));
    });
    const credQ = document.getElementById("pc-credor-q");
    if (credQ) {
      this.baseCredores().catch(() => {});
      credQ.addEventListener("input", () => {
        this.credorBusca = credQ.value || "";
        this.agendarCredor();
      });
      credQ.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); this.filtrarCredorAgora(); }
      });
    }
    this.ligarHitsCredor();
    const consultar = document.getElementById("pc-consultar-proc");
    if (consultar) consultar.addEventListener("click", () => this.consultarNumero());
    const prefQ = document.getElementById("pc-pref-q");
    if (prefQ) prefQ.addEventListener("input", () => {
      this.prefBusca = prefQ.value || "";
      const hits = document.getElementById("pc-pref-hits");
      if (!hits) return;
      const q = this.fold(this.prefBusca).trim();
      const lista = this.prefeituras().filter((n) => !q || this.fold(n).indexOf(q) >= 0).slice(0, 80);
      hits.innerHTML = lista.map((n) => {
        const on = this.prefNome && this.fold(this.prefNome) === this.fold(n);
        return `<button type="button" class="pc-hit${on ? " is-on" : ""}" data-pc-pref="${this.esc(n)}">${this.esc(n)}</button>`;
      }).join("") || `<p class="cj-nota">Nenhuma prefeitura com esse nome.</p>`;
      hits.querySelectorAll("[data-pc-pref]").forEach((b) => b.addEventListener("click", () => this.escolherPrefeitura(b.getAttribute("data-pc-pref"))));
    });
    document.querySelectorAll("[data-pc-pref]").forEach((btn) => {
      btn.addEventListener("click", () => this.escolherPrefeitura(btn.getAttribute("data-pc-pref")));
    });
    const prefLivre = document.getElementById("pc-pref-livre");
    if (prefLivre) prefLivre.addEventListener("input", () => {
      this.prefNome = prefLivre.value || "";
      const nome = String(this.prefNome || "").trim();
      this.parte = nome ? { tipo: "prefeitura", id: nome, nome: nome, customerId: "", rotulo: nome } : null;
    });
    const tercNome = document.getElementById("pc-terc-nome");
    const tercDoc = document.getElementById("pc-terc-doc");
    if (tercNome) tercNome.addEventListener("input", () => { this.terceiroNome = tercNome.value || ""; });
    if (tercDoc) tercDoc.addEventListener("input", () => { this.mascaraDoc(tercDoc); this.terceiroDoc = tercDoc.value || ""; });
    const arq = document.getElementById("pc-anexos");
    const drop = document.getElementById("pc-anexo-drop");
    const arqBtn = document.getElementById("pc-anexo-btn");
    if (arqBtn && arq) arqBtn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); arq.click(); });
    if (drop && arq) drop.addEventListener("click", (e) => {
      if (e.target && e.target.closest && e.target.closest("#pc-anexo-btn")) return;
      arq.click();
    });
    if (drop) {
      drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("is-over"); });
      drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
      drop.addEventListener("drop", (e) => {
        e.preventDefault();
        drop.classList.remove("is-over");
        this.receberArquivos(e.dataTransfer && e.dataTransfer.files);
      });
    }
    if (arq) arq.addEventListener("change", () => {
      this.receberArquivos(arq.files);
      arq.value = "";
    });
    document.querySelectorAll("[data-pc-arq]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const i = Number(btn.getAttribute("data-pc-arq"));
        this.anexos.splice(i, 1);
        this.render();
      });
    });
  },

  escolherCredor(c) {
    const doc = c.cpf || c.cnpj || "";
    this.parte = {
      tipo: "credor",
      id: String(c.id || ""),
      nome: c.name || "",
      customerId: "",
      rotulo: String(c.id || "") + " - " + (c.name || "") + (doc ? " - " + doc : "")
    };
    this.render();
  },

  escolherPrefeitura(nome) {
    const n = String(nome || "").trim();
    if (!n) return;
    this.prefNome = n;
    this.parte = { tipo: "prefeitura", id: n, nome: n, customerId: "", rotulo: n };
    this.render();
  },

  normalizarCredor(raw) {
    if (!raw || typeof raw !== "object") return null;
    let src = raw;
    if (typeof raw.raw_data === "string") {
      try { src = Object.assign({}, JSON.parse(raw.raw_data), raw); } catch (e) {}
    } else if (raw.raw_data && typeof raw.raw_data === "object") {
      src = Object.assign({}, raw.raw_data, raw);
    }
    const id = src.id != null ? src.id : (src.creditorId != null ? src.creditorId : "");
    const name = String(src.name || src.nome || src.creditorName || "").trim();
    if (id === "" && !name) return null;
    const doc = String(src.cpfCnpj || src.document || "").trim();
    const docDig = doc.replace(/\D/g, "");
    return {
      id: String(id),
      name: name,
      fantasia: String(src.fantasyName || src.tradeName || src.nomeFantasia || "").trim(),
      cpf: String(src.cpf || (docDig.length === 11 ? doc : "")).trim(),
      cnpj: String(src.cnpj || (docDig.length === 14 ? doc : "")).trim()
    };
  },

  credorCombina(c, q) {
    const texto = this.fold(q).trim();
    const dig = String(q || "").replace(/\D/g, "");
    const termos = texto.split(/\s+/).filter(Boolean);
    const nome = this.fold([c.name, c.fantasia].filter(Boolean).join(" "));
    const doc = String(c.cpf || "").replace(/\D/g, "") + String(c.cnpj || "").replace(/\D/g, "");
    const nomeOk = termos.length && termos.every((t) => nome.indexOf(t) >= 0 || String(c.id) === t);
    const docOk = dig.length >= 3 && doc.indexOf(dig) >= 0;
    return nomeOk || docOk;
  },

  async lerCredoresSienge() {
    if (typeof window.siengeFetchWithRetry !== "function") return [];
    const itens = [];
    const vistos = new Set();
    const limit = 200;
    let offset = 0;
    for (let page = 0; page < 50; page++) {
      const res = await window.siengeFetchWithRetry("/creditors?limit=" + limit + "&offset=" + offset, 1);
      const lote = (res && (res.results || res.resultSet || res.data)) || [];
      if (!lote.length) break;
      lote.forEach((row) => {
        const c = this.normalizarCredor(row);
        if (!c || !c.id || vistos.has(c.id)) return;
        vistos.add(c.id);
        itens.push(c);
      });
      if (lote.length < limit) break;
      offset += limit;
    }
    return itens;
  },

  async lerCredoresFirebase() {
    const tab = this.tabelaCredores();
    if (!tab) return [];
    const itens = [];
    const vistos = new Set();
    // A coleção legada "creditors" (fallback antigo) não foi para o Supabase: só sienge_creditors.
    try {
      const linhas = await tab.listar();
      linhas.forEach((data) => {
        const c = this.normalizarCredor(data);
        if (!c || !c.id || c.id.charAt(0) === "_" || !c.name || vistos.has(c.id)) return;
        vistos.add(c.id);
        itens.push(c);
      });
    } catch (e) {}
    return itens;
  },

  baseCredores() {
    if (this._baseCredores && this._baseCredores.length) return Promise.resolve(this._baseCredores);
    if (this._baseCredoresJob) return this._baseCredoresJob;
    this._baseCredoresJob = this.lerBaseCredores().then((lista) => {
      this._baseCredores = lista || [];
      return this._baseCredores;
    }).finally(() => { this._baseCredoresJob = null; });
    return this._baseCredoresJob;
  },

  async lerBaseCredores() {
    const gravados = await this.lerCredoresFirebase();
    if (gravados.length) return gravados;
    return this.lerCredoresSienge();
  },

  ligarHitsCredor() {
    document.querySelectorAll("[data-pc-credor]").forEach((btn) => {
      btn.addEventListener("mousedown", (e) => e.preventDefault());
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-pc-credor");
        const c = (this.credorLista || []).find((x) => String(x.id) === String(id));
        if (c) this.escolherCredor(c);
      });
    });
  },

  pintarHitsCredor() {
    const box = document.getElementById("pc-credor-hits");
    if (!box) return;
    box.innerHTML = this.htmlHitsCredor();
    this.ligarHitsCredor();
  },

  agendarCredor() {
    clearTimeout(this._credorTimer);
    const q = String(this.credorBusca || "").trim();
    const dig = q.replace(/\D/g, "");
    if (q.length < 2 && dig.length < 3) {
      this.credorLista = [];
      this.credorMsg = "";
      this.pintarHitsCredor();
      return;
    }
    this._credorTimer = setTimeout(() => this.filtrarCredorAgora(), 300);
  },

  async filtrarCredorAgora() {
    clearTimeout(this._credorTimer);
    const q = String(this.credorBusca || "").trim();
    const dig = q.replace(/\D/g, "");
    if (q.length < 2 && dig.length < 3) {
      this.credorLista = [];
      this.credorMsg = "";
      this.pintarHitsCredor();
      return;
    }
    this._credorBuscaToken = (this._credorBuscaToken || 0) + 1;
    const token = this._credorBuscaToken;
    if (!(this._baseCredores && this._baseCredores.length)) {
      this.credorLista = [];
      this.credorMsg = "Carregando a base de credores…";
      this.pintarHitsCredor();
    }
    try {
      const base = await this.baseCredores();
      if (token !== this._credorBuscaToken) return;
      if (String(this.credorBusca || "").trim() !== q) return;
      const lista = base.filter((c) => this.credorCombina(c, q))
        .sort((a, b) => this.fold(a.name).localeCompare(this.fold(b.name), "pt"))
        .slice(0, 40);
      this.credorLista = lista;
      this.credorMsg = lista.length ? "" : "Nenhum credor com esse nome.";
    } catch (e) {
      if (token !== this._credorBuscaToken) return;
      this.credorLista = [];
      this.credorMsg = (e && e.message) || "Não consegui pesquisar o credor.";
    }
    this.pintarHitsCredor();
  },

  async subirAnexos(id) {
    const lista = (this.anexos || []).filter(Boolean);
    if (!lista.length) return [];
    const fc = window.firebaseCollections;
    if (!window.firebaseStorage || !fc || !fc.ref || !fc.uploadBytes || !fc.getDownloadURL) {
      throw new Error("Não consegui enviar os anexos.");
    }
    const out = [];
    for (let i = 0; i < lista.length; i++) {
      const file = lista[i];
      const safe = String(file.name || "anexo").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80) || "anexo";
      const path = "processos_contra/" + id + "/" + Date.now() + "_" + i + "_" + safe;
      const storageRef = fc.ref(window.firebaseStorage, path);
      await fc.uploadBytes(storageRef, file, { contentType: file.type || "application/octet-stream" });
      const url = await fc.getDownloadURL(storageRef);
      out.push({ name: file.name || safe, url: url, type: file.type || "", size: Number(file.size) || 0, path: path });
    }
    return out;
  },

  htmlPesquisa() {
    const optsEmp = (this.ccs || []).map((c) => {
      const sel = String(c.id) === String(this.fEmp) ? " selected" : "";
      return `<option value="${this.esc(c.id)}"${sel}>${this.esc(c.id + " - " + (c.name || ""))}</option>`;
    }).join("");
    const optsUni = (this.unidades || []).map((u) => {
      const sel = String(u.id) === String(this.fUnidade) ? " selected" : "";
      return `<option value="${this.esc(u.id)}"${sel}>${this.esc(u.name || u.id)}</option>`;
    }).join("");
    return `<div class="crm-card pc-pesq">
      <div class="crm-card-header pc-pesq-head"><h3>Pesquisar cliente</h3>
        <button type="button" class="btn btn-secondary pc-limpar" id="pcf-limpar" title="Nova busca / limpar"><i data-lucide="eraser" style="width:14px;"></i> Limpar</button></div>
      <div class="crm-card-content" style="padding-bottom:0;">
        <div class="pc-pesq-grid">
          <div class="form-group"><label>Título (Contas a Receber)</label>
            <input type="text" class="form-control" id="pcf-filter-titulo" value="${this.esc(this.fTitulo)}" autocomplete="off"></div>
          <div class="form-group"><label>Contrato</label>
            <input type="text" class="form-control" id="pcf-filter-contrato" value="${this.esc(this.fContrato)}" autocomplete="off"></div>
          <div class="form-group"><label>CPF/CNPJ</label>
            <input type="text" class="form-control" id="pcf-filter-doc" placeholder="000.000.000-00" value="${this.esc(this.fDoc)}" autocomplete="off"></div>
          <div class="form-group" style="grid-column:1 / 3;"><label>Empreendimento</label>
            <select class="form-control" id="pcf-filter-emp" style="display:none;"><option value="">Selecione...</option>${optsEmp}</select>
            <div id="pcf-emp-slot"></div></div>
          <div class="form-group"><label>Unidade</label>
            <select class="form-control" id="pcf-filter-unidade"><option value="">Escolha o empreendimento</option>${optsUni}</select></div>
          <div class="form-group" style="grid-column:1 / 2;"><label>Nome do Cliente</label>
            <div class="pc-drop"><input type="text" class="form-control" id="pcf-filter-nome" placeholder="Digite para buscar..." value="${this.esc(this.fNome)}" autocomplete="off"></div></div>
          <div class="form-group" style="grid-column:2 / 3;"><label>Telefone</label>
            <div class="pc-drop"><input type="text" class="form-control" id="pcf-filter-telefone" placeholder="Digite para buscar..." value="${this.esc(this.fTel)}" autocomplete="off"></div></div>
          <div class="form-group" style="grid-column:3 / 4;"><label>E-mail</label>
            <input type="text" class="form-control" id="pcf-filter-email" placeholder="Digite para buscar..." value="${this.esc(this.fEmail)}" autocomplete="off"></div>
        </div>
      </div>
    </div>`;
  },

  ligarPesquisa() {
    const self = this;
    const enter = (el) => {
      if (!el) return;
      el.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === "Tab") {
          if (!String(el.value || "").trim()) return;
          ev.preventDefault();
          self.pesquisar();
        }
      });
    };
    const titulo = document.getElementById("pcf-filter-titulo");
    const contrato = document.getElementById("pcf-filter-contrato");
    const doc = document.getElementById("pcf-filter-doc");
    const nome = document.getElementById("pcf-filter-nome");
    const tel = document.getElementById("pcf-filter-telefone");
    const email = document.getElementById("pcf-filter-email");
    const emp = document.getElementById("pcf-filter-emp");
    const uni = document.getElementById("pcf-filter-unidade");
    if (titulo) titulo.addEventListener("input", () => {
      titulo.value = String(titulo.value || "").replace(/\D/g, "");
      this.fTitulo = titulo.value;
      this.clienteId = "";
      this.travarFiltros();
    });
    if (contrato) contrato.addEventListener("input", () => { this.fContrato = contrato.value || ""; this.clienteId = ""; this.travarFiltros(); });
    if (doc) doc.addEventListener("input", () => { this.mascaraDoc(doc); this.fDoc = doc.value || ""; this.clienteId = ""; this.travarFiltros(); });
    if (nome) nome.addEventListener("input", () => {
      this.fNome = nome.value || "";
      this.clienteId = "";
      this.travarFiltros();
      if (typeof window.handleDynamicCustomerSearch === "function") window.handleDynamicCustomerSearch(this.fNome, "nome", "pc");
    });
    if (tel) tel.addEventListener("input", () => {
      tel.value = String(tel.value || "").replace(/\D/g, "");
      this.fTel = tel.value || "";
      this.clienteId = "";
      this.travarFiltros();
      if (typeof window.handleDynamicCustomerSearch === "function") window.handleDynamicCustomerSearch(this.fTel, "telefone", "pc");
    });
    if (email) email.addEventListener("input", () => {
      this.fEmail = email.value || "";
      this.clienteId = "";
      this.travarFiltros();
      if (typeof window.handleDynamicCustomerSearch === "function") window.handleDynamicCustomerSearch(this.fEmail, "email", "pc");
    });
    if (emp) emp.addEventListener("change", () => {
      this.fEmp = emp.value || "";
      this.fUnidade = "";
      this.unidades = [];
      this.clienteId = "";
      this.carregarUnidades(this.fEmp);
    });
    if (uni) uni.addEventListener("change", () => {
      this.fUnidade = uni.value || "";
      this.clienteId = "";
      if (this.fUnidade) this.pesquisar();
    });
    [titulo, contrato, doc, nome, tel, email].forEach(enter);
    const limpar = document.getElementById("pcf-limpar");
    if (limpar) limpar.addEventListener("click", () => this.limparBusca());
    this.travarFiltros();
    this.empPicker.render();
  },

  empEmpresa: {
    id: "pc-empresa-filter",
    open: false,
    query: "",
    bound: false,
    items() {
      return ProcessoContraApp.empresas().map((c) => ({
        id: String(c.id),
        label: String(c.id) + " - " + String(ProcessoContraApp.nomeEmpresa(c.id) || c.name || c.tradeName || "").toUpperCase()
      }));
    },
    opts() {
      return {
        id: this.id,
        label: "Empresa",
        items: this.items(),
        selectedIds: ProcessoContraApp.empresaId ? [String(ProcessoContraApp.empresaId)] : [],
        open: this.open,
        query: this.query,
        single: true,
        emptyMeansAll: false,
        emptyLabel: "Selecione",
        nouns: { singular: "empresa", plural: "empresas", noMatch: "Nenhuma empresa com esse nome." }
      };
    },
    bind() {
      if (this.bound || !window.MlEmpresaFilter) return;
      this.bound = true;
      const self = this;
      MlEmpresaFilter.bind(this.id, {
        toggleOpen() {
          self.open = !self.open;
          if (!self.open) self.query = "";
          self.render();
        },
        close() { self.open = false; self.query = ""; self.render(); },
        setQuery(q) {
          self.query = q || "";
          const list = document.getElementById(self.id + "-list");
          if (list) list.innerHTML = MlEmpresaFilter.listHtml(self.opts());
        },
        toggleId(itemId) {
          ProcessoContraApp.empresaId = String(itemId || "");
          self.open = false;
          self.query = "";
          self.render();
        }
      });
    },
    render() {
      const slot = document.getElementById("pc-emp-slot");
      if (!slot || !window.MlEmpresaFilter) return;
      this.bind();
      slot.innerHTML = MlEmpresaFilter.html(this.opts());
      if (window.lucide) lucide.createIcons();
    }
  },

  empAutor: {
    id: "pc-autor-filter",
    open: false,
    query: "",
    bound: false,
    items() {
      return ProcessoContraApp.empresas().map((c) => ({
        id: String(c.id),
        label: String(c.id) + " - " + String(ProcessoContraApp.nomeEmpresa(c.id) || c.name || c.tradeName || "").toUpperCase()
      }));
    },
    opts() {
      return {
        id: this.id,
        label: "Empresa",
        items: this.items(),
        selectedIds: ProcessoContraApp.autorEmpresaId ? [String(ProcessoContraApp.autorEmpresaId)] : [],
        open: this.open,
        query: this.query,
        single: true,
        emptyMeansAll: false,
        emptyLabel: "Selecione",
        nouns: { singular: "empresa", plural: "empresas", noMatch: "Nenhuma empresa com esse nome." }
      };
    },
    bind() {
      if (this.bound || !window.MlEmpresaFilter) return;
      this.bound = true;
      const self = this;
      MlEmpresaFilter.bind(this.id, {
        toggleOpen() {
          self.open = !self.open;
          if (!self.open) self.query = "";
          self.render();
        },
        close() { self.open = false; self.query = ""; self.render(); },
        setQuery(q) {
          self.query = q || "";
          const list = document.getElementById(self.id + "-list");
          if (list) list.innerHTML = MlEmpresaFilter.listHtml(self.opts());
        },
        toggleId(itemId) {
          ProcessoContraApp.autorEmpresaId = String(itemId || "");
          self.open = false;
          self.query = "";
          self.render();
        }
      });
    },
    render() {
      const slot = document.getElementById("pc-autor-slot");
      if (!slot || !window.MlEmpresaFilter) return;
      this.bind();
      slot.innerHTML = MlEmpresaFilter.html(this.opts());
      if (window.lucide) lucide.createIcons();
    }
  },

  empPicker: {
    id: "pcf-emp-filter",
    open: false,
    query: "",
    bound: false,
    select() { return document.getElementById("pcf-filter-emp"); },
    items() {
      const sel = this.select();
      if (!sel) return [];
      return Array.from(sel.options).filter((o) => o.value !== "").map((o) => ({ id: String(o.value), label: String(o.textContent || "").trim().toUpperCase() }));
    },
    opts() {
      const sel = this.select();
      return {
        id: this.id,
        label: "Empreendimento",
        items: this.items(),
        selectedIds: sel && sel.value ? [String(sel.value)] : [],
        open: this.open,
        query: this.query,
        single: true,
        emptyMeansAll: false,
        nouns: { singular: "empreendimento", plural: "empreendimentos", noMatch: "Nenhum empreendimento com esse nome." }
      };
    },
    bind() {
      if (this.bound || !window.MlEmpresaFilter) return;
      this.bound = true;
      const self = this;
      MlEmpresaFilter.bind(this.id, {
        toggleOpen() {
          const sel = self.select();
          if (sel && sel.disabled) return;
          self.open = !self.open;
          if (!self.open) self.query = "";
          self.render();
        },
        close() { self.open = false; self.query = ""; self.render(); },
        setQuery(q) {
          self.query = q || "";
          const list = document.getElementById(self.id + "-list");
          if (list) list.innerHTML = MlEmpresaFilter.listHtml(self.opts());
        },
        toggleId(itemId) {
          const sel = self.select();
          if (!sel) return;
          self.open = false;
          self.query = "";
          if (String(sel.value) !== String(itemId)) {
            sel.value = String(itemId);
            sel.dispatchEvent(new Event("change", { bubbles: true }));
          }
          self.render();
        }
      });
    },
    render() {
      const slot = document.getElementById("pcf-emp-slot");
      const sel = this.select();
      if (!slot || !sel || !window.MlEmpresaFilter) return;
      this.bind();
      if (sel.disabled) { this.open = false; this.query = ""; }
      slot.innerHTML = MlEmpresaFilter.html(this.opts());
      const btn = slot.querySelector(".ml-emp-filter-btn");
      if (btn) {
        btn.disabled = !!sel.disabled;
        if (!sel.value) {
          const span = btn.querySelector("span");
          if (span) span.textContent = this.items().length ? "Selecione..." : "Carregando empreendimentos...";
        }
      }
      if (window.lucide) lucide.createIcons();
    }
  },

  travarFiltros() {
    const nome = document.getElementById("pcf-filter-nome");
    const tel = document.getElementById("pcf-filter-telefone");
    const email = document.getElementById("pcf-filter-email");
    const doc = document.getElementById("pcf-filter-doc");
    const titulo = document.getElementById("pcf-filter-titulo");
    const contrato = document.getElementById("pcf-filter-contrato");
    const emp = document.getElementById("pcf-filter-emp");
    const uni = document.getElementById("pcf-filter-unidade");
    const hasNome = nome && nome.value.trim() !== "";
    const hasTel = tel && tel.value.trim() !== "";
    const hasEmail = email && email.value.trim() !== "";
    const hasDoc = doc && doc.value.trim() !== "";
    const hasTitulo = titulo && titulo.value.trim() !== "";
    const hasContrato = contrato && contrato.value.trim() !== "";
    const hasEmp = emp && emp.value !== "";
    if (nome) nome.disabled = hasTel || hasEmail || hasDoc || hasTitulo || hasContrato || hasEmp;
    if (tel) tel.disabled = hasNome || hasEmail || hasDoc || hasTitulo || hasContrato || hasEmp;
    if (email) email.disabled = hasNome || hasTel || hasDoc || hasTitulo || hasContrato || hasEmp;
    if (doc) doc.disabled = hasNome || hasTel || hasEmail || hasTitulo || hasContrato || hasEmp;
    if (titulo) titulo.disabled = hasNome || hasTel || hasEmail || hasDoc || hasContrato || hasEmp;
    if (contrato) contrato.disabled = hasNome || hasTel || hasEmail || hasDoc || hasTitulo || hasEmp;
    if (emp) emp.disabled = hasNome || hasTel || hasEmail || hasDoc || hasTitulo || hasContrato;
    if (uni) uni.disabled = !hasEmp || hasNome || hasTel || hasEmail || hasDoc || hasTitulo || hasContrato;
    this.empPicker.render();
  },

  mascaraDoc(input) {
    let v = String(input.value || "").replace(/\D/g, "");
    if (v.length <= 11) {
      v = v.replace(/(\d{3})(\d)/, "$1.$2");
      v = v.replace(/(\d{3})(\d)/, "$1.$2");
      v = v.replace(/(\d{3})(\d{1,2})$/, "$1-$2");
    } else {
      v = v.replace(/^(\d{2})(\d)/, "$1.$2");
      v = v.replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3");
      v = v.replace(/\.(\d{3})(\d)/, ".$1/$2");
      v = v.replace(/(\d{4})(\d)/, "$1-$2");
      if (v.length > 18) v = v.substring(0, 18);
    }
    input.value = v;
  },

  limparBusca() {
    this.fTitulo = "";
    this.fContrato = "";
    this.fDoc = "";
    this.fNome = "";
    this.fTel = "";
    this.fEmail = "";
    this.fEmp = "";
    this.fUnidade = "";
    this.unidades = [];
    this.clienteId = "";
    this.clienteNome = "";
    this.clienteDoc = "";
    this.fichaHtml = "";
    this.erroBusca = "";
    this.buscando = false;
    this.parte = null;
    this.tituloEmpresa = "";
    this.empPicker.open = false;
    this.empPicker.query = "";
    this.render();
  },

  async carregarEmpreendimentos() {
    if (!window.SiengeApiService || typeof SiengeApiService.getCostCenters !== "function") return;
    try {
      let ccs = await SiengeApiService.getCostCenters();
      let customFields = {};
      try { customFields = JSON.parse(localStorage.getItem("crm_centros_custo_custom") || "{}") || {}; } catch (e) {}
      if (window.EstoqueComercialApp && typeof EstoqueComercialApp.filterEmpreendimentosLikeRelacionamento === "function") {
        ccs = EstoqueComercialApp.filterEmpreendimentosLikeRelacionamento(ccs);
      } else {
        ccs = (ccs || []).filter((c) => {
          const custom = customFields[c.id] || {};
          const tipo = custom.tipo_cc || "";
          return tipo === "Loteamento Aberto" || tipo === "Loteamento Fechado" || tipo === "Incorporação";
        });
      }
      ccs.sort((a, b) => Number(a.id) - Number(b.id));
      this.ccs = ccs;
      const sel = document.getElementById("pcf-filter-emp");
      if (!sel) return;
      const keep = this.fEmp;
      sel.innerHTML = `<option value="">Selecione...</option>` + ccs.map((c) => `<option value="${this.esc(c.id)}">${this.esc(c.id + " - " + (c.name || ""))}</option>`).join("");
      if (keep) sel.value = keep;
      this.empPicker.render();
    } catch (e) {}
  },

  async carregarUnidades(cc) {
    const sel = document.getElementById("pcf-filter-unidade");
    if (!cc) {
      this.unidades = [];
      if (sel) {
        sel.innerHTML = `<option value="">Escolha o empreendimento</option>`;
        sel.disabled = true;
      }
      this.travarFiltros();
      return;
    }
    if (sel) {
      sel.innerHTML = `<option value="">Carregando unidades...</option>`;
      sel.disabled = true;
    }
    try {
      let all = [];
      let offset = 0;
      while (offset < 5000) {
        const data = await window.siengeFetchWithRetry(`/units?limit=200&offset=${offset}&enterpriseId=${encodeURIComponent(cc)}&additionalData=NONE`);
        const results = (data && data.results) || [];
        all = all.concat(results);
        if (!results.length) break;
        offset += results.length;
        if (results.length < 200) break;
      }
      all = all.filter((u) => u.commercialStock !== "T");
      all.sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "pt", { numeric: true }));
      this.unidades = all.map((u) => ({ id: u.id, name: u.name || u.id }));
      if (sel) {
        sel.innerHTML = `<option value="">Selecione uma unidade...</option>` + this.unidades.map((u) => `<option value="${this.esc(u.id)}">${this.esc(u.name)}</option>`).join("");
      }
    } catch (e) {
      this.unidades = [];
      if (sel) sel.innerHTML = `<option value="">Erro ao carregar unidades</option>`;
    }
    this.travarFiltros();
  },

  acharNoCache() {
    const cache = window.GlobalCustomerCache && GlobalCustomerCache.data;
    if (!cache) return null;
    const nome = this.fold(this.fNome).trim();
    const tel = String(this.fTel || "").replace(/\D/g, "");
    const email = this.fold(this.fEmail).trim();
    let match = null;
    if (nome) {
      const termos = nome.split(" ").filter(Boolean);
      match = cache.find((c) => termos.every((t) => this.fold(c.name).indexOf(t) >= 0));
    } else if (tel.length >= 4) {
      match = cache.find((c) => (c.phones || []).some((p) => {
        const full = String(p.areaCode || "") + String(p.number || p.phoneNumber || "");
        return full.replace(/\D/g, "").indexOf(tel) >= 0;
      }));
    } else if (email) {
      match = cache.find((c) => this.fold(c.email).indexOf(email) >= 0);
    }
    if (!match) return null;
    if (typeof window.filterCustomersToAssignedPortfolio === "function") {
      const ok = window.filterCustomersToAssignedPortfolio([match]);
      if (!ok.length) return null;
    }
    return match;
  },

  async resolverCliente() {
    const titulo = String(this.fTitulo || "").replace(/\D/g, "");
    const contrato = String(this.fContrato || "").trim();
    const doc = String(this.fDoc || "").replace(/\D/g, "");
    const get = window.relSiengeGet;
    this.tituloEmpresa = "";
    if (titulo) {
      let bill = null;
      try { bill = await get("/accounts-receivable/receivable-bills/" + encodeURIComponent(titulo)); }
      catch (e) { bill = typeof window.relFindTituloLocal === "function" ? window.relFindTituloLocal(titulo) : null; }
      if (!bill) throw new Error("Título não encontrado.");
      const tipo = String(bill.documentId || "").trim().toUpperCase();
      if (tipo && tipo !== "CT" && tipo !== "CTCV") throw new Error("O título " + titulo + " não é de venda.");
      if (!bill.customerId) throw new Error("O título não tem cliente.");
      const company = String(bill.companyId || bill.debtorId || "").replace(/\D/g, "");
      this.tituloEmpresa = company;
      if (company) this.empresaId = company;
      return String(bill.customerId);
    }
    if (contrato) {
      const c = await window.findSalesContractExact(contrato, get);
      if (!c) throw new Error("Contrato não encontrado.");
      const id = c.customerId || (c.customer && c.customer.id) || (c.customers && c.customers[0] && (c.customers[0].id || c.customers[0].customerId));
      if (!id) throw new Error("O contrato não tem cliente.");
      return String(id);
    }
    if (doc && !(this.clienteId && this.clienteDoc && doc === String(this.clienteDoc).replace(/\D/g, ""))) {
      const param = doc.length === 14 ? "cnpj=" + doc : "cpf=" + doc;
      const data = await get("/customers?" + param);
      const lista = (data && data.results) || [];
      if (!lista.length) throw new Error("CPF/CNPJ não encontrado.");
      return String(lista[0].id);
    }
    if (this.clienteId) return String(this.clienteId);
    if (this.fEmp && this.fUnidade) {
      const uni = document.getElementById("pcf-filter-unidade");
      const nomeUni = uni && uni.selectedIndex >= 0 ? uni.options[uni.selectedIndex].text.trim() : "";
      let customerId = "";
      try {
        const uData = await get("/units?enterpriseId=" + encodeURIComponent(this.fEmp) + "&name=" + encodeURIComponent(nomeUni));
        const uObj = ((uData && uData.results) || []).find((u) => String(u.id) === String(this.fUnidade));
        if (uObj && uObj.contractId) {
          const ct = await get("/sales-contracts/" + encodeURIComponent(uObj.contractId));
          customerId = ct && (ct.customerId || (ct.customer && ct.customer.id));
        }
      } catch (e) {}
      if (!customerId) {
        const direct = await get("/sales-contracts?enterpriseId=" + encodeURIComponent(this.fEmp) + "&unitId=" + encodeURIComponent(this.fUnidade));
        const lista = ((direct && direct.results) || []).filter((c) => String(c.unitId) === String(this.fUnidade));
        const ct = lista[0];
        customerId = ct && (ct.customerId || (ct.customer && ct.customer.id));
      }
      if (!customerId) throw new Error("Não há cliente nesta unidade.");
      return String(customerId);
    }
    const match = this.acharNoCache();
    if (match) {
      this.clienteId = match.id;
      this.clienteNome = match.name;
      this.clienteDoc = match.cpf || match.cnpj || match.cpfCnpj || "";
      return String(match.id);
    }
    if (String(this.fNome || "").trim() || String(this.fTel || "").replace(/\D/g, "") || String(this.fEmail || "").trim()) {
      throw new Error("Cliente não encontrado.");
    }
    throw new Error("Preencha um campo para pesquisar.");
  },

  docMascara(val) {
    const d = String(val || "").replace(/\D/g, "");
    if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
    if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
    return d || "Não informado";
  },

  htmlFicha(c) {
    const nome = this.esc(c.name || "");
    const docBruto = c.cpfCnpj || c.cpf || c.cnpj || this.clienteDoc || "";
    const doc = this.docMascara(docBruto);
    const docLabel = String(docBruto).replace(/\D/g, "").length > 11 ? "CNPJ" : "CPF";
    let age = "Não informado";
    const nasc = c.birthDate || "";
    if (String(docBruto).replace(/\D/g, "").length > 11) age = "Não se aplica";
    else if (nasc && nasc !== "1980-01-01") {
      const birth = new Date(nasc + "T12:00:00");
      if (!isNaN(birth.getTime())) {
        const today = new Date();
        let diff = today.getFullYear() - birth.getFullYear();
        const m = today.getMonth() - birth.getMonth();
        if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) diff--;
        age = diff + " anos";
      }
    }
    const prof = this.esc(c.profession || c.occupation || "N/D");
    const email = c.email && c.email !== "N/D" ? String(c.email) : "";
    let addr = "Não informado";
    let addrLabel = "Endereço";
    let addrIcon = "home";
    if (c.addresses && c.addresses.length) {
      const a = c.addresses[0];
      const comercial = a.type === 2 || String(a.typeDescription || a.type || "").toUpperCase().indexOf("COM") >= 0;
      addrIcon = comercial ? "building" : "home";
      addrLabel = comercial ? "Endereço Comercial" : "Endereço Residencial";
      const street = a.street || a.streetName || "";
      const num = a.number ? ", " + a.number : "";
      const compl = a.complement ? " - " + a.complement : "";
      const neigh = a.neighborhood ? ", " + a.neighborhood : "";
      const city = a.cityName || a.city || "";
      const state = a.stateName || a.state || "";
      const zip = (a.postalCode || a.zipCode) ? " - CEP: " + (a.postalCode || a.zipCode) : "";
      addr = street + num + compl + neigh + ", " + city + "/" + state + zip;
    } else if (c.address && c.address !== "N/D") addr = c.address;
    const fones = [];
    (c.phones || []).forEach((p) => {
      const ddd = String(p.areaCode || "").replace(/\D/g, "");
      const num = String(p.number || p.phoneNumber || "").replace(/\D/g, "");
      const full = ddd + num;
      let formatted = full;
      if (full.length === 11) formatted = "(" + full.slice(0, 2) + ") " + full.slice(2, 7) + "-" + full.slice(7);
      else if (full.length === 10) formatted = "(" + full.slice(0, 2) + ") " + full.slice(2, 6) + "-" + full.slice(6);
      if (!formatted || fones.some((x) => x.formatted === formatted)) return;
      fones.push({ formatted: formatted, raw: full, principal: p.main === true || String(p.type || "").toUpperCase() === "MAIN" });
    });
    if (fones.length && !fones.some((p) => p.principal)) fones[0].principal = true;
    const foneHtml = fones.length ? fones.map((p) => `<div style="display:flex;align-items:center;gap:8px;">
        <i data-lucide="phone" style="width:15px;height:15px;color:var(--color-primary);"></i>
        <span style="font-size:0.95rem;color:#1e293b;font-weight:500;">${this.esc(p.formatted)}</span>
        ${p.principal ? `<span class="badge badge-success" style="font-size:0.6rem;padding:2px 6px;text-transform:none;">Principal</span>` : ""}
        <button type="button" onclick="copyToClipboard('${p.raw}', this)" style="background:none;border:none;padding:4px;cursor:pointer;" title="Copiar número"><i data-lucide="copy" style="width:14px;height:14px;color:var(--color-primary);"></i></button>
      </div>`).join("") : `<span style="font-size:0.95rem;color:#1e293b;">Não informado</span>`;
    const docDig = String(docBruto).replace(/\D/g, "");
    return `<div class="cessao-customer-grid">
      <div class="cessao-customer-field cessao-customer-field--wide"><span class="cessao-lbl">Nome</span><span class="cessao-val">${nome}</span></div>
      <div class="cessao-customer-field"><span class="cessao-lbl">${docLabel}</span><span class="cessao-val" style="display:flex;align-items:center;gap:8px;">${this.esc(doc)}
        ${docDig ? `<button type="button" onclick="copyToClipboard('${docDig}', this)" style="background:none;border:none;padding:4px;cursor:pointer;" title="Copiar Documento"><i data-lucide="copy" style="width:14px;height:14px;color:var(--color-primary);"></i></button>` : ""}
      </span></div>
      <div class="cessao-customer-field"><span class="cessao-lbl">Idade</span><span class="cessao-val" style="display:flex;align-items:center;gap:8px;"><i data-lucide="calendar" style="width:15px;height:15px;color:var(--color-primary);"></i> ${this.esc(age)}</span></div>
      <div class="cessao-customer-field"><span class="cessao-lbl">Profissão</span><span class="cessao-val" style="display:flex;align-items:center;gap:8px;"><i data-lucide="briefcase" style="width:15px;height:15px;color:var(--color-primary);"></i> ${prof}</span></div>
      <div class="cessao-customer-field"><span class="cessao-lbl">Telefones</span>${foneHtml}</div>
      <div class="cessao-customer-field cessao-customer-field--wide"><span class="cessao-lbl">E-mail</span><span class="cessao-val" style="display:flex;align-items:center;gap:8px;"><i data-lucide="mail" style="width:15px;height:15px;color:var(--color-primary);"></i> ${this.esc(email || "Não informado")}</span></div>
      <div class="cessao-customer-field cessao-customer-field--full"><span class="cessao-lbl">${this.esc(addrLabel)}</span><span class="cessao-val" style="display:flex;align-items:flex-start;gap:8px;"><i data-lucide="${addrIcon}" style="width:15px;height:15px;color:var(--color-primary);margin-top:2px;"></i> ${this.esc(addr)}</span></div>
    </div>`;
  },

  async pesquisar() {
    const ler = (id) => { const el = document.getElementById(id); return el ? (el.value || "") : ""; };
    if (document.getElementById("pcf-filter-titulo")) {
      this.fTitulo = ler("pcf-filter-titulo");
      this.fContrato = ler("pcf-filter-contrato");
      this.fDoc = ler("pcf-filter-doc");
      this.fNome = ler("pcf-filter-nome");
      this.fTel = ler("pcf-filter-telefone");
      this.fEmail = ler("pcf-filter-email");
      const emp = document.getElementById("pcf-filter-emp");
      const uni = document.getElementById("pcf-filter-unidade");
      if (emp) this.fEmp = emp.value || "";
      if (uni) this.fUnidade = uni.value || "";
    }
    const token = (this._buscaToken = (this._buscaToken || 0) + 1);
    this.buscando = true;
    this.erroBusca = "";
    this.fichaHtml = "";
    this.parte = null;
    this.render();
    try {
      const id = await this.resolverCliente();
      if (token !== this._buscaToken) return;
      const api = window.SiengeApiService;
      const full = api && typeof api.getCustomer === "function" ? await api.getCustomer(id) : null;
      if (token !== this._buscaToken) return;
      if (!full) throw new Error("Não encontrei o cadastro deste cliente.");
      const doc = full.cpfCnpj || full.cpf || full.cnpj || this.clienteDoc || "";
      const docFmt = this.docMascara(doc);
      this.clienteId = String(full.id || id);
      this.clienteNome = full.name || this.clienteNome || "";
      this.clienteDoc = doc;
      this.parte = {
        tipo: "cliente",
        id: this.clienteId,
        nome: this.clienteNome,
        customerId: this.clienteId,
        rotulo: this.clienteId + " - " + this.clienteNome + (docFmt && docFmt !== "Não informado" ? " - " + docFmt : "")
      };
      this.fichaHtml = this.htmlFicha(full);
      this.buscando = false;
    } catch (e) {
      if (token !== this._buscaToken) return;
      this.buscando = false;
      this.erroBusca = (e && e.message) || "Não consegui pesquisar o cliente.";
    }
    this.render();
  },

  async carregar() {
    const D = this.dados();
    const box = document.getElementById("pc-lista");
    if (!D) {
      if (box) box.innerHTML = `<p class="cj-nota">Não consegui ler os processos: o banco de dados não está disponível.</p>`;
      return;
    }
    try {
      const itens = await D.tabela("processos_contra").listar();
      itens.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
      this.itens = itens;
      this.sincronizarFila();
      this.carregarTitulos();
    } catch (e) {
      if (box) box.innerHTML = `<p class="cj-nota">Não consegui ler os processos: ${this.esc((e && e.message) || e)}</p>`;
      return;
    }
    // Fora do formulário, redesenha tudo (contador da aba e ficha aberta); no formulário, só a lista.
    if (!this.popup) this.render();
    else this.pintarLista();
  },

  // 12/12/2026: títulos a receber (CT) do cliente autor ou réu, pelo estoque comercial, para a lista de processos.
  titulosCli: {},
  async carregarTitulos() {
    const ids = [...new Set((this.itens || []).map((x) => String(x.customerId || "").replace(/\D/g, "")).filter((x) => x && !(x in this.titulosCli)))];
    if (!ids.length || !window.sb) return;
    try {
      const r = await window.sb.from("estoque_comercial").select("receivable_bill_id, customer_id, name").in("customer_id", ids).limit(1000);
      if (r.error) throw r.error;
      ids.forEach((id) => { this.titulosCli[id] = []; });
      (r.data || []).forEach((x) => { const k = String(x.customer_id); if (this.titulosCli[k] && x.receivable_bill_id) this.titulosCli[k].push({ t: String(x.receivable_bill_id), u: x.name || "" }); });
      this.pintarLista();
      // 29/12/2026: cliente sem lote no estoque (título distratado ou cancelado): busca os títulos de venda no Sienge,
      // para o processo continuar ligado ao título antigo.
      const sem = ids.filter((id) => !this.titulosCli[id].length);
      if (sem.length && typeof window.relSiengeGet === "function") {
        for (const id of sem.slice(0, 30)) {
          try {
            const rb = await window.relSiengeGet("/accounts-receivable/receivable-bills?customerId=" + encodeURIComponent(id) + "&limit=200");
            const L = ((rb && rb.results) || (Array.isArray(rb) ? rb : [])).filter((b) => ["CT", "CTCV"].includes(String(b.documentId || "").trim().toUpperCase()));
            this.titulosCli[id] = L.map((b) => ({ t: String(b.id || b.receivableBillId || ""), u: String(b.unityName || b.unitName || "").trim(), distratado: true })).filter((x) => x.t);
          } catch (e) { /* sem Sienge: fica sem título */ }
        }
        this.pintarLista();
      }
    } catch (e) { console.warn("[Processos] títulos", e); }
  },
  /** 15/12/2026: títulos do cliente (o do processo primeiro) com a unidade de cada um, para as colunas Título e Unidade. */
  tituloLista(item) {
    const prop = String(item.titulo || item.tituloImportado || "").replace(/\D/g, "");
    const L = (this.titulosCli[String(item.customerId || "").replace(/\D/g, "")] || []).slice();
    if (prop && !L.some((x) => x.t === prop)) L.unshift({ t: prop, u: "" });
    if (prop) L.sort((a, b) => (b.t === prop) - (a.t === prop));
    return L;
  },
  /** 15/12/2026: quando o autor da causa não é o cliente do título, diz quem é o cliente e a relação entre os dois. */
  divergenciaAutor(item) {
    if (item.poloEmpresa === "autor" || item.autorTipo === "empresa") return null;
    const cliente = String(item.parteNome || "").trim();
    const autor = String(item.autorNome || "").replace(/^\d+\s*-\s*/, "").trim();
    if (!cliente || !autor) return null;
    const rel = { conjuge: "cônjuge do cliente", secundario: "comprador secundário do contrato" }[item.autorVinculo || ""] || "";
    const p1 = this.fold(autor).split(/\s+/)[0] || "";
    const igual = this.fold(cliente) === this.fold(autor) || (!item.autorVinculo && p1 && this.fold(cliente).indexOf(p1) >= 0);
    if (igual && !rel) return null;
    return { cliente, relacao: rel };
  },
  tituloTxt(item) {
    const prop = String(item.titulo || item.tituloImportado || "").replace(/\D/g, "");
    const L = (this.titulosCli[String(item.customerId || "").replace(/\D/g, "")] || []).slice();
    if (prop && !L.some((x) => x.t === prop)) L.unshift({ t: prop, u: "" });
    if (prop) L.sort((a, b) => (b.t === prop) - (a.t === prop));
    return L.slice(0, 3).map((x) => x.t + (x.u ? " (" + x.u + ")" : "")).join(" · ") + (L.length > 3 ? " +" + (L.length - 3) : "");
  },

  pintarLista() {
    const box = document.getElementById("pc-lista");
    if (!box) return;
    const edita = this.podeEditar();
    if (!this.itens.length) {
      box.innerHTML = `<div class="cc-scroll"><table class="cc-table"><tbody><tr><td class="cj-vazio">Nenhum processo aberto.</td></tr></tbody></table></div>`;
      return;
    }
    const q = this.fold(this.filtro).trim();
    const visiveis = !q ? this.itens : this.itens.filter((item) => {
      const lados = this.nomesPartes(item);
      const blob = this.fold((item.processo || "") + " " + (item.motivo || "") + " " + lados.autor + " " + lados.reu + " " + (item.parteNome || "") + " " + this.tituloLista(item).map((x) => x.t + " " + x.u).join(" "));
      return blob.indexOf(q) >= 0;
    });
    if (!visiveis.length) {
      box.innerHTML = `<div class="cc-scroll"><table class="cc-table"><tbody><tr><td class="cj-vazio">Nenhum processo com esse número ou motivo.</td></tr></tbody></table></div>`;
      return;
    }
    // Esteira (01/12/2026): em andamento primeiro, vencidos no topo; clicar na linha abre a ficha do processo.
    const ordenados = visiveis.slice().sort((a, b) => {
      const ea = this.encerrado(a) ? 1 : 0;
      const eb = this.encerrado(b) ? 1 : 0;
      if (ea !== eb) return ea - eb;
      const va = this.etapaInfo(a).vencida ? 0 : 1;
      const vb = this.etapaInfo(b).vencida ? 0 : 1;
      if (va !== vb) return va - vb;
      return String(b.atualizadoEm || b.createdAt || "").localeCompare(String(a.atualizadoEm || a.createdAt || ""));
    });
    const nVenc = ordenados.filter((it) => !this.encerrado(it) && this.etapaInfo(it).vencida).length;
    const nAnd = ordenados.filter((it) => !this.encerrado(it)).length;
    const linhas = ordenados.map((item) => {
      const info = this.etapaInfo(item);
      const fim = this.encerrado(item);
      const acao = edita
        ? `<button type="button" class="tvig-ico is-danger" title="Excluir" data-pc-del="${this.esc(item.id)}"><i data-lucide="trash-2" style="width:15px;height:15px;"></i></button>`
        : "";
      const lados = this.nomesPartes(item);
      // 17/12/2026 (Israel): cada linha numa altura só; o texto que não cabe vira "…" e aparece inteiro ao passar o mouse.
      const etapaNome = info.etapa ? (info.pos ? info.pos + ". " : "") + (info.etapa.nome || "") : "";
      const etapaTxt = fim ? `<span class="pc-chip is-fim">Encerrado</span>`
        : (info.etapa ? `<div class="pc-1lf"><span class="pc-1l" title="${this.esc(etapaNome)}">${this.esc(etapaNome)}</span>${info.vencida ? `<span class="pc-chip is-venc">VENCIDA</span>` : ""}</div>` : `<span style="color:#94a3b8;">Fluxo sem etapas</span>`);
      const tits = this.tituloLista(item);
      const div = this.divergenciaAutor(item);
      // 29/12/2026 (Israel): nada quebra linha; o aviso de cliente diferente vira um selo com o texto ao passar o mouse.
      const divTxt = div ? "Cliente do título: " + div.cliente + " · " + (div.relacao ? "autor é " + div.relacao : "relação não identificada") : "";
      const divHtml = div ? `<span class="pc-chip pc-rel-chip${div.relacao ? "" : " is-sem"}" title="${this.esc(divTxt)}">CLIENTE ≠</span>` : "";
      return `<tr class="pc-linha${info.vencida && !fim ? " is-venc" : ""}" data-pc-abrir="${this.esc(item.id)}" title="Abrir o processo">
        <td><div class="pc-1lf"><strong class="pc-1l" title="${this.esc(lados.autor)}">${this.esc(lados.autor)}</strong>${item.origem === "importacao" ? `<span class="pc-chip is-imp" title="Aberto pela importação de planilha (sem PDF)">IMPORTADO</span>` : ""}${divHtml}</div></td>
        <td><span class="pc-1l" title="${this.esc(lados.reu)}">${this.esc(lados.reu)}</span></td>
        <td>${tits.length ? `<span class="pc-1l pc-tit" title="${this.esc(tits.map((x) => x.t + (x.u ? " (" + x.u + ")" : "") + (x.distratado ? " · distratado" : "")).join("\n"))}">${this.esc(tits[0].t)}${tits[0].distratado ? ' <small style="color:#b45309">distr.</small>' : ""}${tits.length > 1 ? ` <small style="color:#64748b">+${tits.length - 1}</small>` : ""}</span>` : `<span style="color:#94a3b8">—</span>`}</td>
        <td>${tits.length ? `<span class="pc-1l" title="${this.esc(tits.map((x) => x.u || "—").join("\n"))}">${this.esc(tits.find((x) => x.u) ? tits.find((x) => x.u).u : "—")}${tits.length > 1 ? ` <small style="color:#64748b">+${tits.length - 1}</small>` : ""}</span>` : `<span style="color:#94a3b8">—</span>`}</td>
        <td class="pc-num">${this.esc(this.formatarProcesso(item.processo) || item.processo || "—")}</td>
        <td><span class="pc-1l" title="${this.esc(this.nomeMotivoItem(item))}">${this.esc(this.nomeMotivoItem(item))}</span></td>
        <td>${etapaTxt}</td>
        <td title="Atualizado em ${this.esc(this.dataBr(item.atualizadoEm || item.createdAt))}">${info.limite && !fim ? this.esc(this.dataBr(info.limite)) : "—"}</td>
        <td class="is-right">${this.esc(this.money(item.valorCausa))}</td>
        <td class="is-center">${acao}</td>
      </tr>`;
    }).join("");
    box.innerHTML = `<div class="crm-card" style="padding:0;overflow:clip;">
      <div class="pc-esteira-head"><h3>Processos em andamento</h3><span>${nAnd} em andamento${nVenc ? ` · <b style="color:#b91c1c;">${nVenc} vencido(s)</b>` : ""}</span></div>
      <div style="border:0;border-radius:0;"><table class="cc-table pc-est">
      <colgroup><col style="width:19%"><col style="width:14%"><col style="width:64px"><col style="width:84px"><col style="width:12%"><col style="width:13%"><col><col style="width:90px"><col style="width:118px">${edita ? `<col style="width:44px">` : `<col style="width:0">`}</colgroup>
      <thead><tr><th>Autor</th><th>Réu</th><th>Título</th><th>Unidade</th><th>Processo</th><th>Motivo</th><th>Etapa</th><th>Prazo</th><th class="is-right" title="Valor da causa">Valor</th><th class="is-center">${edita ? "" : ""}</th></tr></thead>
      <tbody>${linhas}</tbody>
    </table></div></div>`;
    box.querySelectorAll("[data-pc-del]").forEach((btn) => {
      btn.addEventListener("click", (ev) => { ev.stopPropagation(); this.excluir(btn.getAttribute("data-pc-del")); });
    });
    box.querySelectorAll("[data-pc-abrir]").forEach((tr) => {
      tr.addEventListener("click", () => this.abrirProcesso(tr.getAttribute("data-pc-abrir")));
    });
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  },

  // ---------- Esteira e ficha do processo (01/12/2026) ----------
  dataBr(iso) {
    const s = String(iso || "").slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.split("-").reverse().join("/") : "—";
  },

  encerrado(item) {
    return !!item && (item.status === "encerrado" || !!item.encerradoEm);
  },

  /** 11/12/2026: etapas do fluxo (motivo). Só as etapas raiz contam no avanço; as filhas e netas vêm em `subs`
   * (sub-etapas, na ordem do cadastro). Itens presos a uma etapa que não existe neste fluxo (sobras copiadas de
   * outro fluxo) ficam de fora: antes eles iam para o fim da lista e o processo mostrava 22 etapas em vez de 6. */
  etapasDoFluxo(fluxoId) {
    const app = window.FluxosProcesso;
    const fluxo = ((app && app.state && app.state.fluxos) || []).find((f) => String(f.id) === String(fluxoId));
    const lista = (fluxo && Array.isArray(fluxo.etapas)) ? fluxo.etapas.filter((e) => e && e.id) : [];
    if (!lista.length) return [];
    const ids = new Set(lista.map((e) => String(e.id)));
    const filhos = {};
    lista.forEach((e, i) => {
      const temPai = e.parentId != null && String(e.parentId) !== "" && String(e.parentId) !== String(e.id);
      if (temPai && !ids.has(String(e.parentId))) return; // órfã: o pai é de outro fluxo
      const pai = temPai ? String(e.parentId) : "";
      (filhos[pai] = filhos[pai] || []).push({ e, i });
    });
    Object.keys(filhos).forEach((k) => filhos[k].sort((a, b) => (Number(a.e.order) || 0) - (Number(b.e.order) || 0) || a.i - b.i));
    const vistos = new Set();
    const descendentes = (pai, nivel, out) => {
      (filhos[pai] || []).forEach(({ e }) => {
        if (vistos.has(String(e.id))) return;
        vistos.add(String(e.id));
        out.push(Object.assign({}, e, { nivel }));
        descendentes(String(e.id), nivel + 1, out);
      });
      return out;
    };
    return (filhos[""] || []).map(({ e }) => {
      vistos.add(String(e.id));
      return Object.assign({}, e, { subs: descendentes(String(e.id), 1, []) });
    });
  },

  /** Nome de qualquer etapa do fluxo pelo id (para o histórico de processos antigos). */
  nomeEtapa(item, id) {
    const app = window.FluxosProcesso;
    const fluxo = ((app && app.state && app.state.fluxos) || []).find((f) => String(f.id) === String(item && item.motivoId));
    const e = ((fluxo && fluxo.etapas) || []).find((x) => x && String(x.id) === String(id));
    return e ? (e.nome || "Etapa") : (id === "processo" ? "Processo" : "Etapa");
  },

  somarDias(iso, dias) {
    const d = new Date(String(iso || "").slice(0, 10) + "T12:00:00");
    if (isNaN(d.getTime())) return "";
    d.setDate(d.getDate() + (Number(dias) || 0));
    return d.toISOString().slice(0, 10);
  },

  /** Etapa atual, posição, prazo (início da etapa + dias) e se venceu. */
  etapaInfo(item) {
    const etapas = this.etapasDoFluxo(item && item.motivoId);
    const atualId = String(item && item.etapaAtualId || "");
    let idx = etapas.findIndex((e) => String(e.id) === atualId);
    // Processos abertos antes de 11/12/2026: a etapa atual podia ser uma sub-etapa (vale a etapa acima dela) ou uma
    // etapa de outro fluxo (vale a primeira etapa ainda não concluída).
    if (idx < 0 && atualId) idx = etapas.findIndex((e) => (e.subs || []).some((x) => String(x.id) === atualId));
    if (idx < 0 && etapas.length && !this.encerrado(item)) {
      const feitas = (item && item.etapasConcluidas) || {};
      idx = etapas.findIndex((e) => !feitas[e.id]);
      if (idx < 0) idx = etapas.length - 1;
    }
    const etapa = idx >= 0 ? etapas[idx] : null;
    const inicio = (item && (item.etapaInicioEm || item.createdAt)) || "";
    const dias = etapa ? Number(etapa.dias) || 0 : 0;
    const limite = etapa && dias > 0 && inicio ? this.somarDias(inicio, dias) : "";
    const hoje = new Date().toISOString().slice(0, 10);
    return { etapas, idx, etapa, pos: idx >= 0 ? idx + 1 : 0, limite, vencida: !!(limite && limite < hoje) };
  },

  abrirProcesso(id) {
    this.abertoId = String(id || "");
    this.aba = "andamento";
    this.popup = false;
    this.render();
    const box = document.querySelector(".pc-page");
    if (box && box.scrollIntoView) box.scrollIntoView({ block: "start" });
  },

  usuario() {
    const u = (window.AppState && window.AppState.currentUser) || {};
    return u.name || u.nome || u.email || "";
  },

  iniciais(nome) {
    const p = String(nome || "?").trim().split(/\s+/).filter(Boolean);
    return ((p[0] || "?")[0] + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase();
  },

  notasDe(item, etapaId) {
    const n = item && item.notas && item.notas[etapaId];
    return Array.isArray(n) ? n : [];
  },

  htmlArquivo(a, remover) {
    const nome = this.esc(a && a.name ? a.name : "Anexo");
    const tam = a && a.size ? ` <small>${this.esc(this.tamanhoArquivo(a.size))}</small>` : "";
    const corpo = `<i data-lucide="paperclip"></i> <span>${nome}</span>${tam}`;
    return a && a.url ? `<a class="pc-arq" href="${this.esc(a.url)}" target="_blank" rel="noopener">${corpo}</a>`
      : `<span class="pc-arq">${corpo}${remover != null ? ` <button type="button" class="pc-arq-x" data-pc-arq-x="${this.esc(remover)}" title="Tirar"><span class="ico-lixeira" aria-hidden="true"></span></button>` : ""}</span>`;
  },

  // 23/12/2026: a nota pode ser editada ou excluída pelo autor até 24 h depois de incluída.
  // Depois disso só cabe errata: o texto antigo fica tachado e a correção entra como nova nota.
  NOTA_PRAZO_MS: 24 * 60 * 60 * 1000,
  limiteNota(n) {
    const t = new Date((n && n.em) || "").getTime();
    return isNaN(t) ? "" : new Date(t + this.NOTA_PRAZO_MS).toISOString();
  },
  podeMexerNota(n) {
    if (!n || n.errata || !this.podeEditar()) return false;
    const t = new Date(n.em || "").getTime();
    if (isNaN(t) || Date.now() - t > this.NOTA_PRAZO_MS) return false;
    const u = (window.AppState && window.AppState.currentUser) || {};
    const email = String(u.email || "").toLowerCase();
    if (n.porEmail && email) return String(n.porEmail).toLowerCase() === email;
    return !!n.por && n.por === this.usuario();
  },

  async acaoNota(acao, ref) {
    const i = ref.lastIndexOf("|");
    const etapaId = ref.slice(0, i), notaId = ref.slice(i + 1);
    const item = (this.itens || []).find((it) => String(it.id) === String(this.abertoId));
    if (!item) return;
    const lista = this.notasDe(item, etapaId);
    const n = lista.find((x) => String(x.id) === notaId);
    if (!n) return;
    const chave = etapaId + "|" + notaId;
    this.notaEdit = this.notaEdit || {};
    if (acao === "cancelar") { delete this.notaEdit[chave]; this.render(); return; }
    if (acao === "editar" || acao === "errata") { this.notaEdit[chave] = { tipo: acao, texto: null }; this.render(); return; }
    if (this.salvandoNota) return;
    const gravar = async (novaLista, msgErro) => {
      this.salvandoNota = etapaId;
      try {
        const notas = Object.assign({}, item.notas || {});
        notas[etapaId] = novaLista;
        await this.gravarItem(item, { notas });
        delete this.notaEdit[chave];
        return true;
      } catch (e) {
        alert(msgErro + ((e && e.message) || e));
        return false;
      } finally {
        this.salvandoNota = "";
        this.render();
      }
    };
    if (acao === "excluir") {
      if (!this.podeMexerNota(n)) { alert("Passadas 24 h a nota não pode mais ser excluída. Use Errata."); this.render(); return; }
      const pergunta = "Excluir esta nota? Esta ação não pode ser desfeita.";
      const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm(pergunta) : confirm(pergunta);
      if (!ok) return;
      await gravar(lista.filter((x) => x !== n), "Não consegui excluir a nota: ");
      return;
    }
    const modo = this.notaEdit[chave] || {};
    const texto = String(modo.texto != null ? modo.texto : (acao === "salvar-edicao" ? n.texto || "" : "")).trim();
    if (acao === "salvar-edicao") {
      if (!this.podeMexerNota(n)) { alert("Passadas 24 h a nota não pode mais ser editada. Use Errata."); delete this.notaEdit[chave]; this.render(); return; }
      if (!texto && !(n.anexos || []).length) { alert("A nota ficaria vazia. Para tirar a nota, use Excluir."); return; }
      const agora = new Date().toISOString();
      await gravar(lista.map((x) => (x === n ? Object.assign({}, x, { texto, editadaEm: agora, editadaPor: this.usuario() }) : x)), "Não consegui salvar a edição: ");
      return;
    }
    if (acao === "salvar-errata") {
      if (!texto) { alert("Escreva a correção da nota."); return; }
      if (n.errata) { delete this.notaEdit[chave]; this.render(); return; }
      const u = (window.AppState && window.AppState.currentUser) || {};
      const agora = new Date().toISOString();
      const nova = { id: "n" + Date.now(), texto, em: agora, por: this.usuario(), porEmail: String(u.email || "").toLowerCase(), anexos: [], errataDe: n.id };
      const novaLista = lista.map((x) => (x === n ? Object.assign({}, x, { errata: { em: agora, por: this.usuario(), notaId: nova.id } }) : x)).concat([nova]);
      await gravar(novaLista, "Não consegui registrar a errata: ");
    }
  },

  /** Bloco de notas internas de uma etapa ou sub-etapa (texto, anexos, autor e data). */
  notasHtml(item, etapaId, editavel) {
    const notas = this.notasDe(item, etapaId).slice().sort((a, b) => String(b.em || "").localeCompare(String(a.em || "")));
    this.notaArqs = this.notaArqs || {};
    this.notaTxt = this.notaTxt || {};
    const pend = this.notaArqs[etapaId] || [];
    const k = this.esc(etapaId);
    this.notaEdit = this.notaEdit || {};
    const porId = {};
    notas.forEach((n) => { porId[n.id] = n; });
    const lista = notas.map((n) => {
      const nid = this.esc(n.id || "");
      const ref = k + "|" + nid;
      const modo = this.notaEdit[etapaId + "|" + n.id];
      const mexe = editavel && this.podeMexerNota(n);
      const errata = editavel && !mexe && !n.errata && !n.errataDe && this.podeEditar();
      const acoes = modo ? "" : (mexe
        ? `<button type="button" class="pc-nota-acao" data-pc-nota-acao="editar" data-pc-nota-ref="${ref}" title="Pode editar até ${this.esc(this.quando(this.limiteNota(n)))}"><i data-lucide="pencil"></i> Editar</button>
           <button type="button" class="pc-nota-acao is-del" data-pc-nota-acao="excluir" data-pc-nota-ref="${ref}" title="Pode excluir até ${this.esc(this.quando(this.limiteNota(n)))}"><i data-lucide="trash-2"></i> Excluir</button>`
        : (errata ? `<button type="button" class="pc-nota-acao" data-pc-nota-acao="errata" data-pc-nota-ref="${ref}" title="Passadas 24 h a nota não pode ser editada: a errata deixa o texto antigo tachado e registra a correção."><i data-lucide="file-pen-line"></i> Errata</button>` : ""));
      const orig = n.errataDe && porId[n.errataDe];
      const selos = (n.errataDe ? `<span class="pc-nota-selo is-errata">Errata</span>` : "")
        + (n.errata ? `<span class="pc-nota-selo is-corrigida">Corrigida por errata em ${this.esc(this.quando(n.errata.em))} · ${this.esc(n.errata.por || "")}</span>` : "")
        + (n.editadaEm ? `<span class="pc-nota-selo">editada</span>` : "");
      let corpo;
      if (modo) {
        const val = modo.tipo === "editar" ? (modo.texto != null ? modo.texto : n.texto || "") : (modo.texto || "");
        corpo = `<textarea class="form-control pc-nota-txt" rows="3" data-pc-nota-edit="${ref}" placeholder="${modo.tipo === "errata" ? "Escreva a correção desta nota..." : ""}">${this.esc(val)}</textarea>
          <div class="pc-nota-edit-acoes"><button type="button" class="btn btn-outline btn-sm" data-pc-nota-acao="cancelar" data-pc-nota-ref="${ref}">Cancelar</button>
          <button type="button" class="btn btn-primary btn-sm" data-pc-nota-acao="${modo.tipo === "errata" ? "salvar-errata" : "salvar-edicao"}" data-pc-nota-ref="${ref}"${this.salvandoNota ? " disabled" : ""}>${modo.tipo === "errata" ? "Registrar errata" : "Salvar"}</button></div>`;
        if (modo.tipo === "errata" && n.texto) corpo = `<p>${this.esc(n.texto)}</p>` + corpo;
      } else {
        corpo = (orig ? `<div class="pc-nota-cita">Corrige a nota de ${this.esc(this.quando(orig.em))}: “${this.esc(String(orig.texto || "").slice(0, 90))}${String(orig.texto || "").length > 90 ? "…" : ""}”</div>` : "")
          + (n.texto ? `<p>${this.esc(n.texto)}</p>` : "");
      }
      return `<div class="pc-nota${n.errata ? " is-corrigida" : ""}${n.errataDe ? " is-errata" : ""}">
        <span class="pc-nota-av">${this.esc(this.iniciais(n.por))}</span>
        <div class="pc-nota-c"><div class="pc-nota-meta"><span><b>${this.esc(n.por || "—")}</b> · ${this.esc(this.quando(n.em))}</span>${selos}<span class="pc-nota-acoes">${acoes}</span></div>
          ${corpo}
          ${(n.anexos || []).length ? `<div class="pc-arqs">${n.anexos.map((a) => this.htmlArquivo(a)).join("")}</div>` : ""}</div>
      </div>`;
    }).join("");
    return `<div class="pc-notas" data-pc-notas="${k}">
      <div class="pc-notas-cab"><i data-lucide="message-square-text"></i><b>Notas internas</b>${notas.length ? `<span class="pc-notas-n">${notas.length}</span>` : ""}<span class="pc-notas-priv"><i data-lucide="lock"></i> Visível apenas para a equipe</span></div>
      ${editavel ? `<textarea class="form-control pc-nota-txt pc-nota-nova" rows="2" data-pc-nota-txt="${k}" placeholder="Escreva uma nota interna sobre esta etapa (ex.: protocolo, contato com o cartório, observações do advogado)...">${this.esc(this.notaTxt[etapaId] || "")}</textarea>
        ${pend.length ? `<div class="pc-arqs">${pend.map((f, i) => this.htmlArquivo({ name: f.name, size: f.size }, etapaId + "|" + i)).join("")}</div>` : ""}
        <div class="pc-nota-barra">
          <small>PDF, imagens, DOC e XLS · até 20 MB${this.notaSalvaEm === etapaId ? ` <span class="pc-nota-ok">✓ Nota salva</span>` : ""}</small>
          <label class="pc-nota-anexar"><i data-lucide="paperclip"></i> Anexar arquivo<input type="file" multiple hidden data-pc-nota-arq="${k}" accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx"></label>
          <button type="button" class="btn btn-primary pc-nota-add" data-pc-nota-add="${k}"${this.salvandoNota ? " disabled" : ""}><i data-lucide="save"></i> ${this.salvandoNota === etapaId ? "Salvando…" : "Salvar nota"}</button>
        </div>` : ""}
      ${lista || (editavel ? "" : `<p class="pc-notas-vazio">Sem notas.</p>`)}
    </div>`;
  },

  subEtapasHtml(item, etapa, edita, fim) {
    const subs = etapa.subs || [];
    if (!subs.length) return "";
    const feitas = item.etapasConcluidas || {};
    this.subAberta = this.subAberta || {};
    return `<div class="pc-subs"><div class="pc-subs-tit">Sub-etapas</div>${subs.map((x) => {
      const f = feitas[x.id];
      const n = this.notasDe(item, x.id).length;
      const aberta = !!this.subAberta[x.id];
      return `<div class="pc-sub${f ? " is-feita" : ""}" style="margin-left:${(x.nivel - 1) * 18}px">
        <div class="pc-sub-linha">
          ${edita && !fim ? `<button type="button" class="pc-sub-check" data-pc-sub="${this.esc(x.id)}" title="${f ? "Desmarcar" : "Marcar como feita"}">${f ? '<i data-lucide="check"></i>' : ""}</button>` : `<span class="pc-sub-check is-ro">${f ? '<i data-lucide="check"></i>' : ""}</span>`}
          <div class="pc-sub-tx"><b>${this.esc(x.nome || "Sub-etapa")}</b>${f ? `<small>Feita em ${this.esc(this.quando(f.em))}${f.por ? " por " + this.esc(f.por) : ""}</small>` : (Number(x.dias) ? `<small>${Number(x.dias)} dia(s)</small>` : "")}</div>
          <button type="button" class="pc-sub-notas${aberta ? " is-on" : ""}" data-pc-sub-notas="${this.esc(x.id)}"><i data-lucide="message-square-text"></i> ${n ? n + (n === 1 ? " nota" : " notas") : "Notas"}</button>
        </div>
        ${aberta ? this.notasHtml(item, x.id, edita) : ""}
      </div>`;
    }).join("")}</div>`;
  },

  /** Todos os anexos do processo: da abertura, os gerais e os das notas (com a etapa de origem). */
  anexosDoProcesso(item) {
    const out = [];
    (Array.isArray(item.anexos) ? item.anexos : []).forEach((a) => out.push({ a, origem: a && a.em ? "Anexo do processo" : "Abertura do processo", em: (a && a.em) || item.createdAt, por: (a && a.por) || item.createdBy }));
    Object.keys(item.notas || {}).forEach((eid) => this.notasDe(item, eid).forEach((n) => (n.anexos || []).forEach((a) => out.push({ a, origem: "Nota · " + this.nomeEtapa(item, eid), em: n.em, por: n.por }))));
    return out.sort((x, y) => String(y.em || "").localeCompare(String(x.em || "")));
  },

  anexosHtml(item, edita) {
    const L = this.anexosDoProcesso(item);
    return `<div class="crm-card pc-detalhe-card">
      <div class="pc-esteira-head"><h3>Anexos do processo</h3>${edita ? `<label class="btn btn-outline pc-anexar-geral"><i data-lucide="paperclip"></i> ${this.enviandoAnexo ? "Enviando…" : "Anexar arquivo"}<input type="file" multiple hidden data-pc-anexo-geral accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx"></label>` : `<span>${L.length} arquivo(s)</span>`}</div>
      ${L.length ? `<table class="cc-table pc-anexos-tab"><thead><tr><th>Arquivo</th><th>Origem</th><th>Enviado por</th><th>Data</th></tr></thead><tbody>
        ${L.map((x) => `<tr><td>${this.htmlArquivo(x.a)}</td><td>${this.esc(x.origem)}</td><td>${this.esc(x.por || "—")}</td><td>${this.esc(this.quando(x.em))}</td></tr>`).join("")}
      </tbody></table>` : `<p class="cj-nota" style="padding:14px 16px;">Nenhum anexo ainda.</p>`}
    </div>`;
  },

  /** Linha do tempo do processo (como no Financiamento): tudo o que foi feito, do mais novo ao mais antigo. */
  historicoHtml(item) {
    const ev = [];
    const add = (em, tipo, etapa, texto, por, cls) => { if (em) ev.push({ em, tipo, etapa, texto, por, cls }); };
    const raiz = new Set(this.etapasDoFluxo(item.motivoId).map((e) => String(e.id)));
    add(item.createdAt, "Aberto", "Processo", "Processo aberto" + ((item.anexos || []).length ? " com " + item.anexos.length + " anexo(s)" : ""), item.createdBy, "is-abre");
    Object.keys(item.etapasConcluidas || {}).forEach((id) => {
      const f = item.etapasConcluidas[id] || {};
      add(f.em, raiz.has(String(id)) ? "Etapa concluída" : "Sub-etapa feita", this.nomeEtapa(item, id), "", f.por, "is-ok");
    });
    Object.keys(item.notas || {}).forEach((id) => this.notasDe(item, id).forEach((n) => add(n.em, "Nota", this.nomeEtapa(item, id), (n.texto || "") + ((n.anexos || []).length ? (n.texto ? " · " : "") + "📎 " + n.anexos.map((a) => a.name).join(", ") : ""), n.por, "")));
    (item.anexos || []).forEach((a) => { if (a && a.em) add(a.em, "Documento", "Processo", a.name || "Anexo", a.por, "is-doc"); });
    (item.historico || []).forEach((h) => add(h.em, h.tipo === "encerrado" ? "Encerrado" : h.tipo === "voltou" ? "Etapa voltada" : (h.tipo || "Evento"), this.nomeEtapa(item, h.etapaId), h.texto || "", h.por, h.tipo === "encerrado" ? "is-fim" : "is-volta"));
    if (item.encerradoEm && !(item.historico || []).some((h) => h.tipo === "encerrado")) add(item.encerradoEm, "Encerrado", "Processo", "", "", "is-fim");
    ev.sort((a, b) => String(b.em).localeCompare(String(a.em)));
    return `<div class="crm-card pc-detalhe-card">
      <div class="pc-esteira-head"><h3>Histórico do processo</h3><span>${ev.length} registro(s)</span></div>
      <div class="pc-hist">${ev.map((e) => `<div class="pc-hist-item ${e.cls || ""}">
        <div class="pc-hist-data">${this.esc(this.dataBr(e.em))}<small>${this.esc(String(this.quando(e.em)).split(/,\s*/)[1] || "")}</small></div>
        <span class="pc-hist-ponto"></span>
        <div class="pc-hist-corpo"><div class="pc-hist-meta"><span class="pc-hist-tipo">${this.esc(e.tipo)}</span>${this.esc(e.etapa)}${e.por ? ` <em>· ${this.esc(e.por)}</em>` : ""}</div>${e.texto ? `<p>${this.esc(e.texto)}</p>` : ""}</div>
      </div>`).join("")}</div>
    </div>`;
  },

  detalheHtml() {
    const item = (this.itens || []).find((it) => String(it.id) === String(this.abertoId));
    if (!item) return `<p class="cj-nota">Processo não encontrado. <button type="button" class="btn btn-outline" data-pc-voltar>Voltar para a lista</button></p>`;
    const edita = this.podeEditar();
    const info = this.etapaInfo(item);
    const fim = this.encerrado(item);
    const lados = this.nomesPartes(item);
    const feitas = item.etapasConcluidas && typeof item.etapasConcluidas === "object" ? item.etapasConcluidas : {};
    this.etapaAberta = this.etapaAberta || {};
    const aba = this.abaProc === "anexos" ? "anexos" : "etapas";
    const nAnexos = this.anexosDoProcesso(item).length;
    const linhas = info.etapas.map((e, i) => {
      const feita = feitas[e.id];
      const atual = !fim && i === info.idx;
      const aberta = atual || !!this.etapaAberta[e.id];
      const estado = feita ? "is-feita" : (atual ? (info.vencida ? "is-atual is-venc" : "is-atual") : "");
      const marca = feita ? `<i data-lucide="check" style="width:14px;height:14px;"></i>` : String(i + 1);
      const nNotas = this.notasDe(item, e.id).length;
      const nSubs = (e.subs || []).length, nSubsOk = (e.subs || []).filter((x) => feitas[x.id]).length;
      const sub = feita
        ? `Concluída em ${this.esc(this.quando(feita.em))}${feita.por ? " por " + this.esc(feita.por) : ""}`
        : (atual ? `${Number(e.dias) ? Number(e.dias) + " dia(s) · prazo " + this.esc(this.dataBr(info.limite)) : "sem prazo"}${info.vencida ? " · <b>vencida</b>" : ""}` : (Number(e.dias) ? Number(e.dias) + " dia(s)" : ""));
      const resumo = [nSubs ? `${nSubsOk}/${nSubs} sub-etapas` : "", nNotas ? `${nNotas} nota(s)` : ""].filter(Boolean).join(" · ");
      return `<li class="pc-etapa ${estado}${aberta ? " is-aberta" : ""}">
          <div class="pc-etapa-topo">
            <span class="pc-etapa-num">${marca}</span>
            <div class="pc-etapa-txt"><strong>${this.esc(e.nome || "Etapa")}</strong><small>${sub}${resumo && !atual ? ` · ${resumo}` : ""}</small>${e.descricao && aberta ? `<span class="pc-etapa-desc">${this.esc(String(e.descricao).trim())}</span>` : ""}</div>
            ${atual && edita ? `<div class="pc-etapa-acoes">${i > 0 ? `<button type="button" class="btn btn-outline" data-pc-voltar-etapa>Voltar etapa</button>` : ""}<button type="button" class="btn btn-primary" data-pc-concluir="${this.esc(e.id)}">Concluir etapa</button></div>`
              : (!atual ? `<button type="button" class="pc-etapa-abrir" data-pc-etapa-abrir="${this.esc(e.id)}">${aberta ? "Fechar" : "Ver notas"}<i data-lucide="${aberta ? "chevron-up" : "chevron-down"}"></i></button>` : "")}
          </div>
          ${aberta ? `<div class="pc-etapa-corpo">${this.subEtapasHtml(item, e, edita, fim)}${this.notasHtml(item, e.id, edita && (atual || !fim))}</div>` : ""}
        </li>`;
    }).join("");
    const campo = (rot, val) => `<div class="pc-dado"><span>${rot}</span><strong>${val}</strong></div>`;
    const chip = fim ? `<span class="pc-chip-etapa is-fim">Encerrado em ${this.esc(this.dataBr(item.encerradoEm))}</span>`
      : info.etapa ? `<span class="pc-chip-etapa${info.vencida ? " is-venc" : ""}">Etapa ${info.pos} de ${info.etapas.length}${info.limite ? " · prazo " + this.esc(this.dataBr(info.limite)) : ""}${info.vencida ? " · VENCIDA" : ""}</span>` : "";
    return `<div class="crm-card pc-cab">
        <div class="pc-cab-barra">
          <button type="button" class="btn btn-outline" data-pc-voltar><i data-lucide="arrow-left"></i> Processos</button>
          <span style="flex:1"></span>
          ${chip}
          ${edita && !fim ? `<button type="button" class="btn pc-encerrar" data-pc-encerrar><i data-lucide="archive-x"></i> Encerrar processo</button>` : ""}
        </div>
        <div class="pc-cab-tit"><h2>Processo ${this.esc(this.formatarProcesso(item.processo) || item.processo || "")}</h2><span>${this.esc(this.nomeMotivoItem(item))}</span></div>
        <div class="pc-dados-grid">
          ${campo("Autor", this.esc(lados.autor))}
          ${campo("Réu", this.esc(lados.reu))}
          ${campo("Valor da causa", this.esc(this.money(item.valorCausa)))}
          ${campo("Aberto por", this.esc((item.createdBy || "—") + " · " + this.quando(item.createdAt)))}
          ${campo("Etapa atual", fim ? "Encerrado" : this.esc(info.etapa ? info.pos + ". " + (info.etapa.nome || "") : "—"))}
          ${campo("Prazo da etapa", fim ? "—" : `<span${info.vencida ? ' style="color:#b91c1c"' : ""}>${this.esc(info.limite ? this.dataBr(info.limite) : "sem prazo")}</span>`)}
        </div>
      </div>
      <div class="ml-tabs pc-abas-proc" role="tablist">
        <button type="button" role="tab" class="ml-tab${aba === "etapas" ? " is-active" : ""}" data-pc-abaproc="etapas"><i data-lucide="list-checks"></i> Etapas <span class="ml-tab-count">${info.etapas.length}</span></button>
        <button type="button" role="tab" class="ml-tab${aba === "anexos" ? " is-active" : ""}" data-pc-abaproc="anexos"><i data-lucide="paperclip"></i> Anexos <span class="ml-tab-count">${nAnexos}</span></button>
        <button type="button" role="tab" class="ml-tab${aba === "custas" ? " is-active" : ""}" data-pc-abaproc="custas"><i data-lucide="receipt"></i> Custas${this._custas && this._custas.id === item.id ? ` <span class="ml-tab-count">${this._custas.itens.length}</span>` : ""}</button>
      </div>
      ${aba === "custas" ? this.custasHtml(item) : aba === "anexos" ? this.anexosHtml(item, edita) : `<div class="crm-card pc-detalhe-card">
        <div class="pc-esteira-head"><h3>Etapas do fluxo</h3><span>${info.etapas.length} etapa(s)</span></div>
        ${info.etapas.length ? `<ol class="pc-etapas">${linhas}</ol>` : `<p class="cj-nota" style="padding:12px 16px;">O fluxo deste motivo ainda não tem etapas cadastradas (Configurações do jurídico › Fluxos de processo).</p>`}
      </div>
      ${this.historicoHtml(item)}`}`;
  },

  /* 11/12/2026: custas do processo, só consulta (a inclusão é em Financeiro › Pagar reembolso). */
  custasHtml(item) {
    const c = this._custas;
    if (!c || c.id !== item.id || Date.now() - c.em > 30000) {
      this.carregarCustas(item);
      if (c && c.id === item.id) return this.custasHtmlPronto(item, c);
      return `<div class="crm-card pc-detalhe-card"><p class="cj-nota" style="padding:12px 16px;">Carregando as custas…</p></div>`;
    }
    return this.custasHtmlPronto(item, c);
  },

  custasHtmlPronto(item, c) {
    const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    const sit = (x) => !String(x.billId || "").trim() ? "A liberar" : x.reemPago ? "Pago" : "Programado";
    const linhas = c.itens.map((x) => `<tr>
        <td>${this.esc(this.dataBr(x.data) || "—")}</td><td>${this.esc(x.descricao || (x.tipos || []).join(", ") || "—")}</td>
        <td>${this.esc(sit(x))}</td><td>${this.esc(x.billId || "—")}</td><td class="is-right">${this.esc(brl(x.valor))}</td>
        <td class="is-center"><button type="button" class="tvig-ico" title="Anexos" data-pc-custa-anexos="${this.esc(x.id)}"><i data-lucide="paperclip" style="width:15px;height:15px;"></i></button></td></tr>`).join("");
    const total = c.itens.reduce((t, x) => t + (Number(x.valor) || 0), 0);
    return `<div class="crm-card pc-detalhe-card">
      <div class="pc-esteira-head"><h3>Custas do processo</h3><span>${c.itens.length} custa(s) · ${this.esc(brl(total))}</span></div>
      <p class="cj-nota" style="padding:0 16px 8px;">Consulta. Para incluir custas, use Financeiro › Pagar reembolso (botão "Incluir custas").</p>
      ${c.itens.length ? `<div class="cc-scroll"><table class="cc-table"><thead><tr><th>Data de pagamento</th><th>Do que se trata</th><th>Situação</th><th>Título a pagar</th><th class="is-right">Valor</th><th class="is-center">Anexos</th></tr></thead><tbody>${linhas}</tbody></table></div>`
        : `<p class="cj-nota" style="padding:12px 16px;">Nenhuma custa lançada para este processo.</p>`}
    </div>`;
  },

  async carregarCustas(item) {
    if (this._custasLendo === item.id) return;
    this._custasLendo = item.id;
    const itens = [];
    try {
      const tab = window.DadosCobranca && window.DadosCobranca.tabela("custas_judiciais");
      if (tab) {
        const dig = (v) => String(v || "").replace(/\D/g, "");
        const proc = dig(item.processo);
        const snap = item.customerId ? await tab.listar({ filtros: [["customer_id", "eq", String(item.customerId)]] }) : await tab.listar();
        snap.forEach((x) => {
          if (String(x.processoContraId || "") === String(item.id) || (proc && dig(x.processo) === proc)) itens.push(x);
        });
      }
    } catch (e) { console.warn("[Processos] custas:", e); }
    itens.sort((a, b) => String(b.data || "").localeCompare(String(a.data || "")));
    this._custas = { id: item.id, itens, em: Date.now() };
    this._custasLendo = "";
    if (String(this.abertoId) === String(item.id)) this.render();
  },

  ligarDetalhe() {
    const root = document.getElementById("pc-detalhe");
    if (!root) return;
    const item = (this.itens || []).find((it) => String(it.id) === String(this.abertoId));
    root.querySelectorAll("[data-pc-custa-anexos]").forEach((b) => b.addEventListener("click", () => {
      const x = this._custas && this._custas.itens.find((k) => k.id === b.getAttribute("data-pc-custa-anexos"));
      if (x && window.CustasJudiciaisApp) CustasJudiciaisApp.abrirPainelAnexos(x.guias, x.comprovantes, x.anexos);
    }));
    root.querySelectorAll("[data-pc-voltar]").forEach((b) => b.addEventListener("click", () => { this.abertoId = ""; this.abaProc = "etapas"; this.render(); }));
    root.querySelectorAll("[data-pc-concluir]").forEach((b) => b.addEventListener("click", () => this.moverEtapa(1)));
    root.querySelectorAll("[data-pc-voltar-etapa]").forEach((b) => b.addEventListener("click", () => this.moverEtapa(-1)));
    root.querySelectorAll("[data-pc-encerrar]").forEach((b) => b.addEventListener("click", () => this.encerrarProcesso()));
    root.querySelectorAll("[data-pc-abaproc]").forEach((b) => b.addEventListener("click", () => { this.abaProc = b.getAttribute("data-pc-abaproc"); this.render(); }));
    root.querySelectorAll("[data-pc-etapa-abrir]").forEach((b) => b.addEventListener("click", () => { const id = b.getAttribute("data-pc-etapa-abrir"); this.etapaAberta[id] = !this.etapaAberta[id]; this.render(); }));
    root.querySelectorAll("[data-pc-sub-notas]").forEach((b) => b.addEventListener("click", () => { const id = b.getAttribute("data-pc-sub-notas"); this.subAberta[id] = !this.subAberta[id]; this.render(); }));
    root.querySelectorAll("[data-pc-sub]").forEach((b) => b.addEventListener("click", () => this.marcarSub(b.getAttribute("data-pc-sub"))));
    root.querySelectorAll("[data-pc-nota-txt]").forEach((t) => t.addEventListener("input", () => { this.notaTxt[t.getAttribute("data-pc-nota-txt")] = t.value; }));
    root.querySelectorAll("[data-pc-nota-arq]").forEach((inp) => inp.addEventListener("change", () => {
      const id = inp.getAttribute("data-pc-nota-arq");
      const novos = Array.from(inp.files || []);
      const grande = novos.find((f) => f.size > 20 * 1024 * 1024);
      if (grande) { alert("O arquivo " + grande.name + " passa de 20 MB."); return; }
      this.notaArqs[id] = (this.notaArqs[id] || []).concat(novos).slice(0, 10);
      this.render();
    }));
    root.querySelectorAll("[data-pc-arq-x]").forEach((b) => b.addEventListener("click", () => {
      const [id, i] = b.getAttribute("data-pc-arq-x").split("|");
      (this.notaArqs[id] || []).splice(Number(i), 1);
      this.render();
    }));
    root.querySelectorAll("[data-pc-nota-add]").forEach((b) => b.addEventListener("click", () => this.adicionarNota(b.getAttribute("data-pc-nota-add"))));
    root.querySelectorAll("[data-pc-nota-acao]").forEach((b) => b.addEventListener("click", () => this.acaoNota(b.getAttribute("data-pc-nota-acao"), b.getAttribute("data-pc-nota-ref"))));
    root.querySelectorAll("[data-pc-nota-edit]").forEach((t) => t.addEventListener("input", () => {
      const ref = t.getAttribute("data-pc-nota-edit");
      const i = ref.lastIndexOf("|");
      const m = this.notaEdit && this.notaEdit[ref.slice(0, i) + "|" + ref.slice(i + 1)];
      if (m) m.texto = t.value;
    }));
    const geral = root.querySelector("[data-pc-anexo-geral]");
    if (geral && item) geral.addEventListener("change", () => this.anexarGeral(item, Array.from(geral.files || [])));
  },

  /** Envia arquivos para o storage do processo (mesmo caminho dos anexos da abertura). */
  async subirArquivos(id, lista, pasta) {
    const fc = window.firebaseCollections;
    if (!lista.length) return [];
    if (!window.firebaseStorage || !fc || !fc.ref || !fc.uploadBytes || !fc.getDownloadURL) throw new Error("Não consegui enviar os anexos.");
    const out = [];
    for (let i = 0; i < lista.length; i++) {
      const file = lista[i];
      const safe = String(file.name || "anexo").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80) || "anexo";
      const path = "processos_contra/" + id + "/" + (pasta ? pasta + "/" : "") + Date.now() + "_" + i + "_" + safe;
      const storageRef = fc.ref(window.firebaseStorage, path);
      await fc.uploadBytes(storageRef, file, { contentType: file.type || "application/octet-stream" });
      const url = await fc.getDownloadURL(storageRef);
      out.push({ name: file.name || safe, url, type: file.type || "", size: Number(file.size) || 0, path });
    }
    return out;
  },

  /** 23/12/2026: "Salvar nota" grava a nota sem concluir a etapa; Concluir/Voltar etapa grava antes o que estiver escrito. */
  async adicionarNota(etapaId, opts) {
    const item = (this.itens || []).find((it) => String(it.id) === String(this.abertoId));
    if (!item || !this.podeEditar() || this.salvandoNota) return false;
    const texto = String((this.notaTxt && this.notaTxt[etapaId]) || "").trim();
    const arqs = (this.notaArqs && this.notaArqs[etapaId]) || [];
    if (!texto && !arqs.length) { if (!(opts && opts.silencioso)) alert("Escreva a nota ou anexe um arquivo."); return true; }
    let ok = false;
    this.salvandoNota = etapaId;
    this.render();
    try {
      const anexos = await this.subirArquivos(item.id, arqs, "notas");
      const notas = Object.assign({}, item.notas || {});
      notas[etapaId] = this.notasDe(item, etapaId).concat([{ id: "n" + Date.now(), texto, em: new Date().toISOString(), por: this.usuario(), porEmail: String(((window.AppState && window.AppState.currentUser) || {}).email || "").toLowerCase(), anexos }]);
      await this.gravarItem(item, { notas });
      this.notaTxt[etapaId] = "";
      this.notaArqs[etapaId] = [];
      ok = true;
      this.notaSalvaEm = etapaId;
      clearTimeout(this._notaSalvaT);
      this._notaSalvaT = setTimeout(() => { this.notaSalvaEm = ""; this.render(); }, 4000);
    } catch (e) {
      alert("Não consegui salvar a nota: " + ((e && e.message) || e));
    } finally {
      this.salvandoNota = "";
    }
    this.render();
    return ok;
  },

  async marcarSub(subId) {
    const item = (this.itens || []).find((it) => String(it.id) === String(this.abertoId));
    if (!item || !this.podeEditar() || this.encerrado(item)) return;
    const feitas = Object.assign({}, item.etapasConcluidas || {});
    if (feitas[subId]) delete feitas[subId]; else feitas[subId] = { em: new Date().toISOString(), por: this.usuario() };
    try { await this.gravarItem(item, { etapasConcluidas: feitas }); }
    catch (e) { alert("Não consegui gravar a sub-etapa: " + ((e && e.message) || e)); }
    this.render();
  },

  async anexarGeral(item, files) {
    if (!files.length || this.enviandoAnexo) return;
    const grande = files.find((f) => f.size > 20 * 1024 * 1024);
    if (grande) { alert("O arquivo " + grande.name + " passa de 20 MB."); return; }
    this.enviandoAnexo = true;
    this.render();
    try {
      const novos = (await this.subirArquivos(item.id, files, "anexos")).map((a) => Object.assign(a, { em: new Date().toISOString(), por: this.usuario() }));
      await this.gravarItem(item, { anexos: (Array.isArray(item.anexos) ? item.anexos : []).concat(novos) });
    } catch (e) {
      alert("Não consegui anexar: " + ((e && e.message) || e));
    } finally {
      this.enviandoAnexo = false;
    }
    this.render();
  },

  async gravarItem(item, patch) {
    const D = this.dados();
    if (!D) throw new Error("O banco de dados não está disponível.");
    const p = Object.assign({}, patch, { atualizadoEm: new Date().toISOString() });
    await D.tabela("processos_contra").gravar(item.id, p, { merge: true });
    Object.assign(item, p);
  },

  async moverEtapa(passo) {
    const item = (this.itens || []).find((it) => String(it.id) === String(this.abertoId));
    if (!item || !this.podeEditar() || this._movendo) return;
    const info = this.etapaInfo(item);
    if (!info.etapa) return;
    // Nota escrita e não salva vai junto da etapa atual antes de mudar de etapa.
    if (!(await this.adicionarNota(String(info.etapa.id), { silencioso: true }))) return;
    const u = (window.AppState && window.AppState.currentUser) || {};
    const por = u.name || u.nome || u.email || "";
    const agora = new Date().toISOString();
    const feitas = Object.assign({}, item.etapasConcluidas || {});
    let proxima;
    if (passo > 0) {
      feitas[info.etapa.id] = { em: agora, por };
      proxima = info.etapas[info.idx + 1] || null;
      if (!proxima) {
        const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm("Esta é a última etapa. Concluir e encerrar o processo?") : confirm("Concluir a última etapa e encerrar o processo?");
        if (!ok) return;
      }
    } else {
      proxima = info.etapas[info.idx - 1] || null;
      if (!proxima) return;
      delete feitas[proxima.id];
    }
    this._movendo = true;
    try {
      const patch = { etapasConcluidas: feitas, etapaAtualId: proxima ? proxima.id : info.etapa.id, etapaInicioEm: agora };
      if (passo < 0) patch.historico = (Array.isArray(item.historico) ? item.historico : []).concat([{ tipo: "voltou", etapaId: info.etapa.id, texto: "Voltou para " + (proxima.nome || "a etapa anterior"), em: agora, por }]);
      if (passo > 0 && !proxima) patch.historico = (Array.isArray(item.historico) ? item.historico : []).concat([{ tipo: "encerrado", etapaId: info.etapa.id, texto: "Encerrado ao concluir a última etapa", em: agora, por }]);
      if (passo > 0 && !proxima) Object.assign(patch, { status: "encerrado", encerradoEm: agora });
      await this.gravarItem(item, patch);
    } catch (e) {
      alert("Não consegui gravar a etapa: " + ((e && e.message) || e));
    } finally {
      this._movendo = false;
    }
    this.render();
  },

  async encerrarProcesso() {
    const item = (this.itens || []).find((it) => String(it.id) === String(this.abertoId));
    if (!item || !this.podeEditar()) return;
    const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm("Encerrar este processo? Ele sai de Processos em andamento.") : confirm("Encerrar este processo?");
    if (!ok) return;
    try {
      const agora = new Date().toISOString();
      const info = this.etapaInfo(item);
      await this.gravarItem(item, { status: "encerrado", encerradoEm: agora,
        historico: (Array.isArray(item.historico) ? item.historico : []).concat([{ tipo: "encerrado", etapaId: info.etapa ? info.etapa.id : "processo", texto: "Processo encerrado", em: agora, por: this.usuario() }]) });
    } catch (e) {
      alert("Não consegui encerrar: " + ((e && e.message) || e));
      return;
    }
    this.render();
  },

  htmlAnexosItem(item) {
    const lista = Array.isArray(item.anexos) ? item.anexos : [];
    if (!lista.length) return "—";
    return lista.map((a) => {
      const url = String(a && a.url || "");
      const nome = this.esc(a && a.name ? a.name : "Anexo");
      if (!url) return nome;
      return `<a href="${this.esc(url)}" target="_blank" rel="noopener">${nome}</a>`;
    }).join("<br>");
  },

  nomesPartes(item) {
    const empresa = [item.companyId, item.companyName].filter(Boolean).join(" - ") || "—";
    const outra = item.parteRotulo || item.parteNome || "—";
    const empresaAutora = item.poloEmpresa === "autor" || item.autorTipo === "empresa";
    if (empresaAutora) return { autor: item.autorNome || empresa, reu: item.reuNome || outra };
    return { autor: item.autorNome || outra, reu: item.reuNome || empresa };
  },

  money(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return "—";
    return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  },

  textoMoeda(v) {
    if (v == null || v === "") return "";
    const texto = String(v);
    if (/R\$\s*\d/.test(texto)) return texto;
    const n = this.lerValor(texto);
    if (n == null) return "";
    return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  },

  mascaraMoeda(input) {
    const digitos = String(input.value || "").replace(/\D/g, "").replace(/^0+(?=\d)/, "");
    if (!digitos) {
      input.value = "";
      this.valorCausa = "";
      return;
    }
    const n = Number(digitos) / 100;
    const txt = n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    input.value = txt;
    this.valorCausa = txt;
  },

  formatarProcesso(valor) {
    const d = String(valor || "").replace(/\D/g, "").slice(0, 20);
    if (!d) return "";
    let out = d.slice(0, 7);
    if (d.length > 7) out += "-" + d.slice(7, 9);
    if (d.length > 9) out += "." + d.slice(9, 13);
    if (d.length > 13) out += "." + d.slice(13, 14);
    if (d.length > 14) out += "." + d.slice(14, 16);
    if (d.length > 16) out += "." + d.slice(16, 20);
    return out;
  },

  mascaraProcesso(input) {
    const txt = this.formatarProcesso(input.value);
    input.value = txt;
    this.processo = txt;
  },

  motivosDoCadastro() {
    const app = window.FluxosProcesso;
    const lista = (app && app.state && app.state.fluxos) || [];
    return lista.filter((f) => String(f && f.nome || "").trim()).map((f) => ({
      id: String(f.id),
      nome: String(f.nome).trim().toUpperCase()
    })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  },

  nomeMotivoItem(item) {
    const id = String(item && item.motivoId || "");
    const fluxo = ((window.FluxosProcesso && FluxosProcesso.state && FluxosProcesso.state.fluxos) || [])
      .find((f) => id && String(f.id) === id);
    if (fluxo && String(fluxo.nome || "").trim()) return String(fluxo.nome).trim().toUpperCase();
    const salvo = String(item && item.motivo || "").trim();
    return salvo ? salvo.toUpperCase() : "—";
  },

  async carregarMotivosFluxos() {
    const app = window.FluxosProcesso;
    if (app && !app.state.abertoId) {
      if (!app.state.pronto && typeof app.carregarLocal === "function") app.carregarLocal();
      const remoto = await app.lerRemoto();
      if (remoto && typeof app.aplicarRemoto === "function") app.aplicarRemoto(remoto);
      else if (Array.isArray(remoto) && remoto.length) app.state.fluxos = remoto;
      if (typeof app.normalizarNomes === "function" && app.normalizarNomes()) app.persistir();
    }
    this.motivos = this.motivosDoCadastro();
    if (this.motivoId && !this.motivos.some((m) => m.id === this.motivoId)) {
      this.motivoId = "";
      this.motivo = "";
    }
    this.pintarMotivoPainel();
    // As etapas da esteira vêm dos fluxos: com eles carregados, a lista e a ficha mostram a etapa certa.
    if (!this.popup && document.getElementById("processo-contra-root")) this.render();
  },

  lerValor(v) {
    let s = String(v || "").trim().replace(/[R$\s]/g, "");
    if (!s) return null;
    if (s.indexOf(",") >= 0) s = s.replace(/\./g, "").replace(",", ".");
    const n = Number(s);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
  },

  tipoTxt(tipo) {
    if (tipo === "credor") return "Credor";
    if (tipo === "prefeitura") return "Prefeitura";
    if (tipo === "terceiro") return "Outros terceiros";
    if (tipo === "titulo") return "Título";
    return "Cliente";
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
      return "";
    }
  },

  lerMotivosLocal() {
    let lista = null;
    try { lista = JSON.parse(localStorage.getItem("crm_processo_contra_motivos") || "null"); } catch (e) { lista = null; }
    const normal = (m) => {
      const id = String(m && m.id || "").trim();
      const nome = String(m && m.nome || "").trim();
      return id && nome ? { id: id, nome: nome } : null;
    };
    const prontos = Array.isArray(lista) ? lista.map(normal).filter(Boolean) : [];
    this.motivos = prontos.length ? prontos : this.MOTIVOS_PADRAO.map((m) => ({ id: m.id, nome: m.nome }));
  },

  gravarMotivosLocal() {
    try { localStorage.setItem("crm_processo_contra_motivos", JSON.stringify(this.motivos)); } catch (e) {}
  },

  async salvarCatalogo() {
    this.gravarMotivosLocal();
    const D = this.dados();
    if (!D) throw new Error("O banco de dados não está disponível.");
    // Troca o catálogo inteiro numa transação (uma linha por motivo; ordem = posição na lista).
    await D.salvarMotivosProcessoContra(this.motivos.map((m) => ({ id: m.id, nome: m.nome })));
  },

  async carregarMotivosNuvem() {
    const D = this.dados();
    if (!D) return;
    try {
      const itens = await D.lerMotivosProcessoContra();
      if (!itens || !itens.length) {
        if (!this.motivos.length) this.motivos = this.MOTIVOS_PADRAO.map((m) => ({ id: m.id, nome: m.nome }));
        await this.salvarCatalogo();
      } else {
        this.motivos = itens.map((m) => ({ id: String(m.id || "").trim(), nome: String(m.nome || "").trim() })).filter((m) => m.id && m.nome);
        this.gravarMotivosLocal();
      }
      if (this.motivoId && !this.motivos.some((m) => m.id === this.motivoId)) {
        this.motivoId = "";
        this.motivo = "";
      }
      this.pintarMotivoPainel();
    } catch (e) {}
  },

  htmlMotivo() {
    const aberto = this.motivoAberto ? " is-open" : "";
    return `<div class="ml-emp-filter pc-motivo-filter ml-emp-filter--corte${aberto}" id="pc-motivo-filter" onmousedown="event.stopPropagation()">
      <div class="ml-emp-filter-label">Motivo</div>
      <button type="button" class="ml-emp-filter-btn" id="pc-motivo-btn">
        <span>${this.esc(this.motivo || "Selecione")}</span>
        <i data-lucide="chevron-down" style="width:16px;height:16px;flex-shrink:0;pointer-events:none;"></i>
      </button>
      <div class="ml-emp-filter-panel">
        <div class="ml-emp-filter-search">
          <input id="pc-motivo-busca" type="text" placeholder="Buscar..." value="${this.esc(this.motivoBusca)}" autocomplete="off">
        </div>
        <div class="ml-emp-filter-list" id="pc-motivo-lista">${this.htmlMotivoLista()}</div>
      </div>
    </div>`;
  },

  htmlMotivoLista() {
    const q = this.fold(this.motivoBusca).trim();
    const lista = this.motivos.filter((m) => !q || this.fold(m.nome).indexOf(q) >= 0);
    if (!this.motivos.length) return `<div class="ml-emp-filter-empty">Nenhum fluxo disponível.</div>`;
    if (!lista.length) return `<div class="ml-emp-filter-empty">Nenhum motivo com esse nome.</div>`;
    return lista.map((m) => {
      const on = m.id === this.motivoId;
      return `<div class="ml-emp-filter-item pc-motivo-item${on ? " is-on" : ""}" data-pc-mot="${this.esc(m.id)}">
        <input type="radio" name="pc-motivo-radio"${on ? " checked" : ""} tabindex="-1">
        <span>${this.esc(m.nome)}</span>
      </div>`;
    }).join("");
  },

  motivoEmUso(m) {
    if (!m) return false;
    const nome = this.fold(m.nome);
    return (this.itens || []).some((it) => (it.motivoId && it.motivoId === m.id) || (nome && this.fold(it.motivo) === nome));
  },

  nomeMotivoLivre(nome, ignorarId) {
    const n = this.fold(nome);
    if (!n) return false;
    return !this.motivos.some((m) => m.id !== ignorarId && this.fold(m.nome) === n);
  },

  avisoMotivo(texto) {
    const el = document.getElementById("pc-motivo-aviso");
    if (el) el.textContent = texto || "";
  },

  pintarMotivoLista() {
    const lista = document.getElementById("pc-motivo-lista");
    if (!lista) return;
    lista.innerHTML = this.htmlMotivoLista();
    const ren = lista.querySelector(".pc-motivo-renome");
    if (ren) {
      ren.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); this.salvarTextoMotivo(ren.getAttribute("data-id")); }
        if (e.key === "Escape") { this.motivoEditId = ""; this.avisoMotivo(""); this.pintarMotivoLista(); }
      });
      ren.focus();
      ren.select();
    }
    if (window.lucide && lucide.createIcons) lucide.createIcons({ root: lista });
  },

  pintarMotivoPainel() {
    const root = document.getElementById("pc-motivo-filter");
    if (!root) return;
    const wrap = root.parentElement;
    if (wrap && wrap.classList.contains("pc-motivo-wrap")) wrap.classList.toggle("is-vazio", !this.motivo);
    root.classList.toggle("is-open", !!this.motivoAberto);
    const span = root.querySelector(".ml-emp-filter-btn span");
    if (span) span.textContent = this.motivo || "Selecione";
    const busca = document.getElementById("pc-motivo-busca");
    if (busca && busca.value !== this.motivoBusca) busca.value = this.motivoBusca;
    this.pintarMotivoLista();
    if (window.lucide && lucide.createIcons) lucide.createIcons({ root: root });
  },

  toggleMotivo() {
    this.motivoAberto = !this.motivoAberto;
    if (!this.motivoAberto) {
      this.motivoBusca = "";
      this.motivoEditId = "";
      this.avisoMotivo("");
    }
    this.pintarMotivoPainel();
    if (this.motivoAberto) {
      const busca = document.getElementById("pc-motivo-busca");
      if (busca) busca.focus();
    }
  },

  escolherMotivo(id) {
    const m = this.motivos.find((x) => x.id === id);
    if (!m) return;
    this.motivoId = m.id;
    this.motivo = m.nome;
    this.motivoAberto = false;
    this.motivoBusca = "";
    this.motivoEditId = "";
    this.avisoMotivo("");
    this.pintarMotivoPainel();
  },

  cliqueMotivo(e) {
    const edit = e.target.closest("[data-pc-edit]");
    if (edit) {
      e.preventDefault();
      e.stopPropagation();
      const id = edit.getAttribute("data-pc-edit");
      const m = this.motivos.find((x) => x.id === id);
      if (m && this.motivoEmUso(m)) {
        this.avisoMotivo("Esse motivo já está em um processo e não pode ser editado.");
        return;
      }
      this.motivoEditId = id;
      this.avisoMotivo("");
      this.pintarMotivoLista();
      return;
    }
    const salvar = e.target.closest(".pc-motivo-salvar");
    if (salvar) {
      e.preventDefault();
      this.salvarTextoMotivo(salvar.getAttribute("data-id"));
      return;
    }
    if (e.target.closest(".pc-motivo-cancelar-edit")) {
      e.preventDefault();
      this.motivoEditId = "";
      this.avisoMotivo("");
      this.pintarMotivoLista();
      return;
    }
    if (e.target.closest(".pc-motivo-renome") || e.target.closest(".tvig-ico")) return;
    const item = e.target.closest("[data-pc-mot]");
    if (!item) return;
    this.escolherMotivo(item.getAttribute("data-pc-mot"));
  },

  async incluirMotivo() {
    const el = document.getElementById("pc-motivo-novo");
    const nome = String((el && el.value) || "").trim().replace(/\s+/g, " ");
    if (!nome) { this.avisoMotivo("Escreva o motivo antes de incluir."); return; }
    if (!this.nomeMotivoLivre(nome, "")) { this.avisoMotivo("Já existe um motivo com esse nome."); return; }
    const m = { id: "m" + Date.now(), nome: nome };
    this.motivos.push(m);
    try {
      await this.salvarCatalogo();
    } catch (e) {
      this.motivos = this.motivos.filter((x) => x.id !== m.id);
      this.avisoMotivo("Não consegui salvar o motivo.");
      return;
    }
    this.motivoId = m.id;
    this.motivo = m.nome;
    if (el) el.value = "";
    this.motivoAberto = false;
    this.motivoBusca = "";
    this.avisoMotivo("");
    this.pintarMotivoPainel();
  },

  async salvarTextoMotivo(id) {
    const m = this.motivos.find((x) => x.id === id);
    if (!m) return;
    if (this.motivoEmUso(m)) {
      this.motivoEditId = "";
      this.avisoMotivo("Esse motivo já está em um processo e não pode ser editado.");
      this.pintarMotivoLista();
      return;
    }
    const inp = document.querySelector('.pc-motivo-renome[data-id="' + id + '"]');
    const nome = String((inp && inp.value) || "").trim().replace(/\s+/g, " ");
    if (!nome) { this.avisoMotivo("O motivo não pode ficar vazio."); return; }
    if (!this.nomeMotivoLivre(nome, id)) { this.avisoMotivo("Já existe um motivo com esse nome."); return; }
    const antes = m.nome;
    m.nome = nome;
    if (this.motivoId === id) this.motivo = nome;
    this.motivoEditId = "";
    try {
      await this.salvarCatalogo();
      this.avisoMotivo("");
    } catch (e) {
      m.nome = antes;
      if (this.motivoId === id) this.motivo = antes;
      this.avisoMotivo("Não consegui salvar a alteração.");
    }
    this.pintarMotivoPainel();
  },

  ligarMotivo() {
    const root = document.getElementById("pc-motivo-filter");
    if (!root) return;
    const btn = document.getElementById("pc-motivo-btn");
    if (btn) btn.addEventListener("click", (e) => { e.preventDefault(); this.toggleMotivo(); });
    const busca = document.getElementById("pc-motivo-busca");
    if (busca) busca.addEventListener("input", () => {
      this.motivoBusca = busca.value || "";
      this.pintarMotivoLista();
    });
    const lista = document.getElementById("pc-motivo-lista");
    if (lista) lista.addEventListener("click", (e) => this.cliqueMotivo(e));
    if (!this._motivoFora) {
      this._motivoFora = true;
      document.addEventListener("mousedown", (e) => {
        if (!this.motivoAberto) return;
        const box = document.getElementById("pc-motivo-filter");
        if (box && e.target && box.contains(e.target)) return;
        this.motivoAberto = false;
        this.motivoBusca = "";
        this.motivoEditId = "";
        this.avisoMotivo("");
        this.pintarMotivoPainel();
      }, true);
    }
  },

  sincronizarFila() {
    window._pcFilaGeracao = (window._pcFilaGeracao || 0) + 1;
    const set = new Set();
    (this.itens || []).forEach((it) => {
      const id = String(it.customerId || "");
      if (id) set.add(id);
    });
    window._processoContraClientes = set;
    window._processoContraFilaPronto = true;
    if (typeof window.pintarTagsProcessoContra === "function") window.pintarTagsProcessoContra();
  },

  montarParte() {
    if (this.tipoParte === "terceiro") {
      const nome = String(this.terceiroNome || "").trim();
      const doc = String(this.terceiroDoc || "").trim();
      if (!nome) return null;
      return {
        tipo: "terceiro",
        id: "",
        nome: nome,
        customerId: "",
        rotulo: nome + (doc ? " - " + doc : "")
      };
    }
    if (this.tipoParte === "prefeitura" && !this.parte) {
      const nome = String(this.prefNome || "").trim();
      if (!nome) return null;
      return { tipo: "prefeitura", id: nome, nome: nome, customerId: "", rotulo: nome };
    }
    return this.parte;
  },

  async abrir() {
    if (!this.podeEditar() || this.salvando) return;
    const campoValor = document.getElementById("pc-valor");
    if (campoValor) this.valorCausa = campoValor.value || "";
    const campoNum = document.getElementById("pc-numero");
    if (campoNum) this.processo = this.formatarProcesso(campoNum.value);
    const parte = this.montarParte();
    const empresaAutora = this.papelAutor === "empresa";
    if (empresaAutora && (!parte || parte.tipo === "empresa")) {
      const aviso = {
        cliente: "Pesquise o cliente que é o réu.",
        credor: "Pesquise e escolha o credor que é o réu.",
        prefeitura: "Escolha a prefeitura que é a ré.",
        terceiro: "Informe o nome do réu."
      };
      alert(aviso[this.tipoParte] || "Informe o réu.");
      return;
    }
    if (!empresaAutora && (!parte || parte.tipo !== "cliente")) {
      alert("Pesquise o cliente que é o autor.");
      return;
    }
    this.parte = parte;
    const porTitulo = !empresaAutora && !!String(this.fTitulo || "").replace(/\D/g, "") && !!this.tituloEmpresa;
    const empresa = empresaAutora
      ? String(this.autorEmpresaId || "").replace(/\D/g, "")
      : (porTitulo ? this.tituloEmpresa : String(this.empresaId || "").replace(/\D/g, ""));
    const processo = String(this.processo || "").trim();
    const valor = this.lerValor(this.valorCausa);
    const escolhido = this.motivos.find((m) => m.id === this.motivoId);
    if (!empresa) {
      alert(empresaAutora ? "Escolha a empresa autora." : (porTitulo ? "Esse título não tem empresa vinculada." : "Escolha a empresa que é a ré."));
      return;
    }
    if (processo.replace(/\D/g, "").length !== 20) { alert("Informe o número no padrão 0000000-00.0000.0.00.0000."); return; }
    if (valor == null || valor <= 0) { alert("Informe o valor da causa."); return; }
    if (!escolhido) { alert("Escolha o motivo na lista."); return; }
    if (!this.temPdf()) { alert("Anexe o PDF do processo aberto. Ele é obrigatório."); return; }
    const D = this.dados();
    if (!D) { alert("O banco de dados não está disponível."); return; }
    const u = (window.AppState && window.AppState.currentUser) || {};
    const id = "pc_" + Date.now();
    this.salvando = true;
    this.render();
    try {
      const anexos = await this.subirAnexos(id);
      await D.tabela("processos_contra").gravar(id, {
        parteTipo: this.parte.tipo,
        parteId: String(this.parte.id || ""),
        parteNome: this.parte.nome || "",
        parteRotulo: this.parte.rotulo || "",
        customerId: this.parte.tipo === "cliente" ? String(this.parte.customerId || "") : "",
        companyId: empresa,
        companyName: this.nomeEmpresa(empresa),
        autorTipo: empresaAutora ? "empresa" : "cliente",
        poloEmpresa: empresaAutora ? "autor" : "reu",
        autorNome: empresaAutora ? (empresa + (this.nomeEmpresa(empresa) ? " - " + this.nomeEmpresa(empresa) : "")) : (this.parte.rotulo || this.parte.nome || ""),
        reuNome: empresaAutora ? (this.parte.rotulo || this.parte.nome || "") : (empresa + (this.nomeEmpresa(empresa) ? " - " + this.nomeEmpresa(empresa) : "")),
        valorCausa: valor,
        // 12/12/2026: título a receber do cliente (quando o processo foi aberto pelo título).
        // 29/12/2026: grava o título buscado mesmo sem empresa no título (ex.: distratado).
        titulo: String(this.fTitulo || "").replace(/\D/g, ""),
        processo: processo,
        motivo: escolhido.nome,
        motivoId: escolhido.id,
        anexos: anexos,
        createdAt: new Date().toISOString(),
        createdBy: u.name || u.nome || u.email || "",
        // Esteira: começa na primeira etapa do fluxo do motivo.
        etapaAtualId: (this.etapasDoFluxo(escolhido.id)[0] || {}).id || "",
        etapaInicioEm: new Date().toISOString(),
        etapasConcluidas: {},
        status: "andamento",
        atualizadoEm: new Date().toISOString()
      });
      this.salvando = false;
      this.limpar();
      await this.carregar();
      // Depois de abrir, o processo já aparece na esteira, com a ficha aberta na primeira etapa.
      this.abrirProcesso(id);
    } catch (e) {
      this.salvando = false;
      this.render();
      alert("Não consegui abrir o processo: " + ((e && e.message) || e));
    }
  },

  /* 11/12/2026: carga de processos por planilha. Cola as linhas (Título, Autor, Motivo, Número do processo,
     Valor da causa) copiadas do Excel; o título dá o cliente (autor) e a empresa (ré) pelo Sienge; o motivo
     escolhe o fluxo; todos entram na etapa 1, sem PDF, marcados como importação. Processo já cadastrado é pulado. */
  importarAbrir() {
    if (!this.podeEditar()) return;
    const velho = document.getElementById("pc-imp"); if (velho) velho.remove();
    const wrap = document.createElement("div");
    wrap.id = "pc-imp";
    wrap.className = "pc-imp-fundo";
    wrap.innerHTML = `<div class="pc-imp-box" role="dialog" aria-label="Importar processos">
      <div class="pc-imp-head"><h3>Importar processos</h3><button type="button" class="btn btn-fechar" data-pc-imp-fechar>Fechar</button></div>
      <p class="cj-nota">Suba a planilha inteira (Excel ou CSV) ou cole as linhas abaixo. As colunas são reconhecidas pelo cabeçalho, em qualquer ordem: <b>Título</b>, <b>Autor</b>, <b>Motivo</b>, <b>Processo</b> e <b>Valor da causa</b> (as outras são ignoradas). Sem cabeçalho, vale essa ordem. Cada processo entra na etapa 1 do fluxo do motivo, sem PDF, marcado como <b>importado</b>.</p>
      <div class="pc-imp-arq"><label class="btn btn-outline" for="pc-imp-arq"><i data-lucide="upload" style="width:15px;height:15px;"></i> Escolher planilha</label><input type="file" id="pc-imp-arq" accept=".xlsx,.xls,.csv" hidden><span id="pc-imp-arq-nome" class="cj-nota"></span><select id="pc-imp-aba" class="form-control" hidden></select></div>
      <textarea id="pc-imp-txt" class="form-control" rows="9" placeholder="Ou cole aqui as linhas copiadas da planilha (com o cabeçalho, se tiver).&#10;Ex.: 10277	ALINE …	Processos contra - outros	1007492-46.2024.8.26.0079	R$ 37.835,48"></textarea>
      <div class="pc-imp-acoes"><label class="pc-imp-so"><input type="checkbox" id="pc-imp-so"> Mostrar só erros e avisos</label><button type="button" class="btn btn-outline" id="pc-imp-ver">Conferir</button><button type="button" class="btn btn-primary" id="pc-imp-gravar" disabled>Gravar</button></div>
      <div id="pc-imp-prev"></div>
    </div>`;
    document.body.appendChild(wrap);
    const fechar = () => wrap.remove();
    wrap.querySelector("[data-pc-imp-fechar]").onclick = fechar;
    wrap.addEventListener("click", (e) => { if (e.target === wrap) fechar(); });
    wrap.querySelector("#pc-imp-ver").onclick = () => { if (String((wrap.querySelector("#pc-imp-txt") || {}).value || "").trim()) this._impMatriz = null; this.importarConferir(); };
    wrap.querySelector("#pc-imp-txt").addEventListener("input", () => { this._impMatriz = null; });
    wrap.querySelector("#pc-imp-arq").onchange = (e) => this.importarArquivo(e.target.files && e.target.files[0]);
    wrap.querySelector("#pc-imp-so").onchange = () => this.importarDesenhar();
    wrap.querySelector("#pc-imp-gravar").onclick = () => this.importarGravar();
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  },

  // 11/12/2026: planilha inteira (arquivo) ou colada; colunas pelo cabeçalho, em qualquer ordem.
  async importarArquivo(f) {
    if (!f) return;
    const nome = document.getElementById("pc-imp-arq-nome"), sel = document.getElementById("pc-imp-aba");
    if (!window.XLSX) { alert("O leitor de planilhas não carregou. Atualize a página e tente de novo."); return; }
    try {
      nome.textContent = "Lendo " + f.name + "…";
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array", cellDates: true });
      const aba = (n) => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: "" });
      this._impWb = { wb, aba };
      sel.hidden = wb.SheetNames.length < 2;
      sel.innerHTML = wb.SheetNames.map((n) => `<option>${this.esc(n)}</option>`).join("");
      sel.onchange = () => { this._impMatriz = aba(sel.value); this.importarConferir(); };
      this._impMatriz = aba(wb.SheetNames[0]);
      nome.textContent = f.name + " · " + Math.max(0, this._impMatriz.length - 1) + " linha(s)";
      document.getElementById("pc-imp-txt").value = "";
      this.importarConferir();
    } catch (e) { nome.textContent = ""; alert("Não consegui ler a planilha: " + ((e && e.message) || e)); }
  },

  importarMatrizTexto(txt) {
    const L = String(txt || "").split(/\r?\n/).filter((l) => l.trim());
    const sep = L.some((l) => l.indexOf("\t") >= 0) ? "\t" : (L.some((l) => l.indexOf(";") >= 0) ? ";" : "\t");
    return L.map((l) => l.split(sep).map((x) => x.trim().replace(/^"(.*)"$/, "$1")));
  },

  importarColunas(cab) {
    const f = (x) => this.fold(x).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
    const regras = {
      titulo: (h) => /titulo/.test(h),
      processo: (h) => /processo/.test(h) && !/data|vara|status/.test(h),
      valor: (h) => /^valor/.test(h),
      motivo: (h) => /^(motivo|assunto|tipo)/.test(h),
      autor: (h) => /^(autor|cliente|nome|parte)/.test(h)
    };
    const col = {};
    cab.forEach((c, i) => {
      const h = f(c);
      if (!h) return;
      for (const k of ["titulo", "processo", "valor", "motivo", "autor"]) if (col[k] == null && regras[k](h)) { col[k] = i; break; }
    });
    return col.titulo != null && col.processo != null ? col : null;
  },

  importarValor(v) {
    if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
    let t = String(v || "").replace(/R\$\s*/i, "").trim();
    if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
    return this.lerValor(t);
  },

  importarLer(entrada) {
    const M = Array.isArray(entrada) ? entrada : this.importarMatrizTexto(entrada);
    let col = null, ini = 0;
    for (let r = 0; r < Math.min(10, M.length); r++) { const c = this.importarColunas(M[r] || []); if (c) { col = c; ini = r + 1; break; } }
    if (!col) col = { titulo: 0, autor: 1, motivo: 2, processo: 3, valor: 4 };
    const pega = (row, k) => col[k] == null ? "" : row[col[k]];
    const linhas = [];
    for (let r = ini; r < M.length; r++) {
      const row = M[r] || [];
      const titulo = String(pega(row, "titulo") == null ? "" : pega(row, "titulo")).replace(/\.0+$/, "").replace(/\D/g, "");
      const proc = String(pega(row, "processo") || "").replace(/\D/g, "");
      if (!titulo || proc.length !== 20) continue; // cabeçalho, vazia, total ou incompleta
      const vbruto = pega(row, "valor");
      const v = this.importarValor(vbruto);
      const vtxt = typeof vbruto === "number" ? vbruto.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : String(vbruto || "").trim();
      linhas.push({ linha: r + 1, titulo, autor: String(pega(row, "autor") || "").trim(), motivoTxt: String(pega(row, "motivo") || "").trim(), processo: this.formatarProcesso(proc), valor: v != null && v > 0 ? v : null, valorTxt: vtxt });
    }
    return linhas;
  },

  // 14/12/2026: uma consulta só (siengeFetchWithRetry já repete no 429/5xx), sempre com prazo: a conferência nunca trava.
  importarComPrazo(promessa, ms, msg) {
    let t;
    return Promise.race([promessa, new Promise((_, rej) => { t = setTimeout(() => rej(Object.assign(new Error(msg || "O Sienge não respondeu a tempo."), { prazo: true })), ms); })]).finally(() => clearTimeout(t));
  },
  async importarGet(caminho) {
    return this.importarComPrazo(window.relSiengeGet(caminho), 40000, "O Sienge não respondeu a tempo; tente Conferir de novo.");
  },

  /** O autor da planilha bate com o nome? Primeiro nome igual e, havendo, mais um nome em comum. */
  importarNomeBate(autor, nome) {
    const liga = { DE: 1, DA: 1, DO: 1, DAS: 1, DOS: 1, E: 1 };
    const ps = (t) => this.fold(t).toUpperCase().replace(/[^A-Z ]/g, " ").split(/\s+/).filter((w) => w.length >= 2 && !liga[w]);
    const a = ps(autor), n = ps(nome);
    if (!a.length || !n.length || a[0] !== n[0]) return false;
    return a.length < 2 || n.length < 2 || a.slice(1).some((w) => n.indexOf(w) > 0);
  },

  /** Cônjuge do cliente do título ou outro comprador do contrato com o nome do autor: { tipo, nome } ou null. */
  async importarVinculo(l, bill, get, api) {
    return this.importarComPrazo(this.importarVinculoSemPrazo(l, bill, get, api), 25000).catch(() => null);
  },
  async importarCliente(api, id) {
    if (!api || typeof api.getCustomer !== "function" || !id) return null;
    const c = this._impClientes || (this._impClientes = new Map());
    if (!c.has(String(id))) c.set(String(id), this.importarComPrazo(Promise.resolve(api.getCustomer(id)), 20000).catch(() => null));
    return c.get(String(id));
  },
  async importarVinculoSemPrazo(l, bill, get, api) {
    try {
      if (api && typeof api.getCustomer === "function") {
        const c = await this.importarCliente(api, l.customerId);
        const sp = c && (typeof window.legalSpouseRecord === "function" ? window.legalSpouseRecord(c) : (c.spouse || null));
        if (sp && sp.name && this.importarNomeBate(l.autor, sp.name)) return { tipo: "conjuge", nome: sp.name };
      }
    } catch (e) {}
    try {
      const r = await get("/sales-contracts?receivableBillId=" + encodeURIComponent(l.titulo));
      const contratos = (r && (r.results || r.data)) || (Array.isArray(r) ? r : []);
      for (const ct of contratos) {
        const pessoas = typeof window.salesContractPeople === "function" ? window.salesContractPeople(ct)
          : (ct.salesContractCustomers || []).map((p) => ({ id: p.id, name: p.name }));
        for (const p of pessoas) {
          if (String(p.id) === String(l.customerId) || !p.name) continue;
          if (this.importarNomeBate(l.autor, p.name)) return { tipo: p.spouse ? "conjuge" : "comprador", nome: p.name };
        }
        // Cônjuge de um comprador secundário.
        if (api && typeof api.getCustomer === "function") {
          for (const p of pessoas) {
            if (String(p.id) === String(l.customerId)) continue;
            try {
              const c = await this.importarCliente(api, p.id);
              const sp = c && typeof window.legalSpouseRecord === "function" ? window.legalSpouseRecord(c) : null;
              if (sp && sp.name && this.importarNomeBate(l.autor, sp.name)) return { tipo: "conjuge", nome: sp.name + ", cônjuge de " + (p.name || "outro comprador") };
            } catch (e) {}
          }
        }
      }
    } catch (e) {}
    return null;
  },

  importarFluxo(txt) {
    const f = this.fold(txt).replace(/\s+/g, " ").trim();
    const L = this.motivosDoCadastro();
    return L.find((m) => this.fold(m.nome) === f) || L.find((m) => f && (this.fold(m.nome).indexOf(f) >= 0 || f.indexOf(this.fold(m.nome)) >= 0)) || null;
  },

  async importarConferir() {
    const box = document.getElementById("pc-imp-prev"), btn = document.getElementById("pc-imp-gravar"), ver = document.getElementById("pc-imp-ver");
    const linhas = this.importarLer(this._impMatriz || (document.getElementById("pc-imp-txt") || {}).value);
    if (!linhas.length) { box.innerHTML = `<p class="cj-nota">Nenhuma linha reconhecida. Suba a planilha ou cole as linhas com as colunas Título, Autor, Motivo, Processo e Valor da causa (o título e o número do processo com 20 dígitos são obrigatórios).</p>`; return; }
    if (!this.motivos || !this.motivos.length) { try { await this.carregarMotivosFluxos(); } catch (e) {} }
    ver.disabled = true; btn.disabled = true;
    this._impClientes = new Map();
    const existentes = new Set((this.itens || []).map((it) => String(it.processo || "").replace(/\D/g, "")));
    const get = (c) => this.importarGet(c), api = window.SiengeApiService;
    const vistos = new Set(), inicio = Date.now();
    let i = 0, feitas = 0, parar = false;
    // 14/12/2026: progresso a cada linha, com o tempo, e botão para parar e ver o que já foi conferido.
    const progresso = () => {
      const seg = Math.round((Date.now() - inicio) / 1000);
      box.innerHTML = `<p class="cj-nota">Conferindo ${feitas} de ${linhas.length} no Sienge… · ${Math.floor(seg / 60)}:${String(seg % 60).padStart(2, "0")} <button type="button" class="btn btn-outline btn-sm" id="pc-imp-parar">Parar e mostrar o que já conferiu</button></p>`;
      const b = document.getElementById("pc-imp-parar"); if (b) b.onclick = () => { parar = true; b.disabled = true; b.textContent = "Parando…"; };
    };
    const relogio = setInterval(progresso, 1000);
    progresso();
    const um = async (l) => {
      try {
        const d = l.processo.replace(/\D/g, "");
        if (existentes.has(d)) { l.status = "pula"; l.aviso = "Já está em Processos."; return; }
        if (vistos.has(d)) { l.status = "pula"; l.aviso = "Repetido na planilha."; return; }
        vistos.add(d);
        const fl = this.importarFluxo(l.motivoTxt);
        if (!fl) { l.status = "erro"; l.aviso = "Motivo sem fluxo: " + l.motivoTxt; return; }
        l.fluxo = fl;
        l.etapa = this.etapasDoFluxo(fl.id)[0] || null;
        const bill = await get("/accounts-receivable/receivable-bills/" + encodeURIComponent(l.titulo));
        if (!bill || !bill.customerId) throw new Error("Título sem cliente no Sienge.");
        l.customerId = String(bill.customerId);
        l.companyId = String(bill.companyId || bill.debtorId || "").replace(/\D/g, "");
        let nome = bill.customerName || "";
        if (!nome) { const c = await this.importarCliente(api, l.customerId); nome = (c && c.name) || ""; }
        l.cliente = nome;
        if (!l.companyId) throw new Error("Título sem empresa no Sienge.");
        // Confere o nome: o primeiro nome do autor na planilha tem que estar no cadastro do título.
        const p1 = this.fold(l.autor).split(/\s+/)[0] || "";
        l.status = nome && p1 && this.fold(nome).indexOf(p1) < 0 ? "aviso" : "ok";
        // 12/12/2026: o processo costuma estar no nome do cônjuge ou de outro comprador do contrato. Antes de avisar,
        // confere o cônjuge do cliente e os compradores do contrato do título; achando, grava no cliente do título.
        if (l.status === "aviso") {
          const v = await this.importarVinculo(l, bill, get, api);
          if (v) { l.status = "ok"; l.vinculo = v.tipo; l.vinculoNome = v.nome; l.aviso = "Processo no nome do " + (v.tipo === "conjuge" ? "cônjuge" : "comprador secundário") + " (" + v.nome + "); fica no cliente do título."; }
        }
        if (l.status === "aviso") l.aviso = "O nome da planilha não bate com o cliente do título, nem com o cônjuge ou outro comprador do contrato. Confira.";
        if (l.valor == null) l.aviso = (l.aviso ? l.aviso + " " : "") + "Sem valor da causa (" + (l.valorTxt || "vazio") + ").";
      } catch (e) { l.status = "erro"; l.aviso = (e && e.message) || String(e); }
    };
    const trab = async () => { while (i < linhas.length && !parar) { await um(linhas[i++]); feitas++; progresso(); } };
    try {
      await Promise.all([trab(), trab()]);
    } catch (e) { console.warn("[processos] conferência:", e); }
    finally {
      clearInterval(relogio);
      linhas.forEach((l) => { if (!l.status) { l.status = "erro"; l.aviso = "Não conferida (parada antes). Toque em Conferir de novo."; } });
      this._imp = linhas;
      ver.disabled = false;
      this.importarDesenhar();
    }
  },

  importarDesenhar() {
    const linhas = this._imp || [];
    const box = document.getElementById("pc-imp-prev"), btn = document.getElementById("pc-imp-gravar");
    if (!box || !btn) return;
    const so = !!(document.getElementById("pc-imp-so") || {}).checked;
    const vis = so ? linhas.filter((l) => l.status === "erro" || l.status === "aviso") : linhas;
    const n = (s) => linhas.filter((l) => l.status === s).length;
    const chip = { ok: "✓", aviso: "⚠️", erro: "✗", pula: "—" };
    box.innerHTML = `<p class="cj-nota"><b>${n("ok") + n("aviso")}</b> para gravar${n("aviso") ? " (" + n("aviso") + " com aviso)" : ""} · ${n("pula")} pulada(s) · ${n("erro")} com erro.</p>
      <div class="cc-scroll"><table class="cc-table pc-imp-tab"><colgroup><col style="width:34px"><col style="width:44px"><col style="width:56px"><col style="width:12%"><col style="width:12%"><col style="width:11%"><col style="width:11%"><col style="width:12%"><col style="width:88px"><col style="width:26%"></colgroup><thead><tr><th></th><th>Linha</th><th>Título</th><th>Autor (planilha)</th><th>Cliente do título</th><th>Empresa</th><th>Fluxo · etapa 1</th><th>Processo</th><th>Valor</th><th>Observação</th></tr></thead><tbody>
      ${vis.map((l) => `<tr class="is-${l.status}"><td>${chip[l.status] || ""}</td><td>${l.linha || ""}</td><td>${this.esc(l.titulo)}</td><td>${this.esc(l.autor)}</td><td>${this.esc(l.customerId ? l.customerId + " - " + (l.cliente || "") : "")}</td><td>${this.esc(l.companyId ? l.companyId + " - " + this.nomeEmpresa(l.companyId) : "")}</td><td>${this.esc(l.fluxo ? l.fluxo.nome + (l.etapa ? " · " + l.etapa.nome : "") : "")}</td><td>${this.esc(l.processo)}</td><td>${l.valor != null ? this.esc(l.valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })) : "—"}</td><td class="pc-imp-obs">${this.esc(l.aviso || "")}</td></tr>`).join("")}
      </tbody></table></div>`;
    box.querySelectorAll(".pc-imp-tab td").forEach((td) => { if (td.textContent.trim()) td.title = td.textContent.trim(); });
    btn.disabled = !(n("ok") + n("aviso"));
    btn.textContent = "Gravar " + (n("ok") + n("aviso"));
  },

  async importarGravar() {
    const L = (this._imp || []).filter((l) => l.status === "ok" || l.status === "aviso");
    if (!L.length) return;
    const D = this.dados();
    if (!D) { alert("O banco de dados não está disponível."); return; }
    const btn = document.getElementById("pc-imp-gravar"), box = document.getElementById("pc-imp-prev");
    btn.disabled = true;
    const u = (window.AppState && window.AppState.currentUser) || {};
    const por = u.name || u.nome || u.email || "";
    let ok = 0; const erros = [];
    for (let k = 0; k < L.length; k++) {
      const l = L[k];
      btn.textContent = "Gravando " + (k + 1) + "/" + L.length + "…";
      const agora = new Date().toISOString();
      const id = "pc_" + Date.now() + "_" + k;
      const emp = l.companyId, nEmp = this.nomeEmpresa(emp);
      const rotulo = l.customerId + " - " + (l.cliente || l.autor);
      try {
        await D.tabela("processos_contra").gravar(id, {
          parteTipo: "cliente", parteId: l.customerId, parteNome: l.cliente || l.autor, parteRotulo: rotulo, customerId: l.customerId,
          companyId: emp, companyName: nEmp, autorTipo: "cliente", poloEmpresa: "reu",
          autorNome: l.autor || rotulo, reuNome: emp + (nEmp ? " - " + nEmp : ""),
          valorCausa: l.valor, processo: l.processo, motivo: l.fluxo.nome, motivoId: l.fluxo.id, anexos: [],
          createdAt: agora, createdBy: por,
          etapaAtualId: (l.etapa && l.etapa.id) || "", etapaInicioEm: agora, etapasConcluidas: {}, status: "andamento", atualizadoEm: agora,
          origem: "importacao", autorVinculo: l.vinculo || "", autorVinculoNome: l.vinculoNome || "", importadoEm: agora, importadoPor: por, tituloImportado: l.titulo, valorObs: l.valor == null ? (l.valorTxt || "") : ""
        });
        ok++; l.status = "pula"; l.aviso = "Gravado.";
      } catch (e) { erros.push(l.titulo + ": " + ((e && e.message) || e)); }
    }
    box.insertAdjacentHTML("afterbegin", `<p class="cj-nota"><b>${ok}</b> processo(s) gravado(s).${erros.length ? " Erros: " + this.esc(erros.join("; ")) : ""}</p>`);
    btn.textContent = "Gravado";
    await this.carregar();
  },

  async excluir(id) {
    if (!this.podeEditar()) return;
    const ok = typeof window.mouraConfirm === "function"
      ? await window.mouraConfirm("Excluir este processo contra?")
      : confirm("Excluir este processo?");
    if (!ok) return;
    const D = this.dados();
    if (!D) return;
    try {
      await D.tabela("processos_contra").excluir(id);
      await this.carregar();
    } catch (e) {
      alert("Não consegui excluir: " + ((e && e.message) || e));
    }
  }
};

window.ProcessoContraApp = ProcessoContraApp;
document.addEventListener("tabChanged", function (e) {
  if (e && e.detail === "processo-contra" && window.ProcessoContraApp) ProcessoContraApp.init();
});
