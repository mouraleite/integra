/*
 * Custo da obra › clima dos próximos 15 dias (13/12/2026). Ao abrir uma obra, busca a previsão da cidade do
 * empreendimento (o nome antes do " - ", ex.: "AVARÉ - CENTRAL PARQUE II" → Avaré/SP) para o gestor ver o risco
 * de atraso por chuva.
 * - Open-Meteo, sem chave (o mesmo da previsão da Home). Modelo "best_match": junta os modelos mais precisos
 *   para a região (ECMWF, GFS, ICON…). A probabilidade de chuva vem dos conjuntos (ensembles).
 * - Confiança: 1 a 3 dias alta, 4 a 7 média, 8 a 15 só tendência.
 * - Risco para a obra: chuva forte (≥ 10 mm ou ≥ 70% com ≥ 5 mm) para terraplenagem, drenagem e pavimentação;
 *   moderado com ≥ 2 mm ou ≥ 50%.
 */
(function () {
  "use strict";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const tira = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const titulo = (t) => String(t || "").toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase()).replace(/ (De|Do|Da|Dos|Das) /g, (m) => m.toLowerCase());
  const CLIMA = (c) => {
    if (c === 0) return ["☀️", "Céu limpo"];
    if (c === 1 || c === 2) return ["🌤️", "Poucas nuvens"];
    if (c === 3) return ["☁️", "Nublado"];
    if (c === 45 || c === 48) return ["🌫️", "Neblina"];
    if (c >= 51 && c <= 57) return ["🌦️", "Garoa"];
    if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) return ["🌧️", "Chuva"];
    if (c >= 95) return ["⛈️", "Tempestade"];
    return ["🌡️", ""];
  };
  const memo = {};

  /** "AVARÉ - CENTRAL PARQUE II" → "AVARÉ". */
  function cidadeDoNome(nome) {
    const m = /^\s*([^-–]+?)\s+[-–]\s+/.exec(String(nome || ""));
    return m ? m[1].trim() : "";
  }

  async function nomeDoEmpreendimento(cc) {
    if (!window.sb || !cc) return "";
    try {
      let r = await window.sb.from("estoque_comercial").select("enterprise_name").eq("enterprise_id", String(cc)).limit(1);
      if (!(r.data && r.data[0]) && String(cc).length > 3) r = await window.sb.from("estoque_comercial").select("enterprise_name").like("enterprise_id", String(cc).slice(0, 3) + "%").limit(1);
      return (r.data && r.data[0] && r.data[0].enterprise_name) || "";
    } catch (e) { return ""; }
  }

  async function geocodificar(cidade) {
    const url = "https://geocoding-api.open-meteo.com/v1/search?count=10&language=pt&countryCode=BR&name=" + encodeURIComponent(cidade);
    const r = await fetch(url);
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    const lst = (j && j.results) || [];
    const alvo = tira(cidade);
    // Mesmo nome, de preferência em SP (onde estão as obras).
    const ok = lst.filter((x) => tira(x.name) === alvo);
    return ok.find((x) => /paulo/i.test(x.admin1 || "")) || ok[0] || lst.find((x) => /paulo/i.test(x.admin1 || "")) || lst[0] || null;
  }

  function risco(d, i) {
    const mm = Number(d.precipitation_sum[i]) || 0, p = d.precipitation_probability_max ? Number(d.precipitation_probability_max[i]) : null;
    if (mm >= 10 || (p != null && p >= 70 && mm >= 5)) return "alto";
    if (mm >= 2 || (p != null && p >= 50)) return "medio";
    return "baixo";
  }
  const confianca = (i) => (i < 3 ? "alta" : i < 7 ? "media" : "baixa");

  /** Resumo de 15 dias: dias de risco, chuva total, dias úteis afetados e a próxima janela seca (≥ 3 dias). */
  function resumo(d) {
    const n = Math.min(15, (d.time || []).length);
    let alto = 0, medio = 0, mm = 0, uteis = 0, janela = null, ini = -1;
    for (let i = 0; i < n; i++) {
      const r = risco(d, i);
      mm += Number(d.precipitation_sum[i]) || 0;
      if (r === "alto") alto++; else if (r === "medio") medio++;
      const dow = new Date(d.time[i] + "T12:00:00").getDay();
      if (r !== "baixo" && dow > 0 && dow < 6) uteis++;
      if (r === "baixo") {
        if (ini < 0) ini = i;
        if (!janela && i - ini >= 2) janela = [ini, i];
        else if (janela && janela[0] === ini) janela[1] = i;
      } else ini = -1;
    }
    return { n, alto, medio, mm: Math.round(mm), uteis, janela };
  }

  const ClimaObra = {
    cidadeDoNome, resumo, risco,
    async carregar(boxId, cc, nome) {
      const box = document.getElementById(boxId);
      if (!box) return;
      try {
        let cidade = cidadeDoNome(nome);
        if (!cidade) cidade = cidadeDoNome(await nomeDoEmpreendimento(cc));
        if (!cidade) { box.innerHTML = `<p class="clo-mu">Não identifiquei a cidade desta obra para buscar a previsão do tempo.</p>`; return; }
        const chave = tira(cidade);
        let c = memo[chave];
        if (!c || Date.now() - c.em > 3600e3) {
          try { const s = JSON.parse(sessionStorage.getItem("clima_obra_" + chave) || "null"); if (s && Date.now() - s.em < 3600e3) c = s; } catch (e) {}
        }
        if (!c || Date.now() - c.em > 3600e3) {
          const g = await geocodificar(cidade);
          if (!g) { box.innerHTML = `<p class="clo-mu">Não encontrei ${esc(titulo(cidade))} no serviço de previsão do tempo.</p>`; return; }
          const url = "https://api.open-meteo.com/v1/forecast?latitude=" + g.latitude + "&longitude=" + g.longitude
            + "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_gusts_10m_max&timezone=America%2FSao_Paulo&forecast_days=15";
          const r = await fetch(url);
          if (!r.ok) throw new Error("HTTP " + r.status);
          c = { em: Date.now(), cidade: g.name + (g.admin1 ? "/" + (/paulo/i.test(g.admin1) ? "SP" : g.admin1) : ""), dados: await r.json() };
          memo[chave] = c;
          try { sessionStorage.setItem("clima_obra_" + chave, JSON.stringify(c)); } catch (e) {}
        }
        if (document.getElementById(boxId) === box) this.pintar(box, c);
      } catch (e) {
        console.warn("[clima obra]", e);
        box.innerHTML = `<p class="clo-mu">Não foi possível carregar a previsão do tempo agora.</p>`;
      }
    },
    pintar(box, c) {
      const d = c.dados && c.dados.daily;
      if (!d || !d.time) { box.innerHTML = `<p class="clo-mu">Sem previsão para esta cidade.</p>`; return; }
      const R = resumo(d);
      const fmtD = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
      const sem = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
      const maxMm = Math.max(10, ...d.precipitation_sum.slice(0, R.n).map((x) => Number(x) || 0));
      const dias = d.time.slice(0, R.n).map((t, i) => {
        const [ic, txt] = CLIMA(d.weather_code[i]);
        const mm = Number(d.precipitation_sum[i]) || 0, p = d.precipitation_probability_max ? d.precipitation_probability_max[i] : null;
        const rk = risco(d, i), cf = confianca(i);
        const fds = [0, 6].includes(new Date(t + "T12:00:00").getDay());
        return `<div class="clo-dia rk-${rk} cf-${cf}${fds ? " fds" : ""}" title="${esc(txt)} · ${mm.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mm · chance ${p == null ? "–" : p + "%"} · rajadas ${Math.round(d.wind_gusts_10m_max ? d.wind_gusts_10m_max[i] : 0)} km/h · confiança ${cf === "media" ? "média" : cf}">
          <span class="clo-sem">${i === 0 ? "Hoje" : esc(sem(t))}</span><span class="clo-data">${fmtD(t)}</span>
          <span class="clo-ic">${ic}</span>
          <span class="clo-t"><b>${Math.round(d.temperature_2m_max[i])}°</b> ${Math.round(d.temperature_2m_min[i])}°</span>
          <span class="clo-chuva"><i style="height:${Math.max(mm > 0 ? 6 : 0, mm / maxMm * 100).toFixed(0)}%"></i></span>
          <span class="clo-mm">${mm >= 0.5 ? mm.toLocaleString("pt-BR", { maximumFractionDigits: 0 }) + " mm" : "–"}</span>
          <span class="clo-p">${p == null ? "" : "💧" + p + "%"}</span></div>`;
      }).join("");
      const janela = R.janela ? fmtD(d.time[R.janela[0]]) + " a " + fmtD(d.time[R.janela[1]]) : "nenhuma nos 15 dias";
      const tom = R.alto >= 3 || R.uteis >= 5 ? "ruim" : R.alto || R.medio >= 3 ? "atencao" : "bom";
      const frase = tom === "ruim" ? "Risco alto de atraso: planeje serviços que não dependem do tempo nos dias marcados."
        : tom === "atencao" ? "Alguns dias de chuva: concentre terraplenagem, drenagem e pavimentação nos dias secos."
          : "Tempo favorável para a obra nos próximos dias.";
      box.innerHTML = `<div class="clo-cab"><div><b>🌦️ Clima na obra · próximos 15 dias</b><small>${esc(c.cidade)} · atualizado ${new Date(c.em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</small></div>
          <span class="clo-selo ${tom}">${esc(frase)}</span></div>
        <div class="clo-kpis">
          <div class="clo-k ${R.alto ? "ruim" : ""}"><small>Dias de chuva forte</small><b>${R.alto}</b><i>≥ 10 mm ou chance alta</i></div>
          <div class="clo-k ${R.medio ? "atencao" : ""}"><small>Dias de chuva moderada</small><b>${R.medio}</b><i>≥ 2 mm ou chance ≥ 50%</i></div>
          <div class="clo-k ${R.uteis >= 5 ? "ruim" : ""}"><small>Dias úteis em risco</small><b>${R.uteis}</b><i>de ${d.time.slice(0, R.n).filter((t) => ![0, 6].includes(new Date(t + "T12:00:00").getDay())).length} dias úteis</i></div>
          <div class="clo-k"><small>Chuva prevista</small><b>${R.mm} mm</b><i>soma dos 15 dias</i></div>
          <div class="clo-k bom"><small>Próxima janela seca</small><b class="clo-jan">${esc(janela)}</b><i>3 ou mais dias sem chuva</i></div>
        </div>
        <div class="clo-dias">${dias}</div>
        <div class="clo-leg"><span><i class="rk-alto"></i>Risco alto</span><span><i class="rk-medio"></i>Moderado</span><span><i class="rk-baixo"></i>Baixo</span>
          <span class="clo-cf">Confiança: dias 1–3 alta · 4–7 média · 8–15 tendência (mais clara)</span><span class="clo-fonte">Fonte: Open-Meteo (ECMWF, GFS e outros modelos)</span></div>`;
    }
  };
  window.ClimaObra = ClimaObra;
})();
