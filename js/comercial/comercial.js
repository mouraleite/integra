// comercial.js - Dashboard Comercial (Vendas e Distratos)

const COM_MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const COM_MESES_FULL = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

const ComercialApp = {
  state: {
    loading: false,
    loaded: false,
    rawMonths: [],
    year: 0,
    months: [],
    selectedProduct: '',
    sortKey: 'var',
    sortDir: 'desc',
    updatedAt: null,
    charts: {},
    aba: 'resumo',
    velEmp: '',
    velEmpOpen: false,
    velEmpQuery: '',
    velUnidadeIds: null,
    velVendaIds: null,
    velAberto: {},
    velCache: {},
    velGen: 0,
    // 07/12/2026: filtros do Resumo (como no Power BI) e lista de lotes de venda externa
    fCidade: '', fEmpresa: '', fOrigem: '',
    origemLotes: null
  },

  todayParts() {
    const today = new Date();
    return { yNow: today.getFullYear(), mNow: today.getMonth() + 1 };
  },

  availableMonths(year) {
    const { yNow, mNow } = this.todayParts();
    const last = year === yNow ? mNow : 12;
    const out = [];
    for (let m = 1; m <= last; m++) out.push(m);
    return out;
  },

  normalizeMonths(year, months) {
    const allowed = this.availableMonths(year);
    const allow = new Set(allowed);
    const next = (months || []).map((n) => parseInt(n, 10)).filter((m) => allow.has(m));
    const unique = [...new Set(next)].sort((a, b) => a - b);
    if (unique.length) return unique;
    const { yNow, mNow } = this.todayParts();
    return [year === yNow ? mNow : allowed[allowed.length - 1]];
  },

  currentPeriod() {
    const { yNow, mNow } = this.todayParts();
    const yEl = document.getElementById('comercial-year');
    const year = yEl && yEl.value ? parseInt(yEl.value, 10) : (this.state.year || yNow);
    const months = this.normalizeMonths(year, this.state.months.length ? this.state.months : [mNow]);
    return { year, months, maxMonth: months[months.length - 1] };
  },

  periodLabel(months) {
    const list = (months || []).slice().sort((a, b) => a - b);
    if (!list.length) return 'Período';
    if (list.length === 1) return COM_MESES[list[0] - 1];
    if (list.length <= 3) return list.map((m) => COM_MESES[m - 1]).join(', ');
    return `${list.length} meses`;
  },

  ytdLabel(maxMonth) {
    return maxMonth === 1 ? 'jan' : `jan–${COM_MESES[maxMonth - 1]}`;
  },

  fillFilters() {
    const { yNow, mNow } = this.todayParts();
    const yEl = document.getElementById('comercial-year');
    if (yEl && !yEl.options.length) {
      for (let y = yNow; y >= 2017; y--) { // 07/12/2026: histórico desde 2017
        yEl.appendChild(new Option(String(y), String(y)));
      }
      yEl.value = String(yNow);
    }
    if (!this.state.months.length) this.state.months = [mNow];
    const year = yEl && yEl.value ? parseInt(yEl.value, 10) : yNow;
    this.state.year = year;
    this.state.months = this.normalizeMonths(year, this.state.months);
    this.renderMonthFilter();
  },

  monthListHtml() {
    const { year, months } = this.currentPeriod();
    const selected = new Set(this.state.mesesLimpos ? [] : months);
    const allowed = new Set(this.availableMonths(year));
    return COM_MESES.map((short, i) => {
      const m = i + 1;
      const on = selected.has(m);
      const ok = allowed.has(m);
      return `<button type="button" class="com-month-sq${on ? ' is-on' : ''}${ok ? '' : ' is-off'}" ${ok ? '' : 'disabled'} onclick="ComercialApp.toggleMonth(${m}, ${on ? 'false' : 'true'})" title="${COM_MESES_FULL[i]} ${year}">${short}</button>`;
    }).join('');
  },

  renderMonthFilter() {
    const list = document.getElementById('comercial-month-list');
    if (list) list.innerHTML = this.monthListHtml();
    const txt = document.getElementById('comercial-periodo-txt');
    if (txt) txt.textContent = this.periodoTexto();
    this.renderAtivos();
  },

  /** 09/12/2026: texto do botão Período ("dez", "jan–mar", "jan, abr, jul", "5 meses"). */
  periodoTexto() {
    const { year, months } = this.currentPeriod();
    const l = months.slice().sort((a, b) => a - b);
    const disp = this.availableMonths(year);
    if (l.length > 1 && l.length === disp.length) return `Ano até ${COM_MESES[l[l.length - 1] - 1]}`;
    const seguidos = l.every((m, i) => i === 0 || m === l[i - 1] + 1);
    if (l.length > 2 && seguidos) return `${COM_MESES[l[0] - 1]}–${COM_MESES[l[l.length - 1] - 1]}`;
    return this.periodLabel(l);
  },

  /** 09/12/2026: abre/fecha a lista de meses do Período (fecha ao clicar fora). */
  togglePeriodo(abrir) {
    const pop = document.getElementById('comercial-periodo-pop');
    const btn = document.getElementById('comercial-periodo-btn');
    if (!pop) return;
    const on = typeof abrir === 'boolean' ? abrir : pop.hidden;
    pop.hidden = !on;
    if (!on && this.state.mesesLimpos) { this.state.mesesLimpos = false; this.renderMonthFilter(); }
    if (btn) btn.setAttribute('aria-expanded', on ? 'true' : 'false');
    if (on) this.toggleConfig(false);
    this.ligarFecharFora();
  },
  toggleConfig(abrir) {
    const menu = document.getElementById('comercial-config-menu');
    if (!menu) return;
    const on = typeof abrir === 'boolean' ? abrir : menu.hidden;
    menu.hidden = !on;
    if (on) this.togglePeriodo(false);
    this.ligarFecharFora();
  },
  ligarFecharFora() {
    if (this._fecharFora) return;
    this._fecharFora = (ev) => {
      const t = ev.target;
      if (!t || !t.closest) return;
      if (!t.closest('#comercial-month-filter')) {
        const pop = document.getElementById('comercial-periodo-pop');
        if (pop && !pop.hidden) this.togglePeriodo(false);
      }
      if (!t.closest('.com-config')) {
        const menu = document.getElementById('comercial-config-menu');
        if (menu && !menu.hidden) menu.hidden = true;
      }
    };
    document.addEventListener('mousedown', this._fecharFora);
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { this.togglePeriodo(false); this.toggleConfig(false); } });
  },

  /** 09/12/2026: atalhos do Período — último mês, trimestre do último mês, ano até hoje. */
  atalhoPeriodo(tipo) {
    const { year } = this.currentPeriod();
    const disp = this.availableMonths(year);
    const ult = disp[disp.length - 1];
    let meses = [ult];
    if (tipo === 'trim') { const ini = Math.floor((ult - 1) / 3) * 3 + 1; meses = disp.filter((m) => m >= ini && m <= ult); }
    else if (tipo === 'ano') meses = disp.slice();
    this.applyMonths(meses);
    this.togglePeriodo(false);
  },

  /** 09/12/2026: etiquetas dos filtros ativos (com × para tirar cada um) e "Limpar filtros". */
  renderAtivos() {
    const box = document.getElementById('comercial-ativos');
    if (!box) return;
    const st = this.state, esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    if (st.aba === 'velocidade') { box.innerHTML = '<span class="com-chip com-chip--fixo">Toda a história do empreendimento</span><span class="com-dash-dica" style="margin:0">O período e os filtros Cidade, Empresa e Origem não se aplicam à velocidade.</span>'; return; }
    const { year } = this.currentPeriod();
    const chips = [`<span class="com-chip com-chip--fixo">${esc(this.periodoTexto())} · ${year}</span>`];
    const emp = st.fEmpresa ? ((this.opcoesFiltros().empresas.find(([id]) => id === st.fEmpresa) || [])[1] || st.fEmpresa) : '';
    [['fCidade', 'Cidade', st.fCidade], ['fEmpresa', 'Empresa', emp], ['fOrigem', 'Origem', st.fOrigem]].forEach(([campo, rot, val]) => {
      if (val) chips.push(`<span class="com-chip">${rot}: ${esc(val)}<button type="button" aria-label="Tirar o filtro ${rot}" onclick="ComercialApp.setFiltro('${campo}', '')">×</button></span>`);
    });
    if (st.fCidade || st.fEmpresa || st.fOrigem) chips.push(`<button type="button" class="com-link" onclick="ComercialApp.limparFiltros()">Limpar filtros</button>`);
    box.innerHTML = chips.join('');
  },

  applyMonths(months) {
    const { year } = this.currentPeriod();
    this.state.months = this.normalizeMonths(year, months);
    this.renderMonthFilter();
    this.onFilterChange();
  },

  /** 09/12/2026: "Limpar seleção" desmarca os meses na lista; o próximo mês clicado vira o período (o filtro só
   *  muda nesse clique). Fechar a lista sem escolher mantém o período de antes. */
  limparMeses() {
    this.state.mesesLimpos = true;
    const list = document.getElementById('comercial-month-list');
    if (list) list.innerHTML = this.monthListHtml();
  },

  toggleMonth(month, on) {
    if (this.state.mesesLimpos) { this.state.mesesLimpos = false; this.applyMonths([month]); return; }
    const { months } = this.currentPeriod();
    const next = on ? [...months, month] : months.filter((m) => m !== month);
    this.applyMonths(next);
  },

  selectAllMonths() {
    const { year } = this.currentPeriod();
    this.applyMonths(this.availableMonths(year));
  },

  selectNoneMonths() {
    const { yNow, mNow } = this.todayParts();
    const { year } = this.currentPeriod();
    this.applyMonths([year === yNow ? mNow : 1]);
  },

  onYearChange() {
    const yEl = document.getElementById('comercial-year');
    const year = yEl && yEl.value ? parseInt(yEl.value, 10) : this.todayParts().yNow;
    this.state.year = year;
    this.state.months = this.normalizeMonths(year, this.state.months);
    this.renderMonthFilter();
    this.onFilterChange();
  },

  init() {
    this.vigiarCabecalhos();
    this.fillFilters();
    if (this.state.loaded && !this.state.loading) {
      this.updateDashboardUI();
      return;
    }
    if (!this.state.loading) this.fetchData();
  },

  /** 09/12/2026: cabeçalho de tabela nunca cortado (pedido do Marcelo). Depois que uma tabela do dashboard ou da
   *  janela de detalhe é desenhada, mede cada cabeçalho; o que não cabe ganha a largura que precisa (a coluna de
   *  texto, sem largura fixa, cede o espaço). */
  ajustarCabecalhos(raiz) {
    if (!raiz) return;
    raiz.querySelectorAll('table').forEach((t) => {
      if (!t.offsetParent) return;
      const linhas = t.tHead ? t.tHead.rows : [];
      if (linhas.length !== 1) return; // cabeçalho de duas linhas: fica como está
      const cols = t.querySelectorAll('colgroup > col');
      Array.from(linhas[0].cells).forEach((th, i) => {
        if (th.colSpan !== 1) return;
        const falta = th.scrollWidth - th.clientWidth;
        if (falta <= 1) return;
        const larg = th.offsetWidth + falta + 2;
        const alvo = cols.length === linhas[0].cells.length ? cols[i] : th;
        alvo.style.width = larg + 'px';
        alvo.style.minWidth = larg + 'px';
      });
    });
  },
  vigiarCabecalhos() {
    if (this._vigiaCab || typeof MutationObserver === 'undefined') return;
    let pend = false;
    const rodar = () => {
      if (pend) return; pend = true;
      requestAnimationFrame(() => { pend = false; this.ajustarCabecalhos(document.getElementById('tab-dashboard-comercial')); this.ajustarCabecalhos(document.getElementById('ml-det')); });
    };
    const obs = new MutationObserver(rodar);
    const dash = document.getElementById('tab-dashboard-comercial');
    if (dash) obs.observe(dash, { childList: true, subtree: true });
    // a janela de detalhe é criada depois, direto no body
    const ligarDet = () => { const d = document.getElementById('ml-det'); if (d && !d._vigiaCab) { d._vigiaCab = true; obs.observe(d, { childList: true, subtree: true }); rodar(); } };
    new MutationObserver(ligarDet).observe(document.body, { childList: true });
    ligarDet();
    window.addEventListener('resize', rodar);
    this._vigiaCab = obs;
  },

  onFilterChange() {
    if (this.state.loaded && this.hasCachedPeriod()) {
      this.updateDashboardUI();
      return;
    }
    this.fetchData();
  },

  hasCachedPeriod() {
    const { year, maxMonth } = this.currentPeriod();
    const need = [];
    for (let y = year - 1; y <= year; y++) {
      const last = y === year ? maxMonth : 12;
      for (let m = 1; m <= last; m++) need.push(`${y}-${m}`);
    }
    const have = new Set((this.state.rawMonths || []).map((r) => `${r.year}-${r.month}`));
    return need.every((k) => have.has(k));
  },

  setLoading(on) {
    const load = document.getElementById('comercial-loading');
    const content = document.getElementById('comercial-dashboard-content');
    const btn = document.getElementById('comercial-btn-search');
    if (load) load.style.display = on && !this.state.loaded && this.state.aba !== 'velocidade' ? 'flex' : 'none';
    if (content && this.state.loaded && this.state.aba === 'resumo') content.style.display = 'block';
    if (on) this.setLoadProgress(4);
    else this.stopLoadTicker();
    if (btn) {
      btn.disabled = !!on;
      btn.innerHTML = on
        ? '<i data-lucide="loader" class="spin" style="width:15px;"></i> Atualizando'
        : '<i data-lucide="refresh-cw" style="width:15px;"></i> Atualizar';
      if (window.lucide) window.lucide.createIcons();
    }
  },

  setLoadProgress(pct) {
    const bar = document.getElementById('comercial-load-bar');
    if (!bar) return;
    const w = Math.max(2, Math.min(100, Number(pct) || 0));
    bar.style.width = w + '%';
  },

  startLoadTicker() {
    this.stopLoadTicker();
    let pct = 4;
    this._loadCap = Math.max(this._loadCap || 8, 8);
    this.setLoadProgress(pct);
    this._loadTicker = setInterval(() => {
      const cap = this._loadCap || 8;
      if (pct >= cap) return;
      pct = Math.min(cap, pct + Math.max(0.35, (cap - pct) * 0.08));
      this.setLoadProgress(pct);
    }, 280);
  },

  stopLoadTicker() {
    if (this._loadTicker) clearInterval(this._loadTicker);
    this._loadTicker = null;
  },

  hojeIso() {
    try {
      return new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    } catch (e) {
      const d = new Date();
      return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    }
  },

  setLoadText(text) {
    const el = document.getElementById("comercial-load-text");
    if (el && text) el.textContent = text;
  },

  diaDaVenda(c) {
    // 07/12/2026: data da venda = data do contrato (contractDate), o mesmo critério do Power BI; sem ela, a emissão
    return String((c && (c.contractDate || c.issueDate || c.saleDate)) || "").slice(0, 10);
  },

  diaDoDistrato(c) {
    return String((c && (c.cancellationDate || c.cancelDate)) || "").slice(0, 10);
  },

  async paginasSienge(baseUrl) {
    let allResults = [];
    let offset = 0;
    const limit = 200;
    let hasMore = true;
    while (hasMore) {
      const url = baseUrl + "&limit=" + limit + "&offset=" + offset;
      const res = await siengeFetchWithRetry(url).catch(() => ({ results: [] }));
      const results = res.results || [];
      allResults = allResults.concat(results);
      if (results.length < limit) hasMore = false;
      else offset += limit;
    }
    return allResults;
  },

  // Batimento de vendas/distratos no Supabase (comercial_batimento: uma linha por mês com vendas/distratos já em
  // lista; os shards _p<i> sumiram e as linhas _meta/_state ficam de fora). Já vem em ordem de ano/mês.
  async lerBatimento() {
    const D = window.DadosEngenharia;
    if (!D) return [];
    const rows = await D.lerComercialBatimento();
    return rows.sort((a, b) => a.year - b.year || a.month - b.month);
  },

  async buscarDia(hoje) {
    const [vAtivas, vCanceladas, vQuitadas, distratos] = await Promise.all([
      this.paginasSienge("/sales-contracts?situation=2&initialIssueDate=" + hoje + "&finalIssueDate=" + hoje),
      this.paginasSienge("/sales-contracts?situation=3&initialIssueDate=" + hoje + "&finalIssueDate=" + hoje),
      this.paginasSienge("/sales-contracts?situation=4&initialIssueDate=" + hoje + "&finalIssueDate=" + hoje),
      this.paginasSienge("/sales-contracts?situation=3&initialCancelDate=" + hoje + "&finalCancelDate=" + hoje)
    ]);
    const seen = new Set();
    const vendas = [];
    vAtivas.concat(vCanceladas).concat(vQuitadas).forEach((c) => {
      const id = String(c && c.id != null ? c.id : "");
      if (!id || seen.has(id)) return;
      seen.add(id);
      vendas.push(c);
    });
    return { vendas: vendas, distratos: distratos };
  },

  mesclarDia(hoje, live) {
    const p = String(hoje || "").split("-");
    const year = Number(p[0]);
    const month = Number(p[1]);
    const rows = (this.state.rawMonths || []).slice();
    let row = rows.find((r) => r.year === year && r.month === month);
    if (!row) {
      row = { year: year, month: month, vendas: [], distratos: [] };
      rows.push(row);
    }
    const vendas = (row.vendas || []).filter((c) => this.diaDaVenda(c) !== hoje);
    const distratos = (row.distratos || []).filter((c) => this.diaDoDistrato(c) !== hoje);
    const seenV = new Set(vendas.map((c) => String(c.id)));
    (live.vendas || []).forEach((c) => {
      const id = String(c && c.id != null ? c.id : "");
      if (!id || seenV.has(id)) return;
      seenV.add(id);
      vendas.push(c);
    });
    const seenD = new Set(distratos.map((c) => String(c.id)));
    (live.distratos || []).forEach((c) => {
      const id = String(c && c.id != null ? c.id : "");
      if (!id || seenD.has(id)) return;
      seenD.add(id);
      distratos.push(c);
    });
    row.vendas = vendas;
    row.distratos = distratos;
    this.state.rawMonths = rows.sort((a, b) => a.year - b.year || a.month - b.month);
  },

  async fetchData(force) {
    if (this.state.loading) return;
    this.fillFilters();
    const { year, maxMonth } = this.currentPeriod();
    if (!force && this.state.loaded && this.hasCachedPeriod()) {
      this.updateDashboardUI();
      return;
    }

    this.state.loading = true;
    this._loadCap = 8;
    this.setLoading(true);
    this.startLoadTicker();

    try {
      this.setLoadText("Lendo o batimento das 7h…");
      let cloud = [];
      try { cloud = await this.lerBatimento(); } catch (e) { cloud = []; }
      if (cloud.length) {
        this.state.rawMonths = cloud;
        const hoje = this.hojeIso();
        this.setLoadText("Atualizando vendas e distratos de hoje…");
        this._loadCap = 70;
        const live = await this.buscarDia(hoje);
        this.mesclarDia(hoje, live);
        if (this.hasCachedPeriod()) {
          this.state.loaded = true;
          this.state.updatedAt = new Date();
          this.stopLoadTicker();
          this.setLoadProgress(100);
          this.updateDashboardUI();
          return;
        }
        force = false; // 07/12/2026: anos fora do batimento (histórico) seguem abaixo, só os meses que faltam
      }
      this.setLoadText("Buscando vendas e distratos no Sienge…");
      const monthsNeeded = [{ year: year - 2, month: 12 }]; // contrato de janeiro do ano anterior emitido em dezembro
      for (let y = year - 1; y <= year; y++) {
        const last = y === year ? maxMonth : 12;
        for (let m = 1; m <= last; m++) monthsNeeded.push({ year: y, month: m });
      }
      const have = new Set((this.state.rawMonths || []).map((r) => `${r.year}-${r.month}`));
      const monthsToFetch = force ? monthsNeeded : monthsNeeded.filter((m) => !have.has(`${m.year}-${m.month}`));

      const fetchAllPages = (baseUrl) => this.paginasSienge(baseUrl);

      const totalMeses = Math.max(monthsToFetch.length, 1);
      let mesesProntos = 0;
      const { yNow: anoHoje, mNow: mesHoje } = this.todayParts();
      const fechado = (m) => m.year * 12 + m.month < anoHoje * 12 + mesHoje - 1; // mês fechado há mais de um mês: vai para o histórico gravado
      const results = await Promise.all(monthsToFetch.map(async (m) => {
        try {
          if (!force && fechado(m)) { const h = await this.lerHistorico(m); if (h) return h; }
          const firstDay = `${m.year}-${String(m.month).padStart(2, '0')}-01`;
          const lastDayObj = new Date(m.year, m.month, 0);
          const lastDay = `${m.year}-${String(m.month).padStart(2, '0')}-${String(lastDayObj.getDate()).padStart(2, '0')}`;
          const [vAtivas, vCanceladas, vQuitadas, distratos] = await Promise.all([
            fetchAllPages(`/sales-contracts?situation=2&initialIssueDate=${firstDay}&finalIssueDate=${lastDay}`),
            fetchAllPages(`/sales-contracts?situation=3&initialIssueDate=${firstDay}&finalIssueDate=${lastDay}`),
            fetchAllPages(`/sales-contracts?situation=4&initialIssueDate=${firstDay}&finalIssueDate=${lastDay}`),
            fetchAllPages(`/sales-contracts?situation=3&initialCancelDate=${firstDay}&finalCancelDate=${lastDay}`)
          ]);
          const seen = new Set();
          const vendas = [];
          vAtivas.concat(vCanceladas).concat(vQuitadas).forEach((c) => {
            const id = String(c && c.id != null ? c.id : '');
            if (!id || seen.has(id)) return;
            seen.add(id);
            vendas.push(c);
          });
          const row = { year: m.year, month: m.month, vendas, distratos };
          if (fechado(m)) this.gravarHistorico(row);
          return row;
        } finally {
          mesesProntos += 1;
          this._loadCap = Math.min(96, 8 + (mesesProntos / totalMeses) * 88);
        }
      }));

      const byKey = new Map((force ? [] : (this.state.rawMonths || [])).map((r) => [`${r.year}-${r.month}`, r]));
      results.forEach((r) => byKey.set(`${r.year}-${r.month}`, r));
      this.state.rawMonths = [...byKey.values()].sort((a, b) => a.year - b.year || a.month - b.month);
      this.state.loaded = true;
      this.state.updatedAt = new Date();
      this.stopLoadTicker();
      this.setLoadProgress(100);
      this.updateDashboardUI();
    } catch (e) {
      console.error('[ComercialApp] Erro ao buscar dados do dashboard', e);
      alert('Falha ao carregar o Dashboard Comercial: ' + ((e && e.message) || 'erro desconhecido') + '.');
    } finally {
      this.state.loading = false;
      this.setLoading(false);
    }
  },

  /** 07/12/2026: contrato enxuto (só o que o Dashboard Comercial usa) para guardar os meses fechados do histórico. */
  slimHist(c) {
    return {
      id: c.id, number: c.number || '', contractDate: String(c.contractDate || '').slice(0, 10), issueDate: String(c.issueDate || '').slice(0, 10),
      cancellationDate: String(c.cancellationDate || '').slice(0, 10), situation: c.situation || '',
      enterpriseId: c.enterpriseId || '', enterpriseName: c.enterpriseName || '', companyId: c.companyId != null ? c.companyId : '', companyName: c.companyName || '',
      value: Number(c.value) || 0, totalSellingValue: Number(c.totalSellingValue) || 0,
      cancellationReason: c.cancellationReason || '', cancellationPayableBillId: c.cancellationPayableBillId || null, totalCancellationAmount: Number(c.totalCancellationAmount) || 0,
      salesContractUnits: (c.salesContractUnits || []).map((u) => ({ id: u.id, name: u.name || '' })),
      paymentConditions: (c.paymentConditions || []).map((x) => ({ installmentsNumber: Number(x.installmentsNumber) || 0, totalValue: Number(x.totalValue) || 0, totalValueInterest: Number(x.totalValueInterest) || 0, amountPaid: Number(x.amountPaid) || 0 }))
    };
  },
  async lerHistorico(m) {
    const B = window.OrionBanco;
    if (!B || !B.db) return null;
    try {
      const s = await B.getDoc(B.doc(B.db, 'comercial_historico', m.year + '-' + String(m.month).padStart(2, '0')));
      const d = s && s.exists() ? s.data() : null;
      return d && Array.isArray(d.vendas) ? { year: m.year, month: m.month, vendas: d.vendas, distratos: d.distratos || [] } : null;
    } catch (e) { return null; }
  },
  async gravarHistorico(row) {
    const B = window.OrionBanco;
    if (!B || !B.db) return;
    try {
      await B.setDoc(B.doc(B.db, 'comercial_historico', row.year + '-' + String(row.month).padStart(2, '0')),
        { ano: row.year, mes: row.month, gravadoEm: new Date().toISOString(), vendas: row.vendas.map((c) => this.slimHist(c)), distratos: row.distratos.map((c) => this.slimHist(c)) });
    } catch (e) { /* sem gravar: lê do Sienge na próxima vez */ }
  },

  /** 07/12/2026: Reserva dos Ypês IV (14601) vem do MEGA, como no Power BI (lista de contratos do MEGA). */
  async carregarMega() {
    if (this.state.mega || this._lendoMega || !window.OrionStore) return;
    this._lendoMega = true;
    try { const r = await window.OrionStore.ler('comercial_mega_ypes4', null); this.state.mega = (r.itens && r.itens.contratos) || []; this.state.megaInfo = r.itens || {}; this.state.megaVersao = r.versao || 0; }
    catch (e) { this.state.mega = null; }
    this._lendoMega = false;
    this._mesesTr = null;
    if (this.state.loaded) this.updateDashboardUI();
  },
  contratosMega() {
    return (this.state.mega || []).map(([contrato, quadra, lote, status, dtStatus, dtContrato, valor, m2]) => ({
      id: 'MEGA-' + contrato, number: 'MEGA ' + contrato, contractDate: dtContrato, issueDate: dtContrato,
      cancellationDate: status === 'Distratado' ? dtStatus : '', situation: status,
      enterpriseId: '14601', enterpriseName: 'TATUÍ - RESERVA DOS YPÊS IV', companyId: 'MEGA', companyName: 'LOTEADORA YPÊS IV (MEGA)',
      value: Number(valor) || 0, totalSellingValue: Number(valor) || 0, cancellationReason: '', cancellationPayableBillId: null, totalCancellationAmount: 0,
      salesContractUnits: [{ id: 'MEGA-' + quadra + '-' + lote, name: quadra + '-' + lote }], paymentConditions: [], _mega: true, _m2: Number(m2) || 0
    }));
  },

  /** 07/12/2026: contratos que o Power BI tira dos distratos (regularização de área do Reserva Central Parque e ajuste contábil). */
  DISTRATOS_FORA: ['CV63538520', 'CV63548521', '9287', '9288'],

  /** Quadra e lote da unidade do contrato ("F-073" → F | 73), para achar a origem da venda na lista de lotes. */
  quadraLote(c) {
    const u = ((c && (c.salesContractUnits || c.units)) || [])[0] || {};
    const nome = String(u.name || '').trim();
    const i = nome.indexOf('-');
    if (i < 0) return null;
    const q = nome.slice(0, i).trim().toUpperCase();
    const l = nome.slice(i + 1).trim().split(/\s/)[0].replace(/^0+(?=\d)/, '');
    return q && l ? { q, l } : null;
  },
  chaveLote(emp, q, l) { return String(emp || '').trim() + '|' + String(q || '').trim().toUpperCase() + '|' + String(l || '').trim().replace(/^0+(?=\d)/, ''); },
  /** Origem da venda: "Externa" se o lote está na lista de lotes de parceria (Lotes.xlsx do BI), senão "Interna". */
  origemDe(c) {
    const lista = this.state.origemLotes;
    if (!lista) return 'Interna';
    if (!this._mapaOrigem || this._mapaOrigemDe !== lista) {
      this._mapaOrigem = new Map(lista.map((x) => [this.chaveLote(x.emp, x.quadra, x.lote), x.origem || 'Externa']));
      this._mapaOrigemDe = lista;
    }
    const { enterpriseId } = this.resolveEnterprise(c);
    const ql = this.quadraLote(c);
    return (ql && this._mapaOrigem.get(this.chaveLote(enterpriseId, ql.q, ql.l))) || 'Interna';
  },
  empresaDe(c) {
    c = c || {};
    const id = String((c && (c.companyId != null ? c.companyId : c.internalCompanyId)) || '').trim();
    const nome = String((c && c.companyName) || '').trim();
    return { id: id || nome || 'N/D', nome: nome ? (id ? id + ' - ' + nome : nome) : id || 'N/D' };
  },
  async carregarOrigemLotes() {
    if (this.state.origemLotes || this._lendoOrigem || !window.OrionStore) return;
    this._lendoOrigem = true;
    try { const r = await window.OrionStore.ler('comercial_origem_lotes', []); this.state.origemLotes = r.itens || []; }
    catch (e) { this.state.origemLotes = null; }
    this._lendoOrigem = false;
    if (this.state.loaded) this.updateDashboardUI();
  },
  passaFiltros(c) {
    const st = this.state;
    if (st.fCidade && this.cityFromName(this.resolveEnterprise(c).name) !== st.fCidade) return false;
    if (st.fEmpresa && this.empresaDe(c).id !== st.fEmpresa) return false;
    // 10/12/2026: filtro de empreendimento (Integra no celular), pelo nome resolvido do contrato.
    if (st.fEmpreendimento && this.resolveEnterprise(c).name !== st.fEmpreendimento) return false;
    if (st.fOrigem && this.origemDe(c) !== st.fOrigem) return false;
    // 09/12/2026: busca livre (Integra no celular): empreendimento, cidade ou empresa, sem acento. Vazia = sem filtro.
    if (st.fTexto) {
      const f = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
      const nome = this.resolveEnterprise(c).name;
      const alvo = f(nome) + ' | ' + f(this.cityFromName(nome)) + ' | ' + f(this.empresaDe(c).nome);
      if (alvo.indexOf(f(st.fTexto).trim()) < 0) return false;
    }
    return true;
  },
  setFiltro(campo, v) { this.state[campo] = v || ''; this._mesesTr = null; this.updateDashboardUI(); },
  /**
   * 07/12/2026: os meses do batimento/Sienge reorganizados como no Power BI — venda no mês da data do contrato,
   * distrato no mês do cancelamento, sem repetir contrato, sem os contratos que o BI tira e com os filtros do Resumo.
   */
  mesesTratados() {
    const raw = this.state.rawMonths || [], st = this.state;
    const chave = raw.length + '|' + raw.reduce((s, r) => s + (r.vendas || []).length + (r.distratos || []).length, 0) + '|' + st.fCidade + '|' + st.fEmpresa + '|' + (st.fEmpreendimento || '') + '|' + st.fOrigem + '|' + (st.fTexto || '') + '|' + (st.origemLotes ? st.origemLotes.length : -1) + '|' + (st.mega ? st.mega.length : -1);
    if (this._mesesTr && this._mesesTrChave === chave) return this._mesesTr;
    const mapa = new Map(), vistosV = new Set(), vistosD = new Set();
    const linha = (y, m) => { const k = y + '-' + m; if (!mapa.has(k)) mapa.set(k, { year: y, month: m, vendas: [], distratos: [] }); return mapa.get(k); };
    const ym = (d) => { const t = String(d || ''); return /^\d{4}-\d{2}/.test(t) ? [Number(t.slice(0, 4)), Number(t.slice(5, 7))] : null; };
    const fora = new Set(this.DISTRATOS_FORA);
    raw.forEach((r) => {
      (r.vendas || []).forEach((c) => {
        const id = String(c && c.id != null ? c.id : ''); if (!id || vistosV.has(id)) return; vistosV.add(id);
        if (!this.passaFiltros(c)) return;
        const d = ym(this.diaDaVenda(c)) || [r.year, r.month]; linha(d[0], d[1]).vendas.push(c);
      });
      (r.distratos || []).forEach((c) => {
        const id = String(c && c.id != null ? c.id : ''); if (!id || vistosD.has(id)) return; vistosD.add(id);
        if (fora.has(String(c.number || '').replace(/^CT\s*/i, '').trim())) return;
        if (!this.passaFiltros(c)) return;
        const d = ym(this.diaDoDistrato(c)) || [r.year, r.month]; linha(d[0], d[1]).distratos.push(c);
      });
    });
    // Reserva dos Ypês IV (MEGA): venda no mês da data do contrato, distrato no mês do status "Distratado"
    if (st.mega) {
      const temMes = new Set(raw.map((r) => r.year + '-' + r.month));
      this.contratosMega().forEach((c) => {
        if (!this.passaFiltros(c)) return;
        const v = ym(c.contractDate);
        if (v && temMes.has(v[0] + '-' + v[1])) linha(v[0], v[1]).vendas.push(c);
        const d = ym(c.cancellationDate);
        if (d && temMes.has(d[0] + '-' + d[1])) linha(d[0], d[1]).distratos.push(c);
      });
    }
    // mantém os meses do batimento mesmo vazios (para os gráficos)
    raw.forEach((r) => linha(r.year, r.month));
    this._mesesTr = [...mapa.values()].sort((a, b) => a.year - b.year || a.month - b.month);
    this._mesesTrChave = chave;
    return this._mesesTr;
  },
  /** Opções dos filtros Cidade e Empresa, a partir dos contratos lidos. */
  opcoesFiltros() {
    const cid = new Set(), emp = new Map();
    (this.state.rawMonths || []).forEach((r) => (r.vendas || []).concat(r.distratos || []).forEach((c) => { cid.add(this.cityFromName(this.resolveEnterprise(c).name)); const e = this.empresaDe(c); emp.set(e.id, e.nome); }));
    return { cidades: [...cid].filter(Boolean).sort((a, b) => a.localeCompare(b, 'pt-BR')), empresas: [...emp.entries()].sort((a, b) => (Number(a[0]) || 9e9) - (Number(b[0]) || 9e9) || a[1].localeCompare(b[1], 'pt-BR')) };
  },
  renderFiltrosExtra() {
    const box = document.getElementById('comercial-filtros-extra');
    if (!box) return;
    const o = this.opcoesFiltros(), st = this.state;
    const sel = (id, label, itens, atual, todos) => window.MlSelectUnico ? MlSelectUnico.html({ id, label, items: itens, selectedId: atual || '__T', todos: { id: '__T', label: todos }, largura: '100%', semId: true }) : '';
    // 09/12/2026: os três filtros com o mesmo campo (MlSelectUnico); os cadastros (lotes externos, MEGA) foram para a engrenagem
    box.innerHTML = `${sel('com-f-cidade', 'Cidade', o.cidades.map((c) => ({ id: c, label: c })), st.fCidade, 'Todas as cidades')}
      ${sel('com-f-empresa', 'Empresa', o.empresas.map(([id, n]) => ({ id, label: n })), st.fEmpresa, 'Todas as empresas')}
      ${sel('com-f-origem', 'Origem da venda', [{ id: 'Interna', label: 'Interna' }, { id: 'Externa', label: 'Externa' }], st.fOrigem, 'Todas as origens')}`;
    if (window.MlSelectUnico) {
      MlSelectUnico.bind('com-f-cidade', { onSelect: (id) => this.setFiltro('fCidade', id === '__T' ? '' : id) });
      MlSelectUnico.bind('com-f-empresa', { onSelect: (id) => this.setFiltro('fEmpresa', id === '__T' ? '' : id) });
      MlSelectUnico.bind('com-f-origem', { onSelect: (id) => this.setFiltro('fOrigem', id === '__T' ? '' : id) });
    }
    this.renderAtivos();
  },
  limparFiltros() { this.state.fCidade = ''; this.state.fEmpresa = ''; this.state.fOrigem = ''; this._mesesTr = null; this.updateDashboardUI(); },

  contractQty(contract) {
    const units = (contract && (contract.salesContractUnits || contract.units)) || [];
    return units.length > 0 ? units.length : 1;
  },

  contractArea(contract) {
    const units = contract.salesContractUnits || contract.units || [];
    let sum = 0;
    units.forEach((u) => {
      sum += Number(u.privateArea || u.indexedPrivateArea || u.totalArea || u.area || 0);
    });
    if (sum) return sum;
    return Number(contract.totalArea || contract.privateArea || contract.indexedPrivateArea || 0) || 0;
  },

  resolveEnterprise(contract) {
    contract = contract || {};
    const units = (contract && (contract.salesContractUnits || contract.units)) || [];
    const firstUnit = units[0] || {};
    const unitId = String(contract.unitId || firstUnit.id || firstUnit.unitId || '');
    const enterpriseId = String(
      contract.enterpriseId || contract.costCenterId || firstUnit.enterpriseId || firstUnit.costCenterId
      || (unitId.includes('-') ? unitId.split('-')[0] : '')
    );
    let name = enterpriseId || 'N/D';
    if (window.AppState && window.AppState.cachedCostCenters) {
      const cc = window.AppState.cachedCostCenters.find((c) =>
        String(c.id) === enterpriseId || String(c.id) === String(contract.costCenterId)
      );
      if (cc && cc.name) name = cc.name;
    }
    if (firstUnit.enterpriseName) name = firstUnit.enterpriseName;
    if (contract.enterpriseName) name = contract.enterpriseName;
    return { enterpriseId: String(enterpriseId || name), name: String(name).toUpperCase() };
  },

  cityFromName(name) {
    const raw = String(name || '');
    if (raw.includes(' - ')) return raw.split(' - ')[0].trim().toUpperCase();
    return raw.trim().toUpperCase() || 'OUTROS';
  },

  aggregate() {
    const { year, months, maxMonth } = this.currentPeriod();
    const selected = new Set(months);
    const produtos = {};
    const cidades = {};
    const chartSlots = new Map();
    const selectedProd = this.state.selectedProduct || '';
    let vendasPeriodo = 0;
    let distratosPeriodo = 0;
    let vendasPeriodoAnt = 0;
    let distratosPeriodoAnt = 0;
    let vendasAno = 0;
    let distratosAno = 0;
    let vendasAnoAnt = 0;
    let distratosAnoAnt = 0;
    let m2Venda = 0;
    let m2Dist = 0;

    this.mesesTratados().forEach((res) => {
      const inPeriod = res.year === year && selected.has(res.month);
      const inPeriodPrev = res.year === year - 1 && selected.has(res.month);
      const inYear = res.year === year && res.month <= maxMonth;
      const inPrev = res.year === year - 1 && res.month <= maxMonth;
      const inChart = (res.year === year - 1 && res.month >= 1) || (res.year === year && res.month <= maxMonth);

      let vMes = 0;
      let dMes = 0;
      const mesProdutos = {};
      const bumpMes = (name, field, qty, enterpriseId) => {
        if (!mesProdutos[name]) mesProdutos[name] = { id: enterpriseId || '', vendas: 0, distratos: 0 };
        if (enterpriseId && !mesProdutos[name].id) mesProdutos[name].id = enterpriseId;
        mesProdutos[name][field] += qty;
      };
      const ensureProduto = (name, enterpriseId) => {
        if (!produtos[name]) produtos[name] = { id: enterpriseId || '', vendas: 0, distratos: 0, vendasYtd: 0, distratosYtd: 0 };
        if (enterpriseId && !produtos[name].id) produtos[name].id = enterpriseId;
      };

      res.vendas.forEach((v) => {
        const qty = this.contractQty(v);
        const area = this.contractArea(v);
        const { name, enterpriseId } = this.resolveEnterprise(v);
        if (inChart) {
          bumpMes(name, 'vendas', qty, enterpriseId);
          if (!selectedProd || selectedProd === name) vMes += qty;
        }
        if (inPeriod || inYear) {
          ensureProduto(name, enterpriseId);
        }
        if (inPeriod) {
          vendasPeriodo += qty;
          m2Venda += area;
          produtos[name].vendas += qty;
          const city = this.cityFromName(name);
          if (!cidades[city]) cidades[city] = { vendas: 0, distratos: 0 };
          cidades[city].vendas += qty;
        }
        if (inYear) {
          vendasAno += qty;
          produtos[name].vendasYtd += qty;
        }
        if (inPeriodPrev) vendasPeriodoAnt += qty;
        if (inPrev) vendasAnoAnt += qty;
      });

      res.distratos.forEach((d) => {
        const qty = this.contractQty(d);
        const area = this.contractArea(d);
        const { name, enterpriseId } = this.resolveEnterprise(d);
        if (inChart) {
          bumpMes(name, 'distratos', qty, enterpriseId);
          if (!selectedProd || selectedProd === name) dMes += qty;
        }
        if (inPeriod || inYear) {
          ensureProduto(name, enterpriseId);
        }
        if (inPeriod) {
          distratosPeriodo += qty;
          m2Dist += area;
          produtos[name].distratos += qty;
          const city = this.cityFromName(name);
          if (!cidades[city]) cidades[city] = { vendas: 0, distratos: 0 };
          cidades[city].distratos += qty;
        }
        if (inYear) {
          distratosAno += qty;
          produtos[name].distratosYtd += qty;
        }
        if (inPeriodPrev) distratosPeriodoAnt += qty;
        if (inPrev) distratosAnoAnt += qty;
      });

      if (inChart) {
        chartSlots.set(res.year + '-' + res.month, {
          year: res.year,
          month: res.month,
          label: `${COM_MESES[res.month - 1]}/${String(res.year).slice(2)}`,
          vendas: vMes,
          distratos: dMes,
          variacao: vMes - dMes,
          produtos: mesProdutos
        });
      }
    });

    const serie = [];
    const emptySlot = (y, m) => ({
      year: y,
      month: m,
      label: `${COM_MESES[m - 1]}/${String(y).slice(2)}`,
      vendas: 0,
      distratos: 0,
      variacao: 0,
      produtos: {}
    });
    for (let m = 1; m <= 12; m++) serie.push(chartSlots.get((year - 1) + '-' + m) || emptySlot(year - 1, m));
    for (let m = 1; m <= maxMonth; m++) serie.push(chartSlots.get(year + '-' + m) || emptySlot(year, m));

    return {
      year, months, maxMonth, produtos, cidades, serie,
      vendasPeriodo, distratosPeriodo, vendasPeriodoAnt, distratosPeriodoAnt,
      vendasAno, distratosAno, vendasAnoAnt, distratosAnoAnt,
      m2Venda, m2Dist
    };
  },

  fmtInt(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return '0';
    return Math.round(num).toLocaleString('pt-BR');
  },

  fmtPct(val, prev, invert) {
    const diff = val - prev;
    const percent = prev > 0 ? ((diff / prev) * 100).toFixed(1).replace('.', ',') : (diff > 0 ? '100,0' : '0,0');
    const better = invert ? diff < 0 : diff > 0;
    const color = diff === 0 ? '#f37021' : (better ? 'var(--color-success)' : 'var(--color-danger)');
    const sign = diff > 0 ? '+' : '';
    return `<span style="color:${color};font-weight:700;">${sign}${percent}%</span> vs ano ant. (${this.fmtInt(prev)})`;
  },

  prodLabel(id, name) {
    const code = String(id || '').trim();
    const label = String(name || '').trim();
    if (code && label && this.foldCode(code) !== this.foldCode(label)) return code + ' | ' + label;
    return label || code || '—';
  },

  foldCode(s) {
    return String(s || '').replace(/\s+/g, '').toUpperCase();
  },

  prodLabelHtml(id, name) {
    const code = String(id || '').trim();
    const label = String(name || '').trim();
    if (code && label && this.foldCode(code) !== this.foldCode(label)) {
      return `<span class="com-prod-id">${this.esc(code)}</span><span class="com-prod-sep"> | </span>${this.esc(label)}`;
    }
    return this.esc(label || code || '—');
  },

  fmtM2(n) {
    if (!n) return '—';
    return n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  },

  destroyCharts() {
    Object.keys(this.state.charts || {}).forEach((k) => {
      try { this.state.charts[k].destroy(); } catch (e) {}
    });
    this.state.charts = {};
  },

  chartBarLabelsPlugin() {
    return {
      id: 'comBarValueLabels',
      afterDatasetsDraw(chart) {
        const { ctx } = chart;
        chart.data.datasets.forEach((ds, di) => {
          const meta = chart.getDatasetMeta(di);
          if (!meta || meta.hidden || ds.type === 'line') return;
          meta.data.forEach((bar, i) => {
            const val = ds.data[i];
            if (val == null || val === '') return;
            const color = ds.datalabelColor || '#0f172a';
            ctx.save();
            ctx.font = '700 11px Inter, system-ui, sans-serif';
            ctx.fillStyle = color;
            ctx.textAlign = 'center';
            ctx.textBaseline = val >= 0 ? 'bottom' : 'top';
            const text = Number.isFinite(Number(val))
              ? Math.round(Number(val)).toLocaleString('pt-BR')
              : String(val);
            ctx.fillText(text, bar.x, val >= 0 ? bar.y - 4 : bar.y + 12);
            ctx.restore();
          });
        });
      }
    };
  },

  chartYearAxisPlugin(serie) {
    return {
      id: 'comYearAxis',
      afterDraw(chart) {
        const rows = serie || [];
        if (!rows.length) return;
        const xScale = chart.scales.x;
        if (!xScale) return;
        const groups = {};
        rows.forEach((s, i) => {
          if (!groups[s.year]) groups[s.year] = { min: i, max: i };
          groups[s.year].max = i;
        });
        const { ctx, chartArea } = chart;
        ctx.save();
        ctx.fillStyle = '#334155';
        ctx.font = '700 12px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        Object.keys(groups).forEach((year) => {
          const g = groups[year];
          const left = xScale.getPixelForValue(g.min);
          const right = xScale.getPixelForValue(g.max);
          ctx.fillText(String(year), (left + right) / 2, chartArea.bottom + 22);
        });
        ctx.restore();
      }
    };
  },

  renderCharts(agg) {
    if (typeof Chart === 'undefined') return;
    this.destroyCharts();

    const serie = agg.serie || [];
    const labels = serie.map((s) => COM_MESES[s.month - 1]);
    const vars = serie.map((s) => s.variacao);
    const vendaColor = '#1e3a8a';
    const distColor = '#ef4444';
    const varColor = '#1b8253';
    const chartOpts = {
      responsive: true,
      maintainAspectRatio: false,
      clip: false,
      interaction: { mode: 'index', intersect: false },
      layout: { padding: { top: 18, bottom: 28 } },
      plugins: {
        legend: {
          position: 'right',
          labels: { boxWidth: 10, usePointStyle: true, pointStyle: 'circle', padding: 16, color: '#334155' }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { maxRotation: 0, autoSkip: false, color: '#64748b', font: { size: 11 } }
        },
        y: {
          beginAtZero: true,
          grace: '18%',
          display: false
        }
      }
    };
    const vd = document.getElementById('comercial-chart-vd');
    const vr = document.getElementById('comercial-chart-var');
    // 09/12/2026: clique numa barra abre o detalhe do mês (produtos → contratos → ficha do cliente)
    const clique = {
      onClick: (evt, els, chart) => {
        const hit = chart.getElementsAtEventForMode(evt, 'index', { intersect: false }, true)[0];
        const s = hit ? serie[hit.index] : null;
        if (s && typeof this.detMes === 'function') this.detMes(s.year, s.month);
      },
      onHover: (evt, els) => { if (evt && evt.native && evt.native.target) evt.native.target.style.cursor = els && els.length ? 'pointer' : 'default'; }
    };
    if (vd) {
      this.state.charts.vd = new Chart(vd, {
        type: 'bar',
        plugins: [this.chartBarLabelsPlugin(), this.chartYearAxisPlugin(serie)],
        data: {
          labels,
          datasets: [
            {
              label: 'Vendas',
              data: serie.map((s) => s.vendas),
              backgroundColor: vendaColor,
              borderRadius: 0,
              borderSkipped: false,
              maxBarThickness: 34,
              datalabelColor: vendaColor
            },
            {
              label: 'Distratos',
              data: serie.map((s) => s.distratos),
              backgroundColor: distColor,
              borderRadius: 0,
              borderSkipped: false,
              maxBarThickness: 34,
              datalabelColor: distColor
            }
          ]
        },
        options: Object.assign({}, chartOpts, clique, {
          datasets: { bar: { categoryPercentage: 0.72, barPercentage: 0.86 } },
          plugins: Object.assign({}, chartOpts.plugins, {
            tooltip: this.tipMesSimples(serie)
          })
        })
      });
    }
    if (vr) {
      this.state.charts.vr = new Chart(vr, {
        type: 'bar',
        plugins: [this.chartBarLabelsPlugin(), this.chartYearAxisPlugin(serie)],
        data: {
          labels,
          datasets: [{
            label: 'Variação',
            data: vars,
            backgroundColor: varColor,
            borderRadius: 0,
            borderSkipped: false,
            maxBarThickness: 42,
            datalabelColor: varColor
          }]
        },
        options: Object.assign({}, chartOpts, clique, {
          plugins: {
            legend: { display: false },
            tooltip: this.tipMesSimples(serie)
          }
        })
      });
    }
    const filterEl = document.getElementById('comercial-chart-filter');
    if (filterEl) {
      filterEl.innerHTML = this.state.selectedProduct
        ? `<span class="com-chart-chip">${this.esc(this.state.selectedProduct)} <button type="button" onclick="ComercialApp.selectProduct('')" title="Limpar filtro">×</button></span>`
        : '';
    }
  },

  /** 09/12/2026: no Resumo, um gráfico por vez (Vendas × distratos ou Saldo), lado a lado com a tabela por produto. */
  setGrafResumo(g) {
    this.state.grafResumo = g === 'var' ? 'var' : 'vd';
    const on = this.state.grafResumo;
    document.querySelectorAll('#comercial-dashboard-content .com-seg button').forEach((b) => b.classList.toggle('is-on', b.getAttribute('data-graf') === on));
    document.querySelectorAll('#comercial-dashboard-content .com-dash-chartbox[data-graf]').forEach((b) => { b.hidden = b.getAttribute('data-graf') !== on; });
    const t = document.getElementById('comercial-graf-titulo');
    if (t) t.textContent = on === 'var' ? 'Saldo (vendas − distratos)' : 'Vendas × Distratos';
    const ch = this.state.charts && this.state.charts[on === 'var' ? 'vr' : 'vd'];
    if (ch) ch.resize();
  },

  esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  },

  /** 09/12/2026: dica de uma linha ao passar o mouse (o quadro grande com os empreendimentos saiu; o clique abre o detalhe do mês). */
  tipMesSimples(serie) {
    return {
      enabled: true,
      displayColors: false,
      backgroundColor: 'rgba(15, 23, 42, 0.92)',
      padding: 8,
      titleFont: { size: 12, weight: '600' },
      bodyFont: { size: 11 },
      filter: (item) => item.datasetIndex === 0,
      callbacks: {
        title: (items) => {
          const p = items && items.length ? (serie || [])[items[0].dataIndex] : null;
          if (!p) return '';
          return COM_MESES_FULL[p.month - 1].slice(0, 3).toLowerCase() + '/' + p.year + ': ' + this.fmtInt(p.vendas) + ' vendas · ' + this.fmtInt(p.distratos) + ' distratos · saldo ' + this.fmtInt(p.variacao);
        },
        label: () => 'Clique para ver os produtos'
      }
    };
  },

  paintMonthTip(context, serie, kind) {
    const isVar = kind === 'var';
    const tip = document.getElementById(isVar ? 'comercial-chart-var-tip' : 'comercial-chart-tip');
    const other = document.getElementById(isVar ? 'comercial-chart-tip' : 'comercial-chart-var-tip');
    if (!tip) return;
    const tooltip = context && context.tooltip;
    if (!tooltip || !tooltip.opacity || !tooltip.dataPoints || !tooltip.dataPoints.length) {
      tip.hidden = true;
      return;
    }
    if (other) other.hidden = true;
    const idx = tooltip.dataPoints[0].dataIndex;
    const point = (serie || [])[idx];
    if (!point) { tip.hidden = true; return; }
    const rows = Object.keys(point.produtos || {}).map((name) => {
      const d = point.produtos[name];
      return { name, id: d.id || '', v: d.vendas || 0, d: d.distratos || 0, var: (d.vendas || 0) - (d.distratos || 0) };
    }).filter((r) => r.v || r.d).sort((a, b) => (b.v - b.d) - (a.v - a.d));
    const top = rows.slice(0, 8);
    const extra = rows.length - top.length;
    const mesNome = COM_MESES_FULL[point.month - 1] + ' ' + point.year;
    const varCls = point.variacao > 0 ? 'com-tip-pos' : (point.variacao < 0 ? 'com-tip-neg' : 'com-tip-zero');
    tip.innerHTML = isVar ? `
      <div class="com-chart-tip-head">
        <strong>${this.esc(mesNome)}</strong>
        <span>variação <em class="${varCls}">${this.fmtInt(point.variacao)}</em></span>
      </div>
      ${top.length ? `<table>
        <thead><tr><th>Empreendimento</th><th>Variação</th></tr></thead>
        <tbody>
          ${top.map((r) => `<tr>
            <td>${this.esc(this.prodLabel(r.id, r.name))}</td>
            <td class="${r.var > 0 ? 'com-tip-pos' : (r.var < 0 ? 'com-tip-neg' : 'com-tip-zero')}">${this.fmtInt(r.var)}</td>
          </tr>`).join('')}
        </tbody>
      </table>` : '<div class="com-chart-tip-empty">Sem movimento neste mês</div>'}
      ${extra > 0 ? `<div class="com-chart-tip-more">+ ${this.fmtInt(extra)} empreendimento(s)</div>` : ''}
    ` : `
      <div class="com-chart-tip-head">
        <strong>${this.esc(mesNome)}</strong>
        <span><em class="com-tip-v">${this.fmtInt(point.vendas)}</em> vendas · <em class="com-tip-d">${this.fmtInt(point.distratos)}</em> distratos · saldo ${this.fmtInt(point.variacao)}</span>
      </div>
      ${top.length ? `<table>
        <thead><tr><th>Empreendimento</th><th>Vendas</th><th>Distratos</th><th>Saldo</th></tr></thead>
        <tbody>
          ${top.map((r) => `<tr>
            <td>${this.esc(this.prodLabel(r.id, r.name))}</td>
            <td class="com-tip-v">${this.fmtInt(r.v)}</td>
            <td class="com-tip-d">${this.fmtInt(r.d)}</td>
            <td class="${r.var > 0 ? 'com-tip-pos' : (r.var < 0 ? 'com-tip-neg' : 'com-tip-zero')}">${this.fmtInt(r.var)}</td>
          </tr>`).join('')}
        </tbody>
      </table>` : '<div class="com-chart-tip-empty">Sem movimento neste mês</div>'}
      ${extra > 0 ? `<div class="com-chart-tip-more">+ ${this.fmtInt(extra)} empreendimento(s)</div>` : ''}
    `;
    const box = tip.parentElement;
    const caretX = tooltip.caretX || 0;
    const caretY = tooltip.caretY || 0;
    tip.hidden = false;
    const tw = tip.offsetWidth || 280;
    const th = tip.offsetHeight || 120;
    const maxW = box ? box.clientWidth : 400;
    const maxH = box ? box.clientHeight : 380;
    tip.style.left = Math.max(8, Math.min(caretX + 14, maxW - tw - 8)) + 'px';
    tip.style.top = Math.max(8, Math.min(caretY - 10, maxH - th - 8)) + 'px';
  },

  fmtRel(vendas, distratos) {
    const rel = distratos > 0 ? (vendas / distratos) : vendas;
    return rel.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  },

  updateDashboardUI() {
    const agg = this.aggregate();
    const monthsCount = Math.max(1, agg.maxMonth);
    const saldo = agg.vendasPeriodo - agg.distratosPeriodo;
    const saldoAnt = agg.vendasPeriodoAnt - agg.distratosPeriodoAnt;
    const saldoYtd = agg.vendasAno - agg.distratosAno;
    const saldoYtdAnt = agg.vendasAnoAnt - agg.distratosAnoAnt;
    const periodLbl = this.periodLabel(agg.months);
    const ytdLbl = this.ytdLabel(agg.maxMonth);

    const set = (id, html) => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = html;
    };

    ['kpi-vendas-period-lbl', 'kpi-distratos-period-lbl', 'kpi-variacao-period-lbl']
      .forEach((id) => set(id, periodLbl));
    ['kpi-vendas-ytd-lbl', 'kpi-distratos-ytd-lbl', 'kpi-variacao-ytd-lbl']
      .forEach((id) => set(id, `Acum. ${ytdLbl}`));

    set('kpi-vendas', this.fmtInt(agg.vendasPeriodo));
    set('kpi-vendas-comp', this.fmtPct(agg.vendasPeriodo, agg.vendasPeriodoAnt, false));
    set('kpi-vendas-ytd', this.fmtInt(agg.vendasAno));
    set('kpi-vendas-ytd-comp', this.fmtPct(agg.vendasAno, agg.vendasAnoAnt, false));
    set('kpi-vendas-avg', `média mensal ${agg.year}: ${this.fmtInt(Math.round(agg.vendasAno / monthsCount))}`);
    set('kpi-distratos', this.fmtInt(agg.distratosPeriodo));
    set('kpi-distratos-comp', this.fmtPct(agg.distratosPeriodo, agg.distratosPeriodoAnt, true));
    set('kpi-distratos-ytd', this.fmtInt(agg.distratosAno));
    set('kpi-distratos-ytd-comp', this.fmtPct(agg.distratosAno, agg.distratosAnoAnt, true));
    set('kpi-distratos-avg', `média mensal ${agg.year}: ${this.fmtInt(Math.round(agg.distratosAno / monthsCount))}`);
    set('kpi-variacao', this.fmtInt(saldo));
    set('kpi-variacao-comp', this.fmtPct(saldo, saldoAnt, false));
    set('kpi-variacao-ytd', this.fmtInt(saldoYtd));
    set('kpi-variacao-ytd-comp', this.fmtPct(saldoYtd, saldoYtdAnt, false));

    // 07/12/2026: vendas por distrato (nº de vendas para cada distrato), como no Power BI
    const rel = (v, d) => (d > 0 ? v / d : v), fr = (x) => x.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    ['kpi-rel-period-lbl'].forEach((id) => set(id, periodLbl));
    set('kpi-rel-ytd-lbl', `Acum. ${ytdLbl}`);
    set('kpi-rel', fr(rel(agg.vendasPeriodo, agg.distratosPeriodo)));
    set('kpi-rel-comp', `ano ant.: <b>${fr(rel(agg.vendasPeriodoAnt, agg.distratosPeriodoAnt))}</b>`);
    set('kpi-rel-ytd', fr(rel(agg.vendasAno, agg.distratosAno)));
    set('kpi-rel-ytd-comp', `ano ant.: <b>${fr(rel(agg.vendasAnoAnt, agg.distratosAnoAnt))}</b>`);
    // 21/12/2026: cada bloco monta sozinho; um que falhe não apaga os outros nem vira "falha no Sienge".
    this.blocoSeguro('Filtros', () => this.renderFiltrosExtra(), 'comercial-filtros-extra');
    if (!this.state.origemLotes) this.carregarOrigemLotes();
    if (!this.state.mega) this.carregarMega();
    set('comercial-produto-period', this.state.acum ? 'acum. ' + ytdLbl + ' · ' + agg.year : periodLbl + ' · ' + agg.year);
    set('com-resumo-botoes', this.acumSeg());
    this.aplicarAcum();
    if (this.state.aba === 'resumo') this.blocoSeguro('Botões da aba', () => this.moverBotoes());
    this.blocoSeguro('Por produto', () => this.renderProdutoTable(agg), 'comercial-table-body');

    const upd = document.getElementById('comercial-updated');
    if (upd && this.state.updatedAt) {
      upd.textContent = 'atualizado ' + this.state.updatedAt.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
    }

    this.esconderContextoCliente();
    const content = document.getElementById('comercial-dashboard-content');
    if (content) content.style.display = this.state.aba === 'resumo' ? 'block' : 'none';
    if (this.state.aba === 'velocidade') this.blocoSeguro('Velocidade de vendas', () => this.renderVelocidade());
    else if (this.ABAS_EXTRA && this.ABAS_EXTRA.includes(this.state.aba)) this.blocoSeguro('Aba ' + this.state.aba, () => this.renderExtra());
    else this.blocoSeguro('Gráfico Vendas × Distratos', () => this.renderCharts(agg));
    if (window.lucide) window.lucide.createIcons();
    this.avisarBlocosComErro();
  },

  /** 21/12/2026: roda um bloco da tela; se falhar, registra o erro com o nome do bloco e mostra aviso no lugar. */
  blocoSeguro(nome, fn, elId) {
    try { fn(); }
    catch (e) {
      console.error('[ComercialApp] Bloco "' + nome + '" não montou', e);
      this._blocosErro = this._blocosErro || [];
      this._blocosErro.push(nome + ': ' + ((e && e.message) || e));
      const el = elId && document.getElementById(elId);
      if (el) el.innerHTML = el.tagName === 'TBODY'
        ? '<tr><td colspan="5" style="text-align:center;padding:16px;color:#b45309;">Não foi possível montar este bloco.</td></tr>'
        : '<p style="color:#b45309;font-size:0.8rem;margin:6px 0;">Não foi possível montar este bloco.</p>';
    }
  },
  avisarBlocosComErro() {
    const erros = this._blocosErro || [];
    this._blocosErro = [];
    if (!erros.length) return;
    const msg = erros.join(' | ');
    if (this._ultimoAvisoBloco === msg) return;
    this._ultimoAvisoBloco = msg;
    alert('Erro ao montar o Dashboard Comercial (os dados do Sienge foram lidos):\n' + msg);
  },

  /** 09/12/2026: botão "dez | Acumulado jan–dez" (um só para o dashboard): os cartões mostram uma coluna só e a
   *  tabela Por produto mostra só o período escolhido. Os números são os mesmos; muda só o que aparece. */
  acumSeg() {
    const { months, maxMonth } = this.currentPeriod();
    return this.segHtml('setAcum', [['per', this.periodLabel(months)], ['acum', 'Acumulado ' + this.ytdLabel(maxMonth)]], this.state.acum ? 'acum' : 'per');
  },
  setAcum(k) {
    this.state.acum = k === 'acum';
    this.aplicarAcum();
    if (!this.state.loaded) return;
    if (this.state.aba === 'resumo') this.updateDashboardUI();
    else if (this.ABAS_EXTRA && this.ABAS_EXTRA.includes(this.state.aba)) this.renderExtra();
  },
  aplicarAcum() {
    const d = document.querySelector('#tab-dashboard-comercial .com-dash');
    if (d) d.classList.toggle('is-acum', !!this.state.acum);
  },
  /** 09/12/2026: os botões da aba ("mês | Acumulado", "Visão geral | …") ficam na linha das abas, à direita;
   *  sem espaço, descem para a linha de baixo (nunca ficam por cima das abas). */
  moverBotoes() {
    const slot = document.getElementById('com-aba-botoes');
    if (!slot) return;
    const aba = this.state.aba;
    const el = aba === 'resumo' ? document.getElementById('com-resumo-botoes')
      : (this.ABAS_EXTRA || []).includes(aba) ? document.querySelector('#comercial-aba-extra > .com-visao') : null;
    slot.innerHTML = el ? el.innerHTML : '';
    if (el) { if (el.id) el.hidden = true; else el.remove(); }
  },

  sortValue(row, key) {
    if (key === 'name') {
      const id = Number(String(row.id || '').replace(/\D/g, ''));
      if (Number.isFinite(id) && id > 0) return id;
      return row.name;
    }
    if (key === 'vendas') return row.v;
    if (key === 'distratos') return row.d;
    if (key === 'var') return row.v - row.d;
    if (key === 'vendasYtd') return row.vy;
    if (key === 'distratosYtd') return row.dy;
    if (key === 'varYtd') return row.vy - row.dy;
    return row.v - row.d;
  },

  sortProdutos(key) {
    if (this.state.sortKey === key) {
      this.state.sortDir = this.state.sortDir === 'desc' ? 'asc' : 'desc';
    } else {
      this.state.sortKey = key;
      this.state.sortDir = key === 'name' ? 'asc' : 'desc';
    }
    if (this.state.loaded) this.renderProdutoTable(this.aggregate());
  },

  selectProduct(name) {
    const next = String(name || '');
    this.state.selectedProduct = this.state.selectedProduct === next ? '' : next;
    if (this.state.loaded) this.updateDashboardUI();
  },

  thSort(key, label, cls, rowspan) {
    const on = this.state.sortKey === key;
    const dir = on ? (this.state.sortDir === 'asc' ? ' is-asc' : ' is-desc') : '';
    return `<th ${rowspan ? 'rowspan="2"' : ''} class="${cls} com-th-sort${on ? ' is-sorted' : ''}${dir}" onclick="ComercialApp.sortProdutos('${key}')" title="Ordenar por ${label}"><span class="com-th-label">${label}</span><i data-lucide="chevrons-up-down" class="com-sort-ico" style="width:11px;height:11px;vertical-align:middle;"></i></th>`;
  },

  renderProdutoTable(agg) {
    const thead = document.getElementById('comercial-table-head');
    const tbody = document.getElementById('comercial-table-body');
    // 09/12/2026: uma coluna de cada (período ou acumulado, pelo botão "dez | Acumulado")
    const acum = !!this.state.acum;
    if (/Ytd$/.test(this.state.sortKey || '')) this.state.sortKey = this.state.sortKey.replace(/Ytd$/, '');
    if (thead) {
      thead.innerHTML = `
        <tr>
          ${this.thSort('name', 'Produto', 'com-th-prod')}
          ${this.thSort('vendas', 'Vendas', 'com-th-venda')}
          ${this.thSort('distratos', 'Distratos', 'com-th-dist')}
          ${this.thSort('var', 'Saldo', 'com-th-var')}
          <th class="com-th-lupa" aria-label="Detalhe"></th>
        </tr>`;
    }
    if (!tbody) return;
    const rows = Object.keys(agg.produtos || {}).map((name) => {
      const d = agg.produtos[name];
      return {
        name,
        id: d.id || '',
        v: (acum ? d.vendasYtd : d.vendas) || 0,
        d: (acum ? d.distratosYtd : d.distratos) || 0
      };
    });
    const dir = this.state.sortDir === 'asc' ? 1 : -1;
    const key = this.state.sortKey || 'var';
    rows.sort((a, b) => {
      const va = this.sortValue(a, key);
      const vb = this.sortValue(b, key);
      if (typeof va === 'string' || typeof vb === 'string') {
        return String(va).localeCompare(String(vb), 'pt-BR') * dir;
      }
      return (va - vb) * dir;
    });
    const num = (n, kind) => {
      const cls = kind === 'venda' ? 'com-num com-num--venda'
        : kind === 'distrato' ? 'com-num com-num--distrato'
        : (n > 0 ? 'com-num com-num--var' : (n < 0 ? 'com-num com-num--var-neg' : 'com-num com-num--var-zero'));
      return `<td class="${cls}">${this.fmtInt(n)}</td>`;
    };
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:20px;color:#64748b;">Nenhum dado no período.</td></tr>';
      if (window.lucide) window.lucide.createIcons();
      return;
    }
    let totV = 0, totD = 0;
    rows.forEach((r) => { totV += r.v; totD += r.d; });
    const selected = this.state.selectedProduct || '';
    // 09/12/2026: o Resumo mostra os 6 primeiros (na ordem escolhida) e soma o resto em "Outros"; "Ver todos" abre o detalhe
    const MAX = 6;
    let vis = rows.slice(0, MAX);
    const sel = selected && rows.findIndex((r) => r.name === selected) >= MAX ? rows.find((r) => r.name === selected) : null;
    if (sel) vis = vis.slice(0, MAX - 1).concat(sel);
    const resto = rows.filter((r) => !vis.includes(r));
    const lupa = (r) => `<td class="com-td-lupa"><button type="button" class="ml-det-lupa" title="Detalhe de ${this.esc(this.prodLabel(r.id, r.name))}: meses e contratos" aria-label="Detalhe do produto" onclick="event.stopPropagation(); ComercialApp.detProduto(${this.esc(JSON.stringify(r.name))}, ${this.esc(JSON.stringify(String(r.id || '')))})"><i data-lucide="search"></i></button></td>`;
    tbody.innerHTML = vis.map((r, i) => {
      const on = selected === r.name;
      return `<tr class="com-prod-row${i % 2 ? ' is-alt' : ''}${on ? ' is-selected' : ''}" onclick="ComercialApp.selectProduct(${this.esc(JSON.stringify(r.name))})">
        <td class="com-prod-name" title="${this.esc(this.prodLabel(r.id, r.name))}">${this.prodLabelHtml(r.id, r.name)}</td>
        ${num(r.v, 'venda')}${num(r.d, 'distrato')}${num(r.v - r.d, 'var')}${lupa(r)}
      </tr>`;
    }).join('') + (resto.length ? (() => {
      const o = resto.reduce((acc, r) => ({ v: acc.v + r.v, d: acc.d + r.d }), { v: 0, d: 0 });
      return `<tr class="com-prod-row com-prod-outros" onclick="ComercialApp.detTodosProdutos()" title="Ver todos os produtos">
        <td class="com-prod-name">Outros (${resto.length})</td>
        ${num(o.v, 'venda')}${num(o.d, 'distrato')}${num(o.v - o.d, 'var')}<td class="com-td-lupa"></td>
      </tr>`;
    })() : '') + `<tr class="com-dash-total">
        <td class="com-prod-name">Total</td>
        ${num(totV, 'venda')}${num(totD, 'distrato')}${num(totV - totD, 'var')}<td></td>
      </tr>`;
    if (window.lucide) window.lucide.createIcons();
  },

  /** 09/12/2026: a barra "Título … | unidade" da Ficha do cliente não pode ficar ao lado do nome do dashboard. */
  esconderContextoCliente() {
    const bar = document.getElementById('client-context-bar');
    if (bar) bar.style.display = 'none';
    const sub = document.getElementById('ctx-subjudice-alert');
    if (sub) sub.innerHTML = '';
  },

  setAba(id) {
    this.esconderContextoCliente();
    const slotB = document.getElementById('com-aba-botoes');
    if (slotB) slotB.innerHTML = '';
    // 07/12/2026: abas Vendas, Distratos e Estoque (comercial-abas.js) usam o mesmo período e filtros do Resumo
    const extras = this.ABAS_EXTRA || [];
    this.state.aba = id === 'velocidade' || extras.includes(id) ? id : 'resumo';
    document.querySelectorAll('#comercial-abas .ml-tab').forEach((btn) => {
      const on = btn.getAttribute('data-aba') === this.state.aba;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const resumo = document.getElementById('comercial-dashboard-content');
    const vel = document.getElementById('comercial-velocidade');
    const head = document.querySelector('#tab-dashboard-comercial .com-dash-head');
    const load = document.getElementById('comercial-loading');
    const naVel = this.state.aba === 'velocidade';
    // 09/12/2026: a barra de filtros fica na Velocidade também; no lugar do período e dos filtros entra o empreendimento
    if (head) head.hidden = false;
    const barra = document.querySelector('#tab-dashboard-comercial .com-barra');
    if (barra) barra.classList.toggle('is-vel', naVel);
    this.renderAtivos();
    if (load) load.style.display = !naVel && this.state.loading && !this.state.loaded ? 'flex' : 'none';
    const naExtra = extras.includes(this.state.aba);
    const extra = document.getElementById('comercial-aba-extra');
    if (resumo) resumo.style.display = this.state.aba === 'resumo' && this.state.loaded ? 'block' : 'none';
    if (extra) extra.hidden = !naExtra;
    if (vel) vel.hidden = !naVel;
    if (naVel) this.abrirVelocidade();
    else if (naExtra) this.renderExtra();
    else if (this.state.loaded) this.renderCharts(this.aggregate());
    if (window.lucide) window.lucide.createIcons();
  },

  idsEstoqueLocal() {
    const unidades = new Set();
    const vendas = new Set();
    const marcar = (lista) => {
      (lista || []).forEach((u) => {
        const id = String((u && (u.enterpriseId || u.costCenterId)) || "");
        if (!id) return;
        unidades.add(id);
        const stock = String(u.commercialStock || "").toUpperCase();
        if (stock === "V" || stock === "O" || u.contractId || u.contractNumber || u.quitado) vendas.add(id);
      });
    };
    const E = window.EstoqueComercialApp;
    marcar(E && E.state && E.state.units);
    try {
      const raw = JSON.parse(localStorage.getItem("crm_estoque_posicao_v1") || "null");
      marcar(raw && (raw.units || (raw.data && raw.data.units)));
    } catch (e) {}
    return { unidades, vendas };
  },

  prepararListaVel() {
    if (this.state.velVendaIds && this.state.velVendaIds.size) return;
    const local = this.idsEstoqueLocal();
    if (local.vendas.size) {
      this.state.velUnidadeIds = local.unidades;
      this.state.velVendaIds = local.vendas;
      this.state.velListaAmpla = false;
      return;
    }
    if (local.unidades.size) {
      this.state.velUnidadeIds = local.unidades;
      this.state.velVendaIds = local.unidades;
      this.state.velListaAmpla = true;
      return;
    }
    const base = this.empreendimentosBase().map((c) => String(c.id));
    if (!base.length) return;
    this.state.velUnidadeIds = new Set(base);
    this.state.velVendaIds = new Set(base);
    this.state.velListaAmpla = true;
  },

  abrirVelocidade() {
    this.prepararListaVel();
    this.aplicarEmpDoResumo();
    this.renderVelocidade();
    if (this.state.velEmp) this.carregarVelocidade(this.state.velEmp);
    this.carregarIdsUnidade();
    this.carregarResumoUn();
  },

  /** 07/12/2026: unidades e vendidas por obra, da Posição de estoque gravada (para o filtro mostrar só obras com vendas). */
  async carregarResumoUn() {
    if (this.state.velResumoUn || this._lendoResumoUn || !window.DadosEngenharia) return;
    this._lendoResumoUn = true;
    const resumo = {};
    try {
      const snap = await window.DadosEngenharia.lerEstoqueDocs({ semControle: true });
      snap.forEach((d) => {
        const data = d.data() || {};
        if (d.id === '_meta' || !data.enterpriseId || !Array.isArray(data.units)) return;
        const id = String(data.enterpriseId);
        const rs = resumo[id] || (resumo[id] = { u: 0, v: 0, nome: String(data.enterpriseName || '') });
        rs.u += data.units.length;
        rs.v += data.units.filter((u) => String((u && u.commercialStock) || '').toUpperCase() === 'V' || !!(u && (u.contractId || u.contractNumber || u.quitado))).length;
      });
    } catch (e) {}
    this._lendoResumoUn = false;
    if (!Object.keys(resumo).length) return;
    this.state.velResumoUn = resumo;
    this._estoqueDocs = null;
    if (this.state.velEmp && !this.empreendimentosVel().some((e) => e.id === String(this.state.velEmp))) this.state.velEmp = '';
    if (this.state.aba === 'velocidade') this.renderVelocidade();
  },

  aplicarEmpDoResumo() {
    if (this.state.velEmp || !this.state.selectedProduct) return;
    const alvo = String(this.state.selectedProduct).toUpperCase();
    const hit = this.empreendimentosVel().find((e) => e.label.endsWith(alvo) || e.label.indexOf(' - ' + alvo) >= 0);
    if (hit) this.state.velEmp = hit.id;
  },

  atualizarAba() {
    if (this.state.aba === 'velocidade') {
      if (this.state.velEmp) { delete this.state.velCache[this.state.velEmp]; this.carregarVelocidade(this.state.velEmp); }
      return;
    }
    this.fetchData(true);
  },

  setVelEmp(id) {
    this.state.velEmp = String(id || '');
    this.state.velAberto = {};
    this.renderVelocidade();
    if (this.state.velEmp) this.carregarVelocidade(this.state.velEmp);
  },

  bindVelEmp() {
    if (!window.MlEmpresaFilter) return;
    const self = this;
    MlEmpresaFilter.bind('com-vel-emp', {
      toggleOpen() {
        self.state.velEmpOpen = !self.state.velEmpOpen;
        if (self.state.velEmpOpen) self.state.velEmpQuery = '';
        self.renderVelocidade();
      },
      close() {
        self.state.velEmpOpen = false;
        self.renderVelocidade();
      },
      setQuery(q) {
        self.state.velEmpQuery = q || '';
        self.renderVelocidade();
      },
      toggleId(id, on) {
        if (!on) return;
        self.state.velEmpOpen = false;
        self.state.velEmpQuery = '';
        self.setVelEmp(id);
      }
    });
  },

  async carregarIdsUnidade() {
    if (this._velUnidadeLoading) return;
    if (this.state.velUnidadeIds && this.state.velUnidadeIds.size) return;
    this._velUnidadeLoading = true;
    const ids = new Set();
    const porUnidade = (lista) => {
      (lista || []).forEach((u) => {
        const id = u && (u.enterpriseId || u.costCenterId);
        if (id) ids.add(String(id));
      });
    };
    const E = window.EstoqueComercialApp;
    porUnidade(E && E.state && E.state.units);
    try {
      const raw = JSON.parse(localStorage.getItem('crm_estoque_posicao_v1') || 'null');
      porUnidade(raw && (raw.units || (raw.data && raw.data.units)));
    } catch (e) {}
    const vendas = new Set();
    const resumo = {};
    // Estoque no Supabase (uma linha por unidade; lerEstoqueDocs devolve agrupado por empreendimento como os docs cc_*).
    const D = window.DadosEngenharia;
    if (D) {
      try {
        const snap = await D.lerEstoqueDocs({ semControle: true });
        snap.forEach((d) => {
          const data = d.data() || {};
          if (d.id === '_meta' || !data.enterpriseId || !Array.isArray(data.units) || !data.units.length) return;
          const id = String(data.enterpriseId);
          ids.add(id);
          // 07/12/2026: quantas unidades e vendidas cada obra tem (o filtro mostra só as obras com unidades e vendas)
          const rs = resumo[id] || (resumo[id] = { u: 0, v: 0, nome: String(data.enterpriseName || '') });
          rs.u += data.units.length;
          rs.v += data.units.filter((u) => String((u && u.commercialStock) || '').toUpperCase() === 'V' || !!(u && (u.contractId || u.contractNumber || u.quitado))).length;
          const teveVenda = data.units.some((u) => {
            const stock = String((u && u.commercialStock) || '').toUpperCase();
            return stock === 'V' || stock === 'O' || !!(u && (u.contractId || u.contractNumber || u.quitado));
          });
          if (teveVenda) vendas.add(id);
        });
      } catch (e) {}
    }
    this._velUnidadeLoading = false;
    if (Object.keys(resumo).length) this.state.velResumoUn = resumo;
    if (!this.state.velUnidadeIds || !this.state.velUnidadeIds.size) this.state.velUnidadeIds = ids;
    else ids.forEach((id) => this.state.velUnidadeIds.add(id));
    if (vendas.size) {
      if (this.state.velEmp) vendas.add(String(this.state.velEmp));
      if (this.state.velListaAmpla || !this.state.velVendaIds || !this.state.velVendaIds.size) this.state.velVendaIds = vendas;
      else vendas.forEach((id) => this.state.velVendaIds.add(id));
      this.state.velListaAmpla = false;
    } else if (!this.state.velVendaIds || !this.state.velVendaIds.size) {
      this.state.velVendaIds = this.state.velUnidadeIds;
    }
    if (this.state.aba !== 'velocidade') return;
    this.aplicarEmpDoResumo();
    this.renderVelocidade();
    if (this.state.velEmp) this.carregarVelocidade(this.state.velEmp);
  },

  toggleAnoVel(ano) {
    const y = String(ano);
    this.state.velAberto[y] = !this.state.velAberto[y];
    this.renderVelocidade();
  },

  empreendimentosBase() {
    const E = window.EstoqueComercialApp;
    const ccs = (window.AppState && AppState.cachedCostCenters) || [];
    let custom = {};
    try { custom = JSON.parse(localStorage.getItem('crm_centros_custo_custom') || '{}') || {}; } catch (e) {}
    const tipos = ['Loteamento Aberto', 'Loteamento Fechado', 'Incorporação'];
    const base = ccs.filter((c) => {
      const id = String((c && c.id) || '').trim();
      if (!id || !String(c.name || '').trim()) return false;
      if (!(E && typeof E.isEmpreendimentoCcId === 'function' ? E.isEmpreendimentoCcId(id) : /^[12]/.test(id))) return false;
      return !(E && typeof E.isDeptOnlyCc === 'function' && E.isDeptOnlyCc(c));
    });
    const tipados = base.filter((c) => tipos.includes((custom[c.id] || custom[String(c.id)] || {}).tipo_cc || ''));
    return tipados.length ? tipados : base;
  },

  empreendimentosVel() {
    // 07/12/2026: só as obras que têm unidades e vendas (o centro de custo do parceiro não tem unidades e sai da lista)
    const rs = this.state.velResumoUn;
    if (rs) {
      const comContrato = new Set();
      (this.state.rawMonths || []).forEach((r) => (r.vendas || []).forEach((c) => comContrato.add(String(this.resolveEnterprise(c).enterpriseId))));
      const ccs = (window.AppState && AppState.cachedCostCenters) || [];
      return Object.keys(rs).filter((id) => rs[id].u >= 5 && (rs[id].v > 0 || comContrato.has(id)))
        .sort((a, b) => Number(b) - Number(a))
        .map((id) => {
          const cc = ccs.find((c) => String(c.id) === id);
          const nome = String((cc && cc.name) || rs[id].nome || '').trim().toUpperCase();
          return { id, label: id + ' - ' + nome };
        });
    }
    const unidades = this.state.velUnidadeIds;
    const vendas = this.state.velVendaIds;
    const comUnidade = unidades ? this.empreendimentosBase().filter((c) => unidades.has(String(c.id))) : [];
    const lista = vendas ? comUnidade.filter((c) => vendas.has(String(c.id))) : [];
    return lista.map((c) => ({
      id: String(c.id),
      label: String(c.id) + ' - ' + String(c.name || '').trim().toUpperCase()
    }));
  },

  async temContratoAtivo(id) {
    for (const sit of [2, 4]) {
      const res = await siengeFetchWithRetry('/sales-contracts?enterpriseId=' + encodeURIComponent(id) + '&situation=' + sit + '&limit=1').catch(() => null);
      if (((res && res.results) || []).length) return true;
    }
    return false;
  },

  async carregarIdsVenda() {
    if (this._velVendaLoading || this.state.velVendaIds) return;
    if (!this.state.velUnidadeIds) return;
    this._velVendaLoading = true;
    const candidatos = this.empreendimentosBase().filter((c) => this.state.velUnidadeIds.has(String(c.id))).map((c) => String(c.id));
    const ids = new Set();
    const lote = 4;
    for (let i = 0; i < candidatos.length; i += lote) {
      const fatia = candidatos.slice(i, i + lote);
      const achou = await Promise.all(fatia.map((id) => this.temContratoAtivo(id)));
      fatia.forEach((id, idx) => { if (achou[idx]) ids.add(id); });
    }
    this._velVendaLoading = false;
    this.state.velVendaIds = ids;
    if (this.state.velEmp && !ids.has(String(this.state.velEmp))) this.state.velEmp = '';
    this.aplicarEmpDoResumo();
    if (this.state.aba !== 'velocidade') return;
    this.renderVelocidade();
    if (this.state.velEmp) this.carregarVelocidade(this.state.velEmp);
  },

  async paginarSienge(base) {
    const all = [];
    let offset = 0;
    while (offset < 20000) {
      const url = base + (base.indexOf('?') >= 0 ? '&' : '?') + 'limit=200&offset=' + offset;
      const res = await siengeFetchWithRetry(url).catch(() => ({ results: [] }));
      const results = (res && res.results) || [];
      all.push.apply(all, results);
      if (results.length < 200) break;
      offset += 200;
    }
    return all;
  },

  foldVel(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  },

  parcelasContrato(c) {
    const conds = Array.isArray(c && c.paymentConditions) ? c.paymentConditions : [];
    let mensal = 0;
    let todas = 0;
    conds.forEach((cond) => {
      const q = Number(cond.installmentsNumber || cond.numberOfInstallments || cond.quantity || cond.installments) || 0;
      if (!(q > 0)) return;
      todas += q;
      const nome = this.foldVel(cond.conditionTypeName || cond.conditionType || cond.description || '');
      if (/SINAL|ENTRADA|\bATO\b|CHAVES|INTERMEDIAR|BALAO|REFORCO/.test(nome) && q <= 4) return;
      mensal += q;
    });
    if (mensal > 0) return mensal;
    if (todas > 0) return todas;
    const n = Number(c && (c.numberOfInstallments || c.installmentsNumber)) || 0;
    return n > 0 ? n : 0;
  },

  ladoCac(id, nome) {
    const code = String(id || '');
    const fold = this.foldVel(nome);
    if (/COMISS|CORRETAG/.test(fold)) return '';
    const dig = code.replace(/\D/g, '');
    if (code === '2.03.05' || code.indexOf('2.03.05.') === 0 || (dig && dig.indexOf('20305') === 0) || fold.indexOf('MARKETING') >= 0) return 'marketing';
    const PF = window.PlanoFinanceiroApp;
    let g = null;
    if (PF && typeof PF.suggestGroup === 'function') g = PF.suggestGroup({ id: code, name: nome || '' });
    if (g === 'g_05_02') return 'marketing';
    if (g === 'g_05_01') return 'comercial';
    return '';
  },

  async carregarVelocidade(empId) {
    const id = String(empId || '');
    if (!id) return;
    const gen = (this.state.velGen += 1);
    const ja = this.state.velCache[id];
    if (ja && ja.pronto) {
      this.renderVelocidade();
      if (!ja.atrasoPronto) this.carregarAtraso(id, this.state.velGen);
      return;
    }
    this.state.velCache[id] = { pronto: false, unidades: [], contratos: [] };
    this.renderVelocidade();
    try {
      const unidades = await this.paginarSienge('/units?enterpriseId=' + encodeURIComponent(id) + '&additionalData=NONE');
      if (gen !== this.state.velGen) return;
      const listas = await Promise.all([2, 3, 4].map((s) => this.paginarSienge('/sales-contracts?enterpriseId=' + encodeURIComponent(id) + '&situation=' + s)));
      if (gen !== this.state.velGen) return;
      const byId = new Map();
      listas.flat().forEach((c) => { if (c && c.id != null) byId.set(String(c.id), c); });
      this.state.velCache[id] = { pronto: true, unidades: unidades, contratos: [...byId.values()], status: '', cac: null, cacPronto: false, atrasoPronto: false, atrasoIds: null };
      this.renderVelocidade();
      this.carregarAtraso(id, gen);
    } catch (e) {
      if (gen !== this.state.velGen) return;
      this.state.velCache[id] = { pronto: true, erro: 'Não foi possível ler este empreendimento no Sienge.', unidades: [], contratos: [], cacPronto: true };
      this.renderVelocidade();
    }
  },

  somarCac(bills, empId, porMes) {
    (bills || []).forEach((bill) => {
      const cats = (Array.isArray(bill && bill.paymentsCategories) ? bill.paymentsCategories : []).filter((c) => c && String(c.costCenterId) === String(empId));
      if (!cats.length) return;
      const pays = Array.isArray(bill.payments) ? bill.payments : [];
      pays.forEach((p) => {
        const dia = String((p && (p.paymentDate || p.payOffDate)) || '').slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return;
        const liquido = Number(p.netAmount != null ? p.netAmount : (p.grossAmount != null ? p.grossAmount : 0)) || 0;
        const valor = Math.abs(liquido) + Math.abs(Number(p.taxAmount) || 0);
        if (!(valor > 0.009)) return;
        const ym = dia.slice(0, 7);
        cats.forEach((cat) => {
          const lado = this.ladoCac(cat.financialCategoryId, cat.financialCategoryName);
          if (!lado) return;
          const rate = cat.financialCategoryRate != null ? Number(cat.financialCategoryRate) / 100 : 1;
          const bag = porMes[ym] || (porMes[ym] = { comercial: 0, marketing: 0 });
          bag[lado] += valor * (Number.isFinite(rate) ? rate : 1);
        });
      });
    });
  },

  async carregarCac(empId, gen) {
    const pack = this.state.velCache[empId];
    if (!pack || !pack.pronto || pack.cacPronto) return;
    const ccs = (window.AppState && AppState.cachedCostCenters) || [];
    const cc = ccs.find((c) => String(c.id) === String(empId));
    const companyId = cc && (cc.idCompany != null ? cc.idCompany : cc.companyId);
    const base = window.ComprasPrevisoesApp;
    if (!companyId || !base || typeof base.outcomeRange !== 'function') {
      pack.cacPronto = true;
      pack.cacNota = 'O centro não tem empresa para somar as despesas do CAC.';
      this.renderVelocidade();
      return;
    }
    const anos = [];
    (pack.contratos || []).forEach((c) => {
      const y = Number(String(c.issueDate || c.contractDate || '').slice(0, 4));
      if (y > 1990 && anos.indexOf(y) < 0) anos.push(y);
    });
    anos.sort((a, b) => a - b);
    const porMes = {};
    const api = Object.create(base);
    api.outcomeEndpoint = (start, end, emp) => '/bulk-data/v1/outcome?startDate=' + encodeURIComponent(start)
      + '&endDate=' + encodeURIComponent(end)
      + '&selectionType=P&correctionIndexerId=0&correctionDate=2023-01-01&withAuthorizations=false&withBankMovements=true'
      + '&costCentersId=' + encodeURIComponent(empId)
      + (emp ? '&companyId=' + encodeURIComponent(emp) : '');
    try {
      for (let i = 0; i < anos.length; i++) {
        if (gen !== this.state.velGen) return;
        pack.status = 'Somando despesas de ' + anos[i] + '…';
        this.renderVelocidade();
        const bills = await api.outcomeRange(anos[i] + '-01-01', anos[i] + '-12-31', String(companyId));
        this.somarCac(bills, empId, porMes);
      }
    } catch (e) {
      pack.cacNota = 'As despesas do CAC não fecharam nesta consulta.';
    }
    if (gen !== this.state.velGen) return;
    pack.cac = porMes;
    pack.cacPronto = true;
    pack.status = '';
    this.renderVelocidade();
  },

  modeloVel(pack) {
    const unidades = (pack && pack.unidades) || [];
    const contratos = (pack && pack.contratos) || [];
    const fora = { E: 1, M: 1, R: 1 };
    let lotes = 0;
    let estoque = 0;
    let vendaveis = 0;
    unidades.forEach((u) => {
      lotes += 1;
      const code = String((u && u.commercialStock) || '').toUpperCase();
      if (code === 'D') estoque += 1;
      if (!fora[code]) vendaveis += 1;
    });
    const limites = [6, 12, 24, 36, 48, 60, 120, 156, 180];
    const rotulos = ['Até 6x', 'Até 12x', 'Até 24x', 'Até 36x', 'Até 48x', 'Até 60x', 'Até 120x', 'Até 156x', 'Até 180x'];
    const faixas = limites.map(() => 0);
    let curto = 0;
    let longo = 0;
    let semPlano = 0;
    const meses = {};
    contratos.forEach((c) => {
      const qty = this.contractQty(c);
      const venda = String(c.issueDate || c.contractDate || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(venda)) {
        const slot = meses[venda] || (meses[venda] = { v: 0, d: 0 });
        slot.v += qty;
      }
      const cancel = String(c.cancellationDate || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(cancel)) {
        const slot = meses[cancel] || (meses[cancel] = { v: 0, d: 0 });
        slot.d += qty;
      }
      const n = this.parcelasContrato(c);
      if (!(n > 0)) { semPlano += 1; return; }
      if (n <= 48) curto += 1;
      else longo += 1;
      let i = limites.findIndex((l) => n <= l);
      if (i < 0) i = limites.length - 1;
      faixas[i] += 1;
    });
    let vendas = 0;
    let distratos = 0;
    Object.keys(meses).forEach((k) => { vendas += meses[k].v; distratos += meses[k].d; });
    const atual = {};
    contratos.forEach((c) => {
      const sit = String(c && c.situation == null ? '' : c.situation);
      if (sit !== '2' && sit !== '4') return;
      const units = (c.salesContractUnits || c.units || []);
      const lista = units.length ? units : (c.unitId ? [{ id: c.unitId, name: '' }] : []);
      lista.forEach((u) => {
        const uid = String(u && (u.id != null ? u.id : '') || '').trim();
        if (!uid) return;
        const nome = String((u && u.name) || '').trim().toUpperCase();
        const prev = atual[uid];
        if (!prev || sit === '2') atual[uid] = { sit: sit, nome: nome || (prev && prev.nome) || '' };
      });
    });
    const atrasoIds = pack && pack.atrasoIds;
    const atrasoPronto = !!(pack && pack.atrasoPronto);
    let ativos = 0;
    let quitados = 0;
    let atraso = 0;
    Object.keys(atual).forEach((uid) => {
      const item = atual[uid];
      if (item.sit === '4') { quitados += 1; return; }
      const tarde = atrasoPronto && atrasoIds && (atrasoIds.has(uid) || (item.nome && atrasoIds.has('n:' + item.nome)));
      if (tarde) atraso += 1;
      else ativos += 1;
    });
    return {
      lotes: lotes, estoque: estoque, vendaveis: vendaveis || lotes, vendas: vendas, distratos: distratos,
      curto: curto, longo: longo, semPlano: semPlano, faixas: faixas, rotulos: rotulos, meses: meses,
      ativos: ativos, quitados: quitados, atraso: atraso, atrasoPronto: atrasoPronto
    };
  },

  async carregarAtraso(empId, gen) {
    const pack = this.state.velCache[empId];
    if (!pack || !pack.pronto || pack.atrasoPronto || pack._atrasoLoading) return;
    const est = window.EstoqueComercialApp;
    if (!est || typeof est.fetchExtratoCc !== 'function' || typeof est.agruparExtratoCc !== 'function') {
      pack.atrasoPronto = true;
      pack.atrasoIds = new Set();
      this.renderVelocidade();
      return;
    }
    pack._atrasoLoading = true;
    try {
      const rows = await est.fetchExtratoCc(empId);
      if (gen !== this.state.velGen) return;
      const bills = est.agruparExtratoCc((rows || []).map((r) => Object.assign({}, r, { _cc: String(empId) })));
      const ids = new Set();
      bills.forEach((b) => {
        if (!((Number(b.vencido) || 0) > 0.009)) return;
        (b.units || []).forEach((u) => {
          if (u && u.id != null) ids.add(String(u.id));
          if (u && u.name) ids.add('n:' + String(u.name).trim().toUpperCase());
        });
      });
      pack.atrasoIds = ids;
    } catch (e) {
      pack.atrasoIds = new Set();
      pack.atrasoNota = 'Não deu para ler as parcelas em atraso.';
    }
    pack._atrasoLoading = false;
    pack.atrasoPronto = true;
    if (gen === this.state.velGen) this.renderVelocidade();
  },

  async carregarPosicao(empId, gen) {
    const pack = this.state.velCache[empId];
    if (!pack || pack.posicao || pack._posicaoLoading) return;
    const est = window.EstoqueComercialApp;
    if (!est || typeof est.contagemFinanceira !== 'function') {
      pack.posicao = { pronto: false };
      return;
    }
    pack._posicaoLoading = true;
    try {
      if (typeof est.init === 'function' && !(est.state.units || []).length) await est.init();
      if (gen !== this.state.velGen) return;
      pack.posicao = est.contagemFinanceira(empId);
    } catch (e) {
      pack.posicao = { pronto: false };
    }
    pack._posicaoLoading = false;
    if (gen === this.state.velGen) this.renderVelocidade();
  },

  gaugeVel(pct) {
    const valor = Number(pct);
    const tem = Number.isFinite(valor);
    const max = !tem ? 100 : (valor <= 100 ? 100 : Math.ceil(valor / 50) * 50);
    const t = tem ? Math.max(0, Math.min(1, valor / max)) : 0;
    const cx = 120;
    const cy = 108;
    const r = 72;
    const pt = (p, rad) => {
      const a = Math.PI * (1 - p);
      const rr = rad == null ? r : rad;
      return [cx + rr * Math.cos(a), cy - rr * Math.sin(a)];
    };
    const arco = (ate) => {
      const ini = pt(0);
      const fim = pt(Math.max(0.001, ate));
      return 'M ' + ini[0].toFixed(1) + ' ' + ini[1].toFixed(1) + ' A ' + r + ' ' + r + ' 0 0 1 ' + fim[0].toFixed(1) + ' ' + fim[1].toFixed(1);
    };
    const ponta = pt(t, r - 16);
    const cor = tem && valor > 100 ? '#f37021' : '#105436';
    const marcas = [0, 0.5, 1].map((p) => {
      const n = Math.round(p * max);
      const loc = pt(p, r + 18);
      const anchor = p === 0 ? 'end' : (p === 1 ? 'start' : 'middle');
      const dy = p === 0.5 ? -4 : 4;
      return '<text x="' + loc[0].toFixed(1) + '" y="' + (loc[1] + dy).toFixed(1) + '" text-anchor="' + anchor + '" font-size="11" fill="#94a3b8">' + n + '</text>';
    }).join('');
    return `<div class="com-vel-gauge">
      <svg viewBox="0 0 240 158" role="img" aria-label="${this.esc(this.fmtPctVel(tem ? valor : null))}">
        <path d="${arco(1)}" fill="none" stroke="#e7efe9" stroke-width="14" stroke-linecap="round"></path>
        <path d="${arco(t)}" fill="none" stroke="${cor}" stroke-width="14" stroke-linecap="round"></path>
        ${marcas}
        <line x1="${cx}" y1="${cy}" x2="${ponta[0].toFixed(1)}" y2="${ponta[1].toFixed(1)}" stroke="#1e293b" stroke-width="2.5" stroke-linecap="round"></line>
        <circle cx="${cx}" cy="${cy}" r="4.5" fill="#1e293b"></circle>
        <text x="${cx}" y="${cy + 30}" text-anchor="middle" font-size="22" font-weight="800" fill="${cor}">${this.esc(this.fmtPctVel(tem ? valor : null))}</text>
      </svg>
    </div>`;
  },

  fmtPctVel(n) {
    if (n == null || !Number.isFinite(n)) return '—';
    return n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
  },

  fmtCac(n) {
    if (n == null || !Number.isFinite(n)) return '—';
    return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
  },

  renderVelocidade() {
    const root = document.getElementById('comercial-velocidade');
    if (!root || this.state.aba !== 'velocidade') return;
    const emps = this.empreendimentosVel();
    // 09/12/2026: seletor de empreendimento na barra única (padrão MlSelectUnico, 40px, mesma linha dos botões)
    const slot = document.getElementById('comercial-vel-filtro');
    if (slot && window.MlSelectUnico) {
      const chave = emps.length + '|' + this.state.velEmp;
      if (slot.dataset.chave !== chave) {
        slot.dataset.chave = chave;
        slot.innerHTML = MlSelectUnico.html({ id: 'com-vel-emp', label: 'Empreendimento', items: emps.map((e) => ({ id: String(e.id), label: String(e.label).startsWith(String(e.id) + ' - ') ? String(e.label).slice(String(e.id).length + 3) : String(e.label) })), selectedId: this.state.velEmp || '', largura: '100%', placeholder: 'Selecione o empreendimento' });
        MlSelectUnico.bind('com-vel-emp', { onSelect: (id) => this.setVelEmp(id) });
      }
    }
    const pack = this.state.velEmp ? this.state.velCache[this.state.velEmp] : null;
    const rastreio = `<div class="ml-load com-vel-load">
        <div class="loading-spinner" aria-hidden="true"></div>
        <div class="loading-status-text">Rastreando vendas e distratos</div>
        <div class="ml-load-track"><div class="loading-progress-bar"></div></div>
      </div>`;
    let miolo = '<div class="com-vel-card"><p class="com-vel-nota">Escolha na barra acima um empreendimento que já tem contrato de venda. A velocidade usa toda a história dele.</p></div>';
    if (!this.state.velVendaIds) miolo = rastreio;
    else if (pack && !pack.pronto) miolo = rastreio;
    else if (pack && pack.erro) miolo = `<p class="com-vel-status">${this.esc(pack.erro)}</p>`;
    else if (pack && pack.pronto) miolo = this.htmlVelocidade(pack);
    root.innerHTML = miolo;
    if (window.lucide) window.lucide.createIcons();
    if (pack && pack.pronto && !pack.posicao && !pack._posicaoLoading) this.carregarPosicao(this.state.velEmp, this.state.velGen);
  },

  htmlVelocidade(pack) {
    const m = this.modeloVel(pack);
    const base = m.vendaveis || m.lotes;
    const vezes = m.lotes > 0 ? (m.vendas / m.lotes) * 100 : null;
    const comPlano = m.curto + m.longo;
    const pct = (n) => comPlano > 0 ? (n / comPlano) * 100 : 0;
    const barras = m.rotulos.map((nome, i) => {
      const p = pct(m.faixas[i]);
      return `<div class="com-vel-bar"><span>${nome}</span><i><b style="width:${p.toFixed(1)}%"></b></i><em>${this.fmtInt(m.faixas[i])} · ${this.fmtPctVel(comPlano ? p : null)}</em></div>`;
    }).join('');
    const pos = pack.posicao;
    const nPos = (v) => pos && pos.pronto ? this.fmtInt(v) : '…';
    const anos = [...new Set(Object.keys(m.meses).map((k) => k.slice(0, 4)))].sort();
    const fN = (v) => this.fmtInt(v);
    const linhasAno = anos.map((ano) => {
      let v = 0, d = 0;
      Object.keys(m.meses).filter((k) => k.slice(0, 4) === ano).forEach((k) => { v += m.meses[k].v; d += m.meses[k].d; });
      return `<tr class="is-clicavel" tabindex="0" role="button" title="Ver os meses de ${ano}" onclick="ComercialApp.detVelAno('${ano}')" onkeydown="if(event.key==='Enter'){ComercialApp.detVelAno('${ano}');}"><td>${ano}</td><td>${fN(v)}</td><td>${fN(d)}</td><td>${fN(v - d)}</td><td>${this.fmtPctVel(base > 0 ? (v / base) * 100 : null)}</td></tr>`;
    }).join('');
    const card = (cls, t, v, nota) => `<article class="com-kpi ${cls}"><h4>${t}</h4><div class="com-kpi-val">${v}</div><div class="com-kpi-avg" title="${this.esc(nota)}">${nota}</div></article>`;
    return `
      <div class="com-dash-kpis com-dash-kpis--3">
        ${card('com-kpi--neutro', 'Total de lotes', m.lotes ? fN(m.lotes) : '—', fN(m.vendaveis) + ' vendáveis (fora permuta, mútuo e reserva técnica)')}
        ${card('com-kpi--venda', 'Lotes vendidos', fN(m.vendas), this.fmtPctVel(vezes) + ' em relação aos lotes')}
        ${card('com-kpi--plano', 'Estoque de lotes', m.lotes ? fN(m.estoque) : '—', 'disponíveis agora')}
      </div>
      <div class="com-tela3">
        <div class="com-vel-card com-tela3-graf"><h3>Vendas por ano</h3><p>Velocidade = vendas do ano ÷ lotes vendáveis. Clique no ano para ver os meses e os contratos.</p>
          <div class="com-vel-scroll com-tela3-tab"><table class="cc-table com-vnd-table com-tela3-t"><thead><tr><th>Ano</th><th>Vendas</th><th>Distratos</th><th>Saldo</th><th>Velocidade</th></tr></thead>
          <tbody>${linhasAno || '<tr><td colspan="5">Nenhum contrato neste empreendimento.</td></tr>'}</tbody>
          <tfoot><tr class="com-dash-total"><td>Total</td><td>${fN(m.vendas)}</td><td>${fN(m.distratos)}</td><td>${fN(m.vendas - m.distratos)}</td><td>${this.fmtPctVel(base > 0 ? (m.vendas / base) * 100 : null)}</td></tr></tfoot></table></div>
          <p class="com-vel-pos" title="Posição de estoque dos contratos ativos">Contratos hoje: <b class="is-ok">${nPos(pos && pos.adimplentes)}</b> adimplentes · <b>${nPos(pos && pos.quitados)}</b> quitados · <b class="is-ruim">${nPos(pos && pos.inadimplentes)}</b> inadimplentes</p></div>
        <div class="com-vel-card">
          <h3>Quantas vezes o lote foi vendido</h3>
          <p>Lotes × vendas. ${this.fmtPctVel(vezes)} significa que o mesmo lote entrou em mais de um contrato.</p>
          <div class="com-vel-vezes">
            ${this.gaugeVel(vezes)}
            <div class="com-vel-metros">
              <div class="com-vel-metro">
                <div class="com-vel-metro-top"><span>Lotes</span><strong>${fN(m.lotes)}</strong></div>
                <i><b style="width:${(m.lotes / Math.max(m.lotes, m.vendas, 1) * 100).toFixed(1)}%"></b></i>
              </div>
              <div class="com-vel-metro${m.vendas > m.lotes ? ' is-over' : ''}">
                <div class="com-vel-metro-top"><span>Vendas</span><strong>${fN(m.vendas)}</strong></div>
                <i><b style="width:${(m.vendas / Math.max(m.lotes, m.vendas, 1) * 100).toFixed(1)}%"></b></i>
              </div>
            </div>
          </div>
        </div>
        <div class="com-vel-card">
          <h3>Planos contratados</h3>
          <p>Curto ${fN(m.curto)} · ${this.fmtPctVel(pct(m.curto))}. Longo ${fN(m.longo)} · ${this.fmtPctVel(pct(m.longo))}.${m.semPlano ? ' ' + fN(m.semPlano) + ' sem a quantidade de parcelas.' : ''}</p>
          <div class="com-vel-planos">${barras}</div>
        </div>
      </div>`;
  },

  /* 09/12/2026: detalhe da Velocidade — ano → meses → contratos (mesma lista do resto do dashboard, que abre o título) */
  velItens(ym) {
    const pack = this.state.velEmp ? this.state.velCache[this.state.velEmp] : null;
    const out = [];
    ((pack && pack.contratos) || []).forEach((c) => {
      if (String(c.issueDate || c.contractDate || '').slice(0, ym.length) === ym) out.push({ c, tipo: 'venda' });
      if (String(c.cancellationDate || '').slice(0, ym.length) === ym) out.push({ c, tipo: 'distrato' });
    });
    return out;
  },
  detVelAno(ano) {
    const pack = this.state.velEmp ? this.state.velCache[this.state.velEmp] : null;
    if (!pack || !pack.pronto || !window.MlDetalhe) return;
    const m = this.modeloVel(pack), base = m.vendaveis || m.lotes;
    const emp = (this.empreendimentosVel().find((e) => String(e.id) === String(this.state.velEmp)) || {}).label || this.state.velEmp;
    const chaves = Object.keys(m.meses).filter((k) => k.slice(0, 4) === ano).sort();
    let tv = 0, td = 0;
    const linhas = chaves.map((k) => {
      const x = m.meses[k]; tv += x.v; td += x.d;
      const rot = (COM_MESES[Number(k.slice(5, 7)) - 1] || k) + '/' + ano;
      return { cels: [rot, this.fmtInt(x.v), this.fmtInt(x.d), this.fmtInt(x.v - x.d), this.fmtPctVel(base > 0 ? (x.v / base) * 100 : null)],
        abrir: () => MlDetalhe.descer(this.nivelItens(rot, () => this.velItens(k), emp)) };
    });
    MlDetalhe.abrir({
      titulo: emp + ' · ' + ano,
      conteudo: {
        resumo: [{ rot: 'Vendas', val: this.fmtInt(tv) }, { rot: 'Distratos', val: this.fmtInt(td) }, { rot: 'Saldo', val: this.fmtInt(tv - td) }, { rot: 'Velocidade do ano', val: this.fmtPctVel(base > 0 ? (tv / base) * 100 : null) }],
        aviso: 'Velocidade do mês = vendas do mês ÷ lotes vendáveis. Clique no mês para ver os contratos.',
        colunas: [{ rot: 'Mês' }, { rot: 'Vendas', cls: 'is-right', larg: '90px' }, { rot: 'Distratos', cls: 'is-right', larg: '90px' }, { rot: 'Saldo', cls: 'is-right', larg: '90px' }, { rot: 'Velocidade', cls: 'is-right', larg: '100px' }],
        linhas,
        total: ['Total', this.fmtInt(tv), this.fmtInt(td), this.fmtInt(tv - td), this.fmtPctVel(base > 0 ? (tv / base) * 100 : null)],
        vazio: 'Nenhum contrato neste ano.'
      }
    });
  }
};

window.ComercialApp = ComercialApp;

document.addEventListener('tabChanged', function (e) {
  if (e.detail === 'dashboard-comercial') ComercialApp.init();
});
