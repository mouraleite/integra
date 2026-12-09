window.MlEmpresaFilter = {
  adapters: {},

  bind(id, adapter) {
    this.adapters[id] = adapter || null;
    this.ensureDelegates();
  },

  jsArg(v) {
    return JSON.stringify(String(v == null ? "" : v))
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/"/g, "&quot;");
  },

  ensureDelegates() {
    if (this._delegates) return;
    if (typeof document === "undefined" || !document.addEventListener) return;
    this._delegates = true;
    document.addEventListener("change", (e) => {
      const t = e.target;
      if (!t || !t.closest) return;
      const item = t.closest(".ml-emp-filter-item");
      if (!item) return;
      const input = t.matches && t.matches("input[type=checkbox],input[type=radio]") ? t : item.querySelector("input[type=checkbox],input[type=radio]");
      if (!input) return;
      const wrap = item.closest(".ml-emp-filter");
      if (!wrap || !wrap.id) return;
      const itemId = input.getAttribute("data-ml-item");
      if (itemId == null || itemId === "") return;
      this.toggleId(wrap.id, itemId, input.checked);
    });
    document.addEventListener("input", (e) => {
      const t = e.target;
      if (!t || !t.closest) return;
      if (!t.closest(".ml-emp-filter-search")) return;
      const wrap = t.closest(".ml-emp-filter");
      if (wrap && wrap.id) this.setQuery(wrap.id, t.value);
    });
    // Painel aberto perto da borda direita: encosta à direita para não sair da tela (09/12/2026).
    const ajustar = () => {
      document.querySelectorAll(".ml-emp-filter.is-open .ml-emp-filter-panel").forEach((p) => {
        p.classList.remove("is-dir");
        const r = p.getBoundingClientRect();
        const vw = window.innerWidth || document.documentElement.clientWidth || 0;
        if (vw && r.right > vw - 8) p.classList.add("is-dir");
      });
    };
    const depois = () => { if (typeof requestAnimationFrame === "function") requestAnimationFrame(ajustar); else setTimeout(ajustar, 0); };
    document.addEventListener("click", depois, true);
    document.addEventListener("click", depois);
    window.addEventListener("resize", depois);
    // capture: o wrap usa stopPropagation no mousedown; sem capture o clique fora nunca fecha
    document.addEventListener("mousedown", (e) => {
      const t = e.target;
      if (!t || !t.closest) return;
      Object.keys(this.adapters).forEach((id) => {
        const wrap = document.getElementById(id);
        if (!wrap || !wrap.classList.contains("is-open")) return;
        if (wrap.contains(t)) return;
        this.close(id);
      });
    }, true);
  },

  close(id) {
    const a = this.adapters[id];
    if (!a) return;
    if (typeof a.close === "function") {
      a.close();
      return;
    }
    if (typeof a.toggleOpen === "function") a.toggleOpen();
  },

  toggleOpen(id) {
    const a = this.adapters[id];
    if (a && typeof a.toggleOpen === "function") a.toggleOpen();
  },

  setQuery(id, q) {
    const a = this.adapters[id];
    if (a && typeof a.setQuery === "function") a.setQuery(q);
  },

  /* A lista é recriada no clique. Sem isso a rolagem volta para o primeiro item. */
  manterRolagem(id, fn) {
    const list = document.getElementById(id + "-list");
    const top = list ? list.scrollTop : 0;
    const pageX = window.scrollX || window.pageXOffset || 0;
    const pageY = window.scrollY || window.pageYOffset || 0;
    if (typeof fn === "function") fn();
    const aplicar = () => {
      const next = document.getElementById(id + "-list");
      if (next) next.scrollTop = top;
      const x = window.scrollX || window.pageXOffset || 0;
      const y = window.scrollY || window.pageYOffset || 0;
      if (x !== pageX || y !== pageY) window.scrollTo(pageX, pageY);
    };
    aplicar();
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(aplicar);
  },

  toggleId(id, itemId, on) {
    this.manterRolagem(id, () => {
      const a = this.adapters[id];
      if (a && typeof a.toggleId === "function") a.toggleId(itemId, on);
    });
  },

  selectAll(id) {
    this.manterRolagem(id, () => {
      const a = this.adapters[id];
      if (a && typeof a.selectAll === "function") a.selectAll();
    });
  },

  selectNone(id) {
    this.manterRolagem(id, () => {
      const a = this.adapters[id];
      if (a && typeof a.selectNone === "function") a.selectNone();
    });
  },

  esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },

  sortByIdAsc(items) {
    return (items || []).slice().sort((a, b) => {
      const oa = Number(a && a.order);
      const ob = Number(b && b.order);
      if (Number.isFinite(oa) && Number.isFinite(ob) && oa !== ob) return oa - ob;
      const na = Number(a && a.id);
      const nb = Number(b && b.id);
      const aNum = Number.isFinite(na);
      const bNum = Number.isFinite(nb);
      if (aNum && bNum && na !== nb) return na - nb;
      return String((a && a.id) || "").localeCompare(String((b && b.id) || ""), "pt-BR", { numeric: true });
    });
  },

  formatItemLabel(it) {
    if (it && it.label) return String(it.label);
    const id = it && it.id != null ? String(it.id) : "";
    const name = String((it && (it.name || it.legalName)) || "").toUpperCase();
    return id ? `${id} - ${name}` : name;
  },

  buttonLabel(items, selectedIds, emptyMeansAll, countMode, nouns, emptyLabel, literalAll) {
    const all = items || [];
    const sel = (selectedIds || []).map(String);
    const n = sel.length;
    const singular = (nouns && nouns.singular) || "empresa";
    const plural = (nouns && nouns.plural) || "empresas";
    if (!all.length) return (nouns && nouns.none) || (singular === "empresa" ? "Nenhuma empresa" : ("Nenhum " + singular));
    if (countMode) {
      if (!n) return emptyLabel || (emptyMeansAll ? `Todos (${all.length})` : ("Selecione " + plural));
      if (n === all.length) return `Todos (${all.length})`;
      return `${n} de ${all.length} ${plural}`;
    }
    if (!n) return emptyLabel || (emptyMeansAll ? "Todos" : ("Selecione " + plural));
    if (n === 1) {
      const it = all.find((x) => String(x.id) === sel[0]);
      return it ? this.formatItemLabel(it) : "1 selecionado";
    }
    if (n === all.length) return literalAll && n > 1 ? (n + " selecionado(s)") : "Todos";
    return n + " selecionado(s)";
  },

  listHtml(opts) {
    const items = opts.keepOrder ? (opts.items || []).slice() : this.sortByIdAsc(opts.items || []);
    const selected = new Set((opts.selectedIds || []).map(String));
    const q = String(opts.query || "").toLowerCase().trim();
    const nouns = opts.nouns || null;
    const filtered = items.filter((it) => {
      if (!q) return true;
      const blob = `${it.id} ${it.label || ""} ${it.name || ""} ${it.group || ""}`.toLowerCase();
      return blob.includes(q);
    });
    if (!filtered.length) {
      const singular = (nouns && nouns.singular) || "empresa";
      const emptyMsg = (nouns && nouns.noMatch) || (singular === "empresa"
        ? "Nenhuma empresa com esse nome."
        : ("Nenhum " + singular + " com esse nome."));
      return `<div class="ml-emp-filter-empty">${emptyMsg}</div>`;
    }
    const kind = opts.single ? "radio" : "checkbox";
    const group = opts.single ? ` name="${this.esc(opts.id || "ml-emp")}-radio"` : "";
    let html = "";
    let last = "";
    filtered.forEach((it) => {
      const grp = it.group ? String(it.group) : "";
      if (grp && grp !== last) {
        const sec = it.groupClass ? " " + String(it.groupClass).replace(/[^a-z0-9_-]/gi, "") : "";
        html += `<div class="ml-emp-filter-sec${sec}">${this.esc(grp)}</div>`;
        last = grp;
      }
      const itemId = String(it.id);
      const on = selected.has(itemId);
      const rotulo = this.formatItemLabel(it);
      html += `<label class="ml-emp-filter-item" title="${this.esc(rotulo)}">
        <input type="${kind}"${group} data-ml-item="${this.esc(itemId)}" ${on ? "checked" : ""}>
        <span title="${this.esc(rotulo)}">${this.esc(rotulo)}</span>
      </label>`;
    });
    return html;
  },

  html(opts) {
    this.ensureDelegates();
    const id = opts.id;
    const items = opts.items || [];
    const open = !!opts.open;
    const label = opts.label || "Empresas";
    const extra = opts.extraClass ? ` ${opts.extraClass}` : "";
    const btn = this.buttonLabel(items, opts.selectedIds, !!opts.emptyMeansAll, !!opts.countMode, opts.nouns || null, opts.emptyLabel || "", !!opts.literalAll);
    return `<div class="ml-emp-filter${extra}${open ? " is-open" : ""}" id="${this.esc(id)}" onmousedown="event.stopPropagation()">
      <div class="ml-emp-filter-label">${this.esc(label)}</div>
      <button type="button" class="ml-emp-filter-btn" onclick="event.preventDefault();event.stopPropagation();${opts.toggleJs || `MlEmpresaFilter.toggleOpen(${this.jsArg(id)})`}">
        <span title="${this.esc(btn)}">${this.esc(btn)}</span>
        <i data-lucide="chevron-down" style="width:16px;height:16px;flex-shrink:0;pointer-events:none;"></i>
      </button>
      <div class="ml-emp-filter-panel" id="${this.esc(id)}-panel">
        <div class="ml-emp-filter-search">
          <input id="${this.esc(id)}-search" type="text" placeholder="Buscar..." value="${this.esc(opts.query || "")}"
            onclick="event.stopPropagation()">
        </div>
        ${opts.single ? "" : `<div class="ml-emp-filter-actions">
          <button type="button" class="ml-emp-filter-all" onclick="event.preventDefault();event.stopPropagation();${opts.selectAllJs || `MlEmpresaFilter.selectAll(${this.jsArg(id)})`}">Marcar Todos</button>
          <button type="button" class="ml-emp-filter-none" onclick="event.preventDefault();event.stopPropagation();${opts.selectNoneJs || `MlEmpresaFilter.selectNone(${this.jsArg(id)})`}">Desmarcar Todos</button>
        </div>`}
        <div class="ml-emp-filter-list" id="${this.esc(id)}-list">${this.listHtml(opts)}</div>
      </div>
    </div>`;
  }
};
