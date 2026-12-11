/* Home de quem não tem uma Home específica (11/12/2026).
   Saudação, atalhos para as telas que a pessoa mais usa (contados neste navegador) e um resumo curto de lotes
   vendidos, distratados e o saldo do dia, da semana (desde segunda) e do mês. */
(function () {
  "use strict";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const PADRAO = [
    ["relacionamento_gestao", "Buscar Cliente"],
    ["dashboard-comercial", "Dashboard Comercial"],
    ["estoque-comercial", "Posição de estoque"],
    ["dashboard", "Fila de Cobrança"],
    ["contas-pagar", "Contas a Pagar"],
    ["upload-mapa", "Projeto Urbanístico"]
  ];
  const usuario = () => (typeof window.crmUsuarioEfetivo === "function" && window.crmUsuarioEfetivo()) || (window.AppState && AppState.currentUser) || {};
  const chaveUso = () => "crm_home_uso_" + String(usuario().email || "anon").toLowerCase();
  const lerUso = () => { try { return JSON.parse(localStorage.getItem(chaveUso()) || "{}") || {}; } catch (e) { return {}; } };

  function registrar(tabId, titulo) {
    if (!tabId || tabId === "construcao-home") return;
    try {
      const u = lerUso();
      const it = u[tabId] || { n: 0 };
      it.n = (it.n || 0) + 1;
      it.t = Date.now();
      if (titulo) it.titulo = String(titulo).slice(0, 60);
      u[tabId] = it;
      localStorage.setItem(chaveUso(), JSON.stringify(u));
    } catch (e) {}
  }

  // Conta as telas abertas sem mexer no switchTab: envolve a função global uma vez.
  function instalarContador() {
    if (window._homeGeralContador || typeof window.switchTab !== "function") return !!window._homeGeralContador;
    const orig = window.switchTab;
    window.switchTab = function (tabId, titulo) {
      try { registrar(tabId, titulo); } catch (e) {}
      return orig.apply(this, arguments);
    };
    window._homeGeralContador = true;
    return true;
  }
  let tent = 0;
  (function esperar() { if (!instalarContador() && tent++ < 40) setTimeout(esperar, 500); })();

  // Item de menu permitido para a pessoa (applyMenuPermissions esconde com display:none).
  function itemMenu(tabId) {
    const li = document.querySelector('li[data-tab="' + tabId + '"]');
    if (!li || li.style.display === "none") return null;
    let g = li.parentElement;
    while (g && g !== document.body) { if (g.style && g.style.display === "none" && g.classList.contains("nav-group")) return null; g = g.parentElement; }
    const a = li.querySelector("a");
    return { tabId, titulo: (a && a.textContent || "").trim() };
  }

  function atalhos() {
    const uso = lerUso();
    const lista = [];
    Object.keys(uso).sort((a, b) => (uso[b].n || 0) - (uso[a].n || 0) || (uso[b].t || 0) - (uso[a].t || 0)).forEach((id) => {
      if (lista.length >= 6) return;
      const it = itemMenu(id);
      if (it) lista.push(Object.assign(it, { titulo: it.titulo || uso[id].titulo || id }));
    });
    PADRAO.forEach(([id, t]) => {
      if (lista.length >= 6 || lista.some((x) => x.tabId === id)) return;
      const it = itemMenu(id);
      if (it) lista.push({ tabId: id, titulo: it.titulo || t });
    });
    return lista;
  }

  /* ---------- Números de vendas ---------- */
  const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const lotes = (c) => Math.max(1, Array.isArray(c && c.salesContractUnits) ? c.salesContractUnits.length : 1);

  function contar(meses, live, hoje) {
    const d = new Date(hoje + "T12:00:00");
    const seg = new Date(d); seg.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const iniSemana = iso(seg), iniMes = hoje.slice(0, 8) + "01";
    const C = window.ComercialApp || {};
    const diaV = (c) => (typeof C.diaDaVenda === "function" ? C.diaDaVenda(c) : String((c && (c.contractDate || c.issueDate)) || "").slice(0, 10));
    const diaD = (c) => (typeof C.diaDoDistrato === "function" ? C.diaDoDistrato(c) : String((c && c.cancellationDate) || "").slice(0, 10));
    const vendas = new Map(), distratos = new Map();
    (meses || []).forEach((m) => {
      (m.vendas || []).forEach((c) => { if (c && c.id != null) vendas.set(String(c.id), c); });
      (m.distratos || []).forEach((c) => { if (c && c.id != null) distratos.set(String(c.id), c); });
    });
    if (live) {
      (live.vendas || []).forEach((c) => { if (c && c.id != null) vendas.set(String(c.id), c); });
      (live.distratos || []).forEach((c) => { if (c && c.id != null) distratos.set(String(c.id), c); });
    }
    const r = { dia: { v: 0, d: 0 }, semana: { v: 0, d: 0 }, mes: { v: 0, d: 0 } };
    const somar = (dt, k, n) => {
      if (!dt || dt > hoje) return;
      if (dt === hoje) r.dia[k] += n;
      if (dt >= iniSemana) r.semana[k] += n;
      if (dt >= iniMes) r.mes[k] += n;
    };
    vendas.forEach((c) => somar(diaV(c), "v", lotes(c)));
    distratos.forEach((c) => somar(diaD(c), "d", lotes(c)));
    return r;
  }

  async function lerMeses(hoje) {
    const ano = Number(hoje.slice(0, 4)), mes = Number(hoje.slice(5, 7));
    const ant = mes === 1 ? { a: ano - 1, m: 12 } : { a: ano, m: mes - 1 };
    if (!window.sb) return [];
    const ids = [ano + "-" + String(mes).padStart(2, "0"), ant.a + "-" + String(ant.m).padStart(2, "0")];
    const { data, error } = await window.sb.from("comercial_batimento").select("id,vendas,distratos").in("id", ids);
    if (error) throw error;
    return data || [];
  }

  const HomeGeral = {
    registrar,
    contar,
    atalhos,
    saudacao() {
      const h = new Date().getHours();
      const nome = String(usuario().name || usuario().nome || "").trim().split(/\s+/)[0] || "";
      return (h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite") + (nome ? ", " + nome : "") + "!";
    },

    render() {
      const box = document.getElementById("home-geral");
      if (!box) return;
      const hoje = iso(new Date());
      let dataTxt = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" });
      dataTxt = dataTxt.charAt(0).toUpperCase() + dataTxt.slice(1);
      const links = atalhos();
      box.innerHTML = `
        <div class="hg-topo">
          <img src="assets/integra/arvore.png" alt="" class="hg-arvore">
          <div><h2>${esc(this.saudacao())}</h2><p>${esc(dataTxt)}</p></div>
        </div>
        ${links.length ? `<div class="hg-sec"><h3>Atalhos</h3><div class="hg-links">${links.map((l) => `<button type="button" class="hg-link" data-tab="${esc(l.tabId)}">${esc(l.titulo)}</button>`).join("")}</div></div>` : ""}
        <div class="hg-sec"><h3>Lotes</h3><div class="hg-kpis" id="hg-kpis"><p class="hg-mu">Carregando vendas…</p></div></div>
        <p class="hg-slogan">Inteligência - Integração - Agilidade</p>`;
      box.querySelectorAll(".hg-link").forEach((b) => {
        b.onclick = () => { const id = b.getAttribute("data-tab"); if (typeof window.switchTab === "function") window.switchTab(id, b.textContent.trim()); };
      });
      this.numeros(hoje).catch((e) => {
        console.warn("[home] vendas:", e);
        const k = document.getElementById("hg-kpis");
        if (k) k.innerHTML = `<p class="hg-mu">Não foi possível ler as vendas agora.</p>`;
      });
    },

    async numeros(hoje) {
      const meses = await lerMeses(hoje);
      let r = contar(meses, null, hoje);
      this.pintar(r, false);
      const C = window.ComercialApp;
      if (C && typeof C.buscarDia === "function") {
        try {
          const live = await C.buscarDia(hoje);
          r = contar(meses, live, hoje);
          this.pintar(r, true);
        } catch (e) { /* fica com o batimento */ }
      }
    },

    pintar(r, aoVivo) {
      const k = document.getElementById("hg-kpis");
      if (!k) return;
      const col = (rot, x) => {
        const s = x.v - x.d;
        return `<div class="hg-k"><span class="hg-k-rot">${rot}</span>
          <div class="hg-k-l"><span>Vendidos</span><b class="v">${x.v}</b></div>
          <div class="hg-k-l"><span>Distratos</span><b class="d">${x.d}</b></div>
          <div class="hg-k-l hg-k-s"><span>Saldo</span><b class="${s < 0 ? "d" : "v"}">${s > 0 ? "+" : ""}${s}</b></div></div>`;
      };
      k.innerHTML = col("Hoje", r.dia) + col("Semana", r.semana) + col("Mês", r.mes) +
        `<p class="hg-mu hg-fonte">${aoVivo ? "Hoje ao vivo do Sienge" : "Até o último batimento"} · data do contrato e do distrato</p>`;
    }
  };
  window.HomeGeral = HomeGeral;
})();
