/* SDR › Reativação de carteira (14/12/2026).
   O SDR escolhe um empreendimento com lotes disponíveis hoje, um raio em km e a faixa de score, e o Integra traz os
   clientes que já compraram da Moura Leite e moram nas cidades dentro desse raio: são os clientes em potencial
   para aquele produto.
   - Localização: pela cidade do endereço do cliente no Sienge (centro da cidade, geocodificado uma vez e guardado
     em settings/sdr_cidades_geo). A distância é em linha reta entre a cidade do cliente e a cidade do empreendimento.
   - Score e veredito: a mesma conta da Black list (BlackListApp.diagnosticoRapido), com o mesmo cache de 7 dias por
     cidade (settings/black_list_cidade_*). Quem já foi consultado lá aparece na hora; o resto é consultado no Sienge.
   - Nunca entra quem é "Não vender" (black list, sub judice, atraso hoje, score abaixo de 450). */
(function () {
  const ROOT = "sdr-reativacao-root";
  const CH_REGRAS = "integra-sdr-reativacao-regras-v1";
  const CH_BUSCA = "integra-sdr-reativacao-ultima-v1";
  const GEO = "sdr_cidades_geo";
  const BL = () => window.BlackListApp;
  const U = () => (BL() && BL().util) || {};
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (x) => String(x || "").toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
  const toast = (t, tipo) => (U().toast ? U().toast(t, tipo) : alert(t));
  const km = (a, b) => {
    const R = 6371, rad = (g) => g * Math.PI / 180;
    const dLa = rad(b[0] - a[0]), dLo = rad(b[1] - a[1]);
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };
  const FAIXAS = [["exc", "Excelente", "800+", 800, 1001], ["bom", "Bom", "650 a 799", 650, 800], ["reg", "Regular", "450 a 649", 450, 650]];
  const ORDEM_FX = ["reg", "bom", "exc"]; // do pior para o melhor: escolher uma faixa inclui as melhores
  const aPartirDe = (k) => { const i = ORDEM_FX.indexOf(k); return i < 0 ? ["bom", "exc"] : ORDEM_FX.slice(i); };
  const faixaMin = (l) => ORDEM_FX.find((k) => (l || []).includes(k)) || "bom";
  // 15/12/2026: perfil do público (idade, sexo e estado civil do cadastro do Sienge).
  const IDADES = [["18-29", "18 a 29", 0, 29], ["30-39", "30 a 39", 30, 39], ["40-49", "40 a 49", 40, 49], ["50-59", "50 a 59", 50, 59], ["60+", "60 ou mais", 60, 200]];
  const SEXOS = [["", "Todos"], ["F", "Feminino"], ["M", "Masculino"]];
  const CIVIS = [["solteiro", "Solteiro(a)"], ["casado", "Casado(a) / união estável"], ["divorciado", "Divorciado(a) / separado(a)"], ["viuvo", "Viúvo(a)"]];
  const idadeDe = (d) => { if (!d) return null; const n = new Date(String(d).slice(0, 10) + "T12:00:00"); if (isNaN(n)) return null; const h = new Date(); let a = h.getFullYear() - n.getFullYear(); if (h.getMonth() < n.getMonth() || (h.getMonth() === n.getMonth() && h.getDate() < n.getDate())) a--; return a >= 0 && a < 120 ? a : null; };
  const sexoDe = (s) => { const t = String(s || "").trim().toUpperCase(); return t.startsWith("F") ? "F" : t.startsWith("M") ? "M" : ""; };
  const civilDe = (s) => { const t = String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); return /casad|uniao/.test(t) ? "casado" : /solteir/.test(t) ? "solteiro" : /divorc|separad/.test(t) ? "divorciado" : /viuv/.test(t) ? "viuvo" : ""; };
  const perfilTxt = (x) => [x.idade != null ? x.idade + " anos" : "", x.sexo === "F" ? "feminino" : x.sexo === "M" ? "masculino" : "", (CIVIS.find((c) => c[0] === x.civil) || [])[1] || ""].filter(Boolean).join(" · ");
  const faixaIdade = (a) => { if (a == null) return ""; const f = IDADES.find((x) => a >= x[2] && a <= x[3]); return f ? f[0] : ""; };
  const faixaDe = (s) => { const f = FAIXAS.find((x) => s >= x[3] && s < x[4]); return f ? f[0] : ""; };
  const RAIOS = [10, 20, 30, 50, 80, 120, 200];
  const UFS = { AC: "Acre", AL: "Alagoas", AP: "Amapá", AM: "Amazonas", BA: "Bahia", CE: "Ceará", DF: "Distrito Federal", ES: "Espírito Santo", GO: "Goiás", MA: "Maranhão", MT: "Mato Grosso", MS: "Mato Grosso do Sul", MG: "Minas Gerais", PA: "Pará", PB: "Paraíba", PR: "Paraná", PE: "Pernambuco", PI: "Piauí", RJ: "Rio de Janeiro", RN: "Rio Grande do Norte", RS: "Rio Grande do Sul", RO: "Rondônia", RR: "Roraima", SC: "Santa Catarina", SP: "São Paulo", SE: "Sergipe", TO: "Tocantins" };
  const fone = (p) => {
    const l = Array.isArray(p) ? p : [];
    const ok = l.find((x) => x && (x.main === true || x.main === "true")) || l[0];
    const n = ok ? String(ok.number || ok.phoneNumber || ok.phone || "").replace(/\D/g, "") : "";
    if (!n) return "";
    const d = n.length > 11 ? n.slice(-11) : n;
    return d.length === 11 ? d.replace(/(\d{2})(\d{5})(\d{4})/, "($1) $2-$3") : d.length === 10 ? d.replace(/(\d{2})(\d{4})(\d{4})/, "($1) $2-$3") : d;
  };

  // Centros de custo do tipo Incorporação (Financeiro › Centros de custo), lidos uma vez.
  let _incorp = null;
  const incorporacoes = async () => {
    if (_incorp) return _incorp;
    try { const r = await window.sb.from("centros_custo").select("id, tipo_cc").ilike("tipo_cc", "incorpora%"); _incorp = new Set(((r && r.data) || []).map((x) => String(x.id))); }
    catch (e) { _incorp = new Set(); }
    return _incorp;
  };
  const CSS = `
#${ROOT} { display: flex; flex-direction: column; gap: 14px; }
#${ROOT} .rc-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px 18px; box-shadow: 0 1px 3px rgba(15,23,42,.05); }
#${ROOT} .rc-card h3 { margin: 0 0 4px; font-size: 1rem; color: #105436; display: flex; align-items: center; gap: 8px; }
#${ROOT} .rc-card h3 b { display: inline-flex; width: 22px; height: 22px; border-radius: 50%; background: #105436; color: #fff; font-size: .75rem; align-items: center; justify-content: center; }
#${ROOT} .rc-sub { color: #64748b; font-size: .82rem; margin: 0 0 12px; }
#${ROOT} .rc-grid { display: grid; grid-template-columns: minmax(280px, 1.2fr) repeat(2, minmax(220px, 1fr)); gap: 18px; align-items: end; }
#${ROOT} .rc-campo label { display: block; font-weight: 700; font-size: .82rem; color: #334155; margin-bottom: 6px; }
#${ROOT} .rc-campo .rc-val { float: right; color: #105436; font-weight: 800; }
#${ROOT} .rc-campo input[type=range] { width: 100%; accent-color: #105436; }
#${ROOT} .rc-escala { display: flex; justify-content: space-between; color: #94a3b8; font-size: .7rem; }
#${ROOT} .rc-chips { display: flex; gap: 6px; flex-wrap: wrap; }
#${ROOT} .rc-chip { border: 1px solid #cbd5e1; background: #fff; border-radius: 999px; padding: 5px 12px; font-size: .8rem; cursor: pointer; color: #334155; }
#${ROOT} .rc-chip.on { background: #105436; border-color: #105436; color: #fff; }
#${ROOT} .rc-acoes { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-top: 14px; }
#${ROOT} .rc-kpis { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; }
#${ROOT} .rc-kpi { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 12px; }
#${ROOT} .rc-kpi span { display: block; font-size: .72rem; color: #64748b; text-transform: uppercase; font-weight: 700; letter-spacing: .02em; }
#${ROOT} .rc-kpi strong { font-size: 1.35rem; color: #105436; }
#${ROOT} .rc-hero { background: linear-gradient(135deg, #105436, #1b8253); color: #fff; border-radius: 12px; padding: 16px 18px; display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; align-items: center; }
#${ROOT} .rc-hero h2 { margin: 0; font-size: 1.15rem; }
#${ROOT} .rc-hero p { margin: 4px 0 0; opacity: .9; font-size: .85rem; }
#${ROOT} .rc-hero .rc-n { font-size: 2rem; font-weight: 800; line-height: 1; text-align: right; }
#${ROOT} .rc-hero .rc-n small { display: block; font-size: .75rem; font-weight: 600; opacity: .85; }
#${ROOT} .rc-cids { display: flex; gap: 6px; flex-wrap: wrap; }
#${ROOT} .rc-cid { background: #f1f5f9; border-radius: 8px; padding: 4px 9px; font-size: .78rem; color: #334155; }
#${ROOT} .rc-cid.ok { background: #e8f5ee; color: #105436; }
#${ROOT} .rc-cid.run { background: #fff7ed; color: #b45309; }
#${ROOT} .rc-bar { font-family: monospace; letter-spacing: -1px; }
#${ROOT} .rc-nome { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#${ROOT} .rc-nome small { display: block; color: #64748b; font-size: .74rem; }
#${ROOT} .rc-vazio { color: #64748b; padding: 14px; text-align: center; }
#${ROOT} .rc-aviso { background: #fffbeb; border: 1px solid #fde68a; color: #92400e; border-radius: 10px; padding: 9px 12px; font-size: .82rem; }
#${ROOT} .rc-topo { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; flex-wrap: wrap; margin-bottom: 4px; }
/* 15/12/2026: o Buscar fica sempre no mesmo lugar (canto direito); o Parar entra à esquerda dele, sem quebrar a linha. */
#${ROOT} .rc-topo { flex-wrap: nowrap; }
#${ROOT} .rc-topo > div:first-child { flex: 1; min-width: 0; }
#${ROOT} .rc-topo > .rc-acoes { margin-top: 0; flex: 0 0 auto; flex-wrap: nowrap; justify-content: flex-end; }
/* 15/12/2026: lugar fixo para "Última busca"/Parar e largura fixa no botão: nada se mexe ao buscar. */
#${ROOT} .rc-acoes .rc-slot { display: inline-flex; justify-content: flex-end; align-items: center; width: 170px; }
#${ROOT} #rc-buscar { min-width: 172px; justify-content: center; }
#${ROOT} .rc-linha { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 7px 0; border-top: 1px solid #f1f5f9; }
#${ROOT} .rc-rot { width: 110px; flex: none; font-weight: 700; font-size: .8rem; color: #334155; }
#${ROOT} .rc-sel { flex: 1; min-width: 260px; max-width: none; height: 38px; }
#${ROOT} .rc-chip small { opacity: .7; font-size: .72rem; } #${ROOT} .rc-chip em { font-style: normal; font-weight: 800; margin-left: 2px; }
#${ROOT} button.rc-kpi { text-align: left; font: inherit; cursor: default; }
#${ROOT} .rc-kpi.is-btn { cursor: pointer; } #${ROOT} .rc-kpi.is-btn:hover { border-color: #105436; }
#${ROOT} .rc-kpi.on { background: #e8f5ee; border-color: #105436; box-shadow: inset 0 0 0 1px #105436; }
#${ROOT} .rc-barra { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 8px; }
#${ROOT} .rc-barra input { max-width: 440px; height: 36px; }
#${ROOT} .rc-cids { margin-bottom: 10px; }
#${ROOT} button.rc-cid { border: 1px solid transparent; cursor: pointer; font: inherit; font-size: .78rem; }
#${ROOT} button.rc-cid b { margin-left: 4px; color: #105436; } #${ROOT} button.rc-cid:disabled { opacity: .45; cursor: default; }
#${ROOT} button.rc-cid.on { background: #105436; color: #fff; } #${ROOT} button.rc-cid.on b { color: #fff; }
#${ROOT} .rc-th { cursor: pointer; user-select: none; }
#${ROOT} .rc-fx { display: inline-block; color: #fff; font-size: .7rem; font-weight: 700; border-radius: 999px; padding: 1px 8px; }
#${ROOT} .rc-como { color: #475569; font-size: .88rem; }
#${ROOT} .rc-sbar { display: flex; flex: 1; max-width: none; height: 42px; border-radius: 8px; overflow: hidden; gap: 2px; }
#${ROOT} .rc-sseg { border: 0; background: color-mix(in srgb, var(--cor) 20%, #fff); color: var(--cor); display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 0 4px; cursor: pointer; min-width: 0; font: inherit; transition: opacity .15s; }
#${ROOT} .rc-sseg span { font-size: .78rem; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
#${ROOT} .rc-sseg small { font-size: .68rem; opacity: .9; }
#${ROOT} .rc-sseg.on { background: var(--cor); color: #fff; box-shadow: inset 0 -3px 0 rgba(0,0,0,.25); }
#${ROOT} .rc-sseg.min { box-shadow: inset 0 0 0 3px rgba(255,255,255,.85), inset 0 -3px 0 rgba(0,0,0,.25); }
#${ROOT} .rc-sseg.min span::before { content: "≥ "; }
#${ROOT} .rc-sseg.off { background: color-mix(in srgb, var(--cor) 10%, #fff); color: color-mix(in srgb, var(--cor) 60%, #fff); cursor: not-allowed; }
#${ROOT} .rc-fgrid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(360px, 42%); gap: 20px; align-items: stretch; }
#${ROOT} .rc-mapa-col { display: flex; flex-direction: column; min-height: 100%; }
#${ROOT} .rc-mapa-col #rc-mapa-slot { flex: 1; display: flex; flex-direction: column; } #${ROOT} .rc-mapa-col #rc-mapa-slot > .rc-mapa { flex: 1; }
#${ROOT} .rc-mapa { height: auto; min-height: 400px; border-radius: 10px; border: 1px solid #e2e8f0; overflow: hidden; }
#${ROOT} .rc-mapa-leg { font-size: .8rem; color: #475569; margin-top: 6px; }
#${ROOT} .rc-raio { display: flex; align-items: center; gap: 12px; flex: 1; max-width: none; }
#${ROOT} .rc-raio input { flex: 1; accent-color: #105436; height: 6px; }
#${ROOT} .rc-raio b { min-width: 64px; font-size: .95rem; color: #105436; }
@media (max-width: 1250px) { #${ROOT} .rc-fgrid { grid-template-columns: 1fr; } }
@media (max-width: 1100px) { #${ROOT} .rc-grid { grid-template-columns: 1fr; } #${ROOT} .rc-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
`;

  const App = {
    emps: null, empsErro: "", cidades: null, geo: null,
    regras: { emp: "", raio: 50, faixas: ["exc", "bom"], publico: "todos", quitMin: 0, idades: [], sexo: "", civis: [] },
    vis: { q: "", ver: "", cid: "", ord: "score", desc: true },
    rodando: false, cancelar: false, rel: null, alvo: null, prog: { cid: 0, cids: 0, feitos: 0, total: 0, atual: "" },

    raiz() { return document.getElementById(ROOT); },
    lerRegras() { try { const g = JSON.parse(localStorage.getItem(CH_REGRAS) || "null"); if (g) Object.assign(this.regras, g); } catch (e) {} },
    salvarRegras() { try { localStorage.setItem(CH_REGRAS, JSON.stringify(this.regras)); } catch (e) {} },
    /* 15/12/2026: a última busca fica guardada neste navegador e volta ao abrir a tela (sem buscar todo mundo de novo). */
    guardarBusca() {
      try {
        if (!this.alvo || !Array.isArray(this.rel)) return;
        const enxuto = (x) => { const o = {}; Object.keys(x).forEach((k) => { const v = x[k]; if (v == null) return; const t = typeof v; if (t !== "object") { o[k] = v; return; } const j = JSON.stringify(v); if (j.length <= 1500) o[k] = v; }); return o; };
        const a = this.alvo;
        const dados = { em: Date.now(), alvo: { emp: a.emp, cidade: a.cidade, raio: a.raio, semGeo: a.semGeo, cids: (a.cids || []).map((c) => Object.assign({}, c, { st: c.st === "run" ? "" : c.st })) }, rel: this.rel.map(enxuto) };
        const txt = JSON.stringify(dados);
        if (txt.length > 4500000) return;
        localStorage.setItem(CH_BUSCA, txt);
        this.buscaEm = dados.em;
      } catch (e) { console.warn("[Reativação] não guardei a busca:", e && e.message); }
    },
    lerBusca() {
      try {
        const d = JSON.parse(localStorage.getItem(CH_BUSCA) || "null");
        if (!d || !d.alvo || !Array.isArray(d.rel)) return;
        this.alvo = d.alvo; this.rel = d.rel; this.buscaEm = d.em || 0;
      } catch (e) {}
    },

    /* Empreendimentos com lote disponível hoje (mesma regra da Home: D sem contrato, sem área bruta). */
    async carregarEmps() {
      const por = {};
      for (let de = 0; de < 40000; de += 1000) {
        const r = await window.sb.from("estoque_comercial").select("enterprise_name, enterprise_id, commercial_stock, area, rel_fin, quitado").order("id").range(de, de + 999);
        if (r.error) throw r.error;
        (r.data || []).forEach((l) => {
          if ((Number(l.area) || 0) >= 20000) return;
          const raw = String(l.commercial_stock || "").trim().toUpperCase();
          const rel = String(l.rel_fin || "").toLowerCase();
          const vendido = l.quitado === true || ["quitado", "adimplente", "inadimplente"].includes(rel) || raw === "T" || raw === "O";
          const id = String(l.enterprise_id || "");
          if (!id) return;
          const e = por[id] || (por[id] = { id, nome: String(l.enterprise_name || id).replace(/\s+/g, " ").trim(), d: 0, total: 0 });
          e.total++;
          if (!vendido && raw === "D") e.d++;
        });
        if (!r.data || r.data.length < 1000) break;
      }
      // 14/12/2026: incorporação (tipo do centro de custo) não entra: o SDR só oferece lotes de loteamento.
      const incorp = await incorporacoes();
      this.emps = Object.values(por).filter((e) => e.d > 0 && !incorp.has(e.id)).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    },
    cidadeDoEmp(e) {
      const p = String((e && e.nome) || "").split(" - ");
      return p.length > 1 ? p[0].trim() : "";
    },

    /* Cidades dos clientes (cidade + UF do 1º endereço) com a contagem. */
    async carregarCidades() {
      // 17/12/2026: guarda no navegador (24 h) a cidade de cada cliente, só com os ids: a busca seguinte não relê os 60 mil.
      const CH = "rc_cidades_ids_v1";
      try {
        const c = JSON.parse(localStorage.getItem(CH) || "null");
        if (c && c.em > Date.now() - 864e5 && Array.isArray(c.l) && c.l.length) {
          this.cidades = c.l.map((x) => ({ k: x[0], c: x[0].split("|")[0], uf: x[0].split("|")[1], n: x[1].length, ids: x[1] }));
          return;
        }
      } catch (e) {}
      const cont = {}, idsDe = {};
      const h = await window.sb.from("sienge_customers").select("id", { count: "exact", head: true });
      const total = Math.min(60000, (h && h.count) || 60000), pags = [];
      for (let de = 0; de < total; de += 1000) pags.push(de);
      const ler = async (de) => {
        const r = await window.sb.from("sienge_customers").select("id, cidade:addresses->0->>city, uf:addresses->0->>state").order("id").range(de, de + 999);
        if (r.error) throw r.error;
        (r.data || []).forEach((x) => { const c = norm(x.cidade); if (!c) return; const k = c + "|" + norm(x.uf).slice(0, 2); cont[k] = (cont[k] || 0) + 1; (idsDe[k] || (idsDe[k] = [])).push(x.id); });
      };
      for (let i = 0; i < pags.length; i += 8) await Promise.all(pags.slice(i, i + 8).map(ler));
      this.cidades = Object.keys(cont).map((k) => ({ k, c: k.split("|")[0], uf: k.split("|")[1], n: cont[k], ids: idsDe[k] || [] }));
      try { localStorage.setItem(CH, JSON.stringify({ em: Date.now(), l: this.cidades.map((x) => [x.k, x.ids]) })); } catch (e) {}
    },

    /* Centro de cada cidade (Open-Meteo), guardado para todos em settings/sdr_cidades_geo. */
    async lerGeo() {
      if (this.geo) return this.geo;
      try { const s = await DadosNucleo.lerSetting(GEO); const d = s && s.exists && s.exists() && s.data(); this.geo = (d && d.cidades) || {}; } catch (e) { this.geo = {}; }
      return this.geo;
    },
    async geocodificar(cidade, uf) {
      const r = await fetch("https://geocoding-api.open-meteo.com/v1/search?count=10&language=pt&countryCode=BR&name=" + encodeURIComponent(cidade));
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json();
      const lst = ((j && j.results) || []).filter((x) => norm(x.name) === norm(cidade));
      const est = UFS[uf] ? norm(UFS[uf]) : "";
      const g = (est && lst.find((x) => norm(x.admin1) === est)) || lst.find((x) => /PAULO/.test(norm(x.admin1))) || lst[0];
      return g ? [Math.round(g.latitude * 1e4) / 1e4, Math.round(g.longitude * 1e4) / 1e4] : null;
    },
    async garantirGeo(chaves, aoAndar) {
      const geo = await this.lerGeo();
      const falta = chaves.filter((k) => !(k in geo));
      if (!falta.length) return geo;
      let i = 0, feitos = 0;
      const trab = async () => {
        while (i < falta.length) {
          const k = falta[i++];
          const [c, uf] = k.split("|");
          try { geo[k] = await this.geocodificar(c, uf); } catch (e) { /* tenta de novo na próxima vez */ }
          feitos++; if (aoAndar) aoAndar(feitos, falta.length);
        }
      };
      await Promise.all([trab(), trab(), trab(), trab()]);
      try { await DadosNucleo.gravarSetting(GEO, { cidades: geo, em: new Date().toISOString() }); } catch (e) { console.warn("[Reativação] geo", e); }
      return geo;
    },

    empAtual() { return (this.emps || []).find((e) => e.id === this.regras.emp) || null; },

    /* Busca: cidades no raio → clientes que já compraram → score (cache da Black list ou Sienge). */
    async buscar() {
      if (this.rodando) return;
      const B = BL();
      if (!B || typeof B.diagnosticoRapido !== "function") return toast("A Black list ainda não carregou. Atualize a página.", "error");
      const e = this.empAtual();
      if (!e) return toast("Escolha um empreendimento.", "error");
      const cidEmp = this.cidadeDoEmp(e);
      if (!cidEmp) return toast("Não achei a cidade do empreendimento pelo nome (" + e.nome + ").", "error");
      this.salvarRegras();
      this.rodando = true; this.cancelar = false; this.rel = []; this.alvo = null; this.vis = { q: "", ver: "", cid: "", ord: "score", desc: true };
      this.prog = { cid: 0, cids: 0, feitos: 0, total: 0, atual: "Localizando as cidades…" };
      this.render();
      try {
        if (!B.lista || !B.lista.em) { try { await B.carregarLista(); } catch (x) {} }
        if (!this.cidades) { this.prog.atual = "Lendo as cidades dos clientes…"; this.pintarProg(); await this.carregarCidades(); }
        const kEmp = norm(cidEmp) + "|SP";
        const geo = await this.garantirGeo([kEmp].concat(this.cidades.map((x) => x.k)), (f, t) => { this.prog.atual = "Localizando as cidades no mapa (" + f + " de " + t + ", só na primeira vez)…"; this.pintarProg(); });
        const centro = geo[kEmp];
        if (!centro) throw new Error("não localizei a cidade " + cidEmp + " no mapa");
        const raio = Number(this.regras.raio) || 50;
        const cids = this.cidades.filter((x) => geo[x.k]).map((x) => Object.assign({}, x, { km: km(centro, geo[x.k]) }))
          .filter((x) => x.km <= raio).sort((a, b) => a.km - b.km);
        const semGeo = this.cidades.filter((x) => !geo[x.k]).length;
        this.alvo = { emp: e, cidade: cidEmp, raio, cids, semGeo };
        this.prog.cids = cids.length;
        // 17/12/2026: 3 cidades ao mesmo tempo no Supabase; o score do Sienge vai numa fila única com 6 consultas juntas.
        this._fila = []; this._filaFim = false; this._salvar = {};
        const pool = Promise.all([0, 1, 2, 3, 4, 5].map(() => this.trabalharFila()));
        let ic = 0;
        const porCidade = async () => {
          while (ic < cids.length && !this.cancelar) {
            const cx = cids[ic++];
            cx.st = "run"; this.prog.cid++; this.prog.atual = cx.c + " (" + Math.round(cx.km) + " km)";
            this.renderSemFoco();
            await this.processarCidade(cx);
            cx.st = "ok";
          }
        };
        try { await Promise.all([porCidade(), porCidade(), porCidade()]); }
        finally { this._filaFim = true; await pool; await this.gravarCachesCidades(); }
      } catch (err) { toast("Não consegui buscar: " + (err.message || err), "error"); }
      this.rodando = false;
      this.guardarBusca();
      this.render();
    },

    async processarCidade(cx) {
      const B = BL();
      const ids = (cx.ids || []).map(String);
      const blocos = [];
      for (let i = 0; i < ids.length; i += 300) blocos.push(ids.slice(i, i + 300));
      const clientes = [], E = {};
      const lerCli = async (b) => {
        const r = await window.sb.from("sienge_customers").select("id, name, cpf, cnpj, is_subjudice, phones, birth_date, sex, civil_status").in("id", b);
        if (r.error) throw r.error;
        (r.data || []).forEach((x) => clientes.push(x));
      };
      const lerEst = async (b) => {
        const r = await window.sb.from("estoque_comercial").select("customer_id, kpi_vencidas, rel_fin, quitado").in("customer_id", b).limit(5000);
        if (r.error) throw r.error;
        (r.data || []).forEach((l) => {
          const k = E[String(l.customer_id)] || (E[String(l.customer_id)] = { q: 0, a: 0, v: 0, d: 0 });
          const rf = String(l.rel_fin || "");
          if (/distrat/i.test(rf)) k.d++;
          else if (l.quitado === true || /quitado/i.test(rf)) k.q++;
          else if (Number(l.kpi_vencidas) > 0) k.v++;
          else k.a++;
        });
      };
      // Primeiro o estoque (só quem já comprou interessa); depois o cadastro só desses clientes.
      for (let i = 0; i < blocos.length; i += 4) await Promise.all(blocos.slice(i, i + 4).map(lerEst));
      const compradores = ids.filter((id) => E[id]);
      const bc = [];
      for (let i = 0; i < compradores.length; i += 300) bc.push(compradores.slice(i, i + 300));
      for (let i = 0; i < bc.length; i += 4) await Promise.all(bc.slice(i, i + 4).map(lerCli));
      const salvo = await B.lerCacheCidade(cx.c);
      this._salvar[cx.c] = { base: salvo, novos: {}, mudou: 0 };
      const lim = Date.now() - 7 * 864e5;
      clientes.forEach((x) => {
        const id = String(x.id), e = E[id];
        if (!e) return; // só quem já comprou
        // Não vender direto: fica de fora sem consultar o Sienge.
        if (B.naLista(id) || x.is_subjudice || e.v) return;
        const row = { id, name: x.name, cpf: x.cpf, cnpj: x.cnpj, fone: fone(x.phones), cidade: cx.c, uf: cx.uf, km: cx.km, quitados: e.q, emDia: e.a, atraso: e.v, distratos: e.d, idade: idadeDe(x.birth_date), sexo: sexoDe(x.sex), civil: civilDe(x.civil_status) };
        const s = salvo[id];
        if (s && s.t >= lim && s.nv && s.nv !== "?") { Object.assign(row, B.deCache(s)); this.rel.push(row); return; }
        row.nivel = "?"; this.rel.push(row); this._fila.push(row);
        this.prog.total++;
      });
      this.renderSemFoco();
    },

    /** Consulta de score no Sienge: fila única de todas as cidades (6 trabalhadores). */
    async trabalharFila() {
      const B = BL(), u = U();
      for (;;) {
        if (this.cancelar) return;
        const row = this._fila.shift();
        if (!row) { if (this._filaFim) return; await new Promise((r) => setTimeout(r, 120)); continue; }
        try {
          const d = await B.diagnosticoRapido(row.id);
          if (u.guardarScore) u.guardarScore(row.id, row.name, d.score, d.nivel);
          Object.assign(row, d);
          const sv = this._salvar[row.cidade];
          if (sv && d.nivel && d.nivel !== "?") { sv.novos[row.id] = B.paraCache(d); sv.mudou++; }
        } catch (e) { row.erro = String(e.message || e); }
        this.prog.feitos++;
        if (this.prog.feitos % 8 === 0) this.renderSemFoco(); else this.pintarProg();
      }
    },

    async gravarCachesCidades() {
      const B = BL();
      for (const c of Object.keys(this._salvar || {})) {
        const sv = this._salvar[c];
        if (sv && sv.mudou) { try { await B.salvarCacheCidade(c, Object.assign({}, sv.base, sv.novos)); } catch (e) { console.warn("[Reativação] cache", c, e); } }
      }
      this._salvar = {};
    },

    /* Filtro das regras sobre o que já foi consultado (mexer na régua não consulta de novo). */
    filtrados() {
      const g = this.regras;
      return (this.rel || []).filter((x) => {
        if (x.nivel === "nao") return false;
        if (x.km > g.raio) return false;
        if (g.publico === "quitaram" && !(x.quitados > 0)) return false;
        if (g.publico === "emdia" && !(x.emDia > 0)) return false;
        if (g.publico === "semlote" && (x.emDia > 0 || x.atraso > 0)) return false;
        if (Number(g.quitMin) > 0 && !((Number(x.quitados) || 0) >= Number(g.quitMin))) return false;
        if ((g.idades || []).length && !g.idades.includes(faixaIdade(x.idade))) return false;
        if (g.sexo && x.sexo !== g.sexo) return false;
        if ((g.civis || []).length && !g.civis.includes(x.civil)) return false;
        if (x.nivel === "?") return false;
        if (x.score == null) return false;
        return (g.faixas || []).includes(faixaDe(x.score));
      }).sort((a, b) => (b.score - a.score) || (a.km - b.km));
    },
    // 14/12/2026: filtros da tabela (busca, veredito, cidade e ordem) agem na hora sobre o resultado, sem nova consulta.
    visiveis() {
      const v = this.vis, q = norm(v.q);
      const L = this.filtrados().filter((x) => (!v.ver || x.nivel === v.ver) && (!v.cid || norm(x.cidade) === v.cid)
        && (!q || norm(x.name + " " + (x.fone || "") + " " + x.cidade).includes(q) || String(x.fone || "").replace(/\D/g, "").includes(q.replace(/\D/g, "") || "##")));
      const k = v.ord, f = v.desc ? -1 : 1;
      const val = (x) => (k === "nome" ? norm(x.name) : k === "cidade" ? norm(x.cidade) : k === "km" ? x.km : x.score);
      return L.sort((a, b) => { const A = val(a), B = val(b); return (A < B ? -1 : A > B ? 1 : 0) * f; });
    },

    // 17/12/2026: Excel no padrão do Integra (ExcelJS): título, critérios, resumo por faixa, cabeçalho verde,
    // linhas zebradas, faixa e veredito coloridos, painel congelado e filtro. Sem o ExcelJS, cai no formato simples.
    async exportar() {
      const u = U(), L = this.visiveis(), a = this.alvo || {};
      if (!L.length) return;
      const nomeEmp = (a.emp && a.emp.nome) || "";
      const faixaTxt = (FAIXAS.find((f) => f[0] === faixaMin(this.regras.faixas)) || [])[1] || "";
      const hoje = new Date().toLocaleDateString("pt-BR");
      const linhas = L.map((x) => ({ cli: x.name, doc: u.doc ? u.doc(x) : "", fone: x.fone || "", cid: x.cidade + (x.uf ? "/" + x.uf : ""), km: Math.round(x.km), idade: x.idade != null ? x.idade : "",
        sexo: x.sexo === "F" ? "Feminino" : x.sexo === "M" ? "Masculino" : "", civil: (CIVIS.find((c) => c[0] === x.civil) || [])[1] || "", score: x.score,
        faixa: x.faixa && x.faixa.nome ? x.faixa.nome : (u.faixaSc && u.faixaSc(x.score) ? u.faixaSc(x.score).nome : ""), ver: x.veredito || "",
        hist: u.lotesTxt ? u.lotesTxt(x) : "", obs: (x.obs || []).concat(x.pendencias || []).join(" | ") }));
      const arq = "Reativacao-carteira-" + String(nomeEmp).replace(/[^\w]+/g, "-").slice(0, 40) + "-" + new Date().toISOString().slice(0, 10) + ".xlsx";
      if (!window.ExcelJS) {
        if (typeof XLSX === "undefined") return toast("A exportação para Excel não carregou. Atualize a página.", "error");
        const ws = XLSX.utils.json_to_sheet(linhas);
        const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Reativação");
        return XLSX.writeFile(wb, arq);
      }
      const VERDE = "FF105436", CINZA = "FF64748B";
      const COR_FAIXA = { Excelente: "FF15803D", Bom: "FF65A30D", Regular: "FFCA8A04", "Atenção": "FFEA580C", "Risco alto": "FFB91C1C" };
      const COR_VER = (v) => (/pode vender/i.test(v) ? "FF15803D" : /n[aã]o vender|bloque/i.test(v) ? "FFB91C1C" : /cautela|aten|an[aá]lise|consult/i.test(v) ? "FFB45309" : "FF334155");
      const cols = [["Cliente", 38], ["CPF/CNPJ", 19], ["Telefone", 17], ["Cidade", 20], ["Distância (km)", 11], ["Idade", 7], ["Sexo", 11], ["Estado civil", 22], ["Score interno", 10], ["Faixa", 12], ["Veredito", 16], ["Histórico", 16], ["Observações", 48]];
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Reativação", { views: [{ state: "frozen", ySplit: 6, showGridLines: false }], pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
      ws.columns = cols.map(([, w]) => ({ width: w }));
      const ult = String.fromCharCode(64 + cols.length);
      ws.mergeCells("A1:" + ult + "1");
      ws.getCell("A1").value = "Reativação de carteira · " + nomeEmp;
      ws.getCell("A1").font = { bold: true, size: 15, color: { argb: VERDE } };
      ws.getRow(1).height = 24;
      ws.mergeCells("A2:" + ult + "2");
      ws.getCell("A2").value = "Clientes num raio de " + this.regras.raio + " km do empreendimento · score a partir de " + faixaTxt + " · gerado pelo Integra em " + hoje;
      ws.getCell("A2").font = { size: 10, color: { argb: CINZA } };
      // Resumo: total e quantidade por faixa.
      const porFaixa = {}; linhas.forEach((l) => { porFaixa[l.faixa || "—"] = (porFaixa[l.faixa || "—"] || 0) + 1; });
      ws.mergeCells("A4:" + ult + "4");
      ws.getCell("A4").value = { richText: [{ text: linhas.length.toLocaleString("pt-BR") + " clientes", font: { bold: true, size: 11, color: { argb: VERDE } } }]
        .concat(Object.entries(porFaixa).sort((x, y) => y[1] - x[1]).map(([f, n]) => ({ text: "   ·   " + f + ": " + n, font: { size: 10, bold: true, color: { argb: COR_FAIXA[f] || CINZA } } }))) };
      const cab = ws.getRow(6);
      cab.values = cols.map(([h]) => h);
      cab.height = 30;
      cab.eachCell((c) => {
        c.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
        c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: VERDE } };
        c.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      });
      const borda = { style: "thin", color: { argb: "FFE2E8F0" } };
      linhas.forEach((l, i) => {
        const r = ws.addRow([l.cli, l.doc, l.fone, l.cid, l.km, l.idade, l.sexo, l.civil, l.score, l.faixa, l.ver, l.hist, l.obs]);
        r.font = { size: 10 };
        r.eachCell({ includeEmpty: true }, (c, n) => {
          c.border = { bottom: borda };
          c.alignment = { vertical: "middle", horizontal: [5, 6, 9].includes(n) ? "center" : "left", wrapText: n === 13 };
          if (i % 2) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF7FAF8" } };
        });
        r.getCell(1).font = { size: 10, bold: true, color: { argb: "FF0F172A" } };
        r.getCell(9).font = { size: 10, bold: true };
        r.getCell(10).font = { size: 10, bold: true, color: { argb: COR_FAIXA[l.faixa] || CINZA } };
        r.getCell(11).font = { size: 10, bold: true, color: { argb: COR_VER(l.ver) } };
        if (l.obs) r.getCell(13).font = { size: 9, color: { argb: "FFB45309" } };
      });
      ws.autoFilter = { from: "A6", to: ult + (6 + linhas.length) };
      const buf = await wb.xlsx.writeBuffer();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      link.download = arq;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 4000);
    },

    diagnostico(id) {
      const x = (this.rel || []).find((r) => r.id === String(id));
      const B = BL();
      if (!x || !B) return;
      // 15/12/2026: o diagnóstico abre em pop-up aqui mesmo (antes ia para a tela da Black list).
      const cli = { id: x.id, name: x.name, cpf: x.cpf, cnpj: x.cnpj };
      if (typeof B.abrirPopup === "function") { B.abrirPopup(cli); return; }
      if (typeof window.switchTab === "function") window.switchTab("comercial-black-list", "Black list");
      setTimeout(() => { B.aba = "cliente"; B.abrir(cli); }, 300);
    },

    pintarProg() {
      const u = U(), p = this.prog;
      if (!u.progresso) return;
      const pct = p.total ? (p.feitos / p.total) * 100 : (p.cids ? (p.cid / p.cids) * 100 : 8);
      u.progresso("rc-load", "Cidade " + p.cid + " de " + (p.cids || "?") + " · " + p.atual + (p.total ? " · Sienge " + p.feitos + " de " + p.total + " clientes" : ""), pct);
    },
    renderSemFoco() {
      const a = document.activeElement;
      if (a && a.closest && a.closest("#" + ROOT) && /INPUT|SELECT/.test(a.tagName)) { this.pintarProg(); return; }
      this.render();
    },

    render() {
      const r = this.raiz(); if (!r) return;
      const u = U(), g = this.regras;
      g.faixas = aPartirDe(faixaMin(Array.isArray(g.faixas) ? g.faixas : []));
      if (!Array.isArray(g.idades)) g.idades = [];
      if (!Array.isArray(g.civis)) g.civis = [];
      if (typeof g.sexo !== "string") g.sexo = "";
      if (!document.getElementById("rc-css")) { const st = document.createElement("style"); st.id = "rc-css"; st.textContent = CSS; document.head.appendChild(st); }
      const emps = this.emps;
      const e = this.empAtual();
      const a = this.alvo;
      const base = this.rel ? this.filtrados() : [];
      const aguard = (this.rel || []).filter((x) => x.nivel === "?").length;
      const noRaio = (this.rel || []).filter((x) => x.km <= g.raio && x.score != null && x.nivel !== "nao" && x.nivel !== "?");
      const contaF = (k) => noRaio.filter((x) => faixaDe(x.score) === k).length;
      const v = this.vis;
      const kpi = (rot, n, ver) => `<button type="button" class="rc-kpi${ver !== undefined ? " is-btn" : ""}${ver !== undefined && v.ver === ver ? " on" : ""}"${ver !== undefined ? ` data-ver="${ver}"` : ""}><span>${rot}</span><strong>${n}</strong></button>`;
      r.innerHTML = `
        <div class="rc-card rc-filtros"><div class="rc-fgrid"><div class="rc-fcol">
          <div class="rc-topo"><div><h3>Reativação de carteira</h3>
            <p class="rc-sub">Clientes que já compraram da Moura Leite, moram perto do empreendimento e têm bom score. Black list, sub judice e atraso hoje nunca entram.</p></div>
            <div class="rc-acoes"><span class="rc-slot">${this.rodando ? `<button type="button" class="btn btn-outline" id="rc-parar">Parar</button>` : (a && this.buscaEm ? `<span class="rc-sub" style="margin:0;white-space:nowrap" title="A última busca fica guardada neste navegador">Última busca: ${esc(new Date(this.buscaEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }))}</span>` : "")}</span>
              <button type="button" class="btn btn-primary" id="rc-buscar" ${this.rodando || !e ? "disabled" : ""}>🔎 ${a ? "Buscar de novo" : "Buscar clientes"}</button></div></div>
          <div class="rc-linha"><span class="rc-rot">Empreendimento</span>
            ${emps === null ? `<span class="rc-sub" style="margin:0">Carregando os empreendimentos…</span>` : this.empsErro ? `<div class="rc-aviso">${esc(this.empsErro)}</div>`
              : `<select id="rc-emp" class="form-control rc-sel"><option value="">Escolha o empreendimento…</option>${emps.map((x) => `<option value="${esc(x.id)}"${x.id === g.emp ? " selected" : ""}>${esc(x.nome)} · ${x.d} disponíve${x.d === 1 ? "l" : "is"}</option>`).join("")}</select>`}
            ${e ? `<span class="rc-sub" style="margin:0">📍 ${esc(this.cidadeDoEmp(e) || "cidade não identificada")} · ${e.d} de ${e.total} lotes disponíveis</span>` : ""}</div>
          <div class="rc-linha"><span class="rc-rot">Raio</span><div class="rc-raio"><input type="range" id="rc-raio" min="5" max="200" step="5" value="${g.raio}"><b id="rc-raio-v">${g.raio} km</b></div></div>
          <div class="rc-linha"><span class="rc-rot">Score mínimo</span><div class="rc-sbar">${[["", "Risco alto", "0–299", "#dc2626", 300], ["", "Atenção", "300–449", "#d97706", 150]].concat(FAIXAS.slice().reverse().map((f) => [f[0], f[1], f[2].replace(" a ", "–"), { exc: "#15803d", bom: "#0d9488", reg: "#2563eb" }[f[0]], f[4] > 1000 ? 200 : f[4] - f[3]])).map(([k, n, faixa, cor, larg]) =>
            k ? `<button type="button" class="rc-sseg${g.faixas.includes(k) ? " on" : ""}${k === faixaMin(g.faixas) ? " min" : ""}" data-fx="${k}" style="flex:${larg};--cor:${cor}" title="Toque para buscar a partir desta faixa (ela e as melhores)"><span>${n}${this.rel ? ` · ${contaF(k)}` : ""}</span><small>${faixa}</small></button>`
              : `<div class="rc-sseg off" style="flex:${larg};--cor:${cor}" title="Não entra na reativação"><span>${n}</span><small>${faixa}</small></div>`).join("")}</div></div>
          <div class="rc-linha"><span class="rc-rot">Quem</span><div class="rc-chips">${[["todos", "Todos com histórico"], ["quitaram", "Já quitaram"], ["emdia", "Com lote em dia"], ["semlote", "Sem lote ativo hoje"]].map(([k, n]) => `<button type="button" class="rc-chip${g.publico === k ? " on" : ""}" data-pub="${k}">${n}</button>`).join("")}</div></div>
          <div class="rc-linha"><span class="rc-rot">Lotes quitados</span><div class="rc-chips">${[[0, "Todos"], [1, "1 ou mais"], [2, "2 ou mais"], [3, "3 ou mais"]].map(([k, n]) => `<button type="button" class="rc-chip${(Number(g.quitMin) || 0) === k ? " on" : ""}" data-qm="${k}">${n}</button>`).join("")}</div></div>
          <div class="rc-linha"><span class="rc-rot">Idade</span><div class="rc-chips"><button type="button" class="rc-chip${g.idades.length ? "" : " on"}" data-ida="">Todas</button>${IDADES.map(([k, n]) => `<button type="button" class="rc-chip${g.idades.includes(k) ? " on" : ""}" data-ida="${k}">${n}</button>`).join("")}</div></div>
          <div class="rc-linha"><span class="rc-rot">Sexo</span><div class="rc-chips">${SEXOS.map(([k, n]) => `<button type="button" class="rc-chip${g.sexo === k ? " on" : ""}" data-sx="${k}">${n}</button>`).join("")}</div></div>
          <div class="rc-linha"><span class="rc-rot">Estado civil</span><div class="rc-chips"><button type="button" class="rc-chip${g.civis.length ? "" : " on"}" data-civ="">Todos</button>${CIVIS.map(([k, n]) => `<button type="button" class="rc-chip${g.civis.includes(k) ? " on" : ""}" data-civ="${k}">${n}</button>`).join("")}</div></div>
          ${a && e && a.emp && String(a.emp.id) !== String(e.id) && !this.rodando ? `<div class="rc-aviso" style="margin-top:8px;">A lista abaixo é de <b>${esc(a.emp.nome)}</b>. Toque em Buscar de novo para ver os clientes de ${esc(e.nome)}.</div>` : ""}
          ${a && a.raio < g.raio ? `<div class="rc-aviso" style="margin-top:8px;">O raio aumentou depois da busca: toque em Buscar de novo para incluir as cidades novas.</div>` : ""}
        </div><div class="rc-mapa-col"><div id="rc-mapa-slot"></div><div class="rc-mapa-leg" id="rc-mapa-leg"></div></div></div>
        </div>
        ${this.rodando ? (u.carregando ? u.carregando("rc-load", "Preparando…", 6) : "") : ""}
        ${a ? `
        <div class="rc-hero"><div><h2>${esc(a.emp.nome)}</h2><p>Até ${g.raio} km de ${esc(a.cidade)}${aguard ? " · " + aguard + " ainda sendo consultados no Sienge" : ""}</p></div>
          <div class="rc-n">${base.length}<small>clientes em potencial</small></div></div>
        <div class="rc-kpis">
          ${kpi("Todos", base.length, "")}${kpi("✅ Pode vender", base.filter((x) => x.nivel === "sim").length, "sim")}${kpi("⚠️ Cautela", base.filter((x) => x.nivel === "cautela").length, "cautela")}
          ${kpi("Já quitaram", base.filter((x) => x.quitados > 0).length)}${kpi("Cidades no raio", a.cids.filter((x) => x.km <= g.raio).length)}
        </div>
        <div class="rc-card">
          <div class="rc-barra">
            <input type="search" id="rc-q" class="form-control" placeholder="Buscar por nome, telefone ou cidade" value="${esc(v.q)}">
            <span class="rc-sub" id="rc-cont" style="margin:0"></span><span style="flex:1"></span>
            <button type="button" class="btn btn-outline" id="rc-excel">⬇ Exportar para Excel</button></div>
          <div class="rc-cids">${a.cids.filter((x) => x.km <= g.raio).map((x) => { const n = base.filter((c) => norm(c.cidade) === norm(x.c)).length;
            return `<button type="button" class="rc-cid ${x.st || ""}${v.cid === norm(x.c) ? " on" : ""}" data-cid="${esc(norm(x.c))}" ${n ? "" : "disabled"}>${esc(x.c)} · ${Math.round(x.km)} km <b>${n}</b></button>`; }).join("") || `<span class="rc-sub">Nenhuma cidade de cliente dentro de ${g.raio} km. Aumente o raio.</span>`}
            ${v.cid ? `<button type="button" class="rc-chip" data-cid="">× limpar cidade</button>` : ""}</div>
          ${a.semGeo ? `<p class="rc-sub" style="margin:6px 0 0;">${a.semGeo} cidade(s) de clientes não foram localizadas no mapa e ficaram de fora.</p>` : ""}
          <div id="rc-tab"></div>
        </div>` : `<div class="rc-card rc-como"><b>Como usar:</b> 1) escolha o empreendimento · 2) o raio · 3) o score mínimo (a faixa escolhida e as melhores) · 4) se quiser, o perfil (idade, sexo, estado civil) · 5) toque em <b>Buscar clientes</b>. Depois, filtre na hora por veredito, cidade ou nome, sem buscar de novo.</div>`}`;
      this.pintarTabela();
      this.ligar();
      if (this.rodando) this.pintarProg();
    },

    pintarTabela() {
      const box = document.getElementById("rc-tab"); if (!box) return;
      const u = U(), cor = u.COR || {}, v = this.vis;
      const L = this.visiveis();
      const cont = document.getElementById("rc-cont"); if (cont) cont.textContent = L.length + " cliente(s)";
      const th = (k, n, cls) => `<th class="rc-th ${cls || ""}" data-ord="${k}">${n}${v.ord === k ? (v.desc ? " ▼" : " ▲") : ""}</th>`;
      const linha = (x) => {
        const c = cor[x.nivel] || ["#334155", "#f8fafc", ""];
        const f = u.faixaSc ? u.faixaSc(x.score) : null;
        return `<tr class="is-clicavel" onclick="SdrReativacaoApp.diagnostico('${esc(x.id)}')" title="Abrir o diagnóstico do cliente">
          <td><div class="rc-nome" title="${esc(x.name)}">${esc(x.name)}<small>${esc([u.doc ? u.doc(x) : "", perfilTxt(x)].filter(Boolean).join(" · "))}</small></div></td>
          <td>${esc(x.fone || "—")}</td>
          <td>${esc(x.cidade)}${x.uf ? "/" + esc(x.uf) : ""}</td>
          <td class="is-right">${Math.round(x.km)} km</td>
          <td><b>${esc(x.score)}</b> <span class="rc-fx" style="background:${f ? f.cor : "#94a3b8"}">${esc(f ? f.nome : "")}</span></td>
          <td><span style="color:${c[0]};font-weight:700;">${c[2] || ""} ${esc(x.veredito || "")}</span></td>
          <td title="${esc((x.obs || []).concat(x.pendencias || []).join(" · "))}">${esc(u.lotesTxt ? u.lotesTxt(x) : "")}</td></tr>`;
      };
      box.innerHTML = L.length ? `<div class="cc-scroll"><table class="cc-table">
        <colgroup><col style="width:26%"><col style="width:12%"><col style="width:14%"><col style="width:8%"><col style="width:16%"><col style="width:10%"><col style="width:14%"></colgroup>
        <thead><tr>${th("nome", "Cliente")}<th>Telefone</th>${th("cidade", "Cidade")}${th("km", "Distância", "is-right")}${th("score", "Score ML")}<th>Veredito</th><th>Histórico</th></tr></thead>
        <tbody>${L.slice(0, 500).map(linha).join("")}</tbody></table></div>${L.length > 500 ? `<p class="rc-sub">Mostrando 500 de ${L.length}: o Excel leva todos.</p>` : ""}`
        : `<div class="rc-vazio">${this.rodando ? "Consultando…" : "Nenhum cliente com esses filtros."}</div>`;
      box.querySelectorAll("[data-ord]").forEach((t) => { t.onclick = () => { const k = t.dataset.ord; if (v.ord === k) v.desc = !v.desc; else { v.ord = k; v.desc = k === "score"; } this.pintarTabela(); }; });
      const bx = document.getElementById("rc-excel"); if (bx) bx.disabled = !L.length;
    },

    ligar() {
      const r = this.raiz(); if (!r) return;
      const g = this.regras, v = this.vis;
      const sel = r.querySelector("#rc-emp");
      if (sel) sel.onchange = () => { g.emp = sel.value; this.salvarRegras(); this.render(); };
      const rr = r.querySelector("#rc-raio");
      if (rr) {
        rr.oninput = () => { g.raio = Number(rr.value); const l = r.querySelector("#rc-raio-v"); if (l) l.textContent = g.raio + " km"; this.desenharMapa(true); };
        rr.onchange = () => { v.cid = ""; this.salvarRegras(); this.render(); };
      }
      this.montarMapa();
      r.querySelectorAll("[data-fx]").forEach((b) => { b.onclick = () => {
        g.faixas = aPartirDe(b.dataset.fx);
        this.salvarRegras(); this.render(); }; });
      r.querySelectorAll("[data-pub]").forEach((b) => { b.onclick = () => { g.publico = b.dataset.pub; this.salvarRegras(); this.render(); }; });
      r.querySelectorAll("[data-qm]").forEach((b) => { b.onclick = () => { g.quitMin = Number(b.dataset.qm) || 0; this.salvarRegras(); this.render(); }; });
      const alterna = (l, k) => { if (!k) return []; const i = l.indexOf(k); if (i >= 0) l.splice(i, 1); else l.push(k); return l; };
      r.querySelectorAll("[data-ida]").forEach((b) => { b.onclick = () => { g.idades = alterna(g.idades, b.dataset.ida); this.salvarRegras(); this.render(); }; });
      r.querySelectorAll("[data-sx]").forEach((b) => { b.onclick = () => { g.sexo = b.dataset.sx; this.salvarRegras(); this.render(); }; });
      r.querySelectorAll("[data-civ]").forEach((b) => { b.onclick = () => { g.civis = alterna(g.civis, b.dataset.civ); this.salvarRegras(); this.render(); }; });
      r.querySelectorAll("[data-ver]").forEach((b) => { b.onclick = () => { v.ver = b.dataset.ver; this.render(); }; });
      r.querySelectorAll("[data-cid]").forEach((b) => { b.onclick = () => { v.cid = v.cid === b.dataset.cid ? "" : b.dataset.cid; this.render(); }; });
      const q = r.querySelector("#rc-q");
      if (q) q.oninput = () => { v.q = q.value; clearTimeout(this._tq); this._tq = setTimeout(() => this.pintarTabela(), 150); };
      const bb = r.querySelector("#rc-buscar"); if (bb) bb.onclick = () => this.buscar();
      const bp = r.querySelector("#rc-parar"); if (bp) bp.onclick = () => { this.cancelar = true; bp.disabled = true; bp.textContent = "Parando…"; };
      const bx = r.querySelector("#rc-excel"); if (bx) bx.onclick = () => this.exportar();
    },

    /* 14/12/2026: mapa ao lado dos filtros: cidade do empreendimento, círculo do raio e a concentração de clientes
       (bolha por cidade, do tamanho do nº de clientes com cadastro). O mapa é um nó fixo: o render só o recoloca. */
    montarMapa() {
      const slot = document.getElementById("rc-mapa-slot");
      if (!slot || !window.L) return;
      if (!this._mapEl) {
        this._mapEl = document.createElement("div"); this._mapEl.className = "rc-mapa";
        slot.appendChild(this._mapEl);
        this._mapa = L.map(this._mapEl, { zoomControl: true, attributionControl: false }).setView([-22.9, -48.4], 7);
        L.tileLayer("https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}", { maxZoom: 18 }).addTo(this._mapa);
        this._camada = L.layerGroup().addTo(this._mapa);
      } else slot.appendChild(this._mapEl);
      setTimeout(() => { this._mapa.invalidateSize(); this.prepararMapa(); }, 30);
    },
    async prepararMapa() {
      const e = this.empAtual(), leg = document.getElementById("rc-mapa-leg");
      if (!e) { if (leg) leg.textContent = "Escolha o empreendimento para ver o mapa."; this._camada && this._camada.clearLayers(); return; }
      const cid = this.cidadeDoEmp(e);
      if (!cid) { if (leg) leg.textContent = "Não achei a cidade do empreendimento."; return; }
      const chave = e.id + "|" + cid;
      if (this._mapaPronto === chave) return this.desenharMapa(true);
      if (this._mapaCarregando === chave) return;
      this._mapaCarregando = chave;
      try {
        if (leg) leg.textContent = "Carregando os clientes no mapa…";
        if (!this.cidades) await this.carregarCidades();
        const kEmp = norm(cid) + "|SP";
        await this.garantirGeo([kEmp].concat(this.cidades.map((x) => x.k)), (f, t) => { const l = document.getElementById("rc-mapa-leg"); if (l) l.textContent = "Localizando as cidades (" + f + " de " + t + ", só na primeira vez)…"; });
        this._centro = this.geo[kEmp]; this._cidEmp = cid;
        this._mapaPronto = chave;
      } catch (x) { if (leg) leg.textContent = "Não consegui montar o mapa: " + (x.message || x); }
      this._mapaCarregando = "";
      this.desenharMapa(true);
    },
    desenharMapa(enquadrar) {
      const M = this._mapa, c = this._centro, leg = document.getElementById("rc-mapa-leg");
      if (!M || !c || !this.cidades || !this.empAtual()) return;
      const raio = Number(this.regras.raio) || 50;
      const cam = this._camada; cam.clearLayers();
      const cids = this.cidades.filter((x) => this.geo[x.k]).map((x) => ({ x, p: this.geo[x.k], d: km(c, this.geo[x.k]) })).filter((o) => o.d <= raio * 1.6);
      let nIn = 0, cIn = 0;
      cids.sort((a, b) => b.x.n - a.x.n).forEach((o) => {
        const dentro = o.d <= raio; if (dentro) { nIn += o.x.n; cIn++; }
        L.circleMarker(o.p, { radius: Math.min(26, 4 + Math.sqrt(o.x.n) * 1.3), color: dentro ? "#105436" : "#94a3b8", weight: 1,
          fillColor: dentro ? "#16a34a" : "#cbd5e1", fillOpacity: dentro ? .55 : .35 })
          .bindTooltip(o.x.c + " · " + o.x.n + " cliente" + (o.x.n === 1 ? "" : "s") + " · " + Math.round(o.d) + " km").addTo(cam);
      });
      const circ = L.circle(c, { radius: raio * 1000, color: "#f37021", weight: 2, fillColor: "#f37021", fillOpacity: .06, dashArray: "6 4" }).addTo(cam);
      L.circleMarker(c, { radius: 7, color: "#fff", weight: 2, fillColor: "#f37021", fillOpacity: 1 }).bindTooltip("📍 " + this._cidEmp + " (empreendimento)").addTo(cam);
      if (enquadrar) M.fitBounds(circ.getBounds(), { padding: [12, 12], animate: false });
      if (leg) leg.innerHTML = `<b>${nIn.toLocaleString("pt-BR")}</b> clientes com cadastro em <b>${cIn}</b> cidade${cIn === 1 ? "" : "s"} até ${raio} km de ${esc(this._cidEmp)} · bolha = nº de clientes da cidade`;
    },

    async init() {
      if (!this.raiz()) return;
      this.lerRegras();
      if (!this.rel && !this.rodando) this.lerBusca();
      this.render();
      if (this.emps === null || this.empsErro) {
        this.empsErro = "";
        try { await this.carregarEmps(); } catch (e) { this.emps = []; this.empsErro = "Não consegui ler o estoque: " + (e.message || e); }
        this.render();
      }
    }
  };

  window.SdrReativacaoApp = App;
  document.addEventListener("tabChanged", (e) => { if (e.detail === "sdr-reativacao") App.init(); });
})();
