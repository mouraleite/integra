/* Realizado pela regra do Integra, para as telas vindas do ML Órion.
 * É a mesma regra da DFC do Integra (orcamento-dfc.js / fluxo-caixa.js): caixa e bancos do Sienge pela data do
 * movimento, rateado pelos planos do movimento, só as contas da visão DFC, com o sinal da DFC (entradas +, saídas -).
 * Diferença: aqui cada empresa entra 100% (sem o % de consolidação MLDU), porque o orçamento é por empresa/centro de custo.
 * Só leitura: busca no Sienge pelo proxy do Integra; não grava nada. */
const OrionRealizado = {
  _cache: {},

  modulos() {
    const fluxo = window.FluxoCaixaApp || (typeof FluxoCaixaApp !== "undefined" ? FluxoCaixaApp : null);
    const dfc = window.OrcamentoDfcApp || (typeof OrcamentoDfcApp !== "undefined" ? OrcamentoDfcApp : null);
    if (!fluxo || typeof fluxo.buscarMovimentos !== "function" || typeof fluxo.allocate !== "function" || typeof fluxo.signedAmount !== "function" || !dfc || typeof dfc.grupoDaConta !== "function") {
      throw new Error("A consulta de caixa e banco do Integra não está disponível nesta página.");
    }
    return { fluxo, dfc };
  },

  /** Último mês completo do ano (1..12), ou 0 se o ano ainda não começou. */
  ateMes(ano) {
    const hoje = new Date();
    if (Number(ano) < hoje.getFullYear()) return 12;
    if (Number(ano) > hoje.getFullYear()) return 0;
    return hoje.getMonth();
  },

  grupos() {
    const { fluxo, dfc } = this.modulos();
    return (fluxo.visao && fluxo.visao() && fluxo.visao().groups) || (dfc.visaoDfc && dfc.visaoDfc().groups) || [];
  },

  /** Grupo da DFC do Integra para um plano (código do Sienge), ou null se a conta está fora da visão. */
  grupoDe(plano) {
    const { dfc } = this.modulos();
    return dfc.grupoDaConta(String(plano || ""), "") || null;
  },

  /** Empresas dos centros de custo informados (cadastro de Centros de Custo do Integra). */
  empresasDosCcs(ccs) {
    const set = new Set((ccs || []).map((c) => String(c).replace(/\D/g, "")));
    const catalogo = (window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || [];
    return [...new Set(catalogo.filter((c) => set.has(String(c.id).replace(/\D/g, ""))).map((c) => String(c.idCompany != null ? c.idCompany : c.companyId || "")).filter(Boolean))];
  },

  /**
   * Alocações do realizado de jan até "ate" do ano: [{ cc, plano, gid, mes, valor (R$ com o sinal da DFC), empresa }].
   * Guarda em memória por (ano, ate, empresas) durante a sessão; forcar = true busca de novo.
   */
  /** A Visão DFC do Integra (OrcamentoDfcApp) é carregada sob demanda com as telas de Orçamento: garante que está na página. */
  async garantirModulos() {
    if ((typeof OrcamentoDfcApp !== "undefined" || window.OrcamentoDfcApp) && (window.FluxoCaixaApp || typeof FluxoCaixaApp !== "undefined")) return;
    if (typeof window.crmCarregarGrupoSobDemanda === "function") { try { await window.crmCarregarGrupoSobDemanda("orcamento"); } catch (e) { /* segue e o erro aparece abaixo */ } }
  },
  async buscar(ano, ate, empresas, forcar) {
    await this.garantirModulos();
    const { fluxo, dfc } = this.modulos();
    const emp = [...new Set((empresas || []).map(String).filter(Boolean))].sort();
    if (!emp.length) throw new Error("Nenhuma empresa para consultar o realizado.");
    if (!(ate >= 1)) return { alocacoes: [], movimentos: 0, empresas: emp, ate: 0 };
    const chave = `${ano}|${ate}|${emp.join(",")}`;
    if (!forcar && this._cache[chave]) return this._cache[chave];
    if (typeof fluxo.ensureCategories === "function") await fluxo.ensureCategories();
    const byId = {};
    this.grupos().forEach((g) => { if (g && g.id) byId[g.id] = g; });
    const ultimo = new Date(Number(ano), ate, 0).getDate();
    const movs = await fluxo.buscarMovimentos(`${ano}-01-01`, `${ano}-${String(ate).padStart(2, "0")}-${String(ultimo).padStart(2, "0")}`, emp);
    const alocacoes = [];
    for (let n = 0; n < (movs || []).length; n++) {
      const mov = movs[n];
      (fluxo.allocate(mov, 1) || []).forEach((x) => {
        if (!x) return;
        const gid = dfc.grupoDaConta(x.categoryId, x.categoryName);
        const node = gid && byId[gid];
        if (!node) return; // conta fora da visão DFC (ex.: transferência): mesma regra da DFC do Integra
        const valor = fluxo.signedAmount(node, x.categoryId, x.categoryName, x.amount, x.reducer, x.categoryType, x.mov);
        if (!valor) return;
        alocacoes.push({
          cc: String(typeof fluxo.ccIdOf === "function" ? fluxo.ccIdOf(x.costCenterId) : x.costCenterId || "").replace(/\D/g, ""),
          plano: String(x.categoryId || "").replace(/\D/g, ""),
          gid, mes: Number(String(x.month || "").slice(5, 7)), valor, empresa: String(mov.companyId || ""), i: n, nome: String(x.categoryName || "")
        });
      });
      if (n && n % 250 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    const out = { alocacoes, movimentos: (movs || []).length, empresas: emp, ate, lista: movs || [] };
    this._cache[chave] = out;
    return out;
  }
};

/**
 * Realizado GRAVADO dos anos fechados (02/12/2026): ler o caixa de um ano inteiro de uma empresa no Sienge leva até 1–2 minutos
 * (a empresa 1 tem ~100 mil movimentos por ano). Ano fechado quase não muda, então o resumo (soma por centro, plano, grupo e mês,
 * pela mesma regra de buscar) fica gravado no banco do Integra, em orion_realizado_resumo/e<empresa>_<ano>, e as telas leem dali.
 * - Só anos anteriores ao atual. O ano atual continua lido na hora.
 * - O resumo não tem o detalhe de cada movimento: serve para as somas (Acompanhamento de empreendimentos, ano anterior da DFC,
 *   Viabilidade × realizado). Quem precisa abrir o movimento continua usando buscar().
 * - Se a visão DFC mudar (grupos ou contas), a assinatura muda e o resumo é refeito na próxima leitura.
 * - forcar = true relê no Sienge e regrava (uma vez por sessão para cada empresa e ano).
 * Devolve { alocacoes: [{ cc, plano, gid, mes, valor, empresa, nome }], movimentos, empresas, ate: 12, gravado, em }.
 */
OrionRealizado.VERSAO_RESUMO = 1;
OrionRealizado._resumos = {};
OrionRealizado._forcados = {};
OrionRealizado.assinaturaVisao = function () {
  const g = (this.grupos() || []).map((x) => [x.id, x.parentId || "", x.type || "", (x.accounts || []).map(String).sort().join(","), x.sign || x.sinal || ""].join(":")).sort().join("|");
  let h = 0; for (let i = 0; i < g.length; i++) { h = (h * 31 + g.charCodeAt(i)) | 0; }
  return this.VERSAO_RESUMO + "-" + (h >>> 0).toString(36) + "-" + g.length;
};
OrionRealizado.buscarResumo = async function (ano, empresa, forcar) {
  const emp = String(empresa || "").replace(/\D/g, ""), a = Number(ano);
  if (!emp) throw new Error("Empresa não informada para o realizado gravado.");
  if (!(a < new Date().getFullYear())) { const r = await this.buscarRapido(a, this.ateMes(a), [emp], forcar); return Object.assign({}, r, { gravado: false }); } // ano atual: meses fechados gravados
  const id = `e${emp}_${a}`, ass = this.assinaturaVisao();
  const mem = this._resumos[id];
  if (mem && mem.ass === ass && (!forcar || this._forcados[id])) return mem.res;
  const B = window.OrionBanco;
  const montar = (d) => {
    const nomes = d.nomes || [];
    let linhas = [];
    try { linhas = JSON.parse(d.linhas || "[]"); } catch (e) { linhas = []; }
    return { alocacoes: linhas.map((l) => ({ cc: String(l[0]), plano: String(l[1]), gid: l[2] || null, mes: Number(l[3]), valor: Number(l[4]) / 100, empresa: emp, nome: nomes[l[5]] || "" })), movimentos: Number(d.movimentos) || 0, empresas: [emp], ate: 12, gravado: true, em: d.em || "" };
  };
  if (!forcar && B && B.db) {
    try {
      const s = await B.getDoc(B.doc(B.db, "orion_realizado_resumo", id));
      const d = s && s.exists() ? s.data() : null;
      if (d && d.assinatura === ass && Number(d.ano) === a) { const res = montar(d); this._resumos[id] = { ass, res }; return res; }
    } catch (e) { /* lê do Sienge */ }
  }
  const r = await this.buscar(a, 12, [emp], true);
  const m = new Map(), nomes = [], idxNome = new Map();
  (r.alocacoes || []).forEach((x) => {
    const k = x.cc + "|" + x.plano + "|" + (x.gid || "") + "|" + x.mes + "|" + (x.nome || "");
    m.set(k, (m.get(k) || 0) + (Number(x.valor) || 0));
  });
  const linhas = [];
  m.forEach((v, k) => {
    const p = k.split("|"), nome = p.slice(4).join("|");
    if (!idxNome.has(nome)) { idxNome.set(nome, nomes.length); nomes.push(nome); }
    const c = Math.round(v * 100);
    if (c) linhas.push([p[0], p[1], p[2], Number(p[3]), c, idxNome.get(nome)]);
  });
  // o detalhe de cada movimento não fica na memória (um ano da empresa 1 tem ~100 mil): só o resumo
  Object.keys(this._cache).forEach((k) => { if (k.indexOf(`${a}|12|`) === 0 && k.split("|")[2] === emp) delete this._cache[k]; });
  const doc = { empresa: emp, ano: a, assinatura: ass, movimentos: r.movimentos || 0, n: linhas.length, nomes, linhas: JSON.stringify(linhas), em: new Date().toISOString(), por: (window.OrionStore && OrionStore.usuario && OrionStore.usuario()) || "" };
  if (B && B.db) { try { await B.setDoc(B.doc(B.db, "orion_realizado_resumo", id), doc); } catch (e) { console.warn("[OrionRealizado] não gravei o resumo", id, e); } }
  const res = montar(doc);
  this._resumos[id] = { ass, res };
  if (forcar) this._forcados[id] = true;
  return res;
};
/**
 * Alocações de um intervalo de meses (de..ate) do ano, pela mesma regra de buscar() — para ler só os meses que faltam.
 * Devolve { alocacoes (com i apontando para lista), lista, movimentos }.
 */
OrionRealizado.buscarPeriodo = async function (ano, de, ate, empresas) {
  const { fluxo, dfc } = this.modulos();
  const emp = [...new Set((empresas || []).map(String).filter(Boolean))].sort();
  if (!emp.length || !(ate >= de) || !(de >= 1)) return { alocacoes: [], lista: [], movimentos: 0 };
  if (typeof fluxo.ensureCategories === "function") await fluxo.ensureCategories();
  const byId = {};
  this.grupos().forEach((g) => { if (g && g.id) byId[g.id] = g; });
  const ultimo = new Date(Number(ano), ate, 0).getDate();
  const movs = await fluxo.buscarMovimentos(`${ano}-${String(de).padStart(2, "0")}-01`, `${ano}-${String(ate).padStart(2, "0")}-${String(ultimo).padStart(2, "0")}`, emp);
  const alocacoes = [];
  for (let n = 0; n < (movs || []).length; n++) {
    const mov = movs[n];
    (fluxo.allocate(mov, 1) || []).forEach((x) => {
      if (!x) return;
      const gid = dfc.grupoDaConta(x.categoryId, x.categoryName);
      const node = gid && byId[gid];
      if (!node) return;
      const valor = fluxo.signedAmount(node, x.categoryId, x.categoryName, x.amount, x.reducer, x.categoryType, x.mov);
      if (!valor) return;
      const mes = Number(String(x.month || "").slice(5, 7));
      if (!(mes >= de && mes <= ate)) return;
      alocacoes.push({ cc: String(typeof fluxo.ccIdOf === "function" ? fluxo.ccIdOf(x.costCenterId) : x.costCenterId || "").replace(/\D/g, ""), plano: String(x.categoryId || "").replace(/\D/g, ""), gid, mes, valor, empresa: String(mov.companyId || ""), i: n, nome: String(x.categoryName || "") });
    });
    if (n && n % 250 === 0) await new Promise((r) => setTimeout(r, 0));
  }
  return { alocacoes, lista: movs || [], movimentos: (movs || []).length };
};

/** Soma alocações (sem detalhe) por centro, plano, grupo, mês e nome, em linhas compactas [cc, plano, gid, mes, centavos, nome]. */
OrionRealizado.compactar = function (alocs, nomes, idxNome) {
  const m = new Map();
  (alocs || []).forEach((x) => { const k = x.cc + "|" + x.plano + "|" + (x.gid || "") + "|" + x.mes + "|" + (x.nome || ""); m.set(k, (m.get(k) || 0) + (Number(x.valor) || 0)); });
  const linhas = [];
  m.forEach((v, k) => {
    const p = k.split("|"), nome = p.slice(4).join("|");
    if (!idxNome.has(nome)) { idxNome.set(nome, nomes.length); nomes.push(nome); }
    const c = Math.round(v * 100);
    if (c) linhas.push([p[0], p[1], p[2], Number(p[3]), c, idxNome.get(nome)]);
  });
  return linhas;
};

/**
 * Realizado rápido (02/12/2026): ano fechado = resumo gravado; ano atual = os meses fechados até o penúltimo ficam gravados por
 * empresa (orion_realizado_resumo/e<empresa>_<ano>_corrente, só os meses que faltam são lidos e acrescentados) e o último mês
 * fechado é lido na hora (lançamentos atrasados ainda entram). As somas são as mesmas de buscar(). O detalhe de cada movimento
 * só existe no mês lido na hora; res.carregarDetalhe() lê o período inteiro no Sienge e completa res (para quem abre o detalhe).
 */
OrionRealizado.buscarRapido = function (ano, ate, empresas, forcar, opts) {
  // em memória por 10 minutos (o Dashboard calcula várias telas seguidas com os mesmos filtros: lê o Sienge uma vez só)
  const emp0 = [...new Set((empresas || []).map(String).filter(Boolean))].sort();
  const guardar = !!(opts && opts.guardarMes);
  const chave = `${ano}|${ate}|${emp0.join(",")}${guardar ? "|g" : ""}`;
  this._rapido = this._rapido || {};
  const m = this._rapido[chave];
  if (!forcar && m && Date.now() - m.em < 10 * 60000) return m.p;
  const p = this._buscarRapido(ano, ate, empresas, forcar, guardar);
  this._rapido[chave] = { em: Date.now(), p };
  p.catch(() => { if (this._rapido[chave] && this._rapido[chave].p === p) delete this._rapido[chave]; });
  return p;
};
OrionRealizado._buscarRapido = async function (ano, ate, empresas, forcar, guardar) {
  await this.garantirModulos();
  const a = Number(ano), atual = new Date().getFullYear();
  const emp = [...new Set((empresas || []).map(String).filter(Boolean))].sort();
  if (!emp.length || !(ate >= 1)) return { alocacoes: [], movimentos: 0, empresas: emp, ate: 0, lista: [] };
  if (a < atual) {
    const r = await this.buscarResumoEmpresas(a, emp, forcar);
    const alocacoes = ate >= 12 ? r.alocacoes : r.alocacoes.filter((x) => x.mes <= ate);
    const res = Object.assign({}, r, { alocacoes, ate, empresas: emp, parcial: true, lista: [] });
    res.carregarDetalhe = () => this.completarDetalhe(res, a, ate, emp);
    return res;
  }
  if (a > atual) return { alocacoes: [], movimentos: 0, empresas: emp, ate: 0, lista: [] };
  const k = Math.max(0, ate - 1), B = window.OrionBanco, ass = this.assinaturaVisao();
  const todas = [], movTot = { n: 0 };
  for (const e of emp) {
    const id = `e${e}_${a}_corrente`;
    let d = null;
    if (!forcar && B && B.db && k >= 1) { try { const s = await B.getDoc(B.doc(B.db, "orion_realizado_resumo", id)); d = s && s.exists() ? s.data() : null; } catch (err) { d = null; } }
    // 03/12/2026: o gravado pode ter mais meses do que esta tela pede (outra tela usa o mês corrente como fechado): usa só os
    // meses que servem (filtro mes <= k abaixo) e não relê nem regrava. Antes isso descartava o gravado e relia o ano inteiro.
    if (d && (d.assinatura !== ass || Number(d.ano) !== a || !(Number(d.ate) >= 1))) d = null;
    let nomes = d ? d.nomes || [] : [], linhas = [];
    if (d) { try { linhas = JSON.parse(d.linhas || "[]"); } catch (err) { linhas = []; } }
    const feito = d ? Number(d.ate) || 0 : 0;
    if (k > feito) {
      const novo = await this.buscarPeriodo(a, feito + 1, k, [e]);
      const idx = new Map(nomes.map((n, i) => [n, i]));
      linhas = linhas.concat(this.compactar(novo.alocacoes, nomes, idx));
      movTot.n += novo.movimentos;
      const doc = { empresa: e, ano: a, ate: k, assinatura: ass, n: linhas.length, nomes, linhas: JSON.stringify(linhas), movimentos: (d ? Number(d.movimentos) || 0 : 0) + novo.movimentos, em: new Date().toISOString(), por: (window.OrionStore && OrionStore.usuario && OrionStore.usuario()) || "" };
      if (B && B.db) { try { await B.setDoc(B.doc(B.db, "orion_realizado_resumo", id), doc); } catch (err) { console.warn("[OrionRealizado] não gravei", id, err); } }
    } else if (d) movTot.n += Number(d.movimentos) || 0;
    linhas.forEach((l) => { if (Number(l[3]) <= k) todas.push({ cc: String(l[0]), plano: String(l[1]), gid: l[2] || null, mes: Number(l[3]), valor: Number(l[4]) / 100, empresa: e, nome: nomes[l[5]] || "" }); });
  }
  // último mês (o corrente): nas telas que pedem (guardarMes, hoje os DFCs) fica guardado por até 3 horas (botão "Atualizar mês corrente" relê); o que não estiver guardado é lido na hora, com o detalhe
  const vivo = guardar ? await this.mesVivo(a, k + 1, ate, emp, ass, forcar) : { guardadas: [], lido: await this.buscarPeriodo(a, k + 1, ate, emp), movimentos: 0, em: new Date().toISOString() };
  vivo.guardadas.forEach((x) => todas.push(x));
  const ult = vivo.lido;
  const base = todas.length;
  ult.alocacoes.forEach((x) => todas.push(x));
  const res = { alocacoes: todas, lista: ult.lista, movimentos: movTot.n + vivo.movimentos + ult.movimentos, empresas: emp, ate, gravado: true, parcial: k >= 1 || vivo.guardadas.length > 0, primeiroComDetalhe: base, vivoEm: vivo.em, vivoDe: k + 1 };
  res.carregarDetalhe = () => this.completarDetalhe(res, a, ate, emp);
  return res;
};
/**
 * Mês corrente guardado (03/12/2026): ler no Sienge o mês que ainda está aberto leva ~3 s por empresa, mesmo com poucos
 * movimentos. A soma desse mês fica em orion_realizado_resumo/e<empresa>_<ano>_vivo por até 3 horas; depois disso, ou quando
 * alguém clica em "Atualizar mês corrente", é lida de novo. Devolve { guardadas (sem detalhe), lido (com detalhe), movimentos, em }.
 */
OrionRealizado.VIVO_HORAS = 3;
OrionRealizado.atualizarMesCorrente = function () { this._vivoDesde = Date.now(); this._rapido = {}; };
OrionRealizado.mesVivo = async function (a, de, ate, emp, ass, forcar) {
  const vazio = { alocacoes: [], lista: [], movimentos: 0 };
  if (!(ate >= de)) return { guardadas: [], lido: vazio, movimentos: 0, em: "" };
  const B = window.OrionBanco, limite = Math.max(Date.now() - this.VIVO_HORAS * 3600000, this._vivoDesde || 0);
  const guardadas = [], faltam = [];
  let movimentos = 0, em = "";
  for (const e of emp) {
    let d = null;
    if (!forcar && B && B.db) { try { const s = await B.getDoc(B.doc(B.db, "orion_realizado_resumo", `e${e}_${a}_vivo`)); d = s && s.exists() ? s.data() : null; } catch (err) { d = null; } }
    if (d && d.assinatura === ass && Number(d.ano) === a && Number(d.de) === de && Number(d.ate) === ate && Date.parse(d.em) >= limite) {
      let linhas = []; try { linhas = JSON.parse(d.linhas || "[]"); } catch (err) { linhas = []; }
      const nomes = d.nomes || [];
      linhas.forEach((l) => guardadas.push({ cc: String(l[0]), plano: String(l[1]), gid: l[2] || null, mes: Number(l[3]), valor: Number(l[4]) / 100, empresa: e, nome: nomes[l[5]] || "" }));
      movimentos += Number(d.movimentos) || 0;
      if (!em || d.em < em) em = d.em;
    } else faltam.push(e);
  }
  let lido = vazio;
  if (faltam.length) {
    lido = await this.buscarPeriodo(a, de, ate, faltam);
    const agora = new Date().toISOString();
    if (!em) em = agora;
    for (const e of faltam) {
      const nomes = [], idx = new Map();
      const minhas = lido.alocacoes.filter((x) => String(x.empresa) === String(e));
      const linhas = this.compactar(minhas, nomes, idx);
      const nMov = lido.lista.filter((m) => String(m.companyId) === String(e)).length;
      const doc = { empresa: e, ano: a, de, ate, assinatura: ass, n: linhas.length, nomes, linhas: JSON.stringify(linhas), movimentos: nMov, em: agora, por: (window.OrionStore && OrionStore.usuario && OrionStore.usuario()) || "" };
      if (B && B.db) { try { await B.setDoc(B.doc(B.db, "orion_realizado_resumo", `e${e}_${a}_vivo`), doc); } catch (err) { console.warn("[OrionRealizado] não gravei o mês corrente", e, err); } }
    }
  }
  return { guardadas, lido, movimentos, em };
};
/** Troca o resumo pelo realizado completo do Sienge (com o detalhe de cada movimento), no mesmo objeto. */
OrionRealizado.completarDetalhe = async function (res, ano, ate, emp) {
  if (res.detalheCompleto) return res;
  const r = await this.buscar(ano, ate, emp);
  res.alocacoes = r.alocacoes; res.lista = r.lista; res.movimentos = r.movimentos; res.parcial = false; res.detalheCompleto = true;
  return res;
};

/** Resumo de várias empresas no mesmo ano (soma as listas). */
OrionRealizado.buscarResumoEmpresas = async function (ano, empresas, forcar) {
  const out = { alocacoes: [], movimentos: 0, empresas: [], ate: 12, gravado: true };
  // 03/12/2026: ano atual (o "ano anterior" de quem olha o ano seguinte): todas as empresas numa leitura só, em vez de uma por uma
  if (!(Number(ano) < new Date().getFullYear())) {
    const emp = [...new Set((empresas || []).map(String).filter(Boolean))];
    const r = await this.buscarRapido(Number(ano), this.ateMes(ano), emp, forcar, { guardarMes: true }); // último mês guardado por até 3 h
    return Object.assign({}, r, { gravado: false });
  }
  for (const e of [...new Set((empresas || []).map(String).filter(Boolean))]) {
    const r = await this.buscarResumo(ano, e, forcar);
    for (let i = 0; i < r.alocacoes.length; i++) out.alocacoes.push(r.alocacoes[i]);
    out.movimentos += r.movimentos || 0; out.empresas.push(e); if (!r.gravado) out.gravado = false;
  }
  return out;
};

/** Linhas do realizado (pagamentos e recebimentos do caixa) de um resultado de buscar(), para o detalhe das telas.
 * filtro(alocacao) escolhe as alocações; sinal -1 mostra saídas como positivas. Só lê o que já está em memória. */
OrionRealizado.detalhe = function (res, filtro, sinal) {
  const s = sinal == null ? 1 : sinal;
  const lista = (res && res.lista) || [];
  return ((res && res.alocacoes) || []).filter(filtro).map((a) => {
    const m = lista[a.i] || {};
    return {
      data: String(m.bankMovementDate || m.paymentDate || m.date || "").slice(0, 10),
      credor: m.creditorName || (m.creditor && m.creditor.name) || m.customerName || "",
      documento: [m.documentIdentificationId || m.documentId, m.documentIdentificationNumber || m.documentNumber].filter(Boolean).join(" "),
      doc_nome: m.documentIdentificationName || m.documentIdentificationId || m.documentId || m.title || "",
      doc_numero: String(m.documentIdentificationNumber || m.documentNumber || ""),
      // departamento do título: com rateio no Sienge, todos com o % (16/12/2026, item 1 aprovado: "Marketing 60% · Vendas 40%")
      autorizacao: (() => { const l = OrionRealizado.departamentosSienge(m); return l.length > 1 ? l.map((x) => `${x.nome} ${Math.round(x.frac * 100)}%`).join(" · ") : ((l[0] || {}).nome || ""); })(),
      semRateio: !OrionRealizado.temRateio(m) && !!OrionRealizado.departamentoSienge(m), // só a autorização: fica inteiro num departamento
      i: a.i,
      titulo: m.billId || "",
      parcela: m.installmentNumber || m.installmentId || "",
      empresa: a.empresa, cc: a.cc, plano: a.plano, mes: a.mes, valor: a.valor * s
    };
  }).sort((x, y) => (x.data < y.data ? -1 : x.data > y.data ? 1 : 0));
};
/** Departamento do título no Sienge, como o Órion (sienge_outcome_parse.authorization_name): o de maior rateio em
 * departamentCosts (nome do campo no movimento bancário; departamentsCosts no /outcome); senão o 1º de authorizations.
 * Devolve { id, nome } ou null (ex.: transferência, tarifa sem título). */
OrionRealizado.departamentoSienge = function (m) {
  if (!m) return null;
  let melhor = null;
  (m.departamentCosts || m.departamentsCosts || m.departmentsCosts || m.departmentCosts || []).forEach((d) => {
    if (!d) return;
    const nome = String(d.name || d.departamentName || d.departmentName || "").trim();
    const id = d.id != null ? d.id : (d.departamentId != null ? d.departamentId : d.departmentId);
    const r = Number(d.rate) || 0;
    if ((nome || id != null) && (!melhor || r > melhor.r)) melhor = { id: id == null ? "" : String(id), nome, r };
  });
  if (melhor) return { id: melhor.id, nome: melhor.nome };
  const au = (m.authorizations || []).find((x) => x && (x.name || x.departmentName));
  return au ? { id: "", nome: String(au.name || au.departmentName).trim() } : null;
};
/** Há rateio por departamento no título (departamentCosts com algum %)? */
OrionRealizado.temRateio = function (m) {
  return !!m && (m.departamentCosts || m.departamentsCosts || m.departmentsCosts || m.departmentCosts || []).some((d) => d && Number(d.rate) > 0);
};
/** Rateio do título por departamento do Sienge (16/12/2026, item 1 aprovado pelo Marcelo; decisão de antes: "título rateado
 * segue o rateio da API do Sienge"): [{ id, nome, frac }] com as frações somando 1 (rate ÷ soma dos rates). Sem rate
 * (só a autorização, ou rates zerados): o departamentoSienge inteiro (frac 1). Sem nada: []. */
OrionRealizado.departamentosSienge = function (m) {
  if (!m) return [];
  const por = new Map();
  let soma = 0;
  (m.departamentCosts || m.departamentsCosts || m.departmentsCosts || m.departmentCosts || []).forEach((d) => {
    if (!d) return;
    const nome = String(d.name || d.departamentName || d.departmentName || "").trim();
    const id = d.id != null ? d.id : (d.departamentId != null ? d.departamentId : d.departmentId);
    const r = Number(d.rate) || 0;
    if (!(r > 0) || !(nome || id != null)) return;
    const k = (id == null ? "" : String(id)) + "\u0001" + nome, x = por.get(k) || { id: id == null ? "" : String(id), nome, r: 0 };
    x.r += r; soma += r; por.set(k, x);
  });
  if (por.size && soma > 0) return [...por.values()].sort((a, b) => b.r - a.r).map((x) => ({ id: x.id, nome: x.nome, frac: x.r / soma }));
  const s = this.departamentoSienge(m);
  return s ? [{ id: s.id, nome: s.nome, frac: 1 }] : [];
};
/**
 * Realizado com o departamento do título, gravado (10/12/2026, pedido do Marcelo: a tela por área com departamento
 * levava minutos porque lia todos os movimentos no Sienge a cada vez). Mesmo padrão de buscarRapido: os meses fechados
 * ficam somados por empresa em orion_realizado_resumo/e<empresa>_<ano>_dep (só os meses que faltam são lidos e acrescentados);
 * o último mês fechado do ano atual fica em e<empresa>_<ano>_dep_vivo por até 3 horas. Cada linha leva o departamento do
 * Sienge (id e nome), não o do Integra: o de-para do cadastro de Departamentos vale na hora.
 * Rateio proporcional (16/12/2026, item 1 aprovado): o valor de cada alocação é dividido entre os departamentos do rateio do
 * título (departamentosSienge), uma linha por departamento; o total não muda. Por isso os resumos passaram a _dep2 /
 * _dep2_vivo (assinatura "-dep2"): os _dep antigos (maior rateio) ficam no banco, sem uso.
 * Sem título, credor ou cliente. Devolve { alocacoes: [{cc, plano, gid, mes, valor, empresa, nome, dep: {id, nome} | null}], movimentos, lido }.
 */
OrionRealizado.compactarDept = function (alocs, lista, nomes, idxNome, deps, idxDep) {
  const m = new Map();
  (alocs || []).forEach((x) => {
    const ds = this.departamentosSienge(lista[x.i]), v = Number(x.valor) || 0;
    (ds.length ? ds : [null]).forEach((s) => {
      const dk = s ? s.id + "\u0001" + s.nome : "";
      const k = [x.cc, x.plano, x.gid || "", x.mes, x.nome || "", dk].join("\u0002");
      m.set(k, (m.get(k) || 0) + v * (s ? s.frac : 1));
    });
  });
  const linhas = [];
  m.forEach((v, k) => {
    const p = k.split("\u0002"), c = Math.round(v * 100);
    if (!c) return;
    if (!idxNome.has(p[4])) { idxNome.set(p[4], nomes.length); nomes.push(p[4]); }
    let di = -1;
    if (p[5]) { if (!idxDep.has(p[5])) { idxDep.set(p[5], deps.length); deps.push(p[5]); } di = idxDep.get(p[5]); }
    linhas.push([p[0], p[1], p[2], Number(p[3]), c, idxNome.get(p[4]), di]);
  });
  return linhas;
};
OrionRealizado.buscarRapidoDept = function (ano, ate, empresas, forcar) {
  const emp0 = [...new Set((empresas || []).map(String).filter(Boolean))].sort();
  const chave = `${ano}|${ate}|${emp0.join(",")}`;
  this._rapidoDept = this._rapidoDept || {};
  const m = this._rapidoDept[chave];
  if (!forcar && m && Date.now() - m.em < 10 * 60000) return m.p;
  const p = this._buscarRapidoDept(Number(ano), Number(ate), emp0, forcar);
  this._rapidoDept[chave] = { em: Date.now(), p };
  p.catch(() => { if (this._rapidoDept[chave] && this._rapidoDept[chave].p === p) delete this._rapidoDept[chave]; });
  return p;
};
/** Há resumo com departamento gravado para todas as empresas? (só para o texto de espera da tela) */
OrionRealizado.temResumoDept = async function (ano, empresas) {
  const B = window.OrionBanco;
  if (!B || !B.db) return false;
  try {
    for (const e of empresas || []) { const s = await B.getDoc(B.doc(B.db, "orion_realizado_resumo", `e${e}_${ano}_dep2`)); if (!(s && s.exists())) return false; }
    return true;
  } catch (err) { return false; }
};
OrionRealizado._buscarRapidoDept = async function (a, ate, emp, forcar) {
  await this.garantirModulos();
  const atual = new Date().getFullYear();
  if (!emp.length || !(ate >= 1) || a > atual) return { alocacoes: [], movimentos: 0, empresas: emp, ate: 0 };
  const B = window.OrionBanco, ass = this.assinaturaVisao() + "-dep2", quem = (window.OrionStore && OrionStore.usuario && OrionStore.usuario()) || "";
  const k = a < atual ? ate : Math.max(0, ate - 1); // meses gravados; o último mês do ano atual vai para o _dep_vivo
  const ler = async (id) => { if (forcar || !B || !B.db) return null; try { const s = await B.getDoc(B.doc(B.db, "orion_realizado_resumo", id)); return s && s.exists() ? s.data() : null; } catch (err) { return null; } };
  const gravar = async (id, doc) => { if (B && B.db) { try { await B.setDoc(B.doc(B.db, "orion_realizado_resumo", id), doc); } catch (err) { console.warn("[OrionRealizado] não gravei", id, err); } } };
  const abrir = (d) => { let l = []; try { l = JSON.parse(d.linhas || "[]"); } catch (err) { l = []; } return l; };
  const todas = [];
  const soltar = (linhas, nomes, deps, e, ateMes, deMes) => linhas.forEach((l) => {
    const mes = Number(l[3]);
    if (mes > ateMes || (deMes && mes < deMes)) return;
    const dk = l[6] >= 0 ? String(deps[l[6]] || "") : "", q = dk.indexOf("\u0001");
    todas.push({ cc: String(l[0]), plano: String(l[1]), gid: l[2] || null, mes, valor: Number(l[4]) / 100, empresa: e, nome: nomes[l[5]] || "", dep: dk ? { id: dk.slice(0, q), nome: dk.slice(q + 1) } : null });
  });
  let movimentos = 0, lido = 0;
  // meses fechados: empresas com o mesmo mês gravado leem juntas os meses que faltam
  const est = {};
  for (const e of emp) {
    let d = k >= 1 ? await ler(`e${e}_${a}_dep2`) : null;
    if (d && (d.assinatura !== ass || Number(d.ano) !== a)) d = null;
    est[e] = { d, feito: d ? Number(d.ate) || 0 : 0 };
  }
  const grupos = {};
  emp.forEach((e) => { const f = est[e].feito; if (k > f) (grupos[f] = grupos[f] || []).push(e); });
  for (const f of Object.keys(grupos)) {
    const es = grupos[f], novo = await this.buscarPeriodo(a, Number(f) + 1, k, es);
    lido += es.length;
    for (const e of es) {
      const d = est[e].d, nomes = d ? d.nomes || [] : [], deps = d ? d.deps || [] : [];
      const linhas = (d ? abrir(d) : []).concat(this.compactarDept(novo.alocacoes.filter((x) => String(x.empresa) === e), novo.lista, nomes, new Map(nomes.map((n, i) => [n, i])), deps, new Map(deps.map((n, i) => [n, i]))));
      const nMov = (d ? Number(d.movimentos) || 0 : 0) + novo.lista.filter((x) => String(x.companyId) === e).length;
      const doc = { empresa: e, ano: a, ate: k, assinatura: ass, n: linhas.length, nomes, deps, linhas: JSON.stringify(linhas), movimentos: nMov, em: new Date().toISOString(), por: quem };
      await gravar(`e${e}_${a}_dep2`, doc);
      est[e] = { d: doc, feito: k };
    }
  }
  emp.forEach((e) => { const d = est[e].d; if (d) { soltar(abrir(d), d.nomes || [], d.deps || [], e, k); movimentos += Number(d.movimentos) || 0; } });
  // último mês do ano atual: guardado por até 3 horas
  if (ate > k) {
    const limite = Math.max(Date.now() - this.VIVO_HORAS * 3600000, this._vivoDesde || 0), faltam = [];
    for (const e of emp) {
      const d = await ler(`e${e}_${a}_dep2_vivo`);
      if (d && d.assinatura === ass && Number(d.ano) === a && Number(d.de) === k + 1 && Number(d.ate) === ate && Date.parse(d.em) >= limite) { soltar(abrir(d), d.nomes || [], d.deps || [], e, ate, k + 1); movimentos += Number(d.movimentos) || 0; }
      else faltam.push(e);
    }
    if (faltam.length) {
      const novo = await this.buscarPeriodo(a, k + 1, ate, faltam), agora = new Date().toISOString();
      lido += faltam.length;
      for (const e of faltam) {
        const nomes = [], deps = [];
        const linhas = this.compactarDept(novo.alocacoes.filter((x) => String(x.empresa) === e), novo.lista, nomes, new Map(), deps, new Map());
        const nMov = novo.lista.filter((x) => String(x.companyId) === e).length;
        await gravar(`e${e}_${a}_dep2_vivo`, { empresa: e, ano: a, de: k + 1, ate, assinatura: ass, n: linhas.length, nomes, deps, linhas: JSON.stringify(linhas), movimentos: nMov, em: agora, por: quem });
        soltar(linhas, nomes, deps, e, ate, k + 1); movimentos += nMov;
      }
    }
  }
  return { alocacoes: todas, movimentos, empresas: emp, ate, gravado: true, lido };
};
window.OrionRealizado = OrionRealizado;
