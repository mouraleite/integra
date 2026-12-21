/* Mapa de processos (21/12/2026): como o Integra funciona por dentro, módulo a módulo. Cada processo mostra o caminho
   que o operador e o sistema percorrem (etapas por tipo: operador, sistema, automação, decisão, documento, envio,
   integração, fim), as rotinas automáticas, os documentos, as integrações e as travas.
   - Base: js/nucleo/mapa-processos-base.js (window.MAPA_PROCESSOS_BASE), levantada do código.
   - Ajustes e liberações: setting "mapa_processos" (configuracoes settings/mapa_processos). Só o ADMINISTRADOR PRINCIPAL
     edita e libera; administradores veem tudo; os demais veem só o módulo ou processo liberado para o e-mail deles. */
(function () {
  "use strict";
  const SETTING = "mapa_processos";
  const TIPOS = {
    operador: { nome: "Operador", ic: "👤", cor: "#1d4ed8", fundo: "#eff6ff" },
    sistema: { nome: "Sistema", ic: "⚙️", cor: "#334155", fundo: "#f1f5f9" },
    automacao: { nome: "Automação", ic: "⏱️", cor: "#7c3aed", fundo: "#f5f3ff" },
    decisao: { nome: "Decisão", ic: "🔀", cor: "#b45309", fundo: "#fffbeb" },
    documento: { nome: "Documento", ic: "📄", cor: "#0f766e", fundo: "#f0fdfa" },
    envio: { nome: "Envio", ic: "✉️", cor: "#be185d", fundo: "#fdf2f8" },
    integracao: { nome: "Integração", ic: "🔗", cor: "#0369a1", fundo: "#f0f9ff" },
    fim: { nome: "Fim", ic: "🏁", cor: "#105436", fundo: "#ecfdf5" }
  };
  const GATILHO = { manual: "👤 Manual", rotina: "⏱️ Rotina", evento: "⚡ Evento" };
  const FILTROS = ["automacao", "decisao", "documento", "envio", "integracao"];
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const semAcento = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const clone = (o) => JSON.parse(JSON.stringify(o == null ? null : o));
  const dataCurta = (v) => { const d = new Date(v); return isNaN(d) ? "" : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" }); };
  const fn = (nome) => { try { return typeof window[nome] === "function" && !!window[nome](); } catch (e) { return false; } };
  const ehPrincipal = () => fn("crmAdminPrincipal");
  const ehAdmin = () => ehPrincipal() || fn("crmAdminCadastrado") || fn("isCrmSuperAdmin");
  const eu = () => { const u = (window.AppState && AppState.currentUser) || {}; return { email: String(u.email || "").toLowerCase(), nome: u.name || u.nome || u.email || "" }; };
  const toast = (t, tipo) => { if (typeof window.showToast === "function") window.showToast(t, tipo || "success"); else if (typeof window.mostrarToast === "function") window.mostrarToast(t, tipo || "success"); };
  const confirmar = (m) => (typeof window.mouraConfirm === "function" ? window.mouraConfirm(m) : Promise.resolve(window.confirm(m)));
  const avisar = (m) => (typeof window.mouraAlert === "function" ? window.mouraAlert(m) : Promise.resolve(window.alert(m)));

  const CSS = `
  #mapa-processos-root { max-width: 1320px; }
  .mp-topo { background:#fff; border:1px solid #e5e7eb; border-radius:12px; padding:16px 18px; margin-bottom:14px; }
  .mp-topo h2 { margin:0; color:#105436; font-size:1.3rem; }
  .mp-topo p { margin:4px 0 0; color:#64748b; font-size:.85rem; }
  .mp-kpis { display:flex; flex-wrap:wrap; gap:10px; margin-top:12px; }
  .mp-kpi { background:#f4f7f5; border:1px solid #dbe7df; border-radius:10px; padding:8px 14px; min-width:110px; }
  .mp-kpi b { display:block; font-size:1.25rem; color:#105436; } .mp-kpi span { font-size:.72rem; color:#475569; font-weight:700; text-transform:uppercase; letter-spacing:.03em; }
  .mp-busca { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-top:12px; }
  .mp-busca input { flex:1 1 280px; border:1px solid #cbd5e1; border-radius:8px; padding:9px 12px; font-size:.9rem; }
  .mp-chip { border:1px solid #cbd5e1; background:#fff; border-radius:999px; padding:5px 11px; font-size:.75rem; font-weight:700; cursor:pointer; color:#334155; }
  .mp-chip.is-on { background:#105436; border-color:#105436; color:#fff; }
  .mp-tabs { flex-wrap:wrap; margin-bottom:12px; }
  .mp-tabs .ml-tab small { margin-left:6px; background:#e2e8f0; color:#334155; border-radius:999px; padding:0 7px; font-size:.68rem; }
  .mp-mod-resumo { color:#475569; font-size:.88rem; margin:0 0 12px; }
  .mp-grade { display:grid; grid-template-columns:repeat(auto-fill,minmax(300px,1fr)); gap:12px; }
  .mp-card { background:#fff; border:1px solid #e5e7eb; border-radius:12px; padding:14px; cursor:pointer; display:flex; flex-direction:column; gap:8px; transition:box-shadow .15s, border-color .15s; }
  .mp-card:hover, .mp-card:focus { border-color:#105436; box-shadow:0 4px 14px rgba(16,84,54,.12); outline:none; }
  .mp-card h4 { margin:0; color:#105436; font-size:.98rem; }
  .mp-card p { margin:0; color:#475569; font-size:.82rem; line-height:1.4; }
  .mp-card .mp-onde { font-size:.74rem; color:#64748b; }
  .mp-selos { display:flex; flex-wrap:wrap; gap:5px; }
  .mp-selo { border-radius:999px; padding:2px 8px; font-size:.68rem; font-weight:800; background:#f1f5f9; color:#334155; }
  .mp-selo.is-gat { background:#105436; color:#fff; } .mp-selo.is-aj { background:#fef3c7; color:#92400e; } .mp-selo.is-novo { background:#dbeafe; color:#1e40af; }
  .mp-vazio { background:#fff; border:1px dashed #cbd5e1; border-radius:12px; padding:30px; text-align:center; color:#64748b; }
  .mp-fluxo-cab { background:#fff; border:1px solid #e5e7eb; border-radius:12px; padding:14px 16px; margin-bottom:12px; display:flex; justify-content:space-between; gap:12px; align-items:flex-start; flex-wrap:wrap; }
  .mp-fluxo-cab h3 { margin:2px 0 4px; color:#105436; font-size:1.15rem; } .mp-fluxo-cab p { margin:0 0 6px; color:#475569; font-size:.86rem; }
  .mp-fluxo-cab .mp-meta { font-size:.78rem; color:#475569; } .mp-fluxo-cab .mp-meta b { color:#1f2937; }
  .mp-acoes { display:flex; gap:8px; flex-wrap:wrap; }
  .mp-corpo { display:grid; grid-template-columns:minmax(0,1fr) 320px; gap:14px; align-items:start; }
  @media (max-width: 1000px) { .mp-corpo { grid-template-columns:1fr; } }
  .mp-etapas { background:#fff; border:1px solid #e5e7eb; border-radius:12px; padding:16px; }
  .mp-etapa { display:flex; gap:12px; position:relative; padding-bottom:18px; }
  .mp-etapa:last-child { padding-bottom:0; }
  .mp-etapa:not(:last-child)::before { content:""; position:absolute; left:19px; top:40px; bottom:2px; width:2px; background:#cbd5e1; }
  .mp-etapa:not(:last-child)::after { content:"▼"; position:absolute; left:14px; bottom:-4px; font-size:10px; color:#94a3b8; }
  .mp-bola { flex:0 0 40px; height:40px; border-radius:50%; display:flex; align-items:center; justify-content:center; font-size:1.1rem; border:2px solid; background:#fff; }
  .mp-etapa-box { flex:1; border-radius:10px; padding:9px 12px; border-left:4px solid; min-width:0; }
  .mp-etapa-box .mp-tipo { font-size:.66rem; font-weight:800; text-transform:uppercase; letter-spacing:.04em; }
  .mp-etapa-box .mp-tx { font-size:.9rem; color:#1f2937; font-weight:600; margin-top:2px; }
  .mp-etapa-box .mp-dt { font-size:.8rem; color:#475569; margin-top:3px; }
  .mp-ramos { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:8px; }
  .mp-ramo { border-radius:8px; padding:6px 9px; font-size:.78rem; } .mp-ramo b { display:block; font-size:.68rem; text-transform:uppercase; }
  .mp-ramo.sim { background:#dcfce7; color:#14532d; } .mp-ramo.nao { background:#fee2e2; color:#7f1d1d; }
  .mp-lado { display:flex; flex-direction:column; gap:12px; }
  .mp-box { background:#fff; border:1px solid #e5e7eb; border-radius:12px; padding:12px 14px; }
  .mp-box h5 { margin:0 0 8px; color:#105436; font-size:.82rem; text-transform:uppercase; letter-spacing:.03em; }
  .mp-box ul { margin:0; padding-left:18px; font-size:.82rem; color:#334155; } .mp-box li { margin-bottom:4px; }
  .mp-box details summary { cursor:pointer; font-size:.8rem; font-weight:700; color:#475569; }
  .mp-box code { font-size:.72rem; background:#f1f5f9; padding:1px 4px; border-radius:4px; word-break:break-all; }
  .mp-leg { display:flex; flex-wrap:wrap; gap:6px; margin-top:10px; }
  .mp-leg span { font-size:.7rem; font-weight:700; border-radius:999px; padding:2px 8px; }
  .mp-ed-etapa { display:grid; grid-template-columns:130px 1fr auto; gap:6px; align-items:start; background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:8px; margin-bottom:8px; }
  .mp-ed-etapa select, .mp-ed-etapa input, .mp-ed-etapa textarea, .mp-ed-cab input, .mp-ed-cab textarea, .mp-ed-cab select { width:100%; box-sizing:border-box; border:1px solid #cbd5e1; border-radius:6px; padding:6px 8px; font-size:.82rem; font-family:inherit; }
  .mp-ed-etapa .mp-ed-campos { display:flex; flex-direction:column; gap:5px; }
  .mp-ed-etapa .mp-ed-bts { display:flex; flex-direction:column; gap:4px; }
  .mp-ed-etapa .mp-ed-bts button { border:1px solid #cbd5e1; background:#fff; border-radius:6px; padding:3px 8px; cursor:pointer; font-size:.8rem; }
  .mp-ed-cab { display:grid; grid-template-columns:1fr 1fr; gap:8px; width:100%; }
  .mp-ed-cab label { display:flex; flex-direction:column; gap:3px; font-size:.72rem; font-weight:800; color:#475569; text-transform:uppercase; }
  .mp-ed-cab .mp-full { grid-column:1 / -1; }
  .mp-lib-mod { background:#fff; border:1px solid #e5e7eb; border-radius:12px; padding:12px 14px; margin-bottom:10px; }
  .mp-lib-mod h4 { margin:0 0 8px; color:#105436; font-size:.95rem; display:flex; justify-content:space-between; gap:10px; align-items:center; }
  .mp-lib-pessoas { display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
  .mp-pessoa { background:#ecfdf5; border:1px solid #bbf7d0; color:#14532d; border-radius:999px; padding:2px 4px 2px 10px; font-size:.75rem; font-weight:700; display:inline-flex; align-items:center; gap:4px; }
  .mp-pessoa button { border:0; background:transparent; cursor:pointer; color:#991b1b; font-weight:800; }
  .mp-lib-add { display:flex; gap:6px; } .mp-lib-add select { border:1px solid #cbd5e1; border-radius:6px; padding:5px 8px; font-size:.8rem; max-width:280px; }
  .mp-lib-mod details { margin-top:8px; } .mp-lib-mod details summary { cursor:pointer; font-size:.8rem; font-weight:700; color:#475569; }
  .mp-lib-proc { display:flex; justify-content:space-between; gap:10px; align-items:center; padding:6px 0; border-top:1px dashed #e2e8f0; font-size:.82rem; flex-wrap:wrap; }
  `;

  const App = {
    aba: "",
    procAberto: "",
    editando: null,
    busca: "",
    filtro: "",
    cfg: { alterados: {}, novos: {}, liberacoes: { modulos: {}, processos: {} } },
    carregou: false,

    base() { return window.MAPA_PROCESSOS_BASE || { modulos: [], rotinas: [] }; },

    async init() {
      const root = document.getElementById("mapa-processos-root");
      if (!root) return;
      if (!document.getElementById("mp-css")) { const st = document.createElement("style"); st.id = "mp-css"; st.textContent = CSS; document.head.appendChild(st); }
      if (!this.carregou) { root.innerHTML = '<div class="mp-vazio">Carregando o mapa de processos…</div>'; await this.lerCfg(); this.carregou = true; }
      this.render();
    },

    async lerCfg() {
      try {
        if (window.DadosNucleo && typeof DadosNucleo.lerSetting === "function") {
          const snap = await DadosNucleo.lerSetting(SETTING);
          const d = snap && (typeof snap.exists === "function" ? (snap.exists() ? snap.data() : null) : snap);
          if (d && typeof d === "object") this.cfg = this.normCfg(d);
        }
      } catch (e) { console.warn("[mapa-processos] leitura", e); }
    },
    normCfg(d) {
      const c = clone(d) || {};
      c.alterados = c.alterados && typeof c.alterados === "object" ? c.alterados : {};
      c.novos = c.novos && typeof c.novos === "object" ? c.novos : {};
      c.liberacoes = c.liberacoes && typeof c.liberacoes === "object" ? c.liberacoes : {};
      c.liberacoes.modulos = c.liberacoes.modulos || {};
      c.liberacoes.processos = c.liberacoes.processos || {};
      return c;
    },
    // Relê antes de gravar e aplica só a mudança (não perde gravação feita em outra janela).
    async gravar(mudar) {
      if (!ehPrincipal()) { await avisar("Só o ADMINISTRADOR PRINCIPAL altera o mapa de processos."); return false; }
      await this.lerCfg();
      const novo = this.normCfg(this.cfg);
      mudar(novo);
      const quem = eu();
      novo.atualizadoPor = quem.nome; novo.atualizadoPorEmail = quem.email; novo.atualizadoEm = new Date().toISOString();
      try {
        await DadosNucleo.gravarSetting(SETTING, novo);
        this.cfg = novo;
        return true;
      } catch (e) {
        await avisar("Não consegui gravar: " + ((e && e.message) || e));
        return false;
      }
    },

    // Módulos com os ajustes e os processos novos aplicados.
    modulos() {
      return (this.base().modulos || []).map((m) => {
        const procs = (m.processos || []).map((p) => {
          const aj = this.cfg.alterados[p.id];
          return aj ? Object.assign({}, p, aj, { _ajustado: true }) : Object.assign({}, p);
        }).filter((p) => !p.removido);
        (this.cfg.novos[m.id] || []).forEach((p) => {
          const aj = this.cfg.alterados[p.id];
          const x = aj ? Object.assign({}, p, aj) : Object.assign({}, p);
          if (!x.removido) procs.push(Object.assign(x, { _novo: true }));
        });
        return Object.assign({}, m, { processos: procs });
      });
    },
    // O que a pessoa pode ver: administradores veem tudo; os demais, o que foi liberado para o e-mail dela.
    visiveis() {
      const todos = this.modulos();
      if (ehAdmin()) return todos;
      const mail = eu().email;
      const L = this.cfg.liberacoes;
      const tem = (lista) => Array.isArray(lista) && lista.map((x) => String(x).toLowerCase()).indexOf(mail) >= 0;
      return todos.map((m) => {
        if (tem(L.modulos[m.id])) return m;
        const procs = m.processos.filter((p) => tem(L.processos[p.id]));
        return procs.length ? Object.assign({}, m, { processos: procs }) : null;
      }).filter(Boolean);
    },

    combina(p) {
      if (this.filtro && !(p.etapas || []).some((e) => e.tipo === this.filtro)) return false;
      if (!this.busca) return true;
      const q = semAcento(this.busca);
      const txt = semAcento([p.nome, p.objetivo, p.onde, p.quem].concat((p.etapas || []).map((e) => [e.texto, e.detalhe, e.sim, e.nao].join(" ")), p.documentos || [], p.integracoes || [], p.travas || [], p.automacoes || []).join(" "));
      return q.split(/\s+/).filter(Boolean).every((w) => txt.indexOf(w) >= 0);
    },

    render() {
      const root = document.getElementById("mapa-processos-root");
      if (!root) return;
      const mods = this.visiveis();
      if (!mods.length) {
        root.innerHTML = this.topoHtml([], true) + '<div class="mp-vazio">Nada liberado para você no Mapa de processos. Peça ao ADMINISTRADOR PRINCIPAL para liberar o módulo ou o processo.</div>';
        this.ligarTopo();
        return;
      }
      const abas = mods.map((m) => m.id).concat(ehAdmin() ? ["_rotinas"] : []).concat(ehPrincipal() ? ["_liberacoes"] : []);
      if (abas.indexOf(this.aba) < 0) this.aba = abas[0];
      let corpo = "";
      if (this.aba === "_rotinas") corpo = this.rotinasHtml();
      else if (this.aba === "_liberacoes") corpo = this.liberacoesHtml(this.modulos());
      else {
        const m = mods.find((x) => x.id === this.aba);
        const p = m && this.procAberto ? m.processos.find((x) => x.id === this.procAberto) : null;
        corpo = p ? this.fluxoHtml(m, p) : this.moduloHtml(m);
      }
      const busca = this.busca || this.filtro;
      const qtd = (m) => (busca ? m.processos.filter((p) => this.combina(p)).length : m.processos.length);
      const tabs = mods.map((m) => `<button type="button" role="tab" class="ml-tab${m.id === this.aba ? " is-active" : ""}" data-mp-aba="${esc(m.id)}"${busca && !qtd(m) ? ' style="opacity:.45"' : ""}>${esc(m.icone || "")} ${esc(m.nome)}<small>${qtd(m)}</small></button>`).join("")
        + (ehAdmin() ? `<button type="button" role="tab" class="ml-tab${this.aba === "_rotinas" ? " is-active" : ""}" data-mp-aba="_rotinas">⏱️ Rotinas automáticas<small>${(this.base().rotinas || []).length}</small></button>` : "")
        + (ehPrincipal() ? `<button type="button" role="tab" class="ml-tab${this.aba === "_liberacoes" ? " is-active" : ""}" data-mp-aba="_liberacoes">🔓 Liberações</button>` : "");
      root.innerHTML = this.topoHtml(mods, false) + `<div class="ml-tabs mp-tabs" role="tablist">${tabs}</div>` + corpo;
      this.ligarTopo();
      this.ligarCorpo(root);
    },

    topoHtml(mods, vazio) {
      const procs = mods.reduce((a, m) => a.concat(m.processos), []);
      const conta = (t) => procs.reduce((n, p) => n + (p.etapas || []).filter((e) => e.tipo === t).length, 0);
      const docs = procs.reduce((n, p) => n + (p.documentos || []).length, 0);
      const kpis = vazio ? "" : `<div class="mp-kpis">
        <div class="mp-kpi"><b>${mods.length}</b><span>Módulos</span></div>
        <div class="mp-kpi"><b>${procs.length}</b><span>Processos</span></div>
        <div class="mp-kpi"><b>${procs.reduce((n, p) => n + (p.etapas || []).length, 0)}</b><span>Etapas</span></div>
        <div class="mp-kpi"><b>${conta("decisao")}</b><span>Decisões</span></div>
        <div class="mp-kpi"><b>${docs}</b><span>Documentos</span></div>
        ${ehAdmin() ? `<div class="mp-kpi"><b>${(this.base().rotinas || []).length}</b><span>Rotinas automáticas</span></div>` : ""}
      </div>`;
      const chips = FILTROS.map((t) => `<button type="button" class="mp-chip${this.filtro === t ? " is-on" : ""}" data-mp-filtro="${t}">${TIPOS[t].ic} ${TIPOS[t].nome}</button>`).join("");
      const alt = this.cfg.atualizadoEm ? ` Último ajuste: ${esc(this.cfg.atualizadoPor || "")} em ${esc(dataCurta(this.cfg.atualizadoEm))}.` : "";
      return `<div class="mp-topo">
        <h2>🗺️ Mapa de processos</h2>
        <p>Como o Integra funciona: o caminho que o operador e o sistema percorrem em cada processo, com automações, decisões, documentos, envios e integrações.${alt}</p>
        ${kpis}
        ${vazio ? "" : `<div class="mp-busca"><input type="search" id="mp-busca" placeholder="Buscar processo, documento, integração… (ex.: CEC, Clicksign, boleto)" value="${esc(this.busca)}">${chips}</div>`}
      </div>`;
    },

    seloContagem(p) {
      const n = (t) => (p.etapas || []).filter((e) => e.tipo === t).length;
      const s = [`<span class="mp-selo is-gat">${esc(GATILHO[p.gatilho] || "👤 Manual")}</span>`, `<span class="mp-selo">${(p.etapas || []).length} etapas</span>`];
      if (n("decisao")) s.push(`<span class="mp-selo">🔀 ${n("decisao")}</span>`);
      if ((p.documentos || []).length) s.push(`<span class="mp-selo">📄 ${p.documentos.length}</span>`);
      if (n("envio")) s.push(`<span class="mp-selo">✉️ ${n("envio")}</span>`);
      if ((p.integracoes || []).length) s.push(`<span class="mp-selo">🔗 ${esc(p.integracoes.slice(0, 3).join(", "))}${p.integracoes.length > 3 ? "…" : ""}</span>`);
      if (p._novo) s.push('<span class="mp-selo is-novo">Novo</span>'); else if (p._ajustado) s.push('<span class="mp-selo is-aj">Ajustado</span>');
      return `<div class="mp-selos">${s.join("")}</div>`;
    },

    moduloHtml(m) {
      if (!m) return "";
      const lista = m.processos.filter((p) => this.combina(p));
      const novo = ehPrincipal() ? `<button type="button" class="btn btn-primary btn-sm" data-mp-novo="${esc(m.id)}">+ Novo processo</button>` : "";
      const cards = lista.map((p) => `<div class="mp-card" tabindex="0" role="button" data-mp-proc="${esc(p.id)}">
          <h4>${esc(p.nome)}</h4>
          <p>${esc(p.objetivo || "")}</p>
          ${p.onde ? `<div class="mp-onde">📍 ${esc(p.onde)}</div>` : ""}
          ${this.seloContagem(p)}
        </div>`).join("");
      return `<div style="display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:6px;">
          <p class="mp-mod-resumo">${esc(m.resumo || "")}</p>${novo}</div>
        ${lista.length ? `<div class="mp-grade">${cards}</div>` : '<div class="mp-vazio">Nenhum processo deste módulo com a busca ou o filtro escolhidos.</div>'}`;
    },

    etapaHtml(e) {
      const T = TIPOS[e.tipo] || TIPOS.sistema;
      const ramos = e.tipo === "decisao" && (e.sim || e.nao) ? `<div class="mp-ramos"><div class="mp-ramo sim"><b>Sim</b>${esc(e.sim || "—")}</div><div class="mp-ramo nao"><b>Não</b>${esc(e.nao || "—")}</div></div>` : "";
      const dest = this.filtro && this.filtro === e.tipo ? "box-shadow:0 0 0 3px " + T.cor + "33;" : "";
      return `<div class="mp-etapa"><div class="mp-bola" style="border-color:${T.cor}">${T.ic}</div>
        <div class="mp-etapa-box" style="border-color:${T.cor};background:${T.fundo};${dest}"><div class="mp-tipo" style="color:${T.cor}">${esc(T.nome)}</div>
        <div class="mp-tx">${esc(e.texto || "")}</div>${e.detalhe ? `<div class="mp-dt">${esc(e.detalhe)}</div>` : ""}${ramos}</div></div>`;
    },

    lista(titulo, itens, mono) {
      if (!itens || !itens.length) return "";
      return `<div class="mp-box"><h5>${titulo}</h5><ul>${itens.map((x) => `<li>${mono ? `<code>${esc(x)}</code>` : esc(x)}</li>`).join("")}</ul></div>`;
    },

    fluxoHtml(m, p) {
      if (this.editando && this.editando.id === p.id) return this.editorHtml(m, this.editando);
      const ajuste = p._ajustado && this.cfg.alterados[p.id] ? `<div class="mp-meta" style="margin-top:4px;color:#92400e;">✏️ Ajustado por ${esc(this.cfg.alterados[p.id].por || "")} em ${esc(dataCurta(this.cfg.alterados[p.id].em))}</div>` : "";
      const acoes = ehPrincipal() ? `<button type="button" class="btn btn-primary btn-sm" data-mp-editar="${esc(p.id)}">Editar fluxo</button>${p._ajustado && !p._novo ? `<button type="button" class="btn btn-secondary btn-sm" data-mp-restaurar="${esc(p.id)}">Restaurar o original</button>` : ""}` : "";
      const leg = Object.keys(TIPOS).map((t) => `<span style="background:${TIPOS[t].fundo};color:${TIPOS[t].cor}">${TIPOS[t].ic} ${TIPOS[t].nome}</span>`).join("");
      const lib = ehPrincipal() ? this.libProcHtml(p) : "";
      return `<div class="mp-fluxo-cab"><div style="min-width:0;flex:1">
          <button type="button" class="btn btn-secondary btn-sm" data-mp-voltar="1">← ${esc(m.nome)}: todos os processos</button>
          <h3>${esc(p.nome)}</h3><p>${esc(p.objetivo || "")}</p>
          <div class="mp-meta">${p.onde ? `📍 <b>Onde:</b> ${esc(p.onde)} · ` : ""}${p.quem ? `👥 <b>Quem:</b> ${esc(p.quem)} · ` : ""}<b>Gatilho:</b> ${esc(GATILHO[p.gatilho] || "👤 Manual")}</div>${ajuste}
          <div class="mp-leg">${leg}</div></div>
          <div class="mp-acoes">${acoes}</div></div>
        <div class="mp-corpo"><div class="mp-etapas">${(p.etapas || []).map((e) => this.etapaHtml(e)).join("") || '<div class="mp-vazio">Sem etapas cadastradas.</div>'}</div>
        <div class="mp-lado">
          ${this.lista("⏱️ Automações", p.automacoes)}
          ${this.lista("📄 Documentos", p.documentos)}
          ${this.lista("🔗 Integrações", p.integracoes)}
          ${this.lista("🔒 Regras e travas", p.travas)}
          ${p.origem && p.origem.length ? `<div class="mp-box"><details><summary>🛠️ Onde está no código</summary><ul style="margin-top:6px">${p.origem.map((x) => `<li><code>${esc(x)}</code></li>`).join("")}</ul></details></div>` : ""}
          ${lib}
        </div></div>`;
    },

    // ---------- Edição (ADMINISTRADOR PRINCIPAL) ----------
    editorHtml(m, p) {
      const opcoes = (sel) => Object.keys(TIPOS).map((t) => `<option value="${t}"${t === sel ? " selected" : ""}>${TIPOS[t].ic} ${TIPOS[t].nome}</option>`).join("");
      const gat = (sel) => Object.keys(GATILHO).map((g) => `<option value="${g}"${g === sel ? " selected" : ""}>${GATILHO[g]}</option>`).join("");
      const linhas = (p.etapas || []).map((e, i) => `<div class="mp-ed-etapa" data-mp-i="${i}">
          <select data-mp-ed="tipo">${opcoes(e.tipo)}</select>
          <div class="mp-ed-campos">
            <input data-mp-ed="texto" placeholder="O que acontece nesta etapa" value="${esc(e.texto || "")}">
            <input data-mp-ed="detalhe" placeholder="Detalhe (opcional)" value="${esc(e.detalhe || "")}">
            ${e.tipo === "decisao" ? `<input data-mp-ed="sim" placeholder="Se SIM…" value="${esc(e.sim || "")}"><input data-mp-ed="nao" placeholder="Se NÃO…" value="${esc(e.nao || "")}">` : ""}
          </div>
          <div class="mp-ed-bts"><button type="button" data-mp-mov="-1" title="Subir">↑</button><button type="button" data-mp-mov="1" title="Descer">↓</button><button type="button" data-mp-del="1" title="Excluir">🗑</button></div>
        </div>`).join("");
      const txt = (k, rot, full, area) => `<label class="${full ? "mp-full" : ""}">${rot}${area ? `<textarea data-mp-cab="${k}" rows="2">${esc(Array.isArray(p[k]) ? p[k].join("\n") : (p[k] || ""))}</textarea>` : `<input data-mp-cab="${k}" value="${esc(p[k] || "")}">`}</label>`;
      return `<div class="mp-fluxo-cab"><div class="mp-ed-cab">
          ${txt("nome", "Nome do processo")}<label>Gatilho<select data-mp-cab="gatilho">${gat(p.gatilho || "manual")}</select></label>
          ${txt("objetivo", "Objetivo", true)}
          ${txt("onde", "Onde fica (Menu > Tela)")}${txt("quem", "Quem executa")}
          ${txt("automacoes", "Automações (uma por linha)", false, true)}${txt("documentos", "Documentos (um por linha)", false, true)}
          ${txt("integracoes", "Integrações (uma por linha)", false, true)}${txt("travas", "Regras e travas (uma por linha)", false, true)}
        </div></div>
        <div class="mp-etapas"><div id="mp-ed-lista">${linhas}</div>
          <div class="mp-acoes" style="margin-top:6px;justify-content:space-between">
            <button type="button" class="btn btn-secondary btn-sm" data-mp-add="1">+ Etapa</button>
            <div class="mp-acoes">${p._novo || this.editando._novo ? `<button type="button" class="btn btn-secondary btn-sm" data-mp-excluir-proc="1">Excluir processo</button>` : ""}
              <button type="button" class="btn btn-secondary btn-sm" data-mp-cancelar="1">Cancelar</button>
              <button type="button" class="btn btn-primary btn-sm" data-mp-salvar="1">Salvar</button></div>
          </div></div>`;
    },
    lerEditor() {
      const ed = this.editando; if (!ed) return;
      document.querySelectorAll("#mapa-processos-root [data-mp-cab]").forEach((el) => {
        const k = el.getAttribute("data-mp-cab");
        ed[k] = el.tagName === "TEXTAREA" ? el.value.split("\n").map((x) => x.trim()).filter(Boolean) : el.value.trim();
      });
      document.querySelectorAll("#mapa-processos-root .mp-ed-etapa").forEach((box) => {
        const e = ed.etapas[Number(box.getAttribute("data-mp-i"))]; if (!e) return;
        box.querySelectorAll("[data-mp-ed]").forEach((el) => { e[el.getAttribute("data-mp-ed")] = el.value.trim(); });
        if (e.tipo !== "decisao") { delete e.sim; delete e.nao; }
      });
    },
    async salvarEdicao() {
      this.lerEditor();
      const ed = this.editando;
      if (!ed.nome) { await avisar("Dê um nome ao processo."); return; }
      const etapas = (ed.etapas || []).filter((e) => e.texto);
      if (!etapas.length) { await avisar("Inclua pelo menos uma etapa com texto."); return; }
      const quem = eu();
      const dados = { nome: ed.nome, objetivo: ed.objetivo || "", gatilho: ed.gatilho || "manual", onde: ed.onde || "", quem: ed.quem || "",
        etapas: etapas.map((e) => { const x = { tipo: TIPOS[e.tipo] ? e.tipo : "sistema", texto: e.texto }; if (e.detalhe) x.detalhe = e.detalhe; if (e.tipo === "decisao") { x.sim = e.sim || ""; x.nao = e.nao || ""; } return x; }),
        automacoes: ed.automacoes || [], documentos: ed.documentos || [], integracoes: ed.integracoes || [], travas: ed.travas || [],
        por: quem.nome, porEmail: quem.email, em: new Date().toISOString() };
      const modId = ed._modulo;
      const ok = await this.gravar((c) => {
        if (ed._criando) {
          c.novos[modId] = c.novos[modId] || [];
          c.novos[modId].push(Object.assign({ id: ed.id, origem: [] }, dados));
        } else {
          c.alterados[ed.id] = dados;
        }
      });
      if (!ok) return;
      this.procAberto = ed.id; this.editando = null;
      toast("Processo salvo no mapa.");
      this.render();
    },

    // ---------- Liberações ----------
    usuarios() {
      let L = [];
      try { L = typeof window.getCrmUsersList === "function" ? window.getCrmUsersList() || [] : []; } catch (e) { L = []; }
      return L.filter((u) => u && u.email).map((u) => ({ email: String(u.email).toLowerCase(), nome: u.name || u.nome || u.email }))
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    },
    nomeDe(email) { const u = this.usuarios().find((x) => x.email === email); return u ? u.nome : email; },
    pessoasHtml(tipo, id, lista) {
      const ja = (lista || []).map((x) => String(x).toLowerCase());
      const ops = this.usuarios().filter((u) => ja.indexOf(u.email) < 0).map((u) => `<option value="${esc(u.email)}">${esc(u.nome)}</option>`).join("");
      return `<div class="mp-lib-pessoas">${ja.map((e) => `<span class="mp-pessoa">${esc(this.nomeDe(e))}<button type="button" title="Tirar a liberação" data-mp-lib-tirar="${tipo}|${esc(id)}|${esc(e)}">×</button></span>`).join("") || '<small style="color:#64748b">Só administradores.</small>'}
        <span class="mp-lib-add"><select data-mp-lib-sel="${tipo}|${esc(id)}"><option value="">Liberar para…</option>${ops}</select><button type="button" class="btn btn-secondary btn-sm" data-mp-lib-add="${tipo}|${esc(id)}">Liberar</button></span></div>`;
    },
    libProcHtml(p) {
      return `<div class="mp-box"><h5>🔓 Liberado para</h5>${this.pessoasHtml("processos", p.id, this.cfg.liberacoes.processos[p.id])}
        <small style="display:block;margin-top:6px;color:#64748b">Administradores sempre veem. A pessoa também precisa da permissão do menu Mapa de processos.</small></div>`;
    },
    liberacoesHtml(mods) {
      return `<p class="mp-mod-resumo">Escolha quem, além dos administradores, pode ver cada módulo inteiro ou só alguns processos. A pessoa também precisa da permissão "Mapa de processos" no perfil (Usuários e Perfis).</p>`
        + mods.map((m) => `<div class="mp-lib-mod"><h4><span>${esc(m.icone || "")} ${esc(m.nome)}</span><small style="color:#64748b">${m.processos.length} processos</small></h4>
          <div style="font-size:.75rem;font-weight:800;color:#475569;margin-bottom:4px">MÓDULO INTEIRO</div>${this.pessoasHtml("modulos", m.id, this.cfg.liberacoes.modulos[m.id])}
          <details><summary>Liberar processos um a um</summary>${m.processos.map((p) => `<div class="mp-lib-proc"><span>${esc(p.nome)}</span>${this.pessoasHtml("processos", p.id, this.cfg.liberacoes.processos[p.id])}</div>`).join("")}</details></div>`).join("");
    },
    async liberar(chave, email, tirar) {
      const [tipo, id] = chave.split("|");
      if (!email) return;
      const ok = await this.gravar((c) => {
        const L = c.liberacoes[tipo]; const atual = (L[id] || []).map((x) => String(x).toLowerCase());
        const novo = tirar ? atual.filter((x) => x !== email) : (atual.indexOf(email) < 0 ? atual.concat(email) : atual);
        if (novo.length) L[id] = novo; else delete L[id];
      });
      if (ok) { toast(tirar ? "Liberação retirada." : "Liberado."); this.render(); }
    },

    // ---------- Rotinas ----------
    rotinasHtml() {
      const R = (this.base().rotinas || []).filter((r) => !this.busca || semAcento([r.nome, r.oQueFaz, r.modulo, r.caminho].join(" ")).indexOf(semAcento(this.busca)) >= 0);
      if (!R.length) return '<div class="mp-vazio">Nenhuma rotina com essa busca.</div>';
      return `<p class="mp-mod-resumo">Rotinas que o servidor roda sozinho, sem ninguém clicar. Horários em Brasília. A situação de cada execução fica em Segurança > Saúde das rotinas.</p>
        <div class="cc-scroll" style="max-height:none"><table class="cc-table is-confortavel"><thead><tr><th>Rotina</th><th>Quando roda</th><th>O que faz</th><th>Módulo</th><th>Grava / envia</th></tr></thead><tbody>
        ${R.map((r) => `<tr><td style="font-weight:700;white-space:normal">${esc(r.nome)}<br><code style="font-size:.68rem;color:#64748b;font-weight:400">${esc(r.caminho)}</code></td><td style="white-space:normal">${esc(r.horario)}</td><td style="white-space:normal">${esc(r.oQueFaz)}</td><td>${esc(r.modulo)}</td><td style="white-space:normal">${esc(r.grava || "")}</td></tr>`).join("")}
        </tbody></table></div>`;
    },

    // ---------- Eventos ----------
    ligarTopo() {
      const inp = document.getElementById("mp-busca");
      if (inp) inp.addEventListener("input", () => {
        this.busca = inp.value; this.procAberto = "";
        const pos = inp.selectionStart; this.render();
        const n = document.getElementById("mp-busca"); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) {} }
      });
    },
    ligarCorpo(root) {
      root.onclick = async (ev) => {
        const t = ev.target.closest("[data-mp-aba],[data-mp-filtro],[data-mp-proc],[data-mp-voltar],[data-mp-editar],[data-mp-restaurar],[data-mp-novo],[data-mp-add],[data-mp-mov],[data-mp-del],[data-mp-cancelar],[data-mp-salvar],[data-mp-excluir-proc],[data-mp-lib-add],[data-mp-lib-tirar]");
        if (!t) return;
        const d = t.dataset;
        if (d.mpAba) { this.aba = d.mpAba; this.procAberto = ""; this.editando = null; return this.render(); }
        if (d.mpFiltro) { this.filtro = this.filtro === d.mpFiltro ? "" : d.mpFiltro; this.procAberto = ""; return this.render(); }
        if (d.mpProc) { this.procAberto = d.mpProc; this.render(); return root.scrollIntoView({ behavior: "smooth", block: "start" }); }
        if (d.mpVoltar) { this.procAberto = ""; return this.render(); }
        if (d.mpEditar) {
          const m = this.modulos().find((x) => x.id === this.aba); const p = m && m.processos.find((x) => x.id === d.mpEditar);
          if (p) { this.editando = Object.assign(clone(p), { _modulo: m.id }); this.render(); }
          return;
        }
        if (d.mpNovo) {
          this.editando = { id: d.mpNovo + ".novo-" + Date.now().toString(36), _modulo: d.mpNovo, _criando: true, _novo: true, nome: "", objetivo: "", gatilho: "manual", onde: "", quem: "",
            etapas: [{ tipo: "operador", texto: "" }, { tipo: "fim", texto: "" }], automacoes: [], documentos: [], integracoes: [], travas: [] };
          this.procAberto = this.editando.id;
          const m = this.modulos().find((x) => x.id === d.mpNovo);
          const root2 = document.getElementById("mapa-processos-root");
          root2.innerHTML = this.topoHtml(this.visiveis(), false) + this.editorHtml(m, this.editando); this.ligarTopo(); return;
        }
        if (d.mpAdd || d.mpMov || d.mpDel) {
          this.lerEditor(); const L = this.editando.etapas;
          const box = t.closest(".mp-ed-etapa"); const i = box ? Number(box.getAttribute("data-mp-i")) : -1;
          if (d.mpAdd) L.splice(Math.max(0, L.length - (L.length && L[L.length - 1].tipo === "fim" ? 1 : 0)), 0, { tipo: "sistema", texto: "" });
          else if (d.mpDel) L.splice(i, 1);
          else { const j = i + Number(d.mpMov); if (j >= 0 && j < L.length) { const x = L[i]; L[i] = L[j]; L[j] = x; } }
          return this.redesenharEditor();
        }
        if (d.mpCancelar) { const criando = this.editando && this.editando._criando; this.editando = null; if (criando) this.procAberto = ""; return this.render(); }
        if (d.mpSalvar) return this.salvarEdicao();
        if (d.mpExcluirProc) {
          const ed = this.editando;
          if (!(await confirmar("Excluir o processo \"" + (ed.nome || "novo") + "\" do mapa?"))) return;
          if (ed._criando) { this.editando = null; this.procAberto = ""; return this.render(); }
          const ok = await this.gravar((c) => { Object.keys(c.novos).forEach((k) => { c.novos[k] = (c.novos[k] || []).filter((p) => p.id !== ed.id); }); delete c.alterados[ed.id]; });
          if (ok) { this.editando = null; this.procAberto = ""; toast("Processo excluído."); this.render(); }
          return;
        }
        if (d.mpRestaurar) {
          if (!(await confirmar("Voltar este processo ao levantamento original? Os ajustes feitos nele serão descartados."))) return;
          const ok = await this.gravar((c) => { delete c.alterados[d.mpRestaurar]; });
          if (ok) { toast("Processo restaurado."); this.render(); }
          return;
        }
        if (d.mpLibAdd) { const sel = root.querySelector(`[data-mp-lib-sel="${CSS.escape ? CSS.escape(d.mpLibAdd) : d.mpLibAdd}"]`); return this.liberar(d.mpLibAdd, sel && sel.value, false); }
        if (d.mpLibTirar) { const [tipo, id, email] = d.mpLibTirar.split("|"); return this.liberar(tipo + "|" + id, email, true); }
      };
      root.onkeydown = (ev) => { const c = ev.target.closest && ev.target.closest("[data-mp-proc]"); if (c && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); c.click(); } };
      root.onchange = (ev) => {
        const s = ev.target.closest && ev.target.closest('.mp-ed-etapa [data-mp-ed="tipo"]');
        if (s) { this.lerEditor(); this.redesenharEditor(); }
      };
    },
    redesenharEditor() {
      const root = document.getElementById("mapa-processos-root");
      const ed = this.editando; const m = this.modulos().find((x) => x.id === ed._modulo);
      const y = window.scrollY;
      root.innerHTML = this.topoHtml(this.visiveis(), false) + (ed._criando ? "" : `<div class="ml-tabs mp-tabs" role="tablist"></div>`) + this.editorHtml(m, ed);
      if (!ed._criando) this.render(); else this.ligarTopo();
      window.scrollTo(0, y);
    }
  };

  window.MapaProcessosApp = App;
})();
