/* Órion › Balanço Patrimonial gerencial (09/12/2026) — o painel do Power BI da Controladoria dentro do Integra.
 * Ativo: áreas para lotear, estoque, carteira a performar, atrasados a receber, disponibilidade, participações e
 * benfeitorias. Passivo: a parte dos parceiros nas mesmas linhas, obras a realizar e contas a pagar. Saldo (PL) = Ativo + Passivo.
 * Individual = 100% da empresa; Consolidado = parte da Moura Leite. Carteira a valor presente ou futuro.
 * Fonte dos meses: a carga do histórico (OrionBPCarga, números do Power BI) até o último mês dela; os meses seguintes
 * vêm do cálculo do próprio Integra (OrionBPCalc, fechamento do mês). */
(function () {
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const rotM = (m) => (m ? MES[Number(m.slice(5, 7)) - 1] + '/' + m.slice(2, 4) : '–');
  const idx = (k) => Number(k.slice(0, 4)) * 12 + Number(k.slice(5, 7)) - 1;
  const deIdx = (i) => Math.floor(i / 12) + '-' + String((i % 12) + 1).padStart(2, '0');
  const somaArr = (a) => a.reduce((x, y) => x + (y || 0), 0);
  // Posição de cada item na linha do resumo (depois de mes, tipo, carteira, empresa).
  const I = { A_Areas: 4, A_Estoque: 5, A_Carteira: 6, A_Atraso: 7, A_Disp: 8, A_Particip: 9, A_Benf: 10, P_Areas: 11, P_Estoque: 12, P_Carteira: 13, P_Atraso: 14, P_Obras: 15, P_Pagar: 16, Dist: 17, Lotes: 18 };
  // Linhas do balanço pela contrapartida (como no Power BI: Obras a realizar contra a Carteira; Contas a pagar contra a Disponibilidade).
  const CONTRA = [
    { k: 'areas', rot: 'Áreas para lotear', a: ['A_Areas'], p: ['P_Areas'] },
    { k: 'estoque', rot: 'Estoque', a: ['A_Estoque'], p: ['P_Estoque'] },
    { k: 'carteira', rot: 'Carteira a performar', a: ['A_Carteira'], p: ['P_Carteira', 'P_Obras'] },
    { k: 'atraso', rot: 'Atrasados a receber', a: ['A_Atraso'], p: ['P_Atraso'] },
    { k: 'disp', rot: 'Disponibilidade financeira', a: ['A_Disp'], p: ['P_Pagar'] },
    { k: 'particip', rot: 'Participações', a: ['A_Particip'], p: [] },
    { k: 'benf', rot: 'Benf. imóveis de terceiros', a: ['A_Benf'], p: [] }
  ];
  const ROT = { A_Areas: 'Áreas para lotear', A_Estoque: 'Estoque', A_Carteira: 'Carteira a performar', A_Atraso: 'Atrasados a receber', A_Disp: 'Disponibilidade financeira', A_Particip: 'Participações', A_Benf: 'Benf. imóveis de terceiros',
    P_Areas: 'Áreas para lotear', P_Estoque: 'Estoque', P_Carteira: 'Carteira a performar', P_Atraso: 'Atrasados a receber', P_Obras: 'Obras a realizar', P_Pagar: 'Contas a pagar' };
  const ATIVO = ['A_Areas', 'A_Estoque', 'A_Carteira', 'A_Atraso', 'A_Disp', 'A_Particip', 'A_Benf'];
  const PASSIVO = ['P_Areas', 'P_Estoque', 'P_Carteira', 'P_Atraso', 'P_Obras', 'P_Pagar'];
  const COMP = [['Mensal', 'Mês anterior', 1], ['Trimestral', '3 meses antes', 3], ['Semestral', '6 meses antes', 6], ['Anual', '12 meses antes', 12], ['Dezembro Ano Anterior', 'Dezembro do ano anterior', 0]];
  const DETALHES = [['areas', 'Áreas para lotear'], ['estoque', 'Estoque'], ['carteira', 'Carteira a performar'], ['atraso', 'Atrasados a receber'], ['disp', 'Disponibilidade financeira'], ['obras', 'Obras a realizar'], ['pagar', 'Contas a pagar']];
  const RACIONAL = {
    ativo: [['Áreas para lotear', 'Áreas próprias com preço de mercado avaliado uma vez por ano com o time comercial; o reajuste final é definido pela diretoria.'],
      ['Estoque', 'Preço médio do m² vendido nos últimos 3 meses aplicado ao estoque, por produto. Sem vendas no período, preço de tabela menos 5% de comissão (média).'],
      ['Carteira a performar', 'Valor presente da carteira a receber.'], ['Atrasados a receber', 'Valor a receber vencido.'],
      ['Disponibilidade financeira', 'Saldo de caixa, investimentos e aplicações.'], ['Participações', 'Saldo investido na empresa Pirapitingui.'],
      ['Benfeitorias em imóveis de terceiros', 'Reforma do escritório de Botucatu.']],
    passivo: [['Áreas para lotear, Estoque, Carteira e Atrasados', 'A parte dos parceiros nos empreendimentos em parceria.'],
      ['Obras a realizar', 'Começa a contar no registro do empreendimento: valor comprometido da obra ainda sem nota, contrato ou pedido.'],
      ['Contas a pagar', 'Notas, contratos e pedidos de obra a pagar; repasse a parceiros ainda não pago; restituição de distrato a pagar (só a parte da Moura Leite); aquisição de áreas.']],
    contra: ['Carteira a performar contra Obras a realizar.', 'Disponibilidade financeira contra Contas a pagar.', 'Áreas para lotear contra Contas a pagar.']
  };

  const App = {
    aba: 'visao', mes: '', emp: 'TODAS', tipo: 0, cart: 0, comp: 'Mensal', anoEvo: 0, det: 'carteira', anoDist: 0,
    D: null, ix: null, carregando: false, erro: '', charts: [],

    root() { return document.getElementById('orion-bp-root'); },
    esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); },
    fmt(v) { if (v == null || !Number.isFinite(v)) return '–'; const r = Math.round(v); return (r < 0 ? '-' : '') + 'R$ ' + Math.abs(r).toLocaleString('pt-BR'); },
    fmtMi(v) { if (v == null || !Number.isFinite(v)) return '–'; return 'R$ ' + (v / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' mi'; },
    pct(v) { return v == null || !Number.isFinite(v) ? '–' : (v * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%'; },

    async init() {
      this.render();
      if (this.D || this.carregando) return;
      this.carregando = true; this.erro = ''; this.render();
      try {
        await window.OrionBPCarga.lerCfg();
        const D = await window.OrionBPCarga.carregar();
        if (D && window.OrionBPCalc) await window.OrionBPCalc.mesclar(D);
        this.D = D; this.indexar();
      } catch (e) { this.erro = e.message || String(e); }
      this.carregando = false; this.render();
    },
    aoTrocarCarga() { this.D = window.OrionBPCarga.dados; this.indexar(); },

    indexar() {
      const D = this.D; this.ix = null;
      if (!D) return;
      const res = {}, meses = new Set();
      D.res.forEach((r) => { const k = r[0] + '|' + r[1] + '|' + r[2]; (res[k] || (res[k] = [])).push(r); meses.add(r[0]); });
      const emp = {}; D.empresas.forEach((e) => { emp[e[0]] = { nome: e[1], perc: e[2] }; });
      this.ix = { res, meses: [...meses].sort(), emp };
      if (!this.mes || !meses.has(this.mes)) this.mes = this.ix.meses[this.ix.meses.length - 1];
      if (!this.anoEvo) this.anoEvo = Number(this.mes.slice(0, 4));
      if (!this.anoDist) this.anoDist = Number(this.mes.slice(0, 4));
    },

    /** Valores do mês (soma das empresas filtradas) com o tipo e a carteira escolhidos. null se o mês não existe. */
    val(mes, tipo, cart) {
      if (!this.ix || !this.ix.meses.includes(mes)) return null;
      const linhas = this.ix.res[mes + '|' + (tipo == null ? this.tipo : tipo) + '|' + (cart == null ? this.cart : cart)] || [];
      const o = {}; Object.keys(I).forEach((k) => { o[k] = 0; });
      linhas.forEach((r) => { if (this.emp !== 'TODAS' && r[3] !== this.emp) return; Object.keys(I).forEach((k) => { o[k] += r[I[k]] || 0; }); });
      o.Ativo = somaArr(ATIVO.map((k) => o[k])); o.Passivo = somaArr(PASSIVO.map((k) => o[k])); o.Saldo = o.Ativo + o.Passivo;
      // Distribuições: só a Moura Leite (empresa 1), como no Power BI.
      if (this.emp !== 'TODAS' && this.emp !== '1') o.Dist = 0;
      return o;
    },
    distEntre(mDe, mAte) { let s = 0; for (let i = idx(mDe); i <= idx(mAte); i++) { const v = this.val(deIdx(i)); if (v) s += v.Dist; } return s; },
    distAno(mes) { return this.distEntre(mes.slice(0, 4) + '-01', mes); },

    setAba(a) { this.aba = a; this.render(); },
    set(campo, v) { this[campo] = v; this.render(); },

    /* ---------- render ---------- */
    render() {
      const r = this.root(); if (!r) return;
      this.charts.forEach((c) => { try { c.destroy(); } catch (e) { /* */ } }); this.charts = [];
      const abas = [['visao', 'Visão mensal'], ['comparacao', 'Comparação entre períodos'], ['anual', 'Variação anual'], ['evolucao', 'Evolução'], ['detalhe', 'Detalhe por linha'], ['estoque', 'Posição do estoque'], ['distribuicoes', 'Distribuições'], ['notas', 'Notas explicativas'], ['racional', 'Racional'], ['carga', 'Fechamentos e carga']];
      let corpo = '';
      if (this.carregando) corpo = '<div class="bp-card">Carregando o histórico do Balanço Patrimonial…</div>';
      else if (this.erro) corpo = `<div class="bp-card bp-msg">Não foi possível carregar: ${this.esc(this.erro)}</div>`;
      else if (!this.D && this.aba !== 'racional' && this.aba !== 'carga') corpo = '<div class="bp-card">Ainda não há carga do histórico. Um administrador sobe o arquivo em <a href="javascript:void(0)" onclick="OrionBPApp.setAba(\'carga\')">Fechamentos e carga</a>.</div>';
      else corpo = this['aba_' + this.aba]();
      const versao = window.OrionBPCarga.cfg && window.OrionBPCarga.cfg.versoes.find((v) => v.id === window.OrionBPCarga.cfg.ativa);
      r.innerHTML = `<div class="bp-tela">
        <div class="bp-topo"><div><h2>Balanço Patrimonial gerencial</h2>
          <p class="bp-fonte">${versao ? `Histórico do Power BI até ${rotM(versao.ate)} (carga de ${new Date(versao.em).toLocaleDateString('pt-BR')}). ${this.D && this.D.fechados && Object.keys(this.D.fechados).length ? `Fechados pelo Integra até ${rotM(Object.keys(this.D.fechados).sort().pop())}.` : 'Os meses seguintes vêm do fechamento do Integra, linha por linha.'}` : 'Sem carga do histórico.'}</p></div></div>
        <div class="ml-tabs bp-abas">${abas.map(([k, t]) => `<button type="button" class="ml-tab ${this.aba === k ? 'is-active' : ''}" onclick="OrionBPApp.setAba('${k}')">${t}</button>`).join('')}</div>
        ${this.D && ['visao', 'comparacao', 'anual', 'evolucao', 'detalhe', 'estoque'].includes(this.aba) ? this.filtrosHtml() : ''}
        <div class="bp-corpo">${corpo}</div></div>`;
      if (window.lucide) lucide.createIcons();
      if (this.D && window.MlSelectUnico && document.getElementById('bp-emp')) MlSelectUnico.bind('bp-emp', { onSelect: (id) => { this.emp = id; this.render(); } });
      if (this.posRender) { const f = this.posRender; this.posRender = null; try { f(); } catch (e) { console.warn('[BP] gráfico', e); } }
    },

    filtrosHtml() {
      const anos = [...new Set(this.ix.meses.map((m) => m.slice(0, 4)))];
      const ano = this.mes.slice(0, 4), mesesAno = this.ix.meses.filter((m) => m.startsWith(ano));
      const empHtml = window.MlSelectUnico ? MlSelectUnico.html({ id: 'bp-emp', label: 'Empresa', items: this.D.empresas.slice().sort((a, b) => Number(a[0]) - Number(b[0])).map((e) => ({ id: e[0], label: e[1] })), selectedId: this.emp, todos: { id: 'TODAS', label: 'Todas as empresas' }, largura: '300px' }) : '';
      const seg = (campo, ops) => `<div class="bp-seg">${ops.map(([v, t]) => `<button type="button" class="${this[campo] === v ? 'is-on' : ''}" onclick="OrionBPApp.set('${campo}', ${JSON.stringify(v).replace(/"/g, '&quot;')})">${t}</button>`).join('')}</div>`;
      const mostraMes = this.aba !== 'anual' && this.aba !== 'evolucao';
      return `<div class="bp-filtros">
        ${mostraMes ? `<label>Ano<select onchange="OrionBPApp.irAno(this.value)">${anos.map((a) => `<option ${a === ano ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
        <label>Mês<select onchange="OrionBPApp.set('mes', this.value)">${mesesAno.map((m) => `<option value="${m}" ${m === this.mes ? 'selected' : ''}>${MES[Number(m.slice(5, 7)) - 1]}</option>`).join('')}</select></label>` : ''}
        ${this.aba === 'evolucao' ? `<label>Ano<select onchange="OrionBPApp.set('anoEvo', Number(this.value))">${anos.map((a) => `<option ${Number(a) === this.anoEvo ? 'selected' : ''}>${a}</option>`).join('')}</select></label>` : ''}
        <div class="bp-emp">${empHtml}</div>
        <label>Análise${seg('tipo', [[0, 'Individual'], [1, 'Consolidado']])}</label>
        <label>Carteira${seg('cart', [[0, 'Valor presente'], [1, 'Valor futuro']])}</label>
      </div>`;
    },
    irAno(a) { const ms = this.ix.meses.filter((m) => m.startsWith(a)); const mm = a + this.mes.slice(4); this.mes = ms.includes(mm) ? mm : ms[ms.length - 1]; this.render(); },

    cards(lista) { return `<div class="bp-cards">${lista.map(([t, v, sub, cls]) => `<div class="bp-kpi ${cls || ''}"><span>${t}</span><b>${v}</b>${sub ? `<small>${sub}</small>` : ''}</div>`).join('')}</div>`; },

    linhasContra(v) {
      return CONTRA.map((c) => { const a = somaArr(c.a.map((k) => v[k])), p = somaArr(c.p.map((k) => v[k])); return { rot: c.rot, a, p, s: a + p }; });
    },

    /* ---------- abas ---------- */
    aba_visao() {
      const v = this.val(this.mes); if (!v) return '<div class="bp-card">Sem dados para o mês.</div>';
      const L = this.linhasContra(v);
      const tab = `<div class="cc-scroll"><table class="cc-table bp-tab"><colgroup><col><col style="width:150px"><col style="width:150px"><col style="width:150px"><col style="width:90px"></colgroup>
        <thead><tr><th>Linha (contrapartida)</th><th class="is-right">Ativo</th><th class="is-right">Passivo</th><th class="is-right">Saldo</th><th class="is-right">% do saldo</th></tr></thead>
        <tbody>${L.map((l) => `<tr><td>${l.rot}</td><td class="is-right">${this.fmt(l.a)}</td><td class="is-right">${this.fmt(l.p)}</td><td class="is-right">${this.fmt(l.s)}</td><td class="is-right">${v.Saldo ? this.pct(l.s / v.Saldo) : '–'}</td></tr>`).join('')}
        <tr class="bp-total"><td>Total</td><td class="is-right">${this.fmt(v.Ativo)}</td><td class="is-right">${this.fmt(v.Passivo)}</td><td class="is-right">${this.fmt(v.Saldo)}</td><td class="is-right">100,0%</td></tr></tbody></table></div>
        <p class="bp-nota">Obras a realizar entram contra a Carteira a performar; Contas a pagar contra a Disponibilidade financeira.</p>`;
      const ano = this.mes.slice(0, 4), meses = this.ix.meses.filter((m) => m.startsWith(ano));
      this.posRender = () => {
        this.grafico('bp-g-hist', 'bar', meses.map(rotM), [{ label: 'PL + distribuições do mês', data: meses.map((m) => { const x = this.val(m); return x ? (x.Saldo + x.Dist) / 1e6 : null; }), backgroundColor: '#105436' }], 'R$ mi');
        this.grafico('bp-g-comp', 'doughnut', L.map((l) => l.rot), [{ data: L.map((l) => Math.max(0, l.s) / 1e6), backgroundColor: ['#105436', '#1b8253', '#4caf7d', '#94d3b0', '#1e3a5f', '#64748b', '#cbd5e1'] }], 'R$ mi');
      };
      return `${this.cards([['Ativo', this.fmtMi(v.Ativo)], ['Passivo', this.fmtMi(v.Passivo)], ['Saldo (PL)', this.fmtMi(v.Saldo), '', 'is-destaque'], ['Distribuições do mês', this.fmtMi(v.Dist)], ['PL + distribuições do mês', this.fmtMi(v.Saldo + v.Dist)]])}
        <div class="bp-grid2"><div class="bp-card"><h4>Ativo × Passivo · ${rotM(this.mes)}</h4>${tab}</div>
          <div class="bp-card"><h4>Composição do saldo</h4><div class="bp-graf"><canvas id="bp-g-comp"></canvas></div></div></div>
        <div class="bp-card"><h4>Resultado histórico ${ano} (PL + distribuições, R$ mi)</h4><div class="bp-graf"><canvas id="bp-g-hist"></canvas></div></div>`;
    },

    aba_comparacao() {
      const c = COMP.find((x) => x[0] === this.comp) || COMP[0];
      const mComp = c[2] ? deIdx(idx(this.mes) - c[2]) : (Number(this.mes.slice(0, 4)) - 1) + '-12';
      const v = this.val(this.mes), w = this.val(mComp);
      const segComp = `<div class="bp-seg">${COMP.map(([k, t]) => `<button type="button" class="${this.comp === k ? 'is-on' : ''}" onclick="OrionBPApp.set('comp','${k}')">${t}</button>`).join('')}</div>`;
      if (!v) return '<div class="bp-card">Sem dados para o mês.</div>';
      // Distribuições do período, como no Power BI: mês; 3, 6 ou 12 meses até o mês; ou acumulado do ano (dezembro anterior).
      const dist = c[2] ? this.distEntre(deIdx(idx(this.mes) - c[2] + 1), this.mes) : this.distAno(this.mes);
      const plMais = v.Saldo + dist, val = w ? plMais - w.Saldo : null, cres = w && w.Saldo ? plMais / w.Saldo - 1 : null;
      const lin = (k) => { const a = v[k], b = w ? w[k] : null; return `<tr><td>${ROT[k]}</td><td class="is-right">${this.fmt(b)}</td><td class="is-right">${this.fmt(a)}</td><td class="is-right">${b == null ? '–' : this.fmt(a - b)}</td><td class="is-right">${b ? this.pct(a / b - 1) : '–'}</td></tr>`; };
      const tot = (t, k) => `<tr class="bp-sub"><td>${t}</td><td class="is-right">${this.fmt(w ? w[k] : null)}</td><td class="is-right">${this.fmt(v[k])}</td><td class="is-right">${w ? this.fmt(v[k] - w[k]) : '–'}</td><td class="is-right">${w && w[k] ? this.pct(v[k] / w[k] - 1) : '–'}</td></tr>`;
      return `<div class="bp-card"><label class="bp-inline">Comparar com ${segComp}</label></div>
        ${this.cards([['Saldo em ' + rotM(mComp), w ? this.fmtMi(w.Saldo) : '–'], ['Saldo em ' + rotM(this.mes), this.fmtMi(v.Saldo)], ['Distribuições no período', this.fmtMi(dist)], ['Valorização (PL + distribuições − saldo anterior)', val == null ? '–' : this.fmtMi(val), '', 'is-destaque'], ['Variação', this.pct(cres)]])}
        <div class="bp-card"><h4>${rotM(mComp)} × ${rotM(this.mes)}</h4><div class="cc-scroll"><table class="cc-table bp-tab"><colgroup><col><col style="width:150px"><col style="width:150px"><col style="width:150px"><col style="width:90px"></colgroup>
        <thead><tr><th>Linha</th><th class="is-right">${rotM(mComp)}</th><th class="is-right">${rotM(this.mes)}</th><th class="is-right">Variação</th><th class="is-right">%</th></tr></thead>
        <tbody>${ATIVO.map(lin).join('')}${tot('Total do ativo', 'Ativo')}${PASSIVO.map(lin).join('')}${tot('Total do passivo', 'Passivo')}</tbody>
        <tbody><tr class="bp-total"><td>Saldo (PL)</td><td class="is-right">${this.fmt(w ? w.Saldo : null)}</td><td class="is-right">${this.fmt(v.Saldo)}</td><td class="is-right">${w ? this.fmt(v.Saldo - w.Saldo) : '–'}</td><td class="is-right">${w && w.Saldo ? this.pct(v.Saldo / w.Saldo - 1) : '–'}</td></tr></tbody></table></div></div>`;
    },

    aba_anual() {
      const anos = [...new Set(this.ix.meses.map((m) => Number(m.slice(0, 4))))];
      const ult = this.ix.meses[this.ix.meses.length - 1];
      const L = anos.map((a) => {
        const fim = this.ix.meses.includes(a + '-12') ? a + '-12' : (String(a) === ult.slice(0, 4) ? ult : null);
        const v = fim ? this.val(fim) : null, ant = this.val((a - 1) + '-12');
        const dist = fim ? this.distAno(fim) : 0, res = v ? v.Saldo + dist : null;
        return { a, fim, pl: v ? v.Saldo : null, dist, res, plAnt: ant ? ant.Saldo : null, cres: res != null && ant && ant.Saldo ? res / ant.Saldo - 1 : null, parcial: fim && !fim.endsWith('-12') };
      });
      this.posRender = () => {
        this.grafico('bp-g-anual', 'bar', L.map((x) => x.a + (x.parcial ? '*' : '')), [{ label: 'PL de dezembro', data: L.map((x) => (x.pl == null ? null : x.pl / 1e6)), backgroundColor: '#105436', stack: 's' }, { label: 'Distribuições do ano', data: L.map((x) => x.dist / 1e6), backgroundColor: '#94d3b0', stack: 's' }], 'R$ mi', true);
        this.grafico('bp-g-cres', 'line', L.map((x) => x.a + (x.parcial ? '*' : '')), [{ label: 'Valorização anual', data: L.map((x) => (x.cres == null ? null : x.cres * 100)), borderColor: '#1b8253', backgroundColor: '#1b8253' }], '%');
      };
      return `<div class="bp-grid2"><div class="bp-card"><h4>Resultado anual (R$ mi)</h4><div class="bp-graf"><canvas id="bp-g-anual"></canvas></div></div>
        <div class="bp-card"><h4>Valorização anual (resultado ÷ PL de dezembro do ano anterior − 1)</h4><div class="bp-graf"><canvas id="bp-g-cres"></canvas></div></div></div>
        <div class="bp-card"><div class="cc-scroll"><table class="cc-table bp-tab"><colgroup><col style="width:90px"><col><col><col><col><col style="width:100px"></colgroup>
        <thead><tr><th class="is-center">Ano</th><th class="is-right">PL de dezembro</th><th class="is-right">Distribuições do ano</th><th class="is-right">Resultado (PL + distribuições)</th><th class="is-right">PL dez. ano anterior</th><th class="is-right">Valorização</th></tr></thead>
        <tbody>${L.map((x) => `<tr><td class="is-center">${x.a}${x.parcial ? ` <small>(até ${rotM(x.fim)})</small>` : ''}</td><td class="is-right">${this.fmt(x.pl)}</td><td class="is-right">${this.fmt(x.dist)}</td><td class="is-right">${this.fmt(x.res)}</td><td class="is-right">${this.fmt(x.plAnt)}</td><td class="is-right">${this.pct(x.cres)}</td></tr>`).join('')}</tbody></table></div>
        <p class="bp-nota">* Ano ainda aberto: usa o último mês disponível no lugar de dezembro.</p></div>`;
    },

    aba_evolucao() {
      const ms = this.ix.meses.filter((m) => m.startsWith(String(this.anoEvo))), V = ms.map((m) => this.val(m));
      const lin = (t, f, cls) => `<tr class="${cls || ''}"><td>${t}</td>${V.map((v) => `<td class="is-right">${this.fmtMil(f(v))}</td>`).join('')}</tr>`;
      return `<div class="bp-card"><h4>Evolução ${this.anoEvo} (R$ mil)</h4><div class="cc-scroll"><table class="cc-table bp-tab bp-evo"><colgroup><col style="width:220px">${ms.map(() => '<col style="width:95px">').join('')}</colgroup>
        <thead><tr><th>Linha</th>${ms.map((m) => `<th class="is-right">${rotM(m)}</th>`).join('')}</tr></thead>
        <tbody>${ATIVO.map((k) => lin(ROT[k], (v) => v[k])).join('')}${lin('Total do ativo', (v) => v.Ativo, 'bp-sub')}
        ${PASSIVO.map((k) => lin(ROT[k], (v) => v[k])).join('')}${lin('Total do passivo', (v) => v.Passivo, 'bp-sub')}
        ${CONTRA.map((c) => lin('Saldo · ' + c.rot, (v) => somaArr(c.a.concat(c.p).map((k) => v[k])))).join('')}
        ${lin('Saldo (PL)', (v) => v.Saldo, 'bp-total')}</tbody></table></div></div>`;
    },
    fmtMil(v) { return v == null || !Number.isFinite(v) ? '–' : Math.round(v / 1000).toLocaleString('pt-BR'); },

    /** Detalhe de uma linha no mês: por empreendimento, obra ou conta; a diferença para o total vira a linha "Ajuste do Power BI". */
    aba_detalhe() {
      const v = this.val(this.mes); if (!v) return '<div class="bp-card">Sem dados para o mês.</div>';
      const t = this.tipo, D = this.D, empOk = (e) => this.emp === 'TODAS' || e === this.emp;
      const nomeEmp = (e) => (this.ix.emp[e] ? this.ix.emp[e].nome : e);
      const sel = `<label class="bp-inline">Linha<select onchange="OrionBPApp.set('det', this.value)">${DETALHES.map(([k, r]) => `<option value="${k}" ${k === this.det ? 'selected' : ''}>${r}</option>`).join('')}</select></label>`;
      let cab = [], linhas = [], totA = 0, totP = 0;
      if (this.det === 'obras') {
        cab = ['Obra', 'Empresa', 'Obras a realizar'];
        D.ob.filter((r) => r[0] === this.mes && r[1] === t && empOk(r[2])).sort((a, b) => a[5] - b[5]).forEach((r) => { linhas.push([r[3] + ' · ' + r[4], nomeEmp(r[2]), r[5]]); });
        totP = v.P_Obras;
      } else if (this.det === 'disp') {
        cab = ['Banco · conta', 'Empresa', 'Tipo', 'Saldo'];
        D.cx.filter((r) => r[0] === this.mes && r[1] === t && empOk(r[2])).sort((a, b) => b[6] - a[6]).forEach((r) => { linhas.push([(r[3] || '–') + ' · ' + (r[4] || ''), nomeEmp(r[2]), r[5], r[6]]); });
        totA = v.A_Disp;
      } else {
        // colunas do detalhe: [mes,t,emp,cc, A_Areas(4),A_Estoque(5),CVP_A(6),CVF_A(7),A_Atraso(8),P_Areas(9),P_Estoque(10),CVP_P(11),CVF_P(12),P_Atraso(13),P_Pagar(14),Lotes(15)…]
        const mapa = { areas: [4, 9], estoque: [5, 10], carteira: [this.cart ? 7 : 6, this.cart ? 12 : 11], atraso: [8, 13], pagar: [null, 14] }[this.det];
        cab = ['Empreendimento', 'Empresa', 'Ativo', 'Passivo', 'Saldo'];
        D.cc.filter((r) => r[0] === this.mes && r[1] === t && empOk(r[2])).forEach((r) => {
          const a = mapa[0] == null ? 0 : r[mapa[0]], p = r[mapa[1]];
          if (Math.abs(a) < 0.5 && Math.abs(p) < 0.5) return;
          const c = D.cad[r[3]]; linhas.push([(r[3] || 'sem centro de custo') + (c ? ' · ' + c[0] : ''), nomeEmp(r[2]), a, p, a + p]);
        });
        linhas.sort((x, y) => y[4] - x[4]);
        const k = { areas: ['A_Areas', 'P_Areas'], estoque: ['A_Estoque', 'P_Estoque'], carteira: ['A_Carteira', 'P_Carteira'], atraso: ['A_Atraso', 'P_Atraso'], pagar: [null, 'P_Pagar'] }[this.det];
        totA = k[0] ? v[k[0]] : 0; totP = v[k[1]];
      }
      const nNum = cab.length - (this.det === 'disp' ? 3 : 2);
      const soma = (i) => somaArr(linhas.map((l) => l[i]));
      const fecha = this.det === 'obras' ? [null, null, totP] : this.det === 'disp' ? [null, null, null, totA] : [null, null, totA, totP, totA + totP];
      const ajuste = fecha.map((x, i) => (x == null ? null : x - soma(i)));
      const temAjuste = ajuste.some((x) => x != null && Math.abs(x) > 1);
      const cel = (x, i) => (i >= cab.length - nNum ? `<td class="is-right">${this.fmt(x)}</td>` : `<td title="${this.esc(x)}">${this.esc(x)}</td>`);
      return `<div class="bp-card">${sel}</div><div class="bp-card"><h4>${(DETALHES.find((d) => d[0] === this.det) || [])[1]} · ${rotM(this.mes)}</h4>
        <div class="cc-scroll" style="max-height:560px;"><table class="cc-table bp-tab"><colgroup><col><col style="width:200px">${cab.slice(2).map(() => '<col style="width:140px">').join('')}</colgroup>
        <thead><tr>${cab.map((c, i) => `<th class="${i >= cab.length - nNum ? 'is-right' : ''}">${c}</th>`).join('')}</tr></thead>
        <tbody>${linhas.length ? linhas.map((l) => `<tr>${l.map(cel).join('')}</tr>`).join('') : `<tr><td colspan="${cab.length}" style="text-align:center;padding:30px;white-space:normal;">Nada nesta linha no mês.</td></tr>`}
        ${temAjuste ? `<tr><td>Ajuste do Power BI (diferença entre o detalhe e o total)</td><td></td>${ajuste.slice(2).map((x) => `<td class="is-right">${x == null ? '' : this.fmt(x)}</td>`).join('')}</tr>` : ''}
        <tr class="bp-total"><td>Total</td><td></td>${fecha.slice(2).map((x) => `<td class="is-right">${this.fmt(x)}</td>`).join('')}</tr></tbody></table></div></div>`;
    },

    aba_estoque() {
      const t = this.tipo, D = this.D, empOk = (e) => this.emp === 'TODAS' || e === this.emp;
      const v = this.val(this.mes), ant = this.val(deIdx(idx(this.mes) - 1));
      const L = D.cc.filter((r) => r[0] === this.mes && r[1] === t && empOk(r[2]) && r[15] > 0).map((r) => ({ cc: r[3], nome: (D.cad[r[3]] || [''])[0], emp: (this.ix.emp[r[2]] || { nome: r[2] }).nome, lotes: r[15], tam: r[16], m2: r[17], valor: r[5] })).sort((a, b) => b.lotes - a.lotes);
      const ano = this.mes.slice(0, 4), meses = this.ix.meses.filter((m) => Number(m.slice(0, 4)) >= Number(ano) - 2 && m <= this.mes);
      this.posRender = () => this.grafico('bp-g-lotes', 'bar', meses.map(rotM), [{ label: 'Lotes em estoque', data: meses.map((m) => { const x = this.val(m); return x ? x.Lotes : null; }), backgroundColor: '#1b8253' }], 'lotes');
      return `${this.cards([['Lotes em estoque', v ? v.Lotes.toLocaleString('pt-BR') : '–'], ['Mês anterior', ant ? ant.Lotes.toLocaleString('pt-BR') : '–'], ['Variação', v && ant && ant.Lotes ? this.pct(v.Lotes / ant.Lotes - 1) : '–'], ['Valor do estoque (ativo)', v ? this.fmtMi(v.A_Estoque) : '–']])}
        <div class="bp-card"><h4>Lotes em estoque</h4><div class="bp-graf"><canvas id="bp-g-lotes"></canvas></div></div>
        <div class="bp-card"><h4>Por empreendimento · ${rotM(this.mes)}</h4><div class="cc-scroll" style="max-height:520px;"><table class="cc-table bp-tab"><colgroup><col><col style="width:200px"><col style="width:90px"><col style="width:120px"><col style="width:110px"><col style="width:150px"></colgroup>
        <thead><tr><th>Empreendimento</th><th>Empresa</th><th class="is-right">Lotes</th><th class="is-right">Área (m²)</th><th class="is-right">R$/m²</th><th class="is-right">Valor (ativo)</th></tr></thead>
        <tbody>${L.length ? L.map((x) => `<tr><td title="${this.esc(x.nome)}">${this.esc(x.cc)} · ${this.esc(x.nome)}</td><td>${this.esc(x.emp)}</td><td class="is-right">${x.lotes.toLocaleString('pt-BR')}</td><td class="is-right">${Math.round(x.tam).toLocaleString('pt-BR')}</td><td class="is-right">${x.m2 ? x.m2.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) : '–'}</td><td class="is-right">${this.fmt(x.valor)}</td></tr>`).join('') : '<tr><td colspan="6" style="text-align:center;padding:30px;">Sem lotes em estoque no mês.</td></tr>'}</tbody></table></div></div>`;
    },

    aba_distribuicoes() {
      const anos = [...new Set(this.D.dist.map((r) => r[0].slice(0, 4)))].filter(Boolean).sort();
      const L = this.D.dist.filter((r) => r[0].startsWith(String(this.anoDist))).sort((a, b) => (a[0] < b[0] ? -1 : 1));
      const tot = somaArr(L.map((r) => r[7])), pf = somaArr(L.filter((r) => /F[IÍ]SICA/i.test(r[8])).map((r) => r[7])), hold = somaArr(L.filter((r) => /HOLDING/i.test(r[8])).map((r) => r[7]));
      const porPlano = {}; L.forEach((r) => { porPlano[r[2]] = (porPlano[r[2]] || 0) + r[7]; });
      return `<div class="bp-card"><label class="bp-inline">Ano<select onchange="OrionBPApp.set('anoDist', Number(this.value))">${anos.map((a) => `<option ${Number(a) === this.anoDist ? 'selected' : ''}>${a}</option>`).join('')}</select></label></div>
        ${this.cards([['Distribuições no ano', this.fmtMi(tot), '', 'is-destaque'], ['Holdings', this.fmtMi(hold), tot ? this.pct(hold / tot) : ''], ['Pessoas físicas', this.fmtMi(pf), tot ? this.pct(pf / tot) : '']])}
        <div class="bp-card"><h4>Por plano financeiro</h4><div class="cc-scroll"><table class="cc-table bp-tab"><colgroup><col><col style="width:160px"></colgroup><thead><tr><th>Plano financeiro</th><th class="is-right">Valor</th></tr></thead>
        <tbody>${Object.keys(porPlano).sort().map((p) => `<tr><td>${this.esc(p)}</td><td class="is-right">${this.fmt(porPlano[p])}</td></tr>`).join('') || '<tr><td colspan="2" style="text-align:center;padding:30px;">Sem distribuições no ano.</td></tr>'}</tbody></table></div></div>
        <div class="bp-card"><h4>Títulos</h4><div class="cc-scroll" style="max-height:520px;"><table class="cc-table bp-tab"><colgroup><col style="width:90px"><col style="width:230px"><col><col style="width:110px"><col style="width:90px"><col style="width:120px"></colgroup>
        <thead><tr><th class="is-center">Pagamento</th><th>Credor</th><th>Plano · observação</th><th>Título</th><th class="is-center">Tipo</th><th class="is-right">Valor</th></tr></thead>
        <tbody>${L.map((r) => `<tr><td class="is-center">${r[0].split('-').reverse().join('/')}</td><td title="${this.esc(r[3])}">${this.esc(r[3])}</td><td title="${this.esc(r[6])}">${this.esc(r[2])}${r[6] ? ' · ' + this.esc(r[6]) : ''}</td><td>${this.esc(r[5])}</td><td class="is-center">${this.esc(r[8])}</td><td class="is-right">${this.fmt(r[7])}</td></tr>`).join('')}</tbody></table></div></div>`;
    },

    aba_notas() {
      const L = this.D.notas.slice().sort((a, b) => (a[1] < b[1] ? 1 : -1));
      return `<div class="bp-card"><h4>Notas explicativas</h4><div class="cc-scroll" style="max-height:640px;"><table class="cc-table is-confortavel bp-tab"><colgroup><col style="width:90px"><col style="width:220px"><col><col style="width:200px"><col style="width:200px"><col style="width:150px"></colgroup>
        <thead><tr><th class="is-center">Data</th><th>Empreendimento</th><th>Ocorrência</th><th>Ativo</th><th>Passivo</th><th>Gera impacto em</th></tr></thead>
        <tbody>${L.map((r) => `<tr><td class="is-center">${(r[1] || '').split('-').reverse().join('/')}</td><td>${this.esc(r[0])}${this.D.cad[r[0]] ? ' · ' + this.esc(this.D.cad[r[0]][0]) : ''}</td><td class="bp-quebra">${this.esc(r[2])}</td><td class="bp-quebra">${this.esc(r[3])}</td><td class="bp-quebra">${this.esc(r[5])}</td><td class="bp-quebra">${this.esc(r[4])}</td></tr>`).join('')}</tbody></table></div>
        <p class="bp-nota">As notas vieram do Power BI. O cadastro de notas novas pela tela entra junto com o fechamento do mês pelo Integra.</p></div>`;
    },

    aba_racional() {
      const bloco = (t, L) => `<div class="bp-card"><h4>${t}</h4><dl class="bp-dl">${L.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl></div>`;
      return `<div class="bp-grid2">${bloco('Ativo', RACIONAL.ativo)}${bloco('Passivo', RACIONAL.passivo)}</div>
        <div class="bp-card"><h4>Contrapartidas</h4><ul>${RACIONAL.contra.map((x) => `<li>${x}</li>`).join('')}</ul>
        <p class="bp-nota">Individual = 100% de cada empresa. Consolidado = só a parte da Moura Leite (percentual de participação de cada empresa). Saldo (PL) = Ativo + Passivo.</p></div>`;
    },

    aba_carga() { return (window.OrionBPCalc ? window.OrionBPCalc.html(this.esc.bind(this), this.fmt.bind(this)) : '') + window.OrionBPCarga.html(this.esc.bind(this), this.fmt.bind(this)); },

    grafico(id, tipo, labels, datasets, unid, empilhado) {
      const el = document.getElementById(id); if (!el || !window.Chart) return;
      const fmtN = (x) => (x == null ? '–' : Number(x).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + (unid === '%' ? '%' : unid === 'lotes' ? '' : ''));
      const eixos = tipo === 'doughnut' ? {} : { x: { stacked: !!empilhado, grid: { display: false } }, y: { stacked: !!empilhado, ticks: { callback: (x) => fmtN(x) } } };
      this.charts.push(new Chart(el, { type: tipo, data: { labels, datasets }, options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: tipo === 'doughnut' || datasets.length > 1, position: 'bottom' }, tooltip: { callbacks: { label: (c) => (c.dataset.label || c.label) + ': ' + fmtN(c.parsed && typeof c.parsed === 'object' ? c.parsed.y : c.parsed) + (unid === 'R$ mi' ? ' mi' : '') } } }, scales: eixos } }));
    }
  };

  window.OrionBPApp = App;
  document.addEventListener('tabChanged', (e) => { if (e.detail === 'orion-bp') App.init(); });
})();
