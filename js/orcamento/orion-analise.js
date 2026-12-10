/* Órion (transição) › Análise de orçamento — igual à tela atual do ML Órion (Orçamento › Análise de Orçamento).
 * YTD = realizado do ano até o mês de corte; YTG = forecast do ano depois do corte; FY = YTD + YTG.
 * Comparado com o orçado (ou o forecast de mesma versão) do ano seguinte. Cheio e MLDU lado a lado (MLDU = % de consolidação
 * da empresa no cadastro de Empresas do Integra). Despesas ou receitas (filtro Tipo), sempre com o valor positivo.
 * Filtros: tipo, diretoria, departamento, empresas, grupo, empreendimento, ano, comparar com, versão e corte YTD.
 * Navegação na visão DFC do Integra: empresa › grupo › empreendimento › plano, mês a mês, com semáforo. Só leitura. */
function criarOrionAnalise(cfg) {
  cfg = cfg || {};
  const NOME = cfg.nome || "OrionAnaliseApp";
  return {
  ano: String(new Date().getFullYear()),
  cfg,
  tipo: cfg.tipoFixo || "DESPESAS", diretoria: "", dept: "TODOS", versao: "", base: "orcamento", corte: null, grupo: "", grupos: [], grpAberto: false, grpBusca: "", cc: "", ccs: [], ccAberto: false, ccBusca: "",
  empresas: [], empAberto: false, empBusca: "",
  series: { n: true, ref: true, n_mldu: false, ref_mldu: false }, colunas: "mensal",
  cabs: { orcamentos: null, forecasts: null },
  cadDep: null, fechamento: [],
  dados: null, abertos: {}, carregando: false, erro: "", passo: "",
  COL: { orcamentos: { cab: "orion_orcamentos", itens: "orion_orcamento_itens" }, forecasts: { cab: "orion_forecasts", itens: "orion_forecast_itens" } },
  MESES: ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"],

  C() { return window.OrionOrcamentoCalc; },
  R() { return window.OrionRealizado; },
  fc() { return window.OrionBanco; },
  root() { return document.getElementById(cfg.root || "orion-analise-root"); },
  /** Grupos da Visão DFC que esta tela oferece no filtro (a por Área: 04, 05 e 01.04 Distratos, com os filhos). */
  gruposDaTela(lista) {
    const rot = (g) => `${g.code || g.codigo || ""} ${g.name || g.nome || g.id}`.trim();
    return typeof cfg.grupoPermitido === "function" ? lista.filter((g) => cfg.grupoPermitido(rot(g))) : lista;
  },
  esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); },

  init() { if (window.OrionFiltros) window.OrionFiltros.estilosGrade(); this.estilos(); this.render(); if (!this.cabs.orcamentos) this.lerCabecalhos(); },

  estilos() {
    if (document.getElementById("oan-estilos")) return;
    const st = document.createElement("style");
    st.id = "oan-estilos";
    st.textContent = `
      .oan-tab td, .oan-tab th { white-space:nowrap; font-size:0.7rem; padding:4px 6px !important; }
      .oan-tab tr.oan-empresa td { background:#e2e8f0 !important; font-weight:800; cursor:pointer; border-left:3px solid #105436; }
      .oan-tab tr.oan-grupo td { background:#f1f5f9 !important; font-weight:700; cursor:pointer; }
      .oan-tab tr.oan-centro td { background:#f8fafc !important; font-weight:600; cursor:pointer; }
      .oan-tab tr.oan-total td { background:#105436 !important; color:#fff !important; font-weight:800; }
      .oan-tab th.oan-mes { text-align:center; border-left:2px solid #cbd5e1; }
      .oan-tab td.oan-ini { border-left:2px solid #e2e8f0; }
      .oan-tab .oan-cod { color:#64748b; font-family:monospace; margin-right:6px; }
      .oan-cards { display:grid; grid-template-columns:repeat(auto-fit,minmax(260px,1fr)); gap:12px; margin-bottom:12px; }
      .oan-card { border:1px solid #e2e8f0; border-radius:10px; padding:10px 14px; background:#fff; font-size:0.75rem; }
      .oan-card .l { display:flex; justify-content:space-between; padding:2px 0; }
      .oan-card .big { font-size:1.05rem; font-weight:800; }
      .oan-dot { display:inline-block; width:8px; height:8px; border-radius:50%; margin-right:4px; vertical-align:middle; }
      .oan-neg { color:#b91c1c; }
      .oan-nav .btn, .oan-nav span { white-space:nowrap; }
    `;
    document.head.appendChild(st);
  },

  async lerCabecalhos() {
    const fc = this.fc();
    if (!window.OrionBanco.db || !fc) { this.erro = "Banco do Integra ainda não carregou."; return this.render(); }
    try {
      for (const k of ["orcamentos", "forecasts"]) {
        const snap = await fc.getDocs(fc.collection(window.OrionBanco.db, this.COL[k].cab));
        const l = [];
        snap.forEach((d) => l.push(d.data()));
        this.cabs[k] = l;
      }
      const anos = [...new Set(this.cabs.forecasts.concat(this.cabs.orcamentos).map((c) => c.ano))].sort((a, b) => b - a);
      if (anos.length && anos.indexOf(Number(this.ano)) < 0) this.ano = String(anos[0]);
      this.fechamento = (await window.OrionStore.ler("fechamento_meses", [])).itens || [];
      this.cadDep = (await window.OrionStore.ler("departamentos", null)).itens || null;
      if (cfg.grupoPermitido) this.dep2027 = await window.OrionStore.ler("departamento_orcamento_2027", null); // departamento das linhas do orçado 2027
    } catch (e) { this.erro = e.message || String(e); }
    this.render();
  },

  limpar() { this.dados = null; this.abertos = {}; this.render(); },
  set(campo, v) { this[campo] = v; if (["ano"].indexOf(campo) >= 0) { this.versao = ""; this.corte = null; } if (campo === "diretoria") this.dept = "TODOS"; if (campo === "tipo") { this.versao = ""; this.grupo = ""; this.grupos = []; this.cc = ""; this.ccs = []; } if (["tipo", "ano", "dept", "diretoria", "versao", "base", "corte"].indexOf(campo) >= 0) this.limpar(); else this.render(); },
  alternarSerie(k) { this.series[k] = !this.series[k]; this.render(); },
  alternar(id) { this.abertos[id] = !this.abertos[id]; this.render(); },
  /** Expandir / Recolher de uma tabela só: qual = "produto" (Por produto) ou "centro" (Por centro de custo); as duas usam ids "E|". */
  expandir(abrir, qual) {
    const m = this.dados ? this.montar() : null;
    const lista = m ? (qual === "produto" ? m.produtos : qual === "centro" ? m.centros : (m.empreendimentos || []).concat(m.empresas)) || [] : [];
    const ids = new Set();
    const junta = (l) => l.forEach((x) => { ids.add(x.id); junta(x.filhos || []); });
    junta(lista);
    Object.keys(this.abertos).forEach((k) => { if (!qual || ids.has(k)) delete this.abertos[k]; });
    if (abrir && m) {
      const marca = (l) => l.forEach((x) => { if (x.filhos && x.filhos.length) { this.abertos[x.id] = true; marca(x.filhos); } });
      marca(lista);
    }
    this.render();
  },

  corteAtual() { return this.corte != null ? Number(this.corte) : this.C().corteForecast(this.fechamento || [], this.ano); },

  /** Departamentos do filtro: um, ou os da diretoria, ou todos. */
  deptsFiltro() {
    if (this.dept && this.dept !== "TODOS") return [String(this.dept)];
    if (!this.diretoria || !this.cadDep) return null;
    return (this.cadDep.departamentos || []).filter((d) => String(d.diretoria || "") === this.diretoria).map((d) => String(d.id));
  },

  /** Regra de 2026 (decisão do Marcelo, 10/12/2026): o orçado e o forecast de 2026 estão no Corporativo e são divididos
   * linha a linha: 1) exceções por conta; 2) grupo da Visão DFC; 3) conta liberada na matriz para um departamento só
   * (sem contar Controladoria, Financeiro, Tesouraria e o residual, que têm quase todas); 4) o resto fica na Controladoria. */
  REGRA_2026: {
    contas: {
      "2030124": "Pessoas", // Contratos Pessoas Jurídicas
      "2030224": "Conselho",
      "2030302": "Controladoria", "2030405": "Controladoria", "2030214": "Controladoria", "2030215": "Controladoria", // softwares, consultorias, viagens, refeição
      "2030602": "Controladoria", "2030606": "Controladoria", "2030603": "Controladoria", "2030403": "Controladoria", // veículos, combustíveis, cobrança
      "2030210": "Controladoria", "2030211": "Controladoria", "2030218": "Controladoria", "2030702": "Controladoria"
    },
    grupos: { "04.01": "Tesouraria", "04.05": "Tesouraria", "05.06": "Tesouraria", "11.01": "Tesouraria", "11.03": "Tesouraria", "01.04": "Gestão de Contratos", "05.11": "Engenharia Obras", "04.03": "Engenharia Obras", "04.02": "Projetos planejamento", "05.01": "Vendas", "05.02": "Marketing", "05.03": "Serviços", "05.04": "Pessoas" },
    amplos: ["Controladoria", "Financeiro", "Tesouraria"],
    resto: "Controladoria"
  },

  regra2026() {
    const RG = this.REGRA_2026, R = this.R();
    const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
    const lista = (this.cadDep && this.cadDep.departamentos) || [];
    const porNome = {};
    lista.forEach((d) => { porNome[norm(d.nome)] = String(d.id); });
    const residual = new Set(lista.filter((d) => d.residual || norm(d.nome) === "corporativo").map((d) => String(d.id)));
    const faltam = new Set();
    const id = (nome) => { const k = porNome[norm(nome)]; if (!k) faltam.add(nome); return k || ""; };
    const resto = id(RG.resto);
    const fora = new Set(RG.amplos.map((n) => porNome[norm(n)]).filter(Boolean).concat([...residual]));
    const donos = {};
    lista.forEach((d) => { if (d.ativo === false || fora.has(String(d.id))) return; (d.planos || []).forEach((p) => { const k = String(p).replace(/\D/g, ""); (donos[k] = donos[k] || new Set()).add(String(d.id)); }); });
    const grupos = {};
    ((R && R.grupos()) || []).forEach((g) => { if (g && g.id) grupos[g.id] = g; });
    const chaves = Object.keys(RG.grupos);
    const doGrupo = (pl) => {
      let g = R ? R.grupoDe(pl) : null, n = 0;
      while (g && n++ < 20) {
        const x = grupos[g] || {};
        // código do grupo: campo code/codigo; na Visão DFC do Integra ele vem no nome ("05.04 PESSOAL") e no id ("g_05_04")
        const cod = String(x.code || x.codigo || (String(x.name || x.nome || "").match(/^\d+(\.\d+)*/) || [""])[0] || String(g).replace(/^g_/, "").replace(/_/g, ".")).trim();
        const k = chaves.find((c) => cod === c || cod.indexOf(c + ".") === 0);
        if (k) return RG.grupos[k];
        g = x.parentId;
      }
      return "";
    };
    const cache = {};
    const dept = (plano) => {
      const pl = String(plano == null ? "" : plano).replace(/\D/g, "");
      if (pl in cache) return cache[pl];
      let d = RG.contas[pl] ? id(RG.contas[pl]) : "";
      if (!d) { const nome = doGrupo(pl); if (nome) d = id(nome); }
      if (!d && donos[pl] && donos[pl].size === 1) d = [...donos[pl]][0];
      return (cache[pl] = d || resto);
    };
    // contas comuns que a regra mandou para a Controladoria: rateadas pelo realizado de cada departamento (calcular)
    const rateadas = new Set(Object.keys(RG.contas).filter((c) => norm(RG.contas[c]) === norm(RG.resto)));
    return { dept, residual, faltam: [...faltam], rateadas };
  },

  /** Realizado por departamento (decisão do Marcelo, 10/12/2026): o departamento do título que vem no movimento bancário
   * do Sienge (maior rateio), pelo de-para do cadastro de Departamentos (id do Sienge, senão o nome); sem departamento
   * ou fora do de-para → Controladoria. Devolve (movimento) → id do departamento do Integra. */
  deptDoRealizado() {
    const R = this.R();
    const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
    const lista = (this.cadDep && this.cadDep.departamentos) || [];
    const porNome = {};
    lista.forEach((d) => { porNome[norm(d.nome)] = String(d.id); });
    const resto = porNome[norm(this.REGRA_2026.resto)] || "";
    const porSienge = {}, porNomeSienge = {};
    ((this.cadDep && this.cadDep.depara) || []).forEach((r) => {
      const alvo = r.departamento == null || r.departamento === "" ? resto : String(r.departamento);
      if (r.sienge_department_id != null && r.sienge_department_id !== "") porSienge[String(r.sienge_department_id)] = alvo;
      if (r.nome_sienge) porNomeSienge[norm(r.nome_sienge)] = alvo;
    });
    return (mov) => {
      const s = R && typeof R.departamentoSienge === "function" ? R.departamentoSienge(mov) : null;
      if (!s) return resto;
      return porSienge[s.id] || porNomeSienge[norm(s.nome)] || porNome[norm(s.nome)] || resto;
    };
  },

  ehAdmin() {
    try { return typeof window.isCrmSuperAdmin === "function" && !!window.isCrmSuperAdmin(); } catch (e) { return false; }
  },

  /** Centros "TIME | X" do orçamento 2027 → departamento X (decisão do Marcelo, 10/12/2026): na V2 cada departamento
   * ganhou o seu centro TIME com os valores que orçou na compilação (antes no 70116, o "pote" de todos). */
  TIMES_2027: { "70114": "Tesouraria", "70115": "Vendas", "70116": "Controladoria", "70119": "Marketing", "70120": "Engenharia Obras", "70121": "Pessoas", "70122": "Projetos planejamento", "70123": "Atendimento ao Cliente", "70125": "Serviços", "70126": "Engenharia Obras", "70127": "Conselho", "70130": "Novos Negócios" },
  /** Centros dos diretores: o que não tem par na compilação (viagens, refeições) → Controladoria. */
  DIRETORES_2027: ["70104", "70105", "70106", "70107"],

  /** De-para dos departamentos da planilha de compilação para o cadastro (decisão do Marcelo, 10/12/2026). */
  DEPARA_PLANILHA_2027: { engenharia: "Engenharia Obras", pagadoria: "Tesouraria", relacionamento: "Atendimento ao Cliente", projetos: "Projetos planejamento" },

  /** Monta os pares centro de custo × conta → { idDepto: fração } a partir das linhas da aba Importação da compilação
   * (colunas CÓDIGO, CONTA, Departamento e Valor Ajustado/Valor). Só despesas; não guarda valores em reais. */
  montarDep2027(linhas) {
    const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
    const porNome = {};
    ((this.cadDep && this.cadDep.departamentos) || []).forEach((d) => { porNome[norm(d.nome)] = String(d.id); });
    const cab = (linhas[0] || []).map(norm);
    const col = (nomes) => cab.findIndex((c) => nomes.indexOf(c) >= 0);
    const iCc = col(["codigo"]), iConta = col(["conta"]), iDep = col(["departamento"]), iVa = col(["valor ajustado"]), iV = col(["valor"]);
    if (iCc < 0 || iConta < 0 || iDep < 0 || (iVa < 0 && iV < 0)) throw new Error("A planilha precisa da aba Importação com as colunas CÓDIGO, CONTA, Departamento e Valor.");
    const soma = {}, semCadastro = new Set();
    linhas.slice(1).forEach((r) => {
      const cc = String(r[iCc] == null ? "" : r[iCc]).replace(/\D/g, ""), conta = String(r[iConta] == null ? "" : r[iConta]).replace(/\D/g, "");
      if (!cc || !conta || conta.charAt(0) === "1") return; // receitas não têm departamento
      const nome = String(r[iDep] || "").trim(); if (!nome) return;
      const id = porNome[norm(this.DEPARA_PLANILHA_2027[norm(nome)] || nome)];
      if (!id) { semCadastro.add(nome); return; }
      const v = Math.abs(Number(iVa >= 0 && r[iVa] !== "" && r[iVa] != null ? r[iVa] : r[iV]) || 0);
      const k = `${cc}|${conta}`, x = soma[k] = soma[k] || {};
      x[id] = (x[id] || 0) + v;
    });
    if (semCadastro.size) throw new Error(`Departamento(s) da planilha sem par no cadastro: ${[...semCadastro].join(", ")}.`);
    const pares = [];
    Object.keys(soma).sort().forEach((k) => {
      const [cc, conta] = k.split("|"), x = soma[k], t = Object.values(x).reduce((s, v) => s + v, 0), ids = Object.keys(x);
      const deptos = {};
      if (t > 0) ids.filter((d) => x[d] > 0).forEach((d) => { deptos[d] = Math.round((x[d] / t) * 1e6) / 1e6; });
      else if (ids.length === 1) deptos[ids[0]] = 1;
      if (Object.keys(deptos).length) pares.push({ cc, conta, deptos });
    });
    return pares;
  },

  async carregarDep2027(arquivo) {
    if (!arquivo) return;
    try {
      if (!this.ehAdmin()) throw new Error("Só administrador carrega os departamentos do orçado.");
      if (!window.XLSX) throw new Error("Leitor de planilhas não carregou. Recarregue a página.");
      const wb = window.XLSX.read(await arquivo.arrayBuffer(), { type: "array" });
      const aba = wb.SheetNames.find((n) => /^importa/i.test(String(n).normalize("NFD").replace(/[\u0300-\u036f]/g, "")));
      if (!aba) throw new Error("A planilha não tem a aba Importação.");
      const pares = this.montarDep2027(window.XLSX.utils.sheet_to_json(wb.Sheets[aba], { header: 1, raw: true, defval: "" }));
      if (!pares.length) throw new Error("Nenhuma linha de despesa com departamento na aba Importação.");
      const atual = await window.OrionStore.ler("departamento_orcamento_2027", null);
      if (!window.confirm(`Gravar o departamento de ${pares.length} pares centro de custo × conta do orçado 2027 (arquivo ${arquivo.name})? Os valores do orçamento não mudam.`)) return;
      await window.OrionStore.gravar("departamento_orcamento_2027", { origem: arquivo.name, pares }, atual.versao);
      this.dep2027 = await window.OrionStore.ler("departamento_orcamento_2027", null);
      this.erro = ""; this.render();
      window.alert(`Departamentos do orçado 2027 gravados (${pares.length} pares). Clique em Calcular.`);
    } catch (e) { this.erro = e.message || String(e); this.render(); }
  },

  async lerLinhas(col, cab) {
    const fc = this.fc(), blocos = [];
    for (let b = 0; b < (cab.blocos || 1); b++) {
      const s = await fc.getDoc(fc.doc(window.OrionBanco.db, this.COL[col].itens, `${cab._id}_${b}`));
      if (s.exists()) blocos.push(s.data());
    }
    return this.C().juntarBlocos(blocos).itens;
  },

  async calcular() {
    const C = this.C(), R = this.R();
    this.carregando = true; this.erro = ""; this.dados = null; this.render();
    try {
      if (!R) throw new Error("Arquivo do realizado não carregou. Recarregue a página.");
      const base = this.base === "forecast" || this.base === "orcamento_ano" ? this.base : "orcamento";
      const ano = Number(this.ano), anoRef = base === "orcamento_ano" ? ano : ano + 1, tipo = this.tipo === "RECEITAS" ? "RECEITAS" : "DESPESAS", nomeT = tipo === "RECEITAS" ? "receitas" : "despesas";
      const depts = this.deptsFiltro();
      const doDept = (c) => !depts || depts.indexOf(String(c.departamento ? c.departamento.id : "")) >= 0;
      // 2026: orçado e forecast estão no Corporativo; divide linha a linha pela regra da Controladoria (REGRA_2026)
      const r26 = depts && this.cadDep ? this.regra2026() : null;
      // 2027: o orçamento do Integra (V2) também está num documento só ("Orçamento do Integra"); o departamento de cada
      // linha vem do cadastro departamento_orcamento_2027 (planilha de compilação com departamentos), senão da regra de 2026
      const porLinha = (a) => !!r26 && (a === 2026 || a === 2027);
      const mapa27 = {};
      const deptosDoCc27 = {}; // centro de custo → departamentos que ele tem na compilação
      (((this.dep2027 && this.dep2027.itens) || {}).pares || []).forEach((x) => {
        const cc = String(x.cc).replace(/\D/g, "");
        mapa27[`${cc}|${String(x.conta).replace(/\D/g, "")}`] = x.deptos || {};
        const s = deptosDoCc27[cc] = deptosDoCc27[cc] || new Set();
        Object.keys(x.deptos || {}).forEach((d) => s.add(String(d)));
      });
      const idsCad = new Set(((this.cadDep && this.cadDep.departamentos) || []).map((d) => String(d.id)));
      const nomeId = {};
      ((this.cadDep && this.cadDep.departamentos) || []).forEach((d) => { nomeId[String(d.nome || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase()] = String(d.id); });
      const idDe = (n) => nomeId[String(n || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase()] || "";
      const time27 = {}, dir27 = {};
      Object.keys(this.TIMES_2027).forEach((cc) => { const id = idDe(this.TIMES_2027[cc]); if (id) time27[cc] = id; });
      this.DIRETORES_2027.forEach((cc) => { const id = idDe(this.REGRA_2026.resto); if (id) dir27[cc] = id; });
      const fcN = C.documentosVigentes((this.cabs.forecasts || []).filter(porLinha(ano) ? () => true : doDept), { ano, base: "forecast", versao: this.versao, tipos: [tipo] });
      let ref, refDesc;
      if (base === "forecast") { ref = C.documentosVigentes((this.cabs.forecasts || []).filter(porLinha(anoRef) ? () => true : doDept), { ano: anoRef, base: "forecast", versao: fcN.versao, tipos: [tipo] }); refDesc = `forecast ${anoRef} (${ref.versao || "—"})`; }
      else { ref = C.documentosVigentes((this.cabs.orcamentos || []).filter(porLinha(anoRef) ? () => true : doDept), { ano: anoRef, base: "orcamento", tipos: [tipo] }); refDesc = `orçado ${anoRef}${base === "orcamento_ano" ? " (mesmo ano)" : ""}`; }
      // documento de um departamento (não Corporativo) fica inteiro nele; o do Corporativo vai pela regra
      // pesos[conta] = { depto: fração } do realizado de 2026 (contas comuns rateadas, decisão do Marcelo de 10/12/2026)
      let pesos = {};
      const escala = (l, w) => { const n = Object.assign({}, l); if (Array.isArray(l.m)) n.m = l.m.map((v) => (Number(v) || 0) * w); ["total", "total_orion"].forEach((k) => { if (typeof l[k] === "number") n[k] = l[k] * w; }); return n; };
      const filtra = (a, c, ls) => {
        if (!porLinha(a)) return ls;
        const dd = String(c.departamento ? c.departamento.id : "");
        // documento de um departamento do cadastro fica inteiro nele; o residual e o do Integra (departamento fora do cadastro) vão linha a linha
        if (dd && !r26.residual.has(dd) && !c.integra && idsCad.has(dd)) return depts.indexOf(dd) >= 0 ? ls : [];
        const out = [];
        ls.forEach((l) => {
          const pl = String(l.plano == null ? "" : l.plano).replace(/\D/g, "");
          const cc27 = String(l.cc).replace(/\D/g, "");
          if (a === 2027) {
            // orçado 2027 (decisões do Marcelo, 10/12/2026); os valores são sempre os da V2, só o departamento muda
            const m27 = mapa27[`${cc27}|${pl}`];
            const so = (d) => { if (d && depts.indexOf(d) >= 0) out.push(l); };
            const ids27 = m27 ? Object.keys(m27).filter((d) => Number(m27[d]) > 0) : [];
            if (ids27.length === 1) return so(ids27[0]); // 1) par da compilação com um departamento
            if (time27[cc27]) return so(time27[cc27]); // 2) centro "TIME | X" → X (o 70116 era o pote de todos na compilação)
            if (ids27.length > 1) { const w = depts.reduce((s, d) => s + (Number(m27[d]) || 0), 0); if (w > 0) out.push(w >= 0.999999 ? l : escala(l, w)); return; } // 3) proporção da compilação
            if (deptosDoCc27[cc27] && deptosDoCc27[cc27].size === 1) return so([...deptosDoCc27[cc27]][0]); // 4) centro de um só departamento
            if (dir27[cc27]) return so(dir27[cc27]); // 5) diretores → Controladoria
            return so(r26.dept(l.plano)); // 6) regra de 2026, sem o rateio pelo realizado (contas comuns → Controladoria)
          }
          const p = r26.rateadas.has(pl) ? pesos[pl] : null;
          if (p) { const w = depts.reduce((s, d) => s + (p[d] || 0), 0); if (w > 0) out.push(w >= 0.999999 ? l : escala(l, w)); return; }
          if (depts.indexOf(r26.dept(l.plano)) >= 0) out.push(l);
        });
        return out;
      };
      const avisos = [];
      if (r26 && r26.faltam.length && (porLinha(ano) || porLinha(anoRef))) avisos.push(`Departamento(s) da regra de 2026 não achado(s) no cadastro: ${r26.faltam.join(", ")} — as contas deles ficam na Controladoria.`);
      if (!fcN.docs.length) avisos.push(`Não há forecast de ${nomeT} de ${ano} — o YTG fica zerado.`);
      if (!ref.docs.length && !cfg.grupoPermitido) avisos.push(base === "forecast" ? `Não há forecast de ${nomeT} em ${anoRef} com a descrição «${fcN.versao}».` : `Não há orçamento de ${nomeT} de ${anoRef} — a referência fica zerada.`);
      this.passo = "Lendo forecast e referência…"; this.render();
      // lê as linhas sem filtrar; a divisão por departamento vem depois do realizado (pesos das contas comuns)
      const brutoFc = [], brutoRef = [];
      for (const c of fcN.docs) brutoFc.push({ c, ls: await this.lerLinhas("forecasts", c) });
      for (const c of ref.docs) brutoRef.push({ c, ls: await this.lerLinhas(base === "forecast" ? "forecasts" : "orcamentos", c) });
      const corte = this.corteAtual();
      // empresas: as de todos os documentos lidos (com departamento, o realizado dele pode estar em centros sem orçado
      // dele) e as dos centros de todos os departamentos do cadastro — o mesmo conjunto para qualquer departamento:
      // uma leitura só do Sienge (fica guardada) e o mesmo rateio das contas comuns
      const ccs = [];
      brutoFc.concat(brutoRef).forEach((x) => x.ls.forEach((l) => ccs.push(String(l.cc).replace(/\D/g, ""))));
      // na tela por área vale também para "Todos", para Todos = soma dos departamentos
      if (depts || cfg.grupoPermitido) ((this.cadDep && this.cadDep.departamentos) || []).forEach((d) => (d.ccs || []).forEach((c) => ccs.push(String(c).replace(/\D/g, ""))));
      const empresas = R.empresasDosCcs([...new Set(ccs)]);
      let real = { alocacoes: [], movimentos: 0 }, realDept = false;
      if (corte >= 1 && empresas.length) {
        this.passo = `Lendo o realizado de jan a ${this.MESES[corte - 1].toLowerCase()}/${ano} (${empresas.length} empresa(s))${depts ? " com o departamento de cada título — pode levar alguns minutos" : ""}…`; this.render();
        if (depts && this.cadDep) {
          // o resumo gravado não tem o título: com departamento, lê os movimentos do Sienge e filtra pelo departamento do título
          const r = await R.buscar(ano, corte, empresas);
          const deptDe = this.deptDoRealizado(), lista = r.lista || [], memo = new Map();
          const dDo = (i) => { if (!memo.has(i)) memo.set(i, deptDe(lista[i])); return memo.get(i); };
          if (r26 && ano === 2026) {
            // contas comuns: peso de cada departamento = o que ele pagou da conta ÷ o total pago da conta (jan até o corte)
            const soma = {};
            r.alocacoes.forEach((a) => {
              const pl = String(a.plano == null ? "" : a.plano).replace(/\D/g, "");
              if (!r26.rateadas.has(pl)) return;
              const d = dDo(a.i), x = soma[pl] = soma[pl] || {};
              x[d] = (x[d] || 0) - (Number(a.valor) || 0);
            });
            Object.keys(soma).forEach((pl) => {
              const pos = Object.entries(soma[pl]).filter(([, v]) => v > 0), t = pos.reduce((s, [, v]) => s + v, 0);
              if (t > 0) { pesos[pl] = {}; pos.forEach(([d, v]) => { pesos[pl][d] = v / t; }); }
            });
          }
          const al = r.alocacoes.filter((a) => {
            const d = dDo(a.i);
            return depts.indexOf(d) >= 0;
          });
          real = Object.assign({}, r, { alocacoes: al });
          realDept = true;
        } else {
          real = typeof R.buscarRapido === "function" ? await R.buscarRapido(ano, corte, empresas) : await R.buscar(ano, corte, empresas); // meses fechados gravados
        }
      }
      const nfc = [], refL = [];
      brutoFc.forEach((x) => nfc.push(...filtra(ano, x.c, x.ls)));
      brutoRef.forEach((x) => refL.push(...filtra(anoRef, x.c, x.ls)));
      this.dados = { base, tipo, nfc, refL, real, realDept, corte, empresas, versao: fcN.versao, refDesc, anoRef, avisos };
    } catch (e) { this.erro = e.message || String(e); }
    this.carregando = false; this.passo = "";
    this.render();
  },

  fatorMldu(empresaId) {
    const fx = window.FluxoCaixaApp;
    const lista = fx && typeof fx.allCompanies === "function" ? fx.allCompanies() : [];
    const c = lista.find((x) => String(x.id) === String(empresaId));
    return c && c.consolidacao ? (Number(c.pct) || 0) / 100 : 0;
  },

  montar() {
    const C = this.C(), R = this.R(), F = window.OrionFiltros;
    const d = this.dados;
    let nfc = d.nfc, refL = d.refL, al = d.real.alocacoes;
    if (this.empresas.length) { const a = F.filtrarEmpresas(this, nfc, al); nfc = a.linhas; al = a.alocacoes; refL = F.filtrarEmpresas(this, refL, []).linhas; }
    // filtro de empreendimentos (vários): vazio = todos
    const ccSel = this.ccs.length ? this.ccs.map(String) : (this.cc ? [String(this.cc)] : []);
    if (ccSel.length) { const k = new Set(ccSel); nfc = nfc.filter((l) => k.has(String(l.cc).replace(/\D/g, ""))); refL = refL.filter((l) => k.has(String(l.cc).replace(/\D/g, ""))); }
    const grupos = {};
    (R.grupos() || []).forEach((g) => { if (g && g.id) grupos[g.id] = g; });
    // filtro de grupos (vários): escolher um grupo-pai (ex.: 05 DESPESAS) traz todos os filhos (05.01, 05.02…).
    // O cálculo é o mesmo de "Todos"; o filtro só escolhe quais grupos aparecem (as partes somam o total).
    let manterGrupo = null;
    const permitidos = typeof cfg.grupoPermitido === "function" ? this.gruposDaTela(Object.values(grupos)).map((g) => String(g.id)) : null;
    if (this.grupos.length || permitidos) {
      // tela por Área: sem escolha vale "todos os grupos 04, 05 e 01.04"; com escolha, só os escolhidos dentro deles
      const escolhidos = this.grupos.length ? this.grupos.map(String) : permitidos;
      const sel = new Set(permitidos ? escolhidos.filter((x) => permitidos.indexOf(x) >= 0) : escolhidos), cache = {};
      manterGrupo = (gid) => {
        if (gid in cache) return cache[gid];
        let g = gid, n = 0, ok = false;
        while (g && n++ < 20) { if (sel.has(String(g))) { ok = true; break; } g = (grupos[g] || {}).parentId; }
        return (cache[gid] = ok);
      };
    }
    const mapa = F.mapaCcEmpresa();
    return C.analiseOrcamentoAnual({
      n_fc: nfc, ref: refL, n_real: al, corte: d.corte, realSemRef: !!d.realDept || !!cfg.grupoPermitido, realPlanoOk: d.tipo === "RECEITAS" ? null : (pl) => /^2/.test(String(pl)), sinal: d.tipo === "RECEITAS" ? 1 : -1, manterGrupo, mostrarSemGrupo: !permitidos,
      grupoDe: (p) => { const gid = R.grupoDe(p); if (!gid) return null; const g = grupos[gid] || {}; return { id: gid, nome: g.name || g.nome || gid, codigo: g.code || g.codigo || "" }; },
      nomeCc: (cc) => this.nomeCc(cc),
      ehProduto: (cc) => this.ehProduto(cc),
      empresaDe: (cc) => { const id = mapa[cc] || "_sem"; return { id, nome: id === "_sem" ? "SEM EMPRESA NO CADASTRO" : String(F.nomeEmpresa(id) || "Empresa " + id).toUpperCase(), fator: this.fatorMldu(id) }; }
    });
  },

  /** Produto = centro de custo do tipo Loteamento (Aberto ou Fechado) ou Incorporação no cadastro de Centros de Custo. */
  ehProduto(cc) { return /loteamento|incorpora/i.test(this.tipoCc(cc)); },

  /** Tipo do centro de custo no cadastro de Centros de Custo do Integra (Loteamento Aberto, Loteamento Fechado, Corporativo…). */
  tipoCc(cc) {
    const k = String(cc || "").replace(/\D/g, "");
    try {
      if (typeof window.nexCcConfig === "function") { const c = window.nexCcConfig(k, ""); if (c && c.tipo_cc) return String(c.tipo_cc); }
      const mem = window.CentrosCustoState && CentrosCustoState.customFields;
      if (mem && mem[k] && mem[k].tipo_cc) return String(mem[k].tipo_cc);
      const map = JSON.parse(localStorage.getItem("crm_centros_custo_custom") || "{}") || {};
      return String((map[k] || {}).tipo_cc || "");
    } catch (e) { return ""; }
  },

  /** Nome do centro de custo: cadastro de Departamentos do Órion ou cadastro de Centros de Custo do Integra. */
  nomeCc(cc) {
    const k = String(cc || "").replace(/\D/g, "");
    const cad = (this.cadDep && this.cadDep.nomesCc) || {};
    if (cad[k]) return cad[k];
    const l = (window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || [];
    const c = l.find((x) => String(x.id).replace(/\D/g, "") === k);
    return c ? c.name || c.description || "" : "";
  },
  farol(n, ref) {
    const s = this.C().semaforo(n, ref, (this.dados && this.dados.tipo) || this.tipo);
    const cores = { azul: "#0ea5e9", cinza: "#cbd5e1", verde: "#10b981", amarelo: "#fbbf24", vermelho: "#ef4444" };
    return `<span class="oan-dot" style="background:${cores[s.cor]}" title="${this.esc(s.titulo)}"></span>`;
  },
  R$(c) { const C = this.C(); const v = C.reais(c); const t = Math.abs(v).toLocaleString("pt-BR", { maximumFractionDigits: 0 }); return `${v < -0.5 ? "-" : ""}R$ ${t}`; },

  htmlCards(a) {
    const d = this.dados;
    const card = (t, sub, p) => {
      const v = p.n - p.ref;
      return `<div class="oan-card"><div style="display:flex;justify-content:space-between"><div><b>${t}</b><div style="color:#64748b">${sub}</div></div>${this.farol(p.n, p.ref)}</div>
        <div class="l"><span>${this.esc(this.ano)}</span><span class="big">${this.R$(p.n)}</span></div>
        <div class="l"><span>${d.base === "forecast" ? "FC" : "ORÇ"} ${d.anoRef}</span><span>${this.R$(p.ref)}</span></div>
        <div class="l"><span>VAR</span><span class="${(d.tipo === "RECEITAS" ? v < 0 : v > 0) ? "oan-neg" : ""}">${this.R$(v)} ${p.ref ? ((v / Math.abs(p.ref)) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%" : "100,0%"}</span></div></div>`;
    };
    const t = a.total.per, c = d.corte;
    return `<div class="oan-cards">${card("YTD", c ? `jan–${this.MESES[c - 1].toLowerCase()}` : "—", t.ytd)}${card("YTG", c < 12 ? `${this.MESES[c].toLowerCase()}–dez` : "—", t.ytg)}${card("FY", "YTD + YTG", t.fy)}</div>`;
  },

  htmlTabela(a) {
    const d = this.dados;
    const S = this.series;
    const refT = (d.base === "forecast" ? "FC " : "ORÇ ") + d.anoRef;
    const blocos = [];
    if (S.n || S.ref) blocos.push({ n: "n", r: "ref", tn: "REAL " + this.ano, tr: refT, tv: "VAR" });
    if (S.n_mldu || S.ref_mldu) blocos.push({ n: "n_mldu", r: "ref_mldu", tn: "MLDU REAL", tr: "MLDU " + refT, tv: "VAR MLDU" });
    const colsMes = blocos.reduce((s, b) => s + (S[b.n] ? 1 : 0) + (S[b.r] ? 1 : 0) + 1, 0);
    const c = d.corte;
    const per = this.colunas === "acumulado"
      ? [{ t: c ? `YTD (jan–${this.MESES[c - 1].toLowerCase()})` : "YTD", k: "ytd" }, { t: c < 12 ? `YTG (${this.MESES[c].toLowerCase()}–dez)` : "YTG", k: "ytg" }, { t: "FY", k: "fy" }]
      : this.MESES.map((m, i) => ({ t: m, i })).concat([{ t: "FY", k: "fy" }]);
    const cab1 = per.map((p) => `<th class="oan-mes" colspan="${colsMes}">${p.t}</th>`).join("");
    const sub = blocos.map((b) => `${S[b.n] ? `<th class="is-right">${b.tn}</th>` : ""}${S[b.r] ? `<th class="is-right">${b.tr}</th>` : ""}<th class="is-right">${b.tv}</th>`).join("");
    const cab2 = new Array(per.length).fill(sub).join("");
    const celulas = (x) => {
      let h = "";
      for (const p of per) {
        blocos.forEach((b, bi) => {
          const n = p.k ? x.per[p.k][b.n] : x[b.n][p.i], r = p.k ? x.per[p.k][b.r] : x[b.r][p.i];
          const ini = bi === 0 ? " oan-ini" : "";
          let first = true;
          const td = (v) => { const c = first ? ini : ""; first = false; return `<td class="is-right${c}${v < -0.5 ? " oan-neg" : ""}">${this.R$(v)}</td>`; };
          if (S[b.n]) h += td(n);
          if (S[b.r]) h += td(r);
          h += `<td class="is-right${first ? ini : ""}">${this.farol(n, r)}${this.R$(n - r)}</td>`;
        });
      }
      return h;
    };
    const linha = (x, nivel, soRaiz) => {
      const tem = !soRaiz && x.filhos && x.filhos.length;
      const ab = !!this.abertos[x.id];
      const cls = nivel === 0 && x.tipo !== "total" ? "oan-empresa" : ({ empresa: "oan-empresa", grupo: "oan-grupo", centro: "oan-centro" }[x.tipo] || "");
      let out = `<tr class="${cls}" ${tem ? `onclick="${NOME}.alternar('${this.esc(x.id)}')"` : ""}><td style="position:sticky;left:0;background:inherit;z-index:1;padding-left:${8 + nivel * 16}px">${tem ? (ab ? "▾ " : "▸ ") : ""}<span class="oan-cod">${this.esc(x.codigo)}</span>${this.esc(x.nome)}</td>${celulas(x)}</tr>`;
      if (tem && ab) x.filhos.forEach((y) => { out += linha(y, nivel + 1, soRaiz); });
      return out;
    };
    const btnS = (k, t) => `<button type="button" class="btn ${S[k] ? "btn-primary" : "btn-secondary"}" style="height:28px;padding:0 10px;font-size:0.7rem" onclick="${NOME}.alternarSerie('${k}')">${t}</button>`;
    const exib = `<div class="oan-nav" style="display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:6px 0 10px;padding:8px 12px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc"><b style="font-size:0.78rem;color:#105436;margin-right:6px">EXIBIÇÃO</b><span style="font-size:0.7rem;color:#64748b">vale para as duas tabelas</span>
        <span style="margin-left:auto"></span><span style="font-size:0.7rem;color:#64748b">COLUNAS</span><button type="button" class="btn ${this.colunas === "mensal" ? "btn-primary" : "btn-secondary"}" style="height:28px;padding:0 10px;font-size:0.7rem" onclick="${NOME}.set('colunas', 'mensal')">Mês a mês</button><button type="button" class="btn ${this.colunas === "acumulado" ? "btn-primary" : "btn-secondary"}" style="height:28px;padding:0 10px;font-size:0.7rem" onclick="${NOME}.set('colunas', 'acumulado')">YTD · YTG · FY</button>
        <span style="margin-left:10px;font-size:0.7rem;color:#64748b">SÉRIES</span>${btnS("n", this.ano + " cheio")}${btnS("ref", refT + " cheio")}${btnS("n_mldu", this.ano + " MLDU")}${btnS("ref_mldu", refT + " MLDU")}</div>`;
    const tit = (titulo, sub, qual) => `<div class="oan-nav" style="display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:14px 0 6px"><b>${titulo}</b><span style="font-size:0.7rem;color:#64748b">${sub}</span>
        <span style="margin-left:auto"></span>${qual ? `<button type="button" class="btn btn-secondary" style="height:28px;font-size:0.7rem" onclick="${NOME}.expandir(true, '${qual}')">Expandir</button><button type="button" class="btn btn-secondary" style="height:28px;font-size:0.7rem" onclick="${NOME}.expandir(false, '${qual}')">Recolher</button>` : ""}</div>`;
    const tabela = (itens, cab, soRaiz, total) => `<div class="cc-scroll" style="max-height:68vh"><table class="cc-table oan-tab or-larga">
        <thead><tr><th rowspan="2" style="position:sticky;left:0;z-index:3;min-width:300px">${cab}</th>${cab1}</tr><tr>${cab2}</tr></thead>
        <tbody>${itens.map((e) => linha(e, 0, soRaiz)).join("") || `<tr><td colspan="99" style="text-align:center;padding:30px">Sem ${d.tipo === "RECEITAS" ? "receitas" : "despesas"} para os filtros.</td></tr>`}
          <tr class="oan-total"><td style="position:sticky;left:0;background:#105436">TOTAL</td>${celulas(total || a.total)}</tr></tbody></table></div>`;
    // Por empresa: só o total de cada empresa (o detalhe por grupo e plano fica na tabela Por empreendimento)
    return exib + tit("Por empresa", "total de cada empresa", "") + tabela(a.empresas, "EMPRESA", true)
      + tit("Por produto", "centros de custo do tipo Loteamento ou Incorporação no cadastro de Centros de Custo · PRODUTO › GRUPO › PLANO", "produto")
      + tabela(a.produtos || [], "PRODUTO / GRUPO", false, a.total_produtos)
      + tit("Por centro de custo", "demais centros de custo (Corporativo, Sócios, Frota, Diretoria…) · CENTRO › GRUPO › PLANO", "centro")
      + tabela(a.centros || [], "CENTRO DE CUSTO / GRUPO", false, a.total_centros)
      + this.htmlConferencia(a);
  },

  /** Produto + centro de custo = total de cada empresa (ano inteiro), para o usuário ver que nada ficou de fora. */
  htmlConferencia(a) {
    const l = a.conferencia || [];
    if (!l.length) return "";
    const ruins = l.filter((x) => !x.ok);
    const lin = (x) => `<tr><td>${this.esc(x.nome)}</td><td class="is-right">${this.R$(x.produto_n)}</td><td class="is-right">${this.R$(x.centro_n)}</td><td class="is-right"><b>${this.R$(x.produto_n + x.centro_n)}</b></td><td class="is-right">${this.R$(x.empresa_n)}</td><td class="is-center">${x.ok ? "✓" : "✗"}</td></tr>`;
    return `<details style="margin:12px 0 4px"><summary style="cursor:pointer;font-size:0.78rem;color:${ruins.length ? "#b91c1c" : "#105436"};font-weight:700">${ruins.length ? `Conferência: ${ruins.length} empresa(s) sem bater — abrir` : "Conferência: produto + centro de custo = total de cada empresa ✓ (abrir)"}</summary>
      <div class="cc-scroll" style="margin-top:6px"><table class="cc-table" style="font-size:0.78rem"><thead><tr><th>Empresa</th><th class="is-right">Por produto (${this.esc(this.ano)} FY)</th><th class="is-right">Por centro de custo</th><th class="is-right">Soma</th><th class="is-right">Por empresa</th><th class="is-center">Bate</th></tr></thead><tbody>${l.map(lin).join("")}</tbody></table></div></details>`;
  },

  // Busca do filtro: a tela é repintada a cada tecla; devolve o cursor ao fim do texto (09/12/2026).
  focarBusca(id) {
    const inp = document.querySelector("#" + id + " .ml-emp-filter-search input");
    if (!inp) return;
    inp.focus();
    const n = String(inp.value || "").length;
    try { inp.setSelectionRange(n, n); } catch (e) {}
  },

  render() {
    const root = this.root();
    if (!root) return;
    if (window.OrionFiltros) window.OrionFiltros.estilosGrade();
    if (!this.C()) { root.innerHTML = `<div style="padding:12px;color:#991b1b">Arquivo de cálculo não carregou. Recarregue a página.</div>`; return; }
    const C = this.C();
    const todos = (this.cabs.orcamentos || []).concat(this.cabs.forecasts || []);
    const anos = [...new Set(todos.map((c) => c.ano))].sort((a, b) => b - a);
    if (!anos.length) anos.push(Number(this.ano));
    const cad = this.cadDep || {};
    const diretorias = [...new Set((cad.departamentos || []).map((d) => d.diretoria).filter(Boolean))].sort();
    const deps = (cad.departamentos || []).filter((d) => !this.diretoria || d.diretoria === this.diretoria).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    const vs = C.versoesForecast(this.cabs.forecasts || [], this.ano, [this.tipo]);
    const corte = this.corteAtual();
    const op = (v, t, sel) => `<option value="${this.esc(v)}" ${String(v) === String(sel) ? "selected" : ""}>${this.esc(t)}</option>`;
    const R = this.R();
    const grupos = this.dados && R ? this.gruposDaTela(R.grupos() || []).filter((g) => g && g.id && g.type !== "formula").slice().sort((a, b) => `${a.code || ""} ${a.name || ""}`.trim().localeCompare(`${b.code || ""} ${b.name || ""}`.trim(), "pt-BR", { numeric: true })) : [];
    const ccsDados = this.dados ? [...new Set(this.dados.nfc.concat(this.dados.refL).map((l) => String(l.cc).replace(/\D/g, "")))].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true })) : [];
    const nomesCc = cad.nomesCc || {};
    const empSlot = this.dados && window.MlEmpresaFilter ? window.MlEmpresaFilter.html({ id: NOME + "-emp", label: "Empresa", items: this.dados.empresas.map((id) => ({ id: String(id), label: `${id} - ${String(window.OrionFiltros.nomeEmpresa(id) || "").toUpperCase()}` })), selectedIds: this.empresas.length ? this.empresas : this.dados.empresas.map(String), open: !!this.empAberto, query: this.empBusca || "", emptyMeansAll: true }) : "";
    const seg = (campo, v, t, atual) => `<button type="button" class="btn ${atual === v ? "btn-primary" : "btn-secondary"}" onclick="${NOME}.set('${campo}', '${v}')">${t}</button>`;
    const nomeT = this.tipo === "RECEITAS" ? "Receita" : "Despesa";
    const a = this.dados ? this.montar() : null;
    root.innerHTML = `
      ${cfg.grupoPermitido ? "" : `<div style="font-size:0.8rem;color:#475569;margin-bottom:10px">YTD real ${this.esc(this.ano)}, YTG forecast, FY contra ${this.base === "forecast" ? "forecast " + (Number(this.ano) + 1) : this.base === "orcamento_ano" ? "orçado " + this.esc(this.ano) + " (mesmo ano: realizado × orçado de jan até o corte; forecast × orçado no restante)" : "orçado " + (Number(this.ano) + 1)}. Cheio e MLDU lado a lado. ${nomeT} positiva.${cfg.grupoPermitido ? " Só os grupos 04 Custos e 05 Despesas da Visão DFC." : ""}</div>`}
      <div class="ofg">
        <div class="ofg-sec">O que analisar</div>
        ${cfg.tipoFixo ? "" : `<div class="ofg-f"><label class="ml-emp-filter-label">Tipo</label><select class="idx-select" onchange="${NOME}.set('tipo', this.value)">${op("DESPESAS", "Despesas", this.tipo)}${op("RECEITAS", "Receitas", this.tipo)}</select></div>`}
        <div class="ofg-f"><label class="ml-emp-filter-label">Diretoria</label><select class="idx-select" onchange="${NOME}.set('diretoria', this.value)">${op("", "Todas", this.diretoria)}${diretorias.map((x) => op(x, x, this.diretoria)).join("")}</select></div>
        <div class="ofg-f"><label class="ml-emp-filter-label">Departamento</label><select class="idx-select" onchange="${NOME}.set('dept', this.value)">${op("TODOS", "Todos", this.dept)}${deps.map((d) => op(d.id, d.nome, this.dept)).join("")}</select></div>
        <div class="ofg-f" id="oan-emp">${empSlot || `<label class="ml-emp-filter-label">Empresa</label><div class="ofg-fake" title="A lista de empresas aparece depois de calcular">Todas · calcule para filtrar</div>`}</div>
        <div class="ofg-f">${this.dados && window.MlEmpresaFilter ? window.MlEmpresaFilter.html({ id: NOME + "-grp", label: "Grupo", items: grupos.map((g) => ({ id: String(g.id), label: `${g.code || g.codigo || ""} ${g.name || g.nome || g.id}`.trim() })), selectedIds: this.grupos.length ? this.grupos : grupos.map((g) => String(g.id)), open: !!this.grpAberto, query: this.grpBusca || "", emptyMeansAll: true }) : `<label class="ml-emp-filter-label">Grupo</label><div class="ofg-fake">Todos · calcule para filtrar</div>`}</div>
        <div class="ofg-f">${this.dados && window.MlEmpresaFilter ? window.MlEmpresaFilter.html({ id: NOME + "-cc", label: "Empreendimento", items: ccsDados.map((c) => ({ id: c, label: `${c} - ${nomesCc[c] || this.nomeCc(c) || ""}` })), selectedIds: this.ccs.length ? this.ccs : ccsDados.slice(), open: !!this.ccAberto, query: this.ccBusca || "", emptyMeansAll: true, nouns: { singular: "empreendimento", plural: "empreendimentos", noMatch: "Nenhum empreendimento com esse nome." } }) : this.dados ? `<label class="ml-emp-filter-label">Empreendimento</label><select class="idx-select" onchange="${NOME}.set('ccs', this.value ? [this.value] : [])">${op("", "Todos", this.ccs[0] || "")}${ccsDados.map((c) => op(c, `${c} - ${nomesCc[c] || ""}`, this.ccs[0] || "")).join("")}</select>` : `<label class="ml-emp-filter-label">Empreendimento</label><div class="ofg-fake">Todos · calcule para filtrar</div>`}</div>
        <div class="ofg-sec">Período e comparação</div>
        <div class="ofg-f"><label class="ml-emp-filter-label">Ano</label><select class="idx-select" onchange="${NOME}.set('ano', this.value)">${anos.map((x) => op(x, x, this.ano)).join("")}</select></div>
        <div class="ofg-f"><label class="ml-emp-filter-label">Corte YTD</label><select class="idx-select" onchange="${NOME}.set('corte', this.value)">${this.MESES.map((m, i) => op(i + 1, m.charAt(0) + m.slice(1).toLowerCase(), corte)).join("")}</select></div>
        <div class="ofg-f"><label class="ml-emp-filter-label">Comparar com</label><select class="idx-select" onchange="${NOME}.set('base', this.value)">${op("orcamento", "Orçado " + (Number(this.ano) + 1) + " (próximo ano)", this.base)}${op("forecast", "Forecast " + (Number(this.ano) + 1) + " (mesma versão)", this.base)}${op("orcamento_ano", "Orçado " + this.ano + " (mesmo ano)", this.base)}</select></div>
        <div class="ofg-f"><label class="ml-emp-filter-label">Versão do forecast</label><select class="idx-select" onchange="${NOME}.set('versao', this.value)">${vs.map((v, i) => op(v.descricao, this.C().rotuloVersao(v.descricao, "forecast"), this.versao || (i === 0 ? v.descricao : ""))).join("") || "<option>sem forecast</option>"}</select></div>
        <div class="ofg-acao">${cfg.grupoPermitido && this.ehAdmin() ? `<label class="btn btn-secondary" style="margin-right:8px;cursor:pointer" title="Planilha 'Compilação de orçamentos com Deptos - 2027' (aba Importação, coluna Departamento). Só diz o departamento de cada centro de custo × conta: os valores continuam os do orçamento 2027 do Integra.${this.dep2027 && this.dep2027.versao ? " Última carga: " + this.esc(this.dep2027.atualizadoPor || "") + (this.dep2027.atualizadoEm ? " em " + this.dep2027.atualizadoEm.toLocaleString("pt-BR") : "") : ""}">Departamentos do orçado 2027<input type="file" accept=".xlsx,.xlsm" style="display:none" onchange="${NOME}.carregarDep2027(this.files[0]); this.value=''"></label>` : ""}<button type="button" class="btn btn-primary" ${this.carregando || !this.cabs.forecasts ? "disabled" : ""} onclick="${NOME}.calcular()">${this.carregando ? "Calculando..." : "Calcular"}</button></div>
      </div>
      ${this.erro ? `<div style="padding:10px 14px;border:1px solid #fecaca;background:#fef2f2;color:#991b1b;border-radius:8px;margin-bottom:12px">${this.esc(this.erro)}</div>` : ""}
      ${this.dados && this.dados.avisos.length ? `<div style="padding:8px 12px;border:1px solid #fde68a;background:#fffbeb;color:#92400e;border-radius:8px;margin-bottom:10px;font-size:0.78rem">${this.dados.avisos.map((x) => this.esc(x)).join("<br>")}</div>` : ""}
      ${this.carregando ? `<div style="text-align:center;padding:30px;color:#64748b;"><div class="spinner" style="margin:0 auto 15px;"></div><p>${this.esc(this.passo || "Calculando…")}</p></div>` : ""}
      ${a ? this.htmlCards(a) + `<div style="font-size:0.7rem;color:#64748b;margin:-4px 0 8px">SEMÁFORO <span class="oan-dot" style="background:#cbd5e1"></span>Imaterial (&lt; R$ 5 mil) <span class="oan-dot" style="background:#10b981"></span>Favorável ou ≤ 5% <span class="oan-dot" style="background:#fbbf24"></span>Atenção (≤ 10%) <span class="oan-dot" style="background:#ef4444"></span>Acima do limite <span class="oan-dot" style="background:#0ea5e9"></span>Novo · Referência: ${this.esc(this.dados.refDesc)} · forecast ${this.esc(this.dados.versao || "—")} · ${this.dados.real.movimentos} movimentos do caixa${a.semGrupo && !cfg.grupoPermitido ? ` · <b style="color:#92400e">${a.semGrupo} linha(s) com conta sem grupo na Visão DFC: aparecem no grupo "99 FORA DA VISÃO DFC" (ajuste em Configurações gerais › Plano Financeiro e Visões)</b>` : ""}</div>` + this.htmlTabela(a) : (this.carregando ? "" : `<div style="font-size:0.8rem;color:#64748b">Escolha os filtros e clique em Calcular. O realizado é lido do Sienge na hora (até o corte).</div>`)}`;
    if (this.dados && window.OrionFiltros) window.OrionFiltros.bind(this, NOME, this.dados.empresas);
    if (this.dados && window.MlEmpresaFilter && document.getElementById(NOME + "-cc")) {
      const todosCc = ccsDados.slice();
      const atuaisCc = () => (this.ccs.length ? this.ccs.slice() : todosCc.slice());
      const fixaCc = (l) => { this.ccs = l.length >= todosCc.length ? [] : l; this.cc = ""; this.abertos = {}; this.render(); };
      window.MlEmpresaFilter.bind(NOME + "-cc", {
        toggleOpen: () => { this.ccAberto = !this.ccAberto; this.render(); },
        close: () => { this.ccAberto = false; setTimeout(() => this.render(), 0); },
        setQuery: (q) => { this.ccBusca = q; this.render(); this.focarBusca(NOME + "-cc"); },
        toggleId: (id, on) => {
          const l = atuaisCc().filter((x) => x !== "__nenhum__" && x !== String(id));
          if (on) l.push(String(id));
          if (!l.length) { this.ccs = ["__nenhum__"]; this.abertos = {}; return this.render(); }
          fixaCc(l);
        },
        selectAll: () => fixaCc(todosCc.slice()),
        selectNone: () => { this.ccs = ["__nenhum__"]; this.abertos = {}; this.render(); }
      });
    }
    if (this.dados && window.MlEmpresaFilter && document.getElementById(NOME + "-grp")) {
      const todos = grupos.map((g) => String(g.id));
      const atuais = () => (this.grupos.length ? this.grupos.slice() : todos.slice());
      const fixa = (l) => { this.grupos = l.length >= todos.length ? [] : l; this.abertos = {}; this.render(); };
      window.MlEmpresaFilter.bind(NOME + "-grp", {
        toggleOpen: () => { this.grpAberto = !this.grpAberto; this.render(); },
        close: () => { this.grpAberto = false; setTimeout(() => this.render(), 0); },
        setQuery: (q) => { this.grpBusca = q; this.render(); this.focarBusca(NOME + "-grp"); },
        // marcar/desmarcar um grupo-pai marca/desmarca junto os filhos (05 DESPESAS › 05.01, 05.02…)
        toggleId: (id, on) => {
          const fam = new Set([String(id)]);
          let cresceu = true;
          while (cresceu) { cresceu = false; grupos.forEach((g) => { if (g.parentId != null && fam.has(String(g.parentId)) && !fam.has(String(g.id))) { fam.add(String(g.id)); cresceu = true; } }); }
          // desmarcar um filho tira também o pai (senão o pai continuaria trazendo o filho)
          const pais = new Set(); if (!on) { const by = {}; grupos.forEach((g) => { by[String(g.id)] = g; }); let pg = (by[String(id)] || {}).parentId, n = 0; while (pg != null && n++ < 20) { pais.add(String(pg)); pg = (by[String(pg)] || {}).parentId; } }
          const l = atuais().filter((x) => x !== "__nenhum__" && !fam.has(x) && !pais.has(x));
          if (on) fam.forEach((x) => l.push(x));
          if (!l.length) { this.grupos = ["__nenhum__"]; this.abertos = {}; return this.render(); }
          fixa(l);
        },
        selectAll: () => fixa(todos.slice()),
        selectNone: () => { this.grupos = ["__nenhum__"]; this.abertos = {}; this.render(); }
      });
    }
  }
};
}

window.criarOrionAnalise = criarOrionAnalise;
window.OrionAnaliseApp = criarOrionAnalise({ nome: "OrionAnaliseApp", root: "orion-analise-root" });
// Acompanhamento de orçamento por Área: a mesma tela, só com os grupos 04 (Custos) e 05 (Despesas) e o tipo fixo em Despesas
window.OrionAnaliseAreaApp = criarOrionAnalise({ nome: "OrionAnaliseAreaApp", root: "orion-analise-area-root", tipoFixo: "DESPESAS", grupoPermitido: (rotulo) => /^(0[45]|01\.04|11\.0[13])(\.|\s|$)/.test(String(rotulo || "").trim()) }); // 04 Custos, 05 Despesas, 01.04 Distratos, 11.01 Dividendos pagos e 11.03 Aportes (estão no orçado de despesas)
