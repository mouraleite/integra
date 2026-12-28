/* Órion › Orçamento e Forecast › Ciclos — cadastro dos ciclos de orçamento e de forecast (decisão do Marcelo, 16/12/2026).
 *
 * Cada ciclo: tipo (Orçamento | Forecast), ano, versão (ex.: "3+9"), nome opcional, 6 etapas com início e fim
 * (abertura, premissas, lançamento das áreas, aprovação, consolidação, versão oficial), departamentos que participam
 * (cadastro de Departamentos do Órion; padrão: todos os ativos), situação (Planejado, Aberto, Em aprovação, Fechado),
 * observação e o histórico de alterações (quem, quando, o que mudou, antes e depois, motivo).
 * Fechar deixa o ciclo somente leitura; reabrir pede motivo. Excluir (só administrador) só marca o ciclo como excluído.
 * Nada de cálculo de orçamento aqui: é só o cadastro.
 *
 * Dados: orion_config/orion_novo_ciclos (OrionStore: { itens: [ciclo], versao }; a gravação confere a versão).
 * Permissões: ver = sub_orion_novo_ciclos_acessar; criar, editar, fechar e reabrir = sub_orion_novo_editar_ciclos_acessar.
 * Administrador faz tudo.
 *
 * Leitura para as outras telas da seção (Painel da área, Lançamento, Aprovar, Central): window.OrionNovoCiclos
 *   await OrionNovoCiclos.lerCiclos()                        → ciclos não excluídos, mais recentes primeiro, com rotulo e etapaHoje
 *   await OrionNovoCiclos.cicloVigente({ tipo, departamentoId, data }) → ciclo Aberto/Em aprovação do departamento (ou null)
 *   OrionNovoCiclos.etapaAtual(ciclo, "AAAA-MM-DD")          → { status: "em"|"antes"|"entre"|"depois", etapa, proxima }
 *   OrionNovoCiclos.prazos(ciclo)                            → [{ chave, nome, inicio, fim }] na ordem das etapas
 *   OrionNovoCiclos.participa(ciclo, departamentoId), .rotulo(ciclo), .somenteLeitura(ciclo), ETAPAS, SITUACOES
 */
(function () {
  'use strict';

  const CHAVE = 'orion_novo_ciclos';
  const TAB = 'orion-novo-ciclos';

  const ETAPAS = [
    { chave: 'abertura', nome: 'Abertura' },
    { chave: 'premissas', nome: 'Premissas' },
    { chave: 'lancamento', nome: 'Lançamento das áreas' },
    { chave: 'aprovacao', nome: 'Aprovação' },
    { chave: 'consolidacao', nome: 'Consolidação' },
    { chave: 'oficial', nome: 'Versão oficial' }
  ];
  const SITUACOES = {
    planejado: { nome: 'Planejado', cls: 'is-planejado' },
    aberto: { nome: 'Aberto', cls: 'is-aberto' },
    em_aprovacao: { nome: 'Em aprovação', cls: 'is-aprovacao' },
    fechado: { nome: 'Fechado', cls: 'is-fechado' }
  };
  const TIPOS = { orcamento: 'Orçamento', forecast: 'Forecast' };
  /** O que cada situação quer dizer e o próximo passo (botão na lista). */
  const SIT_FRASE = {
    planejado: 'As áreas ainda não veem este ciclo',
    aberto: 'As áreas lançam e enviam para aprovação',
    em_aprovacao: 'Ninguém edita; só os gerentes e diretores aprovam',
    fechado: 'Somente leitura'
  };
  const AVANCO = {
    planejado: { para: 'aberto', botao: 'Abrir para as áreas', frase: 'as áreas passam a ver o ciclo e a lançar.' },
    aberto: { para: 'em_aprovacao', botao: 'Encerrar lançamentos', frase: 'as áreas não editam mais; só os gerentes e diretores aprovam o que foi enviado.' }
  };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const pad = (n) => String(n).padStart(2, '0');
  const hojeIso = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const dataBr = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '')); return m ? m[3] + '/' + m[2] + '/' + m[1] : '–'; };
  const dataHoraBr = (iso) => {
    const d = iso ? new Date(iso) : null;
    if (!d || isNaN(d)) return '–';
    return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  };
  /** Soma meses a uma data "AAAA-MM-DD"; dia que não existe no mês novo vira o último dia (31/01 + 1 mês = 28 ou 29/02). */
  const somaMes = (iso, n) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if (!m) return iso || '';
    let a = Number(m[1]), mes = Number(m[2]) - 1 + n;
    a += Math.floor(mes / 12); mes = ((mes % 12) + 12) % 12;
    const ult = new Date(a, mes + 1, 0).getDate();
    return a + '-' + pad(mes + 1) + '-' + pad(Math.min(Number(m[3]), ult));
  };
  const diasEntre = (a, b) => {
    const da = new Date(a + 'T12:00:00'), db = new Date(b + 'T12:00:00');
    if (isNaN(da) || isNaN(db)) return null;
    return Math.round((db - da) / 86400000) + 1;
  };

  function ehAdmin() { try { return typeof window.isCrmSuperAdmin === 'function' && !!window.isCrmSuperAdmin(); } catch (e) { return false; } }
  function temPerm(k) { try { return typeof window.hasCrmPerm === 'function' && !!window.hasCrmPerm(k); } catch (e) { return false; } }
  function quem() {
    const u = (window.AppState && AppState.currentUser) || {};
    const nome = typeof window.crmNomeReal === 'function' ? window.crmNomeReal() : (u.name || '');
    return { por: String(u.email || u.mail || ''), porNome: String(nome || u.email || '') };
  }

  // ---------- regras (sem tela) ----------

  function rotulo(c) {
    if (!c) return '';
    const auto = c.tipo === 'forecast'
      ? 'Forecast ' + (c.versao || '?') + ' de ' + (c.ano || '?')
      : 'Orçamento ' + (c.ano || '?') + (c.versao ? ' – ' + c.versao : '');
    return c.nome ? c.nome + ' · ' + auto : auto;
  }
  function prazos(c) {
    const e = (c && c.etapas) || {};
    return ETAPAS.map((x) => ({ chave: x.chave, nome: x.nome, inicio: (e[x.chave] || {}).inicio || '', fim: (e[x.chave] || {}).fim || '' }));
  }
  /** Etapa do ciclo numa data (padrão: hoje). Com etapas sobrepostas, vale a mais adiantada. */
  function etapaAtual(c, data) {
    const h = data || hojeIso();
    const ps = prazos(c).filter((p) => p.inicio && p.fim);
    if (!ps.length) return { status: 'sem_datas', etapa: null, proxima: null };
    const em = ps.filter((p) => p.inicio <= h && h <= p.fim);
    if (em.length) return { status: 'em', etapa: em[em.length - 1], proxima: null };
    const futuras = ps.filter((p) => p.inicio > h).sort((a, b) => a.inicio.localeCompare(b.inicio));
    if (ps.every((p) => p.inicio > h)) return { status: 'antes', etapa: null, proxima: futuras[0] };
    if (!futuras.length) return { status: 'depois', etapa: null, proxima: null };
    return { status: 'entre', etapa: null, proxima: futuras[0] };
  }
  function participa(c, depId) { return !!c && (c.departamentos || []).map(String).indexOf(String(depId)) >= 0; }
  function somenteLeitura(c) { return !c || c.situacao === 'fechado' || !!c.excluido; }
  function inicioCiclo(c) { return prazos(c).map((p) => p.inicio).filter(Boolean).sort()[0] || ''; }
  function fimCiclo(c) { return prazos(c).map((p) => p.fim).filter(Boolean).sort().pop() || ''; }
  function ordenar(lista) {
    return lista.slice().sort((a, b) => inicioCiclo(b).localeCompare(inicioCiclo(a)) || (Number(b.ano) - Number(a.ano)) || rotulo(a).localeCompare(rotulo(b), 'pt-BR'));
  }

  /** "3+9" → "4+8" (próxima versão do forecast). */
  function proximaVersao(v) {
    const m = /^(\d{1,2})\+(\d{1,2})$/.exec(String(v || '').trim());
    if (!m) return '';
    const a = Number(m[1]) + 1, b = Number(m[2]) - 1;
    return b >= 0 ? a + '+' + b : '';
  }

  async function lerBruto() {
    if (!window.OrionStore) throw new Error('Banco do Integra ainda não carregou.');
    return window.OrionStore.ler(CHAVE, []);
  }

  /** Leitura para as outras telas. Ciclos excluídos ficam de fora (a não ser com incluirExcluidos). */
  async function lerCiclos(opc) {
    const o = opc || {};
    const r = await lerBruto();
    const hoje = o.data || hojeIso();
    return ordenar((r.itens || []).filter((c) => o.incluirExcluidos || !c.excluido))
      .map((c) => Object.assign(clone(c), { rotulo: rotulo(c), etapaHoje: etapaAtual(c, hoje) }));
  }

  /** Ciclo vigente (Aberto ou Em aprovação) do tipo e do departamento: o que tem a data dentro do período; senão, o de abertura mais recente. */
  async function cicloVigente(opc) {
    const o = opc || {};
    const h = o.data || hojeIso();
    const lista = (await lerCiclos({ data: h })).filter((c) => (c.situacao === 'aberto' || c.situacao === 'em_aprovacao')
      && (!o.tipo || c.tipo === o.tipo) && (o.departamentoId == null || participa(c, o.departamentoId)));
    return lista.find((c) => inicioCiclo(c) <= h && h <= fimCiclo(c)) || lista[0] || null;
  }

  // ---------- tela ----------

  const CSS = `
  .onc-wrap { font-size: 0.85rem; color: #1c2e24; }
  .onc-trilha { font-size: 0.78rem; color: #64748b; margin-bottom: 4px; }
  .onc-tit { margin: 0 0 4px; color: #105436; }
  .onc-sub { margin: 0 0 14px; color: #475569; font-size: 0.82rem; }
  .onc-barra { display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-end; margin-bottom: 12px; }
  .onc-barra label { display: flex; flex-direction: column; gap: 4px; font-size: 0.72rem; font-weight: 700; color: #475569; }
  .onc-barra select { height: 40px; box-sizing: border-box; min-width: 150px; padding: 0 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; }
  .onc-barra .btn, .onc-modal .onc-pe .btn, .onc-modal .modal-header .btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 40px; box-sizing: border-box; padding: 0 16px; margin: 0; line-height: 1; white-space: nowrap; }
  .onc-barra .btn svg { width: 16px; height: 16px; flex-shrink: 0; }
  .onc-barra .onc-esp { flex: 1 1 auto; }
  .onc-aviso { padding: 10px 12px; border-radius: 8px; margin-bottom: 10px; font-size: 0.82rem; }
  .onc-aviso.is-erro { background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; }
  .onc-aviso.is-info { background: #f0fdf4; color: #14532d; border: 1px solid #bbf7d0; }
  .onc-table col.c-sit { width: 150px; } .onc-avanca { display: block; margin: 4px auto 0; height: 26px; padding: 0 8px; font-size: 0.68rem; white-space: nowrap; } .onc-table col.c-tipo { width: 96px; } .onc-table col.c-ano { width: 64px; }
  .onc-table col.c-etapa { width: 210px; } .onc-table col.c-per { width: 190px; } .onc-table col.c-dep { width: 70px; }
  .onc-table col.c-atu { width: 150px; } .onc-table col.c-acoes { width: 264px; }
  .onc-table td.tvig-acoes { overflow: visible; }
  .onc-table td.onc-duas { white-space: normal; line-height: 1.25; }
  .onc-table .onc-mini { display: block; font-size: 0.66rem; color: #64748b; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .onc-selo { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 0.68rem; font-weight: 700; white-space: nowrap; }
  .onc-selo.is-planejado { background: #f1f5f9; color: #475569; border: 1px solid #cbd5e1; }
  .onc-selo.is-aberto { background: #dcfce7; color: #166534; border: 1px solid #86efac; }
  .onc-selo.is-aprovacao { background: #fef3c7; color: #92400e; border: 1px solid #fcd34d; }
  .onc-selo.is-fechado { background: #e2e8f0; color: #1e293b; border: 1px solid #94a3b8; }
  .onc-etapa-em { font-weight: 700; color: #105436; }
  .onc-overlay { z-index: 1400; padding: 18px; box-sizing: border-box; }
  .onc-overlay.active { display: flex; }
  .onc-modal.modal-box { width: min(920px, 96vw); max-width: 96vw; max-height: 92vh; padding: 0; display: flex; flex-direction: column; overflow: hidden; }
  .onc-modal.is-estreita.modal-box { width: min(560px, 96vw); }
  .onc-modal.is-larga.modal-box { width: min(1180px, 96vw); }
  .onc-modal .modal-header { padding: 16px 22px 12px; margin: 0; flex: 0 0 auto; }
  .onc-modal .modal-header h3 { font-size: 1.12rem; margin: 0; }
  .onc-corpo { padding: 4px 22px 14px; overflow: auto; flex: 1 1 auto; min-height: 0; }
  .onc-pe { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 22px; border-top: 1px solid #e2e8f0; flex: 0 0 auto; align-items: center; }
  .onc-pe .onc-pe-msg { margin-right: auto; color: #991b1b; font-size: 0.8rem; }
  .onc-grade { display: grid; grid-template-columns: 170px 110px 140px 1fr 170px; gap: 12px; margin-bottom: 14px; }
  .onc-campo { display: flex; flex-direction: column; gap: 4px; font-size: 0.72rem; font-weight: 700; color: #475569; min-width: 0; }
  .onc-campo input, .onc-campo select, .onc-campo textarea { box-sizing: border-box; border: 1px solid #cbd5e1; border-radius: 8px; padding: 0 10px; font: inherit; font-size: 0.85rem; font-weight: 400; color: #1c2e24; background: #fff; }
  .onc-campo input, .onc-campo select { height: 40px; }
  .onc-campo textarea { padding: 8px 10px; min-height: 64px; resize: vertical; }
  .onc-campo input:disabled, .onc-campo select:disabled, .onc-campo textarea:disabled, .onc-etapas input:disabled { background: #f8fafc; color: #334155; }
  .onc-campo .onc-dica { font-weight: 400; color: #64748b; font-size: 0.68rem; }
  .onc-secao { font-size: 0.8rem; font-weight: 800; color: #105436; margin: 6px 0 6px; display: flex; align-items: center; gap: 10px; }
  .onc-secao .onc-secao-acoes { margin-left: auto; display: flex; gap: 6px; }
  .onc-secao .onc-secao-acoes button { height: 28px; padding: 0 10px; border-radius: 6px; font-size: 0.72rem; font-weight: 700; cursor: pointer; border: 0; color: #fff; }
  .onc-secao .onc-marcar { background: #1b8253; } .onc-secao .onc-desmarcar { background: #ea7a1a; }
  .onc-etapas { margin-bottom: 14px; }
  .onc-etapas input[type=date] { height: 32px; box-sizing: border-box; border: 1px solid #cbd5e1; border-radius: 6px; padding: 0 6px; font: inherit; font-size: 0.8rem; width: 100%; }
  .onc-etapas td { overflow: visible; }
  .onc-etapas tr.is-erro td { background: #fef2f2; }
  .onc-deps { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 4px 12px; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; margin-bottom: 14px; max-height: 210px; overflow: auto; }
  .onc-deps label { display: flex; gap: 6px; align-items: center; font-size: 0.8rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .onc-deps label.is-inativo { color: #94a3b8; }
  .onc-deps .onc-dir { grid-column: 1 / -1; font-size: 0.68rem; font-weight: 800; color: #64748b; text-transform: uppercase; letter-spacing: 0.03em; margin-top: 4px; }
  .onc-ro { padding: 8px 12px; border-radius: 8px; background: #f1f5f9; color: #334155; margin-bottom: 12px; font-size: 0.8rem; }
  .onc-hist td { white-space: normal; overflow-wrap: anywhere; }
  @media (max-width: 860px) { .onc-grade { grid-template-columns: 1fr 1fr; } }
  `;

  const App = {
    dados: null,          // { itens, versao, atualizadoEm, atualizadoPor }
    deps: null,           // departamentos do cadastro do Órion
    carregando: false,
    erro: '',
    aviso: '',
    filtroAno: '',
    filtroTipo: '',
    ed: null,             // janela aberta: { modo, draft, origem, erro, salvando }

    podeVer() { return ehAdmin() || temPerm('sub_orion_novo_ciclos_acessar'); },
    podeEditar() { return ehAdmin() || temPerm('sub_orion_novo_editar_ciclos_acessar') || temPerm('sub_orion_novo_editar_ciclos_editar'); },
    root() { return document.getElementById(TAB + '-root'); },

    css() {
      if (document.getElementById('onc-css')) return;
      const st = document.createElement('style');
      st.id = 'onc-css';
      st.textContent = CSS;
      document.head.appendChild(st);
    },

    abrir() {
      this.css();
      this.render();
      if (!this.dados && !this.carregando) this.carregar();
    },

    async carregar() {
      this.carregando = true; this.erro = ''; this.render();
      try {
        const [r, d] = await Promise.all([lerBruto(), window.OrionStore.ler('departamentos', null)]);
        this.dados = r;
        this.deps = ((d && d.itens && d.itens.departamentos) || []).slice()
          .sort((a, b) => String(a.diretoria || '').localeCompare(String(b.diretoria || ''), 'pt-BR') || String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'));
      } catch (e) { this.erro = e.message || String(e); }
      this.carregando = false;
      this.render();
    },

    ciclos() { return ordenar(((this.dados && this.dados.itens) || []).filter((c) => !c.excluido)); },
    ciclo(id) { return ((this.dados && this.dados.itens) || []).find((c) => c.id === id) || null; },
    nomeDep(id) { const d = (this.deps || []).find((x) => String(x.id) === String(id)); return d ? d.nome : 'Departamento ' + id; },
    depsAtivos() { return (this.deps || []).filter((d) => d.ativo !== false).map((d) => String(d.id)); },

    render() {
      const root = this.root();
      if (!root) return;
      if (!this.podeVer()) {
        root.innerHTML = `<div class="onc-wrap"><div class="onc-aviso is-erro">Sem permissão para ver os ciclos.</div></div>`;
        return;
      }
      const lista = this.ciclos();
      const anos = [...new Set(lista.map((c) => String(c.ano)))].sort().reverse();
      if (this.filtroAno && anos.indexOf(this.filtroAno) < 0) this.filtroAno = '';
      const vis = lista.filter((c) => (!this.filtroAno || String(c.ano) === this.filtroAno) && (!this.filtroTipo || c.tipo === this.filtroTipo));
      const pode = this.podeEditar();
      const hoje = hojeIso();
      const linhas = vis.map((c) => this.linhaHtml(c, pode, hoje)).join('');
      const vazio = this.carregando ? 'Carregando os ciclos…' : (lista.length ? 'Nenhum ciclo com esses filtros.' : 'Nenhum ciclo cadastrado ainda.' + (pode ? ' Clique em "Novo ciclo".' : ''));
      root.innerHTML = `
        <div class="onc-wrap">
          <div class="onc-trilha">Órion › Orçamento e Forecast</div>
          <h2 class="onc-tit">Calendário e ciclos</h2>
          <p class="onc-sub">Calendário de cada orçamento e forecast: etapas com datas, departamentos que participam e situação. A Controladoria cadastra; Painel da área, Elaborar e Aprovações seguem o ciclo aberto.</p>
          ${this.erro ? `<div class="onc-aviso is-erro">${esc(this.erro)}</div>` : ''}
          ${this.aviso ? `<div class="onc-aviso is-info">${esc(this.aviso)}</div>` : ''}
          <div class="onc-barra">
            <label>Ano<select onchange="OrionNovoCiclosApp.setFiltro('ano', this.value)">
              <option value="">Todos</option>${anos.map((a) => `<option value="${esc(a)}"${a === this.filtroAno ? ' selected' : ''}>${esc(a)}</option>`).join('')}
            </select></label>
            <label>Tipo<select onchange="OrionNovoCiclosApp.setFiltro('tipo', this.value)">
              <option value="">Todos</option>${Object.keys(TIPOS).map((k) => `<option value="${k}"${k === this.filtroTipo ? ' selected' : ''}>${TIPOS[k]}</option>`).join('')}
            </select></label>
            <span class="onc-esp"></span>
            <button type="button" class="btn btn-primary cc-atualizar" onclick="OrionNovoCiclosApp.carregar()"><i data-lucide="refresh-cw"></i> Atualizar</button>
            ${pode ? `<button type="button" class="btn btn-primary" onclick="OrionNovoCiclosApp.novo()"${this.dados ? '' : ' disabled'}><i data-lucide="plus"></i> Novo ciclo</button>` : ''}
          </div>
          <div class="cc-scroll">
            <table class="cc-table is-confortavel onc-table">
              <colgroup><col><col class="c-tipo"><col class="c-ano"><col class="c-sit"><col class="c-etapa"><col class="c-per"><col class="c-dep"><col class="c-atu"><col class="c-acoes"></colgroup>
              <thead><tr><th>Ciclo</th><th>Tipo</th><th class="is-center">Ano</th><th class="is-center">Situação</th><th>Etapa hoje</th><th>Período</th><th class="is-center">Deptos.</th><th>Atualizado</th><th class="is-right">Ações</th></tr></thead>
              <tbody>${linhas || `<tr><td colspan="9" style="text-align:center;padding:30px;white-space:normal;">${esc(vazio)}</td></tr>`}</tbody>
            </table>
          </div>
        </div>`;
      if (window.lucide) window.lucide.createIcons();
    },

    etapaHtml(c, hoje) {
      if (c.situacao === 'fechado') return `<span class="onc-mini" style="font-size:0.78rem">Ciclo fechado</span>`;
      const e = etapaAtual(c, hoje);
      if (e.status === 'em') return `<span class="onc-etapa-em">${esc(e.etapa.nome)}</span><span class="onc-mini">até ${dataBr(e.etapa.fim)}</span>`;
      if (e.status === 'antes') return `Ainda não começou<span class="onc-mini">${esc(e.proxima.nome)} em ${dataBr(e.proxima.inicio)}</span>`;
      if (e.status === 'entre') return `Entre etapas<span class="onc-mini">Próxima: ${esc(e.proxima.nome)} em ${dataBr(e.proxima.inicio)}</span>`;
      if (e.status === 'depois') return `Calendário encerrado<span class="onc-mini">última etapa até ${dataBr(fimCiclo(c))}</span>`;
      return '–';
    },

    linhaHtml(c, pode, hoje) {
      const s = SITUACOES[c.situacao] || SITUACOES.planejado;
      const fechado = c.situacao === 'fechado';
      const id = esc(c.id);
      const acoes = [{ tipo: 'ver', onclick: `OrionNovoCiclosApp.ver('${id}')` }];
      if (pode) {
        acoes.push({ tipo: 'editar', onclick: `OrionNovoCiclosApp.editar('${id}')`, desabilitado: fechado, title: fechado ? 'Ciclo fechado: reabra para editar' : 'Editar' });
        if (c.tipo === 'forecast') acoes.push({ tipo: 'copiar', onclick: `OrionNovoCiclosApp.copiar('${id}')`, title: 'Copiar para o próximo forecast (datas +1 mês)' });
        acoes.push(fechado
          ? { icone: 'lock-open', title: 'Reabrir o ciclo (pede motivo)', onclick: `OrionNovoCiclosApp.reabrir('${id}')` }
          : { icone: 'lock', title: 'Fechar o ciclo (fica somente leitura)', onclick: `OrionNovoCiclosApp.fechar('${id}')` });
      }
      acoes.push({ tipo: 'historico', onclick: `OrionNovoCiclosApp.historico('${id}')`, title: 'Histórico de alterações' });
      if (ehAdmin()) acoes.push({ tipo: 'excluir', onclick: `OrionNovoCiclosApp.excluir('${id}')`, title: 'Excluir (só administrador; fica guardado como excluído)' });
      const nDeps = (c.departamentos || []).length;
      const auto = rotulo(Object.assign({}, c, { nome: '' }));
      return `<tr class="is-clicavel" tabindex="0" role="button" onclick="OrionNovoCiclosApp.ver('${id}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();OrionNovoCiclosApp.ver('${id}')}">
        <td class="onc-duas" title="${esc(rotulo(c))}"><b>${esc(c.nome || auto)}</b>${c.nome ? `<span class="onc-mini">${esc(auto)}</span>` : ''}${c.observacao ? `<span class="onc-mini" title="${esc(c.observacao)}">${esc(c.observacao)}</span>` : ''}</td>
        <td>${esc(TIPOS[c.tipo] || c.tipo)}${c.tipo === 'forecast' ? `<span class="onc-mini">${esc(c.versao || '')}</span>` : (c.versao ? `<span class="onc-mini">${esc(c.versao)}</span>` : '')}</td>
        <td class="is-center">${esc(c.ano)}</td>
        <td class="is-center"><span class="onc-selo ${s.cls}" title="${esc(SIT_FRASE[c.situacao] || '')}">${esc(s.nome)}</span>${pode && AVANCO[c.situacao] && !c.excluido ? `<button type="button" class="btn btn-outline onc-avanca" title="${esc(AVANCO[c.situacao].frase)}" onclick="event.stopPropagation();OrionNovoCiclosApp.avancar('${id}')">${esc(AVANCO[c.situacao].botao)}</button>` : ''}</td>
        <td class="onc-duas">${this.etapaHtml(c, hoje)}</td>
        <td>${dataBr(inicioCiclo(c))} a ${dataBr(fimCiclo(c))}</td>
        <td class="is-center" title="${esc((c.departamentos || []).map((d) => this.nomeDep(d)).join(', '))}">${nDeps}</td>
        <td class="onc-duas">${dataHoraBr(c.atualizadoEm || c.criadoEm)}<span class="onc-mini" title="${esc(c.atualizadoPor || c.criadoPor || '')}">${esc(c.atualizadoPorNome || c.criadoPorNome || c.atualizadoPor || '')}</span></td>
        <td class="is-right tvig-acoes"><span onclick="event.stopPropagation()" onkeydown="event.stopPropagation()">${window.botoesAcaoHtml ? window.botoesAcaoHtml(acoes) : ''}</span></td>
      </tr>`;
    },

    setFiltro(k, v) { if (k === 'ano') this.filtroAno = v; else this.filtroTipo = v; this.render(); },

    // ---------- janela de cadastro ----------

    vazio() {
      const etapas = {};
      ETAPAS.forEach((e) => { etapas[e.chave] = { inicio: '', fim: '' }; });
      return { id: '', tipo: 'orcamento', ano: new Date().getFullYear() + 1, versao: '', nome: '', etapas, departamentos: this.depsAtivos(), situacao: 'planejado', observacao: '' };
    },

    novo() {
      if (!this.podeEditar()) return;
      this.abrirJanela({ modo: 'novo', draft: this.vazio() });
    },
    editar(id) {
      const c = this.ciclo(id);
      if (!c || !this.podeEditar()) return;
      if (somenteLeitura(c)) { this.ver(id); return; }
      this.abrirJanela({ modo: 'editar', draft: clone(c), origem: id });
    },
    ver(id) {
      const c = this.ciclo(id);
      if (c) this.abrirJanela({ modo: 'ver', draft: clone(c), origem: id });
    },
    copiar(id) {
      const c = this.ciclo(id);
      if (!c || !this.podeEditar()) return;
      const d = clone(c);
      d.id = '';
      d.versao = proximaVersao(c.versao) || '';
      d.nome = '';
      d.situacao = 'planejado';
      d.observacao = '';
      ETAPAS.forEach((e) => { const x = d.etapas && d.etapas[e.chave]; if (x) { x.inicio = somaMes(x.inicio, 1); x.fim = somaMes(x.fim, 1); } });
      ['historico', 'criadoEm', 'criadoPor', 'criadoPorNome', 'atualizadoEm', 'atualizadoPor', 'atualizadoPorNome', 'copiadoDe'].forEach((k) => delete d[k]);
      this.abrirJanela({ modo: 'copiar', draft: d, origem: id });
    },

    overlay() {
      let ov = document.getElementById('onc-overlay');
      if (!ov) {
        ov = document.createElement('div');
        ov.id = 'onc-overlay';
        ov.className = 'modal-overlay onc-overlay';
        document.body.appendChild(ov);
        document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && this.ed && !this.ed.salvando) this.fecharJanela(); });
      }
      return ov;
    },
    abrirJanela(ed) { this.ed = Object.assign({ erro: '', salvando: false, errosEtapa: {} }, ed); this.pintar(); },
    fecharJanela() {
      this.ed = null;
      const ov = document.getElementById('onc-overlay');
      if (ov) { ov.classList.remove('active'); ov.innerHTML = ''; }
    },

    pintar() {
      const ov = this.overlay();
      const ed = this.ed;
      if (!ed) return;
      let html = '';
      if (ed.modo === 'fechar') html = this.htmlFechar();
      else if (ed.modo === 'reabrir') html = this.htmlReabrir();
      else if (ed.modo === 'historico') html = this.htmlHistorico();
      else if (ed.modo === 'excluir') html = this.htmlExcluir();
      else html = this.htmlCadastro();
      ov.innerHTML = html;
      ov.classList.add('active');
      if (window.lucide) window.lucide.createIcons();
    },

    cab(titulo, extra) {
      return `<div class="modal-header"><h3>${esc(titulo)}</h3><button type="button" class="btn btn-fechar" onclick="OrionNovoCiclosApp.fecharJanela()"${this.ed && this.ed.salvando ? ' disabled' : ''}>Fechar</button></div>${extra || ''}`;
    },

    htmlCadastro() {
      const ed = this.ed, d = ed.draft;
      const ro = ed.modo === 'ver';
      const dis = ro ? ' disabled' : '';
      const tit = ed.modo === 'novo' ? 'Novo ciclo' : ed.modo === 'copiar' ? 'Novo forecast a partir de ' + rotulo(this.ciclo(ed.origem)) : ed.modo === 'editar' ? 'Editar ciclo' : rotulo(d);
      const etapas = ETAPAS.map((e) => {
        const x = (d.etapas && d.etapas[e.chave]) || {};
        const dias = x.inicio && x.fim ? diasEntre(x.inicio, x.fim) : null;
        const err = ed.errosEtapa[e.chave];
        return `<tr class="${err ? 'is-erro' : ''}"><td><b>${esc(e.nome)}</b>${err ? `<span class="onc-mini" style="color:#991b1b">${esc(err)}</span>` : ''}</td>
          <td><input type="date" value="${esc(x.inicio || '')}"${dis} onchange="OrionNovoCiclosApp.setData('${e.chave}','inicio',this.value)"></td>
          <td><input type="date" value="${esc(x.fim || '')}"${dis} onchange="OrionNovoCiclosApp.setData('${e.chave}','fim',this.value)"></td>
          <td class="is-center">${dias != null && dias > 0 ? dias + ' dia' + (dias > 1 ? 's' : '') : '–'}</td></tr>`;
      }).join('');
      const sel = new Set((d.departamentos || []).map(String));
      let dirAnt = null;
      const deps = (this.deps || []).map((x) => {
        const dir = String(x.diretoria || 'Sem diretoria');
        const cabDir = dir !== dirAnt ? `<div class="onc-dir">${esc(dir)}</div>` : '';
        dirAnt = dir;
        const inativo = x.ativo === false;
        return cabDir + `<label class="${inativo ? 'is-inativo' : ''}" title="${esc(x.nome)}${inativo ? ' (inativo)' : ''}"><input type="checkbox"${dis}${sel.has(String(x.id)) ? ' checked' : ''} onchange="OrionNovoCiclosApp.setDep('${esc(x.id)}', this.checked)"> ${esc(x.nome)}${inativo ? ' (inativo)' : ''}</label>`;
      }).join('');
      // departamentos do ciclo que não estão mais no cadastro
      const fora = [...sel].filter((id) => !(this.deps || []).some((x) => String(x.id) === id));
      const foraHtml = fora.length ? `<div class="onc-dir">Fora do cadastro</div>` + fora.map((id) => `<label><input type="checkbox"${dis} checked onchange="OrionNovoCiclosApp.setDep('${esc(id)}', this.checked)"> ${esc(this.nomeDep(id))}</label>`).join('') : '';
      const roMsg = ro && d.situacao === 'fechado' ? `<div class="onc-ro">Ciclo fechado: somente leitura.${this.podeEditar() ? ' Para alterar, use "Reabrir" (pede motivo).' : ''}</div>` : '';
      const pe = ro
        ? `<div class="onc-pe">${this.podeEditar() && d.situacao !== 'fechado' && !d.excluido ? `<button type="button" class="btn btn-primary" onclick="OrionNovoCiclosApp.editar('${esc(d.id)}')"><i data-lucide="pencil"></i> Editar</button>` : ''}</div>`
        : `<div class="onc-pe"><span class="onc-pe-msg">${esc(ed.erro || '')}</span>
            <button type="button" class="btn btn-outline" onclick="OrionNovoCiclosApp.fecharJanela()"${ed.salvando ? ' disabled' : ''}>Cancelar</button>
            <button type="button" class="btn btn-primary" onclick="OrionNovoCiclosApp.salvar()"${ed.salvando ? ' disabled' : ''}>${ed.salvando ? 'Gravando…' : (ed.modo === 'editar' ? 'Salvar alterações' : 'Criar ciclo')}</button></div>`;
      return `<div class="modal-box onc-modal" role="dialog" aria-modal="true" onclick="event.stopPropagation()">
        ${this.cab(tit)}
        <div class="onc-corpo">
          ${roMsg}
          ${ed.modo === 'copiar' ? `<div class="onc-ro">Copiado com as datas +1 mês e os mesmos departamentos. Confira a versão e as datas antes de criar.</div>` : ''}
          <div class="onc-grade">
            <label class="onc-campo">Tipo<select${dis || (ed.modo === 'copiar' ? ' disabled' : '')} onchange="OrionNovoCiclosApp.setCampo('tipo', this.value)">${Object.keys(TIPOS).map((k) => `<option value="${k}"${d.tipo === k ? ' selected' : ''}>${TIPOS[k]}</option>`).join('')}</select></label>
            <label class="onc-campo">Ano<input type="number" min="2020" max="2100" step="1" value="${esc(d.ano)}"${dis} oninput="OrionNovoCiclosApp.setCampo('ano', this.value)"></label>
            <label class="onc-campo">Versão<input type="text" maxlength="20" value="${esc(d.versao || '')}" placeholder="${d.tipo === 'forecast' ? 'ex.: 3+9' : 'opcional (ex.: V2)'}"${dis} oninput="OrionNovoCiclosApp.setCampo('versao', this.value)"><span class="onc-dica">${d.tipo === 'forecast' ? 'meses realizados + meses de forecast (somam 12)' : '&nbsp;'}</span></label>
            <label class="onc-campo">Nome (opcional)<input type="text" maxlength="60" value="${esc(d.nome || '')}" placeholder="${esc(rotulo(Object.assign({}, d, { nome: '' })))}"${dis} oninput="OrionNovoCiclosApp.setCampo('nome', this.value)"><span class="onc-dica">sem nome, aparece "${esc(rotulo(Object.assign({}, d, { nome: '' })))}"</span></label>
            <div class="onc-campo">Situação<span style="height:40px;display:flex;align-items:center"><span class="onc-selo ${(SITUACOES[d.situacao] || SITUACOES.planejado).cls}">${esc((SITUACOES[d.situacao] || SITUACOES.planejado).nome)}</span></span><span class="onc-dica">${esc(SIT_FRASE[d.situacao] || SIT_FRASE.planejado)}${ed.modo === 'ver' ? '' : '. Muda pelos botões da lista'}</span></div>
          </div>
          <div class="onc-secao">Etapas e prazos</div>
          <div class="cc-scroll onc-etapas" style="max-height:none">
            <table class="cc-table">
              <colgroup><col><col style="width:170px"><col style="width:170px"><col style="width:90px"></colgroup>
              <thead><tr><th>Etapa</th><th>Início</th><th>Fim</th><th class="is-center">Duração</th></tr></thead>
              <tbody>${etapas}</tbody>
            </table>
          </div>
          <div class="onc-secao">Departamentos que participam <span style="font-weight:400;color:#64748b">(${sel.size} de ${(this.deps || []).length})</span>
            ${ro ? '' : `<span class="onc-secao-acoes"><button type="button" class="onc-marcar" onclick="OrionNovoCiclosApp.marcarDeps(true)">Marcar todos os ativos</button><button type="button" class="onc-desmarcar" onclick="OrionNovoCiclosApp.marcarDeps(false)">Desmarcar todos</button></span>`}
          </div>
          <div class="onc-deps">${deps || '<span style="color:#64748b">Cadastro de Departamentos do Órion vazio.</span>'}${foraHtml}</div>
          <label class="onc-campo">Observação<textarea maxlength="1000"${dis} oninput="OrionNovoCiclosApp.setCampo('observacao', this.value)">${esc(d.observacao || '')}</textarea></label>
          ${ro && d.id ? `<div class="onc-mini" style="margin-top:8px;color:#64748b;font-size:0.72rem">Criado em ${dataHoraBr(d.criadoEm)} por ${esc(d.criadoPorNome || d.criadoPor || '–')}${d.atualizadoEm ? ' · última alteração em ' + dataHoraBr(d.atualizadoEm) + ' por ' + esc(d.atualizadoPorNome || d.atualizadoPor || '–') : ''}${d.copiadoDe ? ' · copiado de ' + esc(rotulo(this.ciclo(d.copiadoDe)) || d.copiadoDe) : ''}</div>` : ''}
        </div>
        ${pe}
      </div>`;
    },

    setCampo(k, v) {
      if (!this.ed || this.ed.modo === 'ver') return;
      const d = this.ed.draft;
      if (k === 'ano') d.ano = v === '' ? '' : Number(v);
      else d[k] = v;
      if (k === 'tipo') this.pintar();
    },
    setData(chave, campo, v) {
      if (!this.ed || this.ed.modo === 'ver') return;
      const d = this.ed.draft;
      d.etapas = d.etapas || {};
      d.etapas[chave] = d.etapas[chave] || { inicio: '', fim: '' };
      d.etapas[chave][campo] = v || '';
      delete this.ed.errosEtapa[chave];
      this.pintarMantendoRolagem();
    },
    setDep(id, on) {
      if (!this.ed || this.ed.modo === 'ver') return;
      const s = new Set((this.ed.draft.departamentos || []).map(String));
      if (on) s.add(String(id)); else s.delete(String(id));
      this.ed.draft.departamentos = [...s];
      this.pintarMantendoRolagem();
    },
    marcarDeps(on) {
      if (!this.ed || this.ed.modo === 'ver') return;
      this.ed.draft.departamentos = on ? this.depsAtivos() : [];
      this.pintarMantendoRolagem();
    },
    pintarMantendoRolagem() {
      const c = document.querySelector('#onc-overlay .onc-corpo');
      const top = c ? c.scrollTop : 0;
      const dc = document.querySelector('#onc-overlay .onc-deps');
      const dtop = dc ? dc.scrollTop : 0;
      this.pintar();
      const c2 = document.querySelector('#onc-overlay .onc-corpo');
      if (c2) c2.scrollTop = top;
      const d2 = document.querySelector('#onc-overlay .onc-deps');
      if (d2) d2.scrollTop = dtop;
    },

    validar(d) {
      const errosEtapa = {};
      let erro = '';
      const ano = Number(d.ano);
      if (!TIPOS[d.tipo]) erro = 'Escolha o tipo.';
      else if (!Number.isInteger(ano) || ano < 2020 || ano > 2100) erro = 'Ano inválido.';
      else if (d.tipo === 'forecast') {
        const m = /^(\d{1,2})\+(\d{1,2})$/.exec(String(d.versao || '').trim());
        if (!m || Number(m[1]) + Number(m[2]) !== 12) erro = 'Versão do forecast no formato meses realizados + meses de forecast, somando 12 (ex.: 3+9).';
      }
      ETAPAS.forEach((e) => {
        const x = (d.etapas && d.etapas[e.chave]) || {};
        if (!x.inicio || !x.fim) errosEtapa[e.chave] = 'Preencha início e fim.';
        else if (x.fim < x.inicio) errosEtapa[e.chave] = 'O fim está antes do início.';
      });
      if (!erro && Object.keys(errosEtapa).length) erro = 'Confira as datas das etapas marcadas em vermelho.';
      if (!erro && !(d.departamentos || []).length) erro = 'Marque pelo menos um departamento.';
      if (!erro) {
        const chave = (c) => c.tipo + '|' + Number(c.ano) + '|' + String(c.versao || '').trim().toLowerCase() + '|' + String(c.nome || '').trim().toLowerCase();
        const dup = this.ciclos().find((c) => c.id !== d.id && chave(c) === chave(d));
        if (dup) erro = 'Já existe o ciclo ' + rotulo(dup) + '. Mude a versão ou o nome.';
      }
      return { erro, errosEtapa };
    },

    /** Lista de mudanças campo a campo (para o histórico). */
    diferencas(antes, depois) {
      const out = [];
      const add = (campo, a, b) => { if (String(a == null ? '' : a) !== String(b == null ? '' : b)) out.push({ campo, antes: a == null || a === '' ? '–' : String(a), depois: b == null || b === '' ? '–' : String(b) }); };
      add('Tipo', TIPOS[antes.tipo], TIPOS[depois.tipo]);
      add('Ano', antes.ano, depois.ano);
      add('Versão', antes.versao, depois.versao);
      add('Nome', antes.nome, depois.nome);
      add('Situação', (SITUACOES[antes.situacao] || {}).nome, (SITUACOES[depois.situacao] || {}).nome);
      ETAPAS.forEach((e) => {
        const a = (antes.etapas || {})[e.chave] || {}, b = (depois.etapas || {})[e.chave] || {};
        add(e.nome + ' – início', dataBr(a.inicio), dataBr(b.inicio));
        add(e.nome + ' – fim', dataBr(a.fim), dataBr(b.fim));
      });
      const sa = new Set((antes.departamentos || []).map(String)), sb = new Set((depois.departamentos || []).map(String));
      const entrou = [...sb].filter((x) => !sa.has(x)), saiu = [...sa].filter((x) => !sb.has(x));
      if (entrou.length || saiu.length) {
        out.push({ campo: 'Departamentos', antes: sa.size + ' departamentos',
          depois: sb.size + ' departamentos' + (entrou.length ? ' · entrou: ' + entrou.map((x) => this.nomeDep(x)).join(', ') : '') + (saiu.length ? ' · saiu: ' + saiu.map((x) => this.nomeDep(x)).join(', ') : '') });
      }
      add('Observação', antes.observacao, depois.observacao);
      return out;
    },

    /** Grava a lista inteira (OrionStore confere a versão). mudar(lista) altera a cópia e devolve a mensagem de sucesso. */
    async gravarLista(mudar) {
      const lista = clone((this.dados && this.dados.itens) || []);
      const msg = mudar(lista);
      const versao = await window.OrionStore.gravar(CHAVE, lista, this.dados ? this.dados.versao : 0);
      this.dados = { itens: lista, versao, atualizadoEm: new Date(), atualizadoPor: quem().por };
      return msg;
    },

    async executar(fn) {
      if (!this.ed || this.ed.salvando) return;
      this.ed.salvando = true; this.ed.erro = ''; this.pintarMantendoRolagem();
      try {
        const msg = await this.gravarLista(fn);
        this.fecharJanela();
        this.aviso = msg || '';
        this.render();
      } catch (e) {
        if (this.ed) { this.ed.salvando = false; this.ed.erro = (e && e.message) || String(e); this.pintarMantendoRolagem(); }
      }
    },

    async salvar() {
      const ed = this.ed;
      if (!ed || !this.podeEditar() || ed.modo === 'ver') return;
      const d = ed.draft;
      d.versao = String(d.versao || '').trim().replace(/\s+/g, '');
      d.nome = String(d.nome || '').trim();
      d.observacao = String(d.observacao || '').trim();
      d.ano = Number(d.ano);
      const v = this.validar(d);
      ed.errosEtapa = v.errosEtapa;
      if (v.erro) { ed.erro = v.erro; this.pintarMantendoRolagem(); return; }
      const q = quem();
      const em = new Date().toISOString();
      if (ed.modo === 'editar') {
        const antes = this.ciclo(ed.origem);
        if (!antes || somenteLeitura(antes)) { ed.erro = 'O ciclo foi fechado ou excluído. Clique em Atualizar.'; this.pintarMantendoRolagem(); return; }
        const difs = this.diferencas(antes, d);
        if (!difs.length) { this.fecharJanela(); return; }
        await this.executar((lista) => {
          const i = lista.findIndex((c) => c.id === ed.origem);
          if (i < 0) throw new Error('Ciclo não encontrado. Clique em Atualizar.');
          const novo = Object.assign({}, lista[i], {
            tipo: d.tipo, ano: d.ano, versao: d.versao, nome: d.nome, etapas: clone(d.etapas), departamentos: d.departamentos.map(String),
            situacao: d.situacao, observacao: d.observacao, atualizadoEm: em, atualizadoPor: q.por, atualizadoPorNome: q.porNome
          });
          novo.historico = (lista[i].historico || []).concat(difs.map((x) => ({ em, por: q.por, porNome: q.porNome, acao: 'Editou', campo: x.campo, antes: x.antes, depois: x.depois, motivo: '' })));
          lista[i] = novo;
          return 'Ciclo ' + rotulo(novo) + ' alterado (' + difs.length + ' campo' + (difs.length > 1 ? 's' : '') + ').';
        });
        return;
      }
      // novo ou cópia
      const novo = {
        id: 'ciclo_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        tipo: d.tipo, ano: d.ano, versao: d.versao, nome: d.nome, etapas: clone(d.etapas), departamentos: d.departamentos.map(String),
        situacao: d.situacao || 'planejado', observacao: d.observacao,
        criadoEm: em, criadoPor: q.por, criadoPorNome: q.porNome
      };
      if (ed.modo === 'copiar') novo.copiadoDe = ed.origem;
      const origem = ed.modo === 'copiar' ? this.ciclo(ed.origem) : null;
      novo.historico = [{ em, por: q.por, porNome: q.porNome, acao: origem ? 'Copiou' : 'Criou', campo: '', antes: '', depois: rotulo(novo),
        motivo: origem ? 'Copiado de ' + rotulo(origem) + ' (datas +1 mês)' : '' }];
      await this.executar((lista) => { lista.push(novo); return 'Ciclo ' + rotulo(novo) + ' criado.'; });
    },

    // ---------- avançar a situação (18/12/2026, decisão do Marcelo: a situação não é escolhida no cadastro) ----------

    async avancar(id) {
      const c = this.ciclo(id), a = c && AVANCO[c.situacao];
      if (!a || !this.podeEditar() || somenteLeitura(c)) return;
      const ok = window.MlJanela ? await window.MlJanela.confirmar({ titulo: a.botao, texto: `${rotulo(c)}: ${a.frase}`, botao: a.botao })
        : window.confirm(`${rotulo(c)}: ${a.frase}`);
      if (!ok) return;
      const q = quem(), em = new Date().toISOString();
      try {
        this.aviso = await this.gravarLista((lista) => {
          const x = lista.find((y) => y.id === id);
          if (!x || x.situacao !== c.situacao || somenteLeitura(x)) throw new Error('A situação do ciclo mudou. Clique em Atualizar.');
          const antes = SITUACOES[x.situacao].nome;
          x.situacao = a.para;
          x.atualizadoEm = em; x.atualizadoPor = q.por; x.atualizadoPorNome = q.porNome;
          x.historico = (x.historico || []).concat([{ em, por: q.por, porNome: q.porNome, acao: a.botao, campo: 'Situação', antes, depois: SITUACOES[a.para].nome, motivo: '' }]);
          return `Ciclo ${rotulo(x)}: ${SITUACOES[a.para].nome}. ${a.frase}`;
        });
      } catch (e) { this.aviso = (e && e.message) || String(e); }
      this.render();
    },

    // ---------- fechar, reabrir, excluir, histórico ----------

    fechar(id) {
      const c = this.ciclo(id);
      if (!c || !this.podeEditar() || somenteLeitura(c)) return;
      this.abrirJanela({ modo: 'fechar', origem: id, draft: {} });
    },
    htmlFechar() {
      const c = this.ciclo(this.ed.origem);
      return `<div class="modal-box onc-modal is-estreita" role="dialog" aria-modal="true" onclick="event.stopPropagation()">
        ${this.cab('Fechar o ciclo')}
        <div class="onc-corpo">
          <p style="margin:4px 0 10px">Fechar <b>${esc(rotulo(c))}</b>?</p>
          <p style="margin:0 0 10px;color:#475569">O ciclo fica <b>somente leitura</b>: prazos, departamentos, situação e observação não podem mais ser alterados. Para mudar depois, um usuário com a permissão de editar ciclos precisa reabrir, informando o motivo.</p>
          <p style="margin:0;color:#475569">Situação hoje: <span class="onc-selo ${(SITUACOES[c.situacao] || SITUACOES.planejado).cls}">${esc((SITUACOES[c.situacao] || SITUACOES.planejado).nome)}</span></p>
        </div>
        <div class="onc-pe"><span class="onc-pe-msg">${esc(this.ed.erro || '')}</span>
          <button type="button" class="btn btn-outline" onclick="OrionNovoCiclosApp.fecharJanela()"${this.ed.salvando ? ' disabled' : ''}>Cancelar</button>
          <button type="button" class="btn btn-primary" onclick="OrionNovoCiclosApp.confirmarFechar()"${this.ed.salvando ? ' disabled' : ''}><i data-lucide="lock"></i> ${this.ed.salvando ? 'Gravando…' : 'Confirmar fechamento'}</button></div>
      </div>`;
    },
    async confirmarFechar() {
      const id = this.ed && this.ed.origem;
      const q = quem(), em = new Date().toISOString();
      await this.executar((lista) => {
        const c = lista.find((x) => x.id === id);
        if (!c || somenteLeitura(c)) throw new Error('O ciclo já está fechado ou foi excluído. Clique em Atualizar.');
        const antes = (SITUACOES[c.situacao] || {}).nome || c.situacao;
        c.situacaoAntesDeFechar = c.situacao;
        c.situacao = 'fechado';
        c.fechadoEm = em; c.fechadoPor = q.por; c.fechadoPorNome = q.porNome;
        c.atualizadoEm = em; c.atualizadoPor = q.por; c.atualizadoPorNome = q.porNome;
        c.historico = (c.historico || []).concat([{ em, por: q.por, porNome: q.porNome, acao: 'Fechou', campo: 'Situação', antes, depois: 'Fechado', motivo: '' }]);
        return 'Ciclo ' + rotulo(c) + ' fechado. Ele fica somente leitura até ser reaberto.';
      });
    },

    reabrir(id) {
      const c = this.ciclo(id);
      if (!c || !this.podeEditar() || c.situacao !== 'fechado' || c.excluido) return;
      this.abrirJanela({ modo: 'reabrir', origem: id, draft: { motivo: '', situacao: c.situacaoAntesDeFechar && c.situacaoAntesDeFechar !== 'fechado' ? c.situacaoAntesDeFechar : 'aberto' } });
    },
    htmlReabrir() {
      const c = this.ciclo(this.ed.origem), d = this.ed.draft;
      return `<div class="modal-box onc-modal is-estreita" role="dialog" aria-modal="true" onclick="event.stopPropagation()">
        ${this.cab('Reabrir o ciclo')}
        <div class="onc-corpo">
          <p style="margin:4px 0 12px">Reabrir <b>${esc(rotulo(c))}</b>, fechado em ${dataHoraBr(c.fechadoEm)} por ${esc(c.fechadoPorNome || c.fechadoPor || '–')}.</p>
          <label class="onc-campo" style="margin-bottom:12px">Volta para a situação<select onchange="OrionNovoCiclosApp.ed.draft.situacao=this.value">${['planejado', 'aberto', 'em_aprovacao'].map((k) => `<option value="${k}"${d.situacao === k ? ' selected' : ''}>${SITUACOES[k].nome}</option>`).join('')}</select></label>
          <label class="onc-campo">Motivo da reabertura (obrigatório)<textarea maxlength="500" placeholder="Ex.: prazo de aprovação prorrogado pela diretoria" oninput="OrionNovoCiclosApp.ed.draft.motivo=this.value">${esc(d.motivo || '')}</textarea></label>
        </div>
        <div class="onc-pe"><span class="onc-pe-msg">${esc(this.ed.erro || '')}</span>
          <button type="button" class="btn btn-outline" onclick="OrionNovoCiclosApp.fecharJanela()"${this.ed.salvando ? ' disabled' : ''}>Cancelar</button>
          <button type="button" class="btn btn-primary" onclick="OrionNovoCiclosApp.confirmarReabrir()"${this.ed.salvando ? ' disabled' : ''}><i data-lucide="lock-open"></i> ${this.ed.salvando ? 'Gravando…' : 'Reabrir'}</button></div>
      </div>`;
    },
    async confirmarReabrir() {
      const ed = this.ed;
      if (!ed) return;
      const motivo = String(ed.draft.motivo || '').trim();
      if (motivo.length < 5) { ed.erro = 'Escreva o motivo da reabertura.'; this.pintar(); return; }
      const sit = SITUACOES[ed.draft.situacao] && ed.draft.situacao !== 'fechado' ? ed.draft.situacao : 'aberto';
      const q = quem(), em = new Date().toISOString(), id = ed.origem;
      await this.executar((lista) => {
        const c = lista.find((x) => x.id === id);
        if (!c || c.situacao !== 'fechado' || c.excluido) throw new Error('O ciclo não está mais fechado. Clique em Atualizar.');
        c.situacao = sit;
        delete c.situacaoAntesDeFechar;
        c.reabertoEm = em; c.reabertoPor = q.por; c.reabertoPorNome = q.porNome;
        c.atualizadoEm = em; c.atualizadoPor = q.por; c.atualizadoPorNome = q.porNome;
        c.historico = (c.historico || []).concat([{ em, por: q.por, porNome: q.porNome, acao: 'Reabriu', campo: 'Situação', antes: 'Fechado', depois: SITUACOES[sit].nome, motivo }]);
        return 'Ciclo ' + rotulo(c) + ' reaberto (' + SITUACOES[sit].nome + ').';
      });
    },

    excluir(id) {
      const c = this.ciclo(id);
      if (!c || !ehAdmin()) return;
      this.abrirJanela({ modo: 'excluir', origem: id, draft: { motivo: '' } });
    },
    htmlExcluir() {
      const c = this.ciclo(this.ed.origem);
      return `<div class="modal-box onc-modal is-estreita" role="dialog" aria-modal="true" onclick="event.stopPropagation()">
        ${this.cab('Excluir o ciclo')}
        <div class="onc-corpo">
          <p style="margin:4px 0 10px">Excluir <b>${esc(rotulo(c))}</b>? Ele sai da lista e as outras telas deixam de ver o ciclo. Os dados ficam guardados no banco, marcados como excluídos.</p>
          <label class="onc-campo">Motivo (obrigatório)<textarea maxlength="500" placeholder="Ex.: ciclo de teste" oninput="OrionNovoCiclosApp.ed.draft.motivo=this.value">${esc(this.ed.draft.motivo || '')}</textarea></label>
        </div>
        <div class="onc-pe"><span class="onc-pe-msg">${esc(this.ed.erro || '')}</span>
          <button type="button" class="btn btn-outline" onclick="OrionNovoCiclosApp.fecharJanela()"${this.ed.salvando ? ' disabled' : ''}>Cancelar</button>
          <button type="button" class="btn btn-primary" style="background:#b91c1c;border-color:#b91c1c" onclick="OrionNovoCiclosApp.confirmarExcluir()"${this.ed.salvando ? ' disabled' : ''}><i data-lucide="trash-2"></i> ${this.ed.salvando ? 'Gravando…' : 'Excluir'}</button></div>
      </div>`;
    },
    async confirmarExcluir() {
      const ed = this.ed;
      if (!ed || !ehAdmin()) return;
      const motivo = String(ed.draft.motivo || '').trim();
      if (motivo.length < 3) { ed.erro = 'Escreva o motivo.'; this.pintar(); return; }
      const q = quem(), em = new Date().toISOString(), id = ed.origem;
      await this.executar((lista) => {
        const c = lista.find((x) => x.id === id);
        if (!c || c.excluido) throw new Error('Ciclo não encontrado. Clique em Atualizar.');
        c.excluido = true; c.excluidoEm = em; c.excluidoPor = q.por; c.excluidoPorNome = q.porNome;
        c.historico = (c.historico || []).concat([{ em, por: q.por, porNome: q.porNome, acao: 'Excluiu', campo: '', antes: (SITUACOES[c.situacao] || {}).nome || '', depois: 'Excluído', motivo }]);
        return 'Ciclo ' + rotulo(c) + ' excluído.';
      });
    },

    historico(id) {
      if (this.ciclo(id)) this.abrirJanela({ modo: 'historico', origem: id, draft: {} });
    },
    htmlHistorico() {
      const c = this.ciclo(this.ed.origem);
      const h = (c.historico || []).slice().reverse();
      const linhas = h.map((x) => `<tr><td>${dataHoraBr(x.em)}</td><td title="${esc(x.por)}">${esc(x.porNome || x.por || '–')}</td><td>${esc(x.acao)}</td><td>${esc(x.campo || '–')}</td><td>${esc(x.antes || '–')}</td><td>${esc(x.depois || '–')}</td><td>${esc(x.motivo || '–')}</td></tr>`).join('');
      return `<div class="modal-box onc-modal is-larga" role="dialog" aria-modal="true" onclick="event.stopPropagation()">
        ${this.cab('Histórico · ' + rotulo(c))}
        <div class="onc-corpo">
          <div class="cc-scroll" style="max-height:60vh">
            <table class="cc-table is-confortavel onc-hist">
              <colgroup><col style="width:130px"><col style="width:170px"><col style="width:80px"><col style="width:170px"><col><col><col></colgroup>
              <thead><tr><th>Quando</th><th>Quem</th><th>O que</th><th>Campo</th><th>Antes</th><th>Depois</th><th>Motivo</th></tr></thead>
              <tbody>${linhas || '<tr><td colspan="7" style="text-align:center;padding:30px;white-space:normal;">Nenhuma alteração registrada.</td></tr>'}</tbody>
            </table>
          </div>
        </div>
      </div>`;
    }
  };

  window.OrionNovoCiclosApp = App;
  window.OrionNovoCiclos = {
    CHAVE, ETAPAS, SITUACOES, TIPOS,
    lerCiclos, cicloVigente, etapaAtual, prazos, participa, rotulo, somenteLeitura, inicioCiclo, fimCiclo,
    podeVer: () => App.podeVer(), podeEditar: () => App.podeEditar()
  };
  document.addEventListener('tabChanged', (e) => { if (e.detail === TAB) App.abrir(); });
})();
