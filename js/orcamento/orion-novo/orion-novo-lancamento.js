/* Órion › Orçamento e Forecast › Lançamento (16/12/2026, proposta de orçamento e forecast, Tela 2).
 *
 * Decisão do Marcelo (16/12/2026): na fase de teste o lançamento novo grava SEPARADO, em orion_novo_lancamentos.
 * O Acompanhamento por área, os relatórios e os documentos atuais do Órion (orion_orcamentos / orion_forecasts) não
 * mudam; a passagem para os documentos atuais será feita depois da validação.
 *
 * Um lançamento = ciclo × departamento × tipo (DESPESAS | RECEITAS); id "<cicloId>_<depId>_<tipo>".
 *   { _id, cicloId, ciclo, cicloTipo, ano, versao, departamento: {id, nome}, tipo, status, linhas: [{cc, plano, m[12] centavos, obs}],
 *     origem, rev, criado_em/por, alterado_em/por, historico: [{em, por, acao, de, para, motivo}] }
 * Status: Rascunho → Em aprovação → Aprovado (a tela Aprovar faz a aprovação, a devolução e a reabertura).
 * Versões (18/12/2026, decisão do Marcelo): o mesmo ciclo × departamento × tipo pode ter versões para simular
 * ("Produto X em julho"); id "<cicloId>_<depId>_<tipo>__v<N>", campos versao_n, versao_nome, versao_de. Só uma vale:
 * a marcada valendo:true (a de valendo_em mais recente, se houver duas); sem marca, a principal (id sem "__v").
 * Receitas de Pessoas com par_despesas:true (devolução da folha reembolsável, 22/12/2026) andam com as despesas da mesma
 * versão: nunca são definidas como vigentes sozinhas; trocar as despesas troca as duas (parDe, motivoSemValendo, marcarValendo).
 * Só a VALENDO entra nas leituras do orçamento (OrionNovoLancamento.valendo). Marcar = Controladoria
 * (sub_orion_novo_central_acessar) ou administrador, só versão Aprovada, com motivo.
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
  const TIPOS_DOC = { DESPESAS: 'Despesas', RECEITAS: 'Receitas', VENDAS: 'Vendas e distratos' };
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

  // ---------------- versões e VALENDO ----------------
  const chave = (x) => `${x.cicloId}|${x.departamento ? x.departamento.id : ''}|${x.tipo}`;
  const ehPrincipal = (x) => String(x._id || '').indexOf('__v') < 0;
  const nomeVersao = (x) => (x && x.versao_nome) || 'Principal';
  /** Nome da ação no histórico. Na tela o nome é "vigente" (22/12/2026); no banco continuam os campos e ações "valendo". */
  const nomeAcao = (a) => ({ valendo: 'definida como vigente', deixou_de_valer: 'deixou de ser vigente' }[a] || a);
  /** Map chave → documento que vale. */
  function mapaValendo(docs) {
    const g = new Map();
    (docs || []).forEach((x) => { const k = chave(x); if (!g.has(k)) g.set(k, []); g.get(k).push(x); });
    const out = new Map();
    g.forEach((l, k) => {
      const marc = l.filter((x) => x.valendo === true).sort((a, b) => String(b.valendo_em || '').localeCompare(String(a.valendo_em || '')));
      // receita que anda com as despesas não vira vigente só por ser a única do ciclo: espera a versão das despesas
      const v = marc[0] || l.find(ehPrincipal) || l.filter((x) => !x.par_despesas).sort((a, b) => (Number(a.versao_n) || 1) - (Number(b.versao_n) || 1))[0];
      if (v) out.set(k, v);
    });
    return out;
  }
  const valendo = (docs) => [...mapaValendo(docs).values()];
  const ehValendo = (x, docs) => { const v = mapaValendo((docs || []).filter((y) => chave(y) === chave(x))).get(chave(x)); return !!v && v._id === x._id; };
  const versoes = (docs, k) => (docs || []).filter((x) => chave(x) === k).sort((a, b) => (Number(a.versao_n) || 1) - (Number(b.versao_n) || 1));
  // linhas lançadas por outra tela, que a área não edita: folha (Quadro de pessoal) e Receitas e resultado (18/12/2026)
  const TRAVA_ORIGEM = { pessoas: 1, resultado: 1 };
  const SELO_VAL = '<span title="Esta é a versão que entra nas leituras do orçamento" style="display:inline-block;margin-left:6px;padding:0 7px;border-radius:999px;background:#dcfce7;color:#166534;border:1px solid #86efac;font-size:0.62rem;font-weight:800">VIGENTE</span>';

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
  .nlc-grade col.c-t { width: 100px; } .nlc-grade col.c-d { width: 92px; } .nlc-grade col.c-obs { width: 160px; } .nlc-grade col.c-x { width: 64px; }
  .nlc-grade td.is-cel { padding: 1px 2px; position: relative; }
  .nlc-abas { display: flex; gap: 4px; border-bottom: 2px solid #e2e8f0; margin-bottom: 10px; }
  .nlc-aba { border: 0; background: none; padding: 8px 14px; font: inherit; font-size: 0.84rem; font-weight: 600; color: #475569; cursor: pointer; border-bottom: 3px solid transparent; margin-bottom: -2px; }
  .nlc-aba.is-on { color: #105436; border-bottom-color: #1b8253; }
  .nlc-aba span { display: inline-block; min-width: 18px; padding: 0 6px; border-radius: 9px; background: #e2e8f0; font-size: 0.72rem; margin-left: 4px; }
  .nlc-aba.is-on span { background: #1b8253; color: #fff; }
  td.nlc-acoes { overflow: visible; text-align: center; white-space: nowrap; }
  button.nlc-val { height: 26px; padding: 0 10px; margin-right: 6px; border-radius: 6px; border: 1.5px solid #ea580c; background: #fff7ed; color: #9a3412; font: inherit; font-size: 0.7rem; font-weight: 800; cursor: pointer; white-space: nowrap; }
  button.nlc-val:hover { background: #f97316; color: #fff; }
  .cc-table tr.nlc-grp td { border-top: 2px solid #86efac; }
  .cc-table tr.nlc-sub td { background: #f8fafc; color: #64748b; }
  .cc-table tr.nlc-sub td:nth-child(4) { padding-left: 18px; }
  .nlc-naovale { display: inline-block; padding: 1px 8px; border-radius: 999px; background: #fef3c7; color: #92400e; border: 1px solid #fcd34d; font-size: 0.66rem; font-weight: 800; }
  button.nlc-ic { border: 0; background: none; cursor: pointer; color: #64748b; padding: 2px 4px; }
  button.nlc-ic:hover { color: #1b8253; } button.nlc-ic svg { width: 16px; height: 16px; }
  .nlc-grade td.nlc-sel { background: #dbeafe !important; }
  .nlc-grade td.nlc-fill { background: #dcfce7 !important; }
  .nlc-grade td.nlc-sujo input.nlc-v { background: #fef9c3; }
  .nlc-grade td.nlc-mud s.nlc-ant { position: absolute; left: 3px; top: 0; font-size: 0.56rem; color: #94a3b8; pointer-events: none; }
  .nlc-grade span.nlc-alca { display: none; position: absolute; right: 1px; bottom: 1px; width: 7px; height: 7px; background: #1b8253; border: 1px solid #fff; cursor: crosshair; z-index: 2; }
  .nlc-grade td.is-cel:focus-within span.nlc-alca { display: block; }
  .nlc-grade td.nlc-nome { cursor: pointer; } .nlc-grade td.nlc-nome:hover { text-decoration: underline; }
  .nlc-grade td.nlc-dif.is-pos { color: #b91c1c; } .nlc-grade td.nlc-dif.is-neg { color: #15803d; }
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

    /** Atalho do Painel da área: abre a lista no departamento e no tipo de ciclo pedidos. */
    irDe(o) {
      const op = o || {};
      this.filtroDep = op.departamentoId ? String(op.departamentoId) : '';
      this._tipoCicloPedido = op.tipo || '';
      this.aberto = null; this.ed = null; this.novo = null;
      const vis = document.getElementById('tab-' + TAB) && document.getElementById('tab-' + TAB).style.display !== 'none';
      if (!vis && typeof window.switchTab === 'function') window.switchTab(TAB, 'Elaborar orçamento e forecast (Orçamento e Forecast)');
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
    /** Total do documento: VGV líquido nas vendas (campo `vendas`), soma dos meses nos outros tipos. */
    totalDoc(x) { return x && x.tipo === 'VENDAS' ? (x.vendas || []).reduce((s, v) => s + (Number(v.vgv) || 0), 0) : this.total(x && x.linhas); },

    // ---------------- tela ----------------

    render() {
      const root = this.root();
      if (!root) return;
      this.css();
      if (!this.podeVer()) { root.innerHTML = `<div class="onc-wrap"><div class="onc-aviso is-erro">Sem permissão para Elaborar orçamento e forecast.</div></div>`; return; }
      const cab = `<div class="onc-trilha">Órion › Orçamento e Forecast</div><h2 class="onc-tit">Elaborar orçamento e forecast</h2>`;
      if (this.carregando && !this.D) { root.innerHTML = `<div class="onc-wrap">${cab}<div class="onc-aviso is-info">Carregando…</div></div>`; return; }
      if (this.erro && !this.D) { root.innerHTML = `<div class="onc-wrap">${cab}<div class="onc-aviso is-erro">${esc(this.erro)}</div><button type="button" class="btn btn-primary" onclick="OrionNovoLancamentoApp.carregar()">Tentar de novo</button></div>`; return; }
      const ehV = !this.novo && this.aberto && this.aberto.tipo === 'VENDAS' && window.OrionNovoVendasApp && window.OrionNovoVendasApp._doc;
      const corpo = this.novo ? this.htmlNovo() : ehV ? window.OrionNovoVendasApp.htmlTela() : this.aberto && this.aberto.tipo === 'VENDAS' ? '<div class="onc-aviso is-info">Abrindo as vendas…</div>' : this.aberto ? this.htmlGrade() : this.htmlLista();
      root.innerHTML = `<div class="onc-wrap">${cab}
        <p class="onc-sub">Fase de teste: o que é lançado aqui fica separado e não muda o Acompanhamento por área nem os documentos atuais do Órion.</p>
        ${this.erro ? `<div class="onc-aviso is-erro">${esc(this.erro)}</div>` : ''}${this.aviso ? `<div class="onc-aviso is-info">${esc(this.aviso)}</div>` : ''}
        ${corpo}</div>`;
      if (window.lucide) window.lucide.createIcons();
      if (ehV) window.OrionNovoVendasApp.depois();
      else if (this.aberto && this.ed) { this.ligarInclusao(); this.ligarGrade(); }
    },

    seloStatus(st) {
      const cor = { 'Rascunho': 'is-planejado', 'Em aprovação': 'is-aprovacao', 'Aprovado': 'is-aberto', 'Reabertura pedida': 'is-aprovacao' }[st] || 'is-planejado';
      return `<span class="onc-selo ${cor}">${esc(st || '–')}</span>`;
    },

    /** Devolvido = Rascunho cujo último passo do histórico foi Em aprovação → Rascunho. */
    devolvido(x) { const h = (x.historico || []).slice(-1)[0]; return x.status === 'Rascunho' && !!h && h.de === 'Em aprovação' && h.para === 'Rascunho'; },
    /** Espera a minha aprovação: Em aprovação ou Reabertura pedida, de departamento que eu aprovo, sem ser o meu próprio envio (administrador: todos). */
    esperaMinha(x) {
      const Ap = window.OrionNovoAprovar;
      if (!Ap || ['Em aprovação', 'Reabertura pedida'].indexOf(x.status) < 0 || !Ap.podeAprovar(x.departamento.id, this.D.cad)) return false;
      if (ehAdmin()) return true;
      const env = (x.historico || []).filter((h) => h.acao === 'enviar').pop();
      return !(x.status === 'Em aprovação' && env && String(env.por).toLowerCase() === email());
    },
    setAbaLista(k) { this.abaLista = k; this.render(); },
    buscarLista(v) {
      this.buscaLista = v;
      const q = String(v || '').trim().toLowerCase();
      document.querySelectorAll('#nlc-lista tbody tr[data-busca]').forEach((tr) => { tr.style.display = !q || tr.getAttribute('data-busca').indexOf(q) >= 0 ? '' : 'none'; });
    },
    verHistorico(id) {
      const x = this.D.docs.find((d) => d._id === id);
      if (!x || !window.MlJanela) return;
      const html = `<div class="cc-scroll" style="max-height:60vh"><table class="cc-table is-confortavel"><colgroup><col style="width:130px"><col style="width:190px"><col style="width:120px"><col style="width:200px"><col></colgroup><thead><tr><th>Quando</th><th>Quem</th><th>O quê</th><th>Situação</th><th>Motivo / total</th></tr></thead><tbody>
        ${(x.historico || []).slice().reverse().map((h) => `<tr><td>${esc(dataHoraBr(h.em))}</td><td>${esc(h.por)}</td><td>${esc(nomeAcao(h.acao))}</td><td>${esc(h.de || '–')} → ${esc(h.para || '–')}</td><td style="white-space:normal">${esc(h.motivo || '')}${h.total != null ? ` <span class="onc-mini">${C().fmtReais(h.total, true)}</span>` : ''}${h.alteradas ? ` <span class="onc-mini">· ${h.alteradas} célula(s) alterada(s)</span>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
      window.MlJanela.confirmar({ titulo: `Histórico · ${x.departamento.nome} · ${TIPOS_DOC[x.tipo]}`, html, botao: 'Ok', largura: 860 });
    },
    /** Novo lançamento copiando este (mesmo departamento e tipo, no ciclo aberto). */
    async copiarDoc(id) {
      const x = this.D.docs.find((d) => d._id === id);
      if (!x) return;
      this.iniciarNovo();
      if (!this.novo) return;
      this.setNovo('depId', String(x.departamento.id)); this.setNovo('tipo', x.tipo);
      if (!this.novo.cicloId) return;
      await this.irPasso(2);
      if (this.novo && this.novo.passo === 2) { this.setNovo('partida', 'novo'); this.setNovo('fonteId', 'novo|' + x._id); }
    },

    // ---------------- versões e VALENDO (18/12/2026) ----------------
    podeMarcarValendo() { return ehAdmin() || temPerm('sub_orion_novo_central_acessar'); },
    /** Despesas de Pessoas: { par: receitas da mesma versão (devolução da SPE), atual: receitas vigentes que andam com as despesas }. */
    parDe(x) {
      if (!x || x.tipo !== 'DESPESAS') return { par: null, atual: null };
      const rec = this.D.docs.filter((d) => chave(d) === chave(Object.assign({}, x, { tipo: 'RECEITAS' })));
      const id = String(x._id).replace('_DESPESAS', '_RECEITAS'), v = mapaValendo(rec).get(chave(Object.assign({}, x, { tipo: 'RECEITAS' })));
      return { par: rec.find((d) => d._id === id && d.par_despesas) || null, atual: v && v.par_despesas ? v : null };
    },
    /** "" quando a versão pode virar VALENDO; senão o motivo. */
    motivoSemValendo(x) {
      if (!x) return 'Versão não encontrada.';
      if (x.par_despesas) return 'Estas receitas (devolução da SPE) acompanham as despesas de Pessoas: defina a versão das despesas como vigente e as duas trocam juntas.';
      if (x.status !== 'Aprovado') return 'Só versão Aprovada pode ser a vigente: envie para aprovação primeiro.';
      const c = this.ciclo(x.cicloId);
      if (!c) return 'O ciclo desta versão não existe mais.';
      if (window.OrionNovoCiclos.somenteLeitura(c)) return 'O ciclo está fechado.';
      const { par, atual } = this.parDe(x);
      if (par && par.status !== 'Aprovado') return `As receitas desta versão (devolução da SPE) estão "${par.status}": as duas precisam estar Aprovadas para trocar juntas.`;
      if (!par && atual) return 'Esta versão não tem as receitas da devolução da SPE. Lance de novo por esta versão do Quadro de pessoas e aprove as duas.';
      return '';
    },
    podeNovaVersao(x) {
      const c = x && this.ciclo(x.cicloId);
      if (x && x.par_despesas) return false; // nasce junto com a nova versão das despesas
      return !!c && c.situacao === 'aberto' && this.podeVer() && this.souDoDep(x.departamento && x.departamento.id);
    },
    docSujo() {
      const a = this.aberto;
      if (!a) return false;
      if (a.tipo === 'VENDAS') { const V = window.OrionNovoVendasApp; return !!(V && V._doc && V._doc._id === a._id && typeof V.sujo === 'function' && V.sujo()); }
      return !!this.sujo;
    },
    /** Cria a versão N+1 copiando a versão escolhida (como está gravada); nasce em Rascunho e não vale. */
    async novaVersao(id) {
      const x = this.D.docs.find((d) => d._id === id);
      if (!x) return;
      if (!this.podeNovaVersao(x)) return toast('Nova versão: só com o ciclo Aberto e para quem está no departamento.', 'error');
      if (this.aberto && this.aberto._id === id && this.docSujo()) return toast('Salve as alterações antes de criar uma nova versão.', 'error');
      const txt = `Copia a versão "${nomeVersao(x)}" de ${x.departamento.nome} · ${TIPOS_DOC[x.tipo]} (como está gravada). A nova versão nasce em Rascunho e não entra nas leituras do orçamento até a Controladoria definir como vigente.`;
      const nome = window.MlJanela ? await window.MlJanela.pedirTexto({ titulo: 'Nova versão deste ciclo', texto: txt, rotulo: 'Nome da versão (ex.: Produto X em julho)', botao: 'Criar versão' }) : window.prompt('Nome da versão');
      if (!nome || !String(nome).trim()) return;
      const nm = String(nome).trim().slice(0, 80);
      const vs = versoes(this.D.docs, chave(x));
      if (vs.some((v) => nomeVersao(v).toLowerCase() === nm.toLowerCase())) return toast('Já existe uma versão com esse nome.', 'error');
      const n = Math.max(1, ...vs.map((v) => Number(v.versao_n) || 1)) + 1;
      const nid = `${String(x._id).split('__v')[0]}__v${n}`, par = this.parDe(x).par, nidPar = par ? nid.replace('_DESPESAS', '_RECEITAS') : '';
      try {
        if (await this.lerDoc(nid) || (par && await this.lerDoc(nidPar))) throw new Error('Outra pessoa acabou de criar uma versão. Clique em Atualizar.');
        const agora = agoraIso(), quem = email();
        const copiar = async (orig, idNovo) => {
          const src = (await this.lerDoc(orig._id)) || orig, doc = clone(src);
          delete doc._id;
          ['valendo', 'valendo_em', 'valendo_por', 'valendo_motivo', 'aprovado_em', 'aprovado_por', 'historico_celulas'].forEach((k) => delete doc[k]);
          Object.assign(doc, { status: 'Rascunho', versao_n: n, versao_nome: nm, versao_de: orig._id, rev: 1, criado_em: agora, criado_por: quem, alterado_em: agora, alterado_por: quem,
            historico: [{ em: agora, por: quem, acao: 'criar_versao', de: '', para: 'Rascunho', motivo: `Nova versão "${nm}" a partir de "${nomeVersao(src)}"`, total: this.totalDoc(src) }] });
          await B().setDoc(B().doc(B().db, COL, idNovo), doc);
          this.D.docs.push(Object.assign({ _id: idNovo }, doc));
        };
        if (par) await copiar(par, nidPar); // as receitas da devolução da SPE nascem junto
        await copiar(x, nid);
        toast(`Versão "${nm}" criada em Rascunho.`);
        this.aberto = null; this.ed = null;
        this.abrirDoc(nid);
      } catch (e) { this.erro = e.message || String(e); this.render(); }
    },
    /** A Controladoria (ou administrador) troca a versão que vale, com motivo. Grava primeiro a nova, depois tira a marca da antiga. */
    async marcarValendo(id) {
      const x = this.D.docs.find((d) => d._id === id);
      if (!x) return;
      if (!this.podeMarcarValendo()) return toast('Só a Controladoria ou um administrador define a versão vigente.', 'error');
      const mot = this.motivoSemValendo(x);
      if (mot) return toast(mot, 'error');
      const atual = mapaValendo(this.D.docs).get(chave(x));
      if (atual && atual._id === x._id) return toast('Esta versão já é a vigente.');
      const tA = atual ? this.totalDoc(atual) : 0, tX = this.totalDoc(x);
      const { par, atual: parAtual } = this.parDe(x);
      const sinal = x.tipo === 'DESPESAS' ? 1 : -1; // despesa maior = vermelho; receita/VGV maior = verde
      const un = (d) => (d.vendas || []).reduce((s, v) => s + (Number(v.vendas) || 0), 0);
      const lin = (rot, a, b, f) => `<tr><td>${rot}</td><td class="is-right">${f(a)}</td><td class="is-right">${f(b)}</td><td class="is-right" style="color:${(b - a) * sinal > 0 ? '#b91c1c' : (b - a) * sinal < 0 ? '#15803d' : 'inherit'}">${b - a ? (b - a > 0 ? '+' : '−') + f(Math.abs(b - a)) : '–'}</td></tr>`;
      const html = `<p style="margin:0 0 8px">A versão <b>${esc(nomeVersao(x))}</b> passa a ser a que entra nas leituras do orçamento (Painel da área, Painel da Controladoria, justificativas e, depois da validação, as telas oficiais). ${atual ? `A versão "${esc(nomeVersao(atual))}" continua guardada e pode voltar a ser a vigente.` : ''}</p>
        <div class="cc-scroll" style="max-height:none;margin-bottom:10px"><table class="cc-table"><colgroup><col><col style="width:150px"><col style="width:150px"><col style="width:130px"></colgroup>
        <thead><tr><th>${esc(x.departamento.nome)} · ${esc(TIPOS_DOC[x.tipo])} · ${esc(x.ciclo || '')}</th><th class="is-right">Vigente hoje<br>${esc(atual ? nomeVersao(atual) : '–')}</th><th class="is-right">Passa a ser a vigente<br>${esc(nomeVersao(x))}</th><th class="is-right">Diferença</th></tr></thead>
        <tbody>${lin(x.tipo === 'VENDAS' ? 'VGV líquido do ano' : 'Total do ano', tA, tX, (v) => C().fmtReais(v))}${x.tipo === 'VENDAS' ? lin('Unidades líquidas', atual ? un(atual) : 0, un(x), (v) => String(v)) : ''}${par || parAtual ? lin('Receitas · devolução da SPE (troca junto)', parAtual ? this.totalDoc(parAtual) : 0, par ? this.totalDoc(par) : 0, (v) => C().fmtReais(v)) : ''}</tbody></table></div>`;
      // resultado já lançado neste ciclo (Receitas e resultado): avisa que repasse, distribuição e caixa precisam ser relançados
      let html2 = html;
      try {
        const RA = window.OrionNovoResultadoApp, it = RA && RA.premDo ? await RA.premDo(x.cicloId) : null;
        if (it && (it.lancamentos || []).some((l) => (l.docs || []).some((d) => d.ok))) html2 += '<div class="onc-aviso" style="background:#fef9c3;border:1px solid #fde047;color:#713f12;margin-top:8px;white-space:normal">Este ciclo tem o resultado lançado pela Controladoria (Receitas e resultado). Depois da troca, repasse, distribuição e caixa ficam com a versão de antes até a Controladoria calcular e lançar de novo: o aviso aparece no Receitas e resultado e nas Conferências do Painel da Controladoria.</div>';
      } catch (e) { /* sem o aviso */ }
      const motivo = window.MlJanela ? await window.MlJanela.pedirTexto({ titulo: 'Definir como vigente', html: html2, rotulo: 'Motivo (obrigatório)', botao: '★ Definir como vigente', largura: 760 }) : window.prompt('Motivo');
      if (!motivo || !String(motivo).trim()) return;
      const agora = agoraIso(), quem = email(), m = String(motivo).trim();
      try {
        const ler = async (d) => {
          const n = await this.lerDoc(d._id);
          if (!n || Number(n.rev) !== Number(d.rev)) throw new Error('A versão mudou depois que a tela leu. Clique em Atualizar e tente de novo.');
          if (n.status !== 'Aprovado') throw new Error('Só versão Aprovada pode ser a vigente.');
          return n;
        };
        const marca = async (n, ant) => {
          const n2 = Object.assign({}, n); delete n2._id;
          Object.assign(n2, { valendo: true, valendo_em: agora, valendo_por: quem, valendo_motivo: m, rev: Number(n.rev || 0) + 1, alterado_em: agora, alterado_por: quem,
            historico: (n.historico || []).concat([{ em: agora, por: quem, acao: 'valendo', de: n.status, para: n.status, motivo: `Passou a ser a vigente${ant ? ` no lugar de "${nomeVersao(ant)}"` : ''}: ${m}`, total: this.totalDoc(n) }]) });
          await B().setDoc(B().doc(B().db, COL, n._id), n2);
        };
        const desmarca = async (d) => {
          const ant = await this.lerDoc(d._id);
          if (!ant) return;
          const a2 = Object.assign({}, ant); delete a2._id;
          Object.assign(a2, { valendo: false, valendo_ate: agora, rev: Number(ant.rev || 0) + 1, alterado_em: agora, alterado_por: quem,
            historico: (ant.historico || []).concat([{ em: agora, por: quem, acao: 'deixou_de_valer', de: ant.status, para: ant.status, motivo: `A vigente passou a ser "${nomeVersao(x)}": ${m}`, total: this.totalDoc(ant) }]) });
          await B().setDoc(B().doc(B().db, COL, d._id), a2);
        };
        // lê as duas antes de gravar qualquer uma; grava as novas e só depois tira a marca das antigas
        const novo = await ler(x), novoPar = par && !(parAtual && parAtual._id === par._id) ? await ler(par) : null;
        await marca(novo, atual);
        if (novoPar) await marca(novoPar, parAtual);
        if (atual) await desmarca(atual);
        if (parAtual && novoPar) await desmarca(parAtual);
        toast(`"${nomeVersao(x)}" passou a ser a versão vigente.`);
        await this.carregar();
        if (window.OrionNovoResultadoApp && window.OrionNovoResultadoApp.aposTrocaValendo) window.OrionNovoResultadoApp.aposTrocaValendo(x);
      } catch (e) { this.erro = e.message || String(e); this.render(); }
    },
    htmlVersaoCab(a) {
      const vs = versoes(this.D.docs, chave(a));
      if (vs.length < 2 && ehPrincipal(a)) return '';
      const v = mapaValendo(this.D.docs).get(chave(a));
      return `<span style="font-weight:700;color:#105436">Versão: ${esc(nomeVersao(a))}</span>${v && v._id === a._id ? SELO_VAL : `<span class="nlc-naovale" title="Esta versão não entra nas leituras do orçamento">NÃO VIGENTE${v ? ` · vigente: "${esc(nomeVersao(v))}"` : a.par_despesas ? ' · acompanha as despesas' : ''}</span>`}`;
    },
    htmlBotoesVersao(a) {
      const v = mapaValendo(this.D.docs).get(chave(a)), val = v && v._id === a._id;
      return `${!val ? `<button type="button" class="btn btn-outline" style="border-color:#1b8253;color:#105436;font-weight:700" onclick="OrionNovoLancamentoApp.compararValendo('${esc(a._id)}')" title="Esta versão × a vigente, e o efeito no total da empresa">⇄ Comparar com a vigente</button>` : ''}
        ${!val && this.podeMarcarValendo() && !this.motivoSemValendo(a) ? `<button type="button" class="btn" style="background:#f97316;border-color:#f97316;color:#fff;font-weight:800" onclick="OrionNovoLancamentoApp.marcarValendo('${esc(a._id)}')">★ Definir como vigente</button>` : ''}
        ${this.podeNovaVersao(a) ? `<button type="button" class="btn btn-outline" onclick="OrionNovoLancamentoApp.novaVersao('${esc(a._id)}')" title="Copia esta versão para simular outra alternativa, sem mexer na vigente">+ Nova versão</button>` : ''}`;
    },
    /** Valores por mês do documento (centavos nas despesas/receitas; VGV nas vendas). */
    mesesDoc(d) {
      const o = Array(12).fill(0);
      if (!d) return o;
      if (d.tipo === 'VENDAS') (d.vendas || []).forEach((v) => { const m = Number(v.mes) - 1; if (m >= 0 && m < 12) o[m] += Number(v.vgv) || 0; });
      else (d.linhas || []).forEach((l) => (l.m || []).forEach((v, i) => { if (i < 12) o[i] += Number(v) || 0; }));
      return o;
    },
    /** Por plano (ou empreendimento nas vendas): { chave → {nome, m[12]} }. */
    porGrupoDoc(d) {
      const g = new Map();
      if (!d) return g;
      const add = (k, nome, i, v) => { if (!g.has(k)) g.set(k, { nome, m: Array(12).fill(0) }); g.get(k).m[i] += v; };
      if (d.tipo === 'VENDAS') (d.vendas || []).forEach((v) => { const m = Number(v.mes) - 1; if (m >= 0 && m < 12) add(String(v.cc), `${v.cc} ${v.cc_nome || this.nomeCc(v.cc)}`, m, Number(v.vgv) || 0); });
      else (d.linhas || []).forEach((l) => (l.m || []).forEach((v, i) => { if (i < 12) add(String(l.plano), `${l.plano} ${this.nomePl(l.plano)}`, i, Number(v) || 0); }));
      return g;
    },
    /** Esta versão × a que vale, na área e no total da empresa (soma das versões que valem de todos os departamentos). Não grava nada. */
    compararValendo(id) {
      const x = this.D.docs.find((d) => d._id === id);
      if (!x || !window.MlJanela) return;
      const docs = this.D.docs.filter((d) => d.cicloId === x.cicloId && d.tipo === x.tipo);
      const mp = mapaValendo(docs), v = mp.get(chave(x));
      if (!v) return toast('Este documento ainda não tem uma versão vigente para comparar.');
      if (v._id === x._id) return toast('Esta versão já é a vigente.');
      const f = (c) => C().fmtReais(c), sm = (a) => a.reduce((s, y) => s + y, 0);
      const sinal = x.tipo === 'DESPESAS' ? 1 : -1;
      const dif = (c) => (c ? `<span style="color:${c * sinal > 0 ? '#b91c1c' : '#15803d'}">${c > 0 ? '+' : '−'}${f(Math.abs(c))}</span>` : '–');
      const mV = this.mesesDoc(v), mX = this.mesesDoc(x);
      const mE = Array(12).fill(0); [...mp.values()].forEach((d) => this.mesesDoc(d).forEach((y, i) => { mE[i] += y; }));
      const mEx = mE.map((y, i) => y - mV[i] + mX[i]);
      const tV = sm(mV), tX = sm(mX), tE = sm(mE), tEx = sm(mEx);
      const ven = x.tipo === 'VENDAS', rot = ven ? 'VGV líquido' : TIPOS_DOC[x.tipo];
      const card = (t, val, sub) => `<div style="flex:1;min-width:170px;border:1px solid #e2e8f0;border-radius:10px;padding:8px 12px"><div style="font-size:0.66rem;color:#64748b;font-weight:700;text-transform:uppercase">${t}</div><div style="font-size:1.05rem;font-weight:800;color:#105436">${val}</div><div style="font-size:0.7rem;color:#64748b">${sub}</div></div>`;
      const trav = this.travados(x);
      const thM = MESES.map((m, i) => `<th class="is-right${trav.has(i + 1) ? ' is-trav' : ''}">${m}</th>`).join('');
      const linM = (nome, arr, neg) => `<tr${neg ? ' style="font-weight:700"' : ''}><td>${nome}</td>${arr.map((y) => `<td class="is-right">${neg ? dif(y) : f(y)}</td>`).join('')}<td class="is-right">${neg ? dif(sm(arr)) : f(sm(arr))}</td></tr>`;
      const gV = this.porGrupoDoc(v), gX = this.porGrupoDoc(x), ks = [...new Set([...gV.keys(), ...gX.keys()])];
      const grupos = ks.map((k) => { const a = gV.get(k), b = gX.get(k), ta = a ? sm(a.m) : 0, tb = b ? sm(b.m) : 0; return { nome: (a || b).nome, ta, tb, d: tb - ta }; })
        .filter((y) => y.d).sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
      const html = `<p style="margin:0 0 8px">Versão <b>${esc(nomeVersao(x))}</b> (${esc(x.status)}) × <b>${esc(nomeVersao(v))}</b>, a vigente hoje. Ano inteiro; meses em cinza são travados (iguais nas duas quando vieram da mesma cópia). Nada é gravado.</p>
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px">${card(`${esc(x.departamento.nome)} · vigente hoje`, f(tV), `${rot} do ano · ${esc(nomeVersao(v))}`)}${card(`${esc(x.departamento.nome)} · esta versão`, f(tX), `${dif(tX - tV)} × a vigente`)}${card('Empresa · versões vigentes', f(tE), `${rot} do ciclo, ${mp.size} departamento(s)`)}${card('Empresa · com esta versão', f(tEx), `${dif(tEx - tE)}${tE ? ` (${((tEx / tE - 1) * 100).toFixed(1).replace('.', ',')}%)` : ''}`)}</div>
        <div class="cc-scroll" style="max-height:none;margin-bottom:10px"><table class="cc-table"><colgroup><col style="width:190px">${MESES.map(() => '<col>').join('')}<col style="width:110px"></colgroup>
          <thead><tr><th>${esc(rot)} por mês</th>${thM}<th class="is-right">Ano</th></tr></thead>
          <tbody>${linM(`${esc(x.departamento.nome)} · vigente hoje`, mV)}${linM(`${esc(x.departamento.nome)} · esta versão`, mX)}${linM('Diferença', mX.map((y, i) => y - mV[i]), true)}${linM('Empresa · vigentes', mE)}${linM('Empresa · com esta versão', mEx)}</tbody></table></div>
        <div class="cc-scroll" style="max-height:34vh"><table class="cc-table"><colgroup><col><col style="width:150px"><col style="width:150px"><col style="width:140px"></colgroup>
          <thead><tr><th>${ven ? 'Empreendimento' : 'Plano financeiro'} (o que muda)</th><th class="is-right">Vigente hoje</th><th class="is-right">Esta versão</th><th class="is-right">Diferença</th></tr></thead>
          <tbody>${grupos.map((y) => `<tr><td title="${esc(y.nome)}">${esc(y.nome)}</td><td class="is-right">${f(y.ta)}</td><td class="is-right">${f(y.tb)}</td><td class="is-right">${dif(y.d)}</td></tr>`).join('') || '<tr><td colspan="4" style="text-align:center;padding:14px">As duas versões têm os mesmos valores.</td></tr>'}</tbody></table></div>
        ${this.aberto && this.aberto._id === id && this.docSujo() ? '<div class="onc-aviso is-info" style="margin-top:8px">Compara o que está gravado: há alterações na tela ainda não salvas.</div>' : ''}`;
      window.MlJanela.confirmar({ titulo: `Comparar com a vigente · ${x.departamento.nome} · ${TIPOS_DOC[x.tipo]} · ${x.ciclo || ''}`, html, botao: 'Ok', largura: 1180 });
    },

    htmlLista() {
      const D = this.D, Ci = window.OrionNovoCiclos;
      const meusIds = new Set(D.meus.map((d) => String(d.id)));
      const ciclosVis = D.ciclos.filter((c) => D.meus.some((d) => Ci.participa(c, d.id)));
      const filtrados = D.docs.filter((x) => (!this.filtroCiclo || x.cicloId === this.filtroCiclo) && (!this.filtroDep || String(x.departamento.id) === this.filtroDep));
      const meus = filtrados.filter((x) => meusIds.has(String(x.departamento && x.departamento.id)));
      const abas = { todos: meus, aprovar: filtrados.filter((x) => this.esperaMinha(x)), devolvidos: meus.filter((x) => this.devolvido(x)) };
      const aba = abas[this.abaLista] ? this.abaLista : 'todos';
      // versões do mesmo ciclo, departamento e tipo ficam juntas: a VALENDO em cima e as outras logo abaixo (18/12/2026, pedido do Marcelo)
      const ultG = new Map();
      abas[aba].forEach((x) => { const k = chave(x), t = String(x.alterado_em || ''); if (!ultG.has(k) || t > ultG.get(k)) ultG.set(k, t); });
      const docs = abas[aba].slice().sort((a, b) => {
        const ka = chave(a), kb = chave(b);
        if (ka !== kb) return String(ultG.get(kb)).localeCompare(String(ultG.get(ka))) || ka.localeCompare(kb);
        const va = ehValendo(a, D.docs) ? 0 : 1, vb = ehValendo(b, D.docs) ? 0 : 1;
        return va - vb || (Number(a.versao_n) || 1) - (Number(b.versao_n) || 1);
      });
      const podeNovo = D.meus.length && ciclosVis.some((c) => c.situacao === 'aberto');
      const q = String(this.buscaLista || '').trim().toLowerCase();
      const ic = (nome, tit, fn) => `<button type="button" class="nlc-ic" title="${tit}" onclick="event.stopPropagation();${fn}"><i data-lucide="${nome}"></i></button>`;
      const linhas = docs.map((x) => {
        const c = this.ciclo(x.cicloId), rot = c ? Ci.rotulo(c) : x.ciclo || '–', dev = this.devolvido(x);
        const abrir = aba === 'aprovar' ? `OrionNovoAprovarApp.irDoc('${esc(x._id)}')` : `OrionNovoLancamentoApp.abrirDoc('${esc(x._id)}')`;
        const busca = `${rot} ${x.departamento.nome} ${TIPOS_DOC[x.tipo] || x.tipo} ${nomeVersao(x)} ${dev ? 'devolvido' : x.status} ${x.alterado_por || ''}`.toLowerCase();
        const pode = !this.motivoSemEdicao(x), valeMesmo = ehValendo(x, D.docs);
        const val = valeMesmo && D.docs.filter((y) => chave(y) === chave(x)).length > 1; // selo só quando o ciclo tem mais de uma versão do mesmo departamento e tipo (18/12/2026, o Marcelo achou que versões de ciclos diferentes estavam as duas valendo)
        const podeVal = !valeMesmo && this.podeMarcarValendo(x) && !this.motivoSemValendo(x);
        const multi = D.docs.filter((y) => chave(y) === chave(x)).length > 1, vNome = multi ? nomeVersao(mapaValendo(D.docs.filter((y) => chave(y) === chave(x))).get(chave(x)) || {}) : '';
        const sub = (multi || x.par_despesas) && !valeMesmo, nAprov = multi ? D.docs.filter((y) => chave(y) === chave(x) && y.status === 'Aprovado').length : 0; // outra versão do mesmo ciclo: recuada, logo abaixo da que vale
        return `<tr class="is-clicavel${sub ? ' nlc-sub' : multi ? ' nlc-grp' : ''}" tabindex="0" role="button" data-busca="${esc(busca)}"${q && busca.indexOf(q) < 0 ? ' style="display:none"' : ''} onclick="${abrir}" onkeydown="if(event.key==='Enter')${abrir}">
          <td title="${esc(x.ciclo)}">${esc(rot)}</td><td title="${esc(x.departamento.nome)}">${esc(x.departamento.nome)}</td>
          <td>${esc(TIPOS_DOC[x.tipo] || x.tipo)}</td><td title="${esc(nomeVersao(x))}${sub ? ` · não vigente${x.par_despesas ? '; acompanha a versão das despesas de Pessoas' : `; a vigente é "${esc(vNome)}"`}` : ''}">${sub ? '<span style="color:#94a3b8">↳ </span>' : ''}${esc(nomeVersao(x))}${val ? SELO_VAL : ''}${val && nAprov > 1 ? `<span class="onc-mini" title="Versões aprovadas deste ciclo: dá para alternar entre elas com ★ Definir como vigente" style="margin-left:6px">aprovadas: ${nAprov}</span>` : ''}</td><td class="is-center">${dev ? '<span class="onc-selo is-aprovacao" style="background:#fef3c7;color:#92400e">Devolvido</span>' : this.seloStatus(x.status)}</td>
          <td class="is-right">${x.tipo === 'VENDAS' ? (x.vendas || []).length : (x.linhas || []).length}</td><td class="is-right">${C().fmtReais(this.totalDoc(x))}</td>
          <td>${esc(dataHoraBr(x.alterado_em))} <span class="onc-mini">${esc(x.alterado_por || '')}</span></td>
          <td class="nlc-acoes">${podeVal ? `<button type="button" class="nlc-val" title="Passa a ser a vigente no lugar de &quot;${esc(vNome)}&quot;, que deixa de ser a vigente sozinha e continua aprovada: pode voltar a qualquer hora (não precisa desmarcar)" onclick="event.stopPropagation();OrionNovoLancamentoApp.marcarValendo('${esc(x._id)}')">★ Definir como vigente</button>` : ''}${aba === 'aprovar' ? ic('check-square', 'Abrir para aprovar', abrir) : ic(pode ? 'pencil' : 'eye', pode ? 'Editar' : 'Ver', abrir)}${this.podeNovaVersao(x) ? ic('git-branch', 'Nova versão deste ciclo (para simular, sem mexer na vigente)', `OrionNovoLancamentoApp.novaVersao('${esc(x._id)}')`) : ''}${podeNovo && meusIds.has(String(x.departamento.id)) ? ic('copy', 'Novo lançamento a partir deste', `OrionNovoLancamentoApp.copiarDoc('${esc(x._id)}')`) : ''}${ic('history', 'Histórico', `OrionNovoLancamentoApp.verHistorico('${esc(x._id)}')`)}</td></tr>`;
      }).join('');
      const vazio = aba === 'aprovar' ? 'Nada esperando a sua aprovação.' : aba === 'devolvidos' ? 'Nenhum lançamento devolvido para ajuste.' : !D.meus.length ? 'Seu e-mail não está em nenhum departamento ativo do cadastro de Departamentos.' : 'Nenhum lançamento ainda.' + (podeNovo ? ' Clique em "Novo lançamento".' : ' Não há ciclo Aberto com o seu departamento em Ciclos.');
      const abaBt = (k, nome) => `<button type="button" class="nlc-aba${aba === k ? ' is-on' : ''}" onclick="OrionNovoLancamentoApp.setAbaLista('${k}')">${nome} <span>${abas[k].length}</span></button>`;
      return `<div class="nlc-abas">${abaBt('todos', 'Todos')}${window.OrionNovoAprovar ? abaBt('aprovar', 'Aguardando minha aprovação') : ''}${abaBt('devolvidos', 'Devolvidos')}</div>
        <div class="onc-barra">
          <label>Buscar<input type="search" style="height:40px;box-sizing:border-box;padding:0 10px;border:1px solid #cbd5e1;border-radius:8px;min-width:220px" value="${esc(this.buscaLista || '')}" placeholder="ciclo, departamento, situação, pessoa" oninput="OrionNovoLancamentoApp.buscarLista(this.value)"></label>
          <label>Ciclo<select onchange="OrionNovoLancamentoApp.filtroCiclo=this.value;OrionNovoLancamentoApp.render()"><option value="">Todos</option>
            ${ciclosVis.map((c) => `<option value="${esc(c.id)}"${c.id === this.filtroCiclo ? ' selected' : ''}>${esc(Ci.rotulo(c))}</option>`).join('')}</select></label>
          ${D.meus.length > 1 ? `<label>Departamento<select onchange="OrionNovoLancamentoApp.filtroDep=this.value;OrionNovoLancamentoApp.render()"><option value="">Todos os meus</option>
            ${D.meus.map((d) => `<option value="${esc(d.id)}"${String(d.id) === this.filtroDep ? ' selected' : ''}>${esc(d.nome)}</option>`).join('')}</select></label>` : ''}
          <span class="onc-esp"></span>
          ${'' /* Premissas de pessoal saiu daqui: fica só no menu de Pessoas (decisão do Marcelo, 18/12/2026) */}
          <button type="button" class="btn btn-primary cc-atualizar" onclick="OrionNovoLancamentoApp.carregar()"><i data-lucide="refresh-cw"></i> Atualizar</button>
          ${this.podeVer() ? `<button type="button" class="btn btn-primary" onclick="OrionNovoLancamentoApp.${podeNovo ? 'iniciarNovo' : 'porQueSemNovo'}()"><i data-lucide="plus"></i> Novo lançamento</button>` : ''}
        </div>
        <div class="cc-scroll" id="nlc-lista"><table class="cc-table is-confortavel">
          <colgroup><col style="width:15%"><col><col style="width:110px"><col style="width:16%"><col style="width:120px"><col style="width:60px"><col style="width:130px"><col style="width:210px"><col style="width:${D.docs.some((x) => this.podeMarcarValendo(x)) ? 260 : 130}px"></colgroup>
          <thead><tr><th>Ciclo</th><th>Departamento</th><th>Tipo</th><th>Versão</th><th class="is-center">Situação</th><th class="is-right">Linhas</th><th class="is-right">Total do ano</th><th>Última alteração</th><th class="is-center">Ações</th></tr></thead>
          <tbody>${linhas || `<tr><td colspan="9" style="text-align:center;padding:30px;white-space:normal;">${esc(vazio)}</td></tr>`}</tbody>
        </table></div>`;
    },

    // ---------------- novo em 3 passos ----------------

    /** O botão Novo fica sempre na tela; sem ciclo Aberto ou sem departamento, explica o que falta. */
    async porQueSemNovo() {
      const D = this.D, Ci = window.OrionNovoCiclos;
      if (!D.meus.length) return confirmar({ titulo: 'Novo lançamento', texto: 'Seu e-mail não está em nenhum departamento ativo do cadastro de Departamentos (Configurações gerais › Departamentos do orçamento). Peça para incluir.', botao: 'Ok' });
      const plan = D.ciclos.filter((c) => c.situacao === 'planejado' && D.meus.some((d) => Ci.participa(c, d.id)));
      const txt = 'Para lançar, um ciclo de orçamento ou forecast dos seus departamentos precisa estar Aberto.\n\n'
        + (plan.length ? `Há ciclo(s) Planejado(s): ${plan.map((c) => Ci.rotulo(c)).join(', ')}. Quem cuida dos ciclos abre em Órion › Orçamento e Forecast › Calendário e ciclos.` : 'Nenhum ciclo está cadastrado para os seus departamentos. Quem cuida dos ciclos cria e abre em Órion › Orçamento e Forecast › Calendário e ciclos.');
      const ir = await confirmar({ titulo: 'Novo lançamento', texto: txt, botao: 'Ir para Calendário e ciclos' });
      if (ir && typeof window.switchTab === 'function') window.switchTab('orion-novo-ciclos', 'Calendário e ciclos (Orçamento e Forecast)');
    },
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
    /** Premissas de pessoal do ciclo do filtro (ou do primeiro ciclo aberto). */
    abrirPremissas() {
      if (window.OrionNovoPessoalApp) { const c0 = this.ciclo(this.filtroCiclo); if (c0) window.OrionNovoPessoalApp.cicloId = c0.id; return window.OrionNovoPessoalApp.ir('premissas'); }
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
          .forEach((x) => fontes.push({ id: 'novo|' + x._id, grupo: 'Lançamentos novos', rotulo: `${x.ciclo} · ${nomeVersao(x)}${ehValendo(x, this.D.docs) ? ' (vigente)' : ''} · ${x.status}`, ano: Number(x.ano) || 0, docId: x._id, valendo: ehValendo(x, this.D.docs) }));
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

    /** Linhas de venda (formato do Órion) do documento de partida. */
    async lerVendasFonte(f) {
      if (f.id.startsWith('novo|')) { const d = this.D.docs.find((x) => x._id === f.docId); return clone((d && d.vendas) || []); }
      const colItens = f.col === 'orion_forecasts' ? 'orion_forecast_itens' : 'orion_orcamento_itens';
      const blocos = [];
      for (let b = 0; b < f.blocos; b++) { const s = await B().getDoc(B().doc(B().db, colItens, `${f.docId}_${b}`)); if (s.exists()) blocos.push(s.data()); }
      return clone(C().juntarBlocos(blocos).vendas || []);
    },
    /** Prévia de um lançamento de vendas: empreendimentos do departamento (os outros ficam de fora e são listados). */
    async previaVendas(n) {
      const d = this.depDoCad(n.depId), ccs = new Set(((d && d.ccs) || []).map(String));
      const c = this.ciclo(n.cicloId), ano = Number(c.ano);
      let vendas = [];
      if (n.partida !== 'branco') { vendas = await this.lerVendasFonte(n.fontes.find((f) => f.id === n.fonteId)); n.fonteVendas = clone(vendas); }
      const fora = [], ok = [];
      vendas.forEach((v) => { if (!ccs.has(String(v.cc))) fora.push(v); else ok.push(v); });
      if (n.fonteVendas) n.fonteVendas = clone(ok); // a versão anterior compara só o que o departamento orça
      const nomes = (this.D.cad && this.D.cad.nomesCc) || {};
      let grade = C().vendasParaGrade(ok).map((l) => Object.assign(l, { cc_nome: l.cc_nome || nomes[l.cc] || '' }));
      if (!n.comValores) grade = grade.map((l) => Object.assign({}, l, { meses: l.meses.map(() => ({ vendas: 0, ticket: 0 })) }));
      const foraCc = [...new Set(fora.map((v) => String(v.cc)))];
      return { vendas: C().gradeParaVendas(grade, ano), grade, linhas: [], fora: [], foraCc };
    },

    async irPasso(p) {
      const n = this.novo;
      this.erro = '';
      if (p >= 2) {
        if (!n.cicloId || !n.depId) { this.erro = 'Escolha o ciclo e o departamento.'; return this.render(); }
        const existe = this.D.docs.find((x) => x._id === this.idNovo());
        if (existe) {
          const val = mapaValendo(this.D.docs).get(chave(existe)) || existe;
          if (await confirmar({ titulo: 'Já existe', texto: `Já há um lançamento de ${TIPOS_DOC[n.tipo].toLowerCase()} de ${existe.departamento.nome} neste ciclo (versão vigente: ${nomeVersao(val)}, ${val.status}). Abrir esse?`, botao: 'Abrir' })) { this.novo = null; return this.abrirDoc(val._id); }
          if (this.podeNovaVersao(val) && await confirmar({ titulo: 'Criar uma nova versão?', texto: `Para simular outra alternativa sem mexer na vigente, crie uma nova versão de ${TIPOS_DOC[n.tipo].toLowerCase()} de ${existe.departamento.nome} a partir de "${nomeVersao(val)}".`, botao: 'Criar nova versão' })) { this.novo = null; return this.novaVersao(val._id); }
          return;
        }
      }
      if (p === 3) {
        if (n.partida !== 'branco' && n.partida !== 'montar' && !n.fonteId) { this.erro = 'Escolha o documento de partida.'; return this.render(); }
        n.previa = { carregando: true }; n.passo = 3; this.render();
        try {
          if (n.tipo === 'VENDAS') { n.previa = await this.previaVendas(n); return this.render(); }
          let linhas = [];
          if (n.partida === 'montar') linhas = await this.montarForecast(n);
          else if (n.partida !== 'branco') { linhas = await this.lerLinhasFonte(n.fontes.find((f) => f.id === n.fonteId)); n.fonteLinhas = clone(linhas); }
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
          ${mesesRealizado(this.ciclo(n.cicloId)) && n.tipo !== 'VENDAS' ? op('montar', `Montar sozinho: realizado de jan a ${MESES[mesesRealizado(this.ciclo(n.cicloId)) - 1]} + o resto do ano`, 'Jan até o mês do corte = realizado do departamento no Sienge (departamento de cada título, a mesma leitura do Acompanhamento por área). Os meses seguintes vêm do documento que você escolher (ou ficam em branco).') : ''}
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
            ${n.tipo === 'VENDAS' ? ((r) => `<div>Linhas (empreendimento × plano)</div><div>${(p.grade || []).length}</div><div>Vendas · distratos</div><div>${r.un} · ${r.dist} unidade(s)</div><div>VGV líquido do ano</div><div>${C().fmtReais(r.vgv)}</div>`)(window.OrionNovoVendasApp ? window.OrionNovoVendasApp.resumo(p.vendas) : { un: 0, dist: 0, vgv: 0 })
              : `<div>Linhas</div><div>${(p.linhas || []).length}</div><div>Total do ano</div><div>${C().fmtReais(this.total(p.linhas))}</div>`}
            ${n.partida === 'montar' ? `<div>Realizado jan a ${MESES[nR - 1]}</div><div>${C().fmtReais(somaAte(p.linhas, 0, nR))}${p.realFora ? ` <span class="onc-mini">(fora: ${C().fmtReais(p.realFora)} em linhas que o departamento não orça)</span>` : ''}</div><div>Meses seguintes</div><div>${C().fmtReais(somaAte(p.linhas, nR, 12))}</div>` : ''}
            ${mesesRealizado(c) ? `<div>Meses de realizado</div><div>jan a ${MESES[mesesRealizado(c) - 1]} ficam travados (forecast ${esc(c.versao)}).</div>` : ''}
          </div>
          ${(p.foraCc || []).length ? `<div class="onc-aviso is-erro" style="margin-top:10px">${p.foraCc.length} empreendimento(s) ficaram de fora porque não estão nos centros de custo do departamento (cadastro de Departamentos): ${esc(p.foraCc.slice(0, 8).join(', '))}.</div>` : ''}
          ${(p.fora || []).length ? `<div class="onc-aviso is-erro" style="margin-top:10px">${p.fora.length} linha(s) ficaram de fora porque o departamento não orça essa combinação de centro e plano (cadastro de Departamentos): ${esc(p.fora.slice(0, 5).map((l) => l.cc + ' + ' + l.plano).join('; '))}${p.fora.length > 5 ? '…' : ''}</div>` : ''}
          </div>
          <div class="nlc-pe"><button type="button" class="btn btn-outline" onclick="OrionNovoLancamentoApp.irPasso(2)">‹ Voltar</button>
            <button type="button" class="btn btn-primary" onclick="OrionNovoLancamentoApp.criar()"${this.salvando ? ' disabled' : ''}>Criar lançamento</button></div>`;
      }
      return `<div class="nlc-passos">${passos}</div>${corpo}`;
    },

    /** Departamento do Integra para o departamento do Sienge do título: mesma regra de deptDoRealizado da tela por área
     * (de-para do cadastro por id e nome do Sienge, depois o nome; sem par = Controladoria). */
    mapaDepartamento(cadX) {
      const norm = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
      const cad = cadX || this.D.cad || {}, porNome = {};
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
    /** Realizado do departamento (títulos do departamento no Sienge, Visão DFC), jan..ate do ano, em centavos:
     * Map "cc|plano" → {cc, plano, m[12], obs}. Despesas = contas que começam com 2, sinal trocado para positivo; receitas = 1. */
    async realizadoDept(ano, ate, depId, tipo, cadX, aviso) {
      const R = window.OrionRealizado, cad = cadX || this.D.cad || {};
      if (!R || typeof R.buscarRapidoDept !== 'function') throw new Error('A leitura do realizado não está nesta página.');
      const empresas = R.empresasDosCcs([...new Set((cad.departamentos || []).flatMap((d) => d.ccs || []))]);
      if (!empresas.length) throw new Error('O cadastro de centros de custo ainda não carregou. Abra uma tela do Orçamento e tente de novo.');
      if (aviso) aviso(`Lendo o realizado de jan a ${MESES[ate - 1]}/${ano} de ${empresas.length} empresa(s). A primeira leitura do ano pode levar alguns minutos.`);
      const r = await R.buscarRapidoDept(Number(ano), ate, empresas);
      const depDe = this.mapaDepartamento(cad), desp = tipo === 'DESPESAS', mapa = new Map();
      (r.alocacoes || []).forEach((a) => {
        if (a.mes < 1 || a.mes > ate || depDe(a.dep) !== String(depId)) return;
        if (!String(a.plano).startsWith(desp ? '2' : '1')) return;
        const k = a.cc + '|' + a.plano;
        if (!mapa.has(k)) mapa.set(k, { cc: String(a.cc), plano: String(a.plano), m: new Array(12).fill(0), obs: '' });
        mapa.get(k).m[a.mes - 1] += Math.round((Number(a.valor) || 0) * 100) * (desp ? -1 : 1);
      });
      return mapa;
    },

    /** Forecast montado sozinho sem a tela (usado pela Central para todos os departamentos de um ciclo de forecast):
     * realizado de jan a N + a versão anterior nos meses seguintes. Versão anterior = o documento do mesmo ano com o maior
     * N abaixo do N do ciclo (lançamento novo antes do Órion atual; Aprovado/Importado antes dos outros; orçamento do ano por último).
     * Não mexe em lançamento que já existe. Devolve { criado, fonte, total } ou { pulou }. */
    async criarMontadoAuto(cicloId, depId) {
      if (!this.D) await this.carregar();
      const c = this.ciclo(cicloId), N = mesesRealizado(c);
      if (!c || !N) throw new Error('Só para ciclo de forecast N+M.');
      if (this.D.docs.some((x) => x._id === `${cicloId}_${depId}_DESPESAS`)) return { pulou: 'já tem lançamento' };
      this.aberto = null; this.ed = null; this.erro = '';
      this.novo = { passo: 2, cicloId, depId: String(depId), tipo: 'DESPESAS', partida: 'montar', fonteId: '', fontes: null, comValores: true, previa: null };
      await this.carregarFontes();
      const n = this.novo, ano = Number(c.ano);
      const nDe = (r) => { const m = String(r || '').match(/(\d{1,2})\s*\+\s*(\d{1,2})/); return m ? Number(m[1]) : 0; };
      const nota = (f) => {
        const k = nDe(f.rotulo), ok = /Aprovado|Importado/i.test(f.rotulo) ? 1 : 0, novo = f.id.startsWith('novo|') ? 1 : 0;
        if (k >= N || (novo && !f.valendo)) return -1; // de lançamento novo, só a versão que vale
        return (k ? 1000 + k * 10 : (/or[cç]amento/i.test(f.rotulo) ? 500 : 0)) + ok * 4 + novo * 2;
      };
      const cand = (n.fontes || []).filter((f) => f.ano === ano && nota(f) >= 0).sort((x, y) => nota(y) - nota(x));
      n.fonteId = cand[0] ? cand[0].id : '';
      await this.irPasso(3);
      const p = this.novo && this.novo.previa;
      if (this.erro || !p || !p.linhas) { const e = this.erro || 'Não deu para montar.'; this.novo = null; this.erro = ''; throw new Error(e); }
      const total = this.total(p.linhas);
      await this.criar();
      const err = this.erro; this.aberto = null; this.ed = null; this.novo = null; this.erro = '';
      if (err) throw new Error(err);
      return { criado: true, fonte: cand[0] ? cand[0].rotulo : 'meses seguintes em branco', total };
    },

    async montarForecast(n) {
      const c = this.ciclo(n.cicloId), N = mesesRealizado(c);
      const mapa = await this.realizadoDept(Number(c.ano), N, n.depId, n.tipo, null, (passo) => { n.previa = { carregando: true, passo }; this.render(); });
      if (n.fonteId) {
        const resto = await this.lerLinhasFonte(n.fontes.find((f) => f.id === n.fonteId));
        n.fonteLinhas = clone(resto);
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
          ...(n.tipo === 'VENDAS' ? { vendas: n.previa.vendas, vgv: n.previa.vendas.reduce((t, v) => t + (Number(v.vgv) || 0), 0), ...(n.fonteVendas && n.fonteId ? { anterior: { rotulo: ((n.fontes || []).find((f) => f.id === n.fonteId) || {}).rotulo || '', vendas: n.fonteVendas } } : {}) } : {}),
          origem: n.partida === 'branco' ? { tipo: 'branco' } : n.partida === 'montar' ? { tipo: 'montar', id: n.fonteId || '', rotulo: 'Realizado + ' + (((n.fontes || []).find((f) => f.id === n.fonteId) || {}).rotulo || 'meses em branco'), comValores: false, realizadoAte: mesesRealizado(c) } : { tipo: n.partida, id: n.fonteId, rotulo: ((n.fontes || []).find((f) => f.id === n.fonteId) || {}).rotulo || '', comValores: !!n.comValores },
          ...(n.tipo !== 'VENDAS' && n.fonteLinhas && n.fonteId ? { anterior: { rotulo: ((n.fontes || []).find((f) => f.id === n.fonteId) || {}).rotulo || '', linhas: n.fonteLinhas.filter((l) => C().lancamentoPermitido(this.D.cad, d.id, l.cc, l.plano)).map((l) => ({ cc: l.cc, plano: l.plano, m: l.m.slice(0, 12) })) } } : {}),
          corte: { realizado_ate: mesesRealizado(c), fechado_ate: Math.max(0, ...C().mesesFechados(this.D.fech, Number(c.ano))), em: agora },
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
      if (doc.tipo === 'VENDAS') {
        if (!window.OrionNovoVendasApp) { this.erro = 'A tela de vendas não carregou. Recarregue a página.'; return this.render(); }
        this.aberto = doc; this.ed = null; this.erros = []; this.aviso = ''; this.erro = ''; this.sujo = false;
        return window.OrionNovoVendasApp.abrirDoc(doc).then(() => this.render());
      }
      this.aberto = doc; this.erros = []; this.aviso = ''; this.erro = ''; this.sujo = false;
      const ord = (a, b) => String(a.cc).localeCompare(String(b.cc), 'pt-BR', { numeric: true }) || String(a.plano).localeCompare(String(b.plano), 'pt-BR', { numeric: true });
      this.ed = { linhas: clone(doc.linhas || []).sort(ord), busca: '', undo: [] };
      this._sel = null;
      this.render();
    },
    async voltar() {
      const V = window.OrionNovoVendasApp, ehV = this.aberto && this.aberto.tipo === 'VENDAS' && V;
      if (ehV && V.sujo() && !(await confirmar({ titulo: 'Sair sem salvar', texto: 'Há alterações não salvas nas vendas. Sair e perder as alterações?', botao: 'Sair sem salvar', perigo: true }))) return;
      if (ehV) { V.fecharDoc(); this.aberto = null; this.ed = null; return this.render(); }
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
      const ant = this.mapaAnterior(), grav = this.mapaGravado(), temAnt = !!a.anterior;
      const corpo = e.linhas.map((l, i) => {
        const k = l.cc + '|' + l.plano, la = ant.get(k), lg = grav.get(k);
        const nc = this.nomeCc(l.cc), np = this.nomePl(l.plano);
        const vis = !q || `${l.cc} ${nc} ${l.plano} ${np} ${l.obs || ''}`.toLowerCase().indexOf(q) >= 0;
        const fol = TRAVA_ORIGEM[l.origem], podeL = pode && !fol; // folha lançada pelo Quadro de pessoas: a área não edita
        const cels = l.m.map((v, m) => `<td class="${this.classeCel(l, m, la, lg, trav)}" id="nlc-c-${i}-${m}">${this.htmlAnt(l, m, la, trav)}<input class="nlc-v" data-i="${i}" data-m="${m}" value="${v ? C().fmtReais(v) : ''}"${!podeL || trav.has(m + 1) ? ' disabled' : ''}
          onchange="OrionNovoLancamentoApp.setValor(${i},${m},this.value)" onkeydown="OrionNovoLancamentoApp.tecla(event,${i},${m})" onpaste="OrionNovoLancamentoApp.colar(event,${i},${m})" onfocus="this.select()">${podeL && !trav.has(m + 1) ? '<span class="nlc-alca" title="Arraste para copiar este valor nas células seguintes"></span>' : ''}</td>`).join('');
        return `<tr data-linha="${i}"${vis ? '' : ' style="display:none"'}><td class="nlc-nome" title="${esc(l.cc + ' ' + nc)} · clique para ver a linha" onclick="OrionNovoLancamentoApp.painelLinha(${i})"><b>${esc(l.cc)}</b> ${esc(nc)}</td><td class="nlc-nome" title="${esc(l.plano + ' ' + np)} · clique para ver a linha" onclick="OrionNovoLancamentoApp.painelLinha(${i})">${fol ? (l.origem === 'resultado' ? '<span title="Calculado e lançado pela Controladoria em Receitas e resultado (carteira, vendas, impostos, repasse, distribuição): só lá muda" style="display:inline-block;padding:0 6px;margin-right:4px;border-radius:999px;background:#e0f2fe;color:#075985;border:1px solid #7dd3fc;font-size:0.62rem;font-weight:700">🔒 RESULTADO</span>' : '<span title="Folha calculada e lançada por Pessoas pelo Quadro de pessoas: só Pessoas muda" style="display:inline-block;padding:0 6px;margin-right:4px;border-radius:999px;background:#ede9fe;color:#5b21b6;border:1px solid #c4b5fd;font-size:0.62rem;font-weight:700">🔒 FOLHA</span>') : ''}<b>${esc(l.plano)}</b> ${esc(np)}</td>${cels}
          <td class="is-right" id="nlc-t-${i}">${C().fmtReais(C().somaMeses(l.m))}</td>
          ${temAnt ? `<td class="is-right ${this.classeDif(l, la)}" id="nlc-d-${i}">${this.txtDif(l, la)}</td>` : ''}
          <td class="is-cel"><input class="nlc-obs" value="${esc(l.obs || '')}"${podeL ? '' : ' disabled'} onchange="OrionNovoLancamentoApp.setObs(${i}, this.value)"></td>
          <td class="is-x">${podeL ? `<button type="button" title="Distribuir um total do ano nos meses abertos" onclick="OrionNovoLancamentoApp.distribuir(${i})">÷</button><button type="button" title="Remover a linha" onclick="OrionNovoLancamentoApp.remover(${i})"><span class="ico-lixeira" aria-hidden="true"></span></button>` : ''}</td></tr>`;
      }).join('');
      const hist = (a.historico || []).slice(-1)[0];
      const devolvido = hist && hist.para === 'Rascunho' && hist.de === 'Em aprovação';
      return `<div class="nlc-cab"><button type="button" class="btn btn-outline" style="height:36px" onclick="OrionNovoLancamentoApp.voltar()">‹ Voltar</button>
          <span class="nlc-tit">${esc(a.departamento.nome)} · ${esc(TIPOS_DOC[a.tipo])}</span>${this.htmlVersaoCab(a)}<span>${esc(this.ciclo(a.cicloId) ? Ci.rotulo(this.ciclo(a.cicloId)) : a.ciclo)}</span>${this.seloStatus(a.status)}
          <span class="onc-mini" style="font-size:0.74rem">Atualizado ${esc(dataHoraBr(a.alterado_em))} por ${esc(a.alterado_por || '–')}</span>
          ${a.corte ? `<span class="onc-mini" style="font-size:0.74rem" title="Gravado ao criar o lançamento, em ${esc(dataHoraBr(a.corte.em))}">Corte: ${a.corte.realizado_ate ? `realizado até ${MESES[a.corte.realizado_ate - 1]}/${String(a.ano).slice(2)}` : 'sem meses de realizado'}${a.corte.fechado_ate ? ` · fechado até ${MESES[a.corte.fechado_ate - 1]}` : ''}</span>` : ''}</div>
        ${devolvido ? `<div class="onc-aviso is-erro">Devolvido para ajuste por ${esc(hist.por)} em ${esc(dataHoraBr(hist.em))}${hist.motivo ? ': "' + esc(hist.motivo) + '"' : '.'}</div>` : ''}
        ${motivo ? `<div class="onc-aviso is-info">${esc(motivo)}</div>` : ''}
        ${this.erros.length ? `<div class="nlc-erros"><b>Não foi gravado:</b><ul>${this.erros.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
        <div class="onc-barra">
          <label>Buscar<input type="search" style="height:40px;box-sizing:border-box;padding:0 10px;border:1px solid #cbd5e1;border-radius:8px;min-width:240px" value="${esc(e.busca)}" placeholder="centro, plano ou observação" oninput="OrionNovoLancamentoApp.buscar(this.value)"></label>
          <span class="onc-esp"></span>
          ${this.htmlBotoesVersao(a)}
          ${a.anterior ? `<button type="button" class="btn btn-outline" onclick="OrionNovoLancamentoApp.oQueMudou()" title="Diferenças para ${esc(a.anterior.rotulo)}">O que mudou</button>` : ''}
          ${pode ? `<button type="button" class="btn btn-outline" id="nlc-desf" onclick="OrionNovoLancamentoApp.desfazer()"${e.undo.length ? '' : ' disabled'} title="Desfazer a última alteração (Ctrl+Z)">↶ Desfazer</button>` : ''}
          ${pode ? `<button type="button" class="btn btn-primary" onclick="OrionNovoLancamentoApp.salvar()"${this.salvando ? ' disabled' : ''}><i data-lucide="save"></i> ${this.salvando ? 'Salvando…' : 'Salvar'}</button>
            <button type="button" class="btn btn-primary" onclick="OrionNovoLancamentoApp.enviar()"${this.salvando ? ' disabled' : ''}><i data-lucide="send"></i> Enviar para aprovação</button>` : ''}
          ${a.status === 'Aprovado' && this.podePedirReabertura(a) ? `<button type="button" class="btn btn-outline" onclick="OrionNovoLancamentoApp.pedirReabertura()">Pedir reabertura</button>` : ''}
        </div>
        ${pode ? `<div class="nlc-inc" id="nlc-inc"></div>` : ''}
        <div class="cc-scroll nlc-grade"><table class="cc-table">
          <colgroup><col class="c-cc"><col class="c-pl">${MESES.map(() => '<col class="c-m">').join('')}<col class="c-t">${temAnt ? '<col class="c-d">' : ''}<col class="c-obs"><col class="c-x"></colgroup>
          <thead><tr><th>Centro de custo</th><th>Plano financeiro</th>${MESES.map((m, i) => `<th class="is-right${trav.has(i + 1) ? ' is-trav' : ''}" title="${trav.has(i + 1) ? 'Mês travado (fechado ou realizado do forecast)' : ''}">${m}</th>`).join('')}<th class="is-right">Total</th>${temAnt ? `<th class="is-right" title="Total da linha menos o total de ${esc(a.anterior.rotulo)}">Dif. anterior</th>` : ''}<th>Observação</th><th></th></tr></thead>
          <tbody>${corpo || `<tr><td colspan="17" style="text-align:center;padding:30px;white-space:normal;">Nenhuma linha. ${pode ? 'Inclua centro e plano acima.' : ''}</td></tr>`}</tbody>
          <tfoot><tr><td colspan="2">Total</td>${tots.map((v, m) => `<td class="is-right" id="nlc-f-${m}">${C().fmtReais(v, true)}</td>`).join('')}<td class="is-right" id="nlc-ft">${C().fmtReais(tots.reduce((s, v) => s + v, 0), true)}</td>${temAnt ? `<td class="is-right" id="nlc-fd">${C().fmtReais(tots.reduce((s, v) => s + v, 0) - [...ant.values()].reduce((s, x) => s + C().somaMeses(x.m), 0), true)}</td>` : ''}<td colspan="2"></td></tr></tfoot>
        </table></div>
        <div class="onc-mini" style="margin-top:6px;font-size:0.72rem">Setas e Enter andam pela grade (Shift+Enter sobe). Arraste para selecionar células: Delete limpa, Ctrl+C copia. A alça verde no canto da célula copia o valor para as células seguintes. Ctrl+Z desfaz. Cola bloco do Excel (meses nas colunas). Amarelo = mudou e não foi salvo${a.anterior ? `; o número pequeno riscado é o valor de ${esc(a.anterior.rotulo)}` : ''}. Clique no centro ou no plano para ver a linha. Meses em cinza estão travados.</div>`;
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
      this.marcar();
      this.ed.linhas.push({ cc: inc.cc, plano: inc.plano, m: new Array(12).fill(0), obs: '' });
      this.ed.linhas.sort((a, b) => String(a.cc).localeCompare(String(b.cc), 'pt-BR', { numeric: true }) || String(a.plano).localeCompare(String(b.plano), 'pt-BR', { numeric: true }));
      inc.plano = '';
      this.sujo = true;
      this.render();
    },
    async remover(i) {
      const l = this.ed.linhas[i];
      if (!l || TRAVA_ORIGEM[l.origem]) return;
      const trav = this.travados(this.aberto);
      if (l.m.some((v, m) => v && trav.has(m + 1))) return toast('A linha tem valor em mês travado e não pode ser removida.', 'error');
      if (!(await confirmar({ titulo: 'Remover linha', texto: `Remover ${l.cc} + ${l.plano} (${C().fmtReais(C().somaMeses(l.m))})?`, botao: 'Remover', perigo: true }))) return;
      this.marcar();
      this.ed.linhas.splice(i, 1);
      this.sujo = true;
      this.render();
    },
    async distribuir(i) {
      const l = this.ed.linhas[i], trav = this.travados(this.aberto);
      const abertos = MESES.map((_, m) => m).filter((m) => !trav.has(m + 1));
      if (!l || TRAVA_ORIGEM[l.origem] || !abertos.length) return;
      const v = window.MlJanela ? await window.MlJanela.pedirTexto({ titulo: 'Distribuir nos meses', texto: `${l.cc} + ${l.plano}: o valor é dividido igualmente nos ${abertos.length} meses abertos (os centavos que sobram vão para o último).`, rotulo: 'Total a distribuir (R$)', botao: 'Distribuir' }) : window.prompt('Total a distribuir (R$)');
      if (v == null) return;
      if (!C().numeroValido(v)) return toast(`"${v}" não é um número.`, 'error');
      const tot = C().centavosDigitado(v), parte = Math.trunc(tot / abertos.length);
      this.marcar();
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
    setObs(i, v) { if (this.ed.linhas[i] && !TRAVA_ORIGEM[this.ed.linhas[i].origem]) { this.ed.linhas[i].obs = String(v || ''); this.sujo = true; } },
    setValor(i, m, valor) {
      const l = this.ed.linhas[i];
      if (!l || TRAVA_ORIGEM[l.origem] || this.travados(this.aberto).has(m + 1)) return;
      const inp = document.querySelector(`.nlc-grade input[data-i="${i}"][data-m="${m}"]`);
      if (!C().numeroValido(valor)) {
        if (inp) { inp.value = l.m[m] ? C().fmtReais(l.m[m]) : ''; inp.style.outline = '2px solid #dc2626'; inp.title = `"${valor}" não é um número: ficou o valor anterior.`; }
        return toast(`"${valor}" não é um número. Ficou o valor anterior.`, 'error');
      }
      const novo = C().centavosDigitado(valor);
      if (inp) { inp.style.outline = ''; inp.title = ''; inp.value = novo ? C().fmtReais(novo) : ''; }
      if (novo === (Number(l.m[m]) || 0)) return;
      if (!this._lote) this.marcar();
      l.m[m] = novo;
      this.sujo = true;
      this.atualizarCelula(i, m);
      const put = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = C().fmtReais(v, true); };
      const t = document.getElementById('nlc-t-' + i); if (t) t.textContent = C().fmtReais(C().somaMeses(l.m));
      const col = this.ed.linhas.reduce((s, x) => s + (Number(x.m[m]) || 0), 0);
      put('nlc-f-' + m, col);
      put('nlc-ft', this.total(this.ed.linhas));
    },
    visiveis() { return [...document.querySelectorAll('.nlc-grade tr[data-linha]')].filter((tr) => tr.style.display !== 'none').map((tr) => Number(tr.getAttribute('data-linha'))); },
    tecla(ev, i, m) {
      const t = ev.target, k = ev.key, ctrl = ev.ctrlKey || ev.metaKey;
      if (ctrl && (k === 'z' || k === 'Z')) { ev.preventDefault(); t.dispatchEvent(new Event('change')); return this.desfazer(); }
      const multi = this._sel && (this._sel.i0 !== this._sel.i1 || this._sel.m0 !== this._sel.m1);
      if (multi && (k === 'Delete' || k === 'Backspace')) { ev.preventDefault(); return this.limparSelecao(); }
      if (multi && ctrl && (k === 'c' || k === 'C')) { ev.preventDefault(); return this.copiarSelecao(); }
      const tudo = t.selectionStart === 0 && t.selectionEnd === t.value.length;
      let di = 0, dm = 0;
      if (k === 'Enter') di = ev.shiftKey ? -1 : 1;
      else if (k === 'ArrowDown') di = 1; else if (k === 'ArrowUp') di = -1;
      else if (k === 'ArrowRight' && (tudo || t.selectionEnd === t.value.length)) dm = 1;
      else if (k === 'ArrowLeft' && (tudo || t.selectionStart === 0)) dm = -1;
      else return;
      ev.preventDefault();
      t.dispatchEvent(new Event('change'));
      this.limparMarcas(); this._sel = null;
      this.mover(i, m, di, dm);
    },
    /** Vai para a próxima célula editável na direção (pula meses travados e linhas escondidas pela busca). */
    mover(i, m, di, dm) {
      const vis = this.visiveis();
      let p = vis.indexOf(i), mm = m;
      for (let n = 0; n < 24; n++) {
        p += di; mm += dm;
        if (p < 0 || p >= vis.length || mm < 0 || mm > 11) return;
        const el = document.querySelector(`.nlc-grade input[data-i="${vis[p]}"][data-m="${mm}"]`);
        if (el && !el.disabled) { el.focus(); el.select(); return; }
        if (di) return;
      }
    },

    // ----- comparação com o gravado e com a versão anterior -----
    mapaAnterior() { const a = this.aberto; return new Map(((a && a.anterior && a.anterior.linhas) || []).map((l) => [l.cc + '|' + l.plano, l])); },
    mapaGravado() { const a = this.aberto; return new Map(((a && a.linhas) || []).map((l) => [l.cc + '|' + l.plano, l])); },
    classeCel(l, m, la, lg, trav) {
      const v = Number(l.m[m]) || 0, c = ['is-cel'];
      if ((lg ? Number(lg.m[m]) || 0 : 0) !== v) c.push('nlc-sujo');
      if (this.aberto.anterior && !trav.has(m + 1) && (la ? Number(la.m[m]) || 0 : 0) !== v) c.push('nlc-mud');
      return c.join(' ');
    },
    htmlAnt(l, m, la, trav) {
      if (!this.aberto.anterior || trav.has(m + 1)) return '';
      const va = la ? Number(la.m[m]) || 0 : 0;
      return va !== (Number(l.m[m]) || 0) ? `<s class="nlc-ant" title="Em ${esc(this.aberto.anterior.rotulo)}">${va ? C().fmtReais(va, true) : '0'}</s>` : '';
    },
    txtDif(l, la) { const d = C().somaMeses(l.m) - (la ? C().somaMeses(la.m) : 0); return d ? (d > 0 ? '+' : '') + C().fmtReais(d, true) : '–'; },
    classeDif(l, la) { const d = C().somaMeses(l.m) - (la ? C().somaMeses(la.m) : 0); return 'nlc-dif' + (d > 0 ? ' is-pos' : d < 0 ? ' is-neg' : ''); },
    /** Redesenha só o que depende da célula (classe, riscado, totais), sem perder o foco. */
    atualizarCelula(i, m) {
      const l = this.ed.linhas[i], k = l.cc + '|' + l.plano, la = this.mapaAnterior().get(k), lg = this.mapaGravado().get(k), trav = this.travados(this.aberto);
      const td = document.getElementById(`nlc-c-${i}-${m}`);
      if (td) {
        td.className = this.classeCel(l, m, la, lg, trav);
        const s = td.querySelector('s.nlc-ant'); if (s) s.remove();
        const h = this.htmlAnt(l, m, la, trav); if (h) td.insertAdjacentHTML('afterbegin', h);
        const inp = td.querySelector('input'); if (inp && document.activeElement !== inp) inp.value = l.m[m] ? C().fmtReais(l.m[m]) : '';
      }
      const put = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = C().fmtReais(v, true); };
      const t = document.getElementById('nlc-t-' + i); if (t) t.textContent = C().fmtReais(C().somaMeses(l.m));
      put('nlc-f-' + m, this.ed.linhas.reduce((s2, x) => s2 + (Number(x.m[m]) || 0), 0));
      put('nlc-ft', this.total(this.ed.linhas));
      const d = document.getElementById('nlc-d-' + i); if (d) { d.textContent = this.txtDif(l, la); d.className = 'is-right ' + this.classeDif(l, la); }
      const fd = document.getElementById('nlc-fd'); if (fd) fd.textContent = C().fmtReais(this.total(this.ed.linhas) - this.total((this.aberto.anterior || {}).linhas || []), true);
      const b = document.getElementById('nlc-desf'); if (b) b.disabled = !this.ed.undo.length;
    },

    // ----- desfazer -----
    marcar() { const u = this.ed.undo || (this.ed.undo = []); u.push(clone(this.ed.linhas)); if (u.length > 60) u.shift(); const b = document.getElementById('nlc-desf'); if (b) b.disabled = false; },
    desfazer() {
      const u = this.ed && this.ed.undo;
      if (!u || !u.length) return toast('Nada para desfazer.', 'error');
      this.ed.linhas = u.pop();
      this.sujo = true; this._sel = null;
      this.render();
    },

    // ----- seleção por arraste e alça de preencher -----
    ligarGrade() {
      const g = document.querySelector('.nlc-grade');
      if (!g || g._ligada) return;
      g._ligada = true;
      const cel = (el) => { const inp = el && el.closest && el.closest('td.is-cel') && el.closest('td.is-cel').querySelector('input.nlc-v'); return inp ? { i: Number(inp.dataset.i), m: Number(inp.dataset.m), inp } : null; };
      g.addEventListener('mousedown', (ev) => {
        const c = cel(ev.target);
        if (!c) return;
        if (ev.target.classList.contains('nlc-alca')) { ev.preventDefault(); this._fill = { i: c.i, m: c.m, i1: c.i, m1: c.m }; return; }
        this.limparMarcas();
        this._sel = { i0: c.i, m0: c.m, i1: c.i, m1: c.m }; this._arr = true;
      });
      g.addEventListener('mouseover', (ev) => {
        const c = cel(ev.target);
        if (!c) return;
        if (this._fill) { this._fill.i1 = c.i; this._fill.m1 = c.m; return this.pintar('nlc-fill', this.faixaFill()); }
        if (this._arr && this._sel && (c.i !== this._sel.i1 || c.m !== this._sel.m1)) {
          this._sel.i1 = c.i; this._sel.m1 = c.m;
          if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
          window.getSelection && window.getSelection().removeAllRanges();
          this.pintar('nlc-sel', this.celulasSel());
        }
      });
      if (!this._upLigado) {
        this._upLigado = true;
        document.addEventListener('mouseup', () => {
          this._arr = false;
          if (this._fill) { const f = this._fill; this._fill = null; this.preencher(f); }
        });
        document.addEventListener('keydown', (ev) => {
          if (!this.aberto || !this._sel || document.activeElement && document.activeElement.classList && document.activeElement.classList.contains('nlc-v')) return;
          const ctrl = ev.ctrlKey || ev.metaKey;
          if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); this.limparSelecao(); }
          else if (ctrl && (ev.key === 'c' || ev.key === 'C')) { ev.preventDefault(); this.copiarSelecao(); }
          else if (ctrl && (ev.key === 'z' || ev.key === 'Z')) { ev.preventDefault(); this.desfazer(); }
        });
      }
    },
    /** Células [i, m] da seleção, na ordem da tela (linhas visíveis). */
    celulasSel() {
      const s = this._sel; if (!s) return [];
      const vis = this.visiveis(), a = vis.indexOf(s.i0), b = vis.indexOf(s.i1);
      const out = [];
      for (let p = Math.min(a, b); p <= Math.max(a, b); p++) for (let m = Math.min(s.m0, s.m1); m <= Math.max(s.m0, s.m1); m++) out.push([vis[p], m]);
      return out;
    },
    faixaFill() {
      const f = this._fill, vis = this.visiveis(), a = vis.indexOf(f.i), b = vis.indexOf(f.i1);
      const out = [];
      if (Math.abs(b - a) > Math.abs(f.m1 - f.m)) { for (let p = Math.min(a, b); p <= Math.max(a, b); p++) out.push([vis[p], f.m]); }
      else for (let m = Math.min(f.m, f.m1); m <= Math.max(f.m, f.m1); m++) out.push([f.i, m]);
      return out;
    },
    pintar(cls, cels) {
      document.querySelectorAll('.nlc-grade td.' + cls).forEach((td) => td.classList.remove(cls));
      if (cels.length < 2) return;
      cels.forEach(([i, m]) => { const td = document.getElementById(`nlc-c-${i}-${m}`); if (td) td.classList.add(cls); });
    },
    limparMarcas() { this.pintar('nlc-sel', []); this.pintar('nlc-fill', []); },
    editavel(i, m) { return !this.motivoSemEdicao(this.aberto) && !this.travados(this.aberto).has(m + 1) && !!this.ed.linhas[i] && !TRAVA_ORIGEM[this.ed.linhas[i].origem]; },
    preencher(f) {
      const cels = this.faixaFill().filter(([i, m]) => !(i === f.i && m === f.m));
      this.pintar('nlc-fill', []);
      if (!cels.length) return;
      const v = Number(this.ed.linhas[f.i].m[f.m]) || 0;
      this.marcar();
      let n = 0;
      cels.forEach(([i, m]) => { if (this.editavel(i, m)) { this.ed.linhas[i].m[m] = v; n++; } });
      this.sujo = true;
      this.render();
      toast(`${C().fmtReais(v)} copiado em ${n} célula(s).`);
    },
    limparSelecao() {
      const cels = this.celulasSel().filter(([i, m]) => this.editavel(i, m) && Number(this.ed.linhas[i].m[m]));
      if (!cels.length) return;
      this.marcar();
      cels.forEach(([i, m]) => { this.ed.linhas[i].m[m] = 0; });
      this.sujo = true; this._sel = null;
      this.render();
      toast(`${cels.length} célula(s) zeradas. Ctrl+Z desfaz.`);
    },
    copiarSelecao() {
      const s = this._sel, vis = this.visiveis(), a = vis.indexOf(s.i0), b = vis.indexOf(s.i1), linhas = [];
      for (let p = Math.min(a, b); p <= Math.max(a, b); p++) {
        const l = this.ed.linhas[vis[p]], c = [];
        for (let m = Math.min(s.m0, s.m1); m <= Math.max(s.m0, s.m1); m++) c.push(l.m[m] ? (l.m[m] / 100).toFixed(2).replace('.', ',') : '0');
        linhas.push(c.join('\t'));
      }
      const txt = linhas.join('\n');
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(() => toast('Copiado: cole no Excel.'), () => toast('O navegador não deixou copiar.', 'error'));
    },

    // ----- painel da linha e "o que mudou" -----
    painelLinha(i) {
      const l = this.ed.linhas[i];
      if (!l) return;
      const a = this.aberto, k = l.cc + '|' + l.plano, la = this.mapaAnterior().get(k), lg = this.mapaGravado().get(k), trav = this.travados(a);
      const f = (v) => (v ? C().fmtReais(v, true) : '–');
      const linhasT = MESES.map((mes, m) => `<tr><td>${mes}${trav.has(m + 1) ? ' (travado)' : ''}</td><td class="is-right">${f(l.m[m])}</td><td class="is-right">${f(lg && lg.m[m])}</td>${a.anterior ? `<td class="is-right">${f(la && la.m[m])}</td><td class="is-right">${f((Number(l.m[m]) || 0) - (la ? Number(la.m[m]) || 0 : 0))}</td>` : ''}</tr>`).join('');
      const tot = (x) => (x ? C().somaMeses(x.m) : 0);
      const hist = (a.historico_celulas || []).filter((h) => h.cc === l.cc && h.plano === l.plano).slice(-15).reverse();
      const html = `<div style="font-size:0.8rem;margin-bottom:8px"><b>${esc(l.cc)}</b> ${esc(this.nomeCc(l.cc))}<br><b>${esc(l.plano)}</b> ${esc(this.nomePl(l.plano))}${l.obs ? `<br>Observação: ${esc(l.obs)}` : ''}</div>
        <div class="cc-scroll" style="max-height:50vh"><table class="cc-table"><thead><tr><th>Mês</th><th class="is-right">Na tela</th><th class="is-right">Gravado</th>${a.anterior ? `<th class="is-right" title="${esc(a.anterior.rotulo)}">Anterior</th><th class="is-right">Dif.</th>` : ''}</tr></thead>
        <tbody>${linhasT}</tbody><tfoot><tr><td>Total</td><td class="is-right">${f(tot(l))}</td><td class="is-right">${f(tot(lg))}</td>${a.anterior ? `<td class="is-right">${f(tot(la))}</td><td class="is-right">${f(tot(l) - tot(la))}</td>` : ''}</tr></tfoot></table></div>
        ${a.anterior ? `<div class="onc-mini" style="font-size:0.72rem;margin-top:4px">Anterior = ${esc(a.anterior.rotulo)}.</div>` : ''}
        ${hist.length ? `<div style="margin-top:10px;font-weight:700;font-size:0.78rem">Alterações gravadas</div><div class="cc-scroll" style="max-height:28vh"><table class="cc-table"><thead><tr><th>Quando</th><th>Quem</th><th>Mês</th><th class="is-right">Antes</th><th class="is-right">Depois</th></tr></thead><tbody>${hist.map((h) => `<tr><td>${esc(dataHoraBr(h.em))}</td><td>${esc(h.por)}</td><td>${MESES[h.mes - 1]}</td><td class="is-right">${f(h.antes)}</td><td class="is-right">${f(h.depois)}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
      if (window.MlJanela) window.MlJanela.confirmar({ titulo: 'Linha do lançamento', html, botao: 'Ok', largura: 680 });
    },
    oQueMudou() {
      const a = this.aberto;
      if (!a.anterior) return;
      const ant = this.mapaAnterior(), atual = new Map(this.ed.linhas.map((l) => [l.cc + '|' + l.plano, l])), trav = this.travados(a);
      const itens = [];
      new Set([...ant.keys(), ...atual.keys()]).forEach((k) => {
        const l = atual.get(k), la = ant.get(k);
        const meses = MESES.map((mes, m) => ({ mes, m, de: la ? Number(la.m[m]) || 0 : 0, para: l ? Number(l.m[m]) || 0 : 0 })).filter((x) => x.de !== x.para && !trav.has(x.m + 1));
        if (!meses.length) return;
        const [cc, plano] = k.split('|');
        itens.push({ cc, plano, meses, dif: meses.reduce((s2, x) => s2 + x.para - x.de, 0), nova: !la, saiu: !l });
      });
      itens.sort((x, y) => Math.abs(y.dif) - Math.abs(x.dif));
      const f = (v) => (v ? C().fmtReais(v, true) : '0');
      const html = !itens.length ? `<p>Nada mudou nos meses abertos em relação a ${esc(a.anterior.rotulo)}.</p>` : `<p style="font-size:0.8rem;margin:0 0 8px">Meses abertos que mudaram em relação a <b>${esc(a.anterior.rotulo)}</b> (incluindo o que ainda não foi salvo). Diferença total: <b>${C().fmtReais(itens.reduce((s2, x) => s2 + x.dif, 0))}</b>.</p>
        <div class="cc-scroll" style="max-height:56vh"><table class="cc-table is-confortavel"><colgroup><col style="width:34%"><col><col style="width:110px"></colgroup><thead><tr><th>Centro · plano</th><th>Meses (antes → agora)</th><th class="is-right">Dif.</th></tr></thead><tbody>${itens.map((x) => `<tr><td title="${esc(this.nomeCc(x.cc) + ' · ' + this.nomePl(x.plano))}"><b>${esc(x.cc)}</b> ${esc(this.nomePl(x.plano) || x.plano)}${x.nova ? ' <span class="onc-selo is-aberto">NOVA</span>' : x.saiu ? ' <span class="cc-selo-alerta">SAIU</span>' : ''}</td><td style="white-space:normal">${x.meses.map((y) => `${y.mes}: <s>${f(y.de)}</s> → ${f(y.para)}`).join(' · ')}</td><td class="is-right">${(x.dif > 0 ? '+' : '') + C().fmtReais(x.dif, true)}</td></tr>`).join('')}</tbody></table></div>`;
      if (window.MlJanela) window.MlJanela.confirmar({ titulo: 'O que mudou', html, botao: 'Ok', largura: 900 });
    },
    colar(ev, i, m) {
      const txt = (ev.clipboardData || window.clipboardData).getData('text');
      if (!/[\t\n]/.test(String(txt || '').trim())) return;
      ev.preventDefault();
      const vis = this.visiveis(), ini = vis.indexOf(i);
      let ruins = 0;
      this.marcar(); this._lote = true;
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
      this._lote = false;
      if (ruins) toast(`${ruins} célula(s) coladas não eram número e ficaram com o valor anterior.`, 'error');
    },

    /** Células que mudaram entre duas listas de linhas: [{cc, plano, mes (1-12), antes, depois}] (centavos). */
    diferencas(de, para) {
      const a = new Map((de || []).map((l) => [l.cc + '|' + l.plano, l])), b = new Map((para || []).map((l) => [l.cc + '|' + l.plano, l])), out = [];
      new Set([...a.keys(), ...b.keys()]).forEach((k) => {
        const x = a.get(k), y = b.get(k), [cc, plano] = k.split('|');
        for (let m = 0; m < 12; m++) { const v0 = x ? Number(x.m[m]) || 0 : 0, v1 = y ? Number(y.m[m]) || 0 : 0; if (v0 !== v1) out.push({ cc, plano, mes: m + 1, antes: v0, depois: v1 }); }
      });
      return out;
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
        const cels = this.diferencas(atual.linhas || [], e.linhas).map((x) => Object.assign({ em: agora, por: quem }, x));
        const novo = Object.assign({}, atual, {
          historico_celulas: (atual.historico_celulas || []).concat(cels).slice(-3000),
          linhas: e.linhas.map((l) => Object.assign({ cc: l.cc, plano: l.plano, m: l.m.map((v) => Number(v) || 0), obs: l.obs || '' }, l.origem ? { origem: l.origem } : {})),
          ...(e.quadro ? { quadro: e.quadro } : {}),
          rev: Number(atual.rev || 0) + 1, alterado_em: agora, alterado_por: quem,
          historico: (atual.historico || []).concat([{ em: agora, por: quem, acao: mudar ? mudar.acao : 'salvar', de: atual.status, para: mudar ? mudar.para : atual.status, motivo: '', alteradas: cels.length, linhas: e.linhas.length, total: this.total(e.linhas) }])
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
      const motivo = window.MlJanela ? await window.MlJanela.pedirTexto({ titulo: 'Pedir reabertura', texto: `${TIPOS_DOC[a.tipo]} de ${a.departamento.nome} está Aprovado. Quem aprova recebe o pedido na tela Aprovações.`, rotulo: 'Motivo da reabertura', botao: 'Pedir reabertura', obrigatorio: true }) : window.prompt('Motivo da reabertura');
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
      if (!this.ed.linhas.length && !a.par_despesas) return toast('O lançamento não tem linhas.', 'error'); // as receitas que andam com as despesas de Pessoas podem ficar vazias numa versão
      if (!(await confirmar({ titulo: 'Enviar para aprovação', texto: `Enviar ${TIPOS_DOC[a.tipo].toLowerCase()} de ${a.departamento.nome} (${C().fmtReais(this.total(this.ed.linhas))} no ano) para o diretor ou gerente aprovar? Depois de enviado, só volta a editar se for devolvido.`, botao: 'Enviar' }))) return;
      if (await this.gravar({ acao: 'enviar', para: 'Em aprovação' })) { toast('Enviado para aprovação.'); this.render(); }
    }
  };

  window.OrionNovoLancamentoApp = App;
  window.OrionNovoLancamento = { COL, TIPOS_DOC, MESES, nomeAcao, mesesRealizado, chave, nomeVersao, ehPrincipal, valendo, ehValendo, versoes, mapaValendo, listar: () => App.listar(), listarValendo: async () => valendo(await App.listar()), total: (l) => App.total(l), totalDoc: (x) => App.totalDoc(x), realizadoDept: (...x) => App.realizadoDept(...x), criarMontadoAuto: (...x) => App.criarMontadoAuto(...x), mapaDepartamento: (cad) => App.mapaDepartamento(cad) };
  document.addEventListener('tabChanged', (e) => { if (e.detail === TAB) App.abrir(); });
})();
