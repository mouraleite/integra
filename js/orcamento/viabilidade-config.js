/* Viabilidade › Configurações (09/12/2026).
 * Reúne o que só o módulo Viabilidade usa:
 *  - Premissas: Cenários, Curvas padrão, Regimes tributários e Critérios de avaliação (OrionPremissasApp, modo "viab");
 *  - Obras acompanhadas: centros de custo do painel do Acompanhamento, participação e terreno (editor do OrionObrasApp,
 *    que é desenhado aqui movendo a raiz da tela; só o super administrador grava, como antes).
 * O que outros módulos também usam fica só em Configurações gerais (ou no módulo dono); aqui aparece apenas o atalho
 * "Editar em ...", que leva à tela onde se edita. */
const ViabilidadeConfigApp = {
  aba: "premissas",

  ABAS: [
    { id: "premissas", rotulo: "Premissas", icone: "sliders-horizontal" },
    { id: "obras", rotulo: "Obras acompanhadas", icone: "building" },
    { id: "compartilhadas", rotulo: "Compartilhadas", icone: "share-2" }
  ],

  /* Usadas pela viabilidade e por outros módulos: editadas só no lugar de origem. */
  COMPARTILHADAS: [
    { tab: "orion-premissas", aba: "planos_pagamento", titulo: "Planos de pagamento", onde: "Configurações gerais › Premissas compartilhadas", usa: "Viabilidades e Orçamentos (forecast de vendas)." },
    { tab: "orion-premissas", aba: "indices_projetados", titulo: "Índices projetados", onde: "Configurações gerais › Premissas compartilhadas", usa: "Viabilidades e Modelagem financeira (carteira)." },
    { tab: "orion-premissas", aba: "taxas_funding", titulo: "Taxas de funding", onde: "Configurações gerais › Premissas compartilhadas", usa: "Viabilidades, Acompanhamento, Book de resultados e Modelagem financeira." },
    { tab: "orion-percentuais", titulo: "Percentuais dos empreendimentos", onde: "Configurações gerais › Percentuais dos empreendimentos", usa: "Book de resultados e Modelagem financeira." },
    { tab: "indexadores", titulo: "Indexadores", onde: "Configurações gerais › Indexadores", usa: "Viabilidades (IPCA, INCC e Focus), repactuações, permutas, tabelas vigentes e orçamento." },
    { tab: "centros-custo", titulo: "Centros de custo", onde: "Configurações gerais › Centro de custo", usa: "Acompanhamento (pares empreendedor/proprietário), percentuais, fiscal e o restante do Integra." },
    { tab: "parametrizacao-parceiro", titulo: "Parametrização de parceiros", onde: "Parceiros e sócios › Parametrização", usa: "Acompanhamento (visões empreendedor e parceiro), prestação de contas e portal do parceiro." },
    { tab: "construcao-fiscal", titulo: "Alíquotas do Lucro Presumido", onde: "Fiscal › Calcular impostos", usa: "Acompanhamento (impostos do DFC) e o cálculo de impostos do Fiscal." }
  ],

  esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); },
  root() { return document.getElementById("viabilidade-config-root"); },

  init() {
    this.render();
  },

  render() {
    const root = this.root();
    if (!root) return;
    this.devolverRaizObras(); // antes de redesenhar: a raiz do Acompanhamento pode estar dentro desta tela
    const abas = this.ABAS.map((a) => `<button type="button" role="tab" class="ml-tab ${a.id === this.aba ? "is-active" : ""}" aria-selected="${a.id === this.aba}" onclick="ViabilidadeConfigApp.abrirAba('${a.id}')"><i data-lucide="${a.icone}"></i> ${a.rotulo}</button>`).join("");
    root.innerHTML = `
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px"><div class="ml-tabs" role="tablist" style="flex:1;margin:0">${abas}</div>${window.ViabIntegra ? ViabIntegra.botao("config") : ""}</div>
      <div id="viab-config-premissas-root" style="${this.aba === "premissas" ? "" : "display:none"}"></div>
      <div id="viab-config-obras-host" style="${this.aba === "obras" ? "" : "display:none"}"></div>
      <div id="viab-config-compartilhadas" style="${this.aba === "compartilhadas" ? "" : "display:none"}">${this.htmlCompartilhadas()}</div>`;
    if (window.lucide && window.lucide.createIcons) { try { window.lucide.createIcons(); } catch (e) { /* ícones */ } }
    this.montarAba();
  },

  abrirAba(id) {
    if (!this.ABAS.some((a) => a.id === id)) return;
    if (this.aba === "obras" && id !== "obras") this.devolverObras();
    this.aba = id;
    this.render();
  },

  montarAba() {
    if (this.aba === "premissas") {
      if (window.OrionPremissasApp) window.OrionPremissasApp.init({ modo: "viab" });
      else document.getElementById("viab-config-premissas-root").innerHTML = `<div style="padding:12px;color:#991b1b">Arquivos das premissas não carregaram. Recarregue a página.</div>`;
    } else if (this.aba === "obras") {
      this.montarObras();
    }
  },

  /* ---------- Obras acompanhadas: o editor do Acompanhamento, desenhado aqui ---------- */
  montarObras() {
    const host = document.getElementById("viab-config-obras-host");
    const A = window.OrionObrasApp;
    const raiz = document.getElementById("orion-obras-root");
    if (!host || !A || !raiz) { if (host) host.innerHTML = `<div style="padding:12px;color:#991b1b">Tela do Acompanhamento não carregou. Recarregue a página.</div>`; return; }
    if (!A.podeEditar()) {
      host.innerHTML = `<div class="crm-card" style="padding:16px;font-size:0.85rem;color:#334155">As obras acompanhadas (centros de custo do painel, participação do parceiro e terreno) só são alteradas pelo super administrador.
        <div style="margin-top:10px"><button type="button" class="btn btn-secondary" onclick="switchTab('orion-obras', 'Acompanhamento de empreendimentos')">Abrir o Acompanhamento de empreendimentos</button></div></div>`;
      return;
    }
    if (!this._paiObras) this._paiObras = raiz.parentNode;
    host.innerHTML = "";
    host.appendChild(raiz);
    A.modoConfig = true;
    A.aberto = null;
    if (A.grupos && !A.carregando) A.abrirEditor();
    else { A.render(); if (!A.grupos && !A.carregando) A.carregarBase(); }
  },

  /** Volta a raiz para a tela do Acompanhamento (ao sair desta aba ou abrir o Acompanhamento). */
  devolverObras() {
    const A = window.OrionObrasApp;
    if (A && A.modoConfig) { A.modoConfig = false; A.editor = null; }
    this.devolverRaizObras();
  },
  devolverRaizObras() {
    const raiz = document.getElementById("orion-obras-root");
    if (raiz && this._paiObras && raiz.parentNode !== this._paiObras) this._paiObras.appendChild(raiz);
  },

  /* ---------- Compartilhadas: só atalhos ---------- */
  temAcesso(tab) {
    const li = document.querySelector(`li[data-tab="${tab}"]`);
    if (!li) return false;
    return li.style.display !== "none" && !li.classList.contains("hidden");
  },

  htmlCompartilhadas() {
    const cards = this.COMPARTILHADAS.map((c, i) => {
      const ok = this.temAcesso(c.tab);
      return `<div class="crm-card" style="margin:0;padding:14px;display:flex;flex-direction:column;gap:6px">
        <div style="font-weight:800;color:#105436">${this.esc(c.titulo)}</div>
        <div style="font-size:0.75rem;color:#64748b">Fica em <b>${this.esc(c.onde)}</b>.</div>
        <div style="font-size:0.75rem;color:#334155">Usado por: ${this.esc(c.usa)}</div>
        <div style="margin-top:auto;padding-top:6px">${ok
          ? `<button type="button" class="btn btn-secondary" style="height:36px" onclick="ViabilidadeConfigApp.irPara(${i})"><i data-lucide="external-link"></i> Editar em ${this.esc(c.onde.split(" › ")[0])}</button>`
          : `<span style="font-size:0.72rem;color:#94a3b8">Sem acesso a essa tela no seu perfil.</span>`}</div></div>`;
    }).join("");
    return `<div style="font-size:0.8rem;color:#334155;margin-bottom:10px">Estas configurações também são usadas por outros módulos. Para não haver duas versões, elas são editadas só no lugar de origem.</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px">${cards}</div>`;
  },

  irPara(i) {
    const c = this.COMPARTILHADAS[i];
    if (!c || typeof window.switchTab !== "function") return;
    if (c.tab === "orion-premissas" && window.OrionPremissasApp) { window.OrionPremissasApp.modo = "geral"; window.OrionPremissasApp.aba = c.aba; }
    window.switchTab(c.tab);
  }
};

window.ViabilidadeConfigApp = ViabilidadeConfigApp;

/* Ao abrir o Acompanhamento (ou a DFC de empreendimentos), a raiz da tela volta para o lugar dela. */
document.addEventListener("tabChanged", (e) => {
  const t = e && e.detail;
  if (t !== "viabilidade-config") ViabilidadeConfigApp.devolverObras();
});
