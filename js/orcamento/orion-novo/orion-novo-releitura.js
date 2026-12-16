/* Órion › Orçamento e forecast (novo) › Central da Controladoria › Releitura do realizado (16/12/2026).
 *
 * Decisão do Marcelo (16/12/2026): pode corrigir o realizado já gravado nesta fase, mesmo que os números das abas do
 * Acompanhamento por área mudem (o código das abas não muda).
 * Problema: os meses já fechados ficam somados em orion_realizado_resumo e não são lidos de novo. Título lançado depois,
 * estornado ou com o departamento trocado no Sienge não aparece. Esta tela:
 *   1) acha, para o ano escolhido, os resumos gravados de cada empresa (e<emp>_<ano> do ano fechado, e<emp>_<ano>_corrente e
 *      e<emp>_<ano>_dep2 do ano atual/departamento; _dep2 desde o rateio proporcional de 16/12/2026), só com a assinatura da Visão DFC de hoje;
 *   2) lê de novo no Sienge (OrionRealizado.buscarPeriodo, a mesma regra) só os meses que cada resumo já tinha;
 *   3) mostra antes × depois por empresa e mês (e por departamento do Sienge, no resumo por departamento), sem gravar;
 *   4) "Gravar a releitura": guarda antes uma cópia de cada resumo que muda em
 *      orion_realizado_resumo_copias/<id>__antes_releitura_<AAAAMMDDhhmm> e só então grava o resumo novo no mesmo formato
 *      (com relido_em/relido_por). Resumo sem diferença não é regravado. Limpa a memória do OrionRealizado.
 * Os resumos "vivos" (último mês, até 3 horas) não entram: já são relidos sozinhos.
 * Só administrador.
 */
(function () {
  'use strict';

  const COL = 'orion_realizado_resumo';
  const COPIAS = 'orion_realizado_resumo_copias';
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  function ehAdmin() { try { return typeof window.isCrmSuperAdmin === 'function' && !!window.isCrmSuperAdmin(); } catch (e) { return false; } }
  function R() { return window.OrionRealizado; }
  function B() { return window.OrionBanco; }
  function email() { return String((window.OrionStore && window.OrionStore.usuario && window.OrionStore.usuario()) || '').toLowerCase(); }
  const fmt = (c) => (window.OrionOrcamentoCalc ? window.OrionOrcamentoCalc.fmtReais(c) : (c / 100).toFixed(2));
  const abrir = (d) => { try { return JSON.parse((d && d.linhas) || '[]'); } catch (e) { return []; } };
  const TIPOS = { ano: 'Ano fechado', corrente: 'Ano atual', dep: 'Por departamento' };

  /** Soma por mês (centavos) e, no resumo por departamento, por mês × departamento do Sienge. */
  function somar(doc, tipo) {
    const meses = new Array(12).fill(0), porDep = new Map();
    const deps = (doc && doc.deps) || [];
    abrir(doc).forEach((l) => {
      const m = Number(l[3]) - 1, c = Number(l[4]) || 0;
      if (m < 0 || m > 11) return;
      meses[m] += c;
      if (tipo === 'dep') {
        const dk = l[6] >= 0 ? String(deps[l[6]] || '') : '';
        const nome = dk ? dk.slice(dk.indexOf('\u0001') + 1) : '(sem departamento)';
        const k = m + '|' + nome;
        porDep.set(k, (porDep.get(k) || 0) + c);
      }
    });
    return { meses, porDep };
  }

  const Rel = {
    ano: String(new Date().getFullYear()), empresas: null, sel: null, estado: 'parado', passo: '', erro: '', aviso: '', res: null,

    podeUsar() { return ehAdmin(); },
    empresasDoCadastro() {
      const cat = (window.AppState && (window.AppState.cachedCostCenters || window.AppState.costCenters)) || [];
      return [...new Set(cat.map((c) => String(c.idCompany != null ? c.idCompany : c.companyId || '')).filter(Boolean))].sort((a, b) => Number(a) - Number(b));
    },
    ids(e, a) {
      const atual = new Date().getFullYear();
      return a < atual ? [{ id: `e${e}_${a}`, tipo: 'ano' }, { id: `e${e}_${a}_dep2`, tipo: 'dep' }] : [{ id: `e${e}_${a}_corrente`, tipo: 'corrente' }, { id: `e${e}_${a}_dep2`, tipo: 'dep' }];
    },

    /** 1) acha os resumos gravados do ano. */
    async procurar() {
      this.erro = ''; this.aviso = ''; this.res = null; this.estado = 'procurando'; this.passo = 'Procurando os resumos gravados…'; this.redesenhar();
      try {
        await R().garantirModulos();
        const a = Number(this.ano), ass = R().assinaturaVisao(), emp = this.empresasDoCadastro();
        if (!emp.length) throw new Error('O cadastro de centros de custo ainda não carregou. Abra uma tela do Financeiro ou do Orçamento e tente de novo.');
        const achados = [];
        for (const e of emp) {
          for (const x of this.ids(e, a)) {
            const s = await B().getDoc(B().doc(B().db, COL, x.id));
            const d = s.exists() ? s.data() : null;
            if (!d) continue;
            const sufixo = x.tipo === 'dep' ? '-dep2' : '';
            if (d.assinatura !== ass + sufixo || Number(d.ano) !== a) continue;
            const ate = x.tipo === 'ano' ? 12 : Number(d.ate) || 0;
            if (ate >= 1) achados.push({ empresa: e, id: x.id, tipo: x.tipo, ate, doc: d });
          }
        }
        this.empresas = [...new Set(achados.map((x) => x.empresa))];
        this.sel = new Set(this.empresas);
        this.achados = achados;
        this.estado = 'achado';
        if (!achados.length) this.aviso = `Nenhum resumo gravado de ${a} com a Visão DFC de hoje.`;
      } catch (e) { this.erro = e.message || String(e); this.estado = 'parado'; }
      this.redesenhar();
    },

    marcar(e, on) { if (on) this.sel.add(e); else this.sel.delete(e); this.redesenhar(); },

    /** 2) e 3) relê no Sienge e compara, sem gravar. */
    async reler() {
      const a = Number(this.ano), lista = this.achados.filter((x) => this.sel.has(x.empresa));
      if (!lista.length) return;
      this.erro = ''; this.aviso = ''; this.estado = 'lendo'; this.res = { itens: [], ini: Date.now() }; this.redesenhar();
      const quem = email(), ass = R().assinaturaVisao();
      const empresas = [...new Set(lista.map((x) => x.empresa))];
      try {
        for (let i = 0; i < empresas.length; i++) {
          const e = empresas[i], docs = lista.filter((x) => x.empresa === e), ate = Math.max(...docs.map((x) => x.ate));
          this.passo = `Lendo no Sienge a empresa ${e} (${i + 1} de ${empresas.length}), jan a ${MESES[ate - 1]}/${a}…`; this.redesenhar();
          const novo = await R().buscarPeriodo(a, 1, ate, [e]);
          docs.forEach((x) => {
            const al = novo.alocacoes.filter((y) => y.mes <= x.ate);
            const nomes = [], deps = [];
            let linhas;
            if (x.tipo === 'dep') linhas = R().compactarDept(al, novo.lista, nomes, new Map(), deps, new Map());
            else linhas = R().compactar(al, nomes, new Map());
            const doc = Object.assign({}, x.doc, { assinatura: x.tipo === 'dep' ? ass + '-dep2' : ass, n: linhas.length, nomes, linhas: JSON.stringify(linhas), movimentos: x.ate === ate ? novo.movimentos : Number(x.doc.movimentos) || 0, relido_em: new Date().toISOString(), relido_por: quem });
            if (x.tipo === 'dep') doc.deps = deps;
            const antes = somar(x.doc, x.tipo), depois = somar(doc, x.tipo);
            const difMes = antes.meses.map((v, m) => depois.meses[m] - v);
            const difDep = [];
            if (x.tipo === 'dep') {
              const ks = new Set([...antes.porDep.keys(), ...depois.porDep.keys()]);
              ks.forEach((k) => { const d = (depois.porDep.get(k) || 0) - (antes.porDep.get(k) || 0); if (d) { const [m, nome] = [Number(k.split('|')[0]), k.slice(k.indexOf('|') + 1)]; difDep.push({ m, nome, antes: antes.porDep.get(k) || 0, depois: depois.porDep.get(k) || 0, dif: d }); } });
              difDep.sort((p, q) => Math.abs(q.dif) - Math.abs(p.dif));
            }
            const mudou = difMes.some((v) => v) || difDep.length > 0 || x.doc.linhas !== doc.linhas;
            this.res.itens.push({ empresa: e, id: x.id, tipo: x.tipo, ate: x.ate, antes, depois, difMes, difDep, mudou, novoDoc: doc, velho: x.doc });
          });
          this.redesenhar();
        }
        this.estado = 'comparado';
        const n = this.res.itens.filter((x) => x.mudou).length;
        this.aviso = n ? `${n} resumo(s) mudaram. Confira abaixo e clique em "Gravar a releitura" para corrigir.` : 'Nada mudou: o gravado bate com o Sienge.';
      } catch (e) { this.erro = 'A leitura parou: ' + (e.message || e) + '. Nada foi gravado.'; this.estado = 'achado'; }
      this.passo = '';
      this.redesenhar();
    },

    /** 4) grava, com cópia de cada resumo que muda. */
    async gravar() {
      const muda = (this.res && this.res.itens || []).filter((x) => x.mudou);
      if (!muda.length) return;
      const ok = window.MlJanela ? await window.MlJanela.confirmar({ titulo: 'Gravar a releitura', texto: `Corrigir ${muda.length} resumo(s) do realizado de ${this.ano}? Antes, cada um fica guardado em cópia. Os números do Acompanhamento por área, do Acompanhamento geral e das DFCs que leem esses meses passam a usar o realizado relido.`, botao: 'Gravar' }) : window.confirm('Gravar a releitura?');
      if (!ok) return;
      this.estado = 'gravando'; this.erro = ''; this.redesenhar();
      const d = new Date(), carimbo = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}`;
      let feitos = 0;
      try {
        for (const x of muda) {
          this.passo = `Gravando ${x.id} (${feitos + 1} de ${muda.length})…`; this.redesenhar();
          const atual = await B().getDoc(B().doc(B().db, COL, x.id));
          const agora = atual.exists() ? atual.data() : null;
          if (agora && (agora.linhas !== x.velho.linhas || Number(agora.ate || 0) !== Number(x.velho.ate || 0))) { x.pulado = 'Outra tela gravou este resumo enquanto você conferia: leia de novo.'; continue; }
          await B().setDoc(B().doc(B().db, COPIAS, `${x.id}__antes_releitura_${carimbo}`), Object.assign({}, x.velho, { copia_de: `${COL}/${x.id}`, copiado_em: d.toISOString(), copiado_por: email() }));
          await B().setDoc(B().doc(B().db, COL, x.id), x.novoDoc);
          x.gravado = true; feitos++;
        }
        const r = R();
        r._cache = {}; r._rapido = {}; r._rapidoDept = {}; r._resumos = {}; r._forcados = {};
        this.aviso = `${feitos} resumo(s) corrigidos (cópias em ${COPIAS}, final __antes_releitura_${carimbo}). Abra de novo o Acompanhamento por área para ver os números relidos.` + (muda.some((x) => x.pulado) ? ' Alguns foram pulados: veja a lista.' : '');
        this.estado = 'gravado';
      } catch (e) { this.erro = `Parou depois de ${feitos} resumo(s): ${e.message || e}. Os já gravados têm cópia.`; this.estado = 'comparado'; }
      this.passo = '';
      this.redesenhar();
    },

    redesenhar() { if (window.OrionNovoCentralApp && window.OrionNovoCentralApp.aba === 'relei') window.OrionNovoCentralApp.render(); },

    html() {
      if (!this.podeUsar()) return '<div class="onc-aviso is-erro">Só administrador.</div>';
      const atual = new Date().getFullYear(), anos = [atual, atual - 1, atual - 2];
      const ocupado = ['procurando', 'lendo', 'gravando'].indexOf(this.estado) >= 0;
      const empHtml = this.empresas && this.empresas.length ? `<div style="display:flex;flex-wrap:wrap;gap:6px 14px;margin:6px 0 12px;font-size:0.8rem">${this.empresas.map((e) => `<label style="display:flex;gap:4px;align-items:center"><input type="checkbox"${this.sel.has(e) ? ' checked' : ''}${ocupado ? ' disabled' : ''} onchange="OrionNovoReleitura.marcar('${esc(e)}', this.checked)"> Empresa ${esc(e)} <span class="onc-mini">(${this.achados.filter((x) => x.empresa === e).map((x) => TIPOS[x.tipo] + ' até ' + MESES[x.ate - 1]).join(', ')})</span></label>`).join('')}</div>` : '';
      const itens = (this.res && this.res.itens) || [];
      const linhas = itens.map((x) => {
        const meses = x.difMes.map((v, m) => (v ? { m, v } : null)).filter(Boolean);
        const tot = x.difMes.reduce((s, v) => s + v, 0);
        const st = x.gravado ? '<span class="nct-sev is-info">Gravado</span>' : x.pulado ? `<span class="nct-sev is-alta" title="${esc(x.pulado)}">Pulado</span>` : x.mudou ? '<span class="nct-sev is-media">Muda</span>' : '<span class="nct-sev is-info">Igual</span>';
        return `<tr><td>Empresa ${esc(x.empresa)}</td><td>${esc(TIPOS[x.tipo])}<span class="onc-mini">jan a ${MESES[x.ate - 1]}</span></td><td class="is-center">${st}</td>
          <td class="is-right">${fmt(x.antes.meses.reduce((s, v) => s + v, 0))}</td><td class="is-right">${fmt(x.depois.meses.reduce((s, v) => s + v, 0))}</td><td class="is-right">${tot ? fmt(tot) : '–'}</td>
          <td class="nct-txt">${meses.length ? meses.map((q) => `${MESES[q.m]}: ${fmt(q.v)}`).join(' · ') : x.difDep.length ? 'Totais iguais; mudou o departamento de títulos.' : '–'}
          ${x.difDep.length ? `<span class="onc-mini" style="white-space:normal">Departamento: ${x.difDep.slice(0, 6).map((q) => `${MESES[q.m]} ${esc(q.nome)} ${q.dif > 0 ? '+' : ''}${fmt(q.dif)}`).join(' · ')}${x.difDep.length > 6 ? ` · e mais ${x.difDep.length - 6}` : ''}</span>` : ''}</td></tr>`;
      }).join('');
      return `<div class="onc-aviso is-info" style="line-height:1.4">Os meses já fechados ficam gravados e não são lidos de novo no Sienge: título lançado depois, estornado ou com o departamento trocado não aparece. Aqui se relê o que está gravado, confere antes × depois e, só se você mandar, grava (com cópia do que estava). Saídas aparecem negativas (sinal da DFC).</div>
        ${this.erro ? `<div class="onc-aviso is-erro">${esc(this.erro)}</div>` : ''}${this.aviso ? `<div class="onc-aviso is-info">${esc(this.aviso)}</div>` : ''}
        <div class="onc-barra"><label>Ano<select${ocupado ? ' disabled' : ''} onchange="OrionNovoReleitura.ano=this.value;OrionNovoReleitura.empresas=null;OrionNovoReleitura.res=null;OrionNovoReleitura.estado='parado';OrionNovoReleitura.redesenhar()">${anos.map((a) => `<option${String(a) === this.ano ? ' selected' : ''}>${a}</option>`).join('')}</select></label>
          <button type="button" class="btn btn-outline" style="height:40px"${ocupado ? ' disabled' : ''} onclick="OrionNovoReleitura.procurar()">1. Procurar o que está gravado</button>
          <button type="button" class="btn btn-primary" style="height:40px"${ocupado || !this.empresas || !this.sel || !this.sel.size ? ' disabled' : ''} onclick="OrionNovoReleitura.reler()">2. Reler no Sienge e comparar</button>
          <button type="button" class="btn btn-primary" style="height:40px"${this.estado !== 'comparado' || !itens.some((x) => x.mudou && !x.gravado) ? ' disabled' : ''} onclick="OrionNovoReleitura.gravar()">3. Gravar a releitura</button>
          ${this.passo ? `<span class="onc-mini" style="font-size:0.78rem;align-self:center">${esc(this.passo)}</span>` : ''}</div>
        ${empHtml}
        ${itens.length ? `<div class="cc-scroll"><table class="cc-table is-confortavel nct-tab"><colgroup><col style="width:110px"><col style="width:140px"><col style="width:90px"><col style="width:140px"><col style="width:140px"><col style="width:130px"><col></colgroup>
          <thead><tr><th>Empresa</th><th>Resumo</th><th class="is-center">Situação</th><th class="is-right">Gravado</th><th class="is-right">Relido</th><th class="is-right">Diferença</th><th>Onde mudou</th></tr></thead><tbody>${linhas}</tbody></table></div>` : ''}`;
    }
  };

  window.OrionNovoReleitura = Rel;
})();
