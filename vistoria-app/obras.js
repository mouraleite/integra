/*
 * Integra no celular › Obras (10/12/2026).
 * Lê o que já fica no banco, sem depender de alguém abrir o computador:
 * - engenharia_rao: último RAO de cada obra (o mesmo da tela Engenharia › Custo da obra; contas de engenharia-rao.js
 *   serieObra/calcular). Econômico = custo (orçado, realizado, a realizar); financeiro = pago.
 * - engenharia_acompanhamento: datas de infraestrutura, lazer, entrega ao cliente, LO e prazo do contrato.
 * - Etapas: só a 13900 tem os dados do Sienge lidos (js/engenharia/engenharia-custo-obra-dados.js, carregado só ao
 *   abrir essa obra); mesma regra de CustoObraApp.etapas(): comprometido acumulado ÷ orçado do grupo do IDD.
 */
(function () {
  "use strict";

  const est = { raiz: null, carregando: false, erro: "", obras: null, acomp: {}, obra: "", grafico: null, etapas: {} };
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const rs = (n) => num(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
  const mi = (n) => {
    const v = num(n);
    if (Math.abs(v) >= 1e6) return "R$ " + (v / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " mi";
    if (Math.abs(v) >= 1e3) return "R$ " + Math.round(v / 1e3).toLocaleString("pt-BR") + " mil";
    return rs(v);
  };
  const pct = (v, c) => num(v).toLocaleString("pt-BR", { minimumFractionDigits: c == null ? 1 : c, maximumFractionDigits: c == null ? 1 : c }) + "%";
  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const ym = (k) => MESES[+String(k).slice(5, 7) - 1] + "/" + String(k).slice(2, 4);
  const dataBr = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || "")); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; };

  const pronto = () => (window.sb ? Promise.resolve() : new Promise((ok) => window.addEventListener("supabase-pronto", ok, { once: true })));

  async function carregar() {
    est.carregando = true; est.erro = ""; pintar();
    try {
      await pronto();
      const [r, a] = await Promise.all([
        window.sb.from("engenharia_rao").select("obra_cc, obra_nome, ref_mes, dados").order("obra_cc").order("ref_mes", { ascending: false }),
        window.sb.from("engenharia_acompanhamento").select("id, nome, infra, lazer, cliente, tvo_cliente, lo, tvo_contrato")
      ]);
      if (r.error) throw r.error;
      const ult = {};
      (r.data || []).forEach((l) => { if (!ult[l.obra_cc]) ult[l.obra_cc] = l; }); // já vem do mais novo para o mais antigo
      est.obras = Object.values(ult).map(resumo);
      est.acomp = {};
      ((a && a.data) || []).forEach((l) => { est.acomp[String(l.id)] = l; });
    } catch (e) {
      est.erro = (e && e.message) || String(e);
    }
    est.carregando = false;
    pintar();
  }

  // Mesma conta de RaoObraApp.serieObra/calcular: até o mês do RAO vale o realizado; depois, o projetado.
  function serie(reg, visao) {
    const d = reg.dados || {}, b = d[visao] || {}, meses = d.meses || [];
    const ant = b.anterior || {};
    let realizado = num(ant.realizado), previstoAteRef = num(ant.sienge), aRealizar = 0, somaPrev = num(ant.sienge);
    const pontos = meses.map((k, i) => {
      const real = k <= reg.ref_mes;
      let v = real ? (b.realizado || [])[i] : (b.projetado || [])[i];
      if (real && v == null && b.projetado) v = b.projetado[i];
      const prev = num((b.sienge || [])[i]);
      somaPrev += prev;
      if (real) { realizado += num(v); previstoAteRef += prev; } else aRealizar += num(v);
      return { k, prev, valor: num(v), real };
    });
    const total = num((b.total || {}).sienge) || somaPrev;
    return { pontos, realizado, aRealizar, previstoAteRef, total, anterior: { prev: num(ant.sienge), valor: num(ant.realizado) } };
  }

  function resumo(reg) {
    const eco = serie(reg, "economico"), fin = serie(reg, "financeiro");
    const d = reg.dados || {}, f = d.fisico || {};
    const i = (d.meses || []).indexOf(reg.ref_mes);
    const nome = String(reg.obra_nome || reg.obra_cc).replace(/^\d+\s*-\s*/, "");
    return {
      cc: String(reg.obra_cc), nome, ref: reg.ref_mes, reg, eco, fin,
      orcado: eco.total, realizado: eco.realizado, aRealizar: eco.aRealizar, tendencia: eco.realizado + eco.aRealizar,
      pago: fin.realizado,
      fisReal: i >= 0 && f.real ? num(f.real[i]) : null, fisPlan: i >= 0 && f.sienge ? num(f.sienge[i]) : null
    };
  }

  // engenharia_acompanhamento usa o centro de custo do empreendimento (15300), o RAO às vezes o da obra (15312).
  function acompDe(o) {
    const A = est.acomp;
    if (A[o.cc]) return A[o.cc];
    const doNome = (/^(\d+)/.exec(String(o.reg.obra_nome || "")) || [])[1];
    if (doNome && A[doNome]) return A[doNome];
    const k = Object.keys(A).find((id) => id.slice(0, 3) === o.cc.slice(0, 3));
    return k ? A[k] : null;
  }

  /* ---- Etapas (só 13900) ---- */
  const ETAPAS = [
    ["TERRAPLENAGEM", "Terraplenagem"], ["DEMARCA", "Demarcação dos lotes"], ["GALERIA PLUVIAL", "Drenagem (galeria pluvial)"],
    ["REDE DE ESGOTO", "Rede de esgoto"], ["REDE DE ÁGUA", "Rede de água"], ["GUIAS E SARJETAS", "Guias e sarjetas"],
    ["SISTEMA VIÁRIO", "Pavimentação e sistema viário"], ["REDE ELÉTRICA", "Rede elétrica e iluminação"],
    ["AMBIENTAL", "Ambiental e paisagismo"], ["INFRAESTRUTURA COMPLEMENTAR", "Lazer e complementares"]
  ];
  function calcularEtapas(D) {
    const meses = D.meses || [];
    let i = meses.indexOf(D.mesPadrao);
    if (i < 0) i = meses.length - 1;
    const itens = [];
    (D.unidades || []).forEach((u) => (u.itens || []).forEach((it) => { if (it.grupo) itens.push(it); }));
    const lista = ETAPAS.map((e) => {
      const it = itens.find((x) => String(x.desc || "").toUpperCase().indexOf(e[0]) === 0);
      if (!it || !(num(it.total) > 0)) return null;
      let c = 0, pl = 0;
      // Contratado: tudo o que já foi contratado (inclui parcelas futuras dos contratos assinados).
      (it.c || []).forEach((v) => { c += num(v); });
      for (let j = 0; j <= Math.min(i, (it.p || []).length - 1); j++) pl += num(it.p[j]);
      // Economia do planejado: o que estava planejado até o mês do IDD menos o que foi contratado até lá.
      return { nome: e[1], orcado: num(it.total), comprometido: c, planejado: pl, economia: pl - c, pct: c / num(it.total) * 100 };
    }).filter(Boolean);
    const per = /(\d{2})\/(\d{2})\/(\d{4}).*?(\d{2})\/(\d{2})\/(\d{4})/.exec(String(D.periodoObra || ""));
    const tot = ((D.idt && D.idt.linhas) || []).find((l) => l.unidade === "Obra") || {};
    return { lista, mes: meses[i] || "", periodo: per ? { ini: `${per[3]}-${per[2]}-${per[1]}`, fim: `${per[6]}-${per[5]}-${per[4]}` } : null, medido: tot.medidoPct };
  }
  function carregarEtapas(cc) {
    if (cc !== "13900" || est.etapas[cc]) return;
    est.etapas[cc] = { carregando: true };
    const pronta = () => {
      const D = window.CustoObraDados;
      est.etapas[cc] = D && String(D.obra) === cc ? calcularEtapas(D) : { lista: [] };
      if (est.obra === cc) pintar();
    };
    if (window.CustoObraDados) { pronta(); return; }
    const s = document.createElement("script");
    s.src = "/js/engenharia/engenharia-custo-obra-dados.js";
    s.onload = pronta;
    s.onerror = () => { est.etapas[cc] = { lista: [], erro: true }; if (est.obra === cc) pintar(); };
    document.head.appendChild(s);
  }

  /* ---- telas ---- */
  function barra(p, cls) {
    return `<div class="ob-barra ${cls || ""}"><i style="width:${Math.max(0, Math.min(100, num(p)))}%"></i></div>`;
  }

  function htmlLista() {
    const l = est.obras.slice().sort((a, b) => a.cc.localeCompare(b.cc));
    if (!l.length) return `<div class="aviso"><b>Nenhuma obra com RAO</b>Os RAOs são enviados em Engenharia › Custo da obra no computador.</div>`;
    return `<p class="ob-dica">Toque numa obra para ver custo, pagamentos, prazo e etapas.</p>` + l.map((o) => {
      const pc = o.orcado ? o.realizado / o.orcado * 100 : 0;
      return `<button type="button" class="card ob-item" data-obra="${esc(o.cc)}">
        <div class="ob-item-top"><b>${esc(o.cc)} · ${esc(o.nome)}</b><span>›</span></div>
        <div class="ob-item-num"><span>Custo <b>${mi(o.orcado)}</b></span><span>Pago <b>${mi(o.pago)}</b></span>${o.fisReal != null ? `<span>Físico <b>${pct(o.fisReal, 0)}</b></span>` : ""}</div>
        ${barra(pc)}<small>${pct(pc, 0)} do custo realizado · RAO de ${ym(o.ref)}</small>
      </button>`;
    }).join("");
  }

  function prazoCorrido(o) {
    const a = acompDe(o);
    const ET = est.etapas[o.cc];
    const fim = (a && (a.cliente || a.tvo_cliente)) || (ET && ET.periodo && ET.periodo.fim) || "";
    const ini = (ET && ET.periodo && ET.periodo.ini) || ((o.reg.dados.meses || [])[0] ? o.reg.dados.meses[0] + "-01" : "");
    if (!(ini && fim && fim > ini)) return null;
    const hoje = new Date().toISOString().slice(0, 10);
    return { ini, fim, pct: Math.max(0, (Date.parse(hoje) - Date.parse(ini)) / (Date.parse(fim) - Date.parse(ini)) * 100) };
  }

  function htmlPrazo(o) {
    const a = acompDe(o);
    const datas = a ? [
      ["Infraestrutura", a.infra], ["Lazer", a.lazer], ["Entrega ao cliente", a.cliente], ["TVO cliente", a.tvo_cliente],
      ["Licença de operação (LO)", a.lo], ["Prazo do contrato (TVO)", a.tvo_contrato]
    ].filter((x) => x[1]) : [];
    const hoje = new Date().toISOString().slice(0, 10);
    const prox = datas.filter((x) => x[1] >= hoje).sort((x, y) => x[1].localeCompare(y[1]))[0];
    const pc = prazoCorrido(o);
    const tempo = pc ? `<div class="ob-tempo"><small>Início ${dataBr(pc.ini)} · entrega ao cliente ${dataBr(pc.fim)}</small></div>` : "";
    if (!datas.length && !tempo) return `<div class="card"><div class="vd-tit">Prazo</div><p class="ob-vazio">Datas ainda não cadastradas em Engenharia › Acompanhamento de obra.</p></div>`;
    return `<div class="card"><div class="vd-tit">Prazo de finalização</div>${tempo}
      <div class="ob-datas">${datas.map((x) => `<div class="${prox && x === prox ? "prox" : x[1] < hoje ? "passou" : ""}"><span>${esc(x[0])}${prox && x === prox ? " <i>próxima</i>" : ""}</span><b>${dataBr(x[1])}</b></div>`).join("")}</div></div>`;
  }

  function htmlEtapas(o) {
    const ET = est.etapas[o.cc];
    const tit = `<div class="vd-tit">Etapas e onde está a economia</div>`;
    if (o.cc !== "13900") return `<div class="card">${tit}<p class="ob-vazio">Detalhe por etapa ainda não cadastrado para esta obra.</p></div>`;
    if (!ET || ET.carregando) return `<div class="card">${tit}<p class="ob-vazio">Carregando etapas…</p></div>`;
    if (!ET.lista || !ET.lista.length) return `<div class="card">${tit}<p class="ob-vazio">Não foi possível ler as etapas desta obra.</p></div>`;
    const feitas = ET.lista.filter((e) => e.pct >= 99.95).length;
    const l = ET.lista.slice().sort((a, b) => b.economia - a.economia);
    const maior = Math.max(1, ...l.map((e) => Math.abs(e.economia)));
    const total = l.reduce((t, e) => t + e.economia, 0);
    const linha = (e) => {
      const w = Math.abs(e.economia) / maior * 50;
      const bom = e.economia >= 0;
      const emContratacao = e.pct < 90;
      return `<div class="ob-eco">
        <div class="ob-eco-top"><span>${e.pct >= 99.95 ? "✔ " : ""}${esc(e.nome)}${emContratacao ? ` <i>em contratação</i>` : ""}</span><b class="${bom ? "bom" : "ruim"}">${bom ? "+" : "−"}${mi(Math.abs(e.economia))}</b></div>
        <div class="ob-eco-barra"><i class="${bom ? "bom" : "ruim"}" style="${bom ? "left:50%" : "right:50%"};width:${w.toFixed(1)}%"></i></div>
        <small>Contratado ${mi(e.comprometido)} de ${mi(e.planejado)} planejado · ${pct(Math.min(e.pct, 999), 0)} do orçado</small>
      </div>`;
    };
    return `<div class="card">${tit}
      <p class="ob-nota ob-eco-sub">${feitas} de ${ET.lista.length} etapas 100% contratadas. Verde = economia (contratou abaixo do planejado); vermelho = estouro.</p>
      ${l.map(linha).join("")}
      <div class="ob-eco-tot"><span>Total das etapas</span><b class="${total >= 0 ? "bom" : "ruim"}">${total >= 0 ? "economia de " : "estouro de "}${mi(Math.abs(total))}</b></div>
      <small class="ob-nota">Planejado até ${esc(String(ET.mes).toLowerCase())}; contratado = total dos contratos já fechados (IDD do Sienge)${ET.medido != null ? ` · medido da obra: ${pct(ET.medido, 1)}` : ""}. "Em contratação": menos de 90% do orçado contratado, a economia ainda pode mudar.</small></div>`;
  }

  function htmlObra(o) {
    const G = window.IntegraCelularGraf;
    const desvio = o.orcado - o.tendencia;
    const pc = prazoCorrido(o);
    const pcR = o.orcado ? o.realizado / o.orcado * 100 : null;
    const pcP = o.orcado ? o.pago / o.orcado * 100 : null;
    const verde = [[Infinity, "#1b8253"]];
    const gauge = (v, opts, kpi) => `<div class="card ob-gv">${G ? G.velocimetro(v, opts) : ""}<div class="ob-gv-kpi">${kpi}</div></div>`;
    const atrasoFis = o.fisReal != null && o.fisPlan != null ? o.fisPlan - o.fisReal : null;
    return `<button type="button" class="ob-voltar" id="ob-voltar">‹ Todas as obras</button>
      <h2 class="ob-tit">${esc(o.cc)} · ${esc(o.nome)}</h2>
      <div class="ob-gvs">
        ${gauge(o.fisReal, { rotulo: "Avanço físico", marca: o.fisPlan, faixas: [[Infinity, atrasoFis != null && atrasoFis > 2 ? "#f59e0b" : "#1b8253"]] },
          o.fisPlan != null ? `planejado <b>${pct(o.fisPlan, 1)}</b>` : "")}
        ${gauge(pcR, { rotulo: "Custo realizado", faixas: verde }, `<b>${mi(o.realizado)}</b> de ${mi(o.orcado)}`)}
        ${gauge(pcP, { rotulo: "Pago", faixas: verde }, `<b>${mi(o.pago)}</b> pagos`)}
        ${gauge(pc ? pc.pct : null, { rotulo: "Prazo corrido", faixas: [[90, "#1b8253"], [100, "#f59e0b"], [Infinity, "#dc2626"]] },
          pc ? `entrega <b>${dataBr(pc.fim)}</b>` : "sem data de entrega")}
      </div>
      <div class="ob-faixa ${desvio >= 0 ? "bom" : "ruim"}">Tendência <b>${mi(o.tendencia)}</b> · ${desvio >= 0 ? "economia" : "estouro"} de <b>${mi(Math.abs(desvio))}</b> sobre o orçado · a realizar ${mi(o.aRealizar)}</div>
      ${htmlEtapas(o)}
      <div class="card"><div class="vd-tit">Planejado × realizado (acumulado)</div><div class="ob-graf-box"><canvas id="ob-chart"></canvas></div>
        <small class="ob-nota">Linha tracejada: projeção dos próximos meses.</small></div>
      ${htmlPrazo(o)}
      <p class="ob-rodape">Base: RAO de ${ym(o.ref)} (Engenharia › Custo da obra).</p>`;
  }

  function desenharGrafico(o) {
    if (est.grafico) { try { est.grafico.destroy(); } catch (e) {} est.grafico = null; }
    const cv = est.raiz && est.raiz.querySelector("#ob-chart");
    if (!cv || typeof window.Chart !== "function") return;
    const s = o.eco;
    const usados = s.pontos.filter((p) => p.prev || p.valor || p.real);
    let ap = s.anterior.prev, av = s.anterior.valor;
    const plan = [], real = [], proj = [];
    usados.forEach((p, i) => {
      ap += p.prev; av += p.valor;
      plan.push(Math.round(ap));
      real.push(p.real ? Math.round(av) : null);
      const ultimoReal = p.real && !(usados[i + 1] && usados[i + 1].real);
      proj.push(!p.real || ultimoReal ? Math.round(av) : null);
    });
    const fmt = (v) => (!v ? "0" : v >= 1e6 ? (v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mi" : Math.round(v / 1e3) + " mil");
    est.grafico = new window.Chart(cv.getContext("2d"), {
      type: "line",
      data: {
        labels: usados.map((p) => ym(p.k)),
        datasets: [
          { label: "Planejado", data: plan, borderColor: "#94a3b8", backgroundColor: "#94a3b8", pointRadius: 0, borderWidth: 2, tension: 0.2 },
          { label: "Realizado", data: real, borderColor: "#105436", backgroundColor: "#105436", pointRadius: 0, borderWidth: 2.5, tension: 0.2 },
          { label: "Projetado", data: proj, borderColor: "#1b8253", backgroundColor: "#1b8253", borderDash: [5, 4], pointRadius: 0, borderWidth: 2, tension: 0.2 }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
        plugins: { legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 11 } } },
          tooltip: { callbacks: { label: (c) => c.raw == null ? null : `${c.dataset.label}: ${rs(c.raw)}` } } },
        scales: { x: { grid: { display: false }, ticks: { font: { size: 10 }, maxRotation: 0, autoSkip: true, maxTicksLimit: 6 } },
          y: { beginAtZero: true, ticks: { font: { size: 10 }, callback: fmt } } }
      }
    });
  }

  function pintar() {
    const raiz = est.raiz;
    if (!raiz) return;
    if (est.grafico) { try { est.grafico.destroy(); } catch (e) {} est.grafico = null; }
    if (!est.obras) {
      raiz.innerHTML = est.carregando ? `<div class="carregando"><div class="giro"></div>Buscando as obras…</div>`
        : `<div class="aviso"><b>Não foi possível carregar</b>${esc(est.erro)}<br><br><button type="button" class="btn" id="ob-de-novo">Tentar de novo</button></div>`;
      const b = raiz.querySelector("#ob-de-novo");
      if (b) b.onclick = carregar;
      return;
    }
    const o = est.obra && est.obras.find((x) => x.cc === est.obra);
    if (!o) {
      raiz.innerHTML = htmlLista();
      raiz.querySelectorAll("[data-obra]").forEach((b) => { b.onclick = () => { est.obra = b.getAttribute("data-obra"); carregarEtapas(est.obra); pintar(); window.scrollTo(0, 0); }; });
      return;
    }
    raiz.innerHTML = htmlObra(o);
    raiz.querySelector("#ob-voltar").onclick = () => { est.obra = ""; pintar(); };
    desenharGrafico(o);
  }

  function abrir(raiz) {
    est.raiz = raiz;
    if (est.obras) { pintar(); return; }
    carregar();
  }

  window.IntegraCelularObras = { abrir, _est: est, _resumo: resumo, _calcularEtapas: calcularEtapas };
})();
