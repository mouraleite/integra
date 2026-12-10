/*
 * Integra no celular › Compras (10/12/2026): follow-up dos pedidos de compra sem nota.
 * Pedidos autorizados no Sienge que ainda não foram atendidos por nota fiscal (situação Pendente ou
 * Parcialmente entregue), com quantos dias estão em aberto, obra e fornecedor. Os códigos de situação são os
 * mesmos de Fiscal › Enviar nota (PENDING, PARTIALLY_DELIVERED, FULLY_DELIVERED, CANCELED).
 * Sienge pelo /api/sienge-proxy com o login (siengeFetchWithRetry, definido em vendas.js). Só leitura.
 * Saldo em aberto do pedido (itens × entregas): o mesmo cálculo de Fiscal › Rastrear pedido (saldoAberto).
 */
(function () {
  "use strict";

  const ABERTOS = ["PENDING", "PARTIALLY_DELIVERED"];
  const SIT = { PENDING: "Pendente", PARTIALLY_DELIVERED: "Parcial" };
  const FAIXAS = [
    { id: "a", nome: "Até 15 dias", de: 0, ate: 15 },
    { id: "b", nome: "16 a 30 dias", de: 16, ate: 30 },
    { id: "c", nome: "31 a 60 dias", de: 31, ate: 60 },
    { id: "d", nome: "Mais de 60", de: 61, ate: 1e9 }
  ];
  // 10/12/2026: período grande travava a busca no Sienge. Padrão: do 1º dia do mês anterior ao último do mês seguinte.
  const CHAVE = "integra-celular-compras-v2";
  const CHAVE_NOMES = "integra-celular-compras-nomes-v1";
  const ymd = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  function periodoPadrao() {
    const h = new Date();
    return { ini: ymd(new Date(h.getFullYear(), h.getMonth() - 1, 1)), fim: ymd(new Date(h.getFullYear(), h.getMonth() + 2, 0)) };
  }
  const est = { periodo: periodoPadrao(), raiz: null, carregando: false, erro: "", pedidos: null, em: 0, faixa: "", fObra: "", fForn: "", busca: "", aberto: "", itens: {}, nomes: { obra: {}, forn: {} }, mostrar: 30 };

  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const int = (n) => Math.round(Number(n) || 0).toLocaleString("pt-BR");
  const brl = (n) => "R$ " + (Number(n) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const brlCurto = (n) => {
    const v = Number(n) || 0, a = Math.abs(v);
    if (a >= 1e6) return "R$ " + (v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + " mi";
    if (a >= 1e3) return "R$ " + (v / 1e3).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mil";
    return brl(v);
  };
  const dobra = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  const iso = (d) => d.toISOString().slice(0, 10);
  const dataBr = (s) => (s && s.length >= 10 ? s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(2, 4) : "—");
  const lista = (r) => (Array.isArray(r) ? r : (r && (r.results || r.data)) || []);
  const get = (ep, t) => window.siengeFetchWithRetry(ep, t || 4);

  function diasDesde(s) {
    if (!s) return 0;
    const d = new Date(String(s).slice(0, 10) + "T12:00:00");
    return Math.max(0, Math.floor((Date.now() - d.getTime()) / 864e5));
  }
  const faixaDe = (dias) => (FAIXAS.find((f) => dias >= f.de && dias <= f.ate) || FAIXAS[0]).id;

  function normalizar(p) {
    const data = String(p.date || p.purchaseOrderDate || p.createdAt || "").slice(0, 10);
    return {
      id: String(p.id != null ? p.id : p.purchaseOrderId),
      data,
      dias: diasDesde(data),
      status: String(p.status || "").toUpperCase(),
      valor: Number(p.totalAmount != null ? p.totalAmount : p.totalValue) || 0,
      forn: p.supplierId != null ? String(p.supplierId) : "",
      fornNome: p.supplierName || "",
      obra: p.buildingId != null ? String(p.buildingId) : "",
      obraNome: p.buildingName || "",
      atraso: p.deliveryLate === true,
      autorizado: p.authorized !== false,
      obs: String(p.notes || p.internalNotes || "").trim().slice(0, 200)
    };
  }

  /** Todas as páginas de /purchase-orders com os filtros dados (200 por vez, como o Sienge permite). */
  async function paginas(filtro) {
    const out = [];
    for (let off = 0; off < 20000; off += 200) {
      const r = await get(`/purchase-orders?${filtro}&limit=200&offset=${off}`);
      const l = lista(r);
      out.push(...l);
      const total = r && r.resultSetMetadata && Number(r.resultSetMetadata.count);
      if (l.length < 200 || (total && off + 200 >= total)) break;
    }
    return out;
  }

  async function buscarPedidos() {
    const janela = `startDate=${est.periodo.ini}&endDate=${est.periodo.fim}`;
    let brutos = [];
    try {
      // Filtro pela situação no próprio Sienge (mais leve).
      for (const st of ABERTOS) brutos.push(...await paginas(`${janela}&status=${st}&authorized=true`));
    } catch (e) {
      if (e && e.status !== 400) throw e;
      brutos = await paginas(janela); // versão da API sem esses filtros: filtra aqui
    }
    const vistos = {};
    return brutos.map(normalizar).filter((p) => {
      if (!p.id || vistos[p.id]) return false;
      vistos[p.id] = true;
      return ABERTOS.indexOf(p.status) >= 0 && p.autorizado;
    }).sort((a, b) => b.dias - a.dias || Number(a.id) - Number(b.id));
  }

  function lerNomes() {
    try { const c = JSON.parse(localStorage.getItem(CHAVE_NOMES) || "null"); if (c && c.obra && c.forn) est.nomes = c; } catch (e) {}
  }
  function guardarNomes() { try { localStorage.setItem(CHAVE_NOMES, JSON.stringify(est.nomes)); } catch (e) {} }

  /** Nomes das obras (empreendimentos do Sienge) e dos fornecedores, guardados no aparelho. */
  async function completarNomes() {
    const pedidos = est.pedidos || [];
    const faltaObra = pedidos.some((p) => p.obra && !p.obraNome && !est.nomes.obra[p.obra]);
    if (faltaObra) {
      try {
        for (let off = 0; off < 5000; off += 200) {
          const l = lista(await get(`/enterprises?limit=200&offset=${off}`, 2));
          l.forEach((e) => { if (e && e.id != null) est.nomes.obra[String(e.id)] = String(e.name || e.commercialName || e.id).trim(); });
          if (l.length < 200) break;
        }
      } catch (e) {}
      guardarNomes(); pintar();
    }
    const ids = [...new Set(pedidos.filter((p) => p.forn && !p.fornNome && !est.nomes.forn[p.forn]).map((p) => p.forn))];
    for (let i = 0; i < ids.length; i += 4) {
      await Promise.all(ids.slice(i, i + 4).map(async (id) => {
        try {
          const c = await get(`/creditors/${encodeURIComponent(id)}`, 2);
          est.nomes.forn[id] = String((c && (c.name || c.tradeName)) || "Fornecedor " + id).trim();
        } catch (e) { est.nomes.forn[id] = "Fornecedor " + id; }
      }));
      if (i % 20 === 0 || i + 4 >= ids.length) { guardarNomes(); pintar(); }
    }
  }
  const nomeObra = (p) => p.obraNome || est.nomes.obra[p.obra] || (p.obra ? "Obra " + p.obra : "Sem obra");
  const nomeForn = (p) => p.fornNome || est.nomes.forn[p.forn] || (p.forn ? "Fornecedor " + p.forn : "—");

  async function carregar(forcar) {
    if (!forcar) {
      try {
        const c = JSON.parse(localStorage.getItem(CHAVE) || "null");
        if (c && Date.now() - c.em < 10 * 60e3 && Array.isArray(c.pedidos) && c.ini === est.periodo.ini && c.fim === est.periodo.fim) {
          est.pedidos = c.pedidos.map((p) => Object.assign(p, { dias: diasDesde(p.data) })); est.em = c.em; pintar(); completarNomes(); return;
        }
      } catch (e) {}
    }
    est.carregando = true; est.erro = ""; pintar();
    try {
      if (typeof window.siengeFetchWithRetry !== "function") throw new Error("Conexão com o Sienge não carregou. Abra o app de novo.");
      est.pedidos = await buscarPedidos();
      est.em = Date.now();
      try { localStorage.setItem(CHAVE, JSON.stringify({ em: est.em, ini: est.periodo.ini, fim: est.periodo.fim, pedidos: est.pedidos })); } catch (e) {}
    } catch (e) {
      est.erro = (e && e.message) || String(e);
    }
    est.carregando = false;
    pintar();
    if (est.pedidos) completarNomes();
  }

  /** Itens do pedido e quanto falta entregar (quantidade em aberto × preço). */
  async function carregarItens(id) {
    if (est.itens[id] && !est.itens[id].erro) return;
    est.itens[id] = { carregando: true };
    pintar();
    try {
      const itens = lista(await get(`/purchase-orders/${encodeURIComponent(id)}/items?limit=200`, 3));
      const linhas = [];
      let aberto = 0;
      for (const it of itens.slice(0, 40)) {
        const unit = Number(it.netPrice) || Number(it.unitPrice) || 0;
        const qtd = Number(it.quantity) || 0;
        let qAberto = qtd;
        const ent = lista(await get(`/purchase-orders/${encodeURIComponent(id)}/items/${it.itemNumber}/delivery-schedules?limit=40`, 2).catch(() => null));
        if (ent.length) qAberto = ent.reduce((s, e) => s + Math.max(0, Number(e.openQuantity) || 0), 0);
        const vAberto = ent.length ? qAberto * unit : Number(it.totalAmount != null ? it.totalAmount : it.totalPrice) || unit * qtd;
        aberto += vAberto;
        linhas.push({ desc: [it.resourceDescription, it.detailDescription].filter(Boolean).join(" · ") || "Item " + it.itemNumber, un: it.unitOfMeasure || it.unit || "", qtd, qAberto, vAberto });
      }
      est.itens[id] = { linhas, aberto, mais: Math.max(0, itens.length - 40) };
    } catch (e) {
      est.itens[id] = { erro: (e && e.message) || String(e) };
    }
    pintar();
  }

  function filtrados(semFaixa) {
    const q = dobra(est.busca).trim();
    return (est.pedidos || []).filter((p) => (semFaixa || !est.faixa || faixaDe(p.dias) === est.faixa)
      && (!est.fObra || p.obra === est.fObra)
      && (!est.fForn || p.forn === est.fForn)
      && (!q || dobra(p.id + " " + nomeObra(p) + " " + nomeForn(p)).indexOf(q) >= 0));
  }

  function htmlDetalhe(p) {
    const d = est.itens[p.id];
    let corpo = `<div class="carregando pequeno"><div class="giro"></div>Lendo os itens…</div>`;
    if (d && d.erro) corpo = `<p class="cp-erro">Não foi possível ler os itens: ${esc(d.erro)} <button type="button" class="vd-link" data-itens="${esc(p.id)}">Tentar de novo</button></p>`;
    else if (d && d.linhas) {
      corpo = `<div class="cp-aberto">Falta entregar: <b>${brl(d.aberto)}</b> <small>de ${brl(p.valor)}</small></div>
        <ul class="cp-itens">${d.linhas.map((l) => `<li class="${l.qAberto > 0 ? "" : "ok"}"><span>${esc(l.desc)}</span><small>${l.qAberto > 0 ? `${int(l.qAberto)} de ${int(l.qtd)} ${esc(l.un)} em aberto · ${brl(l.vAberto)}` : "entregue"}</small></li>`).join("")}</ul>
        ${d.mais ? `<p class="muted">+ ${int(d.mais)} itens</p>` : ""}`;
    }
    return `<div class="cp-det">
      <div class="cp-det-lin"><span>Fornecedor</span><b>${esc(nomeForn(p))}</b></div>
      <div class="cp-det-lin"><span>Obra</span><b>${esc(nomeObra(p))}</b></div>
      <div class="cp-det-lin"><span>Data do pedido</span><b>${dataBr(p.data)} · ${int(p.dias)} dias</b></div>
      ${p.atraso ? `<div class="cp-det-lin"><span>Entrega</span><b class="ruim">atrasada no Sienge</b></div>` : ""}
      ${p.obs ? `<div class="cp-obs">${esc(p.obs)}</div>` : ""}
      ${corpo}
    </div>`;
  }

  function htmlPeriodo() {
    return `<div class="card cp-periodo">
        <label>De <input type="date" id="cp-ini" value="${esc(est.periodo.ini)}"></label>
        <label>Até <input type="date" id="cp-fim" value="${esc(est.periodo.fim)}"></label>
        <button type="button" id="cp-buscar">Buscar</button>
        ${est.periodo.ini !== periodoPadrao().ini || est.periodo.fim !== periodoPadrao().fim ? `<button type="button" class="vd-link" id="cp-padrao">Voltar ao padrão</button>` : ""}
        <small>Data do pedido. Padrão: mês anterior, atual e seguinte. Períodos longos deixam o Sienge lento.</small>
      </div>`;
  }
  function ligarPeriodo(raiz) {
    const novoPeriodo = (ini, fim) => {
      if (!ini || !fim || ini > fim) { est.erro = "Período inválido: a data inicial tem de vir antes da final."; pintar(); return; }
      est.periodo = { ini, fim }; est.pedidos = null; est.aberto = ""; est.mostrar = 30; carregar(true);
    };
    const b = raiz.querySelector("#cp-buscar");
    if (b) b.onclick = () => novoPeriodo(raiz.querySelector("#cp-ini").value, raiz.querySelector("#cp-fim").value);
    const pp = raiz.querySelector("#cp-padrao");
    if (pp) pp.onclick = () => { const d = periodoPadrao(); novoPeriodo(d.ini, d.fim); };
  }

  function pintar() {
    const raiz = est.raiz;
    if (!raiz) return;
    if (!est.pedidos) {
      raiz.innerHTML = est.carregando ? `<div class="carregando"><div class="giro"></div>Buscando os pedidos de compra no Sienge…</div>`
        : `<div class="aviso"><b>Não foi possível carregar</b>${esc(est.erro)}<br><br><button type="button" class="btn" id="cp-de-novo">Tentar de novo</button></div>${htmlPeriodo()}`;
      const b = raiz.querySelector("#cp-de-novo");
      if (b) b.onclick = () => carregar(true);
      ligarPeriodo(raiz);
      return;
    }
    const base = filtrados(true);
    const vis = filtrados(false);
    const soma = (l) => l.reduce((s, p) => s + p.valor, 0);
    const mais30 = base.filter((p) => p.dias > 30);
    const opt = (v, rot, atual) => `<option value="${esc(v)}" ${v === atual ? "selected" : ""}>${esc(rot)}</option>`;
    const obras = {}, forns = {};
    (est.pedidos || []).forEach((p) => { if (p.obra) obras[p.obra] = nomeObra(p); if (p.forn) forns[p.forn] = nomeForn(p); });
    const ordena = (o) => Object.keys(o).sort((a, b) => o[a].localeCompare(o[b], "pt-BR"));
    const hora = est.em ? new Date(est.em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "";

    const faixas = FAIXAS.map((f) => {
      const l = base.filter((p) => faixaDe(p.dias) === f.id);
      return `<button type="button" class="cp-faixa f-${f.id}${est.faixa === f.id ? " on" : ""}" data-faixa="${f.id}"><b>${int(l.length)}</b><span>${esc(f.nome)}</span><small>${brlCurto(soma(l))}</small></button>`;
    }).join("");

    const linha = (p) => {
      const ab = est.aberto === p.id;
      return `<div class="cp-box${ab ? " aberto" : ""}">
        <button type="button" class="cp-lin" data-ped="${esc(p.id)}">
          <span class="cp-dias f-${faixaDe(p.dias)}"><b>${int(p.dias)}</b>dias</span>
          <span class="cp-tx"><b>Pedido ${esc(p.id)}</b><span>${esc(nomeForn(p))}</span><small>${esc(nomeObra(p))} · ${dataBr(p.data)}</small></span>
          <span class="cp-val"><b>${brlCurto(p.valor)}</b><i class="cp-sit ${p.status === "PENDING" ? "pend" : "parc"}">${SIT[p.status] || p.status}</i></span>
        </button>
        ${ab ? htmlDetalhe(p) : ""}
      </div>`;
    };

    raiz.innerHTML = `
      <div class="vd-barra"><span>Pedidos autorizados sem nota${hora ? " · " + hora : ""}</span><button type="button" id="cp-recarregar">${est.carregando ? "Atualizando…" : "Atualizar"}</button></div>
      ${htmlPeriodo()}
      ${est.erro ? `<p class="cp-erro">${esc(est.erro)}</p>` : ""}
      <div class="cp-kpis">
        <div><b>${int(base.length)}</b><span>pedidos sem nota</span></div>
        <div><b>${brlCurto(soma(base))}</b><span>valor dos pedidos</span></div>
        <div class="${mais30.length ? "ruim" : ""}"><b>${int(mais30.length)}</b><span>há mais de 30 dias · ${brlCurto(soma(mais30))}</span></div>
      </div>
      <div class="cp-faixas">${faixas}</div>
      <div class="card cp-filtros">
        <select id="cp-f-obra">${opt("", "Todas as obras", est.fObra)}${ordena(obras).map((k) => opt(k, obras[k], est.fObra)).join("")}</select>
        <select id="cp-f-forn">${opt("", "Todos os fornecedores", est.fForn)}${ordena(forns).map((k) => opt(k, forns[k], est.fForn)).join("")}</select>
        <div class="vd-busca"><input type="search" id="cp-busca" placeholder="Nº do pedido, fornecedor ou obra" value="${esc(est.busca)}" autocomplete="off"></div>
        ${[est.faixa, est.fObra, est.fForn, est.busca].some(Boolean) ? `<button type="button" class="vd-link" id="cp-limpar">Limpar filtros</button>` : ""}
      </div>
      <div class="card cp-lista">
        ${vis.slice(0, est.mostrar).map(linha).join("") || `<p class="rk-vazio">Nenhum pedido sem nota com esse filtro.</p>`}
        ${vis.length > est.mostrar ? `<button type="button" class="es-mais" id="cp-mais">Mostrar mais ${int(Math.min(30, vis.length - est.mostrar))} de ${int(vis.length - est.mostrar)}</button>` : ""}
      </div>
      <details class="rk-regra"><summary>De onde vem</summary>
        Pedidos de compra do Sienge com data entre ${dataBr(est.periodo.ini)} e ${dataBr(est.periodo.fim)}, autorizados e ainda não atendidos por nota (situação Pendente ou Parcialmente entregue). Dias = desde a data do pedido. Valor = total do pedido; ao abrir um pedido, aparece quanto falta entregar, item a item.
      </details>`;

    raiz.querySelector("#cp-recarregar").onclick = () => carregar(true);
    ligarPeriodo(raiz);
    raiz.querySelectorAll("[data-faixa]").forEach((b) => { b.onclick = () => { const f = b.getAttribute("data-faixa"); est.faixa = est.faixa === f ? "" : f; est.mostrar = 30; pintar(); }; });
    raiz.querySelectorAll("[data-ped]").forEach((b) => {
      b.onclick = () => { const id = b.getAttribute("data-ped"); est.aberto = est.aberto === id ? "" : id; pintar(); if (est.aberto) carregarItens(id); };
    });
    raiz.querySelectorAll("[data-itens]").forEach((b) => { b.onclick = () => { est.itens[b.getAttribute("data-itens")] = null; carregarItens(b.getAttribute("data-itens")); }; });
    const sel = (id, campo) => { const el = raiz.querySelector(id); if (el) el.onchange = () => { est[campo] = el.value; est.mostrar = 30; pintar(); }; };
    sel("#cp-f-obra", "fObra"); sel("#cp-f-forn", "fForn");
    const lp = raiz.querySelector("#cp-limpar");
    if (lp) lp.onclick = () => { est.faixa = ""; est.fObra = ""; est.fForn = ""; est.busca = ""; pintar(); };
    const mais = raiz.querySelector("#cp-mais");
    if (mais) mais.onclick = () => { est.mostrar += 30; pintar(); };
    const busca = raiz.querySelector("#cp-busca");
    let espera = null;
    if (busca) busca.oninput = () => {
      clearTimeout(espera);
      espera = setTimeout(() => {
        est.busca = busca.value; est.mostrar = 30; pintar();
        const novo = est.raiz && est.raiz.querySelector("#cp-busca");
        if (novo) { novo.focus(); const n = novo.value.length; try { novo.setSelectionRange(n, n); } catch (e) {} }
      }, 300);
    };
  }

  function abrir(raiz) {
    est.raiz = raiz;
    lerNomes();
    if (est.pedidos) { pintar(); return; }
    carregar(false);
  }

  window.IntegraCelularCompras = { abrir, _est: est, _faixaDe: faixaDe };
})();
