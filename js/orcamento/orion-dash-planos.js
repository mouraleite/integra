/* Órion (transição) › Dashboard de orçamento — filtro "Plano financeiro" (03/12/2026).
 * Nas abas que mostram plano financeiro (Resumo Geral, Receita Bruta, Analíticos I e II, Realizado CP, Investimentos,
 * Receita de Lotes e Acompanhamento por Área). A lista é a dos planos que aparecem nas tabelas da própria aba (código - nome),
 * e a escolha fica guardada separada em cada aba. Filtra o que já foi calculado (sem nova busca no Sienge): cartões, gráficos,
 * tabelas e totais da aba. Funciona junto com o filtro de empresas e com o Consolidado. Não grava nada. */
(function () {
  const X = window.OrionDashExtras, D = window.OrionDashOrcamento;
  if (!X || !D) return;
  const ABAS = ["resumo", "bruta", "analitico1", "realizado", "analitico2", "investimentos", "lotes", "area"];
  const NOMES_ABA = { resumo: "OrionResumoApp", area: "OrionAnaliseAreaApp" };

  Object.assign(X, {
    planosSel: {},   // aba -> [códigos] (ausente = todos)
    plAberto: false, plBusca: "",
    _plLista: {},    // aba -> { ref, itens }
    /** Chave da aba atual (as abas do Analítico com outra visão escolhida no campo Visão ficam com chave própria). */
    abaDe(tela) {
      const k = D.atual(tela);
      if (k) return k;
      const A = window.OrionAnaliticoApp || {};
      return tela === "analitico" ? `analitico:${A.conteudo}:${A.visao}` : tela;
    },
    temPlano(aba) { return ABAS.indexOf(aba) >= 0 || /^analitico:/.test(aba); },
    appDa(tela) { return tela === "resumo" ? window.OrionResumoApp : tela === "area" ? window.OrionAnaliseAreaApp : window.OrionAnaliticoApp; },
    selDe(aba) { return Object.prototype.hasOwnProperty.call(this.planosSel, aba) ? this.planosSel[aba] : null; },

    /** Planos da aba (código e nome), a partir das linhas que a aba mostra. */
    listaPlanos(tela, aba) {
      const app = this.appDa(tela);
      if (!app) return [];
      const ref = tela === "resumo" ? app.resultado : app.dados;
      if (!ref) return [];
      const cache = this._plLista[aba];
      if (cache && cache.ref === ref && cache.chave === (app.conteudo || "") + "|" + (app.visao || "")) return cache.itens;
      const m = new Map();
      const add = (pl, nome) => { const k = String(pl || "").replace(/\D/g, ""); if (k && !m.has(k)) m.set(k, String(nome || "")); else if (k && !m.get(k) && nome) m.set(k, String(nome)); };
      try {
        if (tela === "resumo") (ref.desp || []).concat(ref.rec || []).forEach((l) => add(l.plano, l.plano_nome));
        else if (tela === "area") {
          this._semPlano = true;
          const arv = app.montar();
          this._semPlano = false;
          const visto = new Set();
          const andar = (n) => { if (!n || typeof n !== "object" || visto.has(n)) return; visto.add(n); if (Array.isArray(n)) return n.forEach(andar); if (n.tipo === "plano") add(n.codigo, n.nome); Object.keys(n).forEach((k) => { const v = n[k]; if (v && typeof v === "object" && k !== "per") andar(v); }); };
          andar(arv);
        } else {
          const C = app.C();
          C.filtrarRecorte(ref.desp, app.conteudo).forEach((l) => add(l.plano, l.plano_nome));
        }
      } catch (e) { this._semPlano = false; console.warn("[Dashboard] lista de planos", e); }
      const itens = [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "pt-BR", { numeric: true })).map(([id, nome]) => ({ id, label: `${id} - ${nome}`.trim() }));
      this._plLista[aba] = { ref, chave: (app.conteudo || "") + "|" + (app.visao || ""), itens };
      return itens;
    },

    htmlPlanos(tela) {
      const aba = this.abaDe(tela);
      if (!this.temPlano(aba) || !window.MlEmpresaFilter) return "";
      const itens = this.listaPlanos(tela, aba);
      if (!itens.length) return `<div style="min-width:280px"><div class="ml-emp-filter-label">Plano financeiro</div><div class="ofg-fake" style="height:32px;display:flex;align-items:center;padding:0 10px;border:1px solid #e2e8f0;border-radius:8px;color:#94a3b8;font-size:0.8rem">Todos · calcule para filtrar</div></div>`;
      const sel = this.selDe(aba);
      return `<div class="odo-plano" style="min-width:320px;max-width:460px">${MlEmpresaFilter.html({ id: "odo-plano-filtro", label: "Plano financeiro", items: itens, selectedIds: sel ? sel : itens.map((x) => x.id), open: this.plAberto, query: this.plBusca, emptyMeansAll: false, countMode: true, nouns: { singular: "plano", plural: "planos", none: "Nenhum plano" } })}</div>`;
    },
    ligarPlanos(tela) {
      if (!window.MlEmpresaFilter || !document.getElementById("odo-plano-filtro")) return;
      const aba = this.abaDe(tela), app = this.appDa(tela);
      const todos = () => this.listaPlanos(tela, aba).map((x) => x.id);
      const mudar = (lista) => { if (lista && lista.length === todos().length) delete this.planosSel[aba]; else this.planosSel[aba] = lista; app.render(); };
      MlEmpresaFilter.bind("odo-plano-filtro", {
        toggleOpen: () => { this.plAberto = !this.plAberto; app.render(); },
        close: () => { this.plAberto = false; app.render(); },
        setQuery: (q) => { this.plBusca = q; app.render(); const i = document.getElementById("odo-plano-filtro-search"); if (i) { i.focus(); i.setSelectionRange(q.length, q.length); } },
        toggleId: (id, on) => { const s = new Set(this.selDe(aba) || todos()); if (on) s.add(String(id)); else s.delete(String(id)); mudar([...s]); },
        selectAll: () => mudar(null),
        selectNone: () => mudar([])
      });
    },
    /** Linhas e realizado só dos planos escolhidos na aba. */
    filtrarPlanos(aba, linhas, alocacoes) {
      const sel = this.selDe(aba);
      if (!sel || this._semPlano) return null;
      const s = new Set(sel.map(String));
      const ok = (p) => s.has(String(p || "").replace(/\D/g, ""));
      return { linhas: (linhas || []).filter((l) => ok(l.plano)), alocacoes: (alocacoes || []).filter((a) => ok(a.plano)) };
    }
  });

  // topo: filtro de plano junto do tipo de análise
  const origTopo = X.htmlTopo;
  X.htmlTopo = function (tela) {
    const h = origTopo.apply(this, arguments);
    const p = this.htmlPlanos(tela);
    if (!p) return h;
    const s = '<span style="margin-left:auto;';
    const i = h.indexOf(s);
    return i < 0 ? h + p : h.slice(0, i) + p + h.slice(i);
  };

  /** Cópia do realizado com só as alocações filtradas (mantém o detalhe e os métodos). */
  const realCom = (real, alocacoes) => Object.assign(Object.create(Object.getPrototypeOf(real || {})), real, { alocacoes });

  // Resumo Geral: troca o resultado pelo filtrado enquanto a tela é montada
  const R = window.OrionResumoApp;
  if (R && !R._planoLigado) {
    const oh = R.htmlResultado;
    R.htmlResultado = function () {
      if (this !== R || !this.resultado || (this.modoDash && this.modoDash !== "resumo")) return oh.apply(this, arguments);
      X.listaPlanos("resumo", "resumo");
      const d = this.resultado, fd = X.filtrarPlanos("resumo", d.desp, d.real.alocacoes);
      if (!fd) return oh.apply(this, arguments);
      const fr = X.filtrarPlanos("resumo", d.rec, []);
      this.resultado = Object.assign({}, d, { desp: fd.linhas, rec: fr.linhas, real: realCom(d.real, fd.alocacoes) });
      try { return oh.apply(this, arguments); } finally { this.resultado = d; }
    };
    const orr = R.render;
    R.render = function () { const r = orr.apply(this, arguments); if (this === R) X.ligarPlanos("resumo"); return r; };
    R._planoLigado = true;
  }
  // Analítico (Receita Bruta, Analíticos, Realizado CP, Investimentos, Receita de Lotes)
  const A = window.OrionAnaliticoApp;
  if (A && !A._planoLigado) {
    const oh = A.htmlResultado;
    A.htmlResultado = function () {
      if (this !== A || !this.dados) return oh.apply(this, arguments);
      const aba = X.abaDe("analitico");
      X.listaPlanos("analitico", aba);
      const d = this.dados, f = X.filtrarPlanos(aba, d.desp, d.real.alocacoes);
      if (!f) return oh.apply(this, arguments);
      this.dados = Object.assign({}, d, { desp: f.linhas, real: realCom(d.real, f.alocacoes) });
      try { return oh.apply(this, arguments); } finally { this.dados = d; }
    };
    const orr = A.render;
    A.render = function () { const r = orr.apply(this, arguments); if (this === A && !(window.OrionRecebGrupoApp && OrionRecebGrupoApp.ativo)) X.ligarPlanos("analitico"); return r; };
    A._planoLigado = true;
  }
  // Acompanhamento por Área
  const ligarArea = () => {
    const G = window.OrionAnaliseAreaApp;
    if (!G || G._planoLigado) return;
    const om = G.montar;
    G.montar = function () {
      const d = this.dados;
      const f = d ? X.filtrarPlanos("area", d.nfc, d.real && d.real.alocacoes) : null;
      if (!f) return om.apply(this, arguments);
      const fr = X.filtrarPlanos("area", d.refL, []);
      this.dados = Object.assign({}, d, { nfc: f.linhas, refL: fr.linhas, real: realCom(d.real, f.alocacoes) });
      try { return om.apply(this, arguments); } finally { this.dados = d; }
    };
    const orr = G.render;
    G.render = function () { const r = orr.apply(this, arguments); X.ligarPlanos("area"); return r; };
    G._planoLigado = true;
  };
  ligarArea();
  if (!window.OrionAnaliseAreaApp) document.addEventListener("DOMContentLoaded", ligarArea);
})();
