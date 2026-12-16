// Janela de detalhe com níveis (09/12/2026). Painel lateral por cima da tela, com trilha
// ("Vendas dez/26 › Produto › Contratos"), Voltar, Exportar Excel e uma tabela cc-table em que
// cada linha pode abrir o nível seguinte. No celular abre em tela cheia.
//
// Uso:
//   MlDetalhe.abrir({ titulo: "Vendas dez/26", carregar: () => conteudo })   // começa do zero
//   MlDetalhe.descer({ titulo: "Central Parque II", carregar: async () => conteudo })  // nível seguinte
// conteudo = {
//   resumo: [{ rot: "Contratos", val: "12" }],          // números do nível (opcional)
//   aviso: "texto",                                      // linha de observação (opcional)
//   colunas: [{ rot: "Produto" }, { rot: "Vendas", cls: "is-right", larg: "80px" }],
//   linhas: [{ cels: ["<b>…</b>", "3"], abrir: () => MlDetalhe.descer(...), alerta: false, title: "" }],
//   total: ["Total", "12"],                              // linha de total (opcional)
//   vazio: "Nenhum contrato para exibir.",
//   excel: "nome-do-arquivo",                            // nome do arquivo (opcional)
//   compacto: true                                       // tabela no padrão compacto (muitas colunas)
// }
// MlDetalhe.abrir(nivel, { centro: true }) abre como janela no centro da tela (sem painel lateral).
// carregar pode devolver uma Promise; o resultado fica guardado, então Voltar não busca de novo.
window.MlDetalhe = {
  pilha: [],
  _linhas: [],

  esc(v) {
    return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },

  /** opts.centro = janela no centro da tela, por cima (10/12/2026, Acompanhamento por área); sem opts, painel lateral. */
  // opts.aoFechar (15/12/2026): chamado uma vez quando a janela fecha. Abrir de novo com a janela aberta (ex.: trocar
  // Acima/Abaixo) sem aoFechar mantém o aviso anterior.
  abrir(nivel, opts) {
    if (opts && typeof opts.aoFechar === "function") this._aoFechar = opts.aoFechar;
    else if (!document.getElementById("ml-det")) this._aoFechar = null;
    this._centro = !!(opts && opts.centro);
    this.pilha = [];
    this.descer(nivel);
  },

  descer(nivel) {
    if (!nivel) return;
    this.pilha.push(Object.assign({ conteudo: null, erro: null }, nivel));
    this.mostrar();
    this.carregarAtual();
  },

  voltar() {
    if (this.pilha.length <= 1) return this.fechar();
    this.pilha.pop();
    this.desenhar();
  },

  irPara(i) {
    if (i < 0 || i >= this.pilha.length) return;
    this.pilha = this.pilha.slice(0, i + 1);
    this.desenhar();
  },

  fechar() {
    this.pilha = [];
    const el = document.getElementById("ml-det");
    if (el) el.remove();
    document.removeEventListener("keydown", this._tecla);
    const cb = this._aoFechar; this._aoFechar = null;
    if (cb) try { cb(); } catch (e) { console.error(e); }
  },

  /** Esconde sem perder os níveis (ex.: para abrir a Ficha do cliente e voltar depois). */
  esconder() {
    const el = document.getElementById("ml-det");
    if (el) el.hidden = true;
  },

  aberto() {
    const el = document.getElementById("ml-det");
    return !!(el && !el.hidden && this.pilha.length);
  },

  mostrar() {
    let el = document.getElementById("ml-det");
    if (!el) {
      el = document.createElement("div");
      el.id = "ml-det";
      el.className = "ml-det";
      el.innerHTML = `<div class="ml-det-fundo" onclick="MlDetalhe.fechar()"></div>
        <aside class="ml-det-painel" role="dialog" aria-modal="true" aria-label="Detalhe">
          <div class="ml-det-topo">
            <button type="button" class="ml-det-voltar" onclick="MlDetalhe.voltar()"><i data-lucide="arrow-left"></i> Voltar</button>
            <div class="ml-det-acoes">
              <button type="button" class="btn btn-excel ml-det-excel" onclick="MlDetalhe.exportar()"><i data-lucide="download"></i> Excel</button>
              <button type="button" class="btn btn-fechar" onclick="MlDetalhe.fechar()">Fechar</button>
            </div>
          </div>
          <nav class="ml-det-trilha" id="ml-det-trilha"></nav>
          <div class="ml-det-corpo" id="ml-det-corpo"></div>
        </aside>`;
      document.body.appendChild(el);
      this._tecla = (ev) => { if (ev.key === "Escape" && this.aberto()) this.voltar(); };
      document.addEventListener("keydown", this._tecla);
    }
    el.classList.toggle("is-centro", !!this._centro);
    el.hidden = false;
    this.desenhar();
  },

  async carregarAtual() {
    const n = this.pilha[this.pilha.length - 1];
    if (!n || n.conteudo || n._lendo) return;
    if (typeof n.carregar !== "function") { n.conteudo = n.conteudo || { linhas: [] }; this.desenhar(); return; }
    n._lendo = true;
    this.desenhar();
    try {
      n.conteudo = await n.carregar();
    } catch (e) {
      n.erro = (e && e.message) || String(e);
    }
    n._lendo = false;
    if (this.pilha.includes(n)) this.desenhar();
  },

  desenhar() {
    const trilha = document.getElementById("ml-det-trilha");
    const corpo = document.getElementById("ml-det-corpo");
    if (!trilha || !corpo) return;
    const ult = this.pilha.length - 1;
    trilha.innerHTML = this.pilha.map((n, i) => i === ult
      ? `<span class="ml-det-nivel is-atual">${this.esc(n.titulo)}</span>`
      : `<button type="button" class="ml-det-nivel" onclick="MlDetalhe.irPara(${i})">${this.esc(n.titulo)}</button><span class="ml-det-sep">›</span>`).join("");
    const n = this.pilha[ult];
    this._linhas = [];
    if (!n) { corpo.innerHTML = ""; return; }
    if (n._lendo || (!n.conteudo && !n.erro)) {
      corpo.innerHTML = `<div class="ml-det-lendo"><div class="loading-spinner" aria-hidden="true"></div><span>Carregando…</span></div>`;
      return;
    }
    if (n.erro) {
      corpo.innerHTML = `<div class="ml-det-erro">Não foi possível montar este detalhe: ${this.esc(n.erro)}</div>`;
      return;
    }
    const c = n.conteudo || {};
    const resumo = (c.resumo || []).length
      ? `<div class="ml-det-resumo">${c.resumo.map((r) => `<div class="ml-det-num"><span>${this.esc(r.rot)}</span><b>${r.val}</b></div>`).join("")}</div>` : "";
    const aviso = c.aviso ? `<p class="ml-det-aviso">${c.aviso}</p>` : "";
    const cols = c.colunas || [];
    const linhas = (c.linhas || []).map((l, i) => {
      const clic = typeof l.abrir === "function";
      if (clic) this._linhas[i] = l.abrir;
      const cls = [clic ? "is-clicavel" : "", l.alerta ? "is-alerta" : ""].filter(Boolean).join(" ");
      const attrs = clic ? ` tabindex="0" role="button" onclick="MlDetalhe._abrirLinha(${i})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();MlDetalhe._abrirLinha(${i});}"` : "";
      return `<tr class="${cls}"${attrs}${l.title ? ` title="${this.esc(l.title)}"` : ""}>${(l.cels || []).map((v, j) => `<td class="${(cols[j] && cols[j].cls) || ""}">${v == null ? "" : v}</td>`).join("")}</tr>`;
    }).join("");
    const total = c.total ? `<tr class="ml-det-total">${c.total.map((v, j) => `<td class="${(cols[j] && cols[j].cls) || ""}">${v == null ? "" : v}</td>`).join("")}</tr>` : "";
    const tabela = cols.length ? `<div class="cc-scroll ml-det-scroll"><table class="cc-table${c.compacto ? "" : " is-confortavel"} ml-det-tabela">
        <colgroup>${cols.map((k) => `<col${k.larg ? ` style="width:${k.larg}"` : ""}>`).join("")}</colgroup>
        <thead><tr>${cols.map((k) => `<th class="${k.cls || ""}">${this.esc(k.rot)}</th>`).join("")}</tr></thead>
        <tbody>${linhas || `<tr><td colspan="${cols.length}" style="text-align:center;padding:30px;white-space:normal;">${this.esc(c.vazio || "Nada para exibir.")}</td></tr>`}${total}</tbody>
      </table></div>` : "";
    corpo.innerHTML = resumo + aviso + (c.html || "") + tabela;
    const btnEx = document.querySelector("#ml-det .ml-det-excel");
    if (btnEx) btnEx.hidden = !cols.length;
    if (window.lucide) window.lucide.createIcons();
  },

  _abrirLinha(i) {
    const f = this._linhas[i];
    if (typeof f === "function") f();
  },

  texto(html) {
    const d = document.createElement("div");
    d.innerHTML = String(html == null ? "" : html);
    return (d.textContent || "").replace(/\s+/g, " ").trim();
  },

  /** Exporta para Excel a tabela do nível aberto (como está na tela). */
  exportar() {
    const n = this.pilha[this.pilha.length - 1];
    const c = n && n.conteudo;
    if (!c || !(c.colunas || []).length || !window.XLSX) return;
    const num = (t, k) => {
      if (!k || !/is-right/.test(k.cls || "")) return t;
      const s = String(t).replace(/R\$\s?/, "").replace(/%$/, "").replace(/\./g, "").replace(",", ".").trim();
      return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : t;
    };
    const aoa = [c.colunas.map((k) => k.rot)];
    (c.linhas || []).forEach((l) => aoa.push((l.cels || []).map((v, j) => num(this.texto(v), c.colunas[j]))));
    if (c.total) aoa.push(c.total.map((v, j) => num(this.texto(v), c.colunas[j])));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), "Detalhe");
    const nome = (c.excel || this.pilha.map((p) => p.titulo).join(" - ")).replace(/[\\/:*?"<>|]/g, "-").slice(0, 120);
    XLSX.writeFile(wb, nome + ".xlsx");
  }
};
