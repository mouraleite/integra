/* 23/12/2026: Integra no navegador do celular (até 1024 px). O menu lateral ficava escondido fora da tela e o conteúdo
   perdia 70 px à esquerda (margem do menu recolhido). Aqui: botão ☰ no cabeçalho abre o menu como gaveta por cima
   da tela (com fundo escuro); tocar numa tela do menu ou fora dele fecha. No computador nada muda. */
(function () {
  "use strict";
  const MQ = window.matchMedia ? window.matchMedia("(max-width: 1024px)") : null;
  const celular = () => !!(MQ && MQ.matches) && !window.crmTelaComputador;
  let estavaRecolhido = true;

  function fechar() {
    const sb = document.querySelector(".sidebar");
    if (!document.body.classList.contains("mc-aberto")) return;
    document.body.classList.remove("mc-aberto");
    if (sb && estavaRecolhido) sb.classList.add("collapsed");
  }
  function abrir() {
    const sb = document.querySelector(".sidebar"); if (!sb) return;
    estavaRecolhido = sb.classList.contains("collapsed");
    sb.classList.remove("collapsed");
    document.body.classList.add("mc-aberto");
  }
  function montar() {
    const topo = document.querySelector(".topbar");
    if (!topo || document.getElementById("mc-btn")) return;
    const b = document.createElement("button");
    b.type = "button"; b.id = "mc-btn"; b.className = "mc-btn"; b.setAttribute("aria-label", "Abrir o menu"); b.innerHTML = "<span></span><span></span><span></span>";
    b.onclick = (e) => { e.stopPropagation(); if (document.body.classList.contains("mc-aberto")) fechar(); else setTimeout(abrir, 0); };
    topo.insertBefore(b, topo.firstChild);
    const fundo = document.createElement("div"); fundo.id = "mc-fundo"; fundo.className = "mc-fundo"; fundo.onclick = fechar;
    document.body.appendChild(fundo);
    const sb = document.querySelector(".sidebar");
    // Toque numa tela (link com switchTab) fecha a gaveta; abrir/fechar um grupo (toggleNavMenu) mantém aberta.
    if (sb) sb.addEventListener("click", (e) => {
      const a = e.target.closest("a"); if (!a || !celular()) return;
      const oc = a.getAttribute("onclick") || "";
      if (/toggleNavMenu/.test(oc)) return;
      if (/switchTab|abrir|open/i.test(oc) || a.getAttribute("href")) setTimeout(fechar, 0);
    });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") fechar(); });
    if (MQ && MQ.addEventListener) MQ.addEventListener("change", () => { if (!celular()) fechar(); });
  }
  window.MenuCelular = { abrir, fechar };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", montar); else montar();
})();
