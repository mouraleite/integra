/* Órion › Orçamento e Forecast › Painel da Controladoria (16/12/2026, proposta de orçamento e forecast, Tela 4).
 *
 * Abas:
 *  - Painel do ciclo: cada departamento do ciclo com a situação de despesas e receitas, totais, envio, aprovação e atraso.
 *  - Conferências: alertas calculados sobre os lançamentos novos (sem lançamento com prazo vencido, aprovação atrasada,
 *    forecast igual à versão anterior, cópia sem mudança, despesa negativa, linha fora do cadastro do departamento,
 *    administrador que aprovou o próprio envio).
 *  - Justificativas: as de todas as áreas (OrionNovoJustificativas.lista).
 *  - Relatórios guardados: o PDF do Relatório para a diretoria (gerado na aba do Acompanhamento por área, que não muda nesta
 *    fase) é guardado aqui por área e mês, com versão, quem guardou e quando. Arquivo em
 *    orion_novo_relatorios/<dep>/<AAAA-MM>/<hora>.pdf (ArquivosIntegra); índice em orion_config/orion_novo_relatorios.
 *  - Divisão 2026 e 2027 (16/12/2026): foto aprovada da divisão do orçado por área (orion-novo-divisao.js).
 *  - Reclassificações: a Controladoria registra o que parece classificado em outro lugar (orçado num centro/plano e realizado
 *    noutro, como a Possível classificação da tela por área) e a área responde "Está certo" ou "Reclassificar" com
 *    comentário (pelo Painel da área ou aqui). orion_config/orion_novo_reclassificacoes.
 * Tudo da fase de teste: lê só os lançamentos novos (orion_novo_lancamentos), separados dos documentos atuais do Órion.
 * Permissão: ver e registrar = sub_orion_novo_central_acessar (administrador sempre); responder reclassificação = quem está
 * no departamento. Excluir só marca excluido.
 */
(function () {
  'use strict';

  const TAB = 'orion-novo-central';
  const CH_REL = 'orion_novo_relatorios';
  const CH_REC = 'orion_novo_reclassificacoes';
  const ABAS = [['painel', 'Painel do ciclo'], ['conf', 'Conferências'], ['just', 'Justificativas'], ['rel', 'Relatórios guardados'], ['rec', 'Reclassificações']];
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const hojeIso = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const dataBr = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? m[3] + '/' + m[2] + '/' + m[1] : '–'; };
  const dataHoraBr = (iso) => { const d = iso ? new Date(iso) : null; return !d || isNaN(d) ? '–' : pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const mesTxt = (m) => { const x = /^(\d{4})-(\d{2})/.exec(String(m || '')); return x ? MESES[Number(x[2]) - 1] + '/' + x[1] : '–'; };

  function ehAdmin() { try { return typeof window.isCrmSuperAdmin === 'function' && !!window.isCrmSuperAdmin(); } catch (e) { return false; } }
  function temPerm(k) { try { return typeof window.hasCrmPerm === 'function' && !!window.hasCrmPerm(k); } catch (e) { return false; } }
  function email() { return String((window.OrionStore && window.OrionStore.usuario && window.OrionStore.usuario()) || '').toLowerCase(); }
  function C() { return window.OrionOrcamentoCalc; }
  function L() { return window.OrionNovoLancamento; }
  function toast(m, t) { if (typeof window.showToast === 'function') window.showToast(m, t || 'success'); }
  async function pedirMotivo(o) { return window.MlJanela ? window.MlJanela.pedirTexto(Object.assign({ obrigatorio: true }, o)) : window.prompt(o.rotulo || 'Motivo'); }
  const novoId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  async function lerLista(chave) { const r = await window.OrionStore.ler(chave, []); return { itens: Array.isArray(r.itens) ? r.itens : [], versao: r.versao }; }
  /** Lê, aplica fn(itens) e grava conferindo a versão. */
  async function alterar(chave, fn) { const r = await lerLista(chave); const itens = r.itens.slice(); fn(itens); await window.OrionStore.gravar(chave, itens, r.versao); return itens; }

  const CSS = `
  .nct-abas { display: flex; gap: 4px; border-bottom: 2px solid #e2e8f0; margin-bottom: 12px; flex-wrap: wrap; }
  .nct-aba { padding: 8px 14px; border: 0; background: none; cursor: pointer; font-weight: 700; font-size: 0.8rem; color: #64748b; border-bottom: 3px solid transparent; margin-bottom: -2px; }
  .nct-aba.is-on { color: #105436; border-bottom-color: #1b8253; }
  .nct-aba .nct-n { display: inline-block; min-width: 18px; padding: 0 5px; margin-left: 4px; border-radius: 9px; background: #fee2e2; color: #991b1b; font-size: 0.68rem; }
  .nct-kpis { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; margin-bottom: 12px; }
  .nct-kpi { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 12px; }
  .nct-kpi b { display: block; font-size: 1.2rem; color: #105436; } .nct-kpi span { font-size: 0.72rem; color: #64748b; }
  .nct-kpi.is-alerta b { color: #b91c1c; }
  .nct-form { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px; margin-bottom: 12px; }
  .nct-form label { display: flex; flex-direction: column; gap: 4px; font-size: 0.72rem; font-weight: 700; color: #475569; }
  .nct-form input, .nct-form select { height: 40px; box-sizing: border-box; padding: 0 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; font: inherit; font-weight: 400; }
  .nct-form input[type=file] { padding: 8px; }
  .nct-form .nct-larga { grid-column: 1 / -1; }
  .nct-form .nct-pe { grid-column: 1 / -1; display: flex; gap: 8px; justify-content: flex-end; } .nct-form .btn { height: 40px; padding: 0 16px; }
  .nct-tab td.nct-txt { white-space: normal; line-height: 1.3; } .nct-tab td.is-ac { overflow: visible; }
  .nct-tab td.is-ac button { border: 0; background: none; color: #1b8253; cursor: pointer; font-weight: 600; font-size: 0.74rem; padding: 0 4px; }
  .nct-sev { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 0.66rem; font-weight: 700; }
  .nct-sev.is-alta { background: #fee2e2; color: #991b1b; } .nct-sev.is-media { background: #fef3c7; color: #92400e; } .nct-sev.is-info { background: #e0f2fe; color: #075985; } .nct-sev.is-ok { background: #dcfce7; color: #166534; }
  `;

  const App = {
    carregando: false, erro: '', D: null, aba: 'painel', cicloId: '', form: null, filtroDep: '', filtroMes: '', enviando: false,

    root() { return document.getElementById(TAB + '-root'); },
    css() {
      if (window.OrionNovoCiclosApp && window.OrionNovoCiclosApp.css) window.OrionNovoCiclosApp.css();
      if (document.getElementById('nct-css')) return;
      const st = document.createElement('style'); st.id = 'nct-css'; st.textContent = CSS; document.head.appendChild(st);
    },
    podeVer() { return ehAdmin() || temPerm('sub_orion_novo_central_acessar'); },
    abrir() { this.css(); if (!this.D && !this.carregando) this.carregar(); else this.render(); },

    async carregar() {
      this.carregando = true; this.erro = ''; this.render();
      try {
        if (!window.OrionStore || !window.OrionNovoCiclos || !L()) throw new Error('A seção ainda não carregou. Clique em Atualizar em alguns segundos.');
        const [ciclos, dep, docs, just, rel, rec] = await Promise.all([
          window.OrionNovoCiclos.lerCiclos(), window.OrionStore.ler('departamentos', null), L().listar(),
          window.OrionNovoJustificativas ? window.OrionNovoJustificativas.lista() : Promise.resolve([]),
          lerLista(CH_REL), lerLista(CH_REC)
        ]);
        const cad = dep && dep.itens && (dep.itens.departamentos || []).length ? dep.itens : null;
        this.D = { ciclos, cad, docs, just, rel: rel.itens.filter((x) => !x.excluido), rec: rec.itens.filter((x) => !x.excluido) };
        // Quadro de pessoas (18/12/2026): centros do quadro sem departamento no cadastro ficam fora do lançamento nas áreas.
        this.D.quadroSemDep = {};
        for (const c of ciclos) { try { const q = await window.OrionStore.ler('orion_novo_quadro_pessoas_' + c.id, null); if (!q.versao) continue; const deps = (cad && cad.departamentos) || []; const at = deps.filter((d) => d.ativo !== false && !d.residual); const temDep = (p) => (p.dep != null && String(p.dep) !== '' ? at.some((d) => String(d.id) === String(p.dep)) : at.filter((d) => (d.ccs || []).map(String).indexOf(String(p.cc)) >= 0).length === 1); const sem = [...new Set(((q.itens && q.itens.pessoas) || []).filter((p) => !(p.vaga && p.situacaoVaga === 'estudo') && !temDep(p)).map((p) => String(p.cc || '')))]; if (sem.length) this.D.quadroSemDep[c.id] = sem; } catch (e) { /* sem o quadro, sem o alerta */ } }
        if (!ciclos.some((c) => c.id === this.cicloId)) {
          const vig = ciclos.find((c) => c.situacao === 'aberto' || c.situacao === 'em_aprovacao');
          this.cicloId = vig ? vig.id : (ciclos[0] ? ciclos[0].id : '');
        }
      } catch (e) { this.erro = e.message || String(e); }
      this.carregando = false;
      this.render();
    },

    ciclo() { return (this.D.ciclos || []).find((c) => c.id === this.cicloId) || null; },
    deps() { return ((this.D.cad && this.D.cad.departamentos) || []).filter((d) => d.ativo !== false && !d.residual).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')); },
    depNome(id) { const d = ((this.D.cad && this.D.cad.departamentos) || []).find((x) => String(x.id) === String(id)); return d ? d.nome : String(id); },
    prazo(c, chave) { return ((window.OrionNovoCiclos.prazos(c) || []).find((p) => p.chave === chave) || {}).fim || ''; },
    nomeCc(c) { return (this.D.cad && this.D.cad.nomesCc && this.D.cad.nomesCc[c]) || ''; },
    nomePl(p) { return (this.D.cad && this.D.cad.nomesPlano && this.D.cad.nomesPlano[p]) || ''; },

    /** Conferências sobre os lançamentos do ciclo escolhido (e o ciclo anterior do mesmo tipo, para o forecast). */
    conferencias() {
      const c = this.ciclo(); if (!c) return [];
      const Ci = window.OrionNovoCiclos, hoje = hojeIso(), out = [];
      const docs = this.D.docs.filter((x) => x.cicloId === c.id);
      const fimL = this.prazo(c, 'lancamento'), fimA = this.prazo(c, 'aprovacao');
      this.deps().filter((d) => Ci.participa(c, d.id)).forEach((d) => {
        const desp = docs.find((x) => String(x.departamento.id) === String(d.id) && x.tipo === 'DESPESAS');
        if (fimL && hoje > fimL && (!desp || desp.status === 'Rascunho')) out.push({ sev: 'alta', dep: d.nome, txt: desp ? `Despesas ainda em Rascunho; o lançamento terminou em ${dataBr(fimL)}.` : `Sem lançamento de despesas; o lançamento terminou em ${dataBr(fimL)}.` });
      });
      docs.forEach((x) => {
        const nome = `${x.departamento.nome} · ${L().TIPOS_DOC[x.tipo]}`;
        if (x.status === 'Em aprovação' && fimA && hoje > fimA) out.push({ sev: 'alta', dep: nome, txt: `Esperando aprovação depois do prazo (${dataBr(fimA)}).` });
        if (x.status === 'Reabertura pedida') out.push({ sev: 'media', dep: nome, txt: 'Pedido de reabertura sem resposta.' });
        if (x.tipo === 'DESPESAS') { const n = (x.linhas || []).reduce((s, l) => s + l.m.filter((v) => v < 0).length, 0); if (n) out.push({ sev: 'media', dep: nome, txt: `${n} valor(es) negativo(s) em despesa.` }); }
        const fora = (x.linhas || []).filter((l) => this.D.cad && !C().lancamentoPermitido(this.D.cad, x.departamento.id, l.cc, l.plano));
        if (fora.length) out.push({ sev: 'media', dep: nome, txt: `${fora.length} linha(s) que o cadastro do departamento não permite mais (ex.: ${fora[0].cc} + ${fora[0].plano}).` });
        const prop = (x.historico || []).filter((h) => h.proprio).pop();
        if (prop) out.push({ sev: 'info', dep: nome, txt: `Aprovado pelo próprio autor do envio (${prop.por}, administrador) em ${dataHoraBr(prop.em)}.` });
        if (x.origem && x.origem.tipo === 'novo' && x.origem.comValores && x.status !== 'Rascunho') {
          const o = this.D.docs.find((y) => 'novo|' + y._id === x.origem.id);
          if (o && L().totalDoc(o) === L().totalDoc(x)) out.push({ sev: 'media', dep: nome, txt: `Mesmo total do lançamento de partida (${o.ciclo}): pode ser cópia sem revisão.` });
        }
      });
      const semDep = (this.D.quadroSemDep || {})[c.id];
      if (semDep && semDep.length) out.push({ sev: 'alta', dep: 'Pessoas · Quadro de pessoas', txt: `${semDep.length} centro(s) com pessoas sem departamento no Quadro de pessoas (${semDep.slice(0, 6).join(', ')}${semDep.length > 6 ? '…' : ''}): a folha delas não é lançada nas áreas. Pessoas informa o departamento de cada uma no Quadro.` });
      if (c.tipo === 'forecast') {
        const ant = this.D.ciclos.filter((y) => y.tipo === 'forecast' && Number(y.ano) === Number(c.ano) && y.id !== c.id && L().mesesRealizado(y) < L().mesesRealizado(c))
          .sort((a, b) => L().mesesRealizado(b) - L().mesesRealizado(a))[0];
        if (ant) docs.filter((x) => x.status !== 'Rascunho').forEach((x) => {
          const o = this.D.docs.find((y) => y.cicloId === ant.id && String(y.departamento.id) === String(x.departamento.id) && y.tipo === x.tipo);
          if (o && L().totalDoc(o) === L().totalDoc(x)) out.push({ sev: 'media', dep: `${x.departamento.nome} · ${L().TIPOS_DOC[x.tipo]}`, txt: `Mesmo total do forecast anterior (${Ci.rotulo(ant)}): ${C().fmtReais(L().totalDoc(x))}. Pode ser cópia sem revisão.` });
        });
      }
      const ord = { alta: 0, media: 1, info: 2 };
      return out.sort((a, b) => ord[a.sev] - ord[b.sev] || a.dep.localeCompare(b.dep, 'pt-BR'));
    },

    render() {
      const root = this.root();
      if (!root) return;
      this.css();
      if (!this.podeVer()) { root.innerHTML = `<div class="onc-wrap"><div class="onc-aviso is-erro">Sem permissão para o Painel da Controladoria.</div></div>`; return; }
      const cab = `<div class="onc-trilha">Órion › Orçamento e Forecast</div><h2 class="onc-tit">Painel da Controladoria</h2>
        <p class="onc-sub">Todos os departamentos do ciclo: quem lançou, enviou e aprovou, o que pede conferência, justificativas, relatórios guardados e reclassificações. Fase de teste: lê só os lançamentos novos.</p>`;
      if (this.carregando && !this.D) { root.innerHTML = `<div class="onc-wrap">${cab}<div class="onc-aviso is-info">Carregando…</div></div>`; return; }
      if (this.erro && !this.D) { root.innerHTML = `<div class="onc-wrap">${cab}<div class="onc-aviso is-erro">${esc(this.erro)}</div><button type="button" class="btn btn-primary" onclick="OrionNovoCentralApp.carregar()">Tentar de novo</button></div>`; return; }
      const nConf = this.conferencias().filter((x) => x.sev !== 'info').length;
      const nRec = this.D.rec.filter((r) => !r.resposta && r.situacao !== 'resolvido').length;
      const abas = ABAS.concat(window.OrionNovoDivisao ? [['div', 'Divisão 2026 e 2027']] : [], ehAdmin() && window.OrionNovoReleitura ? [['relei', 'Releitura do realizado']] : [], ehAdmin() && window.OrionNovoSimulacao ? [['sim', 'Simulação']] : []).map(([k, t]) => `<button type="button" class="nct-aba ${this.aba === k ? 'is-on' : ''}" onclick="OrionNovoCentralApp.setAba('${k}')">${t}${k === 'conf' && nConf ? `<span class="nct-n">${nConf}</span>` : ''}${k === 'rec' && nRec ? `<span class="nct-n">${nRec}</span>` : ''}</button>`).join('');
      const Ci = window.OrionNovoCiclos;
      const barra = `<div class="onc-barra">${this.aba === 'painel' || this.aba === 'conf' ? `<label>Ciclo<select onchange="OrionNovoCentralApp.cicloId=this.value;OrionNovoCentralApp.render()">${this.D.ciclos.map((c) => `<option value="${esc(c.id)}"${c.id === this.cicloId ? ' selected' : ''}>${esc(Ci.rotulo(c))} · ${esc((Ci.SITUACOES[c.situacao] || {}).nome || '')}</option>`).join('')}</select></label>` : ''}
        ${this.aba === 'just' || this.aba === 'rel' || this.aba === 'rec' ? `<label>Departamento<select onchange="OrionNovoCentralApp.filtroDep=this.value;OrionNovoCentralApp.render()"><option value="">Todos</option>${this.deps().map((d) => `<option value="${esc(d.id)}"${String(d.id) === this.filtroDep ? ' selected' : ''}>${esc(d.nome)}</option>`).join('')}</select></label>` : ''}
        <span class="onc-esp"></span><button type="button" class="btn btn-primary cc-atualizar" onclick="OrionNovoCentralApp.carregar()"><i data-lucide="refresh-cw"></i> Atualizar</button></div>`;
      if (this.aba === 'div') { root.innerHTML = `<div class="onc-wrap">${cab}<div class="nct-abas">${abas}</div>${window.OrionNovoDivisao.html()}</div>`; return; }
      if (this.aba === 'sim') { root.innerHTML = `<div class="onc-wrap">${cab}<div class="nct-abas">${abas}</div>${window.OrionNovoSimulacao.html()}</div>`; return; }
      if (this.aba === 'relei') { root.innerHTML = `<div class="onc-wrap">${cab}<div class="nct-abas">${abas}</div>${window.OrionNovoReleitura.html()}</div>`; if (window.lucide) window.lucide.createIcons(); return; }
      const corpo = { painel: () => this.htmlPainel(), conf: () => this.htmlConf(), just: () => this.htmlJust(), rel: () => this.htmlRel(), rec: () => this.htmlRec(), relei: () => window.OrionNovoReleitura.html() }[this.aba]();
      root.innerHTML = `<div class="onc-wrap">${cab}${this.erro ? `<div class="onc-aviso is-erro">${esc(this.erro)}</div>` : ''}<div class="nct-abas">${abas}</div>${barra}${corpo}</div>`;
      if (window.lucide) window.lucide.createIcons();
    },
    setAba(k) { this.aba = k; this.form = null; this.render(); },
    selo(st) { return window.OrionNovoLancamentoApp ? window.OrionNovoLancamentoApp.seloStatus(st) : esc(st); },

    htmlPainel() {
      const c = this.ciclo();
      if (!c) return '<div class="onc-aviso is-info">Nenhum ciclo cadastrado. Cadastre em Calendário e ciclos.</div>';
      const Ci = window.OrionNovoCiclos, hoje = hojeIso(), fimL = this.prazo(c, 'lancamento'), fimA = this.prazo(c, 'aprovacao');
      const deps = this.deps().filter((d) => Ci.participa(c, d.id));
      const docs = this.D.docs.filter((x) => x.cicloId === c.id);
      let env = 0, apr = 0, atr = 0, tot = 0;
      const linhas = deps.map((d) => {
        const de = docs.find((x) => String(x.departamento.id) === String(d.id) && x.tipo === 'DESPESAS'), re = docs.find((x) => String(x.departamento.id) === String(d.id) && x.tipo === 'RECEITAS');
        const st = de ? de.status : '';
        if (st === 'Em aprovação' || st === 'Aprovado' || st === 'Reabertura pedida') env++;
        if (st === 'Aprovado') apr++;
        const atrasado = (fimL && hoje > fimL && (!de || st === 'Rascunho')) || (st === 'Em aprovação' && fimA && hoje > fimA);
        if (atrasado) atr++;
        tot += de ? L().total(de.linhas) : 0;
        const env1 = de && (de.historico || []).filter((h) => h.acao === 'enviar').pop();
        return `<tr${atrasado ? ' class="is-alerta"' : ''}><td>${esc(d.nome)}${atrasado ? ' <span class="cc-selo-alerta">ATRASADO</span>' : ''}</td><td>${esc(d.diretoria || '')}</td>
          <td class="is-center">${de ? this.selo(de.status) : '<span class="onc-mini">sem lançamento</span>'}</td><td class="is-right">${de ? C().fmtReais(L().total(de.linhas), true) : '–'}</td>
          <td class="is-center">${re ? this.selo(re.status) : '–'}</td><td class="is-right">${re ? C().fmtReais(L().total(re.linhas), true) : '–'}</td>
          <td>${env1 ? esc(dataHoraBr(env1.em)) + `<span class="onc-mini">${esc(env1.por)}</span>` : '–'}</td><td>${de && de.aprovado_em ? esc(dataHoraBr(de.aprovado_em)) + `<span class="onc-mini">${esc(de.aprovado_por)}</span>` : '–'}</td></tr>`;
      }).join('');
      return `<div class="nct-kpis"><div class="nct-kpi"><b>${deps.length}</b><span>departamentos no ciclo</span></div><div class="nct-kpi"><b>${env}</b><span>enviaram despesas</span></div>
          <div class="nct-kpi"><b>${apr}</b><span>aprovados</span></div><div class="nct-kpi ${atr ? 'is-alerta' : ''}"><b>${atr}</b><span>atrasados</span></div>
          <div class="nct-kpi"><b>${C().fmtReais(tot, true)}</b><span>despesas lançadas (R$)</span></div></div>
        <div class="onc-mini" style="font-size:0.76rem;margin-bottom:6px">Lançamento até ${dataBr(fimL)} · aprovação até ${dataBr(fimA)}.</div>
        ${this.htmlMontar(c, deps, docs)}
        <div class="cc-scroll"><table class="cc-table is-confortavel"><colgroup><col><col style="width:160px"><col style="width:130px"><col style="width:120px"><col style="width:130px"><col style="width:120px"><col style="width:170px"><col style="width:170px"></colgroup>
          <thead><tr><th>Departamento</th><th>Diretoria</th><th class="is-center">Despesas</th><th class="is-right">Total desp.</th><th class="is-center">Receitas</th><th class="is-right">Total rec.</th><th>Enviado</th><th>Aprovado</th></tr></thead>
          <tbody>${linhas || '<tr><td colspan="8" style="text-align:center;padding:30px">Nenhum departamento neste ciclo.</td></tr>'}</tbody></table></div>`;
    },

    /** Forecast de todos (proposta, item 2): cria o "N+M" dos departamentos do ciclo que ainda não lançaram despesas. */
    htmlMontar(c, deps, docs) {
      const N = L().mesesRealizado(c);
      if (!ehAdmin() || !N || c.situacao !== 'aberto') return '';
      const faltam = deps.filter((d) => !docs.some((x) => String(x.departamento.id) === String(d.id) && x.tipo === 'DESPESAS'));
      const m = this.montando;
      return `<div class="onc-aviso is-info" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">
          <span style="flex:1;min-width:280px">${m ? esc(m.passo) : faltam.length ? `${faltam.length} departamento(s) ainda sem lançamento de despesas neste forecast. O Integra pode montar para todos: realizado de jan a ${L().MESES[N - 1]} (títulos do departamento no Sienge) + a versão anterior de cada um nos meses seguintes. Ficam em Rascunho para a área conferir e enviar.` : 'Todos os departamentos já têm lançamento de despesas neste forecast.'}</span>
          ${faltam.length && !m ? `<button type="button" class="btn btn-primary" style="height:40px" onclick="OrionNovoCentralApp.montarTodos()">Montar o forecast de ${faltam.length} departamento(s)</button>` : ''}
        </div>
        ${this.resMontar ? `<div class="cc-scroll" style="max-height:220px;margin-bottom:10px"><table class="cc-table is-confortavel"><colgroup><col style="width:30%"><col><col style="width:140px"></colgroup><thead><tr><th>Departamento</th><th>Resultado</th><th class="is-right">Total do ano</th></tr></thead><tbody>${this.resMontar.map((r) => `<tr${r.erro ? ' class="is-alerta"' : ''}><td>${esc(r.dep)}</td><td style="white-space:normal">${esc(r.erro || (r.pulou ? 'Não mexido: ' + r.pulou : 'Criado com ' + r.fonte + ' nos meses seguintes'))}</td><td class="is-right">${r.total != null ? C().fmtReais(r.total, true) : '–'}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
    },
    async montarTodos() {
      const c = this.ciclo(), N = L().mesesRealizado(c);
      const deps = this.deps().filter((d) => window.OrionNovoCiclos.participa(c, d.id) && !this.D.docs.some((x) => x.cicloId === c.id && String(x.departamento.id) === String(d.id) && x.tipo === 'DESPESAS'));
      if (!deps.length) return;
      const ok = await (window.MlJanela ? window.MlJanela.confirmar({ titulo: 'Montar o forecast', texto: `Criar o lançamento de despesas de ${deps.length} departamento(s) no ${window.OrionNovoCiclos.rotulo(c)}: realizado de jan a ${L().MESES[N - 1]} + a versão anterior de cada um nos meses seguintes.\n\nFicam em Rascunho; nenhum lançamento que já existe é mexido. A primeira leitura do realizado do ano pode levar alguns minutos.`, botao: 'Montar' }) : Promise.resolve(window.confirm('Montar?')));
      if (!ok) return;
      this.resMontar = [];
      for (const [i, d] of deps.entries()) {
        this.montando = { passo: `Montando ${i + 1} de ${deps.length}: ${d.nome}…` }; this.render();
        try { const r = await L().criarMontadoAuto(c.id, d.id); this.resMontar.push(Object.assign({ dep: d.nome }, r)); }
        catch (e) { this.resMontar.push({ dep: d.nome, erro: e.message || String(e) }); }
      }
      this.montando = null;
      toast(`${this.resMontar.filter((r) => r.criado).length} lançamento(s) criados.`);
      await this.carregar();
    },

    /** Conferências de cadastro (proposta, item 9): lê o realizado do ano (mesma leitura das telas) e aponta o que cai em lugar errado. */
    async conferirCadastros() {
      const R = window.OrionRealizado, cad = this.D.cad || {};
      const ano = this.anoCad || new Date().getFullYear();
      const deps = cad.departamentos || [];
      const ccsDep = new Set(deps.filter((d) => d.ativo !== false).flatMap((d) => (d.ccs || []).map(String)));
      const catalogo = (window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || [];
      if (!R || !catalogo.length) { this.cadRes = { erro: 'O cadastro de centros de custo ainda não carregou. Abra uma tela do Orçamento e tente de novo.' }; return this.render(); }
      const empresas = [...new Set(catalogo.map((c) => String(c.idCompany != null ? c.idCompany : c.companyId || '')).filter(Boolean))];
      const hoje = new Date(), ate = ano < hoje.getFullYear() ? 12 : hoje.getMonth() + 1;
      this.cadRes = { carregando: true, passo: `Lendo o realizado de jan a ${L().MESES[ate - 1]}/${ano} de ${empresas.length} empresa(s). A primeira leitura do ano pode levar alguns minutos.` }; this.render();
      try {
        const r = await R.buscarRapidoDept(ano, ate, empresas);
        const norm = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
        const porId = new Set((cad.depara || []).filter((x) => x.sienge_department_id != null && x.sienge_department_id !== '').map((x) => String(x.sienge_department_id)));
        const porNome = new Set((cad.depara || []).map((x) => norm(x.nome_sienge)).concat(deps.map((d) => norm(d.nome))));
        const desp = (r.alocacoes || []).filter((a) => String(a.plano).startsWith('2'));
        const soma = (l) => l.reduce((t, a) => t - (Number(a.valor) || 0), 0);
        const semDep = desp.filter((a) => !a.dep);
        const semPar = new Map(); desp.forEach((a) => { if (a.dep && !porId.has(String(a.dep.id)) && !porNome.has(norm(a.dep.nome))) { const k = a.dep.id + '|' + a.dep.nome; semPar.set(k, (semPar.get(k) || 0) - (Number(a.valor) || 0)); } });
        const semGrupo = new Map(); (r.alocacoes || []).forEach((a) => { if (!a.gid) semGrupo.set(a.plano, (semGrupo.get(a.plano) || 0) + Math.abs(Number(a.valor) || 0)); });
        const ccFora = new Map(); desp.forEach((a) => { if (!ccsDep.has(String(a.cc))) ccFora.set(a.cc, (ccFora.get(a.cc) || 0) - (Number(a.valor) || 0)); });
        const empFora = empresas.filter((e) => !catalogo.some((c) => String(c.idCompany != null ? c.idCompany : c.companyId) === e && ccsDep.has(String(c.id).replace(/\D/g, ''))));
        this.cadRes = { ano, ate, semDep: { n: semDep.length, v: soma(semDep) }, semPar: [...semPar].map(([k, v]) => ({ k, v })).sort((x, y) => y.v - x.v), semGrupo: [...semGrupo].map(([k, v]) => ({ k, v })).sort((x, y) => y.v - x.v), ccFora: [...ccFora].map(([k, v]) => ({ k, v })).filter((x) => Math.abs(x.v) >= 0.5).sort((x, y) => y.v - x.v), empFora };
      } catch (e) { this.cadRes = { erro: e.message || String(e) }; }
      this.render();
    },
    htmlCadastros() {
      const r = this.cadRes, ano = this.anoCad || new Date().getFullYear(), anos = [new Date().getFullYear(), new Date().getFullYear() - 1];
      const R$ = (v) => C().fmtReais(Math.round(v * 100), true);
      const selo = (ok) => `<span class="nct-sev is-${ok ? 'ok' : 'alta'}">${ok ? 'OK' : 'Conferir'}</span>`;
      const lista = (xs, rot) => (xs.length ? `<div class="onc-mini" style="font-size:0.74rem;white-space:normal">${xs.slice(0, 12).map((x) => esc(rot(x))).join(' · ')}${xs.length > 12 ? ` · e mais ${xs.length - 12}` : ''}</div>` : '');
      const corpo = !r ? '<div class="onc-mini" style="font-size:0.78rem">Lê o realizado do ano escolhido (a mesma leitura do Acompanhamento por área) e aponta o que cai em lugar errado. Não grava nada.</div>'
        : r.carregando ? `<div class="onc-aviso is-info">${esc(r.passo)}</div>` : r.erro ? `<div class="onc-aviso is-erro">${esc(r.erro)}</div>`
        : `<div class="cc-scroll"><table class="cc-table is-confortavel nct-tab"><colgroup><col style="width:100px"><col style="width:300px"><col></colgroup><thead><tr><th>Situação</th><th>Conferência (jan a ${L().MESES[r.ate - 1]}/${r.ano})</th><th>O que apareceu</th></tr></thead><tbody>
          <tr><td>${selo(!r.semDep.n)}</td><td>Títulos sem departamento no Sienge</td><td class="nct-txt">${r.semDep.n ? `${r.semDep.n} alocação(ões) de despesa, ${R$(r.semDep.v)}: vão para Controladoria.` : 'Nenhum.'}</td></tr>
          <tr><td>${selo(!r.semPar.length)}</td><td>Departamento do Sienge sem de-para</td><td class="nct-txt">${r.semPar.length ? `${r.semPar.length} departamento(s) do Sienge sem par no cadastro (vão para Controladoria):` : 'Nenhum.'}${lista(r.semPar, (x) => x.k.split('|')[1] + ' ' + R$(x.v))}</td></tr>
          <tr><td>${selo(!r.semGrupo.length)}</td><td>Conta sem grupo na Visão DFC</td><td class="nct-txt">${r.semGrupo.length ? `${r.semGrupo.length} plano(s) com movimento e sem grupo:` : 'Nenhuma.'}${lista(r.semGrupo, (x) => x.k + ' ' + this.nomePl(x.k) + ' ' + R$(x.v))}</td></tr>
          <tr><td>${selo(!r.ccFora.length)}</td><td>Centro com despesa e fora de todos os departamentos</td><td class="nct-txt">${r.ccFora.length ? `${r.ccFora.length} centro(s):` : 'Nenhum.'}${lista(r.ccFora, (x) => x.k + ' ' + this.nomeCc(x.k) + ' ' + R$(x.v))}</td></tr>
          <tr><td>${selo(!r.empFora.length)}</td><td>Empresa sem centro em nenhum departamento</td><td class="nct-txt">${r.empFora.length ? `${r.empFora.length} empresa(s) do cadastro de centros: ${esc(r.empFora.join(', '))}. O realizado delas não chega à tela por área.` : 'Nenhuma.'}</td></tr>
          </tbody></table></div>`;
      return `<h3 style="font-size:0.9rem;color:#105436;margin:18px 0 8px">Cadastros</h3>
        <div class="onc-barra"><label>Ano<select onchange="OrionNovoCentralApp.anoCad=Number(this.value);OrionNovoCentralApp.cadRes=null;OrionNovoCentralApp.render()">${anos.map((a) => `<option${a === ano ? ' selected' : ''}>${a}</option>`).join('')}</select></label>
          <button type="button" class="btn btn-primary" style="height:40px" onclick="OrionNovoCentralApp.conferirCadastros()"${r && r.carregando ? ' disabled' : ''}>Conferir cadastros</button></div>${corpo}`;
    },

    htmlConf() {
      const lista = this.conferencias();
      const nome = { alta: 'Atenção', media: 'Conferir', info: 'Registro' };
      return `<div class="cc-scroll"><table class="cc-table is-confortavel nct-tab"><colgroup><col style="width:100px"><col style="width:260px"><col></colgroup>
        <thead><tr><th>Nível</th><th>Onde</th><th>O que conferir</th></tr></thead>
        <tbody>${lista.map((x) => `<tr><td><span class="nct-sev is-${x.sev}">${nome[x.sev]}</span></td><td title="${esc(x.dep)}">${esc(x.dep)}</td><td class="nct-txt">${esc(x.txt)}</td></tr>`).join('') || '<tr><td colspan="3" style="text-align:center;padding:30px">Nada a conferir neste ciclo.</td></tr>'}</tbody></table></div>
        ${this.htmlCadastros()}`;
    },

    htmlJust() {
      const vis = this.D.just.filter((j) => !this.filtroDep || String(j.departamentoId) === this.filtroDep);
      return `<div class="cc-scroll"><table class="cc-table is-confortavel nct-tab"><colgroup><col style="width:150px"><col style="width:74px"><col style="width:230px"><col style="width:190px"><col style="width:110px"><col><col style="width:160px"></colgroup>
        <thead><tr><th>Departamento</th><th>Mês</th><th>Plano / centro</th><th>Causa</th><th class="is-right">Desvio</th><th>Justificativa</th><th>Por</th></tr></thead>
        <tbody>${vis.map((j) => `<tr><td>${esc(j.departamento || this.depNome(j.departamentoId))}</td><td>${esc(mesTxt(j.mes))}</td>
          <td title="${esc(j.plano + ' ' + this.nomePl(j.plano))}"><b>${esc(j.plano)}</b> ${esc(this.nomePl(j.plano))}${j.cc ? `<span class="onc-mini">${esc(j.cc + ' ' + this.nomeCc(j.cc))}</span>` : ''}</td>
          <td title="${esc(j.causa)}">${esc(j.causa)}</td><td class="is-right">${j.valor ? C().fmtReais(j.valor) : '–'}</td><td class="nct-txt">${esc(j.texto)}</td><td>${esc(j.por)}<span class="onc-mini">${esc(dataHoraBr(j.alterado_em || j.em))}</span></td></tr>`).join('')
          || '<tr><td colspan="7" style="text-align:center;padding:30px">Nenhuma justificativa.</td></tr>'}</tbody></table></div>`;
    },

    // ---------- relatórios guardados ----------
    htmlRel() {
      const vis = this.D.rel.filter((r) => !this.filtroDep || String(r.departamentoId) === this.filtroDep).sort((a, b) => String(b.mes).localeCompare(String(a.mes)) || b.versao - a.versao);
      const f = this.form && this.form.tipo === 'rel' ? this.form : null;
      const d = new Date();
      const form = !f ? `<div class="onc-barra"><span class="onc-esp"></span><button type="button" class="btn btn-primary" onclick="OrionNovoCentralApp.form={tipo:'rel',dep:'',mes:'${d.getFullYear()}-${pad(d.getMonth() + 1)}',obs:''};OrionNovoCentralApp.render()">+ Guardar relatório</button></div>`
        : `<div class="nct-form"><label>Departamento<select onchange="OrionNovoCentralApp.form.dep=this.value"><option value="">Escolha…</option><option value="TODOS"${f.dep === 'TODOS' ? ' selected' : ''}>Todos (empresa)</option>${this.deps().map((x) => `<option value="${esc(x.id)}"${String(x.id) === f.dep ? ' selected' : ''}>${esc(x.nome)}</option>`).join('')}</select></label>
          <label>Mês de referência<input type="month" value="${esc(f.mes)}" onchange="OrionNovoCentralApp.form.mes=this.value"></label>
          <label class="nct-larga" style="grid-column: span 2">Arquivo PDF (o Relatório para a diretoria baixado do Acompanhamento por área)<input type="file" id="nct-arq" accept="application/pdf,.pdf"></label>
          <label class="nct-larga">Observação<input value="${esc(f.obs)}" onchange="OrionNovoCentralApp.form.obs=this.value" placeholder="opcional"></label>
          <div class="nct-pe"><button type="button" class="btn btn-outline" onclick="OrionNovoCentralApp.form=null;OrionNovoCentralApp.render()">Cancelar</button><button type="button" class="btn btn-primary" onclick="OrionNovoCentralApp.guardarRelatorio()"${this.enviando ? ' disabled' : ''}>${this.enviando ? 'Guardando…' : 'Guardar'}</button></div></div>`;
      return `${form}<div class="cc-scroll"><table class="cc-table is-confortavel nct-tab"><colgroup><col style="width:180px"><col style="width:80px"><col style="width:70px"><col><col style="width:180px"><col style="width:130px"></colgroup>
        <thead><tr><th>Departamento</th><th>Mês</th><th class="is-center">Versão</th><th>Arquivo / observação</th><th>Guardado por</th><th></th></tr></thead>
        <tbody>${vis.map((r) => `<tr><td>${esc(r.departamento)}</td><td>${esc(mesTxt(r.mes))}</td><td class="is-center">v${r.versao}</td><td class="nct-txt">${esc(r.nome)}${r.obs ? `<span class="onc-mini">${esc(r.obs)}</span>` : ''}</td>
          <td>${esc(r.por)}<span class="onc-mini">${esc(dataHoraBr(r.em))}</span></td><td class="is-ac"><button type="button" onclick="window.open('${esc(r.url)}','_blank')">Abrir</button>${ehAdmin() || String(r.por).toLowerCase() === email() ? `<button type="button" style="color:#b91c1c" onclick="OrionNovoCentralApp.excluirRel('${esc(r.id)}')">Excluir</button>` : ''}</td></tr>`).join('')
          || '<tr><td colspan="6" style="text-align:center;padding:30px">Nenhum relatório guardado.</td></tr>'}</tbody></table></div>`;
    },
    async guardarRelatorio() {
      const f = this.form, inp = document.getElementById('nct-arq'), arq = inp && inp.files && inp.files[0];
      if (!f.dep) return toast('Escolha o departamento.', 'error');
      if (!/^\d{4}-\d{2}$/.test(f.mes)) return toast('Escolha o mês.', 'error');
      if (!arq) return toast('Escolha o arquivo PDF.', 'error');
      if (!/\.pdf$/i.test(arq.name) && arq.type !== 'application/pdf') return toast('O arquivo precisa ser PDF.', 'error');
      if (arq.size > 20 * 1024 * 1024) return toast('O arquivo passa de 20 MB.', 'error');
      if (!window.ArquivosIntegra) return toast('O envio de arquivos do Integra não carregou.', 'error');
      this.enviando = true; this.render();
      try {
        const A = window.ArquivosIntegra, quem = email(), agora = new Date();
        const caminho = `orion_novo_relatorios/${f.dep}/${f.mes}/${agora.getTime()}.pdf`;
        const r = A.ref(window.firebaseStorage, caminho);
        await A.uploadBytes(r, arq, { contentType: 'application/pdf' });
        const url = await A.getDownloadURL(r);
        const depNome = f.dep === 'TODOS' ? 'Todos (empresa)' : this.depNome(f.dep);
        await alterar(CH_REL, (itens) => {
          const versao = itens.filter((x) => String(x.departamentoId) === String(f.dep) && x.mes === f.mes).length + 1;
          itens.push({ id: novoId('r'), departamentoId: f.dep, departamento: depNome, mes: f.mes, versao, nome: arq.name, tamanho: arq.size, caminho, url, obs: f.obs || '', por: quem, em: agora.toISOString() });
        });
        this.form = null;
        toast('Relatório guardado.');
        this.enviando = false;
        return this.carregar();
      } catch (e) { this.erro = 'Não deu para guardar: ' + (e.message || e); }
      this.enviando = false; this.render();
    },
    async excluirRel(id) {
      const m = await pedirMotivo({ titulo: 'Excluir relatório', texto: 'O relatório sai da lista (o arquivo e o registro ficam guardados).', rotulo: 'Motivo', botao: 'Excluir', perigo: true });
      if (m == null) return;
      try { await alterar(CH_REL, (it) => { const i = it.findIndex((x) => x.id === id); if (i >= 0) it[i] = Object.assign({}, it[i], { excluido: true, excluido_por: email(), excluido_em: new Date().toISOString(), excluido_motivo: m }); }); } catch (e) { this.erro = e.message || String(e); }
      this.carregar();
    },

    // ---------- reclassificações ----------
    htmlRec() {
      const vis = this.D.rec.filter((r) => !this.filtroDep || String(r.departamentoId) === this.filtroDep).sort((a, b) => (a.situacao === 'resolvido') - (b.situacao === 'resolvido') || String(b.em).localeCompare(String(a.em)));
      const f = this.form && this.form.tipo === 'rec' ? this.form : null;
      const d = new Date();
      const form = !f ? `<div class="onc-barra"><span class="onc-esp"></span><button type="button" class="btn btn-primary" onclick="OrionNovoCentralApp.form={tipo:'rec',dep:'',mes:'${d.getFullYear()}-${pad(d.getMonth() + 1)}',de:'',para:'',valor:'',obs:''};OrionNovoCentralApp.render()">+ Registrar reclassificação</button></div>`
        : `<div class="nct-form"><label>Departamento<select onchange="OrionNovoCentralApp.form.dep=this.value"><option value="">Escolha…</option>${this.deps().map((x) => `<option value="${esc(x.id)}"${String(x.id) === f.dep ? ' selected' : ''}>${esc(x.nome)}</option>`).join('')}</select></label>
          <label>Mês<input type="month" value="${esc(f.mes)}" onchange="OrionNovoCentralApp.form.mes=this.value"></label>
          <label>Valor (opcional)<input value="${esc(f.valor)}" onchange="OrionNovoCentralApp.form.valor=this.value" placeholder="ex.: 8.300,00"></label><span></span>
          <label style="grid-column: span 2">Onde está (centro + plano, título…)<input value="${esc(f.de)}" onchange="OrionNovoCentralApp.form.de=this.value"></label>
          <label style="grid-column: span 2">Onde deveria estar (sugestão)<input value="${esc(f.para)}" onchange="OrionNovoCentralApp.form.para=this.value"></label>
          <label class="nct-larga">Observação<input value="${esc(f.obs)}" onchange="OrionNovoCentralApp.form.obs=this.value"></label>
          <div class="nct-pe"><button type="button" class="btn btn-outline" onclick="OrionNovoCentralApp.form=null;OrionNovoCentralApp.render()">Cancelar</button><button type="button" class="btn btn-primary" onclick="OrionNovoCentralApp.registrarRec()">Registrar</button></div></div>`;
      const sit = (r) => r.situacao === 'resolvido' ? '<span class="nct-sev is-info">Resolvido</span>' : r.resposta ? `<span class="nct-sev ${r.resposta === 'reclassificar' ? 'is-media' : 'is-info'}">${r.resposta === 'reclassificar' ? 'Reclassificar' : 'Está certo'}</span>` : '<span class="nct-sev is-alta">Aguardando a área</span>';
      return `${form}<div class="cc-scroll"><table class="cc-table is-confortavel nct-tab"><colgroup><col style="width:150px"><col style="width:74px"><col><col><col style="width:110px"><col style="width:140px"><col style="width:200px"><col style="width:120px"></colgroup>
        <thead><tr><th>Departamento</th><th>Mês</th><th>Onde está</th><th>Onde deveria estar</th><th class="is-right">Valor</th><th>Situação</th><th>Resposta da área</th><th></th></tr></thead>
        <tbody>${vis.map((r) => `<tr><td>${esc(r.departamento)}</td><td>${esc(mesTxt(r.mes))}</td><td class="nct-txt">${esc(r.de)}${r.obs ? `<span class="onc-mini" style="white-space:normal">${esc(r.obs)}</span>` : ''}</td><td class="nct-txt">${esc(r.para)}</td>
          <td class="is-right">${r.valor ? C().fmtReais(r.valor) : '–'}</td><td>${sit(r)}</td><td class="nct-txt">${r.resposta ? `${esc(r.comentario || '')}<span class="onc-mini">${esc(r.respondido_por)} · ${esc(dataHoraBr(r.respondido_em))}</span>` : '–'}</td>
          <td class="is-ac">${r.situacao !== 'resolvido' && this.podeResponder(r) ? `<button type="button" onclick="OrionNovoCentral.responder('${esc(r.id)}')">Responder</button>` : ''}${r.situacao !== 'resolvido' && r.resposta ? `<button type="button" onclick="OrionNovoCentralApp.resolverRec('${esc(r.id)}')">Resolvido</button>` : ''}</td></tr>`).join('')
          || '<tr><td colspan="8" style="text-align:center;padding:30px">Nenhuma reclassificação registrada.</td></tr>'}</tbody></table></div>`;
    },
    podeResponder(r, cad) {
      if (ehAdmin()) return true;
      const c = cad || (this.D && this.D.cad);
      const d = c && (c.departamentos || []).find((x) => String(x.id) === String(r.departamentoId));
      return !!d && (d.usuarios || []).map((u) => String(u).toLowerCase()).indexOf(email()) >= 0;
    },
    async registrarRec() {
      const f = this.form;
      if (!f.dep) return toast('Escolha o departamento.', 'error');
      if (!String(f.de).trim()) return toast('Diga onde o valor está hoje.', 'error');
      if (f.valor && !C().numeroValido(f.valor)) return toast(`"${f.valor}" não é um número.`, 'error');
      try {
        await alterar(CH_REC, (it) => it.push({ id: novoId('x'), departamentoId: f.dep, departamento: this.depNome(f.dep), mes: f.mes, de: String(f.de).trim(), para: String(f.para || '').trim(), valor: f.valor ? C().centavosDigitado(f.valor) : 0, obs: f.obs || '', situacao: 'aberto', por: email(), em: new Date().toISOString() }));
        this.form = null; toast('Reclassificação registrada. A área vê no Painel da área.');
      } catch (e) { this.erro = e.message || String(e); }
      this.carregar();
    },
    async resolverRec(id) {
      try { await alterar(CH_REC, (it) => { const i = it.findIndex((x) => x.id === id); if (i >= 0) it[i] = Object.assign({}, it[i], { situacao: 'resolvido', resolvido_por: email(), resolvido_em: new Date().toISOString() }); }); } catch (e) { this.erro = e.message || String(e); }
      this.carregar();
    }
  };

  /** Janela de resposta da área (Painel da área e Central): "Está certo" ou "Reclassificar", com comentário. */
  async function responder(id, aoFim) {
    const r = (await lerLista(CH_REC)).itens.find((x) => x.id === id);
    if (!r) return toast('Essa reclassificação não existe mais.', 'error');
    let ov = document.getElementById('nct-rec-ov');
    if (!ov) { ov = document.createElement('div'); ov.id = 'nct-rec-ov'; ov.className = 'modal-overlay mlj-ov'; document.body.appendChild(ov); }
    ov.style.display = 'flex'; ov.classList.add('active');
    ov.innerHTML = `<div class="modal-box mlj-box" role="dialog" aria-modal="true" style="width:min(560px,94vw);padding:0;display:flex;flex-direction:column">
      <div class="modal-header" style="display:flex;justify-content:space-between;align-items:center;padding:16px 20px 10px;margin:0"><h3 style="margin:0;font-size:1.05rem">Reclassificação · ${esc(r.departamento)}</h3><button type="button" class="btn btn-fechar" data-x>Fechar</button></div>
      <div style="padding:4px 20px 8px;font-size:.88rem;line-height:1.45">
        <div><b>Mês:</b> ${esc(mesTxt(r.mes))}${r.valor ? ` · <b>Valor:</b> ${C().fmtReais(r.valor)}` : ''}</div>
        <div><b>Onde está:</b> ${esc(r.de)}</div><div><b>Onde deveria estar:</b> ${esc(r.para || '–')}</div>${r.obs ? `<div style="color:#64748b">${esc(r.obs)}</div>` : ''}
        <label style="display:block;font-weight:600;margin:12px 0 4px;font-size:.85rem">Resposta</label>
        <select id="nct-resp" style="width:100%;height:40px;border:1px solid #cbd5e1;border-radius:8px;padding:0 10px"><option value="">Escolha…</option><option value="certo"${r.resposta === 'certo' ? ' selected' : ''}>Está certo como está</option><option value="reclassificar"${r.resposta === 'reclassificar' ? ' selected' : ''}>Precisa reclassificar</option></select>
        <label style="display:block;font-weight:600;margin:10px 0 4px;font-size:.85rem">Comentário</label>
        <textarea id="nct-com" style="width:100%;box-sizing:border-box;min-height:70px;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;font:inherit">${esc(r.comentario || '')}</textarea>
        <div id="nct-err" style="color:#b91c1c;font-size:.82rem;min-height:1em;margin-top:6px"></div></div>
      <div style="display:flex;justify-content:flex-end;gap:8px;padding:10px 20px 16px"><button type="button" class="btn btn-outline" data-x style="height:40px">Cancelar</button><button type="button" class="btn btn-primary" data-ok style="height:40px">Responder</button></div></div>`;
    const fechar = () => { ov.style.display = 'none'; ov.innerHTML = ''; };
    ov.querySelectorAll('[data-x]').forEach((b) => { b.onclick = fechar; });
    ov.onmousedown = (e) => { if (e.target === ov) fechar(); };
    ov.querySelector('[data-ok]').onclick = async () => {
      const resp = document.getElementById('nct-resp').value, com = document.getElementById('nct-com').value.trim();
      if (!resp) { document.getElementById('nct-err').textContent = 'Escolha a resposta.'; return; }
      if (resp === 'reclassificar' && !com) { document.getElementById('nct-err').textContent = 'Diga para onde e por quê.'; return; }
      try {
        await alterar(CH_REC, (it) => { const i = it.findIndex((x) => x.id === id); if (i >= 0) it[i] = Object.assign({}, it[i], { resposta: resp, comentario: com, respondido_por: email(), respondido_em: new Date().toISOString(),
          historico: (it[i].historico || []).concat(it[i].resposta ? [{ resposta: it[i].resposta, comentario: it[i].comentario, por: it[i].respondido_por, em: it[i].respondido_em }] : []) }); });
        fechar(); toast('Resposta registrada.');
        if (App.D) App.carregar();
        if (typeof aoFim === 'function') aoFim();
      } catch (e) { document.getElementById('nct-err').textContent = e.message || String(e); }
    };
  }

  /** "Pedir resposta da área" da Possível classificação (aba Resumo do Acompanhamento por área, 16/12/2026, item 4 aprovado):
   * abre o registro da reclassificação já preenchido (onde está, onde deveria estar, observação); a Controladoria escolhe o
   * departamento e o mês. Grava com origem { tela: "possivel_classificacao", chave, ano } para a aba achar a resposta. */
  async function registrarDe(pre, aoFim) {
    if (!App.podeVer()) return toast('Só a Controladoria registra reclassificação.', 'error');
    const dep = await window.OrionStore.ler('departamentos', null);
    const cad = dep && dep.itens ? dep.itens : null;
    const deps = ((cad && cad.departamentos) || []).filter((d) => d.ativo !== false && !d.residual).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    const d = new Date(), mes = pre.mes || (d.getFullYear() + '-' + pad(d.getMonth() + 1));
    let ov = document.getElementById('nct-rec-ov');
    if (!ov) { ov = document.createElement('div'); ov.id = 'nct-rec-ov'; ov.className = 'modal-overlay mlj-ov'; document.body.appendChild(ov); }
    ov.style.display = 'flex'; ov.classList.add('active');
    const campo = (r, h) => `<label style="display:block;font-weight:600;margin:10px 0 4px;font-size:.85rem">${r}</label>${h}`;
    const inp = 'style="width:100%;box-sizing:border-box;height:40px;border:1px solid #cbd5e1;border-radius:8px;padding:0 10px;font:inherit"';
    ov.innerHTML = `<div class="modal-box mlj-box" role="dialog" aria-modal="true" style="width:min(620px,94vw);padding:0;display:flex;flex-direction:column">
      <div class="modal-header" style="display:flex;justify-content:space-between;align-items:center;padding:16px 20px 10px;margin:0"><h3 style="margin:0;font-size:1.05rem">Pedir resposta da área</h3><button type="button" class="btn btn-fechar" data-x>Fechar</button></div>
      <div style="padding:4px 20px 8px;font-size:.88rem;line-height:1.45">
        <div style="color:#64748b">Vai para o Painel da Controladoria › Reclassificações e para o Painel da área do departamento, que responde "Está certo" ou "Precisa reclassificar".</div>
        ${campo('Departamento que responde', `<select id="nct-pd" ${inp}><option value="">Escolha…</option>${deps.map((x) => `<option value="${esc(x.id)}"${String(x.id) === String(pre.depId || '') ? ' selected' : ''}>${esc(x.nome)}</option>`).join('')}</select>`)}
        ${campo('Mês', `<input id="nct-pm" type="month" value="${esc(mes)}" ${inp}>`)}
        ${campo('Onde está', `<input id="nct-pde" value="${esc(pre.de || '')}" ${inp}>`)}
        ${campo('Onde deveria estar (sugestão)', `<input id="nct-ppa" value="${esc(pre.para || '')}" ${inp}>`)}
        ${campo('Observação', `<input id="nct-pob" value="${esc(pre.obs || '')}" ${inp}>`)}
        <div id="nct-err" style="color:#b91c1c;font-size:.82rem;min-height:1em;margin-top:6px"></div></div>
      <div style="display:flex;justify-content:flex-end;gap:8px;padding:10px 20px 16px"><button type="button" class="btn btn-outline" data-x style="height:40px">Cancelar</button><button type="button" class="btn btn-primary" data-ok style="height:40px">Registrar</button></div></div>`;
    const fechar = () => { ov.style.display = 'none'; ov.innerHTML = ''; };
    ov.querySelectorAll('[data-x]').forEach((b) => { b.onclick = fechar; });
    ov.onmousedown = (e) => { if (e.target === ov) fechar(); };
    ov.querySelector('[data-ok]').onclick = async () => {
      const v = (id) => document.getElementById(id).value, depId = v('nct-pd');
      if (!depId) { document.getElementById('nct-err').textContent = 'Escolha o departamento.'; return; }
      if (!String(v('nct-pde')).trim()) { document.getElementById('nct-err').textContent = 'Diga onde o valor está hoje.'; return; }
      const nome = (deps.find((x) => String(x.id) === String(depId)) || {}).nome || String(depId);
      try {
        await alterar(CH_REC, (it) => it.push({ id: novoId('x'), departamentoId: depId, departamento: nome, mes: v('nct-pm'), de: String(v('nct-pde')).trim(), para: String(v('nct-ppa') || '').trim(), valor: 0, obs: String(v('nct-pob') || ''), situacao: 'aberto', por: email(), em: new Date().toISOString(),
          origem: { tela: 'possivel_classificacao', chave: pre.chave || '', ano: pre.ano || null } }));
        fechar(); toast('Reclassificação registrada. A área vê no Painel da área.');
        if (App.D) App.carregar();
        if (typeof aoFim === 'function') aoFim();
      } catch (e) { document.getElementById('nct-err').textContent = e.message || String(e); }
    };
  }

  window.OrionNovoCentralApp = App;
  window.OrionNovoCentral = { responder, registrarDe, podeRegistrar: () => App.podeVer(), lerReclassificacoes: async () => (await lerLista(CH_REC)).itens.filter((x) => !x.excluido), podeResponder: (r, cad) => App.podeResponder(r, cad) };
  document.addEventListener('tabChanged', (e) => { if (e.detail === TAB) App.abrir(); });
})();
