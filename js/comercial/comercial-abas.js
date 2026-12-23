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
  const GRUPOS_PLANO = [['Até 12x', [0, 1], '#105436'], ['13 a 60x', [2, 3, 4, 5], '#1b8253'], ['Acima de 60x', [6, 7, 8], '#f37021']];

  Object.assign(C, {
    ABAS_EXTRA: ['vendas', 'distratos', 'estoque', 'vso', 'reservas'],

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
    areaDe(c) { if (c && c._mega) return Number(c._m2) || 0; const u = this.unidadeDe(c); return u && Number(u.area) > 0 ? Number(u.area) : 0; },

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
      this.conferirEstoqueSienge();
    },
    /** 07/12/2026: obra com venda recente cuja unidade ainda não aparece como vendida na Posição de estoque gravada
     *  (posição desatualizada): lê as unidades dessa obra direto no Sienge e usa na tela (não grava nada). */
    async conferirEstoqueSienge() {
      const porEmp = this.state.estoquePorEmp || {}, mapa = this.state.unidadesMap;
      if (!mapa || this._conferindoEst) return;
      const suspeitas = new Set();
      (this.state.rawMonths || []).forEach((r) => (r.vendas || []).forEach((c) => {
        const u = ((c.salesContractUnits || [])[0] || {}), e = String(this.resolveEnterprise(c).enterpriseId);
        const x = mapa.get(String(u.id));
        if (porEmp[e] && (!x || String(x.commercialStock || '').toUpperCase() === 'D') && !c.cancellationDate) suspeitas.add(e);
      }));
      if (!suspeitas.size || typeof siengeFetchWithRetry !== 'function') { this.gravarFotoEstoque(); return; }
      this._conferindoEst = true;
      this.state.estoqueAoVivo = this.state.estoqueAoVivo || {};
      for (const e of suspeitas) {
        try {
          const units = await this.paginarSienge('/units?enterpriseId=' + encodeURIComponent(e) + '&additionalData=NONE');
          if (!units.length) continue;
          const nov = units.map((u) => ({ id: u.id, name: u.name, enterpriseId: e, commercialStock: u.commercialStock, area: u.privateArea || u.totalArea || null }));
          nov.forEach((u) => mapa.set(String(u.id), u));
          porEmp[e] = Object.assign({}, porEmp[e], { units: nov });
          this.state.estoqueAoVivo[e] = true;
        } catch (err) { /* fica a posição gravada */ }
      }
      this._conferindoEst = false;
      if (this.ABAS_EXTRA.includes(this.state.aba)) this.renderExtra();
      this.gravarFotoEstoque();
    },
    /** 07/12/2026: foto mensal do estoque (comercial_estoque_mensal/AAAA-MM), gravada uma vez por mês na primeira
     *  abertura do Dashboard com o ano atual carregado (já com as obras conferidas no Sienge). Só cria documento novo;
     *  nunca altera um mês já gravado. Guarda só contagens por obra e situação (sem cliente). */
    async gravarFotoEstoque() {
      const B = window.OrionBanco, st = this.state, h = this.todayParts();
      if (!B || !B.db || this._fotoFeita || !st.estoquePorEmp || !st.loaded || Number(st.year) !== h.yNow) return;
      this._fotoFeita = true;
      const id = h.yNow + '-' + String(h.mNow).padStart(2, '0');
      try {
        const ref = B.doc(B.db, 'comercial_estoque_mensal', id);
        const s = await B.getDoc(ref);
        if (s && s.exists()) return;
        const obras = {};
        Object.values(st.estoquePorEmp).forEach((e) => { const c = {}; e.units.forEach((u) => { const k = String(u.commercialStock || '').toUpperCase() || '?'; c[k] = (c[k] || 0) + 1; }); obras[e.id] = { nome: e.nome || '', total: e.units.length, cont: c, aoVivo: !!(st.estoqueAoVivo || {})[e.id] }; });
        await B.setDoc(ref, { mes: id, gravadoEm: new Date().toISOString(), gravadoPor: (window.OrionStore && window.OrionStore.usuario && window.OrionStore.usuario()) || '', posicaoGravadaEm: st.estoqueData || '', obras });
      } catch (e) { this._fotoFeita = false; }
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
      // 09/12/2026: uma tela — cartões clicáveis; gráfico (VGV ou planos) · Top produtos · Planos; listas longas no detalhe
      const { j, B, prod } = this.aggVendas();
      const tk = (b) => (b.n ? b.vgv / b.n : 0), m2 = (b) => (b.area ? b.vgvArea / b.area : 0), pl = (b) => (b.n ? b.parc / b.n : 0), liq = (b) => b.vgv - b.dvgv;
      const semArea = !this.state.unidadesMap;
      const fPl = (v) => this.fDec(v, 1) + 'x';
      const cards = [
        this.kpiClic(this.kpiCard('com-kpi--venda', 'VGV realizado', B.per.vgv, B.ant.vgv, B.ytd.vgv, B.ytdAnt.vgv, (v) => this.fMi(v), 'preço total das vendas (lote + comissão)', false, j.rotP, j.rotY), 'venda', 'vendas por produto e contrato'),
        this.kpiClic(this.kpiCard('com-kpi--var', 'VGV líquido', liq(B.per), liq(B.ant), liq(B.ytd), liq(B.ytdAnt), (v) => this.fMi(v), 'VGV das vendas − VGV dos contratos distratados', false, j.rotP, j.rotY), 'saldo', 'vendas e distratos por produto e contrato'),
        this.kpiClic(this.kpiCard('com-kpi--rel', 'Ticket médio', tk(B.per), tk(B.ant), tk(B.ytd), tk(B.ytdAnt), (v) => this.fRs(v), 'VGV realizado ÷ nº de vendas', false, j.rotP, j.rotY), 'venda'),
        this.kpiClic(this.kpiCard('com-kpi--m2', 'R$ / m² vendido', m2(B.per), m2(B.ant), m2(B.ytd), m2(B.ytdAnt), (v) => (semArea ? '…' : this.fRs(v, 2)), semArea ? 'lendo o m² das unidades…' : 'VGV realizado ÷ m² vendido', false, j.rotP, j.rotY), 'venda'),
        this.kpiClic(this.kpiCard('com-kpi--plano', 'Plano médio', pl(B.per), pl(B.ant), pl(B.ytd), pl(B.ytdAnt), fPl, 'nº de parcelas ÷ nº de vendas', false, j.rotP, j.rotY), 'venda')
      ].join('');
      const comPlano = B.per.curto + B.per.longo;
      // 09/12/2026: 3 grupos no lugar das 9 faixas
      const barras = this.barrasDet(GRUPOS_PLANO.map(([nome, ix, cor], g) => [nome, ix.reduce((t, i) => t + B.per.faixas[i], 0), cor, 'g' + g]), comPlano, 'detFaixaPlano');
      const top = prod.filter((x) => x.n > 0).sort((a, b) => b.n - a.n || b.vgv - a.vgv);
      const linhas = top.slice(0, 8).map((x, i) => `<tr class="is-clicavel" tabindex="0" role="button" title="Ver os contratos" onclick="ComercialApp.detProdutoTipo(${this.esc(JSON.stringify(x.nome))}, 'venda')"><td class="com-vnd-pos">${i + 1}º</td><td class="com-vnd-prod">${this.prodLabelHtml(x.id, x.nome)}</td>
        <td>${this.fmtInt(x.n)}</td><td>${this.fMi(x.vgv)}</td><td>${this.fRs(x.n ? x.vgv / x.n : 0)}</td></tr>`).join('');
      const g = this.state.grafVnd === 'planos' ? 'planos' : 'vgv';
      return `<div class="com-dash-kpis com-dash-kpis--5">${cards}</div>
        <div class="com-tela3">
          <div class="com-vel-card com-tela3-graf"><div class="com-dash-card-head"><h3>${g === 'planos' ? 'Vendas por plano' : 'VGV realizado × distratado'}</h3>${this.segHtml('setGrafVnd', [['vgv', 'VGV'], ['planos', 'Planos']], g)}</div>
            <div class="com-dash-chartbox"><canvas id="${g === 'planos' ? 'com-vnd-planos' : 'com-vnd-vgv'}"></canvas></div>
            <p class="com-dash-dica">${g === 'planos' ? 'Curto: até 48x · longo: acima de 48x.' : 'R$ milhões por mês.'} Clique numa barra para ver os produtos e contratos do mês.</p></div>
          <div class="com-vel-card"><h3>Top produtos</h3><p>${this.esc(j.rotP)} · ${j.year}, pelo nº de vendas. Clique para ver os contratos.</p>
            <div class="com-vel-scroll com-tela3-tab"><table class="cc-table com-vnd-table com-tela3-t"><colgroup><col style="width:28px"><col><col style="width:50px"><col style="width:64px"><col style="width:78px"></colgroup><thead><tr><th></th><th class="l">Produto</th><th>Vendas</th><th>VGV</th><th>Ticket</th></tr></thead>
            <tbody>${linhas || '<tr><td colspan="5">Nenhuma venda no período.</td></tr>'}</tbody></table></div>
            ${this.rodapeDet([['Todos os produtos', 'detVendasProdutos()'], ['VGV líquido por mês', 'detVgvLiquido()']])}</div>
          <div class="com-vel-card"><h3>Planos contratados</h3>
            <p>${this.esc(j.rotP)} · ${j.year}. Curto ${this.fmtInt(B.per.curto)} · ${this.fPc(comPlano ? (B.per.curto / comPlano) * 100 : null)} · longo ${this.fmtInt(B.per.longo)} · ${this.fPc(comPlano ? (B.per.longo / comPlano) * 100 : null)}. Clique numa faixa para ver os contratos.</p>
            <div class="com-vel-planos">${barras}</div></div>
        </div>`;
    },
    setGrafVnd(g) { this.state.grafVnd = g; this.renderExtra(); },

    graficosVendas() {
      const { serie } = this.aggVendas();
      const labels = serie.map((s) => MES[s.month - 1]);
      this._grafClique = { 'com-vnd-vgv': (s) => this.detMes(s.year, s.month, 'venda'), 'com-vnd-planos': (s) => this.detMes(s.year, s.month, 'venda') };
      if (this.state.grafVnd === 'planos') {
        this.graficoBarras('com-vnd-planos', serie, labels, [
          { label: 'Curto (até 48x)', data: serie.map((s) => s.curto), backgroundColor: COR_OK, stack: 'p' },
          { label: 'Longo (acima de 48x)', data: serie.map((s) => s.longo), backgroundColor: COR_L, stack: 'p' }
        ], (v) => (v ? Math.round(v).toLocaleString('pt-BR') : ''), true);
        return;
      }
      this.graficoBarras('com-vnd-vgv', serie, labels, [
        { label: 'VGV realizado', data: serie.map((s) => s.vgv / 1e6), backgroundColor: COR_V },
        { label: 'VGV distratado', data: serie.map((s) => s.dvgv / 1e6), backgroundColor: COR_D }
      ], (v) => this.fDec(v, 1));
    },

    /* detalhes da aba Vendas */
    detProdutoTipo(nome, tipo) {
      const j = this.janelas();
      const id = (this.detContratos(j.per, tipo, nome)[0] || {}).c;
      MlDetalhe.abrir(this.nivelContratos(this.prodLabel(id ? this.resolveEnterprise(id).enterpriseId : '', nome) + ' · ' + j.rotP + '/' + j.year, j.per, tipo, nome));
    },
    detFaixaPlano(i) {
      const j = this.janelas();
      if (/^g\d$/.test(String(i))) {
        const [nome, ix] = GRUPOS_PLANO[Number(String(i).slice(1))];
        MlDetalhe.abrir(this.nivelContratos('Planos ' + nome.toLowerCase() + ' · ' + j.rotP + '/' + j.year, j.per, 'venda', null, (c) => { const p = this.parcelasTodas(c); return p > 0 && ix.indexOf(this.faixaDe(p)) >= 0; }));
        return;
      }
      const k = Number(i);
      MlDetalhe.abrir(this.nivelContratos('Planos ' + FAIXAS[k][1].toLowerCase() + ' · ' + j.rotP + '/' + j.year, j.per, 'venda', null, (c) => { const p = this.parcelasTodas(c); return p > 0 && this.faixaDe(p) === k; }));
    },
    detVendasProdutos() {
      const { j, prod } = this.aggVendas();
      const L = prod.filter((x) => x.n > 0 || x.dn > 0).sort((a, b) => b.n - a.n || b.vgv - a.vgv);
      const T = L.reduce((t, x) => ({ n: t.n + x.n, vgv: t.vgv + x.vgv, dn: t.dn + x.dn, dvgv: t.dvgv + x.dvgv }), { n: 0, vgv: 0, dn: 0, dvgv: 0 });
      const rs = (v) => this.detRs(v);
      MlDetalhe.abrir({
        titulo: 'Vendas por produto · ' + j.rotP + '/' + j.year,
        conteudo: {
          resumo: [{ rot: 'Vendas', val: this.fmtInt(T.n) }, { rot: 'VGV realizado', val: rs(T.vgv) }, { rot: 'Distratos', val: this.fmtInt(T.dn) }, { rot: 'VGV líquido', val: rs(T.vgv - T.dvgv) }],
          aviso: 'Clique num produto para ver os contratos de venda.',
          colunas: [{ rot: 'Produto' }, { rot: 'Vendas', cls: 'is-right', larg: '70px' }, { rot: 'VGV', cls: 'is-right', larg: '120px' }, { rot: 'Ticket médio', cls: 'is-right', larg: '110px' }, { rot: 'R$/m²', cls: 'is-right', larg: '90px' }, { rot: 'Plano médio', cls: 'is-right', larg: '86px' }, { rot: '% curto', cls: 'is-right', larg: '70px' }, { rot: 'Distratos', cls: 'is-right', larg: '76px' }, { rot: 'VGV distratado', cls: 'is-right', larg: '120px' }],
          linhas: L.map((x) => ({ cels: [this.detProdTxt(x.id, x.nome), this.fmtInt(x.n), rs(x.vgv), rs(x.n ? x.vgv / x.n : 0), x.area ? this.fRs(x.vgvArea / x.area, 2) : '—', x.n ? this.fDec(x.parc / x.n, 1) + 'x' : '—', this.fPc(x.n ? (x.curto / x.n) * 100 : null), this.fmtInt(x.dn), rs(x.dvgv)],
            abrir: x.n ? () => MlDetalhe.descer(this.nivelContratos(this.prodLabel(x.id, x.nome), j.per, 'venda', x.nome)) : null })),
          total: ['Total', this.fmtInt(T.n), rs(T.vgv), rs(T.n ? T.vgv / T.n : 0), '', '', '', this.fmtInt(T.dn), rs(T.dvgv)],
          compacto: true
        }
      });
    },
    /** VGV líquido por produto e mês (como a página "VGV Líquido" do BI), agora na janela de detalhe. */
    detVgvLiquido() {
      const j = this.janelas();
      const sel = j.months.slice().sort((a, b) => a - b), mapa = {};
      this.mesesTratados().forEach((r) => {
        if (r.year !== j.year || sel.indexOf(r.month) < 0) return;
        const add = (c, sinal) => { const { name, enterpriseId } = this.resolveEnterprise(c); const o = mapa[name] || (mapa[name] = { id: enterpriseId, nome: name, m: {}, b: 0, d: 0 }); const v = this.vgvDe(c); o.m[r.month] = (o.m[r.month] || 0) + sinal * v; if (sinal > 0) o.b += v; else o.d += v; };
        r.vendas.forEach((c) => add(c, 1)); r.distratos.forEach((c) => add(c, -1));
      });
      const L = Object.values(mapa).sort((a, b) => (b.b - b.d) - (a.b - a.d));
      const mil = (v) => (v ? (v / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 0 }) : '–');
      const tot = { m: {}, b: 0, d: 0 }; L.forEach((o) => { tot.b += o.b; tot.d += o.d; sel.forEach((m) => { tot.m[m] = (tot.m[m] || 0) + (o.m[m] || 0); }); });
      const cels = (o, nome) => [nome, ...sel.map((m) => mil(o.m[m] || 0)), mil(o.b), mil(-o.d), `<b>${mil(o.b - o.d)}</b>`];
      MlDetalhe.abrir({
        titulo: 'VGV líquido por produto e mês · ' + j.rotP + '/' + j.year,
        conteudo: {
          aviso: 'R$ mil. Cada mês = VGV das vendas − VGV dos contratos distratados (valor real do contrato cancelado). Clique num produto para ver os contratos.',
          colunas: [{ rot: 'Produto' }, ...sel.map((m) => ({ rot: MES[m - 1], cls: 'is-right', larg: '70px' })), { rot: 'VGV bruto', cls: 'is-right', larg: '92px' }, { rot: 'VGV distratado', cls: 'is-right', larg: '104px' }, { rot: 'VGV líquido', cls: 'is-right', larg: '96px' }],
          linhas: L.map((o) => ({ cels: cels(o, this.detProdTxt(o.id, o.nome)), abrir: () => MlDetalhe.descer(this.nivelContratos(this.prodLabel(o.id, o.nome), j.per, 'ambos', o.nome)) })),
          total: cels(tot, 'Total'),
          compacto: true, vazio: 'Nenhuma venda ou distrato no período.'
        }
      });
    },

    /** Barras mensais no padrão do Resumo (dois anos, rótulos em cima, ano embaixo). */
    graficoBarras(id, serie, labels, datasets, fmt, empilhado, opcoes) {
      const semAno = !!(opcoes && opcoes.semAno), totalTopo = !!(opcoes && opcoes.totalTopo);
      const el = document.getElementById(id);
      if (!el || typeof Chart === 'undefined') return;
      const rot = {
        id: 'comExtraLabels',
        afterDatasetsDraw(chart) {
          const { ctx } = chart;
          if (totalTopo) {
            // 09/12/2026: barra empilhada só com o total em cima (a divisão aparece ao passar o mouse)
            (chart.data.labels || []).forEach((l, i) => {
              let tot = 0, topo = null, x = null;
              chart.data.datasets.forEach((ds, di) => {
                const meta = chart.getDatasetMeta(di);
                if (!meta || meta.hidden) return;
                const v = Number(ds.data[i]) || 0, bar = meta.data[i];
                if (!v || !bar) return;
                tot += v; x = bar.x; topo = topo == null ? bar.y : Math.min(topo, bar.y);
              });
              const t = tot ? fmt(tot) : '';
              if (!t || topo == null) return;
              ctx.save(); ctx.font = '700 10px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
              ctx.fillStyle = '#1c2e24'; ctx.fillText(t, x, topo - 3); ctx.restore();
            });
            return;
          }
          chart.data.datasets.forEach((ds, di) => {
            const meta = chart.getDatasetMeta(di);
            if (!meta || meta.hidden || ds.semRotulo) return;
            meta.data.forEach((bar, i) => {
              const v = ds.data[i];
              if (!v) return;
              const t = fmt(v);
              if (!t) return;
              // 09/12/2026: gráfico estreito (3 colunas): sem rótulo quando a barra é fina demais; o valor fica no passar do mouse
              if ((bar.width || 0) < (empilhado ? 14 : 11)) return;
              ctx.save();
              ctx.font = '700 10px Inter, system-ui, sans-serif';
              ctx.textAlign = 'center';
              if (empilhado) {
                const h = Math.abs(bar.base - bar.y);
                if (h < 13) { ctx.restore(); return; }
                ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle';
                ctx.fillText(t, bar.x, (bar.y + bar.base) / 2);
              } else {
                ctx.fillStyle = ds.rotuloCor || ds.backgroundColor; ctx.textBaseline = 'bottom';
                ctx.fillText(t, bar.x, bar.y - 3);
              }
              ctx.restore();
            });
          });
        }
      };
      this.state.charts[id] = new Chart(el, {
        type: 'bar',
        plugins: semAno ? [rot] : [rot, this.chartYearAxisPlugin(serie)],
        data: { labels, datasets: datasets.map((d) => Object.assign({ borderRadius: 0, borderSkipped: false, maxBarThickness: 34 }, d)) },
        options: {
          responsive: true, maintainAspectRatio: false, clip: false,
          interaction: { mode: 'index', intersect: false },
          // 09/12/2026: clique numa barra abre o detalhe do mês (quando a aba define this._grafClique[id])
          onClick: (evt, els, chart) => {
            const f = this._grafClique && this._grafClique[id];
            const hit = f ? chart.getElementsAtEventForMode(evt, 'index', { intersect: false }, true)[0] : null;
            if (hit && serie[hit.index]) f(serie[hit.index]);
          },
          onHover: (evt, els) => { if (this._grafClique && this._grafClique[id] && evt && evt.native && evt.native.target) evt.native.target.style.cursor = els && els.length ? 'pointer' : 'default'; },
          layout: { padding: { top: 18, bottom: semAno ? 4 : 28 } },
          datasets: { bar: { categoryPercentage: 0.72, barPercentage: 0.86 } },
          plugins: {
            legend: { position: el.parentElement && el.parentElement.clientWidth < 760 ? 'top' : 'right', align: 'end', labels: { boxWidth: 10, usePointStyle: true, pointStyle: 'circle', padding: 12, color: '#334155' } },
            tooltip: { callbacks: { title: (it) => { const s = serie[it[0].dataIndex]; return semAno ? MES[s.month - 1] : MES[s.month - 1] + '/' + s.year; }, label: (it) => ' ' + it.dataset.label + ': ' + (fmt(it.raw) || '0') } }
          },
          scales: {
            x: { stacked: !!empilhado, grid: { display: false }, ticks: { maxRotation: 0, autoSkip: !!(el.parentElement && el.parentElement.clientWidth < 760), autoSkipPadding: 6, color: '#64748b', font: { size: 11 } } },
            y: { stacked: !!empilhado, beginAtZero: true, grace: '18%', display: false }
          }
        }
      });
    },

    /* ---------- aba Distratos ---------- */
    /** Cadastro de motivos (Id, Descrição, Classificação), o mesmo da lista "Motivo de cancelamentos" do BI. */
    MOTIVOS_PADRAO: [
      ['01', 'Desemprego', 'Financeiros'], ['02', 'Motivo de saúde', 'Saúde'], ['03', 'Mudança de cidade', 'Plano Pessoal'], ['04', 'Falecimento', 'Saúde'],
      ['05', 'Padrão construtivo', 'Produto'], ['06', 'Separação do casal', 'Plano Pessoal'], ['07', 'Prazo entrega', 'Produto'], ['08', 'Redução salarial', 'Financeiros'],
      ['09', 'Compra por impulso', 'Plano Pessoal'], ['10', 'Permuta', 'Produto'], ['11', 'Não informado', 'Outros'], ['12', 'Sem retorno do cliente', 'Produto'],
      ['13', 'Não cumpriu acordo', 'Financeiros'], ['14', 'Não aceitou negociação', 'Financeiros'], ['15', 'Reintegração de posse', 'Financeiros'],
      ['16', 'Contrato Reemitido', 'Financeiros'], ['17', 'Distrato via Judicial', 'Financeiros'], ['18', 'ADM Ellenco', 'ADM Ellenco'],
      ['20', 'Topografia do Lote', 'Produto'], ['21', 'Divergência na Negociação', 'Financeiros'], ['22', 'Optou por casa pronta', 'Produto'],
      ['23', 'Lei Arrependimento 7 dias', 'Financeiros'], ['24', 'Contrato Nulo', 'Outros'],
      ['AN', 'Não especificado', 'Outros'], ['ÃO', 'Não especificado', 'Outros'], ['EC', 'Não especificado', 'Outros'], ['EI', 'Não especificado', 'Outros'],
      ['ES', 'Não especificado', 'Outros'], ['EU', 'Não especificado', 'Outros'], ['IS', 'Não especificado', 'Outros'], ['LI', 'Não especificado', 'Outros'],
      ['OR', 'Não especificado', 'Outros'], ['3', 'Não especificado', 'Outros'], ['CA', 'Não especificado', 'Outros']
    ].map(([id, descricao, classificacao]) => ({ id, descricao, classificacao })),
    CLASSIFICACOES: ['Financeiros', 'Plano Pessoal', 'Produto', 'Saúde', 'ADM Ellenco', 'Outros'],

    async carregarMotivos() {
      if (this.state.motivos || this._lendoMotivos) return;
      this._lendoMotivos = true;
      let itens = null, versao = 0;
      try {
        if (window.OrionStore) { const r = await window.OrionStore.ler('comercial_motivos_distrato', null); itens = r.itens; versao = r.versao || 0; }
      } catch (e) { itens = null; }
      this._lendoMotivos = false;
      this.state.motivos = Array.isArray(itens) && itens.length ? itens : this.MOTIVOS_PADRAO.slice();
      this.state.motivosVersao = versao;
      this.state.motivosGravados = Array.isArray(itens) && itens.length > 0;
      if (this.state.aba === 'distratos') this.renderExtra();
    },
    /** Motivo e iniciativa a partir do texto do Sienge, pela mesma regra do Power Query do BI. */
    motivoDe(c) {
      const m = String((c && c.cancellationReason) || '').toUpperCase().trim();
      let id;
      if (/PERMUTA|AMORTIZ|ABATER|ABATIMENTO/.test(m)) id = '10';
      else if (m.includes('DESEMPREG')) id = '01';
      else if (m.includes('FALEC')) id = '04';
      else if (m.includes('MUDANÇA') || m.includes('CIDADE')) id = '03';
      else if (m.includes('DOENÇA')) id = '02';
      else id = (m.charAt(1) === '-' ? m.slice(2, 4) : m.slice(1, 3)).trim();
      let ini;
      if (m.includes('INICIATIVA DO CLIENTE') || m.includes('INICIATIVA DA CLIENTE')) ini = 'Cliente';
      else if (m.includes('INICIATIVA DA EMPRESA')) ini = 'Empresa';
      else if (m.startsWith('1')) ini = 'Cliente';
      else if (m.startsWith('2')) ini = 'Empresa';
      else if (m.includes('CARTA') || m.includes('INICIATIVA DA COBRANÇA')) ini = 'Empresa';
      else if (m.includes('POR INICIATIVA DA ESPOSA') || m.includes('CLIENTE ADIMPLENTE')) ini = 'Cliente';
      else ini = 'Não especificado';
      const cad = (this.state.motivos || this.MOTIVOS_PADRAO).find((x) => String(x.id) === id);
      if (cad && cad.classificacao === 'ADM Ellenco') ini = 'ADM Ellenco';
      return { id, texto: m, descricao: cad ? cad.descricao : 'Não especificado', classificacao: cad ? cad.classificacao : 'Outros', iniciativa: ini };
    },
    percMl(entId) {
      if (!this._pmlCache) { try { this._pmlCache = JSON.parse(localStorage.getItem('crm_centros_custo_custom') || '{}') || {}; } catch (e) { this._pmlCache = {}; } }
      const x = this._pmlCache[entId] || this._pmlCache[String(entId)];
      const p = x && Number(x.perc_ml);
      return p > 0 && p <= 100 ? p / 100 : 1;
    },
    /** Dados do distrato no padrão do BI: restituição (título de devolução), tempo de contrato e % pago. */
    infoDistrato(c) {
      const mot = this.motivoDe(c);
      const tit = c.cancellationPayableBillId;
      const dev = Number(c.totalCancellationAmount) || 0;
      const { enterpriseId } = this.resolveEnterprise(c);
      // BI: com parceiro, a devolução lançada é só a parte da empresa; soma a do parceiro (exceto títulos a partir de 99189, já cheios)
      const pml = this.percMl(enterpriseId);
      const restit = tit ? (Number(tit) >= 99189 || pml >= 1 ? dev : dev / pml) : 0;
      const ini = String(c.contractDate || c.issueDate || '').slice(0, 10), fim = String(c.cancellationDate || '').slice(0, 10);
      const dias = ini && fim ? Math.round((new Date(fim + 'T12:00:00') - new Date(ini + 'T12:00:00')) / 864e5) : null;
      const faixaT = dias == null ? null : dias <= 180 ? 0 : dias <= 365 ? 1 : dias <= 730 ? 2 : dias <= 1095 ? 3 : dias <= 1520 ? 4 : 5;
      const conds = c.paymentConditions || [];
      const total = conds.reduce((s, x) => s + (Number(x.totalValueInterest) || Number(x.totalValue) || 0), 0);
      const pago = conds.reduce((s, x) => s + (Number(x.amountPaid) || 0), 0);
      const pp = total > 0 ? pago / total : 0;
      const faixaP = pp <= 0 ? 0 : pp <= 0.05 ? 1 : pp <= 0.15 ? 2 : pp <= 0.3 ? 3 : pp <= 0.5 ? 4 : 5;
      const tipo = mot.iniciativa === 'ADM Ellenco' ? 'ADM Ellenco' : tit ? 'Com restituição' : 'Sem restituição';
      return { mot, restit, dias, faixaT, pp, faixaP, tipo, vgv: this.vgvDe(c) };
    },
    aggDistratos() {
      const j = this.janelas();
      const novo = () => ({ n: 0, vgv: 0, restit: 0, comRest: 0, vendas: 0 });
      const B = { per: novo(), ant: novo(), ytd: novo(), ytdAnt: novo() };
      const INI = ['Cliente', 'Empresa', 'Não especificado', 'ADM Ellenco'];
      const serie = this.serieVazia(j, () => { const o = {}; INI.forEach((k) => { o[k] = 0; }); return o; });
      const idx = (r) => (r.year === j.year - 1 ? r.month - 1 : 12 + r.month - 1);
      const motivos = {}, classes = {}, inis = {}, tempo = [0, 0, 0, 0, 0, 0], pago = [0, 0, 0, 0, 0, 0], prod = {}, lista = [], prodYtd = {};
      this.mesesTratados().forEach((r) => {
        const alvos = Object.keys(B).filter((k) => j[k](r)).map((k) => B[k]);
        alvos.forEach((b) => { b.vendas += r.vendas.length; });
        const s = j.serie(r) ? serie[idx(r)] : null;
        r.distratos.forEach((c) => {
          const x = this.infoDistrato(c);
          alvos.forEach((b) => { b.n += 1; b.vgv += x.vgv; b.restit += x.restit; if (x.tipo === 'Com restituição') b.comRest += 1; });
          if (s) s[x.mot.iniciativa] += 1;
          if (j.ytd(r)) { const pe = this.resolveEnterprise(c); const q = prodYtd[pe.name] || (prodYtd[pe.name] = { id: pe.enterpriseId, nome: pe.name, n: 0, vgv: 0, vendas: 0 }); q.n += 1; q.vgv += x.vgv; }
          if (!j.per(r)) return;
          const km = x.mot.descricao;
          const mm = motivos[km] || (motivos[km] = { nome: km, classe: x.mot.classificacao, n: 0 }); mm.n += 1;
          classes[x.mot.classificacao] = (classes[x.mot.classificacao] || 0) + 1;
          inis[x.mot.iniciativa] = (inis[x.mot.iniciativa] || 0) + 1;
          if (x.faixaT != null) tempo[x.faixaT] += 1;
          pago[x.faixaP] += 1;
          const { name, enterpriseId } = this.resolveEnterprise(c);
          const p = prod[name] || (prod[name] = { id: enterpriseId, nome: name, n: 0, vgv: 0, restit: 0, cliente: 0, vendas: 0 });
          p.n += 1; p.vgv += x.vgv; p.restit += x.restit; if (x.mot.iniciativa === 'Cliente') p.cliente += 1;
          const u = ((c.salesContractUnits || [])[0] || {}).name || '';
          lista.push({ c, x, prod: name, id: enterpriseId, unidade: u });
        });
        if (j.per(r)) r.vendas.forEach((c) => { const { name, enterpriseId } = this.resolveEnterprise(c); if (prod[name]) prod[name].vendas += 1; else prod[name] = { id: enterpriseId, nome: name, n: 0, vgv: 0, restit: 0, cliente: 0, vendas: 1 }; });
        if (j.ytd(r)) r.vendas.forEach((c) => { const pe = this.resolveEnterprise(c); if (prodYtd[pe.name]) prodYtd[pe.name].vendas += 1; else prodYtd[pe.name] = { id: pe.enterpriseId, nome: pe.name, n: 0, vgv: 0, vendas: 1 }; });
      });
      return { j, B, serie, INI, motivos: Object.values(motivos), classes, inis, tempo, pago, prod: Object.values(prod), prodYtd: Object.values(prodYtd), lista };
    },
    barrasHtml(itens, total, cor) {
      return itens.map(([nome, n, c]) => {
        const p = total ? (n / total) * 100 : 0;
        return `<div class="com-vel-bar com-dis-bar"><span title="${this.esc(nome)}">${this.esc(nome)}</span><i><b style="width:${p.toFixed(1)}%;background:${c || cor}"></b></i><em>${this.fmtInt(n)} · ${this.fPc(total ? p : null)}</em></div>`;
      }).join('') || '<p>Nenhum distrato no período.</p>';
    },
    /** Nº de parcelas vencidas no cancelamento (regra do BI, relatório 4929 "Parcelas canceladas"): parcelas baixadas pelo
     *  distrato com vencimento até a data da baixa. Lê o título do contrato no Sienge; guarda neste navegador (o distrato não muda). */
    FAIXAS_VENC: ['0', '1', '2 a 3', '4 a 6', '7 a 10', '10+'],
    faixaVenc(n) { return n == null ? null : n <= 0 ? '0' : n === 1 ? '1' : n <= 3 ? '2 a 3' : n <= 6 ? '4 a 6' : n <= 10 ? '7 a 10' : '10+'; },
    vencidasDe(c) {
      if (c._mega) return { n: null, faixa: '10+' }; // BI: distratos do MEGA entram na faixa 10+
      const v = (this.state.vencidas || {})[String(c.id)];
      return v == null ? null : { n: v, faixa: this.faixaVenc(v) };
    },
    /* 10/12/2026: dias de atraso no cancelamento (aging): da parcela vencida mais antiga até a baixa do distrato.
       Guardado à parte (com_venc_dias_v1) para não mexer no formato de com_venc_v1. 0 = em dia; -1 = sem título. */
    diasAtrasoDistrato(c) {
      if (c._mega) return null;
      const d = (this.state.vencDias || {})[String(c.id)];
      return d == null ? null : d;
    },
    async carregarVencidas(lista) {
      const st = this.state;
      if (!st.vencidas) { try { st.vencidas = JSON.parse(localStorage.getItem('com_venc_v1') || '{}'); } catch (e) { st.vencidas = {}; } }
      if (!st.vencDias) { try { st.vencDias = JSON.parse(localStorage.getItem('com_venc_dias_v1') || '{}'); } catch (e) { st.vencDias = {}; } }
      if (st.vencLendo) return;
      const fila = lista.filter((c) => !c._mega && c.id != null && (st.vencidas[String(c.id)] == null || st.vencDias[String(c.id)] == null)).map((c) => c.id);
      if (!fila.length) return;
      st.vencLendo = true; st.vencFalta = fila.length;
      const guardar = () => {
        try { localStorage.setItem('com_venc_v1', JSON.stringify(st.vencidas)); } catch (e) { /* sem espaço */ }
        try { localStorage.setItem('com_venc_dias_v1', JSON.stringify(st.vencDias)); } catch (e) { /* sem espaço */ }
      };
      const um = async (id) => {
        const sc = await window.siengeFetchWithRetry('/sales-contracts/' + id);
        const rb = sc && sc.receivableBillId;
        if (!rb) return { n: -1, d: -1 };
        const ex = await window.siengeFetchWithRetry(`/bulk-data/v1/customer-extract-history?startDueDate=1996-01-01&endDueDate=2099-12-31&billReceivableId=${rb}&documentsId=CT&includeRemadeInstallments=false&includeCanceledInstallments=true&includeRevokedInstallments=true&includeRenegotiatedDischarge=false`);
        let n = 0, d = 0;
        ((ex && ex.data) || []).forEach((b) => (b.installments || []).forEach((i) => {
          const due = String(i.dueDate || '').slice(0, 10);
          const baixa = (i.receipts || []).filter((r) => r && /distrato/i.test(String(r.type || '')) && r.date).map((r) => String(r.date).slice(0, 10)).sort()[0];
          if (baixa && due && due <= baixa) {
            n++;
            const dias = Math.round((new Date(baixa + 'T12:00:00') - new Date(due + 'T12:00:00')) / 864e5);
            if (dias > d) d = dias;
          }
        }));
        return { n, d };
      };
      const trab = async () => {
        while (fila.length) {
          const id = fila.shift();
          try { const r = await um(id); st.vencidas[String(id)] = r.n; st.vencDias[String(id)] = r.d; } catch (e) { /* tenta de novo na próxima abertura */ }
          st.vencFalta = fila.length;
          if (fila.length % 15 === 0) { guardar(); if (st.aba === 'distratos') this.renderExtra(); }
        }
      };
      await Promise.all([trab(), trab(), trab()]);
      guardar();
      st.vencLendo = false; st.vencFalta = 0;
      if (st.aba === 'distratos') this.renderExtra();
    },
    htmlDistratos() {
      // 09/12/2026: uma tela — cartões clicáveis; gráfico por iniciativa · barras com seletor · por produto; listas no detalhe
      if (!this.state.motivos) { this.carregarMotivos(); return '<div class="com-vel-card com-vel-load"><p>Lendo o cadastro de motivos…</p></div>'; }
      const A = this.aggDistratos(), { j, B } = A;
      const taxa = (b) => (b.vendas ? (b.n / b.vendas) * 100 : 0), pRest = (b) => (b.n ? (b.comRest / b.n) * 100 : 0);
      const fN = (v) => this.fmtInt(v), fP = (v) => this.fDec(v, 1) + '%';
      const cards = [
        this.kpiCard('com-kpi--distrato', 'Distratos', B.per.n, B.ant.n, B.ytd.n, B.ytdAnt.n, fN, 'contratos cancelados (data do cancelamento)', true, j.rotP, j.rotY),
        this.kpiCard('com-kpi--distrato', 'Taxa de distrato', taxa(B.per), taxa(B.ant), taxa(B.ytd), taxa(B.ytdAnt), fP, 'distratos ÷ vendas do período', true, j.rotP, j.rotY),
        this.kpiCard('com-kpi--distrato', 'VGV distratado', B.per.vgv, B.ant.vgv, B.ytd.vgv, B.ytdAnt.vgv, (v) => this.fMi(v), 'preço total da venda dos contratos cancelados', true, j.rotP, j.rotY),
        this.kpiCard('com-kpi--plano', 'Restituição total', B.per.restit, B.ant.restit, B.ytd.restit, B.ytdAnt.restit, (v) => this.fMi(v), 'título de devolução (com a parte do parceiro)', true, j.rotP, j.rotY),
        this.kpiCard('com-kpi--rel', '% com restituição', pRest(B.per), pRest(B.ant), pRest(B.ytd), pRest(B.ytdAnt), fP, 'distratos com título de devolução', true, j.rotP, j.rotY)
      ].map((h) => this.kpiClic(h, 'distrato', 'distratos por produto e contrato')).join('');
      const tot = B.per.n;
      if (!this.state.vencidas || A.lista.some((l) => !l.c._mega && this.state.vencidas[String(l.c.id)] == null)) setTimeout(() => this.carregarVencidas(A.lista.map((l) => l.c)), 0);
      const dim = this.state.disDim || 'motivo';
      const D = this.dimDistrato(dim, A);
      // 09/12/2026: a tabela acompanha o botão "mês | Acumulado"
      const per = this.state.acum ? { rot: j.rotY, prod: A.prodYtd } : { rot: j.rotP, prod: A.prod };
      const top = per.prod.filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
      const linhasP = top.slice(0, 6).map((x) => `<tr class="is-clicavel" tabindex="0" role="button" title="${this.esc(this.prodLabel(x.id, x.nome))} · VGV distratado ${this.fMi(x.vgv)} · ver os contratos" onclick="ComercialApp.detProdutoTipo(${this.esc(JSON.stringify(x.nome))}, 'distrato')"><td class="com-vnd-prod">${this.prodLabelHtml(x.id, x.nome)}</td><td>${fN(x.n)}</td><td>${this.fPc(x.vendas ? (x.n / x.vendas) * 100 : null)}</td></tr>`).join('');
      const DIMS = [['motivo', 'Motivo'], ['classe', 'Classificação'], ['iniciativa', 'Iniciativa'], ['tempo', 'Tempo de contrato'], ['pago', '% pago'], ['venc', 'Parcelas vencidas']];
      const pot = this.state.potenciais ? ` (${this.fmtInt(this.state.potenciais.filter((t) => !t.subj).length)})` : '';
      return `<div class="com-dash-kpis com-dash-kpis--5">${cards}</div>
        <div class="com-tela3">
          <div class="com-vel-card com-tela3-graf"><div class="com-dash-card-head"><h3>Distratos por iniciativa</h3><span class="com-dash-card-sub">nº de contratos por mês · ${j.year}</span></div>
            <div class="com-dash-chartbox"><canvas id="com-dis-ini"></canvas></div>
            <p class="com-dash-dica">Clique numa barra para ver os produtos e contratos do mês.</p></div>
          <div class="com-vel-card"><div class="com-dash-card-head"><h3>Distratos por</h3>
              <select class="com-dim-sel" aria-label="Distratos por" onchange="ComercialApp.setDimDistrato(this.value)">${DIMS.map(([k, r]) => `<option value="${k}"${k === dim ? ' selected' : ''}>${r}</option>`).join('')}</select></div>
            <p class="com-dis-dim-nota" title="${this.esc(D.nota.replace(/<[^>]+>/g, ''))}">${D.nota}</p>
            <div class="com-vel-planos">${this.barrasDet(D.itens.slice(0, 6), D.total, 'detDimDistrato')}</div>
            ${this.rodapeDet(D.itens.length > 6 ? [['Todos (' + fN(D.itens.length) + ')', 'detDimTodos()']] : [], 'Clique numa barra para ver os contratos.')}</div>
          <div class="com-vel-card"><h3>Por produto</h3><p>${this.esc(per.rot)} · ${j.year}. Taxa = distratos ÷ vendas do produto.</p>
            <div class="com-vel-scroll com-tela3-tab"><table class="cc-table com-vnd-table com-tela3-t"><colgroup><col><col style="width:66px"><col style="width:62px"></colgroup><thead><tr><th class="l">Produto</th><th>Distratos</th><th>Taxa</th></tr></thead>
            <tbody>${linhasP || '<tr><td colspan="3">Nenhum distrato no período.</td></tr>'}</tbody></table></div>
            ${this.rodapeDet([['Todos os produtos', 'detDistratosProdutos()'], ['Contratos distratados (' + fN(A.lista.length) + ')', "detKpiContratos('distrato')"], ['Cancelamentos potenciais' + pot, 'detPotenciais()']])}</div>
        </div>`;
    },
    setDimDistrato(d) { this.state.disDim = d; this.renderExtra(); },
    /** Barras da dimensão escolhida: [nome, n, cor, chave] e o filtro de cada chave (para abrir os contratos). */
    dimDistrato(dim, A) {
      const tot = A.B.per.n;
      const CORI = { Cliente: '#105436', Empresa: '#f37021', 'Não especificado': '#94a3b8', 'ADM Ellenco': '#ff9d5c' };
      const CORC = { Financeiros: '#f37021', 'Plano Pessoal': '#105436', Produto: '#ff9d5c', 'Saúde': '#1b8253', 'ADM Ellenco': '#475569', Outros: '#94a3b8' };
      const TEMPO = ['1 a 6 meses', '7 a 12 meses', '13 a 24 meses', '25 a 36 meses', '37 a 50 meses', 'mais de 50 meses'];
      const PAGO = ['0%', 'até 5%', 'até 15%', 'até 30%', 'até 50%', 'mais de 50%'];
      if (dim === 'classe') return { total: tot, nota: 'Classificação do motivo (cadastro de motivos).', itens: this.CLASSIFICACOES.filter((k) => A.classes[k]).map((k) => [k, A.classes[k], CORC[k], k]) };
      if (dim === 'iniciativa') return { total: tot, nota: 'Quem pediu o cancelamento.', itens: A.INI.filter((k) => A.inis[k]).map((k) => [k, A.inis[k], CORI[k], k]) };
      if (dim === 'tempo') return { total: tot, nota: 'Tempo do contrato até o cancelamento.', itens: TEMPO.map((n, i) => [n, A.tempo[i], '#105436', i]) };
      if (dim === 'pago') return { total: tot, nota: '% pago do contrato (aprox.: pago ÷ total com juros).', itens: PAGO.map((n, i) => [n, A.pago[i], '#105436', i]) };
      if (dim === 'venc') {
        const vf = {}; let vSem = 0;
        A.lista.forEach((l) => { const v = this.vencidasDe(l.c); if (!v) { vSem++; return; } vf[v.faixa] = (vf[v.faixa] || 0) + 1; });
        const lendo = this.state.vencLendo || vSem ? ` <b>Lendo no Sienge… faltam ${this.fmtInt(this.state.vencFalta || vSem)} contratos.</b>` : '';
        return { total: tot - vSem, nota: 'Parcelas vencidas no cancelamento (regra do BI, relatório 4929). MEGA entra em 10+.' + lendo,
          itens: this.FAIXAS_VENC.map((k) => [k === '0' ? 'nenhuma' : k === '1' ? '1 parcela' : k + ' parcelas', vf[k] || 0, '#dc2626', k]) };
      }
      return { total: tot, nota: 'Motivo do cancelamento. Cor pela classificação; passe o mouse no contrato para ver o texto do Sienge.', itens: A.motivos.sort((a, b) => b.n - a.n).map((m) => [m.nome, m.n, CORC[m.classe] || '#64748b', m.nome]) };
    },
    /** Clique numa barra da dimensão: contratos distratados do período com aquele valor. */
    detDimDistrato(chave) {
      const j = this.janelas(), dim = this.state.disDim || 'motivo';
      const f = {
        motivo: (c) => this.infoDistrato(c).mot.descricao === chave,
        classe: (c) => this.infoDistrato(c).mot.classificacao === chave,
        iniciativa: (c) => this.infoDistrato(c).mot.iniciativa === chave,
        tempo: (c) => String(this.infoDistrato(c).faixaT) === chave,
        pago: (c) => String(this.infoDistrato(c).faixaP) === chave,
        venc: (c) => { const v = this.vencidasDe(c); return !!v && v.faixa === chave; }
      }[dim];
      const rot = { tempo: ['1 a 6 meses', '7 a 12 meses', '13 a 24 meses', '25 a 36 meses', '37 a 50 meses', 'mais de 50 meses'], pago: ['0% pago', 'até 5% pago', 'até 15% pago', 'até 30% pago', 'até 50% pago', 'mais de 50% pago'] };
      const nome = rot[dim] ? rot[dim][Number(chave)] : dim === 'venc' ? chave + ' parcela(s) vencida(s)' : chave;
      MlDetalhe.abrir(this.nivelContratos('Distratos: ' + nome + ' · ' + j.rotP + '/' + j.year, j.per, 'distrato', null, f));
    },
    /** Todos os itens da dimensão escolhida (a tela mostra até 6). */
    detDimTodos() {
      const A = this.aggDistratos(), D = this.dimDistrato(this.state.disDim || 'motivo', A), fN = (v) => this.fmtInt(v);
      MlDetalhe.abrir({
        titulo: 'Distratos · ' + A.j.rotP + '/' + A.j.year,
        conteudo: {
          aviso: D.nota.replace(/<[^>]+>/g, '') + ' Clique numa linha para ver os contratos.',
          colunas: [{ rot: 'Item' }, { rot: 'Distratos', cls: 'is-right', larg: '90px' }, { rot: '%', cls: 'is-right', larg: '80px' }],
          linhas: D.itens.filter((x) => x[1] > 0).map(([nome, n, cor, chave]) => ({ cels: [nome, fN(n), this.fPc(D.total ? (n / D.total) * 100 : null)], abrir: () => this.detDimDistrato(String(chave)) })),
          total: ['Total', fN(D.total), '']
        }
      });
    },
    detKpiContratos(tipo) {
      const j = this.janelas();
      MlDetalhe.abrir(this.nivelContratos((tipo === 'venda' ? 'Vendas' : 'Distratos') + ' · ' + j.rotP + '/' + j.year, j.per, tipo));
    },
    detDistratosProdutos() {
      const A = this.aggDistratos(), { j } = A;
      const L = A.prod.filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
      const T = L.reduce((t, x) => ({ n: t.n + x.n, vendas: t.vendas + x.vendas, vgv: t.vgv + x.vgv, restit: t.restit + x.restit, cliente: t.cliente + x.cliente }), { n: 0, vendas: 0, vgv: 0, restit: 0, cliente: 0 });
      T.vendas = A.B.per.vendas; // taxa do total = a do cartão (todas as vendas do período, não só as dos produtos com distrato)
      const rs = (v) => this.detRs(v), fN = (v) => this.fmtInt(v);
      MlDetalhe.abrir({
        titulo: 'Distratos por produto · ' + j.rotP + '/' + j.year,
        conteudo: {
          aviso: 'Taxa = distratos ÷ vendas do produto no período. Clique num produto para ver os contratos.',
          colunas: [{ rot: 'Produto' }, { rot: 'Distratos', cls: 'is-right', larg: '80px' }, { rot: 'Vendas', cls: 'is-right', larg: '70px' }, { rot: 'Taxa', cls: 'is-right', larg: '70px' }, { rot: 'VGV distratado', cls: 'is-right', larg: '120px' }, { rot: 'Restituição', cls: 'is-right', larg: '120px' }, { rot: '% iniciativa do cliente', cls: 'is-right', larg: '120px' }],
          linhas: L.map((x) => ({ cels: [this.detProdTxt(x.id, x.nome), fN(x.n), fN(x.vendas), this.fPc(x.vendas ? (x.n / x.vendas) * 100 : null), rs(x.vgv), x.restit ? rs(x.restit) : '—', this.fPc(x.n ? (x.cliente / x.n) * 100 : null)],
            abrir: () => MlDetalhe.descer(this.nivelContratos(this.prodLabel(x.id, x.nome), j.per, 'distrato', x.nome)) })),
          total: ['Total', fN(T.n), fN(T.vendas), this.fPc(T.vendas ? (T.n / T.vendas) * 100 : null), rs(T.vgv), rs(T.restit), this.fPc(T.n ? (T.cliente / T.n) * 100 : null)]
        }
      });
    },
    /** Cancelamentos potenciais na janela de detalhe (o cálculo continua o mesmo, sob demanda). */
    detPotenciais() {
      MlDetalhe.abrir({ titulo: 'Cancelamentos potenciais', _pot: true, carregar: () => ({ html: this.htmlPotenciais() }) });
    },
    atualizarDetPot() {
      if (!window.MlDetalhe || !MlDetalhe.pilha.length) return;
      const n = MlDetalhe.pilha[MlDetalhe.pilha.length - 1];
      if (!n._pot) return;
      n.conteudo = { html: this.htmlPotenciais() };
      MlDetalhe.desenhar();
    },
    graficosDistratos() {
      if (!this.state.motivos) return;
      const { serie: todos, INI, j } = this.aggDistratos();
      const COR = { Cliente: '#105436', Empresa: '#f37021', 'Não especificado': '#94a3b8', 'ADM Ellenco': '#ff9d5c' };
      // 09/12/2026: só os 12 meses do ano escolhido; o total em cima e a divisão por iniciativa ao passar o mouse
      const serie = [];
      for (let m = 1; m <= 12; m++) serie.push(todos.find((s) => s.year === j.year && s.month === m) || Object.assign({ year: j.year, month: m }, Object.fromEntries(INI.map((k) => [k, 0]))));
      this._grafClique = { 'com-dis-ini': (s) => this.detMes(s.year, s.month, 'distrato') };
      this.graficoBarras('com-dis-ini', serie, serie.map((s) => MES[s.month - 1]),
        INI.filter((k) => serie.some((s) => s[k])).map((k) => ({ label: k, data: serie.map((s) => s[k]), backgroundColor: COR[k], stack: 'i' })),
        (v) => (v ? Math.round(v).toLocaleString('pt-BR') : ''), true, { semAno: true, totalTopo: true });
    },

    /* cancelamentos potenciais: mesma regra do "Relatório de início de contratos" (Cobrança › Clientes 0% pago) */
    async calcularPotenciais() {
      if (this.state.potStatus === 'lendo') return;
      this.state.potStatus = 'lendo'; this.state.potErro = '';
      if (this.state.aba === 'distratos') this.renderExtra();
      this.atualizarDetPot();
      try {
        if (typeof window.gerarMapaZeropaidPDF === 'function') await window.gerarMapaZeropaidPDF({ soPreparar: true });
        const W = window;
        const tagEntrada = (c) => {
          const b = typeof W.getWebroBaixaStatus === 'function' ? W.getWebroBaixaStatus(c) : null;
          if (b) return b === 'PENDENTE' ? 'pendente' : 'aguardando';
          if (typeof W.clientHasPagamentoEntradaWebro === 'function' && W.clientHasPagamentoEntradaWebro(c)) return 'pagamento';
          return '';
        };
        const chave = (c) => `${c.customerId}-${String(c.saleId || '').replace(/^B-/i, '').split('-')[0]}`;
        const unicos = (l) => { const v = new Set(); return l.filter((c) => c && !v.has(chave(c)) && v.add(chave(c))); };
        const isSubj = (c) => (typeof W.clientIsSubjudice === 'function' ? W.clientIsSubjudice(c) : c.subjudice === 'S' || c.subjudice === true);
        const zeroBase = Array.isArray(W.zeroPaidList) ? W.zeroPaidList : [];
        const zero = unicos(zeroBase.filter((c) => c && !tagEntrada(c)));
        const webro = unicos(zeroBase.concat(W.rawClientList || []).filter((c) => c && !isSubj(c) && tagEntrada(c) === 'pagamento'));
        const hoje = W.nexTodayIso ? W.nexTodayIso() : new Date().toISOString().slice(0, 10);
        const addD = (iso, n) => (W.nexAddDays ? W.nexAddDays(iso, n) : iso);
        const diasAte = (iso) => (W.nexDaysBetween ? W.nexDaysBetween(hoje, iso) : null);
        const sinalDias = (c) => Math.max(Number(c.maxDaysDelay) || 0, Number(c.sinalDaysDelay) || 0, typeof W.clientSinalOverdueDays === 'function' ? Number(W.clientSinalOverdueDays(c)) || 0 : 0);
        const cfgSusp = (c) => (typeof W.clausulaSuspensivaConfig === 'function' ? W.clausulaSuspensivaConfig(c.costCenterId, c.unitName) || {} : {});
        const diasSusp = (cfg) => (typeof W.clausulaSuspensivaDias === 'function' ? W.clausulaSuspensivaDias(cfg) : Number(cfg.clausula_suspensiva_dias) || 30);
        const risco = (c, tipo) => {
          const r = { c, tipo, motivo: tipo === 'z' ? 'Sinal não pago (0% pago)' : 'Entrada Webro em atraso', cancela: '', susp: false, subj: false, nex: '' };
          if (isSubj(c)) { r.subj = true; return r; }
          const cfg = cfgSusp(c);
          if (cfg.clausula_suspensiva_ativa && tipo === 'z') { r.susp = true; const falta = diasSusp(cfg) - sinalDias(c); r.cancela = falta <= 0 ? hoje : addD(hoje, falta); return r; }
          const carta = typeof W.nexLetterForClient === 'function' ? W.nexLetterForClient(c) : null;
          if (carta) {
            const envio = W.nexParseIso ? W.nexParseIso(carta.date || carta.createdAt) : '';
            const entrega = W.nexIsEntregue && W.nexIsEntregue(carta.status) && W.nexParseIso ? W.nexParseIso(carta.deliveredAt) : '';
            if (entrega) { r.nex = 'carta de cobrança entregue'; r.cancela = addD(entrega, 30); } else { r.nex = 'carta de cobrança enviada'; r.cancela = addD(envio || hoje, 45); }
            return r;
          }
          r.cancela = addD(hoje, Math.max(0, 31 - (Number(c.maxDaysDelay) || 0)) + 45);
          return r;
        };
        const lista = zero.map((c) => risco(c, 'z')).concat(webro.map((c) => risco(c, 'w')));
        lista.forEach((t) => { t.dias = t.cancela ? diasAte(t.cancela) : null; });
        this.state.potenciais = lista; this.state.potEm = new Date();
        this.state.potStatus = 'ok';
      } catch (e) {
        this.state.potStatus = 'erro'; this.state.potErro = e && e.message ? e.message : String(e);
      }
      if (this.state.aba === 'distratos') this.renderExtra();
      this.atualizarDetPot();
    },
    htmlPotenciais() {
      const st = this.state;
      const cab = `<div class="com-dash-card-head"><h3>Cancelamentos potenciais</h3><span class="com-dash-card-sub">mesma regra do relatório de início de contratos (Cobrança)</span></div>`;
      const nota = '<p>Sinal não pago (0% pago) ou entrada Webro em atraso. Previsão: carta de cobrança entregue → 30 dias; enviada → 45 dias; sem carta → a carta sai aos 31 dias de atraso, mais 45; cláusula suspensiva → suspensão nos dias do cadastro. Sub judice não cancela.</p>';
      if (st.potStatus === 'lendo') return `<div class="com-vel-card com-pot-card">${cab}${nota}<p><b>Lendo os clientes 0% pago e a fila de cobrança… pode levar alguns minutos.</b></p></div>`;
      if (!st.potenciais) return `<div class="com-vel-card com-pot-card">${cab}${nota}${st.potErro ? `<p style="color:#b91c1c">Não foi possível calcular: ${this.esc(st.potErro)}</p>` : ''}<div><button type="button" class="btn btn-primary" style="height:40px" onclick="ComercialApp.calcularPotenciais()">Calcular cancelamentos potenciais</button></div></div>`;
      const ccNome = (id) => { const n = typeof window.getCostCenterName === 'function' ? window.getCostCenterName(id) : ''; return String(n || id || 'N/D').replace(/^(?:C\.C\.\s*)?(?:\d+\s*-\s*)+/i, '').trim().toUpperCase(); };
      const L = st.potenciais.filter((t) => !st.fCidade || this.cityFromName(ccNome(t.c.costCenterId)) === st.fCidade);
      const ativos = L.filter((t) => !t.subj);
      const meses = {};
      ativos.forEach((t) => { const k = t.dias != null && t.dias <= 0 ? 'Já' : String(t.cancela).slice(0, 7); meses[k] = (meses[k] || 0) + 1; });
      const ks = Object.keys(meses).sort((a, b) => (a === 'Já' ? -1 : b === 'Já' ? 1 : a.localeCompare(b)));
      const rotM = (k) => (k === 'Já' ? 'Prazo vencido' : MES[Number(k.slice(5, 7)) - 1] + '/' + k.slice(0, 4));
      const prod = {};
      ativos.forEach((t) => { const id = String(t.c.costCenterId || 'N/D'); const p = prod[id] || (prod[id] = { id, nome: ccNome(id), n: 0, z: 0, w: 0, ja: 0, d30: 0 }); p.n += 1; if (t.tipo === 'z') p.z += 1; else p.w += 1; if (t.dias != null && t.dias <= 0) p.ja += 1; else if (t.dias != null && t.dias <= 30) p.d30 += 1; });
      const lp = Object.values(prod).sort((a, b) => b.n - a.n).map((p) => `<tr><td class="com-vnd-prod">${this.prodLabelHtml(p.id, p.nome)}</td><td><b>${this.fmtInt(p.n)}</b></td><td>${this.fmtInt(p.z)}</td><td>${this.fmtInt(p.w)}</td><td>${this.fmtInt(p.ja)}</td><td>${this.fmtInt(p.d30)}</td></tr>`).join('');
      const em = st.potEm ? st.potEm.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
      return `<div class="com-vel-card com-pot-card">${cab}${nota}
        <p><b>${this.fmtInt(ativos.length)}</b> contratos com risco de cancelamento (${this.fmtInt(ativos.filter((t) => t.tipo === 'z').length)} sinal não pago · ${this.fmtInt(ativos.filter((t) => t.tipo === 'w').length)} entrada Webro)${L.length - ativos.length ? ` · ${this.fmtInt(L.length - ativos.length)} sub judice fora da conta` : ''}. Calculado em ${em}. <button type="button" class="com-link" onclick="ComercialApp.state.potenciais=null;ComercialApp.calcularPotenciais()">Recalcular</button></p>
        <div class="com-pot-grid"><div><p>Mês previsto do cancelamento</p><div class="com-vel-planos">${this.barrasHtml(ks.map((k) => [rotM(k), meses[k], k === 'Já' ? COR_D : COR_L]), ativos.length)}</div></div>
        <div class="com-vel-scroll"><table class="cc-table com-vnd-table"><thead><tr><th class="l">Produto</th><th>Contratos</th><th>Sinal não pago</th><th>Entrada Webro</th><th>Prazo vencido</th><th>Em até 30 dias</th></tr></thead><tbody>${lp || '<tr><td colspan="6">Nenhum contrato em risco.</td></tr>'}</tbody></table></div></div></div>`;
    },

    /* cadastro de motivos (editável; grava em orion_config/comercial_motivos_distrato) */
    abrirMotivos() {
      this.state.motivosEdit = (this.state.motivos || this.MOTIVOS_PADRAO).map((m) => Object.assign({}, m));
      this.renderMotivos();
    },
    renderMotivos() {
      let el = document.getElementById('com-motivos-modal');
      if (!el) { el = document.createElement('div'); el.id = 'com-motivos-modal'; el.className = 'modal-overlay active'; el.style.zIndex = '99990'; document.body.appendChild(el); }
      const opts = (sel) => this.CLASSIFICACOES.map((c) => `<option ${c === sel ? 'selected' : ''}>${c}</option>`).join('');
      const linhas = this.state.motivosEdit.map((m, i) => `<tr><td><input class="idx-input" style="width:64px" value="${this.esc(m.id)}" onchange="ComercialApp.state.motivosEdit[${i}].id=this.value.trim()"></td>
        <td><input class="idx-input" style="width:100%" value="${this.esc(m.descricao)}" onchange="ComercialApp.state.motivosEdit[${i}].descricao=this.value"></td>
        <td><select class="idx-select" onchange="ComercialApp.state.motivosEdit[${i}].classificacao=this.value">${opts(m.classificacao)}</select></td></tr>`).join('');
      el.style.display = 'flex'; el.classList.add('active');
      el.innerHTML = `<div class="modal-box" style="max-width:760px;width:94vw"><div class="modal-header"><h2>Cadastro de motivos de distrato</h2><button type="button" class="btn btn-fechar" onclick="document.getElementById('com-motivos-modal').style.display='none'">Fechar</button></div>
        <div class="modal-body" style="padding:14px 18px;text-align:left">
          <p style="font-size:.8rem;color:#64748b;margin:0 0 10px">O Id vem do texto do motivo no Sienge (2º e 3º caracteres, como no Power BI). ${this.state.motivosGravados ? '' : 'Ainda não gravado: a lista abaixo é a do BI.'}</p>
          <div style="max-height:56vh;overflow:auto;border:1px solid #e2e8f0;border-radius:8px"><table class="cc-table"><thead><tr><th>Id</th><th>Descrição</th><th>Classificação</th></tr></thead><tbody>${linhas}</tbody></table></div>
          <div style="display:flex;gap:8px;justify-content:space-between;margin-top:12px"><button type="button" class="btn btn-secondary" onclick="ComercialApp.state.motivosEdit.push({id:'',descricao:'',classificacao:'Outros'});ComercialApp.renderMotivos()">+ Incluir motivo</button>
          <button type="button" class="btn btn-primary" onclick="ComercialApp.gravarMotivos()">Salvar</button></div>
          <div id="com-motivos-msg" style="font-size:.8rem;margin-top:8px"></div></div></div>`;
    },
    async gravarMotivos() {
      const msg = document.getElementById('com-motivos-msg');
      const itens = this.state.motivosEdit.filter((m) => String(m.id || '').trim() && String(m.descricao || '').trim());
      try {
        const v = await window.OrionStore.gravar('comercial_motivos_distrato', itens, this.state.motivosVersao || 0);
        this.state.motivos = itens; this.state.motivosVersao = v; this.state.motivosGravados = true;
        document.getElementById('com-motivos-modal').style.display = 'none';
        if (this.state.aba === 'distratos') this.renderExtra();
      } catch (e) {
        if (msg) msg.innerHTML = '<span style="color:#b91c1c">Não foi possível salvar: ' + this.esc(e && e.message ? e.message : e) + '</span>';
      }
    },

    /* ---------- aba Estoque e VSO ---------- */
    /** Situação comercial do Sienge: D, C e P contam como oferta; R, E, M, L e T ficam fora (mesma regra combinada para o VSO). */
    SITUACOES: [['D', 'Disponível'], ['C', 'Reservada'], ['P', 'Proposta'], ['V', 'Vendida'], ['R', 'Reserva técnica'], ['E', 'Permuta'], ['M', 'Mútuo'], ['L', 'Locado'], ['T', 'Transferido']],
    OFERTA: { D: 1, C: 1, P: 1 },
    aggEstoque() {
      const j = this.janelas();
      const st = this.state, porEmp = st.estoquePorEmp || {};
      const empDe = {};
      (st.rawMonths || []).forEach((r) => (r.vendas || []).concat(r.distratos || []).forEach((c) => { const e = this.resolveEnterprise(c).enterpriseId; if (!empDe[e]) empDe[e] = this.empresaDe(c).id; }));
      const passa = (id, nome) => {
        if (st.fCidade && this.cityFromName(nome) !== st.fCidade) return false;
        if (st.fEmpresa && empDe[id] && empDe[id] !== st.fEmpresa) return false;
        if (st.fEmpresa && !empDe[id]) return false;
        return true;
      };
      // vendas e distratos por obra e mês (mesmos filtros do Resumo)
      const mov = {};
      this.mesesTratados().forEach((r) => {
        const k = r.year * 12 + r.month;
        r.vendas.forEach((c) => { const e = this.resolveEnterprise(c).enterpriseId; const o = mov[e] || (mov[e] = {}); (o[k] || (o[k] = { v: 0, d: 0 })).v += 1; });
        r.distratos.forEach((c) => { const e = this.resolveEnterprise(c).enterpriseId; const o = mov[e] || (mov[e] = {}); (o[k] || (o[k] = { v: 0, d: 0 })).d += 1; });
      });
      const hoje = this.todayParts(), kHoje = hoje.yNow * 12 + hoje.mNow;
      const k0 = (j.year - 1) * 12 + 1, kFim = j.year * 12 + j.maxMonth;
      const kIni = Math.min(...Object.values(mov).flatMap((o) => Object.keys(o).map(Number)).concat([k0]));
      const linhas = [];
      const serie = this.serieVazia(j, () => ({ oferta: 0, v: 0, d: 0 }));
      const idx = (k) => k - k0;
      Object.values(porEmp).forEach((e) => {
        const ccs = (window.AppState && AppState.cachedCostCenters) || [];
        const cc = ccs.find((c) => String(c.id) === e.id);
        const nome = String((cc && cc.name) || e.nome || '').toUpperCase();
        if (e.units.length < 5 || !passa(e.id, nome)) return;
        const cont = {};
        e.units.forEach((u) => { const c = String(u.commercialStock || '').toUpperCase() || '?'; cont[c] = (cont[c] || 0) + 1; });
        const oferta = (cont.D || 0) + (cont.C || 0) + (cont.P || 0);
        const m = mov[e.id] || {};
        const ks = Object.keys(m).map(Number);
        // lançamento: obra cuja primeira venda é depois do início da leitura entra na oferta só a partir desse mês
        const primeira = ks.length ? Math.min(...ks) : null;
        const vendasJanela = ks.reduce((t, q) => t + m[q].v, 0);
        const lancadaNoPeriodo = primeira != null && primeira > kIni + 1 && vendasJanela >= 0.1 * e.units.length;
        const foraOferta = ['V', 'R', 'E', 'M', 'L', 'T'].reduce((t, c) => t + (c === 'V' ? 0 : cont[c] || 0), 0);
        const teto = Math.max(oferta, e.units.length - foraOferta);
        const ofertaFim = (k) => { let x = oferta; for (let q = k + 1; q <= kHoje; q++) if (m[q]) x += m[q].v - m[q].d; return Math.min(teto, Math.max(0, x)); };
        const ofertaIni = (k) => (lancadaNoPeriodo && k < primeira ? 0 : lancadaNoPeriodo && k === primeira ? ofertaFim(k) + (m[k] ? m[k].v - m[k].d : 0) : ofertaFim(k - 1));
        for (let k = k0; k <= kFim; k++) { const s = serie[idx(k)]; if (!s) continue; s.oferta += ofertaIni(k); if (m[k]) { s.v += m[k].v; s.d += m[k].d; } }
        // período selecionado
        // estoque inicial do período + lançamento dentro do período (BI: vendas ÷ (inicial + lançamentos))
        const janela = (ksel) => {
          let pv = 0, pd = 0; ksel.forEach((k) => { if (m[k]) { pv += m[k].v; pd += m[k].d; } });
          const kp = ksel.length ? Math.min(...ksel) : 0;
          let ofIni = ksel.length ? ofertaIni(kp) : 0;
          if (lancadaNoPeriodo && primeira > kp && ksel.includes(primeira)) ofIni += ofertaIni(primeira);
          return { pv, pd, ofIni };
        };
        const { pv, pd, ofIni } = janela(j.months.map((mm) => j.year * 12 + mm));
        const ac = janela(Array.from({ length: j.maxMonth }, (_, i) => j.year * 12 + i + 1));
        let s4 = 0; for (let q = kFim - 3; q <= kFim; q++) if (m[q]) s4 += m[q].v - m[q].d;
        const media4 = s4 / 4;
        linhas.push({ id: e.id, nome, total: e.units.length, cont, oferta, pv, pd, ofIni, apv: ac.pv, apd: ac.pd, aofIni: ac.ofIni, media4, lanc: lancadaNoPeriodo ? primeira : null });
      });
      return { j, linhas, serie };
    },
    /** Unidades do CV (cvdw/unidades): preço de tabela (valor) e motivo de bloqueio, para o VGV a realizar e a
     *  divergência Sienge × CV (regra do BI). Guardado nesta aba do navegador por 1 hora; não grava nada. */
    async carregarUnidadesCV(forcar) {
      const st = this.state, CH = 'com_unidades_cv_v1';
      if (this._lendoUnCV || (st.cvUnidades && !forcar)) return;
      if (!forcar) { try { const c = JSON.parse(localStorage.getItem(CH) || sessionStorage.getItem(CH) || 'null'); if (c && Date.now() - c.em < 12 * 60 * 60000) { st.cvUnidades = c.m; st.cvUnidadesEm = new Date(c.em); return; } } catch (e) { /* lê de novo */ } }
      this._lendoUnCV = true; st.cvUnErro = ''; st.cvUnProg = '';
      // 07/12/2026: a leitura do CV leva ~2 min (limite de consultas); a primeira pessoa do dia grava um resumo
      // (comercial_unidades_cv/AAAA-MM-DD, documento novo por dia, só preço e motivo de bloqueio) e as outras leem dele.
      const B = window.OrionBanco, hj = this.todayParts(), dia = hj.yNow + '-' + String(hj.mNow).padStart(2, '0') + '-' + String(new Date().getDate()).padStart(2, '0');
      if (!forcar && B && B.db) {
        try { const sd = await B.getDoc(B.doc(B.db, 'comercial_unidades_cv', dia)); const dd = sd && sd.exists() ? sd.data() : null; if (dd && dd.m) { st.cvUnidades = dd.m; st.cvUnidadesEm = new Date(dd.em); this._lendoUnCV = false; if (st.aba === 'estoque' || st.aba === 'vso') this.renderExtra(); return; } } catch (e) { /* lê do CV */ }
      }
      const pag = async (n) => {
        for (let t = 0; t < 8; t++) {
          const r = await fetch('/api/cvcrm-proxy/v1/cvdw/unidades?pagina=' + n + '&registros_por_pagina=500');
          if (r.ok) return r.json();
          if (r.status !== 429 && r.status < 500) throw new Error('CV respondeu ' + r.status);
          await new Promise((ok) => setTimeout(ok, 4000 * (t + 1)));
        }
        throw new Error('o CV não respondeu (limite de consultas)');
      };
      try {
        const m = {};
        const add = (j) => (j.dados || []).forEach((u) => { if (!(Number(u.valor) > 0) && !u.situacao_bloqueada_motivo) return; m[String(u.idempreendimento_int || '') + '|' + String(u.nome || '').trim().toUpperCase()] = [Number(u.valor) || 0, u.situacao_bloqueada_motivo || '']; });
        const p1 = await pag(1); add(p1);
        const totP = Number(p1.total_de_paginas) || 1; let feitas = 1;
        const prog = () => { st.cvUnProg = feitas + ' de ' + totP; const el = document.getElementById('com-vgv-real'); if (el) el.textContent = 'lendo o CV (' + st.cvUnProg + ')'; };
        prog();
        const fila = []; for (let n = 2; n <= totP; n++) fila.push(n);
        const trab = async () => { while (fila.length) { add(await pag(fila.shift())); feitas++; prog(); } };
        await Promise.all([trab(), trab()]);
        st.cvUnidades = m; st.cvUnidadesEm = new Date();
        if (B && B.db) { try { const ref = B.doc(B.db, 'comercial_unidades_cv', dia); const ja = await B.getDoc(ref); if (!(ja && ja.exists())) await B.setDoc(ref, { em: Date.now(), m }); } catch (e) { /* segue só na memória */ } }
        try { localStorage.setItem(CH, JSON.stringify({ em: Date.now(), m })); } catch (e) { try { sessionStorage.setItem(CH, JSON.stringify({ em: Date.now(), m })); } catch (e2) { /* sem espaço */ } }
      } catch (e) { st.cvUnErro = e.message || String(e); }
      this._lendoUnCV = false; st.cvUnProg = '';
      if (st.aba === 'estoque' || st.aba === 'vso') this.renderExtra();
    },
    /** Valor padrão do m² do ano atual (Comercial › Tabelas vigentes › Valor padrão m²), por centro de custo. */
    m2Integra(cc) {
      if (!this._m2) { try { const o = JSON.parse(localStorage.getItem('crm_moura_valor_padrao_m2') || 'null'); this._m2 = {}; ((o && o.linhas) || []).forEach((l) => { const v = l.valores || {}; const anos = Object.keys(v).filter((a) => Number(v[a]) > 0).sort(); const a = anos.filter((x) => Number(x) <= new Date().getFullYear()).pop() || anos.pop(); if (a && this._m2[l.cc] == null) this._m2[l.cc] = { v: Number(v[a]), ano: a }; }); } catch (e) { this._m2 = {}; } }
      return this._m2[String(cc)] || null;
    },
    /** 08/12/2026: preço médio do m² das vendas dos 6 meses mais recentes que tiveram venda, por obra (mesmo racional do
     *  Acompanhamento de empreendimentos: Σ valor ÷ Σ área), com os meses carregados no Dashboard. */
    m2Medio6(obra) {
      const chave = (this.state.rawMonths || []).length + '|' + (this.state.unidadesMap ? this.state.unidadesMap.size : 0);
      if (!this._m26 || this._m26.chave !== chave) {
        const porObra = {}, vistos = new Set();
        (this.state.rawMonths || []).forEach((r) => (r.vendas || []).forEach((c) => {
          if (!c || vistos.has(String(c.id))) return; vistos.add(String(c.id));
          const d = String(c.contractDate || c.issueDate || '').slice(0, 7), a = this.areaDe(c), v = this.vgvDe(c);
          if (!d || !(a > 0) || !(v > 0)) return;
          const o = porObra[String(c.enterpriseId)] || (porObra[String(c.enterpriseId)] = {});
          const m = o[d] || (o[d] = { v: 0, a: 0 }); m.v += v; m.a += a;
        }));
        const res = {};
        Object.entries(porObra).forEach(([id, ms]) => { const ks = Object.keys(ms).sort().reverse().slice(0, 6); const v = ks.reduce((s, k) => s + ms[k].v, 0), a = ks.reduce((s, k) => s + ms[k].a, 0); if (a > 0) res[id] = { v: v / a, de: ks[ks.length - 1], ate: ks[0], n: ks.length }; });
        this._m26 = { chave, res };
      }
      return this._m26.res[String(obra)] || null;
    },
    /** Por obra: VGV a realizar e unidades divergentes. Preço: Valor padrão m² do Integra (Tabelas vigentes) × área; sem
     *  m² cadastrado, o preço médio do m² dos últimos 6 meses com venda × área; sem venda recente, o preço de tabela do CV. */
    cvDaObra(e) {
      const cv = this.state.cvUnidades;
      if (!cv) return null;
      const nomeS = Object.fromEntries(this.SITUACOES);
      const m2c = this.m2Integra(e.id), m26 = m2c ? null : this.m2Medio6(e.id);
      const m2 = m2c || m26;
      let vgv = 0, comPreco = 0, semPreco = 0; const div = [];
      const fonte = m2c ? 'm2' : m26 ? 'm6' : 'cv';
      e.units.forEach((u) => {
        const c = String(u.commercialStock || '').toUpperCase();
        const x = cv[e.id + '|' + String(u.name || '').trim().toUpperCase()];
        if (this.OFERTA[c]) {
          const preco = m2 ? (Number(u.area) > 0 ? m2.v * Number(u.area) : 0) : (x && x[0] > 0 ? x[0] : 0);
          if (preco > 0) { vgv += preco; comPreco++; } else semPreco++;
        }
        // BI (dUnidades[Status Sienge X CV]): unidade bloqueada no CV com motivo diferente da situação do Sienge é
        // divergente; "Estratégia Comercial" no CV com "Disponível" no Sienge está correto.
        const mot = x && x[1];
        if (!mot) return;
        const sit = nomeS[c] || c;
        if (mot === 'Estratégia Comercial' && c === 'D') return;
        if (String(mot).toUpperCase() !== String(sit).toUpperCase()) div.push(`${u.name}: Sienge ${sit} × CV ${mot}`);
      });
      return { vgv, comPreco, semPreco, div, fonte, m2 };
    },
    duracao(oferta, media) {
      if (!oferta) return 'sem estoque';
      if (!(media > 0)) return media < 0 ? 'estoque aumentando' : 'sem vendas recentes';
      const m = oferta / media;
      return m <= 1.5 ? '1 mês' : this.fDec(m, 0) + ' meses';
    },
    htmlEstoque() {
      if (!this.state.estoquePorEmp) { this.carregarUnidadesEstoque(); return '<div class="com-vel-card com-vel-load"><p>Lendo a Posição de estoque…</p></div>'; }
      if (!this.state.cvUnidades && !this._lendoUnCV && !this.state.cvUnErro) setTimeout(() => this.carregarUnidadesCV(), 0);
      const { j, linhas } = this.aggEstoque();
      const porEmpCV = this.state.estoquePorEmp || {};
      linhas.forEach((x) => { x.cv = porEmpCV[x.id] ? this.cvDaObra(porEmpCV[x.id]) : null; });
      const cvOk = !!this.state.cvUnidades;
      const TV = linhas.reduce((a, x) => { if (x.cv) { a.vgv += x.cv.vgv; a.com += x.cv.comPreco; a.sem += x.cv.semPreco; a.div += x.cv.div.length; if (x.cv.fonte === 'm2') a.m2 += x.cv.vgv; else if (x.cv.fonte === 'm6') a.m6 += x.cv.vgv; else a.cvv += x.cv.vgv; } return a; }, { vgv: 0, com: 0, sem: 0, div: 0, m2: 0, m6: 0, cvv: 0 });
      const T = linhas.reduce((a, x) => { a.total += x.total; a.oferta += x.oferta; a.pv += x.pv; a.pd += x.pd; a.ofIni += x.ofIni; a.apv += x.apv; a.apd += x.apd; a.aofIni += x.aofIni; a.media4 += x.media4; this.SITUACOES.forEach(([c]) => { a.cont[c] = (a.cont[c] || 0) + (x.cont[c] || 0); }); return a; }, { total: 0, oferta: 0, pv: 0, pd: 0, ofIni: 0, apv: 0, apd: 0, aofIni: 0, media4: 0, cont: {} });
      const vb = (x) => (x.ofIni + x.pd > 0 ? (x.pv / (x.ofIni + x.pd)) * 100 : null), vl = (x) => (x.ofIni > 0 ? ((x.pv - x.pd) / x.ofIni) * 100 : null);
      const vbA = (x) => vb({ pv: x.apv, pd: x.apd, ofIni: x.aofIni }), vlA = (x) => vl({ pv: x.apv, pd: x.apd, ofIni: x.aofIni });
      const cardVso = (cls, t, per, ytd, nota) => `<article class="com-kpi ${cls}"><h4>${t}</h4><div class="com-kpi-split">
        <div><span class="com-kpi-split-lbl">${this.esc(j.rotP)} (período)</span><div class="com-kpi-val">${this.fPc(per)}</div></div>
        <div><span class="com-kpi-split-lbl">${this.esc(j.rotY)} (acumulado)</span><div class="com-kpi-val">${this.fPc(ytd)}</div></div>
      </div><div class="com-kpi-avg">${nota}</div></article>`;
      const card = (cls, t, v, nota) => `<article class="com-kpi ${cls}"><h4>${t}</h4><div class="com-kpi-val" style="margin-top:10px">${v}</div><div class="com-kpi-avg">${nota}</div></article>`;
      const dt = String(this.state.estoqueData || '').slice(0, 10).split('-').reverse().join('/');
      const cards = [
        `<article class="com-kpi com-kpi--venda"><h4>Estoque à venda</h4><div class="com-kpi-split">
          <div><span class="com-kpi-split-lbl">Lotes</span><div class="com-kpi-val">${this.fmtInt(T.oferta)}</div></div>
          <div><span class="com-kpi-split-lbl">VGV a realizar</span><div class="com-kpi-val">${cvOk ? this.fMi(TV.vgv) : this.state.cvUnErro ? `<small class="mf-neg" title="${this.esc(this.state.cvUnErro)}">CV não respondeu</small> <button type="button" class="com-link" onclick="ComercialApp.state.cvUnErro='';ComercialApp.carregarUnidadesCV(true)">tentar de novo</button>` : `<small id="com-vgv-real" style="font-size:.78rem;color:#64748b">lendo o CV${this.state.cvUnProg ? ' (' + this.state.cvUnProg + ')' : '…'}</small>`}</div></div>
        </div><div class="com-kpi-avg">disponível ${this.fmtInt(T.cont.D || 0)} · reservada ${this.fmtInt(T.cont.C || 0)} · proposta ${this.fmtInt(T.cont.P || 0)}${cvOk && TV.com ? ' · ticket ' + this.fRs(TV.vgv / TV.com) + ' · m² do Integra ' + this.fMi(TV.m2) + ' · média 6 meses ' + this.fMi(TV.m6) + ' · CV ' + this.fMi(TV.cvv) : ''}</div></article>`,
        card('com-kpi--var', '% do total em estoque', this.fPc(T.total ? (T.oferta / T.total) * 100 : null), `${this.fmtInt(T.total)} lotes nas obras filtradas`),
        card('com-kpi--plano', 'Duração do estoque', this.duracao(T.oferta, T.media4), `estoque ÷ média do saldo dos últimos 4 meses (${this.fDec(T.media4, 1)}/mês)`),
        cardVso('com-kpi--rel', 'VSO bruto', vb(T), vbA(T), 'vendas ÷ (estoque inicial + lançamentos + distratos)'),
        cardVso('com-kpi--m2', 'VSO líquido', vl(T), vlA(T), '(vendas − distratos) ÷ (estoque inicial + lançamentos)')
      ].join('');
      const fora = ['R', 'E', 'M', 'L', 'T'];
      const foraN = (x) => fora.reduce((s, c) => s + (x.cont[c] || 0), 0);
      const vgvHtml = (x) => (!x.cv ? (cvOk ? '—' : '…') : x.cv.vgv ? this.fMi(x.cv.vgv) + ` <small title="${x.cv.fonte === 'm2' ? 'Valor padrão m² do Integra (' + x.cv.m2.ano + '): R$ ' + x.cv.m2.v.toLocaleString('pt-BR') + ' × área' : x.cv.fonte === 'm6' ? 'Sem m² cadastrado no Integra: preço médio do m² das vendas de ' + x.cv.m2.n + ' mês(es) com venda (' + x.cv.m2.de.slice(5) + '/' + x.cv.m2.de.slice(0, 4) + ' a ' + x.cv.m2.ate.slice(5) + '/' + x.cv.m2.ate.slice(0, 4) + '): R$ ' + Math.round(x.cv.m2.v).toLocaleString('pt-BR') + '/m² × área' : 'Sem m² no Integra e sem venda recente: preço de tabela do CV'}">${x.cv.fonte === 'm2' ? 'm² Integra' : x.cv.fonte === 'm6' ? 'média 6 meses' : 'CV'}</small>` + (x.cv.semPreco ? ` <small title="${this.fmtInt(x.cv.semPreco)} lotes à venda sem preço no CV">+${this.fmtInt(x.cv.semPreco)} s/ preço</small>` : '') : x.oferta ? `<small>sem preço (${x.cv.fonte === 'cv' ? 'sem m², sem venda recente e sem preço no CV' : 'lote sem área'})</small>` : '—');
      const divHtml = (x) => (!x.cv ? (cvOk ? '—' : '…') : x.cv.div.length ? `<b class="mf-neg" title="${this.esc(x.cv.div.slice(0, 25).join('\n') + (x.cv.div.length > 25 ? '\n…' : ''))}">${this.fmtInt(x.cv.div.length)}</b>` : '0');
      const tags = (x) => (x.lanc ? ' <span class="com-tag">lançamento</span>' : '') + ((this.state.estoqueAoVivo || {})[x.id] ? ' <span class="com-tag com-tag-vivo" title="A Posição de estoque gravada estava desatualizada para esta obra; os lotes foram lidos agora no Sienge.">Sienge agora</span>' : '');
      linhas.sort((a, b) => b.oferta - a.oferta || Number(b.id) - Number(a.id));
      // 09/12/2026: as 18 colunas ficam na janela de detalhe; na tela, 6 colunas principais
      const N = (v) => this.fmtInt(v);
      const cels18 = (x) => [this.detProdTxt(x.id, x.nome) + tags(x), N(x.total), N(x.cont.V || 0), `<b>${N(x.oferta)}</b>`, N(x.cont.D || 0), N(x.cont.C || 0), N(x.cont.P || 0), N(foraN(x)), this.fPc(x.total ? (x.oferta / x.total) * 100 : null), N(x.pv), N(x.pd), this.fPc(vb(x)), this.fPc(vl(x)), this.fPc(vbA(x)), this.fPc(vlA(x)), this.duracao(x.oferta, x.media4), vgvHtml(x), divHtml(x)];
      this._est = { j, linhas, T, TV, cvOk, cels18, vb, vl, vbA, vlA, foraN, dt };
      const rows = linhas.slice(0, 8).map((x) => `<tr class="is-clicavel" tabindex="0" role="button" title="Ver o detalhe do produto" onclick="ComercialApp.detEstoqueProduto(${this.esc(JSON.stringify(x.id))})"><td class="com-vnd-prod" title="${this.esc(this.prodLabel(x.id, x.nome))}${x.lanc ? ' · lançamento' : ''}">${this.prodLabelHtml(x.id, x.nome)}</td>
        <td><b>${N(x.oferta)}</b></td><td>${this.fPc(vl(x))}</td><td title="${this.esc(this.duracao(x.oferta, x.media4))}">${this.duracao(x.oferta, x.media4).replace('estoque aumentando', 'aumentando').replace('sem vendas recentes', 'sem vendas')}</td><td>${!x.cv ? (cvOk ? '—' : '…') : x.cv.vgv ? this.fMi(x.cv.vgv) : '—'}</td></tr>`).join('');
      const sit = [['Disponível', T.cont.D || 0, '#105436', 'D'], ['Reservada', T.cont.C || 0, '#1b8253', 'C'], ['Proposta', T.cont.P || 0, '#7fb89a', 'P'], ['Vendida', T.cont.V || 0, '#1e3a8a', 'V'], ['Fora da oferta', fora.reduce((s, c) => s + (T.cont[c] || 0), 0), '#94a3b8', 'F']];
      return `<div class="com-dash-kpis com-dash-kpis--5">${cards}</div>
        <div class="com-tela3">
          <div class="com-vel-card com-tela3-graf"><div class="com-dash-card-head"><h3>VSO do mês</h3><span class="com-dash-card-sub">bruto e líquido · % do estoque no início do mês</span></div>
            <div class="com-dash-chartbox"><canvas id="com-est-vso"></canvas></div>
            <p class="com-dash-dica">Clique numa barra para ver as vendas e distratos do mês por produto.</p></div>
          <div class="com-vel-card"><h3>Estoque por produto</h3><p>Posição${dt ? ' de ' + dt : ''}. % em estoque e as 18 colunas: clique no produto ou na tabela completa.</p>
            <div class="com-vel-scroll com-tela3-tab"><table class="cc-table com-vnd-table com-tela3-t"><colgroup><col><col style="width:54px"><col style="width:58px"><col style="width:78px"><col style="width:72px"></colgroup><thead><tr><th class="l">Produto</th><th>À venda</th><th title="VSO líquido do período">VSO líq.</th><th>Duração</th><th title="VGV a realizar">VGV</th></tr></thead>
            <tbody>${rows || '<tr><td colspan="5">Nenhuma obra com unidades nos filtros.</td></tr>'}</tbody></table></div>
            ${this.rodapeDet([['Tabela completa (' + N(linhas.length) + ')', 'detEstoqueTodos()']], TV.div ? `<b class="mf-neg">${N(TV.div)} lotes divergentes Sienge × CV</b>` : '')}</div>
          <div class="com-vel-card"><h3>Situação dos lotes</h3><p>${N(T.total)} lotes nas obras filtradas. À venda = disponível + reservada + proposta; reserva técnica, permuta, mútuo, locado e transferido ficam fora.${!cvOk && !this.state.cvUnErro ? ' <b>Lendo o CV…</b>' : ''}</p>
            <div class="com-vel-planos">${this.barrasHtml(sit, T.total)}</div>
            ${this.rodapeDet([['Como o estoque e o VSO são calculados', 'detEstoqueRegra()']])}</div>
        </div>
        ${this.htmlSiengeCv()}`;
    },
    /* Sienge × CV: vendida num sistema e disponível no outro (rotina do servidor, comercial/cv_divergencias). */
    htmlSiengeCv() {
      const d = this.state.cvDiv;
      if (d === undefined && !this._lendoCvDiv) {
        this._lendoCvDiv = true;
        fetch('/api/cv-estoque?acao=divergencias').then((r) => (r.ok ? r.json() : null)).catch(() => null).then((j) => {
          this._lendoCvDiv = false; this.state.cvDiv = j || null;
          const box = document.getElementById('com-sienge-cv'); if (box) box.outerHTML = this.htmlSiengeCv();
        });
      }
      const TIPOS = [['cv_vendida', 'Vendida no CV e disponível no Sienge', 'possível distrato que não chegou ao CV'], ['sienge_vendida', 'Vendida no Sienge e disponível no CV', 'venda que não chegou ao CV'], ['so_sienge', 'Só no Sienge', 'unidade sem par no CV'], ['so_cv', 'Só no CV', 'unidade sem par no Sienge']];
      const cab = '<h3>Sienge × CV</h3>';
      if (d === undefined) return `<div class="com-vel-card" id="com-sienge-cv" style="margin-top:12px">${cab}<p>Lendo a comparação…</p></div>`;
      if (!d || d.vazio || !Array.isArray(d.itens)) return `<div class="com-vel-card" id="com-sienge-cv" style="margin-top:12px">${cab}<p>A comparação ainda não rodou. A rotina lê as unidades do CV uma vez por dia e compara com a Posição de estoque do Sienge.</p></div>`;
      const filtro = this.state.cvDivTipo || '';
      const em = d.em ? new Date(d.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '';
      const chips = TIPOS.map(([t, nome, dica]) => `<button type="button" class="com-kpi ${filtro === t ? 'com-kpi--venda' : ''}" style="cursor:pointer;text-align:left" title="${this.esc(dica)}" onclick="ComercialApp.state.cvDivTipo=ComercialApp.state.cvDivTipo==='${t}'?'':'${t}';document.getElementById('com-sienge-cv').outerHTML=ComercialApp.htmlSiengeCv()"><h4>${nome}</h4><div class="com-kpi-val" style="margin-top:6px">${this.fmtInt((d.totais || {})[t] || 0)}</div><div class="com-kpi-avg">${dica}</div></button>`).join('');
      const SIT = { vendida: 'Vendida', disponivel: 'Disponível', reservada: 'Reservada', reserva_tecnica: 'Reserva técnica', bloqueada: 'Bloqueada', outro: 'Outra' };
      const lista = d.itens.filter((i) => !filtro || i.tipo === filtro);
      const linhas = lista.slice(0, 300).map((i) => `<tr><td class="l">${this.esc(i.empNome)}</td><td>${this.esc(i.unidade)}</td><td>${this.esc(SIT[i.sienge] || '—')}</td><td title="${this.esc(i.cvTexto || '')}">${this.esc(SIT[i.cv] || (i.cv ? i.cv : '—'))}</td><td class="l">${this.esc((TIPOS.find((x) => x[0] === i.tipo) || [])[1] || i.tipo)}</td></tr>`).join('');
      return `<div class="com-vel-card" id="com-sienge-cv" style="margin-top:12px">${cab}
        <p>Unidade vendida num sistema e disponível no outro, nos empreendimentos que existem nos dois (${this.fmtInt(d.empsComparados || 0)} comparados)${em ? '. Leitura de ' + em : ''}. Toque num quadro para filtrar.</p>
        <div class="com-dash-kpis com-dash-kpis--4" style="margin:10px 0">${chips}</div>
        ${lista.length ? `<div class="com-vel-scroll"><table class="cc-table com-vnd-table"><thead><tr><th class="l">Empreendimento</th><th>Unidade</th><th>Sienge</th><th>CV</th><th class="l">Divergência</th></tr></thead><tbody>${linhas}</tbody></table></div>${lista.length > 300 ? `<p class="com-kpi-avg">Mostrando 300 de ${this.fmtInt(lista.length)}.</p>` : ''}` : '<p>Nenhuma divergência.</p>'}
      </div>`;
    },
    detEstoqueCols() {
      const c = (rot, larg) => ({ rot, cls: 'is-right', larg });
      return [{ rot: 'Produto', larg: '220px' }, c('Lotes', '56px'), c('Vendidos', '64px'), c('À venda', '60px'), c('Disponível', '70px'), c('Reservada', '70px'), c('Proposta', '64px'), c('Fora da oferta', '72px'), c('% estoque', '68px'), c('Vendas (período)', '70px'), c('Distratos (período)', '74px'), c('VSO bruto período', '74px'), c('VSO líquido período', '74px'), c('VSO bruto acum.', '74px'), c('VSO líquido acum.', '74px'), c('Duração', '96px'), c('VGV a realizar', '150px'), c('Divergência Sienge × CV', '84px')];
    },
    detEstoqueTodos() {
      const E = this._est; if (!E) return;
      const T = E.T;
      MlDetalhe.abrir({
        titulo: 'Posição do estoque por produto · ' + E.j.rotP + '/' + E.j.year,
        conteudo: {
          resumo: [{ rot: 'Lotes à venda', val: this.fmtInt(T.oferta) }, { rot: 'VGV a realizar', val: E.cvOk ? this.detRs(E.TV.vgv) : 'lendo o CV…' }, { rot: 'VSO líquido (período)', val: this.fPc(E.vl(T)) }, { rot: 'Duração', val: this.duracao(T.oferta, T.media4) }],
          aviso: 'Passe o mouse em "VGV a realizar" para ver de onde vem o preço e na divergência para ver os lotes. Clique num produto para ver o detalhe.',
          colunas: this.detEstoqueCols(),
          linhas: E.linhas.map((x) => ({ cels: E.cels18(x), abrir: () => MlDetalhe.descer(this.nivelEstoqueProduto(x)) })),
          compacto: true, vazio: 'Nenhuma obra com unidades nos filtros.'
        }
      });
    },
    detEstoqueProduto(id) {
      const E = this._est; if (!E) return;
      const x = E.linhas.find((l) => l.id === String(id)); if (x) MlDetalhe.abrir(this.nivelEstoqueProduto(x));
    },
    /** Um produto do estoque: os números principais em cima e as vendas e distratos do período embaixo. */
    nivelEstoqueProduto(x) {
      const E = this._est, cols = this.detEstoqueCols(), cels = E.cels18(x);
      const n = this.nivelContratos(this.prodLabel(x.id, x.nome) + ' · ' + E.j.rotP + '/' + E.j.year, E.j.per, 'ambos', null, (c) => String(this.resolveEnterprise(c).enterpriseId) === String(x.id));
      const orig = n.carregar;
      n.titulo = this.prodLabel(x.id, x.nome);
      n.carregar = async () => {
        const c = await orig();
        c.resumo = [3, 4, 5, 6, 8, 12, 14, 15, 16, 17].map((i) => ({ rot: cols[i].rot, val: cels[i] }));
        c.aviso = 'Vendas e distratos do produto no período (' + E.j.rotP + '/' + E.j.year + '). ' + (c.aviso || 'Clique num contrato para abrir o título.');
        return c;
      };
      return n;
    },
    detEstoqueRegra() {
      const E = this._est; if (!E) return;
      MlDetalhe.abrir({ titulo: 'Como o estoque e o VSO são calculados', conteudo: { html: `<div class="com-vel-card com-pot-card"><p>Posição de estoque gravada no Integra${E.dt ? ' em ' + E.dt : ''}. Estoque à venda = disponível + reservada + proposta; reserva técnica, permuta, mútuo, locado e transferido ficam fora.</p>
        <p>O estoque do início de cada mês é a posição de hoje somando as vendas e tirando os distratos que vieram depois; obra com a primeira venda no período entra como lançamento nesse mês. Período = meses marcados no filtro (${this.esc(E.j.rotP)} · ${E.j.year}); acumulado = ${this.esc(E.j.rotY.replace(/^Acum\.\s*/, ''))} de ${E.j.year}. O VSO do período e o acumulado usam o estoque do início da janela mais o que foi lançado nela.</p>
        <p>VSO bruto = vendas ÷ (estoque inicial + lançamentos + distratos). VSO líquido = (vendas − distratos) ÷ (estoque inicial + lançamentos). Duração = estoque ÷ média do saldo dos últimos 4 meses.</p>
        <p>VGV a realizar = área dos lotes à venda × Valor padrão m² do Integra (Comercial › Tabelas vigentes); obra sem m² cadastrado usa o preço médio do m² dos últimos 6 meses com venda; sem venda recente, o preço de tabela do CV${this.state.cvUnidadesEm ? ' (CV lido às ' + this.state.cvUnidadesEm.toLocaleTimeString('pt-BR').slice(0, 5) + ')' : ''}.</p>
        <p>Divergência (regra do BI): lote bloqueado no CV com motivo diferente da situação do Sienge; "Estratégia Comercial" com Disponível está correto.${this.state.cvUnErro ? ' <span class="mf-neg">CV: ' + this.esc(this.state.cvUnErro) + '</span>' : ''}</p></div>` } });
    },
    /* ---------- cadastro de lotes de venda externa (origem da venda) ---------- */
    async abrirOrigemLotes() {
      let r = { itens: [], versao: 0 };
      try { r = await window.OrionStore.ler('comercial_origem_lotes', []); } catch (e) { /* mostra vazio */ }
      this.state.lotesEdit = (r.itens || []).map((x) => Object.assign({}, x));
      this.state.lotesVersao = r.versao || 0;
      this.state.lotesFiltro = '';
      this.renderOrigemLotes();
    },
    renderOrigemLotes() {
      let el = document.getElementById('com-lotes-modal');
      if (!el) { el = document.createElement('div'); el.id = 'com-lotes-modal'; el.className = 'modal-overlay active'; el.style.zIndex = '99990'; document.body.appendChild(el); }
      const f = String(this.state.lotesFiltro || '').trim().toUpperCase();
      const itens = this.state.lotesEdit;
      const porEmp = {};
      itens.forEach((x) => { porEmp[x.emp] = (porEmp[x.emp] || 0) + 1; });
      const resumo = Object.keys(porEmp).sort().map((k) => `${this.esc(k)}: ${porEmp[k]}`).join(' · ');
      const vis = itens.map((x, i) => [x, i]).filter(([x]) => !f || `${x.emp} ${x.quadra}-${x.lote} ${x.origem}`.toUpperCase().includes(f));
      const inp = (i, k, w) => `<input class="idx-input" style="width:${w}" value="${this.esc(itens[i][k] || '')}" onchange="ComercialApp.state.lotesEdit[${i}].${k}=this.value.trim().toUpperCase()">`;
      const linhas = vis.slice(0, 600).map(([x, i]) => `<tr><td>${inp(i, 'emp', '90px')}</td><td>${inp(i, 'quadra', '70px')}</td><td>${inp(i, 'lote', '70px')}</td>
        <td><select class="idx-select" onchange="ComercialApp.state.lotesEdit[${i}].origem=this.value"><option ${x.origem !== 'Interna' ? 'selected' : ''}>Externa</option><option ${x.origem === 'Interna' ? 'selected' : ''}>Interna</option></select></td>
        <td><button type="button" class="btn btn-secondary" style="height:32px;padding:0 10px" title="Tirar da lista" onclick="ComercialApp.state.lotesEdit.splice(${i},1);ComercialApp.renderOrigemLotes()">Tirar</button></td></tr>`).join('');
      el.style.display = 'flex'; el.classList.add('active');
      el.innerHTML = `<div class="modal-box" style="max-width:720px;width:94vw"><div class="modal-header"><h2>Lotes de venda externa</h2><button type="button" class="btn btn-fechar" onclick="document.getElementById('com-lotes-modal').style.display='none'">Fechar</button></div>
        <div class="modal-body" style="padding:14px 18px;text-align:left">
          <p style="font-size:.8rem;color:#64748b;margin:0 0 6px">Regra do Power BI: o lote que está nesta lista é venda <b>Externa</b>; o que não está é <b>Interna</b>. Empreendimento = código do centro de custo; quadra e lote como no Sienge (ex.: F e 073).</p>
          <p style="font-size:.8rem;color:#105436;margin:0 0 10px"><b>${itens.length}</b> lotes · ${resumo || '—'}</p>
          <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px"><input class="idx-input" style="flex:1;height:40px" placeholder="Buscar (ex.: 13200 F-073)" value="${this.esc(this.state.lotesFiltro || '')}" oninput="ComercialApp.state.lotesFiltro=this.value;clearTimeout(ComercialApp._tLotes);ComercialApp._tLotes=setTimeout(()=>{ComercialApp.renderOrigemLotes();const q=document.querySelector('#com-lotes-modal input');if(q){q.focus();q.setSelectionRange(q.value.length,q.value.length);}},250)">
            <button type="button" class="btn btn-secondary" style="height:40px" onclick="ComercialApp.state.lotesEdit.unshift({emp:'',quadra:'',lote:'',origem:'Externa'});ComercialApp.state.lotesFiltro='';ComercialApp.renderOrigemLotes()">+ Incluir lote</button></div>
          <div style="max-height:52vh;overflow:auto;border:1px solid #e2e8f0;border-radius:8px"><table class="cc-table"><thead><tr><th>Empreendimento</th><th>Quadra</th><th>Lote</th><th>Origem</th><th></th></tr></thead><tbody>${linhas || '<tr><td colspan="5">Nenhum lote.</td></tr>'}</tbody></table></div>
          ${vis.length > 600 ? `<p style="font-size:.75rem;color:#64748b">Mostrando 600 de ${vis.length}. Use a busca.</p>` : ''}
          <div style="display:flex;justify-content:flex-end;margin-top:12px"><button type="button" class="btn btn-primary" onclick="ComercialApp.gravarOrigemLotes()">Salvar</button></div>
          <div id="com-lotes-msg" style="font-size:.8rem;margin-top:8px"></div></div></div>`;
    },
    async gravarOrigemLotes() {
      const msg = document.getElementById('com-lotes-msg');
      const itens = this.state.lotesEdit.filter((x) => x.emp && x.quadra && x.lote).map((x) => ({ emp: String(x.emp), quadra: String(x.quadra), lote: String(x.lote), origem: x.origem === 'Interna' ? 'Interna' : 'Externa' }));
      try {
        this.state.lotesVersao = await window.OrionStore.gravar('comercial_origem_lotes', itens, this.state.lotesVersao);
        this.state.origemLotes = itens; this._mesesTr = null;
        document.getElementById('com-lotes-modal').style.display = 'none';
        if (this.state.loaded) this.updateDashboardUI();
      } catch (e) {
        if (msg) msg.innerHTML = '<span style="color:#b91c1c">Não foi possível salvar: ' + this.esc(e && e.message ? e.message : e) + '</span>';
      }
    },

    /** 08/12/2026: atalho para o Analítico dos Gastos II (Dashboard de orçamento), no lugar do "Analítico de despesas" do BI. */
    async irAnaliticoGastos() {
      try { if (!window.OrionDashOrcamento && typeof window.crmCarregarGrupoSobDemanda === 'function') await window.crmCarregarGrupoSobDemanda('orcamento'); } catch (e) { /* segue */ }
      const D = window.OrionDashOrcamento;
      if (!D) { (window.showToast ? window.showToast('O Dashboard de orçamento não carregou. Abra pelo menu Órion › Dashboard de orçamento.', 'error') : console.warn('O Dashboard de orçamento não carregou. Abra pelo menu Órion › Dashboard de orçamento.')); return; }
      if (!D.pode('analitico')) { (window.showToast ? window.showToast('Seu usuário não tem acesso ao Analítico de gastos do Dashboard de orçamento.', 'error') : console.warn('Seu usuário não tem acesso ao Analítico de gastos do Dashboard de orçamento.')); return; }
      D.ir('analitico2');
    },
    irOrcadoVendas() {
      if (typeof window.switchTab === 'function') window.switchTab('orion-oxr', 'Orçado × Realizado (Órion)');
      let n = 0;
      const t = setInterval(() => { n += 1; const O = window.OrionOxRApp; if (O && typeof O.setAba === 'function') { clearInterval(t); try { O.setAba('vendas'); } catch (e) { /* fica na aba aberta */ } } else if (n > 60) clearInterval(t); }, 500);
    },
    /* ---------- contratos do MEGA (Reserva dos Ypês IV) ---------- */
    abrirMega() {
      let el = document.getElementById('com-mega-modal');
      if (!el) { el = document.createElement('div'); el.id = 'com-mega-modal'; el.className = 'modal-overlay active'; el.style.zIndex = '99990'; document.body.appendChild(el); }
      const L = this.state.mega || [], I = this.state.megaInfo || {};
      const porAno = {};
      L.forEach((r) => { const a = String(r[5] || '').slice(0, 4); if (a) porAno[a] = (porAno[a] || 0) + 1; });
      const dist = L.filter((r) => r[3] === 'Distratado').length;
      el.style.display = 'flex'; el.classList.add('active');
      el.innerHTML = `<div class="modal-box" style="max-width:640px;width:94vw"><div class="modal-header"><h2>Contratos do MEGA — Reserva dos Ypês IV</h2><button type="button" class="btn btn-fechar" onclick="document.getElementById('com-mega-modal').style.display='none'">Fechar</button></div>
        <div class="modal-body" style="padding:14px 18px;text-align:left;font-size:.85rem">
          <p style="color:#64748b;margin:0 0 10px">As vendas e os distratos do Reserva dos Ypês IV (14601) ficam no MEGA, fora do Sienge. Como no Power BI, a venda conta na data do contrato e o distrato na data do status "Distratado". O m² vem do arquivo de estoque do MEGA. Nome e CPF/CNPJ do cliente não são guardados.</p>
          <p><b>${this.fmtInt(L.length)}</b> contratos (${this.fmtInt(dist)} distratados) · por ano da venda: ${Object.keys(porAno).sort().map((a) => a + ': ' + porAno[a]).join(' · ') || '—'}</p>
          <p style="color:#64748b">${I.arquivo ? 'Arquivo: ' + this.esc(I.arquivo) + (I.estoque ? ' · estoque: ' + this.esc(I.estoque) : '') + ' · atualizado em ' + new Date(I.em).toLocaleString('pt-BR') + (I.por ? ' por ' + this.esc(I.por) : '') : 'Ainda não carregado.'}</p>
          <div style="display:flex;flex-direction:column;gap:8px;margin-top:10px">
            <label>Lista de contratos do MEGA (arquivo "14601 - Lista Contratos.xlsx", pasta Banco de Dados › Arquivos - MEGA)<input type="file" id="com-mega-arq" accept=".xlsx"></label>
            <label>Estoque do MEGA do último mês (opcional, para o m²; pasta Arquivos - MEGA › Estoque)<input type="file" id="com-mega-est" accept=".xlsx"></label>
            <div><button type="button" class="btn btn-primary" onclick="ComercialApp.atualizarMega()">Atualizar</button></div>
            <div id="com-mega-msg"></div></div></div></div>`;
    },
    lerXlsx(file) {
      return new Promise((ok, falha) => { const fr = new FileReader(); fr.onerror = () => falha(new Error('não abriu ' + file.name)); fr.onload = () => { try { ok(XLSX.read(new Uint8Array(fr.result), { type: 'array', raw: false })); } catch (e) { falha(e); } }; fr.readAsArrayBuffer(file); });
    },
    async atualizarMega() {
      const msg = document.getElementById('com-mega-msg');
      const f = (document.getElementById('com-mega-arq') || {}).files, fe = (document.getElementById('com-mega-est') || {}).files;
      if (!f || !f[0]) { msg.innerHTML = '<span style="color:#b91c1c">Escolha o arquivo da lista de contratos.</span>'; return; }
      msg.textContent = 'Lendo…';
      try {
        const iso = (v) => { const t = String(v == null ? '' : v).trim(); const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : ''; };
        const num = (v) => { if (typeof v === 'number') return v; const t = String(v || '').replace(/\./g, '').replace(',', '.'); return Number(t) || 0; };
        // m²: arquivo de estoque novo (linhas "Bloco: ... - QUADRA X" seguidas dos lotes) ou o m² que já estava guardado
        const m2 = new Map();
        (this.state.mega || []).forEach((r) => { if (r[7]) m2.set(r[1] + '-' + r[2], r[7]); });
        if (fe && fe[0]) {
          const we = await this.lerXlsx(fe[0]);
          const R = XLSX.utils.sheet_to_json(we.Sheets[we.SheetNames[0]], { header: 1, raw: true, defval: null });
          let q = null;
          R.forEach((r) => { const c1 = r[0]; if (typeof c1 === 'string' && c1.indexOf('Bloco:') >= 0) { q = c1.indexOf(' - ') >= 0 ? c1.split(' - ').slice(1).join(' - ').replace(/^QUADRA\s*/i, '').trim() : null; return; } if (q && c1 != null && r[3] != null && Number(r[3]) > 0) m2.set(q + '-' + String(c1).trim(), Number(r[3])); });
        }
        const wb = await this.lerXlsx(f[0]);
        const R = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
        const h = R[0].map((x) => String(x).trim());
        const ix = (n) => h.indexOf(n);
        const need = ['Contrato', 'Quadra', 'Lote', 'Status', 'Dt. Status', 'Dt. Contrato', 'Valor'];
        if (need.some((n) => ix(n) < 0)) throw new Error('o arquivo não tem as colunas ' + need.join(', '));
        const vistos = new Set(), contratos = [];
        R.slice(1).forEach((r) => {
          const c = String(r[ix('Contrato')] || '').trim(); if (!c || String(r[ix('Valor')]).trim() === 'Valor') return;
          const q = String(r[ix('Quadra')] || '').replace(/^QUADRA\s*/i, '').trim(), l = String(r[ix('Lote')] || '').trim();
          const linha = [c, q, l, String(r[ix('Status')] || '').trim(), iso(r[ix('Dt. Status')]), iso(r[ix('Dt. Contrato')]), Math.round(num(r[ix('Valor')]) * 100) / 100, m2.get(q + '-' + l) || null];
          const k = linha.slice(0, 6).join('|'); if (vistos.has(k)) return; vistos.add(k); contratos.push(linha);
        });
        const itens = { contratos, arquivo: f[0].name, estoque: fe && fe[0] ? fe[0].name : (this.state.megaInfo || {}).estoque || '', em: new Date().toISOString(), por: window.OrionStore.usuario() };
        const r0 = await window.OrionStore.ler('comercial_mega_ypes4', null);
        this.state.megaVersao = await window.OrionStore.gravar('comercial_mega_ypes4', itens, r0.versao || 0);
        this.state.mega = contratos; this.state.megaInfo = itens; this._mesesTr = null;
        this.abrirMega();
        if (this.state.loaded) this.updateDashboardUI();
      } catch (e) { msg.innerHTML = '<span style="color:#b91c1c">Não foi possível atualizar: ' + this.esc(e.message || e) + '</span>'; }
    },

    /* ---------- aba Reservas (CV CRM, relatório de reservas do CVDW) ---------- */
    async carregarReservas(forcar) {
      if (this._lendoRes) return;
      if (this.state.reservas && !forcar) return;
      const CH = 'com_reservas_cv_v1';
      if (!forcar) { try { const c = JSON.parse(sessionStorage.getItem(CH) || 'null'); if (c && Date.now() - c.em < 60 * 60000) { this.state.reservas = c.l; this.state.reservasEm = new Date(c.em); return; } } catch (e) { /* lê de novo */ } }
      this._lendoRes = true; this.state.resErro = ''; this.state.resProg = 0;
      const slim = (x) => [x.idreserva, String(x.data_cad || '').slice(0, 10), x.aprovada === 'Sim' ? 1 : 0, x.situacao || '', Number(x.idsituacao) || 0, String(x.codigointerno_empreendimento || ''), x.empreendimento || '', x.unidade || '', String(x.corretor || '').toUpperCase(), String(x.imobiliaria || '').toUpperCase(), x.regiao || '', String(x.data_venda || '').slice(0, 10), String(x.data_cancelamento || '').slice(0, 10), Number(x.valor_contrato) || 0];
      // o CV limita as chamadas por minuto (429): espera e tenta de novo
      const pag = async (n) => {
        for (let t = 0; t < 8; t++) {
          const r = await fetch('/api/cvcrm-proxy/v1/cvdw/reservas?pagina=' + n + '&registros_por_pagina=500');
          if (r.ok) return r.json();
          if (r.status !== 429 && r.status < 500) throw new Error('CV respondeu ' + r.status);
          await new Promise((ok) => setTimeout(ok, 4000 * (t + 1)));
        }
        throw new Error('o CV não respondeu (limite de chamadas)');
      };
      try {
        const p1 = await pag(1);
        const tot = Number(p1.total_de_paginas) || 1, todos = (p1.dados || []).map(slim);
        let feitas = 1; this.state.resProg = Math.round((feitas / tot) * 100); if (this.state.aba === 'reservas') this.renderExtra();
        const fila = []; for (let i = 2; i <= tot; i++) fila.push(i);
        const trab = async () => { while (fila.length) { const n = fila.shift(); const j = await pag(n); todos.push(...(j.dados || []).map(slim)); feitas += 1; this.state.resProg = Math.round((feitas / tot) * 100); if (this.state.aba === 'reservas' && feitas % 3 === 0) this.renderExtra(); } };
        await Promise.all([trab(), trab()]);
        this.state.reservas = todos; this.state.reservasEm = new Date();
        try { sessionStorage.setItem(CH, JSON.stringify({ em: Date.now(), l: todos })); } catch (e) { /* sem cache */ }
      } catch (e) { this.state.resErro = e.message || String(e); }
      this._lendoRes = false;
      if (this.state.aba === 'reservas') this.renderExtra();
    },
    htmlReservas() {
      const st = this.state;
      if (!st.reservas) {
        if (!this._lendoRes && !st.resErro) this.carregarReservas();
        return `<div class="com-vel-card com-vel-load"><p>${st.resErro ? '<span style="color:#b91c1c">Não foi possível ler as reservas do CV: ' + this.esc(st.resErro) + '</span> <button type="button" class="com-link" onclick="ComercialApp.state.resErro=\'\';ComercialApp.carregarReservas(true)">Tentar de novo</button>' : 'Lendo as reservas no CV CRM… ' + (st.resProg || 0) + '%'}</p></div>`;
      }
      const j = this.janelas(), sel = new Set(j.months);
      const passa = (r) => (!st.fCidade || this.cityFromName(r[6].replace(/\s*-\s*\d+\s*$/, '')) === st.fCidade || String(r[10]).toUpperCase() === st.fCidade);
      const dt = (r) => r[1];
      const per = (r) => { const d = dt(r); return d && Number(d.slice(0, 4)) === j.year && sel.has(Number(d.slice(5, 7))); };
      const ant = (r) => { const d = dt(r); return d && Number(d.slice(0, 4)) === j.year - 1 && sel.has(Number(d.slice(5, 7))); };
      const ytd = (r) => { const d = dt(r); return d && Number(d.slice(0, 4)) === j.year && Number(d.slice(5, 7)) <= j.maxMonth; };
      const ytdA = (r) => { const d = dt(r); return d && Number(d.slice(0, 4)) === j.year - 1 && Number(d.slice(5, 7)) <= j.maxMonth; };
      const L = st.reservas.filter(passa);
      const cnt = (f, g) => L.filter((r) => f(r) && (!g || g(r))).length;
      const apr = (r) => r[2] === 1;
      const fN = (v) => this.fmtInt(v), fP = (v) => this.fDec(v, 1) + '%';
      const conv = (f) => { const n = cnt(f); return n ? (cnt(f, (r) => r[3] === 'Vendida') / n) * 100 : 0; };
      const cards = [
        this.kpiCard('com-kpi--venda', 'Reservas', cnt(per), cnt(ant), cnt(ytd), cnt(ytdA), fN, 'reservas cadastradas no CV (data do cadastro)', false, j.rotP, j.rotY),
        this.kpiCard('com-kpi--var', 'Aprovadas', cnt(per, apr), cnt(ant, apr), cnt(ytd, apr), cnt(ytdA, apr), fN, 'reservas com aprovação "Sim"', false, j.rotP, j.rotY),
        this.kpiCard('com-kpi--distrato', 'Não aprovadas', cnt(per, (r) => !apr(r)), cnt(ant, (r) => !apr(r)), cnt(ytd, (r) => !apr(r)), cnt(ytdA, (r) => !apr(r)), fN, 'reservas sem aprovação', true, j.rotP, j.rotY),
        this.kpiCard('com-kpi--rel', 'Viraram venda', conv(per), conv(ant), conv(ytd), conv(ytdA), fP, 'reservas do período hoje na situação "Vendida"', false, j.rotP, j.rotY)
      ].join('');
      // 09/12/2026: situação e tabela acompanham o botão "mês | Acumulado"
      const rotJ = st.acum ? j.rotY : j.rotP;
      const P = L.filter(st.acum ? ytd : per), tot = P.length;
      this._res = { j, L, P, per, passa, rot: rotJ };
      const sits = {}; P.forEach((r) => { const k = r[3] || '—'; const o = sits[k] || (sits[k] = { n: 0, ord: r[4] }); o.n += 1; });
      const top6 = new Set(Object.entries(sits).sort((a, b) => b[1].n - a[1].n).slice(0, 6).map((e) => e[0]));
      const barS = Object.entries(sits).filter((e) => top6.has(e[0])).sort((a, b) => a[1].ord - b[1].ord).map(([k, o]) => [k, o.n, k === 'Vendida' ? '#105436' : /Distrato|Cancel/i.test(k) ? '#dc2626' : '#1e3a8a', k]);
      const outrasS = Object.keys(sits).length - top6.size;
      const emp = {}; P.forEach((r) => { const k = r[6] || '—'; const o = emp[k] || (emp[k] = { cod: r[5], n: 0, a: 0, v: 0 }); o.n += 1; if (apr(r)) o.a += 1; if (r[3] === 'Vendida') o.v += 1; });
      const lE = Object.entries(emp).sort((a, b) => b[1].n - a[1].n);
      const linhasE = lE.slice(0, 6).map(([k, o]) => `<tr class="is-clicavel" tabindex="0" role="button" title="${this.esc(k)} · ${fN(o.v)} viraram venda · ver as reservas" onclick="ComercialApp.detReservas('emp', ${this.esc(JSON.stringify(k))})"><td class="com-vnd-prod">${this.esc(k)}</td><td>${fN(o.n)}</td><td>${fN(o.a)}</td><td>${this.fPc(o.n ? (o.v / o.n) * 100 : null)}</td></tr>`).join('');
      const em = st.reservasEm ? st.reservasEm.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
      return `<div class="com-dash-kpis">${cards.replace(/<article class="com-kpi /g, '<article tabindex="0" role="button" title="Ver as reservas do período" onclick="ComercialApp.detReservas()" class="com-kpi is-clicavel ')}</div>
        <div class="com-tela3">
          <div class="com-vel-card com-tela3-graf"><div class="com-dash-card-head"><h3>Reservas por mês</h3><span class="com-dash-card-sub">aprovadas e não aprovadas · ${j.year}</span></div>
            <div class="com-dash-chartbox"><canvas id="com-res-mes"></canvas></div>
            <p class="com-dash-dica" title="Data do cadastro no CV. Empresa e Origem não se aplicam (o CV não traz a empresa).">CV CRM, lido em ${em} (<button type="button" class="com-link" onclick="ComercialApp.state.reservas=null;ComercialApp.carregarReservas(true);ComercialApp.renderExtra()">atualizar</button>). Clique num mês para ver as reservas.</p></div>
          <div class="com-vel-card"><h3>Situação no CV</h3><p>${this.esc(rotJ)} · ${j.year}. Clique para ver as reservas.</p>
            <div class="com-vel-planos">${this.barrasDet(barS, tot, 'detReservasSit')}</div>
            ${outrasS > 0 ? this.rodapeDet([['Outras situações (' + fN(outrasS) + ')', 'detReservas()']]) : ''}</div>
          <div class="com-vel-card"><h3>Por empreendimento</h3><p>${this.esc(rotJ)} · ${j.year}. Clique para ver as reservas.</p>
            <div class="com-vel-scroll com-tela3-tab"><table class="cc-table com-vnd-table com-tela3-t"><colgroup><col><col style="width:62px"><col style="width:70px"><col style="width:60px"></colgroup><thead><tr><th class="l">Empreendimento</th><th>Reservas</th><th>Aprovadas</th><th>% venda</th></tr></thead><tbody>${linhasE || '<tr><td colspan="4">Nenhuma reserva no período.</td></tr>'}</tbody></table></div>
            ${this.rodapeDet([['Analítico de reservas (' + fN(tot) + ')', 'detReservas()']])}</div>
        </div>`;
    },
    detReservasSit(k) { this.detReservas('sit', k); },
    /** Analítico de reservas na janela de detalhe (sem dados pessoais do cliente). tipo: 'emp' | 'sit' | 'mes' | vazio. */
    detReservas(tipo, chave) {
      const R = this._res; if (!R) return;
      let L = R.P, tit = 'Reservas · ' + R.rot + '/' + R.j.year;
      if (tipo === 'emp') { L = L.filter((r) => (r[6] || '—') === chave); tit = chave + ' · reservas'; }
      if (tipo === 'sit') { L = L.filter((r) => (r[3] || '—') === chave); tit = 'Reservas: ' + chave + ' · ' + R.rot + '/' + R.j.year; }
      if (tipo === 'mes') { const [y, m] = chave.split('-').map(Number); L = R.L.filter((r) => r[1] && Number(r[1].slice(0, 4)) === y && Number(r[1].slice(5, 7)) === m); tit = 'Reservas · ' + MES[m - 1] + '/' + y; }
      const fD = (d) => (d ? d.split('-').reverse().join('/') : '—');
      const ord = L.slice().sort((a, b) => String(b[1]).localeCompare(String(a[1])));
      const apr = ord.filter((r) => r[2] === 1).length, vend = ord.filter((r) => r[3] === 'Vendida').length;
      MlDetalhe.abrir({
        titulo: tit,
        conteudo: {
          resumo: [{ rot: 'Reservas', val: this.fmtInt(ord.length) }, { rot: 'Aprovadas', val: this.fmtInt(apr) }, { rot: 'Viraram venda', val: this.fmtInt(vend) + ' · ' + this.fPc(ord.length ? (vend / ord.length) * 100 : null) }],
          aviso: 'Fonte: CV CRM. Sem dados pessoais do cliente.',
          colunas: [{ rot: 'Reserva', larg: '70px' }, { rot: 'Data', larg: '84px' }, { rot: 'Empreendimento' }, { rot: 'Unidade', larg: '90px' }, { rot: 'Corretor', larg: '18%' }, { rot: 'Imobiliária', larg: '18%' }, { rot: 'Situação', larg: '120px' }, { rot: 'Aprovada', larg: '70px' }, { rot: 'Valor do contrato', cls: 'is-right', larg: '110px' }],
          linhas: ord.map((r) => ({ cels: [this.esc(r[0]), fD(r[1]), this.esc(r[6]), this.esc(r[7]), this.esc(r[8]), this.esc(r[9]), this.esc(r[3]), r[2] === 1 ? 'Sim' : 'Não', r[13] ? this.detRs(r[13]) : '—'] })),
          compacto: true, vazio: 'Nenhuma reserva neste recorte.'
        }
      });
    },
    graficosReservas() {
      if (!this.state.reservas) return;
      const j = this.janelas(), st = this.state;
      // 09/12/2026: só os 12 meses do ano escolhido, com o total em cima
      const serie = []; for (let m = 1; m <= 12; m++) serie.push({ year: j.year, month: m, a: 0, n: 0 });
      st.reservas.forEach((r) => {
        if (st.fCidade && this.cityFromName(r[6].replace(/\s*-\s*\d+\s*$/, '')) !== st.fCidade && String(r[10]).toUpperCase() !== st.fCidade) return;
        const d = r[1]; if (!d) return; const y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7));
        const i = y === j.year && m <= j.maxMonth ? m - 1 : -1; if (i < 0) return;
        if (r[2] === 1) serie[i].a += 1; else serie[i].n += 1;
      });
      this._grafClique = { 'com-res-mes': (s) => this.detReservas('mes', s.year + '-' + s.month) };
      this.graficoBarras('com-res-mes', serie, serie.map((s) => MES[s.month - 1]), [
        { label: 'Aprovadas', data: serie.map((s) => s.a), backgroundColor: COR_OK, stack: 'r' },
        { label: 'Não aprovadas', data: serie.map((s) => s.n), backgroundColor: COR_L, stack: 'r' }
      ], (v) => (v ? Math.round(v).toLocaleString('pt-BR') : ''), true, { semAno: true, totalTopo: true });
    },

    /* ---------- render das abas extras ---------- */
    /* ---------- 09/12/2026: Visão geral × Análise (Vendas, Distratos, Estoque e VSO) ----------
     * Visão geral = 3 cartões simples (número do período e, embaixo, o acumulado e a variação), 1 gráfico do ano contra o
     * ano anterior e um Top 5. Análise = a tela completa de antes. Os números são os mesmos da Análise. */
    ABAS_VISAO: ['vendas', 'distratos'],
    visaoDe(aba) { return ((this.state.visao || {})[aba]) === 'analise' ? 'analise' : 'geral'; },
    setVisao(v) {
      this.state.visao = Object.assign({}, this.state.visao || {}, { [this.state.aba]: v === 'analise' ? 'analise' : 'geral' });
      this.renderExtra();
    },
    visaoSeg() {
      const rot = { vendas: 'Planos e preço', distratos: 'Motivos e restituição', estoque: 'Lotes e divergências' }[this.state.aba] || 'Análise';
      const acum = this.visaoDe(this.state.aba) === 'analise' ? this.acumSeg() : '';
      return `<div class="com-visao">${acum}${this.segHtml('setVisao', [['geral', 'Visão geral'], ['analise', rot]], this.visaoDe(this.state.aba))}</div>`;
    },
    /** Variação em % (verde/vermelho); inv = menor é melhor. */
    varPc(v, p, inv) {
      if (!(p > 0)) return '';
      const d = ((v - p) / p) * 100;
      const bom = inv ? d < 0 : d > 0;
      const cor = Math.abs(d) < 0.05 ? '#64748b' : bom ? '#166534' : '#b91c1c';
      return `<b style="color:${cor}">${d > 0 ? '+' : ''}${this.fDec(d, 0)}%</b>`;
    },
    /** Cartão simples: número do período grande; embaixo, uma linha pequena. */
    kpiSimples(cls, titulo, valor, pe, dica) {
      return `<article class="com-kpi com-kpi-s ${cls}"${dica ? ` title="${this.esc(dica)}"` : ''}><h4>${titulo}</h4><div class="com-kpi-val">${valor}</div><div class="com-kpi-s-pe">${pe}</div></article>`;
    },
    /** Pé padrão: "acum. X · +y% vs 2025". */
    peAcum(j, ytd, ytdAnt, fmt, inv) {
      const v = this.varPc(ytd, ytdAnt, inv);
      return `acum. ${fmt(ytd)}${v ? ` · ${v} vs ${j.year - 1}` : ''}`;
    },
    /** Dica do cartão: período × mesmo período do ano anterior. */
    dicaAnt(j, per, ant, fmt) { return `${j.rotP}/${j.year}: ${fmt(per)} · mesmo período de ${j.year - 1}: ${fmt(ant)}`; },
    /** Gráfico de 12 meses: ano em cor forte, ano anterior em cinza (só o ano atual com número em cima). */
    graficoAno(id, j, serie, val, cor, fmt, tipoDet) {
      const cur = [], ant = [];
      serie.forEach((s) => {
        if (s.year === j.year) cur[s.month - 1] = val(s);
        else if (s.year === j.year - 1) ant[s.month - 1] = val(s);
      });
      const meses = []; for (let m = 1; m <= 12; m++) meses.push({ year: j.year, month: m, _semAno: true });
      this._grafClique = Object.assign({}, this._grafClique, { [id]: (s) => this.detMes(s.month <= j.maxMonth ? j.year : j.year - 1, s.month, tipoDet) });
      this.graficoBarras(id, meses, MES.slice(), [
        { label: String(j.year), data: meses.map((s, i) => (cur[i] == null ? null : cur[i])), backgroundColor: cor },
        { label: String(j.year - 1), data: meses.map((s, i) => ant[i] || 0), backgroundColor: '#cbd5e1', rotuloCor: '#64748b' }
      ], fmt, false, { semAno: true });
    },
    cartaoGraf(id, titulo, sub) {
      return `<div class="com-vel-card com-tela3-graf"><div class="com-dash-card-head"><h3>${titulo}</h3><span class="com-dash-card-sub">${sub}</span></div>
        <div class="com-dash-chartbox com-geral-chart"><canvas id="${id}"></canvas></div>
        <p class="com-dash-dica">Clique num mês para ver os produtos e os contratos.</p></div>`;
    },
    /** Top 5 em linhas simples: [{nome (html), val (html), sub, clique}]. */
    top5Html(titulo, sub, itens, rodape) {
      const linhas = itens.slice(0, 5).map((x, i) => `<div class="com-top5-l${x.clique ? ' is-clicavel' : ''}"${x.clique ? ` role="button" tabindex="0" title="Ver os contratos" onclick="${x.clique}" onkeydown="if(event.key==='Enter'){${x.clique}}"` : ''}>
          <span class="com-top5-pos">${i + 1}</span><span class="com-top5-nome" title="${this.esc(x.titulo || '')}">${x.nome}</span><span class="com-top5-val">${x.val}${x.sub ? `<small>${x.sub}</small>` : ''}</span></div>`).join('');
      return `<div class="com-vel-card com-top5"><h3>${titulo}</h3><p>${sub}</p>
        <div class="com-top5-lista">${linhas || '<p>Nada no período.</p>'}</div>${rodape || ''}</div>`;
    },
    htmlGeralVendas() {
      const { j, B, prod } = this.aggVendas();
      const tk = (b) => (b.n ? b.vgv / b.n : 0), liq = (b) => b.vgv - b.dvgv;
      const fMi = (v) => this.fMi(v), fR = (v) => this.fRs(v);
      const cards = [
        this.kpiClic(this.kpiSimples('com-kpi--venda', 'VGV realizado · ' + this.esc(j.rotP), fMi(B.per.vgv), this.peAcum(j, B.ytd.vgv, B.ytdAnt.vgv, fMi), this.dicaAnt(j, B.per.vgv, B.ant.vgv, fMi) + ' · ' + this.fmtInt(B.per.n) + ' vendas'), 'venda', 'vendas por produto e contrato'),
        this.kpiClic(this.kpiSimples('com-kpi--var', 'VGV líquido · ' + this.esc(j.rotP), fMi(liq(B.per)), this.peAcum(j, liq(B.ytd), liq(B.ytdAnt), fMi), 'VGV das vendas − VGV dos contratos distratados. ' + this.dicaAnt(j, liq(B.per), liq(B.ant), fMi)), 'saldo', 'vendas e distratos por produto e contrato'),
        this.kpiClic(this.kpiSimples('com-kpi--rel', 'Ticket médio · ' + this.esc(j.rotP), fR(tk(B.per)), this.peAcum(j, tk(B.ytd), tk(B.ytdAnt), fR), 'VGV realizado ÷ nº de vendas. ' + this.dicaAnt(j, tk(B.per), tk(B.ant), fR)), 'venda')
      ].join('');
      const top = prod.filter((x) => x.n > 0).sort((a, b) => b.n - a.n || b.vgv - a.vgv).map((x) => ({
        nome: this.prodLabelHtml(x.id, x.nome), titulo: this.prodLabel(x.id, x.nome), val: this.fmtInt(x.n) + (x.n === 1 ? ' venda' : ' vendas'), sub: fMi(x.vgv),
        clique: `ComercialApp.detProdutoTipo(${this.esc(JSON.stringify(x.nome))}, 'venda')`
      }));
      return `${this.visaoSeg()}<div class="com-dash-kpis com-dash-kpis--3 com-kpis-s">${cards}</div>
        <div class="com-geral">
          ${this.cartaoGraf('com-g-vnd', 'VGV realizado por mês', 'R$ milhões · ' + j.year + ' × ' + (j.year - 1))}
          ${this.top5Html('Top 5 produtos', this.esc(j.rotP) + ' · ' + j.year + ', pelo nº de vendas.', top, this.rodapeDet([['Todos os produtos', 'detVendasProdutos()']]))}
        </div>`;
    },
    graficosGeralVendas() {
      const { j, serie } = this.aggVendas();
      this.graficoAno('com-g-vnd', j, serie, (s) => s.vgv / 1e6, COR_V, (v) => (v ? this.fDec(v, 1) : ''), 'venda');
    },
    htmlGeralDistratos() {
      if (!this.state.motivos) { this.carregarMotivos(); return this.visaoSeg() + '<div class="com-vel-card com-vel-load"><p>Lendo o cadastro de motivos…</p></div>'; }
      const A = this.aggDistratos(), { j, B } = A;
      const taxa = (b) => (b.vendas ? (b.n / b.vendas) * 100 : 0);
      const fN = (v) => this.fmtInt(v), fP = (v) => this.fDec(v, 1) + '%', fMi = (v) => this.fMi(v);
      const cards = [
        this.kpiSimples('com-kpi--distrato', 'Distratos · ' + this.esc(j.rotP), fN(B.per.n), this.peAcum(j, B.ytd.n, B.ytdAnt.n, fN, true), 'Contratos cancelados (data do cancelamento). ' + this.dicaAnt(j, B.per.n, B.ant.n, fN)),
        this.kpiSimples('com-kpi--distrato', 'Taxa de distrato · ' + this.esc(j.rotP), fP(taxa(B.per)), this.peAcum(j, taxa(B.ytd), taxa(B.ytdAnt), fP, true), 'Distratos ÷ vendas do período. ' + this.dicaAnt(j, taxa(B.per), taxa(B.ant), fP)),
        this.kpiSimples('com-kpi--distrato', 'VGV distratado · ' + this.esc(j.rotP), fMi(B.per.vgv), this.peAcum(j, B.ytd.vgv, B.ytdAnt.vgv, fMi, true), 'Preço total da venda dos contratos cancelados. ' + this.dicaAnt(j, B.per.vgv, B.ant.vgv, fMi))
      ].map((h) => this.kpiClic(h, 'distrato', 'distratos por produto e contrato')).join('');
      const CORC = { Financeiros: '#f37021', 'Plano Pessoal': '#105436', Produto: '#ff9d5c', 'Saúde': '#1b8253', 'ADM Ellenco': '#475569', Outros: '#94a3b8' };
      const tot = B.per.n;
      const top = A.motivos.slice().sort((a, b) => b.n - a.n).map((m) => ({
        nome: `<i class="com-top5-cor" style="background:${CORC[m.classe] || '#64748b'}"></i>${this.esc(m.nome)}`, titulo: m.nome + ' · ' + m.classe,
        val: fN(m.n), sub: this.fPc(tot ? (m.n / tot) * 100 : null),
        clique: `ComercialApp.detMotivo(${this.esc(JSON.stringify(m.nome))})`
      }));
      return `${this.visaoSeg()}<div class="com-dash-kpis com-dash-kpis--3 com-kpis-s">${cards}</div>
        <div class="com-geral">
          ${this.cartaoGraf('com-g-dis', 'Distratos por mês', 'nº de contratos · ' + j.year + ' × ' + (j.year - 1))}
          ${this.top5Html('Principais motivos', this.esc(j.rotP) + ' · ' + j.year + '. Cor pela classificação do motivo.', top, this.rodapeDet([['Contratos distratados (' + fN(A.lista.length) + ')', "detKpiContratos('distrato')"]]))}
        </div>`;
    },
    detMotivo(nome) {
      const ant = this.state.disDim;
      this.state.disDim = 'motivo';
      try { this.detDimDistrato(nome); } finally { this.state.disDim = ant; }
    },
    graficosGeralDistratos() {
      if (!this.state.motivos) return;
      const A = this.aggDistratos();
      this.graficoAno('com-g-dis', A.j, A.serie, (s) => A.INI.reduce((t, k) => t + (s[k] || 0), 0), COR_D, (v) => (v ? Math.round(v).toLocaleString('pt-BR') : ''), 'distrato');
    },
    /* ---------- 09/12/2026: abas Estoque e VSO (antes "Estoque e VSO") ----------
     * As duas usam as mesmas contas de antes (htmlEstoque monta this._est); a tela antiga não é mostrada. */
    htmlAbaEstoque() {
      const base = this.htmlEstoque(), E = this._est;
      if (!E || !this.state.estoquePorEmp) return base;
      const { T, TV, cvOk, linhas, dt } = E;
      const N = (v) => this.fmtInt(v);
      const vgv = cvOk ? this.fMi(TV.vgv) : this.state.cvUnErro ? '—' : '…';
      const vgvPe = cvOk ? (TV.com ? 'ticket ' + this.fRs(TV.vgv / TV.com) + ' por lote' : '') : this.state.cvUnErro ? `CV não respondeu · <button type="button" class="com-link" onclick="ComercialApp.state.cvUnErro='';ComercialApp.carregarUnidadesCV(true)">tentar de novo</button>` : `<span id="com-vgv-real">lendo o CV${this.state.cvUnProg ? ' (' + this.state.cvUnProg + ')' : '…'}</span>`;
      const cards = [
        this.kpiSimples('com-kpi--venda', 'Lotes à venda', N(T.oferta), `disponível ${N(T.cont.D || 0)} · reservada ${N(T.cont.C || 0)} · proposta ${N(T.cont.P || 0)}`, 'Disponível + reservada + proposta' + (dt ? ' (posição de ' + dt + ')' : '')),
        this.kpiSimples('com-kpi--m2', 'VGV a realizar', vgv, vgvPe, cvOk ? `m² do Integra ${this.fMi(TV.m2)} · média 6 meses ${this.fMi(TV.m6)} · tabela do CV ${this.fMi(TV.cvv)}` : ''),
        this.kpiSimples('com-kpi--var', '% do total em estoque', this.fPc(T.total ? (T.oferta / T.total) * 100 : null), N(T.total) + ' lotes nas obras filtradas'),
        this.kpiSimples('com-kpi--plano', 'Duração do estoque', this.duracao(T.oferta, T.media4), 'no ritmo dos últimos 4 meses', `Estoque ÷ média do saldo (vendas − distratos) dos últimos 4 meses: ${this.fDec(T.media4, 1)} lotes/mês`)
      ].join('');
      const rows = linhas.slice(0, 9).map((x) => `<tr class="is-clicavel" tabindex="0" role="button" title="${this.esc(this.prodLabel(x.id, x.nome))}${x.lanc ? ' · lançamento' : ''} · ver o detalhe" onclick="ComercialApp.detEstoqueProduto(${this.esc(JSON.stringify(x.id))})"><td class="com-vnd-prod">${this.prodLabelHtml(x.id, x.nome)}</td>
        <td><b>${N(x.oferta)}</b></td><td>${this.fPc(x.total ? (x.oferta / x.total) * 100 : null)}</td><td title="${this.esc(this.duracao(x.oferta, x.media4))}">${this.duracao(x.oferta, x.media4).replace('estoque aumentando', 'aumentando').replace('sem vendas recentes', 'sem vendas')}</td><td>${!x.cv ? (cvOk ? '—' : '…') : x.cv.vgv ? this.fMi(x.cv.vgv) : '—'}</td></tr>`).join('');
      const fora = ['R', 'E', 'M', 'L', 'T'];
      const sit = [['Disponível', T.cont.D || 0, '#105436', 'D'], ['Reservada', T.cont.C || 0, '#1b8253', 'C'], ['Proposta', T.cont.P || 0, '#7fb89a', 'P'], ['Vendida', T.cont.V || 0, '#1e3a8a', 'V'], ['Fora da oferta', fora.reduce((t, c) => t + (T.cont[c] || 0), 0), '#94a3b8', 'F']];
      return `<div class="com-dash-kpis com-kpis-s">${cards}</div>
        <div class="com-tela3 com-tela2">
          <div class="com-vel-card"><h3>Estoque por produto</h3><p>Posição${dt ? ' de ' + dt : ''}. Clique no produto para ver o detalhe.</p>
            <div class="com-vel-scroll com-tela3-tab"><table class="cc-table com-vnd-table com-tela3-t"><colgroup><col><col style="width:64px"><col style="width:72px"><col style="width:86px"><col style="width:84px"></colgroup><thead><tr><th class="l">Produto</th><th>À venda</th><th>% estoque</th><th>Duração</th><th title="VGV a realizar">VGV</th></tr></thead>
            <tbody>${rows || '<tr><td colspan="5">Nenhuma obra com unidades nos filtros.</td></tr>'}</tbody></table></div>
            ${this.rodapeDet([['Tabela completa (' + N(linhas.length) + ')', 'detEstoqueTodos()']], TV.div ? `<b class="mf-neg">${N(TV.div)} lotes divergentes Sienge × CV</b>` : '')}</div>
          <div class="com-vel-card"><h3>Situação dos lotes</h3><p>${N(T.total)} lotes nas obras filtradas.</p>
            <div class="com-vel-planos">${this.barrasHtml(sit, T.total)}</div>
            ${this.rodapeDet([['Como o estoque é calculado', 'detEstoqueRegra()']], 'Fora da oferta: reserva técnica, permuta, mútuo, locado e transferido.')}</div>
        </div>`;
    },
    setVsoTipo(t) { this.state.vsoTipo = t === 'bruto' ? 'bruto' : 'liquido'; this.renderExtra(); },
    htmlAbaVso() {
      const base = this.htmlEstoque(), E = this._est;
      if (!E || !this.state.estoquePorEmp) return base;
      const { j, T, linhas, vb, vl, vbA, vlA } = E;
      const N = (v) => this.fmtInt(v), P = (v) => this.fPc(v);
      // cartão com o período e o acumulado (o botão "mês | Acumulado" mostra um dos dois)
      const card = (cls, t, per, ytd, pePer, peYtd, dica) => `<article class="com-kpi ${cls}" title="${this.esc(dica)}"><h4>${t}</h4><div class="com-kpi-split">
          <div><div class="com-kpi-val">${per}</div><div class="com-kpi-comp">${pePer}</div></div>
          <div><div class="com-kpi-val">${ytd}</div><div class="com-kpi-comp">${peYtd}</div></div></div></article>`;
      const cards = [
        card('com-kpi--m2', 'VSO líquido', P(vl(T)), P(vlA(T)), 'vendas − distratos sobre o estoque', 'vendas − distratos sobre o estoque', '(vendas − distratos) ÷ (estoque inicial + lançamentos)'),
        card('com-kpi--rel', 'VSO bruto', P(vb(T)), P(vbA(T)), 'vendas sobre o estoque', 'vendas sobre o estoque', 'vendas ÷ (estoque inicial + lançamentos + distratos)'),
        card('com-kpi--venda', 'Vendas líquidas', N(T.pv - T.pd), N(T.apv - T.apd), `${N(T.pv)} vendas · ${N(T.pd)} distratos`, `${N(T.apv)} vendas · ${N(T.apd)} distratos`, 'Lotes vendidos menos lotes distratados nas obras do estoque'),
        card('com-kpi--plano', 'Estoque no início', N(T.ofIni), N(T.aofIni), 'início do período + lançamentos', 'início do ano + lançamentos', 'Lotes à venda no início da janela mais os lançados nela')
      ].join('');
      const acum = !!this.state.acum;
      const L = linhas.map((x) => (acum ? { x, v: x.apv, d: x.apd, b: vbA(x), l: vlA(x) } : { x, v: x.pv, d: x.pd, b: vb(x), l: vl(x) }))
        .filter((r) => r.v || r.d).sort((a, b) => (b.v - b.d) - (a.v - a.d) || b.v - a.v);
      const rows = L.slice(0, 8).map((r) => `<tr class="is-clicavel" tabindex="0" role="button" title="${this.esc(this.prodLabel(r.x.id, r.x.nome))} · ver o detalhe" onclick="ComercialApp.detEstoqueProduto(${this.esc(JSON.stringify(r.x.id))})"><td class="com-vnd-prod">${this.prodLabelHtml(r.x.id, r.x.nome)}</td>
        <td>${N(r.v)}</td><td>${N(r.d)}</td><td>${P(r.b)}</td><td><b>${P(r.l)}</b></td></tr>`).join('');
      const tipo = this.state.vsoTipo === 'bruto' ? 'bruto' : 'liquido';
      return `<div class="com-visao">${this.acumSeg()}</div><div class="com-dash-kpis">${cards}</div>
        <div class="com-geral">
          <div class="com-vel-card com-tela3-graf"><div class="com-dash-card-head"><h3>VSO ${tipo === 'bruto' ? 'bruto' : 'líquido'} por mês</h3>${this.segHtml('setVsoTipo', [['liquido', 'Líquido'], ['bruto', 'Bruto']], tipo)}</div>
            <div class="com-dash-chartbox com-geral-chart"><canvas id="com-vso-mes"></canvas></div>
            <p class="com-dash-dica">% do estoque no início do mês · ${j.year} × ${j.year - 1}. Clique num mês para ver as vendas e os distratos.</p></div>
          <div class="com-vel-card com-tela3"><h3>VSO por produto</h3><p>${this.esc(acum ? j.rotY : j.rotP)} · ${j.year}. Clique no produto para ver o detalhe.</p>
            <div class="com-vel-scroll com-tela3-tab"><table class="cc-table com-vnd-table com-tela3-t"><colgroup><col><col style="width:52px"><col style="width:58px"><col style="width:54px"><col style="width:58px"></colgroup><thead><tr><th class="l">Produto</th><th>Vendas</th><th>Distratos</th><th>Bruto</th><th>Líquido</th></tr></thead>
            <tbody>${rows || '<tr><td colspan="5">Nenhuma venda ou distrato no período.</td></tr>'}</tbody></table></div>
            ${this.rodapeDet([['Tabela completa (' + N(linhas.length) + ')', 'detEstoqueTodos()'], ['Como o VSO é calculado', 'detEstoqueRegra()']])}</div>
        </div>`;
    },
    graficosVso() {
      if (!this.state.estoquePorEmp) return;
      const { j, serie } = this.aggEstoque();
      const bruto = this.state.vsoTipo === 'bruto';
      const val = bruto ? (s) => (s.oferta + s.d > 0 ? (s.v / (s.oferta + s.d)) * 100 : 0) : (s) => (s.oferta > 0 ? ((s.v - s.d) / s.oferta) * 100 : 0);
      this.graficoAno('com-vso-mes', j, serie, val, bruto ? COR_V : COR_OK, (v) => (v ? this.fDec(v, 1) : ''), 'ambos');
    },
    renderExtra() {
      const box = document.getElementById('comercial-aba-extra');
      if (!box || !this.ABAS_EXTRA.includes(this.state.aba)) return;
      if (!this.state.loaded) { box.innerHTML = ''; return; }
      if (!this.state.unidadesMap) this.carregarUnidadesEstoque();
      this.destroyCharts();
      const aba = this.state.aba;
      const geral = this.ABAS_VISAO.includes(aba) && this.visaoDe(aba) === 'geral';
      if (aba === 'vendas') {
        if (geral) { box.innerHTML = this.htmlGeralVendas(); this.graficosGeralVendas(); } else { box.innerHTML = this.visaoSeg() + this.htmlVendas(); this.graficosVendas(); }
      } else if (aba === 'distratos') {
        if (geral) { box.innerHTML = this.htmlGeralDistratos(); this.graficosGeralDistratos(); } else { box.innerHTML = this.visaoSeg() + this.htmlDistratos(); this.graficosDistratos(); }
      } else if (aba === 'estoque') { box.innerHTML = this.htmlAbaEstoque(); }
      else if (aba === 'vso') { box.innerHTML = this.htmlAbaVso(); this.graficosVso(); }
      else if (aba === 'reservas') { box.innerHTML = `<div class="com-visao">${this.acumSeg()}</div>` + this.htmlReservas(); this.graficosReservas(); }
      this.moverBotoes();
      if (window.lucide) window.lucide.createIcons();
    }
  });
})();
