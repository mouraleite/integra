/* Órion › Orçamento e Forecast › Pessoas › Orçamento de pessoal detalhado e Lançar nas áreas (18/12/2026).
 * Estende OrionNovoPessoalApp (orion-novo-pessoal.js).
 *
 * Detalhado: árvore diretoria › departamento › centro de custo › pessoa (sem gerência, decisão do Marcelo), com o
 * headcount de janeiro e de dezembro, os 12 meses e o total. Ver por total, por componente ou por plano financeiro.
 * Filtros: regime, diretoria, departamento, situação (pessoas, vagas aprovadas, vagas em estudo) e busca.
 * Comparar com outro ciclo (quem entrou e quem saiu). Exportar Excel (árvore + base plana plano × pessoa × mês).
 * Conferência: o calculado × o que está lançado nos documentos de despesas das áreas (linhas "Folha (Pessoas)").
 *
 * Lançar nas áreas: soma o quadro por centro × plano (meses abertos do ciclo: fechados e realizado do forecast ficam como
 * estão) e grava nos documentos de despesas do ciclo (orion_novo_lancamentos/<ciclo>_<dep>_DESPESAS) as linhas com
 * origem "pessoas", que a área não edita. Documento que não existe é criado em Rascunho; Em aprovação e Aprovado não são
 * mexidos. Toda a folha vai para o documento do departamento Pessoas (decisão do Marcelo, 18/12/2026: folha e funcionário são
 * estritamente de Pessoas); o departamento da pessoa só organiza o Detalhado. Combinação que o cadastro de Pessoas não libera fica fora (prévia avisa).
 * Funcionário reembolsável (22/12/2026): a despesa da SPE entra no mesmo documento de despesas de Pessoas e a entrada da
 * devolução no documento de RECEITAS de Pessoas (par_despesas: true), no mesmo mês e valor (regra do acerto do Mútuo). Os dois
 * documentos são lançados juntos ou nenhum; a versão vigente das receitas acompanha a das despesas (orion-novo-lancamento.js).
 * Confere a rev lida de cada documento e registra no histórico de cada um. */
(function () {
  'use strict';

  const A = window.OrionNovoPessoalApp;
  if (!A) return;
  const { esc, norm, MESES } = A;
  const M = () => window.OrionNovoPessoalCalc;
  const C = () => window.OrionOrcamentoCalc;
  const L = () => window.OrionNovoLancamento;
  const B = () => window.OrionBanco;
  const toast = (m, t) => { if (typeof window.showToast === 'function') window.showToast(m, t || 'success'); };
  const fmt = (c) => (c ? C().fmtReais(c) : '–');
  const soma = (a) => (a || []).reduce((s, v) => s + (Number(v) || 0), 0);
  const OBS = 'Folha (Pessoas)', OBS_SPE = 'Folha reembolsável devolvida à Moura Leite', OBS_ENT = 'Devolução da folha reembolsável pela SPE';
  const TIPO_DOC = { DESPESAS: 'Despesas', RECEITAS: 'Receitas' };
  const ehFolha = (l) => l.origem === 'pessoas';
  const chLinha = (l) => l.cc + '|' + l.plano;
  const REG = { CLT: 'CLT', PJ: 'PJ', DIR: 'Diretoria', EST: 'Estagiário' };

  const CSS = `
  .npd-tab { min-width: 1500px; }
  .npd-tab td, .npd-tab th { font-variant-numeric: tabular-nums; }
  .npd-tab tr.n0 td { background: #105436; color: #fff; font-weight: 700; }
  .npd-tab tr.n1 td { background: #e7f6ee; color: #105436; font-weight: 700; }
  .npd-tab tr.n2 td { font-weight: 600; }
  .npd-tab tr.n4 td { color: #475569; font-size: 0.68rem; }
  .npd-tab td.npd-nome { cursor: pointer; }
  .npd-tab td.npd-nome .npd-seta { display: inline-block; width: 14px; color: inherit; }
  .npd-tab tr.n0 td.npd-nome { padding-left: 6px; } .npd-tab tr.n1 td.npd-nome { padding-left: 18px; } .npd-tab tr.n2 td.npd-nome { padding-left: 30px; } .npd-tab tr.n3 td.npd-nome { padding-left: 44px; } .npd-tab tr.n4 td.npd-nome { padding-left: 62px; }
  .npd-tab td.is-pos { color: #b91c1c; } .npd-tab td.is-neg { color: #15803d; }
  .npd-tab tr.n0 td.is-pos, .npd-tab tr.n0 td.is-neg { color: #fff; }
  .npd-seg { display: inline-flex; border: 1px solid #cbd5e1; border-radius: 8px; overflow: hidden; height: 36px; }
  .npd-seg button { border: 0; background: #fff; padding: 0 12px; font-size: 0.78rem; cursor: pointer; color: #334155; }
  .npd-seg button.is-on { background: #1b8253; color: #fff; }
  .npl-tab td.is-ok { color: #15803d; font-weight: 700; } .npl-tab td.is-pula { color: #92400e; font-weight: 700; } .npl-tab td.is-dif { color: #b91c1c; font-weight: 700; }
  `;
  function css() { if (document.getElementById('npd-css')) return; const st = document.createElement('style'); st.id = 'npd-css'; st.textContent = CSS; document.head.appendChild(st); }

  /** Meses travados do ciclo (1..12): fechados e os meses de realizado do forecast "N+M". */
  function travados(app) {
    const c = app.ciclo(), ano = app.ano();
    const s = new Set(C().mesesFechados(app.D.fech || [], ano));
    const n = L() && L().mesesRealizado ? L().mesesRealizado(c) : 0;
    for (let m = 1; m <= n; m++) s.add(m);
    return s;
  }

  Object.assign(A, {
    // ---------------- Detalhado ----------------
    dt() {
      if (!this.det) this.det = { ver: 'total', f: { reg: '', dir: '', dep: '', sit: 'lancado', busca: '' }, abertos: new Set(['__raiz']), comparar: '', cmp: null, conf: null };
      return this.det;
    },
    /** Monta a árvore. pessoas/premissa de um ciclo; devolve Map de nós por chave. */
    arvore(pessoas, P, ano, f) {
      const nos = new Map(), b = norm(f.busca);
      const no = (k, nivel, nome, pai) => { if (!nos.has(k)) nos.set(k, { k, nivel, nome, pai, filhos: [], v: new Array(12).fill(0), hc: new Array(12).fill(0), por: {}, ree: 0, estudo: 0 }); const x = nos.get(k); if (pai && nos.get(pai).filhos.indexOf(k) < 0) nos.get(pai).filhos.push(k); return x; };
      no('__raiz', 0, 'Total', null);
      const reEmPlano = (P.reembolso || {}).plano;
      pessoas.forEach((p, i) => {
        const est = p.vaga && p.situacaoVaga === 'estudo';
        if (f.sit === 'lancado' && est) return;
        if (f.sit === 'estudo' && !est) return;
        if (f.sit === 'pessoas' && p.vaga) return;
        if (f.sit === 'vagas' && !p.vaga) return;
        if (f.reg && p.regime !== f.reg) return;
        const calc = M().calcularPessoa(p, P, ano);
        const q = p.vaga ? Math.max(1, Number(p.qtd) || 1) : 1;
        calc.meses.forEach((x, m) => {
          if (!x.ativo) return;
          const d = this.depDe(p, x.cc);
          const dir = d ? d.diretoria || 'Sem diretoria' : 'Sem departamento';
          if (f.dir && dir !== f.dir) return;
          if (f.dep && (d ? String(d.id) : '__sem') !== f.dep) return;
          const nomeP = this.nomeVis(p, i);
          if (b && norm(`${nomeP} ${p.cargo || ''} ${x.cc} ${this.nomeCc(x.cc)} ${d ? d.nome : ''}`).indexOf(b) < 0) return;
          const kd = 'd|' + dir, kp = kd + '|' + (d ? d.id : '__sem'), kc = kp + '|' + x.cc, kx = kc + '|' + p.id;
          no(kd, 1, dir, '__raiz'); no(kp, 2, d ? d.nome : 'Sem departamento', kd); no(kc, 3, `${x.cc} ${this.nomeCc(x.cc)}`, kp);
          const folha = no(kx, 4, (p.vaga ? `Vaga · ${p.cargo || ''}${q > 1 ? ' (×' + q + ')' : ''}` : (nomeP + (p.cargo ? ' · ' + p.cargo : ''))) + (est ? ' (em estudo)' : ''), kc);
          folha.pessoa = p; folha.cc = x.cc; folha.ree = M().ehReembolsavel(x.cc, P) ? 1 : 0;
          const re = M().ehReembolsavel(x.cc, P);
          [kx, kc, kp, kd, '__raiz'].forEach((k) => {
            const n = nos.get(k);
            n.hc[m] += q;
            Object.entries(x.comp).forEach(([c, v]) => {
              n.v[m] += v;
              const chave = this.dt().ver === 'plano' ? (re ? reEmPlano || 'sem plano' : (P.planos || {})[c] || 'sem plano') : c;
              if (!n.por[chave]) n.por[chave] = new Array(12).fill(0);
              n.por[chave][m] += v;
              if (re) n.ree += v;
              if (est) n.estudo += v;
            });
          });
        });
      });
      return nos;
    },
    setDet(k, v) { const d = this.dt(); if (k in d.f) d.f[k] = v; else d[k] = v; if (k === 'comparar') { d.cmp = null; if (v) this.lerComparacao(v); } this.render(); },
    abrirNo(k) { const s = this.dt().abertos; if (s.has(k)) s.delete(k); else s.add(k); this.render(); },
    abrirTodos(on) { const d = this.dt(); if (!on) d.abertos = new Set(['__raiz']); else d.abertos = new Set([...this._nos.keys()]); this.render(); },
    async lerComparacao(id) {
      const d = this.dt();
      try {
        const q = await this.lerQuadro(id);
        d.cmp = { id, pessoas: (q && q.itens.pessoas) || [], P: A.premissaDe((this.D.prem.itens || {})[id]), ano: Number((this.D.ciclos.find((c) => c.id === id) || {}).ano) || this.ano() };
      } catch (e) { toast(e.message || String(e), 'error'); d.comparar = ''; }
      this.render();
    },
    htmlDetalhe() {
      css();
      const d = this.dt(), P = this.premissa(), ano = this.ano(), f = d.f;
      const pessoas = this.q().pessoas;
      const nos = this.arvore(pessoas, P, ano, f); this._nos = nos;
      const raiz = nos.get('__raiz');
      const cmpNos = d.cmp ? this.arvore(d.cmp.pessoas, d.cmp.P, d.cmp.ano, f) : null;
      const tot = soma(raiz.v);
      // cartões
      const todas = this.arvore(pessoas, P, ano, Object.assign({}, f, { sit: 'todas' })).get('__raiz');
      const cards = `<div class="npq-cards">
        <div class="npq-card"><h5>Total do recorte</h5><b>R$ ${(tot / 100000).toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} mil</b><span>${f.sit === 'lancado' ? 'pessoas + vagas aprovadas' : f.sit === 'todas' ? 'com vagas em estudo' : f.sit === 'estudo' ? 'só vagas em estudo' : f.sit === 'vagas' ? 'só vagas' : 'só pessoas'}</span></div>
        <div class="npq-card"><h5>Folha (05.04)</h5><b>R$ ${((tot - raiz.ree) / 100000).toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} mil</b><span>fora o reembolsável</span></div>
        <div class="npq-card"><h5>Reembolsável</h5><b>R$ ${(raiz.ree / 100000).toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} mil</b><span>a SPE devolve · fora do 05.04</span></div>
        <div class="npq-card"><h5>Vagas em estudo</h5><b>R$ ${(todas.estudo / 100000).toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} mil</b><span>não lançadas nas áreas</span></div>
        <div class="npq-card"><h5>Headcount</h5><b>${raiz.hc[0]} → ${raiz.hc[11]}</b><span>janeiro → dezembro</span></div></div>`;
      // filtros
      const deps = ((this.D.cad && this.D.cad.departamentos) || []).filter((x) => x.ativo !== false && !x.residual);
      const dirs = [...new Set(deps.map((x) => x.diretoria || '').filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
      const sel = (k, rot, ops, val) => `<label>${rot}<select onchange="OrionNovoPessoalApp.setDet('${k}',this.value)">${ops.map(([v, t]) => `<option value="${esc(v)}"${String(val) === String(v) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
      const outros = this.D.ciclos.filter((c) => c.id !== this.cicloId);
      const filtros = `<div class="npq-filtros">${sel('dir', 'Diretoria', [['', 'Todas']].concat(dirs.map((x) => [x, x]), [['Sem departamento', 'Sem departamento']]), f.dir)}
        ${sel('dep', 'Departamento', [['', 'Todos'], ['__sem', 'Sem departamento']].concat(deps.slice().sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR')).map((x) => [String(x.id), x.nome])), f.dep)}
        ${sel('reg', 'Regime', [['', 'Todos']].concat(Object.entries(REG)), f.reg)}
        ${sel('sit', 'Situação', [['lancado', 'Pessoas + vagas aprovadas'], ['todas', 'Tudo (com vagas em estudo)'], ['pessoas', 'Só pessoas'], ['vagas', 'Só vagas'], ['estudo', 'Só vagas em estudo']], f.sit)}
        <label>Buscar<input type="search" value="${esc(f.busca)}" placeholder="pessoa, cargo, centro" onchange="OrionNovoPessoalApp.setDet('busca',this.value)" style="min-width:180px"></label>
        <label>Ver<span class="npd-seg">${[['total', 'Total'], ['componente', 'Por componente'], ['plano', 'Por plano']].map(([k, t]) => `<button type="button" class="${d.ver === k ? 'is-on' : ''}" onclick="OrionNovoPessoalApp.setDet('ver','${k}')">${t}</button>`).join('')}</span></label>
        ${sel('comparar', 'Comparar com', [['', 'Não comparar']].concat(outros.map((c) => [c.id, this.rotulo(c)])), d.comparar)}</div>
        <div class="npq-acoes"><button type="button" class="btn btn-outline" onclick="OrionNovoPessoalApp.abrirTodos(true)">Expandir tudo</button><button type="button" class="btn btn-outline" onclick="OrionNovoPessoalApp.abrirTodos(false)">Recolher</button>
          <button type="button" class="btn btn-excel" onclick="OrionNovoPessoalApp.exportarDetalhe()"><i data-lucide="download"></i> Exportar Excel</button><span class="npq-esp"></span>
          <button type="button" class="btn btn-outline" onclick="OrionNovoPessoalApp.conferir()" title="O calculado × o que está nos documentos de despesas das áreas">Conferir com o lançado nas áreas</button></div>`;
      // linhas
      const nomeComp = {}; M().componentes(P).forEach((c) => { nomeComp[c.id] = c.nome; });
      const nomeChave = (k) => (d.ver === 'plano' ? `${k} ${this.nomePl(k)}` : nomeComp[k] || k);
      const temCmp = !!cmpNos;
      const linha = (n) => {
        const tem = n.filhos.length || (d.ver !== 'total' && n.nivel === 4);
        const ab = d.abertos.has(n.k);
        const t = soma(n.v), cm = temCmp ? (cmpNos.get(n.k) ? soma(cmpNos.get(n.k).v) : 0) : 0;
        const selo = n.nivel === 4 && n.ree ? ' ' + this.seloRee(n.cc) : '';
        let h = `<tr class="n${n.nivel}${n.k.indexOf('__sem') >= 0 && n.nivel === 2 ? ' is-alerta' : ''}"><td class="npd-nome" title="${esc(n.nome)}" onclick="OrionNovoPessoalApp.abrirNo('${esc(n.k).replace(/'/g, '&#39;')}')"><span class="npd-seta">${tem ? (ab ? '▾' : '▸') : ''}</span>${esc(n.nome)}${selo}</td>
          <td class="is-right">${n.hc[0] || '–'}</td><td class="is-right">${n.hc[11] || '–'}</td>${n.v.map((v) => `<td class="is-right">${fmt(v)}</td>`).join('')}<td class="is-right"><b>${fmt(t)}</b></td>
          ${temCmp ? `<td class="is-right">${fmt(cm)}</td><td class="is-right ${t - cm > 0 ? 'is-pos' : t - cm < 0 ? 'is-neg' : ''}">${t - cm ? C().fmtReais(t - cm) : '–'}</td>` : ''}</tr>`;
        if (ab) {
          if (n.nivel === 4) h += Object.entries(n.por).sort((a, b) => soma(b[1]) - soma(a[1])).map(([k, v]) => `<tr class="n4"><td class="npd-nome" style="padding-left:78px">${esc(nomeChave(k))}</td><td></td><td></td>${v.map((x) => `<td class="is-right">${fmt(x)}</td>`).join('')}<td class="is-right">${fmt(soma(v))}</td>${temCmp ? '<td></td><td></td>' : ''}</tr>`).join('');
          else n.filhos.map((k) => nos.get(k)).sort((a, b) => (a.nivel === 4 ? String(a.nome).localeCompare(String(b.nome), 'pt-BR') : soma(b.v) - soma(a.v))).forEach((x) => { h += linha(x); });
        }
        return h;
      };
      const corpo = raiz.filhos.length ? linha(raiz) : '<tr><td colspan="16" style="text-align:center;padding:24px">Nada no recorte.</td></tr>';
      const tabela = `<div class="cc-scroll" style="max-height:62vh"><table class="cc-table npd-tab"><colgroup><col style="width:320px"><col style="width:52px"><col style="width:52px">${MESES.map(() => '<col style="width:92px">').join('')}<col style="width:110px">${temCmp ? '<col style="width:110px"><col style="width:100px">' : ''}</colgroup>
        <thead><tr><th>Diretoria › departamento › centro › pessoa</th><th class="is-right" title="Headcount em janeiro">HC jan</th><th class="is-right" title="Headcount em dezembro">HC dez</th>${MESES.map((m) => `<th class="is-right">${m}</th>`).join('')}<th class="is-right">Total</th>${temCmp ? `<th class="is-right">${esc(this.rotulo(this.D.ciclos.find((c) => c.id === d.comparar)))}</th><th class="is-right">Dif.</th>` : ''}</tr></thead><tbody>${corpo}</tbody></table></div>`;
      // resumo por componente / plano
      const resumo = d.ver === 'total' ? '' : `<div class="npq-tit">${d.ver === 'plano' ? 'Por plano financeiro' : 'Por componente'} (recorte)</div><div class="cc-scroll" style="max-height:34vh;margin-bottom:10px"><table class="cc-table npd-tab"><colgroup><col style="width:320px"><col style="width:52px"><col style="width:52px">${MESES.map(() => '<col style="width:92px">').join('')}<col style="width:110px"></colgroup>
        <thead><tr><th>${d.ver === 'plano' ? 'Plano' : 'Componente'}</th><th></th><th></th>${MESES.map((m) => `<th class="is-right">${m}</th>`).join('')}<th class="is-right">Total</th></tr></thead>
        <tbody>${Object.entries(raiz.por).sort((a, b) => soma(b[1]) - soma(a[1])).map(([k, v]) => `<tr${k === 'sem plano' ? ' class="is-alerta"' : ''}><td>${esc(nomeChave(k))}${d.ver === 'plano' && (this.D.grupo0504 || []).indexOf(k) >= 0 ? ' <span class="npe-selo is-05">05.04</span>' : ''}</td><td></td><td></td>${v.map((x) => `<td class="is-right">${fmt(x)}</td>`).join('')}<td class="is-right"><b>${fmt(soma(v))}</b></td></tr>`).join('')}</tbody></table></div>`;
      // entrou / saiu
      let mov = '';
      if (d.cmp) {
        const achar = (lista, p) => (this.achar ? this.achar(lista, p) : lista.find((x) => x.id === p.id));
        const ent = pessoas.filter((p) => !achar(d.cmp.pessoas, p)), sai = d.cmp.pessoas.filter((p) => !achar(pessoas, p));
        const nm = (p) => esc(this.veNomes() ? (p.vaga ? 'Vaga · ' + (p.cargo || '') : p.nome) : (p.vaga ? 'Vaga' : 'Pessoa'));
        mov = `<div class="npe-bloco" style="margin-top:10px"><h4>Contra ${esc(this.rotulo(this.D.ciclos.find((c) => c.id === d.comparar)))}</h4><p class="npe-exp"><b>Entraram (${ent.length}):</b> ${ent.slice(0, 40).map(nm).join(', ') || '–'}${ent.length > 40 ? '…' : ''}<br><b>Saíram (${sai.length}):</b> ${sai.slice(0, 40).map(nm).join(', ') || '–'}${sai.length > 40 ? '…' : ''}</p></div>`;
      } else if (d.comparar) mov = '<div class="onc-aviso is-info">Lendo o outro ciclo…</div>';
      const conf = d.conf ? this.htmlConferencia() : '';
      const aviso = this.qe && this.qe.sujo ? '<div class="npe-falta">O quadro tem alterações não gravadas: o Detalhado já mostra com elas.</div>' : '';
      return `${aviso}${cards}${filtros}${conf}${resumo}${tabela}${this.htmlDevolucao(pessoas, P, ano)}${mov}`;
    },
    /** Quadro "Devolução por SPE", mês a mês, para conferir com o acerto do Mútuo (o quadro todo, sem os filtros). */
    htmlDevolucao(pessoas, P, ano) {
      const ag = M().agregar(pessoas, P, ano);
      if (!ag.devolucao.length && !ag.semObra.length) return '';
      const tot = new Array(12).fill(0);
      const linhas = ag.devolucao.map((d) => {
        d.m.forEach((v, i) => { tot[i] += v; });
        return `<tr><td class="npe-quebra" style="white-space:normal"><b>${esc(this.quemDevolve(d.cc, P))}</b><br><span class="onc-mini">paga em ${esc(d.ccObra)} · ${esc(d.planoSpe)} ${esc(this.nomePl(d.planoSpe))} · entra em ${esc(d.cc)} · ${esc(M().PLANO_ENTRADA)}</span></td>${d.m.map((v) => `<td class="is-right">${fmt(v)}</td>`).join('')}<td class="is-right"><b>${fmt(soma(d.m))}</b></td></tr>`;
      }).join('') + ag.semObra.map((x) => `<tr class="is-alerta"><td class="npe-quebra" style="white-space:normal"><b>${esc(x.cc)} ${esc(this.nomeCc(x.cc))}</b><br>Falta a obra em Premissas › Centros reembolsáveis: a devolução não é lançada</td><td colspan="12"></td><td class="is-right"><b>${fmt(x.total)}</b></td></tr>`).join('');
      return `<div class="npq-tit">Devolução por SPE</div><p class="npe-exp">O que cada SPE devolve à Moura Leite pelos funcionários reembolsáveis, no mesmo mês da despesa, como no acerto do Mútuo. Quadro todo (pessoas e vagas aprovadas), sem os filtros acima. Não soma no custo da folha.</p>
        <div class="cc-scroll" style="max-height:34vh;margin-bottom:10px"><table class="cc-table npd-tab"><colgroup><col style="width:424px">${MESES.map(() => '<col style="width:92px">').join('')}<col style="width:110px"></colgroup>
        <thead><tr><th>SPE</th>${MESES.map((m) => `<th class="is-right">${m}</th>`).join('')}<th class="is-right">Total</th></tr></thead>
        <tbody>${linhas}${ag.devolucao.length > 1 ? `<tr class="n0"><td>Total</td>${tot.map((v) => `<td class="is-right">${fmt(v)}</td>`).join('')}<td class="is-right">${fmt(soma(tot))}</td></tr>` : ''}</tbody></table></div>`;
    },
    exportarDetalhe() {
      if (!window.XLSX) return toast('O gerador de Excel não carregou.', 'error');
      const nos = this._nos; if (!nos) return;
      const d = this.dt(), P = this.premissa(), ano = this.ano();
      const arv = [['Nível', 'Nome', 'HC jan', 'HC dez'].concat(MESES, ['Total'])];
      const anda = (k) => { const n = nos.get(k); arv.push([['Total', 'Diretoria', 'Departamento', 'Centro', 'Pessoa'][n.nivel], n.nome, n.hc[0], n.hc[11]].concat(n.v.map((v) => v / 100), [soma(n.v) / 100])); n.filhos.forEach(anda); };
      anda('__raiz');
      const plana = [['Plano', 'Nome do plano', 'Componente', 'Pessoa', 'Regime', 'Centro de custo', 'Departamento', 'Diretoria', 'Mês', 'Valor', 'Situação', 'Reembolsável', 'Quem devolve']];
      const nomeComp = {}; M().componentes(P).forEach((c) => { nomeComp[c.id] = c.nome; });
      this.q().pessoas.forEach((p, i) => {
        const est = p.vaga && p.situacaoVaga === 'estudo';
        if (d.f.sit === 'lancado' && est) return;
        const calc = M().calcularPessoa(p, P, ano);
        calc.meses.forEach((x, m) => Object.entries(x.comp).forEach(([c, v]) => {
          if (!v) return;
          const dep = this.depDe(p, x.cc), re = M().ehReembolsavel(x.cc, P), pl = re ? (P.reembolso || {}).plano || '' : (P.planos || {})[c] || '';
          plana.push([pl, this.nomePl(pl), nomeComp[c] || c, this.nomeVis(p, i), REG[p.regime] || p.regime, x.cc, dep ? dep.nome : 'Sem departamento', dep ? dep.diretoria || '' : '', `${ano}-${String(m + 1).padStart(2, '0')}`, v / 100, p.vaga ? (est ? 'Vaga em estudo' : 'Vaga aprovada') : 'Pessoa', re ? 'Sim' : '', re ? this.quemDevolve(x.cc, P) : '']);
        }));
      });
      const wb = window.XLSX.utils.book_new();
      window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.aoa_to_sheet(arv), 'Árvore');
      window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.aoa_to_sheet(plana), 'Base planos');
      const dv = M().agregar(this.q().pessoas, P, ano).devolucao;
      if (dv.length) window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.aoa_to_sheet([['Quem devolve', 'Centro da obra na SPE', 'Conta na SPE', 'Centro da MLDU', 'Conta da entrada'].concat(MESES, ['Total'])]
        .concat(dv.map((d) => [this.quemDevolve(d.cc, P), d.ccObra, d.planoSpe, d.cc, M().PLANO_ENTRADA].concat(d.m.map((v) => v / 100), [soma(d.m) / 100])))), 'Devolução por SPE');
      window.XLSX.writeFile(wb, `Orcamento de pessoal detalhado ${this.rotulo(this.ciclo()).replace(/[\\/:*?"<>|]/g, '-')}.xlsx`);
    },
    depoisDetalhe() {},

    // ---------------- conta por departamento (Lançar e Conferência) ----------------
    /** Linhas da folha por documento (departamento × tipo), só meses abertos. Devolve { porDoc: Map("depId|TIPO" → {dep, tipo,
     *  linhas: Map(cc|plano → m[12]), obs: Map}), semDep, semPlano, semObra, presas: [{cc, contas, total}], trav }. */
    folhaPorDep() {
      const P = this.premissaGravada(), ano = this.ano(), trav = travados(this);
      // folha e funcionário são estritamente de Pessoas (decisão do Marcelo, 18/12/2026): tudo vai para os documentos de Pessoas
      const dp = this.depPessoas(), presas = [];
      // conta não liberada para Pessoas: o centro fica sem a devolução inteira (nunca só um dos dois lados)
      if (dp) ((P.reembolso || {}).centros || []).filter((x) => x.ccObra).forEach((x) => { const l = this.contasPresas(x, P); if (l.length) presas.push({ cc: String(x.cc), contas: l }); });
      const ag = M().agregar(this.q().pessoas, P, ano, { travados: trav, semDevolucao: new Set(presas.map((x) => x.cc)) });
      const porDoc = new Map(), semDep = [];
      if (dp) {
        const linhas = new Map(ag.linhas), obs = new Map();
        ag.spe.forEach((m, k) => { if (!linhas.has(k)) obs.set(k, OBS_SPE); linhas.set(k, (linhas.get(k) || new Array(12).fill(0)).map((v, i) => v + m[i])); });
        porDoc.set(String(dp.id) + '|DESPESAS', { dep: dp, tipo: 'DESPESAS', linhas, obs });
        if (ag.entradas.size) porDoc.set(String(dp.id) + '|RECEITAS', { dep: dp, tipo: 'RECEITAS', linhas: ag.entradas, obs: new Map([...ag.entradas.keys()].map((k) => [k, OBS_ENT])) });
      } else ag.linhas.forEach((m, k) => semDep.push({ k, total: soma(m) }));
      const plRe = String((P.reembolso || {}).plano || '');
      presas.forEach((x) => { x.total = soma(ag.linhas.get(x.cc + '|' + plRe)); });
      return { porDoc, semDep, semPlano: ag.semPlano || [], semObra: ag.semObra, presas: presas.filter((x) => x.total), trav, P };
    },
    /** Documentos de despesas e receitas do ciclo, só da versão que esta versão do quadro lança (principal: id sem "__v"). */
    async docsDoCiclo(todosDocs) {
      const todos = todosDocs || await L().listar(), suf = this.sufDoc ? this.sufDoc() : '';
      return todos.filter((x) => x.cicloId === this.cicloId && TIPO_DOC[x.tipo] && (suf ? String(x._id).endsWith(suf) : String(x._id).indexOf('__v') < 0));
    },
    async conferir() {
      const d = this.dt();
      d.conf = { carregando: true }; this.render();
      try {
        if (this.qe && this.qe.sujo) toast('O quadro tem alterações não gravadas: a conferência usa o que está na tela.', 'warning');
        const f = this.folhaPorDep(), docs = await this.docsDoCiclo(), ch = (y) => String(y.departamento.id) + '|' + y.tipo;
        const chaves = new Set([...f.porDoc.keys()].concat(docs.filter((x) => (x.linhas || []).some(ehFolha)).map(ch)));
        const linhas = [...chaves].map((k) => {
          const x = f.porDoc.get(k), doc = docs.find((y) => ch(y) === k);
          const calc = x ? [...x.linhas.values()].reduce((s, m) => s + soma(m), 0) : 0;
          const lanc = doc ? (doc.linhas || []).filter(ehFolha).reduce((s, l) => s + l.m.reduce((a, v, i) => a + (f.trav.has(i + 1) ? 0 : Number(v) || 0), 0), 0) : 0;
          return { nome: `${x ? x.dep.nome : doc.departamento.nome} · ${TIPO_DOC[k.split('|')[1]]}`, tipo: k.split('|')[1], calc, lanc, status: doc ? doc.status : 'sem documento' };
        }).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
        d.conf = { linhas, semDep: f.semDep, trav: f.trav };
      } catch (e) { d.conf = { erro: e.message || String(e) }; }
      this.render();
    },
    htmlConferencia() {
      const c = this.dt().conf;
      if (c.carregando) return '<div class="onc-aviso is-info">Conferindo com os documentos das áreas…</div>';
      if (c.erro) return `<div class="onc-aviso is-erro">${esc(c.erro)}</div>`;
      return `<div class="npe-bloco"><h4>Conferência: calculado × lançado nas áreas (meses abertos${c.trav.size ? ', sem ' + [...c.trav].sort((a, b) => a - b).map((m) => MESES[m - 1]).join(', ') : ''})</h4>
        <div class="cc-scroll" style="max-height:34vh"><table class="cc-table npl-tab"><colgroup><col><col style="width:140px"><col style="width:140px"><col style="width:140px"><col style="width:120px"></colgroup>
        <thead><tr><th>Documento</th><th class="is-right">Calculado</th><th class="is-right">Lançado (Folha)</th><th class="is-right">Diferença</th><th>Situação</th></tr></thead>
        <tbody>${c.linhas.map((x) => `<tr><td>${esc(x.nome)}</td><td class="is-right">${fmt(x.calc)}</td><td class="is-right">${fmt(x.lanc)}</td><td class="is-right ${x.calc === x.lanc ? 'is-ok' : 'is-dif'}">${x.calc === x.lanc ? 'OK' : C().fmtReais(x.lanc - x.calc)}</td><td>${esc(x.status)}</td></tr>`).join('') || '<tr><td colspan="5" style="text-align:center;padding:14px">Nada calculado nem lançado.</td></tr>'}</tbody>
        </table></div>
        ${c.semDep.length ? `<div class="npq-alerta" style="margin-top:8px">⚠ Departamento Pessoas não está no cadastro (não lançado), centros: ${c.semDep.map((x) => esc(x.k.split('|')[0])).filter((v, i, a) => a.indexOf(v) === i).join(', ')} · ${C().fmtReais(c.semDep.reduce((s, x) => s + x.total, 0))}</div>` : ''}</div>`;
    },

    // ---------------- Lançar nas áreas ----------------
    async lancarPrevia() {
      if (!this.pode()) return;
      if (this.qe && this.qe.sujo) return toast('Grave o quadro antes de lançar nas áreas.', 'error');
      const P = this.premissaGravada(), falta = M().faltas(P);
      if (falta.length) return toast('Premissa incompleta: ' + falta.join(' · '), 'error');
      css();
      this.janela(`${this.cabJanela('Lançar nas áreas')}<div class="onc-corpo"><p>Calculando e lendo os documentos de despesas do ciclo…</p></div>`, 'is-larga');
      try {
        const todos = await L().listar(), f = this.folhaPorDep(), docs = await this.docsDoCiclo(todos), cad = this.D.cad, dp = this.depPessoas();
        const ch = (y) => String(y.departamento.id) + '|' + y.tipo;
        // versão do quadro: os documentos novos nascem da versão vigente de Pessoas (as outras linhas de Pessoas continuam)
        const bases = {};
        if (this.qVer && dp && L().valendo) L().valendo(todos.filter((y) => y.cicloId === this.cicloId && TIPO_DOC[y.tipo] && String(y.departamento.id) === String(dp.id))).forEach((y) => { bases[y.tipo] = y; });
        const chaves = new Set([...f.porDoc.keys()].concat(docs.filter((x) => (x.linhas || []).some(ehFolha)).map(ch)));
        // a vigente tem devolução e esta versão não: nasce o par sem as linhas, para as receitas acompanharem as despesas
        if (bases.RECEITAS && (bases.RECEITAS.linhas || []).some(ehFolha)) chaves.add(ch(bases.RECEITAS));
        const plano = [...chaves].map((k) => {
          const [id, tipo] = k.split('|');
          const x = f.porDoc.get(k) || { dep: (cad.departamentos || []).find((d) => String(d.id) === id), linhas: new Map(), obs: new Map() };
          const doc = docs.find((y) => ch(y) === k) || null, parte = doc || (dp && id === String(dp.id) ? bases[tipo] : null) || null;
          const ok = new Map(), bloq = [];
          x.linhas.forEach((m, kk) => { const [cc, pl] = kk.split('|'); if (C().lancamentoPermitido(cad, id, cc, pl)) ok.set(kk, m); else bloq.push({ cc, pl, total: soma(m) }); });
          const aberto = (l) => (l.m || []).slice(0, 12).map((v, i) => (f.trav.has(i + 1) ? 0 : Number(v) || 0));
          const deFolha = doc ? (doc.linhas || []).filter((l) => ehFolha(l) || ok.has(chLinha(l))) : [];
          const atual = deFolha.reduce((s, l) => s + soma(aberto(l)), 0), novo = [...ok.values()].reduce((s, m) => s + soma(m), 0);
          const temFolha = parte && (parte.linhas || []).some(ehFolha);
          const acao = !ok.size && !temFolha ? 'nada' : !doc ? 'criar' : doc.status === 'Rascunho' ? 'atualizar' : 'pular';
          // igual ao que já está no documento, linha a linha e mês a mês
          const hoje = new Map(deFolha.map((l) => [chLinha(l), aberto(l)]));
          const igual = !!doc && [...new Set([...hoje.keys(), ...ok.keys()])].every((kk) => { const a = hoje.get(kk) || [], b = ok.get(kk) || []; return MESES.every((_, i) => (a[i] || 0) === (b[i] || 0)); });
          return { id, tipo, dep: x.dep, obs: x.obs, doc, ok, bloq, atual, novo, acao, igual };
        }).sort((a, b) => (String(a.dep && a.dep.nome) + a.tipo).localeCompare(String(b.dep && b.dep.nome) + b.tipo, 'pt-BR'));
        // despesas e receitas de Pessoas andam juntas: se uma não pode ser mexida e mudou, nenhuma é lançada
        const par = plano.filter((x) => dp && x.id === String(dp.id)), presa = par.length > 1 ? par.find((x) => x.acao === 'pular' && !x.igual) : null;
        const trava = presa ? `O documento de ${TIPO_DOC[presa.tipo].toLowerCase()} de Pessoas está "${presa.doc.status}" e a devolução da SPE mexe nele e no de ${presa.tipo === 'RECEITAS' ? 'despesas' : 'receitas'}. Peça a devolução dele para Rascunho e lance de novo: os dois são lançados juntos.` : '';
        const vNome = ((this.D.qVersoes || []).find((v) => v.ver === this.qVer) || {}).nome || '';
        this.lanc = { plano, f, ver: this.qVer || '', vNome, bases, base: bases.DESPESAS || null, trava, dpId: dp ? String(dp.id) : '' };
        this.desenharLanc();
      } catch (e) { this.janela(`${this.cabJanela('Lançar nas áreas')}<div class="onc-corpo"><div class="onc-aviso is-erro">${esc(e.message || String(e))}</div></div>`, 'is-larga'); }
    },
    desenharLanc() {
      const { plano, f } = this.lanc;
      const nomeAcao = { criar: 'Cria em Rascunho', atualizar: 'Atualiza (Rascunho)', pular: 'Não mexe', nada: 'Nada a lançar' };
      const linhas = plano.map((x) => `<tr><td>${esc(x.dep ? x.dep.nome : x.id)}</td><td>${TIPO_DOC[x.tipo]}</td><td>${x.doc ? esc(x.doc.status) : '–'}</td><td class="is-right">${fmt(x.atual)}</td><td class="is-right">${fmt(x.novo)}</td><td class="is-right ${x.novo - x.atual ? 'is-dif' : ''}">${x.novo - x.atual ? C().fmtReais(x.novo - x.atual) : '–'}</td>
        <td class="${x.acao === 'pular' || x.acao === 'nada' ? 'is-pula' : 'is-ok'}">${nomeAcao[x.acao]}${x.acao === 'pular' ? ' (peça a devolução)' : ''}</td><td class="npe-quebra" style="white-space:normal">${x.bloq.length ? `<span style="color:#b91c1c">${x.bloq.length} combinação(ões) não liberada(s) no cadastro: ${x.bloq.slice(0, 4).map((b) => esc(b.cc + ' × ' + b.pl)).join(', ')}${x.bloq.length > 4 ? '…' : ''} (${C().fmtReais(x.bloq.reduce((s, b) => s + b.total, 0))})</span>` : ''}</td></tr>`).join('');
      const nSem = f.semDep.reduce((s, x) => s + x.total, 0);
      const nPlano = (f.semPlano || []).reduce((s, x) => s + x.total, 0);
      const trav = [...f.trav].sort((a, b) => a - b).map((m) => MESES[m - 1]);
      const html = `${this.cabJanela('Lançar nas áreas · prévia')}<div class="onc-corpo">
        ${this.lanc.ver ? `<div class="onc-aviso is-info">Versão do quadro <b>${esc(this.lanc.vNome)}</b>: lança na versão "${esc(this.lanc.vNome)}" do documento de despesas de Pessoas${this.lanc.base ? `, que nasce como cópia da versão vigente ("${esc(L().nomeVersao(this.lanc.base))}") com a folha desta versão do quadro` : ''}. Ela só entra nas leituras do orçamento quando a Controladoria definir como vigente.</div>` : ''}
        ${this.lanc.trava ? `<div class="onc-aviso is-erro">${esc(this.lanc.trava)}</div>` : ''}
        <p class="npe-exp">A folha de todas as pessoas vai para o documento de despesas de Pessoas do ciclo ${esc(this.rotulo(this.ciclo()))}, em linhas "${OBS}" que a área não edita. ${trav.length ? `Meses travados (${trav.join(', ')}) ficam como estão.` : 'Todos os meses estão abertos.'} Linhas antigas de folha que não vêm mais do quadro ficam zeradas nos meses abertos. Vagas em estudo não entram.${plano.some((x) => x.tipo === 'RECEITAS') ? ' Dos funcionários reembolsáveis, a despesa da SPE entra nas despesas e a devolução nas receitas de Pessoas, no mesmo mês e valor.' : ''}</p>
        ${(f.semObra || []).length ? `<div class="npq-alerta">⚠ <span><b>Centro reembolsável sem a obra da SPE</b> (${f.semObra.map((x) => esc(x.cc) + ': ' + C().fmtReais(x.total)).join(', ')}): a despesa é lançada, a devolução não. Escolha a obra em Premissas de pessoal › Centros reembolsáveis.</span></div>` : ''}
        ${(f.presas || []).length ? `<div class="npq-alerta">⚠ <span><b>Devolução fora por conta não liberada para Pessoas</b>: ${f.presas.map((x) => `${esc(x.cc)} (${C().fmtReais(x.total)}), ${x.contas.map((y) => esc(y.cc + ' × ' + y.plano)).join(' e ')}`).join('; ')}. A Controladoria libera no cadastro de Departamentos.</span></div>` : ''}
        ${nSem ? `<div class="npq-alerta">⚠ <span><b>Departamento Pessoas não está no cadastro de Departamentos</b>: ${C().fmtReais(nSem)} não serão lançados (${[...new Set(f.semDep.map((x) => x.k.split('|')[0]))].join(', ')}).</span></div>` : ''}
        ${nPlano ? `<div class="npq-alerta">⚠ <span><b>Componente sem plano</b> na premissa: ${C().fmtReais(nPlano)} não serão lançados (${(f.semPlano || []).map((x) => esc(x.componente)).join(', ')}).</span></div>` : ''}
        <div class="cc-scroll" style="max-height:48vh"><table class="cc-table npl-tab"><colgroup><col style="width:150px"><col style="width:90px"><col style="width:110px"><col style="width:120px"><col style="width:120px"><col style="width:110px"><col style="width:180px"><col></colgroup>
        <thead><tr><th>Departamento</th><th>Tipo</th><th>Documento</th><th class="is-right">Hoje (folha)</th><th class="is-right">Calculado</th><th class="is-right">Diferença</th><th>O que acontece</th><th>Avisos</th></tr></thead><tbody>${linhas || '<tr><td colspan="8" style="text-align:center;padding:16px">Nada a lançar.</td></tr>'}</tbody></table></div></div>
        <div style="display:flex;justify-content:flex-end;gap:8px;padding:10px 22px 16px"><button type="button" class="btn btn-outline" style="height:40px" onclick="OrionNovoPessoalApp.fecharJanela()">Cancelar</button>
        <button type="button" class="btn btn-primary" style="height:40px" ${plano.some((x) => x.acao !== 'pular' && x.acao !== 'nada') && !this.lancando && !this.lanc.trava ? '' : 'disabled'} onclick="OrionNovoPessoalApp.lancar()">${this.lancando ? 'Lançando…' : `Lançar em ${plano.filter((x) => x.acao !== 'pular' && x.acao !== 'nada').length} documento(s)`}</button></div>`;
      this.janela(html, 'is-larga');
    },
    async lancar() {
      const lc = this.lanc; if (!lc || this.lancando || lc.trava) return;
      const nSem = lc.f.semDep.length;
      if (nSem && !(await (window.MlJanela ? window.MlJanela.confirmar({ titulo: 'Lançar sem o departamento Pessoas', texto: `${nSem} combinação(ões) ficam fora porque o departamento Pessoas não está no cadastro. Lançar assim mesmo?`, botao: 'Lançar' }) : window.confirm('Lançar?')))) return;
      this.lancando = true; this.desenharLanc();
      const c = this.ciclo(), agora = new Date().toISOString(), quem = window.OrionStore.usuario(), COL = L().COL;
      const res = [], prontos = [], nomeRes = (x) => `${x.dep ? x.dep.nome : x.id} · ${TIPO_DOC[x.tipo]}`;
      // 1) lê e monta todos os documentos; 2) só então grava (um erro nos de Pessoas não deixa a devolução pela metade)
      for (const x of lc.plano.filter((y) => y.acao !== 'pular' && y.acao !== 'nada')) {
        try {
          const id = `${c.id}_${x.id}_${x.tipo}${lc.ver ? '__' + lc.ver : ''}`, base = x.id === lc.dpId ? lc.bases[x.tipo] || null : null;
          const s = await B().getDoc(B().doc(B().db, COL, id));
          const atual = s.exists() ? s.data() : null;
          if (x.doc && (!atual || Number(atual.rev) !== Number(x.doc.rev))) throw new Error('o documento mudou depois da prévia (abra a prévia de novo)');
          if (!x.doc && atual) throw new Error('alguém criou o documento depois da prévia (abra a prévia de novo)');
          if (atual && atual.status !== 'Rascunho') throw new Error(`situação "${atual.status}"`);
          const linhas = (atual ? atual.linhas || [] : lc.ver && base ? base.linhas || [] : []).map((l) => Object.assign({}, l, { m: (l.m || []).slice(0, 12) }));
          const idx = new Map(linhas.map((l, i) => [l.cc + '|' + l.plano, i]));
          let alteradas = 0;
          // linhas de folha antigas: zera os meses abertos (as que continuam recebem o valor novo abaixo)
          linhas.forEach((l) => { if (l.origem === 'pessoas' && !x.ok.has(l.cc + '|' + l.plano)) l.m = l.m.map((v, i) => (lc.f.trav.has(i + 1) ? v : 0)); });
          x.ok.forEach((m, k) => {
            const [cc, plano] = k.split('|');
            if (idx.has(k)) { const l = linhas[idx.get(k)]; l.m = l.m.map((v, i) => (lc.f.trav.has(i + 1) ? v : m[i])); l.origem = 'pessoas'; l.obs = x.obs.get(k) || OBS; }
            else linhas.push({ cc, plano, m: m.map((v, i) => (lc.f.trav.has(i + 1) ? 0 : v)), obs: x.obs.get(k) || OBS, origem: 'pessoas' });
            alteradas++;
          });
          const final = linhas.filter((l) => !(l.origem === 'pessoas' && !l.m.some((v) => Number(v))));
          const total = final.reduce((s, l) => s + soma(l.m), 0);
          const hist = { em: agora, por: quem, acao: 'folha_pessoas', de: atual ? atual.status : '', para: 'Rascunho', motivo: 'Lançado pelo Quadro de pessoas', linhas: final.length, total, alteradas };
          let doc;
          if (atual) doc = Object.assign({}, atual, { linhas: final, rev: Number(atual.rev || 0) + 1, alterado_em: agora, alterado_por: quem, historico: (atual.historico || []).concat([hist]) });
          else {
            doc = { cicloId: c.id, ciclo: this.rotulo(c), cicloTipo: c.tipo, ano: Number(c.ano), versao: c.versao || '', departamento: { id: x.dep.id, nome: x.dep.nome }, tipo: x.tipo, status: 'Rascunho', linhas: final,
              origem: { tipo: 'pessoas', rotulo: 'Quadro de pessoas' }, corte: { realizado_ate: L().mesesRealizado(c), fechado_ate: Math.max(0, ...C().mesesFechados(this.D.fech || [], Number(c.ano))), em: agora },
              rev: 1, criado_em: agora, criado_por: quem, alterado_em: agora, alterado_por: quem, historico: [Object.assign({}, hist, { acao: 'criar' })] };
            if (c.simulacao) Object.assign(doc, { simulacao: true, simulacao_lote: c.simulacao_lote || 'apresentacao-2028' });
            if (lc.ver) {
              Object.assign(doc, { versao_n: Number(lc.ver.slice(1)) || 2, versao_nome: lc.vNome || lc.ver, versao_de: base ? base._id : `${c.id}_${x.id}_${x.tipo}`,
                origem: { tipo: 'pessoas', rotulo: `Quadro de pessoas · versão "${lc.vNome}"` } });
              if (base) doc.anterior = { rotulo: `Versão vigente: ${L().nomeVersao(base)}`, linhas: (base.linhas || []).map((l) => ({ cc: l.cc, plano: l.plano, m: (l.m || []).slice(0, 12) })) };
            }
          }
          delete doc._id;
          if (x.tipo === 'RECEITAS') doc.par_despesas = true; // anda com as despesas da mesma versão
          prontos.push({ x, id, doc, total });
        } catch (e) { res.push({ dep: nomeRes(x), par: x.id === lc.dpId, ok: false, erro: e.message || String(e) }); }
      }
      const parFalhou = res.some((r) => r.par);
      for (const p of prontos) {
        if (p.x.id === lc.dpId && (parFalhou || res.some((r) => r.par && !r.ok))) { res.push({ dep: nomeRes(p.x), par: true, ok: false, erro: 'não foi lançado porque o outro documento de Pessoas falhou' }); continue; }
        try { await B().setDoc(B().doc(B().db, COL, p.id), p.doc); res.push({ dep: nomeRes(p.x), par: p.x.id === lc.dpId, ok: true, total: p.total }); }
        catch (e) { res.push({ dep: nomeRes(p.x), par: p.x.id === lc.dpId, ok: false, erro: (e.message || String(e)) + (res.some((r) => r.par && r.ok) ? '. O outro documento de Pessoas já foi gravado: lance de novo para os dois ficarem iguais' : '') }); }
      }
      try {
        const it = Object.assign({}, this.D.q.itens);
        it.lancamentos = (it.lancamentos || []).concat([{ em: agora, por: quem, deps: res.map((r) => ({ dep: r.dep, ok: r.ok, total: r.total || 0, erro: r.erro || '' })) }]).slice(-50);
        await this.gravarQuadro(it, this.D.q.versao);
        this.qe = null;
      } catch (e) { res.push({ dep: '(registro no quadro)', ok: false, erro: e.message || String(e) }); }
      this.lancando = false;
      if (window.OrionNovoLancamentoApp) window.OrionNovoLancamentoApp.D = null;
      const okN = res.filter((r) => r.ok).length;
      this.janela(`${this.cabJanela('Lançar nas áreas · resultado')}<div class="onc-corpo"><div class="onc-aviso ${okN === res.length ? 'is-info' : 'is-erro'}">${okN} de ${res.length} documento(s) lançado(s).</div>
        <div class="cc-scroll" style="max-height:50vh"><table class="cc-table"><thead><tr><th>Documento</th><th>Resultado</th></tr></thead><tbody>${res.map((r) => `<tr${r.ok ? '' : ' class="is-alerta"'}><td>${esc(r.dep)}</td><td>${r.ok ? `Lançado · ${C().fmtReais(r.total)} no documento` : 'Não lançado: ' + esc(r.erro)}</td></tr>`).join('')}</tbody></table></div></div>`, 'is-larga');
    }
  });
})();
