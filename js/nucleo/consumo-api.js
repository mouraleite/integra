/**
 * Segurança · Consumo de API Sienge
 * Só leitura agregada (REST x Bulk, usuário x sistema). Sem payload, sem senha.
 */
const ConsumoApiApp = {
  days: [],
  loading: false,
  error: "",
  selected: "",

  esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },

  today() {
    if (window.ApiUsage && typeof ApiUsage.todayIso === "function") return ApiUsage.todayIso();
    const n = new Date();
    return n.getFullYear() + "-" + String(n.getMonth() + 1).padStart(2, "0") + "-" + String(n.getDate()).padStart(2, "0");
  },

  fmt(n) {
    return (Number(n) || 0).toLocaleString("pt-BR");
  },

  async load() {
    this.loading = true;
    this.error = "";
    this.render();
    try {
      if (window.ApiUsage && typeof ApiUsage.flush === "function") {
        await ApiUsage.flush();
      }
      this.days = window.ApiUsage && typeof ApiUsage.loadDays === "function"
        ? await ApiUsage.loadDays(7)
        : [];
      if (!this.selected) this.selected = this.today();
    } catch (e) {
      this.error = "Não foi possível ler o consumo no banco.";
      this.days = [];
    }
    this.loading = false;
    this.render();
  },

  dayOf(iso) {
    return (this.days || []).find((d) => d.date === iso) || {
      date: iso, rest: 0, bulk: 0, actors: { user: 0, system: 0 }, apis: {}, users: {}
    };
  },

  ensureCss() {
    if (document.getElementById("capi-css")) return;
    const s = document.createElement("style");
    s.id = "capi-css";
    s.textContent = `
      .capi-page { padding: 18px 20px 32px; }
      .capi-head { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; margin-bottom: 16px; }
      .capi-head h2 { margin: 0 0 6px; display: flex; align-items: center; gap: 8px; font-size: 1.2rem; font-weight: 800; color: #0f172a; }
      .capi-head p { margin: 0; max-width: 640px; font-size: 0.84rem; line-height: 1.45; color: #64748b; }
      .capi-kpis { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
      .capi-kpi { padding: 14px 16px 12px; border-top: 3px solid #105436; }
      .capi-kpi-bulk { border-top-color: #0f766e; }
      .capi-kpi-total { border-top-color: #0f172a; }
      .capi-kpi span { display: block; font-size: 0.72rem; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: #64748b; }
      .capi-kpi strong { display: block; margin-top: 4px; font-size: 1.7rem; font-weight: 800; line-height: 1.1; color: #105436; font-variant-numeric: tabular-nums; }
      .capi-kpi-bulk strong { color: #0f766e; }
      .capi-kpi-total strong { color: #0f172a; }
      .capi-grid { display: grid; grid-template-columns: 280px minmax(0, 1fr); gap: 12px; align-items: start; }
      .capi-card { padding: 0; overflow: hidden; }
      .capi-card-h { padding: 12px 14px; font-weight: 800; color: #105436; border-bottom: 1px solid #e2e8f0; }
      .capi-table { width: 100%; border-collapse: collapse; font-size: 0.82rem; }
      .capi-table th { padding: 8px 12px; text-align: left; font-size: 0.72rem; font-weight: 700; letter-spacing: 0.03em; text-transform: uppercase; color: #64748b; background: #f8fafc; }
      .capi-table td { padding: 9px 12px; border-top: 1px solid #f1f5f9; vertical-align: middle; }
      .capi-num { text-align: right; font-variant-numeric: tabular-nums; }
      .capi-day { cursor: pointer; }
      .capi-day:hover td { background: #f8fafc; }
      .capi-day.is-on td { background: #ecfdf5; }
      .capi-day.is-on td:first-child { font-weight: 800; color: #105436; box-shadow: inset 3px 0 0 #105436; }
      .capi-path { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.75rem; color: #0f172a; word-break: break-all; }
      .capi-sub { margin-top: 3px; font-family: inherit; font-size: 0.72rem; font-weight: 600; color: #64748b; }
      .capi-badge { display: inline-block; margin: 0 4px 0 0; padding: 1px 8px; border-radius: 999px; font-size: 0.7rem; font-weight: 800; letter-spacing: 0.02em; }
      .capi-badge-rest { background: #ecfdf5; color: #105436; }
      .capi-badge-bulk { background: #f0fdfa; color: #0f766e; }
      .capi-badge-user { background: #f1f5f9; color: #334155; }
      .capi-badge-sys { background: #fff7ed; color: #9a3412; }
      .capi-pill { display: inline-block; margin: 2px 4px 2px 0; padding: 1px 8px; border-radius: 999px; background: #f1f5f9; color: #334155; font-size: 0.72rem; white-space: nowrap; }
      .capi-split td { padding: 8px 12px; background: #f0fdf4; color: #105436; font-weight: 800; border-top: 1px solid #d1fae5; letter-spacing: 0.02em; }
      .capi-who td:first-child { padding-left: 22px; font-weight: 700; color: #0f172a; }
      .capi-total { font-weight: 800; }
      .capi-empty { padding: 16px; color: #94a3b8; text-align: center; }
      .capi-note { margin: 8px 0 0; font-size: 0.75rem; color: #94a3b8; }
      .capi-barra { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; padding: 10px 14px; border-bottom: 1px solid #e2e8f0; }
      .capi-barra input { max-width: 300px; height: 36px; }
      .capi-chips { display: flex; gap: 6px; }
      .capi-chip { border: 1px solid #cbd5e1; background: #fff; border-radius: 999px; padding: 4px 12px; font-size: .78rem; font-weight: 700; color: #334155; cursor: pointer; }
      .capi-chip.on { background: #105436; border-color: #105436; color: #fff; }
      .capi-conta { margin-left: auto; font-size: .78rem; color: #64748b; font-weight: 600; }
      .capi-ell { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .capi-nome { font-weight: 700; color: #0f172a; }
      .capi-t .capi-path { margin-top: 2px; font-size: .7rem; color: #64748b; word-break: normal; }
      .capi-tot { display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
      .capi-tot small { color: #64748b; min-width: 42px; text-align: right; }
      .capi-bar { flex: 1; max-width: 90px; height: 6px; border-radius: 999px; background: #e2e8f0; overflow: hidden; }
      .capi-bar i { display: block; height: 100%; background: #1b8253; border-radius: 999px; }
      .capi-top { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
      .capi-top .capi-ell { min-width: 0; }
      .capi-mais { color: #64748b; white-space: nowrap; }
      .capi-row.on td { background: #ecfdf5; }
      .capi-det td { background: #f8fafc; padding: 12px 16px !important; }
      .capi-det-g { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
      .capi-lista h5 { margin: 0 0 6px; font-size: .78rem; color: #105436; text-transform: uppercase; letter-spacing: .03em; }
      .capi-lista h5 small { color: #64748b; font-weight: 600; }
      .capi-li { display: grid; grid-template-columns: minmax(0, 1fr) 90px 56px; gap: 8px; align-items: center; padding: 3px 0; font-size: .8rem; }
      .capi-li span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .capi-li b { text-align: right; font-variant-numeric: tabular-nums; }
      .capi-li .capi-bar { max-width: none; }
      @media (max-width: 900px) {
        .capi-det-g { grid-template-columns: 1fr; }
        .capi-kpis, .capi-grid { grid-template-columns: 1fr; }
      }
    `;
    document.head.appendChild(s);
  },

  render() {
    const root = document.getElementById("consumo-api-root");
    if (!root) return;
    this.ensureCss();
    const today = this.today();
    const cur = this.dayOf(this.selected || today);
    const rest = Number(cur.rest || 0);
    const bulk = Number(cur.bulk || 0);
    const total = rest + bulk;
    const apis = Object.keys(cur.apis || {}).map((k) => {
      const row = cur.apis[k] || {};
      return {
        key: k,
        rest: Number(row.rest || 0),
        bulk: Number(row.bulk || 0),
        user: Number(row.user || 0),
        system: Number(row.system || 0),
        total: Number(row.rest || 0) + Number(row.bulk || 0),
        telas: Object.keys(row.telas || {}).map((t) => ({ t, n: Number(row.telas[t]) || 0 })).sort((x, y) => y.n - x.n),
        quem: row.quem || null
      };
    }).sort((a, b) => b.total - a.total);
    const nomeTela = (id) => {
      const li = document.querySelector(`[data-tab="${String(id).replace(/"/g, "")}"]`);
      const txt = li ? String(li.textContent || "").replace(/\s+/g, " ").trim() : "";
      return txt || id;
    };
    const telasHtml = (a) => (a.telas.length
      ? a.telas.slice(0, 4).map((x) => `<span class="capi-pill" title="${this.esc(x.t)}">${this.esc(nomeTela(x.t))} <b>${this.fmt(x.n)}</b></span>`).join("")
        + (a.telas.length > 4 ? `<span class="capi-sub">+${a.telas.length - 4}</span>` : "")
      : `<span class="capi-sub">—</span>`);
    const users = Object.keys(cur.users || {}).map((k) => {
      const row = cur.users[k] || {};
      return {
        key: k,
        label: row.label || (k === "_sistema" ? "Sistema (automático)" : k),
        rest: Number(row.rest || 0),
        bulk: Number(row.bulk || 0),
        total: Number(row.rest || 0) + Number(row.bulk || 0),
        kind: row.kind || (k === "_sistema" ? "system" : "user")
      };
    }).sort((a, b) => b.total - a.total);

    const tipoBadge = (restN, bulkN) => {
      const bits = [];
      if (restN > 0) bits.push(`<span class="capi-badge capi-badge-rest">REST</span>`);
      if (bulkN > 0) bits.push(`<span class="capi-badge capi-badge-bulk">Bulk</span>`);
      return bits.join("") || `<span class="capi-badge capi-badge-user">—</span>`;
    };
    const quemDe = (a) => {
      const named = Object.keys(a.quem || {}).map((k) => {
        const q = a.quem[k] || {};
        const r = Number(q.rest || 0);
        const b = Number(q.bulk || 0);
        return {
          label: q.label || (k === "_sistema" ? "Sistema (automático)" : k),
          kind: q.kind || (k === "_sistema" ? "system" : "user"),
          rest: r,
          bulk: b,
          total: r + b,
          split: true
        };
      }).filter((q) => q.total > 0).sort((x, y) => y.total - x.total);
      if (named.length) return named;
      const rows = [];
      if (a.user > 0) rows.push({ label: "Usuários", kind: "user", rest: 0, bulk: 0, total: a.user, split: false });
      if (a.system > 0) rows.push({ label: "Sistema", kind: "system", rest: 0, bulk: 0, total: a.system, split: false });
      return rows;
    };
    const dia = this.esc((this.selected || today).split("-").reverse().join("/"));

    const weekRows = (this.days || []).map((d) => {
      const t = Number(d.rest || 0) + Number(d.bulk || 0);
      const sel = d.date === (this.selected || today);
      return `<tr class="capi-day${sel ? " is-on" : ""}" onclick="ConsumoApiApp.selected=${JSON.stringify(d.date)};ConsumoApiApp.render()">
        <td>${this.esc(d.date.split("-").reverse().join("/"))}</td>
        <td class="capi-num">${this.fmt(d.rest)}</td>
        <td class="capi-num">${this.fmt(d.bulk)}</td>
        <td class="capi-num capi-total">${this.fmt(t)}</td>
      </tr>`;
    }).join("");

    // 14/12/2026: tabela das APIs organizada (uma linha por API, detalhe ao tocar, busca e filtro de tipo).
    this._apis = apis.map((a) => Object.assign(a, {
      caminho: this.caminho(a.key),
      nome: this.nomeApi(a.key),
      quemL: quemDe(a),
      telasL: a.telas.map((x) => ({ label: nomeTela(x.t), total: x.n }))
    }));
    this._users = users;
    root.innerHTML = `
      <div class="capi-page">
        <div class="capi-head">
          <div>
            <h2>
              <i data-lucide="activity" style="width:22px;color:#105436;"></i>
              Consumo de API Sienge
            </h2>
            <p>Contagem do caminho da API, se foi REST ou Bulk, e quem chamou. Sem senha e sem corpo de request.</p>
          </div>
          <button type="button" class="btn btn-primary" onclick="ConsumoApiApp.load()" ${this.loading ? "disabled" : ""}>
            <i data-lucide="refresh-cw" style="width:16px;"></i> Atualizar
          </button>
        </div>

        ${this.error ? `<div class="crm-card" style="padding:12px 14px;margin-bottom:12px;color:#991b1b;background:#fef2f2;">${this.esc(this.error)}</div>` : ""}
        ${this.loading ? `<div class="crm-card" style="padding:12px 14px;margin-bottom:12px;color:#64748b;">Carregando consumo…</div>` : ""}

        <div class="capi-kpis">
          <div class="crm-card capi-kpi"><span>REST no dia</span><strong>${this.fmt(rest)}</strong></div>
          <div class="crm-card capi-kpi capi-kpi-bulk"><span>Bulk no dia</span><strong>${this.fmt(bulk)}</strong></div>
          <div class="crm-card capi-kpi capi-kpi-total"><span>Total</span><strong>${this.fmt(total)}</strong></div>
        </div>

        <div class="capi-grid">
          <div class="crm-card capi-card">
            <div class="capi-card-h">Últimos 7 dias</div>
            <table class="capi-table">
              <thead><tr>
                <th>Dia</th>
                <th class="capi-num">REST</th>
                <th class="capi-num">Bulk</th>
                <th class="capi-num">Total</th>
              </tr></thead>
              <tbody>${weekRows || `<tr><td class="capi-empty" colspan="4">Ainda sem consumo neste navegador. Use o CRM e atualize.</td></tr>`}</tbody>
            </table>
          </div>

          <div>
            <div class="crm-card capi-card">
              <div class="capi-card-h">APIs chamadas · ${dia}</div>
              <div class="capi-barra">
                <input type="search" id="capi-busca" class="form-control" placeholder="Buscar API, tela ou pessoa" value="${this.esc(this.busca || "")}">
                <div class="capi-chips">${[["", "Todas"], ["rest", "REST"], ["bulk", "Bulk"]].map(([k, r]) => `<button type="button" class="capi-chip${(this.tipo || "") === k ? " on" : ""}" data-capitipo="${k}">${r}</button>`).join("")}</div>
                <span class="capi-conta" id="capi-conta"></span>
              </div>
              <div class="cc-scroll" id="capi-apis"></div>
            </div>
            <div class="crm-card capi-card" style="margin-top:12px">
              <div class="capi-card-h">Quem chamou no dia · ${dia}</div>
              <div class="cc-scroll">${this.htmlQuem(users, total)}</div>
            </div>
          </div>
        </div>
      </div>`;
    this.pintarApis();
    const busca = root.querySelector("#capi-busca");
    if (busca) busca.oninput = () => { this.busca = busca.value; this.aberta = null; this.pintarApis(); };
    root.querySelectorAll("[data-capitipo]").forEach((b) => { b.onclick = () => {
      this.tipo = b.getAttribute("data-capitipo"); this.aberta = null;
      root.querySelectorAll("[data-capitipo]").forEach((x) => x.classList.toggle("on", x === b)); this.pintarApis();
    }; });
    try { if (window.lucide) lucide.createIcons(); } catch (e) {}
  },

  NOMES: {
    "/customers/{id}": "Cliente (cadastro)", "/customers": "Clientes (busca)",
    "/customer-financial-statements": "Extrato financeiro do cliente", "/customer-extract-history": "Histórico do extrato do cliente",
    "/bulk-data/v1/bank-movement": "Movimento bancário", "/bulk-data/v1/income": "Contas a receber (bulk)", "/bulk-data/v1/outcome": "Contas a pagar (bulk)",
    "/sales-contracts": "Contratos de venda", "/sales-contracts/{id}": "Contrato de venda",
    "/bills": "Títulos a pagar", "/bills/{id}": "Título a pagar", "/bills/{id}/installments": "Parcelas do título a pagar",
    "/accounts-receivable/receivable-bills/{id}": "Título a receber", "/accounts-receivable/receivable-bills/{id}/installments": "Parcelas do título a receber",
    "/units": "Unidades", "/units/{id}/attachments": "Anexos da unidade", "/creditors/{id}": "Credor",
    "/current-debit-balance": "Saldo devedor", "/defaulters-receivable-bills": "Inadimplentes", "/payment-slip-notification": "Boleto (2ª via)"
  },
  caminho(key) {
    return ("/" + String(key || "").replace(/_id_/g, "/{id}/").replace(/_id$/, "/{id}").replace(/_/g, "/")).replace(/\/+/g, "/").replace(/(.)\/$/, "$1");
  },
  nomeApi(key) { return this.NOMES[this.caminho(key)] || ""; },
  nomeCurto(label) {
    const base = String(label || "").split(" no usuário ")[0].split(" | ")[0].trim();
    if (/^sistema/i.test(base)) return "Sistema";
    const w = base.split(/\s+/).filter(Boolean);
    const t = (x) => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase();
    return w.length > 1 ? t(w[0]) + " " + t(w[w.length - 1]) : t(w[0] || base);
  },
  barra(n, max) { return `<span class="capi-bar"><i style="width:${max ? Math.max(3, Math.round((n / max) * 100)) : 0}%"></i></span>`; },
  lista(titulo, L, curto) {
    const max = L.length ? L[0].total : 0;
    return `<div class="capi-lista"><h5>${titulo} <small>${L.length}</small></h5>${L.length ? L.map((x) => `<div class="capi-li"><span title="${this.esc(x.label)}">${this.esc(curto ? this.nomeCurto(x.label) : x.label)}</span>${this.barra(x.total, max)}<b>${this.fmt(x.total)}</b></div>`).join("") : `<div class="capi-sub">—</div>`}</div>`;
  },
  htmlQuem(users, total) {
    if (!users.length) return `<div class="capi-empty">Nenhuma chamada neste dia.</div>`;
    const max = users[0].total;
    return `<table class="cc-table"><colgroup><col style="width:46%"><col style="width:16%"><col style="width:38%"></colgroup>
      <thead><tr><th>Pessoa</th><th>Tipo</th><th class="is-right">Chamadas</th></tr></thead><tbody>${users.map((u) => `<tr>
        <td title="${this.esc(u.label)}"><div class="capi-ell">${this.esc(u.label)}</div></td>
        <td><span class="capi-badge ${u.kind === "system" ? "capi-badge-sys" : "capi-badge-user"}">${u.kind === "system" ? "Sistema" : "Usuário"}</span></td>
        <td class="is-right"><div class="capi-tot">${this.barra(u.total, max)}<b>${this.fmt(u.total)}</b><small>${total ? (u.total / total * 100).toFixed(1).replace(".", ",") + "%" : ""}</small></div></td></tr>`).join("")}</tbody></table>`;
  },
  pintarApis() {
    const box = document.getElementById("capi-apis"); if (!box) return;
    const norm = (x) => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const q = norm(this.busca).trim(), tipo = this.tipo || "";
    const todas = this._apis || [];
    const L = todas.filter((a) => (!tipo || (tipo === "rest" ? a.rest > 0 : a.bulk > 0))
      && (!q || norm([a.nome, a.caminho, a.key].concat(a.quemL.map((x) => x.label), a.telasL.map((x) => x.label)).join(" ")).indexOf(q) >= 0));
    const conta = document.getElementById("capi-conta");
    if (conta) conta.textContent = L.length + " APIs · " + this.fmt(L.reduce((s, a) => s + a.total, 0)) + " chamadas";
    if (!L.length) { box.innerHTML = `<div class="capi-empty">${todas.length ? "Nada encontrado com esse filtro." : "Nenhuma chamada neste dia."}</div>`; return; }
    const max = Math.max.apply(null, todas.map((a) => a.total));
    const top = (arr, curto, um) => arr.length ? `<span class="capi-ell" title="${this.esc(arr[0].label)}">${this.esc(curto ? this.nomeCurto(arr[0].label) : arr[0].label)} <b>${this.fmt(arr[0].total)}</b></span>${arr.length > 1 ? `<small class="capi-mais">+${arr.length - 1} ${um}</small>` : ""}` : `<span class="capi-sub">—</span>`;
    box.innerHTML = `<table class="cc-table capi-t"><colgroup><col style="width:32%"><col style="width:8%"><col style="width:18%"><col style="width:21%"><col style="width:21%"></colgroup>
      <thead><tr><th>API</th><th>Tipo</th><th class="is-right">Chamadas</th><th>Quem mais chamou</th><th>Tela principal</th></tr></thead><tbody>${L.map((a) => {
        const on = this.aberta === a.key;
        const tp = (a.rest > 0 ? `<span class="capi-badge capi-badge-rest">REST</span>` : "") + (a.bulk > 0 ? `<span class="capi-badge capi-badge-bulk">Bulk</span>` : "");
        return `<tr class="is-clicavel capi-row${on ? " on" : ""}" data-capiapi="${this.esc(a.key)}">
          <td><div class="capi-ell capi-nome">${on ? "▾" : "▸"} ${this.esc(a.nome || a.caminho)}</div>${a.nome ? `<div class="capi-ell capi-path">${this.esc(a.caminho)}</div>` : ""}</td>
          <td>${tp || "—"}</td>
          <td class="is-right"><div class="capi-tot">${this.barra(a.total, max)}<b>${this.fmt(a.total)}</b></div></td>
          <td><div class="capi-top">${top(a.quemL, true, a.quemL.length - 1 === 1 ? "pessoa" : "pessoas")}</div></td>
          <td><div class="capi-top">${top(a.telasL, false, a.telasL.length - 1 === 1 ? "tela" : "telas")}</div></td>
        </tr>${on ? `<tr class="capi-det"><td colspan="5"><div class="capi-det-g">${this.lista("Quem chamou", a.quemL, false)}${this.lista("Telas que chamaram", a.telasL, false)}</div></td></tr>` : ""}`;
      }).join("")}</tbody></table>`;
    box.querySelectorAll("[data-capiapi]").forEach((tr) => { tr.onclick = () => { const k = tr.getAttribute("data-capiapi"); this.aberta = this.aberta === k ? null : k; this.pintarApis(); }; });
  },

  init() {
    if (!this.selected) this.selected = this.today();
    this.render();
    this.load();
  }
};

window.ConsumoApiApp = ConsumoApiApp;

document.addEventListener("tabChanged", (e) => {
  if (e.detail === "consumo-api") ConsumoApiApp.init();
});
