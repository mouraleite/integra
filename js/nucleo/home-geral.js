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
    // 13/12/2026: série dos últimos 12 meses (mês corrente incluído), para o gráfico mensal.
    r.mensal = [];
    const d0 = new Date(hoje.slice(0, 7) + "-01T12:00:00");
    for (let i = 11; i >= 0; i--) { const m = new Date(d0.getFullYear(), d0.getMonth() - i, 1); r.mensal.push({ ym: iso(m).slice(0, 7), v: 0, d: 0 }); }
    const somar = (dt, k, n) => {
      if (!dt || dt > hoje) return;
      const pm = r.mensal.find((x) => x.ym === dt.slice(0, 7));
      if (pm) pm[k] += n;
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
    // 13/12/2026: 12 meses para o gráfico mensal (cada mês tem poucos KB).
    const ids = [];
    for (let i = 0; i < 13; i++) { const d = new Date(ano, mes - 1 - i, 1); ids.push(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0")); }
    void ant;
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
    CACHE: "crm_home_tempo_v2",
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
          "&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum" +
          "&hourly=precipitation_probability,precipitation&timezone=America%2FSao_Paulo&forecast_days=8";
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
    // 13/12/2026: mín e máx com rótulo, chance de chuva, milímetros e horário estimado da chuva (pelas horas do dia).
    horario(c, dia) {
      const h = c.dados.hourly;
      if (!h || !h.time) return null;
      const horas = [];
      h.time.forEach((t, i) => {
        if (String(t).slice(0, 10) !== dia) return;
        const pr = Number(h.precipitation_probability && h.precipitation_probability[i]) || 0, mm = Number(h.precipitation && h.precipitation[i]) || 0;
        if (pr >= 40 || mm >= 0.2) horas.push(Number(String(t).slice(11, 13)));
      });
      if (!horas.length) return null;
      const blocos = [];
      horas.forEach((x) => { const b = blocos[blocos.length - 1]; if (b && x - b[1] <= 2) b[1] = x; else blocos.push([x, x]); });
      const txt = (b) => b[0] === b[1] ? b[0] + "h" : b[0] + "h às " + (b[1] + 1 === 24 ? "24" : b[1] + 1) + "h";
      if (blocos.length === 1) return txt(blocos[0]);
      const periodo = (x) => x < 6 ? "madrugada" : x < 12 ? "manhã" : x < 18 ? "tarde" : "noite";
      const ps = [];
      blocos.forEach((b) => { [periodo(b[0]), periodo(b[1])].forEach((p) => { if (ps.indexOf(p) < 0) ps.push(p); }); });
      return ps.length === 1 ? blocos.map(txt).join(" e ") : ps.join(", ").replace(/, ([^,]*)$/, " e $1");
    },
    pintar(c) {
      const box = document.getElementById("hg-tempo");
      if (!box || !c || !c.dados || !c.dados.daily) return;
      const d = c.dados.daily, cur = c.dados.current || {};
      const [icAgora, txtAgora] = CLIMA(cur.weather_code);
      const nomeDia = (iso, i) => i === 0 ? "Hoje" : i === 1 ? "Amanhã" : new Date(iso + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
      const dataCurta = (iso) => iso.slice(8, 10) + "/" + iso.slice(5, 7);
      const minS = Math.min(...d.temperature_2m_min.slice(0, 8)), maxS = Math.max(...d.temperature_2m_max.slice(0, 8));
      const faixa = (mn, mx) => { const t = Math.max(1, maxS - minS); return `<span class="hg-t-faixa"><i style="left:${((mn - minS) / t * 100).toFixed(0)}%;width:${Math.max(6, (mx - mn) / t * 100).toFixed(0)}%"></i></span>`; };
      const mmTxt = (v) => v >= 10 ? Math.round(v) + " mm" : (Math.round(v * 10) / 10).toLocaleString("pt-BR") + " mm";
      const info = (i) => {
        const pr = d.precipitation_probability_max ? d.precipitation_probability_max[i] : null;
        const mm = d.precipitation_sum ? Number(d.precipitation_sum[i]) || 0 : 0;
        return { pr, mm, hr: this.horario(c, d.time[i]), chove: (pr || 0) >= 20 || mm >= 0.2 };
      };
      const dias = (d.time || []).slice(0, 8).map((t, i) => {
        const [ic, txt] = CLIMA(d.weather_code[i]);
        const x = info(i);
        return `<div class="hg-t-dia${i === 0 ? " hoje" : ""}${(x.pr || 0) >= 50 ? " chuva" : ""}" title="${esc(txt)}">
          <div class="hg-t-l1"><span class="hg-t-nome">${esc(nomeDia(t, i))}<small>${dataCurta(t)}</small></span><span class="hg-t-ic">${ic}</span>
            <span class="hg-t-min"><small>mín</small>${Math.round(d.temperature_2m_min[i])}°</span>${faixa(d.temperature_2m_min[i], d.temperature_2m_max[i])}<span class="hg-t-max"><small>máx</small>${Math.round(d.temperature_2m_max[i])}°</span></div>
          ${x.chove ? `<div class="hg-t-l2"><span>💧 <b>${x.pr == null ? "–" : x.pr + "%"}</b></span><span>🌧️ <b>${mmTxt(x.mm)}</b></span><span>🕒 ${x.hr ? esc(x.hr) : "pancadas isoladas"}</span></div>` : `<div class="hg-t-l2 seco">Sem chuva prevista</div>`}
        </div>`;
      }).join("");
      const h0 = info(0);
      const hoje = h0.chove
        ? `<div class="hg-t-hoje chuva">🌧️ <span>Chuva hoje: <b>${h0.pr == null ? "–" : h0.pr + "%"}</b> · <b>${mmTxt(h0.mm)}</b>${h0.hr ? ` · entre <b>${esc(h0.hr)}</b>` : ""}</span></div>`
        : `<div class="hg-t-hoje">☀️ <span>Sem chuva prevista hoje</span></div>`;
      box.innerHTML = `<div class="hg-t-agora"><span class="hg-t-ic-g">${icAgora}</span>
          <div><b class="hg-t-temp">${cur.temperature_2m == null ? "–" : Math.round(cur.temperature_2m) + "°"}</b><span>${esc(txtAgora)} · mín ${Math.round(d.temperature_2m_min[0])}° · máx ${Math.round(d.temperature_2m_max[0])}°</span></div>
          <div class="hg-t-local"><b>${esc(c.cidade)}</b>${c.aprox ? `<small>Local aproximado · <a href="#" class="hg-t-permitir">usar minha localização</a></small>` : `<small>Sua localização</small>`}</div></div>
        ${hoje}
        <div class="hg-t-dias">${dias}</div>
        <small class="hg-t-fonte">Fonte: Open-Meteo · horário de Brasília · chance máxima do dia e chuva somada em mm</small>`;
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
            <div class="hg-sec"><h3>Vendas e distratos</h3><div class="hg-kpis" id="hg-kpis"><p class="hg-mu">Carregando vendas…</p></div>
              <div class="hg-graf" id="hg-graf" hidden><div class="hg-graf-topo"><b>Vendas, distratos e saldo</b><div class="hg-graf-modo"><button type="button" data-hg-modo="ano" class="on">Últimos 12 meses</button><button type="button" data-hg-modo="mes">Mês atual</button></div></div><div class="hg-graf-tot" id="hg-graf-tot"></div><div class="hg-graf-area"><canvas id="hg-graf-c"></canvas></div><div class="hg-graf-leg"><span><i class="v"></i>Vendidos</span><span><i class="d"></i>Distratos</span><span><i class="s"></i><em id="hg-graf-leg-s">Saldo do mês</em></span></div></div></div>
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
      this.grafico(r.serie || [], r);
    },

    // 13/12/2026: gráfico refeito: barras lado a lado (positivas), saldo legível no mesmo eixo, totais e modo 12 meses / mês.
    grafico(serie, r) {
      const box = document.getElementById("hg-graf"), cv = document.getElementById("hg-graf-c");
      if (!box || !cv || typeof window.Chart !== "function" || !serie.length) return;
      box.hidden = false;
      if (r) this._r = r;
      const R = this._r || { serie, mensal: [] };
      const modo = this._modo || "ano";
      box.querySelectorAll("[data-hg-modo]").forEach((b) => {
        b.classList.toggle("on", b.getAttribute("data-hg-modo") === modo);
        b.onclick = () => { this._modo = b.getAttribute("data-hg-modo"); if (this._graf) { this._graf.destroy(); this._graf = null; } this.grafico(R.serie, R); };
      });
      const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
      const ano = modo === "ano";
      const pts = ano ? (R.mensal || []) : (R.serie || []);
      const rot = pts.map((p) => ano ? MES[Number(p.ym.slice(5, 7)) - 1] + "/" + p.ym.slice(2, 4) : String(p.dia));
      const v = pts.map((p) => p.v), d = pts.map((p) => p.d);
      let acc = 0;
      const saldo = ano ? pts.map((p) => p.v - p.d) : pts.map((p) => (acc += p.v - p.d));
      const tv = v.reduce((a, b) => a + b, 0), td = d.reduce((a, b) => a + b, 0), ts = tv - td;
      const fmt = (n) => Number(n).toLocaleString("pt-BR");
      const tot = document.getElementById("hg-graf-tot");
      if (tot) tot.innerHTML = `<div class="v"><small>Vendidos</small><b>${fmt(tv)}</b></div><div class="d"><small>Distratos</small><b>${fmt(td)}</b></div>
        <div class="s ${ts < 0 ? "neg" : "pos"}"><small>Saldo</small><b>${ts > 0 ? "+" : ""}${fmt(ts)}</b></div>
        <div class="p"><small>${ano ? "Período" : "Mês"}</small><span>${ano ? esc(rot[0] + " a " + rot[rot.length - 1]) : esc(new Date().toLocaleDateString("pt-BR", { month: "long", year: "numeric" }).replace(/^./, (x) => x.toUpperCase()))}</span></div>`;
      const legS = document.getElementById("hg-graf-leg-s");
      if (legS) legS.textContent = ano ? "Saldo do mês (vendidos − distratos)" : "Saldo acumulado no mês";
      // Rótulos: número em cima das barras (12 meses) e no ponto do saldo.
      const rotulos = {
        id: "hgRotulos",
        afterDatasetsDraw(ch) {
          const ctx = ch.ctx;
          ctx.save();
          ctx.textAlign = "center";
          ch.data.datasets.forEach((ds, di) => {
            const meta = ch.getDatasetMeta(di);
            if (meta.hidden) return;
            meta.data.forEach((el, i) => {
              const val = ds.data[i];
              if (ds.type === "line") {
                if (!ano && i !== ds.data.length - 1) return;
                ctx.font = "700 11px Outfit, sans-serif"; ctx.fillStyle = val < 0 ? "#b91c1c" : "#14532d";
                ctx.fillText((val > 0 ? "+" : "") + val, el.x, el.y - 9);
              } else if (ano && val) {
                ctx.font = "600 10px Outfit, sans-serif"; ctx.fillStyle = "#64748b";
                ctx.fillText(String(val), el.x, el.y - 4);
              }
            });
          });
          ctx.restore();
        }
      };
      const dados = {
        labels: rot,
        datasets: [
          { type: "line", label: ano ? "Saldo do mês" : "Saldo acumulado", data: saldo, borderColor: "#14532d", backgroundColor: "#14532d", borderWidth: 2.5, borderDash: ano ? [] : [6, 4], pointRadius: ano ? 3.5 : 0, pointHoverRadius: 5, pointBackgroundColor: "#fff", pointBorderWidth: 2, tension: .3, order: 0 },
          { type: "bar", label: "Vendidos", data: v, backgroundColor: "#4ade80", hoverBackgroundColor: "#22c55e", borderRadius: 5, maxBarThickness: ano ? 22 : 12, categoryPercentage: .7, barPercentage: .9, order: 1 },
          { type: "bar", label: "Distratos", data: d, backgroundColor: "#fca5a5", hoverBackgroundColor: "#f87171", borderRadius: 5, maxBarThickness: ano ? 22 : 12, categoryPercentage: .7, barPercentage: .9, order: 1 }
        ]
      };
      const mesAtual = new Date().toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
      const opcoes = {
        responsive: true, maintainAspectRatio: false, animation: { duration: 350 },
        layout: { padding: { top: 18 } },
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: { backgroundColor: "#0f172a", padding: 10, callbacks: {
            title: (it) => ano ? it[0].label : it[0].label + " de " + mesAtual,
            label: (c) => " " + c.dataset.label + ": " + (c.dataset.type === "line" && c.parsed.y > 0 ? "+" : "") + c.parsed.y } }
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: "#64748b", font: { size: 11 }, maxRotation: 0, autoSkip: true, maxTicksLimit: ano ? 12 : 16 } },
          y: { grid: { color: "#f1f5f9" }, border: { display: false }, ticks: { color: "#94a3b8", font: { size: 10 }, precision: 0 } }
        }
      };
      if (this._graf) { this._graf.data = dados; this._graf.options = opcoes; this._graf.update(); return; }
      this._graf = new window.Chart(cv.getContext("2d"), { data: dados, options: opcoes, plugins: [rotulos] });
    }
  };
  HomeGeral.Tempo = Tempo;
  HomeGeral.Estoque = Estoque;
  window.HomeGeral = HomeGeral;
})();
