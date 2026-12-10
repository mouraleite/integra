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

  function barra(p, cls) {
    return `<div class="mk-barra ${cls || ""}"><i style="width:${Math.max(0, Math.min(100, num(p)))}%"></i></div>`;
  }
  const classeConsumo = (p) => (p == null ? "" : p > 100 ? "estourou" : p > 85 ? "alerta" : "");

  function limparGraficos() {
    est.graficos.forEach((g) => { try { g.destroy(); } catch (e) {} });
    est.graficos = [];
  }

  function htmlLista(D) {
    const l = (D.empreendimentos || []).filter((e) => !e.erro || e.verba != null);
    const t = l.reduce((a, e) => ({ verba: a.verba + num(e.verba), realizado: a.realizado + num(e.realizado), comprometido: a.comprometido + num(e.comprometido) }), { verba: 0, realizado: 0, comprometido: 0 });
    const disp = t.verba - t.realizado - t.comprometido;
    const cons = t.verba > 0 ? (t.realizado + t.comprometido) / t.verba * 100 : 0;
    const linhas = l.slice().sort((a, b) => num(b.consumoPct) - num(a.consumoPct)).map((e) => `<button type="button" class="card mk-item" data-emp="${esc(e.cc)}">
        <div class="mk-item-top"><b>${esc(e.cc)} · ${esc(e.nome || "")}</b><span>›</span></div>
        <div class="mk-item-num"><span>Verba <b>${mi(e.verba)}</b></span><span>Gasto <b>${mi(num(e.realizado) + num(e.comprometido))}</b></span><span>Disponível <b class="${num(e.saldo) < 0 ? "neg" : ""}">${mi(e.saldo)}</b></span></div>
        ${barra(e.consumoPct, classeConsumo(e.consumoPct))}<small>${e.consumoPct == null ? "Sem VGV ou % cadastrado" : pct(e.consumoPct) + " da verba consumida"}${e.custoPorVenda != null ? " · " + mi(e.custoPorVenda) + " por venda" : ""}${e.erro ? " · última leitura falhou" : ""}</small>
      </button>`).join("");
    const faltam = (D.faltam || []).length;
    return `<div class="card mk-topo">
        <small>Verba de marketing ${esc(String(D.inicio || "").slice(0, 4))} · ${l.length} empreendimentos</small>
        <b>${mi(t.verba)}</b>
        ${barra(cons, classeConsumo(cons))}
        <div class="mk-topo-num"><div><span>Realizado</span><b>${mi(t.realizado)}</b></div><div><span>Comprometido</span><b>${mi(t.comprometido)}</b></div><div><span>Disponível</span><b class="${disp < 0 ? "neg" : "pos"}">${mi(disp)}</b></div></div>
      </div>
      ${faltam ? `<p class="mk-aviso">Ainda calculando ${faltam} empreendimento(s). A lista se completa em instantes.</p>` : ""}
      ${linhas || `<div class="aviso"><b>Nenhum empreendimento</b>Cadastre o % de marketing em Marketing › Configurações no computador.</div>`}
      <details class="rk-regra"><summary>Como a conta é feita</summary>
        Verba = VGV do empreendimento × % de marketing (Marketing › Configurações). Realizado = pagamentos e adiantamentos do ano, pela data da baixa, com os impostos retidos. Comprometido = títulos em aberto + previsões. PPC (pedido de compra) e PCT (contrato) só entram enquanto não têm nota; o que já virou nota sai do comprometido, porque o gasto passa a ser a própria nota. Disponível = verba − realizado − comprometido. Centro de custo de MARKETING entra inteiro; nos demais, só as contas do grupo 2.03.05 Marketing. Custo por venda = realizado desde a primeira venda do ano ÷ lotes vendidos menos distratos. Mesma conta da tela Marketing › Budget do computador.
      </details>`;
  }

  function htmlEmp(e) {
    const disp = num(e.saldo);
    return `<button type="button" class="ob-voltar" id="mk-voltar">‹ Todos os empreendimentos</button>
      <h2 class="ob-tit">${esc(e.cc)} · ${esc(e.nome || "")}</h2>
      <div class="ob-kpis">
        <div class="vd-kpi destaque"><small>Verba (budget)</small><b>${mi(e.verba)}</b><span>${pct(e.pct)} de ${mi(e.vgv)} de VGV</span></div>
        <div class="vd-kpi"><small>Disponível</small><b class="${disp < 0 ? "neg" : "pos"}">${mi(disp)}</b><span>${e.consumoPct == null ? "" : pct(e.consumoPct) + " consumido"}</span></div>
        <div class="vd-kpi"><small>Realizado</small><b>${mi(e.realizado)}</b><span>pago no ano</span></div>
        <div class="vd-kpi"><small>Comprometido</small><b>${mi(e.comprometido)}</b><span>${num(e.previsto) ? "inclui " + mi(e.previsto) + " de previsão" : "títulos em aberto"}</span></div>
      </div>
      <div class="card">${barra(e.consumoPct, classeConsumo(e.consumoPct))}<small class="ob-nota">Realizado + comprometido sobre a verba.</small></div>
      <div class="card"><div class="vd-tit">Custo ao longo do tempo</div><div class="mk-graf-box"><canvas id="mk-tempo"></canvas></div>
        <small class="ob-nota">Barras: gasto do mês. Linha: acumulado do ano × verba.</small></div>
      <div class="card mk-venda"><div class="vd-tit">Custo por venda</div>
        <div class="mk-venda-num"><div><span>Custo por lote vendido</span><b>${e.custoPorVenda != null ? mi(e.custoPorVenda) : "—"}</b></div><div><span>Lotes vendidos</span><b>${num(e.unidades)}</b><small>${num(e.vendas)} vendas − ${num(e.distratos)} distratos</small></div></div>
        <div class="mk-graf-box"><canvas id="mk-venda"></canvas></div>
        <small class="ob-nota">${e.inicioCusto ? "Conta o gasto a partir de " + ym(e.inicioCusto) + ", mês da primeira venda do ano." : "Sem vendas no ano."}</small></div>
      ${(e.categorias || []).length ? `<div class="card"><div class="vd-tit">Onde a verba foi usada</div>${e.categorias.map((c) => `<div class="mk-cat"><span>${esc(c.nome)}</span><b>${mi(c.valor)}</b></div>`).join("")}</div>` : ""}
      <p class="ob-rodape">Período: ${ym(String(est.dados.inicio || ""))} a ${ym(String(est.dados.fim || ""))} · calculado ${new Date(e.calculadoEm || est.dados.calculadoEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</p>`;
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
    const e = est.emp && (D.empreendimentos || []).find((x) => x.cc === est.emp);
    if (e) {
      raiz.innerHTML = topo + htmlEmp(e);
      raiz.querySelector("#mk-voltar").onclick = () => { est.emp = ""; pintar(); };
      graficos(e);
    } else {
      raiz.innerHTML = topo + htmlLista(D);
      raiz.querySelectorAll("[data-emp]").forEach((b) => { b.onclick = () => { est.emp = b.getAttribute("data-emp"); pintar(); window.scrollTo(0, 0); }; });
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
