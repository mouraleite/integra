/* Órion › Modelagem Financeira (Fase 1, 07/12/2026).
 * Mostra no Integra a modelagem financeira da Controladoria (pasta 9-MODELAGEM\2027\0+12): um arquivo M_ por empresa, com
 * DFC direto, DRE e Balanço projetados mês a mês até 2055, mais o T_Cadastro (participações).
 * Nada é recalculado: a tela lê os números das abas Parametros, Resumo_Anual e DFC de cada M_ e os mostra como estão.
 * Os únicos cálculos são de leitura (menor saldo de caixa mensal, meses com caixa negativo e somas de anos já anuais).
 * Carga: o administrador escolhe a pasta sincronizada no computador; a tela lê os arquivos e grava uma VERSÃO nova
 * (orion_config/modelagem_versoes + um documento por empresa em orion_modelagem). Versões anteriores ficam guardadas. */
(function () {
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const COL = 'orion_modelagem';

  const App = {
    versoes: null, versoesVer: 0, versaoId: '', dados: {}, ent: '', aba: 'resumo', abertos: {}, unid: 'mil',
    carga: null, lendo: false, gravando: false, erro: '', passo: '', nomeVersao: '',

    root() { return document.getElementById('orion-modelagem-root'); },
    esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); },
    ehAdmin() { return typeof window.isCrmSuperAdmin === 'function' && window.isCrmSuperAdmin(); },
    fc() { return window.OrionBanco; },

    /* ---------- formatação ---------- */
    fv(v) {
      if (v == null || v === '' || !Number.isFinite(Number(v))) return '';
      const d = this.unid === 'mi' ? 1e6 : 1e3;
      const x = Number(v) / d;
      if (Math.abs(x) < (this.unid === 'mi' ? 0.05 : 0.5)) return '–';
      return x.toLocaleString('pt-BR', { minimumFractionDigits: this.unid === 'mi' ? 1 : 0, maximumFractionDigits: this.unid === 'mi' ? 1 : 0 });
    },
    fMi(v) { return 'R$ ' + (Number(v || 0) / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' mi'; },
    fData(v) {
      const d = v instanceof Date ? v : (v ? new Date(v) : null);
      if (!d || isNaN(d)) return String(v || '—');
      return MES[d.getUTCMonth()] + '/' + d.getUTCFullYear();
    },
    rotMes(k) { return MES[Number(k.slice(5, 7)) - 1] + '/' + k.slice(0, 4); },

    /* ---------- versões gravadas ---------- */
    async init() {
      this.render();
      if (this.versoes) return;
      try {
        const r = await window.OrionStore.ler('modelagem_versoes', []);
        this.versoes = r.itens || []; this.versoesVer = r.versao || 0;
        if (!this.versaoId && this.versoes.length) this.versaoId = this.versoes[this.versoes.length - 1].id;
        if (this.versaoId) await this.carregarVersao();
      } catch (e) { this.erro = e.message || String(e); }
      this.render();
    },
    versaoAtual() { return this.carga || (this.versoes || []).find((v) => v.id === this.versaoId) || null; },
    async carregarVersao() {
      const v = (this.versoes || []).find((x) => x.id === this.versaoId);
      if (!v) return;
      this.dados = {}; this.passo = 'Lendo a versão gravada…'; this.render();
      const fc = this.fc();
      for (const e of v.entidades || []) {
        try { const s = await fc.getDoc(fc.doc(fc.db, COL, v.id + '__' + e.chave)); if (s.exists()) this.dados[e.chave] = s.data(); } catch (err) { /* mostra o que leu */ }
      }
      this.passo = '';
      if (this.ent && !this.dados[this.ent]) this.ent = '';
    },
    async setVersao(id) { this.carga = null; this.versaoId = id; await this.carregarVersao(); this.render(); },
    setEnt(k) { this.ent = k; this.abertos = {}; this.render(); },
    setAba(a) { this.aba = a; this.render(); },
    setUnid(u) { this.unid = u; this.render(); },

    /* ---------- leitura dos arquivos ---------- */
    async escolherPasta(input) {
      const arqs = [...(input.files || [])].filter((f) => /\.xlsx$/i.test(f.name) && !/^~\$/.test(f.name));
      const ms = arqs.filter((f) => /^M_.*\.xlsx$/i.test(f.name) && !/[\\/]Old[\\/]/i.test(f.webkitRelativePath || ''));
      const cad = arqs.find((f) => /^T_Cadastro\.xlsx$/i.test(f.name));
      if (!ms.length) { this.erro = 'Não achei arquivos M_*.xlsx na pasta escolhida. Escolha a pasta 0+12.'; this.render(); return; }
      if (typeof XLSX === 'undefined') { this.erro = 'A biblioteca de planilhas não carregou. Recarregue a página.'; this.render(); return; }
      this.lendo = true; this.erro = ''; this.render();
      const carga = { id: 'v' + Date.now(), nome: '', pasta: (ms[0].webkitRelativePath || '').split('/')[0] || '0+12', entidades: [], cadastro: [], lidoEm: new Date().toISOString() };
      const dados = {};
      try {
        if (cad) { this.passo = 'Lendo T_Cadastro…'; this.render(); carga.cadastro = this.lerCadastro(await this.abrir(cad, ['CADASTRO'])); }
        for (let i = 0; i < ms.length; i++) {
          this.passo = `Lendo ${ms[i].name} (${i + 1} de ${ms.length})…`; this.render();
          const wb = await this.abrir(ms[i], ['Parametros', 'Resumo_Anual', 'DFC', 'Carteira']);
          const d = this.lerModelo(wb, ms[i].name);
          dados[d.chave] = d;
          carga.entidades.push({ chave: d.chave, nome: d.nome, arquivo: ms[i].name, atualizadoAte: d.params['Atualizado ate (ultimo mes realizado)'] || '', modificado: new Date(ms[i].lastModified).toISOString() });
        }
      } catch (e) { this.erro = 'Não foi possível ler a pasta: ' + (e.message || e); }
      this.lendo = false; this.passo = '';
      if (carga.entidades.length) {
        this.carga = carga; this.dados = dados; this.ent = '';
        const hoje = new Date();
        this.nomeVersao = `${carga.pasta} – ${String(hoje.getDate()).padStart(2, '0')}/${String(hoje.getMonth() + 1).padStart(2, '0')}/${hoje.getFullYear()}`;
      }
      input.value = '';
      this.render();
    },
    abrir(file, abas) {
      return new Promise((ok, falha) => {
        const fr = new FileReader();
        fr.onerror = () => falha(new Error('não abriu ' + file.name));
        fr.onload = () => { try { ok(XLSX.read(new Uint8Array(fr.result), { type: 'array', sheets: abas, cellDates: true, cellFormula: false, cellStyles: false })); } catch (e) { falha(e); } };
        fr.readAsArrayBuffer(file);
      });
    },
    linhas(wb, aba) { const ws = wb.Sheets[aba]; return ws ? XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null }) : []; },
    num(v) { const n = Number(v); return v == null || v === '' || !Number.isFinite(n) ? null : Math.round(n); },
    lerCadastro(wb) {
      const L = this.linhas(wb, 'CADASTRO');
      const h = L.findIndex((r) => r && r[0] === 'Nivel');
      if (h < 0) return [];
      return L.slice(h + 1).filter((r) => r && r[1]).map((r) => ({ nivel: r[0], entidade: String(r[1]), empresa: r[2] || '', mae: r[5] || '', direto: r[6], efetivo: r[7], status: r[8] || '', atualizado: r[9] instanceof Date ? r[9].toISOString() : r[9] || '', situacao: r[11] || '', obs: r[12] || '' }));
    },
    lerModelo(wb, arquivo) {
      const P = {};
      this.linhas(wb, 'Parametros').forEach((r) => { if (r && r[1] && typeof r[1] === 'string' && r[2] != null) P[r[1].trim()] = r[2] instanceof Date ? r[2].toISOString() : r[2]; });
      const nome = String(P.Entidade || arquivo.replace(/^M_|\.xlsx$/gi, ''));
      const chave = String(P['Chave do modelo'] || arquivo.replace(/^M_|\.xlsx$/gi, '')).toUpperCase();
      // Resumo_Anual: três quadros (DFC = soma do ano; BP = saldo do último mês; DRE = soma do ano)
      const R = this.linhas(wb, 'Resumo_Anual');
      const quadros = {};
      let atual = null;
      R.forEach((r) => {
        const a = r && r[0] != null ? String(r[0]) : '';
        if (/^FLUXO DE CAIXA/i.test(a)) { atual = quadros.dfc = { anos: [], linhas: [] }; return; }
        if (/^BALANCO/i.test(a)) { atual = quadros.bp = { anos: [], linhas: [] }; return; }
        if (/^DRE/i.test(a)) { atual = quadros.dre = { anos: [], linhas: [] }; return; }
        if (!atual || !a) return;
        if (a === 'Ano') { atual.anos = r.slice(3).filter((x) => x != null && x !== '').map(Number); return; }
        if (/^Meses somados|^Saldo do mes/i.test(a)) { if (/^Meses/.test(a)) atual.meses = r.slice(3, 3 + atual.anos.length).map((x) => Number(x) || 0); return; }
        const niv = (a.match(/^ */) || [''])[0].length;
        atual.linhas.push({ n: a.trim(), c: r[1] != null ? String(r[1]) : '', niv, v: r.slice(3, 3 + atual.anos.length).map((x) => this.num(x)) });
      });
      // DFC mensal: só as linhas de grupo (sem o detalhe por plano) e os saldos de caixa
      const D = this.linhas(wb, 'DFC');
      const iMes = D.findIndex((r) => r && r[0] === 'Mes');
      const mensal = { meses: [], linhas: [] };
      if (iMes >= 0) {
        const cab = D[iMes].slice(3);
        const n = cab.findIndex((x) => !(x instanceof Date || typeof x === 'number'));
        const datas = cab.slice(0, n < 0 ? cab.length : n);
        mensal.meses = datas.map((x) => { const d = x instanceof Date ? x : new Date(Math.round((x - 25569) * 864e5)); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0'); });
        D.slice(iMes + 1).forEach((r) => {
          const a = r && r[0] != null ? String(r[0]) : '';
          if (!a) return;
          const niv = (a.match(/^ */) || [''])[0].length;
          if (niv >= 6 && !/^Saldo/i.test(a.trim())) return;
          mensal.linhas.push({ n: a.trim(), c: r[1] != null ? String(r[1]) : '', niv, v: r.slice(3, 3 + mensal.meses.length).map((x) => this.num(x)) });
        });
      }
      return { chave, nome, arquivo, params: P, anual: quadros, mensal, carteira: this.lerCarteira(wb) };
    },
    /** Aba Carteira do M_: quadro 1 (100% dos contratos) somado por ano. */
    lerCarteira(wb) {
      const L = this.linhas(wb, 'Carteira');
      const iMes = L.findIndex((r) => r && r[0] === 'Mês');
      const iQ = L.findIndex((r) => r && /^QUADRO 1/i.test(String(r[0] || '')));
      if (iMes < 0 || iQ < 0) return null;
      const anos = L[iMes].slice(3).map((x) => (x instanceof Date ? x.getUTCFullYear() : typeof x === 'number' ? new Date(Math.round((x - 25569) * 864e5)).getUTCFullYear() : null));
      const out = { anos: {} };
      [['amort', /^Amortiza/i], ['cor', /^Corre/i], ['jur', /^Juros/i], ['tot', /^Total receb/i]].forEach(([k, re]) => {
        const r = L.slice(iQ + 1, iQ + 6).find((x) => x && re.test(String(x[0] || '').trim()));
        if (!r) return;
        r.slice(3).forEach((v, j) => { const a = anos[j]; if (!a || typeof v !== 'number') return; const o = out.anos[a] || (out.anos[a] = { amort: 0, cor: 0, jur: 0, tot: 0 }); o[k] += v; });
      });
      Object.values(out.anos).forEach((o) => Object.keys(o).forEach((k) => { o[k] = Math.round(o[k]); }));
      return Object.keys(out.anos).length ? out : null;
    },

    async gravar() {
      if (!this.carga || this.gravando) return;
      if (!this.ehAdmin()) { this.erro = 'Só administrador grava versões da modelagem.'; this.render(); return; }
      this.gravando = true; this.erro = ''; this.render();
      const fc = this.fc(), v = Object.assign({}, this.carga, { nome: (this.nomeVersao || this.carga.pasta).trim(), gravadoEm: new Date().toISOString(), gravadoPor: window.OrionStore.usuario() });
      try {
        for (const e of v.entidades) { this.passo = `Gravando ${e.nome}…`; this.render(); await fc.setDoc(fc.doc(fc.db, COL, v.id + '__' + e.chave), this.dados[e.chave]); }
        const r = await window.OrionStore.ler('modelagem_versoes', []);
        const lista = (r.itens || []).concat([v]);
        this.versoesVer = await window.OrionStore.gravar('modelagem_versoes', lista, r.versao || 0);
        this.versoes = lista; this.versaoId = v.id; this.carga = null;
      } catch (e) { this.erro = 'Não foi possível gravar: ' + (e.message || e); }
      this.gravando = false; this.passo = ''; this.render();
    },
    descartarCarga() { this.carga = null; this.dados = {}; if (this.versaoId) this.carregarVersao().then(() => this.render()); else this.render(); },

    /* ---------- leituras dos números ---------- */
    linha(q, re) { return q ? q.linhas.find((l) => re.test(l.n)) : null; },
    caixaMensal(d) {
      const l = d && d.mensal && this.linha(d.mensal, /^Saldo final de caixa/i);
      return l ? d.mensal.meses.map((k, i) => ({ k, v: l.v[i] })).filter((x) => x.v != null) : [];
    },
    indicadores(d) {
      const cx = this.caixaMensal(d), ini = String((d.params || {})['Atualizado ate (ultimo mes realizado)'] || '').slice(0, 7);
      const proj = cx.filter((x) => !ini || x.k > ini);
      let menor = null; proj.forEach((x) => { if (!menor || x.v < menor.v) menor = x; });
      const neg = proj.filter((x) => x.v < 0);
      const dre = d.anual && d.anual.dre, ll = this.linha(dre, /^LUCRO LIQUIDO DO ANO/i);
      const soma = (a, b) => (ll ? dre.anos.reduce((s, ano, i) => s + (ano >= a && ano <= b ? ll.v[i] || 0 : 0), 0) : null);
      const fim = (ano) => { const x = cx.find((y) => y.k === ano + '-12'); return x ? x.v : null; };
      return { menor, neg: neg.length, negDe: neg[0] ? neg[0].k : '', negAte: neg.length ? neg[neg.length - 1].k : '', ll2835: soma(2028, 2035), cx27: fim(2027), cx30: fim(2030), cx35: fim(2035), cx };
    },

    /* ---------- tela ---------- */
    render() {
      const el = this.root();
      if (!el) return;
      const v = this.versaoAtual();
      const ents = v ? v.entidades || [] : [];
      const opV = (this.versoes || []).slice().reverse().map((x) => `<option value="${this.esc(x.id)}" ${x.id === this.versaoId && !this.carga ? 'selected' : ''}>${this.esc(x.nome)}</option>`).join('');
      const opE = ['<option value="">Visão geral (todas as empresas)</option>'].concat(ents.map((e) => `<option value="${this.esc(e.chave)}" ${e.chave === this.ent ? 'selected' : ''}>${this.esc(e.nome)}</option>`)).join('');
      const abas = [['resumo', 'Resumo'], ['dfc', 'DFC'], ['dre', 'DRE'], ['bp', 'Balanço'], ['integra', 'Integra × modelo'], ['carteira', 'Carteira de recebíveis'], ['viab', 'Vendas novas'], ['caixa', 'Caixa projetado'], ['cen', 'Cenários de lançamento'], ['real', 'Realizado (balancete)'], ['premissas', 'Premissas e checks']];
      const barra = `<div class="mf-barra">
        <label>Versão<select class="idx-select" onchange="OrionModelagemApp.setVersao(this.value)" ${this.carga ? 'disabled' : ''}>${this.carga ? '<option>Carga nova (não gravada)</option>' : opV || '<option>Nenhuma versão gravada</option>'}</select></label>
        ${window.MlSelectUnico && ents.length
          ? MlSelectUnico.html({ id: 'mf-ent', label: 'Empresa', items: ents.map((e) => ({ id: e.chave, label: e.nome })), selectedId: this.ent || '', todos: { id: '', label: 'Visão geral (todas as empresas)' }, semId: true, largura: '300px', placeholder: 'Digite o nome ou escolha na lista...' })
          : `<label>Empresa<select class="idx-select" onchange="OrionModelagemApp.setEnt(this.value)" ${ents.length ? '' : 'disabled'}>${opE}</select></label>`}
        <label>Valores em<select class="idx-select" onchange="OrionModelagemApp.setUnid(this.value)"><option value="mil" ${this.unid === 'mil' ? 'selected' : ''}>R$ mil</option><option value="mi" ${this.unid === 'mi' ? 'selected' : ''}>R$ milhões</option></select></label>
        <span class="mf-gap"></span>
        ${this.ehAdmin() ? `<label class="btn btn-secondary mf-btn"><i data-lucide="folder-open"></i> Carregar pasta 0+12<input type="file" webkitdirectory directory multiple hidden onchange="OrionModelagemApp.escolherPasta(this)"></label>` : ''}
      </div>`;
      const aviso = this.carga ? `<div class="mf-aviso"><b>Carga nova lida da pasta "${this.esc(this.carga.pasta)}"</b> (${this.carga.entidades.length} empresas). Confira e grave como versão.
        <input class="idx-input" style="width:280px;height:36px" value="${this.esc(this.nomeVersao)}" oninput="OrionModelagemApp.nomeVersao=this.value">
        <button type="button" class="btn btn-primary" ${this.gravando ? 'disabled' : ''} onclick="OrionModelagemApp.gravar()">${this.gravando ? 'Gravando…' : 'Gravar versão'}</button>
        <button type="button" class="btn btn-secondary" onclick="OrionModelagemApp.descartarCarga()">Descartar</button></div>` : '';
      const estado = this.lendo || this.passo ? `<div class="mf-card"><p><b>${this.esc(this.passo || 'Lendo…')}</b></p></div>` : this.erro ? `<div class="mf-card mf-erro">${this.esc(this.erro)}</div>` : '';
      let corpo = '';
      if (!this.lendo && v && Object.keys(this.dados).length) {
        const d = this.ent ? this.dados[this.ent] : null;
        corpo = `<div class="ml-tabs mf-abas">${abas.map(([k, t]) => `<button type="button" class="ml-tab ${this.aba === k ? 'is-active' : ''}" onclick="OrionModelagemApp.setAba('${k}')">${t}</button>`).join('')}</div>`
          + (this.aba === 'integra' ? this.htmlIntegra(v, d) : this.aba === 'carteira' ? this.htmlCarteira(v, d) : this.aba === 'viab' && this.htmlViab ? this.htmlViab(v, d) : this.aba === 'caixa' && this.htmlCaixa ? this.htmlCaixa(v, d) : this.aba === 'cen' && this.htmlCenarios ? this.htmlCenarios(v, d) : this.aba === 'real' && this.htmlReal ? this.htmlReal(v, d) : !d ? (this.aba === 'resumo' ? this.htmlGeral(v) : this.aba === 'premissas' ? this.htmlGeralCadastro(v) : this.htmlGeralQuadro(v, this.aba)) : this.aba === 'resumo' ? this.htmlResumo(d) : this.aba === 'premissas' ? this.htmlPremissas(d, v) : this.htmlQuadro(d, this.aba));
      } else if (!this.lendo && !this.passo && !this.carga && this.versoes && !this.versoes.length) {
        corpo = `<div class="mf-card"><p>Nenhuma versão da modelagem gravada ainda.${this.ehAdmin() ? ' Clique em <b>Carregar pasta 0+12</b> e escolha a pasta <i>Time Controladoria - Documentos › 9-MODELAGEM › 2027 › 0+12</i> sincronizada no seu computador.' : ' Peça a um administrador para carregar a pasta da modelagem.'}</p></div>`;
      }
      el.innerHTML = `<div class="mf">
        <div class="mf-head"><div><h2>Modelagem Financeira</h2><p>Projeção plurianual por empresa até 2055. Resumo, DFC, DRE, Balanço, Caixa projetado e Cenários são calculados pelo Integra (Sienge, DFC gerencial, carteira e viabilidades). Premissas e checks mostra a foto dos arquivos M_ carregados.</p></div></div>
        ${barra}${aviso}${estado}${corpo}</div>`;
      if (window.lucide) window.lucide.createIcons();
      if (window.MlSelectUnico && document.getElementById('mf-ent')) MlSelectUnico.bind('mf-ent', { onSelect: (id) => this.setEnt(id) });
    },

    htmlGeral(v) {
      const linhas = (v.entidades || []).map((e) => {
        const d = this.dados[e.chave]; if (!d) return '';
        const I = this.indicadores(d), P = d.params || {};
        const cad = (v.cadastro || []).find((c) => c.entidade === d.nome);
        return `<tr onclick="OrionModelagemApp.setEnt('${this.esc(e.chave)}')" style="cursor:pointer"><td class="l"><b>${this.esc(d.nome)}</b></td>
          <td>${this.fData(P['Atualizado ate (ultimo mes realizado)'])}</td><td>${cad && cad.efetivo != null && cad.efetivo !== '' ? (Number(cad.efetivo) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%' : '—'}</td>
          <td>${this.fv(I.cx27)}</td><td>${this.fv(I.cx30)}</td><td>${this.fv(I.cx35)}</td>
          <td class="${I.menor && I.menor.v < 0 ? 'mf-neg' : ''}">${I.menor ? this.fv(I.menor.v) + ' <small>' + this.rotMes(I.menor.k) + '</small>' : '—'}</td>
          <td>${I.neg || '—'}</td><td>${this.fv(I.ll2835)}</td><td>${this.esc(P['Situacao dos checks'] || '—')}</td></tr>`;
      }).join('');
      return `<div class="mf-card"><h3>Visão geral das empresas</h3><p>Clique numa empresa para abrir. Caixa = saldo final de caixa no fim do ano; menor caixa e meses negativos só nos meses projetados (depois do realizado). Valores em ${this.unid === 'mi' ? 'R$ milhões' : 'R$ mil'}, 100% de cada empresa (sem aplicar a participação).</p>
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Empresa</th><th>Realizado até</th><th>% efetivo ML</th><th>Caixa dez/27</th><th>Caixa dez/30</th><th>Caixa dez/35</th><th>Menor caixa</th><th>Meses c/ caixa negativo</th><th>Lucro líquido 2028–35</th><th>Checks</th></tr></thead><tbody>${linhas}</tbody></table></div></div>`;
    },

    /** Visão geral nas abas DFC / DRE / Balanço: as linhas principais de cada empresa, ano a ano (100% de cada empresa). */
    htmlGeralQuadro(v, k) {
      const LIN = {
        dfc: [[/^06 GCO/, 'Geração de caixa operacional'], [/^11 DIVIDENDOS/, 'Dividendos e aportes'], [/^12 VARIACAO/, 'Variação de caixa'], [/^Saldo final de caixa/, 'Saldo final de caixa']],
        dre: [[/^RECEITA LIQUIDA/, 'Receita líquida'], [/^LUCRO BRUTO/, 'Lucro bruto'], [/^LUCRO LIQUIDO DO ANO/, 'Lucro líquido']],
        bp: [[/^ATIVO$/, 'Ativo total'], [/^PASSIVO$/, 'Passivo'], [/^PATRIMONIO LIQUIDO/, 'Patrimônio líquido']]
      }[k];
      const ents = (v.entidades || []).filter((e) => this.dados[e.chave]);
      const anos = [...new Set(ents.flatMap((e) => ((this.dados[e.chave].anual || {})[k] || {}).anos || []))].sort((a, b) => a - b);
      const blocos = LIN.map(([re, tit]) => {
        const linhas = ents.map((e) => {
          const q = (this.dados[e.chave].anual || {})[k]; const l = this.linha(q, re);
          return `<tr onclick="OrionModelagemApp.setEnt('${this.esc(e.chave)}')" style="cursor:pointer"><td class="l">${this.esc(e.nome)}</td>${anos.map((a) => { const i = q ? q.anos.indexOf(a) : -1; const x = l && i >= 0 ? l.v[i] : null; return `<td class="${x < 0 ? 'mf-neg' : ''}">${this.fv(x)}</td>`; }).join('')}</tr>`;
        }).join('');
        return `<tr class="mf-forte"><td class="l" colspan="${anos.length + 1}">${tit}</td></tr>${linhas}`;
      }).join('');
      const tit = { dfc: 'Fluxo de caixa por empresa', dre: 'DRE por empresa', bp: 'Balanço por empresa (saldo de dezembro)' }[k];
      return `<div class="mf-card"><h3>${tit}</h3><p>Linhas principais de cada empresa, 100% de cada uma (sem aplicar participação e sem somar empresas, para não contar duas vezes os dividendos entre elas). Clique numa empresa para abrir o quadro completo. Valores em ${this.unid === 'mi' ? 'R$ milhões' : 'R$ mil'}.</p>
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Empresa</th>${anos.map((a) => `<th>${a}</th>`).join('')}</tr></thead><tbody>${blocos}</tbody></table></div></div>`;
    },
    htmlGeralCadastro(v) {
      const pc = (x) => (x == null || x === '' ? '—' : (Number(x) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%');
      const linhas = (v.cadastro || []).map((c) => `<tr><td>${this.esc(c.nivel)}</td><td class="l"><b>${this.esc(c.entidade)}</b></td><td class="l">${this.esc(c.empresa)}</td><td class="l">${this.esc(c.mae || '—')}</td><td>${pc(c.direto)}</td><td>${pc(c.efetivo)}</td><td class="l">${this.esc(c.status || '—')}</td><td class="l">${this.esc(c.situacao || '')}</td><td class="l">${this.esc(c.obs)}</td></tr>`).join('');
      const ents = (v.entidades || []).map((e) => { const P = (this.dados[e.chave] || {}).params || {}; return `<tr><td class="l"><b>${this.esc(e.nome)}</b></td><td class="l">${this.esc(e.arquivo)}</td><td>${this.fData(P['Atualizado ate (ultimo mes realizado)'])}</td><td>${this.fData(P['DFC direto (caixa) ate'])}</td><td class="l">${this.esc(P['Situacao dos checks'] || '—')}</td><td>${P['Alertas (caixa negativo)'] != null ? this.esc(P['Alertas (caixa negativo)']) : '—'}</td></tr>`; }).join('');
      return `<div class="mf-card"><h3>Arquivos desta versão</h3><p>${this.esc(v.nome || '')}${v.gravadoEm ? ' · gravada em ' + new Date(v.gravadoEm).toLocaleString('pt-BR') + (v.gravadoPor ? ' por ' + this.esc(v.gravadoPor) : '') : ''}</p>
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Empresa</th><th class="l">Arquivo</th><th>Realizado até</th><th>DFC até</th><th class="l">Checks</th><th>Alertas (caixa negativo)</th></tr></thead><tbody>${ents}</tbody></table></div></div>
        <div class="mf-card"><h3>Participações (T_Cadastro)</h3><p>% efetivo da Moura Leite = % direto × % efetivo da empresa-mãe. Linhas "a confirmar" ainda não validadas no arquivo.</p>
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th>Nível</th><th class="l">Entidade</th><th class="l">Empresa (sistema)</th><th class="l">Mãe</th><th>% direto</th><th>% efetivo ML</th><th class="l">Status</th><th class="l">Carga</th><th class="l">Observações</th></tr></thead><tbody>${linhas || '<tr><td colspan="9">Sem T_Cadastro nesta versão.</td></tr>'}</tbody></table></div></div>`;
    },

    /* ---------- Fase 2: o DFC do Integra ao lado do DFC do modelo ---------- */
    /** Código da empresa no Sienge para a entidade do modelo (T_Cadastro, coluna "Codigo empresa (sistema)": "36 - SPE ..."). */
    empresaSienge(v, d) {
      const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
      const cod = (c) => { const m = c && /^\s*(\d+)\s*-/.exec(String(c.empresa || '')); return m ? m[1] : ''; };
      const cads = (v.cadastro || []).filter((c) => cod(c));
      const exato = cads.find((x) => x.entidade === d.nome);
      if (exato) return cod(exato);
      // sem o mesmo nome: a empresa do Sienge (coluna "Codigo empresa") com mais palavras do nome da entidade do modelo
      const pal = norm(d.nome).split(' ').filter((w) => w.length > 3 && ['EMPREENDIMENTO', 'EMPREENDIMENTOS', 'IMOBILIARIO', 'IMOBILIARIOS', 'PARTICIPACOES', 'EMPREENDEDORA'].indexOf(w) < 0);
      let melhor = null, pts = 0;
      cads.forEach((c) => { const alvo = ' ' + norm(c.empresa) + ' ' + norm(c.entidade) + ' '; const n = pal.reduce((t, w, i) => t + (alvo.indexOf(' ' + w + ' ') >= 0 ? (i === 0 ? 2 : 1) : 0), 0); if (n > pts) { pts = n; melhor = c; } });
      return melhor && pts >= 2 ? cod(melhor) : ''; // a 1ª palavra do nome vale 2 (MLES, ARACARI…); as outras, 1
    },
    /** DFC do Integra por empresa, grupo e mês (centavos, sinal da DFC), com a mesma leitura do DFC gerencial:
     *  realizado nos meses fechados (Fechamento de meses); depois, o forecast vigente e, sem forecast, o orçamento. */
    async carregarIntegra(ano) {
      this.integra = this.integra || {};
      if (this.integra[ano] && (this.integra[ano].pronto || this.integra[ano].lendo)) return;
      this.integra[ano] = { lendo: true };
      this.render();
      try {
        if (typeof window.crmCarregarGrupoSobDemanda === 'function') await window.crmCarregarGrupoSobDemanda('orcamento');
        if (!window.OrionDfcBase) throw new Error('O motor do DFC gerencial não carregou.');
        const E = window.OrionDfcBase.criar('__mf' + ano, '__mf_nada');
        E.render = () => {};
        E.ano = String(ano);
        await E.carregarBase();
        if (E.anos().indexOf(Number(ano)) < 0) { this.integra[ano] = { pronto: true, vazio: true }; this.render(); return; }
        await E.calcular();
        if (E.erro) throw new Error(E.erro);
        const { porId } = E.grupos();
        const corte = E.C().corteForecast(E.fechamento, String(ano));
        const porEmp = {}, porCc = {}, nomes = {};
        Object.values(porId).forEach((g) => { const n = String(g.name || g.nome || ''), c = n.split(' ')[0]; if (c && !nomes[c]) nomes[c] = n.slice(c.length).trim(); });
        E.folhas(true).forEach((f) => {
          const g = porId[f.gid]; if (!g) return;
          const cod = String(g.name || g.nome || '').split(' ')[0];
          const temFc = f.fc.some((x) => x);
          const o = porEmp[f.emp] || (porEmp[f.emp] = {});
          const s = o[cod] || (o[cod] = { real: 0, proj: 0, m: new Array(12).fill(0) });
          for (let i = 0; i < 12; i++) {
            const v = i < corte ? f.real[i] : temFc ? f.fc[i] : f.orc[i];
            s.m[i] += v; if (i < corte) s.real += v; else s.proj += v;
            // por centro só a obra (04.03 e 05.11): avanço da obra na DRE e no Balanço (22/12/2026)
            if (v && (cod === '04.03' || cod === '05.11')) { const c = porCc[f.cc] || (porCc[f.cc] = {}); (c[cod] || (c[cod] = new Array(12).fill(0)))[i] += v; }
          }
        });
        this.integra[ano] = { pronto: true, corte, porEmp, porCc, nomes, versaoFc: E.versaoAtual() };
      } catch (e) { this.integra[ano] = { pronto: true, erro: e.message || String(e) }; }
      this.render();
    },
    /** Soma dos grupos do Integra para um código do DFC (01, 01.01, 03 = 04 + 05, 06 = 01 + 02 + 03, 08, 10, 12). */
    somaIntegra(o, cod) {
      if (!o) return 0;
      const filhos = (p) => Object.keys(o).filter((k) => k.indexOf(p + '.') === 0).reduce((s, k) => s + o[k].real + o[k].proj, 0) + (o[p] ? o[p].real + o[p].proj : 0);
      const F = { '03': ['04', '05'], '06': ['01', '02', '04', '05'], '08': ['01', '02', '04', '05', '07'], '10': ['01', '02', '04', '05', '07', '09'], '12': ['01', '02', '04', '05', '07', '09', '11'] };
      if (F[cod]) return F[cod].reduce((s, k) => s + filhos(k), 0);
      return filhos(cod);
    },
    /** Mesma soma de somaIntegra, mês a mês (12 posições, reais). */
    somaIntegraM(o, cod) {
      const z = new Array(12).fill(0);
      if (!o) return z;
      const add = (k) => { const x = o[k]; if (x) x.m.forEach((y, i) => { z[i] += y / 100; }); };
      const filhos = (p) => { Object.keys(o).filter((k) => k.indexOf(p + '.') === 0).forEach(add); add(p); };
      const F = { '03': ['04', '05'], '06': ['01', '02', '04', '05'], '08': ['01', '02', '04', '05', '07'], '10': ['01', '02', '04', '05', '07', '09'], '12': ['01', '02', '04', '05', '07', '09', '11'] };
      (F[cod] || [cod]).forEach(filhos);
      return z;
    },
    setIntMensal(a) { this.intMensal = a ? Number(a) : 0; this.render(); },
    htmlIntegraMensal(d, emp, ano, st) {
      const MES2 = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
      const M = d.mensal || { meses: [], linhas: [] };
      const idx = MES2.map((_, i) => M.meses.indexOf(ano + '-' + String(i + 1).padStart(2, '0')));
      const o = st.porEmp ? st.porEmp[emp] : null;
      const rows = M.linhas.filter((l) => /^\d{2}(\.\d{2})?\s/.test(l.n) && l.niv < 6).map((l) => {
        const cod = l.n.split(' ')[0];
        const mod = idx.map((k) => (k >= 0 ? l.v[k] || 0 : 0)), int = this.somaIntegraM(o, cod);
        const td = (arr, cls) => arr.map((x) => `<td class="${cls ? cls(x) : ''}">${this.fv(x)}</td>`).join('');
        const df = int.map((x, i) => x - mod[i]);
        const forte = l.niv === 0 ? 'mf-forte' : '';
        return `<tr class="${forte}"><td class="l" rowspan="3" style="padding-left:${8 + l.niv * 4}px">${this.esc(l.n)}</td><td class="l">Modelo</td>${td(mod)}<td><b>${this.fv(mod.reduce((a, b) => a + b, 0))}</b></td></tr>
          <tr class="${forte}"><td class="l">Integra</td>${td(int)}<td><b>${this.fv(int.reduce((a, b) => a + b, 0))}</b></td></tr>
          <tr class="${forte}"><td class="l">Diferença</td>${df.map((x, i) => `<td class="${Math.abs(x) > 10000 && Math.abs(x) > Math.abs(mod[i]) * 0.05 ? 'mf-dif' : ''}">${this.fv(x)}</td>`).join('')}<td>${this.fv(df.reduce((a, b) => a + b, 0))}</td></tr>`;
      }).join('');
      const corte = st.corte || 0;
      return `<div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Grupo do DFC</th><th class="l"></th>${MES2.map((m, i) => `<th>${m}/${String(ano).slice(2)}${i < corte ? ' <small>real</small>' : ''}</th>`).join('')}<th>Ano</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    },
    htmlIntegra(v, d) {
      const anos = [2026, 2027];
      anos.forEach((a) => { if (!this.integra || !this.integra[a]) this.carregarIntegra(a); });
      const st = anos.map((a) => (this.integra || {})[a] || {});
      if (st.some((x) => x.lendo || !x.pronto)) return `<div class="mf-card"><p><b>Lendo o DFC do Integra (realizado, forecast e orçamento de ${anos.join(' e ')})… leva cerca de 1 minuto.</b></p></div>`;
      const erros = st.filter((x) => x.erro).map((x) => x.erro);
      const nota = `<p>DFC do Integra com a mesma leitura do DFC gerencial: realizado (caixa e bancos) nos meses fechados${st[0].corte ? ' de 2026 (até ' + ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][st[0].corte - 1] + ')' : ''}; depois, o forecast vigente${st[0].versaoFc ? ' (' + this.esc(st[0].versaoFc) + ')' : ''} e, onde não há forecast, o orçamento. Só os centros de custo e planos que estão no orçamento ou no forecast. 100% da empresa. Valores em ${this.unid === 'mi' ? 'R$ milhões' : 'R$ mil'}. Em amarelo, diferença acima de 5% e de R$ 10 mil.</p>`;
      if (!d) {
        const linhas = (v.entidades || []).map((e) => {
          const dd = this.dados[e.chave]; if (!dd) return '';
          const emp = this.empresaSienge(v, dd);
          const cel = (a, i, cod) => { const q = dd.anual.dfc, l = q && q.linhas.find((x) => x.n.split(' ')[0] === cod), k = q ? q.anos.indexOf(a) : -1; const mod = l && k >= 0 ? l.v[k] || 0 : 0; const o = emp && st[i].porEmp ? st[i].porEmp[emp] : null; const int = o ? this.somaIntegra(o, cod) / 100 : null; return [mod, int]; };
          const tds = anos.map((a, i) => { const [m, n] = cel(a, i, '12'); const [g, h] = cel(a, i, '06'); const df = n == null ? null : n - m; return `<td>${this.fv(g)}</td><td>${n == null ? '—' : this.fv(h)}</td><td>${this.fv(m)}</td><td>${n == null ? '—' : this.fv(n)}</td><td class="${df != null && Math.abs(df) > 10000 && Math.abs(df) > Math.abs(m) * 0.05 ? 'mf-dif' : ''}">${df == null ? '—' : this.fv(df)}</td>`; }).join('');
          return `<tr onclick="OrionModelagemApp.setEnt('${this.esc(e.chave)}')" style="cursor:pointer"><td class="l"><b>${this.esc(dd.nome)}</b></td><td>${emp || '<span title="Sem código de empresa no T_Cadastro">—</span>'}</td>${tds}</tr>`;
        }).join('');
        return `<div class="mf-card"><h3>DFC do Integra × DFC do modelo, por empresa</h3>${nota}${erros.length ? `<p class="mf-erro">${this.esc(erros.join(' · '))}</p>` : ''}
          <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l" rowspan="2">Empresa</th><th rowspan="2">Cód. Sienge</th>${anos.map((a) => `<th colspan="5" class="mfp-lado">${a}</th>`).join('')}</tr>
          <tr>${anos.map(() => '<th>GCO modelo</th><th>GCO Integra</th><th>Variação de caixa modelo</th><th>Variação de caixa Integra</th><th>Diferença</th>').join('')}</tr></thead><tbody>${linhas}</tbody></table></div></div>`;
      }
      const emp = this.empresaSienge(v, d);
      if (!emp) return `<div class="mf-card"><p>Esta entidade não tem código de empresa do Sienge no T_Cadastro, então não há DFC do Integra para comparar.</p></div>`;
      const q = d.anual.dfc;
      const rows = (q ? q.linhas : []).filter((l) => /^\d{2}(\.\d{2})?\s/.test(l.n) && l.niv < 6).map((l) => {
        const cod = l.n.split(' ')[0];
        const tds = anos.map((a, i) => {
          const k = q.anos.indexOf(a), m = k >= 0 ? l.v[k] || 0 : 0;
          const o = st[i].porEmp ? st[i].porEmp[emp] : null;
          const n = o ? this.somaIntegra(o, cod) / 100 : 0, df = n - m;
          const alerta = Math.abs(df) > 10000 && Math.abs(df) > Math.abs(m) * 0.05;
          return `<td>${this.fv(m)}</td><td>${this.fv(n)}</td><td class="${alerta ? 'mf-dif' : ''}">${this.fv(df)}</td>`;
        }).join('');
        return `<tr class="${l.niv === 0 ? 'mf-forte' : ''}"><td class="l" style="padding-left:${8 + l.niv * 4}px">${this.esc(l.n)}</td>${tds}</tr>`;
      }).join('');
      const semDados = st.every((x) => !x.porEmp || !x.porEmp[emp]);
      const vis = `<p><label style="display:inline-flex;gap:8px;align-items:center;font-size:.8rem;font-weight:700;color:#64748b">Ver<select class="idx-select" style="height:36px" onchange="OrionModelagemApp.setIntMensal(this.value)"><option value="">Por ano (${anos.join(' e ')})</option>${anos.map((a) => `<option value="${a}" ${this.intMensal === a ? 'selected' : ''}>Mês a mês ${a}</option>`).join('')}</select></label></p>`;
      if (this.intMensal && anos.indexOf(this.intMensal) >= 0) return `<div class="mf-card"><h3>${this.esc(d.nome)} — DFC do Integra × DFC do modelo, mês a mês ${this.intMensal}</h3>${nota}${vis}${this.htmlIntegraMensal(d, emp, this.intMensal, st[anos.indexOf(this.intMensal)])}</div>`;
      return `<div class="mf-card"><h3>${this.esc(d.nome)} — DFC do Integra × DFC do modelo</h3>${nota}${vis}${semDados ? '<p class="mf-erro">O Integra não tem orçamento, forecast nem realizado desta empresa (código ' + this.esc(emp) + ') nos centros de custo do orçamento.</p>' : ''}
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l" rowspan="2">Grupo do DFC</th>${anos.map((a) => `<th colspan="3" class="mfp-lado">${a}</th>`).join('')}</tr><tr>${anos.map(() => '<th>Modelo</th><th>Integra</th><th>Diferença</th>').join('')}</tr></thead><tbody>${rows}</tbody></table></div></div>`;
    },

    /* ---------- Fase 3: carteira de recebíveis projetada pelo Integra (Sienge + índices) ---------- */
    async carregarCarteira(v, forcar) {
      const CP = window.OrionCarteiraProj;
      if (!CP) return;
      const st = this.cart || (this.cart = { emp: {}, lendo: false });
      if (st.lendo) return;
      if (forcar) { st.emp = {}; CP._taxas = null; }
      const cods = [...new Set((v.entidades || []).map((e) => this.dados[e.chave] && this.empresaSienge(v, this.dados[e.chave])).filter(Boolean))];
      const falta = cods.filter((c) => !st.emp[c]);
      if (!falta.length && st.tx) return;
      st.lendo = true; this.render();
      try { st.tx = await CP.taxas(); } catch (e) { st.erro = 'Índices: ' + (e.message || e); }
      for (const c of falta) {
        st.passo = `Lendo a carteira da empresa ${c} no Sienge (${cods.indexOf(c) + 1} de ${cods.length})…`; this.render();
        try { const r = await CP.lerEmpresa(c, forcar); st.emp[c] = { c: r, p: CP.projetar(r, st.tx) }; }
        catch (e) { st.emp[c] = { erro: e.message || String(e) }; }
      }
      st.lendo = false; st.passo = ''; this.render();
    },
    htmlCarteira(v, d) {
      const st = this.cart;
      const faltam = (v.entidades || []).some((e) => { const dd = this.dados[e.chave], c = dd && this.empresaSienge(v, dd); return c && !(st && st.emp[c]); });
      if (!st || (!st.lendo && (!st.tx || faltam))) { setTimeout(() => this.carregarCarteira(v), 0); return '<div class="mf-card"><p><b>Lendo a carteira no Sienge…</b></p></div>'; }
      if (st.lendo) return `<div class="mf-card"><p><b>${this.esc(st.passo || 'Lendo a carteira no Sienge…')}</b> A primeira leitura de cada empresa leva de alguns segundos a poucos minutos (a Moura Leite tem a maior carteira); depois fica guardada neste navegador por 24 horas.</p></div>`;
      const anosP = [2027, 2028, 2029, 2030, 2031, 2032, 2033, 2034, 2035];
      const intAno = (E, a) => { const o = E && E.p && E.p.anos[a]; return o ? o.face + o.cor : 0; };
      const intFaixa = (E, a, b) => Object.keys((E && E.p && E.p.anos) || {}).filter((x) => x >= a && x <= b).reduce((s, x) => s + intAno(E, x), 0);
      const modAno = (dd, a) => (dd && dd.carteira && dd.carteira.anos[a] ? dd.carteira.anos[a].tot : null);
      const dif = (n, m) => (m == null ? '<td>—</td>' : `<td class="${Math.abs(n - m) > 10000 && Math.abs(n - m) > Math.abs(m) * 0.05 ? 'mf-dif' : ''}">${this.fv(n - m)}</td>`);
      const semModelo = (v.entidades || []).every((e) => !(this.dados[e.chave] || {}).carteira);
      const notaVersao = semModelo ? '<p class="mf-erro">Esta versão da modelagem foi gravada antes de a tela ler a aba Carteira dos arquivos M_, então a coluna do modelo fica vazia. Para comparar, carregue a pasta 0+12 de novo e grave uma versão nova (a anterior continua guardada).</p>' : '';
      const tx = st.tx || { fonte: {} };
      const fontes = Object.keys(tx.fonte || {}).map((k) => { const f = tx.fonte[k]; const pj = [...new Set(Object.values(f.proj || {}))]; return `<tr><td class="l"><b>${k}</b></td><td class="l">${this.esc(f.real)}</td><td class="l">${this.esc(pj.slice(0, 3).join('; '))}${pj.length > 3 ? '; …' : ''}</td></tr>`; }).join('');
      const regra = `<p>Parcelas em aberto dos contratos no Sienge (saldo de hoje, já corrigido), com vencimento de hoje em diante; as vencidas e não pagas ficam fora, como no T_Carteira. Daqui para frente, no mês de aniversário de cada contrato, o saldo é corrigido pela soma das 12 taxas do índice do contrato (janela até 2 meses antes no IPCA e IPC-DI e 1 mês antes no IGP-M, regra do T_Macro). Contrato sem índice (REAL) não corrige. 100% da empresa (a parte do parceiro está incluída, como no quadro 1 da aba Carteira do modelo). <b>Centro de custo do parceiro:</b> na consulta do extrato de clientes do Sienge (a que a Modelagem usa para a carteira), o título em aberto aparece com um centro de custo só e com a parcela inteira; o rateio cadastrado no Sienge não vem nela (aparece no recebimento e na consulta de contas a receber, que o Acompanhamento de empreendimentos usa) (ex.: 75% no 17701 e 25% no 17702 no Taguaí). Por isso, nas parcelas em aberto, a Modelagem aplica o mesmo rateio da parceria (Cadastros › Centros de custo: % ML de um centro e % terrenista do outro). Na tela do título no Sienge o rateio pode aparecer cadastrado. Valores em ${this.unid === 'mi' ? 'R$ milhões' : 'R$ mil'}. Em amarelo, diferença acima de 5% e de R$ 10 mil.</p>`;
      const tabIdx = `<div class="mf-card"><h3>Índices usados na correção</h3><p>Taxas mensais realizadas do Banco Central e, depois, a projeção anual convertida em mensal. Para mudar a projeção de longo prazo, ajuste os índices em Configurações › Premissas › Índices projetados (% a.a.).</p>
        <table class="cc-table mf-tab"><thead><tr><th class="l">Índice</th><th class="l">Realizado</th><th class="l">Projeção</th></tr></thead><tbody>${fontes}</tbody></table>
        <p><button type="button" class="btn btn-secondary mf-btn" onclick="OrionModelagemApp.carregarCarteira(OrionModelagemApp.versaoAtual(), true)"><i data-lucide="refresh-cw"></i> Ler a carteira de novo no Sienge</button></p></div>`;
      if (!d) {
        const linhas = (v.entidades || []).map((e) => {
          const dd = this.dados[e.chave]; if (!dd) return '';
          const emp = this.empresaSienge(v, dd), E = emp ? st.emp[emp] : null;
          if (!E || E.erro) return `<tr><td class="l"><b>${this.esc(dd.nome)}</b></td><td>${emp || '—'}</td><td class="l" colspan="11">${E && E.erro ? '<span class="mf-erro">' + this.esc(E.erro) + '</span>' : emp ? 'lendo…' : 'sem empresa do Sienge no T_Cadastro'}</td></tr>`;
          const cel = (a) => { const n = intAno(E, a), m = modAno(dd, a); return `<td>${this.fv(n)}</td><td>${m == null ? '—' : this.fv(m)}</td>${dif(n, m)}`; };
          const resto = intFaixa(E, '2036', '2099');
          return `<tr onclick="OrionModelagemApp.setEnt('${this.esc(e.chave)}')" style="cursor:pointer"><td class="l"><b>${this.esc(dd.nome)}</b></td><td>${emp}</td><td>${E.c.contratos.toLocaleString('pt-BR')}</td>${cel(2027)}${cel(2028)}${cel(2030)}<td>${this.fv(resto)}</td></tr>`;
        }).join('');
        return `<div class="mf-card"><h3>Carteira de recebíveis: Integra (Sienge hoje) × modelo</h3>${regra}${notaVersao}
          <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l" rowspan="2">Empresa</th><th rowspan="2">Cód. Sienge</th><th rowspan="2">Contratos em aberto</th>${[2027, 2028, 2030].map((a) => `<th colspan="3" class="mfp-lado">${a}</th>`).join('')}<th rowspan="2">Integra 2036 em diante</th></tr>
          <tr>${[2027, 2028, 2030].map(() => '<th>Integra</th><th>Modelo</th><th>Diferença</th>').join('')}</tr></thead><tbody>${linhas}</tbody></table></div></div>${tabIdx}`;
      }
      const emp = this.empresaSienge(v, d), E = emp ? st.emp[emp] : null;
      if (!emp) return '<div class="mf-card"><p>Esta entidade não tem código de empresa do Sienge no T_Cadastro.</p></div>';
      if (!E) { setTimeout(() => this.carregarCarteira(v), 0); return '<div class="mf-card"><p><b>Lendo a carteira no Sienge…</b></p></div>'; }
      if (E.erro) return `<div class="mf-card mf-erro">Não foi possível ler a carteira da empresa ${this.esc(emp)}: ${this.esc(E.erro)}</div>`;
      const anos = Object.keys(E.p.anos).sort();
      const rows = anos.map((a) => { const o = E.p.anos[a], n = o.face + o.cor, m = modAno(d, a); return `<tr><td class="l">${a}${a === String(new Date().getFullYear()) ? ' <small>(de hoje a dez)</small>' : ''}</td><td>${this.fv(o.face)}</td><td>${this.fv(o.cor)}</td><td><b>${this.fv(n)}</b></td><td>${m == null ? '—' : this.fv(m)}</td>${dif(n, m)}</tr>`; }).join('');
      const tot = anos.reduce((s, a) => s + E.p.anos[a].face + E.p.anos[a].cor, 0), face = anos.reduce((s, a) => s + E.p.anos[a].face, 0);
      const ind = Object.entries(E.p.porInd).sort((a, b) => b[1] - a[1]).map(([k, x]) => `${k} ${(x / face * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`).join(' · ');
      const card = (t, val, nota) => `<div class="mf-kpi"><span>${t}</span><strong>${val}</strong><small>${nota}</small></div>`;
      return `<div class="mf-kpis">${card('Saldo em aberto hoje', this.fMi(face), E.c.contratos.toLocaleString('pt-BR') + ' contratos, ' + E.c.parcelas.toLocaleString('pt-BR') + ' parcelas')}${card('Com a correção projetada', this.fMi(tot), 'até o fim dos contratos')}${card('Índices dos contratos', ind.split(' · ')[0] || '—', ind)}${card('Lido no Sienge em', new Date(E.c.em).toLocaleString('pt-BR').slice(0, 17), 'empresa ' + this.esc(emp))}${card('Modelo (aba Carteira)', d.carteira ? this.fMi(Object.values(d.carteira.anos).reduce((s, o) => s + o.tot, 0)) : '—', d.carteira ? 'total projetado no arquivo' : 'versão sem a aba Carteira')}</div>
        <div class="mf-card"><h3>${this.esc(d.nome)} — carteira de recebíveis por ano</h3>${regra}${notaVersao}
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Ano</th><th>Saldo das parcelas (hoje)</th><th>Correção projetada</th><th>Integra: total a receber</th><th>Modelo: total recebível</th><th>Diferença</th></tr></thead><tbody>${rows}</tbody></table></div></div>${tabIdx}`;
    },

    htmlResumo(d) {
      const I = this.indicadores(d), P = d.params || {};
      const card = (t, val, nota, neg) => `<div class="mf-kpi"><span>${t}</span><strong class="${neg ? 'mf-neg' : ''}">${val}</strong><small>${nota}</small></div>`;
      const cards = [
        card('Realizado até', this.fData(P['Atualizado ate (ultimo mes realizado)']), 'último balancete carregado'),
        card('Caixa em dez/2027', I.cx27 == null ? '—' : this.fMi(I.cx27), 'saldo final de caixa', I.cx27 < 0),
        card('Menor caixa projetado', I.menor ? this.fMi(I.menor.v) : '—', I.menor ? 'em ' + this.rotMes(I.menor.k) : '', I.menor && I.menor.v < 0),
        card('Meses com caixa negativo', String(I.neg), I.neg ? `de ${this.rotMes(I.negDe)} a ${this.rotMes(I.negAte)}` : 'nenhum', I.neg > 0),
        card('Lucro líquido 2028–2035', I.ll2835 == null ? '—' : this.fMi(I.ll2835), 'soma da DRE projetada')
      ].join('');
      const dfc = d.anual.dfc, dre = d.anual.dre, bp = d.anual.bp;
      const sel = [[dfc, /^01 RECEITAS/], [dfc, /^02 IMPOSTOS/], [dfc, /^03 CUSTOS E DESPESAS/], [dfc, /^06 GCO/], [dfc, /^11 DIVIDENDOS/], [dfc, /^12 VARIACAO/], [dfc, /^Saldo final de caixa/], [dre, /^RECEITA LIQUIDA/], [dre, /^LUCRO LIQUIDO DO ANO/], [bp, /^PATRIMONIO LIQUIDO/]];
      const anos = dfc ? dfc.anos : [];
      const corpo = sel.map(([q, re]) => { const l = this.linha(q, re); if (!l) return ''; const ix = (q.anos || []).map((a) => anos.indexOf(a)); return `<tr><td class="l">${this.esc(l.n.replace(/\s*\(.*$/, ''))}</td>${anos.map((a) => { const i = q.anos.indexOf(a); const x = i >= 0 ? l.v[i] : null; return `<td class="${x < 0 ? 'mf-neg' : ''}">${this.fv(x)}</td>`; }).join('')}</tr>`; }).join('');
      return `<div class="mf-kpis">${cards}</div>
        <div class="mf-card"><h3>Saldo de caixa no fim de cada mês</h3><p>${this.esc(d.nome)} · R$ milhões · linha vermelha = zero</p>${this.svgCaixa(I.cx, String(P['Atualizado ate (ultimo mes realizado)'] || '').slice(0, 7))}</div>
        <div class="mf-card"><h3>Resumo por ano</h3><p>Valores em ${this.unid === 'mi' ? 'R$ milhões' : 'R$ mil'}. DFC e DRE = soma do ano; patrimônio líquido = saldo de dezembro.</p>
          <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Linha</th>${anos.map((a) => `<th>${a}</th>`).join('')}</tr></thead><tbody>${corpo}</tbody></table></div></div>`;
    },
    svgCaixa(cx, corte) {
      if (!cx.length) return '<p>Sem saldo de caixa mensal no arquivo.</p>';
      const W = 1400, H = 260, pl = 48, pr = 12, pt = 12, pb = 26;
      const vs = cx.map((x) => x.v / 1e6), mn = Math.min(0, ...vs), mx = Math.max(0, ...vs), span = mx - mn || 1;
      const X = (i) => pl + (i * (W - pl - pr)) / Math.max(1, cx.length - 1), Y = (v) => pt + ((mx - v) * (H - pt - pb)) / span;
      const path = cx.map((x, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(x.v / 1e6).toFixed(1)}`).join('');
      const anos = cx.map((x, i) => [x.k, i]).filter(([k]) => k.endsWith('-01') && Number(k.slice(0, 4)) % 2 === 0);
      const ic = corte ? cx.findIndex((x) => x.k === corte) : -1;
      const ticks = [mn, mn + span / 2, mx].map((v) => `<text x="${pl - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="#64748b">${v.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}</text>`).join('');
      return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block">
        ${ticks}<line x1="${pl}" x2="${W - pr}" y1="${Y(0)}" y2="${Y(0)}" stroke="#dc2626" stroke-width="1" stroke-dasharray="4 3"/>
        ${ic >= 0 ? `<rect x="${pl}" y="${pt}" width="${X(ic) - pl}" height="${H - pt - pb}" fill="#f1f5f9"/><text x="${(pl + X(ic)) / 2}" y="${pt + 14}" text-anchor="middle" font-size="11" fill="#64748b">realizado</text>` : ''}
        <path d="${path}" fill="none" stroke="#105436" stroke-width="2"/>
        ${anos.map(([k, i]) => `<text x="${X(i)}" y="${H - 6}" text-anchor="middle" font-size="11" fill="#64748b">${k.slice(0, 4)}</text>`).join('')}
      </svg>`;
    },
    toggle(i) { this.abertos[this.aba + i] = !this.abertos[this.aba + i]; this.render(); },
    htmlQuadro(d, k) {
      const q = d.anual[k];
      if (!q) return '<div class="mf-card"><p>Este quadro não está no arquivo.</p></div>';
      const tit = { dfc: 'Fluxo de caixa direto (soma do ano)', dre: 'DRE (soma do ano)', bp: 'Balanço patrimonial (saldo de dezembro ou do último mês projetado)' }[k];
      // grupo = linha com recuo menor que a seguinte; detalhe (recuo 6) fica fechado
      let pai = -1;
      const rows = q.linhas.map((l, i) => {
        const prox = q.linhas[i + 1];
        const temFilho = prox && prox.niv > l.niv && prox.niv >= 6;
        if (l.niv < 6) pai = i;
        if (l.niv >= 6 && !this.abertos[k + pai]) return '';
        const forte = l.niv === 0;
        const btn = temFilho ? `<button type="button" class="mf-tg" onclick="OrionModelagemApp.toggle(${i})">${this.abertos[k + i] ? '▾' : '▸'}</button>` : '<span class="mf-tg"></span>';
        return `<tr class="${forte ? 'mf-forte' : ''} ${/^Check|^Conferencia/i.test(l.n) ? 'mf-check' : ''}"><td class="l" style="padding-left:${8 + Math.min(l.niv, 6) * 4}px">${btn}${this.esc(l.n)}</td>${l.v.map((x) => `<td class="${x < 0 ? 'mf-neg' : ''}">${this.fv(x)}</td>`).join('')}</tr>`;
      }).join('');
      return `<div class="mf-card"><h3>${tit}</h3><p>${this.esc(d.nome)} · valores em ${this.unid === 'mi' ? 'R$ milhões' : 'R$ mil'} · ▸ abre o detalhe por plano/conta.</p>
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Linha</th>${q.anos.map((a) => `<th>${a}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div></div>`;
    },
    htmlPremissas(d, v) {
      const P = d.params || {};
      const fmt = (x) => (typeof x === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(x) ? this.fData(x) : typeof x === 'number' && Math.abs(x) < 1 && x !== 0 ? (x * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%' : typeof x === 'number' ? x.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) : this.esc(x));
      const lp = Object.keys(P).filter((k) => !/^MODELO DA ENTIDADE/i.test(k)).map((k) => `<tr><td class="l">${this.esc(k)}</td><td class="l">${fmt(P[k])}</td></tr>`).join('');
      const cad = (v.cadastro || []).filter((c) => c.entidade === d.nome || c.mae === d.nome);
      const lc = cad.map((c) => `<tr><td class="l">${this.esc(c.entidade)}</td><td class="l">${this.esc(c.mae || '—')}</td><td>${c.direto != null ? fmt(Number(c.direto)) : '—'}</td><td>${c.efetivo != null ? fmt(Number(c.efetivo)) : '—'}</td><td class="l">${this.esc(c.status)}</td><td class="l">${this.esc(c.obs)}</td></tr>`).join('');
      const e = (v.entidades || []).find((x) => x.chave === d.chave) || {};
      return `<div class="mf-grid2"><div class="mf-card"><h3>Parâmetros do modelo</h3><p>Aba Parametros do arquivo ${this.esc(e.arquivo || d.arquivo)}${e.modificado ? ' (salvo em ' + new Date(e.modificado).toLocaleDateString('pt-BR') + ')' : ''}.</p>
        <table class="cc-table mf-tab"><tbody>${lp}</tbody></table></div>
        <div class="mf-card"><h3>Participação (T_Cadastro)</h3><p>% efetivo da Moura Leite = % direto × % efetivo da empresa-mãe.</p>
        <table class="cc-table mf-tab"><thead><tr><th class="l">Entidade</th><th class="l">Mãe</th><th>% direto</th><th>% efetivo ML</th><th class="l">Status</th><th class="l">Observações</th></tr></thead><tbody>${lc || '<tr><td colspan="6">Sem linha no cadastro para esta empresa.</td></tr>'}</tbody></table></div></div>`;
    }
  };

  window.OrionModelagemApp = App;
  document.addEventListener('tabChanged', (e) => { if (e.detail === 'orion-modelagem') App.init(); });
})();
