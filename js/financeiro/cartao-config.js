/**
 * Contas a Pagar · Cartão de crédito · Configurações
 *
 * Tela própria (menu: abaixo de Cartão de crédito) com o que vale para a conciliação de todos os cartões:
 *  - Empresas de cada cartão: só os títulos dessas empresas entram na busca e nos alertas "pode ser do cartão".
 *  - Departamentos de cada colaborador que tem cartão (um ou mais, da lista do Sienge). Vale para todos os
 *    cartões da pessoa (Clara e Itaú): a compra só casa com título de um desses departamentos.
 *  - Nome de cada cartão (final + nome, ex.: 7130 = "Anúncios Avaré"): aparece ao lado do cartão nas despesas.
 *  - Centros de custo de cada cartão (ex.: 7130 = 13901 e 14001): usados no quadro "Abatimento de adiantamento"
 *    da conciliação (débitos de anúncio do cartão × notas × saldo de adiantamento do mesmo centro de custo).
 * Grava em CONFIG_CARTOES (js/financeiro/cartao-conciliacao.js), o mesmo documento que a conciliação lê.
 */
const CartaoConfigApp = {
  ROOT: "cartao-config-root",
  state: null,

  base() {
    return window.CartaoConciliacaoApp;
  },

  esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  },

  /** Nome para mostrar: "ISRAEL MENDES" vira "Israel Mendes"; nome já escrito normal fica como está. */
  nomeBonito(n) {
    const s = String(n || "").trim();
    if (s !== s.toUpperCase()) return s;
    return s.toLowerCase().replace(/(^|\s)(\S)/g, (m, a, b) => a + b.toUpperCase())
      .replace(/\s(De|Da|Do|Dos|Das|E)\s/g, (m) => m.toLowerCase());
  },

  apps() {
    return Object.keys(CARTOES_CONCILIACAO).map((k) => ({ k, c: CARTOES_CONCILIACAO[k], app: window[CARTOES_CONCILIACAO[k].app] })).filter((x) => x.app);
  },

  /**
   * Colaboradores com cartão: os das faturas importadas (todos os cartões), os já cadastrados aqui e os que tinham
   * departamento no formato antigo (por cartão físico). Cada um com os cartões em que aparece.
   */
  colaboradores() {
    const b = this.base();
    const mapa = new Map();
    const pegar = (nome) => {
      let k = b.chaveColaborador(nome);
      if (!k) return null;
      if (!mapa.has(k)) k = [...mapa.keys()].find((x) => b.mesmaPessoa(x, k)) || k;
      if (!mapa.has(k)) mapa.set(k, { chave: k, nome: "", cartoes: new Map() });
      const m = mapa.get(k);
      const bonito = this.nomeBonito(nome);
      if (!m.nome || (m.nome === m.nome.toUpperCase() && bonito !== bonito.toUpperCase())) m.nome = bonito;
      return m;
    };
    this.apps().forEach(({ k, c, app }) => {
      const f = app.state && app.state.fatura;
      (f ? f.linhas : []).forEach((l) => {
        if (l.tipo !== "compra" || !l.portador) return;
        const m = pegar(l.portador);
        if (!m) return;
        if (!m.cartoes.has(k)) m.cartoes.set(k, { rotulo: c.rotulo, finais: new Set() });
        if (!m.email && /@mouraleite\.com\.br$/.test(String(l.email || ""))) m.email = String(l.email);
        if (l.final) m.cartoes.get(k).finais.add(String(l.final));
      });
    });
    const st = this.state;
    Object.keys(st.colaboradores).forEach((k) => { const m = pegar(st.colaboradores[k].nome || k); if (m) m.chave = k; });
    return [...mapa.values()].sort((a, b2) => a.nome.localeCompare(b2.nome, "pt-BR"));
  },

  /** Rascunho a partir do que está gravado; departamento antigo (por cartão) vira o do colaborador. */
  montarRascunho() {
    const b = this.base();
    const dados = CONFIG_CARTOES.dados || {};
    // Cada colaborador com a lista de departamentos (o formato antigo tinha um só).
    const colaboradores = {};
    Object.keys(dados.colaboradores || {}).forEach((k) => {
      const c = dados.colaboradores[k] || {};
      colaboradores[k] = {
        nome: c.nome || k,
        departamentos: b.depsDoColaborador(c).map((d) => ({ id: String(d.id), nome: d.nome || "" })),
        tirados: (Array.isArray(c.tirados) ? c.tirados : []).map(String),
        email: String(c.email || ""),
        cartoes: (Array.isArray(c.cartoes) ? c.cartoes : []).map((x) => ({
          final: String(x.final || ""), nome: String(x.nome || ""),
          centros: (Array.isArray(x.centros) ? x.centros : []).map((cc) => ({ id: String(cc.id), nome: String(cc.nome || "") }))
        }))
      };
    });
    // Mesmo colaborador gravado com dois nomes (Clara e Itaú): junta no primeiro.
    Object.keys(colaboradores).forEach((k) => {
      const outro = Object.keys(colaboradores).find((x) => x !== k && colaboradores[x] && colaboradores[k] && b.mesmaPessoa(x, k));
      if (!outro || !colaboradores[k]) return;
      const a = colaboradores[outro];
      const c = colaboradores[k];
      c.departamentos.forEach((d) => { if (!a.departamentos.some((x) => x.id === d.id)) a.departamentos.push(d); });
      c.cartoes.forEach((x) => { if (!a.cartoes.some((y) => y.final && y.final === x.final)) a.cartoes.push(x); });
      a.tirados = [...new Set(a.tirados.concat(c.tirados))];
      if (!a.email) a.email = c.email;
      delete colaboradores[k];
    });
    const empresas = {};
    Object.keys(CARTOES_CONCILIACAO).forEach((k) => {
      empresas[k] = b.cfgDe(k).empresas.slice();
      const antigos = b.cfgDe(k).departamentos || {};
      Object.keys(antigos).forEach((ch) => {
        const d = antigos[ch];
        const chave = d && d.portador ? b.chaveColaborador(d.portador) : "";
        if (!chave || !d.id) return;
        if (!colaboradores[chave]) colaboradores[chave] = { nome: this.nomeBonito(d.portador), departamentos: [], cartoes: [] };
        const lista = colaboradores[chave].departamentos;
        if (!lista.some((x) => x.id === String(d.id))) lista.push({ id: String(d.id), nome: d.nome || "" });
      });
    });
    const lb = dados.lembrete || {};
    const lembrete = {
      ativo: !!lb.ativo,
      diaSemana: lb.diaSemana != null ? Number(lb.diaSemana) : 1,
      cartoes: Array.isArray(lb.cartoes) ? lb.cartoes.map(String) : ["clara"]
    };
    return { empresas, colaboradores, lembrete };
  },

  async init() {
    const b = this.base();
    const root = document.getElementById(this.ROOT);
    if (!root || !b) return;
    if (!this.state) this.state = { carregando: true, colabAberto: false, empresas: {}, colaboradores: {}, aberto: {}, consulta: {}, depAberto: "", depConsulta: "", listaEmp: null, listaDep: null, erro: "", aviso: "", novo: "", alterado: false };
    if (this.state.alterado) { this.render(); return; }
    this.state.carregando = true;
    this.render();
    // Configurações gravadas e as faturas importadas de cada cartão (para listar quem tem cartão).
    await b.carregarConfig();
    await Promise.all(this.apps().map(({ app }) => (app.state.carregado || app.state.carregando ? null : app.carregar())));
    Object.assign(this.state, this.montarRascunho(), { carregando: false });
    await this.lerStatusLembrete();
    this.render();
    if (!this.state.listaEmp || !this.state.listaDep || !this.state.listaCc) await this.carregarListas();
  },

  /** Empresas e departamentos do Sienge (com cache no Integra). */
  async carregarListas() {
    const s = this.state;
    // Serviço do Sienge do Integra (SiengeApiService); empresa nova no Sienge entra sozinha na lista.
    const api = window.SiengeApiService || window.SiengeAPI;
    let emps = [];
    let deps = [];
    try {
      if (api && typeof api.getCompanies === "function") {
        const r = await api.getCompanies(false);
        emps = (Array.isArray(r) ? r : (r && r.results) || []).map((e) => ({ id: String(e.id), name: String(e.name || e.tradeName || e.companyName || "").trim() }));
      }
    } catch (e) { console.warn("[Configurações cartão] empresas", e); }
    try {
      if (api && typeof api.getDepartments === "function") {
        const vistos = new Set();
        deps = ((await api.getDepartments(false)) || []).map((d) => ({ id: String(d.id), nome: String(d.name || "").trim() }))
          .filter((d) => d.nome && !vistos.has(d.id) && vistos.add(d.id));
      }
    } catch (e) { console.warn("[Configurações cartão] departamentos", e); }
    // Empresas e departamentos já escolhidos continuam aparecendo mesmo se o Sienge não devolver.
    Object.keys(s.empresas).forEach((k) => s.empresas[k].forEach((id) => { if (!emps.some((e) => e.id === id)) emps.push({ id, name: "" }); }));
    Object.keys(s.colaboradores).forEach((k) => {
      (s.colaboradores[k].departamentos || []).forEach((d) => {
        if (d && d.id && !deps.some((x) => x.id === String(d.id))) deps.push({ id: String(d.id), nome: d.nome || "" });
      });
    });
    let ccs = [];
    try {
      if (api && typeof api.getCostCenters === "function") {
        const vistos = new Set();
        ccs = ((await api.getCostCenters()) || []).map((c) => ({ id: String(c.id), nome: String(c.name || "").trim() }))
          .filter((c) => c.id && !vistos.has(c.id) && vistos.add(c.id));
      }
    } catch (e) { console.warn("[Configurações cartão] centros de custo", e); }
    Object.keys(s.colaboradores).forEach((k) => ((s.colaboradores[k].cartoes) || []).forEach((x) => (x.centros || []).forEach((c) => {
      if (c && c.id && !ccs.some((y) => y.id === String(c.id))) ccs.push({ id: String(c.id), nome: c.nome || "" });
    })));
    s.listaCc = ccs.sort((a, b) => Number(a.id) - Number(b.id));
    s.listaEmp = emps.sort((a, b) => Number(a.id) - Number(b.id));
    s.listaDep = deps.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    s.erro = !emps.length && !deps.length ? "Não consegui carregar as empresas e os departamentos do Sienge. Tente de novo em alguns minutos." : "";
    this.render();
  },

  estilos() {
    const b = this.base();
    return `${window.CartaoClaraApp && typeof CartaoClaraApp.estilos === "function" ? CartaoClaraApp.estilos() : ""}${b ? b.estilos() : ""}
    <style>
      .ccfg-emp{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:8px 0 4px;}
      .ccfg-dep .ml-emp-filter-label{display:none;}
      .ccfg-dep .ml-emp-filter{max-width:420px;width:100%;min-width:0;box-sizing:border-box;}
      .ccfg-dep-nomes{margin-top:4px;font-size:.75rem;color:#64748b;}
      .ccfg-novo{display:flex;gap:8px;align-items:flex-end;margin:8px 0;}
      .ccfg-novo input{height:40px;width:100%;box-sizing:border-box;}
      .ccfg-novo .btn{height:40px;margin:0;display:inline-flex;align-items:center;gap:6px;}
      .ccfg-titulo{display:flex;align-items:center;justify-content:space-between;gap:10px;cursor:pointer;user-select:none;}
      .ccfg-titulo .tvig-section-title{margin:0;}
      .ccfg-titulo small{font-weight:500;color:#64748b;font-size:.78rem;margin-left:6px;}
      .ccfg-seta{display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:6px;color:#1b8253;}
      .ccfg-seta:hover{background:#e8f5ee;}
      .ccfg-seta svg{transition:transform .2s ease;}
      .ccfg-seta.is-aberto svg{transform:rotate(180deg);}
      .ccfg-cartao{display:flex;gap:6px;align-items:center;margin:0 0 4px;}
      .ccfg-cartao .ccla-campo{height:34px;box-sizing:border-box;}
      .ccfg-cartao .ccfg-final{width:78px;flex:0 0 78px;}
      .ccfg-cartao .ccfg-nome{flex:1 1 auto;min-width:0;}
      .ccfg-cartao-bloco{margin:0 0 8px;}
      .ccfg-cartao-bloco:not(:has(.ccfg-cc)){margin:0 0 4px;}
      .ccfg-cc .ml-emp-filter-label{display:none;}
      .ccfg-cc .ml-emp-filter{width:100%;min-width:0;box-sizing:border-box;}
      .ccfg-cc .ml-emp-filter-btn{height:34px;}
      .ccfg-mais{background:none;border:none;color:#1b8253;font-size:.78rem;font-weight:600;cursor:pointer;padding:2px 0;display:inline-flex;align-items:center;gap:4px;}
      .ccfg-mais svg{width:14px;height:14px;}
      .ccfg-email{display:block;width:100%;max-width:260px;height:32px;box-sizing:border-box;margin-top:4px;font-size:.8rem;}
      .ccfg-falta{display:block;margin-top:2px;font-size:.72rem;font-weight:600;color:#b45309;}
      .ccfg-lemb{display:flex;flex-wrap:wrap;gap:12px 18px;align-items:flex-end;margin:8px 0;}
      .ccfg-lemb .ml-sel{width:200px;}
      .ccfg-lemb .btn{height:40px;margin:0;display:inline-flex;align-items:center;gap:6px;}
      .ccfg-lemb-cart{display:flex;gap:12px;align-items:center;height:40px;}
      .ccfg-lemb-msg{margin:6px 0 0;font-size:.82rem;}
      @media (max-width:900px){.ccfg-emp{grid-template-columns:1fr;}}
    </style>`;
  },

  render() {
    const root = document.getElementById(this.ROOT);
    const s = this.state;
    if (!root || !s) return;
    if (s.carregando) { root.innerHTML = `${this.estilos()}<div class="ccom-page"><div class="tvig-empty">Carregando...</div></div>`; return; }
    const foco = document.activeElement && document.activeElement.id;
    const empItens = (s.listaEmp || []).map((e) => ({ id: e.id, label: e.id + " - " + (e.name || "").toUpperCase() }));
    const empresas = Object.keys(CARTOES_CONCILIACAO).map((k) => `<div>${window.MlEmpresaFilter ? MlEmpresaFilter.html({
      id: "ccfg-emp-" + k, label: CARTOES_CONCILIACAO[k].rotulo, items: empItens, selectedIds: s.empresas[k] || [],
      open: !!s.aberto[k], query: s.consulta[k] || "", emptyMeansAll: true, emptyLabel: "Todas as empresas", literalAll: true
    }) : ""}</div>`).join("");
    const lista = this.colaboradores();
    // E-mail sugerido pelo CSV da Clara (só @mouraleite.com.br), mesmo com a lista recolhida; grava ao salvar.
    lista.forEach((m) => {
      if (!m.email) return;
      if (!s.colaboradores[m.chave]) s.colaboradores[m.chave] = { nome: m.nome, departamentos: [], cartoes: [] };
      const c = s.colaboradores[m.chave];
      if (!c.email && !c.emailTirado) c.email = m.email;
    });
    const linhas = lista.map((m, i) => {
      const deps = (s.colaboradores[m.chave] && s.colaboradores[m.chave].departamentos) || [];
      const ch = this.esc(m.chave).replace(/'/g, "&#39;");
      const col = s.colaboradores[m.chave];
      const email = (col && col.email) || "";
      return `<tr>
        <td>${this.esc(m.nome)}<input type="email" class="ccla-campo ccfg-email" placeholder="E-mail para o lembrete" value="${this.esc(email)}"
          oninput="CartaoConfigApp.setEmail('${ch}', this.value)">${email ? "" : `<small class="ccfg-falta">Falta o e-mail</small>`}</td>
        <td class="ccfg-dep" style="overflow:visible;">${window.MlEmpresaFilter ? MlEmpresaFilter.html({
          id: "ccfg-dep-" + i, label: "Departamentos", items: (s.listaDep || []).map((d) => ({ id: d.id, label: d.id + " - " + d.nome })),
          selectedIds: deps.map((d) => d.id), open: s.depAberto === m.chave, query: s.depAberto === m.chave ? s.depConsulta : "",
          emptyMeansAll: true, emptyLabel: "Sem departamento (qualquer um)", literalAll: true,
          nouns: { singular: "departamento", plural: "departamentos", none: "Carregando departamentos..." }
        }) : ""}${deps.length > 1 ? `<div class="ccfg-dep-nomes">${this.esc(deps.map((d) => d.nome || d.id).join(" · "))}</div>` : ""}</td>
        <td style="overflow:visible;">${this.cartoesHtml(m, i)}</td>
      </tr>`;
    }).join("");
    root.innerHTML = `${this.estilos()}
      <div class="ccom-page">
        <section class="search-filter-panel tvig-params ccon-config" style="margin-top:0;">
          <h3 class="tvig-section-title">Empresas de cada cartão</h3>
          ${!s.listaEmp ? `<p class="ccla-info">Carregando empresas e departamentos do Sienge…</p>` : ""}
          ${s.erro ? `<p class="ccla-erro">${this.esc(s.erro)}</p>` : ""}
          <div class="ccfg-emp">${empresas}</div>
          <p class="ccla-nota">Só os títulos dessas empresas entram na busca da conciliação e nos alertas "pode ser do cartão". Nenhuma marcada = todas as empresas.</p>
        </section>
        ${this.lembreteHtml(lista)}
        <section class="search-filter-panel tvig-params ccon-config">
          <div class="ccfg-titulo" onclick="CartaoConfigApp.alternarColab()" title="${s.colabAberto ? "Recolher" : "Mostrar"} os colaboradores">
            <h3 class="tvig-section-title">Colaboradores: departamentos e nome dos cartões<small>${lista.length} colaborador(es)</small></h3>
            <span class="ccfg-seta${s.colabAberto ? " is-aberto" : ""}"><i data-lucide="chevron-down"></i></span>
          </div>
          ${s.colabAberto ? `
          <p class="ccla-nota">Departamento: vale para todos os cartões da pessoa. Pode marcar mais de um. Com departamento marcado, a compra só casa com título de um desses departamentos no Sienge (título sem departamento continua valendo; nos cartões Itaú o departamento não filtra). Cartões: informe o final. Se precisar, clique no + ao lado para dar um nome ao cartão (aparece nas despesas, ex.: 7130 · Anúncios Avaré) e marcar os centros de custo usados no quadro de abatimento de adiantamento. A lista vem das faturas importadas; para incluir alguém que ainda não apareceu, digite o nome como está no cartão.</p>
          <div class="ccfg-novo">
            <div style="flex:0 1 320px;"><div class="ml-emp-filter-label">Novo colaborador</div><input type="text" id="ccfg-novo" class="ccla-campo" placeholder="Nome como aparece na fatura" value="${this.esc(s.novo)}" oninput="CartaoConfigApp.state.novo=this.value" onkeydown="if(event.key==='Enter')CartaoConfigApp.incluir()"></div>
            <button type="button" class="btn btn-secondary" onclick="CartaoConfigApp.incluir()"><i data-lucide="user-plus"></i> Incluir</button>
          </div>
          ${lista.length ? `<div class="cc-scroll" style="max-height:none;overflow:visible;">
            <table class="cc-table ccon-table">
              <colgroup><col style="width:24%"><col style="width:38%"><col></colgroup>
              <thead><tr><th>Colaborador e e-mail</th><th>Departamento</th><th>Cartões (final · nome · centros de custo)</th></tr></thead>
              <tbody>${linhas}</tbody>
            </table>
          </div>` : `<div class="tvig-empty">Nenhum colaborador ainda. Importe uma fatura na tela Cartão de crédito ou inclua o nome acima.</div>`}` : ""}
          ${s.aviso ? `<p class="ccla-aviso">${this.esc(s.aviso)}</p>` : ""}
          <div class="ccon-painel-acoes">
            <button type="button" class="btn btn-primary" onclick="CartaoConfigApp.salvar()"><i data-lucide="check"></i> Salvar configurações</button>
            ${s.alterado ? `<button type="button" class="btn btn-secondary" onclick="CartaoConfigApp.descartar()">Descartar alterações</button>` : ""}
          </div>
        </section>
      </div>`;
    if (window.lucide) lucide.createIcons();
    this.ligar(lista);
    if (s.colabAberto) this.ligarCentros(lista);
    if (foco === "ccfg-novo") { const el = document.getElementById(foco); if (el) { const n = el.value.length; el.focus(); el.setSelectionRange(n, n); } }
  },

  ligar(lista) {
    const s = this.state;
    if (window.MlSelectUnico && document.getElementById("ccfg-lemb-dia")) {
      MlSelectUnico.bind("ccfg-lemb-dia", { onSelect: (v) => { s.lembrete.diaSemana = Number(v); s.alterado = true; this.render(); } });
    }
    if (window.MlEmpresaFilter) {
      const todos = () => (s.listaEmp || []).map((e) => e.id);
      Object.keys(CARTOES_CONCILIACAO).forEach((k) => {
        const id = "ccfg-emp-" + k;
        if (!document.getElementById(id)) return;
        const mudou = () => { s.alterado = true; this.render(); };
        MlEmpresaFilter.bind(id, {
          toggleOpen: () => { const ab = !s.aberto[k]; s.aberto = {}; s.aberto[k] = ab; s.depAberto = ""; this.render(); },
          close: () => { if (!s.aberto[k]) return; s.aberto[k] = false; this.render(); },
          setQuery: (q) => { s.consulta[k] = String(q || ""); this.render(); },
          toggleId: (eid, on) => { const set = new Set(s.empresas[k] || []); if (on) set.add(String(eid)); else set.delete(String(eid)); s.empresas[k] = [...set]; mudou(); },
          selectAll: () => { s.empresas[k] = todos(); mudou(); },
          selectNone: () => { s.empresas[k] = []; mudou(); }
        });
        if (s.aberto[k]) {
          const busca = document.getElementById(id + "-search");
          if (busca && document.activeElement !== busca) { const n = busca.value.length; busca.focus(); busca.setSelectionRange(n, n); }
        }
      });
    }
    if (window.MlEmpresaFilter) {
      lista.forEach((m, i) => {
        const id = "ccfg-dep-" + i;
        if (!document.getElementById(id)) return;
        const atual = () => (s.colaboradores[m.chave] && s.colaboradores[m.chave].departamentos) || [];
        const definir = (ids) => {
          const deps = ids.map((x) => { const d = (s.listaDep || []).find((y) => y.id === String(x)); return { id: String(x), nome: d ? d.nome : "" }; });
          s.colaboradores[m.chave] = Object.assign({ cartoes: [] }, s.colaboradores[m.chave] || {}, { nome: m.nome, departamentos: deps });
          s.alterado = true;
          this.render();
        };
        MlEmpresaFilter.bind(id, {
          toggleOpen: () => { s.depAberto = s.depAberto === m.chave ? "" : m.chave; s.depConsulta = ""; s.aberto = {}; s.ccAberto = ""; this.render(); },
          close: () => { if (s.depAberto !== m.chave) return; s.depAberto = ""; this.render(); },
          setQuery: (q) => { s.depConsulta = String(q || ""); this.render(); },
          toggleId: (did, on) => { const set = new Set(atual().map((d) => d.id)); if (on) set.add(String(did)); else set.delete(String(did)); definir([...set]); },
          selectAll: () => definir((s.listaDep || []).map((d) => d.id)),
          selectNone: () => definir([])
        });
        if (s.depAberto === m.chave) {
          const busca = document.getElementById(id + "-search");
          if (busca && document.activeElement !== busca) { const n = busca.value.length; busca.focus(); busca.setSelectionRange(n, n); }
        }
      });
    }
  },

  alternarColab() {
    this.state.colabAberto = !this.state.colabAberto;
    this.state.depAberto = "";
    this.render();
  },

  /**
   * Cartões do colaborador para nomear: os gravados e os finais que aparecem nas faturas importadas
   * (esses vêm com o nome em branco). Linha nova (+ cartão) entra com final e nome em branco.
   */
  cartoesDe(m) {
    const s = this.state;
    if (!s.colaboradores[m.chave]) s.colaboradores[m.chave] = { nome: m.nome, departamentos: [], cartoes: [] };
    const c = s.colaboradores[m.chave];
    if (!Array.isArray(c.cartoes)) c.cartoes = [];
    m.cartoes.forEach((info) => info.finais.forEach((f) => {
      if (!c.cartoes.some((x) => x.final === f) && (c.tirados || []).indexOf(f) < 0) c.cartoes.push({ final: f, nome: "" });
    }));
    return c.cartoes;
  },

  cartoesHtml(m, i) {
    const s = this.state;
    const lista = this.cartoesDe(m);
    const ch = this.esc(m.chave).replace(/'/g, "&#39;");
    const ccItens = (s.listaCc || []).map((c) => ({ id: c.id, label: c.id + " - " + c.nome }));
    // Nome e centros de custo só aparecem quando o cartão já tem algum deles ou quando se clica no "+".
    return lista.map((x, j) => {
      const det = this.temDetalhe(x);
      const final = `<input type="text" class="ccla-campo ccfg-final" maxlength="4" inputmode="numeric" placeholder="Final" value="${this.esc(x.final)}"
          oninput="CartaoConfigApp.setCartao('${ch}', ${j}, 'final', this.value)">`;
      const tirar = `<button type="button" class="tvig-ico" title="Tirar este cartão" onclick="CartaoConfigApp.tirarCartao('${ch}', ${j})"><i data-lucide="trash-2"></i></button>`;
      if (!det) return `<div class="ccfg-cartao-bloco"><div class="ccfg-cartao">${final}
        <button type="button" class="tvig-ico" title="Incluir nome e centros de custo deste cartão" onclick="CartaoConfigApp.abrirDetalhe('${ch}', ${j})"><i data-lucide="plus"></i></button>
        ${tirar}</div></div>`;
      return `<div class="ccfg-cartao-bloco"><div class="ccfg-cartao">${final}
        <input type="text" class="ccla-campo ccfg-nome" maxlength="60" placeholder="Nome que aparece nas despesas" value="${this.esc(x.nome)}"
          oninput="CartaoConfigApp.setCartao('${ch}', ${j}, 'nome', this.value)">
        ${tirar}
      </div>
      <div class="ccfg-cc">${window.MlEmpresaFilter ? MlEmpresaFilter.html({
        id: "ccfg-cc-" + i + "-" + j, label: "Centros de custo", items: ccItens,
        selectedIds: (x.centros || []).map((c) => c.id), open: s.ccAberto === i + "-" + j, query: s.ccAberto === i + "-" + j ? s.ccConsulta : "",
        emptyMeansAll: true, emptyLabel: "Centros de custo do cartão (nenhum)", literalAll: true,
        nouns: { singular: "centro de custo", plural: "centros de custo", none: "Carregando centros de custo..." }
      }) : ""}</div></div>`;
    }).join("")
      + `<button type="button" class="ccfg-mais" onclick="CartaoConfigApp.maisCartao('${ch}')"><i data-lucide="plus"></i> cartão</button>`;
  },

  temDetalhe(x) {
    return !!(x.detalhe || String(x.nome || "").trim() || (x.centros || []).length);
  },

  abrirDetalhe(chave, j) {
    const c = this.state.colaboradores[chave];
    if (!c || !c.cartoes[j]) return;
    c.cartoes[j].detalhe = true;
    this.render();
    const el = [...document.querySelectorAll(".ccfg-nome")]
      .find((y) => String(y.getAttribute("oninput") || "").indexOf("'" + chave + "', " + j + ",") >= 0);
    if (el) el.focus();
  },

  setCartao(chave, j, campo, valor) {
    const c = this.state.colaboradores[chave];
    if (!c || !c.cartoes[j]) return;
    c.cartoes[j][campo] = campo === "final" ? String(valor || "").replace(/\D/g, "").slice(0, 4) : String(valor || "");
    if (campo === "final" && c.tirados) c.tirados = c.tirados.filter((t) => t !== c.cartoes[j].final);
    // Sem redesenhar a tela a cada letra (o cursor não sai do campo); só mostra o botão Descartar.
    if (!this.state.alterado) { this.state.alterado = true; const foco = document.activeElement; this.render(); this.refocar(foco, chave, j, campo); }
  },

  refocar(antes, chave, j, campo) {
    if (!antes) return;
    const sel = antes.selectionStart;
    const el = [...document.querySelectorAll(campo === "final" ? ".ccfg-final" : ".ccfg-nome")]
      .find((x) => String(x.getAttribute("oninput") || "").indexOf("'" + chave + "', " + j + ",") >= 0);
    if (el) { el.focus(); try { el.setSelectionRange(sel, sel); } catch (e) { /* campo sem cursor */ } }
  },

  maisCartao(chave) {
    const c = this.state.colaboradores[chave];
    if (!c) return;
    c.cartoes = (c.cartoes || []).concat([{ final: "", nome: "" }]);
    this.state.alterado = true;
    this.render();
  },

  tirarCartao(chave, j) {
    const c = this.state.colaboradores[chave];
    if (!c || !c.cartoes[j]) return;
    // O final tirado não volta sozinho pela fatura importada (fica gravado em "tirados").
    const f = String(c.cartoes[j].final || "");
    if (f) c.tirados = [...new Set((c.tirados || []).concat([f]))];
    c.cartoes.splice(j, 1);
    this.state.alterado = true;
    this.render();
  },

  /** Seletores de centro de custo de cada cartão (vários por cartão). */
  ligarCentros(lista) {
    const s = this.state;
    if (!window.MlEmpresaFilter) return;
    lista.forEach((m, i) => {
      const c = s.colaboradores[m.chave];
      ((c && c.cartoes) || []).forEach((x, j) => {
        const id = "ccfg-cc-" + i + "-" + j;
        const k = i + "-" + j;
        if (!document.getElementById(id)) return;
        const definir = (ids) => {
          x.centros = ids.map((cid) => { const cc = (s.listaCc || []).find((y) => y.id === String(cid)); return { id: String(cid), nome: cc ? cc.nome : "" }; });
          s.alterado = true;
          this.render();
        };
        MlEmpresaFilter.bind(id, {
          toggleOpen: () => { s.ccAberto = s.ccAberto === k ? "" : k; s.ccConsulta = ""; s.depAberto = ""; s.aberto = {}; this.render(); },
          close: () => { if (s.ccAberto !== k) return; s.ccAberto = ""; this.render(); },
          setQuery: (q) => { s.ccConsulta = String(q || ""); this.render(); },
          toggleId: (cid, on) => { const set = new Set((x.centros || []).map((y) => y.id)); if (on) set.add(String(cid)); else set.delete(String(cid)); definir([...set]); },
          selectAll: () => definir((s.listaCc || []).map((y) => y.id)),
          selectNone: () => definir([])
        });
        if (s.ccAberto === k) {
          const busca = document.getElementById(id + "-search");
          if (busca && document.activeElement !== busca) { const n = busca.value.length; busca.focus(); busca.setSelectionRange(n, n); }
        }
      });
    });
  },

  incluir() {
    const s = this.state;
    const nome = String(s.novo || "").trim();
    const k = this.base().chaveColaborador(nome);
    if (!k) return;
    if (!s.colaboradores[k]) s.colaboradores[k] = { nome: this.nomeBonito(nome), departamentos: [], cartoes: [] };
    s.novo = "";
    s.alterado = true;
    this.render();
  },

  setEmail(chave, valor) {
    const s = this.state;
    const c = s.colaboradores[chave];
    if (!c) return;
    c.email = String(valor || "").trim();
    // E-mail apagado à mão não volta pela sugestão da fatura.
    c.emailTirado = !c.email;
    if (!s.alterado) {
      s.alterado = true;
      const foco = document.activeElement;
      const pos = foco && foco.selectionStart;
      this.render();
      const el = [...document.querySelectorAll(".ccfg-email")].find((x) => String(x.getAttribute("oninput") || "").indexOf("'" + chave + "'") >= 0);
      if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (e) { /* campo de e-mail sem cursor */ } }
    }
  },

  DIAS: ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"],

  /**
   * Lembrete semanal por e-mail (api/_lib/cartao-lembrete.js): no dia escolhido, às 7h, cada colaborador recebe pela
   * financeiro@ a lista das compras dele com a situação "Sem título" (a última conferência de cada cartão marcado).
   */
  lembreteHtml(lista) {
    const s = this.state;
    const lb = s.lembrete || { ativo: false, diaSemana: 1, cartoes: ["clara"] };
    const semEmail = lista.filter((m) => !((s.colaboradores[m.chave] || {}).email)).map((m) => m.nome);
    const st = s.lembreteStatus || {};
    const ultimo = st.ultimoEnvioEm ? "Último envio: " + new Date(st.ultimoEnvioEm).toLocaleString("pt-BR") + (st.ultimoResumo ? " · " + st.ultimoResumo : "") : "";
    const dia = window.MlSelectUnico ? MlSelectUnico.html({ id: "ccfg-lemb-dia", label: "Dia do envio", items: this.DIAS.map((d, i) => ({ id: String(i), label: d })), selectedId: String(lb.diaSemana), semId: true, semSeta: true }) : "";
    const cartoes = Object.keys(CARTOES_CONCILIACAO).map((k) => `<label class="ccla-chip"><input type="checkbox" ${lb.cartoes.indexOf(k) >= 0 ? "checked" : ""} onchange="CartaoConfigApp.setLembreteCartao('${k}', this.checked)"> ${this.esc(CARTOES_CONCILIACAO[k].rotulo)}</label>`).join("");
    return `<section class="search-filter-panel tvig-params ccon-config">
      <h3 class="tvig-section-title">Lembrete semanal de despesas sem título</h3>
      <p class="ccla-nota">Toda semana, no dia escolhido (às 7h), cada colaborador recebe pela financeiro@mouraleite.com.br a lista das compras dele que estão "Sem título" no Sienge, conforme a última conferência de cada cartão marcado. Ficam de fora as compras marcadas "sem título (confirmado)" e as do reembolso do Alisson. Quem não tem e-mail cadastrado (abaixo, em Colaboradores) não recebe.</p>
      <div class="ccfg-lemb">
        <label class="ccla-chip" style="height:40px;"><input type="checkbox" ${lb.ativo ? "checked" : ""} onchange="CartaoConfigApp.setLembrete('ativo', this.checked)"> Enviar toda semana</label>
        ${dia}
        <div><div class="ml-emp-filter-label">Cartões</div><div class="ccfg-lemb-cart">${cartoes}</div></div>
        <button type="button" class="btn btn-secondary" id="ccfg-lemb-teste" onclick="CartaoConfigApp.testarLembrete()"><i data-lucide="send"></i> Enviar teste para mim</button>
        <button type="button" class="btn btn-primary" onclick="CartaoConfigApp.salvar()"><i data-lucide="check"></i> Salvar</button>
      </div>
      ${this.csvSemEmail() ? `<p class="ccla-aviso">A fatura atual da Clara foi importada antes de o Integra ler a coluna "E-mail do titular". Para preencher os e-mails pelo CSV, importe de novo o CSV da fatura atual na conciliação (as conferências feitas continuam).</p>` : ""}
      ${semEmail.length ? `<p class="ccla-aviso">Falta o e-mail de ${semEmail.length} colaborador(es): ${this.esc(semEmail.join(", "))}. Sem e-mail, a pessoa não recebe o lembrete. Preencha em Colaboradores, abaixo, e clique em Salvar.</p>` : ""}
      ${s.lembreteMsg ? `<p class="ccfg-lemb-msg">${s.lembreteMsg}</p>` : ""}
      ${ultimo ? `<p class="ccla-nota">${this.esc(ultimo)}</p>` : ""}
    </section>`;
  },

  /** Fatura atual da Clara importada antes da leitura do e-mail do titular (as linhas não têm o campo email). */
  csvSemEmail() {
    const app = window.CartaoConciliacaoApp;
    const f = app && app.state && app.state.fatura;
    const compras = f && Array.isArray(f.linhas) ? f.linhas.filter((l) => l.tipo === "compra") : [];
    return compras.length > 0 && compras.every((l) => l.email === undefined);
  },

  setLembrete(campo, valor) {
    this.state.lembrete[campo] = valor;
    this.state.alterado = true;
    this.render();
  },

  setLembreteCartao(k, marcado) {
    const lista = this.state.lembrete.cartoes.filter((x) => x !== k);
    if (marcado) lista.push(k);
    this.state.lembrete.cartoes = lista;
    this.state.alterado = true;
    this.render();
  },

  async lerStatusLembrete() {
    try {
      const snap = await window.DadosNucleo.lerConfig("lembrete_status", CONFIG_CARTOES.DOC[0]);
      const ok = snap && (typeof snap.exists === "function" ? snap.exists() : snap.exists);
      this.state.lembreteStatus = ok ? (snap.data() || {}) : {};
    } catch (e) { this.state.lembreteStatus = {}; }
  },

  /** Manda para quem está logado uma prévia de todos os lembretes (com as configurações já salvas). */
  async testarLembrete() {
    const s = this.state;
    const btn = document.getElementById("ccfg-lemb-teste");
    if (btn) { btn.disabled = true; btn.textContent = "Enviando…"; }
    try {
      const auth = window.MouraAuth;
      const token = auth && typeof auth.getIntegraToken === "function" ? await auth.getIntegraToken() : "";
      const headers = { "Content-Type": "application/json" };
      if (token) headers["X-Integra-Token"] = token;
      const res = await fetch("/api/cartao-lembrete-teste", { method: "POST", headers, body: "{}" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || j.erro || j.error) s.lembreteMsg = `<span style="color:#b91c1c;">Teste falhou: ${this.esc(j.erro || j.error || ("HTTP " + res.status))}</span>`;
      else if (j.pulou) s.lembreteMsg = `<span style="color:#b45309;">Teste não enviado: ${this.esc(j.pulou)}.</span>`;
      else s.lembreteMsg = `<span style="color:${j.financeiroLiberada ? "#105436" : "#b45309"};font-weight:700;">Teste enviado para ${this.esc(j.para || "")} com ${j.pessoas || 0} lembrete(s) e ${j.compras || 0} compra(s)${j.financeiroLiberada ? ", pela financeiro@mouraleite.com.br." : ", mas pela caixa padrão (" + this.esc(j.remetente || "") + "): a financeiro@ ainda não está liberada para o Integra."}</span>`;
    } catch (e) {
      s.lembreteMsg = `<span style="color:#b91c1c;">Teste falhou: ${this.esc((e && e.message) || e)}</span>`;
    }
    this.render();
  },

  descartar() {
    Object.assign(this.state, this.montarRascunho(), { alterado: false, aviso: "" });
    this.render();
  },

  async salvar() {
    const b = this.base();
    const s = this.state;
    await b.carregarConfig();
    const dados = CONFIG_CARTOES.dados;
    dados.cartoes = dados.cartoes || {};
    const mudaram = [];
    Object.keys(CARTOES_CONCILIACAO).forEach((k) => {
      const antes = b.cfgDe(k).empresas.slice().sort().join(",");
      const novas = (s.empresas[k] || []).map(String);
      if (antes !== novas.slice().sort().join(",")) mudaram.push(k);
      // O departamento por cartão físico (formato antigo) passa para o colaborador e deixa de ser gravado.
      dados.cartoes[k] = Object.assign({}, dados.cartoes[k] || {}, { empresas: novas, departamentos: {} });
    });
    const colaboradores = {};
    Object.keys(s.colaboradores).forEach((k) => {
      const c = s.colaboradores[k];
      const deps = (c && c.departamentos || []).filter((d) => d && d.id);
      const cartoes = (c && c.cartoes || []).map((x) => ({
        final: String(x.final || "").trim(), nome: String(x.nome || "").trim(),
        centros: (x.centros || []).filter((cc) => cc && cc.id).map((cc) => ({ id: String(cc.id), nome: cc.nome || "" }))
      })).filter((x) => x.final && (x.nome || x.centros.length));
      const tirados = (c && c.tirados || []).filter(Boolean);
      // Todos os que estão na lista ficam gravados (mesmo sem departamento): deixam de ser "Usuário novo" na conciliação.
      const email = String(c && c.email || "").trim().toLowerCase();
      if (c) colaboradores[k] = Object.assign({ nome: c.nome, departamentos: deps, cartoes }, tirados.length ? { tirados } : {}, email ? { email } : {});
    });
    dados.colaboradores = colaboradores;
    dados.lembrete = { ativo: !!s.lembrete.ativo, diaSemana: Number(s.lembrete.diaSemana), cartoes: s.lembrete.cartoes.slice() };
    dados.por = b.usuario();
    dados.em = new Date().toISOString();
    const nuvem = await b.gravarConfig();
    if (typeof window.logCrmAudit === "function") {
      const emp = Object.keys(CARTOES_CONCILIACAO).map((k) => CARTOES_CONCILIACAO[k].rotulo + ": " + ((s.empresas[k] || []).join(", ") || "todas")).join("; ");
      const deps = Object.keys(colaboradores).filter((k) => colaboradores[k].departamentos.length).map((k) => colaboradores[k].nome + " = " + colaboradores[k].departamentos.map((d) => d.nome || d.id).join(" e ")).join("; ");
      const nomes = Object.keys(colaboradores).map((k) => colaboradores[k].cartoes.map((x) => x.final + " " + x.nome + (x.centros.length ? " (CC " + x.centros.map((cc) => cc.id).join(", ") + ")" : "")).join(", ")).filter(Boolean).join("; ");
      window.logCrmAudit({ action: "CARTAO_CONFIGURACOES", module: "Cartão de crédito", status: "ok", summary: "Empresas: " + emp + (deps ? " · Departamentos: " + deps : "") + (nomes ? " · Cartões: " + nomes : "") });
    }
    // Empresa nova só aparece com uma busca nova no Sienge; departamento e empresa retirada valem na hora.
    this.apps().forEach(({ k, app }) => {
      if (mudaram.indexOf(k) >= 0 && app.state.sienge && app.state.sienge.titulos) {
        app.state.aviso = "As empresas deste cartão mudaram nas Configurações. Clique em Buscar no Sienge para atualizar a conciliação.";
      }
    });
    Object.assign(s, this.montarRascunho(), { alterado: false, depAberto: "", aberto: {}, ccAberto: "" });
    // Nome do cartão vale na hora nas telas de conciliação já abertas.
    this.apps().forEach(({ app }) => { if (app.state && app.state.fatura && typeof app.render === "function") app.render(); });
    s.aviso = nuvem ? "Configurações salvas." : "As configurações ficaram salvas só neste navegador. A equipe não vê até a conexão com o banco do Integra voltar.";
    this.render();
  }
};

window.CartaoConfigApp = CartaoConfigApp;
