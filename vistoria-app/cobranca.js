/*
 * Integra no celular › Cobrança (reorganizada em 10/12/2026).
 * Total em atraso, aging e % de atraso, a partir de estoque_comercial (batimento diário com o Sienge, o mesmo total
 * do Dashboard de inadimplência). Um contrato conta uma vez (título, nº ou id do contrato).
 *   atraso    = soma de kpi_vencidas dos contratos inadimplentes (com encargos);
 *   recebido  = soma de received_amount (recebido líquido) da carteira: contratos adimplentes e inadimplentes,
 *               e, se marcado, também os quitados;
 *   % atraso  = atraso ÷ (recebido + atraso). Ex.: recebeu 100 e tem 10 em atraso → 10 ÷ 110 = 9,1%.
 * Aging pelos dias da parcela vencida mais antiga (open_parcelas).
 * Navegação em níveis: Visão geral → Empreendimento → faixa de atraso → clientes pendentes (toque no cliente
 * mostra as parcelas vencidas). Os dados dos clientes ficam só na memória do app (não vão para o aparelho).
 */
(function () {
  "use strict";

  const FAIXAS = [
    { id: "f1", nome: "1 a 30 dias", de: 1, ate: 30, cor: "#facc15" },
    { id: "f2", nome: "31 a 60 dias", de: 31, ate: 60, cor: "#f59e0b" },
    { id: "f3", nome: "61 a 90 dias", de: 61, ate: 90, cor: "#f97316" },
    { id: "f4", nome: "91 a 180 dias", de: 91, ate: 180, cor: "#dc2626" },
    { id: "f5", nome: "Mais de 180 dias", de: 181, ate: 1e9, cor: "#7f1d1d" }
  ];
  const SEM_DATA = { id: "sd", nome: "Sem data", cor: "#94a3b8" };
  const CHAVE_QUIT = "integra-celular-cobranca-quitados";
  const est = { raiz: null, carregando: false, erro: "", dados: null, quitados: false,
    nivel: { emp: "", faixa: "", clientes: false }, ordemEmp: "pct", ordemCli: "valor", busca: "", cliAberto: "", mostrar: 20, mostrarEmp: 15 };
  try { est.quitados = localStorage.getItem(CHAVE_QUIT) === "1"; } catch (e) {}

  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const curto = (n) => {
    const v = num(n), a = Math.abs(v);
    if (a >= 1e6) return "R$ " + (v / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " mi";
    if (a >= 1e3) return "R$ " + Math.round(v / 1e3).toLocaleString("pt-BR") + " mil";
    return "R$ " + Math.round(v).toLocaleString("pt-BR");
  };
  const brl = (n) => "R$ " + num(n).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pct = (v) => (v == null ? "—" : num(v).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%");
  const int = (n) => Math.round(num(n)).toLocaleString("pt-BR");
  const dataBr = (s) => (s && String(s).length >= 10 ? String(s).slice(8, 10) + "/" + String(s).slice(5, 7) + "/" + String(s).slice(2, 4) : "—");
  const hojeIso = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const chaveContrato = (r) => String(r.receivable_bill_id || r.contract_number || r.contract_id || "");
  const dobra = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const faixaDe = (dias) => FAIXAS.find((f) => dias >= f.de && dias <= f.ate) || null;
  const faixaPorId = (id) => FAIXAS.find((f) => f.id === id) || SEM_DATA;
  const corPct = (p) => (p >= 5 ? "ruim" : p >= 2 ? "aviso" : "");

  async function supa() {
    if (!window.sb) await new Promise((ok) => window.addEventListener("supabase-pronto", ok, { once: true }));
    return window.sb;
  }
  async function todas(montar) {
    const out = [];
    for (let de = 0; de < 50000; de += 1000) {
      const r = await montar().range(de, de + 999);
      if (r.error) throw new Error(r.error.message);
      out.push(...(r.data || []));
      if (!r.data || r.data.length < 1000) break;
    }
    return out;
  }

  async function carregar(forcar) {
    if (!forcar && est.dados && Date.now() - est.dados.lidoEm < 30 * 60000) { pintar(); return; }
    est.carregando = true; est.erro = "";
    pintar();
    try {
      const sb = await supa();
      const [ativos, quit, inad] = await Promise.all([
        todas(() => sb.from("estoque_comercial").select("id, enterprise_id, enterprise_name, rel_fin, received_amount, kpi_vencidas, receivable_bill_id, contract_number, contract_id, atualizado_em").in("rel_fin", ["adimplente", "inadimplente"]).order("id")),
        todas(() => sb.from("estoque_comercial").select("id, enterprise_id, enterprise_name, received_amount, receivable_bill_id, contract_number, contract_id").eq("rel_fin", "quitado").order("id")),
        todas(() => sb.from("estoque_comercial").select("id, name, enterprise_id, enterprise_name, customer_id, customer_name, receivable_bill_id, contract_number, contract_id, kpi_vencidas, open_parcelas").eq("rel_fin", "inadimplente").order("id"))
      ]);
      const hoje = hojeIso();
      const emp = {};
      const E = (id, nome) => {
        const e = emp[id] || (emp[id] = { id, nome: "", contratos: 0, inad: 0, recebido: 0, recebidoQuit: 0, atraso: 0, faixas: {} });
        if (nome && !e.nome) e.nome = String(nome).trim();
        return e;
      };
      let em = "";
      const vistos = new Set();
      ativos.forEach((r) => {
        const k = chaveContrato(r);
        if (!k || vistos.has(k)) return;
        vistos.add(k);
        if (r.atualizado_em && r.atualizado_em > em) em = r.atualizado_em;
        const e = E(String(r.enterprise_id), r.enterprise_name);
        e.contratos++;
        e.recebido += num(r.received_amount);
        if (r.rel_fin === "inadimplente") { e.inad++; e.atraso += num(r.kpi_vencidas); }
      });
      const vq = new Set();
      quit.forEach((r) => {
        const k = chaveContrato(r);
        if (!k || vq.has(k) || vistos.has(k)) return;
        vq.add(k);
        E(String(r.enterprise_id), r.enterprise_name).recebidoQuit += num(r.received_amount);
      });
      // Clientes pendentes: um por contrato (as unidades do mesmo contrato ficam juntas).
      const cli = {};
      inad.forEach((r) => {
        const k = chaveContrato(r);
        if (!k) return;
        const c = cli[k];
        if (c) { if (r.name && c.unidades.indexOf(r.name) < 0) c.unidades.push(r.name); return; }
        const parcelas = (Array.isArray(r.open_parcelas) ? r.open_parcelas : [])
          .map((o) => ({ due: String(o && o.due || "").slice(0, 10), val: num(o && o.val), venc: !!(o && (o.overdue === true || (o.due && String(o.due).slice(0, 10) < hoje))) }))
          .filter((o) => o.venc).sort((a, b) => a.due.localeCompare(b.due));
        const mais = parcelas.length && parcelas[0].due ? parcelas[0].due : "";
        const dias = mais ? Math.round((new Date(hoje + "T12:00:00") - new Date(mais + "T12:00:00")) / 864e5) : 0;
        const f = faixaDe(dias);
        cli[k] = { k, emp: String(r.enterprise_id), cliente: String(r.customer_name || "Cliente " + (r.customer_id || "")).trim(), unidades: r.name ? [r.name] : [],
          titulo: String(r.receivable_bill_id || ""), contrato: String(r.contract_number || ""), valor: num(r.kpi_vencidas), dias, faixa: f ? f.id : "sd", parcelas };
        E(String(r.enterprise_id), r.enterprise_name);
      });
      const clientes = Object.keys(cli).map((k) => cli[k]);
      clientes.forEach((c) => { const o = emp[c.emp].faixas[c.faixa] || (emp[c.emp].faixas[c.faixa] = { n: 0, v: 0 }); o.n++; o.v += c.valor; });
      const lista = Object.keys(emp).map((k) => emp[k]).filter((e) => e.contratos || e.recebidoQuit);
      lista.forEach((e) => { if (!e.nome) e.nome = "Empreendimento " + e.id; });
      est.dados = { lidoEm: Date.now(), em, emp: lista, clientes };
    } catch (e) {
      est.erro = (e && e.message) || String(e);
    }
    est.carregando = false;
    pintar();
  }

  const recebidoDe = (e) => e.recebido + (est.quitados ? e.recebidoQuit : 0);
  const pctDe = (e) => { const base = recebidoDe(e) + e.atraso; return base > 0 ? e.atraso / base * 100 : null; };
  function somar(L) {
    const t = { atraso: 0, recebido: 0, contratos: 0, inad: 0, faixas: {} };
    L.forEach((e) => {
      t.atraso += e.atraso; t.recebido += recebidoDe(e); t.contratos += e.contratos; t.inad += e.inad;
      Object.keys(e.faixas).forEach((k) => { const o = t.faixas[k] || (t.faixas[k] = { n: 0, v: 0 }); o.n += e.faixas[k].n; o.v += e.faixas[k].v; });
    });
    t.pct = t.recebido + t.atraso > 0 ? t.atraso / (t.recebido + t.atraso) * 100 : null;
    return t;
  }

  // ---------- pedaços ----------
  function htmlTotal(t, titulo) {
    return `<div class="card cb-total">
      <small>${esc(titulo)}</small>
      <b class="cb-total-num">${curto(t.atraso)}</b>
      <div class="cb-pct"><span class="cb-pct-num ${corPct(t.pct)}">${pct(t.pct)}</span><span>da carteira em atraso<br><small>${curto(t.atraso)} ÷ (${curto(t.recebido)} recebido + ${curto(t.atraso)})</small></span></div>
      <div class="m2-kpis tres">
        <div class="m2-kpi"><b>${curto(t.recebido)}</b><span>Recebido</span></div>
        <div class="m2-kpi ruim"><b>${int(t.inad)}</b><span>Contratos em atraso</span></div>
        <div class="m2-kpi"><b>${pct(t.contratos ? t.inad / t.contratos * 100 : 0)}</b><span>dos ${int(t.contratos)} contratos</span></div>
      </div>
    </div>`;
  }
  // Faixas de atraso; cada uma abre o nível seguinte (clientes daquela faixa).
  function htmlAging(faixas, total, titulo) {
    const linhas = FAIXAS.map((f) => ({ f, o: faixas[f.id] || { n: 0, v: 0 } }));
    if (faixas.sd && faixas.sd.n) linhas.push({ f: SEM_DATA, o: faixas.sd });
    const maior = Math.max(1, ...linhas.map((x) => x.o.v));
    return `<div class="card"><div class="vd-tit">${esc(titulo)}</div><small class="ob-nota">Toque numa faixa para ver os clientes.</small>
      <div class="cb-aging">${linhas.map((x) => `<button type="button" class="cb-ag c2-ag" data-faixa="${x.f.id}" ${x.o.n ? "" : "disabled"}>
        <span class="cb-ag-nome">${esc(x.f.nome)}</span>
        <span class="cb-ag-barra"><i style="width:${(x.o.v / maior * 100).toFixed(1)}%;background:${x.f.cor}"></i></span>
        <span class="cb-ag-val"><b>${curto(x.o.v)}</b><small>${x.o.n} cliente${x.o.n === 1 ? "" : "s"} · ${pct(total > 0 ? x.o.v / total * 100 : 0)}</small></span>
        <span class="c2-seta">${x.o.n ? "›" : ""}</span>
      </button>`).join("")}</div></div>`;
  }
  function trilha() {
    const n = est.nivel, D = est.dados;
    const e = n.emp && D.emp.find((x) => x.id === n.emp);
    const partes = [`<button type="button" data-ir="geral">Cobrança</button>`];
    if (e) partes.push(`<button type="button" data-ir="emp">${esc(e.nome)}</button>`);
    if (n.clientes) partes.push(`<b>${n.faixa ? esc(faixaPorId(n.faixa).nome) : "Clientes"}</b>`);
    else if (e) partes[partes.length - 1] = `<b>${esc(e.nome)}</b>`;
    return `<div class="c2-trilha"><button type="button" class="c2-voltar" data-ir="voltar">‹</button><span>${partes.join("<i>›</i>")}</span></div>`;
  }

  // Nível 0: visão geral
  function htmlGeral(D) {
    const t = somar(D.emp);
    const ord = D.emp.filter((e) => e.atraso > 0 || e.contratos > 0).slice().sort((a, b) => est.ordemEmp === "valor" ? b.atraso - a.atraso : est.ordemEmp === "nome" ? a.nome.localeCompare(b.nome, "pt-BR") : (pctDe(b) || 0) - (pctDe(a) || 0));
    const maiorPct = Math.max(1, ...ord.map((e) => pctDe(e) || 0));
    const ordBtn = (k, txt) => `<button type="button" class="${est.ordemEmp === k ? "on" : ""}" data-ordem-emp="${k}">${txt}</button>`;
    return `${htmlTotal(t, "Total em atraso")}
      <label class="cb-quit c2-quit"><input type="checkbox" id="cb-quit" ${est.quitados ? "checked" : ""}> Somar os contratos quitados no recebido</label>
      <button type="button" class="c2-todos" data-ir="clientes">👥 Ver os ${int(D.clientes.length)} clientes em atraso <span>›</span></button>
      ${htmlAging(t.faixas, t.atraso, "Aging do atraso")}
      <div class="card m2-lista">
        <div class="m2-lista-tit"><b>Empreendimentos</b><span>${ord.length}</span></div>
        <div class="cb-ordem">Ordenar: ${ordBtn("pct", "% atraso")}${ordBtn("valor", "Valor")}${ordBtn("nome", "Nome")}</div>
        ${ord.slice(0, est.mostrarEmp).map((e) => { const p = pctDe(e); return `<button type="button" class="cb-emp c2-emp" data-emp="${esc(e.id)}">
          <span class="cb-emp-top"><span><b>${esc(e.nome)}</b><small>${esc(e.id)} · ${e.inad} de ${e.contratos} contrato${e.contratos === 1 ? "" : "s"} em atraso</small></span><b class="cb-emp-pct ${corPct(p)}">${pct(p)} ›</b></span>
          <span class="m2-barra"><i class="v" style="width:${((p || 0) / maiorPct * 100).toFixed(1)}%"></i></span>
          <span class="cb-emp-inf"><span>Atraso <b>${curto(e.atraso)}</b></span><span>Recebido <b>${curto(recebidoDe(e))}</b></span></span>
        </button>`; }).join("")}
        ${ord.length > est.mostrarEmp ? `<button type="button" class="mk-mais" id="cb-mais-emp">Mostrar mais (${ord.length - est.mostrarEmp})</button>` : ""}
      </div>`;
  }
  // Nível 1: um empreendimento
  function htmlEmp(D, e) {
    const t = somar([e]);
    const n = D.clientes.filter((c) => c.emp === e.id).length;
    return `${trilha()}
      ${htmlTotal(t, "Em atraso em " + e.nome)}
      <button type="button" class="c2-todos" data-ir="clientes">👥 Ver os ${int(n)} clientes em atraso <span>›</span></button>
      ${e.atraso > 0 ? htmlAging(e.faixas, e.atraso, "Aging do atraso") : `<div class="card"><p class="m2-sub ok">Nenhum contrato em atraso.</p></div>`}`;
  }
  // Nível 2: clientes (do empreendimento e/ou da faixa)
  function htmlClientes(D) {
    const n = est.nivel, b = dobra(est.busca).trim();
    const nomeEmp = {};
    D.emp.forEach((e) => { nomeEmp[e.id] = e.nome; });
    const l = D.clientes.filter((c) => (!n.emp || c.emp === n.emp) && (!n.faixa || c.faixa === n.faixa) &&
      (!b || dobra([c.cliente, c.unidades.join(" "), nomeEmp[c.emp], c.titulo, c.contrato].join(" ")).indexOf(b) >= 0))
      .sort((x, y) => est.ordemCli === "dias" ? y.dias - x.dias || y.valor - x.valor : est.ordemCli === "nome" ? x.cliente.localeCompare(y.cliente, "pt-BR") : y.valor - x.valor);
    const total = l.reduce((t, c) => t + c.valor, 0);
    const ordBtn = (k, txt) => `<button type="button" class="${est.ordemCli === k ? "on" : ""}" data-ordem-cli="${k}">${txt}</button>`;
    // Faixas como atalhos dentro do nível de clientes.
    const fx = [{ id: "", nome: "Todas" }].concat(FAIXAS).map((f) => {
      const q = D.clientes.filter((c) => (!n.emp || c.emp === n.emp) && (!f.id || c.faixa === f.id)).length;
      return q || !f.id ? `<button type="button" class="f2-chip${n.faixa === f.id ? " on" : ""}" data-fx="${f.id}">${esc(f.id ? f.nome.replace(" dias", "d").replace("Mais de ", ">") : f.nome)} <i>${q}</i></button>` : "";
    }).join("");
    return `${trilha()}
      <div class="f2-busca"><input type="search" id="cb-busca" placeholder="Buscar cliente, unidade ou título" value="${esc(est.busca)}" autocomplete="off"></div>
      <div class="f2-chips">${fx}</div>
      <div class="card m2-lista">
        <div class="m2-lista-tit"><b>${int(l.length)} cliente${l.length === 1 ? "" : "s"} · ${curto(total)}</b></div>
        <div class="cb-ordem">Ordenar: ${ordBtn("valor", "Valor")}${ordBtn("dias", "Dias")}${ordBtn("nome", "Nome")}</div>
        ${l.slice(0, est.mostrar).map((c) => {
          const ab = est.cliAberto === c.k, f = faixaPorId(c.faixa);
          return `<div class="m2-item${ab ? " aberto" : ""}"><button type="button" class="m2-lin" data-cli="${esc(c.k)}">
            <span class="m2-sinal" style="background:${f.cor}"></span>
            <span class="m2-tx"><span class="f2-lin-top"><b>${esc(c.cliente)}</b><b class="c2-val">${brl(c.valor)}</b></span>
              <small>${esc([c.unidades.join(", "), n.emp ? "" : nomeEmp[c.emp]].filter(Boolean).join(" · "))}</small>
              <span class="c2-dias">${c.dias ? `${c.dias} dias de atraso` : "sem data da parcela"} · ${c.parcelas.length} parcela${c.parcelas.length === 1 ? "" : "s"} vencida${c.parcelas.length === 1 ? "" : "s"}</span></span>
          </button>
          ${ab ? `<div class="m2-det">
            <div class="m2-det-lin"><span>Título</span><b>${esc(c.titulo || "—")}</b></div>
            ${c.contrato ? `<div class="m2-det-lin"><span>Contrato</span><b>${esc(c.contrato)}</b></div>` : ""}
            <div class="m2-sub">Parcelas vencidas</div>
            ${c.parcelas.length ? c.parcelas.map((o) => `<div class="m2-det-lin"><span>${dataBr(o.due)}</span><b class="ruim">${brl(o.val)}</b></div>`).join("") : `<p class="m2-sub">Sem detalhe das parcelas.</p>`}
            <small class="ob-nota">Valor em atraso com encargos: ${brl(c.valor)}.</small>
          </div>` : ""}</div>`;
        }).join("") || `<p class="m2-vazio">Nenhum cliente com esses filtros.</p>`}
        ${l.length > est.mostrar ? `<button type="button" class="mk-mais" id="cb-mais">Mostrar mais (${l.length - est.mostrar})</button>` : ""}
      </div>`;
  }

  function pintar() {
    const raiz = est.raiz;
    if (!raiz) return;
    const D = est.dados;
    if (!D) {
      raiz.innerHTML = est.erro
        ? `<div class="aviso"><b>Não foi possível carregar</b>${esc(est.erro)}<br><br><button type="button" class="btn" id="cb-atu">Tentar de novo</button></div>`
        : `<div class="carregando"><div class="giro"></div>Somando a carteira dos empreendimentos…</div>`;
      const b = raiz.querySelector("#cb-atu");
      if (b) b.onclick = () => carregar(true);
      return;
    }
    const n = est.nivel;
    const e = n.emp && D.emp.find((x) => x.id === n.emp);
    const corpo = n.clientes ? htmlClientes(D) : e ? htmlEmp(D, e) : htmlGeral(D);
    raiz.innerHTML = `<div class="vd-barra"><span>Sienge lido ${D.em ? new Date(D.em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—"}</span><button type="button" id="cb-atu">${est.carregando ? "Somando…" : "Atualizar"}</button></div>
      ${est.erro ? `<p class="cp-erro">${esc(est.erro)}</p>` : ""}
      ${corpo}
      <details class="rk-regra"><summary>Como a conta é feita</summary>
        Atraso: valor vencido dos contratos inadimplentes, com encargos (mesmo total do Dashboard de inadimplência). Recebido: o que os clientes da carteira já pagaram (contratos em dia e em atraso${est.quitados ? ", mais os quitados" : ""}). % de atraso = atraso ÷ (recebido + atraso). Ex.: recebeu 100 e tem 10 em atraso → 10 ÷ 110 = 9,1%. Aging: dias da parcela vencida mais antiga de cada contrato. Distratos ficam de fora.
      </details>`;
    ligar(raiz);
  }
  function ir(nivel) {
    est.nivel = Object.assign({ emp: "", faixa: "", clientes: false }, nivel);
    est.cliAberto = ""; est.mostrar = 20;
    if (!est.nivel.clientes) est.busca = "";
    pintar();
    window.scrollTo(0, 0);
  }
  function ligar(raiz) {
    const n = est.nivel;
    raiz.querySelector("#cb-atu").onclick = () => carregar(true);
    const q = raiz.querySelector("#cb-quit");
    if (q) q.onchange = (ev) => { est.quitados = ev.target.checked; try { localStorage.setItem(CHAVE_QUIT, est.quitados ? "1" : "0"); } catch (e) {} pintar(); };
    raiz.querySelectorAll("[data-emp]").forEach((b) => { b.onclick = () => ir({ emp: b.getAttribute("data-emp") }); });
    raiz.querySelectorAll("[data-faixa]").forEach((b) => { b.onclick = () => ir({ emp: n.emp, faixa: b.getAttribute("data-faixa"), clientes: true }); });
    raiz.querySelectorAll("[data-fx]").forEach((b) => { b.onclick = () => { est.nivel.faixa = b.getAttribute("data-fx"); est.mostrar = 20; est.cliAberto = ""; pintar(); }; });
    raiz.querySelectorAll("[data-ir]").forEach((b) => { b.onclick = () => {
      const k = b.getAttribute("data-ir");
      if (k === "geral") ir({});
      else if (k === "emp") ir({ emp: n.emp });
      else if (k === "clientes") ir({ emp: n.emp, clientes: true });
      else if (k === "voltar") ir(n.clientes && n.emp ? { emp: n.emp } : {});
    }; });
    raiz.querySelectorAll("[data-ordem-emp]").forEach((b) => { b.onclick = () => { est.ordemEmp = b.getAttribute("data-ordem-emp"); pintar(); }; });
    raiz.querySelectorAll("[data-ordem-cli]").forEach((b) => { b.onclick = () => { est.ordemCli = b.getAttribute("data-ordem-cli"); pintar(); }; });
    raiz.querySelectorAll("[data-cli]").forEach((b) => { b.onclick = () => { const k = b.getAttribute("data-cli"); est.cliAberto = est.cliAberto === k ? "" : k; pintar(); }; });
    const me = raiz.querySelector("#cb-mais-emp"); if (me) me.onclick = () => { est.mostrarEmp += 15; pintar(); };
    const mc = raiz.querySelector("#cb-mais"); if (mc) mc.onclick = () => { est.mostrar += 20; pintar(); };
    const busca = raiz.querySelector("#cb-busca");
    let espera = null;
    if (busca) busca.oninput = () => {
      clearTimeout(espera);
      espera = setTimeout(() => {
        est.busca = busca.value; est.mostrar = 20;
        pintar();
        const nb = est.raiz.querySelector("#cb-busca");
        if (nb) { nb.focus(); const t = nb.value.length; try { nb.setSelectionRange(t, t); } catch (e) {} }
      }, 250);
    };
  }

  function abrir(raiz) {
    est.raiz = raiz;
    pintar();
    carregar(false);
  }

  window.IntegraCelularCobranca = { abrir, _est: est, _faixaDe: faixaDe };
})();
