// DFC do orçamento 2027. A visão de receitas (OrcamentoApp) não passa por aqui.
const OrcamentoDfcApp = {
  LS: "crm_orcamento_dfc_2027",
  LS_V1: "crm_orcamento_dfc_2027_v1",
  LS_V2: "crm_orcamento_dfc_2027_v2",
  LS_SALDO: "orc_dfc_balancete_v1",
  MESES: ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"],
  selectedCompanyIds: [],
  selectedCcIds: [],
  selectedPlanIds: [],
  selectedGrupoIds: [],
  companyDropOpen: false,
  companyQuery: "",
  ccDropOpen: false,
  ccQuery: "",
  planDropOpen: false,
  planQuery: "",
  grupoDropOpen: false,
  grupoQuery: "",
  expanded: new Set(),
  _expandInited: false,
  expanded2: new Set(),
  _expand2Inited: false,
  visao: "1",
  versao: "1",
  _v1: null,
  _v2: null,
  _custom: null,
  _pronto: false,
  busy: false,
  erro: "",
  varRs: false,
  varPct: false,

  esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },

  money(n) {
    const v = Number(n) || 0;
    if (Math.abs(v) < 0.005) return "—";
    const abs = Math.abs(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return v < 0 ? "-" + abs : abs;
  },

  mil(n) {
    const v = Number(n) || 0;
    if (Math.abs(v) < 0.5) return "—";
    const milhar = v / 1000;
    const abs = Math.abs(milhar);
    const texto = abs >= 100
      ? Math.round(abs).toLocaleString("pt-BR")
      : abs.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
    return v < 0 ? "-" + texto : texto;
  },

  pct(orc, real) {
    const b = Number(real) || 0;
    if (Math.abs(b) < 0.005) return "—";
    const p = ((Number(orc) || 0) - b) / Math.abs(b) * 100;
    const texto = Math.abs(p) >= 10
      ? Math.round(p).toLocaleString("pt-BR")
      : p.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
    return (p > 0 ? "+" : "") + texto + "%";
  },

  celCmp(orc, real, prev, sep, chave) {
    const o = Number(orc) || 0;
    const b = Number(real) || 0;
    const d = o - b;
    const titulo = (prev ? "Previsão 2026 " : "2026 ") + this.money(b) + " · Orçado 2027 " + this.money(o) + " · Variação " + this.money(d);
    const neg = d < -0.005 ? " orc-dfc-neg" : "";
    const edge = sep ? " orc-dfc-sep" : "";
    const abre = chave && !prev;
    const cls2026 = [edge.trim(), abre ? "orc-dfc-abre" : ""].filter(Boolean).join(" ");
    const marca = abre ? ` data-orc-2026="${this.esc(chave)}"` : "";
    const dica = this.esc(titulo + (abre ? " · Ver lançamentos" : ""));
    return `<td class="${cls2026}"${marca} title="${dica}">${this.money(b)}</td><td title="${this.esc(titulo)}">${this.money(o)}</td><td class="${(neg + edge).trim()}" title="${this.esc(titulo)}">${this.money(d)}</td><td title="${this.esc(titulo)}">${this.pct(o, b)}</td>`;
  },

  norm(s) {
    return String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toUpperCase();
  },

  lerPack(chave) {
    try {
      const raw = localStorage.getItem(chave);
      if (!raw) return null;
      const pack = JSON.parse(raw);
      if (!pack || !Array.isArray(pack.lines) || !pack.lines.length) return null;
      return pack;
    } catch (e) {
      return null;
    }
  },

  gravarChave(chave, pack) {
    const native = window._nativeLocalStorageSetItem || localStorage.setItem.bind(localStorage);
    try { native.call(localStorage, chave, JSON.stringify(pack)); } catch (e) {}
  },

  copiarPack(pack, extra) {
    if (!pack || !Array.isArray(pack.lines) || !pack.lines.length) return null;
    return Object.assign({
      fileName: pack.fileName || "",
      savedAt: Number(pack.savedAt) || 0,
      year: 2027,
      lines: pack.lines
    }, extra || {});
  },

  maisNovo(a, b) {
    const ok = (p) => !!(p && Array.isArray(p.lines) && p.lines.length);
    if (!ok(a)) return ok(b) ? b : null;
    if (!ok(b)) return a;
    return Number(a.savedAt) >= Number(b.savedAt) ? a : b;
  },

  /* V2 na tela: a variação de 2027 compara com a V1. V1 sozinha continua contra 2026. */
  /** "2" = V2; "12" = V1 x V2 (V1 no lugar de 2026, V2 ao lado). */
  usaV2() {
    return (this.versao === "2" || this.versao === "12") && !!(this._v2 && Array.isArray(this._v2.lines) && this._v2.lines.length);
  },

  modoV1xV2() {
    return this.versao === "12" && this.comparando();
  },

  comparando() {
    return (this.versao === "2" || this.versao === "12")
      && this._v1 && Array.isArray(this._v1.lines) && this._v1.lines.length
      && this._v2 && Array.isArray(this._v2.lines) && this._v2.lines.length;
  },

  garantir() {
    if (this._pronto) return;
    this._pronto = true;
    const gravada = this.lerPack(this.LS_V1);
    if (gravada) {
      gravada.congelado = true;
      gravada.versao = "1";
      this._v1 = gravada;
    }
    this._v2 = this.lerPack(this.LS_V2);
    if (this._v2) this._v2.versao = "2";
    if (!this._v1) {
      const emb = window.ORCAMENTO_DFC_2027;
      this._v1 = this.maisNovo(this.lerPack(this.LS), emb && emb.lines ? emb : null);
    }
    if (this._v2 && !this._versaoEscolhida) this.versao = "2";
  },

  origem() {
    this.garantir();
    if (this.usaV2()) return this._v2;
    if (this._v1 && Array.isArray(this._v1.lines) && this._v1.lines.length) return this._v1;
    return window.ORCAMENTO_DFC_2027 || { fileName: "", lines: [] };
  },

  lines() {
    return this.origem().lines || [];
  },

  empresas() {
    const map = new Map();
    this.lines().forEach((l) => {
      const id = String(l.e || "");
      if (!id || map.has(id)) return;
      map.set(id, String(l.enome || ""));
    });
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  },

  empreendimentos() {
    const emp = new Set(this.selectedCompanyIds.map(String));
    const map = new Map();
    this.lines().forEach((l) => {
      if (emp.size && !emp.has(String(l.e))) return;
      const id = String(l.cc || "");
      if (!id || map.has(id)) return;
      map.set(id, String(l.en || ""));
    });
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  },

  linhasDoPacote(pack) {
    const emp = new Set(this.selectedCompanyIds.map(String));
    const cc = new Set(this.selectedCcIds.map(String));
    return ((pack && pack.lines) || []).filter((l) => {
      if (emp.size && !emp.has(String(l.e))) return false;
      if (cc.size && !cc.has(String(l.cc))) return false;
      if (!this.planOn(l.conta)) return false;
      return true;
    });
  },

  linhasFiltradas() {
    return this.linhasDoPacote(this.origem());
  },

  codigoPlano(conta) {
    const raw = String(conta || "").trim();
    if (!raw) return "";
    if (raw.indexOf(".") >= 0) return raw;
    if (/^\d+$/.test(raw) && raw.length >= 3) {
      const first = raw.charAt(0);
      let rest = raw.slice(1);
      if (rest.length % 2 === 1) rest = "0" + rest;
      return [first].concat(rest.match(/.{1,2}/g) || []).join(".");
    }
    return raw;
  },

  catalogoContas() {
    const plano = typeof PlanoFinanceiroApp !== "undefined" ? PlanoFinanceiroApp : null;
    const fluxo = typeof FluxoCaixaApp !== "undefined" ? FluxoCaixaApp : null;
    if (plano && Array.isArray(plano.categories) && plano.categories.length) return plano.categories;
    if (fluxo && Array.isArray(fluxo.categories) && fluxo.categories.length) return fluxo.categories;
    return [];
  },

  /* O filtro lista o plano inteiro. O empreendimento só restringe os valores da tabela. */
  /* Lista do filtro de plano financeiro. Com o filtro de Custos e despesas ligado, some só o plano dos grupos de
     custo/despesa desmarcados; receitas, impostos e as demais linhas continuam (antes sumiam junto). */
  planos() {
    const lista = this.planosTodos();
    if (!this.filtroGrupoLigado()) return lista;
    const sel = new Set((this.selectedGrupoIds || []).map(String));
    const grupos = new Set(this.gruposCustoDespesa().map((g) => String(g.id)));
    return lista.filter((p) => {
      const gid = String(this.grupoDaConta(p.id, p.name) || "");
      return !grupos.has(gid) || sel.has(gid);
    });
  },

  planosTodos() {
    const map = new Map();
    const add = (conta, nome) => {
      const id = this.codigoPlano(conta);
      if (!id) return;
      const n = String(nome || "").trim();
      if (!map.has(id)) map.set(id, n);
      else if (!map.get(id) && n) map.set(id, n);
    };
    this.catalogoContas().forEach((c) => {
      if (!c) return;
      add(c.id || c.code, c.name || c.description || c.financialCategoryName || "");
    });
    this.lines().forEach((l) => add(l.conta, l.cn));
    (this._lancamentos2026 || []).forEach((c) => add(c.code, c.cn));
    const forecasts = (window.ResultadoCaixaApp && window.ResultadoCaixaApp.forecasts) || {};
    Object.keys(forecasts).forEach((ym) => {
      if (String(ym).indexOf("2026-") !== 0) return;
      const doc = forecasts[ym] || {};
      const lista = [];
      const porArq = doc.porArquivo;
      if (porArq && typeof porArq === "object" && !Array.isArray(porArq) && Object.keys(porArq).length) {
        Object.keys(porArq).forEach((nome) => lista.push(porArq[nome]));
      } else if (doc.contas) lista.push(doc);
      lista.forEach((arq) => {
        Object.keys(arq.contas || {}).forEach((cc) => {
          Object.keys(arq.contas[cc] || {}).forEach((code) => {
            const info = arq.contas[cc][code] || {};
            add(code, info.nome || "");
          });
        });
      });
    });
    return [...map.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => String(a.id).localeCompare(String(b.id), "pt-BR", { numeric: true }));
  },

  async garantirCatalogoPlano() {
    if (this.catalogoContas().length || this._planoCatalogoPedido) return;
    this._planoCatalogoPedido = true;
    try {
      const fluxo = window.FluxoCaixaApp;
      if (fluxo && typeof fluxo.ensureCategories === "function") await fluxo.ensureCategories();
      if (!this.catalogoContas().length && window.SiengeApiService && typeof SiengeApiService.getPaymentCategories === "function") {
        const cats = await SiengeApiService.getPaymentCategories();
        const lista = (cats || []).map((c) => Object.assign({}, c, {
          name: (c && (c.name || c.description || c.financialCategoryName)) || ""
        }));
        if (lista.length) {
          if (window.PlanoFinanceiroApp && !((PlanoFinanceiroApp.categories || []).length)) PlanoFinanceiroApp.categories = lista;
          if (fluxo && !((fluxo.categories || []).length)) fluxo.categories = lista;
        }
      }
    } catch (e) {}
    if (this.catalogoContas().length && document.getElementById("orc-dfc-plan-box")) this.paintPlan();
  },

  planOn(conta) {
    const ids = this.selectedPlanIds || [];
    if (!ids.length) return true;
    const code = String(conta || "").trim();
    if (!code) return false;
    // Vale a marcação da própria conta (ou da conta mais próxima acima dela que está na lista).
    // Antes, a 2.04 marcada puxava a 2.04.01.01 mesmo desmarcada.
    let cache = this._planOnCache;
    const agora = Date.now();
    if (!cache || cache.ids !== ids || cache.n !== ids.length || agora - cache.em > 1500) {
      cache = this._planOnCache = {
        ids, n: ids.length, em: agora,
        sel: new Set(ids.map((id) => String(id || "").trim())),
        lista: new Set(this.planosTodos().map((p) => String(p.id)))
      };
    }
    let alvo = this.codigoPlano(code) || code;
    while (alvo) {
      if (cache.lista.has(alvo)) return cache.sel.has(alvo);
      const p = alvo.lastIndexOf(".");
      if (p <= 0) break;
      alvo = alvo.slice(0, p);
    }
    const dig = code.replace(/\D/g, "");
    return ids.some((id) => {
      const sid = String(id || "").trim();
      if (!sid) return false;
      if (code === sid || code.indexOf(sid + ".") === 0) return true;
      const sd = sid.replace(/\D/g, "");
      if (!dig || !sd) return false;
      return dig === sd || dig.indexOf(sd) === 0;
    });
  },

  filtroPlanoLigado() {
    const n = (this.selectedPlanIds || []).length;
    if (!n) return false;
    const todos = this.planos().length;
    return !todos || n < todos;
  },

  podarLinhasPlano(rows) {
    if (!this.filtroPlanoLigado()) return rows || [];
    return (rows || []).filter((r) => {
      const meses = (r.months || []).some((v) => Math.abs(Number(v) || 0) >= 0.005);
      const base = (r.base || []).some((v) => Math.abs(Number(v) || 0) >= 0.005);
      return meses || base || Math.abs(Number(r.total) || 0) >= 0.005 || Math.abs(Number(r.baseTotal) || 0) >= 0.005;
    });
  },

  podarCentros() {
    const vivos = new Set(this.empreendimentos().map((c) => String(c.id)));
    this.selectedCcIds = this.selectedCcIds.filter((id) => vivos.has(String(id)));
  },

  podarPlanos() {
    const vivos = new Set(this.planos().map((p) => String(p.id)));
    this.selectedPlanIds = (this.selectedPlanIds || []).filter((id) => vivos.has(String(id)));
  },

  gruposCustoDespesa() {
    const plano = typeof PlanoFinanceiroApp !== "undefined" ? PlanoFinanceiroApp : null;
    const tpl = plano && typeof plano.dfcTemplateGroups === "function" ? plano.dfcTemplateGroups() : [];
    return tpl.filter((g) => g && (g.parentId === "g_04" || g.parentId === "g_05") && g.type === "resultado");
  },

  itensGrupo() {
    return this.gruposCustoDespesa().map((g) => ({
      id: g.id,
      label: g.name,
      name: g.name,
      group: g.parentId === "g_04" ? "04 CUSTOS" : "05 DESPESAS",
      groupClass: g.parentId === "g_04" ? "is-custo" : "is-despesa"
    }));
  },

  filtroGrupoLigado() {
    const n = (this.selectedGrupoIds || []).length;
    if (!n) return false;
    const todos = this.gruposCustoDespesa().length;
    return !todos || n < todos;
  },

  grupoOn(gid) {
    if (!this.filtroGrupoLigado()) return true;
    const id = String(gid || "");
    if (id.indexOf("g_04_") !== 0 && id.indexOf("g_05_") !== 0) return true;
    return (this.selectedGrupoIds || []).some((s) => String(s) === id);
  },

  linhaDoGrupo(id, gid) {
    const texto = String(id || "");
    const alvo = String(gid || "");
    if (!texto || !alvo) return false;
    if (texto === alvo) return true;
    const marcas = ["|" + alvo, ":" + alvo];
    for (let i = 0; i < marcas.length; i++) {
      const marca = marcas[i];
      const at = texto.indexOf(marca);
      if (at < 0) continue;
      const depois = texto.charAt(at + marca.length);
      if (!depois || depois === "|" || depois === ":") return true;
    }
    return false;
  },

  linhasVisiveis(rows) {
    const base = this.podarLinhasPlano(rows);
    if (!this.filtroGrupoLigado()) return base;
    const sel = new Set((this.selectedGrupoIds || []).map(String));
    const off = this.gruposCustoDespesa().map((g) => String(g.id)).filter((id) => !sel.has(id));
    const tem04 = [...sel].some((id) => id.indexOf("g_04_") === 0);
    const tem05 = [...sel].some((id) => id.indexOf("g_05_") === 0);
    return base.filter((r) => {
      const id = String(r.id || "");
      const gid = String(r.drillGid || "");
      if (!tem04 && (id === "g_04" || gid === "g_04")) return false;
      if (!tem05 && (id === "g_05" || gid === "g_05")) return false;
      return !off.some((bad) => this.linhaDoGrupo(id, bad) || this.linhaDoGrupo(gid, bad));
    });
  },

  z12() {
    return Array(12).fill(0);
  },

  /* Primeiro mês (0 = jan) que o caixa ainda trata como realizado. Em novembro de 2026, o caixa vai até outubro. */
  corteForecast() {
    const hoje = new Date();
    if (hoje.getFullYear() > 2026) return 12;
    if (hoje.getFullYear() < 2026) return 0;
    return hoje.getMonth();
  },

  /* Primeiro mês que ainda é forecast. O mês fechado, com forecast já salvo, entra como realizado.
     Em novembro de 2026 o caixa vai até outubro; novembro e dezembro vêm do forecast mais recente. */
  inicioForecast() {
    return this.corteForecast();
  },

  /* Só o forecast da competência mais recente daquele mês. Arquivo de competência anterior não soma de novo. */
  arquivosDoForecast(doc) {
    if (!doc) return [];
    const porArq = doc.porArquivo;
    const itens = [];
    if (porArq && typeof porArq === "object" && !Array.isArray(porArq) && Object.keys(porArq).length) {
      Object.keys(porArq).forEach((nome) => {
        if (porArq[nome]) itens.push({ nome: nome, arq: porArq[nome] });
      });
    } else if (doc.contas && Object.keys(doc.contas).length) {
      itens.push({ nome: "", arq: doc });
    }
    if (!itens.length) return [];
    const rc = window.ResultadoCaixaApp;
    const baseDe = (item) => {
      if (rc && typeof rc.baseForecast === "function") {
        const b = rc.baseForecast(item.nome, item.arq);
        if (b) return String(b);
      }
      const marca = item.arq && item.arq.base;
      if (/^\d{4}-\d{2}$/.test(String(marca || ""))) return String(marca);
      const m = String(item.nome || "").match(/^(\d{4}-\d{2})\|/);
      return m ? m[1] : "";
    };
    let melhor = "";
    itens.forEach((item) => {
      const b = baseDe(item);
      if (b > melhor) melhor = b;
    });
    return itens.filter((item) => {
      if (melhor && baseDe(item) !== melhor) return false;
      if (item.nome && rc && typeof rc.estaFora === "function" && rc.estaFora("fc", item.nome)) return false;
      return true;
    }).map((item) => item.arq);
  },

  textoCorte() {
    const nomes = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
    const corte = this.corteForecast();
    const ini = this.inicioForecast();
    if (corte <= 0) return "2026 entra como forecast.";
    if (corte >= 12) return "2026 entra pelo realizado do ano.";
    return "Até " + nomes[ini - 1] + " entra o realizado. De " + nomes[ini] + " a dezembro entra o forecast mais recente salvo no fechamento de caixa.";
  },

  chaveConta(code) {
    return String(code || "").replace(/\s/g, "");
  },

  empresaDoArquivo(arq) {
    const n = Number(arq && arq.empresa) || 0;
    if (n) return String(n);
    const app = window.ResultadoCaixaApp;
    const rotulo = (arq && (arq.rotulo || arq.nome)) || "";
    if (app && typeof app.empresaId === "function") {
      const id = app.empresaId(rotulo);
      if (id) return String(id);
    }
    const m = String(rotulo).match(/(\d+)\s*$/);
    return m ? String(Number(m[1])) : "";
  },

  empresaCabe(arq) {
    const emp = new Set(this.selectedCompanyIds.map(String));
    if (!emp.size) return true;
    return emp.has(this.empresaDoArquivo(arq));
  },

  ccCabe(cc) {
    if (!this.selectedCcIds.length) return true;
    const id = String(cc || "");
    const dig = id.replace(/\D/g, "");
    return this.selectedCcIds.some((s) => {
      const sid = String(s);
      return sid === id || (dig && sid.replace(/\D/g, "") === dig);
    });
  },

  arquivos2026() {
    const app = window.ResultadoCaixaApp;
    const acervo = (app && app.acervo) || {};
    const lista = [];
    const meses = acervo.meses || {};
    Object.keys(meses).filter((k) => k.indexOf("2026-") === 0).sort().forEach((k) => {
      const arquivos = (meses[k] && meses[k].arquivos) || {};
      Object.keys(arquivos).forEach((nome) => {
        if (arquivos[nome]) lista.push(arquivos[nome]);
      });
    });
    const ant = acervo.anterior && acervo.anterior["2026"];
    Object.keys((ant && ant.arquivos) || {}).forEach((nome) => {
      if (ant.arquivos[nome]) lista.push(ant.arquivos[nome]);
    });
    return lista;
  },

  somarBase(arr, i, v) {
    if (!arr || i < 0 || i > 11) return;
    arr[i] += Number(v) || 0;
  },

  base2026() {
    const corte = this.corteForecast();
    this._corte = corte;
    const grupos = {};
    const contas = {};
    const ccs = {};
    const bag = (map, key) => map[key] || (map[key] = this.z12());
    const groups = (this.visaoDfc().groups || []);
    const byId = {};
    const porCodigo = {};
    groups.forEach((g) => {
      byId[g.id] = g;
      const m = String(g.name || "").match(/^(\d{2}(?:\.\d{2})*)/);
      if (m && g.type === "resultado") porCodigo[m[1]] = g.id;
    });
    const gidDe = (code, nome, node) => {
      if (node && byId[node]) return node;
      const direto = this.grupoDaConta(code, nome);
      if (direto) return direto;
      const bruto = this.chaveConta(code);
      return porCodigo[bruto] || "";
    };
    const por = (gid, code, cc, i, v) => {
      if (!gid || !v) return;
      const bruto = this.chaveConta(code);
      const dig = bruto.replace(/\D/g, "");
      const chave = dig || bruto;
      this.somarBase(bag(grupos, gid), i, v);
      if (chave) this.somarBase(bag(contas, gid + "|" + chave), i, v);
      const ccId = this.ccNorm(cc);
      if (chave) this.somarBase(bag(ccs, gid + "|" + chave + "|" + ccId), i, v);
    };
    let arquivos = 0;
    const ini = this.inicioForecast();
    (this._lancamentos2026 || []).forEach((c) => {
      if (Number(c.i) >= ini) return;
      if (this.selectedCompanyIds.length && this.selectedCompanyIds.map(String).indexOf(String(c.companyId)) < 0) return;
      if (!this.ccCabe(c.cc)) return;
      if (!this.planOn(c.code)) return;
      por(c.gid, c.code, c.cc, c.i, c.v);
    });
    const app = window.ResultadoCaixaApp;
    const forecasts = (app && app.forecasts) || {};
    const fluxo = typeof FluxoCaixaApp !== "undefined" ? FluxoCaixaApp : null;
    for (let i = ini; i < 12; i++) {
      const ym = "2026-" + String(i + 1).padStart(2, "0");
      const doc = forecasts[ym];
      if (!doc) continue;
      const lista = this.arquivosDoForecast(doc);
      lista.forEach((arq) => {
        if (!this.empresaCabe(arq)) return;
        if (arq && (arq.empresa || arq.contas)) arquivos += 1;
        Object.keys(arq.contas || {}).forEach((cc) => {
          if (!this.ccCabe(cc)) return;
          Object.keys(arq.contas[cc] || {}).forEach((code) => {
            if (!this.planOn(code)) return;
            const info = arq.contas[cc][code] || {};
            const gid = gidDe(code, info.nome, "");
            const meses = info.meses || {};
            let valor = Number(meses[ym]);
            if (!Number.isFinite(valor)) {
              const cel = meses[ym] || meses[String(i + 1)];
              valor = cel && typeof cel === "object" ? Number(cel.r != null ? cel.r : cel.o) : Number(cel);
            }
            valor = Number(valor) || 0;
            const node = byId[gid];
            if (valor && node && fluxo && typeof fluxo.signedAmount === "function") {
              valor = fluxo.signedAmount(node, code, info.nome || "", valor);
            }
            por(gid, code, cc, i, valor);
          });
        });
      });
    }
    this._basePronta = this._caixaEstado === "ok" || arquivos > 0;
    return { grupos: grupos, contas: contas, ccs: ccs, corte: corte };
  },

  fimRealizado2026() {
    const corte = this.corteForecast();
    if (corte <= 0) return "";
    if (corte >= 12) return "2026-12-31";
    const d = new Date(2026, corte, 0);
    return "2026-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  },

  isoHoje() {
    const h = new Date();
    return h.getFullYear() + "-" + String(h.getMonth() + 1).padStart(2, "0") + "-" + String(h.getDate()).padStart(2, "0");
  },

  somaDias(iso, dias) {
    const p = String(iso || "").split("-").map(Number);
    const d = new Date(p[0], (p[1] || 1) - 1, (p[2] || 1) + (Number(dias) || 0));
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  },

  /* A baixa de outubro pode cair no banco nos dias seguintes. A consulta vai além do fim do realizado e o mês continua sendo o do pagamento. */
  ateConsultaCaixa() {
    const fim = this.fimRealizado2026();
    if (!fim) return "";
    const hoje = this.isoHoje();
    const teto = this.somaDias(fim, 45);
    if (hoje <= fim) return fim;
    return hoje < teto ? hoje : teto;
  },

  notaCaixa(texto) {
    this._caixaMsg = texto || "";
    const el = document.querySelector(".orc-dfc-caixa-msg");
    if (el) el.textContent = this._caixaMsg;
  },

  docRealizado(companyId, parte) {
    const base = "c" + String(companyId || "").replace(/\D/g, "");
    return parte == null ? base : base + "__p" + parte;
  },

  docExiste(snap) {
    return !!(snap && (typeof snap.exists === "function" ? snap.exists() : snap.exists));
  },

  async lerRealizadoSalvo(fim, empresas, ate, antigos) {
    // dfc_realizado (+ _itens) no Supabase (window.DadosFinanceiro): o doc "c<empresa>" volta no formato atual
    // (payload = texto JSON das linhas compactas, partes = []).
    // antigos (opcional): recebe o realizado do mesmo mês fechado lido em outro dia, para a tela mostrar na hora
    // enquanto a leitura do caixa e banco de hoje não termina (antes ficava tudo em "–" por vários minutos).
    const D = window.DadosFinanceiro;
    const out = {};
    if (!D || !fim) return out;
    const lerUm = async (emp) => {
      const x = await D.lerRealizadoDfc(this.docRealizado(emp).slice(1));
      if (!x) return;
      if (String(x.fim || "") !== String(fim)) return;
      const doDia = String(x.ate || "") === String(ate || fim);
      if (!doDia && !antigos) return;
      const texto = x.payload || "";
      let cru = [];
      try { cru = JSON.parse(texto || "[]"); } catch (e) { cru = []; }
      if (!Array.isArray(cru)) return;
      const destino = doDia ? out : antigos;
      if (!doDia) antigos.__ate = String(x.ate || x.fim || "");
      destino[String(emp)] = cru.map((r) => ({
        companyId: String(emp),
        gid: r[0],
        code: r[1],
        cc: r[2],
        i: r[3],
        v: Number(r[4]) || 0,
        ccn: r[5] || "",
        cn: r[6] || ""
      }));
    };
    try {
      await Promise.all((empresas || []).map((emp) => lerUm(emp).catch(() => {})));
    } catch (e) {}
    return out;
  },

  async salvarRealizadoEmpresa(companyId, fim, rows, ate) {
    const D = window.DadosFinanceiro;
    if (!D || !companyId) return false;
    const compacto = (rows || []).map((r) => [r.gid, r.code, this.ccNorm(r.cc), r.i, Math.round((Number(r.v) || 0) * 100) / 100, String(r.ccn || ""), String(r.cn || "")]);
    // RPC gravar_dfc_realizado: troca o cabeçalho "c<empresa>" e os itens numa transação (antes: setDoc do doc,
    // das partes __pN e deleteDoc das sobras).
    await D.gravarRealizadoDfc(this.docRealizado(companyId).slice(1), fim, String(ate || fim), compacto);
    return true;
  },

  async lerMovimentos(fim, empresas, aviso) {
    const api = window.SiengeApiService;
    if (!api || typeof api.getBankMovements !== "function") {
      throw new Error("A consulta de caixa e banco não está disponível.");
    }
    const partes = new Array((empresas || []).length);
    let cursor = 0;
    const worker = async () => {
      while (cursor < empresas.length) {
        const i = cursor++;
        const id = empresas[i];
        if (typeof aviso === "function") aviso(id);
        const data = await api.getBankMovements("2026-01-01", fim, { selectionType: "M", companyId: id });
        partes[i] = (data || []).map((m) => Object.assign({}, m, { companyId: (m && m.companyId) || id }));
      }
    };
    const n = Math.min(3, empresas.length);
    await Promise.all(Array.from({ length: n }, () => worker()));
    let movs = partes.reduce((acc, rows) => acc.concat(rows || []), []);
    if (typeof window.siengeDedupeBankMovements === "function") movs = window.siengeDedupeBankMovements(movs);
    return movs;
  },

  async agregarMovimentos(movs, companyId, fluxo, byId, corte) {
    const map = new Map();
    const listaMovs = movs || [];
    for (let n = 0; n < listaMovs.length; n++) {
      const mov = listaMovs[n];
      const factor = typeof fluxo.factorForCompany === "function" ? fluxo.factorForCompany(mov.companyId || companyId) : 1;
      if (factor > 0) {
        const alocs = fluxo.allocate(mov, factor) || [];
        for (let k = 0; k < alocs.length; k++) {
          const a = alocs[k];
          if (!a) continue;
          const gid = this.grupoDaConta(a.categoryId, a.categoryName);
          const node = gid && byId[gid];
          if (!node) continue;
          const valor = fluxo.signedAmount(node, a.categoryId, a.categoryName, a.amount, a.reducer, a.categoryType, a.mov);
          const i = Number(String(a.month || "").slice(5, 7)) - 1;
          if (!(i >= 0) || i >= corte || !valor) continue;
          const code = String(a.categoryId || "");
          const brutoCc = fluxo && typeof fluxo.ccIdOf === "function" ? fluxo.ccIdOf(a.costCenterId) : "";
          const cc = brutoCc ? this.ccNorm(brutoCc) : "—";
          const chave = gid + "\n" + code + "\n" + cc;
          let row = map.get(chave);
          if (!row) {
            row = {
              companyId: String(mov.companyId || companyId || ""),
              gid: gid,
              code: code,
              cc: cc,
              ccn: String(a.costCenterName || "").replace(/^\d+\s*-\s*/, "").trim(),
              cn: String(a.categoryName || "").trim(),
              m: Array(12).fill(0)
            };
            map.set(chave, row);
          } else if (!row.cn && a.categoryName) {
            row.cn = String(a.categoryName).trim();
          }
          row.m[i] += valor;
        }
      }
      if (n && n % 250 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const lista = [];
    map.forEach((row) => {
      row.m.forEach((v, i) => {
        if (Math.abs(v) < 0.005) return;
        lista.push({
          companyId: row.companyId,
          gid: row.gid,
          code: row.code,
          cc: row.cc,
          ccn: row.ccn,
          cn: row.cn,
          i: i,
          v: Math.round(v * 100) / 100
        });
      });
    });
    return lista;
  },

  caixaCobre(fluxo, inicio, fim) {
    if (!fluxo || !Array.isArray(fluxo.movements) || !fluxo.loadedStart || !fluxo.loadedEnd) return false;
    return String(fluxo.loadedStart) <= inicio && String(fluxo.loadedEnd) >= fim;
  },

  movimentosReusados(fluxo, empresas, inicio, fim) {
    if (!this.caixaCobre(fluxo, inicio, fim)) return { ids: new Set(), movs: [] };
    const loaded = new Set((fluxo.loadedCompanyIds || []).map(String));
    const ids = new Set((empresas || []).map(String).filter((id) => loaded.has(id)));
    const movs = (fluxo.movements || []).filter((m) => {
      if (!ids.has(String((m && m.companyId) || ""))) return false;
      const d = typeof fluxo.cashDate === "function" ? fluxo.cashDate(m) : "";
      return d && d >= inicio && d <= fim;
    });
    return { ids: ids, movs: movs };
  },

  async garantirMovimentos2026() {
    const fim = this.fimRealizado2026();
    const ate = this.ateConsultaCaixa();
    const empresas = this.empresas().map((e) => String(e.id)).filter(Boolean);
    const chave = empresas.slice().sort().join(",") + "|" + fim + "|" + ate;
    if (this._movsProntos && this._movChave === chave && Array.isArray(this._movs2026)) return;
    const fluxo = window.FluxoCaixaApp;
    if (fluxo && typeof fluxo.ensureCategories === "function") {
      try { await fluxo.ensureCategories(); } catch (e) {}
    }
    const inicio = "2026-01-01";
    const ja = new Set((this._movs2026 || []).map((m) => String((m && m.companyId) || "")));
    const reuso = this.movimentosReusados(fluxo, empresas, inicio, ate);
    const faltam = empresas.filter((id) => !ja.has(id) && !reuso.ids.has(id));
    let extra = [];
    if (faltam.length) {
      if (!fluxo || typeof fluxo.buscarMovimentos !== "function") {
        extra = await this.lerMovimentos(ate, faltam);
      } else {
        extra = await fluxo.buscarMovimentos(inicio, ate, faltam);
      }
    }
    const doReuso = (reuso.movs || []).filter((m) => !ja.has(String((m && m.companyId) || "")));
    this._movs2026 = (this._movs2026 || []).concat(doReuso, extra || []);
    this._movsProntos = true;
    this._movChave = chave;
    this._itens2026 = null;
  },

  gidsDoNo(id) {
    const groups = (this.visaoDfc().groups) || [];
    const ids = new Set();
    const walk = (gid) => {
      if (!gid || ids.has(gid)) return;
      ids.add(gid);
      groups.filter((g) => g && g.parentId === gid).forEach((ch) => walk(ch.id));
    };
    walk(id);
    return ids;
  },

  itens2026() {
    if (this._itens2026) return this._itens2026;
    const fluxo = window.FluxoCaixaApp;
    const grupos = (fluxo && fluxo.visao && fluxo.visao() && fluxo.visao().groups) || this.visaoDfc().groups || [];
    const byId = {};
    grupos.forEach((g) => { if (g && g.id) byId[g.id] = g; });
    const corte = this.corteForecast();
    const itens = [];
    (this._movs2026 || []).forEach((mov) => {
      const factor = fluxo && typeof fluxo.factorForCompany === "function" ? fluxo.factorForCompany(mov.companyId) : 1;
      if (!fluxo || factor <= 0) return;
      fluxo.allocate(mov, factor).forEach((a) => {
        if (!a) return;
        const gid = this.grupoDaConta(a.categoryId, a.categoryName);
        const node = gid && byId[gid];
        if (!node) return;
        const amount = fluxo.signedAmount(node, a.categoryId, a.categoryName, a.amount, a.reducer, a.categoryType, a.mov);
        const i = Number(String(a.month || "").slice(5, 7)) - 1;
        if (!(i >= 0) || i >= corte || !amount) return;
        itens.push(Object.assign({}, a, { amount: amount, signedAmount: amount, nodeId: gid, i: i, companyId: mov.companyId || a.companyId }));
      });
    });
    this._itens2026 = itens;
    return itens;
  },

  itensDaCelula(row, mesIdx) {
    const corte = this.inicioForecast();
    const gids = row.drillConta ? new Set([row.drillGid]) : this.gidsDoNo(row.drillGid);
    const emp = new Set(this.selectedCompanyIds.map(String));
    const conta = this.chaveConta(row.drillConta || "");
    const contaDig = conta.replace(/\D/g, "");
    const ccWant = row.drillCc ? (String(row.drillCc).replace(/\D/g, "") || String(row.drillCc)) : "";
    return this.itens2026().filter((it) => {
      if (emp.size && !emp.has(String(it.companyId || ""))) return false;
      if (row.drillEmp && String(it.companyId || "") !== String(row.drillEmp)) return false;
      if (!this.ccCabe(it.costCenterId)) return false;
      if (!gids.has(it.nodeId)) return false;
      if (mesIdx == null) {
        if (!(it.i >= 0 && it.i < corte)) return false;
      } else if (it.i !== mesIdx) return false;
      if (conta) {
        const a = this.chaveConta(it.categoryId);
        const ad = a.replace(/\D/g, "");
        if (a !== conta && ad !== contaDig && a.indexOf(conta + ".") !== 0) return false;
      }
      if (ccWant) {
        const bruto = String(it.costCenterId || "").trim();
        const got = bruto.replace(/\D/g, "") || (bruto || "—");
        if (got !== ccWant) return false;
      }
      return true;
    }).sort((a, b) => String((a.mov && (a.mov.paymentDate || a.mov.bankMovementDate)) || a.month || "").localeCompare(String((b.mov && (b.mov.paymentDate || b.mov.bankMovementDate)) || b.month || "")));
  },

  avisoDrill(texto, erro) {
    const fluxo = window.FluxoCaixaApp;
    if (fluxo && typeof fluxo.closeDrill === "function") fluxo.closeDrill();
    const overlay = document.createElement("div");
    overlay.id = "fc-drill-modal";
    overlay.style.cssText = "position:fixed;inset:0;z-index:9000;background:rgba(15,23,42,0.45);display:flex;align-items:center;justify-content:center;padding:16px;";
    overlay.onclick = (e) => { if (e.target === overlay && fluxo) fluxo.closeDrill(); };
    const miolo = erro
      ? `<div style="padding:22px;color:#b91c1c;font-weight:700;">${this.esc(texto)}</div><div style="padding:0 22px 22px;"><button type="button" class="btn btn-fechar" onclick="FluxoCaixaApp.closeDrill()">Fechar</button></div>`
      : `<div class="ml-load" style="padding:28px 36px;">
          <div class="loading-spinner" aria-hidden="true"></div>
          <div class="loading-status-text">${this.esc(texto)}</div>
          <div class="ml-load-track"><div class="loading-progress-bar" style="width:40%"></div></div>
        </div>`;
    overlay.innerHTML = `<div style="background:#fff;border-radius:12px;min-width:320px;max-width:480px;box-shadow:0 20px 50px rgba(0,0,0,0.25);">${miolo}</div>`;
    document.body.appendChild(overlay);
  },

  async abrirCelula2026(chave) {
    const fluxo = window.FluxoCaixaApp;
    if (!fluxo || typeof fluxo.mostrarDrill !== "function") return;
    const pedacos = String(chave || "").split("||");
    const mes = pedacos.pop();
    const id = pedacos.join("||");
    const row = (this._linhasDfc || []).find((r) => r.id === id);
    if (!row) return;
    const corte = this.inicioForecast();
    const mesIdx = mes === "t" ? null : Number(mes);
    if (mesIdx != null && (!(mesIdx >= 0) || mesIdx >= corte)) return;
    const fim = this.fimRealizado2026();
    const nomeMes = mesIdx == null
      ? "realizado de 2026"
      : (this.MESES[mesIdx] || "") + "/2026";
    let totalLinha = 0;
    if (mesIdx == null) {
      for (let i = 0; i < corte; i++) totalLinha += Number((row.base || [])[i]) || 0;
    } else totalLinha = Number((row.base || [])[mesIdx]) || 0;
    const pintar = () => {
      const itens = this.itensDaCelula(row, mesIdx);
      fluxo._drillReplayFn = pintar;
      fluxo._drillComparado = false;
      fluxo.mostrarDrill({
        title: row.name,
        subtitle: "Lançamentos de " + nomeMes,
        total: totalLinha
      }, itens, "2026-01-01", fim || "2026-12-31");
    };
    if (!(this._movsProntos && Array.isArray(this._movs2026))) {
      this.avisoDrill("Lendo os lançamentos de 2026 no caixa e banco…");
    }
    try {
      await this.garantirMovimentos2026();
      pintar();
    } catch (e) {
      this.avisoDrill((e && e.message) || "Não consegui ler os lançamentos de 2026.", true);
    }
  },

  /* 01/12/2026: botão "Atualizar realizado". Ignora o realizado salvo (dfc_realizado) e os movimentos reaproveitados
     do Fluxo de caixa, lê 2026 de novo no caixa e banco do Sienge, refaz a soma com a visão DFC atual (contas incluídas
     depois entram) e grava por cima. */
  async atualizarRealizado() {
    if (this._atualizandoReal) return;
    this._atualizandoReal = true;
    const btn = document.getElementById("orc-dfc-atualizar-real");
    const html = btn ? btn.innerHTML : "";
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<span style="width:13px;height:13px;border:2px solid rgba(16,84,54,0.25);border-top-color:#105436;border-radius:50%;animation:spin 0.8s linear infinite;display:inline-block;"></span> Atualizando…`;
    }
    try {
      this._caixaChave = "";
      this._lancamentos2026 = null;
      this._movs2026 = [];
      this._movsProntos = false;
      this._movChave = "";
      this._itens2026 = null;
      await this.carregarBase(true);
      if (window.showToast) window.showToast(this._caixaEstado === "erro" ? (this._caixaErro || "Não consegui atualizar o realizado.") : "Realizado de 2026 atualizado pelo caixa e banco do Sienge.", this._caixaEstado === "erro" ? "error" : "success");
    } finally {
      this._atualizandoReal = false;
      const b = document.getElementById("orc-dfc-atualizar-real") || btn;
      if (b) { b.disabled = false; b.innerHTML = html; if (window.lucide) lucide.createIcons(); }
    }
  },

  async buscarCaixa2026(forcar) {
    const fluxo = window.FluxoCaixaApp;
    const api = window.SiengeApiService;
    const fim = this.fimRealizado2026();
    const ate = this.ateConsultaCaixa();
    const empresas = this.empresas().map((e) => String(e.id)).filter(Boolean);
    if (!fim || !empresas.length) {
      this._lancamentos2026 = [];
      this._caixaEstado = "vazio";
      return;
    }
    if (!fluxo || !api || typeof api.getBankMovements !== "function" || typeof fluxo.allocate !== "function") {
      this._caixaErro = "A consulta de caixa e banco não está disponível.";
      this._caixaEstado = "erro";
      return;
    }
    const chave = empresas.slice().sort().join(",") + "|" + fim + "|" + ate;
    if (!forcar && this._caixaChave === chave && Array.isArray(this._lancamentos2026)) {
      this._caixaEstado = this._lancamentos2026.length ? "ok" : "vazio";
      return;
    }
    let salvos = {};
    const antigos = {};
    try { salvos = await this.lerRealizadoSalvo(fim, empresas, ate, antigos); } catch (e) { salvos = {}; }
    if (forcar) {
      // O salvo vira só o que aparece na tela enquanto a leitura nova roda; todas as empresas são relidas.
      Object.keys(salvos).forEach((id) => { if (!Object.prototype.hasOwnProperty.call(antigos, id)) antigos[id] = salvos[id]; });
      salvos = {};
    }
    // lendo = ainda há empresa sendo buscada no caixa e banco. Sem isso, a publicação do que já estava salvo
    // (vazio no primeiro acesso do dia) mostrava "não devolveu movimento" durante toda a leitura (27/11/2026).
    const publicar = (aviso, lendo, usarAntigos) => {
      const todos = [];
      empresas.forEach((id) => {
        if (Object.prototype.hasOwnProperty.call(salvos, id)) todos.push.apply(todos, salvos[id] || []);
        // Enquanto a empresa é relida no caixa e banco, vale o que foi salvo no último dia lido.
        else if ((lendo || usarAntigos) && Object.prototype.hasOwnProperty.call(antigos, id)) todos.push.apply(todos, antigos[id] || []);
      });
      this._lancamentos2026 = todos;
      this._caixaEstado = todos.length ? "ok" : (lendo ? "lendo" : "vazio");
      this._caixaErro = "";
      this._caixaAviso = aviso || "";
      if (document.getElementById("orc-dfc-body")) this.paintBody();
      if (document.getElementById("orc-dfc-plan-box")) this.paintPlan();
    };
    const inicio = "2026-01-01";
    const reuso = forcar ? { ids: new Set(), movs: [] } : this.movimentosReusados(fluxo, empresas, inicio, ate);
    const buscar = empresas.filter((id) => !reuso.ids.has(String(id)) && !Object.prototype.hasOwnProperty.call(salvos, id));
    if (!buscar.length && !reuso.ids.size) {
      publicar("");
      this._caixaChave = chave;
      return;
    }
    if (buscar.length) {
      const temAntigo = buscar.some((id) => Object.prototype.hasOwnProperty.call(antigos, id));
      const quando = antigos.__ate ? antigos.__ate.split("-").reverse().join("/") : "";
      publicar(temAntigo
        ? "Mostrando o realizado salvo" + (quando ? " em " + quando : "") + ". Atualizando no caixa e banco…"
        : "O realizado salvo já está na tela.", true);
    }
    if (typeof fluxo.ensureCategories === "function") {
      try { await fluxo.ensureCategories(); } catch (e) {}
    }
    const grupos = (fluxo.visao && fluxo.visao() && fluxo.visao().groups) || this.visaoDfc().groups || [];
    const byId = {};
    grupos.forEach((g) => { if (g && g.id) byId[g.id] = g; });
    const corte = this.corteForecast();
    let falhaNuvem = false;
    let movs = (reuso.movs || []).slice();
    if (buscar.length && typeof fluxo.buscarMovimentos === "function") {
      const nomes = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
      const corte = this.corteForecast();
      this.notaCaixa("Lendo o realizado até " + (nomes[corte - 1] || "o mês fechado") + " no caixa e banco…");
      await new Promise((resolve) => setTimeout(resolve, 0));
      try {
        const novos = await fluxo.buscarMovimentos(inicio, ate, buscar);
        // Várias empresas e nenhum movimento em nenhuma: é falha de leitura (ex.: login expirado, que faz o
        // servidor recusar o Sienge), não ausência de realizado. Não grava vazio para o dia inteiro.
        if (buscar.length >= 3 && !(novos || []).length) {
          throw new Error("O caixa e banco não devolveu nenhum movimento para nenhuma empresa. Pode ser o login do Integra expirado: saia e entre de novo e abra a tela outra vez.");
        }
        movs = movs.concat(novos || []);
      } catch (e) {
        const bruto = String((e && e.message) || "");
        const limite = /\b429\b|rate limit|too many/i.test(bruto);
        const motivo = limite
          ? "O Sienge está limitando as consultas de caixa e banco agora (muitas requisições ao mesmo tempo). Aguarde alguns minutos e abra a tela de novo."
          : (bruto || "Não consegui completar a leitura do caixa e banco.");
        // A leitura falhou: continua valendo o realizado salvo no último dia lido (se houver), com o motivo.
        const temAntigo = buscar.some((id) => Object.prototype.hasOwnProperty.call(antigos, id));
        publicar(temAntigo ? motivo + " A tela mostra o realizado salvo anteriormente." : motivo, false, true);
        // Sem nada salvo para mostrar: aparece o motivo, e não "não devolveu movimento".
        if (!(this._lancamentos2026 || []).length) {
          this._caixaEstado = "erro";
          this._caixaErro = motivo;
          if (document.getElementById("orc-dfc-body")) this.paintBody();
        }
        return;
      }
    }
    const lista = movs.length ? await this.agregarMovimentos(movs, "", fluxo, byId, corte) : [];
    const porEmp = {};
    lista.forEach((r) => {
      const id = String(r.companyId || "");
      if (!id) return;
      if (!porEmp[id]) porEmp[id] = [];
      porEmp[id].push(r);
    });
    const gravar = new Set();
    reuso.ids.forEach((id) => gravar.add(String(id)));
    buscar.forEach((id) => gravar.add(String(id)));
    gravar.forEach((id) => { salvos[id] = porEmp[id] || []; });
    const ja = new Set((this._movs2026 || []).map((m) => String((m && m.companyId) || "")));
    this._movs2026 = (this._movs2026 || []).concat(movs.filter((m) => !ja.has(String((m && m.companyId) || ""))));
    const comMov = new Set();
    ja.forEach((id) => comMov.add(id));
    gravar.forEach((id) => comMov.add(id));
    this._movsProntos = empresas.every((id) => comMov.has(String(id)));
    this._movChave = this._movsProntos ? chave : "";
    this._itens2026 = null;
    for (const id of gravar) {
      try { await this.salvarRealizadoEmpresa(id, fim, salvos[id] || [], ate); }
      catch (e) { falhaNuvem = true; }
    }
    publicar(falhaNuvem ? "O realizado entrou na tela, mas uma empresa não ficou salva." : "");
    this._caixaChave = chave;
  },

  ccNorm(cc) {
    const bruto = String(cc == null ? "" : cc).trim();
    if (!bruto || bruto === "—") return "—";
    const pedaco = bruto.split(/\s+-\s+/)[0].trim();
    if (/^\d+(?:\.0+)?$/.test(pedaco)) return String(Number(pedaco));
    const dig = pedaco.replace(/\D/g, "");
    if (dig && /^\d+$/.test(pedaco.replace(/\./g, ""))) return String(Number(dig));
    return pedaco || "—";
  },

  ccDoMovimento(a) {
    const fc = a || {};
    const mov = fc.mov || {};
    const candidatos = [fc.costCenterId];
    const cats = Array.isArray(mov.financialCategories) ? mov.financialCategories : [];
    cats.forEach((c) => {
      if (!c) return;
      if (fc.categoryId && String(c.financialCategoryId || "") !== String(fc.categoryId)) return;
      candidatos.push(c.costCenterId);
    });
    const nome = String(fc.costCenterName || "");
    const m = nome.match(/^(\d{4,6})\b/);
    if (m) candidatos.push(m[1]);
    for (let i = 0; i < candidatos.length; i++) {
      const n = this.ccNorm(candidatos[i]);
      if (n && n !== "—") return n;
    }
    return "—";
  },

  nomeCentro(id) {
    const chave = this.ccNorm(id);
    const listas = [];
    if (window.CentrosCustoState && Array.isArray(CentrosCustoState.costCenters)) listas.push(CentrosCustoState.costCenters);
    if (window.AppState && Array.isArray(AppState.costCenters)) listas.push(AppState.costCenters);
    for (let i = 0; i < listas.length; i++) {
      const hit = listas[i].find((c) => c && this.ccNorm(c.id) === chave);
      const nome = hit ? String(hit.name || hit.description || "").trim() : "";
      if (nome) return nome;
    }
    return "";
  },

  acharBase(map, gid, code, cc) {
    const bruto = this.chaveConta(code);
    const dig = bruto.replace(/\D/g, "");
    const ccId = cc == null ? "" : this.ccNorm(cc);
    const suf = cc == null ? "" : "|" + ccId;
    const chaves = [];
    if (dig) chaves.push(gid + "|" + dig + suf);
    if (bruto && bruto !== dig) chaves.push(gid + "|" + bruto + suf);
    for (let i = 0; i < chaves.length; i++) {
      if (chaves[i] && map[chaves[i]]) return map[chaves[i]];
    }
    return null;
  },

  visaoDfc() {
    if (typeof FluxoCaixaApp !== "undefined" && typeof FluxoCaixaApp.visao === "function") {
      return FluxoCaixaApp.visao() || { groups: [] };
    }
    let visoes = [];
    try { visoes = JSON.parse(localStorage.getItem("crm_plano_visoes_v2") || "[]") || []; } catch (e) { visoes = []; }
    return visoes.find((v) => v.id === "dfc_default") || { groups: [] };
  },

  /* Última alocação salva vence, no mesmo ordem da visão. */
  indiceAlocacao() {
    const visao = this.visaoDfc();
    const groups = (visao && visao.groups) || [];
    let stamp = String(((visao && visao.ignoredAccounts) || []).length);
    groups.forEach((g) => {
      const acc = (g && g.accounts) || [];
      stamp += "|" + String(g && g.id) + ":" + acc.length;
      if (acc.length) stamp += ":" + acc[0] + ":" + acc[acc.length - 1];
    });
    if (this._alocStamp === stamp && this._alocExato && this._alocDig) {
      return { exato: this._alocExato, dig: this._alocDig };
    }
    const exato = new Map();
    const dig = new Map();
    let seq = 0;
    groups.forEach((g) => {
      if (!g || g.type !== "resultado") return;
      (g.accounts || []).forEach((id) => {
        const sid = String(id || "").trim();
        if (!sid) return;
        const item = { gid: g.id, seq: seq++ };
        exato.set(sid, item);
        const nk = sid.replace(/\D/g, "");
        if (nk) dig.set(nk, item);
      });
    });
    this._alocStamp = stamp;
    this._alocExato = exato;
    this._alocDig = dig;
    return { exato, dig };
  },

  /** Nó da visão DFC em que a conta está alocada. A alocação salva vale antes do palpite pelo nome. */
  grupoDaConta(conta, nome) {
    const dotted = String(conta || "").trim();
    const key = dotted.replace(/\D/g, "");
    const plano = typeof PlanoFinanceiroApp !== "undefined" ? PlanoFinanceiroApp : null;
    const visao = this.visaoDfc();
    const ignored = new Set();
    (visao.ignoredAccounts || []).forEach((id) => {
      const sid = String(id || "").trim();
      if (!sid) return;
      ignored.add(sid);
      const nk = sid.replace(/\D/g, "");
      if (nk) ignored.add(nk);
    });
    if (ignored.has(dotted) || (key && ignored.has(key))) return null;
    if (plano && typeof plano._idMatchesPrefix === "function" && plano._idMatchesPrefix(dotted, "2.03.05")) {
      return "g_05_02";
    }
    const mapa = this.indiceAlocacao();
    const porTexto = mapa.exato.get(dotted) || null;
    const porDigito = key ? (mapa.dig.get(key) || null) : null;
    const achado = porTexto && porDigito ? (porTexto.seq >= porDigito.seq ? porTexto : porDigito) : (porTexto || porDigito);
    if (achado) return achado.gid;
    if (plano && typeof plano.suggestGroup === "function") {
      return plano.suggestGroup({ id: dotted, name: nome });
    }
    return null;
  },

  async garantirMovimentosAbertura() {
    const fluxo = window.FluxoCaixaApp;
    const empresas = this.selectedCompanyIds.map(String).filter(Boolean);
    if (!fluxo || typeof fluxo.buscarMovimentos !== "function") return;
    if (!empresas.length || empresas.length > 4) return;
    const ate = this.ateConsultaCaixa();
    if (!ate) return;
    const inicio = "2026-01-01";
    const reuso = this.movimentosReusados(fluxo, empresas, inicio, ate);
    const ja = new Set((this._movs2026 || []).map((m) => String((m && m.companyId) || "")));
    this._abPedido = this._abPedido || new Set();
    const faltam = empresas.filter((id) => !reuso.ids.has(id) && !ja.has(id) && !this._abPedido.has(id));
    if (!faltam.length) return;
    faltam.forEach((id) => this._abPedido.add(id));
    const novos = await fluxo.buscarMovimentos(inicio, ate, faltam);
    const ainda = new Set((this._movs2026 || []).map((m) => String((m && m.companyId) || "")));
    this._movs2026 = (this._movs2026 || []).concat((novos || []).filter((m) => !ainda.has(String((m && m.companyId) || ""))));
    this._abChave = "";
  },

  detalheDasContas(fluxo, corte, contas, empresas) {
    const want = new Set((empresas || []).map(String));
    const out = [];
    (contas || []).forEach((acc) => {
      if (!acc) return;
      const meses = Array(12).fill(0);
      const ccMap = new Map();
      (acc.items || []).forEach((it) => {
        if (want.size && !want.has(String(it.companyId || ""))) return;
        const i = Number(String(it.month || "").slice(5, 7)) - 1;
        if (!(i >= 0) || i >= corte) return;
        const v = Number(it.signedAmount != null ? it.signedAmount : it.amount) || 0;
        if (!v) return;
        const bruto = fluxo && typeof fluxo.ccIdOf === "function" ? fluxo.ccIdOf(it.costCenterId) : it.costCenterId;
        const ccId = this.ccNorm(bruto) || "—";
        if (!this.ccCabe(ccId)) return;
        meses[i] += v;
        let cc = ccMap.get(ccId);
        if (!cc) {
          cc = {
            id: ccId,
            nome: String(it.costCenterName || "").replace(/^\d+\s*-\s*/, "").trim(),
            meses: Array(12).fill(0)
          };
          ccMap.set(ccId, cc);
        } else if (!cc.nome && it.costCenterName) {
          cc.nome = String(it.costCenterName).replace(/^\d+\s*-\s*/, "").trim();
        }
        cc.meses[i] += v;
      });
      if (!meses.some((v) => Math.abs(v) >= 0.005)) return;
      out.push({
        gid: acc.parentId,
        code: acc.displayId || acc.id,
        nome: acc.name || "",
        meses: meses,
        ccs: Array.from(ccMap.values())
      });
    });
    return out;
  },

  detalheDoCaixa(fluxo, corte) {
    if (!fluxo || !(corte > 0)) return null;
    const fim = this.fimRealizado2026();
    const ate = this.ateConsultaCaixa();
    const inicio = "2026-01-01";
    if (!fim || !ate) return null;
    const empresas = this.selectedCompanyIds.map(String).filter(Boolean);
    if (!empresas.length) return null;
    const marca = String((fluxo.movements || []).length) + ":" + String((this._movs2026 || []).length) + ":" + String(fluxo.loadedStart || "") + ":" + String(fluxo.loadedEnd || "");
    const chave = empresas.slice().sort().join(",") + "|" + ate + "|" + (this.selectedCcIds || []).join(",") + "|" + marca;
    if (this._abChave === chave && Array.isArray(this._abDetalhe)) return this._abDetalhe;
    let contas = null;
    const ccDoCaixa = typeof fluxo.costCenterFilterSet === "function" ? fluxo.costCenterFilterSet() : null;
    if (!ccDoCaixa && this.caixaCobre(fluxo, inicio, ate) && fluxo.accountIndex) {
      const loaded = (fluxo.loadedCompanyIds || []).map(String);
      if (empresas.every((id) => loaded.indexOf(id) >= 0)) {
        contas = Object.keys(fluxo.accountIndex).map((k) => fluxo.accountIndex[k]);
        const mesmo = loaded.length === empresas.length;
        const detalheCaixa = this.detalheDasContas(fluxo, corte, contas, mesmo ? [] : empresas);
        if (detalheCaixa.length) {
          this._abChave = chave;
          this._abDetalhe = detalheCaixa;
          return detalheCaixa;
        }
        contas = null;
      }
    }
    if (!contas && typeof fluxo.classificar === "function" && typeof fluxo.allocate === "function") {
      let movs = [];
      const reuso = this.movimentosReusados(fluxo, empresas, inicio, ate);
      if (reuso.ids.size === empresas.length) movs = reuso.movs || [];
      else if (Array.isArray(this._movs2026) && this._movs2026.length) {
        const tem = new Set(this._movs2026.map((m) => String((m && m.companyId) || "")));
        if (empresas.every((id) => tem.has(id))) {
          const want = new Set(empresas);
          movs = this._movs2026.filter((m) => want.has(String((m && m.companyId) || "")));
        }
      }
      if (movs.length) {
        const allocs = [];
        movs.forEach((mov) => {
          const factor = typeof fluxo.factorForCompany === "function" ? fluxo.factorForCompany(mov.companyId) : 1;
          if (!(factor > 0)) return;
          (fluxo.allocate(mov, factor) || []).forEach((a) => { if (a) allocs.push(a); });
        });
        contas = fluxo.classificar(allocs);
      }
    }
    if (!contas || !contas.length) return null;
    const detalhe = this.detalheDasContas(fluxo, corte, contas, empresas);
    this._abChave = chave;
    this._abDetalhe = detalhe;
    return detalhe;
  },

  aplicarAbertura(byId, corte, fluxo) {
    const detalhe = this.detalheDoCaixa(fluxo, corte);
    if (!detalhe || !detalhe.length) return;
    detalhe.forEach((acc) => {
      const g = byId[acc.gid];
      if (!g || g.type !== "resultado" || !this.grupoOn(acc.gid)) return;
      const dig = String(acc.code || "").replace(/\D/g, "");
      if (!dig) return;
      let alvo = null;
      g.accs.forEach((item) => {
        if (String(item.conta || "").replace(/\D/g, "") === dig) alvo = item;
      });
      if (!alvo) {
        alvo = {
          conta: acc.code,
          cn: acc.nome || "",
          months: Array(12).fill(0),
          base: Array(12).fill(0),
          ccs: new Map()
        };
        g.accs.set(acc.code, alvo);
      } else if (!alvo.cn && acc.nome) {
        alvo.cn = acc.nome;
      }
      if (!alvo.base || alvo.base.length < 12) alvo.base = Array(12).fill(0);
      const limite = Math.min(Number(corte) || 0, this.inicioForecast());
      for (let i = 0; i < limite; i++) alvo.base[i] = acc.meses[i] || 0;
      (acc.ccs || []).forEach((cc) => {
        let row = null;
        alvo.ccs.forEach((c) => { if (this.ccNorm(c.id) === cc.id) row = c; });
        if (!row) {
          row = { id: cc.id, name: cc.nome || this.nomeCentro(cc.id), months: Array(12).fill(0), base: Array(12).fill(0) };
          alvo.ccs.set(cc.id, row);
        } else if (!row.name && cc.nome) {
          row.name = cc.nome;
        }
        if (!row.base || row.base.length < 12) row.base = Array(12).fill(0);
        const limiteCc = Math.min(Number(corte) || 0, this.inicioForecast());
        for (let i = 0; i < limiteCc; i++) row.base[i] = cc.meses[i] || 0;
      });
    });
  },

  acumularOrcado(byId, fora, lines, campo) {
    const fluxo = typeof FluxoCaixaApp !== "undefined" ? FluxoCaixaApp : null;
    const base = this.base2026();
    (lines || []).forEach((l) => {
      const gid = this.grupoDaConta(l.conta, l.cn);
      if (!this.grupoOn(gid)) return;
      const g = gid ? byId[gid] : null;
      if (!g || g.type !== "resultado") {
        if (!fora || campo !== "months") return;
        const key = String(l.conta || "") + "|" + String(l.cn || "");
        const cur = fora.get(key) || { conta: l.conta, cn: l.cn, total: 0 };
        (l.m || []).forEach((v) => { cur.total += Number(v) || 0; });
        fora.set(key, cur);
        return;
      }
      if (!g[campo]) g[campo] = this.z12();
      let acc = g.accs.get(l.conta);
      if (!acc) {
        const achado = this.acharBase(base.contas, gid, l.conta);
        acc = { conta: l.conta, cn: l.cn, months: this.z12(), base: achado ? achado.slice() : this.z12(), cmp: this.z12(), ccs: new Map() };
        g.accs.set(l.conta, acc);
      }
      if (!acc[campo]) acc[campo] = this.z12();
      const ccId = String(l.cc || "").trim() || "—";
      let cc = acc.ccs.get(ccId);
      if (!cc) {
        const achadoCc = this.acharBase(base.ccs, gid, l.conta, ccId);
        cc = { id: ccId, name: String(l.en || "").trim(), months: this.z12(), base: achadoCc ? achadoCc.slice() : this.z12(), cmp: this.z12() };
        acc.ccs.set(ccId, cc);
      } else if (!cc.name && l.en) {
        cc.name = String(l.en).trim();
      }
      if (!cc[campo]) cc[campo] = this.z12();
      (l.m || []).forEach((v, i) => {
        if (i > 11) return;
        const s = fluxo && typeof fluxo.signedAmount === "function"
          ? fluxo.signedAmount(g, l.conta, l.cn, v)
          : (Number(v) || 0);
        acc[campo][i] += s;
        cc[campo][i] += s;
        g[campo][i] += s;
      });
    });
  },

  montar(opts) {
    const aberto = !!(opts && opts.aberto);
    const plano = typeof PlanoFinanceiroApp !== "undefined" ? PlanoFinanceiroApp : null;
    const fluxo = typeof FluxoCaixaApp !== "undefined" ? FluxoCaixaApp : null;
    const base = this.base2026();
    const tpl = (plano && typeof plano.dfcTemplateGroups === "function" ? plano.dfcTemplateGroups() : []).map((g) => ({
      ...g,
      months: Array(12).fill(0),
      base: Array(12).fill(0),
      cmp: Array(12).fill(0),
      accs: new Map()
    }));
    const byId = {};
    tpl.forEach((g) => { byId[g.id] = g; });
    const fora = new Map();
    this.acumularOrcado(byId, fora, this.linhasFiltradas(), "months");
    if (this.comparando()) this.acumularOrcado(byId, null, this.linhasDoPacote(this._v1), "cmp");

    const nomesCc = {};
    const nomesConta = {};
    (this._lancamentos2026 || []).forEach((c) => {
      const id = this.ccNorm(c.cc);
      if (id && id !== "—" && c.ccn && !nomesCc[id]) nomesCc[id] = String(c.ccn).trim();
      const conta = String(c.code || "");
      if (conta && c.cn && !nomesConta[conta]) nomesConta[conta] = String(c.cn).trim();
    });
    Object.keys(base.ccs).forEach((key) => {
      const parts = key.split("|");
      if (parts.length < 3) return;
      const gid = parts[0];
      const code = parts[1];
      const ccRaw = parts.slice(2).join("|");
      const g = byId[gid];
      if (!g || g.type !== "resultado" || !this.grupoOn(gid)) return;
      const codeDig = code.replace(/\D/g, "");
      if (!codeDig) return;
      if (code.indexOf(".") >= 0) {
        const temDigitos = Object.keys(base.ccs).some((k) => {
          const p = k.split("|");
          return p.length >= 3 && p[0] === gid && p[1].indexOf(".") < 0 && p[1].replace(/\D/g, "") === codeDig && this.ccNorm(p.slice(2).join("|")) === this.ccNorm(ccRaw);
        });
        if (temDigitos) return;
      }
      let acc = null;
      g.accs.forEach((a) => {
        if (String(a.conta || "").replace(/\D/g, "") === codeDig) acc = a;
      });
      if (!acc) {
        const achado = this.acharBase(base.contas, gid, code);
        acc = {
          conta: code,
          cn: nomesConta[code] || "",
          months: Array(12).fill(0),
          base: achado ? achado.slice() : Array(12).fill(0),
          ccs: new Map()
        };
        g.accs.set(code, acc);
      } else if (!acc.cn && nomesConta[code]) {
        acc.cn = nomesConta[code];
      }
      const id = this.ccNorm(ccRaw);
      let cc = null;
      acc.ccs.forEach((c) => { if (this.ccNorm(c.id) === id) cc = c; });
      if (!cc) {
        cc = { id: id, name: nomesCc[id] || this.nomeCentro(id), months: Array(12).fill(0), base: Array(12).fill(0) };
        acc.ccs.set(id, cc);
      } else if (!cc.name) {
        cc.name = nomesCc[id] || this.nomeCentro(id);
      }
      cc.base = base.ccs[key].slice();
    });
    this.aplicarAbertura(byId, base.corte, fluxo);

    const depth = (g) => {
      let d = 0;
      let cur = g;
      while (cur && cur.parentId && byId[cur.parentId]) {
        d += 1;
        cur = byId[cur.parentId];
      }
      return d;
    };
    tpl.forEach((g) => {
      if (g.type !== "resultado" || !base.grupos[g.id] || !this.grupoOn(g.id)) return;
      g.base = base.grupos[g.id].slice();
    });
    tpl.filter((g) => g.type !== "formula").sort((a, b) => depth(b) - depth(a)).forEach((g) => {
      const filhos = tpl.filter((c) => c.parentId === g.id && c.type !== "formula");
      if (!filhos.length) return;
      const meses = Array(12).fill(0);
      const realizado = Array(12).fill(0);
      const anterior = Array(12).fill(0);
      filhos.forEach((ch) => {
        ch.months.forEach((v, i) => { meses[i] += Number(v) || 0; });
        ch.base.forEach((v, i) => { realizado[i] += Number(v) || 0; });
        (ch.cmp || []).forEach((v, i) => { anterior[i] += Number(v) || 0; });
      });
      g.months = meses;
      g.base = realizado;
      g.cmp = anterior;
    });
    const sum = (ids, campo) => {
      const months = Array(12).fill(0);
      ids.forEach((id) => {
        const n = byId[id];
        if (!n) return;
        (n[campo] || []).forEach((v, i) => { months[i] += v; });
      });
      return months;
    };
    const apply = (id, parts) => {
      if (!byId[id]) return;
      byId[id].months = sum(parts, "months");
      byId[id].base = sum(parts, "base");
      byId[id].cmp = sum(parts, "cmp");
    };
    apply("g_03", ["g_04", "g_05"]);
    apply("g_06", ["g_01", "g_02", "g_03"]);
    apply("g_08", ["g_06", "g_07"]);
    apply("g_10", ["g_08", "g_09"]);
    apply("g_12", ["g_10", "g_11"]);

    if (!this._expandInited) {
      tpl.filter((g) => !g.parentId).forEach((g) => this.expanded.add(g.id));
      this._expandInited = true;
    }

    const rows = [];
    const walk = (node, level) => {
      const children = tpl.filter((g) => g.parentId === node.id);
      const accs = [...node.accs.values()]
        .filter((a) => a.months.some((v) => Math.abs(v) >= 0.005) || (a.base || []).some((v) => Math.abs(Number(v) || 0) >= 0.005) || (a.cmp || []).some((v) => Math.abs(Number(v) || 0) >= 0.005))
        .sort((a, b) => String(a.conta).localeCompare(String(b.conta), "pt-BR", { numeric: true }));
      const hasKids = children.length > 0 || accs.length > 0;
      const total = node.months.reduce((a, b) => a + b, 0);
      const baseTotal = (node.base || []).reduce((a, b) => a + b, 0);
      rows.push({
        id: node.id,
        name: node.name,
        type: node.type,
        level,
        hasKids,
        isAccount: false,
        months: node.months,
        base: node.base,
        cmp: node.cmp || Array(12).fill(0),
        total,
        baseTotal,
        cmpTotal: (node.cmp || []).reduce((a, b) => a + (Number(b) || 0), 0),
        drillGid: node.id,
        drillConta: "",
        drillCc: ""
      });
      if (!aberto && !this.expanded.has(node.id)) return;
      children.forEach((ch) => walk(ch, level + 1));
      accs.forEach((a) => {
        const accId = "acc:" + node.id + ":" + a.conta;
        const ccs = [...(a.ccs ? a.ccs.values() : [])]
          .filter((c) => c.months.some((v) => Math.abs(v) >= 0.005) || (c.base || []).some((v) => Math.abs(Number(v) || 0) >= 0.005) || (c.cmp || []).some((v) => Math.abs(Number(v) || 0) >= 0.005))
          .sort((x, y) => {
            const peso = (c) => (c.base || []).reduce((s, v) => s + Math.abs(Number(v) || 0), 0);
            const diff = peso(y) - peso(x);
            if (Math.abs(diff) >= 0.005) return diff;
            return String(x.id).localeCompare(String(y.id), "pt-BR", { numeric: true });
          });
        rows.push({
          id: accId,
          name: a.conta + " " + (a.cn || ""),
          type: "conta",
          level: level + 1,
          hasKids: ccs.length > 0,
          isAccount: true,
          isCc: false,
          months: a.months,
          base: a.base || Array(12).fill(0),
          cmp: a.cmp || Array(12).fill(0),
          total: a.months.reduce((x, y) => x + y, 0),
          baseTotal: (a.base || []).reduce((x, y) => x + y, 0),
          cmpTotal: (a.cmp || []).reduce((x, y) => x + (Number(y) || 0), 0),
          drillGid: node.id,
          drillConta: a.conta,
          drillCc: ""
        });
        if (!aberto && (!ccs.length || !this.expanded.has(accId))) return;
        ccs.forEach((c) => {
          const label = c.id === "—" ? "Sem centro de custo" : (c.name ? c.id + " - " + c.name : c.id);
          rows.push({
            id: accId + ":" + c.id,
            name: label,
            type: "cc",
            level: level + 2,
            hasKids: false,
            isAccount: false,
            isCc: true,
            months: c.months,
            base: c.base || Array(12).fill(0),
            cmp: c.cmp || Array(12).fill(0),
            total: c.months.reduce((x, y) => x + y, 0),
            baseTotal: (c.base || []).reduce((x, y) => x + y, 0),
            cmpTotal: (c.cmp || []).reduce((x, y) => x + (Number(y) || 0), 0),
            drillGid: node.id,
            drillConta: a.conta,
            drillCc: c.id
          });
        });
      });
    };
    tpl.filter((g) => !g.parentId).forEach((g) => walk(g, 0));
    const foraLista = [...fora.values()]
      .filter((x) => Math.abs(x.total) >= 0.005)
      .sort((a, b) => String(a.conta).localeCompare(String(b.conta), "pt-BR", { numeric: true }));
    return { rows: this.linhasVisiveis(rows), fora: foraLista };
  },

  /* 10/12/2026 (pedido do Marcelo): Expandir tudo abre todas as linhas que têm filhos; Recolher tudo deixa só os
     grupos principais. Vale para a visão aberta (1 ou 2). */
  expandirTudo(abrir) {
    const v2 = this.visao === "2";
    const set = v2 ? this.expanded2 : this.expanded;
    set.clear();
    if (v2) this._expand2Inited = true; else this._expandInited = true;
    if (abrir) {
      try {
        const pack = v2 ? this.montarVisao2({ aberto: true }) : this.montar({ aberto: true });
        (pack.rows || []).forEach((r) => { if (r && r.hasKids && r.id) set.add(r.id); });
      } catch (e) { console.warn("Expandir tudo:", e); }
    }
    this.paintBody();
  },

  toggle(id) {
    const set = this.visao === "2" ? this.expanded2 : this.expanded;
    if (set.has(id)) set.delete(id);
    else set.add(id);
    this.paintBody();
  },

  setVisao(id) {
    this.visao = id === "2" ? "2" : "1";
    const root = document.querySelector(".orc-dfc-page");
    if (root) {
      root.querySelectorAll("[data-dfc-visao]").forEach((btn) => {
        const on = btn.getAttribute("data-dfc-visao") === this.visao;
        btn.classList.toggle("is-active", on);
        btn.setAttribute("aria-selected", on ? "true" : "false");
      });
    }
    this.paintBody();
  },

  /* Visão 2: receitas e impostos abrem em empresa, centro de custo, linha e plano.
     Custos (04) e despesas (05) abrem primeiro na linha (04.01, 05.01) e só depois na empresa. */
  montarVisao2(opts) {
    const aberto = !!(opts && opts.aberto);
    const fluxo = typeof FluxoCaixaApp !== "undefined" ? FluxoCaixaApp : null;
    const plano = typeof PlanoFinanceiroApp !== "undefined" ? PlanoFinanceiroApp : null;
    const corte = this.corteForecast();
    this._corte = corte;
    const tpl = (plano && typeof plano.dfcTemplateGroups === "function" ? plano.dfcTemplateGroups() : []).map((g) => ({
      ...g,
      months: Array(12).fill(0),
      base: Array(12).fill(0),
      cmp: Array(12).fill(0)
    }));
    const byId = {};
    tpl.forEach((g) => { byId[g.id] = g; });
    const z = () => Array(12).fill(0);
    const folhas = new Map();
    const fora = new Map();
    const empNomes = new Map();
    const ccNomes = new Map();
    const contaNomes = new Map();
    this.empresas().forEach((e) => empNomes.set(String(e.id), String(e.name || "")));
    const ccIdDe = (cc) => {
      const bruto = String(cc == null ? "" : cc).trim();
      const dig = bruto.replace(/\D/g, "");
      return dig || bruto || "—";
    };
    const folha = (gid, emp, cc, conta) => {
      const k = gid + "\n" + emp + "\n" + cc + "\n" + conta;
      let f = folhas.get(k);
      if (!f) {
        f = { gid: gid, emp: emp, cc: cc, conta: conta, months: z(), base: z(), cmp: z() };
        folhas.set(k, f);
      }
      return f;
    };
    const vivo = (m, b, c) => (m || []).some((v) => Math.abs(Number(v) || 0) >= 0.005) || (b || []).some((v) => Math.abs(Number(v) || 0) >= 0.005) || (c || []).some((v) => Math.abs(Number(v) || 0) >= 0.005);
    this.linhasFiltradas().forEach((l) => {
      const gid = this.grupoDaConta(l.conta, l.cn);
      if (!this.grupoOn(gid)) return;
      const g = gid ? byId[gid] : null;
      if (!g || g.type !== "resultado") {
        const key = String(l.conta || "") + "|" + String(l.cn || "");
        const cur = fora.get(key) || { conta: l.conta, cn: l.cn, total: 0 };
        (l.m || []).forEach((v) => { cur.total += Number(v) || 0; });
        fora.set(key, cur);
        return;
      }
      const emp = String(l.e || "");
      const cc = ccIdDe(l.cc);
      const conta = String(l.conta || "");
      if (l.enome) empNomes.set(emp, String(l.enome).trim());
      if (l.en) ccNomes.set(cc, String(l.en).trim());
      if (l.cn) contaNomes.set(conta, String(l.cn).trim());
      const f = folha(gid, emp, cc, conta);
      (l.m || []).forEach((v, i) => {
        if (i > 11) return;
        const s = fluxo && typeof fluxo.signedAmount === "function"
          ? fluxo.signedAmount(g, l.conta, l.cn, v)
          : (Number(v) || 0);
        f.months[i] += s;
        g.months[i] += s;
      });
    });
    if (this.comparando()) {
      this.linhasDoPacote(this._v1).forEach((l) => {
        const gid = this.grupoDaConta(l.conta, l.cn);
        if (!this.grupoOn(gid)) return;
        const g = gid ? byId[gid] : null;
        if (!g || g.type !== "resultado") return;
        const f = folha(gid, String(l.e || ""), ccIdDe(l.cc), String(l.conta || ""));
        (l.m || []).forEach((v, i) => {
          if (i > 11) return;
          const s = fluxo && typeof fluxo.signedAmount === "function"
            ? fluxo.signedAmount(g, l.conta, l.cn, v)
            : (Number(v) || 0);
          f.cmp[i] += s;
          g.cmp[i] += s;
        });
      });
    }
    const empFiltro = new Set(this.selectedCompanyIds.map(String));
    const ini = this.inicioForecast();
    (this._lancamentos2026 || []).forEach((c) => {
      const emp = String(c.companyId || "");
      if (empFiltro.size && !empFiltro.has(emp)) return;
      if (!this.ccCabe(c.cc)) return;
      if (!this.planOn(c.code)) return;
      if (!this.grupoOn(c.gid)) return;
      const g = byId[c.gid];
      if (!g || g.type !== "resultado") return;
      const cc = ccIdDe(c.cc);
      const conta = String(c.code || "");
      const f = folha(c.gid, emp, cc, conta);
      const i = Number(c.i);
      if (i >= 0 && i < ini) {
        f.base[i] += Number(c.v) || 0;
        g.base[i] += Number(c.v) || 0;
      }
    });
    const app = window.ResultadoCaixaApp;
    const forecasts = (app && app.forecasts) || {};
    for (let i = ini; i < 12; i++) {
      const ym = "2026-" + String(i + 1).padStart(2, "0");
      const doc = forecasts[ym];
      if (!doc) continue;
      const lista = this.arquivosDoForecast(doc);
      lista.forEach((arq) => {
        if (!this.empresaCabe(arq)) return;
        const emp = this.empresaDoArquivo(arq);
        Object.keys(arq.contas || {}).forEach((ccRaw) => {
          if (!this.ccCabe(ccRaw)) return;
          const cc = ccIdDe(ccRaw);
          Object.keys(arq.contas[ccRaw] || {}).forEach((code) => {
            if (!this.planOn(code)) return;
            const info = arq.contas[ccRaw][code] || {};
            const gid = this.grupoDaConta(code, info.nome);
            if (!this.grupoOn(gid)) return;
            const g = gid ? byId[gid] : null;
            if (!g || g.type !== "resultado") return;
            const meses = info.meses || {};
            let valor = Number(meses[ym]);
            if (!Number.isFinite(valor)) {
              const cel = meses[ym] || meses[String(i + 1)];
              valor = cel && typeof cel === "object" ? Number(cel.r != null ? cel.r : cel.o) : Number(cel);
            }
            valor = Number(valor) || 0;
            if (valor && fluxo && typeof fluxo.signedAmount === "function") valor = fluxo.signedAmount(g, code, info.nome || "", valor);
            if (!valor) return;
            if (info.nome) contaNomes.set(String(code), String(info.nome));
            const f = folha(gid, emp, cc, String(code));
            f.base[i] += valor;
            g.base[i] += valor;
          });
        });
      });
    }
    const depth = (g) => {
      let d = 0;
      let cur = g;
      while (cur && cur.parentId && byId[cur.parentId]) {
        d += 1;
        cur = byId[cur.parentId];
      }
      return d;
    };
    tpl.filter((g) => g.type !== "formula").sort((a, b) => depth(b) - depth(a)).forEach((g) => {
      tpl.filter((c) => c.parentId === g.id && c.type !== "formula").forEach((ch) => {
        ch.months.forEach((v, i) => { g.months[i] += v; });
        ch.base.forEach((v, i) => { g.base[i] += v; });
        (ch.cmp || []).forEach((v, i) => { g.cmp[i] += v; });
      });
    });
    const sum = (ids, campo) => {
      const months = z();
      ids.forEach((id) => {
        const n = byId[id];
        if (!n) return;
        (n[campo] || []).forEach((v, i) => { months[i] += v; });
      });
      return months;
    };
    const apply = (id, parts) => {
      if (!byId[id]) return;
      byId[id].months = sum(parts, "months");
      byId[id].base = sum(parts, "base");
      byId[id].cmp = sum(parts, "cmp");
    };
    apply("g_03", ["g_04", "g_05"]);
    apply("g_06", ["g_01", "g_02", "g_03"]);
    apply("g_08", ["g_06", "g_07"]);
    apply("g_10", ["g_08", "g_09"]);
    apply("g_12", ["g_10", "g_11"]);
    if (!this._expand2Inited) {
      tpl.filter((g) => !g.parentId && g.type !== "formula").forEach((g) => this.expanded2.add(g.id));
      tpl.filter((g) => (g.parentId === "g_04" || g.parentId === "g_05") && g.type === "resultado").forEach((g) => {
        this.expanded2.add((g.parentId) + "|l|" + g.id);
      });
      this._expand2Inited = true;
    }
    const lista = [...folhas.values()];
    const somaDe = (itens, campo) => {
      const m = z();
      itens.forEach((f) => (f[campo] || []).forEach((v, i) => { m[i] += Number(v) || 0; }));
      return m;
    };
    const tot = (m) => (m || []).reduce((a, b) => a + (Number(b) || 0), 0);
    const ordEmp = (a, b) => {
      const na = Number(a);
      const nb = Number(b);
      if (Number.isFinite(na) && Number.isFinite(nb) && String(na) === a && String(nb) === b) return na - nb;
      return String(a).localeCompare(String(b), "pt-BR", { numeric: true });
    };
    const rows = [];
    const linhaDe = (parcial) => {
      const months = parcial.months;
      const baseMeses = parcial.base;
      const cmpMeses = parcial.cmp || z();
      rows.push(Object.assign({
        months: months,
        base: baseMeses,
        cmp: cmpMeses,
        total: tot(months),
        baseTotal: tot(baseMeses),
        cmpTotal: tot(cmpMeses),
        isAccount: false,
        isCc: false
      }, parcial));
    };
    tpl.filter((g) => !g.parentId).forEach((raiz) => {
      const formula = raiz.type === "formula";
      const alvos = raiz.type === "resultado"
        ? [raiz]
        : tpl.filter((g) => g.parentId === raiz.id && g.type === "resultado");
      const doGrupo = formula ? [] : lista.filter((f) => alvos.some((a) => a.id === f.gid) && vivo(f.months, f.base, f.cmp));
      linhaDe({
        id: raiz.id,
        name: raiz.name,
        type: raiz.type,
        kind: formula ? "formula" : "grupo",
        level: 0,
        hasKids: doGrupo.length > 0,
        months: raiz.months,
        base: raiz.base,
        cmp: raiz.cmp,
        drillGid: raiz.id,
        drillConta: "",
        drillCc: "",
        drillEmp: ""
      });
      if (formula || !doGrupo.length) return;
      if (!aberto && !this.expanded2.has(raiz.id)) return;
      const nomeEmpDe = (emp) => (emp ? emp + " - " : "") + (empNomes.get(emp) || "Sem empresa");
      const rotuloCcDe = (cc) => cc === "—" ? "Sem centro de custo" : ((ccNomes.get(cc) || "") ? cc + " - " + ccNomes.get(cc) : cc);
      const ordCc = (a, b) => String(a).localeCompare(String(b), "pt-BR", { numeric: true });
      const pintarConta = (paiId, gid, itens, level, cc, emp) => {
        const contas = [...new Set(itens.map((f) => f.conta))].sort(ordCc);
        contas.forEach((conta) => {
          const daConta = itens.filter((f) => f.conta === conta);
          const nomeConta = contaNomes.get(conta) || "";
          linhaDe({
            id: paiId + "|a|" + conta,
            name: conta + (nomeConta ? " " + nomeConta : ""),
            type: "conta",
            kind: "conta",
            level: level,
            hasKids: false,
            isAccount: true,
            months: somaDe(daConta, "months"),
            base: somaDe(daConta, "base"),
            cmp: somaDe(daConta, "cmp"),
            drillGid: gid,
            drillConta: conta,
            drillCc: cc,
            drillEmp: emp
          });
        });
      };
      const pintarEmpresas = (paiId, gid, itens, levelEmp, aposCc) => {
        const emps = [...new Set(itens.map((f) => f.emp))].sort(ordEmp);
        emps.forEach((emp) => {
          const daEmp = itens.filter((f) => f.emp === emp);
          const empId = paiId + "|e|" + emp;
          linhaDe({
            id: empId,
            name: nomeEmpDe(emp),
            type: "empresa",
            kind: "empresa",
            level: levelEmp,
            hasKids: true,
            months: somaDe(daEmp, "months"),
            base: somaDe(daEmp, "base"),
            cmp: somaDe(daEmp, "cmp"),
            drillGid: gid,
            drillConta: "",
            drillCc: "",
            drillEmp: emp
          });
          if (!aberto && !this.expanded2.has(empId)) return;
          const ccs = [...new Set(daEmp.map((f) => f.cc))].sort(ordCc);
          ccs.forEach((cc) => {
            const doCc = daEmp.filter((f) => f.cc === cc);
            const ccId = empId + "|c|" + cc;
            linhaDe({
              id: ccId,
              name: rotuloCcDe(cc),
              type: "cc",
              kind: "cc",
              level: levelEmp + 1,
              hasKids: true,
              isCc: true,
              months: somaDe(doCc, "months"),
              base: somaDe(doCc, "base"),
              cmp: somaDe(doCc, "cmp"),
              drillGid: gid,
              drillConta: "",
              drillCc: cc,
              drillEmp: emp
            });
            if (!aberto && !this.expanded2.has(ccId)) return;
            aposCc(ccId, doCc, cc, emp);
          });
        });
      };
      if (raiz.id === "g_04" || raiz.id === "g_05") {
        alvos.forEach((linha) => {
          const daLinha = doGrupo.filter((f) => f.gid === linha.id);
          if (!daLinha.length) return;
          const linId = raiz.id + "|l|" + linha.id;
          linhaDe({
            id: linId,
            name: linha.name,
            type: "resultado",
            kind: "linha",
            level: 1,
            hasKids: true,
            months: somaDe(daLinha, "months"),
            base: somaDe(daLinha, "base"),
            cmp: somaDe(daLinha, "cmp"),
            drillGid: linha.id,
            drillConta: "",
            drillCc: "",
            drillEmp: ""
          });
          if (!aberto && !this.expanded2.has(linId)) return;
          pintarEmpresas(linId, linha.id, daLinha, 2, (ccId, doCc, cc, emp) => {
            pintarConta(ccId, linha.id, doCc, 4, cc, emp);
          });
        });
        return;
      }
      pintarEmpresas(raiz.id, raiz.id, doGrupo, 1, (ccId, doCc, cc, emp) => {
        if (raiz.type === "resultado") {
          pintarConta(ccId, raiz.id, doCc, 3, cc, emp);
          return;
        }
        alvos.forEach((linha) => {
          const daLinha = doCc.filter((f) => f.gid === linha.id);
          if (!daLinha.length) return;
          const linId = ccId + "|l|" + linha.id;
          linhaDe({
            id: linId,
            name: linha.name,
            type: "resultado",
            kind: "linha",
            level: 3,
            hasKids: true,
            months: somaDe(daLinha, "months"),
            base: somaDe(daLinha, "base"),
            cmp: somaDe(daLinha, "cmp"),
            drillGid: linha.id,
            drillConta: "",
            drillCc: cc,
            drillEmp: emp
          });
          if (!aberto && !this.expanded2.has(linId)) return;
          pintarConta(linId, linha.id, daLinha, 4, cc, emp);
        });
      });
    });
    const foraLista = [...fora.values()]
      .filter((x) => Math.abs(x.total) >= 0.005)
      .sort((a, b) => String(a.conta).localeCompare(String(b.conta), "pt-BR", { numeric: true }));
    return { rows: this.linhasVisiveis(rows), fora: foraLista };
  },

  render(root) {
    // 01/12/2026: ao abrir o DFC 2027, avisa se há conta do plano sem vínculo na visão DFC Padrão.
    if (typeof window.avisarContasPendentes === "function" && !this._avisoVinculo) {
      this._avisoVinculo = true;
      setTimeout(() => { window.avisarContasPendentes("DFC 2027").finally(() => { this._avisoVinculo = false; }); }, 600);
    }
    this.garantir();
    this.selectedCompanyIds = ["1"];
    this.varRs = false;
    this.varPct = false;
    const src = this.origem();
    root.innerHTML = `
      <div class="orc-dfc-page">
        ${typeof OrcamentoApp !== "undefined" ? OrcamentoApp.abasHtml() : ""}
        <p class="orc-dfc-lead" id="orc-dfc-lead">${this.textoLead()}</p>
        <div class="ml-tabs orc-dfc-visao" role="tablist">
          <button type="button" role="tab" class="ml-tab${this.visao === "2" ? "" : " is-active"}" data-dfc-visao="1" aria-selected="${this.visao === "2" ? "false" : "true"}"><i data-lucide="table-2"></i> Visão 1</button>
          <button type="button" role="tab" class="ml-tab${this.visao === "2" ? " is-active" : ""}" data-dfc-visao="2" aria-selected="${this.visao === "2" ? "true" : "false"}"><i data-lucide="building-2"></i> Visão 2</button>
        </div>
        <div class="orc-dfc-tools">
          <div id="orc-dfc-emp-box"></div>
          <div id="orc-dfc-cc-box"></div>
          <div id="orc-dfc-plan-box"></div>
          <div id="orc-dfc-cd-box"></div>
          <div class="orc-dfc-vars">
            <label class="moura-switch">
              <input type="checkbox" id="orc-dfc-var-rs" ${this.varRs ? "checked" : ""}>
              <span class="moura-switch-track" aria-hidden="true"></span>
              <span class="moura-switch-text">Variação R$</span>
            </label>
            <label class="moura-switch">
              <input type="checkbox" id="orc-dfc-var-pct" ${this.varPct ? "checked" : ""}>
              <span class="moura-switch-track" aria-hidden="true"></span>
              <span class="moura-switch-text">Variação %</span>
            </label>
          </div>
          <button type="button" class="btn btn-sm btn-outline" id="orc-dfc-atualizar-real" title="Busca de novo o realizado de 2026 no caixa e banco do Sienge e refaz a soma com a visão DFC atual" style="display:inline-flex;align-items:center;gap:6px;">
            <i data-lucide="refresh-cw" style="width:14px;height:14px;"></i> Atualizar realizado
          </button>
          <button type="button" class="btn btn-sm btn-excel" id="orc-dfc-excel" title="Exportar a tabela atual para Excel">
            <i data-lucide="download" style="width:14px;height:14px;"></i> Excel
          </button>
          <button type="button" class="btn btn-sm btn-outline" id="orc-dfc-expandir" title="Abrir todos os grupos, contas e centros de custo" style="display:inline-flex;align-items:center;gap:6px;">
            <i data-lucide="chevrons-down" style="width:14px;height:14px;"></i> Expandir tudo
          </button>
          <button type="button" class="btn btn-sm btn-outline" id="orc-dfc-recolher" title="Fechar tudo e deixar só os grupos principais" style="display:inline-flex;align-items:center;gap:6px;">
            <i data-lucide="chevrons-up" style="width:14px;height:14px;"></i> Recolher tudo
          </button>
          <div id="orc-dfc-versoes"></div>
          <button type="button" class="orc-dfc-up" id="orc-dfc-up"><i data-lucide="upload"></i> Subir V2</button>
          <input id="orc-dfc-file" type="file" accept=".xlsx,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden>
          <span class="orc-dfc-meta" id="orc-dfc-meta"></span>
        </div>
        <div class="orc-dfc-layout">
          <div id="orc-dfc-body"></div>
          <aside id="orc-dfc-fora"></aside>
        </div>
      </div>`;
    this.paintVersao();
    this.paintMeta(src);
    this.paintEmp();
    this.paintCc();
    this.paintPlan();
    this.paintGrupo();
    this.paintBody();
    const up = document.getElementById("orc-dfc-up");
    const file = document.getElementById("orc-dfc-file");
    if (up && file) up.addEventListener("click", () => file.click());
    if (file) file.addEventListener("change", () => {
      const f = file.files && file.files[0];
      if (!f) return;
      const nome = f.name;
      f.arrayBuffer().then((buf) => {
        file.value = "";
        this.lerArquivo(nome, buf);
      }).catch(() => {
        file.value = "";
        this.erro = "Não consegui ler o arquivo. Feche o Excel e envie de novo.";
        this.paintMeta();
      });
    });
    const excelBtn = document.getElementById("orc-dfc-excel");
    if (excelBtn) excelBtn.addEventListener("click", () => this.exportExcel());
    const expBtn = document.getElementById("orc-dfc-expandir");
    if (expBtn) expBtn.addEventListener("click", () => this.expandirTudo(true));
    const recBtn = document.getElementById("orc-dfc-recolher");
    if (recBtn) recBtn.addEventListener("click", () => this.expandirTudo(false));
    const realBtn = document.getElementById("orc-dfc-atualizar-real");
    if (realBtn) realBtn.addEventListener("click", () => this.atualizarRealizado());
    const varRs = document.getElementById("orc-dfc-var-rs");
    const varPct = document.getElementById("orc-dfc-var-pct");
    if (varRs) varRs.addEventListener("change", () => { this.varRs = !!varRs.checked; this.paintBody(); });
    if (varPct) varPct.addEventListener("change", () => { this.varPct = !!varPct.checked; this.paintBody(); });
    root.querySelectorAll("[data-dfc-visao]").forEach((btn) => {
      btn.addEventListener("click", () => this.setVisao(btn.getAttribute("data-dfc-visao")));
    });
    if (window.lucide && lucide.createIcons) lucide.createIcons();
    this.carregarBase();
  },

  async lerForecastsSalvos(app) {
    if (!app) return;
    // resultado_caixa no Supabase: where("tipo", "==", "forecast") com snapshot de imitação.
    if (!window.DadosFinanceiro) return;
    const snap = await window.DadosFinanceiro.listarResultadoCaixa({ tipo: "forecast" });
    const nuvem = {};
    snap.forEach((docSnap) => {
      const id = docSnap.id || "";
      const x = docSnap.data() || {};
      if (x.tipo !== "forecast" && id.indexOf("fc-") !== 0) return;
      const ym = String(x.competencia || id.replace(/^fc-/, ""));
      if (!/^\d{4}-\d{2}$/.test(ym)) return;
      const por = x.porArquivo;
      const jaPartido = por && typeof por === "object" && !Array.isArray(por) && Object.keys(por).length;
      nuvem[ym] = {
        arquivos: x.arquivos || [],
        em: x.em || "",
        contas: x.contas || {},
        nomes: x.nomes || {},
        porArquivo: jaPartido ? por : null
      };
    });
    if (!Object.keys(nuvem).length) return;
    app.forecasts = app.forecasts || {};
    Object.keys(nuvem).forEach((ym) => {
      const local = app.forecasts[ym];
      const novo = nuvem[ym];
      const localEm = local && local.em ? String(local.em) : "";
      const novoEm = novo && novo.em ? String(novo.em) : "";
      if (!local || (novoEm && novoEm >= localEm)) app.forecasts[ym] = novo;
    });
    if (typeof app.normalizarForecastsMemoria === "function") app.normalizarForecastsMemoria();
    if (typeof app.gravarForecastLocal === "function") app.gravarForecastLocal();
  },

  async carregarBase(forcar) {
    const token = (this._bToken = (this._bToken || 0) + 1);
    this._caixaEstado = "lendo";
    this._caixaErro = "";
    this.notaCaixa("Lendo o realizado de 2026 salvo…");
    const app = window.ResultadoCaixaApp;
    if (app && typeof app.lerLocal === "function" && !(app.forecasts && Object.keys(app.forecasts).length)) {
      try { app.lerLocal(); } catch (e) {}
    }
    if (document.getElementById("orc-dfc-body")) this.paintBody();
    const forecastP = this.lerForecastsSalvos(app);
    // A visão DFC usada para somar o realizado vem do Supabase (01/12/2026).
    if (typeof window.garantirVisoesDaNuvem === "function") {
      try { await window.garantirVisoesDaNuvem(!!forcar); } catch (e) {}
    }
    try {
      await this.buscarCaixa2026(!!forcar);
    } catch (e) {
      this._caixaEstado = "erro";
      this._caixaErro = (e && e.message) || "Falha ao ler o realizado de 2026 no caixa e banco.";
    }
    if (token !== this._bToken) return;
    if (document.getElementById("orc-dfc-body")) this.paintBody();
    try { await this.garantirMovimentosAbertura(); } catch (e) {}
    if (token !== this._bToken) return;
    if (document.getElementById("orc-dfc-body")) this.paintBody();
    const nuvemP = this.lerOrcamentoNuvem(token);
    try { await forecastP; } catch (e) {}
    if (token !== this._bToken) return;
    if (document.getElementById("orc-dfc-body")) this.paintBody();
    try { await nuvemP; } catch (e) {}
  },

  empresasDoSaldo() {
    /* A 21 entrou só com a carteira de 2027. Não tem saldo de caixa de 2026 e a consulta dela segura as outras. */
    const todas = this.empresas().filter((e) => String(e.id) !== "21");
    const sel = this.selectedCompanyIds.map(String);
    return sel.length ? todas.filter((e) => sel.indexOf(String(e.id)) >= 0) : todas;
  },

  chaveSaldos() {
    const ids = this.empresasDoSaldo().map((e) => String(e.id)).sort().join(",");
    return ids + "|" + this.corteForecast();
  },

  /* Dia 0 do mês seguinte: 0 = 31/12/2025, 1 = 31/01/2026. */
  dataSaldo(ano, mes) {
    const d = new Date(ano, mes, 0);
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return d.getFullYear() + "-" + mm + "-" + dd;
  },

  dataBr(iso) {
    const p = String(iso || "").split("-");
    if (p.length < 3) return iso || "";
    return p[2] + "/" + p[1] + "/" + p[0];
  },

  valorSaldo(b) {
    const list = [b && b.amount, b && b.balance, b && b.balanceAmount, b && b.currentBalance, b && b.lastBalance, b && b.lastBalanceAmount, b && b.availableAmount, b && b.availableBalance, b && b.value];
    for (let i = 0; i < list.length; i++) {
      const n = Number(list[i]);
      if (Number.isFinite(n)) return n;
    }
    return null;
  },

  /* PAR, REAPROPFIN, 1-6 e 1-1 ficam num grupo à parte e não entram no saldo inicial nem no saldo final. */
  contaForaDoSaldo(c) {
    const bruto = String((c && (c.numero || c.chave)) || c || "");
    const num = bruto.indexOf("|") >= 0 ? bruto.split("|").slice(1).join("|") : bruto;
    const n = num.trim().toUpperCase().replace(/\s+/g, "").replace(/[–—−]/g, "-");
    return n === "PAR" || n === "REAPROPFIN" || n === "1-6" || n === "1-1";
  },

  /* Caixa e equivalentes do balancete (1.1.01), sem a Terracotta. No saldo de contas, a conta corrente entra e a aplicação fica de fora. */
  ehContaAnalise(c) {
    if (!c || !c.analitica) return false;
    if (this.contaForaDoSaldo(c)) return false;
    const cod = String(c.numero || "");
    const nome = this.norm((c.nome || "") + " " + cod);
    if (cod.indexOf("1.1.01.03.016") === 0 || cod.indexOf("1.01.01.03.016") === 0) return false;
    if (nome.indexOf("TERRACOTTA") >= 0) return false;
    if (c.origem === "contas") return !/INVEST|APLIC/.test(nome);
    return cod.indexOf("1.1.01") === 0 || cod.indexOf("1.01.01") === 0;
  },

  async carregarNomesConta(empresas) {
    const api = window.SiengeApiService;
    const map = {};
    if (!api || typeof api.getCheckingAccounts !== "function") return map;
    await Promise.all((empresas || []).map(async (emp) => {
      try {
        const res = await this.comPrazo(api.getCheckingAccounts(emp.id, { allStatuses: true }), 20000);
        ((res && res.results) || []).forEach((raw) => {
          const num = String(raw.accountNumber || raw.number || "").trim();
          const nome = String(raw.accountName || raw.name || raw.description || "").trim();
          if (!num || !nome || nome === num) return;
          const solto = num.toUpperCase().replace(/\s+/g, "").replace(/^0+/, "");
          map[String(emp.id) + "|" + num] = nome;
          if (!map[num]) map[num] = nome;
          if (solto && !map[solto]) map[solto] = nome;
        });
      } catch (e) {}
    }));
    return map;
  },

  rotuloConta(c, varias) {
    const num = String((c && c.numero) || "").trim();
    let nome = String((c && c.nome) || "").trim();
    const solto = num.toUpperCase().replace(/\s+/g, "").replace(/^0+/, "");
    const chave = String((c && c.empresa) || "") + "|" + num;
    const cadastro = (this._nomesConta && (this._nomesConta[c.chave] || this._nomesConta[chave] || this._nomesConta[num] || this._nomesConta[solto])) || "";
    if ((!nome || nome === num) && cadastro) nome = cadastro;
    const prefixo = varias ? String(c.empresa) + " · " : "";
    if (nome && nome !== num) return prefixo + num + " — " + nome;
    return prefixo + num;
  },

  diaSeguinte(iso) {
    const p = String(iso || "").split("-").map(Number);
    const d = new Date(p[0], (p[1] || 1) - 1, (p[2] || 1) + 1);
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return d.getFullYear() + "-" + mm + "-" + dd;
  },

  sinalBalancete(valor, tipo) {
    const n = Number(valor);
    if (!Number.isFinite(n)) return null;
    const t = String(tipo || "").trim().toUpperCase();
    if (t.indexOf("C") === 0) return -Math.abs(n);
    if (t.indexOf("D") === 0) return Math.abs(n);
    return n;
  },

  /* Mês que termina na data do saldo: o saldo final é o saldo de fechamento desse dia. */
  periodoDoSaldo(iso) {
    const p = String(iso || "").slice(0, 10).split("-");
    if (p.length < 3 || !p[0] || !p[1]) return { ini: String(iso || "").slice(0, 10), fim: String(iso || "").slice(0, 10) };
    return { ini: p[0] + "-" + p[1] + "-01", fim: p[0] + "-" + p[1] + "-" + p[2] };
  },

  linhaBalancete(b, fechamento) {
    if (!b || typeof b !== "object") return { codigo: "", nome: "", valor: null };
    const conta = b.account && typeof b.account === "object" ? b.account : null;
    const codigo = String(
      b.accountId ||
      (conta && (conta.id || conta.code || conta.accountId)) ||
      (typeof b.account === "string" ? b.account : "") ||
      b.code || ""
    ).trim();
    const nome = String(
      b.accountName ||
      (conta && (conta.name || conta.description || conta.accountName)) ||
      b.name || b.description || b.accountDescription || codigo
    ).trim();
    let valor = null;
    if (fechamento) {
      if (b.balance != null && b.balance !== "") valor = this.sinalBalancete(b.balance, b.balanceType);
      else if (b.balanceCarriedForward != null && b.balanceCarriedForward !== "") {
        valor = this.sinalBalancete(b.balanceCarriedForward, b.balanceCarriedForwardType || b.balanceType);
      } else {
        const ant = this.sinalBalancete(b.previousBalance, b.previousBalanceType);
        const deb = Number(b.debitBalance != null ? b.debitBalance : b.debit);
        const cred = Number(b.creditBalance != null ? b.creditBalance : b.credit);
        if (ant != null) valor = ant + (Number.isFinite(deb) ? deb : 0) - (Number.isFinite(cred) ? cred : 0);
      }
    } else {
      const temAnterior = b.previousBalance != null && b.previousBalance !== "";
      const bruto = temAnterior ? b.previousBalance : (b.balanceCarriedForward != null ? b.balanceCarriedForward : b.balance);
      const tipo = temAnterior ? (b.previousBalanceType || b.balanceType) : (b.balanceCarriedForwardType || b.balanceType);
      valor = this.sinalBalancete(bruto, tipo);
    }
    return { codigo: codigo, nome: nome, valor: valor };
  },

  linhaConta(b) {
    if (!b || typeof b !== "object") return { codigo: "", nome: "", valor: null, empresa: "" };
    const codigo = String(b.accountNumber || b.number || b.account || "").trim();
    const nome = String(b.accountName || b.name || b.description || codigo).trim();
    const empresa = String(
      b.companyId != null ? b.companyId : ((b.company && (b.company.id || b.company)) || "")
    ).replace(/\D/g, "");
    return { codigo: codigo, nome: nome, valor: this.valorSaldo(b), empresa: empresa };
  },

  contasEscolhidas() {
    if (!Array.isArray(this._saldoSel)) {
      try { this._saldoSel = JSON.parse(localStorage.getItem(this.LS_SALDO) || "null"); } catch (e) { this._saldoSel = null; }
    }
    const fora = (k) => this.contaForaDoSaldo(k);
    const todas = (this._saldoContas || []).filter((c) => this.ehContaAnalise(c)).map((c) => c.chave).filter((k) => !fora(k));
    if (!Array.isArray(this._saldoSel)) return todas;
    const set = new Set((this._saldoContas || []).map((c) => c.chave));
    const salvas = this._saldoSel.map(String).filter((k) => !fora(k));
    const vigentes = salvas.filter((k) => set.has(k));
    if (vigentes.length) return vigentes;
    if (salvas.length && set.size) return todas;
    return salvas;
  },

  somaSaldo(data) {
    const mapa = (this._saldoMap && this._saldoMap[data]) || {};
    const set = this.contasEscolhidas();
    let t = 0;
    set.forEach((k) => { t += Number(mapa[k]) || 0; });
    return t;
  },

  resultadoMes(i) {
    const base = this.base2026();
    const arr = (base.grupos && (base.grupos.g_10 || base.grupos.g_12)) || [];
    return Number(arr[i]) || 0;
  },

  comPrazo(p, ms) {
    return new Promise((resolve, reject) => {
      let done = false;
      const t = setTimeout(() => {
        if (done) return;
        done = true;
        const err = new Error("A consulta do saldo demorou demais.");
        err.timeout = true;
        reject(err);
      }, ms);
      Promise.resolve(p).then((v) => {
        if (done) return;
        done = true;
        clearTimeout(t);
        resolve(v);
      }, (e) => {
        if (done) return;
        done = true;
        clearTimeout(t);
        reject(e);
      });
    });
  },

  pedirSaldos() {
    const chave = this.chaveSaldos();
    if (this._saldoChave === chave && (this._saldoEstado === "ok" || this._saldoEstado === "lendo")) return;
    this.carregarSaldos();
  },

  async carregarSaldos() {
    const api = window.SiengeApiService;
    const empresas = this.empresasDoSaldo();
    const corte = this.corteForecast();
    const chave = this.chaveSaldos();
    const token = (this._sToken = (this._sToken || 0) + 1);
    this._saldoChave = chave;
    if (!empresas.length || corte <= 0) {
      this._saldoEstado = "vazio";
      this._saldoContas = [];
      this._saldoMap = {};
      this.atualizarSaldosDom();
      return;
    }
    if (!api || (typeof api.getTrialBalance !== "function" && typeof api.getAccountBalances !== "function")) {
      this._saldoEstado = "erro";
      this._saldoErro = "A consulta do saldo de caixa não está disponível.";
      this.atualizarSaldosDom();
      return;
    }
    this._saldoEstado = "lendo";
    this._saldoErro = "";
    this._saldoFonte = "";
    this._saldoFeitos = 0;
    this._saldoTotal = 0;
    this._saldoTimeouts = 0;
    this.atualizarSaldosDom();
    const nomesP = this.carregarNomesConta(empresas);
    const datas = [];
    for (let i = 0; i <= corte; i++) datas.push(this.dataSaldo(2026, i));
    try {
      const mapa = {};
      const porConta = new Map();
      const fontes = new Set();
      const queridas = new Set(empresas.map((e) => String(e.id)));
      this._saldoTotal = datas.length;
      let falha = null;
      const guardar = (emp, dt, linhas, origem) => {
        if (!linhas.length || !queridas.has(String(emp))) return;
        fontes.add(origem);
        const dia = mapa[dt] || (mapa[dt] = {});
        linhas.forEach((linha) => {
          const k = String(emp) + "|" + linha.codigo;
          dia[k] = linha.valor;
          if (!porConta.has(k)) {
            porConta.set(k, { chave: k, empresa: String(emp), numero: linha.codigo, nome: linha.nome, analitica: true, origem: origem === "contas" ? "contas" : "" });
          }
        });
      };
      const lerContas = async (dt, emp) => {
        const opt = { showLast: true, rethrow: true };
        if (emp) opt.companyId = emp;
        const contas = await this.comPrazo(api.getAccountBalances(dt, opt), 45000);
        const porEmp = new Map();
        let semEmpresa = false;
        (contas || []).forEach((b) => {
          const linha = this.linhaConta(b);
          if (!linha.codigo || linha.valor == null) return;
          const id = linha.empresa || (emp ? String(emp) : "");
          if (!id) { semEmpresa = true; return; }
          if (!queridas.has(id)) return;
          if (!porEmp.has(id)) porEmp.set(id, []);
          porEmp.get(id).push(linha);
        });
        return { porEmp: porEmp, semEmpresa: semEmpresa && !porEmp.size };
      };
      const datasVazias = [];
      if (typeof api.getAccountBalances === "function") {
        for (let i = 0; i < datas.length; i++) {
          if (token !== this._sToken) return;
          const dt = datas[i];
          try {
            const lido = await lerContas(dt, "");
            if (lido.semEmpresa || !lido.porEmp.size) datasVazias.push(dt);
            else {
              lido.porEmp.forEach((linhas, emp) => guardar(emp, dt, linhas, "contas"));
              const cobriu = empresas.every((e) => lido.porEmp.has(String(e.id)));
              if (!cobriu) datasVazias.push(dt);
            }
          } catch (e) {
            falha = e;
            datasVazias.push(dt);
          }
          this._saldoFeitos = i + 1;
          this.atualizarSaldosDom();
        }
      } else {
        datas.forEach((dt) => datasVazias.push(dt));
      }
      const faltam = [];
      datasVazias.forEach((dt) => {
        empresas.forEach((emp) => {
          const id = String(emp.id);
          const dia = mapa[dt] || {};
          const tem = Object.keys(dia).some((k) => k.indexOf(id + "|") === 0);
          if (!tem) faltam.push({ emp: id, dt: dt });
        });
      });
      if (faltam.length && typeof api.getAccountBalances === "function") {
        this._saldoTotal = datas.length + faltam.length;
        let cursor = 0;
        const self = this;
        const worker = async () => {
          while (cursor < faltam.length) {
            const job = faltam[cursor++];
            try {
              const lido = await lerContas(job.dt, job.emp);
              lido.porEmp.forEach((linhas, emp) => guardar(emp, job.dt, linhas, "contas"));
            } catch (e) {
              falha = falha || e;
            }
            self._saldoFeitos = (self._saldoFeitos || 0) + 1;
            if (self._saldoFeitos % 3 === 0) self.atualizarSaldosDom();
          }
        };
        const n = Math.min(2, faltam.length);
        await Promise.all(Array.from({ length: n }, () => worker()));
      }
      if (token !== this._sToken) return;
      if (!porConta.size && typeof api.getTrialBalance === "function") {
        let cursor = 0;
        const jobsBal = [];
        empresas.forEach((emp) => datas.forEach((dt) => jobsBal.push({ emp: String(emp.id), dt: dt })));
        const self = this;
        const workerBal = async () => {
          while (cursor < jobsBal.length && (self._saldoTimeouts || 0) < 3) {
            const job = jobsBal[cursor++];
            const per = self.periodoDoSaldo(job.dt);
            try {
              const lista = await self.comPrazo(api.getTrialBalance(job.emp, per.ini, per.fim), 30000);
              const linhas = [];
              (lista || []).forEach((b) => {
                const linha = self.linhaBalancete(b, true);
                if (linha.codigo && linha.valor != null) linhas.push(linha);
              });
              guardar(job.emp, job.dt, linhas, "balancete");
            } catch (e) {
              falha = falha || e;
              if (e && e.timeout) self._saldoTimeouts = (self._saldoTimeouts || 0) + 1;
            }
          }
        };
        await workerBal();
      }
      if (token !== this._sToken) return;
      if (!porConta.size && falha) {
        if (falha.timeout) throw new Error("O Sienge não respondeu o saldo das contas.");
        throw falha;
      }
      const porEmpresa = {};
      porConta.forEach((c) => {
        if (c.origem === "contas") return;
        if (!porEmpresa[c.empresa]) porEmpresa[c.empresa] = [];
        porEmpresa[c.empresa].push(c.numero);
      });
      porConta.forEach((c) => {
        if (c.origem === "contas") { c.analitica = true; return; }
        const irmas = porEmpresa[c.empresa] || [];
        c.analitica = !irmas.some((o) => o !== c.numero && o.indexOf(c.numero + ".") === 0);
      });
      const caixa = [];
      porConta.forEach((c) => {
        if (!c.analitica) return;
        if (c.origem === "contas") { caixa.push(c); return; }
        const cod = c.numero;
        if (cod.indexOf("1.1.01") === 0 || cod.indexOf("1.01.01") === 0) caixa.push(c);
      });
      const lista = caixa.length ? caixa : Array.from(porConta.values()).filter((c) => c.analitica);
      lista.sort((a, b) => String(a.numero).localeCompare(String(b.numero), "pt-BR", { numeric: true }));
      const nomesConta = await nomesP;
      if (token !== this._sToken) return;
      this._nomesConta = nomesConta;
      lista.forEach((c) => {
        const solto = String(c.numero || "").toUpperCase().replace(/\s+/g, "").replace(/^0+/, "");
        const extra = nomesConta[c.chave] || nomesConta[c.numero] || nomesConta[solto] || "";
        if (extra && (!c.nome || c.nome === c.numero)) c.nome = extra;
      });
      this._saldoFonte = fontes.has("balancete") && fontes.has("contas") ? "misto" : (fontes.has("contas") ? "contas" : "balancete");
      this._saldoContas = lista;
      this._saldoMap = mapa;
      this._saldoEstado = lista.length ? "ok" : "vazio";
    } catch (e) {
      if (token !== this._sToken) return;
      this._saldoEstado = "erro";
      const st = Number(e && e.status);
      this._saldoErro = st === 422
        ? "O Sienge recusou a consulta do balancete."
        : ((e && e.message) || "Não consegui ler o balancete de verificação.");
    }
    this.atualizarSaldosDom();
  },

  atualizarSaldosDom() {
    const foot = document.getElementById("orc-dfc-saldo-foot");
    if (foot) foot.innerHTML = this.htmlSaldos();
    const box = document.getElementById("orc-dfc-saldos");
    if (box) box.innerHTML = this.quadroSaldos();
    this.ligarSaldos(document.getElementById("orc-dfc-body"));
  },

  mesSaldo() {
    const corte = this.inicioForecast();
    let mes = Number(this._saldoMes);
    if (!(mes >= 0) || mes >= corte) mes = 0;
    return mes;
  },

  verSaldoMes(i) {
    this._saldoMes = Number(i) || 0;
    this.atualizarSaldosDom();
  },

  abrirEscolhaSaldos() {
    this._saldoPicker = !this._saldoPicker;
    this.atualizarSaldosDom();
  },

  toggleSaldoConta(chave, on) {
    const set = new Set(this.contasEscolhidas());
    if (on) set.add(String(chave));
    else set.delete(String(chave));
    this._saldoSel = Array.from(set);
    try { localStorage.setItem(this.LS_SALDO, JSON.stringify(this._saldoSel)); } catch (e) {}
    this._saldoPicker = true;
    this.atualizarSaldosDom();
  },

  /* Realizado: saldo das contas marcadas. Forecast e 2027: saldo final do mês anterior mais a variação de caixa do mês. */
  serieSaldos() {
    const corte = this.inicioForecast();
    const g12 = (this._linhasDfc || []).find((r) => r.id === "g_12");
    const base = (g12 && g12.base) || [];
    const orc = (g12 && g12.months) || [];
    const y26 = [];
    for (let i = 0; i < 12; i++) {
      if (i < corte) {
        const ini = this.somaSaldo(this.dataSaldo(2026, i));
        const fim = this.somaSaldo(this.dataSaldo(2026, i + 1));
        y26.push({ ini: ini, fim: fim, variacao: fim - ini, previsto: false });
      } else {
        const ini = i === 0 ? this.somaSaldo(this.dataSaldo(2026, 0)) : y26[i - 1].fim;
        const variacao = Number(base[i]) || 0;
        y26.push({ ini: ini, fim: ini + variacao, variacao: variacao, previsto: true });
      }
    }
    const y27 = [];
    for (let i = 0; i < 12; i++) {
      const ini = i === 0 ? y26[11].fim : y27[i - 1].fim;
      const variacao = Number(orc[i]) || 0;
      y27.push({ ini: ini, fim: ini + variacao, variacao: variacao, previsto: true });
    }
    return { y26: y26, y27: y27 };
  },

  /* Janeiro parte do saldo final informado e cada mês seguinte soma a variação de caixa. */
  serieDe(variacoes, abertura) {
    const out = [];
    const vars = variacoes || [];
    for (let i = 0; i < 12; i++) {
      const ini = i === 0 ? (Number(abertura) || 0) : out[i - 1].fim;
      const variacao = Number(vars[i]) || 0;
      out.push({ ini: ini, fim: ini + variacao, variacao: variacao, previsto: true });
    }
    return out;
  },

  /* No V1 x V2 as duas colunas de 2027 começam no mesmo saldo final de 2026. */
  parSaldos() {
    const serie = this.serieSaldos();
    const fechamento = serie.y26[11].fim;
    if (!this.modoV1xV2()) return { esq: serie.y26, dir: serie.y27, v1xv2: false, anoEsq: 2026, anoDir: 2027 };
    const g12 = (this._linhasDfc || []).find((r) => r.id === "g_12") || {};
    return {
      esq: this.serieDe(g12.cmp, fechamento),
      dir: this.serieDe(g12.months, fechamento),
      v1xv2: true,
      anoEsq: 2027,
      anoDir: 2027
    };
  },

  garantirCdi() {
    if (!this._cdiHidratado) {
      this._cdiHidratado = true;
      this.lerCdiSalvo();
    }
    if (this._cdiPedido || this._cdiBuscou) return;
    this._cdiBuscou = true;
    this._cdiPedido = this.buscarCdi();
  },

  lerCdiSalvo() {
    try {
      const bruto = JSON.parse(localStorage.getItem("crm_dfc_cdi_4391") || "null");
      if (!bruto || typeof bruto !== "object") return;
      this.aplicarMapaCdi(bruto, false);
    } catch (e) {}
  },

  taxaCdi(valor) {
    const s = String(valor == null ? "" : valor).trim().replace("%", "").replace(/\s/g, "");
    if (!s) return 0;
    const n = s.indexOf(",") >= 0
      ? Number(s.replace(/\./g, "").replace(",", "."))
      : Number(s);
    return Number.isFinite(n) && n > 0 ? n : 0;
  },

  /* O mês corrente da série 4391 ainda está aberto. A projeção usa o último mês fechado. */
  aplicarMapaCdi(mapa, gravar) {
    const fonte = mapa && typeof mapa === "object" ? mapa : {};
    const chaves = Object.keys(fonte).filter((k) => Number(fonte[k]) > 0).sort();
    if (!chaves.length) return false;
    const hoje = new Date();
    const mesAtual = hoje.getFullYear() + "-" + String(hoje.getMonth() + 1).padStart(2, "0");
    const fechadas = chaves.filter((k) => k < mesAtual);
    const ref = fechadas.length ? fechadas[fechadas.length - 1] : chaves[chaves.length - 1];
    this._cdiMes = {};
    chaves.forEach((k) => { this._cdiMes[k] = Number(fonte[k]); });
    this._cdiUltimoMes = ref;
    this._cdiUltimo = Number(fonte[ref]) || 0;
    this._cdiPronto = this._cdiUltimo > 0;
    if (gravar && this._cdiPronto) {
      try { localStorage.setItem("crm_dfc_cdi_4391", JSON.stringify(this._cdiMes)); } catch (e) {}
    }
    return this._cdiPronto;
  },

  async buscarCdi() {
    const hoje = new Date();
    const dataFinal = String(hoje.getDate()).padStart(2, "0") + "/" + String(hoje.getMonth() + 1).padStart(2, "0") + "/" + hoje.getFullYear();
    const q = "code=4391&dataInicial=" + encodeURIComponent("01/01/2025") + "&dataFinal=" + encodeURIComponent(dataFinal);
    const urls = [
      "/api/bcb-sgs?" + q,
      "https://api.bcb.gov.br/dados/serie/bcdata.sgs.4391/dados?formato=json&dataInicial=" + encodeURIComponent("01/01/2025") + "&dataFinal=" + encodeURIComponent(dataFinal)
    ];
    const mapa = {};
    for (let i = 0; i < urls.length; i++) {
      try {
        const res = await fetch(urls[i]);
        if (!res.ok) continue;
        const json = await res.json();
        const linhas = Array.isArray(json) ? json : (json && (json.dados || json.value || json.data));
        if (!Array.isArray(linhas) || !linhas.length) continue;
        linhas.forEach((r) => {
          const s = String((r && r.data) || "").trim();
          const br = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
          const iso = s.match(/^(\d{4})-(\d{1,2})/);
          const key = br
            ? (br[3] + "-" + String(br[2]).padStart(2, "0"))
            : (iso ? (iso[1] + "-" + String(iso[2]).padStart(2, "0")) : "");
          if (!key) return;
          const n = this.taxaCdi(r.valor);
          if (n > 0) mapa[key] = n;
        });
        if (Object.keys(mapa).length) break;
      } catch (e) {}
    }
    const ok = this.aplicarMapaCdi(mapa, true);
    this._cdiPedido = null;
    if (!ok && !(Number(this._cdiUltimo) > 0)) this._cdiFalhou = true;
    this.atualizarSaldosDom();
  },

  cdiDoMes(ano, i) {
    const key = String(ano) + "-" + String(i + 1).padStart(2, "0");
    const mapa = this._cdiMes || {};
    const n = Number(mapa[key]);
    if (n > 0) return { taxa: n, projetado: false, ref: key };
    if (Number(this._cdiUltimo) > 0) return { taxa: Number(this._cdiUltimo), projetado: true, ref: this._cdiUltimoMes || "" };
    return null;
  },

  ehLinhaAplicacao(nome) {
    const n = String(nome || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
    if (/IR SOBRE APLIC|DESPESA FINANC|AMORTIZ/.test(n)) return false;
    return /RENDIMENTO.*APLIC|APLICACAO FINANCEIRA|PREVISAO DE APLIC|SUGESTAO DE APLIC/.test(n);
  },

  /* Linha de aplicação que veio no arquivo do orçamento, já na visão filtrada. */
  orcadoAplicacao() {
    const meses = Array(12).fill(0);
    const cmp = Array(12).fill(0);
    let achou = false;
    (this._linhasDfc || []).forEach((r) => {
      if (!r || !r.isAccount || !this.ehLinhaAplicacao(r.name)) return;
      achou = true;
      (r.months || []).forEach((v, i) => { if (i < 12) meses[i] += Number(v) || 0; });
      (r.cmp || []).forEach((v, i) => { if (i < 12) cmp[i] += Number(v) || 0; });
    });
    return achou ? { meses: meses, cmp: cmp } : null;
  },

  textoConferenciaAplicacao(sugestao, orcado, rotulo) {
    if (!orcado) return { alerta: false, texto: "Ainda não há linha de aplicação no arquivo. Quando ela entrar, a tela compara com esta sugestão." };
    const diffs = [];
    let somaO = 0;
    let somaS = 0;
    for (let i = 0; i < 12; i++) {
      const s = Number(sugestao[i] && sugestao[i].valor) || 0;
      const o = Number(orcado[i]) || 0;
      somaS += s;
      somaO += o;
      if (Math.abs(s - o) >= 0.5) diffs.push(this.MESES[i]);
    }
    const prefixo = rotulo ? (rotulo + ": ") : "";
    if (!diffs.length) return { alerta: false, texto: prefixo + "Orçado igual à sugestão, " + this.money(somaO) + " no ano." };
    return {
      alerta: true,
      texto: prefixo + "Orçado " + this.money(somaO) + " e a sugestão é " + this.money(somaS) + ". Difere em " + diffs.join(", ") + ". Altere a linha no arquivo se for necessário."
    };
  },

  /* Rendimento previsto: 80% do CDI do mês sobre o saldo inicial. Saldo negativo não rende. */
  rendimentoAplicacao(saldo, ano, i) {
    const base = Number(saldo) || 0;
    if (base <= 0.005) return { valor: 0, taxa: 0, projetado: false, ref: "", base: base };
    const cdi = this.cdiDoMes(ano, i);
    if (!cdi) return { valor: null, taxa: 0, projetado: false, ref: "", base: base };
    return { valor: base * 0.8 * (cdi.taxa / 100), taxa: cdi.taxa, projetado: cdi.projetado, ref: cdi.ref, base: base };
  },

  textoCdi(info) {
    if (!info || info.valor == null) return "CDI do mês ainda não chegou do Banco Central.";
    const taxa = (Number(info.taxa) || 0).toFixed(2).replace(".", ",");
    const ref = String(info.ref || "");
    const pedaco = ref.length >= 7 ? (ref.slice(5, 7) + "/" + ref.slice(0, 4)) : "";
    const origem = info.projetado
      ? ("CDI de " + (pedaco || "o último mês divulgado") + " projetado, " + taxa + "% a.m.")
      : ("CDI de " + (pedaco || "o mês") + ", " + taxa + "% a.m.");
    const semRf = info.semRf
      ? " Saldo sem a receita financeira orçada" + (Math.abs(Number(info.rfOrcada) || 0) >= 0.005 ? " do mês (" + this.money(info.rfOrcada) + ")" : "") + " e com a sugestão dos meses anteriores no caixa."
      : "";
    return "80% de " + origem + " sobre o saldo inicial " + this.money(info.base) + "." + semRf;
  },

  /* Receita financeira já orçada no arquivo (grupo 09.01), na visão filtrada: meses (orçado) e cmp (comparação/V1). */
  receitaFinanceiraOrcada() {
    const meses = Array(12).fill(0);
    const cmp = Array(12).fill(0);
    const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/^[\d.\s]+/, "").trim();
    const linha = (this._linhasDfc || []).find((r) => r && (r.id === "g_09_01" || (!r.isAccount && /^RECEITAS? FINANCEIRAS?$/.test(norm(r.name)))));
    if (linha) {
      (linha.months || []).forEach((v, i) => { if (i < 12) meses[i] = Number(v) || 0; });
      (linha.cmp || []).forEach((v, i) => { if (i < 12) cmp[i] = Number(v) || 0; });
    }
    return { meses: meses, cmp: cmp };
  },

  colsVar() {
    return (this.varRs ? 1 : 0) + (this.varPct ? 1 : 0);
  },

  refLinha(r) {
    if (this.comparando()) return { meses: (r && r.cmp) || [], total: Number(r && r.cmpTotal) || 0 };
    return { meses: (r && r.base) || [], total: Number(r && r.baseTotal) || 0 };
  },

  htmlVars(orc, real, modo) {
    const o = Number(orc) || 0;
    const b = Number(real) || 0;
    const d = o - b;
    const titulo = modo === "v1"
      ? ("V1 " + this.money(b) + " · V2 " + this.money(o) + " · " + this.money(d) + " · " + this.pct(o, b))
      : ("2026 " + this.money(b) + " · 2027 " + this.money(o) + " · " + this.money(d) + " · " + this.pct(o, b));
    let html = "";
    if (this.varRs) {
      const neg = d < -0.005 ? " orc-dfc-neg" : "";
      html += `<td class="orc-dfc-vcol${neg}" title="${this.esc(titulo)}">${this.money(d)}</td>`;
    }
    if (this.varPct) {
      const neg = d < -0.005 && Math.abs(b) >= 0.005 ? " orc-dfc-neg" : "";
      html += `<td class="orc-dfc-vcol${neg}" title="${this.esc(titulo)}">${this.pct(o, b)}</td>`;
    }
    return html;
  },

  htmlSaldos() {
    const span = 1 + this.MESES.length + 1 + (this.MESES.length + 1) * (1 + this.colsVar());
    if (this._saldoEstado === "lendo") {
      const n = Number(this._saldoFeitos) || 0;
      const t = Number(this._saldoTotal) || 0;
      const extra = t ? (" " + n + " de " + t) : "";
      return `<tr class="orc-dfc-saldo"><td colspan="${span}">Lendo o saldo das contas…${extra}</td></tr>`;
    }
    if (this._saldoEstado === "erro") {
      return `<tr class="orc-dfc-saldo"><td colspan="${span}">${this.esc(this._saldoErro || "Não consegui ler o saldo das contas.")}</td></tr>`;
    }
    if (this._saldoEstado === "vazio") {
      return `<tr class="orc-dfc-saldo"><td colspan="${span}">O balancete não devolveu o saldo de caixa no fim do mês.</td></tr>`;
    }
    if (this._saldoEstado !== "ok") return "";
    const par = this.parSaldos();
    const neg = (v) => (Number(v) < -0.005 ? " orc-dfc-neg" : "");
    const linha = (nome, campo, abre) => {
      const c26 = par.esq.map((item, i) => {
        const valor = item[campo];
        const sep = i === 0 ? " orc-dfc-sep" : "";
        if (abre && !par.v1xv2 && !item.previsto) {
          const on = this.mesSaldo() === i ? " is-on" : "";
          return `<td class="${sep.trim()}${neg(valor)}"><button type="button" class="orc-dfc-saldo-btn${on}" data-saldo-mes="${i}">${this.money(valor)}</button></td>`;
        }
        return `<td class="${sep.trim()}${neg(valor)}">${this.money(valor)}</td>`;
      }).join("");
      const a = par.esq[0].ini;
      const b = par.esq[11].fim;
      const tot = campo === "ini" ? a : (campo === "fim" ? b : b - a);
      const a27 = par.dir[0].ini;
      const b27 = par.dir[11].fim;
      const tot27 = campo === "ini" ? a27 : (campo === "fim" ? b27 : b27 - a27);
      const c27 = par.dir.map((item, i) => {
        const valor = item[campo];
        const sep = i === 0 ? " orc-dfc-sep" : "";
        return `<td class="${sep.trim()}${neg(valor)}">${this.money(valor)}</td>${this.htmlVars(valor, par.esq[i][campo], par.v1xv2 ? "v1" : "")}`;
      }).join("") + `<td class="orc-dfc-sep${neg(tot27)}">${this.money(tot27)}</td>${this.htmlVars(tot27, tot, par.v1xv2 ? "v1" : "")}`;
      const label = abre && !par.v1xv2
        ? `<button type="button" class="orc-dfc-saldo-abre" data-saldo-abrir="1">Saldo inicial</button>`
        : (abre ? "Saldo inicial" : nome);
      return `<tr class="orc-dfc-saldo"><td>${label}</td>${c26}<td class="orc-dfc-sep${neg(tot)}">${this.money(tot)}</td>${c27}</tr>`;
    };
    const celulaAplic = (info, sep) => {
      if (!info) return `<td class="${sep}"></td>`;
      const valor = info.valor;
      const vazio = valor == null;
      const n = Number(valor) || 0;
      const texto = vazio ? "…" : (Math.abs(n) < 0.005 ? "0,00" : this.money(n));
      return `<td class="${sep}${n < -0.005 ? " orc-dfc-neg" : ""}" title="${this.esc(this.textoCdi(info))}">${texto}</td>`;
    };
    const varAplic = () => {
      let html = "";
      if (this.varRs) html += `<td class="orc-dfc-vcol"></td>`;
      if (this.varPct) html += `<td class="orc-dfc-vcol"></td>`;
      return html;
    };
    /* O ano corrente e o forecast já trazem o rendimento. A linha só entra no ano orçado. */
    if ((Number(par.anoEsq) >= 2027 || Number(par.anoDir) >= 2027) && !this._cdiPronto && !this._cdiBuscou) this.garantirCdi();
    /* Receita financeira já orçada (09.01): sai do saldo usado na sugestão. No lugar dela, cada mês soma ao caixa
       a própria sugestão do mês anterior. Assim o rendimento não conta duas vezes (o orçado e a sugestão). */
    const rf = this.receitaFinanceiraOrcada();
    const ladoAplic = (serie, ano, rfMeses) => {
      if (Number(ano) < 2027) return serie.map(() => null);
      const temRf = (rfMeses || []).some((v) => Math.abs(Number(v) || 0) >= 0.005);
      if (!temRf) return serie.map((item, i) => this.rendimentoAplicacao(item.ini, ano, i));
      const out = [];
      let ini = Number(serie[0] && serie[0].ini) || 0;
      for (let i = 0; i < serie.length; i++) {
        const orcadoRf = Number(rfMeses[i]) || 0;
        const info = this.rendimentoAplicacao(ini, ano, i);
        info.semRf = true;
        info.rfOrcada = orcadoRf;
        out.push(info);
        ini = ini + (Number(serie[i].variacao) || 0) - orcadoRf + (Number(info.valor) || 0);
      }
      return out;
    };
    const esqA = ladoAplic(par.esq, par.anoEsq, par.v1xv2 ? rf.cmp : null);
    const dirA = ladoAplic(par.dir, par.anoDir, rf.meses);
    const usouSemRf = [esqA, dirA].some((lista) => lista.some((info) => info && info.semRf));
    const somaA = (lista) => lista.reduce((s, info) => s + (Number(info && info.valor) || 0), 0);
    const totE = somaA(esqA);
    const totD = somaA(dirA);
    const mostraE = Number(par.anoEsq) >= 2027;
    const mostraD = Number(par.anoDir) >= 2027;
    const cEsq = esqA.map((info, i) => celulaAplic(info, i === 0 ? "orc-dfc-sep" : "")).join("");
    const cDir = dirA.map((info, i) => {
      const base = esqA[i];
      const variacao = mostraE && mostraD
        ? this.htmlVars(info && info.valor, base && base.valor, par.v1xv2 ? "v1" : "")
        : varAplic();
      return celulaAplic(info, i === 0 ? "orc-dfc-sep" : "") + variacao;
    }).join("");
    const orcado = this.orcadoAplicacao();
    const temSugestao = (lista) => lista.some((info) => info && info.valor != null);
    const textoTot = (lista, tot, mostra) => {
      if (!mostra) return "";
      if (!temSugestao(lista)) return "…";
      return Math.abs(tot) < 0.005 ? "0,00" : this.money(tot);
    };
    let textoConf = "";
    let alertaAplic = false;
    if ((mostraE || mostraD) && !orcado) {
      if (temSugestao(esqA) || temSugestao(dirA)) {
        textoConf = "Sugestão para lançar na linha de aplicação do Excel. Quando a linha entrar no arquivo, a tela compara com estes valores.";
      } else if (this._cdiFalhou) {
        textoConf = "Não consegui o CDI do Banco Central para calcular a sugestão.";
      } else {
        textoConf = "Calculando a sugestão de 80% do CDI para lançar no Excel.";
      }
    } else {
      const confEsq = mostraE ? this.textoConferenciaAplicacao(esqA, orcado && orcado.cmp, par.v1xv2 ? "V1" : "") : null;
      const confDir = mostraD ? this.textoConferenciaAplicacao(dirA, orcado && orcado.meses, par.v1xv2 ? "V2" : "") : null;
      const partesConf = [confEsq, confDir].filter((c) => c && c.texto);
      alertaAplic = partesConf.some((c) => c.alerta);
      textoConf = partesConf.map((c) => c.texto).join(" ");
    }
    if (usouSemRf) textoConf = (textoConf ? textoConf + " " : "") + "A receita financeira já orçada (09.01) ficou fora do saldo da sugestão, para o rendimento não contar duas vezes.";
    const aplic = `<tr class="orc-dfc-aplic${alertaAplic ? " is-alerta" : ""}"><td title="Sugestão de 80% do CDI sobre o saldo inicial. Estes são os valores para lançar no Excel.">Previsão de aplicação${textoConf ? `<small class="orc-dfc-aplic-aviso${alertaAplic ? " is-alerta" : ""}">${this.esc(textoConf)}</small>` : ""}</td>${cEsq}<td class="orc-dfc-sep" title="${mostraE ? "Soma da previsão" : ""}">${textoTot(esqA, totE, mostraE)}</td>${cDir}<td class="orc-dfc-sep" title="${mostraD ? "Soma da previsão" : ""}">${textoTot(dirA, totD, mostraD)}</td>${mostraE && mostraD ? this.htmlVars(totD, totE, par.v1xv2 ? "v1" : "") : varAplic()}</tr>`;
    const folga = `<tr class="orc-dfc-saldo-gap"><td colspan="${span}"></td></tr>`;
    return aplic + folga + linha("", "ini", true) + linha("Saldo final", "fim", false) + linha("Variação", "variacao", false);
  },

  quadroSaldos() {
    if (this.modoV1xV2()) return "";
    const corte = this._corte == null ? this.corteForecast() : this._corte;
    if (this._saldoEstado !== "ok" || corte <= 0) return "";
    const mes = this.mesSaldo();
    const iniData = this.dataSaldo(2026, mes);
    const fimData = this.dataSaldo(2026, mes + 1);
    const mapaIni = (this._saldoMap && this._saldoMap[iniData]) || {};
    const mapaFim = (this._saldoMap && this._saldoMap[fimData]) || {};
    const escolhidas = new Set(this.contasEscolhidas());
    const varias = this.empresasDoSaldo().length > 1;
    const linhaDe = (c) => {
      const a = Number(mapaIni[c.chave]) || 0;
      const b = Number(mapaFim[c.chave]) || 0;
      return { nome: this.rotuloConta(c, varias), ini: a, fim: b, variacao: b - a };
    };
    const viva = (r) => Math.abs(r.ini) >= 0.005 || Math.abs(r.fim) >= 0.005;
    const ordem = (x, y) => String(x.nome).localeCompare(String(y.nome), "pt");
    const linhas = (this._saldoContas || []).filter((c) => escolhidas.has(c.chave) && !this.contaForaDoSaldo(c)).map(linhaDe).filter(viva).sort(ordem);
    const fora = (this._saldoContas || []).filter((c) => this.contaForaDoSaldo(c)).map(linhaDe).filter(viva).sort(ordem);
    const somar = (lista) => lista.reduce((s, r) => ({ ini: s.ini + r.ini, fim: s.fim + r.fim, variacao: s.variacao + r.variacao }), { ini: 0, fim: 0, variacao: 0 });
    const tot = somar(linhas);
    const totFora = somar(fora);
    const corpoDe = (lista) => lista.map((r) => `<tr><td>${this.esc(r.nome)}</td><td>${this.money(r.ini)}</td><td>${this.money(r.fim)}</td><td class="${r.variacao < -0.005 ? "orc-dfc-neg" : ""}">${this.money(r.variacao)}</td></tr>`).join("");
    const cabeca = `<thead><tr><th>Conta</th><th>Saldo em ${this.dataBr(iniData)}</th><th>Saldo em ${this.dataBr(fimData)}</th><th>Variação</th></tr></thead>`;
    const abertura = this.dataSaldo(2026, 0);
    const mapaAbertura = (this._saldoMap && this._saldoMap[abertura]) || {};
    const checks = this._saldoPicker ? (this._saldoContas || []).filter((c) => !this.contaForaDoSaldo(c)).map((c) => {
      const on = escolhidas.has(c.chave);
      const saldo = Number(mapaAbertura[c.chave]) || 0;
      return `<label class="orc-dfc-conta${this.ehContaAnalise(c) ? "" : " is-fora"}"><input type="checkbox" data-saldo-conta="${this.esc(c.chave)}" ${on ? "checked" : ""}> <span>${this.esc(this.rotuloConta(c, varias))}</span><b>${this.money(saldo)}</b></label>`;
    }).join("") : "";
    const resultado = this.resultadoMes(mes);
    const grupoFora = fora.length ? `<div class="orc-dfc-fora">
      <h3>Fora do saldo</h3>
      <p>PAR, REAPROPFIN, 1-6 e 1-1. Estes saldos não entram no saldo inicial nem no saldo final.</p>
      <div class="orc-dfc-scroll orc-dfc-quadro-scroll">
        <table class="orc-dfc-table orc-dfc-quadro-tab">
          ${cabeca}
          <tbody>${corpoDe(fora)}</tbody>
          <tfoot><tr class="orc-dfc-fora"><td>Total</td><td>${this.money(totFora.ini)}</td><td>${this.money(totFora.fim)}</td><td class="${totFora.variacao < -0.005 ? "orc-dfc-neg" : ""}">${this.money(totFora.variacao)}</td></tr></tfoot>
        </table>
      </div>
    </div>` : "";
    return `<section class="orc-dfc-quadro">
      ${this._saldoPicker ? `<div class="orc-dfc-checks"><p>Saldo inicial de 2026, em ${this.dataBr(abertura)}. Marque as contas que entram nessa apuração. Terracotta, aplicações, PAR, REAPROPFIN, 1-6 e 1-1 ficam de fora. O realizado dos meses seguintes usa as mesmas contas. No forecast, o saldo inicial é o saldo final do mês anterior e o saldo final soma a variação de caixa do mês. Em 2027, janeiro começa com o saldo final de dezembro de 2026 e cada mês seguinte parte do saldo final do anterior.</p>${checks || "<span>Nenhuma conta de caixa voltou da consulta.</span>"}</div>` : ""}
      <h3>Contas em ${this.MESES[mes]} de 2026</h3>
      <p>Início em ${this.dataBr(iniData)} e fim em ${this.dataBr(fimData)}, ${this._saldoFonte === "contas" ? "pelo saldo das contas correntes" : (this._saldoFonte === "misto" ? "pelo balancete societário e, onde ele não respondeu, pelo saldo das contas correntes" : "pelo balancete de verificação societário")}. A variação é o saldo final menos o saldo inicial. A geração do resultado deste mês no DFC foi ${this.money(resultado)}.</p>
      <div class="orc-dfc-scroll orc-dfc-quadro-scroll">
        <table class="orc-dfc-table orc-dfc-quadro-tab">
          ${cabeca}
          <tbody>${corpoDe(linhas) || `<tr><td colspan="4">Nenhuma conta marcada. Clique em Saldo inicial para escolher.</td></tr>`}</tbody>
          <tfoot><tr><td>Total</td><td>${this.money(tot.ini)}</td><td>${this.money(tot.fim)}</td><td class="${tot.variacao < -0.005 ? "orc-dfc-neg" : ""}">${this.money(tot.variacao)}</td></tr></tfoot>
        </table>
      </div>
      ${grupoFora}
    </section>`;
  },

  ligarSaldos(raiz) {
    const box = raiz || document.getElementById("orc-dfc-body");
    if (!box) return;
    const self = this;
    box.querySelectorAll("[data-saldo-mes]").forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        self.verSaldoMes(btn.getAttribute("data-saldo-mes"));
      });
    });
    box.querySelectorAll("[data-saldo-abrir]").forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        self.abrirEscolhaSaldos();
      });
    });
    box.querySelectorAll("[data-saldo-conta]").forEach((inp) => {
      inp.addEventListener("change", () => self.toggleSaldoConta(inp.getAttribute("data-saldo-conta"), inp.checked));
    });
  },

  textoLead() {
    const comum = "O saldo final de 2026 é o saldo inicial de janeiro de 2027, e cada mês seguinte parte do saldo final do anterior. " + this.textoCorte() + " O realizado vem do caixa e banco.";
    if (this.modoV1xV2()) return "V1 x V2: à esquerda a V1 de 2027, à direita a V2. As duas começam janeiro com o saldo final de 2026. A previsão de aplicação, depois da variação de caixa, é 80% do CDI sobre o saldo inicial de cada mês. Ligue Variação R$ ou % para ver quanto a V2 muda em relação à V1.";
    if (this.comparando()) return "A V1 é a base de 2027 que já estava carregada. A V2 é o arquivo novo. A variação de cada mês de 2027 compara a V2 com a V1. " + comum;
    if (this._v2 && this.versao === "1") return "Você está na V1, a base anterior de 2027. A variação de cada mês de 2027 compara com o mesmo mês de 2026. " + comum;
    return "Janeiro a dezembro de 2026, o total, e depois janeiro a dezembro de 2027. A variação ao lado de cada mês de 2027 compara com o mesmo mês de 2026. " + comum;
  },

  setVersao(id) {
    const temV2 = !!(this._v2 && Array.isArray(this._v2.lines) && this._v2.lines.length);
    if ((id === "2" || id === "12") && !temV2) return;
    this.versao = id === "12" ? "12" : (id === "2" ? "2" : "1");
    this._versaoEscolhida = true;
    // 03/12/2026: trocar de versão mantém os filtros de empreendimento, plano e grupo (antes zerava tudo).
    // Não poda: se o centro não tiver valores na outra versão, a tabela mostra zerado em vez de voltar a "Todos".
    const lead = document.getElementById("orc-dfc-lead");
    if (lead) lead.textContent = this.textoLead();
    this.paintVersao();
    this.paintMeta();
    this.paintEmp();
    this.paintCc();
    this.paintPlan();
    this.paintGrupo();
    this.paintBody();
  },

  paintVersao() {
    const box = document.getElementById("orc-dfc-versoes");
    if (!box) return;
    const tem2 = !!(this._v2 && Array.isArray(this._v2.lines) && this._v2.lines.length);
    if (!tem2) {
      box.innerHTML = "";
      return;
    }
    const btn = (id, label) => {
      const on = this.versao === id;
      return `<button type="button" role="tab" class="ml-tab${on ? " is-active" : ""}" data-dfc-versao="${id}" aria-selected="${on ? "true" : "false"}">${label}</button>`;
    };
    const temV1 = !!(this._v1 && Array.isArray(this._v1.lines) && this._v1.lines.length);
    box.innerHTML = `<div class="ml-tabs" role="tablist">${btn("1", "V1")}${btn("2", "V2")}${temV1 ? btn("12", "V1 x V2") : ""}</div>`;
    box.querySelectorAll("[data-dfc-versao]").forEach((el) => {
      el.addEventListener("click", () => this.setVersao(el.getAttribute("data-dfc-versao")));
    });
  },

  paintMeta(src) {
    const el = document.getElementById("orc-dfc-meta");
    if (!el) return;
    const pack = src || this.origem();
    const n = (pack.lines || []).length;
    const nome = pack.fileName || "Base 2027";
    const marca = this.modoV1xV2() ? "V1 x V2 · V2" : (this.usaV2() ? "V2" : "V1");
    const estado = this.erro
      ? " · " + this.erro
      : (this._nuvemOk ? " · salvo na nuvem" : (this._nuvemMsg ? " · " + this._nuvemMsg : ""));
    const outra = this._v2 && this._v1
      ? (" · " + (this.usaV2() ? "V1 " + (this._v1.fileName || "base") : "V2 " + (this._v2.fileName || "arquivo")))
      : "";
    el.textContent = n ? (marca + " · " + nome + " · " + n.toLocaleString("pt-BR") + " lançamentos" + outra + estado) : ("Nenhum orçamento carregado." + estado);
  },

  paintEmp() {
    const box = document.getElementById("orc-dfc-emp-box");
    if (!box || !window.MlEmpresaFilter) return;
    const items = this.empresas();
    box.innerHTML = MlEmpresaFilter.html({
      id: "orc-dfc-emp",
      label: "Empresas",
      items,
      selectedIds: this.selectedCompanyIds.map(String),
      open: this.companyDropOpen,
      query: this.companyQuery,
      emptyMeansAll: true
    });
    MlEmpresaFilter.bind("orc-dfc-emp", {
      toggleOpen: () => {
        this.companyDropOpen = !this.companyDropOpen;
        if (this.companyDropOpen) {
          this.ccDropOpen = false;
          this.planDropOpen = false;
          this.grupoDropOpen = false;
          this.paintCc();
          this.paintPlan();
          this.paintGrupo();
        }
        this.paintEmp();
      },
      setQuery: (q) => {
        this.companyQuery = q || "";
        const list = document.getElementById("orc-dfc-emp-list");
        if (list) {
          list.innerHTML = MlEmpresaFilter.listHtml({
            id: "orc-dfc-emp",
            items,
            selectedIds: this.selectedCompanyIds,
            query: this.companyQuery
          });
        }
      },
      toggleId: (id, on) => {
        const sid = String(id);
        if (on) {
          if (!this.selectedCompanyIds.includes(sid)) this.selectedCompanyIds.push(sid);
        } else {
          this.selectedCompanyIds = this.selectedCompanyIds.filter((x) => x !== sid);
        }
        this.companyDropOpen = true;
        this.podarCentros();
        this.podarPlanos();
        this.paintEmp();
        this.paintCc();
        this.paintPlan();
        this.paintBody();
      },
      selectAll: () => {
        this.selectedCompanyIds = items.map((c) => c.id);
        this.companyDropOpen = true;
        this.podarCentros();
        this.podarPlanos();
        this.paintEmp();
        this.paintCc();
        this.paintPlan();
        this.paintBody();
      },
      selectNone: () => {
        this.selectedCompanyIds = [];
        this.companyDropOpen = true;
        this.podarCentros();
        this.podarPlanos();
        this.paintEmp();
        this.paintCc();
        this.paintPlan();
        this.paintBody();
      }
    });
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  },

  paintCc() {
    const box = document.getElementById("orc-dfc-cc-box");
    if (!box || !window.MlEmpresaFilter) return;
    const items = this.empreendimentos();
    // 03/12/2026: empreendimento marcado que não tem lançamento nesta versão continua na lista (e no filtro).
    this._ccNomes = this._ccNomes || {};
    items.forEach((c) => { this._ccNomes[String(c.id)] = c.name; });
    const naLista = new Set(items.map((c) => String(c.id)));
    this.selectedCcIds.forEach((id) => {
      if (!naLista.has(String(id))) items.push({ id: String(id), name: this._ccNomes[String(id)] || String(id) });
    });
    box.innerHTML = MlEmpresaFilter.html({
      id: "orc-dfc-cc",
      label: "Empreendimentos",
      items,
      selectedIds: this.selectedCcIds.map(String),
      open: this.ccDropOpen,
      query: this.ccQuery,
      emptyMeansAll: true,
      nouns: {
        singular: "empreendimento",
        plural: "empreendimentos",
        none: "Nenhum empreendimento",
        noMatch: "Nenhum empreendimento com esse nome."
      }
    });
    MlEmpresaFilter.bind("orc-dfc-cc", {
      toggleOpen: () => {
        this.ccDropOpen = !this.ccDropOpen;
        if (this.ccDropOpen) {
          this.companyDropOpen = false;
          this.planDropOpen = false;
          this.grupoDropOpen = false;
          this.paintEmp();
          this.paintPlan();
          this.paintGrupo();
        }
        this.paintCc();
      },
      setQuery: (q) => {
        this.ccQuery = q || "";
        const list = document.getElementById("orc-dfc-cc-list");
        if (list) {
          list.innerHTML = MlEmpresaFilter.listHtml({
            id: "orc-dfc-cc",
            items,
            selectedIds: this.selectedCcIds,
            query: this.ccQuery,
            nouns: { singular: "empreendimento", noMatch: "Nenhum empreendimento com esse nome." }
          });
        }
      },
      toggleId: (id, on) => {
        const sid = String(id);
        if (on) {
          if (!this.selectedCcIds.includes(sid)) this.selectedCcIds.push(sid);
        } else {
          this.selectedCcIds = this.selectedCcIds.filter((x) => x !== sid);
        }
        this.ccDropOpen = true;
        this.podarPlanos();
        this.paintCc();
        this.paintPlan();
        this.paintBody();
      },
      selectAll: () => {
        this.selectedCcIds = items.map((c) => c.id);
        this.ccDropOpen = true;
        this.podarPlanos();
        this.paintCc();
        this.paintPlan();
        this.paintBody();
      },
      selectNone: () => {
        this.selectedCcIds = [];
        this.ccDropOpen = true;
        this.podarPlanos();
        this.paintCc();
        this.paintPlan();
        this.paintBody();
      }
    });
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  },

  paintPlan() {
    const box = document.getElementById("orc-dfc-plan-box");
    if (!box || !window.MlEmpresaFilter) return;
    const items = this.planos();
    const nouns = {
      singular: "plano",
      plural: "planos",
      none: "Nenhum plano",
      noMatch: "Nenhum plano com esse nome."
    };
    box.innerHTML = MlEmpresaFilter.html({
      id: "orc-dfc-plan",
      label: "Plano financeiro",
      items,
      selectedIds: (this.selectedPlanIds || []).map(String),
      open: this.planDropOpen,
      query: this.planQuery,
      emptyMeansAll: true,
      nouns
    });
    MlEmpresaFilter.bind("orc-dfc-plan", {
      toggleOpen: () => {
        this.planDropOpen = !this.planDropOpen;
        if (this.planDropOpen) {
          this.companyDropOpen = false;
          this.ccDropOpen = false;
          this.grupoDropOpen = false;
          this.paintEmp();
          this.paintCc();
          this.paintGrupo();
        }
        this.paintPlan();
      },
      setQuery: (q) => {
        this.planQuery = q || "";
        const list = document.getElementById("orc-dfc-plan-list");
        if (list) {
          list.innerHTML = MlEmpresaFilter.listHtml({
            id: "orc-dfc-plan",
            items,
            selectedIds: this.selectedPlanIds,
            query: this.planQuery,
            nouns
          });
        }
      },
      toggleId: (id, on) => {
        const sid = String(id);
        if (on) {
          if (!this.selectedPlanIds.includes(sid)) this.selectedPlanIds.push(sid);
        } else {
          this.selectedPlanIds = this.selectedPlanIds.filter((x) => x !== sid);
        }
        this.planDropOpen = true;
        this.paintPlan();
        this.paintBody();
      },
      selectAll: () => {
        this.selectedPlanIds = items.map((p) => p.id);
        this.planDropOpen = true;
        this.paintPlan();
        this.paintBody();
      },
      selectNone: () => {
        this.selectedPlanIds = [];
        this.planDropOpen = true;
        this.paintPlan();
        this.paintBody();
      }
    });
    if (window.lucide && lucide.createIcons) lucide.createIcons();
    this.garantirCatalogoPlano();
  },

  paintGrupo() {
    const box = document.getElementById("orc-dfc-cd-box");
    if (!box || !window.MlEmpresaFilter) return;
    const items = this.itensGrupo();
    const nouns = {
      singular: "grupo",
      plural: "grupos",
      none: "Nenhum grupo",
      noMatch: "Nenhum grupo com esse nome."
    };
    box.innerHTML = MlEmpresaFilter.html({
      id: "orc-dfc-cd",
      label: "Custos e despesas",
      items,
      selectedIds: (this.selectedGrupoIds || []).map(String),
      open: this.grupoDropOpen,
      query: this.grupoQuery,
      emptyMeansAll: true,
      keepOrder: true,
      nouns
    });
    MlEmpresaFilter.bind("orc-dfc-cd", {
      toggleOpen: () => {
        this.grupoDropOpen = !this.grupoDropOpen;
        if (this.grupoDropOpen) {
          this.companyDropOpen = false;
          this.ccDropOpen = false;
          this.planDropOpen = false;
          this.paintEmp();
          this.paintCc();
          this.paintPlan();
        }
        this.paintGrupo();
      },
      setQuery: (q) => {
        this.grupoQuery = q || "";
        const list = document.getElementById("orc-dfc-cd-list");
        if (list) {
          list.innerHTML = MlEmpresaFilter.listHtml({
            id: "orc-dfc-cd",
            items,
            selectedIds: this.selectedGrupoIds,
            query: this.grupoQuery,
            keepOrder: true,
            nouns
          });
        }
      },
      toggleId: (id, on) => {
        const tudoPlano = !this.filtroPlanoLigado();
        const sid = String(id);
        if (on) {
          if (!this.selectedGrupoIds.includes(sid)) this.selectedGrupoIds.push(sid);
        } else {
          this.selectedGrupoIds = this.selectedGrupoIds.filter((x) => x !== sid);
        }
        this.grupoDropOpen = true;
        // Plano financeiro em "Todos" continua em Todos depois de mudar os grupos.
        if (tudoPlano) this.selectedPlanIds = []; else this.podarPlanos();
        this.paintGrupo();
        this.paintPlan();
        this.paintBody();
      },
      selectAll: () => {
        const tudoPlano = !this.filtroPlanoLigado();
        this.selectedGrupoIds = items.map((g) => g.id);
        this.grupoDropOpen = true;
        // Plano financeiro em "Todos" continua em Todos depois de mudar os grupos.
        if (tudoPlano) this.selectedPlanIds = []; else this.podarPlanos();
        this.paintGrupo();
        this.paintPlan();
        this.paintBody();
      },
      selectNone: () => {
        const tudoPlano = !this.filtroPlanoLigado();
        this.selectedGrupoIds = [];
        this.grupoDropOpen = true;
        // Plano financeiro em "Todos" continua em Todos depois de mudar os grupos.
        if (tudoPlano) this.selectedPlanIds = []; else this.podarPlanos();
        this.paintGrupo();
        this.paintPlan();
        this.paintBody();
      }
    });
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  },

  paintBody() {
    const body = document.getElementById("orc-dfc-body");
    const foraEl = document.getElementById("orc-dfc-fora");
    if (!body) return;
    if (this.busy) {
      body.innerHTML = `
        <div class="ml-load orc-dfc-load">
          <div class="loading-spinner" aria-hidden="true"></div>
          <div class="loading-status-text">Lendo o Excel do orçamento…</div>
          <div class="ml-load-track"><div class="loading-progress-bar" style="width:45%"></div></div>
        </div>`;
      if (foraEl) foraEl.innerHTML = "";
      return;
    }
    if (!this.lines().length) {
      body.innerHTML = `<div class="orc-dfc-erro">${this.esc(this.erro || "Suba o Excel do orçamento 2027 para montar o DFC.")}</div>`;
      if (foraEl) foraEl.innerHTML = "";
      return;
    }
    const rolagem = body.querySelector(".orc-dfc-scroll");
    const keepTop = rolagem ? rolagem.scrollTop : 0;
    const keepLeft = rolagem ? rolagem.scrollLeft : 0;
    const { rows, fora } = this.visao === "2" ? this.montarVisao2() : this.montar();
    this._linhasDfc = rows;
    const corte = this.inicioForecast();
    const extras = (this.varRs ? `<th class="orc-dfc-vcol">Var R$</th>` : "") + (this.varPct ? `<th class="orc-dfc-vcol">Var %</th>` : "");
    const v1xv2 = this.modoV1xV2();
    const h26 = this.MESES.map((m, i) => {
      const fc = !v1xv2 && i >= corte;
      const cls = [i === 0 ? "orc-dfc-sep" : "", fc ? "orc-dfc-fc" : (v1xv2 ? "" : "orc-dfc-real")].filter(Boolean).join(" ");
      const sub = v1xv2 ? "" : `<small>${fc ? "Forecast" : "Realizado"}</small>`;
      const title = v1xv2 ? "2027 · V1" : (fc ? "Forecast de 2026" : "Realizado de 2026");
      return `<th class="${cls}" title="${title}">${m}${sub}</th>`;
    }).join("") + `<th class="orc-dfc-sep">Total</th>`;
    const h27 = this.MESES.map((m, i) => `<th${i === 0 ? " class=\"orc-dfc-sep\"" : ""}>${m}</th>${extras}`).join("") + `<th class="orc-dfc-sep">Total</th>${extras}`;
    const rotulo27 = this.usaV2() ? "2027 · V2" : (this._v2 ? "2027 · V1" : "2027");
    const nReal = v1xv2 ? 0 : Math.max(0, Math.min(12, corte));
    const nFc = v1xv2 ? 0 : 12 - nReal;
    const hEsq = v1xv2
      ? `<th colspan="13" class="orc-dfc-mes">2027 · V1</th>`
      : `${nReal ? `<th colspan="${nReal}" class="orc-dfc-mes orc-dfc-mes-real">2026 · Realizado</th>` : ""}${nFc ? `<th colspan="${nFc}" class="orc-dfc-mes orc-dfc-mes-fc">2026 · Forecast</th>` : ""}<th class="orc-dfc-mes">Total</th>`;
    const h1 = `${hEsq}<th colspan="${13 * (1 + this.colsVar())}" class="orc-dfc-mes is-alt">${rotulo27}</th>`;
    const h2 = h26 + h27;
    const trs = rows.map((r) => {
      const cls = [
        r.isAccount ? "orc-dfc-acc" : "",
        r.isCc ? "orc-dfc-cc" : "",
        r.kind === "empresa" ? "orc-dfc-emp2" : "",
        r.kind === "linha" ? "orc-dfc-linha2" : "",
        r.type === "formula" ? "orc-dfc-formula" : "",
        r.type === "total_n1" ? "orc-dfc-n1" : "",
        r.id === "g_08" ? "orc-dfc-fcf" : "",
        r.id === "g_03" ? "orc-dfc-saida-forte" : "",
        (r.id === "g_02" || r.id === "g_04" || r.id === "g_05") ? "orc-dfc-saida" : ""
      ].filter(Boolean).join(" ");
      const ico = r.hasKids
        ? `<i data-lucide="${(this.visao === "2" ? this.expanded2 : this.expanded).has(r.id) ? "chevron-down" : "chevron-right"}"></i>`
        : `<i class="orc-dfc-no"></i>`;
      const base = (v1xv2 ? r.cmp : r.base) || [];
      const c26 = (r.months || []).map((v, i) => {
        const real = Number(base[i]) || 0;
        const chave = !v1xv2 && i < corte ? (r.id + "||" + i) : "";
        const abre = chave ? " orc-dfc-abre" : "";
        const marca = chave ? ` data-orc-2026="${this.esc(chave)}"` : "";
        const neg = real < -0.005 ? " orc-dfc-neg" : "";
        const sep = i === 0 ? " orc-dfc-sep" : "";
        const fc = !v1xv2 && i >= corte ? " orc-dfc-fc" : "";
        const titulo = (v1xv2 ? "V1 " : (i >= corte ? "Forecast " : "Realizado ")) + this.money(real);
        return `<td class="${(sep + neg + abre + fc).trim()}"${marca} title="${this.esc(titulo + (chave ? " · Ver lançamentos" : ""))}">${this.money(real)}</td>`;
      }).join("");
      const baseTotal = Number(v1xv2 ? r.cmpTotal : r.baseTotal) || 0;
      const ref = this.refLinha(r);
      const modoVar = this.comparando() ? "v1" : "";
      const chaveTot = !v1xv2 && corte > 0 ? (r.id + "||t") : "";
      const tot26 = `<td class="orc-dfc-sep${baseTotal < -0.005 ? " orc-dfc-neg" : ""}${chaveTot ? " orc-dfc-abre" : ""}"${chaveTot ? ` data-orc-2026="${this.esc(chaveTot)}"` : ""} title="${v1xv2 ? "Total da V1" : "Total de 2026"}">${this.money(baseTotal)}</td>`;
      const tot27 = (r.months || []).reduce((a, b) => a + (Number(b) || 0), 0);
      const c27 = (r.months || []).map((v, i) => {
        const n = Number(v) || 0;
        const sep = i === 0 ? " orc-dfc-sep" : "";
        return `<td class="${sep.trim()}${n < -0.005 ? " orc-dfc-neg" : ""}">${this.money(n)}</td>${this.htmlVars(n, ref.meses[i], modoVar)}`;
      }).join("") + `<td class="orc-dfc-sep${tot27 < -0.005 ? " orc-dfc-neg" : ""}" title="${v1xv2 ? "Total da V2" : "Total de 2027"}">${this.money(tot27)}</td>${this.htmlVars(tot27, ref.total, modoVar)}`;
      const click = r.hasKids ? ` data-dfc-id="${this.esc(r.id)}"` : "";
      return `<tr class="${cls}"${click}>
        <td style="padding-left:${6 + r.level * 8}px">${ico}<span>${this.esc(r.name)}</span></td>
        ${c26}
        ${tot26}
        ${c27}
      </tr>`;
    }).join("");
    let avisoBase = "";
    if (this._caixaEstado === "lendo") avisoBase = `<div class="orc-dfc-erro orc-dfc-caixa-msg">${this.esc(this._caixaMsg || "Lendo o realizado de 2026 no caixa e banco…")}</div>`;
    else if (this._caixaEstado === "erro") avisoBase = `<div class="orc-dfc-erro">${this.esc(this._caixaErro || "Falha ao ler o realizado de 2026 no caixa e banco.")}</div>`;
    else if (this._caixaEstado === "vazio") avisoBase = `<div class="orc-dfc-erro">O caixa e banco não devolveu movimento realizado em 2026 para essas empresas.</div>`;
    else if (this._caixaAviso) avisoBase = `<div class="orc-dfc-erro">${this.esc(this._caixaAviso)}</div>`;
    const aviso = this.erro ? `<div class="orc-dfc-erro">${this.esc(this.erro)}</div>` : "";
    const notaVisao = this.visao === "2"
      ? `<p class="orc-dfc-lead">Visão 2: receitas e impostos abrem na empresa. Custos e despesas abrem primeiro na linha (04.01, 05.01) e depois na empresa. Centro de custo e plano financeiro abrem no clique.</p>`
      : "";
    body.innerHTML = `
      ${aviso}
      ${avisoBase}
      ${notaVisao}
      <div class="orc-dfc-scroll">
        <table class="orc-dfc-table orc-dfc-cmp">
          <thead><tr><th rowspan="2">Conta</th>${h1}</tr><tr>${h2}</tr></thead>
          <tbody>${trs}</tbody>
          <tfoot id="orc-dfc-saldo-foot">${this.htmlSaldos()}</tfoot>
        </table>
      </div>
      <div id="orc-dfc-saldos">${this.quadroSaldos()}</div>`;
    const nova = body.querySelector(".orc-dfc-scroll");
    if (nova) {
      const devolver = () => {
        if (!nova.isConnected) return;
        nova.scrollTop = keepTop;
        nova.scrollLeft = keepLeft;
      };
      devolver();
      requestAnimationFrame(devolver);
    }
    body.querySelectorAll("[data-dfc-id]").forEach((tr) => {
      tr.addEventListener("click", () => this.toggle(tr.getAttribute("data-dfc-id")));
    });
    body.querySelectorAll("[data-orc-2026]").forEach((td) => {
      td.addEventListener("click", (ev) => {
        ev.stopPropagation();
        this.abrirCelula2026(td.getAttribute("data-orc-2026"));
      });
    });
    this.ligarSaldos(body);
    this.pedirSaldos();
    this.garantirCdi();
    if (foraEl) {
      if (!fora.length) {
        foraEl.innerHTML = "";
        foraEl.hidden = true;
      } else {
        foraEl.hidden = false;
        foraEl.innerHTML = `
          <div class="orc-dfc-alerta">
            <strong>Contas fora do DFC</strong>
            <p>Estas contas do Excel não têm lugar na visão e ficaram de fora da soma.</p>
            <ul>
              ${fora.map((f) => `<li><b>${this.esc(f.conta)}</b> ${this.esc(f.cn)}<span>${this.money(f.total)}</span></li>`).join("")}
            </ul>
          </div>`;
      }
    }
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  },

  gravarLocal(pack) {
    const json = JSON.stringify(pack);
    const native = window._nativeLocalStorageSetItem || localStorage.setItem.bind(localStorage);
    try {
      native.call(localStorage, this.LS, json);
      return "";
    } catch (e) {
      try { localStorage.removeItem(this.LS); } catch (e2) {}
      return "O arquivo entrou nesta tela, mas o navegador não guardou a cópia local.";
    }
  },

  // dfc_orcamento (+ _linhas) está no Supabase (window.DadosFinanceiro; as funções esperam o cliente ficar pronto).
  // O nome firebasePronto ficou por compatibilidade.
  async firebasePronto() {
    return !!window.DadosFinanceiro;
  },

  async salvarOrcamentoNuvem(pack, idDoc) {
    if (!pack) return;
    const pronto = await this.firebasePronto();
    const D = window.DadosFinanceiro;
    if (!pronto || !D) {
      this._nuvemOk = false;
      this._nuvemMsg = "";
      this.erro = "Os valores estão nesta tela, mas a nuvem não estava disponível.";
      this.paintMeta();
      if (document.getElementById("orc-dfc-body")) this.paintBody();
      return;
    }
    const id = idDoc || (pack.versao === "2" ? "2027_v2" : "2027_v1");
    const n = (pack.lines || []).length;
    const savedAt = pack.savedAt || Date.now();
    try {
      // RPC gravar_dfc_orcamento: troca o cabeçalho e as linhas numa transação (antes: setDoc do doc, das partes
      // __pN e deleteDoc das sobras). Confere a quantidade gravada e relê o savedAt, como antes.
      const gravadas = await D.gravarOrcamentoDfc(id, { fileName: pack.fileName || "", savedAt: savedAt, year: 2027, lines: pack.lines || [] });
      const gravado = await D.lerOrcamentoDfc(id);
      if (Number(gravadas) !== n || !gravado || Number(gravado.savedAt) !== Number(pack.savedAt)) {
        throw new Error("a nuvem não confirmou a gravação");
      }
      this._nuvemOk = true;
      this._nuvemMsg = "";
      this.erro = "";
    } catch (e) {
      this._nuvemOk = false;
      this._nuvemMsg = "";
      this.erro = "Não ficou salvo na nuvem: " + ((e && e.message) || "falha na gravação") + ".";
    }
    this.paintMeta();
    if (document.getElementById("orc-dfc-body")) this.paintBody();
  },

  async lerDocOrcamento(id) {
    const D = window.DadosFinanceiro;
    if (!D) return null;
    // Doc no formato atual: payload = texto JSON das linhas, partes = [].
    const x = await D.lerOrcamentoDfc(id);
    if (!x) return null;
    const texto = x.payload || "";
    let lines = [];
    try { lines = JSON.parse(texto || "[]"); } catch (e) { return null; }
    if (!Array.isArray(lines) || !lines.length) return null;
    return { fileName: x.fileName || "Base 2027", savedAt: Number(x.savedAt) || 0, year: 2027, lines: lines };
  },

  async lerOrcamentoNuvem(token) {
    if (this._ignorarNuvem) return;
    const v1doc = await this.lerDocOrcamento("2027_v1");
    const v2doc = await this.lerDocOrcamento("2027_v2");
    const legado = await this.lerDocOrcamento("2027");
    if (token !== this._bToken) return;
    if (v1doc) {
      this._v1 = this.copiarPack(v1doc, { congelado: true, versao: "1" });
      this.gravarChave(this.LS_V1, this._v1);
    } else if (!(this._v1 && this._v1.congelado)) {
      const base = this.copiarPack(this.maisNovo(this._v1, legado), { congelado: true, versao: "1" });
      if (base) {
        this._v1 = base;
        this.gravarChave(this.LS_V1, base);
        this.salvarOrcamentoNuvem(base, "2027_v1");
      }
    }
    if (token !== this._bToken) return;
    if (v2doc) {
      this._v2 = this.copiarPack(v2doc, { versao: "2" });
      this.gravarChave(this.LS_V2, this._v2);
      if (!this._versaoEscolhida) this.versao = "2";
    }
    this._nuvemOk = true;
    this._nuvemMsg = "";
    if (token !== this._bToken) return;
    if (typeof OrcamentoApp !== "undefined" && (OrcamentoApp.aba === "painel" || OrcamentoApp.aba === "mensal") && window.OrcamentoDfcSlidesApp) {
      const root = document.getElementById("orcamento-root");
      if (root) OrcamentoDfcSlidesApp.pintar(root, OrcamentoApp.aba);
      return;
    }
    if (!document.getElementById("orc-dfc-body")) return;
    const lead = document.getElementById("orc-dfc-lead");
    if (lead) lead.textContent = this.textoLead();
    this.paintVersao();
    this.paintMeta();
    this.paintEmp();
    this.paintCc();
    this.paintPlan();
    this.paintBody();
  },

  async lerArquivo(fileName, buf) {
    this.erro = "";
    this.busy = true;
    this._bToken = (this._bToken || 0) + 1;
    this.paintBody();
    let pack = null;
    try {
      const lines = await this.parseExcel(buf);
      if (!lines.length) throw new Error("O Excel não tem lançamentos com valor. Use a aba Importação, com EMPRESA, CONTA e os meses.");
      pack = { fileName: fileName, savedAt: Date.now(), year: 2027, versao: "2", lines: lines };
      this._v2 = pack;
      this.versao = "2";
      this._versaoEscolhida = true;
      this._custom = pack;
      this._ignorarNuvem = false;
      this._nuvemOk = false;
      this._nuvemMsg = "Salvando a V2 na nuvem…";
      this.gravarChave(this.LS_V2, pack);
    } catch (err) {
      this.erro = (err && err.message) ? err.message : "Não consegui ler esse Excel.";
    }
    this.busy = false;
    const base = document.getElementById("orc-dfc-base");
    if (base) base.hidden = !this._custom;
    this.paintMeta();
    this.paintEmp();
    this.paintCc();
    this.paintPlan();
    this.paintBody();
    this.paintVersao();
    const lead = document.getElementById("orc-dfc-lead");
    if (lead) lead.textContent = this.textoLead();
    if (pack) this.salvarOrcamentoNuvem(pack, "2027_v2");
  },

  voltarBase() {
    this._custom = null;
    this._ignorarNuvem = true;
    this._nuvemOk = false;
    this._nuvemMsg = "";
    this.erro = "";
    try { localStorage.removeItem(this.LS); } catch (e) {}
    this.selectedCompanyIds = [];
    this.selectedCcIds = [];
    this.selectedPlanIds = [];
    this.selectedGrupoIds = [];
    this.planDropOpen = false;
    this.planQuery = "";
    this.grupoDropOpen = false;
    this.grupoQuery = "";
    this._expandInited = false;
    this.expanded = new Set();
    const base = document.getElementById("orc-dfc-base");
    if (base) base.hidden = true;
    this.paintMeta();
    this.paintEmp();
    this.paintCc();
    this.paintPlan();
    this.paintGrupo();
    this._caixaChave = "";
    this.paintBody();
    this.carregarBase();
  },

  cellText(cell) {
    if (!cell || cell.value == null) return "";
    let v = cell.value;
    if (v && typeof v === "object") {
      if (v.result != null) v = v.result;
      else if (Array.isArray(v.richText)) v = v.richText.map((t) => t.text || "").join("");
      else if (v.text != null) v = v.text;
      else v = "";
    }
    return String(v == null ? "" : v).trim();
  },

  round2(n) {
    const x = Number(n);
    return Number.isFinite(x) ? Math.round(x * 100) / 100 : 0;
  },

  parseNum(v) {
    if (typeof v === "number") return this.round2(v);
    const s = String(v == null ? "" : v).trim();
    if (!s) return 0;
    const n = s.indexOf(",") >= 0
      ? Number(s.replace(/\./g, "").replace(",", "."))
      : Number(s);
    return Number.isFinite(n) ? this.round2(n) : 0;
  },

  cellNum(cell) {
    if (!cell || cell.value == null) return 0;
    let v = cell.value;
    if (v && typeof v === "object") {
      if (v.result != null && typeof v.result !== "object") v = v.result;
      else if (Array.isArray(v.richText)) v = v.richText.map((t) => t.text || "").join("");
      else if (v.text != null) v = v.text;
      else v = "";
    }
    return this.parseNum(v);
  },

  colExcel(letters) {
    let n = 0;
    const s = String(letters || "").toUpperCase();
    for (let i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
    return n;
  },

  abaDoNome(wb, nome) {
    if (!wb || !nome) return null;
    const alvo = this.norm(nome);
    let achou = null;
    wb.worksheets.forEach((ws) => {
      if (!achou && this.norm(ws.name) === alvo) achou = ws;
    });
    return achou || (typeof wb.getWorksheet === "function" ? wb.getWorksheet(nome) : null);
  },

  /* A Importação costuma ser fórmula. O número editado está na célula de origem. */
  valorDaFormula(formula, wb, ws, depth) {
    const f = String(formula || "").replace(/^=\+?/, "").replace(/\$/g, "").trim();
    if (!f || !wb) return null;
    const soma = f.match(/^SUM\((.+)\)$/i);
    if (soma) return this.somaIntervalo(soma[1], wb, ws, depth);
    const cruzada = f.match(/^(?:'([^']+)'|([^!]+))!([A-Z]+)(\d+)$/i);
    const local = cruzada ? null : f.match(/^([A-Z]+)(\d+)$/i);
    if (!cruzada && !local) return null;
    const nomeAba = cruzada ? (cruzada[1] || cruzada[2] || "") : "";
    const col = cruzada ? cruzada[3] : local[1];
    const row = Number(cruzada ? cruzada[4] : local[2]);
    if (!col || !row) return null;
    const alvoWs = nomeAba ? this.abaDoNome(wb, nomeAba.trim()) : ws;
    if (!alvoWs || typeof alvoWs.getCell !== "function") return null;
    const alvo = alvoWs.getCell(row, this.colExcel(col));
    const n = this.lerValor(alvo, wb, alvoWs, depth + 1);
    if (n != null) return n;
    if (!alvo || alvo.value == null || alvo.value === "") return 0;
    return null;
  },

  somaIntervalo(texto, wb, ws, depth) {
    const pedaco = String(texto || "").split(",").map((p) => p.trim()).filter(Boolean);
    if (!pedaco.length || pedaco.length > 12) return null;
    let total = 0;
    for (let i = 0; i < pedaco.length; i++) {
      const cruzada = pedaco[i].match(/^(?:'([^']+)'|([^!]+))!([A-Z]+)(\d+):([A-Z]+)(\d+)$/i);
      const local = cruzada ? null : pedaco[i].match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i);
      if (!cruzada && !local) return null;
      const nomeAba = cruzada ? (cruzada[1] || cruzada[2] || "") : "";
      const c1 = this.colExcel(cruzada ? cruzada[3] : local[1]);
      const r1 = Number(cruzada ? cruzada[4] : local[2]);
      const c2 = this.colExcel(cruzada ? cruzada[5] : local[3]);
      const r2 = Number(cruzada ? cruzada[6] : local[4]);
      const alvoWs = nomeAba ? this.abaDoNome(wb, nomeAba) : ws;
      if (!alvoWs) return null;
      const ca = Math.min(c1, c2);
      const cb = Math.max(c1, c2);
      const ra = Math.min(r1, r2);
      const rb = Math.max(r1, r2);
      if (!ca || !c2 || !ra || !r2 || (cb - ca + 1) * (rb - ra + 1) > 400) return null;
      for (let r = ra; r <= rb; r++) {
        for (let c = ca; c <= cb; c++) {
          const celula = alvoWs.getCell(r, c);
          const n = this.lerValor(celula, wb, alvoWs, depth + 1);
          if (n == null) {
            if (celula && (celula.value == null || celula.value === "")) continue;
            return null;
          }
          total += n;
        }
      }
    }
    return this.round2(total);
  },

  lerValor(cell, wb, ws, depth) {
    if (!cell || depth > 3) return null;
    const v = cell.value;
    if (typeof v === "number") return this.round2(v);
    if (typeof v === "string") return this.parseNum(v);
    if (!v || typeof v !== "object") return v == null ? null : this.cellNum(cell);
    if (v.formula) {
      const seguido = this.valorDaFormula(v.formula, wb, ws, depth);
      if (seguido != null) return seguido;
    }
    if (v.result != null && typeof v.result !== "object") return this.parseNum(v.result);
    return null;
  },

  taxaFormula(ws, header) {
    let n = 0;
    let f = 0;
    const max = header.row + 40;
    ws.eachRow((row, r) => {
      if (r <= header.row || r > max) return;
      header.meses.forEach((col) => {
        const v = row.getCell(col).value;
        if (v == null || v === "") return;
        n++;
        if (typeof v === "object" && (v.formula || v.sharedFormula)) f++;
      });
    });
    return n ? f / n : 0;
  },

  cabecalho(ws) {
    for (let r = 1; r <= 8; r++) {
      const row = ws.getRow(r);
      const map = {};
      row.eachCell({ includeEmpty: false }, (cell, col) => {
        const h = this.norm(this.cellText(cell));
        if (h) map[h] = col;
      });
      if (!map.EMPRESA || !map.CONTA || !map.JAN) continue;
      const meses = this.MESES.map((m) => map[m]);
      if (meses.some((c) => !c)) continue;
      return {
        row: r,
        emp: map.EMPRESA,
        cc: map.CODIGO || 0,
        en: map.DESCRICAO || 0,
        conta: map.CONTA,
        cn: map["DESCRICAO CONTA"] || 0,
        obs: map.OBSERVACAO || map.OBS || 0,
        meses
      };
    }
    return null;
  },

  nomeAba(id, nome, used) {
    const limpo = String(nome || "EMPRESA").replace(/[:\\/?*\[\]]/g, " ").replace(/\s+/g, " ").trim();
    let base = String(id) + "-" + limpo;
    if (base.length > 31) base = base.slice(0, 31);
    let name = base;
    let n = 2;
    while (used.has(name.toLowerCase())) {
      const suf = "-" + (n++);
      name = (base.slice(0, Math.max(1, 31 - suf.length)) + suf).slice(0, 31);
    }
    used.add(name.toLowerCase());
    return name;
  },

  pctNum(orc, real) {
    const b = Number(real) || 0;
    if (Math.abs(b) < 0.005) return null;
    return ((Number(orc) || 0) - b) / Math.abs(b);
  },

  preencherDfc(ws, inv, opts) {
    const rows = opts.rows || [];
    const corte = this.inicioForecast();
    const meses = this.MESES;
    const colunas = ["Conta"];
    meses.forEach((m, i) => colunas.push(m + "/26" + (i >= corte ? " forecast" : " realizado")));
    colunas.push("Total 2026");
    meses.forEach((m) => {
      colunas.push(m + "/27");
      if (this.varRs) colunas.push(m + " Var R$");
      if (this.varPct) colunas.push(m + " Var %");
    });
    colunas.push("Total 2027");
    if (this.varRs) colunas.push("Total Var R$");
    if (this.varPct) colunas.push("Total Var %");
    const last = colunas.length;
    const letra = (i) => inv.excelColLetter(i);
    ws.properties.showGridLines = false;
    ws.properties.outlineProperties = { summaryBelow: false, summaryRight: false };
    ws.views = [{ state: "frozen", xSplit: 1, ySplit: 4, topLeftCell: "B5", activeCell: "B5", showGridLines: false }];
    ws.columns = colunas.map((_, i) => ({ width: i === 0 ? 46 : 13 }));
    ws.mergeCells("A1:A2");
    ws.getRow(1).height = 28;
    ws.getRow(2).height = 22;
    ws.getRow(3).height = 8;
    ws.getRow(4).height = 20;
    const sub = opts.visao2
      ? ("Visão 2 · receitas e impostos: empresa, centro de custo, linha e plano. Custos e despesas: linha, empresa, centro de custo e plano. " + this.textoCorte())
      : (opts.varias
      ? (opts.empresa.id + " - " + (opts.empresa.name || ""))
      : (this.comparando() ? ("V2 contra a V1 · " + this.textoCorte()) : ("Orçamento 2027 contra o DFC de 2026 · " + this.textoCorte())));
    const title = ws.getCell("A1");
    title.value = {
      richText: [
        { font: { name: "Calibri", size: 14, bold: true, color: { argb: "FF475569" } }, text: "DFC 2027\n" },
        { font: { name: "Calibri", size: 9, color: { argb: "FF64748B" } }, text: sub }
      ]
    };
    title.alignment = { vertical: "middle", wrapText: true, indent: 8 };
    if (opts.logo && opts.logo.dataUrl) {
      try {
        const img = ws.workbook.addImage({ base64: opts.logo.dataUrl, extension: opts.logo.extension || "png" });
        const px = Math.round(1.54 * 96 / 2.54);
        ws.addImage(img, { tl: { col: 0, row: 0 }, ext: { width: px, height: px } });
      } catch (e) {}
    }
    const fim = this.fimRealizado2026();
    const ind = [
      ["Realizado até", fim ? fim.split("-").reverse().join("/") : "—"],
      ["Linhas", rows.length]
    ];
    ind.forEach((par, i) => {
      const col = 4 + i * 2;
      const c1 = ws.getCell(1, col);
      const c2 = ws.getCell(2, col);
      c1.value = par[0];
      c2.value = par[1];
      inv.excelPaint(c1, { font: { size: 8, bold: true, color: { argb: "FF94A3B8" } }, align: { horizontal: "right", vertical: "middle" } });
      inv.excelPaint(c2, { font: { size: 12, bold: true, color: { argb: "FF0F172A" } }, align: { horizontal: "right", vertical: "middle" } });
    });
    const head = ws.getRow(4);
    colunas.forEach((nome, i) => {
      const cell = head.getCell(i + 1);
      cell.value = nome;
      inv.excelPaint(cell, {
        font: { size: 9, bold: true, color: { argb: "FFFFFFFF" } },
        fill: "FF334155",
        align: { horizontal: i === 0 ? "left" : "right", vertical: "middle" },
        border: true
      });
    });
    rows.forEach((r) => {
      const linha = ws.addRow([]);
      linha.outlineLevel = Math.max(0, Math.min(7, Number(r.level) || 0));
      const valores = [r.name];
      const kinds = ["text"];
      const bases = r.base || [];
      const ref = this.refLinha(r);
      bases.forEach((real) => { valores.push(Number(real) || 0); kinds.push("num"); });
      while (valores.length < 13) { valores.push(0); kinds.push("num"); }
      valores.push(Number(r.baseTotal) || 0);
      kinds.push("num");
      (r.months || []).forEach((orc, i) => {
        const o = Number(orc) || 0;
        const b = this.comparando() ? (Number(ref.meses[i]) || 0) : (Number(bases[i]) || 0);
        valores.push(o);
        kinds.push("num");
        if (this.varRs) { valores.push(o - b); kinds.push("num"); }
        if (this.varPct) { valores.push(this.pctNum(o, b)); kinds.push("pct"); }
      });
      const tot27 = (r.months || []).reduce((a, b) => a + (Number(b) || 0), 0);
      const baseAno = this.comparando() ? (Number(ref.total) || 0) : (Number(r.baseTotal) || 0);
      valores.push(tot27);
      kinds.push("num");
      if (this.varRs) { valores.push(tot27 - baseAno); kinds.push("num"); }
      if (this.varPct) { valores.push(this.pctNum(tot27, baseAno)); kinds.push("pct"); }
      let fill = "FFFFFFFF";
      let fontColor = "FF0F172A";
      let bold = false;
      if (r.kind === "empresa") { fill = "FF0C3D28"; fontColor = "FFFFFFFF"; bold = true; }
      else if (r.kind === "cc" || r.isCc) { fill = "FFE7F6EE"; fontColor = "FF105436"; bold = true; }
      else if (r.kind === "linha") { fill = "FFECFDF5"; fontColor = "FF064E3B"; bold = true; }
      else if (r.kind === "conta" || r.isAccount) { fill = "FFF8FAFC"; bold = true; }
      else if (r.type === "total_n1" || r.kind === "grupo" || r.level === 0) { fill = "FF0C3D28"; fontColor = "FFFFFFFF"; bold = true; }
      else if (r.type === "formula" || r.kind === "formula") { fill = "FFECFDF5"; fontColor = "FF064E3B"; bold = true; }
      valores.forEach((v, i) => {
        const cell = linha.getCell(i + 1);
        const kind = kinds[i] || "text";
        const pct = kind === "pct";
        const num = kind === "num" || pct;
        const zero = kind === "num" && Math.abs(Number(v) || 0) < 0.005;
        cell.value = pct ? (v == null ? null : v) : (zero ? 0 : v);
        const cor = (pct && v < 0) || (kind === "num" && !zero && Number(v) < 0) ? "FFB91C1C" : (zero ? "FF94A3B8" : fontColor);
        inv.excelPaint(cell, {
          font: { size: 9, bold: bold, color: { argb: cor } },
          fill: fill,
          align: { horizontal: i === 0 ? "left" : "right", vertical: "middle", indent: i === 0 ? Math.min(r.level || 0, 8) : 0 },
          border: true,
          numFmt: pct ? "0.0%" : (num ? "#,##0.00" : undefined)
        });
      });
    });
    // 08/12/2026: Saldo inicial, Saldo final e Variação (o quadro de caixa da tela) também vão para o Excel.
    const par = opts.saldos;
    if (par && Array.isArray(par.esq) && Array.isArray(par.dir) && par.esq.length >= 12 && par.dir.length >= 12) {
      ws.addRow([]).height = 8;
      [["Saldo inicial", "ini"], ["Saldo final", "fim"], ["Variação", "variacao"]].forEach(([nome, campo]) => {
        const lado = (serie) => {
          const a = Number(serie[0].ini) || 0;
          const b = Number(serie[11].fim) || 0;
          return campo === "ini" ? a : (campo === "fim" ? b : b - a);
        };
        const valores = [nome];
        const kinds = ["text"];
        par.esq.slice(0, 12).forEach((it) => { valores.push(Number(it[campo]) || 0); kinds.push("num"); });
        const tot26 = lado(par.esq);
        valores.push(tot26); kinds.push("num");
        par.dir.slice(0, 12).forEach((it, i) => {
          const o = Number(it[campo]) || 0;
          const b = Number(par.esq[i][campo]) || 0;
          valores.push(o); kinds.push("num");
          if (this.varRs) { valores.push(o - b); kinds.push("num"); }
          if (this.varPct) { valores.push(this.pctNum(o, b)); kinds.push("pct"); }
        });
        const tot27 = lado(par.dir);
        valores.push(tot27); kinds.push("num");
        if (this.varRs) { valores.push(tot27 - tot26); kinds.push("num"); }
        if (this.varPct) { valores.push(this.pctNum(tot27, tot26)); kinds.push("pct"); }
        const linha = ws.addRow([]);
        valores.forEach((v, i) => {
          const cell = linha.getCell(i + 1);
          const kind = kinds[i];
          const pct = kind === "pct";
          cell.value = pct ? (v == null ? null : v) : v;
          const cor = Number(v) < -0.005 ? "FFB91C1C" : "FF1E3A8A";
          inv.excelPaint(cell, {
            font: { size: 9, bold: true, color: { argb: i === 0 ? "FF1E3A8A" : cor } },
            fill: "FFEEF2FF",
            align: { horizontal: i === 0 ? "left" : "right", vertical: "middle" },
            border: true,
            numFmt: pct ? "0.0%" : (kind === "num" ? "#,##0.00" : undefined)
          });
        });
      });
    }
    if (!(par && Array.isArray(par.esq) && par.esq.length >= 12) && opts.avisoSaldo) {
      ws.addRow([]).height = 8;
      const av = ws.addRow([]);
      ws.mergeCells(av.number, 1, av.number, last);
      const c = av.getCell(1);
      c.value = "Saldo inicial e final: " + opts.avisoSaldo;
      inv.excelPaint(c, { font: { size: 9, bold: true, color: { argb: "FFB45309" } }, fill: "FFFFFBEB", align: { horizontal: "left", vertical: "middle" }, border: true });
    }
    const foot = ws.addRow([]);
    foot.height = 18;
    ws.mergeCells(foot.number, 1, foot.number, last);
    const rodape = foot.getCell(1);
    rodape.value = inv.generatedAtLabel(new Date());
    inv.excelPaint(rodape, { font: { size: 8, italic: true, color: { argb: "FF64748B" } }, align: { horizontal: "left", vertical: "middle" } });
    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: last } };
    return letra;
  },

  async exportExcel() {
    const inv = window.InvestimentoApp;
    if (!inv || typeof inv.ensureExcelJS !== "function") {
      this.erro = "O Excel ainda não carregou. Atualize a página e tente de novo.";
      this.paintBody();
      return;
    }
    if (!this.lines().length) {
      this.erro = "Suba o Excel do orçamento 2027 antes de exportar.";
      this.paintBody();
      return;
    }
    const empresas = this.empresas();
    const sel = this.selectedCompanyIds.map(String);
    const todas = !sel.length || sel.length >= empresas.length;
    const alvos = todas ? empresas : [{ id: "", name: sel.length === 1 ? ((empresas.find((e) => String(e.id) === sel[0]) || {}).name || "") : "Seleção" }];
    const ExcelJS = await inv.ensureExcelJS();
    const wb = new ExcelJS.Workbook();
    wb.creator = "CRM Moura Leite";
    const used = new Set();
    let logo = null;
    try { logo = await inv.logoDataUrl(); } catch (e) { logo = null; }
    const prev = this.selectedCompanyIds.slice();
    // Quadro de caixa (saldo inicial, final e variação) da seleção atual da tela.
    // 11/12/2026: se o saldo ainda não leu (ou está lendo), pede e espera até 2 minutos antes de montar o Excel;
    // se não vier, o Excel leva uma linha dizendo por quê, em vez de sair sem o quadro.
    let saldos = null, avisoSaldo = "";
    if (!todas || this.visao === "2") {
      const btn = document.getElementById("orc-dfc-excel");
      const rotulo = btn ? btn.innerHTML : "";
      try {
        if (this._saldoEstado !== "ok" || this._saldoChave !== this.chaveSaldos()) {
          if (btn) { btn.disabled = true; btn.textContent = "Lendo o saldo…"; }
          this.pedirSaldos();
          const ate = Date.now() + 120000;
          while (this._saldoEstado === "lendo" && Date.now() < ate) await new Promise((r) => setTimeout(r, 500));
        }
        if (this._saldoEstado === "ok") saldos = this.parSaldos();
        else avisoSaldo = this._saldoEstado === "lendo" ? "O saldo de caixa ainda estava sendo lido no Sienge. Gere o Excel de novo em instantes."
          : this._saldoEstado === "vazio" ? "O balancete não devolveu o saldo de caixa no fim do mês."
          : (this._saldoErro || "Não consegui ler o saldo das contas.");
      } catch (e) { saldos = null; avisoSaldo = "Não consegui montar o saldo de caixa: " + (e && e.message || e); }
      finally { if (btn) { btn.disabled = false; btn.innerHTML = rotulo; } }
    }
    try {
      if (this.visao === "2") {
        const pack = this.montarVisao2({ aberto: true });
        const ws = wb.addWorksheet(this.nomeAba("DFC", "visao 2", used), { views: [{ showGridLines: false }] });
        this.preencherDfc(ws, inv, { empresa: { id: "", name: "Visão 2" }, rows: pack.rows, varias: false, visao2: true, logo: logo, saldos: saldos, avisoSaldo });
      } else for (let i = 0; i < (todas ? empresas.length : 1); i++) {
        if (todas) this.selectedCompanyIds = [String(empresas[i].id)];
        const pack = this.montar({ aberto: true });
        const alvo = todas ? empresas[i] : alvos[0];
        const nome = todas ? this.nomeAba(alvo.id, alvo.name, used) : this.nomeAba("DFC", "2027", used);
        const ws = wb.addWorksheet(nome, { views: [{ showGridLines: false }] });
        // Várias abas (uma por empresa): o quadro de caixa é o da seleção da tela, então vai só na aba da seleção única.
        this.preencherDfc(ws, inv, { empresa: alvo, rows: pack.rows, varias: todas, logo: logo, saldos: todas ? null : saldos, avisoSaldo: todas ? "" : avisoSaldo });
      }
    } finally {
      this.selectedCompanyIds = prev;
    }
    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    const fim = (this.fimRealizado2026() || "2026").replace(/-/g, "");
    a.download = "DFC-2027-" + (this.visao === "2" ? "visao-2-" : "") + fim + ".xlsx";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },

  chaveLinha(l) {
    return String(l.e || "") + "|" + String(l.cc || "") + "|" + String(l.conta || "");
  },

  linhasDaAba(ws, header, wb) {
    const lines = [];
    ws.eachRow((row, n) => {
      if (n <= header.row) return;
      const emp = this.cellText(row.getCell(header.emp));
      const conta = this.cellText(row.getCell(header.conta));
      if (!emp && !conta) return;
      const meses = header.meses.map((col) => {
        const n = this.lerValor(row.getCell(col), wb, ws, 0);
        return n == null ? 0 : n;
      });
      if (!meses.some((v) => Math.abs(v) >= 0.005)) return;
      const corte = emp.match(/^(\d+)\s*-\s*(.*)$/);
      lines.push({
        e: corte ? corte[1] : emp,
        enome: corte ? String(corte[2] || "").trim() : emp,
        cc: header.cc ? this.cellText(row.getCell(header.cc)) : "",
        en: header.en ? this.cellText(row.getCell(header.en)) : "",
        conta,
        cn: header.cn ? this.cellText(row.getCell(header.cn)) : "",
        obs: header.obs ? this.cellText(row.getCell(header.obs)) : "",
        m: meses
      });
    });
    return lines;
  },

  async parseExcel(buf) {
    if (typeof ExcelJS === "undefined") {
      throw new Error("O leitor de Excel ainda não carregou. Atualize a página e tente de novo.");
    }
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const abas = [];
    wb.worksheets.forEach((ws) => {
      const h = this.cabecalho(ws);
      if (!h) return;
      const linhas = this.linhasDaAba(ws, h, wb);
      if (!linhas.length) return;
      abas.push({ nome: this.norm(ws.name), linhas: linhas, formulas: this.taxaFormula(ws, h) });
    });
    if (!abas.length) {
      throw new Error("Não achei a planilha com as colunas EMPRESA, CONTA e os meses de janeiro a dezembro.");
    }
    /* A aba Importação é a base. Conta que saiu dela não volta das outras abas, mesmo que uma fórmula antiga ainda calcule o valor. */
    const importacao = abas.filter((a) => a.nome === "IMPORTACAO");
    const fonte = importacao.length ? importacao : abas.slice().sort((a, b) => a.formulas - b.formulas).slice(0, 1);
    const grupos = new Map();
    fonte.forEach((aba) => {
      const por = new Map();
      aba.linhas.forEach((l) => {
        const k = this.chaveLinha(l);
        if (!por.has(k)) por.set(k, []);
        por.get(k).push(l);
      });
      por.forEach((rows, k) => grupos.set(k, rows));
    });
    const lines = [];
    grupos.forEach((rows) => rows.forEach((l) => lines.push(l)));
    return lines;
  }
};
