/* Órion › Orçamento e Forecast › Justificativas de desvio (16/12/2026, proposta de orçamento e forecast).
 *
 * Decisão do Marcelo: a justificativa é livre: a área escolhe quais desvios quer justificar (nada é obrigatório).
 * Janela aberta pelo Painel da área (OrionNovoJustificativas.abrir(depId)); o Aprovar e a Central leem a lista.
 * Cada justificativa: { id, departamentoId, departamento, mes "AAAA-MM", cc, plano, causa, valor (centavos, informado pela
 *   área, opcional), texto, por, em, alterado_por, alterado_em, excluido, excluido_por, excluido_em }.
 * Nenhum número vem do sistema: o valor do desvio, quando houver, é o que a área digitou (os números ficam no Acompanhamento
 * por área, que não muda nesta fase).
 * Desvios sugeridos (16/12/2026, item 4 da proposta): botão "Ver desvios sugeridos" lê, para o mês escolhido, o realizado do
 * departamento (OrionNovoLancamento.realizadoDept, títulos do departamento no Sienge) × o orçado do departamento no ano (lançamento
 * novo Aprovado do ciclo de orçamento; senão o documento de despesas do Órion atual do departamento, Aprovado ou Importado Sienge).
 * Ordem: acima do orçado nos 3 últimos meses (3m), depois acima a partir de R$ 5 mil, depois o resto pelo tamanho. É só sugestão:
 * "Justificar" abre o formulário com o mês e o plano; o valor continua sendo o que a área digitar.
 * Grava: orion_config/orion_novo_justificativas (OrionStore, confere a versão). Excluir só marca excluido.
 * Quem grava: quem está na lista do departamento (administrador sempre). Editar/excluir: quem escreveu ou administrador.
 */
(function () {
  'use strict';

  const CHAVE = 'orion_novo_justificativas';
  const CAUSAS = ['Antecipação ou atraso (timing)', 'Preço diferente do orçado', 'Quantidade/volume diferente', 'Gasto não previsto no orçamento', 'Classificação em outro plano/centro', 'Outro motivo'];
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const dataHoraBr = (iso) => { const d = iso ? new Date(iso) : null; return !d || isNaN(d) ? '–' : pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const mesTxt = (m) => { const x = /^(\d{4})-(\d{2})/.exec(String(m || '')); return x ? MESES[Number(x[2]) - 1] + '/' + x[1] : '–'; };

  function ehAdmin() { try { return typeof window.isCrmSuperAdmin === 'function' && !!window.isCrmSuperAdmin(); } catch (e) { return false; } }
  function email() { return String((window.OrionStore && window.OrionStore.usuario && window.OrionStore.usuario()) || '').toLowerCase(); }
  function C() { return window.OrionOrcamentoCalc; }
  function toast(m, t) { if (typeof window.showToast === 'function') window.showToast(m, t || 'success'); }

  async function ler() {
    const r = await window.OrionStore.ler(CHAVE, []);
    return { itens: Array.isArray(r.itens) ? r.itens : [], versao: r.versao };
  }
  /** Justificativas não excluídas; filtro opcional { departamentoId, mes }. */
  async function lista(f) {
    const o = f || {};
    return (await ler()).itens.filter((j) => !j.excluido && (!o.departamentoId || String(j.departamentoId) === String(o.departamentoId)) && (!o.mes || String(j.mes) === o.mes))
      .sort((a, b) => String(b.mes).localeCompare(String(a.mes)) || String(b.em).localeCompare(String(a.em)));
  }

  const CSS = `
  .njs-box.modal-box { width: min(980px, 96vw); max-width: 96vw; max-height: 92vh; padding: 0; display: flex; flex-direction: column; }
  .njs-box .modal-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 16px 20px 10px; margin: 0; }
  .njs-box .modal-header h3 { margin: 0; font-size: 1.05rem; }
  .njs-corpo { padding: 4px 20px 16px; overflow: auto; font-size: 0.82rem; }
  .njs-form { display: grid; grid-template-columns: 130px 1fr 1fr; gap: 10px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px; margin-bottom: 12px; }
  .njs-form label { display: flex; flex-direction: column; gap: 4px; font-size: 0.72rem; font-weight: 700; color: #475569; }
  .njs-form input, .njs-form select { height: 40px; box-sizing: border-box; padding: 0 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; font: inherit; font-weight: 400; }
  .njs-form textarea { min-height: 64px; padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-weight: 400; resize: vertical; }
  .njs-form .njs-larga { grid-column: 1 / -1; }
  .njs-form .njs-pe { grid-column: 1 / -1; display: flex; gap: 8px; justify-content: flex-end; }
  .njs-form .btn { height: 40px; padding: 0 16px; }
  .njs-tab col.c-mes { width: 70px; } .njs-tab col.c-pl { width: 180px; } .njs-tab col.c-cau { width: 150px; } .njs-tab col.c-val { width: 90px; } .njs-tab col.c-por { width: 130px; } .njs-tab col.c-ac { width: 100px; }
  .njs-tab td.njs-txt { white-space: normal; line-height: 1.3; }
  details.njs-sug { border: 1px solid #e2e8f0; border-radius: 8px; padding: 6px 10px; margin-bottom: 10px; background: #f8fafc; }
  details.njs-sug summary { cursor: pointer; font-weight: 700; font-size: 0.82rem; color: #105436; }
  details.njs-sug td.is-ac { overflow: visible; text-align: center; }
  details.njs-sug td.is-ac button { border: 0; background: none; color: #1b8253; font-weight: 700; cursor: pointer; font: inherit; }
  .njs-tab td.is-ac { overflow: visible; } .njs-tab td.is-ac button { border: 0; background: none; color: #1b8253; cursor: pointer; font-weight: 600; font-size: 0.74rem; padding: 0 4px; }
  `;

  const J = {
    CHAVE, CAUSAS, lista, mesTxt,
    estado: null,

    css() { if (document.getElementById('njs-css')) return; const st = document.createElement('style'); st.id = 'njs-css'; st.textContent = CSS; document.head.appendChild(st); },

    /** dep = item do cadastro de Departamentos ({id, nome, ccs, planos, usuarios}); cad = cadastro inteiro (nomes). */
    async abrir(dep, cad, opcoes) {
      this.css();
      const o = opcoes || {};
      const meu = email();
      const pode = !o.somenteLeitura && (ehAdmin() || (dep.usuarios || []).map((u) => String(u).toLowerCase()).indexOf(meu) >= 0);
      const d = new Date();
      this.estado = { dep, cad, pode, lista: null, erro: '', form: null, mesPadrao: d.getFullYear() + '-' + pad(d.getMonth() + 1), filtroMes: '' };
      let ov = document.getElementById('njs-ov');
      if (!ov) {
        ov = document.createElement('div'); ov.id = 'njs-ov'; ov.className = 'modal-overlay';
        ov.addEventListener('mousedown', (e) => { if (e.target === ov) this.fechar(); });
        document.body.appendChild(ov);
      }
      ov.style.display = 'flex'; ov.classList.add('active');
      this._esc = (e) => { if (e.key === 'Escape' && !document.querySelector('.mlj-ov')) this.fechar(); };
      document.addEventListener('keydown', this._esc);
      this.render();
      await this.recarregar();
    },
    fechar() {
      const ov = document.getElementById('njs-ov');
      if (ov) { ov.style.display = 'none'; ov.innerHTML = ''; }
      document.removeEventListener('keydown', this._esc);
      const cb = this.estado && this.estado.aoFechar; this.estado = null;
      if (typeof cb === 'function') cb();
      if (window.OrionNovoMinhaAreaApp && window.OrionNovoMinhaAreaApp.dados) window.OrionNovoMinhaAreaApp.carregar();
    },
    async recarregar() {
      const s = this.estado; if (!s) return;
      try { s.lista = await lista({ departamentoId: s.dep.id }); s.erro = ''; } catch (e) { s.erro = e.message || String(e); s.lista = []; }
      this.render();
    },
    nomeCc(c) { const s = this.estado; return (s.cad && s.cad.nomesCc && s.cad.nomesCc[c]) || ''; },
    nomePl(p) { const s = this.estado; return (s.cad && s.cad.nomesPlano && s.cad.nomesPlano[p]) || ''; },

    novo(mes, plano) { const s = this.estado; s.form = { id: '', mes: mes || s.mesPadrao, cc: '', plano: plano || '', causa: CAUSAS[0], valor: '', texto: '' }; this.render(); },

    /** Orçado do departamento no ano, por plano e mês (centavos), e de onde veio. */
    async orcadoDep(ano) {
      const s = this.estado, B = window.OrionBanco, Lc = window.OrionNovoLancamento, porPl = {};
      const somar = (linhas) => (linhas || []).forEach((l) => { const p = String(l.plano); if (!String(p).startsWith('2')) return; porPl[p] = porPl[p] || new Array(12).fill(0); (l.m || []).slice(0, 12).forEach((v, i) => { porPl[p][i] += Number(v) || 0; }); });
      if (Lc) {
        const docs = Lc.listarValendo ? await Lc.listarValendo() : await Lc.listar(); // só a versão que vale
        const d = docs.filter((x) => x.cicloTipo === 'orcamento' && Number(x.ano) === ano && String(x.departamento.id) === String(s.dep.id) && x.tipo === 'DESPESAS' && x.status === 'Aprovado').sort((a, b) => String(b.alterado_em).localeCompare(String(a.alterado_em)))[0];
        if (d) { somar(d.linhas); return { porPl, fonte: 'Lançamento novo aprovado · ' + d.ciclo }; }
      }
      if (B && B.db) {
        const q = await B.getDocs(B.collection(B.db, 'orion_orcamentos'));
        let melhor = null;
        q.forEach((x) => { const v = x.data(); if (v && Number(v.ano) === ano && String(v.tipo || '').toUpperCase() === 'DESPESAS' && v.departamento && String(v.departamento.id) === String(s.dep.id) && /Aprovado|Importado/i.test(v.status || '') && (!melhor || String(v.alterado_em || v.criado_em || '') > String(melhor.v.alterado_em || melhor.v.criado_em || ''))) melhor = { id: v._id || x.id, v }; });
        if (melhor) {
          const bl = [];
          for (let b = 0; b < (melhor.v.blocos || 1); b++) { const d = await B.getDoc(B.doc(B.db, 'orion_orcamento_itens', `${melhor.id}_${b}`)); if (d.exists()) bl.push(d.data()); }
          somar(C().juntarBlocos(bl).itens);
          return { porPl, fonte: 'Órion atual · ' + (C().rotuloVersao ? C().rotuloVersao(melhor.v.descricao, 'orcamento') : melhor.v.descricao || '') + ' · ' + melhor.v.status };
        }
      }
      return { porPl, fonte: '' };
    },
    async sugerir() {
      const s = this.estado, Lc = window.OrionNovoLancamento;
      const [a, m] = String(s.mesSug || s.mesPadrao).split('-').map(Number);
      s.sug = { carregando: true, passo: 'Lendo o orçado e o realizado…' }; this.render();
      try {
        if (!Lc) throw new Error('A tela de Lançamento não carregou nesta página.');
        const [orc, real] = await Promise.all([this.orcadoDep(a), Lc.realizadoDept(a, m, s.dep.id, 'DESPESAS', s.cad, (passo) => { if (this.estado === s && s.sug && s.sug.carregando) { s.sug.passo = passo; this.render(); } })]);
        const rPl = {};
        real.forEach((l) => { rPl[l.plano] = rPl[l.plano] || new Array(12).fill(0); l.m.forEach((v, i) => { rPl[l.plano][i] += v; }); });
        const planos = [...new Set(Object.keys(rPl).concat(Object.keys(orc.porPl)))];
        const MIN = 500000, temOrc = Object.keys(orc.porPl).length > 0;
        const itens = planos.map((p) => {
          const r = rPl[p] || new Array(12).fill(0), o = orc.porPl[p] || new Array(12).fill(0), d = r[m - 1] - o[m - 1];
          const tres = temOrc && m >= 3 && [m - 3, m - 2, m - 1].every((i) => r[i] > o[i]);
          return { plano: p, real: r[m - 1], orc: o[m - 1], d, tres, ver: temOrc && d >= MIN };
        }).filter((x) => x.real || x.orc);
        itens.sort((x, y) => (y.tres - x.tres) || (y.ver - x.ver) || Math.abs(temOrc ? y.d : y.real) - Math.abs(temOrc ? x.d : x.real));
        if (this.estado === s) { s.sug = { mes: `${a}-${pad(m)}`, itens: itens.slice(0, 15), fonte: orc.fonte, temOrc }; this.render(); }
      } catch (e) { if (this.estado === s) { s.sug = { erro: e.message || String(e) }; this.render(); } }
    },
    htmlSugestoes() {
      const s = this.estado, g = s.sug;
      const d0 = new Date(); d0.setMonth(d0.getMonth() - 1);
      const mesSug = s.mesSug || (d0.getFullYear() + '-' + pad(d0.getMonth() + 1));
      s.mesSug = mesSug;
      const f = (v) => (v ? C().fmtReais(v, true) : '–');
      const jaTem = (p, mes) => (s.lista || []).some((j) => !j.excluido && String(j.plano) === String(p) && j.mes === mes);
      const tab = !g ? '' : g.carregando ? `<div class="onc-aviso is-info">${esc(g.passo)}</div>` : g.erro ? `<div class="onc-aviso is-erro">${esc(g.erro)}</div>`
        : `${g.temOrc ? `<div class="onc-mini" style="font-size:0.74rem;margin:4px 0">Orçado: ${esc(g.fonte)}. Realizado: títulos do departamento no Sienge. Acima do orçado em vermelho; 3m = acima nos 3 últimos meses.</div>` : '<div class="onc-aviso is-info">O departamento não tem orçado próprio neste ano (em 2026 o orçado está no Corporativo). Abaixo, só os maiores gastos do mês; a sugestão por desvio aparece quando houver orçamento lançado por departamento.</div>'}
          <div class="cc-scroll" style="max-height:30vh"><table class="cc-table"><colgroup><col><col style="width:110px"><col style="width:110px"><col style="width:110px"><col style="width:110px"></colgroup>
          <thead><tr><th>Plano (${esc(mesTxt(g.mes))})</th><th class="is-right">Realizado</th><th class="is-right">Orçado</th><th class="is-right">Desvio</th><th></th></tr></thead><tbody>
          ${g.itens.map((x) => `<tr${x.ver ? ' class="is-alerta"' : ''}><td title="${esc(x.plano + ' ' + this.nomePl(x.plano))}"><b>${esc(x.plano)}</b> ${esc(this.nomePl(x.plano))}${x.tres ? ' <span class="cc-selo-alerta">3m</span>' : ''}</td><td class="is-right">${f(x.real)}</td><td class="is-right">${g.temOrc ? f(x.orc) : '–'}</td><td class="is-right">${g.temOrc && x.d ? (x.d > 0 ? '+' : '') + C().fmtReais(x.d, true) : '–'}</td>
            <td class="is-ac">${jaTem(x.plano, g.mes) ? '<span class="onc-mini">justificado</span>' : s.pode ? `<button type="button" onclick="OrionNovoJustificativas.novo('${g.mes}','${esc(x.plano)}')">Justificar</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" style="text-align:center;padding:16px">Sem gasto neste mês.</td></tr>'}</tbody></table></div>`;
      return `<details class="njs-sug"${g ? ' open' : ''}><summary>Desvios sugeridos</summary>
        <div class="onc-barra" style="margin-top:6px"><label>Mês<input type="month" value="${esc(mesSug)}" onchange="OrionNovoJustificativas.estado.mesSug=this.value;OrionNovoJustificativas.estado.sug=null;OrionNovoJustificativas.render()"></label>
        <button type="button" class="btn btn-primary" style="height:40px" onclick="OrionNovoJustificativas.sugerir()"${g && g.carregando ? ' disabled' : ''}>Ver desvios do mês</button></div>${tab}</details>`;
    },
    editar(id) { const s = this.estado, j = (s.lista || []).find((x) => x.id === id); if (!j) return; s.form = { id: j.id, mes: j.mes, cc: j.cc || '', plano: j.plano || '', causa: j.causa, valor: j.valor ? C().fmtReais(j.valor) : '', texto: j.texto }; this.render(); },
    cancelar() { this.estado.form = null; this.render(); },
    campo(k, v) { if (this.estado && this.estado.form) this.estado.form[k] = v; },

    async gravarForm() {
      const s = this.estado, f = s.form;
      if (!f) return;
      if (!/^\d{4}-\d{2}$/.test(f.mes)) { s.erro = 'Escolha o mês.'; return this.render(); }
      if (!f.plano) { s.erro = 'Escolha o plano financeiro.'; return this.render(); }
      if (!String(f.texto || '').trim()) { s.erro = 'Escreva a justificativa.'; return this.render(); }
      if (f.valor && !C().numeroValido(f.valor)) { s.erro = `"${f.valor}" não é um número.`; return this.render(); }
      const agora = new Date().toISOString(), quem = email();
      try {
        const r = await ler();
        const itens = r.itens.slice();
        if (f.id) {
          const i = itens.findIndex((x) => x.id === f.id);
          if (i < 0 || itens[i].excluido) throw new Error('Essa justificativa não existe mais. Atualize.');
          if (!ehAdmin() && String(itens[i].por).toLowerCase() !== quem) throw new Error('Só quem escreveu (ou um administrador) altera.');
          itens[i] = Object.assign({}, itens[i], { mes: f.mes, cc: f.cc, plano: f.plano, causa: f.causa, valor: f.valor ? C().centavosDigitado(f.valor) : 0, texto: String(f.texto).trim(), alterado_por: quem, alterado_em: agora,
            historico: (itens[i].historico || []).concat([{ em: agora, por: quem, antes: { mes: itens[i].mes, cc: itens[i].cc, plano: itens[i].plano, causa: itens[i].causa, valor: itens[i].valor, texto: itens[i].texto } }]) });
        } else {
          itens.push({ id: 'j' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), departamentoId: s.dep.id, departamento: s.dep.nome, mes: f.mes, cc: f.cc, plano: f.plano, causa: f.causa,
            valor: f.valor ? C().centavosDigitado(f.valor) : 0, texto: String(f.texto).trim(), por: quem, em: agora });
        }
        await window.OrionStore.gravar(CHAVE, itens, r.versao);
        s.form = null; s.erro = '';
        toast('Justificativa gravada.');
      } catch (e) { s.erro = e.message || String(e); }
      await this.recarregar();
    },
    async excluir(id) {
      const s = this.estado;
      const motivo = window.MlJanela ? await window.MlJanela.pedirTexto({ titulo: 'Excluir justificativa', texto: 'A justificativa sai da lista (fica guardada como excluída).', rotulo: 'Motivo', botao: 'Excluir' }) : window.prompt('Motivo');
      if (motivo == null) return;
      try {
        const r = await ler(), itens = r.itens.slice(), i = itens.findIndex((x) => x.id === id);
        if (i < 0) return;
        if (!ehAdmin() && String(itens[i].por).toLowerCase() !== email()) throw new Error('Só quem escreveu (ou um administrador) exclui.');
        itens[i] = Object.assign({}, itens[i], { excluido: true, excluido_por: email(), excluido_em: new Date().toISOString(), excluido_motivo: motivo });
        await window.OrionStore.gravar(CHAVE, itens, r.versao);
      } catch (e) { s.erro = e.message || String(e); }
      await this.recarregar();
    },

    render() {
      const ov = document.getElementById('njs-ov'), s = this.estado;
      if (!ov || !s) return;
      const meu = email();
      const vis = (s.lista || []).filter((j) => !s.filtroMes || j.mes === s.filtroMes);
      const meses = [...new Set((s.lista || []).map((j) => j.mes))].sort().reverse();
      const f = s.form;
      const opt = (arr, sel, nome) => arr.map((x) => `<option value="${esc(x)}"${String(x) === String(sel) ? ' selected' : ''}>${esc(x + (nome(x) ? ' · ' + nome(x) : ''))}</option>`).join('');
      const form = !f ? '' : `<div class="njs-form">
          <label>Mês<input type="month" value="${esc(f.mes)}" onchange="OrionNovoJustificativas.campo('mes', this.value)"></label>
          <label>Plano financeiro<select onchange="OrionNovoJustificativas.campo('plano', this.value)"><option value="">Escolha…</option>${opt(s.dep.planos || [], f.plano, (p) => this.nomePl(p))}</select></label>
          <label>Centro de custo (opcional)<select onchange="OrionNovoJustificativas.campo('cc', this.value)"><option value="">Todos / não se aplica</option>${opt(s.dep.ccs || [], f.cc, (c) => this.nomeCc(c))}</select></label>
          <label>Valor do desvio (opcional)<input value="${esc(f.valor)}" placeholder="ex.: 12.500,00" onchange="OrionNovoJustificativas.campo('valor', this.value)"></label>
          <label class="njs-larga" style="grid-column: 2 / -1">Causa<select onchange="OrionNovoJustificativas.campo('causa', this.value)">${CAUSAS.map((c) => `<option${c === f.causa ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
          <label class="njs-larga">Justificativa<textarea oninput="OrionNovoJustificativas.campo('texto', this.value)">${esc(f.texto)}</textarea></label>
          <div class="njs-pe"><button type="button" class="btn btn-outline" onclick="OrionNovoJustificativas.cancelar()">Cancelar</button><button type="button" class="btn btn-primary" onclick="OrionNovoJustificativas.gravarForm()">Gravar</button></div>
        </div>`;
      const linhas = vis.map((j) => {
        const minha = ehAdmin() || String(j.por).toLowerCase() === meu;
        return `<tr><td>${esc(mesTxt(j.mes))}</td><td title="${esc(j.plano + ' ' + this.nomePl(j.plano))}"><b>${esc(j.plano)}</b> ${esc(this.nomePl(j.plano))}${j.cc ? `<span class="onc-mini">${esc(j.cc + ' ' + this.nomeCc(j.cc))}</span>` : ''}</td>
          <td title="${esc(j.causa)}">${esc(j.causa)}</td><td class="is-right">${j.valor ? C().fmtReais(j.valor) : '–'}</td><td class="njs-txt">${esc(j.texto)}</td>
          <td>${esc(j.por)}<span class="onc-mini">${esc(dataHoraBr(j.alterado_em || j.em))}</span></td>
          <td class="is-ac">${s.pode && minha ? `<button type="button" onclick="OrionNovoJustificativas.editar('${esc(j.id)}')">Editar</button><button type="button" style="color:#b91c1c" onclick="OrionNovoJustificativas.excluir('${esc(j.id)}')">Excluir</button>` : ''}</td></tr>`;
      }).join('');
      ov.innerHTML = `<div class="modal-box njs-box" role="dialog" aria-modal="true">
        <div class="modal-header"><h3>Justificar desvios · ${esc(s.dep.nome)}</h3><button type="button" class="btn btn-fechar" onclick="OrionNovoJustificativas.fechar()">Fechar</button></div>
        <div class="njs-corpo">
          <p style="margin:0 0 10px;color:#475569">A área escolhe quais desvios quer explicar. Os números do desvio estão no Acompanhamento por área; aqui fica a explicação.</p>
          ${s.erro ? `<div class="onc-aviso is-erro">${esc(s.erro)}</div>` : ''}
          <div class="onc-barra"><label>Mês<select onchange="OrionNovoJustificativas.estado.filtroMes=this.value;OrionNovoJustificativas.render()"><option value="">Todos</option>${meses.map((m) => `<option value="${m}"${m === s.filtroMes ? ' selected' : ''}>${mesTxt(m)}</option>`).join('')}</select></label>
            <span class="onc-esp"></span>${s.pode && !f ? `<button type="button" class="btn btn-primary" onclick="OrionNovoJustificativas.novo()">+ Nova justificativa</button>` : ''}</div>
          ${form}
          ${this.htmlSugestoes()}
          <div class="cc-scroll" style="max-height:50vh"><table class="cc-table is-confortavel njs-tab">
            <colgroup><col class="c-mes"><col class="c-pl"><col class="c-cau"><col class="c-val"><col><col class="c-por"><col class="c-ac"></colgroup>
            <thead><tr><th>Mês</th><th>Plano / centro</th><th>Causa</th><th class="is-right">Desvio</th><th>Justificativa</th><th>Por</th><th></th></tr></thead>
            <tbody>${s.lista == null ? '<tr><td colspan="7" style="text-align:center;padding:24px">Carregando…</td></tr>' : linhas || `<tr><td colspan="7" style="text-align:center;padding:24px;white-space:normal;">Nenhuma justificativa${s.filtroMes ? ' neste mês' : ''}.</td></tr>`}</tbody>
          </table></div>
        </div></div>`;
    }
  };

  window.OrionNovoJustificativas = J;
})();
