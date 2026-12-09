/* 08/12/2026: Documentos Padrões
   - menu de modelos agrupado por assunto, com busca;
   - em cada modelo, um cartão "Assinatura digital (Clicksign)" para ligar ou desligar o envio para assinatura.
   A escolha fica em configuracoes/docpadrao_assinatura ({ tipo: { ativo, por, em } }).
   As telas que geram o documento consultam DocPadraoAssinatura.ativo(tipo) para mostrar o botão da Clicksign. */
(function () {
  const GRUPOS = [
    { titulo: "Cobrança", tipos: ["carta", "suspensao", "cec", "reneg"] },
    { titulo: "Contrato", tipos: ["distrato", "aditamento", "permuta", "vencimento"] },
    { titulo: "Atendimento ao cliente", tipos: ["escritura", "quitacao", "terceiros"] },
    { titulo: "Financiamento e IQ", tipos: ["simiq", "deciq", "quifin"] }
  ];
  const CHAVE = "docpadrao_assinatura";
  const LOCAL = "crm_docpadrao_assinatura";

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  const App = {
    mapa: {},
    carregado: false,

    lerLocal() {
      try { this.mapa = JSON.parse(localStorage.getItem(LOCAL) || "{}") || {}; } catch (e) { this.mapa = {}; }
    },

    ativo(tipo) {
      if (!this.carregado) this.lerLocal();
      const v = this.mapa[tipo];
      return !!(v && v.ativo);
    },

    async carregar() {
      this.lerLocal();
      if (window.DadosNucleo && typeof DadosNucleo.lerSetting === "function") {
        try {
          const snap = await DadosNucleo.lerSetting(CHAVE);
          if (snap && snap.exists && snap.exists()) {
            this.mapa = snap.data() || {};
            localStorage.setItem(LOCAL, JSON.stringify(this.mapa));
          }
        } catch (e) {
          console.warn("[Documentos padrões] assinatura digital", e);
        }
      }
      this.carregado = true;
      this.pintarTudo();
      return this.mapa;
    },

    async alternar(tipo, ligado) {
      const user = (window.AppState && AppState.currentUser) || {};
      const antes = this.mapa[tipo];
      this.mapa[tipo] = { ativo: !!ligado, por: user.name || user.nome || user.email || "", em: new Date().toISOString() };
      this.pintar(tipo);
      try {
        if (window.DadosNucleo && typeof DadosNucleo.gravarSetting === "function") {
          await DadosNucleo.gravarSetting(CHAVE, this.mapa);
        }
        localStorage.setItem(LOCAL, JSON.stringify(this.mapa));
      } catch (e) {
        if (antes) this.mapa[tipo] = antes; else delete this.mapa[tipo];
        this.pintar(tipo);
        alert("Não foi possível salvar a assinatura digital deste modelo. Tente de novo.");
      }
    },

    tipoDoEditor(form) {
      return String(form.id || "").replace(/^editor-/, "");
    },

    cartaoHtml(tipo) {
      const v = this.mapa[tipo] || {};
      const on = !!v.ativo;
      const quando = v.em ? new Date(v.em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
      const rodape = v.em ? (on ? "Ligado" : "Desligado") + (v.por ? " por " + esc(v.por) : "") + (quando ? " em " + quando : "") + "." : "";
      return `
        <div class="dpa-icone"><i data-lucide="pen-line"></i></div>
        <div class="dpa-texto">
          <strong>Assinatura digital (Clicksign)</strong>
          <span>${on
            ? "Ao gerar este documento, a tela oferece <b>Enviar para assinatura</b>. O PDF vai para a Clicksign com o cliente e quem assina pela empresa."
            : "Desligado: o documento sai só em PDF, para assinatura no papel."}</span>
          ${rodape ? `<small>${rodape}</small>` : ""}
        </div>
        <label class="dpa-chave" title="${on ? "Desligar" : "Ligar"} o envio para a Clicksign">
          <input type="checkbox" ${on ? "checked" : ""} onchange="DocPadraoAssinatura.alternar('${tipo}', this.checked)">
          <span class="dpa-trilho"><span class="dpa-bola"></span></span>
          <em>${on ? "Ligado" : "Desligado"}</em>
        </label>`;
    },

    pintar(tipo) {
      const form = document.getElementById("editor-" + tipo);
      if (form) {
        let card = form.querySelector(":scope > .dpa-card");
        if (!card) {
          card = document.createElement("div");
          card.className = "dpa-card";
          const h3 = form.querySelector(":scope > h3");
          if (h3 && h3.nextSibling) form.insertBefore(card, h3.nextSibling); else form.prepend(card);
        }
        card.classList.toggle("is-on", this.ativo(tipo));
        card.innerHTML = this.cartaoHtml(tipo);
      }
      const menu = document.getElementById("menu-doc-" + tipo);
      if (menu) {
        let selo = menu.querySelector(".dpa-selo");
        if (this.ativo(tipo)) {
          if (!selo) {
            selo = document.createElement("span");
            selo.className = "dpa-selo";
            selo.title = "Envio para assinatura digital ligado";
            selo.innerHTML = '<i data-lucide="pen-line"></i>';
            menu.appendChild(selo);
          }
        } else if (selo) {
          selo.remove();
        }
      }
      if (window.lucide) lucide.createIcons();
    },

    pintarTudo() {
      GRUPOS.forEach((g) => g.tipos.forEach((t) => this.pintar(t)));
    },

    organizarMenu() {
      const primeiro = document.getElementById("menu-doc-carta");
      const lateral = primeiro && primeiro.parentElement;
      if (!lateral || lateral.dataset.dpa) return;
      lateral.dataset.dpa = "1";
      lateral.classList.add("dpa-lateral");
      const titulo = lateral.querySelector(".doc-side-titulo");
      const busca = document.createElement("label");
      busca.className = "dpa-busca";
      busca.innerHTML = '<i data-lucide="search"></i><input type="search" placeholder="Buscar modelo" aria-label="Buscar modelo" oninput="DocPadraoAssinatura.filtrar(this.value)">';
      if (titulo) titulo.after(busca); else lateral.prepend(busca);
      let ancora = busca;
      const usados = new Set();
      GRUPOS.forEach((g) => {
        const h = document.createElement("div");
        h.className = "dpa-grupo";
        h.textContent = g.titulo;
        ancora.after(h);
        ancora = h;
        g.tipos.forEach((t) => {
          const el = document.getElementById("menu-doc-" + t);
          if (!el) return;
          usados.add(el);
          el.dataset.grupo = g.titulo;
          ancora.after(el);
          ancora = el;
        });
      });
      lateral.querySelectorAll(".doc-menu-item").forEach((el) => {
        if (!usados.has(el)) { ancora.after(el); ancora = el; }
      });
      const vazio = document.createElement("div");
      vazio.className = "dpa-vazio";
      vazio.textContent = "Nenhum modelo com esse nome.";
      vazio.style.display = "none";
      ancora.after(vazio);
    },

    filtrar(q) {
      const f = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
      const termo = f(q).trim();
      const lateral = document.querySelector(".dpa-lateral");
      if (!lateral) return;
      let algum = false;
      const porGrupo = {};
      lateral.querySelectorAll(".doc-menu-item").forEach((el) => {
        const ok = !termo || f(el.textContent).includes(termo);
        el.style.display = ok ? "" : "none";
        if (ok) { algum = true; porGrupo[el.dataset.grupo || ""] = true; }
      });
      lateral.querySelectorAll(".dpa-grupo").forEach((h) => { h.style.display = porGrupo[h.textContent] ? "" : "none"; });
      const vazio = lateral.querySelector(".dpa-vazio");
      if (vazio) vazio.style.display = algum ? "none" : "";
    },

    iniciar() {
      if (!document.getElementById("tab-doc-padrao")) return;
      this.organizarMenu();
      this.lerLocal();
      this.pintarTudo();
      if (!this._seletor && typeof window.selectDocTemplate === "function") {
        const orig = window.selectDocTemplate;
        window.selectDocTemplate = function (type) {
          const r = orig.apply(this, arguments);
          const area = document.getElementById("doc-editor-area");
          if (area) area.scrollTop = 0;
          return r;
        };
        this._seletor = true;
      }
      if (!this._lendo) { this._lendo = true; this.carregar(); }
    }
  };

  window.DocPadraoAssinatura = App;
  const go = () => { try { App.iniciar(); } catch (e) { console.warn("[Documentos padrões]", e); } };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();
  window.addEventListener("load", () => setTimeout(go, 300));
  document.addEventListener("click", (e) => {
    const a = e.target && e.target.closest && e.target.closest("a[onclick*=\"doc-padrao\"]");
    if (a) setTimeout(() => { go(); App.carregar(); }, 50);
  });
})();
