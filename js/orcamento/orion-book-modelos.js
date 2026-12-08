/* Órion › Book de resultados › Modelos de apresentação (08/12/2026).
 * Mesma linha dos templates da Central de e-mail (do Israel), sem misturar os cadastros:
 *  - variáveis {{...}} com nome e grupo; frases prontas ("22% acima do orçado") e blocos ({{bloco:...}} no nome do gráfico);
 *  - o modelo é um arquivo PowerPoint (o desenho de vocês); o Integra só troca os marcadores pelos números do Book;
 *  - modelo novo ou alterado fica "pendente" até um administrador aprovar; registra quem subiu e quem aprovou;
 *  - conferência ao subir: marcadores que o Book conhece, os que não conhece e as áreas de bloco;
 *  - na montagem, quem gera escolhe o visual de cada bloco ("Original do modelo" vem marcado; Tabela ou Cartões);
 *    as escolhas podem ser guardadas com um nome; o book fechado guarda os visuais escolhidos.
 *  - modelos Diretoria, Conselho e Gerencial podem usar o mesmo arquivo com seleções de slides diferentes.
 * Slide com números e sem nenhum marcador sai com um aviso "ainda não ligado ao Book" (os números são os do modelo).
 * Grava: orion_config/book_modelos (cadastro) e book_modelos_arquivos/<id> (o arquivo). Gera o .pptx no navegador. */
(function () {
  const A = window.OrionBookApp;
  if (!A) return;
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const MES_NOME = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const k2 = (a, m) => a + '-' + String(m).padStart(2, '0');
  const idx = (k) => Number(k.slice(0, 4)) * 12 + Number(k.slice(5, 7)) - 1;
  const CHAVE = 'book_modelos';
  const xmlEsc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  /** Dicionário de variáveis: token, grupo e o que é. */
  const VARS = [
    ['periodo_extenso', 'Período', 'Período por extenso (ex.: setembro 2026, 3º trimestre 2026)'], ['periodo_titulo', 'Período', 'Período por extenso com a 1ª letra maiúscula (Setembro 2026)'], ['rot_p', 'Período', 'Período curto (set/26, 3T26)'], ['rot_py', 'Período', 'Mesmo período do ano anterior'],
    ['rot_ytd', 'Período', 'Acumulado do ano (jan–set)'], ['rot_ytd_maiusc', 'Período', 'Acumulado em maiúsculas (JAN–SET)'], ['mes_ref', 'Período', 'Mês do fim do período (set)'], ['mes_ref_nome', 'Período', 'Mês por extenso (setembro)'],
    ['ano', 'Período', 'Ano'], ['ano_ant', 'Período', 'Ano anterior'], ['aa', 'Período', 'Ano com dois dígitos'],
    ['vb_ytd', 'Comercial', 'Vendas brutas no acumulado (un.)'], ['vb_orc_ytd', 'Comercial', 'Vendas brutas orçadas no acumulado'], ['vb_ytd_ant', 'Comercial', 'Vendas brutas no acumulado do ano anterior'], ['vb_ytd_frase_orc', 'Frases', 'Vendas brutas × orçado em frase ("22% acima do orçado")'],
    ['vl_ytd', 'Comercial', 'Vendas líquidas no acumulado'], ['vl_orc_ytd', 'Comercial', 'Vendas líquidas orçadas no acumulado'], ['vl_ytd_ant', 'Comercial', 'Vendas líquidas no acumulado do ano anterior'], ['vl_var_orc', 'Comercial', 'Vendas líquidas × orçado (+9%)'], ['vl_ytd_frase_orc', 'Frases', 'Vendas líquidas × orçado em frase'],
    ['d_ytd', 'Comercial', 'Distratos no acumulado (un.)'], ['d_ytd_x_orc', 'Comercial', 'Distratos ÷ orçado (2,1×)'], ['taxa_dist_ytd', 'Comercial', 'Distratos ÷ vendas brutas no acumulado'], ['taxa_dist_ytd_ant', 'Comercial', 'Taxa do ano anterior'], ['taxa_dist_orc_ytd', 'Comercial', 'Taxa orçada'],
    ['vgv_ano_rf', 'Comercial', 'VGV do ano, real + forecast (R$ M)'], ['vgv_ano_frase_orc', 'Frases', 'VGV do ano × orçado em frase'],
    ['vgvml_ytd', 'Comercial', 'VGV da Moura Leite no acumulado (R$ M)'], ['vgvml_orc_ytd', 'Comercial', 'VGV da Moura Leite orçado no acumulado'], ['vgvml_ytd_ant', 'Comercial', 'VGV da Moura Leite no acumulado do ano anterior'],
    ['vgvml_ano_rf', 'Comercial', 'VGV da Moura Leite no ano, real + forecast'], ['vgvml_ano_orc', 'Comercial', 'VGV da Moura Leite orçado no ano'], ['vgvml_ano_var_orc', 'Comercial', 'VGV da Moura Leite no ano × orçado'],
    ['tk_int_ytd', 'Comercial', 'Ticket médio interno no acumulado (R$ mil)'], ['tk_int_ytd_ant', 'Comercial', 'Ticket médio interno do ano anterior'],
    ['lanc_total', 'Comercial', 'Lançamentos do orçamento do ano'], ['lanc_adiados', 'Comercial', 'Lançamentos adiados'], ['lanc_no_prazo', 'Comercial', 'Lançamentos no prazo'], ['lanc_no_prazo_txt', 'Comercial', '"3 de 10"'],
    ['ent_ytd', 'Caixa', 'Entradas no acumulado (R$ M)'], ['ent_orc_ytd', 'Caixa', 'Entradas orçadas no acumulado'], ['ent_ytd_ant', 'Caixa', 'Entradas no acumulado do ano anterior'],
    ['fcf_ytd', 'Caixa', 'Fluxo de caixa livre da Moura Leite no acumulado (R$ M, com sinal)'], ['fcf_ytd_orc', 'Caixa', 'FCF orçado no acumulado'], ['fcf_ytd_dif', 'Caixa', 'FCF real − orçado'],
    ['saldo_mes', 'Caixa', 'Saldo de caixa no fim do mês (R$ M)'], ['saldo_mes_orc', 'Caixa', 'Saldo orçado no fim do mês'], ['saldo_ano_rf', 'Caixa', 'Saldo no fim do ano, real + forecast'], ['saldo_ano_orc', 'Caixa', 'Saldo orçado no fim do ano'], ['saldo_ano_var_orc', 'Caixa', 'Saldo do ano × orçado'],
    ['rl_ytd', 'Contábil', 'Receita líquida no acumulado (R$ M)'], ['rl_ytd_ant', 'Contábil', 'Receita líquida do ano anterior'], ['ll_ytd', 'Contábil', 'Lucro líquido no acumulado'], ['ll_ytd_ant', 'Contábil', 'Lucro líquido do ano anterior'], ['ll_ytd_var_ant', 'Contábil', 'Lucro × ano anterior (+24%)'],
    ['ll_p', 'Contábil', 'Lucro líquido no período'], ['ll_py', 'Contábil', 'Lucro líquido no mesmo período do ano anterior'], ['ebitda_ytd', 'Contábil', 'EBITDA no acumulado'], ['ebitda_ytd_ant', 'Contábil', 'EBITDA do ano anterior'], ['ebitda_ytd_var_ant', 'Contábil', 'EBITDA × ano anterior'], ['margem_ebitda_ytd', 'Contábil', 'Margem EBITDA'],
    ['mb_ytd', 'Contábil', 'Margem bruta no acumulado'], ['mb_ytd_ant', 'Contábil', 'Margem bruta do ano anterior'],
    ['inad_mi', 'Carteira', 'Inadimplência no fim do período (R$ M)'], ['inad_mi_ant', 'Carteira', 'Inadimplência 12 meses antes'], ['jur_mi', 'Carteira', 'Cobrança jurídica (R$ M)'], ['jur_mi_ant', 'Carteira', 'Cobrança jurídica 12 meses antes'],
    ['pipe_vgvml', 'Expansão', 'VGV da Moura Leite no pipeline de terrenos (R$ M)'],
    ['painel_resumo', 'Frases', 'Resumo do painel ("11 indicadores melhores…")'], ['texto_manchete', 'Textos', 'Manchete do período (aba Fechamento)'], ['texto_leitura', 'Textos', 'Leitura do período'], ['texto_consideracoes', 'Textos', 'Considerações para a diretoria'],
    ['rot_ytg_maiusc', 'Período', 'Resto do ano em maiúsculas (OUT–DEZ)'], ['forecast_versao', 'Comercial', 'Nome do forecast usado'],
    ['vb_ytg', 'Comercial', 'Vendas brutas no resto do ano (forecast)'], ['vb_ano', 'Comercial', 'Vendas brutas no ano (real + forecast)'], ['vl_ytg', 'Comercial', 'Vendas líquidas no resto do ano'], ['vl_ano', 'Comercial', 'Vendas líquidas no ano'],
    ['d_orc_ytd', 'Comercial', 'Distratos orçados no acumulado'], ['d_ano', 'Comercial', 'Distratos no ano (real + forecast)'], ['vgv_ano', 'Comercial', 'VGV no ano, real + forecast (R$ M)'], ['vgvml_ano', 'Comercial', 'VGV da Moura Leite no ano, real + forecast'], ['vgvml_ytg', 'Comercial', 'VGV da Moura Leite no resto do ano'],
    ['<medida>_<período>_orc / _ant / _dif_orc / _var_orc / _dif_ant / _var_ant / _frase_orc', 'Comercial', 'Para vb, vl, d, vgv e vgvml em ytd, ytg e ano: orçado, ano anterior, diferença e variação (ex.: vl_ano_var_orc)'],
    ['nd', 'Outros', 'Traço (dado que o Book ainda não tem)']
  ];
  const STS = ['st_vb', 'st_vl', 'st_vgvml', 'st_tk', 'st_lanc', 'st_dist', 'st_inad', 'st_jur', 'st_ent', 'st_fcf', 'st_saldo_mes', 'st_saldo_ano', 'st_rl', 'st_ll', 'st_ebitda', 'st_llp', 'st_mb', 'st_nd'];
  STS.forEach((t) => VARS.push([t, 'Status', 'Status do indicador no painel (✔ melhor ou igual à referência, ✖ pior, – sem referência)']));
  const BLOCOS = {
    vendas_brutas_mes: 'Vendas brutas por mês (ano anterior, orçado, real, forecast)', vendas_liquidas_mes: 'Vendas líquidas por mês',
    vgv_mes: 'VGV vendido por mês (R$ M)', distratos_mes: 'Distratos por mês'
  };
  const VISUAIS = [['original', 'Original do modelo'], ['tabela', 'Tabela'], ['cartoes', 'Cartões']];

  Object.assign(A, {
    modelos: null, mdVer: 0, mdMsg: '', mdSel: '', mdEscolhas: {},
    isAdm() { try { return typeof window.isCrmAdministrator === 'function' && !!window.isCrmAdministrator(window.AppState && window.AppState.currentUser); } catch (e) { return false; } },
    async garantirModelos() {
      if (this.modelos) return;
      try { const r = await window.OrionStore.ler(CHAVE, []); this.modelos = Array.isArray(r.itens) ? r.itens : []; this.mdVer = r.versao || 0; } catch (e) { this.modelos = []; this.mdMsg = 'Não consegui ler os modelos: ' + (e.message || e); }
    },
    async gravarModelos(lista) {
      const r = await window.OrionStore.ler(CHAVE, []);
      this.mdVer = await window.OrionStore.gravar(CHAVE, lista, r.versao || 0);
      this.modelos = lista;
    },

    /* ---------- números do Book para os marcadores ---------- */
    f1(v, d) { return v == null || !Number.isFinite(v) ? '–' : v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }); },
    sinal(v, d) { return v == null || !Number.isFinite(v) ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }); },
    pctTxt(a, b) { if (a == null || b == null || !b) return '–'; const d = (a - b) / Math.abs(b) * 100; return (d > 0 ? '+' : d < 0 ? '−' : '') + Math.abs(d).toLocaleString('pt-BR', { maximumFractionDigits: 0 }) + '%'; },
    frase(a, b, nome) { if (a == null || b == null || !b) return 'sem ' + nome + ' para comparar'; const d = Math.round((a - b) / Math.abs(b) * 100); return d === 0 ? 'em linha com o ' + nome : Math.abs(d) + '% ' + (d > 0 ? 'acima' : 'abaixo') + ' do ' + nome; },
    /** Junta tudo o que o Book calcula (todas as abas) para gerar a apresentação. */
    async carregarTudo() {
      await this.garantirComercial(); await this.garantirOrcado(); await this.garantirContabil(); await this.garantirCaixa(); await this.garantirInad(); await this.garantirPipeline();
      const res = {}; await Promise.all(Object.entries(this.cont).map(([k, p]) => p.then((v) => { res[k] = v; }, () => {}))); this._res = res;
      this.htmlOper(this.colunas()); // monta o cronograma
    },
    valores(cols) {
      const P = cols[0], Y = cols.find((c) => c.id === 'ytd') || P, PY = cols.find((c) => c.id === 'py'), YY = cols.find((c) => c.id === 'ytdy') || PY, ano = this.ano;
      const v = {}, st = {};
      const mesN = Number(P.fim.slice(5, 7));
      v.ano = String(ano); v.ano_ant = String(ano - 1); v.aa = String(ano).slice(2);
      v.rot_p = P.rot; v.rot_py = PY.rot; v.rot_ytd = 'jan–' + MES[mesN - 1]; v.rot_ytd_maiusc = v.rot_ytd.toUpperCase(); v.mes_ref = MES[mesN - 1]; v.mes_ref_nome = MES_NOME[mesN - 1];
      v.periodo_extenso = this.tipo === 'mes' ? MES_NOME[mesN - 1] + ' ' + ano : this.tipo === 'tri' ? this.n + 'º trimestre ' + ano : this.tipo === 'sem' ? this.n + 'º semestre ' + ano : String(ano);
      v.periodo_titulo = v.periodo_extenso.charAt(0).toUpperCase() + v.periodo_extenso.slice(1);
      v.nd = '–';
      const comp = (k, real, ref, menorMelhor) => { st[k] = real == null || ref == null || !Number.isFinite(real) || !Number.isFinite(ref) ? '–' : (menorMelhor ? real <= ref : real >= ref) ? '✔' : '✖'; };
      if (this.com) {
        const oY = this.opDe(Y.meses), oYY = this.opDe(YY.meses);
        v.vb_ytd = this.f1(oY.vb, 0); v.vb_ytd_ant = this.f1(oYY.vb, 0); v.vl_ytd = this.f1(oY.vb - oY.d, 0); v.vl_ytd_ant = this.f1(oYY.vb - oYY.d, 0); v.d_ytd = this.f1(oY.d, 0);
        v.taxa_dist_ytd = oY.vb ? this.f1(oY.d / oY.vb * 100, 1) + '%' : '–'; v.taxa_dist_ytd_ant = oYY.vb ? this.f1(oYY.d / oYY.vb * 100, 1) + '%' : '–';
        v.vgvml_ytd = this.f1(oY.mlB / 1e6, 1); v.vgvml_ytd_ant = this.f1(oYY.mlB / 1e6, 1);
        const ti = (o) => { let u = 0, g = 0; Object.values(o.prod).forEach((x) => { u += x.vInt || 0; g += x.vgvInt || 0; }); return u ? g / u : null; };
        const tY = ti(oY), tYY = ti(oYY); v.tk_int_ytd = this.f1(tY == null ? null : tY / 1000, 1); v.tk_int_ytd_ant = this.f1(tYY == null ? null : tYY / 1000, 1); comp('st_tk', tY, tYY);
        const O = this.orc && this.orc[ano];
        if (O && O.lo.length) {
          const plY = this.planDe(O.lo, Y.meses), anoM = MES.map((_, i) => k2(ano, i + 1)), plA = this.planDe(O.lo, anoM);
          const lf = O.versao ? O.lf[O.versao] || [] : [], fimI = idx(P.fim), rAte = this.opDe(anoM.filter((k) => idx(k) <= fimI)), fD = this.planDe(lf, anoM.filter((k) => idx(k) > fimI));
          const rf = { vb: rAte.vb + fD.vb, d: rAte.d + fD.d, vgvB: rAte.vgvB + fD.vgvB, mlB: rAte.mlB + fD.mlB };
          v.vb_orc_ytd = this.f1(plY.vb, 0); v.vl_orc_ytd = this.f1(plY.vb - plY.d, 0); v.vl_var_orc = this.pctTxt(oY.vb - oY.d, plY.vb - plY.d);
          v.vb_ytd_frase_orc = this.frase(oY.vb, plY.vb, 'orçado'); v.vl_ytd_frase_orc = this.frase(oY.vb - oY.d, plY.vb - plY.d, 'orçado');
          v.d_ytd_x_orc = plY.d ? this.f1(oY.d / plY.d, 1) + '×' : '–'; v.taxa_dist_orc_ytd = plY.vb ? this.f1(plY.d / plY.vb * 100, 1) + '%' : '–';
          v.vgv_ano_rf = this.f1(rf.vgvB / 1e6, 1); v.vgv_ano_frase_orc = this.frase(rf.vgvB, plA.vgvB, 'orçado');
          v.vgvml_orc_ytd = this.f1(plY.mlB / 1e6, 1); v.vgvml_ano_rf = this.f1(rf.mlB / 1e6, 1); v.vgvml_ano_orc = this.f1(plA.mlB / 1e6, 1); v.vgvml_ano_var_orc = this.pctTxt(rf.mlB, plA.mlB);
          comp('st_vb', oY.vb, plY.vb); comp('st_vl', oY.vb - oY.d, plY.vb - plY.d); comp('st_vgvml', oY.mlB, plY.mlB); comp('st_dist', oY.vb ? oY.d / oY.vb : null, plY.vb ? plY.d / plY.vb : null, true);
        } else { comp('st_vb', oY.vb, oYY.vb); comp('st_vl', oY.vb - oY.d, oYY.vb - oYY.d); comp('st_vgvml', oY.mlB, oYY.mlB); comp('st_dist', oY.vb ? oY.d / oY.vb : null, oYY.vb ? oYY.d / oYY.vb : null, true); }
        // famílias real × orçado × ano anterior: acumulado (ytd), resto do ano em forecast (ytg) e ano (real + forecast)
        {
          const anoM = MES.map((_, i) => k2(ano, i + 1)), fimI = idx(P.fim), antM = MES.map((_, i) => k2(ano - 1, i + 1));
          const ytgM = anoM.filter((k) => idx(k) > fimI), ytgA = antM.filter((k, i) => idx(anoM[i]) > fimI);
          const lf = O && O.versao ? O.lf[O.versao] || [] : [], vazio = { vb: 0, d: 0, vgvB: 0, mlB: 0 };
          const pl = (ms) => (O && O.lo.length ? this.planDe(O.lo, ms) : null), fc = (ms) => (lf.length ? this.planDe(lf, ms) : (ms.length ? null : vazio));
          const rAte = this.opDe(anoM.filter((k) => idx(k) <= fimI)), fY = fc(ytgM);
          const soma = (a, b) => (a && b ? { vb: a.vb + b.vb, d: a.d + b.d, vgvB: a.vgvB + b.vgvB, mlB: a.mlB + b.mlB } : null);
          const ini = { ytd: [this.opDe(Y.meses), pl(Y.meses), this.opDe(YY.meses)], ytg: [fY, pl(ytgM), this.opDe(ytgA)], ano: [soma(rAte, fY), pl(anoM), this.opDe(antM)] };
          const med = { vb: (o) => o.vb, vl: (o) => o.vb - o.d, d: (o) => o.d, vgv: (o) => o.vgvB / 1e6, vgvml: (o) => o.mlB / 1e6 };
          const fmt = (m, x) => (m === 'vgv' || m === 'vgvml' ? this.f1(x, 1) : this.f1(x, 0)), dif = (m, x) => (m === 'vgv' || m === 'vgvml' ? this.sinal(x, 1) : this.sinal(x, 0));
          Object.entries(med).forEach(([m, g]) => Object.entries(ini).forEach(([p, [r, o, a]]) => {
            const R = r ? g(r) : null, Oo = o ? g(o) : null, An = a ? g(a) : null, b = m + '_' + p;
            if (R != null) v[b] = fmt(m, R);
            if (Oo != null) { v[p === 'ytd' ? m + '_orc_ytd' : b + '_orc'] = fmt(m, Oo); if (R != null) { v[b + '_dif_orc'] = dif(m, R - Oo); v[b + '_var_orc'] = this.pctTxt(R, Oo); v[b + '_frase_orc'] = this.frase(R, Oo, 'orçado'); } }
            if (An != null) { v[b + '_ant'] = fmt(m, An); if (R != null) { v[b + '_dif_ant'] = dif(m, R - An); v[b + '_var_ant'] = this.pctTxt(R, An); } }
          }));
          v.rot_ytg_maiusc = ytgM.length ? (MES[mesN % 12] + (ytgM.length > 1 ? '–dez' : '')).toUpperCase() : '–';
          v.forecast_versao = O && O.versao ? O.versao : 'sem forecast';
        }
        const cr = this._crono || [];
        const adi = cr.filter((c) => c.novo && c.orc && idx(c.novo) > idx(c.orc)).length, noPrazo = cr.filter((c) => c.novo && c.orc && idx(c.novo) <= idx(c.orc)).length;
        v.lanc_total = String(cr.length); v.lanc_adiados = String(adi); v.lanc_no_prazo = String(noPrazo); v.lanc_no_prazo_txt = noPrazo + ' de ' + cr.length;
        comp('st_lanc', noPrazo, cr.length);
      }
      const dY = this._res && this.pega('1', Y, true), dYY = this._res && this.pega('1', YY, true), dP = this._res && this.pega('1', P, true), dPY = this._res && this.pega('1', PY, true);
      const mi = (x) => this.f1(x == null ? null : x / 1e6, 1);
      if (dY) {
        const a = dY.dre, b = dYY ? dYY.dre : null;
        v.rl_ytd = mi(a.liquida); v.ll_ytd = mi(a.liquido); v.ebitda_ytd = mi(a.ebitda); v.mb_ytd = a.liquida ? this.f1(a.bruto / a.liquida * 100, 0) + '%' : '–'; v.margem_ebitda_ytd = a.liquida ? this.f1(a.ebitda / a.liquida * 100, 0) + '%' : '–';
        if (b) { v.rl_ytd_ant = mi(b.liquida); v.ll_ytd_ant = mi(b.liquido); v.ebitda_ytd_ant = mi(b.ebitda); v.mb_ytd_ant = b.liquida ? this.f1(b.bruto / b.liquida * 100, 0) + '%' : '–'; v.ll_ytd_var_ant = this.pctTxt(a.liquido, b.liquido); v.ebitda_ytd_var_ant = this.pctTxt(a.ebitda, b.ebitda);
          comp('st_rl', a.liquida, b.liquida); comp('st_ll', a.liquido, b.liquido); comp('st_ebitda', a.ebitda, b.ebitda); comp('st_mb', a.liquida ? a.bruto / a.liquida : null, b.liquida ? b.bruto / b.liquida : null); }
      }
      if (dP) { v.ll_p = mi(dP.dre.liquido); if (dPY) { v.ll_py = mi(dPY.dre.liquido); comp('st_llp', dP.dre.liquido, dPY.dre.liquido); } }
      const X = (this.cx || {})[P.fim];
      if (X && !X.erro) {
        v.ent_ytd = mi(X.ent.totalA.real); v.ent_orc_ytd = mi(X.ent.totalA.orc); v.ent_ytd_ant = mi(X.ent.totalA.ant); comp('st_ent', X.ent.totalA.real, X.ent.totalA.orc);
        if (X.M) {
          const M = X.M, si = (k, b) => M.slots.findIndex((s) => s.k === k && s.b === b);
          const iR = si('r', 'acum') >= 0 ? si('r', 'acum') : si('r', 'mes'), iO = si('o', 'acum') >= 0 ? si('o', 'acum') : si('o', 'mes');
          const fcf = M.linhas.find((x) => x.linha.id === 'g_08');
          if (fcf) { const r = fcf.vals[iR], o = fcf.vals[iO]; v.fcf_ytd = this.sinal(r / 1e6, 1); v.fcf_ytd_orc = this.sinal(o / 1e6, 1); v.fcf_ytd_dif = this.sinal((r - o) / 1e6, 1); comp('st_fcf', r, o); }
          const mR = si('r', 'mes'), mO = si('o', 'mes'), tf = si('tf', 'ano'), to = si('to', 'ano');
          v.saldo_mes = mi(M.fim[mR]); v.saldo_mes_orc = mi(M.fim[mO]); v.saldo_ano_rf = mi(M.fim[tf]); v.saldo_ano_orc = mi(M.fim[to]); v.saldo_ano_var_orc = this.pctTxt(M.fim[tf], M.fim[to]);
          comp('st_saldo_mes', M.fim[mR], M.fim[mO]); comp('st_saldo_ano', M.fim[tf], M.fim[to]);
        }
      }
      if (this.inad) {
        const f = this.fotoDoMes(P.fim), f0 = this.fotoDoMes(k2(Number(P.fim.slice(0, 4)) - 1, mesN));
        const m2 = (x) => this.f1(x == null ? null : Number(x) / 1e6, 2);
        if (f) { v.inad_mi = m2(f.total_value); v.jur_mi = m2(f.subjudice_value); }
        if (f0) { v.inad_mi_ant = m2(f0.total_value); v.jur_mi_ant = m2(f0.subjudice_value); }
        comp('st_inad', f ? Number(f.total_value) : null, f0 ? Number(f0.total_value) : null, true); comp('st_jur', f ? Number(f.subjudice_value) : null, f0 ? Number(f0.subjudice_value) : null, true);
      }
      if (this.pipe && !this.pipe.erro) { const L = this.pipe.linhas.filter((l) => !/^(em andamento|lançamento|lancamento|encerrado)$/i.test(l.status) && l.etapa !== 'Descartada'); v.pipe_vgvml = this.f1(L.reduce((t, l) => t + (l.ml != null ? (l.vgv || 0) * l.ml : 0), 0) / 1e6, 0); }
      st.st_nd = '–';
      Object.assign(v, st);
      const vals = Object.values(st), bons = vals.filter((x) => x === '✔').length, ruins = vals.filter((x) => x === '✖').length, sem = STS.length - bons - ruins;
      v.painel_resumo = `${bons} indicadores no orçado ou melhor (ou acima do ano anterior), ${ruins} piores e ${sem} sem referência`;
      const T = this.textos || {};
      v.texto_manchete = T.manchete || ''; v.texto_leitura = T.leitura || ''; v.texto_consideracoes = T.consideracoes || '';
      return v;
    },
    /** Séries dos blocos (gráficos): categorias e séries na ordem do gráfico do modelo. */
    series(cols) {
      const P = cols[0], ano = this.ano, fimI = idx(P.fim), O = this.orc && this.orc[ano], lf = O && O.versao ? O.lf[O.versao] || [] : [];
      const cats = MES.slice();
      const mk = (f, fp) => [
        { nome: String(ano - 1), vals: MES.map((_, i) => f(this.opDe([k2(ano - 1, i + 1)]))) },
        { nome: 'Orçado ' + ano, vals: MES.map((_, i) => (O ? fp(this.planDe(O.lo, [k2(ano, i + 1)])) : null)) },
        { nome: 'Real ' + ano, vals: MES.map((_, i) => (idx(k2(ano, i + 1)) <= fimI ? f(this.opDe([k2(ano, i + 1)])) : null)) },
        { nome: 'Forecast', vals: MES.map((_, i) => (idx(k2(ano, i + 1)) > fimI && lf.length ? fp(this.planDe(lf, [k2(ano, i + 1)])) : null)) }
      ];
      return {
        vendas_brutas_mes: { cats, series: mk((o) => o.vb, (o) => o.vb) },
        vendas_liquidas_mes: { cats, series: mk((o) => o.vb - o.d, (o) => o.vb - o.d) },
        vgv_mes: { cats, series: mk((o) => Math.round(o.vgvB / 1e5) / 10, (o) => Math.round(o.vgvB / 1e5) / 10) },
        distratos_mes: { cats, series: mk((o) => o.d, (o) => o.d) }
      };
    },

    /* ---------- leitura do arquivo (conferência) ---------- */
    async lerPptx(buf) {
      const Z = await window.JSZip.loadAsync(buf);
      const pres = await Z.file('ppt/presentation.xml').async('string'), rels = await Z.file('ppt/_rels/presentation.xml.rels').async('string');
      const alvo = {}; rels.replace(/<Relationship\b[^>]*>/g, (r) => { const id = /Id="([^"]+)"/.exec(r), t = /Target="([^"]+)"/.exec(r); if (id && t) alvo[id[1]] = t[1].replace(/^\/?ppt\//, ''); return r; });
      const slides = []; pres.replace(/<p:sldId\b[^>]*r:id="([^"]+)"[^>]*\/>/g, (m, rid) => { slides.push({ rid, arq: 'ppt/' + alvo[rid] }); return m; });
      return { Z, pres, rels, slides };
    },
    async conferir(buf) {
      const L = await this.lerPptx(buf), conhecidas = new Set(VARS.map((x) => x[0])), familia = /^(vb|vl|d|vgv|vgvml)_(ytd|ytg|ano)(_orc|_ant|_dif_orc|_var_orc|_dif_ant|_var_ant|_frase_orc)?$|^(vb|vl|d|vgv|vgvml)_orc_ytd$/, tokens = {}, blocos = [], desconhecidos = new Set(), porSlide = [];
      for (let i = 0; i < L.slides.length; i++) {
        const x = await L.Z.file(L.slides[i].arq).async('string');
        const ts = []; x.replace(/\{\{([a-z0-9_]+)\}\}/gi, (m, t) => { ts.push(t); tokens[t] = (tokens[t] || 0) + 1; if (!conhecidas.has(t) && !familia.test(t)) desconhecidos.add(t); return m; });
        x.replace(/name="\{\{bloco:([a-z0-9_]+)\}\}"/gi, (m, b) => { blocos.push({ slide: i + 1, bloco: b, conhecido: !!BLOCOS[b] }); return m; });
        porSlide.push({ n: i + 1, tokens: ts.length });
      }
      return { slides: L.slides.length, tokens: Object.keys(tokens).length, desconhecidos: [...desconhecidos], blocos, porSlide };
    },
    async subirModelo(input) {
      const f = input && input.files && input.files[0];
      if (!f) return;
      const nome = (document.getElementById('bkm-nome') || {}).value || f.name.replace(/\.pptx$/i, '');
      const publico = (document.getElementById('bkm-publico') || {}).value || 'Diretoria';
      const slidesTxt = (document.getElementById('bkm-slides') || {}).value || '';
      try {
        this.mdMsg = 'Conferindo o arquivo…'; this.render();
        const buf = await f.arrayBuffer();
        const conf = await this.conferir(buf);
        const B = window.OrionBanco, id = 'm' + Date.now(), arqId = 'a' + Date.now();
        let bin = ''; const u8 = new Uint8Array(buf); for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
        const b64 = btoa(bin), TAM = 500000, partes = Math.ceil(b64.length / TAM);
        for (let p = 1; p < partes; p++) await B.setDoc(B.doc(B.db, 'book_modelos_arquivos', arqId + '_' + p), { b64: b64.slice(p * TAM, (p + 1) * TAM) });
        await B.setDoc(B.doc(B.db, 'book_modelos_arquivos', arqId), { nome: f.name, tamanho: u8.length, partes, b64: b64.slice(0, TAM), em: new Date().toISOString() });
        const quem = window.OrionStore.usuario();
        const novo = { id, nome, publico, arquivoId: arqId, arquivoNome: f.name, slides: this.lerSlides(slidesTxt, conf.slides), status: 'pendente', criadoPor: quem, criadoEm: new Date().toISOString(), conferencia: conf, presets: [] };
        await this.garantirModelos();
        await this.gravarModelos((this.modelos || []).concat([novo]));
        this.mdSel = id; this.mdMsg = `Modelo "${nome}" subiu e está pendente de aprovação de um administrador.`;
      } catch (e) { this.mdMsg = 'Não foi possível subir o modelo: ' + (e.message || e); }
      this.render();
    },
    /** "1-3, 22, 24" → [1,2,3,22,24]; vazio = todos. */
    lerSlides(t, total) {
      const s = String(t || '').trim(); if (!s) return null;
      const out = new Set(); s.split(/[,;\s]+/).forEach((p) => { const m = /^(\d+)(?:-(\d+))?$/.exec(p); if (!m) return; const a = Number(m[1]), b = Number(m[2] || m[1]); for (let i = a; i <= b && i <= (total || 999); i++) out.add(i); });
      return [...out].sort((a, b) => a - b);
    },
    async criarDerivados(id) {
      const m = (this.modelos || []).find((x) => x.id === id); if (!m) return;
      const quem = window.OrionStore.usuario(), agora = new Date().toISOString(), n = (m.conferencia && m.conferencia.slides) || 0;
      const sugestao = { Conselho: [1, 2, 3, 22, 23, 24, 26, 27, 28, 33, 35], Gerencial: null };
      const novos = Object.entries(sugestao).map(([pub, sl], i) => Object.assign({}, m, { id: 'm' + (Date.now() + i), nome: m.nome.replace(/Diretoria/i, '').trim() + ' – ' + pub, publico: pub, slides: sl ? sl.filter((x) => x <= n) : null, status: 'pendente', criadoPor: quem, criadoEm: agora, aprovadoPor: '', aprovadoEm: '', presets: [] }));
      await this.gravarModelos((this.modelos || []).concat(novos));
      this.mdMsg = 'Criados os modelos Conselho e Gerencial com o mesmo arquivo (pendentes de aprovação). Ajuste os slides de cada um se quiser.'; this.render();
    },
    async aprovarModelo(id) {
      if (!this.isAdm()) { this.mdMsg = 'Só um administrador aprova modelos.'; this.render(); return; }
      const lista = (this.modelos || []).map((m) => (m.id === id ? Object.assign({}, m, { status: 'aprovado', aprovadoPor: window.OrionStore.usuario(), aprovadoEm: new Date().toISOString() }) : m));
      await this.gravarModelos(lista); this.mdMsg = 'Modelo aprovado.'; this.render();
    },
    async mudarSlides(id, txt) {
      const lista = (this.modelos || []).map((m) => (m.id === id ? Object.assign({}, m, { slides: this.lerSlides(txt, (m.conferencia || {}).slides), status: 'pendente', aprovadoPor: '', aprovadoEm: '' }) : m));
      await this.gravarModelos(lista); this.mdMsg = 'Slides alterados: o modelo voltou para pendente de aprovação.'; this.render();
    },
    async arquivoDe(m) {
      const B = window.OrionBanco, sd = await B.getDoc(B.doc(B.db, 'book_modelos_arquivos', m.arquivoId));
      if (!sd || !sd.exists()) throw new Error('O arquivo do modelo não foi encontrado.');
      const d0 = sd.data(); let b64 = d0.b64 || '';
      for (let p = 1; p < (Number(d0.partes) || 1); p++) { const sp = await B.getDoc(B.doc(B.db, 'book_modelos_arquivos', m.arquivoId + '_' + p)); if (!sp || !sp.exists()) throw new Error('Falta uma parte do arquivo do modelo.'); b64 += sp.data().b64 || ''; }
      const bin = atob(b64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      return u8.buffer;
    },
    baixar(blob, nome) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000); },
    async baixarModelo(id) { const m = (this.modelos || []).find((x) => x.id === id); if (!m) return; try { this.baixar(new Blob([await this.arquivoDe(m)]), m.arquivoNome || (m.nome + '.pptx')); } catch (e) { this.mdMsg = e.message || String(e); this.render(); } },
    setEscolha(bloco, v) { this.mdEscolhas = Object.assign({}, this.mdEscolhas, { [bloco]: v }); },
    async guardarPreset(id) {
      const nome = (document.getElementById('bkm-preset') || {}).value; if (!nome) return;
      const lista = (this.modelos || []).map((m) => (m.id === id ? Object.assign({}, m, { presets: (m.presets || []).filter((p) => p.nome !== nome).concat([{ nome, escolhas: Object.assign({}, this.mdEscolhas) }]) }) : m));
      await this.gravarModelos(lista); this.mdMsg = 'Escolhas guardadas como "' + nome + '".'; this.render();
    },
    usarPreset(id, nome) { const m = (this.modelos || []).find((x) => x.id === id), p = m && (m.presets || []).find((x) => x.nome === nome); if (p) { this.mdEscolhas = Object.assign({}, p.escolhas); this.render(); } },

    /* ---------- geração ---------- */
    trocarChart(xml, S) {
      let i = 0;
      return xml.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, (ser) => {
        const s = S.series[i++]; if (!s) return ser;
        const pts = (vals) => `<c:ptCount val="${vals.length}"/>` + vals.map((v, j) => (v == null || !Number.isFinite(v) ? '' : `<c:pt idx="${j}"><c:v>${v}</c:v></c:pt>`)).join('');
        ser = ser.replace(/(<c:tx>[\s\S]*?<c:v>)([^<]*)(<\/c:v>)/, (m, a, b, c) => a + xmlEsc(s.nome) + c);
        ser = ser.replace(/(<c:cat>[\s\S]*?<c:strCache>)[\s\S]*?(<\/c:strCache>)/, (m, a, c) => a + `<c:ptCount val="${S.cats.length}"/>` + S.cats.map((t, j) => `<c:pt idx="${j}"><c:v>${xmlEsc(t)}</c:v></c:pt>`).join('') + c);
        ser = ser.replace(/(<c:val>[\s\S]*?<c:numCache>)([\s\S]*?)(<\/c:numCache>)/, (m, a, b, c) => { const fc = /<c:formatCode>[\s\S]*?<\/c:formatCode>/.exec(b); return a + (fc ? fc[0] : '') + pts(s.vals) + c; });
        return ser;
      });
    },
    /** Tabela ou cartões no lugar do gráfico (mesma posição e tamanho). */
    quadroXml(frame, S, tipo) {
      const pos = /<p:xfrm>([\s\S]*?)<\/p:xfrm>/.exec(frame), off = pos ? /<a:off x="(\d+)" y="(\d+)"\/>/.exec(pos[1]) : null, ext = pos ? /<a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(pos[1]) : null;
      const x = off ? off[1] : 457200, y = off ? off[2] : 1371600, cx = ext ? Number(ext[1]) : 8000000, cy = ext ? Number(ext[2]) : 3000000;
      const fmt = (v) => (v == null || !Number.isFinite(v) ? '–' : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 }));
      const cel = (t, b, sz, cor) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="ctr"/><a:r><a:rPr lang="pt-BR" sz="${sz}"${b ? ' b="1"' : ''}><a:solidFill><a:srgbClr val="${cor || '1F2937'}"/></a:solidFill></a:rPr><a:t>${xmlEsc(t)}</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>`;
      let linhas = [], cols = 0;
      if (tipo === 'cartoes') {
        const ss = S.series.filter((s) => s.vals.some((v) => v != null));
        cols = ss.length;
        linhas = [ss.map((s) => cel(s.nome, true, 1200, '475569')), ss.map((s) => cel(fmt(s.vals.reduce((t, v) => t + (Number(v) || 0), 0)), true, 2800, '105436'))];
      } else {
        cols = S.cats.length + 2;
        linhas = [[cel('', true, 900)].concat(S.cats.map((c) => cel(c, true, 900, '475569'))).concat([cel('Total', true, 900, '475569')])].concat(S.series.map((s) => [cel(s.nome, true, 900)].concat(s.vals.map((v) => cel(fmt(v), false, 900))).concat([cel(fmt(s.vals.reduce((t, v) => t + (Number(v) || 0), 0)), true, 900)])));
      }
      const w = Math.floor(cx / Math.max(1, cols)), h = Math.floor(cy / Math.max(1, linhas.length));
      return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${9000 + Math.floor(Math.random() * 900)}" name="Quadro do Book"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="1"/><a:tblGrid>${Array.from({ length: cols }, () => `<a:gridCol w="${w}"/>`).join('')}</a:tblGrid>${linhas.map((l) => `<a:tr h="${h}">${l.join('')}</a:tr>`).join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
    },
    avisoXml() {
      return '<p:sp><p:nvSpPr><p:cNvPr id="9999" name="Aviso do Book"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="304800" y="76200"/><a:ext cx="6400800" cy="320040"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FEE2E2"/></a:solidFill></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="pt-BR" sz="1100" b="1"><a:solidFill><a:srgbClr val="B91C1C"/></a:solidFill></a:rPr><a:t>Slide ainda não ligado ao Book: os números são os do modelo original.</a:t></a:r></a:p></p:txBody></p:sp>';
    },
    async gerar(id) {
      const m = (this.modelos || []).find((x) => x.id === id);
      if (!m) return;
      if (m.status !== 'aprovado') { this.mdMsg = 'O modelo precisa ser aprovado por um administrador antes de gerar.'; this.render(); return; }
      const cols = this.colunas(), P = cols[0];
      try {
        this.mdMsg = 'Juntando os números do Book (pode levar uns minutos na primeira vez)…'; this.render();
        await this.carregarTudo();
        const V = this.valores(cols), S = this.series(cols);
        const L = await this.lerPptx(await this.arquivoDe(m));
        const manter = m.slides ? new Set(m.slides) : null, faltou = new Set();
        const relsDe = (arq) => arq.replace(/slides\/(slide\d+\.xml)$/, 'slides/_rels/$1.rels');
        for (let i = 0; i < L.slides.length; i++) {
          const sl = L.slides[i], n = i + 1;
          if (manter && !manter.has(n)) continue;
          let x = await L.Z.file(sl.arq).async('string');
          const tinha = /\{\{/.test(x);
          x = x.replace(/\{\{([a-z0-9_]+)\}\}/gi, (mm, t) => { if (V[t] == null || V[t] === '') { if (!/^texto_/.test(t)) faltou.add(t); return /^texto_/.test(t) ? '' : '–'; } return xmlEsc(V[t]); });
          // blocos (gráficos com nome {{bloco:...}})
          const relsTxt = L.Z.file(relsDe(sl.arq)) ? await L.Z.file(relsDe(sl.arq)).async('string') : '';
          const frames = [];
          x.replace(/<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/g, (fr) => { const b = /name="\{\{bloco:([a-z0-9_]+)\}\}"/i.exec(fr); if (b) frames.push({ fr, bloco: b[1] }); return fr; });
          for (const f of frames) {
            const dados = S[f.bloco]; if (!dados) continue;
            const vis = this.mdEscolhas[f.bloco] || 'original';
            if (vis === 'original') {
              const rid = /<c:chart\b[^>]*r:id="([^"]+)"/.exec(f.fr); const alvo = rid ? new RegExp('Id="' + rid[1] + '"[^>]*Target="([^"]+)"').exec(relsTxt) || new RegExp('Target="([^"]+)"[^>]*Id="' + rid[1] + '"').exec(relsTxt) : null;
              if (alvo) { const caminho = 'ppt/' + alvo[1].replace(/^\.\.\//, ''); const cf = L.Z.file(caminho); if (cf) L.Z.file(caminho, this.trocarChart(await cf.async('string'), dados)); }
            } else x = x.replace(f.fr, this.quadroXml(f.fr, dados, vis));
          }
          const temNumero = /<a:t>[^<]*\d[^<]*<\/a:t>/.test(x) || /<c:chart\b/.test(x);
          if (!tinha && temNumero && n > 1) x = x.replace('</p:spTree>', this.avisoXml() + '</p:spTree>');
          L.Z.file(sl.arq, x);
        }
        // marcadores nos layouts (rodapé)
        for (const nome of Object.keys(L.Z.files).filter((n) => /^ppt\/slideLayouts\/[^/]+\.xml$/.test(n))) {
          const t = await L.Z.file(nome).async('string');
          if (/\{\{/.test(t)) L.Z.file(nome, t.replace(/\{\{([a-z0-9_]+)\}\}/gi, (mm, k) => (V[k] == null ? '–' : xmlEsc(V[k]))));
        }
        // tira os slides fora do modelo (e as notas deles)
        if (manter) {
          let pres = L.pres, rels = L.rels, ct = await L.Z.file('[Content_Types].xml').async('string');
          for (let i = 0; i < L.slides.length; i++) {
            if (manter.has(i + 1)) continue;
            const sl = L.slides[i];
            pres = pres.replace(new RegExp('<p:sldId\\b[^>]*r:id="' + sl.rid + '"[^>]*\\/>'), '');
            rels = rels.replace(new RegExp('<Relationship\\b[^>]*Id="' + sl.rid + '"[^>]*\\/>'), '');
            const rf = L.Z.file(relsDe(sl.arq));
            if (rf) { const rt = await rf.async('string'); const nt = /Target="\.\.\/notesSlides\/(notesSlide\d+\.xml)"/.exec(rt); if (nt) { L.Z.remove('ppt/notesSlides/' + nt[1]); L.Z.remove('ppt/notesSlides/_rels/' + nt[1] + '.rels'); ct = ct.replace(new RegExp('<Override\\b[^>]*PartName="/ppt/notesSlides/' + nt[1] + '"[^>]*\\/>'), ''); } L.Z.remove(relsDe(sl.arq)); }
            L.Z.remove(sl.arq);
            ct = ct.replace(new RegExp('<Override\\b[^>]*PartName="/' + sl.arq + '"[^>]*\\/>'), '');
          }
          L.Z.file('ppt/presentation.xml', pres); L.Z.file('ppt/_rels/presentation.xml.rels', rels); L.Z.file('[Content_Types].xml', ct);
        }
        const blob = await L.Z.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
        this.visuaisEscolhidos = Object.assign({}, this.mdEscolhas);
        this.baixar(blob, `Book de resultados ${P.rot.replace('/', '-')} – ${m.nome}.pptx`);
        this.mdMsg = 'Apresentação gerada.' + (faltou.size ? ' Sem número no Book (saiu "–"): ' + [...faltou].join(', ') + '.' : '') + ' Os gráficos "Original do modelo" foram atualizados; ao editar os dados de um gráfico no PowerPoint, a planilha interna ainda tem os números do modelo.';
      } catch (e) { this.mdMsg = 'Não foi possível gerar: ' + (e.message || e); }
      this.render();
    },

    /* ---------- tela ---------- */
    htmlModelos(cols) {
      if (!this.modelos) return this.precisa('os modelos');
      const P = cols[0], adm = this.isAdm(), sel = (this.modelos || []).find((m) => m.id === this.mdSel);
      const linhas = (this.modelos || []).map((m) => `<tr class="${m.id === this.mdSel ? 'mf-dif' : ''}"><td class="l"><a href="javascript:void(0)" onclick="OrionBookApp.mdSel='${m.id}';OrionBookApp.render()"><b>${this.esc(m.nome)}</b></a><br><small>${this.esc(m.arquivoNome || '')}</small></td><td>${this.esc(m.publico)}</td><td>${m.slides ? m.slides.length + ' slides' : 'todos'}</td>
        <td>${m.status === 'aprovado' ? '<span class="bk-pos">aprovado</span>' : '<span class="mf-neg">pendente</span>'}<br><small>${this.esc(m.status === 'aprovado' ? (m.aprovadoPor || '') : (m.criadoPor || ''))}</small></td>
        <td>${m.status !== 'aprovado' && adm ? `<button type="button" class="btn btn-primary" style="height:32px" onclick="OrionBookApp.aprovarModelo('${m.id}')">Aprovar</button>` : ''} <button type="button" class="btn btn-secondary" style="height:32px" onclick="OrionBookApp.baixarModelo('${m.id}')">Baixar o modelo</button></td></tr>`).join('');
      let det = '';
      if (sel) {
        const c = sel.conferencia || {};
        const blocos = (c.blocos || []).map((b) => `<tr><td class="l">Slide ${b.slide} · ${this.esc(BLOCOS[b.bloco] || b.bloco)}${b.conhecido ? '' : ' <span class="mf-neg">(bloco que o Book não conhece)</span>'}</td><td><select class="idx-select" onchange="OrionBookApp.setEscolha('${this.esc(b.bloco)}',this.value)">${VISUAIS.map(([v, t]) => `<option value="${v}" ${(this.mdEscolhas[b.bloco] || 'original') === v ? 'selected' : ''}>${t}</option>`).join('')}</select></td></tr>`).join('');
        det = `<div class="mf-card"><h3>${this.esc(sel.nome)} · ${this.esc(sel.publico)}</h3>
          <p>Conferência do arquivo: ${c.slides || 0} slides, ${c.tokens || 0} marcadores diferentes que o Book conhece${(c.desconhecidos || []).length ? `, <span class="mf-neg">${c.desconhecidos.length} que não conhece: ${this.esc(c.desconhecidos.join(', '))}</span>` : ''}, ${(c.blocos || []).length} áreas de bloco. Slides sem marcador e com números saem com o aviso "ainda não ligado ao Book".</p>
          <div class="mf-barra" style="align-items:flex-end"><label>Slides deste modelo (vazio = todos; ex.: 1-3, 22, 26)<input class="idx-input" style="width:260px;height:40px" value="${this.esc(sel.slides ? sel.slides.join(', ') : '')}" onchange="OrionBookApp.mudarSlides('${sel.id}', this.value)"></label>
          ${/diretoria/i.test(sel.publico) ? `<button type="button" class="btn btn-secondary" style="height:40px" onclick="OrionBookApp.criarDerivados('${sel.id}')">Criar também Conselho e Gerencial com este arquivo</button>` : ''}</div>
          ${blocos ? `<h4 class="bk-sec">Visual de cada bloco nesta montagem</h4><table class="cc-table mf-tab"><thead><tr><th class="l">Bloco</th><th>Visual</th></tr></thead><tbody>${blocos}</tbody></table>
          <div class="mf-barra" style="align-items:flex-end"><label>Guardar estas escolhas como<input id="bkm-preset" class="idx-input" style="width:240px;height:40px" placeholder="ex.: Book trimestral – diretoria"></label><button type="button" class="btn btn-secondary" style="height:40px" onclick="OrionBookApp.guardarPreset('${sel.id}')">Guardar escolhas</button>
          ${(sel.presets || []).length ? `<label>Usar escolhas guardadas<select class="idx-select" onchange="OrionBookApp.usarPreset('${sel.id}', this.value)"><option value="">—</option>${sel.presets.map((p) => `<option>${this.esc(p.nome)}</option>`).join('')}</select></label>` : ''}</div>` : ''}
          <div class="mf-barra"><button type="button" class="btn btn-primary" style="height:40px" ${sel.status === 'aprovado' ? '' : 'disabled title="Falta a aprovação de um administrador"'} onclick="OrionBookApp.gerar('${sel.id}')">Gerar a apresentação de ${this.esc(P.rot)}</button></div></div>`;
      }
      const grupos = {}; VARS.forEach(([t, g, d]) => { (grupos[g] = grupos[g] || []).push([t, d]); });
      const dic = Object.entries(grupos).map(([g, l]) => `<h4 class="bk-sec">${this.esc(g)}</h4><table class="cc-table mf-tab"><tbody>${l.map(([t, d]) => `<tr><td class="l"><code>{{${t}}}</code></td><td class="l">${this.esc(d)}</td></tr>`).join('')}</tbody></table>`).join('')
        + `<h4 class="bk-sec">Blocos (nome do gráfico no PowerPoint)</h4><table class="cc-table mf-tab"><tbody>${Object.entries(BLOCOS).map(([b, d]) => `<tr><td class="l"><code>{{bloco:${b}}}</code></td><td class="l">${this.esc(d)}</td></tr>`).join('')}</tbody></table>`;
      return `<div class="mf-card"><h3>Modelos de apresentação</h3>
        <p>O modelo é um arquivo PowerPoint com marcadores <code>{{...}}</code> no lugar dos números (mesmo jeito dos templates da Central de e-mail). Ao gerar, o Integra troca os marcadores pelos números do Book do período escolhido. Modelo novo ou alterado fica pendente até um administrador aprovar.</p>
        <div class="mf-barra" style="align-items:flex-end"><label>Nome<input id="bkm-nome" class="idx-input" style="width:240px;height:40px" placeholder="ex.: Book de resultados – Diretoria"></label>
          <label>Público<select id="bkm-publico" class="idx-select" style="height:40px"><option>Diretoria</option><option>Conselho</option><option>Gerencial</option></select></label>
          <label>Slides (vazio = todos)<input id="bkm-slides" class="idx-input" style="width:160px;height:40px"></label>
          <label class="btn btn-secondary" style="height:40px;display:inline-flex;align-items:center;cursor:pointer">Subir modelo (.pptx)<input type="file" accept=".pptx" hidden onchange="OrionBookApp.subirModelo(this)"></label></div>
        ${this.mdMsg ? `<p><b>${this.esc(this.mdMsg)}</b></p>` : ''}
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Modelo</th><th>Público</th><th>Slides</th><th>Situação</th><th></th></tr></thead><tbody>${linhas || '<tr><td colspan="5">Nenhum modelo ainda. Suba o PowerPoint preparado com os marcadores.</td></tr>'}</tbody></table></div></div>
        ${det}
        <details class="mf-card"><summary><b>Dicionário de variáveis</b> (para montar um modelo novo no PowerPoint)</summary>${dic}</details>`;
    }
  });
})();
