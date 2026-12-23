/* Alerta ao administrador: cidade com carteira em atraso sem parametrização de cobrança ou sem operador.
   01/12/2026: Itu (15300) já tinha 35 títulos em atraso e não aparecia na Atribuição por Cidades. */
const AlertaCidadeSemOperador = {
  CHAVE: "crm_alerta_cidade_sem_op_",

  esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },

  hoje() {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  },

  ccDoTitulo(bill) {
    let cc = bill.costCenterId;
    if (bill.costCentersId && bill.costCentersId.length > 0) cc = Array.isArray(bill.costCentersId) ? bill.costCentersId[0] : bill.costCentersId;
    if (!cc && bill.unitId) cc = String(bill.unitId).split("-")[1];
    return cc ? String(cc) : "";
  },

  /** Cidades com título em atraso e sem regra (sem parametrização) ou com regra sem operador. */
  levantar() {
    const bills = (window.AppState && Array.isArray(AppState.defaultersBills)) ? AppState.defaultersBills : [];
    if (!bills.length || typeof window.resolveCityRuleId !== "function") return [];
    const cidades = {};
    bills.forEach((bill) => {
      const cc = this.ccDoTitulo(bill);
      if (!cc) return;
      const ccObj = (AppState.cachedCostCenters || []).find((c) => String(c.id) === cc);
      const r = window.resolveCityRuleId(cc, ccObj && ccObj.name);
      if (!r || !r.city) return;
      const rule = typeof window.lookupCityRule === "function" ? window.lookupCityRule(r.ruleId) : null;
      const ops = rule && typeof window.mergeCityOperatorValues === "function" ? window.mergeCityOperatorValues(rule.operator) : [];
      if (rule && ops.length) return;
      const k = r.ruleId || r.city;
      if (!cidades[k]) cidades[k] = { cidade: (rule && rule.desc) || r.city, semRegra: !rule, titulos: new Set(), valor: 0, ccs: {} };
      const c = cidades[k];
      c.titulos.add(String(bill.saleId || bill.receivableBillId || bill.billId || Math.random()));
      c.valor += Number(bill.totalValue || (bill.value || 0) + (bill.interest || 0) + (bill.fine || 0)) || 0;
      c.ccs[cc] = (ccObj && ccObj.name) || (typeof window.knownCostCenterName === "function" ? window.knownCostCenterName(cc) : "") || "";
    });
    return Object.values(cidades).filter((c) => c.valor > 0).sort((a, b) => b.valor - a.valor);
  },

  async verificar() {
    // 13/12/2026: só o ADMINISTRADOR PRINCIPAL recebe este pop-up.
    if (typeof window.crmAdminPrincipal !== "function" || !window.crmAdminPrincipal()) return;
    if (typeof window.PopupAtivo === "function" && !window.PopupAtivo("cidade-sem-operador")) return;
    if (document.getElementById("cso-alerta")) return;
    const lista = this.levantar();
    if (!lista.length) return;
    // Fechar dispensa no dia; se aparecer outra cidade, abre de novo.
    const assinatura = lista.map((c) => c.cidade).sort().join("|");
    let visto = "";
    try { visto = localStorage.getItem(this.CHAVE + this.hoje()) || ""; } catch (e) {}
    if (visto === assinatura) return;
    this.abrir(lista, false, assinatura);
  },

  abrir(lista, previa, assinatura) {
    const brl = (v) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    const itens = lista.map((c) => {
      const ccs = Object.keys(c.ccs).map((id) => id + (c.ccs[id] ? " - " + c.ccs[id] : "")).join(", ");
      const falta = c.semRegra ? "Cidade sem parametrização de cobrança e sem operador" : "Cidade sem operador responsável";
      return `<div class="cso-item">
        <strong>${this.esc(c.cidade)}</strong>
        <span class="cso-falta">${this.esc(falta)}</span>
        <span>${c.titulos.size} título(s) em atraso · ${this.esc(brl(c.valor))}</span>
        <span class="cso-cc">${this.esc(ccs)}</span>
      </div>`;
    }).join("");
    const pop = document.createElement("div");
    pop.id = "cso-alerta";
    pop.setAttribute("role", "dialog");
    pop.style.cssText = "position:fixed;inset:0;z-index:2147482980;display:flex;align-items:center;justify-content:center;background:rgba(12,41,29,0.55);padding:16px;";
    pop.innerHTML = `<style>
        #cso-alerta .cso-item{display:flex;flex-direction:column;gap:3px;padding:10px 12px;border:1px solid #fecaca;border-left:4px solid #dc2626;background:#fef2f2;border-radius:10px;font-size:0.84rem;color:#334155;}
        #cso-alerta .cso-item strong{color:#1e293b;font-size:0.95rem;}
        #cso-alerta .cso-falta{color:#b91c1c;font-weight:700;}
        #cso-alerta .cso-cc{color:#64748b;font-size:0.78rem;}
      </style>
      <div style="background:#fff;border-radius:12px;width:100%;max-width:600px;max-height:88vh;display:flex;flex-direction:column;box-shadow:0 18px 40px rgba(0,0,0,0.22);">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 18px 0;">
          <h2 style="margin:0;font-size:1.05rem;color:#105436;">Cidade com carteira em atraso sem operador</h2>
          <button type="button" class="btn btn-fechar" id="cso-fechar">Fechar</button>
        </div>
        <p style="margin:6px 18px 0;color:#64748b;font-size:0.82rem;">Estes títulos em atraso não estão na fila de nenhum operador. Atribua o operador em Configurações &gt; Atribuição de Operadores.</p>
        <div style="padding:12px 18px 0;overflow:auto;display:flex;flex-direction:column;gap:8px;">${itens}</div>
        <div style="display:flex;justify-content:flex-end;padding:12px 18px 16px;">
          <button type="button" class="btn btn-primary" id="cso-abrir">Abrir Atribuição de Operadores</button>
        </div>
      </div>`;
    document.body.appendChild(pop);
    const marcar = () => {
      if (previa) return;
      try { localStorage.setItem(this.CHAVE + this.hoje(), assinatura || ""); } catch (e) {}
    };
    pop.querySelector("#cso-fechar").addEventListener("click", () => { marcar(); pop.remove(); });
    pop.querySelector("#cso-abrir").addEventListener("click", () => {
      marcar();
      pop.remove();
      if (previa) return;
      if (typeof window.switchTab === "function") window.switchTab("configuracoes", "Configurações");
      setTimeout(() => { if (typeof window.switchRegrasTab === "function") window.switchRegrasTab("regra-atribuicao"); }, 400);
    });
  },

  previa() {
    let lista = this.levantar();
    if (!lista.length) {
      lista = [{ cidade: "ITU", semRegra: false, titulos: new Set(["1", "2", "3"]), valor: 906382.84, ccs: { "15300": "ITU - RESERVA ALTAVISTA I" } }];
    }
    this.abrir(lista, true, "");
  }
};

window.AlertaCidadeSemOperador = AlertaCidadeSemOperador;
window.PopupPrevias = window.PopupPrevias || {};
window.PopupPrevias["cidade-sem-operador"] = function () { AlertaCidadeSemOperador.previa(); };

/* A base de inadimplentes carrega depois do login: confere a cada 30 s nos primeiros minutos e depois a cada 30 min. */
document.addEventListener("DOMContentLoaded", function () {
  let n = 0;
  const tentar = function () {
    n += 1;
    try { AlertaCidadeSemOperador.verificar(); } catch (e) { console.warn("[Cidade sem operador]", e); }
    setTimeout(tentar, n < 12 ? 30000 : 30 * 60 * 1000);
  };
  setTimeout(tentar, 20000);
});
