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
          <button type="button" class="dpa-simular" onclick="DocPadraoAssinatura.simular('${tipo}')" title="Manda um PDF de simulação para você assinar na Clicksign">▶ Simular envio para assinatura</button>
        </div>
        <label class="dpa-chave" title="${on ? "Desligar" : "Ligar"} o envio para a Clicksign">
          <input type="checkbox" ${on ? "checked" : ""} onchange="DocPadraoAssinatura.alternar('${tipo}', this.checked)">
          <span class="dpa-trilho"><span class="dpa-bola"></span></span>
          <em>${on ? "Ligado" : "Desligado"}</em>
        </label>`;
    },

    nomeModelo(tipo) {
      const m = document.getElementById("menu-doc-" + tipo);
      const t = m ? String(m.textContent || "").replace(/\s+/g, " ").trim() : "";
      return t || tipo;
    },

    pdfSimulacao(modelo, pessoa) {
      const J = window.jspdf && window.jspdf.jsPDF;
      if (!J) throw new Error("O gerador de PDF não carregou. Atualize a página.");
      const d = new J({ unit: "mm", format: "a4" });
      const hoje = new Date().toLocaleDateString("pt-BR");
      d.setFillColor(16, 84, 54); d.rect(0, 0, 210, 28, "F");
      d.setTextColor(255, 255, 255); d.setFont("helvetica", "bold"); d.setFontSize(16);
      d.text("Moura Leite Loteamentos", 15, 17);
      d.setTextColor(185, 28, 28); d.setFontSize(13);
      d.text("DOCUMENTO DE SIMULAÇÃO - SEM VALOR", 105, 45, { align: "center" });
      d.setTextColor(17, 24, 39); d.setFontSize(18);
      d.text(d.splitTextToSize(modelo, 180), 105, 60, { align: "center" });
      d.setFont("helvetica", "normal"); d.setFontSize(11);
      const linhas = [
        "Cliente: FULANO DE TAL (dado fictício)",
        "Empreendimento: RESIDENCIAL EXEMPLO - Quadra A, Lote 01",
        "Data: " + hoje,
        "",
        "Este arquivo foi gerado pelo Integra em Documentos padrões para mostrar como funciona",
        "o envio para assinatura digital pela Clicksign: o documento sai do Integra, a Clicksign",
        "manda o e-mail com o link, a pessoa confere a identidade e assina.",
        "",
        "Quem recebe esta simulação: " + pessoa,
        "",
        "Nenhum cliente recebeu este documento."
      ];
      d.text(linhas, 20, 82);
      d.setDrawColor(148, 163, 184); d.line(55, 200, 155, 200);
      d.setFontSize(10); d.text("Assinatura", 105, 206, { align: "center" });
      const uri = d.output("datauristring");
      return uri.slice(uri.indexOf(",") + 1);
    },

    simular(tipo) {
      const user = (window.AppState && AppState.currentUser) || {};
      const nome = user.name || user.nome || "";
      const email = user.email || "";
      const modelo = this.nomeModelo(tipo);
      document.getElementById("dpa-sim")?.remove();
      const box = document.createElement("div");
      box.id = "dpa-sim";
      box.className = "dpa-sim-fundo";
      box.innerHTML = `
        <div class="dpa-sim" role="dialog" aria-label="Simular envio para assinatura">
          <div class="dpa-sim-topo"><strong>Simular envio para assinatura</strong><button type="button" class="dpa-sim-x" aria-label="Fechar">×</button></div>
          <ol class="dpa-sim-passos">
            <li class="is-ok"><b>Documento</b><span>PDF de simulação de <em>${esc(modelo)}</em>, com dados fictícios e a marca "sem valor".</span></li>
            <li class="is-ok"><b>Quem assina</b><span>Só você: ${esc(nome || email)}${email && nome ? " · " + esc(email) : ""}. Nenhum cliente recebe nada.</span></li>
            <li data-passo="envio"><b>Envio para a Clicksign</b><span>O Integra cria o envelope, guarda o PDF, cadastra você e ativa o pedido de assinatura.</span></li>
            <li data-passo="assinar"><b>Assinatura</b><span>A Clicksign manda o e-mail com o link. Você confirma o código recebido por e-mail e assina.</span></li>
          </ol>
          <p class="dpa-sim-aviso">Cada simulação usa 1 envelope da conta da Clicksign. Limite de 5 por dia.</p>
          <div class="dpa-sim-res" aria-live="polite"></div>
          <div class="dpa-sim-acoes">
            <button type="button" class="btn btn-outline dpa-sim-fechar">Fechar</button>
            <button type="button" class="btn btn-primary dpa-sim-ir">Enviar simulação para mim</button>
          </div>
        </div>`;
      document.body.appendChild(box);
      const fechar = () => box.remove();
      box.querySelector(".dpa-sim-x").onclick = fechar;
      box.querySelector(".dpa-sim-fechar").onclick = fechar;
      box.addEventListener("click", (e) => { if (e.target === box) fechar(); });
      const res = box.querySelector(".dpa-sim-res");
      const ir = box.querySelector(".dpa-sim-ir");
      const passo = (p, cls) => { const li = box.querySelector(`[data-passo="${p}"]`); if (li) li.className = cls; };
      ir.onclick = async () => {
        ir.disabled = true; ir.textContent = "Enviando…"; passo("envio", "is-andando"); res.innerHTML = "";
        try {
          const pdf = this.pdfSimulacao(modelo, nome || email);
          const r = await fetch("/api/clicksign", { method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ acao: "simular", modelo, nomePessoa: nome, contentBase64: pdf }) });
          const d = await r.json().catch(() => ({}));
          if (!r.ok || !d.ok) throw new Error(d.error || "A Clicksign não recebeu a simulação.");
          passo("envio", "is-ok"); passo("assinar", "is-andando");
          ir.remove();
          res.innerHTML = `<div class="dpa-sim-ok">✓ Envelope criado na Clicksign${d.teste ? " (ambiente de teste)" : ""}.<br>📧 O pedido de assinatura foi para <b>${esc(d.email)}</b>. Abra o e-mail e assine.</div>
            <div class="dpa-sim-sit"><button type="button" class="btn btn-outline btn-sm dpa-sim-ver">Ver situação</button><span></span></div>
            <small>É assim que o cliente recebe quando o modelo está ligado.</small>`;
          const ver = res.querySelector(".dpa-sim-ver"), out = res.querySelector(".dpa-sim-sit span");
          ver.onclick = async () => {
            ver.disabled = true; out.textContent = "Consultando…";
            try {
              const r2 = await fetch("/api/clicksign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "situacao", envelopeId: d.envelopeId }) });
              const s2 = await r2.json().catch(() => ({}));
              if (!r2.ok || !s2.ok) throw new Error(s2.error || "");
              const st = String(s2.status || "");
              const txt = { running: "Aguardando sua assinatura", closed: "Assinado ✓", canceled: "Cancelado", refused: "Recusado", draft: "Rascunho" }[st] || st || "Sem resposta";
              out.textContent = txt;
              if (st === "closed") passo("assinar", "is-ok");
            } catch (e) { out.textContent = "Não foi possível consultar agora."; }
            ver.disabled = false;
          };
        } catch (e) {
          passo("envio", "is-erro");
          res.innerHTML = `<div class="dpa-sim-erro">${esc(e.message || "Falha no envio.")}</div>`;
          ir.disabled = false; ir.textContent = "Tentar de novo";
        }
      };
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
