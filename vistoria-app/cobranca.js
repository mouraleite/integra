/*
 * Integra no celular › Cobrança (reorganizada em 10/12/2026).
 * Total em atraso, aging e % de atraso, a partir de estoque_comercial (batimento diário com o Sienge, o mesmo total
 * do Dashboard de inadimplência). Um contrato conta uma vez (título, nº ou id do contrato).
 *   atraso    = soma de kpi_vencidas dos contratos inadimplentes (com encargos);
 *   recebido  = soma de received_amount (recebido líquido, posição do batimento diário do estoque) da carteira:
 *               contratos adimplentes e inadimplentes, mais o recebido dos contratos DISTRATADOS NO MÊS (só no mês
 *               do distrato: virou o mês, sai do denominador) e, se marcado, também os quitados;
 *   % atraso  = atraso ÷ (recebido + atraso). Ex.: recebeu 100 e tem 10 em atraso → 10 ÷ 110 = 9,1%.
 * Aging pelos dias da parcela vencida mais antiga (open_parcelas). Filtro de aging (10/12/2026): "31+ dias" é o corte
 * do resultado operacional (valores e contratos com 31 dias de atraso ou mais); vale para totais, %, lista e gráfico.
 * Histórico por fechamento (2º dia útil): atraso dos snapshots do Dashboard de inadimplência (inadimplencia_snapshots,
 * is_month_close); contratos ativos da carteira gravada no snapshot (extra.carteira, desde 10/12/2026) ou, nos
 * fechamentos antigos, estimados: ativos de hoje − vendas depois do fechamento + distratos depois + quitações depois.
 * Navegação em níveis: Visão geral → Empreendimento → faixa de atraso → clientes pendentes (toque no cliente
 * mostra as parcelas vencidas). Os dados dos clientes ficam só na memória do app (não vão para o aparelho).
 */
(function () {
  "use strict";

  const FAIXAS = [
    { id: "f1", nome: "1 a 30 dias", de: 1, ate: 30, cor: "#facc15" },
    { id: "f2", nome: "31 a 60 dias", de: 31, ate: 60, cor: "#f59e0b" },
    { id: "f3", nome: "61 a 90 dias", de: 61, ate: 90, cor: "#f97316" },
    { id: "f4", nome: "91 a 180 dias", de: 91, ate: 180, cor: "#dc2626" },
    { id: "f5", nome: "Mais de 180 dias", de: 181, ate: 1e9, cor: "#7f1d1d" }
  ];
  const SEM_DATA = { id: "sd", nome: "Sem data", cor: "#94a3b8" };
  const CHAVE_QUIT = "integra-celular-cobranca-quitados";
  const CHAVE_AGING = "integra-celular-cobranca-aging";
  // Filtro de aging: "" todos, "31" = 31 dias ou mais (resultado operacional), ou uma faixa.
  const FILTROS_AGING = [{ id: "", nome: "Todos" }, { id: "31", nome: "31+ dias" }].concat(FAIXAS.map((f) => ({ id: f.id, nome: f.nome.replace(" dias", "d").replace("Mais de ", ">") })));
  const est = { raiz: null, carregando: false, erro: "", dados: null, quitados: false,
    nivel: { emp: "", faixa: "", clientes: false }, aging: "", hist: null, lendoHist: false, grafico: null, ordemEmp: "pct", ordemCli: "valor", busca: "", cliAberto: "", mostrar: 20, mostrarEmp: 15 };
  try { est.quitados = localStorage.getItem(CHAVE_QUIT) === "1"; est.aging = localStorage.getItem(CHAVE_AGING) || ""; } catch (e) {}
  if (!FILTROS_AGING.some((f) => f.id === est.aging)) est.aging = "";
  const passaAging = (faixa) => !est.aging || (est.aging === "31" ? (faixa !== "f1" && faixa !== "sd") : faixa === est.aging);

  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const curto = (n) => {
    const v = num(n), a = Math.abs(v);
    if (a >= 1e6) return "R$ " + (v / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " mi";
    if (a >= 1e3) return "R$ " + Math.round(v / 1e3).toLocaleString("pt-BR") + " mil";
    return "R$ " + Math.round(v).toLocaleString("pt-BR");
  };
  const brl = (n) => "R$ " + num(n).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pct = (v) => (v == null ? "—" : num(v).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%");
  const int = (n) => Math.round(num(n)).toLocaleString("pt-BR");
  const dataBr = (s) => (s && String(s).length >= 10 ? String(s).slice(8, 10) + "/" + String(s).slice(5, 7) + "/" + String(s).slice(2, 4) : "—");
  const hojeIso = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const chaveContrato = (r) => String(r.receivable_bill_id || r.contract_number || r.contract_id || "");
  const dobra = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const faixaDe = (dias) => FAIXAS.find((f) => dias >= f.de && dias <= f.ate) || null;
  const faixaPorId = (id) => FAIXAS.find((f) => f.id === id) || SEM_DATA;
  const corPct = (p) => (p >= 5 ? "ruim" : p >= 2 ? "aviso" : "");

  async function supa() {
    if (!window.sb) await new Promise((ok) => window.addEventListener("supabase-pronto", ok, { once: true }));
    return window.sb;
  }
  async function todas(montar) {
    const out = [];
    for (let de = 0; de < 50000; de += 1000) {
      const r = await montar().range(de, de + 999);
      if (r.error) throw new Error(r.error.message);
      out.push(...(r.data || []));
      if (!r.data || r.data.length < 1000) break;
    }
    return out;
  }

  async function carregar(forcar) {
    if (!forcar && est.dados && Date.now() - est.dados.lidoEm < 30 * 60000) { pintar(); return; }
    est.carregando = true; est.erro = "";
    pintar();
    try {
      const sb = await supa();
      const [ativos, quit, inad, distr] = await Promise.all([
        todas(() => sb.from("estoque_comercial").select("id, enterprise_id, enterprise_name, rel_fin, received_amount, kpi_vencidas, receivable_bill_id, contract_number, contract_id, atualizado_em").in("rel_fin", ["adimplente", "inadimplente"]).order("id")),
        todas(() => sb.from("estoque_comercial").select("id, enterprise_id, enterprise_name, received_amount, receivable_bill_id, contract_number, contract_id, quitacao_date").eq("rel_fin", "quitado").order("id")),
        todas(() => sb.from("estoque_comercial").select("id, name, enterprise_id, enterprise_name, customer_id, customer_name, receivable_bill_id, contract_number, contract_id, kpi_vencidas, open_parcelas").eq("rel_fin", "inadimplente").order("id")),
        todas(() => sb.from("estoque_comercial").select("id, enterprise_id, enterprise_name, received_amount, receivable_bill_id, contract_number, contract_id, distrato_data").eq("rel_fin", "distratado").order("id"))
      ]);
      const hoje = hojeIso();
      const emp = {};
      const E = (id, nome) => {
        const e = emp[id] || (emp[id] = { id, nome: "", contratos: 0, inad: 0, recebido: 0, recebidoQuit: 0, recebidoDist: 0, distratosMes: 0, atraso: 0, faixas: {} });
        if (nome && !e.nome) e.nome = String(nome).trim();
        return e;
      };
      let em = "";
      const vistos = new Set();
      ativos.forEach((r) => {
        const k = chaveContrato(r);
        if (!k || vistos.has(k)) return;
        vistos.add(k);
        if (r.atualizado_em && r.atualizado_em > em) em = r.atualizado_em;
        const e = E(String(r.enterprise_id), r.enterprise_name);
        e.contratos++;
        e.recebido += num(r.received_amount);
        if (r.rel_fin === "inadimplente") { e.inad++; e.atraso += num(r.kpi_vencidas); }
      });
      const vq = new Set(), quitDatas = [];
      quit.forEach((r) => {
        const k = chaveContrato(r);
        if (!k || vq.has(k) || vistos.has(k)) return;
        vq.add(k);
        E(String(r.enterprise_id), r.enterprise_name).recebidoQuit += num(r.received_amount);
        if (r.quitacao_date) quitDatas.push(String(r.quitacao_date).slice(0, 10));
      });
      // Distratados no mês corrente: o recebido deles entra no denominador só neste mês.
      const mesAtual = hoje.slice(0, 7), vd = new Set();
      distr.forEach((r) => {
        const k = chaveContrato(r);
        if (!k || vd.has(k) || vistos.has(k) || vq.has(k)) return;
        vd.add(k);
        if (String(r.distrato_data || "").slice(0, 7) !== mesAtual) return;
        const e = E(String(r.enterprise_id), r.enterprise_name);
        e.recebidoDist += num(r.received_amount); e.distratosMes++;
      });
      // Clientes pendentes: um por contrato (as unidades do mesmo contrato ficam juntas).
      const cli = {};
      inad.forEach((r) => {
        const k = chaveContrato(r);
        if (!k) return;
        const c = cli[k];
        if (c) { if (r.name && c.unidades.indexOf(r.name) < 0) c.unidades.push(r.name); return; }
        const parcelas = (Array.isArray(r.open_parcelas) ? r.open_parcelas : [])
          .map((o) => ({ due: String(o && o.due || "").slice(0, 10), val: num(o && o.val), venc: !!(o && (o.overdue === true || (o.due && String(o.due).slice(0, 10) < hoje))) }))
          .filter((o) => o.venc).sort((a, b) => a.due.localeCompare(b.due));
        const mais = parcelas.length && parcelas[0].due ? parcelas[0].due : "";
        const dias = mais ? Math.round((new Date(hoje + "T12:00:00") - new Date(mais + "T12:00:00")) / 864e5) : 0;
        const f = faixaDe(dias);
        cli[k] = { k, emp: String(r.enterprise_id), cliente: String(r.customer_name || "Cliente " + (r.customer_id || "")).trim(), unidades: r.name ? [r.name] : [],
          titulo: String(r.receivable_bill_id || ""), contrato: String(r.contract_number || ""), valor: num(r.kpi_vencidas), dias, faixa: f ? f.id : "sd", parcelas };
        E(String(r.enterprise_id), r.enterprise_name);
      });
      const clientes = Object.keys(cli).map((k) => cli[k]);
      clientes.forEach((c) => { const o = emp[c.emp].faixas[c.faixa] || (emp[c.emp].faixas[c.faixa] = { n: 0, v: 0 }); o.n++; o.v += c.valor; });
      const lista = Object.keys(emp).map((k) => emp[k]).filter((e) => e.contratos || e.recebidoQuit || e.recebidoDist);
      lista.forEach((e) => { if (!e.nome) e.nome = "Empreendimento " + e.id; });
      est.dados = { lidoEm: Date.now(), em, emp: lista, clientes, quitDatas, hoje };
      est.hist = null;
    } catch (e) {
      est.erro = (e && e.message) || String(e);
    }
    est.carregando = false;
    pintar();
  }

  const recebidoDe = (e) => e.recebido + e.recebidoDist + (est.quitados ? e.recebidoQuit : 0);
  // Atraso e contratos em atraso do empreendimento dentro do filtro de aging (pelas faixas de cada cliente).
  function atrasoDe(e) {
    if (!est.aging) return { v: e.atraso, n: e.inad };
    let v = 0, n = 0;
    Object.keys(e.faixas).forEach((k) => { if (passaAging(k)) { v += e.faixas[k].v; n += e.faixas[k].n; } });
    return { v, n };
  }
  const pctDe = (e) => { const a = atrasoDe(e).v, base = recebidoDe(e) + a; return base > 0 ? a / base * 100 : null; };
  function somar(L) {
    const t = { atraso: 0, recebido: 0, recebidoDist: 0, distratosMes: 0, contratos: 0, inad: 0, faixas: {} };
    L.forEach((e) => {
      const a = atrasoDe(e);
      t.atraso += a.v; t.recebido += recebidoDe(e); t.recebidoDist += e.recebidoDist; t.distratosMes += e.distratosMes; t.contratos += e.contratos; t.inad += a.n;
      Object.keys(e.faixas).forEach((k) => { const o = t.faixas[k] || (t.faixas[k] = { n: 0, v: 0 }); o.n += e.faixas[k].n; o.v += e.faixas[k].v; });
    });
    t.pct = t.recebido + t.atraso > 0 ? t.atraso / (t.recebido + t.atraso) * 100 : null;
    return t;
  }

  // ---------- histórico por fechamento (2º dia útil) ----------
  const mesBr = (iso) => ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][Number(iso.slice(5, 7)) - 1] + "/" + iso.slice(2, 4);
  function pearson(xs, ys) {
    const n = xs.length;
    if (n < 3) return null;
    const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
    return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
  }
  // Vendas e distratos de um mês (para estimar os ativos dos fechamentos antigos): batimento do banco ou Sienge.
  async function mesesVendas(meses) {
    const sb = await supa();
    const out = {};
    const r = await sb.from("comercial_batimento").select("id, vendas, distratos").in("id", meses);
    if (r.error) throw new Error(r.error.message);
    (r.data || []).forEach((l) => { out[l.id] = { vendas: Array.isArray(l.vendas) ? l.vendas : [], distratos: Array.isArray(l.distratos) ? l.distratos : [] }; });
    const A = window.ComercialApp;
    const faltam = meses.filter((m) => !out[m]);
    if (faltam.length && !(A && A.paginasSienge)) throw new Error("sem vendas de " + faltam.join(", "));
    for (const m of faltam) {
      const [y, mm] = m.split("-").map(Number);
      const ini = m + "-01", fim = m + "-" + String(new Date(y, mm, 0).getDate()).padStart(2, "0");
      const [a, c, q, d] = await Promise.all([2, 3, 4].map((st) => A.paginasSienge(`/sales-contracts?situation=${st}&initialIssueDate=${ini}&finalIssueDate=${fim}`))
        .concat([A.paginasSienge(`/sales-contracts?situation=3&initialCancelDate=${ini}&finalCancelDate=${fim}`)]));
      out[m] = { vendas: a.concat(c, q), distratos: d };
    }
    return out;
  }
  async function carregarHist() {
    if (est.lendoHist || !est.dados) return;
    est.lendoHist = true;
    const D = est.dados;
    try {
      const sb = await supa();
      const r = await sb.from("inadimplencia_snapshots").select("date, total_value, total_count, data_json, extra").eq("is_month_close", true).order("date", { ascending: true });
      if (r.error) throw new Error(r.error.message);
      const vistosMes = {};
      const pts = (r.data || []).filter((s) => num(s.total_value) > 1000).map((s) => {
        let dj = s.data_json;
        if (typeof dj === "string") { try { dj = JSON.parse(dj); } catch (e) { dj = {}; } }
        let v31 = 0, n31 = 0;
        ((dj && dj.companies) || []).forEach((c) => Object.keys(c.aging || {}).forEach((k) => { if (k !== "d0_30") { v31 += num(c.aging[k].value); n31 += num(c.aging[k].count); } }));
        const cart = s.extra && s.extra.carteira;
        return { data: String(s.date).slice(0, 10), v: num(s.total_value), n: num(s.total_count), v31, n31, ativos: cart && cart.ativos ? num(cart.ativos) : null, estimado: false };
      }).filter((p) => { const m = p.data.slice(0, 7); if (vistosMes[m]) return false; vistosMes[m] = true; return true; }).slice(-12);
      let aviso = "";
      const sem = pts.filter((p) => p.ativos == null);
      if (sem.length) {
        const hojeMes = D.hoje.slice(0, 7), meses = [];
        for (let m = sem[0].data.slice(0, 7); m <= hojeMes;) {
          meses.push(m);
          const [y, mm] = m.split("-").map(Number);
          m = mm === 12 ? (y + 1) + "-01" : y + "-" + String(mm + 1).padStart(2, "0");
        }
        try {
          const mv = await mesesVendas(meses);
          const vendas = new Map(), distr = new Map();
          Object.keys(mv).forEach((k) => {
            mv[k].vendas.forEach((c) => { const id = String(c && c.id != null ? c.id : ""); if (id) vendas.set(id, String(c.contractDate || c.issueDate || "").slice(0, 10)); });
            mv[k].distratos.forEach((c) => { const id = String(c && c.id != null ? c.id : ""); if (id) distr.set(id, String(c.cancellationDate || c.cancelDate || "").slice(0, 10)); });
          });
          const ativosHoje = D.emp.reduce((t, e) => t + e.contratos, 0);
          sem.forEach((p) => {
            let v = 0, d = 0, q = 0;
            vendas.forEach((dt) => { if (dt > p.data) v++; });
            distr.forEach((dt) => { if (dt > p.data) d++; });
            D.quitDatas.forEach((dt) => { if (dt > p.data) q++; });
            p.ativos = Math.max(0, ativosHoje - v + d + q);
            p.estimado = true;
          });
        } catch (e) { aviso = "Contratos ativos dos fechamentos antigos não puderam ser estimados (" + ((e && e.message) || e) + ")."; }
      }
      est.hist = { pts, aviso };
    } catch (e) {
      est.hist = { pts: [], aviso: "Histórico indisponível: " + ((e && e.message) || e) };
    }
    est.lendoHist = false;
    pintar();
  }
  function serieHist() {
    const h = est.hist;
    const op = est.aging === "31";
    return h.pts.map((p) => ({ data: p.data, ativos: p.ativos, estimado: p.estimado, v: op ? p.v31 : p.v, n: op ? p.n31 : p.n }));
  }
  function htmlHist() {
    if (!est.hist) {
      if (!est.lendoHist) setTimeout(carregarHist, 0);
      return `<div class="card"><div class="vd-tit">Contratos ativos × valor em atraso</div><p class="m2-sub">Lendo os fechamentos…</p></div>`;
    }
    const L = serieHist();
    if (!L.length) return `<div class="card"><div class="vd-tit">Contratos ativos × valor em atraso</div><p class="m2-sub">${esc(est.hist.aviso || "Sem fechamentos gravados.")}</p></div>`;
    const ok = L.filter((p) => p.ativos != null);
    const r = pearson(ok.map((p) => p.ativos), ok.map((p) => p.v));
    const forca = r == null ? "" : Math.abs(r) >= 0.7 ? "forte" : Math.abs(r) >= 0.4 ? "moderada" : "fraca";
    const txtR = r == null ? "Poucos fechamentos para medir a correlação (precisa de 3)." : Math.abs(r) < 0.2 ? `Sem correlação (r = ${r.toLocaleString("pt-BR", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}): o atraso varia por outros motivos, não pelo tamanho da carteira.` :
      `Correlação ${forca} ${r >= 0 ? "positiva" : "negativa"} (r = ${r.toLocaleString("pt-BR", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}): ${r >= 0.4 ? "o atraso acompanha o tamanho da carteira" : r <= -0.4 ? "o atraso anda ao contrário do tamanho da carteira" : "o atraso varia por outros motivos, não pelo tamanho da carteira"}.`;
    const opcional = est.aging && est.aging !== "31" ? `<small class="ob-nota">O histórico tem só Todos e 31+ dias; com uma faixa escolhida, mostra Todos.</small>` : "";
    return `<div class="card c2-hist"><div class="vd-tit">Contratos ativos × valor em atraso</div>
      <small class="ob-nota">Fechamento do 2º dia útil de cada mês · atraso ${est.aging === "31" ? "31+ dias" : "total"}</small>${opcional}
      <div class="c2-hist-graf"><canvas id="cb-hist"></canvas></div>
      <p class="c2-r ${r == null ? "" : Math.abs(r) >= 0.7 ? "forte" : ""}">${esc(txtR)}</p>
      <table class="c2-hist-tab"><thead><tr><th>Fech.</th><th>Ativos</th><th>Atraso</th><th>R$/ativo</th></tr></thead><tbody>
        ${L.slice().reverse().map((p) => `<tr><td>${dataBr(p.data)}</td><td>${p.ativos == null ? "—" : int(p.ativos) + (p.estimado ? "*" : "")}</td><td>${curto(p.v)}</td><td>${p.ativos ? curto(p.v / p.ativos) : "—"}</td></tr>`).join("")}
      </tbody></table>
      ${L.some((p) => p.estimado) ? `<small class="ob-nota">* estimado: ativos de hoje − vendas depois do fechamento + distratos depois + quitações depois.</small>` : ""}
      ${est.hist.aviso ? `<small class="ob-nota">${esc(est.hist.aviso)}</small>` : ""}
    </div>`;
  }
  function desenharHist() {
    if (est.grafico) { try { est.grafico.destroy(); } catch (e) {} est.grafico = null; }
    const cv = est.raiz && est.raiz.querySelector("#cb-hist");
    if (!cv || !window.Chart || !est.hist) return;
    const L = serieHist();
    est.grafico = new window.Chart(cv, {
      data: {
        labels: L.map((p) => mesBr(p.data)),
        datasets: [
          { type: "bar", label: "Contratos ativos", data: L.map((p) => p.ativos), yAxisID: "y", backgroundColor: L.map((p) => p.estimado ? "rgba(16,84,54,.35)" : "rgba(16,84,54,.75)"), borderRadius: 4, order: 2 },
          { type: "line", label: "Valor em atraso", data: L.map((p) => p.v), yAxisID: "y1", borderColor: "#dc2626", backgroundColor: "#dc2626", tension: 0.25, pointRadius: 3, order: 1 }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        interaction: { mode: "index", intersect: false },
        plugins: { legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 11 } } },
          tooltip: { callbacks: { label: (c) => c.dataset.yAxisID === "y1" ? "Atraso: " + curto(c.raw) : "Ativos: " + (c.raw == null ? "—" : int(c.raw)) + (L[c.dataIndex].estimado ? " (estimado)" : "") } } },
        scales: {
          y: { position: "left", beginAtZero: true, ticks: { font: { size: 10 }, precision: 0, callback: (v) => int(v) }, grid: { color: "#eef2f0" } },
          y1: { position: "right", beginAtZero: true, ticks: { font: { size: 10 }, callback: (v) => curto(v).replace("R$ ", "") }, grid: { display: false } },
          x: { ticks: { font: { size: 10 } }, grid: { display: false } }
        }
      }
    });
  }

  // ---------- pedaços ----------
  function htmlTotal(t, titulo) {
    return `<div class="card cb-total">
      <small>${esc(titulo)}${est.aging ? ` · <b class="c2-ag-tag">${esc(nomeAging())}</b>` : ""}</small>
      <b class="cb-total-num">${curto(t.atraso)}</b>
      <div class="cb-pct"><span class="cb-pct-num ${corPct(t.pct)}">${pct(t.pct)}</span><span>da carteira em atraso<br><small>${curto(t.atraso)} ÷ (${curto(t.recebido)} recebido + ${curto(t.atraso)})</small></span></div>
      <div class="m2-kpis tres">
        <div class="m2-kpi"><b>${curto(t.recebido)}</b><span>Recebido</span></div>
        <div class="m2-kpi ruim"><b>${int(t.inad)}</b><span>Contratos em atraso</span></div>
        <div class="m2-kpi"><b>${pct(t.contratos ? t.inad / t.contratos * 100 : 0)}</b><span>dos ${int(t.contratos)} contratos</span></div>
      </div>
      ${t.recebidoDist > 0 ? `<small class="ob-nota">Recebido inclui ${curto(t.recebidoDist)} de ${int(t.distratosMes)} contrato${t.distratosMes === 1 ? "" : "s"} distratado${t.distratosMes === 1 ? "" : "s"} neste mês (sai no mês que vem).</small>` : ""}
    </div>`;
  }
  // Faixas de atraso; cada uma abre o nível seguinte (clientes daquela faixa).
  function htmlAging(faixas, total, titulo) {
    const linhas = FAIXAS.filter((f) => passaAging(f.id)).map((f) => ({ f, o: faixas[f.id] || { n: 0, v: 0 } }));
    if (!est.aging && faixas.sd && faixas.sd.n) linhas.push({ f: SEM_DATA, o: faixas.sd });
    const maior = Math.max(1, ...linhas.map((x) => x.o.v));
    return `<div class="card"><div class="vd-tit">${esc(titulo)}</div><small class="ob-nota">Toque numa faixa para ver os clientes.</small>
      <div class="cb-aging">${linhas.map((x) => `<button type="button" class="cb-ag c2-ag" data-faixa="${x.f.id}" ${x.o.n ? "" : "disabled"}>
        <span class="cb-ag-nome">${esc(x.f.nome)}</span>
        <span class="cb-ag-barra"><i style="width:${(x.o.v / maior * 100).toFixed(1)}%;background:${x.f.cor}"></i></span>
        <span class="cb-ag-val"><b>${curto(x.o.v)}</b><small>${x.o.n} cliente${x.o.n === 1 ? "" : "s"} · ${pct(total > 0 ? x.o.v / total * 100 : 0)}</small></span>
        <span class="c2-seta">${x.o.n ? "›" : ""}</span>
      </button>`).join("")}</div></div>`;
  }
  const nomeAging = () => est.aging === "31" ? "31 dias ou mais" : est.aging ? faixaPorId(est.aging).nome : "Todos";
  function htmlFiltroAging() {
    return `<div class="c2-agf"><span>Aging</span>${FILTROS_AGING.map((f) => `<button type="button" class="f2-chip${est.aging === f.id ? " on" : ""}${f.id === "31" ? " op" : ""}" data-aging="${f.id}">${esc(f.nome)}</button>`).join("")}</div>
      ${est.aging === "31" ? `<small class="ob-nota c2-agf-nota">Corte do resultado operacional: só valores e contratos com 31 dias de atraso ou mais.</small>` : ""}`;
  }
  const clientesFiltro = (D, emp) => D.clientes.filter((c) => (!emp || c.emp === emp) && passaAging(c.faixa));

  function trilha() {
    const n = est.nivel, D = est.dados;
    const e = n.emp && D.emp.find((x) => x.id === n.emp);
    const partes = [`<button type="button" data-ir="geral">Cobrança</button>`];
    if (e) partes.push(`<button type="button" data-ir="emp">${esc(e.nome)}</button>`);
    if (n.clientes) partes.push(`<b>${n.faixa ? esc(faixaPorId(n.faixa).nome) : "Clientes"}</b>`);
    else if (e) partes[partes.length - 1] = `<b>${esc(e.nome)}</b>`;
    return `<div class="c2-trilha"><button type="button" class="c2-voltar" data-ir="voltar">‹</button><span>${partes.join("<i>›</i>")}</span></div>`;
  }

  // Nível 0: visão geral
  function htmlGeral(D) {
    const t = somar(D.emp);
    const ord = D.emp.filter((e) => e.atraso > 0 || e.contratos > 0).slice().sort((a, b) => est.ordemEmp === "valor" ? atrasoDe(b).v - atrasoDe(a).v : est.ordemEmp === "nome" ? a.nome.localeCompare(b.nome, "pt-BR") : (pctDe(b) || 0) - (pctDe(a) || 0));
    const maiorPct = Math.max(1, ...ord.map((e) => pctDe(e) || 0));
    const ordBtn = (k, txt) => `<button type="button" class="${est.ordemEmp === k ? "on" : ""}" data-ordem-emp="${k}">${txt}</button>`;
    return `${htmlFiltroAging()}
      ${htmlTotal(t, "Total em atraso")}
      <label class="cb-quit c2-quit"><input type="checkbox" id="cb-quit" ${est.quitados ? "checked" : ""}> Somar os contratos quitados no recebido</label>
      <button type="button" class="c2-todos" data-ir="clientes">👥 Ver os ${int(clientesFiltro(D).length)} clientes em atraso <span>›</span></button>
      ${htmlAging(t.faixas, t.atraso, "Aging do atraso")}
      ${htmlHist()}
      <div class="card m2-lista">
        <div class="m2-lista-tit"><b>Empreendimentos</b><span>${ord.length}</span></div>
        <div class="cb-ordem">Ordenar: ${ordBtn("pct", "% atraso")}${ordBtn("valor", "Valor")}${ordBtn("nome", "Nome")}</div>
        ${ord.slice(0, est.mostrarEmp).map((e) => { const p = pctDe(e), a = atrasoDe(e); return `<button type="button" class="cb-emp c2-emp" data-emp="${esc(e.id)}">
          <span class="cb-emp-top"><span><b>${esc(e.nome)}</b><small>${esc(e.id)} · ${a.n} de ${e.contratos} contrato${e.contratos === 1 ? "" : "s"} em atraso</small></span><b class="cb-emp-pct ${corPct(p)}">${pct(p)} ›</b></span>
          <span class="m2-barra"><i class="v" style="width:${((p || 0) / maiorPct * 100).toFixed(1)}%"></i></span>
          <span class="cb-emp-inf"><span>Atraso <b>${curto(a.v)}</b></span><span>Recebido <b>${curto(recebidoDe(e))}</b></span></span>
        </button>`; }).join("")}
        ${ord.length > est.mostrarEmp ? `<button type="button" class="mk-mais" id="cb-mais-emp">Mostrar mais (${ord.length - est.mostrarEmp})</button>` : ""}
      </div>`;
  }
  // Nível 1: um empreendimento
  function htmlEmp(D, e) {
    const t = somar([e]);
    const n = clientesFiltro(D, e.id).length;
    return `${trilha()}
      ${htmlFiltroAging()}
      ${htmlTotal(t, "Em atraso em " + e.nome)}
      <button type="button" class="c2-todos" data-ir="clientes">👥 Ver os ${int(n)} clientes em atraso <span>›</span></button>
      ${t.atraso > 0 ? htmlAging(e.faixas, t.atraso, "Aging do atraso") : `<div class="card"><p class="m2-sub ok">Nenhum contrato em atraso.</p></div>`}`;
  }
  // Nível 2: clientes (do empreendimento e/ou da faixa)
  function htmlClientes(D) {
    const n = est.nivel, b = dobra(est.busca).trim();
    const nomeEmp = {};
    D.emp.forEach((e) => { nomeEmp[e.id] = e.nome; });
    const l = D.clientes.filter((c) => (!n.emp || c.emp === n.emp) && passaAging(c.faixa) && (!n.faixa || c.faixa === n.faixa) &&
      (!b || dobra([c.cliente, c.unidades.join(" "), nomeEmp[c.emp], c.titulo, c.contrato].join(" ")).indexOf(b) >= 0))
      .sort((x, y) => est.ordemCli === "dias" ? y.dias - x.dias || y.valor - x.valor : est.ordemCli === "nome" ? x.cliente.localeCompare(y.cliente, "pt-BR") : y.valor - x.valor);
    const total = l.reduce((t, c) => t + c.valor, 0);
    const ordBtn = (k, txt) => `<button type="button" class="${est.ordemCli === k ? "on" : ""}" data-ordem-cli="${k}">${txt}</button>`;
    // Faixas como atalhos dentro do nível de clientes.
    const fx = [{ id: "", nome: "Todas" }].concat(FAIXAS.filter((f) => passaAging(f.id))).map((f) => {
      const q = D.clientes.filter((c) => (!n.emp || c.emp === n.emp) && passaAging(c.faixa) && (!f.id || c.faixa === f.id)).length;
      return q || !f.id ? `<button type="button" class="f2-chip${n.faixa === f.id ? " on" : ""}" data-fx="${f.id}">${esc(f.id ? f.nome.replace(" dias", "d").replace("Mais de ", ">") : f.nome)} <i>${q}</i></button>` : "";
    }).join("");
    return `${trilha()}
      ${htmlFiltroAging()}
      <div class="f2-busca"><input type="search" id="cb-busca" placeholder="Buscar cliente, unidade ou título" value="${esc(est.busca)}" autocomplete="off"></div>
      <div class="f2-chips">${fx}</div>
      <div class="card m2-lista">
        <div class="m2-lista-tit"><b>${int(l.length)} cliente${l.length === 1 ? "" : "s"} · ${curto(total)}</b></div>
        <div class="cb-ordem">Ordenar: ${ordBtn("valor", "Valor")}${ordBtn("dias", "Dias")}${ordBtn("nome", "Nome")}</div>
        ${l.slice(0, est.mostrar).map((c) => {
          const ab = est.cliAberto === c.k, f = faixaPorId(c.faixa);
          return `<div class="m2-item${ab ? " aberto" : ""}"><button type="button" class="m2-lin" data-cli="${esc(c.k)}">
            <span class="m2-sinal" style="background:${f.cor}"></span>
            <span class="m2-tx"><span class="f2-lin-top"><b>${esc(c.cliente)}</b><b class="c2-val">${brl(c.valor)}</b></span>
              <small>${esc([c.unidades.join(", "), n.emp ? "" : nomeEmp[c.emp]].filter(Boolean).join(" · "))}</small>
              <span class="c2-dias">${c.dias ? `${c.dias} dias de atraso` : "sem data da parcela"} · ${c.parcelas.length} parcela${c.parcelas.length === 1 ? "" : "s"} vencida${c.parcelas.length === 1 ? "" : "s"}</span></span>
          </button>
          ${ab ? `<div class="m2-det">
            <div class="m2-det-lin"><span>Título</span><b>${esc(c.titulo || "—")}</b></div>
            ${c.contrato ? `<div class="m2-det-lin"><span>Contrato</span><b>${esc(c.contrato)}</b></div>` : ""}
            <div class="m2-sub">Parcelas vencidas</div>
            ${c.parcelas.length ? c.parcelas.map((o) => `<div class="m2-det-lin"><span>${dataBr(o.due)}</span><b class="ruim">${brl(o.val)}</b></div>`).join("") : `<p class="m2-sub">Sem detalhe das parcelas.</p>`}
            <small class="ob-nota">Valor em atraso com encargos: ${brl(c.valor)}.</small>
          </div>` : ""}</div>`;
        }).join("") || `<p class="m2-vazio">Nenhum cliente com esses filtros.</p>`}
        ${l.length > est.mostrar ? `<button type="button" class="mk-mais" id="cb-mais">Mostrar mais (${l.length - est.mostrar})</button>` : ""}
      </div>`;
  }

  function pintar() {
    const raiz = est.raiz;
    if (!raiz) return;
    const D = est.dados;
    if (!D) {
      raiz.innerHTML = est.erro
        ? `<div class="aviso"><b>Não foi possível carregar</b>${esc(est.erro)}<br><br><button type="button" class="btn" id="cb-atu">Tentar de novo</button></div>`
        : `<div class="carregando"><div class="giro"></div>Somando a carteira dos empreendimentos…</div>`;
      const b = raiz.querySelector("#cb-atu");
      if (b) b.onclick = () => carregar(true);
      return;
    }
    const n = est.nivel;
    const e = n.emp && D.emp.find((x) => x.id === n.emp);
    const corpo = n.clientes ? htmlClientes(D) : e ? htmlEmp(D, e) : htmlGeral(D);
    raiz.innerHTML = `<div class="vd-barra"><span>Sienge lido ${D.em ? new Date(D.em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—"}</span><button type="button" id="cb-atu">${est.carregando ? "Somando…" : "Atualizar"}</button></div>
      ${est.erro ? `<p class="cp-erro">${esc(est.erro)}</p>` : ""}
      ${corpo}
      <details class="rk-regra"><summary>Como a conta é feita</summary>
        Atraso: valor vencido dos contratos inadimplentes, com encargos (mesmo total do Dashboard de inadimplência). Recebido: posição do batimento diário do estoque, o que os clientes da carteira já pagaram (contratos em dia e em atraso${est.quitados ? ", mais os quitados" : ""}), somado ao recebido dos contratos distratados no mês atual. Esse recebido dos distratos só entra no mês do distrato: virou o mês, sai do denominador. % de atraso = atraso ÷ (recebido + atraso). Ex.: recebeu 100 e tem 10 em atraso → 10 ÷ 110 = 9,1%. Aging: dias da parcela vencida mais antiga de cada contrato; com o filtro 31+ dias, entram só os contratos com 31 dias de atraso ou mais (corte do resultado operacional), no atraso, no % e na lista.<br><br>Histórico: um ponto por fechamento (2º dia útil do mês). Valor em atraso do snapshot de fechamento do Dashboard de inadimplência (31+ = faixas de 31 dias ou mais). Contratos ativos: gravados com o snapshot a partir de 10/12/2026; nos fechamentos anteriores, estimados pelos ativos de hoje − vendas feitas depois do fechamento + distratos depois + quitações depois (marcados com *). Correlação: coeficiente de Pearson entre as duas séries.
      </details>`;
    ligar(raiz);
    desenharHist();
  }
  function ir(nivel) {
    est.nivel = Object.assign({ emp: "", faixa: "", clientes: false }, nivel);
    est.cliAberto = ""; est.mostrar = 20;
    if (!est.nivel.clientes) est.busca = "";
    pintar();
    window.scrollTo(0, 0);
  }
  function ligar(raiz) {
    const n = est.nivel;
    raiz.querySelector("#cb-atu").onclick = () => carregar(true);
    const q = raiz.querySelector("#cb-quit");
    if (q) q.onchange = (ev) => { est.quitados = ev.target.checked; try { localStorage.setItem(CHAVE_QUIT, est.quitados ? "1" : "0"); } catch (e) {} pintar(); };
    raiz.querySelectorAll("[data-aging]").forEach((b) => { b.onclick = () => {
      est.aging = b.getAttribute("data-aging");
      try { localStorage.setItem(CHAVE_AGING, est.aging); } catch (e) {}
      if (est.nivel.faixa && !passaAging(est.nivel.faixa)) est.nivel.faixa = "";
      est.mostrar = 20; est.cliAberto = ""; pintar();
    }; });
    raiz.querySelectorAll("[data-emp]").forEach((b) => { b.onclick = () => ir({ emp: b.getAttribute("data-emp") }); });
    raiz.querySelectorAll("[data-faixa]").forEach((b) => { b.onclick = () => ir({ emp: n.emp, faixa: b.getAttribute("data-faixa"), clientes: true }); });
    raiz.querySelectorAll("[data-fx]").forEach((b) => { b.onclick = () => { est.nivel.faixa = b.getAttribute("data-fx"); est.mostrar = 20; est.cliAberto = ""; pintar(); }; });
    raiz.querySelectorAll("[data-ir]").forEach((b) => { b.onclick = () => {
      const k = b.getAttribute("data-ir");
      if (k === "geral") ir({});
      else if (k === "emp") ir({ emp: n.emp });
      else if (k === "clientes") ir({ emp: n.emp, clientes: true });
      else if (k === "voltar") ir(n.clientes && n.emp ? { emp: n.emp } : {});
    }; });
    raiz.querySelectorAll("[data-ordem-emp]").forEach((b) => { b.onclick = () => { est.ordemEmp = b.getAttribute("data-ordem-emp"); pintar(); }; });
    raiz.querySelectorAll("[data-ordem-cli]").forEach((b) => { b.onclick = () => { est.ordemCli = b.getAttribute("data-ordem-cli"); pintar(); }; });
    raiz.querySelectorAll("[data-cli]").forEach((b) => { b.onclick = () => { const k = b.getAttribute("data-cli"); est.cliAberto = est.cliAberto === k ? "" : k; pintar(); }; });
    const me = raiz.querySelector("#cb-mais-emp"); if (me) me.onclick = () => { est.mostrarEmp += 15; pintar(); };
    const mc = raiz.querySelector("#cb-mais"); if (mc) mc.onclick = () => { est.mostrar += 20; pintar(); };
    const busca = raiz.querySelector("#cb-busca");
    let espera = null;
    if (busca) busca.oninput = () => {
      clearTimeout(espera);
      espera = setTimeout(() => {
        est.busca = busca.value; est.mostrar = 20;
        pintar();
        const nb = est.raiz.querySelector("#cb-busca");
        if (nb) { nb.focus(); const t = nb.value.length; try { nb.setSelectionRange(t, t); } catch (e) {} }
      }, 250);
    };
  }

  function abrir(raiz) {
    est.raiz = raiz;
    pintar();
    carregar(false);
  }

  window.IntegraCelularCobranca = { abrir, _est: est, _faixaDe: faixaDe };
})();
