/* Card "Respostas de clientes" na home do operador interno (caixa recebimentos@, 05/12/2026).
   Os dados vêm da rota caixa-recebimentos (servidor lê a caixa a cada 30 minutos e identifica o cliente pelo e-mail).
   Operador: vê as pendentes da carteira dele (operador da última ocorrência com retorno ou assignedOperator da fila).
   Administrador: vê todas, com filtro por operador e a aba "Sem identificação / outros". */
window.CaixaRespostas = {
  estado: { dados: null, aba: "pendentes", operador: "", carregando: false, erro: "" },

  esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  },

  async chamar(corpo) {
    const auth = window.MouraAuth;
    const token = auth && typeof auth.getIntegraToken === "function" ? await auth.getIntegraToken() : "";
    const headers = { "Content-Type": "application/json" };
    if (token) headers["X-Integra-Token"] = token;
    const res = await fetch("/api/caixa-recebimentos", { method: "POST", headers, body: JSON.stringify(corpo || {}) });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error((body && body.error) || ("HTTP " + res.status));
    return body || {};
  },

  usuario() {
    const H = window.HomeDashboard;
    return (H && typeof H.getViewUser === "function" && H.getViewUser())
      || (typeof window.crmUsuarioEfetivo === "function" && window.crmUsuarioEfetivo()) || (window.AppState && window.AppState.currentUser) || null;
  },

  ehDoOperador(op, user) {
    if (!op || !user) return false;
    if (typeof window.crmOperadorDaReguaEhUsuario === "function") return window.crmOperadorDaReguaEhUsuario(op, user);
    const n = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toUpperCase();
    return n(op) === n(user.name);
  },

  // Operador do cliente pela fila carregada (rawClientList.assignedOperator).
  operadorDaFila(cid) {
    const lista = Array.isArray(window.rawClientList) ? window.rawClientList : [];
    const c = lista.find((x) => String(x && (x.customerId || x.id)) === String(cid));
    return (c && c.assignedOperator) || "";
  },

  operadorDe(m) {
    const ids = m.customer_id ? [m.customer_id] : (m.customer_ids || []);
    for (const id of ids) { const op = this.operadorDaFila(id); if (op) return op; }
    return m.operador || "";
  },

  // Atraso em dias úteis: amarelo depois de 1, vermelho depois de 2.
  atraso(m) {
    if (m.status !== "pendente") return "";
    const dia = String(m.recebido_em || "").slice(0, 10);
    const hoje = typeof window.crmIsoLocal === "function" ? window.crmIsoLocal(new Date()) : new Date().toISOString().slice(0, 10);
    const soma = (n) => (typeof window.addBusinessDaysIso === "function" ? window.addBusinessDaysIso(dia, n) : dia);
    if (soma(2) < hoje) return "vermelho";
    if (soma(1) < hoje) return "amarelo";
    return "";
  },

  espera(iso) {
    const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
    if (min < 60) return min + " min";
    const h = Math.round(min / 60);
    if (h < 48) return h + " h";
    return Math.round(h / 24) + " dias";
  },

  async carregar(forcar) {
    const box = document.getElementById("home-op-respostas-container");
    if (!box) return;
    if (this.estado.carregando) return;
    if (this.estado.dados && !forcar) return this.pintar();
    this.estado.carregando = true;
    box.style.display = "block";
    if (!this.estado.dados) box.innerHTML = "<div class=\"cxr-card\"><div class=\"cxr-head\"><b>Respostas de clientes</b></div><div class=\"cxr-vazio\">Carregando…</div></div>";
    try {
      this.estado.dados = await this.chamar({ acao: "listar", outros: true });
      this.estado.erro = "";
    } catch (e) {
      this.estado.erro = String((e && e.message) || e);
    }
    this.estado.carregando = false;
    this.pintar();
  },

  visiveis() {
    const d = this.estado.dados || {};
    const user = this.usuario();
    const admin = !!d.admin;
    let lista = (d.mensagens || []).slice();
    if (this.estado.aba === "outros") return lista.filter((m) => m.classificacao === "outros" || m.classificacao === "a_identificar");
    lista = lista.filter((m) => m.classificacao !== "outros");
    if (this.estado.aba === "pendentes") lista = lista.filter((m) => m.status === "pendente");
    if (!admin) lista = lista.filter((m) => this.ehDoOperador(this.operadorDe(m), user));
    else if (this.estado.operador) lista = lista.filter((m) => this.operadorDe(m) === this.estado.operador);
    return lista;
  },

  pintar() {
    const box = document.getElementById("home-op-respostas-container");
    if (!box) return;
    const d = this.estado.dados || {};
    if (this.estado.erro) {
      box.style.display = "block";
      box.innerHTML = "<div class=\"cxr-card\"><div class=\"cxr-head\"><b>Respostas de clientes</b></div><div class=\"cxr-vazio\">Não consegui ler a caixa: " + this.esc(this.estado.erro) + "</div></div>";
      return;
    }
    const admin = !!d.admin;
    const lista = this.visiveis();
    const nomes = d.nomes || {};
    const todas = (d.mensagens || []).filter((m) => m.classificacao !== "outros");
    const ops = admin ? [...new Set(todas.map((m) => this.operadorDe(m)).filter(Boolean))].sort() : [];
    const pend = (admin ? todas : todas.filter((m) => this.ehDoOperador(this.operadorDe(m), this.usuario()))).filter((m) => m.status === "pendente").length;
    if (!admin && !pend && this.estado.aba === "pendentes" && !lista.length) {
      box.style.display = "none";
      return;
    }
    box.style.display = "block";
    const aba = (id, rot) => "<button type=\"button\" class=\"cxr-aba" + (this.estado.aba === id ? " ativa" : "") + "\" onclick=\"CaixaRespostas.trocarAba('" + id + "')\">" + rot + "</button>";
    const linhas = lista.slice(0, 80).map((m) => {
      const cor = this.atraso(m);
      const cid = m.customer_id || "";
      const nome = cid ? (nomes[cid] || ("Cliente " + cid)) : (m.customer_ids && m.customer_ids.length ? "A identificar (" + m.customer_ids.length + " clientes com este e-mail)" : (m.de_nome || m.de));
      const st = m.status === "pendente" ? "<span class=\"cxr-st pend " + cor + "\">Sem resposta · " + this.espera(m.recebido_em) + "</span>"
        : "<span class=\"cxr-st ok\">" + (m.status === "respondida" ? "Respondida" : (m.status === "resolvida" ? "Resolvida" : "Ignorada")) + (m.respondido_por ? " · " + this.esc(m.respondido_por) : "") + "</span>";
      const escolher = m.classificacao === "a_identificar" && (m.customer_ids || []).length
        ? "<select class=\"cxr-sel\" onchange=\"CaixaRespostas.identificar('" + this.esc(m.id) + "', this.value)\"><option value=\"\">É de qual cliente?</option>"
          + m.customer_ids.map((id) => "<option value=\"" + this.esc(id) + "\">" + this.esc(nomes[id] || id) + " (" + this.esc(id) + ")</option>").join("") + "</select>" : "";
      return "<div class=\"cxr-item " + cor + "\">"
        + "<div class=\"cxr-top\"><b>" + this.esc(nome) + "</b>" + st + "</div>"
        + "<div class=\"cxr-de\">" + this.esc(m.de) + " · " + this.esc(new Date(m.recebido_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })) + (m.pasta ? " · " + this.esc(m.pasta) : "") + (admin && this.operadorDe(m) ? " · " + this.esc(this.operadorDe(m)) : "") + "</div>"
        + "<div class=\"cxr-assunto\">" + this.esc(m.assunto || "(sem assunto)") + "</div>"
        + "<div class=\"cxr-prev\">" + this.esc(m.preview || "") + "</div>"
        + "<div class=\"cxr-acoes\">" + escolher
        + (cid ? "<button type=\"button\" class=\"btn btn-secondary btn-sm\" onclick=\"CaixaRespostas.abrirFicha('" + this.esc(cid) + "')\">Abrir ficha</button>" : "")
        + "<button type=\"button\" class=\"btn btn-secondary btn-sm\" onclick=\"CaixaRespostas.ler('" + this.esc(m.id) + "')\">Ler</button>"
        + (m.status === "pendente" && m.classificacao !== "outros" ? "<button type=\"button\" class=\"btn btn-primary btn-sm\" onclick=\"CaixaRespostas.responder('" + this.esc(m.id) + "')\">Responder</button>"
          + "<button type=\"button\" class=\"btn btn-secondary btn-sm\" onclick=\"CaixaRespostas.resolver('" + this.esc(m.id) + "')\">Marcar resolvido</button>" : "")
        + "</div></div>";
    }).join("");
    box.innerHTML = "<div class=\"cxr-card\">"
      + "<div class=\"cxr-head\"><b>Respostas de clientes</b>" + (pend ? " <span class=\"cxr-badge\">" + pend + "</span>" : "")
      + "<span class=\"cxr-sub\">Caixa " + this.esc(d.caixa || "recebimentos@") + (d.ultimaEm ? " · lida às " + this.esc(new Date(d.ultimaEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })) : "") + "</span>"
      + "<button type=\"button\" class=\"btn btn-secondary btn-sm\" style=\"margin-left:auto\" onclick=\"CaixaRespostas.sincronizar()\">Ler caixa agora</button></div>"
      + "<div class=\"cxr-abas\">" + aba("pendentes", "Sem resposta") + aba("todas", "Últimos 15 dias") + (admin ? aba("outros", "Sem identificação / outros") : "")
      + (admin && this.estado.aba !== "outros" ? "<select class=\"cxr-sel\" onchange=\"CaixaRespostas.filtrarOperador(this.value)\"><option value=\"\">Todos os operadores</option>"
        + ops.map((o) => "<option" + (o === this.estado.operador ? " selected" : "") + ">" + this.esc(o) + "</option>").join("") + "</select>" : "")
      + "</div>"
      + "<div class=\"cxr-lista\">" + (linhas || "<div class=\"cxr-vazio\">Nenhuma mensagem aqui.</div>") + "</div></div>";
  },

  trocarAba(a) { this.estado.aba = a; this.pintar(); },
  filtrarOperador(o) { this.estado.operador = o; this.pintar(); },

  abrirFicha(cid) {
    if (typeof window.openCustomerFromRelacionamento === "function") window.openCustomerFromRelacionamento(cid);
  },

  async sincronizar() {
    try {
      const r = await this.chamar({ acao: "sincronizar" });
      const s = r.resumo || {};
      if (typeof window.showToast === "function") window.showToast("Caixa lida: " + (s.novas || 0) + " novas (" + (s.clientes || 0) + " de clientes).", "success");
    } catch (e) {
      alert("Não consegui ler a caixa agora: " + ((e && e.message) || e));
    }
    this.carregar(true);
  },

  async ler(id) {
    const m = ((this.estado.dados || {}).mensagens || []).find((x) => x.id === id);
    let texto = (m && m.preview) || "";
    try { texto = (await this.chamar({ acao: "ler", id })).texto || texto; } catch (e) {}
    this.modal("Mensagem de " + ((m && m.de) || ""), "<div class=\"cxr-assunto\">" + this.esc((m && m.assunto) || "") + "</div><pre class=\"cxr-texto\">" + this.esc(texto) + "</pre>", null);
  },

  responder(id) {
    const m = ((this.estado.dados || {}).mensagens || []).find((x) => x.id === id);
    if (!m) return;
    this.modal("Responder a " + m.de,
      "<div class=\"cxr-assunto\">Re: " + this.esc(m.assunto || "") + "</div><div class=\"cxr-prev\" style=\"margin:6px 0 10px\">" + this.esc(m.preview || "") + "</div>"
      + "<textarea id=\"cxr-resp\" rows=\"8\" style=\"width:100%;box-sizing:border-box\" placeholder=\"Escreva a resposta. Ela sai da caixa " + this.esc((this.estado.dados || {}).caixa || "") + ", na mesma conversa do Outlook.\"></textarea>",
      async () => {
        const texto = (document.getElementById("cxr-resp") || {}).value || "";
        if (!texto.trim()) { alert("Escreva a resposta."); return false; }
        await this.chamar({ acao: "responder", id, texto });
        if (typeof window.showToast === "function") window.showToast("Resposta enviada e registrada na ficha.", "success");
        this.carregar(true);
        return true;
      }, "Enviar resposta");
  },

  async resolver(id) {
    if (!confirm("Marcar como resolvido sem responder por e-mail?")) return;
    try { await this.chamar({ acao: "resolver", id }); } catch (e) { alert((e && e.message) || e); }
    this.carregar(true);
  },

  async identificar(id, customerId) {
    if (!customerId) return;
    try { await this.chamar({ acao: "identificar", id, customerId }); } catch (e) { alert((e && e.message) || e); }
    this.carregar(true);
  },

  modal(titulo, corpo, aoConfirmar, rotulo) {
    const antigo = document.getElementById("cxr-modal");
    if (antigo) antigo.remove();
    const ov = document.createElement("div");
    ov.id = "cxr-modal";
    ov.className = "cxr-overlay";
    ov.innerHTML = "<div class=\"cxr-modal\"><div class=\"cxr-head\"><b>" + this.esc(titulo) + "</b><button type=\"button\" class=\"tvig-ico\" style=\"margin-left:auto\" data-fechar>✕</button></div>"
      + "<div class=\"cxr-mcorpo\">" + corpo + "</div><div class=\"cxr-acoes\" style=\"justify-content:flex-end\"><button type=\"button\" class=\"btn btn-secondary btn-sm\" data-fechar>Fechar</button>"
      + (aoConfirmar ? "<button type=\"button\" class=\"btn btn-primary btn-sm\" data-ok>" + this.esc(rotulo || "OK") + "</button>" : "") + "</div></div>";
    document.body.appendChild(ov);
    ov.querySelectorAll("[data-fechar]").forEach((b) => b.addEventListener("click", () => ov.remove()));
    const ok = ov.querySelector("[data-ok]");
    if (ok) ok.addEventListener("click", async () => {
      ok.disabled = true;
      try { if (await aoConfirmar()) ov.remove(); } catch (e) { alert((e && e.message) || e); }
      ok.disabled = false;
    });
  }
};
