/* Órion › Orçamento e forecast (novo) › Aprovar (16/12/2026, proposta de orçamento e forecast, Tela 3).
 *
 * Regras decididas pelo Marcelo (16/12/2026):
 * - Aprovam o diretor ou o gerente do departamento; administradores aprovam todos, inclusive o próprio envio
 *   (fica marcado no histórico: "aprovou o próprio envio"). Diretor e gerente não aprovam o que eles mesmos enviaram.
 * - No Integra, "diretor ou gerente do departamento" = quem tem a permissão sub_orion_novo_aprovar_acessar (dada só aos
 *   perfis de diretor e gerente) e está na lista de usuários do departamento no cadastro de Departamentos.
 * Fluxo (orion_novo_lancamentos): Em aprovação → Aprovado | Rascunho (devolvido, motivo obrigatório);
 *   Aprovado → Reabertura pedida (a área pede, no Lançamento, com motivo) → Rascunho (reabertura aceita) | Aprovado (recusada).
 * Ciclo Fechado: nada muda. A gravação confere a rev lida (como no Lançamento).
 * Mostra também as justificativas do departamento (só leitura) e a comparação com o ponto de partida do lançamento.
 */
(function () {
  'use strict';

  const TAB = 'orion-novo-aprovar';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const dataHoraBr = (iso) => { const d = iso ? new Date(iso) : null; return !d || isNaN(d) ? '–' : pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };

  function ehAdmin() { try { return typeof window.isCrmSuperAdmin === 'function' && !!window.isCrmSuperAdmin(); } catch (e) { return false; } }
  function temPerm(k) { try { return typeof window.hasCrmPerm === 'function' && !!window.hasCrmPerm(k); } catch (e) { return false; } }
  function email() { return String((window.OrionStore && window.OrionStore.usuario && window.OrionStore.usuario()) || '').toLowerCase(); }
  function C() { return window.OrionOrcamentoCalc; }
  function B() { return window.OrionBanco; }
  function L() { return window.OrionNovoLancamento; }
  function toast(m, t) { if (typeof window.showToast === 'function') window.showToast(m, t || 'success'); }
  async function confirmar(o) { return window.MlJanela ? window.MlJanela.confirmar(o) : window.confirm(o.texto || o.titulo); }
  async function pedirMotivo(o) { return window.MlJanela ? window.MlJanela.pedirTexto(Object.assign({ obrigatorio: true }, o)) : window.prompt(o.rotulo || 'Motivo'); }

  const ESPERA = ['Em aprovação', 'Reabertura pedida'];

  const App = {
    carregando: false, erro: '', D: null, aberto: null, filtro: 'espera', salvando: false,

    root() { return document.getElementById(TAB + '-root'); },
    css() { if (window.OrionNovoCiclosApp && window.OrionNovoCiclosApp.css) window.OrionNovoCiclosApp.css(); if (window.OrionNovoLancamentoApp && window.OrionNovoLancamentoApp.css) window.OrionNovoLancamentoApp.css(); },
    podeVer() { return ehAdmin() || temPerm('sub_orion_novo_aprovar_acessar'); },

    /** Aprova o departamento? (usado também pela Minha área) */
    podeAprovar(depId, cad) {
      if (ehAdmin()) return true;
      if (!temPerm('sub_orion_novo_aprovar_acessar')) return false;
      const c = cad || (this.D && this.D.cad);
      const d = c ? (c.departamentos || []).find((x) => String(x.id) === String(depId)) : null;
      return !!d && (d.usuarios || []).map((u) => String(u).toLowerCase()).indexOf(email()) >= 0;
    },
    /** Quem enviou por último (histórico "enviar"). */
    enviadoPor(doc) { const h = (doc.historico || []).filter((x) => x.acao === 'enviar').pop(); return h ? String(h.por || '').toLowerCase() : ''; },
    /** "" quando pode agir; senão o motivo. */
    motivoSemAcao(doc) {
      if (!this.podeAprovar(doc.departamento.id)) return 'Você não aprova este departamento.';
      const c = (this.D.ciclos || []).find((x) => x.id === doc.cicloId);
      if (!c || window.OrionNovoCiclos.somenteLeitura(c)) return 'O ciclo está fechado: só leitura.';
      if (doc.status === 'Em aprovação' && !ehAdmin() && this.enviadoPor(doc) === email()) return 'Você mesmo enviou este lançamento: outro diretor ou gerente do departamento (ou um administrador) aprova.';
      return '';
    },

    abrir() { this.css(); if (!this.D && !this.carregando) this.carregar(); else this.render(); },

    async carregar() {
      this.carregando = true; this.erro = ''; this.render();
      try {
        if (!B() || !B().db || !window.OrionStore || !L()) throw new Error('A seção ainda não carregou. Clique em Atualizar em alguns segundos.');
        const [ciclos, dep, docs] = await Promise.all([window.OrionNovoCiclos.lerCiclos(), window.OrionStore.ler('departamentos', null), L().listar()]);
        const cad = dep && dep.itens && (dep.itens.departamentos || []).length ? dep.itens : null;
        this.D = { ciclos, cad, docs };
        if (this.aberto) this.aberto = docs.find((x) => x._id === this.aberto._id) || null;
      } catch (e) { this.erro = e.message || String(e); }
      this.carregando = false;
      this.render();
    },

    render() {
      const root = this.root();
      if (!root) return;
      this.css();
      if (!this.podeVer()) { root.innerHTML = `<div class="onc-wrap"><div class="onc-aviso is-erro">Sem permissão para aprovar.</div></div>`; return; }
      const cab = `<div class="onc-trilha">Órion › Orçamento e forecast (novo)</div><h2 class="onc-tit">Aprovar</h2>
        <p class="onc-sub">Aprovam o diretor ou o gerente do departamento (não o próprio envio); administradores aprovam todos. Fase de teste: os lançamentos ficam separados dos documentos atuais do Órion.</p>`;
      if (this.carregando && !this.D) { root.innerHTML = `<div class="onc-wrap">${cab}<div class="onc-aviso is-info">Carregando…</div></div>`; return; }
      if (this.erro && !this.D) { root.innerHTML = `<div class="onc-wrap">${cab}<div class="onc-aviso is-erro">${esc(this.erro)}</div><button type="button" class="btn btn-primary" onclick="OrionNovoAprovarApp.carregar()">Tentar de novo</button></div>`; return; }
      root.innerHTML = `<div class="onc-wrap">${cab}${this.erro ? `<div class="onc-aviso is-erro">${esc(this.erro)}</div>` : ''}${this.aberto ? this.htmlDoc() : this.htmlFila()}</div>`;
      if (window.lucide) window.lucide.createIcons();
    },

    seloStatus(st) { return window.OrionNovoLancamentoApp ? window.OrionNovoLancamentoApp.seloStatus(st) : esc(st); },

    htmlFila() {
      const meus = this.D.docs.filter((x) => this.podeAprovar(x.departamento.id));
      const vis = meus.filter((x) => this.filtro === 'todos' || ESPERA.indexOf(x.status) >= 0)
        .sort((a, b) => (ESPERA.indexOf(a.status) < 0) - (ESPERA.indexOf(b.status) < 0) || String(a.alterado_em).localeCompare(String(b.alterado_em)));
      const espera = meus.filter((x) => ESPERA.indexOf(x.status) >= 0).length;
      const linhas = vis.map((x) => {
        const mot = ESPERA.indexOf(x.status) >= 0 ? this.motivoSemAcao(x) : '';
        return `<tr class="is-clicavel" tabindex="0" role="button" onclick="OrionNovoAprovarApp.abrirDoc('${esc(x._id)}')" onkeydown="if(event.key==='Enter')OrionNovoAprovarApp.abrirDoc('${esc(x._id)}')">
          <td title="${esc(x.ciclo)}">${esc(x.ciclo)}</td><td>${esc(x.departamento.nome)}</td><td>${esc(L().TIPOS_DOC[x.tipo] || x.tipo)}</td>
          <td class="is-center">${this.seloStatus(x.status)}</td><td class="is-right">${C().fmtReais(L().total(x.linhas))}</td>
          <td>${esc(this.enviadoPor(x) || x.alterado_por || '–')}<span class="onc-mini">${esc(dataHoraBr(x.alterado_em))}</span></td>
          <td style="white-space:normal">${mot ? `<span class="onc-mini" style="white-space:normal">${esc(mot)}</span>` : ''}</td></tr>`;
      }).join('');
      return `<div class="onc-barra">
          <label>Mostrar<select onchange="OrionNovoAprovarApp.filtro=this.value;OrionNovoAprovarApp.render()"><option value="espera"${this.filtro === 'espera' ? ' selected' : ''}>Esperando aprovação (${espera})</option><option value="todos"${this.filtro === 'todos' ? ' selected' : ''}>Todos os que eu aprovo</option></select></label>
          <span class="onc-esp"></span><button type="button" class="btn btn-primary cc-atualizar" onclick="OrionNovoAprovarApp.carregar()"><i data-lucide="refresh-cw"></i> Atualizar</button></div>
        <div class="cc-scroll"><table class="cc-table is-confortavel">
          <colgroup><col style="width:20%"><col style="width:16%"><col style="width:90px"><col style="width:140px"><col style="width:140px"><col style="width:190px"><col></colgroup>
          <thead><tr><th>Ciclo</th><th>Departamento</th><th>Tipo</th><th class="is-center">Situação</th><th class="is-right">Total do ano</th><th>Enviado por</th><th>Observação</th></tr></thead>
          <tbody>${linhas || `<tr><td colspan="7" style="text-align:center;padding:30px;white-space:normal;">${this.filtro === 'espera' ? 'Nada esperando a sua aprovação.' : 'Nenhum lançamento dos departamentos que você aprova.'}</td></tr>`}</tbody>
        </table></div>`;
    },

    abrirDoc(id) { this.aberto = this.D.docs.find((x) => x._id === id) || null; this.erro = ''; this._origem = null; this.render(); this.carregarOrigem(); },
    voltar() { this.aberto = null; this.render(); },

    /** Totais por linha do ponto de partida (documento do Órion atual ou outro lançamento), para comparar. */
    async carregarOrigem() {
      const a = this.aberto, o = a && a.origem;
      if (!o || o.tipo === 'branco' || !o.comValores) return;
      try {
        let linhas = [];
        if (o.tipo === 'novo') { const d = this.D.docs.find((x) => 'novo|' + x._id === o.id); linhas = (d && d.linhas) || []; }
        else {
          const [, col, docId] = String(o.id).split('|');
          const cab = await B().getDoc(B().doc(B().db, col, docId));
          const n = cab.exists() ? (cab.data().blocos || 1) : 0, colI = col === 'orion_forecasts' ? 'orion_forecast_itens' : 'orion_orcamento_itens', bl = [];
          for (let b = 0; b < n; b++) { const s = await B().getDoc(B().doc(B().db, colI, `${docId}_${b}`)); if (s.exists()) bl.push(s.data()); }
          linhas = C().juntarBlocos(bl).itens;
        }
        const m = {}; linhas.forEach((l) => { m[l.cc + '|' + l.plano] = (m[l.cc + '|' + l.plano] || 0) + C().somaMeses(l.m || []); });
        if (this.aberto === a) { this._origem = m; this.render(); }
      } catch (e) { /* comparação é extra: sem ela a tela segue */ }
    },

    htmlDoc() {
      const a = this.aberto, cad = this.D.cad || {};
      const nc = (c) => (cad.nomesCc && cad.nomesCc[c]) || '', np = (p) => (cad.nomesPlano && cad.nomesPlano[p]) || '';
      const mot = this.motivoSemAcao(a), pode = !mot;
      const orig = this._origem;
      const linhas = (a.linhas || []).slice().sort((x, y) => String(x.cc).localeCompare(String(y.cc), 'pt-BR', { numeric: true }) || String(x.plano).localeCompare(String(y.plano), 'pt-BR', { numeric: true }));
      const tot = new Array(12).fill(0); linhas.forEach((l) => l.m.forEach((v, i) => { tot[i] += v; }));
      const totT = tot.reduce((s, v) => s + v, 0);
      const totO = orig ? Object.values(orig).reduce((s, v) => s + v, 0) : 0;
      const corpo = linhas.map((l) => {
        const t = C().somaMeses(l.m), o = orig ? orig[l.cc + '|' + l.plano] || 0 : null;
        return `<tr><td title="${esc(l.cc + ' ' + nc(l.cc))}"><b>${esc(l.cc)}</b> ${esc(nc(l.cc))}</td><td title="${esc(l.plano + ' ' + np(l.plano))}"><b>${esc(l.plano)}</b> ${esc(np(l.plano))}</td>
          ${l.m.map((v) => `<td class="is-right">${v ? C().fmtReais(v, true) : '–'}</td>`).join('')}<td class="is-right"><b>${C().fmtReais(t, true)}</b></td>
          ${orig ? `<td class="is-right">${C().fmtReais(o, true)}</td><td class="is-right" style="color:${t - o > 0 ? '#b91c1c' : t - o < 0 ? '#166534' : 'inherit'}">${t - o ? C().fmtReais(t - o, true) : '–'}</td>` : ''}
          <td title="${esc(l.obs || '')}">${esc(l.obs || '')}</td></tr>`;
      }).join('');
      const hist = (a.historico || []).slice().reverse().map((h) => `<tr><td>${esc(dataHoraBr(h.em))}</td><td>${esc(h.por)}</td><td>${esc(h.acao)}${h.proprio ? ' <span class="cc-selo-alerta">PRÓPRIO ENVIO</span>' : ''}</td><td>${esc(h.de || '–')} → ${esc(h.para || '–')}</td><td style="white-space:normal">${esc(h.motivo || '')}</td></tr>`).join('');
      const acoes = !pode ? '' : a.status === 'Em aprovação'
        ? `<button type="button" class="btn btn-outline" onclick="OrionNovoAprovarApp.devolver()"${this.salvando ? ' disabled' : ''}>Devolver para ajuste</button><button type="button" class="btn btn-primary" onclick="OrionNovoAprovarApp.aprovar()"${this.salvando ? ' disabled' : ''}>Aprovar</button>`
        : a.status === 'Reabertura pedida'
          ? `<button type="button" class="btn btn-outline" onclick="OrionNovoAprovarApp.reabertura(false)"${this.salvando ? ' disabled' : ''}>Recusar reabertura</button><button type="button" class="btn btn-primary" onclick="OrionNovoAprovarApp.reabertura(true)"${this.salvando ? ' disabled' : ''}>Aceitar reabertura</button>` : '';
      const ultPedido = a.status === 'Reabertura pedida' ? (a.historico || []).filter((h) => h.acao === 'pedir_reabertura').pop() : null;
      return `<div class="nlc-cab"><button type="button" class="btn btn-outline" style="height:36px" onclick="OrionNovoAprovarApp.voltar()">‹ Voltar</button>
          <span class="nlc-tit">${esc(a.departamento.nome)} · ${esc(L().TIPOS_DOC[a.tipo])}</span><span>${esc(a.ciclo)}</span>${this.seloStatus(a.status)}
          <span class="onc-mini" style="font-size:0.74rem">Enviado por ${esc(this.enviadoPor(a) || '–')}</span><span class="onc-esp" style="flex:1"></span>
          <button type="button" class="btn btn-outline" style="height:36px" onclick="OrionNovoAprovarApp.verJustificativas()">Justificativas do departamento</button>
          <span style="display:flex;gap:8px">${acoes}</span></div>
        ${ultPedido ? `<div class="onc-aviso is-info">Pedido de reabertura de ${esc(ultPedido.por)} em ${esc(dataHoraBr(ultPedido.em))}: "${esc(ultPedido.motivo)}"</div>` : ''}
        ${mot && ESPERA.indexOf(a.status) >= 0 ? `<div class="onc-aviso is-info">${esc(mot)}</div>` : ''}
        ${ehAdmin() && a.status === 'Em aprovação' && this.enviadoPor(a) === email() ? `<div class="onc-aviso is-info">Você mesmo enviou este lançamento. Como administrador, pode aprovar: fica marcado no histórico.</div>` : ''}
        ${orig ? `<div class="onc-mini" style="font-size:0.76rem;margin-bottom:6px">Comparação com o ponto de partida (${esc(a.origem.rotulo || '')}): ${C().fmtReais(totO, true)} → ${C().fmtReais(totT, true)} (${totT - totO >= 0 ? '+' : ''}${C().fmtReais(totT - totO, true)}).</div>` : ''}
        <div class="cc-scroll nlc-grade"><table class="cc-table">
          <colgroup><col class="c-cc"><col class="c-pl">${L().MESES.map(() => '<col class="c-m">').join('')}<col class="c-t">${orig ? '<col class="c-t"><col class="c-t">' : ''}<col class="c-obs"></colgroup>
          <thead><tr><th>Centro de custo</th><th>Plano financeiro</th>${L().MESES.map((m) => `<th class="is-right">${m}</th>`).join('')}<th class="is-right">Total</th>${orig ? '<th class="is-right">Partida</th><th class="is-right">Dif.</th>' : ''}<th>Observação</th></tr></thead>
          <tbody>${corpo || '<tr><td colspan="16" style="text-align:center;padding:24px">Sem linhas.</td></tr>'}</tbody>
          <tfoot><tr><td colspan="2">Total</td>${tot.map((v) => `<td class="is-right">${C().fmtReais(v, true)}</td>`).join('')}<td class="is-right">${C().fmtReais(totT, true)}</td>${orig ? `<td class="is-right">${C().fmtReais(totO, true)}</td><td class="is-right">${C().fmtReais(totT - totO, true)}</td>` : ''}<td></td></tr></tfoot>
        </table></div>
        <h3 style="font-size:0.9rem;color:#105436;margin:16px 0 8px">Histórico</h3>
        <div class="cc-scroll" style="max-height:240px"><table class="cc-table is-confortavel"><colgroup><col style="width:130px"><col style="width:200px"><col style="width:200px"><col style="width:220px"><col></colgroup>
          <thead><tr><th>Quando</th><th>Quem</th><th>O quê</th><th>Situação</th><th>Motivo</th></tr></thead><tbody>${hist}</tbody></table></div>`;
    },

    verJustificativas() {
      const a = this.aberto, cad = this.D.cad;
      const dep = cad && (cad.departamentos || []).find((d) => String(d.id) === String(a.departamento.id));
      if (window.OrionNovoJustificativas && dep) window.OrionNovoJustificativas.abrir(dep, cad, { somenteLeitura: true });
    },

    /** Muda a situação conferindo a rev lida. */
    async mudar(para, acao, motivo, extra) {
      const a = this.aberto;
      this.salvando = true; this.render();
      try {
        const s = await B().getDoc(B().doc(B().db, L().COL, a._id));
        const atual = s.exists() ? s.data() : null;
        if (!atual) throw new Error('O lançamento não existe mais. Clique em Atualizar.');
        if (Number(atual.rev) !== Number(a.rev) || atual.status !== a.status) throw new Error(`${atual.alterado_por || 'Outra pessoa'} mudou este lançamento em ${dataHoraBr(atual.alterado_em)}. Clique em Atualizar.`);
        const agora = new Date().toISOString(), quem = email();
        const novo = Object.assign({}, atual, { status: para, rev: Number(atual.rev || 0) + 1, alterado_em: agora, alterado_por: quem,
          historico: (atual.historico || []).concat([Object.assign({ em: agora, por: quem, acao, de: atual.status, para, motivo: motivo || '' }, extra || {})]) });
        if (para === 'Aprovado' && acao === 'aprovar') { novo.aprovado_em = agora; novo.aprovado_por = quem; }
        delete novo._id;
        await B().setDoc(B().doc(B().db, L().COL, a._id), novo);
        const salvo = Object.assign({ _id: a._id }, novo), i = this.D.docs.findIndex((x) => x._id === a._id);
        if (i >= 0) this.D.docs[i] = salvo;
        this.aberto = salvo; this.erro = '';
        if (window.OrionNovoLancamentoApp && window.OrionNovoLancamentoApp.D) window.OrionNovoLancamentoApp.D.docs = this.D.docs.slice();
        this.salvando = false; this.render();
        return true;
      } catch (e) { this.erro = e.message || String(e); this.salvando = false; this.render(); return false; }
    },

    async aprovar() {
      const a = this.aberto;
      if (this.motivoSemAcao(a)) return;
      const proprio = this.enviadoPor(a) === email();
      if (!(await confirmar({ titulo: 'Aprovar', texto: `Aprovar ${L().TIPOS_DOC[a.tipo].toLowerCase()} de ${a.departamento.nome} (${a.ciclo}), ${C().fmtReais(L().total(a.linhas))} no ano?${proprio ? '\n\nVocê mesmo enviou: fica marcado no histórico.' : ''}`, botao: 'Aprovar' }))) return;
      if (await this.mudar('Aprovado', 'aprovar', '', proprio ? { proprio: true } : null)) toast('Aprovado.');
    },
    async devolver() {
      const a = this.aberto;
      if (this.motivoSemAcao(a)) return;
      const m = await pedirMotivo({ titulo: 'Devolver para ajuste', texto: `${a.departamento.nome} vê o motivo na Minha área e no Lançamento.`, rotulo: 'O que precisa ajustar', botao: 'Devolver' });
      if (m == null) return;
      if (await this.mudar('Rascunho', 'devolver', m)) toast('Devolvido para ajuste.');
    },
    async reabertura(aceitar) {
      const a = this.aberto;
      if (this.motivoSemAcao(a)) return;
      if (aceitar) {
        if (!(await confirmar({ titulo: 'Aceitar reabertura', texto: `O lançamento volta a Rascunho e ${a.departamento.nome} pode editar e enviar de novo.`, botao: 'Aceitar' }))) return;
        if (await this.mudar('Rascunho', 'aceitar_reabertura', '')) toast('Reabertura aceita.');
      } else {
        const m = await pedirMotivo({ titulo: 'Recusar reabertura', texto: 'O lançamento continua Aprovado.', rotulo: 'Motivo', botao: 'Recusar', perigo: true });
        if (m == null) return;
        if (await this.mudar('Aprovado', 'recusar_reabertura', m)) toast('Reabertura recusada.');
      }
    }
  };

  window.OrionNovoAprovarApp = App;
  window.OrionNovoAprovar = { podeAprovar: (depId, cad) => App.podeAprovar(depId, cad) };
  document.addEventListener('tabChanged', (e) => { if (e.detail === TAB) App.abrir(); });
})();
