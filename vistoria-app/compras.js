/*
 * Integra no celular › Compras.
 * 18/12/2026: prazo de pagamento pelas notas PAGAS no mês escolhido (dias da emissão até o pagamento de cada parcela,
 * média ponderada pelo valor; IND().pagasNoMes). Contas a pagar separadas por empresa; tocar no título abre os
 * detalhes (Sienge /bills) e o botão Ver anexos usa o visualizador do app (IntegraCelularMkt.verNota).
 * 11/12/2026: a tela inicial ficou enxuta: pendências da área (títulos a pagar vencidos e que vencem em 7 dias)
 * e os prazos das notas do mês (NFE/NFS/NFJ: emissão → lançamento, emissão → 1º pagamento e as pagas antes do
 * mínimo de 7 dias úteis, com filtro por credor). Cálculo em /js/compras/compras-indicadores.js (o mesmo do
 * Integra › Compras › Dashboard). Gestor vê só o seu departamento; diretoria vê todos.
 * Os pedidos sem nota viraram uma tela secundária (link no fim).
 *
 * 10/12/2026: follow-up dos pedidos de compra sem nota.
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
  const est = { periodo: periodoPadrao(), raiz: null, carregando: false, erro: "", pedidos: null, em: 0, faixa: "", fObra: "", fForn: "", busca: "", aberto: "", itens: {}, nomes: { obra: {}, forn: {}, emp: {} }, mostrar: 30, vista: "inicio" };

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
    try { const c = JSON.parse(localStorage.getItem(CHAVE_NOMES) || "null"); if (c && c.obra && c.forn) est.nomes = Object.assign({ emp: {} }, c); } catch (e) {}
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

  function pintarPedidos() {
    const raiz = est.raiz;
    if (!raiz) return;
    if (!est.pedidos) {
      raiz.innerHTML = est.carregando ? `<div class="carregando"><div class="giro"></div>Buscando os pedidos de compra no Sienge…</div>`
        : `<button type="button" class="ci-voltar" id="ci-voltar">‹ Compras</button><div class="aviso"><b>Não foi possível carregar</b>${esc(est.erro)}<br><br><button type="button" class="btn" id="cp-de-novo">Tentar de novo</button></div>${htmlPeriodo()}`;
      const b = raiz.querySelector("#cp-de-novo");
      if (b) b.onclick = () => carregar(true);
      const v = raiz.querySelector("#ci-voltar");
      if (v) v.onclick = () => { est.vista = "inicio"; pintar(); };
      ligarPeriodo(raiz);
      return;
    }
    const base = filtrados(true);
    const vis = filtrados(false);
    const soma = (l) => l.reduce((s, p) => s + p.valor, 0);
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
      <div class="vd-barra u-cab"><button type="button" class="u-volta" id="ci-voltar" aria-label="Voltar para Compras">‹</button><span>Pedidos autorizados sem nota${hora ? " · " + hora : ""}</span><button type="button" id="cp-recarregar">${est.carregando ? "Atualizando…" : "Atualizar"}</button></div>
      ${htmlPeriodo()}
      ${est.erro ? `<p class="cp-erro">${esc(est.erro)}</p>` : ""}
      <div class="cp-kpis">
        <div><b>${int(base.length)}</b><span>pedidos sem nota</span></div>
        <div><b>${brlCurto(soma(base))}</b><span>valor dos pedidos</span></div>
      </div>
      <div class="cp-faixas-tit">Tempo desde o pedido</div><div class="cp-faixas">${faixas}</div>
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
    raiz.querySelector("#ci-voltar").onclick = () => { est.vista = "inicio"; pintar(); window.scrollTo(0, 0); };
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

  /* ================= Início: pendências da área + prazos das notas ================= */
  const IND = () => window.ComprasIndicadores;
  const CHAVE_INI = "integra-celular-compras-inicio-v2";
  const ini = { mes: ymd(new Date()).slice(0, 7), pol: null, prazo: null, carregando: false, erroInd: "", erroPend: "", docs: null, pend: null, em: 0, ver: "", credor: "", emp: "" };
  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const nomeMes = (ym) => MESES[Number(ym.slice(5, 7)) - 1] + "/" + ym.slice(0, 4);
  const dias1 = (n) => (n == null || !Number.isFinite(n) ? "—" : n.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " d");
  const fimDoMes = (ym) => ymd(new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0));

  async function lerBase() {
    if (ini.pol) return;
    let pol = {}, prazo = "{}";
    try { const s = await window.DadosNucleo.lerConfig(IND().DOC, IND().COLECAO); if (s && s.exists()) pol = s.data() || {}; } catch (e) {}
    try { const g = await window.DadosNucleo.lerConfig("global"); if (g && g.exists()) prazo = (g.data() || {}).crm_compras_prazo_lancamento_v1 || "{}"; } catch (e) {}
    ini.pol = IND().lerPolitica(pol);
    ini.prazo = IND().lerPrazo(prazo);
  }

  const deptos = () => IND().deptosVisiveis(window.IntegraCelular && window.IntegraCelular.usuario ? window.IntegraCelular.usuario() : {}, ini.pol);
  function escopo() {
    const d = deptos();
    if (!d) return "Todos os departamentos";
    return d.length ? d.map((x) => x.name || x.id).join(", ") : "Sem departamento cadastrado";
  }

  /** /bulk-data/v1/outcome, dividindo o período quando o Sienge não aguenta. */
  async function outcome(de, ate, tipo, prof) {
    const ep = `/bulk-data/v1/outcome?startDate=${de}&endDate=${ate}&selectionType=${tipo}&correctionIndexerId=0&correctionDate=2023-01-01&withAuthorizations=false`;
    try {
      return lista(await get(ep, 2));
    } catch (e) {
      const n = IND().dias(de, ate);
      if ((prof || 0) > 4 || !(n >= 14) || [500, 502, 503, 504, 507].indexOf(Number(e && e.status)) < 0) throw e;
      const meio = IND().somarDias(de, Math.floor(n / 2));
      return (await outcome(de, meio, tipo, (prof || 0) + 1)).concat(await outcome(IND().somarDias(meio, 1), ate, tipo, (prof || 0) + 1));
    }
  }

  /** Linha compacta do cache do Integra (compras_dashboard_cache_v2/<AAAA-MM>, ver compras-dashboard.js › compactar). */
  function doCache(a) {
    if (!Array.isArray(a) || a[0] == null) return null;
    return {
      id: String(a[0]), parcela: String(a[1] || ""), doc: String(a[2] || ""), docNome: String(a[3] || ""),
      issue: IND().iso(a[4]), registered: IND().iso(a[5]), due: IND().iso(a[6]), amount: Number(a[7]) || 0,
      depts: String(a[8] || "").split("\n").filter(Boolean).map((t) => { const x = t.split("\t"); return { id: x[0] || "", name: x[1] || "" }; }),
      credor: String(a[9] || ""), pago1: IND().iso(a[10]), saldo: a[11] == null ? null : Number(a[11]), numero: String(a[12] || "")
    };
  }

  /** 18/12/2026: parcelas PAGAS no mês (data de pagamento): do cache do Integra (compras_pagas_cache_v1, rotina das 7h)
   *  quando está fresco (mês fechado: sempre; mês atual: 12 h); senão, do Sienge (selectionType=P). */
  async function parcelasDoMes(mes, forcar) {
    const atual = mes === ymd(new Date()).slice(0, 7);
    const doMes = (r) => r && r.pago1 && r.pago1.slice(0, 7) === mes;
    if (!forcar) {
      try {
        const s = await window.DadosNucleo.lerConfig(mes, "compras_pagas_cache_v1");
        const d = s && s.exists() ? s.data() : null;
        const idade = d && d.em ? Date.now() - Date.parse(d.em) : Infinity;
        if (d && d.payload && (!atual || idade < 12 * 3600e3)) return JSON.parse(d.payload || "[]").map(doCache).filter(doMes);
      } catch (e) {}
    }
    const fim = atual ? ymd(new Date()) : fimDoMes(mes);
    const brutos = await outcome(mes + "-01", fim, "P");
    return IND().juntarParcelas(brutos.map(IND().linhaDoTitulo)).filter(doMes);
  }

  async function carregarInicio(forcar) {
    if (ini.carregando) return;
    const chave = CHAVE_INI + ":" + ini.mes;
    if (!forcar) {
      try {
        const c = JSON.parse(localStorage.getItem(chave) || "null");
        if (c && Date.now() - c.em < 15 * 60e3) { await lerBase(); ini.docs = c.docs; ini.pend = c.pend; ini.em = c.em; pintar(); return; }
      } catch (e) {}
    }
    ini.carregando = true; ini.erroInd = ""; ini.erroPend = ""; pintar();
    try {
      if (typeof window.siengeFetchWithRetry !== "function") throw new Error("Conexão com o Sienge não carregou. Abra o app de novo.");
      await lerBase();
      const vis = deptos();
      const hoje = ymd(new Date());
      const [ind, pend] = await Promise.allSettled([
        parcelasDoMes(ini.mes, forcar).then((p) => IND().pagasNoMes(p, ini.mes, ini.pol, ini.prazo).filter((d) => IND().noDepto(d, vis))),
        outcome(IND().somarDias(hoje, -180), IND().somarDias(hoje, 7), "D").then((b) => {
          const linhas = IND().juntarParcelas(b.map(IND().linhaDoTitulo)).filter((r) => r && IND().noDepto(r, vis));
          return IND().emAberto(linhas, hoje, IND().somarDias(hoje, 7));
        })
      ]);
      if (ind.status === "fulfilled") ini.docs = ind.value; else { ini.docs = null; ini.erroInd = (ind.reason && ind.reason.message) || "Falha ao ler as notas do mês."; }
      if (pend.status === "fulfilled") ini.pend = pend.value; else { ini.pend = null; ini.erroPend = (pend.reason && pend.reason.message) || "Falha ao ler os títulos a pagar."; }
      ini.em = Date.now();
      if (ini.docs && ini.pend) { try { localStorage.setItem(chave, JSON.stringify({ em: ini.em, docs: ini.docs, pend: ini.pend })); } catch (e) {} }
      if (ini.pend) completarEmpresas(ini.pend);
    } catch (e) {
      ini.erroInd = ini.erroPend = (e && e.message) || String(e);
    }
    ini.carregando = false;
    pintar();
  }

  const valorTit = (r) => (r.saldo != null && r.saldo > 0 ? r.saldo : r.amount);
  const plural = (n, um, varios) => int(n) + " " + (n === 1 ? um : varios);

  function linhaTitulo(r) {
    const quando = r.vencida ? `há ${plural(-r.dias, "dia", "dias")}` : r.dias === 0 ? "hoje" : `em ${plural(r.dias, "dia", "dias")}`;
    return `<div class="cx-it cx-toca" data-tit="${esc(r.id)}" role="button" tabindex="0">
      <span class="cx-dot ${r.vencida ? "ruim" : "aten"}"></span>
      <div class="cx-it-tx"><b>${esc(r.credor || "Credor não informado")}</b><small>${esc(r.doc)}${r.numero ? " " + esc(r.numero) : ""} · vence ${dataBr(r.due)}</small></div>
      <div class="cx-it-val"><b>${brlCurto(valorTit(r))}</b><small class="${r.vencida ? "ruim" : "aten"}">${r.vencida ? "venceu " : "vence "}${quando}</small></div>
    </div>`;
  }

  /** Barra do prazo médio de pagamento com a marca da política. */
  function barraPrazo(g, r, alvo) {
    const v = r.pag;
    const max = Math.max(alvo * 1.6, v || 0, 1);
    const pct = v == null ? 0 : Math.min(100, (v / max) * 100);
    const marca = Math.min(100, (alvo / max) * 100);
    const ok = v != null && v >= alvo;
    return `<div class="cx-pz">
      <div class="cx-pz-top">
        <span class="cx-pz-g">${g}<small>${plural(r.n, "nota", "notas")}</small></span>
        <span class="cx-pz-v ${v == null ? "" : ok ? "bom" : "aten"}">${v == null ? "sem pagamento" : dias1(v).replace(" d", " dias")}</span>
      </div>
      <div class="cx-pz-barra"><i class="${ok ? "bom" : "aten"}" style="width:${pct.toFixed(1)}%"></i><em style="left:${marca.toFixed(1)}%"></em></div>
      <div class="cx-pz-rod"><span>Lançamento em ${dias1(r.lanc).replace(" d", " dias")}</span><span>política ${alvo} dias</span></div>
    </div>`;
  }

  function pintarInicio() {
    const raiz = est.raiz;
    if (!raiz) return;
    const hora = ini.em ? new Date(ini.em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "";
    const pend = ini.pend || [];
    const venc = pend.filter((r) => r.vencida), avenc = pend.filter((r) => !r.vencida);
    const soma = (l) => l.reduce((s, r) => s + valorTit(r), 0);
    const esqueleto = `<div class="cx-esq"><i></i><i></i><i></i></div>`;
    const mesesOpc = IND().meses(ymd(new Date()).slice(0, 7), 6).reverse();

    // Contas a pagar
    let blocoPend;
    if (ini.pend) {
      const lista = ini.ver === "vencidas" ? venc : ini.ver === "avencer" ? avenc : null;
      const tile = (id, rot, l, cls) => `<button type="button" class="cx-tile ${l.length ? cls : "zero"}${ini.ver === id ? " on" : ""}" data-ver="${id}">
          <span class="cx-tile-rot">${rot}</span><b>${brlCurto(soma(l))}</b><small>${l.length ? plural(l.length, "título", "títulos") : "nenhum título"}</small></button>`;
      blocoPend = `<div class="cx-tiles">${tile("vencidas", "Vencidas", venc, "ruim")}${tile("avencer", "Próximos 7 dias", avenc, "aten")}</div>
        ${lista ? listaPorEmpresa(lista, soma) : ""}`;
    } else blocoPend = ini.carregando ? esqueleto : `<p class="cx-erro">${esc(ini.erroPend)}</p>`;

    // Prazos das notas
    let blocoInd;
    if (ini.docs) {
      const barras = IND().GRUPOS.map((g) => barraPrazo(g, IND().resumo(ini.docs.filter((d) => d.grupo === g)), ini.pol.grupos[g].prazo)).join("");
      const antes = ini.docs.filter((d) => d.antes).sort((a, b) => b.diasAntes - a.diasAntes);
      const credores = [...new Set(antes.map((d) => d.credor || "—"))].sort((a, b) => a.localeCompare(b, "pt-BR"));
      if (ini.credor && credores.indexOf(ini.credor) < 0) ini.credor = "";
      const vis = ini.credor ? antes.filter((d) => (d.credor || "—") === ini.credor) : antes;
      const aberto = ini.ver === "antes";
      blocoInd = `${barras}
        ${antes.length ? `<button type="button" class="cx-alerta${aberto ? " on" : ""}" data-ver="antes">
            <span class="cx-alerta-ic">!</span><span class="cx-alerta-tx"><b>${plural(antes.length, "nota paga", "notas pagas")} antes do mínimo</b><small>Menos de 7 dias úteis após o lançamento</small></span><i>${aberto ? "Ocultar" : "Ver"}</i></button>`
          : `<div class="cx-ok">Nenhuma nota paga antes do mínimo.</div>`}
        ${aberto && antes.length ? `<div class="cx-lista">
          ${credores.length > 1 ? `<select id="ci-credor" class="cx-sel"><option value="">Todos os credores (${credores.length})</option>${credores.map((c) => `<option value="${esc(c)}" ${c === ini.credor ? "selected" : ""}>${esc(c)} (${antes.filter((d) => (d.credor || "—") === c).length})</option>`).join("")}</select>` : ""}
          ${vis.map((d) => `<div class="cx-it cx-toca" data-tit="${esc(d.id)}" role="button" tabindex="0"><span class="cx-dot ruim"></span><div class="cx-it-tx"><b>${esc(d.credor || "—")}</b><small>${esc(d.grupo)} ${esc(d.numero || d.doc)} · emitida ${dataBr(d.issue)} · lançada ${dataBr(d.registered)} · paga ${dataBr(d.pago1)}</small></div>
            <div class="cx-it-val"><b>${brlCurto(d.valor)}</b><small class="ruim">${plural(d.diasAntes, "dia", "dias")} antes</small></div></div>`).join("")}
        </div>` : ""}`;
    } else blocoInd = ini.carregando ? esqueleto : `<p class="cx-erro">${esc(ini.erroInd)}</p>`;

    raiz.innerHTML = `
      <div class="cx-hero">
        <div class="cx-hero-top">
          <div><small>Compras</small><b>${esc(escopo())}</b></div>
          <button type="button" class="cx-hero-at" id="ci-atualizar" aria-label="Atualizar">${ini.carregando ? "…" : "↻"}</button>
        </div>
        <div class="cx-hero-num">
          <div><span>Em aberto até 7 dias</span><b>${ini.pend ? brlCurto(soma(pend)) : "—"}</b><small>${ini.pend ? plural(pend.length, "título", "títulos") : ""}</small></div>
          <div><span>Pagas em ${nomeMes(ini.mes)}</span><b>${ini.docs ? int(ini.docs.length) : "—"}</b><small>${ini.docs ? brlCurto(ini.docs.reduce((t, d) => t + (Number(d.valor) || 0), 0)) : ""}</small></div>
        </div>
        <div class="cx-hero-rod">${ini.carregando ? "Atualizando com o Sienge…" : hora ? "Atualizado às " + hora : ""}</div>
      </div>

      <section class="cx-sec">
        <div class="cx-sec-h"><div><b>Contas a pagar da área</b><small>Toque para ver os títulos</small></div></div>
        ${blocoPend}
      </section>

      <section class="cx-sec">
        <div class="cx-sec-h"><div><b>Prazo de pagamento das notas</b><small>Notas pagas em ${nomeMes(ini.mes)} · dias da emissão até o pagamento</small></div>
          <select id="ci-mes" class="cx-mes">${mesesOpc.map((m) => `<option value="${m}" ${m === ini.mes ? "selected" : ""}>${nomeMes(m)}</option>`).join("")}</select></div>
        ${blocoInd}
      </section>

      ${aprLink()}
      <button type="button" class="cx-link" id="ci-pedidos"><span class="cx-link-ic">📦</span><span class="cx-link-tx"><b>Pedidos de compra sem nota</b><small>Autorizados e ainda não atendidos</small></span><i>›</i></button>

      <details class="cx-regra"><summary>Como é calculado</summary>
        O mês escolhido é o mês do pagamento: entram as parcelas pagas nesse mês, de notas emitidas em qualquer data. A barra mostra o PMP (prazo médio de pagamento): para cada parcela paga no mês, os dias corridos da emissão da nota até o pagamento, em média ponderada pelo valor pago; o traço é o prazo da política (${ini.pol ? `NFE ${ini.pol.grupos.NFE.prazo}, NFS ${ini.pol.grupos.NFS.prazo} e NFJ ${ini.pol.grupos.NFJ.prazo} dias` : "NFE 30, NFS 15 e NFJ 15 dias"}): verde quando paga no prazo da política, laranja quando paga antes. "Antes do mínimo" = parcela paga no mês antes do calendário de Compras › Configurações (contado do lançamento). Contas a pagar = títulos sem pagamento, vencidos ou vencendo nos próximos 7 dias, separados por empresa; toque no título para ver os detalhes e os anexos.
      </details>`;

    raiz.querySelector("#ci-atualizar").onclick = () => carregarInicio(true);
    const bap = raiz.querySelector("#ci-aprovar");
    if (bap) bap.onclick = () => { est.vista = "aprovar"; window.scrollTo(0, 0); pintar(); if (!apr.dados) aprCarregar(false); };
    raiz.querySelector("#ci-pedidos").onclick = () => { est.vista = "pedidos"; window.scrollTo(0, 0); if (est.pedidos) pintar(); else carregar(false); };
    raiz.querySelector("#ci-mes").onchange = (e) => { ini.mes = e.target.value; ini.docs = null; ini.credor = ""; if (ini.ver === "antes") ini.ver = ""; carregarInicio(false); };
    raiz.querySelectorAll("[data-ver]").forEach((b) => { b.onclick = () => { const v = b.getAttribute("data-ver"); ini.ver = ini.ver === v ? "" : v; pintar(); }; });
    const cr = raiz.querySelector("#ci-credor");
    if (cr) cr.onchange = () => { ini.credor = cr.value; pintar(); };
    const ce = raiz.querySelector("#ci-emp");
    if (ce) ce.onchange = () => { ini.emp = ce.value; pintar(); };
    raiz.querySelectorAll("[data-tit]").forEach((el) => {
      const abre = () => {
        const id = el.getAttribute("data-tit");
        const r = (ini.pend || []).find((x) => String(x.id) === id) || (ini.docs || []).find((x) => String(x.id) === id) || {};
        abrirTitulo(id, r);
      };
      el.onclick = abre;
      el.onkeydown = (e) => { if (e.key === "Enter") abre(); };
    });
  }

  /* ---------- 18/12/2026: Contas a pagar por empresa ---------- */
  const nomeEmp = (r) => r.empresaNome || est.nomes.emp[r.empresa] || (r.empresa ? "Empresa " + r.empresa : "Sem empresa");
  async function completarEmpresas(linhas) {
    const ids = [...new Set((linhas || []).filter((r) => r.empresa && !r.empresaNome && !est.nomes.emp[r.empresa]).map((r) => r.empresa))];
    if (!ids.length) return;
    for (const id of ids) {
      try {
        const c = await get(`/companies/${encodeURIComponent(id)}`, 2);
        est.nomes.emp[id] = String((c && (c.name || c.tradeName)) || "Empresa " + id).trim();
      } catch (e) { est.nomes.emp[id] = "Empresa " + id; }
    }
    guardarNomes();
    if (est.vista === "inicio") pintar();
  }
  function listaPorEmpresa(lista, soma) {
    const grupos = new Map();
    lista.forEach((r) => { const k = String(r.empresa || ""); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(r); });
    const todos = [...grupos.entries()].map(([k, l]) => ({ k, nome: nomeEmp(l[0]), l, total: soma(l) })).sort((a, b) => b.total - a.total);
    if (ini.emp && !grupos.has(ini.emp)) ini.emp = "";
    const vis = ini.emp ? todos.filter((g) => g.k === ini.emp) : todos;
    const sel = todos.length > 1
      ? `<select id="ci-emp" class="cx-sel"><option value="">Todas as empresas (${todos.length})</option>${todos.map((g) => `<option value="${esc(g.k)}" ${g.k === ini.emp ? "selected" : ""}>${esc(g.nome)} (${g.l.length})</option>`).join("")}</select>` : "";
    if (!lista.length) return `<div class="cx-lista"><p class="cx-vazio">Nenhum título aqui.</p></div>`;
    return `<div class="cx-lista">${sel}${vis.map((g) => `<div class="cx-emp"><b>${esc(g.nome)}</b><small>${plural(g.l.length, "título", "títulos")} · ${brlCurto(g.total)}</small></div>
      ${g.l.slice(0, 40).map(linhaTitulo).join("")}${g.l.length > 40 ? `<p class="cx-vazio">+ ${int(g.l.length - 40)} títulos desta empresa</p>` : ""}`).join("")}</div>`;
  }

  /* ---------- 18/12/2026: detalhe do título a pagar (só leitura) ---------- */
  function fecharTitulo() { const f = document.getElementById("cx-folha"); if (f) f.remove(); document.body.classList.remove("cx-folha-aberta"); }
  async function abrirTitulo(id, r) {
    fecharTitulo();
    const tid = String(id || "").replace(/\D/g, "");
    if (!tid) return;
    const f = document.createElement("div");
    f.id = "cx-folha"; f.className = "cx-folha";
    const nomeArq = [r.doc, r.numero].filter(Boolean).join(" ") + (r.credor ? " - " + r.credor : "");
    f.innerHTML = `<div class="cx-folha-box" role="dialog" aria-modal="true">
      <div class="cx-folha-top"><div><small>Título ${esc(tid)}</small><b>${esc(r.credor || "Título a pagar")}</b></div><button type="button" class="cx-folha-x">Fechar</button></div>
      <div class="cx-folha-corpo"><div class="carregando"><div class="giro"></div>Lendo o título no Sienge…</div></div>
      <div class="cx-folha-rod"><button type="button" class="cx-folha-anexos">📎 Ver anexos</button></div></div>`;
    document.body.appendChild(f); document.body.classList.add("cx-folha-aberta");
    f.querySelector(".cx-folha-x").onclick = fecharTitulo;
    f.onclick = (e) => { if (e.target === f) fecharTitulo(); };
    f.querySelector(".cx-folha-anexos").onclick = () => {
      if (window.IntegraCelularMkt && typeof window.IntegraCelularMkt.verNota === "function") window.IntegraCelularMkt.verNota(tid, nomeArq || "Título " + tid);
      else alert("O visualizador de anexos não carregou. Atualize o app.");
    };
    const enc = encodeURIComponent(tid);
    const [bill, inst, aprop] = await Promise.all([
      get("/bills/" + enc, 2).catch(() => null),
      get("/bills/" + enc + "/installments?limit=200", 2).catch(() => null),
      get("/bills/" + enc + "/budget-categories", 2).catch(() => null)
    ]);
    if (!document.body.contains(f)) return;
    const corpo = f.querySelector(".cx-folha-corpo");
    if (!bill) { corpo.innerHTML = `<p class="cx-erro">Não foi possível ler o título ${esc(tid)} no Sienge agora. Feche e tente de novo.</p>`; return; }
    const empId = bill.debtorId != null ? String(bill.debtorId) : String(r.empresa || "");
    let emp = r.empresaNome || est.nomes.emp[empId] || "";
    if (!emp && empId) { try { const c = await get("/companies/" + encodeURIComponent(empId), 1); emp = String((c && (c.name || c.tradeName)) || ""); if (emp) { est.nomes.emp[empId] = emp; guardarNomes(); } } catch (e) {} }
    const parc = lista(inst).slice().sort((a, b) => (Number(a.installmentNumber) || 0) - (Number(b.installmentNumber) || 0));
    const hoje = ymd(new Date());
    const semAc = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const sitDe = (p) => { const s = semAc(p.situation); return /parcial/.test(s) ? ["Parcial", "aten"] : (!/nao pag|aberto/.test(s) && /pag/.test(s)) ? ["Paga", "bom"] : String(p.dueDate || "") < hoje ? ["Vencida", "ruim"] : ["A vencer", "aten"]; };
    const total = Number(bill.totalInvoiceAmount) || parc.reduce((t, p) => t + (Number(p.amount) || 0), 0);
    const campo = (rot, val) => `<div class="cx-fc"><span>${rot}</span><b>${val || "—"}</b></div>`;
    const ap = lista(aprop);
    corpo.innerHTML = `<div class="cx-fg">
        ${campo("Empresa", esc((empId ? empId + " - " : "") + (emp || "")))}
        ${campo("Documento", esc([bill.documentIdentificationId, bill.documentNumber].filter(Boolean).join(" ")))}
        ${campo("Emissão", dataBr(String(bill.issueDate || "").slice(0, 10)))}
        ${campo("Lançamento", dataBr(String(bill.registeredDate || r.registered || "").slice(0, 10)))}
        ${campo("Valor total", brl(total))}
        ${campo("Parcelas", String(bill.installmentsNumber || parc.length || "—"))}
      </div>
      ${bill.notes ? `<p class="cx-fobs">${esc(bill.notes)}</p>` : ""}
      <h5 class="cx-fh">Parcelas</h5>
      ${parc.length ? `<div class="cx-lista">${parc.map((p) => { const [t, c] = sitDe(p); return `<div class="cx-it"><span class="cx-dot ${c}"></span><div class="cx-it-tx"><b>Parcela ${esc(p.installmentNumber || "—")}</b><small>vence ${dataBr(String(p.dueDate || "").slice(0, 10))}${p.paymentType ? " · " + esc(p.paymentType) : ""}</small></div><div class="cx-it-val"><b>${brl(p.amount)}</b><small class="${c}">${t}</small></div></div>`; }).join("")}</div>` : `<p class="cx-vazio">Sem parcelas.</p>`}
      ${ap.length ? `<h5 class="cx-fh">Apropriação</h5><div class="cx-lista">${ap.map((a) => `<div class="cx-it"><div class="cx-it-tx"><b>Centro de custo ${esc(a.costCenterId)}</b><small>Plano financeiro ${esc(a.paymentCategoriesId || a.financialCategoryId || "—")}</small></div><div class="cx-it-val"><b>${brl(total * (Number(a.percentage) || 0) / 100)}</b><small>${(Number(a.percentage) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%</small></div></div>`).join("")}</div>` : ""}`;
  }

  // 15/12/2026: aprovar pedidos de compra e medições (rota /api/aprovacoes; o servidor confere as obras do aprovador).
  const apr = { eu: null, dados: null, carregando: false, erro: "", aba: "pedido" };
  async function aprApi(qs, corpo) {
    const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
    const h = token ? { "X-Integra-Token": token } : {};
    if (corpo) h["Content-Type"] = "application/json";
    const r = await fetch("/api/aprovacoes" + (qs || ""), corpo ? { method: "POST", headers: h, body: JSON.stringify(corpo) } : { headers: h });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || ("Erro " + r.status));
    return j;
  }
  async function aprCarregar(novo) {
    apr.carregando = true; apr.erro = "";
    if (est.vista === "aprovar") pintar();
    try { apr.dados = await aprApi("?acao=lista" + (novo ? "&novo=1" : "")); } catch (e) { apr.erro = e.message; }
    apr.carregando = false; pintar();
  }
  async function aprIniciar() {
    if (apr.eu) return;
    try { apr.eu = await aprApi("?acao=eu"); } catch (e) { apr.eu = { aprova: false }; }
    if (apr.eu.aprova) aprCarregar(false);
  }
  const aprSoma = (l) => (l || []).reduce((s, x) => s + (Number(x.valor) || 0), 0);
  function aprLink() {
    if (!apr.eu || !apr.eu.aprova) return "";
    const tudo = apr.dados ? [...(apr.dados.pedidos || []), ...(apr.dados.medicoes || []), ...(apr.dados.contratos || [])] : null;
    const n = tudo ? tudo.length : null;
    return `<button type="button" class="cx-link${n ? " cx-link-apr" : ""}" id="ci-aprovar"><span class="cx-link-ic">✅</span><span class="cx-link-tx"><b>Aprovar pedidos, medições e contratos</b><small>${n == null ? "Consultando o Sienge…" : n ? plural(n, "item aguardando", "itens aguardando") + " · " + brlCurto(aprSoma(tudo)) : "Nada aguardando aprovação"}</small></span><i>›</i></button>`;
  }
  function pintarAprovar() {
    const raiz = est.raiz; if (!raiz) return;
    const d = apr.dados || {};
    const P = d.pedidos || [], M = d.medicoes || [], K = d.contratos || [];
    const L = apr.aba === "pedido" ? P : apr.aba === "contrato" ? K : M;
    raiz.innerHTML = `<div class="cx-hero"><div class="cx-hero-top"><button type="button" class="u-volta claro" id="ca-voltar" aria-label="Voltar para Compras">‹</button><div style="flex:1"><small>Aguardando sua aprovação</small><b>${brlCurto(aprSoma(P) + aprSoma(M) + aprSoma(K))}</b></div>
        <button type="button" class="cx-hero-at" id="ca-atual" aria-label="Atualizar">${apr.carregando ? "…" : "↻"}</button></div>
        <div class="cx-hero-num ca-num3"><div><span>Pedidos</span><b>${P.length}</b><small>${brlCurto(aprSoma(P))}</small></div><div><span>Medições</span><b>${M.length}</b><small>${brlCurto(aprSoma(M))}</small></div><div><span>Contratos</span><b>${K.length}</b><small>${brlCurto(aprSoma(K))}</small></div></div></div>
      <div class="ca-abas"><button type="button" class="${apr.aba === "pedido" ? "on" : ""}" data-ca-aba="pedido">Pedidos (${P.length})</button><button type="button" class="${apr.aba === "medicao" ? "on" : ""}" data-ca-aba="medicao">Medições (${M.length})</button><button type="button" class="${apr.aba === "contrato" ? "on" : ""}" data-ca-aba="contrato">Contratos (${K.length})</button></div>
      ${apr.erro ? `<p class="cx-erro">${esc(apr.erro)}</p>` : ""}
      ${apr.carregando && !apr.dados ? `<div class="cx-esq"><i></i><i></i><i></i></div>` : L.length ? `<div class="cx-lista">${L.map((x, i) => `<button type="button" class="ca-card" data-ca-i="${i}">
          <div class="ca-card-tx"><b>${esc(x.credor || "Fornecedor " + (x.credorId || ""))}</b><small>${esc(x.obraNome || (x.obra ? "Obra " + x.obra : ""))}</small>
          <small>${x.tipo === "pedido" ? "Pedido " + esc(x.num) : x.tipo === "contrato" ? "Contrato " + esc(x.doc + " " + x.contrato) : "Contrato " + esc(x.contrato) + " · medição " + esc(x.num)} · ${dataBr(x.data)}</small></div>
          <div class="ca-card-v"><b>${brlCurto(x.valor)}</b><small class="${(x.dias || 0) > 7 ? "ruim" : ""}">${x.dias == null ? "" : plural(x.dias, "dia", "dias")}</small></div></button>`).join("")}</div>`
        : `<div class="cx-ok">Nada aguardando aprovação.</div>`}`;
    raiz.querySelector("#ca-voltar").onclick = () => { est.vista = "inicio"; window.scrollTo(0, 0); pintar(); };
    raiz.querySelector("#ca-atual").onclick = () => aprCarregar(true);
    raiz.querySelectorAll("[data-ca-aba]").forEach((b) => { b.onclick = () => { apr.aba = b.getAttribute("data-ca-aba"); pintar(); }; });
    raiz.querySelectorAll("[data-ca-i]").forEach((b) => { b.onclick = () => aprFolha(L[Number(b.getAttribute("data-ca-i"))]); });
  }
  const aprQs = (x) => x.tipo === "pedido" ? `&tipo=pedido&id=${encodeURIComponent(x.id)}`
    : x.tipo === "contrato" ? `&tipo=contrato&doc=${encodeURIComponent(x.doc)}&contrato=${encodeURIComponent(x.contrato)}`
    : `&tipo=medicao&doc=${encodeURIComponent(x.doc)}&contrato=${encodeURIComponent(x.contrato)}&obra=${encodeURIComponent(x.obra)}&num=${encodeURIComponent(x.num)}`;
  async function aprFolha(x) {
    if (!x) return;
    const velha = document.getElementById("ca-folha"); if (velha) velha.remove();
    const f = document.createElement("div");
    f.id = "ca-folha"; f.className = "rk-folha-fundo";
    const ped = x.tipo === "pedido", ctr = x.tipo === "contrato";
    f.innerHTML = `<div class="rk-folha" role="dialog">
      <b class="rk-folha-tit">${ped ? "Pedido " + esc(x.num) : ctr ? "Contrato de suprimento " + esc(x.doc + " " + x.contrato) : "Medição " + esc(x.num) + " · contrato " + esc(x.contrato)}</b>
      <p class="rk-folha-sub">${esc(x.credor)}<br>${esc(x.obraNome || (x.obra ? "Obra " + x.obra : ""))}</p>
      <div class="ca-res"><div><span>Valor</span><b>${brlCurto(x.valor)}</b></div><div><span>Data</span><b>${dataBr(x.data)}</b></div>
        <div><span>${ped ? "Comprador" : "Responsável"}</span><b>${esc(x.quem || "—")}</b></div>${ped ? `<div><span>Condição</span><b>${esc(x.condicao || "—")}</b></div>` : `<div><span>${ctr ? "Término" : "Vencimento"}</span><b>${dataBr(x.venc) || "—"}</b></div>`}</div>
      ${x.obs ? `<p class="ca-obs">${esc(x.obs)}</p>` : ""}
      <div id="ca-det"><div class="cx-esq"><i></i><i></i></div></div>
      <textarea id="ca-mot" rows="2" maxlength="250" placeholder="Observação (obrigatória para reprovar)"></textarea>
      <p class="rk-folha-erro" id="ca-err"></p>
      <div class="rk-folha-bts"><button type="button" class="btn sec ca-repr" id="ca-repr">Reprovar</button><button type="button" class="btn" id="ca-ok">Aprovar</button></div>
      <button type="button" class="ca-fechar" id="ca-x">Fechar</button></div>`;
    document.body.appendChild(f);
    const $ = (s) => f.querySelector(s);
    $("#ca-x").onclick = () => f.remove();
    f.onclick = (e) => { if (e.target === f) f.remove(); };
    const decidir = async (acao) => {
      const motivo = $("#ca-mot").value.trim();
      if (acao === "reprovar" && motivo.length < 3) { $("#ca-err").textContent = "Escreva o motivo da reprovação."; return; }
      if (!confirm((acao === "aprovar" ? "Aprovar" : "Reprovar") + " no Sienge? " + brlCurto(x.valor))) return;
      $("#ca-ok").disabled = $("#ca-repr").disabled = true;
      try {
        await aprApi("", Object.assign({ acao, motivo }, x));
        f.remove();
        const lista = (ped ? apr.dados.pedidos : ctr ? apr.dados.contratos : apr.dados.medicoes) || [];
        const i = lista.indexOf(x); if (i >= 0) lista.splice(i, 1);
        pintar();
        aprCarregar(true);
      } catch (e) { $("#ca-err").textContent = e.message; $("#ca-ok").disabled = $("#ca-repr").disabled = false; }
    };
    $("#ca-ok").onclick = () => decidir("aprovar");
    $("#ca-repr").onclick = () => decidir("reprovar");
    try {
      const d = await aprApi("?acao=detalhe" + aprQs(x));
      const it = d.itens || [];
      $("#ca-det").innerHTML = (it.length ? `<div class="ca-itens"><b>Itens (${it.length})</b>${it.slice(0, 40).map((i) => `<div><span>${esc(i.desc)}</span><em>${ped ? int(i.qtd) + (i.un ? " " + esc(i.un) : "") + " · " + brlCurto(i.qtd * i.unit) : brlCurto(i.valor)}</em></div>`).join("")}${it.length > 40 ? `<small>+ ${it.length - 40} itens</small>` : ""}</div>` : "")
        + (d.objeto ? `<p class="ca-obs">${esc(d.objeto)}</p>` : "") + ((d.anexos || []).length ? `<div class="ca-anexos">${d.anexos.map((a) => `<button type="button" data-anx="${esc(a.n)}">📎 ${esc(a.nome)}</button>`).join("")}</div>` : "");
      f.querySelectorAll("[data-anx]").forEach((b) => { b.onclick = async () => {
        try {
          const a = await aprApi("?acao=anexo" + aprQs(x) + "&n=" + encodeURIComponent(b.getAttribute("data-anx")));
          const bin = atob(a.base64); const u = new Uint8Array(bin.length); for (let k = 0; k < bin.length; k++) u[k] = bin.charCodeAt(k);
          window.open(URL.createObjectURL(new Blob([u], { type: a.tipo })), "_blank");
        } catch (e) { $("#ca-err").textContent = e.message; }
      }; });
    } catch (e) { $("#ca-det").innerHTML = `<p class="cx-erro">${esc(e.message)}</p>`; }
  }

  function pintar() {
    if (est.vista === "aprovar") pintarAprovar(); else if (est.vista === "pedidos") pintarPedidos(); else pintarInicio();
  }

  function abrir(raiz) {
    est.raiz = raiz;
    lerNomes();
    aprIniciar();
    if (est.vista === "aprovar") { pintar(); return; }
    if (est.vista === "pedidos") { if (est.pedidos) pintar(); else carregar(false); return; }
    if (!window.ComprasIndicadores) { raiz.innerHTML = `<div class="aviso"><b>Não foi possível carregar</b>Atualize o app.</div>`; return; }
    if (ini.docs || ini.pend) pintar();
    carregarInicio(false);
  }

  /* 15/12/2026: resumo para a tela inicial do app ("N para aprovar · R$ X"). null = a pessoa não aprova. */
  async function resumoAprovar() {
    if (!apr.eu) { try { apr.eu = await aprApi("?acao=eu"); } catch (e) { apr.eu = { aprova: false }; } }
    if (!apr.eu.aprova) return null;
    if (!apr.dados) apr.dados = await aprApi("?acao=lista");
    const d = apr.dados, P = d.pedidos || [], M = d.medicoes || [], K = d.contratos || [];
    return { n: P.length + M.length + K.length, valor: aprSoma(P) + aprSoma(M) + aprSoma(K),
      pedidos: [P.length, aprSoma(P)], medicoes: [M.length, aprSoma(M)], contratos: [K.length, aprSoma(K)] };
  }
  const abrirAprovar = () => { est.vista = "aprovar"; };

  window.IntegraCelularCompras = { abrir, resumoAprovar, abrirAprovar, _est: est, _ini: ini, _faixaDe: faixaDe };
})();
