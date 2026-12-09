/* Órion (transição) › Dashboard de orçamento — o mesmo menu do Órion (Orçamento › Dashboard de Orçamento), com as 9 telas:
 * Resumo Geral, Analítico de Gastos I, Realizado CP (detalhe), Analítico dos Gastos II, Geração de Caixa, Indicadores e Metas,
 * Investimentos, Recebimento por Grupo e Receita de Lotes.
 * No Integra elas são recortes de duas telas que já existem: Resumo do orçamento (orion-resumo.js) e Analítico de gastos
 * (orion-analitico.js). Aqui fica só a navegação: a barra com as 9 opções no topo das duas telas e o recorte de cada opção.
 * Não grava nada. */
const OrionDashOrcamento = {
  ITENS: [
    { k: "resumo", t: "Resumo Geral", tela: "resumo", modo: "resumo" },
    { k: "bruta", t: "Receita Bruta", tela: "analitico", conteudo: "receitas", visao: "bruta" },
    { k: "analitico1", t: "Analítico de Gastos I", tela: "analitico", conteudo: "despesas", visao: "cc" },
    { k: "realizado", t: "Realizado CP (detalhe)", tela: "analitico", conteudo: "despesas", visao: "pagamentos" },
    { k: "analitico2", t: "Analítico dos Gastos II", tela: "analitico", conteudo: "despesas", visao: "plano" },
    { k: "geracao", t: "Geração de Caixa", tela: "resumo", modo: "geracao" },
    { k: "indicadores", t: "Indicadores e Metas", tela: "resumo", modo: "indicadores" },
    { k: "investimentos", t: "Investimentos", tela: "analitico", conteudo: "investimentos", visao: "cc" },
    // 03/12/2026: Recebimento por Grupo tem tela própria (orion-recebimento-grupo.js), com a regra do BI, na área do Analítico
    { k: "recebimento", t: "Recebimento por Grupo", tela: "analitico", receb: true },
    { k: "lotes", t: "Receita de Lotes", tela: "analitico", conteudo: "lotes", visao: "bi" },
    // 02/12/2026: o Acompanhamento de orçamento por Área (grupos 04 e 05) saiu do menu e virou aba do Dashboard,
    // com os filtros dele e a mesma permissão de antes (Análise de orçamento)
    { k: "area", t: "Acompanhamento por Área", tela: "area" }
  ],
  TELAS: {
    resumo: { tab: "orion-resumo", titulo: "Dashboard de orçamento (Órion)", perm: "sub_orion_geral_resumo_orcamento_acessar", app: () => window.OrionResumoApp },
    analitico: { tab: "orion-analitico", titulo: "Dashboard de orçamento (Órion)", perm: "sub_orion_geral_analitico_gastos_acessar", app: () => window.OrionAnaliticoApp },
    area: { tab: "orion-analise-area", titulo: "Dashboard de orçamento (Órion)", perm: "sub_orion_geral_analise_orcamento_acessar", app: () => window.OrionAnaliseAreaApp }
  },

  pode(tela) {
    if (typeof window.isCrmSuperAdmin === "function" && window.isCrmSuperAdmin()) return true;
    return typeof window.hasCrmPerm !== "function" || window.hasCrmPerm(this.TELAS[tela].perm);
  },
  /** Qual das 9 opções a tela está mostrando agora (pelo recorte em uso). */
  atual(tela) {
    if (tela === "area") return "area";
    if (tela === "analitico" && window.OrionRecebGrupoApp && OrionRecebGrupoApp.ativo) return "recebimento";
    if (tela === "analitico" && window.OrionAnaliticoApp && OrionAnaliticoApp.abaDash) return OrionAnaliticoApp.abaDash;
    if (tela === "resumo") { const m = (window.OrionResumoApp && OrionResumoApp.modoDash) || "resumo"; return m === "geracao" ? "geracao" : m === "indicadores" ? "indicadores" : "resumo"; }
    const A = window.OrionAnaliticoApp || {};
    const it = this.ITENS.find((x) => x.tela === "analitico" && x.conteudo === A.conteudo && x.visao === A.visao) || (A.conteudo === "lotes" ? this.ITENS.find((x) => x.k === "lotes") : A.conteudo === "despesas" && A.visao === "dfc" ? this.ITENS.find((x) => x.k === "analitico1") : null);
    return it ? it.k : null;
  },
  /** "Agrupar por" de cada aba do Analítico (03/12/2026): só as opções que fazem sentido na aba, com nome simples e uma frase
   *  dizendo o que a tabela mostra. Aba com uma opção só não mostra o campo. */
  VISOES: {
    analitico1: [["cc", "Centro de custo", "Cada centro de custo com os seus planos, orçado × realizado mês a mês."], ["dfc", "Grupo da DFC", "Grupo da visão DFC › produto › plano, o mesmo agrupamento das linhas do DFC."]],
    // 07/12/2026: Empresa › produto e Centro de custo também no Analítico dos Gastos II
    analitico2: [["plano", "Plano financeiro", "Cada plano financeiro somando todos os centros de custo, mês a mês."], ["empresa", "Empresa › produto", "Empresa › produto › centro de custo › plano, com cartões e gráfico do mês."], ["cc", "Centro de custo", "Cada centro de custo com os seus planos, orçado × realizado mês a mês."]],
    realizado: [["pagamentos", "Lançamentos", "Cada pagamento do caixa que forma o realizado."]],
    investimentos: [["cc", "Centro de custo", "Cada centro de custo com os seus planos, orçado × realizado mês a mês."], ["plano", "Plano financeiro", "Cada plano financeiro somando todos os centros de custo, mês a mês."], ["dfc", "Grupo da DFC", "Grupo da visão DFC › produto › plano, o mesmo agrupamento das linhas do DFC."]],
    bruta: [["bruta", "Empresa › produto", "Empresa › produto › centro de custo › plano, com cartões e gráfico do mês."], ["cc", "Centro de custo", "Cada centro de custo com os seus planos, orçado × realizado mês a mês."]],
    lotes: [["bi", "Por empresa", "Empresa › empreendimento, período analisado e acumulado do ano lado a lado."], ["cc", "Centro de custo › mês", "Cada centro de custo com os seus planos, orçado × realizado mês a mês."]]
  },
  ir(k) {
    const it = this.ITENS.find((x) => x.k === k);
    if (!it) return;
    const T = this.TELAS[it.tela], app = T.app();
    if (!app) return;
    if (window.OrionRecebGrupoApp) OrionRecebGrupoApp.ativo = !!it.receb;
    if (it.tela === "resumo") app.modoDash = it.modo;
    else if (it.receb) { /* tela própria na área do Analítico */ }
    else if (it.tela === "area") { /* tela própria: só abre */ }
    else {
      const C = window.OrionOrcamentoCalc;
      const tipo = (c) => { const r = C && C.RECORTES && C.RECORTES[c]; return r ? r.tipo : c === "receitas" ? "RECEITAS" : "DESPESAS"; };
      // mesmo tipo (despesas × despesas, receitas × receitas): troca o recorte sem precisar calcular de novo
      if (app.conteudo !== it.conteudo) {
        if (tipo(app.conteudo) === tipo(it.conteudo)) { app.conteudo = it.conteudo; app.abertos = {}; }
        else {
          // despesas × receitas: usa o cálculo que o "Calcular" já deixou pronto para o outro tipo (mesmos filtros)
          const pronto = this.prontoAnalitico(app, tipo(it.conteudo));
          app.conteudo = it.conteudo; app.abertos = {}; app.meses = null;
          if (pronto) app.dados = pronto; else { app.versao = ""; app.dados = null; }
        }
      }
      app.visao = it.visao;
      app.abaDash = it.k; // 03/12/2026: a aba do Dashboard fica marcada mesmo trocando o "Agrupar por"
    }
    const visivel = document.getElementById("tab-" + T.tab) && document.getElementById("tab-" + T.tab).style.display !== "none";
    if (!visivel && typeof window.switchTab === "function") window.switchTab(T.tab, T.titulo);
    else if (typeof app.render === "function") app.render();
    window.scrollTo(0, 0);
  },
  barra(tela) {
    this.ligar();
    const at = this.atual(tela);
    const itens = this.ITENS.filter((x) => this.pode(x.tela));
    const pre = this._pre ? `<span style="font-size:0.75rem;font-weight:600;color:#6b8474;margin-left:10px">carregando as outras abas: ${this.esc(this._pre)}…</span>` : "";
    return `<div class="odo-barra"><div class="odo-tit">Dashboard de orçamento${pre}</div><div class="odo-pills">${itens.map((x) => `<button type="button" class="odo-pill ${x.k === at ? "on" : ""}" onclick="OrionDashOrcamento.ir('${x.k}')">${x.t}</button>`).join("")}</div></div>`;
  },
  esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); },
  /** Filtros que a análise usou (para reaproveitar o cálculo só com os mesmos filtros). */
  chaveFiltros(app) { return [app.ano, app.dept, app.ate || "", app.base, app.versao || "", (app.empresas || []).join(",")].join("|"); },
  prontoAnalitico(app, tipo) {
    const x = app._porTipo && app._porTipo[tipo];
    return x && x.chave === this.chaveFiltros(app) ? x.dados : null;
  },
  /**
   * "Calcular" carrega todas as abas: depois que a aba aberta calcula, as outras telas do Dashboard recebem o mesmo ano,
   * departamento, base, versão, mês e empresas e calculam em seguida (uma de cada vez). O realizado do Sienge é lido uma vez
   * só (OrionRealizado guarda em memória) e os meses fechados vêm do banco. Só lê: nada é gravado além do resumo do realizado.
   */
  async preCarregar(origem) {
    if (this._pre) return;
    const apps = { resumo: window.OrionResumoApp, analitico: window.OrionAnaliticoApp, area: window.OrionAnaliseAreaApp };
    const copiar = (de, para, campos) => campos.forEach((c) => { if (de[c] !== undefined && para[c] !== undefined) para[c] = Array.isArray(de[c]) ? de[c].slice() : de[c]; });
    const orig = (app) => this._origCalc.get(app) || app.calcular;
    const fila = [];
    const T = (app) => Object.keys(apps).find((k) => apps[k] === app);
    const tOrig = T(origem);
    if (tOrig !== "resumo" && apps.resumo && this.pode("resumo")) fila.push(["resumo", "Resumo, Geração de Caixa e Indicadores"]);
    if (apps.analitico && this.pode("analitico")) {
      const tipoAtual = tOrig === "analitico" ? origem.tipoAtual() : null;
      if (tipoAtual !== "DESPESAS") fila.push(["analitico:despesas", "Analíticos e Investimentos"]);
      if (tipoAtual !== "RECEITAS") fila.push(["analitico:receitas", "Recebimento e Receita de Lotes"]);
    }
    if (tOrig !== "area" && apps.area && this.pode("area")) fila.push(["area", "Acompanhamento por Área"]);
    if (window.OrionRecebGrupoApp && this.pode("analitico") && !OrionRecebGrupoApp.dados) fila.push(["receb", "Recebimento por Grupo"]);
    if (!fila.length) return;
    try {
      for (const [k, rot] of fila) {
        this._pre = rot; this.redesenhar(origem);
        if (k === "receb") { try { await window.OrionRecebGrupoApp.preCarregar(); } catch (e) { /* aba própria */ } continue; }
        const [nome, tipo] = k.split(":"), app = apps[nome];
        if (!app) continue;
        if (nome === "area") copiar(origem, app, ["ano", "dept", "empresas"]);
        else copiar(origem, app, ["ano", "dept", "ate", "base", "versao", "empresas"]);
        if (nome === "area" ? !(app.cabs && app.cabs.orcamentos) : !(app.cabs && app.cabs[app.base])) { try { await app.lerCabecalhos(); } catch (e) { continue; } }
        if (nome === "analitico") {
          // calcula numa cópia sem tela, para não mexer no que a aba aberta está mostrando
          const copia = Object.assign({}, app, { render() {}, conteudo: tipo === "receitas" ? "receitas" : "despesas", visao: "cc", dados: null, carregando: false, erro: "" });
          await orig(app, "calcular").call(copia);
          if (copia.dados && !copia.erro) {
            (app._porTipo = app._porTipo || {})[copia.tipoAtual()] = { chave: this.chaveFiltros(app), dados: copia.dados };
            if (!app.dados && app.tipoAtual() === copia.tipoAtual()) { app.dados = copia.dados; app.meses = null; }
          }
        } else await app.calcular();
      }
    } catch (e) { console.warn("[Dashboard de orçamento] pré-carga", e); }
    this._pre = "";
    this.redesenhar(origem);
  },
  // o calcular de antes do gancho (a cópia não pode disparar outra pré-carga)
  _origCalc: new WeakMap(),
  redesenhar(app) { try { if (app && typeof app.render === "function") app.render(); } catch (e) { /* tela */ } },
  /** Liga o "Calcular" de cada tela do Dashboard: guarda o cálculo por tipo e dispara a pré-carga das outras abas. */
  ligarCalcular() {
    Object.keys(this.TELAS).forEach((tela) => {
      const app = this.TELAS[tela].app();
      if (!app || app._dashCalc || typeof app.calcular !== "function") return;
      const orig = app.calcular;
      OrionDashOrcamento._origCalc.set(app, orig);
      app.calcular = async function () {
        const r = await orig.apply(this, arguments);
        if (this !== app) return r;
        if (tela === "analitico" && this.dados) (this._porTipo = this._porTipo || {})[this.tipoAtual()] = { chave: OrionDashOrcamento.chaveFiltros(this), dados: this.dados };
        if (!OrionDashOrcamento._pre && !this.erro && (this.dados || this.resultado)) setTimeout(() => OrionDashOrcamento.preCarregar(this), 0);
        return r;
      };
      app._dashCalc = true;
    });
  },
  estilos() {
    if (document.getElementById("odo-estilos")) return;
    const st = document.createElement("style");
    st.id = "odo-estilos";
    st.textContent = `.odo-barra { margin-bottom:14px; padding-bottom:12px; border-bottom:1px solid #e7f0ea; }
      .odo-tit { font-size:1.3rem; font-weight:800; color:var(--color-primary); margin-bottom:10px; }
      .odo-pills { display:flex; flex-wrap:wrap; gap:8px; }
      .odo-pill { border:none; background:var(--color-bg-light); padding:8px 16px; border-radius:20px; font-family:var(--font-family); font-size:0.8rem; font-weight:700; color:var(--color-text-muted); cursor:pointer; transition:var(--transition-smooth); white-space:nowrap; }
      .odo-pill:hover { background:rgba(16,84,54,.05); color:var(--color-primary); }
      .odo-pill.on { background:var(--color-primary); color:#fff; }`;
    document.head.appendChild(st);
  },
  /** Coloca a barra no topo das duas telas, depois que elas desenham. */
  ligar() {
    Object.keys(this.TELAS).forEach((tela) => {
      const app = this.TELAS[tela].app();
      if (!app || app._dashLigado) return;
      const orig = app.render;
      app.render = function () {
        orig.apply(this, arguments);
        if (this !== app) return; // Orçado × Realizado herda do Resumo: sem a barra
        if (app.semBarra) return; // aberta pelo menu Orçamento › Acompanhamento por área: só a tela, sem as outras abas
        const root = typeof this.root === "function" ? this.root() : null;
        if (!root) return;
        OrionDashOrcamento.estilos();
        root.insertAdjacentHTML("afterbegin", OrionDashOrcamento.barra(tela));
      };
      app._dashLigado = true;
    });
    this.ligarCalcular();
  }
};
window.OrionDashOrcamento = OrionDashOrcamento;
OrionDashOrcamento.ligar();
