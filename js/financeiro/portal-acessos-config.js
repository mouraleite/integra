/* 15/12/2026: Prestação de contas › Configurações › passo "Portal do parceiro".
   Quem acessa o portal (e-mail liberado, sócio de cada acesso) e o que a parceria vê.
   Antes ficava no app do parceiro e nas abas do Portal; agora a configuração mora aqui.
   Usa /api/parceiro (acessos, acesso, acesso-socio, visibilidade); só o administrador grava. */
(function () {
  const TOPICOS = [["dfc", "DFC do projeto e repasses"], ["vendas", "Vendas e distratos"], ["perfil", "Perfil das vendas"], ["estoque", "Estoque de lotes"],
    ["receb", "Recebimento nos próximos 12 meses"], ["anos", "Recebíveis ao longo dos anos"], ["carteira", "Situação dos contratos"], ["inad", "Inadimplência"],
    ["vmkt", "Verba de marketing"], ["vcom", "Verba comercial"], ["obras", "Andamento da obra"], ["rel", "Relatórios"], ["docs", "Biblioteca de documentos"]];

  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  async function api(caminho, corpo) {
    const r = await fetch("/api/parceiro" + caminho, {
      method: corpo ? "POST" : "GET",
      headers: Object.assign({ Accept: "application/json" }, corpo ? { "Content-Type": "application/json" } : {}),
      body: corpo ? JSON.stringify(corpo) : undefined
    });
    let j = {};
    try { j = await r.json(); } catch (e) {}
    if (!r.ok) throw new Error(j.error || "Erro " + r.status);
    return j;
  }

  const App = {
    est: { id: "", acessos: null, socios: [], ocultos: null, erro: "", msg: "", msgVis: "" },

    html(p) {
      if (!p || !p.id) return `<div class="crm-card" style="padding:20px;color:#64748b;">Salve a prestação de contas para liberar o portal.</div>`;
      return `<div id="pac-root" data-parceria="${esc(p.id)}">${this.corpo(p)}</div>`;
    },

    corpo(p) {
      const e = this.est;
      if (e.id !== String(p.id)) return `<div class="crm-card" style="padding:20px;color:#64748b;">Carregando os acessos…</div>`;
      if (e.erro) return `<div class="crm-card" style="padding:20px;color:#b91c1c;">${esc(e.erro)}</div>`;
      const socios = e.socios || [];
      const lista = e.acessos || [];
      const linhas = lista.map((a) => `<tr class="${a.ativo ? "" : "pac-off"}">
          <td><strong>${esc(a.email)}</strong></td>
          <td>${socios.length ? `<select class="form-control pac-socio" data-pac-socio="${esc(a.email)}"><option value="">— não definido —</option>${socios.map((x) => `<option value="${esc(x.id)}"${String(a.socio) === String(x.id) ? " selected" : ""}>${esc(x.nome)}</option>`).join("")}</select>` : "—"}</td>
          <td>${a.ativo ? `<span class="pac-tag is-on">Liberado</span>` : `<span class="pac-tag">Desligado</span>`}</td>
          <td>${esc(a.criado_por || "—")}</td>
          <td style="text-align:right;"><button type="button" class="btn btn-outline btn-sm" data-pac-ac="${esc(a.email)}" data-on="${a.ativo ? "0" : "1"}">${a.ativo ? "Desligar" : "Religar"}</button></td>
        </tr>`).join("");
      const oc = new Set(e.ocultos || []);
      return `<div class="pac-grid">
        <div class="crm-card pac-card">
          <h3 class="pac-tit">Quem acessa o portal</h3>
          <p class="pac-nota">Cada e-mail liberado entra no app do parceiro e vê só esta parceria. "Quem é" define o sócio: os documentos individuais e o repasse seguem essa escolha.</p>
          <table class="cc-table pac-tab"><thead><tr><th>E-mail</th><th>Quem é</th><th>Situação</th><th>Liberado por</th><th></th></tr></thead>
            <tbody>${linhas || `<tr><td colspan="5" style="color:#64748b;">Nenhum parceiro liberado nesta parceria.</td></tr>`}</tbody></table>
          <div class="pac-novo"><input type="email" class="form-control" id="pac-email" placeholder="e-mail do parceiro" autocomplete="off"><button type="button" class="btn btn-primary" id="pac-liberar">Liberar acesso</button></div>
          ${e.msg ? `<p class="pac-msg">${esc(e.msg)}</p>` : ""}
          <p class="pac-nota">O parceiro precisa ser convidado como usuário externo no Entra ID da Moura Leite. Depois ele entra em integra-mouraleite.vercel.app/vistoria-app com o e-mail dele.</p>
        </div>
        <div class="crm-card pac-card">
          <h3 class="pac-tit">O que esta parceria vê</h3>
          ${e.ocultos === null ? `<p class="pac-nota">Carregando…</p>` : TOPICOS.map(([id, nome]) => `<label class="pac-vis"><input type="checkbox" data-pac-vis="${id}" ${oc.has(id) ? "" : "checked"}> <span>${esc(nome)}</span></label>`).join("")}
          ${e.msgVis ? `<p class="pac-msg">${esc(e.msgVis)}</p>` : ""}
        </div>
      </div>`;
    },

    /** Chamado depois do render da parametrização. */
    montar(p) {
      const root = document.getElementById("pac-root");
      if (!root || !p || !p.id) return;
      if (this.est.id !== String(p.id)) { this.carregar(p); return; }
      this.ligar(p);
    },

    pintar(p) {
      const root = document.getElementById("pac-root");
      if (!root || root.getAttribute("data-parceria") !== String(p.id)) return;
      root.innerHTML = this.corpo(p);
      this.ligar(p);
    },

    async carregar(p) {
      const id = String(p.id);
      this.est = { id, acessos: null, socios: [], ocultos: null, erro: "", msg: "", msgVis: "" };
      try {
        const [a, v] = await Promise.all([api("?acao=acessos&parceria=" + encodeURIComponent(id)), api("?acao=visibilidade&parceria=" + encodeURIComponent(id))]);
        if (this.est.id !== id) return;
        this.est.acessos = a.acessos || []; this.est.socios = a.socios || []; this.est.ocultos = v.ocultos || [];
      } catch (e) { if (this.est.id === id) this.est.erro = e.message; }
      this.pintar(p);
    },

    async recarregarAcessos(p) {
      const a = await api("?acao=acessos&parceria=" + encodeURIComponent(p.id));
      this.est.acessos = a.acessos || []; this.est.socios = a.socios || [];
    },

    ligar(p) {
      const root = document.getElementById("pac-root");
      if (!root) return;
      const id = String(p.id);
      const b = root.querySelector("#pac-liberar");
      if (b) b.onclick = () => {
        const email = String((root.querySelector("#pac-email") || {}).value || "").trim().toLowerCase();
        if (email) this.gravarAcesso(p, email, true);
      };
      root.querySelectorAll("[data-pac-ac]").forEach((x) => { x.onclick = () => this.gravarAcesso(p, x.getAttribute("data-pac-ac"), x.getAttribute("data-on") === "1"); });
      root.querySelectorAll("[data-pac-socio]").forEach((x) => { x.onchange = async () => {
        this.est.msg = "Gravando…"; this.pintar(p);
        try { await api("?acao=acesso-socio", { email: x.getAttribute("data-pac-socio"), parceria: id, socio: x.value }); await this.recarregarAcessos(p); this.est.msg = "Sócio do acesso gravado."; }
        catch (e) { this.est.msg = e.message; }
        this.pintar(p);
      }; });
      root.querySelectorAll("[data-pac-vis]").forEach((x) => { x.onchange = () => this.gravarVisibilidade(p); });
    },

    async gravarAcesso(p, email, ativo) {
      this.est.msg = "Gravando…"; this.pintar(p);
      try { await api("?acao=acesso", { email, parceria: String(p.id), ativo }); await this.recarregarAcessos(p); this.est.msg = ativo ? "Acesso liberado para " + email + "." : "Acesso desligado."; }
      catch (e) { this.est.msg = e.message; }
      this.pintar(p);
    },

    async gravarVisibilidade(p) {
      const root = document.getElementById("pac-root");
      if (!root) return;
      const ocultos = [...root.querySelectorAll("[data-pac-vis]")].filter((x) => !x.checked).map((x) => x.getAttribute("data-pac-vis"));
      this.est.ocultos = ocultos; this.est.msgVis = "Gravando…"; this.pintar(p);
      try { const o = await api("?acao=visibilidade", { parceria: String(p.id), ocultos }); this.est.ocultos = o.ocultos || ocultos; this.est.msgVis = "Gravado. O parceiro vê só os tópicos marcados."; }
      catch (e) { this.est.msgVis = e.message; }
      this.pintar(p);
    }
  };

  window.PortalAcessosConfigApp = App;
})();
