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

  const est = { raiz: null, carregando: false, recalculando: false, dados: null, erro: "", filtro: "", busca: "", abertos: {}, minAtraso: 0, mes: "", grafico: null, motivo: "", prazo: "", aberto: "", pode: false, enviando: false };
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const int = (n) => Math.round(Number(n) || 0).toLocaleString("pt-BR");
  const rs = (n) => (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
  const dm = (iso) => (iso ? String(iso).slice(8, 10) + "/" + String(iso).slice(5, 7) : "");
  const dobra = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();

  const FILTROS = [
    { id: "z", nome: "0% pago", f: (t) => t.tipo === "z" },
    { id: "w", nome: "Devendo entrada (15+ dias)", f: (t) => t.tipo === "w" },
    { id: "nex", nome: "NEX em andamento", f: (t) => !!t.nex },
    { id: "susp", nome: "Cláusula suspensiva", f: (t) => !!t.susp },
    { id: "prorr", nome: "Prorrogados", f: (t) => !!t.prorrog }
  ];
  // 13/12/2026: motivos da prorrogação da suspensão (mesma lista de lib/risco-cancelamento-core.js).
  const MOTIVOS = [
    ["divergencia", "Divergência no contrato"],
    ["boleto", "Problema com o boleto"],
    ["potencial", "Cliente com potencial de pagamento"],
    ["compensacao", "Pagamento em compensação (PIX/Webro)"],
    ["reneg", "Renegociação em andamento"],
    ["cadastro", "Erro no cadastro do cliente"],
    ["outro", "Outro"]
  ];
  const nomeMotivo = (id) => (MOTIVOS.find((m) => m[0] === id) || [id, id || "—"])[1];
  const chaveLote = (t) => String(t.customerId || "") + "|" + String(t.titulo || t.unidade || "");
  const dmy = (iso) => (iso ? dm(iso) + "/" + String(iso).slice(0, 4) : "");
  const SERIES = [
    { tipo: "z", nome: "0% pago", cor: "#dc2626" },
    { tipo: "w", nome: "Devendo entrada (15+ dias)", cor: "#f59e0b" }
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
      est.lidoEm = Date.now();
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

  function prazoDe(t) {
    const cls = t.dias == null ? "" : t.dias <= 0 ? "ja" : t.dias <= 30 ? "d30" : "";
    const quando = t.dias == null ? "sem data" : t.dias <= 0 ? (t.susp ? "Já pode suspender" : "Já pode distratar") : `${t.estimado ? "≈ " : ""}${dm(t.cancela)}`;
    const rotulo = t.dias == null || t.dias <= 0 ? "" : t.susp ? "Pode suspender em" : "Pode distratar em";
    const falta = t.dias == null ? "" : t.dias <= 0 ? (t.dias < 0 ? `prazo venceu há ${int(-t.dias)} dia${t.dias === -1 ? "" : "s"}` : "prazo vence hoje") : `daqui a ${int(t.dias)} dia${t.dias === 1 ? "" : "s"}`;
    return { cls, quando, rotulo, falta };
  }

  function selos(t) {
    const tag = t.tipo === "z" ? `<i class="rk-t z">0% pago</i>` : `<i class="rk-t w">Entrada</i>`;
    const extra = t.prorrog ? `<i class="rk-t pr">Prorrogada até ${dm(t.prorrog.ate)}</i>`
      : t.susp ? `<i class="rk-t susp">Cláusula</i>`
      : t.nex === "entregue" ? `<i class="rk-t nex">NEX entregue ${dm(t.nexData)}</i>`
      : t.nex === "enviada" ? `<i class="rk-t nex">NEX enviada ${dm(t.nexData)}</i>` : "";
    return tag + extra;
  }

  // Linha fechada: unidade + cliente, selos e o prazo à direita. Tocar abre a ficha em blocos (um lote por vez).
  function linhaLote(t) {
    const k = chaveLote(t);
    const pz = prazoDe(t);
    const aberto = est.aberto === k;
    return `<div class="rk-lote-box${aberto ? " aberto" : ""}" data-lote-box="${esc(k)}">
      <button type="button" class="rk-lote ${pz.cls}" data-lote="${esc(k)}">
        <span class="rk-lote-tx"><b>${esc(t.unidade || "—")}</b><span>${esc(t.cliente || "")}</span>${t.corretor ? `<span class="rk-lote-cor">Corretor: ${esc(t.corretor)}</span>` : ""}<span class="rk-selos">${selos(t)}</span></span>
        <span class="rk-lote-dt">${pz.rotulo ? `<small class="rk-dt-rot">${pz.rotulo}</small>` : ""}<b>${esc(pz.quando)}</b>${pz.falta ? `<small>${pz.falta}</small>` : ""}</span>
      </button>
      ${aberto ? fichaLote(t) : ""}
    </div>`;
  }

  // Ficha do lote aberto: Prazo / Financeiro / Venda / Ações.
  function fichaLote(t) {
    const nex = t.nex === "entregue" ? `NEX entregue em ${dmy(t.nexData)}` : t.nex === "enviada" ? `NEX enviada em ${dmy(t.nexData)}` : t.susp ? "Cláusula suspensiva (sem NEX)" : "NEX ainda não enviada";
    const pr = t.prorrog;
    const prTxt = pr ? `<div class="rk-ficha-pr"><b>Prorrogada até ${dmy(pr.ate)}</b><span>${esc(pr.motivo === "outro" ? (pr.detalhe || "Outro") : (pr.motivoTxt || nomeMotivo(pr.motivo)))}${pr.motivo !== "outro" && pr.detalhe ? " · " + esc(pr.detalhe) : ""}</span><small>por ${esc(pr.por || "—")}${pr.n > 1 ? ` · ${int(pr.n)}ª prorrogação` : ""}</small></div>` : "";
    const pct = t.pctPago == null ? null : Math.max(0, Math.min(100, Number(t.pctPago) || 0));
    const fin = [
      ["Em atraso", Number(t.valor) ? rs(t.valor) : "—", "neg"],
      ["Dias de atraso", t.atraso != null ? int(t.atraso) : "—", ""],
      ["Pago do contrato", pct == null ? "—" : pct.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%", ""],
      ["Parcelas", t.parcelas ? int(t.parcelas) + "x" : "—", ""]
    ].map((x) => `<div class="${x[2]}"><small>${x[0]}</small><b>${x[1]}</b></div>`).join("");
    const venda = [
      ["Corretor", t.corretor || "não informado no Sienge"], ["Empresa", t.empresa], ["Título", t.titulo], ["Contrato", t.contratoId], ["Data da venda", t.dataVenda ? t.dataVenda.split("-").reverse().join("/") : ""]
    ].filter((x) => x[1]).map((x) => `<div><small>${x[0]}</small><span>${esc(x[1])}</span></div>`).join("");
    const acao = t.susp && est.pode
      ? `<div class="rk-ficha-bl"><div class="rk-ficha-tit">Ações</div><button type="button" class="btn rk-prorr-btn" data-prorrogar="${esc(chaveLote(t))}">${pr ? "Prorrogar mais 7 dias úteis" : "Prorrogar suspensão (7 dias úteis)"}</button></div>` : "";
    return `<div class="rk-ficha">
      <div class="rk-ficha-bl"><div class="rk-ficha-tit">Andamento</div>
        <p class="rk-ficha-nex">${esc(nex)}${t.estimado ? " · data do distrato estimada" : ""}</p>${prTxt}</div>
      <div class="rk-ficha-bl"><div class="rk-ficha-tit">Financeiro</div><div class="rk-ficha-grade">${fin}</div>
        ${pct != null ? `<div class="rk-ficha-barra"><i style="width:${pct}%"></i></div>` : ""}</div>
      <div class="rk-ficha-bl"><div class="rk-ficha-tit">Venda</div><div class="rk-ficha-venda">${venda}</div></div>
      ${acao}
    </div>`;
  }

  // Folha para escolher o motivo e prorrogar (POST /api/risco-cancelamento?acao=prorrogar).
  function abrirFolha(t) {
    const velha = document.getElementById("rk-folha");
    if (velha) velha.remove();
    const f = document.createElement("div");
    f.id = "rk-folha";
    f.className = "rk-folha-fundo";
    f.innerHTML = `<div class="rk-folha" role="dialog" aria-label="Prorrogar suspensão">
      <b class="rk-folha-tit">Prorrogar suspensão</b>
      <p class="rk-folha-sub">${esc(t.unidade || "")} · ${esc(t.emp || "")}<br>A suspensão fica para depois de 7 dias úteis${t.prorrog ? ` além de ${dmy(t.prorrog.ate)}` : ""}. Fica registrado em Ocorrências e Promessas.</p>
      <div class="rk-folha-motivos">${MOTIVOS.map((m) => `<label><input type="radio" name="rk-motivo" value="${m[0]}"><span>${esc(m[1])}</span></label>`).join("")}</div>
      <textarea id="rk-detalhe" rows="3" maxlength="500" placeholder="Detalhe (opcional)"></textarea>
      <p class="rk-folha-erro" id="rk-folha-erro"></p>
      <div class="rk-folha-bts"><button type="button" class="btn sec" id="rk-folha-x">Cancelar</button><button type="button" class="btn" id="rk-folha-ok" disabled>Prorrogar</button></div>
    </div>`;
    document.body.appendChild(f);
    const ok = f.querySelector("#rk-folha-ok");
    const det = f.querySelector("#rk-detalhe");
    const erro = f.querySelector("#rk-folha-erro");
    const motivo = () => { const r = f.querySelector('input[name="rk-motivo"]:checked'); return r ? r.value : ""; };
    const conferir = () => {
      const m = motivo();
      det.placeholder = m === "outro" ? "Descreva o motivo (obrigatório)" : "Detalhe (opcional)";
      ok.disabled = !m || (m === "outro" && det.value.trim().length < 5);
    };
    f.querySelectorAll('input[name="rk-motivo"]').forEach((r) => { r.onchange = conferir; });
    det.oninput = conferir;
    const fechar = () => f.remove();
    f.querySelector("#rk-folha-x").onclick = fechar;
    f.onclick = (e) => { if (e.target === f) fechar(); };
    ok.onclick = async () => {
      if (est.enviando) return;
      est.enviando = true; ok.disabled = true; ok.textContent = "Gravando…"; erro.textContent = "";
      try {
        const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
        const h = { "Content-Type": "application/json" };
        if (token) h["X-Integra-Token"] = token;
        const r = await fetch("/api/risco-cancelamento?acao=prorrogar", { method: "POST", headers: h, body: JSON.stringify({ customerId: t.customerId, titulo: t.titulo, motivo: motivo(), detalhe: det.value.trim() }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error(j.error || ("Servidor respondeu " + r.status));
        const itens = (est.dados && est.dados.itens) || [];
        const i = itens.findIndex((x) => chaveLote(x) === chaveLote(t));
        if (i >= 0) itens[i] = Object.assign({}, itens[i], j.item);
        fechar();
        pintar();
      } catch (e) {
        erro.textContent = (e && e.message) || String(e);
        ok.textContent = "Prorrogar"; conferir();
      }
      est.enviando = false;
    };
  }

  async function conferirPode() {
    try {
      const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
      const r = await fetch("/api/risco-cancelamento?acao=pode", { headers: token ? { "X-Integra-Token": token } : {} });
      const j = await r.json().catch(() => ({}));
      const antes = est.pode;
      est.pode = !!(r.ok && j.pode);
      if (antes !== est.pode && est.aberto) pintar();
    } catch (e) {}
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
    // 22/12/2026: entrada Webro só com 15+ dias (mesma regra do servidor), mesmo se a lista guardada for de antes da regra.
    const todos = (D.itens || []).filter((t) => !t.subj && t.tipo !== "n" && !(t.tipo === "w" && (Number(t.atraso) || 0) < 15)).map((t) => Object.assign({}, t, { dias: diasAte(t.cancela) }));
    const cols = colunas();
    // 23/12/2026 (Israel): com "Devendo entrada (15+ dias)" a régua começa em 15 dias, anda de 15 em 15 e vai até o maior atraso da entrada.
    const rEnt = est.filtro === "w";
    const rMin = rEnt ? 15 : 0, rPasso = rEnt ? 15 : 5;
    const rMax = rEnt ? Math.max(60, Math.ceil(Math.max(0, ...todos.filter((t) => t.tipo === "w").map((t) => Number(t.atraso) || 0)) / 15) * 15) : 180;
    if (rEnt && est.minAtraso && est.minAtraso < rMin) est.minAtraso = 0;
    const rTxt = (v) => (!v || v <= rMin) ? (rEnt ? "15 dias (todos)" : "todos") : int(v) + " dias";
    const comAtraso = est.minAtraso ? todos.filter((t) => (Number(t.atraso) || 0) >= est.minAtraso) : todos;
    const q = dobra(est.busca).trim();
    const base0 = q ? comAtraso.filter((t) => [t.emp, t.unidade, t.cliente, t.empresa].some((x) => dobra(x).indexOf(q) >= 0)) : comAtraso;
    const fAt = FILTROS.find((f) => f.id === est.filtro);
    const base1 = fAt ? base0.filter(fAt.f) : base0;
    if (est.filtro !== "prorr") est.motivo = "";
    const base = est.motivo ? base1.filter((t) => t.prorrog && (t.prorrog.motivo || "outro") === est.motivo) : base1;
    const lista = est.mes ? base.filter((t) => colunaDe(t, cols) === est.mes) : base;
    const colMes = cols.find((c) => c.id === est.mes);
    const valor = lista.reduce((s, t) => s + (Number(t.valor) || 0), 0);

    const em = new Date(D.calculadoEm);
    const hojeTxt = new Date().toDateString() === em.toDateString() ? "hoje" : em.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
    const quando = `Atualizado ${hojeTxt} às ${em.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;

    // Sub-chips por motivo (com o filtro Prorrogados ligado); o "Outro" mostra o texto escrito.
    const prorrs = base0.filter((t) => t.prorrog);
    const subChips = est.filtro === "prorr" && prorrs.length ? `<div class="rk-chips rk-sub">${MOTIVOS.map((m) => {
      const n = prorrs.filter((t) => (t.prorrog.motivo || "outro") === m[0]).length;
      return n ? `<button type="button" class="rk-chip${est.motivo === m[0] ? " on" : ""}" data-motivo="${m[0]}">${esc(m[1])} <b>${int(n)}</b></button>` : "";
    }).join("")}</div>${est.motivo === "outro" ? `<ul class="rk-outros">${prorrs.filter((t) => t.prorrog.motivo === "outro").map((t) => `<li><b>${esc(t.unidade)}</b> ${esc(t.prorrog.detalhe || "")}</li>`).join("")}</ul>` : ""}` : "";
    // 13/12/2026: cartão de alerta por prazo (o verde não combinava com risco). Os tipos ficam nos chips de filtro abaixo.
    const PRAZOS = [
      { id: "ja", nome: "Já podem cair", cls: "ja", f: (t) => t.dias != null && t.dias <= 0 },
      { id: "30", nome: "Em até 30 dias", cls: "d30", f: (t) => t.dias != null && t.dias > 0 && t.dias <= 30 },
      { id: "90", nome: "De 31 a 90 dias", cls: "d90", f: (t) => t.dias != null && t.dias > 30 && t.dias <= 90 },
      { id: "mais", nome: "Depois de 90 dias", cls: "dmais", f: (t) => t.dias == null || t.dias > 90 }
    ];
    const fPrazo = PRAZOS.find((x) => x.id === est.prazo);
    const faixas = PRAZOS.map((x) => { const l = lista.filter(x.f); return Object.assign({ n: l.length, v: l.reduce((s, t) => s + (Number(t.valor) || 0), 0) }, x); });
    const totN = Math.max(1, lista.length);
    const nSusp = lista.filter((t) => t.susp).length;
    const nProrr = lista.filter((t) => t.prorrog).length;
    const heroHtml = `<section class="rk-top">
      <div class="rk-top-cab"><span class="rk-top-ic">⚠️</span><div><small>Lotes em risco de distrato${colMes ? " · " + esc(colMes.nome) : ""}${fAt ? " · " + esc(fAt.nome) : ""}</small>
        <div class="rk-top-num"><b>${int(lista.length)}</b><span>${lista.length === 1 ? "lote" : "lotes"}</span><em>${rs(valor)} em atraso</em></div></div></div>
      <div class="rk-top-barra">${faixas.filter((x) => x.n).map((x) => `<i class="${x.cls}" style="width:${(x.n / totN * 100).toFixed(1)}%"></i>`).join("")}</div>
      <div class="rk-top-faixas">${faixas.map((x) => `<button type="button" class="rk-faixa ${x.cls}${est.prazo === x.id ? " on" : ""}" data-prazo="${x.id}"${x.n ? "" : " disabled"}>
        <span class="rk-faixa-bola"></span><span class="rk-faixa-nome">${x.nome}</span><b>${int(x.n)}</b><small>${x.n ? rs(x.v) : "—"}</small><span class="rk-faixa-seta">${x.n ? "›" : ""}</span></button>`).join("")}</div>
      ${nSusp || nProrr ? `<div class="rk-top-pe">${nSusp ? `<button type="button" data-f="susp">${int(nSusp)} com cláusula suspensiva</button>` : ""}${nProrr ? `<button type="button" data-f="prorr">${int(nProrr)} ${nProrr === 1 ? "prorrogado" : "prorrogados"}</button>` : ""}</div>` : ""}
    </section>`;
    const chips = FILTROS.map((f) => `<button type="button" class="rk-chip${est.filtro === f.id ? " on" : ""}" data-f="${f.id}">${esc(f.nome)} <b>${int(base0.filter(f.f).length)}</b></button>`).join("");

    const listaPrazo = fPrazo ? lista.filter(fPrazo.f) : lista;
    const grupos = {};
    listaPrazo.forEach((t) => { const k = t.emp || t.cc || "N/D"; (grupos[k] = grupos[k] || []).push(t); });
    const ord = (t) => (t.dias == null ? 9e9 : t.dias);
    const emps = Object.keys(grupos).sort((a, b) => grupos[b].length - grupos[a].length || a.localeCompare(b, "pt-BR"));
    const linhas = emps.map((k) => {
      const l = grupos[k].sort((a, b) => ord(a) - ord(b));
      const nJa = l.filter((t) => t.dias != null && t.dias <= 0).length;
      const n30 = l.filter((t) => t.dias != null && t.dias > 0 && t.dias <= 30).length;
      const aberto = !!est.abertos[k] || (q && emps.length <= 3) || (est.filtro === "prorr" && emps.length <= 3);
      const sinal = nJa ? "ja" : n30 ? "d30" : "";
      return `<div class="rk-emp-box">
        <button type="button" class="rk-emp-lin" data-emp="${esc(k)}"><span class="rk-bola ${sinal}"></span><span class="rk-emp-nome">${esc(k)}</span><b class="rk-emp-n">${int(l.length)}</b><span class="rk-seta">${aberto ? "▴" : "▾"}</span></button>
        ${aberto ? `<div class="rk-lotes">${l.map(linhaLote).join("")}</div>` : ""}
      </div>`;
    }).join("");

    raiz.innerHTML = `
      ${heroHtml}
      <div class="vd-barra"><span>${esc(quando)}</span><button type="button" id="rk-recalc">${est.recalculando ? "Calculando…" : "Atualizar"}</button></div>
      <div class="rk-chips">${chips}</div>${subChips}
      <div class="vd-busca"><input type="search" id="rk-busca" placeholder="Buscar empreendimento, cliente ou lote" value="${esc(est.busca)}" autocomplete="off">${est.busca ? `<button type="button" id="rk-limpar" aria-label="Limpar busca">✕</button>` : ""}</div>
      <div class="card rk-atraso">
        <label for="rk-min">Atraso mínimo: <b id="rk-min-v">${rTxt(est.minAtraso)}</b></label>
        <input type="range" id="rk-min" min="${rMin}" max="${rMax}" step="${rPasso}" value="${Math.max(rMin, Math.min(rMax, est.minAtraso || rMin))}">
        ${rEnt ? `<div class="rk-regua-marcas">${Array.from({ length: (rMax - rMin) / rPasso + 1 }, (_, i) => rMin + i * rPasso).filter((v, i, a) => a.length <= 7 || i === 0 || i === a.length - 1).map((v) => `<span>${v}</span>`).join("")}</div>` : ""}
        <small>${est.minAtraso ? `${int(lista.length)} ${lista.length === 1 ? "lote" : "lotes"} com ${int(est.minAtraso)} dias ou mais de atraso${lista.length !== comAtraso.length ? ` (${int(comAtraso.length)} sem os filtros)` : ""}` : "Arraste para ver só quem tem mais dias de atraso"}</small>
      </div>
      <div class="card rk-graf"><div class="vd-tit">Quantos podem cair por mês${fPrazo ? ` <small class="rk-graf-filtro">${esc(fPrazo.nome)} <button type="button" data-prazo="${fPrazo.id}">✕</button></small>` : ""}</div><div class="rk-graf-box"><canvas id="rk-chart"></canvas></div>
        <small class="rk-graf-dica">${colMes ? `Mostrando só ${esc(colMes.nome)}. <button type="button" id="rk-mes-x">Ver todos os meses</button>` : ""}</small></div>
      <div class="card rk-emps" id="rk-emps">${fPrazo ? `<div class="rk-emps-filtro"><span>Mostrando: <b>${esc(fPrazo.nome)}</b> · ${int(listaPrazo.length)} ${listaPrazo.length === 1 ? "lote" : "lotes"}</span><button type="button" data-prazo="${fPrazo.id}">✕ Ver todos</button></div>` : ""}${linhas || `<p class="rk-vazio">Nenhum lote com esse filtro.</p>`}</div>
      <details class="rk-regra"><summary>Como a data é prevista</summary>
        0% pago = sinal não pago. Entrada = parcela de entrada Webro em atraso. NEX (notificação extrajudicial) entregue: cai 30 dias depois da entrega; NEX enviada: ≈ 45 dias depois do envio; sem NEX: a carta sai aos 31 dias de atraso e cai ≈ 45 dias depois. Cláusula suspensiva: suspende quando o atraso do sinal chega ao prazo do contrato. Sub judice fica fora. Prorrogação: o gerente comercial adia a suspensão por 7 dias úteis, com motivo. Mesma regra do relatório de início de contratos.<br>NEX = notificação extrajudicial: a carta que avisa o cliente que o contrato será cancelado se a dívida não for paga no prazo.
      </details>`;

    raiz.querySelector("#rk-recalc").onclick = recalcular;
    desenharGrafico(fPrazo ? base.filter(fPrazo.f) : base, cols);
    const mesX = raiz.querySelector("#rk-mes-x");
    if (mesX) mesX.onclick = () => { est.mes = ""; pintar(); };
    const min = raiz.querySelector("#rk-min");
    min.oninput = () => { const v = raiz.querySelector("#rk-min-v"); if (v) v.textContent = rTxt(+min.value); };
    min.onchange = () => { est.minAtraso = +min.value > rMin ? +min.value : 0; pintar(); };
    raiz.querySelectorAll("[data-f]").forEach((b) => { b.onclick = () => { const f = b.getAttribute("data-f"); est.filtro = est.filtro === f ? "" : f; pintar(); }; });
    raiz.querySelectorAll("[data-prazo]").forEach((b) => { b.onclick = () => { const v = b.getAttribute("data-prazo"); est.prazo = est.prazo === v ? "" : v; pintar();
      // 15/12/2026: o toque na faixa leva direto à lista filtrada.
      if (est.prazo) { const l = raiz.querySelector(".rk-graf"); if (l) l.scrollIntoView({ behavior: "smooth", block: "start" }); }
    }; });
    raiz.querySelectorAll("[data-motivo]").forEach((b) => { b.onclick = () => { const m = b.getAttribute("data-motivo"); est.motivo = est.motivo === m ? "" : m; pintar(); }; });
    ligarLotes(raiz, todos);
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

  // Toque no lote troca só o quadro dele (sem repintar a tela inteira).
  function ligarLotes(raiz, todos) {
    const porChave = {};
    todos.forEach((t) => { porChave[chaveLote(t)] = t; });
    const ligar = (box) => {
      const bt = box.querySelector("[data-lote]");
      if (bt) bt.onclick = () => {
        const k = bt.getAttribute("data-lote");
        const antes = est.aberto;
        est.aberto = antes === k ? "" : k;
        [antes, est.aberto].filter(Boolean).forEach((kk) => {
          const el = raiz.querySelector(`[data-lote-box="${CSS.escape(kk)}"]`);
          if (!el || !porChave[kk]) return;
          const tmp = document.createElement("div");
          tmp.innerHTML = linhaLote(porChave[kk]).trim();
          const novo = tmp.firstChild;
          el.replaceWith(novo);
          ligar(novo);
        });
      };
      const pr = box.querySelector("[data-prorrogar]");
      if (pr) pr.onclick = () => { const t = porChave[pr.getAttribute("data-prorrogar")]; if (t) abrirFolha(t); };
    };
    raiz.querySelectorAll("[data-lote-box]").forEach(ligar);
  }

  function abrir(raiz) {
    est.raiz = raiz;
    if (!window.DadosNucleo) { est.erro = "Banco do Integra não carregou. Atualize o app."; pintar(); return; }
    pintar();
    // 12/12/2026: com o documento lido pela Home há menos de 10 min, a tela já abre pintada e só atualiza por trás.
    if (!(est.dados && est.lidoEm && Date.now() - est.lidoEm < 10 * 60e3)) carregar();
    conferirPode();
  }

  window.IntegraCelularRisco = { abrir, _est: est };
})();
