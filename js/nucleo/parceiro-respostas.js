/* Pop-up "Resposta de parceiro" (23/12/2026), só para o ADMINISTRADOR PRINCIPAL.
   Quando um parceiro responde o e-mail de relatório ("[Integra Parceiros #...]"), a rotina central-email-respostas
   grava a resposta (api/_lib/parceiro-respostas.js). Ao entrar no Integra e a cada 10 min, este pop-up mostra as
   respostas ainda não tratadas, com o texto do parceiro e o botão "Marcar como tratada".
   "Ver depois" esconde até a próxima entrada. Liga/desliga em Alertas e pop-ups (id "parceiro-respostas"). */
(function () {
  "use strict";
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const dh = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); };
  const toast = (m, t) => (typeof window.showToast === "function" ? window.showToast(m, t) : null);

  function css() {
    if (document.getElementById("prr-css")) return;
    const s = document.createElement("style");
    s.id = "prr-css";
    s.textContent = `
      .prr-ov{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:9000;display:flex;align-items:center;justify-content:center;padding:16px}
      .prr-pop{background:#fff;border-radius:14px;width:min(640px,96vw);max-height:86vh;display:flex;flex-direction:column;box-shadow:0 20px 50px rgba(0,0,0,.25)}
      .prr-cab{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:16px 20px;border-bottom:1px solid #e5e7eb}
      .prr-cab strong{color:#105436;font-size:1.05rem}.prr-cab p{margin:2px 0 0;color:#64748b;font-size:.82rem}
      .prr-corpo{overflow:auto;padding:12px 20px;display:flex;flex-direction:column;gap:12px}
      .prr-it{border:1px solid #e5e7eb;border-radius:10px;padding:12px 14px;background:#f8fafc}
      .prr-it h4{margin:0 0 2px;font-size:.9rem;color:#0f172a}.prr-it small{color:#64748b}
      .prr-txt{white-space:pre-wrap;margin:8px 0;font-size:.86rem;color:#1e293b;background:#fff;border:1px solid #eef2f7;border-radius:8px;padding:8px 10px;max-height:220px;overflow:auto}
      .prr-acoes{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
      .prr-acoes input{flex:1;min-width:180px}
      .prr-rod{padding:12px 20px;border-top:1px solid #e5e7eb;display:flex;justify-content:flex-end}`;
    document.head.appendChild(s);
  }

  const App = {
    itens: [], adiado: false, _iniciado: false,
    pode() { return typeof window.crmAdminPrincipal === "function" && window.crmAdminPrincipal(); },
    async verificar() {
      if (!this.pode() || this.adiado) return;
      if (typeof window.PopupAtivo === "function" && window.PopupAtivo("parceiro-respostas") === false) return;
      if (document.getElementById("prr-ov")) return;
      try {
        const r = await fetch("/api/parceiro-respostas", { headers: { Accept: "application/json" } });
        if (!r.ok) return;
        const j = await r.json();
        this.itens = (j && j.itens) || [];
      } catch (e) { return; }
      if (this.itens.length) this.pintar();
    },
    pintar() {
      css();
      let ov = document.getElementById("prr-ov");
      if (!this.itens.length) { if (ov) ov.remove(); return; }
      if (!ov) { ov = document.createElement("div"); ov.id = "prr-ov"; ov.className = "prr-ov"; document.body.appendChild(ov); }
      const n = this.itens.length;
      ov.innerHTML = `<div class="prr-pop" role="dialog" aria-modal="true" aria-label="Resposta de parceiro">
        <div class="prr-cab"><div><strong>✉️ ${n === 1 ? "Resposta de parceiro" : n + " respostas de parceiros"}</strong><p>Respostas aos e-mails de relatório dos parceiros.</p></div>
          <button type="button" class="btn btn-fechar" data-prr-dep>Fechar</button></div>
        <div class="prr-corpo">${this.itens.map((x) => `<div class="prr-it">
          <h4>${esc(x.nome || x.de)} <small>· ${esc(x.de)}</small></h4>
          <small>${esc(dh(x.em))} · relatório ${esc(x.titulo || x.rotulo)}</small>
          <div class="prr-txt">${esc(x.texto)}</div>
          <div class="prr-acoes"><input class="form-control" placeholder="Observação (opcional): o que foi feito" data-prr-obs="${esc(x.id)}" maxlength="500">
            <button type="button" class="btn btn-primary btn-sm" data-prr-ok="${esc(x.id)}">Marcar como tratada</button></div>
        </div>`).join("")}</div>
        <div class="prr-rod"><button type="button" class="btn btn-outline" data-prr-dep>Ver depois</button></div></div>`;
      ov.onclick = async (ev) => {
        const b = ev.target.closest("button"); if (!b) return;
        if (b.hasAttribute("data-prr-dep")) { this.adiado = true; ov.remove(); return; }
        const id = b.getAttribute("data-prr-ok"); if (!id) return;
        const campo = ov.querySelector(`[data-prr-obs="${CSS.escape(id)}"]`);
        b.disabled = true;
        try {
          const r = await fetch("/api/parceiro-respostas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "tratar", id, obs: campo ? campo.value : "" }) });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(j.erro || "Falha " + r.status);
          this.itens = this.itens.filter((x) => x.id !== id);
          toast("Resposta marcada como tratada.", "success");
          this.pintar();
        } catch (e) { b.disabled = false; toast("Não consegui marcar: " + e.message, "error"); }
      };
    },
    iniciar() {
      if (this._iniciado) return; this._iniciado = true;
      let n = 0;
      const tentar = () => {
        n++;
        if (!(window.AppState && AppState.currentUser)) { if (n < 30) setTimeout(tentar, 1000); return; }
        this.verificar();
        setInterval(() => this.verificar(), 10 * 60 * 1000);
      };
      setTimeout(tentar, 6000);
    }
  };
  window.ParceiroRespostas = App;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => App.iniciar()); else App.iniciar();
})();
