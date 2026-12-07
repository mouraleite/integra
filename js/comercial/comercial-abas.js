/* Dashboard Comercial — abas Vendas, Distratos e Estoque (07/12/2026).
 * Mesmas regras do Power BI "VENDAS E DISTRATOS": venda pela data do contrato, distrato pela data do cancelamento,
 * VGV = preço total da venda do contrato (lote + comissão), m² da unidade (Posição de estoque gravada no Integra),
 * plano = soma das parcelas de todas as condições do contrato (curto até 48x, longo acima de 48x).
 * Usa os mesmos contratos e filtros do Resumo (ComercialApp.mesesTratados). Só leitura: não grava nada. */
(function () {
  const C = window.ComercialApp;
  if (!C) return;

  const FAIXAS = [[6, 'Até 6x'], [12, 'Até 12x'], [24, 'Até 24x'], [36, 'Até 36x'], [48, 'Até 48x'], [60, 'Até 60x'], [120, 'Até 120x'], [156, 'Até 156x'], [Infinity, 'Até 180x']];
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const COR_V = '#1e3a8a', COR_D = '#dc2626', COR_OK = '#105436', COR_L = '#f37021';

  Object.assign(C, {
    ABAS_EXTRA: ['vendas', 'distratos', 'estoque'],

    /* ---------- formatação ---------- */
    fMi(v) { return 'R$ ' + (Number(v || 0) / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' mi'; },
    fRs(v, dec) { return 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: dec || 0, maximumFractionDigits: dec || 0 }); },
    fDec(v, dec) { return Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec }); },
    fPc(v) { return v == null || !Number.isFinite(v) ? '—' : this.fDec(v, 1) + '%'; },
    /** "+12,3% vs ano ant. (R$ 8,1 mi)" em verde/vermelho; inv = menor é melhor. */
    compAnt(v, p, fmt, inv) {
      if (!(p > 0) && !(v > 0)) return '<span style="color:#94a3b8">sem movimento no ano anterior</span>';
      const d = p > 0 ? ((v - p) / p) * 100 : 100;
      const bom = inv ? d < 0 : d > 0;
      const cor = Math.abs(d) < 0.05 ? '#f37021' : bom ? 'var(--color-success)' : 'var(--color-danger)';
      return `<span style="color:${cor};font-weight:700">${d > 0 ? '+' : ''}${this.fDec(d, 1)}%</span> vs ano ant. (${fmt(p)})`;
    },
    kpiCard(cls, titulo, per, ant, ytd, ytdAnt, fmt, nota, inv, rotP, rotY) {
      return `<article class="com-kpi ${cls}"><h4>${titulo}</h4><div class="com-kpi-split">
        <div><span class="com-kpi-split-lbl">${this.esc(rotP)}</span><div class="com-kpi-val">${fmt(per)}</div><div class="com-kpi-comp">${this.compAnt(per, ant, fmt, inv)}</div></div>
        <div><span class="com-kpi-split-lbl">${this.esc(rotY)}</span><div class="com-kpi-val">${fmt(ytd)}</div><div class="com-kpi-comp">${this.compAnt(ytd, ytdAnt, fmt, inv)}</div></div>
      </div><div class="com-kpi-avg">${nota}</div></article>`;
    },

    /* ---------- dados do contrato ---------- */
    vgvDe(c) { return Number((c && (c.totalSellingValue || c.value)) || 0) || 0; },
    parcelasTodas(c) { return ((c && c.paymentConditions) || []).reduce((s, x) => s + (Number(x && x.installmentsNumber) || 0), 0); },
    faixaDe(n) { for (let i = 0; i < FAIXAS.length; i++) if (n <= FAIXAS[i][0]) return i; return FAIXAS.length - 1; },
    unidadeDe(c) {
      const u = ((c && (c.salesContractUnits || c.units)) || [])[0];
      return u && this.state.unidadesMap ? this.state.unidadesMap.get(String(u.id)) || null : null;
    },
    areaDe(c) { const u = this.unidadeDe(c); return u && Number(u.area) > 0 ? Number(u.area) : 0; },

    /** Unidades da Posição de estoque gravada (m² e situação comercial de cada lote), lidas uma vez por sessão. */
    async carregarUnidadesEstoque() {
      if (this.state.unidadesMap || this._lendoUnidades || !window.DadosEngenharia) return;
      this._lendoUnidades = true;
      const mapa = new Map(), porEmp = {};
      let data = '';
      try {
        const snap = await window.DadosEngenharia.lerEstoqueDocs({ semControle: true });
        snap.forEach((d) => {
          const x = d.data() || {};
          if (d.id === '_meta' || !x.enterpriseId || !Array.isArray(x.units)) return;
          const id = String(x.enterpriseId);
          const e = porEmp[id] || (porEmp[id] = { id, nome: String(x.enterpriseName || ''), units: [] });
          x.units.forEach((u) => { mapa.set(String(u.id), u); e.units.push(u); });
          const dt = String(x.date || x.updatedAt || '');
          if (dt > data) data = dt;
        });
      } catch (e) { /* sem estoque gravado: m² fica em branco */ }
      this._lendoUnidades = false;
      this.state.unidadesMap = mapa;
      this.state.estoquePorEmp = porEmp;
      this.state.estoqueData = data;
      if (this.ABAS_EXTRA.includes(this.state.aba)) this.renderExtra();
    },

    /* ---------- períodos ---------- */
    janelas() {
      const { year, months, maxMonth } = this.currentPeriod();
      const sel = new Set(months);
      return {
        year, maxMonth, months,
        rotP: this.periodLabel(months), rotY: 'Acum. ' + this.ytdLabel(maxMonth),
        per: (r) => r.year === year && sel.has(r.month),
        ant: (r) => r.year === year - 1 && sel.has(r.month),
        ytd: (r) => r.year === year && r.month <= maxMonth,
        ytdAnt: (r) => r.year === year - 1 && r.month <= maxMonth,
        serie: (r) => r.year === year - 1 || (r.year === year && r.month <= maxMonth)
      };
    },
    serieVazia(j, f) {
      const s = [];
      for (let m = 1; m <= 12; m++) s.push(Object.assign({ year: j.year - 1, month: m }, f()));
      for (let m = 1; m <= j.maxMonth; m++) s.push(Object.assign({ year: j.year, month: m }, f()));
      return s;
    },

    /* ---------- aba Vendas ---------- */
    aggVendas() {
      const j = this.janelas();
      const novo = () => ({ n: 0, vgv: 0, vgvArea: 0, area: 0, parc: 0, curto: 0, longo: 0, faixas: FAIXAS.map(() => 0), dn: 0, dvgv: 0 });
      const B = { per: novo(), ant: novo(), ytd: novo(), ytdAnt: novo() };
      const serie = this.serieVazia(j, () => ({ vgv: 0, dvgv: 0, curto: 0, longo: 0 }));
      const idx = (r) => (r.year === j.year - 1 ? r.month - 1 : 12 + r.month - 1);
      const prod = {};
      this.mesesTratados().forEach((r) => {
        const alvos = Object.keys(B).filter((k) => j[k](r)).map((k) => B[k]);
        const s = j.serie(r) ? serie[idx(r)] : null;
        r.vendas.forEach((c) => {
          const vgv = this.vgvDe(c), p = this.parcelasTodas(c), a = this.areaDe(c), curto = p > 0 && p <= 48;
          alvos.forEach((b) => {
            b.n += 1; b.vgv += vgv; b.parc += p;
            if (a > 0) { b.area += a; b.vgvArea += vgv; }
            if (p > 0) { if (curto) b.curto += 1; else b.longo += 1; b.faixas[this.faixaDe(p)] += 1; }
          });
          if (s) { s.vgv += vgv; if (p > 0) { if (curto) s.curto += 1; else s.longo += 1; } }
          if (j.per(r)) {
            const { name, enterpriseId } = this.resolveEnterprise(c);
            const x = prod[name] || (prod[name] = { id: enterpriseId, nome: name, n: 0, vgv: 0, vgvArea: 0, area: 0, parc: 0, curto: 0, dn: 0, dvgv: 0 });
            x.n += 1; x.vgv += vgv; x.parc += p; if (a > 0) { x.area += a; x.vgvArea += vgv; } if (curto) x.curto += 1;
          }
        });
        r.distratos.forEach((c) => {
          const vgv = this.vgvDe(c);
          alvos.forEach((b) => { b.dn += 1; b.dvgv += vgv; });
          if (s) s.dvgv += vgv;
          if (j.per(r)) {
            const { name, enterpriseId } = this.resolveEnterprise(c);
            const x = prod[name] || (prod[name] = { id: enterpriseId, nome: name, n: 0, vgv: 0, vgvArea: 0, area: 0, parc: 0, curto: 0, dn: 0, dvgv: 0 });
            x.dn += 1; x.dvgv += vgv;
          }
        });
      });
      return { j, B, serie, prod: Object.values(prod) };
    },

    htmlVendas() {
      const { j, B, prod } = this.aggVendas();
      const tk = (b) => (b.n ? b.vgv / b.n : 0), m2 = (b) => (b.area ? b.vgvArea / b.area : 0), pl = (b) => (b.n ? b.parc / b.n : 0), liq = (b) => b.vgv - b.dvgv;
      const semArea = !this.state.unidadesMap;
      const fPl = (v) => this.fDec(v, 1) + 'x';
      const cards = [
        this.kpiCard('com-kpi--venda', 'VGV realizado', B.per.vgv, B.ant.vgv, B.ytd.vgv, B.ytdAnt.vgv, (v) => this.fMi(v), 'preço total das vendas (lote + comissão)', false, j.rotP, j.rotY),
        this.kpiCard('com-kpi--var', 'VGV líquido', liq(B.per), liq(B.ant), liq(B.ytd), liq(B.ytdAnt), (v) => this.fMi(v), 'VGV das vendas − VGV dos contratos distratados', false, j.rotP, j.rotY),
        this.kpiCard('com-kpi--rel', 'Ticket médio', tk(B.per), tk(B.ant), tk(B.ytd), tk(B.ytdAnt), (v) => this.fRs(v), 'VGV realizado ÷ nº de vendas', false, j.rotP, j.rotY),
        this.kpiCard('com-kpi--m2', 'R$ / m² vendido', m2(B.per), m2(B.ant), m2(B.ytd), m2(B.ytdAnt), (v) => (semArea ? '…' : this.fRs(v, 2)), semArea ? 'lendo o m² das unidades…' : 'VGV realizado ÷ m² vendido', false, j.rotP, j.rotY),
        this.kpiCard('com-kpi--plano', 'Plano médio', pl(B.per), pl(B.ant), pl(B.ytd), pl(B.ytdAnt), fPl, 'nº de parcelas ÷ nº de vendas', false, j.rotP, j.rotY)
      ].join('');
      const comPlano = B.per.curto + B.per.longo;
      const barras = FAIXAS.map(([, nome], i) => {
        const p = comPlano ? (B.per.faixas[i] / comPlano) * 100 : 0;
        return `<div class="com-vel-bar"><span>${nome}</span><i><b style="width:${p.toFixed(1)}%;background:${i <= 4 ? COR_OK : COR_L}"></b></i><em>${this.fmtInt(B.per.faixas[i])} · ${this.fPc(comPlano ? p : null)}</em></div>`;
      }).join('');
      const top = prod.filter((x) => x.n > 0).sort((a, b) => b.n - a.n || b.vgv - a.vgv).slice(0, 10);
      const linhas = top.map((x, i) => `<tr><td class="com-vnd-pos">${i + 1}º</td><td class="com-vnd-prod">${this.prodLabelHtml(x.id, x.nome)}</td>
        <td>${this.fmtInt(x.n)}</td><td>${this.fMi(x.vgv)}</td><td>${this.fRs(x.n ? x.vgv / x.n : 0)}</td>
        <td>${x.area ? this.fRs(x.vgvArea / x.area, 2) : '—'}</td><td>${x.n ? this.fDec(x.parc / x.n, 1) + 'x' : '—'}</td><td>${this.fPc(x.n ? (x.curto / x.n) * 100 : null)}</td></tr>`).join('');
      return `<div class="com-dash-kpis com-dash-kpis--5">${cards}</div>
        <div class="com-dash-charts">
          <div class="com-dash-card com-dash-card--wide"><div class="com-dash-card-head"><h3>VGV realizado × VGV distratado</h3><span class="com-dash-card-sub">R$ milhões por mês</span></div>
            <div class="com-dash-chartbox"><canvas id="com-vnd-vgv"></canvas></div></div>
          <div class="com-dash-card com-dash-card--wide"><div class="com-dash-card-head"><h3>Vendas por plano</h3><span class="com-dash-card-sub">curto: até 48x · longo: acima de 48x</span></div>
            <div class="com-dash-chartbox"><canvas id="com-vnd-planos"></canvas></div></div>
        </div>
        <div class="com-vnd-grid">
          <div class="com-vel-card"><h3>Planos contratados</h3>
            <p>${this.esc(j.rotP)} · ${j.year}. Curto ${this.fmtInt(B.per.curto)} · ${this.fPc(comPlano ? (B.per.curto / comPlano) * 100 : null)}. Longo ${this.fmtInt(B.per.longo)} · ${this.fPc(comPlano ? (B.per.longo / comPlano) * 100 : null)}.</p>
            <div class="com-vel-planos">${barras}</div></div>
          <div class="com-vel-card"><h3>Top 10 produtos</h3><p>${this.esc(j.rotP)} · ${j.year}, pelo nº de vendas.</p>
            <div class="com-vel-scroll"><table class="cc-table com-vnd-table"><thead><tr><th></th><th>Produto</th><th>Vendas</th><th>VGV</th><th>Ticket médio</th><th>R$/m²</th><th>Plano médio</th><th>% curto</th></tr></thead>
            <tbody>${linhas || '<tr><td colspan="8">Nenhuma venda no período.</td></tr>'}</tbody></table></div></div>
        </div>`;
    },

    graficosVendas() {
      const { serie } = this.aggVendas();
      const labels = serie.map((s) => MES[s.month - 1]);
      this.graficoBarras('com-vnd-vgv', serie, labels, [
        { label: 'VGV realizado', data: serie.map((s) => s.vgv / 1e6), backgroundColor: COR_V },
        { label: 'VGV distratado', data: serie.map((s) => s.dvgv / 1e6), backgroundColor: COR_D }
      ], (v) => this.fDec(v, 1));
      this.graficoBarras('com-vnd-planos', serie, labels, [
        { label: 'Curto (até 48x)', data: serie.map((s) => s.curto), backgroundColor: COR_OK, stack: 'p' },
        { label: 'Longo (acima de 48x)', data: serie.map((s) => s.longo), backgroundColor: COR_L, stack: 'p' }
      ], (v) => (v ? Math.round(v).toLocaleString('pt-BR') : ''), true);
    },

    /** Barras mensais no padrão do Resumo (dois anos, rótulos em cima, ano embaixo). */
    graficoBarras(id, serie, labels, datasets, fmt, empilhado) {
      const el = document.getElementById(id);
      if (!el || typeof Chart === 'undefined') return;
      const rot = {
        id: 'comExtraLabels',
        afterDatasetsDraw(chart) {
          const { ctx } = chart;
          chart.data.datasets.forEach((ds, di) => {
            const meta = chart.getDatasetMeta(di);
            if (!meta || meta.hidden) return;
            meta.data.forEach((bar, i) => {
              const v = ds.data[i];
              if (!v) return;
              const t = fmt(v);
              if (!t) return;
              ctx.save();
              ctx.font = '700 10px Inter, system-ui, sans-serif';
              ctx.textAlign = 'center';
              if (empilhado) {
                const h = Math.abs(bar.base - bar.y);
                if (h < 13) { ctx.restore(); return; }
                ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle';
                ctx.fillText(t, bar.x, (bar.y + bar.base) / 2);
              } else {
                ctx.fillStyle = ds.backgroundColor; ctx.textBaseline = 'bottom';
                ctx.fillText(t, bar.x, bar.y - 3);
              }
              ctx.restore();
            });
          });
        }
      };
      this.state.charts[id] = new Chart(el, {
        type: 'bar',
        plugins: [rot, this.chartYearAxisPlugin(serie)],
        data: { labels, datasets: datasets.map((d) => Object.assign({ borderRadius: 0, borderSkipped: false, maxBarThickness: 34 }, d)) },
        options: {
          responsive: true, maintainAspectRatio: false, clip: false,
          interaction: { mode: 'index', intersect: false },
          layout: { padding: { top: 18, bottom: 28 } },
          datasets: { bar: { categoryPercentage: 0.72, barPercentage: 0.86 } },
          plugins: {
            legend: { position: 'right', labels: { boxWidth: 10, usePointStyle: true, pointStyle: 'circle', padding: 16, color: '#334155' } },
            tooltip: { callbacks: { title: (it) => { const s = serie[it[0].dataIndex]; return MES[s.month - 1] + '/' + s.year; }, label: (it) => ' ' + it.dataset.label + ': ' + (fmt(it.raw) || '0') } }
          },
          scales: {
            x: { stacked: !!empilhado, grid: { display: false }, ticks: { maxRotation: 0, autoSkip: false, color: '#64748b', font: { size: 11 } } },
            y: { stacked: !!empilhado, beginAtZero: true, grace: '18%', display: false }
          }
        }
      });
    },

    /* ---------- render das abas extras ---------- */
    renderExtra() {
      const box = document.getElementById('comercial-aba-extra');
      if (!box || !this.ABAS_EXTRA.includes(this.state.aba)) return;
      if (!this.state.loaded) { box.innerHTML = ''; return; }
      if (!this.state.unidadesMap) this.carregarUnidadesEstoque();
      this.destroyCharts();
      const aba = this.state.aba;
      if (aba === 'vendas') { box.innerHTML = this.htmlVendas(); this.graficosVendas(); }
      else if (aba === 'distratos' && this.htmlDistratos) { box.innerHTML = this.htmlDistratos(); if (this.graficosDistratos) this.graficosDistratos(); }
      else if (aba === 'estoque' && this.htmlEstoque) { box.innerHTML = this.htmlEstoque(); if (this.graficosEstoque) this.graficosEstoque(); }
      if (window.lucide) window.lucide.createIcons();
    }
  });
})();
