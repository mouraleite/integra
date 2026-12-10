// Título a pagar do Sienge como nível da janela de detalhe (MlDetalhe), 10/12/2026.
// Mesmo molde do título do distrato no Dashboard Comercial: cadastro, apropriação por centro de custo, parcelas
// e os anexos do título (Abrir baixa o arquivo pelo Integra e mostra numa aba nova).
//
// Uso: MlDetalhe.descer(MlTituloPagar.nivel(billId, { titulo: "Título 123", credor: "Nome", nomePlano: (cod) => "nome" }))
// Só lê o Sienge (/bills, /installments, /budget-categories, /attachments, /creditors, /companies); não grava nada.
window.MlTituloPagar = {
  _nomes: {},
  _blobs: [],

  esc(v) { return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); },
  data(d) { return d ? String(d).slice(0, 10).split("-").reverse().join("/") : "—"; },
  rs2(v) { return v == null || !Number.isFinite(Number(v)) ? "—" : "R$ " + Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); },
  pct(v) { return Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%"; },
  hoje() { const h = new Date(); return h.getFullYear() + "-" + String(h.getMonth() + 1).padStart(2, "0") + "-" + String(h.getDate()).padStart(2, "0"); },
  selo(sit) {
    const rot = { paga: "Paga", aberto: "A vencer", vencida: "Vencida", parcial: "Parcialmente paga" }[sit] || sit;
    return `<span class="com-tit-selo is-${sit}">${rot}</span>`;
  },
  ccNome(id) {
    if (!this._cc) {
      this._cc = {};
      try { const l = JSON.parse(localStorage.getItem("crm_cost_centers_data") || "[]"); (Array.isArray(l) ? l : []).forEach((c) => { if (c && c.id != null) this._cc[String(c.id)] = c.name || ""; }); } catch (e) { /* sem cadastro em memória */ }
    }
    const n = this._cc[String(id)];
    return this.esc(String(id == null ? "" : id) + (n ? " - " + n : ""));
  },
  planoNome(cod) {
    const k = String(cod == null ? "" : cod).replace(/\D/g, "");
    let nome = "";
    try { nome = typeof this._nomePlano === "function" ? this._nomePlano(k) || "" : ""; } catch (e) { nome = ""; }
    return this.esc(k + (nome ? " - " + nome : ""));
  },
  /** Nome de empresa ou credor no Sienge (fica guardado na memória). */
  nome(tipo, id) {
    if (id == null || id === "") return Promise.resolve("");
    const k = tipo + "|" + id;
    if (!this._nomes[k]) {
      const rota = tipo === "empresa" ? "/companies/" : "/creditors/";
      this._nomes[k] = window.siengeFetchWithRetry(rota + encodeURIComponent(id), 1).then((r) => (r && (r.name || r.tradeName)) || "", () => "");
    }
    return this._nomes[k];
  },
  campos(pares) {
    return `<div class="com-tit-grade">${pares.filter(Boolean).map(([rot, val, largo]) => `<div class="com-tit-campo${largo ? " is-largo" : ""}"><span>${rot}</span><b>${val == null || val === "" ? "—" : val}</b></div>`).join("")}</div>`;
  },
  mini(cab, linhas, larg) {
    return `<div class="cc-scroll com-tit-mini"><table class="cc-table"><colgroup>${(larg || []).map((w) => (w ? `<col style="width:${w}">` : "<col>")).join("")}</colgroup>
      <thead><tr>${cab.map(([t, cls]) => `<th class="${cls || ""}">${t}</th>`).join("")}</tr></thead>
      <tbody>${linhas.map((l) => `<tr>${l.map(([v, cls]) => `<td class="${cls || ""}">${v}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  },

  /** Anexos do título: [{ id, nome, descricao }] (o Sienge manda o id em "attachmentid"). */
  async anexos(billId) {
    const r = await window.siengeFetchWithRetry("/bills/" + encodeURIComponent(billId) + "/attachments", 1);
    return ((r && r.results) || (Array.isArray(r) ? r : [])).map((a) => ({
      id: a.attachmentid != null ? a.attachmentid : a.attachmentId,
      nome: String(a.name || a.fileName || "anexo"),
      descricao: String(a.description || "").trim()
    })).filter((a) => a.id != null && a.id !== "");
  },

  /** Baixa o anexo pelo proxy do Sienge (com o login do Integra) e abre numa aba nova. */
  async abrirAnexo(billId, anexoId, nome, botao) {
    const aba = window.open("", "_blank"); // abre já no clique (o navegador bloqueia janelas abertas depois de esperar)
    if (botao) { botao.disabled = true; botao.dataset.rot = botao.textContent; botao.textContent = "Abrindo…"; }
    try {
      const base = (window.SIENGE_CONFIG && window.SIENGE_CONFIG.baseUrl) || "/api/sienge-proxy";
      const headers = {};
      if (typeof window.getBasicAuthHeader === "function") headers.Authorization = window.getBasicAuthHeader();
      const res = await fetch(`${base}/bills/${encodeURIComponent(billId)}/attachments/${encodeURIComponent(anexoId)}`, { headers });
      if (!res.ok) throw new Error("o Sienge respondeu " + res.status);
      const tipo = String(res.headers.get("content-type") || "") || (/\.pdf$/i.test(nome) ? "application/pdf" : "application/octet-stream");
      const blob = new Blob([await res.arrayBuffer()], { type: tipo });
      const url = URL.createObjectURL(blob);
      this._blobs.push(url);
      if (this._blobs.length > 10) URL.revokeObjectURL(this._blobs.shift());
      const mostra = /pdf|image|text/i.test(tipo);
      if (aba && mostra) aba.location.href = url;
      else {
        if (aba) aba.close();
        const a = document.createElement("a");
        a.href = url; a.download = nome || "anexo";
        document.body.appendChild(a); a.click(); a.remove();
      }
    } catch (e) {
      if (aba) aba.close();
      alert("Não foi possível abrir o anexo: " + ((e && e.message) || e));
    } finally {
      if (botao) { botao.disabled = false; botao.textContent = botao.dataset.rot || "Abrir"; }
    }
  },

  /** Consultar título completo como mais um nível da mesma janela (10/12/2026, pedido do Marcelo: não sair da tela
   * que abriu o detalhe). Usa ConsultarTituloApp.buscar e corpoHtml, os mesmos da tela Contas a Pagar › Consultar título. */
  consultar(id) {
    if (!window.MlDetalhe) return;
    window.MlDetalhe.descer({
      titulo: "Consultar título " + id,
      carregar: async () => {
        if (!window.ConsultarTituloApp && typeof window.crmCarregarGrupoSobDemanda === "function") await window.crmCarregarGrupoSobDemanda("consultar-titulo");
        const app = window.ConsultarTituloApp;
        if (!app || typeof app.buscar !== "function" || typeof app.corpoHtml !== "function") return { aviso: "Não foi possível carregar o Consultar título agora." };
        await app.buscar(id);
        return { html: `<div class="ctit-page mtp-ctit">${app.corpoHtml()}</div>` };
      }
    });
  },

  /** Nível da janela de detalhe com o título a pagar. extras: { titulo, credor } (texto já conhecido, para o topo). */
  nivel(billId, extras) {
    const x = extras || {};
    if (typeof x.nomePlano === "function") this._nomePlano = x.nomePlano; // nome do plano financeiro (da tela que abriu)
    const id = String(billId == null ? "" : billId).replace(/\D/g, "");
    return {
      titulo: x.titulo || "Título " + id,
      carregar: async () => {
        const get = window.siengeFetchWithRetry;
        if (typeof get !== "function") return { aviso: "Conexão com o Sienge não carregada." };
        if (!id) return { aviso: "Este pagamento não tem título no Sienge (ex.: tarifa ou transferência)." };
        const enc = encodeURIComponent(id);
        const [bill, inst, aprop, anexos] = await Promise.all([
          get("/bills/" + enc, 1).catch(() => null),
          get("/bills/" + enc + "/installments?limit=200", 1).catch(() => null),
          get("/bills/" + enc + "/budget-categories", 1).catch(() => null),
          this.anexos(id).catch(() => null)
        ]);
        if (!bill) return { aviso: `O Sienge não trouxe o título ${this.esc(id)}.` };
        const parc = ((inst && inst.results) || (Array.isArray(inst) ? inst : [])).slice();
        parc.sort((a, b) => (Number(a.installmentNumber) || 0) - (Number(b.installmentNumber) || 0));
        const hoje = this.hoje();
        const semAcento = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
        let valor = 0;
        const linhas = parc.map((p) => {
          const v = Number(p.amount) || 0;
          const s = semAcento(p.situation);
          const sit = /parcial/.test(s) ? "parcial" : (!/nao pag|aberto/.test(s) && /pag/.test(s) ? "paga" : (String(p.dueDate || "") < hoje ? "vencida" : "aberto"));
          valor += v;
          return { alerta: sit === "vencida", title: p.situation ? "Sienge: " + p.situation : "",
            cels: [this.esc(p.installmentNumber || "—"), this.data(p.dueDate), this.rs2(v), this.esc(p.paymentType || "—"), this.selo(sit)] };
        });
        const total = Number(bill.totalInvoiceAmount) || valor;
        const [empresa, credor] = await Promise.all([this.nome("empresa", bill.debtorId), this.nome("credor", bill.creditorId)]);
        const campos = this.campos([
          ["Título", this.esc(id)],
          ["Documento", this.esc([bill.documentIdentificationId, bill.documentNumber].filter(Boolean).join(" "))],
          ["Empresa", this.esc((bill.debtorId != null ? bill.debtorId + " - " : "") + (empresa || ""))],
          ["Credor", this.esc(credor || x.credor || "") + (bill.creditorId != null ? ` <small>(${this.esc(bill.creditorId)})</small>` : "")],
          ["Data de emissão", this.data(bill.issueDate)],
          ["Valor total", this.rs2(total)],
          ["Desconto", this.rs2(Number(bill.discount) || 0)],
          ["Parcelas", String(bill.installmentsNumber || parc.length || "—")],
          bill.notes ? ["Observação", this.esc(bill.notes), true] : null
        ]);
        const ap = (aprop && aprop.results) || [];
        const apHtml = ap.length ? `<h5 class="mtp-h">Apropriação por centro de custo</h5>${this.mini([["Centro de custo"], ["Plano financeiro"], ["Valor", "is-right"], ["Percentual", "is-right"]],
          ap.map((a) => [[this.ccNome(a.costCenterId)], [this.planoNome(a.paymentCategoriesId)], [this.rs2((total * (Number(a.percentage) || 0)) / 100), "is-right"], [this.pct(a.percentage), "is-right"]]), ["", "", "140px", "100px"])}` : "";
        const lista = anexos || [];
        const anHtml = `<h5 class="mtp-h">Anexos${lista.length ? ` (${lista.length})` : ""}</h5>` + (anexos == null
          ? `<p class="ml-det-aviso">Não foi possível ler os anexos agora.</p>`
          : lista.length
            ? `<div class="mtp-anexos">${lista.map((a) => `<div class="mtp-anexo"><span><b>${this.esc(a.nome)}</b>${a.descricao ? ` <small>· ${this.esc(a.descricao)}</small>` : ""}</span><button type="button" class="btn btn-primary mtp-abrir" onclick="MlTituloPagar.abrirAnexo('${this.esc(id)}', ${this.esc(JSON.stringify(String(a.id)))}, ${this.esc(JSON.stringify(a.nome))}, this)">Abrir</button></div>`).join("")}</div>`
            : `<p class="ml-det-aviso">Título sem anexos no Sienge.</p>`);
        const li = document.querySelector('li[data-tab="consultar-titulo"]');
        const pode = (typeof window.hasCrmPerm === "function" && window.hasCrmPerm("sub_fin_cp_consultar_titulo_acessar")) || !!(li && li.style.display !== "none");
        const link = pode ? `<p class="com-tit-nota"><button type="button" class="com-link" onclick="MlTituloPagar.consultar('${this.esc(id)}')">Ver título completo (Consultar título) →</button></p>` : "";
        return {
          html: `<section class="com-tit-bloco">${campos}${apHtml}${anHtml}${link}</section><h4 class="com-tit-h">Parcelas</h4>`,
          colunas: [{ rot: "Parcela", cls: "is-center", larg: "80px" }, { rot: "Vencimento", cls: "is-center", larg: "110px" }, { rot: "Valor", cls: "is-right" }, { rot: "Forma de pagamento", larg: "180px" }, { rot: "Situação", larg: "150px" }],
          linhas,
          total: parc.length ? ["Total", "", this.rs2(valor), "", ""] : null,
          compacto: true,
          vazio: "Título sem parcelas.",
          excel: "Titulo " + id
        };
      }
    };
  }
};
