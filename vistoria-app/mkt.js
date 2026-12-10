/*
 * Integra no celular › MKT (10/12/2026).
 * Budget de marketing por empreendimento, calculado no servidor todo dia às 7h com a mesma conta da tela
 * Marketing › Budget do computador (lib/marketing-budget-core.js): verba = VGV × %, realizado, comprometido
 * (em aberto + previsão), verba disponível, custo ao longo do tempo e custo por venda. Período: o ano corrente.
 * Fica em configuracoes "marketing/budget_celular"; aqui só lê. Atualizar pede ao servidor para refazer a conta.
 */
(function () {
  "use strict";

  const est = { raiz: null, carregando: false, recalculando: false, dados: null, erro: "", emp: "", graficos: [] };
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const rs = (n) => num(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
  const mi = (n) => {
    const v = num(n), a = Math.abs(v);
    if (a >= 1e6) return "R$ " + (v / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " mi";
    if (a >= 1e3) return "R$ " + Math.round(v / 1e3).toLocaleString("pt-BR") + " mil";
    return rs(v);
  };
  const pct = (v) => num(v).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%";
  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const ym = (k) => MESES[+String(k).slice(5, 7) - 1] + "/" + String(k).slice(2, 4);

  async function carregar() {
    est.carregando = true; est.erro = "";
    if (!est.dados) pintar();
    try {
      const s = await window.DadosNucleo.lerConfig("budget_celular", "marketing");
      est.dados = s && s.exists() ? s.data() : null;
    } catch (e) {
      est.erro = (e && e.message) || String(e);
    }
    est.carregando = false;
    pintar();
  }

  async function recalcular() {
    if (est.recalculando) return;
    est.recalculando = true; pintar();
    try {
      const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
      const r = await fetch("/api/marketing-budget-celular?refazer=1", { method: "POST", headers: token ? { "X-Integra-Token": token } : {} });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok === false) throw new Error(j.error || ("Servidor respondeu " + r.status));
    } catch (e) {
      alert("Não foi possível atualizar agora: " + ((e && e.message) || e));
    }
    est.recalculando = false;
    await carregar();
    // O servidor faz os empreendimentos em partes; enquanto faltar algum, lê de novo daqui a pouco.
    if (est.dados && est.dados.faltam && est.dados.faltam.length) setTimeout(() => { if (est.raiz && document.body.contains(est.raiz)) carregar(); }, 25000);
  }

  function limparGraficos() {
    est.graficos.forEach((g) => { try { g.destroy(); } catch (e) {} });
    est.graficos = [];
  }

  const CHAVE_EMP = "integra-celular-mkt-emp";
  const listaEmp = (D) => (D.empreendimentos || []).filter((e) => !e.erro || e.verba != null).slice().sort((a, b) => String(a.cc).localeCompare(String(b.cc), "pt-BR", { numeric: true }));
  const nomeCurto = (n) => String(n || "").replace(/^[^-]*-\s*/, "").trim() || String(n || "");

  function htmlChips(l, atual) {
    return `<div class="mk-chips">${l.map((e) => `<button type="button" class="mk-chip${e.cc === atual ? " on" : ""}" data-emp="${esc(e.cc)}"><b>${esc(e.cc)}</b> ${esc(nomeCurto(e.nome))}</button>`).join("")}</div>`;
  }

  function htmlEmp(e, D) {
    const G = window.IntegraCelularGraf;
    const disp = num(e.saldo);
    const faltaEste = (D.faltam || []).some((x) => String(x.cc || x) === String(e.cc));
    const kpi = (rot, v, extra, cls) => `<div class="mk-kpi"><span>${rot}</span><b class="${cls || ""}">${v}</b>${extra ? `<small>${extra}</small>` : ""}</div>`;
    return `<h2 class="ob-tit">${esc(e.cc)} · ${esc(e.nome || "")}</h2>
      ${faltaEste ? `<p class="mk-aviso">Ainda calculando este empreendimento. Os números se completam em instantes.</p>` : ""}
      <div class="card mk-gv">
        ${G ? G.velocimetro(e.consumoPct, { rotulo: "Verba consumida", grande: true }) : ""}
        <small class="ob-nota">${e.consumoPct == null ? "Sem VGV ou % de marketing cadastrado." : "Realizado + comprometido sobre a verba do ano."}${e.erro ? " Última leitura falhou." : ""}</small>
        <div class="mk-kpis">
          ${kpi("Verba", mi(e.verba), `${pct(e.pct)} do VGV`)}
          ${kpi("Realizado", mi(e.realizado), "pago no ano")}
          ${kpi("Comprometido", mi(e.comprometido), num(e.previsto) ? "inclui " + mi(e.previsto) + " previsto" : "em aberto")}
          ${kpi("Disponível", mi(disp), "", disp < 0 ? "neg" : "pos")}
        </div>
      </div>
      <div class="card"><div class="vd-tit">Custo ao longo do tempo</div><div class="mk-graf-box"><canvas id="mk-tempo"></canvas></div>
        <small class="ob-nota">Barras: gasto do mês. Linha: acumulado do ano × verba.</small></div>
      <div class="card mk-venda"><div class="vd-tit">Custo por venda</div>
        <div class="mk-venda-num"><div><span>Custo por lote vendido</span><b>${e.custoPorVenda != null ? mi(e.custoPorVenda) : "—"}</b></div><div><span>Lotes vendidos</span><b>${num(e.unidades)}</b><small>${num(e.vendas)} vendas − ${num(e.distratos)} distratos</small></div></div>
        <div class="mk-graf-box"><canvas id="mk-venda"></canvas></div>
        <small class="ob-nota">${e.inicioCusto ? "Conta o gasto a partir de " + ym(e.inicioCusto) + ", mês da primeira venda do ano." : "Sem vendas no ano."}</small></div>
      ${(e.categorias || []).length ? `<div class="card"><div class="vd-tit">Onde a verba foi usada</div>${e.categorias.map((c) => `<div class="mk-cat"><span>${esc(c.nome)}</span><b>${mi(c.valor)}</b></div>`).join("")}</div>` : ""}
      <details class="rk-regra"><summary>Como a conta é feita</summary>
        Verba = VGV do empreendimento × % de marketing (Marketing › Configurações). Realizado = pagamentos e adiantamentos do ano, pela data da baixa, com os impostos retidos. Comprometido = títulos em aberto + previsões. PPC (pedido de compra) e PCT (contrato) só entram enquanto não têm nota; o que já virou nota sai do comprometido, porque o gasto passa a ser a própria nota. Disponível = verba − realizado − comprometido. Centro de custo de MARKETING entra inteiro; nos demais, só as contas do grupo 2.03.05 Marketing. Custo por venda = realizado desde a primeira venda do ano ÷ lotes vendidos menos distratos. Mesma conta da tela Marketing › Budget do computador.
      </details>
      <p class="ob-rodape">Período: ${ym(String(D.inicio || ""))} a ${ym(String(D.fim || ""))} · calculado ${new Date(e.calculadoEm || D.calculadoEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</p>`;
  }

  function graficos(e) {
    if (typeof window.Chart !== "function") return;
    const hojeYm = new Date().toISOString().slice(0, 7);
    const meses = (e.meses || []).filter((m) => m.ym <= hojeYm || m.realizado || m.comprometido || m.previsao);
    const fmt = (v) => (!v ? "0" : Math.abs(v) >= 1e6 ? (v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mi" : Math.round(v / 1e3) + " mil");
    let acc = 0;
    const acumulado = meses.map((m) => (acc += num(m.realizado) + num(m.comprometido) + num(m.previsao)));
    const cv1 = est.raiz.querySelector("#mk-tempo");
    if (cv1) est.graficos.push(new window.Chart(cv1.getContext("2d"), {
      data: {
        labels: meses.map((m) => ym(m.ym)),
        datasets: [
          { type: "bar", label: "Realizado", data: meses.map((m) => m.realizado), backgroundColor: "#105436", stack: "g", borderRadius: 3, yAxisID: "y" },
          { type: "bar", label: "Comprometido", data: meses.map((m) => num(m.comprometido) + num(m.previsao)), backgroundColor: "#f59e0b", stack: "g", borderRadius: 3, yAxisID: "y" },
          { type: "line", label: "Acumulado", data: acumulado, borderColor: "#1b8253", backgroundColor: "#1b8253", pointRadius: 2, borderWidth: 2, yAxisID: "y2" },
          { type: "line", label: "Verba", data: meses.map(() => e.verba), borderColor: "#dc2626", borderDash: [5, 4], pointRadius: 0, borderWidth: 1.5, yAxisID: "y2" }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
        plugins: { legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 11 } } }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${rs(c.raw)}` } } },
        scales: {
          x: { stacked: true, grid: { display: false }, ticks: { font: { size: 10 }, maxRotation: 0, autoSkip: true } },
          y: { stacked: true, beginAtZero: true, position: "left", ticks: { font: { size: 10 }, callback: fmt } },
          y2: { beginAtZero: true, position: "right", grid: { display: false }, ticks: { font: { size: 10 }, callback: fmt } }
        }
      }
    }));
    const cv2 = est.raiz.querySelector("#mk-venda");
    if (cv2) est.graficos.push(new window.Chart(cv2.getContext("2d"), {
      data: {
        labels: meses.map((m) => ym(m.ym)),
        datasets: [
          { type: "bar", label: "Lotes vendidos", data: meses.map((m) => num(m.vendas) - num(m.distratos)), backgroundColor: "#93c5fd", borderRadius: 3, yAxisID: "y" },
          { type: "line", label: "Custo por lote (acumulado)", data: meses.map((m) => m.custoUnidade), borderColor: "#105436", backgroundColor: "#105436", pointRadius: 2, borderWidth: 2, spanGaps: true, yAxisID: "y2" }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
        plugins: { legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 11 } } },
          tooltip: { callbacks: { label: (c) => (c.dataset.yAxisID === "y2" ? `${c.dataset.label}: ${c.raw == null ? "—" : rs(c.raw)}` : `${c.dataset.label}: ${c.raw}`) } } },
        scales: {
          x: { grid: { display: false }, ticks: { font: { size: 10 }, maxRotation: 0, autoSkip: true } },
          y: { beginAtZero: true, position: "left", ticks: { precision: 0, font: { size: 10 } } },
          y2: { beginAtZero: true, position: "right", grid: { display: false }, ticks: { font: { size: 10 }, callback: fmt } }
        }
      }
    }));
  }

  function pintar() {
    const raiz = est.raiz;
    if (!raiz) return;
    limparGraficos();
    if (!est.dados) {
      raiz.innerHTML = est.carregando
        ? `<div class="carregando"><div class="giro"></div>Buscando o budget de marketing…</div>`
        : `<div class="aviso"><b>${est.erro ? "Não foi possível carregar" : "Budget ainda não calculado"}</b>${esc(est.erro || "Ele é calculado todo dia às 7h. Toque em Atualizar para calcular agora (leva cerca de 1 minuto).")}<br><br><button type="button" class="btn" id="mk-recalc">${est.recalculando ? "Calculando…" : "Atualizar"}</button></div>`;
      const b = raiz.querySelector("#mk-recalc");
      if (b) b.onclick = recalcular;
      return;
    }
    const D = est.dados;
    const em = new Date(D.calculadoEm);
    const hojeTxt = new Date().toDateString() === em.toDateString() ? "hoje" : em.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
    const topo = `<div class="vd-barra"><span>Atualizado ${hojeTxt} às ${em.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span><button type="button" id="mk-recalc">${est.recalculando ? "Calculando…" : "Atualizar"}</button></div>`;
    const l = listaEmp(D);
    if (!est.emp) { try { est.emp = localStorage.getItem(CHAVE_EMP) || ""; } catch (x) {} }
    const e = l.find((x) => x.cc === est.emp) || l[0];
    if (!e) {
      raiz.innerHTML = topo + `<div class="aviso"><b>Nenhum empreendimento</b>Cadastre o % de marketing em Marketing › Configurações no computador.</div>`;
    } else {
      est.emp = e.cc;
      raiz.innerHTML = topo + htmlChips(l, e.cc) + htmlEmp(e, D);
      const on = raiz.querySelector(".mk-chip.on");
      if (on && on.scrollIntoView) on.scrollIntoView({ block: "nearest", inline: "center" });
      raiz.querySelectorAll("[data-emp]").forEach((b) => {
        b.onclick = () => {
          est.emp = b.getAttribute("data-emp");
          try { localStorage.setItem(CHAVE_EMP, est.emp); } catch (x) {}
          pintar();
        };
      });
      graficos(e);
    }
    raiz.querySelector("#mk-recalc").onclick = recalcular;
  }

  function abrir(raiz) {
    est.raiz = raiz;
    if (!window.DadosNucleo) { est.erro = "Banco do Integra não carregou. Atualize o app."; pintar(); return; }
    pintar();
    carregar();
  }

  window.IntegraCelularMkt = { abrir, _est: est };
})();
