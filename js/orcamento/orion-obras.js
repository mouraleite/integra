/* Órion (transição) › Acompanhamento de empreendimentos — tela do ML Órion (dashboard/tracking), com o cálculo do Órion
 * (orion-acompanhamento-calc.js). Lista: indicadores de cada empreendimento acompanhado (centros de custo marcados no Órion,
 * somando os centros da mesma obra) e das viabilidades aprovadas; detalhe: visão consolidado / empreendedor / parceiro,
 * indicadores, DRE sintética, planos contratados, velocidade de vendas e fluxo de caixa por ano.
 * Dados (lidos do Sienge pelo Integra, como o Órion sincronizava):
 *  - vendas e distratos: contratos de venda (situação emitido, cancelado e quitado) e unidades do empreendimento;
 *  - realizado: caixa e bancos pela regra do Integra (OrionRealizado, visão DFC), ano a ano;
 *  - a realizar: contas a receber e a pagar em aberto do centro de custo (inclusive vencidas), pela fatia do centro no título.
 * A leitura fica guardada em orion_acompanhamento_cache (uma por obra) para a lista abrir rápido; "Atualizar" lê de novo. */
const OrionObrasApp = {
  carregando: false, passo: "", erro: "", aviso: "",
  obras: null, grupos: null, viabs: null, cache: {}, aberto: null, visao: "empreendedor",
  filtroEmp: [], filtroEmpAberto: false, filtroEmpBusca: "", filtroCat: "", filtroStatus: "", velAbertos: {},

  C() { return window.OrionAcompanhamentoCalc; },
  fc() { return window.OrionBanco; },
  root() { return document.getElementById("orion-obras-root"); },
  esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); },
  R$(v) { return v == null || isNaN(v) ? "N/A" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }); },
  P(v) { return v == null || isNaN(v) ? "N/A" : (Number(v) / 100).toLocaleString("pt-BR", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 }); },
  N(v) { return v == null || isNaN(v) ? "N/A" : Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 1 }); },
  hoje() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; },
  chaveDoc(k) { return String(k).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "_").slice(0, 140); },

  init() { this.render(); if (!this.grupos) this.carregarBase(); },

  /* ---------- base: obras acompanhadas, grupos (mesma obra), viabilidades, cache ---------- */
  async carregarBase() {
    const C = this.C(), fc = this.fc();
    if (!window.OrionBanco.db || !fc) { this.erro = "Banco do Integra ainda não carregou."; return this.render(); }
    this.carregando = true; this.passo = "Lendo as obras acompanhadas…"; this.render();
    try {
      const lidas = await window.OrionStore.ler("acompanhamento_obras", []);
      this.obras = lidas.itens || []; this.obrasVersao = lidas.versao || 0;
      await this.incluirLoteamentosNovos();
      this._curvas = (await window.OrionStore.ler("curvas", [])).itens || [];
      this._regimes = (await window.OrionStore.ler("regimes", [])).itens || [];
      const todos = this.obras;
      await this.lerTvo();
      const vistos = new Map();
      todos.filter((o) => o.acompanhar).forEach((c) => {
        const pre = c.cc.length >= 3 ? c.cc.slice(0, 3) : c.cc;
        const prod = C.nomeProjeto(c.nome).produto, chave = `${pre}_${prod}`;
        if (vistos.has(chave)) return;
        let membros = c.cc.length >= 3 ? todos.filter((r) => r.cc.indexOf(pre) === 0 && C.mesmaObra(prod, C.nomeProjeto(r.nome).produto)) : [];
        if (!membros.some((r) => r.cc === c.cc)) membros.push(c);
        const main = membros.slice().sort((a, b) => a.nome.length - b.nome.length)[0];
        const np = C.nomeProjeto(main.nome);
        const fs = this.faseDaObra(membros, main);
        vistos.set(chave, { id: "cg-" + chave, chave, tipo: "obra", nome: np.produto, cidade: np.cidade, membros, mainCc: main.cc,
          categoria: fs.fase, status: fs.fase, fase_motivo: fs.motivo });
      });
      this.grupos = [...vistos.values()];
      await this.aplicarRateioObras();
      // viabilidades do Land Bank: de cada família (viabilidade + cenários), o cenário aprovado; família sem aprovado
      // segue a regra do Órion (a original, fora "Em Andamento" e "Em Aprovação"). Obras acompanhadas ficam de fora.
      this.passo = "Lendo as viabilidades…"; this.render();
      const VA = window.OrionViabilidadesApp, LB = window.OrionLandbankCalc;
      if (VA && typeof VA.carregar === "function" && !VA.lista) await VA.carregar();
      try { this.criterios = (await window.OrionStore.ler("criterios_landbank", LB ? LB.CRITERIOS_PADRAO : {})).itens; } catch (e) { this.criterios = null; }
      const ccsAcomp = new Set(todos.filter((o) => o.acompanhar).map((o) => o.cc));
      const vivos = ((VA && VA.lista) || []).filter((d) => !d.excluido);
      const familias = new Map();
      vivos.forEach((d) => { const raiz = d.versao_de || d._id; if (!familias.has(raiz)) familias.set(raiz, []); familias.get(raiz).push(d); });
      const escolhidas = [], nomeFamilia = new Map();
      familias.forEach((docs) => {
        // última versão aprovada pela data de criação (07/12/2026: antes era a última alterada, e até um vínculo mudava essa data)
        const criada = (d) => String(d.created_at || d.criado_em || d.importado_em || d.atualizado_em || "");
        const ap = docs.filter((d) => d.status === "Aprovado").sort((x, y) => criada(y).localeCompare(criada(x)));
        const raizDoc = docs.find((d) => !d.versao_de);
        if (ap.length) { nomeFamilia.set(ap[0]._id, raizDoc ? raizDoc.project_name : ap[0].project_name); escolhidas.push(ap[0]); }
        else { const o = docs.find((d) => !d.versao_de); if (o && ["Em Andamento", "Em Aprovação"].indexOf(o.status) < 0) escolhidas.push(o); }
      });
      // projeto ligado a uma obra acompanhada (qualquer versão dele): aparece na obra, não como viabilidade solta
      const ligados = new Set(vivos.filter((d) => d.obra_cc && ccsAcomp.has(String(d.obra_cc))).map((d) => d.versao_de || d._id));
      this.viabs = escolhidas.filter((d) => !ligados.has(d.versao_de || d._id)).map((d) => {
        let ind = {}, ficha = null;
        try {
          const r = VA.resultados(d), f0 = r.fases && r.fases[0];
          ind = (f0 && f0.r.indicators) || {};
          if (LB && f0 && (r.fases.length === 1)) ficha = LB.ficha(d, (VA.fasesDe(d) || [])[0], f0.r, window.OrionViabilidadeCalc, this.criterios);
        } catch (e) { /* sem cálculo */ }
        const cat = ["Em Obras", "Lançado"].indexOf(d.status) >= 0 ? "Em Andamento" : ["Concluído", "Encerrado"].indexOf(d.status) >= 0 ? "Encerrado" : "Land Bank";
        return { id: "v-" + d._id, tipo: "viabilidade", nome: nomeFamilia.get(d._id) || d.project_name, cidade: d.city || "Não informado", categoria: cat, status: d.status,
          status_landbank: d.status_landbank || "", varias_fases: !ficha && (VA.fasesDe(d) || []).length > 1, ficha,
          kpis: { vgv_total: ind.vgv_total || 0, vendas_acumuladas: 0, perc_vendido: 0, lucro: ind.lucro_liquido || 0, tir_anual: ind.tir_aa, mtir_anual: ind.mtir_aa || 0, payback: ind.payback || 0,
            exposicao_max_caixa: ind.exposicao_maxima || 0, exposicao_caixa_vgv: ind.vgv_total ? (Math.abs(ind.exposicao_maxima || 0) / ind.vgv_total) * 100 : 0 } };
      });
      this.passo = "Lendo o último cálculo guardado…"; this.render();
      const snap = await fc.getDocs(fc.collection(window.OrionBanco.db, "orion_acompanhamento_cache"));
      snap.forEach((x) => { const d = x.data(); if (d && d.chave) this.cache[d.chave] = d; });
      this.passo = "Lendo a Parametrização de Parceiro…"; this.render();
      await this.garantirParcerias();
      this.garantirImpostosEmpresa(); // em segundo plano: quando chegar, a tela redesenha com o imposto pago rateado
      this.garantirPercMldu(); // em segundo plano: % da Moura Leite no Land Bank para a visão MLDU (22/12/2026)
      this.garantirOrcadoMkt(); // em segundo plano: marketing e comercial do ano seguinte pelo orçado (21/12/2026)
    } catch (e) { this.erro = e.message || String(e); }
    this.carregando = false; this.passo = "";
    this.render();
  },

  /* ---------- leitura do Sienge de um centro de custo ---------- */
  empresaDoCc(cc) {
    const l = (window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || [];
    const c = l.find((x) => String(x.id).replace(/\D/g, "") === String(cc));
    return c ? String(c.idCompany != null ? c.idCompany : c.companyId || "") : "";
  },
  async paginar(base) {
    const out = [];
    for (let off = 0; off < 40000; off += 200) {
      const r = await window.siengeFetchWithRetry(base + (base.indexOf("?") >= 0 ? "&" : "?") + "limit=200&offset=" + off).catch(() => ({ results: [] }));
      const l = (r && r.results) || [];
      out.push(...l);
      if (l.length < 200) break;
    }
    return out;
  },
  async bulk(caminho, ini, fim) {
    try {
      const p = await window.siengeFetchWithRetry(caminho(ini, fim), 2);
      return (p && p.data) || (Array.isArray(p) ? p : []);
    } catch (err) {
      if (Number(err && err.status) !== 507 || ini >= fim) throw err;
      const iso = (d) => d.toISOString().slice(0, 10);
      const s = new Date(ini + "T12:00:00"), e = new Date(fim + "T12:00:00");
      const meio = iso(new Date(s.getTime() + Math.floor((e - s) / 2)));
      const prox = new Date(meio + "T12:00:00"); prox.setDate(prox.getDate() + 1);
      return (await this.bulk(caminho, ini, meio)).concat(await this.bulk(caminho, iso(prox), fim));
    }
  },
  /** Fatia do título que é deste centro (Órion: rateio_previsto_do_cc). */
  fatia(cats, cc, padrao) {
    const m = (cats || []).filter((c) => String(c.costCenterId).replace(/\D/g, "") === String(cc));
    if (!m.length) return null;
    const ratio = m.reduce((s, c) => { const r = c.financialCategoryRate != null ? c.financialCategoryRate : c.percentage; return s + (r == null ? 1 : Number(r) / 100 || 0); }, 0);
    if (!(ratio > 0)) return null;
    return { ratio, nome: m[0].financialCategoryName || padrao, id: m[0].financialCategoryId };
  },
  grupoDfc(id, nome) {
    try {
      const R = window.OrionRealizado, gid = R.grupoDe(id) || (window.OrcamentoDfcApp && OrcamentoDfcApp.grupoDaConta ? OrcamentoDfcApp.grupoDaConta(String(id || ""), nome || "") : null);
      const g = (R.grupos() || []).find((x) => x && x.id === gid);
      return g ? { gid, nome: this.C().grupoOrion(g.name || g.nome || "") } : { gid: null, nome: "" };
    } catch (e) { return { gid: null, nome: "" }; }
  },
  somar(lista) {
    const m = new Map();
    lista.forEach((r) => { const k = [r.tipo, r.categoria, r.plano || "", r.grupo, r.gid || "", r.mes].join("|"); if (!m.has(k)) m.set(k, Object.assign({}, r, { valor: 0 })); m.get(k).valor += r.valor; });
    return [...m.values()].map((r) => Object.assign(r, { valor: Math.round(r.valor * 100) / 100 }));
  },

  /** Primeiro ano com Sienge na Moura Leite: o realizado de cada obra é lido desde aqui (pré-lançamento: terreno, infraestrutura). */
  ANO_SIENGE: 2016,
  /** Curva de terreno do cadastro de curvas (veio do Órion como "Padrão Aquisição"; renomeada "Curva terreno" em 16/12/2026). */
  CURVA_TERRENO_ID: 10,

  /**
   * ctx: { empresas (todas as empresas dos centros da obra: um custo pode ser pago por outra empresa com este centro),
   *        anterior (leitura guardada deste centro), completo (true = relê o histórico desde 2016) }.
   * Leitura rápida: com uma leitura anterior desde 2016, os anos já fechados (até o ano retrasado) ficam como estavam
   * e só o ano passado e o atual são lidos de novo. As contas em aberto são sempre lidas inteiras (mudam todo dia).
   */
  async lerCentro(cc, aviso, ctx) {
    ctx = ctx || {};
    const C = this.C(), R = window.OrionRealizado;
    const hoje = this.hoje(), [ay, am] = hoje.split("-").map(Number), hojeIso = new Date().toISOString().slice(0, 10);
    // 1. vendas, distratos e unidades
    // (07/12/2026) contratos e unidades não passam pela fila do bulk-data: são lidos ao mesmo tempo que as contas em aberto
    aviso(`Centro ${cc}: contratos de venda, unidades e contas em aberto…`);
    const pVendas = Promise.all([this.paginar("/units?enterpriseId=" + encodeURIComponent(cc) + "&additionalData=NONE")]
      .concat([2, 3, 4].map((s) => this.paginar("/sales-contracts?enterpriseId=" + encodeURIComponent(cc) + "&situation=" + s))));
    const pAberto = this.lerAberto(cc, ay);
    const [[unidades, ...porSituacao], aberto] = await Promise.all([pVendas, pAberto]);
    const contratos = new Map();
    porSituacao.forEach((l) => l.forEach((c) => { if (c && c.id != null) contratos.set(String(c.id), c); }));
    const areaUn = new Map(unidades.map((u) => [String(u.id), Number(u.privateArea) || 0]));
    const vendas = [];
    contratos.forEach((c) => {
      const data = String(c.contractDate || c.issueDate || "").slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(data)) return;
      const valor = Math.abs(Number(c.totalSellingValue != null ? c.totalSellingValue : c.value) || 0);
      const us = c.salesContractUnits || c.units || [];
      const area = us.length ? areaUn.get(String(us[0].id)) || 0 : 0;
      const parcelas = Math.max(0, ...(c.paymentConditions || []).map((p) => (Number.isInteger(p.installmentsNumber) ? p.installmentsNumber : 0)));
      vendas.push({ mes: data, valor, categoria: "VGV Vendido", parcelas, area });
      const sit = String(c.situation == null ? "" : c.situation).toUpperCase();
      if (sit === "3" || sit === "CANCELED" || sit === "CANCELADO" || sit === "DISTRATADO") {
        const dc = String(c.cancellationDate || c.cancelDate || c.contractDate || c.issueDate || "").slice(0, 7);
        if (/^\d{4}-\d{2}$/.test(dc)) vendas.push({ mes: dc, valor: -valor, categoria: "Distrato", parcelas, area });
      }
    });
    const estoque = unidades.filter((u) => C.ESTOQUE.indexOf(String(u.commercialStock || "").toUpperCase()) >= 0).map((u) => ({ area: Number(u.privateArea) || 0 }));
    const previsto = aberto.previsto, primeiroTitulo = aberto.primeiroTitulo;
    // 3. realizado (caixa e bancos), desde 2016, na empresa do centro (centro sem empresa no cadastro: nas empresas da obra).
    // A leitura é por empresa e por ano: a mesma empresa lida para um centro serve para os outros centros e obras na sessão.
    const empresa = this.empresaDoCc(cc);
    const empresas = empresa ? [empresa] : [...new Set((ctx.empresas || []).filter(Boolean))];
    const grupos = {}; ((R && R.grupos()) || []).forEach((g) => { if (g && g.id) grupos[g.id] = C.grupoOrion(g.name || g.nome || ""); });
    const ant = ctx.anterior || null;
    const incremental = !ctx.completo && ant && Number(ant.realDesde) === this.ANO_SIENGE && Array.isArray(ant.real) && String((ant.empresas || []).slice().sort()) === String(empresas.slice().sort());
    // sem leitura guardada: começa um ano antes do primeiro título ou da primeira venda do centro (nunca antes de 2016);
    // centro sem título nem venda lê só o ano passado e o atual. Com leitura guardada: só o ano passado e o atual.
    const primeiraVenda = vendas.map((v) => Number(v.mes.slice(0, 4))).filter((a) => a > 1990).sort()[0] || null;
    const inicio = [primeiroTitulo, primeiraVenda].filter(Boolean).sort()[0] || null;
    const anoLer = incremental ? Math.max(this.ANO_SIENGE, ay - 1) : Math.max(this.ANO_SIENGE, inicio ? Math.min(inicio - 1, ay - 1) : ay - 1);
    const real = incremental ? ant.real.filter((r) => String(r.mes || "") < `${anoLer}-01`) : [];
    if (empresas.length) for (let a = anoLer; a <= ay; a++) {
      aviso(`Centro ${cc}: realizado de ${a} (caixa e bancos)…`);
      const alocs = [];
      // ano fechado: resumo gravado no banco (orion_realizado_resumo); ano atual: meses fechados também guardados, só o mês corrente lido na hora
      for (const e of empresas) {
        const l = a < ay && typeof R.buscarResumo === "function" ? (await R.buscarResumo(a, e, !!ctx.completo)).alocacoes
          : a === ay && typeof R.buscarRapido === "function" ? (await R.buscarRapido(a, am, [e], !!ctx.completo)).alocacoes
          : (await R.buscar(a, a === ay ? am : 12, [e])).alocacoes;
        for (let i = 0; i < l.length; i++) if (l[i].cc === String(cc)) alocs.push(l[i]);
      }
      alocs.forEach((x) => { if (x.cc !== String(cc)) return; real.push({ tipo: x.valor > 0 ? "INCOME" : "OUTCOME", categoria: x.nome || x.plano, plano: x.plano || "", grupo: grupos[x.gid] || "", gid: x.gid || null, mes: `${a}-${String(x.mes).padStart(2, "0")}`, valor: Math.abs(x.valor) }); });
    }
    const areaTotal = unidades.reduce((s2, u) => s2 + (Number(u.privateArea) || 0), 0);
    return { vendas, unidades: { total: unidades.length, estoque, area_total: areaTotal }, real: this.somar(real), previsto: this.somar(previsto.map(({ vencido, ...r }) => r)), lidoEm: new Date().toISOString(), empresa,
      empresas, realDesde: this.ANO_SIENGE, leitura: incremental ? `rápida (relidos ${anoLer} a ${ay})` : `completa (desde ${this.ANO_SIENGE})` };
  },

  /**
   * Contas a receber e a pagar em aberto do centro (vencidas desde 2016 + 15 anos à frente), em faixas de 5 anos.
   * 07/12/2026: as faixas e os dois tipos vão juntos para a fila do bulk-data (que deixa passar 2 por vez); antes iam um a um.
   * Devolve { previsto, primeiroTitulo }.
   */
  async lerAberto(cc, ay) {
    const hojeIso = new Date().toISOString().slice(0, 10);
    const previsto = [];
    let primeiroTitulo = null; // ano do primeiro título (pago ou não) do centro: antes dele não há caixa a ler
    const caminho = (tipo) => (ini, fim) => `/bulk-data/v1/${tipo}?startDate=${ini}&endDate=${fim}&selectionType=D&correctionIndexerId=0&correctionDate=2019-01-01&costCentersId=${encodeURIComponent(cc)}${tipo === "outcome" ? "&withAuthorizations=false&withBankMovements=false" : ""}`;
    const tarefas = [];
    for (let a = this.ANO_SIENGE; a <= ay + 14; a += 5) {
      const b = Math.min(a + 4, ay + 14), ini = `${a}-01-01`, fim = `${b}-12-31`;
      for (const tipo of ["income", "outcome"]) tarefas.push(this.bulk(caminho(tipo), ini, fim).then((itens) => ({ tipo, itens }), (e) => { if (a > ay) return { tipo, itens: [] }; throw e; }));
    }
    (await Promise.all(tarefas)).forEach(({ tipo, itens }) => {
      itens.forEach((it) => {
        const due = String(it.dueDate || it.installmentBaseDate || "").slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return;
        if (this.fatia(it.receiptsCategories || it.paymentsCategories || it.financialCategories, cc, "")) { const an = Number(due.slice(0, 4)); if (!primeiroTitulo || an < primeiroTitulo) primeiroTitulo = an; }
        const bal = it.balanceAmount, cor = it.correctedBalanceAmount;
        let v = bal != null ? Math.max(Number(bal) || 0, Number(cor) || 0) : tipo === "outcome" ? Math.max(Number(it.openValue) || 0, Number(it.correctedAmount) || 0) || Number(it.originalAmount) || 0 : Number(it.originalAmount) || 0;
        if (!(v > 0)) return;
        const f = this.fatia(tipo === "income" ? it.receiptsCategories || it.financialCategories : it.paymentsCategories || it.financialCategories, cc, tipo === "income" ? "Receita de Venda de Lotes" : "Obras");
        if (!f) return;
        const gd = this.grupoDfc(f.id, f.nome);
        previsto.push({ tipo: tipo === "income" ? "INCOME" : "OUTCOME", categoria: f.nome, plano: String(f.id || "").replace(/\D/g, ""), grupo: gd.nome, gid: gd.gid, mes: due.slice(0, 7), valor: v * f.ratio, vencido: due < hojeIso });
      });
    });
    return { previsto, primeiroTitulo };
  },
  /** Lê de novo os centros de uma obra e guarda o resultado. */
  async atualizarGrupo(g, completo) {
    const fc = this.fc();
    const centros = [];
    const antes = this.cache[g.chave] || null;
    const empresas = [...new Set(g.membros.map((m) => this.empresaDoCc(m.cc)).filter(Boolean))];
    // cronograma da obra (orçamento no Sienge): quase não muda; reaproveita o lido há menos de 7 dias ("Reler desde 2016" relê)
    const cronAnt = antes && antes.cronograma;
    const reusa = !completo && cronAnt && !cronAnt.erro && cronAnt.lidoEm && Date.now() - new Date(cronAnt.lidoEm).getTime() < 7 * 86400000;
    const pCron = reusa ? Promise.resolve(cronAnt) : this.lerCronograma(g);
    pCron.catch(() => {});
    // 07/12/2026: os centros da obra são lidos ao mesmo tempo (a fila do bulk-data continua limitando a 2 consultas por vez)
    const lidos = await Promise.all(g.membros.map((m) => {
      const anterior = antes && (antes.centros || []).find((c) => c.cc === m.cc);
      return this.lerCentro(m.cc, (t) => { this.passo = `${g.nome}: ${t}`; this.render(); }, { empresas, anterior: anterior && anterior.entrada, completo });
    }));
    g.membros.forEach((m, i) => centros.push({ cc: m.cc, nome: m.nome, entrada: lidos[i] }));
    this.passo = `${g.nome}: cronograma de desembolso da obra (orçamento no Sienge)…`; this.render();
    let cronograma = await pCron;
    // 11/12/2026: leitura incompleta do orçamento não é guardada; fica a última leitura completa (se houver) e a tela avisa
    if (cronograma && cronograma.incompleto) {
      (this._avisosCron = this._avisosCron || []).push(`${g.nome}: ${cronograma.erro}${cronAnt && cronAnt.meses && !cronAnt.erro ? " Ficou a leitura anterior, de " + String(cronAnt.lidoEm || "").slice(0, 10).split("-").reverse().join("/") + "." : ""}`);
      if (cronAnt && cronAnt.meses && !cronAnt.erro) cronograma = cronAnt;
    }
    const doc = { chave: g.chave, nome: g.nome, em: new Date().toISOString(), por: (window.OrionStore && OrionStore.usuario()) || "", centros, cronograma };
    await fc.setDoc(fc.doc(window.OrionBanco.db, "orion_acompanhamento_cache", this.chaveDoc(g.chave)), JSON.parse(JSON.stringify(doc)));
    this.cache[g.chave] = doc;
  },
  /**
   * Cronograma de desembolso da obra (Órion: tracking_engineering): orçamento da obra no Sienge (building-cost-estimations),
   * planilha a planilha, com o % previsto de cada tarefa por mês (building-projects/…/tasks). Um orçamento por obra:
   * tenta o código da obra + "00" e depois os centros. Obra encerrada não tem cronograma. Só leitura.
   * Devolve { building, meses: { "AAAA-MM": { "04.03": R$ } }, total, lidoEm } ou { erro }. 11/12/2026: se uma consulta ao Sienge
   * falha no meio (planilhas ou tarefas), devolve { erro, incompleto: true } (a leitura pela metade não vale nem fica guardada).
   */
  async lerCronograma(g) {
    const C = this.C();
    if (g.categoria === "Encerrado") return { meses: {}, total: 0, lidoEm: new Date().toISOString(), nota: "Obra encerrada: sem cronograma." };
    const cand = [...new Set(g.membros.map((m) => m.cc.slice(0, -2) + "00").concat(g.membros.map((m) => m.cc)))];
    let semPermissao = false, falhou = "";
    const incompleto = (b, oque) => ({ erro: `Leitura incompleta do orçamento ${b} no Sienge (${oque} não respondeu). Clique em Atualizar com o Sienge de novo.`, incompleto: true, lidoEm: new Date().toISOString() });
    for (const b of cand) {
      let sheets;
      try { sheets = await window.siengeFetchWithRetry(`/building-cost-estimations/${encodeURIComponent(b)}/sheets?limit=50&offset=0`, 1); }
      catch (e) { const st = Number(e && e.status); if (st === 403) semPermissao = true; else if (st !== 404) falhou = falhou || b; continue; }
      const lista = (sheets && sheets.results) || [];
      if (!lista.length) continue;
      const meses = {};
      let total = 0;
      for (const sh of lista) {
        if (sh.id == null) continue;
        const cod = C.grupoDoSheet(sh.description);
        if (!cod) continue;
        for (let off = 0; off < 20000; off += 200) {
          const r = await window.siengeFetchWithRetry(`/building-projects/${encodeURIComponent(b)}/sheets/${encodeURIComponent(sh.id)}/tasks?limit=200&offset=${off}`, 1).catch(() => null);
          if (!r) return incompleto(b, `tarefas da planilha "${sh.description || sh.id}"`);
          const ts = (r && r.results) || [];
          ts.forEach((t) => {
            if (t.summary) return;
            const preco = Number(t.totalPrice) || 0;
            if (!preco) return;
            (t.plannedExecutions || []).forEach((pe) => {
              const pct = (Number(pe.plannedPercentage) || 0) / 100, a = Number(pe.year) || 0, m = Number(pe.month) || 0;
              if (!pct || !a || m < 1 || m > 12) return;
              const k = `${a}-${String(m).padStart(2, "0")}`;
              (meses[k] = meses[k] || {})[cod] = (meses[k][cod] || 0) + preco * pct; total += preco * pct;
            });
          });
          const meta = (r && r.resultSetMetadata) || {};
          if (ts.length < 200 || off + ts.length >= Number(meta.count || 0)) break;
        }
      }
      return { building: b, meses, total, lidoEm: new Date().toISOString() };
    }
    if (falhou) return incompleto(falhou, "a lista de planilhas");
    return semPermissao
      ? { erro: "O usuário de API do Integra no Sienge não tem permissão para ler o orçamento de obras (building-cost-estimations). Sem isso, a obra futura conta só com os títulos já lançados.", lidoEm: new Date().toISOString() }
      : { meses: {}, total: 0, lidoEm: new Date().toISOString(), nota: "Sem orçamento de obra cadastrado no Sienge." };
  },
  async atualizar(id, completo) {
    const alvo = id ? (this.grupos || []).filter((g) => g.id === id) : (this.grupos || []);
    if (!alvo.length) return;
    this.carregando = true; this.erro = ""; this.aviso = ""; this.render();
    // quem clicou em atualizar quer o mês corrente lido agora (não o guardado na memória há até 10 minutos)
    if (window.OrionRealizado) window.OrionRealizado._rapido = {};
    const falhas = [];
    this._avisosCron = [];
    for (const g of alvo) { try { await this.atualizarGrupo(g, !!completo); } catch (e) { falhas.push(`${g.nome}: ${e.message || e}`); } }
    this.carregando = false; this.passo = "";
    if (falhas.length) this.erro = "Não consegui ler do Sienge: " + falhas.join(" · ");
    else this.aviso = alvo.length === 1 ? `${alvo[0].nome} atualizado com o Sienge.` : `${alvo.length} empreendimentos atualizados com o Sienge.`;
    if (this._avisosCron.length) this.erro = [this.erro, "Orçamento de obra: " + this._avisosCron.join(" · ")].filter(Boolean).join(" · ");
    this.render();
  },

  /* ---------- cálculo (regra do Órion) ---------- */
  tmaDe(ccs) {
    const VA = window.OrionViabilidadesApp;
    const v = ((VA && VA.lista) || []).find((d) => d.obra_cc && ccs.indexOf(String(d.obra_cc)) >= 0 && Number(d.taxa_desconto_vpl) > 0);
    return v ? Number(v.taxa_desconto_vpl) / 100 : this.C().TMA_PADRAO;
  },
  aliquotas() {
    const l = this._regimes || [];
    const r = l.find((x) => String(x.nome || "").trim() === "Lucro Presumido" && x.ativo !== false);
    return r ? { pis: r.pis, cofins: r.cofins, irpj: r.irpj, csll: r.csll, outros: r.outros } : {};
  },
  /** Regra da parceria do centro pela Parametrização de Parceiro do Integra: contas "não se aplica" ficam 100% do empreendedor. */
  parceriaDoCc(cc) {
    const PP = window.ParametrizacaoParceiroApp;
    if (!PP || !Array.isArray(PP.items)) return null;
    const code = typeof PP.obraFromCc === "function" ? PP.obraFromCc(cc) : String(cc).slice(0, -2);
    for (const p of PP.items) {
      const obra = (p.obras || []).find((o) => String(o.code) === String(code));
      if (!obra) continue;
      const pct = typeof PP.pctObra === "function" ? Number(PP.pctObra(obra)) || 0 : Number(obra.defaultPartnerShare) || 0;
      // mesma regra da tela Parametrização de Parceiro (isAccountNA), com os grupos da visão DFC que ela usa
      const grupos = (typeof PP.dfcGroups === "function" ? PP.dfcGroups() : null) || (window.OrionRealizado && OrionRealizado.grupos && OrionRealizado.grupos()) || [];
      const pai = {}; grupos.forEach((x) => { if (x && x.id) pai[x.id] = x.parentId || null; });
      const ancestrais = (gid) => { const l = []; let a = gid; let n = 0; while (a && n++ < 20) { l.push(a); a = pai[a]; } return l; };
      const grupoDaConta = (acc) => { const x = grupos.find((g) => (g.accounts || []).map(String).includes(acc)); return x ? x.id : null; };
      const na = (r) => {
        const acc = String(r.plano || "");
        const gid = (acc && grupoDaConta(acc)) || r.gid || null;
        if (gid && ancestrais(gid).some((a) => obra.naNodes && obra.naNodes[a])) return !(obra.inAccounts && acc && obra.inAccounts[acc]);
        return !!(obra.naAccounts && acc && obra.naAccounts[acc]);
      };
      const vendaNo = (grupos.find((x) => /^01\.01\b/.test(String(x.name || ""))) || {}).id || null;
      return { pct, kind: typeof PP.kindOf === "function" ? PP.kindOf(p) : "parceria", rateada: (r) => !na(r), vendasRateadas: !(vendaNo && ancestrais(vendaNo).some((a) => obra.naNodes && obra.naNodes[a])), nome: p.name || p.nome || "" };
    }
    return null;
  },
  async garantirParcerias() {
    const PP = window.ParametrizacaoParceiroApp;
    if (PP && (!Array.isArray(PP.items) || !PP.items.length) && typeof PP.loadItems === "function") { try { await PP.loadItems(); } catch (e) { /* sem parametrização */ } }
  },
  /**
   * Cálculo de cada centro da obra. Além do que vem do Sienge (realizado e contas em aberto), entram:
   *  - o saldo do cronograma de desembolso da obra ainda não comprometido (orçamento no Sienge), no centro da obra;
   *  - na visão consolidada, o repasse futuro ao parceiro pela regra da Prestação de Contas (negativo acumula);
   *  - tributos presumidos sobre a carteira a receber; dividendos e aportes ficam fora do fluxo.
   * Cada resultado leva _entrada (as linhas usadas), que a DFC de empreendimentos mostra.
   */
  /** opts.semRepasse: sem os repasses ao parceiro/terrenista (04.01, pagos e projetados), para comparar com a viabilidade (100% do empreendimento). */
  /* 11/12/2026 (decisão do Marcelo): o RAO da Engenharia pode deixar de existir, então o Acompanhamento não o lê mais.
   * Obra a pagar = títulos de obra em aberto no Sienge + saldo do orçamento da obra no Sienge ainda não pago nem comprometido,
   * natureza a natureza (obra com obra, projetos com projetos), no cronograma de cada natureza (cronogramaLinhas). */
  actsDe(g, visao, kpisOnly, opts) {
    // 16/12/2026 (decisão do Marcelo): REPASSES TERRENISTAS (Repasses, Adiantamento a Parceiros) não é aquisição de terreno: é a parte
    // do parceiro distribuída pela parceria (o terreno é do parceiro). Nas visões Empreendedor e Parceiro essa parte já sai pelo % da
    // Parametrização de Parceiro, então os repasses (pagos e projetados) ficam fora, para não contar duas vezes. A Consolidada (caixa da SPE) segue com eles.
    // 21/12/2026 (decisão do Marcelo): o repasse aos sócios de uma sociedade (ex.: família Vercellino, empresa 13) é pago em centros
    // dos sócios, fora das obras; entra como repasse ao parceiro nas visões Empreendedor e Consolidada (repasseSociosRealizados/Linhas).
    // Só a comparação com a viabilidade (semRepasse pedido pela tela) o tira.
    // 22/12/2026: na visão MLDU também ficam fora: o % da Moura Leite na sociedade já é a parte dela sem os outros sócios.
    if (visao === "mldu" && this.semMldu(g)) return null;
    const comSocios = !(opts && opts.semRepasse) && visao !== "parceiro" && visao !== "mldu";
    opts = Object.assign({}, opts || {}, visao === "empreendedor" || visao === "parceiro" || visao === "mldu" ? { semRepasse: true } : {});
    const ehRepasse = (r) => r && r.tipo === "OUTCOME" && !(r.repasseSocio && comSocios) && (r.gid === "g_04_01" || String(r.grupo || "").toUpperCase() === "REPASSES TERRENISTAS");
    const C = this.C(), cache = this.cache[g.chave];
    if (!cache) return null;
    const tma = this.tmaDe(g.membros.map((m) => m.cc)), hoje = this.hoje();
    const extras = this.cronogramaLinhas(g, cache), imp = this.impostosProjetados(!!kpisOnly);
    // 21/12/2026 (decisão do Marcelo): marketing e comercial do ano seguinte pelo orçado vigente, por centro e por área (orcadoMktDe)
    const om = this.orcadoMktDe(g), areaDe = (r) => this.areaMkt(r), noAno = (r) => om && String(r.mes || "").slice(0, 4) === om.ano;
    // impostos futuros: linhas do Lucro Presumido calculadas por empresa (impostosProjetados), não mais dentro do centro
    const calc = (c, mais) => {
      const obra = (this.obras || []).find((o) => o.cc === c.cc) || {};
      let ent = this.entradaDe(g, c); // rateio de obra entre produtos: parte deste empreendimento
      if (opts.semRepasse && ent) ent = Object.assign({}, ent, { real: (ent.real || []).filter((r) => !ehRepasse(r)), previsto: (ent.previsto || []).filter((r) => !ehRepasse(r)) });
      const oc = om && om.cc[c.cc];
      if (oc && ent) ent = Object.assign({}, ent, { previsto: (ent.previsto || []).filter((r) => !(noAno(r) && oc[areaDe(r)])).concat(om.linhas[c.cc] || []) });
      const entrada = Object.assign({}, ent, { real: ((ent && ent.real) || []).concat(this.impostosRealizados(c, ent), comSocios ? this.repasseSociosRealizados(c, ent) : []), previsto: ((ent && ent.previsto) || []).concat(opts.semRepasse ? (mais || []).filter((r) => !ehRepasse(r)) : (mais || [])) });
      const r = C.calcularCentro(Object.assign({}, entrada, { aliquotas: null, tmaAnual: tma, hoje, terrenoManual: obra.terreno || null, kpisOnly: !!kpisOnly, semAportes: true, tributarCarteira: false }, this.optsVisao(c.cc, visao)));
      r._entrada = entrada; r._cc = c.cc;
      return r;
    };
    const base = (c) => (extras[c.cc] || []).filter((r) => !(noAno(r) && om.areas.has(areaDe(r)))).concat(imp[c.cc] || []);
    let acts = cache.centros.map((c) => calc(c, base(c)));
    const soc = comSocios ? this.repasseSociosLinhas(g, cache, acts) : null;
    const mais = (c) => base(c).concat((soc && soc[c.cc]) || []);
    if (soc) acts = cache.centros.map((c, i) => (soc[c.cc] ? calc(c, mais(c)) : acts[i]));
    if (visao === "consolidado" && !opts.semRepasse) {
      const rep = this.repasseLinhas(g, cache, acts);
      if (rep) acts = cache.centros.map((c, i) => (rep[c.cc] ? calc(c, mais(c).concat(rep[c.cc])) : acts[i]));
    }
    return acts;
  },
  /**
   * 16/12/2026 (decisão do Marcelo): o PIS, a COFINS, o IRPJ e a CSLL sobre as vendas são pagos no Sienge num centro da empresa
   * (ex.: 70100 na empresa 1), e não nos centros das obras. Lê, por empresa, o realizado de todos os centros (o mesmo resumo do
   * lerCentro: anos fechados gravados, ano atual pelo buscarRapido) e guarda, por mês, o imposto pago e a receita de vendas (01.01)
   * de cada centro. Carrega uma vez por sessão, em segundo plano; quando termina, a tela redesenha.
   */
  garantirImpostosEmpresa() {
    if (this._impEmp) return Promise.resolve(this._impEmp);
    if (this._impEmpP) return this._impEmpP;
    const R = window.OrionRealizado;
    if (!R || typeof R.buscarResumo !== "function") return Promise.resolve(null);
    const [ay, am] = this.hoje().split("-").map(Number);
    // cada empresa é lida a partir do 1º ano com caixa nos centros das obras dela (o PIS/COFINS de janeiro é da receita de dezembro)
    const inicio = {};
    (this.grupos || []).forEach((g) => {
      const cache = this.cache[g.chave];
      if (!cache) return;
      cache.centros.forEach((c) => {
        const e = c.entrada || {}, emp = String(e.empresa || this.empresaDoCc(c.cc) || "");
        if (!emp) return;
        if (!(emp in inicio)) inicio[emp] = ay;
        (e.real || []).forEach((r) => { const a = Number(String(r.mes || "").slice(0, 4)); if (a >= this.ANO_SIENGE && a < inicio[emp]) inicio[emp] = a; });
      });
    });
    this.impEmpLendo = true;
    this._impEmpP = (async () => {
      // o resumo gravado confere a assinatura da visão DFC: espera os módulos e o plano de contas do realizado (até 60 s)
      try { if (typeof R.garantirModulos === "function") await R.garantirModulos(); } catch (err) { /* segue */ }
      for (let i = 0; i < 60 && !((typeof R.grupos === "function" && R.grupos()) || []).length; i++) await new Promise((ok) => setTimeout(ok, 1000));
      const out = {};
      for (const e of Object.keys(inicio)) {
        const x = (out[e] = { rec: {}, pc: {}, ic: {}, soc: {}, falhou: [] });
        const socCc = (this.sociosRepasse(e) || {}).centros || new Set();
        for (let a = inicio[e]; a <= ay; a++) {
          let l = [];
          const ler = async () => (a < ay ? (await R.buscarResumo(a, e)).alocacoes || [] : (await R.buscarRapido(a, am, [e], false, { guardarMes: true })).alocacoes || []);
          try { l = await ler(); } catch (err) { await new Promise((ok) => setTimeout(ok, 5000)); try { l = await ler(); } catch (err2) { x.falhou.push(a); continue; } } // 2ª tentativa depois de 5 s
          l.forEach((y) => {
            if (String(y.empresa || e) !== e) return;
            const m = `${a}-${String(y.mes).padStart(2, "0")}`, v = Number(y.valor) || 0, nome = String(y.nome || "").trim().toUpperCase();
            if (socCc.has(String(y.cc))) { x.soc[m] = (x.soc[m] || 0) - v; return; } // pago aos sócios (saída: valor negativo)
            if (y.gid === "g_01_01") { const r = (x.rec[m] = x.rec[m] || {}); r[y.cc] = (r[y.cc] || 0) + v; }
            else if (y.gid === "g_02_01" && (nome === "PIS" || nome === "COFINS")) x.pc[m] = (x.pc[m] || 0) - v;
            else if (y.gid === "g_02_02" && (nome === "IRPJ" || nome === "CSLL")) x.ic[m] = (x.ic[m] || 0) - v;
          });
        }
      }
      this._impEmp = out; this.impEmpLendo = false; this._impEmpP = null;
      this._kpisV = {}; this._fichasObra = {}; this._impDen = {}; this._socDen = {};
      try { this.render(); } catch (err) { /* tela fechada */ }
      try { if (window.OrionObrasDfcApp && typeof OrionObrasDfcApp.render === "function" && OrionObrasDfcApp.root) OrionObrasDfcApp.render(); } catch (err) { /* DFC fechada */ }
      return out;
    })().catch(() => { this.impEmpLendo = false; this._impEmpP = null; return null; });
    return this._impEmpP;
  },
  /** Área (marketing | comercial) de uma saída do fluxo, ou null. */
  areaMkt(r) {
    if (!r || r.tipo !== "OUTCOME") return null;
    const x = this.C().lerLinha(r, {});
    return x && x.tipo === "SAIDA" && (x.campo === "marketing" || x.campo === "comercial") ? x.campo : null;
  },
  /**
   * Orçado de marketing (05.02) e comercial (05.01) do ano seguinte (21/12/2026, decisão do Marcelo): documentos de despesas
   * vigentes do ano seguinte (orion_orcamentos, com o "Orçamento do Integra"), pela regra das outras telas (documentosVigentes).
   * Guarda { ano, docs, porCc: { cc: { marketing: { "AAAA-MM": R$ }, comercial: {...} } } }. Sem documento ou com erro: porCc vazio
   * (tudo segue com o Sienge). Carrega uma vez por sessão, em segundo plano; quando termina, a tela redesenha.
   */
  garantirOrcadoMkt() {
    if (this._orcMkt) return Promise.resolve(this._orcMkt);
    if (this._orcMktP) return this._orcMktP;
    const fx = window.OrionBanco, OC = window.OrionOrcamentoCalc, R = window.OrionRealizado;
    if (!fx || !fx.db || !OC) return Promise.resolve(null);
    const ano = String(Number(this.hoje().slice(0, 4)) + 1), dig = (v) => String(v == null ? "" : v).replace(/\D/g, "");
    this._orcMktP = (async () => {
      try { if (R && typeof R.garantirModulos === "function") await R.garantirModulos(); } catch (err) { /* segue */ }
      for (let i = 0; i < 60 && !((R && typeof R.grupos === "function" && R.grupos()) || []).length; i++) await new Promise((ok) => setTimeout(ok, 1000));
      const snap = await fx.getDocs(fx.collection(fx.db, "orion_orcamentos")), cabs = [];
      snap.forEach((d) => cabs.push(Object.assign({ _id: d.id }, d.data())));
      const docs = OC.documentosVigentes(cabs, { ano, dept: "TODOS", base: "orcamento", tipos: ["DESPESAS"] }).docs;
      const porCc = {}, gr = {};
      for (const cab of docs) {
        const blocos = [];
        for (let b = 0; b < (cab.blocos || 1); b++) { const s = await fx.getDoc(fx.doc(fx.db, "orion_orcamento_itens", `${cab._id}_${b}`)); if (s.exists()) blocos.push(s.data()); }
        (OC.juntarBlocos(blocos).itens || []).forEach((l) => {
          const pl = dig(l.plano), cc = dig(l.cc);
          if (!(pl in gr)) gr[pl] = this.grupoDfc(pl, l.plano_nome || "").nome;
          const area = gr[pl] === "MARKETING" ? "marketing" : gr[pl] === "DESPESAS COMERCIAIS" ? "comercial" : null;
          if (!area || !cc) return;
          (l.m || []).forEach((v, i) => {
            const val = (Number(v) || 0) / 100;
            if (!val) return;
            const x = ((porCc[cc] = porCc[cc] || {})[area] = porCc[cc][area] || {}), mes = `${ano}-${String(i + 1).padStart(2, "0")}`;
            const k = mes + "|" + pl;
            x[k] = (x[k] || 0) + val;
          });
        });
      }
      const nomes = docs.map((d) => `${OC.rotuloVersao ? OC.rotuloVersao(d.descricao, "orcamento") : d.descricao || "Orçamento"}${d.departamento && d.departamento.nome ? " · " + d.departamento.nome : ""}`);
      this._orcMkt = { ano, docs: [...new Set(nomes)], porCc };
      this._orcMktP = null; this._kpisV = {}; this._fichasObra = {}; this._orcMktG = {};
      try { this.render(); } catch (err) { /* tela fechada */ }
      try { if (window.OrionObrasDfcApp && typeof OrionObrasDfcApp.render === "function" && OrionObrasDfcApp.root) OrionObrasDfcApp.render(); } catch (err) { /* DFC fechada */ }
      return this._orcMkt;
    })().catch(() => { this._orcMktP = null; return null; });
    return this._orcMktP;
  },
  /**
   * Orçado de marketing/comercial que vale para um empreendimento: { ano, cc: { cc: { marketing: true } }, areas: Set, linhas: { cc: [linhas] } }
   * ou null (sem orçado do ano seguinte para os centros dele: segue o Sienge). Linhas a 100% do centro × fator do rateio de obra.
   */
  orcadoMktDe(g) {
    const O = this._orcMkt;
    if (!O || !g) return null;
    this._orcMktG = this._orcMktG || {};
    if (g.chave in this._orcMktG) return this._orcMktG[g.chave];
    const C = this.C(), out = { ano: O.ano, cc: {}, areas: new Set(), linhas: {} };
    (g.membros || []).forEach((m) => {
      const x = O.porCc[String(m.cc)];
      if (!x) return;
      const f = typeof m.fator === "number" ? m.fator : 1;
      Object.entries(x).forEach(([area, porMes]) => {
        const ls = [];
        Object.entries(porMes).forEach(([k, v]) => {
          const [mes, plano] = k.split("|"), val = Math.round(v * f * 100) / 100;
          if (val > 0.005) ls.push({ tipo: "OUTCOME", categoria: `Orçado ${O.ano} (${area === "marketing" ? "Marketing" : "Comercial"})`, plano, grupo: area === "marketing" ? "MARKETING" : "DESPESAS COMERCIAIS",
            gid: C.gidDe(area === "marketing" ? "05.02" : "05.01"), mes, valor: val, projetado: "orcamento" });
        });
        if (!ls.length) return;
        (out.cc[m.cc] = out.cc[m.cc] || {})[area] = true; out.areas.add(area);
        out.linhas[m.cc] = (out.linhas[m.cc] || []).concat(ls);
      });
    });
    return (this._orcMktG[g.chave] = out.areas.size ? out : null);
  },
  /**
   * Linhas realizadas do imposto pago pela empresa que cabem a um centro da obra (rateio pela receita de vendas, 16/12/2026).
   * PIS/COFINS pago no mês P: competência P−1. IRPJ/CSLL pago em P: último trimestre fechado antes de P (cobre as quotas).
   * Parte do centro = receita de vendas do centro na competência (a deste empreendimento, já com o rateio de obra entre produtos)
   * ÷ receita de vendas da empresa na competência, só dos centros que entram na base de imposto (entraNoImposto).
   * Centro fora da base (parceiro, "imposto pago pela empresa" desmarcado) não recebe. Até o imposto carregar: nada.
   */
  impostosRealizados(c, ent) {
    const E = this._impEmp;
    if (!E || !ent) return [];
    const empresa = String(ent.empresa || this.empresaDoCc(c.cc) || ""), x = E[empresa];
    if (!x || !this.entraNoImposto(c.cc, c.nome, empresa)) return [];
    this._impDen = this._impDen || {};
    const den = this._impDen[empresa] || (this._impDen[empresa] = (() => {
      const d = {}, nomes = {};
      ((window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || []).forEach((k) => { nomes[String(k.id).replace(/\D/g, "")] = k.name || k.nome || ""; });
      Object.entries(x.rec).forEach(([m, porCc]) => { d[m] = Object.entries(porCc).reduce((s2, [cc, v]) => s2 + (this.entraNoImposto(cc, nomes[cc] || "", empresa) ? v : 0), 0); });
      return d;
    })());
    const recCc = {};
    (ent.real || []).forEach((r) => {
      if (!(r.gid === "g_01_01" || String(r.grupo || "").toUpperCase() === "VENDA DE IMÓVEIS")) return;
      const m = String(r.mes || ""); if (!/^\d{4}-\d{2}$/.test(m)) return;
      // o lerCentro guarda o valor sem sinal e o sinal no tipo: estorno de receita (saída na 01.01) desconta, como no total da empresa
      recCc[m] = (recCc[m] || 0) + (r.tipo === "INCOME" ? 1 : -1) * Math.abs(Number(r.valor) || 0);
    });
    const ant = (m, n) => { let [a, mm] = m.split("-").map(Number); mm -= n; while (mm < 1) { mm += 12; a--; } return `${a}-${String(mm).padStart(2, "0")}`; };
    const parte = (meses) => { const num = meses.reduce((s2, m) => s2 + (recCc[m] || 0), 0), d = meses.reduce((s2, m) => s2 + (den[m] || 0), 0); return d > 0 && num > 0 ? Math.min(1, num / d) : 0; };
    const out = [];
    Object.entries(x.pc).forEach(([m, v]) => { const val = v * parte([ant(m, 1)]); if (val > 0.005) out.push({ tipo: "OUTCOME", categoria: "Impostos pagos pela empresa: PIS/COFINS (rateio pela receita)", plano: "", grupo: "IMPOSTOS SOBRE VENDAS", gid: "g_02_01", mes: m, valor: Math.round(val * 100) / 100, rateioImposto: true }); });
    Object.entries(x.ic).forEach(([m, v]) => {
      const mm = Number(m.slice(5, 7)), recuo = ((mm - 1) % 3) + 1; // meses até o fim do trimestre anterior (abr→1, mai→2, jun→3)
      const fim = ant(m, recuo), val = v * parte([ant(fim, 2), ant(fim, 1), fim]);
      if (val > 0.005) out.push({ tipo: "OUTCOME", categoria: "Impostos pagos pela empresa: IRPJ/CSLL (rateio pela receita do trimestre)", plano: "", grupo: "IMPOSTOS TRIMESTRAIS", gid: "g_02_02", mes: m, valor: Math.round(val * 100) / 100, rateioImposto: true });
    });
    return out;
  },
  /**
   * 21/12/2026: sociedade da empresa na Parametrização de Parceiro (kind "sociedade") com sócios pagos pelo plano 20708
   * "Distribuição Lucro - Repasse" (ex.: família Vercellino na empresa 13). Devolve { centros: Set dos centros desses sócios,
   * obras: Set dos centros das obras da sociedade que estão no Acompanhamento, nome } ou null.
   */
  sociosRepasse(empresa) {
    const PP = window.ParametrizacaoParceiroApp, emp = String(empresa || "");
    if (!emp || !PP || !Array.isArray(PP.items)) return null;
    const p = PP.items.find((x) => String(x.companyId) === emp && (typeof PP.kindOf === "function" ? PP.kindOf(x) : x.kind) === "sociedade");
    if (!p) return null;
    const ehRep = (s) => String(s.planoId || "") === "20708" || (s.planos || []).some((pl) => String(pl.id) === "20708");
    const centros = new Set();
    (p.socios || []).filter(ehRep).forEach((s) => { [s.ccTitulo].concat((s.ccTitulos || []).map((k) => k.id)).forEach((k) => { if (k) centros.add(String(k)); }); });
    if (!centros.size) return null;
    const noAcomp = new Set(); (this.grupos || []).forEach((g) => g.membros.forEach((m) => noAcomp.add(String(m.cc))));
    const obras = new Set(); (p.obras || []).forEach((o) => (o.costCenters || []).forEach((k) => { if (noAcomp.has(String(k.id)) && !centros.has(String(k.id))) obras.add(String(k.id)); }));
    return obras.size ? { centros, obras, nome: p.partnerName || p.companyName || "" } : null;
  },
  /** Pago aos sócios e receita das obras da sociedade, por mês, e o % do realizado (pago acumulado ÷ receita acumulada). */
  dadosSocios(empresa) {
    const E = this._impEmp, x = E && E[empresa], S = this.sociosRepasse(empresa);
    if (!x || !S || !Object.keys(x.soc || {}).length) return null;
    this._socDen = this._socDen || {};
    if (this._socDen[empresa]) return this._socDen[empresa];
    const den = {};
    Object.entries(x.rec).forEach(([m, porCc]) => { den[m] = Object.entries(porCc).reduce((s2, [cc, v]) => s2 + (S.obras.has(String(cc)) ? v : 0), 0); });
    const pago = Object.values(x.soc).reduce((s2, v) => s2 + v, 0), rec = Object.values(den).reduce((s2, v) => s2 + v, 0);
    return (this._socDen[empresa] = { S, soc: x.soc, den, rec: x.rec, pct: rec > 0 ? pago / rec : 0, nome: S.nome });
  },
  /**
   * 21/12/2026 (decisão do Marcelo): repasse pago aos sócios da sociedade (centros dos sócios, fora das obras) que cabe a um centro
   * de obra da sociedade, pela receita de vendas (01.01) do mês: parte = receita do centro no mês ÷ receita das obras da sociedade no mês
   * (mês sem receita: pela receita acumulada até ele). Linhas realizadas no grupo REPASSES TERRENISTAS, marcadas repasseSocio.
   */
  repasseSociosRealizados(c, ent) {
    const empresa = String((ent && ent.empresa) || this.empresaDoCc(c.cc) || ""), D = this.dadosSocios(empresa);
    if (!D || !D.S.obras.has(String(c.cc))) return [];
    // receita do centro da mesma leitura do total (resumo do realizado da empresa): as partes do mês somam 100%
    const recCc = {}; Object.entries(D.rec).forEach(([m, porCc]) => { recCc[m] = Number(porCc[String(c.cc)]) || 0; });
    const meses = Object.keys(D.den).concat(Object.keys(D.soc)).filter((m, i, l) => l.indexOf(m) === i).sort();
    let accC = 0, accD = 0; const acum = {};
    meses.forEach((m) => { accC += recCc[m] || 0; accD += D.den[m] || 0; acum[m] = [accC, accD]; });
    const out = [];
    Object.entries(D.soc).forEach(([m, v]) => {
      const d = D.den[m] || 0, parte = d > 0 ? (recCc[m] || 0) / d : acum[m] && acum[m][1] > 0 ? acum[m][0] / acum[m][1] : 0;
      const val = v * Math.max(0, Math.min(1, parte));
      if (val > 0.005) out.push({ tipo: "OUTCOME", categoria: `Repasse aos sócios ${D.nome} (rateio pela receita)`, plano: "20708", grupo: "REPASSES TERRENISTAS", gid: "g_04_01", mes: m, valor: Math.round(val * 100) / 100, repasseSocio: true });
    });
    return out;
  },
  /**
   * 21/12/2026 (decisão do Marcelo): repasse futuro aos sócios = o mesmo % do realizado (pago acumulado ÷ receita acumulada das obras
   * da sociedade) sobre as vendas a receber de cada centro de obra (contas a receber em aberto, vencidas no mês atual, e venda
   * projetada do estoque), pago no mês seguinte ao recebimento. Devolve { cc: [linhas projetadas] } ou null.
   */
  repasseSociosLinhas(g, cache, acts) {
    const C = this.C(), hoje = this.hoje(), out = {};
    acts.forEach((a, i) => {
      const c = cache.centros[i], ent = c && c.entrada;
      const empresa = String((ent && ent.empresa) || this.empresaDoCc(c && c.cc) || ""), D = c && this.dadosSocios(empresa);
      if (!D || !(D.pct > 0) || !D.S.obras.has(String(c.cc))) return;
      const base = {};
      const somar = (mes, v) => { mes = String(mes || "") < hoje ? hoje : String(mes || ""); if (/^\d{4}-\d{2}$/.test(mes)) base[mes] = (base[mes] || 0) + v * D.pct; };
      ((a._entrada && a._entrada.previsto) || []).forEach((r) => { if (r.tipo === "INCOME" && (r.gid === "g_01_01" || String(r.grupo || "").toUpperCase() === "VENDA DE IMÓVEIS")) somar(r.mes, Number(r.valor) || 0); });
      Object.entries((a.projecao && a.projecao.receitas) || {}).forEach(([m, v]) => somar(m, Number(v) || 0));
      const rp = C.repasseFuturo(base, 0), pctTxt = (D.pct * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
      const l = Object.entries(rp).map(([mes, v]) => ({ tipo: "OUTCOME", categoria: `Repasse projetado aos sócios ${D.nome} (${pctTxt}% = % do realizado)`, plano: "20708", grupo: "REPASSES TERRENISTAS", gid: "g_04_01", mes, valor: Math.round(v * 100) / 100, projetado: "repasse", repasseSocio: true }));
      if (l.length) out[c.cc] = l;
    });
    return Object.keys(out).length ? out : null;
  },
  /** Alíquotas do Lucro Presumido da tela Fiscal do Integra (as mesmas da tela Estimativas). */
  aliquotasFiscal() {
    try { if (window.FiscalApp && typeof FiscalApp.aliquotas === "function") return FiscalApp.aliquotas(); } catch (e) { /* padrão */ }
    return { pis: 0.65, cofins: 3, irpj: 15, adicional: 10, limiteMensal: 20000, csll: 9, vendasIrpj: 8, vendasCsll: 12, servicosIrpj: 32, servicosCsll: 32, financIrpj: 100, financCsll: 100, financNoPis: false };
  },
  /** O centro entra na base de imposto da empresa? Mesma regra da tela Estimativas (OrcEst.entraNoImposto). */
  entraNoImposto(cc, nome, empresa) {
    try { if (window.OrcEst && typeof OrcEst.entraNoImposto === "function") return OrcEst.entraNoImposto(cc, nome, empresa); } catch (e) { /* regra abaixo */ }
    if (String(empresa || "").replace(/\D/g, "") === "36") return true;
    const custom = (window.FiscalApp && typeof FiscalApp.customCc === "function" ? FiscalApp.customCc(cc) : null) || {};
    const tipo = String(custom.tipo_cc || "");
    if (tipo === "Corporativo") return true;
    if (/parce(ir|ri)/i.test(String(nome || ""))) return false;
    if (Object.prototype.hasOwnProperty.call(custom, "imposto_pago_empresa")) return custom.imposto_pago_empresa === true;
    return true;
  },
  /**
   * Impostos futuros do Lucro Presumido de todas as obras acompanhadas, pela regra da tela Estimativas, calculados por EMPRESA
   * (o adicional de 10% do IRPJ é da empresa: soma as bases de todas as obras dela no trimestre e divide o adicional entre os
   * centros na proporção da base de cada um; receita da empresa fora das obras não entra). Base: as contas a receber em aberto
   * (vencidas entram no mês corrente), a venda projetada do estoque (só no detalhe) e, para fechar o mês e o trimestre correntes,
   * o já recebido neles (PIS/COFINS: o mês corrente; IRPJ/CSLL: os meses do trimestre corrente). Centro de parceiro ou com
   * "imposto pago pela empresa" desmarcado fica fora. Devolve { cc: [linhas a pagar projetadas] }.
   */
  impostosProjetados(kpisOnly) {
    const C = this.C(), hoje = this.hoje();
    const PP = window.ParametrizacaoParceiroApp, np = PP && Array.isArray(PP.items) ? PP.items.length : 0;
    const chaveMemo = [kpisOnly ? 1 : 0, hoje, np, (this.grupos || []).map((g) => (this.cache[g.chave] || {}).em || "").join(",")].join("|");
    this._impMemo = this._impMemo || {};
    if (this._impMemo[chaveMemo]) return this._impMemo[chaveMemo];
    const [ah, mh] = hoje.split("-").map(Number), triIni = `${ah}-${String(Math.floor((mh - 1) / 3) * 3 + 1).padStart(2, "0")}`;
    const bases = {}, nomes = {};
    const somar = (alvo, m, b, v) => { const x = (alvo[m] = alvo[m] || { vendas: 0, servicos: 0, financeiras: 0 }); x[b] += v; };
    (this.grupos || []).forEach((g) => {
      const cache = this.cache[g.chave];
      if (!cache) return;
      const extras = this.cronogramaLinhas(g, cache);
      cache.centros.forEach((c) => {
        const e = this.entradaDe(g, c) || {}, empresa = e.empresa || this.empresaDoCc(c.cc) || "?";
        if (!this.entraNoImposto(c.cc, c.nome, empresa)) return;
        const b = ((bases[empresa] = bases[empresa] || {})[c.cc] = { pis: {}, tri: {} });
        nomes[c.cc] = c.nome;
        const ler = (r, realizado) => {
          const tp = C.baseFiscal(r);
          if (!tp) return;
          let m = String(r.mes || ""), v = (String(r.categoria || "").trim().indexOf("(-)") === 0 ? -1 : 1) * Math.abs(Number(r.valor) || 0);
          if (!/^\d{4}-\d{2}$/.test(m)) return;
          if (realizado) { if (m < triIni || m > hoje) return; if (m === hoje) somar(b.pis, m, tp, v); somar(b.tri, m, tp, v); return; }
          if (m < hoje) m = hoje;
          somar(b.pis, m, tp, v); somar(b.tri, m, tp, v);
        };
        (e.real || []).forEach((r) => ler(r, true));
        (e.previsto || []).forEach((r) => ler(r, false));
        if (!kpisOnly) {
          const obra = (this.obras || []).find((o) => o.cc === c.cc) || {};
          const r1 = C.calcularCentro(Object.assign({}, e, { previsto: (e.previsto || []).concat(extras[c.cc] || []), aliquotas: null, hoje, terrenoManual: obra.terreno || null, semAportes: true }));
          Object.entries((r1.projecao && r1.projecao.receitas) || {}).forEach(([m, v]) => { somar(b.pis, m, "vendas", v); somar(b.tri, m, "vendas", v); });
        }
      });
    });
    const imp = C.impostosPresumido(bases, this.aliquotasFiscal()), out = {};
    Object.entries(imp).forEach(([cc, x]) => {
      const l = [];
      Object.entries(x.pc).forEach(([m, v]) => { if (v > 0.005) l.push({ tipo: "OUTCOME", categoria: "Impostos projetados: PIS/COFINS (Lucro Presumido)", plano: "", grupo: "IMPOSTOS SOBRE VENDAS", gid: "g_02_01", mes: m, valor: Math.round(v * 100) / 100, projetado: "imposto" }); });
      Object.entries(x.ic).forEach(([m, v]) => { if (v > 0.005) l.push({ tipo: "OUTCOME", categoria: "Impostos projetados: IRPJ/CSLL do trimestre (Lucro Presumido, adicional por empresa)", plano: "", grupo: "IMPOSTOS TRIMESTRAIS", gid: "g_02_02", mes: m, valor: Math.round(v * 100) / 100, projetado: "imposto" }); });
      if (l.length) out[cc] = l;
    });
    if (Object.keys(this._impMemo).length > 6) this._impMemo = {};
    this._impMemo[chaveMemo] = out;
    return out;
  },
  /** Centro que recebe as linhas projetadas da obra: o " - OBRAS" (menor código), senão o do orçamento, senão o de nome mais curto. */
  centroAlvo(g, preferido) {
    const ob = g.membros.filter((m) => / - OBRAS/i.test(m.nome || "")).sort((a, b) => a.cc.localeCompare(b.cc));
    if (ob.length) return ob[0].cc;
    if (preferido && g.membros.some((m) => m.cc === preferido)) return preferido;
    return g.membros.slice().sort((a, b) => (a.nome || "").length - (b.nome || "").length)[0].cc;
  },
  /**
   * Saldo do orçamento da obra no Sienge ainda não pago nem comprometido, por natureza (11/12/2026): para cada natureza do
   * orçamento (obra, projetos, marketing…), orçamento − (pago + títulos em aberto) da mesma natureza, do mês que vem em diante,
   * na proporção do cronograma daquela natureza; sem mês futuro no cronograma dela, o saldo vai todo no mês que vem.
   * Devolve { meses: { "AAAA-MM": { código: R$ } }, comprometido: { natureza: R$ }, cr } ou null (sem cronograma).
   */
  saldoCronograma(g, cache) {
    const C = this.C(), cr = cache && cache.cronograma;
    if (!cr || !cr.meses || !Object.keys(cr.meses).length) return null;
    const nats = new Set(); Object.values(cr.meses).forEach((cats) => Object.keys(cats || {}).forEach((k) => nats.add(C.NATUREZA_CRON[k] || k)));
    const comprometido = {};
    cache.centros.forEach((c) => { const ent = this.entradaDe(g, c); ["real", "previsto"].forEach((k) => ((ent && ent[k]) || []).forEach((r) => {
      if (r.tipo !== "OUTCOME" || C.foraDoFluxo(r)) return;
      const x = C.lerLinha(r, {}), n = x && x.tipo === "SAIDA" ? C.naturezaDoCampo(x.campo) : null;
      if (n && nats.has(n)) comprometido[n] = (comprometido[n] || 0) + x.val;
    })); });
    const [a, m] = this.hoje().split("-").map(Number), prox = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;
    return { meses: C.alocarCronogramaPorNatureza(cr.meses, comprometido, prox), comprometido, cr };
  },
  /** Linhas do cronograma de desembolso ainda não comprometido: { cc: [linhas a pagar projetadas] }. */
  cronogramaLinhas(g, cache) {
    const C = this.C(), sc = this.saldoCronograma(g, cache);
    if (!sc) return {};
    const alvo = this.centroAlvo(g, sc.cr.building), linhas = [];
    Object.entries(sc.meses).forEach(([mes, cats]) => Object.entries(cats).forEach(([cod, v]) => {
      if (!(v > 0.005)) return;
      linhas.push({ tipo: "OUTCOME", categoria: "Cronograma de desembolso da obra (orçamento no Sienge)", plano: "", grupo: cod === "09.02" ? "FUNDING" : cod === "05.07" ? "ADMINISTRATIVAS" : C.GRUPO_ORION[cod] || "OBRAS", gid: C.gidDe(cod), mes, valor: Math.round(v * 100) / 100, projetado: "cronograma" });
    }));
    return linhas.length ? { [alvo]: linhas } : {};
  },
  /**
   * Obra a realizar por obra e mês, só a parte não comprometida (11/12/2026; para o Balanço Patrimonial e outras telas usarem
   * a mesma regra do Acompanhamento): saldo de obra (04.03 Obras e 05.11 Manutenção) do orçamento no Sienge − pago − títulos
   * em aberto de obra, do mês que vem em diante. Os títulos em aberto NÃO entram (já são contas a pagar).
   * Usa a última leitura guardada de cada obra (orion_acompanhamento_cache); carrega a base do Acompanhamento se preciso.
   * Devolve [{ chave, nome, obra (código do orçamento no Sienge, ex. "13900"), centro (centro que recebe o projetado),
   *   centros, fase, total (R$), meses: { "AAAA-MM": R$ }, lidoEm (leitura do Sienge), cronogramaLidoEm, aviso }].
   */
  async obraARealizar() {
    if (!this.grupos) await this.carregarBase();
    const C = this.C();
    return (this.grupos || []).map((g) => {
      const cache = this.cache[g.chave], cr = cache && cache.cronograma;
      const sc = cache ? this.saldoCronograma(g, cache) : null, meses = {};
      let total = 0;
      if (sc) Object.entries(sc.meses).forEach(([mes, cats]) => Object.entries(cats).forEach(([cod, v]) => {
        if (C.NATUREZA_CRON[cod] !== "obra" || !(v > 0.005)) return;
        meses[mes] = (meses[mes] || 0) + v; total += v;
      }));
      const aviso = !cache ? "obra ainda não lida do Sienge (Atualizar com o Sienge)" : !cr ? "cronograma de obra ainda não lido" : cr.erro || cr.nota || "";
      return { chave: g.chave, nome: g.nome, obra: (cr && cr.building) || "", centro: this.centroAlvo(g, cr && cr.building), centros: g.membros.map((x) => x.cc),
        fase: g.categoria, total: Math.round(total * 100) / 100, meses, lidoEm: (cache && cache.em) || "", cronogramaLidoEm: (cr && cr.lidoEm) || "", aviso };
    });
  },
  /**
   * Repasse futuro ao parceiro (terrenista), regra da Prestação de Contas do Integra: em cada mês, o que entra e sai nas contas
   * da parceria × % do parceiro (Parametrização de Parceiro); despesa bancária e os próprios repasses ficam fora; pago no mês
   * seguinte; mês negativo acumula para os seguintes. Repasses já lançados em aberto no Sienge são abatidos. Sociedade: não se aplica.
   */
  repasseLinhas(g, cache, acts) {
    const C = this.C(), hoje = this.hoje();
    const par = g.membros.map((mb) => this.parceriaDoCc(mb.cc)).find((p) => p && p.pct > 0 && p.kind !== "sociedade");
    if (!par) return null;
    const p = par.pct / 100, base = {};
    let jaLancado = 0;
    const somar = (r, v) => {
      if (C.foraDoFluxo(r)) return;
      const gr = String(r.grupo || "").toUpperCase();
      if (gr === "REPASSES TERRENISTAS" || r.gid === "g_04_01") { if (r.tipo === "OUTCOME" && !r.projetado) jaLancado += Number(r.valor) || 0; return; }
      if (String(r.plano || "").indexOf("2050105") === 0) return; // despesa bancária: do empreendedor
      if (!par.rateada(r)) return;
      const mes = String(r.mes || "") < hoje ? hoje : String(r.mes || "");
      if (!/^\d{4}-\d{2}$/.test(mes)) return;
      base[mes] = (base[mes] || 0) + v * p;
    };
    acts.forEach((a) => {
      ((a._entrada && a._entrada.previsto) || []).forEach((r) => somar(r, (r.tipo === "INCOME" ? 1 : -1) * (Number(r.valor) || 0)));
      const pr = a.projecao || {};
      Object.entries(pr.receitas || {}).forEach(([m, v]) => somar({ tipo: "INCOME", grupo: "VENDA DE IMÓVEIS", gid: "g_01_01", plano: "", mes: m }, v));
      [pr.tributos, pr.tributos_carteira].forEach((t) => Object.entries(t || {}).forEach(([m, v]) => somar({ tipo: "OUTCOME", grupo: "IMPOSTOS SOBRE VENDAS", gid: "g_02_01", plano: "", mes: m }, -v)));
    });
    const rp = C.repasseFuturo(base, jaLancado);
    if (!Object.keys(rp).length) return null;
    const PP = window.ParametrizacaoParceiroApp;
    const parc = g.membros.find((mb) => !/00$/.test(mb.cc) && PP && typeof PP.customCc === "function" && Number(PP.customCc(mb.cc).perc_terrenista) > 0);
    const alvo = parc ? parc.cc : this.centroAlvo(g);
    return { [alvo]: Object.entries(rp).map(([mes, v]) => ({ tipo: "OUTCOME", categoria: `Repasse projetado ao parceiro (${String(par.pct).replace(".", ",")}%, regra da Prestação de Contas)`, plano: "", grupo: "REPASSES TERRENISTAS", gid: "g_04_01", mes, valor: Math.round(v * 100) / 100, projetado: "repasse" })) };
  },
  /* ---------- visões de parceria: nomes e % da MLDU (22/12/2026, pedido do Marcelo) ---------- */
  NOME_VISAO: { consolidado: { curto: "consolidado", de: "consolidada", titulo: "Consolidada" }, empreendedor: { curto: "empreendedor", de: "do empreendedor", titulo: "Empreendedor" }, parceiro: { curto: "parceiro", de: "do parceiro", titulo: "Parceiro" }, mldu: { curto: "MLDU", de: "da MLDU", titulo: "MLDU" } },
  nomeVisao(v) { return this.NOME_VISAO[v] || this.NOME_VISAO.consolidado; },
  opcoesVisao(sel) { return ["empreendedor", "parceiro", "mldu"].map((v) => `<option value="${v}" ${sel === v ? "selected" : ""}>${this.nomeVisao(v).titulo}</option>`).join(""); },
  /**
   * MLDU = números do empreendedor × parte da Moura Leite dentro do empreendedor (decisões do Marcelo, 22/12/2026):
   *  - obra do Sienge (e viabilidade ligada a ela): % MLDU da empresa do centro no cadastro de Empresas;
   *  - Land Bank: % final da Moura Leite em Percentuais dos empreendimentos ÷ % do empreendedor na viabilidade (até 100%);
   *  - Land Bank feito numa SPE (Terras de Itu, Parque Cidade II): % MLDU da empresa, sobre a parte do empreendedor;
   *  - Zarif: a parte do empreendedor é toda da MLDU enquanto não houver linha em Percentuais.
   * Sem %: a visão MLDU mostra "–" e o motivo; nada é estimado. A ligação é pelo nome do produto; produto novo precisa de linha aqui
   * ou do mesmo nome em Percentuais.
   */
  MLDU_PRODUTOS: [[/\bTERRAS DE ITU\b/, { empresa: "4" }], [/\bPARQUE CIDADE II\b/, { empresa: "17" }], [/\bZARIF\b/, { busca: "ZARIF", padrao: 1 }],
    [/\bGRANJA\b/, { cod: "16900" }], [/\bFAZENDA CERRADO\b/, { cod: "15900" }], [/\bBACIA DA CASCATA\b/, { cod: "16300" }], [/\bPARQUE CIDADE III\b/, { cod: "16500" }],
    [/\bPIRAPITINGUI I\b/, { cod: "15400" }], [/\bPIRAPITINGUI II\b/, { cod: "15400 - P2" }], [/\bPIRAPITINGUI III\b/, { cod: "15400 - P3" }],
    [/\bIGAVETA\b/, { cod: "15700" }], [/\bVALE DO ABAETE\b/, { cod: "15500" }], [/\bELLENCO\b/, { cod: "20004" }], [/\bMADUREIRA\b/, { cod: "16000" }], [/\bFAMILIA MENDONCA\b/, { cod: "15200" }],
    [/\bMARCELO TOLEDO FASE I\b/, { cod: "20002" }], [/\bMARCELO TOLEDO FASE II\b/, { cod: "20003" }], [/\bMIRANTE DA SERRA\b/, { cod: "20001" }],
    [/\bRAMOS II\b/, { cod: "16200" }], [/\bRAMOS III\b/, { cod: "16700" }], [/\bSHIGUENO\b/, { cod: "15800" }], [/\bGASTAO\b/, { cod: "16400" }], [/\bTRIADE\b/, { cod: "20005" }]],
  normProduto(s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/^\s*\d{2}\/\d{2}\/\d{4}\s*-\s*/, "").replace(/[^A-Z0-9]+/g, " ").trim(); },
  empresasCad() {
    try { if (typeof EmpresasState !== "undefined" && EmpresasState.customFields && Object.keys(EmpresasState.customFields).length) return EmpresasState.customFields; return JSON.parse(localStorage.getItem("crm_empresas_custom") || "{}") || {}; } catch (e) { return {}; }
  },
  txtPct(p) { return (p * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + "%"; },
  pctMlduEmpresa(id) {
    const x = this.empresasCad()[String(id || "")] || {}, b = x.percentual_mldu;
    const v = typeof b === "string" ? Number(b.replace(/\s|%/g, "").replace(",", ".")) : Number(b);
    return v > 0 && v <= 100 ? { p: v / 100, fonte: `empresa ${id}${x.nome_usual ? " (" + x.nome_usual + ")" : ""}: ${this.txtPct(v / 100)}, cadastro de Empresas` } : { p: null, fonte: id ? `empresa ${id} sem % MLDU no cadastro de Empresas` : "centro sem empresa no cadastro" };
  },
  /** % MLDU de um centro de custo: o da empresa dele (centro sem empresa no cadastro: a mais comum dos outros centros da mesma obra). */
  pctMlduCc(cc) {
    let emp = this.empresaDoCc(cc);
    if (!emp) Object.values(this.cache || {}).some((s) => (s.centros || []).some((c) => String(c.cc) === String(cc) && c.entrada && c.entrada.empresa && (emp = String(c.entrada.empresa))));
    if (!emp) {
      const n = {}, g = (this.grupos || []).find((x) => (x.membros || []).some((m) => String(m.cc) === String(cc)));
      ((g && g.membros) || []).forEach((m) => { const e = this.empresaDoCc(m.cc); if (e) n[e] = (n[e] || 0) + 1; });
      emp = (Object.entries(n).sort((x, y) => y[1] - x[1])[0] || [""])[0];
    }
    return this.pctMlduEmpresa(emp);
  },
  /** % MLDU de uma viabilidade: { p (0 a 1, ou null), fonte }. */
  pctMlduDoc(doc) {
    if (doc && doc.obra_cc) {
      const cc = String(doc.obra_cc).replace(/\D/g, ""), g = (this.grupos || []).find((x) => (x.membros || []).some((m) => String(m.cc) === cc));
      if (g) return this.pctMlduCc(cc);
    }
    const nome = this.normProduto(doc && doc.project_name), regra = (this.MLDU_PRODUTOS.find(([re]) => re.test(nome)) || [])[1];
    if (regra && regra.empresa) return this.pctMlduEmpresa(regra.empresa);
    const P = this._percMldu;
    if (!P) return { p: null, fonte: this._percMlduErro ? "não consegui ler Percentuais dos empreendimentos" : "lendo Percentuais dos empreendimentos…" };
    const l = (P.linhas || []).find((x) => (regra && regra.cod ? String(x.cod).trim() === regra.cod : regra && regra.busca ? this.normProduto(x.projeto).indexOf(regra.busca) >= 0 : nome && this.normProduto(x.projeto) === nome));
    if (!l) return regra && regra.padrao ? { p: regra.padrao, fonte: "toda a parte do empreendedor é da MLDU" } : { p: null, fonte: "produto sem linha em Percentuais dos empreendimentos" };
    const ml = (Number((l.E || {}).ML) || 0) + (Number((l.T || {}).ML) || 0);
    let emp = 100;
    try { const xc = ((window.OrionViabilidadesApp.fasesDe(doc) || [])[0] || {}).exchanges || {}; if (Number(xc.perc_parceria_empreendedor) > 0) emp = Number(xc.perc_parceria_empreendedor); } catch (e) { /* sem parceria: 100% */ }
    if (!(ml > 0)) return { p: null, fonte: "Moura Leite sem % em Percentuais dos empreendimentos" };
    let p = Math.min(1, (ml * 100) / emp); if (p > 0.9999) p = 1;
    return { p, fonte: `Moura Leite ${this.txtPct(ml)} do projeto em Percentuais dos empreendimentos, ${this.txtPct(emp / 100)} do empreendedor na viabilidade` };
  },
  docDoItem(item) { const VA = window.OrionViabilidadesApp; return item && item.tipo === "viabilidade" ? ((VA && VA.lista) || []).find((d) => "v-" + d._id === item.id) || null : null; },
  /** Motivo de o produto não ter visão MLDU ("" quando tem). */
  semMldu(item) {
    if (item && item.tipo === "viabilidade") { const d = this.docDoItem(item), x = d ? this.pctMlduDoc(d) : { p: null, fonte: "viabilidade não encontrada" }; return x.p == null ? x.fonte : ""; }
    const f = ((item && item.membros) || []).map((m) => this.pctMlduCc(m.cc)).find((x) => x.p == null);
    return f ? f.fonte : "";
  },
  /** Texto curto com o % usado na visão MLDU e de onde ele vem. */
  textoMldu(item) {
    const sem = this.semMldu(item);
    if (sem) return `Sem a visão MLDU: ${sem}.`;
    const l = item.tipo === "viabilidade" ? [this.pctMlduDoc(this.docDoItem(item))] : item.membros.map((m) => this.pctMlduCc(m.cc));
    if (item.tipo === "viabilidade") return `MLDU = ${this.txtPct(l[0].p)} da parte do empreendedor (${l[0].fonte}).`;
    return `MLDU = parte do empreendedor × % da Moura Leite na empresa de cada centro (${[...new Set(l.map((x) => x.fonte))].join("; ")}).`;
  },
  /** Muda quando muda algum % usado na MLDU (entra na chave dos cálculos guardados na memória). */
  mlduSig() { const c = this.empresasCad(); return Object.keys(c).map((k) => (c[k] && c[k].percentual_mldu != null ? k + ":" + c[k].percentual_mldu : "")).join(",") + "|" + ((this._percMldu || {}).id || ""); },
  /** Percentuais dos empreendimentos vigentes no mês. Só leitura (não chama a sincronização com o Integra, que grava versão nova). */
  async garantirPercMldu() {
    const P = window.OrionPercentuais, A2 = window.OrionPercentuaisApp;
    if (!P || !A2) { this._percMlduErro = true; return; }
    try { await P.versoes(); const v = A2.versaoEm(A2.hojeYm()) || null, mudou = v && (!this._percMldu || this._percMldu.id !== v.id); this._percMldu = v; this._percMlduErro = !v; if (mudou) this.render(); }
    catch (e) { this._percMlduErro = true; }
  },
  /** Fluxo mensal da viabilidade na visão pedida: cons = 100%; emp = fluxo do empreendedor (null = sem parceria); p = % da MLDU no empreendedor. */
  fluxoVisao(cons, emp, visao, p) {
    const por = (l, fn) => l.map((c, i) => { const o = {}; Object.keys(c).forEach((k) => { o[k] = typeof c[k] === "number" ? fn(c[k], k, i) : c[k]; }); return o; });
    if (visao === "consolidado") return cons;
    if (visao === "empreendedor") return emp || cons;
    if (visao === "mldu") return p == null ? null : p === 1 ? emp || cons : por(emp || cons, (v, k) => (k === "Mes" ? v : v * p));
    return emp && emp.length === cons.length ? por(cons, (v, k, i) => v - (Number((emp[i] || {})[k]) || 0)) : null;
  },
  /** Regras da visão de parceria de um centro (as mesmas no Acompanhamento e na DFC de empreendimentos). */
  optsVisao(cc, visao) {
    const par = visao === "consolidado" ? null : this.parceriaDoCc(cc);
    // 10/12/2026: sem Parametrização de Parceiro, a fatia do parceiro vem do cadastro de Centros de Custo (% Terrenista);
    // a antiga coluna "Participação %" desta tela era o % do próprio centro (100 nas obras sem parceiro) e zerava o empreendedor
    const PPc = window.ParametrizacaoParceiroApp;
    const pCad = !par && PPc && typeof PPc.rateioParceiroDoCc === "function" ? Number(PPc.rateioParceiroDoCc(cc)) || 0 : 0;
    const p = par ? par.pct / 100 : pCad / 100;
    // sem parametrização no Integra, o Órion usava as regras da parceria por grupo; sem regra cadastrada, todas desligadas
    const regras = visao === "consolidado" ? null : {};
    const ml = visao === "mldu" ? Number(this.pctMlduCc(cc).p) || 0 : 1; // MLDU = parte do empreendedor × % da Moura Leite na empresa do centro
    const mult = visao === "empreendedor" || visao === "mldu" ? [(1 - p) * ml, ml] : visao === "parceiro" ? [p, 0] : [1, 1];
    return Object.assign({ regras, multApportioned: mult[0], multDefault: mult[1] }, par ? { rateada: par.rateada, vendasRateadas: par.vendasRateadas } : {});
  },
  linhasLista() {
    const C = this.C();
    const obras = (this.grupos || []).map((g) => {
      const acts = this.actsDe(g, "consolidado", true);
      return Object.assign({}, g, { kpis: acts ? C.kpisGrupo(acts, this.tmaDe(g.membros.map((m) => m.cc))) : null, lidoEm: this.cache[g.chave] ? this.cache[g.chave].em : null });
    });
    return (this.viabs || []).concat(obras);
  },

  /* ---------- tela ---------- */
  // 16/12/2026 (pedido do Marcelo): o detalhe só tem Empreendedor e Parceiro e abre em Empreendedor (sem parceria = 100% no empreendedor)
  abrir(id) { this.telaVV = false; this.aberto = id; this.visao = "empreendedor"; this.velAbertos = {}; this.render(); window.scrollTo(0, 0); if (typeof this.garantirParcerias === "function") Promise.resolve(this.garantirParcerias()).then(() => { if (this.aberto === id) this.render(); }).catch(() => {}); },
  voltar() { this.telaVV = false; this.aberto = null; this.render(); },
  async setVisao(v) { this.visao = v; if (v !== "consolidado") await this.garantirParcerias(); this.render(); },
  setFiltro(c, v) { this[c] = v; this.render(); },
  alternarAno(a) { this.velAbertos[a] = !this.velAbertos[a]; this.render(); },

  htmlLista() {
    const todas = this.linhasLista();
    const f = todas.filter((r) => (!this.filtroEmp.length || this.filtroEmp.indexOf(r.nome) >= 0) && (!this.filtroCat || r.categoria === this.filtroCat) && (!this.filtroStatus || r.status === this.filtroStatus));
    const k = (r) => r.kpis || {};
    const vgv = f.reduce((s, r) => s + (k(r).vgv_total || 0), 0), vend = f.reduce((s, r) => s + (k(r).vendas_acumuladas || 0), 0), lucro = f.reduce((s, r) => s + (k(r).lucro || 0), 0);
    const tirs = f.filter((r) => k(r).tir_anual != null);
    const tirMed = tirs.length ? tirs.reduce((s, r) => s + k(r).tir_anual, 0) / tirs.length : null;
    const pb = f.reduce((s, r) => s + (k(r).payback || 0), 0) / (f.length || 1), ex = f.reduce((s, r) => s + (k(r).exposicao_max_caixa || 0), 0);
    const card = (t, v, sub) => `<div style="border:1px solid #e2e8f0;border-radius:10px;padding:10px 14px;background:#fff;text-align:center"><div style="font-size:0.66rem;color:#64748b;text-transform:uppercase;font-weight:700">${t}</div><div style="font-size:1.15rem;font-weight:800;color:#0f172a">${v}</div>${sub ? `<div style="font-size:0.68rem;color:#64748b">${sub}</div>` : ""}</div>`;
    const opts = (lista, sel, todos) => `<option value="">${todos}</option>` + [...new Set(lista)].sort().map((x) => `<option ${x === sel ? "selected" : ""}>${this.esc(x)}</option>`).join("");
    const emps = [...new Set(todas.map((r) => r.nome).filter(Boolean))].sort();
    const filtroEmp = window.MlEmpresaFilter ? MlEmpresaFilter.html({ id: "oob-emp", label: "Empreendimentos", items: emps.map((n) => ({ id: n, label: n })), selectedIds: this.filtroEmp, open: this.filtroEmpAberto, query: this.filtroEmpBusca, emptyMeansAll: true }) : "";
    const linha = (rot, fn, cls) => `<tr><td style="font-weight:700;position:sticky;left:0;background:#fff;z-index:1">${rot}</td>${f.map((r) => `<td class="${cls || "is-right"}">${fn(r)}</td>`).join("")}</tr>`;
    const semCalc = (r) => (r.tipo === "obra" && !r.kpis ? `<span style="color:#92400e">clique em Atualizar</span>` : null);
    const tab = f.length ? `<div class="cc-scroll" style="max-height:72vh"><table class="cc-table or-larga"><thead><tr><th style="min-width:200px">Indicadores</th>${f.map((r) => `<th class="is-center" style="min-width:160px;white-space:normal;cursor:pointer" onclick="OrionObrasApp.abrir('${this.esc(r.id)}')">${this.esc(r.nome)}<div style="font-weight:400;font-size:0.62rem">${r.tipo === "obra" ? `obra · ${r.membros.length} centro(s)${r.lidoEm ? " · " + new Date(r.lidoEm).toLocaleDateString("pt-BR") : ""}` : "viabilidade"}</div></th>`).join("")}</tr></thead><tbody>
        ${linha("Categoria", (r) => this.esc(r.categoria), "is-center")}${linha("Status", (r) => this.esc(r.status), "is-center")}${linha("Cidade", (r) => this.esc(r.cidade), "is-center")}
        ${linha("VGV Total", (r) => semCalc(r) || this.R$(k(r).vgv_total))}${linha("Vendas Acumuladas", (r) => semCalc(r) || `${this.R$(k(r).vendas_acumuladas)}<div style="font-size:0.65rem;color:#64748b">${this.P(k(r).perc_vendido)} vendido</div>`)}
        ${linha("Lucro Operacional", (r) => semCalc(r) || this.R$(k(r).lucro))}${linha("TIR (a.a.)", (r) => semCalc(r) || this.P(k(r).tir_anual))}${linha("MTIR (a.a.)", (r) => semCalc(r) || this.P(k(r).mtir_anual))}
        ${linha("Payback (Meses)", (r) => semCalc(r) || (k(r).sem_exposicao ? "Sem exposição" : this.N(k(r).payback)))}${linha("Exp. Máx de Caixa", (r) => semCalc(r) || this.R$(k(r).exposicao_max_caixa))}${linha("Exposição / VGV", (r) => semCalc(r) || this.P(k(r).exposicao_caixa_vgv))}
        </tbody></table></div>` : `<div style="padding:30px;text-align:center;color:#64748b">${(this.obras || []).length ? "Nenhum empreendimento neste filtro." : "Nenhuma obra acompanhada. Faça a carga do Órion (parte 5: obras do acompanhamento)."}</div>`;
    return `<div style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:10px;margin-bottom:12px">
        ${card("Empreendimentos", f.length)}${card("VGV Total", this.R$(vgv))}${card("Vendas (Acum.)", this.R$(vend), this.P(vgv > 0 ? (vend / vgv) * 100 : 0) + " vendido")}${card("Lucro (Acum.)", this.R$(lucro))}
        ${card("TIR Média Anual", this.P(tirMed))}${card("Payback Médio", this.N(pb) + " meses")}${card("Exp. Máx Caixa", this.R$(ex))}</div>
      <div style="display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;margin-bottom:10px">
        <div style="min-width:280px">${filtroEmp}</div>
        <div><label class="ml-emp-filter-label">Categoria</label><select class="idx-select" style="height:40px;min-width:180px" onchange="OrionObrasApp.setFiltro('filtroCat', this.value)">${opts(todas.map((r) => r.categoria), this.filtroCat, "Todas categorias")}</select></div>
        <div><label class="ml-emp-filter-label">Status</label><select class="idx-select" style="height:40px;min-width:180px" onchange="OrionObrasApp.setFiltro('filtroStatus', this.value)">${opts(todas.map((r) => r.status), this.filtroStatus, "Todos status")}</select></div>
        ${this.podeEditar() ? `<button type="button" class="btn btn-secondary" style="height:40px;margin-left:auto" onclick="OrionObrasApp.abrirEditor()">Obras acompanhadas</button>` : ""}
        <button type="button" class="btn btn-primary" style="height:40px;${this.podeEditar() ? "" : "margin-left:auto"}" ${this.carregando ? "disabled" : ""} onclick="OrionObrasApp.atualizar()">Atualizar todos com o Sienge</button></div>
      <div style="font-size:0.7rem;color:#64748b;margin-bottom:8px">Mesmo cálculo do Órion: realizado (caixa e bancos, visão DFC) + a realizar (contas a receber e a pagar em aberto, inclusive vencidas) + projeção do estoque. Obras = centros de custo marcados no Órion para o painel, somando os da mesma obra (ex.: obra e parceria). Viabilidades aprovadas aparecem com os números da viabilidade. Clique no nome para abrir o detalhe.</div>
      ${tab}`;
  },

  htmlDetalhe() {
    const C = this.C();
    const item = this.linhasLista().find((r) => r.id === this.aberto);
    if (!item) return `<div style="padding:20px">Empreendimento não encontrado. <button type="button" class="btn btn-secondary" onclick="OrionObrasApp.voltar()">Voltar</button></div>`;
    const seletor = `<div style="display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;margin-bottom:12px">
        <div><label class="ml-emp-filter-label">Selecione o empreendimento</label><select class="idx-select" style="height:40px;min-width:320px" onchange="OrionObrasApp.abrir(this.value)">${this.linhasLista().map((r) => `<option value="${this.esc(r.id)}" ${r.id === item.id ? "selected" : ""}>${this.esc(r.nome)}</option>`).join("")}</select></div>
        ${item.tipo === "obra" ? `<div><label class="ml-emp-filter-label">Visão de parceria</label><div style="display:flex;gap:4px">${[["consolidado", "Consolidado"], ["empreendedor", "Empreendedor"], ["parceiro", "Parceiro"]].map(([k, t]) => `<button type="button" class="btn ${this.visao === k ? "btn-primary" : "btn-secondary"}" style="height:40px" onclick="OrionObrasApp.setVisao('${k}')">${t}</button>`).join("")}</div></div>
          <button type="button" class="btn btn-secondary" style="height:40px" ${this.carregando ? "disabled" : ""} onclick="OrionObrasApp.atualizar('${this.esc(item.id)}')">Atualizar com o Sienge</button>` : ""}
        <button type="button" class="btn btn-secondary" style="height:40px;margin-left:auto" onclick="OrionObrasApp.voltar()">Voltar à lista</button></div>`;
    if (item.tipo !== "obra") return seletor + `<div style="padding:14px;border:1px solid #e2e8f0;border-radius:8px;font-size:0.85rem">Viabilidade aprovada ainda sem obra acompanhada: os números são os da viabilidade (VGV ${this.R$(item.kpis.vgv_total)}, lucro ${this.R$(item.kpis.lucro)}, TIR ${this.P(item.kpis.tir_anual)}). Abra em Viabilidade › Viabilidades para o detalhe.</div>`;
    const acts = this.actsDe(item, this.visao, false);
    if (!acts) return seletor + `<div style="padding:20px;text-align:center;color:#64748b">Este empreendimento ainda não foi lido do Sienge. Clique em <b>Atualizar com o Sienge</b> (lê vendas, realizado e contas em aberto de ${item.membros.map((m) => m.cc).join(", ")}).</div>`;
    const d = C.detalheGrupo(acts, this.tmaDe(item.membros.map((m) => m.cc)));
    const card = (t, v) => `<div style="border:1px solid #e2e8f0;border-radius:10px;padding:10px;background:#fff;text-align:center"><div style="font-size:0.64rem;color:#64748b;text-transform:uppercase;font-weight:700">${t}</div><div style="font-size:1.05rem;font-weight:800;color:#0f172a">${v}</div></div>`;
    const cards = `<div style="display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;margin-bottom:10px">
        ${card("VGV Total", this.R$(d.vgv_total))}${card("Vendas acumuladas", this.R$(d.vendas_acumuladas) + ` <span style="font-size:0.7rem;color:#64748b">(${this.P(d.perc_vendido)})</span>`)}${card("VGV em estoque", this.R$(d.vgv_estoque) + ` <span style="font-size:0.7rem;color:#64748b">(${d.estoque_unidades} un.)</span>`)}${card("Lucro líq. operacional", this.R$(d.lucro_liq_operacional))}${card("Distrato / venda", this.P(d.distrato_venda))}</div>
      <div style="display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;margin-bottom:14px">
        ${card("TIR Mensal", this.P(d.tir_mensal))}${card("TIR Anual", this.P(d.tir_anual))}${card("MTIR Mensal", this.P(d.mtir_mensal))}${card("MTIR Anual", this.P(d.mtir_anual))}${card("Rentabilidade do Investimento", d.rent_inv == null ? "—" : this.P(d.rent_inv))}
        ${card("Exposição Máxima de Caixa", this.R$(d.exposicao_maxima))}${card("Período (Exposição)", d.periodo_exposicao + "º mês")}${card("Payback", d.sem_exposicao ? "Sem exposição" : (d.payback || 0) + "º mês")}${card("Vida", d.vida + " meses")}${card("Exposição de Caixa / VGV", this.P(d.exposicao_caixa_vgv))}</div>`;
    const dre = `<div class="cc-scroll"><table class="cc-table"><colgroup><col><col style="width:170px"></colgroup><thead><tr><th>DRE</th><th class="is-right">R$</th></tr></thead><tbody>${d.dre.map((r) => `<tr><td style="${r.indent ? "padding-left:22px;color:#475569" : ""}${r.bold ? "font-weight:800" : ""}">${this.esc(r.item)}</td><td class="is-right" style="${r.bold ? "font-weight:800;" : ""}${typeof r.valor === "number" && r.valor < 0 ? "color:#b91c1c" : ""}">${r.is_percentage ? this.esc(String(r.valor).replace(".", ",")) : this.R$(r.valor)}</td></tr>`).join("")}</tbody></table></div>`;
    const pv = d.planos_vendas || { curto_longo: [], distribuicao: [] };
    const planos = `<div style="border:1px solid #e2e8f0;border-radius:8px;padding:10px">
        <div style="display:flex;gap:14px;margin-bottom:8px">${pv.curto_longo.map((x, i) => `<div style="flex:1;text-align:center;border-radius:8px;padding:8px;background:${i ? "#f1f5f9" : "#e7f6ee"}"><div style="font-size:0.7rem;color:#475569">${this.esc(x.name)}</div><div style="font-size:1.2rem;font-weight:800;color:${i ? "#64748b" : "#0F5B30"}">${String(x.value).replace(".", ",")}%</div></div>`).join("")}</div>
        ${pv.distribuicao.map((x) => { const v = x.curto || x.longo; return `<div style="display:flex;align-items:center;gap:8px;font-size:0.72rem;margin:3px 0"><div style="width:80px">${this.esc(x.name)}</div><div style="flex:1;background:#f1f5f9;border-radius:3px"><div style="height:10px;width:${Math.min(100, v)}%;background:${x.curto ? "#0F5B30" : "#94a3b8"};border-radius:3px"></div></div><div style="width:50px;text-align:right">${String(v).replace(".", ",")}%</div></div>`; }).join("")}
        <div style="font-size:0.66rem;color:#64748b;margin-top:4px">Curto = até 48 parcelas. Percentual do VGV dos contratos (vendas e distratos) por número de parcelas.</div></div>`;
    let vel = "";
    d.velocidade_vendas.forEach((a) => {
      const ab = !!this.velAbertos[a.ano];
      vel += `<tr style="cursor:pointer;font-weight:700;background:#f8fafc" onclick="OrionObrasApp.alternarAno('${a.ano}')"><td>${ab ? "▾" : "▸"} ${a.ano}</td><td class="is-center">${a.vendas}</td><td class="is-center">${a.distratos}</td><td class="is-center">${a.saldo}</td><td class="is-center">${String(a.perc).replace(".", ",")}%</td><td class="is-center">${String(a.vel).replace(".", ",")}%</td></tr>`;
      if (ab) a.meses.forEach((m) => { vel += `<tr><td style="padding-left:24px">${m.mes.slice(5)}/${m.mes.slice(0, 4)}</td><td class="is-center">${m.vendas}</td><td class="is-center">${m.distratos}</td><td class="is-center">${m.saldo}</td><td class="is-center">${String(m.perc).replace(".", ",")}%</td><td class="is-center">${String(m.vel).replace(".", ",")}%</td></tr>`; });
    });
    const velT = `<div class="cc-scroll" style="max-height:420px"><table class="cc-table"><thead><tr><th>Ano / mês</th><th class="is-center">Vendas</th><th class="is-center">Distratos</th><th class="is-center">Saldo</th><th class="is-center">%</th><th class="is-center">Velocidade</th></tr></thead>
        <tbody>${vel || `<tr><td colspan="6" style="text-align:center;padding:14px">Sem vendas.</td></tr>`}<tr class="oob-total"><td>Total</td><td class="is-center">${d.total_sold}</td><td class="is-center">${d.total_returned}</td><td class="is-center">${d.total_balance}</td><td class="is-center">100%</td><td class="is-center">${d.total_units ? String(Math.round((d.total_sold / d.total_units) * 10000) / 100).replace(".", ",") : 0}%</td></tr></tbody></table></div>
        <div style="font-size:0.66rem;color:#64748b">Velocidade = vendas do período ÷ total de unidades (${d.total_units}).</div>`;
    const cols = [["Entradas", "Entradas"], ["Devolucao_Distratos", "Dev. Distrato"], ["Tributos", "Tributos"], ["Terreno", "Terreno"], ["Obras", "Obras"], ["Projetos", "Projetos"], ["Marketing", "MKT"], ["Comercial", "Comercial"], ["Administrativas", "Admin"], ["Total_Saidas", "Total Saídas (T)"], ["Saldo_Mes", "Saldo"], ["Saldo_Acumulado", "Saldo acumulado"]];
    const tot = {}; cols.forEach(([k]) => { tot[k] = d.fluxo_caixa.reduce((s, r) => s + (r[k] || 0), 0); });
    const fluxo = `<div class="cc-scroll" style="max-height:60vh"><table class="cc-table or-larga"><thead><tr><th>Ano</th>${cols.map(([, t]) => `<th class="is-right">${t}</th>`).join("")}</tr></thead>
        <tbody>${d.fluxo_caixa.map((r) => `<tr style="${r.is_forecast ? "color:#64748b;font-style:italic" : ""}"><td>${this.esc(r.Ano)}${r.is_forecast ? " (previsto)" : ""}</td>${cols.map(([k]) => `<td class="is-right">${this.R$(r[k] || 0)}</td>`).join("")}</tr>`).join("")}
        <tr class="oob-total"><td>TOTAL</td>${cols.map(([k]) => `<td class="is-right">${k === "Saldo_Acumulado" ? "" : this.R$(tot[k])}</td>`).join("")}</tr></tbody></table></div>
        <div style="font-size:0.66rem;color:#64748b">Anos com realizado somam realizado + a realizar; "(previsto)" = só a realizar (contas em aberto e projeção do estoque).</div>`;
    const cache = this.cache[item.chave];
    return seletor + `<div style="font-size:0.72rem;color:#64748b;margin-bottom:8px">${this.esc(item.nome)} · ${this.esc(item.cidade)} · ${this.esc(item.status)} · centros ${item.membros.map((m) => this.esc(m.cc)).join(", ")} · lido do Sienge em ${new Date(cache.em).toLocaleString("pt-BR")}${cache.por ? " por " + this.esc(cache.por) : ""}${this.visao !== "consolidado" ? " · visão " + this.visao + ": " + this.esc(item.membros.map((m) => { const par = this.parceriaDoCc(m.cc); return par ? `${m.cc} parceiro ${String(par.pct).replace(".", ",")}% (Parametrização de Parceiro${par.nome ? " " + par.nome : ""})` : null; }).filter(Boolean).join("; ") || "sem Parametrização de Parceiro para estes centros (usa a participação do Órion)") : ""}</div>
      ${cards}
      <div style="display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:14px">
        <div><div style="font-weight:700;color:#334155;margin-bottom:6px">DRE</div>${dre}</div>
        <div><div style="font-weight:700;color:#334155;margin-bottom:6px">Planos contratados</div>${planos}
          <div style="font-weight:700;color:#334155;margin:12px 0 6px">Velocidade de vendas</div>${velT}</div></div>
      <div style="font-weight:700;color:#334155;margin:14px 0 6px">Fluxo de caixa</div>${fluxo}`;
  },

  /* ---------- fase da obra: vem do Acompanhamento de obra da Engenharia (09/12/2026, pedido do Marcelo) ----------
     Obra no Acompanhamento de obra sem "TVO ENTREGUE" (botão no Custo da obra) = Em Andamento; com o TVO entregue até hoje
     ou fora do Acompanhamento de obra = Encerrado. A fase gravada em acompanhamento_obras não é mais usada (só se a
     leitura da Engenharia falhar). */
  async lerTvo() {
    this._tvo = null; this._tvoErro = "";
    try {
      const T = window.TvoEntregue;
      if (!T || typeof T.carregar !== "function") throw new Error("leitura do Acompanhamento de obra indisponível");
      const linhas = await T.carregar();
      if (!Array.isArray(linhas) || !linhas.length) throw new Error("Acompanhamento de obra vazio ou não lido");
      this._tvo = new Map(linhas.map((l) => [String((l && l.id) || "").trim(), l]));
    } catch (e) { this._tvoErro = e.message || String(e); }
  },
  faseDaObra(membros, main) {
    if (!this._tvo) {
      const f = ["Encerrado", "Concluído"].indexOf(main && main.fase) >= 0 ? "Encerrado" : "Em Andamento";
      return { fase: f, motivo: "fase gravada (Acompanhamento de obra não lido: " + (this._tvoErro || "") + ")" };
    }
    const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    const nas = (membros || []).map((m) => this._tvo.get(String(m.cc))).filter(Boolean);
    if (!nas.length) return { fase: "Encerrado", motivo: "fora do Acompanhamento de obra" };
    const tvo = (l) => { const t = String(l.tvoEntregue || "").slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : ""; };
    const aberta = nas.find((l) => !tvo(l) || tvo(l) > hoje);
    if (aberta) return { fase: "Em Andamento", motivo: tvo(aberta) ? "TVO entregue em " + tvo(aberta).split("-").reverse().join("/") + " (data futura)" : "no Acompanhamento de obra, sem TVO entregue" };
    const d = nas.map(tvo).sort().pop();
    return { fase: "Encerrado", motivo: "TVO entregue " + d.split("-").reverse().join("/") };
  },
  /** Fase de um centro de custo no editor: a da obra (grupo) em que ele está. */
  faseDoCc(cc) {
    const g = (this.grupos || []).find((x) => (x.membros || []).some((m) => m.cc === cc));
    if (g) return { fase: g.categoria, motivo: g.fase_motivo || "" };
    return this.faseDaObra([{ cc }], null);
  },

  /* ---------- 10/12/2026: centro de loteamento novo entra sozinho (pedido do Marcelo: evitar esquecimento) ----------
     Centro com tipo Loteamento Aberto ou Fechado no cadastro de Centros de Custo que ainda não está na lista entra marcado.
     Quem já está na lista (inclusive desmarcado) não muda. Grava só quando um administrador abre a tela. */
  async incluirLoteamentosNovos() {
    const PP = window.ParametrizacaoParceiroApp;
    const mapa = PP && typeof PP.mapaCustomCc === "function" ? PP.mapaCustomCc() || {} : {};
    const ccs = (window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || [];
    if (!ccs.length || !Object.keys(mapa).length) return;
    const na = new Set((this.obras || []).map((o) => String(o.cc)));
    const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    const novos = [];
    ccs.forEach((c) => {
      const id = String(c.id);
      if (na.has(id) || !/^Loteamento (Aberto|Fechado)$/.test(String((mapa[id] || {}).tipo_cc || ""))) return;
      na.add(id);
      novos.push({ cc: id, nome: c.name || c.nome || "", acompanhar: true, fase: "Em Andamento", cidade: "", participacao: 0, participacao_rateio: 0, parceria_orion: null, terreno: null, rateio: [], incluido_auto: hoje });
    });
    if (!novos.length) return;
    this.obras = this.obras.concat(novos);
    if (!this.podeEditar()) return;
    try {
      const v = await window.OrionStore.gravar("acompanhamento_obras", this.obras, this.obrasVersao);
      if (typeof v === "number") this.obrasVersao = v;
    } catch (e) { /* outra pessoa gravou agora: entra de novo na próxima abertura */ }
  },
  /** Centros que entraram sozinhos nos últimos 60 dias (aviso no editor). */
  incluidosAuto() {
    const lim = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
    return (this.obras || []).filter((o) => o.incluido_auto && o.incluido_auto >= lim);
  },

  htmlAvisosObras() {
    const auto = this.incluidosAuto();
    const dt = (d) => String(d).split("-").reverse().join("/");
    const a = auto.length ? `<div style="padding:8px 12px;border:1px solid #bbf7d0;background:#f0fdf4;color:#105436;border-radius:8px;margin-bottom:8px;font-size:0.8rem"><b>Entraram sozinhas (loteamento novo no cadastro de Centros de Custo):</b> ${auto.map((o) => `${this.esc(o.cc)} ${this.esc(o.nome)} <span style="color:#64748b">(${dt(o.incluido_auto)})</span>`).join(" · ")}. Para tirar do painel, desmarque e salve.</div>` : "";
    return a;
  },

  /* ---------- edição das obras acompanhadas (Órion: Apoio › Centro de Custo) ---------- */
  podeEditar() { return typeof window.isCrmSuperAdmin === "function" && window.isCrmSuperAdmin(); },
  novoEditor() { return { itens: JSON.parse(JSON.stringify(this.obras || [])), busca: "", soAcomp: true, erro: "" }; },
  abrirEditor() { this.editor = this.novoEditor(); this.render(); },
  /* Em Viabilidade › Configurações › Obras acompanhadas (modoConfig) a tela é só o editor: Cancelar descarta e reabre. */
  fecharEditor() { this.editor = this.modoConfig ? this.novoEditor() : null; this.render(); },
  garantirEditorConfig() { if (this.modoConfig && !this.editor && this.grupos && !this.carregando && this.podeEditar()) this.editor = this.novoEditor(); },
  edSet(cc, campo, v) {
    const e = this.editor; if (!e) return;
    const it = e.itens.find((x) => x.cc === cc); if (!it) return;
    if (campo === "acompanhar") it.acompanhar = !!v;
    else {
      const t = it.terreno || (it.terreno = { valor: 0, curva: null, inicio: null });
      if (campo === "terreno_valor") t.valor = Number(String(v).replace(/\./g, "").replace(",", ".")) || 0;
      if (campo === "terreno_inicio") t.inicio = /^\d{4}-\d{2}$/.test(v) ? v : null;
      if (campo === "terreno_curva") { const c = (this._curvas || []).find((x) => String(x.nome) === String(v)); t.curva = c ? c.meses.map(Number) : null; t.curva_nome = c ? c.nome : ""; }
      if (!(t.valor > 0)) it.terreno = t.valor > 0 ? t : (t.curva || t.inicio ? t : null);
    }
  },
  edBusca(v) { this.editor.busca = v; this.render(); const i = document.getElementById("oob-ed-busca"); if (i) { i.focus(); i.setSelectionRange(v.length, v.length); } },
  edIncluir() {
    const e = this.editor, el = document.getElementById("oob-ed-novo");
    const cc = String((el && el.value) || "").split(" - ")[0].replace(/\D/g, "");
    if (!cc) return;
    if (e.itens.some((x) => x.cc === cc)) { const x = e.itens.find((y) => y.cc === cc); x.acompanhar = true; return this.render(); }
    const l = (window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || [];
    const c = l.find((x) => String(x.id) === cc);
    e.novoCc = "";
    e.itens.push({ cc, nome: c ? c.name || c.nome || "" : "", acompanhar: true, fase: "Em Andamento", cidade: "", participacao: 0, participacao_rateio: 0, parceria_orion: null, terreno: null, rateio: [] });
    this.render();
  },
  async edSalvar() {
    const e = this.editor; if (!e) return;
    try {
      const nova = await window.OrionStore.gravar("acompanhamento_obras", e.itens.map((x) => Object.assign({}, x, { terreno: x.terreno && (x.terreno.valor > 0) ? x.terreno : null })), this.obrasVersao);
      this.editor = null; this.grupos = null; this.aviso = "Obras acompanhadas salvas.";
      await this.carregarBase();
      this.obrasVersao = typeof nova === "number" ? nova : this.obrasVersao;
    } catch (err) { e.erro = err.conflito ? "Outra pessoa alterou as obras agora há pouco. Feche e abra de novo." : (err.message || String(err)); this.render(); }
  },
  htmlEditor() {
    const e = this.editor;
    const q = e.busca.trim().toLowerCase();
    const lista = e.itens.filter((x) => (!e.soAcomp || x.acompanhar) && (!q || `${x.cc} ${x.nome}`.toLowerCase().indexOf(q) >= 0)).sort((a, b) => a.cc.localeCompare(b.cc, "pt-BR", { numeric: true }));
    // 16/12/2026 (pedido do Marcelo): no terreno da obra só a curva de terreno (Premissas › Curvas, código 10, "Curva terreno"), para o
    // usuário não escolher uma curva de vendas ou de obra; a curva que a obra já tiver gravada continua aparecendo
    const curvaTerreno = (this._curvas || []).filter((c) => Number(c.orion_id) === this.CURVA_TERRENO_ID).map((c) => c.nome);
    const ccs = ((window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || []).map((c) => `<option value="${this.esc(c.id + " - " + (c.name || c.nome || ""))}">`).join("");
    const linhas = lista.map((x) => { const t = x.terreno || {}; const k = this.esc(x.cc); const fs = this.faseDoCc(x.cc); return `<tr>
        <td class="is-center"><input type="checkbox" ${x.acompanhar ? "checked" : ""} onchange="OrionObrasApp.edSet('${k}', 'acompanhar', this.checked)"></td>
        <td><b>${k}</b> ${this.esc(x.nome)}</td>
        <td title="${this.esc(fs.motivo)}">${this.badge(fs.fase)}</td>
        <td><input class="idx-select" style="height:30px;width:100%;text-align:right" value="${t.valor ? Number(t.valor).toLocaleString("pt-BR") : ""}" placeholder="0,00" onchange="OrionObrasApp.edSet('${k}', 'terreno_valor', this.value)"></td>
        <td><select class="idx-select" style="height:30px;width:100%" onchange="OrionObrasApp.edSet('${k}', 'terreno_curva', this.value)"><option value="">À vista (sem curva)</option>${curvaTerreno.concat(t.curva_nome && curvaTerreno.indexOf(t.curva_nome) < 0 ? [t.curva_nome] : []).map((n) => `<option ${t.curva_nome === n ? "selected" : ""}>${this.esc(n)}</option>`).join("")}${t.curva && !t.curva_nome ? `<option selected value="">curva do Órion (${t.curva.length} meses)</option>` : ""}</select></td>
        <td><input type="month" class="idx-select" style="height:30px;width:100%" value="${this.esc(t.inicio || "")}" onchange="OrionObrasApp.edSet('${k}', 'terreno_inicio', this.value)"></td></tr>`; }).join("");
    // 16/12/2026 (pedido do Marcelo): Voltar para o Acompanhamento (descarta o que não foi salvo, como o Cancelar); na tela de
    // Configurações (modoConfig) o editor é a própria tela e não há para onde voltar
    const voltar = this.modoConfig ? "" : `<button type="button" class="btn btn-outline" style="height:34px;margin-bottom:8px" onclick="OrionObrasApp.fecharEditor()">‹ Voltar</button>`;
    return `${voltar}<div style="display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;margin-bottom:10px">
        <div><div style="font-weight:800;color:#105436">Obras do acompanhamento</div><div style="font-size:0.72rem;color:#64748b">Como no Órion (Apoio › Centro de Custo): marque os centros de custo que entram no painel e o custo de terreno informado com a curva e o mês de início do pagamento. A fase vem da Engenharia: obra no Acompanhamento de obra sem TVO entregue (botão no Custo da obra) está Em Andamento; com o TVO entregue ou fora do Acompanhamento de obra, Encerrado. Passe o mouse na fase para ver o motivo. O percentual do parceiro vem do cadastro (Financeiro › Centros de Custo e Parametrização de Parceiro). Centro de loteamento novo no cadastro entra sozinho na lista.${this._tvoErro ? ` <b style="color:#b91c1c">Acompanhamento de obra não lido (${this.esc(this._tvoErro)}): vale a fase gravada.</b>` : ""}</div></div>
        <div style="margin-left:auto"><label class="ml-emp-filter-label">Buscar</label><input id="oob-ed-busca" class="idx-select" style="height:40px;width:220px" value="${this.esc(e.busca)}" placeholder="código ou nome" oninput="OrionObrasApp.edBusca(this.value)"></div>
        <label style="display:flex;gap:6px;align-items:center;height:40px;font-size:0.8rem"><input type="checkbox" ${e.soAcomp ? "checked" : ""} onchange="OrionObrasApp.editor.soAcomp=this.checked;OrionObrasApp.render()"> só os acompanhados</label>
        ${window.MlSelectUnico
          ? `<div>${MlSelectUnico.html({ id: "oob-ed-novo-sel", label: "Incluir centro de custo", items: ((window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || []).map((c) => ({ id: String(c.id), label: c.name || c.nome || "" })), selectedId: e.novoCc || "", largura: "300px", placeholder: "código ou nome" })}<input type="hidden" id="oob-ed-novo" value="${this.esc(e.novoCc || "")}"></div>`
          : `<div><label class="ml-emp-filter-label">Incluir centro de custo</label><input id="oob-ed-novo" list="oob-ed-ccs" class="idx-select" style="height:40px;width:260px" placeholder="código ou nome"><datalist id="oob-ed-ccs">${ccs}</datalist></div>`}
        <button type="button" class="btn btn-secondary" style="height:40px" onclick="OrionObrasApp.edIncluir()">Incluir</button>
        <button type="button" class="btn btn-secondary" style="height:40px" onclick="OrionObrasApp.fecharEditor()">Cancelar</button>
        <button type="button" class="btn btn-primary" style="height:40px" onclick="OrionObrasApp.edSalvar()">Salvar</button></div>
      ${this.htmlAvisosObras()}
      ${e.erro ? `<div style="padding:8px 12px;border:1px solid #fecaca;background:#fef2f2;color:#991b1b;border-radius:8px;margin-bottom:8px">${this.esc(e.erro)}</div>` : ""}
      <div class="cc-scroll" style="max-height:66vh"><table class="cc-table"><colgroup><col style="width:70px"><col><col style="width:140px"><col style="width:140px"><col style="width:220px"><col style="width:150px"></colgroup>
        <thead><tr><th class="is-center">No painel</th><th>Centro de custo</th><th>Fase</th><th class="is-right">Terreno (R$)</th><th>Curva do terreno</th><th>Início</th></tr></thead>
        <tbody>${linhas || `<tr><td colspan="6" style="text-align:center;padding:16px">Nenhum centro de custo neste filtro.</td></tr>`}</tbody></table></div>`;
  },

  render() {
    if (window.OrionObrasDfcApp && document.getElementById("orion-obras-dfc-root") && document.getElementById("orion-obras-dfc-root").offsetParent) { try { OrionObrasDfcApp.render(); } catch (e) { /* tela da DFC */ } }
    const root = this.root();
    if (!root) return;
    this.garantirEditorConfig();
    if (!this.C()) { root.innerHTML = `<div style="padding:12px;color:#991b1b">Arquivo de cálculo não carregou. Recarregue a página.</div>`; return; }
    if (!document.getElementById("oob-estilos")) { const st = document.createElement("style"); st.id = "oob-estilos"; st.textContent = ".cc-table tr.oob-total td { background:#105436 !important; color:#fff !important; font-weight:800; }"; document.head.appendChild(st); }
    root.innerHTML = `${this.erro ? `<div style="padding:10px 14px;border:1px solid #fecaca;background:#fef2f2;color:#991b1b;border-radius:8px;margin-bottom:12px">${this.esc(this.erro)}</div>` : ""}
      ${this.aviso ? `<div style="padding:10px 14px;border:1px solid #bbf7d0;background:#f0fdf4;color:#105436;border-radius:8px;margin-bottom:12px">${this.esc(this.aviso)}</div>` : ""}
      ${this.carregando ? `<div style="text-align:center;padding:16px;color:#64748b;"><div class="spinner" style="margin:0 auto 10px;"></div>${this.esc(this.passo || "Aguarde…")}</div>` : ""}
      ${this.editor ? this.htmlEditor() : this.grupos ? (this.aberto ? this.htmlDetalhe() : this.htmlLista()) : ""}`;
    if (this.editor && window.MlSelectUnico && document.getElementById("oob-ed-novo-sel")) {
      if (window.lucide) window.lucide.createIcons();
      MlSelectUnico.bind("oob-ed-novo-sel", { onSelect: (id) => { if (this.editor) this.editor.novoCc = String(id || ""); const h = document.getElementById("oob-ed-novo"); if (h) h.value = String(id || ""); } });
    }
    if (!this.editor && !this.aberto && this.grupos && window.MlEmpresaFilter && document.getElementById("oob-emp")) {
      const nomes = [...new Set(this.linhasLista().map((r) => r.nome))];
      MlEmpresaFilter.bind("oob-emp", {
        toggleOpen: () => { this.filtroEmpAberto = !this.filtroEmpAberto; this.render(); },
        close: () => { if (this.filtroEmpAberto) { this.filtroEmpAberto = false; setTimeout(() => this.render(), 0); } },
        setQuery: (q) => { this.filtroEmpBusca = q; this.render(); },
        toggleId: (id, on) => { const s = new Set(this.filtroEmp); if (on) s.add(id); else s.delete(id); this.filtroEmp = [...s]; this.render(); },
        selectAll: () => { this.filtroEmp = nomes; this.render(); },
        selectNone: () => { this.filtroEmp = []; this.render(); }
      });
    }
  }
};
window.OrionObrasApp = OrionObrasApp;
