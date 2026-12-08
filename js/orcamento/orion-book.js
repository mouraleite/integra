/* Órion › Book de resultados (08/12/2026) — fase 1.
 * O livro gerencial para os sócios (modelo: book de set/2026), por MÊS, TRIMESTRE, SEMESTRE ou ANO, sempre com:
 *   período · período anterior · mesmo período do ano anterior · acumulado do ano · acumulado do ano anterior.
 * Os números NÃO são recalculados aqui: vêm das mesmas regras das telas de origem.
 *  - Dados operacionais: contratos do Dashboard Comercial (ComercialApp.mesesTratados: venda pela data do contrato,
 *    distrato pela data do cancelamento, MEGA incluído, regras do Power BI); VGV = preço total da venda.
 *  - Resultado contábil: balancete do Sienge, grupos da tela Contábil › DRE (ContabilApp.montarDre). DRE pelo balancete
 *    sem o lançamento de encerramento (o ano fechado não zera o resultado); balanço pelos saldos do fim do período.
 * Regras de período: fluxos somam os meses; saldos são do último mês; taxas e margens sobre os totais do período.
 * A contabilidade fecha cada mês no mês seguinte: período que termina depois de dois meses atrás é marcado "pode mudar".
 * Fase 2 (próximos passos): orçado e forecast, VGV da Moura Leite, saldo retido/permuta, efeito mix, EBITDA, captações,
 * inadimplência, pipeline. Fase 3: fechar o book (foto) e gerar a apresentação pelos modelos. Só lê: não grava nada. */
(function () {
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const k2 = (a, m) => a + '-' + String(m).padStart(2, '0');
  const idx = (k) => Number(k.slice(0, 4)) * 12 + Number(k.slice(5, 7)) - 1;
  const deIdx = (n) => k2(Math.floor(n / 12), (n % 12) + 1);
  const hojeK = () => { const d = new Date(); return k2(d.getFullYear(), d.getMonth() + 1); };
  const fimMes = (k) => { const d = new Date(Number(k.slice(0, 4)), Number(k.slice(5, 7)), 0); return k + '-' + String(d.getDate()).padStart(2, '0'); };
  const sinal = (b) => (b && Number.isFinite(Number(b.value)) ? (String(b.type || '').toUpperCase().indexOf('C') === 0 ? -1 : 1) * Number(b.value) : 0);
  const SPES = [['6', 'Araçari SPE'], ['13', 'Vercellino'], ['12', 'Ellenco & Moura Leite']];

  const App = {
    tipo: 'tri', ano: 0, n: 0, aba: 'painel', com: null, cont: {}, lendo: '', erro: '',
    root() { return document.getElementById('orion-book-root'); },
    esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); },
    init() {
      if (!this.ano) { const h = hojeK(), ult = deIdx(idx(h) - 1); this.ano = Number(ult.slice(0, 4)); this.tipo = 'mes'; this.n = Number(ult.slice(5, 7)); }
      this.render();
      this.carregar();
    },

    /* ---------- períodos ---------- */
    tam(t) { return t === 'mes' ? 1 : t === 'tri' ? 3 : t === 'sem' ? 6 : 12; },
    /** { meses: ['AAAA-MM'…], rot } do período (tipo, ano, n). */
    per(t, ano, n) {
      const z = this.tam(t), i0 = ano * 12 + (t === 'ano' ? 0 : (n - 1) * z);
      const meses = []; for (let i = 0; i < z; i++) meses.push(deIdx(i0 + i));
      const yy = String(ano).slice(2);
      const rot = t === 'mes' ? MES[n - 1] + '/' + yy : t === 'tri' ? n + 'T' + yy : t === 'sem' ? n + 'S' + yy : String(ano);
      return { meses, rot, ini: meses[0], fim: meses[meses.length - 1] };
    },
    /** As colunas de comparação do período escolhido (sem repetir colunas iguais). */
    colunas() {
      const t = this.tipo, a = this.ano, n = this.n, z = this.tam(t);
      const P = this.per(t, a, n);
      const iAnt = a * 12 + (t === 'ano' ? 0 : (n - 1) * z) - z;
      const pa = t === 'ano' ? null : (() => { const an = Math.floor(iAnt / 12), nn = Math.floor((iAnt % 12) / z) + 1; return this.per(t, an, nn); })();
      const PY = this.per(t, a - 1, n);
      const ytd = (ano) => { const meses = []; for (let m = 1; m <= Number(P.fim.slice(5, 7)); m++) meses.push(k2(ano, m)); return { meses, rot: 'jan–' + MES[meses.length - 1] + '/' + String(ano).slice(2), ini: meses[0], fim: meses[meses.length - 1] }; };
      const cols = [{ id: 'p', tit: P.rot, sub: 'período', ...P }];
      if (pa) cols.push({ id: 'pa', tit: pa.rot, sub: 'período anterior', ...pa });
      cols.push({ id: 'py', tit: PY.rot, sub: 'mesmo período do ano anterior', ...PY });
      if (t !== 'ano') { const Y = ytd(a), YY = ytd(a - 1); cols.push({ id: 'ytd', tit: Y.rot, sub: 'acumulado do ano', ...Y }, { id: 'ytdy', tit: YY.rot, sub: 'acumulado do ano anterior', ...YY }); }
      return cols;
    },
    setPer(campo, v) {
      if (campo === 'tipo') { this.tipo = v; const lim = { mes: 12, tri: 4, sem: 2, ano: 1 }[v]; this.n = Math.min(this.n || 1, lim); if (v === 'ano') this.n = 1; }
      else this[campo] = Number(v);
      this.render(); this.carregar();
    },
    setAba(a) { this.aba = a; this.render(); this.carregar(); },

    /* ---------- dados operacionais (Dashboard Comercial) ---------- */
    async garantirComercial() {
      const CA = window.ComercialApp;
      if (!CA) throw new Error('O Dashboard Comercial não carregou nesta página.');
      const anos = [...new Set(this.colunas().flatMap((c) => [Number(c.ini.slice(0, 4)), Number(c.fim.slice(0, 4))]))];
      const maxA = Math.max(...anos), minA = Math.min(...anos);
      const tem = (y) => { const h = hojeK(), last = y === Number(h.slice(0, 4)) ? Number(h.slice(5, 7)) : 12; const have = new Set((CA.state.rawMonths || []).map((r) => r.year + '-' + r.month)); for (let m = 1; m <= last; m++) if (!have.has(y + '-' + m)) return false; return true; };
      const faltam = []; for (let y = minA; y <= maxA; y++) if (y <= Number(hojeK().slice(0, 4)) && !tem(y)) faltam.push(y);
      if (faltam.length) {
        const yEl = document.getElementById('comercial-year');
        CA.fillFilters();
        const antY = yEl ? yEl.value : '', antM = (CA.state.months || []).slice();
        // o Dashboard lê o ano escolhido e o anterior; pede de dois em dois anos
        const pedir = [...new Set(faltam.map((y) => (faltam.indexOf(y + 1) >= 0 ? y + 1 : y)))].sort();
        for (const y of pedir) {
          while (CA.state.loading) await new Promise((r) => setTimeout(r, 500));
          if (yEl) yEl.value = String(y);
          CA.state.months = CA.availableMonths(y);
          this.lendo = `Lendo vendas e distratos de ${y - 1} e ${y}…`; this.pintar();
          await CA.fetchData();
        }
        if (yEl && antY) yEl.value = antY;
        CA.state.months = antM.length ? antM : CA.state.months;
        if (typeof CA.updateDashboardUI === 'function') { try { CA.updateDashboardUI(); } catch (e) { /* tela do Dashboard fechada */ } }
      }
      if (!CA.state.origemLotes && CA.carregarOrigemLotes) { try { await CA.carregarOrigemLotes(); } catch (e) { /* sem origem */ } }
      if (!CA.state.mega && CA.carregarMega) { try { await CA.carregarMega(); } catch (e) { /* sem MEGA */ } }
      // todas as empresas, cidades e origens (o Book não usa os filtros do Dashboard)
      const st = CA.state, f = [st.fCidade, st.fEmpresa, st.fOrigem];
      st.fCidade = ''; st.fEmpresa = ''; st.fOrigem = ''; CA._mesesTr = null;
      let M;
      try { M = CA.mesesTratados().map((r) => ({ k: k2(r.year, r.month), vendas: r.vendas.slice(), distratos: r.distratos.slice() })); }
      finally { [st.fCidade, st.fEmpresa, st.fOrigem] = f; CA._mesesTr = null; }
      this.com = { M, em: new Date() };
    },
    /** Soma operacional de uma lista de meses. */
    opDe(meses) {
      const CA = window.ComercialApp, set = new Set(meses), vgv = (c) => (CA.vgvDe ? CA.vgvDe(c) : Number(c.totalSellingValue || c.value) || 0);
      const o = { vb: 0, d: 0, vgvB: 0, vgvD: 0, vInt: 0, vgvInt: 0, vExt: 0, vgvExt: 0, prod: {} };
      (this.com ? this.com.M : []).forEach((r) => {
        if (!set.has(r.k)) return;
        r.vendas.forEach((c) => {
          const q = CA.contractQty(c), v = vgv(c), nm = CA.resolveEnterprise(c).name, org = CA.origemDe ? CA.origemDe(c) : '';
          o.vb += q; o.vgvB += v;
          if (org === 'Externa') { o.vExt += q; o.vgvExt += v; } else { o.vInt += q; o.vgvInt += v; }
          const p = o.prod[nm] || (o.prod[nm] = { vb: 0, d: 0, vgvB: 0, vgvD: 0 }); p.vb += q; p.vgvB += v;
        });
        r.distratos.forEach((c) => {
          const q = CA.contractQty(c), v = vgv(c), nm = CA.resolveEnterprise(c).name;
          o.d += q; o.vgvD += v;
          const p = o.prod[nm] || (o.prod[nm] = { vb: 0, d: 0, vgvB: 0, vgvD: 0 }); p.d += q; p.vgvD += v;
        });
      });
      return o;
    },

    /* ---------- resultado contábil (balancete do Sienge) ---------- */
    async balancete(emp, ini, fim, oficial) {
      const ch = [emp, ini, fim, oficial ? 'o' : 'c'].join('|');
      if (!this.cont[ch]) {
        const api = window.SiengeApiService;
        this.cont[ch] = (oficial ? api.getTrialBalance(emp, ini + '-01', fimMes(fim)) : api.getTrialBalanceContabil(emp, ini + '-01', fimMes(fim))).then((L) => {
          if (oficial) { const C = window.ContabilApp; return { dre: C.montarDre(C.classificar(C.montarArvore(C.juntar([L || []])))), n: (L || []).length }; }
          const cur = {}; (L || []).forEach((x) => { const c = String(x.account || ''); if (c) cur[c] = sinal(x.balances && x.balances.current); });
          const at = cur['1'] || 0, pas = -((cur['2.1'] || 0) + (cur['2.2'] || 0) + (cur['2.3'] || 0));
          return { bp: { caixa: cur['1.1.01'] || 0, estoque: cur['1.1.02'] || 0, clientesCp: cur['1.1.03'] || 0, lp: cur['1.2.01'] || 0, invest: cur['1.2.02'] || 0, ativo: at, pc: -(cur['2.1'] || 0), pnc: -((cur['2.2'] || 0) + (cur['2.3'] || 0)), passivo: pas, pl: at - pas }, n: (L || []).length };
        }).catch((e) => { delete this.cont[ch]; throw e; });
      }
      return this.cont[ch];
    },
    async garantirContabil() {
      const cols = this.colunas(), tarefas = [];
      cols.forEach((c) => tarefas.push(['1', c.ini, c.fim, true]));
      const P = cols[0], PY = cols.find((c) => c.id === 'py');
      tarefas.push(['1', P.ini, P.fim, false], ['1', PY.ini, PY.fim, false]);
      const Y = cols.find((c) => c.id === 'ytd') || P;
      SPES.forEach(([e]) => { tarefas.push([e, P.ini, P.fim, true], [e, Y.ini, Y.fim, true], [e, P.ini, P.fim, false]); });
      let feitas = 0;
      const fila = tarefas.slice();
      const w = async () => { while (fila.length) { const t = fila.shift(); try { await this.balancete(...t); } catch (e) { /* mostra "—" */ } feitas += 1; this.lendo = `Lendo o balancete no Sienge: ${feitas} de ${tarefas.length}…`; this.pintar(); } };
      await Promise.all([w(), w(), w()]);
    },
    pega(emp, c, oficial) { const ch = [emp, c.ini, c.fim, oficial ? 'o' : 'c'].join('|'); return this._res && this._res[ch]; },

    /* ---------- carga ---------- */
    async carregar() {
      const gen = (this._gen = (this._gen || 0) + 1);
      this.erro = '';
      try {
        if (this.aba === 'painel' || this.aba === 'oper') await this.garantirComercial();
        if (this.aba === 'painel' || this.aba === 'cont') await this.garantirContabil();
        // resolve as promessas do contábil para leitura síncrona na tela
        const res = {};
        await Promise.all(Object.entries(this.cont).map(([ch, p]) => p.then((v) => { res[ch] = v; }, () => {})));
        this._res = res;
      } catch (e) { this.erro = e.message || String(e); }
      if (gen !== this._gen) return;
      this.lendo = ''; this.render();
    },
    pintar() { const el = document.getElementById('bk-lendo'); if (el) el.textContent = this.lendo; },

    /* ---------- formatos ---------- */
    fi(v) { return v == null ? '—' : Math.round(v).toLocaleString('pt-BR'); },
    fmi(v) { return v == null ? '—' : (v / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }); },
    fmil(v) { return v == null ? '—' : Math.round(v / 1000).toLocaleString('pt-BR'); },
    fp(v) { return v == null || !Number.isFinite(v) ? '—' : (v * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%'; },
    /** Variação de a sobre b: em % sobre |b| (com sinal) ou, para taxas e margens, em pontos percentuais. */
    var(a, b, pp) {
      if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) return '';
      if (pp) { const d = (a - b) * 100; return (d > 0 ? '+' : '') + d.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' p.p.'; }
      if (!b) return '';
      const d = (a - b) / Math.abs(b) * 100; return (d > 0 ? '+' : '') + d.toLocaleString('pt-BR', { maximumFractionDigits: 0 }) + '%';
    },

    /* ---------- tela ---------- */
    render() {
      const el = this.root(); if (!el) return;
      const anoH = Number(hojeK().slice(0, 4)), anos = []; for (let a = anoH; a >= 2018; a--) anos.push(a);
      const ns = { mes: MES.map((m, i) => [i + 1, m]), tri: [[1, '1º trimestre'], [2, '2º trimestre'], [3, '3º trimestre'], [4, '4º trimestre']], sem: [[1, '1º semestre'], [2, '2º semestre']], ano: [[1, 'Ano inteiro']] }[this.tipo];
      const cols = this.colunas(), P = cols[0];
      const aberto = P.fim >= hojeK(), contPode = idx(P.fim) > idx(hojeK()) - 2;
      const abas = [['painel', 'Painel de indicadores'], ['oper', '01 Dados operacionais'], ['caixa', '02 Resultado caixa'], ['cont', '03 Resultado contábil'], ['anexos', '04 Anexos']];
      let corpo = '';
      if (this.erro) corpo = `<div class="mf-card mf-erro">${this.esc(this.erro)}</div>`;
      else if (this.aba === 'oper') corpo = this.htmlOper(cols);
      else if (this.aba === 'cont') corpo = this.htmlCont(cols, contPode);
      else if (this.aba === 'caixa') corpo = this.htmlCaixa(cols);
      else if (this.aba === 'anexos') corpo = this.htmlAnexos();
      else corpo = this.htmlPainel(cols, contPode);
      el.innerHTML = `<div class="mf">
        <div class="mf-head"><div><h2>Book de resultados</h2><p>Livro gerencial para os sócios: dados operacionais, caixa e contábil, por mês, trimestre, semestre ou ano. Os números vêm das telas de origem do Integra, com as mesmas regras; nada é recalculado aqui.</p></div></div>
        <div class="mf-barra" style="align-items:flex-end">
          <label>Visão<select class="idx-select" onchange="OrionBookApp.setPer('tipo',this.value)">${[['mes', 'Mês'], ['tri', 'Trimestre'], ['sem', 'Semestre'], ['ano', 'Ano']].map(([v, t]) => `<option value="${v}" ${v === this.tipo ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
          ${this.tipo !== 'ano' ? `<label>Período<select class="idx-select" onchange="OrionBookApp.setPer('n',this.value)">${ns.map(([v, t]) => `<option value="${v}" ${v === this.n ? 'selected' : ''}>${t}</option>`).join('')}</select></label>` : ''}
          <label>Ano<select class="idx-select" onchange="OrionBookApp.setPer('ano',this.value)">${anos.map((a) => `<option value="${a}" ${a === this.ano ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
          <span class="bk-per"><b>${this.esc(P.rot)}</b> · ${this.esc(MES[Number(P.ini.slice(5, 7)) - 1] + '/' + P.ini.slice(0, 4))} a ${this.esc(MES[Number(P.fim.slice(5, 7)) - 1] + '/' + P.fim.slice(0, 4))}${aberto ? ' · <span class="mf-neg">período ainda em andamento</span>' : ''}</span>
          <span class="mf-gap"></span><span id="bk-lendo" class="bk-lendo">${this.esc(this.lendo)}</span>
        </div>
        <div class="ml-tabs mf-abas">${abas.map(([k, t]) => `<button type="button" class="ml-tab ${this.aba === k ? 'is-active' : ''}" onclick="OrionBookApp.setAba('${k}')">${t}</button>`).join('')}</div>
        ${corpo}</div>`;
    },
    cab(cols) { return `<thead><tr><th class="l">Indicador</th>${cols.map((c) => `<th title="${this.esc(c.sub)}">${this.esc(c.tit)}<br><small>${this.esc(c.sub)}</small></th>`).join('')}<th title="período × mesmo período do ano anterior">Var. ano<br><small>anterior</small></th>${cols.some((c) => c.id === 'pa') ? '<th title="período × período anterior">Var. período<br><small>anterior</small></th>' : ''}</tr></thead>`; },
    linha(t, cols, fn, fmt, forte, inv) {
      const v = cols.map((c) => fn(c));
      const iY = cols.findIndex((c) => c.id === 'py'), iA = cols.findIndex((c) => c.id === 'pa');
      const pp = fmt === this._fp;
      const cv = (a, b) => { const s = this.var(a, b, pp); if (!s) return '<td>—</td>'; const pior = inv ? a > b : a < b; return `<td class="${a === b ? '' : pior ? 'mf-neg' : 'bk-pos'}">${s}</td>`; };
      return `<tr class="${forte ? 'mf-forte' : ''}"><td class="l">${t}</td>${v.map((x) => `<td class="${x < 0 ? 'mf-neg' : ''}">${fmt(x)}</td>`).join('')}${cv(v[0], v[iY])}${iA >= 0 ? cv(v[0], v[iA]) : ''}</tr>`;
    },
    precisa(qual) { return `<div class="mf-card"><p><b>Montando ${qual}…</b> ${this.esc(this.lendo || '')}</p></div>`; },
    fonte(t, tab, nome) { return `<p class="bk-fonte">Fonte: ${t}${tab ? ` · <a href="javascript:void(0)" onclick="switchTab('${tab}','${nome}')">abrir ${nome}</a>` : ''}</p>`; },

    htmlOper(cols) {
      if (!this.com) return this.precisa('os dados operacionais');
      const O = {}; cols.forEach((c) => { O[c.id] = this.opDe(c.meses); });
      const g = (f) => (c) => f(O[c.id]);
      const ind = `<div class="mf-card"><h3>Vendas, distratos e VGV</h3><div class="mf-scroll"><table class="cc-table mf-tab">${this.cab(cols)}<tbody>
        ${this.linha('Vendas brutas (un.)', cols, g((o) => o.vb), (x) => this.fi(x))}
        ${this.linha('Distratos (un.)', cols, g((o) => o.d), (x) => this.fi(x), false, true)}
        ${this.linha('Vendas líquidas (un.)', cols, g((o) => o.vb - o.d), (x) => this.fi(x), true)}
        ${this.linha('Distratos ÷ vendas brutas', cols, g((o) => (o.vb ? o.d / o.vb : null)), this._fp, false, true)}
        ${this.linha('VGV vendido (R$ mi)', cols, g((o) => o.vgvB), (x) => this.fmi(x))}
        ${this.linha('VGV distratado (R$ mi)', cols, g((o) => o.vgvD), (x) => this.fmi(x), false, true)}
        ${this.linha('VGV líquido (R$ mi)', cols, g((o) => o.vgvB - o.vgvD), (x) => this.fmi(x), true)}
        ${this.linha('Ticket médio (R$ mil)', cols, g((o) => (o.vb ? o.vgvB / o.vb : null)), (x) => this.fmil(x))}
        ${this.linha('Ticket médio interno (R$ mil)', cols, g((o) => (o.vInt ? o.vgvInt / o.vInt : null)), (x) => this.fmil(x))}
        ${this.linha('Ticket médio externo (R$ mil)', cols, g((o) => (o.vExt ? o.vgvExt / o.vExt : null)), (x) => this.fmil(x))}
        ${this.linha('Vendas externas (un.)', cols, g((o) => o.vExt), (x) => this.fi(x))}
        </tbody></table></div>${this.fonte('Dashboard Comercial (mesmas regras do Power BI: venda pela data do contrato, distrato pela data do cancelamento, Reserva dos Ypês IV pelo MEGA). VGV = preço total da venda. Interna/Externa pela lista de lotes de parceria.', 'dashboard-comercial', 'Dashboard Comercial')}</div>`;
      // por produto: período e acumulado
      const P = O.p, Y = O.ytd || O.p, PY = O.py;
      const nomes = [...new Set(Object.keys(Y.prod).concat(Object.keys(P.prod)))].sort((a, b) => ((Y.prod[b] || {}).vb || 0) - ((Y.prod[a] || {}).vb || 0));
      const z = { vb: 0, d: 0, vgvB: 0, vgvD: 0 };
      const rows = nomes.map((nm) => { const p = P.prod[nm] || z, y = Y.prod[nm] || z, py = (PY.prod[nm] || z); return `<tr><td class="l">${this.esc(nm)}</td><td>${this.fi(p.vb)}</td><td>${this.fi(p.d)}</td><td>${this.fi(p.vb - p.d)}</td><td>${this.fi(y.vb)}</td><td>${this.fi(y.d)}</td><td>${this.fi(y.vb - y.d)}</td><td>${y.d ? (y.vb / y.d).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '×' : '—'}</td><td>${this.fmi(y.vgvB)}</td><td>${y.vb ? this.fmil(y.vgvB / y.vb) : '—'}</td><td>${this.fi(py.vb)}</td></tr>`; }).join('');
      const yc = cols.find((c) => c.id === 'ytd') || cols[0], pyc = cols.find((c) => c.id === 'py');
      const prod = `<div class="mf-card"><h3>Por produto</h3><div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Produto</th><th>Vendas ${this.esc(cols[0].tit)}</th><th>Distr. ${this.esc(cols[0].tit)}</th><th>Líq. ${this.esc(cols[0].tit)}</th><th>Vendas ${this.esc(yc.tit)}</th><th>Distr. ${this.esc(yc.tit)}</th><th>Líq. ${this.esc(yc.tit)}</th><th>Vendas ÷ distr.</th><th>VGV ${this.esc(yc.tit)} (R$ mi)</th><th>Ticket ${this.esc(yc.tit)} (R$ mil)</th><th>Vendas ${this.esc(pyc.tit)}</th></tr></thead><tbody>${rows || '<tr><td colspan="11">Sem vendas no período.</td></tr>'}</tbody></table></div></div>`;
      // mês a mês do ano do período e do anterior
      const a = this.ano, mm = (ano) => MES.map((_, i) => this.opDe([k2(ano, i + 1)]));
      const A = mm(a), A1 = mm(a - 1), lim = a === Number(hojeK().slice(0, 4)) ? Number(hojeK().slice(5, 7)) : 12;
      const lm = (t, arr, f, ano) => `<tr><td class="l">${t} ${ano}</td>${arr.map((o, i) => `<td>${ano === a && i + 1 > lim ? '' : this.fi(f(o))}</td>`).join('')}<td><b>${this.fi(arr.reduce((s, o, i) => s + (ano === a && i + 1 > lim ? 0 : f(o)), 0))}</b></td></tr>`;
      const mensal = `<div class="mf-card"><h3>Mês a mês (unidades)</h3><div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Linha</th>${MES.map((m) => `<th>${m}</th>`).join('')}<th>Ano</th></tr></thead><tbody>
        ${lm('Vendas brutas', A1, (o) => o.vb, a - 1)}${lm('Vendas brutas', A, (o) => o.vb, a)}${lm('Distratos', A1, (o) => o.d, a - 1)}${lm('Distratos', A, (o) => o.d, a)}${lm('Vendas líquidas', A1, (o) => o.vb - o.d, a - 1)}${lm('Vendas líquidas', A, (o) => o.vb - o.d, a)}
        </tbody></table></div><p class="bk-fonte">Orçado e forecast por mês entram na fase 2 (Órion › Orçado × Realizado › Vendas).</p></div>`;
      return ind + prod + mensal;
    },

    htmlCont(cols, contPode) {
      if (!this._res || !this.pega('1', cols[0], true)) return this.precisa('o resultado contábil');
      const d = (c) => { const r = this.pega('1', c, true); return r && r.dre; };
      const g = (f) => (c) => { const x = d(c); return x ? f(x) : null; };
      const aviso = contPode ? `<p class="mf-neg"><b>Atenção:</b> o período termina em ${MES[Number(cols[0].fim.slice(5, 7)) - 1]}/${cols[0].fim.slice(0, 4)}, que a contabilidade pode ainda não ter fechado (ela fecha cada mês no mês seguinte). Os números podem mudar.</p>` : '';
      const dre = `<div class="mf-card"><h3>DRE · Moura Leite individual (R$ mil)</h3>${aviso}<div class="mf-scroll"><table class="cc-table mf-tab">${this.cab(cols)}<tbody>
        ${this.linha('Receita bruta', cols, g((x) => x.bruta), (v) => this.fmil(v))}
        ${this.linha('(−) Deduções, descontos e distratos', cols, g((x) => x.deducao), (v) => this.fmil(v))}
        ${this.linha('Receita operacional líquida', cols, g((x) => x.liquida), (v) => this.fmil(v), true)}
        ${this.linha('(−) Custo das unidades vendidas', cols, g((x) => x.custo), (v) => this.fmil(v))}
        ${this.linha('Lucro bruto', cols, g((x) => x.bruto), (v) => this.fmil(v), true)}
        ${this.linha('Margem bruta', cols, g((x) => (x.liquida ? x.bruto / x.liquida : null)), this._fp)}
        ${this.linha('(−) Despesas com vendas', cols, g((x) => x.vendas), (v) => this.fmil(v))}
        ${this.linha('(−) Despesas gerais e administrativas', cols, g((x) => x.dga), (v) => this.fmil(v))}
        ${this.linha('Resultado antes da equivalência e do financeiro', cols, g((x) => x.antes), (v) => this.fmil(v), true)}
        ${this.linha('Equivalência patrimonial', cols, g((x) => x.equiv), (v) => this.fmil(v))}
        ${this.linha('Resultado financeiro', cols, g((x) => x.financeiro), (v) => this.fmil(v))}
        ${this.linha('(−) IRPJ e CSLL', cols, g((x) => x.imposto), (v) => this.fmil(v))}
        ${this.linha('Outras receitas e despesas', cols, g((x) => x.demais), (v) => this.fmil(v))}
        ${this.linha('Lucro líquido', cols, g((x) => x.liquido), (v) => this.fmil(v), true)}
        ${this.linha('Margem líquida', cols, g((x) => (x.liquida ? x.liquido / x.liquida : null)), this._fp)}
        </tbody></table></div>${this.fonte('balancete do Sienge da empresa 1, grupos da tela Contábil › DRE. O EBITDA entra na fase 2.', 'contabil', 'Contábil')}</div>`;
      const P = cols[0], PY = cols.find((c) => c.id === 'py');
      const b = (c) => { const r = this.pega('1', c, false); return r && r.bp; };
      const bl = (t, f, forte) => { const x = b(P), y = b(PY); return `<tr class="${forte ? 'mf-forte' : ''}"><td class="l">${t}</td><td>${x ? this.fmil(f(x)) : '—'}</td><td>${y ? this.fmil(f(y)) : '—'}</td></tr>`; };
      const bp = `<div class="mf-card"><h3>Balanço · Moura Leite individual (R$ mil)</h3><div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Conta</th><th>fim de ${MES[Number(P.fim.slice(5, 7)) - 1]}/${P.fim.slice(0, 4)}</th><th>fim de ${MES[Number(PY.fim.slice(5, 7)) - 1]}/${PY.fim.slice(0, 4)}</th></tr></thead><tbody>
        ${bl('Caixa e equivalentes (1.1.01)', (x) => x.caixa)}${bl('Estoque de imóveis (1.1.02)', (x) => x.estoque)}${bl('Clientes a receber CP (1.1.03)', (x) => x.clientesCp)}${bl('Realizável a longo prazo (1.2.01)', (x) => x.lp)}${bl('Investimentos (1.2.02)', (x) => x.invest)}${bl('Total do ativo', (x) => x.ativo, true)}
        ${bl('Passivo circulante', (x) => x.pc)}${bl('Passivo não circulante', (x) => x.pnc)}${bl('Patrimônio líquido (com o resultado do ano)', (x) => x.pl, true)}
        </tbody></table></div>${this.fonte('saldos do balancete do Sienge no fim do período.', 'contabil', 'Contábil')}</div>`;
      const Y = cols.find((c) => c.id === 'ytd') || P;
      const spe = SPES.map(([e, nm]) => {
        const p = this.pega(e, P, true), y = this.pega(e, Y, true), s = this.pega(e, P, false);
        return `<tr><td class="l">${this.esc(nm)} (empresa ${e})</td><td>${p ? this.fmil(p.dre.liquido) : '—'}</td><td>${y ? this.fmil(y.dre.liquido) : '—'}</td><td>${y ? this.fmil(y.dre.liquida) : '—'}</td><td>${s ? this.fmil(s.bp.ativo) : '—'}</td><td>${s ? this.fmil(s.bp.pl) : '—'}</td></tr>`;
      }).join('');
      const spes = `<div class="mf-card"><h3>SPEs (100% de cada empresa, R$ mil)</h3><div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Empresa</th><th>Lucro ${this.esc(P.tit)}</th><th>Lucro ${this.esc(Y.tit)}</th><th>Receita líquida ${this.esc(Y.tit)}</th><th>Ativo fim do período</th><th>PL fim do período</th></tr></thead><tbody>${spe}</tbody></table></div>${this.fonte('balancete do Sienge de cada empresa. A parte da Moura Leite (ex.: 50% da Araçari) segue a Parametrização de parceiro.', 'contabil', 'Contábil')}</div>`;
      return dre + bp + spes;
    },

    htmlCaixa() {
      return `<div class="mf-card"><h3>02 Resultado caixa</h3><p>Entradas e saídas consolidadas (por produto e grupo, mês e acumulado, 2025 × orçado × real) e o fluxo de caixa da Moura Leite (FCF, saldo e forecast) já estão no Integra, em <b>Financeiro › Resultado de caixa</b> e no <b>DFC gerencial</b>. A ligação desses quadros ao Book, por período, entra na fase 2, junto com a linha própria de Captações.</p>
        <p><button type="button" class="btn btn-secondary" style="height:40px" onclick="switchTab('resultado-caixa','Resultado de caixa')">Abrir Resultado de caixa</button> <button type="button" class="btn btn-secondary" style="height:40px" onclick="switchTab('orion-dfc','DFC gerencial (Órion)')">Abrir DFC gerencial</button></p>
        <p class="bk-fonte">O caixa realizado segue o Fechamento de meses do Integra (Configurações › Apoio).</p></div>`;
    },
    htmlAnexos() {
      return `<div class="mf-card"><h3>04 Anexos</h3><p>Entram na fase 2: inadimplência (até e acima de 90 dias, por produto e cidade, série mensal recalculada do Sienge), cobrança jurídica (foto de cada fim de mês) e pipeline de terrenos (viabilidades por status, etapa da negociação e temperatura, com VGV geral e da Moura Leite).</p></div>`;
    },
    htmlPainel(cols, contPode) {
      const P = cols[0], PY = cols.find((c) => c.id === 'py');
      const card = (t, val, nota, neg) => `<div class="mf-kpi"><span>${t}</span><strong class="${neg ? 'mf-neg' : ''}">${val}</strong><small>${nota}</small></div>`;
      let ops = '';
      if (this.com) {
        const o = this.opDe(P.meses), y = this.opDe(PY.meses);
        ops = card('Vendas brutas', this.fi(o.vb) + ' un.', `${this.esc(PY.tit)}: ${this.fi(y.vb)} (${this.var(o.vb, y.vb) || '—'})`)
          + card('Vendas líquidas', this.fi(o.vb - o.d) + ' un.', `${this.esc(PY.tit)}: ${this.fi(y.vb - y.d)} (${this.var(o.vb - o.d, y.vb - y.d) || '—'})`)
          + card('VGV vendido', 'R$ ' + this.fmi(o.vgvB) + ' mi', `${this.esc(PY.tit)}: R$ ${this.fmi(y.vgvB)} mi`)
          + card('Distratos ÷ vendas', this.fp(o.vb ? o.d / o.vb : null), `${this.esc(PY.tit)}: ${this.fp(y.vb ? y.d / y.vb : null)}`, o.vb && y.vb && o.d / o.vb > y.d / y.vb)
          + card('Ticket médio', 'R$ ' + this.fmil(o.vb ? o.vgvB / o.vb : null) + ' mil', `${this.esc(PY.tit)}: R$ ${this.fmil(y.vb ? y.vgvB / y.vb : null)} mil`);
      }
      let cts = '';
      const dp = this._res && this.pega('1', P, true), dy = this._res && this.pega('1', PY, true);
      if (dp) {
        const a = dp.dre, b = dy ? dy.dre : null;
        cts = card('Receita líquida', 'R$ ' + this.fmi(a.liquida) + ' mi', b ? `${this.esc(PY.tit)}: R$ ${this.fmi(b.liquida)} mi (${this.var(a.liquida, b.liquida)})` : '')
          + card('Lucro líquido', 'R$ ' + this.fmi(a.liquido) + ' mi', b ? `${this.esc(PY.tit)}: R$ ${this.fmi(b.liquido)} mi (${this.var(a.liquido, b.liquido)})` : '', a.liquido < 0)
          + card('Margem bruta', this.fp(a.liquida ? a.bruto / a.liquida : null), b ? `${this.esc(PY.tit)}: ${this.fp(b.liquida ? b.bruto / b.liquida : null)}` : '')
          + card('Margem líquida', this.fp(a.liquida ? a.liquido / a.liquida : null), b ? `${this.esc(PY.tit)}: ${this.fp(b.liquida ? b.liquido / b.liquida : null)}` : '');
      }
      const s = this._res && this.pega('1', P, false);
      if (s) cts += card('Caixa no fim do período', 'R$ ' + this.fmi(s.bp.caixa) + ' mi', 'balancete (1.1.01), Moura Leite individual');
      return `<div class="mf-card"><h3>Painel de indicadores · ${this.esc(P.tit)}</h3><p>Comparação com ${this.esc(PY.tit)}. Comercial: Dashboard Comercial. Resultado: balancete do Sienge (Moura Leite individual)${contPode ? ', período ainda não fechado pela contabilidade' : ''}. Orçado, caixa, carteira e expansão entram na fase 2.</p>
        <h4 class="bk-sec">Comercial</h4><div class="mf-kpis">${ops || '<p>Lendo…</p>'}</div>
        <h4 class="bk-sec">Resultado</h4><div class="mf-kpis">${cts || '<p>Lendo…</p>'}</div></div>`;
    }
  };
  App._fp = (v) => App.fp(v);
  window.OrionBookApp = App;
  document.addEventListener('tabChanged', (e) => { if (e.detail === 'orion-book') App.init(); });
})();
