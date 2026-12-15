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
  const int = (n) => Math.round(Number(n) || 0).toLocaleString("pt-BR");
  const curto = (v) => { v = Number(v) || 0; const a = Math.abs(v); return "R$ " + (a >= 1e6 ? (v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mi" : a >= 1e3 ? Math.round(v / 1e3).toLocaleString("pt-BR") + " mil" : int(v)); };
  const PALETA = ["#2563eb", "#0891b2", "#7c3aed", "#db2777", "#ea580c", "#d97706", "#65a30d", "#16a34a", "#0f766e", "#475569"];
  const corDias = (n) => (n == null ? "" : n > 15 ? "d3" : n > 7 ? "d2" : "d1");
  const nomeCurto = (n) => String(n || "").replace(/^ESPECIALISTA\s*-\s*/i, "");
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
#${ROOT} .vs-hero { display: grid; grid-template-columns: minmax(0, 1.4fr) repeat(2, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
#${ROOT} .vs-h { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 16px 18px; }
#${ROOT} .vs-h.prin { background: linear-gradient(135deg, #105436, #0b3d27); color: #fff; border: 0; }
#${ROOT} .vs-h span { display: block; font-size: .72rem; font-weight: 800; text-transform: uppercase; letter-spacing: .04em; color: #64748b; }
#${ROOT} .vs-h.prin span, #${ROOT} .vs-h.prin small { color: #bbf7d0; }
#${ROOT} .vs-h strong { display: block; font-size: 2rem; line-height: 1.1; margin: 6px 0 4px; color: #0f172a; }
#${ROOT} .vs-h.prin strong { color: #fff; font-size: 2.3rem; }
#${ROOT} .vs-h small { font-size: .8rem; color: #475569; font-weight: 600; }
#${ROOT} .vs-sec { font-size: .78rem; font-weight: 800; color: #64748b; text-transform: uppercase; letter-spacing: .04em; margin: 4px 0 8px; display: flex; gap: 8px; align-items: baseline; }
#${ROOT} .vs-sec em { font-style: normal; text-transform: none; letter-spacing: 0; font-weight: 600; color: #94a3b8; }
#${ROOT} .vs-esteira { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
#${ROOT} .vs-et { border: 1px solid #e2e8f0; border-top: 4px solid var(--cor); background: #fff; border-radius: 10px; padding: 8px 12px; min-width: 130px; text-align: left; cursor: pointer; font: inherit; }
#${ROOT} .vs-et b { font-size: 1.2rem; color: #0f172a; margin-right: 6px; }
#${ROOT} .vs-et small { color: #64748b; font-weight: 700; }
#${ROOT} .vs-et span { display: block; font-size: .74rem; color: #334155; font-weight: 700; margin-top: 2px; }
#${ROOT} .vs-et.on { background: color-mix(in srgb, var(--cor) 10%, #fff); border-color: var(--cor); }
#${ROOT} .vs-grupo { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; margin-bottom: 8px; overflow: hidden; }
#${ROOT} .vs-gcab { width: 100%; display: flex; gap: 12px; align-items: center; padding: 11px 14px; background: none; border: 0; cursor: pointer; font: inherit; text-align: left; }
#${ROOT} .vs-gcab b { flex: 1; min-width: 0; color: #0f172a; font-size: .88rem; }
#${ROOT} .vs-gcab span { color: #475569; font-size: .8rem; font-weight: 600; white-space: nowrap; }
#${ROOT} .vs-gcab i { font-style: normal; color: #94a3b8; }
#${ROOT} .vs-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 8px; padding: 0 14px 14px; }
#${ROOT} .vs-c { border: 1px solid #e2e8f0; border-left: 4px solid var(--cor, #105436); border-radius: 10px; padding: 9px 11px; background: #fff; display: flex; flex-direction: column; gap: 5px; }
#${ROOT} .vs-c.canc { opacity: .6; border-left-color: #94a3b8; }
#${ROOT} .vs-c-top { display: flex; justify-content: space-between; gap: 8px; align-items: center; }
#${ROOT} .vs-c-top b { font-size: .9rem; color: #0f172a; }
#${ROOT} .vs-c small { color: #64748b; font-size: .74rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#${ROOT} .vs-c-pe { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; }
#${ROOT} .vs-c-pe b { color: #105436; font-size: .88rem; white-space: nowrap; }
#${ROOT} .vs-selo { align-self: flex-start; font-size: .68rem; font-weight: 800; padding: 2px 8px; border-radius: 999px; color: var(--cor); background: color-mix(in srgb, var(--cor) 12%, #fff); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#${ROOT} .vs-dias { font-size: .7rem; font-weight: 800; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
#${ROOT} .vs-dias.d1 { background: #dcfce7; color: #166534; } #${ROOT} .vs-dias.d2 { background: #fef3c7; color: #92400e; } #${ROOT} .vs-dias.d3 { background: #fee2e2; color: #991b1b; }
#${ROOT} .vs-rank { display: flex; flex-direction: column; gap: 6px; }
#${ROOT} .vs-r { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; }
#${ROOT} .vs-rcab { width: 100%; display: grid; grid-template-columns: 28px minmax(0, 1fr) auto; gap: 10px; align-items: center; padding: 10px 14px; background: none; border: 0; cursor: pointer; font: inherit; text-align: left; }
#${ROOT} .vs-rpos { width: 26px; height: 26px; border-radius: 50%; background: #f1f5f9; color: #334155; font-weight: 800; font-size: .78rem; display: flex; align-items: center; justify-content: center; }
#${ROOT} .vs-r:nth-child(-n+3) .vs-rpos { background: #105436; color: #fff; }
#${ROOT} .vs-rnome { min-width: 0; }
#${ROOT} .vs-rnome b { display: block; font-size: .86rem; color: #0f172a; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#${ROOT} .vs-rbar { display: block; height: 6px; background: #f1f5f9; border-radius: 4px; margin-top: 5px; overflow: hidden; }
#${ROOT} .vs-rbar i { display: block; height: 100%; background: #16a34a; border-radius: 4px; }
#${ROOT} .vs-rnum { text-align: right; white-space: nowrap; }
#${ROOT} .vs-rnum b { display: block; font-size: .95rem; color: #105436; }
#${ROOT} .vs-rnum small { color: #64748b; font-size: .74rem; font-weight: 600; }
#${ROOT} .vs-dica { color: #94a3b8; font-size: .76rem; margin: 6px 2px 0; }
#${ROOT} .vs-duas { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; align-items: start; }
@media (max-width: 1100px) { #${ROOT} .vs-duas, #${ROOT} .vs-hero { grid-template-columns: 1fr; } }
#${ROOT} .vs-abas { display: flex; gap: 0; margin-top: 14px; border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden; width: max-content; }
#${ROOT} .vs-abas button { border: 0; background: #fff; padding: 9px 16px; font-weight: 700; font-size: .84rem; color: #334155; cursor: pointer; }
#${ROOT} .vs-abas button.on { background: #105436; color: #fff; }
#${ROOT} .vs-canc-alerta td { color: #b91c1c; }
#${ROOT} .vs-vazio { padding: 22px; text-align: center; color: #64748b; }
#${ROOT} .vs-aviso { color: #b45309; font-size: .8rem; margin-top: 8px; }
@media (max-width: 900px) { #${ROOT} .vs-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }`;
    document.head.appendChild(st);
  }

  const CFG_METAS = "sdr_metas_cfg";
  const PCT_PADRAO = 0.15;
  /** Comissão da venda: valor × % (ex.: 0,15%), arredondada em centavos. */
  const comissao = (valor, pct) => Math.round((Number(valor) || 0) * (Number(pct) || 0)) / 100;
  const nomeMes = (ym) => { const [y, m] = String(ym).split("-").map(Number); return new Date(y, m - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" }); };
  const mesAnterior = (ym) => { const [y, m] = String(ym).split("-").map(Number); const d = new Date(y, m - 2, 1); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); };
  const hoje = new Date();
  const App = {
    doc: null, carregando: false, erro: "", atualizando: false,
    aba: "vendas", pct: PCT_PADRAO, sit: "", empAb: "", corAb: "",
    // Competência do fechamento: mês de apuração (a folha do dia 15 paga o mês anterior).
    comp: mesAnterior(isoDe(hoje).slice(0, 7)),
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
      try { const st = window.DadosNucleo && await window.DadosNucleo.lerSetting(CFG_METAS); const c = (st && st.exists && st.exists() && st.data()) || {}; if (Number(c.pct) > 0) this.pct = Number(c.pct); } catch (e) {}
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
      return (Array.isArray(d.vsdr) ? d.vsdr : []).map((x) => ({ id: x[0], data: x[1], canc: x[2], empCod: x[3], emp: x[4], unidade: x[5], corretor: x[6], valor: Number(x[7]) || 0, tipo: x[8] || "", imob: x[9] || "" }));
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
              <p class="vs-sub">Vendas e reservas de origem SDR no CV, num resumo rápido. O detalhe completo sai no Excel.</p></div>
            <div class="vs-acoes">
              <button type="button" class="btn btn-outline" id="vs-atualizar" title="Lê as reservas do CV agora"><i data-lucide="refresh-cw" style="width:14px;"></i> Atualizar do CV</button>
              <button type="button" class="btn btn-primary" id="vs-excel"><i data-lucide="file-spreadsheet" style="width:15px;"></i> Excel</button>
            </div>
          </div>
          <div class="vs-abas"><button type="button" data-vsaba="vendas" class="${this.aba === "vendas" ? "on" : ""}">Vendas e reservas</button><button type="button" data-vsaba="metas" class="${this.aba === "metas" ? "on" : ""}">Fechamento de metas</button></div>
          <div class="vs-filtros" id="vs-filtros"></div>
        </div>
        <div id="vs-corpo"></div>`;
      r.querySelector("#vs-atualizar").onclick = () => this.atualizarCv();
      r.querySelector("#vs-excel").onclick = () => (this.aba === "metas" ? this.excelMetas() : this.excel());
      r.querySelectorAll("[data-vsaba]").forEach((b) => b.addEventListener("click", () => { this.aba = b.dataset.vsaba; this.corAb = ""; this.render(); }));
      r.querySelector("#vs-corpo").addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-vssit],[data-vsemp],[data-vscor]"); if (!b) return;
        if (b.dataset.vssit != null) this.sit = this.sit === b.dataset.vssit ? "" : b.dataset.vssit;
        else if (b.dataset.vsemp != null) this.empAb = this.empAb === b.dataset.vsemp ? "" : b.dataset.vsemp;
        else this.corAb = this.corAb === b.dataset.vscor ? "" : b.dataset.vscor;
        this.pintar();
      });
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
      if (this.aba === "metas") { this.pintarFiltrosMetas(); return this.pintarMetas(box); }
      this.pintarFiltros();
      const semVendas = !Array.isArray(d.vsdr);
      const D = this.dados(), F = this.f;
      const soma = (L) => L.reduce((t, x) => t + x.valor, 0);
      const ticket = D.validas.length ? soma(D.validas) / D.validas.length : 0;
      // Situações das reservas, na ordem em que aparecem no funil (mais antigas primeiro) e com cor fixa.
      const sits = {};
      D.res.forEach((x) => { const k = x.situacao || "Sem etapa"; const e = sits[k] || (sits[k] = { n: 0, v: 0 }); e.n++; e.v += x.valor; });
      const ordS = Object.keys(sits).sort((a, b) => sits[b].n - sits[a].n || a.localeCompare(b, "pt"));
      const corS = {}; ordS.forEach((k, i) => { corS[k] = PALETA[i % PALETA.length]; });
      if (this.sit && !sits[this.sit]) this.sit = "";
      const resF = D.res.filter((x) => !this.sit || (x.situacao || "Sem etapa") === this.sit);
      const porEmp = {};
      resF.forEach((x) => { const k = x.emp || x.empCod || "—"; (porEmp[k] = porEmp[k] || []).push(x); });
      const emps = Object.keys(porEmp).sort((a, b) => porEmp[b].length - porEmp[a].length || a.localeCompare(b, "pt"));
      if (emps.length === 1) this.empAb = emps[0];
      const cardRes = (x) => { const dd = diasDesde(x.desde), c = corS[x.situacao || "Sem etapa"];
        return `<div class="vs-c" style="--cor:${c}"><div class="vs-c-top"><b>${esc(x.unidade || "—")}</b><span class="vs-dias ${corDias(dd)}">${dd == null ? "—" : dd + (dd === 1 ? " dia" : " dias")}</span></div>
          <span class="vs-selo" style="--cor:${c}" title="${esc(x.situacao)}">${esc(x.situacao || "Sem etapa")}</span>
          <div class="vs-c-pe"><small title="${esc(x.corretor)}${x.imob ? " · " + esc(x.imob) : ""}">${esc(nomeCurto(x.corretor) || "sem corretor")}${x.imob ? " · " + esc(x.imob) : ""}</small><b>${esc(curto(x.valor))}</b></div></div>`; };
      const reservasHtml = !D.res.length ? `<p class="vs-dica">Nenhuma reserva SDR em andamento agora.</p>`
        : `<div class="vs-esteira">${ordS.map((k) => `<button type="button" class="vs-et${this.sit === k ? " on" : ""}" style="--cor:${corS[k]}" data-vssit="${esc(k)}"><b>${sits[k].n}</b><small>${esc(curto(sits[k].v))}</small><span>${esc(k)}</span></button>`).join("")}</div>
          ${emps.map((k) => { const L = porEmp[k], on = this.empAb === k; const par = L.filter((x) => (diasDesde(x.desde) || 0) > 15).length;
            return `<div class="vs-grupo"><button type="button" class="vs-gcab" data-vsemp="${esc(k)}"><b>${esc(k)}</b><span>${L.length} reserva${L.length === 1 ? "" : "s"} · ${esc(curto(soma(L)))}${par ? ` · <span style="color:#b91c1c">${par} parada${par === 1 ? "" : "s"}</span>` : ""}</span><i>${on ? "▴" : "▾"}</i></button>
              ${on ? `<div class="vs-cards">${L.map(cardRes).join("")}</div>` : ""}</div>`; }).join("")}`;
      // Ranking: vendas do período por corretor; tocar abre as vendas dele.
      const max = Math.max(1, ...D.ranking.map((p) => p.valor));
      const vendasDe = (k) => D.vendas.filter((v) => (v.corretor || "(sem corretor)") === k);
      const cardVenda = (v) => `<div class="vs-c${v.canc ? " canc" : ""}"><div class="vs-c-top"><b>${esc(v.unidade || "—")}</b><small>${esc(dataBr(v.data))}</small></div>
          <small title="${esc(v.emp)}">${esc(v.emp)} · reserva ${esc(v.id)}</small>
          <div class="vs-c-pe"><small>${v.canc ? "Cancelada em " + esc(dataBr(v.canc)) : "Vendida"}</small><b>${esc(curto(v.valor))}</b></div></div>`;
      const ranking = D.ranking.filter((p) => p.n || p.res || (F.canceladas && p.canc));
      const rankHtml = !ranking.length ? `<p class="vs-dica">Sem vendas nem reservas no período.</p>`
        : `<div class="vs-rank">${ranking.map((p, i) => { const on = this.corAb === p.corretor;
            return `<div class="vs-r"><button type="button" class="vs-rcab" data-vscor="${esc(p.corretor)}"><span class="vs-rpos">${i + 1}</span>
              <span class="vs-rnome"><b title="${esc(p.corretor)}">${esc(nomeCurto(p.corretor))}</b><span class="vs-rbar"><i style="width:${Math.max(2, Math.round(p.valor / max * 100))}%"></i></span></span>
              <span class="vs-rnum"><b>${p.n} venda${p.n === 1 ? "" : "s"}</b><small>${esc(curto(p.valor))}${p.res ? " · " + p.res + " em reserva" : ""}${p.canc ? " · " + p.canc + " canc." : ""}</small></span></button>
              ${on ? `<div class="vs-cards">${vendasDe(p.corretor).map(cardVenda).join("") || `<p class="vs-dica">Sem vendas no período.</p>`}</div>` : ""}</div>`; }).join("")}</div>`;
      box.innerHTML = `<div class="vs-hero">
          <div class="vs-h prin"><span>Vendas SDR · ${esc(dataBr(F.de))} a ${esc(dataBr(F.ate))}</span><strong>${int(D.validas.length)}</strong><small>${esc(curto(soma(D.validas)))} vendidos${D.validas.length ? " · ticket médio " + esc(curto(ticket)) : ""}${D.canc ? " · " + D.canc + " cancelada" + (D.canc === 1 ? "" : "s") : ""}</small></div>
          <div class="vs-h"><span>Reservas em andamento</span><strong>${int(D.res.length)}</strong><small>${esc(curto(soma(D.res)))} em contratos</small></div>
          <div class="vs-h"><span>Paradas há +15 dias</span><strong style="color:${D.res.some((x) => (diasDesde(x.desde) || 0) > 15) ? "#b91c1c" : "#0f172a"}">${int(D.res.filter((x) => (diasDesde(x.desde) || 0) > 15).length)}</strong><small>reservas sem mudar de etapa</small></div>
        </div>
        ${semVendas ? `<div class="vs-aviso">As vendas do SDR passam a vir na próxima leitura do CV (clique em Atualizar do CV).</div>` : ""}
        <div class="vs-duas">
          <div><div class="vs-sec">Reservas em andamento <em>${d.em ? "lidas em " + esc(new Date(d.em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })) : ""}</em></div>${reservasHtml}</div>
          <div><div class="vs-sec">Quem mais vendeu <em>toque no nome para ver as vendas</em></div>${rankHtml}</div>
        </div>
        ${this.msg ? `<div class="vs-aviso">${esc(this.msg)}</div>` : ""}`;
    },

    /* ---------- Fechamento de metas ---------- */
    metas() {
      const ym = this.comp, ant = mesAnterior(ym), pct = this.pct;
      const V = this.filtrar(this.vendas());
      const linhas = V.filter((v) => v.data.slice(0, 7) === ym && !(v.canc && v.canc.slice(0, 7) <= ym))
        .sort((a, b) => a.data.localeCompare(b.data)).map((v) => Object.assign({ com: comissao(v.valor, pct) }, v));
      // Vendas pagas em competência anterior e canceladas neste mês: estorno.
      const estornos = V.filter((v) => v.canc && v.canc.slice(0, 7) === ym && v.data.slice(0, 7) < ym)
        .map((v) => Object.assign({ com: comissao(v.valor, pct) }, v));
      const por = {};
      linhas.forEach((l) => { const k = l.corretor || "(sem corretor)"; const p = por[k] = por[k] || { corretor: k, n: 0, valor: 0, com: 0, est: 0 }; p.n++; p.valor += l.valor; p.com += l.com; });
      estornos.forEach((l) => { const k = l.corretor || "(sem corretor)"; const p = por[k] = por[k] || { corretor: k, n: 0, valor: 0, com: 0, est: 0 }; p.est += l.com; });
      const tot = { n: linhas.length, valor: linhas.reduce((t, l) => t + l.valor, 0), com: Math.round(linhas.reduce((t, l) => t + l.com, 0) * 100) / 100, est: Math.round(estornos.reduce((t, l) => t + l.com, 0) * 100) / 100 };
      return { ym, ant, linhas, estornos, por: Object.values(por).sort((a, b) => b.com - a.com), tot };
    },
    meses() {
      const out = [], d = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
      for (let i = 0; i < 24; i++) { out.push(isoDe(d).slice(0, 7)); d.setMonth(d.getMonth() - 1); }
      return out;
    },
    pintarFiltrosMetas() {
      const box = document.getElementById("vs-filtros"); if (!box) return;
      const F = this.f, cs = this.corretores(), meus = this.meuCorretor();
      box.innerHTML = `<label>Competência (mês de apuração)<select id="vs-comp">${this.meses().map((m) => `<option value="${m}"${m === this.comp ? " selected" : ""}>${esc(nomeMes(m))}</option>`).join("")}</select></label>
        <label>Corretor<select id="vs-corretor"><option value="">Todos</option>${cs.map((c) => `<option${c === F.corretor ? " selected" : ""}>${esc(c)}</option>`).join("")}</select></label>
        ${meus.length ? `<label class="vs-chk"><input type="checkbox" id="vs-minhas"${F.minhas ? " checked" : ""}> Só as minhas</label>` : ""}
        <label>Comissão (% do valor)<input type="number" id="vs-pct" step="0.01" min="0" max="10" value="${this.pct}" ${ehAdmin() ? "" : "disabled title=\"Só o administrador altera\""} style="width:90px;height:36px;border:1px solid #cbd5e1;border-radius:8px;padding:0 8px;font:inherit;font-weight:400"></label>`;
      const on = (id, ev, fn) => { const el = box.querySelector("#" + id); if (el) el.addEventListener(ev, fn); };
      on("vs-comp", "change", (e) => { this.comp = e.target.value; this.pintar(); });
      on("vs-corretor", "change", (e) => { F.corretor = e.target.value; if (F.corretor) F.minhas = false; this.pintar(); });
      on("vs-minhas", "change", (e) => { F.minhas = e.target.checked; if (F.minhas) F.corretor = ""; this.pintar(); });
      on("vs-pct", "change", (e) => this.salvarPct(e.target.value));
    },
    async salvarPct(v) {
      const n = Number(String(v).replace(",", "."));
      if (!(n > 0 && n <= 10)) { alert("Informe um percentual entre 0 e 10."); return this.pintar(); }
      const ant = this.pct; this.pct = n; this.pintar();
      try { await window.DadosNucleo.gravarSetting(CFG_METAS, { pct: n, atualizadoPor: usuario().nome || usuario().email, atualizadoEm: new Date().toISOString() }, { merge: true }); }
      catch (e) { this.pct = ant; this.pintar(); alert("Não foi possível gravar: " + ((e && e.message) || e)); }
    },
    pintarMetas(box) {
      const M = this.metas(), pct = this.pct;
      const pctTxt = pct.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%";
      const [y, m] = M.ym.split("-").map(Number), fim = new Date(y, m, 0).getDate();
      const semVendas = !Array.isArray((this.doc || {}).vsdr);
      const max = Math.max(1, ...M.por.map((p) => p.com));
      const linhasDe = (k) => M.linhas.filter((l) => (l.corretor || "(sem corretor)") === k);
      const estDe = (k) => M.estornos.filter((l) => (l.corretor || "(sem corretor)") === k);
      const cardCom = (l, est) => `<div class="vs-c${est ? " canc" : ""}"><div class="vs-c-top"><b>${esc(l.unidade || "—")}</b><small>${esc(dataBr(l.data))}</small></div>
          <small title="${esc(l.emp)}">${esc(l.emp)} · reserva ${esc(l.id)}</small>
          <div class="vs-c-pe"><small>${est ? "Estorno: cancelada em " + esc(dataBr(l.canc)) : esc(curto(l.valor)) + " vendido"}</small><b${est ? ' style="color:#b91c1c"' : ""}>${esc(brl(est ? -l.com : l.com))}</b></div></div>`;
      box.innerHTML = `<div class="vs-hero">
          <div class="vs-h prin"><span>Líquido para a folha do dia 15 · ${esc(nomeMes(M.ym))}</span><strong>${esc(brl(M.tot.com - M.tot.est))}</strong><small>${pctTxt} do valor de cada venda · apuração de 01/${String(m).padStart(2, "0")} a ${fim}/${String(m).padStart(2, "0")}/${y}</small></div>
          <div class="vs-h"><span>Vendas SDR no mês</span><strong>${int(M.tot.n)}</strong><small>${esc(curto(M.tot.valor))} vendidos · comissão ${esc(brl(M.tot.com))}</small></div>
          <div class="vs-h"><span>Estornos</span><strong style="color:${M.estornos.length ? "#b91c1c" : "#0f172a"}">${int(M.estornos.length)}</strong><small>${M.estornos.length ? esc(brl(-M.tot.est)) + " de vendas antigas canceladas" : "nenhuma venda antiga cancelada"}</small></div>
        </div>
        ${semVendas ? `<div class="vs-aviso">As vendas do SDR passam a vir na próxima leitura do CV (clique em Atualizar do CV).</div>` : ""}
        <div class="vs-sec">Comissão por corretor <em>toque no nome para ver as vendas · conferência completa no Excel</em></div>
        ${!M.por.length ? `<p class="vs-dica">Nenhuma venda SDR nesta competência.</p>` : `<div class="vs-rank">${M.por.map((p, i) => { const on = this.corAb === p.corretor;
          return `<div class="vs-r"><button type="button" class="vs-rcab" data-vscor="${esc(p.corretor)}"><span class="vs-rpos">${i + 1}</span>
            <span class="vs-rnome"><b title="${esc(p.corretor)}">${esc(nomeCurto(p.corretor))}</b><span class="vs-rbar"><i style="width:${Math.max(2, Math.round(p.com / max * 100))}%"></i></span></span>
            <span class="vs-rnum"><b>${esc(brl(p.com - p.est))}</b><small>${p.n} venda${p.n === 1 ? "" : "s"} · ${esc(curto(p.valor))}${p.est ? " · estorno " + esc(brl(-p.est)) : ""}</small></span></button>
            ${on ? `<div class="vs-cards">${linhasDe(p.corretor).map((l) => cardCom(l, false)).join("")}${estDe(p.corretor).map((l) => cardCom(l, true)).join("")}</div>` : ""}</div>`; }).join("")}</div>`}`;
    },
    async excelMetas() {
      if (!window.ExcelJS) { alert("O gerador de Excel não carregou. Atualize a página e tente de novo."); return; }
      const M = this.metas(), pct = this.pct;
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Comissão SDR");
      ws.columns = [{ header: "RESERVA", width: 11 }, { header: "PRODUTO", width: 40 }, { header: "UNIDADE", width: 12 }, { header: "CORRETOR", width: 30 }, { header: "VALOR", width: 16 }, { header: "%", width: 9 }, { header: "COMISSÃO", width: 14 }, { header: "DATA DA VENDA", width: 15 }];
      ws.spliceRows(1, 0, ["FECHAMENTO SDR · COMPETÊNCIA " + nomeMes(M.ym).toUpperCase() + " · gerado pelo Integra em " + new Date().toLocaleDateString("pt-BR")]);
      ws.getRow(1).font = { bold: true };
      const cab = ws.getRow(2);
      cab.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cab.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF105436" } }; c.alignment = { horizontal: "center" }; });
      M.linhas.forEach((l) => ws.addRow([Number(l.id) || l.id, l.emp, l.unidade, l.corretor, l.valor, pct / 100, l.com, l.data ? new Date(l.data + "T12:00:00") : ""]));
      M.estornos.forEach((l) => ws.addRow([Number(l.id) || l.id, l.emp + " (estorno: cancelada em " + dataBr(l.canc) + ")", l.unidade, l.corretor, l.valor, pct / 100, -l.com, l.data ? new Date(l.data + "T12:00:00") : ""]));
      const r0 = 3, r1 = ws.rowCount;
      const t = ws.addRow(["Total", "", "", "", null, null, null, ""]);
      t.font = { bold: true };
      if (r1 >= r0) { t.getCell(5).value = { formula: `SUM(E${r0}:E${r1 - M.estornos.length})` }; t.getCell(7).value = { formula: `SUM(G${r0}:G${r1})` }; }
      ws.getColumn(5).numFmt = '"R$" #,##0.00'; ws.getColumn(7).numFmt = '"R$" #,##0.00'; ws.getColumn(6).numFmt = "0.00%"; ws.getColumn(8).numFmt = "dd/mm/yyyy";
      const buf = await wb.xlsx.writeBuffer();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      a.download = "fechamento-sdr-" + M.ym + ".xlsx";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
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
  App._comissao = comissao;
  window.SdrVendasApp = App;
  document.addEventListener("tabChanged", (e) => { if (e.detail === "sdr-vendas" && window.SdrVendasApp) window.SdrVendasApp.init(); });
})();
