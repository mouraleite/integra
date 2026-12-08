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
    vgv_mes: 'VGV vendido por mês (R$ M)', distratos_mes: 'Distratos por mês',
    estoque_produto: 'Estoque à venda no início e no fim do mês, por produto', ticket_produto: 'Ticket realizado × previsto por produto (R$ mil)',
    fcf_ponte: 'FCF real − orçado por linha do caixa (R$ M)', caixa_ponte: 'Do saldo orçado ao saldo do forecast (R$ M)', spe_trimestres: 'Lucro das SPEs por trimestre (R$ mil)',
    juridico_mes: 'Cobrança jurídica nos últimos 13 meses (R$ M)', vencido_produto: 'Vencido por produto (R$ M)', funil_etapas: 'Terrenos por etapa da negociação', pipeline_terrenos: 'Maiores terrenos do pipeline por VGV MLDU'
  };
  const TABELAS = {
    cronograma: 'Cronograma de lançamentos (orçado × real/forecast)', vb_produto_orc: 'Vendas brutas por produto × orçado', vgvml_produto: 'VGV MLDU por produto (resto do ano e ano)',
    vendas_distratos_produto: 'Vendas × distratos por produto', distratos_valores: 'Recebido, devolvido, permuta e saldo dos distratos', ticket_mix: 'Vendas internas e ticket por produto',
    entradas: 'Entradas por empreendimento (mês e acumulado)', saidas: 'Saídas por grupo (mês e acumulado)', fcf: 'Fluxo de caixa da Moura Leite', dre: 'DRE Moura Leite (mês, trimestre, acumulado)',
    bp_ativo: 'Balanço: ativo', bp_passivo: 'Balanço: passivo e PL', spes: 'SPEs: lucro por trimestre, receita, ativo e PL', vencido_produto: 'Vencido por produto'
  };
  /* marcadores dos slides detalhados (orion-book-slides.js) */
  const SLIDES_VARS = 'mes_ref_maiusc mes_ref_nome_cap aa_ant frase_vb_produto vgvml_top2 vpd_ytd vpd_p d_p frase_dist_produto dist_top3_pct dist_top3_txt dist_antigos_vxd dist_antigos_n dist_taxa_lanc_txt dist_taxa_max_nome dist_taxa_min_nome dist_ate5_n dist_ate5_pct dist_rec dist_rec_ant dist_dev dist_dev_ant dist_dev_x dist_ret dist_ret_pct dist_ret_pct_ant dist_ret_p dist_ret_pct_p dist_ret_pct_py tk_ytd tk_orc_ytd tk_ext_ytd tk_ext_ytd_ant tk_ext_ytd_var_ant tk_int_ytd_var_ant lim_pop pop_pct pop_pct_ant tk_sem_pop tk_sem_pop_var preco_acima_txt est_fim est_top_nome est_top_pct vso_b_p vso_l_p vso_b_ytd vso_l_ytd vso_b_p_ant vso_l_p_ant vso_b_ytd_ant vso_l_ytd_ant vso_b_p_sem_top ent_ytd_frase_orc ent_p ent_p_orc ent_p_frase_orc sai_ytd sai_ytd_frase_orc sai_p sai_p_orc sai_p_frase_orc saldo_ini_ano fcf_ano_rf fcf_ano_orc fcf_ano_dif fcf_ytg fcf_ytg_mes ml_ytd rot_tri rot_tri_ant rl_tri ll_tri rl_tri_ant ll_tri_ant bp_ativo bp_carteira spe_lucro_ytd inad_ate90 inad_ate90_n inad_acima90 inad_acima90_n inad_ate90_ant inad_acima90_ant jur_n jur_pct inad_top2_txt inad_top2_pct pipe_n pipe_quente pipe_morno pipe_frio pipe_semtemp pipe_quente_x funil_n funil_pup funil_comite funil_prop funil_contrato tk_fora_n cobertura_meses saidas_media_mes'.split(' ');
  SLIDES_VARS.forEach((t) => VARS.push([t, 'Slides detalhados', 'Número dos slides detalhados do book (veja o nome no modelo de exemplo)']));
  const VISUAIS = [['original', 'Original do modelo'], ['colunas', 'Gráfico de colunas'], ['barras', 'Gráfico de barras (deitado)'], ['linhas', 'Gráfico de linhas'], ['tabela', 'Tabela'], ['cartoes', 'Cartões']];

  A.BLOCOS = BLOCOS; A.VARS = VARS; A.TABELAS = TABELAS;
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
      if (this.carregarExtras) await this.carregarExtras(this.colunas());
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
          if (fcf) { const aR = si('r', 'acum'), aO = si('o', 'acum'), mR0 = si('r', 'mes'), mO0 = si('o', 'mes'), r = (aR >= 0 ? fcf.vals[aR] : 0) + fcf.vals[mR0], o = (aO >= 0 ? fcf.vals[aO] : 0) + fcf.vals[mO0]; void iR; void iO; v.fcf_ytd = this.sinal(r / 1e6, 1); v.fcf_ytd_orc = this.sinal(o / 1e6, 1); v.fcf_ytd_dif = this.sinal((r - o) / 1e6, 1); comp('st_fcf', r, o); }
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
      Object.keys(T).forEach((k) => { v['texto_' + k] = T[k] || ''; });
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
      const L = await this.lerPptx(buf), conhecidas = new Set(VARS.map((x) => x[0])), familia = /^(vb|vl|d|vgv|vgvml)_(ytd|ytg|ano)(_orc|_ant|_dif_orc|_var_orc|_dif_ant|_var_ant|_frase_orc)?$|^(vb|vl|d|vgv|vgvml)_orc_ytd$/, tokens = {}, porSlideTextos = {}, blocos = [], tabelas = [], desconhecidos = new Set(), porSlide = [];
      for (let i = 0; i < L.slides.length; i++) {
        const x = await L.Z.file(L.slides[i].arq).async('string');
        const ts = []; x.replace(/\{\{([a-z0-9_]+)\}\}/gi, (m, t) => { ts.push(t); if (/^texto_/.test(t) && !porSlideTextos[t]) porSlideTextos[t] = i + 1; tokens[t] = (tokens[t] || 0) + 1; if (!conhecidas.has(t) && !familia.test(t) && !/^(texto_[a-z0-9_]+|pipe_temp_\d+)$/.test(t)) desconhecidos.add(t); return m; });
        x.replace(/name="\{\{bloco:([a-z0-9_]+)\}\}"/gi, (m, b) => { blocos.push({ slide: i + 1, bloco: b, conhecido: !!BLOCOS[b] }); return m; });
        x.replace(/name="\{\{tabela:([a-z0-9_]+)\}\}"/gi, (m, b) => { tabelas.push({ slide: i + 1, tabela: b, conhecido: !!TABELAS[b] }); return m; });
        porSlide.push({ n: i + 1, tokens: ts.length });
      }
      return { slides: L.slides.length, tokens: Object.keys(tokens).length, desconhecidos: [...desconhecidos], blocos, tabelas, porSlide, textos: Object.keys(tokens).filter((t) => /^texto_/.test(t)).sort((a, b) => (porSlideTextos[a] || 0) - (porSlideTextos[b] || 0)), porSlideTextos };
    },
    async gravarArquivo(f, buf) {
      const B = window.OrionBanco, arqId = 'a' + Date.now();
      let bin = ''; const u8 = new Uint8Array(buf); for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
      const b64 = btoa(bin), TAM = 500000, partes = Math.ceil(b64.length / TAM);
      for (let p = 1; p < partes; p++) await B.setDoc(B.doc(B.db, 'book_modelos_arquivos', arqId + '_' + p), { b64: b64.slice(p * TAM, (p + 1) * TAM) });
      await B.setDoc(B.doc(B.db, 'book_modelos_arquivos', arqId), { nome: f.name, tamanho: u8.length, partes, b64: b64.slice(0, TAM), em: new Date().toISOString() });
      return arqId;
    },
    /** Troca o arquivo PowerPoint de um modelo (mesmo nome, público, escolhas guardadas); volta para pendente de aprovação.
     *  O arquivo anterior continua guardado (não se apaga nada). */
    async trocarArquivo(id, input) {
      const f = input && input.files && input.files[0]; if (!f) return;
      try {
        this.mdMsg = 'Conferindo o arquivo novo…'; this.render();
        const buf = await f.arrayBuffer(), conf = await this.conferir(buf), arqId = await this.gravarArquivo(f, buf);
        await this.garantirModelos();
        const quem = window.OrionStore.usuario(), agora = new Date().toISOString();
        const lista = (this.modelos || []).map((m) => (m.id === id ? Object.assign({}, m, { arquivoId: arqId, arquivoNome: f.name, conferencia: conf, status: 'pendente', aprovadoPor: '', aprovadoEm: '', trocadoPor: quem, trocadoEm: agora, arquivosAnteriores: (m.arquivosAnteriores || []).concat([{ arquivoId: m.arquivoId, arquivoNome: m.arquivoNome, ate: agora }]) }) : m));
        await this.gravarModelos(lista); this.pv = null;
        this.mdMsg = 'Arquivo trocado. O modelo voltou para pendente de aprovação de um administrador.';
      } catch (e) { this.mdMsg = 'Não foi possível trocar o arquivo: ' + (e.message || e); }
      this.render();
    },
    async subirModelo(input) {
      const f = input && input.files && input.files[0];
      if (!f) return;
      const nome = (document.getElementById('bkm-nome') || {}).value || f.name.replace(/\.pptx$/i, '');
      const publico = (document.getElementById('bkm-publico') || {}).value || 'Diretoria';
      const tipo = (document.getElementById('bkm-tipo') || {}).value === 'cenarios' ? 'cenarios' : 'book';
      try {
        this.mdMsg = 'Conferindo o arquivo…'; this.render();
        const buf = await f.arrayBuffer();
        const conf = await this.conferir(buf);
        const id = 'm' + Date.now(), arqId = await this.gravarArquivo(f, buf);
        const quem = window.OrionStore.usuario();
        const novo = { id, nome, publico, tipo, arquivoId: arqId, arquivoNome: f.name, slides: null, status: 'pendente', criadoPor: quem, criadoEm: new Date().toISOString(), conferencia: conf, presets: [] };
        await this.garantirModelos();
        await this.gravarModelos((this.modelos || []).concat([novo]));
        this.mdSel = id; this.mdMsg = `Modelo "${nome}" subiu e está pendente de aprovação de um administrador.`;
      } catch (e) { this.mdMsg = 'Não foi possível subir o modelo: ' + (e.message || e); }
      this.render();
    },
    /** Slides que ficam fora desta apresentação: a escolha da prévia no período; sem escolha, os que estavam fora da
     *  seleção antiga do modelo (ex.: Conselho). O modelo sempre carrega todos os slides do arquivo. */
    foraDe(m, total) {
      if (this.pvFora && this.pvFora[m.id]) return this.pvFora[m.id];
      const s = new Set(); if (m.slides && m.slides.length) for (let q = 1; q <= total; q++) if (m.slides.indexOf(q) < 0) s.add(q);
      return s;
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
    usarPreset(id, nome) { const m = (this.modelos || []).find((x) => x.id === id), p = m && (m.presets || []).find((x) => x.nome === nome); if (p) { this.mdEscolhas = Object.assign({}, p.escolhas); this.setTexto('__visuais', JSON.stringify(this.mdEscolhas)); this.render(); } },

    /* ---------- geração ---------- */
    trocarChart(xml, S) {
      const sers = xml.match(/<c:ser>[\s\S]*?<\/c:ser>/g) || [];
      if (sers.length && S.series.length !== sers.length) {
        // séries a mais: copia a última (mesmo visual); a menos: tira as sobras
        const ult = sers[sers.length - 1]; let extra = '';
        for (let j = sers.length; j < S.series.length; j++) extra += ult.replace(/<c:idx val="\d+"\/>/, '<c:idx val="' + j + '"/>').replace(/<c:order val="\d+"\/>/, '<c:order val="' + j + '"/>').replace(/(<c:spPr>[\s\S]*?<a:srgbClr val=")[0-9A-Fa-f]{6}/, (m, x1) => x1 + ['F37021', '6B8474', '1B8253'][(j - sers.length) % 3]);
        if (extra) xml = xml.replace(ult, ult + extra);
        else { let k = 0; xml = xml.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, (m) => (k++ < S.series.length ? m : '')); }
      }
      if (S.titulo) xml = xml.replace(/<c:title>[\s\S]*?<\/c:title>/, (tt) => { let k = 0; return tt.replace(/<a:t>[^<]*<\/a:t>/g, () => (k++ ? '<a:t></a:t>' : '<a:t>' + xmlEsc(S.titulo) + '</a:t>')); });
      const fRef = /<c:f>([^<!]+)!/.exec(xml), aba = fRef ? fRef[1] : 'Sheet1', col = (j) => String.fromCharCode(66 + j), n = S.cats.length + 1;
      let i = 0;
      return xml.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, (ser) => {
        const j = i, s = S.series[i++]; if (!s) return ser;
        const C = col(j);
        ser = ser.replace(/(<c:tx>[\s\S]*?<c:f>)[^<]*(<\/c:f>)/, (m, x1, x2) => x1 + aba + '!$' + C + '$1' + x2).replace(/(<c:cat>[\s\S]*?<c:f>)[^<]*(<\/c:f>)/, (m, x1, x2) => x1 + aba + '!$A$2:$A$' + n + x2).replace(/(<c:val>[\s\S]*?<c:f>)[^<]*(<\/c:f>)/, (m, x1, x2) => x1 + aba + '!$' + C + '$2:$' + C + '$' + n + x2);
        ser = ser.replace(/<c:dPt>[\s\S]*?<\/c:dPt>/g, '');
        if (s.cores) { const dp = s.cores.map((c, q) => (c ? `<c:dPt><c:idx val="${q}"/><c:invertIfNegative val="0"/><c:bubble3D val="0"/><c:spPr><a:solidFill><a:srgbClr val="${c}"/></a:solidFill></c:spPr></c:dPt>` : '')).join(''); ser = ser.replace(/(<c:dLbls>|<c:cat>|<c:val>)/, dp + '$1'); }
        const pts = (vals) => `<c:ptCount val="${vals.length}"/>` + vals.map((v, j) => (v == null || !Number.isFinite(v) ? '' : `<c:pt idx="${j}"><c:v>${v}</c:v></c:pt>`)).join('');
        ser = ser.replace(/(<c:tx>[\s\S]*?<c:v>)([^<]*)(<\/c:v>)/, (m, a, b, c) => a + xmlEsc(s.nome) + c);
        ser = ser.replace(/(<c:cat>[\s\S]*?<c:strCache>)[\s\S]*?(<\/c:strCache>)/, (m, a, c) => a + `<c:ptCount val="${S.cats.length}"/>` + S.cats.map((t, j) => `<c:pt idx="${j}"><c:v>${xmlEsc(t)}</c:v></c:pt>`).join('') + c);
        ser = ser.replace(/(<c:val>[\s\S]*?<c:numCache>)([\s\S]*?)(<\/c:numCache>)/, (m, a, b, c) => { const fc = /<c:formatCode>[\s\S]*?<\/c:formatCode>/.exec(b); return a + (fc ? fc[0] : '') + pts(s.vals) + c; });
        return ser;
      });
    },
    /** Comentários automáticos dos slides: frases montadas só com os números do Book (nada inventado).
     *  O que o usuário escrever no campo vale no lugar do automático. */
    textosAuto(V) {
      const ok = (...ks) => ks.every((k) => V[k] != null && V[k] !== '' && V[k] !== '–');
      const t = {}, f = (k, ks, txt) => { if (ok(...ks)) t[k] = txt(); };
      f('manchete', ['vb_ytd', 'vb_ytd_frase_orc', 'll_ytd', 'saldo_mes'], () => `Vendas brutas de ${V.vb_ytd} unidades no acumulado (${V.vb_ytd_frase_orc}), lucro de R$ ${V.ll_ytd} M${ok('ll_ytd_var_ant') ? ' (' + V.ll_ytd_var_ant + ' sobre ' + V.ano_ant + ')' : ''} e saldo de caixa de R$ ${V.saldo_mes} M no fim de ${V.mes_ref_nome}.`);
      const lei = [];
      if (ok('vl_ytd', 'vl_ytd_frase_orc')) lei.push(`Vendas líquidas de ${V.vl_ytd} unidades no acumulado, ${V.vl_ytd_frase_orc}.`);
      if (ok('taxa_dist_ytd', 'taxa_dist_orc_ytd')) lei.push(`Taxa de distrato de ${V.taxa_dist_ytd} (orçado ${V.taxa_dist_orc_ytd}; ${V.ano_ant}: ${V.taxa_dist_ytd_ant}).`);
      if (ok('vgvml_ano', 'vgvml_ano_frase_orc')) lei.push(`VGV da Moura Leite no ano (real + forecast) de R$ ${V.vgvml_ano} M, ${V.vgvml_ano_frase_orc}.`);
      if (ok('ent_ytd', 'ent_ytd_frase_orc')) lei.push(`Entradas de R$ ${V.ent_ytd} M no acumulado, ${V.ent_ytd_frase_orc}.`);
      if (ok('fcf_ytd', 'fcf_ytd_orc')) lei.push(`FCF da Moura Leite de R$ ${V.fcf_ytd} M contra R$ ${V.fcf_ytd_orc} M orçado.`);
      if (ok('inad_mi', 'jur_mi')) lei.push(`Vencido de R$ ${V.inad_mi} M, R$ ${V.jur_mi} M em cobrança jurídica.`);
      if (lei.length) t.leitura = lei.join('\n');
      f('vendas_produto', ['frase_vb_produto', 'vb_ytd', 'vb_orc_ytd'], () => `${V.frase_vb_produto}.\nNo total, ${V.vb_ytd} vendas brutas contra ${V.vb_orc_ytd} orçadas (${V.vb_ytd_var_orc}).`);
      f('vgv_produto', ['vgvml_ano', 'vgvml_ano_frase_orc', 'vgvml_ytg', 'vgvml_ytg_orc'], () => `VGV da Moura Leite no ano de R$ ${V.vgvml_ano} M (real + forecast), ${V.vgvml_ano_frase_orc}.\nResto do ano: R$ ${V.vgvml_ytg} M no forecast contra R$ ${V.vgvml_ytg_orc} M orçados.\nLidera: ${V.vgvml_top2}.`);
      f('vendas_distratos', ['frase_dist_produto', 'vpd_ytd'], () => `${V.frase_dist_produto}. No ano, ${V.vpd_ytd} vendas para cada distrato.`);
      f('distratos_consideracoes', ['taxa_dist_ytd', 'taxa_dist_orc_ytd', 'dist_ate5_pct'], () => `Taxa de distrato de ${V.taxa_dist_ytd} no acumulado, contra ${V.taxa_dist_orc_ytd} no orçamento e ${V.taxa_dist_ytd_ant} em ${V.ano_ant}.\n${V.dist_ate5_pct} dos distratos foram de contratos com até 5% pago.\n${V.dist_top3_pct} dos distratos estão em 3 produtos.`);
      f('distratos_perfil', ['dist_rec', 'dist_dev', 'dist_ret', 'dist_ret_pct'], () => `Recebido dos distratos: R$ ${V.dist_rec} M; devolvido aos clientes: R$ ${V.dist_dev} M.\nSaldo retido (com permuta) de R$ ${V.dist_ret} M, ${V.dist_ret_pct} do recebido (${V.ano_ant}: ${V.dist_ret_pct_ant}).`);
      f('estoque_titulo', ['est_fim'], () => `Estoque à venda: ${V.est_fim} lotes no fim de ${V.mes_ref_nome}`);
      f('estoque', ['vso_b_p', 'vso_b_ytd'], () => `VSO bruto de ${V.vso_b_p} em ${V.mes_ref_nome} (${V.ano_ant}: ${V.vso_b_p_ant}).\nNo acumulado, ${V.vso_b_ytd} (${V.ano_ant}: ${V.vso_b_ytd_ant}).\nMaior estoque: ${V.est_top_nome} (${V.est_top_pct}).`);
      f('ticket_subtitulo', ['tk_int_ytd', 'tk_ext_ytd'], () => `Ticket interno de R$ ${V.tk_int_ytd} mil (${V.tk_int_ytd_var_ant} sobre ${V.ano_ant}) e externo de R$ ${V.tk_ext_ytd} mil (${V.tk_ext_ytd_var_ant})`);
      f('ticket', ['tk_ytd', 'tk_orc_ytd', 'preco_acima_txt'], () => `Ticket realizado de R$ ${V.tk_ytd} mil contra R$ ${V.tk_orc_ytd} mil previsto.\n${V.preco_acima_txt} produtos com ticket acima do previsto.`);
      f('ticket_mix', ['pop_pct', 'tk_sem_pop'], () => `Produtos com ticket abaixo de R$ ${V.lim_pop} mil foram ${V.pop_pct} das vendas internas (${V.ano_ant}: ${V.pop_pct_ant}).\nSem eles, o ticket interno seria de R$ ${V.tk_sem_pop} mil (${V.tk_sem_pop_var} sobre ${V.ano_ant}).`);
      f('entradas', ['ent_ytd', 'ent_orc_ytd', 'ent_ytd_frase_orc'], () => `Entradas de R$ ${V.ent_ytd} M no acumulado, ${V.ent_ytd_frase_orc} (orçado R$ ${V.ent_orc_ytd} M; ${V.ano_ant}: R$ ${V.ent_ytd_ant} M).\n${V.mes_ref_nome_cap}: R$ ${V.ent_p} M, ${V.ent_p_frase_orc}.`);
      f('saidas', ['sai_ytd', 'sai_ytd_frase_orc'], () => `Saídas de R$ ${V.sai_ytd} M no acumulado, ${V.sai_ytd_frase_orc}.\n${V.mes_ref_nome_cap}: R$ ${V.sai_p} M, ${V.sai_p_frase_orc}.`);
      f('fcf_ponte', ['fcf_ytd', 'fcf_ytd_orc', 'fcf_ytd_dif'], () => `FCF de R$ ${V.fcf_ytd} M no acumulado contra R$ ${V.fcf_ytd_orc} M orçado: diferença de R$ ${V.fcf_ytd_dif} M.`);
      f('caixa_ponte', ['saldo_ano_rf', 'saldo_ano_orc'], () => `Saldo de fim de ano de R$ ${V.saldo_ano_rf} M (real + forecast) contra R$ ${V.saldo_ano_orc} M orçado (${V.saldo_ano_var_orc}).`);
      f('caixa_titulo', ['saldo_ano_rf'], () => `Saldo de caixa previsto de R$ ${V.saldo_ano_rf} M em dezembro`);
      f('caixa_subtitulo', ['fcf_ano_rf', 'fcf_ano_orc'], () => `FCF do ano (real + forecast) de R$ ${V.fcf_ano_rf} M contra R$ ${V.fcf_ano_orc} M orçado`);
      f('caixa_leitura', ['fcf_ytg', 'fcf_ytg_mes'], () => `FCF de ${String(V.rot_ytg_maiusc || '').toLowerCase()} no forecast: R$ ${V.fcf_ytg} M (R$ ${V.fcf_ytg_mes} M por mês).\nSaldo no fim de ${V.mes_ref_nome}: R$ ${V.saldo_mes} M.`);
      const NOMES = { st_vb: 'vendas brutas', st_vl: 'vendas líquidas', st_vgvml: 'VGV da Moura Leite', st_tk: 'ticket interno', st_lanc: 'lançamentos no prazo', st_dist: 'taxa de distrato', st_inad: 'inadimplência', st_jur: 'cobrança jurídica', st_ent: 'entradas', st_fcf: 'FCF', st_saldo_mes: 'saldo do mês', st_saldo_ano: 'saldo de fim de ano', st_rl: 'receita líquida', st_ll: 'lucro líquido', st_ebitda: 'EBITDA', st_llp: 'lucro do período', st_mb: 'margem bruta' };
      const piores = Object.keys(NOMES).filter((k) => V[k] === '✖').map((k) => NOMES[k]);
      if (piores.length) t.consideracoes = 'Pontos de atenção (pior que a referência do painel): ' + piores.join(', ') + '.';
      f('dre', ['rl_ytd', 'rl_ytd_ant', 'mb_ytd', 'ebitda_ytd'], () => `Receita líquida de R$ ${V.rl_ytd} M no acumulado (${V.ano_ant}: R$ ${V.rl_ytd_ant} M).\nMargem bruta de ${V.mb_ytd} (${V.ano_ant}: ${V.mb_ytd_ant}).\nEBITDA de R$ ${V.ebitda_ytd} M (${V.ebitda_ytd_var_ant} sobre ${V.ano_ant}).`);
      f('bp_subtitulo', ['bp_ativo', 'rot_p'], () => `Saldos do balancete da Moura Leite no fim de ${V.rot_p}`);
      f('spes', ['spe_lucro_ytd'], () => `Lucro somado das SPEs de R$ ${V.spe_lucro_ytd} M em ${V.rot_ytd} (100% de cada empresa).`);
      f('inadimplencia', ['inad_mi', 'jur_pct'], () => `Vencido total de R$ ${V.inad_mi} M no fim de ${V.mes_ref_nome}; ${V.jur_pct} em cobrança jurídica (${V.jur_n} títulos).`);
      f('inadimplencia_produto', ['inad_top2_txt', 'inad_top2_pct'], () => `${V.inad_top2_txt} concentram ${V.inad_top2_pct} do vencido.`);
      f('novos_negocios', ['funil_n'], () => `${V.funil_n} terrenos no funil: ${V.funil_comite} no comitê, ${V.funil_prop} em proposta, ${V.funil_contrato} em contrato e ${V.funil_pup} em PUP (etapa da negociação nas viabilidades).`);
      return t;
    },
    async gerarComentarios() {
      const cols = this.colunas();
      try {
        this.mdMsg = 'Montando os comentários com os números do Book…'; this.render(); this.lendo = 'Montando os comentários com os números do Book…'; this.pintar();
        await this.carregarTudo();
        const D = this.dadosSlides ? this.dadosSlides(cols) : { v: {} };
        this._auto = this.textosAuto(Object.assign(this.valores(cols), D.v)); this._autoDe = this.chaveFoto(this.tipo, this.ano, this.n);
        this.mdMsg = 'Comentários automáticos prontos: edite o que quiser e clique em "Guardar os comentários".';
      } catch (e) { this.mdMsg = 'Não foi possível montar os comentários: ' + (e.message || e); }
      this.lendo = ''; this.pintar(); this.render();
    },
    usarAuto(k) { const a = this._auto || {}; this.textos = Object.assign({}, this.textos || {}); delete this.textos[k]; void a; this.render(); },
    /** Tipo do gráfico escolhido na montagem (só o desenho; os números são os do Book). */
    mudarTipo(xml, tipo) {
      const bar = /<c:barChart>[\s\S]*?<\/c:barChart>/.exec(xml);
      if (!bar) return xml;
      if (tipo === 'colunas' || tipo === 'barras') {
        const dir = tipo === 'barras' ? 'bar' : 'col';
        xml = xml.replace(/<c:barDir val="[a-z]+"\/>/, `<c:barDir val="${dir}"/>`);
        xml = xml.replace(/(<c:catAx>[\s\S]*?<c:axPos val=")[a-z]("\/>)/, `$1${dir === 'bar' ? 'l' : 'b'}$2`).replace(/(<c:valAx>[\s\S]*?<c:axPos val=")[a-z]("\/>)/, `$1${dir === 'bar' ? 'b' : 'l'}$2`);
        return xml;
      }
      // linhas: refaz o grupo do gráfico como linhas, com a mesma cor de cada série
      const sers = (bar[0].match(/<c:ser>[\s\S]*?<\/c:ser>/g) || []).map((ser) => {
        const cor = (/<c:spPr>[\s\S]*?<a:srgbClr val="([0-9A-Fa-f]{6})"/.exec(ser) || [])[1] || '105436';
        ser = ser.replace(/<c:invertIfNegative\b[^>]*\/>/g, '').replace(/<c:dPt>[\s\S]*?<\/c:dPt>/g, '').replace(/<c:shape\b[^>]*\/>/g, '');
        const sp = `<c:spPr><a:ln w="28575" cap="rnd"><a:solidFill><a:srgbClr val="${cor}"/></a:solidFill><a:round/></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="5"/><c:spPr><a:solidFill><a:srgbClr val="${cor}"/></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr></c:marker>`;
        ser = /<c:spPr>[\s\S]*?<\/c:spPr>/.test(ser.split('<c:dLbls>')[0]) ? ser.replace(/<c:spPr>[\s\S]*?<\/c:spPr>/, sp) : ser.replace(/(<\/c:tx>)/, '$1' + sp);
        ser = ser.replace(/<c:dLblPos val="(outEnd|inEnd|inBase)"\/>/g, '<c:dLblPos val="t"/>');
        return /<c:extLst>/.test(ser.slice(ser.lastIndexOf('</c:val>'))) ? ser.replace(/(<\/c:val>)/, '$1<c:smooth val="0"/>') : ser.replace(/<\/c:ser>$/, '<c:smooth val="0"/></c:ser>');
      });
      const ax = (bar[0].match(/<c:axId val="\d+"\/>/g) || []).join('');
      return xml.replace(bar[0], `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${sers.join('')}<c:marker val="1"/>${ax}</c:lineChart>`);
    },
    /** Os números do book não se editam fora do Integra: tira a planilha interna dos gráficos ("Editar dados")
     *  e marca o arquivo como versão final no PowerPoint. */
    async travarArquivo(Z) {
      // só as planilhas dos gráficos: outros objetos embutidos (ex.: think-cell no slide e no mestre) continuam
      const tirar = new Set();
      for (const n of Object.keys(Z.files).filter((x) => /^ppt\/charts\/chart[^/]*\.xml$/.test(x))) {
        const t = await Z.file(n).async('string'); Z.file(n, t.replace(/<c:externalData\b[^>]*\/>|<c:externalData\b[^>]*>[\s\S]*?<\/c:externalData>/, ''));
        const rn = n.replace(/charts\/(chart[^/]*\.xml)$/, 'charts/_rels/$1.rels'), rf = Z.file(rn);
        if (rf) Z.file(rn, (await rf.async('string')).replace(/<Relationship\b[^>]*Target="([^"]*embeddings\/[^"]*)"[^>]*\/>/g, (m, alvo) => { tirar.add('ppt/embeddings/' + alvo.replace(/^.*embeddings\//, '')); return ''; }));
      }
      tirar.forEach((x) => Z.remove(x));
      let ct = await Z.file('[Content_Types].xml').async('string');
      tirar.forEach((x) => { ct = ct.split('<Override').map((o, i) => (i && o.indexOf('PartName="/' + x + '"') >= 0 ? null : o)).filter((o) => o !== null).join('<Override'); });
      const prop = '<property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="PID" name="_MarkAsFinal"><vt:bool>true</vt:bool></property>';
      const cp = Z.file('docProps/custom.xml');
      if (cp) {
        let x = await cp.async('string');
        if (!/_MarkAsFinal/.test(x)) { const pids = (x.match(/pid="(\d+)"/g) || []).map((p) => Number(p.replace(/\D/g, ''))); x = x.replace('</Properties>', prop.replace('PID', String(Math.max(1, ...pids) + 1)) + '</Properties>'); }
        Z.file('docProps/custom.xml', x);
      } else {
        Z.file('docProps/custom.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' + prop.replace('PID', '2') + '</Properties>');
        if (!/docProps\/custom\.xml/.test(ct)) ct = ct.replace('</Types>', '<Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/></Types>');
        const r = await Z.file('_rels/.rels').async('string');
        if (!/custom-properties/.test(r)) Z.file('_rels/.rels', r.replace('</Relationships>', '<Relationship Id="rIdBookFinal" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="docProps/custom.xml"/></Relationships>'));
      }
      Z.file('[Content_Types].xml', ct);
    },
    /** Planilha interna do gráfico (o "Editar dados" do PowerPoint) com os mesmos números do gráfico. */
    async trocarPlanilha(Z, chartPath, S) {
      try {
        const relP = chartPath.replace(/charts\/(chart\d+\.xml)$/, 'charts/_rels/$1.rels'), rf = Z.file(relP); if (!rf) return;
        const t = /Target="([^"]+\.xlsx)"/.exec(await rf.async('string')); if (!t) return;
        const xp = 'ppt/' + t[1].replace(/^\.\.\//, ''), xf = Z.file(xp); if (!xf) return;
        const X = await window.JSZip.loadAsync(await xf.async('uint8array'));
        const wb = await X.file('xl/workbook.xml').async('string'), wr = await X.file('xl/_rels/workbook.xml.rels').async('string');
        const rid = /<sheet\b[^>]*r:id="([^"]+)"/.exec(wb), alvo = rid ? new RegExp('Id="' + rid[1] + '"[^>]*Target="([^"]+)"').exec(wr) || new RegExp('Target="([^"]+)"[^>]*Id="' + rid[1] + '"').exec(wr) : null;
        const sp = 'xl/' + (alvo ? alvo[1].replace(/^\/?xl\//, '') : 'worksheets/sheet1.xml'), sf = X.file(sp); if (!sf) return;
        const col = (j) => String.fromCharCode(65 + j), nC = S.series.length + 1, nR = S.cats.length + 1;
        const str = (r, c, v) => `<c r="${col(c)}${r}" t="inlineStr"><is><t>${xmlEsc(v)}</t></is></c>`, num = (r, c, v) => (v == null || !Number.isFinite(v) ? `<c r="${col(c)}${r}"/>` : `<c r="${col(c)}${r}"><v>${v}</v></c>`);
        let rows = `<row r="1">${str(1, 0, ' ')}${S.series.map((x, j) => str(1, j + 1, x.nome)).join('')}</row>`;
        S.cats.forEach((c, i) => { rows += `<row r="${i + 2}">${str(i + 2, 0, c)}${S.series.map((x, j) => num(i + 2, j + 1, x.vals[i])).join('')}</row>`; });
        const ref = 'A1:' + col(nC - 1) + nR;
        let sx = await sf.async('string');
        sx = sx.replace(/<sheetData>[\s\S]*?<\/sheetData>|<sheetData\/>/, '<sheetData>' + rows + '</sheetData>').replace(/<dimension ref="[^"]*"\/>/, `<dimension ref="${ref}"/>`);
        X.file(sp, sx);
        for (const tn of Object.keys(X.files).filter((n) => /^xl\/tables\/[^/]+\.xml$/.test(n))) {
          let tx = await X.file(tn).async('string');
          const cols = ['Coluna1'].concat(S.series.map((x, j) => String(x.nome || 'Série ' + (j + 1)))).map((nm, j, arr) => (arr.indexOf(nm) < j ? nm + ' ' + (j + 1) : nm));
          tx = tx.replace(/\sref="[^"]*"/, ` ref="${ref}"`).replace(/<autoFilter\b[^>]*\/>/, `<autoFilter ref="${ref}"/>`).replace(/<tableColumns\b[\s\S]*?<\/tableColumns>/, `<tableColumns count="${nC}">${cols.map((nm, j) => `<tableColumn id="${j + 1}" name="${xmlEsc(nm)}"/>`).join('')}</tableColumns>`);
          X.file(tn, tx);
          // cabeçalho da tabela precisa ter o mesmo texto da coluna
          X.file(sp, (await X.file(sp).async('string')).replace(/<c r="A1" t="inlineStr"><is><t> <\/t><\/is><\/c>/, str(1, 0, 'Coluna1')));
        }
        Z.file(xp, await X.generateAsync({ type: 'uint8array' }));
      } catch (e) { /* fica a planilha antiga; o gráfico já tem os números novos */ }
    },
    /** Tabela {{tabela:...}} do modelo: mantém o desenho (cabeçalho, linhas, total) e troca as linhas pelos números do Book. */
    trocarTabela(fr, D) {
      const tbl = /<a:tbl>[\s\S]*<\/a:tbl>/.exec(fr); if (!tbl) return fr;
      const rows = tbl[0].match(/<a:tr\b[\s\S]*?<\/a:tr>/g) || [];
      const celulas = (r) => r.match(/<a:tc\b[\s\S]*?<\/a:tc>/g) || [];
      const primeira = (r) => ((celulas(r)[0] || '').match(/<a:t>([^<]*)<\/a:t>/g) || []).map((t) => t.replace(/<\/?a:t>/g, '')).join('').trim();
      const cabT = rows.slice(0, 1), resto = rows.slice(1), totT = resto.filter((r) => /^total/i.test(primeira(r))), corpoT = resto.filter((r) => !/^total/i.test(primeira(r)));
      if (!corpoT.length) corpoT.push(resto[0] || rows[0]);
      const capN = D.semCap ? 999 : Math.max(1, corpoT.length + (D.totais ? 0 : totT.length));
      const corpo = D.corpo(capN) || [];
      const nCols = (D.cab && D.cab[0].length) || (corpo[0] || []).length || celulas(cabT[0]).length;
      const linha = (tpl, vals) => { const cs = celulas(tpl), ab = /^<a:tr\b[^>]*>/.exec(tpl)[0]; return ab + vals.slice(0, nCols).map((v, j) => this.celula(cs[Math.min(j, cs.length - 1)], v)).join('') + '</a:tr>'; };
      let out = D.cab ? D.cab.map((c) => linha(cabT[0], c)).join('') : cabT.join('');
      out += corpo.map((r, i) => linha(corpoT[corpoT.length > 1 ? i % 2 : 0], r)).join('');
      (D.totais || []).forEach((r, i) => { out += linha(totT[Math.min(i, totT.length - 1)] || corpoT[0], r); });
      // largura das colunas: se o número de colunas mudou, a 1ª mantém a proporção e as outras dividem o resto
      let grid = /<a:tblGrid>[\s\S]*?<\/a:tblGrid>/.exec(tbl[0])[0];
      const ws = (grid.match(/w="(\d+)"/g) || []).map((w) => Number(w.slice(3, -1)));
      if (ws.length && ws.length !== nCols) { const W = ws.reduce((t, w) => t + w, 0), w0 = nCols > 1 ? Math.round(Math.min(ws[0], W * 0.4)) : W, wr = nCols > 1 ? Math.floor((W - w0) / (nCols - 1)) : 0; grid = '<a:tblGrid>' + Array.from({ length: nCols }, (_, j) => `<a:gridCol w="${j ? wr : w0}"/>`).join('') + '</a:tblGrid>'; }
      const novo = tbl[0].replace(/<a:tblGrid>[\s\S]*?<\/a:tblGrid>/, grid).replace(/(<\/a:tblGrid>)[\s\S]*(<\/a:tbl>)$/, '$1' + out + '$2');
      return fr.replace(tbl[0], novo);
    },
    celula(tc, val) {
      const o = val && typeof val === 'object', t = o ? val.t : val, cor = o ? val.cor : null, b = o ? val.b : undefined;
      const body = /<a:txBody>[\s\S]*?<\/a:txBody>/.exec(tc); if (!body) return tc;
      const p1 = /<a:p>[\s\S]*?<\/a:p>/.exec(body[0]), px = p1 ? p1[0] : '';
      const pPr = (/<a:pPr\b[^>]*\/>|<a:pPr\b[\s\S]*?<\/a:pPr>/.exec(px) || [''])[0];
      let rPr = (/<a:rPr\b[^>]*\/>|<a:rPr\b[\s\S]*?<\/a:rPr>/.exec(px) || [''])[0];
      if (!rPr) rPr = ((/<a:endParaRPr\b[^>]*\/>|<a:endParaRPr\b[\s\S]*?<\/a:endParaRPr>/.exec(px) || [''])[0]).replace(/endParaRPr/g, 'rPr') || '<a:rPr lang="pt-BR"/>';
      if (b === true || b === false) { rPr = rPr.replace(/\sb="[01]"/, ''); if (b) rPr = rPr.replace(/^<a:rPr\b/, '<a:rPr b="1"'); }
      if (cor) { if (!/<\/a:rPr>$/.test(rPr)) rPr = rPr.replace(/\/>$/, '></a:rPr>'); rPr = rPr.replace(/<a:solidFill>[\s\S]*?<\/a:solidFill>/, '').replace(/^(<a:rPr\b[^>]*>)/, `$1<a:solidFill><a:srgbClr val="${cor}"/></a:solidFill>`); }
      const np = `<a:p>${pPr}<a:r>${rPr}<a:t>${xmlEsc(t == null ? '' : t)}</a:t></a:r></a:p>`;
      const nb = body[0].replace(/<a:p>[\s\S]*?<\/a:p>|<a:p\/>/g, '').replace('</a:txBody>', np + '</a:txBody>');
      return tc.replace(body[0], nb);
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
    async gerar(id, modo) {
      const m = (this.modelos || []).find((x) => x.id === id);
      if (!m) return;
      if (m.status !== 'aprovado') { this.mdMsg = 'O modelo precisa ser aprovado por um administrador antes de gerar.'; this.render(); return; }
      const cols = this.colunas(), P = cols[0];
      try {
        this.mdMsg = 'Juntando os números do Book (pode levar uns minutos na primeira vez)…'; this.render(); this.lendo = 'Juntando os números do Book para a apresentação…'; this.pintar();
        const ehCen = m.tipo === 'cenarios';
        if (!ehCen) await this.carregarTudo();
        { const T0 = this.textos || {}; try { if (T0.__visuais && !Object.keys(this.mdEscolhas || {}).length) this.mdEscolhas = JSON.parse(T0.__visuais); } catch (e) { /* padrão */ } try { if (T0['__fora_' + m.id] && !(this.pvFora && this.pvFora[m.id])) { this.pvFora = this.pvFora || {}; this.pvFora[m.id] = new Set(JSON.parse(T0['__fora_' + m.id])); } } catch (e) { /* todos */ } }
        let V, S, TB;
        if (ehCen) { ({ V, S, TB } = await this.dadosCenarios()); const AU = this.textosCen(V), T1 = this.textos || {}; Object.keys(AU).forEach((k) => { V['texto_' + k] = T1[k] || AU[k]; }); Object.keys(T1).forEach((k) => { if (/^cen_/.test(k) && T1[k] && !V['texto_' + k]) V['texto_' + k] = T1[k]; }); }
        else { const D = this.dadosSlides ? this.dadosSlides(cols) : { v: {}, T: {}, S: {} }; V = Object.assign(this.valores(cols), D.v); S = Object.assign(this.series(cols), D.S); TB = D.T; }
        if (!ehCen) { const AU = this.textosAuto(V); Object.keys(AU).forEach((k) => { if (!V['texto_' + k]) V['texto_' + k] = AU[k]; }); }
        if (V.pipe_quente && this._vgvmlAno) { const q = Number(String(V.pipe_quente).replace(/\./g, '').replace(',', '.')) * 1e6; V.pipe_quente_x = this.f1(q / this._vgvmlAno, 1) + '×'; }
        const L = await this.lerPptx(await this.arquivoDe(m));
        const fora = this.foraDe(m, L.slides.length), manter = fora.size ? new Set(L.slides.map((_, q) => q + 1).filter((q) => !fora.has(q))) : null, faltou = new Set();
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
          x = x.replace(/<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/g, (fr) => { const b = /name="\{\{tabela:([a-z0-9_]+)\}\}"/i.exec(fr); if (!b) return fr; if (!TB[b[1]]) { faltou.add('tabela ' + b[1]); return fr; } try { return this.trocarTabela(fr, TB[b[1]]); } catch (e) { faltou.add('tabela ' + b[1]); return fr; } });
          for (const f of frames) {
            const dados = S[f.bloco]; if (!dados) { faltou.add('gráfico ' + f.bloco); continue; }
            const vis = this.mdEscolhas[f.bloco] || 'original';
            if (vis === 'original' || vis === 'colunas' || vis === 'barras' || vis === 'linhas') {
              const rid = /<c:chart\b[^>]*r:id="([^"]+)"/.exec(f.fr); const alvo = rid ? new RegExp('Id="' + rid[1] + '"[^>]*Target="([^"]+)"').exec(relsTxt) || new RegExp('Target="([^"]+)"[^>]*Id="' + rid[1] + '"').exec(relsTxt) : null;
              if (alvo) { const caminho = 'ppt/' + alvo[1].replace(/^\.\.\//, ''); const cf = L.Z.file(caminho); if (cf) { let cx = this.trocarChart(await cf.async('string'), dados); if (vis !== 'original') cx = this.mudarTipo(cx, vis); L.Z.file(caminho, cx); } }
            } else x = x.replace(f.fr, this.quadroXml(f.fr, dados, vis));
          }
          const temNumero = /<c:chart\b|<a:tbl>/.test(x) || /<a:t>[^<]*\d[.,%][^<]*<\/a:t>/.test(x);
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
        await this.travarArquivo(L.Z);
        const blob = await L.Z.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 }, mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
        this.visuaisEscolhidos = Object.assign({}, this.mdEscolhas);
        if (modo === 'blob') { this.lendo = ''; this.pintar(); return blob; }
        this.baixar(blob, ehCen ? `Cenários de lançamento 2028-2035 – ${new Date().toLocaleDateString('pt-BR').replace(/\//g, '-')} – ${m.nome}.pptx` : `Book de resultados ${P.rot.replace('/', '-')} – ${m.nome}.pptx`);
        this.mdMsg = 'Apresentação gerada.' + (faltou.size ? ' Sem número no Book (saiu "–"): ' + [...faltou].join(', ') + '.' : '') + ' Os números vêm só do Book: o arquivo sai sem a planilha interna dos gráficos e marcado como versão final.';
      } catch (e) { this.mdMsg = 'Não foi possível gerar: ' + (e.message || e); }
      this.lendo = ''; this.pintar(); this.render();
    },

    /* ---------- tela ---------- */
    htmlModelos(cols) {
      if (!this.modelos) return this.precisa('os modelos');
      const P = cols[0], adm = this.isAdm(), sel = (this.modelos || []).find((m) => m.id === this.mdSel);
      const chT = this.chaveFoto(this.tipo, this.ano, this.n);
      if (this.fotos && this._textosDe !== chT) { this.textos = Object.assign({}, (this.fotos[chT] || {}).rascunho || {}); this._textosDe = chT; }
      const linhas = (this.modelos || []).map((m) => `<tr class="${m.id === this.mdSel ? 'mf-dif' : ''}"><td class="l"><a href="javascript:void(0)" onclick="OrionBookApp.mdSel='${m.id}';OrionBookApp.render()"><b>${this.esc(m.nome)}</b></a><br><small>${this.esc(m.arquivoNome || '')}</small></td><td>${this.esc(m.publico)}${m.tipo === 'cenarios' ? '<br><small>Cenários de lançamento</small>' : ''}</td><td>${(m.conferencia && m.conferencia.slides) || '—'}</td>
        <td>${m.status === 'aprovado' ? '<span class="bk-pos">aprovado</span>' : '<span class="mf-neg">pendente</span>'}<br><small>${this.esc(m.status === 'aprovado' ? (m.aprovadoPor || '') : (m.criadoPor || ''))}</small></td>
        <td>${m.status !== 'aprovado' && adm ? `<button type="button" class="btn btn-primary" style="height:32px" onclick="OrionBookApp.aprovarModelo('${m.id}')">Aprovar</button>` : ''} <button type="button" class="btn btn-secondary" style="height:32px" onclick="OrionBookApp.baixarModelo('${m.id}')">Baixar o modelo</button> <label class="btn btn-secondary" style="height:32px;display:inline-flex;align-items:center;cursor:pointer">Trocar o arquivo<input type="file" accept=".pptx" hidden onchange="OrionBookApp.trocarArquivo('${m.id}', this)"></label></td></tr>`).join('');
      let det = '';
      if (sel) {
        const c = sel.conferencia || {};
        const blocos = (c.blocos || []).map((b) => `<tr><td class="l">Slide ${b.slide} · ${this.esc(BLOCOS[b.bloco] || b.bloco)}${b.conhecido ? '' : ' <span class="mf-neg">(bloco que o Book não conhece)</span>'}</td><td><select class="idx-select" onchange="OrionBookApp.setEscolha('${this.esc(b.bloco)}',this.value)">${VISUAIS.map(([v, t]) => `<option value="${v}" ${(this.mdEscolhas[b.bloco] || 'original') === v ? 'selected' : ''}>${t}</option>`).join('')}</select></td></tr>`).join('');
        det = `<div class="mf-card"><h3>${this.esc(sel.nome)} · ${this.esc(sel.publico)}</h3>
          <p>Conferência do arquivo: ${c.slides || 0} slides, ${c.tokens || 0} marcadores diferentes que o Book conhece${(c.desconhecidos || []).length ? `, <span class="mf-neg">${c.desconhecidos.length} que não conhece: ${this.esc(c.desconhecidos.join(', '))}</span>` : ''}, ${(c.blocos || []).length} áreas de bloco. Slides sem marcador e com números saem com o aviso "ainda não ligado ao Book".</p>
          ${sel.tipo === 'cenarios' && this.htmlCenSlots ? this.htmlCenSlots() : ''}
          ${this.htmlPrevia ? this.htmlPrevia(sel, P) : ''}
          <div class="mf-barra" style="align-items:flex-end"><label>Guardar os visuais escolhidos como padrão<input id="bkm-preset" class="idx-input" style="width:240px;height:40px" placeholder="ex.: Book trimestral – diretoria"></label><button type="button" class="btn btn-secondary" style="height:40px" onclick="OrionBookApp.guardarPreset('${sel.id}')">Guardar padrão</button>
          ${(sel.presets || []).length ? `<label>Usar um padrão guardado<select class="idx-select" onchange="OrionBookApp.usarPreset('${sel.id}', this.value)"><option value="">—</option>${sel.presets.map((p) => `<option>${this.esc(p.nome)}</option>`).join('')}</select></label>` : ''}</div>
          <div class="mf-barra"><button type="button" class="btn btn-primary" style="height:40px" ${sel.status === 'aprovado' ? '' : 'disabled title="Falta a aprovação de um administrador"'} onclick="OrionBookApp.gerar('${sel.id}')">${sel.tipo === 'cenarios' ? 'Gerar a apresentação dos cenários' : 'Gerar a apresentação de ' + this.esc(P.rot)}</button></div></div>`;
      }
      const grupos = {}; VARS.forEach(([t, g, d]) => { (grupos[g] = grupos[g] || []).push([t, d]); });
      const dic = Object.entries(grupos).map(([g, l]) => `<h4 class="bk-sec">${this.esc(g)}</h4><table class="cc-table mf-tab"><tbody>${l.map(([t, d]) => `<tr><td class="l"><code>{{${t}}}</code></td><td class="l">${this.esc(d)}</td></tr>`).join('')}</tbody></table>`).join('')
        + `<h4 class="bk-sec">Blocos (nome do gráfico no PowerPoint)</h4><table class="cc-table mf-tab"><tbody>${Object.entries(BLOCOS).map(([b, d]) => `<tr><td class="l"><code>{{bloco:${b}}}</code></td><td class="l">${this.esc(d)}</td></tr>`).join('')}</tbody></table>`;
      setTimeout(() => { if (this.desenharPrevia) this.desenharPrevia(); }, 0);
      return `<div class="mf-card"><h3>Modelos de apresentação</h3>
        <p>O modelo é um arquivo PowerPoint com marcadores <code>{{...}}</code> no lugar dos números (mesmo jeito dos templates da Central de e-mail). Ao gerar, o Integra troca os marcadores pelos números do Book do período escolhido. Modelo novo ou alterado fica pendente até um administrador aprovar.</p>
        <div class="mf-barra" style="align-items:flex-end"><label>Nome<input id="bkm-nome" class="idx-input" style="width:240px;height:40px" placeholder="ex.: Book de resultados – Diretoria"></label>
          <label>Público<select id="bkm-publico" class="idx-select" style="height:40px"><option>Diretoria</option><option>Conselho</option><option>Gerencial</option></select></label>
          <label>Tipo<select id="bkm-tipo" class="idx-select" style="height:40px"><option value="book">Book de resultados (período)</option><option value="cenarios">Cenários de lançamento (Modelagem)</option></select></label>
          <label class="btn btn-secondary" style="height:40px;display:inline-flex;align-items:center;cursor:pointer">Subir modelo (.pptx)<input type="file" accept=".pptx" hidden onchange="OrionBookApp.subirModelo(this)"></label></div>
        ${this.mdMsg ? `<p><b>${this.esc(this.mdMsg)}</b></p>` : ''}
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Modelo</th><th>Público</th><th>Slides no arquivo</th><th>Situação</th><th></th></tr></thead><tbody>${linhas || '<tr><td colspan="5">Nenhum modelo ainda. Suba o PowerPoint preparado com os marcadores.</td></tr>'}</tbody></table></div></div>
        ${det}
        <details class="mf-card"><summary><b>Dicionário de variáveis</b> (para montar um modelo novo no PowerPoint)</summary>${dic}</details>`;
    }
  });
})();
