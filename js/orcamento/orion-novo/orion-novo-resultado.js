/* Órion › Orçamento e Forecast › Receitas e resultado (18/12/2026, plano aprovado pelo Marcelo).
 *
 * O Integra calcula as receitas do ciclo e o que sai delas, sem planilha: carteira já existente (Sienge), vendas novas das
 * áreas, impostos, repasse de parceria e distribuição de lucro. Decisão do Marcelo: módulo novo dentro de Orçamento e
 * Forecast, SEM mexer nem mover o que o Israel fez (Novo forecast, Estimativas, Resultado de caixa) nem a Modelagem: aqui
 * só se reaproveitam as funções puras e os cadastros.
 *
 * Etapa 1 (esta): prévia da carteira e das vendas novas, sem gravar nada.
 *  - Carteira: OrionCarteiraProj (Modelagem Financeira) por empresa do cadastro de centros de custo: parcelas em aberto do
 *    Sienge (saldo de hoje) + correção no aniversário pelo índice do contrato; parte da empresa pelo % ML do centro.
 *    O resumo de cada empresa fica 24 h neste navegador (o mesmo da Modelagem).
 *  - Vendas novas: a versão VALENDO de cada documento de Vendas e distratos do ciclo, pela regra da aba "Receita das
 *    vendas" (entrada no mês da venda, parcelas Price; condições da tabela vigente, dos contratos do Sienge ou da viabilidade).
 * Próximas etapas: impostos (impostosPresumido, taxas da tela Fiscal), repasse de parceria (partner_parametrizations),
 * distribuição (cadastro de caixa mínimo) e "Lançar no orçamento" (linhas travadas, como a folha de Pessoas).
 * Permissão: sub_orion_novo_resultado_acessar (administrador sempre).
 */
(function () {
  'use strict';

  const TAB = 'orion-novo-resultado';
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const ABAS = [['previa', 'Prévia por empresa'], ['carteira', 'Carteira'], ['vendas', 'Vendas novas'], ['impostos', 'Impostos'], ['repasse', 'Repasse de parceria'], ['distribuicao', 'Distribuição e caixa mínimo'], ['premissas', 'Premissas']];
  const ETAPA = { impostos: 2, repasse: 3, distribuicao: 4, premissas: 5 };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function ehAdmin() { try { return typeof window.isCrmSuperAdmin === 'function' && !!window.isCrmSuperAdmin(); } catch (e) { return false; } }
  function temPerm(k) { try { return typeof window.hasCrmPerm === 'function' && !!window.hasCrmPerm(k); } catch (e) { return false; } }
  const K = () => window.OrionNovoResultadoCalc;
  const CP = () => window.OrionCarteiraProj;
  const L = () => window.OrionNovoLancamento;
  const soma = (a) => (a || []).reduce((s, v) => s + (Number(v) || 0), 0);
  const z = () => new Array(12).fill(0);
  /** R$ mil com 1 casa; zero = "–". */
  const fm = (c) => { const v = Math.round((Number(c) || 0) / 10000) / 10; return v ? v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '–'; };

  const CSS = `
  .nrs-tab td.is-right, .nrs-tab th.is-right { font-variant-numeric: tabular-nums; }
  .nrs-tab td.is-trav { background: #f1f5f9; color: #64748b; }
  .nrs-tab tr.nrs-emp td { background: #e7f6ee; color: #105436; font-weight: 700; cursor: pointer; }
  .nrs-tab tr.nrs-tot td { background: #105436; color: #fff; font-weight: 700; }
  .nrs-tab tr.nrs-sub td:first-child { padding-left: 18px; }
  .nrs-tab tr.nrs-prox td { color: #94a3b8; font-style: italic; }
  .nrs-prog { padding: 10px 12px; border: 1px solid #bae6fd; background: #f0f9ff; color: #075985; border-radius: 8px; margin-bottom: 10px; font-size: 0.8rem; }
  .nrs-fontes { display: flex; flex-wrap: wrap; gap: 4px; font-size: 0.68rem; color: #475569; white-space: normal; }
  .nrs-fontes span { border: 1px solid #e2e8f0; border-radius: 10px; padding: 1px 8px; background: #f8fafc; }
  .nrs-fontes span.is-sem { background: #fef2f2; border-color: #fecaca; color: #991b1b; }
  .nrs-prox-box { border: 1px dashed #cbd5e1; border-radius: 10px; padding: 18px; background: #f8fafc; color: #334155; font-size: 0.84rem; }`;

  const App = {
    D: null, R: null, carregando: false, calculando: false, erro: '', passo: '',
    aba: 'previa', cicloId: '', emp: '', visao: 'emp', abertos: new Set(),

    podeVer() { return ehAdmin() || temPerm('sub_orion_novo_resultado_acessar'); },
    css() {
      if (window.OrionNovoCiclosApp && window.OrionNovoCiclosApp.css) window.OrionNovoCiclosApp.css();
      if (window.OrionNovoCentralApp && window.OrionNovoCentralApp.css) window.OrionNovoCentralApp.css();
      if (!document.getElementById('nrs-css')) { const st = document.createElement('style'); st.id = 'nrs-css'; st.textContent = CSS; document.head.appendChild(st); }
    },
    abrir() { this.css(); if (!this.D && !this.carregando) this.carregar(); else this.render(); },
    ir() { if (typeof window.switchTab === 'function') window.switchTab(TAB, 'Receitas e resultado (Orçamento e Forecast)'); },

    centros() { return (window.AppState && (window.AppState.cachedCostCenters || window.AppState.costCenters)) || []; },
    empDoCc(cc) { const c = this.centros().find((x) => String(x.id) === String(cc)); return c ? String(c.idCompany != null ? c.idCompany : c.companyId || '') : ''; },
    nomeCc(cc) { const c = this.centros().find((x) => String(x.id) === String(cc)); return c ? c.name : ''; },
    nomeEmp(id) { const c = ((window.AppState && window.AppState.companies) || []).find((x) => String(x.id) === String(id)); return c ? (c.tradeName || c.name) : 'Empresa ' + id; },
    empresas() { return [...new Set(this.centros().map((c) => String(c.idCompany != null ? c.idCompany : c.companyId || '')).filter(Boolean))].sort((a, b) => Number(a) - Number(b)); },
    ciclo() { return ((this.D && this.D.ciclos) || []).find((c) => c.id === this.cicloId) || null; },
    travados() {
      const c = this.ciclo(), Lc = L();
      const n = c && Lc && Lc.mesesRealizado ? Number(Lc.mesesRealizado(c)) || 0 : 0;
      return new Set(Array.from({ length: n }, (_, i) => i + 1));
    },

    async carregar() {
      this.carregando = true; this.erro = ''; this.render();
      try {
        if (!window.OrionNovoCiclos || !L()) throw new Error('A seção ainda não carregou. Clique em Atualizar em alguns segundos.');
        const [ciclos, docs] = await Promise.all([window.OrionNovoCiclos.lerCiclos(), L().listar()]);
        this.D = { ciclos, docs };
        if (!ciclos.some((c) => c.id === this.cicloId)) {
          const c = ciclos.find((x) => x.situacao === 'aberto') || ciclos.find((x) => x.situacao === 'em_aprovacao') || ciclos[0];
          this.cicloId = c ? c.id : '';
        }
      } catch (e) { this.erro = e.message || String(e); }
      this.carregando = false; this.render();
    },
    setCiclo(id) { this.cicloId = id; this.R = null; this.render(); },
    setEmp(v) { this.emp = v; this.render(); },
    setVisao(v) { this.visao = v; this.render(); },
    setAba(a) { this.aba = a; this.render(); },
    abrirEmp(e) { if (this.abertos.has(e)) this.abertos.delete(e); else this.abertos.add(e); this.render(); },

    /** Lê a carteira no Sienge (empresa escolhida ou todas) e monta as vendas novas do ciclo. Não grava nada. */
    async calcular(forcar) {
      const c = this.ciclo();
      if (!c || this.calculando) return;
      if (!CP() || !K() || !window.OrionReceitaVendas) { this.erro = 'As contas da carteira ou da receita das vendas não carregaram. Recarregue a página.'; return this.render(); }
      this.calculando = true; this.erro = ''; this.passo = 'Lendo os índices de correção…'; this.render();
      const ano = Number(c.ano), R = { cicloId: c.id, ano, emp: {}, vendas: null, em: new Date() };
      this.R = R;
      try {
        if (forcar) CP()._taxas = null;
        R.tx = await CP().taxas();
        const emps = this.emp ? [this.emp] : this.empresas();
        for (let i = 0; i < emps.length; i++) {
          const e = emps[i];
          this.passo = `Lendo a carteira de ${this.nomeEmp(e)} no Sienge (${i + 1} de ${emps.length}). A primeira leitura de cada empresa leva de segundos a poucos minutos; depois fica 24 h neste navegador.`;
          this.render();
          try {
            const r = await CP().lerEmpresa(e, forcar);
            const grupos = [...new Set(Object.values(r.meses).flatMap((m) => Object.keys(m)))];
            const F = CP().fatores(R.tx, grupos, r.dataBase.slice(0, 7));
            R.emp[e] = { c: r, a: K().carteiraAno(r, F, ano, (cc) => CP().percCc(cc)) };
          } catch (err) { R.emp[e] = { erro: err.message || String(err) }; }
        }
        this.passo = 'Montando a receita das vendas novas (condições das tabelas vigentes e dos contratos do Sienge)…'; this.render();
        R.vendas = await this.vendasNovas(c);
      } catch (e) { this.erro = e.message || String(e); }
      this.calculando = false; this.passo = ''; this.render();
    },

    /** Receita das vendas novas: a versão que vale de cada documento de Vendas e distratos do ciclo. */
    async vendasNovas(c) {
      const Lc = L(), Calc = window.OrionOrcamentoCalc, RV = window.OrionReceitaVendas;
      const docs = (Lc.valendo ? Lc.valendo(this.D.docs) : this.D.docs).filter((d) => d.cicloId === c.id && d.tipo === 'VENDAS');
      const grade = [];
      docs.forEach((d) => Calc.vendasParaGrade(d.vendas || []).forEach((l) => grade.push(Object.assign(l, { _doc: d }))));
      // condições pela mesma cascata da aba "Receita das vendas" (sem mexer no código dela: um objeto à parte)
      const H = Object.create(window.OrionOrcamentosApp || {});
      H.edicao = { grade }; H.render = () => {};
      if (H.carregarCondicoesVendas) { try { await H.carregarCondicoesVendas(); } catch (e) { /* segue sem condição */ } }
      const por = new Map();
      grade.forEach((l) => { if (!por.has(l.cc)) por.set(l.cc, { cc: l.cc, nome: l.cc_nome || this.nomeCc(l.cc), linhas: [], docs: new Set() }); por.get(l.cc).linhas.push(l); por.get(l.cc).docs.add(l._doc); });
      const lista = [];
      por.forEach((p) => {
        const r = RV.receitaDoEmpreendimento(p.linhas, (n) => (H.condicaoVenda ? H.condicaoVenda(p.cc, n) : null));
        const pc = CP().percCc(p.cc).p;
        lista.push(Object.assign({}, p, { r, emp: this.empDoCc(p.cc), pEmp: pc, docs: [...p.docs].map((d) => ({ id: d._id, dep: d.departamento.nome, versao: Lc.nomeVersao ? Lc.nomeVersao(d) : '', status: d.status })) }));
      });
      return { lista: lista.sort((a, b) => String(a.cc).localeCompare(String(b.cc), 'pt-BR', { numeric: true })), docs: docs.length };
    },

    // ---------- números por empresa ----------
    /** Carteira de uma empresa no ano (12 meses), na visão escolhida. */
    cartEmp(e) {
      const E = this.R && this.R.emp[e];
      if (!E || !E.a) return z();
      return K().somaV(Object.values(E.a.porCc).map((o) => (this.visao === 'emp' ? o.emp : o.tot)));
    },
    vendasEmp(e) {
      const V = this.R && this.R.vendas;
      if (!V) return z();
      return K().somaV(V.lista.filter((x) => x.emp === String(e)).map((x) => (this.visao === 'emp' ? x.r.total.map((v) => Math.round(v * x.pEmp)) : x.r.total)));
    },
    empsComDado() {
      const R = this.R; if (!R) return [];
      const s = new Set(Object.keys(R.emp));
      ((R.vendas && R.vendas.lista) || []).forEach((x) => { if (x.emp) s.add(x.emp); });
      return [...s].filter((e) => !this.emp || e === this.emp).sort((a, b) => Number(a) - Number(b));
    },

    // ---------- desenho ----------
    render() {
      const root = document.getElementById(TAB + '-root');
      if (!root) return;
      this.css();
      const cab = `<div class="onc-trilha">Órion › Orçamento e Forecast</div><h2 class="onc-tit">Receitas e resultado</h2>
        <p class="onc-sub">O Integra calcula as receitas do ciclo e o que sai delas, sem planilha: carteira já existente (Sienge), vendas novas das áreas, impostos, repasse de parceria e distribuição de lucro. Depois de conferir, "Lançar no orçamento" põe as linhas travadas nos documentos do ciclo (como a folha de Pessoas). As telas do Israel (Novo forecast, Estimativas, Resultado de caixa) e a Modelagem não mudam.</p>`;
      if (!this.podeVer()) { root.innerHTML = `<div class="onc-wrap">${cab}<div class="onc-aviso is-erro">Sem permissão para Receitas e resultado.</div></div>`; return; }
      if (!this.D) { root.innerHTML = `<div class="onc-wrap">${cab}${this.erro ? `<div class="onc-aviso is-erro">${esc(this.erro)}</div>` : '<div class="onc-aviso is-info">Carregando…</div>'}</div>`; return; }
      const Ci = window.OrionNovoCiclos, c = this.ciclo();
      const abas = `<div class="nct-abas">${ABAS.map(([k, t]) => `<button type="button" class="nct-aba ${this.aba === k ? 'is-on' : ''}" onclick="OrionNovoResultadoApp.setAba('${k}')">${t}</button>`).join('')}</div>`;
      const pos = this.R && Object.values(this.R.emp).find((x) => x.c);
      const barra = `<div class="onc-barra"><label>Ciclo<select onchange="OrionNovoResultadoApp.setCiclo(this.value)">${this.D.ciclos.map((x) => `<option value="${esc(x.id)}"${x.id === this.cicloId ? ' selected' : ''}>${esc(Ci.rotulo(x))} · ${esc((Ci.SITUACOES[x.situacao] || {}).nome || '')}</option>`).join('')}</select></label>
        ${window.MlSelectUnico ? window.MlSelectUnico.html({ id: 'nrs-emp', label: 'Empresa', items: this.empresas().map((e) => ({ id: e, label: this.nomeEmp(e) })), selectedId: this.emp || 'TODAS', todos: { id: 'TODAS', label: 'Todas as empresas' }, largura: '380px' }) : `<label>Empresa<select onchange="OrionNovoResultadoApp.setEmp(this.value)"><option value="">Todas</option>${this.empresas().map((e) => `<option value="${esc(e)}"${e === this.emp ? ' selected' : ''}>${esc(e + ' · ' + this.nomeEmp(e))}</option>`).join('')}</select></label>`}
        <label>Visão<select onchange="OrionNovoResultadoApp.setVisao(this.value)"><option value="emp"${this.visao === 'emp' ? ' selected' : ''}>Parte da empresa (% ML do centro)</option><option value="tot"${this.visao === 'tot' ? ' selected' : ''}>100% (com a parte do parceiro)</option></select></label>
        <span class="onc-esp"></span>${pos ? `<span class="onc-mini">Carteira: posição do Sienge em ${esc(pos.c.dataBase.split('-').reverse().join('/'))}</span>` : ''}
        <button type="button" class="btn btn-outline" style="height:40px" onclick="OrionNovoResultadoApp.calcular(${this.R ? 'true' : 'false'})"${this.calculando || !c ? ' disabled' : ''}>${this.R ? 'Calcular de novo (relê o Sienge)' : 'Calcular'}</button>
        <button type="button" class="btn btn-primary" style="height:40px" disabled title="Etapa 5: depois de conferidos carteira, vendas, impostos, repasse e distribuição">Lançar no orçamento</button></div>`;
      let corpo = '';
      if (this.calculando) corpo = `<div class="nrs-prog">${esc(this.passo || 'Calculando…')}</div>`;
      if (!c) corpo += '<div class="onc-aviso is-info">Nenhum ciclo cadastrado. Crie um em Calendário e ciclos.</div>';
      else if (ETAPA[this.aba]) corpo += this.htmlProxima(this.aba);
      else if (!this.R) corpo += `<div class="onc-aviso is-info">Escolha o ciclo e a empresa e clique em <b>Calcular</b>. A carteira é lida no Sienge (a mesma leitura da Modelagem Financeira) e as vendas novas vêm da versão que vale de Vendas e distratos do ciclo. Nada é gravado.</div>`;
      else if (this.aba === 'carteira') corpo += this.htmlCarteira();
      else if (this.aba === 'vendas') corpo += this.htmlVendas();
      else corpo += this.htmlPrevia();
      root.innerHTML = `<div class="onc-wrap">${cab}${this.erro ? `<div class="onc-aviso is-erro">${esc(this.erro)}</div>` : ''}${abas}${barra}${corpo}</div>`;
      if (window.MlSelectUnico && document.getElementById('nrs-emp')) window.MlSelectUnico.bind('nrs-emp', { onSelect: (id) => this.setEmp(id === 'TODAS' ? '' : String(id)) });
      if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
    },
    thMeses() {
      const trav = this.travados();
      return MESES.map((m, i) => `<th class="is-right" title="${trav.has(i + 1) ? 'Realizado do forecast: no lançamento estes meses vêm do Sienge' : ''}">${m}${trav.has(i + 1) ? ' ·real' : ''}</th>`).join('');
    },
    tdsMeses(arr, neg) {
      const trav = this.travados();
      return arr.map((v, i) => `<td class="is-right${trav.has(i + 1) ? ' is-trav' : ''}">${fm(neg ? -v : v)}</td>`).join('') + `<td class="is-right">${fm(neg ? -soma(arr) : soma(arr))}</td>`;
    },
    colgroup(n) { return `<colgroup><col style="width:${n || 330}px">${MESES.map(() => '<col>').join('')}<col style="width:96px"></colgroup>`; },
    avisoTrav() {
      const t = this.travados();
      return t.size ? `<div class="onc-mini" style="margin-top:6px">Meses em cinza (${[...t].map((m) => MESES[m - 1]).join(', ')}) são realizado neste forecast: aqui aparece a projeção só para conferência; no lançamento (etapa 5) eles vêm do recebido no Sienge.</div>` : '';
    },

    htmlPrevia() {
      const emps = this.empsComDado(), visT = this.visao === 'emp' ? 'parte da empresa' : '100%';
      let tC = z(), tV = z();
      const linhas = emps.map((e) => {
        const E = this.R.emp[e], cart = this.cartEmp(e), vend = this.vendasEmp(e);
        cart.forEach((v, i) => { tC[i] += v; }); vend.forEach((v, i) => { tV[i] += v; });
        const ent = cart.map((v, i) => v + vend[i]), ab = this.abertos.has(e);
        const erro = E && E.erro ? `<tr><td colspan="14" style="color:#b91c1c;white-space:normal">Carteira não lida: ${esc(E.erro)}</td></tr>` : '';
        return `<tr class="nrs-emp" onclick="OrionNovoResultadoApp.abrirEmp('${esc(e)}')"><td title="${esc(this.nomeEmp(e))}">${ab ? '▾' : '▸'} ${esc(e + ' · ' + this.nomeEmp(e))}</td>${this.tdsMeses(ent)}</tr>${ab ? `${erro}
          <tr class="nrs-sub"><td>Carteira (parcelas a receber + correção)</td>${this.tdsMeses(cart)}</tr>
          <tr class="nrs-sub"><td>Vendas novas (Vendas e distratos que vale)</td>${this.tdsMeses(vend)}</tr>
          <tr class="nrs-sub nrs-prox"><td>(−) Impostos: PIS, COFINS, IRPJ, CSLL</td><td colspan="13">etapa 2</td></tr>
          <tr class="nrs-sub nrs-prox"><td>(−) Repasse de parceria</td><td colspan="13">etapa 3</td></tr>
          <tr class="nrs-sub nrs-prox"><td>(−) Distribuição de lucro / (+) aporte</td><td colspan="13">etapa 4</td></tr>` : ''}`;
      }).join('');
      const kp = (v, t) => `<div class="nct-kpi"><b>${v}</b><span>${t}</span></div>`;
      const cards = `<div class="nct-kpis">${kp(fm(soma(tC)), 'carteira a receber no ano (R$ mil)')}${kp(fm(soma(tV)), 'vendas novas no ano (R$ mil)')}${kp('etapa 2', 'impostos')}${kp('etapa 3', 'repasse aos parceiros')}${kp('etapa 4', 'distribuição / aporte')}</div>`;
      return `${cards}<div class="cc-scroll" style="max-height:62vh"><table class="cc-table nrs-tab">${this.colgroup()}
        <thead><tr><th>Entradas por empresa · R$ mil · ${visT}</th>${this.thMeses()}<th class="is-right">Ano</th></tr></thead>
        <tbody>${linhas || '<tr><td colspan="14" style="text-align:center;padding:24px;white-space:normal">Nenhuma empresa com carteira ou vendas novas no ano do ciclo.</td></tr>'}</tbody>
        <tfoot><tr class="nrs-tot"><td>Total (carteira + vendas novas)</td>${this.tdsMeses(tC.map((v, i) => v + tV[i]))}</tr></tfoot></table></div>
        <div class="onc-mini" style="margin-top:6px">Clique na empresa para abrir as linhas. Impostos, repasse e distribuição entram nas próximas etapas, cada uma com imagem da tela antes.</div>${this.avisoTrav()}`;
    },

    htmlCarteira() {
      const emps = Object.keys(this.R.emp).filter((e) => !this.emp || e === this.emp).sort((a, b) => Number(a) - Number(b));
      const chave = this.visao === 'emp' ? 'emp' : 'tot';
      let tot = z(), depois = 0;
      const linhas = emps.map((e) => {
        const E = this.R.emp[e];
        if (E.erro) return `<tr class="nrs-emp"><td>${esc(e + ' · ' + this.nomeEmp(e))}</td><td colspan="13" style="color:#b91c1c;white-space:normal">${esc(E.erro)}</td></tr>`;
        const ccs = Object.keys(E.a.porCc).sort((a, b) => String(a).localeCompare(String(b), 'pt-BR', { numeric: true }));
        const te = K().somaV(ccs.map((cc) => E.a.porCc[cc][chave]));
        te.forEach((v, i) => { tot[i] += v; }); depois += E.a.depois[chave];
        const ab = this.abertos.has(e);
        return `<tr class="nrs-emp" onclick="OrionNovoResultadoApp.abrirEmp('${esc(e)}')"><td title="${esc(this.nomeEmp(e))} · ${E.c.contratos} contrato(s) em aberto">${ab ? '▾' : '▸'} ${esc(e + ' · ' + this.nomeEmp(e))} <span style="font-weight:400">(${E.c.contratos.toLocaleString('pt-BR')} contratos)</span></td>${this.tdsMeses(te)}</tr>
          ${ab ? ccs.map((cc) => { const o = E.a.porCc[cc], p = CP().percCc(cc); return `<tr class="nrs-sub"><td title="${esc(cc + ' ' + this.nomeCc(cc))} · parte da empresa ${Math.round(p.p * 1000) / 10}%${p.cad ? '' : ' (sem % ML no cadastro: 100%)'}">${esc(cc)} ${esc(this.nomeCc(cc))} <span style="color:#64748b">${Math.round(p.p * 1000) / 10}%</span></td>${this.tdsMeses(o[chave])}</tr>`; }).join('') : ''}
          ${ab && E.a.depois[chave] ? `<tr class="nrs-sub"><td colspan="14" style="color:#64748b">Depois de dezembro: R$ ${fm(E.a.depois[chave])} mil</td></tr>` : ''}`;
      }).join('');
      const tx = this.R.tx || { fonte: {} };
      const fontes = Object.keys(tx.fonte || {}).map((k) => { const f = tx.fonte[k]; const pj = [...new Set(Object.values(f.proj || {}))]; return `<span><b>${esc(k)}</b>: ${esc(f.real)}; ${esc(pj.slice(0, 2).join('; '))}</span>`; }).join('');
      return `<div class="onc-mini" style="margin-bottom:6px">Mesma regra da Modelagem Financeira: parcelas em aberto dos contratos no Sienge (saldo de hoje, já corrigido), com vencimento de hoje em diante; as vencidas e não pagas ficam fora. No mês de aniversário, o saldo é corrigido pela soma das 12 taxas do índice do contrato. Parte da empresa = % ML do centro (Cadastros › Centros de custo). Sem desconto de inadimplência (vira premissa opcional por empresa na etapa 5, vazia = 0%).</div>
        <div class="cc-scroll" style="max-height:60vh"><table class="cc-table nrs-tab">${this.colgroup()}
        <thead><tr><th>Carteira · R$ mil · ${this.visao === 'emp' ? 'parte da empresa' : '100%'}</th>${this.thMeses()}<th class="is-right">Ano</th></tr></thead>
        <tbody>${linhas}</tbody><tfoot><tr class="nrs-tot"><td>Total</td>${this.tdsMeses(tot)}</tr></tfoot></table></div>
        <div class="onc-mini" style="margin-top:6px">Depois de dezembro (todas as empresas mostradas): R$ ${fm(depois)} mil.</div>
        <div class="nrs-fontes" style="margin-top:6px">${fontes}</div>${this.avisoTrav()}`;
    },

    htmlVendas() {
      const V = this.R.vendas;
      if (!V) return '<div class="onc-aviso is-info">Vendas novas ainda não calculadas.</div>';
      const lista = V.lista.filter((x) => !this.emp || x.emp === this.emp);
      const mult = (x, a) => (this.visao === 'emp' ? a.map((v) => Math.round(v * x.pEmp)) : a);
      let tot = z(), sem = 0;
      const linhas = lista.map((x) => {
        const t = mult(x, x.r.total); t.forEach((v, i) => { tot[i] += v; });
        const ab = this.abertos.has('v' + x.cc);
        const fontes = x.r.planos.map((pl) => { if (!pl.cond) sem++; return `<span class="${pl.cond ? '' : 'is-sem'}"><b>${esc(pl.plano)}</b>: ${pl.cond ? esc(pl.cond.fonte + ' · ' + pl.cond.detalhe) : 'sem condição (calculado sem entrada e sem juros)'}</span>`; }).join('');
        return `<tr class="nrs-emp" onclick="OrionNovoResultadoApp.abrirEmp('v${esc(x.cc)}')"><td title="${esc(x.cc + ' ' + x.nome)}">${ab ? '▾' : '▸'} ${esc(x.cc)} ${esc(x.nome)} <span style="font-weight:400">· ${esc(this.nomeEmp(x.emp))}</span></td>${this.tdsMeses(t)}</tr>
          ${ab ? `<tr><td colspan="14"><div class="nrs-fontes">${fontes}</div><div class="onc-mini">Documento: ${x.docs.map((d) => esc(`${d.dep} · versão ${d.versao} · ${d.status}`)).join('; ')} · parte da empresa ${Math.round(x.pEmp * 1000) / 10}%</div></td></tr>
          <tr class="nrs-sub"><td>Entradas (mês da venda)</td>${this.tdsMeses(mult(x, x.r.ent))}</tr>
          <tr class="nrs-sub"><td>Parcelas (do mês seguinte em diante)</td>${this.tdsMeses(mult(x, x.r.parc))}</tr>
          ${soma(x.r.abate) ? `<tr class="nrs-sub"><td style="color:#b91c1c">(−) Parcelas dos distratos</td>${this.tdsMeses(mult(x, x.r.abate), true)}</tr>` : ''}
          ${x.r.depois ? `<tr class="nrs-sub"><td colspan="14" style="color:#64748b">Parcelas destas vendas depois de dezembro: R$ ${fm(this.visao === 'emp' ? x.r.depois * x.pEmp : x.r.depois)} mil</td></tr>` : ''}` : ''}`;
      }).join('');
      return `<div class="onc-mini" style="margin-bottom:6px">Mesma regra da aba "Receita das vendas" do orçamento de vendas: entrada no mês da venda e o saldo em parcelas (tabela Price) a partir do mês seguinte; cada distrato tira uma parcela média dos meses seguintes. Condições: tabela vigente do empreendimento, senão contratos do Sienge dos últimos 12 meses, senão a viabilidade aprovada. Vale só a versão VALENDO de cada documento de Vendas e distratos (${V.docs} documento(s) no ciclo).</div>
        ${sem ? `<div class="onc-aviso is-erro">${sem} plano(s) sem condição de pagamento: abra o empreendimento para ver qual.</div>` : ''}
        <div class="cc-scroll" style="max-height:60vh"><table class="cc-table nrs-tab">${this.colgroup()}
        <thead><tr><th>Vendas novas · R$ mil · ${this.visao === 'emp' ? 'parte da empresa' : '100%'}</th>${this.thMeses()}<th class="is-right">Ano</th></tr></thead>
        <tbody>${linhas || '<tr><td colspan="14" style="text-align:center;padding:24px;white-space:normal">Nenhuma venda orçada no ciclo (documentos de Vendas e distratos).</td></tr>'}</tbody>
        <tfoot><tr class="nrs-tot"><td>Total</td>${this.tdsMeses(tot)}</tr></tfoot></table></div>${this.avisoTrav()}`;
    },

    htmlProxima(aba) {
      const txt = {
        impostos: 'PIS e COFINS no mês seguinte e IRPJ/CSLL por trimestre, pela regra do Lucro Presumido que o Integra já usa (impostosPresumido, a mesma da aba "Calcular impostos" do Israel), com as taxas cadastradas na tela Fiscal, sobre a carteira e as vendas novas de cada empresa.',
        repasse: 'A parte dos parceiros e terrenistas pela Parametrização de parceiro (mesma regra da aba "Repasses" do Israel), com o resultado de cada mês repassado no mês seguinte.',
        distribuicao: 'Distribuição de lucro ou aporte de cada empresa pelo cadastro de caixa mínimo e dividendos (Parametrização de parceiro › Caixa mínimo).',
        premissas: 'Para qual departamento vai cada linha no orçamento, inadimplência opcional por empresa (vazia = 0%) e o botão "Lançar no orçamento", com as linhas travadas como a folha de Pessoas.'
      }[aba];
      return `<div class="nrs-prox-box"><b>Etapa ${ETAPA[aba]}.</b> ${esc(txt)} Antes de construir, mostro a imagem desta aba para você aprovar.</div>`;
    }
  };

  window.OrionNovoResultadoApp = App;
  document.addEventListener('tabChanged', (e) => { if (e.detail === TAB) App.abrir(); });
})();
