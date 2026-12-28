/* 13/12/2026 (pedido): aviso diário do satélite ao ADMINISTRADOR PRINCIPAL.
   A rotina /api/financiamento-potencial-rotina confere todo dia se a Esri tem foto nova, reanalisa os lotes e grava
   o resumo em settings/financiamento_potencial_aviso. Este pop-up mostra o resumo na entrada, uma vez por dia. */
const AlertaSatelite = {
  CHAVE: "crm_alerta_satelite_",

  esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },
  dataBr(d) { return d ? String(d).slice(0, 10).split("-").reverse().join("/") : ""; },

  async ler() {
    if (!window.DadosNucleo || typeof window.DadosNucleo.lerConfiguracao !== "function") return null;
    let v = await window.DadosNucleo.lerConfiguracao("settings/financiamento_potencial_aviso");
    if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
    return v && typeof v === "object" && v.dia ? v : null;
  },

  async verificar() {
    if (typeof window.crmAdminPrincipal !== "function" || !window.crmAdminPrincipal()) return;
    if (typeof window.PopupAtivo === "function" && !window.PopupAtivo("satelite-validar")) return;
    if (document.getElementById("sat-alerta")) return;
    const a = await this.ler();
    if (!a || !(Number(a.aValidar) > 0)) return; // 14/12/2026: sem lote para validar, sem pop-up
    let visto = "";
    try { visto = localStorage.getItem(this.CHAVE + a.dia) || ""; } catch (e) {}
    if (visto === "1") return;
    this.abrir(a, false);
  },

  abrir(a, previa) {
    const num = (n, rot, cor) => `<div class="sat-n"><b style="color:${cor}">${Number(n) || 0}</b><span>${rot}</span></div>`;
    const itens = (a.mudaram || []).map((m) => `<div class="sat-item"><strong>${this.esc(m.empreendimento)} · ${this.esc(m.lote)}</strong><span>Era <b>${this.esc(m.de)}</b>; a foto de ${this.esc(String(m.fotoEm || "").split("-").reverse().join("/"))} mostra <b>${this.esc(m.para)}</b></span></div>`).join("");
    const pop = document.createElement("div");
    pop.id = "sat-alerta";
    pop.setAttribute("role", "dialog");
    pop.style.cssText = "position:fixed;inset:0;z-index:2147482970;display:flex;align-items:center;justify-content:center;background:rgba(12,41,29,0.55);padding:16px;";
    pop.innerHTML = `<style>
        #sat-alerta .sat-ns{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:12px 18px 0}
        #sat-alerta .sat-n{border:1px solid #e2e8f0;border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:2px}
        #sat-alerta .sat-n b{font-size:1.4rem;line-height:1.1}
        #sat-alerta .sat-n span{color:#64748b;font-size:.78rem}
        #sat-alerta .sat-item{display:flex;flex-direction:column;gap:2px;padding:8px 12px;border:1px solid #bae6fd;border-left:4px solid #0284c7;background:#f0f9ff;border-radius:10px;font-size:.82rem;color:#334155}
        #sat-alerta .sat-item strong{color:#0c4a6e}
      </style>
      <div style="background:#fff;border-radius:12px;width:100%;max-width:600px;max-height:88vh;display:flex;flex-direction:column;box-shadow:0 18px 40px rgba(0,0,0,0.22);">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 18px 0;">
          <h2 style="margin:0;font-size:1.05rem;color:#105436;">🛰️ Satélite: conferência do dia</h2>
          <button type="button" class="btn btn-fechar" id="sat-fechar">Fechar</button>
        </div>
        <p style="margin:6px 18px 0;color:#64748b;font-size:0.82rem;">Esri: versão de ${this.esc(this.dataBr(a.waybackData)) || "—"} · conferido em ${this.esc(new Date(a.em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }))}.
          ${a.fotosNovas ? `Foto nova em <b>${a.fotosNovas}</b> lote(s)${a.reanalisados ? `, ${a.reanalisados} reanalisado(s)` : ""}${a.naFila ? `, ${a.naFila} na fila para os próximos dias` : ""}.` : "Nenhuma foto nova da Esri hoje."}</p>
        <div class="sat-ns">
          ${num(a.aValidar, "lotes esperam validação humana", "#b45309")}
          ${num(a.aValidarPotencial, "deles no potencial (sem construção e terraplanagem)", "#15803d")}
          ${num(a.nMudaram, "mudaram de classificação com a foto nova", "#0369a1")}
        </div>
        ${itens ? `<p style="margin:12px 18px 0;font-weight:700;color:#334155;font-size:.86rem;">O que mudou</p><div style="padding:6px 18px 0;overflow:auto;display:flex;flex-direction:column;gap:6px;">${itens}</div>` : ""}
        <div style="display:flex;justify-content:flex-end;padding:14px 18px 16px;">
          <button type="button" class="btn btn-primary" id="sat-abrir">Validar agora</button>
        </div>
      </div>`;
    document.body.appendChild(pop);
    const marcar = () => { if (previa) return; try { localStorage.setItem(this.CHAVE + a.dia, "1"); } catch (e) {} };
    pop.querySelector("#sat-fechar").addEventListener("click", () => { marcar(); pop.remove(); });
    pop.querySelector("#sat-abrir").addEventListener("click", () => {
      marcar();
      pop.remove();
      if (previa) return;
      if (typeof window.switchTab === "function") window.switchTab("financiamento-potencial", "Financiamentos em potencial");
      setTimeout(() => { if (window.FinanciamentoPotencialApp) window.FinanciamentoPotencialApp.abrirAValidar(); }, 300);
    });
  },

  previa() {
    this.abrir({ dia: "", em: new Date().toISOString(), waybackData: "2026-11-18", fotosNovas: 42, reanalisados: 42, naFila: 0, aValidar: 451, aValidarPotencial: 451, nMudaram: 1,
      mudaram: [{ empreendimento: "BOTUCATU - PARQUE CIDADE", lote: "J-294", de: "Sem construção", para: "Com construção", fotoEm: "2026-10" }] }, true);
  }
};

window.AlertaSatelite = AlertaSatelite;
window.PopupPrevias = window.PopupPrevias || {};
window.PopupPrevias["satelite-validar"] = function () { AlertaSatelite.previa(); };

/* O perfil do usuário chega depois do login: tenta algumas vezes nos primeiros minutos. */
document.addEventListener("DOMContentLoaded", function () {
  let n = 0;
  const tentar = function () {
    n += 1;
    AlertaSatelite.verificar().catch((e) => console.warn("[Satélite]", e));
    if (n < 6) setTimeout(tentar, 30000);
  };
  setTimeout(tentar, 25000);
});
