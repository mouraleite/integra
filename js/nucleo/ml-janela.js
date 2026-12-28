/**
 * MlJanela (16/12/2026): janela do Integra no lugar de window.confirm / window.prompt.
 * Proposta de orçamento e forecast (Fase 0). Mesmo visual das janelas do Integra (modal-overlay, modal-box,
 * botão laranja "Fechar" no cabeçalho). Devolve Promise.
 *   await MlJanela.confirmar({ titulo, texto, botao: "Confirmar", perigo: false })            → true | false
 *   (opcional: html no lugar de texto; largura em px, padrão 520)
 *   await MlJanela.pedirTexto({ titulo, texto, rotulo, valor, botao, obrigatorio: true })      → texto | null
 * Esc, "Fechar", "Cancelar" ou clique fora = cancelar.
 */
(function () {
  "use strict";
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  let atual = null;

  function css() {
    if (document.getElementById("mlj-css")) return;
    const st = document.createElement("style");
    st.id = "mlj-css";
    st.textContent = `
      .mlj-ov { z-index: 12000; }
      .mlj-box.modal-box { width: min(520px, 94vw); max-width: 94vw; padding: 0; display: flex; flex-direction: column; }
      .mlj-box .modal-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 16px 20px 10px; margin: 0; }
      .mlj-box .modal-header h3 { margin: 0; font-size: 1.05rem; }
      .mlj-corpo { padding: 4px 20px 8px; color: #1c2e24; font-size: .92rem; line-height: 1.45; white-space: pre-line; }
      .mlj-corpo label { display: block; font-weight: 600; margin: 10px 0 4px; font-size: .85rem; }
      .mlj-corpo textarea { width: 100%; box-sizing: border-box; min-height: 74px; padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; resize: vertical; }
      .mlj-erro { color: #b91c1c; font-size: .82rem; margin-top: 6px; min-height: 1em; }
      .mlj-pe { display: flex; justify-content: flex-end; gap: 8px; padding: 10px 20px 16px; }
      .mlj-pe .btn.mlj-perigo { background: #b91c1c; border-color: #b91c1c; color: #fff; }
      .mlj-pe .btn { height: 40px; padding: 0 16px; display: inline-flex; align-items: center; }
    `;
    document.head.appendChild(st);
  }

  function fechar(valor) {
    if (!atual) return;
    const { ov, resolver, onKey } = atual;
    atual = null;
    document.removeEventListener("keydown", onKey, true);
    ov.classList.remove("active");
    ov.remove();
    resolver(valor);
  }

  function abrir(o, comTexto) {
    if (atual) fechar(comTexto ? null : false);
    css();
    return new Promise((resolver) => {
      const ov = document.createElement("div");
      ov.className = "modal-overlay mlj-ov";
      const corBotao = o.perigo ? "btn btn-primary mlj-perigo" : "btn btn-primary";
      ov.innerHTML = `<div class="modal-box mlj-box" role="dialog" aria-modal="true"${o.largura ? ` style="width:min(${Number(o.largura) || 520}px, 94vw)"` : ""}>
        <div class="modal-header"><h3>${esc(o.titulo || "Confirmar")}</h3><button type="button" class="btn btn-fechar" data-mlj="x">Fechar</button></div>
        <div class="mlj-corpo">${o.html || esc(o.texto || "")}${comTexto ? `<label for="mlj-txt">${esc(o.rotulo || "Motivo")}</label><textarea id="mlj-txt">${esc(o.valor || "")}</textarea><div class="mlj-erro" id="mlj-erro"></div>` : ""}</div>
        <div class="mlj-pe"><button type="button" class="btn btn-outline" data-mlj="x">Cancelar</button><button type="button" class="${corBotao}" data-mlj="ok">${esc(o.botao || "Confirmar")}</button></div>
      </div>`;
      document.body.appendChild(ov);
      const ok = () => {
        if (!comTexto) return fechar(true);
        const v = (ov.querySelector("#mlj-txt").value || "").trim();
        if (o.obrigatorio !== false && !v) { ov.querySelector("#mlj-erro").textContent = "Preencha para continuar."; return; }
        fechar(v);
      };
      ov.addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-mlj]");
        if (ev.target === ov || (b && b.getAttribute("data-mlj") === "x")) return fechar(comTexto ? null : false);
        if (b && b.getAttribute("data-mlj") === "ok") ok();
      });
      const onKey = (ev) => {
        if (ev.key === "Escape") { ev.stopPropagation(); fechar(comTexto ? null : false); }
        else if (ev.key === "Enter" && !comTexto) { ev.preventDefault(); ok(); }
      };
      document.addEventListener("keydown", onKey, true);
      atual = { ov, resolver, onKey };
      ov.classList.add("active");
      setTimeout(() => { const t = ov.querySelector(comTexto ? "#mlj-txt" : '[data-mlj="ok"]'); if (t) t.focus(); }, 0);
    });
  }

  window.MlJanela = {
    confirmar: (o) => abrir(o || {}, false),
    pedirTexto: (o) => abrir(o || {}, true)
  };
})();
