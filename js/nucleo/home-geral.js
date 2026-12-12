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
  const MAX_ATALHOS = 5;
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
    const ic = a && a.querySelector("svg, i");
    return { tabId, titulo: (a && a.textContent || "").trim(), icone: ic ? ic.outerHTML : "" };
  }

  function atalhos() {
    const uso = lerUso();
    const lista = [];
    Object.keys(uso).sort((a, b) => (uso[b].n || 0) - (uso[a].n || 0) || (uso[b].t || 0) - (uso[a].t || 0)).forEach((id) => {
      if (lista.length >= MAX_ATALHOS) return;
      const it = itemMenu(id);
      if (it) lista.push(Object.assign(it, { titulo: it.titulo || uso[id].titulo || id, n: uso[id].n || 0 }));
    });
    PADRAO.forEach(([id, t]) => {
      if (lista.length >= MAX_ATALHOS || lista.some((x) => x.tabId === id)) return;
      const it = itemMenu(id);
      if (it) lista.push({ tabId: id, titulo: it.titulo || t, icone: it.icone, n: 0 });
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
    const r = { dia: { v: 0, d: 0 }, semana: { v: 0, d: 0 }, mes: { v: 0, d: 0 }, serie: [] };
    const nDias = Number(hoje.slice(8, 10));
    for (let i = 1; i <= nDias; i++) r.serie.push({ dia: i, v: 0, d: 0 });
    const somar = (dt, k, n) => {
      if (!dt || dt > hoje) return;
      if (dt === hoje) r.dia[k] += n;
      if (dt >= iniSemana) r.semana[k] += n;
      if (dt >= iniMes) { r.mes[k] += n; const p = r.serie[Number(dt.slice(8, 10)) - 1]; if (p) p[k] += n; }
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

  /* ---------- Previsão do tempo (Open-Meteo, sem chave; a localização fica só no navegador) ---------- */
  const PADRAO_LOCAL = { lat: -22.8858, lon: -48.445, cidade: "Botucatu", aprox: true };
  const CLIMA = (c) => {
    if (c === 0) return ["☀️", "Céu limpo"];
    if (c === 1 || c === 2) return ["🌤️", "Poucas nuvens"];
    if (c === 3) return ["☁️", "Nublado"];
    if (c === 45 || c === 48) return ["🌫️", "Neblina"];
    if (c >= 51 && c <= 57) return ["🌦️", "Garoa"];
    if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) return ["🌧️", "Chuva"];
    if ((c >= 71 && c <= 77) || c === 85 || c === 86) return ["🌨️", "Neve"];
    if (c >= 95) return ["⛈️", "Tempestade"];
    return ["🌡️", ""];
  };
  const Tempo = {
    CACHE: "crm_home_tempo_v1",
    posicao() {
      return new Promise((ok) => {
        if (!navigator.geolocation) return ok(null);
        let feito = false;
        const fim = (v) => { if (!feito) { feito = true; ok(v); } };
        setTimeout(() => fim(null), 9000);
        try {
          navigator.geolocation.getCurrentPosition(
            (p) => fim({ lat: +p.coords.latitude.toFixed(3), lon: +p.coords.longitude.toFixed(3) }),
            () => fim(null), { maximumAge: 30 * 60e3, timeout: 8000 });
        } catch (e) { fim(null); }
      });
    },
    async cidade(lat, lon) {
      try {
        const r = await fetch("https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=" + lat + "&longitude=" + lon + "&localityLanguage=pt");
        const j = await r.json();
        return String(j.city || j.locality || "").trim();
      } catch (e) { return ""; }
    },
    async carregar(pedir) {
      const box = document.getElementById("hg-tempo");
      if (!box) return;
      try {
        const c = JSON.parse(localStorage.getItem(this.CACHE) || "null");
        if (!pedir && c && Date.now() - c.em < 3600e3 && c.dados) { this.pintar(c); return; }
      } catch (e) {}
      try {
        const pos = await this.posicao();
        const loc = pos ? Object.assign({ aprox: false }, pos) : Object.assign({}, PADRAO_LOCAL);
        const url = "https://api.open-meteo.com/v1/forecast?latitude=" + loc.lat + "&longitude=" + loc.lon +
          "&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=8";
        const [r, nome] = await Promise.all([fetch(url), pos ? this.cidade(loc.lat, loc.lon) : Promise.resolve(loc.cidade)]);
        if (!r.ok) throw new Error("HTTP " + r.status);
        const dados = await r.json();
        const c = { em: Date.now(), cidade: nome || "Sua localização", aprox: loc.aprox, dados };
        try { localStorage.setItem(this.CACHE, JSON.stringify(c)); } catch (e) {}
        this.pintar(c);
      } catch (e) {
        console.warn("[home] tempo:", e);
        box.innerHTML = `<p class="hg-mu">Não foi possível carregar a previsão agora.</p>`;
      }
    },
    pintar(c) {
      const box = document.getElementById("hg-tempo");
      if (!box || !c || !c.dados || !c.dados.daily) return;
      const d = c.dados.daily, cur = c.dados.current || {};
      const [icAgora, txtAgora] = CLIMA(cur.weather_code);
      const nomeDia = (iso, i) => i === 0 ? "Hoje" : i === 1 ? "Amanhã" : new Date(iso + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
      const minS = Math.min(...d.temperature_2m_min.slice(0, 8)), maxS = Math.max(...d.temperature_2m_max.slice(0, 8));
      const faixa = (mn, mx) => { const t = Math.max(1, maxS - minS); return `<span class="hg-t-faixa"><i style="left:${((mn - minS) / t * 100).toFixed(0)}%;width:${Math.max(6, (mx - mn) / t * 100).toFixed(0)}%"></i></span>`; };
      const dias = (d.time || []).slice(0, 8).map((t, i) => {
        const [ic, txt] = CLIMA(d.weather_code[i]);
        const chuva = d.precipitation_probability_max && d.precipitation_probability_max[i];
        return `<div class="hg-t-dia${i === 0 ? " hoje" : ""}" title="${esc(txt)}"><span class="hg-t-nome">${esc(nomeDia(t, i))}</span><span class="hg-t-ic">${ic}</span>
          <span class="hg-t-mm"><small>${Math.round(d.temperature_2m_min[i])}°</small>${faixa(d.temperature_2m_min[i], d.temperature_2m_max[i])}<b>${Math.round(d.temperature_2m_max[i])}°</b></span>
          <span class="hg-t-chuva${chuva >= 50 ? " alta" : ""}">💧 ${chuva == null ? "–" : chuva + "%"}</span></div>`;
      }).join("");
      box.innerHTML = `<div class="hg-t-agora"><span class="hg-t-ic-g">${icAgora}</span>
          <div><b class="hg-t-temp">${cur.temperature_2m == null ? "–" : Math.round(cur.temperature_2m) + "°"}</b><span>${esc(txtAgora)}</span></div>
          <div class="hg-t-local"><b>${esc(c.cidade)}</b>${c.aprox ? `<small>Local aproximado · <a href="#" class="hg-t-permitir">usar minha localização</a></small>` : `<small>Sua localização</small>`}</div></div>
        <div class="hg-t-dias">${dias}</div>`;
      const a = box.querySelector(".hg-t-permitir");
      if (a) a.onclick = (e) => { e.preventDefault(); box.innerHTML = `<p class="hg-mu">Buscando sua localização…</p>`; this.carregar(true); };
    }
  };

  /* ---------- Lotes em estoque (13/12/2026): disponíveis por empreendimento, os 5 maiores e "Outros" ----------
     Mesma regra do app (vistoria-app/estoque.js): "D" no Sienge sem contrato ativo, sem as unidades de área bruta. */
  const Estoque = {
    CACHE: "crm_home_estoque_v1",
    async carregar() {
      const box = document.getElementById("hg-est");
      if (!box) return;
      try { const c = JSON.parse(sessionStorage.getItem(this.CACHE) || "null"); if (c && Date.now() - c.em < 30 * 60e3) { this.pintar(c); return; } } catch (e) {}
      if (!window.sb) await new Promise((ok) => { window.addEventListener("supabase-pronto", ok, { once: true }); setTimeout(ok, 8000); });
      if (!window.sb) throw new Error("sem conexão com o banco");
      const linhas = [];
      for (let de = 0; de < 30000; de += 1000) {
        const r = await window.sb.from("estoque_comercial").select("enterprise_name, enterprise_id, area, rel_fin, quitado, date").eq("commercial_stock", "D").order("id").range(de, de + 999);
        if (r.error) throw r.error;
        linhas.push(...(r.data || []));
        if (!r.data || r.data.length < 1000) break;
      }
      const por = {};
      let data = "";
      linhas.forEach((l) => {
        const rel = String(l.rel_fin || "").toLowerCase();
        if (l.quitado === true || rel === "quitado" || rel === "adimplente" || rel === "inadimplente") return;
        if ((Number(l.area) || 0) >= 20000) return;
        const n = String(l.enterprise_name || l.enterprise_id || "N/D").replace(/\s+/g, " ").trim();
        por[n] = (por[n] || 0) + 1;
        if (l.date && l.date > data) data = l.date;
      });
      const c = { em: Date.now(), por, data };
      try { sessionStorage.setItem(this.CACHE, JSON.stringify(c)); } catch (e) {}
      this.pintar(c);
    },
    pintar(c) {
      const box = document.getElementById("hg-est");
      if (!box) return;
      const lista = Object.entries(c.por || {}).sort((a, b) => b[1] - a[1]);
      const total = lista.reduce((t, x) => t + x[1], 0);
      if (!total) { box.innerHTML = `<p class="hg-mu">Nenhum lote disponível no estoque.</p>`; return; }
      const top = lista.slice(0, 5), outros = lista.slice(5);
      if (outros.length) top.push(["Outros (" + outros.length + " empreendimentos)", outros.reduce((t, x) => t + x[1], 0), true]);
      const max = Math.max(...top.map((x) => x[1]));
      const titulo = (t) => String(t).toLowerCase().split(" ").map((w, i) => /^(i|ii|iii|iv|v|vi|vii|viii|ix|x)$/.test(w) ? w.toUpperCase() : (i && /^(de|do|da|dos|das|e)$/.test(w)) ? w : w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
      const curto = (n) => titulo(n.replace(/^[A-ZÀ-Ú ]+ - /, ""));
      const cidade = (n) => (/^([A-ZÀ-Ú ]+) - /.exec(n) || [])[1] || "";
      const fmt = (n) => n.toLocaleString("pt-BR");
      const quando = c.data ? new Date(String(c.data).slice(0, 10) + "T12:00:00").toLocaleDateString("pt-BR") : "";
      box.innerHTML = `<div class="hg-est-topo"><b>${fmt(total)}</b><span>lotes disponíveis<small>${lista.length} empreendimentos</small></span></div>
        <div class="hg-est-lista">${top.map(([n, v, o]) => `<div class="hg-est-l${o ? " outros" : ""}" title="${esc(n)}: ${fmt(v)} lotes (${Math.round(v / total * 100)}%)">
          <span class="hg-est-n"><b>${esc(o ? n : curto(n))}</b>${!o && cidade(n) ? `<small>${esc(titulo(cidade(n)))}</small>` : ""}</span>
          <span class="hg-est-b"><i style="width:${Math.max(3, v / max * 100).toFixed(0)}%"></i></span>
          <span class="hg-est-v">${fmt(v)}<small>${Math.round(v / total * 100)}%</small></span></div>`).join("")}</div>
        <div class="hg-est-pe"><span>${quando ? "Posição do Sienge em " + quando : ""}</span><a href="#" class="hg-est-ver">Ver estoque →</a></div>`;
      const a = box.querySelector(".hg-est-ver");
      if (a) a.onclick = (e) => { e.preventDefault(); if (typeof window.switchTab === "function") window.switchTab("estoque-comercial", "Posição de estoque"); };
    }
  };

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
      if (this._graf) { try { this._graf.destroy(); } catch (e) {} this._graf = null; }
      box.innerHTML = `
        <div class="hg-faixa">
          <div class="hg-topo">
            <img src="assets/integra/arvore.png" alt="" class="hg-arvore">
            <div><h2>${esc(this.saudacao())}</h2><p>${esc(dataTxt)}</p></div>
          </div>
          ${links.length ? `<div class="hg-sec hg-sec-atalhos"><h3>Atalhos</h3><div class="hg-links">${links.map((l) => `<button type="button" class="hg-link" data-tab="${esc(l.tabId)}" title="${l.n ? l.n + " acesso" + (l.n > 1 ? "s" : "") : "Sugestão"}"><span class="hg-link-ic">${l.icone || ""}</span><span class="hg-link-t">${esc(l.titulo)}</span></button>`).join("")}</div></div>` : ""}
        </div>
        <div class="hg-grade">
          <div class="hg-principal">
            <div class="hg-sec"><h3>Lotes</h3><div class="hg-kpis" id="hg-kpis"><p class="hg-mu">Carregando vendas…</p></div>
              <div class="hg-graf" id="hg-graf" hidden><div class="hg-graf-topo"><b>Vendas e distratos no mês</b><span class="hg-leg"><i class="v"></i>Vendidos <i class="d"></i>Distratos <i class="s"></i>Saldo acumulado</span></div><div class="hg-graf-area"><canvas id="hg-graf-c"></canvas></div></div></div>
          </div>
          <aside class="hg-lado">
            <div class="hg-sec"><h3>Lotes em estoque</h3><div class="hg-est" id="hg-est"><p class="hg-mu">Carregando estoque…</p></div></div>
            <div class="hg-sec"><h3>Previsão do tempo</h3><div class="hg-tempo" id="hg-tempo"><p class="hg-mu">Carregando previsão…</p></div></div>
          </aside>
        </div>
        <p class="hg-slogan">Inteligência - Integração - Agilidade</p>`;
      box.querySelectorAll(".hg-link").forEach((b) => {
        b.onclick = () => { const id = b.getAttribute("data-tab"); if (typeof window.switchTab === "function") window.switchTab(id, b.textContent.trim()); };
      });
      Tempo.carregar(false);
      Estoque.carregar().catch((e) => {
        console.warn("[home] estoque:", e);
        const b = document.getElementById("hg-est");
        if (b) b.innerHTML = `<p class="hg-mu">Não foi possível ler o estoque agora.</p>`;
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
        const s = x.v - x.d, tot = x.v + x.d;
        const pv = tot ? Math.round((x.v / tot) * 100) : 0;
        const cls = s < 0 ? "neg" : s > 0 ? "pos" : "zero";
        return `<div class="hg-k ${cls}"><span class="hg-k-rot">${rot}</span>
          <div class="hg-k-saldo"><b>${s > 0 ? "+" : ""}${s}</b><small>saldo de lotes</small></div>
          <div class="hg-k-barra" title="${x.v} vendidos · ${x.d} distratos">${tot ? `<i class="v" style="width:${pv}%"></i><i class="d" style="width:${100 - pv}%"></i>` : `<i class="z"></i>`}</div>
          <div class="hg-k-nums"><span class="v"><b>${x.v}</b> vendidos</span><span class="d"><b>${x.d}</b> distratos</span></div></div>`;
      };
      k.innerHTML = col("Hoje", r.dia) + col("Semana", r.semana) + col("Mês", r.mes) +
        `<p class="hg-mu hg-fonte">${aoVivo ? "Hoje ao vivo do Sienge" : "Até o último batimento"} · data do contrato e do distrato</p>`;
      this.grafico(r.serie || []);
    },

    grafico(serie) {
      const box = document.getElementById("hg-graf"), cv = document.getElementById("hg-graf-c");
      if (!box || !cv || typeof window.Chart !== "function" || !serie.length) return;
      box.hidden = false;
      let acc = 0;
      const saldo = serie.map((p) => (acc += p.v - p.d));
      const dados = {
        labels: serie.map((p) => String(p.dia)),
        datasets: [
          { type: "line", label: "Saldo acumulado", data: saldo, borderColor: "rgba(16,84,54,.55)", backgroundColor: "rgba(16,84,54,.07)", borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, tension: .35, fill: "origin", yAxisID: "y1", order: 2 },
          { type: "bar", label: "Vendidos", data: serie.map((p) => p.v), backgroundColor: "#22c55e", borderRadius: 4, maxBarThickness: 16, stack: "s", order: 1 },
          { type: "bar", label: "Distratos", data: serie.map((p) => -p.d), backgroundColor: "#f87171", borderRadius: 4, maxBarThickness: 16, stack: "s", order: 1 }
        ]
      };
      const mes = new Date().toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
      const opcoes = {
        responsive: true, maintainAspectRatio: false, animation: { duration: 400 },
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { title: (it) => it[0].label + " " + mes, label: (c) => " " + c.dataset.label + ": " + (c.dataset.type === "line" ? c.parsed.y : Math.abs(c.parsed.y)) } }
        },
        scales: {
          x: { stacked: true, grid: { display: false }, ticks: { color: "#94a3b8", font: { size: 10 }, maxRotation: 0, autoSkip: true, maxTicksLimit: 16 } },
          y: { stacked: true, grid: { color: "#f1f5f9" }, border: { display: false }, ticks: { color: "#94a3b8", font: { size: 10 }, precision: 0, callback: (v) => Math.abs(v) } },
          y1: { display: false, beginAtZero: true }
        }
      };
      if (this._graf) { this._graf.data = dados; this._graf.update(); return; }
      this._graf = new window.Chart(cv.getContext("2d"), { data: dados, options: opcoes });
    }
  };
  HomeGeral.Tempo = Tempo;
  HomeGeral.Estoque = Estoque;
  window.HomeGeral = HomeGeral;
})();
