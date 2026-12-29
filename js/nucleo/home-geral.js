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
  // 12/12/2026: nomes de empreendimento ("AVARÉ - CENTRAL PARQUE II" → "Central Parque II", cidade "Avaré").
  const tituloEmp = (t) => String(t).toLowerCase().split(" ").map((w, i) => /^(i|ii|iii|iv|v|vi|vii|viii|ix|x)$/.test(w) ? w.toUpperCase() : (i && /^(de|do|da|dos|das|e)$/.test(w)) ? w : w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  const curtoEmp = (n) => tituloEmp(String(n).replace(/^[A-ZÀ-Ú ]+ - /, ""));
  const normEmp = (n) => String(n || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toUpperCase();
  const cidadeEmp = (n) => (/^([A-ZÀ-Ú ]+) - /.exec(String(n)) || [])[1] || "";
  const SPIN = (t) => `<div class="hg-carr"><i class="hg-spin"></i><span>${t}</span></div>`;
  const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const lotes = (c) => Math.max(1, Array.isArray(c && c.salesContractUnits) ? c.salesContractUnits.length : 1);

  function contar(meses, live, hoje) {
    const d = new Date(hoje + "T12:00:00");
    const seg = new Date(d); seg.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const iniSemana = iso(seg), iniMes = hoje.slice(0, 8) + "01";
    const C = window.ComercialApp || {};
    const diaV = (c) => (typeof C.diaDaVenda === "function" ? C.diaDaVenda(c) : String((c && (c.contractDate || c.issueDate)) || "").slice(0, 10));
    const diaD = (c) => (typeof C.diaDoDistrato === "function" ? C.diaDoDistrato(c) : String((c && c.cancellationDate) || "").slice(0, 10));
    // 12/12/2026: nome do empreendimento do contrato (ranking da Home).
    const empDe = (c) => {
      try { if (typeof C.resolveEnterprise === "function") { const n = C.resolveEnterprise(c).name; if (n && n !== "N/D") return String(n); } } catch (e) {}
      const u = ((c && (c.salesContractUnits || c.units)) || [])[0] || {};
      return String((c && (c.enterpriseName || c.costCenterName)) || u.enterpriseName || (c && (c.enterpriseId || c.costCenterId)) || u.enterpriseId || "N/D");
    };
    const vendas = new Map(), distratos = new Map();
    (meses || []).forEach((m) => {
      (m.vendas || []).forEach((c) => { if (c && c.id != null) vendas.set(String(c.id), c); });
      (m.distratos || []).forEach((c) => { if (c && c.id != null) distratos.set(String(c.id), c); });
    });
    if (live) {
      (live.vendas || []).forEach((c) => { if (c && c.id != null) vendas.set(String(c.id), c); });
      (live.distratos || []).forEach((c) => { if (c && c.id != null) distratos.set(String(c.id), c); });
    }
    const r = { dia: { v: 0, d: 0 }, semana: { v: 0, d: 0 }, mes: { v: 0, d: 0 }, serie: [], porEmpAno: {}, porEmpMes: {} };
    const nDias = Number(hoje.slice(8, 10));
    for (let i = 1; i <= nDias; i++) r.serie.push({ dia: i, v: 0, d: 0 });
    // 13/12/2026: série dos últimos 12 meses (mês corrente incluído), para o gráfico mensal.
    r.mensal = [];
    const d0 = new Date(hoje.slice(0, 7) + "-01T12:00:00");
    for (let i = 11; i >= 0; i--) { const m = new Date(d0.getFullYear(), d0.getMonth() - i, 1); r.mensal.push({ ym: iso(m).slice(0, 7), v: 0, d: 0 }); }
    const iniAno = r.mensal[0].ym + "-01";
    const somar = (dt, k, n, emp) => {
      if (!dt || dt > hoje) return;
      const pm = r.mensal.find((x) => x.ym === dt.slice(0, 7));
      if (pm) pm[k] += n;
      const ac = (o) => { const e = o[emp] || (o[emp] = { v: 0, d: 0 }); e[k] += n; };
      if (dt >= iniAno) ac(r.porEmpAno);
      if (dt >= iniMes) ac(r.porEmpMes);
      if (dt === hoje) r.dia[k] += n;
      if (dt >= iniSemana) r.semana[k] += n;
      if (dt >= iniMes) { r.mes[k] += n; const p = r.serie[Number(dt.slice(8, 10)) - 1]; if (p) p[k] += n; }
    };
    vendas.forEach((c) => somar(diaV(c), "v", lotes(c), empDe(c)));
    distratos.forEach((c) => somar(diaD(c), "d", lotes(c), empDe(c)));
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
    CACHE: "crm_home_tempo_v3",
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
          "&hourly=precipitation_probability,precipitation,temperature_2m,weather_code&timezone=America%2FSao_Paulo&forecast_days=8";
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
      const mmTxt = (v) => v >= 10 ? Math.round(v) + " mm" : (Math.round(v * 10) / 10).toLocaleString("pt-BR") + " mm";
      const info = (i) => {
        const pr = d.precipitation_probability_max ? d.precipitation_probability_max[i] : null;
        const mm = d.precipitation_sum ? Number(d.precipitation_sum[i]) || 0 : 0;
        return { pr, mm, hr: this.horario(c, d.time[i]), chove: (pr || 0) >= 40 && mm >= 0.5 };
      };
      const tMin = (i) => Math.round(d.temperature_2m_min[i]) + "°", tMax = (i) => Math.round(d.temperature_2m_max[i]) + "°";
      // 12/12/2026: versão enxuta. Uma linha por dia (dia, ícone, chuva só quando é provável, mín/máx);
      // mm e horário ficam na dica do mouse.
      const dias = (d.time || []).slice(1, 8).map((t, j) => {
        const i = j + 1, [ic, txt] = CLIMA(d.weather_code[i]), x = info(i);
        const dica = txt + " · mín " + tMin(i) + " · máx " + tMax(i) + (x.chove ? " · chuva " + x.pr + "% · " + mmTxt(x.mm) + (x.hr ? " · " + x.hr : "") : "");
        return `<div class="hg-t-dia" title="${esc(dica)}"><span class="hg-t-nome">${esc(nomeDia(t, i))}</span><span class="hg-t-ic">${ic}</span>
          <span class="hg-t-pr${x.chove ? "" : " sem"}">${x.chove ? "💧" + x.pr + "% · " + mmTxt(x.mm) : "sem chuva"}</span><span class="hg-t-mx"><small>${tMin(i)}</small> ${tMax(i)}</span></div>`;
      }).join("");
      const h0 = info(0);
      const hoje = h0.chove ? `<div class="hg-t-hoje">🌧️ Chuva hoje · ${h0.pr}% · ${mmTxt(h0.mm)}${h0.hr ? " · " + esc(h0.hr) : ""}</div>` : "";
      // 12/12/2026: "Próximas horas" (de 2 em 2 horas) para ocupar a coluna e mostrar quando esfria ou chove.
      const hh = c.dados.hourly || {};
      let horasHtml = "";
      if (hh.time && hh.temperature_2m) {
        const agora = new Date(), chave = iso(agora) + "T" + String(agora.getHours()).padStart(2, "0");
        let k = hh.time.findIndex((t) => String(t).slice(0, 13) >= chave);
        if (k < 0) k = 0;
        const cel = [];
        for (let i = k; i < hh.time.length && cel.length < 8; i += 2) {
          const t = String(hh.time[i]), pr = Number(hh.precipitation_probability && hh.precipitation_probability[i]) || 0;
          const [ic, txt] = CLIMA(hh.weather_code ? hh.weather_code[i] : null);
          const rot = cel.length === 0 ? "Agora" : Number(t.slice(11, 13)) + "h";
          cel.push(`<div class="hg-t-h" title="${esc(rot + " · " + txt + " · " + Math.round(hh.temperature_2m[i]) + "° · chuva " + pr + "%")}"><small>${rot}</small><span>${ic}</span><b>${Math.round(hh.temperature_2m[i])}°</b><i class="hg-t-hb"><em style="height:${Math.max(pr, 4)}%"${pr >= 40 ? ' class="alta"' : ""}></em></i><small class="hg-t-hp${pr >= 40 ? " alta" : ""}">${pr}%</small></div>`);
        }
        if (cel.length) horasHtml = `<div class="hg-t-horas-t">Próximas horas <small>temperatura e chance de chuva</small></div><div class="hg-t-horas">${cel.join("")}</div>`;
      }
      box.innerHTML = `<div class="hg-t-agora"><span class="hg-t-ic-g">${icAgora}</span>
          <div><b class="hg-t-temp">${cur.temperature_2m == null ? "–" : Math.round(cur.temperature_2m) + "°"}</b><span>${esc(txtAgora)} · ${tMin(0)} / ${tMax(0)}</span>
          <span class="hg-t-local">${esc(c.cidade)}${c.aprox ? ` · <a href="#" class="hg-t-permitir">usar minha localização</a>` : ""}</span></div></div>
        ${hoje}
        ${horasHtml}
        <div class="hg-t-horas-t">Próximos dias</div>
        <div class="hg-t-dias">${dias}</div>`;
      const a = box.querySelector(".hg-t-permitir");
      if (a) a.onclick = (e) => { e.preventDefault(); box.innerHTML = `<p class="hg-mu">Buscando sua localização…</p>`; this.carregar(true); };
    }
  };

  /* ---------- Lotes em estoque (13/12/2026): disponíveis por empreendimento, os 5 maiores e "Outros" ----------
     Mesma regra do app (vistoria-app/estoque.js): "D" no Sienge sem contrato ativo, sem as unidades de área bruta. */
  const Estoque = {
    CACHE: "crm_home_estoque_v4",
    async carregar() {
      const box = document.getElementById("hg-est");
      if (!box) return;
      try { const c = JSON.parse(sessionStorage.getItem(this.CACHE) || "null"); if (c && Date.now() - c.em < 30 * 60e3) { this.pintar(c); return; } } catch (e) {}
      if (!window.sb) await new Promise((ok) => { window.addEventListener("supabase-pronto", ok, { once: true }); setTimeout(ok, 8000); });
      if (!window.sb) throw new Error("sem conexão com o banco");
      const linhas = [];
      for (let de = 0; de < 30000; de += 1000) {
        const r = await window.sb.from("estoque_comercial").select("enterprise_name, enterprise_id, commercial_stock, area, rel_fin, quitado, date").order("id").range(de, de + 999);
        if (r.error) throw r.error;
        linhas.push(...(r.data || []));
        if (!r.data || r.data.length < 1000) break;
      }
      // 12/12/2026: todas as unidades (vendido, disponível, reserva técnica, reservado), mesma regra de vistoria-app/estoque.js:
      // livre com contrato ativo, transferida (T) e pré-contrato (O) contam como vendido. Sem as unidades de área bruta.
      const por = {};
      let data = "";
      linhas.forEach((l) => {
        if ((Number(l.area) || 0) >= 20000) return;
        const raw = String(l.commercial_stock || "").trim().toUpperCase();
        const rel = String(l.rel_fin || "").toLowerCase();
        let t = raw === "R" ? "R" : (l.quitado === true || rel === "quitado" || rel === "adimplente" || rel === "inadimplente" || raw === "T" || raw === "O") ? "V" : raw;
        if (!["V", "D", "R", "C"].includes(t)) t = "x";
        const n = String(l.enterprise_name || l.enterprise_id || "N/D").replace(/\s+/g, " ").trim();
        const e = por[n] || (por[n] = { V: 0, D: 0, R: 0, C: 0, x: 0 });
        e[t]++;
        // 29/12/2026 (pedido do Israel): guarda o código do empreendimento para a busca aceitar o id (ex.: 13500).
        const id = String(l.enterprise_id || "").trim();
        if (id) { e.ids = e.ids || []; if (e.ids.indexOf(id) < 0) e.ids.push(id); }
        if (l.date && l.date > data) data = l.date;
      });
      const c = { em: Date.now(), por, data };
      try { sessionStorage.setItem(this.CACHE, JSON.stringify(c)); } catch (e) {}
      this.pintar(c);
    },
    // 13/12/2026: lotes disponíveis (D) por nome de empreendimento normalizado, para o ranking de vendas.
    disponiveis() {
      const c = this._c;
      if (!c || !c.por) return null;
      const m = {};
      Object.entries(c.por).forEach(([n, x]) => { const k = normEmp(n); m[k] = (m[k] || 0) + (x.D || 0); });
      return m;
    },
    pintar(c) {
      const box = document.getElementById("hg-est");
      if (!box) return;
      this._c = c;
      if (HomeGeral._rk) { try { HomeGeral.ranking(...HomeGeral._rk); } catch (e) {} }
      const lista = Object.entries(c.por || {}).map(([n, x]) => [n, x.D || 0, x]).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]);
      const total = lista.reduce((t, x) => t + x[1], 0);
      if (!total) { box.innerHTML = `<p class="hg-mu">Nenhum lote disponível no estoque.</p>`; return; }
      const top = lista.slice(0, 5), outros = lista.slice(5);
      if (outros.length) {
        const soma = { V: 0, D: 0, R: 0, C: 0, x: 0 };
        outros.forEach(([, , x]) => Object.keys(soma).forEach((k) => { soma[k] += x[k] || 0; }));
        top.push(["Outros (" + outros.length + " empreendimentos)", soma.D, soma, true]);
      }
      this._top = top;
      this._lista = lista;
      const fmt = (n) => n.toLocaleString("pt-BR");
      const quando = c.data ? new Date(String(c.data).slice(0, 10) + "T12:00:00").toLocaleDateString("pt-BR") : "";
      const busca = this._busca || "";
      box.innerHTML = `<div class="hg-est-topo"><b>${fmt(total)}</b><span>lotes disponíveis<small>${lista.length} empreendimentos</small></span></div>
        <p class="hg-est-nota">% = parte de cada empreendimento nos ${fmt(total)} lotes disponíveis. Clique para ver o mapa das quadras.</p>
        <input type="search" class="hg-est-busca" placeholder="Buscar empreendimento, código ou cidade…" value="${esc(busca)}" aria-label="Buscar empreendimento">
        <div class="hg-est-lista"></div>
        <div class="hg-est-pe"><span>${quando ? "Posição do Sienge em " + quando : ""}</span></div>`;
      const inp = box.querySelector(".hg-est-busca");
      inp.oninput = () => { this._busca = inp.value; this.pintarLista(box, total); };
      this.pintarLista(box, total);
    },
    // 17/12/2026: lista do quadro de estoque; com busca, mostra todos os empreendimentos que batem (sem o "Outros").
    pintarLista(box, total) {
      const alvo = box.querySelector(".hg-est-lista");
      if (!alvo) return;
      const fmt = (n) => n.toLocaleString("pt-BR");
      const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      const q = norm(this._busca).trim();
      // 17/12/2026: clicar em "Outros" recolhe os 5 maiores e abre ali mesmo a lista dos demais (sem pop-up).
      const verOutros = !q && this._verOutros && (this._top || []).some((x) => x[3]);
      const itens = q ? (this._lista || []).filter(([n, , x]) => norm(n + " " + curtoEmp(n) + " " + (cidadeEmp(n) || "") + " " + ((x && x.ids) || []).join(" ")).includes(q))
        : verOutros ? (this._lista || []).slice(5) : (this._top || []);
      this._vis = itens;
      const voltar = verOutros ? `<button type="button" class="hg-est-voltar">← Voltar aos maiores empreendimentos</button>` : "";
      if (!itens.length) { alvo.innerHTML = `<p class="hg-mu">Nenhum empreendimento encontrado.</p>`; return; }
      const max = Math.max(...itens.map((x) => x[1]));
      alvo.innerHTML = voltar + itens.map(([n, v, x, o], i) => `<div class="hg-est-item"><button type="button" class="hg-est-l${o ? " outros" : ""}" data-hg-est="${i}" title="${esc(n)}: ${fmt(v)} lotes disponíveis · ${Math.round(v / total * 100)}% de todo o estoque disponível">
          <span class="hg-est-n"><b>${esc(o ? n : curtoEmp(n))}</b>${!o && cidadeEmp(n) ? `<small>${esc(tituloEmp(cidadeEmp(n)))}</small>` : ""}</span>
          <span class="hg-est-b"><i style="width:${Math.max(3, v / max * 100).toFixed(0)}%"></i></span>
          <span class="hg-est-v">${fmt(v)}<small>${Math.round(v / total * 100)}%</small></span></button></div>`).join("");
      // 12/12/2026: o clique abre um pop-up com o quadro das unidades e o mapa das quadras (como no app), sem sair da Home.
      alvo.querySelectorAll("[data-hg-est]").forEach((b) => {
        b.onclick = () => {
          const [n, , x, o] = this._vis[Number(b.getAttribute("data-hg-est"))];
          if (o) { this._verOutros = true; this.pintarLista(box, total); return; }
          this.popup(n, x, o);
        };
      });
      const bv = alvo.querySelector(".hg-est-voltar");
      if (bv) bv.onclick = () => { this._verOutros = false; this.pintarLista(box, total); };
    },
    // Quadro das unidades do empreendimento: vendidos, disponíveis, reserva técnica e reservados.
    quadro(x) {
      const t = (x.V || 0) + (x.D || 0) + (x.R || 0) + (x.C || 0) + (x.x || 0);
      const pc = (n) => (t ? Math.round(n / t * 100) : 0) + "%";
      const fmt = (n) => Number(n || 0).toLocaleString("pt-BR");
      const I = [["V", "Vendidos", "v"], ["D", "Disponíveis", "d"], ["R", "Reserva técnica", "r"], ["C", "Reservados", "c"]];
      const seg = (k, cl) => x[k] ? `<i class="${cl}" style="width:${(x[k] / t * 100).toFixed(1)}%"></i>` : "";
      return `<div class="hg-eq">${I.map(([k, rot, cl]) => `<div class="hg-eq-c ${cl}${x[k] ? "" : " zero"}"><b>${fmt(x[k])}</b><span>${rot}</span><small>${pc(x[k] || 0)}</small></div>`).join("")}</div>
        <div class="hg-eq-barra">${I.map(([k, , cl]) => seg(k, cl)).join("")}${seg("x", "x")}</div>
        <div class="hg-eq-pe"><span>${fmt(t)} lotes no total${x.x ? " · " + fmt(x.x) + " em outras situações" : ""}</span></div>`;
    },
    // Pop-up do empreendimento: quadro das unidades + mapa das quadras (lote a lote, mesma regra de vistoria-app/estoque.js).
    async popup(nome, x, outros) {
      document.getElementById("hg-mp")?.remove();
      const ov = document.createElement("div");
      ov.id = "hg-mp"; ov.className = "hg-mp-fundo";
      const cid = outros ? "" : tituloEmp(cidadeEmp(nome));
      ov.innerHTML = `<div class="hg-mp" role="dialog" aria-modal="true"><div class="hg-mp-cab"><div><b>${esc(outros ? nome : curtoEmp(nome))}</b>${cid ? `<small>${esc(cid)}</small>` : ""}</div><button type="button" class="btn btn-fechar hg-mp-x">Fechar</button></div>
        <div class="hg-mp-corpo">${this.quadro(x)}<div class="hg-mp-mapa">${outros ? `<p class="hg-mu">Escolha um empreendimento da lista para ver o mapa das quadras.</p>` : `${SPIN("Carregando o mapa das quadras…")}`}</div></div></div>`;
      document.body.appendChild(ov);
      const fechar = () => { ov.remove(); document.removeEventListener("keydown", esc_); };
      const esc_ = (e) => { if (e.key === "Escape") fechar(); };
      document.addEventListener("keydown", esc_);
      ov.onclick = (e) => { if (e.target === ov) fechar(); };
      ov.querySelector(".hg-mp-x").onclick = fechar;
      if (outros) return;
      const alvo = ov.querySelector(".hg-mp-mapa");
      try {
        const L = [];
        for (let de = 0; de < 5000; de += 1000) {
          const r = await window.sb.from("estoque_comercial").select("id, name, commercial_stock, area, rel_fin, quitado").eq("enterprise_name", nome).order("id").range(de, de + 999);
          if (r.error) throw r.error;
          L.push(...(r.data || []));
          if (!r.data || r.data.length < 1000) break;
        }
        const SIT = { V: "Vendido", D: "Disponível", R: "Reserva técnica", C: "Reservado", x: "Outra situação" };
        const lotes = L.filter((l) => (Number(l.area) || 0) < 20000).map((l) => {
          const raw = String(l.commercial_stock || "").trim().toUpperCase(), rel = String(l.rel_fin || "").toLowerCase();
          let t = raw === "R" ? "R" : (l.quitado === true || rel === "quitado" || rel === "adimplente" || rel === "inadimplente" || raw === "T" || raw === "O") ? "V" : raw;
          if (!["V", "D", "R", "C"].includes(t)) t = "x";
          const nm = String(l.name || ""); const i = nm.lastIndexOf("-");
          return { id: String(l.id), nome: nm, q: i > 0 ? nm.slice(0, i) : "", n: i > 0 ? nm.slice(i + 1) : nm, t, area: Number(l.area) || 0 };
        }).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { numeric: true }));
        if (!lotes.length) { alvo.innerHTML = `<p class="hg-mu">Sem lotes cadastrados.</p>`; return; }
        const Q = {}; lotes.forEach((l) => { (Q[l.q] = Q[l.q] || []).push(l); });
        const fmt = (n) => Number(n || 0).toLocaleString("pt-BR");
        alvo.innerHTML = `<div class="hg-mp-leg"><span><i class="v"></i>Vendido</span><span><i class="d"></i>Disponível</span><span><i class="r"></i>Reserva técnica</span><span><i class="c"></i>Reservado</span></div>
          <div class="hg-mp-sel">Clique num lote para ver a situação, as fotos e o lote no satélite.</div>
          <div class="hg-mp-quadras">${Object.keys(Q).sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true })).map((q) => `<div class="hg-mp-q"><div class="hg-mp-qn">${q ? "Quadra " + esc(q) : "Lotes"}<small>${fmt(Q[q].filter((l) => l.t === "D").length)} disp. de ${fmt(Q[q].length)}</small></div>
            <div class="hg-mp-g">${Q[q].map((l) => `<button type="button" class="hg-mp-u ${l.t.toLowerCase()}" data-l="${esc(l.id)}" title="${esc(l.nome)} · ${SIT[l.t]}">${esc(l.n)}</button>`).join("")}</div></div>`).join("")}</div>`;
        const sel = alvo.querySelector(".hg-mp-sel");
        alvo.querySelectorAll("[data-l]").forEach((b) => { b.onclick = () => {
          const l = lotes.find((y) => y.id === b.getAttribute("data-l")); if (!l) return;
          alvo.querySelectorAll(".hg-mp-u.on").forEach((y) => y.classList.remove("on")); b.classList.add("on");
          // 29/12/2026 (Israel): botão para fechar as fotos e o satélite do lote selecionado.
          sel.innerHTML = `<span>Lote <b>${esc(l.nome)}</b> · ${SIT[l.t]}${l.area ? " · " + fmt(Math.round(l.area)) + " m²" : ""}</span><button type="button" class="hg-mp-fechar" title="Fechar as fotos e o satélite">✕ Fechar</button>`;
          sel.classList.add("is-lote");
          sel.querySelector(".hg-mp-fechar").onclick = () => {
            const det = alvo.querySelector(".hg-mp-det"); if (det) { det._tok = (det._tok || 0) + 1; det.remove(); }
            alvo.querySelectorAll(".hg-mp-u.on").forEach((y) => y.classList.remove("on"));
            sel.classList.remove("is-lote");
            sel.textContent = "Clique num lote para ver a situação, as fotos e o lote no satélite.";
          };
          this.detalheLote(alvo, ((x && x.ids) || [])[0] || "", l);
        }; });
      } catch (e) { alvo.innerHTML = `<p class="hg-mu">Não consegui carregar o mapa: ${esc(e.message || e)}</p>`; }
    },
    // 29/12/2026 (pedido do Israel): ao clicar no lote, mostra as fotos (vistorias e checagens de construção) e o lote no
    // satélite pelo KMZ do empreendimento (mesmo mapa da janela Construção do Relacionamento).
    async detalheLote(alvo, cc, l) {
      let box = alvo.querySelector(".hg-mp-det");
      if (!box) { box = document.createElement("div"); box.className = "hg-mp-det"; alvo.querySelector(".hg-mp-sel").after(box); }
      const tok = (box._tok = (box._tok || 0) + 1);
      box.innerHTML = `<div class="hg-mp-fotos"><span class="hg-mu">Procurando fotos do lote…</span></div>
        ${cc && typeof window.relConstrucaoMapa === "function" && typeof L !== "undefined" ? `<div id="hg-mp-sat" class="hg-mp-sat"></div><div id="hg-mp-sat-leg" class="hg-mp-sat-leg">Satélite · carregando o lote…</div>` : `<p class="hg-mu">Mapa de satélite indisponível para este empreendimento.</p>`}`;
      if (cc && typeof window.relConstrucaoMapa === "function" && typeof L !== "undefined") { try { window.relConstrucaoMapa("hg-mp-sat", cc, l.nome, { soAlvo: true }); } catch (e) {} }
      const chave = (u) => String(u || "").toUpperCase().replace(/QUADRA|LOTE|QD|LT/g, " ").split(/[^A-Z0-9]+/).filter(Boolean).map((p) => p.replace(/^0+(?=\d)/, "")).join("-");
      const k = chave(l.nome), url = (c) => (window.DadosBase && window.DadosBase.urlStorage ? window.DadosBase.urlStorage(c) : c);
      const fotos = [];
      try {
        if (cc && window.sb) {
          const [v, c] = await Promise.all([
            window.sb.from("vistorias").select("unidade, foto_frente, foto_meio_fundo, foto_fundo_frente, criado_em").eq("cost_center_id", String(cc)).order("criado_em", { ascending: false }).limit(1000),
            window.sb.from("construction_checks").select("unidade, foto_frente, foto_meio_fundo, foto_fundo_frente, file_paths, date, criado_em").eq("cost_center_id", String(cc)).order("criado_em", { ascending: false }).limit(1000)
          ]);
          const vistos = new Set();
          const add = (cam, rot, quando) => { if (!cam || vistos.has(cam)) return; vistos.add(cam); fotos.push({ url: url(cam), rot, quando: String(quando || "").slice(0, 10) }); };
          [...((v && v.data) || []), ...((c && c.data) || [])].filter((r) => chave(r.unidade) === k).forEach((r) => {
            const q = r.date || r.criado_em;
            add(r.foto_frente, "Frente", q); add(r.foto_meio_fundo, "Meio / fundo", q); add(r.foto_fundo_frente, "Fundo / frente", q);
            (r.file_paths || []).forEach((cam, i) => { if (/\.(jpe?g|png|webp|heic)$/i.test(cam)) add(cam, "Foto " + (i + 1), q); });
          });
        }
      } catch (e) {}
      if (box._tok !== tok) return;
      const fb = box.querySelector(".hg-mp-fotos");
      const br = (d) => (d ? d.split("-").reverse().join("/") : "");
      fb.innerHTML = fotos.length
        ? `<b>📷 Fotos do lote (${fotos.length})</b><div class="hg-mp-fg">${fotos.slice(0, 12).map((f) => `<a href="${esc(f.url)}" target="_blank" rel="noopener" title="${esc(f.rot)}${f.quando ? " · " + br(f.quando) : ""}"><img src="${esc(f.url)}" alt="${esc(f.rot)}" loading="lazy"><small>${esc(f.rot)}${f.quando ? " · " + br(f.quando) : ""}</small></a>`).join("")}</div>`
        : `<span class="hg-mu">Sem fotos deste lote.</span>`;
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
            <div class="hg-sec"><h3>Vendas e distratos</h3><div class="hg-kpis" id="hg-kpis">${SPIN("Carregando vendas…")}</div><div class="hg-graf-carr" id="hg-graf-carr">${SPIN("Carregando o gráfico de vendas…")}</div>
              <div class="hg-graf" id="hg-graf" hidden><div class="hg-graf-topo"><b>Vendas, distratos e saldo</b><div class="hg-graf-modo"><button type="button" data-hg-modo="ano" class="on">Últimos 12 meses</button><button type="button" data-hg-modo="mes">Mês atual</button></div></div><div class="hg-graf-tot" id="hg-graf-tot"></div><div class="hg-graf-area"><canvas id="hg-graf-c"></canvas></div><div class="hg-graf-leg"><span><i class="v"></i>Vendidos</span><span><i class="d"></i>Distratos</span><span><i class="s"></i><em id="hg-graf-leg-s">Saldo do mês</em></span></div><div class="hg-rk" id="hg-rk"></div></div></div>
          </div>
          <aside class="hg-lado">
            <div class="hg-sec"><h3>Lotes em estoque</h3><div class="hg-est" id="hg-est">${SPIN("Carregando estoque…")}</div></div>
            <div class="hg-sec"><h3>Previsão do tempo</h3><div class="hg-tempo" id="hg-tempo">${SPIN("Carregando previsão…")}</div></div>
          </aside>
        </div>`;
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
        const gc = document.getElementById("hg-graf-carr"); if (gc) gc.hidden = true;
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

    // 12/12/2026: ranking dos 5 empreendimentos (vendas, distratos, saldo) no período do gráfico, mais Outros e Total.
    // O rótulo da coluna reordena os 5 por ela.
    ranking(R, ano) {
      const box = document.getElementById("hg-rk");
      if (!box) return;
      const por = (ano ? R.porEmpAno : R.porEmpMes) || {};
      const ord = this._ord || "v";
      const L = Object.entries(por).map(([n, x]) => ({ n, v: x.v || 0, d: x.d || 0, s: (x.v || 0) - (x.d || 0) })).filter((x) => x.v || x.d);
      if (!L.length) { box.innerHTML = ""; return; }
      const chave = (x) => (ord === "s" ? x.s : ord === "d" ? x.d : x.v);
      L.sort((a, b) => chave(b) - chave(a) || b.v - a.v || a.n.localeCompare(b.n));
      const top = L.slice(0, 5), resto = L.slice(5);
      const soma = (A) => A.reduce((t, x) => ({ v: t.v + x.v, d: t.d + x.d, s: t.s + x.s }), { v: 0, d: 0, s: 0 });
      const fmt = (n) => Number(n).toLocaleString("pt-BR");
      const sal = (n) => `<span class="${n < 0 ? "neg" : n > 0 ? "pos" : ""}">${n > 0 ? "+" : ""}${fmt(n)}</span>`;
      // 12/12/2026: colunas de largura fixa (ordenar não desloca a tabela), posição, barrinhas e saldo em selo.
      const mx = Math.max(1, ...top.map((x) => Math.max(x.v, x.d)));
      const barra = (n, cl) => `<span class="hg-rk-num">${fmt(n)}</span><span class="hg-rk-bar ${cl}"><i style="width:${Math.max(n ? 4 : 0, n / mx * 100).toFixed(0)}%"></i></span>`;
      const lin = (nome, sub, x, cls, pos) => `<tr class="${cls || ""}"><td class="n">${pos ? `<span class="hg-rk-pos p${pos}">${pos}</span>` : `<span class="hg-rk-pos vazio"></span>`}<span class="hg-rk-nm"><b>${esc(nome)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</span></td><td class="v">${cls ? `<span class="hg-rk-num">${fmt(x.v)}</span>` : barra(x.v, "v")}</td><td class="d">${cls ? `<span class="hg-rk-num">${fmt(x.d)}</span>` : barra(x.d, "d")}</td><td class="s"><span class="hg-rk-sal ${x.s < 0 ? "neg" : x.s > 0 ? "pos" : "zero"}">${x.s > 0 ? "+" : ""}${fmt(x.s)}</span></td></tr>`;
      const th = (k, rot) => `<th class="${k}"><button type="button" data-hg-ord="${k}" class="${ord === k ? "on" : ""}">${rot}<i>▼</i></button></th>`;
      const o = soma(resto), t = soma(L);
      // 13/12/2026: lotes ainda disponíveis no estoque, discreto ao lado da cidade (mesmo nome de empreendimento do estoque).
      this._rk = [R, ano];
      const est = Estoque.disponiveis();
      const sub = (nomes, cid) => {
        if (!est) return cid;
        const ks = Object.keys(est);
        const de = (x) => {
          const k = normEmp(x);
          if (k in est) return est[k];
          const parecidos = ks.filter((e) => e.includes(k) || k.includes(e));
          return parecidos.length === 1 ? est[parecidos[0]] : null;
        };
        const vals = nomes.map(de);
        if (vals.some((v) => v === null)) return cid;
        const n = vals.reduce((tt, v) => tt + v, 0);
        const txt = n === 1 ? "1 lote em estoque" : fmt(n) + " lotes em estoque";
        return cid ? cid + " · " + txt : txt;
      };
      box.innerHTML = `<div class="hg-rk-tit"><span><span class="hg-rk-ic">🏆</span>Por empreendimento · ${ano ? "últimos 12 meses" : "mês atual"}</span><small>clique em Vendas, Distratos ou Saldo para ordenar</small></div>
        <table class="hg-rk-t"><colgroup><col><col style="width:22%"><col style="width:22%"><col style="width:96px"></colgroup><thead><tr><th>Empreendimento</th>${th("v", "Vendas")}${th("d", "Distratos")}${th("s", "Saldo")}</tr></thead>
        <tbody>${top.map((x, i) => lin(curtoEmp(x.n), sub([x.n], tituloEmp(cidadeEmp(x.n))), x, "", i + 1)).join("")}${resto.length ? lin("Outros (" + resto.length + ")", sub(resto.map((x) => x.n), ""), o, "outros") : ""}</tbody>
        <tfoot>${lin("Total", "", t, "total")}</tfoot></table>`;
      box.querySelectorAll("[data-hg-ord]").forEach((b) => { b.onclick = () => { this._ord = b.getAttribute("data-hg-ord"); this.ranking(R, ano); }; });
    },

    // 13/12/2026: gráfico refeito: barras lado a lado (positivas), saldo legível no mesmo eixo, totais e modo 12 meses / mês.
    grafico(serie, r) {
      const box = document.getElementById("hg-graf"), cv = document.getElementById("hg-graf-c");
      if (!box || !cv || typeof window.Chart !== "function" || !serie.length) return;
      box.hidden = false;
      const gc = document.getElementById("hg-graf-carr"); if (gc) gc.hidden = true;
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
      this.ranking(R, ano);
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
