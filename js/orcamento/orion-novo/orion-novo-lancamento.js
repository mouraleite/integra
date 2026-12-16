/* Órion › Orçamento e forecast (novo) › Lançamento (16/12/2026, proposta de orçamento e forecast, Tela 2).
 *
 * Decisão do Marcelo (16/12/2026): na fase de teste o lançamento novo grava SEPARADO, em orion_novo_lancamentos.
 * O Acompanhamento por área, os relatórios e os documentos atuais do Órion (orion_orcamentos / orion_forecasts) não
 * mudam; a passagem para os documentos atuais será feita depois da validação.
 *
 * Um lançamento = ciclo × departamento × tipo (DESPESAS | RECEITAS); id "<cicloId>_<depId>_<tipo>".
 *   { _id, cicloId, ciclo, cicloTipo, ano, versao, departamento: {id, nome}, tipo, status, linhas: [{cc, plano, m[12] centavos, obs}],
 *     origem, rev, criado_em/por, alterado_em/por, historico: [{em, por, acao, de, para, motivo}] }
 * Status: Rascunho → Em aprovação → Aprovado (a tela Aprovar faz a aprovação, a devolução e a reabertura).
 * Grava: só o documento do lançamento (confere a rev lida; se outra pessoa gravou antes, avisa e não grava).
 *
 * Tela: lista dos lançamentos dos departamentos do usuário; "Novo lançamento" em 3 passos (ciclo/departamento/tipo →
 * ponto de partida: em branco, cópia de um documento do Órion atual ou de outro lançamento novo → conferir e criar);
 * grade estilo planilha (Enter desce, colar do Excel, número inválido recusado, total do ano distribuído nos meses abertos).
 * Meses travados: os fechados em Configurações gerais › Fechamento de meses e, no forecast "N+M", os N primeiros (realizado).
 * Linhas: só centro × plano que o departamento pode orçar (mesma regra do Órion, OrionOrcamentoCalc.lancamentoPermitido).
 * Permissão: ver = sub_orion_novo_lancamento_acessar; editar = ver + e-mail na lista do departamento (administrador sempre),
 * ciclo Aberto e lançamento em Rascunho.
 */
(function () {
  'use strict';

  const TAB = 'orion-novo-lancamento';
  const COL = 'orion_novo_lancamentos';
  const TIPOS_DOC = { DESPESAS: 'Despesas', RECEITAS: 'Receitas' };
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const EDITAVEIS = ['Rascunho'];

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const agoraIso = () => new Date().toISOString();
  const dataHoraBr = (iso) => { const d = iso ? new Date(iso) : null; return !d || isNaN(d) ? '–' : pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const clone = (o) => JSON.parse(JSON.stringify(o));

  function ehAdmin() { try { return typeof window.isCrmSuperAdmin === 'function' && !!window.isCrmSuperAdmin(); } catch (e) { return false; } }
  function temPerm(k) { try { return typeof window.hasCrmPerm === 'function' && !!window.hasCrmPerm(k); } catch (e) { return false; } }
  function email() { return String((window.OrionStore && window.OrionStore.usuario && window.OrionStore.usuario()) || '').toLowerCase(); }
  function C() { return window.OrionOrcamentoCalc; }
  function B() { return window.OrionBanco; }
  function toast(msg, tipo) { if (typeof window.showToast === 'function') window.showToast(msg, tipo || 'success'); }
  async function confirmar(o) { return window.MlJanela ? window.MlJanela.confirmar(o) : window.confirm(o.texto || o.titulo); }

  /** Meses do forecast que já são realizado: o N de "N+M". */
  function mesesRealizado(ciclo) {
    if (!ciclo || ciclo.tipo !== 'forecast') return 0;
    const m = String(ciclo.versao || '').match(/(\d+)\s*\+\s*(\d+)/);
    return m ? Math.min(12, Number(m[1])) : 0;
  }

  const CSS = `
  .nlc-passos { display: flex; gap: 8px; margin-bottom: 14px; }
  .nlc-passo { flex: 1; padding: 8px 12px; border-radius: 8px; background: #f1f5f9; color: #64748b; font-size: 0.78rem; font-weight: 700; }
  .nlc-passo.is-on { background: #105436; color: #fff; } .nlc-passo.is-ok { background: #dcfce7; color: #166534; }
  .nlc-caixa { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px 16px; margin-bottom: 12px; }
  .nlc-caixa h3 { margin: 0 0 10px; font-size: 0.9rem; color: #105436; }
  .nlc-op { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 8px; cursor: pointer; }
  .nlc-op.is-on { border-color: #1b8253; background: #f0fdf4; }
  .nlc-op b { display: block; font-size: 0.82rem; } .nlc-op span { font-size: 0.74rem; color: #64748b; }
  .nlc-resumo { display: grid; grid-template-columns: 180px 1fr; gap: 6px 12px; font-size: 0.82rem; }
  .nlc-resumo div:nth-child(odd) { color: #64748b; font-weight: 700; }
  .nlc-pe { display: flex; gap: 10px; justify-content: flex-end; }
  .nlc-pe .btn { height: 40px; display: inline-flex; align-items: center; gap: 6px; padding: 0 16px; }
  .nlc-cab { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; margin-bottom: 10px; font-size: 0.82rem; }
  .nlc-cab .nlc-tit { font-size: 1.05rem; font-weight: 700; color: #105436; }
  .nlc-grade { max-height: calc(100vh - 330px); }
  .nlc-grade table { min-width: 1500px; }
  .nlc-grade col.c-cc { width: 230px; } .nlc-grade col.c-pl { width: 250px; } .nlc-grade col.c-m { width: 82px; }
  .nlc-grade col.c-t { width: 100px; } .nlc-grade col.c-obs { width: 160px; } .nlc-grade col.c-x { width: 64px; }
  .nlc-grade td.is-cel { padding: 1px 2px; }
  .nlc-grade input.nlc-v { width: 100%; box-sizing: border-box; height: 24px; border: 1px solid transparent; background: transparent; text-align: right; font: inherit; font-variant-numeric: tabular-nums; padding: 0 4px; border-radius: 3px; }
  .nlc-grade input.nlc-v:focus { border-color: #1b8253; background: #fff; outline: none; }
  .nlc-grade input.nlc-v:disabled { color: #94a3b8; }
  .nlc-grade input.nlc-obs { width: 100%; box-sizing: border-box; height: 24px; border: 1px solid transparent; background: transparent; font: inherit; padding: 0 4px; }
  .nlc-grade input.nlc-obs:focus { border-color: #1b8253; background: #fff; outline: none; }
  .nlc-grade th.is-trav { background: #64748b; }
  .nlc-grade tfoot td { position: sticky; bottom: 0; background: #105436; color: #fff; font-weight: 700; }
  .nlc-grade td.is-x { overflow: visible; text-align: center; }
  .nlc-grade td.is-x button { border: 0; background: none; cursor: pointer; color: #64748b; font-size: 0.8rem; padding: 0 3px; }
  .nlc-grade td.is-x button:hover { color: #1b8253; }
  .nlc-inc { display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-end; margin: 10px 0; }
  .nlc-inc .btn { height: 40px; }
  .nlc-erros { background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; border-radius: 8px; padding: 8px 12px; margin-bottom: 10px; font-size: 0.8rem; }
  .nlc-erros li { margin-left: 16px; }
  `;

  const App = {
    carregando: false, erro: '', aviso: '', D: null,
    filtroCiclo: '', filtroDep: '',
    aberto: null, ed: null, sujo: false, erros: [], salvando: false,
    novo: null,

    root() { return document.getElementById(TAB + '-root'); },
    css() {
      if (window.OrionNovoCiclosApp && typeof window.OrionNovoCiclosApp.css === 'function') window.OrionNovoCiclosApp.css();
      if (document.getElementById('nlc-css')) return;
      const st = document.createElement('style'); st.id = 'nlc-css'; st.textContent = CSS; document.head.appendChild(st);
    },
    podeVer() { return ehAdmin() || temPerm('sub_orion_novo_lancamento_acessar'); },

    abrir() { this.css(); if (!this.D && !this.carregando) this.carregar(); else this.render(); },

    /** Atalho da Minha área: abre a lista no departamento e no tipo de ciclo pedidos. */
    irDe(o) {
      const op = o || {};
      this.filtroDep = op.departamentoId ? String(op.departamentoId) : '';
      this._tipoCicloPedido = op.tipo || '';
      this.aberto = null; this.ed = null; this.novo = null;
      const vis = document.getElementById('tab-' + TAB) && document.getElementById('tab-' + TAB).style.display !== 'none';
      if (!vis && typeof window.switchTab === 'function') window.switchTab(TAB, 'Lançamento (Orçamento e forecast novo)');
      else this.abrir();
    },

    async carregar() {
      this.carregando = true; this.erro = ''; this.render();
      try {
        if (!B() || !B().db || !window.OrionStore) throw new Error('O banco do Integra ainda não carregou. Clique em Atualizar em alguns segundos.');
        if (!window.OrionNovoCiclos) throw new Error('A tela de Ciclos não carregou. Recarregue a página.');
        if (!C()) throw new Error('As contas do orçamento do Órion não carregaram. Recarregue a página.');
        const [ciclos, dep, fech, docs] = await Promise.all([
          window.OrionNovoCiclos.lerCiclos(),
          window.OrionStore.ler('departamentos', null),
          window.OrionStore.ler('fechamento_meses', []).catch(() => ({ itens: [] })),
          this.listar()
        ]);
        const cad = dep && dep.itens && (dep.itens.departamentos || []).length ? dep.itens : null;
        const deps = cad ? cad.departamentos.filter((d) => d.ativo !== false && !d.residual) : [];
        const meu = email();
        const meus = ehAdmin() ? deps : deps.filter((d) => (d.usuarios || []).map((u) => String(u).toLowerCase()).indexOf(meu) >= 0);
        meus.sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
        this.D = { ciclos, cad, deps, meus, fech: (fech && fech.itens) || [], docs };
        if (this._tipoCicloPedido) {
          const c = ciclos.find((x) => x.tipo === this._tipoCicloPedido && (x.situacao === 'aberto' || x.situacao === 'em_aprovacao'));
          this.filtroCiclo = c ? c.id : '';
          this._tipoCicloPedido = '';
        }
        if (this.aberto) this.aberto = docs.find((d) => d._id === this.aberto._id) || this.aberto;
      } catch (e) { this.erro = e.message || String(e); }
      this.carregando = false;
      this.render();
    },

    async listar() {
      const s = await B().getDocs(B().collection(B().db, COL));
      const out = []; s.forEach((d) => { const x = d.data(); if (x && !x.excluido) out.push(Object.assign({ _id: d.id }, x)); });
      return out;
    },

    async lerDoc(id) {
      const s = await B().getDoc(B().doc(B().db, COL, id));
      return s.exists() ? Object.assign({ _id: id }, s.data()) : null;
    },

    ciclo(id) { return (this.D ? this.D.ciclos : []).find((c) => c.id === id) || null; },
    depDoCad(id) { return (this.D && this.D.cad ? this.D.cad.departamentos : []).find((d) => String(d.id) === String(id)) || null; },
    souDoDep(depId) {
      if (ehAdmin()) return true;
      const d = this.depDoCad(depId);
      return !!d && (d.usuarios || []).map((u) => String(u).toLowerCase()).indexOf(email()) >= 0;
    },
    /** "" quando pode editar; senão o motivo. */
    motivoSemEdicao(doc) {
      if (!doc) return 'Lançamento não encontrado.';
      if (!this.podeVer()) return 'Sem permissão.';
      if (!this.souDoDep(doc.departamento && doc.departamento.id)) return 'Seu e-mail não está no departamento deste lançamento.';
      const c = this.ciclo(doc.cicloId);
      if (!c) return 'O ciclo deste lançamento não existe mais.';
      if (window.OrionNovoCiclos.somenteLeitura(c)) return 'O ciclo está fechado: só leitura.';
      if (c.situacao !== 'aberto') return `O ciclo está ${(window.OrionNovoCiclos.SITUACOES[c.situacao] || {}).nome || c.situacao}: o lançamento só é editado com o ciclo Aberto.`;
      if (EDITAVEIS.indexOf(doc.status) < 0) return `Situação "${doc.status}": só leitura.` + (doc.status === 'Em aprovação' ? ' Para mudar, peça a devolução a quem aprova.' : '');
      return '';
    },
    travados(doc) {
      const c = this.ciclo(doc.cicloId);
      const s = new Set(C().mesesFechados(this.D.fech, doc.ano));
      for (let m = 1; m <= mesesRealizado(c); m++) s.add(m);
      return s;
    },
    nomeCc(cc) { return (this.D.cad && this.D.cad.nomesCc && this.D.cad.nomesCc[cc]) || ''; },
    nomePl(pl) { return (this.D.cad && this.D.cad.nomesPlano && this.D.cad.nomesPlano[pl]) || ''; },
    total(linhas) { return (linhas || []).reduce((s, l) => s + (l.m || []).reduce((a, v) => a + (Number(v) || 0), 0), 0); },

    // ---------------- tela ----------------

    render() {
      const root = this.root();
      if (!root) return;
      this.css();
      if (!this.podeVer()) { root.innerHTML = `<div class="onc-wrap"><div class="onc-aviso is-erro">Sem permissão para o Lançamento.</div></div>`; return; }
      const cab = `<div class="onc-trilha">Órion › Orçamento e forecast (novo)</div><h2 class="onc-tit">Lançamento</h2>`;
      if (this.carregando && !this.D) { root.innerHTML = `<div class="onc-wrap">${cab}<div class="onc-aviso is-info">Carregando…</div></div>`; return; }
      if (this.erro && !this.D) { root.innerHTML = `<div class="onc-wrap">${cab}<div class="onc-aviso is-erro">${esc(this.erro)}</div><button type="button" class="btn btn-primary" onclick="OrionNovoLancamentoApp.carregar()">Tentar de novo</button></div>`; return; }
      const corpo = this.novo ? this.htmlNovo() : this.aberto ? this.htmlGrade() : this.htmlLista();
      root.innerHTML = `<div class="onc-wrap">${cab}
        <p class="onc-sub">Fase de teste: o que é lançado aqui fica separado e não muda o Acompanhamento por área nem os documentos atuais do Órion.</p>
        ${this.erro ? `<div class="onc-aviso is-erro">${esc(this.erro)}</div>` : ''}${this.aviso ? `<div class="onc-aviso is-info">${esc(this.aviso)}</div>` : ''}
        ${corpo}</div>`;
      if (window.lucide) window.lucide.createIcons();
      if (this.aberto && this.ed) this.ligarInclusao();
    },

    seloStatus(st) {
      const cor = { 'Rascunho': 'is-planejado', 'Em aprovação': 'is-aprovacao', 'Aprovado': 'is-aberto', 'Reabertura pedida': 'is-aprovacao' }[st] || 'is-planejado';
      return `<span class="onc-selo ${cor}">${esc(st || '–')}</span>`;
    },

    htmlLista() {
      const D = this.D, Ci = window.OrionNovoCiclos;
      const meusIds = new Set(D.meus.map((d) => String(d.id)));
      const ciclosVis = D.ciclos.filter((c) => D.meus.some((d) => Ci.participa(c, d.id)));
      const docs = D.docs.filter((x) => meusIds.has(String(x.departamento && x.departamento.id)))
        .filter((x) => (!this.filtroCiclo || x.cicloId === this.filtroCiclo) && (!this.filtroDep || String(x.departamento.id) === this.filtroDep))
        .sort((a, b) => String(b.alterado_em || '').localeCompare(String(a.alterado_em || '')));
      const podeNovo = D.meus.length && ciclosVis.some((c) => c.situacao === 'aberto');
      const linhas = docs.map((x) => {
        const c = this.ciclo(x.cicloId);
        return `<tr class="is-clicavel" tabindex="0" role="button" onclick="OrionNovoLancamentoApp.abrirDoc('${esc(x._id)}')" onkeydown="if(event.key==='Enter')OrionNovoLancamentoApp.abrirDoc('${esc(x._id)}')">
          <td title="${esc(x.ciclo)}">${esc(c ? Ci.rotulo(c) : x.ciclo || '–')}</td><td title="${esc(x.departamento.nome)}">${esc(x.departamento.nome)}</td>
          <td>${esc(TIPOS_DOC[x.tipo] || x.tipo)}</td><td class="is-center">${this.seloStatus(x.status)}</td>
          <td class="is-right">${(x.linhas || []).length}</td><td class="is-right">${C().fmtReais(this.total(x.linhas))}</td>
          <td>${esc(dataHoraBr(x.alterado_em))}<span class="onc-mini">${esc(x.alterado_por || '')}</span></td></tr>`;
      }).join('');
      const vazio = !D.meus.length ? 'Seu e-mail não está em nenhum departamento ativo do cadastro de Departamentos.' : 'Nenhum lançamento ainda.' + (podeNovo ? ' Clique em "Novo lançamento".' : ' Não há ciclo Aberto com o seu departamento em Ciclos.');
      return `<div class="onc-barra">
          <label>Ciclo<select onchange="OrionNovoLancamentoApp.filtroCiclo=this.value;OrionNovoLancamentoApp.render()"><option value="">Todos</option>
            ${ciclosVis.map((c) => `<option value="${esc(c.id)}"${c.id === this.filtroCiclo ? ' selected' : ''}>${esc(Ci.rotulo(c))}</option>`).join('')}</select></label>
          ${D.meus.length > 1 ? `<label>Departamento<select onchange="OrionNovoLancamentoApp.filtroDep=this.value;OrionNovoLancamentoApp.render()"><option value="">Todos os meus</option>
            ${D.meus.map((d) => `<option value="${esc(d.id)}"${String(d.id) === this.filtroDep ? ' selected' : ''}>${esc(d.nome)}</option>`).join('')}</select></label>` : ''}
          <span class="onc-esp"></span>
          ${window.OrionNovoPremissas && ciclosVis.length ? `<button type="button" class="btn btn-outline" onclick="OrionNovoLancamentoApp.abrirPremissas()" title="Encargos, benefícios e dissídio, preenchidos por Pessoas">Premissas da folha</button>` : ''}
          <button type="button" class="btn btn-primary cc-atualizar" onclick="OrionNovoLancamentoApp.carregar()"><i data-lucide="refresh-cw"></i> Atualizar</button>
          ${podeNovo && this.podeVer() ? `<button type="button" class="btn btn-primary" onclick="OrionNovoLancamentoApp.iniciarNovo()"><i data-lucide="plus"></i> Novo lançamento</button>` : ''}
        </div>
        <div class="cc-scroll"><table class="cc-table is-confortavel">
          <colgroup><col style="width:22%"><col><col style="width:100px"><col style="width:130px"><col style="width:70px"><col style="width:150px"><col style="width:170px"></colgroup>
          <thead><tr><th>Ciclo</th><th>Departamento</th><th>Tipo</th><th class="is-center">Situação</th><th class="is-right">Linhas</th><th class="is-right">Total do ano</th><th>Atualizado</th></tr></thead>
          <tbody>${linhas || `<tr><td colspan="7" style="text-align:center;padding:30px;white-space:normal;">${esc(vazio)}</td></tr>`}</tbody>
        </table></div>`;
    },

    // ---------------- novo em 3 passos ----------------

    iniciarNovo() {
      const Ci = window.OrionNovoCiclos;
      const abertos = this.D.ciclos.filter((c) => c.situacao === 'aberto' && this.D.meus.some((d) => Ci.participa(c, d.id)));
      const c = abertos.find((x) => x.id === this.filtroCiclo) || abertos[0];
      const deps = c ? this.D.meus.filter((d) => Ci.participa(c, d.id)) : [];
      const dep = deps.find((d) => String(d.id) === this.filtroDep) || deps[0];
      this.novo = { passo: 1, cicloId: c ? c.id : '', depId: dep ? String(dep.id) : '', tipo: 'DESPESAS', partida: 'branco', fonteId: '', fontes: null, comValores: true, previa: null };
      this.erro = ''; this.aviso = '';
      this.render();
    },
    /** Premissas da folha do ciclo do filtro (ou do primeiro ciclo aberto). */
    abrirPremissas() {
      const Ci = window.OrionNovoCiclos;
      const c = this.ciclo(this.filtroCiclo) || this.D.ciclos.find((x) => x.situacao === 'aberto') || this.D.ciclos[0];
      if (c && window.OrionNovoPremissas) window.OrionNovoPremissas.abrir(Object.assign({}, c, { rotulo: Ci.rotulo(c) }), this.D.cad);
    },
    cancelarNovo() { this.novo = null; this.render(); },
    setNovo(k, v) {
      const n = this.novo; n[k] = v;
      if (k === 'cicloId') { const deps = this.depsDoCiclo(v); if (!deps.some((d) => String(d.id) === n.depId)) n.depId = deps[0] ? String(deps[0].id) : ''; }
      if (k === 'cicloId' || k === 'depId' || k === 'tipo') { n.fontes = null; n.fonteId = ''; n.previa = null; }
      if (k === 'partida') { n.fonteId = ''; n.previa = null; if (v !== 'branco' && !n.fontes) return this.carregarFontes(); }
      if (k === 'fonteId' || k === 'comValores') n.previa = null;
      this.render();
    },
    depsDoCiclo(cicloId) { const c = this.ciclo(cicloId); return c ? this.D.meus.filter((d) => window.OrionNovoCiclos.participa(c, d.id)) : []; },
    idNovo() { const n = this.novo; return `${n.cicloId}_${n.depId}_${n.tipo}`; },

    /** Documentos que podem servir de ponto de partida: Órion atual (mesmo departamento e tipo) e lançamentos novos. */
    async carregarFontes() {
      const n = this.novo;
      n.carregandoFontes = true; this.render();
      try {
        const fontes = [];
        for (const [col, nome] of [['orion_orcamentos', 'Orçamento'], ['orion_forecasts', 'Forecast']]) {
          const s = await B().getDocs(B().collection(B().db, col));
          s.forEach((d) => {
            const x = d.data();
            if (!x || x.status === 'Substituído' || String(x.tipo || '').toUpperCase() !== n.tipo) return;
            if (String(x.departamento ? x.departamento.id : '') !== n.depId) return;
            fontes.push({ id: 'orion|' + col + '|' + (x._id || d.id), grupo: 'Órion atual', rotulo: ((r) => (r.indexOf(String(x.ano)) >= 0 ? r : r + ' ' + x.ano))(C().rotuloVersao(x.descricao, col === 'orion_forecasts' ? 'forecast' : 'orcamento')) + ` · ${x.status}`, ano: Number(x.ano) || 0, col, docId: x._id || d.id, blocos: x.blocos || 1 });
          });
        }
        this.D.docs.filter((x) => String(x.departamento.id) === n.depId && x.tipo === n.tipo && x._id !== this.idNovo())
          .forEach((x) => fontes.push({ id: 'novo|' + x._id, grupo: 'Lançamentos novos', rotulo: `${x.ciclo} · ${x.status}`, ano: Number(x.ano) || 0, docId: x._id }));
        fontes.sort((a, b) => b.ano - a.ano || a.rotulo.localeCompare(b.rotulo, 'pt-BR'));
        n.fontes = fontes;
      } catch (e) { this.erro = 'Não deu para ler os documentos de partida: ' + (e.message || e); n.fontes = []; }
      n.carregandoFontes = false;
      this.render();
    },

    async lerLinhasFonte(f) {
      if (f.id.startsWith('novo|')) { const d = this.D.docs.find((x) => x._id === f.docId); return clone((d && d.linhas) || []); }
      const colItens = f.col === 'orion_forecasts' ? 'orion_forecast_itens' : 'orion_orcamento_itens';
      const blocos = [];
      for (let b = 0; b < f.blocos; b++) { const s = await B().getDoc(B().doc(B().db, colItens, `${f.docId}_${b}`)); if (s.exists()) blocos.push(s.data()); }
      return C().juntarBlocos(blocos).itens.map((l) => ({ cc: String(l.cc || ''), plano: String(l.plano || ''), m: (l.m || []).slice(0, 12).map((v) => Number(v) || 0), obs: l.obs || '' }));
    },

    async irPasso(p) {
      const n = this.novo;
      this.erro = '';
      if (p >= 2) {
        if (!n.cicloId || !n.depId) { this.erro = 'Escolha o ciclo e o departamento.'; return this.render(); }
        const existe = this.D.docs.find((x) => x._id === this.idNovo());
        if (existe) {
          if (await confirmar({ titulo: 'Já existe', texto: `Já há um lançamento de ${TIPOS_DOC[n.tipo].toLowerCase()} de ${existe.departamento.nome} neste ciclo (${existe.status}). Abrir esse?`, botao: 'Abrir' })) { this.novo = null; return this.abrirDoc(existe._id); }
          return;
        }
      }
      if (p === 3) {
        if (n.partida !== 'branco' && n.partida !== 'montar' && !n.fonteId) { this.erro = 'Escolha o documento de partida.'; return this.render(); }
        n.previa = { carregando: true }; n.passo = 3; this.render();
        try {
          let linhas = [];
          if (n.partida === 'montar') linhas = await this.montarForecast(n);
          else if (n.partida !== 'branco') linhas = await this.lerLinhasFonte(n.fontes.find((f) => f.id === n.fonteId));
          const fora = [], vistos = new Set(), ok = [];
          linhas.forEach((l) => {
            const k = l.cc + '|' + l.plano;
            if (!l.cc || !l.plano || vistos.has(k)) return;
            vistos.add(k);
            if (!C().lancamentoPermitido(this.D.cad, n.depId, l.cc, l.plano)) { fora.push(l); return; }
            ok.push({ cc: l.cc, plano: l.plano, m: n.comValores || n.partida === 'montar' ? l.m.slice() : new Array(12).fill(0), obs: n.comValores || n.partida === 'montar' ? l.obs || '' : '' });
          });
          n.previa = { linhas: ok, fora, realFora: n.partida === 'montar' ? fora.reduce((t, l) => t + l.m.slice(0, mesesRealizado(this.ciclo(n.cicloId))).reduce((x, v) => x + v, 0), 0) : 0 };
        } catch (e) { n.previa = null; n.passo = 2; this.erro = 'Não deu para ler o documento de partida: ' + (e.message || e); }
        return this.render();
      }
      n.passo = p;
      this.render();
    },

    htmlNovo() {
      const n = this.novo, Ci = window.OrionNovoCiclos;
      const passos = ['Ciclo e departamento', 'Ponto de partida', 'Conferir e criar'].map((t, i) => `<div class="nlc-passo ${n.passo === i + 1 ? 'is-on' : n.passo > i + 1 ? 'is-ok' : ''}">${i + 1}. ${t}</div>`).join('');
      const abertos = this.D.ciclos.filter((c) => c.situacao === 'aberto' && this.D.meus.some((d) => Ci.participa(c, d.id)));
      let corpo = '';
      if (n.passo === 1) {
        const deps = this.depsDoCiclo(n.cicloId);
        corpo = `<div class="nlc-caixa"><h3>Para qual ciclo e departamento?</h3><div class="onc-barra" style="margin:0">
          <label>Ciclo (só os abertos)<select onchange="OrionNovoLancamentoApp.setNovo('cicloId', this.value)">${abertos.map((c) => `<option value="${esc(c.id)}"${c.id === n.cicloId ? ' selected' : ''}>${esc(Ci.rotulo(c))}</option>`).join('')}</select></label>
          <label>Departamento<select onchange="OrionNovoLancamentoApp.setNovo('depId', this.value)"${deps.length > 1 ? '' : ' disabled'}>${deps.map((d) => `<option value="${esc(d.id)}"${String(d.id) === n.depId ? ' selected' : ''}>${esc(d.nome)}</option>`).join('')}</select></label>
          <label>Tipo<select onchange="OrionNovoLancamentoApp.setNovo('tipo', this.value)">${Object.keys(TIPOS_DOC).map((k) => `<option value="${k}"${k === n.tipo ? ' selected' : ''}>${TIPOS_DOC[k]}</option>`).join('')}</select></label>
        </div>${this.htmlPrazoCiclo(this.ciclo(n.cicloId))}</div>
        <div class="nlc-pe"><button type="button" class="btn btn-outline" onclick="OrionNovoLancamentoApp.cancelarNovo()">Cancelar</button>
          <button type="button" class="btn btn-primary" onclick="OrionNovoLancamentoApp.irPasso(2)">Próximo ›</button></div>`;
      } else if (n.passo === 2) {
        const op = (k, t, s) => `<div class="nlc-op ${n.partida === k ? 'is-on' : ''}" onclick="OrionNovoLancamentoApp.setNovo('partida','${k}')"><input type="radio"${n.partida === k ? ' checked' : ''}><div><b>${t}</b><span>${s}</span></div></div>`;
        const fontes = (n.fontes || []).filter((f) => (n.partida === 'montar' ? true : n.partida === 'orion' ? f.id.startsWith('orion|') : f.id.startsWith('novo|')));
        const sel = n.partida === 'branco' ? '' : n.carregandoFontes ? '<div class="onc-aviso is-info">Lendo os documentos…</div>'
          : n.partida === 'montar' ? `<div class="onc-barra" style="margin:8px 0 0"><label>Meses seguintes vêm de<select style="min-width:360px" onchange="OrionNovoLancamentoApp.setNovo('fonteId', this.value)"><option value="">Em branco</option>${fontes.map((f) => `<option value="${esc(f.id)}"${f.id === n.fonteId ? ' selected' : ''}>${esc(f.grupo + ' · ' + f.rotulo)}</option>`).join('')}</select></label></div>`
          : fontes.length ? `<div class="onc-barra" style="margin:8px 0 0"><label>Documento<select style="min-width:360px" onchange="OrionNovoLancamentoApp.setNovo('fonteId', this.value)"><option value="">Escolha…</option>${fontes.map((f) => `<option value="${esc(f.id)}"${f.id === n.fonteId ? ' selected' : ''}>${esc(f.rotulo)}</option>`).join('')}</select></label>
              <label style="flex-direction:row;align-items:center;gap:6px;height:40px"><input type="checkbox"${n.comValores ? ' checked' : ''} onchange="OrionNovoLancamentoApp.setNovo('comValores', this.checked)"> Trazer os valores (sem marcar, só as linhas)</label></div>`
          : `<div class="onc-aviso is-info">Nenhum documento de ${TIPOS_DOC[n.tipo].toLowerCase()} deste departamento para copiar.</div>`;
        corpo = `<div class="nlc-caixa"><h3>Começar de onde?</h3>
          ${op('branco', 'Em branco', 'Sem linhas: você inclui centro e plano um a um ou cola do Excel.')}
          ${op('orion', 'Copiar de um documento do Órion atual', 'Orçamento ou forecast já gravado do mesmo departamento e tipo (o documento original não muda).')}
          ${op('novo', 'Copiar de outro lançamento novo', 'Um lançamento deste departamento em outro ciclo.')}
          ${mesesRealizado(this.ciclo(n.cicloId)) ? op('montar', `Montar sozinho: realizado de jan a ${MESES[mesesRealizado(this.ciclo(n.cicloId)) - 1]} + o resto do ano`, 'Jan até o mês do corte = realizado do departamento no Sienge (departamento de cada título, a mesma leitura do Acompanhamento por área). Os meses seguintes vêm do documento que você escolher (ou ficam em branco).') : ''}
          ${sel}</div>
        <div class="nlc-pe"><button type="button" class="btn btn-outline" onclick="OrionNovoLancamentoApp.irPasso(1)">‹ Voltar</button>
          <button type="button" class="btn btn-primary" onclick="OrionNovoLancamentoApp.irPasso(3)">Próximo ›</button></div>`;
      } else {
        const c = this.ciclo(n.cicloId), d = this.depDoCad(n.depId), p = n.previa || {};
        const fonteDoc = ((n.fontes || []).find((f) => f.id === n.fonteId) || {}).rotulo;
        const fonte = n.partida === 'branco' ? 'Em branco' : n.partida === 'montar' ? `Realizado de jan a ${MESES[mesesRealizado(c) - 1]} + ${fonteDoc ? fonteDoc + ' nos meses seguintes' : 'meses seguintes em branco'}` : fonteDoc + (n.comValores ? ' (com valores)' : ' (só as linhas)');
        const nR = mesesRealizado(c), somaAte = (ls, a, b) => (ls || []).reduce((t, l) => t + l.m.slice(a, b).reduce((x, v) => x + v, 0), 0);
        corpo = p.carregando ? `<div class="onc-aviso is-info">${esc(p.passo || 'Lendo o documento de partida…')}</div>` : `<div class="nlc-caixa"><h3>Conferir antes de criar</h3><div class="nlc-resumo">
            <div>Ciclo</div><div>${esc(Ci.rotulo(c))}</div><div>Departamento</div><div>${esc(d ? d.nome : '')}</div>
            <div>Tipo</div><div>${esc(TIPOS_DOC[n.tipo])}</div><div>Ponto de partida</div><div>${esc(fonte)}</div>
            <div>Linhas</div><div>${(p.linhas || []).length}</div><div>Total do ano</div><div>${C().fmtReais(this.total(p.linhas))}</div>
            ${n.partida === 'montar' ? `<div>Realizado jan a ${MESES[nR - 1]}</div><div>${C().fmtReais(somaAte(p.linhas, 0, nR))}${p.realFora ? ` <span class="onc-mini">(fora: ${C().fmtReais(p.realFora)} em linhas que o departamento não orça)</span>` : ''}</div><div>Meses seguintes</div><div>${C().fmtReais(somaAte(p.linhas, nR, 12))}</div>` : ''}
            ${mesesRealizado(c) ? `<div>Meses de realizado</div><div>jan a ${MESES[mesesRealizado(c) - 1]} ficam travados (forecast ${esc(c.versao)}).</div>` : ''}
          </div>
          ${(p.fora || []).length ? `<div class="onc-aviso is-erro" style="margin-top:10px">${p.fora.length} linha(s) ficaram de fora porque o departamento não orça essa combinação de centro e plano (cadastro de Departamentos): ${esc(p.fora.slice(0, 5).map((l) => l.cc + ' + ' + l.plano).join('; '))}${p.fora.length > 5 ? '…' : ''}</div>` : ''}
          </div>
          <div class="nlc-pe"><button type="button" class="btn btn-outline" onclick="OrionNovoLancamentoApp.irPasso(2)">‹ Voltar</button>
            <button type="button" class="btn btn-primary" onclick="OrionNovoLancamentoApp.criar()"${this.salvando ? ' disabled' : ''}>Criar lançamento</button></div>`;
      }
      return `<div class="nlc-passos">${passos}</div>${corpo}`;
    },

    /** Departamento do Integra para o departamento do Sienge do título: mesma regra de deptDoRealizado da tela por área
     * (de-para do cadastro por id e nome do Sienge, depois o nome; sem par = Controladoria). */
    mapaDepartamento() {
      const norm = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
      const cad = this.D.cad || {}, porNome = {};
      (cad.departamentos || []).forEach((d) => { porNome[norm(d.nome)] = String(d.id); });
      const resto = porNome[norm('Controladoria')] || '';
      const porSienge = {}, porNomeSienge = {};
      (cad.depara || []).forEach((r) => {
        const alvo = r.departamento == null || r.departamento === '' ? resto : String(r.departamento);
        if (r.sienge_department_id != null && r.sienge_department_id !== '') porSienge[String(r.sienge_department_id)] = alvo;
        if (r.nome_sienge) porNomeSienge[norm(r.nome_sienge)] = alvo;
      });
      return (s) => (!s ? resto : porSienge[s.id] || porNomeSienge[norm(s.nome)] || porNome[norm(s.nome)] || resto);
    },

    /** Forecast montado sozinho: meses 1..N = realizado do departamento (títulos do departamento no Sienge, contas da Visão DFC;
     * despesas = contas que começam com 2, com o sinal trocado para positivo; receitas = contas que começam com 1); meses N+1..12
     * = o documento escolhido (ou zero). Lê pelo OrionRealizado.buscarRapidoDept (resumo gravado + o que falta no Sienge). */
    async montarForecast(n) {
      const c = this.ciclo(n.cicloId), N = mesesRealizado(c), R = window.OrionRealizado;
      if (!R || typeof R.buscarRapidoDept !== 'function') throw new Error('A leitura do realizado não está nesta página.');
      const todosCcs = [...new Set(((this.D.cad && this.D.cad.departamentos) || []).flatMap((d) => d.ccs || []))];
      const empresas = R.empresasDosCcs(todosCcs);
      if (!empresas.length) throw new Error('O cadastro de centros de custo ainda não carregou. Abra uma tela do Orçamento e tente de novo.');
      n.previa = { carregando: true, passo: `Lendo o realizado de jan a ${MESES[N - 1]}/${c.ano} de ${empresas.length} empresa(s). A primeira leitura do ano pode levar alguns minutos.` };
      this.render();
      const r = await R.buscarRapidoDept(Number(c.ano), N, empresas);
      const depDe = this.mapaDepartamento(), desp = n.tipo === 'DESPESAS';
      const mapa = new Map();
      (r.alocacoes || []).forEach((a) => {
        if (a.mes < 1 || a.mes > N || depDe(a.dep) !== String(n.depId)) return;
        if (!String(a.plano).startsWith(desp ? '2' : '1')) return;
        const k = a.cc + '|' + a.plano;
        if (!mapa.has(k)) mapa.set(k, { cc: String(a.cc), plano: String(a.plano), m: new Array(12).fill(0), obs: '' });
        mapa.get(k).m[a.mes - 1] += Math.round((Number(a.valor) || 0) * 100) * (desp ? -1 : 1);
      });
      if (n.fonteId) {
        const resto = await this.lerLinhasFonte(n.fontes.find((f) => f.id === n.fonteId));
        resto.forEach((l) => {
          const k = l.cc + '|' + l.plano;
          if (!mapa.has(k)) mapa.set(k, { cc: l.cc, plano: l.plano, m: new Array(12).fill(0), obs: l.obs || '' });
          const x = mapa.get(k);
          for (let m = N; m < 12; m++) x.m[m] += Number(l.m[m]) || 0;
        });
      }
      return [...mapa.values()].filter((l) => l.m.some((v) => v));
    },

    htmlPrazoCiclo(c) {
      if (!c) return '';
      const p = (window.OrionNovoCiclos.prazos(c) || []).find((x) => x.chave === 'lancamento');
      if (!p || !p.inicio) return '';
      const br = (iso) => iso.split('-').reverse().join('/');
      return `<div class="onc-mini" style="margin-top:8px;font-size:0.76rem">Lançamento das áreas: ${br(p.inicio)} a ${br(p.fim)}.</div>`;
    },

    async criar() {
      const n = this.novo, c = this.ciclo(n.cicloId), d = this.depDoCad(n.depId);
      if (!n.previa || !n.previa.linhas || this.salvando) return;
      this.salvando = true; this.render();
      try {
        const id = this.idNovo();
        if (await this.lerDoc(id)) throw new Error('Outra pessoa acabou de criar este lançamento. Clique em Atualizar.');
        const agora = agoraIso(), quem = email();
        const doc = {
          cicloId: c.id, ciclo: window.OrionNovoCiclos.rotulo(c), cicloTipo: c.tipo, ano: Number(c.ano), versao: c.versao || '',
          departamento: { id: d.id, nome: d.nome }, tipo: n.tipo, status: 'Rascunho', linhas: n.previa.linhas,
          origem: n.partida === 'branco' ? { tipo: 'branco' } : n.partida === 'montar' ? { tipo: 'montar', id: n.fonteId || '', rotulo: 'Realizado + ' + (((n.fontes || []).find((f) => f.id === n.fonteId) || {}).rotulo || 'meses em branco'), comValores: false, realizadoAte: mesesRealizado(c) } : { tipo: n.partida, id: n.fonteId, rotulo: ((n.fontes || []).find((f) => f.id === n.fonteId) || {}).rotulo || '', comValores: !!n.comValores },
          rev: 1, criado_em: agora, criado_por: quem, alterado_em: agora, alterado_por: quem,
          historico: [{ em: agora, por: quem, acao: 'criar', de: '', para: 'Rascunho', motivo: '' }]
        };
        await B().setDoc(B().doc(B().db, COL, id), doc);
        this.D.docs.push(Object.assign({ _id: id }, doc));
        this.novo = null;
        toast('Lançamento criado.');
        this.abrirDoc(id);
      } catch (e) { this.erro = e.message || String(e); }
      this.salvando = false;
      this.render();
    },

    // ---------------- grade ----------------

    abrirDoc(id) {
      const doc = this.D.docs.find((x) => x._id === id);
      if (!doc) return;
      this.aberto = doc; this.erros = []; this.aviso = ''; this.erro = ''; this.sujo = false;
      const ord = (a, b) => String(a.cc).localeCompare(String(b.cc), 'pt-BR', { numeric: true }) || String(a.plano).localeCompare(String(b.plano), 'pt-BR', { numeric: true });
      this.ed = { linhas: clone(doc.linhas || []).sort(ord), busca: '' };
      this.render();
    },
    async voltar() {
      if (this.sujo && !(await confirmar({ titulo: 'Sair sem salvar', texto: 'Há alterações não salvas neste lançamento. Sair e perder as alterações?', botao: 'Sair sem salvar', perigo: true }))) return;
      this.aberto = null; this.ed = null; this.sujo = false; this.render();
    },

    htmlGrade() {
      const a = this.aberto, e = this.ed, Ci = window.OrionNovoCiclos;
      const motivo = this.motivoSemEdicao(a), pode = !motivo;
      const trav = this.travados(a);
      const tots = new Array(12).fill(0);
      e.linhas.forEach((l) => l.m.forEach((v, i) => { tots[i] += Number(v) || 0; }));
      const q = String(e.busca || '').trim().toLowerCase();
      const corpo = e.linhas.map((l, i) => {
        const nc = this.nomeCc(l.cc), np = this.nomePl(l.plano);
        const vis = !q || `${l.cc} ${nc} ${l.plano} ${np} ${l.obs || ''}`.toLowerCase().indexOf(q) >= 0;
        const cels = l.m.map((v, m) => `<td class="is-cel"><input class="nlc-v" data-i="${i}" data-m="${m}" value="${v ? C().fmtReais(v) : ''}"${!pode || trav.has(m + 1) ? ' disabled' : ''}
          onchange="OrionNovoLancamentoApp.setValor(${i},${m},this.value)" onkeydown="OrionNovoLancamentoApp.tecla(event,${i},${m})" onpaste="OrionNovoLancamentoApp.colar(event,${i},${m})" onfocus="this.select()"></td>`).join('');
        return `<tr data-linha="${i}"${vis ? '' : ' style="display:none"'}><td title="${esc(l.cc + ' ' + nc)}"><b>${esc(l.cc)}</b> ${esc(nc)}</td><td title="${esc(l.plano + ' ' + np)}"><b>${esc(l.plano)}</b> ${esc(np)}</td>${cels}
          <td class="is-right" id="nlc-t-${i}">${C().fmtReais(C().somaMeses(l.m))}</td>
          <td class="is-cel"><input class="nlc-obs" value="${esc(l.obs || '')}"${pode ? '' : ' disabled'} onchange="OrionNovoLancamentoApp.setObs(${i}, this.value)"></td>
          <td class="is-x">${pode ? `<button type="button" title="Distribuir um total do ano nos meses abertos" onclick="OrionNovoLancamentoApp.distribuir(${i})">÷</button><button type="button" title="Remover a linha" onclick="OrionNovoLancamentoApp.remover(${i})">✕</button>` : ''}</td></tr>`;
      }).join('');
      const hist = (a.historico || []).slice(-1)[0];
      const devolvido = hist && hist.para === 'Rascunho' && hist.de === 'Em aprovação';
      return `<div class="nlc-cab"><button type="button" class="btn btn-outline" style="height:36px" onclick="OrionNovoLancamentoApp.voltar()">‹ Voltar</button>
          <span class="nlc-tit">${esc(a.departamento.nome)} · ${esc(TIPOS_DOC[a.tipo])}</span><span>${esc(this.ciclo(a.cicloId) ? Ci.rotulo(this.ciclo(a.cicloId)) : a.ciclo)}</span>${this.seloStatus(a.status)}
          <span class="onc-mini" style="font-size:0.74rem">Atualizado ${esc(dataHoraBr(a.alterado_em))} por ${esc(a.alterado_por || '–')}</span></div>
        ${devolvido ? `<div class="onc-aviso is-erro">Devolvido para ajuste por ${esc(hist.por)} em ${esc(dataHoraBr(hist.em))}${hist.motivo ? ': "' + esc(hist.motivo) + '"' : '.'}</div>` : ''}
        ${motivo ? `<div class="onc-aviso is-info">${esc(motivo)}</div>` : ''}
        ${this.erros.length ? `<div class="nlc-erros"><b>Não foi gravado:</b><ul>${this.erros.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
        <div class="onc-barra">
          <label>Buscar<input type="search" style="height:40px;box-sizing:border-box;padding:0 10px;border:1px solid #cbd5e1;border-radius:8px;min-width:240px" value="${esc(e.busca)}" placeholder="centro, plano ou observação" oninput="OrionNovoLancamentoApp.buscar(this.value)"></label>
          <span class="onc-esp"></span>
          ${window.OrionNovoFolha && a.tipo === 'DESPESAS' ? `<button type="button" class="btn btn-outline" onclick="OrionNovoFolha.abrir()" title="Pessoas × salário do departamento; calcula salário, encargos e benefícios com as premissas de Pessoas">Folha pelo quadro${(this.ed.quadro || a.quadro || []).length ? ` (${(this.ed.quadro || a.quadro).length})` : ''}</button>` : ''}
          ${pode ? `<button type="button" class="btn btn-primary" onclick="OrionNovoLancamentoApp.salvar()"${this.salvando ? ' disabled' : ''}><i data-lucide="save"></i> ${this.salvando ? 'Salvando…' : 'Salvar'}</button>
            <button type="button" class="btn btn-primary" onclick="OrionNovoLancamentoApp.enviar()"${this.salvando ? ' disabled' : ''}><i data-lucide="send"></i> Enviar para aprovação</button>` : ''}
          ${a.status === 'Aprovado' && this.podePedirReabertura(a) ? `<button type="button" class="btn btn-outline" onclick="OrionNovoLancamentoApp.pedirReabertura()">Pedir reabertura</button>` : ''}
        </div>
        ${pode ? `<div class="nlc-inc" id="nlc-inc"></div>` : ''}
        <div class="cc-scroll nlc-grade"><table class="cc-table">
          <colgroup><col class="c-cc"><col class="c-pl">${MESES.map(() => '<col class="c-m">').join('')}<col class="c-t"><col class="c-obs"><col class="c-x"></colgroup>
          <thead><tr><th>Centro de custo</th><th>Plano financeiro</th>${MESES.map((m, i) => `<th class="is-right${trav.has(i + 1) ? ' is-trav' : ''}" title="${trav.has(i + 1) ? 'Mês travado (fechado ou realizado do forecast)' : ''}">${m}</th>`).join('')}<th class="is-right">Total</th><th>Observação</th><th></th></tr></thead>
          <tbody>${corpo || `<tr><td colspan="17" style="text-align:center;padding:30px;white-space:normal;">Nenhuma linha. ${pode ? 'Inclua centro e plano acima.' : ''}</td></tr>`}</tbody>
          <tfoot><tr><td colspan="2">Total</td>${tots.map((v, m) => `<td class="is-right" id="nlc-f-${m}">${C().fmtReais(v, true)}</td>`).join('')}<td class="is-right" id="nlc-ft">${C().fmtReais(tots.reduce((s, v) => s + v, 0), true)}</td><td colspan="2"></td></tr></tfoot>
        </table></div>
        <div class="onc-mini" style="margin-top:6px;font-size:0.72rem">Enter desce para a linha de baixo (Shift+Enter sobe). Dá para colar um bloco do Excel (meses nas colunas). Meses em cinza estão travados.</div>`;
    },

    /** Barra "Incluir linha": centro de custo do departamento e, depois, os planos permitidos para ele. */
    ligarInclusao() {
      const box = document.getElementById('nlc-inc');
      if (!box || !window.MlSelectUnico) return;
      const a = this.aberto, d = this.depDoCad(a.departamento.id);
      const ccs = (d && d.ccs) || [];
      const inc = this._inc || (this._inc = { cc: '', plano: '' });
      const usados = new Set(this.ed.linhas.map((l) => l.cc + '|' + l.plano));
      const planos = inc.cc ? ((d && d.planos) || []).filter((p) => C().lancamentoPermitido(this.D.cad, a.departamento.id, inc.cc, p) && !usados.has(inc.cc + '|' + p)) : [];
      box.innerHTML = MlSelectUnico.html({ id: 'nlc-cc', label: 'Incluir linha: centro de custo', items: ccs.map((c) => ({ id: String(c), label: this.nomeCc(c) || c })), selectedId: inc.cc, largura: '330px' })
        + MlSelectUnico.html({ id: 'nlc-pl', label: 'Plano financeiro', items: planos.map((p) => ({ id: String(p), label: this.nomePl(p) || p })), selectedId: inc.plano, largura: '330px' })
        + `<button type="button" class="btn btn-primary" onclick="OrionNovoLancamentoApp.incluir()"${inc.cc && inc.plano ? '' : ' disabled'}>Incluir</button>`
        + (inc.cc && !planos.length ? '<span class="onc-mini" style="font-size:0.74rem;align-self:center">Nenhum plano livre para este centro no cadastro do departamento.</span>' : '');
      MlSelectUnico.bind('nlc-cc', { onSelect: (id) => { inc.cc = id; inc.plano = ''; this.ligarInclusao(); } });
      MlSelectUnico.bind('nlc-pl', { onSelect: (id) => { inc.plano = id; this.ligarInclusao(); } });
    },
    incluir() {
      const inc = this._inc || {};
      if (!inc.cc || !inc.plano) return;
      if (this.ed.linhas.some((l) => l.cc === inc.cc && l.plano === inc.plano)) return toast('Essa combinação já está no lançamento.', 'error');
      this.ed.linhas.push({ cc: inc.cc, plano: inc.plano, m: new Array(12).fill(0), obs: '' });
      this.ed.linhas.sort((a, b) => String(a.cc).localeCompare(String(b.cc), 'pt-BR', { numeric: true }) || String(a.plano).localeCompare(String(b.plano), 'pt-BR', { numeric: true }));
      inc.plano = '';
      this.sujo = true;
      this.render();
    },
    async remover(i) {
      const l = this.ed.linhas[i];
      if (!l) return;
      const trav = this.travados(this.aberto);
      if (l.m.some((v, m) => v && trav.has(m + 1))) return toast('A linha tem valor em mês travado e não pode ser removida.', 'error');
      if (!(await confirmar({ titulo: 'Remover linha', texto: `Remover ${l.cc} + ${l.plano} (${C().fmtReais(C().somaMeses(l.m))})?`, botao: 'Remover', perigo: true }))) return;
      this.ed.linhas.splice(i, 1);
      this.sujo = true;
      this.render();
    },
    async distribuir(i) {
      const l = this.ed.linhas[i], trav = this.travados(this.aberto);
      const abertos = MESES.map((_, m) => m).filter((m) => !trav.has(m + 1));
      if (!l || !abertos.length) return;
      const v = window.MlJanela ? await window.MlJanela.pedirTexto({ titulo: 'Distribuir nos meses', texto: `${l.cc} + ${l.plano}: o valor é dividido igualmente nos ${abertos.length} meses abertos (os centavos que sobram vão para o último).`, rotulo: 'Total a distribuir (R$)', botao: 'Distribuir' }) : window.prompt('Total a distribuir (R$)');
      if (v == null) return;
      if (!C().numeroValido(v)) return toast(`"${v}" não é um número.`, 'error');
      const tot = C().centavosDigitado(v), parte = Math.trunc(tot / abertos.length);
      abertos.forEach((m, k) => { l.m[m] = k === abertos.length - 1 ? tot - parte * (abertos.length - 1) : parte; });
      this.sujo = true;
      this.render();
    },
    buscar(v) {
      this.ed.busca = v;
      const q = String(v || '').trim().toLowerCase();
      document.querySelectorAll('.nlc-grade tr[data-linha]').forEach((tr) => {
        const l = this.ed.linhas[Number(tr.getAttribute('data-linha'))];
        tr.style.display = !q || `${l.cc} ${this.nomeCc(l.cc)} ${l.plano} ${this.nomePl(l.plano)} ${l.obs || ''}`.toLowerCase().indexOf(q) >= 0 ? '' : 'none';
      });
    },
    setObs(i, v) { if (this.ed.linhas[i]) { this.ed.linhas[i].obs = String(v || ''); this.sujo = true; } },
    setValor(i, m, valor) {
      const l = this.ed.linhas[i];
      if (!l || this.travados(this.aberto).has(m + 1)) return;
      const inp = document.querySelector(`.nlc-grade input[data-i="${i}"][data-m="${m}"]`);
      if (!C().numeroValido(valor)) {
        if (inp) { inp.value = l.m[m] ? C().fmtReais(l.m[m]) : ''; inp.style.outline = '2px solid #dc2626'; inp.title = `"${valor}" não é um número: ficou o valor anterior.`; }
        return toast(`"${valor}" não é um número. Ficou o valor anterior.`, 'error');
      }
      l.m[m] = C().centavosDigitado(valor);
      this.sujo = true;
      if (inp) { inp.style.outline = ''; inp.title = ''; inp.value = l.m[m] ? C().fmtReais(l.m[m]) : ''; }
      const put = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = C().fmtReais(v, true); };
      const t = document.getElementById('nlc-t-' + i); if (t) t.textContent = C().fmtReais(C().somaMeses(l.m));
      const col = this.ed.linhas.reduce((s, x) => s + (Number(x.m[m]) || 0), 0);
      put('nlc-f-' + m, col);
      put('nlc-ft', this.total(this.ed.linhas));
    },
    visiveis() { return [...document.querySelectorAll('.nlc-grade tr[data-linha]')].filter((tr) => tr.style.display !== 'none').map((tr) => Number(tr.getAttribute('data-linha'))); },
    tecla(ev, i, m) {
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      ev.target.dispatchEvent(new Event('change'));
      const vis = this.visiveis(), p = vis.indexOf(i) + (ev.shiftKey ? -1 : 1);
      if (p < 0 || p >= vis.length) return;
      const prox = document.querySelector(`.nlc-grade input[data-i="${vis[p]}"][data-m="${m}"]`);
      if (prox && !prox.disabled) { prox.focus(); prox.select(); }
    },
    colar(ev, i, m) {
      const txt = (ev.clipboardData || window.clipboardData).getData('text');
      if (!/[\t\n]/.test(String(txt || '').trim())) return;
      ev.preventDefault();
      const vis = this.visiveis(), ini = vis.indexOf(i);
      let ruins = 0;
      String(txt).replace(/\r/g, '').replace(/\n$/, '').split('\n').forEach((linha, r) => {
        const li = vis[ini + r];
        if (li == null) return;
        linha.split('\t').forEach((v, c) => {
          const mm = m + c;
          if (mm > 11 || this.travados(this.aberto).has(mm + 1)) return;
          if (!C().numeroValido(v)) { ruins++; return; }
          this.setValor(li, mm, v);
        });
      });
      if (ruins) toast(`${ruins} célula(s) coladas não eram número e ficaram com o valor anterior.`, 'error');
    },

    /** Grava se a rev no banco ainda for a lida. Devolve true quando gravou. */
    async gravar(mudar) {
      const a = this.aberto, e = this.ed;
      if (this.motivoSemEdicao(a)) return false;
      this.erros = C().validarLinhas(e.linhas, a.linhas || [], { fechados: [...this.travados(a)], cadDepartamentos: this.D.cad, departamentoId: a.departamento.id });
      if (this.erros.length) { this.render(); return false; }
      if (a.tipo === 'DESPESAS') {
        const ant = new Map((a.linhas || []).map((l) => [l.cc + '|' + l.plano, l]));
        const neg = [];
        e.linhas.forEach((l) => l.m.forEach((v, mi) => { const o = ant.get(l.cc + '|' + l.plano); if (v < 0 && !(o && o.m[mi] === v)) neg.push(`${l.cc} · ${l.plano} · ${MESES[mi]}: ${C().fmtReais(v)}`); }));
        if (neg.length && !(await confirmar({ titulo: 'Valor negativo em despesa', texto: `Há ${neg.length} valor(es) negativo(s) numa despesa (negativo reduz o gasto):\n${neg.slice(0, 6).join('\n')}${neg.length > 6 ? '\n…' : ''}\n\nGravar assim mesmo?`, botao: 'Gravar assim mesmo' }))) return false;
      }
      this.salvando = true; this.render();
      try {
        const atual = await this.lerDoc(a._id);
        if (!atual) throw new Error('O lançamento não existe mais no banco. Clique em Atualizar.');
        if (Number(atual.rev) !== Number(a.rev)) throw new Error(`${atual.alterado_por || 'Outra pessoa'} gravou este lançamento em ${dataHoraBr(atual.alterado_em)}, depois que você abriu. Suas alterações não foram gravadas: volte, clique em Atualizar e refaça.`);
        if (mudar && atual.status !== a.status) throw new Error('A situação do lançamento mudou. Clique em Atualizar.');
        const agora = agoraIso(), quem = email();
        const novo = Object.assign({}, atual, {
          linhas: e.linhas.map((l) => ({ cc: l.cc, plano: l.plano, m: l.m.map((v) => Number(v) || 0), obs: l.obs || '' })),
          ...(e.quadro ? { quadro: e.quadro } : {}),
          rev: Number(atual.rev || 0) + 1, alterado_em: agora, alterado_por: quem,
          historico: (atual.historico || []).concat([{ em: agora, por: quem, acao: mudar ? mudar.acao : 'salvar', de: atual.status, para: mudar ? mudar.para : atual.status, motivo: '', linhas: e.linhas.length, total: this.total(e.linhas) }])
        });
        if (mudar) novo.status = mudar.para;
        delete novo._id;
        await B().setDoc(B().doc(B().db, COL, a._id), novo);
        const idx = this.D.docs.findIndex((x) => x._id === a._id);
        const salvo = Object.assign({ _id: a._id }, novo);
        if (idx >= 0) this.D.docs[idx] = salvo; else this.D.docs.push(salvo);
        this.aberto = salvo; this.sujo = false; this.erros = [];
        this.salvando = false;
        return true;
      } catch (err) { this.erro = err.message || String(err); this.salvando = false; this.render(); return false; }
    },
    /** Lançamento Aprovado: quem é do departamento pede reabertura (com motivo); quem aprova aceita ou recusa na tela Aprovar. */
    podePedirReabertura(doc) {
      const c = this.ciclo(doc.cicloId);
      return !!c && c.situacao === 'aberto' && this.podeVer() && this.souDoDep(doc.departamento.id);
    },
    async pedirReabertura() {
      const a = this.aberto;
      if (!a || a.status !== 'Aprovado' || !this.podePedirReabertura(a)) return;
      const motivo = window.MlJanela ? await window.MlJanela.pedirTexto({ titulo: 'Pedir reabertura', texto: `${TIPOS_DOC[a.tipo]} de ${a.departamento.nome} está Aprovado. Quem aprova recebe o pedido na tela Aprovar.`, rotulo: 'Motivo da reabertura', botao: 'Pedir reabertura', obrigatorio: true }) : window.prompt('Motivo da reabertura');
      if (motivo == null || !String(motivo).trim()) return;
      try {
        const atual = await this.lerDoc(a._id);
        if (!atual || Number(atual.rev) !== Number(a.rev) || atual.status !== 'Aprovado') throw new Error('O lançamento mudou desde que você abriu. Clique em Atualizar.');
        const agora = agoraIso(), quem = email();
        const novo = Object.assign({}, atual, { status: 'Reabertura pedida', rev: Number(atual.rev || 0) + 1, alterado_em: agora, alterado_por: quem,
          historico: (atual.historico || []).concat([{ em: agora, por: quem, acao: 'pedir_reabertura', de: 'Aprovado', para: 'Reabertura pedida', motivo: String(motivo).trim() }]) });
        delete novo._id;
        await B().setDoc(B().doc(B().db, COL, a._id), novo);
        const salvo = Object.assign({ _id: a._id }, novo), i = this.D.docs.findIndex((x) => x._id === a._id);
        if (i >= 0) this.D.docs[i] = salvo;
        this.aberto = salvo;
        toast('Pedido de reabertura enviado.');
      } catch (e) { this.erro = e.message || String(e); }
      this.render();
    },
    async salvar() { if (await this.gravar(null)) { toast('Lançamento salvo.'); this.render(); } },
    async enviar() {
      const a = this.aberto;
      if (!this.ed.linhas.length) return toast('O lançamento não tem linhas.', 'error');
      if (!(await confirmar({ titulo: 'Enviar para aprovação', texto: `Enviar ${TIPOS_DOC[a.tipo].toLowerCase()} de ${a.departamento.nome} (${C().fmtReais(this.total(this.ed.linhas))} no ano) para o diretor ou gerente aprovar? Depois de enviado, só volta a editar se for devolvido.`, botao: 'Enviar' }))) return;
      if (await this.gravar({ acao: 'enviar', para: 'Em aprovação' })) { toast('Enviado para aprovação.'); this.render(); }
    }
  };

  window.OrionNovoLancamentoApp = App;
  window.OrionNovoLancamento = { COL, TIPOS_DOC, MESES, mesesRealizado, listar: () => App.listar(), total: (l) => App.total(l) };
  document.addEventListener('tabChanged', (e) => { if (e.detail === TAB) App.abrir(); });
})();
