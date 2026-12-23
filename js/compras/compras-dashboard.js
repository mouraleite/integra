/**
 * Compras · Dashboard de prazos das notas (11/12/2026).
 * 18/12/2026: o mês é o mês do PAGAMENTO. PMP = dias da emissão da nota até o pagamento de cada parcela paga no
 * mês (média ponderada pelo valor), com as parcelas lidas por data de pagamento (compras_pagas_cache_v1/<AAAA-MM>,
 * gravado pela rotina das 7h e pelo Atualizar). Antes: NFE, NFS e NFJ lançadas no mês e nos 6 anteriores, por departamento:
 * emissão → lançamento, emissão → 1º pagamento contra a política, e notas pagas antes do mínimo do calendário
 * de Compras › Configurações. O cálculo fica em js/compras/compras-indicadores.js (o app usa o mesmo).
 */
const ComprasDashboardApp = {
  state: {
    inited: false,
    loading: false,
    loaded: false,
    error: "",
    etapa: "",
    pct: 8,
    aviso: "",
    titles: [],
    deptKey: "",
    mes: "",
    grupo: "",
    credor: "",
    politica: null,
    updatedAt: null
  },

  esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },

  fold(s) {
    return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();
  },

  isoToday() {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  },

  isoDate(v) {
    const s = String(v == null ? "" : v).trim().slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "";
  },

  shiftMonth(iso, delta) {
    const y = Number(String(iso).slice(0, 4));
    const m = Number(String(iso).slice(5, 7)) - 1;
    const d = new Date(y, m + delta, 1);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-01";
  },

  addDays(iso, days) {
    const s = this.isoDate(iso);
    const d = new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
    d.setDate(d.getDate() + days);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  },

  dayDiff(issue, registered) {
    const a = this.isoDate(issue);
    const b = this.isoDate(registered);
    if (!a || !b) return null;
    const da = Date.parse(a + "T12:00:00");
    const db = Date.parse(b + "T12:00:00");
    if (!Number.isFinite(da) || !Number.isFinite(db)) return null;
    return Math.round((db - da) / 86400000);
  },

  fmtInt(n) {
    return Number(n || 0).toLocaleString("pt-BR");
  },

  fmtDays(n) {
    if (n == null || !Number.isFinite(n)) return "—";
    return n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  },

  stamp(d) {
    if (!d) return "—";
    const p = (n) => String(n).padStart(2, "0");
    return p(d.getDate()) + "/" + p(d.getMonth() + 1) + "/" + d.getFullYear()
      + " " + p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
  },

  fmtBr(iso) {
    const s = this.isoDate(iso);
    if (!s) return "—";
    return s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4);
  },

  windows() {
    const today = this.isoToday();
    const histStart = this.shiftMonth(today, -12);
    const avgStart = this.shiftMonth(today, -3);
    return { today, histStart, avgStart };
  },

  access() {
    const app = window.ComprasPrevisoesApp;
    if (!app || typeof app.accessibleDepartments !== "function") return null;
    return app.accessibleDepartments();
  },

  injectCss() {
    const prev = document.getElementById("cdash-style");
    if (prev) prev.remove();
    const style = document.createElement("style");
    style.id = "cdash-style";
    style.textContent = `
      .cdash { color: #334155; }
      .cdash-top { display: flex; align-items: center; gap: 12px 16px; margin-bottom: 16px; flex-wrap: wrap; }
      .cdash-field { display: flex; align-items: center; gap: 8px; font-size: 0.78rem; font-weight: 700; color: #64748b; }
      .cdash-field select, .cdash-acoes select { height: 36px; border: 1px solid #cbd5e1; border-radius: 6px; background: #fff; padding: 0 10px; font-size: 0.85rem; color: #334155; min-width: 150px; }
      .cdash-grupos, .cdash-chips { display: flex; gap: 6px; flex-wrap: wrap; }
      .cdash-chip { border: 1px solid #cbd5e1; background: #fff; color: #334155; border-radius: 999px; padding: 6px 12px; font-size: 0.8rem; font-weight: 600; cursor: pointer; }
      .cdash-chip b { margin-left: 4px; color: #b91c1c; }
      .cdash-chip.on { background: #105436; border-color: #105436; color: #fff; }
      .cdash-chip.on b { color: #fff; }
      .cdash-side { display: flex; align-items: center; gap: 12px; margin-left: auto; }
      .cdash-when { font-size: 0.75rem; color: #94a3b8; }
      .cdash-filtros { display: flex; align-items: center; gap: 12px 16px; flex-wrap: wrap; }
      .cdash-seg { display: inline-flex; border: 1px solid #cbd5e1; border-radius: 8px; overflow: hidden; background: #fff; }
      .cdash-seg button { border: 0; background: transparent; padding: 0 14px; height: 34px; font: inherit; font-size: .82rem; font-weight: 600; color: #334155; cursor: pointer; }
      .cdash-seg button + button { border-left: 1px solid #e2e8f0; }
      .cdash-seg button.on { background: #105436; color: #fff; }
      .cdash-hero { display: grid; grid-template-columns: minmax(220px, 1fr) 2.4fr; gap: 18px; align-items: center; background: linear-gradient(135deg, #105436, #1b8253); color: #fff; border-radius: 14px; padding: 16px 20px; margin-bottom: 14px; }
      .cdash-hero-p span { display: block; font-size: .78rem; opacity: .85; }
      .cdash-hero-p b { display: block; font-size: 1.9rem; font-weight: 800; line-height: 1.15; margin: 2px 0; }
      .cdash-hero-p small { font-size: .76rem; opacity: .85; }
      .cdash-hero-k { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
      .cdash-hk { background: rgba(255,255,255,.12); border-radius: 10px; padding: 10px 12px; }
      .cdash-hk span { display: block; font-size: .72rem; opacity: .85; }
      .cdash-hk b { display: block; font-size: 1.25rem; font-weight: 750; }
      .cdash-hk small { font-size: .7rem; opacity: .8; }
      .cdash-hk.ruim { background: rgba(254,202,202,.25); }
      .cdash-cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
      .cdash-card { text-align: left; border: 1px solid #e2e8f0; border-radius: 12px; background: #fff; padding: 14px 16px; cursor: pointer; font: inherit; color: inherit; display: flex; flex-direction: column; gap: 10px; }
      .cdash-card:hover { border-color: #94a3b8; }
      .cdash-card.on { border-color: #105436; box-shadow: 0 0 0 2px rgba(16,84,54,.18); }
      .cdash-card-top { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
      .cdash-card-top b { font-size: 1.1rem; color: #105436; font-weight: 800; }
      .cdash-card-top span { font-size: .76rem; color: #64748b; }
      .cdash-card-nums { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
      .cdash-card-nums > div { background: #f8fafc; border-radius: 8px; padding: 8px 10px; }
      .cdash-card-nums span { display: block; font-size: .7rem; color: #64748b; }
      .cdash-card-nums strong { display: block; font-size: 1.45rem; color: #0f172a; font-weight: 750; line-height: 1.2; }
      .cdash-card-nums strong small { font-size: .8rem; color: #64748b; font-weight: 600; }
      .cdash-card-nums .bom strong { color: #15803d; } .cdash-card-nums .atencao strong { color: #b45309; } .cdash-card-nums .ruim strong { color: #b91c1c; }
      .cdash-tag { display: inline-block; font-style: normal; font-size: .66rem; font-weight: 700; border-radius: 999px; padding: 1px 8px; margin-top: 2px; }
      .cdash-tag.bom { background: #dcfce7; color: #166534; } .cdash-tag.atencao { background: #fef3c7; color: #92400e; } .cdash-tag.ruim { background: #fee2e2; color: #991b1b; }
      .cdash-card-bar { display: grid; grid-template-columns: auto 1fr auto; gap: 8px; align-items: center; font-size: .74rem; color: #64748b; }
      .cdash-card-bar i, .cdash-mini i { display: block; height: 6px; background: #e2e8f0; border-radius: 99px; overflow: hidden; }
      .cdash-card-bar u, .cdash-mini u { display: block; height: 100%; background: #1b8253; border-radius: 99px; }
      .cdash-card-bar b { color: #0f172a; }
      .cdash-card-pe { font-size: .78rem; color: #15803d; font-weight: 600; }
      .cdash-card-pe.ruim { color: #b91c1c; }
      .cdash-graf { padding: 8px 0 0 34px; }
      .cdash-area { position: relative; height: 260px; margin-bottom: 40px; }
      .cdash-gl { position: absolute; left: 0; right: 0; border-top: 1px solid #eef2f6; }
      .cdash-gl span { position: absolute; left: -34px; top: -8px; width: 28px; text-align: right; font-size: 11px; color: #94a3b8; }
      .cdash-alvo { position: absolute; left: 0; right: 0; border-top: 2px dashed #64748b; z-index: 2; pointer-events: none; }
      .cdash-alvo span { position: absolute; right: 0; top: -18px; font-size: 11px; font-weight: 700; color: #475569; background: #fff; padding: 0 4px; }
      .cdash-meses { position: absolute; inset: 0; display: flex; align-items: stretch; }
      .cdash-mes { flex: 1; position: relative; cursor: pointer; border-radius: 8px; }
      .cdash-mes:hover { background: #f8fafc; }
      .cdash-mes.sel { background: #ecfdf3; }
      .cdash-cols { position: absolute; inset: 0; display: flex; align-items: flex-end; justify-content: center; gap: 6px; }
      .cdash-bar { width: min(34px, 28%); border-radius: 6px 6px 0 0; position: relative; }
      .cdash-bar.lanc { background: #257de0; } .cdash-bar.pag { background: #f47230; } .cdash-bar.pag.fora { background: #dc2626; }
      .cdash-mes:not(.sel) .cdash-bar { opacity: .7; }
      .cdash-bar b { position: absolute; bottom: 100%; left: 50%; transform: translateX(-50%); margin-bottom: 3px; font-size: 11px; font-weight: 700; color: #334155; white-space: nowrap; }
      .cdash-mes-rot { position: absolute; top: 100%; left: 0; right: 0; text-align: center; font-size: 12px; font-weight: 600; color: #475569; padding-top: 6px; }
      .cdash-mes-rot small { display: block; font-size: 10.5px; color: #94a3b8; font-weight: 500; }
      .cdash-mes.sel .cdash-mes-rot { color: #105436; font-weight: 800; }
      .cdash-leg i.lanc { background: #257de0; } .cdash-leg i.pag { background: #f47230; } .cdash-leg i.pag.fora { background: #dc2626; }
      .cdash-leg i { height: 10px !important; width: 10px !important; border-radius: 2px !important; }
      .cdash-leg i.tr { height: 3px !important; width: 14px !important; }
      .cdash-bloco h3 small { font-weight: 500; color: #94a3b8; font-size: .78rem; }
      .cdash-mini { display: inline-grid; grid-template-columns: 70px auto; gap: 6px; align-items: center; font-size: .8rem; }
      .cdash-num.bom { color: #15803d; font-weight: 700; } .cdash-num.atencao { color: #b45309; font-weight: 700; } .cdash-num.ruim { color: #b91c1c; font-weight: 700; }
      .cdash-ruim { color: #b91c1c; font-weight: 650; }
      .cdash-info summary { cursor: pointer; font-size: .78rem; color: #64748b; margin: 4px 0; }
      @media (max-width: 1100px) { .cdash-hero { grid-template-columns: 1fr; } .cdash-hero-k { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      .cdash-bloco { border: 1px solid #e2e8f0; border-radius: 12px; background: #fff; padding: 14px 16px; margin-bottom: 14px; }
      .cdash-bloco-cab { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 8px; }
      .cdash-bloco h3 { margin: 0; font-size: 0.95rem; font-weight: 650; color: #334155; }
      .cdash-bloco h3 span { display: inline-block; margin-left: 6px; background: #fee2e2; color: #b91c1c; border-radius: 999px; padding: 1px 9px; font-size: 0.78rem; }
      .cdash-acoes { display: flex; gap: 8px; align-items: center; }
      .cdash-leg { display: flex; gap: 14px; flex-wrap: wrap; font-size: 0.76rem; color: #475569; }
      .cdash-leg i { display: inline-block; width: 14px; height: 3px; border-radius: 2px; margin-right: 6px; vertical-align: middle; }
      .cdash-leg i.tr { background: repeating-linear-gradient(90deg, #64748b 0 5px, transparent 5px 9px); }
      .cdash-chart { width: 100%; height: auto; display: block; }
      .cdash-ax { font-size: 11px; fill: #94a3b8; }
      .cdash-tab summary { cursor: pointer; font-size: 0.78rem; color: #64748b; margin-top: 4px; }
      .cdash-table-wrap { max-height: 460px; overflow: auto; }
      .cdash-table { width: 100%; border-collapse: collapse; font-size: 0.82rem; }
      .cdash-table th { text-align: left; font-weight: 600; color: #64748b; padding: 8px 6px; position: sticky; top: 0; background: #fff; border-bottom: 1px solid #e2e8f0; }
      .cdash-table th.num, .cdash-table td.num { text-align: right; }
      .cdash-table td { padding: 6px; border-top: 1px solid #f1f5f9; vertical-align: top; }
      .cdash-table td.ruim { color: #b91c1c; font-weight: 650; }
      .cdash-table tr.total td { font-weight: 750; border-top: 1px solid #cbd5e1; }
      .cdash-sub { display: block; color: #94a3b8; font-size: 0.72rem; }
      .cdash-ok { margin: 6px 0 2px; color: #15803d; font-weight: 600; font-size: 0.85rem; }
      .cdash-cap { font-size: 0.75rem; color: #94a3b8; margin: 0 0 10px; }
      .cdash-msg { padding: 28px 8px; text-align: center; color: #64748b; }
      .cdash-load { padding: 36px 0; }
      .cdash-btn { height: 36px; border: 1px solid #105436; background: #105436; color: #fff; border-radius: 6px; font-weight: 700; padding: 0 14px; cursor: pointer; }
      .cdash-btn.sec { background: #fff; color: #105436; }
      @media (max-width: 900px) { .cdash-cards { grid-template-columns: 1fr; } }
    `;
    document.head.appendChild(style);
  },

  /* Linhas do Sienge → parcelas (js/compras/compras-indicadores.js). */
  collect(payload, bag) {
    const I = window.ComprasIndicadores;
    this.payloadRows(payload).forEach((bill) => {
      const r = I.linhaDoTitulo(bill);
      if (r) bag.push(r);
    });
  },

  dedupe(rows) {
    return window.ComprasIndicadores.juntarParcelas(rows);
  },

  payloadRows(payload) {
    return (payload && payload.data) || (Array.isArray(payload) ? payload : []);
  },

  CACHE: "compras_dashboard_cache_v2",
  CACHE_PAGAS: "compras_pagas_cache_v1",

  /* 18/12/2026: parcelas pagas em cada mês (data de pagamento). buscar=true: o mês atual, o anterior e os que faltam
     vêm do Sienge (selectionType=P) e ficam salvos; buscar=false: só o que está salvo. */
  async carregarPagas(buscar) {
    const fb = this.fb();
    const I = window.ComprasIndicadores;
    const meses = I.meses(this.isoToday().slice(0, 7), 6);
    const atual = meses[meses.length - 1], anterior = meses[meses.length - 2];
    const pagas = {};
    for (let i = 0; i < meses.length; i++) {
      const mes = meses[i];
      let linhas = null;
      try {
        const snap = fb ? await fb.lerConfig(mes, this.CACHE_PAGAS) : null;
        const d = snap && snap.exists() ? snap.data() : null;
        if (d && d.payload) {
          let cru = [];
          try { cru = JSON.parse(d.payload); } catch (e) { cru = []; }
          linhas = (Array.isArray(cru) ? cru : []).map((a) => this.expandir(a)).filter((r) => r && r.pago1);
        }
      } catch (e) { linhas = null; }
      if (buscar && (!linhas || mes === atual || mes === anterior) && typeof window.siengeFetchWithRetry === "function") {
        this.state.etapa = "Buscando as notas pagas em " + this.nomeMes(mes) + "…";
        this.state.pct = Math.min(96, 60 + i * 5);
        this.render();
        try {
          const fimMes = this.addDays(this.shiftMonth(mes + "-01", 1), -1);
          const fim = fimMes > this.isoToday() ? this.isoToday() : fimMes;
          const bag = [];
          this.collect(await this.fetchOutcome(mes + "-01", fim, 0, "P"), bag);
          linhas = this.dedupe(bag).filter((r) => r.pago1 && r.pago1.slice(0, 7) === mes);
          if (fb) {
            try {
              await fb.gravarConfig(mes, { mes, em: new Date().toISOString(), n: linhas.length, partes: 0, payload: JSON.stringify(linhas.map((r) => this.compactar(r))) }, {}, this.CACHE_PAGAS);
            } catch (e) { console.warn("[Dashboard] pagas", e); }
          }
        } catch (e) {
          this.state.aviso = "Não consegui ler as notas pagas em " + this.nomeMes(mes) + " no Sienge: " + ((e && e.message) || e);
        }
      }
      if (linhas) pagas[mes] = linhas;
    }
    this.state.pagas = pagas;
  },
  LOOKBACK: 400,

  /* Últimos 90 dias saem da API (pegam os pagamentos novos). O que é anterior já está na nuvem.
     O histórico começa no 1º dia de 7 meses atrás (mês atual + 6 anteriores). */
  corte() {
    const today = this.isoToday();
    const apiFrom = this.addDays(today, -89);
    return { today, apiFrom, histEnd: this.addDays(apiFrom, -1), anoIni: this.shiftMonth(today, -7) };
  },

  compactar(row) {
    return [
      row.id, row.parcela || "", row.doc || "", row.docNome || "",
      row.issue || "", row.registered || "", row.due || "", Number(row.amount) || 0,
      (row.depts || []).map((d) => (d.id || "") + "\t" + (d.name || "")).join("\n"),
      row.credor || "", row.pago1 || "", row.saldo == null ? null : row.saldo, row.numero || ""
    ];
  },

  expandir(a) {
    if (!Array.isArray(a) || a[0] == null) return null;
    const depts = String(a[8] || "").split("\n").filter(Boolean).map((s) => {
      const t = s.split("\t");
      return { id: t[0] || "", name: t[1] || "" };
    });
    return {
      id: String(a[0]),
      parcela: String(a[1] || ""),
      doc: String(a[2] || ""),
      docNome: String(a[3] || ""),
      issue: this.isoDate(a[4]),
      registered: this.isoDate(a[5]),
      due: this.isoDate(a[6]),
      amount: Number(a[7]) || 0,
      depts,
      credor: String(a[9] || ""),
      pago1: this.isoDate(a[10]),
      saldo: a[11] == null ? null : Number(a[11]),
      numero: String(a[12] || "")
    };
  },

  /* O cache (compras_dashboard_cache) não tem tabela própria: cada doc (<AAAA-MM> e _meta) fica inteiro em
     configuracoes, na chave "compras_dashboard_cache/<id>" (DadosNucleo.lerConfig/gravarConfig). Sem o limite de
     1 MB do Firestore, o mês vai num doc só (sem as partes <mes>~<n>). */
  fb() {
    return window.DadosNucleo || null;
  },

  async lerTudo() {
    const fb = this.fb();
    if (!fb) return null;
    // Uma leitura só: todos os docs "compras_dashboard_cache/<id>" de configuracoes.
    const snaps = await fb.listarDocs(this.CACHE);
    const docs = {};
    snaps.forEach((d) => { if (d.exists()) docs[d.id] = d.data() || {}; });
    const meta = docs._meta || {};
    const meses = {};
    Object.keys(docs).forEach((id) => {
      if (id === "_meta" || id.indexOf("~") >= 0) return;
      const doc = docs[id];
      let texto = doc.payload || "";
      const n = Number(doc.partes) || 0;
      if (n) {
        texto = "";
        for (let i = 0; i < n; i++) texto += (docs[id + "~" + i] && docs[id + "~" + i].texto) || "";
      }
      let cru = [];
      try { cru = JSON.parse(texto || "[]"); } catch (e) { cru = []; }
      meses[id] = (Array.isArray(cru) ? cru : []).map((item) => this.expandir(item)).filter((r) => r && r.registered);
    });
    return { cobertoAte: this.isoDate(meta.cobertoAte), posicao: meta.posicao || meta.em || "", meses };
  },

  async salvarMes(mes, rows) {
    const fb = this.fb();
    if (!fb) return;
    const texto = JSON.stringify((rows || []).map((r) => this.compactar(r)));
    // setDoc sem merge: substitui o doc do mês.
    await fb.gravarConfig(mes, {
      mes,
      em: new Date().toISOString(),
      n: (rows || []).length,
      partes: 0,
      payload: texto
    }, {}, this.CACHE);
  },

  async salvarMeta(cobertoAte) {
    const fb = this.fb();
    if (!fb) return;
    await fb.gravarConfig("_meta", {
      cobertoAte: cobertoAte,
      em: new Date().toISOString(),
      posicao: new Date().toISOString(),
      fonte: "tela"
    }, { merge: true }, this.CACHE);
  },

  async mesclar(rows, desde, ate) {
    const porMes = new Map();
    (rows || []).forEach((r) => {
      if (!r.registered || r.registered < desde || r.registered > ate) return;
      const mes = r.registered.slice(0, 7);
      if (!porMes.has(mes)) porMes.set(mes, []);
      porMes.get(mes).push(r);
    });
    for (const [mes, lista] of porMes) {
      const cache = this._cacheMeses || {};
      const antigo = cache[mes] || [];
      const fica = antigo.filter((r) => r.registered < desde || r.registered > ate);
      const junto = this.dedupe(fica.concat(lista));
      cache[mes] = junto;
      this._cacheMeses = cache;
      await this.salvarMes(mes, junto);
    }
  },

  async buscarIntervalo(start, end, rotulo) {
    const bag = [];
    const ini = new Date(start + "T12:00:00");
    const fim = new Date(end + "T12:00:00");
    const total = Math.max(1, Math.round((fim - ini) / 86400000));
    let cursor = start;
    while (cursor <= end) {
      const sliceEnd = this.addDays(cursor, 89);
      const ate = sliceEnd > end ? end : sliceEnd;
      const feito = new Date(cursor + "T12:00:00");
      this.state.etapa = rotulo;
      this.state.pct = Math.max(8, Math.min(92, Math.round(((feito - ini) / 86400000) / total * 100)));
      this.render();
      const payload = await this.fetchOutcome(cursor, ate, 0);
      this.collect(payload, bag);
      cursor = this.addDays(ate, 1);
    }
    return bag;
  },

  async fetchOutcome(start, end, depth, tipo) {
    const endpoint = "/bulk-data/v1/outcome?startDate=" + encodeURIComponent(start)
      + "&endDate=" + encodeURIComponent(end)
      + "&selectionType=" + (tipo === "P" ? "P" : "I") + "&correctionIndexerId=0&correctionDate=2023-01-01&withAuthorizations=false";
    try {
      return await window.siengeFetchWithRetry(endpoint, 1);
    } catch (err) {
      const st = Number(err && err.status);
      const pesado = st === 500 || st === 502 || st === 503 || st === 504 || st === 507;
      const a = new Date(String(start).slice(0, 10) + "T12:00:00");
      const b = new Date(String(end).slice(0, 10) + "T12:00:00");
      const dias = Math.round((b - a) / 86400000);
      if (!pesado || depth > 10 || !(dias >= 14)) {
        if (st === 502) throw new Error("O Sienge não respondeu ao contas a pagar (502). Atualize de novo.");
        throw err;
      }
      const meio = new Date(a.getTime() + Math.floor((b - a) / 2));
      const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
      const esqFim = iso(meio);
      const dir = new Date(meio.getTime());
      dir.setDate(dir.getDate() + 1);
      const dirIni = iso(dir);
      if (esqFim <= start || dirIni > end) throw err;
      const left = await this.fetchOutcome(start, esqFim, depth + 1, tipo);
      const right = await this.fetchOutcome(dirIni, end, depth + 1, tipo);
      return { data: this.payloadRows(left).concat(this.payloadRows(right)) };
    }
  },

  async load() {
    if (this.state.loading) return;
    this.state.loading = true;
    this.state.error = "";
    this.state.aviso = "";
    this.state.etapa = "Lendo o histórico na nuvem…";
    this.state.pct = 8;
    this.render();
    const corte = this.corte();
    try {
      if (typeof window.siengeFetchWithRetry !== "function") throw new Error("API Sienge indisponível.");
      let cache = null;
      try { cache = await this.lerTudo(); } catch (e) { cache = null; }
      this._cacheMeses = (cache && cache.meses) || {};
      const coberto = (cache && cache.cobertoAte) || "";
      let historico = [];
      Object.keys(this._cacheMeses).forEach((mes) => {
        this._cacheMeses[mes].forEach((r) => {
          if (r.registered >= corte.anoIni && r.registered <= corte.histEnd) historico.push(r);
        });
      });
      if (!coberto || coberto < corte.histEnd) {
        const gapIni = coberto && coberto >= corte.anoIni ? this.addDays(coberto, 1) : corte.anoIni;
        const rotulo = !coberto
          ? "Buscando os últimos 7 meses no Sienge…"
          : "Buscando os meses que faltam no Sienge…";
        const bag = await this.buscarIntervalo(this.addDays(gapIni, -this.LOOKBACK), corte.histEnd, rotulo);
        const novos = this.dedupe(bag).filter((r) => r.registered >= gapIni && r.registered <= corte.histEnd);
        this.state.etapa = "Salvando o histórico na nuvem…";
        this.state.pct = 94;
        this.render();
        try {
          await this.mesclar(novos, gapIni, corte.histEnd);
          await this.salvarMeta(corte.histEnd);
        } catch (e) {
          console.warn("[Dashboard] histórico", e);
          this.state.aviso = "Consultei o Sienge, mas não consegui gravar o histórico na nuvem.";
        }
        historico = historico.filter((r) => r.registered < gapIni).concat(novos);
      }
      this.state.etapa = "Buscando os últimos 90 dias…";
      this.state.pct = 96;
      this.render();
      let frescos = [];
      try {
        const bag = await this.buscarIntervalo(this.addDays(corte.apiFrom, -this.LOOKBACK), corte.today, "Buscando os últimos 90 dias…");
        frescos = this.dedupe(bag).filter((r) => r.registered >= corte.apiFrom && r.registered <= corte.today);
        this.state.etapa = "Salvando os últimos 90 dias na nuvem…";
        this.state.pct = 98;
        this.render();
        await this.mesclar(frescos, corte.apiFrom, corte.today);
        await this.salvarMeta(corte.today);
      } catch (e) {
        this.state.aviso = (e && e.message) ? e.message : "Não consegui atualizar os últimos 90 dias no Sienge.";
        frescos = [];
      }
      this.state.titles = this.dedupe(historico.concat(frescos));
      await this.carregarPagas(true);
      this.state.updatedAt = new Date();
      this.state.loaded = true;
      this.state.pct = 100;
      if (!this.state.titles.length && this.state.aviso) this.state.error = this.state.aviso;
    } catch (e) {
      this.state.error = (e && e.message) ? e.message : "Falha ao buscar os títulos no Sienge.";
      this.state.titles = [];
    }
    this.state.loading = false;
    this.render();
  },

  /* ---------- política e calendário ---------- */
  async carregarPolitica() {
    const I = window.ComprasIndicadores;
    let raw = {};
    try {
      const fb = this.fb();
      const snap = fb ? await fb.lerConfig(I.DOC, I.COLECAO) : null;
      if (snap && snap.exists()) raw = snap.data() || {};
    } catch (e) { raw = {}; }
    this.state.politica = I.lerPolitica(raw);
    this.render();
  },

  politica() {
    return this.state.politica || window.ComprasIndicadores.lerPolitica({});
  },

  prazo() {
    let raw = "{}";
    try { raw = localStorage.getItem("crm_compras_prazo_lancamento_v1") || "{}"; } catch (e) { raw = "{}"; }
    return window.ComprasIndicadores.lerPrazo(raw);
  },

  /* ---------- recortes ---------- */
  deptosAcesso() {
    const app = window.ComprasPrevisoesApp;
    const u = app && typeof app.sessionUser === "function" ? app.sessionUser() : null;
    const base = this.access();
    if (!base) return null;
    // Perfis da lista de diretoria (Configurações) veem todos.
    const vis = window.ComprasIndicadores.deptosVisiveis(u || {}, this.politica());
    if (!vis) return null;
    return base;
  },

  docsTodos() {
    const I = window.ComprasIndicadores;
    const access = this.deptosAcesso();
    const lista = access ? access.map((a) => ({ id: String(a.id), name: this.fold(a.name || a.id) })) : null;
    // 18/12/2026: por mês de pagamento (parcelas pagas no mês, emissão → pagamento).
    const pagas = this.state.pagas || {};
    const docs = [];
    Object.keys(pagas).forEach((m) => { I.pagasNoMes(pagas[m], m, this.politica(), this.prazo()).forEach((d) => docs.push(d)); });
    const key = String(this.state.deptKey || "");
    const kf = this.fold(key);
    return docs.filter((d) => I.noDepto(d, lista)
      && (!key || d.depts.some((x) => x.id === key || this.fold(x.id) === kf || this.fold(x.name) === kf)));
  },

  mesesJanela() {
    return window.ComprasIndicadores.meses(this.state.mes || this.isoToday().slice(0, 7), 6);
  },

  deptOptions() {
    const access = this.deptosAcesso();
    if (Array.isArray(access)) {
      return access.map((a) => ({ id: String(a.id), label: a.label || a.name || a.id }));
    }
    const map = new Map();
    (this.state.titles || []).forEach((row) => {
      (row.depts || []).forEach((d) => {
        const id = d.id || this.fold(d.name);
        if (!id || map.has(id)) return;
        map.set(id, d.name || d.id);
      });
    });
    return [...map.entries()]
      .map(([id, label]) => ({ id, label: String(label).toUpperCase() }))
      .sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
  },

  nomeMes(ym, curto) {
    const n = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
    const m = n[Number(ym.slice(5, 7)) - 1] || "";
    return curto ? m + "/" + ym.slice(2, 4) : m + "/" + ym.slice(0, 4);
  },

  fmtBrl(v) {
    return "R$ " + (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  },

  /* Verde: até a política; amarelo: até 20% abaixo; vermelho: abaixo disso. */
  corPrazo(pag, pol) {
    if (pag == null || pol == null) return "";
    if (pag >= pol) return "bom";
    return pag >= pol * 0.8 ? "atencao" : "ruim";
  },

  /* ---------- pedaços da tela ---------- */
  /* 14/12/2026 (Z91): cartão verde de resumo do mês e do filtro de tipo. */
  heroHtml(docsMes) {
    const I = window.ComprasIndicadores;
    const g = this.state.grupo;
    const r = I.resumo(g ? docsMes.filter((d) => d.grupo === g) : docsMes);
    const alvo = g ? this.politica().grupos[g].prazo : null;
    const k = (rot, val, sub, cls) => '<div class="cdash-hk' + (cls ? " " + cls : "") + '"><span>' + rot + "</span><b>" + val + "</b>" + (sub ? "<small>" + sub + "</small>" : "") + "</div>";
    return '<div class="cdash-hero"><div class="cdash-hero-p"><span>PMP · notas pagas em ' + this.nomeMes(this.state.mes) + (g ? " · " + g : " · todos os tipos") + "</span>"
      + "<b>" + (r.pag == null ? "—" : this.fmtDays(r.pag) + " dias") + "</b><small>dias da emissão até o pagamento · " + (alvo != null ? "política " + alvo + " dias após a emissão" : "NFE " + this.politica().grupos.NFE.prazo + " d · NFS " + this.politica().grupos.NFS.prazo + " d · NFJ " + this.politica().grupos.NFJ.prazo + " d") + "</small></div>"
      + '<div class="cdash-hero-k">'
      + k("Documentos", this.fmtInt(r.n), this.esc(this.fmtBrl(r.valor)))
      + k("Emissão → lançamento", r.lanc == null ? "—" : this.fmtDays(r.lanc) + " d", "média ponderada")
      + k("Dentro da política", r.dentroPct == null ? "—" : Math.round(r.dentroPct) + "%", "dos documentos pagos")
      + k("Pagos antes do mínimo", this.fmtInt(r.antes), r.antes ? "fora do procedimento" : "nenhum", r.antes ? "ruim" : "")
      + "</div></div>";
  },

  cardsHtml(docsMes) {
    const I = window.ComprasIndicadores;
    const pol = this.politica();
    const SEL = { bom: "No prazo", atencao: "Perto do limite", ruim: "Abaixo da política" };
    return '<div class="cdash-cards">' + I.GRUPOS.map((g) => {
      const r = I.resumo(docsMes.filter((d) => d.grupo === g));
      const alvo = pol.grupos[g].prazo;
      const cor = this.corPrazo(r.pag, alvo);
      const on = this.state.grupo === g ? " on" : "";
      const pct = r.dentroPct == null ? null : Math.round(r.dentroPct);
      return '<button type="button" class="cdash-card' + on + '" data-grupo="' + g + '">'
        + '<div class="cdash-card-top"><b>' + g + '</b><span>' + this.fmtInt(r.n) + " doc. · " + this.esc(this.fmtBrl(r.valor)) + "</span></div>"
        + '<div class="cdash-card-nums"><div><span>Emissão → lançamento</span><strong>' + (r.lanc == null ? "—" : this.fmtDays(r.lanc) + "<small> d</small>") + "</strong></div>"
        + '<div class="' + cor + '"><span>PMP · política ' + alvo + " d</span><strong>" + (r.pag == null ? "—" : this.fmtDays(r.pag) + "<small> d</small>") + "</strong>"
        + (cor ? '<em class="cdash-tag ' + cor + '">' + SEL[cor] + "</em>" : "") + "</div></div>"
        + '<div class="cdash-card-bar"><span>Dentro da política</span><i><u style="width:' + (pct || 0) + '%"></u></i><b>' + (pct == null ? "—" : pct + "%") + "</b></div>"
        + '<div class="cdash-card-pe' + (r.antes ? " ruim" : "") + '">' + (r.antes ? "⚠ " + this.fmtInt(r.antes) + " pago" + (r.antes > 1 ? "s" : "") + " antes do mínimo" : "✓ Nenhum pago antes do mínimo") + "</div>"
        + "</button>";
    }).join("") + "</div>";
  },

  /* 14/12/2026 (Z91): colunas agrupadas por mês (lançamento e PMP), em HTML: o tamanho do texto não muda com a largura. */
  graficoHtml(docs) {
    const I = window.ComprasIndicadores;
    const meses = this.mesesJanela();
    const g = this.state.grupo;
    const base = g ? docs.filter((d) => d.grupo === g) : docs;
    const pontos = meses.map((m) => I.resumo(base.filter((d) => d.mes === m)));
    const alvo = g ? this.politica().grupos[g].prazo : null;
    const vals = [];
    pontos.forEach((p) => { if (p.lanc != null) vals.push(p.lanc); if (p.pag != null) vals.push(p.pag); });
    if (alvo != null) vals.push(alvo);
    if (!vals.length) return "";
    const topo = Math.max.apply(null, vals);
    const passo = topo <= 10 ? 2 : topo <= 25 ? 5 : topo <= 60 ? 10 : 20;
    const max = Math.ceil(topo * 1.12 / passo) * passo;
    const pc = (v) => Math.max(0, Math.min(100, v / max * 100));
    let grade = "";
    for (let v = 0; v <= max; v += passo) grade += '<div class="cdash-gl" style="bottom:' + pc(v) + '%"><span>' + v + "</span></div>";
    const col = (v, cls, nome, m, p) => '<div class="cdash-bar ' + cls + '" style="height:' + (v == null ? 0 : Math.max(pc(v), 0.8)) + '%" title="'
      + this.esc(this.nomeMes(m) + " · " + nome + ": " + (v == null ? "sem dados" : this.fmtDays(v) + " dias") + " · " + p.n + " doc.") + '">'
      + (v == null ? "" : "<b>" + this.fmtDays(v) + "</b>") + "</div>";
    const grupos = meses.map((m, i) => {
      const p = pontos[i];
      const fora = alvo != null && p.pag != null && p.pag < alvo ? " fora" : "";
      return '<div class="cdash-mes' + (m === this.state.mes ? " sel" : "") + '" data-mes="' + m + '"><div class="cdash-cols">'
        + col(p.lanc, "lanc", "Emissão → lançamento", m, p) + col(p.pag, "pag" + fora, "PMP", m, p) + "</div>"
        + '<div class="cdash-mes-rot">' + this.nomeMes(m, true) + "<small>" + this.fmtInt(p.n) + " doc.</small></div></div>";
    }).join("");
    const linhaAlvo = alvo != null ? '<div class="cdash-alvo" style="bottom:' + pc(alvo) + '%"><span>política ' + alvo + " d</span></div>" : "";
    return '<div class="cdash-bloco"><div class="cdash-bloco-cab"><h3>Prazos médios por mês de pagamento' + (g ? " · " + g : " · todos os tipos") + " <small>(dias)</small></h3>"
      + '<div class="cdash-leg"><span><i class="lanc"></i>Emissão → lançamento</span><span><i class="pag"></i>PMP</span>'
      + (alvo != null ? '<span><i class="pag fora"></i>PMP abaixo da política</span><span><i class="tr"></i>Política</span>' : "") + "</div></div>"
      + '<div class="cdash-graf"><div class="cdash-area">' + grade + linhaAlvo + '<div class="cdash-meses">' + grupos + "</div></div></div>"
      + '<p class="cdash-cap">Toque num mês para ver os detalhes dele abaixo.</p>'
      + '<details class="cdash-tab"><summary>Ver em tabela</summary><div class="cc-scroll"><table class="cc-table"><thead><tr><th>Mês</th><th class="is-right">Documentos</th><th class="is-right">Lançamento (d)</th><th class="is-right">PMP (d)</th><th class="is-right">Antes do mínimo</th></tr></thead><tbody>'
      + pontos.map((p, i) => "<tr><td>" + this.nomeMes(meses[i]) + '</td><td class="is-right">' + this.fmtInt(p.n) + '</td><td class="is-right">' + this.fmtDays(p.lanc) + '</td><td class="is-right">' + this.fmtDays(p.pag) + '</td><td class="is-right">' + this.fmtInt(p.antes) + "</td></tr>").join("")
      + "</tbody></table></div></details></div>";
  },

  deptHtml(docsMes) {
    const I = window.ComprasIndicadores;
    const g = this.state.grupo;
    const alvo = g ? this.politica().grupos[g].prazo : null;
    const base = g ? docsMes.filter((d) => d.grupo === g) : docsMes;
    const linhas = I.porDepartamento(base).map((dp) => Object.assign({ nome: dp.nome }, I.resumo(dp.docs)))
      .sort((a, b) => b.antes - a.antes || (a.dentroPct == null ? 101 : a.dentroPct) - (b.dentroPct == null ? 101 : b.dentroPct) || a.nome.localeCompare(b.nome, "pt-BR"));
    if (!linhas.length) return "";
    const t = I.resumo(base);
    const barra = (v) => v == null ? "—" : '<span class="cdash-mini"><i><u style="width:' + Math.round(v) + '%"></u></i>' + Math.round(v) + "%</span>";
    const pmp = (r) => { const c = alvo != null ? this.corPrazo(r.pag, alvo) : ""; return '<span class="cdash-num ' + c + '">' + this.fmtDays(r.pag) + "</span>"; };
    const cel = (r) => '<td class="is-right">' + this.fmtInt(r.n) + '</td><td class="is-right">' + this.esc(this.fmtBrl(r.valor)) + '</td><td class="is-right">' + this.fmtDays(r.lanc) + '</td><td class="is-right">' + pmp(r)
      + '</td><td>' + barra(r.dentroPct) + '</td><td class="is-right' + (r.antes ? " cdash-ruim" : "") + '">' + this.fmtInt(r.antes) + "</td>";
    return '<div class="cdash-bloco"><div class="cdash-bloco-cab"><h3>Por departamento · ' + this.nomeMes(this.state.mes) + (g ? " · " + g : "") + "</h3></div>"
      + '<div class="cc-scroll"><table class="cc-table"><colgroup><col style="width:26%"><col style="width:10%"><col style="width:14%"><col style="width:13%"><col style="width:10%"><col style="width:16%"><col style="width:11%"></colgroup>'
      + '<thead><tr><th>Departamento</th><th class="is-right">Documentos</th><th class="is-right">Valor</th><th class="is-right">Emissão → lanç. (d)</th><th class="is-right">PMP (d)</th><th>Dentro da política</th><th class="is-right">Antes do mínimo</th></tr></thead><tbody>'
      + linhas.map((r) => '<tr><td title="' + this.esc(r.nome) + '">' + this.esc(r.nome) + "</td>" + cel(r) + "</tr>").join("")
      + "</tbody><tfoot><tr><td>Total</td>" + cel(t) + "</tr></tfoot></table></div></div>";
  },

  foraDoProcedimento(docsMes) {
    const g = this.state.grupo;
    return docsMes.filter((d) => d.antes && (!g || d.grupo === g))
      .sort((a, b) => b.diasAntes - a.diasAntes || (a.pago1 < b.pago1 ? 1 : -1));
  },

  listaHtml(docsMes) {
    const todos = this.foraDoProcedimento(docsMes);
    const cred = this.state.credor;
    const rank = new Map();
    todos.forEach((d) => { const k = d.credor || "—"; rank.set(k, (rank.get(k) || 0) + 1); });
    const top = [...rank.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pt-BR"));
    const vis = cred ? todos.filter((d) => (d.credor || "—") === cred) : todos;
    const chips = top.slice(0, 8).map(([k, n]) => '<button type="button" class="cdash-chip' + (k === cred ? " on" : "") + '" data-credor="' + this.esc(k) + '">' + this.esc(k) + " <b>" + n + "</b></button>").join("");
    const sel = '<select id="cdash-credor"><option value="">Todos os credores (' + top.length + ")</option>"
      + top.map(([k, n]) => '<option value="' + this.esc(k) + '"' + (k === cred ? " selected" : "") + ">" + this.esc(k) + " (" + n + ")</option>").join("") + "</select>";
    const dep = (d) => d.depts.map((x) => x.name || x.id).join(", ") || "—";
    return '<div class="cdash-bloco"><div class="cdash-bloco-cab"><h3>Pagos antes do mínimo · ' + this.nomeMes(this.state.mes) + " <span>" + this.fmtInt(todos.length) + "</span></h3>"
      + (todos.length ? '<div class="cdash-acoes">' + sel + '<button type="button" class="cdash-btn sec" id="cdash-csv">Exportar CSV</button></div>' : "") + "</div>"
      + (todos.length ? '<div class="cdash-chips">' + chips + "</div>"
        + '<div class="cc-scroll"><table class="cc-table"><thead><tr><th>Documento</th><th>Tipo</th><th>Credor</th><th>Departamento</th><th>Emissão</th><th>Lançamento</th><th>Mínimo</th><th>1º pagamento</th><th class="is-right">Dias antes</th><th class="is-right">Valor</th></tr></thead><tbody>'
        + vis.map((d) => "<tr><td>" + this.esc(d.doc + (d.numero ? " " + d.numero : "")) + '<small class="cdash-sub">Título ' + this.esc(d.id) + "</small></td><td>" + d.grupo + "</td><td>" + this.esc(d.credor || "—") + "</td><td>" + this.esc(dep(d))
          + "</td><td>" + this.fmtBr(d.issue) + "</td><td>" + this.fmtBr(d.registered) + "</td><td>" + this.fmtBr(d.minimo) + '</td><td class="cdash-ruim">' + this.fmtBr(d.pago1)
          + '</td><td class="is-right cdash-ruim">' + this.fmtInt(d.diasAntes) + '</td><td class="is-right">' + this.esc(this.fmtBrl(d.valor)) + "</td></tr>").join("")
        + "</tbody></table></div>"
        : '<p class="cdash-ok">✓ Nenhuma nota paga antes do mínimo de 7 dias úteis neste mês.</p>')
      + "</div>";
  },

  exportarCsv() {
    const docs = this.foraDoProcedimento(this.docsTodos().filter((d) => d.mes === this.state.mes))
      .filter((d) => !this.state.credor || (d.credor || "—") === this.state.credor);
    const q = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
    const linhas = [["Título", "Documento", "Número", "Tipo", "Credor", "Departamento", "Emissão", "Lançamento", "Mínimo permitido", "1º pagamento", "Dias antes do mínimo", "Valor"].map(q).join(";")]
      .concat(docs.map((d) => [d.id, d.doc, d.numero, d.grupo, d.credor, d.depts.map((x) => x.name || x.id).join(", "), this.fmtBr(d.issue), this.fmtBr(d.registered), this.fmtBr(d.minimo), this.fmtBr(d.pago1), d.diasAntes, String((d.valor || 0).toFixed(2)).replace(".", ",")].map(q).join(";")));
    const blob = new Blob(["﻿" + linhas.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "pagos-antes-do-minimo-" + this.state.mes + ".csv";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  },

  render() {
    const root = document.getElementById("compras-dashboard-root");
    if (!root) return;
    this.injectCss();
    if (!this.state.mes) this.state.mes = this.isoToday().slice(0, 7);
    const options = this.deptOptions();
    const access = this.deptosAcesso();
    const locked = Array.isArray(access) && options.length <= 1;
    if (locked && options[0]) this.state.deptKey = options[0].id;
    const known = new Set(options.map((o) => o.id));
    if (this.state.deptKey && !known.has(this.state.deptKey)) this.state.deptKey = "";
    const selDept = '<select id="cdash-dept"' + (locked ? " disabled" : "") + ">"
      + (locked ? "" : '<option value="">Todos</option>')
      + options.map((o) => '<option value="' + this.esc(o.id) + '"' + (o.id === this.state.deptKey ? " selected" : "") + ">" + this.esc(o.label) + "</option>").join("")
      + "</select>";
    const mesesSel = window.ComprasIndicadores.meses(this.isoToday().slice(0, 7), 6).slice().reverse();
    const selMes = '<select id="cdash-mes">' + mesesSel.map((m) => '<option value="' + m + '"' + (m === this.state.mes ? " selected" : "") + ">" + this.nomeMes(m) + "</option>").join("") + "</select>";
    const grupos = ["", "NFE", "NFS", "NFJ"].map((g) => '<button type="button" class="' + (this.state.grupo === g ? "on" : "") + '" data-grupo="' + g + '">' + (g || "Todos") + "</button>").join("");
    let body;
    if (this.state.loading) {
      const pct = Math.max(8, Math.min(96, Number(this.state.pct) || 12));
      body = '<div class="ml-load cdash-load"><div class="loading-spinner" aria-hidden="true"></div>'
        + '<div class="loading-status-text">' + this.esc(this.state.etapa || "Buscando os títulos a pagar…") + "</div>"
        + '<div class="ml-load-track"><div class="loading-progress-bar" style="width:' + pct + '%"></div></div></div>';
    } else if (this.state.error) {
      body = '<div class="cdash-msg">' + this.esc(this.state.error) + "</div>";
    } else if (Array.isArray(access) && !access.length) {
      body = '<div class="cdash-msg">Seu usuário não tem departamento cadastrado.</div>';
    } else {
      const docs = this.docsTodos();
      const docsMes = docs.filter((d) => d.mes === this.state.mes);
      body = (docsMes.length ? this.heroHtml(docsMes) + this.cardsHtml(docsMes) : '<div class="cdash-msg">Nenhuma NFE, NFS ou NFJ paga em ' + this.nomeMes(this.state.mes) + ((this.state.pagas || {})[this.state.mes] ? "" : " (mês ainda sem posição: clique em Atualizar)") + ".</div>")
        + this.graficoHtml(docs)
        + (docsMes.length ? this.deptHtml(docsMes) + this.listaHtml(docsMes) : "")
        + '<details class="cdash-info"><summary>ℹ Como é calculado</summary><p class="cdash-cap">Mês = mês do pagamento: entram as parcelas pagas no mês escolhido, de notas emitidas em qualquer data. PMP = dias corridos da emissão da nota até o pagamento de cada parcela paga no mês, em média ponderada pelo valor. Emissão → lançamento é dessas mesmas notas. Mínimo permitido = lançamento + mínimo do dia da semana, pulando os dias '
        + this.prazo().semDe + " a " + this.prazo().semAte + " do mês (Compras › Configurações). Política: NFE " + this.politica().grupos.NFE.prazo + " d, NFS " + this.politica().grupos.NFS.prazo + " d, NFJ " + this.politica().grupos.NFJ.prazo + " d após a emissão.</p></details>"
        + (this.state.aviso ? '<p class="cdash-cap">' + this.esc(this.state.aviso) + "</p>" : "");
    }
    root.innerHTML = '<div class="cdash">'
      + '<div class="cdash-top"><div class="cdash-filtros"><label class="cdash-field">Mês do pagamento ' + selMes + '</label><label class="cdash-field">Departamento ' + selDept + "</label>"
      + '<div class="cdash-seg" role="group" aria-label="Tipo de nota">' + grupos + "</div></div>"
      + '<div class="cdash-side">' + this.posicaoHtml()
      + '<button type="button" class="cdash-btn" id="cdash-refresh">Atualizar</button></div></div>'
      + body + "</div>";
    const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
    on("cdash-dept", "change", (e) => { this.state.deptKey = e.target.value; this.render(); });
    on("cdash-mes", "change", (e) => { this.state.mes = e.target.value; this.state.credor = ""; this.render(); });
    on("cdash-credor", "change", (e) => { this.state.credor = e.target.value; this.render(); });
    on("cdash-refresh", "click", async () => {
      const msg = "Buscar agora no Sienge? Pode levar alguns minutos. A posição é atualizada todo dia às 7h.";
      const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm(msg) : confirm(msg);
      if (ok) this.load();
    });
    on("cdash-csv", "click", () => this.exportarCsv());
    root.querySelectorAll("[data-grupo]").forEach((b) => b.addEventListener("click", () => {
      const g = b.getAttribute("data-grupo");
      this.state.grupo = this.state.grupo === g ? "" : g;
      this.render();
    }));
    root.querySelectorAll(".cdash-mes[data-mes]").forEach((b) => b.addEventListener("click", () => {
      const m = b.getAttribute("data-mes");
      if (m && m !== this.state.mes) { this.state.mes = m; this.state.credor = ""; this.render(); }
    }));
    root.querySelectorAll("[data-credor]").forEach((b) => b.addEventListener("click", () => {
      const k = b.getAttribute("data-credor");
      this.state.credor = this.state.credor === k ? "" : k;
      this.render();
    }));
  },

  init() {
    this.state.inited = true;
    if (!this.state.politica) this.carregarPolitica();
    this.render();
    // 14/12/2026 (Z90): ao entrar, só lê o histórico salvo (batimento das 7h no servidor). O Sienge só com "Atualizar".
    if (!this.state.loaded && !this.state.loading) this.carregarDaNuvem();
  },

  /* Lê o histórico salvo pela rotina das 7h (api/_lib/compras-dashboard-rotina.js), sem consultar o Sienge. */
  async carregarDaNuvem() {
    this.state.loading = true;
    this.state.error = "";
    this.state.aviso = "";
    this.state.etapa = "Lendo a posição salva…";
    this.state.pct = 40;
    this.render();
    try {
      const corte = this.corte();
      const cache = await this.lerTudo();
      this._cacheMeses = (cache && cache.meses) || {};
      const linhas = [];
      Object.keys(this._cacheMeses).forEach((mes) => this._cacheMeses[mes].forEach((r) => { if (r.registered >= corte.anoIni && r.registered <= corte.today) linhas.push(r); }));
      this.state.titles = this.dedupe(linhas);
      try { await this.carregarPagas(false); } catch (e) { this.state.pagas = {}; }
      let rot = null;
      try { rot = await this.fb().lerConfiguracao("compras_dashboard_rotina/estado"); if (typeof rot === "string") rot = JSON.parse(rot); } catch (e) { rot = null; }
      this.state.rotina = rot || null;
      this.state.posicao = (cache && cache.posicao) || null;
      this.state.updatedAt = this.state.posicao ? new Date(this.state.posicao) : null;
      this.state.loaded = true;
      if (!this.state.titles.length) this.state.error = "Ainda não há posição salva. A primeira sai na atualização das 7h; se precisar agora, clique em Atualizar.";
    } catch (e) {
      this.state.error = "Não consegui ler a posição salva: " + ((e && e.message) || e);
    }
    this.state.loading = false;
    this.render();
  },

  /* Linha da posição: "Posição de dd/mm às hh:mm" + selo da rotina de hoje. */
  posicaoHtml() {
    const d = this.state.updatedAt;
    const txt = d ? "Posição de " + d.toLocaleDateString("pt-BR") + " às " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "Sem posição salva";
    const r = this.state.rotina;
    const hoje = this.isoToday();
    const agoraH = new Date().getHours();
    let selo = "";
    if (r && r.dia === hoje && (r.fase === "buscar" || r.fase === "gravar")) selo = '<span class="cdash-selo andamento">Atualização das 7h em andamento (parte ' + (Math.min((r.i || 0) + 1, (r.fatias || []).length || 1)) + " de " + ((r.fatias || []).length || 1) + ")</span>";
    else if ((!d || this.isoDate(this.state.posicao) < hoje) && agoraH >= 9) selo = '<span class="cdash-selo erro" title="' + this.esc((r && r.erro) || "") + '">A atualização das 7h não concluiu' + (r && r.erro ? ": " + this.esc(r.erro) : "") + "</span>";
    return '<span class="cdash-when">' + this.esc(txt) + "</span>" + selo;
  },
};

window.ComprasDashboardApp = ComprasDashboardApp;

document.addEventListener("tabChanged", function (e) {
  if (e.detail === "compras-dashboard" && window.ComprasDashboardApp) {
    ComprasDashboardApp.init();
  }
});
