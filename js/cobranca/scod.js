/**
 * Contas a Receber · Scod
 * Controle de IPTU pela API da SCOD: lista os imóveis com a situação e os débitos de IPTU,
 * abre as parcelas de cada imóvel e gera a CND. Cruza com os clientes do CRM pelo código
 * Sienge que vem no nome, ex.: "FULANO(3058)".
 */
const ScodApp = {
  BASE: "/api/scod-proxy/v3",
  // Tamanhos de página tentados em ordem: a SCOD devolveu "Server Error" (500) com página de 500 itens.
  PAGE_SIZES: [100, 50, 25],
  PAGE_UI: 100,
  SITUACOES: {
    PARAMETRO_INVALIDO: { label: "Parâmetro inválido", cls: "erro" },
    DEBITO_ANO_CORRENTE: { label: "Débito no ano", cls: "debito" },
    DEBITO_ANOS_ANTERIORES: { label: "Débito anos anteriores", cls: "debito" },
    A_VENCER: { label: "A vencer", cls: "vencer" },
    QUITADOS: { label: "Quitado", cls: "ok" },
    EM_ANDAMENTO: { label: "Em andamento", cls: "andamento" }
  },
  state: {
    loading: false,
    status: "",
    prog: 0,
    inicio: 0,
    error: "",
    consulted: false,
    view: "imoveis",
    imoveis: [],
    clientes: [],
    q: "",
    sit: "",
    classe: "",
    cidade: [],
    stLote: [],
    titular: [],
    emp: "",
    emps: [],
    page: 0,
    open: {},
    dados: {},
    cnd: {}
  },

  esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },

  money(n) {
    return (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  },

  digits(s) {
    return String(s || "").replace(/\D/g, "");
  },

  fold(s) {
    return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  },

  dateBr(s) {
    const iso = String(s || "").slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split("-").reverse().join("/") : "—";
  },

  sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  },

  sitInfo(code) {
    const k = String(code || "").toUpperCase();
    return this.SITUACOES[k] || {
      label: k ? k.charAt(0) + k.slice(1).toLowerCase().replace(/_/g, " ") : "—",
      cls: "andamento"
    };
  },

  // A SCOD devolve 429 (Too Many Attempts) quando recebe consultas demais por minuto
  // e às vezes 500/502/503/504 passageiro: tenta de novo até 2 vezes com espera.
  async getJson(path) {
    let erros5xx = 0;
    for (let tentativa = 1; ; tentativa++) {
      const res = await fetch(this.BASE + path, { headers: { Accept: "application/json" } });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return data;
      if (res.status >= 500 && erros5xx < (this._maxRetry5xx == null ? 2 : this._maxRetry5xx)) {
        erros5xx++;
        this.state.status = `A SCOD respondeu com erro (${res.status}). Tentando de novo em ${3 * erros5xx}s…`;
        if (this.state.loading) this.render();
        await this.sleep(3000 * erros5xx);
        continue;
      }
      if (res.status === 429 && tentativa <= 6) {
        const ra = Number(res.headers.get("Retry-After"));
        const espera = Number.isFinite(ra) && ra > 0 ? ra * 1000 : 10000 * tentativa;
        this.state.status = `A SCOD pediu uma pausa. Tentando de novo em ${Math.round(espera / 1000)}s…`;
        if (this.state.loading) this.render();
        await this.sleep(espera);
        continue;
      }
      const err = new Error((data && (data.error || data.message)) || ("SCOD " + res.status));
      err.status = res.status;
      throw err;
    }
  },

  /* Lê todas as páginas de uma lista. faixa = [de, até] da barra de progresso (0-100) que esta lista ocupa.
     Se a primeira página falhar com erro do servidor da SCOD, recomeça com página menor (PAGE_SIZES). */
  async fetchAll(path, listKey, totalPagesKeys, rotulo, faixa) {
    const sep = path.indexOf("?") >= 0 ? "&" : "?";
    const pageList = (data) => (Array.isArray(data[listKey]) ? data[listKey] : []);
    const [de, ate] = faixa || [0, 100];
    const marcar = (feitas, total) => { this.state.prog = Math.round(de + (ate - de) * Math.min(1, feitas / Math.max(1, total))); };
    let ultimoErro = null;
    for (const tam of (this._tamanhos || this.PAGE_SIZES)) {
      const load = (page) => this.getJson(`${path}${sep}pagina=${page}&qntporpagina=${tam}`);
      marcar(0, 1);
      this.mostrarProgresso(`Buscando ${rotulo} na SCOD…`);
      let first;
      try { first = await load(1); } catch (e) {
        ultimoErro = e;
        if (e.status >= 500) continue; // tenta com página menor
        throw e;
      }
      const all = pageList(first).slice();
      // A SCOD pode limitar o tamanho da página (proprietários vêm de 50 em 50); vale o total que ela devolve.
      const pages = totalPagesKeys.map((k) => Number(first[k])).find((n) => Number.isFinite(n) && n > 0) || 1;
      marcar(1, pages);
      // 22/12/2026: 3 páginas ao mesmo tempo e sem a pausa fixa (as esperas de 429/5xx do getJson continuam).
      // A ordem das páginas é mantida.
      const resto = new Array(Math.max(0, pages - 1));
      let prox = 2, feitas = 1;
      const trabalhador = async () => {
        while (prox <= pages) {
          const p = prox++;
          try { resto[p - 2] = pageList(await load(p)); }
          catch (e) { e.message = `${e.message} (${rotulo}, página ${p} de ${pages})`; throw e; }
          marcar(++feitas, pages);
          this.mostrarProgresso(`Buscando ${rotulo} na SCOD…`);
        }
      };
      await Promise.all([1, 2, 3].map(trabalhador));
      resto.forEach((l) => all.push(...(l || [])));
      return all;
    }
    if (ultimoErro) ultimoErro.message = `${ultimoErro.message} (${rotulo}, primeira página)`;
    throw ultimoErro || new Error("SCOD sem resposta");
  },

  /** 17/12/2026 (Israel): a prefeitura às vezes anota no proprietário "…, EM QUE FIGURA COMO COMPROMISSÁRIO RESPONSÁVEL
      FULANO". Fica só quem é o proprietário: o compromissário não entra no nome (nem no "confere"). */
  soProprietario(raw) {
    const s = String(raw || "");
    const m = s.match(/\s*[,;\-–]?\s*(?:EM QUE FIGURA|QUE FIGURA|FIGURANDO|FIGURA COMO|TENDO COMO|COMO COMPROMISS|COMPROMISS)/i);
    if (!m || m.index < 3) return s;
    return s.slice(0, m.index).replace(/[\s,;\-–]+$/, "");
  },

  splitNome(raw) {
    const s = String(raw || "").trim();
    if (!s || s === "-") return { nome: "", codigo: "" };
    const m = s.match(/^(.*?)\s*\((\d+)\)\s*$/);
    return m ? { nome: m[1].trim(), codigo: m[2] } : { nome: s, codigo: "" };
  },

  crmCustomer(codigo) {
    if (!codigo) return null;
    const store = (window.AppState && AppState.customers) || {};
    if (Array.isArray(store)) return store.find((c) => String(c && c.id) === String(codigo)) || null;
    return store[codigo] || store[Number(codigo)] || null;
  },

  crmStatus(codigo, documento) {
    const c = this.crmCustomer(codigo);
    if (!c) return { key: "nao", label: codigo ? "Não encontrado" : "Sem código Sienge" };
    const docCrm = this.digits(c.cpf || c.cnpj || c.cpfCnpj || c.document);
    if (docCrm && documento && docCrm !== this.digits(documento)) {
      return { key: "diverge", label: "Documento diverge", crmNome: c.name || "" };
    }
    return { key: "ok", label: "No CRM", crmNome: c.name || "" };
  },

  /* 11/12/2026: cliente de cada unidade do Sienge (vendas carregadas e fila), para achar o cliente do imóvel da SCOD
     pela unidade quando a SCOD não traz o código do Sienge. Chave "empreendimento|UNIDADE". */
  indiceClientesUnidade() {
    const W = window;
    const idx = new Map();
    const un = (u) => String(u || "").replace(/^\s*\d{4,6}\s*[-–]\s*/, "").trim().toUpperCase().replace(/\s+/g, "");
    const add = (cc, unidade, id, nome) => {
      const c = String(Array.isArray(cc) ? cc[0] : (cc || "")).split(",")[0].trim();
      const u = un(unidade);
      if (!c || !u || !id) return;
      const k = c + "|" + u;
      if (!idx.has(k)) idx.set(k, { customerId: String(id), nome: String(nome || "").trim() });
    };
    ((W.AppState && Array.isArray(W.AppState.sales) && W.AppState.sales) || []).forEach((v) => {
      if (!v) return;
      String(v.unitName || "").split(/\s*,\s*/).forEach((u) => add(v.costCenterId || v.enterpriseId, u, v.customerId || v.clientId, v.customerName || v.clientName));
    });
    ((Array.isArray(W.rawClientList) && W.rawClientList) || []).forEach((c) => {
      if (!c) return;
      String(c.unitName || "").split(/\s*,\s*/).forEach((u) => add(c.costCenterId, u, c.customerId, c.customerName));
    });
    return idx;
  },

  // Nomes parecidos: ao menos dois nomes em comum (ou o nome inteiro quando tem uma palavra só).
  nomesBatem(a, b) {
    const tok = (x) => this.fold(x).toUpperCase().split(/[^A-Z]+/).filter((t) => t.length > 2 && ["DOS", "DAS", "DES"].indexOf(t) < 0);
    const ta = tok(a), tb = tok(b);
    if (!ta.length || !tb.length) return true;
    const comum = ta.filter((t) => tb.indexOf(t) >= 0).length;
    if (comum < Math.min(2, ta.length, tb.length)) return false;
    // 17/12/2026: nome mascarado na SCOD ("JOAO B***** ** ******"): a inicial de cada parte escondida (sobrenome) tem
    // de existir entre as iniciais do outro nome; senão só o primeiro nome confirmaria.
    const mask = (x) => (this.fold(x).toUpperCase().match(/\b[A-Z]\*+/g) || []).map((m) => m[0]);
    const ini = (x) => this.fold(x).toUpperCase().split(/[^A-Z*]+/).filter((t) => /^[A-Z]{3,}$/.test(t)).map((t) => t[0]);
    const confere = (m, outro) => { const iv = ini(outro); return m.every((c) => iv.indexOf(c) >= 0); };
    return confere(mask(a), b) && confere(mask(b), a);
  },

  /* Classe do imóvel para a coluna CRM: código do Sienge na SCOD (como antes); senão o cliente da unidade achada. */
  classificar(i, idxCli) {
    const codigo = i.comp.codigo || i.dono.codigo;
    if (codigo) { i.cliente = null; return; }
    const g = i.sienge;
    if (!g) { i.cliente = null; i.crm = { key: "nao", label: "Sem unidade no Sienge" }; return; }
    const c = idxCli.get(String(g.empId) + "|" + String(g.unidade).toUpperCase().replace(/\s+/g, "")) || null;
    i.cliente = c;
    if (!c) {
      i.crm = idxCli.size ? { key: "estoque", label: "Unidade sem cliente" } : { key: "estoque", label: "Unidade achada (carregue as vendas)" };
      return;
    }
    const nomeScod = i.comp.nome || i.dono.nome;
    const bate = this.nomesBatem(nomeScod, c.nome);
    i.crm = bate ? { key: "unid", label: "Cliente pela unidade", crmNome: c.nome, customerId: c.customerId }
      : { key: "diverge", label: "Nome diverge", crmNome: c.nome, customerId: c.customerId };
  },

  /* 15/12/2026: status do lote no Sienge (estoque_comercial) por "empreendimento|UNIDADE", para a coluna
     Status do lote e para conferir se o titular do contrato é o proprietário que consta na prefeitura. */
  carregarStatusSienge() {
    if (this._idxLote) return Promise.resolve(this._idxLote);
    if (this._idxLoteP) return this._idxLoteP;
    const un = (u) => String(u || "").replace(/^\s*\d{4,6}\s*[-–]\s*/, "").trim().toUpperCase().replace(/\s+/g, "");
    // Mais de uma linha por unidade (ex.: distrato e nova venda): fica a venda ativa.
    const peso = (l) => (/distrat/i.test(String(l.rel_fin || "")) ? 1 : (l.customer_id ? 2 : 0));
    this._idxLoteP = (async () => {
      const idx = new Map();
      if (!window.sb) return idx;
      for (let de = 0; de < 100000; de += 1000) {
        const r = await window.sb.from("estoque_comercial").select("enterprise_id, name, customer_id, customer_name, rel_fin, quitado, kpi_vencidas, receivable_bill_id").order("id").range(de, de + 999);
        if (r.error) throw r.error;
        const d = r.data || [];
        d.forEach((l) => {
          const k = String(l.enterprise_id) + "|" + un(l.name);
          const at = idx.get(k);
          if (!at || peso(l) > peso(at)) idx.set(k, l);
        });
        if (d.length < 1000) break;
      }
      this._idxLote = idx;
      return idx;
    })().catch((e) => { console.warn("[Scod] status do lote", e); this._idxLoteP = null; return null; });
    return this._idxLoteP;
  },

  LOTE: {
    quitado: { label: "Quitado", cls: "ok" },
    adimplente: { label: "Adimplente", cls: "unid" },
    inadimplente: { label: "Inadimplente", cls: "nao" },
    distratado: { label: "Distratado", cls: "diverge" },
    estoque: { label: "Estoque", cls: "estoque" },
    semreg: { label: "Sem registro", cls: "estoque" },
    semunid: { label: "Sem unidade", cls: "estoque" }
  },

  aplicarLote(i) {
    const g = i.sienge;
    const idx = this._idxLote;
    if (!g || !idx) { i.lote = null; return; }
    const l = idx.get(String(g.empId) + "|" + String(g.unidade).toUpperCase().replace(/\s+/g, ""));
    if (!l) { i.lote = { status: "semreg", titular: "", confere: null }; return; }
    const rf = String(l.rel_fin || "");
    const status = /distrat/i.test(rf) ? "distratado"
      : (l.quitado === true || /quitado/i.test(rf)) ? "quitado"
      : !l.customer_id ? "estoque"
      : Number(l.kpi_vencidas) > 0 ? "inadimplente" : "adimplente";
    const titular = status === "estoque" ? "" : String(l.customer_name || "").trim();
    // 17/12/2026 (Israel): confere só quando o PROPRIETÁRIO da prefeitura é o titular do Sienge. Compromissário igual
    // com o proprietário ainda em nome de outro (ex.: a Moura Leite) é divergência: a escritura não foi transferida.
    let confere = null, soComp = false;
    if (titular && (i.dono.nome || i.comp.nome)) {
      confere = i.dono.nome ? this.nomesBatem(i.dono.nome, titular) : this.nomesBatem(i.comp.nome, titular);
      soComp = !confere && !!i.dono.nome && !!i.comp.nome && this.nomesBatem(i.comp.nome, titular);
    }
    const titulo = status === "estoque" || l.receivable_bill_id == null ? "" : String(l.receivable_bill_id);
    i.lote = { status, titular, confere, soComp, titulo, customerId: titular && l.customer_id ? String(l.customer_id) : "" };
  },

  loteKey(i) {
    if (!i.sienge) return "semunid";
    return (i.lote && i.lote.status) || "semreg";
  },

  setFiltro(k, v) {
    this.state[k] = v;
    this.state.page = 0;
    this.renderBody();
  },

  classeChave(i) {
    if (i.comp.codigo || i.dono.codigo) return "codigo";
    return i.crm.key === "unid" ? "unid" : i.crm.key === "diverge" ? "diverge" : i.crm.key === "estoque" ? "estoque" : "sem";
  },

  setClasse(v) {
    this.state.classe = this.state.classe === v ? "" : v;
    this.state.page = 0;
    this.renderBody();
  },

  abrirCliente(id) {
    if (typeof window.viewCustomerCard === "function") window.viewCustomerCard(id, null);
    else if (typeof window.openCustomerFromRelacionamento === "function") window.openCustomerFromRelacionamento(id);
  },

  /* 22/12/2026 (Israel: agilizar a consulta). A última consulta fica guardada no navegador (IndexedDB "integra-scod",
     só do usuário logado; apagada ao sair). Ao abrir, a tela mostra a base guardada na hora e relê a SCOD em segundo
     plano; os filtros de empreendimento e cidade são feitos no navegador. */
  BASE_DB: "integra-scod",
  emailAtual() {
    const u = (window.AppState && AppState.currentUser) || {};
    return String(u.email || "").toLowerCase();
  },
  baseDb() {
    return new Promise((ok, ko) => {
      if (!window.indexedDB) return ko(new Error("sem IndexedDB"));
      const r = indexedDB.open(this.BASE_DB, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore("kv"); };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ko(r.error);
    });
  },
  async baseLer() {
    try {
      const db = await this.baseDb();
      const v = await new Promise((ok, ko) => { const q = db.transaction("kv", "readonly").objectStore("kv").get("base"); q.onsuccess = () => ok(q.result || null); q.onerror = () => ko(q.error); });
      db.close();
      if (!v || !v.email || v.email !== this.emailAtual()) return null;
      return v;
    } catch (e) { return null; }
  },
  async baseGravar(donos, lista, avisoDonos) {
    try {
      const email = this.emailAtual(); if (!email) return;
      const db = await this.baseDb();
      await new Promise((ok, ko) => { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").put({ email, em: new Date().toISOString(), donos, lista, avisoDonos: avisoDonos || "" }, "base"); t.oncomplete = ok; t.onerror = () => ko(t.error); });
      db.close();
    } catch (e) { console.warn("[Scod] base guardada", e); }
  },
  baseApagar() { try { if (window.indexedDB) indexedDB.deleteDatabase(this.BASE_DB); } catch (e) {} },

  /** Progresso: na carga normal redesenha a tela; em segundo plano só troca o texto da faixa (não mexe na busca). */
  mostrarProgresso(texto) {
    if (this._fundo) {
      const el = document.getElementById("scod-fundo");
      if (el) el.innerHTML = this.fundoHtml();
      return;
    }
    this.state.status = texto;
    this.render();
  },
  fundoHtml() {
    const s = this.state;
    const em = s.baseEm ? new Date(s.baseEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
    if (s.atualizando) return `<span class="scod-fundo-dot"></span> Base de ${this.esc(em)} · atualizando com a SCOD… ${s.prog ? Math.min(99, s.prog) + "%" : ""}`;
    if (s.erroFundo) return `⚠️ Base de ${this.esc(em)}. A SCOD não respondeu agora (${this.esc(s.erroFundo)}); os dados são os da base guardada.`;
    return em ? `Atualizado com a SCOD em ${this.esc(em)}.` : "";
  },

  /** Baixa proprietários e imóveis da SCOD. Devolve { donos, lista, avisoDonos }. */
  async baixar() {
      // A lista de proprietários da SCOD às vezes falha sozinha (500 "Server Error" até com página de 25):
      // segue só com os imóveis e monta os proprietários a partir deles (sem o CPF/CNPJ).
      let donos = [];
      let avisoDonos = "";
      // Uma tentativa só (página de 50): quando a SCOD está com essa lista fora, não vale esperar ~30s.
      this._maxRetry5xx = 0; this._tamanhos = [50];
      try {
        donos = await this.fetchAll("/imovel/listar/proprietarios", "proprietarios", ["qtdTotalPaginas", "qnt_total_paginas"], "proprietários", [2, 40]);
      } catch (e) {
        this._maxRetry5xx = null; this._tamanhos = null;
        if (!(e.status >= 500)) throw e;
        console.warn("[Scod] proprietários", e);
        avisoDonos = "A SCOD está com erro na lista de proprietários (" + (e.status || 500) + "). Os imóveis foram carregados; os proprietários foram montados a partir deles, sem CPF/CNPJ.";
      }
      this._maxRetry5xx = null; this._tamanhos = null;
      const lista = await this.fetchAll("/imovel/listar/imoveis", "imoveis", ["qnt_total_paginas", "qtdTotalPaginas"], "imóveis", [40, 98]);
      return { donos, lista, avisoDonos };
  },

  /** Monta imóveis e proprietários (cruzamentos com o Sienge e o CRM) a partir do que veio da SCOD. */
  async montar(donos, lista) {
      const docDono = new Map(donos.map((p) => [String(p.id), p.documento || ""]));
      if (!donos.length) {
        const vistos = new Map();
        lista.forEach((im) => {
          const k = String(im.id_proprietario || "");
          if (k && !vistos.has(k)) vistos.set(k, { id: im.id_proprietario, nome: this.soProprietario(im.proprietario) || "", documento: "" });
        });
        donos = [...vistos.values()];
      }
      // Base do Relatório de Unidades do Sienge (Excel): cruza a inscrição da SCOD com a unidade do Sienge.
      const IU = window.InscricaoUnidades;
      const pLote = this.carregarStatusSienge();
      if (IU) { try { await IU.carregarBase(); } catch (e) {} }
      this.state.imoveis = lista.map((im) => {
        const dono = this.splitNome(this.soProprietario(im.proprietario));
        const comp = this.splitNome(im.compromissario);
        const codigo = comp.codigo || dono.codigo;
        return {
          raw: im,
          id: im.id,
          emp: im.grupo || im.centro_de_custo || "",
          quadraLote: [im.quadra, im.lote].filter(Boolean).join(" / "),
          inscricao: im.inscricao || "",
          identificador: im.identificador || "",
          dono,
          comp,
          documento: docDono.get(String(im.id_proprietario)) || "",
          cidade: [im.cidade, im.estado].filter(Boolean).join("/"),
          sit: String(im.situacao || "").toUpperCase(),
          anoCorrente: Number(im.valor_atraso_ano_corrente) || 0,
          anosAnteriores: Number(im.valor_atraso_anos_anteriores) || 0,
          emDia: Number(im.valor_em_dia) || 0,
          total: Number(im.valor_total) || 0,
          venal: Number(im.valor_venal) || 0,
          atualizado: im.ultima_atualizacao || "",
          crm: this.crmStatus(codigo, comp.codigo ? "" : docDono.get(String(im.id_proprietario))),
          sienge: IU && typeof IU.cruzarScod === "function" ? IU.cruzarScod(im) : null
        };
      });
      const idxCli = this.indiceClientesUnidade();
      this.state.imoveis.forEach((i) => this.classificar(i, idxCli));
      await pLote;
      this.state.imoveis.forEach((i) => this.aplicarLote(i));
      const byDono = new Map();
      this.state.imoveis.forEach((i) => {
        const k = String(i.raw.id_proprietario || "");
        if (!byDono.has(k)) byDono.set(k, []);
        byDono.get(k).push(i);
      });
      this.state.clientes = donos.map((p) => {
        const parts = this.splitNome(p.nome);
        const ims = byDono.get(String(p.id)) || [];
        return {
          id: p.id,
          nome: parts.nome,
          codigo: parts.codigo,
          documento: p.documento || "",
          imoveis: ims,
          grupos: [...new Set(ims.map((i) => i.emp).filter(Boolean))],
          debito: ims.reduce((s, i) => s + i.total, 0),
          crm: this.crmStatus(parts.codigo, p.documento)
        };
      }).sort((a, b) => b.debito - a.debito || this.fold(a.nome).localeCompare(this.fold(b.nome), "pt"));
  },

  async consultar(opcoes) {
    const op = opcoes || {};
    if (this.state.loading || this._fundo) return;
    // Já consultado (botão Atualizar) ou com base guardada: relê em segundo plano.
    if (this.state.consulted) return this.atualizarFundo();
    if (!op.semBase) {
      const base = await this.baseLer();
      if (base && Array.isArray(base.lista) && base.lista.length) {
        try {
          await this.montar(base.donos || [], base.lista);
          Object.assign(this.state, { avisoDonos: base.avisoDonos || "", baseEm: base.em, consulted: true, error: "" });
          this.render();
          return this.atualizarFundo();
        } catch (e) { console.warn("[Scod] base guardada com defeito", e); }
      }
    }
    Object.assign(this.state, { loading: true, error: "", status: "Conectando à SCOD…", open: {}, dados: {}, page: 0, prog: 2, inicio: Date.now() });
    this.render();
    clearInterval(this._relogio);
    try {
      const r = await this.baixar();
      this.state.avisoDonos = r.avisoDonos;
      await this.montar(r.donos, r.lista);
      this.state.consulted = true;
      this.state.baseEm = new Date().toISOString(); this.state.erroFundo = "";
      this.baseGravar(r.donos, r.lista, r.avisoDonos);
    } catch (e) {
      console.error("[Scod]", e);
      const msg = String(e.message || e);
      this.state.error = /server error/i.test(msg) || e.status >= 500
        ? "A SCOD respondeu com erro interno do servidor dela (" + (e.status || 500) + ") mesmo depois de tentar de novo com páginas menores: " + msg + ". Tente de novo em alguns minutos; se continuar, o problema está na SCOD."
        : "Não foi possível consultar a SCOD: " + msg;
    } finally {
      clearInterval(this._relogio);
      this.state.loading = false;
      this.state.status = "";
      this.render();
    }
  },


  async atualizarFundo() {
    if (this._fundo || this.state.loading) return;
    this._fundo = true;
    Object.assign(this.state, { atualizando: true, erroFundo: "", prog: 2 });
    const el0 = document.getElementById("scod-fundo"); if (el0) el0.innerHTML = this.fundoHtml(); else this.render();
    try {
      const r = await this.baixar();
      await this.montar(r.donos, r.lista);
      this.state.avisoDonos = r.avisoDonos;
      this.state.baseEm = new Date().toISOString();
      await this.baseGravar(r.donos, r.lista, r.avisoDonos);
    } catch (e) {
      console.warn("[Scod] atualização em segundo plano", e);
      this.state.erroFundo = String((e && e.message) || e).slice(0, 140);
    } finally {
      this._fundo = false;
      this.state.atualizando = false;
      this.state.prog = 0;
      // Redesenha só se o usuário não estiver digitando na busca (o texto e o cursor ficam).
      const ativo = document.activeElement;
      const digitando = ativo && ativo.classList && ativo.classList.contains("scod-search");
      if (digitando) { const el = document.getElementById("scod-fundo"); if (el) el.innerHTML = this.fundoHtml(); this._redesenharDepois = true; }
      else this.render();
    }
  },

  baseImoveis() {
    const s = this.state;
    const q = this.fold(s.q).trim();
    const qd = this.digits(q);
    const empSet = this.empAtivos();
    return s.imoveis.filter((i) => {
      if (empSet && !empSet.has(i.emp)) return false;
      if (!q) return true;
      const blob = this.fold(`${i.emp} ${i.quadraLote} ${i.inscricao} ${i.identificador} ${i.dono.nome} ${i.dono.codigo} ${i.comp.nome} ${i.comp.codigo} ${i.cidade} ${this.siengeTexto(i)} ${(i.lote && i.lote.titular) || ""} ${(i.lote && i.lote.titulo) || ""}`);
      if (blob.includes(q)) return true;
      return !!(qd && qd.length >= 4 && this.digits(i.documento).includes(qd));
    });
  },

  filteredImoveis() {
    const sit = this.state.sit;
    const arr = (v) => (Array.isArray(v) ? v : v ? [v] : []);
    const cidade = arr(this.state.cidade), stLote = arr(this.state.stLote), titular = arr(this.state.titular);
    const tit = (i) => (i.lote && i.lote.confere === true ? "confere" : i.lote && i.lote.confere === false ? "diverge" : "");
    const rows = this.baseImoveis().filter((i) => (!sit || i.sit === sit)
      && (!cidade.length || cidade.includes(i.cidade))
      && (!stLote.length || stLote.includes(this.loteKey(i)))
      && (!titular.length || titular.includes(tit(i))));
    // Ordem fixa: empreendimento (código) e, dentro dele, unidade crescente; sem unidade por último.
    const cmp = (x, y) => String(x).localeCompare(String(y), "pt", { numeric: true, sensitivity: "base" });
    const empCod = (i) => {
      const id = i.sienge && i.sienge.empId != null ? String(i.sienge.empId) : (String(i.emp || "").match(/^\s*(\d+)/) || [])[1];
      return id ? Number(id) : Infinity;
    };
    const empNome = (i) => this.fold(i.sienge ? i.sienge.empId + " " + i.sienge.empNome : i.emp || "");
    const uni = (i) => (i.sienge && i.sienge.unidade != null && String(i.sienge.unidade).trim()) || "";
    return rows.sort((a, b) => {
      const ea = empCod(a), eb = empCod(b);
      if (ea !== eb) return ea === Infinity ? 1 : eb === Infinity ? -1 : ea - eb;
      const n = cmp(empNome(a), empNome(b));
      if (n) return n;
      const ua = uni(a), ub = uni(b);
      if (!ua !== !ub) return ua ? -1 : 1;
      return cmp(ua, ub) || cmp(a.inscricao || "", b.inscricao || "");
    });
  },

  filteredClientes() {
    const q = this.fold(this.state.q).trim();
    const qd = this.digits(q);
    const empSet = this.empAtivos();
    return this.state.clientes.filter((c) => {
      if (empSet && !(c.grupos || []).some((g) => empSet.has(g))) return false;
      if (!q) return true;
      if (this.fold(c.nome).includes(q) || String(c.codigo).includes(q)) return true;
      return !!(qd && qd.length >= 4 && this.digits(c.documento).includes(qd));
    });
  },

  setView(v) {
    this.state.view = v;
    this.state.page = 0;
    this.render();
  },

  setQuery(v) {
    this.state.q = v;
    this.state.page = 0;
    this.renderBody();
  },

  setSit(v) {
    this.state.sit = v;
    this.state.page = 0;
    this.renderBody();
  },

  setEmp(v) {
    this.setEmps(v ? [v] : []);
  },

  /** Empreendimentos marcados no filtro (MlEmpresaFilter). Vazio ou todos marcados = sem filtro. */
  setEmps(ids) {
    this.state.emps = (ids || []).map(String);
    this.state.emp = this.state.emps.length === 1 ? this.state.emps[0] : "";
    this.state.page = 0;
    this.renderBody();
  },

  empLista() {
    return [...new Set(this.state.imoveis.map((i) => i.emp).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt", { numeric: true }));
  },

  empAtivos() {
    const todos = this.empLista();
    const sel = (this.state.emps || []).filter((e) => todos.includes(e));
    if (!sel.length || sel.length >= todos.length) return null;
    return new Set(sel);
  },

  montarFiltroEmp(emps) {
    if (!window.MlMultiSel || !document.getElementById("scod-emp-slot")) return;
    const s = this.state;
    window.MlMultiSel.montar({
      id: "scod-emp-filtro",
      slot: "scod-emp-slot",
      label: "Empreendimento",
      largura: "100%",
      keepOrder: true,
      items: emps.map((e) => ({ id: e, label: e })),
      selectedIds: (s.emps || []).filter((e) => emps.includes(e)),
      disabled: !s.consulted,
      nouns: { singular: "empreendimento", plural: "empreendimentos", noMatch: "Nenhum empreendimento com esse nome." },
      onChange: (ids) => this.setEmps(ids)
    });
  },

  setPage(p) {
    this.state.page = p;
    this.renderBody();
  },

  async toggleImovel(id) {
    this.state.open[id] = !this.state.open[id];
    this.renderBody();
    if (!this.state.open[id] || this.state.dados[id]) return;
    this.state.dados[id] = { loading: true };
    this.renderBody();
    try {
      const data = await this.getJson(`/imovel/iptu/dados/${id}`);
      this.state.dados[id] = { data };
    } catch (e) {
      this.state.dados[id] = { error: e.message || String(e) };
    }
    this.renderBody();
  },

  toggleDono(id) {
    const k = "d" + id;
    this.state.open[k] = !this.state.open[k];
    this.renderBody();
  },

  copiar(texto) {
    if (!texto) return;
    navigator.clipboard.writeText(texto).then(() => alert("Linha digitável copiada.")).catch(() => {});
  },

  // A SCOD gera a certidão na hora (leva uns 20s) e devolve o PDF em base64.
  async baixarCnd(id, ident) {
    if (!id || this.state.cnd[id]) return;
    const win = window.open("", "_blank");
    if (win) win.document.write('<p style="font-family:sans-serif;padding:24px;">Gerando a CND na SCOD, aguarde…</p>');
    this.state.cnd[id] = true;
    this.renderBody();
    try {
      const data = await this.getJson(`/imovel/certidao/${id}`);
      const b64 = String((data && (data.documento_b64 || data.documento)) || (typeof data === "string" ? data : "")).replace(/^data:[^,]+,/, "");
      if (!b64 || (data && data.erro)) throw new Error((data && data.mensagem) || "a SCOD não devolveu a certidão deste imóvel");
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      if (win) {
        win.location.href = url;
      } else {
        const a = document.createElement("a");
        a.href = url;
        a.download = `CND-${ident || id}.pdf`;
        a.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch (e) {
      console.error("[Scod] CND", e);
      if (win) win.close();
      alert("Não foi possível gerar a CND: " + (e.message || e));
    } finally {
      delete this.state.cnd[id];
      this.renderBody();
    }
  },

  exportExcel() {
    if (typeof XLSX === "undefined") {
      alert("Biblioteca de Excel indisponível. Recarregue a página e tente de novo.");
      return;
    }
    const rows = this.filteredImoveis().map((i) => ({
      "Empreendimento": i.emp,
      "Quadra/Lote": i.quadraLote,
      "Inscrição": i.inscricao,
      "Empreendimento Sienge": i.sienge ? `${i.sienge.empId} - ${i.sienge.empNome}` : "",
      "Unidade Sienge": i.sienge ? i.sienge.unidade : "",
      "Cruzado por": i.sienge ? i.sienge.por : "",
      "Identificador": i.identificador,
      "Proprietário": i.dono.nome,
      "Cód. Sienge proprietário": i.dono.codigo,
      "Compromissário": i.comp.nome,
      "Cód. Sienge compromissário": i.comp.codigo,
      "Cidade": i.cidade,
      "Situação": this.sitInfo(i.sit).label,
      "Atraso ano corrente": i.anoCorrente,
      "Atraso anos anteriores": i.anosAnteriores,
      "Em dia": i.emDia,
      "Total": i.total,
      "Valor venal": i.venal,
      "Atualizado em": this.dateBr(i.atualizado),
      "Status do lote": this.LOTE[this.loteKey(i)].label,
      "Titular no Sienge": (i.lote && i.lote.titular) || "",
      "Título Sienge": (i.lote && i.lote.titulo) || "",
      "Titular confere?": i.lote && i.lote.confere != null ? (i.lote.confere ? "Sim" : "Não") : "",
      "CRM": i.crm.label,
      "Cliente Sienge (pela unidade)": i.cliente ? i.cliente.nome + " (" + i.cliente.customerId + ")" : ""
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "IPTU SCOD");
    XLSX.writeFile(wb, `IPTU-SCOD-${new Date().toISOString().slice(0, 10)}.xlsx`);
  },

  sitTag(code) {
    const s = this.sitInfo(code);
    return `<span class="scod-tag scod-sit-${s.cls}">${this.esc(s.label)}</span>`;
  },

  pessoa(p) {
    if (!p.nome) return '<span class="scod-muted">—</span>';
    return `${this.esc(p.nome)}${p.codigo ? ` <span class="scod-muted">(${this.esc(p.codigo)})</span>` : ""}`;
  },

  debitosHtml(id) {
    const d = this.state.dados[id];
    if (!d || d.loading) return this.carregandoHtml("Buscando débitos na SCOD…", null, "scod-load-anim");
    if (d.error) return `<div class="scod-sub-empty" style="color:#b91c1c;">Não foi possível buscar os débitos: ${this.esc(d.error)}</div>`;
    const data = d.data || {};
    const deb = Array.isArray(data.debitos) ? data.debitos : [];
    const aviso = data.mensagem_erro
      ? `<div class="scod-alert">Retorno da prefeitura: ${this.esc(data.mensagem_erro)}</div>`
      : "";
    if (!deb.length) return aviso + '<div class="scod-sub-empty">Nenhum débito de IPTU retornado para este imóvel.</div>';
    const pago = (x) => /pago/i.test(String(x.parcela || ""));
    // 15/12/2026: parcelas compactas; acréscimos e descontos só aparecem quando algum é diferente de zero.
    const temAcr = deb.some((x) => Number(x.acrescimos) > 0), temDesc = deb.some((x) => Number(x.descontos) > 0);
    const linhaBtn = (x) => x.linha_digitavel
      ? `<button type="button" class="scod-copia" title="Copiar a linha digitável" onclick="event.stopPropagation();ScodApp.copiar('${this.esc(String(x.linha_digitavel).replace(/[^\d. ]/g, ""))}')"><i data-lucide="copy" style="width:11px;height:11px;"></i> copiar linha</button>`
      : (Number(x.possui_boleto) ? '<span class="scod-muted">sim</span>' : '<span class="scod-muted">—</span>');
    return aviso + `<table class="scod-parc"><thead><tr>
        <th>Ano</th><th>Parc.</th><th>Descrição</th><th>Vencimento</th>
        <th class="ccom-num">Valor inicial</th>${temAcr ? '<th class="ccom-num">Acréscimos</th>' : ""}${temDesc ? '<th class="ccom-num">Descontos</th>' : ""}<th class="ccom-num">Valor final</th>
        <th>Boleto</th>
      </tr></thead><tbody>${deb.map((x) => `<tr${pago(x) ? ' class="scod-pago"' : ""}>
        <td>${this.esc(x.ano || "—")}</td>
        <td>${this.esc(x.parcela || "—")}</td>
        <td>${this.esc(x.descricao || "—")}</td>
        <td>${this.esc(this.dateBr(x.vencimento))}</td>
        <td class="ccom-num">${this.esc(this.money(x.valor_inicial))}</td>
        ${temAcr ? `<td class="ccom-num">${this.esc(this.money(x.acrescimos))}</td>` : ""}${temDesc ? `<td class="ccom-num">${this.esc(this.money(x.descontos))}</td>` : ""}
        <td class="ccom-num"><strong>${this.esc(this.money(x.valor_final))}</strong></td>
        <td>${linhaBtn(x)}</td>
      </tr>`).join("")}</tbody></table>`;
  },

  cndBtn(i) {
    if (this.state.cnd[i.id]) return '<span class="scod-muted" style="display:inline-flex;align-items:center;gap:6px;"><span class="loading-spinner" style="width:14px;height:14px;border-width:2px;"></span> Gerando…</span>';
    const ident = this.esc(String(i.identificador || i.id).replace(/[^\w-]/g, ""));
    return `<button type="button" class="btn btn-outline btn-sm" onclick="event.stopPropagation();ScodApp.baixarCnd(${Number(i.id)}, '${ident}')"><i data-lucide="file-down" style="width:13px;"></i> CND</button>`;
  },

  // Círculo girando + barra (progresso real na consulta; animada nos carregamentos sem contagem).
  carregandoHtml(texto, prog, extraClass) {
    const largura = prog == null ? "" : ` style="width:${Math.max(2, Math.min(100, prog))}%"`;
    return `<div class="ml-load scod-load ${extraClass || ""}">
        <div class="loading-spinner" aria-hidden="true"></div>
        <span class="loading-status-text">${this.esc(texto)}</span>
        <div class="ml-load-track"><div class="loading-progress-bar"${largura}></div></div>
      </div>`;
  },

  pager(total, page, pages, rotulo) {
    if (pages <= 1) return "";
    return `<div class="scod-pager">
        <button type="button" class="btn btn-outline btn-sm" ${page === 0 ? "disabled" : ""} onclick="ScodApp.setPage(${page - 1})">Anterior</button>
        <span>Página ${page + 1} de ${pages} · ${total} ${rotulo}</span>
        <button type="button" class="btn btn-outline btn-sm" ${page >= pages - 1 ? "disabled" : ""} onclick="ScodApp.setPage(${page + 1})">Próxima</button>
      </div>`;
  },

  // Empreendimento e unidade do Sienge achados pela base do Excel (inscrição ou quadra/lote).
  siengeTexto(i) {
    const g = i && i.sienge;
    return g ? `${g.empId} ${g.empNome} ${g.unidade}` : "";
  },

  siengeHtml(i) {
    const g = i && i.sienge;
    if (!g) return "";
    const dica = `Sienge: ${g.empNome || g.empId} · unidade ${g.unidade} (achado pela ${g.por}${g.ambiguo ? "; a inscrição aparece em mais de uma unidade" : ""})`;
    return `<div class="scod-sienge" title="${this.esc(dica)}"><span class="scod-tag scod-tag-${g.por === "inscrição" ? "ok" : "diverge"}">Sienge ${this.esc(g.empId)} · ${this.esc(g.unidade)}</span></div>`;
  },

  resumoSiengeHtml() {
    const ims = this.state.imoveis;
    if (!ims.length || !window.InscricaoUnidades) return "";
    if (!window.InscricaoUnidades.st.base) return `<div class="scod-aviso">A base de inscrição do Sienge (Excel) ainda não foi carregada: suba o Relatório de Unidades em "Inscrição imobiliária (Excel)" para cruzar os imóveis da SCOD com o empreendimento e a unidade do Sienge.</div>`;
    const porInsc = ims.filter((i) => i.sienge && i.sienge.por === "inscrição").length;
    const porIm = ims.filter((i) => i.sienge && i.sienge.por === "imóvel").length;
    const porQL = ims.filter((i) => i.sienge && /quadra\/lote/.test(i.sienge.por)).length;
    const sem = ims.length - porInsc - porIm - porQL;
    const comCli = ims.filter((i) => i.cliente).length;
    const com = porInsc + porIm + porQL;
    const det = [`${porInsc} pela inscrição`, porIm ? `${porIm} pelo nº do imóvel` : "", porQL ? `${porQL} por quadra/lote` : ""].filter(Boolean).join(", ");
    const lote = this._idxLote ? "" : " · status do lote no Sienge indisponível";
    return `<div class="scod-linha" title="Cruzamento da SCOD com o Relatório de Unidades do Sienge. Cliente achado pela unidade: ${comCli}.">Cruzamento com o Sienge: <strong>${com}</strong> de ${ims.length} imóveis com unidade (${det}) · <strong>${sem}</strong> sem unidade${lote}</div>`;
  },

  // Chamado depois de salvar a base do Excel: refaz o cruzamento sem consultar a SCOD de novo.
  recruzarSienge() {
    const IU = window.InscricaoUnidades;
    if (!IU || !this.state.imoveis.length) return;
    const idxCli = this.indiceClientesUnidade();
    this.state.imoveis.forEach((i) => { i.sienge = IU.cruzarScod(i.raw); this.classificar(i, idxCli); this.aplicarLote(i); });
    this.render();
  },

  imoveisTable() {
    const rows = this.filteredImoveis();
    if (!rows.length) return '<div class="tvig-empty">Nenhum imóvel com esse filtro.</div>';
    const pages = Math.max(1, Math.ceil(rows.length / this.PAGE_UI));
    const page = Math.min(this.state.page, pages - 1);
    const slice = rows.slice(page * this.PAGE_UI, (page + 1) * this.PAGE_UI);
    const e = (x) => this.esc(x);
    const num = (v, neg) => `<td class="is-right${neg && v > 0 ? " scod-neg" : ""}">${e(this.money(v))}</td>`;
    return `<div class="cc-scroll scod-scroll">
      <table class="cc-table scod-table">
        <colgroup><col style="width:24px"><col style="width:13%"><col style="width:6%"><col style="width:8%"><col style="width:12%"><col style="width:13%"><col style="width:6%"><col style="width:7%"><col style="width:9%"><col style="width:7%"><col style="width:7%"><col style="width:7%"><col style="width:8%"><col style="width:6%"><col style="width:72px"></colgroup>
        <thead><tr>
          <th></th><th>Empreendimento</th><th>Unidade Sienge</th><th>Inscrição</th>
          <th>Proprietário (prefeitura)</th><th>Titular no Sienge</th><th>Título</th><th>Status do lote</th><th>Situação IPTU</th>
          <th class="is-right">Ano corrente</th><th class="is-right">Anteriores</th><th class="is-right">Em dia</th><th class="is-right">Total</th>
          <th>Atualizado</th><th class="is-center">CND</th>
        </tr></thead>
        <tbody>${slice.map((i) => {
          const open = !!this.state.open[i.id];
          const g = i.sienge;
          const empTxt = g ? `${g.empId} · ${g.empNome || i.emp}` : (i.emp || "—");
          const empDica = [i.emp && `SCOD: ${i.emp}`, i.cidade, g && `Unidade achada pela ${g.por}${g.ambiguo ? " (inscrição em mais de uma unidade)" : ""}`].filter(Boolean).join(" · ");
          const donoTxt = i.dono.nome || i.comp.nome || "";
          const donoDica = [i.dono.nome && `Proprietário: ${i.dono.nome}${i.dono.codigo ? " (" + i.dono.codigo + ")" : ""}`, i.comp.nome && `Compromissário: ${i.comp.nome}${i.comp.codigo ? " (" + i.comp.codigo + ")" : ""}`].filter(Boolean).join(" · ");
          const lt = i.lote;
          const lk = this.loteKey(i);
          const li = this.LOTE[lk];
          const selo = !lt || lt.confere == null ? "" : lt.confere
            ? '<span class="scod-selo scod-selo-ok" title="O titular no Sienge é o mesmo da prefeitura">✓ confere</span>'
            : `<span class="scod-selo scod-selo-dif" title="${lt.soComp ? "O titular do Sienge é o compromissário na prefeitura, mas o proprietário ainda é outro" : "O titular no Sienge é diferente do proprietário da prefeitura"}">≠ diverge</span>`;
          const titTxt = lt && lt.titular
            ? (lt.customerId ? `<a href="javascript:void(0)" onclick="event.stopPropagation();ScodApp.abrirCliente('${e(lt.customerId)}')">${e(lt.titular)}</a>` : e(lt.titular))
            : '<span class="scod-muted">—</span>';
          return `<tr class="scod-row" onclick="ScodApp.toggleImovel(${Number(i.id)})">
            <td class="is-center"><i data-lucide="${open ? "chevron-down" : "chevron-right"}" style="width:14px;height:14px;"></i></td>
            <td title="${e(empDica)}">${e(empTxt)}</td>
            <td>${g ? `<strong>${e(g.unidade)}</strong>` : '<span class="scod-muted">—</span>'}</td>
            <td title="${e(i.inscricao)}">${e(i.inscricao || "—")}</td>
            <td title="${e(donoDica)}">${e(donoTxt || "—")}</td>
            <td title="${e(lt && lt.titular ? lt.titular : "")}">${selo}${titTxt}</td>
            <td>${lt && lt.titulo ? `<strong>${e(lt.titulo)}</strong>` : '<span class="scod-muted">—</span>'}</td>
            <td>${g && !lt ? '<span class="scod-muted">—</span>' : `<span class="scod-tag scod-tag-${li.cls}">${e(li.label)}</span>`}</td>
            <td>${this.sitTag(i.sit)}</td>
            ${num(i.anoCorrente, true)}${num(i.anosAnteriores, true)}${num(i.emDia)}
            <td class="is-right"><strong>${e(this.money(i.total))}</strong></td>
            <td>${e(this.dateBr(i.atualizado))}</td>
            <td class="is-center scod-cnd">${this.cndBtn(i)}</td>
          </tr>${open ? `<tr class="scod-detail"><td></td><td colspan="14" class="scod-det">${this.debitosHtml(i.id)}</td></tr>` : ""}`;
        }).join("")}</tbody>
      </table></div>
      ${this.pager(rows.length, page, pages, "imóvel(is)")}`;
  },

  clientesTable() {
    const rows = this.filteredClientes();
    if (!rows.length) return '<div class="tvig-empty">Nenhum proprietário com esse filtro.</div>';
    const pages = Math.max(1, Math.ceil(rows.length / this.PAGE_UI));
    const page = Math.min(this.state.page, pages - 1);
    const slice = rows.slice(page * this.PAGE_UI, (page + 1) * this.PAGE_UI);
    return `<div class="crm-card ccom-card"><div class="crm-scroll-table ccom-table-wrap">
      <table class="custom-table ccom-table">
        <thead><tr>
          <th></th><th>Proprietário</th><th>Cód. Sienge</th><th>Documento</th><th class="ccom-num">Imóveis</th>
          <th>Empreendimento</th><th class="ccom-num">Débito IPTU</th><th>CRM</th>
        </tr></thead>
        <tbody>${slice.map((c) => {
          const open = !!this.state.open["d" + c.id];
          return `<tr class="scod-row" onclick="ScodApp.toggleDono(${Number(c.id)})">
            <td><i data-lucide="${open ? "chevron-down" : "chevron-right"}" style="width:14px;height:14px;"></i></td>
            <td><strong>${this.esc(c.nome)}</strong>${c.crm.crmNome && this.fold(c.crm.crmNome) !== this.fold(c.nome) ? `<div class="scod-muted">CRM: ${this.esc(c.crm.crmNome)}</div>` : ""}</td>
            <td class="ccom-td-id">${this.esc(c.codigo || "—")}</td>
            <td class="ccom-td-id">${this.esc(c.documento || "—")}</td>
            <td class="ccom-num">${c.imoveis.length}</td>
            <td>${this.esc(c.grupos.join(", ") || "—")}</td>
            <td class="ccom-num">${this.esc(this.money(c.debito))}</td>
            <td><span class="scod-tag scod-tag-${c.crm.key}">${this.esc(c.crm.label)}</span></td>
          </tr>${open ? `<tr class="scod-detail"><td></td><td colspan="7">${c.imoveis.length ? `<table class="custom-table scod-sub"><thead><tr>
              <th>Empreendimento</th><th>Quadra/Lote</th><th>Inscrição</th><th>Compromissário</th><th>Situação</th><th class="ccom-num">Total</th><th>CND</th>
            </tr></thead><tbody>${c.imoveis.map((i) => `<tr>
              <td>${this.esc(i.emp || "—")}${this.siengeHtml(i)}</td><td>${this.esc(i.quadraLote || "—")}</td><td class="ccom-td-id">${this.esc(i.inscricao || "—")}</td>
              <td>${this.pessoa(i.comp)}</td><td>${this.sitTag(i.sit)}</td>
              <td class="ccom-num">${this.esc(this.money(i.total))}</td><td>${this.cndBtn(i)}</td>
            </tr>`).join("")}</tbody></table>` : '<div class="scod-sub-empty">Nenhum imóvel vinculado a este proprietário.</div>'}</td></tr>` : ""}`;
        }).join("")}</tbody>
      </table></div></div>
      ${this.pager(rows.length, page, pages, "proprietário(s)")}`;
  },

  chipsHtml() {
    const base = this.baseImoveis();
    const counts = {};
    base.forEach((i) => { counts[i.sit] = (counts[i.sit] || 0) + 1; });
    const codes = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
    const chip = (code, label, n) => `<button type="button" class="scod-chip${this.state.sit === code ? " active" : ""}" onclick="ScodApp.setSit('${code}')">${this.esc(label)} <b>${n}</b></button>`;
    const st = this.state;
    const opt = (v, label, sel) => `<option value="${this.esc(v)}"${sel === v ? " selected" : ""}>${this.esc(label)}</option>`;
    const cidades = [...new Set(st.imoveis.map((i) => i.cidade).filter(Boolean))].sort((x, y) => x.localeCompare(y, "pt"));
    const nl = {};
    base.forEach((i) => { const k = this.loteKey(i); nl[k] = (nl[k] || 0) + 1; });
    const ordem = ["quitado", "adimplente", "inadimplente", "distratado", "estoque", "semreg", "semunid"];
    const nt = { confere: base.filter((i) => i.lote && i.lote.confere === true).length, diverge: base.filter((i) => i.lote && i.lote.confere === false).length };
    const arr = (v) => (Array.isArray(v) ? v : v ? [v] : []);
    const temFiltro = arr(st.cidade).length || arr(st.stLote).length || arr(st.titular).length;
    // 15/12/2026: filtros no mesmo padrão do campo de empreendimento (lista com busca e marcação).
    this._filtrosMs = [
      { id: "scod-f-cidade", slot: "scod-f-cidade-slot", label: "Cidade", k: "cidade", items: cidades.map((c) => ({ id: c, label: c })), nouns: { singular: "cidade", plural: "cidades", noMatch: "Nenhuma cidade com esse nome." } },
      { id: "scod-f-lote", slot: "scod-f-lote-slot", label: "Situação do lote no Sienge", k: "stLote", items: ordem.filter((k) => nl[k] || arr(st.stLote).includes(k)).map((k) => ({ id: k, label: `${this.LOTE[k].label} (${nl[k] || 0})` })), nouns: { singular: "situação", plural: "situações", noMatch: "Nenhuma situação." } },
      { id: "scod-f-tit", slot: "scod-f-tit-slot", label: "Nome na prefeitura × Sienge", k: "titular", items: [{ id: "confere", label: `Mesmo nome (${nt.confere})` }, { id: "diverge", label: `Nome diferente (${nt.diverge})` }], nouns: { singular: "opção", plural: "opções", noMatch: "Nada." } }
    ];
    // 17/12/2026: os filtros ficam no cartão de cima (slots de render()); aqui só os chips.
    this._temFiltro = !!temFiltro;
    return `<div class="scod-chips">${chip("", "Todas", base.length)}${codes.map((c) => chip(c, this.sitInfo(c).label, counts[c])).join("")}</div>`;
  },

  limparFiltros() {
    Object.assign(this.state, { cidade: [], stLote: [], titular: [], page: 0 });
    this.renderBody();
  },

  renderBody() {
    const box = document.getElementById("scod-body");
    if (!box) return;
    const imv = this.state.view === "imoveis";
    const chips = imv ? this.chipsHtml() : "";
    box.innerHTML = imv ? this.imoveisTable() : this.clientesTable();
    const sl = document.getElementById("scod-sit-slot");
    if (sl) sl.innerHTML = chips ? `<span class="scod-rot">Situação do IPTU na prefeitura</span>${chips}` : "";
    const lb = document.getElementById("scod-limpar-slot");
    if (lb) lb.innerHTML = imv && this._temFiltro ? '<button type="button" class="btn btn-outline scod-limpar" onclick="ScodApp.limparFiltros()"><i data-lucide="x" style="width:14px;height:14px;"></i> Limpar filtros</button>' : "";
    if (imv && window.MlMultiSel) (this._filtrosMs || []).forEach((f) => {
      if (!document.getElementById(f.slot)) return;
      window.MlMultiSel.montar({ id: f.id, slot: f.slot, label: f.label, largura: "100%", keepOrder: true, items: f.items,
        selectedIds: (Array.isArray(this.state[f.k]) ? this.state[f.k] : []).map(String), nouns: f.nouns,
        onChange: (ids) => { this.state[f.k] = ids.slice(); this.state.page = 0; this.renderBody(); } });
    });
    if (window.lucide) lucide.createIcons();
  },

  render() {
    const root = document.getElementById("scod-root");
    if (!root) return;
    const s = this.state;
    const emps = this.empLista();
    const filtrosImv = s.view === "imoveis" && s.consulted && !s.loading;
    const tab = (v, label) => `<button type="button" class="scod-view${s.view === v ? " active" : ""}" onclick="ScodApp.setView('${v}')">${label}</button>`;
    root.innerHTML = `
      <style>
        #scod-root .scod-row { cursor: pointer; }
        #scod-root .scod-row:hover td { background: #f1f5f9; }
        #scod-root .scod-detail > td { background: #f8fafc; padding: 8px 12px; }
        #scod-root .scod-sub { font-size: 0.78rem; background: #fff; }
        #scod-root .scod-sub tr.scod-pago td { color: #64748b; }
        #scod-root .scod-parc { width: auto; min-width: 560px; max-width: 100%; border-collapse: collapse; font-size: 0.72rem; background: #fff; border: 1px solid #e2e8f0; border-radius: 6px; }
        #scod-root .scod-parc th { position: static !important; background: #f1f5f9 !important; color: #475569 !important; font-size: 0.64rem; font-weight: 700; text-transform: uppercase; letter-spacing: .02em; padding: 4px 10px; text-align: left; white-space: nowrap; }
        #scod-root .scod-parc td { padding: 3px 10px; border-top: 1px solid #f1f5f9; white-space: nowrap; color: #1e293b; }
        #scod-root .scod-parc .ccom-num { text-align: right; }
        #scod-root .scod-parc tr.scod-pago td { color: #94a3b8; }
        #scod-root .scod-copia { display: inline-flex; align-items: center; gap: 3px; border: 1px solid #bbe5cc; background: #effaf4; color: #105436; border-radius: 5px; padding: 1px 7px; font-size: 0.66rem; font-weight: 700; cursor: pointer; font-family: inherit; }
        #scod-root .scod-copia:hover { background: #dcf3e6; }
        #scod-root .scod-sub-empty { color: #64748b; font-size: 0.8rem; padding: 6px 0; }
        #scod-root .scod-alert { background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c; border-radius: 6px; padding: 6px 10px; font-size: 0.8rem; margin-bottom: 8px; }
        #scod-root .scod-muted { color: #64748b; font-size: 0.72rem; }
        #scod-root .scod-sienge { margin-top: 4px; }
        #scod-root .scod-aviso { margin: 0 0 12px; padding: 10px 14px; border-radius: 10px; background: #fff7ed; border: 1px solid #fed7aa; color: #9a3412; font-size: 0.82rem; }
        #scod-root .scod-aviso-info { background: #f0fdf4; border-color: #bbf7d0; color: #166534; }
        #scod-root .scod-neg { color: #b91c1c; }
        #scod-root .scod-tag { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 0.7rem; font-weight: 700; white-space: nowrap; }
        #scod-root .scod-tag-ok, #scod-root .scod-sit-ok { background: #dcfce7; color: #166534; }
        #scod-root .scod-tag-diverge { background: #ffedd5; color: #c2410c; }
        #scod-root .scod-tag-unid { background: #dbeafe; color: #1d4ed8; }
        #scod-root .scod-tag-estoque { background: #f1f5f9; color: #475569; }
        #scod-root .scod-tag-nao, #scod-root .scod-sit-debito { background: #fee2e2; color: #b91c1c; }
        #scod-root .scod-sit-erro { background: #fef3c7; color: #92400e; }
        #scod-root .scod-sit-vencer { background: #dbeafe; color: #1d4ed8; }
        #scod-root .scod-sit-andamento { background: #e2e8f0; color: #334155; }
        #scod-root .scod-scroll { max-height: calc(100vh - 260px); }
        #scod-root .scod-scroll { overflow-x: hidden; }
        #scod-root .scod-table { width: 100%; min-width: 0; table-layout: fixed; }
        #scod-root .scod-table th { white-space: normal; line-height: 1.15; }
        #scod-root .scod-table td { overflow: hidden; text-overflow: ellipsis; }
        #scod-root .scod-table td.scod-det { overflow: visible; }
        #scod-root .scod-table td a { color: #14532d; text-decoration: none; font-weight: 600; }
        #scod-root .scod-table td a:hover { text-decoration: underline; }
        #scod-root .scod-table td.scod-det { white-space: normal; overflow: visible; padding: 8px 12px; }
        #scod-root .scod-table .scod-sub thead th { position: static; background: #f1f5f9; color: #334155; }
        #scod-root .scod-table .scod-sub td { overflow: visible; }
        #scod-root .scod-table td.scod-cnd { overflow: visible; }
        #scod-root .scod-table td.scod-cnd .btn { padding: 2px 6px; font-size: 0.68rem; min-width: 0; max-width: 100%; }
        #scod-root .scod-table .scod-tag { font-size: 0.66rem; padding: 1px 7px; }
        #scod-root .scod-selo { display: inline-block; margin-right: 6px; padding: 0 6px; border-radius: 999px; font-size: 0.64rem; font-weight: 700; }
        #scod-root .scod-selo-ok { background: #dcfce7; color: #166534; }
        #scod-root .scod-selo-dif { background: #ffedd5; color: #c2410c; }
        #scod-root .scod-linha { margin: 0 0 10px; font-size: 0.76rem; color: #64748b; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        #scod-root .scod-fbox { min-width: 0; }
        /* 17/12/2026: cartão de filtros em duas linhas (filtros em cima; busca, limpar e ações embaixo) */
        #scod-root .scod-l1 { display: grid; grid-template-columns: auto repeat(4, minmax(0, 1fr)); gap: 10px; align-items: end; }
        #scod-root .scod-l1.so-emp { grid-template-columns: auto minmax(0, 320px); }
        #scod-root .scod-l2 { display: flex; gap: 10px; align-items: center; margin-top: 12px; }
        #scod-root .scod-fld { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
        #scod-root .scod-rot { font-size: 0.7rem; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: .02em; }
        #scod-root .scod-fbox { min-width: 0; }
        #scod-root .scod-fbox .ml-emp-filter-panel { min-width: 280px; }
        #scod-root .scod-acoes { display: flex; gap: 8px; margin-left: auto; }
        #scod-root .scod-acoes .btn, #scod-root .scod-limpar { height: 38px; white-space: nowrap; display: inline-flex; align-items: center; gap: 6px; }
        #scod-root #scod-limpar-slot:empty { display: none; }
        @media (max-width: 1100px) { #scod-root .scod-l1 { grid-template-columns: repeat(3, minmax(0, 1fr)); } #scod-root .scod-l2 { flex-wrap: wrap; } }
        /* 17/12/2026: situação do IPTU como terceira linha do cartão de filtros */
        #scod-root .scod-l3 { margin-top: 12px; padding-top: 10px; border-top: 1px dashed #e2e8f0; display: flex; flex-direction: column; gap: 6px; }
        #scod-root .scod-l3:empty { display: none; }
        #scod-root .scod-chips { display: flex; flex-wrap: wrap; gap: 6px; }
        #scod-root .scod-chip b { margin-left: 4px; }
        @media (max-width: 700px) { #scod-root .scod-l1, #scod-root .scod-l1.so-emp { grid-template-columns: minmax(0, 1fr); } #scod-root .scod-search { min-width: 0; flex-basis: 100%; } #scod-root .scod-acoes { margin-left: 0; flex-wrap: wrap; } }
        #scod-root .scod-chip { border: 1px solid #cbd5e1; background: #fff; color: #334155; border-radius: 999px; padding: 4px 12px; font-size: 0.78rem; cursor: pointer; }
        #scod-root .scod-chip.active { background: #105436; border-color: #105436; color: #fff; }
        #scod-root .scod-views { display: inline-flex; border: 1px solid #cbd5e1; border-radius: 8px; overflow: hidden; }
        #scod-root .scod-view { border: 0; background: #fff; color: #334155; padding: 0 14px; height: 38px; font-size: 0.82rem; font-weight: 600; cursor: pointer; }
        #scod-root .scod-view.active { background: #105436; color: #fff; }
        #scod-root .scod-pager { display: flex; align-items: center; justify-content: flex-end; gap: 10px; margin-top: 10px; font-size: 0.82rem; color: #475569; }
        #scod-root .scod-search { height: 38px; min-width: 280px; flex: 1; border: 1px solid #cbd5e1; border-radius: 8px; padding: 0 12px; font-size: 0.88rem; }
        #scod-root .scod-load { padding: 18px 16px; }
        #scod-root .scod-fundo { font-size: .8rem; color: #64748b; margin: 2px 2px 8px; display: flex; align-items: center; gap: 6px; }
        #scod-root .scod-fundo.erro { color: #92400e; }
        #scod-root .scod-fundo-dot { width: 8px; height: 8px; border-radius: 50%; background: #1b8253; animation: scod-pulsa 1s ease-in-out infinite alternate; }
        @keyframes scod-pulsa { from { opacity: .3; } to { opacity: 1; } }
        #scod-root .scod-load-anim .loading-progress-bar { width: 8%; animation: kmz-carga 6s ease-out forwards; }
        #scod-root .scod-emp { height: 38px; min-width: 220px; border: 1px solid #cbd5e1; border-radius: 8px; padding: 0 10px; font-size: 0.85rem; background: #fff; }
      </style>
      <div class="ccom-page">
        <div class="search-filter-panel tvig-params ccom-params">
          <div class="scod-l1${filtrosImv ? "" : " so-emp"}">
            <div class="scod-fld"><span class="scod-rot">Visão</span><div class="scod-views">${tab("imoveis", "Imóveis")}${tab("proprietarios", "Proprietários")}</div></div>
            <div id="scod-emp-slot" class="scod-fbox"></div>
            ${filtrosImv ? `<div class="scod-fbox" id="scod-f-cidade-slot"></div>
            <div class="scod-fbox" id="scod-f-lote-slot"></div>
            <div class="scod-fbox" id="scod-f-tit-slot"></div>` : ""}
          </div>
          ${filtrosImv ? '<div id="scod-sit-slot" class="scod-l3"></div>' : ""}
          <div class="scod-l2">
            <input type="search" class="scod-search" placeholder="Buscar empreendimento, unidade, inscrição, proprietário, titular, título ou CPF/CNPJ" value="${this.esc(s.q)}" oninput="ScodApp.setQuery(this.value)" ${s.consulted ? "" : "disabled"}>
            <div id="scod-limpar-slot"></div>
            <div class="scod-acoes">
              <button type="button" class="btn btn-excel" onclick="ScodApp.exportExcel()" title="Exportar tabela atual para Excel" ${s.consulted ? "" : "disabled"}>
                <i data-lucide="download" style="width:14px;height:14px;"></i> Exportar em Excel
              </button>
              ${window.InscricaoUnidades && window.InscricaoUnidades.podeUsar() ? `<button type="button" class="btn btn-secondary" onclick="InscricaoUnidades.abrir()" title="Subir o Relatório de Unidades do Sienge (Excel) com a Localização das unidades, usada como inscrição imobiliária onde a API não tem">
                <i data-lucide="file-spreadsheet" style="width:14px;height:14px;"></i> Inscrição imobiliária (Excel)
              </button>` : ""}
              <button type="button" class="btn btn-primary ccom-consult" ${s.loading || s.atualizando ? "disabled" : ""} onclick="ScodApp.consultar()">
                <i data-lucide="refresh-cw" style="width:14px;"></i> ${s.loading ? "Consultando…" : s.atualizando ? "Atualizando…" : (s.consulted ? "Atualizar" : "Consultar SCOD")}
              </button>
            </div>
          </div>
        </div>
        ${s.error ? `<div class="tvig-empty">${this.esc(s.error)}<div style="margin-top:10px;"><button type="button" class="btn btn-primary btn-sm" onclick="ScodApp.consultar()"><i data-lucide="refresh-cw" style="width:14px;"></i> Tentar de novo</button></div></div>` : ""}
        ${s.loading ? `<div class="tvig-empty">${this.carregandoHtml(s.status || "Consultando a SCOD…", s.prog)}</div>` : ""}
        ${!s.loading && !s.error && !s.consulted ? `<div class="tvig-empty">Clique em Consultar SCOD para trazer os imóveis e débitos de IPTU.</div>` : ""}
        ${!s.loading && s.consulted ? `<div id="scod-fundo" class="scod-fundo${s.erroFundo ? " erro" : ""}">${this.fundoHtml()}</div>` : ""}
        ${!s.loading && s.consulted && s.avisoDonos ? `<div class="scod-aviso">${this.esc(s.avisoDonos)}</div>` : ""}
        ${!s.loading && s.consulted ? this.resumoSiengeHtml() : ""}
        ${!s.loading && s.consulted ? '<div id="scod-body"></div>' : ""}
      </div>`;
    this.montarFiltroEmp(emps);
    if (!s.loading && s.consulted) this.renderBody();
    if (window.lucide) lucide.createIcons();
  },

  init() {
    if (!document.getElementById("scod-root")) return;
    this.render();
    // 22/12/2026: com base guardada, abre direto com ela e relê a SCOD em segundo plano.
    if (!this.state.consulted && !this.state.loading && !this._abrindo) {
      this._abrindo = true;
      this.baseLer().then((b) => { this._abrindo = false; if (b && b.lista && b.lista.length && !this.state.consulted) this.consultar(); }).catch(() => { this._abrindo = false; });
    }
    if (!this._blurLigado) {
      this._blurLigado = true;
      document.addEventListener("focusout", (ev) => {
        if (this._redesenharDepois && ev.target && ev.target.classList && ev.target.classList.contains("scod-search")) { this._redesenharDepois = false; setTimeout(() => this.render(), 0); }
      });
    }
  }
};

window.ScodApp = ScodApp;

document.addEventListener("tabChanged", function (e) {
  if (e.detail === "scod") ScodApp.init();
});
