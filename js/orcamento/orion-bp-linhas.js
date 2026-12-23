/* Órion › Balanço Patrimonial › as 7 telas das linhas do balanço (16/12/2026, pedido do Marcelo).
 * Trazem as páginas ocultas do Power BI "BALANÇO PATRIMONIAL" (abertas pelos botões da Visão mensal): Áreas para lotear,
 * Estoque de lotes, Carteira a performar, Atrasados a receber, Disponibilidade financeira, Obras a realizar e Contas a pagar.
 * Como no Power BI: ano e meses escolhidos, um mês por coluna; tabelas Ativo, Passivo e Saldo por empreendimento, com
 * empresa, % da Moura Leite e % de rateio. Nenhuma conta nova: os números são os da carga do histórico (D.cc, D.ob, D.cx,
 * D.cp) e dos meses fechados pelo Integra; a soma das linhas é conferida com o total da Visão mensal ("Ajuste do Power BI").
 * Estende OrionBPApp (orion-bp.js). */
(function () {
  const App = window.OrionBPApp;
  if (!App) return;
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const rotM = (m) => MES[Number(m.slice(5, 7)) - 1] + '/' + m.slice(2, 4);
  // posições em D.cc: [mes,tipo,emp,cc, A_Areas 4, A_Estoque 5, CVP_A 6, CVF_A 7, A_Atraso 8, P_Areas 9, P_Estoque 10, CVP_P 11, CVF_P 12, P_Atraso 13, P_Pagar 14, Lotes 15, Tam 16, M2 17, TamA 18, M2A 19]
  const LINHAS = {
    l_areas: { nome: 'Áreas para lotear', a: () => 4, p: () => 9, tA: 'A_Areas', tP: 'P_Areas', extras: [['Área (m²)', 18, 'n'], ['R$/m²', 19, 'm2']] },
    l_estoque: { nome: 'Estoque de lotes', a: () => 5, p: () => 10, tA: 'A_Estoque', tP: 'P_Estoque', extras: [['Lotes', 15, 'i'], ['Área (m²)', 16, 'n'], ['R$/m²', 17, 'm2']] },
    l_carteira: { nome: 'Carteira a performar', a: (c) => (c ? 7 : 6), p: (c) => (c ? 12 : 11), tA: 'A_Carteira', tP: 'P_Carteira', extras: [], cart: true },
    l_atraso: { nome: 'Atrasados a receber', a: () => 8, p: () => 13, tA: 'A_Atraso', tP: 'P_Atraso', extras: [] },
    l_disp: { nome: 'Disponibilidade financeira' },
    l_obras: { nome: 'Obras a realizar' },
    l_pagar: { nome: 'Contas a pagar' }
  };

  Object.assign(App, {
    LINHAS_ABAS: Object.keys(LINHAS).map((k) => [k, LINHAS[k].nome]),
    lmMeses: null, lmAno: '', lmCc: 'TODOS', lmObra: 'TODOS', _lmTabs: null,

    /** Meses marcados do ano escolhido (abre com os meses do ano até o último com dado). */
    lmSel() {
      const ult = this.ix.meses[this.ix.meses.length - 1];
      if (!this.lmAno) this.lmAno = this.mes ? this.mes.slice(0, 4) : ult.slice(0, 4);
      const doAno = this.ix.meses.filter((m) => m.startsWith(this.lmAno));
      if (!this.lmMeses) this.lmMeses = doAno.slice();
      const sel = doAno.filter((m) => this.lmMeses.includes(m));
      return sel.length ? sel : doAno.slice(-1);
    },
    lmSetAno(a) { this.lmAno = a; this.lmMeses = this.ix.meses.filter((m) => m.startsWith(a)); this.render(); },
    lmToggle(m) { const s = new Set(this.lmMeses || []); if (s.has(m)) s.delete(m); else s.add(m); this.lmMeses = [...s]; this.render(); },
    lmTodos(on) { this.lmMeses = on ? this.ix.meses.filter((m) => m.startsWith(this.lmAno)) : []; this.render(); },
    abrirLinha(k, ano) {
      const a = ano ? String(ano) : (this.aba.startsWith('l_') ? this.lmAno : (this.mes ? this.mes.slice(0, 4) : ''));
      if (a) { this.lmAno = a; if (!this.aba.startsWith('l_') || ano) this.lmMeses = this.ix.meses.filter((m) => m.startsWith(a)); }
      this.setAba(k);
    },
    /** Barra de botões como a do aplicativo do Power BI (16/12/2026, decisão do Marcelo): Início, Evolução e as 7 telas. */
    barraLinhas() {
      const NAV = [['visao', 'Início'], ['evolucao', 'Evolução'], ['l_areas', 'Áreas para lotear'], ['l_estoque', 'Estoque de lotes'], ['l_carteira', 'Carteira a performar'], ['l_atraso', 'Atrasados a receber'], ['l_disp', 'Disp. financeira'], ['l_obras', 'Obras a realizar'], ['l_pagar', 'Contas a pagar']];
      return `<nav class="bp-nav" aria-label="Telas do balanço">${NAV.map(([k, t]) => `<button type="button" class="${this.aba === k ? 'is-on' : ''}" ${this.aba === k ? 'aria-current="page"' : ''} onclick="${k.startsWith('l_') ? `OrionBPApp.abrirLinha('${k}')` : `OrionBPApp.setAba('${k}')`}">${t}</button>`).join('')}</nav>`;
    },

    /** Filtros próprios das 7 telas: ano, meses (um por coluna) e empreendimento (ou obra). */
    lmFiltros(k) {
      const anos = [...new Set(this.ix.meses.map((m) => m.slice(0, 4)))].sort().reverse();
      const sel = this.lmSel(), doAno = this.ix.meses.filter((m) => m.startsWith(this.lmAno));
      const meses = `<div class="bp-seg bp-meses">${doAno.map((m) => `<button type="button" class="${sel.includes(m) ? 'is-on' : ''}" onclick="OrionBPApp.lmToggle('${m}')">${MES[Number(m.slice(5, 7)) - 1]}</button>`).join('')}</div>`;
      let alvo = '';
      if (window.MlSelectUnico && (k === 'l_obras' || LINHAS[k].a || k === 'l_pagar')) {
        if (k === 'l_obras') {
          const ob = {}; this.D.ob.forEach((r) => { ob[r[3]] = r[4]; });
          alvo = MlSelectUnico.html({ id: 'bp-lm-alvo', label: 'Produto (obra)', items: Object.keys(ob).sort().map((o) => ({ id: String(o), label: ob[o] || String(o) })), selectedId: this.lmObra, todos: { id: 'TODOS', label: 'Todas as obras' }, largura: '260px' });
        } else {
          const ccs = new Set(); this.D.cc.forEach((r) => { if (r[3]) ccs.add(r[3]); });
          alvo = MlSelectUnico.html({ id: 'bp-lm-alvo', label: 'Empreendimento', items: [...ccs].sort((a, b) => Number(a) - Number(b)).map((c) => ({ id: c, label: (this.D.cad[c] || [c])[0] })), selectedId: this.lmCc, todos: { id: 'TODOS', label: 'Todos os empreendimentos' }, largura: '260px' });
        }
      }
      return `<div class="bp-filtros bp-lm-filtros">
        <label>Ano<select onchange="OrionBPApp.lmSetAno(this.value)">${anos.map((a) => `<option ${a === this.lmAno ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
        <label>Meses ${meses}</label>
        <div class="bp-lm-todos"><button type="button" class="btn btn-outline bp-mini" onclick="OrionBPApp.lmTodos(true)">Marcar todos</button><button type="button" class="btn btn-outline bp-mini" onclick="OrionBPApp.lmTodos(false)">Desmarcar</button></div>
        ${alvo ? `<div class="bp-emp">${alvo}</div>` : ''}
        <div class="bp-lm-exp"><button type="button" class="btn btn-excel" onclick="OrionBPApp.lmExcel()"><i data-lucide="download"></i> Exportar Excel</button></div>
      </div>`;
    },
    lmBind() {
      if (window.MlSelectUnico && document.getElementById('bp-lm-alvo')) MlSelectUnico.bind('bp-lm-alvo', { onSelect: (id) => { if (this.aba === 'l_obras') this.lmObra = id; else this.lmCc = id; this.render(); } });
    },

    /** Uma tabela com um mês por coluna. cols = [[título, largura, alinhamento]], linhas = [{ fixas: [...], v: { mes: R$ }, filhos?: [linhas] }].
     *  Linha com filhos é um grupo (como a Descrição da tela Contas a Pagar do Power BI): abre e fecha pelo clique (lmAbertos). */
    lmTabela(id, titulo, cols, linhas, meses, total, nota, totFixas) {
      const fm = (x) => (x == null || Math.abs(x) < 0.5 ? '–' : this.fmt(x));
      const filtra = (ls) => ls.filter((l) => meses.some((m) => Math.abs(l.v[m] || 0) >= 0.5)).sort((a, b) => Math.abs(b.v[meses[meses.length - 1]] || 0) - Math.abs(a.v[meses[meses.length - 1]] || 0));
      linhas = filtra(linhas); linhas.forEach((l) => { if (l.filhos) l.filhos = filtra(l.filhos); });
      const grupos = linhas.some((l) => l.filhos), ab = this.lmAbertos || (this.lmAbertos = new Set());
      const chave = (l) => id + '|' + l.fixas[0];
      const soma = {}; meses.forEach((m) => { soma[m] = linhas.reduce((s, l) => s + (l.v[m] || 0), 0); });
      const ajuste = total ? meses.map((m) => (total[m] == null ? 0 : total[m] - soma[m])) : meses.map(() => 0);
      const temAj = ajuste.some((x) => Math.abs(x) > 1);
      const nF = cols.length, vazio = Array(nF - 1).fill('<td></td>').join('');
      const vazioTot = totFixas ? totFixas.map((x, i) => `<td class="${cols[i + 1][2] || ''}">${this.esc(x)}</td>`).join('') : vazio;
      const tr = (l, cls, at, pre) => `<tr class="${cls}"${at}>${l.fixas.map((x, i) => `<td class="${cols[i][2] || ''} ${i === 0 ? 'bp-fixa' : ''}" title="${this.esc(typeof x === 'number' ? '' : x)}">${i === 0 ? pre : ''}${this.esc(x)}</td>`).join('')}${meses.map((m) => `<td class="is-right">${fm(l.v[m])}</td>`).join('')}</tr>`;
      const linha = (l) => {
        if (!l.filhos) return tr(l, '', '', '');
        const k = chave(l), on = l.aberto ? !ab.has(k) : ab.has(k), js = `OrionBPApp.lmAbrir('${this.esc(k).replace(/'/g, "\\'")}')`;
        return tr(l, 'bp-grp is-clicavel', ` tabindex="0" role="button" aria-expanded="${on}" title="${on ? 'Fechar' : 'Abrir'} ${this.esc(l.fixas[0])}" onclick="${js}" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();${js}}"`, `<span class="bp-seta">${on ? '▾' : '▸'}</span>`)
          + (on ? l.filhos.map((f) => tr(f, 'bp-filho', '', '')).join('') : '');
      };
      const corpo = linhas.length ? linhas.map(linha).join('')
        : `<tr><td colspan="${nF + meses.length}" style="text-align:center;padding:30px;white-space:normal;">Nada nesta linha nos meses escolhidos.</td></tr>`;
      const aj = temAj ? `<tr class="bp-aj"><td class="bp-fixa" title="Diferença entre a soma das linhas e o total do mês, que o próprio Power BI não divide">Ajuste do Power BI</td>${vazio}${ajuste.map((x) => `<td class="is-right">${fm(x)}</td>`).join('')}</tr>` : '';
      const tot = `<tr class="bp-total"><td class="bp-fixa">Total</td>${vazioTot}${meses.map((m, i) => `<td class="is-right">${this.fmt(soma[m] + ajuste[i])}</td>`).join('')}</tr>`;
      this._lmTabs.push({ titulo, cab: cols.map((c) => c[0]).concat(meses.map(rotM)), linhas: [].concat(...linhas.map((l) => [l].concat(l.filhos || []))).map((l) => l.fixas.concat(meses.map((m) => Math.round((l.v[m] || 0) * 100) / 100))).concat(temAj ? [['Ajuste do Power BI'].concat(Array(nF - 1).fill(''), ajuste.map((x) => Math.round(x * 100) / 100))] : [], [['Total'].concat(totFixas || Array(nF - 1).fill(''), meses.map((m, i) => Math.round((soma[m] + ajuste[i]) * 100) / 100))]) });
      const botoes = grupos ? `<span class="bp-grp-bt"><button type="button" class="btn btn-outline bp-mini" onclick="OrionBPApp.lmAbrirTodos('${id}', true)">Abrir todos</button><button type="button" class="btn btn-outline bp-mini" onclick="OrionBPApp.lmAbrirTodos('${id}', false)">Fechar todos</button></span>` : '';
      if (grupos) this._lmGrupos = Object.assign(this._lmGrupos || {}, { [id]: linhas.filter((l) => l.filhos).map((l) => [chave(l), !!l.aberto]) });
      return `<div class="bp-card"><h4 class="bp-lm-h4">${titulo}${botoes}</h4>
        <div class="cc-scroll bp-lm-scroll"><table class="cc-table bp-tab bp-lm" style="width:${cols.reduce((s, c) => s + c[1], 0) + meses.length * 118}px"><colgroup>${cols.map((c) => `<col style="width:${c[1]}px">`).join('')}${meses.map(() => '<col style="width:118px">').join('')}</colgroup>
        <thead><tr>${cols.map((c, i) => `<th class="${c[2] || ''} ${i === 0 ? 'bp-fixa' : ''}">${c[0]}</th>`).join('')}${meses.map((m) => `<th class="is-right">${rotM(m)}</th>`).join('')}</tr></thead>
        <tbody>${corpo}${aj}${tot}</tbody></table></div>${nota ? `<p class="bp-nota">${nota}</p>` : ''}</div>`;
    },

    lmEmp(e) { return this.ix.emp[e] ? this.ix.emp[e].nome : e; },
    lmPerc(e) { const p = this.ix.emp[e] && this.ix.emp[e].perc; return p == null ? '–' : this.pct(Number(p) / 100); },
    lmRateio(cc) { const c = this.D.cad[cc]; return c && c[4] != null ? this.pct(Number(c[4]) > 1 ? Number(c[4]) / 100 : Number(c[4])) : '–'; },
    lmEmpOk(e) { return this.emp === 'TODAS' || e === this.emp; },
    /** Total do mês da Visão mensal (com empresa e Individual/Consolidado da tela), para conferir as linhas. */
    lmTot(meses, campo) { if (this.lmCc !== 'TODOS' && this.aba !== 'l_obras' && this.aba !== 'l_disp') return null; if (this.aba === 'l_obras' && this.lmObra !== 'TODOS') return null; const o = {}; meses.forEach((m) => { const v = this.val(m); o[m] = v ? v[campo] : null; }); return o; },

    /** Áreas, Estoque, Carteira e Atrasados: Ativo, Passivo e Saldo. Como no Power BI (16/12/2026): o 1º nível é o empreendimento
     *  (nome do centro de custo, que junta os centros de mesmo nome) e abre nos centros. Lotes e área somam; R$/m² = valor do ativo ÷ área. */
    lmPorCc(k, meses) {
      const L = LINHAS[k], ia = L.a(this.cart), ip = L.p(this.cart), t = this.tipo, ult = meses[meses.length - 1];
      const A = {}, P = {}, S = {}, ext = {};
      this.D.cc.forEach((r) => {
        if (r[1] !== t || !meses.includes(r[0]) || !this.lmEmpOk(r[2]) || (this.lmCc !== 'TODOS' && r[3] !== this.lmCc)) return;
        const ch = r[2] + '|' + r[3];
        [[A, r[ia]], [P, r[ip]], [S, (r[ia] || 0) + (r[ip] || 0)]].forEach(([o, v]) => { const x = o[ch] || (o[ch] = { emp: r[2], cc: r[3], v: {} }); x.v[r[0]] = (x.v[r[0]] || 0) + (v || 0); });
        if (r[0] === ult) ext[ch] = r;
      });
      const nomeCc = (cc) => (this.D.cad[cc] || [cc || 'Sem centro de custo'])[0] || cc;
      const n2 = (v) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      // extras do último mês marcado: lotes, área e R$/m² (do ativo, como no Power BI)
      const tem = L.extras.length, iLot = 15, iTam = k === 'l_areas' ? 18 : 16;
      // como no Power BI: ativo e passivo somam lotes e área só dos centros com valor na tabela no mês; o saldo soma todos
      const somaExt = (lst, o) => { let lot = 0, tam = 0, val = 0; lst.forEach((ch) => { const r = ext[ch]; if (!r || (o && Math.abs((o[ch] && o[ch].v[ult]) || 0) < 0.5)) return; lot += r[iLot] || 0; tam += r[iTam] || 0; val += r[ia] || 0; }); return { lot, tam, val }; };
      const fmtExt = (e) => L.extras.map(([, i, f]) => (f === 'i' ? (e.lot ? e.lot.toLocaleString('pt-BR') : '–') : f === 'n' ? (e.tam ? n2(e.tam) : '–') : (e.tam && e.val ? n2(e.val / e.tam) : '–')));
      const extCc = (ch) => { const r = ext[ch]; return L.extras.map(([, i, f]) => { const v = r ? r[i] : 0; if (!v) return '–'; return f === 'i' ? Number(v).toLocaleString('pt-BR') : n2(v); }); };
      const grupos = (o, todos) => {
        const g = {};
        Object.entries(o).forEach(([ch, x]) => {
          const nome = nomeCc(x.cc), y = g[nome] || (g[nome] = { nome, chs: [], v: {}, filhos: [], aberto: this.lmCc !== 'TODOS' });
          y.chs.push(ch); meses.forEach((m) => { y.v[m] = (y.v[m] || 0) + (x.v[m] || 0); });
          y.filhos.push({ fixas: ['', x.cc || '–', this.lmEmp(x.emp), this.lmPerc(x.emp), this.lmRateio(x.cc)].concat(tem ? extCc(ch) : []), v: x.v });
        });
        return Object.values(g).map((y) => ({ fixas: [y.nome, '', '', '', ''].concat(tem ? fmtExt(somaExt(y.chs, todos ? null : o)) : []), v: y.v, filhos: y.filhos, aberto: y.aberto }));
      };
      const totExt = (o, todos) => (tem ? ['', '', '', ''].concat(fmtExt(somaExt(Object.keys(o), todos ? null : o))) : null);
      const cols = [['Empreendimento', 250], ['Id', 60, 'is-center'], ['Empresa', 170], ['% MLDU', 70, 'is-right'], ['% rateio', 70, 'is-right']].concat(L.extras.map(([n]) => [n + ` (${rotM(ult)})`, 110, 'is-right']));
      const tA = this.lmTot(meses, L.tA), tP = this.lmTot(meses, L.tP), tS = tA && tP ? Object.fromEntries(meses.map((m) => [m, (tA[m] || 0) + (tP[m] || 0)])) : null;
      const nota = 'Clique no empreendimento para abrir os centros de custo.' + (tem ? ` Lotes, área e R$/m² de ${rotM(ult)}; R$/m² = valor do ativo ÷ área, como no Power BI.` : '');
      return this.lmTabela('a', 'Ativo', cols, grupos(A), meses, tA, '', totExt(A)) + this.lmTabela('p', 'Passivo (parte dos parceiros)', cols, grupos(P), meses, tP, '', totExt(P)) + this.lmTabela('s', 'Saldo (ativo + passivo)', cols, grupos(S, true), meses, tS, nota, totExt(S, true));
    },

    /** Disponibilidade: como no Power BI, a empresa é o 1º nível e abre nas contas. */
    lmDisp(meses) {
      const g = {}, t = this.tipo;
      this.D.cx.forEach((r) => {
        if (r[1] !== t || !meses.includes(r[0]) || !this.lmEmpOk(r[2])) return;
        const e = g[r[2]] || (g[r[2]] = { fixas: [this.lmEmp(r[2]), '', '', '', this.lmPerc(r[2])], v: {}, f: {}, aberto: this.emp !== 'TODAS' });
        const ch = r[3] + '|' + r[4] + '|' + r[5], x = e.f[ch] || (e.f[ch] = { fixas: ['', r[3] || '–', r[5] || '–', r[4] || '–', ''], v: {} });
        x.v[r[0]] = (x.v[r[0]] || 0) + (r[6] || 0); e.v[r[0]] = (e.v[r[0]] || 0) + (r[6] || 0);
      });
      const cols = [['Empresa', 220], ['Banco', 110], ['Tipo de conta', 130], ['Conta', 280], ['% MLDU', 70, 'is-right']];
      return this.lmTabela('d', 'Disponibilidade financeira', cols, Object.values(g).map((e) => ({ fixas: e.fixas, v: e.v, filhos: Object.values(e.f), aberto: e.aberto })), meses, this.lmTot(meses, 'A_Disp'),
        'Clique na empresa para abrir as contas. Meses fechados pelo Integra mostram o saldo por conta do Sienge (sem banco e tipo de conta).');
    },

    /** Obras a realizar, como no Power BI: a obra é o 1º nível. "Obras a realizar + Contas a pagar" = obras + contas a pagar do tipo Obras
     *  (total do Power BI); aqui cada obra fica com as contas a pagar dos centros dela (cadastro centro → obra), e as de centros sem obra
     *  ficam em "Sem obra". O Power BI repete o total da empresa em cada obra dela, por isso as linhas dele não somam o total. */
    lmObras(meses) {
      const t = this.tipo, ob = {}, mais = {}, cpTot = {};
      const filtroObra = this.lmObra !== 'TODOS';
      const nomeOb = {}; this.D.ob.forEach((r) => { if (r[4]) nomeOb[String(r[3])] = r[4]; });
      const nomeDe = (o) => (o ? nomeOb[o] || (this.D.cad[o] || [o])[0] || o : 'Sem obra');
      const grp = (o, chave, e) => o[chave] || (o[chave] = { fixas: [nomeDe(chave), chave || '–', e != null ? this.lmEmp(e) : '', e != null ? this.lmPerc(e) : ''], v: {}, f: {}, aberto: filtroObra });
      const soma = (x, m, v) => { x.v[m] = (x.v[m] || 0) + v; };
      this.D.ob.forEach((r) => {
        const obra = String(r[3]);
        if (r[1] !== t || !meses.includes(r[0]) || !this.lmEmpOk(r[2]) || (filtroObra && obra !== String(this.lmObra))) return;
        const g = grp(ob, obra, r[2]), f = g.f[r[2]] || (g.f[r[2]] = { fixas: ['', obra, this.lmEmp(r[2]), this.lmPerc(r[2])], v: {} });
        soma(g, r[0], r[5] || 0); soma(f, r[0], r[5] || 0);
        const h = grp(mais, obra, r[2]), fo = h.f['ob|' + r[2]] || (h.f['ob|' + r[2]] = { fixas: ['Obra a realizar', obra, this.lmEmp(r[2]), this.lmPerc(r[2])], v: {} });
        soma(h, r[0], r[5] || 0); soma(fo, r[0], r[5] || 0);
      });
      const cp = (this.D.cp || []).filter((r) => r[4] === 'Obras');
      cp.forEach((r) => {
        const c = this.D.cad[r[3]], obra = c && c[5] ? String(c[5]) : '';
        if (r[1] !== t || !meses.includes(r[0]) || !this.lmEmpOk(r[2]) || (filtroObra && obra !== String(this.lmObra))) return;
        const h = grp(mais, obra, null), ch = 'cp|' + r[2] + '|' + r[3];
        const f = h.f[ch] || (h.f[ch] = { fixas: ['Contas a pagar · ' + ((c && c[0]) || r[3] || 'empresa'), r[3] || '–', this.lmEmp(r[2]), this.lmPerc(r[2])], v: {} });
        soma(h, r[0], r[5] || 0); soma(f, r[0], r[5] || 0); cpTot[r[0]] = (cpTot[r[0]] || 0) + (r[5] || 0);
      });
      // empresa do grupo: só quando a obra é de uma empresa
      Object.values(mais).forEach((g) => { const es = new Set(Object.values(g.f).map((f) => f.fixas[2])); if (es.size === 1 && !g.fixas[2]) { g.fixas[2] = [...es][0]; g.fixas[3] = Object.values(g.f)[0].fixas[3]; } });
      const lst = (o) => Object.values(o).map((g) => ({ fixas: g.fixas, v: g.v, filhos: Object.values(g.f), aberto: g.aberto }));
      const tO = filtroObra ? null : this.lmTot(meses, 'P_Obras');
      const tOC = tO ? Object.fromEntries(meses.map((m) => [m, tO[m] == null ? null : (tO[m] || 0) + (cpTot[m] || 0)])) : null;
      const cols = [['Obra', 260], ['Id', 70, 'is-center'], ['Empresa', 190], ['% MLDU', 70, 'is-right']];
      return this.lmTabela('o', 'Obras a realizar', cols, lst(ob), meses, tO, 'Clique na obra para abrir.')
        + this.lmTabela('oc', 'Obras a realizar + Contas a pagar', cols, lst(mais), meses, tOC,
          (this.D.cp && this.D.cp.length ? '' : 'A carga em uso não traz o tipo da conta a pagar: suba o "BP histórico" de novo. ')
          + 'Como o total do Power BI: obras a realizar + contas a pagar do tipo Obras. Cada obra fica com as contas a pagar dos centros dela; as de centros sem obra ficam em "Sem obra". (O Power BI repete em cada obra o total da empresa, por isso as linhas dele não somam o total.)');
    },

    lmPagar(meses) {
      const t = this.tipo, o = {}, cp = this.D.cp || [];
      const usa = cp.length ? cp : this.D.cc.filter((r) => r[14]).map((r) => [r[0], r[1], r[2], r[3], 'Sem tipo', r[14]]);
      usa.forEach((r) => {
        if (r[1] !== t || !meses.includes(r[0]) || !this.lmEmpOk(r[2]) || (this.lmCc !== 'TODOS' && r[3] !== this.lmCc)) return;
        const ch = r[4] + '|' + r[2] + '|' + r[3];
        const x = o[ch] || (o[ch] = { fixas: [r[4], r[3] ? (this.D.cad[r[3]] || [r[3]])[0] : 'Empresa (sem centro)', r[3] || '–', this.lmEmp(r[2]), this.lmPerc(r[2]), r[3] ? this.lmRateio(r[3]) : '–'], v: {} });
        x.v[r[0]] = (x.v[r[0]] || 0) + (r[5] || 0);
      });
      // agrupado por tipo, como no Power BI: o tipo é o 1º nível e abre nos empreendimentos
      const tipos = {};
      Object.values(o).forEach((x) => {
        const g = tipos[x.fixas[0]] || (tipos[x.fixas[0]] = { fixas: [x.fixas[0], '', '', '', '', ''], v: {}, filhos: [] });
        g.filhos.push({ fixas: [''].concat(x.fixas.slice(1)), v: x.v });
        meses.forEach((m) => { g.v[m] = (g.v[m] || 0) + (x.v[m] || 0); });
      });
      const cols = [['Tipo', 170], ['Empreendimento', 240], ['Id', 60, 'is-center'], ['Empresa', 170], ['% MLDU', 70, 'is-right'], ['% rateio', 70, 'is-right']];
      return this.lmTabela('c', 'Contas a pagar', cols, Object.values(tipos), meses, this.lmTot(meses, 'P_Pagar'),
        cp.length ? 'Clique no tipo para abrir os empreendimentos. Tipos da tela Contas a Pagar do Power BI. Meses fechados pelo Integra: Distratos, Obras e Aquisição de Áreas pelos títulos em aberto no Sienge; Repasse pelos títulos lançados com vencimento no mês seguinte.' : 'A carga em uso não traz o tipo da conta a pagar: suba o "BP histórico" de novo para ver Distratos, Obras, Repasse e Aquisição de áreas.');
    },
    lmAbrir(k) { const s = this.lmAbertos || (this.lmAbertos = new Set()); if (s.has(k)) s.delete(k); else s.add(k); this.render(); },
    lmAbrirTodos(id, on) { const s = this.lmAbertos || (this.lmAbertos = new Set()); ((this._lmGrupos || {})[id] || []).forEach(([k, inv]) => (on !== inv ? s.add(k) : s.delete(k))); this.render(); },

    /** Uma das 7 telas. */
    abaLinha(k) {
      this._lmTabs = [];
      const meses = this.lmSel();
      let corpo;
      if (k === 'l_disp') corpo = this.lmDisp(meses);
      else if (k === 'l_obras') corpo = this.lmObras(meses);
      else if (k === 'l_pagar') corpo = this.lmPagar(meses);
      else corpo = this.lmPorCc(k, meses);
      this.posRender = () => this.lmBind();
      return this.lmFiltros(k) + corpo;
    },

    lmExcel() {
      if (!window.XLSX || !this._lmTabs) return;
      const wb = XLSX.utils.book_new(), usados = {};
      this._lmTabs.forEach((t) => {
        let n = t.titulo.replace(/[\\/?*[\]:]/g, '').slice(0, 28); if (usados[n]) n = n.slice(0, 25) + ' ' + (++usados[n]); else usados[n] = 1;
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([t.cab].concat(t.linhas)), n);
      });
      XLSX.writeFile(wb, `Balanco - ${LINHAS[this.aba].nome} - ${this.lmAno}.xlsx`);
    }
  });
  Object.keys(LINHAS).forEach((k) => { App['aba_' + k] = function () { return this.abaLinha(k); }; });
})();
