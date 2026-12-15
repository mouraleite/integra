/* Parceiros e sócios › Portal do parceiro › Painel do parceiro (15/12/2026).
   O mesmo painel do app (vistoria-app/parceiros.js) redesenhado para tela larga. Tudo vem pronto do /api/parceiro
   (contas no servidor, lib/parceiro-core.js): resumo, DFC, notas e relatórios. Nada de cliente (nome/CPF) na tela.
   "Ver como o parceiro vê" (só administrador) esconde os tópicos desligados na visibilidade da parceria. */
(function () {
  "use strict";

  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const S = { root: null, sel: "", eu: null, euErro: "", euCarregando: false, dados: {}, sec: "geral", simular: false,
    filtro: {}, filtroRasc: null, filtroAberto: false, mesSel: null, perfilPer: "", espEmp: "", espLote: "", obraSel: "",
    verba: "mkt", plAberto: "", notaMsg: {}, dfc: {}, dfcMes: "", rel: {}, graficos: [] };

  /* ---------- formatos ---------- */
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const int = (n) => Math.round(Number(n) || 0).toLocaleString("pt-BR");
  const brl = (n) => "R$ " + (Number(n) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const curto = (n) => {
    const v = Number(n) || 0, a = Math.abs(v);
    if (a >= 1e6) return "R$ " + (v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + " mi";
    if (a >= 1e3) return "R$ " + (v / 1e3).toLocaleString("pt-BR", { maximumFractionDigits: 0 }) + " mil";
    return brl(v);
  };
  const pc = (n, t) => (t ? (n / t * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : "0") + "%";
  const pctTxt = (n) => String(n == null ? 0 : n).replace(".", ",") + "%";
  const pct2 = (n) => (n == null ? "—" : (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + "%");
  const mesRot = (ym) => MESES[Number(String(ym).slice(5, 7)) - 1] + "/" + String(ym).slice(2, 4);
  const compTxt = (c) => (/^\d{4}-\d{2}/.test(c || "") ? MESES[Number(c.slice(5, 7)) - 1] + "/" + c.slice(0, 4) : esc(c || ""));
  const dataBr = (s) => (s && s.length >= 10 ? s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) : "");
  const m2 = (n) => (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 0 }) + " m²";
  const sinal = (n) => (n > 0 ? "+" : "") + int(n);
  const sinalR = (n) => (n > 0 ? "+" : n < 0 ? "−" : "") + curto(Math.abs(n));
  const nomeCurto = (x) => String(x || "").replace(/^[A-ZÀ-Ú ]+ - /, "").trim() || String(x || "");
  const ultimaTxt = (r) => (r.ultima ? MESES[Number(r.ultima.slice(5, 7)) - 1] + "/" + r.ultima.slice(0, 4) : "—");
  const anoAtual = () => new Date().getFullYear();
  const SELO_BRUTO = `<span class="ppn-selo">Valor bruto da carteira</span>`;
  const LOAD = (t) => `<div class="ml-load"><div class="loading-spinner"></div><span class="loading-status-text">${esc(t)}</span></div>`;
  const ERRO = (t, id) => `<div class="ppn-erro"><b>Não foi possível abrir</b><span>${esc(t)}</span>${id ? `<button type="button" class="btn btn-outline" data-ppn="${id}">Tentar de novo</button>` : ""}</div>`;

  /* ---------- servidor ---------- */
  async function api(caminho, corpo) {
    const token = window.MouraAuth && window.MouraAuth.getIntegraToken ? await window.MouraAuth.getIntegraToken() : "";
    const r = await fetch("/api/parceiro" + caminho, {
      method: corpo ? "POST" : "GET",
      headers: Object.assign({ Accept: "application/json" }, token ? { "X-Integra-Token": token } : {}, corpo ? { "Content-Type": "application/json" } : {}),
      body: corpo ? JSON.stringify(corpo) : undefined
    });
    let j = {};
    try { j = await r.json(); } catch (e) {}
    if (!r.ok) { const er = new Error(j.error || "Erro " + r.status); er.status = r.status; throw er; }
    return j;
  }
  const CHAVE_FILTRO = (id) => "integra-ppn-filtro-" + id;
  function filtroDe(id) {
    if (!S.filtro[id]) {
      let l = [];
      try { l = JSON.parse(localStorage.getItem(CHAVE_FILTRO(id)) || "[]"); } catch (e) {}
      S.filtro[id] = Array.isArray(l) ? l.map(String) : [];
    }
    return S.filtro[id];
  }
  async function carregarEu() {
    if (S.euCarregando) return;
    S.euCarregando = true; S.euErro = "";
    try { S.eu = await api("?acao=eu"); } catch (e) { S.euErro = e.message; S.eu = null; }
    S.euCarregando = false;
    pintar();
  }
  async function carregarResumo(novo) {
    const id = S.sel;
    if (!id) return;
    const antes = S.dados[id] || {};
    S.dados[id] = Object.assign({}, antes, { carregando: true, erro: "" });
    pintar();
    try {
      const f = filtroDe(id);
      const d = await api("?acao=resumo&parceria=" + encodeURIComponent(id) + (f.length ? "&emps=" + f.map(encodeURIComponent).join(",") : "") + (novo ? "&novo=1" : ""));
      S.dados[id] = { d };
    } catch (e) {
      S.dados[id] = { erro: e.message, d: antes.d };
    }
    if (S.sel === id) pintar();
  }
  async function carregarDfc() {
    const id = S.sel; if (!id) return;
    S.dfc[id] = { carregando: true };
    try { S.dfc[id] = await api("?acao=dfc&parceria=" + encodeURIComponent(id)); }
    catch (e) { S.dfc[id] = { erro: e.message }; }
    if (S.sel === id && (S.sec === "dfc" || S.sec === "geral" || S.sec === "receb")) pintar();
  }

  /* ---------- tópicos e visibilidade ---------- */
  const SECOES = [
    { id: "geral", tit: "Visão geral", ic: "layout-dashboard", oc: [] },
    { id: "vendas", tit: "Vendas e distratos", ic: "trending-up", oc: ["vendas"] },
    { id: "perfil", tit: "Perfil das vendas", ic: "compass", oc: ["perfil"], se: (d) => !!((d.vendas.perfil && d.vendas.perfil.vendas) || (d.vendas.perfilMes && d.vendas.perfilMes.vendas)) },
    { id: "estoque", tit: "Estoque de lotes", ic: "map", oc: ["estoque"] },
    { id: "receb", tit: "Recebimentos", ic: "calendar-range", oc: ["receb", "anos"] },
    { id: "carteira", tit: "Contratos e inadimplência", ic: "alert-triangle", oc: ["carteira", "inad"] },
    { id: "obras", tit: "Obras", ic: "hard-hat", oc: ["obras"], se: (d) => !!(d.obras && d.obras.length) },
    { id: "mkt", tit: "Marketing e comercial", ic: "megaphone", oc: ["vmkt", "vcom"], se: (d) => !!(d.verbas && (d.verbas.mkt || d.verbas.comercial)) },
    { id: "dfc", tit: "DFC do projeto", ic: "receipt", oc: ["dfc"] },
    { id: "rel", tit: "Relatórios", ic: "file-text", oc: ["rel"] }
  ];
  const ocultos = (d) => new Set((d && d.ocultos) || []);
  const podeSimular = () => !!(S.eu && S.eu.admin && S.eu.tipo === "interno");
  /** Bloco visível? Na simulação, some o que o ADM desligou. */
  const ve = (d, id) => !(S.simular && ocultos(d).has(id));
  const selo = (d, id) => (!S.simular && ocultos(d).has(id) ? `<span class="ppn-oc" title="Desligado na visibilidade desta parceria">oculto para o parceiro</span>` : "");
  function secoes(d) {
    const oc = ocultos(d);
    return SECOES.filter((s) => (!s.se || s.se(d)) && !(S.simular && s.oc.length && s.oc.every((x) => oc.has(x))))
      .map((s) => Object.assign({}, s, { ocTodos: s.oc.length && s.oc.every((x) => oc.has(x)), ocAlgum: s.oc.some((x) => oc.has(x)) }));
  }

  /* ---------- peças ---------- */
  function gauge(p, texto, rotulo, cor) {
    const v = Math.max(0, Math.min(100, Number(p) || 0)), L = Math.PI * 80;
    return `<div class="ppn-gauge"><svg viewBox="0 0 200 122" aria-hidden="true"><path d="M20 100 A80 80 0 0 1 180 100" class="ppn-g-bg"/>${v > 0 ? `<path d="M20 100 A80 80 0 0 1 180 100" class="ppn-g-fg" style="stroke:${cor || "#1b8253"}" stroke-dasharray="${(L * v / 100).toFixed(1)} ${(L + 1).toFixed(1)}"/>` : ""}
      <text x="100" y="92" text-anchor="middle" class="ppn-g-txt">${esc(texto)}</text><text x="20" y="120" text-anchor="middle" class="ppn-g-ext">0%</text><text x="180" y="120" text-anchor="middle" class="ppn-g-ext">100%</text></svg>
      <small>${esc(rotulo)}</small></div>`;
  }
  const kpi = (rot, val, sub, cls) => `<div class="ppn-kpi${cls ? " " + cls : ""}"><small>${rot}</small><b>${val}</b>${sub ? `<span>${sub}</span>` : ""}</div>`;
  const card = (tit, corpo, extra) => `<section class="ppn-card${extra && extra.cls ? " " + extra.cls : ""}">${tit ? `<div class="ppn-card-cab"><h3>${tit}</h3>${extra && extra.dir ? extra.dir : ""}</div>` : ""}${corpo}</section>`;
  const nota = (t) => `<p class="ppn-nota">${t}</p>`;
  const tabela = (cols, cab, linhas, cls) => `<div class="cc-scroll ppn-tab"><table class="cc-table is-confortavel${cls ? " " + cls : ""}"><colgroup>${cols.map((w) => `<col${w ? ` style="width:${w}"` : ""}>`).join("")}</colgroup>
    <thead><tr>${cab.map((c) => `<th${c[1] ? ` class="${c[1]}"` : ""}>${c[0]}</th>`).join("")}</tr></thead><tbody>${linhas}</tbody></table></div>`;

  /* ---------- Visão geral ---------- */
  function resumos(d) {
    const v = d.vendas, e = d.estoque.total, r = d.recebiveis, i = d.inadimplencia, st = i.situacao || { emDia: 0, inadimplentes: 0, quitados: 0 };
    const ano = anoAtual(), o = {};
    o.vendas = `Líquidas <b>${sinal((v.ano.vendas || 0) - (v.ano.distratos || 0))}</b> em ${ano} · <b>${int(v.ano.vendas)}</b> vendas e <b>${int(v.ano.distratos)}</b> distratos`;
    const pf = v.perfil && v.perfil.vendas ? v.perfil : v.perfilMes;
    o.perfil = pf && pf.faixas ? pf.faixas.map((f) => `${esc(f.nome)} <b>${pctTxt(f.pct)}</b>`).join(" · ") : "";
    o.estoque = `<b>${int(e.D)}</b> disponíveis de ${int(e.total)} · <b>${pc(e.V, e.total)}</b> vendido`;
    o.receb = r.proximos12 ? `<b>${curto(r.total12)}</b> em 12 meses · <b>${curto(r.aVencer)}</b> até ${ultimaTxt(r)}` : `<b>${curto(r.aVencer)}</b> de carteira bruta até ${ultimaTxt(r)}`;
    o.carteira = `<b>${int(st.emDia)}</b> em dia · <b class="ruim">${int(st.inadimplentes)}</b> inadimplentes · <b class="ruim">${curto(i.valor)}</b> vencido`;
    const os = d.obras || [], and = os.filter((x) => !(x.concluida || Number(x.fisReal) >= 100));
    o.obras = (and.length === 1 ? `<b>${String(and[0].fisReal).replace(".", ",")}%</b> executada` : and.length ? `<b>${and.length}</b> em andamento` : "")
      + (os.length - and.length ? `${and.length ? " · " : ""}<b>${os.length - and.length}</b> concluída(s)` : "");
    const V = d.verbas || {}, b = V.mkt || V.comercial;
    o.mkt = b ? `<b>${pct2(b.usadoPctVgv)}</b> usado de ${pct2(b.pctVerba)} do VGV · <b class="${b.disponivel < 0 ? "ruim" : ""}">${curto(b.disponivel)}</b> disponível` : "";
    const f = S.dfc[S.sel];
    o.dfc = !f || f.carregando ? "Entradas, saídas e repasses de cada mês publicado" : f.erro ? "Não foi possível ler agora" : !(f.meses || []).length ? "Aparece quando a prestação de contas for publicada"
      : `<b>${f.meses.length}</b> ${f.meses.length === 1 ? "mês publicado" : "meses publicados"} · resultado <b>${curto(f.acumulado.resultado)}</b>`;
    o.rel = "A receber por unidade e por mês, mapa dos lotes · baixar, e-mail ou agendar";
    return o;
  }
  /* 15/12/2026: indicadores de gestão (servidor: vendas.indicadores). Sem base para a conta: "—". */
  const indDe = (d) => (d.vendas && d.vendas.indicadores) || {};
  const varTxt = (v) => (v == null ? "sem base no ano anterior" : `<span class="${v < 0 ? "ruim" : "bom"}">${v > 0 ? "▲ +" : v < 0 ? "▼ " : ""}${pct2(v)}</span> vs ${anoAtual() - 1}`);
  function htmlIndicadores(d) {
    const v = d.vendas, e = d.estoque.total, i = d.inadimplencia, I = indDe(d), ano = anoAtual();
    const sa = (v.ano.vendas || 0) - (v.ano.distratos || 0);
    const vVen = ve(d, "vendas"), vEst = ve(d, "estoque"), vInad = ve(d, "inad") || ve(d, "carteira");
    const L = [];
    if (vVen) {
      L.push(kpi("VGV vendido em " + ano, curto(v.ano.vgv), varTxt(I.varVgvAno), "ppn-ik"));
      L.push(kpi("Vendas líquidas em " + ano, sinal(sa) + " lotes", int(v.ano.vendas) + " vendas − " + int(v.ano.distratos) + " distratos", "ppn-ik"));
      L.push(kpi("Velocidade de vendas (VSO)", I.vsoMedio == null ? "—" : pct2(I.vsoMedio) + " /mês", I.vendasMediaMes != null ? "média de " + String(I.vendasMediaMes).replace(".", ",") + " lote(s) líquidos por mês" : "", "ppn-ik"));
      L.push(kpi("Ticket médio", I.ticketMedio ? curto(I.ticketMedio) : "—", "por lote vendido em " + ano, "ppn-ik"));
      L.push(kpi("Preço médio por m²", I.precoM2 ? brl(I.precoM2) : "—", "das vendas de " + ano, "ppn-ik"));
    }
    if (vEst) {
      L.push(kpi("Vendido", pc(e.V, e.total), int(e.V) + " de " + int(e.total) + " lotes · " + int(e.D) + " disponíveis", "ppn-ik"));
      if (vVen) L.push(kpi("Estoque esgota em", I.mesesEsgotar == null ? "—" : String(Math.round(I.mesesEsgotar)) + " meses", "no ritmo dos últimos 6 meses", "ppn-ik"));
    }
    if (vInad) L.push(kpi("Inadimplência", curto(i.valor), pctTxt(i.pctLotes) + " dos contratos em atraso", "ppn-ik" + (i.valor ? " ruim" : "")));
    return L.length ? `<div class="ppn-ind">${L.join("")}</div>` : "";
  }
  // Parte do parceiro: repasses da DFC publicada (o parceiro vê só a dele; o interno vê todos os sócios).
  function htmlParte(d) {
    if (!ve(d, "dfc")) return "";
    const f = S.dfc[S.sel], interno = !!(S.eu && S.eu.tipo === "interno");
    const tit = interno ? "Repasses aos sócios" : "Sua parte no projeto";
    if (!f || f.carregando) return card(tit, LOAD("Lendo a prestação de contas…"), { cls: "ppn-parte" });
    if (f.erro) return card(tit, nota("Não foi possível ler a prestação de contas agora."), { cls: "ppn-parte" });
    const M = f.meses || [];
    if (!M.length) return card(tit, nota("Aparece quando a prestação de contas do projeto for publicada."), { cls: "ppn-parte" });
    const ult = M[M.length - 1], u = f.ultimoRepasse;
    const pcts = (ult.repasses || []).filter((x) => x.pct != null);
    const part = !interno && pcts.length ? pcts.map((x) => pct2(x.pct)).join(" + ") : "";
    return card(tit, `<div class="ppn-parte-g">
        ${kpi(interno ? "Repassado no total" : "Recebido por você", curto(f.recebido), M.length + (M.length === 1 ? " mês publicado" : " meses publicados"))}
        ${kpi("Último repasse", u ? curto(u.valor) : "—", u ? mesRot(u.mes) + (u.data ? " · pago em " + dataBr(u.data) : "") : "nenhum repasse ainda")}
        ${part ? kpi("Sua participação", part, "no último mês publicado") : kpi("Entradas do projeto", curto((f.acumulado || {}).entrada), "nos meses publicados")}
        ${kpi("Resultado do projeto", curto((f.acumulado || {}).resultado), "entradas − saídas, acumulado", (f.acumulado || {}).resultado < 0 ? "ruim" : "")}
      </div>
      ${interno && (ult.repasses || []).length ? `<ul class="ppn-parte-l">${ult.repasses.map((x) => `<li><span>${esc(x.nome)}</span><small>${x.pct != null ? pct2(x.pct) : ""}</small><b>${curto(x.valor)}</b></li>`).join("")}</ul><small class="ppn-parte-rod">Divisão de ${esc(mesRot(ult.mes))}</small>` : ""}
      <button type="button" class="ppn-link" data-ppn-sec="dfc">Ver a DFC do projeto ›</button>`, { cls: "ppn-parte" });
  }
  function htmlGraficosGeral(d) {
    const G = [];
    const box = (id, tit, sub) => `<section class="ppn-card ppn-gcard"><div class="ppn-card-cab"><h3>${tit}</h3>${sub ? `<small class="ppn-gsub">${sub}</small>` : ""}</div><div class="ppn-graf ppn-graf-m"><canvas id="${id}"></canvas></div></section>`;
    if (!window.Chart) return "";
    if (ve(d, "vendas")) G.push(box("ppn-gg-vendas", "Vendas por mês", "lotes vendidos e distratados · linha: mesmo mês do ano anterior"));
    if (ve(d, "receb") || ve(d, "dfc")) G.push(box("ppn-gg-receb", "Recebido × a receber", "recebido: entradas da DFC publicada · a receber: carteira bruta dos próximos 12 meses"));
    if (ve(d, "estoque")) G.push(box("ppn-gg-est", "Estoque de lotes", "situação de todos os lotes da parceria"));
    if (ve(d, "carteira") || ve(d, "inad")) G.push(box("ppn-gg-cart", "Contratos e atraso", "contratos por situação e vencido por tempo de atraso"));
    return G.length ? `<div class="ppn-gg">${G.join("")}</div>` : "";
  }
  function graficosGeral(d) {
    if (typeof window.Chart !== "function" || !S.root) return;
    const q = (id) => S.root.querySelector("#" + id);
    const base = { responsive: true, maintainAspectRatio: false, animation: false };
    const leg = { position: "top", align: "end", labels: { usePointStyle: true, boxWidth: 8, font: { size: 11 } } };
    const fmtR = (v) => (!v ? "0" : Math.abs(v) >= 1e6 ? (v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mi" : Math.round(v / 1e3) + " mil");
    let cv = q("ppn-gg-vendas");
    if (cv) {
      const m = (d.vendas.meses || []).slice(-12), ant = d.vendas.mesesAnt || [];
      const antDe = (ym) => { const a = ant.find((x) => x.mes === (Number(ym.slice(0, 4)) - 1) + ym.slice(4)); return a ? (a.vendas || 0) - (a.distratos || 0) : null; };
      S.graficos.push(new window.Chart(cv.getContext("2d"), { type: "bar",
        data: { labels: m.map((x) => mesRot(x.mes)), datasets: [
          { label: "Ano anterior (líquidas)", type: "line", data: m.map((x) => antDe(x.mes)), borderColor: "#94a3b8", borderDash: [5, 4], borderWidth: 2, pointRadius: 2, tension: 0.3, order: 0, spanGaps: true },
          { label: "Vendas", data: m.map((x) => x.vendas || 0), backgroundColor: "#1b8253", borderRadius: 4, maxBarThickness: 26, order: 1 },
          { label: "Distratos", data: m.map((x) => x.distratos || 0), backgroundColor: "#e11d48", borderRadius: 4, maxBarThickness: 26, order: 1 }] },
        options: Object.assign({}, base, { interaction: { mode: "index", intersect: false }, plugins: { legend: leg },
          scales: { x: { grid: { display: false }, ticks: { font: { size: 10 } } }, y: { beginAtZero: true, ticks: { precision: 0, font: { size: 10 } } } } }) }));
    }
    cv = q("ppn-gg-receb");
    if (cv) {
      const f = S.dfc[S.sel], recM = ((f && f.meses) || []).slice(-6);
      const futuros = ve(d, "receb") ? (d.recebiveis.proximos12 || (d.recebiveis.meses || []).slice(0, 12)) : [];
      const labels = recM.map((x) => x.mes).concat(futuros.map((x) => String(x.mes).slice(0, 7)).filter((ym) => !recM.some((r) => r.mes === ym)));
      S.graficos.push(new window.Chart(cv.getContext("2d"), { type: "bar",
        data: { labels: labels.map(mesRot), datasets: [
          { label: "Recebido (DFC)", data: labels.map((ym) => { const r = recM.find((x) => x.mes === ym); return r ? r.entrada : null; }), backgroundColor: "#105436", borderRadius: 4, maxBarThickness: 26 },
          { label: "A receber (bruto)", data: labels.map((ym) => { const r = futuros.find((x) => String(x.mes).slice(0, 7) === ym); return r ? r.valor : null; }), backgroundColor: "#86efac", borderRadius: 4, maxBarThickness: 26 }] },
        options: Object.assign({}, base, { plugins: { legend: leg, tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${brl(c.raw)}` } } },
          scales: { x: { stacked: true, grid: { display: false }, ticks: { font: { size: 10 } } }, y: { stacked: true, beginAtZero: true, ticks: { font: { size: 10 }, callback: fmtR } } } }) }));
    }
    const rosca = (id, rot, val, cores) => {
      const el = q(id); if (!el) return;
      const lab = rot.filter((_, k) => val[k] > 0), dat = val.filter((x) => x > 0), cor = cores.filter((_, k) => val[k] > 0);
      S.graficos.push(new window.Chart(el.getContext("2d"), { type: "doughnut",
        data: { labels: lab, datasets: [{ data: dat, backgroundColor: cor, borderWidth: 2, borderColor: "#fff" }] },
        options: Object.assign({}, base, { cutout: "62%", plugins: { legend: { position: "right", labels: { usePointStyle: true, boxWidth: 8, font: { size: 11 },
          generateLabels: (ch) => ch.data.labels.map((l, k) => ({ text: l + ": " + int(ch.data.datasets[0].data[k]) + " (" + pc(ch.data.datasets[0].data[k], dat.reduce((a, b) => a + b, 0)) + ")", fillStyle: cor[k], strokeStyle: cor[k], pointStyle: "circle", index: k })) } } } }) }));
    };
    const e = d.estoque.total;
    rosca("ppn-gg-est", ["Vendidos", "Disponíveis", "Reservados", "Outros"], [e.V, e.D, e.R, (e.C || 0) + (e.outros || 0)], ["#1b8253", "#38bdf8", "#f59e0b", "#cbd5e1"]);
    cv = q("ppn-gg-cart");
    if (cv) {
      const st = d.inadimplencia.situacao || { emDia: 0, inadimplentes: 0, quitados: 0 };
      const fx = d.inadimplencia.faixas || [];
      S.graficos.push(new window.Chart(cv.getContext("2d"), { type: "bar",
        data: { labels: ["Em dia", "Inadimplentes", "Quitados"].concat(fx.map((x) => x.nome)), datasets: [
          { label: "Contratos", data: [st.emDia, st.inadimplentes, st.quitados].concat(fx.map((x) => x.lotes || 0)),
            backgroundColor: ["#1b8253", "#dc2626", "#0ea5e9"].concat(fx.map((_, k) => COR_ATRASO[Math.min(k, COR_ATRASO.length - 1)])), borderRadius: 4, maxBarThickness: 30 }] },
        options: Object.assign({}, base, { indexAxis: "y", plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => { const k = c.dataIndex - 3; return " " + int(c.raw) + " contratos" + (k >= 0 && fx[k] ? " · " + brl(fx[k].valor) + " vencido" : ""); } } } },
          scales: { x: { beginAtZero: true, ticks: { precision: 0, font: { size: 10 } } }, y: { grid: { display: false }, ticks: { font: { size: 11 } } } } }) }));
    }
  }
  function htmlGeral(d) {
    const v = d.vendas, e = d.estoque.total, r = d.recebiveis, i = d.inadimplencia, ano = anoAtual();
    const sa = (v.ano.vendas || 0) - (v.ano.distratos || 0), va = (v.ano.vgv || 0) - (v.ano.valorDistratos || 0);
    const rs = resumos(d);
    const cards = secoes(d).filter((s) => s.id !== "geral").map((s) => `<button type="button" class="ppn-resumo" data-ppn-sec="${s.id}">
        <span class="ppn-resumo-ic"><i data-lucide="${s.ic}"></i></span>
        <span class="ppn-resumo-tx"><b>${esc(s.tit)}${s.ocTodos && !S.simular ? ` <span class="ppn-oc">oculto</span>` : s.ocAlgum && !S.simular ? ` <span class="ppn-oc">parcial</span>` : ""}</b><small>${rs[s.id] || ""}</small></span>
        <span class="ppn-resumo-seta">›</span></button>`).join("");
    // 15/12/2026: resumos (2/3) e, ao lado (1/3), os empreendimentos da parceria com o % vendido de cada um.
    const emps = empsEstoque(d.estoque).map((x) => ({ nome: x.nome, V: Number(x.V) || 0, D: Number(x.D) || 0, total: Number(x.total) || 0, id: x.id }))
      .sort((a, b) => b.total - a.total);
    const lado = card(`Empreendimentos <small>${int(emps.length || (d.empreendimentos || []).length)}</small>`, emps.length
      ? `<ul class="ppn-emps">${emps.map((x) => `<li><button type="button" data-ppn-esp-ir="${esc(x.id)}" title="${esc(x.nome)}"><span class="ppn-emps-n">${esc(nomeCurto(x.nome))}</span>
          <span class="ppn-emps-b"><i style="width:${x.total ? (x.V / x.total * 100).toFixed(1) : 0}%"></i></span>
          <small><b>${pc(x.V, x.total)}</b> vendido · ${int(x.D)} disp. de ${int(x.total)}</small></button></li>`).join("")}</ul>`
      : nota("Sem lotes no estoque desta parceria."), { cls: "ppn-emps-card" })
      + `<details class="ppn-regra"><summary>De onde vêm os números</summary>Vendas e distratos: contratos do Sienge no ano (vendas pela data do contrato; distratos pela data do cancelamento), em lotes. Estoque, recebíveis e inadimplência: posição do Sienge gravada todo dia às 7h, dos empreendimentos desta parceria. O parceiro vê o mesmo painel no app.</details>`;
    // 15/12/2026: indicadores, gráficos e parte do parceiro em cima; atalhos das abas e empreendimentos embaixo.
    return htmlIndicadores(d) + `<div class="ppn-geral-top">${htmlGraficosGeral(d)}<aside class="ppn-geral-lado">${htmlParte(d)}${lado}</aside></div>`
      + `<div class="ppn-sub-t ppn-atalhos-t">Abrir um tópico</div><div class="ppn-resumos ppn-resumos-c">${cards}</div>`;
  }

  /* ---------- Vendas e distratos ---------- */
  function mesesVendas(v) {
    const ym = new Date().toISOString().slice(0, 7);
    const m = (v.meses || []).filter((x) => String(x.mes).slice(0, 7) <= ym).slice(-12);
    const i0 = m.findIndex((x) => x.vendas || x.distratos);
    return i0 < 0 ? m.slice(-6) : m.slice(Math.min(i0, Math.max(0, m.length - 6)));
  }
  function htmlVendasMes(v) {
    const m = mesesVendas(v), ano = anoAtual();
    const x = m.find((y) => y.mes === S.mesSel) || m[m.length - 1] || { mes: new Date().toISOString().slice(0, 7), vendas: 0, distratos: 0 };
    const sm = (x.vendas || 0) - (x.distratos || 0), vm = (x.vgv || 0) - (x.valorDistratos || 0);
    const sa = (v.ano.vendas || 0) - (v.ano.distratos || 0), va = (v.ano.vgv || 0) - (v.ano.valorDistratos || 0);
    const cls = (n) => (n < 0 ? "neg" : n > 0 ? "pos" : "");
    const bloco = (rot, a, b, c) => `<div class="ppn-vd-col"><div class="ppn-vd-cab">${rot}</div>
      <div class="ppn-vd-l ven"><i></i><span>Vendas</span><b>${int(a[0])}</b><small>${curto(a[1])}</small></div>
      <div class="ppn-vd-l dis"><i></i><span>Distratos</span><b>${int(b[0])}</b><small>${curto(b[1])}</small></div>
      <div class="ppn-vd-l sal"><i></i><span>Saldo</span><b class="${cls(c[0])}">${sinal(c[0])}</b><small>${sinalR(c[1])}</small></div></div>`;
    return `<div class="ppn-vd-mes" id="ppn-vd-mes">${bloco(`Mês: <b>${esc(mesRot(x.mes))}</b>`, [x.vendas, x.vgv], [x.distratos, x.valorDistratos], [sm, vm])}
      ${bloco(`Em <b>${ano}</b>`, [v.ano.vendas, v.ano.vgv], [v.ano.distratos, v.ano.valorDistratos], [sa, va])}</div>`;
  }
  function htmlVendas(d) {
    const v = d.vendas, ano = anoAtual();
    const emps = (v.empreendimentos || []).filter((e) => e.vendasAno || e.distratosAno || e.vendasMes);
    const m = mesesVendas(v);
    const graf = m.length ? card("Vendas e distratos por mês", `<div class="ppn-graf ppn-graf-vd">${window.Chart ? `<canvas id="ppn-g-vendas"></canvas>` : `<p class="ppn-nota">Gráfico indisponível.</p>`}</div>
        <small class="ppn-dica">Clique numa coluna para ver o mês ao lado.</small>`, { dir: selo(d, "vendas") }) : "";
    const lado = card("Vendas, distratos e saldo", htmlVendasMes(v) + (d.avisoVendas ? `<p class="ppn-aviso">${esc(d.avisoVendas)}</p>` : ""));
    const tab = emps.length ? card("Por empreendimento", tabela(["", "9%", "9%", "11%", "11%", "10%", "9%", "8%"],
      [["Empreendimento"], ["Vendas no mês", "is-right"], ["Vendas em " + ano, "is-right"], ["VGV em " + ano, "is-right"], ["Ticket médio", "is-right"], ["Distratos em " + ano, "is-right"], ["Saldo em " + ano, "is-right"], ["% distrato", "is-right"]],
      emps.map((e) => { const s = (e.vendasAno || 0) - (e.distratosAno || 0);
        return `<tr><td title="${esc(e.nome)}">${esc(e.nome)}</td><td class="is-right">${int(e.vendasMes)}</td><td class="is-right">${int(e.vendasAno)}</td><td class="is-right">${curto(e.vgvAno || 0)}</td><td class="is-right">${e.vendasAno ? curto((e.vgvAno || 0) / e.vendasAno) : "—"}</td><td class="is-right${e.distratosAno ? " ruim" : ""}">${int(e.distratosAno)}</td><td class="is-right ${s < 0 ? "ruim" : "bom"}">${sinal(s)}</td><td class="is-right">${pc(e.distratosAno || 0, e.vendasAno || 0)}</td></tr>`; }).join(""))) : "";
    return htmlIndicadores(d) + `<div class="ppn-g2 ppn-g-21">${graf}${lado}</div>${tab}`;
  }
  function graficoVendas(d) {
    const cv = S.root && S.root.querySelector("#ppn-g-vendas");
    if (!cv || typeof window.Chart !== "function") return;
    const s = mesesVendas(d.vendas);
    let selI = s.findIndex((x) => x.mes === S.mesSel); if (selI < 0) selI = s.length - 1;
    const fmt = (v) => (Number(v) || 0).toLocaleString("pt-BR");
    const faixa = { id: "ppnFaixa", beforeDatasetsDraw(ch) {
      const x = ch.scales.x, a = ch.chartArea; if (!x || !a || selI < 0) return;
      const w = (x.width / Math.max(1, s.length)) * 0.9, c = ch.ctx, cx = x.getPixelForValue(selI);
      c.save(); c.fillStyle = "rgba(16,84,54,.09)"; c.fillRect(cx - w / 2, a.top, w, a.bottom - a.top); c.restore(); } };
    const rot = { id: "ppnRot", afterDatasetsDraw(ch) {
      const c = ch.ctx; c.save(); c.font = "700 11px system-ui, sans-serif"; c.textAlign = "center"; c.textBaseline = "bottom";
      ch.data.datasets.forEach((ds, k) => { if (ds.type === "line" || !ch.isDatasetVisible(k)) return;
        ch.getDatasetMeta(k).data.forEach((el, i) => { const v = Number(ds.data[i]) || 0; if (!v) return; c.fillStyle = ds.label === "Distratos" ? "#be123c" : "#0f5a37"; c.fillText(fmt(v), el.x, el.y - 2); }); });
      c.restore(); } };
    const barra = { borderRadius: 5, categoryPercentage: 0.7, barPercentage: 0.9, maxBarThickness: 30, minBarLength: 2, order: 1 };
    const ch = new window.Chart(cv.getContext("2d"), {
      type: "bar", plugins: [faixa, rot],
      data: { labels: s.map((x) => mesRot(x.mes)), datasets: [
        { label: "Saldo", type: "line", data: s.map((x) => (x.vendas || 0) - (x.distratos || 0)), order: 0, borderColor: "#0f172a", borderWidth: 2, tension: 0.3, pointRadius: 3, pointBackgroundColor: "#fff", pointBorderColor: "#0f172a" },
        Object.assign({ label: "Vendas", data: s.map((x) => x.vendas || 0), backgroundColor: "#1b8253" }, barra),
        Object.assign({ label: "Distratos", data: s.map((x) => x.distratos || 0), backgroundColor: "#e11d48" }, barra)] },
      options: { responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
        plugins: { legend: { position: "top", align: "end", labels: { usePointStyle: true, boxWidth: 8, font: { size: 11 } } },
          tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${c.dataset.label === "Saldo" && c.raw > 0 ? "+" : ""}${fmt(c.raw)}` } } },
        scales: { x: { grid: { display: false }, ticks: { font: { size: 11 } } }, y: { beginAtZero: true, grace: "10%", ticks: { precision: 0, font: { size: 10 } } } },
        onClick: (ev, els, chart) => {
          const i = Math.max(0, Math.min(s.length - 1, Math.round(Number(chart.scales.x.getValueForPixel(ev.x)) || 0)));
          if (!s[i] || i === selI) return;
          selI = i; S.mesSel = s[i].mes; chart.update("none");
          const box = S.root && S.root.querySelector("#ppn-vd-mes");
          if (box) box.outerHTML = htmlVendasMes(d.vendas);
        } }
    });
    cv.style.cursor = "pointer";
    S.graficos.push(ch);
  }

  /* ---------- Perfil das vendas ---------- */
  const COR_PERFIL = { avista: "#105436", curto: "#22a06b", longo: "#93c5fd" };
  function htmlPerfilUm(p) {
    const linha = (f) => {
      if (!f.vendas) return `<div class="ppn-pf-l zero"><i style="background:${COR_PERFIL[f.id]}"></i><div class="ppn-pf-nome"><b>${esc(f.nome)}</b><small>nenhuma venda no período</small></div></div>`;
      const det = ["VGV " + curto(f.vgv), "ticket " + curto(f.ticket)];
      if (f.id !== "avista") { if (f.prazoMedio) det.push("prazo " + int(f.prazoMedio) + " meses"); det.push(pc(f.comJuros, f.vendas) + " com juros"); }
      return `<div class="ppn-pf-l"><i style="background:${COR_PERFIL[f.id]}"></i><div class="ppn-pf-nome"><b>${esc(f.nome)}</b>${f.sub ? `<small>${esc(f.sub)}</small>` : ""}</div>
        <div class="ppn-pf-n"><b>${int(f.vendas)} ${f.vendas === 1 ? "lote" : "lotes"}</b><small>${pctTxt(f.pct)}</small></div><p>${det.join(" · ")}</p></div>`;
    };
    const vgv = p.vgv != null ? p.vgv : p.faixas.reduce((a, f) => a + (f.vgv || 0), 0);
    return `<div class="ppn-kpis ppn-k4">${kpi("Lotes vendidos", int(p.vendas))}${kpi("VGV", curto(vgv))}${kpi("Ticket médio", curto(p.ticket))}${kpi("Prazo médio dos parcelados", p.prazoMedio ? int(p.prazoMedio) + " meses" : "—")}</div>
      <span class="ppn-pbar">${p.faixas.map((f) => (f.vendas ? `<i style="width:${f.pct}%;background:${COR_PERFIL[f.id]}"></i>` : "")).join("")}</span>
      <div class="ppn-pleg">${p.faixas.map((f) => `<span><i style="background:${COR_PERFIL[f.id]}"></i>${esc(f.nome)} <b>${pctTxt(f.pct)}</b></span>`).join("")}</div>
      <div class="ppn-pf-lista">${p.faixas.map(linha).join("")}</div>`;
  }
  function htmlPerfil(d) {
    const v = d.vendas, ano = anoAtual();
    const pers = [["ano", "Em " + ano, v.perfil], ["mes", "Este mês", v.perfilMes]].filter((x) => x[2] && x[2].vendas);
    if (!pers.length) return card("Perfil das vendas", nota("Ainda não há vendas para mostrar o perfil."));
    if (!pers.some((x) => x[0] === S.perfilPer)) S.perfilPer = pers[0][0];
    const seg = `<div class="ppn-seg">${pers.map(([k, n]) => `<button type="button" class="${k === S.perfilPer ? "on" : ""}" data-ppn-pfper="${k}">${n}</button>`).join("")}</div>`;
    return card("Perfil das vendas " + selo(d, "perfil"), htmlPerfilUm(pers.find((x) => x[0] === S.perfilPer)[2])
      + nota("Prazo = maior número de parcelas entre as condições de pagamento do contrato. Curto prazo: até 36 meses; longo prazo: mais de 36. VGV pelo valor do contrato."), { dir: seg });
  }

  /* ---------- Estoque de lotes ---------- */
  const SIT = { V: "Vendido", D: "Disponível", R: "Reserva técnica", C: "Reservado" };
  const REL = { A: "Em dia", I: "Atrasado", Q: "Quitado" };
  const clsLote = (t, det) => (t === "V" ? (det && det.rel === "I" ? "v atr" : det && det.rel === "Q" ? "v qt" : "v") : t === "D" ? "d" : t === "R" ? "r" : t === "C" ? "c" : "x");
  const empsEstoque = (e) => (e.empreendimentos || []).filter((x) => Array.isArray(x.lotes) && x.lotes.length);
  function empEscolhido(e) {
    const emps = empsEstoque(e);
    if (emps.length < 2) return emps[0] || null;
    if (S.espEmp === "*") return null;
    return emps.find((x) => x.id === S.espEmp) || emps[0];
  }
  function htmlLoteDet(x) {
    if (!x) return `<div class="ppn-lt vazio"><i data-lucide="mouse-pointer-click"></i><b>Clique num lote</b><small>para ver a situação e os valores do contrato.</small></div>`;
    const [nome, t, det] = x, d = det || {};
    if (t !== "V") return `<div class="ppn-lt ${clsLote(t)}"><div class="ppn-lt-top"><b>Lote ${esc(nome)}</b><span class="ppn-lt-st">${esc(SIT[t] || "Outros")}</span></div>
      ${d.area ? `<div class="ppn-lt-g"><div><small>Área</small><b>${m2(d.area)}</b></div></div>` : ""}</div>`;
    const st = d.rel === "I" ? `Atrasado${d.diasAtraso ? " há " + int(d.diasAtraso) + (d.diasAtraso === 1 ? " dia" : " dias") : ""}` : REL[d.rel] || "Vendido";
    const pago = d.contrato > 0 ? Math.min(100, (d.recebido || 0) / d.contrato * 100) : null;
    const cel = (rot, val, cls) => `<div${cls ? ` class="${cls}"` : ""}><small>${rot}</small><b>${val}</b></div>`;
    return `<div class="ppn-lt ${clsLote(t, d)}">
      <div class="ppn-lt-top"><b>Lote ${esc(nome)}</b><span class="ppn-lt-st">${esc(st)}</span></div>
      ${d.venda || d.plano ? `<p class="ppn-lt-sub">${d.venda ? "Vendido em " + dataBr(d.venda) : ""}${d.venda && d.plano ? " · " : ""}${d.plano ? esc(d.plano) : ""}</p>` : ""}
      ${pago != null ? `<div class="ppn-lt-pg"><span style="width:${pago.toFixed(1)}%"></span></div><p class="ppn-lt-pgt">${pago.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}% do contrato já recebido</p>` : ""}
      <div class="ppn-lt-g">
        ${d.area ? cel("Área", m2(d.area)) : ""}
        ${d.contrato ? cel("Valor do contrato", brl(d.contrato)) : ""}
        ${cel("Já recebido", brl(d.recebido))}
        ${d.rel !== "Q" ? cel("A receber", brl(d.aReceber)) : ""}
        ${d.rel !== "Q" ? cel("Vencido", d.vencido ? brl(d.vencido) : "—", d.vencido ? "ruim" : "") : ""}
        ${d.rel !== "Q" ? cel("Parcelas em atraso", d.atraso ? int(d.atraso) : "nenhuma", d.atraso ? "ruim" : "") : ""}
        ${d.prox ? cel("Próxima parcela", brl(d.prox.valor) + `<i>${dataBr(d.prox.data)}</i>`) : ""}
      </div></div>`;
  }
  function loteSel(e) {
    const [eid, nome] = String(S.espLote || "").split("|");
    const emp = empsEstoque(e).find((x) => x.id === eid);
    return S.espLote && emp ? emp.lotes.find((l) => l[0] === nome) : null;
  }
  function gradeEmp(emp) {
    const quadras = {};
    emp.lotes.forEach(([nome, t, det]) => {
      const i = nome.lastIndexOf("-");
      const q = i > 0 ? nome.slice(0, i) : "", n = i > 0 ? nome.slice(i + 1) : nome;
      (quadras[q] = quadras[q] || []).push({ nome, n, t, det });
    });
    return Object.keys(quadras).sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true })).map((q) => `<div class="ppn-quadra">
        <div class="ppn-q-nome">${q ? "Quadra " + esc(q) : "Lotes"} <small>${int(quadras[q].filter((y) => y.t === "D").length)} disp. de ${int(quadras[q].length)}</small></div>
        <div class="ppn-grade">${quadras[q].map((y) => { const k = emp.id + "|" + y.nome;
          return `<button type="button" class="ppn-u ${clsLote(y.t, y.det)}${S.espLote === k ? " sel" : ""}" data-ppn-lote="${esc(k)}" title="Lote ${esc(y.nome)}">${esc(y.n)}</button>`; }).join("")}</div></div>`).join("");
  }
  function htmlEstoque(d) {
    const e = d.estoque, emps = empsEstoque(e), sel = empEscolhido(e), t = sel || e.total;
    const res = (t.R || 0) + (t.C || 0), temRel = (t.emDia || 0) + (t.atr || 0) + (t.qt || 0) > 0;
    const chips = emps.length > 1 ? `<div class="ppn-chips">${emps.map((y) => `<button type="button" class="ppn-chip${sel && y.id === sel.id ? " on" : ""}" data-ppn-esp="${esc(y.id)}" title="${esc(y.nome)}">${esc(nomeCurto(y.nome))}</button>`).join("")}<button type="button" class="ppn-chip${sel ? "" : " on"}" data-ppn-esp="*">Todos (${int(emps.length)})</button></div>` : "";
    const topo = `<div class="ppn-g2 ppn-g-12">
      ${card(`Posição do estoque <small>${int(t.total)} lotes</small> ${selo(d, "estoque")}`, t.total > 0 ? gauge(t.V / t.total * 100, pc(t.V, t.total), "vendido · " + int(t.V) + " de " + int(t.total) + " lotes", "#1b8253") : nota("Sem lotes."))}
      <div class="ppn-es">
        <div class="ppn-es-c v"><span class="ppn-es-ic">✓</span><b>${int(t.V)}</b><span class="ppn-es-n">Vendidos</span><small>${pc(t.V, t.total)} dos lotes</small>
          ${temRel ? `<div class="ppn-es-sub"><span class="ok">${int(t.emDia)} em dia</span><span class="atr">${int(t.atr)} atrasados</span><span class="qt">${int(t.qt)} quitados</span></div>` : ""}</div>
        <div class="ppn-es-c d${t.D ? "" : " zero"}"><span class="ppn-es-ic">◻</span><b>${int(t.D)}</b><span class="ppn-es-n">Disponíveis</span><small>${pc(t.D, t.total)} · ${m2(t.areaD)}</small></div>
        <div class="ppn-es-c r${res ? "" : " zero"}"><span class="ppn-es-ic">⏸</span><b>${int(res)}</b><span class="ppn-es-n">Reservados</span><small>${int(t.C)} reservados · ${int(t.R)} reserva técnica</small></div>
      </div></div>`;
    if (!emps.length) return chips + topo;
    const lista = sel ? [sel] : emps;
    const grades = lista.map((emp) => (lista.length > 1 ? `<div class="ppn-emp-tit">${esc(emp.nome)}</div>` : "") + gradeEmp(emp)).join("");
    const leg = `<div class="ppn-leg"><span><i class="v"></i>Vendido em dia</span><span><i class="v atr"></i>Atrasado</span><span><i class="v qt"></i>Quitado</span><span><i class="d"></i>Disponível</span><span><i class="r"></i>Reserva técnica</span><span><i class="c"></i>Reservado</span></div>`;
    return chips + topo + `<div class="ppn-esp-g">
      ${card("Espelho dos lotes" + (sel && emps.length > 1 ? ` <small>${esc(nomeCurto(sel.nome))}</small>` : ""), leg + `<div class="ppn-espelho">${grades}</div>`)}
      <aside class="ppn-esp-lado" id="ppn-lt-box">${htmlLoteDet(loteSel(e))}</aside></div>`
      + nota("Sem nome nem documento do comprador. Valores pelo valor de face do contrato, posição do Sienge do dia.");
  }

  /* ---------- Recebimentos ---------- */
  function notaFluxo(r) {
    const em = r.fluxoEm ? " Posição de " + r.fluxoEm.split("-").reverse().join("/") + "." : "";
    const falta = r.faltam && r.faltam.length ? `<p class="ppn-aviso">${r.semFluxo > 1 ? curto(r.semFluxo) + " da carteira ainda" : "Parte da carteira ainda"} sem as datas das parcelas carregadas (${esc(r.faltam.map(nomeCurto).join(", "))}): fica fora das barras até a próxima atualização (7h). Nada é estimado.</p>` : "";
    return falta + nota("Valor bruto: parcelas lançadas no Sienge pelo valor de face, sem correção, juros ou descontos. Não desconta inadimplência, antecipações nem distratos futuros. Não conta quitados nem distratados." + em);
  }
  function htmlReceb(d) {
    const r = d.recebiveis, tot = r.aVencer || 0;
    const p12 = r.proximos12 || (r.meses || []).slice(0, 12);
    const total12 = r.total12 != null ? r.total12 : p12.reduce((a, x) => a + (x.valor || 0), 0);
    const maxA = Math.max(1, ...(r.anos || []).map((a) => a.valor));
    const c12 = ve(d, "receb") ? card(`Próximos 12 meses ${SELO_BRUTO} ${selo(d, "receb")}`, `<div class="ppn-kpis ppn-k3">
        ${kpi("Bruto a receber em 12 meses", curto(total12), pc(total12, tot) + " da carteira bruta")}
        ${kpi("Média bruta por mês", curto(r.mediaMes12 != null ? r.mediaMes12 : total12 / 12), int(r.contratos) + " contratos pagando")}
        ${kpi("Vencido em aberto", curto(r.vencido), "fora do fluxo", "ruim")}</div>
        <div class="ppn-graf">${window.Chart ? `<canvas id="ppn-g-12"></canvas>` : ""}</div>
        ${tabela(["", "160px", "110px"], [["Mês"], ["Valor bruto", "is-right"], ["% da carteira", "is-right"]],
          p12.map((x) => `<tr><td>${esc(compTxt(x.mes))}</td><td class="is-right">${brl(x.valor)}</td><td class="is-right">${pc(x.valor, tot)}</td></tr>`).join("")
          + `<tr class="ppn-tot"><td><b>Total 12 meses</b></td><td class="is-right"><b>${brl(total12)}</b></td><td class="is-right"><b>${pc(total12, tot)}</b></td></tr>`, "ppn-tab-curta")}`) : "";
    const cAnos = ve(d, "anos") ? card(`Ao longo dos anos ${SELO_BRUTO} ${selo(d, "anos")}`, `<div class="ppn-kpis ppn-k2">
        ${kpi("Carteira bruta a receber", curto(r.aVencer), "última parcela " + ultimaTxt(r))}
        ${kpi("Contratos na carteira", int(r.contratos), int((r.meses || []).length) + " meses de fluxo")}</div>
        <div class="ppn-anos">${(r.anos || []).map((a) => `<div class="ppn-ano"><span>${esc(a.ano)}</span><span class="ppn-fbar"><i style="width:${(a.valor / maxA * 100).toFixed(1)}%"></i></span><b>${curto(a.valor)}</b><small>${pc(a.valor, tot)}</small></div>`).join("")}</div>`) : "";
    // 15/12/2026: recebido de fato (entradas da DFC publicada) ao lado do que ainda vai entrar.
    const cReal = window.Chart && (ve(d, "receb") || ve(d, "dfc")) ? `<section class="ppn-card ppn-gcard"><div class="ppn-card-cab"><h3>Recebido de fato × a receber</h3><small class="ppn-gsub">recebido: entradas da DFC publicada · a receber: valor bruto dos próximos 12 meses</small></div><div class="ppn-graf ppn-graf-m"><canvas id="ppn-gg-receb"></canvas></div></section>` : "";
    return cReal + `<div class="ppn-g2">${c12}${cAnos}</div>${notaFluxo(r)}`;
  }

  /* ---------- Situação dos contratos e inadimplência ---------- */
  const COR_ATRASO = ["#f59e0b", "#ea580c", "#dc2626", "#7f1d1d", "#450a0a"];
  function htmlCarteira(d) {
    const i = d.inadimplencia, st = i.situacao || { emDia: 0, inadimplentes: 0, quitados: 0 };
    const tot = st.emDia + st.inadimplentes + st.quitados, ativos = st.emDia + st.inadimplentes;
    const pEmDia = ativos ? st.emDia / ativos * 100 : 0;
    const seg = (n, cls) => (n && tot ? `<i class="${cls}" style="width:${(n / tot * 100).toFixed(2)}%"></i>` : "");
    const cart = (cls, ic, n, nome, sub) => `<div class="ppn-st ${cls}"><span class="ppn-st-ic">${ic}</span><b>${int(n)}</b><span class="ppn-st-nome">${nome}</span><small>${sub}</small></div>`;
    const cSit = ve(d, "carteira") ? card("Situação dos contratos " + selo(d, "carteira"), `<div class="ppn-sit">
        ${ativos ? gauge(pEmDia, pEmDia.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%", "dos contratos ativos pagando em dia", "#1b8253") : ""}
        <div class="ppn-sts">${cart("ok", "✓", st.emDia, "Em dia", pc(st.emDia, tot) + " do total")}${cart("atr", "!", st.inadimplentes, "Inadimplentes", pc(st.inadimplentes, tot) + " do total")}${cart("qt", "★", st.quitados, "Quitados", pc(st.quitados, tot) + " do total")}</div></div>
      <span class="ppn-pbar">${seg(st.emDia, "ok")}${seg(st.inadimplentes, "atr")}${seg(st.quitados, "qt")}</span>
      <div class="ppn-kpis ppn-k3">${kpi("Contratos no total", int(tot))}${kpi("Carteira bruta a receber", curto(i.carteira))}${kpi("Vencido médio por contrato em atraso", brl(i.ticketAtraso))}</div>`) : "";
    if (!ve(d, "inad")) return cSit;
    const fx = i.faixas || [], totV = fx.reduce((a, f) => a + (Number(f.valor) || 0), 0) || Number(i.valor) || 0;
    const acima90 = fx.filter((f) => f.id === "91a180" || f.id === "mais180").reduce((a, f) => a + (Number(f.valor) || 0), 0);
    const cor = (k) => COR_ATRASO[Math.min(k, COR_ATRASO.length - 1)];
    const heroI = `<div class="ppn-inad-hero"><div><small>Valor vencido em aberto</small><b>${curto(i.valor)}</b><span>${pc(i.valor, i.carteira)} da carteira bruta</span></div>
      <div><small>Contratos em atraso</small><b>${int(i.lotes)}</b><span>${pctTxt(i.pctLotes)} dos contratos ativos</span></div></div>`;
    const faixas = `${totV > 0 ? `<div class="ppn-ag-pilha">${fx.map((f, k) => (f.valor > 0 ? `<i style="flex:${f.valor} 1 0;background:${cor(k)}">${f.valor / totV >= 0.12 ? pc(f.valor, totV) : ""}</i>` : "")).join("")}</div>` : ""}
      <ul class="ppn-in-lista">${fx.map((f, k) => `<li class="${f.valor > 0 ? "" : "zero"}"><i style="background:${cor(k)}"></i><span>${esc(f.nome)}</span><small>${int(f.lotes)} ${f.lotes === 1 ? "contrato" : "contratos"}</small><b>${curto(f.valor)}</b></li>`).join("")}</ul>
      ${acima90 > 0 ? `<p class="ppn-in-frase"><b>${pc(acima90, totV)}</b> do vencido está há mais de 90 dias.</p>` : ""}`;
    const emps = i.empreendimentos || [];
    const porEmp = emps.length > 1 ? tabela(["", "17%", "28%", "20%"], [["Empreendimento"], ["Contratos", "is-right"], ["Vencido", "is-right"], ["% do vencido", "is-right"]],
      emps.map((e) => `<tr><td title="${esc(e.nome)}">${esc(nomeCurto(e.nome))}</td><td class="is-right">${int(e.lotes)}</td><td class="is-right ruim">${brl(e.valor)}</td><td class="is-right">${pc(e.valor, totV)}</td></tr>`).join("")) : "";
    const cInad = card("Inadimplência " + selo(d, "inad"), heroI + `<div class="ppn-sub-t">Há quanto tempo está vencido</div>` + faixas + (porEmp ? `<div class="ppn-sub-t">Por empreendimento</div>` + porEmp : ""));
    return `<div class="ppn-g2">${cSit}${cInad}</div>` + nota("Atraso = dias desde a parcela vencida mais antiga de cada contrato. Valor vencido pelo valor de face, sem juros e multa. Só totais, sem dados de clientes.");
  }

  /* ---------- Obras ---------- */
  function htmlObraUma(o) {
    if (o.concluida) return card(esc(o.nome), `<div class="ppn-obra"><div>${gauge(100, "100%", "obra executada", "#1b8253")}<span class="ppn-ob-st ok">Obra concluída</span></div>
      <div class="ppn-ob-fim">✓ Todas as etapas concluídas.</div></div>`);
    const tem = o.fisReal != null;
    const st = !tem || o.atrasoPP == null ? "" : o.atrasoPP > 2 ? `<span class="ppn-ob-st atr">Abaixo do planejado · ${String(o.atrasoPP).replace(".", ",")} p.p.</span>` : `<span class="ppn-ob-st ok">No ritmo planejado</span>`;
    const dias = o.diasEntrega, et = o.etapas || [], feitas = et.filter((e) => e.sit === "ok").length;
    const ent = o.entrega ? `<div class="ppn-ob-ent ${dias != null && dias < 0 ? "atr" : ""}"><b>${dias == null ? "—" : int(Math.abs(dias))}</b><span>${dias != null && dias < 0 ? "dias após a data de entrega" : "dias para a entrega ao cliente"}</span><small>Entrega ao cliente: ${dataBr(o.entrega)}</small></div>` : "";
    const etapas = et.length ? `<div class="ppn-et-tit"><b>Etapas da obra</b><span>${int(feitas)} de ${int(et.length)} concluídas</span></div>
      <ul class="ppn-ets">${et.map((e) => `<li class="${e.sit}"><i>${e.sit === "ok" ? "✓" : ""}</i><span class="ppn-et-n">${esc(e.nome)}</span>
        ${e.sit === "and" ? `<span class="ppn-et-bar"><b style="width:${Math.min(100, Number(e.pct) || 0)}%"></b></span>` : "<span></span>"}
        <em>${e.sit === "ok" ? "Concluída" : e.sit === "and" ? String(e.pct).replace(".", ",") + "%" : "A iniciar"}</em></li>`).join("")}</ul>` : nota("Detalhe por etapa ainda não disponível para esta obra.");
    return card(`${esc(o.nome)}${o.ref ? ` <small>medição de ${esc(mesRot(o.ref))}</small>` : ""}`, `<div class="ppn-obra">
      <div>${tem ? gauge(Math.min(100, o.fisReal), String(o.fisReal).replace(".", ",") + "%", "obra executada" + (o.fisPlan != null ? " · planejado " + String(o.fisPlan).replace(".", ",") + "%" : ""), "#1b8253") : ""}${st}${ent}</div>
      <div>${etapas}</div></div>`);
  }
  function htmlObras(d) {
    const l = d.obras || [];
    if (!l.some((o) => String(o.id) === String(S.obraSel))) S.obraSel = l[0] ? String(l[0].id) : "";
    const abas = l.length > 1 ? `<div class="ml-tabs ppn-subtabs">${l.map((o) => `<button type="button" class="ml-tab${String(o.id) === S.obraSel ? " is-active" : ""}" data-ppn-obra="${esc(o.id)}">${esc(nomeCurto(o.nome))} <span class="ml-tab-count">${o.concluida ? "concluída" : o.fisReal != null ? String(o.fisReal).replace(".", ",") + "%" : "—"}</span></button>`).join("")}</div>` : "";
    const sel = l.find((o) => String(o.id) === S.obraSel);
    return (selo(d, "obras") ? `<p>${selo(d, "obras")}</p>` : "") + abas + (sel ? htmlObraUma(sel) : "")
      + nota("Avanço físico do último relatório de obra (RAO). Etapas pelo andamento dos contratos de cada etapa no Sienge. Empreendimento sem obra em andamento aparece como concluído.");
  }

  /* ---------- Marketing e comercial ---------- */
  const corVerba = (p) => (p == null ? "#94a3b8" : p > 100 ? "#dc2626" : p > 85 ? "#f59e0b" : "#1b8253");
  function htmlPlanoDet(x, k) {
    const pg = x.pagamentos || [], pd = x.pendentes || [];
    const linha = (p, pend) => `<tr><td>${dataBr(p[2])}</td><td title="${esc(p[3])}">${esc(p[3] || "Sem fornecedor")}</td><td>${esc(p[0])}${p[1] ? "/" + esc(p[1]) : ""}${p[4] ? " · " + esc(p[4]) : ""}</td><td title="${esc(p[6])}">${esc(nomeCurto(p[6]))}</td><td class="is-right">${brl(p[5])}</td>
      <td class="is-center">${pend ? `<span class="ppn-pend">${p[7] ? "vencido" : "a pagar"}</span>` : `<button type="button" class="ppn-mini" data-ppn-nota="${esc(p[0])}">${esc(S.notaMsg[p[0]] || "Baixar nota")}</button>`}</td></tr>`;
    const cols = ["96px", "", "170px", "150px", "120px", "110px"], cab = [["Data"], ["Fornecedor"], ["Título · documento"], ["Empreendimento"], ["Valor", "is-right"], ["Nota", "is-center"]];
    return `<div class="ppn-pl-det" id="ppn-pl-${k}">
      ${pd.length ? `<div class="ppn-sub-t">A pagar (${pd.length})</div>` + tabela(cols, cab, pd.map((p) => linha(p, true)).join("")) : ""}
      <div class="ppn-sub-t">Pagos (${x.qtdPagamentos || pg.length})</div>
      ${pg.length ? tabela(cols, cab, pg.map((p) => linha(p, false)).join("")) : nota("Sem pagamentos neste plano.")}
      ${(x.qtdPagamentos || 0) > pg.length ? nota(`Mostrando os ${pg.length} mais recentes.`) : ""}</div>`;
  }
  function htmlVerba(d) {
    const V = d.verbas || {};
    const disp = [["mkt", "Verba de marketing", V.mkt, "vmkt"], ["com", "Verba comercial", V.comercial, "vcom"]].filter((x) => x[2] && ve(d, x[3]));
    if (!disp.length) return card("Marketing e comercial", nota("Verba ainda não configurada para estes empreendimentos."));
    if (!disp.some((x) => x[0] === S.verba)) S.verba = disp[0][0];
    const [id, titulo, b, ocId] = disp.find((x) => x[0] === S.verba);
    const abas = disp.length > 1 ? `<div class="ml-tabs ppn-subtabs">${disp.map((x) => `<button type="button" class="ml-tab${x[0] === S.verba ? " is-active" : ""}" data-ppn-verba="${x[0]}">${esc(x[1])}</button>`).join("")}</div>` : "";
    const verba = b.verba || 0, real = b.realizado || 0, comp = b.comprometido || 0, dsp = b.disponivel || 0;
    const base = Math.max(verba, real + comp, 1), wR = real / base * 100, wC = comp / base * 100, estourou = real + comp > verba && verba > 0;
    const topo = card(esc(titulo) + " " + selo(d, ocId), `<div class="ppn-kpis ppn-k4">
        ${kpi("VGV", curto(b.vgv))}${kpi("Verba" + (b.pctVerba != null ? " · " + pct2(b.pctVerba) + " do VGV" : ""), curto(verba))}
        ${kpi("Usado (pago + comprometido)", pct2(b.usadoPctVgv) + " do VGV", (b.consumoPct != null ? pctTxt(b.consumoPct) : "—") + " da verba")}
        ${kpi(dsp < 0 ? "Acima da verba" : "Verba disponível", curto(Math.abs(dsp)), "", dsp < 0 ? "ruim" : "bom")}</div>
      <div class="ppn-enche${estourou ? " estourou" : ""}"><i class="r" style="width:${wR.toFixed(2)}%"></i><i class="c" style="left:${wR.toFixed(2)}%;width:${wC.toFixed(2)}%"></i>${estourou ? `<em style="left:${(verba / base * 100).toFixed(2)}%"></em>` : ""}</div>
      <div class="ppn-pleg"><span><i style="background:#105436"></i>Pago <b>${curto(real)}</b></span><span><i style="background:#f59e0b"></i>Comprometido <b>${curto(comp)}</b></span><span><i style="background:#e2e8f0"></i>Disponível <b>${curto(Math.max(0, dsp))}</b></span></div>`);
    const emps = b.empreendimentos || [];
    const empsH = emps.length > 1 ? card("Por empreendimento", tabela(["", "120px", "120px", "120px", "120px", "110px"],
      [["Empreendimento"], ["Verba", "is-right"], ["Pago", "is-right"], ["Comprometido", "is-right"], ["Disponível", "is-right"], ["Usado do VGV", "is-right"]],
      emps.map((e) => `<tr><td title="${esc(e.nome)}">${esc(nomeCurto(e.nome))}</td><td class="is-right">${curto(e.verba)}</td><td class="is-right">${curto(e.realizado)}</td><td class="is-right">${curto(e.comprometido)}</td><td class="is-right ${e.disponivel < 0 ? "ruim" : ""}">${curto(e.disponivel)}</td><td class="is-right">${pct2(e.usadoPctVgv)} de ${pct2(e.pct)}</td></tr>`).join(""))) : "";
    const planos = b.planos || [], maior = Math.max(1, ...planos.map((x) => (x.realizado || 0) + (x.comprometido || 0)));
    const planosH = planos.length ? card("Por plano financeiro", `<small class="ppn-dica">Clique num plano para ver as compras e baixar as notas.</small>
      ${planos.map((x, k) => { const u = (x.realizado || 0) + (x.comprometido || 0), ab = S.plAberto === id + ":" + k;
        return `<button type="button" class="ppn-pl${ab ? " on" : ""}" data-ppn-pl="${id}:${k}"><span class="ppn-pl-nome">${esc(x.nome)}</span>
          <span class="ppn-pl-bar"><i style="width:${(u / maior * 100).toFixed(1)}%"></i></span><span class="ppn-pl-v"><b>${curto(u)}</b><small>pago ${curto(x.realizado)} · compr. ${curto(x.comprometido)}</small></span><span class="ppn-pl-seta">${ab ? "▾" : "›"}</span></button>
          ${ab ? htmlPlanoDet(x, k) : ""}`; }).join("")}`) : "";
    return abas + topo + empsH + planosH + nota("Verba = VGV × % do centro de custo (Budget). Pago e comprometido pelos títulos do Sienge nos planos da verba.");
  }
  async function baixarNota(bt) {
    const t = bt.getAttribute("data-ppn-nota");
    bt.disabled = true; bt.textContent = "Baixando…";
    try {
      const o = await api("?acao=nota&parceria=" + encodeURIComponent(S.sel) + "&titulo=" + encodeURIComponent(t));
      const arq = (o && o.arquivos) || [];
      arq.forEach((a) => salvar(a.nome, b64Blob(a.b64, a.tipo)));
      S.notaMsg[t] = arq.length ? "Nota ✓" : "Sem nota";
    } catch (e) { S.notaMsg[t] = "Tentar de novo"; }
    bt.disabled = false; bt.textContent = S.notaMsg[t];
  }
  function b64Blob(b64, tipo) {
    const bin = atob(b64 || ""), u8 = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) u8[k] = bin.charCodeAt(k);
    return new Blob([u8], { type: tipo || "application/octet-stream" });
  }
  function salvar(nome, blob) {
    const url = URL.createObjectURL(blob);
    const l = document.createElement("a"); l.href = url; l.download = nome || "arquivo"; document.body.appendChild(l); l.click();
    setTimeout(() => { l.remove(); URL.revokeObjectURL(url); }, 60000);
  }

  /* ---------- DFC do projeto ---------- */
  function htmlDfc(d) {
    const f = S.dfc[S.sel];
    if (!f || f.carregando) return LOAD("Abrindo o DFC…");
    if (f.erro) return ERRO(f.erro, "dfc-novo");
    const M = f.meses || [];
    if (!M.length) return card("DFC do projeto " + selo(d, "dfc"), nota("O DFC aparece aqui quando a prestação de contas do mês for publicada."));
    const sel = S.dfcMes === "acum" ? null : (M.find((m) => m.mes === S.dfcMes) || M[M.length - 1]);
    const v = sel || Object.assign({ mes: "", repasse: f.recebido, repasses: [] }, f.acumulado);
    const iSel = sel ? M.indexOf(sel) : -1, maxR = Math.max(1, ...M.map((m) => Math.abs(m.repasse || m.resultado || 0)));
    const interno = S.eu && S.eu.tipo === "interno";
    const hero = `<section class="ppn-hero ppn-hero-dfc">
      <div class="ppn-hero-main"><small>${interno ? "Repasses aos sócios (acumulado)" : "Você já recebeu de repasse"}</small><b>${f.socioLigado ? brl(f.recebido) : "—"}</b>
        <span>${f.ultimoRepasse ? "último " + brl(f.ultimoRepasse.valor) + " (" + compTxt(f.ultimoRepasse.mes) + ")" : "nenhum repasse ainda"}</span></div>
      <div class="ppn-hero-k"><small>Meses publicados</small><b>${M.length}</b><span>${compTxt(M[0].mes)} a ${compTxt(M[M.length - 1].mes)}</span></div>
      <div class="ppn-hero-k"><small>Entradas acumuladas</small><b>${curto(f.acumulado.entrada)}</b></div>
      <div class="ppn-hero-k"><small>Saídas acumuladas</small><b>${curto(f.acumulado.saida)}</b></div>
      <div class="ppn-hero-k${f.acumulado.resultado < 0 ? " neg" : ""}"><small>Resultado acumulado</small><b>${curto(f.acumulado.resultado)}</b></div></section>`;
    const usaRep = f.socioLigado && M.some((m) => m.repasse > 0);
    const barras = card(usaRep ? "Repasse por mês" : "Resultado por mês", `<div class="ppn-dfc-barras">${M.map((m) => { const val = usaRep ? m.repasse : m.resultado;
        return `<button type="button" class="ppn-dfc-b${sel && m.mes === sel.mes ? " on" : ""}${val < 0 ? " neg" : ""}" data-ppn-dfc="${esc(m.mes)}" title="${esc(compTxt(m.mes))}: ${brl(val)}"><i style="height:${Math.max(2, Math.round(Math.abs(val) / maxR * 100))}%"></i><small>${esc(mesRot(m.mes))}</small></button>`; }).join("")}</div>
      ${nota("Clique no mês para ver o DFC dele.")}`);
    const linhas = (lista) => lista.map((g) => `<tr class="sub"><td>${esc(g.grupo)}</td><td class="is-right">${brl(g.valor)}</td></tr>`).join("");
    const nav = `<div class="ppn-dfc-nav"><button type="button" class="btn btn-outline" data-ppn="dfc-ant" ${iSel === 0 ? "disabled" : ""}>‹</button><b>${sel ? esc(compTxt(sel.mes)) : "Acumulado"}</b>
      <button type="button" class="btn btn-outline" data-ppn="dfc-prox" ${!sel || iSel === M.length - 1 ? "disabled" : ""}>›</button><button type="button" class="btn ${sel ? "btn-outline" : "btn-primary"}" data-ppn="dfc-acum">Acumulado</button></div>`;
    const tab = card("DFC " + (sel ? "de " + compTxt(sel.mes) : "acumulado") + " " + selo(d, "dfc"), `<div class="cc-scroll ppn-tab"><table class="cc-table is-confortavel ppn-dfc-t"><colgroup><col><col style="width:180px"></colgroup><tbody>
        <tr class="cab"><td>Entradas</td><td class="is-right">${brl(v.entrada)}</td></tr>${linhas(v.entradas || [])}
        <tr class="cab"><td>Saídas</td><td class="is-right">${brl(-Math.abs(v.saida))}</td></tr>${linhas(v.saidas || [])}
        <tr class="tot"><td>Resultado</td><td class="is-right ${v.resultado < 0 ? "ruim" : "bom"}">${brl(v.resultado)}</td></tr>
        ${sel && sel.saldoFinal != null ? `<tr class="sub"><td>Saldo da conta no fim do mês</td><td class="is-right">${brl(sel.saldoFinal)}</td></tr>` : ""}
        ${f.socioLigado ? `<tr class="tot"><td>${interno ? "Repasses" : sel ? "Seu repasse" : "Seus repasses"}</td><td class="is-right">${brl(sel ? sel.repasse : f.recebido)}</td></tr>` : ""}
      </tbody></table></div>
      ${sel && (sel.repasses || []).length ? nota(sel.repasses.map((r) => esc(r.nome) + (r.pct != null ? " (" + pctTxt(r.pct) + ")" : "") + " " + brl(r.valor)).join(" · ")) : ""}
      ${nota("Caixa e banco do Sienge, pela visão DFC da prestação de contas" + (sel ? " publicada em " + dataBr(sel.publicadoEm) + (sel.versao > 1 ? " (versão " + sel.versao + ")" : "") : "") + ". Mês fechado, como foi prestado.")}`, { dir: nav });
    return hero + `<div class="ppn-g2 ppn-g-12">${barras}${tab}</div>`;
  }

  /* ---------- Relatórios ---------- */
  const REL_CARTOES = [
    { tipo: "unidades", ic: "home", tit: "A receber por unidade", usa: "Para conferir lote a lote quanto já foi pago e quanto falta.", formatos: ["xlsx", "pdf"], cols: ["Unidade e empreendimento", "Cliente e CPF/CNPJ mascarados", "Data da compra e plano", "Valor, recebido e a receber", "Situação: em dia, atrasado, quitado ou disponível"] },
    { tipo: "mensal", ic: "calendar-days", tit: "A receber por mês", usa: "Quanto deve entrar em cada mês e qual é a parte de cada um.", formatos: ["xlsx", "pdf"], cols: ["Valor a receber em cada mês", "Vencido até hoje", "Divisão: carteira toda, terrenista, empreendedor ou um sócio", "Totais por ano"] },
    { tipo: "mapa", ic: "map", tit: "Mapa dos lotes", usa: "Como está cada quadra do empreendimento, de relance.", formatos: ["pdf"], cols: ["Quadras e lotes desenhados", "Cor por situação: em dia, inadimplente, quitado, disponível, reserva", "Totais no topo"] },
    // 15/12/2026: despesas pagas nos centros de custo da parceria (período até o fim do mês anterior).
    { tipo: "despesas", ic: "receipt", tit: "Despesas pagas", usa: "O que foi gasto na parceria num período, pagamento a pagamento.", formatos: ["xlsx", "pdf"], cols: ["Grupo da visão e plano financeiro", "Data, credor e nº da nota", "Valor pago, juros e acréscimos", "Data do pagamento"] }
  ];
  const DESP_AT = [["mes_anterior", "Mês passado"], ["ult3", "3 meses"], ["ano", "Ano"]];
  const DESP_AG = { mes_anterior: "Mês anterior", ult3: "Últimos 3 meses", ano: "Ano até o mês anterior" };
  const isoL = (x) => x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0");
  function despLimite() { const h = new Date(); return isoL(new Date(h.getFullYear(), h.getMonth(), 0)); }
  function despPeriodo(at) {
    const lim = despLimite(), a = Number(lim.slice(0, 4)), m = Number(lim.slice(5, 7));
    if (at === "ult3") return { de: isoL(new Date(a, m - 3, 1)), ate: lim };
    if (at === "ano") return { de: a + "-01-01", ate: lim };
    return { de: isoL(new Date(a, m - 1, 1)), ate: lim };
  }
  function despEst() {
    const R = relEst();
    if (!R.desp) { const p = despPeriodo("mes_anterior"); R.desp = { at: "mes_anterior", de: p.de, ate: p.ate, grupos: null, opc: null, agPer: "mes_anterior" }; }
    return R.desp;
  }
  async function despGrupos() {
    const D = despEst(), sel = S.sel;
    if (D.opc || D.lendo) return;
    D.lendo = true;
    try { D.opc = (await api("?acao=rel-grupos&parceria=" + encodeURIComponent(sel))).grupos || []; D.erro = ""; }
    catch (e) { D.erro = e.message; D.opc = []; }
    D.lendo = false;
    if (S.sel === sel && S.sec === "rel") pintar();
  }
  function htmlDesp() {
    const D = despEst(), lim = despLimite(), opc = D.opc || [];
    const marc = (id) => !D.grupos || D.grupos.indexOf(id) >= 0;
    return `<div class="ppn-rel-op"><span>Período</span><div class="ppn-seg">${DESP_AT.map(([k, n]) => `<button type="button" class="${D.at === k ? "on" : ""}" data-ppn-despat="${k}">${n}</button>`).join("")}</div></div>
      <div class="ppn-rel-2"><label class="ppn-campo"><span>De</span><input type="date" data-ppn-despde="1" value="${esc(D.de)}" max="${lim}"></label><label class="ppn-campo"><span>Até</span><input type="date" data-ppn-despate="1" value="${esc(D.ate)}" max="${lim}"></label></div>
      <small class="ppn-dica">O mês corrente ainda está em apuração: o período vai no máximo até ${dataBr(lim)}.</small>
      <div class="ppn-chips">${opc.length ? opc.map((g) => `<button type="button" class="ppn-chip${marc(g.id) ? " on" : ""}" data-ppn-despg="${esc(g.id)}">${esc(String(g.nome).replace(/^\d+(\.\d+)*\s*/, ""))}</button>`).join("") : `<small class="ppn-dica">${D.erro ? esc(D.erro) : "Carregando os grupos…"}</small>`}</div>`;
  }
  const FMT_NOME = { xlsx: "Excel", pdf: "PDF" };
  function relEst() {
    if (!S.rel[S.sel]) S.rel[S.sel] = { fmt: {}, painel: {}, msg: {}, ocupado: {}, visao: "", previa: null, previaChave: "", previaErro: "", agendas: null, lendoAg: false, emps: null, para: "", dia: 5 };
    return S.rel[S.sel];
  }
  const relEmps = () => { const R = relEst(); return R.emps ? R.emps : filtroDe(S.sel); };
  const empsQs = () => { const f = relEmps(); return f.length ? "&emps=" + f.map(encodeURIComponent).join(",") : ""; };
  function relPedido(tipo) {
    const R = relEst(), c = REL_CARTOES.find((x) => x.tipo === tipo);
    const formato = R.fmt[tipo] && c.formatos.indexOf(R.fmt[tipo]) >= 0 ? R.fmt[tipo] : c.formatos[0];
    const out = { parceria: S.sel, tipo, formato, visao: tipo === "mensal" ? R.visao : "", emps: relEmps() };
    if (tipo === "despesas") { const D = despEst(); Object.assign(out, { de: D.de, ate: D.ate, periodo: "", grupos: D.grupos || [] }); }
    return out;
  }
  function htmlRelPrevia(R) {
    if (R.previaErro) return `<div class="ppn-erro"><span>${esc(R.previaErro)}</span></div>`;
    if (!R.previa) return `<p class="ppn-nota">Carregando a prévia…</p>`;
    const m = R.previa.mensal || { meses: [], visao: {} }, vs = R.previa.visoes || [];
    const sel = vs.length > 1 ? `<label class="ppn-campo"><span>Divisão</span><select data-ppn-visao="1">${vs.map((v) => `<option value="${esc(v.id)}" ${v.id === m.visao.id ? "selected" : ""}>${esc(v.nome)} · ${pctTxt(v.pct)}</option>`).join("")}</select></label>` : "";
    const meses = (m.meses || []).slice(0, 12);
    return `${sel}<div class="ppn-kpis ppn-k3 ppn-kp-mini">${kpi("Vencido", curto(m.vencido), "", "ruim")}${kpi("A vencer", curto(m.total))}${kpi("Próx. 12 meses", curto(meses.reduce((t, x) => t + x.valor, 0)))}</div>
      <details class="ppn-rel-ver"><summary>Ver prévia mês a mês</summary>${tabela(["", "130px"], [["Mês"], [esc(m.visao.nome || "Valor"), "is-right"]], meses.map((x) => `<tr><td>${esc(compTxt(x.mes))}</td><td class="is-right">${brl(x.valor)}</td></tr>`).join(""))}</details>
      ${m.completo === false && m.faltam && m.faltam.length ? nota("Fluxo completo de " + esc(m.faltam.join(", ")) + " ainda não carregado.") : ""}`;
  }
  function htmlRel(d) {
    const R = relEst(), todosE = d.empreendimentos || [], escE = relEmps().filter((x) => todosE.some((e) => String(e.id) === x));
    const meuEmail = (S.eu && S.eu.email) || "";
    const empsH = todosE.length > 1 ? card("Empreendimentos dos relatórios", `<div class="ppn-chips"><button type="button" class="ppn-chip${escE.length ? "" : " on"}" data-ppn-relemp="*">Todos juntos</button>${todosE.map((e) => `<button type="button" class="ppn-chip${escE.indexOf(String(e.id)) >= 0 ? " on" : ""}" data-ppn-relemp="${esc(e.id)}" title="${esc(e.nome)}">${esc(nomeCurto(e.nome))}</button>`).join("")}</div>`, { dir: `<small class="ppn-dica">${escE.length ? int(escE.length) + " de " + int(todosE.length) : "todos juntos"}</small>` }) : "";
    const cartoes = REL_CARTOES.map((c) => {
      const t = c.tipo, pn = R.painel[t] || "", fmt = relPedido(t).formato, oc = R.ocupado[t] || "";
      const fmts = `<div class="ppn-rel-op"><span>Formato</span>${c.formatos.length > 1 ? `<div class="ppn-seg">${c.formatos.map((f) => `<button type="button" class="${f === fmt ? "on" : ""}" data-ppn-fmt="${t}:${f}">${FMT_NOME[f]}</button>`).join("")}</div>` : `<b>${FMT_NOME[c.formatos[0]]}</b>`}</div>`;
      const painel = pn === "email" ? `<div class="ppn-rel-pn"><label class="ppn-campo"><span>Enviar para</span><input type="email" id="ppn-rel-para-${t}" value="${esc(R.para || meuEmail)}" placeholder="até 5 e-mails, separados por vírgula" autocomplete="off"></label>
          <button type="button" class="btn btn-primary" data-ppn-relok="email:${t}" ${oc ? "disabled" : ""}>${oc === "email" ? "Enviando…" : "Enviar por e-mail"}</button></div>`
        : pn === "agendar" ? `<div class="ppn-rel-pn"><div class="ppn-rel-2"><label class="ppn-campo"><span>Todo dia</span><select id="ppn-rel-dia-${t}">${Array.from({ length: 28 }, (_, i) => `<option value="${i + 1}" ${i + 1 === (R.dia || 5) ? "selected" : ""}>${i + 1}</option>`).join("")}</select></label>
          <label class="ppn-campo"><span>Para</span><input type="email" id="ppn-rel-ag-${t}" value="${esc(R.para || meuEmail)}" placeholder="e-mail" autocomplete="off"></label></div>
          <button type="button" class="btn btn-primary" data-ppn-relok="agendar:${t}" ${oc ? "disabled" : ""}>${oc === "agendar" ? "Agendando…" : "Agendar envio mensal"}</button>
          ${t === "despesas" ? `<label class="ppn-campo"><span>Período de cada envio</span><select id="ppn-desp-agper">${Object.keys(DESP_AG).map((k) => `<option value="${k}" ${despEst().agPer === k ? "selected" : ""}>${DESP_AG[k]}</option>`).join("")}</select></label>` : ""}
          <small class="ppn-dica">O arquivo sai por e-mail às 7h30 do dia escolhido, ${t === "despesas" ? "sempre até o fim do mês anterior, com os grupos marcados" : "com a posição do dia"}.</small></div>` : "";
      const msg = R.msg[t] ? `<p class="ppn-rel-msg${R.msg[t].erro ? " erro" : ""}">${esc(R.msg[t].txt)}</p>` : "";
      return `<section class="ppn-card ppn-rel" data-ppn-relcard="${t}">
        <div class="ppn-rel-cab"><span class="ppn-rel-ic"><i data-lucide="${c.ic}"></i></span><div><h3>${esc(c.tit)}</h3><small>${esc(c.usa)}</small></div></div>
        <ul class="ppn-rel-cols">${c.cols.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
        ${t === "mensal" ? `<div class="ppn-rel-previa">${htmlRelPrevia(R)}</div>` : ""}
        ${t === "despesas" ? `<div class="ppn-rel-previa">${htmlDesp()}</div>` : ""}
        <div class="ppn-rel-pe">${fmts}${msg}
        <button type="button" class="btn btn-primary ppn-rel-baixar" data-ppn-relacao="baixar:${t}" ${oc ? "disabled" : ""}>${oc === "baixar" ? "Gerando o arquivo…" : "Baixar " + FMT_NOME[fmt]}</button>
        <div class="ppn-rel-mais"><button type="button" class="btn btn-outline${pn === "email" ? " on" : ""}" data-ppn-relacao="email:${t}">E-mail</button><button type="button" class="btn btn-outline${pn === "agendar" ? " on" : ""}" data-ppn-relacao="agendar:${t}">Agendar</button></div>
        ${painel}</div></section>`;
    }).join("");
    const ags = R.agendas;
    const agH = card(ags === null ? "Envios agendados" : ags.length ? `${ags.length} envio${ags.length > 1 ? "s" : ""} agendado${ags.length > 1 ? "s" : ""}` : "Nenhum envio agendado",
      ags === null ? `<p class="ppn-nota">Carregando…</p>` : !ags.length ? nota("Use “Agendar” num relatório para receber todo mês por e-mail.")
        : tabela(["", "90px", "110px", "", "120px", "90px"], [["Relatório"], ["Formato"], ["Quando"], ["Para"], ["Último envio"], [""]],
          ags.map((a) => { const c2 = REL_CARTOES.find((x) => x.tipo === a.tipo) || { tit: a.tipo };
            return `<tr><td title="${esc(c2.tit)}">${esc(c2.tit)}${a.visaoNome ? " · " + esc(a.visaoNome) : ""}${a.periodoNome ? " · " + esc(a.periodoNome) : ""}${a.emps && a.emps.length ? ` <small>(${a.emps.length} empreend.)</small>` : ""}</td><td>${FMT_NOME[a.formato] || ""}</td><td>todo dia ${esc(a.dia)}</td>
              <td title="${esc((a.para || []).join(", "))}">${esc((a.para || []).join(", "))}</td><td>${a.ultimo ? dataBr(a.ultimo) : "—"}${a.erro ? ` <span class="ruim" title="${esc(a.erro)}">erro</span>` : ""}</td>
              <td class="is-center"><button type="button" class="ppn-mini" data-ppn-reldel="${esc(a.id)}">Excluir</button></td></tr>`; }).join(""))
      + (R.msg.agendas ? `<p class="ppn-rel-msg${R.msg.agendas.erro ? " erro" : ""}">${esc(R.msg.agendas.txt)}</p>` : ""));
    return (selo(d, "rel") ? `<p>${selo(d, "rel")}</p>` : "") + empsH + `<div class="ppn-g3">${cartoes}</div>` + agH
      + nota("A receber: valores brutos (valor de face, sem correção e sem descontos), pela posição do Integra; clientes e documentos saem mascarados. Despesas: pela data do pagamento, valor líquido + impostos retidos.");
  }
  function relMsg(tipo, txt, erro) { relEst().msg[tipo] = txt ? { txt, erro: !!erro } : null; }
  async function relPrevia() {
    const R = relEst(), sel = S.sel, chave = sel + "|" + R.visao + "|" + relEmps().join(",");
    if (R.previaChave === chave) return;
    R.previaChave = chave; R.previa = null; R.previaErro = "";
    try {
      const o = await api("?acao=rel-previa&parceria=" + encodeURIComponent(sel) + "&visao=" + encodeURIComponent(R.visao || "") + empsQs());
      if (R.previaChave !== chave) return;
      R.previa = o; if (!R.visao && o.mensal && o.mensal.visao) R.visao = o.mensal.visao.id;
    } catch (e) { R.previaErro = e.message; R.previaChave = ""; }
    if (S.sel === sel && S.sec === "rel") pintar();
  }
  async function relAgendas() {
    const R = relEst(), sel = S.sel;
    if (R.agendas !== null || R.lendoAg) return;
    R.lendoAg = true;
    try { R.agendas = (await api("?acao=rel-agendas&parceria=" + encodeURIComponent(sel))).agendas || []; }
    catch (e) { R.agendas = []; relMsg("agendas", e.message, true); }
    R.lendoAg = false;
    if (S.sel === sel && S.sec === "rel") pintar();
  }
  async function relBaixar(tipo) {
    const R = relEst(), p = relPedido(tipo);
    R.ocupado[tipo] = "baixar"; relMsg(tipo, "Gerando o arquivo…"); pintar();
    try {
      const extra = p.tipo === "despesas" ? "&de=" + encodeURIComponent(p.de) + "&ate=" + encodeURIComponent(p.ate) + (p.grupos.length ? "&grupos=" + p.grupos.map(encodeURIComponent).join(",") : "") : "";
      const o = await api("?acao=rel&parceria=" + encodeURIComponent(p.parceria) + "&tipo=" + p.tipo + "&formato=" + p.formato + "&visao=" + encodeURIComponent(p.visao || "") + empsQs() + extra);
      salvar(o.nome, b64Blob(o.b64, o.mime || o.tipo));
      relMsg(tipo, "Arquivo baixado: " + (o.nome || ""));
    } catch (e) { relMsg(tipo, e.message, true); }
    R.ocupado[tipo] = ""; pintar();
  }
  async function relConfirmar(acao, tipo) {
    const R = relEst(), raiz = S.root;
    const campo = raiz.querySelector(acao === "email" ? "#ppn-rel-para-" + tipo : "#ppn-rel-ag-" + tipo);
    const para = String((campo && campo.value) || "").split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
    if (!para.length || para.length > 5 || !para.every((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x))) { relMsg(tipo, "Informe de 1 a 5 e-mails válidos.", true); pintar(); return; }
    R.para = para.join(", ");
    const corpo = Object.assign(relPedido(tipo), { para });
    if (acao === "agendar") { const ds = raiz.querySelector("#ppn-rel-dia-" + tipo); corpo.dia = Number(ds && ds.value) || 5; R.dia = corpo.dia; }
    if (acao === "agendar" && tipo === "despesas") { const ap = raiz.querySelector("#ppn-desp-agper"); corpo.periodo = (ap && ap.value) || "mes_anterior"; despEst().agPer = corpo.periodo; }
    R.ocupado[tipo] = acao; relMsg(tipo, ""); pintar();
    try {
      if (acao === "email") { await api("?acao=rel-enviar", corpo); relMsg(tipo, "Enviado para " + para.join(", ") + "."); }
      else { const o = await api("?acao=rel-agendar", corpo); R.agendas = (R.agendas || []).concat(o.agenda ? [o.agenda] : []); relMsg(tipo, "Agendado: todo dia " + corpo.dia + " para " + para.join(", ") + "."); }
      R.painel[tipo] = "";
    } catch (e) { relMsg(tipo, e.message, true); }
    R.ocupado[tipo] = ""; pintar();
  }
  async function relExcluir(id) {
    if (!window.confirm("Excluir este envio agendado?")) return;
    const R = relEst();
    try { await api("?acao=rel-agenda-excluir", { id, parceria: S.sel }); R.agendas = (R.agendas || []).filter((a) => a.id !== id); relMsg("agendas", ""); }
    catch (e) { relMsg("agendas", e.message, true); }
    pintar();
  }

  /* ---------- filtro de empreendimentos ---------- */
  function htmlFiltro(d) {
    const todos = d.empreendimentos || [];
    if (todos.length < 3) return "";
    const aplicado = d.filtro && d.filtro.length ? d.filtro.map(String) : [];
    const r = S.filtroRasc || aplicado;
    const resumo = !aplicado.length ? "Todos (" + todos.length + ")" : aplicado.length + " de " + todos.length;
    return `<div class="ppn-filtro${S.filtroAberto ? " on" : ""}">
      <button type="button" class="ppn-filtro-cab" data-ppn="filtro"><i data-lucide="building-2"></i> Empreendimentos: <b>${esc(resumo)}</b> <span>${S.filtroAberto ? "▴" : "▾"}</span></button>
      ${S.filtroAberto ? `<div class="ppn-filtro-corpo"><div class="ppn-chips"><button type="button" class="ppn-chip${r.length ? "" : " on"}" data-ppn-fe="">Todos</button>
        ${todos.map((e) => `<button type="button" class="ppn-chip${r.indexOf(String(e.id)) >= 0 ? " on" : ""}" data-ppn-fe="${esc(e.id)}" title="${esc(e.nome)}">${esc(nomeCurto(e.nome))}</button>`).join("")}</div>
        <button type="button" class="btn btn-primary" data-ppn="filtro-ok" ${S.filtroRasc ? "" : "disabled"}>${S.filtroRasc ? (S.filtroRasc.length ? "Aplicar (" + S.filtroRasc.length + ")" : "Aplicar (todos)") : "Aplicar"}</button></div>` : ""}</div>`;
  }

  /* ---------- tela ---------- */
  function corpoSecao(d) {
    switch (S.sec) {
      case "vendas": return htmlVendas(d);
      case "perfil": return htmlPerfil(d);
      case "estoque": return htmlEstoque(d);
      case "receb": return htmlReceb(d);
      case "carteira": return htmlCarteira(d);
      case "obras": return htmlObras(d);
      case "mkt": return htmlVerba(d);
      case "dfc": return htmlDfc(d);
      case "rel": return htmlRel(d);
      default: return htmlGeral(d);
    }
  }
  function pintar() {
    const root = S.root;
    if (!root || !document.body.contains(root)) return;
    S.graficos.forEach((g) => { try { g.destroy(); } catch (e) {} });
    S.graficos = [];
    let html = "";
    const atual = S.dados[S.sel] || {}, d = atual.d;
    if (!S.sel) html = `<div class="ppn-erro"><span>Escolha uma parceria.</span></div>`;
    else if (S.euErro && !S.eu) html = ERRO(S.euErro, "eu-novo");
    else if (!d && atual.erro) html = ERRO(atual.erro, "resumo-novo");
    else if (!d) html = LOAD("Montando o painel da parceria… pode levar até 1 minuto na primeira vez.");
    else {
      const ss = secoes(d);
      if (!ss.some((s) => s.id === S.sec)) S.sec = "geral";
      const nf = d.filtro && d.filtro.length ? ` · ${d.filtro.length} de ${(d.empreendimentos || []).length} empreendimentos` : "";
      const barra = `<div class="ppn-barra">
        <span class="ppn-pos"><i data-lucide="clock"></i> ${d.posicaoEm ? "Posição de " + dataBr(d.posicaoEm) : "Posição do dia"}${nf}</span>
        ${htmlFiltro(d)}
        <span class="ppn-barra-dir">
          ${podeSimular() ? `<label class="ppn-sim${S.simular ? " on" : ""}" title="Esconde os tópicos desligados na visibilidade desta parceria"><input type="checkbox" data-ppn-sim="1" ${S.simular ? "checked" : ""}> Ver como o parceiro vê</label>` : ""}
          <button type="button" class="btn btn-outline" data-ppn="atualizar" ${atual.carregando ? "disabled" : ""}><i data-lucide="refresh-cw"></i> ${atual.carregando ? "Atualizando…" : "Atualizar"}</button>
        </span></div>`;
      const abas = `<div class="ml-tabs ppn-tabs" role="tablist">${ss.map((s) => `<button type="button" class="ml-tab${s.id === S.sec ? " is-active" : ""}" data-ppn-sec="${s.id}"><i data-lucide="${s.ic}"></i> ${esc(s.tit)}${s.ocTodos && !S.simular ? ` <span class="ppn-oc-dot" title="Oculto para o parceiro"></span>` : ""}</button>`).join("")}</div>`;
      html = barra + (S.simular ? `<div class="ppn-sim-aviso"><i data-lucide="eye"></i> Você está vendo como o parceiro vê: tópicos desligados na visibilidade não aparecem.</div>` : "")
        + abas + (atual.erro ? `<div class="ppn-erro"><span>${esc(atual.erro)}</span></div>` : "") + `<div class="ppn-corpo">${corpoSecao(d)}</div>`;
    }
    root.innerHTML = `<div class="ppn">${html}</div>`;
    if (window.lucide && typeof window.lucide.createIcons === "function") { try { window.lucide.createIcons(); } catch (e) {} }
    if (d) {
      if (S.sec === "vendas") graficoVendas(d);
      if (S.sec === "geral") graficosGeral(d);
      if (S.sec === "receb") { grafico12(d); graficosGeral(d); }
      if (S.sec === "rel") { if (relEst().agendas === null) relAgendas(); relPrevia(); despGrupos(); }
      if ((S.sec === "dfc" || S.sec === "geral" || S.sec === "receb") && !S.dfc[S.sel]) carregarDfc();
    }
  }
  function grafico12(d) {
    const cv = S.root && S.root.querySelector("#ppn-g-12");
    if (!cv || typeof window.Chart !== "function") return;
    const m = d.recebiveis.proximos12 || (d.recebiveis.meses || []).slice(0, 12);
    const fmt = (v) => (!v ? "0" : Math.abs(v) >= 1e6 ? (v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mi" : Math.round(v / 1e3) + " mil");
    S.graficos.push(new window.Chart(cv.getContext("2d"), {
      type: "bar",
      data: { labels: m.map((x) => mesRot(x.mes)), datasets: [{ label: "Valor bruto", data: m.map((x) => x.valor), backgroundColor: "#1b8253", borderRadius: 4, maxBarThickness: 34 }] },
      options: { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => brl(c.raw) } } },
        scales: { x: { grid: { display: false }, ticks: { font: { size: 11 } } }, y: { beginAtZero: true, ticks: { font: { size: 10 }, callback: fmt } } } }
    }));
  }

  /* ---------- cliques ---------- */
  function trocarLote(bt) {
    const v = bt.getAttribute("data-ppn-lote");
    S.espLote = S.espLote === v ? "" : v;
    const d = (S.dados[S.sel] || {}).d, box = S.root.querySelector("#ppn-lt-box");
    if (!d || !box) { pintar(); return; }
    box.innerHTML = htmlLoteDet(loteSel(d.estoque));
    S.root.querySelectorAll(".ppn-u.sel").forEach((u) => u.classList.remove("sel"));
    if (S.espLote) bt.classList.add("sel");
    if (window.lucide && typeof window.lucide.createIcons === "function") { try { window.lucide.createIcons(); } catch (e) {} }
  }
  function aoClicar(ev) {
    const alvo = ev.target.closest("button, [data-ppn-sec]");
    if (!alvo || !S.root.contains(alvo)) return;
    const a = (n) => alvo.getAttribute(n);
    const d = (S.dados[S.sel] || {}).d;
    if (a("data-ppn-sec") != null) { S.sec = a("data-ppn-sec"); pintar(); return; }
    if (a("data-ppn-lote") != null) { trocarLote(alvo); return; }
    if (a("data-ppn-esp") != null) { S.espEmp = a("data-ppn-esp"); S.espLote = ""; pintar(); return; }
    if (a("data-ppn-esp-ir") != null) { S.espEmp = a("data-ppn-esp-ir"); S.espLote = ""; S.sec = "estoque"; pintar(); return; }
    if (a("data-ppn-pfper") != null) { S.perfilPer = a("data-ppn-pfper"); pintar(); return; }
    if (a("data-ppn-obra") != null) { S.obraSel = a("data-ppn-obra"); pintar(); return; }
    if (a("data-ppn-verba") != null) { S.verba = a("data-ppn-verba"); S.plAberto = ""; pintar(); return; }
    if (a("data-ppn-pl") != null) { S.plAberto = S.plAberto === a("data-ppn-pl") ? "" : a("data-ppn-pl"); pintar(); return; }
    if (a("data-ppn-nota") != null) { baixarNota(alvo); return; }
    if (a("data-ppn-dfc") != null) { S.dfcMes = a("data-ppn-dfc"); pintar(); return; }
    if (a("data-ppn-fe") != null && d) {
      const id = a("data-ppn-fe"), todos = (d.empreendimentos || []).map((e) => String(e.id));
      const aplicado = d.filtro && d.filtro.length ? d.filtro.map(String) : [];
      let r = (S.filtroRasc || aplicado).slice();
      if (!id) r = []; else if (r.indexOf(id) >= 0) r = r.filter((x) => x !== id); else r.push(id);
      if (r.length === todos.length) r = [];
      const mesmo = r.length === aplicado.length && r.every((x) => aplicado.indexOf(x) >= 0);
      S.filtroRasc = mesmo ? null : r; pintar(); return;
    }
    if (a("data-ppn-despat") != null) { const D = despEst(); D.at = a("data-ppn-despat"); Object.assign(D, despPeriodo(D.at)); pintar(); return; }
    if (a("data-ppn-despg") != null) {
      const D = despEst(), id = a("data-ppn-despg"), todos = (D.opc || []).map((g) => g.id);
      const atual = D.grupos ? D.grupos.slice() : todos.slice();
      const i = atual.indexOf(id); if (i >= 0) atual.splice(i, 1); else atual.push(id);
      D.grupos = !atual.length || atual.length >= todos.length ? null : atual;
      pintar(); return;
    }
    if (a("data-ppn-fmt") != null) { const [t, f] = a("data-ppn-fmt").split(":"); relEst().fmt[t] = f; pintar(); return; }
    if (a("data-ppn-relacao") != null) {
      const [ac, t] = a("data-ppn-relacao").split(":"), R = relEst();
      if (ac === "baixar") relBaixar(t);
      else { R.painel[t] = R.painel[t] === ac ? "" : ac; relMsg(t, ""); pintar(); }
      return;
    }
    if (a("data-ppn-relok") != null) { const [ac, t] = a("data-ppn-relok").split(":"); relConfirmar(ac, t); return; }
    if (a("data-ppn-reldel") != null) { relExcluir(a("data-ppn-reldel")); return; }
    if (a("data-ppn-relemp") != null && d) {
      const R = relEst(), v = a("data-ppn-relemp"), atual = relEmps().slice();
      if (v === "*") R.emps = [];
      else { const i = atual.indexOf(v); if (i >= 0) atual.splice(i, 1); else atual.push(v); R.emps = atual.sort(); }
      if (R.emps.length >= (d.empreendimentos || []).length) R.emps = [];
      pintar(); return;
    }
    const acao = a("data-ppn");
    if (!acao) return;
    if (acao === "atualizar" || acao === "resumo-novo") carregarResumo(true);
    else if (acao === "eu-novo") { carregarEu(); carregarResumo(false); }
    else if (acao === "dfc-novo") carregarDfc();
    else if (acao === "filtro") { S.filtroAberto = !S.filtroAberto; if (!S.filtroAberto) S.filtroRasc = null; pintar(); }
    else if (acao === "filtro-ok") {
      const r = S.filtroRasc || [];
      S.filtro[S.sel] = r;
      try { localStorage.setItem(CHAVE_FILTRO(S.sel), JSON.stringify(r)); } catch (e) {}
      S.filtroRasc = null; S.filtroAberto = false; S.espEmp = ""; S.espLote = ""; S.rel[S.sel] = null;
      carregarResumo(false);
    } else if (acao === "dfc-acum") { S.dfcMes = "acum"; pintar(); }
    else if (acao === "dfc-ant" || acao === "dfc-prox") {
      const M = ((S.dfc[S.sel] || {}).meses) || [];
      let i = S.dfcMes === "acum" ? M.length : M.findIndex((m) => m.mes === S.dfcMes);
      if (i < 0) i = M.length - 1;
      i += acao === "dfc-ant" ? -1 : 1;
      if (M[i]) { S.dfcMes = M[i].mes; pintar(); }
    }
  }
  function aoMudar(ev) {
    const t = ev.target;
    if (t.hasAttribute("data-ppn-sim")) { S.simular = !!t.checked; pintar(); return; }
    if (t.hasAttribute("data-ppn-visao")) { relEst().visao = t.value; relPrevia(); }
    if (t.hasAttribute("data-ppn-despde") || t.hasAttribute("data-ppn-despate")) {
      const D = despEst(), lim = despLimite(), raiz = S.root;
      const de = raiz.querySelector("[data-ppn-despde]"), ate = raiz.querySelector("[data-ppn-despate]");
      let fa = (ate && ate.value) || lim, fd = (de && de.value) || "";
      if (fa > lim) fa = lim;
      if (!fd || fd > fa) fd = fa.slice(0, 8) + "01";
      D.de = fd; D.ate = fa; D.at = ""; pintar();
    }
  }

  /** Desenha o painel da parceria em rootEl (chamado pelo Portal do parceiro a cada render). */
  function render(rootEl, parceriaId) {
    if (!rootEl) return;
    S.root = rootEl;
    rootEl.onclick = aoClicar;
    rootEl.onchange = aoMudar;
    const id = String(parceriaId || "");
    if (id !== S.sel) {
      S.sel = id; S.filtroRasc = null; S.filtroAberto = false; S.espEmp = ""; S.espLote = ""; S.obraSel = ""; S.plAberto = ""; S.dfcMes = ""; S.mesSel = null;
    }
    if (!S.eu && !S.euCarregando && !S.euErro) carregarEu();
    pintar();
    if (S.sel && !(S.dados[S.sel] || {}).d && !(S.dados[S.sel] || {}).carregando && !(S.dados[S.sel] || {}).erro) carregarResumo(false);
  }

  window.PortalPainelApp = { render, _S: S };
})();
