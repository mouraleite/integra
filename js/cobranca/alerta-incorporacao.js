/* Aviso ao operador da cidade: títulos de incorporação na carteira dele não devem ser cobrados (01/12/2026).
   Eles continuam na Fila de Cobrança com a etiqueta "Incorporação · não cobrar", ficam fora da agenda do dia
   e a baixa do pagamento acontece normalmente. Abre uma vez por dia (de novo se entrar título novo). */
const AlertaIncorporacao = {
  CHAVE: "crm_alerta_incorporacao_",

  esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },

  hoje() {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  },

  usuario() {
    return (typeof window.crmUsuarioAcesso === "function" && window.crmUsuarioAcesso()) || (window.AppState && AppState.currentUser) || null;
  },

  titulosDoOperador() {
    const u = this.usuario();
    const lista = Array.isArray(window.rawClientList) ? window.rawClientList : [];
    if (!u || !lista.length || typeof window.tituloIncorporacao !== "function") return [];
    const meu = (op) => {
      const ops = Array.isArray(op) ? op : String(op || "").split(",");
      return ops.some((o) => typeof window.crmOperadorDaReguaEhUsuario === "function" && window.crmOperadorDaReguaEhUsuario(String(o).trim(), u));
    };
    const vistos = new Set();
    return lista.filter((c) => {
      if (!c || !window.tituloIncorporacao(c) || !meu(c.assignedOperator)) return false;
      const k = c.customerId + "-" + String(c.saleId || "").replace(/^B-/i, "").split("-")[0];
      if (vistos.has(k)) return false;
      vistos.add(k);
      return true;
    });
  },

  verificar() {
    if (typeof window.PopupAtivo === "function" && !window.PopupAtivo("incorporacao")) return;
    if (document.getElementById("incorp-alerta")) return;
    const lista = this.titulosDoOperador();
    if (!lista.length) return;
    const assinatura = lista.map((c) => c.customerId + "-" + c.saleId).sort().join("|");
    const u = this.usuario() || {};
    const chave = this.CHAVE + String(u.email || u.name || "op").toLowerCase() + "_" + this.hoje();
    let visto = "";
    try { visto = localStorage.getItem(chave) || ""; } catch (e) {}
    if (visto === assinatura) return;
    this.abrir(lista, false, chave, assinatura);
  },

  abrir(lista, previa, chave, assinatura) {
    const brl = (v) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    const cc = (c) => {
      const id = String(c.costCenterId || "");
      const nome = typeof window.getCostCenterName === "function" ? window.getCostCenterName(id) : "";
      return nome ? nome : id;
    };
    const itens = lista.slice(0, 40).map((c) => `<div class="incorp-item">
        <strong>${this.esc(String(c.customerName || "").toUpperCase())}</strong>
        <span>Título ${this.esc(String(c.saleId || "").replace(/^B-/i, "").split("-")[0])} · ${this.esc(c.unitName || "")} · ${this.esc(cc(c))}</span>
        <span>${Number(c.maxDaysDelay) || 0} dia(s) de atraso · ${this.esc(brl((Number(c.overdueValue) || 0) + (Number(c.overdueCharges) || 0)))}</span>
      </div>`).join("");
    const pop = document.createElement("div");
    pop.id = "incorp-alerta";
    pop.setAttribute("role", "dialog");
    pop.style.cssText = "position:fixed;inset:0;z-index:2147482985;display:flex;align-items:center;justify-content:center;background:rgba(12,41,29,0.55);padding:16px;";
    pop.innerHTML = `<style>
        #incorp-alerta .incorp-item{display:flex;flex-direction:column;gap:2px;padding:9px 12px;border:1px solid #fcd34d;border-left:4px solid #d97706;background:#fffbeb;border-radius:10px;font-size:0.82rem;color:#334155;}
        #incorp-alerta .incorp-item strong{color:#1e293b;font-size:0.88rem;}
      </style>
      <div style="background:#fff;border-radius:12px;width:100%;max-width:620px;max-height:88vh;display:flex;flex-direction:column;box-shadow:0 18px 40px rgba(0,0,0,0.22);">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 18px 0;">
          <h2 style="margin:0;font-size:1.05rem;color:#105436;">Títulos de incorporação: não cobrar (${lista.length})</h2>
          <button type="button" class="btn btn-fechar" id="incorp-fechar">Fechar</button>
        </div>
        <p style="margin:8px 18px 0;color:#475569;font-size:0.84rem;line-height:1.45;">Estes títulos da sua carteira são de <b>incorporação</b>. <b>Não faça cobrança</b>: eles ficam na Fila de Cobrança com a etiqueta "Incorporação · não cobrar" e não entram na agenda do dia. Quando o cliente pagar, a <b>baixa acontece normalmente</b>.</p>
        <div style="padding:12px 18px 18px;overflow:auto;display:flex;flex-direction:column;gap:8px;">${itens}${lista.length > 40 ? `<p style="margin:0;color:#64748b;font-size:0.8rem;">+ ${lista.length - 40} título(s).</p>` : ""}</div>
      </div>`;
    document.body.appendChild(pop);
    pop.querySelector("#incorp-fechar").addEventListener("click", () => {
      if (!previa && chave) { try { localStorage.setItem(chave, assinatura || ""); } catch (e) {} }
      pop.remove();
    });
  },

  previa() {
    let lista = Array.isArray(window.rawClientList) && typeof window.tituloIncorporacao === "function"
      ? window.rawClientList.filter((c) => c && window.tituloIncorporacao(c)).slice(0, 10) : [];
    if (!lista.length) {
      lista = [{ customerName: "CLIENTE EXEMPLO", saleId: "18500", unitName: "QD 02 LT 10", costCenterId: "14800", maxDaysDelay: 12, overdueValue: 1850 }];
    }
    this.abrir(lista, true, "", "");
  }
};

window.AlertaIncorporacao = AlertaIncorporacao;
window.PopupPrevias = window.PopupPrevias || {};
window.PopupPrevias["incorporacao"] = function () { AlertaIncorporacao.previa(); };

/* A Fila de Cobrança carrega depois do login: confere a cada 30 s nos primeiros minutos e depois a cada 30 min. */
document.addEventListener("DOMContentLoaded", function () {
  let n = 0;
  const tentar = function () {
    n += 1;
    try { AlertaIncorporacao.verificar(); } catch (e) { console.warn("[Incorporação]", e); }
    setTimeout(tentar, n < 12 ? 30000 : 30 * 60 * 1000);
  };
  setTimeout(tentar, 25000);
});
