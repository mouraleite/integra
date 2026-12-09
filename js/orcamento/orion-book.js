/* Órion › Book de resultados (08/12/2026) — fase 1.
 * O livro gerencial para os sócios (modelo: book de set/2026), por MÊS, TRIMESTRE, SEMESTRE ou ANO, sempre com:
 *   período · período anterior · mesmo período do ano anterior · acumulado do ano · acumulado do ano anterior.
 * Os números NÃO são recalculados aqui: vêm das mesmas regras das telas de origem.
 *  - Dados operacionais: contratos do Dashboard Comercial (ComercialApp.mesesTratados: venda pela data do contrato,
 *    distrato pela data do cancelamento, MEGA incluído, regras do Power BI); VGV = preço total da venda.
 *  - Resultado contábil: balancete do Sienge, grupos da tela Contábil › DRE (ContabilApp.montarDre). DRE pelo balancete
 *    sem o lançamento de encerramento (o ano fechado não zera o resultado); balanço pelos saldos do fim do período.
 * Regras de período: fluxos somam os meses; saldos são do último mês; taxas e margens sobre os totais do período.
 * A contabilidade fecha cada mês no mês seguinte: período que termina depois de dois meses atrás é marcado "pode mudar".
 * Fase 2 (próximos passos): orçado e forecast, VGV da Moura Leite, saldo retido/permuta, efeito mix, EBITDA, captações,
 * inadimplência, pipeline. Fase 3: fechar o book (foto) e gerar a apresentação pelos modelos. Só lê: não grava nada. */
(function () {
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const k2 = (a, m) => a + '-' + String(m).padStart(2, '0');
  const idx = (k) => Number(k.slice(0, 4)) * 12 + Number(k.slice(5, 7)) - 1;
  const deIdx = (n) => k2(Math.floor(n / 12), (n % 12) + 1);
  const hojeK = () => { const d = new Date(); return k2(d.getFullYear(), d.getMonth() + 1); };
  const fimMes = (k) => { const d = new Date(Number(k.slice(0, 4)), Number(k.slice(5, 7)), 0); return k + '-' + String(d.getDate()).padStart(2, '0'); };
  const sinal = (b) => (b && Number.isFinite(Number(b.value)) ? (String(b.type || '').toUpperCase().indexOf('C') === 0 ? -1 : 1) * Number(b.value) : 0);
  const SPES = [['6', 'Araçari SPE'], ['13', 'Vercellino'], ['12', 'Ellenco & Moura Leite']];

  const App = {
    tipo: 'tri', ano: 0, n: 0, aba: 'painel', com: null, cont: {}, lendo: '', erro: '',
    root() { return document.getElementById('orion-book-root'); },
    esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); },
    init() {
      if (!this.ano) { const h = hojeK(), ult = deIdx(idx(h) - 1); this.ano = Number(ult.slice(0, 4)); this.tipo = 'mes'; this.n = Number(ult.slice(5, 7)); }
      this.render();
      this.carregar();
    },

    /* ---------- períodos ---------- */
    tam(t) { return t === 'mes' ? 1 : t === 'tri' ? 3 : t === 'sem' ? 6 : 12; },
    /** { meses: ['AAAA-MM'…], rot } do período (tipo, ano, n). */
    per(t, ano, n) {
      const z = this.tam(t), i0 = ano * 12 + (t === 'ano' ? 0 : (n - 1) * z);
      const meses = []; for (let i = 0; i < z; i++) meses.push(deIdx(i0 + i));
      const yy = String(ano).slice(2);
      const rot = t === 'mes' ? MES[n - 1] + '/' + yy : t === 'tri' ? n + 'T' + yy : t === 'sem' ? n + 'S' + yy : String(ano);
      return { meses, rot, ini: meses[0], fim: meses[meses.length - 1] };
    },
    /** As colunas de comparação do período escolhido (sem repetir colunas iguais). */
    colunas() {
      const t = this.tipo, a = this.ano, n = this.n, z = this.tam(t);
      const P = this.per(t, a, n);
      const iAnt = a * 12 + (t === 'ano' ? 0 : (n - 1) * z) - z;
      const pa = t === 'ano' ? null : (() => { const an = Math.floor(iAnt / 12), nn = Math.floor((iAnt % 12) / z) + 1; return this.per(t, an, nn); })();
      const PY = this.per(t, a - 1, n);
      const ytd = (ano) => { const meses = []; for (let m = 1; m <= Number(P.fim.slice(5, 7)); m++) meses.push(k2(ano, m)); return { meses, rot: 'jan–' + MES[meses.length - 1] + '/' + String(ano).slice(2), ini: meses[0], fim: meses[meses.length - 1] }; };
      const cols = [{ id: 'p', tit: P.rot, sub: 'período', ...P }];
      if (pa) cols.push({ id: 'pa', tit: pa.rot, sub: 'período anterior', ...pa });
      cols.push({ id: 'py', tit: PY.rot, sub: 'mesmo período do ano anterior', ...PY });
      if (t !== 'ano') { const Y = ytd(a), YY = ytd(a - 1); cols.push({ id: 'ytd', tit: Y.rot, sub: 'acumulado do ano', ...Y }, { id: 'ytdy', tit: YY.rot, sub: 'acumulado do ano anterior', ...YY }); }
      return cols;
    },
    setPer(campo, v) {
      if (campo === 'tipo') { this.tipo = v; const lim = { mes: 12, tri: 4, sem: 2, ano: 1 }[v]; this.n = Math.min(this.n || 1, lim); if (v === 'ano') this.n = 1; }
      else this[campo] = Number(v);
      this.render(); this.carregar();
    },
    setAba(a) { this.aba = a; this.render(); this.carregar(); },

    /* ---------- dados operacionais (Dashboard Comercial) ---------- */
    async garantirComercial() {
      const CA = window.ComercialApp;
      if (!CA) throw new Error('O Dashboard Comercial não carregou nesta página.');
      const anos = [...new Set(this.colunas().flatMap((c) => [Number(c.ini.slice(0, 4)), Number(c.fim.slice(0, 4))]))];
      const maxA = Math.max(...anos), minA = Math.min(...anos);
      const tem = (y) => { const h = hojeK(), last = y === Number(h.slice(0, 4)) ? Number(h.slice(5, 7)) : 12; const have = new Set((CA.state.rawMonths || []).map((r) => r.year + '-' + r.month)); for (let m = 1; m <= last; m++) if (!have.has(y + '-' + m)) return false; return true; };
      const faltam = []; for (let y = minA; y <= maxA; y++) if (y <= Number(hojeK().slice(0, 4)) && !tem(y)) faltam.push(y);
      if (faltam.length) {
        const yEl = document.getElementById('comercial-year');
        CA.fillFilters();
        const antY = yEl ? yEl.value : '', antM = (CA.state.months || []).slice();
        // o Dashboard lê o ano escolhido e o anterior; pede de dois em dois anos
        const pedir = [...new Set(faltam.map((y) => (faltam.indexOf(y + 1) >= 0 ? y + 1 : y)))].sort();
        for (const y of pedir) {
          while (CA.state.loading) await new Promise((r) => setTimeout(r, 500));
          if (yEl) yEl.value = String(y);
          CA.state.months = CA.availableMonths(y);
          this.lendo = `Lendo vendas e distratos de ${y - 1} e ${y}…`; this.pintar();
          await CA.fetchData();
        }
        if (yEl && antY) yEl.value = antY;
        CA.state.months = antM.length ? antM : CA.state.months;
        if (typeof CA.updateDashboardUI === 'function') { try { CA.updateDashboardUI(); } catch (e) { /* tela do Dashboard fechada */ } }
      }
      if (!CA.state.origemLotes && CA.carregarOrigemLotes) { try { await CA.carregarOrigemLotes(); } catch (e) { /* sem origem */ } }
      if (!CA.state.mega && CA.carregarMega) { try { await CA.carregarMega(); } catch (e) { /* sem MEGA */ } }
      // o Dashboard pode já estar lendo o MEGA e a lista de lotes: espera terminar (até 30 s) para não contar sem eles
      for (let i = 0; i < 60 && (CA._lendoMega || CA._lendoOrigem); i++) await new Promise((r) => setTimeout(r, 500));
      // todas as empresas, cidades e origens (o Book não usa os filtros do Dashboard)
      const st = CA.state, f = [st.fCidade, st.fEmpresa, st.fOrigem];
      st.fCidade = ''; st.fEmpresa = ''; st.fOrigem = ''; CA._mesesTr = null;
      let M;
      try { M = CA.mesesTratados().map((r) => ({ k: k2(r.year, r.month), vendas: r.vendas.slice(), distratos: r.distratos.slice() })); }
      finally { [st.fCidade, st.fEmpresa, st.fOrigem] = f; CA._mesesTr = null; }
      // valor pago de cada distrato pelo extrato do Sienge, gravado pelo Perfil do distrato (comercial_perfil/AAAA)
      const pm = {}, B = window.OrionBanco;
      const anosP = [...new Set(M.map((r) => r.k.slice(0, 4)))];
      if (B && B.db) await Promise.all(anosP.map(async (a) => { try { const sd = await B.getDoc(B.doc(B.db, 'comercial_perfil', a)); if (sd && sd.exists()) Object.assign(pm, (sd.data() || {}).m || {}); } catch (e) { /* sem perfil */ } }));
      this._perfil = pm;
      // 08/12/2026: contratos fora da curva (valor acima de 4× a mediana do produto, ex.: venda de área comercial inteira)
      // ficam fora do ticket médio; continuam nas vendas e no VGV.
      {
        const vgvC = (c) => (CA.vgvDe ? CA.vgvDe(c) : Number(c.totalSellingValue || c.value) || 0), por = {};
        M.forEach((r) => r.vendas.forEach((c) => { const nm = CA.resolveEnterprise(c).name; (por[nm] = por[nm] || []).push([c.id, vgvC(c) / Math.max(1, CA.contractQty(c))]); }));
        const fora = new Set();
        Object.values(por).forEach((l) => { if (l.length < 5) return; const v = l.map((x) => x[1]).sort((a, b) => a - b), med = v[Math.floor(v.length / 2)]; l.forEach(([id, x]) => { if (med > 0 && x > 4 * med) fora.add(String(id)); }); });
        this._foraTicket = fora;
      }
      this.com = { M, em: new Date() }; this._empCc = null;
    },
    /** % da Moura Leite no VGV de um produto: % do centro de custo (par da parceria, como a carteira) × % da Moura Leite
     *  na empresa (Modelagem: Parametrização de parceiro ou arquivos M_). Sem regra para a empresa: null (fica fora). */
    pctML(enterpriseId, companyId) {
      const ch = enterpriseId + '|' + companyId; this._pct = this._pct || {};
      if (this._pct[ch] !== undefined) return this._pct[ch];
      let pc = 1;
      try { const CP = window.OrionCarteiraProj; if (CP) { if (!CP._pml) { try { CP._pml = JSON.parse(localStorage.getItem('crm_centros_custo_custom') || '{}') || {}; } catch (e) { CP._pml = {}; } } pc = CP.percCc(enterpriseId).p; } } catch (e) { pc = 1; }
      // % da Moura Leite na empresa: Cadastro de empresas do Integra (% Consolidação MLDU, empresas que consolidam — o mesmo
      // do Resultado de caixa); sem ele, a regra da Modelagem (Parametrização de parceiro ou arquivos M_).
      let E = null;
      try {
        const cf = (typeof EmpresasState !== 'undefined' && EmpresasState.customFields) || JSON.parse(localStorage.getItem('crm_empresas_custom') || '{}') || {};
        const x = cf[companyId] || cf[String(companyId)], v = x ? Number(String(x.percentual_mldu == null ? '' : x.percentual_mldu).replace(',', '.')) : NaN;
        if (x && Number(x.consolidacao_padrao) === 1 && v > 0 && v <= 100) E = { p: v / 100, fonte: 'Cadastro de empresas (% MLDU)' };
      } catch (e) { E = null; }
      if (!E) E = window.OrionModelagemEmp ? window.OrionModelagemEmp.pml(companyId) : (String(companyId) === '1' ? { p: 1, fonte: 'Moura Leite' } : null);
      const r = E ? { p: pc * E.p, cc: pc, emp: E.p, fonte: E.fonte } : null;
      this._pct[ch] = r; return r;
    },
    /** Soma operacional de uma lista de meses. */
    opDe(meses) {
      const CA = window.ComercialApp, set = new Set(meses), vgv = (c) => (CA.vgvDe ? CA.vgvDe(c) : Number(c.totalSellingValue || c.value) || 0);
      const o = { vb: 0, d: 0, vgvB: 0, vgvD: 0, tkU: 0, tkG: 0, foraTk: 0, vInt: 0, vgvInt: 0, vExt: 0, vgvExt: 0, mlB: 0, mlD: 0, semPct: 0, dRec: 0, dDev: 0, dPerm: 0, dN: 0, prod: {} };
      (this.com ? this.com.M : []).forEach((r) => {
        if (!set.has(r.k)) return;
        r.vendas.forEach((c) => {
          const q = CA.contractQty(c), v = vgv(c), nm = CA.resolveEnterprise(c).name, org = CA.origemDe ? CA.origemDe(c) : '';
          o.vb += q; o.vgvB += v; const pm = this.pctML(CA.resolveEnterprise(c).enterpriseId, c.companyId); if (pm) o.mlB += v * pm.p; else o.semPct += v;
          const tkOk = !(this._foraTicket && this._foraTicket.has(String(c.id)));
          if (tkOk) { o.tkU += q; o.tkG += v; } else o.foraTk += q;
          if (tkOk) { if (org === 'Externa') { o.vExt += q; o.vgvExt += v; } else { o.vInt += q; o.vgvInt += v; } }
          const p = o.prod[nm] || (o.prod[nm] = { vb: 0, d: 0, vgvB: 0, vgvD: 0, mlB: 0, mlD: 0, pct: pm }); p.vb += q; p.vgvB += v; if (pm) p.mlB += v * pm.p; if (tkOk) { p.tkU = (p.tkU || 0) + q; p.tkG = (p.tkG || 0) + v; } if (tkOk && org !== 'Externa') { p.vInt = (p.vInt || 0) + q; p.vgvInt = (p.vgvInt || 0) + v; } p.eid = CA.resolveEnterprise(c).enterpriseId;
        });
        r.distratos.forEach((c) => {
          const q = CA.contractQty(c), v = vgv(c), nm = CA.resolveEnterprise(c).name;
          const inf = CA.infoDistrato ? CA.infoDistrato(c) : null, conds = c.paymentConditions || [];
          const pf = (this._perfil || {})['d' + c.id], rec = pf && pf.pg != null ? Number(pf.pg) || 0 : conds.reduce((t, x) => t + (Number(x.amountPaid) || 0), 0), rest = inf ? inf.restit : 0, perm = inf && inf.mot && inf.mot.id === '10';
          o.dRec += rec; if (perm) o.dPerm += rest; else o.dDev += rest; o.dN += 1;
          o.d += q; o.vgvD += v; const pm = this.pctML(CA.resolveEnterprise(c).enterpriseId, c.companyId); if (pm) o.mlD += v * pm.p;
          const p = o.prod[nm] || (o.prod[nm] = { vb: 0, d: 0, vgvB: 0, vgvD: 0, mlB: 0, mlD: 0, pct: pm }); p.d += q; p.vgvD += v; if (pm) p.mlD += v * pm.p; p.dRec = (p.dRec || 0) + rec; p.dDev = (p.dDev || 0) + (perm ? 0 : rest); p.dPerm = (p.dPerm || 0) + (perm ? rest : 0);
        });
      });
      return o;
    },

    /* ---------- orçado e forecast de vendas (Órion › Orçado × Realizado) ---------- */
    async garantirOrcado() {
      const ano = this.ano;
      this.orc = this.orc || {};
      const B = window.OrionBanco, C = window.OrionOrcamentoCalc;
      if (!B || !B.db || !C) return;
      if (!this._cabs) {
        const ler = async (col) => { const snap = await B.getDocs(B.collection(B.db, col)); const l = []; snap.forEach((d) => l.push(d.data())); return l; };
        const [o, f] = await Promise.all([ler('orion_orcamentos'), ler('orion_forecasts')]);
        this._cabs = { o, f };
      }
      const lerDoc = async (col, cab) => { const bl = []; for (let b = 0; b < (cab.blocos || 1); b++) { const sn = await B.getDoc(B.doc(B.db, col, cab._id + '_' + b)); if (sn.exists()) bl.push(sn.data()); } return (C.juntarBlocos(bl).vendas || []); };
      if (!this.orc[ano]) {
        this.lendo = 'Lendo o orçamento de vendas de ' + ano + '…'; this.pintar();
        const co = this._cabs.o.filter((c) => String(c.ano) === String(ano)), cf = this._cabs.f.filter((c) => String(c.ano) === String(ano));
        const od = C.documentosVigentes(co, { ano, dept: 'TODOS', base: 'orcamento', tipos: ['VENDAS'] }).docs;
        const lo = []; for (const c of od) lo.push(...(await lerDoc('orion_orcamento_itens', c)).filter((x) => !x.ano || String(x.ano) === String(ano)));
        this.orc[ano] = { lo, cf, versoes: C.versoesForecast(cf, ano, ['VENDAS']).map((v) => v.descricao), lf: {} };
      }
      if (!this._viabLanc) {
        // data de lançamento das viabilidades (Marcos Principais), por centro de custo da obra: a viabilidade mais recente
        const m = {};
        try {
          const snap = await B.getDocs(B.collection(B.db, 'orion_viabilidades'));
          snap.forEach((d) => { const x = d.data(); if (x.excluido) return; const arq = /(?:^|[_\/])(\d{5})_/.exec(String(x.arquivo_origem || '').split('/').pop() || ''); const cc = String(x.obra_cc || x.obra_cost_center_id || (arq ? arq[1] : '')).replace(/\D/g, ''); if (!cc) return;
            let f = []; try { f = Array.isArray(x.fases) ? x.fases : JSON.parse(x.fases_json || '[]'); } catch (e) { f = []; }
            const l = f.map((y) => String((y.dates || {}).data_lancamento || '').slice(0, 7)).filter((t) => /^\d{4}-\d{2}$/.test(t)).sort()[0];
            const em = String(x.criado_em && x.criado_em.seconds ? new Date(x.criado_em.seconds * 1000).toISOString() : x.criado_em || x.created_at || '');
            if (l && (!m[cc] || em > m[cc].em)) m[cc] = { k: l, em, nome: x.project_name || '' }; });
        } catch (e) { /* sem viabilidades */ }
        this._viabLanc = m;
      }
      const O = this.orc[ano];
      // forecast do período: a última versão "N+M" com N (meses realizados) até o fim do período
      const fimN = Number(this.colunas()[0].fim.slice(0, 4)) === ano ? Number(this.colunas()[0].fim.slice(5, 7)) : 12;
      const nDe = (d) => { const m = /(\d+)\s*\+\s*(\d+)/.exec(d || ''); return m ? Number(m[1]) : -1; };
      const cand = O.versoes.filter((d) => nDe(d) >= 0 && nDe(d) <= fimN).sort((a, b) => nDe(b) - nDe(a));
      O.versao = this.fcEscolhido && O.versoes.indexOf(this.fcEscolhido) >= 0 ? this.fcEscolhido : (cand[0] || '');
      if (O.versao && !O.lf[O.versao]) {
        this.lendo = 'Lendo o ' + O.versao + '…'; this.pintar();
        const fd = C.documentosVigentes(O.cf, { ano, dept: 'TODOS', base: 'forecast', versao: O.versao, tipos: ['VENDAS'] }).docs.filter((c) => String(c.descricao || '') === O.versao);
        const lf = []; for (const c of fd) lf.push(...(await lerDoc('orion_forecast_itens', c)).filter((x) => !x.ano || String(x.ano) === String(ano)));
        O.lf[O.versao] = lf;
      }
    },
    /** Soma de linhas de orçamento/forecast (Órion) nos meses: unidades e VGV (o Órion grava em centavos). */
    /** Empresa de cada centro de custo do orçamento: pelos contratos (id ou nome do empreendimento). */
    empresaDoCc(cc, nome) {
      if (!this._empCc) {
        const m = {}, CA = window.ComercialApp;
        (this.com ? this.com.M : []).forEach((r) => r.vendas.forEach((c) => { const e = CA.resolveEnterprise(c); if (c.companyId == null || c.companyId === '') return; m[e.enterpriseId] = String(c.companyId); m[this.normP(e.name)] = String(c.companyId); }));
        this._empCc = m;
      }
      if (this._empCc[cc] || this._empCc[this.normP(nome)]) return this._empCc[cc] || this._empCc[this.normP(nome)];
      // produto ainda sem venda (ex.: lançamento futuro): empresa do centro de custo no cadastro do Sienge
      const c = ((window.AppState && (window.AppState.cachedCostCenters || window.AppState.costCenters)) || []).find((x) => String(x.id) === String(cc));
      return c && c.idCompany != null ? String(c.idCompany) : null;
    },
    planDe(linhas, meses) {
      const set = new Set(meses), o = { vb: 0, d: 0, vgvB: 0, vgvD: 0, mlB: 0, mlD: 0 };
      (linhas || []).forEach((x) => {
        const k = k2(Number(x.ano) || this.ano, Number(x.mes)); if (!set.has(k)) return;
        const u = Number(x.vendas) || 0, v = (Number(x.vgv) || 0) / 100, dist = u < 0 || /distrato/i.test(String(x.obs || ''));
        const emp = this.empresaDoCc(String(x.cc || ''), x.cc_nome), pm = emp ? this.pctML(String(x.cc || ''), emp) : null;
        if (dist) { o.d += Math.abs(u); o.vgvD += Math.abs(v); if (pm) o.mlD += Math.abs(v) * pm.p; } else { o.vb += u; o.vgvB += v; if (pm) o.mlB += v * pm.p; }
      });
      return o;
    },
    setFc(v) { this.fcEscolhido = v; this.render(); this.carregar(); },

    /* ---------- resultado contábil (balancete do Sienge) ---------- */
    async balancete(emp, ini, fim, oficial) {
      const ch = [emp, ini, fim, oficial ? 'o' : 'c'].join('|');
      if (!this.cont[ch]) {
        const api = window.SiengeApiService;
        this.cont[ch] = (oficial ? api.getTrialBalance(emp, ini + '-01', fimMes(fim)) : api.getTrialBalanceContabil(emp, ini + '-01', fimMes(fim))).then((L) => {
          if (oficial) {
            const C = window.ContabilApp, dre = C.montarDre(C.classificar(C.montarArvore(C.juntar([L || []]))));
            // depreciação e amortização do período: contas analíticas do grupo 4 com esse nome (ex.: 4.1.01.02.011 DEPRECIAÇÃO)
            dre.deprec = (L || []).filter((x) => String(x.accountType || '').toUpperCase() !== 'SYNTHETIC' && /^4/.test(String(x.account || '')) && /DEPRECIA|AMORTIZ|EXAUST/i.test(String(x.accountName || ''))).reduce((t, x) => t + (Number(x.debit) || 0) - (Number(x.credit) || 0), 0);
            dre.ebit = (dre.bruto || 0) + (dre.vendas || 0) + (dre.dga || 0);
            dre.ebitda = dre.ebit + dre.deprec;
            return { dre, n: (L || []).length };
          }
          const cur = {}; (L || []).forEach((x) => { const c = String(x.account || ''); if (c) cur[c] = sinal(x.balances && x.balances.current); });
          const at = cur['1'] || 0, pas = -((cur['2.1'] || 0) + (cur['2.2'] || 0) + (cur['2.3'] || 0));
          return { bp: { caixa: cur['1.1.01'] || 0, estoque: cur['1.1.02'] || 0, clientesCp: cur['1.1.03'] || 0, lp: cur['1.2.01'] || 0, invest: cur['1.2.02'] || 0, ativo: at, pc: -(cur['2.1'] || 0), pnc: -((cur['2.2'] || 0) + (cur['2.3'] || 0)), passivo: pas, pl: at - pas }, n: (L || []).length };
        }).catch((e) => { delete this.cont[ch]; throw e; });
      }
      return this.cont[ch];
    },
    async garantirContabil() {
      const cols = this.colunas(), tarefas = [];
      cols.forEach((c) => tarefas.push(['1', c.ini, c.fim, true]));
      const P = cols[0], PY = cols.find((c) => c.id === 'py');
      tarefas.push(['1', P.ini, P.fim, false], ['1', PY.ini, PY.fim, false]);
      const Y = cols.find((c) => c.id === 'ytd') || P;
      SPES.forEach(([e]) => { tarefas.push([e, P.ini, P.fim, true], [e, Y.ini, Y.fim, true], [e, P.ini, P.fim, false]); });
      let feitas = 0;
      const fila = tarefas.slice();
      const w = async () => { while (fila.length) { const t = fila.shift(); try { await this.balancete(...t); } catch (e) { /* mostra "—" */ } feitas += 1; this.lendo = `Lendo o balancete no Sienge: ${feitas} de ${tarefas.length}…`; this.pintar(); } };
      await Promise.all([w(), w(), w()]);
    },
    pega(emp, c, oficial) { const ch = [emp, c.ini, c.fim, oficial ? 'o' : 'c'].join('|'); return this._res && this._res[ch]; },

    /* ---------- carga ---------- */
    async carregar() {
      const gen = (this._gen = (this._gen || 0) + 1);
      this.erro = '';
      try {
        if ((this.aba === 'painel' || this.aba === 'oper') && window.OrionModelagemEmp) { try { await window.OrionModelagemEmp.carregar(); } catch (e) { /* M_ */ } this._pct = {}; }
        if (this.aba === 'painel' || this.aba === 'oper') await this.garantirComercial();
        if (this.aba === 'painel' || this.aba === 'oper') { try { await this.garantirOrcado(); } catch (e) { console.warn('[Book] orçado', e); } }
        if (this.aba === 'painel' || this.aba === 'cont') await this.garantirContabil();
        if (this.aba === 'caixa') await this.garantirCaixa();
        if (this.aba === 'anexos') { await this.garantirInad(); if (this.garantirPipeline) await this.garantirPipeline(); }
        if (this.aba === 'fech') await this.garantirFotos();
        if (this.aba === 'modelos' && this.garantirModelos) { await this.garantirModelos(); await this.garantirFotos(); }
        // resolve as promessas do contábil para leitura síncrona na tela
        const res = {};
        await Promise.all(Object.entries(this.cont).map(([ch, p]) => p.then((v) => { res[ch] = v; }, () => {})));
        this._res = res;
      } catch (e) { this.erro = e.message || String(e); }
      if (gen !== this._gen) return;
      this.lendo = ''; this.pintar(); this.render();
    },
    pintar() { const el = document.getElementById('bk-lendo'); if (el) el.textContent = this.lendo; this.progresso(this.lendo); },
    /** Caixa fixa no canto da tela enquanto o Book junta os números (some quando termina). */
    progresso(txt) {
      let box = document.getElementById('bk-progresso');
      if (!txt) { if (box) box.remove(); clearInterval(this._progT); this._progT = null; this._progIni = 0; return; }
      if (!box) {
        box = document.createElement('div'); box.id = 'bk-progresso'; box.className = 'bk-progresso';
        box.innerHTML = '<div class="bk-prog-cab"><span class="bk-prog-roda"></span><b>Book de resultados</b><span class="bk-prog-tempo"></span></div><div class="bk-prog-txt"></div>';
        document.body.appendChild(box); this._progIni = Date.now();
        this._progT = setInterval(() => { const t = box.querySelector('.bk-prog-tempo'); if (t) { const s = Math.round((Date.now() - this._progIni) / 1000); t.textContent = s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + (s % 60) + ' s'; } }, 1000);
      }
      box.querySelector('.bk-prog-txt').textContent = txt;
    },

    /* ---------- formatos ---------- */
    fi(v) { return v == null ? '—' : Math.round(v).toLocaleString('pt-BR'); },
    fmi(v) { return v == null ? '—' : (v / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }); },
    fmil(v) { return v == null ? '—' : Math.round(v / 1000).toLocaleString('pt-BR'); },
    fp(v) { return v == null || !Number.isFinite(v) ? '—' : (v * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%'; },
    /** Variação de a sobre b: em % sobre |b| (com sinal) ou, para taxas e margens, em pontos percentuais. */
    var(a, b, pp) {
      if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) return '';
      if (pp) { const d = (a - b) * 100; return (d > 0 ? '+' : '') + d.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' p.p.'; }
      if (!b) return '';
      const d = (a - b) / Math.abs(b) * 100; return (d > 0 ? '+' : '') + d.toLocaleString('pt-BR', { maximumFractionDigits: 0 }) + '%';
    },

    /* ---------- tela ---------- */
    render() {
      const el = this.root(); if (!el) return;
      const anoH = Number(hojeK().slice(0, 4)), anos = []; for (let a = anoH; a >= 2018; a--) anos.push(a);
      const ns = { mes: MES.map((m, i) => [i + 1, m]), tri: [[1, '1º trimestre'], [2, '2º trimestre'], [3, '3º trimestre'], [4, '4º trimestre']], sem: [[1, '1º semestre'], [2, '2º semestre']], ano: [[1, 'Ano inteiro']] }[this.tipo];
      const cols = this.colunas(), P = cols[0];
      const aberto = P.fim >= hojeK(), contPode = idx(P.fim) > idx(hojeK()) - 2;
      const abas = [['painel', 'Painel de indicadores'], ['oper', '01 Dados operacionais'], ['caixa', '02 Resultado caixa'], ['cont', '03 Resultado contábil'], ['anexos', '04 Anexos'], ['extras', '05 Mais análises'], ['fech', 'Fechamento e o que mudou'], ['modelos', 'Modelos de apresentação']];
      let corpo = '';
      if (this.erro) corpo = `<div class="mf-card mf-erro">${this.esc(this.erro)}</div>`;
      else if (this.aba === 'oper') corpo = this.htmlOper(cols);
      else if (this.aba === 'cont') corpo = this.htmlCont(cols, contPode);
      else if (this.aba === 'caixa') corpo = this.htmlCaixa(cols);
      else if (this.aba === 'anexos') corpo = this.htmlAnexos(cols);
      else if (this.aba === 'fech') corpo = this.htmlFech(cols);
      else if (this.aba === 'modelos') corpo = this.htmlModelos ? this.htmlModelos(cols) : '';
      else if (this.aba === 'extras') corpo = this.htmlExtras ? this.htmlExtras(cols) : '';
      else corpo = this.htmlPainel(cols, contPode);
      el.innerHTML = `<div class="mf">
        <div class="mf-head"><div><h2>Book de resultados</h2><p>Livro gerencial para os sócios: dados operacionais, caixa e contábil, por mês, trimestre, semestre ou ano. Os números vêm das telas de origem do Integra, com as mesmas regras; nada é recalculado aqui.</p></div></div>
        <div class="mf-barra" style="align-items:flex-end">
          <label>Visão<select class="idx-select" onchange="OrionBookApp.setPer('tipo',this.value)">${[['mes', 'Mês'], ['tri', 'Trimestre'], ['sem', 'Semestre'], ['ano', 'Ano']].map(([v, t]) => `<option value="${v}" ${v === this.tipo ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
          ${this.tipo !== 'ano' ? `<label>Período<select class="idx-select" onchange="OrionBookApp.setPer('n',this.value)">${ns.map(([v, t]) => `<option value="${v}" ${v === this.n ? 'selected' : ''}>${t}</option>`).join('')}</select></label>` : ''}
          <label>Ano<select class="idx-select" onchange="OrionBookApp.setPer('ano',this.value)">${anos.map((a) => `<option value="${a}" ${a === this.ano ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
          <span class="bk-per"><b>${this.esc(P.rot)}</b> · ${this.esc(MES[Number(P.ini.slice(5, 7)) - 1] + '/' + P.ini.slice(0, 4))} a ${this.esc(MES[Number(P.fim.slice(5, 7)) - 1] + '/' + P.fim.slice(0, 4))}${aberto ? ' · <span class="mf-neg">período ainda em andamento</span>' : ''}</span>
          <span class="mf-gap"></span><span id="bk-lendo" class="bk-lendo">${this.esc(this.lendo)}</span>
        </div>
        <div class="ml-tabs mf-abas">${abas.map(([k, t]) => `<button type="button" class="ml-tab ${this.aba === k ? 'is-active' : ''}" onclick="OrionBookApp.setAba('${k}')">${t}</button>`).join('')}</div>
        ${corpo}</div>`;
    },
    cab(cols) { return `<thead><tr><th class="l">Indicador</th>${cols.map((c) => `<th title="${this.esc(c.sub)}">${this.esc(c.tit)}<br><small>${this.esc(c.sub)}</small></th>`).join('')}<th title="período × mesmo período do ano anterior">Var. ano<br><small>anterior</small></th>${cols.some((c) => c.id === 'pa') ? '<th title="período × período anterior">Var. período<br><small>anterior</small></th>' : ''}</tr></thead>`; },
    linha(t, cols, fn, fmt, forte, inv) {
      const v = cols.map((c) => fn(c));
      const iY = cols.findIndex((c) => c.id === 'py'), iA = cols.findIndex((c) => c.id === 'pa');
      const pp = fmt === this._fp;
      const cv = (a, b) => { const s = this.var(a, b, pp); if (!s) return '<td>—</td>'; const pior = inv ? a > b : a < b; return `<td class="${a === b ? '' : pior ? 'mf-neg' : 'bk-pos'}">${s}</td>`; };
      return `<tr class="${forte ? 'mf-forte' : ''}"><td class="l">${t}</td>${v.map((x) => `<td class="${x < 0 ? 'mf-neg' : ''}">${fmt(x)}</td>`).join('')}${cv(v[0], v[iY])}${iA >= 0 ? cv(v[0], v[iA]) : ''}</tr>`;
    },
    precisa(qual) { return `<div class="mf-card"><p><b>Montando ${qual}…</b> ${this.esc(this.lendo || '')}</p></div>`; },
    fonte(t, tab, nome) { return `<p class="bk-fonte">Fonte: ${t}${tab ? ` · <a href="javascript:void(0)" onclick="switchTab('${tab}','${nome}')">abrir ${nome}</a>` : ''}</p>`; },

    htmlOper(cols) {
      if (!this.com) return this.precisa('os dados operacionais');
      const O = {}; cols.forEach((c) => { O[c.id] = this.opDe(c.meses); });
      const g = (f) => (c) => f(O[c.id]);
      const ind = `<div class="mf-card"><h3>Vendas, distratos e VGV</h3><div class="mf-scroll"><table class="cc-table mf-tab">${this.cab(cols)}<tbody>
        ${this.linha('Vendas brutas (un.)', cols, g((o) => o.vb), (x) => this.fi(x))}
        ${this.linha('Distratos (un.)', cols, g((o) => o.d), (x) => this.fi(x), false, true)}
        ${this.linha('Vendas líquidas (un.)', cols, g((o) => o.vb - o.d), (x) => this.fi(x), true)}
        ${this.linha('Distratos ÷ vendas brutas', cols, g((o) => (o.vb ? o.d / o.vb : null)), this._fp, false, true)}
        ${this.linha('VGV vendido (R$ mi)', cols, g((o) => o.vgvB), (x) => this.fmi(x))}
        ${this.linha('VGV distratado (R$ mi)', cols, g((o) => o.vgvD), (x) => this.fmi(x), false, true)}
        ${this.linha('VGV líquido (R$ mi)', cols, g((o) => o.vgvB - o.vgvD), (x) => this.fmi(x), true)}
        ${this.linha('VGV da Moura Leite vendido (R$ mi)', cols, g((o) => o.mlB), (x) => this.fmi(x))}
        ${this.linha('VGV da Moura Leite líquido (R$ mi)', cols, g((o) => o.mlB - o.mlD), (x) => this.fmi(x), true)}
        ${this.linha('Ticket médio (R$ mil)', cols, g((o) => (o.tkU ? o.tkG / o.tkU : null)), (x) => this.fmil(x))}
        ${this.linha('Ticket médio interno (R$ mil)', cols, g((o) => (o.vInt ? o.vgvInt / o.vInt : null)), (x) => this.fmil(x))}
        ${this.linha('Ticket médio externo (R$ mil)', cols, g((o) => (o.vExt ? o.vgvExt / o.vExt : null)), (x) => this.fmil(x))}
        ${this.linha('Vendas externas (un.)', cols, g((o) => o.vExt), (x) => this.fi(x))}
        </tbody></table></div>${this.fonte('Dashboard Comercial (mesmas regras do Power BI: venda pela data do contrato, distrato pela data do cancelamento, Reserva dos Ypês IV pelo MEGA). VGV = preço total da venda. VGV da Moura Leite = VGV × % do centro de custo (par da parceria) × % MLDU da empresa (Cadastro de empresas do Integra, o mesmo do Resultado de caixa; sem ele, Parametrização de parceiro ou arquivos M_); a Reserva dos Ypês IV (MEGA) fica fora por não ter o % cadastrado. Interna/Externa pela lista de lotes de parceria.', 'dashboard-comercial', 'Dashboard Comercial')}</div>`;
      const dist = `<div class="mf-card"><h3>Distratos: recebido, devolvido e retido (R$ mil)</h3><div class="mf-scroll"><table class="cc-table mf-tab">${this.cab(cols)}<tbody>
        ${this.linha('Contratos distratados', cols, g((o) => o.dN), (x) => this.fi(x), false, true)}
        ${this.linha('Recebido dos clientes (pago até o distrato)', cols, g((o) => o.dRec), (x) => this.fmil(x))}
        ${this.linha('Devolvido em dinheiro', cols, g((o) => o.dDev), (x) => this.fmil(x), false, true)}
        ${this.linha('Permuta (restituição usada em outro contrato)', cols, g((o) => o.dPerm), (x) => this.fmil(x))}
        ${this.linha('Saldo retido (+ permuta)', cols, g((o) => o.dRec - o.dDev), (x) => this.fmil(x), true)}
        ${this.linha('% do recebido que fica retido', cols, g((o) => (o.dRec ? (o.dRec - o.dDev) / o.dRec : null)), this._fp)}
        </tbody></table></div>${this.fonte('Dashboard Comercial › Distratos: recebido = valor pago pelo cliente no extrato do Sienge (lido pela aba Perfil do distrato; sem ele, o valor pago das condições do contrato); restituição = título de devolução do distrato (com parceiro, a devolução cheia, como no BI). Motivo de permuta (permuta, amortização, abatimento): a restituição vai para Permuta e conta como retida.', 'dashboard-comercial', 'Dashboard Comercial')}</div>`;
      // por produto: período e acumulado
      const P = O.p, Y = O.ytd || O.p, PY = O.py;
      const nomes = [...new Set(Object.keys(Y.prod).concat(Object.keys(P.prod)))].sort((a, b) => ((Y.prod[b] || {}).vb || 0) - ((Y.prod[a] || {}).vb || 0));
      const z = { vb: 0, d: 0, vgvB: 0, vgvD: 0, mlB: 0, mlD: 0, pct: null };
      const rows = nomes.map((nm) => { const p = P.prod[nm] || z, y = Y.prod[nm] || z, py = (PY.prod[nm] || z); return `<tr><td class="l">${this.esc(nm)}</td><td>${this.fi(p.vb)}</td><td>${this.fi(p.d)}</td><td>${this.fi(p.vb - p.d)}</td><td>${this.fi(y.vb)}</td><td>${this.fi(y.d)}</td><td>${this.fi(y.vb - y.d)}</td><td>${y.d ? (y.vb / y.d).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '×' : '—'}</td><td>${this.fmi(y.vgvB)}</td><td title="${this.esc((y.pct || p.pct) ? 'centro de custo ' + this.fp((y.pct || p.pct).cc) + ' × empresa ' + this.fp((y.pct || p.pct).emp) + ' (' + (y.pct || p.pct).fonte + ')' : 'sem % da Moura Leite cadastrado')}">${(y.pct || p.pct) ? this.fp((y.pct || p.pct).p) : '—'}</td><td>${this.fmi(y.mlB)}</td><td>${y.vb ? this.fmil(y.vgvB / y.vb) : '—'}</td><td>${this.fi(py.vb)}</td></tr>`; }).join('');
      const yc = cols.find((c) => c.id === 'ytd') || cols[0], pyc = cols.find((c) => c.id === 'py');
      const prod = `<div class="mf-card"><h3>Por produto</h3><div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Produto</th><th>Vendas ${this.esc(cols[0].tit)}</th><th>Distr. ${this.esc(cols[0].tit)}</th><th>Líq. ${this.esc(cols[0].tit)}</th><th>Vendas ${this.esc(yc.tit)}</th><th>Distr. ${this.esc(yc.tit)}</th><th>Líq. ${this.esc(yc.tit)}</th><th>Vendas ÷ distr.</th><th>VGV ${this.esc(yc.tit)} (R$ mi)</th><th>% Moura Leite</th><th>VGV Moura Leite ${this.esc(yc.tit)} (R$ mi)</th><th>Ticket ${this.esc(yc.tit)} (R$ mil)</th><th>Vendas ${this.esc(pyc.tit)}</th></tr></thead><tbody>${rows || '<tr><td colspan="13">Sem vendas no período.</td></tr>'}</tbody></table></div></div>`;
      // mês a mês do ano do período e do anterior
      const a = this.ano, mm = (ano) => MES.map((_, i) => this.opDe([k2(ano, i + 1)]));
      const A = mm(a), A1 = mm(a - 1), lim = a === Number(hojeK().slice(0, 4)) ? Number(hojeK().slice(5, 7)) : 12;
      const lm = (t, arr, f, ano) => `<tr><td class="l">${t} ${ano}</td>${arr.map((o, i) => `<td>${ano === a && i + 1 > lim ? '' : this.fi(f(o))}</td>`).join('')}<td><b>${this.fi(arr.reduce((s, o, i) => s + (ano === a && i + 1 > lim ? 0 : f(o)), 0))}</b></td></tr>`;
      const mensal = `<div class="mf-card"><h3>Mês a mês (unidades)</h3><div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Linha</th>${MES.map((m) => `<th>${m}</th>`).join('')}<th>Ano</th></tr></thead><tbody>
        ${lm('Vendas brutas', A1, (o) => o.vb, a - 1)}${lm('Vendas brutas', A, (o) => o.vb, a)}${this.orc && this.orc[a] && this.orc[a].lo.length ? `<tr><td class="l">Vendas brutas orçadas ${a}</td>${MES.map((_, i) => `<td>${this.fi(this.planDe(this.orc[a].lo, [k2(a, i + 1)]).vb)}</td>`).join('')}<td><b>${this.fi(this.planDe(this.orc[a].lo, MES.map((_, i) => k2(a, i + 1))).vb)}</b></td></tr>` : ''}${lm('Distratos', A1, (o) => o.d, a - 1)}${lm('Distratos', A, (o) => o.d, a)}${lm('Vendas líquidas', A1, (o) => o.vb - o.d, a - 1)}${lm('Vendas líquidas', A, (o) => o.vb - o.d, a)}
        </tbody></table></div></div>`;
      const nomesD = Object.keys(Y.prod).filter((nm) => Y.prod[nm].d > 0).sort((a, b) => (Y.prod[b].dRec || 0) - (Y.prod[a].dRec || 0));
      const distProd = nomesD.length ? `<div class="mf-card"><h3>Distratos por produto · ${this.esc(yc.tit)} (R$ mil)</h3><div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Produto</th><th>Distratos</th><th>Recebido</th><th>Devolvido em dinheiro</th><th>Permuta</th><th>Saldo retido</th><th>% retido</th></tr></thead><tbody>${nomesD.map((nm) => { const x = Y.prod[nm], r = (x.dRec || 0) - (x.dDev || 0); return `<tr><td class="l">${this.esc(nm)}</td><td>${this.fi(x.d)}</td><td>${this.fmil(x.dRec)}</td><td>${this.fmil(x.dDev)}</td><td>${this.fmil(x.dPerm)}</td><td class="${r < 0 ? 'mf-neg' : ''}">${this.fmil(r)}</td><td>${x.dRec ? this.fp(r / x.dRec) : '—'}</td></tr>`; }).join('')}</tbody></table></div></div>` : '';
      return ind + this.htmlOrcado(cols) + this.htmlCronograma(cols) + dist + distProd + this.htmlMix(cols) + prod + mensal;
    },
    limitePopular: 70000,
    setLimite(v) { const n = Number(String(v).replace(/\D/g, '')); if (n > 0) { this.limitePopular = n; this.render(); } },
    /** Efeito mix do ticket interno: produtos "populares" (ticket médio do produto abaixo do limite), ticket sem eles e
     *  preço realizado × previsto (ticket orçado do produto no orçamento de vendas do ano). */
    htmlMix(cols) {
      const P = cols[0], Y = cols.find((c) => c.id === 'ytd') || P, YY = cols.find((c) => c.id === 'ytdy') || cols.find((c) => c.id === 'py');
      const A = this.opDe(Y.meses), B = this.opDe(YY.meses), lim = this.limitePopular;
      const analisa = (o) => {
        let un = 0, vg = 0, unPop = 0, unSem = 0, vgSem = 0;
        Object.values(o.prod).forEach((x) => { const u = x.vInt || 0, g = x.vgvInt || 0; if (!u) return; un += u; vg += g; if (g / u < lim) unPop += u; else { unSem += u; vgSem += g; } });
        return { un, tk: un ? vg / un : null, pop: un ? unPop / un : null, tkSem: unSem ? vgSem / unSem : null };
      };
      const a = analisa(A), b = analisa(B);
      // previsto: ticket orçado do produto (VGV ÷ unidades orçadas no ano)
      const O = this.orc && this.orc[this.ano], prev = {};
      if (O) O.lo.forEach((x) => { if (!(Number(x.vendas) > 0) || /distrato/i.test(String(x.obs || ''))) return; [String(x.cc), this.normP(x.cc_nome)].forEach((k) => { const q = prev[k] || (prev[k] = { u: 0, g: 0 }); q.u += Number(x.vendas); q.g += (Number(x.vgv) || 0) / 100; }); });
      let acima = 0, comPrev = 0;
      const nomes = Object.keys(A.prod).filter((nm) => (A.prod[nm].vInt || 0) > 0).sort((p1, p2) => A.prod[p2].vInt - A.prod[p1].vInt);
      const rows = nomes.map((nm) => {
        const x = A.prod[nm], y = B.prod[nm] || {}, tk = x.vgvInt / x.vInt, pv = prev[x.eid] || prev[this.normP(nm)], tp = pv && pv.u ? pv.g / pv.u : null;
        if (tp) { comPrev += 1; if (tk > tp) acima += 1; }
        return `<tr><td class="l">${this.esc(nm)}${tk < lim ? ' <span class="bk-pop">popular</span>' : ''}</td><td>${this.fi(y.vInt || 0)}</td><td>${this.fi(x.vInt)}</td><td>${this.fmil(tk)}</td><td>${tp ? this.fmil(tp) : '—'}</td><td>${tp ? (tk >= tp ? '<span class="bk-pos">' : '<span class="mf-neg">') + this.var(tk, tp) + '</span>' : '—'}</td></tr>`;
      }).join('');
      const card = (t, v, nota) => `<div class="mf-kpi"><span>${t}</span><strong>${v}</strong><small>${nota}</small></div>`;
      return `<div class="mf-card"><h3>Efeito mix do ticket interno · ${this.esc(Y.tit)}</h3>
        <div class="mf-barra" style="align-items:flex-end"><label>Ticket "popular" abaixo de (R$)<input class="idx-input" style="width:130px;height:40px" value="${lim.toLocaleString('pt-BR')}" onchange="OrionBookApp.setLimite(this.value)"></label></div>
        <div class="mf-kpis">${card('Ticket interno', 'R$ ' + this.fmil(a.tk) + ' mil', this.esc(YY.tit) + ': R$ ' + this.fmil(b.tk) + ' mil (' + (this.var(a.tk, b.tk) || '—') + ')')}
        ${card('Unidades em produtos populares', this.fp(a.pop), this.esc(YY.tit) + ': ' + this.fp(b.pop))}
        ${card('Ticket interno sem os populares', 'R$ ' + this.fmil(a.tkSem) + ' mil', this.esc(YY.tit) + ': R$ ' + this.fmil(b.tkSem) + ' mil (' + (this.var(a.tkSem, b.tkSem) || '—') + ')')}
        ${card('Preço × previsto', comPrev ? acima + ' de ' + comPrev : '—', 'produtos com ticket realizado acima do orçado')}</div>
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Produto (vendas internas)</th><th>Unidades ${this.esc(YY.tit)}</th><th>Unidades ${this.esc(Y.tit)}</th><th>Ticket ${this.esc(Y.tit)} (R$ mil)</th><th>Ticket orçado (R$ mil)</th><th>Real × orçado</th></tr></thead><tbody>${rows}</tbody></table></div>
        ${this.fonte('vendas internas = sem as vendas externas (lista de lotes de parceria). "Popular" = produto com ticket médio interno abaixo do limite no período. Ticket orçado = VGV ÷ unidades do orçamento de vendas do ano. Ticket realizado sem os contratos fora da curva (valor acima de 4× a mediana do produto, ex.: área comercial inteira): ' + this.fi(A.foraTk) + ' no período; eles continuam nas vendas e no VGV.', '', '')}</div>`;
    },
    normP(t) { return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim(); },
    htmlOrcado(cols) {
      const O = this.orc && this.orc[this.ano];
      if (!O) return '<div class="mf-card"><p>Lendo o orçamento de vendas…</p></div>';
      if (!O.lo.length) return `<div class="mf-card"><h3>Orçado × realizado</h3><p>Não há orçamento de vendas de ${this.ano} no Integra (Órion › Orçamentos e forecasts).</p></div>`;
      const P = cols[0], Y = cols.find((c) => c.id === 'ytd') || P, ano = this.ano;
      if (Number(P.fim.slice(0, 4)) !== ano) return '';
      const lf = O.versao ? O.lf[O.versao] || [] : [];
      const anoM = MES.map((_, i) => k2(ano, i + 1)), fimI = idx(P.fim);
      const depois = anoM.filter((k) => idx(k) > fimI), ate = anoM.filter((k) => idx(k) <= fimI);
      const rP = this.opDe(P.meses), rY = this.opDe(Y.meses), oP = this.planDe(O.lo, P.meses), oY = this.planDe(O.lo, Y.meses), oA = this.planDe(O.lo, anoM);
      const rAte = this.opDe(ate), fD = this.planDe(lf, depois);
      const rf = { vb: rAte.vb + fD.vb, d: rAte.d + fD.d, vgvB: rAte.vgvB + fD.vgvB, vgvD: rAte.vgvD + fD.vgvD, mlB: rAte.mlB + fD.mlB, mlD: rAte.mlD + fD.mlD };
      const vv = (a, b, inv) => { const t = this.var(a, b); if (!t) return '<td>—</td>'; return `<td class="${a === b ? '' : (inv ? a > b : a < b) ? 'mf-neg' : 'bk-pos'}">${t}</td>`; };
      const ln = (t, f, fmt, inv, forte) => `<tr class="${forte ? 'mf-forte' : ''}"><td class="l">${t}</td><td>${fmt(f(rP))}</td><td>${fmt(f(oP))}</td>${vv(f(rP), f(oP), inv)}<td>${fmt(f(rY))}</td><td>${fmt(f(oY))}</td>${vv(f(rY), f(oY), inv)}<td>${fmt(f(rf))}</td><td>${fmt(f(oA))}</td>${vv(f(rf), f(oA), inv)}</tr>`;
      const fi = (x) => this.fi(x), fm = (x) => this.fmi(x), tk = (o) => (o.tkU != null ? (o.tkU ? o.tkG / o.tkU : null) : o.vb ? o.vgvB / o.vb : null);
      const ops = O.versoes.map((d) => `<option value="${this.esc(d)}" ${d === O.versao ? 'selected' : ''}>${this.esc(d)}</option>`).join('');
      return `<div class="mf-card"><h3>Orçado × realizado × forecast · ${ano}</h3>
        <div class="mf-barra" style="align-items:flex-end"><label>Forecast usado no ano<select class="idx-select" onchange="OrionBookApp.setFc(this.value)">${ops || '<option>sem forecast</option>'}</select></label><span class="bk-fonte">Sugerido: a última versão com os meses realizados até ${MES[Number(P.fim.slice(5, 7)) - 1]}/${String(ano).slice(2)}. "Ano" = realizado até o fim do período + forecast dos meses seguintes.</span></div>
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l" rowspan="2">Indicador</th><th colspan="3">${this.esc(P.tit)}</th><th colspan="3">${this.esc(Y.tit)}</th><th colspan="3">Ano ${ano}</th></tr>
        <tr><th>Real</th><th>Orçado</th><th>Var.</th><th>Real</th><th>Orçado</th><th>Var.</th><th>Real + forecast</th><th>Orçado</th><th>Var.</th></tr></thead><tbody>
        ${ln('Vendas brutas (un.)', (o) => o.vb, fi)}${ln('Distratos (un.)', (o) => o.d, fi, true)}${ln('Vendas líquidas (un.)', (o) => o.vb - o.d, fi, false, true)}
        ${ln('VGV vendido (R$ mi)', (o) => o.vgvB, fm)}${ln('VGV líquido (R$ mi)', (o) => o.vgvB - o.vgvD, fm, false, true)}${ln('VGV da Moura Leite líquido (R$ mi)', (o) => o.mlB - o.mlD, fm, false, true)}${ln('Ticket médio (R$ mil)', tk, (x) => this.fmil(x))}
        </tbody></table></div>${this.fonte('orçamento e forecast de vendas do Órion (Órion › Orçado × Realizado › Vendas); realizado do Dashboard Comercial. No orçado, o VGV do distrato é o orçado; no realizado, o valor do contrato distratado.', 'orion-oxr', 'Orçado × Realizado (Órion)')}</div>`;
    },
    /** Cronograma: produtos do orçamento do ano sem venda no ano anterior (lançamentos), orçado × real/forecast. */
    htmlCronograma(cols) {
      const O = this.orc && this.orc[this.ano];
      if (!O || !O.lo.length || !this.com) return '';
      const ano = this.ano, P = cols[0], lf = O.versao ? O.lf[O.versao] || [] : [];
      const CA = window.ComercialApp, ini = (L) => { const m = {}; L.forEach((x) => { if (!(Number(x.vendas) > 0) || /distrato/i.test(String(x.obs || ''))) return; const o = m[x.cc] || (m[x.cc] = { nome: x.cc_nome, ini: 99, u: 0 }); o.ini = Math.min(o.ini, Number(x.mes)); o.u += Number(x.vendas); }); return m; };
      const Om = ini(O.lo), Fm = ini(lf);
      const real = {}; // por id e por nome: 1º mês com venda e vendas por ano
      this.com.M.forEach((r) => r.vendas.forEach((c) => { const e = CA.resolveEnterprise(c), y = Number(r.k.slice(0, 4)), q = CA.contractQty(c);
        [e.enterpriseId, this.normP(e.name)].forEach((kk) => { const o = real[kk] || (real[kk] = { ant: 0, ini: '', ate: 0 }); if (y === ano - 1) o.ant += q; if (y === ano && idx(r.k) <= idx(P.fim)) { if (!o.ini || r.k < o.ini) o.ini = r.k; o.ate += q; } }); }));
      const linhas = Object.entries(Om).map(([cc, o]) => { const R = real[cc] || real[this.normP(o.nome)] || { ant: 0, ini: '', ate: 0 }; return { cc, o, R, F: Fm[cc] }; }).filter((x) => x.R.ant === 0 && x.o.u > 0);
      if (!linhas.length) return '';
      const mesK = (n) => (n >= 1 && n <= 12 ? k2(ano, n) : '');
      const rot = (k) => (k ? MES[Number(k.slice(5, 7)) - 1] + '/' + k.slice(2, 4) : '—');
      this._crono = [];
      const rows = linhas.sort((a, b) => a.o.ini - b.o.ini).map(({ cc, o, R, F }) => {
        const V = (this._viabLanc || {})[cc];
        const orcK = mesK(o.ini), novo = R.ini || (F ? mesK(F.ini) : '') || (V ? V.k : ''), fonte = R.ini ? 'real' : F ? 'forecast' : V ? 'viabilidade' : '';
        this._crono.push({ cc, nome: o.nome, orc: orcK, novo, fonte, ate: R.ate });
        const d = novo ? idx(novo) - idx(orcK) : null;
        const sit = !novo ? '<span class="mf-neg">sem data</span>' : d > 0 ? `<span class="mf-neg">adiado ${d} ${d === 1 ? 'mês' : 'meses'}</span>` : d < 0 ? `<span class="bk-pos">antecipado ${-d} ${d === -1 ? 'mês' : 'meses'}</span>` : '<span class="bk-pos">no prazo</span>';
        return `<tr><td class="l">${this.esc(cc)} ${this.esc(o.nome)}</td><td>${rot(orcK)}</td><td>${rot(novo)}${fonte ? ` <small>(${fonte})</small>` : ''}</td><td>${sit}</td><td>${this.fi(o.u)}</td><td>${this.fi(R.ate)}</td></tr>`;
      }).join('');
      return `<div class="mf-card"><h3>Cronograma de lançamentos · ${ano}</h3><div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Produto</th><th>Lançamento orçado</th><th>Real / forecast</th><th>Situação</th><th>Unidades orçadas no ano</th><th>Vendidas até ${rot(P.fim)}</th></tr></thead><tbody>${rows}</tbody></table></div>
        <p class="bk-fonte">Lançamento = produto do orçamento de vendas de ${ano} sem venda em ${ano - 1}. Orçado: 1º mês com venda orçada. Real: 1º mês com venda no Sienge; sem venda ainda, o 1º mês com venda no ${this.esc(O.versao || 'forecast')}; fora do forecast, a data de lançamento da viabilidade da obra (centro de custo da viabilidade ou do nome do arquivo dela).</p></div>`;
    },

    htmlCont(cols, contPode) {
      if (!this._res || !this.pega('1', cols[0], true)) return this.precisa('o resultado contábil');
      const d = (c) => { const r = this.pega('1', c, true); return r && r.dre; };
      const g = (f) => (c) => { const x = d(c); return x ? f(x) : null; };
      const aviso = contPode ? `<p class="mf-neg"><b>Atenção:</b> o período termina em ${MES[Number(cols[0].fim.slice(5, 7)) - 1]}/${cols[0].fim.slice(0, 4)}, que a contabilidade pode ainda não ter fechado (ela fecha cada mês no mês seguinte). Os números podem mudar.</p>` : '';
      const dre = `<div class="mf-card"><h3>DRE · Moura Leite individual (R$ mil)</h3>${aviso}<div class="mf-scroll"><table class="cc-table mf-tab">${this.cab(cols)}<tbody>
        ${this.linha('Receita bruta', cols, g((x) => x.bruta), (v) => this.fmil(v))}
        ${this.linha('(−) Deduções, descontos e distratos', cols, g((x) => x.deducao), (v) => this.fmil(v))}
        ${this.linha('Receita operacional líquida', cols, g((x) => x.liquida), (v) => this.fmil(v), true)}
        ${this.linha('(−) Custo das unidades vendidas', cols, g((x) => x.custo), (v) => this.fmil(v))}
        ${this.linha('Lucro bruto', cols, g((x) => x.bruto), (v) => this.fmil(v), true)}
        ${this.linha('Margem bruta', cols, g((x) => (x.liquida ? x.bruto / x.liquida : null)), this._fp)}
        ${this.linha('(−) Despesas com vendas', cols, g((x) => x.vendas), (v) => this.fmil(v))}
        ${this.linha('(−) Despesas gerais e administrativas', cols, g((x) => x.dga), (v) => this.fmil(v))}
        ${this.linha('EBIT (lucro bruto − vendas − administrativas)', cols, g((x) => x.ebit), (v) => this.fmil(v), true)}
        ${this.linha('(+) Depreciação e amortização', cols, g((x) => x.deprec), (v) => this.fmil(v))}
        ${this.linha('EBITDA', cols, g((x) => x.ebitda), (v) => this.fmil(v), true)}
        ${this.linha('Margem EBITDA', cols, g((x) => (x.liquida ? x.ebitda / x.liquida : null)), this._fp)}
        ${this.linha('Resultado antes da equivalência e do financeiro (como na tela Contábil)', cols, g((x) => x.antes), (v) => this.fmil(v))}
        ${this.linha('Equivalência patrimonial', cols, g((x) => x.equiv), (v) => this.fmil(v))}
        ${this.linha('Resultado financeiro', cols, g((x) => x.financeiro), (v) => this.fmil(v))}
        ${this.linha('(−) IRPJ e CSLL', cols, g((x) => x.imposto), (v) => this.fmil(v))}
        ${this.linha('Outras receitas e despesas', cols, g((x) => x.demais), (v) => this.fmil(v))}
        ${this.linha('Lucro líquido', cols, g((x) => x.liquido), (v) => this.fmil(v), true)}
        ${this.linha('Margem líquida', cols, g((x) => (x.liquida ? x.liquido / x.liquida : null)), this._fp)}
        </tbody></table></div>${this.fonte('balancete do Sienge da empresa 1, grupos da tela Contábil › DRE. EBIT = lucro bruto − despesas com vendas − despesas gerais e administrativas; EBITDA = EBIT + depreciação e amortização (contas do grupo 4 com esse nome no balancete, ex.: 4.1.01.02.011). Regra a validar com a contabilidade.', 'contabil', 'Contábil')}</div>`;
      const P = cols[0], PY = cols.find((c) => c.id === 'py');
      const b = (c) => { const r = this.pega('1', c, false); return r && r.bp; };
      const bl = (t, f, forte) => { const x = b(P), y = b(PY); return `<tr class="${forte ? 'mf-forte' : ''}"><td class="l">${t}</td><td>${x ? this.fmil(f(x)) : '—'}</td><td>${y ? this.fmil(f(y)) : '—'}</td></tr>`; };
      const bp = `<div class="mf-card"><h3>Balanço · Moura Leite individual (R$ mil)</h3><div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Conta</th><th>fim de ${MES[Number(P.fim.slice(5, 7)) - 1]}/${P.fim.slice(0, 4)}</th><th>fim de ${MES[Number(PY.fim.slice(5, 7)) - 1]}/${PY.fim.slice(0, 4)}</th></tr></thead><tbody>
        ${bl('Caixa e equivalentes (1.1.01)', (x) => x.caixa)}${bl('Estoque de imóveis (1.1.02)', (x) => x.estoque)}${bl('Clientes a receber CP (1.1.03)', (x) => x.clientesCp)}${bl('Realizável a longo prazo (1.2.01)', (x) => x.lp)}${bl('Investimentos (1.2.02)', (x) => x.invest)}${bl('Total do ativo', (x) => x.ativo, true)}
        ${bl('Passivo circulante', (x) => x.pc)}${bl('Passivo não circulante', (x) => x.pnc)}${bl('Patrimônio líquido (com o resultado do ano)', (x) => x.pl, true)}
        </tbody></table></div>${this.fonte('saldos do balancete do Sienge no fim do período.', 'contabil', 'Contábil')}</div>`;
      const Y = cols.find((c) => c.id === 'ytd') || P;
      const spe = SPES.map(([e, nm]) => {
        const p = this.pega(e, P, true), y = this.pega(e, Y, true), s = this.pega(e, P, false);
        return `<tr><td class="l">${this.esc(nm)} (empresa ${e})</td><td>${p ? this.fmil(p.dre.liquido) : '—'}</td><td>${y ? this.fmil(y.dre.liquido) : '—'}</td><td>${y ? this.fmil(y.dre.liquida) : '—'}</td><td>${s ? this.fmil(s.bp.ativo) : '—'}</td><td>${s ? this.fmil(s.bp.pl) : '—'}</td></tr>`;
      }).join('');
      const spes = `<div class="mf-card"><h3>SPEs (100% de cada empresa, R$ mil)</h3><div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Empresa</th><th>Lucro ${this.esc(P.tit)}</th><th>Lucro ${this.esc(Y.tit)}</th><th>Receita líquida ${this.esc(Y.tit)}</th><th>Ativo fim do período</th><th>PL fim do período</th></tr></thead><tbody>${spe}</tbody></table></div>${this.fonte('balancete do Sienge de cada empresa. A parte da Moura Leite (ex.: 50% da Araçari) segue a Parametrização de parceiro.', 'contabil', 'Contábil')}</div>`;
      return dre + bp + spes;
    },

    /* ---------- resultado caixa (Financeiro › Resultado de caixa) ---------- */
    async garantirCaixa() {
      const P = this.colunas()[0], mes = Number(P.fim.slice(5, 7)), ano = Number(P.fim.slice(0, 4));
      const ch = P.fim;
      this.cx = this.cx || {};
      if (this.cx[ch]) return;
      if (typeof window.crmCarregarGrupoSobDemanda === 'function' && !window.ResultadoCaixaApp) { this.lendo = 'Abrindo o Resultado de caixa…'; this.pintar(); await window.crmCarregarGrupoSobDemanda('orcamento'); }
      const RC = window.ResultadoCaixaApp;
      if (!RC) { this.cx[ch] = { erro: 'O Resultado de caixa não carregou nesta página.' }; return; }
      if (!RC._ok || !RC._nuvemPedida) RC.init();
      for (let i = 0; i < 60 && (RC.lendo || RC.loading); i++) await new Promise((r) => setTimeout(r, 1000));
      if (Number(RC.anoAtual()) !== ano) { this.cx[ch] = { erro: `O Resultado de caixa tem os dados de ${RC.anoAtual()}; escolha um período desse ano.` }; return; }
      const antes = RC.mes;
      try {
        RC.mes = mes;
        this.lendo = 'Lendo entradas, saídas e o caixa da Moura Leite…'; this.pintar();
        const ent = RC.dadosImagemPpt('entradas'), sai = RC.dadosImagemPpt('saidas');
        this.lendo = 'Lendo o caixa da Moura Leite no Resultado de caixa (a primeira leitura pode levar uns 2 minutos)…'; this.pintar();
        await RC.carregarMl();
        for (let i = 0; i < 240 && RC.mlLendo; i++) await new Promise((r) => setTimeout(r, 1000));
        // o saldo de fim de mês (DFC) chega depois da leitura do caixa: espera até 2 min para não usar o saldo sem ele
        for (let i = 0; i < 120 && RC.mlDados && Number(RC.mlDados.ano) === 2026 && !RC.mlDados.saldosDfc; i++) { this.lendo = 'Lendo os saldos de fim de mês do caixa da Moura Leite…'; this.pintar(); await new Promise((r) => setTimeout(r, 1000)); }
        const d = RC.mlDados, M = d ? RC.modeloCaixaMl(d) : null;
        const filhos = d ? (d.linhas || []).filter((l) => l.level === 1 && /^g_09|09\./.test(String(l.id) + ' ' + String(l.nome))).map((l) => ({ nome: l.nome, vals: M.valores(l.meses) })) : [];
        this.cx[ch] = { ent, sai, M, filhos, mes, erroMl: d ? '' : (RC.mlErro || 'sem o caixa da Moura Leite') };
      } catch (e) { this.cx[ch] = { erro: e.message || String(e) }; }
      finally { RC.mes = antes; try { RC.render(); } catch (e) { /* tela fechada */ } }
    },
    htmlCaixa(cols) {
      const P = cols[0], X = (this.cx || {})[P.fim];
      if (!X) return this.precisa('o resultado caixa');
      if (X.erro) return `<div class="mf-card"><h3>02 Resultado caixa</h3><p>${this.esc(X.erro)}</p></div>`;
      const mm = (v) => (v == null ? '—' : (v / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
      const vv = (a, b, saida) => { if (!b) return '<td>—</td>'; const d = (a - b) / Math.abs(b); const pior = saida ? a > b : a < b; return `<td class="${pior ? 'mf-neg' : 'bk-pos'}">${d > 0 ? '+' : ''}${(d * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</td>`; };
      const mesTxt = MES[X.mes - 1] + '/' + P.fim.slice(2, 4);
      const tab = (D, saida) => {
        const linha = (r, forte) => `<tr class="${forte ? 'mf-forte' : ''}"><td class="l">${this.esc(r.nome)}</td><td>${mm(r.mensal.ant)}</td><td>${mm(r.mensal.orc)}</td><td>${mm(r.mensal.real)}</td>${vv(r.mensal.real, r.mensal.orc, saida)}<td>${mm(r.acum.ant)}</td><td>${mm(r.acum.orc)}</td><td>${mm(r.acum.real)}</td>${vv(r.acum.real, r.acum.orc, saida)}</tr>`;
        const rows = D.rows.map((r) => linha(r)).join('') + (D.outros ? linha(D.outros) : '') + linha({ nome: 'TOTAL', mensal: D.total, acum: D.totalA }, true);
        return `<div class="mf-card"><h3>${this.esc(D.titulo)} (R$ milhões)</h3><div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l" rowspan="2">${this.esc(D.rotulo)}</th><th colspan="4">${mesTxt}</th><th colspan="4">Acumulado jan–${mesTxt}</th></tr><tr><th>${Number(P.fim.slice(0, 4)) - 1}</th><th>Orçado</th><th>Real</th><th>Real × orç.</th><th>${Number(P.fim.slice(0, 4)) - 1}</th><th>Orçado</th><th>Real</th><th>Real × orç.</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
      };
      let ml = '';
      if (X.M) {
        const M = X.M, rot = (sl) => sl.b === 'acum' ? { o: 'Acum. orç.', r: 'Acum. real', v: 'Acum. var.' }[sl.k] : sl.b === 'mes' ? { o: mesTxt + ' orç.', r: mesTxt + ' real', v: mesTxt + ' var.' }[sl.k] : sl.b === 'fut' ? MES[sl.m - 1] + ' fcst' : sl.k === 'to' ? 'Ano orçado' : 'Ano real + fcst';
        const tr = (nome, vals, cls) => `<tr class="${cls || ''}"><td class="l">${this.esc(nome)}</td>${vals.map((v, i) => `<td class="${v < 0 ? 'mf-neg' : ''}${M.slots[i].k === 'v' ? ' bk-var' : ''}">${mm(v)}</td>`).join('')}</tr>`;
        const corpo = M.linhas.map((x) => {
          const forte = /^g_(06|08|10)$/.test(x.linha.id);
          let h = tr(x.linha.nome + (x.ajustado ? ' *' : ''), x.vals, forte ? 'mf-forte' : '');
          if (x.linha.id === 'g_09') h += X.filhos.map((f) => tr('   ' + f.nome, f.vals, 'bk-sub')).join('');
          return h;
        }).join('');
        ml = `<div class="mf-card"><h3>Fluxo de caixa da Moura Leite (R$ milhões)</h3><div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Linha</th>${M.slots.map((sl) => `<th>${this.esc(rot(sl))}</th>`).join('')}</tr></thead><tbody>
          ${tr('Saldo inicial', M.ini, 'mf-forte')}${corpo}${tr('Variação de caixa', M.variacao, 'mf-forte')}${tr('Saldo final', M.fim, 'mf-forte')}</tbody></table></div>
          ${this.fonte('Financeiro › Resultado de caixa › Caixa ML (DFC da Moura Leite: orçado, realizado e forecast). As Captações aparecem em linha própria, dentro do resultado financeiro (09.04).' + (M.temAjuste ? ' * Dividendos e aportes ajustados pela diferença dos saldos, como na tela de origem.' : ''), 'resultado-caixa', 'Resultado de caixa')}</div>`;
      } else ml = `<div class="mf-card"><p>Caixa da Moura Leite: ${this.esc(X.erroMl || '')}</p></div>`;
      return `<div class="mf-card"><p>Números do Financeiro › Resultado de caixa para ${mesTxt}: o mês e o acumulado do ano até o fim do período${this.tipo === 'mes' ? '' : ' (para trimestre, semestre e ano, a tela de origem mostra o último mês e o acumulado)'}. O realizado segue o Fechamento de meses do Integra.</p></div>`
        + tab(X.ent, false) + tab(X.sai, true) + ml;
    },
    /* ---------- anexos: inadimplência (fotos diárias da Cobrança) ---------- */
    async garantirInad() {
      if (this.inad) return;
      try {
        const docs = window.DadosCobranca ? await window.DadosCobranca.tabela('inadimplencia_snapshots').listar({ ordem: ['date', 'asc'] }) : [];
        this.inad = (docs || []).filter((d) => d && d.date && Number(d.total_value) > 1000);
      } catch (e) { this.inad = []; this.inadErro = e.message || String(e); }
    },
    /** Foto do fim do mês: a última foto com data até o último dia do mês. */
    fotoDoMes(k) { const fim = fimMes(k); let f = null; (this.inad || []).forEach((d) => { if (String(d.date) <= fim && String(d.date).slice(0, 7) === k) f = d; }); return f; },
    agingDe(f) {
      const o = { ate90: 0, acima90: 0, nAte: 0, nAcima: 0 };
      (((f && f.data_json) || {}).companies || []).forEach((c) => { const a = c.aging || {}; ['d0_30', 'd31_60', 'd61_90'].forEach((x) => { o.ate90 += Number((a[x] || {}).value) || 0; o.nAte += Number((a[x] || {}).count) || 0; }); Object.keys(a).filter((x) => ['d0_30', 'd31_60', 'd61_90'].indexOf(x) < 0).forEach((x) => { o.acima90 += Number((a[x] || {}).value) || 0; o.nAcima += Number((a[x] || {}).count) || 0; }); });
      return o;
    },
    /* ---------- anexos: pipeline de terrenos (viabilidades) ---------- */
    async garantirPipeline() {
      if (this.pipe) return;
      try {
        if (typeof window.crmCarregarGrupoSobDemanda === 'function') await window.crmCarregarGrupoSobDemanda('orcamento');
        const V = window.OrionViabilidadeCalc, B = window.OrionBanco;
        if (!V || !B || !B.db) throw new Error('O motor das viabilidades não carregou.');
        this.lendo = 'Calculando o VGV das viabilidades…'; this.pintar();
        const pad = window.OrionPremissasApp ? JSON.parse(JSON.stringify(window.OrionPremissasApp.FUNDING_PADRAO)) : {};
        const [snap, tax] = await Promise.all([B.getDocs(B.collection(B.db, 'orion_viabilidades')), window.OrionStore.ler('taxas_funding', pad)]);
        const docs = []; snap.forEach((d) => { const x = d.data(); if (x && !x.excluido) { x._id = d.id; docs.push(x); } });
        // uma linha por projeto: a viabilidade mais recente (o nome sem a data "dd/mm/aaaa - " da importação)
        const nomeBase = (n) => String(n || '').replace(/^\d{2}\/\d{2}\/\d{4}\s*-\s*/, '').replace(/\s*\(planilha[^)]*\)\s*/i, ' ').trim();
        const em = (x) => String(x.criado_em && x.criado_em.seconds ? new Date(x.criado_em.seconds * 1000).toISOString() : x.criado_em || x.created_at || x.importado_em || '');
        const porNome = {};
        docs.forEach((x) => { const k = this.normP(nomeBase(x.project_name)); if (!porNome[k] || em(x) > em(porNome[k])) porNome[k] = x; });
        let perc = null; try { perc = window.OrionPercentuais ? await window.OrionPercentuais.versaoVigente() : null; } catch (e) { perc = null; }
        const linhas = Object.values(porNome).map((x) => {
          let fases = []; try { fases = Array.isArray(x.fases) ? x.fases : JSON.parse(x.fases_json || '[]'); } catch (e) { fases = []; }
          let vgv = 0, lanc = '';
          try { const d = Object.assign({}, x, { fases }); fases.forEach((f, i) => { const r = V.calcular(V.faseDoDoc(d, i), null, tax.itens || {}); (r.monthly_cashflow || []).forEach((m) => { vgv += Number(m.VGV_Vendido) || 0; }); }); } catch (e) { vgv = null; }
          lanc = fases.map((y) => String((y.dates || {}).data_lancamento || '').slice(0, 7)).filter((t) => /^\d{4}-\d{2}$/.test(t)).sort()[0] || '';
          const arq = /(?:^|[_\/])(\d{5})_/.exec(String(x.arquivo_origem || '').split('/').pop() || '');
          const cc = String(x.obra_cc || (arq ? arq[1] : '')).replace(/\D/g, '');
          const pl = perc && (perc.linhas || []).find((l) => (cc && String(l.cod).replace(/\D/g, '').slice(0, 5) === cc) || this.normP(l.projeto).indexOf(this.normP(nomeBase(x.project_name))) >= 0);
          return { nome: nomeBase(x.project_name), cidade: x.city || '', cc, status: x.status_landbank || '', etapa: x.etapa_negociacao || '', temp: x.temperatura || '', lanc, vgv, ml: pl ? Number(pl.mlFinal) : null };
        });
        this.pipe = { linhas };
      } catch (e) { this.pipe = { erro: e.message || String(e), linhas: [] }; }
    },
    htmlPipeline() {
      const X = this.pipe;
      if (!X) return '';
      if (X.erro) return `<div class="mf-card"><h3>Pipeline de terrenos</h3><p>${this.esc(X.erro)}</p></div>`;
      const fora = /^(em andamento|lançamento|lancamento|encerrado)$/i;
      const L = X.linhas.filter((l) => !fora.test(l.status) && l.etapa !== 'Descartada');
      const agrupa = (campo, ordem) => { const m = {}; L.forEach((l) => { const k = l[campo] || 'Sem informação'; const o = m[k] || (m[k] = { n: 0, vgv: 0, ml: 0 }); o.n += 1; o.vgv += l.vgv || 0; if (l.ml != null) o.ml += (l.vgv || 0) * l.ml; }); const ks = Object.keys(m).sort((a, b) => (ordem.indexOf(a) < 0 ? 99 : ordem.indexOf(a)) - (ordem.indexOf(b) < 0 ? 99 : ordem.indexOf(b))); return ks.map((k) => `<tr><td class="l">${this.esc(k)}</td><td>${this.fi(m[k].n)}</td><td>${this.fmi(m[k].vgv)}</td><td>${this.fmi(m[k].ml)}</td></tr>`).join(''); };
      const tot = L.reduce((t, l) => t + (l.vgv || 0), 0), totMl = L.reduce((t, l) => t + (l.ml != null ? (l.vgv || 0) * l.ml : 0), 0);
      const rows = L.slice().sort((a, b) => ((b.vgv || 0) * (b.ml == null ? 0 : b.ml)) - ((a.vgv || 0) * (a.ml == null ? 0 : a.ml))).map((l) => `<tr><td class="l">${this.esc(l.nome)}${l.cidade ? ' <small>' + this.esc(l.cidade) + '</small>' : ''}</td><td>${this.esc(l.status || '—')}</td><td>${this.esc(l.etapa || '—')}</td><td>${this.esc(l.temp || '—')}</td><td>${l.lanc ? MES[Number(l.lanc.slice(5, 7)) - 1] + '/' + l.lanc.slice(2, 4) : '—'}</td><td>${this.fmi(l.vgv)}</td><td>${l.ml != null ? this.fp(l.ml) : '—'}</td><td>${l.ml != null ? this.fmi((l.vgv || 0) * l.ml) : '—'}</td></tr>`).join('');
      const cab = '<thead><tr><th class="l">Grupo</th><th>Terrenos</th><th>VGV (R$ mi)</th><th>VGV Moura Leite (R$ mi)</th></tr></thead>';
      return `<div class="mf-card"><h3>Pipeline de terrenos · ${this.fi(L.length)} terrenos · VGV R$ ${this.fmi(tot)} mi · Moura Leite R$ ${this.fmi(totMl)} mi</h3>
        <div class="bk-2col"><div><h4 class="bk-sec">Por status do empreendimento</h4><table class="cc-table mf-tab">${cab}<tbody>${agrupa('status', ['Viabilidade', 'Aprovação', 'Standby'])}</tbody></table></div>
        <div><h4 class="bk-sec">Por etapa da negociação</h4><table class="cc-table mf-tab">${cab}<tbody>${agrupa('etapa', ['Prospecção', 'Comitê', 'Proposta', 'Contraproposta', 'Contrato', 'PUP'])}</tbody></table></div>
        <div><h4 class="bk-sec">Por temperatura</h4><table class="cc-table mf-tab">${cab}<tbody>${agrupa('temp', ['Quente', 'Morno', 'Frio'])}</tbody></table></div></div>
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Terreno</th><th>Status</th><th>Etapa</th><th>Temperatura</th><th>Lançamento</th><th>VGV (R$ mi)</th><th>% Moura Leite</th><th>VGV Moura Leite (R$ mi)</th></tr></thead><tbody>${rows}</tbody></table></div>
        ${this.fonte('Viabilidade › Viabilidades: a versão mais recente de cada projeto (sem os já lançados, em andamento, encerrados e os descartados). VGV = soma do VGV vendido do fluxo da viabilidade. % Moura Leite = % final do cadastro Percentuais dos empreendimentos (versão vigente). Etapa da negociação e temperatura: campos da própria viabilidade.', 'orion-viabilidades', 'Viabilidades')}</div>`;
    },
    htmlAnexos(cols) {
      if (!this.inad) return this.precisa('a inadimplência');
      const P = cols[0], fimI = idx(P.fim), meses = [];
      for (let i = fimI - 12; i <= fimI; i++) meses.push(deIdx(i));
      const fotos = meses.map((k) => ({ k, f: this.fotoDoMes(k) }));
      const tem = fotos.filter((x) => x.f);
      const primeira = (this.inad[0] || {}).date;
      const nomeCc = (id) => { const c = ((window.AppState && (window.AppState.cachedCostCenters || window.AppState.costCenters)) || []).find((x) => String(x.id) === String(id)); return c ? c.name : id; };
      const linhas = fotos.map(({ k, f }) => {
        if (!f) return `<tr><td class="l">${MES[Number(k.slice(5, 7)) - 1]}/${k.slice(2, 4)}</td><td colspan="7"><small>sem foto da Cobrança neste mês</small></td></tr>`;
        const a = this.agingDe(f);
        return `<tr><td class="l">${MES[Number(k.slice(5, 7)) - 1]}/${k.slice(2, 4)} <small>(${String(f.date).slice(8, 10)}/${String(f.date).slice(5, 7)})</small></td><td>${this.fmil(f.total_value)}</td><td>${this.fi(f.total_count)}</td><td>${this.fi(f.total_customers)}</td><td>${this.fmil(a.ate90)}</td><td>${this.fmil(a.acima90)}</td><td>${this.fmil(f.subjudice_value)}</td><td>${this.fi(f.subjudice_count)}</td></tr>`;
      }).join('');
      const fF = (fotos[fotos.length - 1] || {}).f;
      let porProd = '';
      if (fF) {
        const ccs = [];
        (((fF.data_json || {}).companies) || []).forEach((c) => (c.cost_centers || []).forEach((x) => ccs.push({ id: x.id, n: Number(x.count) || 0, v: Number(x.value) || 0 })));
        const tot = ccs.reduce((t, x) => t + x.v, 0);
        porProd = `<div class="mf-card"><h3>Vencido por produto · ${MES[Number(P.fim.slice(5, 7)) - 1]}/${P.fim.slice(2, 4)} (R$ mil)</h3><div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Centro de custo</th><th>Parcelas vencidas</th><th>Valor vencido</th><th>% do total</th></tr></thead><tbody>
          ${ccs.sort((a, b) => b.v - a.v).slice(0, 20).map((x) => `<tr><td class="l">${this.esc(x.id)} ${this.esc(nomeCc(x.id))}</td><td>${this.fi(x.n)}</td><td>${this.fmil(x.v)}</td><td>${tot ? this.fp(x.v / tot) : '—'}</td></tr>`).join('')}</tbody></table></div></div>`;
      }
      return `<div class="mf-card"><h3>Inadimplência e cobrança jurídica (R$ mil)</h3>
        <p>Posição no fim de cada mês, pela foto diária da Cobrança (a última do mês). As fotos começam em ${primeira ? String(primeira).slice(8, 10) + '/' + String(primeira).slice(5, 7) + '/' + String(primeira).slice(0, 4) : '—'}; meses anteriores aparecem sem foto. Jurídico = títulos em subjudice no Sienge.</p>
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Mês</th><th>Vencido total</th><th>Parcelas</th><th>Clientes</th><th>Até 90 dias</th><th>Acima de 90 dias</th><th>Jurídico (valor)</th><th>Jurídico (títulos)</th></tr></thead><tbody>${linhas}</tbody></table></div>
        ${this.fonte('Cobrança › fotos da inadimplência (tabela inadimplencia_snapshots), 100% de cada empresa.', '', '')}</div>${porProd}${tem.length ? '' : ''}${this.htmlPipeline ? this.htmlPipeline(cols) : ''}`;
    },
    /* ---------- fechamento do book (foto) e "o que mudou desde o último book" ---------- */
    chaveFoto(t, ano, n) { return t + '-' + ano + '-' + (t === 'ano' ? 1 : n); },
    async garantirFotos() {
      const B = window.OrionBanco;
      if (this.fotos || !B || !B.db) return;
      const out = {};
      try { const snap = await B.getDocs(B.collection(B.db, 'book_resultados')); snap.forEach((d) => { out[d.id] = d.data(); }); } catch (e) { this.fotosErro = e.message || String(e); }
      this.fotos = out;
    },
    /** Números que o book fechado guarda (e que o "o que mudou" compara). Só o que o Book já calculou na tela. */
    metricas(cols) {
      const P = cols[0], Y = cols.find((c) => c.id === 'ytd') || P, m = {};
      const put = (k, v, rot, fmt) => { if (v != null && Number.isFinite(v)) m[k] = { v, rot, fmt }; };
      if (this.com) {
        const o = this.opDe(P.meses), y = this.opDe(Y.meses);
        put('vb_p', o.vb, 'Vendas brutas no período (un.)', 'i'); put('vl_p', o.vb - o.d, 'Vendas líquidas no período (un.)', 'i');
        put('vb_y', y.vb, 'Vendas brutas no acumulado (un.)', 'i'); put('d_y', y.d, 'Distratos no acumulado (un.)', 'i');
        put('vgv_y', y.vgvB, 'VGV vendido no acumulado (R$ mi)', 'mi'); put('vgvml_y', y.mlB - y.mlD, 'VGV líquido da Moura Leite no acumulado (R$ mi)', 'mi');
        put('tk_y', y.tkU ? y.tkG / y.tkU : null, 'Ticket médio no acumulado (R$ mil)', 'mil'); put('ret_y', y.dRec - y.dDev, 'Saldo retido dos distratos no acumulado (R$ mil)', 'mil');
      }
      const O = this.orc && this.orc[this.ano];
      if (O && O.lo.length) { const pl = this.planDe(O.lo, Y.meses); put('vb_orc_y', pl.vb, 'Vendas brutas orçadas no acumulado (un.)', 'i'); }
      const dp = this._res && this.pega('1', P, true), dy = this._res && this.pega('1', Y, true), bp = this._res && this.pega('1', P, false);
      if (dp) { put('rl_p', dp.dre.liquida, 'Receita líquida no período (R$ mil)', 'mil'); put('ll_p', dp.dre.liquido, 'Lucro líquido no período (R$ mil)', 'mil'); put('ebitda_p', dp.dre.ebitda, 'EBITDA no período (R$ mil)', 'mil'); }
      if (dy) { put('rl_y', dy.dre.liquida, 'Receita líquida no acumulado (R$ mil)', 'mil'); put('ll_y', dy.dre.liquido, 'Lucro líquido no acumulado (R$ mil)', 'mil'); }
      if (bp) { put('caixa_bp', bp.bp.caixa, 'Caixa no balanço (fim do período, R$ mil)', 'mil'); put('pl_bp', bp.bp.pl, 'Patrimônio líquido (fim do período, R$ mil)', 'mil'); }
      const X = (this.cx || {})[P.fim];
      if (X && !X.erro) { put('ent_y', X.ent.totalA.real, 'Entradas no acumulado (R$ mi)', 'mi6'); put('sai_y', X.sai.totalA.real, 'Saídas no acumulado (R$ mi)', 'mi6'); if (X.M) put('saldo_ano', X.M.fim[X.M.fim.length - 1], 'Saldo de caixa no fim do ano, real + forecast (R$ mi)', 'mi6'); }
      const f = this.inad ? this.fotoDoMes(P.fim) : null;
      if (f) { const a = this.agingDe(f); put('inad', Number(f.total_value), 'Inadimplência no fim do período (R$ mil)', 'mil'); put('inad90', a.acima90, 'Inadimplência acima de 90 dias (R$ mil)', 'mil'); put('jur', Number(f.subjudice_value), 'Cobrança jurídica (R$ mil)', 'mil'); }
      if (this.pipe && !this.pipe.erro) { const L = this.pipe.linhas.filter((l) => !/^(em andamento|lançamento|lancamento|encerrado)$/i.test(l.status) && l.etapa !== 'Descartada'); put('pipe_n', L.length, 'Terrenos no pipeline', 'i'); put('pipe_vgvml', L.reduce((t, l) => t + (l.ml != null ? (l.vgv || 0) * l.ml : 0), 0), 'VGV da Moura Leite no pipeline (R$ mi)', 'mi'); }
      return m;
    },
    fmtM(x) { if (!x) return '—'; return x.fmt === 'i' ? this.fi(x.v) : x.fmt === 'mil' ? this.fmil(x.v) : x.fmt === 'mi6' ? (x.v / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : this.fmi(x.v); },
    async fecharBook() {
      const B = window.OrionBanco, cols = this.colunas(), P = cols[0], ch = this.chaveFoto(this.tipo, this.ano, this.n);
      if (!B || !B.db) return;
      if (!window.confirm('Fechar o book de ' + P.rot + '? Os números de agora ficam guardados como foto (dá para fechar de novo depois; as fotos anteriores continuam guardadas).')) return;
      this.lendo = 'Juntando os números de todas as abas para a foto…'; this.pintar();
      try {
        await this.garantirComercial(); await this.garantirOrcado(); await this.garantirContabil(); await this.garantirCaixa(); await this.garantirInad(); await this.garantirPipeline();
        const res = {}; await Promise.all(Object.entries(this.cont).map(([k, p]) => p.then((v) => { res[k] = v; }, () => {}))); this._res = res;
        this.htmlOper(cols); // monta o cronograma
        const foto = { em: new Date().toISOString(), por: window.OrionStore ? window.OrionStore.usuario() : '', periodo: P.rot, tipo: this.tipo, ano: this.ano, n: this.n, fim: P.fim,
          metricas: this.metricas(cols), cronograma: this._crono || [], textos: Object.assign({}, this.textos || {}), visuais: Object.assign({}, this.visuaisEscolhidos || {}) };
        const sd = await B.getDoc(B.doc(B.db, 'book_resultados', ch));
        const atual = sd && sd.exists() ? sd.data() : { chave: ch, fotos: [] };
        atual.fotos = (atual.fotos || []).concat([foto]);
        atual.rascunho = Object.assign({}, this.textos || {});
        await B.setDoc(B.doc(B.db, 'book_resultados', ch), atual);
        this.fotos = Object.assign({}, this.fotos || {}, { [ch]: atual });
        this.msgFech = 'Book de ' + P.rot + ' fechado em ' + new Date().toLocaleString('pt-BR') + '.';
      } catch (e) { this.msgFech = 'Não foi possível fechar o book: ' + (e.message || e); }
      this.lendo = ''; this.pintar(); this.render();
    },
    setTexto(campo, v) { this.textos = Object.assign({}, this.textos || {}, { [campo]: String(v || '').slice(0, 4000) }); },
    async gravarRascunho() {
      const B = window.OrionBanco, ch = this.chaveFoto(this.tipo, this.ano, this.n);
      try { const sd = await B.getDoc(B.doc(B.db, 'book_resultados', ch)); const atual = sd && sd.exists() ? sd.data() : { chave: ch, fotos: [] }; atual.rascunho = Object.assign({}, this.textos || {}); await B.setDoc(B.doc(B.db, 'book_resultados', ch), atual); this.fotos = Object.assign({}, this.fotos || {}, { [ch]: atual }); this.msgFech = 'Textos guardados.'; }
      catch (e) { this.msgFech = 'Não foi possível guardar os textos: ' + (e.message || e); }
      this.render();
    },
    /** O último book fechado antes deste período (mesma visão), ou a última foto deste mesmo período. */
    anterior(ch) {
      const todas = [];
      Object.entries(this.fotos || {}).forEach(([k, d]) => (d.fotos || []).forEach((f) => todas.push(Object.assign({ chave: k }, f))));
      const mesmo = todas.filter((f) => f.tipo === this.tipo);
      const P = this.colunas()[0];
      const antes = mesmo.filter((f) => f.fim < P.fim).sort((a, b) => String(a.fim + a.em).localeCompare(String(b.fim + b.em)));
      const daqui = mesmo.filter((f) => f.chave === ch).sort((a, b) => String(a.em).localeCompare(String(b.em)));
      return { antes: antes[antes.length - 1] || null, daqui: daqui[daqui.length - 1] || null };
    },
    htmlFech(cols) {
      if (!this.fotos) return this.precisa('os books fechados');
      const P = cols[0], ch = this.chaveFoto(this.tipo, this.ano, this.n), doc = this.fotos[ch] || {};
      if (!this._textosDe || this._textosDe !== ch) { this.textos = Object.assign({}, doc.rascunho || {}); this._textosDe = ch; }
      const T = this.textos || {}, ant = this.anterior(ch);
      const agora = this.metricas(cols);
      const comp = (base, titulo) => {
        if (!base) return '';
        const ks = Object.keys(Object.assign({}, base.metricas || {}, agora));
        const rows = ks.map((k) => { const a = (base.metricas || {})[k], b = agora[k], x = a || b; const d = a && b ? b.v - a.v : null; return `<tr><td class="l">${this.esc(x.rot)}</td><td>${this.fmtM(a)}</td><td>${this.fmtM(b)}</td><td class="${d == null ? '' : d < 0 ? 'mf-neg' : 'bk-pos'}">${d == null ? '—' : this.fmtM({ v: d, fmt: x.fmt })}</td></tr>`; }).join('');
        const cron = (() => { const A = {}; (base.cronograma || []).forEach((c) => { A[c.cc] = c; }); return (this._crono || []).filter((c) => A[c.cc] && A[c.cc].novo !== c.novo).map((c) => `<li>${this.esc(c.nome)}: ${this.esc(A[c.cc].novo || '—')} → ${this.esc(c.novo || '—')}</li>`).join(''); })();
        return `<div class="mf-card"><h3>${titulo}</h3><p>Foto de ${this.esc(base.periodo)} fechada em ${new Date(base.em).toLocaleString('pt-BR')}${base.por ? ' por ' + this.esc(base.por) : ''}, comparada com os números de agora de ${this.esc(P.rot)} (abra as abas do Book para carregar tudo; o que não foi carregado aparece "—").</p>
          <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Indicador</th><th>No book fechado</th><th>Agora</th><th>Diferença</th></tr></thead><tbody>${rows}</tbody></table></div>
          ${cron ? `<h4 class="bk-sec">Lançamentos que mudaram de data</h4><ul>${cron}</ul>` : ''}</div>`;
      };
      const lista = (doc.fotos || []).slice().reverse().map((f) => `<li>${new Date(f.em).toLocaleString('pt-BR')} · ${this.esc(f.por || '')}</li>`).join('');
      return `<div class="mf-card"><h3>Fechar o book de ${this.esc(P.rot)}</h3>
        <p>Ao fechar, os números de todas as abas, as datas do cronograma e os textos abaixo ficam guardados como foto. Os números de depois podem mudar (distrato lançado com atraso, ajuste da contabilidade); a foto mostra o book como foi apresentado. Dá para fechar de novo: as fotos anteriores continuam guardadas.</p>
        <label class="bk-txt">Manchete do período (frase de abertura do book)<textarea class="avsol-texto" rows="2" oninput="OrionBookApp.setTexto('manchete', this.value)">${this.esc(T.manchete || '')}</textarea></label>
        <label class="bk-txt">Leitura do período<textarea class="avsol-texto" rows="4" oninput="OrionBookApp.setTexto('leitura', this.value)">${this.esc(T.leitura || '')}</textarea></label>
        <label class="bk-txt">Considerações para a diretoria<textarea class="avsol-texto" rows="4" oninput="OrionBookApp.setTexto('consideracoes', this.value)">${this.esc(T.consideracoes || '')}</textarea></label>
        <div class="mf-barra"><button type="button" class="btn btn-secondary" style="height:40px" onclick="OrionBookApp.gravarRascunho()">Guardar os textos</button><button type="button" class="btn btn-primary" style="height:40px" onclick="OrionBookApp.fecharBook()">Fechar o book de ${this.esc(P.rot)}</button><span>${this.esc(this.msgFech || '')}</span></div>
        ${lista ? `<h4 class="bk-sec">Fotos deste período</h4><ul>${lista}</ul>` : '<p class="bk-fonte">Este período ainda não foi fechado.</p>'}</div>
        ${comp(ant.antes, 'O que mudou desde o último book (' + (ant.antes ? this.esc(ant.antes.periodo) : '') + ')')}
        ${ant.daqui ? comp(ant.daqui, 'O que mudou desde a foto deste mesmo período') : ''}`;
    },
    htmlPainel(cols, contPode) {
      const P = cols[0], PY = cols.find((c) => c.id === 'py');
      const card = (t, val, nota, neg) => `<div class="mf-kpi"><span>${t}</span><strong class="${neg ? 'mf-neg' : ''}">${val}</strong><small>${nota}</small></div>`;
      let ops = '';
      if (this.com) {
        const o = this.opDe(P.meses), y = this.opDe(PY.meses);
        ops = card('Vendas brutas', this.fi(o.vb) + ' un.', `${this.esc(PY.tit)}: ${this.fi(y.vb)} (${this.var(o.vb, y.vb) || '—'})`)
          + card('Vendas líquidas', this.fi(o.vb - o.d) + ' un.', `${this.esc(PY.tit)}: ${this.fi(y.vb - y.d)} (${this.var(o.vb - o.d, y.vb - y.d) || '—'})`)
          + card('VGV vendido', 'R$ ' + this.fmi(o.vgvB) + ' mi', `${this.esc(PY.tit)}: R$ ${this.fmi(y.vgvB)} mi`)
          + card('Distratos ÷ vendas', this.fp(o.vb ? o.d / o.vb : null), `${this.esc(PY.tit)}: ${this.fp(y.vb ? y.d / y.vb : null)}`, o.vb && y.vb && o.d / o.vb > y.d / y.vb)
          + card('Ticket médio', 'R$ ' + this.fmil(o.tkU ? o.tkG / o.tkU : null) + ' mil', `${this.esc(PY.tit)}: R$ ${this.fmil(y.tkU ? y.tkG / y.tkU : null)} mil`)
        const O = this.orc && this.orc[this.ano], Y = cols.find((c) => c.id === 'ytd') || P;
        if (O && O.lo.length && Number(P.fim.slice(0, 4)) === this.ano) {
          const r = this.opDe(Y.meses), pl = this.planDe(O.lo, Y.meses);
          ops += card('Vendas × orçado (' + this.esc(Y.tit) + ')', this.fi(r.vb) + ' un.', 'orçado ' + this.fi(pl.vb) + ' (' + (this.var(r.vb, pl.vb) || '—') + ')', r.vb < pl.vb)
            + card('Líquidas × orçado (' + this.esc(Y.tit) + ')', this.fi(r.vb - r.d) + ' un.', 'orçado ' + this.fi(pl.vb - pl.d) + ' (' + (this.var(r.vb - r.d, pl.vb - pl.d) || '—') + ')', r.vb - r.d < pl.vb - pl.d);
        }
      }
      let cts = '';
      const dp = this._res && this.pega('1', P, true), dy = this._res && this.pega('1', PY, true);
      if (dp) {
        const a = dp.dre, b = dy ? dy.dre : null;
        cts = card('Receita líquida', 'R$ ' + this.fmi(a.liquida) + ' mi', b ? `${this.esc(PY.tit)}: R$ ${this.fmi(b.liquida)} mi (${this.var(a.liquida, b.liquida)})` : '')
          + card('Lucro líquido', 'R$ ' + this.fmi(a.liquido) + ' mi', b ? `${this.esc(PY.tit)}: R$ ${this.fmi(b.liquido)} mi (${this.var(a.liquido, b.liquido)})` : '', a.liquido < 0)
          + card('EBITDA', 'R$ ' + this.fmi(a.ebitda) + ' mi', b ? `${this.esc(PY.tit)}: R$ ${this.fmi(b.ebitda)} mi (${this.var(a.ebitda, b.ebitda)})` : '')
          + card('Margem bruta', this.fp(a.liquida ? a.bruto / a.liquida : null), b ? `${this.esc(PY.tit)}: ${this.fp(b.liquida ? b.bruto / b.liquida : null)}` : '')
          + card('Margem líquida', this.fp(a.liquida ? a.liquido / a.liquida : null), b ? `${this.esc(PY.tit)}: ${this.fp(b.liquida ? b.liquido / b.liquida : null)}` : '');
      }
      const s = this._res && this.pega('1', P, false);
      if (s) cts += card('Caixa no fim do período', 'R$ ' + this.fmi(s.bp.caixa) + ' mi', 'balancete (1.1.01), Moura Leite individual');
      return `<div class="mf-card"><h3>Painel de indicadores · ${this.esc(P.tit)}</h3><p>Comparação com ${this.esc(PY.tit)}. Comercial: Dashboard Comercial. Resultado: balancete do Sienge (Moura Leite individual)${contPode ? ', período ainda não fechado pela contabilidade' : ''}. Orçado, caixa, carteira e expansão entram na fase 2.</p>
        <h4 class="bk-sec">Comercial</h4><div class="mf-kpis">${ops || '<p>Lendo…</p>'}</div>
        <h4 class="bk-sec">Resultado</h4><div class="mf-kpis">${cts || '<p>Lendo…</p>'}</div></div>`;
    }
  };
  App._fp = (v) => App.fp(v);
  window.OrionBookApp = App;
  document.addEventListener('tabChanged', (e) => { if (e.detail === 'orion-book') App.init(); });
})();
