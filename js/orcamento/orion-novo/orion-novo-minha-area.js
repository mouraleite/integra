/* Órion › Orçamento e Forecast › Painel da área (16/12/2026, proposta de orçamento e forecast, Tela 1).
 *
 * A primeira tela da área: o que a pessoa precisa fazer, até quando, e a situação dos documentos do departamento.
 * - Departamento: só os do usuário (e-mail na lista `usuarios` do cadastro de Departamentos do Órion); administrador vê
 *   todos os ativos. Com mais de um, escolhe na lista. Um Painel da área por departamento (decisão do Marcelo).
 * - Cartões: Orçamento e Forecast (ciclo do departamento, etapa de hoje, prazo e situação dos documentos), Justificativas
 *   (do mês, gravadas pela tela Aprovar/justificativa em orion_config/orion_novo_justificativas) e Pendências.
 * - Linha do tempo do ciclo e a lista "O que falta para mim".
 * - Os números do acompanhamento não se repetem aqui: os atalhos levam ao Acompanhamento por área (que não muda nesta fase)
 *   e a Orçamentos e forecasts do Órion.
 * Não grava nada. Lê: ciclos (window.OrionNovoCiclos), departamentos (OrionStore "departamentos"),
 * os lançamentos novos (orion_novo_lancamentos; decisão do Marcelo de 16/12/2026: na fase de teste a seção nova é separada
 * dos documentos atuais do Órion) e orion_novo_justificativas.
 * Permissão: sub_orion_novo_minha_area_acessar (administrador sempre).
 */
(function () {
  'use strict';

  const TAB = 'orion-novo-minha-area';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const hojeIso = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const dataBr = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? m[3] + '/' + m[2] + '/' + m[1] : '–'; };
  const diasAte = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); if (!m) return null; const a = new Date(hojeIso() + 'T12:00:00'), b = new Date(m[1] + '-' + m[2] + '-' + m[3] + 'T12:00:00'); return Math.round((b - a) / 86400000); };
  const prazoTxt = (iso) => { const d = diasAte(iso); if (d == null) return ''; if (d < 0) return `atrasado ${-d} dia(s)`; if (d === 0) return 'vence hoje'; return `faltam ${d} dia(s)`; };
  const MES_NOME = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

  function ehAdmin() { try { return typeof window.isCrmSuperAdmin === 'function' && !!window.isCrmSuperAdmin(); } catch (e) { return false; } }
  function temPerm(k) { try { return typeof window.hasCrmPerm === 'function' && !!window.hasCrmPerm(k); } catch (e) { return false; } }
  function email() { return String((window.OrionStore && window.OrionStore.usuario && window.OrionStore.usuario()) || '').toLowerCase(); }
  /** Quem aprova: administrador ou quem tem a permissão de aprovar orçamentos do Órion (a tela Aprovar refina por departamento). */
  function podeAprovar(depId, cad) {
    if (window.OrionNovoAprovar && typeof window.OrionNovoAprovar.podeAprovar === 'function') return window.OrionNovoAprovar.podeAprovar(depId, cad);
    return ehAdmin() || temPerm('sub_orion_geral_aprovar_orcamentos_acessar');
  }

  const STATUS_COR = {
    'Rascunho': 'is-planejado', 'Reaberto': 'is-planejado', 'Em aprovação': 'is-aprovacao', 'Em Aprovação': 'is-aprovacao',
    'Solicitação Reabertura': 'is-aprovacao', 'Reabertura pedida': 'is-aprovacao', 'Fechado': 'is-aberto', 'Aprovado': 'is-aberto', 'Importado Sienge': 'is-fechado'
  };
  const STATUS_NOME = { 'Fechado': 'Aprovado' };

  const CSS = `
  .nma-cards { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
  @media (max-width: 1100px) { .nma-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .nma-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; display: flex; flex-direction: column; gap: 6px; min-height: 120px; }
  .nma-card h4 { margin: 0; font-size: 0.74rem; text-transform: uppercase; letter-spacing: .03em; color: #64748b; }
  .nma-card .nma-big { font-size: 1.15rem; font-weight: 700; color: #105436; line-height: 1.2; }
  .nma-card .nma-lin { font-size: 0.78rem; color: #334155; }
  .nma-card .nma-mini { font-size: 0.72rem; color: #64748b; }
  .nma-card .nma-atr { color: #b91c1c; font-weight: 700; }
  .nma-card a { color: #1b8253; font-weight: 600; cursor: pointer; font-size: 0.76rem; margin-top: auto; }
  .nma-bloco { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; margin-bottom: 14px; }
  .nma-bloco h3 { margin: 0 0 10px; font-size: 0.9rem; color: #105436; }
  .nma-tl { display: flex; gap: 0; align-items: flex-start; overflow-x: auto; padding-bottom: 4px; }
  .nma-et { flex: 1 1 0; min-width: 120px; text-align: center; position: relative; padding-top: 18px; }
  .nma-et::before { content: ''; position: absolute; top: 7px; left: 0; right: 0; height: 3px; background: #e2e8f0; }
  .nma-et:first-child::before { left: 50%; } .nma-et:last-child::before { right: 50%; }
  .nma-et .nma-pt { position: absolute; top: 0; left: calc(50% - 8px); width: 16px; height: 16px; border-radius: 50%; background: #fff; border: 3px solid #cbd5e1; box-sizing: border-box; }
  .nma-et.is-feita::before { background: #86efac; } .nma-et.is-feita .nma-pt { border-color: #1b8253; background: #1b8253; }
  .nma-et.is-agora .nma-pt { border-color: #d97706; background: #fde68a; }
  .nma-et .nma-nome { font-size: 0.76rem; font-weight: 700; color: #1c2e24; margin-top: 4px; }
  .nma-et.is-agora .nma-nome { color: #92400e; }
  .nma-et .nma-dt { font-size: 0.68rem; color: #64748b; }
  .nma-table col.c-tipo { width: 150px; } .nma-table col.c-prazo { width: 190px; } .nma-table col.c-acao { width: 170px; }
  .nma-table td.nma-txt { white-space: normal; line-height: 1.3; }
  .nma-table td.is-acao { overflow: visible; }
  .nma-table .btn { height: 30px; padding: 0 12px; font-size: 0.74rem; display: inline-flex; align-items: center; }
  .nma-docs { display: flex; flex-wrap: wrap; gap: 4px; }
  `;

  const App = {
    carregando: false, erro: '', dep: '', dados: null,

    root() { return document.getElementById(TAB + '-root'); },
    css() {
      if (window.OrionNovoCiclosApp && typeof window.OrionNovoCiclosApp.css === 'function') window.OrionNovoCiclosApp.css();
      if (document.getElementById('nma-css')) return;
      const st = document.createElement('style'); st.id = 'nma-css'; st.textContent = CSS; document.head.appendChild(st);
    },
    podeVer() { return ehAdmin() || temPerm('sub_orion_novo_minha_area_acessar'); },

    abrir() { this.css(); if (!this.dados && !this.carregando) this.carregar(); else this.render(); },

    async carregar() {
      this.carregando = true; this.erro = ''; this.render();
      try {
        const B = window.OrionBanco;
        if (!B || !B.db || !window.OrionStore) throw new Error('O banco do Integra ainda não carregou. Clique em Atualizar em alguns segundos.');
        if (!window.OrionNovoCiclos) throw new Error('A tela de Ciclos não carregou. Recarregue a página.');
        const lerCab = async (col) => { const out = []; const s = await B.getDocs(B.collection(B.db, col)); s.forEach((d) => out.push(Object.assign({ _id: d.id }, d.data()))); return out; };
        const [ciclos, dep, lanc, just, rec] = await Promise.all([
          window.OrionNovoCiclos.lerCiclos(),
          window.OrionStore.ler('departamentos', null),
          lerCab('orion_novo_lancamentos'),
          window.OrionStore.ler('orion_novo_justificativas', []).catch(() => ({ itens: [] })),
          window.OrionStore.ler('orion_novo_reclassificacoes', []).catch(() => ({ itens: [] }))
        ]);
        const deps = ((dep && dep.itens && dep.itens.departamentos) || []).filter((d) => d.ativo !== false && !d.residual);
        const meu = email();
        const meus = ehAdmin() ? deps : deps.filter((d) => (d.usuarios || []).map((u) => String(u).toLowerCase()).indexOf(meu) >= 0);
        meus.sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
        this.dados = { ciclos, deps, meus, cad: (dep && dep.itens) || null, lanc: lanc.filter((x) => x && !x.excluido), rec: ((rec && rec.itens) || []).filter((x) => !x.excluido), just: (just && just.itens) || [] };
        let pref = ''; try { pref = localStorage.getItem('nma-dep') || ''; } catch (e) { /* sem localStorage */ }
        if (!meus.some((d) => String(d.id) === String(this.dep))) this.dep = meus.some((d) => String(d.id) === pref) ? pref : (meus[0] ? String(meus[0].id) : '');
      } catch (e) { this.erro = e.message || String(e); }
      this.carregando = false;
      this.render();
    },

    setDep(v) { this.dep = String(v); try { localStorage.setItem('nma-dep', this.dep); } catch (e) { /* sem localStorage */ } this.render(); },

    depAtual() { return (this.dados ? this.dados.meus : []).find((d) => String(d.id) === String(this.dep)) || null; },

    /** Ciclo do tipo para o departamento: o vigente (Aberto/Em aprovação); senão o próximo planejado; senão o último fechado. */
    cicloDe(tipo, depId) {
      const C = window.OrionNovoCiclos, hoje = hojeIso();
      const lista = (this.dados.ciclos || []).filter((c) => c.tipo === tipo && C.participa(c, depId));
      const vig = lista.filter((c) => c.situacao === 'aberto' || c.situacao === 'em_aprovacao')
        .sort((a, b) => String(C.inicioCiclo(b)).localeCompare(String(C.inicioCiclo(a))));
      const dentro = vig.find((c) => C.inicioCiclo(c) <= hoje && hoje <= C.fimCiclo(c));
      if (dentro || vig[0]) return dentro || vig[0];
      const plan = lista.filter((c) => c.situacao === 'planejado').sort((a, b) => String(C.inicioCiclo(a)).localeCompare(String(C.inicioCiclo(b))));
      if (plan[0]) return plan[0];
      return lista.filter((c) => c.situacao === 'fechado').sort((a, b) => String(C.fimCiclo(b)).localeCompare(String(C.fimCiclo(a))))[0] || null;
    },

    /** Lançamentos novos do departamento no ciclo (um por tipo: despesas e receitas). */
    docsDe(ciclo, depId) {
      if (!ciclo) return [];
      return (this.dados.lanc || []).filter((c) => c.cicloId === ciclo.id && String(c.departamento ? c.departamento.id : '') === String(depId));
    },

    seloStatus(st) { return `<span class="onc-selo ${STATUS_COR[st] || 'is-planejado'}">${esc(STATUS_NOME[st] || st || '–')}</span>`; },

    /** Lista do que falta para o usuário neste departamento. */
    pendencias(dep) {
      const C = window.OrionNovoCiclos, hoje = hojeIso(), out = [];
      ['orcamento', 'forecast'].forEach((tipo) => {
        const ciclo = this.cicloDe(tipo, dep.id);
        if (!ciclo || ciclo.situacao === 'fechado') return;
        const docs = this.docsDe(ciclo, dep.id), rot = C.rotulo(ciclo);
        const pz = (C.prazos(ciclo) || []);
        const lanc = pz.find((p) => p.chave === 'lancamento') || {}, apr = pz.find((p) => p.chave === 'aprovacao') || {};
        const abriuLanc = lanc.inicio && lanc.inicio <= hoje;
        if (ciclo.situacao === 'aberto' && abriuLanc) {
          if (!docs.length) out.push({ tipo, txt: `Lançar o ${tipo === 'forecast' ? 'forecast' : 'orçamento'} de ${dep.nome} (${rot}): ainda não há documento.`, prazo: lanc.fim, acao: 'lancar' });
          docs.filter((d) => d.status === 'Rascunho' || d.status === 'Reaberto').forEach((d) => {
            const h = (d.historico || []).slice(-1)[0];
            const devolvido = h && h.para === 'Rascunho' && h.de === 'Em aprovação';
            out.push({ tipo, txt: devolvido ? `Devolvido para ajuste: ${String(d.tipo || '').toLowerCase()} de ${dep.nome} (${rot})${d.versao_nome ? ' · versão "' + d.versao_nome + '"' : ''}${h.motivo ? ' — "' + h.motivo + '"' : ''}.` : `Terminar e enviar para aprovação: ${String(d.tipo || '').toLowerCase()} de ${dep.nome} (${rot})${d.versao_nome ? ' · versão "' + d.versao_nome + '"' : ''}.`, prazo: lanc.fim, acao: 'lancar', devolvido });
          });
        }
        if (podeAprovar(dep.id, this.dados.cad)) {
          const ehMeu = (d) => !ehAdmin() && String(((d.historico || []).filter((h) => h.acao === 'enviar').pop() || {}).por || '').toLowerCase() === email();
          docs.filter((d) => (d.status === 'Em aprovação' || d.status === 'Em Aprovação') && !ehMeu(d)).forEach((d) => out.push({ tipo, txt: `Aprovar: ${String(d.tipo || '').toLowerCase()} de ${dep.nome} (${rot})${d.versao_nome ? ' · versão "' + d.versao_nome + '"' : ''}, enviado por ${d.alterado_por || '–'}.`, prazo: apr.fim, acao: 'aprovar' }));
          docs.filter((d) => d.status === 'Solicitação Reabertura' || d.status === 'Reabertura pedida').forEach((d) => out.push({ tipo, txt: `Responder o pedido de reabertura: ${String(d.tipo || '').toLowerCase()} de ${dep.nome} (${rot}).`, prazo: apr.fim, acao: 'aprovar' }));
        }
        if (ciclo.situacao === 'planejado' || (ciclo.situacao === 'aberto' && !abriuLanc)) {
          const e = C.etapaAtual(ciclo, hoje);
          const prox = e.proxima || lanc;
          if (prox && prox.inicio) out.push({ tipo, txt: `${rot}: ${prox.nome} começa em ${dataBr(prox.inicio)}.`, prazo: prox.inicio, acao: '', info: true });
        }
      });
      (this.dados.rec || []).filter((r) => String(r.departamentoId) === String(dep.id) && !r.resposta && r.situacao !== 'resolvido').forEach((r) => {
        out.push({ tipo: 'reclass', txt: `A Controladoria pergunta se está certo: ${r.de}${r.para ? ' → ' + r.para : ''} (${String(r.mes || '').split('-').reverse().join('/')}).`, prazo: '', acao: 'reclass', id: r.id });
      });
      return out.sort((a, b) => (a.info ? 1 : 0) - (b.info ? 1 : 0) || String(a.prazo || '9').localeCompare(String(b.prazo || '9')));
    },

    cardCiclo(tipo, dep) {
      const C = window.OrionNovoCiclos, hoje = hojeIso();
      const nome = tipo === 'forecast' ? 'Forecast' : 'Orçamento';
      const ciclo = this.cicloDe(tipo, dep.id);
      if (!ciclo) return `<div class="nma-card"><h4>${nome}</h4><div class="nma-big">Sem ciclo</div><div class="nma-mini">Nenhum ciclo de ${nome.toLowerCase()} com ${esc(dep.nome)} cadastrado em Calendário e ciclos.</div></div>`;
      const S = C.SITUACOES[ciclo.situacao] || {};
      const e = ciclo.situacao === 'fechado' ? null : C.etapaAtual(ciclo, hoje);
      let etapa = '';
      if (e && e.status === 'em') etapa = `<div class="nma-lin">Etapa: <b>${esc(e.etapa.nome)}</b> até ${dataBr(e.etapa.fim)} <span class="${diasAte(e.etapa.fim) < 0 ? 'nma-atr' : 'nma-mini'}">(${prazoTxt(e.etapa.fim)})</span></div>`;
      else if (e && (e.status === 'antes' || e.status === 'entre') && e.proxima) etapa = `<div class="nma-lin">Próxima: <b>${esc(e.proxima.nome)}</b> em ${dataBr(e.proxima.inicio)}</div>`;
      else if (e && e.status === 'depois') etapa = `<div class="nma-lin">Calendário encerrado</div>`;
      const todosDocs = this.docsDe(ciclo, dep.id), Lv = window.OrionNovoLancamento;
      const docs = Lv && Lv.valendo ? Lv.valendo(todosDocs) : todosDocs; // cartão: só a versão que vale de cada tipo
      const nV = todosDocs.length - docs.length;
      const dz = docs.length ? `${nV ? `<div class="nma-mini">${todosDocs.length} versões · valendo: ${esc(docs.map((d) => (Lv.nomeVersao ? Lv.nomeVersao(d) : 'Principal') + ' (' + String(d.tipo || '').toLowerCase() + ')').join(', '))}</div>` : ''}<div class="nma-docs">${docs.map((d) => `<span title="${esc(String(d.tipo || '').toLowerCase())}">${this.seloStatus(d.status)}</span>`).join('')}</div><div class="nma-mini">${docs.length} lançamento(s): ${esc([...new Set(docs.map((d) => String(d.tipo || '').toLowerCase()))].join(', '))}</div>` : `<div class="nma-mini">Nenhum lançamento de ${esc(dep.nome)} neste ciclo.</div>`;
      return `<div class="nma-card"><h4>${nome}</h4><div class="nma-big">${esc(C.rotulo(ciclo))} <span class="onc-selo ${S.cls || ''}">${esc(S.nome || '')}</span></div>${etapa}${dz}
        <a onclick="OrionNovoMinhaAreaApp.irLancamento('${tipo}')">Abrir ${nome.toLowerCase()} ›</a></div>`;
    },

    cardJust(dep) {
      const d = new Date(), mes = d.getFullYear() + '-' + pad(d.getMonth() + 1);
      const doDep = (this.dados.just || []).filter((j) => String(j.departamentoId) === String(dep.id) && !j.excluido);
      const noMes = doDep.filter((j) => String(j.mes || '').slice(0, 7) === mes);
      return `<div class="nma-card"><h4>Justificativas</h4><div class="nma-big">${noMes.length}</div>
        <div class="nma-lin">registrada(s) em ${MES_NOME[d.getMonth()]}/${d.getFullYear()}</div>
        <div class="nma-mini">A área escolhe quais desvios quer justificar. Total do departamento: ${doDep.length}.</div>
        <a onclick="OrionNovoMinhaAreaApp.irJustificativas()">Ver desvios e justificar ›</a></div>`;
    },

    timeline(dep) {
      const C = window.OrionNovoCiclos, hoje = hojeIso();
      const ciclo = ['orcamento', 'forecast'].map((t) => this.cicloDe(t, dep.id)).filter((c) => c && c.situacao !== 'fechado')
        .sort((a, b) => String(C.inicioCiclo(a)).localeCompare(String(C.inicioCiclo(b))))[0];
      if (!ciclo) return '';
      const pz = C.prazos(ciclo);
      const e = C.etapaAtual(ciclo, hoje);
      const et = pz.map((p) => {
        const feita = p.fim && p.fim < hoje, agora = e.status === 'em' && e.etapa && e.etapa.chave === p.chave;
        const quem = { abertura: 'Controladoria: abre o ciclo para as áreas', premissas: 'Controladoria e Pessoas: premissas (inadimplência, caixa, folha)', lancamento: 'Áreas: lançam e enviam para aprovação', aprovacao: 'Gerentes e diretores: aprovam ou devolvem', consolidacao: 'Controladoria: junta as áreas aprovadas e calcula receitas, impostos, repasse e distribuição (Receitas e resultado). A área não precisa fazer nada', oficial: 'Controladoria: confere as versões que valem e fecha o ciclo. A área não precisa fazer nada' }[p.chave] || '';
        return `<div class="nma-et ${feita ? 'is-feita' : ''} ${agora ? 'is-agora' : ''}" title="${esc(quem)}"><span class="nma-pt"></span><div class="nma-nome">${esc(p.nome)}</div>${['consolidacao', 'oficial'].indexOf(p.chave) >= 0 ? '<div class="nma-dt" style="font-style:italic">Controladoria</div>' : ''}<div class="nma-dt">${p.inicio ? dataBr(p.inicio) + ' a ' + dataBr(p.fim) : 'sem data'}</div></div>`;
      }).join('');
      return `<div class="nma-bloco"><h3>Ciclo ${esc(C.rotulo(ciclo))}</h3><div class="nma-tl">${et}</div></div>`;
    },

    render() {
      const root = this.root();
      if (!root) return;
      this.css();
      if (!this.podeVer()) { root.innerHTML = `<div class="onc-wrap"><div class="onc-aviso is-erro">Sem permissão para ver o Painel da área.</div></div>`; return; }
      const cab = `<div class="onc-trilha">Órion › Orçamento e Forecast</div><h2 class="onc-tit">Painel da área</h2>
        <p class="onc-sub">O que o seu departamento precisa fazer no orçamento e no forecast, até quando, e a situação dos documentos.</p>`;
      if (this.carregando && !this.dados) { root.innerHTML = `<div class="onc-wrap">${cab}<div class="onc-aviso is-info">Carregando…</div></div>`; return; }
      if (this.erro && !this.dados) { root.innerHTML = `<div class="onc-wrap">${cab}<div class="onc-aviso is-erro">${esc(this.erro)}</div><button type="button" class="btn btn-primary" onclick="OrionNovoMinhaAreaApp.carregar()">Tentar de novo</button></div>`; return; }
      const D = this.dados || { meus: [] };
      const dep = this.depAtual();
      const sel = D.meus.length > 1
        ? `<label>Departamento<select onchange="OrionNovoMinhaAreaApp.setDep(this.value)">${D.meus.map((d) => `<option value="${esc(d.id)}"${String(d.id) === String(this.dep) ? ' selected' : ''}>${esc(d.nome)}</option>`).join('')}</select></label>`
        : (dep ? `<label>Departamento<select disabled><option>${esc(dep.nome)}</option></select></label>` : '');
      const barra = `<div class="onc-barra">${sel}<span class="onc-esp"></span>
        <button type="button" class="btn btn-primary cc-atualizar" onclick="OrionNovoMinhaAreaApp.carregar()"${this.carregando ? ' disabled' : ''}><i data-lucide="refresh-cw"></i> ${this.carregando ? 'Atualizando…' : 'Atualizar'}</button></div>`;
      if (!dep) {
        root.innerHTML = `<div class="onc-wrap">${cab}${barra}<div class="onc-aviso is-erro">Seu e-mail não está em nenhum departamento ativo do cadastro de Departamentos do Órion. Peça à Controladoria para incluir.</div></div>`;
        if (window.lucide) window.lucide.createIcons();
        return;
      }
      const pend = this.pendencias(dep);
      const acoes = pend.filter((p) => !p.info);
      const atras = acoes.filter((p) => diasAte(p.prazo) != null && diasAte(p.prazo) < 0).length;
      const cardPend = `<div class="nma-card"><h4>Pendências</h4><div class="nma-big">${acoes.length}</div>
        <div class="nma-lin">${acoes.length ? 'coisa(s) para fazer' : 'Nada pendente agora.'}</div>
        ${atras ? `<div class="nma-mini nma-atr">${atras} atrasada(s)</div>` : '<div class="nma-mini">Nenhuma atrasada.</div>'}
        <a onclick="document.getElementById('nma-falta').scrollIntoView({behavior:'smooth'})">Ver a lista ›</a></div>`;
      const linhas = pend.map((p) => {
        const dd = diasAte(p.prazo);
        const btn = p.acao === 'lancar' ? `<button type="button" class="btn btn-primary" onclick="OrionNovoMinhaAreaApp.irLancamento('${p.tipo}')">Abrir</button>`
          : p.acao === 'aprovar' ? `<button type="button" class="btn btn-primary" onclick="OrionNovoMinhaAreaApp.irAprovar()">Aprovar</button>`
          : p.acao === 'reclass' ? `<button type="button" class="btn btn-primary" onclick="OrionNovoCentral.responder('${esc(p.id)}', () => OrionNovoMinhaAreaApp.carregar())">Responder</button>` : '';
        return `<tr${!p.info && dd != null && dd < 0 ? ' class="is-alerta"' : ''}><td>${p.tipo === 'reclass' ? 'Reclassificação' : p.tipo === 'forecast' ? 'Forecast' : 'Orçamento'}${p.devolvido ? ' <span class="cc-selo-alerta">DEVOLVIDO</span>' : ''}</td>
          <td class="nma-txt">${esc(p.txt)}</td><td>${p.prazo ? dataBr(p.prazo) + (p.info ? '' : ` <span class="nma-mini">· ${prazoTxt(p.prazo)}</span>`) : '–'}</td><td class="is-acao">${btn}</td></tr>`;
      }).join('');
      root.innerHTML = `<div class="onc-wrap">${cab}${barra}
        ${this.erro ? `<div class="onc-aviso is-erro">${esc(this.erro)}</div>` : ''}
        <div class="nma-cards">${this.cardCiclo('orcamento', dep)}${this.cardCiclo('forecast', dep)}${this.cardJust(dep)}${cardPend}</div>
        ${this.timeline(dep)}
        <div class="nma-bloco" id="nma-falta"><h3>O que falta para mim</h3>
          <div class="cc-scroll" style="max-height:none"><table class="cc-table is-confortavel nma-table">
            <colgroup><col class="c-tipo"><col><col class="c-prazo"><col class="c-acao"></colgroup>
            <thead><tr><th>Tipo</th><th>O que fazer</th><th>Prazo</th><th></th></tr></thead>
            <tbody>${linhas || `<tr><td colspan="4" style="text-align:center;padding:24px;white-space:normal;">Nada pendente para ${esc(dep.nome)} agora.</td></tr>`}</tbody>
          </table></div></div>
        <div class="nma-bloco"><h3>Atalhos</h3><div class="onc-barra" style="margin:0">
          <button type="button" class="btn btn-outline" onclick="OrionNovoMinhaAreaApp.irAcompanhamento()"><i data-lucide="bar-chart-3"></i> Acompanhamento por área</button>
          <button type="button" class="btn btn-outline" onclick="OrionNovoMinhaAreaApp.irLancamento('orcamento')"><i data-lucide="file-spreadsheet"></i> Elaborar orçamento e forecast</button>
          <button type="button" class="btn btn-outline" onclick="OrionNovoMinhaAreaApp.irCiclos()"><i data-lucide="calendar-range"></i> Calendário e ciclos</button>
        </div></div>
      </div>`;
      if (window.lucide) window.lucide.createIcons();
    },

    /** Lançamento: a tela nova (quando existir) ou Orçamentos e forecasts do Órion. */
    irLancamento(tipo) {
      if (window.OrionNovoLancamentoApp && typeof window.OrionNovoLancamentoApp.irDe === 'function') return window.OrionNovoLancamentoApp.irDe({ tipo, departamentoId: this.dep });
      const A = window.OrionOrcamentosApp;
      if (A && A.irModo) return A.irModo(null, tipo === 'forecast' ? 'forecasts' : 'orcamentos');
      if (typeof window.switchTab === 'function') window.switchTab('orion-orcamentos', 'Orçamentos e forecasts (Órion)');
    },
    irAprovar() { if (typeof window.switchTab === 'function') window.switchTab('orion-novo-aprovar', 'Aprovações (Orçamento e Forecast)'); },
    irJustificativas() {
      const dep = this.depAtual();
      if (window.OrionNovoJustificativas && dep) return window.OrionNovoJustificativas.abrir(dep, this.dados.cad);
      this.irAcompanhamento();
    },
    irAcompanhamento() { if (typeof window.switchTab === 'function') window.switchTab('orcamento-area', 'Acompanhamento por área'); },
    irCiclos() { if (typeof window.switchTab === 'function') window.switchTab('orion-novo-ciclos', 'Calendário e ciclos (Orçamento e Forecast)'); }
  };

  window.OrionNovoMinhaAreaApp = App;
  document.addEventListener('tabChanged', (e) => { if (e.detail === TAB) App.abrir(); });
})();
