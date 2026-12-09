/* 08/12/2026: TVO entregue.
   - Engenharia › Custo da obra: botão em destaque "TVO ENTREGUE" na obra (com a data da entrega).
   - Ao chegar a Previsão TVO Cliente (Acompanhamento de obra) sem a entrega marcada, abre um aviso perguntando
     se a obra foi concluída. "Ainda não" lembra de novo no dia seguinte.
   A marcação fica na própria linha do Acompanhamento de obra (tvoEntregue, tvoEntreguePor, tvoEntregueEm; colunas
   extras vão para engenharia_acompanhamento.extra). O Compromissário › Prefeitura passa a notificar a obra a partir dela. */
(function () {
  const KEY_LOCAL = "crm_engenharia_acompanhamento_obra";
  const KEY_ADIAR = "crm_tvo_entregue_adiado";

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const hoje = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const dataBr = (iso) => { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : "—"; };
  const isoOk = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || "").slice(0, 10));

  const App = {
    linhas: null,
    em: 0,
    _lendo: null,

    podeMarcar() {
      if (typeof window.hasCrmPerm !== "function") return false;
      return !!(window.hasCrmPerm("sub_eng_geral_acompanhamento_editar") || window.hasCrmPerm("sub_eng_geral_rao"));
    },

    usuario() {
      const u = (window.AppState && AppState.currentUser) || {};
      return u.name || u.nome || u.displayName || u.email || "";
    },

    async carregar(forcar) {
      const DE = window.DadosEngenharia;
      if (!DE || typeof DE.lerAcompanhamento !== "function") return this.linhas || [];
      if (!forcar && this.linhas && Date.now() - this.em < 5 * 60 * 1000) return this.linhas;
      if (this._lendo) return this._lendo;
      this._lendo = DE.lerAcompanhamento().then((doc) => {
        this.linhas = (doc && Array.isArray(doc.linhas)) ? doc.linhas : [];
        this.em = Date.now();
        return this.linhas;
      }).catch((e) => {
        console.warn("[TVO entregue] leitura do acompanhamento", e);
        return this.linhas || [];
      }).finally(() => { this._lendo = null; });
      return this._lendo;
    },

    linha(cc) {
      const id = String(cc || "").trim();
      return (this.linhas || []).find((l) => String((l && l.id) || "").trim() === id) || null;
    },

    /** Grava (ou desfaz, com data vazia) o TVO entregue na linha da obra. */
    async marcar(cc, dataIso) {
      const DE = window.DadosEngenharia;
      if (!DE || typeof DE.salvarAcompanhamento !== "function") throw new Error("O banco de dados ainda não está pronto. Tente de novo.");
      const doc = await DE.lerAcompanhamento();
      const linhas = (doc && Array.isArray(doc.linhas)) ? doc.linhas.map((l) => Object.assign({}, l)) : [];
      const l = linhas.find((x) => String(x.id) === String(cc));
      if (!l) throw new Error("Esta obra não está no Acompanhamento de obra (Engenharia). Cadastre a obra lá primeiro.");
      if (dataIso) {
        l.tvoEntregue = dataIso;
        l.tvoEntreguePor = this.usuario();
        l.tvoEntregueEm = new Date().toISOString();
      } else {
        l.tvoEntregue = "";
        l.tvoEntreguePor = "";
        l.tvoEntregueEm = "";
      }
      const at = await DE.salvarAcompanhamento(linhas);
      this.linhas = linhas;
      this.em = Date.now();
      this.sincronizarTelas(linhas, at);
      return l;
    },

    /* As outras telas guardam cópias: a do Acompanhamento de obra (localStorage + memória) e a do Compromissário. */
    sincronizarTelas(linhas, at) {
      try {
        localStorage.setItem(KEY_LOCAL, JSON.stringify(linhas));
        localStorage.setItem(KEY_LOCAL + "_at", String(at || Date.now()));
      } catch (e) {}
      const A = window.AcompanhamentoObraApp;
      if (A && Array.isArray(A.linhas)) {
        A.linhas = linhas.map((l) => Object.assign({}, l));
        try { if (document.getElementById("engenharia-acompanhamento-root") && !(A.modalAberto && A.modalAberto())) A.render(); } catch (e) {}
      }
      if (window.CompromissarioApp) window.CompromissarioApp._acompObra = { linhas: linhas, em: Date.now() };
      window._distObrasAcomp = { linhas: linhas, em: Date.now() };
      try { if (window.CustoObraApp && document.getElementById("engenharia-custo-obra-root")) window.CustoObraApp.render(); } catch (e) {}
    },

    /* ------------------------------------------------------------------ Custo da obra */
    botaoHtml(cc) {
      if (!this.linhas) {
        this.carregar().then(() => { try { if (window.CustoObraApp && window.CustoObraApp.obraSel) window.CustoObraApp.render(); } catch (e) {} });
        return "";
      }
      const l = this.linha(cc);
      if (!l) return "";
      const pode = this.podeMarcar();
      if (isoOk(l.tvoEntregue)) {
        return '<div class="tvo-ok" title="' + esc(l.tvoEntreguePor ? "Marcado por " + l.tvoEntreguePor : "") + '">'
          + '<i data-lucide="badge-check"></i><span><b>TVO entregue</b><small>' + esc(dataBr(l.tvoEntregue)) + "</small></span>"
          + (pode ? '<button type="button" onclick="TvoEntregue.abrir(\'' + esc(cc) + '\')" title="Alterar a data ou desfazer">alterar</button>' : "")
          + "</div>";
      }
      const prev = isoOk(l.tvoCliente) ? l.tvoCliente.slice(0, 10) : "";
      const vencida = prev && prev <= hoje();
      if (!pode) {
        return prev ? '<div class="tvo-prev' + (vencida ? " is-vencida" : "") + '"><small>Previsão TVO</small><b>' + esc(dataBr(prev)) + "</b></div>" : "";
      }
      return '<button type="button" class="tvo-btn' + (vencida ? " is-vencida" : "") + '" onclick="TvoEntregue.abrir(\'' + esc(cc) + '\')"'
        + ' title="' + esc(prev ? "Previsão TVO Cliente: " + dataBr(prev) : "Marcar a entrega do TVO") + '">'
        + '<i data-lucide="flag"></i> TVO ENTREGUE</button>';
    },

    /* ------------------------------------------------------------------ Janelas */
    fechar() {
      const el = document.getElementById("tvo-modal");
      if (el) el.remove();
    },

    async abrir(cc) {
      await this.carregar();
      const l = this.linha(cc);
      if (!l) { alert("Esta obra não está no Acompanhamento de obra (Engenharia). Cadastre a obra lá primeiro."); return; }
      const ja = isoOk(l.tvoEntregue) ? l.tvoEntregue.slice(0, 10) : "";
      const prev = isoOk(l.tvoCliente) ? l.tvoCliente.slice(0, 10) : "";
      const padrao = ja || (prev && prev <= hoje() ? prev : hoje());
      this.janela(`
        <div class="tvo-card-h"><i data-lucide="flag"></i><div><b>TVO entregue</b><small>${esc(l.id)}${l.nome ? " · " + esc(l.nome) : ""}</small></div></div>
        <div class="tvo-card-b">
          <p>Confirme a data em que o TVO da obra foi entregue. A partir dela, o Compromissário passa a notificar a prefeitura das unidades desta obra.</p>
          ${prev ? `<p class="tvo-sub">Previsão TVO Cliente: <b>${esc(dataBr(prev))}</b></p>` : ""}
          <label class="tvo-campo">Data da entrega do TVO
            <input type="date" id="tvo-data" class="form-control" value="${esc(padrao)}" max="${esc(hoje())}">
          </label>
          <div id="tvo-erro" class="tvo-erro"></div>
        </div>
        <div class="tvo-card-f">
          ${ja ? `<button type="button" class="btn btn-outline tvo-desfazer" onclick="TvoEntregue.salvar('${esc(l.id)}', true)">Desfazer</button>` : ""}
          <span style="flex:1"></span>
          <button type="button" class="btn btn-cancel" onclick="TvoEntregue.fechar()">Cancelar</button>
          <button type="button" class="btn btn-primary" id="tvo-salvar" onclick="TvoEntregue.salvar('${esc(l.id)}')"><i data-lucide="check"></i> Confirmar entrega</button>
        </div>`);
    },

    async salvar(cc, desfazer) {
      const input = document.getElementById("tvo-data");
      const erro = document.getElementById("tvo-erro");
      const data = desfazer ? "" : String((input && input.value) || "");
      if (!desfazer && !isoOk(data)) { if (erro) erro.textContent = "Informe a data da entrega."; return; }
      if (!desfazer && data > hoje()) { if (erro) erro.textContent = "A data da entrega não pode ser futura."; return; }
      if (desfazer && !confirm("Desfazer a entrega do TVO desta obra? Ela deixa de ir para a prefeitura até ser marcada de novo.")) return;
      const btn = document.getElementById("tvo-salvar");
      if (btn) { btn.disabled = true; btn.textContent = "Salvando…"; }
      try {
        await this.marcar(cc, data);
        this.fechar();
        this.proximoAviso();
      } catch (e) {
        if (erro) erro.textContent = (e && e.message) || "Não foi possível salvar.";
        if (btn) { btn.disabled = false; btn.innerHTML = '<i data-lucide="check"></i> Confirmar entrega'; if (window.lucide) lucide.createIcons(); }
      }
    },

    janela(html) {
      this.fechar();
      const el = document.createElement("div");
      el.id = "tvo-modal";
      el.innerHTML = '<div class="tvo-card" onclick="event.stopPropagation()">' + html + "</div>";
      el.onclick = () => this.fechar();
      document.body.appendChild(el);
      if (window.lucide) lucide.createIcons();
    },

    /* ------------------------------------------------------------------ Aviso no prazo */
    adiados() {
      try { return JSON.parse(localStorage.getItem(KEY_ADIAR) || "{}") || {}; } catch (e) { return {}; }
    },

    pendentes() {
      const h = hoje();
      const adiado = this.adiados();
      return (this.linhas || []).filter((l) => {
        const prev = isoOk(l && l.tvoCliente) ? l.tvoCliente.slice(0, 10) : "";
        return prev && prev <= h && !isoOk(l.tvoEntregue) && adiado[l.id] !== h;
      });
    },

    adiar(cc) {
      const a = this.adiados();
      a[cc] = hoje();
      try { localStorage.setItem(KEY_ADIAR, JSON.stringify(a)); } catch (e) {}
      this.fechar();
      this.proximoAviso();
    },

    proximoAviso() {
      if (!this._avisando) return;
      const l = this.pendentes()[0];
      if (!l) { this._avisando = false; return; }
      setTimeout(() => this.perguntar(l), 300);
    },

    perguntar(l) {
      this.janela(`
        <div class="tvo-card-h is-aviso"><i data-lucide="hard-hat"></i><div><b>Chegou a previsão do TVO</b><small>${esc(l.id)}${l.nome ? " · " + esc(l.nome) : ""}</small></div></div>
        <div class="tvo-card-b">
          <p>A Previsão TVO Cliente desta obra era <b>${esc(dataBr(l.tvoCliente))}</b>. <b>A obra foi concluída e o TVO foi entregue?</b></p>
          <label class="tvo-campo">Data da entrega do TVO
            <input type="date" id="tvo-data" class="form-control" value="${esc(String(l.tvoCliente).slice(0, 10))}" max="${esc(hoje())}">
          </label>
          <p class="tvo-sub">Se ainda não, atualize a previsão em Engenharia › Acompanhamento de obra. Este aviso volta amanhã.</p>
          <div id="tvo-erro" class="tvo-erro"></div>
        </div>
        <div class="tvo-card-f">
          <button type="button" class="btn btn-outline" onclick="TvoEntregue.adiar('${esc(l.id)}')">Ainda não</button>
          <span style="flex:1"></span>
          <button type="button" class="btn btn-primary" id="tvo-salvar" onclick="TvoEntregue.salvar('${esc(l.id)}')"><i data-lucide="check"></i> Sim, TVO entregue</button>
        </div>`);
      const card = document.querySelector("#tvo-modal");
      if (card) card.onclick = null; // o aviso só fecha pelos botões
    },

    async verificarPrazo() {
      if (this._verificado || !this.podeMarcar()) return;
      this._verificado = true;
      await this.carregar(true);
      if (!this.pendentes().length) return;
      this._avisando = true;
      this.proximoAviso();
    },

    iniciar() {
      let n = 0;
      const tentar = () => {
        n++;
        const pronto = window.AppState && AppState.currentUser && typeof window.hasCrmPerm === "function" && window.DadosEngenharia;
        if (pronto) { setTimeout(() => this.verificarPrazo().catch((e) => console.warn("[TVO entregue]", e)), 6000); return; }
        if (n < 240) setTimeout(tentar, 1000);
      };
      tentar();
    }
  };

  window.TvoEntregue = App;

  const css = document.createElement("style");
  css.textContent = `
    #tvo-modal { position:fixed; inset:0; z-index:10050; background:rgba(15,23,42,.5); display:flex; align-items:center; justify-content:center; padding:18px; }
    #tvo-modal .tvo-card { width:min(480px,100%); background:#fff; border-radius:14px; overflow:hidden; box-shadow:0 20px 50px rgba(15,23,42,.3); }
    #tvo-modal .tvo-card-h { display:flex; align-items:center; gap:12px; padding:16px 18px; background:#105436; color:#fff; }
    #tvo-modal .tvo-card-h.is-aviso { background:#c2410c; }
    #tvo-modal .tvo-card-h svg { width:24px; height:24px; flex-shrink:0; }
    #tvo-modal .tvo-card-h b { display:block; font-size:16px; }
    #tvo-modal .tvo-card-h small { opacity:.85; font-size:12px; }
    #tvo-modal .tvo-card-b { padding:16px 18px 6px; font-size:14px; color:#1e293b; line-height:1.5; }
    #tvo-modal .tvo-card-b p { margin:0 0 10px; }
    #tvo-modal .tvo-sub { color:#64748b; font-size:12.5px; }
    #tvo-modal .tvo-campo { display:flex; flex-direction:column; gap:4px; font-size:12px; font-weight:700; color:#475569; margin:4px 0 10px; }
    #tvo-modal .tvo-campo input { max-width:200px; }
    #tvo-modal .tvo-erro { color:#b91c1c; font-size:12.5px; min-height:16px; }
    #tvo-modal .tvo-card-f { display:flex; align-items:center; gap:8px; padding:12px 18px 16px; }
    #tvo-modal .tvo-card-f .btn svg { width:15px; height:15px; }
    #tvo-modal .tvo-desfazer { color:#b91c1c; border-color:#fecaca; }
    .tvo-btn { display:inline-flex; align-items:center; gap:8px; padding:9px 16px; border:0; border-radius:10px; background:#105436; color:#fff;
      font-weight:800; font-size:13px; letter-spacing:.04em; cursor:pointer; box-shadow:0 4px 12px rgba(16,84,54,.25); }
    .tvo-btn:hover { background:#0c4029; }
    .tvo-btn.is-vencida { background:#c2410c; box-shadow:0 4px 12px rgba(194,65,12,.3); animation:tvoPulso 1.8s ease-in-out infinite; }
    .tvo-btn svg { width:16px; height:16px; }
    @keyframes tvoPulso { 0%,100% { transform:scale(1); } 50% { transform:scale(1.04); } }
    .tvo-ok { display:inline-flex; align-items:center; gap:8px; padding:6px 12px; border-radius:10px; background:#dcfce7; color:#166534; border:1px solid #86efac; }
    .tvo-ok svg { width:18px; height:18px; }
    .tvo-ok span { display:flex; flex-direction:column; line-height:1.15; }
    .tvo-ok b { font-size:12.5px; letter-spacing:.03em; text-transform:uppercase; }
    .tvo-ok small { font-size:11.5px; }
    .tvo-ok button { border:0; background:transparent; color:#166534; text-decoration:underline; font-size:11.5px; cursor:pointer; padding:0 0 0 4px; }
    .tvo-prev { display:inline-flex; flex-direction:column; padding:4px 10px; border-radius:8px; background:#f1f5f9; font-size:12px; line-height:1.2; }
    .tvo-prev.is-vencida { background:#ffedd5; color:#9a3412; }
  `;
  document.head.appendChild(css);

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => App.iniciar());
  else App.iniciar();
})();
