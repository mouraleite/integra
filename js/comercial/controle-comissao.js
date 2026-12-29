/**
 * Comercial · Controle de comissão
 * Comissão a receber da Moura Leite por contrato (CV CRM).
 */
const ControleComissaoApp = {
  state: {
    inited: false,
    loading: false,
    consulted: false,
    error: "",
    aviso: "",
    competencia: "",
    de: "",
    ate: "",
    totais: { contratos: 0, parcelas: 0, aReceber: 0, recebido: 0 },
    contratos: [],
    series: [],
    abertos: {}
  },

  esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },

  money(n) {
    const v = Number(n) || 0;
    return v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  },

  fmtDate(raw) {
    const s = String(raw || "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4);
    return s || "—";
  },

  sitClass(p) {
    if (p && p.pago) return "ccom-sit-pago";
    const t = String((p && p.situacao) || "").toUpperCase();
    if (t.indexOf("PROGRAM") >= 0) return "ccom-sit-prog";
    return "";
  },

  defaultCompetencia() {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  },

  apiUrl(path) {
    const host = window.location.hostname;
    const isLocal = !host || host === "localhost" || host === "127.0.0.1";
    const port = (window.location.port === "5500" || !window.location.port) ? "3000" : window.location.port;
    const origin = isLocal ? ("http://localhost:" + port) : "";
    return origin + path;
  },

  onField(field, val) {
    this.state[field] = val;
    if (field === "aba" || field === "emp") this.render();
  },

  isMouraNome(nome) {
    const compact = String(nome || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!compact) return false;
    if (compact === "MOURALEITE") return true;
    if (compact.indexOf("MOURALEITE") < 0) return false;
    const rest = compact.replace(/IMOBILIARIA|IMOB|IMO|LTDA|EIRELI|SPE|DESENVOLVIMENTO|URBANIZACAO|INCORPORADORA|EMPREENDIMENTOS|HOLDING/g, "");
    return rest === "MOURALEITE";
  },

  mouraProgramacao(r) {
    return (r && r.programacao || []).filter((p) => this.isMouraNome(p && p.beneficiario));
  },

  comissaoTip(r) {
    const detsAll = r.beneficiariosDetalhe && r.beneficiariosDetalhe.length
      ? r.beneficiariosDetalhe
      : String(r.beneficiarios || "").split(",").map((n) => n.trim()).filter(Boolean).map((nome) => ({ nome, valor: null }));
    const dets = detsAll.filter((d) => this.isMouraNome(d.nome));
    if (!dets.length) return "";
    const lines = dets.map((d) => {
      const val = d.valor == null ? "" : this.money(d.valor);
      return `<div class="ccom-tip-row"><span>${this.esc(d.nome)}</span><strong>${this.esc(val)}</strong></div>`;
    }).join("");
    return `<div class="ccom-tip-box">${lines}</div>`;
  },

  cssKey(id) {
    const key = String(id == null ? "" : id);
    return window.CSS && CSS.escape ? CSS.escape(key) : key.replace(/"/g, "");
  },

  toggle(id) {
    const key = String(id == null ? "" : id);
    const open = !this.state.abertos[key];
    this.state.abertos[key] = open;
    const sel = this.cssKey(key);
    document.querySelectorAll('[data-ccom-key="' + sel + '"]').forEach((btn) => {
      btn.classList.toggle("is-open", open);
      btn.setAttribute("aria-expanded", open ? "true" : "false");
    });
    document.querySelectorAll('[data-ccom-parc="' + sel + '"]').forEach((row) => {
      row.hidden = !open;
    });
  },

  enterpriseId(nome) {
    const nums = String(nome || "").match(/\d{4,6}/g) || [];
    return nums.length ? nums[nums.length - 1] : "";
  },

  unitKey(s) {
    return String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  },

  fold(s) {
    return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  },

  siengeGet(path) {
    if (typeof window.siengeFetchWithRetry !== "function") return Promise.resolve(null);
    const req = window.siengeFetchWithRetry(path, 1);
    req.catch(function () {});
    let timer;
    const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(null), 12000); });
    return Promise.race([req.catch(() => null), timeout]).finally(() => clearTimeout(timer));
  },

  isWebroInst(inst) {
    const id = inst && inst.conditionTypeId;
    if (id == null || id === "") return false;
    return typeof window.paymentConditionIsWebro === "function" && window.paymentConditionIsWebro(String(id)) === true;
  },

  async findClienteBill(emp, unit, clientName) {
    const name = String(clientName || "").trim();
    const wantUnit = this.unitKey(unit);
    if (!name || !wantUnit) return null;
    const query = name.split(/\s+/).slice(0, 3).join(" ");
    const data = await this.siengeGet("/customers?name=" + encodeURIComponent(query) + "&limit=15");
    const customers = (data && data.results) || [];
    const wantName = this.fold(name);
    for (let i = 0; i < customers.length && i < 6; i++) {
      const c = customers[i];
      const id = c && (c.id != null ? c.id : c.customerId);
      if (!id) continue;
      const cname = this.fold(c.name || "");
      if (wantName && cname && cname !== wantName && cname.indexOf(wantName) < 0 && wantName.indexOf(cname) < 0) continue;
      const bills = await this.siengeGet("/accounts-receivable/receivable-bills?customerId=" + encodeURIComponent(id) + "&limit=40");
      const list = (bills && bills.results) || [];
      const hit = list.find((b) => {
        if (this.unitKey(b && b.unityName) !== wantUnit) return false;
        const code = String((b && b.enterpriseCode) || "");
        if (emp && code && code !== String(emp) && this.enterpriseId(b.enterpriseName) !== String(emp)) return false;
        const doc = String((b && (b.documentId || b.documentIdentificationId)) || "").toUpperCase();
        return !doc || doc === "CT";
      });
      if (hit) return hit;
    }
    return null;
  },

  nfsMap() {
    try {
      const raw = JSON.parse(localStorage.getItem("crm_comissao_nfs_v1") || "{}");
      return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    } catch (e) {
      return {};
    }
  },

  nfsKey(r, p) {
    return String((r && r.contrato) || "") + "|" + String((p && p.vencimento) || "").slice(0, 10);
  },

  nfsTitulo(key) {
    const hit = this.nfsMap()[key];
    return hit && hit.titulo ? String(hit.titulo) : "";
  },

  salvarNfsTitulo(key, value) {
    const map = this.nfsMap();
    const titulo = String(value || "").replace(/\D/g, "");
    if (!titulo) delete map[key];
    else map[key] = { titulo: titulo, at: new Date().toISOString() };
    const raw = JSON.stringify(map);
    try {
      const setter = window._originalSetItem || localStorage.setItem.bind(localStorage);
      setter.call(localStorage, "crm_comissao_nfs_v1", raw);
    } catch (e) {}
    if (typeof window.forceUploadLocalConfig === "function") {
      window.forceUploadLocalConfig(true).catch(() => {});
    }
  },

  clienteCell(p) {
    if (!p || !p.clienteBusca) return `<td class="ccom-cli"><span>Buscando no Sienge…</span></td>`;
    const c = p.cliente;
    if (!c) return `<td class="ccom-cli"><span>Parcela do cliente não encontrada</span></td>`;
    if (c.baixada) {
      const quando = c.dataBaixa ? " em " + this.fmtDate(c.dataBaixa) : "";
      return `<td class="ccom-cli ccom-cli-ok"><strong>${this.esc(c.parcela)}</strong><span>Baixada${this.esc(quando)}. A Webro recebeu ${this.esc(this.money(p.valor))}. Repassar à Moura Leite.</span></td>`;
    }
    return `<td class="ccom-cli"><strong>${this.esc(c.parcela)}</strong><span>Em aberto no Sienge</span></td>`;
  },

  nfsCell(r, p) {
    const key = this.nfsKey(r, p);
    const val = this.nfsTitulo(key);
    const precisa = p && p.cliente && p.cliente.baixada && !val;
    return `<td class="ccom-nfs"><input type="text" inputmode="numeric" class="ccom-nfs-input${precisa ? " is-needed" : ""}" data-ccom-nfs="${this.esc(key)}" value="${this.esc(val)}" placeholder="Título da NFS" onchange="ControleComissaoApp.salvarNfsTitulo(this.dataset.ccomNfs, this.value)"></td>`;
  },

  parcLinha(r, p, comNome) {
    const first = comNome
      ? this.esc(p.beneficiario || "—")
      : this.esc((p.indice || 1) + "/" + (p.total || 1));
    return `<tr>
      <td>${first}</td>
      <td>${this.esc(this.fmtDate(p.vencimento))}</td>
      <td><span class="ccom-sit ${this.sitClass(p)}">${this.esc(p.situacao || "—")}</span></td>
      <td class="ccom-num">${this.esc(this.money(p.valor))}</td>
      ${this.clienteCell(p)}
      ${this.nfsCell(r, p)}
    </tr>`;
  },

  parcRow(r, open) {
    const list = this.mouraProgramacao(r);
    const groups = [];
    list.forEach((p) => {
      const nome = p.beneficiario || "—";
      const last = groups[groups.length - 1];
      if (last && last.nome === nome) last.itens.push(p);
      else groups.push({ nome, itens: [p] });
    });
    const parcelada = groups.some((g) => g.itens.length > 1);
    const head = parcelada
      ? `<tr><th>Parcela</th><th>Vencimento</th><th>Situação</th><th class="ccom-num">Valor</th><th>Parcela do cliente</th><th>Título NFS</th></tr>`
      : `<tr><th>Beneficiário</th><th>Vencimento</th><th>Situação</th><th class="ccom-num">Valor</th><th>Parcela do cliente</th><th>Título NFS</th></tr>`;
    const body = parcelada
      ? groups.map((g) => {
        const label = g.itens.length === 1 ? "1 parcela" : (g.itens.length + " parcelas");
        const titulo = `<tr class="ccom-parc-ben"><td colspan="6">${this.esc(g.nome)} <span>${label}</span></td></tr>`;
        return titulo + g.itens.map((p) => this.parcLinha(r, p, false)).join("");
      }).join("")
      : list.map((p) => this.parcLinha(r, p, true)).join("");
    const soma = list.reduce((s, p) => s + (Number(p.valor) || 0), 0);
    return `<tr class="ccom-parc-row" data-ccom-parc="${this.esc(r.contrato)}" ${open ? "" : "hidden"}>
      <td colspan="7">
        <table class="ccom-parc-table">
          <thead>${head}</thead>
          <tbody>${body}</tbody>
          <tfoot><tr><td colspan="3">Total</td><td class="ccom-num">${this.esc(this.money(soma))}</td><td colspan="2"></td></tr></tfoot>
        </table>
      </td>
    </tr>`;
  },

  rowHtml(r) {
    const tip = this.comissaoTip(r);
    const prog = this.mouraProgramacao(r);
    const open = !!this.state.abertos[String(r.contrato)];
    const key = this.esc(r.contrato || "");
    const total = this.esc(this.money(r.comissaoTotal || r.valor || 0));
    const comissao = prog.length
      ? `<button type="button" class="ccom-key${open ? " is-open" : ""}" data-ccom-key="${key}" aria-expanded="${open ? "true" : "false"}" aria-label="Parcelas da comissão" onclick="ControleComissaoApp.toggle(this.dataset.ccomKey)"><span class="ccom-chev" aria-hidden="true"></span><span>${total}</span></button>`
      : total;
    return `<tr>
      <td class="ccom-td-id">${this.esc(r.contrato || "—")}</td>
      <td>${this.esc(r.empreendimento || "—")}</td>
      <td>${this.esc(r.unidade || "—")}</td>
      <td>${this.esc(r.pagador || "—")}</td>
      <td class="ccom-num ccom-tip">${comissao}${tip}</td>
      <td class="ccom-num">${this.esc(this.money(r.aReceber))}</td>
      <td class="ccom-num">${this.esc(this.money(r.recebido))}</td>
    </tr>${prog.length ? this.parcRow(r, open) : ""}`;
  },

  async consultar() {
    const ym = this.state.competencia || this.defaultCompetencia();
    this.state.competencia = ym;
    this.state.loading = true;
    this.state.consulted = true;
    this.state.error = "";
    this.render();
    try {
      const res = await fetch(this.apiUrl("/api/controle-comissao?competencia=" + encodeURIComponent(ym)));
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        this.state.error = data.error || data.mensagem || ("Erro " + res.status + " ao consultar o CV.");
        this.state.contratos = [];
        this.state.totais = { contratos: 0, parcelas: 0, aReceber: 0, recebido: 0 };
      } else {
        this.state.totais = data.totais || { contratos: 0, parcelas: 0, aReceber: 0, recebido: 0 };
        this.state.contratos = data.contratos || [];
        this.state.series = data.seriesComissao || [];
        this.state.de = data.de || "";
        this.state.ate = data.ate || "";
        this.state.aviso = data.aviso || "";
      }
    } catch (e) {
      this.state.error = "Não foi possível consultar o CV CRM. " + (e && e.message ? e.message : "");
      this.state.contratos = [];
    }
    this.state.loading = false;
    this.render();
    this.vincularParcelasCliente();
  },

  saldoParcela(inst) {
    if (!inst) return null;
    const raw = inst.currentBalance != null ? inst.currentBalance : inst.balanceDue;
    if (raw == null || raw === "") return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  },

  dataBaixaParcela(inst) {
    const recs = Array.isArray(inst && inst.receipts) ? inst.receipts : [];
    const dates = recs.map((rec) => String(rec.date || rec.receiptDate || rec.paymentDate || "").slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
    dates.sort();
    return dates.length ? dates[dates.length - 1] : "";
  },

  parcelaBaixada(inst) {
    if (!inst) return false;
    const sit = inst.installmentSituation;
    if (Number(sit) === 2 || String(sit) === "2") return true;
    const recs = Array.isArray(inst.receipts) ? inst.receipts : [];
    if (recs.some((rec) => Number(rec.value || rec.receiptValue || rec.netReceipt || rec.netReceiptValue || 0) > 0.009)) return true;
    if (this.dataBaixaParcela(inst)) return true;
    const saldo = this.saldoParcela(inst);
    return saldo != null && saldo <= 0.009;
  },

  clienteFromInst(inst, billId) {
    const num = inst.installmentId != null ? inst.installmentId : inst.id;
    return {
      titulo: String(billId),
      parcela: String(billId) + "/" + String(num),
      baixada: this.parcelaBaixada(inst),
      dataBaixa: this.dataBaixaParcela(inst)
    };
  },

  async loadClienteParcelas(emp, unit, clientName) {
    const bill = await this.findClienteBill(emp, unit, clientName);
    const billId = bill && (bill.receivableBillId || bill.id);
    if (!billId) return null;
    let list = [];
    const instRes = await this.siengeGet("/accounts-receivable/receivable-bills/" + encodeURIComponent(billId) + "/installments?limit=200");
    list = (instRes && instRes.results) || (Array.isArray(instRes) ? instRes : []);
    const histById = {};
    try {
      const hist = await this.siengeGet("/bulk-data/v1/customer-extract-history?startDueDate=1996-01-01&endDueDate=2045-01-01&billReceivableId=" + encodeURIComponent(billId) + "&documentsId=CT&includeRemadeInstallments=false&includeCanceledInstallments=false&includeRevokedInstallments=false&includeRenegotiatedDischarge=false");
      const rows = (hist && (hist.data || hist.results)) || [];
      const first = Array.isArray(rows) ? rows[0] : null;
      ((first && first.installments) || []).forEach((inst) => {
        const id = inst && (inst.installmentId != null ? inst.installmentId : inst.id);
        if (id != null) histById[String(id)] = inst;
      });
    } catch (e) {}
    const merged = list.map((inst) => {
      const id = String(inst && (inst.installmentId != null ? inst.installmentId : inst.id));
      const hist = histById[id] || {};
      const receipts = (Array.isArray(hist.receipts) && hist.receipts.length) ? hist.receipts : (inst.receipts || []);
      return Object.assign({}, hist, inst, { receipts: receipts });
    });
    const byDue = {};
    const webro = [];
    merged.forEach((inst) => {
      const due = String(inst && inst.dueDate || "").slice(0, 10);
      const row = this.clienteFromInst(inst, billId);
      row.due = due;
      row.webro = this.isWebroInst(inst);
      row.documento = String((bill && bill.documentNumber) || "");
      if (row.webro) webro.push(row);
      if (!due) return;
      const prev = byDue[due];
      if (!prev || (row.webro && !prev.webro) || (row.baixada && !prev.baixada && row.webro === prev.webro)) byDue[due] = row;
    });
    webro.sort((a, b) => String(a.due).localeCompare(String(b.due)));
    return { byDue: byDue, webro: webro, billId: String(billId), documento: String((bill && bill.documentNumber) || "") };
  },

  recalcRecebidos() {
    let aReceber = 0;
    let recebido = 0;
    (this.state.contratos || []).forEach((r) => {
      let ar = 0;
      let rec = 0;
      this.mouraProgramacao(r).forEach((p) => {
        const v = Number(p.valor) || 0;
        if (p.pago) rec += v;
        else ar += v;
      });
      r.aReceber = Math.round(ar * 100) / 100;
      r.recebido = Math.round(rec * 100) / 100;
      aReceber += r.aReceber;
      recebido += r.recebido;
    });
    this.state.totais.aReceber = Math.round(aReceber * 100) / 100;
    this.state.totais.recebido = Math.round(recebido * 100) / 100;
  },

  async vincularParcelasCliente() {
    const rows = this.state.contratos || [];
    const jobs = [];
    const seen = {};
    rows.forEach((r) => {
      const emp = this.enterpriseId(r.empreendimento);
      const unit = String(r.unidade || "").trim();
      const client = String(r.pagador || "").trim();
      if (!unit || !client) {
        this.mouraProgramacao(r).forEach((p) => { p.clienteBusca = true; p.cliente = null; });
        return;
      }
      const key = (emp || "") + "|" + this.unitKey(unit) + "|" + this.fold(client);
      if (seen[key]) return;
      seen[key] = true;
      jobs.push({ key: key, emp: emp, unit: unit, client: client });
    });
    const resolved = {};
    let cursor = 0;
    let done = 0;
    const apply = () => {
      rows.forEach((r) => {
        const emp = this.enterpriseId(r.empreendimento);
        const unit = String(r.unidade || "").trim();
        const client = String(r.pagador || "").trim();
        const pack = unit && client ? resolved[(emp || "") + "|" + this.unitKey(unit) + "|" + this.fold(client)] : null;
        if (pack === undefined) return;
        const moura = this.mouraProgramacao(r).slice().sort((a, b) => String(a.vencimento).localeCompare(String(b.vencimento)));
        const webro = (pack && pack.webro) || [];
        const used = {};
        moura.forEach((p) => {
          const due = String(p.vencimento || "").slice(0, 10);
          p.clienteBusca = true;
          let cliente = null;
          if (pack && pack.byDue && pack.byDue[due] && pack.byDue[due].webro) cliente = pack.byDue[due];
          if (!cliente) {
            let best = -1;
            let bestDays = 46;
            webro.forEach((w, i) => {
              if (used[i]) return;
              const days = Math.abs((Date.parse(String(w.due).slice(0, 10) + "T12:00:00") || 0) - (Date.parse(due + "T12:00:00") || 0)) / 86400000;
              if (days <= 45 && days < bestDays) {
                bestDays = days;
                best = i;
              }
            });
            if (best >= 0) cliente = webro[best];
          }
          if (!cliente && pack && pack.byDue) cliente = pack.byDue[due] || null;
          if (cliente) {
            const idx = webro.indexOf(cliente);
            if (idx >= 0) used[idx] = true;
          }
          p.cliente = cliente;
          if (p.cliente && p.cliente.baixada) {
            p.pago = true;
            p.situacao = "Recebido";
          }
        });
      });
    };
    const run = async () => {
      while (cursor < jobs.length) {
        const job = jobs[cursor++];
        try { resolved[job.key] = await this.loadClienteParcelas(job.emp, job.unit, job.client); }
        catch (e) { resolved[job.key] = null; }
        done += 1;
        apply();
        if (!this.state.loading && (done % 2 === 0 || done === jobs.length)) this.render();
      }
    };
    await Promise.all([run(), run(), run()]);
    apply();
    this.recalcRecebidos();
    if (!this.state.loading) this.render();
  },

  /* 14/12/2026 (Z30): situação da comissão (recebidas · disponíveis · a receber · não devidas · divergências), cruzando o
     CV com o último relatório da Webro (Contas a receber › Recebimentos Webro). Servidor: /api/controle-comissao?visao=situacao. */
  SIT: [["disponivel", "Disponíveis na Webro"], ["a_receber", "A receber"], ["recebida", "Recebidas"], ["nao_devida", "Não devidas"], ["divergencia", "Divergências"]],
  async carregarSituacao(forcar) {
    const s = this.state;
    s.loading = true; s.error = ""; s.consulted = true; this.render();
    const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const prazo = ctl ? setTimeout(() => ctl.abort(), 90e3) : null;
    try {
      const res = await fetch(this.apiUrl("/api/controle-comissao?visao=situacao" + (forcar ? "&atualizar=1" : "")), ctl ? { signal: ctl.signal } : undefined);
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || (res.status === 504 ? "O CV demorou para responder. Tente Atualizar de novo." : "Erro " + res.status + " ao consultar o CV."));
      s.sit = d;
      s.sitEm = Date.now();
    } catch (e) {
      s.error = e && e.name === "AbortError" ? "O CV demorou para responder. Tente Atualizar de novo." : ((e && e.message) || String(e));
      s.sit = null;
    } finally { if (prazo) clearTimeout(prazo); }
    s.loading = false; this.render();
  },
  diasUteisDesde(iso) {
    if (!iso) return 99;
    const d = new Date(iso); let n = 0; const h = new Date();
    for (const x = new Date(d); x < h; x.setDate(x.getDate() + 1)) { const w = x.getDay(); if (w && w < 6) n++; }
    return Math.max(0, n - 1);
  },
  linhasSit() {
    const s = this.state, d = s.sit || {};
    const b = String(s.busca || "").toLowerCase().trim();
    return (d.contratos || []).filter((c) => c.situacao === (s.aba || "disponivel")
      && (!s.emp || c.empreendimento === s.emp)
      && (!b || [c.contrato, c.pagador, c.unidade, c.empreendimento].some((x) => String(x || "").toLowerCase().includes(b))));
  },
  exportarSit() {
    if (typeof XLSX === "undefined") { alert("A exportação para Excel não carregou. Atualize a página."); return; }
    const nome = (this.SIT.find((x) => x[0] === (this.state.aba || "disponivel")) || [, ""])[1];
    const linhas = this.linhasSit().map((c) => ({ Contrato: c.contrato, Empreendimento: c.empreendimento, Unidade: c.unidade, Pagador: c.pagador,
      "Comissão Moura (CV)": c.mouraValor, "Valor na Webro": c.webroValor, "Recebido": c.recebido, "Disponível": c.disponivel, "A receber": c.aReceber,
      "Situação": nome, "Data do repasse": c.dataRepasse || "", "Observação": c.motivo || "" }));
    const ws = XLSX.utils.json_to_sheet(linhas);
    ws["!cols"] = [12, 30, 14, 34, 16, 14, 14, 14, 14, 18, 14, 40].map((w) => ({ wch: w }));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Comissões");
    XLSX.writeFile(wb, "Comissoes-" + nome.replace(/\s+/g, "-") + "-" + new Date().toISOString().slice(0, 10) + ".xlsx");
  },
  /* 29/12/2026 (pedido do Israel): valida a planilha de baixas da Webro (Contrato do Sienge · Data · Valor · Tipo).
     Para cada linha: título pelo contrato (estoque_comercial), cliente (nome, CPF, endereço), parcelas do título no Sienge
     (só consulta) e a comissão da Moura no CV (mesma leitura da Situação). Gera o Excel no modelo da cobrança com a coluna
     "Comissão validada". Regra em js/comercial/comissao-baixas.js. Nada é gravado. */
  async validarBaixas(arquivo) {
    const s = this.state, CB = window.ComissaoBaixas;
    if (!arquivo) return;
    if (typeof XLSX === "undefined" || !CB || !window.sb) { alert("A validação não carregou. Atualize a página."); return; }
    s.validErro = ""; s.validResumo = ""; s.validando = "Lendo a planilha…"; this.render();
    const passo = (t) => { s.validando = t; this.render(); };
    try {
      const wb = XLSX.read(await arquivo.arrayBuffer(), { type: "array", cellDates: true });
      const bruto = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: "", raw: true });
      const fold = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
      const col = (linha, re) => { const k = Object.keys(linha).find((x) => re.test(fold(x))); return k ? linha[k] : ""; };
      const baixas = bruto.map((l) => ({
        contrato: String(col(l, /CONTRATO/)).toUpperCase().replace(/[^A-Z0-9]/g, ""), data: CB.isoData(col(l, /DATA/)), valor: CB.numero(col(l, /VALOR/)),
        tipo: String(col(l, /TIPO/)).trim(), original: l
      })).filter((b) => b.contrato && b.valor > 0);
      if (!baixas.length) throw new Error("A planilha não tem as colunas Contrato do Sienge e Valor da Baixa.");
      if (!s.sit || !(s.sit.contratos || []).length) { passo("Lendo as comissões no CV…"); await this.carregarSituacao(false); s.validando = "Lendo as comissões no CV…"; }
      const cvs = (s.sit && s.sit.contratos) || [];
      passo("Procurando os títulos dos " + baixas.length + " contratos…");
      const estoque = [];
      for (let de = 0; de < 20000; de += 1000) {
        const r = await window.sb.from("estoque_comercial").select("contract_number, receivable_bill_id, customer_id, enterprise_name, name").like("contract_number", "CVMOURALEI%").order("contract_number").range(de, de + 999);
        if (r.error) throw r.error;
        estoque.push(...(r.data || []));
        if ((r.data || []).length < 1000) break;
      }
      const lote = (c) => estoque.find((e) => String(e.contract_number || "").toUpperCase() === c) || estoque.find((e) => String(e.contract_number || "").toUpperCase().startsWith(c));
      baixas.forEach((b) => { b.est = lote(b.contrato) || null; });
      // Contrato aditado: o número muda no Sienge e a Webro fica com o antigo. Acha o título pela unidade do relatório
      // detalhado da Webro (idExterno = número do contrato sem o prefixo).
      const faltam = baixas.filter((b) => !b.est);
      // Relatório detalhado da Webro: acha contrato alterado e as parcelas da comissão parcelada.
      const rrW = await window.sb.from("configuracoes").select("valor").eq("chave", "config/webro_relatorio_detalhado").maybeSingle();
      const detW = (rrW && rrW.data && rrW.data.valor && rrW.data.valor.linhas) || [];
      const webroDe = (contrato) => { const id = String(contrato || "").replace(/^CVMOURALEI/, ""); return detW.filter((l) => l && String(l.idExterno || "") === id); };
      if (faltam.length) {
        passo("Procurando " + faltam.length + " contrato(s) alterado(s) pela unidade…");
        const det = detW;
        const porId = {};
        det.forEach((l) => { if (l && l.idExterno && !porId[l.idExterno]) porId[l.idExterno] = l; });
        const porEmp = {};
        for (const b of faltam) {
          const w = porId[b.contrato.replace(/^CVMOURALEI/, "")];
          const emp = w && (String(w.empreendimento || "").match(/(\d+)\s*$/) || [])[1];
          if (!emp) continue;
          if (!porEmp[emp]) {
            const r = await window.sb.from("estoque_comercial").select("contract_number, receivable_bill_id, customer_id, enterprise_name, name").eq("enterprise_id", emp).not("receivable_bill_id", "is", null).limit(3000);
            porEmp[emp] = (r && r.data) || [];
          }
          const partes = String(w.unidade || "").toUpperCase().split(/\s+-\s+/);
          const nomes = [partes.slice(-1).join(" - "), partes.slice(-2).join(" - "), partes.slice(-3).join(" - ")];
          const e = nomes.map((n) => porEmp[emp].find((x) => String(x.name || "").toUpperCase() === n)).find(Boolean)
            || porEmp[emp].find((x) => CB.mesmaUnidade(x.name, w.unidade));
          if (e) { b.est = e; b.alterado = e.contract_number || ""; }
        }
      }
      const titulos = [...new Set(baixas.map((b) => b.est && b.est.receivable_bill_id).filter(Boolean).map(String))];
      const parcelas = {};
      // 29/12/2026 (Israel): o cliente vem do titular do título no Sienge (só leitura). O estoque pode estar com o
      // cliente antigo do lote (revenda/distrato), e a planilha saía com o nome e o endereço de outra pessoa.
      const titular = {};
      let feitos = 0;
      const fila = titulos.slice();
      const trabalhador = async () => {
        while (fila.length) {
          const t = fila.shift();
          try { parcelas[t] = ((await SiengeApiService.getBillInstallments(t)) || []).map(CB.parcelaSienge); } catch (e) { parcelas[t] = null; }
          if (typeof window.siengeFetchWithRetry === "function") {
            try {
              const bill = await window.siengeFetchWithRetry("/accounts-receivable/receivable-bills/" + encodeURIComponent(t), 3);
              const bb = (bill && bill.results && bill.results[0]) || bill || {};
              const id = bb.customerId || (bb.customer && bb.customer.id) || (Array.isArray(bb.customers) && bb.customers[0] && (bb.customers[0].id || bb.customers[0].customerId));
              if (id) titular[t] = String(id);
            } catch (e) { /* sem o titular, fica o cliente do estoque */ }
          }
          feitos++; if (feitos % 5 === 0 || feitos === titulos.length) passo("Conferindo as parcelas no Sienge: " + feitos + " de " + titulos.length + " títulos…");
        }
      };
      await Promise.all([1, 2, 3, 4, 5].map(trabalhador));
      // Sem resposta do Sienge: usa o CPF do pagador do relatório detalhado da Webro (se houver esse CPF no cadastro).
      const cpfsW = [...new Set(baixas.filter((b) => b.est && !titular[String(b.est.receivable_bill_id || "")])
        .map((b) => String((webroDe(b.contrato)[0] || {}).cpfPagador || "").replace(/\D/g, "")).filter((x) => x.length >= 11))];
      const porCpf = {};
      for (let i = 0; i < cpfsW.length; i += 200) {
        const r = await window.sb.from("sienge_customers").select("id, cpf, cnpj").or(cpfsW.slice(i, i + 200).map((c) => (c.length > 11 ? "cnpj.eq." : "cpf.eq.") + c).join(","));
        ((r && r.data) || []).forEach((c) => { porCpf[String(c.cpf || c.cnpj || "").replace(/\D/g, "")] = String(c.id); });
      }
      baixas.forEach((b) => {
        const t = b.est && String(b.est.receivable_bill_id || "");
        if (!t) return;
        let id = titular[t], fonte = id ? "Sienge (titular do título)" : "";
        if (!id) { const c = String((webroDe(b.contrato)[0] || {}).cpfPagador || "").replace(/\D/g, ""); if (porCpf[c]) { id = porCpf[c]; fonte = "CPF do pagador na Webro"; } }
        b.fonteCliente = fonte || "cadastro de estoque (não conferido)";
        if (id && id !== String(b.est.customer_id || "")) { b.est = Object.assign({}, b.est, { customer_id: id }); b.trocouCliente = true; }
      });
      const idsCli = [...new Set(baixas.map((b) => b.est && b.est.customer_id).filter(Boolean).map(String))];
      const clientes = {};
      for (let i = 0; i < idsCli.length; i += 200) {
        const r = await window.sb.from("sienge_customers").select("id, name, cpf, cnpj, addresses").in("id", idsCli.slice(i, i + 200));
        if (r.error) throw r.error;
        (r.data || []).forEach((c) => { clientes[String(c.id)] = c; });
      }
      const linhas = baixas.map((b) => {
        const e = b.est, cli = e ? clientes[String(e.customer_id)] || {} : {};
        const end = (Array.isArray(cli.addresses) ? cli.addresses[0] : null) || {};
        const cand = e ? cvs.filter((c) => CB.mesmoNome(c.pagador, cli.name) && CB.mesmaUnidade(c.unidade, e.name)) : [];
        const cv = cand.find((c) => !c.cancelada) || cand[0] || null;
        const p = e ? parcelas[String(e.receivable_bill_id)] : null;
        const cvM = cv ? Object.assign({}, cv, { programacao: (cv.programacao || []).filter((x) => this.isMouraNome(x && x.beneficiario)) }) : null;
        const r = CB.classificarBaixa(b, { achado: !!e, parcelas: p || [], cv: cvM, webro: webroDe(b.contrato) });
        if (e && p === null) { r.validada = "Verificar"; r.conclusao = "Não consegui ler as parcelas do título no Sienge. " + r.conclusao; }
        const pc = r.parcela;
        return {
          "Contrato do Sienge": b.contrato, "Data da Baixa": b.data ? b.data.split("-").reverse().join("/") : "", "Valor da Baixa": b.valor,
          "Titulo": e ? Number(e.receivable_bill_id) || e.receivable_bill_id : "", "CPF": cli.cpf || cli.cnpj || "", "Nome": cli.name || "",
          "Endereço": end.streetName || end.street || "", "Numero": end.number || "", "Bairro": end.neighborhood || "", "Complemento": end.complement || "",
          "CEP": end.zipCode || "", "Cidade": end.city || end.cityName || "", "UF": end.state || "", "Empreendimento": e ? e.enterprise_name || "" : "",
          "Lote": e ? e.name || "" : "", "Cliente conferido por": e ? b.fonteCliente || "" : "", "Tipo na Webro": b.tipo || "", "Comissão Moura no CV": r.comissaoCv == null ? "" : r.comissaoCv,
          "Parcela compatível": r.parcelaComissao ? "Comissão parcela " + (r.parcelaComissao.parcela || "?") + " (Webro)" : pc ? "Parcela " + (pc.numero || "?") + (pc.vencimento ? " · venc. " + pc.vencimento.split("-").reverse().join("/") : "") + (pc.aberta ? " · em aberto" : " · paga") : "",
          "Comissão validada": r.validada,
          "Conclusão": (b.alterado ? "Contrato alterado no Sienge (hoje " + b.alterado + "): título achado pela unidade. " : "") + r.conclusao + (r.aviso ? ". " + r.aviso : "")
        };
      });
      const conta = (v) => linhas.filter((l) => l["Comissão validada"] === v);
      const soma = (L) => Math.round(L.reduce((t, l) => t + (Number(l["Valor da Baixa"]) || 0), 0) * 100) / 100;
      const resumo = [["Comissão validada (Sim)", conta("Sim")], ["Parcela do cliente (Não)", conta("Não")], ["A verificar", conta("Verificar")]]
        .map(([n, L]) => ({ Situação: n, Linhas: L.length, Valor: soma(L) }));
      resumo.push({ Situação: "Total da planilha", Linhas: linhas.length, Valor: soma(linhas) });
      const avisos = linhas.filter((l) => /A Webro/.test(l["Conclusão"])).length;
      if (avisos) resumo.push({ Situação: "Marcação da Webro diferente do validado", Linhas: avisos, Valor: "" });
      const ws = XLSX.utils.json_to_sheet(linhas);
      ws["!cols"] = [20, 12, 13, 9, 16, 34, 30, 8, 22, 16, 11, 16, 5, 30, 12, 9, 14, 30, 12, 70].map((w) => ({ wch: w }));
      const cab = { font: { bold: true, color: { rgb: "FFFFFF" } }, fill: { fgColor: { rgb: "105436" } }, alignment: { vertical: "center", wrapText: true } };
      const cor = { Sim: "DCFCE7", "Não": "FEE2E2", Verificar: "FEF3C7" };
      const rng = XLSX.utils.decode_range(ws["!ref"]);
      for (let c = rng.s.c; c <= rng.e.c; c++) { const a = XLSX.utils.encode_cell({ r: 0, c }); if (ws[a]) ws[a].s = cab; }
      linhas.forEach((l, i) => {
        const a = XLSX.utils.encode_cell({ r: i + 1, c: 18 }); if (ws[a]) ws[a].s = { font: { bold: true }, fill: { fgColor: { rgb: cor[l["Comissão validada"]] || "FFFFFF" } } };
        ["C", "Q"].forEach((L) => { const x = ws[L + (i + 2)]; if (x && typeof x.v === "number") x.z = "#,##0.00"; });
      });
      const wr = XLSX.utils.json_to_sheet(resumo);
      wr["!cols"] = [{ wch: 42 }, { wch: 10 }, { wch: 16 }];
      ["A1", "B1", "C1"].forEach((a) => { if (wr[a]) wr[a].s = cab; });
      resumo.forEach((_, i) => { const x = wr["C" + (i + 2)]; if (x && typeof x.v === "number") x.z = "#,##0.00"; });
      const out = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(out, ws, "Validação");
      XLSX.utils.book_append_sheet(out, wr, "Resumo");
      const nomeArq = String(arquivo.name || "baixas").replace(/\.[^.]+$/, "");
      XLSX.writeFile(out, "Comissao-validada - " + nomeArq + ".xlsx");
      s.validResumo = "Planilha validada (" + linhas.length + " linhas): " + resumo.slice(0, 3).map((x) => x.Situação + " " + x.Linhas).join(" · ") + ". O Excel foi baixado.";
    } catch (e) {
      s.validErro = "Não consegui validar a planilha: " + ((e && e.message) || e);
    }
    s.validando = ""; this.render();
  },
  render() {
    const root = document.getElementById("controle-comissao-root");
    if (!root) return;
    const s = this.state, d = s.sit || {};
    const t = Object.assign({}, d.totais || {});
    const w = d.webro;
    const brl = (v) => "R$ " + this.money(v);
    const dataBr = (iso) => { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : "—"; };
    const velho = w && this.diasUteisDesde(w.quando) > 1;
    const aba = s.aba || "disponivel";
    const contEmp = {};
    (d.contratos || []).forEach((c) => { if (c.empreendimento) contEmp[c.empreendimento] = (contEmp[c.empreendimento] || 0) + 1; });
    const emps = Object.keys(contEmp).sort();
    if (s.emp && !contEmp[s.emp]) s.emp = "";
    // 14/12/2026: com um empreendimento escolhido, os cartões somam só os contratos dele (mesma conta do servidor).
    const campoSit = { recebida: "recebido", disponivel: "disponivel", a_receber: "aReceber" };
    if (s.emp) {
      const tf = {};
      this.SIT.forEach(([k]) => {
        const l = (d.contratos || []).filter((c) => c.situacao === k && c.empreendimento === s.emp);
        tf[k] = { n: l.length, valor: l.reduce((a, c) => a + (Number(c[campoSit[k] || "mouraValor"]) || 0), 0) };
      });
      Object.assign(t, tf);
    }
    const L = this.linhasSit();
    // 29/12/2026 (Israel, título 18440): linhas da Webro sem contrato no CV entram no cartão Divergências e na busca;
    // a busca avisa em que outra situação o contrato está.
    const bq = String(s.busca || "").toLowerCase().trim();
    const soW = (d.soWebro || []).filter((x) => !bq || [x.pagador, x.unidade, x.empreendimento].some((y) => String(y || "").toLowerCase().includes(bq)));
    const nSoW = (d.soWebro || []).length, vSoW = (d.soWebro || []).reduce((a, x) => a + (Number(x.valor) || 0), 0);
    let outras = "";
    if (bq) {
      const cont = {};
      (d.contratos || []).forEach((c) => { if (c.situacao !== aba && (!s.emp || c.empreendimento === s.emp) && [c.contrato, c.pagador, c.unidade, c.empreendimento].some((x) => String(x || "").toLowerCase().includes(bq))) cont[c.situacao] = (cont[c.situacao] || 0) + 1; });
      if (aba !== "divergencia" && soW.length) cont.divergencia = (cont.divergencia || 0) + soW.length;
      const l = this.SIT.filter(([k]) => cont[k]).map(([k, n]) => `<a href="#" onclick="ControleComissaoApp.onField('aba','${k}');return false;">${n} (${cont[k]})</a>`);
      if (l.length) outras = `<div class="ccom-aviso ccom-valid">A busca também encontrou em: ${l.join(" · ")}</div>`;
    }
    const selo = { disponivel: "cc-selo-ok", recebida: "cc-selo-neutro", a_receber: "cc-selo-aviso", nao_devida: "cc-selo-neutro", divergencia: "cc-selo-alerta" };
    const nomeSit = Object.fromEntries(this.SIT);
    root.innerHTML = `<div class="ccom-page">
      <div class="ccom-topo"><div><h2>Controle de comissão</h2>
        <p class="ccom-fonte">${w ? `Relatório da Webro de <b>${this.esc(dataBr(w.quando))} ${this.esc(String(w.quando || "").slice(11, 16))}</b>${w.arquivo ? " · " + this.esc(w.arquivo) : ""}${w.por ? " · enviado por " + this.esc(w.por) : ""}` : (s.loading ? "Consultando o CV e o relatório da Webro…" : "Nenhum relatório da Webro enviado ainda.")}
        ${d.cvEm ? ` · CV lido às ${this.esc(new Date(d.cvEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }))}` : ""}</p></div>
        <div class="ccom-acoes"><button type="button" class="btn btn-outline" ${s.validando ? "disabled" : ""} title="Sobe a planilha de baixas da Webro e confere cada valor: comissão da Moura Leite no CV ou parcela do cliente a baixar no contas a receber" onclick="document.getElementById('ccom-baixas-arq').click()">${s.validando ? "Validando…" : "✓ Validar baixas da Webro"}</button>
        <input type="file" id="ccom-baixas-arq" accept=".xlsx,.xls,.csv" hidden onchange="ControleComissaoApp.validarBaixas(this.files && this.files[0]); this.value='';">
        <button type="button" class="btn btn-outline" onclick="ControleComissaoApp.exportarSit()" ${L.length ? "" : "disabled"}>⬇ Exportar Excel</button>
        <button type="button" class="btn btn-primary" ${s.loading ? "disabled" : ""} onclick="ControleComissaoApp.carregarSituacao(true)">${s.loading ? "Consultando…" : "↻ Atualizar do CV"}</button></div></div>
      ${(!w && !s.loading) || velho ? `<div class="ccom-aviso">⚠️ ${w ? "O relatório da Webro tem mais de 1 dia útil." : "Sem relatório da Webro."} Suba o relatório de hoje em <a href="#" onclick="switchTab('recebimentos-webro');return false;">Contas a receber › Recebimentos Webro</a>.</div>` : ""}
      ${d.parcial ? `<div class="ccom-aviso">⚠️ Leitura parcial do CV (${this.esc(String(d.cvLidas || 0))} comissões lidas): o CV demorou. Toque em Atualizar do CV para completar.</div>` : ""}
      ${s.validando ? `<div class="ccom-aviso ccom-valid">⏳ ${this.esc(s.validando)}</div>` : ""}
      ${s.validErro ? `<div class="ccom-aviso">⚠️ ${this.esc(s.validErro)}</div>` : ""}
      ${s.validResumo ? `<div class="ccom-aviso ccom-valid">✓ ${this.esc(s.validResumo)}</div>` : ""}
      ${s.error ? `<div class="tvig-empty">${this.esc(s.error)}</div>` : ""}
      ${s.loading ? `<div class="ml-load"><div class="loading-spinner"></div><div>Cruzando o CV com o relatório da Webro…</div></div>` : ""}
      ${!s.loading && s.sit ? `
      <div class="ccom-empbar"><label for="ccom-emp">Empreendimento</label>
        <select id="ccom-emp" class="form-control" onchange="ControleComissaoApp.onField('emp', this.value)"><option value="">Todos os empreendimentos (${(d.contratos || []).length} contratos)</option>${emps.map((e) => `<option value="${this.esc(e)}"${s.emp === e ? " selected" : ""}>${this.esc(e)} (${contEmp[e]})</option>`).join("")}</select>
        ${s.emp ? `<button type="button" class="btn btn-outline" onclick="ControleComissaoApp.onField('emp','')">Limpar</button><span class="ccom-empnota">Os cartões mostram só este empreendimento.</span>` : ""}</div>
      <div class="ccom-kpis ccom-kpis5">${this.SIT.map(([k, n]) => `<button type="button" class="ccom-kpi ${k}${aba === k ? " on" : ""}" onclick="ControleComissaoApp.onField('aba','${k}')"><span>${n}</span><strong>${brl(((t[k] || {}).valor || 0) + (k === "divergencia" && !s.emp ? vSoW : 0))}</strong><small>${(t[k] || {}).n || 0} contratos${k === "divergencia" && !s.emp && nSoW ? " + " + nSoW + " só na Webro" : ""}</small></button>`).join("")}</div>
      <div class="ccom-filtros ccom-filtros1"><input type="search" class="form-control" placeholder="Buscar cliente, unidade ou contrato" value="${this.esc(s.busca || "")}" oninput="ControleComissaoApp.buscar(this.value)"></div>
      ${outras}
      <div class="cc-scroll"><table class="cc-table ccom-sit">
        <colgroup><col style="width:9%"><col style="width:20%"><col style="width:10%"><col style="width:21%"><col style="width:11%"><col style="width:11%"><col style="width:9%"><col style="width:9%"></colgroup>
        <thead><tr><th>Contrato</th><th>Empreendimento</th><th>Unidade</th><th>Pagador</th><th class="is-right">Comissão Moura (CV)</th><th class="is-right">Valor na Webro</th><th>Situação</th><th>Repasse</th></tr></thead>
        <tbody>${L.map((c) => `<tr title="${this.esc(c.motivo || "")}"><td>${this.esc(c.contrato)}</td><td title="${this.esc(c.empreendimento)}">${this.esc(c.empreendimento || "—")}</td><td>${this.esc(c.unidade || "—")}</td>
          <td title="${this.esc(c.pagador)}">${this.esc(c.pagador || "—")}</td><td class="is-right">${brl(c.mouraValor)}</td><td class="is-right">${c.webroValor ? brl(c.webroValor) : "—"}</td>
          <td><span class="${selo[c.situacao] || ""}">${this.esc(nomeSit[c.situacao] || c.situacao)}</span></td><td>${c.dataRepasse ? this.esc(dataBr(c.dataRepasse)) : "—"}</td></tr>`).join("")
          || '<tr><td colspan="8" style="text-align:center;padding:24px;white-space:normal;">Nenhum contrato nesta situação.</td></tr>'}</tbody>
        ${L.length ? `<tfoot><tr><td colspan="4">Total (${L.length})</td><td class="is-right">${brl(L.reduce((a, c) => a + (c.mouraValor || 0), 0))}</td><td class="is-right">${brl(L.reduce((a, c) => a + (c.webroValor || 0), 0))}</td><td colspan="2"></td></tr></tfoot>` : ""}
      </table></div>
      ${aba === "divergencia" && soW.length ? `<h3 class="tvig-section-title">Linhas Moura Leite na Webro sem contrato no CV (${soW.length})</h3>
        <div class="cc-scroll"><table class="cc-table"><thead><tr><th>Pagador</th><th>Empreendimento</th><th>Unidade</th><th class="is-right">Valor</th><th>Situação</th></tr></thead>
        <tbody>${soW.map((x) => `<tr><td>${this.esc(x.pagador)}</td><td>${this.esc(x.empreendimento)}</td><td>${this.esc(x.unidade)}</td><td class="is-right">${brl(x.valor)}</td><td>${this.esc(x.status)}</td></tr>`).join("")}</tbody></table></div>` : ""}
      ` : ""}
    </div>`;
  },
  buscar(v) { this.state.busca = v; clearTimeout(this._tb); this._tb = setTimeout(() => { this.render(); const i = document.querySelector("#controle-comissao-root input[type=search]"); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250); },

  init() {
    const root = document.getElementById("controle-comissao-root");
    if (!root) return;
    if (!this.state.inited) {
      this.state.competencia = this.defaultCompetencia();
      this.state.inited = true;
    }
    this.render();
    if (!this.state.loading && this.precisaRecarregar()) this.carregarSituacao(false);
  },

  /* 23/12/2026 (Z30): consulta de novo se o relatório da Webro mudou desde a última consulta ou se passou de 30 min. */
  precisaRecarregar() {
    const s = this.state;
    if (!s.sit) return true;
    if (!s.sitEm || Date.now() - s.sitEm > 30 * 60e3) return true;
    let q = "";
    try {
      const W = window.WebroPagamentos;
      q = String((W && W.relatorio && W.relatorio.quando) || "");
      if (!q) { const loc = JSON.parse(localStorage.getItem("crm_webro_relatorio_detalhado_v1") || "null"); q = String((loc && loc.quando) || ""); }
    } catch (e) { q = ""; }
    const atual = String((s.sit.webro && s.sit.webro.quando) || "");
    return !!(q && q > atual);
  }
};

window.ControleComissaoApp = ControleComissaoApp;

document.addEventListener("tabChanged", function (e) {
  if (e.detail === "controle-comissao") ControleComissaoApp.init();
});
