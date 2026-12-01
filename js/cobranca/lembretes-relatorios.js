/* Lembretes de relatório (01/12/2026): pop-up que lembra o operador responsável de gerar
 *  - o Relatório de início de contratos (padrão: segunda-feira, operador de cobrança) e
 *  - o Sprint diário (padrão: segunda a sexta, operador de cobrança).
 * Clicar em "Gerar agora" gera o relatório e já deixa o texto na área de transferência (Ctrl+V no Teams).
 * Parametrização (Configurações > Pop-ups): quem recebe (operador de cobrança ou back office) e os dias da semana.
 * Depois de gerado, o aviso não volta naquele dia para ninguém, nem com Ctrl+F5 ou em outro computador:
 * a marca fica no banco do Integra (config/lembretes_relatorios_feitos). */
const LembretesRelatorios = {
  CFG: "lembretes_relatorios",
  FEITOS: "lembretes_relatorios_feitos",
  DIAS: ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"],
  PERFIS: { cobranca: "Operador de cobrança", backoffice: "Operador de cobrança back office" },
  ITENS: {
    "lembrete-inicio-contratos": {
      nome: "Relatório de início de contratos",
      padrao: { perfil: "cobranca", dias: [1] },
      texto: "Hoje é dia de gerar o <b>Relatório de início de contratos</b> (0% pago e entrada Webro). Clique em <b>Gerar agora</b>: o PDF é baixado e o resumo fica copiado para colar no Teams (Ctrl+V)."
    },
    "lembrete-sprint-diario": {
      nome: "Sprint diário",
      padrao: { perfil: "cobranca", dias: [1, 2, 3, 4, 5] },
      texto: "Hora do <b>Sprint diário</b> da inadimplência. Clique em <b>Gerar agora</b>: o relatório abre numa nova aba e o texto fica copiado para colar no Teams (Ctrl+V)."
    }
  },
  _cfg: null,

  esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); },

  hoje() {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  },

  async esperarBanco() {
    for (let i = 0; i < 20 && !(window.DadosNucleo && typeof window.DadosNucleo.lerConfig === "function"); i++) await new Promise((r) => setTimeout(r, 1000));
    return !!(window.DadosNucleo && typeof window.DadosNucleo.lerConfig === "function");
  },

  async lerDoc(id) {
    try {
      const snap = await window.DadosNucleo.lerConfig(id, "config", { fresco: true });
      const ok = snap && (typeof snap.exists === "function" ? snap.exists() : snap.exists);
      return ok ? (snap.data() || {}) : {};
    } catch (e) { return {}; }
  },

  async config() {
    if (!this._cfg) this._cfg = await this.lerDoc(this.CFG);
    return this._cfg;
  },

  cfgDe(id) {
    const base = this.ITENS[id].padrao;
    const c = (this._cfg && this._cfg[id]) || {};
    const dias = Array.isArray(c.dias) ? c.dias.map(Number).filter((n) => n >= 0 && n <= 6) : base.dias.slice();
    return { perfil: c.perfil === "backoffice" ? "backoffice" : (c.perfil === "cobranca" ? "cobranca" : base.perfil), dias };
  },

  ehDoPerfil(u, perfil) {
    if (!u || u.status === "INATIVO") return false;
    if (perfil === "backoffice") return typeof window.isCobrancaBackOfficeUser === "function" && window.isCobrancaBackOfficeUser(u);
    return !!(window.HomeDashboard && typeof window.HomeDashboard.isInternoCobrancaUser === "function" && window.HomeDashboard.isInternoCobrancaUser(u));
  },

  /** No login: abre os lembretes do dia para quem é do perfil configurado e ainda não foram gerados hoje. */
  async avisar() {
    const u = (window.AppState && AppState.currentUser) || null;
    if (!u) return;
    if (!(await this.esperarBanco())) return;
    this._cfg = null;
    await this.config();
    const feitos = await this.lerDoc(this.FEITOS);
    const hoje = this.hoje();
    const dia = new Date().getDay();
    for (const id of Object.keys(this.ITENS)) {
      if (typeof window.PopupAtivo === "function" && !window.PopupAtivo(id)) continue;
      const c = this.cfgDe(id);
      if (c.dias.indexOf(dia) < 0) continue;
      if (!this.ehDoPerfil(u, c.perfil)) continue;
      if (feitos[id] && feitos[id].data === hoje) continue;
      try { if (sessionStorage.getItem("crm_lembrete_" + id + "_" + hoje) === "depois") continue; } catch (e) {}
      this.abrir(id, false);
      return; // um de cada vez; o outro abre quando este fechar
    }
  },

  abrir(id, previa) {
    const it = this.ITENS[id];
    if (!it) return;
    const antigo = document.getElementById("lemrel-pop");
    if (antigo) antigo.remove();
    const pop = document.createElement("div");
    pop.id = "lemrel-pop";
    pop.className = "cem-modal";
    pop.dataset.previa = previa ? "1" : "";
    pop.innerHTML = `<div class="cem-card cem-card-aviso" role="dialog" aria-modal="true" aria-labelledby="lemrel-tit">
      <div class="cem-head"><h3 id="lemrel-tit">${this.esc(it.nome)}</h3></div>
      <div class="cem-body"><p style="margin:0;color:#334155;line-height:1.5;">${it.texto}</p></div>
      <div class="cem-foot" style="justify-content:flex-end;gap:8px;">
        <button type="button" class="btn btn-outline" onclick="LembretesRelatorios.depois('${id}')">Lembrar mais tarde</button>
        <button type="button" class="btn btn-primary" id="lemrel-gerar" onclick="LembretesRelatorios.gerar('${id}')">Gerar agora</button>
      </div>
    </div>`;
    document.body.appendChild(pop);
  },

  fechar() {
    const pop = document.getElementById("lemrel-pop");
    const previa = !!(pop && pop.dataset.previa === "1");
    if (pop) pop.remove();
    return previa;
  },

  depois(id) {
    if (this.fechar()) return;
    try { sessionStorage.setItem("crm_lembrete_" + id + "_" + this.hoje(), "depois"); } catch (e) {}
    setTimeout(() => this.avisar(), 300);
  },

  async marcarFeito(id) {
    const u = (window.AppState && AppState.currentUser) || {};
    try {
      await window.DadosNucleo.gravarConfig(this.FEITOS, { [id]: { data: this.hoje(), em: new Date().toISOString(), por: String(u.name || u.email || "") } }, { merge: true }, "config");
    } catch (e) { console.warn("[Lembretes] não gravou o feito", e); }
  },

  /** Gera o relatório no próprio clique (a área de transferência e a nova aba só são liberadas no clique). */
  async gerar(id) {
    // Na prévia (Configurações > Pop-ups) os botões só fecham.
    if (this.fechar()) return;
    if (id === "lembrete-inicio-contratos") {
      if (typeof window.gerarMapaZeropaidPDF !== "function") { alert("O relatório de início de contratos não está disponível nesta tela. Abra a Fila de cobrança."); return; }
      // Só conta como feito quando o relatório termina (a função devolve true).
      const ok = await window.gerarMapaZeropaidPDF();
      if (ok === true) await this.marcarFeito(id);
    } else if (id === "lembrete-sprint-diario") {
      const D = window.DashboardInadimplencia;
      if (!D || typeof D.gerarRelatorioDiarioPdf !== "function") { alert("O Sprint diário não está disponível. Abra o Dashboard de inadimplência."); return; }
      const janela = window.open("", "_blank");
      if (janela) { try { janela.document.write('<p style="font-family:Arial;padding:24px;color:#105436;">Gerando o Sprint diário…</p>'); } catch (e) {} }
      const S = window.RelatorioInicioSemanal;
      if (S && typeof S.reservarCopia === "function") S.reservarCopia();
      let texto = "";
      try { texto = await D.gerarRelatorioDiarioPdf({ janela }); } catch (e) { console.error(e); }
      if (!texto) {
        if (S && typeof S.cancelarCopia === "function") S.cancelarCopia();
        if (janela && !janela.closed) { try { janela.close(); } catch (e) {} }
        return;
      }
      if (S && typeof S.copiarTexto === "function") await S.copiarTexto(texto);
      await this.marcarFeito(id);
    }
    setTimeout(() => this.avisar(), 500);
  },

  // ---------- Parametrização (Configurações > Pop-ups) ----------
  async configurar(id) {
    const it = this.ITENS[id];
    if (!it) return;
    if (await this.esperarBanco()) { this._cfg = null; await this.config(); }
    const c = this.cfgDe(id);
    const antigo = document.getElementById("lemrel-cfg");
    if (antigo) antigo.remove();
    const pop = document.createElement("div");
    pop.id = "lemrel-cfg";
    pop.className = "cem-modal";
    const perfis = Object.keys(this.PERFIS).map((k) => `<label style="display:flex;gap:8px;align-items:center;margin:4px 0;cursor:pointer;"><input type="radio" name="lemrel-perfil" value="${k}" ${c.perfil === k ? "checked" : ""}> ${this.esc(this.PERFIS[k])}</label>`).join("");
    const dias = [1, 2, 3, 4, 5, 6, 0].map((d) => `<label style="display:inline-flex;gap:5px;align-items:center;margin:4px 10px 4px 0;cursor:pointer;"><input type="checkbox" class="lemrel-dia" value="${d}" ${c.dias.indexOf(d) >= 0 ? "checked" : ""}> ${this.DIAS[d]}</label>`).join("");
    pop.innerHTML = `<div class="cem-card" role="dialog" aria-modal="true" aria-labelledby="lemrel-cfg-tit" style="max-width:520px;">
      <div class="cem-head"><h3 id="lemrel-cfg-tit">Lembrete · ${this.esc(it.nome)}</h3></div>
      <div class="cem-body">
        <div style="font-size:0.72rem;font-weight:800;color:#475569;text-transform:uppercase;margin-bottom:4px;">Quem recebe</div>
        ${perfis}
        <div style="font-size:0.72rem;font-weight:800;color:#475569;text-transform:uppercase;margin:14px 0 4px;">Dias da semana</div>
        <div>${dias}</div>
        <p style="margin:12px 0 0;color:#64748b;font-size:0.8rem;line-height:1.45;">O aviso abre uma vez no dia, no login. Depois que o relatório é gerado, não volta naquele dia (nem com Ctrl+F5 ou em outro computador).</p>
      </div>
      <div class="cem-foot" style="justify-content:flex-end;gap:8px;">
        <button type="button" class="btn btn-fechar" onclick="document.getElementById('lemrel-cfg').remove()">Fechar</button>
        <button type="button" class="btn btn-primary" id="lemrel-cfg-salvar" onclick="LembretesRelatorios.salvarConfig('${id}')">Salvar</button>
      </div>
    </div>`;
    document.body.appendChild(pop);
  },

  async salvarConfig(id) {
    const perfilEl = document.querySelector('input[name="lemrel-perfil"]:checked');
    const dias = Array.from(document.querySelectorAll(".lemrel-dia:checked")).map((el) => Number(el.value));
    if (!dias.length) { alert("Marque ao menos um dia da semana."); return; }
    const btn = document.getElementById("lemrel-cfg-salvar");
    if (btn) { btn.disabled = true; btn.textContent = "Salvando…"; }
    try {
      await window.DadosNucleo.gravarConfig(this.CFG, { [id]: { perfil: perfilEl ? perfilEl.value : "cobranca", dias } }, { merge: true }, "config");
      this._cfg = null;
      const pop = document.getElementById("lemrel-cfg");
      if (pop) pop.remove();
      if (window.showToast) window.showToast("Lembrete salvo.", "success");
      if (window.AlertasPopupApp && document.getElementById("alertas-popup-root")) window.AlertasPopupApp.abrir();
    } catch (e) {
      alert("Não consegui gravar: " + ((e && e.message) || e));
      if (btn) { btn.disabled = false; btn.textContent = "Salvar"; }
    }
  },

  /** Texto da coluna "Quem recebe"/"Quando abre" com a parametrização atual. */
  resumo(id) {
    const c = this.cfgDe(id);
    const dias = [1, 2, 3, 4, 5, 6, 0].filter((d) => c.dias.indexOf(d) >= 0).map((d) => this.DIAS[d]).join(", ");
    return { quem: this.PERFIS[c.perfil], dias: dias || "nenhum dia" };
  }
};

window.LembretesRelatorios = LembretesRelatorios;
window.PopupPrevias = window.PopupPrevias || {};
window.PopupPrevias["lembrete-inicio-contratos"] = function () { LembretesRelatorios.abrir("lembrete-inicio-contratos", true); };
window.PopupPrevias["lembrete-sprint-diario"] = function () { LembretesRelatorios.abrir("lembrete-sprint-diario", true); };
