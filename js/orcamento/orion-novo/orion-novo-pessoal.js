/* Órion › Orçamento e Forecast › Pessoas: orçamento de pessoal por pessoa (18/12/2026, plano aprovado pelo Marcelo em 17/12/2026).
 *
 * Uma tela só da Pessoas (tab "orion-novo-pessoal"), com três abas:
 *   - Quadro de pessoas (orion-novo-pessoal-quadro.js): uma linha por pessoa ou vaga, a empresa toda, por ciclo;
 *   - Premissas de pessoal (este arquivo): dissídio, salário mínimo de SP (pró-labore), encargos, benefícios e eventos por
 *     regime, tabelas do INSS e do IR, componente → plano financeiro e centros reembolsáveis (reembolso.centros[]:
 *     { cc, ccObra, planoSpe, quem }; os textos antigos obra e spe ficam gravados, sem efeito);
 *   - Orçamento de pessoal detalhado (orion-novo-pessoal-detalhe.js): diretoria › departamento › centro › pessoa.
 * As contas ficam em orion-novo-pessoal-calc.js (OrionNovoPessoalCalc, funções puras).
 *
 * Dados (decisão do Marcelo, 17/12/2026: a tabela protegida vem depois; até lá só dados fictícios, com aviso na tela):
 *   - premissa: orion_config/orion_novo_premissas_folha, itens[cicloId].pessoal (campos antigos do ciclo continuam);
 *   - quadro:   orion_config/orion_novo_quadro_pessoas_<cicloId>, itens = { pessoas: [...], importacao, lancamentos, historico }.
 *   Toda leitura e gravação do quadro passa por lerQuadro/gravarQuadro (troca mecânica quando a tabela protegida existir).
 *   Versões do quadro (18/12/2026): orion_novo_quadro_pessoas_<ciclo>__v<N> (itens.versao_nome, versao_de), para simular
 *   (ex.: "Desligar 50% em agosto"). A versão N lança na versão N do documento de despesas de Pessoas (<ciclo>_<dep>_DESPESAS__vN);
 *   a principal, na principal. this.qVer = '' (principal) ou 'vN'.
 * Quem edita: e-mail no departamento "Pessoas" do cadastro de Departamentos, ou administrador; ciclo fechado só leitura.
 * Quem vê nomes: os mesmos. Quem só tem a permissão vê "Pessoa n" no lugar do nome.
 * Permissão: sub_orion_novo_pessoal_acessar (administrador sempre). */
(function () {
  'use strict';

  const TAB = 'orion-novo-pessoal';
  const CHAVE_PREM = 'orion_novo_premissas_folha';
  const PREF_QUADRO = 'orion_novo_quadro_pessoas_';
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const MESES_L = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const dataHoraBr = (iso) => { const d = iso ? new Date(iso) : null; return !d || isNaN(d) ? '–' : pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const norm = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  const clone = (x) => JSON.parse(JSON.stringify(x == null ? null : x));
  function ehAdmin() { try { return typeof window.isCrmSuperAdmin === 'function' && !!window.isCrmSuperAdmin(); } catch (e) { return false; } }
  function temPerm(k) { try { return typeof window.hasCrmPerm === 'function' && !!window.hasCrmPerm(k); } catch (e) { return false; } }
  function email() { return String((window.OrionStore && window.OrionStore.usuario && window.OrionStore.usuario()) || '').toLowerCase(); }
  function C() { return window.OrionOrcamentoCalc; }
  function M() { return window.OrionNovoPessoalCalc; }
  function toast(m, t) { if (typeof window.showToast === 'function') window.showToast(m, t || 'success'); }
  const pctNum = (v) => { const t = String(v == null ? '' : v).trim().replace('%', '').replace(/\./g, (x, i, s) => (s.indexOf(',') >= 0 ? '' : '.')).replace(',', '.'); if (!t) return null; const n = Number(t); return Number.isFinite(n) ? n : NaN; };
  const pctTxt = (n) => (n == null || n === '' ? '' : String(n).replace('.', ','));
  const reaisTxt = (n) => (n == null || n === '' ? '' : Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

  /** Premissa de pessoal do ciclo: a nova (pessoal) ou, se ainda não existe, montada do que a tela antiga gravou. */
  function premissaDe(item) {
    const P = M().premissaVazia();
    if (item && item.pessoal) {
      const x = clone(item.pessoal);
      Object.keys(x).forEach((k) => { if (k !== 'regimes') P[k] = x[k]; });
      Object.keys(P.regimes).forEach((r) => { P.regimes[r] = Object.assign(P.regimes[r], (x.regimes || {})[r] || {}); });
      M().BENEF_PADRAO.forEach((b) => { if (!P.beneficios.some((y) => y.id === b.id)) P.beneficios.push(Object.assign({ antes: null, depois: null, tipo: 'valor' }, b)); });
      return P;
    }
    if (item) {
      P.dissidio = { mes: item.dissidioMes || 5, pct: item.dissidioPct == null ? null : item.dissidioPct };
      const sal = Object.entries(item.planos || {}).find(([, x]) => x && x.papel === 'salario');
      if (sal) P.planos.salario = sal[0];
    }
    return P;
  }

  const CSS = `
  .npe-faixa { margin: 0 0 10px; padding: 8px 12px; border-radius: 8px; background: #fff7ed; border: 1px solid #fdba74; color: #9a3412; font-size: 0.8rem; font-weight: 700; }
  .npe-abas { display: flex; gap: 4px; border-bottom: 2px solid #e2e8f0; margin: 6px 0 12px; flex-wrap: wrap; }
  .npe-aba { border: 0; background: none; padding: 8px 14px; font-size: 0.84rem; font-weight: 600; color: #475569; cursor: pointer; border-bottom: 3px solid transparent; margin-bottom: -2px; }
  .npe-aba.is-on { color: #105436; border-bottom-color: #1b8253; }
  .npe-sub { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 12px; }
  .npe-sub button { height: 32px; padding: 0 12px; border-radius: 999px; border: 1px solid #cbd5e1; background: #fff; font-size: 0.78rem; cursor: pointer; color: #334155; }
  .npe-sub button.is-on { background: #1b8253; border-color: #1b8253; color: #fff; }
  .npe-sub button .npe-alerta { color: #dc2626; font-weight: 700; }
  .npe-sub button.is-on .npe-alerta { color: #fff; }
  .npe-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 10px 14px; margin-bottom: 12px; }
  .npe-l { display: flex; flex-direction: column; gap: 4px; font-size: 0.72rem; font-weight: 700; color: #475569; }
  .npe-l small { font-weight: 400; color: #64748b; }
  .npe-l input, .npe-l select, .npe-in { height: 36px; box-sizing: border-box; padding: 0 10px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-weight: 400; background: #fff; color: #1c2e24; }
  .npe-in.is-num { text-align: right; }
  .npe-in.is-erro, .npe-l input.is-erro { outline: 2px solid #dc2626; }
  .npe-in:disabled, .npe-l input:disabled, .npe-l select:disabled { background: #f8fafc; color: #475569; }
  .npe-bloco { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; margin-bottom: 12px; }
  .npe-bloco h4 { margin: 0 0 8px; font-size: 0.86rem; color: #105436; }
  .npe-bloco p.npe-exp { margin: 0 0 10px; color: #475569; font-size: 0.78rem; }
  .npe-tab td.is-cel { overflow: visible; padding: 2px 4px; }
  .npe-tab td.is-cel .npe-in { height: 30px; width: 100%; border-radius: 6px; padding: 0 6px; }
  .npe-tab td.npe-quebra { white-space: normal; line-height: 1.25; }
  .npe-pe { display: flex; justify-content: flex-end; align-items: center; gap: 8px; position: sticky; bottom: 0; background: #fff; padding: 10px 0; border-top: 1px solid #e2e8f0; }
  .npe-pe .btn { height: 40px; display: inline-flex; align-items: center; gap: 6px; }
  .npe-pe .npe-sujo { margin-right: auto; color: #92400e; font-size: 0.78rem; font-weight: 700; }
  .npe-falta { background: #fefce8; border: 1px solid #fde047; color: #713f12; border-radius: 8px; padding: 8px 12px; font-size: 0.8rem; margin-bottom: 10px; }
  .npe-selo { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 0.66rem; font-weight: 700; white-space: nowrap; vertical-align: middle; }
  .npe-selo.is-ree { background: #ede9fe; color: #5b21b6; border: 1px solid #c4b5fd; }
  .npe-selo.is-vaga { background: #e0f2fe; color: #075985; border: 1px solid #7dd3fc; }
  .npe-selo.is-estudo { background: #f1f5f9; color: #475569; border: 1px dashed #94a3b8; }
  .npe-selo.is-sem { background: #fee2e2; color: #991b1b; border: 1px solid #fca5a5; }
  .npe-falta + .npe-falta { margin-top: -4px; }
  .npe-selo.is-05 { background: #dcfce7; color: #166534; border: 1px solid #86efac; }
  `;

  const App = {
    TAB, MESES, MESES_L, CHAVE_PREM, esc, clone, norm, pctNum, pctTxt, reaisTxt, dataHoraBr, premissaDe,
    aba: 'quadro', cicloId: '', D: null, carregando: false, erro: '', pf: null,

    root() { return document.getElementById(TAB + '-root'); },
    css() {
      if (window.OrionNovoCiclosApp && typeof window.OrionNovoCiclosApp.css === 'function') window.OrionNovoCiclosApp.css();
      if (document.getElementById('npe-css')) return;
      const st = document.createElement('style'); st.id = 'npe-css'; st.textContent = CSS; document.head.appendChild(st);
    },
    podeVer() { return ehAdmin() || temPerm('sub_orion_novo_pessoal_acessar'); },
    depPessoas() { return ((this.D && this.D.cad && this.D.cad.departamentos) || []).find((d) => norm(d.nome) === 'pessoas') || null; },
    ehDaPessoas() {
      if (ehAdmin()) return true;
      const d = this.depPessoas();
      return !!d && (d.usuarios || []).map((u) => String(u).toLowerCase()).indexOf(email()) >= 0;
    },
    veNomes() { return this.ehDaPessoas(); },
    ciclo() { return ((this.D && this.D.ciclos) || []).find((c) => c.id === this.cicloId) || null; },
    rotulo(c) { return c ? (window.OrionNovoCiclos ? window.OrionNovoCiclos.rotulo(c) : c.id) : ''; },
    /** "" quando pode editar; senão o motivo. */
    motivoSemEdicao() {
      const c = this.ciclo();
      if (!c) return 'Escolha um ciclo.';
      if (!this.ehDaPessoas()) return 'Só o departamento de Pessoas (ou um administrador) edita o orçamento de pessoal.';
      if (window.OrionNovoCiclos && window.OrionNovoCiclos.somenteLeitura(c)) return 'Ciclo fechado: só leitura.';
      return '';
    },
    pode() { return !this.motivoSemEdicao(); },
    /** Departamento do centro de custo pelo cadastro (ativo, não residual). */
    depsAtivos() { return ((this.D && this.D.cad && this.D.cad.departamentos) || []).filter((d) => d.ativo !== false && !d.residual); },
    /** Departamento só pelo centro: o único departamento ativo que tem o centro (no cadastro, quase todos têm os mesmos centros). */
    depDoCc(cc) {
      const l = this.depsAtivos().filter((d) => (d.ccs || []).map(String).indexOf(String(cc)) >= 0);
      return l.length === 1 ? l[0] : null;
    },
    /** Departamento da pessoa (18/12/2026): o informado na pessoa (coluna Departamento da planilha); sem ele, o único departamento do centro. */
    depDe(p, cc) {
      if (p && p.dep != null && String(p.dep) !== '') return this.depsAtivos().find((d) => String(d.id) === String(p.dep)) || null;
      return this.depDoCc(cc != null ? cc : (p || {}).cc);
    },
    /** Departamento pelo nome da planilha (sem acento e sem maiúscula); sem nome igual, o único do centro. */
    depPorNome(nome, cc) {
      const n = norm(nome);
      const d = n ? this.depsAtivos().find((x) => norm(x.nome) === n) : null;
      return d ? String(d.id) : (this.depDoCc(cc) ? String(this.depDoCc(cc).id) : '');
    },
    nomeCc(cc) { return (this.D && this.D.cad && this.D.cad.nomesCc && this.D.cad.nomesCc[cc]) || ''; },
    nomePl(pl) { return (this.D && this.D.cad && this.D.cad.nomesPlano && this.D.cad.nomesPlano[pl]) || ''; },
    premissa() { return this.pf && this.pf.cicloId === this.cicloId ? this.pf.P : premissaDe(((this.D && this.D.prem && this.D.prem.itens) || {})[this.cicloId]); },
    premissaGravada() { return premissaDe(((this.D && this.D.prem && this.D.prem.itens) || {})[this.cicloId]); },
    ano() { const c = this.ciclo(); return c ? Number(c.ano) : new Date().getFullYear(); },

    /** Abre a tela numa aba (quadro | premissas | detalhe). */
    ir(aba) {
      if (aba) this.aba = aba;
      const vis = document.getElementById('tab-' + TAB);
      if (vis && vis.style.display !== 'none') return this.abrir();
      if (typeof window.switchTab === 'function') window.switchTab(TAB, 'Orçamento de pessoal (Pessoas)');
    },
    abrir() {
      if (!this.D && !this.carregando) return this.carregar();
      if (this.D && !this.carregando && this.cicloId && this.D.qCiclo !== this.cicloId) { const id = this.cicloId; this.cicloId = this.D.qCiclo || ''; return this.trocarCiclo(id); }
      this.render();
    },

    async carregar() {
      this.carregando = true; this.erro = ''; this.render();
      try {
        if (!window.OrionStore || !window.OrionStore.pronto()) throw new Error('O banco do Integra ainda não carregou. Clique em Atualizar em alguns segundos.');
        if (!window.OrionNovoCiclos) throw new Error('A tela de Ciclos não carregou. Recarregue a página.');
        if (!M()) throw new Error('As contas do orçamento de pessoal não carregaram. Recarregue a página.');
        const [ciclos, dep, prem, fech] = await Promise.all([
          window.OrionNovoCiclos.lerCiclos(),
          window.OrionStore.ler('departamentos', null),
          window.OrionStore.ler(CHAVE_PREM, {}),
          window.OrionStore.ler('fechamento_meses', []).catch(() => ({ itens: [] }))
        ]);
        const cad = dep && dep.itens && (dep.itens.departamentos || []).length ? dep.itens : null;
        let grupo = [];
        if (cad && window.OrionNovoPremissas) { try { grupo = (await window.OrionNovoPremissas.planosDoGrupo(cad)).map((x) => x.plano); } catch (e) { grupo = []; } }
        this.D = { ciclos, cad, prem: { itens: prem.itens && typeof prem.itens === 'object' && !Array.isArray(prem.itens) ? prem.itens : {}, versao: prem.versao }, fech: (fech && fech.itens) || [], grupo0504: grupo, q: null };
        if (!this.ciclo()) {
          const c = ciclos.find((x) => x.situacao === 'aberto') || ciclos.find((x) => x.situacao === 'em_aprovacao') || ciclos[0];
          this.cicloId = c ? c.id : '';
        }
        await this.lerQuadro();
      } catch (e) { this.erro = e.message || String(e); }
      this.carregando = false;
      this.render();
    },
    async trocarCiclo(id) {
      if (this.sujo() && !(await this.confirmarSair())) return this.render();
      this.cicloId = id; this.pf = null; this.qe = null; this.det = null; this.qVer = '';
      this.carregando = true; this.render();
      try { await this.lerQuadro(); } catch (e) { this.erro = e.message || String(e); }
      this.carregando = false; this.render();
    },
    sujo() { return !!((this.pf && this.pf.sujo) || (this.qe && this.qe.sujo)); },
    async confirmarSair() {
      return window.MlJanela ? window.MlJanela.confirmar({ titulo: 'Sair sem salvar', texto: 'Há alterações não gravadas nesta tela. Sair e perder as alterações?', botao: 'Sair sem salvar', perigo: true }) : window.confirm('Sair sem salvar?');
    },
    async setAba(a) { this.aba = a; this.render(); },

    // ---------- quadro: leitura e gravação num lugar só ----------
    chaveQuadro(cicloId, ver) { return PREF_QUADRO + cicloId + (ver ? '__' + ver : ''); },
    /** Sufixo do documento de despesas de Pessoas que recebe a folha desta versão do quadro. */
    sufDoc() { return this.qVer ? '__' + this.qVer : ''; },
    async lerQuadro(cicloId) {
      const id = cicloId || this.cicloId;
      if (!id) { if (!cicloId) { this.D.q = null; this.D.qCiclo = ''; } return null; }
      if (!cicloId) await this.lerVersoesQuadro(id);
      const r = await window.OrionStore.ler(this.chaveQuadro(id, cicloId ? '' : this.qVer), null);
      const itens = r.itens && typeof r.itens === 'object' && !Array.isArray(r.itens) ? r.itens : { pessoas: [] };
      if (!Array.isArray(itens.pessoas)) itens.pessoas = [];
      const q = { itens, versao: r.versao, por: r.atualizadoPor, em: r.atualizadoEm };
      if (!cicloId) { this.D.q = q; this.D.qCiclo = id; this.qe = null; }
      return q;
    },
    /** Versões do quadro do ciclo (a principal e __v2, __v3… até a primeira que falta) e a versão que vale do documento de Pessoas. */
    async lerVersoesQuadro(id) {
      const vs = [{ ver: '', nome: 'Principal' }];
      for (let n = 2; n < 30; n++) {
        const r = await window.OrionStore.ler(this.chaveQuadro(id, 'v' + n), null);
        if (!r.versao) break;
        vs.push({ ver: 'v' + n, nome: (r.itens && r.itens.versao_nome) || 'Versão ' + n });
      }
      if (!vs.some((v) => v.ver === this.qVer)) this.qVer = '';
      let valendo = null;
      const Lv = window.OrionNovoLancamento, dp = this.depPessoas();
      if (Lv && Lv.valendo && dp) {
        try { valendo = Lv.valendo((await Lv.listar()).filter((x) => x.cicloId === id && x.tipo === 'DESPESAS' && String(x.departamento.id) === String(dp.id)))[0] || null; } catch (e) { valendo = null; }
      }
      this.D.qVersoes = vs; this.D.qValendo = valendo;
      return vs;
    },
    /** A versão do quadro cuja versão do documento de Pessoas é a que vale. */
    verValendo() {
      const v = this.D && this.D.qValendo;
      if (!v) return null;
      const m = String(v._id || '').match(/__(v\d+)$/);
      return m ? m[1] : '';
    },
    async trocarVersaoQuadro(v) {
      if (this.sujo() && !(await this.confirmarSair())) return this.render();
      this.qVer = v || ''; this.qe = null; this.det = null; this.lanc = null;
      this.carregando = true; this.render();
      try { await this.lerQuadro(); } catch (e) { this.erro = e.message || String(e); }
      this.carregando = false; this.render();
    },
    /** Copia a versão aberta do quadro (como está gravada) numa versão nova, para simular. */
    async novaVersaoQuadro() {
      if (!this.pode()) return;
      // com alteração sem gravar, explica e oferece gravar (antes só um aviso rápido no canto: parecia que o botão não fazia nada)
      if (this.pf && this.pf.sujo) {
        if (window.MlJanela) await window.MlJanela.confirmar({ titulo: 'Nova versão do quadro', texto: 'As Premissas de pessoal têm alterações não gravadas. Grave as premissas (aba Premissas de pessoal) antes de criar uma versão do quadro.', botao: 'Entendi' });
        else toast('Grave as Premissas de pessoal antes de criar uma versão.', 'error');
        return;
      }
      if (this.qe && this.qe.sujo) {
        const ok = window.MlJanela ? await window.MlJanela.confirmar({ titulo: 'Nova versão do quadro', texto: 'O quadro tem alterações não gravadas. A versão nova copia o quadro como está gravado: grave agora para a cópia já levar essas alterações.', botao: 'Gravar e criar a versão' })
          : window.confirm('O quadro tem alterações não gravadas. Gravar e criar a versão?');
        if (!ok) return;
        await this.salvarQ();
        if (this.qe && this.qe.sujo) return; // não gravou (o motivo já apareceu)
      }
      const atual = (this.D.qVersoes || []).find((v) => v.ver === this.qVer) || { nome: 'Principal' };
      const txt = `Copia o quadro "${atual.nome}" como está gravado. A versão nova lança numa versão própria do documento de despesas de Pessoas, que só entra nas leituras do orçamento quando a Controladoria definir como vigente.`;
      const nome = window.MlJanela ? await window.MlJanela.pedirTexto({ titulo: 'Nova versão do quadro', texto: txt, rotulo: 'Nome da versão (ex.: Desligar 50% em agosto)', botao: 'Criar versão' }) : window.prompt('Nome da versão');
      if (!nome || !String(nome).trim()) return;
      const nm = String(nome).trim().slice(0, 80);
      if ((this.D.qVersoes || []).some((v) => v.nome.toLowerCase() === nm.toLowerCase())) return toast('Já existe uma versão com esse nome.', 'error');
      const n = Math.max(1, ...(this.D.qVersoes || []).map((v) => Number(String(v.ver).slice(1)) || 1)) + 1;
      try {
        const src = await window.OrionStore.ler(this.chaveQuadro(this.cicloId, this.qVer), null);
        const it = src.itens && typeof src.itens === 'object' && !Array.isArray(src.itens) ? src.itens : { pessoas: [] };
        const agora = new Date().toISOString(), c = this.ciclo();
        const dados = { pessoas: JSON.parse(JSON.stringify(it.pessoas || [])), versao_nome: nm, versao_de: this.chaveQuadro(this.cicloId, this.qVer),
          historico: [{ em: agora, por: email(), acao: 'criar_versao', motivo: `Nova versão "${nm}" a partir de "${atual.nome}"` }] };
        if (c && c.simulacao) Object.assign(dados, { simulacao: true, simulacao_lote: c.simulacao_lote || 'apresentacao-2028' });
        await window.OrionStore.gravar(this.chaveQuadro(this.cicloId, 'v' + n), dados, 0);
        toast(`Versão "${nm}" do quadro criada.`);
        await this.trocarVersaoQuadro('v' + n);
      } catch (e) { toast(e.message || String(e), 'error'); }
    },
    htmlVersaoQuadro() {
      const vs = (this.D && this.D.qVersoes) || [{ ver: '', nome: 'Principal' }], vv = this.verValendo();
      const v = this.D && this.D.qValendo;
      const selo = vv === this.qVer && v ? '<span title="A versão do documento de Pessoas lançada por este quadro é a vigente" style="display:inline-block;padding:0 7px;border-radius:999px;background:#dcfce7;color:#166534;border:1px solid #86efac;font-size:0.62rem;font-weight:800">VIGENTE</span>'
        : v ? `<span title="Esta versão não entra nas leituras do orçamento" style="display:inline-block;padding:1px 8px;border-radius:999px;background:#fef3c7;color:#92400e;border:1px solid #fcd34d;font-size:0.66rem;font-weight:800">NÃO VIGENTE</span>` : '';
      return `<label>Versão do quadro<select onchange="OrionNovoPessoalApp.trocarVersaoQuadro(this.value)">${vs.map((x) => `<option value="${esc(x.ver)}"${x.ver === this.qVer ? ' selected' : ''}>${esc(x.nome)}${x.ver === vv && v ? ' · vigente' : ''}</option>`).join('')}</select></label>${selo}
        ${this.pode() ? '<button type="button" class="btn btn-outline" style="height:40px" onclick="OrionNovoPessoalApp.novaVersaoQuadro()" title="Copia este quadro para simular (ex.: desligamentos), sem mexer na versão vigente">+ Nova versão do quadro</button>' : ''}`;
    },
    /** Grava o quadro (confere a versão lida). itens = { pessoas, ... }. */
    async gravarQuadro(itens, versaoLida) {
      const c = this.ciclo();
      const dados = Object.assign({}, itens, c && c.simulacao ? { simulacao: true, simulacao_lote: c.simulacao_lote || 'apresentacao-2028' } : {});
      const v = await window.OrionStore.gravar(this.chaveQuadro(this.cicloId, this.qVer), dados, versaoLida);
      this.D.q = { itens: dados, versao: v, por: email(), em: new Date() };
      return v;
    },

    // ---------- premissas ----------
    abrirPremissas() {
      if (!this.pf || this.pf.cicloId !== this.cicloId) this.pf = { cicloId: this.cicloId, P: this.premissaGravada(), sub: (this.pf && this.pf.sub) || 'gerais', sujo: false, erros: {} };
    },
    valor(path) { return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), this.pf.P); },
    definir(path, v) {
      const ks = path.split('.'); let o = this.pf.P;
      for (let i = 0; i < ks.length - 1; i++) { if (o[ks[i]] == null) o[ks[i]] = /^\d+$/.test(ks[i + 1]) ? [] : {}; o = o[ks[i]]; }
      o[ks[ks.length - 1]] = v;
    },
    /** Muda um campo da premissa. tipo: pct | cent | reais | mes | bool | txt | plano. */
    setP(path, tipo, bruto, el) {
      let v = bruto;
      if (tipo === 'pct' || tipo === 'reais') { v = pctNum(bruto); if (Number.isNaN(v)) { if (el) el.classList.add('is-erro'); this.pf.erros[path] = true; return toast(`"${bruto}" não é um número. Ficou o valor anterior.`, 'error'); } }
      else if (tipo === 'cent') { if (String(bruto).trim() === '') v = null; else if (!C().numeroValido(bruto)) { if (el) el.classList.add('is-erro'); return toast(`"${bruto}" não é um número. Ficou o valor anterior.`, 'error'); } else v = C().centavosDigitado(bruto); }
      else if (tipo === 'mes') v = Number(bruto) || null;
      else if (tipo === 'bool') v = !!bruto;
      else v = String(bruto == null ? '' : bruto);
      if (el) { el.classList.remove('is-erro'); if (tipo === 'cent') el.value = v == null ? '' : C().fmtReais(v); if (tipo === 'pct') el.value = pctTxt(v); if (tipo === 'reais') el.value = reaisTxt(v); }
      delete this.pf.erros[path];
      this.definir(path, v);
      const antes = this.pf.sujo; this.pf.sujo = true;
      if (!antes || tipo === 'mes' || tipo === 'bool' || tipo === 'plano' || /\.tipo$/.test(path)) this.render();
    },
    inP(path, tipo, extra) {
      const v = this.valor(path), ro = this.pode() ? '' : ' disabled';
      const txt = tipo === 'cent' ? (v == null ? '' : C().fmtReais(v)) : tipo === 'pct' ? pctTxt(v) : tipo === 'reais' ? reaisTxt(v) : (v == null ? '' : v);
      const cls = 'npe-in' + (tipo === 'txt' ? '' : ' is-num');
      return `<input class="${cls}"${ro} value="${esc(txt)}" placeholder="${(extra && extra.ph) || 'a informar'}" onchange="OrionNovoPessoalApp.setP('${path}','${tipo}',this.value,this)"${extra && extra.style ? ` style="${extra.style}"` : ''}>`;
    },
    selMes(path, opc) {
      const v = Number(this.valor(path)) || '', ro = this.pode() ? '' : ' disabled';
      return `<select class="npe-in"${ro} onchange="OrionNovoPessoalApp.setP('${path}','mes',this.value,this)">${opc && opc.vazio ? `<option value="">${opc.vazio}</option>` : ''}${MESES_L.map((m, i) => `<option value="${i + 1}"${v === i + 1 ? ' selected' : ''}>${m}</option>`).join('')}</select>`;
    },
    chk(path, rot) {
      const ro = this.pode() ? '' : ' disabled';
      return `<label style="display:inline-flex;gap:6px;align-items:center;font-size:0.8rem;cursor:pointer"><input type="checkbox"${ro}${this.valor(path) ? ' checked' : ''} onchange="OrionNovoPessoalApp.setP('${path}','bool',this.checked,this)"> ${esc(rot)}</label>`;
    },
    selPlano(path, soGrupo) {
      const v = this.valor(path) || '', ro = this.pode() ? '' : ' disabled';
      const nomes = (this.D.cad && this.D.cad.nomesPlano) || {};
      const g = this.D.grupo0504 || [];
      const outros = Object.keys(nomes).filter((p) => g.indexOf(p) < 0).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
      const op = (p) => `<option value="${esc(p)}"${p === v ? ' selected' : ''}>${esc(p + ' ' + (nomes[p] || ''))}</option>`;
      return `<select class="npe-in"${ro} style="width:100%" onchange="OrionNovoPessoalApp.setP('${path}','plano',this.value,this)"><option value="">— não lançar —</option>
        ${g.length ? `<optgroup label="Grupo 05.04 Pessoal (Visão DFC)">${g.map(op).join('')}</optgroup>` : ''}
        ${!soGrupo ? `<optgroup label="Outros planos do cadastro">${outros.map(op).join('')}</optgroup>` : ''}
        ${v && !nomes[v] ? `<option value="${esc(v)}" selected>${esc(v)} (fora do cadastro)</option>` : ''}</select>`;
    },

    htmlPremissas() {
      this.abrirPremissas();
      const pf = this.pf, P = pf.P, pode = this.pode();
      const falta = M().faltas(P);
      const SUBS = [['gerais', 'Gerais'], ['encargos', 'Encargos por regime'], ['beneficios', 'Benefícios'], ['eventos', 'Eventos do ano'], ['tabelas', 'INSS e IR'], ['planos', 'Componente → plano'], ['reembolso', 'Centros reembolsáveis']];
      const semPlano = M().componentes(P).filter((c) => !(P.planos || {})[c.id]).length;
      const subs = SUBS.map(([k, t]) => `<button type="button" class="${pf.sub === k ? 'is-on' : ''}" onclick="OrionNovoPessoalApp.pf.sub='${k}';OrionNovoPessoalApp.render()">${t}${k === 'planos' && semPlano ? ` <span class="npe-alerta">(${semPlano} sem plano)</span>` : ''}</button>`).join('');
      const corpo = { gerais: () => this.premGerais(), encargos: () => this.premEncargos(), beneficios: () => this.premBenef(), eventos: () => this.premEventos(), tabelas: () => this.premTabelas(), planos: () => this.premPlanos(), reembolso: () => this.premReembolso() }[pf.sub]();
      const gravada = ((this.D.prem.itens || {})[this.cicloId]) || null;
      return `${falta.length ? `<div class="npe-falta"><b>Para calcular falta:</b> ${esc(falta.join(' · '))}.</div>` : ''}
        <div class="npe-sub">${subs}</div>${corpo}
        <div class="npe-pe">${pf.sujo ? '<span class="npe-sujo">● Alterações não gravadas</span>' : `<span class="onc-mini" style="margin-right:auto;font-size:0.74rem;color:#64748b">${gravada && gravada.pessoal ? `Gravada por ${esc(gravada.por || '–')} em ${esc(dataHoraBr(gravada.em))}` : 'Premissa de pessoal ainda não gravada neste ciclo.'}</span>`}
          ${pode && pf.sujo ? `<button type="button" class="btn btn-outline" onclick="OrionNovoPessoalApp.descartarP()">Descartar</button>` : ''}
          ${pode ? `<button type="button" class="btn btn-primary" onclick="OrionNovoPessoalApp.gravarP()"${pf.sujo && !this.salvando ? '' : ' disabled'}><i data-lucide="save"></i> ${this.salvando ? 'Gravando…' : 'Gravar premissas'}</button>` : ''}</div>`;
    },
    premGerais() {
      const P = this.pf.P;
      return `<div class="npe-bloco"><h4>Dissídio e reajustes</h4><p class="npe-exp">O dissídio vale do mês informado em diante, sobre o salário de todos os regimes. Não se aplica ao pró-labore.</p>
        <div class="npe-grid"><label class="npe-l">Mês do dissídio${this.selMes('dissidio.mes')}</label>
          <label class="npe-l">Dissídio (%)${this.inP('dissidio.pct', 'pct')}</label>
          <label class="npe-l">Mês do reajuste dos benefícios${this.selMes('reajusteBeneficiosMes')}<small>Antes deste mês vale o valor "antes"; dele em diante, o "depois".</small></label></div></div>
        <div class="npe-bloco"><h4>Salário mínimo de SP (base do pró-labore)</h4><p class="npe-exp">O mínimo de SP só sai em janeiro: no orçamento entra um valor estimado; quando sair, Pessoas troca aqui e o forecast recalcula. Pró-labore de cada diretor = mínimo × fator da pessoa (padrão 1, no Quadro).</p>
        <div class="npe-grid"><label class="npe-l">Salário mínimo de SP (R$)${this.inP('minimoSP.valor', 'cent')}</label>
          <label class="npe-l">Vigência (mês)${this.selMes('minimoSP.mes', { vazio: 'o ano todo' })}<small>Antes deste mês vale o valor anterior abaixo.</small></label>
          <label class="npe-l">Valor anterior (R$)${this.inP('minimoSP.anterior', 'cent', { ph: 'opcional' })}</label>
          <label class="npe-l">Situação<span style="height:36px;display:flex;align-items:center">${this.chk('minimoSP.estimado', 'Valor estimado (ainda não publicado)')}</span></label></div></div>
        <div class="npe-bloco"><h4>13º e PLR</h4>
        <div class="npe-grid"><label class="npe-l">Adiantamento do 13º${this.selMes('decimoAdiantMes')}<small>Metade do 13º proporcional até o mês.</small></label>
          <label class="npe-l">2ª parcela do 13º${this.selMes('decimoMes')}<small>13º do ano − adiantamento − INSS − IR. Desligado no ano: no mês da saída.</small></label>
          <label class="npe-l">Mês da PLR${this.selMes('plrMes')}<small>Quantas remunerações: na aba Encargos por regime.</small></label></div></div>
        <div class="npe-bloco"><h4>Observação</h4>${this.inP('obs', 'txt', { ph: 'opcional', style: 'width:100%' })}</div>`;
    },
    premEncargos() {
      const regs = [['CLT', 'CLT'], ['PJ', 'PJ'], ['DIR', 'Diretoria'], ['EST', 'Estagiário']];
      const lin = (rot, f, ajuda) => `<tr><td class="npe-quebra"><b>${rot}</b>${ajuda ? `<br><span class="onc-mini" style="font-size:0.68rem;color:#64748b">${ajuda}</span>` : ''}</td>${regs.map(([r]) => `<td class="is-cel">${f(r)}</td>`).join('')}</tr>`;
      const so = (lista, f) => (r) => (lista.indexOf(r) >= 0 ? f(r) : '<span style="color:#94a3b8;padding-left:6px">–</span>');
      const seg = (r) => { const t = this.valor(`regimes.${r}.seguro.tipo`) || 'valor', ro = this.pode() ? '' : ' disabled'; return `<div style="display:flex;gap:4px"><select class="npe-in" style="width:70px"${ro} onchange="OrionNovoPessoalApp.setP('regimes.${r}.seguro.tipo','txt',this.value,this)"><option value="pct"${t === 'pct' ? ' selected' : ''}>%</option><option value="valor"${t === 'valor' ? ' selected' : ''}>R$</option></select>${this.inP(`regimes.${r}.seguro.v`, t === 'pct' ? 'pct' : 'cent')}</div>`; };
      const rows = [
        lin('INSS da empresa (%)', so(['CLT', 'DIR', 'EST'], (r) => this.inP(`regimes.${r}.inssEmpresaPct`, 'pct')), 'CLT/estagiário: sobre salário + biênio + comissão. Diretoria: sobre a base abaixo.'),
        lin('FGTS (%)', so(['CLT', 'EST'], (r) => this.inP(`regimes.${r}.fgtsPct`, 'pct'))),
        lin('1/3 de férias (÷ 12, todo mês)', so(['CLT', 'PJ', 'EST'], (r) => this.chk(`regimes.${r}.feriasTerco`, 'sim')), '(salário + biênio) ÷ 3 ÷ 12'),
        lin('Seguro de vida', seg, '% do salário do mês ou R$ fixo por pessoa'),
        lin('Abono de permanência: % por ano de casa', so(['CLT'], (r) => this.inP(`regimes.${r}.abonoPct`, 'pct')), 'A partir de 12 meses, pela data de admissão. Sem encargos (fora da base do INSS, FGTS, férias e 13º). Quem tem biênio não recebe.'),
        lin('Abono de permanência: teto (%)', so(['CLT'], (r) => this.inP(`regimes.${r}.abonoTeto`, 'pct'))),
        lin('Diretoria: base do INSS (R$)', so(['DIR'], (r) => this.inP(`regimes.${r}.inssBase`, 'cent')), 'Ex.: o teto do INSS'),
        lin('Diretoria: INSS do colaborador (%)', so(['DIR'], (r) => this.inP(`regimes.${r}.inssColabPct`, 'pct')), 'Sai do salário (vai para o plano do INSS)'),
        lin('PLR (nº de remunerações)', (r) => this.inP(`regimes.${r}.plrQtd`, 'pct', { ph: '0' })),
        lin('Recebe 13º', (r) => this.chk(`regimes.${r}.decimo`, 'sim'))
      ].join('');
      return `<div class="npe-bloco"><h4>Encargos por regime</h4><p class="npe-exp">CLT e estagiário: INSS do colaborador pela tabela progressiva (aba INSS e IR) e IR retido. Biênio: valor fixo da pessoa (no Quadro), entra na base do INSS, FGTS, férias e 13º. PJ: contrato = salário (sem INSS e FGTS).</p>
        <div class="cc-scroll" style="max-height:none"><table class="cc-table npe-tab"><colgroup><col><col style="width:190px"><col style="width:190px"><col style="width:190px"><col style="width:190px"></colgroup>
        <thead><tr><th>Item</th>${regs.map(([, n]) => `<th>${n}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div></div>`;
    },
    premBenef() {
      const P = this.pf.P, ro = this.pode() ? '' : ' disabled';
      const regs = ['CLT', 'PJ', 'DIR', 'EST'];
      const rows = (P.beneficios || []).map((b, i) => `<tr><td class="is-cel">${this.inP(`beneficios.${i}.nome`, 'txt')}</td>
        <td class="is-cel"><select class="npe-in"${ro} onchange="OrionNovoPessoalApp.setP('beneficios.${i}.tipo','txt',this.value,this)"><option value="valor"${b.tipo !== 'pct' ? ' selected' : ''}>R$ por mês</option><option value="pct"${b.tipo === 'pct' ? ' selected' : ''}>% do salário</option></select></td>
        <td class="is-cel">${this.inP(`beneficios.${i}.antes`, b.tipo === 'pct' ? 'pct' : 'cent')}</td><td class="is-cel">${this.inP(`beneficios.${i}.depois`, b.tipo === 'pct' ? 'pct' : 'cent', { ph: 'igual' })}</td>
        <td class="is-cel">${regs.map((r) => `<label style="font-size:0.72rem;margin-right:6px;white-space:nowrap"><input type="checkbox"${ro}${(b.regimes || []).indexOf(r) >= 0 ? ' checked' : ''} onchange="OrionNovoPessoalApp.regimeBenef(${i},'${r}',this.checked)"> ${r === 'DIR' ? 'Dir.' : r === 'EST' ? 'Est.' : r}</label>`).join('')}</td>
        <td class="is-cel">${this.pode() && !M().BENEF_PADRAO.some((x) => x.id === b.id) ? `<button type="button" class="btn btn-outline" style="height:28px;padding:0 8px" onclick="OrionNovoPessoalApp.tirarItem('beneficios',${i})" title="Excluir"><span class="ico-lixeira" aria-hidden="true"></span></button>` : ''}</td></tr>`).join('');
      return `<div class="npe-bloco"><h4>Benefícios por regime (valor padrão por pessoa)</h4><p class="npe-exp">Valor antes e depois do mês do reajuste (aba Gerais). Cada pessoa pode ter um valor próprio no Quadro (ex.: vale transporte). "% do salário" usa o salário do mês de entrada, sem o dissídio (como o treinamento da planilha). Vaga entra com o valor padrão.</p>
        <div class="cc-scroll" style="max-height:none"><table class="cc-table npe-tab"><colgroup><col><col style="width:130px"><col style="width:130px"><col style="width:130px"><col style="width:250px"><col style="width:50px"></colgroup>
        <thead><tr><th>Benefício</th><th>Tipo</th><th class="is-right">Antes do reajuste</th><th class="is-right">Depois</th><th>Regimes</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
        ${this.pode() ? `<button type="button" class="btn btn-outline" style="margin-top:8px;height:36px" onclick="OrionNovoPessoalApp.novoItem('beneficios')">+ Benefício</button>` : ''}</div>`;
    },
    premEventos() {
      const P = this.pf.P, regs = [['CLT', 'CLT'], ['PJ', 'PJ'], ['DIR', 'Diretoria'], ['EST', 'Estagiário']];
      const rows = (P.eventos || []).map((e, i) => `<tr><td class="is-cel">${this.inP(`eventos.${i}.nome`, 'txt')}</td><td class="is-cel">${this.selMes(`eventos.${i}.mes`)}</td>
        ${regs.map(([r]) => `<td class="is-cel">${this.inP(`eventos.${i}.valor.${r}`, 'cent', { ph: '–' })}</td>`).join('')}
        <td class="is-cel">${this.pode() && !M().EVENT_PADRAO.some((x) => x.id === e.id) ? `<button type="button" class="btn btn-outline" style="height:28px;padding:0 8px" onclick="OrionNovoPessoalApp.tirarItem('eventos',${i})" title="Excluir"><span class="ico-lixeira" aria-hidden="true"></span></button>` : ''}</td></tr>`).join('');
      return `<div class="npe-bloco"><h4>Eventos do ano (valor por pessoa, uma vez no mês)</h4><p class="npe-exp">Uniformes: no mês do evento ou, para quem entra depois, no mês de entrada. Os outros só no mês do evento, para quem está ativo. Cada pessoa pode ter valor próprio no Quadro.</p>
        <div class="cc-scroll" style="max-height:none"><table class="cc-table npe-tab"><colgroup><col><col style="width:130px">${regs.map(() => '<col style="width:120px">').join('')}<col style="width:50px"></colgroup>
        <thead><tr><th>Evento</th><th>Mês</th>${regs.map(([, n]) => `<th class="is-right">${n}</th>`).join('')}<th></th></tr></thead><tbody>${rows}</tbody></table></div>
        ${this.pode() ? `<button type="button" class="btn btn-outline" style="margin-top:8px;height:36px" onclick="OrionNovoPessoalApp.novoItem('eventos')">+ Evento</button>` : ''}</div>`;
    },
    premTabelas() {
      const P = this.pf.P;
      const inss = (P.inss || []).map((f, i) => `<tr><td>${i + 1}ª faixa</td><td class="is-cel">${this.inP(`inss.${i}.ate`, 'reais')}</td><td class="is-cel">${this.inP(`inss.${i}.pct`, 'pct')}</td><td class="is-cel">${this.pode() ? `<button type="button" class="btn btn-outline" style="height:28px;padding:0 8px" onclick="OrionNovoPessoalApp.tirarItem('inss',${i})" title="Excluir"><span class="ico-lixeira" aria-hidden="true"></span></button>` : ''}</td></tr>`).join('');
      const ir = ((P.irrf || {}).faixas || []).map((f, i) => `<tr><td>${i + 1}ª faixa</td><td class="is-cel">${this.inP(`irrf.faixas.${i}.ate`, 'reais', { ph: 'acima (última)' })}</td><td class="is-cel">${this.inP(`irrf.faixas.${i}.pct`, 'pct')}</td><td class="is-cel">${this.inP(`irrf.faixas.${i}.deducao`, 'reais')}</td><td class="is-cel">${this.pode() ? `<button type="button" class="btn btn-outline" style="height:28px;padding:0 8px" onclick="OrionNovoPessoalApp.tirarItem('irrf.faixas',${i})" title="Excluir"><span class="ico-lixeira" aria-hidden="true"></span></button>` : ''}</td></tr>`).join('');
      return `<div class="npe-bloco"><h4>INSS do colaborador (tabela progressiva)</h4><p class="npe-exp">Cada faixa paga o % sobre a parte do salário (+ biênio) até o limite; acima da última faixa, o teto. É descontado do salário e vai, junto com o INSS da empresa, para o plano do INSS.</p>
        <div class="cc-scroll" style="max-height:none;max-width:640px"><table class="cc-table npe-tab"><colgroup><col style="width:90px"><col><col style="width:120px"><col style="width:50px"></colgroup>
        <thead><tr><th>Faixa</th><th class="is-right">Até (R$)</th><th class="is-right">%</th><th></th></tr></thead><tbody>${inss || '<tr><td colspan="4" style="text-align:center;padding:14px">Nenhuma faixa: Pessoas preenche.</td></tr>'}</tbody></table></div>
        ${this.pode() ? `<button type="button" class="btn btn-outline" style="margin-top:8px;height:36px" onclick="OrionNovoPessoalApp.novoItem('inss')">+ Faixa</button>` : ''}</div>
        <div class="npe-bloco"><h4>Imposto de renda retido</h4><p class="npe-exp">Base = salário + biênio − o maior entre o INSS do colaborador e o desconto simplificado; IR = base × % − dedução da faixa; depois a redução (salário até o 1º limite: até o valor máximo; até o 2º limite: a − b × salário). Vai para o plano do IRRF s/ folha.</p>
        <div class="cc-scroll" style="max-height:none;max-width:760px"><table class="cc-table npe-tab"><colgroup><col style="width:90px"><col><col style="width:110px"><col style="width:140px"><col style="width:50px"></colgroup>
        <thead><tr><th>Faixa</th><th class="is-right">Base até (R$)</th><th class="is-right">%</th><th class="is-right">Dedução (R$)</th><th></th></tr></thead><tbody>${ir || '<tr><td colspan="5" style="text-align:center;padding:14px">Nenhuma faixa: Pessoas preenche.</td></tr>'}</tbody></table></div>
        ${this.pode() ? `<button type="button" class="btn btn-outline" style="margin-top:8px;height:36px" onclick="OrionNovoPessoalApp.novoItem('irrf.faixas')">+ Faixa</button>` : ''}
        <div class="npe-grid" style="margin-top:12px"><label class="npe-l">Desconto simplificado (R$)${this.inP('irrf.simplificado', 'reais')}</label>
          <label class="npe-l">Redução: salário até (R$)${this.inP('irrf.reducao.ate1', 'reais')}</label><label class="npe-l">Redução máxima nessa faixa (R$)${this.inP('irrf.reducao.max1', 'reais')}</label>
          <label class="npe-l">Redução: salário até (2º limite, R$)${this.inP('irrf.reducao.ate2', 'reais')}</label><label class="npe-l">Redução no 2º limite: a (R$)${this.inP('irrf.reducao.a', 'reais')}</label><label class="npe-l">Redução no 2º limite: b (fator)${this.inP('irrf.reducao.b', 'pct')}</label></div></div>`;
    },
    premPlanos() {
      const P = this.pf.P;
      const rows = M().componentes(P).map((c) => `<tr><td><b>${esc(c.nome)}</b></td><td class="is-cel">${this.selPlano('planos.' + c.id)}</td></tr>`).join('');
      return `<div class="npe-bloco"><h4>Em que plano financeiro cada parte entra</h4><p class="npe-exp">Visão de caixa, como a planilha: salário = líquido (bruto − INSS do colaborador − IR); INSS = colaborador + empresa; IRRF s/ folha = IR retido; 13º: adiantamento = metade bruta e 2ª parcela = resto − INSS − IR. O custo total não muda: só o plano em que cada parte aparece. Componente sem plano não é lançado nas áreas (aparece como aviso).</p>
        <div class="cc-scroll" style="max-height:none;max-width:900px"><table class="cc-table npe-tab"><colgroup><col style="width:280px"><col></colgroup>
        <thead><tr><th>Componente</th><th>Plano financeiro</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
    },
    // ---------- centros reembolsáveis (22/12/2026: devolução da SPE, a mesma regra do acerto do Mútuo) ----------
    centrosSienge() { return (window.AppState && (window.AppState.cachedCostCenters || window.AppState.costCenters)) || []; },
    empDoCentro(cc) { const c = this.centrosSienge().find((x) => String(x.id) === String(cc)); return c ? String(c.idCompany != null ? c.idCompany : c.companyId || '') : ''; },
    nomeEmpresa(id) { const c = id ? ((window.AppState && window.AppState.companies) || []).find((x) => String(x.id) === String(id)) : null; return c ? String(c.tradeName || c.name || '') : ''; },
    /** Quem devolve o custo de um centro reembolsável (texto): a SPE dona do centro da obra. "" = não é reembolsável ou falta a obra. */
    quemDevolve(cc, P) {
      const x = M().centroReembolso(cc, P || this.premissa());
      return !x || !x.ccObra ? '' : x.quem || this.nomeEmpresa(this.empDoCentro(x.ccObra)) || this.nomeCc(x.ccObra) || 'centro ' + x.ccObra;
    },
    /** Selo REEMBOLSÁVEL com o nome de quem devolve. */
    seloRee(cc) {
      const q = this.quemDevolve(cc);
      return `<span class="npe-selo is-ree" title="${esc(q ? `${q} devolve o custo à Moura Leite no mesmo mês` : 'Falta escolher a obra em Premissas de pessoal › Centros reembolsáveis')}">REEMBOLSÁVEL${q ? ' · ' + esc(q) : ' · falta a obra'}</span>`;
    },
    /** Contas da devolução de um centro que o cadastro de Departamentos não libera para Pessoas: [{cc, plano}]. */
    contasPresas(x, P) {
      const cad = this.D && this.D.cad, dp = this.depPessoas(), re = (P || {}).reembolso || {};
      if (!cad || !dp) return [];
      const l = [[x.cc, re.plano]].concat(x.ccObra ? [[x.ccObra, x.planoSpe || M().PLANO_SPE], [x.cc, M().PLANO_ENTRADA]] : []);
      return l.filter(([cc, pl]) => pl && !C().lancamentoPermitido(cad, dp.id, cc, pl)).map(([cc, plano]) => ({ cc: String(cc), plano: String(plano) }));
    },
    /** Pessoas e vagas do quadro que passam pelo centro no ano. */
    genteDoCc(cc) {
      const l = this.q ? this.q().pessoas : ((this.D.q && this.D.q.itens.pessoas) || []);
      return l.map((p, i) => ({ p, i })).filter(({ p }) => !p.excluido && (String(p.cc) === String(cc) || (p.movs || []).some((m) => m.tipo === 'transferencia' && String(m.cc) === String(cc))));
    },
    premReembolso() {
      const P = this.pf.P, re = P.reembolso || (P.reembolso = { plano: '', centros: [] }), ro = this.pode();
      const nomeP = ({ p, i }) => (p.vaga ? `Vaga · ${p.cargo || 'sem cargo'}` : this.nomeVis(p, i));
      const rows = (re.centros || []).map((x, i) => {
        const g = this.genteDoCc(x.cc), quem = this.quemDevolve(x.cc, P), antigo = !x.ccObra && (x.obra || x.spe) ? `anotado antes: ${[x.obra, x.spe].filter(Boolean).join(' · ')}` : '';
        const nomes = g.map(nomeP).join(', ');
        return `<tr${x.ccObra ? '' : ' class="is-alerta"'}><td title="${esc(x.cc + ' ' + this.nomeCc(x.cc))}"><b>${esc(x.cc)}</b> ${esc(this.nomeCc(x.cc))}</td>
          <td class="npe-quebra">${quem ? `<b>${esc(quem)}</b>` : 'Escolha a obra ao lado'}${antigo ? `<br><span class="onc-mini">${esc(antigo)}</span>` : ''}</td>
          <td class="is-cel">${this.ccBotao(x.ccObra || '', ro ? `OrionNovoPessoalApp.escolherCc(this,{obra:${i}})` : '')}</td>
          <td class="is-cel">${x.ccObra ? this.selPlano(`reembolso.centros.${i}.planoSpe`).replace('<option value="">— não lançar —</option>', '') : ''}</td>
          <td class="npe-quebra" title="${esc(nomes)}">${g.length ? `<b>${g.length}</b> · ${esc(nomes)}` : '<span class="onc-mini">ninguém no quadro</span>'}</td>
          <td class="is-cel">${ro ? `<button type="button" class="btn btn-outline" style="height:28px;padding:0 8px" title="Tirar da lista" onclick="OrionNovoPessoalApp.tirarItem('reembolso.centros',${i})"><span class="ico-lixeira" aria-hidden="true"></span></button>` : ''}</td></tr>`;
      }).join('');
      // avisos: obra a escolher, obra da própria MLDU, conta presa no cadastro e centro de obra da MLDU com gente, fora da lista
      const av = [], cs = re.centros || [];
      if (cs.length && !re.plano) av.push('Escolha a <b>conta da despesa na Moura Leite</b>: sem ela o custo reembolsável não é lançado.');
      const semObra = cs.filter((x) => !x.ccObra);
      if (semObra.length) av.push(`Sem o centro da obra na SPE: <b>${semObra.map((x) => esc(x.cc)).join(', ')}</b>. A despesa é lançada, mas a devolução não.`);
      cs.filter((x) => x.ccObra && this.empDoCentro(x.ccObra) && this.empDoCentro(x.ccObra) === this.empDoCentro(x.cc)).forEach((x) => av.push(`O centro da obra <b>${esc(x.ccObra)}</b> é da mesma empresa do centro ${esc(x.cc)}: escolha o centro da SPE.`));
      const presas = [...new Set([].concat(...cs.map((x) => this.contasPresas(x, P).map((y) => y.plano))))];
      if (presas.length) av.push(`Conta não liberada para o departamento Pessoas no cadastro de Departamentos: <b>${presas.map((p) => esc(p + ' ' + this.nomePl(p))).join(', ')}</b>. A Controladoria precisa liberar antes de lançar.`);
      const naLista = new Set(cs.map((x) => String(x.cc))), pessoas = this.q ? this.q().pessoas : [];
      const fora = [...new Set(pessoas.filter((p) => !p.excluido).map((p) => String(p.cc || '')))].filter((cc) => cc && !naLista.has(cc) && !/^[79]/.test(cc) && /\bMLDU\b/i.test(this.nomeCc(cc)));
      if (fora.length) av.push(`Há gente em centro de obra da MLDU que não está na lista: <b>${fora.map((cc) => esc(cc + ' ' + this.nomeCc(cc))).join(', ')}</b>. Se a SPE devolve esse custo, inclua o centro.`);
      const entrada = M().PLANO_ENTRADA;
      return `<div class="npe-bloco"><h4>Funcionário reembolsável: a Moura Leite paga e a SPE devolve</h4>
        <ol class="npe-exp" style="margin:0 0 10px;padding-left:18px;line-height:1.6">
          <li><b>No Quadro</b>, cadastre a pessoa normalmente e escolha o centro da MLDU na obra. Não há nada a marcar na pessoa.</li>
          <li><b>Aqui</b>, confira se esse centro está na lista e qual SPE devolve. Toda pessoa do centro entra sozinha.</li>
          <li><b>No Lançar</b>, o Integra põe a despesa na Moura Leite, a despesa na SPE e a entrada da devolução, no mesmo mês e com o mesmo valor (a regra do acerto do Mútuo).</li></ol>
        ${av.map((t) => `<div class="npe-falta">${t}</div>`).join('')}
        <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end;margin-bottom:12px"><label class="npe-l" style="width:420px;max-width:100%">Conta da despesa na Moura Leite${this.selPlano('reembolso.plano')}</label>
          <div class="npe-l">Conta da entrada na Moura Leite<span style="height:36px;display:flex;align-items:center;font-weight:400;color:#1c2e24">${esc(entrada + ' ' + this.nomePl(entrada))}</span></div></div>
        <div class="cc-scroll" style="max-height:none"><table class="cc-table npe-tab"><colgroup><col><col style="width:190px"><col style="width:260px"><col style="width:240px"><col style="width:220px"><col style="width:46px"></colgroup>
        <thead><tr><th>Centro da MLDU (onde a pessoa está)</th><th>Quem devolve</th><th>Centro da obra na SPE</th><th>Conta da despesa na SPE</th><th>Pessoas neste centro</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="6" style="text-align:center;padding:14px;white-space:normal">Nenhum centro reembolsável. Use "Trazer do Mútuo" ou inclua um centro abaixo.</td></tr>'}</tbody></table></div>
        ${ro ? `<div style="margin-top:12px;display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end"><div style="width:520px;max-width:100%" id="npe-ree-inc"></div>
          <button type="button" class="btn btn-outline" style="height:40px" title="Traz os centros de folha e a SPE de cada um das configurações do Mútuo (Financeiro)" onclick="OrionNovoPessoalApp.trazerDoMutuo()"${this.lendoMutuo ? ' disabled' : ''}>${this.lendoMutuo ? 'Lendo o Mútuo…' : 'Trazer do Mútuo'}</button></div>` : ''}</div>`;
    },
    ligarReembolso() {
      const box = document.getElementById('npe-ree-inc');
      if (!box || !window.MlSelectUnico) return;
      const ja = ((this.pf.P.reembolso || {}).centros || []).map((x) => String(x.cc));
      const items = Object.keys((this.D.cad && this.D.cad.nomesCc) || {}).filter((cc) => ja.indexOf(cc) < 0).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true })).map((cc) => ({ id: cc, label: this.nomeCc(cc) }));
      box.innerHTML = window.MlSelectUnico.html({ id: 'npe-ree-cc', label: 'Incluir centro da MLDU', items, selectedId: '', largura: '100%' });
      window.MlSelectUnico.bind('npe-ree-cc', { onSelect: (id) => { if (!id) return; const re = this.pf.P.reembolso; re.centros = (re.centros || []).concat([{ cc: id, ccObra: '', planoSpe: M().PLANO_SPE }]); this.pf.sujo = true; this.render(); } });
      if (window.lucide) window.lucide.createIcons(); // a seta da lista entra depois do render
    },
    /** Na escolha da obra só aparecem centros de outra empresa (a SPE); sem a empresa no cadastro, o centro aparece. */
    centroDeOutraEmpresa(i, cc) {
      const x = ((this.pf.P.reembolso || {}).centros || [])[i], a = x ? this.empDoCentro(x.cc) : '', b = this.empDoCentro(cc);
      return !a || !b || a !== b;
    },
    /** Centro da obra na SPE escolhido na lista: guarda também o nome de quem devolve. */
    setObraRee(i, cc) {
      const x = ((this.pf.P.reembolso || {}).centros || [])[i];
      if (!x || !this.pode()) return;
      if (M().ehReembolsavel(cc, this.pf.P)) return toast('Esse é um centro reembolsável da lista. Escolha o centro da obra na SPE.', 'error');
      x.ccObra = String(cc); x.quem = this.nomeEmpresa(this.empDoCentro(cc)); if (!x.planoSpe) x.planoSpe = M().PLANO_SPE;
      this.pf.sujo = true; this.render();
    },
    /** Lê as empresas e centros do Mútuo (configuracoes "mutuo/estrutura", só leitura) e põe na lista os centros de folha. Só vale ao gravar as premissas. */
    async trazerDoMutuo() {
      if (!this.pode() || this.lendoMutuo) return;
      this.lendoMutuo = true; this.render();
      let msg = '', tipo = 'success';
      try {
        if (!window.DadosNucleo || !window.DadosNucleo.lerConfiguracao) throw new Error('O banco do Integra não está disponível.');
        let v = await window.DadosNucleo.lerConfiguracao('mutuo/estrutura');
        if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { v = null; } }
        const l = ((v && v.acerto) || []).filter((c) => c.tipo === 'folha' && c.titulo && Number(c.titulo.costCenterId));
        if (!l.length) throw new Error('O Mútuo não tem centros de folha gravados (Financeiro › Mútuo › Configurações).');
        const re = this.pf.P.reembolso || (this.pf.P.reembolso = { plano: '', centros: [] });
        re.centros = re.centros || [];
        let novos = 0, completos = 0; const difs = [];
        l.forEach((c) => (c.ccIds || []).forEach((id) => {
          const cc = String(id), ccObra = String(c.titulo.costCenterId), planoSpe = String(c.titulo.paymentCategoriesId || M().PLANO_SPE);
          const quem = String((((v.empresas || {})[c.empresa]) || {}).nome || '') || this.nomeEmpresa(this.empDoCentro(ccObra));
          const x = re.centros.find((y) => String(y.cc) === cc);
          if (!x) { re.centros.push({ cc, ccObra, planoSpe, quem }); novos++; }
          else if (!x.ccObra) { Object.assign(x, { ccObra, planoSpe, quem }); completos++; }
          else if (String(x.ccObra) !== ccObra || String(x.planoSpe || M().PLANO_SPE) !== planoSpe) difs.push(cc);
        }));
        if (!re.plano) { const p = String((l[0].planosDespesa || [])[0] || ''); if (p && this.nomePl(p)) { re.plano = p; completos++; } }
        if (novos || completos) this.pf.sujo = true;
        msg = novos || completos ? `${novos} centro(s) incluído(s)${completos ? ` e ${completos} campo(s) completado(s)` : ''}. Confira e clique em Gravar premissas.` : 'A lista já está igual ao Mútuo.';
        if (difs.length) { msg = `${novos || completos ? msg + ' ' : ''}Diferente do Mútuo e mantido como está: ${difs.join(', ')}.`; tipo = 'warning'; }
      } catch (e) { msg = e.message || String(e); tipo = 'error'; }
      this.lendoMutuo = false; this.render(); toast(msg, tipo);
    },
    regimeBenef(i, r, on) {
      const b = this.pf.P.beneficios[i]; const s = new Set(b.regimes || []);
      if (on) s.add(r); else s.delete(r);
      b.regimes = ['CLT', 'PJ', 'DIR', 'EST'].filter((x) => s.has(x));
      this.pf.sujo = true; this.render();
    },
    novoItem(lista) {
      const P = this.pf.P;
      if (lista === 'beneficios') P.beneficios.push({ id: 'b' + Date.now().toString(36), nome: 'Novo benefício', regimes: ['CLT'], tipo: 'valor', antes: null, depois: null });
      if (lista === 'eventos') P.eventos.push({ id: 'e' + Date.now().toString(36), nome: 'Novo evento', mes: 12, valor: {} });
      if (lista === 'inss') P.inss = (P.inss || []).concat([{ ate: null, pct: null }]);
      if (lista === 'irrf.faixas') { P.irrf = P.irrf || {}; P.irrf.faixas = (P.irrf.faixas || []).concat([{ ate: null, pct: null, deducao: 0 }]); }
      this.pf.sujo = true; this.render();
    },
    tirarItem(path, i) { const arr = this.valor(path); if (Array.isArray(arr)) { arr.splice(i, 1); this.pf.sujo = true; this.render(); } },
    async descartarP() {
      if (!(await (window.MlJanela ? window.MlJanela.confirmar({ titulo: 'Descartar alterações', texto: 'Voltar a premissa ao que está gravado?', botao: 'Descartar', perigo: true }) : window.confirm('Descartar?')))) return;
      this.pf = null; this.render();
    },
    async gravarP() {
      const pf = this.pf, c = this.ciclo();
      if (!pf || !this.pode() || this.salvando) return;
      if (Object.keys(pf.erros).length) return toast('Há campo com número inválido (em vermelho).', 'error');
      this.salvando = true; this.render();
      try {
        const r = await window.OrionStore.ler(CHAVE_PREM, {});
        const itens = Object.assign({}, r.itens && typeof r.itens === 'object' && !Array.isArray(r.itens) ? r.itens : {});
        const ant = itens[c.id] || null, agora = new Date().toISOString(), quem = email();
        const novo = Object.assign({}, ant || { cicloId: c.id }, {
          ciclo: this.rotulo(c), pessoal: clone(pf.P), por: quem, em: agora,
          dissidioMes: pf.P.dissidio.mes || 5, dissidioPct: pf.P.dissidio.pct,
          historico: ((ant && ant.historico) || []).concat(ant ? [{ em: agora, por: quem, antes: ant.pessoal ? { pessoal: ant.pessoal } : { dissidioMes: ant.dissidioMes, dissidioPct: ant.dissidioPct, planos: ant.planos } }] : []).slice(-15)
        }, c.simulacao ? { simulacao: true, simulacao_lote: c.simulacao_lote || 'apresentacao-2028' } : {});
        itens[c.id] = novo;
        const v = await window.OrionStore.gravar(CHAVE_PREM, itens, r.versao);
        this.D.prem = { itens, versao: v };
        this.pf = null;
        toast('Premissas de pessoal gravadas.');
      } catch (e) { toast(e.message || String(e), 'error'); }
      this.salvando = false; this.render();
    },

    // ---------- tela ----------
    render() {
      const root = this.root();
      if (!root) return;
      this.css();
      const cab = `<div class="onc-trilha">Órion › Orçamento e Forecast › Pessoas</div><h2 class="onc-tit">Orçamento de pessoal</h2>
        <p class="onc-sub">Quadro de pessoas da empresa toda, premissas e o orçado de diretoria até a pessoa. O Integra calcula e lança a folha nos documentos de despesas das áreas, que veem só o total por centro e plano.</p>
        <div class="npe-faixa">Fase de teste: use só dados fictícios até a tabela protegida do banco ficar pronta.</div>`;
      if (!this.podeVer()) { root.innerHTML = `<div class="onc-wrap">${cab}<div class="onc-aviso is-erro">Sem permissão para o orçamento de pessoal.</div></div>`; return; }
      if (!this.D) { root.innerHTML = `<div class="onc-wrap">${cab}${this.erro ? `<div class="onc-aviso is-erro">${esc(this.erro)}</div><button type="button" class="btn btn-primary" onclick="OrionNovoPessoalApp.carregar()">Tentar de novo</button>` : '<div class="onc-aviso is-info">Carregando…</div>'}</div>`; return; }
      if (!this.D.cad) { root.innerHTML = `<div class="onc-wrap">${cab}<div class="onc-aviso is-erro">O cadastro de Departamentos está vazio: o quadro precisa dele para achar o departamento de cada centro.</div></div>`; return; }
      const Ci = window.OrionNovoCiclos;
      const abas = [['quadro', 'Quadro de pessoas'], ['premissas', 'Premissas de pessoal'], ['detalhe', 'Orçamento de pessoal detalhado']].map(([k, t]) => `<button type="button" class="npe-aba ${this.aba === k ? 'is-on' : ''}" onclick="OrionNovoPessoalApp.setAba('${k}')">${t}</button>`).join('');
      const motivo = this.motivoSemEdicao();
      const barra = `<div class="onc-barra"><label>Ciclo<select onchange="OrionNovoPessoalApp.trocarCiclo(this.value)">${this.D.ciclos.map((c) => `<option value="${esc(c.id)}"${c.id === this.cicloId ? ' selected' : ''}>${esc(Ci.rotulo(c))} · ${esc((Ci.SITUACOES[c.situacao] || {}).nome || '')}</option>`).join('')}</select></label>
        ${this.ciclo() && !this.carregando ? this.htmlVersaoQuadro() : ''}
        <span class="onc-esp"></span><button type="button" class="btn btn-primary cc-atualizar" onclick="OrionNovoPessoalApp.atualizar()"><i data-lucide="refresh-cw"></i> Atualizar</button></div>`;
      let corpo = '';
      if (this.carregando) corpo = '<div class="onc-aviso is-info">Carregando…</div>';
      else if (!this.ciclo()) corpo = '<div class="onc-aviso is-info">Nenhum ciclo cadastrado. Crie um em Calendário e ciclos.</div>';
      else if (this.aba === 'premissas') corpo = this.htmlPremissas();
      else if (this.aba === 'quadro') corpo = this.htmlQuadro ? this.htmlQuadro() : '<div class="onc-aviso is-erro">O Quadro de pessoas não carregou. Recarregue a página.</div>';
      else corpo = this.htmlDetalhe ? this.htmlDetalhe() : '<div class="onc-aviso is-erro">O Detalhado não carregou. Recarregue a página.</div>';
      root.innerHTML = `<div class="onc-wrap">${cab}${this.erro ? `<div class="onc-aviso is-erro">${esc(this.erro)}</div>` : ''}${barra}<div class="npe-abas">${abas}</div>${motivo && this.ciclo() ? `<div class="onc-aviso is-info">${esc(motivo)}</div>` : ''}${corpo}</div>`;
      if (window.lucide) window.lucide.createIcons();
      if (this.aba === 'premissas' && this.pf && this.pf.sub === 'reembolso' && this.pode()) this.ligarReembolso();
      if (this.aba === 'quadro' && this.depoisQuadro) this.depoisQuadro();
      if (this.aba === 'detalhe' && this.depoisDetalhe) this.depoisDetalhe();
    },
    async atualizar() {
      if (this.sujo() && !(await this.confirmarSair())) return;
      this.pf = null; this.qe = null; this.det = null; this.D = null;
      this.carregar();
    }
  };

  window.OrionNovoPessoalApp = App;
  document.addEventListener('tabChanged', (e) => { if (e.detail === TAB) App.abrir(); });
})();
