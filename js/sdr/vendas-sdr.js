/* SDR › Vendas SDR (15/12/2026).
   Origem SDR = tipo de venda do CV com "SDR" (como o app reconhece). Dados da leitura das reservas do CV
   (/api/cv-estoque?acao=reservas): em andamento em l (tipo de venda na posição 14) e vendas do SDR dos
   últimos 24 meses em vsdr [id, dataVenda, dataCancelamento, empCod, empNome, unidade, corretor, valor].
   Sem dados do cliente. Quem vê: administrador ou sub_sdr_geral_vendas_acessar. */
(function () {
  "use strict";
  const ROOT = "sdr-vendas-root";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (x) => String(x || "").toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
  const dataBr = (iso) => { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : "—"; };
  const isoDe = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const ehSdr = (t) => /SDR/i.test(String(t || ""));
  const diasDesde = (iso) => { const t = Date.parse(String(iso || "").slice(0, 10) + "T12:00:00"); return isFinite(t) ? Math.max(0, Math.floor((Date.now() - t) / 864e5)) : null; };
  const usuario = () => { const u = (window.AppState && AppState.currentUser) || {}; return { nome: u.name || u.nome || "", email: String(u.email || "").toLowerCase() }; };
  const ehAdmin = () => { try { return typeof window.isCrmSuperAdmin === "function" && !!window.isCrmSuperAdmin(); } catch (e) { return false; } };
  const temPerm = () => { if (ehAdmin()) return true; const p = (window.AppState && AppState.currentUser && AppState.currentUser.permissions) || []; return Array.isArray(p) && p.includes("sub_sdr_geral_vendas_acessar"); };
  /** O corretor do CV é a pessoa logada? Primeiro e último nome batem. */
  const ehEu = (corretor, nome) => {
    const n = norm(nome).split(" ").filter((w) => w.length > 2);
    if (n.length < 2) return false;
    const c = " " + norm(corretor) + " ";
    return c.indexOf(" " + n[0] + " ") >= 0 && c.indexOf(" " + n[n.length - 1] + " ") >= 0;
  };

  function css() {
    if (document.getElementById("vsdr-css")) return;
    const st = document.createElement("style");
    st.id = "vsdr-css";
    st.textContent = `
#${ROOT} .vs-topo { padding: 16px 18px; margin-bottom: 14px; }
#${ROOT} .vs-cab { display: flex; gap: 16px; align-items: flex-start; justify-content: space-between; flex-wrap: wrap; }
#${ROOT} .vs-tit { margin: 0; font-size: 1.1rem; color: #105436; }
#${ROOT} .vs-sub { margin: 4px 0 0; color: #64748b; font-size: .84rem; }
#${ROOT} .vs-acoes { display: flex; gap: 8px; flex-wrap: wrap; }
#${ROOT} .vs-filtros { display: flex; gap: 10px; align-items: flex-end; flex-wrap: wrap; margin-top: 14px; }
#${ROOT} .vs-filtros label { display: flex; flex-direction: column; gap: 3px; font-size: .74rem; font-weight: 700; color: #475569; }
#${ROOT} .vs-filtros input[type=date], #${ROOT} .vs-filtros select { height: 36px; border: 1px solid #cbd5e1; border-radius: 8px; padding: 0 8px; font: inherit; font-weight: 400; }
#${ROOT} .vs-atalhos { display: flex; gap: 6px; flex-wrap: wrap; }
#${ROOT} .vs-atalhos button { height: 36px; border: 1px solid #cbd5e1; background: #fff; border-radius: 8px; padding: 0 10px; font-size: .78rem; font-weight: 700; color: #334155; cursor: pointer; }
#${ROOT} .vs-atalhos button.on { background: #105436; color: #fff; border-color: #105436; }
#${ROOT} .vs-chk { flex-direction: row !important; align-items: center; gap: 6px !important; height: 36px; font-size: .82rem !important; }
#${ROOT} .vs-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
#${ROOT} .vs-kpi { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; }
#${ROOT} .vs-kpi span { display: block; font-size: .72rem; font-weight: 800; color: #64748b; text-transform: uppercase; letter-spacing: .03em; }
#${ROOT} .vs-kpi strong { display: block; font-size: 1.6rem; color: #0f172a; margin-top: 4px; }
#${ROOT} .vs-kpi small { color: #105436; font-weight: 700; }
#${ROOT} .vs-bloco { padding: 14px 16px; margin-bottom: 14px; }
#${ROOT} .vs-bloco h4 { margin: 0 0 10px; font-size: .95rem; color: #105436; display: flex; gap: 8px; align-items: baseline; }
#${ROOT} .vs-bloco h4 small { color: #64748b; font-weight: 600; font-size: .78rem; }
#${ROOT} .vs-tab td { font-size: .8rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 320px; }
#${ROOT} .vs-tab .is-right { text-align: right; }
#${ROOT} .vs-canc td { color: #94a3b8; text-decoration: line-through; }
#${ROOT} .vs-vazio { padding: 22px; text-align: center; color: #64748b; }
#${ROOT} .vs-aviso { color: #b45309; font-size: .8rem; margin-top: 8px; }
@media (max-width: 900px) { #${ROOT} .vs-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }`;
    document.head.appendChild(st);
  }

  const hoje = new Date();
  const App = {
    doc: null, carregando: false, erro: "", atualizando: false,
    f: { de: isoDe(new Date(hoje.getFullYear(), hoje.getMonth(), 1)), ate: isoDe(hoje), atalho: "mes", corretor: "", minhas: false, canceladas: false },

    root() { return document.getElementById(ROOT); },
    async init() {
      css();
      const r = this.root(); if (!r) return;
      if (!temPerm()) { r.innerHTML = `<div class="crm-card vs-vazio">Sem acesso às Vendas SDR.</div>`; return; }
      this.render();
      await this.carregar();
    },
    async carregar() {
      this.carregando = true; this.erro = ""; this.pintar();
      try {
        const r = await fetch("/api/cv-estoque?acao=reservas", { credentials: "same-origin" });
        if (!r.ok) throw new Error("HTTP " + r.status);
        this.doc = await r.json();
      } catch (e) { this.erro = (e && e.message) || String(e); }
      this.carregando = false;
      this.pintar();
    },
    async atualizarCv() {
      if (this.atualizando) return;
      this.atualizando = true; this.pintar();
      try {
        const r = await fetch("/api/cv-estoque", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "atualizar" }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || "HTTP " + r.status);
        this.msg = j.recente ? "A leitura do CV é recente (menos de 5 min); já está atualizada." : j.andamento ? "Leitura do CV em andamento" + (j.total ? " (página " + j.pagina + " de " + j.total + ")" : "") + ". Clique de novo em instantes." : j.feito ? "" : j.erro ? "O CV respondeu com erro: " + j.erro : "Leitura parcial; clique de novo para continuar.";
      } catch (e) { this.msg = "Não foi possível atualizar agora: " + ((e && e.message) || e); }
      this.atualizando = false;
      await this.carregar();
    },

    reservas() {
      const d = this.doc || {};
      return (Array.isArray(d.l) ? d.l : []).filter((x) => ehSdr(x[14])).map((x) => ({
        id: x[0], cad: x[1], desde: x[2], situacao: x[4], empCod: x[6], emp: x[7], unidade: x[8], corretor: x[9], imob: x[10], valor: Number(x[11]) || 0, tipo: x[14]
      }));
    },
    vendas() {
      const d = this.doc || {};
      return (Array.isArray(d.vsdr) ? d.vsdr : []).map((x) => ({ id: x[0], data: x[1], canc: x[2], empCod: x[3], emp: x[4], unidade: x[5], corretor: x[6], valor: Number(x[7]) || 0 }));
    },
    corretores() {
      const s = new Set();
      this.reservas().forEach((r) => r.corretor && s.add(r.corretor));
      this.vendas().forEach((r) => r.corretor && s.add(r.corretor));
      return [...s].sort((a, b) => a.localeCompare(b, "pt"));
    },
    meuCorretor() { const n = usuario().nome; return this.corretores().filter((c) => ehEu(c, n)); },
    filtrar(L) {
      const f = this.f;
      const meus = f.minhas ? this.meuCorretor() : null;
      return L.filter((x) => (!f.corretor || x.corretor === f.corretor) && (!meus || meus.indexOf(x.corretor) >= 0));
    },
    dados() {
      const f = this.f;
      const res = this.filtrar(this.reservas()).sort((a, b) => String(b.desde).localeCompare(String(a.desde)));
      const todas = this.filtrar(this.vendas()).filter((v) => v.data >= f.de && v.data <= f.ate).sort((a, b) => String(b.data).localeCompare(String(a.data)));
      const validas = todas.filter((v) => !v.canc);
      const vendas = f.canceladas ? todas : validas;
      const por = {};
      todas.forEach((v) => {
        const k = v.corretor || "(sem corretor)";
        const p = por[k] = por[k] || { corretor: k, n: 0, valor: 0, canc: 0, res: 0, resValor: 0 };
        if (v.canc) p.canc++; else { p.n++; p.valor += v.valor; }
      });
      res.forEach((r) => { const k = r.corretor || "(sem corretor)"; const p = por[k] = por[k] || { corretor: k, n: 0, valor: 0, canc: 0, res: 0, resValor: 0 }; p.res++; p.resValor += r.valor; });
      const ranking = Object.values(por).sort((a, b) => b.n - a.n || b.valor - a.valor);
      return { res, vendas, validas, canc: todas.length - validas.length, ranking };
    },
    atalho(k) {
      const d = new Date(), y = d.getFullYear(), m = d.getMonth();
      const F = this.f; F.atalho = k;
      if (k === "mes") { F.de = isoDe(new Date(y, m, 1)); F.ate = isoDe(d); }
      else if (k === "mesant") { F.de = isoDe(new Date(y, m - 1, 1)); F.ate = isoDe(new Date(y, m, 0)); }
      else if (k === "3m") { F.de = isoDe(new Date(y, m - 2, 1)); F.ate = isoDe(d); }
      else if (k === "ano") { F.de = y + "-01-01"; F.ate = isoDe(d); }
      else if (k === "12m") { const a = new Date(d); a.setFullYear(y - 1); a.setDate(a.getDate() + 1); F.de = isoDe(a); F.ate = isoDe(d); }
    },

    render() {
      const r = this.root(); if (!r) return;
      r.innerHTML = `<div class="crm-card vs-topo">
          <div class="vs-cab">
            <div><h3 class="vs-tit">Vendas SDR</h3>
              <p class="vs-sub">Reservas em andamento no CV e vendas do período cuja origem é SDR (tipo de venda do CV). Use para acompanhar quantas vendas cada um já fez.</p></div>
            <div class="vs-acoes">
              <button type="button" class="btn btn-outline" id="vs-atualizar" title="Lê as reservas do CV agora"><i data-lucide="refresh-cw" style="width:14px;"></i> Atualizar do CV</button>
              <button type="button" class="btn btn-primary" id="vs-excel"><i data-lucide="file-spreadsheet" style="width:15px;"></i> Excel</button>
            </div>
          </div>
          <div class="vs-filtros" id="vs-filtros"></div>
        </div>
        <div id="vs-corpo"></div>`;
      r.querySelector("#vs-atualizar").onclick = () => this.atualizarCv();
      r.querySelector("#vs-excel").onclick = () => this.excel();
      this.pintar();
      if (window.lucide) lucide.createIcons();
    },
    pintarFiltros() {
      const box = document.getElementById("vs-filtros"); if (!box) return;
      const F = this.f, cs = this.corretores(), meus = this.meuCorretor();
      const at = (k, t) => `<button type="button" data-vsat="${k}" class="${F.atalho === k ? "on" : ""}">${t}</button>`;
      box.innerHTML = `<label>De<input type="date" id="vs-de" value="${esc(F.de)}"></label>
        <label>Até<input type="date" id="vs-ate" value="${esc(F.ate)}"></label>
        <div class="vs-atalhos">${at("mes", "Este mês")}${at("mesant", "Mês passado")}${at("3m", "3 meses")}${at("ano", "Este ano")}${at("12m", "12 meses")}</div>
        <label>Corretor<select id="vs-corretor"><option value="">Todos</option>${cs.map((c) => `<option${c === F.corretor ? " selected" : ""}>${esc(c)}</option>`).join("")}</select></label>
        ${meus.length ? `<label class="vs-chk"><input type="checkbox" id="vs-minhas"${F.minhas ? " checked" : ""}> Só as minhas</label>` : ""}
        <label class="vs-chk"><input type="checkbox" id="vs-canc"${F.canceladas ? " checked" : ""}> Mostrar canceladas</label>`;
      const on = (id, ev, fn) => { const el = box.querySelector("#" + id); if (el) el.addEventListener(ev, fn); };
      on("vs-de", "change", (e) => { if (e.target.value) { F.de = e.target.value; F.atalho = ""; this.pintar(); } });
      on("vs-ate", "change", (e) => { if (e.target.value) { F.ate = e.target.value; F.atalho = ""; this.pintar(); } });
      on("vs-corretor", "change", (e) => { F.corretor = e.target.value; if (F.corretor) F.minhas = false; this.pintar(); });
      on("vs-minhas", "change", (e) => { F.minhas = e.target.checked; if (F.minhas) F.corretor = ""; this.pintar(); });
      on("vs-canc", "change", (e) => { F.canceladas = e.target.checked; this.pintar(); });
      box.querySelectorAll("[data-vsat]").forEach((b) => b.addEventListener("click", () => { this.atalho(b.dataset.vsat); this.pintar(); }));
    },
    pintar() {
      const box = document.getElementById("vs-corpo"); if (!box) return;
      const bt = document.getElementById("vs-atualizar");
      if (bt) { bt.disabled = this.atualizando; bt.lastChild.textContent = this.atualizando ? " Lendo o CV…" : " Atualizar do CV"; }
      if (this.carregando && !this.doc) { box.innerHTML = `<div class="crm-card vs-vazio"><span class="loading-spinner" style="width:16px;height:16px;display:inline-block;vertical-align:middle;margin-right:8px;"></span>Lendo as reservas do CV…</div>`; return; }
      if (this.erro) { box.innerHTML = `<div class="crm-card vs-vazio" style="color:#b91c1c">Não consegui ler: ${esc(this.erro)}</div>`; return; }
      const d = this.doc || {};
      if (d.vazio) { box.innerHTML = `<div class="crm-card vs-vazio">A leitura das reservas do CV ainda não foi feita. Clique em <b>Atualizar do CV</b>.</div>`; return; }
      this.pintarFiltros();
      const semVendas = !Array.isArray(d.vsdr);
      const D = this.dados(), F = this.f;
      const soma = (L) => L.reduce((t, x) => t + x.valor, 0);
      const kpi = (rot, n, v) => `<div class="vs-kpi"><span>${rot}</span><strong>${n}</strong>${v != null ? `<small>${esc(brl(v))}</small>` : ""}</div>`;
      const ticket = D.validas.length ? soma(D.validas) / D.validas.length : 0;
      box.innerHTML = `<div class="vs-kpis">
          ${kpi("Reservas em andamento", D.res.length, soma(D.res))}
          ${kpi("Vendas no período", D.validas.length, soma(D.validas))}
          ${kpi("Ticket médio", D.validas.length ? esc(brl(ticket)) : "—", null)}
          ${kpi("Canceladas no período", D.canc, null)}
        </div>
        <div class="crm-card vs-bloco"><h4>Reservas em andamento <small>${D.res.length} no CV agora${d.em ? " · lido em " + esc(new Date(d.em).toLocaleString("pt-BR")) : ""}</small></h4>
          <div class="cc-scroll"><table class="cc-table vs-tab"><thead><tr><th>Reserva</th><th>Empreendimento</th><th>Unidade</th><th>Situação</th><th>Na situação desde</th><th>Dias</th><th>Corretor</th><th>Imobiliária</th><th class="is-right">Valor</th></tr></thead>
          <tbody>${D.res.map((x) => `<tr><td>${esc(x.id)}</td><td title="${esc(x.emp)}">${esc(x.empCod ? x.empCod + " - " : "")}${esc(x.emp)}</td><td>${esc(x.unidade)}</td><td title="${esc(x.situacao)}">${esc(x.situacao)}</td><td>${esc(dataBr(x.desde))}</td><td>${diasDesde(x.desde) ?? "—"}</td><td title="${esc(x.corretor)}">${esc(x.corretor || "—")}</td><td title="${esc(x.imob)}">${esc(x.imob || "—")}</td><td class="is-right">${esc(brl(x.valor))}</td></tr>`).join("") || `<tr><td colspan="9" class="vs-vazio">Nenhuma reserva SDR em andamento.</td></tr>`}</tbody></table></div></div>
        <div class="crm-card vs-bloco"><h4>Vendas no período <small>${esc(dataBr(F.de))} a ${esc(dataBr(F.ate))} · data da venda no CV</small></h4>
          ${semVendas ? `<div class="vs-aviso">As vendas do SDR passam a vir na próxima leitura do CV (clique em Atualizar do CV).</div>` : ""}
          <div class="cc-scroll"><table class="cc-table vs-tab"><thead><tr><th>Reserva</th><th>Data da venda</th><th>Empreendimento</th><th>Unidade</th><th>Corretor</th><th>Situação</th><th class="is-right">Valor</th></tr></thead>
          <tbody>${D.vendas.map((x) => `<tr${x.canc ? ' class="vs-canc"' : ""}><td>${esc(x.id)}</td><td>${esc(dataBr(x.data))}</td><td title="${esc(x.emp)}">${esc(x.empCod ? x.empCod + " - " : "")}${esc(x.emp)}</td><td>${esc(x.unidade)}</td><td title="${esc(x.corretor)}">${esc(x.corretor || "—")}</td><td>${x.canc ? "Cancelada em " + esc(dataBr(x.canc)) : "Vendida"}</td><td class="is-right">${esc(brl(x.valor))}</td></tr>`).join("") || `<tr><td colspan="7" class="vs-vazio">Nenhuma venda SDR no período.</td></tr>`}</tbody>
          ${D.vendas.length ? `<tfoot><tr><td colspan="6"><b>Total · ${D.validas.length} venda(s)${D.canc && F.canceladas ? " (sem as canceladas)" : ""}</b></td><td class="is-right"><b>${esc(brl(soma(D.validas)))}</b></td></tr></tfoot>` : ""}</table></div></div>
        <div class="crm-card vs-bloco"><h4>Por corretor <small>vendas do período e reservas em andamento</small></h4>
          <div class="cc-scroll"><table class="cc-table vs-tab"><thead><tr><th>Corretor</th><th class="is-right">Vendas</th><th class="is-right">Valor vendido</th><th class="is-right">Canceladas</th><th class="is-right">Reservas em andamento</th><th class="is-right">Valor em reserva</th></tr></thead>
          <tbody>${D.ranking.map((p) => `<tr><td title="${esc(p.corretor)}">${esc(p.corretor)}</td><td class="is-right"><b>${p.n}</b></td><td class="is-right">${esc(brl(p.valor))}</td><td class="is-right">${p.canc || "—"}</td><td class="is-right">${p.res || "—"}</td><td class="is-right">${p.res ? esc(brl(p.resValor)) : "—"}</td></tr>`).join("") || `<tr><td colspan="6" class="vs-vazio">Sem movimento no período.</td></tr>`}</tbody></table></div></div>
        ${this.msg ? `<div class="vs-aviso">${esc(this.msg)}</div>` : ""}`;
    },

    async excel() {
      if (!window.ExcelJS) { alert("O gerador de Excel não carregou. Atualize a página e tente de novo."); return; }
      const D = this.dados(), F = this.f;
      const wb = new ExcelJS.Workbook();
      const folha = (nome, cols, linhas, moedaCols) => {
        const ws = wb.addWorksheet(nome, { views: [{ state: "frozen", ySplit: 1 }] });
        ws.columns = cols.map(([h, w]) => ({ header: h, width: w }));
        ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
        ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF105436" } };
        linhas.forEach((l) => ws.addRow(l));
        (moedaCols || []).forEach((c) => { ws.getColumn(c).numFmt = '"R$" #,##0.00'; });
      };
      const dt = (iso) => (iso ? dataBr(iso) : "");
      folha("Reservas em andamento", [["Reserva", 10], ["Empreendimento", 40], ["Unidade", 12], ["Situação", 30], ["Na situação desde", 16], ["Dias", 8], ["Corretor", 30], ["Imobiliária", 30], ["Valor", 16]],
        D.res.map((x) => [x.id, (x.empCod ? x.empCod + " - " : "") + x.emp, x.unidade, x.situacao, dt(x.desde), diasDesde(x.desde), x.corretor, x.imob, x.valor]), [9]);
      folha("Vendas " + dataBr(F.de).replace(/\//g, "-") + " a " + dataBr(F.ate).replace(/\//g, "-"), [["Reserva", 10], ["Data da venda", 14], ["Empreendimento", 40], ["Unidade", 12], ["Corretor", 30], ["Situação", 24], ["Valor", 16]],
        D.vendas.map((x) => [x.id, dt(x.data), (x.empCod ? x.empCod + " - " : "") + x.emp, x.unidade, x.corretor, x.canc ? "Cancelada em " + dt(x.canc) : "Vendida", x.valor]), [7]);
      folha("Por corretor", [["Corretor", 34], ["Vendas", 10], ["Valor vendido", 16], ["Canceladas", 12], ["Reservas em andamento", 22], ["Valor em reserva", 16]],
        D.ranking.map((p) => [p.corretor, p.n, p.valor, p.canc, p.res, p.resValor]), [3, 6]);
      const buf = await wb.xlsx.writeBuffer();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      a.download = "vendas-sdr-" + F.de + "-a-" + F.ate + ".xlsx";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }
  };

  App._ehEu = ehEu;
  window.SdrVendasApp = App;
  document.addEventListener("tabChanged", (e) => { if (e.detail === "sdr-vendas" && window.SdrVendasApp) window.SdrVendasApp.init(); });
})();
