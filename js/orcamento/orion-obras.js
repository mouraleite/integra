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
  obras: null, grupos: null, viabs: null, cache: {}, aberto: null, visao: "consolidado",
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
      this.montarSugestoesViab(vivos, escolhidas, nomeFamilia, ligados);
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
      this.passo = "Lendo o RAO das obras (Engenharia › Custo da obra)…"; this.render();
      await this.carregarRao();
      this.passo = "Lendo a Parametrização de Parceiro…"; this.render();
      await this.garantirParcerias();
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
    const cronograma = await pCron;
    const doc = { chave: g.chave, nome: g.nome, em: new Date().toISOString(), por: (window.OrionStore && OrionStore.usuario()) || "", centros, cronograma };
    await fc.setDoc(fc.doc(window.OrionBanco.db, "orion_acompanhamento_cache", this.chaveDoc(g.chave)), JSON.parse(JSON.stringify(doc)));
    this.cache[g.chave] = doc;
  },
  /**
   * Cronograma de desembolso da obra (Órion: tracking_engineering): orçamento da obra no Sienge (building-cost-estimations),
   * planilha a planilha, com o % previsto de cada tarefa por mês (building-projects/…/tasks). Um orçamento por obra:
   * tenta o código da obra + "00" e depois os centros. Obra encerrada não tem cronograma. Só leitura.
   * Devolve { building, meses: { "AAAA-MM": { "04.03": R$ } }, total, lidoEm } ou { erro }.
   */
  async lerCronograma(g) {
    const C = this.C();
    if (g.categoria === "Encerrado") return { meses: {}, total: 0, lidoEm: new Date().toISOString(), nota: "Obra encerrada: sem cronograma." };
    const cand = [...new Set(g.membros.map((m) => m.cc.slice(0, -2) + "00").concat(g.membros.map((m) => m.cc)))];
    let semPermissao = false;
    for (const b of cand) {
      let sheets;
      try { sheets = await window.siengeFetchWithRetry(`/building-cost-estimations/${encodeURIComponent(b)}/sheets?limit=50&offset=0`, 1); }
      catch (e) { if (Number(e && e.status) === 403) semPermissao = true; continue; }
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
    for (const g of alvo) { try { await this.atualizarGrupo(g, !!completo); } catch (e) { falhas.push(`${g.nome}: ${e.message || e}`); } }
    this.carregando = false; this.passo = "";
    if (falhas.length) this.erro = "Não consegui ler do Sienge: " + falhas.join(" · ");
    else this.aviso = alvo.length === 1 ? `${alvo[0].nome} atualizado com o Sienge.` : `${alvo.length} empreendimentos atualizados com o Sienge.`;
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
  /* ---------- 08/12/2026: custo da obra pelo RAO da engenharia (tela Engenharia › Custo da obra) ----------
   * Obra com RAO: o que falta pagar de obra é o projetado do RAO (visão financeira), mês a mês, depois do mês do RAO;
   * os títulos em aberto de obra e o cronograma de obra do Sienge saem (os de marketing, comercial etc. continuam).
   * Meses do projetado que já passaram ficam fora (o pago vem do Sienge); no mês atual entra o projetado menos o já pago
   * de obra no mês. Sem RAO, vale o cronograma de desembolso do Sienge. RAO novo de outra obra é lido sozinho. */
  CAMPOS_OBRA: ["obras", "adm_obra", "custo_extra_obra"],
  async carregarRao() {
    this.rao = {};
    try {
      if (!window.sb) return;
      const r = await window.sb.from("engenharia_rao").select("id, obra_cc, obra_nome, ref_mes, dados, atualizado_em");
      ((r && r.data) || []).forEach((x) => { const k = String(x.obra_cc); if (!this.rao[k] || String(x.ref_mes) > String(this.rao[k].ref_mes)) this.rao[k] = x; });
    } catch (e) { this.rao = {}; }
  },
  raoDoGrupo(g) {
    if (!this.rao) return null;
    const ccs = g.membros.map((m) => String(m.cc));
    const achados = Object.values(this.rao).filter((x) => ccs.indexOf(String(x.obra_cc)) >= 0);
    return achados.length ? achados.sort((a, b) => String(b.ref_mes).localeCompare(String(a.ref_mes)))[0] : null;
  },
  ehObraNatureza(r) {
    if (!r || r.tipo !== "OUTCOME") return false;
    const x = this.C().lerLinha(r, {});
    return !!(x && x.tipo === "SAIDA" && this.CAMPOS_OBRA.indexOf(x.campo) >= 0);
  },
  /** Linhas futuras de obra do RAO (visão financeira), já sem os meses passados e com o mês atual descontado do pago. */
  raoLinhas(g, cache) {
    const reg = this.raoDoGrupo(g);
    if (!reg || !reg.dados) return null;
    const C = this.C(), d = reg.dados, b = d.financeiro || {}, meses = d.meses || [], hoje = this.hoje();
    let pagoMes = 0;
    cache.centros.forEach((c) => { const ent = this.entradaDe(g, c); ((ent && ent.real) || []).forEach((r) => { if (r.mes === hoje && this.ehObraNatureza(r)) { const x = C.lerLinha(r, {}); pagoMes += x ? x.val : 0; } }); });
    const linhas = [];
    meses.forEach((k, i) => {
      if (k <= reg.ref_mes || k < hoje) return;
      let v = Number((b.projetado || [])[i]) || 0;
      if (k === hoje) v = Math.max(0, v - pagoMes);
      if (!(v > 0.005)) return;
      linhas.push({ tipo: "OUTCOME", categoria: `Custo da obra (RAO da engenharia de ${reg.ref_mes.slice(5)}/${reg.ref_mes.slice(0, 4)})`, plano: "", grupo: "OBRAS", gid: C.gidDe("04.03"), mes: k, valor: Math.round(v * 100) / 100, projetado: "rao" });
    });
    return { reg, linhas, alvo: String(reg.obra_cc) };
  },
  actsDe(g, visao, kpisOnly, opts) {
    opts = opts || {};
    const ehRepasse = (r) => r && r.tipo === "OUTCOME" && (r.gid === "g_04_01" || String(r.grupo || "").toUpperCase() === "REPASSES TERRENISTAS");
    const C = this.C(), cache = this.cache[g.chave];
    if (!cache) return null;
    const tma = this.tmaDe(g.membros.map((m) => m.cc)), hoje = this.hoje();
    const extras = this.cronogramaLinhas(g, cache), imp = this.impostosProjetados(!!kpisOnly);
    const rao = this.raoLinhas(g, cache);
    if (rao) {
      // com RAO: o cronograma de obra sai (fica o de projetos, marketing…); o projetado do RAO entra no centro da obra
      Object.keys(extras).forEach((cc) => { extras[cc] = extras[cc].filter((r) => r.grupo !== "OBRAS"); });
      const lidos = cache.centros.map((c) => String(c.cc));
      const alvo = lidos.indexOf(rao.alvo) >= 0 ? rao.alvo : lidos.indexOf(String(this.centroAlvo(g))) >= 0 ? String(this.centroAlvo(g)) : lidos[0];
      extras[alvo] = (extras[alvo] || []).concat(rao.linhas);
    }
    // impostos futuros: linhas do Lucro Presumido calculadas por empresa (impostosProjetados), não mais dentro do centro
    const calc = (c, mais) => {
      const obra = (this.obras || []).find((o) => o.cc === c.cc) || {};
      let ent = this.entradaDe(g, c); // rateio de obra entre produtos: parte deste empreendimento
      // com RAO, os títulos em aberto de obra já estão no projetado do RAO
      if (rao && ent) ent = Object.assign({}, ent, { previsto: (ent.previsto || []).filter((r) => !this.ehObraNatureza(r)) });
      if (opts.semRepasse && ent) ent = Object.assign({}, ent, { real: (ent.real || []).filter((r) => !ehRepasse(r)), previsto: (ent.previsto || []).filter((r) => !ehRepasse(r)) });
      const entrada = Object.assign({}, ent, { previsto: ((ent && ent.previsto) || []).concat(opts.semRepasse ? (mais || []).filter((r) => !ehRepasse(r)) : (mais || [])) });
      const r = C.calcularCentro(Object.assign({}, entrada, { aliquotas: null, tmaAnual: tma, hoje, terrenoManual: obra.terreno || null, kpisOnly: !!kpisOnly, semAportes: true, tributarCarteira: false }, this.optsVisao(c.cc, visao)));
      r._entrada = entrada;
      return r;
    };
    const base = (c) => (extras[c.cc] || []).concat(imp[c.cc] || []);
    let acts = cache.centros.map((c) => calc(c, base(c)));
    if (visao === "consolidado" && !opts.semRepasse) {
      const rep = this.repasseLinhas(g, cache, acts);
      if (rep) acts = cache.centros.map((c, i) => (rep[c.cc] ? calc(c, base(c).concat(rep[c.cc])) : acts[i]));
    }
    return acts;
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
  /** Linhas do cronograma de desembolso ainda não comprometido: { cc: [linhas a pagar projetadas] }. */
  cronogramaLinhas(g, cache) {
    const C = this.C(), cr = cache && cache.cronograma;
    if (!cr || !cr.meses || !Object.keys(cr.meses).length) return {};
    const codigos = new Set(); Object.values(cr.meses).forEach((cats) => Object.keys(cats || {}).forEach((k) => codigos.add(k)));
    const CAMPOS = { "04.03": ["obras", "adm_obra", "custo_extra_obra"], "05.11": ["obras"], "05.02": ["marketing"], "05.01": ["comercial"], "04.02": ["projetos"], "04.05": ["terreno"], "09.02": ["funding"], "05.03": ["administrativas", "despesas_extras"], "05.04": ["administrativas"], "05.07": ["administrativas"] };
    const campos = new Set(); codigos.forEach((k) => (CAMPOS[k] || []).forEach((x) => campos.add(x)));
    // comprometido = pago + em aberto nas mesmas naturezas do orçamento (obra com obra, marketing com marketing…)
    let comprometido = 0;
    cache.centros.forEach((c) => { const ent = this.entradaDe(g, c); ["real", "previsto"].forEach((k) => ((ent && ent[k]) || []).forEach((r) => {
      if (r.tipo !== "OUTCOME" || C.foraDoFluxo(r)) return;
      const x = C.lerLinha(r, {});
      if (x && x.tipo === "SAIDA" && campos.has(x.campo)) comprometido += x.val;
    })); });
    const [a, m] = this.hoje().split("-").map(Number), prox = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;
    const al = C.alocarCronograma(cr.meses, comprometido, prox);
    const alvo = this.centroAlvo(g, cr.building), linhas = [];
    Object.entries(al).forEach(([mes, cats]) => Object.entries(cats).forEach(([cod, v]) => {
      if (!(v > 0.005)) return;
      linhas.push({ tipo: "OUTCOME", categoria: "Cronograma de desembolso da obra (orçamento no Sienge)", plano: "", grupo: cod === "09.02" ? "FUNDING" : cod === "05.07" ? "ADMINISTRATIVAS" : C.GRUPO_ORION[cod] || "OBRAS", gid: C.gidDe(cod), mes, valor: Math.round(v * 100) / 100, projetado: "cronograma" });
    }));
    return linhas.length ? { [alvo]: linhas } : {};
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
    const mult = visao === "empreendedor" ? [1 - p, 1] : visao === "parceiro" ? [p, 0] : [1, 1];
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
  abrir(id) { this.telaVV = false; this.aberto = id; this.visao = "consolidado"; this.velAbertos = {}; this.render(); window.scrollTo(0, 0); },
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

  /* ---------- 10/12/2026: obra acompanhada sem viabilidade ligada → sugere a viabilidade aprovada da mesma obra ----------
     Mesma cidade e mesmo nome de produto (regra de juntar os centros da obra) ou o código do centro no arquivo importado.
     Ligar grava obra_cc na versão aprovada (como o "Gravar" do Acompanhamento); "Não é esta" guarda a recusa na obra. */
  normTxt(t) { return String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim(); },
  montarSugestoesViab(vivos, escolhidas, nomeFamilia, ligados) {
    const C = this.C();
    this.sugestoes = [];
    const familiaComCc = new Map();
    vivos.forEach((d) => { if (d.obra_cc) familiaComCc.set(String(d.obra_cc), d.versao_de || d._id); });
    const aprovadas = escolhidas.filter((d) => d.status === "Aprovado" && !ligados.has(d.versao_de || d._id));
    const PP = window.ParametrizacaoParceiroApp;
    const mapa = PP && typeof PP.mapaCustomCc === "function" ? PP.mapaCustomCc() || {} : {};
    (this.grupos || []).forEach((g) => {
      const ccs = g.membros.map((m) => String(m.cc));
      if (ccs.some((cc) => familiaComCc.has(cc))) return;
      const recusadas = new Set([].concat(...g.membros.map((m) => m.viab_recusadas || [])));
      const prod = this.normTxt(g.nome), cid = this.normTxt(g.cidade);
      const lote = /^Loteamento/.test(String((mapa[g.mainCc] || {}).tipo_cc || ""));
      const cands = aprovadas.filter((d) => {
        const fam = d.versao_de || d._id;
        if (recusadas.has(fam)) return false;
        const nome = this.normTxt(nomeFamilia.get(d._id) || d.project_name).replace(/^\d{2}\/\d{2}\/\d{4}\s*-\s*/, "");
        const dc = this.normTxt(d.city);
        const mesmaCidade = !dc || dc === "NAO INFORMADO" || dc === cid;
        const arq = /(?:^|[_\/])(\d{5})_/.exec(String(d.arquivo_origem || "").split("/").pop() || "");
        return (arq && ccs.indexOf(arq[1]) >= 0) || (mesmaCidade && C.mesmaObra(prod, nome));
      }).sort((a, b) => {
        const inc = (d) => (/INCORPORA/.test(this.normTxt(d.project_name)) ? 1 : 0);
        return lote ? inc(a) - inc(b) : 0;
      });
      if (cands.length) this.sugestoes.push({ g, cands: cands.map((d) => ({ id: d._id, fam: d.versao_de || d._id, nome: nomeFamilia.get(d._id) || d.project_name, cidade: d.city || "" })) });
    });
  },
  podeLigarViab() { return this.podeEditar() || (typeof window.hasCrmPerm === "function" && window.hasCrmPerm("sub_orion_geral_viabilidades_editar")); },
  async ligarViab(chave, docId) {
    const s = (this.sugestoes || []).find((x) => x.g.chave === chave); if (!s || !this.podeLigarViab()) return;
    const fc = this.fc(), cc = String(s.g.mainCc);
    const nomeCc = (s.g.membros.find((m) => String(m.cc) === cc) || {}).nome || "";
    try {
      const ref = fc.doc(window.OrionBanco.db, "orion_viabilidades", docId);
      await fc.runTransaction(window.OrionBanco.db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error("Viabilidade não encontrada.");
        const atual = snap.data();
        if (atual.obra_cc && String(atual.obra_cc) !== cc) throw new Error("Esta viabilidade já está ligada ao centro " + atual.obra_cc + ".");
        tx.set(ref, Object.assign({}, atual, { obra_cc: cc, obra_cc_nome: nomeCc, versao: (Number(atual.versao) || 0) + 1, atualizado_por: window.OrionStore.usuario(), atualizado_em: new Date().toISOString() }));
      });
      const VA = window.OrionViabilidadesApp;
      const d = VA && (VA.lista || []).find((x) => x._id === docId); if (d) { d.obra_cc = cc; d.obra_cc_nome = nomeCc; }
      this.aviso = "Viabilidade ligada à obra " + cc + ": ela passa a ser comparada com o realizado.";
      this.editor = null; this.grupos = null; await this.carregarBase();
    } catch (e) { this.erro = e.message || String(e); this.render(); }
  },
  async recusarViab(chave, fam) {
    const s = (this.sugestoes || []).find((x) => x.g.chave === chave); if (!s || !this.podeLigarViab()) return;
    const cc = String(s.g.mainCc);
    const itens = (this.obras || []).map((o) => (String(o.cc) === cc ? Object.assign({}, o, { viab_recusadas: [...new Set((o.viab_recusadas || []).concat(fam))] }) : o));
    try {
      const v = await window.OrionStore.gravar("acompanhamento_obras", itens, this.obrasVersao);
      this.obras = itens; if (typeof v === "number") this.obrasVersao = v;
      this.sugestoes = this.sugestoes.map((x) => (x.g.chave === chave ? Object.assign({}, x, { cands: x.cands.filter((c) => c.fam !== fam) }) : x)).filter((x) => x.cands.length);
      if (this.editor) this.editor = this.novoEditor();
      this.render();
    } catch (e) { this.erro = e.conflito ? "Outra pessoa alterou as obras agora há pouco. Feche e abra de novo." : (e.message || String(e)); this.render(); }
  },
  htmlAvisosObras() {
    const auto = this.incluidosAuto();
    const dt = (d) => String(d).split("-").reverse().join("/");
    const a = auto.length ? `<div style="padding:8px 12px;border:1px solid #bbf7d0;background:#f0fdf4;color:#105436;border-radius:8px;margin-bottom:8px;font-size:0.8rem"><b>Entraram sozinhas (loteamento novo no cadastro de Centros de Custo):</b> ${auto.map((o) => `${this.esc(o.cc)} ${this.esc(o.nome)} <span style="color:#64748b">(${dt(o.incluido_auto)})</span>`).join(" · ")}. Para tirar do painel, desmarque e salve.</div>` : "";
    const pode = this.podeLigarViab();
    const s = (this.sugestoes || []).map((x) => `<div style="padding:8px 12px;border:1px solid #fed7aa;background:#fff7ed;color:#7c2d12;border-radius:8px;margin-bottom:8px;font-size:0.8rem">
        <b>${this.esc(x.g.mainCc)} ${this.esc(x.g.nome)}</b> está sem viabilidade para comparar. Pode ser:
        ${x.cands.map((c) => `<span style="display:inline-flex;align-items:center;gap:6px;margin:4px 10px 0 0"><b>${this.esc(c.nome)}</b>${c.cidade ? ` <span style="color:#64748b">(${this.esc(c.cidade)}, aprovada)</span>` : " (aprovada)"}${pode ? ` <button type="button" class="btn btn-primary" style="height:30px;padding:0 10px" onclick="OrionObrasApp.ligarViab('${this.esc(x.g.chave)}','${this.esc(c.id)}')">Ligar para comparar</button> <button type="button" class="btn btn-secondary" style="height:30px;padding:0 10px" onclick="OrionObrasApp.recusarViab('${this.esc(x.g.chave)}','${this.esc(c.fam)}')">Não é esta</button>` : ""}</span>`).join("")}</div>`).join("");
    return a + s;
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
    const curvas = (this._curvas || []).map((c) => c.nome);
    const ccs = ((window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || []).map((c) => `<option value="${this.esc(c.id + " - " + (c.name || c.nome || ""))}">`).join("");
    const linhas = lista.map((x) => { const t = x.terreno || {}; const k = this.esc(x.cc); const fs = this.faseDoCc(x.cc); return `<tr>
        <td class="is-center"><input type="checkbox" ${x.acompanhar ? "checked" : ""} onchange="OrionObrasApp.edSet('${k}', 'acompanhar', this.checked)"></td>
        <td><b>${k}</b> ${this.esc(x.nome)}</td>
        <td title="${this.esc(fs.motivo)}">${this.badge(fs.fase)}</td>
        <td><input class="idx-select" style="height:30px;width:100%;text-align:right" value="${t.valor ? Number(t.valor).toLocaleString("pt-BR") : ""}" placeholder="0,00" onchange="OrionObrasApp.edSet('${k}', 'terreno_valor', this.value)"></td>
        <td><select class="idx-select" style="height:30px;width:100%" onchange="OrionObrasApp.edSet('${k}', 'terreno_curva', this.value)"><option value="">À vista (sem curva)</option>${curvas.map((n) => `<option ${t.curva_nome === n ? "selected" : ""}>${this.esc(n)}</option>`).join("")}${t.curva && !t.curva_nome ? `<option selected value="">curva do Órion (${t.curva.length} meses)</option>` : ""}</select></td>
        <td><input type="month" class="idx-select" style="height:30px;width:100%" value="${this.esc(t.inicio || "")}" onchange="OrionObrasApp.edSet('${k}', 'terreno_inicio', this.value)"></td></tr>`; }).join("");
    return `<div style="display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;margin-bottom:10px">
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
