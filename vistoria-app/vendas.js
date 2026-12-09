/*
 * Integra no celular › Vendas: versão de bolso do Dashboard Comercial.
 * - A conta é a mesma do computador: usa o ComercialApp (js/comercial/comercial.js) para ler o batimento,
 *   buscar no Sienge e agregar (aggregate). Aqui só muda a tela (uma coluna, cartões e um gráfico).
 * - Sienge pelo /api/sienge-proxy com o token do login Microsoft (X-Integra-Token); a senha fica na Vercel.
 */
(function () {
  "use strict";

  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const est = { carregando: false, carregado: false, erro: "", ano: 0, meses: [], grafico: null, atualizadoEm: null, raiz: null,
    busca: "", ordem: { campo: "saldo", desc: true } };

  // Sienge sem o sienge-api.js inteiro (ele é do computador): GET no proxy com o token e nova tentativa em 429/5xx.
  if (typeof window.siengeFetchWithRetry !== "function") {
    window.siengeFetchWithRetry = async function (endpoint, tentativas) {
      const max = tentativas || 4;
      let ultimo;
      for (let i = 0; i < max; i++) {
        const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
        const r = await fetch("/api/sienge-proxy" + endpoint, {
          headers: Object.assign({ Accept: "application/json" }, token ? { "X-Integra-Token": token } : {})
        });
        if (r.ok) {
          const t = await r.text();
          return t && t.trim() ? JSON.parse(t) : {};
        }
        ultimo = new Error("Sienge respondeu " + r.status);
        ultimo.status = r.status;
        if (!(r.status === 429 || r.status >= 500) || i === max - 1) break;
        await new Promise((ok) => setTimeout(ok, 1500 * (i + 1)));
      }
      throw ultimo;
    };
  }

  const C = () => window.ComercialApp;
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const int = (n) => Math.round(Number(n) || 0).toLocaleString("pt-BR");

  // inverter: para distratos, subir é ruim (vermelho).
  function variacao(atual, anterior, inverter) {
    const dif = atual - anterior;
    const pct = anterior > 0 ? ((dif / anterior) * 100).toFixed(1).replace(".", ",") : (dif > 0 ? "100,0" : "0,0");
    const bom = inverter ? dif < 0 : dif > 0;
    const cls = dif === 0 ? "neutro" : bom ? "sobe" : "desce";
    return `<span class="var ${cls}">${dif > 0 ? "+" : ""}${pct}%</span> vs ano ant. (${int(anterior)})`;
  }

  // Mesmo caminho do ComercialApp.fetchData, sem mexer na tela do computador.
  async function buscar(forcar) {
    const A = C();
    const { yNow, mNow } = A.todayParts();
    if (!est.ano) est.ano = yNow;
    if (!est.meses.length) est.meses = [mNow];
    A.state.year = est.ano;
    A.state.months = A.normalizeMonths(est.ano, est.meses);
    if (!forcar && est.carregado && A.hasCachedPeriod()) return;
    let linhas = [];
    try { linhas = await A.lerBatimento(); } catch (e) { linhas = []; }
    if (linhas.length) {
      A.state.rawMonths = linhas;
      const hoje = A.hojeIso();
      A.mesclarDia(hoje, await A.buscarDia(hoje));
    } else {
      // Sem batimento no banco: busca os meses no Sienge, como o computador faz.
      const { year, maxMonth } = A.currentPeriod();
      const tem = new Set((forcar ? [] : A.state.rawMonths || []).map((r) => r.year + "-" + r.month));
      const faltam = [];
      for (let y = year - 1; y <= year; y++) {
        const ult = y === year ? maxMonth : 12;
        for (let m = 1; m <= ult; m++) if (!tem.has(y + "-" + m)) faltam.push({ year: y, month: m });
      }
      const novos = [];
      // 3 meses por vez para não estourar o limite do Sienge no celular.
      for (let i = 0; i < faltam.length; i += 3) {
        const lote = await Promise.all(faltam.slice(i, i + 3).map(async (m) => {
          const ini = `${m.year}-${String(m.month).padStart(2, "0")}-01`;
          const fim = `${m.year}-${String(m.month).padStart(2, "0")}-${String(new Date(m.year, m.month, 0).getDate()).padStart(2, "0")}`;
          const [a, c, q, d] = await Promise.all([
            A.paginasSienge(`/sales-contracts?situation=2&initialIssueDate=${ini}&finalIssueDate=${fim}`),
            A.paginasSienge(`/sales-contracts?situation=3&initialIssueDate=${ini}&finalIssueDate=${fim}`),
            A.paginasSienge(`/sales-contracts?situation=4&initialIssueDate=${ini}&finalIssueDate=${fim}`),
            A.paginasSienge(`/sales-contracts?situation=3&initialCancelDate=${ini}&finalCancelDate=${fim}`)
          ]);
          const vistos = new Set();
          const vendas = a.concat(c).concat(q).filter((x) => {
            const id = String(x && x.id != null ? x.id : "");
            if (!id || vistos.has(id)) return false;
            vistos.add(id);
            return true;
          });
          return { year: m.year, month: m.month, vendas, distratos: d };
        }));
        novos.push(...lote);
        progresso(Math.round(((i + lote.length) / faltam.length) * 100));
      }
      const mapa = new Map((forcar ? [] : A.state.rawMonths || []).map((r) => [r.year + "-" + r.month, r]));
      novos.forEach((r) => mapa.set(r.year + "-" + r.month, r));
      A.state.rawMonths = [...mapa.values()].sort((x, y) => x.year - y.year || x.month - y.month);
    }
    est.carregado = true;
    est.atualizadoEm = new Date();
  }

  function progresso(pct) {
    const el = est.raiz && est.raiz.querySelector(".vd-prog b");
    if (el) el.style.width = Math.max(4, pct) + "%";
  }

  function filtrosHtml() {
    const A = C();
    const { yNow } = A.todayParts();
    const anos = [];
    for (let y = yNow; y >= yNow - 3; y--) anos.push(`<option value="${y}" ${y === est.ano ? "selected" : ""}>${y}</option>`);
    const permitidos = new Set(A.availableMonths(est.ano));
    const sel = new Set(est.meses);
    const meses = MESES.map((n, i) => {
      const m = i + 1;
      const ok = permitidos.has(m);
      return `<button type="button" class="vd-mes${sel.has(m) ? " on" : ""}" data-mes="${m}" ${ok ? "" : "disabled"}>${n}</button>`;
    }).join("");
    return `<div class="vd-filtros">
      <select id="vd-ano">${anos.join("")}</select>
      <button type="button" class="vd-link" id="vd-todos">Ano todo</button>
      <button type="button" class="vd-link" id="vd-atual">Mês atual</button>
    </div>
    <div class="vd-meses">${meses}</div>
    <div class="vd-busca"><input type="search" id="vd-busca" list="vd-busca-ops" placeholder="Buscar empresa, cidade ou empreendimento" value="${esc(est.busca)}" autocomplete="off">${est.busca ? `<button type="button" id="vd-busca-limpar" aria-label="Limpar busca">✕</button>` : ""}</div>`;
  }

  /** Sugestões da busca: cidades, empresas e empreendimentos dos contratos lidos. */
  function opcoesBusca(A) {
    const set = new Set();
    try {
      const o = A.opcoesFiltros();
      o.cidades.forEach((c) => set.add(c));
      o.empresas.forEach((e) => set.add(String(e[1] || "")));
      (A.state.rawMonths || []).forEach((r) => (r.vendas || []).concat(r.distratos || []).forEach((c) => set.add(A.resolveEnterprise(c).name)));
    } catch (e) {}
    return [...set].filter(Boolean).sort((a, b) => a.localeCompare(b, "pt-BR")).map((t) => `<option value="${esc(t)}">`).join("");
  }

  function pintar() {
    const raiz = est.raiz;
    if (!raiz) return;
    const A = C();
    if (!A) {
      raiz.innerHTML = `<div class="aviso"><b>Dashboard indisponível</b>Não consegui carregar o módulo de vendas. Atualize o app.</div>`;
      return;
    }
    if (!est.carregado) {
      raiz.innerHTML = est.erro
        ? `<div class="aviso"><b>Não foi possível carregar as vendas</b>${esc(est.erro)}<br><br><button type="button" class="btn" id="vd-tentar">Tentar de novo</button></div>`
        : `<div class="carregando"><div class="giro"></div>Buscando vendas e distratos…<div class="vd-prog"><b></b></div><small>Na primeira vez pode levar até um minuto.</small></div>`;
      const t = raiz.querySelector("#vd-tentar");
      if (t) t.onclick = () => abrir(raiz, true);
      return;
    }
    A.state.year = est.ano;
    A.state.months = A.normalizeMonths(est.ano, est.meses);
    est.meses = A.state.months;
    A.state.fTexto = est.busca;
    const g = A.aggregate();
    const periodo = A.periodLabel(g.months) + "/" + String(g.year).slice(2);
    const ytd = A.ytdLabel(g.maxMonth);
    const liq = g.vendasPeriodo - g.distratosPeriodo;
    const liqAnt = g.vendasPeriodoAnt - g.distratosPeriodoAnt;
    const liqAno = g.vendasAno - g.distratosAno;
    const liqAnoAnt = g.vendasAnoAnt - g.distratosAnoAnt;
    const valor = (p, campo) => (campo === "vendas" ? p.vendas : campo === "distratos" ? p.distratos : p.vendas - p.distratos);
    const ord = est.ordem;
    const prods = Object.keys(g.produtos).map((nome) => Object.assign({ nome }, g.produtos[nome]))
      .filter((p) => p.vendas || p.distratos)
      .sort((a, b) => (ord.desc ? 1 : -1) * (valor(b, ord.campo) - valor(a, ord.campo)) || b.vendas - a.vendas);
    const th = (campo, rot) => `<th><button type="button" class="vd-ord${ord.campo === campo ? " on" : ""}" data-ord="${campo}">${rot}${ord.campo === campo ? (ord.desc ? " ▼" : " ▲") : ""}</button></th>`;

    raiz.innerHTML = `${filtrosHtml()}
      <div class="vd-barra"><span>Atualizado às ${est.atualizadoEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span><button type="button" id="vd-atualizar">Atualizar</button></div>
      <div class="vd-kpis">
        ${[
          /* 09/12/2026: 3 cartões (vendas, distratos e saldo), cada um com o período escolhido e o ano. */
          { t: "Vendas", p: g.vendasPeriodo, pa: g.vendasPeriodoAnt, a: g.vendasAno, aa: g.vendasAnoAnt, cls: "" },
          { t: "Distratos", p: g.distratosPeriodo, pa: g.distratosPeriodoAnt, a: g.distratosAno, aa: g.distratosAnoAnt, cls: "neg", inv: true },
          { t: "Saldo (vendas − distratos)", p: liq, pa: liqAnt, a: liqAno, aa: liqAnoAnt, cls: "", destaque: true }
        ].map((k) => `<div class="vd-kpi vd-kpi2${k.destaque ? " destaque" : ""}"><small>${k.t}</small>
          <div class="vd-kpi-lados">
            <div><em>${esc(periodo)}</em><b class="${k.cls}">${int(k.p)}</b><span>${variacao(k.p, k.pa, k.inv)}</span></div>
            <div><em>No ano · ${esc(ytd)}</em><b class="${k.cls}">${int(k.a)}</b><span>${variacao(k.a, k.aa, k.inv)}</span></div>
          </div></div>`).join("")}
      </div>
      <div class="card vd-graf"><div class="vd-tit">Vendas × Distratos por mês</div><div class="vd-graf-box"><canvas id="vd-chart"></canvas></div></div>
      <div class="card"><div class="vd-tit">Por empreendimento · ${esc(periodo)}</div>
        ${prods.length ? `<table class="vd-tab"><colgroup><col class="vd-col-emp"><col><col><col></colgroup><thead><tr><th>Empreendimento</th>${th("vendas", "Vend.")}${th("distratos", "Dist.")}${th("saldo", "Saldo")}</tr></thead><tbody>
          ${prods.map((p) => `<tr><td class="vd-emp" title="${esc(A.prodLabel(p.id, p.nome))}">${esc(A.prodLabel(p.id, p.nome))}</td><td>${int(p.vendas)}</td><td class="neg">${int(p.distratos)}</td><td><b>${int(p.vendas - p.distratos)}</b></td></tr>`).join("")}
        </tbody></table>` : `<div class="vazio">Nenhuma venda ou distrato no período.</div>`}
      </div>`;

    raiz.querySelector("#vd-ano").onchange = (ev) => { est.ano = Number(ev.target.value); est.meses = A.normalizeMonths(est.ano, est.meses); recarregar(false); };
    raiz.querySelector("#vd-todos").onclick = () => { est.meses = A.availableMonths(est.ano); recarregar(false); };
    raiz.querySelector("#vd-atual").onclick = () => { const { yNow, mNow } = A.todayParts(); est.meses = [est.ano === yNow ? mNow : 12]; recarregar(false); };
    raiz.querySelector("#vd-atualizar").onclick = () => recarregar(true);
    raiz.querySelectorAll("[data-ord]").forEach((b) => {
      b.onclick = () => {
        const campo = b.getAttribute("data-ord");
        est.ordem = est.ordem.campo === campo ? { campo, desc: !est.ordem.desc } : { campo, desc: true };
        pintar();
      };
    });
    const busca = raiz.querySelector("#vd-busca");
    if (busca) {
      const dl = document.createElement("datalist");
      dl.id = "vd-busca-ops";
      dl.innerHTML = opcoesBusca(A);
      busca.after(dl);
      let espera = null;
      busca.oninput = () => {
        clearTimeout(espera);
        espera = setTimeout(() => {
          const pos = busca.selectionStart;
          est.busca = busca.value;
          A._mesesTr = null;
          pintar();
          const novo = est.raiz && est.raiz.querySelector("#vd-busca");
          if (novo) { novo.focus(); try { novo.setSelectionRange(pos, pos); } catch (e) {} }
        }, 300);
      };
      const limpar = raiz.querySelector("#vd-busca-limpar");
      if (limpar) limpar.onclick = () => { est.busca = ""; A._mesesTr = null; pintar(); };
    }
    raiz.querySelectorAll("[data-mes]").forEach((b) => {
      b.onclick = () => {
        const m = Number(b.getAttribute("data-mes"));
        est.meses = est.meses.includes(m) ? est.meses.filter((x) => x !== m) : est.meses.concat(m);
        recarregar(false);
      };
    });
    desenhar(g.serie);
  }

  function desenhar(serie) {
    if (est.grafico) { try { est.grafico.destroy(); } catch (e) {} est.grafico = null; }
    const cv = est.raiz && est.raiz.querySelector("#vd-chart");
    if (!cv || typeof window.Chart !== "function") return;
    // No celular cabe bem os últimos 12 meses.
    const s = serie.slice(-12);
    est.grafico = new window.Chart(cv.getContext("2d"), {
      type: "bar",
      data: {
        labels: s.map((x) => x.label),
        datasets: [
          { label: "Vendas", data: s.map((x) => x.vendas), backgroundColor: "#1b8253", borderRadius: 4 },
          { label: "Distratos", data: s.map((x) => x.distratos), backgroundColor: "#ef4444", borderRadius: 4 },
          { label: "Líquido", data: s.map((x) => x.variacao), type: "line", borderColor: "#0f172a", backgroundColor: "#0f172a", tension: 0.3, pointRadius: 2 }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        plugins: { legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 11 } } } },
        scales: { x: { ticks: { font: { size: 10 } } }, y: { beginAtZero: true, ticks: { precision: 0, font: { size: 10 } } } }
      }
    });
  }

  async function recarregar(forcar) {
    if (est.carregando) return;
    const A = C();
    A.state.year = est.ano;
    A.state.months = A.normalizeMonths(est.ano, est.meses);
    const precisa = forcar || !est.carregado || !A.hasCachedPeriod();
    if (!precisa) { pintar(); return; }
    if (forcar) est.carregado = false;
    const b = est.raiz && est.raiz.querySelector("#vd-atualizar");
    if (b) { b.disabled = true; b.textContent = "Atualizando…"; }
    est.carregando = true;
    est.erro = "";
    if (!est.carregado) pintar();
    try { await buscar(forcar); } catch (e) { est.erro = (e && e.message) || String(e); }
    est.carregando = false;
    pintar();
  }

  async function abrir(raiz, forcar) {
    est.raiz = raiz;
    if (!C()) { pintar(); return; }
    if (est.carregado && !forcar) { pintar(); return; }
    await recarregar(!!forcar);
  }

  window.IntegraCelularVendas = { abrir, _est: est };
})();
