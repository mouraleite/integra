/* Orçamento › Acompanhamento por área (09/12/2026).
 * É a aba "Acompanhamento por Área" do Dashboard de orçamento (OrionAnaliseAreaApp, grupos 04 e 05 da Visão DFC),
 * aberta sozinha pelo menu Orçamento: a raiz da tela vem para esta aba e a barra das outras abas do Dashboard não aparece.
 * Ao sair, a raiz volta para a aba do Dashboard (orion-analise-area), que continua com a barra.
 * Bases: orçamentos e forecasts do Órion (cargas), fechamento de meses, departamentos do orçamento, realizado pela
 * Visão DFC e plano financeiro (grupo sob demanda "orcamento"). Não grava nada. */
const OrcamentoArea = {
  abrir() {
    const host = document.getElementById("orcamento-area-host");
    const raiz = document.getElementById("orion-analise-area-root");
    const A = window.OrionAnaliseAreaApp;
    if (!host) return;
    if (!raiz || !A) { host.innerHTML = `<div style="padding:16px;color:#991b1b">A tela do Acompanhamento por área não carregou. Recarregue a página.</div>`; return; }
    if (!this._pai) this._pai = raiz.parentNode;
    if (raiz.parentNode !== host) host.appendChild(raiz);
    A.semBarra = true;
    A.init();
  },
  devolver() {
    const raiz = document.getElementById("orion-analise-area-root");
    if (window.OrionAnaliseAreaApp) window.OrionAnaliseAreaApp.semBarra = false;
    if (raiz && this._pai && raiz.parentNode !== this._pai) this._pai.appendChild(raiz);
  }
};
window.OrcamentoArea = OrcamentoArea;

document.addEventListener("tabChanged", (e) => {
  if (!e || e.detail !== "orcamento-area") OrcamentoArea.devolver();
});
