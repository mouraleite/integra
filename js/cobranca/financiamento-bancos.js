/* Financiamento → Configurações → aba Bancos.
 * Banco de cada centro de custo (agrupado por empresa): banco, titularidade, agência, produto e número da conta.
 * Os centros de custo e as empresas vêm do Sienge (SiengeApiService). Os bancos ficam em
 * DadosNucleo.lerConfig/gravarConfig("financiamento_bancos"): { centros: { "<idCentroCusto>": { contas: [...] } } }.
 */
const FinanciamentoBancosApp = {
  DOC: "financiamento_bancos",
  centros: [],
  empresas: [],
  dados: {},
  carregando: false,
  erro: "",
  empresaId: "TODAS",
  busca: "",

  BANCOS: ["Banco do Brasil", "Bradesco", "Caixa Econômica Federal", "Inter", "Itaú", "Santander", "Sicoob", "Sicredi", "BTG Pactual", "Safra"],
  PRODUTOS: ["Conta corrente", "Conta poupança", "Conta pagamento", "Conta vinculada", "Conta garantida"],

  esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },

  fold(v) {
    return String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  },

  podeEditar() {
    return typeof window.hasCrmPerm === "function" && window.hasCrmPerm("sub_financiamento_geral_config_editar") === true;
  },

  /* Troca entre as abas Etapas e Bancos da tela de Configurações. */
  abrirAba(aba) {
    const bancos = aba === "bancos";
    const etapas = document.getElementById("fin-config-etapas");
    const painel = document.getElementById("fin-config-bancos");
    if (etapas) etapas.style.display = bancos ? "none" : "";
    if (painel) painel.style.display = bancos ? "" : "none";
    document.querySelectorAll("[data-fin-cfg-aba]").forEach((btn) => {
      const ativo = btn.getAttribute("data-fin-cfg-aba") === aba;
      btn.classList.toggle("is-active", ativo);
      btn.setAttribute("aria-selected", ativo ? "true" : "false");
    });
    if (bancos) this.init();
  },

  async init() {
    const root = document.getElementById("fin-bancos-root");
    if (!root || this.carregando) return;
    this.carregando = true;
    this.erro = "";
    root.innerHTML = `<div class="ml-load"><div class="loading-spinner" aria-hidden="true"></div><div class="loading-status-text">Carregando centros de custo e bancos…</div></div>`;
    try {
      await this.carregar();
    } catch (e) {
      this.erro = (e && e.message) || String(e);
    }
    this.carregando = false;
    if (this.erro && !this.centros.length) {
      root.innerHTML = `<p class="cj-nota">Não consegui carregar os centros de custo: ${this.esc(this.erro)}</p>`;
      return;
    }
    this.renderCasca();
    this.pintar();
  },

  async carregar() {
    const api = typeof SiengeApiService !== "undefined" ? SiengeApiService : window.SiengeApiService;
    if (!api) throw new Error("A consulta ao Sienge não está disponível.");
    const [ccs, emps, snap] = await Promise.all([
      api.getCostCenters(),
      typeof api.getCompanies === "function" ? api.getCompanies().catch(() => []) : Promise.resolve([]),
      window.DadosNucleo && typeof window.DadosNucleo.lerConfig === "function"
        ? window.DadosNucleo.lerConfig(this.DOC, "config", { fresco: true }).catch(() => null)
        : Promise.resolve(null)
    ]);
    this.centros = (Array.isArray(ccs) ? ccs : []).slice().sort((a, b) => Number(a.id) - Number(b.id));
    this.empresas = Array.isArray(emps) ? emps : [];
    const existe = snap && (typeof snap.exists === "function" ? snap.exists() : snap.exists);
    const doc = existe ? (snap.data() || {}) : {};
    this.dados = doc && typeof doc.centros === "object" && doc.centros ? doc.centros : {};
  },

  empresaDoCentro(cc) {
    return String((cc && (cc.idCompany != null ? cc.idCompany : cc.companyId)) || "");
  },

  nomeEmpresa(id) {
    const emp = (this.empresas || []).find((c) => String(c.id) === String(id));
    const nome = String((emp && (emp.name || emp.tradeName || emp.corporateName)) || "").trim().toUpperCase();
    return nome;
  },

  contasDe(ccId) {
    const reg = this.dados && this.dados[String(ccId)];
    return reg && Array.isArray(reg.contas) ? reg.contas : [];
  },

  itensEmpresa() {
    const ids = [];
    this.centros.forEach((cc) => {
      const id = this.empresaDoCentro(cc);
      if (id && ids.indexOf(id) < 0) ids.push(id);
    });
    ids.sort((a, b) => Number(a) - Number(b));
    return ids.map((id) => ({ id: id, label: id + " - " + (this.nomeEmpresa(id) || "EMPRESA " + id) }));
  },

  renderCasca() {
    const root = document.getElementById("fin-bancos-root");
    if (!root) return;
    const edita = this.podeEditar();
    const select = window.MlSelectUnico
      ? window.MlSelectUnico.html({
        id: "fb-emp",
        label: "Empresa",
        items: this.itensEmpresa(),
        selectedId: this.empresaId,
        todos: { id: "TODAS", label: "Todas as empresas" },
        largura: "420px"
      })
      : "";
    root.innerHTML = `<div class="fb-topo">
        <p class="cj-nota">${edita ? "Cadastre o banco de cada centro de custo, separado por empresa. Um centro pode ter mais de um banco." : "Consulta dos bancos de cada centro de custo. Para cadastrar ou alterar é preciso ter permissão de editar."}</p>
        <div class="fb-barra">
          ${select}
          <div class="search-box-wrapper fb-busca">
            <input type="text" id="fb-busca" class="search-input" placeholder="Pesquise por centro de custo, empreendimento ou banco..." style="font-style: italic;" autocomplete="off" value="${this.esc(this.busca)}">
            <i data-lucide="search" class="search-icon"></i>
          </div>
          <button type="button" class="btn btn-primary" id="fb-limpar" title="Limpar busca e empresa">
            <i data-lucide="eraser" style="width:14px;height:14px;"></i> Limpar
          </button>
        </div>
      </div>
      <div id="fb-lista"></div>`;
    if (window.MlSelectUnico) {
      window.MlSelectUnico.bind("fb-emp", {
        onSelect: (id) => {
          this.empresaId = id || "TODAS";
          this.pintar();
        }
      });
    }
    const busca = document.getElementById("fb-busca");
    if (busca) busca.addEventListener("input", () => {
      this.busca = busca.value || "";
      this.pintar();
    });
    const limpar = document.getElementById("fb-limpar");
    if (limpar) limpar.addEventListener("click", () => this.limparFiltros());
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  },

  limparFiltros() {
    this.busca = "";
    this.empresaId = "TODAS";
    this.renderCasca();
    this.pintar();
  },

  visiveis() {
    const q = this.fold(this.busca);
    return this.centros.filter((cc) => {
      if (this.empresaId !== "TODAS" && this.empresaDoCentro(cc) !== String(this.empresaId)) return false;
      if (!q) return true;
      const contas = this.contasDe(cc.id).map((c) => [c.banco, c.titularidade, c.agencia, c.produto, c.conta].join(" ")).join(" ");
      return this.fold([cc.id, cc.name, contas].join(" ")).indexOf(q) >= 0;
    });
  },

  pintar() {
    const lista = document.getElementById("fb-lista");
    if (!lista) return;
    const edita = this.podeEditar();
    const centros = this.visiveis();
    if (!centros.length) {
      lista.innerHTML = `<div class="cc-scroll"><table class="cc-table"><tbody><tr><td colspan="8" style="text-align:center;padding:30px;white-space:normal;">Nenhum centro de custo encontrado.</td></tr></tbody></table></div>`;
      return;
    }
    const grupos = new Map();
    centros.forEach((cc) => {
      const emp = this.empresaDoCentro(cc) || "0";
      if (!grupos.has(emp)) grupos.set(emp, []);
      grupos.get(emp).push(cc);
    });
    const ordem = Array.from(grupos.keys()).sort((a, b) => Number(a) - Number(b));
    lista.innerHTML = ordem.map((emp) => {
      const ccs = grupos.get(emp);
      const comBanco = ccs.filter((cc) => this.contasDe(cc.id).length).length;
      const nome = emp === "0" ? "SEM EMPRESA" : (this.nomeEmpresa(emp) || "EMPRESA " + emp);
      const linhas = ccs.map((cc) => this.linhasCentroHtml(cc, edita)).join("");
      return `<section class="fb-empresa" aria-label="Empresa ${this.esc(nome)}">
        <div class="fb-empresa-cab"><strong>${emp === "0" ? "" : this.esc(emp) + " - "}${this.esc(nome)}</strong><span>${ccs.length} centro${ccs.length === 1 ? "" : "s"} de custo · ${comBanco} com banco</span></div>
        <div class="cc-scroll">
          <table class="cc-table is-confortavel fb-table">
            <colgroup>
              <col style="width:70px"><col><col style="width:15%"><col style="width:16%"><col style="width:80px"><col style="width:13%"><col style="width:120px"><col style="width:120px">
            </colgroup>
            <thead><tr><th>CC</th><th>Empreendimento</th><th>Banco</th><th>Titularidade</th><th>Agência</th><th>Produto</th><th>Nº da conta</th><th class="is-right">Ações</th></tr></thead>
            <tbody>${linhas}</tbody>
          </table>
        </div>
      </section>`;
    }).join("");
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  },

  linhasCentroHtml(cc, edita) {
    const ccId = this.esc(cc.id);
    const nome = String(cc.name || "").trim();
    const contas = this.contasDe(cc.id);
    const celCc = (primeira) => primeira
      ? `<td><strong>${ccId}</strong></td><td class="fb-nome" title="${this.esc(nome)}">${this.esc(nome || "—")}</td>`
      : `<td></td><td></td>`;
    if (!contas.length) {
      const acoes = edita ? botoesAcaoHtml([{ icone: "plus", title: "Adicionar banco", onclick: `FinanciamentoBancosApp.abrirForm('${ccId}')` }]) : "";
      return `<tr>${celCc(true)}<td colspan="5" class="fb-vazio">Nenhum banco cadastrado</td><td class="is-right tvig-acoes">${acoes}</td></tr>`;
    }
    return contas.map((c, i) => {
      const cid = /^[a-zA-Z0-9_-]+$/.test(String(c.id || "")) ? this.esc(c.id) : "";
      const acoes = edita && cid ? botoesAcaoHtml([
        i === 0 ? { icone: "plus", title: "Adicionar outro banco", onclick: `FinanciamentoBancosApp.abrirForm('${ccId}')` } : null,
        { tipo: "editar", onclick: `FinanciamentoBancosApp.abrirForm('${ccId}','${cid}')` },
        { tipo: "excluir", onclick: `FinanciamentoBancosApp.excluir('${ccId}','${cid}')` }
      ]) : "";
      const cel = (v) => `<td title="${this.esc(v || "")}">${this.esc(v || "—")}</td>`;
      return `<tr>${celCc(i === 0)}${cel(c.banco)}${cel(c.titularidade)}${cel(c.agencia)}${cel(c.produto)}${cel(c.conta)}<td class="is-right tvig-acoes">${acoes}</td></tr>`;
    }).join("");
  },

  abrirForm(ccId, contaId) {
    if (!this.podeEditar()) return;
    const cc = this.centros.find((x) => String(x.id) === String(ccId));
    if (!cc) return;
    const atual = contaId ? this.contasDe(ccId).find((c) => String(c.id) === String(contaId)) : null;
    const v = (campo) => this.esc(atual ? atual[campo] || "" : "");
    const antigo = document.getElementById("fb-pop");
    if (antigo) antigo.remove();
    const emp = this.empresaDoCentro(cc);
    const pop = document.createElement("div");
    pop.id = "fb-pop";
    pop.className = "cj-pop";
    pop.innerHTML = `<div class="cj-pop-box fb-form-box">
      <div class="cj-pop-head"><h3>${atual ? "Editar banco" : "Adicionar banco"}</h3><button type="button" class="btn btn-fechar" id="fb-fechar">Fechar</button></div>
      <p class="fb-form-ref">${this.esc(cc.id)} - ${this.esc(cc.name || "")}<br><span>${this.esc(emp)} - ${this.esc(this.nomeEmpresa(emp) || "")}</span></p>
      <div class="fb-form">
        <label>Banco<input type="text" id="fb-banco" list="fb-bancos-lista" value="${v("banco")}" autocomplete="off"></label>
        <label>Titularidade da conta<input type="text" id="fb-titularidade" value="${v("titularidade")}" autocomplete="off"></label>
        <label>Agência<input type="text" id="fb-agencia" value="${v("agencia")}" autocomplete="off"></label>
        <label>Produto<input type="text" id="fb-produto" list="fb-produtos-lista" value="${v("produto")}" autocomplete="off"></label>
        <label class="is-largo">Número da conta<input type="text" id="fb-conta" value="${v("conta")}" autocomplete="off"></label>
        <datalist id="fb-bancos-lista">${this.BANCOS.map((b) => `<option value="${this.esc(b)}">`).join("")}</datalist>
        <datalist id="fb-produtos-lista">${this.PRODUTOS.map((p) => `<option value="${this.esc(p)}">`).join("")}</datalist>
      </div>
      <p class="fb-form-erro" id="fb-erro" role="alert"></p>
      <div class="fb-form-acoes"><button type="button" class="btn btn-primary" id="fb-salvar">Salvar</button></div>
    </div>`;
    document.body.appendChild(pop);
    document.getElementById("fb-fechar").addEventListener("click", () => pop.remove());
    pop.addEventListener("click", (ev) => { if (ev.target === pop) pop.remove(); });
    document.getElementById("fb-salvar").addEventListener("click", () => this.salvar(String(ccId), atual ? String(atual.id) : ""));
    const primeiro = document.getElementById("fb-banco");
    if (primeiro) primeiro.focus();
  },

  async salvar(ccId, contaId) {
    if (!this.podeEditar() || this._gravando) return;
    const lido = (id) => String((document.getElementById(id) || {}).value || "").trim();
    const erro = document.getElementById("fb-erro");
    const conta = {
      banco: lido("fb-banco"),
      titularidade: lido("fb-titularidade"),
      agencia: lido("fb-agencia"),
      produto: lido("fb-produto"),
      conta: lido("fb-conta")
    };
    if (!conta.banco || !conta.conta) {
      if (erro) erro.textContent = "Informe o banco e o número da conta.";
      return;
    }
    const lista = this.contasDe(ccId).map((c) => Object.assign({}, c));
    if (contaId) {
      const i = lista.findIndex((c) => String(c.id) === String(contaId));
      if (i >= 0) lista[i] = Object.assign({}, lista[i], conta);
      else lista.push(Object.assign({ id: contaId }, conta));
    } else {
      lista.push(Object.assign({ id: "b-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6) }, conta));
    }
    const botao = document.getElementById("fb-salvar");
    if (botao) { botao.disabled = true; botao.textContent = "Salvando…"; }
    this._gravando = true;
    try {
      await this.gravarCentro(ccId, lista);
      const pop = document.getElementById("fb-pop");
      if (pop) pop.remove();
      this.pintar();
    } catch (e) {
      if (erro) erro.textContent = "Não consegui gravar: " + ((e && e.message) || e);
      if (botao) { botao.disabled = false; botao.textContent = "Salvar"; }
    } finally {
      this._gravando = false;
    }
  },

  async excluir(ccId, contaId) {
    if (!this.podeEditar() || this._gravando) return;
    const msg = "Excluir este banco do centro de custo " + ccId + "?";
    const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm(msg) : window.confirm(msg);
    if (!ok) return;
    const lista = this.contasDe(ccId).filter((c) => String(c.id) !== String(contaId)).map((c) => Object.assign({}, c));
    this._gravando = true;
    try {
      await this.gravarCentro(String(ccId), lista);
      this.pintar();
    } catch (e) {
      alert("Não consegui excluir: " + ((e && e.message) || e));
    } finally {
      this._gravando = false;
    }
  },

  /* Grava só o centro alterado (merge), para duas pessoas editando centros diferentes não se sobrescreverem. */
  async gravarCentro(ccId, contas) {
    if (!window.DadosNucleo || typeof window.DadosNucleo.gravarConfig !== "function") {
      throw new Error("O banco de dados do Integra não está disponível.");
    }
    const u = window.currentUser || (window.AppState && AppState.currentUser) || {};
    const registro = {
      contas: contas,
      atualizadoEm: new Date().toISOString(),
      por: u.name || u.nome || u.email || ""
    };
    await window.DadosNucleo.gravarConfig(this.DOC, { centros: { [String(ccId)]: registro } }, { merge: true });
    this.dados = Object.assign({}, this.dados, { [String(ccId)]: registro });
  }
};

window.FinanciamentoBancosApp = FinanciamentoBancosApp;
