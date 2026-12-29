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
    busca: "", ordem: { campo: "saldo", desc: true },
    // 10/12/2026: filtros (ficam escondidos atrás do botão Filtros) e perfil das vendas/distratos de um empreendimento.
    filtrosAbertos: false, fEmpresa: "", fCidade: "", fEmp: "", perfil: null, clientes: {}, relFin: {}, lendoPerfil: false, vencFeito: {},
    // 10/12/2026: atraso de hoje por lote (aging), lista do Risco e filtros do perfil (toque numa barra filtra as outras).
    atrasoLote: {}, risco: null, pfSel: {}, avisar: false };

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
        // 10/12/2026: junta a mensagem do Sienge ao erro (antes só aparecia o código, ex.: 422).
        let detalhe = "";
        try {
          const tx = (await r.text()) || "";
          let j = null; try { j = JSON.parse(tx); } catch (e) {}
          detalhe = String((j && (j.clientMessage || j.developerMessage || j.message || j.error)) || tx).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300);
        } catch (e) {}
        ultimo = new Error("Sienge respondeu " + r.status + (detalhe ? " — " + detalhe : ""));
        ultimo.status = r.status;
        ultimo.detalhe = detalhe;
        if (!(r.status === 429 || r.status >= 500) || i === max - 1) break;
        await new Promise((ok) => setTimeout(ok, 1500 * (i + 1)));
      }
      throw ultimo;
    };
  }

  const C = () => window.ComercialApp;
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const int = (n) => Math.round(Number(n) || 0).toLocaleString("pt-BR");
  /* 16/12/2026: botão "Unidades | VGV". No VGV, a mesma conta do painel (ComercialApp.aggregate) soma o valor de venda
     de cada contrato (ComercialApp.vgvDe, o VGV do Dashboard Comercial) no lugar da quantidade de lotes. */
  const CHAVE_MODO = "integra-celular-vendas-modo";
  let modo = "un";
  try { modo = localStorage.getItem(CHAVE_MODO) === "vgv" ? "vgv" : "un"; } catch (e) {}
  const ehVgv = () => modo === "vgv";
  const rCurto = (v) => { v = Number(v) || 0; const a = Math.abs(v), s = v < 0 ? "-" : "";
    return a >= 1e6 ? s + "R$ " + (a / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " mi"
      : a >= 1e3 ? s + "R$ " + Math.round(a / 1e3).toLocaleString("pt-BR") + " mil" : s + "R$ " + Math.round(a).toLocaleString("pt-BR"); };
  const fv = (n) => (ehVgv() ? rCurto(n) : int(n));
  function agregar(A) {
    if (!ehVgv() || typeof A.vgvDe !== "function") return A.aggregate();
    const orig = A.contractQty;
    A.contractQty = (c) => A.vgvDe(c);
    try { return A.aggregate(); } finally { A.contractQty = orig; }
  }

  // inverter: para distratos, subir é ruim (vermelho).
  // 29/12/2026 (pedido do Israel): um placar só (vendas, distratos e saldo × período e ano) no lugar dos 3 cartões altos.
  function vdPlacar(linhas, per, rotAno, fmt, temAnt, ant) {
    // 29/12/2026 (pedido do Israel): três números grandes e coloridos do período, comparação discreta (sem %), e o ano numa faixa.
    const [V, D, S] = linhas;
    const sn = (n) => (n > 0 ? "+" : "") + fmt(n);
    const perAnt = String(per).replace(/(\d{4}|\d{2})$/, (m) => (m.length === 4 ? String(ant) : String(ant).slice(2)));
    const cmp = (v, f) => (temAnt ? `<em>${perAnt}: ${f(v)}</em>` : "");
    const ic = { v: '<svg viewBox="0 0 24 24"><path d="M4 17l6-6 4 4 6-7"/><path d="M15 8h5v5"/></svg>', d: '<svg viewBox="0 0 24 24"><path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>', s: '<svg viewBox="0 0 24 24"><path d="M5 12l4 4L19 6"/></svg>' };
    return `<div class="vt-cab">${per}</div><div class="vd-tiles">
      <div class="vt vt-v"><span class="vt-ic">${ic.v}</span><b>${fmt(V.p)}</b><small>${V.p === 1 ? "venda" : "vendas"}</small>${cmp(V.pa, fmt)}</div>
      <div class="vt vt-d"><span class="vt-ic">${ic.d}</span><b>${fmt(D.p)}</b><small>${D.p === 1 ? "distrato" : "distratos"}</small>${cmp(D.pa, fmt)}</div>
      <div class="vt vt-s"><span class="vt-ic">${ic.s}</span><b>${sn(S.p)}</b><small>saldo</small>${cmp(S.pa, sn)}</div></div>
      <div class="vd-ano"><span>No ano · ${rotAno}</span><div><b>${fmt(V.a)}</b><small>vendas</small></div><div><b class="neg">${fmt(D.a)}</b><small>distratos</small></div><div><b class="ok">${sn(S.a)}</b><small>saldo</small></div></div>`;
  }
  function variacao(atual, anterior, inverter) {
    const dif = atual - anterior;
    const pct = anterior > 0 ? ((dif / anterior) * 100).toFixed(1).replace(".", ",") : (dif > 0 ? "100,0" : "0,0");
    const bom = inverter ? dif < 0 : dif > 0;
    const cls = dif === 0 ? "neutro" : bom ? "sobe" : "desce";
    return `<span class="var ${cls}">${dif > 0 ? "+" : ""}${pct}%</span> vs ano ant. (${fv(anterior)})`;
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
    // 10/12/2026: base = batimento do banco (comercial_batimento, gravado às 7h); do Sienge só os meses que faltam
    // e o dia de hoje. Batimento de outro dia: o mês atual vem inteiro do Sienge. Tabela vazia: pede para preencher.
    let linhas = [], meta = null;
    try {
      [linhas, meta] = await Promise.all([A.lerBatimento(), window.IntegraCelularVendas.metaBatimento()]);
    } catch (e) { linhas = linhas || []; }
    const hoje = A.hojeIso();
    const emDia = !!(meta && meta.date === hoje && meta.done);
    if (!emDia) window.IntegraCelularVendas.pedirBatimento();
    const { year, maxMonth } = A.currentPeriod();
    const mesHoje = Number(hoje.slice(0, 4)) + "-" + Number(hoje.slice(5, 7));
    const mapa = new Map(linhas.map((r) => [r.year + "-" + r.month, r]));
    if (!forcar) (A.state.rawMonths || []).forEach((r) => { const k = r.year + "-" + r.month; if (!mapa.has(k)) mapa.set(k, r); });
    if (!emDia || forcar) mapa.delete(mesHoje);
    const faltam = [];
    const jf = janela(year, maxMonth);
    const anoFim = Math.max(year, jf.y);
    for (let y = year - 1; y <= anoFim; y++) {
      const ult = y === anoFim ? (y === jf.y ? Math.max(jf.m, y === year ? maxMonth : 0) : maxMonth) : 12;
      for (let m = 1; m <= ult; m++) if (!mapa.has(y + "-" + m)) faltam.push({ year: y, month: m });
    }
    if (!faltam.length) progresso(80);
    // 2 meses por vez para não estourar o limite do Sienge no celular. 10/12/2026: sem engolir erro (o
    // paginasSienge do computador troca erro do Sienge por lista vazia e a tela mostrava vendas e distratos zerados).
    // Mês que falhou fica de fora e a tela avisa; o resto aparece.
    const paginas = async (base) => {
      let out = [], off = 0;
      for (;;) {
        const r = await window.siengeFetchWithRetry(base + "&limit=200&offset=" + off, 5);
        const l = (r && r.results) || [];
        out = out.concat(l);
        if (l.length < 200) return out;
        off += 200;
      }
    };
    const falhas = [];
    for (let i = 0; i < faltam.length; i += 2) {
      const lote = await Promise.all(faltam.slice(i, i + 2).map(async (m) => {
        const ini = `${m.year}-${String(m.month).padStart(2, "0")}-01`;
        const fim = `${m.year}-${String(m.month).padStart(2, "0")}-${String(new Date(m.year, m.month, 0).getDate()).padStart(2, "0")}`;
        let a, c, q, d;
        try {
          [a, c, q, d] = await Promise.all([
            paginas(`/sales-contracts?situation=2&initialIssueDate=${ini}&finalIssueDate=${fim}`),
            paginas(`/sales-contracts?situation=3&initialIssueDate=${ini}&finalIssueDate=${fim}`),
            paginas(`/sales-contracts?situation=4&initialIssueDate=${ini}&finalIssueDate=${fim}`),
            paginas(`/sales-contracts?situation=3&initialCancelDate=${ini}&finalCancelDate=${fim}`)
          ]);
        } catch (e) {
          falhas.push(m);
          return null;
        }
        const vistos = new Set();
        const vendas = a.concat(c).concat(q).filter((x) => {
          const id = String(x && x.id != null ? x.id : "");
          if (!id || vistos.has(id)) return false;
          vistos.add(id);
          return true;
        });
        return { year: m.year, month: m.month, vendas, distratos: d };
      }));
      lote.forEach((r) => { if (r) mapa.set(r.year + "-" + r.month, r); });
      progresso(Math.round(((i + lote.length) / faltam.length) * 100));
    }
    const NOMES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
    est.aviso = falhas.length ? "O Sienge não respondeu para " + falhas.map((m) => NOMES[m.month - 1] + "/" + String(m.year).slice(2)).join(", ") + ": esses meses ficaram de fora. Toque em Atualizar para tentar de novo." : "";
    if (falhas.length && falhas.length === faltam.length && !mapa.size) throw new Error("O Sienge não respondeu. Toque em Tentar de novo.");
    A.state.rawMonths = [...mapa.values()].sort((x, y) => x.year - y.year || x.month - y.month);
    // Mês atual veio do batimento de hoje: só falta o que entrou depois das 7h.
    if (mapa.get(mesHoje) && !faltam.some((m) => m.year + "-" + m.month === mesHoje)) A.mesclarDia(hoje, await A.buscarDia(hoje));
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
    const nFiltros = [est.fEmpresa, est.fCidade, est.fEmp, est.busca].filter(Boolean).length;
    return `<div class="vd-filtros">
      <select id="vd-ano">${anos.join("")}</select>
      <button type="button" class="vd-link" id="vd-todos">Ano todo</button>
      <button type="button" class="vd-link" id="vd-atual">Mês atual</button>
      <button type="button" class="vd-fbtn${nFiltros ? " on" : ""}" id="vd-fbtn">Filtros${nFiltros ? " (" + nFiltros + ")" : ""} ${est.filtrosAbertos ? "▴" : "▾"}</button>
    </div>
    <div class="vd-meses">${meses}</div>
    ${est.filtrosAbertos ? painelFiltros(A) : ""}`;
  }

  /** Empresa, empreendimento e cidade (mesmos filtros do Dashboard Comercial do computador) + busca livre. */
  function painelFiltros(A) {
    const o = A.opcoesFiltros();
    const emps = new Map();
    (A.state.rawMonths || []).forEach((r) => (r.vendas || []).concat(r.distratos || []).forEach((c) => {
      if (est.fEmpresa && A.empresaDe(c).id !== est.fEmpresa) return;
      const { name, enterpriseId } = A.resolveEnterprise(c);
      if (est.fCidade && A.cityFromName(name) !== est.fCidade) return;
      if (name && !emps.has(name)) emps.set(name, A.prodLabel(enterpriseId, name));
    }));
    const opt = (v, rot, atual) => `<option value="${esc(v)}" ${v === atual ? "selected" : ""}>${esc(rot)}</option>`;
    return `<div class="card vd-fpainel">
      <label>Empresa<select id="vd-f-empresa">${opt("", "Todas as empresas", est.fEmpresa)}${o.empresas.map(([id, n]) => opt(String(id), n, est.fEmpresa)).join("")}</select></label>
      <label>Empreendimento<select id="vd-f-emp">${opt("", "Todos os empreendimentos", est.fEmp)}${[...emps.entries()].sort((a, b) => a[1].localeCompare(b[1], "pt-BR", { numeric: true })).map(([n, r]) => opt(n, r, est.fEmp)).join("")}</select></label>
      <label>Cidade<select id="vd-f-cidade">${opt("", "Todas as cidades", est.fCidade)}${o.cidades.map((c) => opt(c, c, est.fCidade)).join("")}</select></label>
      <div class="vd-busca"><input type="search" id="vd-busca" list="vd-busca-ops" placeholder="Busca livre" value="${esc(est.busca)}" autocomplete="off">${est.busca ? `<button type="button" id="vd-busca-limpar" aria-label="Limpar busca">✕</button>` : ""}</div>
      ${[est.fEmpresa, est.fCidade, est.fEmp, est.busca].some(Boolean) ? `<button type="button" class="vd-link" id="vd-f-limpar">Limpar filtros</button>` : ""}
    </div>`;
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
        : `<div class="carregando"><div class="giro"></div>Buscando vendas e distratos…<div class="vd-prog"><b></b></div><small>Na primeira vez pode levar até um minuto.</small>${htmlAvisar()}</div>`;
      const t = raiz.querySelector("#vd-tentar");
      if (t) t.onclick = () => abrir(raiz, true);
      ligarAvisar(raiz);
      return;
    }
    A.state.year = est.ano;
    A.state.months = A.normalizeMonths(est.ano, est.meses);
    est.meses = A.state.months;
    A.state.fTexto = est.busca;
    A.state.fEmpresa = est.fEmpresa; A.state.fCidade = est.fCidade; A.state.fEmpreendimento = est.fEmp;
    if (est.perfil) { pintarPerfil(); return; }
    const g = agregar(A);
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
    const hj = A.todayParts();
    // 12/12/2026: o mês escolhido aparece acima do gráfico; para trocar, desliza o dedo sobre o gráfico.
    const NM = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
    const refMes = est.meses.length ? Math.max(...est.meses) : hj.mNow;
    const rotSel = (est.meses.length === 1 ? NM[est.meses[0] - 1] : NM[Math.min(...est.meses) - 1] + "–" + NM[refMes - 1]) + "/" + String(est.ano).slice(2);
    const ehAtual = est.ano === hj.yNow && est.meses.length === 1 && est.meses[0] === hj.mNow;
    const th = (campo, rot) => `<th><button type="button" class="vd-ord${ord.campo === campo ? " on" : ""}" data-ord="${campo}">${rot}${ord.campo === campo ? (ord.desc ? " ▼" : " ▲") : ""}</button></th>`;

    // 13/12/2026: cartão verde no topo (padrão das outras telas); os filtros vêm logo abaixo dele.
    const UI = window.IntegraUI;
    const sn = (n) => (n > 0 ? "+" : "") + fv(n);
    const dif = liq - liqAnt;
    const hero = UI ? UI.hero({ rotulo: "Saldo de vendas · " + periodo, valor: sn(liq),
      sub: ehVgv() ? `VGV · ${fv(g.vendasPeriodo)} em vendas · ${fv(g.distratosPeriodo)} em distratos` : `${fv(g.vendasPeriodo)} ${g.vendasPeriodo === 1 ? "venda" : "vendas"} · ${fv(g.distratosPeriodo)} ${g.distratosPeriodo === 1 ? "distrato" : "distratos"}`,
      lado: { v: sn(liqAno), r: "saldo no ano", cls: liqAno < 0 ? "ruim" : "" },
      kpis: [{ v: fv(g.vendasAno), r: "vendas no ano" }, { v: fv(g.distratosAno), r: "distratos no ano" },
        { v: sn(dif), r: "saldo vs " + (g.year - 1), cls: dif < 0 ? "neg" : "" }] }) : "";
    raiz.innerHTML = `${hero}
      <div class="vd-barra"><span>Atualizado às ${est.atualizadoEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span><div class="vd-modo" role="group" aria-label="Mostrar em"><button type="button" class="${ehVgv() ? "" : "on"}" data-vd-modo="un">Unidades</button><button type="button" class="${ehVgv() ? "on" : ""}" data-vd-modo="vgv">VGV</button></div><button type="button" id="vd-atualizar">Atualizar</button></div>
      ${filtrosHtml()}
      ${est.aviso ? `<p class="cp-erro">${esc(est.aviso)}</p>` : ""}
      ${vdPlacar([{ t: "Vendas", p: g.vendasPeriodo, pa: g.vendasPeriodoAnt, a: g.vendasAno, aa: g.vendasAnoAnt },
        { t: "Distratos", p: g.distratosPeriodo, pa: g.distratosPeriodoAnt, a: g.distratosAno, aa: g.distratosAnoAnt, cls: "neg", inv: true },
        { t: "Saldo", p: liq, pa: liqAnt, a: liqAno, aa: liqAnoAnt, dest: true }], esc(periodo), esc(ytd), fv, true, g.year - 1)}
      <div class="card vd-graf"><div class="vd-graf-cab"><div class="vd-tit">Vendas, distratos e saldo por mês</div>
        </div><div class="vd-nav"><button type="button" class="vd-nav-b" id="vd-mes-ant" aria-label="Mês anterior">‹</button><div class="vd-sel" id="vd-sel"><b>${esc(rotSel)}</b><span>${fv(g.vendasPeriodo)} ${ehVgv() ? "em vendas" : "vendas"} · ${fv(g.distratosPeriodo)} ${ehVgv() ? "em distratos" : "distratos"} · saldo ${liq > 0 ? "+" : ""}${fv(liq)}</span></div><button type="button" class="vd-nav-b" id="vd-mes-prox" aria-label="Próximo mês"${ehAtual ? " disabled" : ""}>›</button></div><div class="vd-graf-box"><canvas id="vd-chart"></canvas></div></div>
      <div class="card" id="vd-tab-card"><div class="vd-tit vd-tit-per"><span>Por empreendimento · ${esc(periodo)}</span>${ehAtual ? "" : `<button type="button" class="vd-link" id="vd-volta-atual">Ver mês atual</button>`}</div><small class="vd-dica">${ehVgv() ? "Valores em VGV. " : ""}Toque no número de vendas ou distratos para ver o perfil.</small>
        ${prods.length ? `<table class="vd-tab${ehVgv() ? " vd-tab-vgv" : ""}"><colgroup><col class="vd-col-emp"><col><col><col></colgroup><thead><tr><th>Empreendimento</th>${th("vendas", "Vend.")}${th("distratos", "Dist.")}${th("saldo", "Saldo")}</tr></thead><tbody>
          ${prods.map((p) => `<tr><td class="vd-emp" title="${esc(A.prodLabel(p.id, p.nome))}">${esc(A.prodLabel(p.id, p.nome))}</td><td>${p.vendas ? `<button type="button" class="vd-num" data-perfil="v" data-nome="${esc(p.nome)}">${fv(p.vendas)}</button>` : `<span class="vd-num zero">0</span>`}</td><td class="neg">${p.distratos ? `<button type="button" class="vd-num neg" data-perfil="d" data-nome="${esc(p.nome)}">${fv(p.distratos)}</button>` : `<span class="vd-num zero">0</span>`}</td><td><b>${fv(p.vendas - p.distratos)}</b></td></tr>`).join("")}
        </tbody>${(() => {
          // 16/12/2026: linha de total; tocar no total abre o perfil de todos os empreendimentos (data-nome="*").
          const tv = prods.reduce((t, p) => t + (Number(p.vendas) || 0), 0), td = prods.reduce((t, p) => t + (Number(p.distratos) || 0), 0);
          return `<tfoot><tr class="vd-total"><td>Total</td><td>${tv ? `<button type="button" class="vd-num" data-perfil="v" data-nome="*">${fv(tv)}</button>` : `<span class="vd-num zero">0</span>`}</td><td class="neg">${td ? `<button type="button" class="vd-num neg" data-perfil="d" data-nome="*">${fv(td)}</button>` : `<span class="vd-num zero">0</span>`}</td><td><b>${fv(tv - td)}</b></td></tr></tfoot>`;
        })()}</table>` : `<div class="vazio">Nenhuma venda ou distrato no período.</div>`}
      </div>`;

    raiz.querySelector("#vd-ano").onchange = (ev) => { est.ano = Number(ev.target.value); est.meses = A.normalizeMonths(est.ano, est.meses); recarregar(false); };
    raiz.querySelector("#vd-todos").onclick = () => { est.meses = A.availableMonths(est.ano); recarregar(false); };
    raiz.querySelector("#vd-atual").onclick = () => { const { yNow, mNow } = A.todayParts(); est.meses = [est.ano === yNow ? mNow : 12]; recarregar(false); };
    raiz.querySelector("#vd-atualizar").onclick = () => recarregar(true);
    raiz.querySelectorAll("[data-vd-modo]").forEach((b) => { b.onclick = () => {
      const m = b.getAttribute("data-vd-modo"); if (m === modo) return;
      modo = m; try { localStorage.setItem(CHAVE_MODO, m); } catch (e) {}
      pintar();
    }; });
    const va = raiz.querySelector("#vd-volta-atual");
    if (va) va.onclick = () => raiz.querySelector("#vd-atual").click();
    ligarFiltros(raiz, A);
    raiz.querySelectorAll("[data-perfil]").forEach((b) => {
      b.onclick = () => { est.perfil = { tipo: b.getAttribute("data-perfil"), nome: b.getAttribute("data-nome") }; est.pfSel = {}; pintar(); window.scrollTo(0, 0); };
    });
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
    desenhar(serieJanela(A, g));
    // 13/12/2026: setas ‹ › trocam o mês (o arrastar sozinho não era intuitivo).
    const passo = (d) => {
      const { yNow, mNow } = A.todayParts();
      const m0 = est.meses.length ? est.meses[est.meses.length - 1] : mNow;
      let y = est.ano, m = m0 + d;
      if (m < 1) { m = 12; y -= 1; } else if (m > 12) { m = 1; y += 1; }
      if (y > yNow || (y === yNow && m > mNow)) return;
      est.ano = y; est.meses = [m];
      recarregar(false);
    };
    const bAnt = raiz.querySelector("#vd-mes-ant"), bProx = raiz.querySelector("#vd-mes-prox");
    if (bAnt) bAnt.onclick = () => passo(-1);
    if (bProx) bProx.onclick = () => passo(1);
    if (est.rolarTabela) {
      est.rolarTabela = false;
      const card = raiz.querySelector("#vd-tab-card");
      if (card && card.scrollIntoView) card.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  // 10/12/2026: tocar num mês do gráfico filtra a tela (KPIs e tabela) por aquele mês. Tocar de novo volta ao mês atual.
  function tocarMes(item) {
    if (!item || !item.year || !item.month) return;
    const A = C();
    const so = est.ano === item.year && est.meses.length === 1 && est.meses[0] === item.month;
    if (so) { const { yNow, mNow } = A.todayParts(); est.ano = yNow; est.meses = [mNow]; }
    else { est.ano = item.year; est.meses = [item.month]; }
    est.rolarTabela = true;
    recarregar(false);
  }

  function ligarFiltros(raiz, A) {
    const fb = raiz.querySelector("#vd-fbtn");
    if (fb) fb.onclick = () => { est.filtrosAbertos = !est.filtrosAbertos; pintar(); };
    const mudou = () => { A._mesesTr = null; pintar(); };
    const sel = (id, campo) => { const el = raiz.querySelector(id); if (el) el.onchange = () => { est[campo] = el.value; if (campo !== "fEmp") est.fEmp = ""; mudou(); }; };
    sel("#vd-f-empresa", "fEmpresa"); sel("#vd-f-cidade", "fCidade"); sel("#vd-f-emp", "fEmp");
    const lp = raiz.querySelector("#vd-f-limpar");
    if (lp) lp.onclick = () => { est.fEmpresa = ""; est.fCidade = ""; est.fEmp = ""; est.busca = ""; mudou(); };
  }

  /* ---------- Perfil das vendas / distratos de um empreendimento no período (10/12/2026) ---------- */
  const fold = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  function clienteId(c) {
    const l = (c && (c.salesContractCustomers || c.customers)) || [];
    const m = l.find((x) => x && (x.main === true || x.main === "true")) || l[0];
    const id = m && (m.id != null ? m.id : m.customerId);
    return id != null && id !== "" ? String(id) : "";
  }
  function civil(t) {
    const f = fold(t);
    if (!f) return "Não informado";
    if (f.includes("uniao")) return "União estável";
    if (f.includes("casad")) return "Casado(a)";
    if (f.includes("solteir")) return "Solteiro(a)";
    if (f.includes("divorc") || f.includes("separad")) return "Divorciado(a) / separado(a)";
    if (f.includes("viuv")) return "Viúvo(a)";
    return "Não informado";
  }
  const FAIXAS_IDADE = ["Até 25", "26 a 35", "36 a 45", "46 a 55", "56 a 65", "Mais de 65", "Não informada"];
  function faixaIdade(nasc, em) {
    const a = /^\d{4}-\d{2}-\d{2}/.test(String(nasc || "")) ? String(nasc).slice(0, 10) : "";
    const b = String(em || "").slice(0, 10) || new Date().toISOString().slice(0, 10);
    if (!a) return "Não informada";
    let id = +b.slice(0, 4) - +a.slice(0, 4);
    if (b.slice(5) < a.slice(5)) id--;
    if (!(id > 0 && id < 110)) return "Não informada";
    return id <= 25 ? FAIXAS_IDADE[0] : id <= 35 ? FAIXAS_IDADE[1] : id <= 45 ? FAIXAS_IDADE[2] : id <= 55 ? FAIXAS_IDADE[3] : id <= 65 ? FAIXAS_IDADE[4] : FAIXAS_IDADE[5];
  }
  const nomeUnidade = (c) => String((((c && (c.salesContractUnits || c.units)) || [])[0] || {}).name || "").replace(/\s+/g, "").toUpperCase();

  function contratosDoPerfil(A) {
    const { year, months } = A.currentPeriod();
    const sel = new Set(months);
    const out = [];
    A.mesesTratados().forEach((r) => {
      if (r.year !== year || !sel.has(r.month)) return;
      (est.perfil.tipo === "v" ? r.vendas : r.distratos).forEach((c) => { if (est.perfil.nome === "*" || A.resolveEnterprise(c).name === est.perfil.nome) out.push(c); });
    });
    return out;
  }

  /** Cadastro do cliente (sexo, estado civil, nascimento, PF/PJ) da tabela sienge_customers, e a situação do lote. */
  async function carregarPerfil(A, lista) {
    if (est.lendoPerfil) return;
    est.lendoPerfil = true;
    try {
      if (!window.sb) await new Promise((ok) => window.addEventListener("supabase-pronto", ok, { once: true }));
      const faltam = [...new Set(lista.map(clienteId).filter((id) => id && !(id in est.clientes)))];
      for (let i = 0; i < faltam.length; i += 200) {
        const pedaco = faltam.slice(i, i + 200);
        const r = await window.sb.from("sienge_customers").select("id, person_type, sex, civil_status, birth_date").in("id", pedaco);
        if (r.error) throw r.error;
        pedaco.forEach((id) => { est.clientes[id] = null; });
        (r.data || []).forEach((x) => { est.clientes[String(x.id)] = x; });
      }
      if (est.perfil && est.perfil.tipo === "v") {
        const ents = [...new Set(lista.map((c) => String(A.resolveEnterprise(c).enterpriseId || "")).filter((id) => id && !est.relFin[id]))];
        for (const id of ents) {
          const r = await window.sb.from("estoque_comercial").select("name, rel_fin, quitado").eq("enterprise_id", id).limit(5000);
          if (r.error) throw r.error;
          const m = {};
          (r.data || []).forEach((x) => { m[String(x.name || "").replace(/\s+/g, "").toUpperCase()] = x.quitado === true ? "quitado" : String(x.rel_fin || "").toLowerCase(); });
          est.relFin[id] = m;
          // Aging de hoje: dias desde a parcela vencida mais antiga em aberto (Posição de estoque).
          const r2 = await window.sb.from("estoque_comercial").select("name, kpi_vencidas, open_parcelas").eq("enterprise_id", id).eq("rel_fin", "inadimplente").limit(5000);
          const at = {};
          if (!r2.error) (r2.data || []).forEach((x) => {
            const venc = (Array.isArray(x.open_parcelas) ? x.open_parcelas : []).filter((p) => p && p.overdue && p.due).map((p) => String(p.due).slice(0, 10)).sort();
            const dias = venc.length ? Math.max(1, Math.round((Date.now() - new Date(venc[0] + "T12:00:00")) / 864e5)) : null;
            at[String(x.name || "").replace(/\s+/g, "").toUpperCase()] = { dias, valor: Number(x.kpi_vencidas) || 0 };
          });
          est.atrasoLote[id] = at;
        }
        if (!est.risco) {
          const m = {};
          est.risco = m; // mesmo se falhar, não tenta em loop
          const doc = window.DadosNucleo ? await window.DadosNucleo.lerConfig("risco_cancelamento", "comercial").catch(() => null) : null;
          const d = doc && doc.exists() ? doc.data() : null;
          est.riscoOk = !!(d && d.itens);
          ((d && d.itens) || []).filter((t) => !t.subj && (t.tipo === "z" || t.tipo === "w")).forEach((t) => {
            m[String(t.cc) + "|" + String(t.unidade || "").replace(/\s+/g, "").toUpperCase()] = t.tipo;
          });
        }
      }
    } catch (e) {
      est.erroPerfil = (e && e.message) || String(e);
    }
    est.lendoPerfil = false;
    if (est.perfil) pintar();
  }

  /* 10/12/2026: perfil com filtro cruzado. Cada contrato vira um conjunto de atributos; tocar numa linha de um
     bloco filtra os outros blocos (o próprio bloco continua mostrando todas as opções, com a escolhida em destaque). */
  const FAIXAS_AGING = ["1 a 30 dias", "31 a 60 dias", "61 a 90 dias", "91 a 180 dias", "Mais de 180 dias"];
  const faixaAging = (d) => (d <= 30 ? FAIXAS_AGING[0] : d <= 60 ? FAIXAS_AGING[1] : d <= 90 ? FAIXAS_AGING[2] : d <= 180 ? FAIXAS_AGING[3] : FAIXAS_AGING[4]);
  const FT = ["Até 6 meses", "6 meses a 1 ano", "1 a 2 anos", "2 a 3 anos", "3 a 4 anos", "Mais de 4 anos", "Sem data"];
  const CORES_SX = { Homem: "#2563eb", Mulher: "#db2777", "PJ (empresa)": "#7c3aed", "Não informado": "#94a3b8" };
  const COR_AGING = { "Em dia": "#1b8253", "1 a 30 dias": "#f59e0b", "31 a 60 dias": "#ea580c", "61 a 90 dias": "#dc2626", "91 a 180 dias": "#b91c1c", "Mais de 180 dias": "#7f1d1d" };

  function blocosDe(venda, quem) {
    return venda ? [
      { k: "plano", t: "Plano de pagamento", ordem: ["Curto", "Longo", "Sem parcelas informadas"], cores: { "Curto": "#1b8253", "Longo": "#1e3a8a" }, nota: "Curto: até 48x. Longo: acima de 48x. Soma das parcelas de todas as condições do contrato." },
      { k: "sit", t: "Situação do pagamento hoje", ordem: ["Pagando em dia", "Em atraso", "Quitado", "Já distratado", "Sem informação"], cores: { "Pagando em dia": "#1b8253", "Em atraso": "#dc2626", Quitado: "#0f766e", "Já distratado": "#94a3b8" }, nota: "Situação do lote no Sienge (Posição de estoque de hoje)." },
      { k: "aging", t: "Aging do atraso (quem está em atraso)", ordem: FAIXAS_AGING.concat("Sem data"), cores: COR_AGING, nota: "Dias desde a parcela vencida mais antiga ainda em aberto." },
      { k: "risco", t: "Risco de cancelar", ordem: ["0% pago", "Devendo a entrada", "Sem risco"], cores: { "0% pago": "#dc2626", "Devendo a entrada": "#f59e0b", "Sem risco": "#1b8253" }, nota: "Pela lista do Risco de distrato (calculada todo dia às 7h)." },
      { k: "sexo", t: `Quem ${quem}: homem, mulher ou PJ`, ordem: ["Homem", "Mulher", "PJ (empresa)", "Não informado"], cores: CORES_SX },
      { k: "idade", t: "Idade na compra", ordem: FAIXAS_IDADE, nota: "Só pessoa física." },
      { k: "civil", t: "Estado civil", nota: "Só pessoa física." }
    ] : [
      { k: "ini", t: "Iniciativa do distrato", ordem: ["Cliente", "Empresa", "ADM Ellenco", "Não especificado"], cores: { Cliente: "#f59e0b", Empresa: "#dc2626", "ADM Ellenco": "#7c3aed" } },
      { k: "mot", t: "Motivo do cancelamento" },
      { k: "tempo", t: "Tempo de contrato", ordem: FT, nota: "Da data do contrato até a data do cancelamento." },
      { k: "adimp", t: "No cancelamento estava", ordem: ["Adimplente", "Inadimplente", "Sem informação", "Conferindo…"], cores: { Adimplente: "#1b8253", Inadimplente: "#dc2626", "Conferindo…": "#cbd5e1" }, nota: "Inadimplente = tinha parcela vencida e não paga na data do distrato." },
      { k: "agingD", t: "Aging do atraso no cancelamento", ordem: ["Em dia"].concat(FAIXAS_AGING, ["Sem informação", "Conferindo…"]), cores: Object.assign({ "Conferindo…": "#cbd5e1" }, COR_AGING), nota: "Dias entre a parcela vencida mais antiga e a data do distrato." },
      { k: "sexo", t: `Quem ${quem}: homem, mulher ou PJ`, ordem: ["Homem", "Mulher", "PJ (empresa)", "Não informado"], cores: CORES_SX },
      { k: "idade", t: "Idade no distrato", ordem: FAIXAS_IDADE, nota: "Só pessoa física." },
      { k: "civil", t: "Estado civil", nota: "Só pessoa física." }
    ];
  }

  function atributos(A, c, venda) {
    const at = {};
    const id = clienteId(c);
    const cli = id ? est.clientes[id] : null;
    const dataRef = venda ? (c.contractDate || c.issueDate) : c.cancellationDate;
    if (cli && /jur/i.test(String(cli.person_type || ""))) at.sexo = "PJ (empresa)";
    else {
      const sx = fold(cli && cli.sex);
      at.sexo = sx.startsWith("masc") ? "Homem" : sx.startsWith("fem") ? "Mulher" : "Não informado";
      at.civil = civil(cli && cli.civil_status);
      at.idade = faixaIdade(cli && cli.birth_date, dataRef);
    }
    if (venda) {
      const n = typeof A.parcelasTodas === "function" ? A.parcelasTodas(c) : ((c.paymentConditions || []).reduce((t, x) => t + (Number(x.installmentsNumber) || 0), 0));
      at.plano = !n ? "Sem parcelas informadas" : n <= 48 ? "Curto" : "Longo";
      const emp = String(A.resolveEnterprise(c).enterpriseId || ""), un = nomeUnidade(c);
      const rel = (est.relFin[emp] || {})[un];
      const cancel = String(c.situation) === "3" || /cancel/i.test(String(c.situation || "")) || !!c.cancellationDate;
      at.sit = cancel ? "Já distratado" : rel === "quitado" ? "Quitado" : rel === "adimplente" ? "Pagando em dia" : rel === "inadimplente" ? "Em atraso" : "Sem informação";
      if (at.sit === "Em atraso") {
        const a = (est.atrasoLote[emp] || {})[un];
        at.aging = a && a.dias ? faixaAging(a.dias) : "Sem data";
        at._valor = a ? a.valor : 0;
      }
      if (!cancel && est.riscoOk) { const r = est.risco[emp + "|" + un]; at.risco = r === "z" ? "0% pago" : r === "w" ? "Devendo a entrada" : "Sem risco"; }
    } else {
      const x = A.infoDistrato ? A.infoDistrato(c) : null;
      at.tempo = x && x.faixaT != null ? FT[x.faixaT] : "Sem data";
      at.mot = x ? x.mot.descricao : "Não especificado";
      at.ini = x ? (x.mot.iniciativa === "ADM Ellenco" ? "ADM Ellenco" : x.mot.iniciativa) : "Não especificado";
      const v = A.vencidasDe ? A.vencidasDe(c) : null;
      const conferindo = est.vencFeito[est.perfil.nome] ? "Sem informação" : "Conferindo…";
      at.adimp = c._mega || !A.vencidasDe ? "Sem informação" : v == null ? conferindo : v.n < 0 ? "Sem informação" : v.n > 0 ? "Inadimplente" : "Adimplente";
      const d = A.diasAtrasoDistrato ? A.diasAtrasoDistrato(c) : null;
      at.agingD = c._mega || !A.diasAtrasoDistrato ? "Sem informação" : d == null ? conferindo : d < 0 ? "Sem informação" : d === 0 ? "Em dia" : faixaAging(d);
    }
    return at;
  }

  function blocoBarras(b, contagem, total, sel) {
    const itens = (b.ordem || Object.keys(contagem).sort((x, y) => contagem[y] - contagem[x])).filter((k) => contagem[k] || sel === k);
    if (!itens.length) return "";
    return `<div class="card vd-pf${sel != null ? " com-sel" : ""}"><div class="vd-tit">${esc(b.t)}</div>
      ${itens.map((k) => { const n = contagem[k] || 0, p = total ? n / total * 100 : 0; const cls = sel == null ? "" : sel === k ? " on" : " off";
        return `<button type="button" class="vd-pf-lin${cls}" data-pk="${b.k}" data-pv="${esc(k)}"><span>${esc(k)}</span><i><b style="width:${p.toFixed(1)}%;${b.cores && b.cores[k] ? "background:" + b.cores[k] : ""}"></b></i><em>${int(n)} · ${p.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}%</em></button>`; }).join("")}
      ${b.nota ? `<small class="vd-pf-nota">${b.nota}</small>` : ""}</div>`;
  }

  function pintarPerfil() {
    const A = C(), raiz = est.raiz;
    const venda = est.perfil.tipo === "v";
    const lista = contratosDoPerfil(A);
    const periodo = A.periodLabel(A.currentPeriod().months) + "/" + String(A.currentPeriod().year).slice(2);
    const precisaVenc = !venda && typeof A.carregarVencidas === "function";
    const linhas = lista.map((c) => ({ c, at: atributos(A, c, venda) }));
    const sel = est.pfSel;
    const passa = (l, menos) => Object.keys(sel).every((k) => k === menos || l.at[k] === sel[k]);
    const filtradas = linhas.filter((l) => passa(l, null));
    const semCadastro = lista.filter((c) => { const id = clienteId(c); return id && !(id in est.clientes); }).length;
    const quem = venda ? "comprou" : "devolveu";
    const blocos = blocosDe(venda, quem).map((b) => {
      const base = linhas.filter((l) => passa(l, b.k) && l.at[b.k] != null);
      const cont = {}; base.forEach((l) => { cont[l.at[b.k]] = (cont[l.at[b.k]] || 0) + 1; });
      let html = blocoBarras(b, cont, base.length, sel[b.k]);
      if (b.k === "adimp" && A.state.vencLendo) html = html.replace("</div>", `</div><small class="vd-pf-nota">Conferindo no Sienge as parcelas vencidas no cancelamento… faltam ${int(A.state.vencFalta)}.</small>`);
      if (b.k === "aging" && html) {
        const v = base.reduce((s, l) => s + (l.at._valor || 0), 0);
        html = html.replace('<div class="vd-tit">', `<div class="vd-tit">`).replace(/<\/div>$/, `<small class="vd-pf-valor">${v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })} vencidos em aberto</small></div>`);
      }
      return html;
    });
    // Indicador: quantas das vendas (ainda ativas) estão com risco de cancelar.
    let risco = "";
    if (venda) {
      const ativas = filtradas.filter((l) => l.at.risco != null);
      const z = ativas.filter((l) => l.at.risco === "0% pago").length, w = ativas.filter((l) => l.at.risco === "Devendo a entrada").length;
      const pct = ativas.length ? (z + w) / ativas.length * 100 : 0;
      risco = est.riscoOk ? `<div class="card vd-risco${z + w ? " alerta" : ""}"><b>${pct.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</b>
        <span><strong>das vendas com risco de cancelar</strong>${int(z)} com 0% pago · ${int(w)} devendo a entrada · de ${int(ativas.length)} vendas ativas</span></div>` : "";
    }
    const chips = Object.keys(sel).map((k) => `<button type="button" class="vd-pf-chip" data-tira="${k}">${esc(sel[k])} ✕</button>`).join("");
    raiz.innerHTML = `<div class="u-cab"><button type="button" class="u-volta" id="vd-voltar" aria-label="Voltar para vendas e distratos">‹</button><h2 class="ob-tit">${venda ? "Perfil das vendas" : "Perfil dos distratos"}</h2></div>
      <div class="card vd-pf-topo"><b>${int(filtradas.length)}</b><span>${chips ? `de ${int(lista.length)} ` : ""}${venda ? "vendas" : "distratos"} · ${est.perfil.nome === "*" ? "Todos os empreendimentos" : esc(A.prodLabel(A.resolveEnterprise(lista[0] || {}).enterpriseId, est.perfil.nome))} · ${esc(periodo)}${ehVgv() && typeof A.vgvDe === "function" ? ` · VGV ${rCurto(filtradas.reduce((t, l) => t + (Number(A.vgvDe(l.c)) || 0), 0))}` : ""}</span></div>
      ${chips ? `<div class="vd-pf-chips">${chips}<button type="button" class="vd-pf-chip limpar" id="vd-pf-limpar">Limpar filtros</button></div>` : `<small class="vd-dica">Toque numa linha para filtrar os outros gráficos.</small>`}
      ${est.lendoPerfil ? `<div class="carregando"><div class="giro"></div>Lendo o cadastro dos clientes…</div>` : ""}
      ${est.erroPerfil ? `<p class="mk-aviso">Não consegui ler tudo: ${esc(est.erroPerfil)}</p>` : ""}
      ${risco}
      ${blocos.join("")}
      <p class="ob-rodape">Cliente principal do contrato, pelo cadastro do Sienge gravado no Integra.${semCadastro ? ` ${int(semCadastro)} ainda sem cadastro lido.` : ""}</p>`;
    raiz.querySelector("#vd-voltar").onclick = () => { est.perfil = null; est.erroPerfil = ""; est.pfSel = {}; pintar(); };
    raiz.querySelectorAll("[data-pk]").forEach((b) => {
      b.onclick = () => {
        const k = b.getAttribute("data-pk"), v = b.getAttribute("data-pv");
        if (est.pfSel[k] === v) delete est.pfSel[k]; else est.pfSel[k] = v;
        pintar();
      };
    });
    raiz.querySelectorAll("[data-tira]").forEach((b) => { b.onclick = () => { delete est.pfSel[b.getAttribute("data-tira")]; pintar(); }; });
    const limpar = raiz.querySelector("#vd-pf-limpar");
    if (limpar) limpar.onclick = () => { est.pfSel = {}; pintar(); };
    const falta = lista.some((c) => { const id = clienteId(c); return id && !(id in est.clientes); })
      || (venda && (!est.risco || lista.some((c) => { const id = String(A.resolveEnterprise(c).enterpriseId || ""); return id && !est.relFin[id]; })));
    if (falta && !est.lendoPerfil && !est.erroPerfil) carregarPerfil(A, lista);
    // Uma leitura por empreendimento (o que falhar fica "Sem informação" e tenta de novo na próxima abertura do app).
    const semVenc = (c) => !c._mega && (A.vencidasDe(c) == null || (A.diasAtrasoDistrato && A.diasAtrasoDistrato(c) == null));
    if (precisaVenc && !A.state.vencLendo && !est.vencFeito[est.perfil.nome] && lista.some(semVenc)) {
      const nome = est.perfil.nome;
      A.carregarVencidas(lista).catch(() => {}).then(() => { est.vencFeito[nome] = true; if (est.perfil && !venda) pintar(); });
    }
    clearTimeout(est.timerVenc);
    if (!venda && A.state.vencLendo) est.timerVenc = setTimeout(() => { if (est.perfil && est.raiz && document.body.contains(est.raiz)) pintar(); }, 3000);
  }

  // 13/12/2026: o gráfico fica parado ao trocar o mês. A janela de 12 meses termina no mês atual e só anda
  // quando o mês escolhido sai dela (aí anda o mínimo para ele ficar na ponta).
  function janela(ano, mes) {
    const { yNow, mNow } = C().todayParts();
    const idx = (y, m) => y * 12 + (m - 1);
    let fim = est.janFim != null ? est.janFim : idx(yNow, mNow);
    const sel = idx(ano, mes);
    if (sel > fim) fim = sel;
    else if (sel < fim - 11) fim = Math.min(sel + 11, idx(yNow, mNow));
    est.janFim = fim;
    return { y: Math.floor(fim / 12), m: (fim % 12) + 1 };
  }
  function serieJanela(A, g) {
    const { year, maxMonth } = A.currentPeriod();
    const jf = janela(year, maxMonth);
    if (jf.y === year && jf.m === maxMonth) return g.serie;
    const antY = A.state.year, antM = A.state.months;
    try {
      A.state.year = jf.y; A.state.months = [jf.m];
      return agregar(A).serie;
    } catch (e) { return g.serie; } finally { A.state.year = antY; A.state.months = antM; }
  }

  function desenhar(serie) {
    if (est.grafico) { try { est.grafico.destroy(); } catch (e) {} est.grafico = null; }
    const cv = est.raiz && est.raiz.querySelector("#vd-chart");
    if (!cv || typeof window.Chart !== "function") return;
    // No celular cabe bem os últimos 12 meses.
    const s = serie.slice(-12);
    // 10/12/2026: vendas e distratos lado a lado, os dois para cima (comparar o volume), e o saldo como linha.
    const ctx = cv.getContext("2d");
    const grad = (topo, base) => (c) => {
      const a = c.chart.chartArea;
      if (!a) return topo;
      const g = ctx.createLinearGradient(0, a.bottom, 0, a.top);
      g.addColorStop(0, base); g.addColorStop(1, topo);
      return g;
    };
    const fmt = (v) => fv(v);
    const sel = (i) => (est.arrIdx != null ? i === est.arrIdx : s[i] && s[i].year === est.ano && est.meses.includes(s[i].month));
    // 12/12/2026: barras sempre na cor cheia; o mês escolhido ganha uma faixa de fundo (plugin faixaSel).
    const faixaSel = { id: "faixaSel", beforeDatasetsDraw(ch) {
      const x = ch.scales.x, a = ch.chartArea; if (!x || !a) return;
      const w = (x.width / Math.max(1, s.length)) * 0.92, c = ch.ctx;
      c.save(); c.fillStyle = "rgba(16,84,54,.09)";
      s.forEach((_, i) => { if (!sel(i)) return; const cx = x.getPixelForValue(i), l = cx - w / 2, t = a.top, h = a.bottom - a.top, r = 8;
        c.beginPath(); c.moveTo(l + r, t); c.arcTo(l + w, t, l + w, t + h, r); c.lineTo(l + w, t + h); c.lineTo(l, t + h); c.arcTo(l, t, l + w, t, r); c.closePath(); c.fill(); });
      c.restore(); } };
    const _vs = s.map((x) => Number(x.vendas) || 0).sort((a, b) => b - a);
    const _st = Math.pow(10, Math.floor(Math.log10(Math.max(1, _vs[1] * 1.7)))) / 2;
    const CAP = _vs[1] > 0 && _vs[0] > 3 * _vs[1] ? Math.ceil(_vs[1] * 1.7 / _st) * _st : 0;
    const MIND = -Math.max(0, ...s.map((x) => (Number(x.distratos) || 0))) * 1.25;
    const ESCOLHIDO = (i) => sel(i), ROT = (v) => (ehVgv() ? rCurto(v).replace("R$ ", "") : v.toLocaleString("pt-BR"));
    // 29/12/2026: rótulos só no mês escolhido (vendas em cima, distratos embaixo); coluna cortada (mês fora da escala) mostra o número no topo.
    const rotulosBarras = { id: "rotulosBarras", afterDatasetsDraw(ch) {
      const c = ch.ctx, a = ch.chartArea; c.save(); c.font = "800 11px system-ui, sans-serif"; c.textAlign = "center";
      ch.data.datasets.forEach((d, k) => {
        if (!ch.isDatasetVisible(k)) return;
        ch.getDatasetMeta(k).data.forEach((el, i) => {
          const v = Number(d.data[i]) || 0, cortada = CAP && v > CAP;
          if (!v || (!ESCOLHIDO(i) && !cortada)) return;
          const t = ROT(Math.abs(v));
          if (cortada) { const tt = "↑ " + t, w = c.measureText(tt).width + 12, x = Math.min(Math.max(el.x, a.left + w / 2), a.right - w / 2); c.fillStyle = "#0f5a37"; c.beginPath(); if (c.roundRect) c.roundRect(x - w / 2, a.top - 14, w, 18, 9); else c.rect(x - w / 2, a.top - 14, w, 18); c.fill(); c.fillStyle = "#fff"; c.textBaseline = "middle"; c.fillText(tt, x, a.top - 5); }
          else if (v > 0) { c.textBaseline = "bottom"; c.fillStyle = "#0f5a37"; c.fillText(t, el.x, el.y - 3); }
          else { c.textBaseline = "top"; c.fillStyle = "#be123c"; c.fillText(t, el.x, el.y + 3); }
        });
      });
      c.restore(); } };
    const barra = { borderRadius: { topLeft: 6, topRight: 6 }, borderSkipped: "bottom", categoryPercentage: 0.72, barPercentage: 0.9, maxBarThickness: 16, order: 1 };
    // Clique direto no canvas: o onClick do Chart.js passa por um filtro por quadro e às vezes perde o toque.
    cv.onclick = (ev) => {
      const ch = est.grafico;
      if (!ch) return;
      if (est.semClique && Date.now() - est.semClique < 400) return;
      const it = ch.getElementsAtEventForMode(ev, "index", { intersect: false }, false);
      if (it && it.length) tocarMes(s[it[0].index]);
    };
    est.grafico = new window.Chart(ctx, {
      type: "bar", plugins: [faixaSel, rotulosBarras],
      data: {
        labels: s.map((x) => x.label),
        datasets: [
          Object.assign({ label: "Vendas", data: s.map((x) => Number(x.vendas) || 0), backgroundColor: grad("#146c44", "#2fa36b"), hoverBackgroundColor: "#0f5a37" }, barra),
          Object.assign({ label: "Distratos", data: s.map((x) => -(Number(x.distratos) || 0)), backgroundColor: grad("#e11d48", "#f43f5e"), hoverBackgroundColor: "#be123c" }, barra, { borderRadius: { bottomLeft: 6, bottomRight: 6 }, borderSkipped: "top", minBarLength: 0 })
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        layout: { padding: { top: 18 } },
        interaction: { mode: "index", intersect: false },
        onHover: (ev, els) => { const t = ev && ev.native && ev.native.target; if (t) t.style.cursor = els && els.length ? "pointer" : "default"; },
        plugins: {
          legend: { position: "top", align: "end", labels: { usePointStyle: true, boxWidth: 8, boxHeight: 8, padding: 12, font: { size: 11, weight: "600" }, color: "#475569",
            generateLabels: (ch) => ch.data.datasets.map((d, i) => ({ text: d.label, datasetIndex: i, hidden: !ch.isDatasetVisible(i), fontColor: "#475569",
              pointStyle: d.type === "line" ? "line" : "rectRounded", strokeStyle: d.type === "line" ? "#0f172a" : "transparent", lineWidth: d.type === "line" ? 2 : 0,
              fillStyle: d.label === "Vendas" ? "#1b8253" : d.label === "Distratos" ? "#e11d48" : "#0f172a" })) } },
          tooltip: { backgroundColor: "#0f172a", padding: 10, cornerRadius: 8, boxPadding: 4, usePointStyle: true,
            itemSort: (a, b) => (a.dataset.type === "line") - (b.dataset.type === "line"),
            callbacks: { label: (c) => ` ${c.dataset.label}: ${fmt(Math.abs(c.raw))}`,
              labelColor: (c) => ({ borderColor: "transparent", backgroundColor: c.dataset.label === "Vendas" ? "#34d399" : c.dataset.label === "Distratos" ? "#fb7185" : "#cbd5e1" }) } }
        },
        scales: {
          x: { grid: { display: false }, border: { display: false }, ticks: { font: { size: 10 }, color: "#64748b", maxRotation: 0, autoSkip: true } },
          y: { beginAtZero: true, grace: "10%", max: CAP || undefined, suggestedMin: MIND, min: MIND || 0, grid: { color: (c) => (c.tick && c.tick.value === 0 ? "#cbd5e1" : "#f1f5f9") }, border: { display: false },
            ticks: { precision: 0, font: { size: 10 }, color: "#94a3b8", maxTicksLimit: 6, callback: (v) => (v < 0 ? "" : ehVgv() ? rCurto(v).replace("R$ ", "") : fmt(v)) } }
        }
      }
    });
    ligarArrasto(cv, s);
  }

  // 10/12/2026: arrastar o dedo no gráfico troca o mês enquanto arrasta (destaque, balão e rótulo); ao soltar, aplica.
  const NM_ARR = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  function ligarArrasto(cv, s) {
    cv.style.touchAction = "pan-y";
    let a = null;
    const idxDe = (ev) => {
      const ch = est.grafico;
      if (!ch || !ch.scales || !ch.scales.x) return -1;
      const r = cv.getBoundingClientRect();
      const v = ch.scales.x.getValueForPixel(ev.clientX - r.left);
      return Math.max(0, Math.min(s.length - 1, Math.round(Number(v) || 0)));
    };
    const mostrar = (i) => {
      const ch = est.grafico;
      if (!ch || i === est.arrIdx) return;
      est.arrIdx = i;
      ch.update("none");
      const b = est.raiz && est.raiz.querySelector("#vd-sel");
      if (b && s[i]) { const v = Number(s[i].vendas) || 0, d = Number(s[i].distratos) || 0, l = v - d;
        b.innerHTML = `<b>${NM_ARR[s[i].month - 1]}/${String(s[i].year).slice(2)}</b><span>${fv(v)} ${ehVgv() ? "em vendas" : "vendas"} · ${fv(d)} ${ehVgv() ? "em distratos" : "distratos"} · saldo ${l > 0 ? "+" : ""}${fv(l)}</span>`; }
      if (navigator.vibrate) { try { navigator.vibrate(8); } catch (e) {} }
    };
    // 13/12/2026: no celular usa os eventos de toque (o navegador cancelava os de ponteiro e o arraste falhava).
    const pt = (ev) => (ev.touches && ev.touches[0]) || (ev.changedTouches && ev.changedTouches[0]) || ev;
    const inicio = (ev) => { const p = pt(ev); a = { x0: p.clientX, y0: p.clientY, ativo: false }; };
    const mover = (ev) => {
      if (!a) return;
      const p = pt(ev);
      if (!a.ativo) {
        const dx = Math.abs(p.clientX - a.x0), dy = Math.abs(p.clientY - a.y0);
        if (dy > dx && dy > 10) { a = null; return; }
        if (dx < 6) return;
        a.ativo = true;
      }
      if (ev.cancelable) ev.preventDefault();
      mostrar(idxDe(p));
    };
    const fim = (cancelou) => {
      if (!a) return;
      const foi = a.ativo; a = null;
      if (!foi) return;
      est.semClique = Date.now();
      const it = s[est.arrIdx];
      est.arrIdx = null;
      if (cancelou || !it || !it.year || !it.month) { if (est.grafico) est.grafico.update("none"); return; }
      est.ano = it.year; est.meses = [it.month];
      recarregar(false);
    };
    cv.addEventListener("touchstart", inicio, { passive: true });
    cv.addEventListener("touchmove", mover, { passive: false });
    cv.addEventListener("touchend", () => fim(false));
    cv.addEventListener("touchcancel", () => fim(true));
    let rato = false;
    cv.addEventListener("mousedown", (ev) => { if (ev.button !== 0) return; rato = true; inicio(ev); });
    // Um par só de ouvintes na janela (o gráfico é redesenhado a cada troca de mês).
    est.ratoMove = (ev) => { if (rato) mover(ev); };
    est.ratoUp = () => { if (rato) { rato = false; fim(false); } };
    if (!est.ratoLigado) {
      est.ratoLigado = true;
      window.addEventListener("mousemove", (ev) => est.ratoMove && est.ratoMove(ev));
      window.addEventListener("mouseup", () => est.ratoUp && est.ratoUp());
    }
  }

  // 10/12/2026: aviso quando a busca termina. A pessoa pode sair da tela ou do app; ao terminar, aparece uma
  // notificação do aparelho (se ela permitiu) ou um aviso dentro do app. Tocar na notificação abre #vendas.
  const podeNotificar = () => typeof window.Notification === "function" && "serviceWorker" in navigator;
  function htmlAvisar() {
    if (!podeNotificar()) return `<small class="vd-avisar-tx">Pode ir para outra tela: a busca continua e você vê um aviso quando terminar.</small>`;
    if (Notification.permission === "denied") return `<small class="vd-avisar-tx">Pode ir para outra tela: a busca continua. As notificações do Integra estão bloqueadas no aparelho; libere nas configurações do navegador para receber o aviso fora do app.</small>`;
    return est.avisar && Notification.permission === "granted"
      ? `<div class="vd-avisar on">🔔 Combinado: avisamos quando terminar. Pode sair da tela ou do app.</div>`
      : `<button type="button" class="vd-avisar" id="vd-avisar">🔔 Avisar quando terminar</button><small class="vd-avisar-tx">Pode sair da tela ou do app enquanto carrega.</small>`;
  }
  function ligarAvisar(raiz) {
    const b = raiz.querySelector("#vd-avisar");
    if (!b) return;
    b.onclick = async () => {
      try { if (Notification.permission === "default") await Notification.requestPermission(); } catch (e) {}
      est.avisar = true;
      pintar();
    };
  }
  function toast(txt, ruim) {
    const t = document.createElement("button");
    t.type = "button";
    t.className = "vd-toast" + (ruim ? " ruim" : "");
    t.textContent = txt;
    t.onclick = () => { t.remove(); if (window.location.hash !== "#vendas") window.location.hash = "#vendas"; };
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 8000);
  }
  async function avisarFim(ok) {
    if (est.silencio) return;
    const naTela = !document.hidden && window.location.hash === "#vendas";
    if (naTela && !est.avisar) return;
    const titulo = ok ? "Vendas e distratos atualizados" : "Vendas e distratos não atualizaram";
    const corpo = ok ? "Os dados foram atualizados com sucesso. Toque para abrir." : "Não foi possível buscar no Sienge. Toque para tentar de novo.";
    est.avisar = false;
    let mostrou = false;
    if (document.hidden && podeNotificar() && Notification.permission === "granted") {
      try {
        const reg = await navigator.serviceWorker.ready;
        await reg.showNotification(titulo, { body: corpo, tag: "integra-vendas", icon: "/vistoria-app/icone-192.png?v=2", badge: "/vistoria-app/badge-96.png?v=2", data: { url: "/gestao#vendas" } });
        mostrou = true;
      } catch (e) {}
    }
    if (!mostrou && !naTela) toast((ok ? "✓ " : "⚠ ") + titulo + " · abrir", !ok);
    // Escondido sem permissão: o aviso fica para quando a pessoa voltar ao app.
    if (!mostrou && document.hidden) document.addEventListener("visibilitychange", function volta() {
      if (document.hidden) return;
      document.removeEventListener("visibilitychange", volta);
      if (window.location.hash !== "#vendas") toast((ok ? "✓ " : "⚠ ") + titulo + " · abrir", !ok);
    });
  }

  if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", (ev) => {
    const d = ev.data || {};
    if (d.tipo === "integra-abrir" && d.hash && window.location.hash !== d.hash) window.location.hash = d.hash;
  });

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
    avisarFim(!est.erro);
  }

  async function abrir(raiz, forcar) {
    est.raiz = raiz;
    if (!C()) { pintar(); return; }
    if (est.carregado && !forcar) { pintar(); return; }
    if (est.carregando && !forcar) { pintar(); return; } // a abertura já está buscando: pinta ao terminar
    await recarregar(!!forcar);
  }

  // 12/12/2026: busca o período padrão durante a abertura do app, sem tela e sem aviso.
  async function preparar() {
    if (!C() || est.carregado || est.carregando) return;
    est.silencio = true;
    try { await recarregar(false); } finally { est.silencio = false; }
  }

  // 10/12/2026: situação do batimento comercial (_meta) e pedido para o servidor preencher a tabela.
  async function metaBatimento() {
    if (!window.sb) return null;
    const r = await window.sb.from("comercial_batimento").select("dados").eq("id", "_meta").maybeSingle();
    return (r && r.data && r.data.dados) || null;
  }
  let pediu = 0;
  async function pedirBatimento() {
    if (Date.now() - pediu < 10 * 60e3) return;
    pediu = Date.now();
    try {
      const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
      if (!token) return;
      fetch("/api/comercial-batimento", { method: "POST", headers: { "X-Integra-Token": token } }).catch(() => {});
    } catch (e) {}
  }

  window.IntegraCelularVendas = { abrir, preparar, _est: est, metaBatimento, pedirBatimento };
})();
