/* Log dos documentos do Relacionamento que precisam de assinatura. */
const DocAssinaturaApp = {
  COL: "relacionamento_docs_assinatura",
  LS: "crm_docs_assinatura_v1",
  TIPOS: [
    { id: "distrato", label: "Distrato" },
    { id: "cessao", label: "Cessão de direitos" },
    { id: "aditamento", label: "Aditamento" },
    { id: "vencimento", label: "Alteração de vencimento" },
    { id: "terceiros", label: "Autorização de terceiros" },
    { id: "reneg", label: "Confissão de dívida" },
    // 23/12/2026: modelos que já podem ir à Clicksign (Documentos padrões) e não entravam no acompanhamento.
    { id: "permuta", label: "Permuta de lote" },
    { id: "escritura", label: "Escritura" },
    { id: "quitacao", label: "Termo de quitação" },
    { id: "carta", label: "Carta de cobrança" },
    { id: "suspensao", label: "Suspensão / cancelamento" },
    { id: "cec", label: "CEC" },
    { id: "simiq", label: "Termo de simulação do saldo devedor" },
    { id: "deciq", label: "Declaração de saldo devedor" },
    { id: "quifin", label: "Termo de quitação por financiamento" }
  ],
  itens: [],
  vista: "todos",
  tipo: "",
  sortKey: "quando",
  sortDir: "desc",
  carregando: false,
  aviso: "",
  mostrarFinalizados: false,

  esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },

  tipoLabel(id) {
    const t = this.TIPOS.find((x) => x.id === id);
    return t ? t.label : String(id || "Documento");
  },

  eu() {
    const u = (typeof window.crmUsuarioAcesso === "function" && window.crmUsuarioAcesso()) || {};
    const nome = String(u.name || u.nome || u.email || "Usuário").replace(/ no usuário .+$/i, "").trim();
    return {
      userId: String(u.id || u.uid || u.email || nome || ""),
      userName: nome || "Usuário",
      userEmail: String(u.email || "").trim().toLowerCase()
    };
  },

  mesmoUsuario(row) {
    const eu = this.eu();
    if (eu.userEmail && row.userEmail && eu.userEmail === String(row.userEmail).toLowerCase()) return true;
    if (eu.userId && row.userId && String(eu.userId) === String(row.userId)) return true;
    return false;
  },

  /* ---------- Documento em aberto e baixa com aprovação do administrador ----------
     Distrato gerado fica "em aberto" até ser lançado no Sienge ou baixado. Enquanto houver um em aberto
     para o título, não se gera outro. A baixa pede justificativa e só vale depois que o administrador aprova. */
  souAdmin() {
    return typeof window.isCrmSuperAdmin === "function" && window.isCrmSuperAdmin();
  },

  /** Quem gerou o documento (por e-mail, id ou nome do cadastro escolhido). */
  podePedirBaixa(row) {
    if (!row) return false;
    if (this.mesmoUsuario(row)) return true;
    try { return this.souOResponsavel(row); } catch (e) { return false; }
  },

  emAberto(row) {
    return !!row && row.status !== "lancado" && row.status !== "baixado";
  },

  tituloNum(v) {
    return String(v == null ? "" : v).replace(/\D/g, "");
  },

  /** Distrato em aberto do título (o mais recente), lido da lista compartilhada. null quando não há. */
  async distratoAbertoDoTitulo(titulo) {
    return this.documentoAbertoDoTitulo(titulo, "distrato");
  },

  /* 03/12/2026: um documento em aberto por título e tipo (ex.: cessão). Até 24h depois de emitido, quem gerou
     exclui o anterior direto pela lixeira; depois disso, só com baixa aprovada pelo administrador. */
  HORAS_EXCLUIR: 24,

  dentroDoPrazoExcluir(row) {
    const t = Date.parse(row && row.createdAt);
    return Number.isFinite(t) && Date.now() - t <= this.HORAS_EXCLUIR * 3600 * 1000;
  },

  podeExcluirDireto(row) {
    if (!row || !this.emAberto(row) || (row.baixa && row.baixa.status === "pendente")) return false;
    if (!this.dentroDoPrazoExcluir(row)) return false;
    return this.souAdmin() || this.podePedirBaixa(row);
  },

  /** Aviso de documento repetido: diz quem gerou, quando, e o que fazer (excluir até 24h ou pedir baixa). */
  avisoDocumentoAberto(aberto, tipoNome, titulo) {
    const quando = this.quando(aberto.createdAt);
    const pedida = aberto.baixa && aberto.baixa.status === "pendente";
    let passo;
    if (pedida) passo = "A baixa dele já foi pedida e aguarda o administrador. Depois da aprovação, gere o novo.";
    else if (this.podeExcluirDireto(aberto)) passo = "Como ele foi emitido há menos de " + this.HORAS_EXCLUIR + " horas, exclua o anterior em Relacionamento > Documentos para assinar (lixeira da linha) e gere de novo.";
    else if (this.dentroDoPrazoExcluir(aberto)) passo = "Só quem gerou (" + (aberto.userName || "—") + ") pode excluir o anterior nas primeiras " + this.HORAS_EXCLUIR + " horas.";
    else passo = "Ele foi emitido há mais de " + this.HORAS_EXCLUIR + " horas: peça a baixa do anterior em Relacionamento > Documentos para assinar (lixeira da linha), com a justificativa. O administrador precisa aprovar.";
    return "Já existe " + tipoNome + " em aberto para o título " + titulo + ", gerada em " + quando + " por " + (aberto.userName || "—") + ".\n\n" + passo;
  },

  async documentoAbertoDoTitulo(titulo, tipo) {
    const t = this.tituloNum(titulo);
    if (!t) return null;
    let lista = null;
    if (window.DadosCobranca) {
      try {
        lista = await window.DadosCobranca.tabela(this.COL).listar({ filtros: [["titulo", "eq", t]] });
      } catch (e) {
        console.warn("[Assinatura] consulta de distrato em aberto", e);
        lista = null;
      }
    }
    const locais = (this.lerLocal() || []).concat(this.itens || []);
    const todos = (lista || []).concat(locais.filter((r) => r && (!lista || String(r.id || "").indexOf("local-") === 0)));
    const abertos = todos.filter((r) => r && r.tipo === tipo && this.tituloNum(r.titulo) === t && this.emAberto(r));
    abertos.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    return abertos[0] || null;
  },

  /* ---------- Documentos parados (sprint diário e home) ----------
     Distrato e TCD (termo de cessão de direitos) ainda em aberto, gerados há mais de N dias corridos. */
  DIAS_PARADO: 7,

  /** Carrega a lista em segundo plano (uma vez) e repinta a home quando chegar. */
  prepararParados() {
    if ((this.itens && this.itens.length) || this._carregandoParados) return;
    this._carregandoParados = this.garantirItens().then(() => {
      const hd = window.HomeDashboard;
      const box = document.getElementById("home-op-insights-container");
      if (hd && box && box.style.display !== "none" && typeof hd.renderInsights === "function") {
        try { hd.renderInsights(); } catch (e) {}
      }
    }).catch(() => {}).finally(() => { this._carregandoParados = null; });
  },

  parados(user) {
    this.prepararParados();
    const limite = Date.now() - this.DIAS_PARADO * 86400000;
    const email = String((user && user.email) || "").toLowerCase();
    const nome = this.normNome(user && (user.name || user.nome));
    const doUsuario = (r) => {
      if (!user) return true;
      if (email && r.userEmail && email === String(r.userEmail).toLowerCase()) return true;
      return !!(nome && nome.length > 3 && nome === this.normNome(r.userName));
    };
    const lista = (this.itens || []).filter((r) => {
      if (!r || !this.emAberto(r) || (r.tipo !== "distrato" && r.tipo !== "cessao")) return false;
      const t = new Date(r.createdAt || "").getTime();
      return Number.isFinite(t) && t < limite && doUsuario(r);
    });
    return { distrato: lista.filter((r) => r.tipo === "distrato"), cessao: lista.filter((r) => r.tipo === "cessao") };
  },

  diasDesde(iso) {
    const t = new Date(iso || "").getTime();
    return Number.isFinite(t) ? Math.floor((Date.now() - t) / 86400000) : 0;
  },

  /** O documento foi gerado por um operador de cobrança (inclui o back office)? Procura quem gerou no cadastro de usuários. */
  geradoPorOperadorCobranca(r) {
    let users = [];
    try { users = JSON.parse(localStorage.getItem("crm_users") || "[]"); } catch (e) { users = []; }
    if ((!users || !users.length) && window.ConfigUsersApp && Array.isArray(ConfigUsersApp.users)) users = ConfigUsersApp.users;
    const email = String((r && r.userEmail) || "").toLowerCase();
    const nome = this.normNome(r && r.userName);
    const u = (users || []).find((x) => x && ((email && String(x.email || "").toLowerCase() === email)
      || (nome && nome.length > 3 && this.normNome(x.name) === nome)));
    if (!u) return false;
    if (typeof window.isOperadorCobrancaProfile === "function") return window.isOperadorCobrancaProfile(u.profile_name);
    return String(u.profile_name || "").toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "").includes("OPERADOR COBRANCA");
  },

  /** Linhas do sprint: por quem gerou, "x distratos e y TCD com mais de 7 dias". Só operadores de cobrança e back office. */
  linhasSprintParados() {
    const tudo = this.parados(null);
    const porPessoa = new Map();
    tudo.distrato.concat(tudo.cessao).filter((r) => this.geradoPorOperadorCobranca(r)).forEach((r) => {
      const k = String(r.userEmail || r.userName || "—").toLowerCase();
      if (!porPessoa.has(k)) porPessoa.set(k, { nome: r.userName || "—", distrato: 0, cessao: 0 });
      porPessoa.get(k)[r.tipo === "distrato" ? "distrato" : "cessao"] += 1;
    });
    if (!porPessoa.size) return [];
    const plural = (n, s, p) => n + " " + (n === 1 ? s : p);
    const linhas = ["📝 *Documentos para assinar parados há mais de " + this.DIAS_PARADO + " dias*"];
    [...porPessoa.values()].sort((a, b) => (b.distrato + b.cessao) - (a.distrato + a.cessao)).forEach((p) => {
      const partes = [];
      if (p.distrato) partes.push(plural(p.distrato, "distrato", "distratos"));
      if (p.cessao) partes.push(plural(p.cessao, "TCD", "TCD"));
      linhas.push("• " + String(p.nome).toUpperCase() + ": " + partes.join(" e "));
    });
    return linhas;
  },

  modalBaixa(html) {
    let m = document.getElementById("docs-baixa-modal");
    if (!m) {
      m = document.createElement("div");
      m.id = "docs-baixa-modal";
      m.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,0.55);z-index:2147482995;display:flex;align-items:center;justify-content:center;padding:16px;";
      document.body.appendChild(m);
    }
    m.innerHTML = `<div style="background:#fff;width:min(560px,96vw);border-radius:14px;box-shadow:0 24px 60px rgba(0,0,0,0.28);padding:18px;">${html}</div>`;
    m.style.display = "flex";
    return m;
  },

  fecharModalBaixa() {
    const m = document.getElementById("docs-baixa-modal");
    if (m) m.style.display = "none";
  },

  /* Baixa de qualquer documento em aberto (a lixeira da linha): sempre com justificativa.
     Quem não é administrador pede e o administrador aprova; o administrador dá a baixa direto, também justificando.
     O documento não é apagado: fica como "Baixado", com quem pediu, quem decidiu e o porquê. */
  pedirBaixa(id) {
    const chave = decodeURIComponent(String(id || ""));
    const row = (this.itens || []).find((r) => String(r.id) === chave);
    if (!row || !this.emAberto(row)) return;
    if (chave.indexOf("local-") === 0) { alert("Este documento ainda não foi salvo na lista compartilhada. Atualize a tela e tente de novo."); return; }
    if (row.baixa && row.baixa.status === "pendente") { alert("Já existe um pedido de baixa aguardando o administrador para este documento."); return; }
    const admin = this.souAdmin();
    if (!admin && !this.podePedirBaixa(row)) { alert("Só quem gerou o documento (" + (row.userName || "—") + ") pode pedir a baixa."); return; }
    const tipo = this.tipoLabel(row.tipo).toLowerCase();
    const regra = admin
      ? "Como administrador, a baixa vale na hora. O documento fica na lista como Baixado, com a justificativa."
      : "A baixa só vale depois que o administrador aprovar." + (row.tipo === "distrato" ? " Enquanto isso, não é possível gerar outro distrato para este título." : "");
    this.modalBaixa(`
      <h3 style="margin:0 0 6px;color:#105436;font-size:1.05rem;">${admin ? "Dar baixa" : "Pedir baixa"} do ${this.esc(tipo)}</h3>
      <div style="font-size:0.85rem;color:#475569;margin-bottom:10px;">${this.esc(this.nomeExibido(row))} · Título ${this.esc(row.titulo)} · gerado em ${this.esc(this.quando(row.createdAt))} por ${this.esc(row.userName || "—")}</div>
      <div style="font-size:0.82rem;color:#92400e;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:8px 10px;margin-bottom:10px;">${this.esc(regra)}</div>
      <label for="docs-baixa-just" style="font-size:0.72rem;font-weight:700;color:#475569;text-transform:uppercase;">Justificativa (obrigatória)</label>
      <textarea id="docs-baixa-just" rows="4" maxlength="1000" style="width:100%;box-sizing:border-box;margin-top:4px;border:1px solid #cbd5e1;border-radius:8px;padding:8px 10px;font-size:0.88rem;resize:vertical;" placeholder="Por que este documento deve ser baixado? (ex.: valor errado, cliente desistiu, novo cálculo)"></textarea>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">
        <button type="button" class="btn btn-cancel" onclick="DocAssinaturaApp.fecharModalBaixa()">Cancelar</button>
        <button type="button" class="btn btn-primary" id="docs-baixa-enviar" onclick="DocAssinaturaApp.enviarPedidoBaixa('${encodeURIComponent(chave)}')">${admin ? "Dar baixa" : "Pedir baixa"}</button>
      </div>`);
    const t = document.getElementById("docs-baixa-just");
    if (t) t.focus();
  },

  async enviarPedidoBaixa(id) {
    const chave = decodeURIComponent(String(id || ""));
    const row = (this.itens || []).find((r) => String(r.id) === chave);
    const el = document.getElementById("docs-baixa-just");
    const just = String((el && el.value) || "").trim();
    if (!row) return;
    const admin = this.souAdmin();
    if (!admin && !this.podePedirBaixa(row)) { alert("Só quem gerou o documento pode pedir a baixa."); return; }
    if (just.length < 10) { alert("Escreva a justificativa da baixa (pelo menos 10 caracteres)."); if (el) el.focus(); return; }
    const eu = this.eu();
    const agora = new Date().toISOString();
    const baixa = admin
      ? { status: "aprovada", justificativa: just, pedidoPor: eu.userName, pedidoPorEmail: eu.userEmail, pedidoEm: agora, decididoPor: eu.userName, decididoPorEmail: eu.userEmail, decididoEm: agora, motivoRecusa: "" }
      : { status: "pendente", justificativa: just, pedidoPor: eu.userName, pedidoPorEmail: eu.userEmail, pedidoEm: agora };
    const patch = admin ? { baixa: baixa, status: "baixado", baixadoEm: agora } : { baixa: baixa };
    try {
      await window.DadosCobranca.tabela(this.COL).gravar(chave, patch, { merge: true });
    } catch (e) {
      console.error("[Assinatura] pedido de baixa", e);
      alert("Não foi possível gravar o pedido de baixa. Tente de novo.");
      return;
    }
    Object.assign(row, patch);
    this.gravarLocal(this.lerLocal().map((x) => (String(x.id) === chave ? row : x)));
    this.fecharModalBaixa();
    this.pintar();
  },

  /** Recusa da baixa: o motivo vai num pop-up do Integra (antes era a janela do navegador). */
  recusarBaixa(id) {
    if (!this.souAdmin()) return;
    const chave = decodeURIComponent(String(id || ""));
    const row = (this.itens || []).find((r) => String(r.id) === chave);
    if (!row || !row.baixa || row.baixa.status !== "pendente") return;
    this.modalBaixa(`
      <h3 style="margin:0 0 6px;color:#105436;font-size:1.05rem;">Recusar a baixa do ${this.esc(this.tipoLabel(row.tipo).toLowerCase())}</h3>
      <div style="font-size:0.85rem;color:#475569;margin-bottom:10px;">${this.esc(this.nomeExibido(row))} · Título ${this.esc(row.titulo)} · pedida por ${this.esc(row.baixa.pedidoPor || "—")} em ${this.esc(this.quando(row.baixa.pedidoEm))}</div>
      <div style="font-size:0.82rem;color:#334155;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;margin-bottom:10px;"><b>Justificativa do pedido:</b> ${this.esc(row.baixa.justificativa || "—")}</div>
      <label for="docs-baixa-motivo" style="font-size:0.72rem;font-weight:700;color:#475569;text-transform:uppercase;">Motivo da recusa</label>
      <textarea id="docs-baixa-motivo" rows="3" maxlength="1000" style="width:100%;box-sizing:border-box;margin-top:4px;border:1px solid #cbd5e1;border-radius:8px;padding:8px 10px;font-size:0.88rem;resize:vertical;" placeholder="Por que a baixa não foi aceita?"></textarea>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">
        <button type="button" class="btn btn-cancel" onclick="DocAssinaturaApp.fecharModalBaixa()">Cancelar</button>
        <button type="button" class="btn btn-primary" onclick="DocAssinaturaApp.decidirBaixa('${encodeURIComponent(chave)}', false)">Recusar baixa</button>
      </div>`);
    const t = document.getElementById("docs-baixa-motivo");
    if (t) t.focus();
  },

  async decidirBaixa(id, aprovar) {
    if (!this.souAdmin()) { alert("Só o administrador aprova a baixa."); return; }
    const chave = decodeURIComponent(String(id || ""));
    const row = (this.itens || []).find((r) => String(r.id) === chave);
    if (!row || !row.baixa || row.baixa.status !== "pendente") return;
    let motivo = "";
    if (!aprovar) {
      const el = document.getElementById("docs-baixa-motivo");
      motivo = String((el && el.value) || "").trim();
      if (!motivo) { alert("Escreva o motivo da recusa."); if (el) el.focus(); return; }
      this.fecharModalBaixa();
    }
    // 02/12/2026: "Aprovar baixa" aprova direto; o cartão já mostra documento, cliente e justificativa (sem segunda pergunta).
    if (this._decidindoBaixa === chave) return;
    this._decidindoBaixa = chave;
    const eu = this.eu();
    const baixa = Object.assign({}, row.baixa, {
      status: aprovar ? "aprovada" : "recusada",
      decididoPor: eu.userName,
      decididoPorEmail: eu.userEmail,
      decididoEm: new Date().toISOString(),
      motivoRecusa: motivo
    });
    const patch = aprovar ? { baixa: baixa, status: "baixado", baixadoEm: baixa.decididoEm } : { baixa: baixa };
    try {
      await window.DadosCobranca.tabela(this.COL).gravar(chave, patch, { merge: true });
    } catch (e) {
      console.error("[Assinatura] decisão da baixa", e);
      alert("Não foi possível gravar a decisão. Tente de novo.");
      return;
    } finally {
      this._decidindoBaixa = null;
    }
    Object.assign(row, patch);
    this.gravarLocal(this.lerLocal().map((x) => (String(x.id) === chave ? row : x)));
    this.pintar();
    this.repintarPopupBaixas();
  },

  /* ---------- Pop-up do administrador: pedidos de baixa aguardando ----------
     01/12/2026: o pedido de baixa abre um pop-up para o administrador aprovar ou recusar sem ir até a tela.
     Fechar esconde os pedidos mostrados até a próxima entrada; pedido novo abre de novo. */
  BAIXA_VISTOS: "crm_docs_baixa_vistos",

  pedidosBaixaPendentes() {
    return (this.itens || []).filter((r) => r && this.emAberto(r) && r.baixa && r.baixa.status === "pendente")
      .sort((a, b) => String(a.baixa.pedidoEm || "").localeCompare(String(b.baixa.pedidoEm || "")));
  },

  baixasVistas() {
    try { return JSON.parse(sessionStorage.getItem(this.BAIXA_VISTOS) || "[]") || []; } catch (e) { return []; }
  },

  async avisarBaixasAdmin() {
    // 13/12/2026: o pop-up vai só para o ADMINISTRADOR PRINCIPAL; aprovar continua com todo administrador.
    if (!this.souAdmin() || this._avisandoBaixa) return;
    if (typeof window.crmAdminPrincipal === "function" && !window.crmAdminPrincipal()) return;
    if (typeof window.PopupAtivo === "function" && !window.PopupAtivo("baixa-documentos")) return;
    this._avisandoBaixa = true;
    try {
      let nuvem = null;
      try { if (window.DadosCobranca) nuvem = await window.DadosCobranca.tabela(this.COL).listar(); } catch (e) { nuvem = null; }
      if (nuvem) this.itens = this.unir(nuvem, this.lerLocal());
      else await this.garantirItens();
      if (document.getElementById("docs-baixa-pop")) { this.repintarPopupBaixas(); return; }
      const vistos = new Set(this.baixasVistas());
      const lista = this.pedidosBaixaPendentes();
      if (!lista.some((r) => !vistos.has(String(r.id) + "|" + (r.baixa.pedidoEm || "")))) return;
      this.abrirPopupBaixas(lista, false);
    } finally {
      this._avisandoBaixa = false;
    }
  },

  /* ---------- 15/12/2026: distrato permuta, transferência de valores ----------
     Clientes e cônjuges (grupo 1) assinaram → o ADMINISTRADOR PRINCIPAL já pode lançar a restituição na conta de
     adiantamento a cliente e baixar as parcelas do outro contrato. "Baixas feitas" grava a ocorrência e manda o e-mail. */
  PERMUTA_VISTOS: "crm_permuta_transf_vistos",
  // 18/12/2026: também quando o distrato é efetivado (lançado no Sienge) sem passar pela Clicksign, e a permuta
  // marcada sem resumo gravado aparece para o ADM montar o resumo (título destino e parcelas, lidos do Sienge).
  permutaTemResumo(r) { return !!(r && r.permuta && Array.isArray(r.permuta.parcelas) && r.permuta.parcelas.length); },
  permutaPendentes() {
    return (this.itens || []).filter((r) => r && r.tipo === "distrato" && (this.permutaTemResumo(r) || r.isPermuta)
      && ((r.clicksign && r.clicksign.grupo1Em) || r.status === "lancado")
      && !(r.permuta && r.permuta.movimentadoEm) && r.status !== "baixado" && !(r.baixa && r.baixa.status === "aprovada"));
  },
  async avisarTransferenciaPermuta(forcar) {
    if (!this.souAdmin() || this._avisandoPermuta) return;
    if (typeof window.crmAdminPrincipal === "function" && !window.crmAdminPrincipal()) return;
    if (!forcar && typeof window.PopupAtivo === "function" && !window.PopupAtivo("permuta-transferencia")) return;
    this._avisandoPermuta = true;
    try {
      let nuvem = null;
      try { if (window.DadosCobranca) nuvem = await window.DadosCobranca.tabela(this.COL).listar({ filtros: [["tipo", "eq", "distrato"], ["created_at", "gte", new Date(Date.now() - 180 * 864e5).toISOString()]] }); } catch (e) { nuvem = null; }
      // 20/12/2026: antes de listar, confere no Sienge; o que já foi baixado conclui sozinho e sai da lista.
      if (nuvem && (await this.permutaConferirSienge(nuvem))) {
        try { nuvem = await window.DadosCobranca.tabela(this.COL).listar({ filtros: [["tipo", "eq", "distrato"], ["created_at", "gte", new Date(Date.now() - 180 * 864e5).toISOString()]] }); } catch (e) {}
      }
      const lista = (nuvem || this.itens || []).length ? this.permutaPendentesDe(nuvem || this.itens || []) : [];
      if (document.getElementById("permuta-transf-pop")) { this.repintarPermuta(lista); return; }
      let vistos = [];
      try { vistos = JSON.parse(sessionStorage.getItem(this.PERMUTA_VISTOS) || "[]") || []; } catch (e) {}
      if (!forcar && !lista.some((r) => vistos.indexOf(String(r.id)) < 0)) return;
      this.abrirPopupPermuta(lista, false);
    } finally {
      this._avisandoPermuta = false;
    }
  },
  permutaPendentesDe(rows) {
    const antes = this.itens;
    this.itens = rows;
    const l = this.permutaPendentes();
    this.itens = antes;
    this._permutaRows = l;
    return l;
  },
  permutaBrl(v) { return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); },
  permutaData(iso) { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : "—"; },
  itemPermutaHtml(r, previa) {
    const p = r.permuta || {};
    const cs = r.clicksign || {};
    const chave = encodeURIComponent(String(r.id));
    const g1 = (cs.pessoas || []).filter((x) => !/testemunha|representante|anuente|empresa/i.test(String(x.papel || "")));
    const quem = g1.map((x) => this.esc(x.nome || x.email) + (x.papel ? " <span>(" + this.esc(x.papel) + ")</span>" : "")).join(", ");
    const linhas = (p.parcelas || []).map((x) => `<tr>
        <td>${this.esc(x.titulo)}${x.unidade ? "<br><span class=\"ptp-sub\">" + this.esc(x.unidade) + "</span>" : ""}</td>
        <td style="text-align:center">${this.esc(x.parcela)}</td>
        <td style="text-align:center">${this.permutaData(x.vencimento)}</td>
        <td style="text-align:right">${this.permutaBrl(x.valorOriginal)}</td>
        <td style="text-align:right"><b>${this.permutaBrl(x.abatido)}</b></td>
        <td style="text-align:right">${x.parcial ? "Resíduo " + this.permutaBrl(x.novoValor) : "Quitada"}</td>
      </tr>`).join("");
    const todos = cs.concluidoEm ? "<span class=\"ptp-chip verde\">Todos assinaram</span>" : (cs.grupo1Em ? "<span class=\"ptp-chip\">Testemunhas e empresa ainda assinando</span>" : "");
    const situacao = cs.grupo1Em
      ? `✓ Clientes e cônjuges assinaram em ${this.esc(this.quando(cs.grupo1Em))}${quem ? ": " + quem : ""} ${todos}`
      : `✓ Distrato efetivado no Sienge${(r.lancadoEm || r.lancado_em) ? " em " + this.esc(this.quando(r.lancadoEm || r.lancado_em)) : ""}`;
    const topo = `<div class="ptp-topo">
        <span class="ptp-tipo">Distrato permuta</span>
        <div class="ptp-cli"><strong>${this.esc(this.nomeExibido(r))}</strong><span>Título distratado ${this.esc(p.tituloDistratado || r.titulo || "—")}${r.unidade ? " · " + this.esc(r.unidade) : ""}</span></div>
      </div>`;
    if (!this.permutaTemResumo(r)) {
      return `<div class="ptp-item">${topo}
      <div class="ptp-ass">${situacao}</div>
      <div class="ptp-sem">O resumo das parcelas não foi gravado quando o distrato foi gerado. Informe o título que recebe a restituição e as parcelas abatidas: o Integra lê as parcelas no Sienge e monta o resumo.</div>
      <div class="ptp-form">
        <label>Título destino<input type="text" inputmode="numeric" id="ptp-tit-${chave}"></label>
        <label>Da parcela<input type="number" min="1" id="ptp-de-${chave}"></label>
        <label>Até a parcela<input type="number" min="1" id="ptp-ate-${chave}"></label>
        <label>Valor abatido na última (se parcial)<input type="text" inputmode="decimal" placeholder="0,00" id="ptp-parc-${chave}"></label>
        ${previa ? "" : `<button type="button" class="btn btn-primary docs-btn" id="ptp-montar-${chave}" onclick="DocAssinaturaApp.permutaMontarResumo('${chave}')">Montar resumo</button>`}
      </div>
      <span class="ptp-msg" id="ptp-msg-${chave}"></span>
    </div>`;
    }
    const botoes = previa ? "" : `<button type="button" class="btn btn-primary docs-btn" id="ptp-ok-${chave}" onclick="DocAssinaturaApp.permutaBaixasFeitas('${chave}')">Baixas feitas</button>`;
    return `<div class="ptp-item">
      ${topo}
      <div class="ptp-ass">${situacao}</div>
      <table class="cc-table ptp-tab"><thead><tr><th>Título</th><th style="text-align:center">Parcela</th><th style="text-align:center">Vencimento</th><th style="text-align:right">Valor da parcela</th><th style="text-align:right">Baixar</th><th style="text-align:right">Fica</th></tr></thead><tbody>${linhas}</tbody></table>
      <div class="ptp-tot"><span>Restituição lançada na conta de adiantamento a cliente</span><b>${this.permutaBrl(p.valorTotal)}</b></div>
      ${Number(p.sobraDinheiro) > 0.009 ? `<div class="ptp-tot ptp-sobra"><span>Sobra da restituição (segue o distrato)</span><b>${this.permutaBrl(p.sobraDinheiro)}</b></div>` : ""}
      ${botoes ? `<div class="ptp-acoes"><span class="ptp-msg" id="ptp-msg-${chave}">Ao confirmar: ocorrência no cliente e e-mail pela caixa recebimentos@ com os extratos.</span>${botoes}</div>` : ""}
    </div>`;
  },
  abrirPopupPermuta(lista, previa) {
    const antigo = document.getElementById("permuta-transf-pop");
    if (antigo) antigo.remove();
    if (!lista.length) return;
    const pop = document.createElement("div");
    pop.id = "permuta-transf-pop";
    if (previa) pop.dataset.previa = "1";
    pop.setAttribute("role", "dialog");
    pop.style.cssText = "position:fixed;inset:0;z-index:2147482990;display:flex;align-items:center;justify-content:center;background:rgba(12,41,29,0.55);padding:16px;";
    pop.innerHTML = `<style>
        #permuta-transf-pop .ptp-item{display:flex;flex-direction:column;gap:10px;padding:14px 16px;border:1px solid #dbe5df;border-left:4px solid #105436;background:#fff;border-radius:10px;font-size:0.84rem;color:#334155;}
        #permuta-transf-pop .ptp-topo{display:flex;align-items:center;gap:10px;}
        #permuta-transf-pop .ptp-tipo{flex:none;background:#dcfce7;color:#14532d;border-radius:999px;padding:3px 10px;font-size:0.72rem;font-weight:800;text-transform:uppercase;letter-spacing:.04em;}
        #permuta-transf-pop .ptp-cli{display:flex;flex-direction:column;min-width:0;}
        #permuta-transf-pop .ptp-cli strong{color:#0f172a;font-size:0.95rem;}
        #permuta-transf-pop .ptp-cli span,#permuta-transf-pop .ptp-sub,#permuta-transf-pop .ptp-ass span{color:#64748b;font-size:0.76rem;}
        #permuta-transf-pop .ptp-ass{background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:8px 10px;color:#14532d;line-height:1.5;}
        #permuta-transf-pop .ptp-chip{display:inline-block;margin-left:4px;background:#fef3c7;color:#92400e;border-radius:999px;padding:1px 8px;font-size:0.7rem;font-weight:700;}
        #permuta-transf-pop .ptp-chip.verde{background:#dcfce7;color:#14532d;}
        #permuta-transf-pop .ptp-tab{width:100%;font-size:0.8rem;}
        #permuta-transf-pop .ptp-tot{display:flex;justify-content:space-between;gap:10px;background:#f4f7f5;border-radius:8px;padding:8px 10px;}
        #permuta-transf-pop .ptp-tot b{color:#105436;font-size:0.95rem;}
        #permuta-transf-pop .ptp-sobra b{color:#92400e;}
        #permuta-transf-pop .ptp-acoes{display:flex;align-items:center;gap:10px;border-top:1px solid #eef2ef;padding-top:10px;}
        #permuta-transf-pop .ptp-msg{flex:1;color:#64748b;font-size:0.78rem;}
        #permuta-transf-pop .ptp-msg.is-erro{color:#b91c1c;}
        #permuta-transf-pop .ptp-msg.is-ok{color:#14532d;font-weight:700;}
        #permuta-transf-pop .ptp-sem{background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:8px 10px;color:#92400e;line-height:1.5;}
        #permuta-transf-pop .ptp-form{display:flex;flex-wrap:wrap;align-items:flex-end;gap:10px;}
        #permuta-transf-pop .ptp-form label{display:flex;flex-direction:column;gap:3px;font-size:0.74rem;color:#64748b;font-weight:700;}
        #permuta-transf-pop .ptp-form input{width:130px;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:0.85rem;}
      </style>
      <div style="background:#fff;border-radius:12px;width:100%;max-width:780px;max-height:88vh;display:flex;flex-direction:column;box-shadow:0 18px 40px rgba(0,0,0,0.22);">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 18px 0;">
          <h2 style="margin:0;font-size:1.05rem;color:#105436;">Distrato permuta: pode lançar a transferência <span id="permuta-transf-qtd" style="color:#92400e;">(${lista.length})</span></h2>
          <div style="display:flex;gap:8px;">${previa ? "" : "<button type=\"button\" class=\"btn btn-outline\" id=\"permuta-transf-depois\">Lembrar depois</button>"}<button type="button" class="btn btn-fechar" id="permuta-transf-fechar">Fechar</button></div>
        </div>
        <p style="margin:6px 18px 12px;color:#64748b;font-size:0.82rem;">O distrato foi efetivado ou os clientes e cônjuges já assinaram. Lance a restituição na conta de adiantamento a cliente e baixe as parcelas abaixo no Sienge. O documento só arquiva quando todos assinarem.</p>
        <div id="permuta-transf-lista" style="padding:14px 18px 18px;overflow:auto;display:flex;flex-direction:column;gap:10px;background:#f6f8f7;border-top:1px solid #e2e8f0;border-radius:0 0 12px 12px;">${lista.map((r) => this.itemPermutaHtml(r, previa)).join("")}</div>
      </div>`;
    document.body.appendChild(pop);
    const fechar = () => {
      if (!previa) {
        let vistos = [];
        try { vistos = JSON.parse(sessionStorage.getItem(this.PERMUTA_VISTOS) || "[]") || []; } catch (e) {}
        (this._permutaRows || []).forEach((r) => { if (vistos.indexOf(String(r.id)) < 0) vistos.push(String(r.id)); });
        try { sessionStorage.setItem(this.PERMUTA_VISTOS, JSON.stringify(vistos)); } catch (e) {}
      }
      pop.remove();
    };
    pop.querySelector("#permuta-transf-fechar").addEventListener("click", fechar);
    const dep = pop.querySelector("#permuta-transf-depois");
    if (dep) dep.addEventListener("click", fechar);
  },
  repintarPermuta(lista) {
    const pop = document.getElementById("permuta-transf-pop");
    if (!pop || pop.dataset.previa) return;
    if (!lista.length) { pop.remove(); return; }
    const box = pop.querySelector("#permuta-transf-lista");
    const qtd = pop.querySelector("#permuta-transf-qtd");
    if (box) box.innerHTML = lista.map((r) => this.itemPermutaHtml(r, false)).join("");
    if (qtd) qtd.textContent = "(" + lista.length + ")";
  },
  async permutaMontarResumo(chave) {
    const id = decodeURIComponent(chave);
    const r = (this._permutaRows || []).find((x) => String(x.id) === id);
    if (!r) return;
    const val = (k) => String((document.getElementById("ptp-" + k + "-" + chave) || {}).value || "").trim();
    const msg = document.getElementById("ptp-msg-" + chave);
    const bt = document.getElementById("ptp-montar-" + chave);
    const aviso = (t, erro) => { if (msg) { msg.className = "ptp-msg " + (erro ? "is-erro" : "is-ok"); msg.textContent = t; } };
    const titulo = val("tit").replace(/\D/g, "");
    const de = Number(val("de")), ate = Number(val("ate"));
    const parcialTxt = val("parc");
    const parcial = parcialTxt ? Number(parcialTxt.replace(/\./g, "").replace(",", ".")) : 0;
    if (!titulo || !(de > 0) || !(ate >= de)) return aviso("Informe o título destino e o intervalo de parcelas.", true);
    if (parcialTxt && !(parcial > 0)) return aviso("Valor da parcial inválido.", true);
    if (bt) { bt.disabled = true; bt.textContent = "Lendo o Sienge…"; }
    try {
      const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
      const [bill, res] = await Promise.all([
        this.siengeGet("/accounts-receivable/receivable-bills/" + encodeURIComponent(titulo)),
        this.siengeGet("/accounts-receivable/receivable-bills/" + encodeURIComponent(titulo) + "/installments?limit=500")
      ]);
      const inst = this.listaSienge(res).map((i) => ({
        n: Number(i.installmentNumber != null ? i.installmentNumber : i.installmentId),
        due: String(i.dueDate || i.originalDueDate || "").slice(0, 10),
        original: Number(i.originalValue || i.value || 0) || 0,
        saldo: Number(i.currentBalance != null ? i.currentBalance : (i.originalValue || 0)) || 0
      })).filter((i) => i.n >= de && i.n <= ate).sort((a, b) => a.n - b.n);
      if (!inst.length) throw new Error("Não achei as parcelas " + de + " a " + ate + " do título " + titulo + " no Sienge.");
      const unidade = String((bill && (bill.unitName || (Array.isArray(bill.units) && bill.units[0] && (bill.units[0].name || bill.units[0].unitName)))) || "");
      const parcelas = inst.map((i, k) => {
        const ultima = k === inst.length - 1;
        const valor = r2(i.saldo || i.original);
        const abatido = ultima && parcial > 0 ? r2(Math.min(parcial, valor)) : valor;
        const eParcial = abatido < valor - 0.009;
        return { titulo, unidade, parcela: String(i.n), vencimento: i.due, valorOriginal: valor, abatido, parcial: eParcial, novoValor: eParcial ? r2(valor - abatido) : 0 };
      });
      const permuta = Object.assign({}, r.permuta || {}, {
        tituloDistratado: String((r.permuta && r.permuta.tituloDistratado) || r.titulo || ""),
        titulos: [titulo], unidade, valorTotal: r2(parcelas.reduce((s, x) => s + x.abatido, 0)), sobraDinheiro: 0, parcelas,
        montadoPor: (this.eu() || {}).userName || "", montadoEm: new Date().toISOString()
      });
      await window.DadosCobranca.tabela(this.COL).gravar(id, { isPermuta: true, permuta }, { merge: true });
      r.isPermuta = true;
      r.permuta = permuta;
      this.repintarPermuta(this._permutaRows || []);
    } catch (e) {
      if (bt) { bt.disabled = false; bt.textContent = "Montar resumo"; }
      aviso((e && e.message) || "Falha ao montar o resumo.", true);
    }
  },
  async permutaBaixasFeitas(chave) {
    const id = decodeURIComponent(chave);
    const r = (this._permutaRows || []).find((x) => String(x.id) === id);
    if (!r) return;
    const bt = document.getElementById("ptp-ok-" + chave);
    const msg = document.getElementById("ptp-msg-" + chave);
    if (!confirm("Confirma que a restituição foi lançada na conta de adiantamento a cliente e as " + (r.permuta.parcelas || []).length + " parcela(s) foram baixadas no Sienge?\n\nO cliente recebe o e-mail de conclusão com os extratos.")) return;
    if (bt) { bt.disabled = true; bt.textContent = "Registrando…"; }
    try {
      const resp = await fetch("/api/clicksign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "permutaMovimentada", id }) });
      const d = await resp.json().catch(() => ({}));
      if (!resp.ok || !d.ok) throw new Error(d.error || "Não consegui registrar.");
      r.permuta = Object.assign({}, r.permuta, { movimentadoEm: d.movimentadoEm || new Date().toISOString() });
      const txt = d.emailEnviado
        ? (d.emailPara === "operador" ? "Registrado. Cliente sem e-mail no Sienge: os extratos foram para quem gerou o distrato." : "Registrado e e-mail enviado ao cliente com " + d.extratos + " extrato(s).")
        : "Registrado nas ocorrências. O e-mail não saiu: " + (d.emailErro || "erro");
      if (window.showToast) window.showToast(txt, d.emailEnviado ? "success" : "warning");
      if (msg) { msg.className = "ptp-msg " + (d.emailEnviado ? "is-ok" : "is-erro"); msg.textContent = txt; }
      if (bt) bt.remove();
      setTimeout(() => this.repintarPermuta((this._permutaRows || []).filter((x) => !(x.permuta && x.permuta.movimentadoEm))), d.emailEnviado ? 2500 : 6000);
      if (document.getElementById("docs-ass-body") && this.pintar) { try { this.pintar(); } catch (e) {} }
    } catch (e) {
      if (bt) { bt.disabled = false; bt.textContent = "Tentar de novo"; }
      if (msg) { msg.className = "ptp-msg is-erro"; msg.textContent = (e && e.message) || "Falha."; }
    }
  },
  /* ---------- 20/12/2026: conferência no Sienge, aviso a quem gerou e anexo do distrato assinado ---------- */
  /** Pede ao servidor para conferir no Sienge (só leitura) os distratos permuta com resumo ainda não movimentados. */
  async permutaConferirSienge(rows) {
    const ids = (rows || []).filter((r) => r && r.tipo === "distrato" && this.permutaTemResumo(r) && !(r.permuta && r.permuta.movimentadoEm)
      && r.status !== "baixado").map((r) => String(r.id)).filter((id) => id.indexOf("local-") !== 0).slice(0, 20);
    if (!ids.length) return 0;
    try {
      const resp = await fetch("/api/clicksign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "permutaConferir", ids }) });
      const d = await resp.json().catch(() => ({}));
      return (resp.ok && d && d.concluidos) || 0;
    } catch (e) { return 0; }
  },
  PERMUTA_CIENTE_VISTOS: "crm_permuta_ciente_vistos",
  async avisarPermutaConcluida(forcar) {
    if (this._avisandoCiente || !window.DadosCobranca) return;
    const eu = this.eu();
    if (!eu.userEmail) return;
    if (!forcar && typeof window.PopupAtivo === "function" && window.PopupAtivo("permuta-concluida") === false) return;
    this._avisandoCiente = true;
    try {
      const ler = () => window.DadosCobranca.tabela(this.COL).listar({ filtros: [["tipo", "eq", "distrato"], ["created_at", "gte", new Date(Date.now() - 180 * 864e5).toISOString()]] });
      let rows = [];
      try { rows = await ler(); } catch (e) { return; }
      const meus = (rows || []).filter((r) => r && String(r.userEmail || "").toLowerCase() === eu.userEmail);
      if (await this.permutaConferirSienge(meus)) { try { rows = await ler(); } catch (e) {} }
      const lista = (rows || []).filter((r) => r && String(r.userEmail || "").toLowerCase() === eu.userEmail
        && r.permuta && r.permuta.movimentadoEm && !r.permuta.geradorCienteEm);
      this._cienteRows = lista;
      if (document.getElementById("permuta-ciente-pop")) { this.repintarCiente(); return; }
      let vistos = [];
      try { vistos = JSON.parse(sessionStorage.getItem(this.PERMUTA_CIENTE_VISTOS) || "[]") || []; } catch (e) {}
      if (!lista.length || (!forcar && !lista.some((r) => vistos.indexOf(String(r.id)) < 0))) return;
      this.abrirPopupCiente(lista, false);
    } finally {
      this._avisandoCiente = false;
    }
  },
  itemCienteHtml(r, previa) {
    const p = r.permuta || {};
    const chave = encodeURIComponent(String(r.id));
    const linhas = (p.parcelas || []).map((x) => `<tr><td>${this.esc(x.titulo)}</td><td style="text-align:center">${this.esc(x.parcela)}</td><td style="text-align:center">${this.permutaData(x.vencimento)}</td><td style="text-align:right"><b>${this.permutaBrl(x.abatido)}</b></td><td style="text-align:right">${x.parcial ? "Fica " + this.permutaBrl(x.novoValor) : "Quitada"}</td></tr>`).join("");
    const origem = p.origemBaixa === "sienge" ? "confirmadas na conferência do Sienge" : "lançadas por " + this.esc(p.movimentadoPor || "administrador");
    const email = p.emailEnviadoEm
      ? `<div class="pci-ok">✉️ E-mail ${p.emailPara === "operador" ? "enviado para você (cliente sem e-mail no Sienge): repasse ao cliente" : "enviado ao cliente com cópia para você"} em ${this.esc(this.quando(p.emailEnviadoEm))}, com ${Number(p.extratosAnexados) || 0} extrato(s).</div>`
      : `<div class="pci-erro">⚠️ O e-mail ao cliente não saiu${p.emailErro ? ": " + this.esc(p.emailErro) : ""}. Envie o extrato ao cliente.</div>`;
    return `<div class="pci-item">
      <div class="pci-topo"><span class="pci-tipo">Distrato permuta</span><div class="pci-cli"><strong>${this.esc(this.nomeExibido(r))}</strong><span>Título distratado ${this.esc(p.tituloDistratado || r.titulo || "—")}${r.unidade ? " · " + this.esc(this.rotuloUnidade(r)) : ""} · baixas ${origem} em ${this.esc(this.quando(p.movimentadoEm))}</span></div></div>
      <table class="cc-table pci-tab"><thead><tr><th>Título</th><th style="text-align:center">Parcela</th><th style="text-align:center">Vencimento</th><th style="text-align:right">Baixado</th><th style="text-align:right">Situação</th></tr></thead><tbody>${linhas}</tbody></table>
      ${email}
      ${previa ? "" : `<div class="pci-acoes"><span class="pci-msg" id="pci-msg-${chave}">Avise o cliente que as baixas foram concluídas e envie o extrato.</span>
        <button type="button" class="btn btn-outline docs-btn" onclick="DocAssinaturaApp.cienteExtratos('${chave}', this)">Baixar extratos</button>
        <button type="button" class="btn btn-primary docs-btn" id="pci-ok-${chave}" onclick="DocAssinaturaApp.cienteMarcar('${chave}')">Cliente avisado</button></div>`}
    </div>`;
  },
  abrirPopupCiente(lista, previa) {
    const antigo = document.getElementById("permuta-ciente-pop");
    if (antigo) antigo.remove();
    if (!lista.length) return;
    const pop = document.createElement("div");
    pop.id = "permuta-ciente-pop";
    if (previa) pop.dataset.previa = "1";
    pop.setAttribute("role", "dialog");
    pop.style.cssText = "position:fixed;inset:0;z-index:2147482989;display:flex;align-items:center;justify-content:center;background:rgba(12,41,29,0.55);padding:16px;";
    pop.innerHTML = `<style>
        #permuta-ciente-pop .pci-item{display:flex;flex-direction:column;gap:10px;padding:14px 16px;border:1px solid #dbe5df;border-left:4px solid #105436;background:#fff;border-radius:10px;font-size:0.84rem;color:#334155;}
        #permuta-ciente-pop .pci-topo{display:flex;align-items:center;gap:10px;}
        #permuta-ciente-pop .pci-tipo{flex:none;background:#dcfce7;color:#14532d;border-radius:999px;padding:3px 10px;font-size:0.72rem;font-weight:800;text-transform:uppercase;letter-spacing:.04em;}
        #permuta-ciente-pop .pci-cli{display:flex;flex-direction:column;min-width:0;}
        #permuta-ciente-pop .pci-cli strong{color:#0f172a;font-size:0.95rem;}
        #permuta-ciente-pop .pci-cli span{color:#64748b;font-size:0.76rem;}
        #permuta-ciente-pop .pci-tab{width:100%;font-size:0.8rem;}
        #permuta-ciente-pop .pci-ok{background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:8px 10px;color:#14532d;}
        #permuta-ciente-pop .pci-erro{background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:8px 10px;color:#92400e;}
        #permuta-ciente-pop .pci-acoes{display:flex;align-items:center;gap:8px;flex-wrap:wrap;border-top:1px solid #eef2ef;padding-top:10px;}
        #permuta-ciente-pop .pci-msg{flex:1 1 220px;color:#64748b;font-size:0.78rem;}
        #permuta-ciente-pop .pci-msg.is-erro{color:#b91c1c;}
        #permuta-ciente-pop .pci-msg.is-ok{color:#14532d;font-weight:700;}
      </style>
      <div style="background:#fff;border-radius:12px;width:100%;max-width:780px;max-height:88vh;display:flex;flex-direction:column;box-shadow:0 18px 40px rgba(0,0,0,0.22);">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 18px 0;">
          <h2 style="margin:0;font-size:1.05rem;color:#105436;">Baixas concluídas: avise o cliente <span id="permuta-ciente-qtd" style="color:#92400e;">(${lista.length})</span></h2>
          <button type="button" class="btn btn-fechar" id="permuta-ciente-fechar">Fechar</button>
        </div>
        <p style="margin:6px 18px 12px;color:#64748b;font-size:0.82rem;">O contrato distratado foi baixado e as parcelas do outro título receberam a restituição. Avise o cliente e envie o extrato atualizado. Tudo fica nas ocorrências do cliente.</p>
        <div id="permuta-ciente-lista" style="padding:14px 18px 18px;overflow:auto;display:flex;flex-direction:column;gap:10px;background:#f6f8f7;border-top:1px solid #e2e8f0;border-radius:0 0 12px 12px;">${lista.map((r) => this.itemCienteHtml(r, previa)).join("")}</div>
      </div>`;
    document.body.appendChild(pop);
    pop.querySelector("#permuta-ciente-fechar").addEventListener("click", () => {
      if (!previa) {
        let vistos = [];
        try { vistos = JSON.parse(sessionStorage.getItem(this.PERMUTA_CIENTE_VISTOS) || "[]") || []; } catch (e) {}
        (this._cienteRows || []).forEach((r) => { if (vistos.indexOf(String(r.id)) < 0) vistos.push(String(r.id)); });
        try { sessionStorage.setItem(this.PERMUTA_CIENTE_VISTOS, JSON.stringify(vistos)); } catch (e) {}
      }
      pop.remove();
    });
  },
  repintarCiente() {
    const pop = document.getElementById("permuta-ciente-pop");
    if (!pop || pop.dataset.previa) return;
    const lista = this._cienteRows || [];
    if (!lista.length) { pop.remove(); return; }
    const box = pop.querySelector("#permuta-ciente-lista");
    const qtd = pop.querySelector("#permuta-ciente-qtd");
    if (box) box.innerHTML = lista.map((r) => this.itemCienteHtml(r, false)).join("");
    if (qtd) qtd.textContent = "(" + lista.length + ")";
  },
  async cienteExtratos(chave, bt) {
    const r = (this._cienteRows || []).find((x) => String(x.id) === decodeURIComponent(chave));
    const rel = window.RelacionamentoApp;
    if (!r || !rel || typeof rel._extratoTituloPdfBytes !== "function") { alert("Extrato indisponível nesta tela."); return; }
    const p = r.permuta || {};
    const cid = String(p.customerId || r.titularId || "");
    const titulos = [...new Set([p.tituloDistratado || r.titulo].concat(p.titulos || []).map((t) => String(t || "").replace(/\D/g, "")).filter(Boolean))];
    if (bt) { bt.disabled = true; bt.textContent = "Baixando…"; }
    const falhas = [];
    for (const t of titulos) {
      try {
        const bytes = await rel._extratoTituloPdfBytes(cid, t);
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
        a.download = "Extrato " + t + ".pdf";
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      } catch (e) { falhas.push(t); }
    }
    if (bt) { bt.disabled = false; bt.textContent = "Baixar extratos"; }
    if (falhas.length) alert("Não consegui baixar o extrato do título " + falhas.join(", ") + ".");
  },
  async cienteMarcar(chave) {
    const id = decodeURIComponent(chave);
    const bt = document.getElementById("pci-ok-" + chave);
    const msg = document.getElementById("pci-msg-" + chave);
    if (bt) { bt.disabled = true; bt.textContent = "Registrando…"; }
    try {
      const resp = await fetch("/api/clicksign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "permutaCiente", id }) });
      const d = await resp.json().catch(() => ({}));
      if (!resp.ok || !d.ok) throw new Error(d.error || "Não consegui registrar.");
      if (msg) { msg.className = "pci-msg is-ok"; msg.textContent = "Registrado nas ocorrências do cliente."; }
      if (bt) bt.remove();
      setTimeout(() => { this._cienteRows = (this._cienteRows || []).filter((x) => String(x.id) !== id); this.repintarCiente(); }, 1500);
    } catch (e) {
      if (bt) { bt.disabled = false; bt.textContent = "Tentar de novo"; }
      if (msg) { msg.className = "pci-msg is-erro"; msg.textContent = (e && e.message) || "Falha."; }
    }
  },
  previaPopupCiente() {
    this.abrirPopupCiente([{ id: "previa", tipo: "distrato", cliente: "CLIENTE EXEMPLO", titulo: "17183", unidade: "U-14100-B-02",
      permuta: { tituloDistratado: "17183", movimentadoEm: new Date().toISOString(), origemBaixa: "sienge", emailEnviadoEm: new Date().toISOString(), emailPara: "cliente", extratosAnexados: 2,
        parcelas: [{ titulo: "18200", parcela: "5", vencimento: "2027-01-10", abatido: 1030 }, { titulo: "18200", parcela: "6", vencimento: "2027-02-10", abatido: 600, parcial: true, novoValor: 430 }] } }], true);
  },

  /** Distrato assinado por todos na Clicksign: grava o PDF assinado nos anexos da unidade (uma vez só). */
  unidadeDoRegistro(r) {
    const u = String((r && r.unidade) || "").trim().replace(/^Quadra-Lote:\s*/i, "");
    const cc = this.centroDe(r);
    if (/^U-\d+/i.test(u)) {
      const rest = u.replace(/^U-/i, "");
      return cc && rest.indexOf(cc + "-") === 0 ? rest.slice(cc.length + 1) : rest.split("-").slice(1).join("-");
    }
    return u.indexOf(" - ") >= 0 ? u.split(" - ").slice(1).join(" - ").trim() : u;
  },
  async anexarAssinados() {
    if (this._anexandoAssinados || !window.DadosCobranca || typeof window.anexosUploadUnitAttachment !== "function") return;
    const eu = this.eu();
    const principal = typeof window.crmAdminPrincipal === "function" && window.crmAdminPrincipal();
    if (!eu.userEmail && !principal) return;
    this._anexandoAssinados = true;
    try {
      let rows = [];
      try { rows = await window.DadosCobranca.tabela(this.COL).listar({ filtros: [["tipo", "eq", "distrato"], ["extra->clicksign->>envelopeId", "not.is", "null"]] }); } catch (e) { return; }
      const lista = (rows || []).filter((r) => r && r.clicksign && r.clicksign.envelopeId && this.csFechado(r.clicksign) && !r.anexoAssinadoEm
        && (principal || String(r.userEmail || "").toLowerCase() === eu.userEmail));
      for (const r of lista) {
        try {
          const resp = await fetch("/api/clicksign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "arquivo", envelopeId: r.clicksign.envelopeId, qual: "signed" }) });
          if (!resp.ok) continue;
          const bytes = await resp.arrayBuffer();
          const titulo = String(r.titulo || "").replace(/\D/g, "");
          const tag = typeof window.anexosResolveTagName === "function" ? await window.anexosResolveTagName(["DISTRATO ASSINADO", "DISTRATO"]) : "DISTRATO";
          const out = await window.anexosUploadUnitAttachment({
            file: new File([bytes], "Distrato assinado " + titulo + ".pdf", { type: "application/pdf" }),
            tagLabel: tag, sale: { id: titulo, receivableBillId: titulo }, unitName: this.unidadeDoRegistro(r),
            costCenterId: this.centroDe(r), context: "distrato-assinado"
          });
          await window.DadosCobranca.tabela(this.COL).gravar(r.id, { anexoAssinadoEm: new Date().toISOString(), anexoAssinadoArquivo: (out && out.fileName) || "" }, { merge: true });
        } catch (e) { console.warn("[distrato] anexo assinado", e); }
      }
    } finally {
      this._anexandoAssinados = false;
    }
  },

  previaPopupPermuta() {
    const lista = [{ id: "previa", tipo: "distrato", cliente: "CLIENTE EXEMPLO", titulo: "17183", unidade: "Quadra-Lote: 12-08",
      clicksign: { grupo1Em: new Date().toISOString(), pessoas: [{ nome: "CLIENTE EXEMPLO", papel: "Comprador", situacao: "assinou" }, { nome: "CÔNJUGE EXEMPLO", papel: "Cônjuge", situacao: "assinou" }] },
      permuta: { tituloDistratado: "17183", valorTotal: 4120, sobraDinheiro: 0, parcelas: [
        { titulo: "18200", unidade: "Quadra-Lote: 14-02", parcela: "5", vencimento: "2027-01-10", valorOriginal: 1030, abatido: 1030 },
        { titulo: "18200", unidade: "Quadra-Lote: 14-02", parcela: "6", vencimento: "2027-02-10", valorOriginal: 1030, abatido: 1030 },
        { titulo: "18200", unidade: "Quadra-Lote: 14-02", parcela: "7", vencimento: "2027-03-10", valorOriginal: 1030, abatido: 2060 - 1030 },
        { titulo: "18200", unidade: "Quadra-Lote: 14-02", parcela: "8", vencimento: "2027-04-10", valorOriginal: 1030, abatido: 1030 }] } }];
    this.abrirPopupPermuta(lista, true);
  },

  itemPopupBaixaHtml(r, previa) {
    const b = r.baixa || {};
    const chave = encodeURIComponent(String(r.id));
    // 02/12/2026: cartão organizado — tipo e cliente no topo, quem gerou / quem pediu em colunas,
    // justificativa em caixa própria e as ações no rodapé (com o PDF, quando houver).
    const pdf = r.pdfUrl && /^https?:\/\//i.test(String(r.pdfUrl))
      ? `<a class="dbp-pdf" href="${this.esc(r.pdfUrl)}" target="_blank" rel="noopener">Ver documento</a>` : "";
    const botoes = previa ? "" : `<button type="button" class="btn btn-outline docs-btn" onclick="DocAssinaturaApp.recusarBaixa('${chave}')">Recusar</button>
        <button type="button" class="btn btn-primary docs-btn" onclick="DocAssinaturaApp.decidirBaixa('${chave}', true)">Aprovar baixa</button>`;
    const unidade = r.unidade ? " · " + this.esc(r.unidade) : "";
    return `<div class="dbp-item">
      <div class="dbp-topo">
        <span class="dbp-tipo">${this.esc(this.tipoLabel(r.tipo))}</span>
        <div class="dbp-cli"><strong>${this.esc(this.nomeExibido(r))}</strong><span>Título ${this.esc(r.titulo || "—")}${unidade}</span></div>
      </div>
      <div class="dbp-quem">
        <div><small>Documento gerado</small><b>${this.esc(r.userName || "—")}</b><span>${this.esc(this.quando(r.createdAt))}</span></div>
        <div><small>Baixa pedida</small><b>${this.esc(b.pedidoPor || "—")}</b><span>${this.esc(this.quando(b.pedidoEm))}</span></div>
      </div>
      <div class="dbp-just"><small>Justificativa</small>${this.esc(b.justificativa || "—")}</div>
      ${pdf || botoes ? `<div class="dbp-acoes">${pdf}<span class="dbp-esp"></span>${botoes}</div>` : ""}
    </div>`;
  },

  abrirPopupBaixas(lista, previa) {
    const antigo = document.getElementById("docs-baixa-pop");
    if (antigo) antigo.remove();
    if (!lista.length) return;
    const pop = document.createElement("div");
    pop.id = "docs-baixa-pop";
    if (previa) pop.dataset.previa = "1";
    pop.setAttribute("role", "dialog");
    pop.style.cssText = "position:fixed;inset:0;z-index:2147482990;display:flex;align-items:center;justify-content:center;background:rgba(12,41,29,0.55);padding:16px;";
    pop.innerHTML = `<style>
        #docs-baixa-pop .dbp-item{display:flex;flex-direction:column;gap:10px;padding:14px 16px;border:1px solid #dbe5df;border-left:4px solid #d97706;background:#fff;border-radius:10px;font-size:0.84rem;color:#334155;box-shadow:0 1px 2px rgba(15,23,42,0.05);}
        #docs-baixa-pop .dbp-topo{display:flex;align-items:center;gap:10px;}
        #docs-baixa-pop .dbp-tipo{flex:none;background:#fef3c7;color:#92400e;border-radius:999px;padding:3px 10px;font-size:0.72rem;font-weight:800;text-transform:uppercase;letter-spacing:.04em;}
        #docs-baixa-pop .dbp-cli{display:flex;flex-direction:column;min-width:0;}
        #docs-baixa-pop .dbp-cli strong{color:#0f172a;font-size:0.95rem;line-height:1.25;}
        #docs-baixa-pop .dbp-cli span{color:#64748b;font-size:0.78rem;}
        #docs-baixa-pop .dbp-quem{display:grid;grid-template-columns:1fr 1fr;gap:8px;}
        #docs-baixa-pop .dbp-quem>div{background:#f4f7f5;border-radius:8px;padding:8px 10px;display:flex;flex-direction:column;min-width:0;}
        #docs-baixa-pop small{font-size:0.68rem;font-weight:800;text-transform:uppercase;letter-spacing:.04em;color:#105436;}
        #docs-baixa-pop .dbp-quem b{color:#1e293b;font-size:0.82rem;line-height:1.3;margin-top:2px;}
        #docs-baixa-pop .dbp-quem span{color:#64748b;font-size:0.76rem;}
        #docs-baixa-pop .dbp-just{background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:8px 10px;color:#1e293b;line-height:1.45;display:flex;flex-direction:column;gap:2px;}
        #docs-baixa-pop .dbp-just small{color:#92400e;}
        #docs-baixa-pop .dbp-acoes{display:flex;align-items:center;gap:8px;border-top:1px solid #eef2ef;padding-top:10px;}
        #docs-baixa-pop .dbp-esp{flex:1;}
        #docs-baixa-pop .dbp-pdf{color:#105436;font-weight:700;font-size:0.8rem;text-decoration:underline;}
        @media (max-width:520px){#docs-baixa-pop .dbp-quem{grid-template-columns:1fr;}}
      </style>
      <div style="background:#fff;border-radius:12px;width:100%;max-width:640px;max-height:88vh;display:flex;flex-direction:column;box-shadow:0 18px 40px rgba(0,0,0,0.22);">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 18px 0;">
          <h2 style="margin:0;font-size:1.05rem;color:#105436;">Pedidos de baixa de documento <span id="docs-baixa-pop-qtd" style="color:#92400e;">(${lista.length})</span></h2>
          <button type="button" class="btn btn-fechar" id="docs-baixa-pop-fechar">Fechar</button>
        </div>
        <p style="margin:6px 18px 12px;color:#64748b;font-size:0.82rem;">Aprovada, o documento fica como Baixado na lista. A recusa pede o motivo e o documento continua aguardando.</p>
        <div id="docs-baixa-pop-lista" style="padding:14px 18px 18px;overflow:auto;display:flex;flex-direction:column;gap:10px;background:#f6f8f7;border-top:1px solid #e2e8f0;border-radius:0 0 12px 12px;">${lista.map((r) => this.itemPopupBaixaHtml(r, previa)).join("")}</div>
      </div>`;
    document.body.appendChild(pop);
    pop.querySelector("#docs-baixa-pop-fechar").addEventListener("click", () => {
      if (!previa) {
        const vistos = new Set(this.baixasVistas());
        this.pedidosBaixaPendentes().forEach((r) => vistos.add(String(r.id) + "|" + (r.baixa.pedidoEm || "")));
        try { sessionStorage.setItem(this.BAIXA_VISTOS, JSON.stringify([...vistos])); } catch (e) {}
      }
      pop.remove();
    });
  },

  /** Depois de aprovar ou recusar: tira o pedido do pop-up e fecha quando não sobra nenhum. */
  repintarPopupBaixas() {
    const pop = document.getElementById("docs-baixa-pop");
    if (!pop || pop.dataset.previa) return;
    const lista = this.pedidosBaixaPendentes();
    if (!lista.length) { pop.remove(); return; }
    const box = pop.querySelector("#docs-baixa-pop-lista");
    const qtd = pop.querySelector("#docs-baixa-pop-qtd");
    if (box) box.innerHTML = lista.map((r) => this.itemPopupBaixaHtml(r, false)).join("");
    if (qtd) qtd.textContent = "(" + lista.length + ")";
  },

  previaPopupBaixas() {
    let lista = this.pedidosBaixaPendentes();
    if (!lista.length) {
      lista = [{ id: "previa", tipo: "distrato", cliente: "GABRIELA FRANCIELE PIRES DA ROCHA", titulo: "17183", userName: "LETICIA PEREIRA DE OLIVEIRA",
        createdAt: new Date().toISOString(), status: "emitido",
        baixa: { status: "pendente", pedidoPor: "LETICIA PEREIRA DE OLIVEIRA", pedidoEm: new Date().toISOString(), justificativa: "Cliente desistiu do distrato." } }];
    }
    this.abrirPopupBaixas(lista, true);
  },

  processadoHoje(r) {
    if (!r || this.emAberto(r)) return false;
    const quando = r.status === "lancado" ? (r.lancadoEm || r.lancado_em) : (r.baixa && (r.baixa.decididoEm || r.baixa.em));
    if (!quando) return false;
    const d = new Date(typeof quando === "number" ? quando : String(quando));
    return !Number.isNaN(d.getTime()) && d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }) === this.hojeIso();
  },

  situacaoHtml(r) {
    const hoje = this.processadoHoje(r) ? ` <span class="docs-hoje">hoje</span>` : "";
    if (r.status === "lancado") return `<span class="docs-sit is-feito">Lançado no Sienge</span>${hoje}`;
    if (r.status === "baixado") {
      const b = r.baixa || {};
      return `<span class="docs-sit is-feito" title="${this.esc("Baixa aprovada por " + (b.decididoPor || "administrador") + ". Justificativa: " + (b.justificativa || ""))}">Baixado</span>` + hoje;
    }
    const b = r.baixa;
    if (b && b.status === "pendente") {
      return `<span class="docs-sit" style="background:#fef3c7;color:#92400e;" title="${this.esc("Pedida por " + (b.pedidoPor || "") + " em " + this.quando(b.pedidoEm) + ". Justificativa: " + (b.justificativa || ""))}">Baixa pedida</span>`
        + `<small class="docs-just" title="${this.esc(b.justificativa || "")}">${this.esc(b.pedidoPor || "")}: ${this.esc(b.justificativa || "")}</small>`;
    }
    if (b && b.status === "recusada") {
      return `<span class="docs-sit" title="${this.esc("Baixa recusada por " + (b.decididoPor || "") + ": " + (b.motivoRecusa || ""))}">Aguardando · baixa recusada</span>`;
    }
    return `<span class="docs-sit">Aguardando</span>`;
  },

  /** Só a decisão do administrador sobre um pedido pendente. Pedir baixa fica no ícone da lixeira da linha. */
  botoesBaixaHtml(r) {
    if (!r || !this.emAberto(r) || !r.baixa || r.baixa.status !== "pendente" || !this.souAdmin()) return "";
    const chave = encodeURIComponent(String(r.id));
    return `<button type="button" class="btn btn-primary docs-btn" onclick="DocAssinaturaApp.decidirBaixa('${chave}', true)">Aprovar baixa</button>`
      + `<button type="button" class="btn btn-outline docs-btn" onclick="DocAssinaturaApp.recusarBaixa('${chave}')">Recusar</button>`;
  },

  /** Lixeira da linha: documento em aberto pede baixa com justificativa; finalizado o administrador remove da lista. */
  botaoLixeiraHtml(r) {
    const chave = encodeURIComponent(String(r.id));
    if (this.emAberto(r)) {
      const pendente = r.baixa && r.baixa.status === "pendente";
      // Até 24h depois de emitido: quem gerou exclui direto, sem pedir baixa.
      if (this.podeExcluirDireto(r)) {
        return `<button type="button" class="tvig-ico is-danger" title="Excluir (emitido há menos de ${this.HORAS_EXCLUIR} horas, sem precisar pedir baixa)" onclick="DocAssinaturaApp.remover('${chave}')"><i data-lucide="trash-2" style="width:15px;height:15px;"></i></button>`;
      }
      // 01/12/2026: só quem gerou o documento (ou o administrador) pede a baixa.
      if (!pendente && !this.souAdmin() && !this.podePedirBaixa(r)) {
        return `<button type="button" class="tvig-ico is-danger" title="${this.esc("Só quem gerou o documento (" + (r.userName || "—") + ") pode pedir a baixa")}" disabled style="opacity:.35;cursor:not-allowed;"><i data-lucide="trash-2" style="width:15px;height:15px;"></i></button>`;
      }
      const titulo = pendente ? "Baixa já pedida, aguardando o administrador" : (this.souAdmin() ? "Dar baixa (com justificativa)" : "Pedir baixa (com justificativa)");
      return `<button type="button" class="tvig-ico is-danger" title="${titulo}" ${pendente ? "disabled style=\"opacity:.35\"" : ""} onclick="DocAssinaturaApp.pedirBaixa('${chave}')"><i data-lucide="trash-2" style="width:15px;height:15px;"></i></button>`;
    }
    if (!this.souAdmin()) return "";
    return `<button type="button" class="tvig-ico is-danger" title="Remover da lista" onclick="DocAssinaturaApp.remover('${chave}')"><i data-lucide="trash-2" style="width:15px;height:15px;"></i></button>`;
  },

  lerLocal() {
    try {
      const raw = JSON.parse(localStorage.getItem(this.LS) || "[]");
      return Array.isArray(raw) ? raw : [];
    } catch (e) {
      return [];
    }
  },

  gravarLocal(lista) {
    try { localStorage.setItem(this.LS, JSON.stringify(lista.slice(0, 400))); } catch (e) {}
  },

  unir(nuvem, local) {
    const naNuvem = new Set((nuvem || []).map((row) => String(row && row.id || "")).filter(Boolean));
    const map = new Map();
    (local || []).forEach((row) => {
      if (!row) return;
      const id = String(row.id || "");
      if (!id) return;
      if (id.indexOf("local-") !== 0 && !naNuvem.has(id)) return;
      map.set(id, row);
    });
    (nuvem || []).forEach((row) => {
      if (!row) return;
      const id = String(row.id || "");
      if (!id) return;
      map.set(id, row);
    });
    return [...map.values()];
  },

  async registrar(dados) {
    const tipo = String((dados && dados.tipo) || "");
    // 23/12/2026: tipo novo não some mais em silêncio: registra com o próprio nome (o envio à Clicksign já foi feito).
    if (!tipo) return;
    if (!this.TIPOS.some((t) => t.id === tipo)) console.warn("[Assinatura] tipo sem nome na lista:", tipo);
    const eu = this.eu();
    const row = {
      id: "local-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8),
      tipo,
      tipoLabel: this.tipoLabel(tipo),
      cliente: String((dados && dados.cliente) || "").trim() || "—",
      titulo: String((dados && dados.titulo) || "").trim() || "—",
      unidade: String((dados && dados.unidade) || "").trim() || "—",
      arquivo: String((dados && dados.arquivo) || "").trim(),
      centroId: String((dados && dados.centroId) || "").replace(/\D/g, ""),
      centroNome: String((dados && dados.centroNome) || "").trim(),
      titularId: String((dados && dados.titularId) || "").replace(/\D/g, ""),
      titularNome: String((dados && dados.titularNome) || "").trim(),
      cedenteNome: String((dados && (dados.cedenteNome || dados.titularNome)) || "").trim(),
      cessionario: String((dados && dados.cessionario) || "").trim(),
      plano: String((dados && dados.plano) || ""),
      pdfUrl: "",
      userId: eu.userId,
      userName: eu.userName,
      userEmail: eu.userEmail,
      createdAt: new Date().toISOString(),
      status: "aguardando"
    };
    const local = this.lerLocal();
    local.unshift(row);
    this.gravarLocal(local);
    if (this.itens.length) {
      this.itens.unshift(row);
      if (document.getElementById("tab-relacionamento_assinaturas") && document.getElementById("tab-relacionamento_assinaturas").style.display !== "none") {
        this.pintar();
      }
    }
    try {
      if (!window.DadosCobranca) return;
      const novoId = await window.DadosCobranca.tabela(this.COL).criar({
        tipo: row.tipo,
        tipoLabel: row.tipoLabel,
        cliente: row.cliente,
        titulo: row.titulo,
        unidade: row.unidade,
        arquivo: row.arquivo,
        centroId: row.centroId,
        centroNome: row.centroNome,
        titularId: row.titularId,
        titularNome: row.titularNome,
        cedenteNome: row.cedenteNome,
        cessionario: row.cessionario,
        plano: row.plano,
        pdfUrl: "",
        userId: row.userId,
        userName: row.userName,
        userEmail: row.userEmail,
        createdAt: row.createdAt,
        status: row.status
      });
      row.id = novoId;
      const atual = this.lerLocal().map((x) => (x.createdAt === row.createdAt && x.userId === row.userId && x.tipo === row.tipo ? row : x));
      this.gravarLocal(atual);
      await this.guardarPdf(row, dados && dados.bytes);
    } catch (e) {
      console.error("[Assinatura] registro", e);
    }
    return row;
  },

  // O PDF continua no Storage do Firebase (arquivos migram na Fase 4); o pdfUrl é gravado no Supabase.
  async guardarPdf(row, bytes) {
    if (!row || !bytes) return;
    const fx = window.firebaseCollections;
    if (!window.firebaseStorage || !fx || !fx.ref || !fx.uploadBytes || !fx.getDownloadURL) return;
    try {
      const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      const blob = new Blob([u8], { type: "application/pdf" });
      const path = "assinaturas/" + String(row.id).replace(/[^\w\-]+/g, "_") + ".pdf";
      const storageRef = fx.ref(window.firebaseStorage, path);
      await fx.uploadBytes(storageRef, blob, { contentType: "application/pdf" });
      row.pdfUrl = await fx.getDownloadURL(storageRef);
      const atual = this.lerLocal().map((x) => (String(x.id) === String(row.id) ? row : x));
      this.gravarLocal(atual);
      const item = this.itens.find((x) => String(x.id) === String(row.id));
      if (item) item.pdfUrl = row.pdfUrl;
      if (window.DadosCobranca && !String(row.id).startsWith("local-")) {
        await window.DadosCobranca.tabela(this.COL).gravar(row.id, { pdfUrl: row.pdfUrl }, { merge: true });
      }
      if (document.getElementById("docs-ass-body")) this.pintar();
    } catch (e) {
      console.error("[Assinatura] anexo", e);
    }
  },

  centroDe(row) {
    const salvo = String((row && row.centroId) || "").replace(/\D/g, "");
    if (salvo) return salvo;
    const u = String((row && row.unidade) || "");
    const direto = u.match(/^(\d{4,6})\b/);
    if (direto) return direto[1];
    const unidade = u.match(/U-(\d{4,6})/i);
    if (unidade) return unidade[1];
    return "";
  },

  nomeCentro(id) {
    const salvo = (this.itens || []).find((r) => this.centroDe(r) === String(id) && r.centroNome);
    if (salvo && salvo.centroNome) return String(salvo.centroNome);
    const lista = (window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || [];
    const cc = lista.find((c) => String(c.id) === String(id));
    return cc && cc.name ? String(cc.name).toUpperCase() : "";
  },

  async clienteDoTitulo(row) {
    const titulo = String((row && row.titulo) || "").replace(/\D/g, "");
    const lista = window.clientList || [];
    const hit = lista.find((c) => {
      if (!c || !titulo) return false;
      const sale = String(c.saleId || "").replace(/^B-/i, "").split("-")[0].replace(/\D/g, "");
      if (sale === titulo) return true;
      const bills = Array.isArray(c.billIds) ? c.billIds : [];
      return bills.some((b) => String(b || "").replace(/\D/g, "") === titulo);
    });
    if (hit) return hit;
    if (!titulo) return null;
    const bill = await this.siengeGet("/accounts-receivable/receivable-bills/" + encodeURIComponent(titulo));
    if (!bill || typeof bill !== "object") return null;
    const pessoa = bill.customer || bill.client || {};
    const units = bill.units || bill.unit || [];
    const unit = Array.isArray(units) ? units[0] : units;
    return {
      customerId: bill.customerId || bill.clientId || pessoa.id || "",
      saleId: titulo,
      customerName: bill.clientName || bill.customerName || pessoa.name || (row && row.cliente) || "",
      costCenterId: bill.costCenterId || bill.enterpriseId || (unit && (unit.enterpriseId || unit.costCenterId)) || (row && row.centroId) || "",
      unitName: (unit && (unit.name || unit.unitName)) || this.nomeUnidade(row),
      contractId: bill.salesContractId || bill.contractId || "",
      contractNumber: bill.contractNumber || ""
    };
  },

  avalDistrato(row) {
    const titulo = String((row && row.titulo) || "").replace(/\D/g, "");
    if (!titulo || !this._avalDistrato) return null;
    return this._avalDistrato[titulo] || null;
  },

  botaoDistratoHtml(r) {
    if (!r || r.tipo !== "distrato" || !this.emAberto(r)) return "";
    const titulo = String(r.titulo || "").replace(/\D/g, "");
    const chave = encodeURIComponent(String(r.id));
    const aval = this.avalDistrato(r);
    if (aval && aval.ok) {
      return `<button type="button" class="btn btn-primary btn-sm" data-distrato-id="${chave}" data-distrato-titulo="${this.esc(titulo)}" onclick="DocAssinaturaApp.fazerDistrato('${chave}')">Fazer distrato</button>`;
    }
    return `<span class="docs-distrato is-off" data-distrato-id="${chave}" data-distrato-titulo="${this.esc(titulo)}" onmouseenter="DocAssinaturaApp.mostrarCaixaDistrato(this)" onmouseleave="DocAssinaturaApp.esconderCaixaDistrato()"><button type="button" class="btn btn-primary btn-sm" disabled>Fazer distrato</button></span>`;
  },

  caixaDistratoHtml(titulo, aval) {
    const din = typeof window.cancelamentoDinheiro === "function" ? window.cancelamentoDinheiro : (n) => String(n == null ? "—" : n);
    const pct = aval && aval.pct != null
      ? (Number(aval.pct).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%")
      : "—";
    const linha = (rotulo, valor) => `<li><span>${rotulo}</span><b>${this.esc(valor)}</b></li>`;
    const motivos = (aval && aval.motivos || []).map((m) => `<li>${this.esc(m)}</li>`).join("");
    return `<p class="docs-distrato-caixa-t">Título ${this.esc(titulo || "—")}</p>
      <ul class="docs-distrato-sit">
        ${linha("Pago do contrato", pct)}
        ${linha("Valor do contrato", aval && aval.contrato != null ? din(aval.contrato) : "—")}
        ${linha("Valor pago", aval && aval.pago != null ? din(aval.pago) : "—")}
        ${linha("Restituição", aval && aval.restituicao != null ? din(aval.restituicao) : "—")}
        ${linha("Construção", (aval && aval.construcao) || "—")}
      </ul>
      <p class="docs-distrato-porque">Por que o distrato não segue</p>
      <ul class="docs-distrato-motivos">${motivos || "<li>A situação deste título ainda está sendo consultada.</li>"}</ul>`;
  },

  mostrarCaixaDistrato(el) {
    if (!el) return;
    const titulo = el.getAttribute("data-distrato-titulo") || "";
    const aval = this._avalDistrato && this._avalDistrato[titulo];
    let box = document.getElementById("docs-distrato-caixa");
    if (!box) {
      box = document.createElement("div");
      box.id = "docs-distrato-caixa";
      box.className = "docs-distrato-caixa";
      document.body.appendChild(box);
    }
    box.innerHTML = aval
      ? this.caixaDistratoHtml(titulo, aval)
      : `<p class="docs-distrato-caixa-t">Título ${this.esc(titulo || "—")}</p><p class="docs-distrato-porque">Consultando a situação deste título…</p>`;
    box.style.display = "block";
    const r = el.getBoundingClientRect();
    const largura = box.offsetWidth || 340;
    const altura = box.offsetHeight || 180;
    let left = Math.min(window.innerWidth - largura - 8, Math.max(8, r.right - largura));
    let top = r.top - altura - 8;
    if (top < 8) top = Math.min(window.innerHeight - altura - 8, r.bottom + 8);
    box.style.left = left + "px";
    box.style.top = top + "px";
  },

  esconderCaixaDistrato() {
    const box = document.getElementById("docs-distrato-caixa");
    if (box) box.style.display = "none";
  },

  atualizarBotaoDistrato(titulo) {
    const nodes = Array.from(document.querySelectorAll('[data-distrato-titulo="' + titulo + '"]'));
    nodes.forEach((node) => {
      const id = decodeURIComponent(node.getAttribute("data-distrato-id") || "");
      const row = (this.itens || []).find((r) => String(r.id) === id);
      if (!row) return;
      node.outerHTML = this.botaoDistratoHtml(row);
    });
  },

  async avaliarUmDistrato(row) {
    const titulo = String((row && row.titulo) || "").replace(/\D/g, "");
    if (!titulo) return;
    this._avalDistrato = this._avalDistrato || {};
    if (this._avalDistrato[titulo]) return;
    let aval;
    try {
      const client = await this.clienteDoTitulo(row);
      if (!client || !client.customerId || typeof window.cancelamentoMontarExtrato !== "function" || typeof window.cancelamentoPodeSeguir !== "function") {
        aval = { ok: false, motivos: ["Não encontrei o título para calcular o distrato."], construcao: "—", pct: null, pago: null, restituicao: null, contrato: null };
      } else {
        if (!client.costCenterId) client.costCenterId = (row && row.centroId) || this.centroDe(row);
        if (!client.unitName) client.unitName = this.nomeUnidade(row);
        if (!client.saleId) client.saleId = titulo;
        const obra = typeof window.cancelamentoLerConstrucao === "function"
          ? await window.cancelamentoLerConstrucao(client)
          : { temConstrucao: false, incerta: true, texto: "A consulta de construção ainda não retornou." };
        const resumo = await window.cancelamentoMontarExtrato(client);
        const nex = typeof window.clientHasNexCumprida === "function" && window.clientHasNexCumprida(client);
        const pode = window.cancelamentoPodeSeguir({
          contrato: resumo.contrato,
          pago: resumo.pago,
          multa: resumo.multa,
          restituicao: resumo.restituicao,
          pctPago: resumo.pctPago,
          temConstrucao: !!obra.temConstrucao,
          construcaoIncerta: !!obra.incerta,
          nexCumprida: !!nex
        });
        aval = {
          ok: !!pode.ok,
          motivos: pode.motivos || [],
          pct: resumo.pctPago,
          pago: resumo.pago,
          restituicao: resumo.restituicao,
          contrato: resumo.contrato,
          construcao: (obra && obra.texto) || "—"
        };
      }
    } catch (e) {
      aval = { ok: false, motivos: ["Não foi possível consultar a situação deste título."], construcao: "—", pct: null, pago: null, restituicao: null, contrato: null };
    }
    this._avalDistrato[titulo] = aval;
    this.atualizarBotaoDistrato(titulo);
  },

  avaliarDistratosVisiveis() {
    const rows = this.visiveis().filter((r) => r && r.tipo === "distrato" && r.status !== "lancado");
    const novos = [];
    this._avalAndamento = this._avalAndamento || {};
    rows.forEach((r) => {
      const titulo = String(r.titulo || "").replace(/\D/g, "");
      if (!titulo || (this._avalDistrato && this._avalDistrato[titulo]) || this._avalAndamento[titulo]) return;
      this._avalAndamento[titulo] = true;
      novos.push(r);
    });
    if (!novos.length) return;
    this._filaAval = (this._filaAval || []).concat(novos);
    if (this._consumindoAval) return;
    this._consumindoAval = this.consumirAvaliacoes().finally(() => { this._consumindoAval = null; });
  },

  async consumirAvaliacoes() {
    try {
      if (typeof window.ensureFilaSignalsIndex === "function") await window.ensureFilaSignalsIndex();
    } catch (e) {}
    while (this._filaAval && this._filaAval.length) {
      const lote = this._filaAval.splice(0, 3);
      await Promise.all(lote.map((row) => this.avaliarUmDistrato(row)));
    }
  },

  async fazerDistrato(id) {
    const chave = decodeURIComponent(String(id || ""));
    const row = (this.itens || []).find((r) => String(r.id) === chave);
    if (!row || row.tipo !== "distrato" || row.status === "lancado") return;
    const aval = this.avalDistrato(row);
    if (!aval || !aval.ok) return;
    const client = await this.clienteDoTitulo(row);
    if (!client || !client.customerId) {
      alert("Não encontrei o título " + (row.titulo || "") + " para calcular o distrato.");
      return;
    }
    if (typeof window.abrirAvaliacaoDoContrato !== "function") {
      alert("A avaliação do distrato ainda não carregou. Atualize a página.");
      return;
    }
    window.abrirAvaliacaoDoContrato({
      customerId: client.customerId,
      titulo: String(row.titulo || client.saleId || "").replace(/\D/g, ""),
      saleId: client.saleId || String(row.titulo || "").replace(/\D/g, ""),
      nome: client.customerName || row.cliente || "",
      customerName: client.customerName || row.cliente || "",
      costCenterId: client.costCenterId || row.centroId || "",
      unitName: client.unitName || this.nomeUnidade(row),
      unidade: row.unidade || "",
      contractId: client.contractId || "",
      contrato: client.contractNumber || ""
    });
  },

  consultar(id) {
    const chave = decodeURIComponent(String(id || ""));
    const row = (this.itens || []).find((r) => String(r.id) === chave);
    if (row && row.pdfUrl) {
      window.open(row.pdfUrl, "_blank", "noopener");
      return;
    }
    alert("Este PDF não ficou salvo para consulta. Ele foi gerado só no computador de quem criou. Os próximos documentos ficam disponíveis neste botão.");
  },

  async remover(id) {
    const chave = decodeURIComponent(String(id || ""));
    const row = (this.itens || []).find((r) => String(r.id) === chave);
    if (!row) return;
    // Documento em aberto só sai direto até 24h depois de emitido (quem gerou); depois, só com baixa aprovada.
    if (this.emAberto(row) && !this.podeExcluirDireto(row) && !this.souAdmin()) {
      alert("Este documento foi emitido há mais de " + this.HORAS_EXCLUIR + " horas e não pode ser excluído direto. Use Pedir baixa: o administrador aprova a baixa com a justificativa.");
      return;
    }
    const msg = this.emAberto(row)
      ? "Excluir " + this.tipoLabel(row.tipo) + " de " + (row.cliente || "este cliente") + " (título " + (row.titulo || "—") + ")? Depois disso dá para gerar um novo."
      : "Remover " + this.tipoLabel(row.tipo) + " de " + (row.cliente || "este cliente") + " da lista?";
    const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm(msg) : confirm(msg);
    if (!ok) return;
    this.itens = this.itens.filter((r) => String(r.id) !== chave);
    this.gravarLocal(this.lerLocal().filter((r) => String(r.id) !== chave));
    this.pintar();
    if (chave.indexOf("local-") === 0) return;
    try {
      if (window.DadosCobranca) await window.DadosCobranca.tabela(this.COL).excluir(chave);
    } catch (e) {
      console.error("[Assinatura] excluir", e);
    }
    // O PDF ainda está no Storage do Firebase.
    const fx = window.firebaseCollections;
    try {
      if (fx && fx.deleteObject && fx.ref && window.firebaseStorage) {
        const path = "assinaturas/" + chave.replace(/[^\w\-]+/g, "_") + ".pdf";
        await fx.deleteObject(fx.ref(window.firebaseStorage, path));
      }
    } catch (e) {}
  },

  async carregar() {
    this.carregando = true;
    this.atualizando = true;
    this.aviso = "";
    this.pintar();
    let nuvem = [];
    try {
      if (window.DadosCobranca) {
        nuvem = await window.DadosCobranca.tabela(this.COL).listar();
      } else {
        this.aviso = "A lista compartilhada ainda não respondeu. Os documentos desta máquina continuam visíveis.";
      }
    } catch (e) {
      console.error("[Assinatura] leitura", e);
      this.aviso = "Não consegui ler a lista compartilhada. Os documentos desta máquina continuam visíveis.";
    }
    this.itens = this.unir(nuvem, this.lerLocal());
    if (nuvem.length || !this.aviso) this.gravarLocal(this.itens);
    this.carregando = false;
    this.pintar();
    try { await this.reconciliarDistratos(); } catch (e) {}
    this.atualizando = false;
    this.atualizadoEm = Date.now();
    if (document.getElementById("docs-ass-body")) this.pintar();
  },

  abrir() {
    const root = document.getElementById("relacionamento-assinaturas-root");
    if (!root) return;
    if (!root.dataset.pronto) {
      root.dataset.pronto = "1";
      root.innerHTML = `<div id="docs-ass-body"></div>`;
    }
    this.carregar();
    // Com a tela aberta, confere de novo no Sienge a cada 5 minutos.
    if (!this._timer) {
      this._timer = setInterval(() => {
        const tab = document.getElementById("tab-relacionamento_assinaturas");
        if (tab && tab.style.display !== "none" && !this.atualizando && !document.hidden) this.carregar();
      }, 5 * 60 * 1000);
    }
  },

  setVista(id) {
    this.vista = id === "meus" ? "meus" : "todos";
    this.pintar();
  },

  setTipo(id) {
    this.tipo = String(id || "");
    this.pintar();
  },

  // 28/12/2026 (pedido do Israel): uma busca só, por nome do cliente ou número do título.
  // Com busca, procura também nos finalizados, para achar o documento de qualquer data.
  setBusca(txt) {
    this.busca = String(txt || "");
    clearTimeout(this._buscaT);
    this._buscaT = setTimeout(() => {
      const el = document.getElementById("docs-busca");
      const pos = el ? el.selectionStart : null;
      this.pintar();
      const novo = document.getElementById("docs-busca");
      if (novo) { novo.focus(); if (pos != null) try { novo.setSelectionRange(pos, pos); } catch (e) {} }
    }, 200);
  },

  casaBusca(row) {
    const sem = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const q = sem(this.busca).trim();
    if (!q) return true;
    const dig = q.replace(/\D/g, "");
    if (dig && dig === q.replace(/\s/g, "")) return String((row && row.titulo) || "").replace(/\D/g, "").indexOf(dig) >= 0;
    const nome = sem((row && row.cliente) || "") + " " + sem(typeof this.nomeExibido === "function" ? this.nomeExibido(row) : "");
    return q.split(/\s+/).every((p) => nome.indexOf(p) >= 0);
  },

  setFinalizados(on) {
    this.mostrarFinalizados = !!on;
    this.pintar();
  },

  toggleSort(key) {
    if (this.sortKey === key) this.sortDir = this.sortDir === "asc" ? "desc" : "asc";
    else {
      this.sortKey = key;
      this.sortDir = key === "quando" ? "desc" : "asc";
    }
    this.pintar();
  },

  visiveis() {
    return this.itens.filter((row) => {
      // 11/12/2026: o que foi processado hoje continua na lista (com o selo "hoje"), mesmo sem "Mostrar finalizados".
      // 20/12/2026: documento na Clicksign aparece mesmo já lançado no Sienge: com assinatura em andamento ou com um filtro da Clicksign escolhido.
      const naCs = !!(row && row.clicksign && row.clicksign.envelopeId);
      const csAberta = naCs && !this.csFechado(row.clicksign) && row.clicksign.status !== "canceled" && row.clicksign.status !== "refused";
      const buscando = !!String(this.busca || "").trim();
      if (buscando && !this.casaBusca(row)) return false;
      if (row && !buscando && !this.emAberto(row) && !this.mostrarFinalizados && !this.processadoHoje(row) && !csAberta && !(naCs && this.filtroCs)) return false;
      if (this.tipo && row.tipo !== this.tipo) return false;
      if (this.vista === "meus" && !this.mesmoUsuario(row)) return false;
      return true;
    });
  },

  rotuloUnidade(row) {
    const u = String((row && row.unidade) || "").trim();
    if (!u || u === "—") return "—";
    return u.replace(/^U-/i, "");
  },

  nomeUnidade(row) {
    const u = String((row && row.unidade) || "").trim();
    const cc = this.centroDe(row);
    if (/^U-\d+/i.test(u)) {
      const rest = u.replace(/^U-/i, "");
      if (cc && rest.indexOf(cc + "-") === 0) return rest.slice(cc.length + 1).replace(/-/g, " ");
      const partes = rest.split("-");
      return partes.slice(1).join("-").replace(/-/g, " ") || rest;
    }
    if (u.indexOf(" - ") >= 0) return u.split(" - ").slice(1).join(" - ").trim();
    return u;
  },

  normUn(v) {
    return String(v || "").replace(/[\s-]+/g, "").toUpperCase();
  },

  async temDistratoGravado(row) {
    if (!row || row.tipo !== "distrato") return false;
    const centro = this.centroDe(row);
    const un = this.normUn(this.nomeUnidade(row));
    const titulo = String(row.titulo || "").replace(/\D/g, "");
    if (centro && typeof window.anexosLoadMapaEnvios === "function") {
      this._mapas = this._mapas || {};
      if (!this._mapas[centro]) this._mapas[centro] = await window.anexosLoadMapaEnvios(centro);
      const mapa = this._mapas[centro] || {};
      const noIntegra = Object.keys(mapa).some((k) => {
        const rec = mapa[k];
        if (!rec || String(rec.tag || k.split("_").pop() || "").toUpperCase() !== "DISTRATO") return false;
        const nome = this.normUn(rec.unitName || rec.unidade || "");
        const ids = [rec.contractId, rec.contractNumber, rec.receivableBillId, rec.titulo].map((v) => String(v || "").replace(/\D/g, ""));
        if (titulo && ids.indexOf(titulo) >= 0) return true;
        return !!(un && nome && (nome === un || nome.indexOf(un) >= 0 || un.indexOf(nome) >= 0));
      });
      if (noIntegra) return true;
    }
    if (!centro || !un || typeof window.anexosFindSiengeUnitId !== "function" || typeof window.siengeFetchWithRetry !== "function") return false;
    const cacheKey = centro + "|" + un;
    this._siengeDistrato = this._siengeDistrato || {};
    if (Object.prototype.hasOwnProperty.call(this._siengeDistrato, cacheKey)) return this._siengeDistrato[cacheKey];
    let achou = false;
    try {
      const unitId = await window.anexosFindSiengeUnitId(null, centro, this.nomeUnidade(row));
      if (!unitId) return false;
      const res = await window.siengeFetchWithRetry("/units/" + encodeURIComponent(unitId) + "/attachments?limit=200&offset=0");
      const rows = (res && (res.results || res.data)) || (Array.isArray(res) ? res : []);
      achou = (Array.isArray(rows) ? rows : []).some((a) => /DISTRATO/i.test(String((a && (a.description || a.name || a.fileName)) || "")));
      this._siengeDistrato[cacheKey] = achou;
    } catch (e) {}
    return achou;
  },

  async tituloBaixadoNoSienge(row) {
    if (!row || row.tipo !== "distrato") return false;
    const billId = String(row.titulo || "").replace(/\D/g, "");
    if (!billId || typeof window.siengeFetchWithRetry !== "function") return false;
    this._baixaDistrato = this._baixaDistrato || {};
    if (Object.prototype.hasOwnProperty.call(this._baixaDistrato, billId)) return this._baixaDistrato[billId];
    let achou = false;
    try {
      let bill = null;
      try {
        bill = await window.siengeFetchWithRetry("/accounts-receivable/receivable-bills/" + encodeURIComponent(billId), 1);
      } catch (e) {
        const status = Number(e && e.status) || 0;
        const msg = String((e && e.message) || e || "");
        if (status === 404 || /\b404\b/.test(msg)) {
          this._baixaDistrato[billId] = false;
          return false;
        }
        throw e;
      }
      if (bill && typeof bill === "object") {
        const sit = String(bill.status || bill.situation || "").toUpperCase();
        const cancel = bill.cancellationDate || bill.revokedDate || bill.revokedBillReceivableDate || bill.cancelDate;
        if ((bill.active === false && !bill.payOffDate && !bill.payoffDate) || sit === "CANCELED" || sit === "DISTRATO" || cancel) achou = true;
        if (!achou) {
          const res = await window.siengeFetchWithRetry("/accounts-receivable/receivable-bills/" + encodeURIComponent(billId) + "/installments?limit=200", 1);
          const inst = (res && res.results) || (Array.isArray(res) ? res : []);
          let aberto = 0;
          let baixa = false;
          inst.forEach((p) => {
            aberto += Number(p && (p.currentBalance != null ? p.currentBalance : p.balanceDue)) || 0;
            ((p && p.receipts) || []).forEach((rc) => {
              const off = typeof window.isWriteOffReceipt === "function"
                ? window.isWriteOffReceipt(rc)
                : /distrat|cancel/.test(String((rc && (rc.type || rc.receiptType || "")) || "").toLowerCase());
              if (off) baixa = true;
            });
          });
          if (baixa && aberto <= 0.009) achou = true;
        }
        if (!achou && bill.customerId) {
          const res = await window.siengeFetchWithRetry("/sales-contracts?customerId=" + encodeURIComponent(bill.customerId) + "&situation=3&limit=200", 1);
          const lista = (res && res.results) || [];
          achou = lista.some((c) => String(c.receivableBillId || "").replace(/\D/g, "") === billId);
        }
      }
    } catch (e) {}
    this._baixaDistrato[billId] = achou;
    return achou;
  },

  normNome(s) {
    return String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Za-z0-9 ]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toUpperCase();
  },

  mesmoNome(a, b) {
    const x = this.normNome(a);
    const y = this.normNome(b);
    if (!x || !y || x === "—" || y === "—") return false;
    if (x === y) return true;
    const curto = x.length <= y.length ? x : y;
    const longo = x.length <= y.length ? y : x;
    return curto.length >= 8 && longo.indexOf(curto) === 0;
  },

  /** Nome do cedente gravado na geração: o titular do título naquele instante. */
  nomeCedente(row) {
    return String((row && (row.cedenteNome || row.titularNome)) || "").trim();
  },

  /* Cessões que o Sienge já concluiu e a troca de titular não apareceu na consulta. */
  CESSOES_CONCLUIDAS: {
    "6306": "2026-10-21T12:00:00-03:00",
    "16303": "2026-10-26T12:00:00-03:00"
  },

  cessaoConcluidaEm(row) {
    const titulo = String((row && row.titulo) || "").replace(/\D/g, "");
    return this.CESSOES_CONCLUIDAS[titulo] || "";
  },

  /** A cessão foi feita quando o titular do título deixou de ser o cedente gravado. */
  cessaoMudou(row, atual) {
    if (!row || !atual) return false;
    const salvo = String(row.titularId || "").replace(/\D/g, "");
    const agora = String(atual.id || "").replace(/\D/g, "");
    if (salvo && agora) return salvo !== agora;
    const base = this.nomeCedente(row) || String(row.cliente || "").trim();
    if (!base || !atual.nome) return false;
    return !this.mesmoNome(base, atual.nome);
  },

  planoDeParcelas(lista) {
    return (lista || []).map((p) => {
      if (!p) return "";
      const id = String(p.installmentId != null ? p.installmentId : (p.installmentNumber != null ? p.installmentNumber : ""));
      const due = String(p.dueDate || p.originalDueDate || "").slice(0, 10);
      const valor = Number(p.originalValue != null ? p.originalValue : (p.originalAmount != null ? p.originalAmount : (p.amount || 0))) || 0;
      return [id, due, valor.toFixed(2)].join(":");
    }).filter(Boolean).sort().join("|");
  },

  datasRemade(lista) {
    const keys = ["remadeDate", "calculationDate", "date", "generatedDate", "negotiationDate", "generationDate", "createdAt", "registerDate"];
    const out = [];
    (lista || []).forEach((item) => {
      if (!item || typeof item !== "object") return;
      for (let i = 0; i < keys.length; i++) {
        const d = String(item[keys[i]] || "").slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
          out.push(d);
          break;
        }
      }
    });
    return out;
  },

  datasGeracaoParcelas(lista) {
    const keys = ["generationDate", "generatedDate", "remadeDate", "remadeInstallmentsDate", "createdDate"];
    const out = [];
    (lista || []).forEach((p) => {
      if (!p) return;
      keys.forEach((k) => {
        const d = String(p[k] || "").slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(d)) out.push(d);
      });
    });
    return out;
  },

  /** Reparcelamento no dia do documento ou depois, ou plano de parcelas diferente do gravado. */
  aditamentoMudou(row, datas, planoAtual) {
    const dia = String((row && row.createdAt) || "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(dia) && (datas || []).some((d) => String(d).slice(0, 10) >= dia)) return true;
    const salvo = String((row && row.plano) || "");
    const atual = String(planoAtual || "");
    return !!(salvo && atual && salvo !== atual);
  },

  async siengeGet(path) {
    if (typeof window.siengeFetchWithRetry !== "function") return null;
    try {
      return await window.siengeFetchWithRetry(path, 1);
    } catch (e) {
      return null;
    }
  },

  listaSienge(res) {
    if (Array.isArray(res)) return res;
    return (res && (res.results || res.data)) || [];
  },

  async titularAtual(billId) {
    this._titularBill = this._titularBill || {};
    if (Object.prototype.hasOwnProperty.call(this._titularBill, billId)) return this._titularBill[billId];
    const bill = await this.siengeGet("/accounts-receivable/receivable-bills/" + encodeURIComponent(billId));
    if (!bill || typeof bill !== "object") {
      this._titularBill[billId] = null;
      return null;
    }
    const pessoa = bill.customer || bill.client || {};
    const id = String(bill.customerId || bill.clientId || pessoa.id || pessoa.customerId || pessoa.clientId || "").replace(/\D/g, "");
    let nome = String(bill.clientName || bill.customerName || pessoa.name || pessoa.clientName || "").trim();
    if (!nome && id) {
      const cli = await this.siengeGet("/customers/" + encodeURIComponent(id));
      nome = String((cli && (cli.name || cli.clientName)) || "").trim();
    }
    const atual = id ? { id: id, nome: nome } : null;
    this._titularBill[billId] = atual;
    return atual;
  },

  async cessaoLancadaNoSienge(row) {
    if (!row || row.tipo !== "cessao") return false;
    const billId = String(row.titulo || "").replace(/\D/g, "");
    if (!billId) return false;
    const atual = await this.titularAtual(billId);
    return this.cessaoMudou(row, atual);
  },

  async aditamentoLancadoNoSienge(row) {
    if (!row || row.tipo !== "aditamento") return false;
    const billId = String(row.titulo || "").replace(/\D/g, "");
    if (!billId) return false;
    const remade = await this.siengeGet("/remade-installments?billReceivableId=" + encodeURIComponent(billId));
    const datas = this.datasRemade(this.listaSienge(remade));
    let planoAtual = "";
    let datasParcela = [];
    if (row.plano || !datas.length) {
      const res = await this.siengeGet("/accounts-receivable/receivable-bills/" + encodeURIComponent(billId) + "/installments?limit=200");
      const inst = this.listaSienge(res);
      if (inst.length) {
        planoAtual = this.planoDeParcelas(inst);
        datasParcela = this.datasGeracaoParcelas(inst);
      }
    }
    return this.aditamentoMudou(row, datas.concat(datasParcela), planoAtual);
  },

  async marcarLancado(row, quando) {
    if (!row || row.status === "lancado") return;
    row.status = "lancado";
    row.lancadoEm = quando || new Date().toISOString();
    const id = String(row.id || "");
    const patch = { status: "lancado", lancadoEm: row.lancadoEm };
    this.gravarLocal(this.lerLocal().map((x) => (String(x.id) === id ? Object.assign({}, x, patch) : x)));
    if (!window.DadosCobranca || id.indexOf("local-") === 0) return;
    try { await window.DadosCobranca.tabela(this.COL).gravar(id, patch, { merge: true }); } catch (e) {}
  },

  async reconciliarDistratos() {
    if (this._reconciliando) return this._reconciliando;
    const pendentes = (this.itens || []).filter((r) => r && r.status !== "lancado" && (r.tipo === "distrato" || r.tipo === "cessao" || r.tipo === "aditamento"));
    this._reconciliando = (async () => {
      for (let i = 0; i < pendentes.length; i++) {
        const row = pendentes[i];
        let gravado = false;
        try {
          if (row.tipo === "distrato") {
            gravado = await this.tituloBaixadoNoSienge(row);
            if (!gravado) gravado = await this.temDistratoGravado(row);
          } else if (row.tipo === "cessao") {
            const concluidaEm = this.cessaoConcluidaEm(row);
            if (concluidaEm) {
              await this.marcarLancado(row, concluidaEm);
              continue;
            }
            gravado = await this.cessaoLancadaNoSienge(row);
          } else if (row.tipo === "aditamento") {
            gravado = await this.aditamentoLancadoNoSienge(row);
          }
        } catch (e) {
          gravado = false;
        }
        if (gravado) await this.marcarLancado(row);
      }
      if (document.getElementById("docs-ass-body")) this.pintar();
    })();
    try { await this._reconciliando; } finally { this._reconciliando = null; }
  },

  nomeExibido(row) {
    if (row && row.tipo === "cessao") return this.nomeCedente(row) || String(row.cliente || "").trim() || "—";
    return String((row && row.cliente) || "").trim() || "—";
  },

  hojeIso() {
    return new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  },

  somarDias(iso, n) {
    const d = new Date(String(iso).slice(0, 10) + "T12:00:00");
    d.setDate(d.getDate() + n);
    const mes = String(d.getMonth() + 1).padStart(2, "0");
    const dia = String(d.getDate()).padStart(2, "0");
    return d.getFullYear() + "-" + mes + "-" + dia;
  },

  ehFeriado(iso) {
    if (window.EscalaHomeOffice && typeof window.EscalaHomeOffice.ehFeriado === "function") {
      return window.EscalaHomeOffice.ehFeriado(iso);
    }
    const ano = Number(String(iso).slice(0, 4));
    const fixos = ["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"];
    return fixos.some((md) => iso === ano + "-" + md);
  },

  ehDiaUtil(iso) {
    const dia = new Date(String(iso).slice(0, 10) + "T12:00:00").getDay();
    if (dia === 0 || dia === 6) return false;
    return !this.ehFeriado(iso);
  },

  /* Dias úteis decorridos depois da emissão, sem contar o próprio dia. */
  diasUteisDesde(iso) {
    const inicio = String(iso || "").slice(0, 10);
    const hoje = this.hojeIso();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio) || inicio >= hoje) return 0;
    let n = 0;
    let d = this.somarDias(inicio, 1);
    let guarda = 0;
    while (d <= hoje && guarda < 400) {
      if (this.ehDiaUtil(d)) n += 1;
      d = this.somarDias(d, 1);
      guarda += 1;
    }
    return n;
  },

  dataBr(iso) {
    const p = String(iso || "").slice(0, 10).split("-");
    if (p.length < 3 || p[0].length !== 4) return "—";
    return p[2] + "/" + p[1] + "/" + p[0];
  },

  /* 5 e 6: só quem gerou. 7, 9, 11…: o perfil inteiro de quem gerou. */
  marcoAlerta(dias) {
    if (dias === 5 || dias === 6) return "responsavel";
    if (dias >= 7 && (dias - 7) % 2 === 0) return "time";
    return "";
  },

  usuarioEfetivo() {
    const u = (typeof window.crmUsuarioAcesso === "function" && window.crmUsuarioAcesso()) || (window.AppState && window.AppState.currentUser) || null;
    if (!u || !(u.email || u.name || u.nome)) return null;
    return u;
  },

  perfilDe(user) {
    if (!user) return "";
    const direto = String(user.profile_name || user.profile || "").trim();
    if (direto) return direto;
    if (typeof window.findCrmRegisteredUser === "function") {
      const rec = window.findCrmRegisteredUser(user.email || user);
      if (rec && rec.profile_name) return String(rec.profile_name).trim();
    }
    return "";
  },

  mesmoPerfil(a, b) {
    const norm = typeof window.normalizeCrmProfileName === "function"
      ? window.normalizeCrmProfileName
      : (s) => String(s || "").trim().toUpperCase();
    const x = norm(a);
    const y = norm(b);
    return !!(x && y && x === y);
  },

  responsavelDe(row) {
    const lista = typeof window.getCrmUsersList === "function" ? window.getCrmUsersList() : [];
    const email = String((row && row.userEmail) || "").toLowerCase();
    const nome = this.normNome(row && row.userName);
    return lista.find((u) => {
      const em = String((u && u.email) || "").toLowerCase();
      if (email && em && email === em) return true;
      return !!(nome && nome.length > 3 && this.normNome(u && (u.name || u.nome)) === nome);
    }) || null;
  },

  souOResponsavel(row) {
    const eu = this.usuarioEfetivo();
    if (!eu || !row) return false;
    const email = String(eu.email || "").toLowerCase();
    if (email && row.userEmail && email === String(row.userEmail).toLowerCase()) return true;
    const nome = this.normNome(eu.name || eu.nome);
    return !!(nome && nome.length > 3 && nome === this.normNome(row.userName));
  },

  veAlerta(row, marco) {
    if (!marco) return false;
    if (this.souOResponsavel(row)) return true;
    if (marco !== "time") return false;
    const eu = this.usuarioEfetivo();
    const dono = this.responsavelDe(row);
    return this.mesmoPerfil(this.perfilDe(eu), this.perfilDe(dono) || this.perfilDe({ email: row.userEmail, profile_name: "" }));
  },

  chaveAlerta(row, dias) {
    const eu = this.usuarioEfetivo() || {};
    const quem = String(eu.email || eu.name || eu.nome || "op").toLowerCase();
    return "crm_docs_pend_" + quem + "_" + String((row && row.id) || "") + "_" + dias;
  },

  alertaVisto(row, dias) {
    try { return localStorage.getItem(this.chaveAlerta(row, dias)) === "ciente"; } catch (e) { return false; }
  },

  async garantirItens() {
    if (this.itens && this.itens.length) return;
    let nuvem = [];
    try {
      if (window.DadosCobranca) nuvem = await window.DadosCobranca.tabela(this.COL).listar();
    } catch (e) {}
    this.itens = this.unir(nuvem, this.lerLocal());
  },

  pendentesParaAlertar() {
    return (this.itens || []).filter((row) => {
      if (!row || !this.emAberto(row)) return false;
      const dias = this.diasUteisDesde(row.createdAt);
      const marco = this.marcoAlerta(dias);
      if (!marco || this.alertaVisto(row, dias)) return false;
      return this.veAlerta(row, marco);
    }).map((row) => ({ row: row, dias: this.diasUteisDesde(row.createdAt) }));
  },

  async avisarPendentes() {
    if (this._avisando) return this._avisando;
    if (!this.usuarioEfetivo() || document.getElementById("docs-pend-alerta")) return;
    this._avisando = (async () => {
      await this.garantirItens();
      try { await this.reconciliarDistratos(); } catch (e) {}
      const lista = this.pendentesParaAlertar();
      if (!lista.length || document.getElementById("docs-pend-alerta")) return;
      this.abrirAlertaPendentes(lista);
    })();
    try { await this._avisando; } finally { this._avisando = null; }
  },

  fraseAlerta(item) {
    const row = item.row;
    const quem = this.nomeExibido(row);
    const titulo = String(row.titulo || "").trim();
    const doc = this.tipoLabel(row.tipo);
    const quando = this.dataBr(row.createdAt);
    const doCliente = quem && quem !== "—" ? " de " + quem : "";
    const doTitulo = titulo && titulo !== "—" ? ", título " + titulo : "";
    return "O documento " + doc + doCliente + doTitulo + " foi emitido em " + quando + " e não foi concluído no Sienge ainda.";
  },

  /* previa = true: aberto pela tela de gestão de pop-ups. Fechar só fecha, sem marcar o marco como visto. */
  abrirAlertaPendentes(lista, previa) {
    if (!previa && typeof window.PopupAtivo === "function" && !window.PopupAtivo("documentos")) return;
    if (!lista.length || document.getElementById("docs-pend-alerta")) return;
    const linhas = lista.map((item) => `<p class="docs-pend-item">${this.esc(this.fraseAlerta(item))}</p>`).join("");
    const overlay = document.createElement("div");
    overlay.id = "docs-pend-alerta";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-labelledby", "docs-pend-titulo");
    overlay.style.cssText = "position:fixed;inset:0;z-index:2147483004;display:flex;align-items:center;justify-content:center;background:rgba(12,41,29,0.55);padding:16px;";
    overlay.innerHTML = `<div style="background:#fff;border-radius:12px;width:100%;max-width:640px;max-height:88vh;display:flex;flex-direction:column;box-shadow:0 18px 40px rgba(0,0,0,0.22);border:1px solid rgba(16,84,54,0.12);font-family:inherit;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 18px 0;">
        <h2 id="docs-pend-titulo" style="margin:0;font-size:1.05rem;color:#105436;">Documentos sem conclusão no Sienge</h2>
        <button type="button" class="btn btn-fechar" id="docs-pend-fechar">Fechar</button>
      </div>
      <div style="padding:12px 18px 18px;overflow:auto;">
        <div style="display:flex;flex-direction:column;gap:8px;">${linhas}</div>
      </div>
    </div>`;
    const estilo = document.createElement("style");
    estilo.textContent = "#docs-pend-alerta .docs-pend-item{margin:0;padding:10px 12px;border:1px solid #fde68a;border-left:4px solid #d97706;background:#fffbeb;border-radius:10px;color:#1e293b;font-size:0.9rem;line-height:1.45;}";
    overlay.appendChild(estilo);
    document.body.appendChild(overlay);
    overlay.querySelector("#docs-pend-fechar").addEventListener("click", () => {
      if (previa) overlay.remove();
      else this.fecharAlertaPendentes(lista);
    });
  },

  /* Prévia: documentos em aberto já carregados na memória que estão num marco de aviso (sem olhar quem recebe
     nem o "já visto"); sem nenhum, um exemplo emitido há 5 dias úteis. Não lê nem grava nada. */
  previaAlertaPendentes() {
    let lista = (this.itens || []).filter((row) => row && this.emAberto(row) && this.marcoAlerta(this.diasUteisDesde(row.createdAt)))
      .map((row) => ({ row: row, dias: this.diasUteisDesde(row.createdAt) }));
    if (!lista.length) {
      const d = new Date();
      d.setHours(12, 0, 0, 0);
      const isoDe = (x) => x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0");
      for (let guarda = 0; guarda < 30; guarda++) {
        d.setDate(d.getDate() - 1);
        if (this.diasUteisDesde(isoDe(d)) >= 5) break;
      }
      const iso = isoDe(d);
      const row = { id: "previa", tipo: "cessao", cedenteNome: "ELISABETE FALCI", cliente: "ELISABETE FALCI", titulo: "6526", createdAt: iso + "T10:00:00-03:00", status: "emitido" };
      lista = [{ row: row, dias: this.diasUteisDesde(row.createdAt) }];
    }
    this.abrirAlertaPendentes(lista, true);
  },

  fecharAlertaPendentes(lista) {
    (lista || []).forEach((item) => {
      try { localStorage.setItem(this.chaveAlerta(item.row, item.dias), "ciente"); } catch (e) {}
    });
    const pop = document.getElementById("docs-pend-alerta");
    if (pop) pop.remove();
  },

  ordenar(lista) {
    const dir = this.sortDir === "asc" ? 1 : -1;
    const key = this.sortKey;
    const val = (row) => {
      if (key === "quando") return String(row.createdAt || "");
      if (key === "tipo") return this.tipoLabel(row.tipo);
      if (key === "cliente") return this.nomeExibido(row);
      if (key === "titulo") return String(row.titulo || "");
      if (key === "unidade") return String(row.unidade || "");
      if (key === "quem") return String(row.userName || "");
      return "";
    };
    return lista.slice().sort((a, b) => String(val(a)).localeCompare(String(val(b)), "pt-BR", { numeric: true }) * dir);
  },

  quando(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "—";
    return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  },

  th(key, label) {
    return `<th onclick="DocAssinaturaApp.toggleSort('${key}')" style="cursor:pointer;user-select:none;">${label} <i data-lucide="chevrons-up-down" style="width:11px;vertical-align:middle;color:currentColor;"></i></th>`;
  },

  /* ---------- 14/12/2026 (Z92): andamento da Clicksign na lista ---------- */
  csFechado(cs) {
    if (!cs) return false;
    if (cs.status === "closed" || cs.concluidoEm) return true;
    const p = Array.isArray(cs.pessoas) ? cs.pessoas : [];
    return p.length > 0 && p.every((x) => x.situacao === "assinou");
  },
  csPessoas(cs) {
    const p = (cs && Array.isArray(cs.pessoas) && cs.pessoas.length ? cs.pessoas : (cs && cs.assinantes) || []);
    const assin = new Set(((cs && cs.assinados) || []).map((x) => String(x.email || "").toLowerCase()));
    return p.map((x) => Object.assign({}, x, { situacao: x.situacao || (assin.has(String(x.email || "").toLowerCase()) ? "assinou" : "aguardando") }))
      .sort((a, b) => (Number(a.etapa) || 0) - (Number(b.etapa) || 0));
  },
  /* 14/12/2026: coluna "Assinatura digital": mostra se o Integra enviou o documento para a Clicksign e o andamento. */
  csSeloHtml(r) {
    const cs = r && r.clicksign;
    if (!cs || !cs.envelopeId) {
      // 28/12/2026: documento em aberto com o PDF guardado e assinatura ligada no modelo: dá para enviar daqui.
      const podeEnviar = this.emAberto(r) && r.pdfUrl && window.DocAssinaturaEnvio && typeof window.DocAssinaturaEnvio.disponivel === "function" && window.DocAssinaturaEnvio.disponivel(r.tipo);
      if (podeEnviar) return `<button type="button" class="btn btn-outline btn-sm" title="Enviar este documento para assinatura na Clicksign" onclick="DocAssinaturaApp.csEnviarPendente('${encodeURIComponent(String(r.id))}',this)">✍️ Enviar para Clicksign</button>`;
      return `<span class="docs-cs-nao" title="${r.pdfUrl || !this.emAberto(r) ? "Este documento não foi enviado para assinatura digital pelo Integra" : "Não foi enviado e o PDF não ficou guardado: gere o documento de novo para enviar"}">— não enviado</span>`;
    }
    const pes = this.csPessoas(cs);
    const n = pes.filter((x) => x.situacao === "assinou").length;
    const fechado = this.csFechado(cs);
    const cls = fechado ? "ok" : (cs.status === "refused" || cs.status === "canceled") ? "erro" : (pes.some((x) => x.atrasado) ? "atr" : "");
    const txt = fechado ? "Assinado por todos" : cs.status === "refused" ? "Recusado" : cs.status === "canceled" ? "Cancelado" : "Aguardando · " + n + " de " + pes.length;
    const br = (iso) => { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] : ""; };
    const aberto = this.csAberto === String(r.id);
    const n2 = fechado ? "Assinado por todos" : cs.status === "refused" ? "Recusado" : cs.status === "canceled" ? "Cancelado" : "Aguardando";
    return `<button type="button" class="docs-cs-col ${cls}${aberto ? " aberto" : ""}" title="Enviado pelo Integra para a Clicksign${cs.enviadoEm ? " em " + br(cs.enviadoEm) : ""} · ${n} de ${pes.length} assinaram · toque para ver as assinaturas" onclick="event.stopPropagation();DocAssinaturaApp.toggleCs('${encodeURIComponent(String(r.id))}')"><span>${fechado ? "✅" : cls === "erro" ? "⛔" : cls === "atr" ? "⏰" : "✍️"} ${this.esc(n2)}</span><em>${n}/${pes.length}</em><i><u style="width:${pes.length ? Math.round(n / pes.length * 100) : 0}%"></u></i><span class="docs-cs-seta">${aberto ? "▲" : "▼"}</span></button>${this.permutaSeloHtml(r)}`;
  },
  /* 15/12/2026: distrato permuta: andamento da transferência de valores entre contratos. */
  permutaSeloHtml(r) {
    const p = r && r.permuta;
    if (!p || !Array.isArray(p.parcelas) || !p.parcelas.length) return "";
    const cs = r.clicksign || {};
    const [cls, txt, tit] = p.movimentadoEm
      ? ["ok", "Transferência feita", "Baixas feitas por " + (p.movimentadoPor || "—") + (p.emailEnviadoEm ? " · e-mail enviado ao cliente" : p.emailErro ? " · e-mail não saiu: " + p.emailErro : "")]
      : cs.grupo1Em ? ["pend", "Transferência pendente", "Clientes assinaram: o administrador já pode baixar as parcelas"]
      : ["esp", "Transferência após assinatura", "As parcelas são baixadas depois que os clientes e cônjuges assinarem"];
    return `<span class="docs-permuta-selo ${cls}" title="${this.esc(tit)}">${this.esc(txt)}</span>`;
  },
  csDetalheHtml(r) {
    const cs = r.clicksign || {};
    const pes = this.csPessoas(cs);
    const br = (iso) => { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; };
    const hora = (iso) => { const d = iso ? new Date(iso) : null; return d && !isNaN(d) ? d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : ""; };
    const chave = encodeURIComponent(String(r.id));
    const fechado = this.csFechado(cs);
    const n = pes.filter((x) => x.situacao === "assinou").length;
    const pct = pes.length ? Math.round(n / pes.length * 100) : 0;
    const passos = new Map();
    pes.forEach((x) => { const k = String(x.etapa || "-"); if (!passos.has(k)) passos.set(k, []); passos.get(k).push(x); });
    const sit = (x) => x.situacao === "assinou"
      ? `<span class="docs-cs-st ok">✓ Assinou${x.assinouEm ? " · " + br(x.assinouEm) + (hora(x.assinouEm) ? " " + hora(x.assinouEm) : "") : ""}</span>`
      : x.situacao === "recusou" ? `<span class="docs-cs-st erro">⛔ Recusou</span>`
      : `<span class="docs-cs-st ${x.atrasado ? "atr" : "esp"}">${x.atrasado ? "⏰ Atrasado" : "⏳ Aguardando"}${x.prazo ? " · prazo " + br(x.prazo) : ""}</span>`;
    // 21/12/2026: visualização do documento na Clicksign (o assinante abriu para assinar). A Clicksign não informa a entrega do e-mail.
    const viu = (x) => x.situacao === "assinou" ? "" : x.visualizouEm
      ? `<span class="docs-cs-st ok" style="font-weight:600;" title="Abriu o documento para assinar na Clicksign">👁 Visualizou · ${br(x.visualizouEm)}${hora(x.visualizouEm) ? " " + hora(x.visualizouEm) : ""}</span>`
      : `<span class="docs-cs-st esp" style="opacity:.75;" title="Ainda não abriu o documento na Clicksign">Ainda não visualizou</span>`;
    const principal = typeof window.crmAdminPrincipal === "function" && window.crmAdminPrincipal();
    const cancelado = cs.status === "canceled";
    // 23/12/2026: ninguém assinou → qualquer um cancela; alguém assinou → só o ADM principal, o operador pede.
    const euEmail = String(((this.usuarioEfetivo && this.usuarioEfetivo()) || {}).email || "").toLowerCase();
    const pedidoCanc = cs.pedidoCancelamento && !cs.pedidoCancelamento.decidido ? cs.pedidoCancelamento : null;
    const podeCancelar = !fechado && !cancelado && (principal || n === 0);
    const podePedir = !fechado && !cancelado && !principal && n > 0 && !pedidoCanc;
    const podeReenviar = cancelado && (principal || (euEmail && String(cs.canceladoPor || "").toLowerCase() === euEmail));
    const pedidoInfo = pedidoCanc && !cancelado
      ? `<div style="font-size:.82rem;color:#9a3412;font-weight:600;margin:6px 0 0;">⏳ Cancelamento pedido ao administrador por ${this.esc(pedidoCanc.nome || pedidoCanc.por || "—")} em ${br(pedidoCanc.em)} ${hora(pedidoCanc.em)} · motivo: ${this.esc(pedidoCanc.motivo || "—")}${principal ? " · use Cancelar e reenviar ou Recusar o pedido." : ""}</div>`
      : (cs.pedidoCancelamento && cs.pedidoCancelamento.decidido === "recusado" && !cancelado
        ? `<div style="font-size:.8rem;color:#64748b;margin:6px 0 0;">Pedido de cancelamento recusado pelo administrador em ${br(cs.pedidoCancelamento.decididoEm)}.</div>` : "");
    const conf = cs.emailsConferidos && cs.emailsConferidos.em
      ? `<div class="docs-cs-conf" style="font-size:.8rem;color:#255742;margin:6px 0 0;">✓ E-mails conferidos por ${this.esc(cs.emailsConferidos.por || cs.emailsConferidos.porEmail || "—")} em ${br(cs.emailsConferidos.em)} ${hora(cs.emailsConferidos.em)}</div>` : "";
    const cancInfo = cancelado
      ? `<div style="font-size:.82rem;color:#b91c1c;margin:6px 0 0;">⛔ Cancelado na Clicksign${cs.canceladoEm ? " em " + br(cs.canceladoEm) + " " + hora(cs.canceladoEm) : ""}${cs.canceladoPor ? " por " + this.esc(cs.canceladoPor) : ""}${cs.motivoCancelamento ? " · motivo: " + this.esc(cs.motivoCancelamento) : ""}</div>` : "";
    const hist = Array.isArray(cs.anteriores) && cs.anteriores.length
      ? `<div style="font-size:.78rem;color:#64748b;margin:4px 0 0;">Reenviado: ${cs.anteriores.length} envio(s) anterior(es) cancelado(s)${cs.anteriores[cs.anteriores.length - 1].motivo ? " · último motivo: " + this.esc(cs.anteriores[cs.anteriores.length - 1].motivo) : ""}</div>` : "";
    const passoHtml = [...passos.entries()].map(([k, lista]) => {
      const tudo = lista.every((x) => x.situacao === "assinou");
      return `<div class="docs-cs-passo${tudo ? " ok" : ""}"><div class="docs-cs-pn">${tudo ? "✓" : this.esc(k)}</div><div class="docs-cs-pc"><div class="docs-cs-pt">Passo ${this.esc(k)}</div>${lista.map((x) =>
        `<div class="docs-cs-pessoa"><div><b>${this.esc(x.nome || "")}</b><span class="docs-cs-papel">${this.esc(x.papel || "")}</span>${x.email ? `<small style="display:block;color:#64748b;">${this.esc(x.email)}</small>` : ""}</div><div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">${viu(x)}${sit(x)}</div></div>`).join("")}</div></div>`;
    }).join("");
    return `<div class="docs-cs-box${fechado ? " fechado" : ""}">
      <div class="docs-cs-cab"><div><b>${fechado ? "✅ Assinado por todos na Clicksign" : "✍️ Assinatura digital na Clicksign"}</b>
        <span>Enviado pelo Integra${cs.enviadoEm ? " em " + br(cs.enviadoEm) : ""}${cs.porEmail ? " · por " + this.esc(r.userName || cs.porEmail) : ""}${cs.atualizadoEm ? " · lido às " + hora(cs.atualizadoEm) : ""} · atualiza sozinho</span></div>
        <div class="docs-cs-prog"><b>${n} de ${pes.length}</b> assinaram<i><u style="width:${pct}%"></u></i></div></div>
      ${cancInfo}${pedidoInfo}${conf}${hist}
      <div class="docs-cs-passos">${passoHtml || '<p class="docs-vazio">Toque em Atualizar situação para ler os assinantes.</p>'}</div>
      <div class="docs-cs-acoes">
        ${fechado ? `<button type="button" class="btn btn-primary btn-sm" onclick="DocAssinaturaApp.csArquivo('${chave}','signed',this)">📄 Ver documento assinado por todos</button>` : ""}
        <button type="button" class="btn btn-outline btn-sm" onclick="DocAssinaturaApp.csArquivo('${chave}','original',this)">📄 Ver documento enviado</button>
        <button type="button" class="btn ${fechado ? "btn-outline" : "btn-primary"} btn-sm" onclick="DocAssinaturaApp.csAcao('${chave}','atualizar',this)">Atualizar situação</button>
        ${fechado || cancelado ? "" : `<button type="button" class="btn btn-outline btn-sm" onclick="DocAssinaturaApp.csAcao('${chave}','lembrar',this)">Reenviar lembrete</button>`}
        ${podeCancelar ? `<button type="button" class="btn btn-outline btn-sm cs-btn-cancelar" style="color:#b91c1c;border-color:#fca5a5;" title="${n ? "Alguém já assinou: as assinaturas se perdem" : "Ninguém assinou ainda"}. Cancela o documento na Clicksign e abre o reenvio" onclick="DocAssinaturaApp.csCancelarReenviar('${chave}',this)">Cancelar e reenviar</button>` : ""}
        ${podePedir ? `<button type="button" class="btn btn-outline btn-sm cs-btn-pedir" style="color:#9a3412;border-color:#fdba74;" title="Alguém já assinou: o cancelamento precisa do administrador principal" onclick="DocAssinaturaApp.csPedirCancelamento('${chave}',this)">Pedir cancelamento ao ADM</button>` : ""}
        ${principal && pedidoCanc && !cancelado ? `<button type="button" class="btn btn-outline btn-sm" onclick="DocAssinaturaApp.csRecusarCancelamento('${chave}',this)">Recusar o pedido</button>` : ""}
        ${podeReenviar ? `<button type="button" class="btn btn-primary btn-sm" onclick="DocAssinaturaApp.csReenviar('${chave}',this)">Reenviar</button>` : ""}
        <a class="btn btn-outline btn-sm" href="https://${this.esc(cs.host || "app.clicksign.com")}" target="_blank" rel="noopener">Abrir a Clicksign ↗</a></div></div>`;
  },
  async csArquivo(chave, qual, bt) {
    const r = (this.itens || []).find((x) => String(x.id) === decodeURIComponent(chave)) || (this._csPopRows || []).find((x) => String(x.id) === decodeURIComponent(chave));
    if (!r || !r.clicksign) return;
    const aba = window.open("", "_blank");
    if (bt) bt.disabled = true;
    try {
      const resp = await fetch("/api/clicksign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "arquivo", envelopeId: r.clicksign.envelopeId, qual }) });
      if (!resp.ok) { const j = await resp.json().catch(() => ({})); throw new Error(j.error || "Erro " + resp.status); }
      const link = URL.createObjectURL(await resp.blob());
      if (aba) aba.location.href = link; else window.open(link, "_blank");
      setTimeout(() => URL.revokeObjectURL(link), 120000);
    } catch (e) { if (aba) aba.close(); alert((e && e.message) || e); }
    if (bt) bt.disabled = false;
  },
  toggleCs(chave) {
    const id = decodeURIComponent(chave);
    this.csAberto = this.csAberto === id ? "" : id;
    this.pintar();
  },
  setFiltroCs(k) { this.filtroCs = k; this.pintar(); },
  /* 21/12/2026: cancela o documento na Clicksign e abre o reenvio do mesmo PDF com os assinantes do envio anterior.
     23/12/2026: ninguém assinou → qualquer usuário; alguém assinou → só o ADMINISTRADOR PRINCIPAL (o servidor confere
     quem assinou na hora); o operador recebe a opção de pedir ao administrador. Nada vai para o cadastro do Sienge. */
  async csCancelarReenviar(chave, bt) {
    const r = (this.itens || []).find((x) => String(x.id) === decodeURIComponent(chave)) || (this._csPopRows || []).find((x) => String(x.id) === decodeURIComponent(chave));
    if (!r || !r.clicksign) return;
    const perguntar = typeof window.mouraPrompt === "function" ? window.mouraPrompt : (m, d) => Promise.resolve(prompt(m, d));
    const ped = r.clicksign.pedidoCancelamento && !r.clicksign.pedidoCancelamento.decidido ? r.clicksign.pedidoCancelamento : null;
    const motivo = await perguntar("Cancelar este documento na Clicksign e reenviar. Os assinantes deixam de poder assinar o envio atual. Informe o motivo (ex.: e-mail do cliente errado):",
      ped ? "Pedido de " + (ped.nome || ped.por || "") + ": " + (ped.motivo || "") : "E-mail do cliente errado");
    if (motivo == null) return;
    if (String(motivo).trim().length < 3) { alert("Informe o motivo do cancelamento."); return; }
    if (bt) bt.disabled = true;
    try {
      const pedir = async (forcar) => {
        const resp = await fetch("/api/clicksign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "cancelar", envelopeId: r.clicksign.envelopeId, motivo: String(motivo).trim(), forcar: !!forcar }) });
        const j = await resp.json().catch(() => ({}));
        return { resp, j };
      };
      let { resp, j } = await pedir(false);
      if (resp.status === 403 && j.precisaPedir) {
        const confirmar = typeof window.mouraConfirm === "function" ? window.mouraConfirm : (m) => Promise.resolve(confirm(m));
        if (bt) bt.disabled = false;
        if (await confirmar(j.error + " Enviar o pedido agora, com este motivo?")) await this.csPedirCancelamento(chave, null, String(motivo).trim());
        else await this.lerClicksign();
        return;
      }
      if (resp.status === 409 && j.precisaConfirmar) {
        const confirmar = typeof window.mouraConfirm === "function" ? window.mouraConfirm : (m) => Promise.resolve(confirm(m));
        if (!(await confirmar(j.error + " As assinaturas já feitas se perdem e todos precisam assinar de novo."))) { if (bt) bt.disabled = false; return; }
        ({ resp, j } = await pedir(true));
      }
      if (!resp.ok) throw new Error(j.error || "Erro " + resp.status);
      await this.lerClicksign();
      await this.csReenviar(chave);
    } catch (e) { alert((e && e.message) || e); }
    if (bt) bt.disabled = false;
  },
  /* 23/12/2026: alguém já assinou → o operador pede o cancelamento ao ADMINISTRADOR PRINCIPAL (pop-up dele). */
  async csPedirCancelamento(chave, bt, motivoPronto) {
    const r = (this.itens || []).find((x) => String(x.id) === decodeURIComponent(chave));
    if (!r || !r.clicksign) return;
    let motivo = motivoPronto;
    if (!motivo) {
      const perguntar = typeof window.mouraPrompt === "function" ? window.mouraPrompt : (m, d) => Promise.resolve(prompt(m, d));
      motivo = await perguntar("Alguém já assinou este documento: o cancelamento precisa do administrador principal. Informe o motivo do pedido:", "");
      if (motivo == null) return;
    }
    if (String(motivo).trim().length < 3) { alert("Informe o motivo do pedido."); return; }
    if (bt) bt.disabled = true;
    try {
      const u = this.usuarioEfetivo() || {};
      const resp = await fetch("/api/clicksign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "pedir-cancelamento", envelopeId: r.clicksign.envelopeId, motivo: String(motivo).trim(), nome: u.name || u.nome || "" }) });
      const j = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(j.error || "Erro " + resp.status);
      await this.lerClicksign();
      alert("Pedido enviado ao administrador principal. Quando ele cancelar, o botão Reenviar aparece aqui.");
    } catch (e) { alert((e && e.message) || e); }
    if (bt) bt.disabled = false;
  },
  async csRecusarCancelamento(chave, bt) {
    const r = (this.itens || []).find((x) => String(x.id) === decodeURIComponent(chave)) || (this._csCancRows || []).find((x) => String(x.id) === decodeURIComponent(chave));
    if (!r || !r.clicksign) return;
    const confirmar = typeof window.mouraConfirm === "function" ? window.mouraConfirm : (m) => Promise.resolve(confirm(m));
    if (!(await confirmar("Recusar o pedido de cancelamento? O documento continua na Clicksign para as assinaturas."))) return;
    if (bt) bt.disabled = true;
    try {
      const resp = await fetch("/api/clicksign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "recusar-cancelamento", envelopeId: r.clicksign.envelopeId }) });
      const j = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(j.error || "Erro " + resp.status);
      await this.lerClicksign();
      const pop = document.getElementById("cs-canc-pop");
      if (pop) { this._csCancRows = (this._csCancRows || []).filter((x) => String(x.id) !== String(r.id)); if (this._csCancRows.length) this.popupCsCancelamento(this._csCancRows); else pop.remove(); }
    } catch (e) { alert((e && e.message) || e); }
    if (bt) bt.disabled = false;
  },
  /* Pop-up do ADMINISTRADOR PRINCIPAL: pedidos de cancelamento abertos (chave clicksign-cancelamento em Pop-ups). */
  async verificarPedidosCancelamento(daTela) {
    if (typeof window.crmAdminPrincipal !== "function" || !window.crmAdminPrincipal() || !window.DadosCobranca) return;
    if (!daTela && typeof window.PopupAtivo === "function" && window.PopupAtivo("clicksign-cancelamento") === false) return;
    if (document.getElementById("cs-canc-pop")) return;
    let rows = [];
    try { rows = await window.DadosCobranca.tabela(this.COL).listar({ filtros: [["extra->clicksign->pedidoCancelamento", "not.is", "null"]] }); } catch (e) { return; }
    this._csCancAdiados = this._csCancAdiados || new Set();
    const abertos = (rows || []).filter((x) => { const c = x.clicksign || {}; return c.pedidoCancelamento && !c.pedidoCancelamento.decidido && c.status !== "canceled" && !this.csFechado(c) && !this._csCancAdiados.has(String(x.id)); });
    if (abertos.length) this.popupCsCancelamento(abertos);
  },
  popupCsCancelamento(rows) {
    this._csCancRows = rows;
    let ov = document.getElementById("cs-canc-pop");
    if (!ov) { ov = document.createElement("div"); ov.id = "cs-canc-pop"; ov.className = "cs-pop-ov"; document.body.appendChild(ov); }
    const br = (iso) => { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; };
    const linhas = rows.map((r) => {
      const c = r.clicksign || {}, p = c.pedidoCancelamento || {};
      const chave = encodeURIComponent(String(r.id));
      return `<div class="cs-pop-item"><div><b>${this.esc(this.tipoLabel(r.tipo))}</b> · ${this.esc(this.nomeExibido(r))}${r.titulo ? " · título " + this.esc(r.titulo) : ""}
        <br><small>Pedido por ${this.esc(p.nome || p.por || "—")} em ${br(p.em)} · ${Number(p.assinados) || 0} já assinou(aram) · motivo: ${this.esc(p.motivo || "—")}</small></div>
        <div class="cs-pop-acoes"><button type="button" class="btn btn-primary btn-sm" onclick="DocAssinaturaApp.csPopAbrir('${chave}');document.getElementById('cs-canc-pop')&&document.getElementById('cs-canc-pop').remove()">Abrir o documento</button>
        <button type="button" class="btn btn-outline btn-sm" onclick="DocAssinaturaApp.csRecusarCancelamento('${chave}',this)">Recusar</button></div></div>`;
    }).join("");
    ov.innerHTML = `<div class="cs-pop" role="dialog" aria-modal="true" aria-labelledby="cs-canc-tit">
      <div class="cs-pop-topo"><span class="cs-pop-ico">✍️</span><div><h3 id="cs-canc-tit">Pedidos de cancelamento na Clicksign</h3>
      <p>Alguém já assinou estes documentos. Abra o documento e use Cancelar e reenviar (o motivo vem preenchido), ou recuse o pedido.</p></div></div>
      <div class="cs-pop-lista">${linhas}</div>
      <div class="cs-pop-rodape"><button type="button" class="btn btn-outline" onclick="(DocAssinaturaApp._csCancRows||[]).forEach(function(x){(DocAssinaturaApp._csCancAdiados=DocAssinaturaApp._csCancAdiados||new Set()).add(String(x.id))});document.getElementById('cs-canc-pop').remove()">Decidir depois</button>
      <button type="button" class="btn btn-fechar" onclick="document.getElementById('cs-canc-pop').remove()">Fechar</button></div></div>`;
  },
  /* 28/12/2026: envia para a Clicksign um documento gerado que não foi enviado (PDF guardado no registro). */
  async csEnviarPendente(chave, bt) {
    const r = (this.itens || []).find((x) => String(x.id) === decodeURIComponent(chave));
    if (!r || (r.clicksign && r.clicksign.envelopeId)) return;
    if (!window.DocAssinaturaEnvio) { alert("Envio para a Clicksign indisponível nesta tela."); return; }
    if (bt) bt.disabled = true;
    try {
      let bytes = null;
      const fx = window.firebaseCollections;
      if (fx && fx.getBytes && fx.ref && window.firebaseStorage) {
        try { bytes = await fx.getBytes(fx.ref(window.firebaseStorage, "assinaturas/" + String(r.id).replace(/[^\w\-]+/g, "_") + ".pdf")); } catch (e) { bytes = null; }
      }
      if (!bytes && r.pdfUrl) {
        const resp = await fetch(r.pdfUrl);
        if (!resp.ok) throw new Error("Não consegui baixar o PDF guardado (" + resp.status + ").");
        bytes = await resp.arrayBuffer();
      }
      if (!bytes) throw new Error("O PDF deste documento não ficou guardado. Gere o documento de novo.");
      let titularId = String(r.titularId || "").replace(/\D/g, "");
      if (!titularId && this.tituloNum(r.titulo)) {
        try { const t = await this.titularAtual(this.tituloNum(r.titulo)); titularId = (t && t.id) || ""; } catch (e) { titularId = ""; }
      }
      const pessoas = (await this.csPessoasDoCadastro(titularId)) || [];
      window.DocAssinaturaEnvio.abrir({
        tipo: r.tipo, bytes, nomeArquivo: r.arquivo && /\.pdf$/i.test(r.arquivo) ? r.arquivo : (this.tipoLabel(r.tipo) || "Documento") + " " + (r.titulo || "") + ".pdf",
        nome: this.tipoLabel(r.tipo) || "Documento", cliente: r.cliente, titulo: r.titulo, unidade: r.unidade, centroId: r.centroId, centroNome: r.centroNome,
        titularId: titularId || r.titularId, pessoas, testemunhas: [], registro: Promise.resolve(r),
        aoEnviar: () => { try { this.pintar(); } catch (e) {} }
      });
    } catch (e) { alert((e && e.message) || e); }
    if (bt) bt.disabled = false;
  },

  async csReenviar(chave, bt) {
    const r = (this.itens || []).find((x) => String(x.id) === decodeURIComponent(chave));
    const cs = r && r.clicksign;
    if (!cs || cs.status !== "canceled") return;
    if (!window.DocAssinaturaEnvio) { alert("Envio para a Clicksign indisponível nesta tela."); return; }
    if (bt) bt.disabled = true;
    try {
      const resp = await fetch("/api/clicksign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "arquivo", envelopeId: cs.envelopeId, qual: "original" }) });
      if (!resp.ok) { const j = await resp.json().catch(() => ({})); throw new Error(j.error || "Não consegui baixar o documento enviado (" + resp.status + ")."); }
      const bytes = await resp.arrayBuffer();
      const pessoas = (Array.isArray(cs.assinantes) && cs.assinantes.length ? cs.assinantes : (cs.pessoas || []));
      /* 21/12/2026: o reenvio relê o e-mail do cliente e do cônjuge no cadastro atual. Antes repetia o e-mail do envio
         cancelado (o errado). Representante e testemunhas seguem os do envio anterior; tudo continua editável. */
      let titularId = String(r.titularId || "").replace(/\D/g, "");
      if (!titularId && String(r.titulo || "").replace(/\D/g, "")) {
        try { const t = await this.titularAtual(String(r.titulo).replace(/\D/g, "")); titularId = (t && t.id) || ""; } catch (eT) { titularId = ""; }
      }
      const atuais = await this.csPessoasDoCadastro(titularId);
      const norm = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
      const tipoPapel = (p) => /c[oô]njuge/i.test(String(p || "")) ? "conjuge" : (/cliente|comprador|titular|devedor|distratante/i.test(String(p || "")) ? "cliente" : "");
      const prontos = pessoas.map((a) => {
        const novo = { papel: a.papel, etapa: a.etapa, nome: a.nome, email: a.email, prazoDias: a.prazoDias };
        if (!atuais) return novo;
        let achou = atuais.find((p) => p.email && norm(p.nome) && norm(p.nome) === norm(a.nome));
        if (!achou) {
          const t = tipoPapel(a.papel);
          const mesmos = t ? atuais.filter((p) => tipoPapel(p.papel) === t && p.email) : [];
          const anteriores = t ? pessoas.filter((x) => tipoPapel(x.papel) === t) : [];
          if (mesmos.length === 1 && anteriores.length === 1) achou = mesmos[0];
        }
        if (achou && achou.email) novo.email = achou.email;
        return novo;
      });
      const trocou = prontos.some((a, i) => String(a.email || "").toLowerCase() !== String(pessoas[i].email || "").toLowerCase());
      const avisoReenvio = !atuais ? "Não consegui reler o cadastro do cliente: confira os e-mails antes de reenviar."
        : (trocou ? "E-mail do cliente/cônjuge atualizado pelo cadastro atual." : "E-mails do cliente/cônjuge conferidos com o cadastro atual (sem mudança).");
      window.DocAssinaturaEnvio.abrir({
        tipo: r.tipo, bytes, nomeArquivo: r.arquivo || "Documento.pdf", nome: this.tipoLabel(r.tipo) || r.arquivo || "Documento",
        cliente: r.cliente, titulo: r.titulo, unidade: r.unidade, centroId: r.centroId, centroNome: r.centroNome, titularId: titularId || r.titularId,
        assinantesProntos: prontos,
        prazoDias: cs.prazoDias || 15, lembrete: cs.lembrete || null, tagSienge: cs.tagSienge,
        registro: Promise.resolve(r), anterior: cs, avisoReenvio, avisoReenvioOk: !!atuais
      });
    } catch (e) { alert((e && e.message) || e); }
    if (bt) bt.disabled = false;
  },
  /* Cliente e cônjuges como estão hoje no cadastro do Sienge (null se não der para ler). */
  async csPessoasDoCadastro(titularId) {
    if (!titularId || typeof window.legalDocAssinantes !== "function") return null;
    try {
      let c = null;
      if (window.SiengeApiService && typeof SiengeApiService.getCustomer === "function") c = await SiengeApiService.getCustomer(titularId);
      if (!c && typeof getCustomerFromState === "function") c = getCustomerFromState(titularId);
      if (!c) return null;
      if (!c.email && Array.isArray(c.emails) && c.emails[0]) c = Object.assign({}, c, { email: c.emails[0].email || c.emails[0] });
      const lista = window.legalDocAssinantes(c);
      return Array.isArray(lista) && lista.length ? lista : null;
    } catch (e) { return null; }
  },
  async csAcao(chave, acao, bt) {
    const r = (this.itens || []).find((x) => String(x.id) === decodeURIComponent(chave));
    if (!r || !r.clicksign) return;
    if (bt) bt.disabled = true;
    try {
      const resp = await fetch("/api/clicksign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao, envelopeId: r.clicksign.envelopeId }) });
      const j = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(j.error || "Erro " + resp.status);
      if (acao === "lembrar") alert("Lembrete reenviado pela Clicksign.");
      await this.lerClicksign();
    } catch (e) { alert((e && e.message) || e); }
    if (bt) bt.disabled = false;
  },
  /* Relê só o andamento da Clicksign (o servidor atualiza de 10 em 10 min) e repinta se mudou. */
  async lerClicksign() {
    if (!window.DadosCobranca) return [];
    let rows = [];
    try { rows = await window.DadosCobranca.tabela(this.COL).listar({ filtros: [["extra->clicksign->>envelopeId", "not.is", "null"]] }); } catch (e) { return []; }
    let mudou = false;
    rows.forEach((n) => {
      const r = (this.itens || []).find((x) => String(x.id) === String(n.id));
      if (r && JSON.stringify(r.clicksign || null) !== JSON.stringify(n.clicksign || null)) { r.clicksign = n.clicksign; mudou = true; }
    });
    if (mudou && document.getElementById("docs-ass-body")) this.pintar();
    return rows;
  },
  /* Aviso no canto quando um documento gerado por mim ganha assinatura nova ou é concluído. */
  async avisarClicksign() {
    const u = this.usuarioEfetivo();
    const eu = String((u && u.email) || "").toLowerCase();
    if (!eu || !window.DadosCobranca) return;
    if (window.PopupAtivo && typeof window.PopupAtivo === "function" && window.PopupAtivo("clicksign-andamento") === false) return;
    let rows = [];
    try { rows = await window.DadosCobranca.tabela(this.COL).listar({ filtros: [["extra->clicksign->>porEmail", "eq", eu]] }); } catch (e) { return; }
    let vistos = {};
    try { vistos = JSON.parse(localStorage.getItem("crm_cs_vistos") || "{}") || {}; } catch (e) {}
    const primeira = !localStorage.getItem("crm_cs_vistos");
    const avisos = [];
    const concluidos = [];
    rows.forEach((r) => {
      const cs = r.clicksign || {};
      if (!cs.envelopeId) return;
      const pes = this.csPessoas(cs);
      const ass = pes.filter((x) => x.situacao === "assinou");
      const k = cs.envelopeId;
      const antes = vistos[k] || { n: 0, fim: false };
      if (!primeira && ass.length > antes.n) ass.slice(antes.n).forEach((x) => avisos.push({ r, txt: "✍️ " + (x.nome || "Alguém") + " assinou" + (x.papel ? " como " + x.papel : "") }));
      if (!primeira && this.csFechado(cs) && !antes.fim) concluidos.push(r);
      vistos[k] = { n: ass.length, fim: this.csFechado(cs) };
    });
    try { localStorage.setItem("crm_cs_vistos", JSON.stringify(vistos)); } catch (e) {}
    avisos.slice(0, 4).forEach((a, i) => setTimeout(() => this.toastCs(a.r, a.txt), i * 400));
    if (concluidos.length) this.popupCsConcluido(concluidos);
  },
  /* 15/12/2026: assinado por todos → janela no meio da tela (fica até a pessoa fechar), com o PDF assinado. */
  popupCsConcluido(rows) {
    const atuais = this._csPopRows || [];
    rows.forEach((r) => { if (!atuais.some((x) => String(x.id) === String(r.id))) atuais.push(r); });
    this._csPopRows = atuais;
    let ov = document.getElementById("cs-concluido-pop");
    if (!ov) {
      ov = document.createElement("div");
      ov.id = "cs-concluido-pop";
      ov.className = "cs-pop-ov";
      document.body.appendChild(ov);
    }
    const linhas = atuais.map((r) => {
      const chave = encodeURIComponent(String(r.id));
      const reneg = r.tipo === "reneg";
      return `<div class="cs-pop-item">
        <div><b>${this.esc(this.tipoLabel(r.tipo))}</b> · ${this.esc(this.nomeExibido(r))}${r.titulo ? " · título " + this.esc(r.titulo) : ""}${r.unidade ? "<br><small>" + this.esc(String(r.unidade).replace(/^Quadra-Lote:\s*/i, "")) + "</small>" : ""}
        ${reneg ? `<br><small class="cs-pop-passo">Próximo passo: lançar a renegociação no Sienge.</small>` : ""}</div>
        <div class="cs-pop-acoes">
          <button type="button" class="btn btn-primary btn-sm" onclick="DocAssinaturaApp.csArquivo('${chave}','signed',this)">Baixar assinado</button>
          <button type="button" class="btn btn-outline btn-sm" onclick="DocAssinaturaApp.csPopAbrir('${chave}')">Abrir</button>
        </div></div>`;
    }).join("");
    ov.innerHTML = `<div class="cs-pop" role="dialog" aria-modal="true" aria-labelledby="cs-pop-tit">
      <div class="cs-pop-topo"><span class="cs-pop-ico">✅</span><div><h3 id="cs-pop-tit">${atuais.length > 1 ? "Documentos assinados por todos" : "Documento assinado por todos"}</h3>
      <p>O PDF assinado também foi enviado para o seu e-mail.</p></div></div>
      <div class="cs-pop-lista">${linhas}</div>
      <div class="cs-pop-rodape"><button type="button" class="btn btn-fechar" onclick="DocAssinaturaApp.csPopFechar()">Fechar</button></div></div>`;
    ov.onclick = (e) => { if (e.target === ov) this.csPopFechar(); };
    ov.style.display = "flex";
  },
  csPopFechar() {
    const ov = document.getElementById("cs-concluido-pop");
    if (ov) ov.remove();
    this._csPopRows = [];
  },
  csPopAbrir(chave) {
    this.csPopFechar();
    this.csAberto = decodeURIComponent(chave);
    if (typeof window.switchTab === "function") window.switchTab("relacionamento_assinaturas");
    setTimeout(() => this.pintar(), 600);
  },
  toastCs(r, txt) {
    let box = document.getElementById("cs-toasts");
    if (!box) { box = document.createElement("div"); box.id = "cs-toasts"; document.body.appendChild(box); }
    const el = document.createElement("div");
    el.className = "cs-toast";
    el.innerHTML = `<b>${this.esc(txt)}</b><span>${this.esc(this.tipoLabel(r.tipo))} · ${this.esc(this.nomeExibido(r))}${r.titulo ? " · título " + this.esc(r.titulo) : ""}</span><div><button type="button" class="btn btn-primary btn-sm">Abrir</button><button type="button" class="btn btn-fechar btn-sm">Fechar</button></div>`;
    el.querySelector(".btn-fechar").onclick = () => el.remove();
    el.querySelector(".btn-primary").onclick = () => { el.remove(); this.csAberto = String(r.id); if (typeof window.switchTab === "function") window.switchTab("relacionamento_assinaturas"); setTimeout(() => this.pintar(), 600); };
    box.appendChild(el);
    setTimeout(() => el.remove(), 30000);
  },

  pintar() {
    const body = document.getElementById("docs-ass-body");
    if (!body) return;
    if (this.carregando) {
      body.innerHTML = `
        <div class="ml-load">
          <div class="loading-spinner" aria-hidden="true"></div>
          <div class="loading-status-text">Carregando os documentos…</div>
          <div class="ml-load-track"><div class="loading-progress-bar" style="width:40%"></div></div>
        </div>`;
      return;
    }
    const abas = [
      { id: "todos", label: "Todos", icon: "files" },
      { id: "meus", label: "Gerados por mim", icon: "user" }
    ];
    const tabs = `<div class="ml-tabs" role="tablist">${abas.map((t) => {
      const on = this.vista === t.id;
      return `<button type="button" role="tab" class="ml-tab${on ? " is-active" : ""}" aria-selected="${on ? "true" : "false"}" onclick="DocAssinaturaApp.setVista('${t.id}')"><i data-lucide="${t.icon}"></i> ${t.label}</button>`;
    }).join("")}</div>`;
    const opts = `<option value="">Todos os documentos</option>` + this.TIPOS.map((t) => `<option value="${t.id}"${this.tipo === t.id ? " selected" : ""}>${this.esc(t.label)}</option>`).join("");
    let rows = this.ordenar(this.visiveis());
    const fcs = this.filtroCs || "";
    if (fcs === "cs") rows = rows.filter((r) => r.clicksign && r.clicksign.envelopeId);
    if (fcs === "aguardando") rows = rows.filter((r) => r.clicksign && r.clicksign.envelopeId && !this.csFechado(r.clicksign));
    if (fcs === "assinados") rows = rows.filter((r) => r.clicksign && this.csFechado(r.clicksign));
    // 20/12/2026: cabeçalho em cartão; cada filtro da Clicksign mostra quantos documentos tem.
    const fcsAntes = this.filtroCs;
    this.filtroCs = "";
    const baseTodos = this.visiveis();
    this.filtroCs = "cs";
    const baseCs = this.visiveis();
    this.filtroCs = fcsAntes;
    const base = baseCs;
    const conta = {
      "": baseTodos.length,
      cs: base.filter((r) => r.clicksign && r.clicksign.envelopeId).length,
      aguardando: base.filter((r) => r.clicksign && r.clicksign.envelopeId && !this.csFechado(r.clicksign)).length,
      assinados: base.filter((r) => r.clicksign && this.csFechado(r.clicksign)).length
    };
    const chipsCs = `<div class="docs-cs-chips" role="group" aria-label="Filtro da Clicksign">${[["", "Todos"], ["cs", "Na Clicksign"], ["aguardando", "Aguardando assinatura"], ["assinados", "Assinados"]].map(([k, t]) => `<button type="button" class="${fcs === k ? "on" : ""}" aria-pressed="${fcs === k ? "true" : "false"}" onclick="DocAssinaturaApp.setFiltroCs('${k}')">${t} <em>${conta[k]}</em></button>`).join("")}</div>`;
    const pedidosBaixa = this.souAdmin() ? (this.itens || []).filter((r) => r && this.emAberto(r) && r.baixa && r.baixa.status === "pendente").length : 0;
    const nHoje = (this.itens || []).filter((r) => this.processadoHoje(r)).length;
    const hora = this.atualizadoEm ? new Date(this.atualizadoEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "";
    const faixa = `<div class="docs-atualiza">${this.atualizando ? "<span>⏳ Conferindo no Sienge o que já foi lançado…</span>" : `<span>${hora ? "✓ Atualizado às " + hora + " · " : ""}<b>${nHoje}</b> ${nHoje === 1 ? "processado" : "processados"} hoje</span><button type="button" onclick="DocAssinaturaApp.carregar()" title="Atualizar agora"><i data-lucide="refresh-cw"></i> Atualizar</button>`}</div>`;
    const aviso = (this.aviso ? `<p class="docs-aviso">${this.esc(this.aviso)}</p>` : "")
      + (pedidosBaixa ? `<p class="docs-aviso" style="background:#fffbeb;border:1px solid #fde68a;color:#92400e;"><strong>${pedidosBaixa} ${pedidosBaixa === 1 ? "pedido" : "pedidos"} de baixa</strong> aguardando sua aprovação (situação "Baixa pedida").</p>` : "");
    const grupos = new Map();
    rows.forEach((r) => {
      const id = this.centroDe(r) || "";
      if (!grupos.has(id)) grupos.set(id, []);
      grupos.get(id).push(r);
    });
    const ordem = [...grupos.keys()].sort((a, b) => String(a || "￿").localeCompare(String(b || "￿"), "pt-BR", { numeric: true }));
    const linha = (r) => {
      const tem = !!r.pdfUrl;
      const chave = encodeURIComponent(String(r.id));
      const distrato = this.botaoDistratoHtml(r);
      return `<tr>
            <td>${this.esc(this.quando(r.createdAt))}</td>
            <td>${this.esc(this.tipoLabel(r.tipo))}</td>
            <td class="docs-cliente" title="${this.esc(this.nomeExibido(r))}">${this.esc(this.nomeExibido(r))}</td>
            <td>${this.esc(r.titulo || "—")}</td>
            <td>${this.esc(this.rotuloUnidade(r))}</td>
            <td title="${this.esc(r.userName || "")}">${this.esc(r.userName || "—")}${this.mesmoUsuario(r) ? ` <span class="docs-voce">você</span>` : ""}</td>
            <td class="docs-cs-cel">${this.csSeloHtml(r)}</td>
            <td class="docs-sit-cel">${this.situacaoHtml(r)}</td>
            <td><div class="docs-acoes-box"><div class="docs-acoes-btns">${this.botoesBaixaHtml(r)}${distrato}</div><div class="docs-acoes-ico"><button type="button" class="tvig-ico" title="${tem ? "Consultar documento" : "PDF não salvo para consulta"}" style="${tem ? "" : "opacity:.35"}" onclick="DocAssinaturaApp.consultar('${chave}')"><i data-lucide="paperclip" style="width:15px;height:15px;"></i></button>${this.botaoLixeiraHtml(r)}</div></div></td>
          </tr>${this.csAberto === String(r.id) ? `<tr class="docs-cs-det"><td colspan="9">${this.csDetalheHtml(r)}</td></tr>` : ""}`;
    };
    const corpo = ordem.map((id) => {
      const lista = grupos.get(id) || [];
      const nome = id ? this.nomeCentro(id) : "";
      const rotulo = id ? (nome ? id + " - " + nome : id) : "Sem centro de custo";
      return `<tr class="docs-obra"><td colspan="9">${this.esc(rotulo)} <span>${lista.length}</span></td></tr>${lista.map(linha).join("")}`;
    }).join("");
    const tabela = rows.length
      ? `<div class="cc-scroll"><table class="cc-table docs-cc-table">
          <colgroup><col style="width:112px"><col style="width:118px"><col><col style="width:62px"><col style="width:104px"><col style="width:13%"><col style="width:210px"><col style="width:120px"><col style="width:200px"></colgroup>
          <thead><tr>
            ${this.th("quando", "Quando")}
            ${this.th("tipo", "Documento")}
            ${this.th("cliente", "Cliente")}
            ${this.th("titulo", "Título")}
            ${this.th("unidade", "Unidade")}
            ${this.th("quem", "Gerado por")}
            <th title="Enviado pelo Integra para assinatura digital na Clicksign">Clicksign</th>
            <th>Situação</th>
            <th class="is-center">Ações</th>
          </tr></thead>
          <tbody>${corpo}</tbody>
        </table></div>`
      : `<div class="docs-vazio"><i data-lucide="inbox"></i><strong>Nenhum documento nesta visão.</strong><span>Troque o filtro acima ou ligue "Mostrar finalizados".</span></div>`;
    body.innerHTML = `
      <div class="docs-cab">
        <div class="docs-cab-l1">${tabs}${faixa}</div>
        <div class="docs-cab-l2">
          <span class="docs-cab-rot">Clicksign</span>
          ${chipsCs}
          <div class="docs-cab-dir">
            <label class="docs-filtro"><span>Documento</span>
              <select class="form-control" onchange="DocAssinaturaApp.setTipo(this.value)">${opts}</select>
            </label>
            <label class="moura-switch docs-finalizados">
              <input type="checkbox" ${this.mostrarFinalizados ? "checked" : ""} onchange="DocAssinaturaApp.setFinalizados(this.checked)" aria-label="Mostrar finalizados">
              <span class="moura-switch-track" aria-hidden="true"></span>
              <span class="moura-switch-text">Mostrar finalizados</span>
            </label>
          </div>
        </div>
        <div class="docs-cab-l3"><label class="docs-busca"><i data-lucide="search"></i><input type="search" id="docs-busca" class="form-control" placeholder="Buscar por nome do cliente ou número do título" value="${this.esc(this.busca || "")}" oninput="DocAssinaturaApp.setBusca(this.value)" aria-label="Buscar por nome do cliente ou número do título"></label></div>
      </div>
      ${aviso}
      ${tabela}`;
    if (window.lucide && lucide.createIcons) lucide.createIcons();
    if (!this._caixaLigada) {
      this._caixaLigada = true;
      document.addEventListener("scroll", () => this.esconderCaixaDistrato(), true);
    }
    this.avaliarDistratosVisiveis();
  }
};

window.DocAssinaturaApp = DocAssinaturaApp;

/* 24/12/2026: lembrete na Agenda: documento gerado fora da Clicksign (assinatura no papel) que está há 5 dias ou mais
   em "aguardando". O operador vê os dele; o administrador vê todos (ou os do operador escolhido na Agenda).
   Os que foram pela Clicksign ficam fora: a rotina da Clicksign já acompanha e lembra os assinantes. */
window.DocsParados = {
  DIAS: 5,
  dados: null,
  aberto: false,
  esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); },
  admin() { return typeof window.crmAdministradorReal === "function" && !!window.crmAdministradorReal(); },
  /** Lista pura (testável): aguardando, sem Clicksign, com N dias ou mais. */
  filtrar(rows, agora, dias) {
    const lim = (agora || Date.now()) - (dias || this.DIAS) * 86400000;
    return (rows || []).filter((r) => r && r.status === "aguardando" && !(r.clicksign && r.clicksign.envelopeId)
      && Date.parse(r.createdAt || r.created_at || "") <= lim)
      .sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
  },
  diasDesde(s) { return Math.max(0, Math.floor((Date.now() - Date.parse(s || "")) / 86400000)); },
  async agenda() {
    if (!document.getElementById("agenda-docs-parados-container")) return;
    if (this.dados) this.pintar();
    if (this.dados && Date.now() - (this._lidoEm || 0) < 10 * 60000) return;
    this._lidoEm = Date.now();
    try {
      const rows = window.DadosCobranca ? await window.DadosCobranca.tabela(DocAssinaturaApp.COL).listar({ filtros: [["status", "eq", "aguardando"]] }) : [];
      this.dados = this.filtrar(rows || [], Date.now(), this.DIAS);
    } catch (e) { console.warn("[Docs parados]", e); this.dados = this.dados || []; }
    this.pintar();
  },
  meus() {
    const lista = this.dados || [];
    if (this.admin()) {
      const sel = String(window.AgendaSelectedOperator || "").trim().toUpperCase();
      return sel && sel !== "TODOS" ? lista.filter((r) => String(r.userName || "").trim().toUpperCase() === sel) : lista;
    }
    return lista.filter((r) => DocAssinaturaApp.mesmoUsuario(r));
  },
  alternar() { this.aberto = !this.aberto; this.pintar(); },
  abrirTela() { if (typeof window.switchTab === "function") window.switchTab("relacionamento_assinaturas", "Documentos para assinar"); },
  pintar() {
    const box = document.getElementById("agenda-docs-parados-container");
    if (!box) return;
    const lista = this.meus();
    if (!lista.length) { box.style.display = "none"; box.innerHTML = ""; return; }
    const n = lista.length, adm = this.admin();
    const itens = this.aberto ? "<div class=\"cxa-lista\">" + lista.map((r) => {
      const d = this.diasDesde(r.createdAt);
      return "<div class=\"cxa-it" + (d >= 15 ? " vermelho" : d >= 10 ? " amarelo" : "") + "\"><div class=\"cxa-tx\"><b>" + this.esc(r.tipoLabel || DocAssinaturaApp.tipoLabel(r.tipo)) + " · título " + this.esc(r.titulo) + "</b>"
        + "<span>" + this.esc(r.cliente) + (r.unidade && r.unidade !== "—" ? " · " + this.esc(r.unidade) : "") + "</span></div>"
        + "<em>há " + d + " dia" + (d === 1 ? "" : "s") + (adm && r.userName ? " · " + this.esc(r.userName) : "") + "</em></div>";
    }).join("") + "</div>" : "";
    box.style.display = "block";
    box.innerHTML = "<div class=\"cxa-card\"><div class=\"cxa-head\"><span class=\"cxa-ico\">📝</span><div class=\"cxa-msg\"><b>" + n + " documento" + (n === 1 ? "" : "s") + " parado" + (n === 1 ? "" : "s") + " há " + this.DIAS + " dias ou mais</b>"
      + "<span>Gerado" + (n === 1 ? "" : "s") + " para assinatura fora da Clicksign e ainda em \"aguardando\". Confira com o cliente e, assinado, lance em Documentos para assinar.</span></div>"
      + "<button type=\"button\" class=\"btn btn-secondary btn-sm\" onclick=\"DocsParados.alternar()\">" + (this.aberto ? "Ocultar" : "Ver documentos") + "</button>"
      + "<button type=\"button\" class=\"btn btn-primary btn-sm\" onclick=\"DocsParados.abrirTela()\">Abrir Documentos para assinar</button></div>" + itens + "</div>";
  }
};

window.PopupPrevias = window.PopupPrevias || {};
window.PopupPrevias["documentos"] = function () { DocAssinaturaApp.previaAlertaPendentes(); };
window.PopupPrevias["baixa-documentos"] = function () { DocAssinaturaApp.previaPopupBaixas(); };
window.PopupPrevias["permuta-transferencia"] = function () { DocAssinaturaApp.previaPopupPermuta(); };
window.PopupPrevias["permuta-concluida"] = function () { DocAssinaturaApp.previaPopupCiente(); };

document.addEventListener("tabChanged", (e) => {
  if (e.detail === "relacionamento_assinaturas") DocAssinaturaApp.abrir();
});

document.addEventListener("DOMContentLoaded", function () {
  let tentativas = 0;
  const tentar = function () {
    tentativas += 1;
    const app = window.DocAssinaturaApp;
    if (!app || typeof app.avisarPendentes !== "function" || !app.usuarioEfetivo()) {
      if (tentativas < 20) setTimeout(tentar, 1000);
      return;
    }
    app.avisarPendentes();
    // Administrador: pedidos de baixa aguardando, no login e a cada 5 minutos.
    app.avisarBaixasAdmin();
    // 14/12/2026 (Z92): andamento da Clicksign sem clicar: aviso a cada 2 min; lista aberta relida a cada 60 s.
    app.avisarClicksign();
    // 23/12/2026: pedidos de cancelamento na Clicksign (ADMINISTRADOR PRINCIPAL), no login e a cada 15 minutos.
    app.verificarPedidosCancelamento();
    if (!app._timerCsCanc) app._timerCsCanc = setInterval(() => app.verificarPedidosCancelamento(), 15 * 60 * 1000);
    if (!app._timerCs) app._timerCs = setInterval(() => { app.avisarClicksign(); if (document.getElementById("docs-ass-body") && document.getElementById("docs-ass-body").offsetParent) app.lerClicksign(); }, 60 * 1000);
    // 15/12/2026: distrato permuta com os clientes já assinados → transferência de valores (ADMINISTRADOR PRINCIPAL).
    app.avisarTransferenciaPermuta();
    // 20/12/2026: quem gerou o distrato permuta é avisado quando as baixas terminam; distrato assinado vai para a unidade.
    app.avisarPermutaConcluida();
    app.anexarAssinados();
    if (!app._timerBaixa) app._timerBaixa = setInterval(() => { app.avisarBaixasAdmin(); app.avisarTransferenciaPermuta(); app.avisarPermutaConcluida(); app.anexarAssinados(); }, 5 * 60 * 1000);
  };
  setTimeout(tentar, 2500);
});
