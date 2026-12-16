/* Follow-up de CND/CPD depois do distrato sem restituição. */
const FollowupCndApp = {
  itens: [],
  _seq: 0,
  _gravando: Promise.resolve(),
  carregado: false,
  empIds: [],
  ccIds: [],
  empOpen: false,
  ccOpen: false,
  empQuery: "",
  ccQuery: "",
  ordem: "prazo",
  dir: "asc",
  status: "",
  resp: "",
  busca: "",
  LS: "crm_followup_cnd",
  ACK: "crm_followup_cnd_popup",

  semAcento(t) {
    return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  },

  colarLetrasSoltas(texto) {
    const partes = String(texto || "").split(/(\s+)/);
    let out = "";
    partes.forEach(function(p, i) {
      if (/^\s+$/.test(p)) return;
      const sep = i > 0 ? partes[i - 1] : "";
      const sola = /^[A-Z0-9]$/i.test(p);
      const cola = sep === " " && sola && /[A-Z0-9]$/i.test(out);
      if (!cola && out && sep) out += (sep.length > 1 ? " " : sep);
      out += p;
    });
    return out;
  },

  classificarTexto(texto) {
    const t = this.colarLetrasSoltas(this.semAcento(texto)).replace(/\s+/g, " ").trim();
    if (!t.trim()) {
      return { tipo: "ilegivel", certidao: false, follow: false, rotulo: "PDF sem texto" };
    }
    const quiteMunicipal = /ENCONTRA\s*-?\s*SE QUITE|QUITE COM OS COFRES|NEGATIVA DO IMOBILIARIO/.test(t);
    const temCertidao = /CERTIDAO/.test(t) || quiteMunicipal;
    const temPrefeitura = /PREFEITURA|MUNICIPIO|MUNICIPAL|CADASTRO IMOBILIARIO|SECRETARIA|COFRES MUNICIPAIS|FIORILLI/.test(t);
    const certidao = temCertidao && (temPrefeitura || /IPTU/.test(t) || quiteMunicipal);
    const efeito = /POSITIVA COM EFEITO|EFEITO DE NEGATIVA|CND COM EFEITO POSITIV|COM EFEITO POSITIV/.test(t);
    const positiva = /CERTIDAO POSITIVA|POSITIVA DE DEBITO|POSITIVA DO CADASTRO/.test(t);
    const negativa = /CERTIDAO NEGATIVA|NEGATIVA DE DEBITO|NEGATIVA DO IMOBILIARIO|ENCONTRA\s*-?\s*SE QUITE|QUITE COM OS COFRES/.test(t);
    if (certidao && efeito) return { tipo: "cpen", certidao: true, follow: true, rotulo: "CND com efeito positiva" };
    if (certidao && positiva) return { tipo: "cpd", certidao: true, follow: true, rotulo: "CPD (certidão positiva de débitos)" };
    if (certidao && negativa) return { tipo: "cnd", certidao: true, follow: false, rotulo: "CND (certidão negativa de débitos)" };
    if (certidao) return { tipo: "certidao", certidao: true, follow: true, rotulo: "certidão da prefeitura" };
    const extrato = /EXTRATO/.test(t) && /IPTU|DEBITO|IMPOSTO|PAGAMENTO/.test(t);
    const boleto = /BOLETO|LINHA DIGITAVEL|DAM |GUIA DE RECOLHIMENTO/.test(t) && /IPTU|PREFEITURA|MUNICIP/.test(t);
    if (extrato) return { tipo: "extrato", certidao: false, follow: true, rotulo: "extrato de IPTU" };
    if (boleto) return { tipo: "boleto", certidao: false, follow: true, rotulo: "boleto de IPTU" };
    return { tipo: "outro", certidao: false, follow: false, rotulo: "outro documento" };
  },

  juntarItensPdf(items) {
    const linhas = [];
    (items || []).forEach(function(it) {
      const s = it && it.str ? String(it.str) : "";
      if (!s.trim()) return;
      const tr = it.transform || [];
      const x = Number(tr[4]) || 0;
      const y = Number(tr[5]) || 0;
      const h = Number(it.height) || Math.abs(Number(tr[3]) || 0) || 10;
      const w = Number(it.width) || s.length * h * 0.45;
      let linha = null;
      for (let i = 0; i < linhas.length; i++) {
        if (Math.abs(linhas[i].y - y) <= Math.max(h, linhas[i].h) * 0.45) { linha = linhas[i]; break; }
      }
      if (!linha) {
        linha = { y: y, h: h, itens: [] };
        linhas.push(linha);
      }
      linha.itens.push({ x: x, s: s, w: w, h: h });
    });
    linhas.sort(function(a, b) { return b.y - a.y; });
    return linhas.map(function(l) {
      l.itens.sort(function(a, b) { return a.x - b.x; });
      let out = "";
      let fim = null;
      l.itens.forEach(function(it) {
        if (fim != null && it.x - fim > Math.max(it.h, 8) * 0.22) out += " ";
        out += it.s;
        fim = it.x + it.w;
      });
      return out;
    }).join("\n");
  },

  TESSERACT_URL: "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js",

  carregarTesseract() {
    if (window.Tesseract) return Promise.resolve();
    if (this._tessVoo) return this._tessVoo;
    this._tessVoo = new Promise((ok, falha) => {
      const sc = document.createElement("script");
      sc.src = this.TESSERACT_URL;
      sc.onload = () => ok();
      sc.onerror = () => { this._tessVoo = null; falha(new Error("OCR indisponível")); };
      document.head.appendChild(sc);
    });
    return this._tessVoo;
  },

  /* Certidões como a de Botucatu vêm só como imagem dentro do PDF: lê pelo OCR. */
  async ocrPagina(page) {
    await this.carregarTesseract();
    const vp = page.getViewport({ scale: 2.5 });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(vp.width);
    canvas.height = Math.ceil(vp.height);
    await page.render({ canvasContext: canvas.getContext("2d"), viewport: vp }).promise;
    const worker = await Tesseract.createWorker("por", 1);
    try {
      const { data } = await worker.recognize(canvas);
      return String((data && data.text) || "");
    } finally {
      try { await worker.terminate(); } catch (e) {}
    }
  },

  async lerPdf(file) {
    const lib = window["pdfjs-dist/build/pdf"] || window.pdfjsLib;
    if (!lib || !file) return "";
    const buf = await file.arrayBuffer();
    const pdf = await lib.getDocument({ data: new Uint8Array(buf) }).promise;
    let text = "";
    const pages = Math.min(pdf.numPages || 1, 4);
    for (let p = 1; p <= pages; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      let pagina = this.juntarItensPdf(tc.items);
      if (pagina.replace(/\s+/g, "").length < 30 && p <= 2) {
        try { pagina = await this.ocrPagina(page); } catch (e) { console.warn("[CND] OCR falhou", e); }
      }
      text += "\n" + pagina;
    }
    return text;
  },

  async classificarArquivo(file) {
    if (!file) return { tipo: "outro", certidao: false, follow: false, rotulo: "outro documento" };
    const nome = String(file.name || "").toLowerCase();
    const pdf = file.type === "application/pdf" || nome.endsWith(".pdf");
    if (!pdf) return { tipo: "outro", certidao: false, follow: false, rotulo: "arquivo sem texto" };
    let texto = "";
    try { texto = await this.lerPdf(file); } catch (e) { texto = ""; }
    return this.classificarTexto(texto);
  },

  esc(v) {
    return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  },

  hoje() {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  },

  somaDias(iso, n) {
    const p = String(iso || "").slice(0, 10).split("-");
    const d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    if (isNaN(d.getTime())) return this.hoje();
    d.setDate(d.getDate() + n);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  },

  fmt(iso) {
    const p = String(iso || "").slice(0, 10).split("-");
    if (p.length !== 3 || p[0].length !== 4) return "—";
    return p[2] + "/" + p[1] + "/" + p[0];
  },

  eu() {
    const u = (typeof window.crmUsuarioEfetivo === "function" && window.crmUsuarioEfetivo())
      || (window.AuditService && AuditService.currentUser && AuditService.currentUser())
      || {};
    return {
      nome: String(u.name || "").replace(/ no usuário .+$/i, "").trim() || "Operador",
      email: String(u.email || "").trim().toLowerCase()
    };
  },

  souEu(item) {
    const e = this.eu();
    const mail = String(item && item.responsavelEmail || "").toLowerCase();
    if (e.email && mail && e.email === mail) return true;
    if (!mail && e.nome && this.semAcento(e.nome) === this.semAcento(item && item.responsavelNome)) return true;
    return false;
  },

  ccDe(id) {
    const chave = String(id || "").split(",")[0].trim();
    const lista = (window.AppState && AppState.cachedCostCenters) || (window.CentrosCustoState && CentrosCustoState.costCenters) || [];
    return lista.find(function(c) { return c && String(c.id) === chave; }) || null;
  },

  empresaDe(cc) {
    if (!cc) return { id: "", nome: "" };
    const id = String(cc.idCompany || cc.companyId || "");
    const empresas = (window.AppState && AppState.cachedCompanies) || (window.CentrosCustoState && CentrosCustoState.companies) || [];
    const emp = empresas.find(function(c) { return c && String(c.id) === id; });
    const nome = emp ? (emp.tradeName || emp.corporateName || emp.name || "") : "";
    return { id: id, nome: String(nome || "").trim() };
  },

  async matriculaDe(ccId, unidade) {
    if (!window.SiengeApiService || typeof SiengeApiService.getUnitDetails !== "function") return "";
    const nome = String(unidade || "").replace(/^\d{4,6}\s*[-–]\s*/, "").trim();
    if (!ccId || !nome) return "";
    try {
      const res = await SiengeApiService.getUnitDetails(ccId, nome);
      const u = (res && res.results && res.results[0]) || {};
      return String(u.legalRegistrationNumber || u.legalregistrationnumber || u.realEstateRegistration || "").trim();
    } catch (e) {
      return "";
    }
  },

  relatoDe(item) {
    const onde = [item.empreendimento, item.unidade].filter(Boolean).join(" — ");
    return onde + " teve distrato realizado em " + this.fmt(item.dataDistrato) + " e apresentou " + (item.documento || "documento de IPTU") + ".";
  },

  async carregar() {
    let local = null;
    try { local = JSON.parse(localStorage.getItem(this.LS) || "null"); } catch (e) { local = null; }
    if (local && Array.isArray(local.itens)) {
      this.itens = local.itens;
      this._seq = Number(local.seq) || 0;
    }
    // config/followup_cnd no Supabase (documento genérico em configuracoes, chave "config/followup_cnd").
    const DN = window.DadosNucleo;
    if (!DN) {
      this.carregado = true;
      return;
    }
    try {
      const snap = await DN.lerConfig("followup_cnd");
      const remoto = snap && snap.exists && snap.exists() ? snap.data() : null;
      if (remoto && Array.isArray(remoto.itens) && Number(remoto.seq || 0) >= this._seq) {
        this.itens = remoto.itens;
        this._seq = Number(remoto.seq) || this._seq;
        localStorage.setItem(this.LS, JSON.stringify({ itens: this.itens, seq: this._seq }));
      }
    } catch (e) {}
    this.carregado = true;
  },

  persistir() {
    this._seq += 1;
    const seq = this._seq;
    const itens = this.itens.slice();
    try { localStorage.setItem(this.LS, JSON.stringify({ itens: itens, seq: seq })); } catch (e) {}
    const DN = window.DadosNucleo;
    if (!DN) return Promise.resolve();
    const job = this._gravando.then(async () => {
      if (seq !== FollowupCndApp._seq) return;
      await DN.gravarConfig("followup_cnd", {
        itens: itens,
        seq: seq,
        updatedAt: new Date().toISOString()
      }, { merge: true });
    });
    this._gravando = job.catch(function() {});
    return job;
  },

  documentoDoDistrato(leitura) {
    const c = leitura && leitura.cnd && leitura.cnd.classe;
    const e = leitura && leitura.certidao && leitura.certidao.classe;
    const partes = [];
    if (c && (c.tipo === "extrato" || c.tipo === "boleto")) partes.push(c.rotulo);
    if (c && c.certidao && c.follow) partes.push(c.rotulo);
    if (e && e.certidao && e.follow && partes.indexOf(e.rotulo) < 0) partes.push(e.rotulo);
    return partes.filter(Boolean).join(" e ");
  },

  async registrarDoDistrato(dados) {
    const d = dados || {};
    const doc = this.documentoDoDistrato(d.leitura);
    if (!doc) return;
    const client = d.client || {};
    await this.carregar();
    const saleId = String(client.saleId || "").replace(/^B-/i, "").split("-")[0];
    const aberto = this.itens.find(function(it) { return String(it.saleId) === saleId && !it.cndEntregue; });
    const ccRaw = client.costCenterId;
    const ccId = String(Array.isArray(ccRaw) ? (ccRaw[0] || "") : (ccRaw || "")).split(",")[0].trim();
    const cc = this.ccDe(ccId);
    const emp = this.empresaDe(cc);
    const unidade = String(client.unitName || client.unitLabel || "").trim();
    const empreendimento = cc ? (ccId + " - " + String(cc.name || "").trim()) : (ccId || "Empreendimento");
    const cidade = typeof window.extractCityFromCostCenter === "function"
      ? (window.extractCityFromCostCenter(ccId, (cc && cc.name) || "") || "")
      : "";
    const op = this.eu();
    const data = String(d.data || this.hoje()).slice(0, 10);
    const matricula = await this.matriculaDe(ccId, unidade);
    const base = aberto || {
      id: "cnd-" + (saleId || Date.now()),
      criadoEm: new Date().toISOString()
    };
    const item = Object.assign(base, {
      customerId: String(client.customerId || ""),
      customerName: String(client.customerName || ""),
      saleId: saleId,
      contractId: d.contract && d.contract.id != null ? String(d.contract.id) : (base.contractId || ""),
      costCenterId: ccId,
      companyId: emp.id,
      empresaNome: emp.nome,
      empreendimento: empreendimento,
      unidade: unidade,
      cidade: cidade,
      matricula: matricula || base.matricula || "",
      dataDistrato: data,
      prazo: this.somaDias(data, 10),
      documento: doc,
      responsavelNome: op.nome,
      responsavelEmail: op.email,
      cndEntregue: false,
      cndEntregueEm: ""
    });
    item.relato = this.relatoDe(item);
    if (aberto) {
      const i = this.itens.indexOf(aberto);
      this.itens[i] = item;
    } else {
      this.itens.push(item);
    }
    await this.persistir();
  },

  empresaItens() {
    const map = new Map();
    this.itens.forEach((it) => {
      const id = String(it.companyId || "");
      if (!id || map.has(id)) return;
      const nome = String(it.empresaNome || "").trim().toUpperCase();
      map.set(id, { id: id, label: id + (nome ? " - " + nome : "") });
    });
    return Array.from(map.values()).sort(function(a, b) { return a.label.localeCompare(b.label, "pt"); });
  },

  ccItens() {
    const emp = (this.empIds || []).map(String);
    const map = new Map();
    this.itens.forEach((it) => {
      if (emp.length && !emp.includes(String(it.companyId || ""))) return;
      const id = String(it.costCenterId || "");
      if (!id || map.has(id)) return;
      const nome = String(it.empreendimento || "").replace(/^\d+\s*-\s*/, "").trim().toUpperCase();
      map.set(id, { id: id, label: id + (nome ? " - " + nome : "") });
    });
    return Array.from(map.values()).sort(function(a, b) { return Number(a.id) - Number(b.id); });
  },

  lista() {
    let lista = this.itens.slice();
    const emp = (this.empIds || []).map(String);
    const ccs = (this.ccIds || []).map(String);
    if (emp.length) lista = lista.filter(function(it) { return emp.includes(String(it.companyId || "")); });
    if (ccs.length) lista = lista.filter(function(it) { return ccs.includes(String(it.costCenterId || "")); });
    const chave = this.ordem;
    const dir = this.dir === "desc" ? -1 : 1;
    const app = this;
    const valor = function(it) {
      if (chave === "cndEntregue") return app.situacao(it).txt;
      return it[chave] || "";
    };
    lista.sort(function(a, b) {
      if (chave === "prazo" && !!a.cndEntregue !== !!b.cndEntregue) return a.cndEntregue ? 1 : -1;
      const va = app.semAcento(valor(a));
      const vb = app.semAcento(valor(b));
      if (va < vb) return -1 * dir;
      if (va > vb) return 1 * dir;
      return 0;
    });
    return lista;
  },

  situacao(it) {
    if (it.cndEntregue) return { txt: "CND na unidade", cls: "fcnd-ok" };
    if (this.liberado(it)) return { txt: "CND pendente", cls: "fcnd-pendente" };
    return { txt: "No prazo", cls: "" };
  },

  th(campo, rotulo) {
    return `<th onclick="FollowupCndApp.ordenar('${campo}')">${rotulo} <i data-lucide="chevrons-up-down" style="width:11px;vertical-align:middle;"></i></th>`;
  },

  ordenar(campo) {
    if (this.ordem === campo) this.dir = this.dir === "asc" ? "desc" : "asc";
    else { this.ordem = campo; this.dir = "asc"; }
    this.render();
  },

  filtroHtml(id, label, itens, selected, open, query, nouns) {
    if (!window.MlEmpresaFilter) return "";
    return MlEmpresaFilter.html({
      id: id,
      label: label,
      items: itens,
      selectedIds: selected,
      open: open,
      query: query,
      emptyMeansAll: true,
      nouns: nouns
    });
  },

  bindFiltros() {
    if (!window.MlEmpresaFilter) return;
    const app = this;
    MlEmpresaFilter.bind("fcnd-emp", {
      toggleOpen() {
        app.empOpen = !app.empOpen;
        if (app.empOpen) app.ccOpen = false;
        app.render();
      },
      setQuery(q) { app.empQuery = q || ""; app.atualizarLista("fcnd-emp"); },
      toggleId(id, on) { app.alternar("empIds", id, on); },
      selectAll() { app.empIds = app.empresaItens().map(function(x) { return x.id; }); app.render(); },
      selectNone() { app.empIds = []; app.render(); }
    });
    MlEmpresaFilter.bind("fcnd-cc", {
      toggleOpen() {
        app.ccOpen = !app.ccOpen;
        if (app.ccOpen) app.empOpen = false;
        app.render();
      },
      setQuery(q) { app.ccQuery = q || ""; app.atualizarLista("fcnd-cc"); },
      toggleId(id, on) { app.alternar("ccIds", id, on); },
      selectAll() { app.ccIds = app.ccItens().map(function(x) { return x.id; }); app.render(); },
      selectNone() { app.ccIds = []; app.render(); }
    });
  },

  atualizarLista(id) {
    const box = document.getElementById(id + "-list");
    if (!box || !window.MlEmpresaFilter) return;
    const emp = id === "fcnd-emp";
    box.innerHTML = MlEmpresaFilter.listHtml({
      id: id,
      items: emp ? this.empresaItens() : this.ccItens(),
      selectedIds: emp ? this.empIds : this.ccIds,
      query: emp ? this.empQuery : this.ccQuery
    });
  },

  alternar(chave, id, on) {
    const lista = (this[chave] || []).map(String);
    const i = lista.indexOf(String(id));
    if (on && i < 0) lista.push(String(id));
    if (!on && i >= 0) lista.splice(i, 1);
    this[chave] = lista;
    this.render();
  },

  supervisor() {
    const u = (window.AuditService && AuditService.currentUser && AuditService.currentUser()) || {};
    if (typeof window.isCrmAgendaSupervisor === "function") {
      try { return !!window.isCrmAgendaSupervisor(u); } catch (e) {}
    }
    const p = String(u.profile_name || u.profile || "").toUpperCase();
    return p.includes("ADMIN") || p.includes("GESTOR") || p.includes("GERENTE");
  },

  // Estado de controle de cada item: atrasada, vence logo (até 3 dias), no prazo ou entregue.
  /** Data a partir da qual a CND é cobrada (prazo de 10 dias, ou baixa do título + 3 dias úteis). */
  prazoCnd(it) {
    if (it && it.tituloPagar) return it.tituloBaixaEm ? String(it.tituloLiberaEm || "") : "";
    return String((it && it.prazo) || "");
  },

  /** Prazo base vencido (10 dias, ou baixa do IPTU + 3 dias úteis), antes da consulta na SCOD. */
  vencido(it) {
    const p = this.prazoCnd(it);
    return !!p && p <= this.hoje();
  },

  /** 15/12/2026: o pop-up só abre depois da SCOD: CPD confirmada na 2ª consulta (3 dias úteis depois da 1ª),
      ou a SCOD sem esse lote / fora do ar há 2 dias (aí vale a regra do prazo, para não ficar sem cobrança). */
  liberado(it) {
    if (!it || it.cndEntregue || !this.vencido(it)) return false;
    if (it.scodAlerta) return true;
    if (it.scodResultado === "sem_imovel") return true;
    if (it.scodResultado === "erro" && Number(it.scodErros || 0) >= 2) return true;
    return false;
  },

  diasUteis(iso, n) {
    if (typeof window.addBusinessDaysIso === "function") return window.addBusinessDaysIso(iso, n);
    let d = String(iso || "").slice(0, 10), k = 0, guarda = 0;
    while (k < n && guarda < 30) {
      d = this.somaDias(d, 1); guarda++;
      const p = d.split("-"); const w = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])).getDay();
      if (w !== 0 && w !== 6) k++;
    }
    return d;
  },

  sienge(path) {
    const get = window.siengeFetchWithRetry;
    if (typeof get !== "function") return Promise.reject(new Error("Conexão com o Sienge não carregada."));
    return get(path, 1);
  },

  /** O título a pagar foi baixado? Devolve { pago, data } pela bulk-data de parcelas (data do último pagamento). */
  async baixaDoTitulo(billId) {
    const r = await this.sienge("/bulk-data/v1/outcome/by-bills?billsIds=" + encodeURIComponent(billId));
    const parc = (r && (r.data || r.results)) || (Array.isArray(r) ? r : []);
    if (!parc.length) {
      const inst = await this.sienge("/bills/" + encodeURIComponent(billId) + "/installments").catch(() => null);
      const lista = (inst && inst.results) || (Array.isArray(inst) ? inst : []);
      if (!lista.length) return { pago: false, data: "", achou: false };
      const pago = lista.every((p) => /totalmente paga/i.test(String(p.situation || "")));
      return { pago, data: pago ? this.hoje() : "", achou: true };
    }
    let ultima = "";
    const pago = parc.every((p) => {
      (Array.isArray(p.payments) ? p.payments : []).forEach((pay) => { const d = String((pay && (pay.paymentDate || pay.calculationDate)) || "").slice(0, 10); if (d > ultima) ultima = d; });
      const saldo = Number(p.balanceAmount != null ? p.balanceAmount : p.correctedBalanceAmount);
      return Number.isFinite(saldo) && saldo <= 0.01;
    });
    return { pago, data: pago ? (ultima || this.hoje()) : "", achou: true };
  },

  /** Confere a baixa dos títulos informados (uma vez por dia por título; agora=true força). */
  async acompanharTitulos(agora) {
    const hoje = this.hoje();
    const alvo = this.itens.filter((it) => it && !it.cndEntregue && it.tituloPagar && !it.tituloBaixaEm && (agora || it.tituloConferidoEm !== hoje));
    let mudou = false;
    for (const it of alvo.slice(0, 25)) {
      try {
        const b = await this.baixaDoTitulo(it.tituloPagar);
        it.tituloConferidoEm = hoje; it.tituloErro = b.achou ? "" : "Título não encontrado no Sienge";
        if (b.pago) { it.tituloBaixaEm = b.data; it.tituloLiberaEm = this.diasUteis(b.data, 3); }
        mudou = true;
      } catch (e) { it.tituloErro = (e && e.message) || "Falha ao consultar o Sienge"; }
    }
    return mudou;
  },

  nomeUnidade(it) { return this.semAcento(String(it.unidade || "").replace(/^\d{4,6}\s*[-–]\s*/, "")).replace(/\s+/g, ""); },

  /** Nome da unidade pelo código interno do Sienge (guardado na memória). */
  async nomeDaUnidade(id) {
    const k = String(id == null ? "" : id).trim();
    if (!/^\d+$/.test(k)) return "";
    this._unidNome = this._unidNome || {};
    if (k in this._unidNome) return this._unidNome[k];
    let nome = "";
    try { const u = await this.sienge("/units/" + encodeURIComponent(k)); nome = String((u && (u.name || u.unitName)) || ""); } catch (e) { nome = ""; }
    this._unidNome[k] = nome;
    return nome;
  },

  /** Credor é prefeitura/município? (nome do credor no Sienge; guardado na memória). */
  async credorPrefeitura(id) {
    if (!id) return false;
    this._credPref = this._credPref || {};
    const k = String(id);
    if (k in this._credPref) return this._credPref[k];
    let ok = false;
    try {
      const c = await this.sienge("/creditors/" + encodeURIComponent(k));
      const nome = this.semAcento([c && c.name, c && c.tradeName, c && c.creditorName].filter(Boolean).join(" "));
      ok = /PREFEITURA|MUNICIPIO|FAZENDA PUBLICA MUNICIPAL/.test(nome);
    } catch (e) { ok = false; }
    this._credPref[k] = ok;
    return ok;
  },

  /** A unidade apropriada no título é a do distrato? Compara só letras e números ("I-251" = "I 251" = "QD I LT 251"). */
  mesmaUnidade(x, it) {
    const so = (v) => this.semAcento(String(v || "")).replace(/[^A-Z0-9]/g, "");
    const alvo = so(String(it.unidade || "").replace(/^\s*\d{4,6}\s*[-–]\s*/, ""));
    const u = so(x.unitId), n = so(x.unitName);
    if (it.siengeUnitId && String(x.unitId) === String(it.siengeUnitId)) return true;
    if (!alvo) return false;
    if (u === alvo || n === alvo) return true;
    // "QDILT251" / "QUADRAILOTE251" contra "I251": quadra e lote batem
    const m = alvo.match(/^([A-Z]+)0*(\d+)$/);
    if (m) {
      const q = m[1], l = m[2];
      const re = new RegExp("^(QD|QUADRA|Q)?" + q + "(LT|LOTE|L)?0*" + l + "$");
      if (re.test(u) || re.test(n)) return true;
    }
    return false;
  },

  /** Procura no Contas a pagar o título de IPTU com a unidade apropriada (aba Unidades do título).
      15/12/2026: além de "IPTU" no documento/observação, aceita título de credor prefeitura; casa a unidade só por letras e números. */
  async procurarTitulo(it) {
    const cc = String(it.costCenterId || "").replace(/\D/g, "");
    if (!cc || !String(it.unidade || "").trim()) return null;
    const ini = this.somaDias(it.dataDistrato || this.hoje(), -365), fim = this.hoje();
    const todos = [];
    for (let off = 0; off < 2000; off += 200) {
      const r = await this.sienge("/bills?startDate=" + ini + "&endDate=" + fim + "&costCenterId=" + cc + "&limit=200&offset=" + off);
      const lista = (r && r.results) || [];
      todos.push(...lista);
      if (lista.length < 200) break;
    }
    const porTexto = (b) => /IPTU|PREDIAL|TERRITORIAL/.test(this.semAcento([b.documentIdentificationId, b.documentIdentificationName, b.documentNumber, b.notes].join(" ")));
    const cands = todos.filter(porTexto);
    const credores = [...new Set(todos.filter((b) => !porTexto(b)).map((b) => String(b.creditorId || "")).filter(Boolean))].slice(0, 40);
    for (const cr of credores) {
      if (await this.credorPrefeitura(cr)) todos.forEach((b) => { if (String(b.creditorId) === cr && cands.indexOf(b) < 0) cands.push(b); });
    }
    cands.sort((a, b) => String(b.issueDate || "").localeCompare(String(a.issueDate || "")));
    for (const b of cands.slice(0, 60)) {
      const u = await this.sienge("/bills/" + encodeURIComponent(b.id) + "/units").catch(() => null);
      const us = (u && u.results) || [];
      let bate = us.some((x) => (x.costCenterId == null || String(x.costCenterId) === cc) && this.mesmaUnidade(x, it));
      // 15/12/2026: a aba Unidades do título traz o código interno da unidade (unitId) e, em "name", o empreendimento;
      // sem bater pelo texto, lê o nome da unidade no Sienge (/units/{id}) e compara ("I-251").
      for (const x of us) {
        if (bate) break;
        if (x.costCenterId != null && String(x.costCenterId) !== cc) continue;
        const nome = await this.nomeDaUnidade(x.unitId);
        if (nome && this.mesmaUnidade({ unitName: nome }, it)) { bate = true; it.siengeUnitId = String(x.unitId); }
      }
      if (bate) return { id: String(b.id), doc: [b.documentIdentificationId, b.documentNumber].filter(Boolean).join(" ") };
    }
    return null;
  },

  /** Busca automática do título de IPTU para os distratos em aberto sem título (uma vez por dia por item). */
  async procurarTitulos(agora) {
    const hoje = this.hoje();
    const alvo = this.itens.filter((it) => it && !it.cndEntregue && !it.tituloPagar && (agora || it.tituloBuscaEm !== hoje));
    let mudou = false;
    for (const it of alvo.slice(0, 10)) {
      try {
        const t = await this.procurarTitulo(it);
        it.tituloBuscaEm = hoje;
        if (t) { it.tituloPagar = t.id; it.tituloDoc = t.doc; it.tituloOrigem = "automatico"; it.tituloInformadoEm = new Date().toISOString(); }
        mudou = true;
      } catch (e) { /* Sienge fora: tenta de novo na próxima abertura */ }
    }
    return mudou;
  },

  /** Busca e acompanhamento em segundo plano; redesenha e grava se algo mudou. */
  async sincronizarTitulos(agora) {
    if (this._sincronizando) return;
    this._sincronizando = true;
    try {
      const a = await this.procurarTitulos(agora);
      const b = await this.acompanharTitulos(agora);
      if (a || b) { await this.persistir(); if (document.getElementById("followup-cnd-root")) this.render(); }
      const c = await this.sincronizarScod(false);
      if (c) { await this.persistir(); if (document.getElementById("followup-cnd-root")) this.render(); }
    } finally { this._sincronizando = false; }
  },

  /** O usuário informa o nº do título a pagar do IPTU. */
  async informarTitulo(id) {
    const it = this.itens.find((x) => String(x.id) === String(id));
    const el = document.getElementById("fcnd-tit-" + id);
    const v = String((el && el.value) || "").replace(/\D/g, "");
    if (!it || !v) return;
    it.tituloPagar = v; it.tituloOrigem = "manual"; it.tituloInformadoEm = new Date().toISOString();
    it.tituloBaixaEm = ""; it.tituloLiberaEm = ""; it.tituloErro = ""; it.tituloConferidoEm = "";
    this.render();
    try { await this.acompanharTitulos(true); } catch (e) {}
    await this.persistir();
    this.render();
  },

  /** Procura o título de IPTU desta unidade agora (botão "procurar agora"). */
  async procurarAgora(id) {
    const it = this.itens.find((x) => String(x.id) === String(id));
    if (!it || this._procurando) return;
    this._procurando = String(id);
    this.render();
    let t = null, erro = "";
    try { t = await this.procurarTitulo(it); } catch (e) { erro = (e && e.message) || "Sienge não respondeu"; }
    this._procurando = "";
    if (!erro) it.tituloBuscaEm = this.hoje();
    if (t) {
      it.tituloPagar = t.id; it.tituloDoc = t.doc; it.tituloOrigem = "automatico"; it.tituloInformadoEm = new Date().toISOString();
      try { await this.acompanharTitulos(true); } catch (e) {}
    }
    await this.persistir();
    this.render();
    if (window.showToast) window.showToast(t ? "Título " + t.id + " achado no Contas a pagar." : erro ? "Não deu para procurar: " + erro : "Nenhum título de IPTU com esta unidade no Contas a pagar. Informe o nº do título.", t ? "success" : "warning");
  },

  trocarTitulo(id) {
    const it = this.itens.find((x) => String(x.id) === String(id));
    if (!it) return;
    ["tituloPagar", "tituloDoc", "tituloBaixaEm", "tituloLiberaEm", "tituloErro", "tituloConferidoEm", "tituloOrigem"].forEach((k) => { it[k] = ""; });
    it.tituloBuscaEm = this.hoje();
    this.persistir();
    this.render();
  },

  tituloHtml(it, pode) {
    const id = this.esc(String(it.id).replace(/'/g, ""));
    if (it.cndEntregue) return it.tituloPagar ? `<span class="fcnd-mini">${this.esc(it.tituloPagar)}</span>` : "—";
    if (!it.tituloPagar) {
      const busca = this._procurando === String(it.id) ? `<small class="fcnd-tit-busca">procurando no Contas a pagar…</small>`
        : `<small class="fcnd-tit-busca">${it.tituloBuscaEm ? "não achado no Contas a pagar em " + this.esc(this.fmt(it.tituloBuscaEm)).slice(0, 5) + " · " : ""}${pode ? `<a href="javascript:void(0)" onclick="FollowupCndApp.procurarAgora('${id}')">procurar agora</a>` : ""}</small>`;
      return pode ? `<div class="fcnd-tit-in"><input type="text" inputmode="numeric" id="fcnd-tit-${id}" placeholder="nº do título" onkeydown="if(event.key==='Enter')FollowupCndApp.informarTitulo('${id}')"><button type="button" class="btn btn-outline btn-sm" onclick="FollowupCndApp.informarTitulo('${id}')">Acompanhar</button></div>${busca}` : `<span class="fcnd-mini">não informado</span>`;
    }
    const sit = it.tituloErro ? `<small class="fcnd-tit-erro">${this.esc(it.tituloErro)}</small>`
      : it.tituloBaixaEm ? `<small>baixado em ${this.esc(this.fmt(it.tituloBaixaEm))}</small>`
      : `<small>aguardando baixa${it.tituloConferidoEm ? " · conferido " + this.esc(this.fmt(it.tituloConferidoEm)) : ""}</small>`;
    return `<div class="fcnd-tit"><span><b>${this.esc(it.tituloPagar)}</b>${it.tituloOrigem === "automatico" ? ` <span class="fcnd-tit-auto" title="Achado no Contas a pagar pela unidade apropriada">auto</span>` : ""}</span>${sit}${pode ? `<a href="javascript:void(0)" onclick="FollowupCndApp.trocarTitulo('${id}')">trocar</a>` : ""}</div>`;
  },

  /* ---------- SCOD: certidão do lote antes de cobrar o operador ---------- */
  SCOD_IDX: "crm_scod_idx_unidade",

  chaveScod(cc, unidade) {
    const c = String(cc || "").replace(/\D/g, "");
    const u = String(unidade || "").replace(/^\s*\d{4,6}\s*[-–]\s*/, "").toUpperCase().replace(/\s+/g, "");
    return c && u ? c + "|" + u : "";
  },

  /** Índice "cc|UNIDADE" → id do imóvel na SCOD (só ids; guardado por 7 dias). */
  async scodIndice(forcar) {
    if (this._scodIdx && !forcar) return this._scodIdx;
    if (!forcar) {
      try {
        const g = JSON.parse(localStorage.getItem(this.SCOD_IDX) || "null");
        if (g && g.em && (Date.now() - g.em) < 7 * 864e5 && g.idx) { this._scodIdx = g.idx; return g.idx; }
      } catch (e) {}
    }
    const S = window.ScodApp, IU = window.InscricaoUnidades;
    if (!S || typeof S.getJson !== "function" || !IU || typeof IU.cruzarScod !== "function") return null;
    try { await IU.carregarBase(); } catch (e) {}
    let lista = (S.state && Array.isArray(S.state.imoveis) && S.state.imoveis.length) ? S.state.imoveis.map((i) => i.raw).filter(Boolean) : null;
    if (!lista) {
      lista = [];
      const prim = await S.getJson("/imovel/listar/imoveis?pagina=1&qntporpagina=100");
      lista.push(...((prim && prim.imoveis) || []));
      const pags = Number(prim && (prim.qnt_total_paginas || prim.qtdTotalPaginas)) || 1;
      for (let p = 2; p <= Math.min(pags, 80); p++) {
        await new Promise((r) => setTimeout(r, 400));
        const d = await S.getJson("/imovel/listar/imoveis?pagina=" + p + "&qntporpagina=100");
        lista.push(...((d && d.imoveis) || []));
      }
    }
    const idx = {};
    lista.forEach((im) => {
      let g = null;
      try { g = IU.cruzarScod(im); } catch (e) { g = null; }
      const k = g && this.chaveScod(g.empId, g.unidade);
      if (k && im.id != null && !idx[k]) idx[k] = String(im.id);
    });
    this._scodIdx = idx;
    try { localStorage.setItem(this.SCOD_IDX, JSON.stringify({ em: Date.now(), idx })); } catch (e) {}
    return idx;
  },

  /** Baixa a certidão do lote na SCOD e decide: CND sobe e encerra; CPD adia 3 dias úteis; 2ª CPD alerta. */
  async consultarScod(it) {
    const hoje = this.hoje();
    const S = window.ScodApp;
    try {
      let idx = await this.scodIndice(false);
      let id = idx && idx[this.chaveScod(it.costCenterId, it.unidade)];
      if (!id && idx && !this._scodIdxRefeito) { this._scodIdxRefeito = true; idx = await this.scodIndice(true); id = idx && idx[this.chaveScod(it.costCenterId, it.unidade)]; }
      it.scodConsultaEm = hoje;
      if (!id) { it.scodResultado = "sem_imovel"; return true; }
      it.scodImovelId = id;
      const data = await S.getJson("/imovel/certidao/" + encodeURIComponent(id));
      const b64 = String((data && (data.documento_b64 || data.documento)) || "").replace(/^data:[^,]+,/, "");
      if (!b64 || (data && data.erro)) throw new Error((data && data.mensagem) || "a SCOD não devolveu a certidão");
      const bin = atob(b64); const bytes = new Uint8Array(bin.length);
      for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
      const nomeUn = String(it.unidade || "lote").replace(/^\s*\d{4,6}\s*[-–]\s*/, "").replace(/[^\w-]+/g, "");
      const file = new File([bytes], "CND " + nomeUn + " " + hoje + ".pdf", { type: "application/pdf" });
      const classe = await this.classificarArquivo(file);
      it.scodErros = 0;
      it.scodConsultas = (it.scodConsultas || []).concat([hoje]).slice(-6);
      if (classe && classe.certidao && classe.tipo === "cnd") {
        const unidadePronta = /^\d{4,6}\s*[-–]/.test(String(it.unidade || ""));
        const unitLabel = unidadePronta ? it.unidade : ((it.costCenterId ? it.costCenterId + " - " : "") + (it.unidade || ""));
        await window.nexUploadToSiengeUnit(it.customerId, it.saleId, file, ["CND", "CERTIDAO NEGATIVA DE DEBITO", "CERTIDAO NEGATIVA DE DEBITO IPTU"], { titulo: it.saleId, unitLabel }, "followup-cnd");
        it.scodResultado = "cnd";
        it.cndEntregue = true; it.cndEntregueEm = new Date().toISOString(); it.cndOrigem = "SCOD";
        it.relato = this.relatoDe(it);
        return true;
      }
      it.scodResultado = "cpd";
      if (!it.scodProrrogadoAte) it.scodProrrogadoAte = this.diasUteis(hoje, 3);
      else if (hoje >= it.scodProrrogadoAte) it.scodAlerta = true;
      return true;
    } catch (e) {
      if (it.scodConsultaEm !== hoje || it.scodResultado !== "erro") it.scodErros = Number(it.scodErros || 0) + 1;
      it.scodResultado = "erro"; it.scodErro = String((e && e.message) || e).slice(0, 160); it.scodConsultaEm = hoje;
      return true;
    }
  },

  /** Consulta na SCOD os lotes com o prazo vencido (até 5 por rodada; uma vez por dia; respeita o adiamento). */
  async sincronizarScod(agora, ids) {
    if (!window.ScodApp) return false;
    const hoje = this.hoje();
    const alvo = this.itens.filter((it) => it && !it.cndEntregue && !it.scodAlerta && this.vencido(it)
      && (ids ? ids.indexOf(String(it.id)) >= 0 : true)
      && (agora || it.scodConsultaEm !== hoje)
      && (agora || !it.scodProrrogadoAte || hoje >= it.scodProrrogadoAte)
      && (agora || it.scodResultado !== "sem_imovel"));
    let mudou = false;
    for (const it of alvo.slice(0, 5)) { if (await this.consultarScod(it)) mudou = true; }
    return mudou;
  },

  async consultarScodAgora(id) {
    const it = this.itens.find((x) => String(x.id) === String(id));
    if (!it) return;
    this._scodRodando = String(id); this.render();
    try { await this.sincronizarScod(true, [String(id)]); await this.persistir(); } finally { this._scodRodando = ""; this.render(); }
    if (window.showToast) window.showToast(it.cndEntregue ? "CND da SCOD gravada na unidade. Follow-up encerrado." : it.scodResultado === "cpd" ? "A SCOD ainda emite certidão positiva." : it.scodResultado === "sem_imovel" ? "Lote não encontrado na SCOD." : "A SCOD não respondeu: " + (it.scodErro || ""), it.cndEntregue ? "success" : "warning");
  },

  estado(it) {
    if (it.cndEntregue) return { chave: "entregue", txt: it.cndOrigem === "SCOD" ? "CND baixada da SCOD" : "CND na unidade", cls: "ok", dias: null };
    if (this.vencido(it) && !this.liberado(it)) {
      if (it.scodProrrogadoAte) return { chave: "prazo", txt: "CPD na SCOD · nova consulta " + this.fmt(it.scodProrrogadoAte).slice(0, 5), cls: "prazo", dias: this.diasDe(this.hoje(), it.scodProrrogadoAte) };
      return { chave: "prazo", txt: "Consultando SCOD", cls: "prazo", dias: null, scod: true };
    }
    // 15/12/2026: com o título a pagar do IPTU informado, a CND só é cobrada depois da baixa + 3 dias úteis.
    if (it.tituloPagar) {
      if (!it.tituloBaixaEm) return { chave: "prazo", txt: "Aguardando baixa", cls: "prazo", dias: null, aguarda: true };
      const dl = this.diasDe(this.hoje(), it.tituloLiberaEm);
      if (dl > 0) return { chave: "prazo", txt: "Prefeitura processando", cls: "prazo", dias: dl };
      if (dl >= -5) return { chave: "vence", txt: "Tirar a CND", cls: "alerta", dias: dl };
      return { chave: "atrasada", txt: "Atrasada", cls: "atraso", dias: dl };
    }
    const d = this.diasDe(this.hoje(), it.prazo);
    if (d < 0) return { chave: "atrasada", txt: "Atrasada", cls: "atraso", dias: d };
    if (d <= 3) return { chave: "vence", txt: d === 0 ? "Vence hoje" : "Vence logo", cls: "alerta", dias: d };
    return { chave: "prazo", txt: "No prazo", cls: "prazo", dias: d };
  },

  prazoTexto(e) {
    if (e.dias == null) return "";
    if (e.dias < 0) { const n = -e.dias; return "há " + n + (n === 1 ? " dia" : " dias"); }
    if (e.dias === 0) return "hoje";
    return "faltam " + e.dias + (e.dias === 1 ? " dia" : " dias");
  },

  filtrarStatus(chave) {
    this.status = this.status === chave ? "" : chave;
    this.render();
  },

  render() {
    const root = document.getElementById("followup-cnd-root");
    if (!root) return;
    const nounsEmp = { singular: "empresa", plural: "empresas", none: "Nenhuma empresa", noMatch: "Nenhuma empresa com esse nome." };
    const nounsCc = { singular: "centro de custo", plural: "centros de custo", none: "Nenhum centro de custo", noMatch: "Nenhum centro de custo com esse nome." };
    const base = this.lista();
    const sup = this.supervisor();
    const cont = { atrasada: 0, vence: 0, prazo: 0, entregue: 0 };
    const porResp = new Map();
    base.forEach((it) => {
      const e = this.estado(it);
      cont[e.chave] += 1;
      const nome = it.responsavelNome || "Sem responsável";
      const r = porResp.get(nome) || { nome: nome, abertas: 0, atrasadas: 0 };
      if (e.chave !== "entregue") r.abertas += 1;
      if (e.chave === "atrasada") r.atrasadas += 1;
      porResp.set(nome, r);
    });
    const abertas = cont.atrasada + cont.vence + cont.prazo;
    const busca = this.semAcento(this.busca || "").trim();
    const resp = this.resp || "";
    const linhas = base.filter((it) => {
      const e = this.estado(it);
      if (this.status === "abertas" && e.chave === "entregue") return false;
      if (this.status && this.status !== "abertas" && e.chave !== this.status) return false;
      if (resp && (it.responsavelNome || "Sem responsável") !== resp) return false;
      if (busca) {
        const alvo = this.semAcento([it.customerName, it.empreendimento, it.unidade, it.saleId, it.cidade, it.matricula].join(" "));
        if (alvo.indexOf(busca) < 0) return false;
      }
      return true;
    });
    const kpi = (chave, ico, rot, n, sub, cls) => `<button type="button" class="fcnd-kpi ${cls} ${this.status === chave ? "is-on" : ""}" onclick="FollowupCndApp.filtrarStatus('${chave}')">
        <span class="fcnd-kpi-ico"><i data-lucide="${ico}"></i></span>
        <span class="fcnd-kpi-tx"><b>${n}</b><small>${rot}</small>${sub ? `<em>${sub}</em>` : ""}</span>
      </button>`;
    const respOpts = Array.from(porResp.values()).sort((a, b) => b.atrasadas - a.atrasadas || b.abertas - a.abertas || a.nome.localeCompare(b.nome, "pt"));
    const respHtml = respOpts.filter((r) => r.abertas).map((r) => `<button type="button" class="fcnd-resp ${resp === r.nome ? "is-on" : ""}" onclick="FollowupCndApp.resp=${this.esc(JSON.stringify(resp === r.nome ? "" : r.nome))};FollowupCndApp.render()">
        <span class="fcnd-av">${this.esc(r.nome.split(/\s+/).map((p) => p[0]).slice(0, 2).join(""))}</span>
        <span>${this.esc(r.nome.split(/\s+/).slice(0, 2).join(" "))}</span>
        <b>${r.abertas}</b>${r.atrasadas ? `<em>${r.atrasadas} atrasada${r.atrasadas === 1 ? "" : "s"}</em>` : ""}
      </button>`).join("");
    const corpo = linhas.length ? linhas.map((it) => {
      const e = this.estado(it);
      const id = String(it.id).replace(/'/g, "");
      const podeAnexar = !it.cndEntregue && (this.souEu(it) || sup);
      const btnScod = podeAnexar && window.ScodApp
        ? (this._scodRodando === String(it.id)
          ? `<span class="fcnd-mini"><span class="loading-spinner" style="width:12px;height:12px;border-width:2px;display:inline-block;vertical-align:middle;"></span> SCOD…</span>`
          : `<button type="button" class="btn btn-outline btn-sm fcnd-btn" title="Baixar a certidão na SCOD agora" onclick="FollowupCndApp.consultarScodAgora('${id}')"><i data-lucide="search-check"></i> SCOD</button>`)
        : "";
      const acao = podeAnexar
        ? `<div class="fcnd-acoes">${btnScod}<button type="button" class="btn btn-primary btn-sm fcnd-btn" onclick="FollowupCndApp.abrirPopup(['${id}'])"><i data-lucide="upload"></i> Anexar CND</button></div>`
        : (it.cndEntregue ? `<span class="fcnd-mini">em ${this.esc(this.fmt(String(it.cndEntregueEm || "").slice(0, 10)))}</span>` : `<span class="fcnd-mini">com ${this.esc(String(it.responsavelNome || "o operador").split(/\s+/)[0])}</span>`);
      const doc = String(it.documento || "—");
      const docCurto = /CPD|positiva/i.test(doc) ? "CPD" : /extrato/i.test(doc) ? "Extrato IPTU" : /boleto/i.test(doc) ? "Boleto IPTU" : doc;
      return `<tr class="fcnd-l-${e.cls}">
        <td><div class="fcnd-un"><b>${this.esc(String(it.unidade || "—").replace(/^\d{4,6}\s*[-–]\s*/, ""))}</b><span>${this.esc(it.empreendimento || "—")}</span>${it.customerName ? `<small>${this.esc(it.customerName)}</small>` : ""}</div></td>
        <td>${this.esc(this.fmt(it.dataDistrato))}</td>
        <td><span class="fcnd-doc" title="${this.esc(doc)}">${this.esc(docCurto)}</span></td>
        <td title="${this.esc(it.responsavelEmail)}">${this.esc(it.responsavelNome || "—")}</td>
        <td>${this.tituloHtml(it, !it.cndEntregue && (this.souEu(it) || sup))}</td>
        <td><div class="fcnd-prz">${e.aguarda ? `<b>—</b><small>depois da baixa + 3 dias úteis</small>` : `<b>${this.esc(this.fmt(this.prazoCnd(it) || it.prazo))}</b>${e.dias != null ? `<small>${this.prazoTexto(e)}</small>` : ""}`}</div></td>
        <td><span class="fcnd-pill ${e.cls}">${e.txt}</span></td>
        <td class="is-center">${acao}</td>
      </tr>`;
    }).join("") : `<tr><td colspan="8" class="fcnd-vazio">${base.length ? "Nada com esses filtros." : "Nenhum distrato aguardando CND."}</td></tr>`;
    const statusRot = { abertas: "em aberto", atrasada: "atrasadas", vence: "vencendo", prazo: "no prazo", entregue: "entregues" }[this.status] || "";
    root.innerHTML = `<div class="cc-page fcnd-page">
      <div class="fcnd-topo">
        <p>Distrato sem restituição com CPD, extrato ou boleto de IPTU: o operador tem <b>10 dias</b> para anexar a CND na unidade, para o lote não voltar ao comercial com dívida. Com o <b>título a pagar do IPTU</b> (informado ou achado pela unidade no Contas a pagar), o Integra acompanha a baixa e só cobra a CND <b>3 dias úteis</b> depois dela, o tempo de a prefeitura processar. Antes de cobrar, o Integra baixa a certidão na <b>SCOD</b>: se vier negativa, sobe para a unidade e encerra; se vier positiva, consulta de novo em 3 dias úteis e só então avisa.</p>
        <button type="button" class="btn btn-primary cc-atualizar" onclick="FollowupCndApp.abrir()"><i data-lucide="refresh-cw" style="width:14px;height:14px;"></i> Atualizar</button>
      </div>
      <div class="fcnd-kpis">
        ${kpi("abertas", "folder-open", "Em aberto", abertas, base.length ? Math.round(cont.entregue / base.length * 100) + "% resolvidas" : "", "neutro")}
        ${kpi("atrasada", "alarm-clock-off", "Atrasadas", cont.atrasada, cont.atrasada ? "cobrar o responsável" : "nenhuma", "atraso")}
        ${kpi("vence", "hourglass", "Vencem em 3 dias", cont.vence, "", "alerta")}
        ${kpi("prazo", "calendar-check", "No prazo", cont.prazo, "", "prazo")}
        ${kpi("entregue", "badge-check", "CND na unidade", cont.entregue, "", "ok")}
      </div>
      ${respHtml ? `<div class="fcnd-resps"><span class="fcnd-resps-rot">Por responsável</span>${respHtml}</div>` : ""}
      <div class="cc-toolbar fcnd-toolbar">
        <div class="cc-filters">
          ${this.filtroHtml("fcnd-emp", "Empresas", this.empresaItens(), this.empIds, this.empOpen, this.empQuery, nounsEmp)}
          ${this.filtroHtml("fcnd-cc", "Centros de custo", this.ccItens(), this.ccIds, this.ccOpen, this.ccQuery, nounsCc)}
          <label class="fcnd-busca"><i data-lucide="search"></i><input type="search" id="fcnd-busca" placeholder="Cliente, unidade ou venda" value="${this.esc(this.busca || "")}" oninput="FollowupCndApp.busca=this.value;clearTimeout(FollowupCndApp._tb);FollowupCndApp._tb=setTimeout(function(){FollowupCndApp.render();var b=document.getElementById('fcnd-busca');if(b){b.focus();b.setSelectionRange(b.value.length,b.value.length);}},250)"></label>
        </div>
      </div>
      <div class="fcnd-conta">${linhas.length} de ${base.length} distrato${base.length === 1 ? "" : "s"}${statusRot ? " · " + statusRot : ""}${resp ? " · " + this.esc(resp) : ""}${(this.status || resp || busca) ? ` · <a href="javascript:void(0)" onclick="FollowupCndApp.status='';FollowupCndApp.resp='';FollowupCndApp.busca='';FollowupCndApp.render()">limpar</a>` : ""}</div>
      <div class="cc-scroll">
        <table class="cc-table fcnd-tabela">
          <colgroup><col style="width:19%"><col style="width:7%"><col style="width:7%"><col style="width:12%"><col style="width:15%"><col style="width:9%"><col style="width:13%"><col style="width:18%"></colgroup>
          <thead><tr>
            ${this.th("unidade", "Unidade")}
            ${this.th("dataDistrato", "Distrato")}
            ${this.th("documento", "Documento")}
            ${this.th("responsavelNome", "Responsável")}
            ${this.th("tituloPagar", "Título IPTU")}
            ${this.th("prazo", "Prazo da CND")}
            ${this.th("cndEntregue", "Situação")}
            <th class="is-center is-acao"></th>
          </tr></thead>
          <tbody>${corpo}</tbody>
        </table>
      </div>
    </div>`;
    this.bindFiltros();
    if (window.lucide) {
      try { window.lucide.createIcons({ root: root }); } catch (e) { try { window.lucide.createIcons(); } catch (e2) {} }
    }
  },

  async abrir() {
    const root = document.getElementById("followup-cnd-root");
    if (root && !this.carregado) {
      root.innerHTML = `<div class="cc-page"><div style="text-align:center;padding:40px;color:#64748b;"><div class="spinner" style="margin-bottom:15px;"></div><p>Carregando o follow-up…</p></div></div>`;
    }
    await this.carregar();
    this.render();
    this.sincronizarTitulos(false).catch(function() {});
  },

  popupVisto(id) {
    try {
      const ack = JSON.parse(localStorage.getItem(this.ACK) || "{}");
      const e = this.eu();
      return ack.day === this.hoje() && ack.email === e.email && Array.isArray(ack.ids) && ack.ids.indexOf(id) >= 0;
    } catch (e) { return false; }
  },

  marcarPopup(ids) {
    const e = this.eu();
    let ack = {};
    try { ack = JSON.parse(localStorage.getItem(this.ACK) || "{}"); } catch (err) { ack = {}; }
    const mesmos = ack.day === this.hoje() && ack.email === e.email && Array.isArray(ack.ids) ? ack.ids : [];
    ids.forEach(function(id) { if (mesmos.indexOf(id) < 0) mesmos.push(id); });
    try { localStorage.setItem(this.ACK, JSON.stringify({ day: this.hoje(), email: e.email, ids: mesmos })); } catch (err) {}
  },

  /** CND pendentes (prazo de 10 dias vencido, sem certidão) de um operador, para insights, sprint e diagnóstico.
      user: { email, name } do cadastro. Usa os itens já carregados (avisar() carrega na entrada). */
  pendentesDe(user) {
    const hoje = this.hoje();
    const mail = String((user && user.email) || "").trim().toLowerCase();
    const nome = this.semAcento((user && user.name) || "");
    return (this.itens || []).filter((it) => {
      if (!it || it.cndEntregue || !this.liberado(it)) return false;
      const m = String(it.responsavelEmail || "").toLowerCase();
      if (mail && m) return m === mail;
      return !!nome && this.semAcento(it.responsavelNome) === nome;
    });
  },

  async avisar() {
    try { await this.carregar(); } catch (e) { return; }
    const hoje = this.hoje();
    const app = this;
    const pend = this.itens.filter(function(it) {
      return it && !it.cndEntregue && app.liberado(it) && app.souEu(it) && !app.popupVisto(it.id);
    });
    // 15/12/2026: títulos de IPTU e certidão na SCOD em segundo plano; ao terminar, abre o pop-up do que ficou liberado.
    const jaAvisados = pend.map(function(it) { return it.id; });
    this.sincronizarTitulos(false).then(function() {
      const novos = app.itens.filter(function(it) {
        return it && !it.cndEntregue && app.liberado(it) && app.souEu(it) && !app.popupVisto(it.id) && jaAvisados.indexOf(it.id) < 0;
      });
      if (novos.length && !document.getElementById("followup-cnd-pop")) app.abrirPopup(novos.map(function(it) { return it.id; }), true);
    }).catch(function() {});
    if (!pend.length) return;
    this.abrirPopup(pend.map(function(it) { return it.id; }), true);
  },

  /** Dias corridos de iso1 até iso2 (iso2 - iso1). */
  diasDe(iso1, iso2) {
    const f = (x) => { const p = String(x || "").slice(0, 10).split("-"); return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])); };
    const a = f(iso1);
    const b = f(iso2);
    if (isNaN(a.getTime()) || isNaN(b.getTime())) return 0;
    return Math.round((b - a) / 86400000);
  },

  /** Um cartão por lote no pop-up "Providenciar a CND": quem, onde, prazo e o anexo da certidão. */
  linhaPopup(it, previa) {
    const hoje = this.hoje();
    const atraso = this.diasDe(this.prazoCnd(it) || it.prazo, hoje);
    const doc = String(it.documento || "documento de IPTU");
    const ehCpd = /\bCPD\b|POSITIVA/i.test(doc);
    const cc = String(it.empreendimento || "").match(/^\s*(\d{4,6})/);
    const empNome = String(it.empreendimento || "—").replace(/^\s*\d{4,6}\s*[-–]\s*/, "");
    const prazoTxt = atraso > 0 ? "Atrasada há " + atraso + (atraso === 1 ? " dia" : " dias") : atraso === 0 ? "Vence hoje" : "Vence em " + this.fmt(this.prazoCnd(it) || it.prazo);
    const chip = (cls, ico, txt) => `<span class="fcnd-chip ${cls}"><i data-lucide="${ico}"></i>${this.esc(txt)}</span>`;
    return `<div class="fcnd-card${atraso > 0 ? " is-atraso" : ""}">
      <div class="fcnd-card-top">
        <div>
          <div class="fcnd-card-tit">${this.esc(it.customerName || "Cliente")}${it.saleId ? ` <small>· título ${this.esc(it.saleId)}</small>` : ""}</div>
          <div class="fcnd-card-sub">${this.esc((cc ? cc[1] + " · " : "") + empNome)}${it.unidade ? " · <b>" + this.esc(it.unidade) + "</b>" : ""}</div>
        </div>
        ${chip(atraso > 0 ? "verm" : "amar", "alarm-clock", prazoTxt)}
      </div>
      <div class="fcnd-chips">
        ${chip("", "file-x", "Distrato em " + this.fmt(it.dataDistrato))}
        ${chip(ehCpd ? "verm" : "", "receipt", ehCpd ? "Apresentou CPD (certidão positiva)" : "Apresentou " + doc)}
        ${it.scodAlerta ? chip("verm", "search-x", "A SCOD ainda emite certidão positiva (consultas em " + (it.scodConsultas || []).slice(-2).map((d) => this.fmt(d).slice(0, 5)).join(" e ") + ")") : ""}
        ${it.tituloPagar && it.tituloBaixaEm ? chip("verde", "badge-check", "IPTU pago: título " + it.tituloPagar + " baixado em " + this.fmt(it.tituloBaixaEm) + ". Já pode tirar a CND") : ""}
      </div>
      <div class="fcnd-pop-grade">
        <span><i data-lucide="map-pin"></i>Cidade</span><strong>${this.esc(it.cidade || "não identificada")}</strong>
        <span><i data-lucide="building-2"></i>Empreendimento</span><strong>${this.esc(it.empreendimento || "—")}</strong>
        <span><i data-lucide="square-dashed"></i>Unidade</span><strong>${this.esc(it.unidade || "—")}</strong>
        <span><i data-lucide="scroll-text"></i>Matrícula</span><strong>${it.matricula ? this.esc(it.matricula) : '<em class="fcnd-falta">não localizada no cadastro</em>'}</strong>
      </div>
      <label class="fcnd-drop${previa ? " is-off" : ""}">
        <i data-lucide="upload"></i>
        <span><b>Anexar a CND do lote</b><small>PDF da certidão negativa da prefeitura</small></span>
        <input type="file" class="fcnd-arq" data-id="${this.esc(it.id)}" accept=".pdf,application/pdf"${previa ? " disabled" : ""} onchange="FollowupCndApp.arquivoEscolhido(this)">
      </label>
      <p class="fcnd-arq-msg" data-id="${this.esc(it.id)}"></p>
    </div>`;
  },

  arquivoEscolhido(el) {
    const id = el.getAttribute("data-id");
    const msg = document.querySelector('.fcnd-arq-msg[data-id="' + id + '"]');
    const f = el.files && el.files[0];
    const lab = el.closest(".fcnd-drop");
    if (lab) lab.classList.toggle("is-ok", !!f);
    if (msg) { msg.style.color = "#105436"; msg.textContent = f ? "Pronto para enviar: " + f.name : ""; }
  },

  abrirPopup(ids, automatico) {
    const listaIds = Array.isArray(ids) ? ids : [ids];
    const itens = listaIds.map((id) => this.itens.find(function(it) { return it.id === id; })).filter(Boolean);
    if (!itens.length) return;
    this.montarPopup(itens, { automatico: !!automatico });
  },

  /** Monta o pop-up "Providenciar a CND". Real: id "followup-cnd-pop". Prévia (o.previa): id próprio,
      Fechar/Cancelar só removem, anexo e "Enviar CND" desabilitados — nada é gravado. */
  montarPopup(itens, o) {
    const previa = !!(o && o.previa);
    const idPop = previa ? "followup-cnd-pop-previa" : "followup-cnd-pop";
    const fechar = previa
      ? "document.getElementById('followup-cnd-pop-previa').remove()"
      : "FollowupCndApp.fecharPopup(" + (o && o.automatico ? "true" : "false") + ")";
    let pop = document.getElementById(idPop);
    if (pop) pop.remove();
    pop = document.createElement("div");
    pop.id = idPop;
    pop.style.cssText = "position:fixed;inset:0;background:rgba(12,41,29,0.55);display:flex;align-items:center;justify-content:center;z-index:10000;padding:16px;";
    const blocos = itens.map((it) => this.linhaPopup(it, previa)).join("");
    const n = itens.length;
    pop.innerHTML = `<div class="fcnd-pop">
      <div class="fcnd-pop-hd">
        <div class="fcnd-pop-ico"><i data-lucide="file-badge"></i></div>
        <div><div class="fcnd-pop-tit">Providenciar a CND</div><div class="fcnd-pop-sub">${n} ${n === 1 ? "lote distratado" : "lotes distratados"} sem certidão negativa · prazo de 10 dias corridos após o distrato</div></div>
        <button type="button" class="btn btn-fechar" onclick="${fechar}">Fechar</button>
      </div>
      <div class="fcnd-pop-corpo">
        <ol class="fcnd-passos">
          <li><b>Pesquise na prefeitura</b> com a cidade e a matrícula do lote.</li>
          <li><b>Regularize o débito</b> se a certidão sair positiva (CPD).</li>
          <li><b>Anexe a CND em PDF</b>: ela sobe no anexo da unidade no Sienge e o follow-up fecha.</li>
        </ol>
        ${blocos}
      </div>
      <div class="fcnd-pop-pe">
        <span>O pop-up volta amanhã enquanto a CND não for anexada.</span>
        <div style="display:flex;gap:8px;">
          <button type="button" class="btn btn-cancel" onclick="${fechar}">Lembrar depois</button>
          ${previa
            ? `<button type="button" class="btn btn-primary" disabled title="Prévia: nada é enviado">Enviar CND</button>`
            : `<button type="button" class="btn btn-primary" id="fcnd-enviar" onclick="FollowupCndApp.enviarCnd()">Enviar CND</button>`}
        </div>
      </div>
    </div>`;
    document.body.appendChild(pop);
    if (window.lucide && typeof window.lucide.createIcons === "function") { try { window.lucide.createIcons(); } catch (e) {} }
  },

  /** Prévia para a gestão de pop-ups: itens pendentes já em memória (cópia) ou um exemplo. Sem carregar nem gravar. */
  previa() {
    const hoje = this.hoje();
    const reais = (this.itens || []).filter(function(it) { return it && !it.cndEntregue; }).slice(0, 2)
      .map(function(it) { return Object.assign({}, it, { id: "previa-" + it.id }); });
    const itens = reais.length ? reais : [{
      id: "previa-1",
      customerId: "0000",
      customerName: "Cliente exemplo",
      saleId: "12345",
      empreendimento: "0001 - Residencial Exemplo",
      unidade: "Quadra 12 Lote 08",
      cidade: "Cidade exemplo",
      matricula: "45.678",
      dataDistrato: this.somaDias(hoje, -10),
      prazo: hoje,
      documento: "extrato de IPTU",
      cndEntregue: false
    }];
    this.montarPopup(itens, { previa: true });
  },

  fecharPopup(lembrar) {
    if (lembrar) {
      const ids = Array.from(document.querySelectorAll("#followup-cnd-pop .fcnd-arq")).map(function(el) { return el.getAttribute("data-id"); }).filter(Boolean);
      this.marcarPopup(ids);
    }
    const pop = document.getElementById("followup-cnd-pop");
    if (pop) pop.remove();
  },

  async enviarCnd() {
    const inputs = Array.from(document.querySelectorAll("#followup-cnd-pop .fcnd-arq"));
    const btn = document.getElementById("fcnd-enviar");
    const comArquivo = inputs.filter(function(el) { return el.files && el.files[0]; });
    if (!comArquivo.length) {
      if (window.showToast) window.showToast("Anexe a CND em PDF.", "warning");
      return;
    }
    if (btn) btn.disabled = true;
    let algum = false;
    for (let i = 0; i < comArquivo.length; i++) {
      const el = comArquivo[i];
      const id = el.getAttribute("data-id");
      const msg = document.querySelector('#followup-cnd-pop .fcnd-arq-msg[data-id="' + id + '"]');
      const item = this.itens.find(function(it) { return it.id === id; });
      const file = el.files[0];
      if (!item) continue;
      let classe = null;
      try { classe = await this.classificarArquivo(file); } catch (e) { classe = null; }
      if (!classe || !classe.certidao || classe.tipo !== "cnd") {
        if (msg) {
          msg.style.color = "#9a3412";
          msg.textContent = classe && classe.certidao
            ? "Esta certidão ainda não é negativa. O follow-up continua até a CND."
            : "Envie o PDF da certidão negativa da prefeitura. O texto precisa ser legível.";
        }
        continue;
      }
      try {
        if (msg) { msg.style.color = "#64748b"; msg.textContent = "Enviando para a unidade…"; }
        const unidadePronta = /^\d{4,6}\s*[-–]/.test(String(item.unidade || ""));
        const unitLabel = unidadePronta ? item.unidade : ((item.costCenterId ? item.costCenterId + " - " : "") + (item.unidade || ""));
        await window.nexUploadToSiengeUnit(item.customerId, item.saleId, file, ["CND", "CERTIDAO NEGATIVA DE DEBITO", "CERTIDAO NEGATIVA DE DEBITO IPTU"], {
          titulo: item.saleId,
          unitLabel: unitLabel
        }, "followup-cnd");
        item.cndEntregue = true;
        item.cndEntregueEm = new Date().toISOString();
        item.relato = this.relatoDe(item);
        algum = true;
        if (msg) { msg.style.color = "#105436"; msg.textContent = "CND gravada no anexo da unidade."; }
      } catch (e) {
        if (msg) { msg.style.color = "#9a3412"; msg.textContent = "A CND não subiu na unidade. " + ((e && e.message) || ""); }
      }
    }
    if (algum) {
      try { await this.persistir(); } catch (e) {}
      if (document.getElementById("followup-cnd-root")) this.render();
      const idsPop = inputs.map(function(el) { return el.getAttribute("data-id"); });
      const restam = this.itens.filter(function(it) { return idsPop.indexOf(it.id) >= 0 && !it.cndEntregue; });
      if (!restam.length) this.fecharPopup(false);
    }
    if (btn) btn.disabled = false;
  }
};

window.FollowupCndApp = FollowupCndApp;

// Prévia na gestão de pop-ups (alertas-popup.js): o pop-up real, sem gravar nada.
window.PopupPrevias = window.PopupPrevias || {};
window.PopupPrevias["cnd"] = function() { FollowupCndApp.previa(); };
