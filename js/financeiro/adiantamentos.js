/**
 * Contas a Pagar · Adiantamentos
 *
 * O Sienge não tem API para o saldo de adiantamento do credor. A tela lê o relatório
 * "Saldo de adiantamento vinculado do credor - Analítico" (Excel exportado do Sienge) e separa
 * o saldo em aberto por credor e por pedido de compra ou contrato (Documento vinculado):
 *  - "CT  /686" é contrato; número sozinho (28753) é pedido de compra.
 *  - Tipos de movimento: Adiantamento (soma), Abatimento e Realocação (Saída) (diminuem).
 *  - O saldo de cada pedido/contrato é o último "Saldo" do bloco. Antes da primeira linha pode haver
 *    saldo de antes da data inicial do relatório (saldo inicial).
 *  - "Aberto desde": os abatimentos consomem os adiantamentos mais antigos primeiro; a data que sobra
 *    é a do adiantamento mais antigo que ainda compõe o saldo.
 * O departamento vem do título ADTO no Sienge (apropriação por departamento), achado pelo credor e
 * pelo número do pedido/contrato no documento do título.
 * O centro de custo vem do pedido (GET /purchase-orders/{id}, costCenterId) ou das obras do contrato
 * (GET /supply-contracts/buildings, costCenterIdView), com o nome do cadastro de centros de custo.
 *
 * Grava em adiantamentos/relatorio_atual (DadosNucleo.gravarConfig). A importação anterior fica como
 * "anterior" para mostrar quanto cada saldo mudou desde a última conferência.
 *
 * Aviso (AdiantamentosAviso, mais abaixo): toda segunda-feira e um dia útil antes do vencimento de cada
 * cartão de crédito, enquanto o relatório não for importado naquele dia.
 */
const AdiantamentosApp = {
  ROOT: "adiantamentos-root",
  DOC: ["adiantamentos", "relatorio_atual"],
  state: null,

  novo() {
    return {
      carregado: false,
      carregando: false,
      dados: null,
      erro: "",
      aviso: "",
      busca: "",
      empresa: "TODAS",
      departamento: "TODOS",
      centros: [],
      ccAberto: false,
      ccBusca: "",
      abertos: {},
      dep: { buscando: false, progresso: "" }
    };
  },

  /* ---------- utilitários ---------- */
  esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  },

  hoje() {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  },

  isoShift(iso, dias) {
    const d = new Date(String(iso).slice(0, 10) + "T12:00:00");
    d.setDate(d.getDate() + dias);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  },

  dataBr(iso) {
    const m = String(iso || "").slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? m[3] + "/" + m[2] + "/" + m[1] : "—";
  },

  dataHoraBr(v) {
    const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
    if (!m) return this.dataBr(v);
    const d = new Date(v);
    if (!isNaN(d) && /Z|[+-]\d{2}:?\d{2}$/.test(String(v))) {
      return String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0") + "/" + d.getFullYear()
        + " " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    }
    return m[3] + "/" + m[2] + "/" + m[1] + " " + m[4] + ":" + m[5];
  },

  dias(desde) {
    if (!desde) return null;
    const a = new Date(String(desde).slice(0, 10) + "T12:00:00");
    const b = new Date(this.hoje() + "T12:00:00");
    return Math.round((b - a) / 86400000);
  },

  moeda(n) {
    return Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  },

  num(v) {
    if (typeof v === "number") return v;
    const s = String(v == null ? "" : v).trim();
    if (!s) return NaN;
    if (/,\d{1,2}$/.test(s)) return Number(s.replace(/\./g, "").replace(",", "."));
    return Number(s.replace(/[^\d.-]/g, ""));
  },

  fold(s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  },

  /** "28/08/2026", data do Excel (número) ou Date → "2026-08-28". */
  dataIso(v) {
    if (v == null || v === "") return "";
    if (v instanceof Date && !isNaN(v)) {
      return v.getFullYear() + "-" + String(v.getMonth() + 1).padStart(2, "0") + "-" + String(v.getDate()).padStart(2, "0");
    }
    if (typeof v === "number" && window.XLSX && XLSX.SSF) {
      const p = XLSX.SSF.parse_date_code(v);
      return p ? p.y + "-" + String(p.m).padStart(2, "0") + "-" + String(p.d).padStart(2, "0") : "";
    }
    const m = String(v).trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    return m ? m[3] + "-" + m[2] + "-" + m[1] : "";
  },

  usuarioNome() {
    const u = (window.AppState && window.AppState.currentUser) || {};
    return u.name || u.displayName || u.email || "";
  },

  /* ---------- leitura do relatório ---------- */

  /** "CT  /686" → contrato 686; 28753 → pedido 28753. */
  documentoVinculado(v) {
    const s = String(v == null ? "" : v).trim();
    const ct = s.match(/^CT\s*\/?\s*(\d+)/i);
    if (ct) return { tipo: "Contrato", numero: String(Number(ct[1])), rotulo: "CT " + Number(ct[1]) };
    const n = s.match(/(\d+)/);
    if (n) return { tipo: "Pedido", numero: String(Number(n[1])), rotulo: "PPC " + Number(n[1]) };
    return { tipo: "Outro", numero: s, rotulo: s || "—" };
  },

  /** Adiantamento e Realocação (Entrada) somam; Abatimento, Realocação (Saída) e o resto diminuem. */
  sinal(tipo) {
    const t = this.fold(tipo);
    if (t.indexOf("adiantamento") === 0) return 1;
    if (t.indexOf("entrada") >= 0) return 1;
    return -1;
  },

  classe(tipo) {
    const t = this.fold(tipo);
    if (t.indexOf("adiantamento") === 0) return "adiantado";
    if (t.indexOf("abatimento") === 0) return "abatido";
    if (t.indexOf("realoca") === 0) return "realocado";
    return "outros";
  },

  /** Linhas do Excel (arrays) → { aPartirDe, geradoEm, totalRelatorio, docs, avisos }. */
  interpretar(linhas) {
    const out = { aPartirDe: "", geradoEm: "", totalRelatorio: null, docs: [], avisos: [], titulo: "" };
    let col = { data: 0, venc: 1, doc: 3, tipo: 5, valor: 6, saldo: 7, obs: 9 };
    let empresa = { id: "", nome: "" };
    let credor = { id: "", nome: "" };
    let atual = null;
    const totaisCredor = [];
    const totaisEmpresa = [];
    const valores = (r) => (r || []).map((c, i) => ({ c, i })).filter((x) => x.c != null && String(x.c).trim() !== "");
    const idNome = (s) => {
      const m = String(s || "").match(/^\s*(\d+)\s*-\s*(.+)$/);
      return m ? { id: m[1], nome: m[2].trim() } : { id: "", nome: String(s || "").trim() };
    };
    const fechar = () => { atual = null; };

    (linhas || []).forEach((r) => {
      const v = valores(r);
      if (!v.length) return;
      const primeiro = String(v[0].c).trim();
      const rot = this.fold(primeiro);
      const resto = v.slice(1).map((x) => x.c);

      if (/saldo de adiantamento vinculado/.test(rot)) { out.titulo = primeiro; return; }
      if (rot.indexOf("movimentacoes a partir de") === 0) { out.aPartirDe = this.dataIso(resto[0]); return; }
      if (rot === "empresa") { empresa = idNome(resto[0]); fechar(); return; }
      if (rot === "credor") { credor = idNome(resto[0]); fechar(); return; }
      if (rot === "documento vinculado") {
        const dv = this.documentoVinculado(resto[0]);
        atual = {
          chave: [empresa.id, credor.id, dv.tipo, dv.numero].join("|"),
          empresaId: empresa.id, empresa: empresa.nome,
          credorId: credor.id, credor: credor.nome,
          tipo: dv.tipo, numero: dv.numero, rotulo: dv.rotulo, original: String(resto[0] == null ? "" : resto[0]).trim(),
          movimentos: []
        };
        out.docs.push(atual);
        return;
      }
      if (rot === "data") {
        const novo = {};
        v.forEach((x) => {
          const k = this.fold(x.c);
          if (k === "data") novo.data = x.i;
          else if (k.indexOf("vencto") === 0 || k.indexOf("vencimento") === 0) novo.venc = x.i;
          else if (k === "documento") novo.doc = x.i;
          else if (k.indexOf("tipo") === 0) novo.tipo = x.i;
          else if (k.indexOf("vl") === 0 || k.indexOf("valor") === 0) novo.valor = x.i;
          else if (k === "saldo") novo.saldo = x.i;
          else if (k.indexOf("observ") === 0) novo.obs = x.i;
        });
        col = Object.assign({}, col, novo);
        return;
      }
      if (rot.indexOf("saldo de adiantamento do credor") === 0) {
        const n = resto.map((x) => this.num(x)).filter((x) => Number.isFinite(x)).pop();
        totaisCredor.push({ credorId: credor.id, empresaId: empresa.id, credor: credor.nome, valor: n });
        fechar();
        return;
      }
      if (rot.indexOf("total de adiantamentos") === 0) {
        const n = resto.map((x) => this.num(x)).filter((x) => Number.isFinite(x)).pop();
        // Com várias empresas, o Sienge traz um "Total de adiantamentos" no fim de cada empresa.
        if (Number.isFinite(n)) {
          totaisEmpresa.push({ empresaId: empresa && empresa.id, valor: n });
          out.totalRelatorio = (out.totalRelatorio || 0) + n;
        }
        return;
      }
      // Rodapé: "08/12/2026 - 10:49:04"
      const rod = primeiro.match(/^(\d{2})\/(\d{2})\/(\d{4})\s*-\s*(\d{2}):(\d{2})/);
      if (rod && v.length === 1) {
        out.geradoEm = rod[3] + "-" + rod[2] + "-" + rod[1] + "T" + rod[4] + ":" + rod[5];
        return;
      }
      const data = this.dataIso(r[col.data]);
      if (data && atual) {
        const valor = this.num(r[col.valor]);
        const saldo = this.num(r[col.saldo]);
        const tipo = String(r[col.tipo] == null ? "" : r[col.tipo]).trim();
        atual.movimentos.push({
          data,
          venc: this.dataIso(r[col.venc]),
          documento: String(r[col.doc] == null ? "" : r[col.doc]).replace(/\s+/g, " ").trim(),
          tipo,
          valor: Number.isFinite(valor) ? valor : 0,
          saldo: Number.isFinite(saldo) ? saldo : null,
          obs: String(r[col.obs] == null ? "" : r[col.obs]).trim()
        });
      }
    });

    out.docs = out.docs.filter((d) => d.movimentos.length);
    out.docs.forEach((d) => this.calcular(d, out.aPartirDe));

    // Conferência com os totais do próprio relatório.
    totaisCredor.forEach((t) => {
      if (!Number.isFinite(t.valor)) return;
      const soma = out.docs.filter((d) => d.credorId === t.credorId && d.empresaId === t.empresaId).reduce((a, d) => a + d.saldo, 0);
      if (Math.abs(soma - t.valor) > 0.01) {
        out.avisos.push("O saldo de " + t.credor + " no relatório é " + this.moeda(t.valor) + ", mas a soma dos pedidos/contratos deu " + this.moeda(soma) + ".");
      }
    });
    totaisEmpresa.forEach((t) => {
      const soma = out.docs.filter((d) => d.empresaId === t.empresaId).reduce((a, d) => a + d.saldo, 0);
      if (Math.abs(soma - t.valor) > 0.01) {
        out.avisos.push("O total da empresa " + t.empresaId + " no relatório é " + this.moeda(t.valor) + ", mas a soma lida deu " + this.moeda(soma) + ".");
      }
    });
    return out;
  },

  /** Totais, saldo, saldo inicial e "aberto desde" de um pedido/contrato. */
  calcular(d, aPartirDe) {
    const movs = d.movimentos;
    const p = movs[0];
    const s1 = p.saldo != null ? p.saldo : 0;
    d.saldoInicial = Math.round((s1 - this.sinal(p.tipo) * p.valor) * 100) / 100;
    if (Math.abs(d.saldoInicial) < 0.005) d.saldoInicial = 0;
    d.adiantado = 0; d.abatido = 0; d.realocado = 0; d.outros = 0;
    movs.forEach((m) => { d[this.classe(m.tipo)] += m.valor; });
    const ult = movs[movs.length - 1];
    d.saldo = ult.saldo != null ? ult.saldo : d.saldoInicial + movs.reduce((a, m) => a + this.sinal(m.tipo) * m.valor, 0);
    d.saldo = Math.round(d.saldo * 100) / 100;
    d.ultimoMov = ult.data;
    d.ultimoAdto = movs.filter((m) => this.sinal(m.tipo) > 0).map((m) => m.data).pop() || "";
    d.cartao = movs.some((m) => /cart[aã]o|clara|midia digital|mídia digital/i.test(m.obs));

    // Os abatimentos e realocações consomem primeiro os adiantamentos mais antigos.
    const fila = [];
    if (d.saldoInicial > 0) fila.push({ data: aPartirDe || p.data, resto: d.saldoInicial, antes: true });
    movs.forEach((m) => {
      if (this.sinal(m.tipo) > 0) { fila.push({ data: m.data, resto: m.valor }); return; }
      let falta = m.valor;
      while (falta > 0.005 && fila.length) {
        const f = fila[0];
        const usa = Math.min(f.resto, falta);
        f.resto -= usa;
        falta -= usa;
        if (f.resto <= 0.005) fila.shift();
      }
    });
    const mais = fila.find((f) => f.resto > 0.005);
    d.abertoDesde = d.saldo > 0.005 && mais ? mais.data : "";
    d.abertoAntes = !!(mais && mais.antes && d.saldo > 0.005);
  },

  /* ---------- banco ---------- */
  async carregar() {
    const s = this.state;
    s.carregando = true;
    this.render();
    try {
      let dados = null;
      if (window.DadosNucleo && typeof DadosNucleo.lerConfig === "function") {
        const snap = await DadosNucleo.lerConfig(this.DOC[1], this.DOC[0]);
        dados = snap && snap.exists && snap.exists() ? snap.data() : null;
      }
      // Pedido aparece como "PPC 29261" (pedido da Dani, 10/12/2026); relatórios gravados antes diziam "Pedido".
      if (dados && Array.isArray(dados.docs)) dados.docs.forEach((x) => { if (x.tipo === "Pedido") x.rotulo = "PPC " + x.numero; });
      s.dados = dados && Array.isArray(dados.docs) ? dados : null;
      s.carregado = true;
    } catch (e) {
      s.erro = "Não consegui ler o último relatório importado. " + ((e && e.message) || "");
    }
    s.carregando = false;
    this.render();
    if (window.AdiantamentosAviso) AdiantamentosAviso.atualizarCache(this.state.dados);
    if (s.dados && !this.ehMkt()) {
      // Lista de departamentos para a escolha manual; e refaz os achados pelo critério antigo (título ADTO).
      this.catalogoDepartamentos().then(() => this.render());
      const semCc = (x) => (x.tipo === "Pedido" || x.tipo === "Contrato") && (!x.ccBuscadoEm || !x.pgBuscadoEm);
      if (s.dados.docs.some((x) => semCc(x) || (!x.depManual && !x.depBuscadoEm) || (!x.depManual && (x.depOrigem === "ADTO" || x.depOrigem === "previsão" || (x.departamento && !x.depOrigem))))) {
        this.buscarDepartamentos(false);
      }
    }
  },

  async gravar() {
    const d = this.state.dados;
    if (!d) return;
    if (!window.DadosNucleo || typeof DadosNucleo.gravarConfig !== "function") throw new Error("Banco indisponível. Recarregue a página.");
    await DadosNucleo.gravarConfig(this.DOC[1], d, {}, this.DOC[0]);
    if (window.AdiantamentosAviso) AdiantamentosAviso.atualizarCache(d);
  },

  /* ---------- importação ---------- */
  escolherArquivo() {
    const inp = document.getElementById("adto-arquivo");
    if (inp) { inp.value = ""; inp.click(); }
  },

  async importar(file) {
    const s = this.state;
    if (!file) return;
    s.erro = ""; s.aviso = "";
    if (!window.XLSX) { s.erro = "A leitura de Excel não carregou. Recarregue a página."; this.render(); return; }
    let lido;
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const linhas = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: false });
      lido = this.interpretar(linhas);
    } catch (e) {
      s.erro = "Não consegui ler a planilha. " + ((e && e.message) || "");
      this.render();
      return;
    }
    if (!lido.docs.length) {
      s.erro = "Não achei movimentos nesta planilha. Use o relatório \"Saldo de adiantamento vinculado do credor - Analítico\" do Sienge, exportado em Excel.";
      this.render();
      return;
    }
    // Guarda o saldo da importação anterior e reaproveita os departamentos já achados.
    const ant = s.dados;
    const anterior = {};
    const deps = {};
    if (ant && Array.isArray(ant.docs)) {
      ant.docs.forEach((d) => {
        anterior[d.chave] = d.saldo;
        if (d.departamento || d.depManual) deps[d.chave] = { departamento: d.departamento, titulos: d.titulos || [], depOrigem: d.depOrigem || "", depTodos: d.depTodos || [], depManual: d.depManual || "" };
        if (d.ccBuscadoEm) deps[d.chave] = Object.assign(deps[d.chave] || {}, { centroCusto: d.centroCusto || "", ccBuscadoEm: d.ccBuscadoEm });
        if (d.pgBuscadoEm) deps[d.chave] = Object.assign(deps[d.chave] || {}, { adtoTitulos: d.adtoTitulos || [], pgBuscadoEm: d.pgBuscadoEm });
      });
    }
    lido.docs.forEach((d) => {
      if (deps[d.chave]) Object.assign(d, deps[d.chave]);
    });
    s.dados = {
      arquivo: file.name,
      importadoEm: new Date().toISOString(),
      importadoDia: this.hoje(),
      importadoPor: this.usuarioNome(),
      aPartirDe: lido.aPartirDe,
      geradoEm: lido.geradoEm,
      totalRelatorio: lido.totalRelatorio,
      avisos: lido.avisos,
      docs: lido.docs,
      anterior: ant ? anterior : null,
      anteriorEm: ant ? (ant.geradoEm || ant.importadoEm || "") : ""
    };
    s.abertos = {};
    this.render();
    try {
      await this.gravar();
      s.aviso = "Relatório importado: " + lido.docs.length + " pedido(s)/contrato(s).";
    } catch (e) {
      s.erro = "Li a planilha, mas não consegui gravar no banco. " + ((e && e.message) || "");
    }
    this.render();
    this.buscarDepartamentos(false);
  },

  /* ---------- departamentos pelo título no Sienge ---------- */
  async catalogoDepartamentos() {
    if (this._catDep) return this._catDep;
    try {
      const lista = window.SiengeApiService && typeof SiengeApiService.getDepartments === "function" ? await SiengeApiService.getDepartments() : [];
      this._catDep = new Map((lista || []).map((x) => [String(x.id), x.name]));
    } catch (e) {
      this._catDep = new Map();
    }
    return this._catDep;
  },

  nomesDepartamento(lista, catalogo) {
    const out = [];
    (Array.isArray(lista) ? lista : []).forEach((dep) => {
      if (!dep || typeof dep !== "object") return;
      const id = dep.departmentId != null ? dep.departmentId : (dep.departamentId != null ? dep.departamentId : dep.id);
      let nome = String(dep.departmentName || dep.departamentName || dep.name || dep.description || "").trim();
      if (!nome && id != null && catalogo) nome = catalogo.get(String(id)) || "";
      const rot = nome || (id != null ? "Depto " + id : "");
      if (rot && out.indexOf(rot) < 0) out.push(rot);
    });
    return out;
  },

  /**
   * O usuário da integração não tem acesso a GET /bills nem a /bills/{id}/departments-cost (403).
   * O outcome (bulk-data), o mesmo da tela Follow-up de previsões, traz departamentsCosts de cada título.
   * Lê mês a mês, do mais recente para trás, e para quando todos os pedidos/contratos foram achados.
   */
  async outcomeMes(ini, fim, prof) {
    const q = "/bulk-data/v1/outcome?startDate=" + ini + "&endDate=" + fim
      + "&selectionType=I&correctionIndexerId=0&correctionDate=2023-01-01&withAuthorizations=false";
    try {
      const r = await window.siengeFetchWithRetry(q, 2);
      return (r && r.data) || (Array.isArray(r) ? r : []);
    } catch (e) {
      const grande = Number(e && e.status) === 507 || /\b507\b/.test(String((e && e.message) || ""));
      if (!grande || (prof || 0) > 4 || ini >= fim) throw e;
      const meio = this.isoShift(ini, Math.floor((new Date(fim + "T12:00:00") - new Date(ini + "T12:00:00")) / 172800000));
      const a = await this.outcomeMes(ini, meio, (prof || 0) + 1);
      const b = await this.outcomeMes(this.isoShift(meio, 1), fim, (prof || 0) + 1);
      return a.concat(b);
    }
  },

  numerosDoDocumento(s) {
    return (String(s || "").match(/\d+/g) || []).map((n) => String(Number(n)));
  },

  /**
   * Regra (Dani, 08/12/2026): vale o departamento que emitiu o pedido ou o contrato, não o do título ADTO.
   *  - Pedido: departamentId do próprio pedido (GET /purchase-orders/{id}).
   *  - Contrato: a API não traz departamento. Usa o modelo do contrato quando o nome é um departamento
   *    (ex.: modelo "Marketing"); senão, o departamento que mais aparece nos títulos do contrato
   *    (ADTO e previsão PCT, no outcome). Quem confere pode escolher outro, e a escolha fica gravada.
   */
  async departamentoDoPedido(doc, catalogo) {
    const r = await window.siengeFetchWithRetry("/purchase-orders/" + encodeURIComponent(doc.numero), 2);
    const id = r && (r.departamentId != null ? r.departamentId : r.departmentId);
    if (id == null || id === "") return "";
    return catalogo.get(String(id)) || "Depto " + id;
  },

  /** Nome do centro de custo: cadastro guardado no Integra; se não tiver, GET /cost-centers/{id}. */
  async nomeCentroCusto(id) {
    const k = String(id || "");
    if (!k) return "";
    this._ccNomes = this._ccNomes || {};
    if (k in this._ccNomes) return this._ccNomes[k];
    let nome = "";
    try {
      const lista = JSON.parse(localStorage.getItem("crm_cost_centers_data") || "[]");
      const hit = Array.isArray(lista) && lista.find((c) => c && String(c.id) === k);
      if (hit) nome = String(hit.name || "").trim();
    } catch (e) { /* cadastro local ilegível: busca no Sienge */ }
    if (!nome) {
      try { const cc = await window.siengeFetchWithRetry("/cost-centers/" + encodeURIComponent(k), 2); nome = String((cc && cc.name) || "").trim(); } catch (e) { nome = ""; }
    }
    this._ccNomes[k] = nome;
    return nome;
  },

  /** "14201 - NOME" de cada centro de custo, sem repetir. */
  async textoCentrosCusto(ids) {
    const unicos = [...new Set(ids.map((x) => String(x == null ? "" : x)).filter(Boolean))];
    const partes = [];
    for (const id of unicos) { const nome = await this.nomeCentroCusto(id); partes.push(nome ? id + " - " + nome : id); }
    return partes.join(" · ");
  },

  /**
   * Centro de custo do pedido (costCenterId do pedido). Contrato: as consultas de contrato que trariam
   * as obras dão 403 para o usuário da integração, então o centro de custo vem dos títulos do contrato
   * (outcome, em departamentosPelosTitulos), o mesmo que aparece no Fluxo de caixa (DFC).
   */
  async centroCustoDoDoc(doc) {
    if (doc.tipo === "Pedido") {
      const r = await window.siengeFetchWithRetry("/purchase-orders/" + encodeURIComponent(doc.numero), 2);
      return this.textoCentrosCusto([r && r.costCenterId]);
    }
    return "";
  },

  /** Formas de pagamento das parcelas do título (GET /bills/{id}/installments → paymentType). */
  async formasDePagamento(billId) {
    this._formasPg = this._formasPg || {};
    if (this._formasPg[billId]) return this._formasPg[billId];
    const r = await window.siengeFetchWithRetry("/bills/" + encodeURIComponent(billId) + "/installments", 2);
    const lista = (r && r.results) || (Array.isArray(r) ? r : []);
    const formas = [...new Set(lista.map((p) => String((p && p.paymentType) || "").trim()).filter(Boolean))];
    this._formasPg[billId] = formas;
    return formas;
  },

  /** Título ADTO de um movimento de adiantamento: mesmo valor, sem repetir título. */
  titulosDosMovimentos(d) {
    const livres = (d.adtoTitulos || []).slice();
    const mapa = new Map();
    d.movimentos.forEach((m, i) => {
      if (this.classe(m.tipo) !== "adiantado") return;
      const k = livres.findIndex((t) => Math.abs(t.valor - m.valor) < 0.01);
      if (k >= 0) { mapa.set(i, livres[k]); livres.splice(k, 1); }
    });
    return mapa;
  },

  pagoNoCartao(d) {
    return (d.adtoTitulos || []).some((t) => (t.formas || []).some((f) => /cart[aã]o/i.test(f)));
  },

  async departamentoDoContrato(doc, catalogo) {
    const r = await window.siengeFetchWithRetry("/supply-contracts?documentId=CT&contractNumber=" + encodeURIComponent(doc.numero), 2);
    let lista = (r && r.results) || (r && r.contractNumber != null ? [r] : []);
    lista = lista.filter((c) => !doc.credorId || String(c.supplierId) === String(doc.credorId));
    const mesma = lista.filter((c) => String(c.companyId) === String(doc.empresaId));
    const c = (mesma.length ? mesma : lista)[0];
    const modelo = c && c.contractTemplateName ? this.fold(c.contractTemplateName) : "";
    if (!modelo) return "";
    for (const nome of catalogo.values()) if (this.fold(nome) === modelo) return nome;
    return "";
  },

  /** Departamento mais frequente nos títulos (ADTO e previsões) do pedido/contrato; empate vai pelo valor. */
  async departamentosPelosTitulos(docs, catalogo) {
    const s = this.state;
    const achados = {};
    const porCredor = new Map();
    docs.forEach((x) => {
      if (!porCredor.has(x.credorId)) porCredor.set(x.credorId, []);
      porCredor.get(x.credorId).push(x);
    });
    const datas = [];
    docs.forEach((x) => x.movimentos.forEach((m) => { if (this.sinal(m.tipo) > 0) datas.push(m.data); }));
    const primeiro = datas.length ? datas.sort()[0] : ((s.dados && s.dados.aPartirDe) || this.isoShift(this.hoje(), -365));
    const limite = this.isoShift(primeiro, -45);
    let fim = this.hoje();
    let falha = "";
    while (fim >= limite) {
      const ini = fim.slice(0, 8) + "01" < limite ? limite : fim.slice(0, 8) + "01";
      s.dep.progresso = "Buscando departamentos no Sienge… " + this.dataBr(ini).slice(3) + " (desde " + this.dataBr(limite).slice(3) + ")";
      this.pintarProgresso();
      let lista = [];
      try { lista = await this.outcomeMes(ini, fim, 0); } catch (e) { falha = (e && e.message) || "falha"; }
      const vistos = new Set();
      lista.forEach((b) => {
        const alvo = porCredor.get(String(b.creditorId));
        if (!alvo || vistos.has(b.billId)) return;
        const tipo = String(b.documentIdentificationId || "").trim().toUpperCase();
        if (["ADTO", "PPC", "PCT", "PCC", "PC", "CT"].indexOf(tipo) < 0) return;
        vistos.add(b.billId);
        const nums = this.numerosDoDocumento(b.documentNumber);
        alvo.forEach((doc) => {
          if (nums.indexOf(doc.numero) < 0) return;
          const a = achados[doc.chave] = achados[doc.chave] || { deps: {}, ccs: {}, titulos: new Set(), adtos: {} };
          a.titulos.add(String(b.billId));
          if (tipo === "ADTO") a.adtos[String(b.billId)] = { billId: String(b.billId), documento: String(b.documentNumber || "").trim(), valor: Number(b.originalAmount) || 0, emissao: b.issueDate || "" };
          (b.paymentsCategories || []).forEach((c) => {
            if (!c || c.costCenterId == null || c.costCenterId === "") return;
            const id = String(c.costCenterId);
            const x = a.ccs[id] = a.ccs[id] || { nome: String(c.costCenterName || "").trim(), qtd: 0 };
            x.qtd += 1;
          });
          this.nomesDepartamento(b.departamentsCosts || b.departamentsCost, catalogo).forEach((n) => {
            const x = a.deps[n] = a.deps[n] || { qtd: 0, valor: 0 };
            x.qtd += 1;
            x.valor += Number(b.originalAmount) || 0;
          });
        });
      });
      fim = this.isoShift(ini, -1);
    }
    const out = {};
    Object.keys(achados).forEach((k) => {
      const a = achados[k];
      const ordem = Object.keys(a.deps).sort((x, y) => (a.deps[y].qtd - a.deps[x].qtd) || (a.deps[y].valor - a.deps[x].valor));
      const ccs = Object.keys(a.ccs).sort((x, y) => (a.ccs[y].qtd - a.ccs[x].qtd) || x.localeCompare(y));
      out[k] = { departamento: ordem[0] || "", todos: ordem, titulos: [...a.titulos], adtos: Object.values(a.adtos),
        centroCusto: ccs.map((id) => (a.ccs[id].nome ? id + " - " + a.ccs[id].nome : id)).join(" · ") };
    });
    return { porDoc: out, falha };
  },

  async buscarDepartamentos(todos) {
    const s = this.state;
    const d = s.dados;
    if (!d || s.dep.buscando) return;
    if (typeof window.siengeFetchWithRetry !== "function") {
      s.erro = "A consulta ao Sienge não está disponível. Recarregue a página.";
      this.render();
      return;
    }
    // Quem foi achado pelo título ADTO no critério antigo é buscado de novo.
    const alvo = d.docs.filter((x) => !x.depManual && (todos || !x.departamento || !x.depOrigem || x.depOrigem === "ADTO" || x.depOrigem === "previsão"));
    // Centro de custo: buscado uma vez por pedido/contrato (de novo só no Atualizar).
    const alvoCc = d.docs.filter((x) => (x.tipo === "Pedido" || x.tipo === "Contrato") && (todos || !x.ccBuscadoEm));
    // Forma de pagamento dos títulos ADTO (cartão de crédito etc.): uma vez por pedido/contrato.
    const alvoPg = d.docs.filter((x) => (x.tipo === "Pedido" || x.tipo === "Contrato") && (todos || !x.pgBuscadoEm));
    if (!alvo.length && !alvoCc.length && !alvoPg.length) return;
    s.dep.buscando = true;
    s.erro = "";
    this.render();
    const catalogo = await this.catalogoDepartamentos();
    const resto = [];
    let n = 0;
    for (const doc of alvo) {
      n += 1;
      s.dep.progresso = "Buscando departamentos no Sienge… " + doc.rotulo + " (" + n + " de " + alvo.length + ")";
      this.pintarProgresso();
      let dep = "";
      try {
        dep = doc.tipo === "Pedido" ? await this.departamentoDoPedido(doc, catalogo)
          : doc.tipo === "Contrato" ? await this.departamentoDoContrato(doc, catalogo) : "";
      } catch (e) { dep = ""; }
      if (dep) {
        doc.departamento = dep;
        doc.depOrigem = doc.tipo === "Pedido" ? "pedido" : "contrato";
        doc.depTodos = [];
        doc.depBuscadoEm = new Date().toISOString();
      } else {
        resto.push(doc);
      }
    }
    n = 0;
    const ccResto = [];
    for (const doc of alvoCc) {
      n += 1;
      if (doc.tipo !== "Pedido") { ccResto.push(doc); continue; }
      s.dep.progresso = "Buscando centros de custo no Sienge… " + doc.rotulo + " (" + n + " de " + alvoCc.length + ")";
      this.pintarProgresso();
      try {
        doc.centroCusto = await this.centroCustoDoDoc(doc);
        if (doc.centroCusto) doc.ccBuscadoEm = new Date().toISOString();
        else ccResto.push(doc);
      } catch (e) { ccResto.push(doc); }
    }
    let falha = "";
    const varrer = [...new Set(resto.concat(ccResto, alvoPg))];
    if (varrer.length) {
      const r = await this.departamentosPelosTitulos(varrer, catalogo);
      falha = r.falha;
      ccResto.forEach((doc) => {
        const a = r.porDoc[doc.chave];
        doc.centroCusto = (a && a.centroCusto) || "";
        if (!falha || doc.centroCusto) doc.ccBuscadoEm = new Date().toISOString();
      });
      n = 0;
      for (const doc of alvoPg) {
        n += 1;
        s.dep.progresso = "Buscando a forma de pagamento dos adiantamentos… " + doc.rotulo + " (" + n + " de " + alvoPg.length + ")";
        this.pintarProgresso();
        const a = r.porDoc[doc.chave];
        const titulos = (a && a.adtos) || [];
        let erro = false;
        for (const t of titulos) {
          try { t.formas = await this.formasDePagamento(t.billId); } catch (e) { t.formas = []; erro = true; }
        }
        doc.adtoTitulos = titulos;
        if (!erro && (!falha || titulos.length)) doc.pgBuscadoEm = new Date().toISOString();
      }
      resto.forEach((doc) => {
        const a = r.porDoc[doc.chave];
        doc.departamento = a ? a.departamento : "";
        doc.depTodos = a ? a.todos : [];
        doc.titulos = a ? a.titulos : [];
        doc.depOrigem = a && a.departamento ? "titulos" : "";
        // Se a leitura do Sienge falhou e nada foi achado, tenta de novo na próxima abertura.
        if (!falha || doc.departamento) doc.depBuscadoEm = new Date().toISOString();
      });
    }
    s.dep.buscando = false;
    s.dep.progresso = "";
    if (falha) s.erro = "Parte da busca no Sienge falhou (" + falha + "). Abra a tela de novo mais tarde para tentar outra vez.";
    try { await this.gravar(); } catch (e) { s.erro = "Achei os departamentos, mas não consegui gravar. " + ((e && e.message) || ""); }
    this.render();
  },

  /** Escolha manual do departamento (fica gravada e vale nas próximas importações). */
  async escolherDepartamento(chave, nome) {
    const d = this.state.dados;
    const doc = d && d.docs.find((x) => x.chave === chave);
    if (!doc) return;
    doc.depManual = nome || "";
    if (nome) doc.departamento = nome;
    else { doc.departamento = ""; doc.depOrigem = ""; }
    this.render();
    try { await this.gravar(); } catch (e) { this.state.erro = "Não consegui gravar a escolha. " + ((e && e.message) || ""); this.render(); }
    if (!nome) this.buscarDepartamentos(false);
  },

  /**
   * A escolha manual só aparece quando há dúvida: departamento não achado, ou contrato sem modelo com nome
   * de departamento cujos títulos estão em departamentos diferentes. Se já foi escolhido, continua
   * aparecendo para poder voltar ao automático. Pedido e contrato resolvidos pelo Sienge não mostram.
   */
  temConflito(d) {
    if (d.depManual) return true;
    if (!d.departamento) return !!d.depBuscadoEm;
    return d.depOrigem === "titulos" && Array.isArray(d.depTodos) && d.depTodos.length > 1;
  },

  origemTexto(d) {
    if (d.depManual) return "escolhido manualmente";
    if (d.depOrigem === "pedido") return "do pedido de compra no Sienge";
    if (d.depOrigem === "contrato") return "do modelo do contrato no Sienge";
    if (d.depOrigem === "titulos") return "o que mais aparece nos títulos do contrato" + (d.depTodos && d.depTodos.length > 1 ? " (também aparece: " + d.depTodos.slice(1).join(", ") + ")" : "");
    return "";
  },

  pintarProgresso() {
    const el = document.getElementById("adto-progresso");
    if (el) el.textContent = this.state.dep.progresso;
    else this.render();
  },

  /* ---------- filtros e tela ---------- */
  /**
   * Abre a tela no modo do Financeiro ("fin") ou em Marketing › Adiantamento ("mkt").
   * No Marketing é só consulta: só o departamento Marketing, sem importar relatório, sem filtro de departamento
   * e sem trocar departamento (pedido da Dani, 18/12/2026).
   */
  abrir(modo) {
    const novo = modo === "mkt" ? "mkt" : "fin";
    if (this.modo !== novo) {
      const antigo = document.getElementById(this.ROOT);
      if (antigo) antigo.innerHTML = "";
      this.modo = novo;
      this.ROOT = novo === "mkt" ? "mkt-adiantamentos-root" : "adiantamentos-root";
      if (this.state) { const s = this.state; s.busca = ""; s.empresa = "TODAS"; s.departamento = "TODOS"; s.centros = []; s.ccAberto = false; s.ccBusca = ""; s.ordem = null; s.aberto = null; s.erro = ""; s.aviso = ""; }
    }
    this.init();
  },

  ehMkt() { return this.modo === "mkt"; },

  /** Pedidos/contratos que a tela pode mostrar: no Marketing, só os do departamento Marketing. */
  docsBase() {
    const docs = (this.state && this.state.dados && this.state.dados.docs) || [];
    return this.ehMkt() ? docs.filter((d) => this.fold(d.departamento || "").indexOf("marketing") >= 0) : docs;
  },

  init() {
    if (!this.state) this.state = this.novo();
    if (!this.state.carregado && !this.state.carregando) this.carregar();
    else this.render();
  },

  /** Centros de custo do pedido/contrato, um por item ("14201 - NOME"); sem nenhum = "Sem centro de custo". */
  ccsDoDoc(d) {
    const lista = String((d && d.centroCusto) || "").split(" · ").map((x) => x.trim()).filter(Boolean);
    return lista.length ? lista : ["Sem centro de custo"];
  },

  set(k, v) {
    this.state[k] = v;
    this.render();
  },

  /** Limpa busca, empresa, departamento, centro de custo e ordenação. */
  limparFiltros() {
    const s = this.state;
    s.busca = ""; s.empresa = "TODAS"; s.departamento = "TODOS"; s.centros = []; s.ccAberto = false; s.ccBusca = ""; s.ordem = null;
    this.render();
  },

  /** Seta do cabeçalho "Último abatimento": mais antigo primeiro → mais recente primeiro → sem ordenação. */
  alternarOrdem() {
    const o = this.state.ordem;
    this.state.ordem = !o ? { campo: "abat", dir: 1 } : (o.dir > 0 ? { campo: "abat", dir: -1 } : null);
    this.render();
  },

  /** Compara pelo último abatimento; "sem abatimento" fica sempre no fim. */
  compararAbat(a, b, dir) {
    const x = this.ultimoAbatimento(a), y = this.ultimoAbatimento(b);
    if (!x && !y) return 0;
    if (!x) return 1;
    if (!y) return -1;
    return x.localeCompare(y) * dir;
  },

  alternar(chave) {
    const a = this.state.abertos;
    if (a[chave]) delete a[chave]; else a[chave] = true;
    this.render();
  },

  visiveis() {
    const s = this.state;
    if (!s.dados) return [];
    const q = this.fold(s.busca);
    return this.docsBase().filter((d) => {
      if (Math.abs(d.saldo) < 0.005) return false;
      if (s.empresa !== "TODAS" && d.empresaId !== s.empresa) return false;
      if (s.departamento !== "TODOS" && (d.departamento || "Sem departamento") !== s.departamento) return false;
      if (s.centros && s.centros.length && !this.ccsDoDoc(d).some((c) => s.centros.indexOf(c) >= 0)) return false;
      if (q) {
        const blob = this.fold([d.credorId, d.credor, d.rotulo, d.original, d.departamento, d.centroCusto, d.movimentos.map((m) => m.documento + " " + this.obsTexto(m)).join(" ")].join(" "));
        if (blob.indexOf(q) < 0) return false;
      }
      return true;
    });
  },

  /** Primeiro centro de custo; quando o pedido/contrato é rateado, a lista completa aparece ao passar o mouse. */
  ccCelula(d) {
    const lista = String(d.centroCusto || "").split(" · ").map((x) => x.trim()).filter(Boolean);
    if (!lista.length) return "";
    return `<span class="adto-cc-txt">${this.esc(lista[0])}</span>`;
  },

  /** Observação do movimento; realocação sempre leva "Realocação de saldo para baixa manual" (pedido da Dani, 10/12/2026). */
  obsTexto(m) {
    const obs = String((m && m.obs) || "").trim();
    if (this.classe(m && m.tipo) !== "realocado") return obs;
    const fixo = "Realocação de saldo para baixa manual";
    return obs && obs.indexOf(fixo) < 0 ? fixo + " · " + obs : (obs || fixo);
  },

  /** Data do último abatimento do pedido/contrato (pedido da Dani, 10/12/2026). */
  ultimoAbatimento(d) {
    return (d.movimentos || []).filter((m) => this.classe(m.tipo) === "abatido" && m.data).map((m) => m.data).sort().pop() || "";
  },

  /** Base da contagem de dias: último abatimento; sem abatimento, o adiantamento mais antigo em aberto. */
  baseDias(d) {
    return this.ultimoAbatimento(d) || d.abertoDesde || "";
  },

  resumo(lista) {
    const abertos = lista.filter((d) => d.saldo > 0.005);
    const velhos = abertos.filter((d) => (this.dias(this.baseDias(d)) || 0) > 60);
    return {
      saldo: abertos.reduce((a, d) => a + d.saldo, 0),
      credores: new Set(abertos.map((d) => d.empresaId + "|" + d.credorId)).size,
      docs: abertos.length,
      velhosQtd: velhos.length,
      velhosValor: velhos.reduce((a, d) => a + d.saldo, 0)
    };
  },

  variacao(d) {
    const ant = this.state.dados && this.state.dados.anterior;
    if (!ant) return "";
    if (!(d.chave in ant)) return `<span class="adto-novo">novo</span>`;
    const dif = Math.round((d.saldo - ant[d.chave]) * 100) / 100;
    if (Math.abs(dif) < 0.005) return `<span class="adto-cinza">sem mudança</span>`;
    return `<span class="${dif > 0 ? "adto-sobe" : "adto-desce"}">${dif > 0 ? "+" : "−"}${this.esc(this.moeda(Math.abs(dif)))}</span>`;
  },

  linhaDoc(d) {
    const aberto = !!this.state.abertos[d.chave];
    const ultAbat = this.ultimoAbatimento(d);
    const base = this.baseDias(d);
    const dias = d.saldo > 0.005 ? this.dias(base) : null;
    const velho = d.saldo > 0.005 && dias != null && dias > 60;
    const desde = ultAbat ? this.dataBr(ultAbat) : `<span class="adto-cinza" title="Nenhuma nota abateu este adiantamento no período do relatório">sem abatimento</span>`;
    const jsChave = this.esc(JSON.stringify(d.chave));
    let html = `<tr class="is-clicavel${velho ? " is-alerta" : ""}" tabindex="0" role="button" onclick='AdiantamentosApp.alternar(${jsChave})' onkeydown='if(event.key==="Enter"||event.key===" "){event.preventDefault();AdiantamentosApp.alternar(${jsChave});}'>
      <td class="is-center"><i data-lucide="${aberto ? "chevron-down" : "chevron-right"}" style="width:13px;height:13px;vertical-align:middle;"></i></td>
      <td title="${this.esc(d.original)}"><strong>${this.esc(d.rotulo)}</strong></td>
      <td title="${this.esc(String(d.centroCusto || "").split(" · ").join("\n"))}">${d.centroCusto ? this.ccCelula(d) : `<span class="adto-cinza">${this.state.dep.buscando && !d.ccBuscadoEm ? "buscando…" : (d.ccBuscadoEm ? "não achado" : "—")}</span>`}</td>
      <td title="${this.esc(d.departamento || "")}">${d.departamento ? this.esc(d.departamento) : `<span class="adto-cinza">${this.state.dep.buscando ? "buscando…" : (d.depBuscadoEm ? "não achado" : "—")}</span>`}</td>
      <td class="is-right adto-val">${this.esc(this.moeda(d.adiantado))}</td>
      <td class="is-right adto-val">${this.esc(this.moeda(d.abatido))}</td>
      <td class="is-right adto-val">${d.realocado ? this.esc(this.moeda(d.realocado)) : "—"}</td>
      <td class="is-right adto-val"><strong>${this.esc(this.moeda(d.saldo))}</strong></td>
      <td class="is-center">${desde}</td>
      <td class="is-center"${!ultAbat && base ? ` title="Sem abatimento: dias desde o adiantamento de ${this.esc(this.dataBr(base))}"` : ""}>${dias != null && base ? dias : "—"}</td>
      <td class="is-center">${this.pagoNoCartao(d) ? `<span class="adto-tag" title="Adiantamento pago no cartão de crédito (forma de pagamento do título no Sienge)">Cartão</span>` : (d.cartao ? `<span class="adto-tag" title="A observação fala de cartão / mídia digital">Cartão</span>` : "")}</td>
    </tr>`;
    if (aberto) {
      const titMov = this.titulosDosMovimentos(d);
      const pgCol = (m, i) => {
        if (this.classe(m.tipo) !== "adiantado") return "—";
        const t = titMov.get(i);
        if (!t) return `<span class="adto-cinza">${d.pgBuscadoEm ? "não achado" : (this.state.dep.buscando ? "buscando…" : "—")}</span>`;
        const f = (t.formas || []).join(" / ") || "não informado";
        return `<span title="Título ${this.esc(t.billId)} no Sienge">${/cart[aã]o/i.test(f) ? `<span class="adto-tag">${this.esc(f)}</span>` : this.esc(f)}</span>`;
      };
      const movs = d.movimentos.map((m, i) => `<tr>
          <td>${this.dataBr(m.data)}</td>
          <td>${m.venc ? this.dataBr(m.venc) : "—"}</td>
          <td>${this.esc(m.documento || "—")}</td>
          <td>${this.esc(m.tipo)}</td>
          <td class="is-right">${this.sinal(m.tipo) > 0 ? "" : "−"}${this.esc(this.moeda(m.valor))}</td>
          <td class="is-right">${m.saldo != null ? this.esc(this.moeda(m.saldo)) : "—"}</td>
          <td>${pgCol(m, i)}</td>
          <td class="adto-obs">${this.esc(this.obsTexto(m))}</td>
        </tr>`).join("");
      html += `<tr class="adto-det"><td></td><td colspan="10">
        ${d.saldoInicial ? `<p class="adto-dica">Saldo vindo de antes de ${this.dataBr(this.state.dados.aPartirDe)}: <strong>${this.esc(this.moeda(d.saldoInicial))}</strong></p>` : ""}
        <table class="cc-table adto-movs">
          <colgroup><col style="width:80px"><col style="width:80px"><col style="width:150px"><col style="width:130px"><col style="width:110px"><col style="width:110px"><col style="width:140px"><col></colgroup>
          <thead><tr><th>Data</th><th>Vencto</th><th>Documento</th><th>Tipo do mov.</th><th class="is-right">Valor</th><th class="is-right">Saldo</th><th>Pagamento</th><th>Observação</th></tr></thead>
          <tbody>${movs}</tbody>
        </table>
        <p class="adto-dica adto-depsel">Departamento: <strong>${this.esc(d.departamento || "não achado")}</strong>${this.origemTexto(d) ? " · " + this.esc(this.origemTexto(d)) : ""}.
          ${this.temConflito(d) && !this.ehMkt() ? `<br><span class="adto-conflito">${d.departamento ? "Os títulos deste contrato estão em departamentos diferentes. Confirme o departamento que emitiu o contrato:" : "Não achei o departamento no Sienge. Escolha o departamento que emitiu:"}</span>
          <select onclick="event.stopPropagation()" onchange='AdiantamentosApp.escolherDepartamento(${jsChave}, this.value)'>
            <option value="">${d.depManual ? "Voltar ao automático" : "Automático"}</option>
            ${[...(this._catDep ? this._catDep.values() : [])].sort((x, y) => x.localeCompare(y, "pt-BR")).map((n) => `<option value="${this.esc(n)}" ${d.depManual === n ? "selected" : ""}>${this.esc(n)}</option>`).join("")}
          </select>` : ""}</p>
        ${d.titulos && d.titulos.length ? `<p class="adto-dica">Título(s) no Sienge: ${d.titulos.map((t) => this.esc(t)).join(", ")}</p>` : ""}
      </td></tr>`;
    }
    return html;
  },

  corpo(lista) {
    if (!lista.length) {
      return `<tr><td colspan="11" style="text-align:center;padding:30px;white-space:normal;">Nenhum adiantamento para exibir.</td></tr>`;
    }
    const grupos = new Map();
    lista.forEach((d) => {
      const k = d.empresaId + "|" + d.credorId;
      if (!grupos.has(k)) grupos.set(k, []);
      grupos.get(k).push(d);
    });
    const ord = this.state.ordem;
    [...grupos.values()].forEach((docs) => docs.sort((a, b) => (ord ? this.compararAbat(a, b, ord.dir) : 0) || b.saldo - a.saldo));
    const ordem = [...grupos.values()].sort((a, b) => (ord ? this.compararAbat(a[0], b[0], ord.dir) : 0)
      || b.reduce((x, d) => x + d.saldo, 0) - a.reduce((x, d) => x + d.saldo, 0));
    let html = "";
    let total = 0;
    ordem.forEach((docs) => {
      const soma = docs.reduce((a, d) => a + d.saldo, 0);
      total += soma;
      const c = docs[0];
      html += `<tr class="adto-grupo"><td></td><td colspan="6" title="${this.esc(c.credor + " · " + c.empresaId + " - " + c.empresa)}"><span class="adto-credor">${this.esc(c.credorId)} - ${this.esc(c.credor)}</span><span class="adto-emp">Empresa ${this.esc(c.empresaId)} - ${this.esc(c.empresa)}</span></td>
        <td class="is-right adto-val">${this.esc(this.moeda(soma))}</td><td colspan="3"></td></tr>`;
      docs.forEach((d) => { html += this.linhaDoc(d); });
    });
    html += `<tr class="adto-total"><td></td><td colspan="6">Total em aberto</td><td class="is-right adto-val">${this.esc(this.moeda(total))}</td><td colspan="3"></td></tr>`;
    return html;
  },

  async exportar() {
    const lista = this.visiveis();
    if (!lista.length) { alert("Não há adiantamentos para exportar."); return; }
    if (!window.XLSX) { alert("A biblioteca de Excel não carregou. Recarregue a página."); return; }
    const linhas = [["Empresa", "Credor", "Pedido/Contrato", "Centro de custo", "Tipo", "Departamento", "Adiantamento", "Abatimento", "Realocação", "Saldo em aberto", "Último abatimento", "Dias", "Último movimento"]];
    lista.forEach((d) => {
      linhas.push([d.empresaId + " - " + d.empresa, d.credorId + " - " + d.credor, d.rotulo, d.centroCusto || "", d.tipo, d.departamento || "",
        d.adiantado, d.abatido, d.realocado, d.saldo, this.ultimoAbatimento(d) ? this.dataBr(this.ultimoAbatimento(d)) : "", d.saldo > 0.005 && this.baseDias(d) ? this.dias(this.baseDias(d)) : "", this.dataBr(d.ultimoMov)]);
    });
    const mov = [["Credor", "Pedido/Contrato", "Data", "Vencto", "Documento", "Tipo do mov.", "Valor", "Saldo", "Observação"]];
    lista.forEach((d) => d.movimentos.forEach((m) => {
      mov.push([d.credorId + " - " + d.credor, d.rotulo, this.dataBr(m.data), m.venc ? this.dataBr(m.venc) : "", m.documento, m.tipo, m.valor, m.saldo, this.obsTexto(m)]);
    }));
    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.aoa_to_sheet(linhas);
    ws1["!cols"] = [{ wch: 36 }, { wch: 40 }, { wch: 16 }, { wch: 34 }, { wch: 10 }, { wch: 28 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 16 }, { wch: 13 }, { wch: 10 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, ws1, "Saldo por pedido-contrato");
    const ws2 = XLSX.utils.aoa_to_sheet(mov);
    ws2["!cols"] = [{ wch: 40 }, { wch: 16 }, { wch: 12 }, { wch: 12 }, { wch: 20 }, { wch: 18 }, { wch: 14 }, { wch: 14 }, { wch: 60 }];
    XLSX.utils.book_append_sheet(wb, ws2, "Movimentos");
    XLSX.writeFile(wb, "adiantamentos_" + this.hoje() + ".xlsx");
  },

  filtrosHtml() {
    const s = this.state;
    const docs = this.docsBase();
    const emp = new Map();
    docs.forEach((d) => emp.set(d.empresaId, d.empresa));
    const empItems = [...emp.entries()].sort((a, b) => Number(a[0]) - Number(b[0])).map(([id, nome]) => ({ id: String(id), label: id + " - " + nome }));
    const deps = [...new Set(docs.map((d) => d.departamento || "Sem departamento"))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    const temSel = window.MlSelectUnico && typeof MlSelectUnico.html === "function";
    const empHtml = temSel
      ? `<div class="adto-f-sel">${MlSelectUnico.html({ id: "adto-emp", label: "Empresa", items: empItems, selectedId: s.empresa, todos: { id: "TODAS", label: "Todas as empresas" }, semId: true, semSeta: true })}</div>`
      : "";
    const depHtml = temSel && !this.ehMkt()
      ? `<div class="adto-f-sel">${MlSelectUnico.html({ id: "adto-dep", label: "Departamento", items: deps.map((x) => ({ id: x, label: x })), selectedId: s.departamento, todos: { id: "TODOS", label: "Todos os departamentos" }, semId: true, semSeta: true })}</div>`
      : "";
    const ccs = [...new Set(docs.reduce((a, d) => a.concat(this.ccsDoDoc(d)), []))]
      .sort((a, b) => (parseInt(a, 10) || Infinity) - (parseInt(b, 10) || Infinity) || a.localeCompare(b, "pt-BR"));
    const ccHtml = window.MlEmpresaFilter
      ? `<span class="adto-th-filtro-box"><span style="white-space:nowrap;">Centro de custo</span>${MlEmpresaFilter.html({
        id: "adto-cc", label: "Centro de custo", items: ccs.map((x) => ({ id: x, label: x })),
        selectedIds: (s.centros || []).filter((x) => ccs.indexOf(x) >= 0), open: !!s.ccAberto, query: s.ccBusca || "",
        emptyMeansAll: true, emptyLabel: "Todos", literalAll: true, extraClass: "adto-th-filtro",
        nouns: { singular: "centro de custo", plural: "centros de custo", none: "Nenhum centro de custo" }
      })}</span>`
      : "Centro de custo";
    return { empHtml, depHtml, ccHtml };
  },

  render() {
    const root = document.getElementById(this.ROOT);
    if (!root) return;
    if (!this.state) this.state = this.novo();
    const s = this.state;
    const d = s.dados;
    const lista = this.visiveis();
    const r = this.resumo(lista);
    const f = this.filtrosHtml();
    // "O total do relatório é…" vinha da conferência antiga (somava todas as empresas contra o total de uma só).
    const avisosLista = d && Array.isArray(d.avisos) ? d.avisos.filter((a) => String(a).indexOf("O total do relatório é") !== 0) : [];
    const avisosRel = avisosLista.length
      ? `<div class="adto-alerta">${avisosLista.map((a) => this.esc(a)).join("<br>")}</div>` : "";
    const desatualizado = d && window.AdiantamentosAviso ? AdiantamentosAviso.motivoHoje(d) : "";
    // Guarda a rolagem da lista para não voltar ao topo ao abrir/fechar um pedido ou mudar um filtro.
    const rolAntes = root.querySelector(".cc-scroll");
    const rolTopo = rolAntes ? rolAntes.scrollTop : 0;
    const rolEsq = rolAntes ? rolAntes.scrollLeft : 0;
    root.innerHTML = `
      <style>
        #adiantamentos-root { padding:16px 18px 28px; }
        #adiantamentos-root .adto-card { background:#fff; border:1px solid #e2e8f0; border-radius:12px; padding:14px 16px; margin-bottom:14px; }
        #adiantamentos-root .adto-bar { display:flex; flex-wrap:wrap; gap:12px; align-items:flex-end; }
        #adiantamentos-root .adto-bar .btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; height:40px; box-sizing:border-box; padding:0 16px; margin:0; line-height:1; white-space:nowrap; }
        #adiantamentos-root .adto-bar .btn svg { width:16px; height:16px; flex-shrink:0; }
        #adiantamentos-root .adto-bar label.adto-lbl { display:block; font-size:0.72rem; font-weight:700; color:#475569; text-transform:uppercase; margin-bottom:4px; }
        #adiantamentos-root .adto-bar input[type="search"] { height:40px; box-sizing:border-box; padding:0 10px; border:1px solid #cbd5e1; border-radius:8px; font:inherit; font-size:0.85rem; min-width:240px; background:#fff; color:#0f172a; }
        #adiantamentos-root .adto-f-sel { flex:0 1 260px; min-width:220px; }
        #adiantamentos-root .adto-f-sel label { display:block; font-size:0.72rem; font-weight:700; color:#475569; text-transform:uppercase; margin:0 0 4px; }
        #adiantamentos-root .adto-th-filtro-box { display:flex; align-items:center; gap:6px; }
        #adiantamentos-root .adto-th-filtro.ml-emp-filter { flex:1 1 auto; min-width:60px; max-width:200px; position:static; }
        #adiantamentos-root .adto-th-filtro .ml-emp-filter-label { display:none; }
        #adiantamentos-root .cc-scroll:has(.adto-th-filtro.is-open) { position:relative; z-index:60; }
        #adiantamentos-root thead:has(.adto-th-filtro.is-open), #adiantamentos-root .adto-th-filtro-th:has(.adto-th-filtro.is-open) { z-index:61 !important; }
        #adiantamentos-root .adto-th-filtro .ml-emp-filter-btn { height:24px; min-height:24px; padding:0 6px; font-size:.72rem; font-weight:500; border:none; border-radius:4px; background:rgba(255,255,255,.92); color:#0f172a; }
        #adiantamentos-root .adto-th-filtro .ml-emp-filter-panel { text-transform:none; font-weight:400; }
        #adiantamentos-root .adto-th-filtro .ml-emp-filter-item span { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
        #adiantamentos-root .adto-th-sort { cursor:pointer; user-select:none; white-space:nowrap; }
        #adiantamentos-root .adto-th-sort:hover { background:#146b42; }
        #adiantamentos-root .adto-sort-ico { width:12px; height:12px; margin-left:4px; vertical-align:-1px; opacity:.6; }
        #adiantamentos-root .adto-th-sort.is-sorted .adto-sort-ico { opacity:1; }
        #adiantamentos-root .adto-check { display:flex; align-items:center; gap:6px; height:40px; font-size:0.82rem; color:#334155; }
        #adiantamentos-root .adto-info { margin:10px 0 0; color:#64748b; font-size:0.78rem; line-height:1.5; }
        #adiantamentos-root .adto-erro { margin-top:10px; color:#b91c1c; font-size:0.85rem; }
        #adiantamentos-root .adto-ok { margin-top:10px; color:#105436; font-size:0.85rem; font-weight:600; }
        #adiantamentos-root .adto-alerta { margin-top:10px; padding:8px 12px; border-radius:8px; background:#fff7ed; color:#9a3412; font-size:0.82rem; border:1px solid #fed7aa; }
        #adiantamentos-root .adto-kpis { display:grid; grid-template-columns:repeat(auto-fit, minmax(190px, 1fr)); gap:12px; margin-bottom:14px; }
        #adiantamentos-root .adto-kpi { background:#fff; border:1px solid #e2e8f0; border-radius:12px; padding:12px 14px; }
        #adiantamentos-root .adto-kpi span { display:block; font-size:0.72rem; font-weight:700; color:#475569; text-transform:uppercase; }
        #adiantamentos-root .adto-kpi strong { display:block; font-size:1.2rem; color:#105436; margin-top:4px; font-variant-numeric:tabular-nums; }
        #adiantamentos-root .adto-kpi small { color:#64748b; font-size:0.75rem; }
        #adiantamentos-root .adto-kpi.is-alerta strong { color:#b91c1c; }
        #adiantamentos-root .cc-scroll { max-height:66vh; }
        #adiantamentos-root .adto-table td { font-variant-numeric:tabular-nums; }
        #adiantamentos-root tr.adto-grupo td { background:#e7f6ee; color:#105436; font-weight:700; }
        #adiantamentos-root tr.adto-total td { background:#105436; color:#fff; font-weight:700; }
        #adiantamentos-root .adto-emp { font-weight:500; color:#64748b; font-size:0.72rem; margin-left:14px; }
        #adiantamentos-root .adto-credor { font-size:0.8rem; }
        #adiantamentos-root .adto-table th.adto-val, #adiantamentos-root .adto-table td.adto-val { padding-right:18px; font-variant-numeric:tabular-nums; white-space:nowrap; }
        #adiantamentos-root .adto-table > tbody > tr > td:first-child, #adiantamentos-root .adto-table > thead > tr > th:first-child { padding-left:6px; padding-right:2px; text-overflow:clip; }
        #adiantamentos-root .adto-table > tbody > tr > td:last-child { text-overflow:clip; }
        #adiantamentos-root tr.adto-grupo td { padding-top:12px; padding-bottom:6px; border-top:6px solid #fff; }
        #adiantamentos-root tr.adto-grupo:first-child td { border-top:0; }
        #adiantamentos-root td .adto-cc-txt { display:inline-block; max-width:100%; overflow:hidden; text-overflow:ellipsis; vertical-align:bottom; }
        #adiantamentos-root .adto-movs th, #adiantamentos-root .adto-movs td { padding:5px 8px; font-size:0.74rem; }
        #adiantamentos-root tr.adto-det > td { white-space:normal; overflow:visible; background:#f8fafc; padding:8px 10px 12px; }
        #adiantamentos-root .adto-movs td.adto-obs { white-space:normal; overflow:visible; text-overflow:clip; }
        #adiantamentos-root .adto-dica { margin:4px 0 8px; font-size:0.76rem; color:#475569; }
        #adiantamentos-root .adto-cinza { color:#94a3b8; }
        #adiantamentos-root .adto-conflito { color:#9a3412; font-weight:600; }
        #adiantamentos-root .adto-depsel select { height:28px; border:1px solid #cbd5e1; border-radius:6px; font:inherit; font-size:0.76rem; margin-left:4px; background:#fff; }
        #adiantamentos-root .adto-novo { color:#1d4ed8; font-weight:700; }
        #adiantamentos-root .adto-sobe { color:#b91c1c; font-weight:700; }
        #adiantamentos-root .adto-desce { color:#105436; font-weight:700; }
        #adiantamentos-root .adto-tag { display:inline-block; padding:1px 7px; border-radius:999px; font-size:0.68rem; font-weight:700; background:#e0e7ff; color:#3730a3; }
        #adiantamentos-root .adto-vazio { text-align:center; padding:40px 16px; color:#475569; line-height:1.6; }
      </style>
      <div class="adto-card">
        <div class="adto-bar">
          ${this.ehMkt() ? "" : `<button type="button" class="btn btn-primary" onclick="AdiantamentosApp.escolherArquivo()"><i data-lucide="upload"></i> Importar relatório do Sienge</button>
          <input type="file" id="adto-arquivo" accept=".xlsx,.xls" style="display:none" onchange="AdiantamentosApp.importar(this.files && this.files[0])">`}
          ${d ? `
          <div><label class="adto-lbl" for="adto-q">Buscar</label><input id="adto-q" type="search" placeholder="Credor, pedido, contrato ou observação" value="${this.esc(s.busca)}" oninput="AdiantamentosApp.state.busca=this.value; clearTimeout(AdiantamentosApp._t); AdiantamentosApp._t=setTimeout(()=>{AdiantamentosApp.render(); const i=document.getElementById('adto-q'); if(i){i.focus(); i.setSelectionRange(i.value.length,i.value.length);}},300)"></div>
          ${f.empHtml}
          ${f.depHtml}
          <button type="button" class="btn btn-secondary" onclick="AdiantamentosApp.limparFiltros()" title="${this.ehMkt() ? "Limpa busca, empresa, centro de custo e ordenação" : "Limpa busca, empresa, departamento, centro de custo e ordenação"}"><i data-lucide="eraser"></i> Limpar filtros</button>
          <button type="button" class="btn btn-excel" onclick="AdiantamentosApp.exportar()"><i data-lucide="download"></i> Exportar em Excel</button>` : ""}
        </div>
        ${s.erro ? `<p class="adto-erro">${this.esc(s.erro)}</p>` : ""}
        ${s.aviso ? `<p class="adto-ok">${this.esc(s.aviso)}</p>` : ""}
        ${s.dep.buscando && !this.ehMkt() ? `<p class="adto-ok" id="adto-progresso">${this.esc(s.dep.progresso || "Buscando departamentos no Sienge…")}</p>` : ""}
        ${desatualizado && !this.ehMkt() ? `<div class="adto-alerta"><strong>Atualize o relatório hoje:</strong> ${this.esc(desatualizado)}</div>` : ""}
        ${this.ehMkt() ? "" : avisosRel}
        ${d && this.ehMkt() ? `<p class="adto-info">Dados atualizados em ${this.esc(this.dataHoraBr(d.geradoEm || d.importadoEm).replace(" ", " às "))}.
          Clique na linha para ver os movimentos.</p>` : d ? `<p class="adto-info">
          Relatório gerado no Sienge em ${this.esc(d.geradoEm ? this.dataHoraBr(d.geradoEm) : "—")} · movimentos a partir de ${this.dataBr(d.aPartirDe)} ·
          importado ${d.importadoPor ? "por " + this.esc(d.importadoPor) + " " : ""}em ${this.esc(this.dataHoraBr(d.importadoEm))}.
          Clique na linha para ver os movimentos. Linha vermelha: saldo em aberto e mais de 60 dias sem abatimento.</p>` : ""}
      </div>
      ${s.carregando ? `<div class="adto-card"><div class="adto-vazio"><div class="loading-spinner"></div>Carregando…</div></div>` : !d ? `
      <div class="adto-card"><div class="adto-vazio">
        Nenhum relatório importado ainda.<br>
        ${this.ehMkt() ? "O Contas a Pagar importa o relatório de adiantamentos do Sienge; assim que for importado, os do Marketing aparecem aqui." : `No Sienge, gere o relatório <strong>Saldo de adiantamento vinculado do credor - Analítico</strong>, exporte em Excel e clique em <strong>Importar relatório do Sienge</strong>.`}
      </div></div>` : `
      <div class="adto-kpis">
        <div class="adto-kpi"><span>Saldo em aberto</span><strong>${this.esc(this.moeda(r.saldo))}</strong><small>com os filtros atuais</small></div>
        <div class="adto-kpi"><span>Credores com saldo</span><strong>${r.credores}</strong></div>
        <div class="adto-kpi"><span>Pedidos / contratos em aberto</span><strong>${r.docs}</strong></div>
        <div class="adto-kpi${r.velhosQtd ? " is-alerta" : ""}"><span>Mais de 60 dias sem abatimento</span><strong>${this.esc(this.moeda(r.velhosValor))}</strong><small>${r.velhosQtd} pedido(s)/contrato(s)</small></div>
      </div>
      <div class="cc-scroll">
        <table class="cc-table is-confortavel adto-table">
          <colgroup>
            <col style="width:32px"><col style="width:124px"><col style="width:16%"><col><col style="width:122px"><col style="width:122px"><col style="width:122px">
            <col style="width:134px"><col style="width:140px"><col style="width:84px"><col style="width:76px">
          </colgroup>
          <thead><tr>
            <th></th><th>Pedido / contrato</th><th class="adto-th-filtro-th">${f.ccHtml}</th><th>Departamento</th>
            <th class="is-right adto-val">Adiantamento</th><th class="is-right adto-val">Abatimento</th><th class="is-right adto-val">Realocação</th><th class="is-right adto-val">Saldo em aberto</th>
            <th class="is-center adto-th-sort${s.ordem ? " is-sorted" : ""}" onclick="AdiantamentosApp.alternarOrdem()" title="Ordenar pelo último abatimento">Último abatimento<i data-lucide="${!s.ordem ? "chevrons-up-down" : (s.ordem.dir > 0 ? "arrow-up" : "arrow-down")}" class="adto-sort-ico"></i></th><th class="is-center" title="Dias desde o último abatimento (sem abatimento: desde o adiantamento)">Dias</th><th class="is-center"></th>
          </tr></thead>
          <tbody>${this.corpo(lista)}</tbody>
        </table>
      </div>`}
    `;
    if (window.MlSelectUnico && typeof MlSelectUnico.bind === "function" && d) {
      if (document.getElementById("adto-emp")) MlSelectUnico.bind("adto-emp", { onSelect: (id) => this.set("empresa", id) });
      if (document.getElementById("adto-dep")) MlSelectUnico.bind("adto-dep", { onSelect: (id) => this.set("departamento", id) });
    }
    if (window.MlEmpresaFilter && d && document.getElementById("adto-cc")) {
      const todosCc = () => [...new Set(d.docs.reduce((a, x) => a.concat(this.ccsDoDoc(x)), []))];
      const definir = (lista) => { s.centros = lista; this.render(); };
      MlEmpresaFilter.bind("adto-cc", {
        toggleOpen: () => { s.ccAberto = !s.ccAberto; s.ccBusca = ""; this.render(); },
        close: () => { if (!s.ccAberto) return; s.ccAberto = false; this.render(); },
        setQuery: (q) => { s.ccBusca = String(q || ""); this.render(); },
        toggleId: (id, on) => { const set = new Set(s.centros || []); if (on) set.add(String(id)); else set.delete(String(id)); definir([...set]); },
        selectAll: () => definir(todosCc()),
        selectNone: () => definir([])
      });
      if (s.ccAberto) {
        const busca = document.getElementById("adto-cc-search");
        if (busca && document.activeElement !== busca) { const n = busca.value.length; busca.focus(); busca.setSelectionRange(n, n); }
      }
    }
    // O estilo da tela é escrito para #adiantamentos-root; no Marketing a tela fica em outro lugar.
    if (this.ROOT !== "adiantamentos-root") { const st = root.querySelector("style"); if (st) st.textContent = st.textContent.split("#adiantamentos-root").join("#" + this.ROOT); }
    if (window.lucide) lucide.createIcons();
    const rolDepois = root.querySelector(".cc-scroll");
    if (rolDepois && (rolTopo || rolEsq)) { rolDepois.scrollTop = rolTopo; rolDepois.scrollLeft = rolEsq; }
  }
};

window.AdiantamentosApp = AdiantamentosApp;
document.addEventListener("tabChanged", function (e) {
  if (e && e.detail === "adiantamentos") AdiantamentosApp.abrir("fin");
  else if (e && e.detail === "marketing-adiantamentos") AdiantamentosApp.abrir("mkt");
});

/**
 * Aviso para atualizar o relatório de adiantamentos.
 *  - Toda segunda-feira (se for feriado, no próximo dia útil da semana).
 *  - Um dia útil antes do vencimento de cada cartão de crédito (dia de CARTOES_CONCILIACAO; vencimento em
 *    fim de semana ou feriado passa para o próximo dia útil).
 * Só abre se o relatório ainda não foi importado naquele dia. "Lembrar mais tarde" esconde até a próxima
 * entrada no Integra. Recebe quem tem acesso a Contas a Pagar > Adiantamentos (administrador não recebe).
 */
const AdiantamentosAviso = {
  ID: "adiantamentos",
  PERM: "sub_fin_cp_adiantamentos_acessar",
  CACHE: "crm_adiantamentos_importado_dia",
  /* Reserva caso a tela do cartão ainda não tenha carregado. A fonte é CARTOES_CONCILIACAO. */
  CARTOES_PADRAO: {
    clara: { rotulo: "Clara", dia: 9 },
    itau_ml: { rotulo: "Itaú Moura Leite", dia: 17 },
    itau_terras: { rotulo: "Itaú Terras de Itu", dia: 9 }
  },
  _timer: null,
  _adiado: false,
  _importadoDia: null,

  hoje() { return AdiantamentosApp.hoje(); },
  add(iso, n) { return AdiantamentosApp.isoShift(iso, n); },

  ehDiaUtil(iso) {
    const dia = new Date(iso + "T12:00:00").getDay();
    if (dia === 0 || dia === 6) return false;
    if (window.EscalaHomeOffice && typeof EscalaHomeOffice.ehFeriado === "function") return !EscalaHomeOffice.ehFeriado(iso);
    return true;
  },

  proximoUtil(iso) {
    let d = iso;
    for (let i = 0; i < 10 && !this.ehDiaUtil(d); i++) d = this.add(d, 1);
    return d;
  },

  anteriorUtil(iso) {
    let d = this.add(iso, -1);
    for (let i = 0; i < 10 && !this.ehDiaUtil(d); i++) d = this.add(d, -1);
    return d;
  },

  /** Dia do aviso da semana: a segunda, ou o próximo dia útil se ela for feriado (na mesma semana). */
  diaDaSemana(hoje) {
    const dow = new Date(hoje + "T12:00:00").getDay();
    const segunda = this.add(hoje, dow === 0 ? -6 : 1 - dow);
    const alvo = this.proximoUtil(segunda);
    return alvo;
  },

  cartoes() {
    const fonte = window.CARTOES_CONCILIACAO || this.CARTOES_PADRAO;
    return Object.keys(fonte).map((k) => ({ k, rotulo: fonte[k].rotulo, dia: Number(fonte[k].dia) })).filter((c) => c.dia >= 1 && c.dia <= 31);
  },

  /** Vencimentos de cartão cujo dia de aviso é hoje. */
  cartoesDeHoje(hoje) {
    const out = [];
    const [a, m] = hoje.split("-").map(Number);
    this.cartoes().forEach((c) => {
      [0, 1].forEach((soma) => {
        let mes = m + soma; let ano = a;
        if (mes > 12) { mes = 1; ano += 1; }
        const ultimo = new Date(ano, mes, 0).getDate();
        const venc = this.proximoUtil(ano + "-" + String(mes).padStart(2, "0") + "-" + String(Math.min(c.dia, ultimo)).padStart(2, "0"));
        if (this.anteriorUtil(venc) === hoje) out.push({ rotulo: c.rotulo, venc });
      });
    });
    return out;
  },

  /** Texto do motivo de hoje, ou "" se hoje não é dia de aviso ou o relatório já foi importado hoje. */
  motivoHoje(dados) {
    const hoje = this.hoje();
    const imp = dados ? (dados.importadoDia || String(dados.importadoEm || "").slice(0, 10)) : this._importadoDia;
    if (imp === hoje) return "";
    const partes = [];
    if (this.diaDaSemana(hoje) === hoje) partes.push("conferência semanal dos adiantamentos");
    const cart = this.cartoesDeHoje(hoje);
    if (cart.length) {
      const porVenc = {};
      cart.forEach((c) => { (porVenc[c.venc] = porVenc[c.venc] || []).push(c.rotulo); });
      Object.keys(porVenc).forEach((v) => partes.push("véspera do vencimento do cartão " + porVenc[v].join(" e ") + " (" + AdiantamentosApp.dataBr(v) + ")"));
    }
    return partes.length ? partes.join(" e ") + "." : "";
  },

  atualizarCache(dados) {
    const dia = dados ? (dados.importadoDia || String(dados.importadoEm || "").slice(0, 10)) : "";
    this._importadoDia = dia;
    try { localStorage.setItem(this.CACHE, dia); } catch (e) {}
    if (dia === this.hoje()) {
      const el = document.getElementById("adto-aviso");
      if (el) el.remove();
    }
  },

  async lerImportadoDia() {
    try {
      if (window.DadosNucleo && typeof DadosNucleo.lerConfig === "function") {
        const snap = await DadosNucleo.lerConfig(AdiantamentosApp.DOC[1], AdiantamentosApp.DOC[0]);
        const d = snap && snap.exists && snap.exists() ? snap.data() : null;
        this.atualizarCache(d);
        return this._importadoDia;
      }
    } catch (e) { /* usa a cópia local */ }
    try { this._importadoDia = localStorage.getItem(this.CACHE) || ""; } catch (e) { this._importadoDia = ""; }
    return this._importadoDia;
  },

  podeReceber() {
    if (typeof window.isCrmSuperAdmin === "function" && window.isCrmSuperAdmin()) return false;
    const u = (typeof window.crmUsuarioAcesso === "function" && window.crmUsuarioAcesso()) || (window.AppState && AppState.currentUser);
    if (!u) return false;
    const perfil = typeof window.crmPerfilCadastrado === "function" ? window.crmPerfilCadastrado(u) : (u.profile_name || "");
    if (!perfil || typeof window.readCrmProfilePerms !== "function") return false;
    const perms = window.readCrmProfilePerms(perfil) || {};
    return typeof window.permCoversMenuKey === "function" ? window.permCoversMenuKey(perms, this.PERM) : perms[this.PERM] === true;
  },

  abrir(motivo, previa) {
    if (!previa && typeof window.PopupAtivo === "function" && !window.PopupAtivo(this.ID)) return;
    if (document.getElementById("adto-aviso")) return;
    const overlay = document.createElement("div");
    overlay.id = "adto-aviso";
    overlay.setAttribute("role", "alertdialog");
    overlay.setAttribute("aria-labelledby", "adto-aviso-titulo");
    overlay.style.cssText = "position:fixed;inset:0;z-index:2147483003;display:flex;align-items:center;justify-content:center;background:rgba(12,41,29,0.55);padding:16px;";
    overlay.innerHTML = `<div style="background:#fff;border-radius:12px;width:100%;max-width:500px;box-shadow:0 18px 40px rgba(0,0,0,0.22);border:1px solid rgba(16,84,54,0.12);padding:22px 22px 18px;font-family:inherit;">
      <div id="adto-aviso-titulo" style="font-size:0.95rem;font-weight:800;color:#105436;margin-bottom:10px;">Atualizar o relatório de adiantamentos</div>
      <p style="margin:0 0 10px;font-size:0.92rem;color:#1e293b;line-height:1.45;">Hoje é dia de ${AdiantamentosApp.esc(motivo)}</p>
      <p style="margin:0 0 10px;font-size:0.86rem;color:#475569;line-height:1.45;">Gere no Sienge o relatório <strong>Saldo de adiantamento vinculado do credor - Analítico</strong>, exporte em Excel e importe em Contas a Pagar &gt; Adiantamentos.</p>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
        <button type="button" id="adto-aviso-depois" style="padding:8px 14px;border-radius:8px;border:1px solid #cbd5e1;background:#fff;color:#334155;font-weight:700;cursor:pointer;">Lembrar mais tarde</button>
        <button type="button" id="adto-aviso-abrir" style="padding:8px 16px;border-radius:8px;border:0;background:#105436;color:#fff;font-weight:800;cursor:pointer;">Abrir Adiantamentos</button>
      </div>
    </div>`;
    document.body.appendChild(overlay);
    overlay.querySelector("#adto-aviso-depois").addEventListener("click", () => {
      if (!previa) this._adiado = true;
      overlay.remove();
    });
    overlay.querySelector("#adto-aviso-abrir").addEventListener("click", () => {
      if (!previa) this._adiado = true;
      overlay.remove();
      if (typeof window.switchTab === "function") window.switchTab("adiantamentos", "Adiantamentos");
    });
  },

  async verificar() {
    if (this._timer) { clearTimeout(this._timer); this._timer = null; }
    if (this.podeReceber() && !this._adiado) {
      const hoje = this.hoje();
      if (this.diaDaSemana(hoje) === hoje || this.cartoesDeHoje(hoje).length) {
        await this.lerImportadoDia();
        const motivo = this.motivoHoje(null);
        if (motivo) this.abrir(motivo);
      }
    }
    // Confere de novo amanhã às 8h, para quem deixa o Integra aberto.
    const prox = new Date();
    prox.setDate(prox.getDate() + 1);
    prox.setHours(8, 0, 0, 0);
    this._timer = setTimeout(() => { this._adiado = false; this.verificar(); }, Math.max(1000, prox.getTime() - Date.now()));
  }
};

window.AdiantamentosAviso = AdiantamentosAviso;
window.PopupPrevias = window.PopupPrevias || {};
window.PopupPrevias["adiantamentos"] = function () {
  AdiantamentosAviso.abrir("conferência semanal dos adiantamentos e véspera do vencimento do cartão Clara e Itaú Terras de Itu (09/12/2026).", true);
};

document.addEventListener("DOMContentLoaded", function () {
  let tentativas = 0;
  const tentar = function () {
    tentativas += 1;
    const u = window.AppState && window.AppState.currentUser;
    if (!u) {
      if (tentativas < 40) setTimeout(tentar, 1500);
      return;
    }
    AdiantamentosAviso.verificar();
  };
  setTimeout(tentar, 3200);
});
