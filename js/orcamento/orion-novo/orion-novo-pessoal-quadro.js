/* Órion › Orçamento e Forecast › Pessoas › Quadro de pessoas (18/12/2026, plano aprovado pelo Marcelo em 17/12/2026).
 * Estende OrionNovoPessoalApp (orion-novo-pessoal.js).
 *
 * Um quadro por ciclo, a empresa toda, preenchido por Pessoas: uma linha por pessoa e as contratações previstas (vagas).
 * - Pessoa: nome, regime (CLT, PJ, Diretoria, Estagiário), centro de custo, cargo, admissão, salário, biênio (só quem já
 *   tem; sem abono), comissão, meses de entrada e saída; no painel da pessoa: fator do pró-labore, mérito com encargos,
 *   seguro e benefícios próprios, movimentações a partir de um mês (mérito, promoção, salário, transferência, pró-labore)
 *   e o mês a mês de cada componente.
 * - Vaga: cargo, regime, centro, quantidade, salário em valores de hoje (o dissídio entra se o possível mês de contratação
 *   for no mês do dissídio ou depois), situação (aprovada | em estudo: em estudo não é lançada nas áreas), motivo,
 *   substituição (pessoa que sai) e "Converter em pessoa". Sem abono e sem biênio; 13º proporcional (motor).
 * - Departamento: o da pessoa (coluna Departamento da planilha; no cadastro quase todos os departamentos têm os mesmos
 *   centros). Sem ele, o único departamento do centro; sem nenhum: linha vermelha e alerta (não é lançado nas áreas).
 * - Importar a planilha original de Pessoas (aba "Base de dados", uma linha por pessoa e mês) e exportar no mesmo formato.
 * - Lançar nas áreas: orion-novo-pessoal-detalhe.js (lancarPrevia). */
(function () {
  'use strict';

  const A = window.OrionNovoPessoalApp;
  if (!A) return;
  const { esc, clone, norm, MESES, MESES_L } = A;
  const M = () => window.OrionNovoPessoalCalc;
  const C = () => window.OrionOrcamentoCalc;
  const toast = (m, t) => { if (typeof window.showToast === 'function') window.showToast(m, t || 'success'); };
  const fmt = (c) => (c ? C().fmtReais(c) : '–');
  const fmtMil = (c) => (c ? (c / 100000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '–');
  const novoId = (p) => (p || 'p') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const REG = { CLT: 'CLT', PJ: 'PJ', DIR: 'Diretoria', EST: 'Estagiário' };
  const MOVS = { merito: 'Mérito (% ou R$ no salário)', promocao: 'Promoção (cargo e salário)', salario: 'Salário a partir de (já com dissídio)', transferencia: 'Transferência de centro', prolabore: 'Fator do pró-labore' };

  const CSS = `
  .npq-cards { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; margin-bottom: 12px; }
  @media (max-width: 1200px) { .npq-cards { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
  .npq-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 12px; }
  .npq-card h5 { margin: 0 0 4px; font-size: 0.68rem; text-transform: uppercase; letter-spacing: .03em; color: #64748b; }
  .npq-card b { font-size: 1.05rem; color: #105436; }
  .npq-card span { display: block; font-size: 0.72rem; color: #64748b; }
  .npq-alerta { background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; border-radius: 8px; padding: 8px 12px; font-size: 0.8rem; margin-bottom: 10px; display: flex; gap: 10px; align-items: center; }
  .npq-alerta a { color: #991b1b; font-weight: 700; text-decoration: underline; cursor: pointer; }
  .npq-filtros { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end; margin-bottom: 8px; }
  .npq-filtros label { display: flex; flex-direction: column; gap: 3px; font-size: 0.7rem; font-weight: 700; color: #475569; }
  .npq-filtros select, .npq-filtros input { height: 36px; box-sizing: border-box; padding: 0 8px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; font: inherit; font-weight: 400; min-width: 130px; }
  .npq-acoes { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 10px; }
  .npq-acoes .btn { height: 36px; display: inline-flex; align-items: center; gap: 6px; padding: 0 12px; margin: 0; white-space: nowrap; }
  .npq-acoes .btn svg { width: 15px; height: 15px; }
  .npq-acoes .npq-esp { flex: 1 1 auto; }
  .npq-tab { min-width: 1280px; }
  .npq-tab td.is-cel { overflow: visible; padding: 2px 3px; }
  .npq-tab td.is-cel .npe-in { height: 28px; width: 100%; border-radius: 5px; padding: 0 5px; font-size: 0.72rem; }
  .npq-tab td.is-cel select.npe-in { padding: 0 2px; }
  .npq-ccb { display: flex; align-items: center; gap: 5px; text-align: left; background: #fff; border: 1px solid #cbd5e1; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #0f172a; }
  .npq-ccb:hover:not([disabled]) { border-color: #105436; }
  .npq-ccb .ml-sel-id { padding: 1px 5px; font-size: 0.68rem; }
  .npq-ccb.is-alto { height: 40px; border-radius: 8px; padding: 0 10px; font-size: 0.85rem; width: 100%; }
  .npq-mov .npq-ccb { height: 30px; border-radius: 6px; padding: 0 8px; font-size: 0.78rem; }
  .npq-tab tr.is-alerta td.is-cel .npe-in { border-color: #fca5a5; }
  .npq-tab tr.is-estudo td { color: #64748b; font-style: italic; }
  .npq-tab td.is-acao { overflow: visible; white-space: nowrap; }
  .npq-tab td.is-acao button { height: 26px; padding: 0 7px; border: 1px solid #cbd5e1; background: #fff; border-radius: 5px; cursor: pointer; color: #1b8253; font-size: 0.72rem; }
  .npq-tab td.is-acao button.is-x { color: #dc2626; }
  .npq-tab td.npq-nome { cursor: pointer; color: #105436; font-weight: 600; }
  .npq-tab .npe-selo.is-ree { display: table; margin-top: 2px; max-width: 100%; white-space: normal; line-height: 1.25; border-radius: 8px; } /* em linha própria: com nome comprido o selo sumia */
  .npq-tit { margin: 14px 0 6px; font-size: 0.9rem; color: #105436; display: flex; align-items: center; gap: 8px; }
  .npq-mm td, .npq-mm th { font-variant-numeric: tabular-nums; }
  .npq-mm tr.is-tot td { background: #105436; color: #fff; font-weight: 700; }
  .npq-mov { display: grid; grid-template-columns: 210px 120px 1fr 1fr 40px; gap: 6px; align-items: center; margin-bottom: 6px; }
  .npq-check td.is-dif { color: #b91c1c; font-weight: 700; }
  `;

  Object.assign(A, {
    /** Estado da edição do quadro (cópia do gravado). */
    q() {
      if (!this.qe) {
        const it = (this.D.q && this.D.q.itens) || { pessoas: [] };
        this.qe = { pessoas: clone(it.pessoas || []), sujo: false, undo: [], f: { dir: '', dep: '', cc: '', reg: '', sit: '', busca: '' }, sel: new Set(), scroll: 0 };
      }
      return this.qe;
    },
    marcarQ() { const q = this.q(); q.undo.push(JSON.stringify(q.pessoas)); if (q.undo.length > 40) q.undo.shift(); q.sujo = true; },
    desfazerQ() { const q = this.q(); if (!q.undo.length) return; q.pessoas = JSON.parse(q.undo.pop()); q.sujo = true; this.render(); },
    pessoa(id) { return this.q().pessoas.find((p) => p.id === id) || null; },
    nomeVis(p, i) { return this.veNomes() ? (p.nome || '') : (p.vaga ? 'Vaga' : 'Pessoa ' + (i + 1)); },
    calcs() {
      const P = this.premissa(), ano = this.ano(), mapa = new Map();
      this.q().pessoas.forEach((p) => { try { mapa.set(p.id, M().calcularPessoa(p, P, ano)); } catch (e) { mapa.set(p.id, { meses: [], total: 0, erro: e.message }); } });
      return mapa;
    },
    ehRee(p) { return M().ehReembolsavel(p.cc, this.premissa()); },
    filtradas() {
      const q = this.q(), f = q.f, b = norm(f.busca);
      return q.pessoas.map((p, i) => ({ p, i })).filter(({ p, i }) => {
        const d = this.depDe(p);
        if (f.dir && (d ? d.diretoria || '' : '') !== f.dir) return false;
        if (f.dep && (f.dep === '__sem' ? d : !d || String(d.id) !== f.dep)) return false;
        if (f.cc && String(p.cc) !== f.cc) return false;
        if (f.reg && p.regime !== f.reg) return false;
        if (f.sit === 'pessoas' && p.vaga) return false;
        if (f.sit === 'aprovada' && !(p.vaga && p.situacaoVaga !== 'estudo')) return false;
        if (f.sit === 'estudo' && !(p.vaga && p.situacaoVaga === 'estudo')) return false;
        if (f.sit === 'ree' && !this.ehRee(p)) return false;
        if (b && norm(`${this.nomeVis(p, i)} ${p.cargo || ''} ${p.cc} ${this.nomeCc(p.cc)} ${d ? d.nome : ''}`).indexOf(b) < 0) return false;
        return true;
      });
    },
    setFiltro(k, v) { this.q().f[k] = v; this.render(); },

    htmlQuadro() {
      if (!document.getElementById('npq-css')) { const st = document.createElement('style'); st.id = 'npq-css'; st.textContent = CSS; document.head.appendChild(st); }
      const q = this.q(), P = this.premissa(), pode = this.pode(), calcs = this.calcs();
      const falta = M().faltas(P);
      const lista = this.filtradas();
      const pess = lista.filter((x) => !x.p.vaga), vagas = lista.filter((x) => x.p.vaga);
      // cartões (todo o quadro, não só o filtro)
      const hc = (m) => q.pessoas.reduce((s, p) => { if (p.vaga && p.situacaoVaga === 'estudo') return s; const c = calcs.get(p.id); return s + (c && c.meses[m] && c.meses[m].ativo ? (p.vaga ? Math.max(1, Number(p.qtd) || 1) : 1) : 0); }, 0);
      let custo = 0, estudo = 0, ree = 0, semDep = 0, nSem = 0;
      q.pessoas.forEach((p) => { const t = (calcs.get(p.id) || {}).total || 0; if (p.vaga && p.situacaoVaga === 'estudo') { estudo += t; return; } custo += t; if (this.ehRee(p)) ree += t; if (!this.depDe(p)) { semDep += t; nSem++; } });
      const cards = `<div class="npq-cards">
        <div class="npq-card"><h5>Pessoas</h5><b>${hc(0)} → ${hc(11)}</b><span>janeiro → dezembro (com vagas aprovadas)</span></div>
        <div class="npq-card"><h5>Custo do ano</h5><b>R$ ${fmtMil(custo)} mil</b><span>pessoas + vagas aprovadas</span></div>
        <div class="npq-card"><h5>Vagas em estudo</h5><b>R$ ${fmtMil(estudo)} mil</b><span>não lançado nas áreas</span></div>
        <div class="npq-card"><h5>Reembolsável</h5><b>R$ ${fmtMil(ree)} mil</b><span>a SPE devolve · fora do 05.04</span></div>
        <div class="npq-card"><h5>Linhas</h5><b>${q.pessoas.filter((p) => !p.vaga).length} pessoas · ${q.pessoas.filter((p) => p.vaga).length} vagas</b><span>${q.sujo ? '<span style="color:#92400e;font-weight:700">● não gravado</span>' : this.D.q && this.D.q.versao ? 'gravado' : 'quadro novo'}</span></div></div>`;
      const alerta = nSem ? `<div class="npq-alerta">⚠ <span><b>${nSem} linha(s) sem departamento</b> (R$ ${fmtMil(semDep)} mil no ano): a folha delas vai para Pessoas do mesmo jeito, mas ficam no grupo "Sem departamento" do Detalhado. Informe o departamento da pessoa.</span><a onclick="OrionNovoPessoalApp.setFiltro('dep','__sem')">Ver quais</a></div>` : '';
      const faltaP = falta.length ? `<div class="npe-falta"><b>Premissa incompleta:</b> ${esc(falta.join(' · '))}. Os custos abaixo saem parciais. <a style="cursor:pointer;color:#1b8253;font-weight:700" onclick="OrionNovoPessoalApp.setAba('premissas')">Abrir as premissas</a></div>` : '';
      // filtros
      const deps = ((this.D.cad && this.D.cad.departamentos) || []).filter((d) => d.ativo !== false && !d.residual);
      const dirs = [...new Set(deps.map((d) => d.diretoria || '').filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
      const ccs = [...new Set(q.pessoas.map((p) => String(p.cc || '')).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
      const f = q.f;
      const sel = (k, rot, ops) => `<label>${rot}<select onchange="OrionNovoPessoalApp.setFiltro('${k}',this.value)">${ops.map(([v, t]) => `<option value="${esc(v)}"${String(f[k]) === String(v) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
      const filtros = `<div class="npq-filtros">${sel('dir', 'Diretoria', [['', 'Todas']].concat(dirs.map((d) => [d, d])))}
        ${sel('dep', 'Departamento', [['', 'Todos'], ['__sem', 'Sem departamento']].concat(deps.slice().sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR')).map((d) => [String(d.id), d.nome])))}
        ${sel('cc', 'Centro', [['', 'Todos']].concat(ccs.map((c) => [c, c + ' ' + this.nomeCc(c)])))}
        ${sel('reg', 'Regime', [['', 'Todos']].concat(Object.entries(REG)))}
        ${sel('sit', 'Mostrar', [['', 'Pessoas e vagas'], ['pessoas', 'Só pessoas'], ['aprovada', 'Vagas aprovadas'], ['estudo', 'Vagas em estudo'], ['ree', 'Reembolsáveis']])}
        <label>Buscar<input type="search" value="${esc(f.busca)}" placeholder="nome, cargo, centro" onchange="OrionNovoPessoalApp.setFiltro('busca',this.value)" style="min-width:200px"></label>
        ${Object.values(f).some(Boolean) ? `<button type="button" class="btn btn-outline" style="height:36px" onclick="OrionNovoPessoalApp.qe.f={dir:'',dep:'',cc:'',reg:'',sit:'',busca:''};OrionNovoPessoalApp.render()">Limpar filtros</button>` : ''}</div>`;
      const nSel = [...q.sel].filter((id) => this.pessoa(id)).length;
      const acoes = `<div class="npq-acoes">
        ${pode ? `<button type="button" class="btn btn-outline" onclick="OrionNovoPessoalApp.novaPessoa()">+ Pessoa</button>
        <button type="button" class="btn btn-outline" onclick="OrionNovoPessoalApp.novaVaga()">+ Vaga</button>
        <button type="button" class="btn btn-outline" onclick="OrionNovoPessoalApp.abrirColar()" title="Colar linhas do Excel: Nome, Regime, Centro, Cargo, Admissão, Salário, Entrada, Saída">Colar do Excel</button>
        <button type="button" class="btn btn-outline" onclick="OrionNovoPessoalApp.escolherArquivo()" title="Planilha original de Pessoas (aba Base de dados)"><i data-lucide="upload"></i> Importar planilha</button>` : ''}
        <button type="button" class="btn btn-excel" onclick="OrionNovoPessoalApp.exportar()"><i data-lucide="download"></i> Exportar (Base de dados)</button>
        ${pode ? `<button type="button" class="btn btn-outline" onclick="OrionNovoPessoalApp.abrirMassa()"${nSel ? '' : ' disabled'}>Aplicar aos selecionados (${nSel})</button>
        <button type="button" class="btn btn-outline" onclick="OrionNovoPessoalApp.desfazerQ()"${q.undo.length ? '' : ' disabled'}>↶ Desfazer</button>` : ''}
        <span class="npq-esp"></span>
        ${pode ? `<button type="button" class="btn btn-outline" onclick="OrionNovoPessoalApp.lancarPrevia()" title="Calcula a folha e lança nos documentos de despesas das áreas"><i data-lucide="send"></i> Lançar nas áreas</button>
        <button type="button" class="btn btn-primary" onclick="OrionNovoPessoalApp.salvarQ()"${q.sujo && !this.salvando ? '' : ' disabled'}><i data-lucide="save"></i> ${this.salvando ? 'Gravando…' : 'Salvar quadro'}</button>` : ''}</div>
        <input type="file" id="npq-arq" accept=".xlsx,.xlsm,.xls" style="display:none" onchange="OrionNovoPessoalApp.importar(this.files[0]);this.value=''">`;
      const ro = pode ? '' : ' disabled';
      const inp = (p, k, tipo, extra) => {
        const v = p[k];
        const txt = tipo === 'cent' ? (v ? C().fmtReais(v) : '') : (v == null ? '' : v);
        return `<input class="npe-in${tipo === 'cent' || tipo === 'int' ? ' is-num' : ''}"${ro}${tipo === 'data' ? ' type="date"' : ''} value="${esc(txt)}"${extra || ''} onchange="OrionNovoPessoalApp.setQ('${p.id}','${k}',this.value,this)">`;
      };
      const selMes = (p, k, vazio) => `<select class="npe-in"${ro} onchange="OrionNovoPessoalApp.setQ('${p.id}','${k}',this.value,this)">${vazio ? `<option value="">${vazio}</option>` : ''}${MESES.map((m, i) => `<option value="${i + 1}"${Number(p[k]) === i + 1 ? ' selected' : ''}>${m}</option>`).join('')}</select>`;
      const selReg = (p) => `<select class="npe-in"${ro} onchange="OrionNovoPessoalApp.setQ('${p.id}','regime',this.value,this)">${Object.entries(REG).map(([k, t]) => `<option value="${k}"${p.regime === k ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
      const selos = (p) => `${this.ehRee(p) ? ' ' + this.seloRee(p.cc) : ''}${!this.depDe(p) ? ' <span class="npe-selo is-sem">SEM DEPARTAMENTO</span>' : ''}`;
      const depsL = this.depsAtivos().slice().sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
      const selDep = (p) => { const d = this.depDe(p); const v = d ? String(d.id) : ''; return `<select class="npe-in"${ro} onchange="OrionNovoPessoalApp.setQ('${p.id}','dep',this.value,this)"><option value="">${p.dep ? '—' : (d ? 'pelo centro' : '— escolha —')}</option>${depsL.map((x) => `<option value="${esc(String(x.id))}"${v === String(x.id) && p.dep ? ' selected' : ''}>${esc(x.nome)}${!p.dep && v === String(x.id) ? ' (pelo centro)' : ''}</option>`).join('')}</select>`; };
      // centro escolhido no cadastro de centros do Integra (código + nome), como o MlSelectUnico (pedido do Marcelo, 18/12/2026)
      const btnCc = (p) => this.ccBotao(p.cc, pode ? `OrionNovoPessoalApp.escolherCc(this,{q:'${p.id}'})` : '');
      const cls = (p) => `${!this.depDe(p) ? 'is-alerta' : ''}${p.vaga && p.situacaoVaga === 'estudo' ? ' is-estudo' : ''}`;
      const chk = (p) => `<td class="is-cel" style="text-align:center"><input type="checkbox"${q.sel.has(p.id) ? ' checked' : ''} onchange="OrionNovoPessoalApp.marcarSel('${p.id}',this.checked)"></td>`;
      const acaoP = (p) => `<td class="is-acao"><button type="button" title="Painel da pessoa: mês a mês, movimentações e benefícios" onclick="OrionNovoPessoalApp.abrirPainel('${p.id}')">Abrir</button>${pode ? `<button type="button" title="Duplicar" onclick="OrionNovoPessoalApp.duplicar('${p.id}')">⧉</button><button type="button" class="is-x" title="Excluir" onclick="OrionNovoPessoalApp.excluir('${p.id}')"><span class="ico-lixeira" aria-hidden="true"></span></button>` : ''}</td>`;
      const corpoP = pess.map(({ p, i }) => {
        const d = this.depDe(p), c = calcs.get(p.id) || {};
        return `<tr class="${cls(p)}">${chk(p)}<td class="npq-nome" title="${esc(this.nomeVis(p, i))}" onclick="OrionNovoPessoalApp.abrirPainel('${p.id}')">${esc(this.nomeVis(p, i))}${selos(p)}</td>
          <td class="is-cel">${selReg(p)}</td><td class="is-cel">${btnCc(p)}</td><td class="is-cel" title="${esc(d ? d.nome + ' · ' + (d.diretoria || '') : 'Sem departamento')}">${selDep(p)}</td>
          <td class="is-cel">${inp(p, 'cargo', 'txt')}</td><td class="is-cel">${inp(p, 'admissao', 'data')}</td><td class="is-cel">${inp(p, 'salario', 'cent')}</td><td class="is-cel">${inp(p, 'bienio', 'cent')}</td><td class="is-cel">${inp(p, 'comissao', 'cent')}</td>
          <td class="is-cel">${selMes(p, 'entrada')}</td><td class="is-cel">${selMes(p, 'saida', '—')}</td><td class="is-right" title="${c.erro ? esc(c.erro) : ''}">${fmt(c.total)}</td>${acaoP(p)}</tr>`;
      }).join('');
      const dm = Number((P.dissidio || {}).mes) || 13, dp = Number((P.dissidio || {}).pct) || 0;
      const nomesP = q.pessoas.filter((p) => !p.vaga);
      const corpoV = vagas.map(({ p, i }) => {
        const d = this.depDe(p), c = calcs.get(p.id) || {};
        const corr = Number(p.entrada) >= dm && dp ? Math.round(Number(p.salario || 0) * (1 + dp / 100)) : 0;
        return `<tr class="${cls(p)}">${chk(p)}<td class="is-cel">${inp(p, 'cargo', 'txt', ' placeholder="cargo da vaga"')}${selos(p)}</td><td class="is-cel">${selReg(p)}</td><td class="is-cel">${btnCc(p)}</td><td class="is-cel">${selDep(p)}</td>
          <td class="is-cel">${inp(p, 'qtd', 'int')}</td><td class="is-cel">${inp(p, 'salario', 'cent')}</td><td class="is-right" title="Salário com o dissídio, quando a contratação é no mês do dissídio ou depois">${corr ? `${C().fmtReais(corr)}` : '–'}</td>
          <td class="is-cel">${selMes(p, 'entrada')}</td>
          <td class="is-cel"><select class="npe-in"${ro} onchange="OrionNovoPessoalApp.setQ('${p.id}','situacaoVaga',this.value,this)"><option value="aprovada"${p.situacaoVaga !== 'estudo' ? ' selected' : ''}>Aprovada</option><option value="estudo"${p.situacaoVaga === 'estudo' ? ' selected' : ''}>Em estudo</option></select></td>
          <td class="is-cel">${inp(p, 'motivo', 'txt', ' placeholder="obra nova, substituição…"')}</td>
          <td class="is-cel"><select class="npe-in"${ro} onchange="OrionNovoPessoalApp.setQ('${p.id}','substitui',this.value,this)"><option value="">—</option>${nomesP.map((x) => `<option value="${esc(x.id)}"${p.substitui === x.id ? ' selected' : ''}>${esc(this.nomeVis(x, q.pessoas.indexOf(x)))}</option>`).join('')}</select></td>
          <td class="is-right">${fmt(c.total)}</td>
          <td class="is-acao"><button type="button" onclick="OrionNovoPessoalApp.abrirPainel('${p.id}')">Abrir</button>${pode ? `<button type="button" title="Converter em pessoa (contratou)" onclick="OrionNovoPessoalApp.converter('${p.id}')">→ Pessoa</button><button type="button" title="Duplicar" onclick="OrionNovoPessoalApp.duplicar('${p.id}')">⧉</button><button type="button" class="is-x" title="Excluir" onclick="OrionNovoPessoalApp.excluir('${p.id}')"><span class="ico-lixeira" aria-hidden="true"></span></button>` : ''}</td></tr>`;
      }).join('');
      const ccsLista = Object.keys((this.D.cad && this.D.cad.nomesCc) || {}).map((cc) => `<option value="${esc(cc)}">${esc(this.nomeCc(cc))}</option>`).join('');
      const totP = pess.reduce((s, { p }) => s + ((calcs.get(p.id) || {}).total || 0), 0), totV = vagas.reduce((s, { p }) => s + ((calcs.get(p.id) || {}).total || 0), 0);
      const tabP = `<div class="npq-tit">Pessoas <span class="onc-mini" style="font-size:0.72rem;color:#64748b;font-weight:400">${pess.length} de ${nomesP.length} · clique no nome para o mês a mês e as movimentações</span></div>
        <div class="cc-scroll npq-scroll" style="max-height:52vh"><table class="cc-table npq-tab"><colgroup><col style="width:30px"><col style="width:200px"><col style="width:96px"><col style="width:220px"><col style="width:130px"><col style="width:130px"><col style="width:120px"><col style="width:100px"><col style="width:90px"><col style="width:90px"><col style="width:66px"><col style="width:66px"><col style="width:110px"><col style="width:128px"></colgroup>
        <thead><tr><th><input type="checkbox" title="Marcar as linhas da lista" onchange="OrionNovoPessoalApp.marcarTodos(this.checked,false)"></th><th>Nome</th><th>Regime</th><th>Centro</th><th>Departamento</th><th>Cargo</th><th>Admissão</th><th class="is-right">Salário</th><th class="is-right">Biênio</th><th class="is-right">Comissão</th><th>Entrada</th><th>Saída</th><th class="is-right">Custo do ano</th><th></th></tr></thead>
        <tbody>${corpoP || '<tr><td colspan="14" style="text-align:center;padding:24px;white-space:normal">Nenhuma pessoa na lista. Use "+ Pessoa", "Colar do Excel" ou "Importar planilha".</td></tr>'}</tbody>
        <tfoot><tr><td colspan="12">Total da lista</td><td class="is-right">${fmt(totP)}</td><td></td></tr></tfoot></table></div>`;
      const tabV = `<div class="npq-tit">Contratações previstas (vagas) <span class="onc-mini" style="font-size:0.72rem;color:#64748b;font-weight:400">salário em valores de hoje; o dissídio entra se a contratação for em ${MESES_L[dm - 1] || '–'} ou depois · em estudo não vai para as áreas</span></div>
        <div class="cc-scroll" style="max-height:34vh"><table class="cc-table npq-tab"><colgroup><col style="width:30px"><col style="width:200px"><col style="width:96px"><col style="width:220px"><col style="width:130px"><col style="width:56px"><col style="width:100px"><col style="width:100px"><col style="width:80px"><col style="width:100px"><col style="width:150px"><col style="width:140px"><col style="width:110px"><col style="width:190px"></colgroup>
        <thead><tr><th><input type="checkbox" onchange="OrionNovoPessoalApp.marcarTodos(this.checked,true)"></th><th>Cargo</th><th>Regime</th><th>Centro</th><th>Departamento</th><th class="is-right">Qtd</th><th class="is-right">Salário hoje</th><th class="is-right">Com dissídio</th><th>Contratação</th><th>Situação</th><th>Motivo</th><th>Substitui</th><th class="is-right">Custo do ano</th><th></th></tr></thead>
        <tbody>${corpoV || '<tr><td colspan="14" style="text-align:center;padding:20px;white-space:normal">Nenhuma vaga. Use "+ Vaga".</td></tr>'}</tbody>
        <tfoot><tr><td colspan="12">Total das vagas da lista</td><td class="is-right">${fmt(totV)}</td><td></td></tr></tfoot></table></div>`;
      const imp = this.D.q && this.D.q.itens && this.D.q.itens.importacao;
      return `${faltaP}${alerta}${cards}${filtros}${acoes}${tabP}${tabV}<datalist id="npq-ccs">${ccsLista}</datalist>
        <div class="onc-mini" style="margin-top:8px;font-size:0.72rem;color:#64748b">${imp ? `Última importação: ${esc(imp.arquivo || '')} por ${esc(imp.por || '')} em ${esc(A.dataHoraBr(imp.em))} (${imp.pessoas} linhas). ` : ''}${this.D.q && this.D.q.versao ? `Quadro gravado por ${esc(this.D.q.por || '–')}.` : ''}</div>`;
    },
    depoisQuadro() {
      const el = document.querySelector('.npq-scroll');
      if (el && this.qe) { el.scrollTop = this.qe.scroll || 0; el.addEventListener('scroll', () => { this.qe.scroll = el.scrollTop; }); }
    },
    marcarSel(id, on) { const s = this.q().sel; if (on) s.add(id); else s.delete(id); this.render(); },
    marcarTodos(on, vagas) { const s = this.q().sel; this.filtradas().filter(({ p }) => !!p.vaga === vagas).forEach(({ p }) => (on ? s.add(p.id) : s.delete(p.id))); this.render(); },

    /** Muda um campo de uma pessoa/vaga. */
    setQ(id, k, bruto, el) {
      const p = this.pessoa(id);
      if (!p || !this.pode()) return;
      let v = bruto;
      if (k === 'salario' || k === 'bienio' || k === 'comissao') {
        if (String(bruto).trim() === '') v = 0;
        else if (!C().numeroValido(bruto)) { if (el) { el.classList.add('is-erro'); el.value = p[k] ? C().fmtReais(p[k]) : ''; } return toast(`"${bruto}" não é um número. Ficou o valor anterior.`, 'error'); }
        else v = C().centavosDigitado(bruto);
        if (v < 0) { if (el) el.value = p[k] ? C().fmtReais(p[k]) : ''; return toast('Valor negativo não é aceito aqui.', 'error'); }
      } else if (k === 'entrada' || k === 'saida') v = Number(bruto) || (k === 'entrada' ? 1 : 0);
      else if (k === 'qtd') { v = Math.round(Number(String(bruto).replace(',', '.'))); if (!(v >= 1)) { if (el) el.value = p.qtd || 1; return toast('Quantidade: número inteiro a partir de 1.', 'error'); } }
      else v = String(bruto == null ? '' : bruto).trim();
      if (k === 'saida' && v && v < (Number(p.entrada) || 1)) { if (el) el.value = p.saida || ''; return toast('A saída não pode ser antes da entrada.', 'error'); }
      if (k === 'entrada' && p.saida && v > p.saida) { if (el) el.value = p.entrada; return toast('A entrada não pode ser depois da saída.', 'error'); }
      this.marcarQ();
      p[k] = v;
      this.render();
    },
    novaPessoa() {
      if (!this.pode()) return;
      this.marcarQ();
      const p = { id: novoId('p'), nome: 'Nova pessoa', regime: 'CLT', cc: '', cargo: '', admissao: '', salario: 0, bienio: 0, comissao: 0, entrada: 1, saida: 0, movs: [], beneficios: {}, eventos: {} };
      this.q().pessoas.unshift(p); this.q().f = { dir: '', dep: '', cc: '', reg: '', sit: '', busca: '' };
      this.render(); this.abrirPainel(p.id);
    },
    novaVaga() {
      if (!this.pode()) return;
      this.marcarQ();
      const p = { id: novoId('v'), vaga: true, nome: '', qtd: 1, situacaoVaga: 'aprovada', motivo: '', regime: 'CLT', cc: '', cargo: '', salario: 0, comissao: 0, entrada: 1, saida: 0, movs: [], beneficios: {}, eventos: {} };
      this.q().pessoas.push(p); this.q().f = { dir: '', dep: '', cc: '', reg: '', sit: '', busca: '' };
      this.render();
    },
    duplicar(id) {
      const p = this.pessoa(id); if (!p || !this.pode()) return;
      this.marcarQ();
      const n = Object.assign(clone(p), { id: novoId(p.vaga ? 'v' : 'p'), nome: p.vaga ? p.nome : (p.nome || '') + ' (cópia)' });
      const arr = this.q().pessoas; arr.splice(arr.indexOf(p) + 1, 0, n);
      this.render();
    },
    async excluir(id) {
      const p = this.pessoa(id); if (!p || !this.pode()) return;
      const nome = p.vaga ? 'a vaga ' + (p.cargo || '') : (p.nome || 'esta pessoa');
      if (!(await (window.MlJanela ? window.MlJanela.confirmar({ titulo: 'Excluir do quadro', texto: `Tirar ${nome} do quadro? (Ctrl+Z / Desfazer volta até gravar)`, botao: 'Excluir', perigo: true }) : window.confirm('Excluir?')))) return;
      this.marcarQ();
      const arr = this.q().pessoas; arr.splice(arr.indexOf(p), 1); this.q().sel.delete(id);
      this.render();
    },
    async converter(id) {
      const p = this.pessoa(id); if (!p || !p.vaga || !this.pode()) return;
      const nome = window.MlJanela ? await window.MlJanela.pedirTexto({ titulo: 'Converter vaga em pessoa', texto: `Vaga ${p.cargo || ''} (${p.qtd > 1 ? p.qtd + ' vagas: converte uma, as outras continuam' : '1 vaga'}). A pessoa entra no mês da vaga; a admissão é o dia 1 desse mês, mude no painel se precisar.`, rotulo: 'Nome', botao: 'Converter', obrigatorio: true }) : window.prompt('Nome');
      if (nome == null || !String(nome).trim()) return;
      this.marcarQ();
      const arr = this.q().pessoas;
      const n = Object.assign(clone(p), { id: novoId('p'), nome: String(nome).trim(), vaga: false, qtd: undefined, situacaoVaga: undefined, deVaga: { id: p.id, cargo: p.cargo, motivo: p.motivo || '', em: new Date().toISOString() }, admissao: `${this.ano()}-${String(p.entrada || 1).padStart(2, '0')}-01` });
      delete n.qtd; delete n.situacaoVaga; delete n.vaga;
      if (Number(p.qtd) > 1) p.qtd = Number(p.qtd) - 1; else arr.splice(arr.indexOf(p), 1);
      arr.push(n);
      this.render();
    },
    async salvarQ() {
      const q = this.q();
      if (!this.pode() || this.salvando || !q.sujo) return;
      const semCc = q.pessoas.filter((p) => !String(p.cc || '').trim());
      if (semCc.length) return toast(`${semCc.length} linha(s) sem centro de custo. Preencha antes de gravar.`, 'error');
      this.salvando = true; this.render();
      try {
        const it = Object.assign({}, (this.D.q && this.D.q.itens) || {});
        const agora = new Date().toISOString(), quem = window.OrionStore.usuario() || '';
        it.pessoas = q.pessoas;
        it.historico = (it.historico || []).concat([{ em: agora, por: quem, acao: 'salvar', pessoas: q.pessoas.filter((p) => !p.vaga).length, vagas: q.pessoas.filter((p) => p.vaga).length }]).slice(-200);
        await this.gravarQuadro(it, this.D.q ? this.D.q.versao : 0);
        q.sujo = false; q.undo = [];
        toast('Quadro de pessoas gravado.');
      } catch (e) { toast(e.message || String(e), 'error'); }
      this.salvando = false; this.render();
    },

    // ---------- janelas ----------
    janela(html, larg) {
      let ov = document.getElementById('npq-ov');
      if (!ov) { ov = document.createElement('div'); ov.id = 'npq-ov'; ov.className = 'modal-overlay onc-overlay'; ov.addEventListener('mousedown', (e) => { if (e.target === ov) this.fecharJanela(); }); document.body.appendChild(ov); }
      if (!document.getElementById('npq-css')) { const st = document.createElement('style'); st.id = 'npq-css'; st.textContent = CSS; document.head.appendChild(st); }
      ov.innerHTML = `<div class="modal-box onc-modal ${larg || 'is-larga'}" role="dialog" aria-modal="true">${html}</div>`;
      ov.style.display = 'flex'; ov.classList.add('active');
      if (window.lucide) window.lucide.createIcons();
    },
    fecharJanela() { const ov = document.getElementById('npq-ov'); if (ov) { ov.style.display = 'none'; ov.classList.remove('active'); ov.innerHTML = ''; } this.painelId = null; this.render(); },
    cabJanela(tit) { return `<div class="modal-header" style="display:flex;justify-content:space-between;align-items:center"><h3>${tit}</h3><button type="button" class="btn btn-fechar" onclick="OrionNovoPessoalApp.fecharJanela()">Fechar</button></div>`; },

    abrirPainel(id) { this.painelId = id; this.desenharPainel(); },
    desenharPainel() {
      const p = this.pessoa(this.painelId); if (!p) return this.fecharJanela();
      const P = this.premissa(), pode = this.pode(), ro = pode ? '' : ' disabled';
      const calc = M().calcularPessoa(p, P, this.ano());
      const comps = M().componentes(P).filter((c) => calc.meses.some((x) => x.comp[c.id]));
      const linha = (c) => { const v = calc.meses.map((x) => x.comp[c.id] || 0); return `<tr><td>${esc(c.nome)}</td>${v.map((x) => `<td class="is-right">${x ? C().fmtReais(x) : '–'}</td>`).join('')}<td class="is-right"><b>${C().fmtReais(v.reduce((s, x) => s + x, 0))}</b></td></tr>`; };
      const tot = calc.meses.map((x) => Object.values(x.comp).reduce((s, v) => s + v, 0));
      const det = (k, nome) => `<tr><td style="color:#64748b">${nome}</td>${calc.meses.map((x) => `<td class="is-right" style="color:#64748b">${x.det && x.det[k] ? C().fmtReais(Math.round(x.det[k] * 100)) : '–'}</td>`).join('')}<td></td></tr>`;
      const mm = `<div class="cc-scroll" style="max-height:44vh"><table class="cc-table npq-mm"><colgroup><col style="width:210px">${MESES.map(() => '<col style="width:86px">').join('')}<col style="width:100px"></colgroup>
        <thead><tr><th>Componente</th>${MESES.map((m) => `<th class="is-right">${m}</th>`).join('')}<th class="is-right">Ano</th></tr></thead>
        <tbody>${p.regime !== 'PJ' ? det('bruto', 'Bruto (informativo)') + (p.regime === 'CLT' ? det('abono', 'Abono de permanência (informativo)') : '') + det('colab', 'INSS colaborador (informativo)') + (p.regime === 'CLT' ? det('ir', 'IR retido (informativo)') : '') + det('empresa', 'INSS empresa (informativo)') : ''}${comps.map(linha).join('')}<tr class="is-tot"><td>Custo total</td>${tot.map((v) => `<td class="is-right">${v ? C().fmtReais(v) : '–'}</td>`).join('')}<td class="is-right">${C().fmtReais(calc.total)}</td></tr></tbody></table></div>`;
      const campo = (rot, k, tipo, ajuda) => {
        const v = p[k];
        const txt = tipo === 'cent' ? (v ? C().fmtReais(v) : '') : (v == null ? '' : v);
        return `<label class="npe-l">${rot}<input${ro}${tipo === 'data' ? ' type="date"' : ''} class="${tipo === 'cent' ? 'is-num' : ''}" value="${esc(txt)}" onchange="OrionNovoPessoalApp.setPainel('${k}','${tipo}',this.value,this)">${ajuda ? `<small>${ajuda}</small>` : ''}</label>`;
      };
      const benef = (P.beneficios || []).map((b) => {
        const ov = (p.beneficios || {})[b.id];
        const padrao = (b.regimes || []).indexOf(p.regime) >= 0 ? (b.tipo === 'pct' ? `${A.pctTxt(b.antes)}% do salário` : `${b.antes != null ? C().fmtReais(b.antes) : '–'}${b.depois != null ? ' → ' + C().fmtReais(b.depois) : ''}`) : 'não recebe';
        const val = ov ? (ov.v != null ? C().fmtReais(ov.v) : `${C().fmtReais(ov.antes || 0)} → ${C().fmtReais(ov.depois != null ? ov.depois : ov.antes || 0)}`) : '';
        return `<tr><td>${esc(b.nome)}</td><td>${esc(padrao)}</td><td class="is-cel"><input class="npe-in is-num"${ro} placeholder="padrão" value="${esc(val)}" title="Valor próprio da pessoa. Um valor (vale o ano todo) ou 'antes → depois' do reajuste. Vazio = padrão; 0 = não recebe." onchange="OrionNovoPessoalApp.setBenef('${b.id}',this.value,this)"></td></tr>`;
      }).join('');
      const movs = (p.movs || []).map((x, i) => `<div class="npq-mov"><select class="npe-in"${ro} onchange="OrionNovoPessoalApp.setMov(${i},'tipo',this.value)">${Object.entries(MOVS).map(([k, t]) => `<option value="${k}"${x.tipo === k ? ' selected' : ''}>${t}</option>`).join('')}</select>
        <select class="npe-in"${ro} onchange="OrionNovoPessoalApp.setMov(${i},'mes',this.value)">${MESES_L.map((m, j) => `<option value="${j + 1}"${Number(x.mes) === j + 1 ? ' selected' : ''}>a partir de ${m}</option>`).join('')}</select>
        ${x.tipo === 'merito' ? `<input class="npe-in is-num"${ro} placeholder="%" value="${esc(x.pct != null ? A.pctTxt(x.pct) + '%' : '')}" onchange="OrionNovoPessoalApp.setMov(${i},'pct',this.value)"><input class="npe-in is-num"${ro} placeholder="ou R$" value="${esc(x.valor ? C().fmtReais(x.valor) : '')}" onchange="OrionNovoPessoalApp.setMov(${i},'valor',this.value)">`
          : x.tipo === 'promocao' ? `<input class="npe-in"${ro} placeholder="novo cargo" value="${esc(x.cargo || '')}" onchange="OrionNovoPessoalApp.setMov(${i},'cargo',this.value)"><input class="npe-in is-num"${ro} placeholder="novo salário" value="${esc(x.salario ? C().fmtReais(x.salario) : '')}" onchange="OrionNovoPessoalApp.setMov(${i},'salario',this.value)">`
          : x.tipo === 'salario' ? `<input class="npe-in is-num"${ro} placeholder="salário" value="${esc(x.salario ? C().fmtReais(x.salario) : '')}" onchange="OrionNovoPessoalApp.setMov(${i},'salario',this.value)"><span class="onc-mini" style="font-size:0.7rem;color:#64748b">${esc(x.obs || '')}</span>`
          : x.tipo === 'transferencia' ? `${this.ccBotao(x.cc, pode ? `OrionNovoPessoalApp.escolherCc(this,{mov:${i}})` : '')}<span></span>`
          : `<input class="npe-in is-num"${ro} placeholder="fator" value="${esc(x.fator != null ? A.pctTxt(x.fator) : '')}" onchange="OrionNovoPessoalApp.setMov(${i},'fator',this.value)"><span></span>`}
        ${pode ? `<button type="button" class="btn btn-outline" style="height:30px;padding:0 8px" onclick="OrionNovoPessoalApp.tirarMov(${i})" title="Excluir"><span class="ico-lixeira" aria-hidden="true"></span></button>` : ''}</div>`).join('');
      const d = this.depDe(p);
      const i = this.q().pessoas.indexOf(p);
      const html = `${this.cabJanela(`${esc(p.vaga ? 'Vaga · ' + (p.cargo || '') : this.nomeVis(p, i))} <span class="onc-mini" style="font-size:0.78rem;color:#64748b;font-weight:400">${esc(REG[p.regime] || p.regime)} · ${esc(p.cc)} ${esc(this.nomeCc(p.cc))} · ${esc(d ? d.nome + ' · ' + (d.diretoria || '') : 'sem departamento')}</span>${this.ehRee(p) ? ' ' + this.seloRee(p.cc) : ''}`)}
        <div class="onc-corpo">
          <div class="npe-grid">${!p.vaga ? campo('Nome', 'nome', 'txt') : campo('Cargo da vaga', 'cargo', 'txt')}${!p.vaga ? campo('Cargo', 'cargo', 'txt') : ''}<label class="npe-l">Centro de custo${this.ccBotao(p.cc, pode ? "OrionNovoPessoalApp.escolherCc(this,{painel:1})" : '', true)}</label>
            <label class="npe-l">Departamento<select${ro} onchange="OrionNovoPessoalApp.setPainel('dep','txt',this.value,this)"><option value="">${d && !p.dep ? 'pelo centro (' + esc(d.nome) + ')' : '— escolha —'}</option>${this.depsAtivos().slice().sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR')).map((x) => `<option value="${esc(String(x.id))}"${p.dep && String(p.dep) === String(x.id) ? ' selected' : ''}>${esc(x.nome)}</option>`).join('')}</select><small>Só organiza o Detalhado; a folha vai para Pessoas</small></label>
            ${!p.vaga ? campo('Admissão', 'admissao', 'data', p.regime === 'CLT' ? `Abono: ${p.bienio ? 'não recebe (tem biênio)' : (calc.meses.find((x) => x.det && x.det.anos != null) || { det: {} }).det.anos + ' ano(s) de casa em jan'}` : '') : ''}
            ${campo(p.vaga ? 'Salário (valores de hoje)' : 'Salário (antes do dissídio)', 'salario', 'cent')}${!p.vaga ? campo('Biênio (R$ fixo)', 'bienio', 'cent', 'Só quem já tem; sem abono') : ''}${campo('Comissão (R$/mês)', 'comissao', 'cent')}
            ${p.regime === 'DIR' ? campo('Fator do pró-labore', 'fatorProlabore', 'num', 'Pró-labore = mínimo de SP × fator (padrão 1)') : ''}
            ${campo('Observação', 'obs', 'txt')}</div>
          <div class="npe-bloco"><h4>Mérito com encargos (reserva mensal, como a planilha)</h4><div class="npe-grid">
            <label class="npe-l">A partir de<select${ro} onchange="OrionNovoPessoalApp.setMerito('mes',this.value)"><option value="">sem mérito</option>${MESES_L.map((m, j) => `<option value="${j + 1}"${p.merito && Number(p.merito.mes) === j + 1 ? ' selected' : ''}>${m}</option>`).join('')}</select></label>
            <label class="npe-l">Valor por mês (R$, já com encargos)<input${ro} class="is-num" value="${esc(p.merito && p.merito.valor ? C().fmtReais(p.merito.valor) : '')}" onchange="OrionNovoPessoalApp.setMerito('valor',this.value,this)"><small>Também entra no 13º, proporcional aos meses.</small></label>
            <label class="npe-l">Seguro de vida próprio (R$/mês)<input${ro} class="is-num" placeholder="padrão do regime" value="${esc(p.seguro && p.seguro.v != null ? C().fmtReais(p.seguro.v) : '')}" onchange="OrionNovoPessoalApp.setPainel('seguro','seguro',this.value,this)"></label></div></div>
          <div class="npe-bloco"><h4>Movimentações a partir de um mês</h4>${movs || '<p class="npe-exp">Nenhuma. Desligamento: use o mês de saída na grade.</p>'}${pode ? `<button type="button" class="btn btn-outline" style="height:34px" onclick="OrionNovoPessoalApp.novaMov()">+ Movimentação</button>` : ''}</div>
          <div class="npe-bloco"><h4>Benefícios próprios</h4><div class="cc-scroll" style="max-height:none"><table class="cc-table npe-tab"><colgroup><col style="width:220px"><col style="width:220px"><col></colgroup><thead><tr><th>Benefício</th><th>Padrão do regime</th><th>Valor da pessoa</th></tr></thead><tbody>${benef}</tbody></table></div></div>
          <div class="npe-bloco"><h4>Mês a mês</h4>${mm}<p class="onc-mini" style="font-size:0.72rem;color:#64748b;margin:6px 0 0">Salários = líquido (bruto − INSS do colaborador − IR); INSS = colaborador + empresa. ${calc.info && calc.info.avos ? `13º: ${calc.info.avos}/12 avos.` : ''}</p></div>
        </div>`;
      this.janela(html, 'is-larga');
    },
    /** Botão que mostra o centro como "70121 · NOME" e abre a lista do cadastro. */
    ccBotao(cc, onclick, alto) {
      const nome = cc ? this.nomeCc(cc) : '';
      return `<button type="button" class="npe-in npq-ccb${alto ? ' is-alto' : ''}"${onclick ? ` onclick="${onclick}"` : ' disabled'} title="${esc(cc ? cc + ' · ' + nome : 'Escolher o centro de custo')}">${cc ? `<span class="ml-sel-id">${esc(cc)}</span> ${esc(nome || '(fora do cadastro)')}` : '<span style="color:#94a3b8">escolher centro…</span>'}</button>`;
    },
    /** Lista dos centros do cadastro do Integra, aberta por cima da tela (não é cortada pela tabela). alvo: {q:id} | {painel:1} | {mov:i} | {obra:i} (centro da SPE de um centro reembolsável). */
    escolherCc(el, alvo) {
      if (!this.pode()) return;
      if (window.MlSelectUnico) window.MlSelectUnico.estilo();
      const ant = document.getElementById('npq-ccpick'); if (ant) ant.remove();
      const todos = Object.keys((this.D.cad && this.D.cad.nomesCc) || {}).sort((a, b) => Number(a) - Number(b) || a.localeCompare(b)).map((cc) => ({ cc, nome: this.nomeCc(cc) }))
        .filter((x) => alvo.obra == null || this.centroDeOutraEmpresa(alvo.obra, x.cc));
      const r = el.getBoundingClientRect();
      const box = document.createElement('div');
      box.id = 'npq-ccpick';
      box.style.cssText = `position:fixed;left:${Math.min(r.left, window.innerWidth - 480)}px;top:${r.bottom + 4 + 330 > window.innerHeight ? Math.max(8, r.top - 334) : r.bottom + 4}px;width:470px;z-index:3000;background:#fff;border:1px solid #e2e8f0;border-radius:8px;box-shadow:0 10px 24px rgba(15,23,42,.18);padding:8px`;
      box.innerHTML = `<input type="search" placeholder="código ou nome do centro" style="width:100%;height:36px;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:8px;padding:0 10px;margin-bottom:6px"><div class="npq-ccl" style="max-height:270px;overflow:auto"></div>`;
      document.body.appendChild(box);
      const inp = box.querySelector('input'), lista = box.querySelector('.npq-ccl');
      const nrm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      const pintar = () => {
        const q = nrm(inp.value).trim();
        const l = todos.filter((x) => !q || nrm(x.cc + ' ' + x.nome).indexOf(q) >= 0).slice(0, 200);
        lista.innerHTML = l.length ? l.map((x) => `<div class="ml-sel-item" data-cc="${esc(x.cc)}"><span class="ml-sel-id">${esc(x.cc)}</span><span class="ml-sel-nome">${esc(x.nome)}</span></div>`).join('') : '<div class="ml-sel-vazio">Nenhum centro com esse texto.</div>';
      };
      const fechar = () => { box.remove(); document.removeEventListener('mousedown', fora, true); };
      const fora = (ev) => { if (!box.contains(ev.target)) fechar(); };
      lista.addEventListener('click', (ev) => {
        const it = ev.target.closest('[data-cc]'); if (!it) return;
        const cc = it.getAttribute('data-cc'); fechar();
        if (alvo.q) this.setQ(alvo.q, 'cc', cc);
        else if (alvo.painel) this.setPainel('cc', 'txt', cc);
        else if (alvo.mov != null) this.setMov(alvo.mov, 'cc', cc);
        else if (alvo.obra != null) this.setObraRee(alvo.obra, cc);
      });
      inp.addEventListener('input', pintar);
      inp.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') fechar(); if (ev.key === 'Enter') { const f = lista.querySelector('[data-cc]'); if (f) f.click(); } });
      setTimeout(() => document.addEventListener('mousedown', fora, true), 0);
      pintar(); inp.focus();
    },
    setPainel(k, tipo, bruto, el) {
      const p = this.pessoa(this.painelId); if (!p || !this.pode()) return;
      let v = bruto;
      if (tipo === 'cent' || tipo === 'seguro') {
        if (String(bruto).trim() === '') v = tipo === 'seguro' ? null : 0;
        else if (!C().numeroValido(bruto)) { if (el) el.classList.add('is-erro'); return toast(`"${bruto}" não é um número.`, 'error'); }
        else v = C().centavosDigitado(bruto);
      } else if (tipo === 'num') { v = A.pctNum(bruto); if (Number.isNaN(v)) return toast(`"${bruto}" não é um número.`, 'error'); }
      else v = String(bruto || '').trim();
      this.marcarQ();
      if (tipo === 'seguro') { if (v == null) delete p.seguro; else p.seguro = { tipo: 'valor', v }; }
      else p[k] = v;
      this.desenharPainel();
    },
    setMerito(k, bruto, el) {
      const p = this.pessoa(this.painelId); if (!p || !this.pode()) return;
      this.marcarQ();
      p.merito = p.merito || { mes: 1, valor: 0 };
      if (k === 'mes') { if (!bruto) delete p.merito; else p.merito.mes = Number(bruto); }
      else { if (String(bruto).trim() && !C().numeroValido(bruto)) { if (el) el.classList.add('is-erro'); return toast(`"${bruto}" não é um número.`, 'error'); } p.merito.valor = String(bruto).trim() ? C().centavosDigitado(bruto) : 0; if (!p.merito.mes) p.merito.mes = 1; }
      this.desenharPainel();
    },
    setBenef(id, bruto, el) {
      const p = this.pessoa(this.painelId); if (!p || !this.pode()) return;
      const t = String(bruto || '').trim();
      p.beneficios = p.beneficios || {};
      this.marcarQ();
      if (!t) delete p.beneficios[id];
      else {
        const partes = t.split(/→|->|\//).map((x) => x.trim()).filter(Boolean);
        if (partes.some((x) => !C().numeroValido(x))) { if (el) el.classList.add('is-erro'); return toast(`"${bruto}" não é um número.`, 'error'); }
        p.beneficios[id] = partes.length > 1 ? { antes: C().centavosDigitado(partes[0]), depois: C().centavosDigitado(partes[1]) } : { v: C().centavosDigitado(partes[0]) };
      }
      this.desenharPainel();
    },
    novaMov() { const p = this.pessoa(this.painelId); if (!p) return; this.marcarQ(); p.movs = (p.movs || []).concat([{ tipo: 'merito', mes: Math.max(1, Number(p.entrada) || 1), pct: null, valor: 0 }]); this.desenharPainel(); },
    tirarMov(i) { const p = this.pessoa(this.painelId); if (!p) return; this.marcarQ(); p.movs.splice(i, 1); this.desenharPainel(); },
    setMov(i, k, bruto) {
      const p = this.pessoa(this.painelId); if (!p || !this.pode()) return;
      const x = p.movs[i]; let v = bruto;
      if (k === 'valor' || k === 'salario') { if (String(bruto).trim() && !C().numeroValido(bruto)) return toast(`"${bruto}" não é um número.`, 'error'); v = String(bruto).trim() ? C().centavosDigitado(bruto) : 0; }
      else if (k === 'pct' || k === 'fator') { v = A.pctNum(bruto); if (Number.isNaN(v)) return toast(`"${bruto}" não é um número.`, 'error'); }
      else if (k === 'mes') v = Number(bruto);
      else v = String(bruto || '').trim();
      this.marcarQ();
      x[k] = v;
      if (k === 'pct' && v != null) x.valor = 0;
      if (k === 'valor' && v) x.pct = null;
      this.desenharPainel();
    },

    // ---------- aplicar aos selecionados ----------
    abrirMassa() {
      const n = [...this.q().sel].filter((id) => this.pessoa(id)).length;
      if (!n) return;
      this.massa = { tipo: 'merito', mes: 1, valor: '' };
      this.desenharMassa(n);
    },
    desenharMassa(n) {
      const m = this.massa;
      const html = `${this.cabJanela(`Aplicar a ${n} linha(s) selecionada(s)`)}<div class="onc-corpo"><div class="npe-grid">
        <label class="npe-l">O quê<select onchange="OrionNovoPessoalApp.massa.tipo=this.value;OrionNovoPessoalApp.desenharMassa(${n})">
          <option value="merito"${m.tipo === 'merito' ? ' selected' : ''}>Mérito em % do salário</option><option value="meritoR"${m.tipo === 'meritoR' ? ' selected' : ''}>Mérito em R$ no salário</option>
          <option value="transferencia"${m.tipo === 'transferencia' ? ' selected' : ''}>Transferência de centro</option><option value="saida"${m.tipo === 'saida' ? ' selected' : ''}>Desligamento (mês de saída)</option>
          <option value="meritoEnc"${m.tipo === 'meritoEnc' ? ' selected' : ''}>Mérito com encargos (R$/mês)</option></select></label>
        <label class="npe-l">${m.tipo === 'saida' ? 'Último mês' : 'A partir de'}<select onchange="OrionNovoPessoalApp.massa.mes=Number(this.value)">${MESES_L.map((x, j) => `<option value="${j + 1}"${m.mes === j + 1 ? ' selected' : ''}>${x}</option>`).join('')}</select></label>
        ${m.tipo !== 'saida' ? `<label class="npe-l">${m.tipo === 'merito' ? '%' : m.tipo === 'transferencia' ? 'Novo centro' : 'R$'}<input${m.tipo === 'transferencia' ? ' list="npq-ccs"' : ''} value="${esc(m.valor)}" onchange="OrionNovoPessoalApp.massa.valor=this.value"></label>` : ''}</div>
        <p class="npe-exp">Vira uma movimentação de cada pessoa (dá para ver e tirar no painel dela). Desfazer volta tudo de uma vez.</p></div>
        <div style="display:flex;justify-content:flex-end;gap:8px;padding:10px 22px 16px"><button type="button" class="btn btn-outline" style="height:40px" onclick="OrionNovoPessoalApp.fecharJanela()">Cancelar</button><button type="button" class="btn btn-primary" style="height:40px" onclick="OrionNovoPessoalApp.aplicarMassa()">Aplicar</button></div>`;
      this.janela(html, 'is-estreita');
    },
    aplicarMassa() {
      const m = this.massa, ids = [...this.q().sel].filter((id) => this.pessoa(id));
      let val = null;
      if (m.tipo === 'merito') { val = A.pctNum(m.valor); if (val == null || Number.isNaN(val)) return toast('Informe o % do mérito.', 'error'); }
      if (m.tipo === 'meritoR' || m.tipo === 'meritoEnc') { if (!C().numeroValido(m.valor)) return toast('Informe o valor em R$.', 'error'); val = C().centavosDigitado(m.valor); }
      if (m.tipo === 'transferencia') { val = String(m.valor || '').trim(); if (!val) return toast('Informe o centro de custo.', 'error'); }
      this.marcarQ();
      ids.forEach((id) => {
        const p = this.pessoa(id);
        if (m.tipo === 'merito') p.movs = (p.movs || []).concat([{ tipo: 'merito', mes: m.mes, pct: val, valor: 0, origem: 'massa' }]);
        if (m.tipo === 'meritoR') p.movs = (p.movs || []).concat([{ tipo: 'merito', mes: m.mes, pct: null, valor: val, origem: 'massa' }]);
        if (m.tipo === 'transferencia') p.movs = (p.movs || []).concat([{ tipo: 'transferencia', mes: m.mes, cc: val, origem: 'massa' }]);
        if (m.tipo === 'meritoEnc') p.merito = { mes: m.mes, valor: val };
        if (m.tipo === 'saida' && m.mes >= (Number(p.entrada) || 1)) p.saida = m.mes;
      });
      toast(`Aplicado em ${ids.length} linha(s). Grave o quadro para ficar.`);
      this.fecharJanela();
    },

    // ---------- colar do Excel ----------
    abrirColar() {
      const html = `${this.cabJanela('Colar do Excel')}<div class="onc-corpo"><p class="npe-exp">Copie do Excel as colunas, nesta ordem: <b>Nome · Regime (CLT, PJ, DIR, Estagiário) · Centro · Cargo · Admissão (dd/mm/aaaa) · Salário · Entrada (mês 1–12) · Saída (mês 1–12 ou vazio)</b>. Quem já está no quadro com o mesmo nome e centro é atualizado; os outros entram como pessoas novas.</p>
        <textarea id="npq-colar" style="width:100%;height:240px;box-sizing:border-box;font-family:monospace;font-size:0.78rem;border:1px solid #cbd5e1;border-radius:8px;padding:8px"></textarea></div>
        <div style="display:flex;justify-content:flex-end;gap:8px;padding:10px 22px 16px"><button type="button" class="btn btn-outline" style="height:40px" onclick="OrionNovoPessoalApp.fecharJanela()">Cancelar</button><button type="button" class="btn btn-primary" style="height:40px" onclick="OrionNovoPessoalApp.aplicarColar()">Incluir</button></div>`;
      this.janela(html, '');
    },
    aplicarColar() {
      const txt = (document.getElementById('npq-colar') || {}).value || '';
      const linhas = txt.split(/\r?\n/).map((l) => l.split('\t')).filter((c) => c.length > 1 && String(c[0]).trim());
      if (!linhas.length) return toast('Nada para incluir: cole linhas com as colunas separadas por tabulação (copiadas do Excel).', 'error');
      const erros = [], novos = [];
      const REGM = { clt: 'CLT', pj: 'PJ', dir: 'DIR', diretoria: 'DIR', estagiario: 'EST', est: 'EST' };
      linhas.forEach((c, i) => {
        const [nome, reg, cc, cargo, adm, sal, ent, sai] = c.map((x) => String(x == null ? '' : x).trim());
        const r = REGM[norm(reg)];
        if (!r) return erros.push(`linha ${i + 1}: regime "${reg}"`);
        if (sal && !C().numeroValido(sal)) return erros.push(`linha ${i + 1}: salário "${sal}"`);
        const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(adm);
        novos.push({ nome, regime: r, cc, cargo, admissao: m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : (/^\d{4}-\d{2}-\d{2}$/.test(adm) ? adm : ''), salario: sal ? C().centavosDigitado(sal) : 0, entrada: Math.min(12, Math.max(1, Number(ent) || 1)), saida: Number(sai) >= 1 && Number(sai) <= 12 ? Number(sai) : 0 });
      });
      if (erros.length) return toast('Não incluí nada. Corrija: ' + erros.slice(0, 5).join('; '), 'error');
      this.marcarQ();
      let at = 0, nv = 0;
      novos.forEach((n) => {
        const p = this.q().pessoas.find((x) => !x.vaga && norm(x.nome) === norm(n.nome) && String(x.cc) === String(n.cc));
        if (p) { Object.assign(p, n); at++; } else { this.q().pessoas.push(Object.assign({ id: novoId('p'), bienio: 0, comissao: 0, movs: [], beneficios: {}, eventos: {} }, n)); nv++; }
      });
      toast(`${nv} pessoa(s) nova(s) e ${at} atualizada(s). Grave o quadro para ficar.`);
      this.fecharJanela();
    },

    // ---------- importar a planilha de Pessoas ----------
    escolherArquivo() { const el = document.getElementById('npq-arq'); if (el) el.click(); },
    async importar(arq) {
      if (!arq || !this.pode()) return;
      if (!window.XLSX) return toast('O leitor de Excel não carregou. Recarregue a página.', 'error');
      try {
        const buf = await arq.arrayBuffer();
        const wb = window.XLSX.read(buf, { type: 'array', cellDates: true });
        const nomeAba = wb.SheetNames.find((n) => norm(n) === 'base de dados') || wb.SheetNames.find((n) => { const m = window.XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, blankrows: false }); return (m[0] || []).some((h) => norm(h) === 'nome'); });
        if (!nomeAba) return toast('Não achei a aba "Base de dados" (nem uma aba com a coluna Nome).', 'error');
        const matriz = window.XLSX.utils.sheet_to_json(wb.Sheets[nomeAba], { header: 1, raw: true, blankrows: false });
        const P = this.premissaGravada();
        const imp = M().importarBase(matriz, P);
        imp.arquivo = arq.name; imp.aba = nomeAba;
        imp.pessoas.forEach((p) => { p.dep = this.depPorNome(p.departamentoPlanilha, p.cc); });
        imp.check2 = M().conferirImportacao(imp, P, this.ano());
        this.imp = imp; this.impModo = 'substituir';
        this.desenharImport();
      } catch (e) { toast('Não consegui ler a planilha: ' + (e.message || e), 'error'); }
    },
    desenharImport() {
      const imp = this.imp, P = this.premissaGravada();
      const atuais = this.q().pessoas;
      const novas = imp.pessoas.filter((p) => !this.achar(atuais, p)).length;
      const iguais = imp.pessoas.length - novas;
      const sairiam = atuais.filter((p) => !this.achar(imp.pessoas, p)).length;
      const prob = [];
      imp.pessoas.forEach((p) => {
        const d = this.depDe(p);
        if (!d) prob.push(`${p.nome}: departamento "${p.departamentoPlanilha || ''}" não está no cadastro de Departamentos (escolha na grade)`);
        else if (d.ccs && (d.ccs || []).map(String).indexOf(String(p.cc)) < 0) prob.push(`${p.nome}: o centro ${p.cc} não está no departamento "${d.nome}" do cadastro`);
      });
      const porP = new Map();
      imp.check2.forEach((x) => { const a = porP.get(x.id) || { nome: x.nome, pl: 0, it: 0 }; a.pl += x.planilha; a.it += x.integra; porP.set(x.id, a); });
      const tPl = [...porP.values()].reduce((s, x) => s + x.pl, 0), tIt = [...porP.values()].reduce((s, x) => s + x.it, 0);
      const linhas = [...porP.entries()].map(([id, x]) => { const p = imp.pessoas.find((y) => y.id === id) || {}; const d = x.it - x.pl; return `<tr><td>${esc(this.veNomes() ? x.nome : 'Pessoa')}${this.ehRee(p) ? ' ' + this.seloRee(p.cc) : ''}</td><td>${esc(REG[p.regime] || '')}</td><td>${esc(p.cc)}</td><td class="is-right">${C().fmtReais(x.pl)}</td><td class="is-right">${C().fmtReais(x.it)}</td><td class="is-right ${Math.abs(d) > 100 ? 'is-dif' : ''}">${C().fmtReais(d)}</td></tr>`; }).join('');
      const falta = M().faltas(P);
      const html = `${this.cabJanela(`Importar a planilha de Pessoas · ${esc(imp.arquivo)} (aba ${esc(imp.aba)})`)}<div class="onc-corpo">
        ${imp.faltam && imp.faltam.length ? `<div class="onc-aviso is-erro">${esc(imp.avisos.join(' '))}</div>` : `
        ${falta.length ? `<div class="npe-falta"><b>A premissa gravada está incompleta</b> (${esc(falta.join(' · '))}): o check abaixo sai com diferença. Grave as premissas antes para conferir.</div>` : ''}
        <div class="npq-cards" style="grid-template-columns:repeat(4,minmax(0,1fr))"><div class="npq-card"><h5>Linhas na planilha</h5><b>${imp.pessoas.length}</b><span>${imp.pessoas.filter((p) => p.vaga).length} vagas ("Aumento de quadro")</span></div>
          <div class="npq-card"><h5>Novas no quadro</h5><b>${novas}</b><span>${iguais} já estão (mesmo nome e centro)</span></div>
          <div class="npq-card"><h5>Custo total da planilha</h5><b>R$ ${fmtMil(tPl)} mil</b><span>coluna "Custo Total"</span></div>
          <div class="npq-card"><h5>Calculado pelo Integra</h5><b>R$ ${fmtMil(tIt)} mil</b><span>diferença ${C().fmtReais(tIt - tPl)}</span></div></div>
        ${imp.avisos.length ? `<div class="onc-aviso is-erro">${imp.avisos.map(esc).join('<br>')}</div>` : ''}
        ${prob.length ? `<div class="npq-alerta" style="display:block"><b>Para conferir (${prob.length}):</b><br>${prob.slice(0, 12).map(esc).join('<br>')}${prob.length > 12 ? '<br>…' : ''}</div>` : ''}
        <div class="npe-bloco"><h4>Check: planilha × Integra (por pessoa, no ano)</h4><p class="npe-exp">Diferenças que vêm das regras combinadas, e não de erro: o abono de permanência não tem encargos no Integra (a planilha cobra INSS da empresa e FGTS sobre ele); o INSS e o IR retidos do 13º entram no custo do Integra (a planilha só soma o 13º líquido); o 13º do mérito com encargos é proporcional aos meses. O resto é arredondamento.</p>
          <div class="cc-scroll" style="max-height:34vh"><table class="cc-table npq-check"><colgroup><col><col style="width:90px"><col style="width:80px"><col style="width:130px"><col style="width:130px"><col style="width:120px"></colgroup>
          <thead><tr><th>Pessoa</th><th>Regime</th><th>Centro</th><th class="is-right">Planilha</th><th class="is-right">Integra</th><th class="is-right">Diferença</th></tr></thead><tbody>${linhas}</tbody>
          <tfoot><tr><td colspan="3">Total</td><td class="is-right">${C().fmtReais(tPl)}</td><td class="is-right">${C().fmtReais(tIt)}</td><td class="is-right">${C().fmtReais(tIt - tPl)}</td></tr></tfoot></table></div></div>
        <div class="npe-bloco"><h4>Como entrar no quadro</h4>
          <label style="display:block;margin-bottom:6px;font-size:0.82rem"><input type="radio" name="npq-modo"${this.impModo === 'substituir' ? ' checked' : ''} onchange="OrionNovoPessoalApp.impModo='substituir'"> <b>Substituir o quadro</b> pela planilha (${sairiam} linha(s) que não estão na planilha saem)</label>
          <label style="display:block;font-size:0.82rem"><input type="radio" name="npq-modo"${this.impModo === 'juntar' ? ' checked' : ''} onchange="OrionNovoPessoalApp.impModo='juntar'"> <b>Juntar</b>: atualiza quem tem o mesmo nome e centro e inclui os novos (ninguém sai)</label></div>`}
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;padding:10px 22px 16px"><button type="button" class="btn btn-outline" style="height:40px" onclick="OrionNovoPessoalApp.fecharJanela()">Cancelar</button>${imp.pessoas.length ? `<button type="button" class="btn btn-primary" style="height:40px" onclick="OrionNovoPessoalApp.aplicarImport()">Levar para o quadro</button>` : ''}</div>`;
      this.janela(html, 'is-larga');
    },
    /** Mesma pessoa: mesmo id ou mesmo nome e centro (vaga: mesmo cargo e centro). */
    achar(lista, n) { return lista.find((p) => p.id === n.id || (!!p.vaga === !!n.vaga && String(p.cc) === String(n.cc) && norm(p.vaga ? p.cargo || p.nome : p.nome) === norm(n.vaga ? n.cargo || n.nome : n.nome))) || null; },
    aplicarImport() {
      const imp = this.imp; if (!imp) return;
      this.marcarQ();
      const q = this.q();
      if (this.impModo === 'substituir') q.pessoas = clone(imp.pessoas);
      else { imp.pessoas.forEach((n) => { const a = this.achar(q.pessoas, n); if (a) Object.assign(a, clone(n), { id: a.id }); else q.pessoas.push(clone(n)); }); }
      const it = (this.D.q && this.D.q.itens) || (this.D.q = { itens: { pessoas: [] }, versao: 0 }).itens;
      it.importacao = { em: new Date().toISOString(), por: window.OrionStore.usuario(), arquivo: imp.arquivo, pessoas: imp.pessoas.length, modo: this.impModo, avisos: imp.avisos };
      this.imp = null;
      toast('Planilha levada para o quadro. Confira e clique em Salvar quadro.');
      this.fecharJanela();
    },

    // ---------- exportar no formato da "Base de dados" ----------
    exportar() {
      if (!window.XLSX) return toast('O gerador de Excel não carregou. Recarregue a página.', 'error');
      const P = this.premissa(), ano = this.ano();
      const cols = ['Nome ', 'Departamento', 'Centro de custo', 'Diretoria', 'Regime', 'Data de Admissão', 'Tempo de casa', 'Salário', 'Biênio', 'Abono permanencia', 'Comissão', 'Salários/Remunerações', 'Salário Diretoria', 'Salário Liquido', 'Contratos Pessoas Jurídicas', 'Pro-labore', 'FGTS', 'INSS mensal funcionário', 'INSS', 'IRRF s/ Folha', '1/3 Férias', 'Seguro de Vida'];
      const benefs = (P.beneficios || []).map((b) => b.nome), evs = (P.eventos || []).map((e) => e.nome);
      const todas = cols.concat(benefs, evs, ['PLR', 'Mês', 'Adiantamento 13º', '13º', 'Méritos com Encargos ', 'Custo Total', 'Situação', 'Reembolsável']);
      const aoa = [todas];
      const r = (c) => (c ? Math.round(c) / 100 : 0);
      const ver = this.veNomes();
      this.q().pessoas.forEach((p, i) => {
        const calc = M().calcularPessoa(p, P, ano);
        calc.meses.forEach((x, m) => {
          if (!x.ativo) return;
          const d = this.depDe(p, x.cc), c = x.comp, det = x.det || {};
          const q = p.vaga ? Math.max(1, Number(p.qtd) || 1) : 1;
          const tot = Object.values(c).reduce((s, v) => s + v, 0);
          const linha = [ver ? (p.vaga ? `Aumento de quadro - ${p.cargo || ''}` : p.nome) : (p.vaga ? 'Vaga' : 'Pessoa ' + (i + 1)), d ? d.nome : '', x.cc, d ? d.diretoria || '' : '', p.regime, p.admissao || '', det.anos == null ? '' : det.anos, x.sal * q, (Number(p.bienio) || 0) / 100 * q, (det.abono || 0) * q, (Number(p.comissao) || 0) / 100 * q,
            p.regime === 'PJ' ? 0 : (det.bruto || 0) * q, p.regime === 'DIR' ? (det.salDir || 0) * q : 0, r(c.salario), r(c.contratoPJ), r(c.prolabore), r(c.fgts), (det.colab || 0) * q, r(c.inss), r(c.irrf), r(c.ferias), r(c.seguro)]
            .concat((P.beneficios || []).map((b) => r(c['b_' + b.id])), (P.eventos || []).map((e) => r(c['e_' + e.id])))
            .concat([r(c.plr), `${ano}-${String(m + 1).padStart(2, '0')}-01`, r(c.decimoAdiant), r(c.decimo), r(c.merito), r(tot), p.vaga ? (p.situacaoVaga === 'estudo' ? 'Vaga em estudo' : 'Vaga aprovada') : 'Pessoa', this.ehRee(p) ? 'Sim' : '']);
          aoa.push(linha);
        });
      });
      const ws = window.XLSX.utils.aoa_to_sheet(aoa);
      const wb = window.XLSX.utils.book_new();
      window.XLSX.utils.book_append_sheet(wb, ws, 'Base de dados');
      window.XLSX.writeFile(wb, `Orcamento de pessoal ${this.rotulo(this.ciclo()).replace(/[\\/:*?"<>|]/g, '-')}.xlsx`);
    }
  });

  document.addEventListener('DOMContentLoaded', () => { if (!document.getElementById('npq-css')) { const st = document.createElement('style'); st.id = 'npq-css'; st.textContent = CSS; document.head.appendChild(st); } });
})();
