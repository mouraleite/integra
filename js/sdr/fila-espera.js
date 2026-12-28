/* SDR › Fila de espera (15/12/2026).
   - Tela: o operador cadastra um cliente do Sienge, a data do pedido, até quando ele quer ficar na fila (opcional) e o que
     interessa: empreendimentos e/ou um raio em km a partir da cidade do cliente (centros em settings/sdr_cidades_geo).
   - Aviso: quando um lote volta a ficar Disponível (D; reserva técnica não conta), o batimento do estoque grava o aviso em
     sdr_fila_alertas (api/_lib/sdr-fila.js). O pop-up abre para quem cadastrou o cliente; se ele não viu em 7 dias,
     aparece para todos do SDR. Contatado / Não serve decidem; Decidir depois fecha até a próxima entrada.
   Quem vê: administrador ou quem tem a permissão sub_sdr_geral_fila_acessar (RLS no banco). */
(function () {
  "use strict";
  const ROOT = "sdr-fila-root";
  const GEO = "sdr_cidades_geo";
  const DIAS_TODOS = 7;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (x) => String(x || "").toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
  const dataBr = (iso) => { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; };
  const isoDe = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const hojeIso = () => isoDe(new Date());
  const somaDias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return isoDe(d); };
  const so = (t) => String(t || "").replace(/\D/g, "");
  const usuario = () => { const u = (window.AppState && AppState.currentUser) || {}; return { nome: u.name || u.nome || u.email || "", email: String(u.email || "").toLowerCase() }; };
  const ehAdmin = () => { try { return typeof window.isCrmSuperAdmin === "function" && !!window.isCrmSuperAdmin(); } catch (e) { return false; } };
  const temPerm = () => { if (ehAdmin()) return true; const p = (window.AppState && AppState.currentUser && AppState.currentUser.permissions) || []; return Array.isArray(p) && p.includes("sub_sdr_geral_fila_acessar"); };
  const toast = (t, tipo) => (typeof window.showToast === "function" ? window.showToast(t, tipo || "info") : alert(t));
  const km = (a, b) => {
    const R = 6371, rad = (g) => g * Math.PI / 180;
    const dLa = rad(b[0] - a[0]), dLo = rad(b[1] - a[1]);
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };
  const cidadeDoEmp = (nome) => norm(String(nome || "").split(/\s+-\s+/)[0]);
  const fmtFone = (n) => { const d = String(n || "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, ""); return d.length === 11 ? d.replace(/(\d{2})(\d{5})(\d{4})/, "($1) $2-$3") : d.length === 10 ? d.replace(/(\d{2})(\d{4})(\d{4})/, "($1) $2-$3") : d; };
  const fonesHtml = (phones) => {
    const vistos = new Set();
    return (Array.isArray(phones) ? phones : []).map((p) => {
      const n = String((p && (p.number || p.phoneNumber || p.phone)) || "").replace(/\D/g, "");
      if (!n || vistos.has(n)) return "";
      vistos.add(n);
      const cel = n.replace(/^55/, "").length === 11;
      return `<a href="tel:${n}">📞 ${esc(fmtFone(n))}</a>${cel ? ` <a href="https://wa.me/55${n.replace(/^55/, "")}" target="_blank" rel="noopener">WhatsApp</a>` : ""}`;
    }).filter(Boolean).slice(0, 3).join(" · ");
  };

  const CSS = `
#${ROOT} { display: flex; flex-direction: column; gap: 14px; }
#${ROOT} .fe-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px 18px; box-shadow: 0 1px 3px rgba(15,23,42,.05); }
#${ROOT} .fe-topo { display: flex; gap: 12px; align-items: flex-start; }
#${ROOT} .fe-topo > div:first-child { flex: 1; min-width: 0; }
#${ROOT} .fe-topo h3 { margin: 0; font-size: 1rem; color: #105436; }
#${ROOT} .fe-sub { color: #64748b; font-size: .82rem; margin: 2px 0 0; }
#${ROOT} .fe-acoes { display: flex; gap: 8px; align-items: center; }
#${ROOT} .fe-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-top: 14px; }
#${ROOT} .fe-kpi { border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 12px; background: #f8fafc; text-align: left; cursor: pointer; font: inherit; }
#${ROOT} .fe-kpi span { display: block; font-size: .74rem; color: #64748b; text-transform: uppercase; letter-spacing: .03em; }
#${ROOT} .fe-kpi strong { display: block; font-size: 1.45rem; color: #0f172a; margin-top: 2px; }
#${ROOT} .fe-kpi.is-alerta strong { color: #b91c1c; }
#${ROOT} .fe-kpi.on { border-color: #105436; background: #f0fdf4; box-shadow: inset 0 0 0 1px #105436; }
#${ROOT} .fe-filtros { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-top: 14px; }
#${ROOT} .fe-filtros input[type=search] { min-width: 260px; padding: 6px 9px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: .84rem; }
#${ROOT} .fe-filtros label { font-size: .8rem; color: #475569; display: flex; gap: 6px; align-items: center; }
#${ROOT} .fe-tab-wrap { overflow-x: auto; margin-top: 12px; }
#${ROOT} table.cc-table { min-width: 1180px; font-size: .79rem; table-layout: fixed; }
#${ROOT} table.cc-table th { white-space: nowrap; }
#${ROOT} table.cc-table td { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; vertical-align: middle; padding: 7px 6px; }
#${ROOT} td.fe-a { overflow: visible; }
#${ROOT} .fe-nome { font-weight: 700; color: #0f172a; }
#${ROOT} .fe-mini { color: #64748b; font-size: .74rem; margin-left: 5px; }
#${ROOT} .fe-venc { color: #b45309; font-weight: 700; }
#${ROOT} .fe-chip { display: inline-block; border-radius: 999px; padding: 1px 9px; font-size: .72rem; font-weight: 700; }
#${ROOT} .fe-chip.pend { background: #fee2e2; color: #b91c1c; cursor: pointer; border: 0; }
#${ROOT} .fe-chip.ok { background: #ecfdf5; color: #166534; }
#${ROOT} .fe-chip.cinza { background: #f1f5f9; color: #64748b; }
#${ROOT} .fe-btns { display: flex; gap: 6px; justify-content: flex-end; }
#${ROOT} .fe-btns button { border: 1px solid #cbd5e1; background: #fff; border-radius: 8px; padding: 4px 9px; cursor: pointer; font-size: .78rem; }
#${ROOT} .fe-btns .is-ok { border-color: #105436; color: #105436; }
#${ROOT} .fe-btns .is-rm { color: #b91c1c; }
#${ROOT} .fe-vazio { color: #64748b; font-size: .86rem; padding: 18px 0; text-align: center; }
#${ROOT} .fe-kpi small { display: block; font-size: .72rem; color: #94a3b8; margin-top: 2px; }
.fe-id { display: inline-flex; align-items: center; gap: 4px; font-size: .7rem; font-weight: 700; color: #475569; background: #f1f5f9; border: 1px solid #e2e8f0; border-radius: 999px; padding: 0 7px; white-space: nowrap; }
.fe-id.cv { color: #1d4ed8; background: #eff6ff; border-color: #bfdbfe; }
#${ROOT} .fe-empty { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 18px; align-items: center; margin-top: 14px; border: 1px dashed #cbd5e1; border-radius: 12px; padding: 18px 20px; background: #fbfdfc; }
#${ROOT} .fe-empty h4 { margin: 0 0 4px; font-size: 1rem; color: #105436; }
#${ROOT} .fe-empty p { margin: 0 0 12px; color: #64748b; font-size: .84rem; }
#${ROOT} .fe-passos { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
#${ROOT} .fe-passo { display: flex; gap: 8px; align-items: flex-start; font-size: .82rem; color: #334155; }
#${ROOT} .fe-passo b { flex: 0 0 22px; height: 22px; border-radius: 50%; background: #105436; color: #fff; display: inline-flex; align-items: center; justify-content: center; font-size: .74rem; }
@media (max-width: 900px) { #${ROOT} .fe-empty, #${ROOT} .fe-passos { grid-template-columns: 1fr; } }
.fe-ov { position: fixed; inset: 0; background: rgba(15,23,42,.55); z-index: 10050; display: flex; align-items: center; justify-content: center; padding: 16px; }
.fe-pop { background: #fff; border-radius: 14px; width: min(760px, 100%); max-height: 90vh; display: flex; flex-direction: column; box-shadow: 0 20px 50px rgba(0,0,0,.3); }
.fe-pop-cab { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 14px 18px; border-bottom: 1px solid #e2e8f0; }
.fe-pop-cab strong { color: #105436; font-size: 1.02rem; }
.fe-pop-cab p { margin: 2px 0 0; color: #64748b; font-size: .8rem; }
.fe-pop-corpo { overflow: auto; padding: 14px 18px; display: flex; flex-direction: column; gap: 12px; background: #f8fafc; }
.fe-pop-rod { display: flex; gap: 8px; align-items: center; padding: 12px 18px; border-top: 1px solid #e2e8f0; }
.fe-sec { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; }
.fe-sec-tit { display: flex; align-items: center; gap: 8px; font-size: .84rem; font-weight: 700; color: #0f172a; }
.fe-n { width: 20px; height: 20px; border-radius: 50%; background: #105436; color: #fff; font-size: .7rem; display: grid; place-items: center; flex: none; }
.fe-cont { margin-left: auto; font-size: .72rem; font-weight: 700; color: #105436; background: #e6f4ec; border-radius: 999px; padding: 2px 9px; }
.fe-pop input, .fe-pop textarea, .fe-pop select { border: 1px solid #cbd5e1; border-radius: 8px; padding: 0 10px; height: 38px; font-size: .86rem; font-family: inherit; box-sizing: border-box; width: 100%; background: #fff; }
.fe-pop textarea { height: auto; padding: 8px 10px; resize: vertical; }
.fe-pop input[type=checkbox] { width: 16px; height: 16px; padding: 0; flex: none; accent-color: #105436; }
.fe-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; align-items: start; }
.fe-campo { display: flex; flex-direction: column; gap: 4px; }
.fe-rot { font-size: .76rem; font-weight: 600; color: #475569; }
.fe-hint { font-size: .7rem; color: #94a3b8; }
.fe-busca { display: flex; gap: 8px; }
.fe-busca input { flex: 1; }
.fe-sug-msg { font-size: .78rem; color: #64748b; font-style: italic; margin-top: 6px; }
.fe-tag { display: inline-block; font-size: .68rem; font-weight: 700; border-radius: 999px; padding: 0 7px; background: #f1f5f9; color: #475569; border: 1px solid #e2e8f0; }
.fe-tag.cv { background: #eff6ff; color: #1d4ed8; border-color: #bfdbfe; }
.fe-sug { border: 1px solid #e2e8f0; border-radius: 8px; max-height: 200px; overflow: auto; }
.fe-sug button { display: block; width: 100%; text-align: left; border: 0; border-bottom: 1px solid #f1f5f9; background: #fff; padding: 7px 10px; cursor: pointer; font-size: .84rem; }
.fe-sug button:hover { background: #f0fdf4; }
.fe-cli { border: 1px solid #bbf7d0; background: #f0fdf4; border-radius: 8px; padding: 8px 11px; font-size: .85rem; display: flex; justify-content: space-between; gap: 8px; align-items: center; }
.fe-cli span { display: flex; flex-direction: column; line-height: 1.25; }
.fe-cli small { color: #64748b; font-size: .74rem; }
.fe-cli span.fe-id { display: inline-flex; flex-direction: row; width: auto; margin: 2px 6px 2px 0; vertical-align: middle; }
.fe-emps { border: 1px solid #e2e8f0; border-radius: 8px; max-height: 260px; overflow: auto; padding: 6px; display: grid; grid-template-columns: minmax(0, 1fr); gap: 2px; }
.fe-emp { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 7px; border: 1px solid transparent; cursor: pointer; }
.fe-emp:hover { background: #f1f5f9; }
.fe-emp.on { background: #effaf4; border-color: #bbe5cc; }
.fe-emp-nm { display: flex; flex-direction: column; min-width: 0; flex: 1; line-height: 1.2; }
.fe-emp-nm b { font-size: .8rem; color: #0f172a; font-weight: 600; white-space: normal; overflow-wrap: anywhere; }
.fe-emp-nm small { font-size: .68rem; color: #94a3b8; }
.fe-emp em.fe-esg { color: #92400e; background: #fef3c7; }
.fe-emp em { font-style: normal; font-size: .68rem; font-weight: 700; color: #105436; background: #e6f4ec; border-radius: 999px; padding: 1px 7px; white-space: nowrap; }
@media (max-width: 640px) { .fe-grid, .fe-emps { grid-template-columns: 1fr; } }
.fe-dica { font-size: .76rem; color: #64748b; }
.fe-erro { color: #b91c1c; font-size: .82rem; }
.fe-al { border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; }
.fe-al-top { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; flex-wrap: wrap; }
.fe-al-top strong { color: #0f172a; }
.fe-al-lote { background: #ecfdf5; color: #166534; border-radius: 6px; padding: 3px 8px; font-size: .82rem; font-weight: 600; }
.fe-al-info { font-size: .8rem; color: #475569; }
.fe-al-info a { color: #105436; }
.fe-al-btns { display: flex; gap: 6px; flex-wrap: wrap; }
.fe-al-btns button { border: 1px solid #cbd5e1; background: #fff; border-radius: 8px; padding: 5px 10px; cursor: pointer; font-size: .8rem; }
.fe-al-btns .is-ok { background: #105436; border-color: #105436; color: #fff; }
.fe-al-btns .is-no { color: #b91c1c; }
.fe-al-tag { font-size: .72rem; color: #b45309; font-weight: 700; }
`;
  const css = () => { if (!document.getElementById("fe-css")) { const s = document.createElement("style"); s.id = "fe-css"; s.textContent = CSS; document.head.appendChild(s); } };

  /* ---------- dados comuns ---------- */
  let _geo = null;
  async function lerGeo() {
    if (_geo) return _geo;
    try { const s = await DadosNucleo.lerSetting(GEO); const d = s && s.exists && s.exists() && s.data(); _geo = (d && d.cidades) || {}; } catch (e) { _geo = {}; }
    return _geo;
  }
  // Garante o centro da cidade do cliente (mesma rotina da Reativação de carteira, que grava para todos).
  async function garantirCidade(cidade, uf) {
    if (!cidade) return;
    const k = norm(cidade) + "|" + norm(uf || "SP");
    const g = await lerGeo();
    if (g[k]) return;
    const R = window.SdrReativacaoApp;
    if (R && typeof R.garantirGeo === "function") { try { const n = await R.garantirGeo([k]); if (n && n[k]) g[k] = n[k]; } catch (e) {} }
  }
  // Empreendimentos com lote disponível hoje (mesma regra do Painel do SDR).
  async function empsDisponiveis() {
    const P = window.SdrPainelApp;
    if (P && typeof P.carregarEmps === "function") {
      if (!P.emps) await P.carregarEmps();
      return P.emps || [];
    }
    return [];
  }
  // 15/12/2026: empreendimentos sem estoque (nenhum lote disponível): só eles entram no formulário da fila.
  async function empsEsgotados() {
    const P = window.SdrPainelApp;
    if (P && typeof P.carregarEmps === "function") {
      if (!P.emps || !P.empsEsgotados) await P.carregarEmps();
      return P.empsEsgotados || [];
    }
    return [];
  }
  function geoCli(f, geo) { return geo[norm(f.cidade) + "|" + norm(f.uf || "SP")] || null; }
  function geoEmp(e, geo) { const c = cidadeDoEmp(e.nome); return geo[c + "|SP"] || Object.keys(geo).filter((k) => k.split("|")[0] === c).map((k) => geo[k])[0] || null; }
  // Lotes disponíveis hoje que servem ao cliente.
  function servemHoje(f, emps, geo) {
    const ids = (f.empreendimentos || []).map(String);
    const pc = geoCli(f, geo);
    const out = [];
    (emps || []).forEach((e) => {
      let porEmp = ids.includes(String(e.id)), dist = null;
      const pe = geoEmp(e, geo);
      if (pc && pe) dist = Math.round(km(pc, pe));
      const porRaio = Number(f.raio_km) > 0 && dist != null && dist <= Number(f.raio_km);
      if (porEmp || porRaio) out.push({ emp: e, lotes: e.lotes.length, km: dist });
    });
    return out;
  }

  /* ---------- tela ---------- */
  const App = {
    fila: [], alertas: [], emps: [], geo: {}, carregando: false, erro: "", filtro: "", kpi: "", todos: false, form: null,

    raiz() { return document.getElementById(ROOT); },
    async init() { css(); await this.carregar(); },
    async carregar() {
      this.carregando = true; this.erro = ""; this.render();
      try {
        let q = window.sb.from("sdr_fila_espera").select("*").order("pedido_em", { ascending: true });
        if (!this.todos) q = q.eq("status", "ativo");
        const r = await q;
        if (r.error) throw r.error;
        this.fila = r.data || [];
        const ids = this.fila.map((f) => f.id);
        this.alertas = [];
        for (let i = 0; i < ids.length; i += 150) {
          const a = await window.sb.from("sdr_fila_alertas").select("*").in("fila_id", ids.slice(i, i + 150)).order("criado_em", { ascending: false });
          if (a.error) throw a.error;
          this.alertas = this.alertas.concat(a.data || []);
        }
        this.geo = await lerGeo();
        this.carregando = false; this.render();
        try { this.emps = await empsDisponiveis(); } catch (e) { this.emps = []; }
        try { this.esgotados = await empsEsgotados(); } catch (e) { this.esgotados = this.esgotados || []; }
      } catch (e) {
        const m = (e && e.message) || String(e);
        this.erro = /does not exist|schema cache/i.test(m) ? "A fila de espera ainda não foi criada no banco." : "Não foi possível ler a fila: " + m;
      }
      this.carregando = false; this.render();
    },
    alertasDe(id) { return this.alertas.filter((a) => a.fila_id === id); },
    pendentes(id) { return this.alertasDe(id).filter((a) => a.status === "pendente" || a.status === "visto"); },
    linhas() {
      const q = norm(this.filtro);
      const lim = somaDias(7);
      return this.fila.filter((f) => {
        if (q && !norm([f.cliente_nome, f.cliente_doc, f.cliente_id, f.cidade, f.criado_por].join(" ")).includes(q)) return false;
        if (this.kpi === "pend" && !this.pendentes(f.id).length) return false;
        if (this.kpi === "venc" && !(f.status === "ativo" && f.ate && f.ate <= lim)) return false;
        if (this.kpi === "hoje" && !servemHoje(f, this.emps, this.geo).length) return false;
        return true;
      });
    },
    interesseTxt(f) {
      const nomes = (f.empreendimentos || []).map((id) => { const e = (this.emps || []).concat(this.esgotados || []).find((x) => String(x.id) === String(id)); return e ? e.nome : id; });
      const p = [];
      if (nomes.length) p.push(nomes.length === 1 ? nomes[0] : nomes[0] + " +" + (nomes.length - 1));
      if (Number(f.raio_km) > 0) p.push("até " + f.raio_km + " km");
      return { txt: p.join(" · ") || "—", title: nomes.join("\n") + (Number(f.raio_km) > 0 ? "\nRaio de " + f.raio_km + " km a partir de " + (f.cidade || "?") : "") };
    },
    render() {
      css();
      const el = this.raiz(); if (!el) return;
      if (this.erro) { el.innerHTML = `<div class="fe-card"><div class="fe-erro">${esc(this.erro)}</div></div>`; return; }
      const ativos = this.fila.filter((f) => f.status === "ativo");
      const lim = somaDias(7);
      const k = {
        tot: ativos.length,
        pend: ativos.filter((f) => this.pendentes(f.id).length).length,
        hoje: ativos.filter((f) => servemHoje(f, this.emps, this.geo).length).length,
        venc: ativos.filter((f) => f.ate && f.ate <= lim).length
      };
      const kpi = (id, rot, v, alerta, dica) => `<button type="button" class="fe-kpi${alerta && v ? " is-alerta" : ""}${this.kpi === id ? " on" : ""}" data-fekpi="${id}" title="Clique para filtrar"><span>${rot}</span><strong>${v}</strong>${dica ? `<small>${dica}</small>` : ""}</button>`;
      const L = this.linhas();
      const linhas = L.map((f) => {
        const it = this.interesseTxt(f);
        const pend = this.pendentes(f.id).length, tot = this.alertasDe(f.id).length;
        const hoje = servemHoje(f, this.emps, this.geo);
        const nl = hoje.reduce((s, x) => s + x.lotes, 0);
        const venc = f.status === "ativo" && f.ate && f.ate <= lim;
        const st = f.status === "ativo" ? "" : `<span class="fe-chip cinza">${f.status === "atendido" ? "Atendido" : "Removido"}</span> `;
        return `<tr>
          <td title="${esc(f.cliente_nome)} · ${esc(f.cliente_id)}">${st}<span class="fe-nome">${esc(f.cliente_nome || "")}</span><span class="fe-mini">${this.idTag(f.cliente_id)}</span></td>
          <td title="${esc(f.cidade || "")}">${esc(f.cidade ? f.cidade + (f.uf ? "/" + f.uf : "") : "—")}</td>
          <td title="${esc(it.title)}">${esc(it.txt)}</td>
          <td title="${esc(hoje.map((x) => x.emp.nome + ": " + x.lotes + " lote(s)" + (x.km != null ? " · " + x.km + " km" : "")).join("\n"))}">${nl ? `<span class="fe-chip ok">${nl} lote${nl > 1 ? "s" : ""}</span>` : `<span class="fe-mini" style="margin:0">nenhum</span>`}</td>
          <td>${esc(dataBr(f.pedido_em))}</td>
          <td class="${venc ? "fe-venc" : ""}">${f.ate ? esc(dataBr(f.ate)) : "sem limite"}</td>
          <td title="${esc(f.criado_por || "")}">${esc(String(f.criado_por || "").split("@")[0])}</td>
          <td>${pend ? `<button type="button" class="fe-chip pend" data-feav="${esc(f.id)}">${pend} pendente${pend > 1 ? "s" : ""}</button>` : tot ? `<span class="fe-chip cinza">${tot} tratado${tot > 1 ? "s" : ""}</span>` : `<span class="fe-mini" style="margin:0">—</span>`}</td>
          <td class="fe-a"><div class="fe-btns">${f.status === "ativo" ? `<button type="button" data-feed="${esc(f.id)}">Editar</button><button type="button" class="is-ok" data-feat="${esc(f.id)}">Atendido</button><button type="button" class="is-rm" data-ferm="${esc(f.id)}">Remover</button>` : ""}</div></td>
        </tr>`;
      }).join("");
      el.innerHTML = `<div class="fe-card">
        <div class="fe-topo"><div><h3>Fila de espera</h3>
          <p class="fe-sub">Clientes do Sienge e leads do CV aguardando lote. Quando um lote volta ao estoque e serve para alguém da fila, o Integra avisa quem cadastrou.</p></div>
          <div class="fe-acoes"><button type="button" class="btn btn-outline" data-featual>Atualizar</button><button type="button" class="btn btn-primary" data-fenovo>+ Incluir na fila</button></div></div>
        <div class="fe-kpis">${kpi("", "Na fila", k.tot, false, "clientes aguardando")}${kpi("pend", "Com aviso pendente", k.pend, true, "lote voltou: falta retornar")}${kpi("hoje", "Com lote disponível hoje", k.hoje, false, "dá para oferecer agora")}${kpi("venc", "Vencendo em 7 dias", k.venc, true, "interesse perto do fim")}</div>
        ${!this.carregando && !this.fila.length ? `<div class="fe-empty"><div>
            <h4>A fila está vazia</h4>
            <p>Cadastre quem quer um lote que hoje está esgotado. O Integra acompanha o estoque e avisa quando surgir um lote que serve.</p>
            <div class="fe-passos">
              <div class="fe-passo"><b>1</b><span>Busque o cliente no Sienge ou o lead no CV (nº do lead, e-mail ou telefone).</span></div>
              <div class="fe-passo"><b>2</b><span>Marque os empreendimentos de interesse ou um raio a partir da cidade dele.</span></div>
              <div class="fe-passo"><b>3</b><span>Quando um lote voltar, o aviso abre para você; sem retorno em ${DIAS_TODOS} dias, vai para todo o SDR.</span></div>
            </div></div>
            <button type="button" class="btn btn-primary" data-fenovo>+ Incluir o primeiro cliente</button></div>` : `<div class="fe-filtros"><input type="search" id="fe-busca" placeholder="Buscar cliente, CPF/CNPJ, cidade ou operador" value="${esc(this.filtro)}">
          <label><input type="checkbox" data-fetodos ${this.todos ? "checked" : ""}> Mostrar atendidos e removidos</label></div>`}
        ${!this.carregando && !this.fila.length ? "" : this.carregando ? `<div class="fe-vazio">Carregando a fila…</div>` : L.length ? `<div class="fe-tab-wrap"><table class="cc-table">
          <colgroup><col style="width:250px"><col style="width:140px"><col style="width:230px"><col style="width:110px"><col style="width:90px"><col style="width:95px"><col style="width:110px"><col style="width:115px"><col style="width:230px"></colgroup>
          <thead><tr><th>Cliente</th><th>Cidade</th><th>Interesse</th><th>Disponível hoje</th><th>Pedido em</th><th>Válido até</th><th>Cadastrado por</th><th>Avisos</th><th></th></tr></thead>
          <tbody>${linhas}</tbody></table></div>` : `<div class="fe-vazio">${this.fila.length ? "Nada com esse filtro." : "Ninguém na fila ainda. Use “+ Incluir na fila”."}</div>`}
      </div>`;
      this.ligar(el);
    },
    ligar(el) {
      const b = el.querySelector("#fe-busca");
      if (b) b.oninput = () => { this.filtro = b.value; clearTimeout(this._t); this._t = setTimeout(() => { this.render(); const i = document.getElementById("fe-busca"); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250); };
      el.onclick = (ev) => {
        const t = ev.target.closest("button, input[type=checkbox]"); if (!t) return;
        if (t.dataset.fekpi !== undefined) { this.kpi = this.kpi === t.dataset.fekpi ? "" : t.dataset.fekpi; return this.render(); }
        if (t.hasAttribute("data-fetodos")) { this.todos = t.checked; return this.carregar(); }
        if (t.hasAttribute("data-featual")) { _geo = null; if (window.SdrPainelApp) window.SdrPainelApp.emps = null; return this.carregar(); }
        if (t.hasAttribute("data-fenovo")) return this.abrirForm(null);
        if (t.dataset.feed) return this.abrirForm(this.fila.find((f) => f.id === t.dataset.feed));
        if (t.dataset.feat) return this.mudarStatus(t.dataset.feat, "atendido");
        if (t.dataset.ferm) return this.mudarStatus(t.dataset.ferm, "removido");
        if (t.dataset.feav) {
          const f = this.fila.find((x) => x.id === t.dataset.feav);
          return Popup.abrir(this.pendentes(t.dataset.feav).map((a) => Object.assign({}, a, { fila: f })), true);
        }
      };
    },
    async mudarStatus(id, st) {
      const f = this.fila.find((x) => x.id === id); if (!f) return;
      const txt = st === "atendido" ? "Marcar " + f.cliente_nome + " como atendido (sai da fila)?" : "Remover " + f.cliente_nome + " da fila?";
      if (!confirm(txt)) return;
      const r = await window.sb.from("sdr_fila_espera").update({ status: st, atualizado_em: new Date().toISOString() }).eq("id", id);
      if (r.error) return toast("Não foi possível salvar: " + r.error.message, "error");
      toast(st === "atendido" ? "Marcado como atendido." : "Removido da fila.", "success");
      this.carregar();
    },

    /* ---------- cadastro ---------- */
    async abrirForm(f) {
      css();
      this.form = f ? { id: f.id, cli: { id: f.cliente_id, name: f.cliente_nome, doc: f.cliente_doc, cidade: f.cidade, uf: f.uf }, pedido_em: f.pedido_em, ate: f.ate || "", emps: (f.empreendimentos || []).map(String), raio: f.raio_km || "", obs: f.obs || "", sug: [], qEmp: "" }
        : { id: null, cli: null, pedido_em: hojeIso(), ate: "", emps: [], raio: "", obs: "", sug: [], qEmp: "" };
      if (!this.emps.length) { try { this.emps = await empsDisponiveis(); } catch (e) {} }
      try { this.esgotados = await empsEsgotados(); } catch (e) { this.esgotados = []; }
      this.pintarForm();
    },
    /** Abre o formulário já com o cliente escolhido (ex.: do diagnóstico/score do SDR). */
    async incluirCliente(cli) {
      if (!cli || cli.id == null) return;
      if (!this.fila.length) { try { const r = await window.sb.from("sdr_fila_espera").select("*").eq("status", "ativo"); if (!r.error) this.fila = r.data || []; } catch (e) {} }
      const ja = this.fila.find((f) => f.status === "ativo" && String(f.cliente_id) === String(cli.id));
      await this.abrirForm(ja || null);
      if (!ja) await this.escolherCliente({ id: cli.id, name: cli.name, cpf: cli.cpf, cnpj: cli.cnpj });
    },
    fecharForm() { const o = document.getElementById("fe-form"); if (o) o.remove(); this.form = null; },
    pintarForm() {
      const F = this.form; if (!F) return;
      let ov = document.getElementById("fe-form");
      if (!ov) { ov = document.createElement("div"); ov.id = "fe-form"; ov.className = "fe-ov"; document.body.appendChild(ov); }
      const q = norm(F.qEmp);
      const esg = this.esgotados || [];
      // 16/12/2026: com estoque e sem estoque juntos, em ordem de nome; o selo diz quantos lotes há hoje.
      const todos = {};
      (this.emps || []).forEach((e) => { todos[String(e.id)] = { id: String(e.id), nome: e.nome, disp: (e.lotes || []).length }; });
      esg.forEach((e) => { if (!todos[String(e.id)]) todos[String(e.id)] = { id: String(e.id), nome: e.nome, disp: 0 }; });
      const lista = Object.values(todos).sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR"))
        .filter((e) => !q || norm(e.nome + " " + e.id).includes(q) || F.emps.includes(e.id));
      const fora = F.emps.filter((id) => !todos[id]);
      const nomeEmp = (id) => { const e = (this.emps || []).find((x) => String(x.id) === id); return e ? e.nome : id; };
      ov.innerHTML = `<div class="fe-pop" role="dialog" aria-modal="true">
        <div class="fe-pop-cab"><div><strong>${F.id ? "Editar cliente na fila" : "Incluir cliente na fila de espera"}</strong><p>Escolha o cliente do Sienge (ou o lead do CV) e o que interessa a ele: empreendimentos, um raio a partir da cidade dele, ou os dois.</p></div>
          <button type="button" class="btn btn-fechar" data-fex>Fechar</button></div>
        <div class="fe-pop-corpo">
          <section class="fe-sec">
            <div class="fe-sec-tit"><span class="fe-n">1</span>Cliente</div>
            ${F.cli ? `<div class="fe-cli"><span><b>${esc(F.cli.name)}</b><small>${this.idTag(F.cli.id)} ${F.cli.lead || /^CV-/.test(String(F.cli.id)) ? "lead (ainda não é cliente no Sienge)" : ""}${F.cli.cidade ? " · " + esc(F.cli.cidade) + (F.cli.uf ? "/" + esc(F.cli.uf) : "") : " · sem cidade no cadastro (o raio não funciona)"}</small></span>${F.id ? "" : `<button type="button" class="btn btn-outline btn-sm" data-fetroca>Trocar</button>`}</div>`
              : `<div class="fe-busca"><input id="fe-q" placeholder="Nome, CPF/CNPJ, ID Sienge, ou ID CV (#nº do lead), e-mail ou telefone" autocomplete="off" value="${esc(F.q || "")}"><button type="button" class="btn btn-outline" data-febusca>Buscar</button></div>
                 <div id="fe-sugbox">${this.sugHtml()}</div>`}
          </section>
          <section class="fe-sec">
            <div class="fe-sec-tit"><span class="fe-n">2</span>Período e distância</div>
            <div class="fe-grid">
              <label class="fe-campo"><span class="fe-rot">Pedido em</span><input type="date" id="fe-ped" value="${esc(F.pedido_em)}"><small class="fe-hint">quando o cliente pediu</small></label>
              <label class="fe-campo"><span class="fe-rot">Interesse até</span><input type="date" id="fe-ate" value="${esc(F.ate)}"><small class="fe-hint">vazio = sem data limite</small></label>
              <label class="fe-campo"><span class="fe-rot">Raio (km)</span><input type="number" id="fe-raio" min="1" max="500" step="1" value="${esc(F.raio)}" placeholder="opcional"><small class="fe-hint">a partir da cidade do cliente</small></label>
            </div>
          </section>
          <section class="fe-sec">
            <div class="fe-sec-tit"><span class="fe-n">3</span>Empreendimentos de interesse<span class="fe-cont" id="fe-nemp">${F.emps.length} escolhido${F.emps.length === 1 ? "" : "s"}</span></div>
            <input id="fe-qemp" class="fe-filtro" placeholder="🔎 Filtrar empreendimento" value="${esc(F.qEmp)}">
            <div class="fe-emps">${lista.map((e) => `<label class="fe-emp${F.emps.includes(String(e.id)) ? " on" : ""}"><input type="checkbox" data-feemp="${esc(e.id)}" ${F.emps.includes(String(e.id)) ? "checked" : ""}><span class="fe-emp-nm"><b title="${esc(e.nome)}">${esc(e.nome)}</b><small>${esc(e.id)}</small></span>${e.disp ? `<em>${e.disp} disp. hoje</em>` : `<em class="fe-esg">sem estoque</em>`}</label>`).join("")}
              ${fora.map((id) => `<label class="fe-emp on"><input type="checkbox" data-feemp="${esc(id)}" checked><span class="fe-emp-nm"><b>${esc(nomeEmp(id))}</b><small>${esc(id)}</small></span></label>`).join("")}
              ${!lista.length && !fora.length ? `<div class="fe-dica" style="padding:6px 0">${esg.length || (this.emps || []).length ? (q ? "Nenhum com esse nome." : "Nenhum empreendimento.") : "Lendo o estoque…"}</div>` : ""}</div>
            <small class="fe-hint">Com e sem estoque: o selo mostra os lotes disponíveis hoje. Sem empreendimento marcado, vale só o raio.</small>
          </section>
          <section class="fe-sec">
            <div class="fe-sec-tit"><span class="fe-n">4</span>Observação</div>
            <textarea id="fe-obs" rows="2" maxlength="500" placeholder="Ex.: quer esquina, até R$ 120 mil, prefere financiar">${esc(F.obs)}</textarea>
          </section>
        </div>
        <div class="fe-pop-rod"><div class="fe-erro" id="fe-erro" hidden></div><span style="flex:1"></span><button type="button" class="btn btn-outline" data-fex>Cancelar</button><button type="button" class="btn btn-primary" data-fesalva>${F.id ? "Salvar" : "Incluir na fila"}</button></div>
      </div>`;
      const guarda = () => {
        const v = (s) => { const x = ov.querySelector(s); return x ? x.value : ""; };
        F.pedido_em = v("#fe-ped") || F.pedido_em; F.ate = v("#fe-ate"); F.raio = v("#fe-raio"); F.obs = v("#fe-obs");
      };
      const qe = ov.querySelector("#fe-qemp");
      if (qe) qe.oninput = () => { guarda(); F.qEmp = qe.value; clearTimeout(this._te); this._te = setTimeout(() => { this.pintarForm(); const i = document.getElementById("fe-qemp"); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 200); };
      const qc = ov.querySelector("#fe-q");
      if (qc) {
        qc.focus(); qc.setSelectionRange(qc.value.length, qc.value.length);
        qc.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); guarda(); if (F.sug.length === 1) this.escolherCliente(F.sug[0]); else this.buscarCliente(qc.value); } };
        // 15/12/2026: busca enquanto digita, como no Relacionamento (base de clientes carregada em segundo plano).
        qc.oninput = () => { F.q = qc.value; clearTimeout(this._tq); this._tq = setTimeout(() => this.filtrarBase(), 180); };
        if (F.q) this.filtrarBase();
      }
      ov.onclick = (ev) => {
        if (ev.target === ov) return;
        const t = ev.target.closest("button, input[type=checkbox]"); if (!t) return;
        if (t.hasAttribute("data-fex")) return this.fecharForm();
        if (t.hasAttribute("data-febusca")) { guarda(); return this.buscarCliente(ov.querySelector("#fe-q").value); }
        if (t.dataset.fesug !== undefined) { guarda(); return this.escolherCliente(F.sug[+t.dataset.fesug]); }
        if (t.hasAttribute("data-fetroca")) { guarda(); F.cli = null; return this.pintarForm(); }
        if (t.dataset.feemp) { const id = String(t.dataset.feemp); F.emps = t.checked ? Array.from(new Set(F.emps.concat(id))) : F.emps.filter((x) => x !== id); guarda();
          const n = document.getElementById("fe-nemp"); if (n) n.textContent = F.emps.length + " escolhido" + (F.emps.length === 1 ? "" : "s");
          const lb = t.closest(".fe-emp"); if (lb) lb.classList.toggle("on", t.checked); return; }
        if (t.hasAttribute("data-fesalva")) { guarda(); return this.salvar(); }
      };
    },
    /* 22/12/2026 (Israel): de qual sistema vem o código, para facilitar a busca: "ID Sienge" ou "ID CV" (lead). */
    idTag(id) {
      const s = String(id == null ? "" : id);
      if (!s) return "";
      return /^CV-/.test(s) ? `<span class="fe-id cv" title="Número do lead no CV">ID CV ${esc(s.slice(3))}</span>` : `<span class="fe-id" title="Código do cliente no Sienge">ID Sienge ${esc(s)}</span>`;
    },
    sugHtml() {
      const F = this.form || {}, L = F.sug || [];
      const fmt = (d) => { d = so(d); return d.length === 14 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5") : d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : d; };
      const msg = F.sugMsg ? `<div class="fe-sug-msg">${esc(F.sugMsg)}</div>` : "";
      if (!L.length) return msg;
      return `<div class="fe-sug">${L.map((c, i) => c.lead
        ? `<button type="button" data-fesug="${i}">${this.idTag("CV-" + c.idlead)} ${esc(c.nome)}${c.cidade ? " · " + esc(c.cidade) + (c.uf ? "/" + esc(c.uf) : "") : ""}${c.situacao ? ` <small>· ${esc(c.situacao)}${c.motivo ? ": " + esc(c.motivo) : ""}</small>` : ""}</button>`
        : `<button type="button" data-fesug="${i}">${this.idTag(c.id)} ${esc(c.name)}${c.cpf || c.cnpj ? " - " + esc(fmt(c.cpf || c.cnpj)) : ""}</button>`).join("")}</div>${msg}`;
    },
    pintarSug() { const b = document.getElementById("fe-sugbox"); if (b) b.innerHTML = this.sugHtml(); },
    filtrarBase() {
      const F = this.form; if (!F || F.cli) return;
      clearTimeout(this._tbase);
      // 22/12/2026: depois do Buscar (Sienge + CV), o filtro automático não apaga o resultado até o texto mudar.
      if (F.buscou != null && F.buscou === String(F.q || "").trim()) return;
      const q = String(F.q || "").trim();
      this.erroForm("");
      if (!q) { F.sug = []; F.sugMsg = ""; return this.pintarSug(); }
      const C = window.GlobalCustomerCache || {};
      const base = Array.isArray(C.data) ? C.data : [];
      if (!base.length && C.status !== "loading" && C.status !== "error" && typeof window.startCustomerBackgroundSync === "function") window.startCustomerBackgroundSync(false, true);
      const nrm = (x) => String(x || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      const dig = so(q), soNum = /^[\d.\-\/\s]+$/.test(q);
      let L;
      if (soNum) L = base.filter((c) => String(c.id) === dig || (dig.length >= 4 && so(c.cpf || c.cnpj || c.cpfCnpj).startsWith(dig)));
      else { const ts = nrm(q).split(/\s+/).filter(Boolean); L = base.filter((c) => { const n = nrm(c.name); return ts.every((t) => n.includes(t)); }); }
      L.sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
      F.sug = L.slice(0, 50).map((c) => ({ id: c.id, name: c.name, cpf: c.cpf || c.cpfCnpj || "", cnpj: c.cnpj || "" }));
      const carregando = C.status === "loading" || (!base.length && C.status !== "error");
      const tot = C.totalCount || 0, lidos = C.loadedCount || base.length;
      F.sugMsg = carregando ? `Varrendo a base de clientes… ${lidos ? lidos.toLocaleString("pt-BR") + (tot ? " de " + tot.toLocaleString("pt-BR") : "") : ""}`.trim()
        : C.status === "error" && !base.length ? "Não foi possível carregar a base de clientes. Use o botão Buscar."
        : !L.length ? "Nenhum cliente do Sienge com esse nome. Lead do CV: clique em Buscar com o nº do lead, o e-mail ou o telefone (o CV não busca por nome)."
        : (L.length > 50 ? `Mostrando 50 de ${L.length.toLocaleString("pt-BR")}. Digite mais para refinar. ` : "") + "Lista do Sienge. Lead do CV: Buscar com o nº do lead, o e-mail ou o telefone.";
      this.pintarSug();
      // Base ainda carregando: refaz a busca até terminar (os nomes vão aparecendo).
      if (carregando) this._tbase = setTimeout(() => this.filtrarBase(), 1000);
    },
    erroForm(t) { const e = document.getElementById("fe-erro"); if (e) { e.hidden = !t; e.textContent = t || ""; } },
    async buscarCliente(t) {
      const F = this.form; if (!F) return;
      const d = so(t);
      if (d.length < 11 && String(t || "").replace(/[\s#]+/g, "").length < 3 && !/^#?\d+$/.test(String(t || "").trim())) return this.erroForm("Digite o CPF/CNPJ, o código, o número do lead do CV ou pelo menos 3 letras do nome.");
      // 22/12/2026 (Stefany): busca no Sienge e nos leads do CV ao mesmo tempo (quem ainda não é cliente só está no CV).
      const termo = String(t || "").trim();
      clearTimeout(this._tq); clearTimeout(this._tbase); F.q = termo; F.buscou = termo;
      // celular com DDD também tem 11 dígitos, como o CPF: nesse caso procura o CPF no Sienge e o telefone no CV.
      const leadsP = d.length === 14 ? Promise.resolve([]) : fetch("/api/sdr-cliente?acao=buscar-lead&q=" + encodeURIComponent(termo))
        .then((r) => r.ok ? r.json() : { itens: [] }).then((j) => (j && j.itens) || []).catch(() => []);
      this.erroForm(""); F.sugMsg = "Buscando no Sienge e no CV…"; this.pintarSug();
      if (/^#\d+$/.test(termo)) {
        const leads = await leadsP;
        F.sugMsg = "";
        if (!leads.length) { this.pintarSug(); return this.erroForm("Nenhum lead do CV com esse número."); }
        if (leads.length === 1) return this.escolherCliente(Object.assign({ lead: true }, leads[0]));
        F.sug = leads.map((l) => Object.assign({ lead: true }, l)); return this.pintarSug();
      }
      try {
        let q = window.sb.from("sienge_customers").select("id, name, cpf, cnpj");
        if (d.length === 11 || d.length === 14) q = q.or(`cpf.eq.${d},cnpj.eq.${d}`);
        else if (/^\d{1,9}$/.test(String(t).trim())) q = q.eq("id", Number(String(t).trim()));
        else q = q.ilike("name", "%" + String(t).replace(/[%_,()]/g, " ").trim().replace(/\s+/g, "%") + "%").order("name").limit(12);
        const [r, leads] = await Promise.all([q, leadsP]); if (r.error) throw r.error;
        const L = (r.data || []).slice(0, 12).concat(leads.map((l) => Object.assign({ lead: true }, l)));
        F.sugMsg = "";
        const porNome = !/^\d+$/.test(termo.replace(/[\s().+-]/g, "")) && termo.indexOf("@") < 0;
        if (!L.length) { this.pintarSug(); return this.erroForm(porNome ? "Nenhum cliente no Sienge com esse nome. Lead do CV: busque pelo número (#nº do lead), e-mail ou telefone (o CV não busca por nome)." : "Nenhum cliente no Sienge nem lead no CV."); }
        if (porNome) F.sugMsg = "Não achou? Lead do CV se busca pelo número (#nº do lead), e-mail ou telefone.";
        if (L.length === 1) return this.escolherCliente(L[0]);
        F.sug = L; this.pintarSug();
      } catch (e) { F.sugMsg = ""; this.pintarSug(); this.erroForm("Não foi possível buscar: " + ((e && e.message) || e)); }
    },
    async escolherCliente(c) {
      const F = this.form; if (!F || !c) return;
      if (c.lead) {
        // Lead do CV: entra na fila com o código "CV-<número do lead>" e o contato do CV na observação.
        const contato = [c.telefone ? "Tel. " + c.telefone : "", c.email || ""].filter(Boolean).join(" · ");
        F.cli = { id: "CV-" + c.idlead, name: String(c.nome || "").toUpperCase(), doc: "", cidade: String(c.cidade || "").toUpperCase(), uf: String(c.uf || "").toUpperCase(), lead: true };
        if (contato && !String(F.obs || "").includes(contato)) F.obs = ("Lead CV #" + c.idlead + " · " + contato + (F.obs ? "\n" + F.obs : "")).slice(0, 500);
        F.sug = []; F.sugMsg = ""; F.q = "";
        return this.pintarForm();
      }
      let cidade = "", uf = "";
      try {
        const r = await window.sb.from("sienge_customers").select("cidade:addresses->0->>city, uf:addresses->0->>state").eq("id", c.id).maybeSingle();
        if (r && r.data) { cidade = String(r.data.cidade || "").trim(); uf = String(r.data.uf || "").trim().toUpperCase(); }
      } catch (e) {}
      F.cli = { id: String(c.id), name: String(c.name || "").toUpperCase(), doc: c.cpf || c.cnpj || "", cidade: cidade.toUpperCase(), uf };
      F.sug = []; F.sugMsg = ""; F.q = "";
      this.pintarForm();
    },
    async salvar() {
      const F = this.form; if (!F) return;
      if (!F.cli) return this.erroForm("Escolha o cliente.");
      const raio = F.raio === "" ? null : Math.round(Number(F.raio));
      if (raio != null && !(raio >= 1 && raio <= 500)) return this.erroForm("O raio vai de 1 a 500 km.");
      if (!F.emps.length && !raio) return this.erroForm("Escolha pelo menos um empreendimento ou informe o raio.");
      if (raio && !F.cli.cidade) return this.erroForm(/^CV-/.test(String(F.cli.id)) ? "O lead não tem cidade no CV: escolha empreendimentos em vez do raio." : "O cliente não tem cidade no cadastro do Sienge: escolha empreendimentos em vez do raio.");
      if (F.ate && F.ate < F.pedido_em) return this.erroForm("“Interesse até” não pode ser antes do pedido.");
      if (!F.id && this.fila.some((f) => f.status === "ativo" && String(f.cliente_id) === F.cli.id)) return this.erroForm("Esse cliente já está na fila. Use Editar na linha dele.");
      const u = usuario();
      const linha = { cliente_id: F.cli.id, cliente_nome: F.cli.name, cliente_doc: F.cli.doc || null, cidade: F.cli.cidade || null, uf: F.cli.uf || null,
        pedido_em: F.pedido_em, ate: F.ate || null, empreendimentos: F.emps, raio_km: raio, obs: String(F.obs || "").trim() || null };
      const bt = document.querySelector("#fe-form [data-fesalva]"); if (bt) { bt.disabled = true; bt.textContent = "Salvando…"; }
      try {
        if (raio) await garantirCidade(F.cli.cidade, F.cli.uf);
        const r = F.id
          ? await window.sb.from("sdr_fila_espera").update(Object.assign(linha, { atualizado_em: new Date().toISOString() })).eq("id", F.id)
          : await window.sb.from("sdr_fila_espera").insert(Object.assign(linha, { criado_por: u.email || u.nome }));
        if (r.error) throw r.error;
        this.fecharForm();
        toast(F.id ? "Fila atualizada." : "Cliente incluído na fila de espera.", "success");
        _geo = null;
        this.carregar();
      } catch (e) {
        if (bt) { bt.disabled = false; bt.textContent = F.id ? "Salvar" : "Incluir na fila"; }
        this.erroForm("Não foi possível salvar: " + ((e && e.message) || e));
      }
    }
  };

  /* ---------- pop-up do aviso ---------- */
  const Popup = {
    ID: "sdr-fila",
    adiados: new Set(),
    _t: null,
    async verificar() {
      if (!window.sb || !temPerm()) return;
      if (typeof window.PopupAtivo === "function" && window.PopupAtivo(this.ID) === false) return;
      if (document.getElementById("fe-aviso") || document.getElementById("fe-form")) return;
      let r;
      try { r = await window.sb.from("sdr_fila_alertas").select("*, fila:sdr_fila_espera(id, cliente_id, cliente_nome, cidade, uf, criado_por, status, empreendimentos, raio_km, obs)").in("status", ["pendente", "visto"]).order("criado_em").limit(200); }
      catch (e) { return; }
      if (!r || r.error) return;
      const eu = usuario().email;
      const corte = Date.now() - DIAS_TODOS * 864e5;
      const lista = (r.data || []).filter((a) => {
        if (!a.fila || a.fila.status !== "ativo" || this.adiados.has(a.id)) return false;
        const dono = String(a.fila.criado_por || "").toLowerCase();
        if (dono && dono === eu) return true;
        // Depois de 7 dias sem o dono ver, vai para todos do SDR.
        return new Date(a.criado_em).getTime() <= corte && String(a.visto_por || "").toLowerCase() !== dono;
      });
      if (lista.length) this.abrir(lista, false);
    },
    async abrir(lista, daTela) {
      css();
      if (!lista || !lista.length) return;
      const u = usuario();
      // Marca como visto (quem e quando) o que estava pendente.
      const pend = lista.filter((a) => a.status === "pendente").map((a) => a.id);
      if (pend.length) {
        const agora = new Date().toISOString();
        try { await window.sb.from("sdr_fila_alertas").update({ status: "visto", visto_por: u.email || u.nome, visto_em: agora }).in("id", pend); } catch (e) {}
        lista.forEach((a) => { if (a.status === "pendente") { a.status = "visto"; a.visto_por = u.email; a.visto_em = agora; } });
      }
      // Telefones dos clientes.
      const ids = Array.from(new Set(lista.map((a) => a.fila && a.fila.cliente_id).filter(Boolean)));
      const fones = {};
      try {
        const r = await window.sb.from("sienge_customers").select("id, phones").in("id", ids.map(Number).filter((n) => !isNaN(n)));
        ((r && r.data) || []).forEach((c) => { fones[String(c.id)] = c.phones; });
      } catch (e) {}
      this.lista = lista; this.fones = fones; this.daTela = !!daTela;
      this.pintar();
    },
    pintar() {
      const lista = this.lista || [];
      let ov = document.getElementById("fe-aviso");
      if (!lista.length) { if (ov) ov.remove(); return; }
      if (!ov) { ov = document.createElement("div"); ov.id = "fe-aviso"; ov.className = "fe-ov"; document.body.appendChild(ov); }
      const eu = usuario().email;
      const corpo = lista.map((a) => {
        const f = a.fila || {};
        const dono = String(f.criado_por || "").toLowerCase();
        const outro = dono && dono !== eu;
        const fo = fonesHtml(this.fones[String(f.cliente_id)]);
        return `<div class="fe-al">
          <div class="fe-al-top"><strong>${esc(f.cliente_nome || "")} <span style="color:#64748b;font-weight:400">· ${this.idTag(f.cliente_id)}${f.cidade ? " · " + esc(f.cidade) : ""}</span></strong>
            ${outro ? `<span class="fe-al-tag">da fila de ${esc(dono.split("@")[0])} · sem retorno há mais de ${DIAS_TODOS} dias</span>` : ""}</div>
          <div><span class="fe-al-lote">🏡 ${esc(a.empreendimento || a.enterprise_id || "")} · lote ${esc(a.lote || a.unidade)}${a.km != null ? " · " + esc(String(a.km).replace(".", ",")) + " km da cidade do cliente" : ""}</span></div>
          <div class="fe-al-info">Voltou ao estoque em ${esc(dataBr(a.criado_em))}${fo ? " · " + fo : ""}${f.obs ? " · Obs.: " + esc(f.obs) : ""}</div>
          <div class="fe-al-btns">
            <button type="button" class="is-ok" data-fed="contatado" data-feid="${esc(a.id)}">Contatado</button>
            <button type="button" class="is-no" data-fed="descartado" data-feid="${esc(a.id)}">Não serve</button>
            <button type="button" data-fediag="${esc(f.cliente_id)}" data-fenm="${esc(f.cliente_nome || "")}">Ver diagnóstico</button>
          </div></div>`;
      }).join("");
      ov.innerHTML = `<div class="fe-pop" role="dialog" aria-modal="true">
        <div class="fe-pop-cab"><div><strong>🔔 Lote disponível para cliente da fila de espera</strong><p>${lista.length} aviso${lista.length > 1 ? "s" : ""}. Fale com o cliente e registre o resultado.</p></div>
          <button type="button" class="btn btn-fechar" data-fedep>Fechar</button></div>
        <div class="fe-pop-corpo">${corpo}</div>
        <div class="fe-pop-rod"><button type="button" class="btn btn-outline" data-fedep>Decidir depois</button></div>
      </div>`;
      ov.onclick = async (ev) => {
        const t = ev.target.closest("button"); if (!t) return;
        if (t.hasAttribute("data-fedep")) { if (!this.daTela) lista.forEach((a) => this.adiados.add(a.id)); ov.remove(); return; }
        if (t.dataset.fediag) {
          if (window.BlackListApp && typeof window.BlackListApp.abrirPopup === "function") window.BlackListApp.abrirPopup({ id: t.dataset.fediag, name: t.dataset.fenm });
          else toast("A Black list ainda não carregou.", "warning");
          return;
        }
        if (t.dataset.fed) {
          const u = usuario();
          t.disabled = true;
          const r = await window.sb.from("sdr_fila_alertas").update({ status: t.dataset.fed, decidido_por: u.email || u.nome, decidido_em: new Date().toISOString() }).eq("id", t.dataset.feid);
          if (r.error) { t.disabled = false; return toast("Não foi possível salvar: " + r.error.message, "error"); }
          this.lista = lista.filter((a) => a.id !== t.dataset.feid);
          this.pintar();
          if (document.getElementById(ROOT) && document.getElementById(ROOT).offsetParent) App.carregar();
        }
      };
    },
    iniciar() {
      if (this._iniciado) return; this._iniciado = true;
      let n = 0;
      const tentar = () => {
        n++;
        if (!(window.AppState && AppState.currentUser && window.sb)) { if (n < 30) setTimeout(tentar, 1000); return; }
        this.verificar();
        this._t = setInterval(() => this.verificar(), 15 * 60 * 1000);
      };
      setTimeout(tentar, 4000);
    }
  };

  window.SdrFilaApp = App;
  window.SdrFilaPopup = Popup;
  window.PopupPrevias = window.PopupPrevias || {};
  window.PopupPrevias["sdr-fila"] = function () {
    Popup.lista = [{ id: "previa", status: "visto", criado_em: new Date().toISOString(), empreendimento: "13200 - CERQUEIRA CÉSAR - NOVO HORIZONTE", lote: "N-355", km: 12.4,
      fila: { cliente_id: "0", cliente_nome: "CLIENTE EXEMPLO", cidade: "AVARÉ", criado_por: usuario().email, status: "ativo", obs: "quer esquina" } }];
    Popup.fones = {}; Popup.daTela = true; css(); Popup.pintar();
    const ov = document.getElementById("fe-aviso"); if (ov) ov.onclick = (e) => { if (e.target.closest("button")) ov.remove(); };
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => Popup.iniciar()); else Popup.iniciar();
})();
document.addEventListener("tabChanged", (e) => { if (e.detail === "sdr-fila" && window.SdrFilaApp) window.SdrFilaApp.init(); });
