/* Órion › Orçamento e Forecast › Receitas e resultado (18/12/2026, plano aprovado pelo Marcelo).
 *
 * O Integra calcula as receitas do ciclo e o que sai delas, sem planilha: carteira já existente (Sienge), vendas novas das
 * áreas, impostos, repasse de parceria e distribuição de lucro. Decisão do Marcelo: módulo novo dentro de Orçamento e
 * Forecast, SEM mexer nem mover o que o Israel fez (Novo forecast, Estimativas, Resultado de caixa) nem a Modelagem: aqui
 * só se reaproveitam as funções puras e os cadastros.
 *
 * Etapa 1 (esta): prévia da carteira e das vendas novas, sem gravar nada.
 *  - Carteira: OrionCarteiraProj (Modelagem Financeira) por empresa do cadastro de centros de custo: parcelas em aberto do
 *    Sienge (saldo de hoje) + correção no aniversário pelo índice do contrato; parte da empresa pelo % ML do centro.
 *    O resumo de cada empresa fica 24 h neste navegador (o mesmo da Modelagem).
 *  - Vendas novas: a versão VALENDO de cada documento de Vendas e distratos do ciclo, pela regra da aba "Receita das
 *    vendas" (entrada no mês da venda, parcelas Price; condições da tabela vigente, dos contratos do Sienge ou da viabilidade).
 * Etapa 2 (18/12/2026): impostos do Lucro Presumido por empresa (OrionAcompanhamentoCalc.impostosPresumido, a mesma regra
 *    da tela Estimativas/DFC, com as alíquotas da tela Fiscal) sobre carteira + vendas novas a 100%, só dos centros que entram
 *    na base da empresa (OrionObrasApp.entraNoImposto: centro de parceiro ou com "imposto pago pela empresa" desmarcado fica
 *    fora). Janeiro paga o PIS/COFINS de dezembro e o IRPJ/CSLL do 4º trimestre do ano anterior (carteira do ano anterior).
 *    A parcela em aberto vem inteira num centro no Sienge: antes da base, ratearParceria manda a parte do parceiro
 *    (100% − % ML) para o centro do parceiro, como o Sienge faz no recebimento; o imposto é o mesmo nas duas visões.
 * Etapa 3 (18/12/2026, decisão do Marcelo: regra B, a do Israel): repasse ao parceiro = % dele sobre o RESULTADO da obra
 *    (receitas − despesas pela Parametrização de parceiro), pago no mês seguinte. Sem copiar nem mudar o código do Israel:
 *    um objeto à parte (Object.create(OrcamentoRepassesApp)) roda o montarDfc dele com as linhas deste ciclo (carteira,
 *    vendas novas e impostos daqui + despesas das áreas nos documentos que valem). Conferido: com as linhas do orçamento V1
 *    o objeto à parte dá o mesmo repasse da aba Repasses nas 12 parcerias. Sociedades (distribuição aos sócios) ficam para a
 *    etapa 4. Janeiro (resultado de dezembro do ano anterior) fica fora.
 * Etapa 4 (18/12/2026): distribuição de lucro e aportes por empresa, regra do Caixa projetado da Modelagem com o cadastro
 *    Caixa mínimo e dividendos (OrionCaixaMinimo.regraEm): fluxo do mês (carteira + vendas novas − impostos − repasse −
 *    despesas das áreas, 100%) somado ao caixa; abaixo do mínimo, aporte (regra "aporte"); acima do mínimo + reserva dos
 *    déficits seguintes do ano, distribui. Saldo inicial (decisão do Marcelo): saldo bancário de hoje no Sienge (mesma
 *    leitura da Disponibilidade do Balanço, sem a conta 1-1), que a Controladoria pode trocar na tela (sem gravar até a
 *    etapa 5). A divisão por sócio vem da Parametrização de parceiro (sociedades).
 * Próximas etapas:
 * distribuição (cadastro de caixa mínimo) e "Lançar no orçamento" (linhas travadas, como a folha de Pessoas).
 * Permissão: sub_orion_novo_resultado_acessar (administrador sempre).
 */
(function () {
  'use strict';

  const TAB = 'orion-novo-resultado';
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const ABAS = [['previa', 'Prévia por empresa'], ['resultado', 'Resultado e caixa do ciclo'], ['carteira', 'Carteira'], ['vendas', 'Vendas novas'], ['impostos', 'Impostos'], ['repasse', 'Repasse de parceria'], ['distribuicao', 'Distribuição e caixa mínimo'], ['premissas', 'Premissas']];
  const ETAPA = {};
  const CHAVE_PREM = (cid) => 'orion_novo_resultado_' + cid;
  // contas de cada linha lançada (códigos do plano do Integra, só dígitos)
  const PL = { rec: '1010101', pis: '2040101', cofins: '2040102', irpj: '2040103', csll: '2040104', rep: '2020401', dist: '20701', aporte: '1050103' };
  const GRUPOS = [['rec', 'Carteira e vendas novas (receita de lotes, 1.01.01.01)'], ['imp', 'Impostos (PIS, COFINS, IRPJ e CSLL, 2.04.01.01 a 2.04.01.04)'], ['rep', 'Repasse de parceria (2.02.04.01)'], ['dist', 'Distribuição de lucro (2.07.01) e aporte (1.05.01.03)']];
  const OBS = 'Receitas e resultado (calculado)';
  const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function ehAdmin() { try { return typeof window.isCrmSuperAdmin === 'function' && !!window.isCrmSuperAdmin(); } catch (e) { return false; } }
  function temPerm(k) { try { return typeof window.hasCrmPerm === 'function' && !!window.hasCrmPerm(k); } catch (e) { return false; } }
  const K = () => window.OrionNovoResultadoCalc;
  const CP = () => window.OrionCarteiraProj;
  const L = () => window.OrionNovoLancamento;
  const soma = (a) => (a || []).reduce((s, v) => s + (Number(v) || 0), 0);
  const z = () => new Array(12).fill(0);
  const MESES_C = MESES;
  const dBr = (d) => String(d || '').slice(0, 10).split('-').reverse().join('/');
  const fmR = (r) => 'R$ ' + Math.round(Number(r) || 0).toLocaleString('pt-BR');
  /** R$ mil com 1 casa; zero = "–". */
  const fm = (c) => { const v = Math.round((Number(c) || 0) / 10000) / 10; return v ? v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '–'; };

  const CSS = `
  .nrs-tab td.is-right, .nrs-tab th.is-right { font-variant-numeric: tabular-nums; }
  .nrs-tab td.is-trav { background: #f1f5f9; color: #64748b; }
  .nrs-tab tr.nrs-emp td { background: #e7f6ee; color: #105436; font-weight: 700; cursor: pointer; }
  .nrs-tab tr.nrs-tot td { background: #105436; color: #fff; font-weight: 700; }
  .nrs-tab tr.nrs-sub td:first-child { padding-left: 18px; }
  .nrs-tab tr.nrs-prox td { color: #94a3b8; font-style: italic; }
  .nrs-prog { padding: 10px 12px; border: 1px solid #bae6fd; background: #f0f9ff; color: #075985; border-radius: 8px; margin-bottom: 10px; font-size: 0.8rem; }
  .nrs-fontes { display: flex; flex-wrap: wrap; gap: 4px; font-size: 0.68rem; color: #475569; white-space: normal; }
  .nrs-fontes span { border: 1px solid #e2e8f0; border-radius: 10px; padding: 1px 8px; background: #f8fafc; }
  .nrs-fontes span.is-sem { background: #fef2f2; border-color: #fecaca; color: #991b1b; }
  .nrs-prox-box { border: 1px dashed #cbd5e1; border-radius: 10px; padding: 18px; background: #f8fafc; color: #334155; font-size: 0.84rem; }`;

  const App = {
    D: null, R: null, carregando: false, calculando: false, erro: '', passo: '',
    aba: 'previa', cicloId: '', emp: '', visao: 'emp', abertos: new Set(), saldoEdit: {},

    podeVer() { return ehAdmin() || temPerm('sub_orion_novo_resultado_acessar'); },
    css() {
      if (window.OrionNovoCiclosApp && window.OrionNovoCiclosApp.css) window.OrionNovoCiclosApp.css();
      if (window.OrionNovoCentralApp && window.OrionNovoCentralApp.css) window.OrionNovoCentralApp.css();
      if (!document.getElementById('nrs-css')) { const st = document.createElement('style'); st.id = 'nrs-css'; st.textContent = CSS; document.head.appendChild(st); }
    },
    abrir() { this.css(); if (!this.D && !this.carregando) this.carregar(); else this.render(); },
    ir() { if (typeof window.switchTab === 'function') window.switchTab(TAB, 'Receitas e resultado (Orçamento e Forecast)'); },

    centros() { return (window.AppState && (window.AppState.cachedCostCenters || window.AppState.costCenters)) || []; },
    empDoCc(cc) { const c = this.centros().find((x) => String(x.id) === String(cc)); return c ? String(c.idCompany != null ? c.idCompany : c.companyId || '') : ''; },
    nomeCc(cc) { const c = this.centros().find((x) => String(x.id) === String(cc)); return c ? c.name : ''; },
    nomeEmp(id) { const c = ((window.AppState && window.AppState.companies) || []).find((x) => String(x.id) === String(id)); return c ? (c.tradeName || c.name) : 'Empresa ' + id; },
    empresas() { return [...new Set(this.centros().map((c) => String(c.idCompany != null ? c.idCompany : c.companyId || '')).filter(Boolean))].sort((a, b) => Number(a) - Number(b)); },
    ciclo() { return ((this.D && this.D.ciclos) || []).find((c) => c.id === this.cicloId) || null; },
    travados() {
      const c = this.ciclo(), Lc = L();
      const n = c && Lc && Lc.mesesRealizado ? Number(Lc.mesesRealizado(c)) || 0 : 0;
      return new Set(Array.from({ length: n }, (_, i) => i + 1));
    },

    async carregar() {
      this.carregando = true; this.erro = ''; this.render();
      try {
        if (!window.OrionNovoCiclos || !L()) throw new Error('A seção ainda não carregou. Clique em Atualizar em alguns segundos.');
        const [ciclos, docs, dep, fech] = await Promise.all([window.OrionNovoCiclos.lerCiclos(), L().listar(),
          window.OrionStore.ler('departamentos', null).catch(() => ({ itens: null })), window.OrionStore.ler('fechamento_meses', []).catch(() => ({ itens: [] }))]);
        this.D = { ciclos, docs, cad: (dep && dep.itens) || null, fech: (fech && fech.itens) || [] };
        if (!ciclos.some((c) => c.id === this.cicloId)) {
          const c = ciclos.find((x) => x.situacao === 'aberto') || ciclos.find((x) => x.situacao === 'em_aprovacao') || ciclos[0];
          this.cicloId = c ? c.id : '';
        }
        await this.lerPrem();
      } catch (e) { this.erro = e.message || String(e); }
      this.carregando = false; this.render();
    },
    setCiclo(id) { this.cicloId = id; this.R = null; this.P = null; this.saldoEdit = {}; this.render(); this.lerPrem().then(() => this.render()); },
    setEmp(v) { this.emp = v; this.render(); },
    setVisao(v) { this.visao = v; this.render(); },
    setAba(a) { this.aba = a; this.render(); },
    abrirEmp(e) { if (this.abertos.has(e)) this.abertos.delete(e); else this.abertos.add(e); this.render(); },

    /** Lê a carteira no Sienge (empresa escolhida ou todas) e monta as vendas novas do ciclo. Não grava nada. */
    async calcular(forcar) {
      const c = this.ciclo();
      if (!c || this.calculando) return;
      if (!CP() || !K() || !window.OrionReceitaVendas) { this.erro = 'As contas da carteira ou da receita das vendas não carregaram. Recarregue a página.'; return this.render(); }
      this.calculando = true; this.erro = ''; this.passo = 'Lendo os índices de correção…'; this.render();
      const ano = Number(c.ano), R = { cicloId: c.id, ano, emp: {}, vendas: null, em: new Date(), sigInad: this.sigInad() };
      this.R = R;
      try {
        if (forcar) CP()._taxas = null;
        R.tx = await CP().taxas();
        await this.lerFotoCobranca();
        const emps = this.emp ? [this.emp] : this.empresas();
        for (let i = 0; i < emps.length; i++) {
          const e = emps[i];
          this.passo = `Lendo a carteira de ${this.nomeEmp(e)} no Sienge (${i + 1} de ${emps.length}). A primeira leitura de cada empresa leva de segundos a poucos minutos; depois fica 24 h neste navegador.`;
          this.render();
          try {
            const r = await CP().lerEmpresa(e, forcar);
            const grupos = [...new Set(Object.values(r.meses).flatMap((m) => Object.keys(m)))];
            const F = CP().fatores(R.tx, grupos, r.dataBase.slice(0, 7));
            R.emp[e] = { c: r, a: K().carteiraAno(r, F, ano, (cc) => CP().percCc(cc)), ant: K().carteiraAno(r, F, ano - 1, (cc) => CP().percCc(cc)) };
            this.sugerirInad(e, r);
            const inad = this.inad(e); // inadimplência das Premissas (vazio = 0%): reduz o que a carteira recebe
            if (inad) [R.emp[e].a, R.emp[e].ant].forEach((A2) => Object.values(A2.porCc).forEach((o) => { ['tot', 'emp'].forEach((k) => { if (o[k]) o[k] = o[k].map((v) => Math.round(v * (1 - inad / 100))); }); }));
            R.emp[e].inad = inad;
          } catch (err) { R.emp[e] = { erro: err.message || String(err) }; }
        }
        this.passo = 'Montando a receita das vendas novas (condições das tabelas vigentes e dos contratos do Sienge)…'; this.render();
        R.vendas = await this.vendasNovas(c);
        this.passo = 'Calculando os impostos (Lucro Presumido, alíquotas da tela Fiscal)…'; this.render();
        R.imp = this.impostos(R);
        this.passo = 'Calculando o repasse de parceria (regra da aba Repasses, Parametrização de parceiro)…'; this.render();
        R.rep = await this.repasses(R, c);
        this.passo = 'Lendo o saldo de caixa de hoje no Sienge e o cadastro de caixa mínimo…'; this.render();
        await this.lerSaldos(R);
        R.sigInad = this.sigInad();
      } catch (e) { this.erro = e.message || String(e); }
      this.calculando = false; this.passo = ''; this.render();
    },

    /** Receita das vendas novas: a versão que vale de cada documento de Vendas e distratos do ciclo. */
    async vendasNovas(c) {
      const Lc = L(), Calc = window.OrionOrcamentoCalc, RV = window.OrionReceitaVendas;
      const docs = (Lc.valendo ? Lc.valendo(this.D.docs) : this.D.docs).filter((d) => d.cicloId === c.id && d.tipo === 'VENDAS');
      const grade = [];
      docs.forEach((d) => Calc.vendasParaGrade(d.vendas || []).forEach((l) => grade.push(Object.assign(l, { _doc: d }))));
      // condições pela mesma cascata da aba "Receita das vendas" (sem mexer no código dela: um objeto à parte)
      const H = Object.create(window.OrionOrcamentosApp || {});
      H.edicao = { grade }; H.render = () => {};
      if (H.carregarCondicoesVendas) { try { await H.carregarCondicoesVendas(); } catch (e) { /* segue sem condição */ } }
      const por = new Map();
      grade.forEach((l) => { if (!por.has(l.cc)) por.set(l.cc, { cc: l.cc, nome: l.cc_nome || this.nomeCc(l.cc), linhas: [], docs: new Set() }); por.get(l.cc).linhas.push(l); por.get(l.cc).docs.add(l._doc); });
      const lista = [];
      por.forEach((p) => {
        const r = RV.receitaDoEmpreendimento(p.linhas, (n) => (H.condicaoVenda ? H.condicaoVenda(p.cc, n) : null));
        const pc = CP().percCc(p.cc).p;
        lista.push(Object.assign({}, p, { r, emp: this.empDoCc(p.cc), pEmp: pc, docs: [...p.docs].map((d) => ({ id: d._id, dep: d.departamento.nome, versao: Lc.nomeVersao ? Lc.nomeVersao(d) : '', status: d.status })) }));
      });
      return { lista: lista.sort((a, b) => String(a.cc).localeCompare(String(b.cc), 'pt-BR', { numeric: true })), docs: docs.length };
    },

    /** Alíquotas do Lucro Presumido da tela Fiscal (as mesmas da tela Estimativas e do DFC). */
    aliquotas() {
      try { if (window.OrionObrasApp && window.OrionObrasApp.aliquotasFiscal) return window.OrionObrasApp.aliquotasFiscal(); } catch (e) { /* abaixo */ }
      try { if (window.FiscalApp && window.FiscalApp.aliquotas) return window.FiscalApp.aliquotas(); } catch (e) { /* padrão da regra */ }
      return {};
    },
    /** O centro entra na base de imposto da empresa? Mesma regra da tela Estimativas (via OrionObrasApp). */
    entraImposto(cc, e) {
      try { if (window.OrionObrasApp && window.OrionObrasApp.entraNoImposto) return window.OrionObrasApp.entraNoImposto(cc, this.nomeCc(cc), e); } catch (err) { /* abaixo */ }
      return !/parce(ir|ri)/i.test(this.nomeCc(cc));
    },
    /** Centros irmãos da obra de um centro (mesmos 3 primeiros dígitos): principal (sem "parceria" no nome, de preferência
     *  terminado em 00 ou o número anterior) e o do parceiro ("parceria"/"parceiro" no nome), com o % ML do centro. */
    infoParceria(cc) {
      const c = String(cc), ob = c.slice(0, 3), e = this.empDoCc(c), parc = (n) => /parce(ir|ri)/i.test(n || '');
      const irmaos = this.centros().filter((x) => String(x.id).length === c.length && String(x.id).slice(0, 3) === ob && this.empDoCc(x.id) === e);
      const ehParc = parc(this.nomeCc(c));
      const principal = ehParc ? (irmaos.find((x) => String(x.id) === String(Number(c) - 1) && !parc(x.name)) || irmaos.find((x) => /00$/.test(String(x.id)) && !parc(x.name))) : { id: c };
      const parceiro = ehParc ? { id: c } : (irmaos.find((x) => String(x.id) === String(Number(c) + 1) && parc(x.name)) || irmaos.filter((x) => parc(x.name)).length === 1 && irmaos.find((x) => parc(x.name)));
      return { p: CP().percCc(c).p, principal: principal ? String(principal.id) : '', parceiro: parceiro ? String(parceiro.id) : '' };
    },
    /** Carteira e vendas novas de uma empresa a 100%, já divididas entre a empresa e o parceiro (ratearParceria). */
    recebiveisRateados(R, e) {
      const E = R.emp[e] || {}, cart = {}, vend = {}, ant = {};
      if (E.a) Object.entries(E.a.porCc).forEach(([cc, o]) => { cart[cc] = o.tot; });
      if (E.ant) Object.entries(E.ant.porCc).forEach(([cc, o]) => { ant[cc] = o.tot; });
      ((R.vendas && R.vendas.lista) || []).filter((x) => x.emp === e).forEach((x) => { vend[x.cc] = K().somaV([vend[x.cc], x.r.total]); });
      const info = (cc) => this.infoParceria(cc);
      return { cart: K().ratearParceria(cart, info), vend: K().ratearParceria(vend, info), ant: K().ratearParceria(ant, info) };
    },
    /** Impostos por empresa: { e: { porCc: { cc: { pc[12], ic[12] } }, fora: [cc], antSem } } em centavos, a 100%. */
    impostos(R) {
      const AC = window.OrionAcompanhamentoCalc, out = { ali: this.aliquotas(), emp: {} };
      if (!AC || !AC.impostosPresumido) { out.erro = 'A regra de impostos (OrionAcompanhamentoCalc) não carregou.'; return out; }
      const emps = new Set(Object.keys(R.emp));
      ((R.vendas && R.vendas.lista) || []).forEach((x) => { if (x.emp) emps.add(x.emp); });
      emps.forEach((e) => {
        const E = R.emp[e] || {}, rr = this.recebiveisRateados(R, e);
        const b = K().basesImposto({ ano: R.ano, cart: rr.cart, cartAnt: rr.ant, vendas: rr.vend, entra: (cc) => this.entraImposto(cc, e) });
        const imp = AC.impostosPresumido({ [e]: b.bases }, out.ali);
        // a mesma regra sem COFINS e sem IRPJ dá só o PIS e a CSLL: separa os quatro planos do lançamento
        const soPC = K().impostosAno(AC.impostosPresumido({ [e]: b.bases }, Object.assign({}, out.ali, { cofins: 0, irpj: 0, adicional: 0 })), R.ano);
        // meses do 4º trimestre do ano anterior antes da posição da carteira não estão na base de janeiro
        const db = E.c ? E.c.dataBase.slice(0, 7) : '';
        const porCc = K().impostosAno(imp, R.ano);
        Object.entries(porCc).forEach(([cc, o]) => { const x = soPC[cc] || { pc: z(), ic: z() }; o.pis = x.pc; o.csll = x.ic; });
        out.emp[e] = { porCc, fora: b.fora, antSem: db && db > (R.ano - 1) + '-10' ? db : '', base: K().somaV(Object.entries(rr.cart).concat(Object.entries(rr.vend)).filter(([cc]) => this.entraImposto(cc, e)).map(([, a]) => a)) };
      });
      return out;
    },

    appPar() { return typeof ParametrizacaoParceiroApp !== 'undefined' ? ParametrizacaoParceiroApp : window.ParametrizacaoParceiroApp; }, // eslint-disable-line no-undef
    /** Parcerias da Parametrização de parceiro, lidas do banco sem gravar nada (o loadItems da tela dela pode gravar). */
    async parcerias() {
      if (this._parts) return this._parts;
      const P = this.appPar();
      if (!P || !window.DadosNucleo) throw new Error('A Parametrização de parceiro não carregou.');
      const snap = await window.DadosNucleo.lerConfig('partner_parametrizations');
      const raw = snap.exists() ? snap.data().list : null;
      const lista = (typeof raw === 'string' ? JSON.parse(raw) : raw) || [];
      this._parts = lista.map((p) => (P.normalizeItem ? P.normalizeItem(JSON.parse(JSON.stringify(p))) : p));
      return this._parts;
    },
    /** Repasse por parceria pela regra do Israel (montarDfc num objeto à parte), com as linhas deste ciclo. */
    async repasses(R, c) {
      const out = { cards: [], erro: '', despesasDocs: 0 };
      try {
        if (window.crmCarregarGrupoSobDemanda) await window.crmCarregarGrupoSobDemanda('orcamento');
        // as duas são "const" no escopo global (não ficam em window)
        const Rep = typeof OrcamentoRepassesApp !== 'undefined' ? OrcamentoRepassesApp : window.OrcamentoRepassesApp; // eslint-disable-line no-undef
        const P = this.appPar();
        if (!Rep || !Rep.montarDfc || !P) throw new Error('A regra de repasse (aba Repasses) não carregou.');
        const parts = await this.parcerias();
        const docs = this.docsDespesas(c.id);
        out.despesasDocs = docs.filter((d) => d.tipo === 'DESPESAS').length;
        const desp = [];
        docs.forEach((d) => this.linhasDespesa(d).forEach((l) => desp.push(l)));
        const linhas = {};
        const linhasDe = (e) => {
          e = String(e);
          if (linhas[e]) return linhas[e];
          const I = (R.imp && R.imp.emp[e]) || {}, rr = this.recebiveisRateados(R, e);
          linhas[e] = K().linhasRepasse({ e, cart: rr.cart, vendas: rr.vend, imp: I.porCc || {}, despesas: desp.filter((l) => this.empDoCc(l.cc) === e) });
          return linhas[e];
        };
        const H = Object.create(Rep);
        H.selectedCompanyIds = []; H.linhasDaEmpresa = linhasDe; H.linhasDez2026 = () => [];
        const emps = new Set(Object.keys(R.emp));
        const salvo = P.items;
        P.items = parts; // OrcEst.parcerias() lê daqui (lucro da empresa 13 na 12); volta no finally
        try {
          parts.forEach((p, i) => {
            if (!emps.has(String(p.companyId))) return;
            const card = H.montarDfc(p, linhasDe(p.companyId), i);
            const cent = (a) => (a || []).map((v) => Math.round((Number(v) || 0) * 100));
            out.cards.push({ id: card.id, nome: card.nome, emp: String(card.companyId), kind: card.kind, sociedade: card.sociedade,
              resultado: cent(card.variacao), dist: card.distribuicao.map((r) => ({ id: r.id, nome: r.nome, m: cent(r.m) })),
              pessoas: (card.pessoas || []).map((x) => ({ nome: x.nome, pct: x.pct, m: cent(x.m) })) });
          });
        } finally { P.items = salvo; }
      } catch (e) { out.erro = e.message || String(e); }
      return out;
    },

    /** Saldo bancário de hoje no Sienge por empresa (sem a conta 1-1, como a Disponibilidade do Balanço) e o cadastro de
     *  caixa mínimo. Também guarda as despesas das áreas por empresa (documentos de despesas vigentes no ciclo). */
    async lerSaldos(R) {
      R.saldo = {}; R.desp = {};
      try { if (window.OrionCaixaMinimo) await window.OrionCaixaMinimo.carregar(); } catch (e) { R.cmErro = e.message || String(e); }
      // Caixa no início do ano (decisão do Marcelo, 18/12/2026): ano do ciclo até o ano corrente = como fechou (saldo do Sienge
      // em 31/12 do ano anterior); ano futuro = como vai fechar (saldo de hoje + variação de caixa do DFC gerencial do Integra
      // nos meses que faltam: realizado, forecast vigente ou orçamento, a mesma leitura da Modelagem Financeira).
      const hoje = new Date().toISOString().slice(0, 10), S = window.SiengeApiService, anoHoje = Number(hoje.slice(0, 4));
      const futuro = R.ano > anoHoje, dataSaldo = futuro ? hoje : `${R.ano - 1}-12-31`;
      let proj = null;
      if (futuro) {
        this.passo = `Projetando o caixa até dez/${R.ano - 1} pelo DFC gerencial do Integra (forecast vigente ou orçamento)…`; this.render();
        try { proj = await this.projecaoDfc(anoHoje, R.ano - 1, Number(hoje.slice(5, 7))); } catch (err) { proj = { erro: err.message || String(err) }; }
      }
      await Promise.all(Object.keys(R.emp).map(async (e) => {
        try {
          if (!S || !S.getAccountBalances) throw new Error('leitura do Sienge indisponível');
          const l = await S.getAccountBalances(dataSaldo, { showLast: true, rethrow: true, companyId: String(e) });
          const v = Math.round((l || []).filter((b) => String(b.companyId) === String(e) && String(b.accountNumber) !== '1-1').reduce((s2, b) => s2 + (Number(b.amount) || 0), 0) * 100);
          if (!futuro) R.saldo[e] = { v, data: dataSaldo, fonte: 'fechou' };
          else if (proj && !proj.erro) { const p = proj.porEmp[e] || 0; R.saldo[e] = { v: v + p, data: hoje, fonte: 'proj', hoje: v, proj: p, ate: R.ano - 1, desc: proj.desc }; }
          else R.saldo[e] = { v, data: hoje, fonte: 'hoje', aviso: 'sem a projeção do DFC' + (proj && proj.erro ? ': ' + proj.erro : '') };
        } catch (err) { R.saldo[e] = { v: null, erro: err.message || String(err) }; }
      }));
      this.lerDespesas(R);
    },
    /** Variação de caixa (linha 12 do DFC gerencial, centavos) por empresa, dos meses depois do mês de hoje até dez do anoFim. */
    async projecaoDfc(anoHoje, anoFim, mesHoje) {
      if (typeof window.crmCarregarGrupoSobDemanda === 'function') await window.crmCarregarGrupoSobDemanda('orcamento');
      if (!window.OrionDfcBase) throw new Error('o motor do DFC gerencial não carregou');
      const porEmp = {}, desc = [];
      for (let ano = anoHoje; ano <= anoFim; ano++) {
        const ini = ano === anoHoje ? mesHoje : 0; // meses (índice) que ainda não estão no saldo de hoje
        if (ini > 11) continue;
        const E = window.OrionDfcBase.criar('__nrs' + ano, '__nrs_nada');
        E.render = () => {};
        E.ano = String(ano);
        await E.carregarBase();
        if (E.anos().indexOf(Number(ano)) < 0) throw new Error(`o DFC gerencial não tem orçamento nem forecast de ${ano}`);
        await E.calcular();
        if (E.erro) throw new Error(E.erro);
        const { porId } = E.grupos(), corte = E.C().corteForecast(E.fechamento, String(ano));
        const LINHA12 = ['01', '02', '04', '05', '07', '09', '11'];
        E.folhas(true).forEach((f) => {
          const g = porId[f.gid]; if (!g) return;
          const cod = String(g.name || g.nome || '').split(' ')[0];
          if (LINHA12.indexOf(cod.slice(0, 2)) < 0) return;
          const temFc = f.fc.some((x) => x);
          for (let i = ini; i < 12; i++) porEmp[f.emp] = (porEmp[f.emp] || 0) + (i < corte ? f.real[i] : temFc ? f.fc[i] : f.orc[i]);
        });
        desc.push(`${MESES_C[ini]}–dez/${String(ano).slice(2)}${E.versaoAtual && E.versaoAtual() ? ' (' + E.versaoAtual() + ')' : ''}`);
      }
      return { porEmp, desc: desc.join(' + ') || 'nada a projetar' };
    },
    /** Última foto da Cobrança (Dashboard de inadimplência): vencido por empresa, em reais. */
    async lerFotoCobranca() {
      if (this._fotoCob !== undefined) return;
      this._fotoCob = null;
      try {
        const l = window.DadosCobranca ? await window.DadosCobranca.tabela('inadimplencia_snapshots').listar({ ordem: ['date', 'desc'], limite: 5 }) : [];
        const f = (l || []).find((d) => d && d.date && Number(d.total_value) > 1000);
        if (!f) return;
        let dj = f.data_json; if (typeof dj === 'string') { try { dj = JSON.parse(dj); } catch (e) { dj = {}; } }
        const venc = {}; ((dj && dj.companies) || []).forEach((c) => { venc[String(c.company_id != null ? c.company_id : c.id)] = Number(c.value != null ? c.value : c.total_value) || 0; });
        this._fotoCob = { data: String(f.date).slice(0, 10), venc };
      } catch (e) { this._fotoCob = null; }
    },
    /** % sugerido = vencido da empresa na foto ÷ (vencido + carteira em aberto a vencer lida do Sienge). */
    sugerirInad(e, r) {
      this.inadSug = this.inadSug || {};
      const F = this._fotoCob, venc = F ? Number(F.venc[String(e)]) || 0 : 0;
      let aberto = 0; Object.values((r && r.meses) || {}).forEach((m) => Object.values(m).forEach((v) => { aberto += Number(v) || 0; }));
      if (!F || !(aberto > 0)) { delete this.inadSug[e]; return; } // sem carteira a vencer não há o que reduzir
      this.inadSug[e] = { pct: Math.round((venc / (venc + aberto)) * 10000) / 100, data: F.data, venc, aberto };
    },
    /** Documentos vigentes do ciclo que entram como despesa das áreas: os de despesas e as receitas que andam com as despesas de Pessoas. */
    docsDespesas(cid) { const Lc = L(); return (Lc.valendo ? Lc.valendo(this.D.docs) : this.D.docs).filter((d) => d.cicloId === cid && (d.tipo === 'DESPESAS' || (d.tipo === 'RECEITAS' && d.par_despesas))); },
    /** Linhas que contam: tudo nas despesas; nas receitas de Pessoas, só a devolução da SPE lançada pelo Quadro (entra abatendo, sem imposto). */
    linhasDespesa(d) { return (d.linhas || []).filter((l) => d.tipo === 'DESPESAS' || l.origem === 'pessoas'); },
    /** Despesas das áreas por empresa (R.desp) e por empresa × departamento (R.despDep), dos DESPESAS que valem no ciclo. */
    lerDespesas(R) {
      R.desp = {}; R.despDep = {};
      const Lc = L();
      this.docsDespesas(R.cicloId).forEach((d) => this.linhasDespesa(d).forEach((l) => {
        if (l.origem === 'resultado') return;
        const e = this.empDoCc(l.cc); if (!e) return;
        const sinal = String(l.plano || '').charAt(0) === '1' ? -1 : 1; // conta de receita num documento de despesas entra como entrada
        const o = R.desp[e] || (R.desp[e] = z());
        const dd = (R.despDep[e] || (R.despDep[e] = {})), k = String(d.departamento.id);
        const od = dd[k] || (dd[k] = { dep: d.departamento.nome, versao: Lc.nomeVersao ? Lc.nomeVersao(d) : '', m: z() });
        (l.m || []).forEach((v, i) => { if (i < 12) { o[i] += sinal * (Number(v) || 0); od.m[i] += sinal * (Number(v) || 0); } });
      }));
    },
    saldoIni(e) {
      if (this.saldoEdit[e] != null) return { v: this.saldoEdit[e], fonte: 'digitado' };
      const s = this.R && this.R.saldo && this.R.saldo[e];
      return s && s.v != null ? Object.assign({}, s, { fonte: s.fonte || 'hoje' }) : { v: null, fonte: '', erro: s && s.erro };
    },
    /** De onde vem o caixa no início do ano, em palavras. */
    fonteSaldo(s0) {
      if (!s0 || s0.v == null) return '';
      if (s0.fonte === 'digitado') return 'digitado';
      if (s0.fonte === 'fechou') return 'como fechou: Sienge em ' + dBr(s0.data);
      if (s0.fonte === 'proj') return `como vai fechar dez/${String(s0.ate).slice(2)}: Sienge hoje R$ ${fm(s0.hoje)} mil + DFC ${s0.desc} R$ ${fm(s0.proj)} mil`;
      return 'Sienge em ' + dBr(s0.data) + (s0.aviso ? ' (' + s0.aviso + ')' : '');
    },
    setSaldo(e, txt) {
      const t = String(txt || '').trim();
      if (!t) delete this.saldoEdit[e];
      else { const n = Number(t.replace(/[R$\s.]/g, '').replace(',', '.')); if (Number.isFinite(n)) this.saldoEdit[e] = Math.round(n * 1000) * 100; }
      this.render();
    },
    /** Distribuição de uma empresa no ano (100%): fluxo, aportes, distribuição e saldo. Sem saldo inicial ou sem regra: null. */
    distEmp(e) {
      const R = this.R; if (!R || !R.saldo) return null;
      const s0 = this.saldoIni(e), CM = window.OrionCaixaMinimo, ano = R.ano;
      const cart = K().somaV(Object.values((R.emp[e] && R.emp[e].a && R.emp[e].a.porCc) || {}).map((o) => o.tot));
      const vend = K().somaV(((R.vendas && R.vendas.lista) || []).filter((x) => x.emp === e).map((x) => x.r.total));
      const imp = this.impEmp(e), rp = this.repEmp(e), desp = (R.desp && R.desp[e]) || z();
      const fluxo = cart.map((v, i) => v + vend[i] - imp[i] - rp[i] - desp[i]);
      const regra = (i) => {
        const ym = ano + '-' + String(i + 1).padStart(2, '0');
        const r = CM && CM.temVersao && CM.temVersao() ? CM.regraEm(e, ym) : null;
        if (!r || (r.desde && ym < r.desde)) return null;
        return { tipo: r.tipo, min: Math.round((r.minDepois && ym >= r.minDepois.desde ? r.minDepois.v : r.min) * 100), versao: r.versao };
      };
      const temRegra = Array.from({ length: 12 }, (_, i) => regra(i)).find(Boolean) || null;
      const d = s0.v == null ? null : K().distribuicao({ fluxo, saldo0: s0.v, regra });
      return { s0, fluxo, cart, vend, imp, rp, desp, regra: temRegra, d };
    },
    /** Distribuição (−) e aporte (+) de uma empresa no ano, para a Prévia. */
    distLiq(e) {
      const x = this.distEmp(e);
      return x && x.d && x.regra ? x.d.aporte.map((v, i) => v - x.d.dist[i]) : z();
    },

    // ---------- números por empresa ----------
    /** Carteira de uma empresa no ano (12 meses), na visão escolhida. */
    cartEmp(e) {
      const E = this.R && this.R.emp[e];
      if (!E || !E.a) return z();
      return K().somaV(Object.values(E.a.porCc).map((o) => (this.visao === 'emp' ? o.emp : o.tot)));
    },
    vendasEmp(e) {
      const V = this.R && this.R.vendas;
      if (!V) return z();
      return K().somaV(V.lista.filter((x) => x.emp === String(e)).map((x) => (this.visao === 'emp' ? x.r.total.map((v) => Math.round(v * x.pEmp)) : x.r.total)));
    },
    /** Impostos de uma empresa (12 meses, positivo = saída): q = 'pc' (PIS/COFINS), 'ic' (IRPJ/CSLL) ou os dois. */
    impEmp(e, q) {
      const I = this.R && this.R.imp && this.R.imp.emp[e];
      if (!I) return z();
      // a base já é só a parte da empresa (ratearParceria): o mesmo valor nas duas visões
      return K().somaV(Object.entries(I.porCc).flatMap(([, o]) => (q ? [o[q]] : [o.pc, o.ic])));
    },
    /** Repasse aos parceiros de uma empresa (12 meses, positivo = pago ao parceiro), sem as sociedades (etapa 4). */
    repEmp(e) {
      const Rr = this.R && this.R.rep;
      if (!Rr) return z();
      return K().somaV(Rr.cards.filter((x) => x.emp === String(e) && !x.sociedade).flatMap((x) => x.dist.map((r) => r.m)));
    },
    empsComDado() {
      const R = this.R; if (!R) return [];
      const s = new Set(Object.keys(R.emp));
      ((R.vendas && R.vendas.lista) || []).forEach((x) => { if (x.emp) s.add(x.emp); });
      return [...s].filter((e) => !this.emp || e === this.emp).sort((a, b) => Number(a) - Number(b));
    },

    // ---------- desenho ----------
    render() {
      const root = document.getElementById(TAB + '-root');
      if (!root) return;
      this.css();
      const cab = `<div class="onc-trilha">Órion › Orçamento e Forecast</div><h2 class="onc-tit">Receitas e resultado</h2>
        <p class="onc-sub">O Integra calcula as receitas do ciclo e o que sai delas, sem planilha: carteira já existente (Sienge), vendas novas das áreas, impostos, repasse de parceria e distribuição de lucro. Depois de conferir, "Lançar no orçamento" põe as linhas travadas nos documentos do ciclo (como a folha de Pessoas). As telas do Israel (Novo forecast, Estimativas, Resultado de caixa) e a Modelagem não mudam.</p>`;
      if (!this.podeVer()) { root.innerHTML = `<div class="onc-wrap">${cab}<div class="onc-aviso is-erro">Sem permissão para Receitas e resultado.</div></div>`; return; }
      if (!this.D) { root.innerHTML = `<div class="onc-wrap">${cab}${this.erro ? `<div class="onc-aviso is-erro">${esc(this.erro)}</div>` : '<div class="onc-aviso is-info">Carregando…</div>'}</div>`; return; }
      const Ci = window.OrionNovoCiclos, c = this.ciclo();
      const abas = `<div class="nct-abas">${ABAS.map(([k, t]) => `<button type="button" class="nct-aba ${this.aba === k ? 'is-on' : ''}" onclick="OrionNovoResultadoApp.setAba('${k}')">${t}</button>`).join('')}</div>`;
      const pos = this.R && Object.values(this.R.emp).find((x) => x.c);
      const barra = `<div class="onc-barra"><label>Ciclo<select onchange="OrionNovoResultadoApp.setCiclo(this.value)">${this.D.ciclos.map((x) => `<option value="${esc(x.id)}"${x.id === this.cicloId ? ' selected' : ''}>${esc(Ci.rotulo(x))} · ${esc((Ci.SITUACOES[x.situacao] || {}).nome || '')}</option>`).join('')}</select></label>
        ${window.MlSelectUnico ? window.MlSelectUnico.html({ id: 'nrs-emp', label: 'Empresa', items: this.empresas().map((e) => ({ id: e, label: this.nomeEmp(e) })), selectedId: this.emp || 'TODAS', todos: { id: 'TODAS', label: 'Todas as empresas' }, largura: '380px' }) : `<label>Empresa<select onchange="OrionNovoResultadoApp.setEmp(this.value)"><option value="">Todas</option>${this.empresas().map((e) => `<option value="${esc(e)}"${e === this.emp ? ' selected' : ''}>${esc(e + ' · ' + this.nomeEmp(e))}</option>`).join('')}</select></label>`}
        <label>Visão<select onchange="OrionNovoResultadoApp.setVisao(this.value)"><option value="emp"${this.visao === 'emp' ? ' selected' : ''}>Parte da empresa (% ML do centro)</option><option value="tot"${this.visao === 'tot' ? ' selected' : ''}>100% (com a parte do parceiro)</option></select></label>
        <span class="onc-esp"></span>${pos ? `<span class="onc-mini">Carteira: posição do Sienge em ${esc(pos.c.dataBase.split('-').reverse().join('/'))}</span>` : ''}
        <button type="button" class="btn btn-outline" style="height:40px" onclick="OrionNovoResultadoApp.calcular(${this.R ? 'true' : 'false'})"${this.calculando || !c ? ' disabled' : ''}>${this.R ? 'Calcular de novo (relê o Sienge)' : 'Calcular'}</button>
        ${(() => { const m = this.motivoSemLancar(); return `<button type="button" class="btn btn-primary" style="height:40px" title="${esc(m || 'Prévia do que vai para os documentos do ciclo; nada grava antes de confirmar')}" onclick="OrionNovoResultadoApp.previaLancar()"${m ? ' disabled' : ''}>Lançar no orçamento</button>`; })()}</div>${this.motivoSemLancar() && this.R && !this.calculando ? `<div class="onc-mini" style="margin:-4px 0 8px;text-align:right">Lançar: ${esc(this.motivoSemLancar())}</div>` : ''}`;
      let corpo = '';
      if (this.calculando) corpo = `<div class="nrs-prog">${esc(this.passo || 'Calculando…')}</div>`;
      if (!c) corpo += '<div class="onc-aviso is-info">Nenhum ciclo cadastrado. Crie um em Calendário e ciclos.</div>';
      else if (this.aba === 'premissas') corpo += this.htmlPremissas();
      else if (this.aba === 'resultado' && this.R) corpo += this.htmlResultadoCiclo();
      else if (ETAPA[this.aba]) corpo += this.htmlProxima(this.aba);
      else if (!this.R) corpo += `<div class="onc-aviso is-info">Escolha o ciclo e a empresa e clique em <b>Calcular</b>. A carteira é lida no Sienge (a mesma leitura da Modelagem Financeira) e as vendas novas vêm da versão vigente de Vendas e distratos do ciclo. Calcular não grava nada; só o Lançar no orçamento grava, depois da prévia.</div>`;
      else if (this.aba === 'carteira') corpo += this.htmlCarteira();
      else if (this.aba === 'vendas') corpo += this.htmlVendas();
      else if (this.aba === 'impostos') corpo += this.htmlImpostos();
      else if (this.aba === 'repasse') corpo += this.htmlRepasse();
      else if (this.aba === 'distribuicao') corpo += this.htmlDistribuicao();
      else corpo += this.htmlPrevia();
      const desat = c ? this.desatualizado(c.id, this.D.docs, this.P && this.P.itens) : null;
      const faixa = desat ? `<div class="onc-aviso" style="background:#fef9c3;border:1px solid #fde047;color:#713f12;margin-bottom:8px;white-space:normal"><b>O resultado lançado no orçamento é de antes de uma troca de versão:</b> ${desat.map(esc).join(' · ')}. Repasse, distribuição e caixa dependem das despesas das áreas: clique em Calcular de novo e em Lançar no orçamento.</div>` : '';
      root.innerHTML = `<div class="onc-wrap">${cab}${this.erro ? `<div class="onc-aviso is-erro">${esc(this.erro)}</div>` : ''}${faixa}${this.htmlEtapas(c)}${abas}${barra}${corpo}</div>`;
      if (window.MlSelectUnico && document.getElementById('nrs-emp')) window.MlSelectUnico.bind('nrs-emp', { onSelect: (id) => this.setEmp(id === 'TODAS' ? '' : String(id)) });
      if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
    },
    /** Em que etapa do ciclo cada parte deste módulo é feita (pedido do Marcelo, 18/12/2026); a de hoje fica destacada. Não bloqueia nada. */
    htmlEtapas(c) {
      if (!c) return '';
      const Ci = window.OrionNovoCiclos, et = Ci && Ci.etapaAtual ? Ci.etapaAtual(c) : null;
      const hoje = et && et.status === 'em' && et.etapa ? et.etapa.chave : '';
      const pz = {}; ((Ci && Ci.prazos ? Ci.prazos(c) : []) || []).forEach((p) => { pz[p.chave] = p; });
      const passo = (k, nome, txt) => { const p = pz[k], on = hoje === k;
        return `<span style="padding:4px 10px;border-radius:8px;border:1px solid ${on ? '#1b8253' : '#e2e8f0'};background:${on ? '#e7f6ee' : '#f8fafc'};color:${on ? '#105436' : '#475569'}">${on ? '● ' : ''}<b>${esc(nome)}</b>${p && p.inicio ? ` <span style="font-size:0.66rem">(${esc(dBr(p.inicio).slice(0, 5))} a ${esc(dBr(p.fim).slice(0, 5))})</span>` : ''}: ${esc(txt)}</span>`; };
      return `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;font-size:0.72rem;margin:0 0 8px">${passo('premissas', 'Premissas', 'preencher a aba Premissas')}<span>›</span>${passo('consolidacao', 'Consolidação', 'com as áreas aprovadas, Calcular e Lançar no orçamento')}<span>›</span>${passo('oficial', 'Versão oficial', 'conferir as versões vigentes e fechar o ciclo')}${hoje && ['premissas', 'consolidacao', 'oficial'].indexOf(hoje) < 0 ? `<span class="onc-mini">hoje o ciclo está em ${esc(et.etapa.nome)}</span>` : ''}</div>`;
    },
    thMeses() {
      const trav = this.travados();
      return MESES.map((m, i) => `<th class="is-right" title="${trav.has(i + 1) ? 'Realizado do forecast: no lançamento estes meses ficam como estão no documento' : ''}">${m}${trav.has(i + 1) ? ' ·real' : ''}</th>`).join('');
    },
    tdsCaixa(cx) { return cx ? this.tdsMeses(cx).replace(/<td class="is-right">[^<]*<\/td>$/, `<td class="is-right">${fm(cx[11])}</td>`) : MESES.map(() => '<td class="is-right">–</td>').join('') + '<td class="is-right">–</td>'; },
    tdsMeses(arr, neg) {
      const trav = this.travados();
      return arr.map((v, i) => `<td class="is-right${trav.has(i + 1) ? ' is-trav' : ''}">${fm(neg ? -v : v)}</td>`).join('') + `<td class="is-right">${fm(neg ? -soma(arr) : soma(arr))}</td>`;
    },
    colgroup(n) { return `<colgroup><col style="width:${n || 330}px">${MESES.map(() => '<col>').join('')}<col style="width:96px"></colgroup>`; },
    avisoTrav() {
      const t = this.travados();
      return t.size ? `<div class="onc-mini" style="margin-top:6px">Meses em cinza (${[...t].map((m) => MESES[m - 1]).join(', ')}) são realizado neste forecast: aqui aparece a projeção só para conferência; o Lançar no orçamento não mexe nesses meses.</div>` : '';
    },

    htmlPrevia() {
      const emps = this.empsComDado(), visT = this.visao === 'emp' ? 'parte da empresa' : '100%';
      let tC = z(), tV = z(), tI = z(), tR = z(), tD = z();
      const tot = this.visao === 'tot';
      const linhas = emps.map((e) => {
        const E = this.R.emp[e], cart = this.cartEmp(e), vend = this.vendasEmp(e), imp = this.impEmp(e), rp = this.repEmp(e), dl = this.distLiq(e);
        cart.forEach((v, i) => { tC[i] += v; }); vend.forEach((v, i) => { tV[i] += v; }); imp.forEach((v, i) => { tI[i] += v; }); rp.forEach((v, i) => { tR[i] += v; }); dl.forEach((v, i) => { tD[i] += v; });
        const ent = cart.map((v, i) => v + vend[i] - imp[i] + (tot ? dl[i] - rp[i] : 0)), ab = this.abertos.has(e);
        const erro = E && E.erro ? `<tr><td colspan="14" style="color:#b91c1c;white-space:normal">Carteira não lida: ${esc(E.erro)}</td></tr>` : '';
        return `<tr class="nrs-emp" onclick="OrionNovoResultadoApp.abrirEmp('${esc(e)}')"><td title="${esc(this.nomeEmp(e))}">${ab ? '▾' : '▸'} ${esc(e + ' · ' + this.nomeEmp(e))}</td>${this.tdsMeses(ent)}</tr>${ab ? `${erro}
          <tr class="nrs-sub"><td>Carteira (parcelas a receber + correção)</td>${this.tdsMeses(cart)}</tr>
          <tr class="nrs-sub"><td>Vendas novas (versão vigente de Vendas e distratos)</td>${this.tdsMeses(vend)}</tr>
          <tr class="nrs-sub"><td>(−) Impostos: PIS, COFINS, IRPJ, CSLL</td>${this.tdsMeses(imp, true)}</tr>
          <tr class="nrs-sub"${tot ? '' : ' style="color:#94a3b8"'}><td title="${tot ? '' : 'Na visão parte da empresa a parte do parceiro já está fora (% ML do centro): o repasse aparece só para conferência e não é descontado.'}">(−) Repasse de parceria${tot ? '' : ' (só conferência)'}</td>${this.tdsMeses(rp, true)}</tr>
          <tr class="nrs-sub"${tot ? '' : ' style="color:#94a3b8"'}><td title="Cadastro Caixa mínimo e dividendos; saldo inicial na aba Distribuição">(−) Distribuição de lucro / (+) aporte${tot ? '' : ' (só conferência)'}</td>${this.tdsMeses(dl)}</tr>` : ''}`;
      }).join('');
      const kp = (v, t) => `<div class="nct-kpi"><b>${v}</b><span>${t}</span></div>`;
      const cards = `<div class="nct-kpis">${kp(fm(soma(tC)), 'carteira a receber no ano (R$ mil)')}${kp(fm(soma(tV)), 'vendas novas no ano (R$ mil)')}${kp(fm(-soma(tI)), 'impostos no ano (R$ mil)')}${kp(fm(-soma(tR)), 'repasse aos parceiros no ano (R$ mil)')}${kp(fm(soma(tD)), 'distribuição (−) / aporte (+) no ano (R$ mil)')}</div>`;
      return `${cards}<div class="cc-scroll" style="max-height:62vh"><table class="cc-table nrs-tab">${this.colgroup()}
        <thead><tr><th>${tot ? 'Entradas − impostos − repasse − distribuição + aporte' : 'Entradas menos impostos'}, por empresa · R$ mil · ${visT}</th>${this.thMeses()}<th class="is-right">Ano</th></tr></thead>
        <tbody>${linhas || '<tr><td colspan="14" style="text-align:center;padding:24px;white-space:normal">Nenhuma empresa com carteira ou vendas novas no ano do ciclo.</td></tr>'}</tbody>
        <tfoot><tr class="nrs-tot"><td>Total (carteira + vendas novas − impostos${tot ? ' − repasse − distribuição + aporte' : ''})</td>${this.tdsMeses(tC.map((v, i) => v + tV[i] - tI[i] + (tot ? tD[i] - tR[i] : 0)))}</tr></tfoot></table></div>
        <div class="onc-mini" style="margin-top:6px">Clique na empresa para abrir as linhas. Despesas das áreas não aparecem aqui (estão nos documentos delas); entram só no caixa da aba Distribuição. ${tot ? '' : 'Na visão "parte da empresa" a parte do parceiro já está fora pelo % ML do centro: repasse e distribuição aparecem só para conferência. '}</div>${this.avisoTrav()}`;
    },

    htmlCarteira() {
      const emps = Object.keys(this.R.emp).filter((e) => !this.emp || e === this.emp).sort((a, b) => Number(a) - Number(b));
      const chave = this.visao === 'emp' ? 'emp' : 'tot';
      let tot = z(), depois = 0;
      const linhas = emps.map((e) => {
        const E = this.R.emp[e];
        if (E.erro) return `<tr class="nrs-emp"><td>${esc(e + ' · ' + this.nomeEmp(e))}</td><td colspan="13" style="color:#b91c1c;white-space:normal">${esc(E.erro)}</td></tr>`;
        const ccs = Object.keys(E.a.porCc).sort((a, b) => String(a).localeCompare(String(b), 'pt-BR', { numeric: true }));
        const te = K().somaV(ccs.map((cc) => E.a.porCc[cc][chave]));
        te.forEach((v, i) => { tot[i] += v; }); depois += E.a.depois[chave];
        const ab = this.abertos.has(e);
        return `<tr class="nrs-emp" onclick="OrionNovoResultadoApp.abrirEmp('${esc(e)}')"><td title="${esc(this.nomeEmp(e))} · ${E.c.contratos} contrato(s) em aberto">${ab ? '▾' : '▸'} ${esc(e + ' · ' + this.nomeEmp(e))} <span style="font-weight:400">(${E.c.contratos.toLocaleString('pt-BR')} contratos)</span></td>${this.tdsMeses(te)}</tr>
          ${ab ? ccs.map((cc) => { const o = E.a.porCc[cc], p = CP().percCc(cc); return `<tr class="nrs-sub"><td title="${esc(cc + ' ' + this.nomeCc(cc))} · parte da empresa ${Math.round(p.p * 1000) / 10}%${p.cad ? '' : ' (sem % ML no cadastro: 100%)'}">${esc(cc)} ${esc(this.nomeCc(cc))} <span style="color:#64748b">${Math.round(p.p * 1000) / 10}%</span></td>${this.tdsMeses(o[chave])}</tr>`; }).join('') : ''}
          ${ab && E.a.depois[chave] ? `<tr class="nrs-sub"><td colspan="14" style="color:#64748b">Depois de dezembro: R$ ${fm(E.a.depois[chave])} mil</td></tr>` : ''}`;
      }).join('');
      const tx = this.R.tx || { fonte: {} };
      const fontes = Object.keys(tx.fonte || {}).map((k) => { const f = tx.fonte[k]; const pj = [...new Set(Object.values(f.proj || {}))]; return `<span><b>${esc(k)}</b>: ${esc(f.real)}; ${esc(pj.slice(0, 2).join('; '))}</span>`; }).join('');
      return `<div class="onc-mini" style="margin-bottom:6px">Mesma regra da Modelagem Financeira: parcelas em aberto dos contratos no Sienge (saldo de hoje, já corrigido), com vencimento de hoje em diante; as vencidas e não pagas ficam fora. No mês de aniversário, o saldo é corrigido pela soma das 12 taxas do índice do contrato. Parte da empresa = % ML do centro (Cadastros › Centros de custo). Sem desconto de inadimplência (vira premissa opcional por empresa na etapa 5, vazia = 0%).</div>
        <div class="cc-scroll" style="max-height:60vh"><table class="cc-table nrs-tab">${this.colgroup()}
        <thead><tr><th>Carteira · R$ mil · ${this.visao === 'emp' ? 'parte da empresa' : '100%'}</th>${this.thMeses()}<th class="is-right">Ano</th></tr></thead>
        <tbody>${linhas}</tbody><tfoot><tr class="nrs-tot"><td>Total</td>${this.tdsMeses(tot)}</tr></tfoot></table></div>
        <div class="onc-mini" style="margin-top:6px">Depois de dezembro (todas as empresas mostradas): R$ ${fm(depois)} mil.</div>
        <div class="nrs-fontes" style="margin-top:6px">${fontes}</div>${this.avisoTrav()}`;
    },

    htmlVendas() {
      const V = this.R.vendas;
      if (!V) return '<div class="onc-aviso is-info">Vendas novas ainda não calculadas.</div>';
      const lista = V.lista.filter((x) => !this.emp || x.emp === this.emp);
      const mult = (x, a) => (this.visao === 'emp' ? a.map((v) => Math.round(v * x.pEmp)) : a);
      let tot = z(), sem = 0;
      const linhas = lista.map((x) => {
        const t = mult(x, x.r.total); t.forEach((v, i) => { tot[i] += v; });
        const ab = this.abertos.has('v' + x.cc);
        const fontes = x.r.planos.map((pl) => { if (!pl.cond) sem++; return `<span class="${pl.cond ? '' : 'is-sem'}"><b>${esc(pl.plano)}</b>: ${pl.cond ? esc(pl.cond.fonte + ' · ' + pl.cond.detalhe) : 'sem condição (calculado sem entrada e sem juros)'}</span>`; }).join('');
        return `<tr class="nrs-emp" onclick="OrionNovoResultadoApp.abrirEmp('v${esc(x.cc)}')"><td title="${esc(x.cc + ' ' + x.nome)}">${ab ? '▾' : '▸'} ${esc(x.cc)} ${esc(x.nome)} <span style="font-weight:400">· ${esc(this.nomeEmp(x.emp))}</span></td>${this.tdsMeses(t)}</tr>
          ${ab ? `<tr><td colspan="14"><div class="nrs-fontes">${fontes}</div><div class="onc-mini">Documento: ${x.docs.map((d) => esc(`${d.dep} · versão ${d.versao} · ${d.status}`)).join('; ')} · parte da empresa ${Math.round(x.pEmp * 1000) / 10}%</div></td></tr>
          <tr class="nrs-sub"><td>Entradas (mês da venda)</td>${this.tdsMeses(mult(x, x.r.ent))}</tr>
          <tr class="nrs-sub"><td>Parcelas (do mês seguinte em diante)</td>${this.tdsMeses(mult(x, x.r.parc))}</tr>
          ${soma(x.r.abate) ? `<tr class="nrs-sub"><td style="color:#b91c1c">(−) Parcelas dos distratos</td>${this.tdsMeses(mult(x, x.r.abate), true)}</tr>` : ''}
          ${x.r.depois ? `<tr class="nrs-sub"><td colspan="14" style="color:#64748b">Parcelas destas vendas depois de dezembro: R$ ${fm(this.visao === 'emp' ? x.r.depois * x.pEmp : x.r.depois)} mil</td></tr>` : ''}` : ''}`;
      }).join('');
      return `<div class="onc-mini" style="margin-bottom:6px">Mesma regra da aba "Receita das vendas" do orçamento de vendas: entrada no mês da venda e o saldo em parcelas (tabela Price) a partir do mês seguinte; cada distrato tira uma parcela média dos meses seguintes. Condições: tabela vigente do empreendimento, senão contratos do Sienge dos últimos 12 meses, senão a viabilidade aprovada. Entra só a versão vigente de cada documento de Vendas e distratos (${V.docs} documento(s) no ciclo).</div>
        ${sem ? `<div class="onc-aviso is-erro">${sem} plano(s) sem condição de pagamento: abra o empreendimento para ver qual.</div>` : ''}
        <div class="cc-scroll" style="max-height:60vh"><table class="cc-table nrs-tab">${this.colgroup()}
        <thead><tr><th>Vendas novas · R$ mil · ${this.visao === 'emp' ? 'parte da empresa' : '100%'}</th>${this.thMeses()}<th class="is-right">Ano</th></tr></thead>
        <tbody>${linhas || '<tr><td colspan="14" style="text-align:center;padding:24px;white-space:normal">Nenhuma venda orçada no ciclo (documentos de Vendas e distratos).</td></tr>'}</tbody>
        <tfoot><tr class="nrs-tot"><td>Total</td>${this.tdsMeses(tot)}</tr></tfoot></table></div>${this.avisoTrav()}`;
    },

    htmlImpostos() {
      const I = this.R.imp;
      if (!I) return '<div class="onc-aviso is-info">Impostos ainda não calculados: clique em Calcular de novo.</div>';
      if (I.erro) return `<div class="onc-aviso is-erro">${esc(I.erro)}</div>`;
      const a = I.ali || {}, pc = (v) => (Number(v) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%';
      const emps = Object.keys(I.emp).filter((e) => !this.emp || e === this.emp).sort((x, y) => Number(x) - Number(y));
      let tP = z(), tR = z(), avAnt = [];
      const linhas = emps.map((e) => {
        const X = I.emp[e], p = this.impEmp(e, 'pc'), r = this.impEmp(e, 'ic'), t = p.map((v, i) => v + r[i]);
        p.forEach((v, i) => { tP[i] += v; }); r.forEach((v, i) => { tR[i] += v; });
        if (X.antSem) avAnt.push(e);
        if (!soma(t) && !X.fora.length) return '';
        const ab = this.abertos.has('i' + e);
        const base = X.base || z();
        const fora = X.fora.map((cc) => `<span title="${esc(this.nomeCc(cc))}">${esc(cc)} ${esc(this.nomeCc(cc))}</span>`).join('');
        return `<tr class="nrs-emp" onclick="OrionNovoResultadoApp.abrirEmp('i${esc(e)}')"><td title="${esc(this.nomeEmp(e))}">${ab ? '▾' : '▸'} ${esc(e + ' · ' + this.nomeEmp(e))}</td>${this.tdsMeses(t, true)}</tr>
          ${ab ? `<tr class="nrs-sub"><td>PIS e COFINS (mês seguinte)</td>${this.tdsMeses(p, true)}</tr>
          <tr class="nrs-sub"><td>IRPJ (com adicional) e CSLL do trimestre</td>${this.tdsMeses(r, true)}</tr>
          <tr class="nrs-sub"><td style="color:#64748b" title="Recebimentos da empresa (a parte do parceiro já separada para o centro dele, como o Sienge faz no recebimento) nos centros que entram na base">Base: recebimentos da empresa (competência)</td>${base.map((v) => `<td class="is-right" style="color:#64748b">${fm(v)}</td>`).join('')}<td class="is-right" style="color:#64748b">${fm(soma(base))}</td></tr>
          ${fora ? `<tr><td colspan="14"><div class="nrs-fontes"><b style="margin-right:4px">Fora da base (centro de parceiro ou "imposto pago pela empresa" desmarcado):</b>${fora}</div></td></tr>` : ''}
          ${X.antSem ? `<tr><td colspan="14" class="onc-mini" style="white-space:normal">Janeiro: a carteira começa em ${esc(X.antSem.split('-').reverse().join('/'))}; os meses do 4º trimestre anteriores a ela não entram no IRPJ/CSLL de janeiro.</td></tr>` : ''}` : ''}`;
      }).join('');
      return `<div class="onc-mini" style="margin-bottom:6px;white-space:normal">Mesma regra do Lucro Presumido da tela Estimativas e do DFC do Integra, por empresa: <b>PIS ${pc(a.pis)} + COFINS ${pc(a.cofins)}</b> sobre o recebido do mês, pagos no mês seguinte; <b>IRPJ ${pc(a.irpj)}</b> sobre ${pc(a.vendasIrpj)} do recebido do trimestre, mais <b>adicional ${pc(a.adicional)}</b> do que passar de R$ ${(Number(a.limiteMensal) * 3 || 0).toLocaleString('pt-BR')} no trimestre, e <b>CSLL ${pc(a.csll)}</b> sobre ${pc(a.vendasCsll)}, pagos no mês seguinte ao fim do trimestre. Alíquotas da tela Fiscal (botão Alíquotas). Base = carteira + vendas novas da empresa: a parcela em aberto vem inteira num centro no Sienge, então a parte do parceiro (100% − % ML do centro) vai para o centro do parceiro, como no recebimento, e fica fora da base; janeiro paga dezembro e o 4º trimestre do ano anterior (carteira do ano anterior). Receitas financeiras e de serviços não entram aqui. O imposto é o mesmo nas duas visões (já incide só na parte da empresa).</div>
        <div class="cc-scroll" style="max-height:60vh"><table class="cc-table nrs-tab">${this.colgroup()}
        <thead><tr><th>Impostos · R$ mil (mês do pagamento)</th>${this.thMeses()}<th class="is-right">Ano</th></tr></thead>
        <tbody>${linhas || '<tr><td colspan="14" style="text-align:center;padding:24px;white-space:normal">Nenhum imposto no ano do ciclo.</td></tr>'}</tbody>
        <tfoot><tr class="nrs-tot"><td>PIS e COFINS</td>${this.tdsMeses(tP, true)}</tr><tr class="nrs-tot"><td>IRPJ e CSLL</td>${this.tdsMeses(tR, true)}</tr><tr class="nrs-tot"><td>Total de impostos</td>${this.tdsMeses(tP.map((v, i) => v + tR[i]), true)}</tr></tfoot></table></div>
        ${this.avisoTrav()}`;
    },

    htmlRepasse() {
      const Rr = this.R.rep;
      if (!Rr) return '<div class="onc-aviso is-info">Repasse ainda não calculado: clique em Calcular de novo.</div>';
      if (Rr.erro) return `<div class="onc-aviso is-erro">${esc(Rr.erro)}</div>`;
      const cards = Rr.cards.filter((x) => !this.emp || x.emp === this.emp);
      const rep = cards.filter((x) => !x.sociedade), soc = cards.filter((x) => x.sociedade);
      const KIND = { parceria: 'parceria', mista: 'mista', sociedade: 'sociedade' };
      let tot = z();
      const linhas = rep.map((x) => {
        const t = K().somaV(x.dist.map((r) => r.m)); t.forEach((v, i) => { tot[i] += v; });
        const ab = this.abertos.has('r' + x.id);
        return `<tr class="nrs-emp" onclick="OrionNovoResultadoApp.abrirEmp('r${esc(x.id)}')"><td title="${esc(x.nome)} · ${esc(this.nomeEmp(x.emp))}">${ab ? '▾' : '▸'} ${esc(x.nome)} <span style="font-weight:400">· ${esc(x.emp + ' ' + this.nomeEmp(x.emp))} · ${KIND[x.kind] || x.kind}</span></td>${this.tdsMeses(t, true)}</tr>
          ${ab ? `<tr class="nrs-sub"><td style="color:#64748b">Resultado da obra na regra (pago no mês seguinte)</td>${x.resultado.map((v) => `<td class="is-right" style="color:#64748b">${fm(v)}</td>`).join('')}<td class="is-right" style="color:#64748b">${fm(soma(x.resultado))}</td></tr>
          ${x.dist.map((r) => `<tr class="nrs-sub"><td title="${esc(r.id + ' ' + r.nome)}">${esc(r.id)} ${esc(r.nome)}</td>${this.tdsMeses(r.m, true)}</tr>`).join('')}` : ''}`;
      }).join('');
      const socTxt = soc.length ? `<div class="onc-mini" style="margin-top:6px;white-space:normal">Sociedades (distribuição aos sócios, entram na etapa 4): ${soc.map((x) => esc(x.nome + ' · empresa ' + x.emp)).join('; ')}.</div>` : '';
      return `<div class="onc-mini" style="margin-bottom:6px;white-space:normal">Regra da aba Repasses do Israel (Orçamento › Estimativas), sem mudar o código dele: para cada parceria da Parametrização de parceiro, o resultado dos centros da obra (receitas − despesas, com o % do parceiro e as contas que entram na parceria) é repassado no mês seguinte. Linhas usadas: carteira, vendas novas e impostos desta tela, mais as despesas das áreas nos documentos de despesas vigentes no ciclo (${Rr.despesasDocs} documento(s)). Os documentos de receitas digitados à mão não entram (a carteira e as vendas daqui os substituem). <b>Janeiro</b> paga o resultado de dezembro do ano anterior, que não está neste ciclo: fica fora. Valor positivo = pago ao parceiro; negativo = resultado negativo da obra no mês.</div>
        <div class="cc-scroll" style="max-height:60vh"><table class="cc-table nrs-tab">${this.colgroup()}
        <thead><tr><th>Repasse aos parceiros · R$ mil · 100% (mês do pagamento)</th>${this.thMeses()}<th class="is-right">Ano</th></tr></thead>
        <tbody>${linhas || '<tr><td colspan="14" style="text-align:center;padding:24px;white-space:normal">Nenhuma parceria nas empresas calculadas.</td></tr>'}</tbody>
        <tfoot><tr class="nrs-tot"><td>Total repassado</td>${this.tdsMeses(tot, true)}</tr></tfoot></table></div>${socTxt}${this.avisoTrav()}`;
    },

    htmlDistribuicao() {
      const R = this.R;
      if (!R.saldo) return '<div class="onc-aviso is-info">Distribuição ainda não calculada: clique em Calcular de novo.</div>';
      const emps = Object.keys(R.emp).filter((e) => !this.emp || e === this.emp).sort((a, b) => Number(a) - Number(b));
      const CM = window.OrionCaixaMinimo, socs = ((R.rep && R.rep.cards) || []).filter((x) => x.sociedade);
      let tA = z(), tDi = z();
      const linhaV = (rot, arr, neg, st) => `<tr class="nrs-sub"><td${st ? ` style="${st}"` : ''}>${rot}</td>${this.tdsMeses(arr, neg)}</tr>`;
      const linhas = emps.map((e) => {
        const x = this.distEmp(e); if (!x) return '';
        const ab = this.abertos.has('d' + e), s0 = x.s0;
        const liq = x.d && x.regra ? x.d.aporte.map((v, i) => v - x.d.dist[i]) : z();
        if (x.d && x.regra) { x.d.aporte.forEach((v, i) => { tA[i] += v; }); x.d.dist.forEach((v, i) => { tDi[i] += v; }); }
        const reg = x.regra ? `${x.regra.tipo === 'aporte' ? 'aportes e dividendos' : 'dividendos'}, caixa mínimo R$ ${(x.regra.min / 100).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}${x.regra.versao ? ' (' + esc(x.regra.versao) + ')' : ''}` : 'sem regra no cadastro Caixa mínimo e dividendos: não distribui';
        const s0txt = s0.v == null ? `<span style="color:#b91c1c">saldo não lido${s0.erro ? ': ' + esc(s0.erro) : ''}</span>` : `R$ ${fm(s0.v)} mil (${esc(this.fonteSaldo(s0))})`;
        const soc = socs.find((c) => c.emp === e);
        const porSocio = soc && x.d && x.regra && soma(x.d.dist) ? soc.pessoas.map((p) => linhaV(`Para ${esc(p.nome)} (${Math.round(p.pct * 1000) / 1000}%)`, x.d.dist.map((v) => Math.round(v * p.pct / 100)), true, 'padding-left:30px;color:#475569')).join('') : '';
        return `<tr class="nrs-emp" onclick="OrionNovoResultadoApp.abrirEmp('d${esc(e)}')"><td title="${esc(this.nomeEmp(e))} · ${esc(reg)}">${ab ? '▾' : '▸'} ${esc(e + ' · ' + this.nomeEmp(e))} <span style="font-weight:400">· ${x.regra ? (x.regra.tipo === 'aporte' ? 'aporte/dividendo' : 'dividendo') : 'sem regra'}</span></td>${this.tdsMeses(liq)}</tr>
          ${ab ? `<tr><td colspan="14" style="white-space:normal"><div class="onc-mini" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">Regra: ${reg}. Caixa no início do ano: ${s0txt}
            <label onclick="event.stopPropagation()">Trocar (R$ mil) <input type="text" style="width:110px;height:30px" placeholder="${s0.v == null ? '' : (Math.round(s0.v / 100000)).toLocaleString('pt-BR')}" value="${this.saldoEdit[e] != null ? (this.saldoEdit[e] / 100000).toLocaleString('pt-BR') : ''}" onchange="OrionNovoResultadoApp.setSaldo('${esc(e)}', this.value)"></label>${this.saldoEdit[e] != null ? `<button type="button" class="btn btn-outline" style="height:30px" onclick="event.stopPropagation();OrionNovoResultadoApp.setSaldo('${esc(e)}','')">Voltar ao Sienge</button>` : ''}</div></td></tr>
          ${linhaV('Carteira + vendas novas (100%)', x.cart.map((v, i) => v + x.vend[i]))}
          ${linhaV('(−) Impostos', x.imp, true)}${linhaV('(−) Repasse de parceria', x.rp, true)}
          ${linhaV('(−) Despesas das áreas (documentos vigentes)', x.desp, true)}
          ${linhaV('= Fluxo do mês', x.fluxo, false, 'font-weight:700')}
          ${x.d ? `${linhaV('(+) Aporte dos sócios', x.d.aporte)}${linhaV('(−) Distribuição de lucro', x.d.dist, true)}${porSocio}${linhaV('Reserva para os déficits seguintes do ano', x.d.reserva, false, 'color:#64748b')}${linhaV('Caixa no fim do mês', x.d.saldo, false, 'font-weight:700')}` : ''}` : ''}`;
      }).join('');
      return `<div class="onc-mini" style="margin-bottom:6px;white-space:normal">Regra do Caixa projetado da Modelagem Financeira, com o cadastro <b>Caixa mínimo e dividendos</b> (Parametrização de parceiro › Caixa mínimo, versão vigente em cada mês): o fluxo do mês (carteira + vendas novas a 100% − impostos − repasse − despesas das áreas nos documentos vigentes no ciclo) soma no caixa; na regra de aporte, abaixo do mínimo os sócios cobrem a diferença; o que passar do caixa mínimo mais a reserva para os déficits dos meses seguintes <b>do ano</b> é distribuído. Caixa no início do ano: saldo bancário de hoje no Sienge (sem a conta 1-1, como a Disponibilidade do Balanço), que pode ser trocado abrindo a empresa; o valor trocado ainda não é gravado (as Premissas da etapa 5 gravam). A divisão por sócio vem da Parametrização de parceiro. Empresa sem regra no cadastro (ex.: Moura Leite) não distribui.${R.cmErro ? ` <span style="color:#b91c1c">Cadastro de caixa mínimo não lido: ${esc(R.cmErro)}</span>` : ''}${CM && CM.temVersao && !CM.temVersao() ? ' <span style="color:#b91c1c">O cadastro Caixa mínimo e dividendos ainda não tem versão gravada.</span>' : ''}</div>
        <div class="cc-scroll" style="max-height:60vh"><table class="cc-table nrs-tab">${this.colgroup()}
        <thead><tr><th>Distribuição (−) e aporte (+) · R$ mil · 100%</th>${this.thMeses()}<th class="is-right">Ano</th></tr></thead>
        <tbody>${linhas}</tbody>
        <tfoot><tr class="nrs-tot"><td>Aportes</td>${this.tdsMeses(tA)}</tr><tr class="nrs-tot"><td>Distribuições</td>${this.tdsMeses(tDi, true)}</tr></tfoot></table></div>${this.avisoTrav()}`;
    },


    // ---------- versões que valem: assinatura do lançamento, aviso e troca (18/12/2026) ----------
    /** Versões que valem no ciclo (sem os documentos criados pelo próprio resultado): { chave: { id, rev, nome, dep, tipo } }. */
    sigVersoes(cid, docs) {
      const Lc = L(), out = {};
      (Lc.valendo ? Lc.valendo(docs || []) : []).filter((d) => d.cicloId === cid && !(d.origem && d.origem.tipo === 'resultado'))
        .forEach((d) => { out[Lc.chave(d)] = { id: d._id, h: this.hashDoc(d), nome: Lc.nomeVersao(d), dep: d.departamento.nome, tipo: d.tipo }; });
      return out;
    },
    /** Impressão digital dos valores do documento (linhas fora as do resultado, ou as vendas): muda só quando um valor muda. */
    hashDoc(d) {
      const t = d.tipo === 'VENDAS' ? (d.vendas || []).map((v) => [v.cc, v.plano_venda, v.mes, v.vendas, v.ticket].join('|')).sort().join(';')
        : (d.linhas || []).filter((l) => l.origem !== 'resultado').map((l) => l.cc + '|' + l.plano + '|' + (l.m || []).join(',')).sort().join(';');
      let h = 5381; for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0;
      return h.toString(36) + '.' + t.length;
    },
    /** Lista do que mudou nas versões que valem desde o último lançamento do resultado; null quando nada mudou (ou nunca lançou). */
    desatualizado(cid, docs, itens) {
      const ls = ((itens && itens.lancamentos) || []).filter((l) => l.versoes && (l.docs || []).some((d) => d.ok));
      if (!ls.length || !docs) return null;
      const ant = ls[ls.length - 1].versoes, at = this.sigVersoes(cid, docs), tipo = { DESPESAS: 'Despesas', VENDAS: 'Vendas e distratos', RECEITAS: 'Receitas' }, out = [];
      new Set(Object.keys(ant).concat(Object.keys(at))).forEach((k) => {
        const a = ant[k], b = at[k], x = b || a, nome = `${x.dep} · ${tipo[x.tipo] || x.tipo}`;
        if (!a) out.push(`${nome}: documento novo ("${b.nome}")`);
        else if (!b) out.push(`${nome}: o documento lançado não existe mais`);
        else if (a.id !== b.id) out.push(`${nome}: lançado com "${a.nome}", agora a vigente é "${b.nome}"`);
        else if (a.h !== undefined && a.h !== b.h) out.push(`${nome} ("${b.nome}") mudou depois do lançamento`);
      });
      return out.length ? out : null;
    },
    /** Premissas de um ciclo para as outras telas (Painel da Controladoria, janela do Marcar como valendo), com memória. */
    async premDo(cid) {
      this._premC = this._premC || {};
      if (this._premC[cid]) return this._premC[cid];
      try { const r = await window.OrionStore.ler(CHAVE_PREM(cid), null); this._premC[cid] = r.itens || {}; } catch (e) { this._premC[cid] = {}; }
      setTimeout(() => { if (this._premC) delete this._premC[cid]; }, 60000);
      return this._premC[cid];
    },
    /** Chamado pelo Elaborar depois de trocar a versão que vale: refaz vendas (se for o caso), impostos, repasse, despesas e caixa sem ler o Sienge. */
    async aposTrocaValendo(x) {
      this._premC = {};
      const R = this.R, c = this.ciclo();
      if (!R || !c || R.cicloId !== x.cicloId || this.calculando) { if (this.D) { try { this.D.docs = await L().listar(); } catch (e) { /* fica */ } this.render(); } return; }
      this.calculando = true; this.passo = 'A versão vigente mudou: refazendo o resultado com ela (sem ler o Sienge de novo)…'; this.render();
      try {
        this.D.docs = await L().listar();
        if (x.tipo === 'VENDAS') { R.vendas = await this.vendasNovas(c); R.imp = this.impostos(R); }
        R.rep = await this.repasses(R, c);
        this.lerDespesas(R);
        R.versoes = this.sigVersoes(c.id, this.D.docs);
      } catch (e) { this.erro = e.message || String(e); }
      this.calculando = false; this.passo = ''; this.render();
    },
    async marcarAqui(id) {
      const N = window.OrionNovoLancamentoApp;
      if (!N) return;
      if (!N.D) { if (window.showToast) window.showToast('Abrindo o Elaborar para ler as versões…', 'info'); await N.carregar(); }
      await N.marcarValendo(id);
    },
    htmlResultadoCiclo() {
      const R = this.R, Lc = L(), c = this.ciclo();
      if (!R.saldo) return '<div class="onc-aviso is-info">Clique em Calcular de novo para montar o resultado e o caixa.</div>';
      const emps = this.empsComDado();
      const tot = { rec: z(), imp: z(), rep: z(), desp: z(), fl: z(), ap: z(), di: z(), cx: z() };
      const lin = (rot, arr, neg, st, cls) => `<tr class="nrs-sub${cls ? ' ' + cls : ''}"><td${st ? ` style="${st}"` : ''} title="${esc(rot.replace(/<[^>]+>/g, ''))}">${rot}</td>${this.tdsMeses(arr, neg)}</tr>`;
      const linhas = emps.map((e) => {
        const x = this.distEmp(e); if (!x) return '';
        const rec = x.cart.map((v, i) => v + x.vend[i]), temD = x.d && x.regra, ap = temD ? x.d.aporte : z(), di = temD ? x.d.dist : z();
        let cx = x.d ? x.d.saldo : null;
        if (!cx && x.s0.v != null) { let s0 = x.s0.v; cx = x.fluxo.map((v) => (s0 += v)); }
        [['rec', rec], ['imp', x.imp], ['rep', x.rp], ['desp', x.desp], ['fl', x.fluxo], ['ap', ap], ['di', di], ['cx', cx || z()]].forEach(([k, a]) => a.forEach((v, i) => { tot[k][i] += v; }));
        const ab = this.abertos.has('r' + e), dd = (R.despDep && R.despDep[e]) || {};
        const deps = Object.values(dd).sort((a, b) => soma(b.m) - soma(a.m));
        return `<tr class="nrs-emp" onclick="OrionNovoResultadoApp.abrirEmp('r${esc(e)}')"><td title="${esc(this.nomeEmp(e))}">${ab ? '▾' : '▸'} ${esc(e + ' · ' + this.nomeEmp(e))} <span style="font-weight:400">· caixa no fim do mês</span></td>${this.tdsCaixa(cx)}</tr>
          ${ab ? `${lin('Receitas (carteira + vendas novas, 100%)', rec)}${lin('(−) Impostos', x.imp, true)}${lin('(−) Repasse de parceria', x.rp, true)}
          ${lin('(−) Despesas das áreas (versões vigentes)', x.desp, true)}${deps.map((d) => lin(`${esc(d.dep)} <span class="onc-mini">· ${esc(d.versao)}</span>`, d.m, true, 'padding-left:30px;color:#475569')).join('')}
          ${lin('= Resultado do mês', x.fluxo, false, 'font-weight:700')}${temD ? `${lin('(+) Aporte dos sócios', ap)}${lin('(−) Distribuição de lucro', di, true)}` : ''}
          <tr class="nrs-sub"><td style="font-weight:700">Caixa no fim do mês${x.s0.v == null ? ' (sem caixa inicial)' : ''}</td>${this.tdsCaixa(cx)}</tr>` : ''}`;
      }).join('');
      // versões que valem e outras aprovadas
      const docsC = this.D.docs.filter((d) => d.cicloId === c.id && !(d.origem && d.origem.tipo === 'resultado'));
      const mp = Lc.mapaValendo ? Lc.mapaValendo(docsC) : new Map(), podeM = this.podeLancar();
      const tipoN = { DESPESAS: 'Despesas', VENDAS: 'Vendas e distratos', RECEITAS: 'Receitas' };
      const grupos = [...mp.entries()].map(([k, v]) => ({ v, outras: docsC.filter((d) => Lc.chave(d) === k && d._id !== v._id) }))
        .sort((a, b) => (b.outras.length - a.outras.length) || String(a.v.departamento.nome).localeCompare(String(b.v.departamento.nome), 'pt-BR'));
      const vers = grupos.map((g) => `<tr><td>${esc(g.v.departamento.nome)}</td><td>${esc(tipoN[g.v.tipo] || g.v.tipo)}</td><td title="${esc(Lc.nomeVersao(g.v))}"><b>${esc(Lc.nomeVersao(g.v))}</b> <span style="display:inline-block;padding:0 7px;border-radius:999px;background:#dcfce7;color:#166534;border:1px solid #86efac;font-size:0.62rem;font-weight:800">VIGENTE</span> <span class="onc-mini">${esc(g.v.status)}</span></td>
        <td style="white-space:normal">${g.outras.map((o) => `<span style="display:inline-flex;gap:6px;align-items:center;margin:2px 10px 2px 0">${esc(Lc.nomeVersao(o))} <span class="onc-mini">${esc(o.status)}</span>${o.status === 'Aprovado' && podeM ? `<button type="button" class="btn btn-outline" style="height:26px;padding:0 8px;border-color:#ea580c;color:#9a3412;font-weight:700" title="Passa a ser a vigente no lugar de &quot;${esc(Lc.nomeVersao(g.v))}&quot;, que continua aprovada e pode voltar" onclick="OrionNovoResultadoApp.marcarAqui('${esc(o._id)}')">★ Definir como vigente</button>` : ''}</span>`).join('') || '<span class="onc-mini">–</span>'}</td></tr>`).join('');
      return `<div class="onc-mini" style="margin-bottom:6px;white-space:normal">Resultado e caixa do ciclo, empresa por empresa, a 100%, com a <b>versão vigente</b> de cada documento: receitas (carteira + vendas novas), impostos, repasse, despesas de todas as áreas (sem as linhas 🔒 RESULTADO), distribuição/aporte e caixa. Trocar a versão vigente (aqui embaixo ou no Elaborar) refaz esta conta na hora, sem ler o Sienge de novo. Nada é gravado aqui: o orçamento muda quando a Controladoria clica em Lançar no orçamento.</div>
        <div class="cc-scroll" style="max-height:56vh"><table class="cc-table nrs-tab">${this.colgroup()}
        <thead><tr><th>Caixa no fim do mês · R$ mil · 100% (abra a empresa)</th>${this.thMeses()}<th class="is-right" title="Nas linhas de caixa, o caixa de dezembro; nas outras, a soma do ano">Ano · caixa dez</th></tr></thead><tbody>${linhas}</tbody>
        <tfoot><tr class="nrs-tot"><td>Receitas</td>${this.tdsMeses(tot.rec)}</tr><tr class="nrs-tot"><td>(−) Impostos, repasse e despesas das áreas</td>${this.tdsMeses(tot.imp.map((v, i) => v + tot.rep[i] + tot.desp[i]), true)}</tr><tr class="nrs-tot"><td>= Resultado</td>${this.tdsMeses(tot.fl)}</tr><tr class="nrs-tot"><td>(+) Aporte (−) Distribuição</td>${this.tdsMeses(tot.ap.map((v, i) => v - tot.di[i]))}</tr><tr class="nrs-tot"><td>Caixa no fim do mês (empresas com caixa inicial)</td>${this.tdsCaixa(tot.cx)}</tr></tfoot></table></div>
        <h4 style="margin:14px 0 6px;color:#105436">Versões vigentes neste cálculo</h4>
        <div class="cc-scroll" style="max-height:40vh"><table class="cc-table"><colgroup><col style="width:170px"><col style="width:140px"><col style="width:360px"><col></colgroup><thead><tr><th>Departamento</th><th>Tipo</th><th>Versão vigente</th><th>Outras versões do ciclo</th></tr></thead><tbody>${vers || '<tr><td colspan="4" style="text-align:center;padding:14px">Nenhum documento no ciclo.</td></tr>'}</tbody></table></div>${this.avisoTrav()}`;
    },

    // ---------- etapa 5: premissas e lançar no orçamento (18/12/2026) ----------
    podeLancar() { return ehAdmin() || temPerm('sub_orion_novo_central_acessar'); },
    depsAtivos() { return ((this.D && this.D.cad && this.D.cad.departamentos) || []).filter((d) => d.ativo !== false && !d.residual).sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR')); },
    depTesouraria() { const d = this.depsAtivos().find((x) => norm(x.nome) === 'tesouraria'); return d ? String(d.id) : ''; },
    /** Premissas do ciclo em orion_config/orion_novo_resultado_<ciclo>; PE = rascunho da tela. */
    async lerPrem() {
      const cid = this.cicloId; if (!cid || !window.OrionStore) return;
      try {
        const r = await window.OrionStore.ler(CHAVE_PREM(cid), null);
        if (cid !== this.cicloId) return;
        const it = r.itens || {};
        this.P = { itens: it, versao: r.versao, em: r.atualizadoEm, por: r.atualizadoPor };
        this.PE = { deps: Object.assign({}, it.deps || {}), inad: Object.assign({}, it.inad || {}), ccDist: Object.assign({}, it.ccDist || {}), sujo: false };
        this.saldoEdit = Object.assign({}, it.saldo || {});
      } catch (e) { this.P = { erro: e.message || String(e), itens: {}, versao: 0 }; this.PE = { deps: {}, inad: {}, ccDist: {}, sujo: false }; }
    },
    pe() { return this.PE || (this.PE = { deps: {}, inad: {}, ccDist: {}, sujo: false }); },
    depDe(g) { return String(this.pe().deps[g] || this.depTesouraria() || ''); },
    inad(e) {
      const d = this.pe().inad[e];
      if (d != null && d !== '') { const v = Number(d); return Number.isFinite(v) && v > 0 ? Math.min(v, 100) : 0; }
      const s = (this.inadSug || {})[e]; return s ? Math.min(s.pct, 100) : 0; // sugerido pela Cobrança enquanto ninguém digitar
    },
    ccsEmp(e) { return this.centros().filter((c) => String(c.idCompany != null ? c.idCompany : c.companyId || '') === String(e)).map((c) => String(c.id)).sort((a, b) => Number(a) - Number(b)); },
    ccDist(e) { const v = this.pe().ccDist[e]; if (v) return String(v); const l = this.ccsEmp(e); return l.find((x) => x.charAt(0) === '7') || l[0] || ''; },
    setDepG(g, v) { this.pe().deps[g] = v; this.pe().sujo = true; this.render(); },
    setInad(e, v) { const t = String(v || '').trim().replace(',', '.'); if (!t) delete this.pe().inad[e]; else { const n = Number(t); if (!Number.isFinite(n) || n < 0 || n > 100) { if (window.showToast) window.showToast('Inadimplência entre 0 e 100%.', 'error'); return this.render(); } this.pe().inad[e] = n; } this.pe().sujo = true; this.render(); },
    setCcDist(e, v) { this.pe().ccDist[e] = v; this.pe().sujo = true; this.render(); },
    saldoMudou() { const a = (this.P && this.P.itens && this.P.itens.saldo) || {}, b = this.saldoEdit || {}; return JSON.stringify(Object.keys(a).sort().map((k) => [k, a[k]])) !== JSON.stringify(Object.keys(b).sort().map((k) => [k, b[k]])); },
    async gravarPrem() {
      if (!this.podeLancar()) return;
      const c = this.ciclo(); if (!c) return;
      const pe = this.pe(), ant = (this.P && this.P.itens) || {}, quem = window.OrionStore.usuario(), agora = new Date().toISOString();
      const deps = {}; GRUPOS.forEach(([g]) => { deps[g] = this.depDe(g); });
      const sug = {}; Object.keys(this.inadSug || {}).forEach((e) => { if (pe.inad[e] == null) sug[e] = this.inadSug[e]; });
      const it = Object.assign({}, ant, { cicloId: c.id, deps, inad: pe.inad, inad_sugerida: sug, ccDist: pe.ccDist, saldo: this.saldoEdit || {}, por: quem, em: agora,
        historico: (ant.historico || []).concat(ant.em ? [{ em: ant.em, por: ant.por, deps: ant.deps || {}, inad: ant.inad || {}, ccDist: ant.ccDist || {}, saldo: ant.saldo || {} }] : []).slice(-30) });
      if (c.simulacao) Object.assign(it, { simulacao: true, simulacao_lote: c.simulacao_lote || 'apresentacao-2028' });
      try {
        await window.OrionStore.gravar(CHAVE_PREM(c.id), it, (this.P && this.P.versao) || 0);
        await this.lerPrem();
        if (window.showToast) window.showToast('Premissas gravadas.', 'success');
      } catch (e) { if (window.showToast) window.showToast(e.message || String(e), 'error'); }
      this.render();
    },
    sigInad() { return JSON.stringify([...new Set(Object.keys(this.pe().inad).concat(Object.keys(this.inadSug || {})))].sort().map((k) => [k, this.inad(k)])); },
    motivoSemLancar() {
      const c = this.ciclo(), R = this.R;
      if (!this.podeLancar()) return 'só a Controladoria (acesso ao Painel da Controladoria) ou administrador lança';
      if (!c) return 'escolha o ciclo';
      if (c.situacao === 'fechado') return 'ciclo fechado';
      if (!this.P || !this.P.versao) return 'grave as Premissas antes (aba Premissas)';
      if (this.pe().sujo || this.saldoMudou()) return 'há premissas sem gravar (aba Premissas)';
      if (!R || this.calculando) return 'clique em Calcular';
      if (R.cicloId !== c.id) return 'calcule de novo para este ciclo';
      if (R.sigInad !== undefined && R.sigInad !== this.sigInad()) return 'a inadimplência mudou: clique em Calcular de novo';
      const err = Object.keys(R.emp).filter((e) => R.emp[e].erro);
      if (err.length) return 'a carteira de ' + err.map((e) => this.nomeEmp(e)).join(', ') + ' não foi lida: calcule de novo';
      if (!this.D.cad) return 'o cadastro de Departamentos não carregou';
      return '';
    },
    travLanc() { const s = this.travados(); const c = this.ciclo(); try { (window.OrionOrcamentoCalc.mesesFechados(this.D.fech || [], Number(c.ano)) || []).forEach((m) => s.add(m)); } catch (e) { /* sem fechamento */ } return s; },
    /** Linhas calculadas por departamento × tipo: Map('dep|TIPO' → Map('cc|plano' → m[12] centavos)). A 100%, por centro (parte do parceiro já no centro dele). */
    montarLanc() {
      const R = this.R, out = new Map(), emps = Object.keys(R.emp).filter((e) => !R.emp[e].erro), avisos = [];
      const add = (g, cc, plano, m) => {
        if (!cc || !m || !m.some((v) => Math.round(v))) return;
        const tipo = plano.charAt(0) === '1' ? 'RECEITAS' : 'DESPESAS', k = this.depDe(g) + '|' + tipo;
        if (!out.has(k)) out.set(k, new Map());
        const mp = out.get(k), kk = cc + '|' + plano, a = mp.get(kk) || z();
        m.forEach((v, i) => { a[i] += Math.round(Number(v) || 0); });
        mp.set(kk, a);
      };
      emps.forEach((e) => {
        const rr = this.recebiveisRateados(R, e);
        new Set(Object.keys(rr.cart).concat(Object.keys(rr.vend))).forEach((cc) => add('rec', cc, PL.rec, K().somaV([rr.cart[cc], rr.vend[cc]])));
        const I = R.imp && R.imp.emp[e];
        if (I) Object.entries(I.porCc).forEach(([cc, o]) => { const pis = o.pis || z(), csll = o.csll || z(); add('imp', cc, PL.pis, pis); add('imp', cc, PL.cofins, o.pc.map((v, i) => v - pis[i])); add('imp', cc, PL.irpj, o.ic.map((v, i) => v - csll[i])); add('imp', cc, PL.csll, csll); });
        ((R.rep && R.rep.cards) || []).filter((x) => x.emp === e && !x.sociedade).forEach((x) => x.dist.forEach((r) => add('rep', String(r.id), PL.rep, r.m)));
        const x = this.distEmp(e);
        if (x && x.regra && !x.d) avisos.push(`${this.nomeEmp(e)}: sem caixa no início do ano, a distribuição não foi lançada`);
        if (x && x.d && x.regra) { const cc = this.ccDist(e); if (!cc) avisos.push(`${this.nomeEmp(e)}: sem centro para a distribuição`); else { add('dist', cc, PL.dist, x.d.dist); add('dist', cc, PL.aporte, x.d.aporte); } }
      });
      return { out, emps: new Set(emps), avisos };
    },
    async previaLancar() {
      const m = this.motivoSemLancar(); if (m) { if (window.showToast) window.showToast(m, 'error'); return; }
      const c = this.ciclo(), Lc = L(), C2 = window.OrionOrcamentoCalc, cad = this.D.cad, trav = this.travLanc();
      try { this.D.docs = await Lc.listar(); } catch (e) { /* fica a lista lida */ }
      const { out, emps, avisos } = this.montarLanc();
      const ehDasEmps = (cc) => emps.has(this.empDoCc(cc));
      const abertos = (mm) => (mm || []).reduce((s2, v, i) => s2 + (trav.has(i + 1) ? 0 : Number(v) || 0), 0);
      const chaves = new Set(out.keys());
      // documentos do ciclo que já têm linhas do resultado (para zerar o que não vem mais)
      this.D.docs.filter((d) => d.cicloId === c.id && (d.linhas || []).some((l) => l.origem === 'resultado' && ehDasEmps(l.cc))).forEach((d) => { const v = Lc.valendo(this.D.docs.filter((y) => Lc.chave(y) === Lc.chave(d)))[0]; if (v && v._id === d._id) chaves.add(String(d.departamento.id) + '|' + d.tipo); });
      const plano = [...chaves].map((k) => {
        const [dep, tipo] = k.split('|'), linhas = out.get(k) || new Map();
        const doc = Lc.valendo(this.D.docs.filter((y) => y.cicloId === c.id && String(y.departamento.id) === dep && y.tipo === tipo))[0] || null;
        const ok = new Map(), bloq = [];
        linhas.forEach((mm, kk) => { const [cc, pl] = kk.split('|'); if (C2.lancamentoPermitido(cad, dep, cc, pl)) ok.set(kk, mm); else bloq.push({ cc, pl, total: abertos(mm) }); });
        const atual = doc ? (doc.linhas || []).filter((l) => l.origem === 'resultado' && ehDasEmps(l.cc)).reduce((s2, l) => s2 + abertos(l.m), 0) : 0;
        const novo = [...ok.values()].reduce((s2, mm) => s2 + abertos(mm), 0);
        const acao = !ok.size && !atual ? 'nada' : !doc ? 'criar' : doc.status === 'Rascunho' ? 'atualizar' : 'pular';
        const d = (cad.departamentos || []).find((x) => String(x.id) === dep);
        return { dep, depNome: d ? d.nome : 'Departamento ' + dep, tipo, doc, ok, bloq, atual, novo, acao };
      }).sort((a, b) => (a.depNome + a.tipo).localeCompare(b.depNome + b.tipo, 'pt-BR'));
      this.lanc = { plano, emps, trav, cicloId: c.id };
      const nomeAcao = { criar: 'Cria em Rascunho', atualizar: 'Atualiza (Rascunho)', pular: 'Não mexe (peça a devolução)', nada: 'Nada a lançar' };
      const fR = (v) => (v / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const nOk = plano.filter((x) => x.acao === 'criar' || x.acao === 'atualizar').length;
      const html = `<p style="white-space:normal">Vai para os documentos do ciclo <b>${esc(window.OrionNovoCiclos.rotulo(c))}</b>, na versão vigente de cada departamento e tipo, em linhas "${OBS}" que a área não edita (🔒 RESULTADO). Valores a 100%, por centro (a parte do parceiro no centro dele). ${trav.size ? `Meses de realizado ou fechados (${[...trav].sort((a, b) => a - b).map((x) => MESES[x - 1]).join(', ')}) ficam como estão.` : 'Todos os meses estão abertos.'} Linhas do resultado de antes que não vêm mais ficam zeradas nos meses abertos. Empresas calculadas: ${emps.size}${this.emp ? ' (só a escolhida: as outras empresas não mudam)' : ''}.</p>
        ${avisos.map((a) => `<div class="onc-aviso is-erro" style="margin:4px 0">${esc(a)}</div>`).join('')}
        <div class="cc-scroll" style="max-height:50vh"><table class="cc-table"><colgroup><col style="width:180px"><col style="width:90px"><col style="width:150px"><col style="width:120px"><col style="width:120px"><col style="width:110px"><col style="width:170px"><col></colgroup>
        <thead><tr><th>Departamento</th><th>Tipo</th><th>Documento</th><th class="is-right">Hoje (resultado)</th><th class="is-right">Calculado</th><th class="is-right">Diferença</th><th>O que acontece</th><th>Avisos</th></tr></thead>
        <tbody>${plano.map((x) => `<tr><td>${esc(x.depNome)}</td><td>${x.tipo === 'RECEITAS' ? 'Receitas' : 'Despesas'}</td><td title="${x.doc ? esc(Lc.nomeVersao(x.doc)) : ''}">${x.doc ? esc(Lc.nomeVersao(x.doc) + ' · ' + x.doc.status) : '–'}</td><td class="is-right">${fR(x.atual)}</td><td class="is-right">${fR(x.novo)}</td><td class="is-right">${x.novo - x.atual ? fR(x.novo - x.atual) : '–'}</td><td>${nomeAcao[x.acao]}</td>
          <td style="white-space:normal">${x.bloq.length ? `<span style="color:#b91c1c">${x.bloq.length} combinação(ões) não liberada(s) para o departamento no cadastro: ${x.bloq.slice(0, 4).map((b) => esc(b.cc + ' × ' + b.pl)).join(', ')}${x.bloq.length > 4 ? '…' : ''} (${fR(x.bloq.reduce((s2, b) => s2 + b.total, 0))})</span>` : ''}</td></tr>`).join('') || '<tr><td colspan="8" style="text-align:center;padding:16px">Nada a lançar.</td></tr>'}</tbody></table></div>`;
      const sim = await window.MlJanela.confirmar({ titulo: 'Lançar no orçamento · prévia', html, botao: nOk ? `Lançar em ${nOk} documento(s)` : 'Ok', largura: 1180 });
      if (sim && nOk) await this.lancar();
    },
    async lancar() {
      const lc = this.lanc, c = this.ciclo(); if (!lc || !c || lc.cicloId !== c.id || this.lancando) return;
      this.lancando = true;
      const B2 = window.OrionBanco, COL = L().COL, agora = new Date().toISOString(), quem = window.OrionStore.usuario(), trav = lc.trav, res = [];
      const ehDasEmps = (cc) => lc.emps.has(this.empDoCc(cc));
      for (const x of lc.plano.filter((y) => y.acao === 'criar' || y.acao === 'atualizar')) {
        try {
          const id = x.doc ? x.doc._id : `${c.id}_${x.dep}_${x.tipo}`;
          const s2 = await B2.getDoc(B2.doc(B2.db, COL, id)), atual = s2.exists() ? s2.data() : null;
          if (x.doc && (!atual || Number(atual.rev) !== Number(x.doc.rev))) throw new Error('o documento mudou depois da prévia (abra a prévia de novo)');
          if (!x.doc && atual) throw new Error('alguém criou o documento depois da prévia (abra a prévia de novo)');
          if (atual && atual.status !== 'Rascunho') throw new Error(`situação "${atual.status}"`);
          const linhas = (atual ? atual.linhas || [] : []).map((l) => Object.assign({}, l, { m: (l.m || []).slice(0, 12) }));
          const idx = new Map(linhas.map((l, i) => [l.cc + '|' + l.plano, i]));
          linhas.forEach((l) => { if (l.origem === 'resultado' && ehDasEmps(l.cc) && !x.ok.has(l.cc + '|' + l.plano)) l.m = l.m.map((v, i) => (trav.has(i + 1) ? v : 0)); });
          let alteradas = 0;
          x.ok.forEach((m, k) => {
            const [cc, plano] = k.split('|');
            if (idx.has(k)) { const l = linhas[idx.get(k)]; l.m = l.m.map((v, i) => (trav.has(i + 1) ? v : m[i])); l.origem = 'resultado'; l.obs = OBS; }
            else linhas.push({ cc, plano, m: m.map((v, i) => (trav.has(i + 1) ? 0 : v)), obs: OBS, origem: 'resultado' });
            alteradas++;
          });
          const final = linhas.filter((l) => !(l.origem === 'resultado' && !l.m.some((v) => Number(v))));
          const total = final.reduce((s3, l) => s3 + soma(l.m), 0);
          const hist = { em: agora, por: quem, acao: 'resultado', de: atual ? atual.status : '', para: 'Rascunho', motivo: 'Lançado por Receitas e resultado', linhas: final.length, total, alteradas };
          let doc;
          if (atual) doc = Object.assign({}, atual, { linhas: final, rev: Number(atual.rev || 0) + 1, alterado_em: agora, alterado_por: quem, historico: (atual.historico || []).concat([hist]) });
          else {
            const d = (this.D.cad.departamentos || []).find((y) => String(y.id) === x.dep);
            doc = { cicloId: c.id, ciclo: window.OrionNovoCiclos.rotulo(c), cicloTipo: c.tipo, ano: Number(c.ano), versao: c.versao || '', departamento: { id: d ? d.id : x.dep, nome: x.depNome }, tipo: x.tipo, status: 'Rascunho', linhas: final,
              origem: { tipo: 'resultado', rotulo: 'Receitas e resultado' }, corte: { realizado_ate: L().mesesRealizado(c), fechado_ate: Math.max(0, ...(window.OrionOrcamentoCalc.mesesFechados(this.D.fech || [], Number(c.ano)) || [])), em: agora },
              rev: 1, criado_em: agora, criado_por: quem, alterado_em: agora, alterado_por: quem, historico: [Object.assign({}, hist, { acao: 'criar' })] };
            if (c.simulacao) Object.assign(doc, { simulacao: true, simulacao_lote: c.simulacao_lote || 'apresentacao-2028' });
          }
          delete doc._id;
          await B2.setDoc(B2.doc(B2.db, COL, id), doc);
          res.push({ dep: x.depNome, tipo: x.tipo, ok: true, total });
        } catch (e) { res.push({ dep: x.depNome, tipo: x.tipo, ok: false, erro: e.message || String(e) }); }
      }
      // registro do lançamento nas premissas do ciclo (relê a versão para não esbarrar), com as versões que valiam
      try { this.D.docs = await L().listar(); } catch (e) { /* fica */ }
      try {
        const r = await window.OrionStore.ler(CHAVE_PREM(c.id), null), it = Object.assign({}, r.itens || {});
        it.lancamentos = (it.lancamentos || []).concat([{ em: agora, por: quem, emps: [...lc.emps], docs: res, versoes: this.sigVersoes(c.id, this.D.docs) }]).slice(-50);
        await window.OrionStore.gravar(CHAVE_PREM(c.id), it, r.versao);
        await this.lerPrem();
      } catch (e) { res.push({ dep: '(registro nas premissas)', tipo: '', ok: false, erro: e.message || String(e) }); }
      this.lancando = false; this.lanc = null;
      if (window.OrionNovoLancamentoApp) window.OrionNovoLancamentoApp.D = null;
      const okN = res.filter((r) => r.ok).length, erros = res.filter((r) => !r.ok);
      await window.MlJanela.confirmar({ titulo: 'Lançar no orçamento', html: `<p>${okN} documento(s) lançado(s).</p>${erros.map((r) => `<div class="onc-aviso is-erro" style="margin:4px 0">${esc(r.dep)} ${esc(r.tipo)}: ${esc(r.erro)}</div>`).join('')}`, botao: 'Ok' });
      this.render();
    },
    htmlPremissas() {
      const c = this.ciclo(), pode = this.podeLancar() && c && c.situacao !== 'fechado', dis = pode ? '' : ' disabled', deps = this.depsAtivos(), cad = this.D.cad;
      if (!cad) return '<div class="onc-aviso is-erro">O cadastro de Departamentos não carregou: clique em Atualizar.</div>';
      const planosG = { rec: [PL.rec], imp: [PL.pis, PL.cofins, PL.irpj, PL.csll], rep: [PL.rep], dist: [PL.dist, PL.aporte] };
      const linhasDep = GRUPOS.map(([g, t]) => {
        const dep = this.depDe(g), d = deps.find((x) => String(x.id) === dep), falta = planosG[g].filter((p) => !d || (d.planos || []).indexOf(p) < 0);
        return `<tr><td style="white-space:normal">${esc(t)}</td><td><select style="height:30px;width:100%"${dis} onchange="OrionNovoResultadoApp.setDepG('${g}', this.value)">${deps.map((x) => `<option value="${esc(x.id)}"${String(x.id) === dep ? ' selected' : ''}>${esc(x.nome)}</option>`).join('')}</select></td>
          <td style="white-space:normal">${falta.length ? `<span style="color:#b91c1c">Plano ${falta.join(', ')} não liberado para o departamento no cadastro (a linha fica fora)</span>` : '<span style="color:#166534">Planos liberados</span>'}</td></tr>`;
      }).join('');
      const emps = this.R ? this.empsComDado() : this.empresas().filter((e) => !this.emp || e === this.emp);
      const CM = window.OrionCaixaMinimo;
      const linhasEmp = emps.map((e) => {
        const s0 = this.R && this.R.saldo ? this.saldoIni(e) : null, ccs = this.ccsEmp(e), ccd = this.ccDist(e);
        const temReg = CM && CM.temVersao && CM.temVersao() && this.R ? !!this.distEmp(e) && !!(this.distEmp(e) || {}).regra : null;
        return `<tr><td title="${esc(this.nomeEmp(e))}">${esc(e + ' · ' + this.nomeEmp(e))}</td>
          <td><input type="text" style="height:30px;width:80px" placeholder="${(this.inadSug || {})[e] ? String(this.inadSug[e].pct).replace('.', ',') : '0'}" title="${(this.inadSug || {})[e] ? esc(`Sugerido pela Cobrança (foto de ${dBr(this.inadSug[e].data)}): vencido ${fmR(this.inadSug[e].venc)} ÷ (vencido + carteira a vencer ${fmR(this.inadSug[e].aberto)}). Digite para trocar.`) : ''}" value="${this.pe().inad[e] != null ? String(this.pe().inad[e]).replace('.', ',') : ''}"${dis} onchange="OrionNovoResultadoApp.setInad('${esc(e)}', this.value)"> %${this.pe().inad[e] == null && (this.inadSug || {})[e] ? `<span class="onc-mini" style="display:block">sugerido pela Cobrança ${dBr(this.inadSug[e].data).slice(0, 5)}</span>` : ''}</td>
          <td><input type="text" style="height:30px;width:110px" placeholder="${s0 && s0.v != null && s0.fonte !== 'digitado' ? Math.round(s0.v / 100000).toLocaleString('pt-BR') : ''}" value="${this.saldoEdit[e] != null ? (this.saldoEdit[e] / 100000).toLocaleString('pt-BR') : ''}"${dis} onchange="OrionNovoResultadoApp.setSaldo('${esc(e)}', this.value)"> <span class="onc-mini" title="${esc(s0 ? this.fonteSaldo(s0) : '')}">${this.saldoEdit[e] != null ? 'digitado' : s0 && s0.v != null ? (s0.fonte === 'fechou' ? 'como fechou ' + dBr(s0.data) : s0.fonte === 'proj' ? 'como vai fechar' : 'Sienge hoje') : this.R ? 'sem saldo' : 'calcule para ver'}</span></td>
          <td>${temReg === false ? '<span class="onc-mini">sem regra de distribuição</span>' : `<select style="height:30px;width:100%"${dis} onchange="OrionNovoResultadoApp.setCcDist('${esc(e)}', this.value)">${ccs.map((cc) => `<option value="${esc(cc)}"${cc === ccd ? ' selected' : ''}>${esc(cc + ' · ' + (this.nomeCc(cc) || ''))}</option>`).join('')}</select>`}</td></tr>`;
      }).join('');
      const P = this.P || {}, it = P.itens || {}, sujo = this.pe().sujo || this.saldoMudou();
      const lancs = (it.lancamentos || []).slice(-5).reverse();
      return `<div class="onc-mini" style="margin-bottom:8px;white-space:normal">Premissas do ciclo, gravadas para todos (Controladoria). Inadimplência vazia = a sugerida pela Cobrança (vencido ÷ vencido + carteira a vencer, última foto do Dashboard de inadimplência; sem foto, 0%): reduz o que a carteira recebe (e, com isso, impostos, repasse e distribuição); trocar pede Calcular de novo. Caixa no início do ano vazio: no ciclo do ano corrente, como fechou (Sienge em 31/12 do ano anterior); em ano futuro, como vai fechar (Sienge hoje + variação de caixa do DFC gerencial nos meses que faltam). O centro da distribuição recebe a distribuição de lucro e o aporte de cada empresa.</div>
        ${P.erro ? `<div class="onc-aviso is-erro">${esc(P.erro)}</div>` : ''}
        <div class="cc-scroll" style="margin-bottom:12px"><table class="cc-table"><colgroup><col><col style="width:260px"><col style="width:360px"></colgroup><thead><tr><th>Linha que vai para o orçamento</th><th>Departamento (documento do ciclo)</th><th>Cadastro de Departamentos</th></tr></thead><tbody>${linhasDep}</tbody></table></div>
        <div class="cc-scroll" style="max-height:46vh"><table class="cc-table"><colgroup><col><col style="width:140px"><col style="width:230px"><col style="width:360px"></colgroup><thead><tr><th>Empresa</th><th>Inadimplência</th><th>Caixa no início do ano (R$ mil)</th><th>Centro da distribuição</th></tr></thead><tbody>${linhasEmp || '<tr><td colspan="4" style="text-align:center;padding:14px">Calcule para ver as empresas.</td></tr>'}</tbody></table></div>
        <div style="display:flex;gap:10px;align-items:center;margin-top:10px;flex-wrap:wrap">${pode ? `<button type="button" class="btn btn-primary" style="height:40px" onclick="OrionNovoResultadoApp.gravarPrem()"${sujo || !P.versao ? '' : ' disabled'}>Gravar premissas</button>` : '<span class="onc-mini">Só a Controladoria ou administrador grava as premissas.</span>'}
          <span class="onc-mini">${sujo ? '<b style="color:#b45309">Há alterações sem gravar.</b> ' : ''}${it.em ? `Gravadas por ${esc(it.por || '')} em ${esc(new Date(it.em).toLocaleString('pt-BR'))}.` : 'Ainda não gravadas (os padrões aparecem acima).'}</span></div>
        ${lancs.length ? `<div class="onc-mini" style="margin-top:10px;white-space:normal"><b>Últimos lançamentos:</b> ${lancs.map((l) => `${esc(new Date(l.em).toLocaleString('pt-BR'))} por ${esc(l.por || '')} (${(l.docs || []).filter((d) => d.ok).length} documento(s)${(l.docs || []).some((d) => !d.ok) ? ', com erro' : ''})`).join(' · ')}</div>` : ''}`;
    },

    htmlProxima(aba) {
      const txt = {
        premissas: 'Para qual departamento vai cada linha no orçamento, inadimplência opcional por empresa (vazia = 0%) e o botão "Lançar no orçamento", com as linhas travadas como a folha de Pessoas.'
      }[aba];
      return `<div class="nrs-prox-box"><b>Etapa ${ETAPA[aba]}.</b> ${esc(txt)} Antes de construir, mostro a imagem desta aba para você aprovar.</div>`;
    }
  };

  window.OrionNovoResultadoApp = App;
  document.addEventListener('tabChanged', (e) => { if (e.detail === TAB) App.abrir(); });
})();
