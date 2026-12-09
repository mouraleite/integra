/**
 * Aviso do acerto mensal do Mútuo (Caixa e Banco > Mútuo).
 *  - Abre no login a partir de 3 dias úteis antes do dia do acerto (dia 29, ou o dia útil anterior se não for
 *    dia útil — mesma regra da tela Mútuo) até o fim do mês.
 *  - Some quando as Notas de Débito do mês foram geradas no Integra nas duas operações (Acerto de despesa e
 *    Mútuo entre empresas), ou quando alguém marca "Este mês não precisa".
 *  - "Lembrar mais tarde" esconde até a próxima entrada no Integra.
 * Recebe quem pode editar o Mútuo (sub_fin_cb_mutuo_editar). Administrador não recebe.
 * Fica fora do mutuo.js porque aquele arquivo só carrega quando alguém abre a tela.
 */
const MutuoAviso = {
  ID: "mutuo-acerto",
  PERM: "sub_fin_cb_mutuo_editar",
  DIAS_ANTES: 3,
  CHAVE_DISPENSA: "mutuo/aviso_dispensado",
  OPERACOES: [
    { id: "ACERTO", rotulo: "Acerto de despesa entre empresas" },
    { id: "MUTUO", rotulo: "Mútuo entre empresas" }
  ],
  _timer: null,
  _adiado: false,

  iso(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  },
  hoje() { return this.iso(new Date()); },
  dataBr(iso) { const [a, m, d] = String(iso).split("-"); return d + "/" + m + "/" + a; },
  esc(v) {
    return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },

  ehDiaUtil(iso) {
    if (typeof window.isBusinessDayIso === "function") return window.isBusinessDayIso(iso);
    const dia = new Date(iso + "T12:00:00").getDay();
    if (dia === 0 || dia === 6) return false;
    if (window.EscalaHomeOffice && typeof EscalaHomeOffice.ehFeriado === "function") return !EscalaHomeOffice.ehFeriado(iso);
    return true;
  },

  // Igual a MutuoApp.diaDoAcerto: dia 29 (ou o último do mês); se não for dia útil, recua até o anterior.
  diaDoAcerto(ano, mes) {
    const ultimo = new Date(ano, mes, 0).getDate();
    const d = new Date(ano, mes - 1, Math.min(29, ultimo), 12);
    for (let i = 0; i < 15 && !this.ehDiaUtil(this.iso(d)); i++) d.setDate(d.getDate() - 1);
    return this.iso(d);
  },

  // Primeiro dia do aviso: N dias úteis antes do dia do acerto.
  inicioAviso(diaAcerto) {
    const d = new Date(diaAcerto + "T12:00:00");
    let n = 0;
    for (let i = 0; i < 20 && n < this.DIAS_ANTES; i++) {
      d.setDate(d.getDate() - 1);
      if (this.ehDiaUtil(this.iso(d))) n++;
    }
    return this.iso(d);
  },

  podeReceber() {
    if (typeof window.isCrmSuperAdmin === "function" && window.isCrmSuperAdmin()) return false;
    const u = (typeof window.crmUsuarioAcesso === "function" && window.crmUsuarioAcesso()) || (window.AppState && AppState.currentUser);
    if (!u) return false;
    const perfil = typeof window.crmPerfilCadastrado === "function" ? window.crmPerfilCadastrado(u) : (u.profile_name || "");
    if (!perfil || typeof window.readCrmProfilePerms !== "function") return false;
    const perms = window.readCrmProfilePerms(perfil) || {};
    return typeof window.permCoversMenuKey === "function" ? window.permCoversMenuKey(perms, this.PERM) : perms[this.PERM] === true;
  },

  // Operações do mês ainda sem Nota de Débito gerada no Integra.
  async pendentes(aaaamm) {
    const fb = window.DadosFinanceiro;
    if (!fb || typeof fb.lerExecucaoMutuo !== "function") return null;
    const out = [];
    for (const op of this.OPERACOES) {
      let ex = null;
      try { ex = await fb.lerExecucaoMutuo(op.id + "_" + aaaamm); } catch (e) { return null; }
      // ND de teste desfeita (título excluído no Sienge) não conta como feita.
      const centros = ex && ex.centros ? Object.keys(ex.centros).filter((k) => !/^Teste desfeito/i.test(String((ex.centros[k] || {}).erroTitulo || ""))) : [];
      if (!centros.length) out.push(op);
    }
    return out;
  },

  async dispensado(aaaamm) {
    try {
      if (!window.DadosNucleo || typeof DadosNucleo.lerConfiguracao !== "function") return false;
      let v = await DadosNucleo.lerConfiguracao(this.CHAVE_DISPENSA);
      if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
      return !!(v && v[aaaamm]);
    } catch (e) {
      return false;
    }
  },

  async dispensar(aaaamm) {
    if (!window.DadosNucleo || typeof DadosNucleo.trocarConfiguracao !== "function") return;
    const u = (window.AppState && AppState.currentUser) || {};
    await DadosNucleo.trocarConfiguracao(this.CHAVE_DISPENSA, (atual) => {
      let v = atual;
      if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
      const o = v && typeof v === "object" ? v : {};
      o[aaaamm] = { por: u.email || u.name || "", em: new Date().toISOString() };
      return o;
    });
  },

  abrir(info, previa) {
    if (!previa && typeof window.PopupAtivo === "function" && !window.PopupAtivo(this.ID)) return;
    if (document.getElementById("mutuo-aviso")) return;
    const atrasado = info.hoje > info.dia;
    const quando = info.hoje === info.dia ? "<strong>Hoje</strong> é o dia do acerto do Mútuo"
      : atrasado ? "O acerto do Mútuo era em <strong>" + this.dataBr(info.dia) + "</strong> e ainda não foi feito"
        : "O acerto do Mútuo é em <strong>" + this.dataBr(info.dia) + "</strong>";
    const lista = info.pendentes.map((p) => `<li>${this.esc(p.rotulo)}</li>`).join("");
    const overlay = document.createElement("div");
    overlay.id = "mutuo-aviso";
    overlay.setAttribute("role", "alertdialog");
    overlay.setAttribute("aria-labelledby", "mutuo-aviso-titulo");
    overlay.style.cssText = "position:fixed;inset:0;z-index:2147483003;display:flex;align-items:center;justify-content:center;background:rgba(12,41,29,0.55);padding:16px;";
    overlay.innerHTML = `<div style="background:#fff;border-radius:12px;width:100%;max-width:500px;box-shadow:0 18px 40px rgba(0,0,0,0.22);border:1px solid rgba(16,84,54,0.12);padding:22px 22px 18px;font-family:inherit;">
      <div id="mutuo-aviso-titulo" style="font-size:0.95rem;font-weight:800;color:${atrasado ? "#b91c1c" : "#105436"};margin-bottom:10px;">Acerto do Mútuo de ${this.esc(info.mesLabel)}</div>
      <p style="margin:0 0 10px;font-size:0.92rem;color:#1e293b;line-height:1.45;">${quando}.</p>
      <p style="margin:0 0 6px;font-size:0.86rem;color:#475569;line-height:1.45;">Ainda sem Nota de Débito gerada neste mês:</p>
      <ul style="margin:0 0 12px 18px;padding:0;font-size:0.88rem;color:#1e293b;line-height:1.5;">${lista}</ul>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:8px;flex-wrap:wrap;">
        <button type="button" id="mutuo-aviso-dispensa" title="Use quando não houver acerto a fazer neste mês: o aviso não aparece mais até o mês que vem" style="padding:8px 10px;border-radius:8px;border:0;background:transparent;color:#64748b;font-weight:600;cursor:pointer;text-decoration:underline;">Este mês não precisa</button>
        <span style="display:flex;gap:8px;">
          <button type="button" id="mutuo-aviso-depois" style="padding:8px 14px;border-radius:8px;border:1px solid #cbd5e1;background:#fff;color:#334155;font-weight:700;cursor:pointer;">Lembrar mais tarde</button>
          <button type="button" id="mutuo-aviso-abrir" style="padding:8px 16px;border-radius:8px;border:0;background:#105436;color:#fff;font-weight:800;cursor:pointer;">Abrir Mútuo</button>
        </span>
      </div>
    </div>`;
    document.body.appendChild(overlay);
    overlay.querySelector("#mutuo-aviso-depois").addEventListener("click", () => {
      if (!previa) this._adiado = true;
      overlay.remove();
    });
    overlay.querySelector("#mutuo-aviso-abrir").addEventListener("click", () => {
      if (!previa) this._adiado = true;
      overlay.remove();
      if (typeof window.switchTab === "function") window.switchTab("mutuo", "Mútuo");
    });
    overlay.querySelector("#mutuo-aviso-dispensa").addEventListener("click", async () => {
      const msg = "O aviso do acerto do Mútuo não vai mais aparecer para ninguém até o mês que vem. Confirma?";
      const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm(msg) : confirm(msg);
      if (!ok) return;
      overlay.remove();
      if (previa) return;
      this._adiado = true;
      try { await this.dispensar(info.aaaamm); } catch (e) { /* volta a aparecer na próxima entrada */ }
    });
  },

  async verificar() {
    if (this._timer) { clearTimeout(this._timer); this._timer = null; }
    try {
      if (this.podeReceber() && !this._adiado) {
        const agora = new Date();
        const ano = agora.getFullYear();
        const mes = agora.getMonth() + 1;
        const hoje = this.hoje();
        const dia = this.diaDoAcerto(ano, mes);
        if (hoje >= this.inicioAviso(dia)) {
          const aaaamm = String(ano) + String(mes).padStart(2, "0");
          const pend = await this.pendentes(aaaamm);
          if (pend && pend.length && !(await this.dispensado(aaaamm))) {
            this.abrir({ hoje, dia, aaaamm, pendentes: pend, mesLabel: String(mes).padStart(2, "0") + "/" + ano });
          }
        }
      }
    } catch (e) { /* aviso não impede o uso do Integra */ }
    // Confere de novo amanhã às 8h, para quem deixa o Integra aberto.
    const prox = new Date();
    prox.setDate(prox.getDate() + 1);
    prox.setHours(8, 0, 0, 0);
    this._timer = setTimeout(() => { this._adiado = false; this.verificar(); }, Math.max(1000, prox.getTime() - Date.now()));
  }
};

window.MutuoAviso = MutuoAviso;
window.PopupPrevias = window.PopupPrevias || {};
window.PopupPrevias["mutuo-acerto"] = function () {
  const hoje = MutuoAviso.hoje();
  const [a, m] = hoje.split("-").map(Number);
  MutuoAviso.abrir({ hoje, dia: MutuoAviso.diaDoAcerto(a, m), aaaamm: "", pendentes: MutuoAviso.OPERACOES, mesLabel: String(m).padStart(2, "0") + "/" + a }, true);
};

document.addEventListener("DOMContentLoaded", function () {
  let tentativas = 0;
  const tentar = function () {
    tentativas += 1;
    const u = window.AppState && window.AppState.currentUser;
    if (!u) {
      if (tentativas < 40) setTimeout(tentar, 1500);
      return;
    }
    MutuoAviso.verificar();
  };
  setTimeout(tentar, 3600);
});
