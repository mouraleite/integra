/* Órion › Orçamento e Forecast › Pessoas: motor do orçamento de pessoal por pessoa (18/12/2026, plano aprovado pelo Marcelo).
 *
 * Funções puras (sem tela e sem banco), testáveis no node. Valores de entrada em CENTAVOS; saída em centavos por mês.
 *
 * Regras (planilha "Orçamento 2027 rev11" de Pessoas + decisões do Marcelo de 17 e 18/12/2026):
 *  - Salário do mês = salário base × (1 + dissídio%) do mês do dissídio em diante; movimentações (mérito, promoção,
 *    transferência, desligamento) valem a partir do mês informado. Vaga: salário informado em valores de hoje; se o
 *    possível mês de contratação for no mês do dissídio ou depois, já entra corrigido (mesma regra).
 *  - Pró-labore (diretoria) = salário mínimo de SP × fator da pessoa; o dissídio NÃO se aplica a ele. Ele é parte do
 *    salário do diretor (salário diretoria = salário − pró-labore − INSS − IR).
 *  - Abono mensal de permanência (CLT): 1% do salário base por ano completo de casa (a partir de 12 meses), teto 10%;
 *    NÃO incide encargos (fica fora da base de INSS, FGTS, férias e 13º). Quem tem biênio não recebe abono.
 *  - Biênio: valor fixo da pessoa (só quem já tem), soma à base de INSS, FGTS, férias e 13º.
 *  - INSS do colaborador: tabela progressiva (diretoria: % fixo sobre a base informada). INSS da empresa: % do regime.
 *  - IR: faixas, desconto simplificado e redução (até R$ 5.000 e até R$ 7.350), sobre salário + biênio.
 *  - Para os planos (visão de caixa, como a planilha): Salários = líquido (bruto − INSS colaborador − IR);
 *    INSS = colaborador + empresa; IRRF s/ Folha = IR retido. O custo total não muda.
 *  - 13º proporcional: avos = meses de casa no ano (mês de entrada inteiro); adiantamento no mês da premissa = metade do
 *    proporcional até ali; 2ª parcela = 13º − adiantamento − INSS − IR. Saída no ano: 13º proporcional no mês da saída.
 *  - Centro reembolsável (centro da MLDU de obra de SPE): tudo da pessoa vai para o plano de Despesas Reembolsáveis.
 *  - Devolução da SPE (22/12/2026, a mesma regra do acerto do Mútuo): no mesmo mês e valor, despesa no centro da obra na
 *    SPE (conta da SPE, padrão 2.03.01.03) e entrada no centro da MLDU (1.04.01.06). Sai em mapas à parte de `linhas`.
 */
(function (raiz) {
  'use strict';

  const REGIMES = { CLT: 'CLT', PJ: 'PJ', DIR: 'Diretoria', EST: 'Estagiário' };
  /** Componentes do custo, na ordem em que aparecem nas telas. grupo: salario | encargos | beneficios | eventos. */
  const COMPONENTES = [
    { id: 'salario', nome: 'Salários (líquido)', grupo: 'salario' },
    { id: 'prolabore', nome: 'Pró-labore', grupo: 'salario' },
    { id: 'contratoPJ', nome: 'Contratos PJ', grupo: 'salario' },
    { id: 'inss', nome: 'INSS (colaborador + empresa)', grupo: 'encargos' },
    { id: 'irrf', nome: 'IRRF s/ folha', grupo: 'encargos' },
    { id: 'fgts', nome: 'FGTS', grupo: 'encargos' },
    { id: 'ferias', nome: '1/3 de férias', grupo: 'encargos' },
    { id: 'decimoAdiant', nome: 'Adiantamento 13º', grupo: 'encargos' },
    { id: 'decimo', nome: '13º (2ª parcela)', grupo: 'encargos' },
    { id: 'seguro', nome: 'Seguro de vida', grupo: 'beneficios' },
    { id: 'merito', nome: 'Méritos (com encargos)', grupo: 'eventos' },
    { id: 'plr', nome: 'PLR', grupo: 'eventos' }
  ];
  const BENEF_PADRAO = [
    { id: 'va', nome: 'Vale alimentação', regimes: ['CLT'] },
    { id: 'vr', nome: 'Vale refeição', regimes: ['CLT'] },
    { id: 'vt', nome: 'Vale transporte', regimes: ['CLT'] },
    { id: 'saude', nome: 'Assistência médica', regimes: ['CLT'] },
    { id: 'treinamento', nome: 'Treinamento e capacitação', regimes: ['CLT', 'PJ', 'DIR'], tipo: 'pct' },
    { id: 'confra', nome: 'Confraternizações e eventos (mensal)', regimes: ['CLT', 'PJ', 'DIR'] }
  ];
  const EVENT_PADRAO = [
    { id: 'uniforme', nome: 'Uniformes', mes: 1 },
    { id: 'junina', nome: 'Festa junina', mes: 6 },
    { id: 'natal', nome: 'Cesta de Natal', mes: 12 }
  ];

  const r2 = (x) => Math.round(x * 100) / 100;
  const num = (v) => (v == null || v === '' ? 0 : Number(v) || 0);
  const centavos = (reais) => Math.round(reais * 100);

  /** Premissa vazia (nenhum número sugerido, só a estrutura e o mês do dissídio e do 13º). */
  function premissaVazia() {
    return {
      dissidio: { mes: 5, pct: null }, reajusteBeneficiosMes: 5, minimoSP: { valor: null, estimado: true },
      regimes: {
        CLT: { inssEmpresaPct: null, fgtsPct: null, feriasTerco: true, seguro: { tipo: 'pct', v: null }, abonoPct: 1, abonoTeto: 10, plrQtd: null, decimo: true },
        PJ: { feriasTerco: false, seguro: { tipo: 'valor', v: null }, plrQtd: null, decimo: true },
        DIR: { inssEmpresaPct: null, inssColabPct: null, inssBase: null, seguro: { tipo: 'valor', v: null }, plrQtd: null, decimo: true },
        EST: { seguro: { tipo: 'valor', v: null }, plrQtd: null, decimo: false }
      },
      beneficios: BENEF_PADRAO.map((b) => Object.assign({ antes: null, depois: null, tipo: 'valor' }, b)),
      eventos: EVENT_PADRAO.map((e) => Object.assign({ valor: {} }, e)),
      plrMes: 3, decimoAdiantMes: 11, decimoMes: 12,
      inss: [], irrf: { faixas: [], simplificado: null, reducao: null },
      planos: {}, reembolso: { plano: '', centros: [] }
    };
  }

  /** O que falta na premissa para calcular (lista vazia = completa). */
  function faltas(P) {
    const f = [];
    if (!P) return ['premissa de pessoal'];
    if (P.dissidio == null || P.dissidio.pct == null) f.push('% do dissídio');
    const R = P.regimes || {};
    if (!R.CLT || R.CLT.inssEmpresaPct == null) f.push('INSS da empresa (CLT)');
    if (!R.CLT || R.CLT.fgtsPct == null) f.push('FGTS (CLT)');
    if (!(P.inss || []).length) f.push('tabela do INSS');
    if (!((P.irrf || {}).faixas || []).length) f.push('tabela do IR');
    if (!(P.planos || {}).salario) f.push('plano dos salários (Componente → plano)');
    return f;
  }

  /** INSS do colaborador, tabela progressiva [{ate (R$), pct}]; acima da última faixa, o teto. */
  function inssProgressivo(base, faixas) {
    let ant = 0, t = 0;
    for (const fx of faixas || []) {
      const ate = num(fx.ate);
      if (base > ant) t += (Math.min(base, ate) - ant) * num(fx.pct) / 100;
      ant = ate;
    }
    return r2(t);
  }
  /** IR retido no mês (fórmula da planilha de Pessoas). */
  function irrf(salario, inssColab, T) {
    const t = T || {};
    if (!(t.faixas || []).length) return 0;
    const base = Math.max(0, salario - Math.max(inssColab, num(t.simplificado)));
    let ir = 0;
    for (const fx of t.faixas) { if (fx.ate == null || base <= num(fx.ate)) { ir = base * num(fx.pct) / 100 - num(fx.deducao); break; } }
    ir = Math.max(0, ir);
    const rd = t.reducao;
    let red = 0;
    if (rd) {
      if (salario <= num(rd.ate1)) red = Math.min(ir, num(rd.max1));
      else if (salario <= num(rd.ate2)) red = Math.min(ir, Math.max(0, num(rd.a) - num(rd.b) * salario));
    }
    return r2(Math.max(0, ir - red));
  }

  /** Anos completos de casa no primeiro dia do mês m do ano. */
  function anosDeCasa(admissao, ano, m) {
    const d = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(admissao || ''));
    if (!d) return 0;
    const a = Number(d[1]), mm = Number(d[2]), dd = Number(d[3]);
    let anos = ano - a;
    if (m < mm || (m === mm && dd > 1)) anos -= 1;
    return Math.max(0, anos);
  }

  /** Situação da pessoa no mês m: centro, salário base, cargo, ativa. corrigido = salário já com o dissídio (veio de "salário a partir de"). */
  function situacaoMes(p, m) {
    let cc = p.cc, cargo = p.cargo, sal = num(p.salario) / 100, fatorPro = p.fatorProlabore == null ? 1 : Number(p.fatorProlabore), corrigido = false;
    const ent = num(p.entrada) || 1, sai = num(p.saida) || 12;
    const ativo = m >= ent && m <= sai;
    const movs = (p.movs || []).slice().sort((a, b) => num(a.mes) - num(b.mes));
    for (const x of movs) {
      if (num(x.mes) > m) break;
      if (x.tipo === 'merito') { if (x.pct != null && x.pct !== '') sal *= 1 + num(x.pct) / 100; else sal += num(x.valor) / 100; }
      else if (x.tipo === 'promocao') { if (x.salario) sal = num(x.salario) / 100; if (x.cargo) cargo = x.cargo; }
      else if (x.tipo === 'salario') { sal = num(x.salario) / 100; corrigido = true; }
      else if (x.tipo === 'transferencia') { if (x.cc) cc = x.cc; }
      else if (x.tipo === 'prolabore') { if (x.fator != null) fatorPro = Number(x.fator); }
    }
    return { cc, cargo, sal, ativo, fatorPro, corrigido };
  }

  function valorBenef(b, p, P, m, salBase) {
    const ov = (p.beneficios || {})[b.id];
    const reaj = num(P.reajusteBeneficiosMes) || 13;
    if (ov) {
      if (ov.v != null) return num(ov.v) / 100;
      return num(m >= reaj && ov.depois != null ? ov.depois : ov.antes) / 100;
    }
    if ((b.regimes || []).indexOf(p.regime) < 0) return 0;
    const v = num(m >= reaj && b.depois != null ? b.depois : b.antes);
    return b.tipo === 'pct' ? salBase * v / 100 : v / 100;
  }

  /** Salário do mês com o dissídio (pró-labore fora: ele vem do salário mínimo de SP). */
  function salarioMes(p, P, m) {
    const s = situacaoMes(p, m), d = P.dissidio || {};
    const sal = s.corrigido || m < (num(d.mes) || 13) ? s.sal : s.sal * (1 + num(d.pct) / 100);
    return Object.assign(s, { salMes: r2(sal) });
  }

  /**
   * Calcula uma pessoa (ou vaga: multiplica pela quantidade) no ano.
   * Devolve { meses: [12 × { cc, ativo, sal, comp: {componente: centavos} }], total (centavos), info: {...} }.
   */
  function calcularPessoa(p, P, ano) {
    const R = (P.regimes || {})[p.regime] || {};
    const qtd = p.vaga ? Math.max(1, num(p.qtd) || 1) : 1;
    const ent = num(p.entrada) || 1, sai = num(p.saida) || 12;
    const bienio = p.vaga ? 0 : num(p.bienio) / 100, comissao = num(p.comissao) / 100;
    const salBase = situacaoMes(p, ent).sal;
    const meses = [], base13 = [], abonos = [];
    const mer = p.merito && num(p.merito.valor) ? { mes: num(p.merito.mes) || 1, v: num(p.merito.valor) / 100 } : null;
    for (let m = 1; m <= 12; m++) {
      const s = salarioMes(p, P, m), c = {};
      if (!s.ativo) { meses.push({ cc: s.cc, ativo: false, comp: c, sal: 0, det: {} }); base13.push(0); abonos.push(0); continue; }
      const sal = s.salMes, det = {};
      let plrBase = sal + bienio + comissao, abono = 0;
      if (p.regime === 'PJ') {
        c.contratoPJ = sal + comissao;
        plrBase = sal + comissao;
      } else if (p.regime === 'DIR') {
        // como a planilha: salário diretoria = salário − pró-labore; INSS sobre a base informada (colaborador sai do salário)
        const ms = P.minimoSP || {}, minimo = num(ms.mes) && m < num(ms.mes) && ms.anterior != null ? num(ms.anterior) : num(ms.valor);
        const pro = r2(minimo / 100 * s.fatorPro);
        const baseInss = num(R.inssBase) / 100;
        const colab = r2(baseInss * num(R.inssColabPct) / 100);
        c.prolabore = pro;
        c.salario = r2(sal + comissao + bienio - pro - colab);
        c.inss = r2(colab + baseInss * num(R.inssEmpresaPct) / 100);
        Object.assign(det, { bruto: sal + comissao + bienio, colab, empresa: r2(baseInss * num(R.inssEmpresaPct) / 100), salDir: r2(sal + comissao + bienio - pro) });
      } else {
        const anos = anosDeCasa(p.admissao, ano, m);
        abono = bienio > 0 || p.vaga || !num(R.abonoPct) ? 0 : r2(sal * Math.min(anos * num(R.abonoPct), num(R.abonoTeto) || 100) / 100);
        const baseEnc = sal + bienio + comissao;
        const colab = p.regime === 'EST' ? 0 : inssProgressivo(sal + bienio, P.inss);
        const ir = p.regime === 'EST' ? 0 : irrf(sal + bienio, colab, P.irrf);
        c.salario = r2(baseEnc + abono - colab - ir);
        c.inss = r2(colab + baseEnc * num(R.inssEmpresaPct) / 100);
        if (ir) c.irrf = ir;
        if (num(R.fgtsPct)) c.fgts = r2(baseEnc * num(R.fgtsPct) / 100);
        if (R.feriasTerco) c.ferias = r2((sal + bienio) / 3 / 12);
        plrBase = baseEnc + abono;
        Object.assign(det, { bruto: baseEnc + abono, abono, colab, ir, empresa: r2(baseEnc * num(R.inssEmpresaPct) / 100), anos });
      }
      const sg = p.seguro || R.seguro || {};
      if (sg.v != null && sg.v !== '') c.seguro = sg.tipo === 'pct' ? r2(sal * num(sg.v) / 100) : num(sg.v) / 100;
      (P.beneficios || []).forEach((b) => { const v = valorBenef(b, p, P, m, salBase); if (v) c['b_' + b.id] = r2(v); });
      (P.eventos || []).forEach((e) => {
        const ov = (p.eventos || {})[e.id];
        const v = ov != null ? num(ov) / 100 : num((e.valor || {})[p.regime]) / 100;
        if (v && m === (e.id === 'uniforme' ? Math.max(num(e.mes), ent) : num(e.mes))) c['e_' + e.id] = v;
      });
      if (mer && m >= mer.mes) c.merito = mer.v;
      if (m === num(P.plrMes) && num(R.plrQtd)) c.plr = r2(plrBase * num(R.plrQtd));
      meses.push({ cc: s.cc, ativo: true, comp: c, sal, det });
      base13.push(sal + bienio + comissao); abonos.push(abono);
    }
    // 13º proporcional: avos = meses de casa no ano (mês de entrada inteiro)
    const info = { avos: 0, total13: 0 };
    if (R.decimo !== false) {
      const ult = Math.min(12, sai), avos = Math.max(0, ult - ent + 1);
      const mesAd = num(P.decimoAdiantMes) || 11, mes2 = Math.min(num(P.decimoMes) || 12, ult);
      if (avos > 0 && mes2 >= ent) {
        const total13 = r2((base13[mes2 - 1] || 0) * avos / 12);
        const c2 = meses[mes2 - 1].comp;
        let colab = 0, ir = 0, adiant = 0;
        if (p.regime === 'CLT') { colab = inssProgressivo(total13, P.inss); ir = irrf(total13, colab, P.irrf); }
        if (mesAd < mes2 && mesAd >= ent) {
          adiant = r2((base13[mesAd - 1] || 0) * (mesAd - ent + 1) / 12 / 2);
          const ca = meses[mesAd - 1].comp; ca.decimoAdiant = r2((ca.decimoAdiant || 0) + adiant);
        } else if (mesAd === mes2) {
          adiant = r2(total13 / 2); c2.decimoAdiant = r2((c2.decimoAdiant || 0) + adiant);
        }
        c2.decimo = r2((c2.decimo || 0) + total13 - adiant - colab - ir);
        let inss = colab;
        if (p.regime === 'CLT' || p.regime === 'EST') {
          inss += total13 * num(R.inssEmpresaPct) / 100;
          if (num(R.fgtsPct)) c2.fgts = r2((c2.fgts || 0) + total13 * num(R.fgtsPct) / 100);
        } else if (p.regime === 'DIR') inss += num(R.inssBase) / 100 * num(R.inssEmpresaPct) / 100;
        if (inss) c2.inss = r2((c2.inss || 0) + inss);
        if (ir) c2.irrf = r2((c2.irrf || 0) + ir);
        if (mer && mer.mes <= ult) {
          const avM = ult - Math.max(ent, mer.mes) + 1;
          c2.merito = r2((c2.merito || 0) + mer.v * avM / 12);
          info.merito13 = r2(mer.v * avM / 12);
        }
        Object.assign(info, { avos, total13, colab13: colab, ir13: ir, mes2, mesAd });
      }
    }
    info.abonos = abonos;
    let total = 0;
    meses.forEach((x) => { Object.keys(x.comp).forEach((k) => { x.comp[k] = centavos(x.comp[k] * qtd); total += x.comp[k]; }); });
    return { meses, total, info };
  }

  /** Lista dos componentes que a premissa usa (fixos + benefícios + eventos), com nome. */
  function componentes(P) {
    return COMPONENTES.concat((P.beneficios || []).map((b) => ({ id: 'b_' + b.id, nome: b.nome, grupo: 'beneficios' })))
      .concat((P.eventos || []).map((e) => ({ id: 'e_' + e.id, nome: e.nome, grupo: 'eventos' })));
  }

  /** Contas da devolução da SPE: despesa na SPE (a do título do Mútuo) e entrada na MLDU (Reembolso de Despesas Gerais). */
  const PLANO_SPE = '2030103', PLANO_ENTRADA = '1040106';

  function centroReembolso(cc, P) { return ((P.reembolso || {}).centros || []).find((x) => String(x.cc) === String(cc)) || null; }
  function ehReembolsavel(cc, P) { return !!centroReembolso(cc, P); }

  /**
   * Soma as pessoas por centro × plano. opcoes: { incluirEstudo, travados: Set(meses 1..12), semDevolucao: Set(cc) }.
   * Devolve { linhas: Map("cc|plano" → m[12]), semPlano: [{componente, total}], porPessoa: Map(id → calc),
   *   devolucao: [{ cc, ccObra, planoSpe, m[12] }] (um por centro reembolsável com custo e obra definida),
   *   spe: Map("ccObra|planoSpe" → m[12]) (despesa na SPE), entradas: Map("cc|1040106" → m[12]) (entrada na MLDU),
   *   semObra: [{ cc, total }] (centro sem obra escolhida: só a despesa da MLDU é lançada) }.
   * `linhas` é só a folha: a devolução nunca é somada nela. semDevolucao: centros que ficam sem as duas linhas da devolução.
   */
  function agregar(pessoas, P, ano, opcoes) {
    const o = opcoes || {}, trav = o.travados || new Set();
    const linhas = new Map(), semPlano = new Map(), porPessoa = new Map(), porCc = new Map();
    const plRe = (P.reembolso || {}).plano;
    (pessoas || []).forEach((p) => {
      if (p.excluido) return;
      if (p.vaga && p.situacaoVaga === 'estudo' && !o.incluirEstudo) return;
      const calc = calcularPessoa(p, P, ano);
      porPessoa.set(p.id, calc);
      calc.meses.forEach((x, i) => {
        if (trav.has(i + 1)) return;
        const re = ehReembolsavel(x.cc, P);
        Object.keys(x.comp).forEach((k) => {
          const v = x.comp[k];
          if (!v) return;
          const plano = re ? plRe : (P.planos || {})[k];
          if (!plano) { semPlano.set(re ? 'reembolso' : k, (semPlano.get(re ? 'reembolso' : k) || 0) + v); return; }
          const ch = x.cc + '|' + plano;
          if (!linhas.has(ch)) linhas.set(ch, new Array(12).fill(0));
          linhas.get(ch)[i] += v;
          if (re) {
            const c = String(x.cc);
            if (!porCc.has(c)) porCc.set(c, new Array(12).fill(0));
            porCc.get(c)[i] += v;
          }
        });
      });
    });
    const devolucao = [], spe = new Map(), entradas = new Map(), semObra = [];
    const poe = (mapa, ch, m) => { const a = mapa.get(ch) || new Array(12).fill(0); mapa.set(ch, a.map((v, i) => v + m[i])); };
    porCc.forEach((m, cc) => {
      const x = centroReembolso(cc, P), ccObra = String((x && x.ccObra) || '');
      if (!ccObra || ccObra === cc) { semObra.push({ cc, total: m.reduce((a, b) => a + b, 0) }); return; }
      if (o.semDevolucao && o.semDevolucao.has(cc)) return;
      const planoSpe = String(x.planoSpe || PLANO_SPE);
      devolucao.push({ cc, ccObra, planoSpe, m });
      poe(spe, ccObra + '|' + planoSpe, m); poe(entradas, cc + '|' + PLANO_ENTRADA, m);
    });
    return { linhas, semPlano: [...semPlano.entries()].map(([componente, total]) => ({ componente, total })), porPessoa, devolucao, spe, entradas, semObra };
  }

  // ---------------- importação da planilha original de Pessoas (aba "Base de dados") ----------------

  const semAc = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  /** Colunas reconhecidas pelo nome do cabeçalho (sem acento, sem maiúscula). */
  const COLS = {
    nome: ['nome'], departamento: ['departamento'], cc: ['centro de custo'], diretoria: ['diretoria'], regime: ['regime'],
    admissao: ['data de admissao'], mes: ['mes'], salario: ['salario'], bienio: ['bienio'], comissao: ['comissao'],
    meritoEnc: ['meritos com encargos'], seguro: ['seguro de vida'], va: ['vale cesta basica (alimentacao)'], vr: ['vale cesta basica (refeicao)'],
    vt: ['vale transporte'], saude: ['assistencia medica'], uniforme: ['uniformes'], treinamento: ['treinamento, cursos e capacitacao'],
    natal: ['vale cesta basica (natal)'], engaj: ['engajamento (gamificacao)'], festas: ['festas mensais'], festaAnual: ['festa anual'],
    adiant13: ['adiantamento 13º', 'adiantamento 13o'], d13: ['13º', '13o'], custo: ['custo total'], cargo: ['cargo', 'funcao'],
    contratacao: ['mes de contratacao', 'possivel mes de contratacao', 'mes previsto de contratacao', 'contratacao']
  };
  function mapaColunas(cab) {
    const out = {};
    const nn = cab.map(semAc);
    Object.keys(COLS).forEach((k) => { const i = nn.findIndex((h) => COLS[k].indexOf(h) >= 0); if (i >= 0) out[k] = i; });
    return out;
  }
  const REG_MAP = { clt: 'CLT', pj: 'PJ', dir: 'DIR', diretoria: 'DIR', estagiario: 'EST', est: 'EST', estagio: 'EST' };
  function mesDe(v) {
    if (v instanceof Date) return v.getMonth() + 1;
    if (typeof v === 'number') { const d = new Date(Math.round((v - 25569) * 86400000)); return d.getUTCMonth() + 1; }
    const s = String(v || '');
    let m = /^(\d{4})-(\d{2})/.exec(s); if (m) return Number(m[2]);
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s); if (m) return Number(m[2]);
    const nomes = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
    const i = nomes.indexOf(semAc(s).slice(0, 3)); if (i >= 0) return i + 1;
    const n = Number(s); return n >= 1 && n <= 12 ? n : 0;
  }
  function dataIso(v) {
    if (!v) return '';
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if (typeof v === 'number') return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
    const s = String(v);
    let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return m[0];
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return '';
  }

  /**
   * Lê as linhas da aba "Base de dados" (matriz: 1ª linha = cabeçalho) e junta cada pessoa numa linha do quadro.
   * Devolve { pessoas, avisos, check: [{nome, mes, planilha (centavos)}], colunas, faltam }.
   */
  function importarBase(matriz, P) {
    const cab = (matriz[0] || []).map((x) => String(x == null ? '' : x));
    const col = mapaColunas(cab);
    const faltam = ['nome', 'cc', 'regime', 'mes', 'salario'].filter((k) => col[k] == null);
    if (faltam.length) return { pessoas: [], avisos: [`A planilha não tem as colunas: ${faltam.join(', ')}. Use a aba "Base de dados" da planilha de Pessoas.`], check: [], colunas: col, faltam };
    const get = (r, k) => (col[k] == null ? null : r[col[k]]);
    const grupos = new Map(), avisos = [], check = [];
    matriz.slice(1).forEach((r, i) => {
      if (!r || !get(r, 'nome')) return;
      const nome = String(get(r, 'nome')).trim();
      const ch = semAc(nome) + '|' + String(get(r, 'cc') || '');
      if (!grupos.has(ch)) grupos.set(ch, []);
      grupos.get(ch).push({ r, linha: i + 2 });
    });
    const pessoas = [];
    const dissPct = num((P.dissidio || {}).pct), dissMes = num((P.dissidio || {}).mes) || 5;
    grupos.forEach((lst, ch) => {
      const r0 = lst[0].r;
      const reg = REG_MAP[semAc(get(r0, 'regime'))] || '';
      const nome = String(get(r0, 'nome')).trim();
      if (!reg) avisos.push(`${nome}: regime "${get(r0, 'regime')}" desconhecido (use CLT, PJ, DIR ou Estagiário).`);
      const eh13 = (r) => num(get(r, 'adiant13')) || num(get(r, 'd13'));
      const normais = lst.filter((x) => !eh13(x.r)).map((x) => Object.assign({ mes: mesDe(get(x.r, 'mes')) }, x)).filter((x) => x.mes).sort((a, b) => a.mes - b.mes);
      lst.forEach((x) => { const v = num(get(x.r, 'custo')); if (v) check.push({ chave: ch, nome, mes: mesDe(get(x.r, 'mes')), planilha: centavos(v) }); });
      if (!normais.length) { avisos.push(`${nome}: nenhuma linha de mês (só 13º).`); return; }
      const sal0 = num(get(normais[0].r, 'salario'));
      const p = {
        id: 'p_' + semAc(nome).replace(/[^a-z0-9]+/g, '_') + '_' + String(get(r0, 'cc') || ''), nome, regime: reg || 'CLT', cc: String(get(r0, 'cc') || '').trim(),
        cargo: col.cargo != null ? String(get(r0, 'cargo') || '') : '', departamentoPlanilha: String(get(r0, 'departamento') || ''), diretoriaPlanilha: String(get(r0, 'diretoria') || ''),
        admissao: dataIso(get(r0, 'admissao')), salario: centavos(sal0), bienio: centavos(num(get(r0, 'bienio'))), comissao: centavos(num(get(r0, 'comissao'))),
        entrada: normais[0].mes, saida: normais[normais.length - 1].mes < 12 ? normais[normais.length - 1].mes : 0, movs: [], beneficios: {}, eventos: {}
      };
      if (/^(vaga|aumento)/i.test(nome)) { p.vaga = true; p.situacaoVaga = 'aprovada'; p.qtd = 1; }
      if (col.contratacao != null && get(r0, 'contratacao')) { p.vaga = true; p.situacaoVaga = 'aprovada'; p.qtd = p.qtd || 1; p.entrada = mesDe(get(r0, 'contratacao')) || p.entrada; }
      if (p.vaga) {
        p.cargo = p.cargo || nome.replace(/^(vaga|aumento de quadro)\s*[-–:]?\s*/i, '');
        // vaga: salário em valores de hoje; se a contratação é no mês do dissídio ou depois, a planilha já traz corrigido
        if (p.entrada >= dissMes && dissPct) { p.movs.push({ tipo: 'salario', mes: p.entrada, salario: centavos(sal0), origem: 'importacao', obs: 'salário da planilha (já com dissídio)' }); p.salario = centavos(sal0 / (1 + dissPct / 100)); }
      }
      // mudança de salário na planilha: "salário a partir de" (já com o dissídio, como a planilha arredonda)
      let ant = sal0;
      normais.forEach((x) => {
        const s = num(get(x.r, 'salario'));
        if (x.mes > p.entrada && Math.abs(s - ant) > 0.005) {
          const pct = ant ? (s / ant - 1) * 100 : 0;
          p.movs.push({ tipo: 'salario', mes: x.mes, salario: centavos(s), origem: 'importacao', obs: x.mes === dissMes && Math.abs(pct - dissPct) < 0.15 ? `dissídio (${pct.toFixed(2).replace('.', ',')}%)` : `${pct >= 0 ? '+' : ''}${pct.toFixed(2).replace('.', ',')}%` });
        }
        ant = s;
      });
      // méritos com encargos da planilha: valor mensal a partir do 1º mês em que aparece
      const me = normais.find((x) => num(get(x.r, 'meritoEnc')));
      if (me) p.merito = { mes: me.mes, valor: centavos(num(get(me.r, 'meritoEnc'))) };
      // seguro de vida da pessoa quando difere da premissa do regime
      const sg = normais.find((x) => num(get(x.r, 'seguro')));
      const R = (P.regimes || {})[p.regime] || {}, sgP = R.seguro || {};
      if (sg) {
        const v = num(get(sg.r, 'seguro'));
        const ok = sgP.tipo === 'pct' ? Math.abs(v - sal0 * num(sgP.v) / 100) < 0.01 : centavos(v) === num(sgP.v);
        if (!ok) p.seguro = { tipo: 'valor', v: centavos(v) };
      } else if (sgP.v) p.seguro = { tipo: 'valor', v: 0 };
      // benefícios: valor da pessoa quando difere do padrão da premissa
      const reaj = num(P.reajusteBeneficiosMes) || 5;
      [['va', 'va'], ['vr', 'vr'], ['vt', 'vt'], ['saude', 'saude']].forEach(([k, id]) => {
        const antes = normais.find((x) => x.mes < reaj && num(get(x.r, k)));
        const depois = normais.find((x) => x.mes >= reaj && num(get(x.r, k)));
        const b = (P.beneficios || []).find((y) => y.id === id) || {};
        if (!antes && !depois) { if ((b.regimes || []).indexOf(p.regime) >= 0 && num(b.antes)) p.beneficios[id] = { v: 0 }; return; }
        const a = centavos(num(antes ? get(antes.r, k) : get(depois.r, k))), d = centavos(num(depois ? get(depois.r, k) : get(antes.r, k)));
        if (a !== num(b.antes) || d !== num(b.depois) || (b.regimes || []).indexOf(p.regime) < 0) p.beneficios[id] = { antes: a, depois: d };
      });
      const conf = normais.find((x) => x.mes !== 6 && (num(get(x.r, 'engaj')) || num(get(x.r, 'festas')) || num(get(x.r, 'festaAnual'))));
      if (conf) {
        const v = centavos(num(get(conf.r, 'engaj')) + num(get(conf.r, 'festas')) + num(get(conf.r, 'festaAnual')));
        const b = (P.beneficios || []).find((y) => y.id === 'confra') || {};
        if (v !== num(b.antes)) p.beneficios.confra = { v };
      }
      const tr = normais.find((x) => num(get(x.r, 'treinamento')));
      if (tr && sal0) {
        const pctP = num(get(tr.r, 'treinamento')) / sal0 * 100;
        const b = (P.beneficios || []).find((y) => y.id === 'treinamento') || {};
        if (Math.abs(pctP - num(b.antes)) > 0.0005) p.beneficios.treinamento = { v: centavos(num(get(tr.r, 'treinamento'))) };
      }
      const un = normais.find((x) => num(get(x.r, 'uniforme')));
      if (un) { const e = (P.eventos || []).find((y) => y.id === 'uniforme') || {}; const v = centavos(num(get(un.r, 'uniforme'))); if (v !== num((e.valor || {})[p.regime])) p.eventos.uniforme = v; }
      pessoas.push(p);
    });
    return { pessoas, avisos, check, colunas: col, faltam: [] };
  }

  /** Check da importação: custo da planilha × calculado pelo Integra, por pessoa e mês (centavos). */
  function conferirImportacao(imp, P, ano) {
    const out = [];
    const porChave = new Map();
    imp.check.forEach((c) => { const k = c.chave + '|' + c.mes; porChave.set(k, Object.assign({}, c, { planilha: (porChave.get(k) || { planilha: 0 }).planilha + c.planilha })); });
    imp.pessoas.forEach((p) => {
      const calc = calcularPessoa(p, P, ano);
      const ch = semAc(p.nome) + '|' + p.cc;
      for (let m = 1; m <= 12; m++) {
        const integra = Object.values(calc.meses[m - 1].comp).reduce((s, v) => s + v, 0);
        const pl = (porChave.get(ch + '|' + m) || { planilha: 0 }).planilha;
        out.push({ id: p.id, nome: p.nome, mes: m, planilha: pl, integra, dif: integra - pl });
      }
    });
    return out;
  }

  const API = { REGIMES, COMPONENTES, BENEF_PADRAO, EVENT_PADRAO, premissaVazia, faltas, inssProgressivo, irrf, anosDeCasa, situacaoMes, calcularPessoa, componentes, PLANO_SPE, PLANO_ENTRADA, centroReembolso, ehReembolsavel, agregar, importarBase, conferirImportacao, mapaColunas, semAc };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  if (raiz) raiz.OrionNovoPessoalCalc = API;
})(typeof window !== 'undefined' ? window : null);
