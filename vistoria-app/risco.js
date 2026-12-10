/*
 * Integra no celular › Risco de distrato (gerente comercial).
 * 10/12/2026: a lista é calculada no servidor todo dia às 7h, com a regra do relatório de início de contratos
 * (PDF da tela 0% pago): clientes 0% pago e devendo a entrada Webro, com NEX e cláusula suspensiva.
 * Fica em configuracoes "comercial/risco_cancelamento" (lib/risco-cancelamento-core.js). Aqui só lê; o botão
 * Atualizar pede ao servidor para refazer a conta na hora (/api/risco-cancelamento, com o login Microsoft).
 * Cada lote traz corretor e parcelas.
 * Barra de atraso mínimo e gráfico por mês previsto filtram a lista.
 */
(function () {
  "use strict";

  const est = { raiz: null, carregando: false, recalculando: false, dados: null, erro: "", filtro: "", busca: "", abertos: {}, minAtraso: 0, mes: "", grafico: null };
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const int = (n) => Math.round(Number(n) || 0).toLocaleString("pt-BR");
  const rs = (n) => (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
  const dm = (iso) => (iso ? String(iso).slice(8, 10) + "/" + String(iso).slice(5, 7) : "");
  const dobra = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();

  const FILTROS = [
    { id: "z", nome: "0% pago", f: (t) => t.tipo === "z" },
    { id: "w", nome: "Devendo entrada", f: (t) => t.tipo === "w" },
    { id: "nex", nome: "NEX em andamento", f: (t) => !!t.nex },
    { id: "susp", nome: "Cláusula suspensiva", f: (t) => !!t.susp }
  ];
  const SERIES = [
    { tipo: "z", nome: "0% pago", cor: "#dc2626" },
    { tipo: "w", nome: "Devendo entrada", cor: "#f59e0b" }
  ];
  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

  // Colunas do gráfico: o mês atual (com quem já pode ser distratado: prazo passou) e os 5 seguintes; depois, "Depois".
  function colunas() {
    const h = new Date(); const cols = [];
    for (let i = 0; i < 6; i++) {
      const d = new Date(h.getFullYear(), h.getMonth() + i, 1);
      cols.push({ id: d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"), nome: MESES[d.getMonth()] + "/" + String(d.getFullYear()).slice(2) });
    }
    cols.push({ id: "depois", nome: "Depois" });
    return cols;
  }
  function colunaDe(t, cols) {
    if (t.dias == null) return null;
    if (t.dias <= 0) return cols[0].id; // prazo já passou: pode efetivar o distrato agora, entra no mês atual
    const ym = String(t.cancela || "").slice(0, 7);
    return cols.some((c) => c.id === ym) ? ym : "depois";
  }

  async function carregar() {
    est.carregando = true; est.erro = "";
    if (!est.dados) pintar();
    try {
      const s = await window.DadosNucleo.lerConfig("risco_cancelamento", "comercial");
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
      const r = await fetch("/api/risco-cancelamento", { method: "POST", headers: token ? { "X-Integra-Token": token } : {} });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok === false) throw new Error(j.error || j.motivo || ("Servidor respondeu " + r.status));
    } catch (e) {
      alert("Não foi possível atualizar agora: " + ((e && e.message) || e));
    }
    est.recalculando = false;
    await carregar();
  }

  // Dias que faltam contados a partir de hoje (a lista pode ser de outro dia).
  function diasAte(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
    if (!m) return null;
    const h = new Date(); h.setHours(12, 0, 0, 0);
    return Math.round((new Date(+m[1], +m[2] - 1, +m[3], 12) - h) / 864e5);
  }

  function linhaLote(t) {
    const tag = t.tipo === "z" ? `<i class="rk-t z">0% pago</i>`
      : `<i class="rk-t w">Entrada</i>`;
    const extra = t.susp ? `<i class="rk-t susp">Cláusula</i>`
      : t.nex === "entregue" ? `<i class="rk-t nex">NEX entregue ${dm(t.nexData)}</i>`
      : t.nex === "enviada" ? `<i class="rk-t nex">NEX enviada ${dm(t.nexData)}</i>` : "";
    const atraso = t.atraso != null ? `<i class="rk-t at">${int(t.atraso)} dias de atraso</i>` : "";
    const cls = t.dias == null ? "" : t.dias <= 0 ? "ja" : t.dias <= 30 ? "d30" : "";
    const quando = t.dias == null ? "sem data" : t.dias <= 0 ? (t.susp ? "Já pode suspender" : "Já pode distratar") : `${t.estimado ? "≈ " : ""}${dm(t.cancela)}`;
    const rotulo = t.dias == null || t.dias <= 0 ? "" : t.susp ? "Pode suspender em" : "Pode distratar em";
    const falta = t.dias == null ? "" : t.dias <= 0 ? (t.dias < 0 ? `prazo venceu há ${int(-t.dias)} dia${t.dias === -1 ? "" : "s"}` : "prazo vence hoje") : `daqui a ${int(t.dias)} dia${t.dias === 1 ? "" : "s"}`;
    const parc = t.parcelas ? `${int(t.parcelas)} parcelas${t.parcelasTxt ? ` (${esc(t.parcelasTxt)})` : ""}` : "";
    const det = [t.corretor ? `Corretor: ${esc(t.corretor)}` : "", parc].filter(Boolean).map((x) => `<em>${x}</em>`).join("");
    return `<div class="rk-lote ${cls}">
      <div class="rk-lote-tx"><b>${esc(t.unidade || "—")}</b><span>${esc(t.cliente || "")}</span>${Number(t.valor) ? `<strong class="rk-valor">${rs(t.valor)} <small>em atraso</small></strong>` : ""}${det}<div>${tag}${extra}${atraso}</div></div>
      <div class="rk-lote-dt">${rotulo ? `<small class="rk-dt-rot">${rotulo}</small>` : ""}<b>${esc(quando)}</b>${falta ? `<small>${falta}</small>` : ""}</div>
    </div>`;
  }

  function desenharGrafico(lista, cols) {
    if (est.grafico) { try { est.grafico.destroy(); } catch (e) {} est.grafico = null; }
    const cv = est.raiz && est.raiz.querySelector("#rk-chart");
    if (!cv || typeof window.Chart !== "function") return;
    const conta = (tipo, col) => lista.filter((t) => t.tipo === tipo && colunaDe(t, cols) === col).length;
    const usadas = cols.filter((c) => c.id !== "depois" || lista.some((t) => colunaDe(t, cols) === "depois"));
    // Total de cada coluna escrito em cima da barra empilhada (só as séries visíveis).
    const totalNaColuna = {
      id: "rkTotal",
      afterDatasetsDraw(ch) {
        const ctx = ch.ctx;
        const metas = ch.data.datasets.map((d, i) => ch.getDatasetMeta(i)).filter((m) => !m.hidden);
        ch.data.labels.forEach((_, j) => {
          let soma = 0, topo = Infinity, x = null;
          metas.forEach((m) => {
            const v = Number(ch.data.datasets[m.index].data[j]) || 0;
            soma += v;
            const el = m.data[j];
            if (el && v) { topo = Math.min(topo, el.y); x = el.x; }
          });
          if (!soma || x == null) return;
          ctx.save();
          ctx.font = "bold 11px Roboto, Arial, sans-serif";
          ctx.fillStyle = "#0f172a";
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          ctx.fillText(String(soma), x, topo - 3);
          ctx.restore();
        });
      }
    };
    est.grafico = new window.Chart(cv.getContext("2d"), {
      type: "bar",
      plugins: [totalNaColuna],
      data: {
        labels: usadas.map((c) => c.nome),
        datasets: SERIES.map((s) => ({
          hidden: (est.filtro === "z" || est.filtro === "w") && est.filtro !== s.tipo,
          label: s.nome, data: usadas.map((c) => conta(s.tipo, c.id)), borderRadius: 4,
          backgroundColor: usadas.map((c) => (est.mes && est.mes !== c.id ? s.cor + "55" : s.cor))
        }))
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
        layout: { padding: { top: 18 } },
        plugins: { legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 11 } },
          // Toque na legenda: filtra a tela inteira (números, chips e lista) por 0% pago ou entrada; de novo, tira.
          onClick: (e, item) => { const tipo = SERIES[item.datasetIndex].tipo; est.filtro = est.filtro === tipo ? "" : tipo; setTimeout(pintar, 0); } }, tooltip: { mode: "index", intersect: false } },
        scales: { x: { stacked: true, grid: { display: false }, ticks: { font: { size: 10 } } }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0, font: { size: 10 } } } },
        onClick: (ev, els) => {
          if (!els || !els.length) return;
          const id = usadas[els[0].index].id;
          est.mes = est.mes === id ? "" : id;
          setTimeout(pintar, 0); // o Chart.js ainda está no meio do clique; redesenhar depois
        }
      }
    });
  }

  function pintar() {
    const raiz = est.raiz;
    if (!raiz) return;
    if (!est.dados) {
      raiz.innerHTML = est.carregando
        ? `<div class="carregando"><div class="giro"></div>Buscando os lotes em risco…</div>`
        : `<div class="aviso"><b>${est.erro ? "Não foi possível carregar" : "Lista ainda não calculada"}</b>${esc(est.erro || "Ela é calculada todo dia às 7h. Toque em Atualizar para calcular agora.")}<br><br><button type="button" class="btn" id="rk-recalc">${est.recalculando ? "Calculando…" : "Atualizar"}</button></div>`;
      const b = raiz.querySelector("#rk-recalc");
      if (b) b.onclick = recalcular;
      return;
    }
    const D = est.dados;
    const todos = (D.itens || []).filter((t) => !t.subj && t.tipo !== "n").map((t) => Object.assign({}, t, { dias: diasAte(t.cancela) }));
    const cols = colunas();
    const comAtraso = todos.filter((t) => (Number(t.atraso) || 0) > est.minAtraso);
    const q = dobra(est.busca).trim();
    const base0 = q ? comAtraso.filter((t) => [t.emp, t.unidade, t.cliente, t.empresa].some((x) => dobra(x).indexOf(q) >= 0)) : comAtraso;
    const fAt = FILTROS.find((f) => f.id === est.filtro);
    const base = fAt ? base0.filter(fAt.f) : base0;
    const lista = est.mes ? base.filter((t) => colunaDe(t, cols) === est.mes) : base;
    const colMes = cols.find((c) => c.id === est.mes);
    const valor = lista.reduce((s, t) => s + (Number(t.valor) || 0), 0);

    const em = new Date(D.calculadoEm);
    const hojeTxt = new Date().toDateString() === em.toDateString() ? "hoje" : em.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
    const quando = `Atualizado ${hojeTxt} às ${em.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;

    const chips = FILTROS.map((f) => `<button type="button" class="rk-chip${est.filtro === f.id ? " on" : ""}" data-f="${f.id}">${esc(f.nome)} <b>${int(base0.filter(f.f).length)}</b></button>`).join("");

    const grupos = {};
    lista.forEach((t) => { const k = t.emp || t.cc || "N/D"; (grupos[k] = grupos[k] || []).push(t); });
    const ord = (t) => (t.dias == null ? 9e9 : t.dias);
    const emps = Object.keys(grupos).sort((a, b) => grupos[b].length - grupos[a].length || a.localeCompare(b, "pt-BR"));
    const linhas = emps.map((k) => {
      const l = grupos[k].sort((a, b) => ord(a) - ord(b));
      const nJa = l.filter((t) => t.dias != null && t.dias <= 0).length;
      const n30 = l.filter((t) => t.dias != null && t.dias > 0 && t.dias <= 30).length;
      const aberto = !!est.abertos[k] || (q && emps.length <= 3);
      const sinal = nJa ? "ja" : n30 ? "d30" : "";
      return `<div class="rk-emp-box">
        <button type="button" class="rk-emp-lin" data-emp="${esc(k)}"><span class="rk-bola ${sinal}"></span><span class="rk-emp-nome">${esc(k)}</span><b class="rk-emp-n">${int(l.length)}</b><span class="rk-seta">${aberto ? "▴" : "▾"}</span></button>
        ${aberto ? `<div class="rk-lotes">${l.map(linhaLote).join("")}</div>` : ""}
      </div>`;
    }).join("");

    raiz.innerHTML = `
      <div class="vd-barra"><span>${esc(quando)}</span><button type="button" id="rk-recalc">${est.recalculando ? "Calculando…" : "Atualizar"}</button></div>
      <div class="card rk-resumo">
        <div><small>Lotes em risco de distrato${colMes ? ` · ${esc(colMes.nome)}` : ""}${fAt ? ` · ${esc(fAt.nome)}` : ""}</small><b>${int(lista.length)}</b></div>
        <div class="rk-resumo-valor"><small>Valor em atraso</small><b>${rs(valor)}</b></div>
      </div>
      <div class="card rk-atraso">
        <label for="rk-min">Atraso mínimo: <b id="rk-min-v">${est.minAtraso ? int(est.minAtraso) + " dias" : "todos"}</b></label>
        <input type="range" id="rk-min" min="0" max="180" step="5" value="${est.minAtraso}">
        <small>${est.minAtraso ? `${int(comAtraso.length)} lotes com mais de ${int(est.minAtraso)} dias de atraso` : "Arraste para ver só quem tem mais dias de atraso"}</small>
      </div>
      <div class="card rk-graf"><div class="vd-tit">Quantos podem cair por mês</div><div class="rk-graf-box"><canvas id="rk-chart"></canvas></div>
        <small class="rk-graf-dica">${colMes ? `Mostrando só ${esc(colMes.nome)}. <button type="button" id="rk-mes-x">Ver todos os meses</button>` : `Toque numa barra para ver os lotes daquele mês, ou na legenda para ver só 0% pago ou só entrada. ${esc(cols[0].nome)} inclui quem já pode ser distratado agora (o prazo já passou).`}</small></div>
      <div class="rk-chips">${chips}</div>
      <p class="rk-legenda">NEX = notificação extrajudicial: a carta que avisa o cliente que o contrato será cancelado se a dívida não for paga no prazo.</p>
      <div class="vd-busca"><input type="search" id="rk-busca" placeholder="Buscar empreendimento, cliente ou lote" value="${esc(est.busca)}" autocomplete="off">${est.busca ? `<button type="button" id="rk-limpar" aria-label="Limpar busca">✕</button>` : ""}</div>
      <div class="card rk-emps">${linhas || `<p class="rk-vazio">Nenhum lote com esse filtro.</p>`}</div>
      <details class="rk-regra"><summary>Como a data é prevista</summary>
        0% pago = sinal não pago. Entrada = parcela de entrada Webro em atraso. NEX (notificação extrajudicial) entregue: cai 30 dias depois da entrega; NEX enviada: ≈ 45 dias depois do envio; sem NEX: a carta sai aos 31 dias de atraso e cai ≈ 45 dias depois. Cláusula suspensiva: suspende quando o atraso do sinal chega ao prazo do contrato. Sub judice fica fora. Mesma regra do relatório de início de contratos.
      </details>`;

    raiz.querySelector("#rk-recalc").onclick = recalcular;
    desenharGrafico(base, cols);
    const mesX = raiz.querySelector("#rk-mes-x");
    if (mesX) mesX.onclick = () => { est.mes = ""; pintar(); };
    const min = raiz.querySelector("#rk-min");
    min.oninput = () => { const v = raiz.querySelector("#rk-min-v"); if (v) v.textContent = +min.value ? int(+min.value) + " dias" : "todos"; };
    min.onchange = () => { est.minAtraso = +min.value || 0; pintar(); };
    raiz.querySelectorAll("[data-f]").forEach((b) => { b.onclick = () => { const f = b.getAttribute("data-f"); est.filtro = est.filtro === f ? "" : f; pintar(); }; });
    raiz.querySelectorAll("[data-emp]").forEach((b) => { b.onclick = () => { const k = b.getAttribute("data-emp"); est.abertos[k] = !est.abertos[k]; pintar(); }; });
    const busca = raiz.querySelector("#rk-busca");
    let espera = null;
    busca.oninput = () => {
      clearTimeout(espera);
      espera = setTimeout(() => {
        const pos = busca.selectionStart;
        est.busca = busca.value;
        pintar();
        const novo = est.raiz && est.raiz.querySelector("#rk-busca");
        if (novo) { novo.focus(); try { novo.setSelectionRange(pos, pos); } catch (e) {} }
      }, 300);
    };
    const limpar = raiz.querySelector("#rk-limpar");
    if (limpar) limpar.onclick = () => { est.busca = ""; pintar(); };
  }

  function abrir(raiz) {
    est.raiz = raiz;
    if (!window.DadosNucleo) { est.erro = "Banco do Integra não carregou. Atualize o app."; pintar(); return; }
    pintar();
    carregar();
  }

  window.IntegraCelularRisco = { abrir, _est: est };
})();
